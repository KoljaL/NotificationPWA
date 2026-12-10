# NotificationPWA: Dateien, Aufgaben und Abhängigkeiten

## Einleitung

Diese Dokumentation erklärt die Dateien, die NotificationPWA für den Betrieb benötigt:
**Was macht die Datei? Wann wird sie verwendet? Wovon hängt sie ab?**
Sie beschreibt den tatsächlich vorhandenen Code, nicht nur das ursprüngliche Konzept.

NotificationPWA besteht aus drei Teilen:

1. **Browser-App:** Oberfläche, lokale Check-ins und Entwürfe.
2. **PHP-Backend:** Geräteverwaltung und Planung zufälliger Erinnerungszeitpunkte.
3. **Push-Versand:** Ein regelmäßig extern aufgerufener Versandjob übermittelt fällige Erinnerungen an den Push-Dienst des Browsers.

Check-in-Inhalte bleiben in der IndexedDB des jeweiligen Browsers. Das Backend
speichert Geräte, Push-Abonnements und Zeitpläne, aber keine Formularinhalte.
Der Service Worker ermöglicht Offline-Nutzung und verarbeitet Push-Ereignisse,
auch wenn kein App-Fenster geöffnet ist.

Alle eigenen Betriebsdateien werden einzeln beschrieben. Fremdbibliotheken unter
[api/vendor/](api/vendor/) werden je Paket erklärt; ihre internen Quell-, Test- und
Dokumentationsdateien werden nicht einzeln aufgelistet. Geheimwerte sind bewusst
nicht Bestandteil dieser Dokumentation.

## 1. Dateibaum

Pfade ohne Zusatz sind im Projekt vorhanden. Mit „erzeugt“ markierte Dateien
entstehen erst im Betrieb; die externe Secrets-Datei liegt außerhalb des Projekts.

```text
NotificationPWA/
|-- index.html                       Einstieg und HTML-Grundgerüst
|-- css/
|   `-- index.css                    Gestaltung der Oberfläche
|-- js/
|   |-- main.js                      App-Start, Darstellung und Benutzeraktionen
|   |-- diagnostics.js               Konsolenprotokoll, Speicherung, Export und Löschen
|   |-- db.js                        Lokale Daten in IndexedDB
|   |-- push.js                      Browser-Push und HTTP-Zugriffe auf die API
|   |-- pwa.js                       Installation, Service Worker und Updates
|   `-- ui-helpers.js                Formatierung und HTML-Escaping
|-- manifest.webmanifest             Installationsbeschreibung der PWA
|-- sw.js                            Offline-Cache und Push-Ereignisse
|-- img/
|   |-- icon.svg                     Browser-Favicon
|   |-- apple-touch-icon.png         Startbildschirm-Icon für Apple-Geräte
|   |-- pwa-192x192.png               App- und Benachrichtigungs-Icon
|   |-- pwa-512x512.png               Großes App-Icon
|   `-- pwa-maskable-512x512.png      Zuschneidbares App-Icon
|-- .htaccess                        Apache-Routing, Zugriffsschutz, Cache-Header
|-- api/
|   |-- api.php                      HTTP-API
|   |-- config.php                   Konfiguration und Laden externer Secrets
|   |-- send.php                     Versandjob für fällige Push-Erinnerungen
|   |-- lib/
|   |   |-- db.php                   SQLite-Verbindung und Datenbankschema
|   |   `-- scheduler.php            Zufällige Erinnerungszeitpunkte
|   |-- composer.json               Direkte PHP-Abhängigkeiten
|   |-- composer.lock               Festgeschriebene Paketversionen
|   |-- vendor/
|   |   |-- autoload.php            Einstieg in den Composer-Autoloader
|   |   |-- composer/               Generierter Autoloader und Paketmetadaten
|   |   `-- ...                     Fremdbibliotheken, siehe Abschnitt 5
|   `-- data.sqlite/                Bei Bedarf erzeugtes Datenverzeichnis
|       |-- notificationpwa.sqlite      Erzeugte Serverdatenbank
|       |-- notificationpwa.sqlite-wal  Temporäre SQLite-WAL-Datei, falls vorhanden
|       `-- notificationpwa.sqlite-shm  Temporäre SQLite-Speicherkoordination
|-- app/
|   `-- data.sqlite/
|       `-- .htaccess               Schutz eines aktuell nicht genutzten Pfads
|-- router.php                       Router für den lokalen PHP-Testserver
`-- notification-secrets.env         Lokale Secrets-Datei; nicht automatisch geladen

Außerhalb des Projekts:
`-- ENV/notification-secrets.env      Optional von config.php geladene Secrets-Datei
```

## 2. Browser-App: eigene Dateien

### [index.html](index.html)

- **Aufgabe:** Legt Sprache, Seitentitel, Metadaten und den leeren Container
  `#app` fest. Bindet Stylesheet, Manifest und Browser-/Apple-Icon ein.
- **Wann:** Bei einem normalen Seitenaufruf oder Reload; offline kann der
  Service Worker eine zuvor gespeicherte Fassung liefern.
- **Abhängigkeiten:** [css/index.css](css/index.css), [js/main.js](js/main.js),
  [js/diagnostics.js](js/diagnostics.js),
  [manifest.webmanifest](manifest.webmanifest), [img/icon.svg](img/icon.svg)
  und [img/apple-touch-icon.png](img/apple-touch-icon.png).
  Die eigentliche Oberfläche entsteht erst durch JavaScript.
  Das unabhängige Diagnosepanel ist bereits im HTML vorhanden.

### [js/diagnostics.js](js/diagnostics.js)

- **Aufgabe:** Erfasst Konsolenaufrufe und unbehandelte Fehler mit UTC-Zeit,
  Version, Quelle und Level, ohne die normale Konsole zu unterdrücken.
  Stellt das mobile Diagnosepanel mit JSON-Export und bestätigtem Löschen bereit.
