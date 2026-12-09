# ImpulsLog

PWA mit lokalem Formular und PHP-/SQLite-Backend für Web-Push-Erinnerungen.
Node.js wird nur für die Frontend-Entwicklung und den Build benötigt.

## Lokal entwickeln

Voraussetzungen: Node.js für Vite, PHP mit PDO SQLite, OpenSSL und cURL sowie
Composer. Im Verzeichnis `app`:

1. `composer install` und `npm install` ausführen.
2. In einem Terminal das PHP-Backend starten:
   `php -S 127.0.0.1:8000`
3. In einem zweiten Terminal `npm run dev` ausführen und
   `http://localhost:3000` öffnen. Vite leitet `/api` an PHP weiter.

Für Push müssen gültige, dauerhaft gleiche VAPID-Schlüssel und ein Kontakt als
Umgebungsvariablen `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` und `VAPID_SUBJECT`
beim PHP-Prozess gesetzt sein; siehe `config.php`. Der PHP-Entwicklungsserver
ist nur für lokale Tests gedacht und wertet `.htaccess` nicht aus.

## Bereitstellung

`npm run build` erzeugt das Frontend in `dist`. Dessen Inhalt zusammen mit
`api.php`, `send.php`, `config.php`, `lib/`, `vendor/`, `data.sqlite/` und
`.htaccess` auf dem PHP-Webspace bereitstellen. Die Datenbank und Konfiguration
müssen vor direktem HTTP-Zugriff geschützt sein; HTTPS ist erforderlich.

Für den Versand `send.php` alle ein bis fünf Minuten per Cron ausführen. Bei
einem Web-Cron `CRON_SECRET` setzen und den Aufruf entsprechend absichern.
Ein manueller Scheduler-Aufruf aus der PWA ist nicht vorgesehen.
