# Konzept: Zeitgesteuerte Push-Erinnerungen als PWA

## 1. Ziel

Dieses Proof of Concept (PoC) ist eine plattformübergreifende PWA, die
den Nutzer mit zufällig über einen gewählten Zeitraum verteilten
Web-Push-Nachrichten an die Bearbeitung eines Formulars erinnert.
Besonders auf die Nutzung auf Smartphones (Android/iOS) mit den gängigen Browsern (Firefox, Chorme, Safari) ausgelegt.
Das Backend soll auf einem PHP Webspace (All-Inkl) lauffähog sein.

Der Nutzer legt fest:

- Start- und Endzeit,
- gewünschte Anzahl Erinnerungen pro Tag,
- optionalen Mindestabstand,
- IANA-Zeitzone.

Das Backend berechnet und versendet neutrale Push-Signale. Alle
Formulardaten bleiben lokal in IndexedDB.

## 2. PoC-Grenzen

- kein Benutzerkonto oder Passwort,
- keine Formular-Synchronisierung,
- eine PushSubscription je Gerät,
- SQLite,
- PHP auf ALL-INKL,
- Web-Cron alle ein bis fünf Minuten.

## 3. Architektur

### PWA

Die PWA verwaltet:

- eine stabile, beim ersten Start erzeugte Geräte-ID,
- ein zufälliges Geräte-Secret,
- die PushSubscription,
- die Einstellungen,
- die lokalen Formulardaten.

Das Geräte-Secret wird lokal gespeichert und bei API-Aufrufen als
Bearer-Token verwendet. Es schützt den PoC-Gerätedatensatz vor einfachen
unbefugten Änderungen.

### Service Worker

Der Service Worker:

- empfängt Push-Nachrichten,
- zeigt eine neutrale Benachrichtigung,
- fokussiert ein bestehendes PWA-Fenster oder öffnet die PWA,
- öffnet nach Möglichkeit das Formular für einen neuen leeren Eintrag und
  verwirft dabei den ungespeicherten Entwurf; gespeicherte Einträge bleiben,
- bietet bei Unterstützung „Öffnen“ und „Abbrechen“ an; „Abbrechen“
  schließt nur die aktuelle Meldung und verändert keine zukünftigen Trigger.

Ohne Aktionsbuttons bleibt der Benachrichtigungstipp der Öffnungspfad; das
Verwerfen erfolgt über die System-UI. Aktionsbuttons, direkte Navigation und
Klickverarbeitung sind nicht überall verfügbar. Fehlen sowohl Klickverarbeitung
als auch direkte Navigation, kann nur die Standard-Startseite geöffnet werden
und das Zurücksetzen des Entwurfs ist nicht zuverlässig an den Push-Klick
gekoppelt. Der Browser entscheidet, ob ein App-Fenster oder ein Tab geöffnet
wird.

### Backend

Das Backend verwaltet Geräte, Einstellungen, geplante Trigger und
Push-Versand. Es erhält keine Formularinhalte oder Bearbeitungsstände.

## 4. Datenmodell

### `devices`

- `device_id`
- `device_secret_hash`
- `endpoint`
- `p256dh`
- `auth`
- `start_minute`
- `end_minute`
- `daily_count`
- `min_gap_minutes`
- `timezone`
- `updated_at`

### `triggers`

- `id`
- `device_id`
- `scheduled_at` als UTC-Zeitpunkt
- `status`: `pending`, `sending`, `sent`, `failed` oder `skipped`
- `attempt_count`
- `last_error`

Die Geräte-ID bleibt bei Änderungen der PushSubscription unverändert.
Eine erneuerte Subscription aktualisiert denselben Datensatz.

## 5. API

### `PUT /api/device`

Registriert oder aktualisiert ein Gerät. Die PWA sendet:

- Geräte-ID und Geräte-Secret,
- Subscription mit `endpoint`, `p256dh` und `auth`,
- Start- und Endzeit,
- gewünschte Anzahl,
- Mindestabstand,
- IANA-Zeitzone.

Das Backend prüft das Secret und antwortet mit der gespeicherten
Konfiguration und der tatsächlich geplanten Anzahl.

Bei falscher Geräte-ID oder Secret wird `401` zurückgegeben.

Bei einer Konfigurationsänderung werden noch offene Trigger des
laufenden lokalen Tages verworfen und neu geplant. Bereits versendete
Trigger werden nicht zurückgerufen oder verändert.

### `DELETE /api/device`

Löscht bei gültigem Geräte-Secret:

- den Gerätedatensatz,
- alle zukünftigen Trigger,
- die Zuordnung zur PushSubscription.

Die PWA meldet die lokale Subscription nach Möglichkeit beim
Push-Dienst ab.

Es werden keine separaten Endpunkte für Subscription- oder
Zeitzonenänderungen benötigt. Jede Änderung verwendet `PUT /api/device`
mit der vollständigen aktuellen Konfiguration.

## 6. Push-Berechtigung