- **Wann:** Als klassisches Skript vor dem App-Modul und über `importScripts`
  beim Worker-Start; unabhängig vom erfolgreichen App-Bootstrap.
- **Speicherung:** Browserlogs liegen in `localStorage` unter
  `notificationpwa-logs`. Workerlogs werden zunächst im IndexedDB-Puffer
  `notificationpwa-diagnostics` gespeichert und erst nach erfolgreicher
  Übernahme ins `localStorage` aus dem Puffer entfernt.
- **Datenschutz:** Keine automatische Übertragung; bekannte sensible
  Objektschlüssel werden maskiert. Freitext-Logs vor dem Teilen prüfen.
  Speicherfehler werden sichtbar gemeldet, es gibt keine automatische Kürzung.
- **Versionierung:** `VERSION` gemeinsam mit der Cache-Version in
  [sw.js](sw.js) erhöhen. Bestehende Einträge behalten ihre ursprüngliche Version.

### [css/index.css](css/index.css)

- **Aufgabe:** Definiert Farben, Typografie, Layout, Abstände, Bedienelemente,
  responsive Ansichten und Safe-Area-Abstände.
- **Wann:** Beim Laden der Seite und bei jeder Darstellung der Oberfläche.
- **Abhängigkeiten:** Die HTML-Struktur und Klassennamen aus
  [index.html](index.html) und [js/main.js](js/main.js). Verwendet Systemschriften;
  ein externer Schriftendienst ist dafür nicht nötig.

### [js/main.js](js/main.js)

- **Aufgabe:** Zentraler Einstiegspunkt. Initialisiert den App-Zustand,
  zeichnet die Tabs Formular, Verlauf, Zeitplan und Gerät und verarbeitet
  Eingaben, Speichern, Löschen, JSON-Export sowie Push-Aktionen.
- **Wann:** Sofort nach dem Laden als ES-Modul. Liest beim Start Identität,
  Konfiguration, Entwurf und Einträge aus IndexedDB. Danach reagiert es auf
  Benutzeraktionen und PWA-Zustandsänderungen.
- **Push-Einstieg:** Bei `?from=push` oder einer `PUSH_OPEN_FORM`-Nachricht
  wird der ungespeicherte Entwurf gelöscht und ein leeres Formular geöffnet.
  Bereits gespeicherte Einträge bleiben bestehen.
- **Abhängigkeiten:** [js/db.js](js/db.js), [js/push.js](js/push.js),
  [js/pwa.js](js/pwa.js), [js/ui-helpers.js](js/ui-helpers.js) und der Container
  `#app` aus [index.html](index.html).
- **Serverzugriff beim Start:** Nur bei lokal aktiviertem Push und vorhandenem
  Browser-Abonnement werden die Servertermine abgerufen. Meldet die API ein
  unbekanntes Gerät, registriert die App es erneut.

### [js/db.js](js/db.js)

- **Aufgabe:** Verwaltet die Browserdatenbank `impulslog-db` (unveränderte
  Kompatibilitätskennung, damit vorhandene Daten erhalten bleiben) mit den Stores
  `identity`, `config`, `draft` und `entries`. Erzeugt Geräte-ID und
  Geräte-Secret, speichert Zeitplaneinstellungen, Entwürfe und Check-ins.
- **Wann:** Beim App-Start sowie beim Bearbeiten, Speichern, Lesen und Löschen
  lokaler Daten. Datenbank und Stores werden bei Bedarf angelegt.
- **Besonderheit:** Entwurfsänderungen werden in einer Warteschlange
  geschrieben. Vor einem automatischen Update-Reload kann die App auf
  ausstehende Schreibvorgänge warten.
- **Abhängigkeiten:** Browser-APIs IndexedDB, Web Crypto und `Intl`.
  Wird von [js/main.js](js/main.js) genutzt; benötigt weder PHP noch SQLite.

### [js/push.js](js/push.js)

- **Aufgabe:** Prüft Push-Unterstützung, fragt nach Benachrichtigungserlaubnis,
  erstellt ein Browser-Push-Abonnement und kapselt die API-Aufrufe.
- **Wann:** Die Funktionsprüfung erfolgt beim Start und bei Zustandsänderungen.
  Die Erlaubnis wird erst beim bewussten Aktivieren beziehungsweise Speichern
  des Push-Zeitplans angefragt. Weitere Aufrufe erfolgen bei Vorschau,
  Test-Push, Gerätesynchronisierung und Deaktivierung.
- **Abhängigkeiten:** Service Worker, `PushManager`, `Notification`, `fetch`,
  die aktive Service-Worker-Registrierung und [api/api.php](api/api.php).
  Geräte-ID und Geräte-Secret kommen über [js/main.js](js/main.js) aus
  [js/db.js](js/db.js).
- **Adressierung:** API-Adressen werden relativ zur Moduladresse gebildet,
  sodass auch ein Deployment in einem Unterverzeichnis möglich ist.
- **Keine Formulardaten:** Überträgt nur Geräteidentität, Push-Abonnement
  und Zeitplanparameter, nicht Tätigkeit, Notiz oder Bewertungen.

### [js/pwa.js](js/pwa.js)

- **Aufgabe:** Verwaltet Installationsangebot, Installationsstatus,
  iOS-Erkennung und Online-/Offline-Status. Registriert den Service Worker
  und vermittelt dessen `PUSH_OPEN_FORM`-Nachrichten an die App.
- **Wann:** Initialisierung durch [js/main.js](js/main.js) beim Start.
  Updateprüfungen nach Registrierung, stündlich, beim Wiederverbinden und
  beim Sichtbarwerden der Seite, sofern der Browser online ist.
