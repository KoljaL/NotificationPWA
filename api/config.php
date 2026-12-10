<?php
declare(strict_types=1);

// Direkten HTTP-Aufruf verhindern
if (PHP_SAPI !== 'cli' && isset($_SERVER['SCRIPT_FILENAME']) && realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    http_response_code(403);
    exit('Forbidden');
}

$secretsFile = dirname(__DIR__, 3) . '/ENV/notification-secrets.env';
if (is_file($secretsFile)) {
    if (!is_readable($secretsFile)) {
        throw new RuntimeException('Die Secrets-Datei ist nicht lesbar.');
    }

    $secrets = parse_ini_file($secretsFile, false, INI_SCANNER_RAW);
    if ($secrets === false) {
        throw new RuntimeException('Die Secrets-Datei konnte nicht gelesen werden.');
    }

    foreach (['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'CRON_SECRET'] as $name) {
        if (isset($secrets[$name])) {
            putenv($name . '=' . $secrets[$name]);
        }
    }
}

// Pfad zur SQLite-Datenbank (nicht öffentlich über HTTP erreichbar)
define('DB_PATH', __DIR__ . '/data.sqlite/notificationpwa.sqlite');

// VAPID-Schlüssel für Web Push (mit minishlink/web-push VAPID::createVapidKeys() erzeugen)
define('VAPID_SUBJECT', getenv('VAPID_SUBJECT') ?: 'mailto:admin@example.com');
define('VAPID_PUBLIC_KEY', getenv('VAPID_PUBLIC_KEY') ?: 'REPLACE_WITH_VAPID_PUBLIC_KEY');
define('VAPID_PRIVATE_KEY', getenv('VAPID_PRIVATE_KEY') ?: 'REPLACE_WITH_VAPID_PRIVATE_KEY');

// Optionales Schutz-Token für den ALL-INKL Web-Cron Aufruf von /send.php?token=...
define('CRON_SECRET', getenv('CRON_SECRET') ?: '');

// Verwaiste Geräte nach X Tagen Inaktivität bereinigen (0 = deaktiviert)
define('ORPHAN_RETENTION_DAYS', 30);
