# NotificationPWA benutzen

NotificationPWA ist eine Web-App für kurze Check-ins und zeitgesteuerte
Push-Erinnerungen. Die Check-ins und Entwürfe bleiben lokal auf dem
verwendeten Gerät. Das Backend erhält keine Formularinhalte.

Die [technische Dateiübersicht](DATEIUEBERSICHT.md) erklärt die Betriebsdateien,
ihre Aufgaben, Einsatzzeitpunkte und Abhängigkeiten.

## Auf Android mit Firefox Mobile starten

1. Öffne die NotificationPWA-Adresse in **Firefox für Android**. Push funktioniert
   nur über eine sichere HTTPS-Verbindung (oder lokal auf `localhost`).
2. Öffne den Tab **Gerät** und prüfe unter **Gerät & Systemprüfung**, ob
   Firefox die benötigten Push- und Benachrichtigungsfunktionen unterstützt.
   Wechsle anschließend zum Tab **Zeitplan**.
3. Lege unter **Zeitplan** Start- und Endzeit, die gewünschte Anzahl pro Tag,
   den Mindestabstand und die Zeitzone fest.
4. Tippe auf **Push aktivieren & planen**. Firefox fragt nach der Erlaubnis,
   Benachrichtigungen zu senden. Wähle **Erlauben**. Die Erlaubnis wird erst
   nach diesem bewussten Tipp angefragt.
5. Die App zeigt an, wie viele Erinnerungen tatsächlich geplant wurden.
   Tippe auf **Test-Push**, um die Zustellung gleich auszuprobieren.

### Muss ich NotificationPWA installieren?

Nein. Auf Android kann Push in Firefox auch im normalen Browser-Tab verwendet
werden. Eine Installation ist optional und dient vor allem dazu, NotificationPWA
wie eine App vom Startbildschirm zu öffnen. Falls Firefox die Option anbietet,
öffne das Firefox-Menü und wähle **Installieren** oder **Zum Startbildschirm
hinzufügen**; die Bezeichnung hängt von der Firefox-Version ab.

Die Installation ersetzt nicht die Benachrichtigungserlaubnis. Falls keine
Meldungen ankommen, prüfe sowohl die Website-Berechtigung in Firefox als auch
in den Android-Systemeinstellungen, ob Firefox Benachrichtigungen anzeigen
darf.

## Einen Check-in erfassen

1. Öffne den Tab **Formular**.
2. Wähle Fokus und Energie auf der Skala von 1 bis 5.
3. Ergänze bei Bedarf Tätigkeit oder Kontext sowie eine kurze Notiz.
4. Tippe auf **Eintrag lokal speichern**.

Ein nicht abgeschickter Entwurf wird auf dem Gerät zwischengespeichert. Ein
Tipp auf eine Push-Meldung öffnet nach Möglichkeit das Formular für einen
neuen, leeren Eintrag und verwirft den bisherigen ungespeicherten Entwurf.
Gespeicherte Einträge bleiben erhalten. Falls die Meldung **Abbrechen** anbietet,
schließt diese Aktion nur die aktuelle Meldung; spätere Erinnerungen bleiben
geplant. Andernfalls lässt sich die Meldung über die Systemoberfläche verwerfen.

Auf iOS/iPadOS benötigt Web-Push eine zum Home-Bildschirm hinzugefügte Web-App.
Der Browser entscheidet, ob ein App-Fenster oder ein Tab geöffnet wird. Die
Unterstützung für Aktionsbuttons und das Öffnen per Benachrichtigung hängt vom
Browser ab. Ohne Unterstützung für Klickaktionen und direkte Navigation kann
nur die Standard-Startseite geöffnet werden; das Zurücksetzen des Entwurfs
beim Push-Klick ist dann nicht zuverlässig möglich.

Unter **Verlauf** kannst du gespeicherte Einträge ansehen, einzeln löschen,
alle Einträge löschen oder sie als JSON exportieren. Diese Einträge sind an
den Browser und das Gerät gebunden; sie werden nicht mit anderen Geräten
synchronisiert.

## Zeitplan ändern oder Erinnerungen ausschalten

Ändere die Werte unter **Zeitplan** und tippe auf **Speichern & neu planen**.
Mit **Vorschau berechnen** kannst du die zufällige Verteilung ansehen, ohne
Push-Erinnerungen zu aktivieren oder zu ändern. Liegen gewünschte Anzahl und
Mindestabstand nicht im Zeitfenster, kann die tatsächlich geplante Anzahl
kleiner sein.

