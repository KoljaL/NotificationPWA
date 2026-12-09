# VS Code SFTP-Erweiterung: Vollständige Konfigurationsreferenz (`sftp.json`)

Diese Dokumentation erklärt alle verfügbaren Parameter der VS Code SFTP-Erweiterung (z. B. *Natizyskunk.sftp*) anhand praxisnaher Beispiele und stellt am Ende eine vollständige JSON-Vorlage bereit.

> **Wichtiger Hinweis zu JSON:** In striktem JSON sind `//`-Kommentare nicht erlaubt. Verwende für deine produktive `.vscode/sftp.json` immer reines JSON (wie im vollständigen Codeblock am Ende dieser Datei).

---

## 1. Basis- & Verbindungs-Parameter

### `name`
* **Typ:** `string`
* **Beschreibung:** Ein frei wählbarer Anzeigename für die Verbindung (erscheint in der Statusleiste und im Remote Explorer).
* **Beispiel:**
  ```json
  "name": "Mein Webserver (Produktiv)"
  ```

### `context`
* **Typ:** `string`
* **Standard:** `"."` (Workspace-Root)
* **Beschreibung:** Der lokale Basisordner relativ zum geöffneten Projektordner, der mit `remotePath` synchronisiert wird. Nützlich, wenn nur ein Unterordner (z. B. `dist` oder `public`) hochgeladen werden soll.
* **Beispiel:**
  ```json
  "context": "./dist"
  ```

### `protocol`
* **Typ:** `"sftp"` | `"ftp"`
* **Standard:** `"sftp"`
* **Beschreibung:** Das verwendete Übertragungsprotokoll. `"sftp"` nutzt SSH (empfohlen), `"ftp"` nutzt klassisches FTP oder FTPS (in Kombination mit `secure`).
* **Beispiel:**
  ```json
  "protocol": "sftp"
  ```

### `host`
* **Typ:** `string`
* **Beschreibung:** Hostname, Domain oder IP-Adresse des Zielservers.
* **Beispiel:**
  ```json
  "host": "ssh.beispiel-server.de"
  ```

### `port`
* **Typ:** `number`
* **Standard:** `22` (für SFTP) bzw. `21` (für FTP)
* **Beschreibung:** Der Netzwerk-Port des Servers.
* **Beispiel:**
  ```json
  "port": 2222
  ```

### `username`
* **Typ:** `string`
* **Beschreibung:** Der Benutzername für die Anmeldung am Server.
* **Beispiel:**
  ```json
  "username": "web123"
  ```

### `password`
* **Typ:** `string` | `null`
* **Beschreibung:** Das Passwort im Klartext. **Sicherheitstipp:** Lasse dieses Feld weg (oder setze `null`), damit VS Code bei Bedarf sicher nach dem Passwort fragt, und trage `.vscode/sftp.json` in deine `.gitignore` ein.
* **Beispiel:**
  ```json
  "password": null
  ```

### `remotePath`
* **Typ:** `string`
* **Beschreibung:** Der absolute Zielpfad auf dem Server. Wenn du *Download Project* ausführst, wird dieses Verzeichnis heruntergeladen.
* **Beispiel:**
  ```json
  "remotePath": "/var/www/vhosts/beispiel.de/httpdocs"
  ```

### `connectTimeout`
* **Typ:** `number` (in Millisekunden)
* **Standard:** `10000` (10 Sekunden)
* **Beschreibung:** Maximale Wartezeit beim Verbindungsaufbau, bevor ein Timeout-Fehler ausgelöst wird.
* **Beispiel:**
  ```json
  "connectTimeout": 15000
  ```

---

## 2. SSH- & SFTP-spezifische Parameter

### `privateKeyPath`
* **Typ:** `string` | `null`
* **Beschreibung:** Pfad zum privaten SSH-Schlüssel für passwortlose Authentifizierung. Unterstützt `~` für das Benutzerverzeichnis.
* **Beispiel:**
  ```json
  "privateKeyPath": "~/.ssh/id_ed25519"
  ```

### `passphrase`
* **Typ:** `string` | `boolean` | `null`
* **Beschreibung:** Passphrase für den privaten SSH-Schlüssel. Setze den Wert auf `true`, damit VS Code beim Verbinden sicher danach fragt, statt sie im Klartext zu speichern.
* **Beispiel:**
  ```json
  "passphrase": true
  ```

### `agent`
* **Typ:** `string` | `null`
* **Beschreibung:** Pfad zum SSH-Agent-Socket (Linux/macOS) oder `"pageant"` (Windows), um bereits geladene SSH-Keys aus dem Agenten zu verwenden.
* **Beispiel (Linux/macOS):**
  ```json
  "agent": "$SSH_AUTH_SOCK"
  ```
* **Beispiel (Windows Pageant):**
  ```json
  "agent": "pageant"
  ```

### `interactiveAuth`
* **Typ:** `boolean`
* **Standard:** `false`
* **Beschreibung:** Aktiviert Keyboard-Interactive-Authentifizierung (z. B. für Zwei-Faktor-Authentifizierung / 2FA per Einmalcode).
* **Beispiel:**
  ```json
  "interactiveAuth": true
  ```