Die Berechtigungsabfrage erfolgt ausschließlich nach einer bewussten
Nutzeraktion.

Die PWA prüft vor der Aktivierung:

- Service Worker,
- Push API,
- PushManager,
- Notification API,
- Installationsmodus.

Auf iOS/iPadOS ab Version 16.4 muss die PWA zum Home-Bildschirm
hinzugefügt worden sein.

Nicht unterstützte Plattformen erhalten eine verständliche Nachricht.
Die lokale Formularfunktion bleibt davon unberührt.

## 7. Zeitplanung

Für den PoC wird ein Jitter-Slot-Verfahren verwendet:

1. Das Zeitfenster wird in so viele gleich große Slots geteilt, wie
   Erinnerungen gewünscht sind.
2. In jedem Slot wird ein zufälliger Zeitpunkt bestimmt.
3. Die Zeiten werden sortiert.
4. Lokale Zeitpunkte werden in UTC umgerechnet und gespeichert.

Beispiel: 08:00 bis 20:00 Uhr und sechs Erinnerungen ergeben sechs
zweistündige Slots.

### Mindestabstand

Der Mindestabstand ist optional. Wenn Anzahl und Mindestabstand nicht in
das Zeitfenster passen, begrenzt das Backend die Anzahl auf den maximal
möglichen Wert und meldet diesen als `planned_count`.

Gewünschte Anzahl und tatsächliche geplante Anzahl bleiben getrennt.

### Zeitfenster über Mitternacht

Wenn Endzeit kleiner oder gleich Startzeit ist, liegt das Ende am
folgenden Kalendertag.

### Sommer-/Winterzeit

Die Berechnung verwendet IANA-Zeitzonen und keine festen UTC-Offsets.

Für den PoC gilt:

- nicht existierende lokale Zeiten werden zur nächsten gültigen Zeit
  verschoben,
- doppelt vorkommende lokale Zeiten werden der ersten gültigen Zeit
  zugeordnet,
- Fehler werden nicht geplant.

## 8. Scheduler

Ein Web-Cron ruft den Scheduler mindestens alle fünf Minuten auf.

Für fällige Trigger gilt:

1. Status auf `sending` setzen,
2. Push mit VAPID versenden,
3. erfolgreiche Annahme als `sent` dokumentieren,
4. temporäre Fehler als `failed` behandeln,
5. veraltete Trigger als `skipped` behandeln,
6. bei `404` oder `410` Gerät und Trigger löschen.

Die Zustellung soll maximal fünf Minuten verspätet erfolgen. Eine
sekundengenaue oder Exactly-once-Zustellung ist nicht möglich.

Sind mehrere Trigger eines Geräts gleichzeitig verfallen, wird pro
Cron-Lauf höchstens einer versendet. Die übrigen werden verworfen.
Verpasste Erinnerungen werden nicht nachträglich gesammelt.

## 9. Fehlerbehandlung

| Push-Antwort | Verhalten                            |
| ------------ | ------------------------------------ |
| `404`, `410` | Subscription und Gerät löschen       |
| `400`        | Konfiguration oder Payload prüfen    |
| `401`, `403` | VAPID-Konfiguration prüfen           |
| `429`        | Kurz warten und begrenzt wiederholen |
| `500`, `503` | Begrenzte Wiederholungsversuche      |

Andere Fehler führen nicht automatisch zur Löschung der Subscription.

Parallel laufende Cron-Jobs verwenden den Status `sending`, um denselben
Trigger nicht mehrfach zu übernehmen.

## 10. Datenschutz

Lokal gespeichert werden:

- Formularinhalte,
- Nutzereingaben,
- Geräte-ID,
- Geräte-Secret,
- Einstellungen,
- Anwendungszustand.

Auf dem Backend werden gespeichert:

- Geräte-ID und gehashtes Geräte-Secret,
- PushSubscription,
- Zeitfenster,
- Zeitzone,
- gewünschte und geplante Anzahl,
- UTC-Zeitpunkte,
- technische Versandstatuswerte.

Push-Endpoints, Verschlüsselungsschlüssel und Geräte-Secrets dürfen nicht
öffentlich oder unverschlüsselt gespeichert werden.

Die Datenbankdatei und PHP-Konfiguration dürfen nicht direkt über HTTP
zugänglich sein. Kommunikation erfolgt nur über HTTPS.

## 11. ALL-INKL-Implementierung

Einfach strukturierter Backend-Aufbau:

- `/api/api.php` für die PWA-Schnittstelle unter `/api/*`,
- `/api/send.php` für den Scheduler,
- `/api/config.php`,
- `/api/vendor/` für die PHP-Web-Push-Bibliothek,
- `/api/data.sqlite/` als Datenbankverzeichnis

SQLite verwendet WAL-Modus und Busy Timeout. Der Web-Cron läuft alle ein
bis fünf Minuten.

Für den PoC sind keine Queue, kein Broker und kein zusätzlicher
Benutzerdienst erforderlich.