Zum Ausschalten öffne **Gerät** und tippe auf **Erinnerungen deaktivieren**.
Bestätige anschließend das Löschen. Damit werden die zukünftigen
Erinnerungen und die Push-Registrierung dieses Geräts entfernt. Deine lokal
gespeicherten Check-ins bleiben erhalten.

## Wenn Push nicht funktioniert

- **Erlaubnis blockiert:** Erlaube Benachrichtigungen für die Website in den
  Firefox-Einstellungen. Falls die Website bereits blockiert wurde, muss die
  Berechtigung dort zurückgesetzt werden, bevor Firefox erneut fragen kann.
- **Android zeigt keine Meldung:** Prüfe die Benachrichtigungseinstellungen
  von Firefox in Android und den Nicht-stören-Modus.
- **Zeitplan wurde nicht gespeichert oder Test-Push kommt nicht an:** Für
  Aktivierung, Synchronisierung und Push-Versand muss das Gerät online sein.
  Der Push-Dienst kann Meldungen zudem mit Verzögerung zustellen.
- **Geräteprüfung meldet fehlende Funktionen:** Verwende einen aktuellen
  Firefox für Android und öffne die Seite direkt in einem Browser-Tab statt
  in einer eingebetteten Vorschau.

Die Formularfunktion bleibt auch ohne Push-Erlaubnis verfügbar. Wenn die App
offline ist, können Check-ins weiterhin lokal gespeichert werden; Zeitplan
und Push benötigen eine Verbindung.

## Diagnoseprotokoll auf dem Handy

Unten rechts ist **Diagnose · v5** auf jeder Ansicht erreichbar, auch wenn
der App-Start scheitert. Antippen öffnet die Konsolenausgaben mit
UTC-Zeitstempel, App-Version, Quelle (App/Service Worker) und Log-Level.
Erfasst werden unter anderem `console.log`, `info`, `warn`, `error`, `debug`,
Objekte, Assertions, Zähler und Timer sowie unbehandelte JavaScript-Fehler.
Die normale Entwicklerkonsole funktioniert unverändert weiter.
Browserinterne Meldungen, PHP-Serverlogs und Meldungen vor dem Laden des
Diagnoseskripts sind keine JavaScript-Konsolenaufrufe der App und werden
nicht erfasst.

Zusätzliche Meldungen zeigen App-Start, Benutzeraktionen, API-Pfade und
HTTP-Status, Push-Berechtigung, Abonnement, Netzwerkwechsel und
Service-Worker-Updates. Dabei werden keine Formularinhalte, Bearer-Secrets
oder Push-Abonnements gezielt protokolliert. Bekannte sensible Objektschlüssel
werden maskiert; frei formulierte Konsolentexte können trotzdem sensible
Inhalte enthalten. Einen Export deshalb vor dem Teilen prüfen.

- Die Einträge bleiben über Neustarts und App-Updates im `localStorage`
  (`notificationpwa-logs`) erhalten. Jede Meldung behält ihre damalige Version.
- Der Service Worker hat keinen Zugriff auf `localStorage`. Er puffert seine
  Meldungen in IndexedDB (`notificationpwa-diagnostics`). Eine geöffnete App
  übernimmt sie laufend, andernfalls beim nächsten Start oder Sichtbarwerden.
- **Logs exportieren (JSON)** lädt das gesamte Protokoll einschließlich
  Metadaten herunter. **Logs löschen** entfernt nach Bestätigung das lokale
  Protokoll und den Worker-Puffer, nicht die Check-ins oder den Zeitplan.
  Neue Ereignisse werden danach wieder protokolliert.
- Es gibt keine automatische Kürzung. Bei vollem oder gesperrtem Speicher
  erscheint ein Fehler im Diagnosebereich; noch im Arbeitsspeicher vorhandene
  Einträge lassen sich exportieren. Regelmäßig exportieren und löschen.

Die Diagnose bleibt lokal und wird nicht automatisch an das Backend gesendet.

## Deployment und App-Updates

