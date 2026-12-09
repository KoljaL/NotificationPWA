## Plan: Frontend auf Vanilla JS ohne Build umstellen

Das Frontend verwendet bereits JavaScript-Module und Browser-APIs statt eines Frameworks. Der Umbau betrifft vor allem Tailwind, die doppelte Service-Worker-Variante und die Dokumentation.

1. **Bestandsaufnahme und Ziel festlegen**
   - Beibehalten: native ES-Module, IndexedDB, Push- und PWA-Browser-APIs.
   - Als einzigen Service Worker `/sw.js` verwenden: `pwa.js` registriert bereits diesen Pfad.
   - `src/sw.ts` mit Workbox nicht mehr verwenden. In der aktuellen Dateiliste sehe ich keine `package.json` oder Vite-Konfiguration; die README beschreibt also einen Build, dessen Konfiguration hier nicht vorhanden ist.

2. **Tailwind durch eigenes CSS ersetzen**
   - Die Utility-Klassen in `index.html` und den HTML-Templates in `main.js` durch verständliche, semantische Klassen ersetzen, etwa `.app-header`, `.form-field`, `.button-primary`, `.notice`.
   - Regeln dafür in `index.css` schreiben und `@import "tailwindcss"` entfernen.
   - Ein schlichtes, responsives Layout genügt; das bisherige Design muss nicht nachgebildet werden. Bedienbarkeit per Tastatur und erkennbare Fokuszustände erhalten.

3. **Einen Vanilla-JS-Service Worker behalten**
   - `public/sw.js` als einzige Quelle für Caching und Push beibehalten; `src/sw.ts` und Workbox-spezifische Teile entfernen.
   - Beim Aktivieren nur veraltete Caches **dieser App** löschen: Cache-Namen erhalten einen eindeutigen Präfix, und gelöscht werden nur alte Namen mit genau diesem Präfix. Caches anderer Anwendungen auf derselben Domain bleiben unangetastet.
   - Push-Anzeige, Klickverhalten, Offline-Navigation und Ausschluss von `/api/` beim Caching beibehalten.

4. **Build-Abhängigkeit und Anleitungen entfernen**
   - In `index.html` CSS und JavaScript direkt laden; ES-Module können Browser nativ ausführen.
   - README auf direkte Bereitstellung der Quelldateien umstellen und die nicht mehr nötigen `npm`-/Vite-Build-Schritte entfernen. `.htaccess` auf veraltete Build-Datei-Regeln prüfen.
   - Der PHP-Teil und dessen Composer-Abhängigkeiten bleiben unverändert.

5. **Verifizieren**
   - App direkt über den PHP-Webserver und anschließend aus dem bereitgestellten Verzeichnis testen — ohne `npm run build`.
   - Formular, IndexedDB, Push-Anmeldung, Benachrichtigungsklick, Navigation und Offline-Fallback prüfen.
   - Im Browser kontrollieren, dass die Aktivierung nur veraltete App-Caches entfernt und fremde Caches bestehen lässt.

Der Plan sieht keinen Erhalt des bisherigen Designs vor, aber erhält die vorhandenen App-Funktionen.