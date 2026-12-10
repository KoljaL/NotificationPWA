<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/lib/db.php';
require_once __DIR__ . '/lib/scheduler.php';

header('Content-Type: application/json; charset=utf-8');

function json_response(int $status, array $payload): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function get_bearer_token(): ?string
{
    $header = $_SERVER['HTTP_AUTHORIZATION']
        ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
        ?? null;

    if ($header === null && function_exists('getallheaders')) {
        $headers = getallheaders();
        foreach ($headers as $k => $v) {
            if (strtolower((string) $k) === 'authorization') {
                $header = (string) $v;
                break;
            }
        }
    }

    if ($header === null) {
        return null;
    }

    if (preg_match('/^\s*Bearer\s+(.+)\s*$/i', $header, $matches)) {
        return trim($matches[1]);
    }

    return null;
}

function read_json_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function to_public_device(array $device): array
{
    return [
        'device_id' => $device['device_id'],
        'start_minute' => (int) $device['start_minute'],
        'end_minute' => (int) $device['end_minute'],
        'daily_count' => (int) $device['daily_count'],
        'planned_count' => (int) $device['planned_count'],
        'min_gap_minutes' => (int) $device['min_gap_minutes'],
        'timezone' => $device['timezone'],
        'updated_at' => $device['updated_at'],
        'has_subscription' => !empty($device['endpoint']) && !empty($device['p256dh']) && !empty($device['auth']),
    ];
}