### Lokale Entwicklung

Voraussetzungen sind PHP mit PDO SQLite, OpenSSL und cURL sowie Composer.
Die Anwendung benötigt keinen JavaScript-Build. Im Repository-Root:

1. `cd api && composer install` ausführen.
2. PHP-Backend samt `/api/*`-Routing starten:
   `cd .. && php -S 127.0.0.1:8000 router.php`
3. `http://127.0.0.1:8000` im Browser öffnen.

Für Web-Push müssen beim PHP-Prozess die dauerhaft gleichen VAPID-Schlüssel
und ein Kontakt als Umgebungsvariablen `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY` und `VAPID_SUBJECT` gesetzt sein. `api/config.php` liest
diese Werte lokal aus der Prozessumgebung. Für einen Web-Cron-Aufruf muss
zusätzlich `CRON_SECRET` gesetzt sein. Der PHP-Entwicklungsserver ist nur für
lokale Tests gedacht und wertet `.htaccess` nicht aus.

### Bereitstellung und Scheduler

Den Anwendungsinhalt in das Webroot oder ein Unterverzeichnis (zum Beispiel
`/notification/`) hochladen. Benötigt werden Frontend und Backend gemeinsam:
`index.html`, `sw.js`, `manifest.webmanifest`, `.htaccess`, `js/`, `css/`,
`img/` und `api/`. Die Composer-Abhängigkeiten müssen in `api/vendor/`
vorhanden sein. Es ist kein JavaScript-Build erforderlich.

HTTPS ist erforderlich. `api/config.php` und `api/data.sqlite/` dürfen nicht
direkt über HTTP erreichbar sein. `api/data.sqlite/` ist der in der
PHP-Konfiguration eingestellte SQLite-Pfad; SQLite-Laufzeitdateien werden
nicht mit Git übertragen.

Die VAPID-Werte und `CRON_SECRET` können auf dem Webspace in
`ENV/notification-secrets.env` außerhalb des Domain-Webroots abgelegt werden.
`api/config.php` liest diese Datei relativ zum Installationspfad ein. Liegt
die App beispielsweise unter `w011e9e8/rasal.de/notification/`, ist der
private Dateipfad `w011e9e8/ENV/notification-secrets.env`. Die Datei
`notification-secrets.env` im Projekt ist eine Platzhaltervorlage; ersetze
die Werte und kopiere sie manuell in das private Verzeichnis. Sie wird von Git
ignoriert und darf nicht in das öffentliche App-Verzeichnis hochgeladen
werden.

`api/send.php` muss alle ein bis fünf Minuten per Cron aufgerufen werden.
Bevorzugt wird der CLI-Aufruf mit PHP. Bei einem Web-Cron muss
`CRON_SECRET` konfiguriert sein; `/api/send.php` erwartet den Token als
Query-Parameter `token` oder im Header `X-Cron-Token`. Bei einer Installation
in einem Unterverzeichnis lautet der Pfad beispielsweise
`/notification/api/send.php`. Ohne konfiguriertes Secret wird ein
Web-Cron-Aufruf abgewiesen. Beim Einrichten des Web-Cron-Auftrags bei ALL-INKL
müssen zusätzlich HTTP-Benutzername und HTTP-Passwort angegeben werden. Diese
HTTP-Zugangsdaten sind getrennt vom `CRON_SECRET` zu konfigurieren und dürfen
nicht in den Quellcode oder ins Repository übernommen werden. Ein manueller
Scheduler-Aufruf aus der PWA ist nicht vorgesehen.

### Upload mit der VS-Code-Erweiterung

Für den Upload kann die VS-Code-Erweiterung (zum Beispiel
`Natizyskunk.sftp`) verwendet werden. In `.vscode/sftp.json` muss `context`
auf `.` zeigen, damit Frontend und `api/` gemeinsam übertragen werden;
`remotePath` muss auf das Installationsverzeichnis auf dem Server zeigen.
Bei Verbindung über Port 21 wird explizites FTPS verwendet, nicht
SSH/SFTP.

Zugangsdaten dürfen nicht eingecheckt oder hochgeladen werden.
`.vscode/sftp.json` ist in Git ausgeschlossen. Den Upload über die
Befehlspalette mit `SFTP: Upload Project` starten. Lokale SQLite-Datenbanken
und Zugangsdaten nicht hochladen. Automatischer Upload beim Speichern und
automatisches Löschen auf dem Server sollten deaktiviert bleiben.

## 12. Wartung und Löschung

Beim Deaktivieren der Erinnerungen löscht die PWA:

1. das Gerät über `DELETE /api/device`,
2. die lokale Subscription nach Möglichkeit,
3. die lokale Benachrichtigungskonfiguration.

Verwaiste Geräte können optional nach 30 Tagen Inaktivität entfernt
werden.

Logs dürfen keine Push-Endpoints, Verschlüsselungsschlüssel,
Geräte-Secrets oder Formularinhalte enthalten.
