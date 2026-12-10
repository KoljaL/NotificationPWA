<?php
declare(strict_types=1);

use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/lib/db.php';

// Web-Cron requires a configured secret and a matching token.
if (PHP_SAPI !== 'cli') {
    if (CRON_SECRET === '') {
        http_response_code(503);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['error' => 'Web-Cron ist nicht konfiguriert']);
        exit;
    }

    $provided = (string) ($_GET['token'] ?? ($_SERVER['HTTP_X_CRON_TOKEN'] ?? ''));
    if (!hash_equals(CRON_SECRET, $provided)) {
        http_response_code(403);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['error' => 'Forbidden']);
        exit;
    }
}

$autoload = __DIR__ . '/vendor/autoload.php';
if (!file_exists($autoload)) {
    $msg = 'Composer /vendor/autoload.php nicht gefunden.';
    if (PHP_SAPI !== 'cli') {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['error' => $msg]);
    } else {
        fwrite(STDERR, $msg . PHP_EOL);
    }
    exit(1);
}
require_once $autoload;

$pdo = get_db();
$nowUtc = new DateTimeImmutable('now', new DateTimeZone('UTC'));
$nowIso = $nowUtc->format('Y-m-d\TH:i:s\Z');

$summary = [
    'checked' => 0,
    'sent' => 0,
    'skipped' => 0,
    'failed' => 0,
    'deletedDevices' => 0,
];

// Fällige pending-Trigger abrufen
$stmt = $pdo->prepare("
    SELECT t.id, t.device_id, t.scheduled_at, d.endpoint, d.p256dh, d.auth
    FROM triggers t
    INNER JOIN devices d ON d.device_id = t.device_id
    WHERE t.status = 'pending' AND t.scheduled_at <= :now_iso
    ORDER BY t.scheduled_at ASC
");
$stmt->execute([':now_iso' => $nowIso]);
$dueRows = $stmt->fetchAll();

$summary['checked'] = count($dueRows);

// Pro Gerät gruppieren (Konzept-PoC.md §8: maximal 1 verfallener Trigger je Gerät/Lauf)
$byDevice = [];
foreach ($dueRows as $row) {
    $byDevice[$row['device_id']][] = $row;
}

$webPush = new WebPush([
    'VAPID' => [
        'subject' => VAPID_SUBJECT,
        'publicKey' => VAPID_PUBLIC_KEY,
        'privateKey' => VAPID_PRIVATE_KEY,
    ],
]);
$webPush->setReuseVAPIDHeaders(true);

$payload = json_encode([
    'title' => 'Kurze Erinnerung',
    'body' => 'Zeit für einen kurzen Eintrag in deinem Formular.',
    'tag' => 'notificationpwa-reminder',
    'url' => '?from=push',
], JSON_UNESCAPED_UNICODE);

$skipStmt = $pdo->prepare("UPDATE triggers SET status = 'skipped', last_error = :err WHERE id = :id AND status = 'pending'");
$claimStmt = $pdo->prepare("UPDATE triggers SET status = 'sending', attempt_count = attempt_count + 1 WHERE id = :id AND status = 'pending'");
$markSentStmt = $pdo->prepare("UPDATE triggers SET status = 'sent', last_error = NULL WHERE id = :id");
$markFailedStmt = $pdo->prepare("UPDATE triggers SET status = 'failed', last_error = :err WHERE id = :id");
$deleteDeviceStmt = $pdo->prepare('DELETE FROM devices WHERE device_id = :device_id');

foreach ($byDevice as $deviceId => $rows) {
    $count = count($rows);
    for ($i = 0; $i < $count - 1; $i++) {
        $skipStmt->execute([
            ':id' => $rows[$i]['id'],
            ':err' => 'Verfallen (neuerer Trigger aktiv)',
        ]);
        if ($skipStmt->rowCount() > 0) {
            $summary['skipped']++;
        }
    }

    $target = $rows[$count - 1];
    $claimStmt->execute([':id' => $target['id']]);
    if ($claimStmt->rowCount() === 0) {
        // Bereits von parallelem Cron-Lauf übernommen
        continue;
    }

    try {
        $subscription = Subscription::create([
            'endpoint' => (string) $target['endpoint'],
            'publicKey' => (string) $target['p256dh'],
            'authToken' => (string) $target['auth'],
        ]);

        $report = $webPush->sendOneNotification($subscription, $payload ?: '', ['TTL' => 300]);

        if ($report->isSuccess()) {
            $markSentStmt->execute([':id' => $target['id']]);
            $summary['sent']++;
            continue;
        }

        $statusCode = $report->getResponse() ? $report->getResponse()->getStatusCode() : 0;

        // Konzept-PoC.md §9 Fehlerbehandlung
        if ($statusCode === 404 || $statusCode === 410) {
            $deleteDeviceStmt->execute([':device_id' => $deviceId]);
            $summary['deletedDevices']++;
            continue;
        }

        $errorLabel = match ($statusCode) {
            400 => 'Ungültige Push-Anfrage (400)',
            401, 403 => 'VAPID-Autorisierung prüfen (' . $statusCode . ')',
            429 => 'Rate-Limit Push-Dienst (429)',
            500, 503 => 'Temporärer Push-Dienstfehler (' . $statusCode . ')',
            default => 'Push-Versand fehlgeschlagen (' . $statusCode . ')',
        };

        $markFailedStmt->execute([
            ':id' => $target['id'],
            ':err' => $errorLabel,
        ]);
        $summary['failed']++;
    } catch (Throwable) {
        // Keine sensiblen Endpunkte oder Schlüssel in Fehlertexten/Logs speichern
        $markFailedStmt->execute([
            ':id' => $target['id'],
            ':err' => 'Technischer Versandfehler',
        ]);
        $summary['failed']++;
    }
}

// Optional: verwaiste Geräte nach 30 Tagen Inaktivität bereinigen (Konzept-PoC.md §12)
if (ORPHAN_RETENTION_DAYS > 0) {
    $cutoff = $nowUtc->modify('-' . ORPHAN_RETENTION_DAYS . ' days')->format('Y-m-d\TH:i:s\Z');
    $cleanup = $pdo->prepare('DELETE FROM devices WHERE updated_at < :cutoff');
    $cleanup->execute([':cutoff' => $cutoff]);
}

if (PHP_SAPI !== 'cli') {
    header('Content-Type: application/json; charset=utf-8');
}
echo json_encode($summary, JSON_UNESCAPED_UNICODE) . PHP_EOL;