- **Updates:** Bei einem Controllerwechsel nach der erstmaligen Übernahme
  wird vor dem Reload auf Entwurfsschreibvorgänge gewartet. Schlägt das
  Warten fehl, wird nicht automatisch neu geladen.
- **Abhängigkeiten:** [sw.js](sw.js), Browser-PWA-/Service-Worker-APIs und
  die von [js/main.js](js/main.js) übergebenen Rückruffunktionen.

### [js/ui-helpers.js](js/ui-helpers.js)

- **Aufgabe:** Gemeinsame Hilfsfunktionen für HTML-Escaping, Uhrzeitumrechnung,
  Datumsformatierung, Zeitfensterbeschreibung, Zeitzonenauswahl und
  lesbare Terminstatus.
- **Wann:** Beim Rendern und beim Auslesen von Zeitplaneingaben.
- **Abhängigkeiten:** JavaScript-Standardfunktionen und `Intl`.
  Wird von [js/main.js](js/main.js) importiert; keine eigenen Serverzugriffe.

### [manifest.webmanifest](manifest.webmanifest)

- **Aufgabe:** Beschreibt App-Namen, Startadresse, Geltungsbereich,
  eigenständige Darstellung, Ausrichtung, Farben und Installations-Icons.
- **Wann:** Wenn der Browser die PWA-Metadaten einliest, die Installation
  vorbereitet oder die installierte App startet.
- **Abhängigkeiten:** Einbindung in [index.html](index.html) sowie
  [img/pwa-192x192.png](img/pwa-192x192.png),
  [img/pwa-512x512.png](img/pwa-512x512.png) und
  [img/pwa-maskable-512x512.png](img/pwa-maskable-512x512.png).
  Relative Startadresse und relativer Scope unterstützen Unterverzeichnisse.

### [sw.js](sw.js)

- **Aufgabe:** Separat vom Seitenfenster ausgeführter Service Worker für
  Offline-Nutzung, Cache-Versionierung, Push-Anzeige, Benachrichtigungsklicks
  und zusätzliche Updateprüfungen.
- **Wann:**
  - `install`: Lädt die in `SHELL_ASSETS` aufgeführten Browserdateien vor.
    Erst nach erfolgreichem Vorladen wird `skipWaiting()` aufgerufen.
  - `activate`: Entfernt ältere App-Caches desselben Scopes und übernimmt Clients.
  - `fetch`: Versucht für GET-Anfragen innerhalb der App zuerst das Netzwerk;
    bei einem Netzwerkfehler wird eine vorhandene Cache-Version verwendet.
    API-Anfragen sind ausdrücklich ausgenommen.
  - `push`: Prüft auf Updates und zeigt parallel eine Benachrichtigung mit
    neutralem Text und App-Icon.
  - `notificationclick`: Schließt die Meldung. „Abbrechen“ beendet nur diese
    Aktion; sonst wird parallel zur Updateprüfung ein App-Fenster fokussiert
    oder neu geöffnet.
- **Abhängigkeiten:** Registrierung aus [js/pwa.js](js/pwa.js), Cache Storage,
  [js/diagnostics.js](js/diagnostics.js) für lokale Worker-Protokolle,
  Clients- und Notification-APIs sowie alle Dateien aus `SHELL_ASSETS`.
  Diese Liste umfasst die HTML-, CSS-, JavaScript-, Manifest- und Bilddateien
  des Browserteils, aber weder PHP-Dateien noch die Serverdatenbank.
- **Zusammenspiel:** Ein vorhandenes Fenster erhält `PUSH_OPEN_FORM`; ein neues
  Fenster wird üblicherweise mit `?from=push` geöffnet. Die eigentliche
  Entwurfsbereinigung übernimmt [js/main.js](js/main.js).
  Updatefehler werden protokolliert und verhindern weder Anzeige noch Öffnen.
  Eine Prüfung garantiert weder Zustellung noch Aktivierung; Netzwerk,
  Browserunterstützung und Hintergrundlaufzeit begrenzen sie. Ein alter Worker
  führt diese zusätzlichen Prüfungen erst nach seinem ersten regulären Update aus.
- **Deployment:** Bei Änderungen an App-Ressourcen die Cache-Version im Worker
  und die Diagnoseversion gemeinsam erhöhen und zusammengehörige Dateien
  möglichst atomar veröffentlichen.

### Bilddateien

| Datei | Aufgabe und Einsatzzeitpunkt | Abhängigkeiten / Verwender |
|---|---|---|
| [img/icon.svg](img/icon.svg) | Favicon für den Browser beim Laden der Seite. | [index.html](index.html); wird von [sw.js](sw.js) vorgeladen. |
| [img/apple-touch-icon.png](img/apple-touch-icon.png) | Icon beim Hinzufügen zum Apple-Home-Bildschirm. | [index.html](index.html); wird von [sw.js](sw.js) vorgeladen. |
| [img/pwa-192x192.png](img/pwa-192x192.png) | Installations-Icon sowie Icon und Badge bei Push-Meldungen. | [manifest.webmanifest](manifest.webmanifest) und [sw.js](sw.js). |
| [img/pwa-512x512.png](img/pwa-512x512.png) | Großes Installations-Icon, je nach Browser-/Systembedarf. | [manifest.webmanifest](manifest.webmanifest); wird von [sw.js](sw.js) vorgeladen. |
| [img/pwa-maskable-512x512.png](img/pwa-maskable-512x512.png) | Für unterschiedliche Systemformen zuschneidbares Installations-Icon. | [manifest.webmanifest](manifest.webmanifest); wird von [sw.js](sw.js) vorgeladen. |

Alle fünf Bilder gehören zum Vorladeumfang. Auch wenn ein bestimmtes Gerät
ein Icon nicht anzeigt, kann eine fehlende Datei deshalb die Installation
einer neuen Service-Worker-Version verhindern.

## 3. Webserver, API und Versand

### [.htaccess](.htaccess)

