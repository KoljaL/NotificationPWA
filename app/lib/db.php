<?php
declare(strict_types=1);

function get_db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $dir = dirname(DB_PATH);
    if (!is_dir($dir)) {
        mkdir($dir, 0750, true);
    }

    $pdo = new PDO('sqlite:' . DB_PATH, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);

    // Konzept-PoC.md §11: SQLite WAL-Modus und Busy Timeout
    $pdo->exec('PRAGMA journal_mode = WAL;');
    $pdo->exec('PRAGMA busy_timeout = 5000;');
    $pdo->exec('PRAGMA foreign_keys = ON;');

    $pdo->exec('
        CREATE TABLE IF NOT EXISTS devices (
            device_id TEXT PRIMARY KEY,
            device_secret_hash TEXT NOT NULL,
            endpoint TEXT NOT NULL,
            p256dh TEXT NOT NULL,
            auth TEXT NOT NULL,
            start_minute INTEGER NOT NULL,
            end_minute INTEGER NOT NULL,
            daily_count INTEGER NOT NULL,
            planned_count INTEGER NOT NULL,
            min_gap_minutes INTEGER NOT NULL DEFAULT 0,
            timezone TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
    ');

    $pdo->exec('
        CREATE TABLE IF NOT EXISTS triggers (
            id TEXT PRIMARY KEY,
            device_id TEXT NOT NULL,
            scheduled_at TEXT NOT NULL,
            local_date TEXT NOT NULL,
            status TEXT NOT NULL,
            attempt_count INTEGER NOT NULL DEFAULT 0,
            last_error TEXT DEFAULT NULL,
            FOREIGN KEY (device_id) REFERENCES devices(device_id) ON DELETE CASCADE
        );
    ');

    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_triggers_due ON triggers (status, scheduled_at);');
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_triggers_device ON triggers (device_id, scheduled_at);');

    return $pdo;
}

function generate_uuid_v4(): string
{
    $bytes = random_bytes(16);
    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
}

function hash_device_secret(string $secret): string
{
    return hash('sha256', $secret);
}

function verify_device_secret(string $secret, string $storedHash): bool
{
    return hash_equals($storedHash, hash_device_secret($secret));
}