### `algorithms`
* **Typ:** `object`
* **Beschreibung:** Überschreibt die ausgehandelten SSH-Verschlüsselungsalgorithmen (nützlich bei älteren Servern).
* **Beispiel:**
  ```json
  "algorithms": {
    "kex": ["diffie-hellman-group-exchange-sha256", "diffie-hellman-group14-sha1"],
    "cipher": ["aes128-ctr", "aes192-ctr", "aes256-ctr"]
  }
  ```

### `sshConfigPath`
* **Typ:** `string` | `null`
* **Beschreibung:** Pfad zu einer eigenen OpenSSH-Konfigurationsdatei (falls nicht `~/.ssh/config` genutzt wird).
* **Beispiel:**
  ```json
  "sshConfigPath": "~/.ssh/custom_config"
  ```

### `sshCustomParams`
* **Typ:** `string` | `null`
* **Beschreibung:** Zusätzliche Kommandozeilen-Parameter, falls `openSsh` verwendet wird.
* **Beispiel:**
  ```json
  "sshCustomParams": "-o StrictHostKeyChecking=no"
  ```

---

## 3. FTP- & FTPS-spezifische Parameter

### `secure`
* **Typ:** `boolean` | `"control"` | `"implicit"`
* **Standard:** `false`
* **Beschreibung:** Aktiviert TLS/SSL-Verschlüsselung für FTP (FTPS).
  * `true`: Explizites FTPS für Steuerung und Daten.
  * `"control"`: Nur der Steuerkanal ist verschlüsselt.
  * `"implicit"`: Implizites FTPS (meist Port `990`).
* **Beispiel:**
  ```json
  "secure": true
  ```

### `secureOptions`
* **Typ:** `object`
* **Beschreibung:** Node.js-TLS-Optionen für FTPS. Wird häufig genutzt, um selbstsignierte Server-Zertifikate zuzulassen.
* **Beispiel:**
  ```json
  "secureOptions": {
    "rejectUnauthorized": false
  }
  ```

### `passive`
* **Typ:** `boolean`
* **Standard:** `false`
* **Beschreibung:** Erzwingt den passiven FTP-Modus (empfohlen hinter Firewalls und NAT-Routern).
* **Beispiel:**
  ```json
  "passive": true
  ```

---

## 4. Upload-, Download- & Synchronisations-Verhalten

### `uploadOnSave`
* **Typ:** `boolean`
* **Standard:** `false`
* **Beschreibung:** Lädt eine Datei automatisch auf den Server hoch, sobald sie in VS Code gespeichert wird.
* **Beispiel:**
  ```json
  "uploadOnSave": true
  ```

### `useTempFile`
* **Typ:** `boolean`
* **Standard:** `false`
* **Beschreibung:** Lädt Dateien zuerst in eine temporäre Datei hoch und benennt sie anschließend um. Verhindert halbfertige Dateien während des Uploads im Live-Betrieb.
* **Beispiel:**
  ```json
  "useTempFile": true
  ```

### `openSsh`
* **Typ:** `boolean`
* **Standard:** `false`
* **Beschreibung:** Nutzt den lokal installierten OpenSSH-Client des Betriebssystems statt der integrierten JavaScript-SSH-Bibliothek.
* **Beispiel:**
  ```json
  "openSsh": false
  ```

### `downloadOnOpen`
* **Typ:** `boolean` | `"confirm"`
* **Standard:** `false`
* **Beschreibung:** Lädt die Remote-Version einer Datei herunter, sobald sie lokal im Editor geöffnet wird (`"confirm"` fragt vorher nach).
* **Beispiel:**
  ```json
  "downloadOnOpen": "confirm"
  ```

### `concurrency`
* **Typ:** `number`
* **Standard:** `4`
* **Beschreibung:** Anzahl der gleichzeitigen Dateiübertragungen. Bei strikten Hosting-Tarifen (Connection-Limits) empfiehlt sich ein niedrigerer Wert wie `1` oder `2`.
* **Beispiel:**
  ```json
  "concurrency": 2
  ```

### `remoteTimeOffsetInHours`
* **Typ:** `number`
* **Standard:** `0`
* **Beschreibung:** Korrigiert Zeitstempel-Unterschiede zwischen lokalem Rechner und Server (in Stunden), wichtig für Diff- und Sync-Vergleiche.
* **Beispiel:**
  ```json
  "remoteTimeOffsetInHours": 1
  ```

---

## 5. Filter, Sync-Optionen & File Watcher

### `ignore`
* **Typ:** `string[]`
* **Beschreibung:** Liste von Dateien und Ordnern (Glob-Muster), die beim Hochladen, Herunterladen und Synchronisieren ignoriert werden.
* **Beispiel:**
  ```json
  "ignore": [
    ".vscode",
    ".git",
    ".DS_Store",
    "node_modules",
    "**/*.log"
  ]
  ```

### `ignoreFile`
* **Typ:** `string` | `null`
* **Beschreibung:** Verweist auf eine externe Ignore-Datei (z. B. `.gitignore`), deren Regeln zusätzlich angewendet werden.
* **Beispiel:**
  ```json
  "ignoreFile": ".gitignore"
  ```

