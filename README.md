# ImpulsLog

PWA mit Vanilla-JavaScript-Frontend und PHP-/SQLite-Backend für Web-Push-Erinnerungen.
Für Betrieb und Entwicklung wird kein JavaScript-Build benötigt.

## Lokal entwickeln

Voraussetzungen: PHP mit PDO SQLite, OpenSSL und cURL sowie Composer.
Im Repository-Root:

1. `cd api && composer install` ausführen.
2. Das PHP-Backend inklusive `/api/*`-Routing starten:
   `cd .. && php -S 127.0.0.1:8000 router.php`
3. `http://127.0.0.1:8000` öffnen. PHP liefert Frontend und `/api/*`
   direkt aus.

Für Push müssen gültige, dauerhaft gleiche VAPID-Schlüssel und ein Kontakt als
Umgebungsvariablen `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` und `VAPID_SUBJECT`
beim PHP-Prozess gesetzt sein; sie werden in `api/config.php` gelesen. Für
einen Web-Cron muss zusätzlich `CRON_SECRET` gesetzt sein. Der
PHP-Entwicklungsserver ist nur für lokale Tests gedacht und wertet `.htaccess`
nicht aus.

## Bereitstellung

Den Repository-Inhalt ins Webroot oder in ein Unterverzeichnis wie
`/notification/` hochladen: `index.html`, `sw.js`,
`manifest.webmanifest`, `.htaccess`, `js/`, `css/`, `img/` und `api/`.
Composer-Abhängigkeiten müssen in `api/vendor/` vorhanden sein.
`api/config.php` und `api/data.sqlite/` dürfen nicht direkt per HTTP erreichbar
sein; HTTPS ist erforderlich. `api/data.sqlite/` ist der aktuell in der
PHP-Konfiguration eingestellte SQLite-Pfad. SQLite-Laufzeitdateien werden
nicht mit Git übertragen.

Für den Versand `api/send.php` alle ein bis fünf Minuten per Cron ausführen.
Bevorzugt den CLI-Aufruf mit PHP verwenden. Bei einem Web-Cron muss
`CRON_SECRET` gesetzt sein; der Endpunkt `/api/send.php` erwartet dann den
Token als Query-Parameter `token` oder als Header `X-Cron-Token` (bei
Installation im Unterverzeichnis z. B. `/notification/api/send.php`). Ohne
konfiguriertes Secret wird ein Web-Cron-Aufruf abgewiesen. Ein manueller
Scheduler-Aufruf aus der PWA ist nicht vorgesehen.

### Backend-Upload mit VS Code

Die lokale Konfiguration in `.vscode/sftp.json` verwendet die
VS-Code-Erweiterung (z. B. Natizyskunk.sftp). `context` muss auf `.` und
`remotePath` auf das Installationsverzeichnis zeigen, damit Frontend und `api/` gemeinsam
hochgeladen werden. Wegen Port 21 wird explizites FTPS verwendet, nicht
SSH/SFTP. Zugangsdaten nicht einchecken; `.vscode/sftp.json` ist in Git
ausgeschlossen.

Über die Befehlspalette `SFTP: Upload Project` ausführen. Lokale
SQLite-Datenbanken und Zugangsdaten dürfen nicht hochgeladen werden.
Automatischer Upload beim Speichern und Löschen auf dem Server sollte
deaktiviert bleiben. `remotePath` an den FTP-Kontostamm anpassen.