- **Aufgabe:** Apache-Konfiguration für Routing, Zugriffsschutz und
  Cache-Header. Reicht den Authorization-Header an PHP weiter, sperrt
  bestimmte interne Pfade und leitet virtuelle API-Adressen an
  [api/api.php](api/api.php).
- **Wann:** Bei HTTP-Anfragen an ein entsprechend konfiguriertes Apache-Deployment.
- **Abhängigkeiten:** Apache muss die Datei berücksichtigen dürfen.
  Rewrite- und Sperrregeln stehen im `mod_rewrite`-Block; Cache-Header benötigen
  `mod_headers`. Vorhandene Dateien wie [api/send.php](api/send.php) werden
  nicht auf die API umgeschrieben.
- **Andere Server:** Entsprechende Regeln müssen dort separat eingerichtet
  werden; die Datei wird etwa vom PHP-Entwicklungsserver nicht ausgewertet.

### [api/config.php](api/config.php)

- **Aufgabe:** Definiert `DB_PATH`, VAPID-Konfiguration, `CRON_SECRET` und
  `ORPHAN_RETENTION_DAYS`. Verhindert den direkten HTTP-Aufruf der Datei.
- **Wann:** Zu Beginn jedes API- beziehungsweise Versandjob-Aufrufs.
- **Secrets-Laden:** Prüft exakt
  `dirname(__DIR__, 3) . '/ENV/notification-secrets.env'`.
  Ist diese Datei vorhanden, werden die vier erlaubten Variablen
  `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` und `CRON_SECRET`
  daraus in die Prozessumgebung übernommen. Andernfalls können sie bereits
  durch die Serverumgebung gesetzt sein.
- **Abhängigkeiten:** Leserechte auf eine vorhandene externe Secrets-Datei
  sowie passende Umgebungsvariablen. Platzhalter für VAPID-Schlüssel ersetzen
  keine funktionsfähige Push-Konfiguration.
- **Wichtig:** Die gleichnamige Datei im Projektstamm wird von diesem Code
  **nicht automatisch geladen**. Ihre bloße Existenz konfiguriert das Backend nicht.

### [api/api.php](api/api.php)

- **Aufgabe:** HTTP-Einstiegspunkt mit JSON-Antworten, Eingabeprüfung und
  Geräteauthentifizierung. Das Geräte-Secret wird bei geschützten
  Geräteoperationen als Bearer-Token geprüft.
- **Wann:** Bei den unten aufgeführten API-Anfragen.
- **Abhängigkeiten:** [api/config.php](api/config.php),
  [api/lib/db.php](api/lib/db.php), [api/lib/scheduler.php](api/lib/scheduler.php)
  und korrektes Webserver-Routing. Für Test-Push zusätzlich
  [api/vendor/autoload.php](api/vendor/autoload.php) und die Push-Bibliotheken.
- **Datenbank:** Wird erst bei einem Aufruf von `get_db()` geöffnet, nicht
  bereits durch das Einbinden der Datenbankfunktionen.

| Methode und Route relativ zum App-Verzeichnis | Wann / Wirkung |
|---|---|
| `GET api/health` | Erreichbarkeitsprüfung; prüft weder SQLite noch echten Push-Versand. |
| `GET api/vapid-public-key` | Liefert den öffentlichen Schlüssel für ein neues Browser-Push-Abonnement. |
| `POST api/schedule-preview` | Berechnet eine zufällige Vorschau ohne Geräte- oder Terminpersistierung auf dem Server. |
| `PUT api/device` | Registriert/aktualisiert ein Gerät und ersetzt dessen noch offene Termine durch neu berechnete. |
| `GET api/device/triggers` | Liefert gespeicherte Termine und öffentliche Geräteinformationen. |
| `DELETE api/device` | Löscht das Gerät; zugehörige Termine werden über den Fremdschlüssel mitgelöscht. |
| `POST api/device/test-push` | Versendet sofort eine Testmeldung, unabhängig vom Cronjob. |

### [api/lib/db.php](api/lib/db.php)

- **Aufgabe:** Öffnet die PDO-SQLite-Verbindung und legt Tabellen und Indizes
  bei Bedarf an. Enthält außerdem UUID-Erzeugung sowie Hashen und Prüfen des
  Geräte-Secrets.
- **Wann:** Die Funktionen werden von API und Versandjob eingebunden.
  Beim ersten `get_db()` pro Prozess wird die Verbindung initialisiert.
- **Datenmodell:** `devices` enthält Secret-Hash, Push-Endpunkt, Push-Schlüssel
  und Zeitplaneinstellungen; `triggers` enthält Termine, Status,
  Versuchszähler und gegebenenfalls Fehlertexte.
- **Abhängigkeiten:** `DB_PATH` aus [api/config.php](api/config.php), PHP PDO
  mit SQLite-Treiber und Schreibrechte im Datenverzeichnis.
  Aktiviert WAL, einen Busy-Timeout und Fremdschlüssel mit Löschweitergabe.

### [api/lib/scheduler.php](api/lib/scheduler.php)

- **Aufgabe:** Prüft IANA-Zeitzonen, berechnet Zeitfenster und mögliche
  Erinnerungsanzahl, verteilt zufällige Minutenpositionen und wandelt lokale
  Termine in UTC um. Unterstützt Zeitfenster über Mitternacht.
- **Wann:** Bei Zeitplanvorschau sowie Registrierung oder Änderung eines
  Geräts über die API.
- **Abhängigkeiten:** PHP-Datums-/Zeitzonenfunktionen, Zufallsfunktionen und
  `generate_uuid_v4()` aus [api/lib/db.php](api/lib/db.php).
- **Planungshorizont:** Erzeugt zukünftige Termine für ein ausgewähltes
  Tagesfenster. Sind dort keine Termine mehr übrig, versucht die Funktion
  das nächste Fenster. Sie erzeugt keinen unbegrenzten Mehrtagesplan.