Bei jedem Deployment mit Änderungen an App-Ressourcen die Version in
`CACHE_NAME` in [sw.js](sw.js) und `VERSION` in
[js/diagnostics.js](js/diagnostics.js) gemeinsam erhöhen (aktuell `v5`)
und alle Dateien möglichst atomar hochladen.
Der Browser erkennt ein Update nur, wenn sich der Service Worker selbst
ändert. Die Apache-Konfiguration in `.htaccess` sorgt mit aktiviertem
`mod_headers` dafür, dass App-Dateien beim Server revalidiert werden; auf
anderen Webservern müssen entsprechende Cache-Control-Header eingerichtet
werden.

Ein geöffneter Online-Client prüft nach der Registrierung, stündlich, beim
Wiederverbinden und beim Sichtbarwerden auf Updates. Zusätzlich prüft der
Service Worker beim Empfang einer Push-Erinnerung und beim Öffnen einer
Benachrichtigung; „Abbrechen“ startet keine weitere Prüfung. Anzeige und
Öffnen warten nicht auf die Prüfung, und ein Fehler wird in der Konsole
gemeldet, verhindert aber nicht die Erinnerung. Ein bereits installierter
alter Worker führt diese zusätzlichen Prüfungen erst nach seinem ersten
regulären Update selbst aus.
Bei direkter Navigation statt eines Klick-Ereignisses greifen die bestehenden
Updateprüfungen der geöffneten Seite.

Die Prüfung ist ein Best-Effort-Versuch: Netzwerk, Browserunterstützung und
begrenzte Hintergrundlaufzeit können sie oder die Zustellung verhindern.
Eine erfolgreiche Prüfung bedeutet noch keine abgeschlossene Aktivierung.
Nach erfolgreicher Installation und Aktivierung lädt ein bereits kontrolliertes
App-Fenster einmal automatisch neu, ohne Bestätigung. Beim ersten Einsatz
des Service Workers erfolgt kein Reload. Beim Öffnen kann daher zunächst die
alte Version erscheinen, bevor sie gegebenenfalls automatisch aktualisiert wird.
Ausstehende Entwurfsschreibvorgänge werden vor dem Reload abgeschlossen;
der lokal in IndexedDB gespeicherte Entwurf wird anschließend wiederhergestellt.
Bei einem Speicherfehler wird nicht automatisch neu geladen.
Das Öffnen einer Push-Erinnerung verwirft den ungespeicherten Entwurf wie bisher.

Offline bleiben bereits zwischengespeicherte App-Ressourcen verfügbar;
API-Anfragen werden nicht vom App-Cache bedient. Auch bei geschlossener App
kann der Worker nach einem Push ein Update prüfen und vorladen; ohne Fenster
ist kein Reload nötig. Offline gelingt die Prüfung erst bei einer späteren
Online-Gelegenheit. Ein fehlgeschlagenes Vorladen verhindert die Aktivierung
der neuen Version; die bisherige Version bleibt aktiv.
Bereits vor Einführung dieser Updatefunktion geöffnete Tabs müssen zunächst
neu geladen werden, damit auch sie die regelmäßigen Updateprüfungen ausführen.

Die technische Browser-Datenbankkennung `impulslog-db` bleibt bewusst
unverändert, damit vorhandene Check-ins und die Geräteidentität erhalten
bleiben. Alte App-Shell-Caches desselben Scopes werden beim Worker-Update
entfernt.

### Bestehende Serverdatenbank umbenennen

Die Serverdatenbank heißt jetzt `api/data.sqlite/notificationpwa.sqlite`.
Bei einer Neuinstallation wird sie automatisch angelegt. Bei vorhandenen
Serverdaten vor dem Einsatz der neuen [Konfiguration](api/config.php):

1. API-Zugriffe und Versand-Cronjob stoppen und alle Datenbankverbindungen
   schließen.
2. Die bestehende Datenbank samt eventuell vorhandenen `-wal`- und
   `-shm`-Dateien im gestoppten Zustand sichern.
3. Im Verzeichnis `api/data.sqlite/` die Datei `impulslog.sqlite` in
   `notificationpwa.sqlite` umbenennen. Falls noch `impulslog.sqlite-wal`
   oder `impulslog.sqlite-shm` vorhanden sind, diese ebenfalls in
   `notificationpwa.sqlite-wal` beziehungsweise `notificationpwa.sqlite-shm`
   umbenennen. Eine bereits vorhandene Zieldatei nicht überschreiben.
4. Die neue Konfiguration bereitstellen und API sowie Cronjob wieder starten.

Ohne diese Umbenennung würde SQLite eine neue, leere Datenbank verwenden;
bestehende Geräte und Zeitpläne wären darin nicht enthalten.