### `syncOption`
* **Typ:** `object`
* **Beschreibung:** Steuert das Verhalten beim Synchronisieren von Verzeichnissen (`SFTP: Sync Local -> Remote` / `Remote -> Local`):
  * `delete`: Löscht Dateien auf dem Zielsystem, die auf der Quelle nicht mehr existieren.
  * `skipCreate`: Überspringt neue Dateien und aktualisiert nur bereits vorhandene.
* **Beispiel:**
  ```json
  "syncOption": {
    "delete": true,
    "skipCreate": false
  }
  ```

### `watcher`
* **Typ:** `object`
* **Beschreibung:** Überwacht Dateiänderungen im Hintergrund (auch wenn sie außerhalb von VS Code, z. B. durch einen Build-Prozess wie Vite oder Webpack, erzeugt wurden).
  * `files`: Glob-Muster der überwachten Dateien.
  * `autoUpload`: Automatisch hochladen bei Änderung/Erstellung.
  * `autoDelete`: Automatisch auf dem Server löschen, wenn lokal gelöscht.
* **Beispiel:**
  ```json
  "watcher": {
    "files": "dist/**/*",
    "autoUpload": true,
    "autoDelete": true
  }
  ```

---

## 6. Remote Explorer & Multi-Profile

### `remoteExplorer.filesExclude`
* **Typ:** `string[]`
* **Beschreibung:** Blendet bestimmte Dateien oder Ordner in der Seitenleiste des *Remote Explorers* aus.
* **Beispiel:**
  ```json
  "remoteExplorer.filesExclude": [
    ".git",
    "cache",
    "*.tmp"
  ]
  ```

### `remoteExplorer.order`
* **Typ:** `number`
* **Standard:** `0`
* **Beschreibung:** Bestimmt die Sortierreihenfolge mehrerer Serververbindungen im *Remote Explorer* (niedrigere Zahlen stehen weiter oben).
* **Beispiel:**
  ```json
  "remoteExplorer.order": 1
  ```

### `profiles` & `defaultProfile`
* **Typ:** `object` & `string`
* **Beschreibung:** Ermöglicht das Verwalten mehrerer Zielumgebungen (z. B. `staging` und `production`) in einer einzigen Datei. Jedes Profil erbt die Hauptkonfiguration und überschreibt nur die angegebenen Felder. Über `SFTP: Set Profile` lässt sich das aktive Profil wechseln.
* **Beispiel:**
  ```json
  "profiles": {
    "staging": {
      "name": "Staging Server",
      "host": "staging.beispiel.de",
      "remotePath": "/var/www/staging",
      "uploadOnSave": true
    },
    "production": {
      "name": "Live Server",
      "host": "live.beispiel.de",
      "remotePath": "/var/www/live",
      "uploadOnSave": false
    }
  },
  "defaultProfile": "staging"
  ```

---

## 7. Vollständige JSON-Vorlage (`.vscode/sftp.json`)

Dieser Codeblock enthält alle beschriebenen Parameter in gültiger JSON-Syntax ohne Kommentare und kann direkt als Vorlage kopiert und an deine Umgebung angepasst werden:

```json
{
  "name": "Mein Projekt-Server",
  "context": ".",
  "protocol": "sftp",
  "host": "ssh.beispiel-server.de",
  "port": 22,
  "username": "benutzername",
  "password": null,
  "remotePath": "/var/www/vhosts/beispiel.de/httpdocs",
  "connectTimeout": 10000,

  "privateKeyPath": "~/.ssh/id_ed25519",
  "passphrase": true,
  "agent": null,
  "interactiveAuth": false,
  "algorithms": {},
  "sshConfigPath": null,
  "sshCustomParams": null,

  "secure": false,
  "secureOptions": {
    "rejectUnauthorized": true
  },
  "passive": false,

  "uploadOnSave": false,
  "useTempFile": false,
  "openSsh": false,
  "downloadOnOpen": false,
  "concurrency": 4,
  "remoteTimeOffsetInHours": 0,

  "ignore": [
    ".vscode",
    ".git",
    ".DS_Store",
    "node_modules"
  ],
  "ignoreFile": null,

  "syncOption": {
    "delete": false,
    "skipCreate": false
  },

  "watcher": {
    "files": "**/*",
    "autoUpload": false,
    "autoDelete": false
  },

  "remoteExplorer.filesExclude": [
    ".git",
    ".DS_Store"
  ],
  "remoteExplorer.order": 0,

  "profiles": {
    "staging": {
      "name": "Staging Umgebung",
      "host": "staging.beispiel-server.de",
      "remotePath": "/var/www/vhosts/staging.beispiel.de/httpdocs",
      "uploadOnSave": true
    },
    "production": {
      "name": "Live Umgebung",
      "host": "live.beispiel-server.de",
      "remotePath": "/var/www/vhosts/beispiel.de/httpdocs",
      "uploadOnSave": false
    }
  },
  "defaultProfile": "staging"
}
```