### [api/send.php](api/send.php)

- **Aufgabe:** Liest fällige `pending`-Termine, übernimmt sie zum Versand und
  verschickt neutrale Push-Nachrichten. Aktualisiert anschließend deren Status.
- **Wann:** Nur bei einem externen Aufruf, etwa durch einen regelmäßig
  eingerichteten Cronjob. Die Datei enthält keinen eigenen Dauertimer.
  Lokaler CLI-Aufruf: `php api/send.php`.
- **HTTP-Schutz:** Ein Web-Cron muss ein konfiguriertes `CRON_SECRET` als
  `token`-Parameter oder `X-Cron-Token` senden. Ohne konfiguriertes Secret
  ist der HTTP-Aufruf gesperrt. Der CLI-Aufruf benötigt dieses Token nicht.
- **Versandverhalten:** Sind mehrere Termine eines Geräts überfällig,
  werden ältere übersprungen und höchstens der neueste pro Lauf versendet.
  Die Übernahme wechselt den Status von `pending` nach `sending`, um
  parallelen Versand desselben Termins zu vermeiden.
- **Fehler und Bereinigung:** Erfolg führt zu `sent`, Versandfehler zu
  `failed`. Ungültige Endpunkte mit HTTP 404/410 führen zur Gerätelöschung.
  Geräte ohne Aktualisierung seit der konfigurierten Aufbewahrungsfrist
  werden bereinigt; aktuell sind das 30 Tage. Fehlgeschlagene Termine werden
  von diesem Job nicht automatisch wiederholt.
- **Abhängigkeiten:** [api/config.php](api/config.php),
  [api/lib/db.php](api/lib/db.php), [api/vendor/autoload.php](api/vendor/autoload.php),
  gültige VAPID-Konfiguration, Serverdatenbank und Netzwerkzugriff auf
  Browser-Push-Dienste.
- **Wichtige Grenze:** Der Versandjob erzeugt **keine neuen Tagespläne**.
  Nach Abarbeitung des gespeicherten Fensters ist eine erneute Planung
  erforderlich. Ein normaler Abruf bereits vorhandener Geräte erzeugt
  ebenfalls keine neuen Termine.

## 4. Konfiguration und erzeugte Daten

### Serverdatenbank und SQLite-Begleitdateien

Der konfigurierte Pfad ist `api/data.sqlite/notificationpwa.sqlite`.

| Datei | Aufgabe | Wann / Abhängigkeiten |
|---|---|---|
| `api/data.sqlite/notificationpwa.sqlite` | Dauerhafte Geräte-, Abonnement- und Termindaten; keine Check-in-Inhalte. | Wird durch [api/lib/db.php](api/lib/db.php) beim ersten Datenbankzugriff angelegt beziehungsweise geöffnet. |
| `api/data.sqlite/notificationpwa.sqlite-wal` | Write-Ahead-Log für noch nicht in die Hauptdatei übertragene Änderungen. | Wird bei Bedarf durch SQLite im WAL-Modus verwaltet. |
| `api/data.sqlite/notificationpwa.sqlite-shm` | Koordination des gemeinsam verwendeten WAL-Zustands. | Kann bei Zugriffen im WAL-Modus entstehen; wird durch SQLite verwaltet. |