function fetch_device_triggers(PDO $pdo, string $deviceId): array
{
    $stmt = $pdo->prepare('
        SELECT id, device_id, scheduled_at, local_date, status, attempt_count, last_error
        FROM triggers
        WHERE device_id = :device_id
        ORDER BY scheduled_at ASC
    ');
    $stmt->execute([':device_id' => $deviceId]);
    $rows = $stmt->fetchAll();
    foreach ($rows as &$row) {
        $row['attempt_count'] = (int) $row['attempt_count'];
    }
    return $rows;
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$scriptName = $_SERVER['SCRIPT_NAME'] ?? '';
$apiBase = str_ends_with($scriptName, '/api/api.php')
    ? substr($scriptName, 0, -strlen('/api/api.php'))
    : '';
$route = preg_replace('#^' . preg_quote($apiBase, '#') . '/api(?:\.php)?(?=/|$)#', '', $uriPath);
$route = '/' . ltrim((string) $route, '/');

try {
    if ($method === 'GET' && $route === '/health') {
        json_response(200, ['ok' => true, 'backend' => 'php-sqlite']);
    }

    if ($method === 'GET' && $route === '/vapid-public-key') {
        json_response(200, ['publicKey' => VAPID_PUBLIC_KEY]);
    }

    if ($method === 'POST' && $route === '/schedule-preview') {
        $body = read_json_body();
        $startMinute = filter_var($body['start_minute'] ?? null, FILTER_VALIDATE_INT);
        $endMinute = filter_var($body['end_minute'] ?? null, FILTER_VALIDATE_INT);
        $dailyCount = filter_var($body['daily_count'] ?? null, FILTER_VALIDATE_INT);
        $minGapMinutes = filter_var($body['min_gap_minutes'] ?? 0, FILTER_VALIDATE_INT);
        $timezone = is_string($body['timezone'] ?? null) ? trim($body['timezone']) : '';

        if (
            $startMinute === false || $startMinute < 0 || $startMinute > 1439 ||
            $endMinute === false || $endMinute < 0 || $endMinute > 1439 ||
            $dailyCount === false || $dailyCount < 1 || $dailyCount > 48 ||
            $minGapMinutes === false || $minGapMinutes < 0 || $minGapMinutes > 720 ||
            $timezone === '' || !is_valid_iana_timezone($timezone)
        ) {
            json_response(400, ['error' => 'Ungültige Zeitplan-Parameter']);
        }

        $windowMinutes = get_window_length_minutes($startMinute, $endMinute);
        $plannedCount = compute_planned_count($windowMinutes, $dailyCount, $minGapMinutes);
        $triggers = schedule_triggers_for_device([
            'device_id' => 'preview',
            'start_minute' => $startMinute,
            'end_minute' => $endMinute,
            'daily_count' => $dailyCount,
            'min_gap_minutes' => $minGapMinutes,
            'timezone' => $timezone,
        ]);

        json_response(200, [
            'window_minutes' => $windowMinutes,
            'daily_count' => $dailyCount,
            'planned_count' => $plannedCount,
            'triggers' => $triggers,
        ]);
    }

    if ($method === 'PUT' && $route === '/device') {
        $secret = get_bearer_token();
        if ($secret === null || strlen($secret) < 16) {
            json_response(401, ['error' => 'Ungültiges oder fehlendes Geräte-Secret']);
        }

        $body = read_json_body();
        $deviceId = is_string($body['device_id'] ?? null) ? trim($body['device_id']) : '';
        $startMinute = filter_var($body['start_minute'] ?? null, FILTER_VALIDATE_INT);
        $endMinute = filter_var($body['end_minute'] ?? null, FILTER_VALIDATE_INT);
        $dailyCount = filter_var($body['daily_count'] ?? null, FILTER_VALIDATE_INT);
        $minGapMinutes = filter_var($body['min_gap_minutes'] ?? 0, FILTER_VALIDATE_INT);
        $timezone = is_string($body['timezone'] ?? null) ? trim($body['timezone']) : '';
        $sub = is_array($body['subscription'] ?? null) ? $body['subscription'] : [];
        $keys = is_array($sub['keys'] ?? null) ? $sub['keys'] : [];

        $endpoint = is_string($sub['endpoint'] ?? null) ? trim($sub['endpoint']) : '';
        $p256dh = is_string($keys['p256dh'] ?? null) ? trim($keys['p256dh']) : '';
        $auth = is_string($keys['auth'] ?? null) ? trim($keys['auth']) : '';

        if (strlen($deviceId) < 8 || strlen($deviceId) > 128) {
            json_response(400, ['error' => 'Ungültige device_id']);
        }
        if ($startMinute === false || $startMinute < 0 || $startMinute > 1439 || $endMinute === false || $endMinute < 0 || $endMinute > 1439) {
            json_response(400, ['error' => 'Start- und Endzeit müssen zwischen 0 und 1439 Minuten liegen']);
        }
        if ($dailyCount === false || $dailyCount < 1 || $dailyCount > 48) {
            json_response(400, ['error' => 'Tägliche Anzahl muss zwischen 1 und 48 liegen']);
        }
        if ($minGapMinutes === false || $minGapMinutes < 0 || $minGapMinutes > 720) {
            json_response(400, ['error' => 'Mindestabstand muss zwischen 0 und 720 Minuten liegen']);
        }
        if ($timezone === '' || !is_valid_iana_timezone($timezone)) {
            json_response(400, ['error' => 'Ungültige IANA-Zeitzone']);
        }
        if ($endpoint === '' || $p256dh === '' || $auth === '') {
            json_response(400, ['error' => 'Vollständige PushSubscription (endpoint, p256dh, auth) erforderlich']);
        }

        $pdo = get_db();
        $stmt = $pdo->prepare('SELECT * FROM devices WHERE device_id = :device_id');
        $stmt->execute([':device_id' => $deviceId]);
        $existing = $stmt->fetch();

        if (is_array($existing) && !verify_device_secret($secret, (string) $existing['device_secret_hash'])) {
            json_response(401, ['error' => 'Geräte-Secret stimmt nicht überein']);
        }

        $windowMinutes = get_window_length_minutes($startMinute, $endMinute);
        $plannedCount = compute_planned_count($windowMinutes, $dailyCount, $minGapMinutes);
        $updatedAt = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d\TH:i:s\Z');
        $secretHash = is_array($existing) ? (string) $existing['device_secret_hash'] : hash_device_secret($secret);

        $pdo->beginTransaction();

        $upsert = $pdo->prepare('
            INSERT INTO devices (
                device_id, device_secret_hash, endpoint, p256dh, auth,
                start_minute, end_minute, daily_count, planned_count, min_gap_minutes, timezone, updated_at
            ) VALUES (
                :device_id, :device_secret_hash, :endpoint, :p256dh, :auth,
                :start_minute, :end_minute, :daily_count, :planned_count, :min_gap_minutes, :timezone, :updated_at
            )
            ON CONFLICT(device_id) DO UPDATE SET
                endpoint = excluded.endpoint,
                p256dh = excluded.p256dh,
                auth = excluded.auth,
                start_minute = excluded.start_minute,
                end_minute = excluded.end_minute,
                daily_count = excluded.daily_count,
                planned_count = excluded.planned_count,
                min_gap_minutes = excluded.min_gap_minutes,
                timezone = excluded.timezone,
                updated_at = excluded.updated_at
        ');

        $upsert->execute([
            ':device_id' => $deviceId,
            ':device_secret_hash' => $secretHash,
            ':endpoint' => $endpoint,
            ':p256dh' => $p256dh,
            ':auth' => $auth,
            ':start_minute' => $startMinute,
            ':end_minute' => $endMinute,
            ':daily_count' => $dailyCount,
            ':planned_count' => $plannedCount,
            ':min_gap_minutes' => $minGapMinutes,
            ':timezone' => $timezone,
            ':updated_at' => $updatedAt,
        ]);

        // Offene Trigger ersetzen, bereits versendete Trigger bleiben erhalten (Konzept-PoC.md §5)
        $delPending = $pdo->prepare("DELETE FROM triggers WHERE device_id = :device_id AND status = 'pending'");
        $delPending->execute([':device_id' => $deviceId]);

        $newTriggers = schedule_triggers_for_device([
            'device_id' => $deviceId,
            'start_minute' => $startMinute,
            'end_minute' => $endMinute,
            'daily_count' => $dailyCount,
            'min_gap_minutes' => $minGapMinutes,
            'timezone' => $timezone,
        ]);

        $insTrigger = $pdo->prepare('
            INSERT INTO triggers (id, device_id, scheduled_at, local_date, status, attempt_count, last_error)
            VALUES (:id, :device_id, :scheduled_at, :local_date, :status, :attempt_count, :last_error)
        ');
        foreach ($newTriggers as $t) {
            $insTrigger->execute([
                ':id' => $t['id'],
                ':device_id' => $t['device_id'],
                ':scheduled_at' => $t['scheduled_at'],
                ':local_date' => $t['local_date'],
                ':status' => $t['status'],
                ':attempt_count' => $t['attempt_count'],
                ':last_error' => $t['last_error'],
            ]);
        }

        $pdo->commit();

        $deviceView = to_public_device([
            'device_id' => $deviceId,
            'endpoint' => $endpoint,
            'p256dh' => $p256dh,
            'auth' => $auth,
            'start_minute' => $startMinute,
            'end_minute' => $endMinute,
            'daily_count' => $dailyCount,
            'planned_count' => $plannedCount,
            'min_gap_minutes' => $minGapMinutes,
            'timezone' => $timezone,
            'updated_at' => $updatedAt,
        ]);

        json_response(200, [
            'device' => $deviceView,
            'planned_count' => $plannedCount,
            'triggers' => fetch_device_triggers($pdo, $deviceId),
        ]);
    }

    if ($method === 'GET' && $route === '/device/triggers') {
        $secret = get_bearer_token();
        $deviceId = trim((string) ($_SERVER['HTTP_X_DEVICE_ID'] ?? ($_GET['device_id'] ?? '')));

        if ($secret === null || $deviceId === '') {
            json_response(401, ['error' => 'Authentifizierung erforderlich']);
        }

        $pdo = get_db();
        $stmt = $pdo->prepare('SELECT * FROM devices WHERE device_id = :device_id');
        $stmt->execute([':device_id' => $deviceId]);
        $existing = $stmt->fetch();

        if (!is_array($existing)) {
            json_response(404, ['error' => 'Gerät nicht registriert']);
        }
        if (!verify_device_secret($secret, (string) $existing['device_secret_hash'])) {
            json_response(401, ['error' => 'Ungültiges Geräte-Secret']);
        }

        json_response(200, [
            'device' => to_public_device($existing),
            'triggers' => fetch_device_triggers($pdo, $deviceId),
        ]);
    }

    if ($method === 'DELETE' && $route === '/device') {
        $secret = get_bearer_token();
        $body = read_json_body();
        $deviceId = trim((string) ($_SERVER['HTTP_X_DEVICE_ID'] ?? ($body['device_id'] ?? '')));

        if ($secret === null || $deviceId === '') {
            json_response(401, ['error' => 'Authentifizierung erforderlich']);
        }

        $pdo = get_db();
        $stmt = $pdo->prepare('SELECT device_secret_hash FROM devices WHERE device_id = :device_id');
        $stmt->execute([':device_id' => $deviceId]);
        $existing = $stmt->fetch();

        if (!is_array($existing)) {
            json_response(200, ['deleted' => true]);
        }
        if (!verify_device_secret($secret, (string) $existing['device_secret_hash'])) {
            json_response(401, ['error' => 'Ungültiges Geräte-Secret']);
        }

        $del = $pdo->prepare('DELETE FROM devices WHERE device_id = :device_id');
        $del->execute([':device_id' => $deviceId]);

        json_response(200, ['deleted' => true]);
    }

    if ($method === 'POST' && $route === '/device/test-push') {
        $secret = get_bearer_token();
        $body = read_json_body();
        $deviceId = trim((string) ($_SERVER['HTTP_X_DEVICE_ID'] ?? ($body['device_id'] ?? '')));

        if ($secret === null || $deviceId === '') {
            json_response(401, ['error' => 'Authentifizierung erforderlich']);
        }

        $pdo = get_db();
        $stmt = $pdo->prepare('SELECT * FROM devices WHERE device_id = :device_id');
        $stmt->execute([':device_id' => $deviceId]);
        $device = $stmt->fetch();

        if (!is_array($device)) {
            json_response(404, ['error' => 'Gerät nicht registriert']);
        }
        if (!verify_device_secret($secret, (string) $device['device_secret_hash'])) {
            json_response(401, ['error' => 'Ungültiges Geräte-Secret']);
        }

        $autoload = __DIR__ . '/vendor/autoload.php';
        if (!file_exists($autoload)) {
            json_response(500, ['error' => 'Composer-Abhängigkeiten (/vendor/) fehlen. Bitte composer install ausführen.']);
        }
        require_once $autoload;

        $webPush = new \Minishlink\WebPush\WebPush([
            'VAPID' => [
                'subject' => VAPID_SUBJECT,
                'publicKey' => VAPID_PUBLIC_KEY,
                'privateKey' => VAPID_PRIVATE_KEY,
            ],
        ]);

        $subscription = \Minishlink\WebPush\Subscription::create([
            'endpoint' => (string) $device['endpoint'],
            'publicKey' => (string) $device['p256dh'],
            'authToken' => (string) $device['auth'],
        ]);

        $payload = json_encode([
            'title' => 'Kurze Erinnerung',
            'body' => 'Zeit für einen kurzen Eintrag in deinem Formular.',
            'tag' => 'notificationpwa-reminder',
            'url' => '?from=push',
        ], JSON_UNESCAPED_UNICODE);

        $report = $webPush->sendOneNotification($subscription, $payload ?: '', ['TTL' => 300]);
        if ($report->isSuccess()) {
            json_response(200, ['ok' => true]);
        }

        $statusCode = $report->getResponse() ? $report->getResponse()->getStatusCode() : 502;
        if ($statusCode === 404 || $statusCode === 410) {
            $del = $pdo->prepare('DELETE FROM devices WHERE device_id = :device_id');
            $del->execute([':device_id' => $deviceId]);
            json_response($statusCode, [
                'ok' => false,
                'deletedDevice' => true,
                'error' => 'Push-Endpoint ungültig, Gerät entfernt',
            ]);
        }

        json_response($statusCode >= 400 ? $statusCode : 502, [
            'ok' => false,
            'error' => 'Push-Versand fehlgeschlagen (' . $statusCode . ')',
        ]);
    }

    json_response(404, ['error' => 'Endpunkt nicht gefunden']);
} catch (Throwable $e) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('NotificationPWA API error: ' . $e->getMessage());
    json_response(500, ['error' => 'Interner Serverfehler']);
}
