# ImpulsLog

PWA mit Vanilla-JavaScript-Frontend und PHP-/SQLite-Backend für Web-Push-Erinnerungen.
Für Betrieb und Entwicklung wird kein JavaScript-Build benötigt.

## Lokal entwickeln

Voraussetzungen: PHP mit PDO SQLite, OpenSSL und cURL sowie Composer.
Im Verzeichnis `app`:

1. `composer install` ausführen.
2. Das PHP-Backend inklusive `/api/*`-Routing starten:
   `php -S 127.0.0.1:8000 router.php`
3. `http://127.0.0.1:8000` öffnen. PHP liefert Frontend und `/api/*`
   direkt aus.

Für Push müssen gültige, dauerhaft gleiche VAPID-Schlüssel und ein Kontakt als
Umgebungsvariablen `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` und `VAPID_SUBJECT`
beim PHP-Prozess gesetzt sein; siehe `config.php`. Der PHP-Entwicklungsserver
ist nur für lokale Tests gedacht und wertet `.htaccess` nicht aus.

## Bereitstellung

Den gesamten Inhalt des Verzeichnisses `app` beziehungsweise bei Apache die
Quell-Dateien `index.html`, `src/`, `public/` (über das Webroot zugänglich),
`api.php`, `send.php`, `config.php`, `lib/`, `vendor/`, `data.sqlite/` und
`.htaccess` bereitstellen. Die Datenbank und Konfiguration müssen vor direktem
HTTP-Zugriff geschützt sein; HTTPS ist erforderlich.

Für den Versand `send.php` alle ein bis fünf Minuten per Cron ausführen. Bei
einem Web-Cron `CRON_SECRET` setzen und den Aufruf entsprechend absichern.
Ein manueller Scheduler-Aufruf aus der PWA ist nicht vorgesehen.

### Backend-Upload mit VS Code

Die lokale Konfiguration in `../.vscode/sftp.json` verwendet die SFTP-Erweiterung
(z. B. Natizyskunk.sftp), um das PHP-Backend aus `app` in `/api` relativ zum
FTP-Kontostamm hochzuladen. Wegen Port 21 wird explizites FTPS verwendet, nicht
SSH/SFTP. Das Passwort wird beim Verbinden abgefragt und nicht gespeichert.
Die Verbindungsdatei ist in Git ausgeschlossen.

Über die Befehlspalette `SFTP: Upload Project` ausführen. PHP-Dateien, `lib/`,
`vendor/` und die `.htaccess`-Schutzdateien werden übertragen; Frontend,
Entwicklungsdateien und lokale SQLite-Datenbanken bleiben ausgeschlossen.
Automatischer Upload beim Speichern und Löschen auf dem Server sind deaktiviert.
Bei abweichendem FTP-Kontostamm muss `remotePath` angepasst werden.

Dies konfiguriert nur den Dateitransfer. Das bestehende Apache-Routing ist für
die gemeinsame Bereitstellung von Frontend und Backend ausgelegt; für ein
separates Backend in `/api` muss das Routing auf dem Server dazu passen.