Das Verzeichnis ist im bereitgestellten Ausgangsbaum noch nicht vorhanden;
der Code legt es bei Bedarf an. Haupt- und Begleitdateien nicht unkoordiniert
während laufender Schreibzugriffe löschen oder als vermeintlich vollständiges
Backup einzeln kopieren.
Für bestehende Installationen ist die [Umbenennung beim Deployment](README.md#bestehende-serverdatenbank-umbenennen)
beschrieben.

**Pfadabgrenzung:** [app/data.sqlite/](app/data.sqlite/) ist ein anderer
Pfad und wird von der aktuellen `DB_PATH`-Konfiguration nicht verwendet.
Die darin vorhandene [.htaccess](app/data.sqlite/.htaccess) verweigert unter
Apache HTTP-Zugriffe auf diesen Ordner, schützt aber nicht automatisch
das tatsächliche Datenverzeichnis unter `api/`.
Für dieses enthält die zentrale [.htaccess](.htaccess) eine eigene Sperrregel.

### Secrets-Dateien

- **Externe `ENV/notification-secrets.env`:** Optionale Konfigurationsquelle,
  die [api/config.php](api/config.php) am oben beschriebenen berechneten Pfad
  sucht. Wird bei API- und Versandjob-Aufrufen gelesen, sofern vorhanden.
- **`notification-secrets.env` im Projektstamm:** Lokale, durch
  [.gitignore](.gitignore) ausgeschlossene Datei; kein automatisch verwendeter
  Laufzeit-Einstieg. Die zentrale [.htaccess](.htaccess) sperrt ihren HTTP-Abruf,
  wenn die dortigen Rewrite-Regeln aktiv sind.
- **Alternative:** Die benötigten Variablen direkt in der PHP-Prozessumgebung
  bereitstellen. CLI-Cron und Web-PHP müssen jeweils Zugriff auf die benötigte
  Konfiguration haben.

### Browserdaten sind keine Projektdateien

IndexedDB und Cache Storage werden vom Browser außerhalb des Repositorys verwaltet:

- **IndexedDB:** Identität, Zeitplankonfiguration, aktueller Entwurf und Check-ins;
  verwendet durch [js/db.js](js/db.js).
- **Cache Storage:** Offline-Kopien der App-Ressourcen; verwendet durch [sw.js](sw.js).
- **Push-Abonnement:** Wird vom Browser über die Service-Worker-Registrierung
  verwaltet; Zugriff durch [js/push.js](js/push.js).

Diese Speicher sind nicht mit der serverseitigen SQLite-Datei identisch.
Das Löschen der Browserdaten kann lokale Einträge und Gerätezugangsdaten entfernen.

## 5. Composer und Fremdbibliotheken

### Installation und Autoloader

| Datei / Gruppe | Aufgabe | Wann / Abhängigkeiten |
|---|---|---|
| [api/composer.json](api/composer.json) | Deklariert PHP-Anforderungen, Extensions und die direkte Abhängigkeit `minishlink/web-push`. | Bei Installation und Aktualisierung mit Composer; nicht pro API-Anfrage eingelesen. |
| [api/composer.lock](api/composer.lock) | Fixiert die aufgelösten Paketversionen samt transitiven Abhängigkeiten. | Bei `composer install` für einen reproduzierbaren Paketstand; kein direktes Laufzeit-Include. |
| [api/vendor/autoload.php](api/vendor/autoload.php) | Startet den generierten Composer-Autoloader. | Wird beim Test-Push und vom Versandjob eingebunden. |
| [autoload_real.php](api/vendor/composer/autoload_real.php) | Initialisiert Loader, Plattformprüfung und automatisch einzubindende Funktionsdateien. | Beim ersten Einbinden des Autoloaders im Prozess. |
| [ClassLoader.php](api/vendor/composer/ClassLoader.php) | Lädt benötigte PHP-Klassen anhand der Composer-Zuordnung nach. | Sobald Bibliotheksklassen angefordert werden. |
| [autoload_static.php](api/vendor/composer/autoload_static.php) | Enthält die vom aktuellen Loader verwendeten vorberechneten Klassen-, Namespace- und Dateizuordnungen. | Bei der Initialisierung durch `autoload_real.php`. |
| [platform_check.php](api/vendor/composer/platform_check.php) | Prüft die für den installierten Paketstand erforderliche PHP-Version. | Beim Start des Autoloaders; bricht bei unpassender Plattform ab. |
| [autoload_classmap.php](api/vendor/composer/autoload_classmap.php), [autoload_psr4.php](api/vendor/composer/autoload_psr4.php), [autoload_namespaces.php](api/vendor/composer/autoload_namespaces.php), [autoload_files.php](api/vendor/composer/autoload_files.php) | Generierte Zuordnungsdateien für Klassen, Namespaces und automatisch ladbare Funktionen. | Composer-Ladeinformationen; der aktuelle Laufzeit-Einstieg nutzt die statischen Daten aus `autoload_static.php`. |
| [InstalledVersions.php](api/vendor/composer/InstalledVersions.php), [installed.php](api/vendor/composer/installed.php), [installed.json](api/vendor/composer/installed.json) | Informationen über installierte Pakete und Versionen. | Für Composer-Werkzeuge oder Bibliotheken, die Paketmetadaten abfragen; kein eigener App-Ablauf. |
| [LICENSE](api/vendor/composer/LICENSE) | Lizenzhinweise des Composer-Laders. | Für Weitergabe und Lizenzkonformität, nicht als ausführbarer Programmteil. |

Die generierten Dateien nicht einzeln manuell pflegen. Die Installation erfolgt
im Verzeichnis [api/](api/) mit `composer install`.

**Tatsächliche Plattformanforderung:** Obwohl [api/composer.json](api/composer.json)
als direkte PHP-Untergrenze 8.1 nennt, verlangt der aktuell aufgelöste
Bibliotheksstand **PHP 8.2 oder neuer**. Das bestätigen
[api/composer.lock](api/composer.lock) und die generierte
[platform_check.php](api/vendor/composer/platform_check.php).
Benötigt werden außerdem PDO-SQLite sowie für die Push-Abhängigkeiten unter
anderem OpenSSL, JSON, cURL und mbstring.

### Installierte Pakete

Die Tabelle nennt Paketabhängigkeiten; PHP-/Extension-Anforderungen sind oben
zusammengefasst. „Beim Push“ umfasst sowohl Test-Push als auch Cron-Versand.
Nicht jede installierte Klasse und nicht jeder angebotene Algorithmus wird
bei einer einzelnen Nachricht tatsächlich verwendet.

| Paket unter `api/vendor/` | Was macht es? | Wann und wichtige Abhängigkeiten |
|---|---|---|
| [minishlink/web-push](api/vendor/minishlink/web-push/) | Kernbibliothek für Web-Push, Verschlüsselung, VAPID und Versandberichte. | Beim Push; nutzt Guzzle, Base64URL, PHP-8.2-Polyfills und JWT-Bibliothek. |
| [guzzlehttp/guzzle](api/vendor/guzzlehttp/guzzle/) | HTTP-Client für Anfragen an Push-Endpunkte. | Beim Push; nutzt Promises, PSR-7, PSR-HTTP-Client, Deprecation Contracts und PHP-8.0-Polyfills. |
| [guzzlehttp/promises](api/vendor/guzzlehttp/promises/) | Promise-basierte Ablaufsteuerung für HTTP-Anfragen. | Innerhalb von Guzzle; hängt von Deprecation Contracts ab. |
| [guzzlehttp/psr7](api/vendor/guzzlehttp/psr7/) | HTTP-Requests, Responses, Streams und URI-Verarbeitung. | Beim Aufbau und Auswerten von HTTP-Anfragen; nutzt PSR-HTTP-Factory, PSR-HTTP-Message, Header-Polyfill, Deprecation Contracts und PHP-8.0-Polyfills. |
| [psr/http-client](api/vendor/psr/http-client/) | Standardisierte HTTP-Client-Schnittstellen. | Als Grundlage von Guzzle; hängt von PSR-HTTP-Message ab. |
| [psr/http-factory](api/vendor/psr/http-factory/) | Schnittstellen zur Erzeugung von HTTP-Nachrichten. | Durch PSR-7-Implementierung verwendet; hängt von PSR-HTTP-Message ab. |
| [psr/http-message](api/vendor/psr/http-message/) | Gemeinsame Schnittstellen für HTTP-Nachrichten und Streams. | Im HTTP-Stack; keine weitere Paketabhängigkeit. |
| [psr/clock](api/vendor/psr/clock/) | Standardisierte Uhr-Schnittstelle. | Bestandteil der JWT-Abhängigkeiten für zeitbezogene Funktionen; keine weitere Paketabhängigkeit. |
| [ralouphie/getallheaders](api/vendor/ralouphie/getallheaders/) | Ersatz für eine gegebenenfalls fehlende PHP-Funktion `getallheaders()`. | Funktionsdatei wird beim Autoload-Start eingebunden; keine weitere Paketabhängigkeit. |
| [spomky-labs/base64url](api/vendor/spomky-labs/base64url/) | URL-sichere Base64-Kodierung und -Dekodierung. | Für binäre Daten im Push-/Schlüsselkontext; keine weitere Paketabhängigkeit. |
| [spomky-labs/pki-framework](api/vendor/spomky-labs/pki-framework/) | PKI-, Zertifikats- und Schlüsselformat-Verarbeitung. | Transitive JWT-Abhängigkeit, konkrete Klassen bei Bedarf; nutzt `brick/math`. |
| [brick/math](api/vendor/brick/math/) | Rechnen mit beliebig großen Zahlen. | Für benötigte kryptografische Schlüssel-/PKI-Funktionen; keine weitere Paketabhängigkeit. |
| [symfony/deprecation-contracts](api/vendor/symfony/deprecation-contracts/) | Gemeinsame Funktionen für Veraltungshinweise. | Funktionsdatei beim Autoload-Start; wird von HTTP-/JWT-Paketen genutzt. |
| [symfony/polyfill-php80](api/vendor/symfony/polyfill-php80/) | Ergänzt gegebenenfalls fehlende PHP-8.0-Funktionen. | Bootstrap beim Autoload-Start; auf neuerem PHP meist keine Ersatzfunktion nötig. |
| [symfony/polyfill-php82](api/vendor/symfony/polyfill-php82/) | Ergänzt gegebenenfalls fehlende PHP-8.2-Funktionen. | Bootstrap beim Autoload-Start; hebt die tatsächliche PHP-Mindestversion anderer Pakete nicht auf. |
| [web-token/jwt-library](api/vendor/web-token/jwt-library/) | JOSE-/JWT-Verarbeitung, insbesondere für die VAPID-Signierung. | Beim Push; nutzt Math, Clock, PKI Framework, Deprecation Contracts und die beiden folgenden Algorithmuspakete. |
| [web-token/jwt-rsa15](api/vendor/web-token/jwt-rsa15/) | Bietet den RSA1_5-Algorithmus des JWT-Frameworks an. | Installierte transitive Abhängigkeit der JWT-Bibliothek; keine Aussage, dass NotificationPWA diesen Algorithmus verwendet. Hängt selbst von der JWT-Bibliothek ab. |
| [web-token/jwt-unsecured](api/vendor/web-token/jwt-unsecured/) | Bietet unsignierte JWS mit Algorithmus `none` an. | Installierte transitive Abhängigkeit, nicht die VAPID-Signierung der App. Hängt selbst von der JWT-Bibliothek ab. |

Paketinterne Tests, Beispiele, Changelogs, Build-Konfigurationen und temporäre
Downloadreste sind keine App-Laufzeitdateien. Lizenzdateien bleiben bei einer
Weitergabe der Pakete entsprechend den jeweiligen Lizenzbedingungen relevant.

## 6. Entwicklungsdateien und nicht benötigte Bestände

### [router.php](router.php)

- **Aufgabe:** Routing und Zugriffsbeschränkung für den eingebauten
  PHP-Entwicklungsserver.
- **Wann:** Nur wenn der Server mit dieser Routerdatei gestartet wird,
  beispielsweise im Projektstamm mit `php -S localhost:8000 router.php`.
- **Abhängigkeiten:** PHP-CLI, [index.html](index.html), Browserressourcen,
  [api/api.php](api/api.php) und [api/send.php](api/send.php).
- **Abgrenzung:** Implementiert Routen ab `/`; ersetzt nicht automatisch
  sämtliche Apache-Funktionen, insbesondere nicht dessen Cache-Header oder
  ein beliebiges Unterverzeichnis-Deployment. Im Apache-Produktivbetrieb
  ist diese Datei nicht nötig.

Weitere Dateien sind für Arbeit am Projekt nützlich, werden aber nicht von
der laufenden App geladen:

| Datei / Verzeichnis | Einordnung |
|---|---|
| [README.md](README.md) | Bedienungsanleitung und Hinweise zu Deployment/Updates. |
| [DATEIUEBERSICHT.md](DATEIUEBERSICHT.md) | Diese technische Datei- und Abhängigkeitsdokumentation. |
| [Konzept-PoC.md](Konzept-PoC.md) | Konzeptunterlage; keine ausführbare Konfiguration. |
| [sftp.md](sftp.md) | Übertragungs-/Deployment-Dokumentation; kein Laufzeit-Include. |
| [tests/subdirectory.test.cjs](tests/subdirectory.test.cjs) | Automatisierte Prüfungen unter anderem für Ressourcenpfade, API-Routing und Service-Worker-Verhalten; nicht im Produktionsablauf. |
| [.gitignore](.gitignore) | Regeln für Git, damit unter anderem Secrets und SQLite-Laufzeitdateien nicht versioniert werden. Kein HTTP-Zugriffsschutz. |
| [.vscode/](.vscode/) | Lokale Editor-/Übertragungskonfiguration; für die App nicht erforderlich. |
| [OLD/](OLD/) | Archivierte Konzepte und frühere Dateien; vom aktuellen Einstiegspunkt nicht verwendet. |
| [app/data.sqlite/.htaccess](app/data.sqlite/.htaccess) | Apache-Zugriffsschutz für einen aktuell nicht als Datenbankpfad konfigurierten Ordner. |

## 7. Zusammenspiel im zeitlichen Ablauf

### A. App öffnen und lokal arbeiten

```text
Browser ruft App-Adresse auf
`-- Webserver liefert index.html
    |-- css/index.css: Gestaltung
    |-- Manifest und Icons: Browser-/Installationsmetadaten
    `-- js/main.js: App starten
        |-- db.js: Identität, Konfiguration, Entwurf, Verlauf lesen
        |   `-- IndexedDB im Browser
        |-- ui-helpers.js: Inhalte für die Anzeige aufbereiten
        |-- pwa.js: Service Worker registrieren und Status beobachten
        |   `-- sw.js: App-Dateien vorladen und offline bereitstellen
        `-- Benutzer bearbeitet oder speichert Check-in
            `-- db.js: nur lokale Daten ändern, keine Formularübertragung
```

### B. Push aktivieren und planen

```text
Benutzer aktiviert/speichert den Push-Zeitplan
`-- main.js
    `-- push.js
        |-- Notification-Erlaubnis anfragen
        |-- bei neuem Abonnement: API nach öffentlichem VAPID-Schlüssel fragen
        |-- PushManager: Browser-Abonnement erstellen oder wiederverwenden
        `-- PUT api/device
            `-- api.php
                |-- config.php: Konfiguration
                |-- lib/db.php: Gerät authentifizieren und speichern
                |-- lib/scheduler.php: zukünftige Termine berechnen
                `-- SQLite: Gerät und Termine persistieren
```

Die Zeitplanvorschau nutzt ebenfalls den Server-Scheduler, speichert jedoch
keine Servertermine. Die Oberfläche übernimmt Vorschauparameter und
berechnete Anzahl in ihre lokale Konfiguration.

### C. Erinnerung senden und öffnen

```text
Externer Cronjob ruft api/send.php auf
`-- config.php + lib/db.php + vendor/autoload.php
    `-- SQLite: fällige Termine lesen und übernehmen
        `-- minishlink/web-push + HTTP-/Kryptografie-Abhängigkeiten
            `-- Push-Dienst des Browsers
                `-- sw.js: push-Ereignis, Updateprüfung und Anzeige parallel
                    `-- Benutzer öffnet Benachrichtigung
                        |-- sw.js: erneute Updateprüfung parallel zum Öffnen
                        |-- vorhandenes Fenster: PUSH_OPEN_FORM-Nachricht
                        `-- neues Fenster: URL mit ?from=push
                            `-- main.js + db.js: Entwurf leeren, Formular öffnen
```

Für einen Test-Push beginnt der Versand stattdessen bei
`POST api/device/test-push` in [api/api.php](api/api.php).

## 8. Abschließende Übersicht

| Bereich | Benötigte Dateien / Infrastruktur | Wann benötigt? |
|---|---|---|
| Oberfläche und lokale Check-ins | HTML, CSS, alle fünf JS-Module; Browser mit IndexedDB und Web Crypto | Beim App-Start und bei lokalen Benutzeraktionen |
| Installation und App-Symbole | Manifest und fünf Bilddateien | Beim Laden, bei Installation und Service-Worker-Vorladen |
| Offline-Nutzung und Empfang | Service Worker, dessen App-Cache und unterstützte Browser-APIs | Nach erfolgreichem Vorladen; bei Offline-Aufrufen und Push-Ereignissen |
| API und Zeitplanung | PHP-API, Konfiguration, beide eigenen PHP-Bibliotheken, SQLite und Server-Routing | Bei Vorschau, Registrierung, Zeitplanänderung, Terminabruf und Gerätelöschung |
| Push-Versand | Versandjob beziehungsweise Test-Push-Route, Composer-Autoloader und Pakete, VAPID-Konfiguration | Bei Cron-Aufruf oder Test-Push |
| Dauerhafte Serverdaten | SQLite-Hauptdatei und gegebenenfalls WAL-/SHM-Dateien | Ab erstem Datenbankzugriff |
| Sichere Erreichbarkeit | HTTPS im regulären Betrieb, funktionierende Routing- und Zugriffsschutzregeln | Für sicheren App-/API-Zugriff und Web-Push; lokal ist `localhost` ein Sonderfall |
| Wiederkehrender Versandlauf | Extern eingerichteter Cronjob | Regelmäßig für die Verarbeitung gespeicherter Termine |
| Reproduzierbare Installation | Composer-Manifest und Lockdatei | Beim Einrichten oder Wiederherstellen der PHP-Abhängigkeiten |
| Entwicklung / Dokumentation | Lokaler Router, Tests, Anleitungen und Editor-Konfiguration | Nicht für den normalen Produktionsablauf erforderlich |

**Die wichtigsten Betriebsabhängigkeiten auf einen Blick:**

- **Ohne Backend:** Lokale Check-ins funktionieren weiter, neue
  Servervorschauen, Gerätesynchronisierung und Test-Push dagegen nicht.
- **Ohne Cronjob:** Test-Push kann funktionieren, geplante Termine werden
  aber nicht automatisch durch den Versandjob verarbeitet.
- **Ohne neue Planung:** Der vorhandene Cronjob verlängert einen abgearbeiteten
  Tagesplan nicht selbst.
- **Ohne passende PHP-Pakete oder VAPID-Schlüssel:** Kein funktionsfähiger
  serverseitiger Push-Versand.
- **Ohne bereits gefüllten App-Cache:** Ein erster Seitenaufruf offline ist
  nicht durch den Service Worker abgesichert.
- **Ohne Browserdaten:** Lokale Check-ins und Gerätezugangsdaten sind nicht
  aus der Serverdatenbank wiederherstellbar.
