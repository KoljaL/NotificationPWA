<?php
declare(strict_types=1);

// Direkten HTTP-Aufruf verhindern
if (PHP_SAPI !== 'cli' && isset($_SERVER['SCRIPT_FILENAME']) && realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    http_response_code(403);
    exit('Forbidden');
}

// Pfad zur SQLite-Datenbank (nicht öffentlich über HTTP erreichbar)
define('DB_PATH', __DIR__ . '/data.sqlite/impulslog.sqlite');

// VAPID-Schlüssel für Web Push (mit minishlink/web-push VAPID::createVapidKeys() erzeugen)
define('VAPID_SUBJECT', getenv('VAPID_SUBJECT') ?: 'mailto:admin@example.com');
define('VAPID_PUBLIC_KEY', getenv('VAPID_PUBLIC_KEY') ?: 'REPLACE_WITH_VAPID_PUBLIC_KEY');
define('VAPID_PRIVATE_KEY', getenv('VAPID_PRIVATE_KEY') ?: 'REPLACE_WITH_VAPID_PRIVATE_KEY');

// Optionales Schutz-Token für den ALL-INKL Web-Cron Aufruf von /send.php?token=...
define('CRON_SECRET', getenv('CRON_SECRET') ?: '');

// Verwaiste Geräte nach X Tagen Inaktivität bereinigen (0 = deaktiviert)
define('ORPHAN_RETENTION_DAYS', 30);
