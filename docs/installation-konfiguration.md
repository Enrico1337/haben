---
title: "Datenbankrollen, Umgebungsvariablen und Datenablage"
description: >-
  Getrennte Datenbankrollen für App und Migrationen, alle Umgebungsvariablen von Haben und wo Datenbank, Belege, ERiC und Backups liegen.
---

# Konfiguration

## Getrennte Datenbankrollen

`DATABASE_URL` ist die Anmeldung des laufenden Servers, `MIGRATION_DATABASE_URL` der Eigentümerzugang für Migrationen und Rechtevergabe; der Server erhält diese Adresse nicht. So kann die App lesen und schreiben, aber die GoBD-Sperren nicht abschalten und nichts an den Triggern vorbei ins Audit-Log oder in die Siegel schreiben, auch nicht nach einer Lücke im Code. Die Rollenverwaltung bleibt beim Betreiber: Der App-Start legt keine Rolle an und ändert kein Passwort.

Neue Installationen verwenden die beiden Verbindungen aus den Vorlagen. [`createuser`](https://www.postgresql.org/docs/18/app-createuser.html) fragt das Passwort der App-Rolle verdeckt ab; nimm ein eigenes Passwort aus Buchstaben und Ziffern, dasselbe wie in `DATABASE_URL`. Der Datenbanknutzer `haben` bleibt Eigentümer und Betreiberzugang für Backup, Restore und PostgreSQL-Upgrade.

- Ohne `MIGRATION_DATABASE_URL` startet eine bestehende Installation weiter mit dem bisherigen Zugang; **Einstellungen › Prüfung und Betrieb** warnt vor dessen weitergehenden Rechten.
- Mit Trennung startet die App nicht, wenn ihr Zugang zu viele Rechte hat (etwa Superuser, Rollenverwaltung, Eigentümerrechte) oder per Login-Vorgabe `session_replication_role=replica` die Trigger ausschaltet. Korrigiere dann die Rolle; Haben überschreibt sie nicht.
- Mit `HABEN_MIGRATION=extern` migriert ein eigener Dienst `migrate` vor der App, und nur er bekommt die Eigentümerverbindung ([Secrets als Dateien](#secrets-als-dateien)). Die App migriert dann nicht, prüft beim Start aber dieselben Rechte und den Stand der Datenbank. So startet sie auch nach einem Neustart des Hosts, bei dem Docker nur die App wieder hochfährt, nicht `migrate`. Fehlt eine Migration, etwa nach einem neuen Image ohne Lauf von `migrate`, startet sie nicht.

**Bestehende Installation umstellen:**

1. Backup anlegen und die App stoppen.
2. Die Rolle einmal mit dem `createuser`-Befehl aus [Docker Compose](installation.md#docker-compose) bzw. [Quadlets › Starten](installation.md#starten) anlegen.
3. Compose: die bisherige Datenbankadresse in `MIGRATION_DATABASE_URL` übernehmen und `DATABASE_URL` auf den neuen App-Zugang setzen. Quadlets: den bisherigen Wert von `haben-database-url` als neues Secret `haben-migration-database-url` anlegen, `haben-database-url` durch den App-Zugang ersetzen, die vorbereitete Secret-Zeile in `haben-app.container` einkommentieren und `systemctl --user daemon-reload`.
4. Die App starten und unter **Einstellungen › Prüfung und Betrieb** den Stand der Verbindung und **Kette prüfen** kontrollieren. Buchungen und Siegel bleiben erhalten.

**Extern verwaltete Datenbank, etwa CloudNativePG:**

- Der Operator stellt beide Anmeldungen für dieselbe Datenbank bereit, die nur Haben nutzt. Die Eigentümerrolle braucht weder Superuser noch `CREATEROLE`, muss aber Eigentümer der Haben-Objekte sein und Schema- und Datenbankrechte vergeben können; die App-Rolle ist nicht Mitglied in ihr.
- Unsichere Rechte, die die App-Rolle direkt oder geerbt hat, entfernt der Operator vorher, auch Ausführungsrechte auf [Serverdateifunktionen wie `lo_import` und `lo_export`](https://www.postgresql.org/docs/18/lo-funcs.html), Schreibrechte auf `audit_log`, `audit_chain`, `kleinunternehmer_changes`, `seals`, `seal_formats`, `seal_documents` und `seal_contents` über `PUBLIC` oder eine andere Rolle und Ausführungsrechte auf Triggerfunktionen über eine andere Rolle. Die übrigen Tabellen-, Sequenz- und Funktionsrechte vergibt Haben nach jeder Migration selbst.
- Ein Eigentümer ohne `CREATEDB` reicht zum Migrieren, aber nicht für die eingebauten Restore-Werkzeuge, die Wegwerf-Datenbanken anlegen. Dafür einen berechtigten Zugang bereitstellen oder Sicherung und Wiederherstellung des Operators verwenden.
- Ein Pooler wie PgBouncer muss im Sitzungsmodus laufen (`pool_mode = session`); im Transaktionsmodus scheitern Migration und Server.

## Umgebungsvariablen

Die App prüft ihre Variablen beim Start und meldet Fehler im Log von `haben-app`.

Für die automatisierte Einrichtung findest du im [GitHub-Release](https://github.com/Speicherstadt/haben/releases) die Datei `manifest.json`. Unter `env` beschreibt ein JSON Schema die öffentlichen Variablen, die der Server beim Start prüft. `ebene` unterscheidet gemeinsame Vorgaben (`betreiber`), Angaben je `instanz` und automatisch erzeugte Werte (`auto`). Werte mit `geheim: true` verschlüsselt speichern und nie anzeigen. Die Schalter `HABEN_SCHEDULER`, `HABEN_UPDATE_CHECK` und `HABEN_EVATR` sowie reine Einstellungen für Migrationen, Containerstart und Backup liegen außerhalb des Schemas.

Lass optionale Variablen ohne eigene Vorgabe weg. So bleiben im Container die Pfade für `DOCUMENTS_DIR` und `ERIC_DIR` auf den eingebundenen Volumes erhalten. Die `default`-Werte im Manifest gelten für den Server ohne Vorgaben des Images.

| Variable | Pflicht | Bedeutung | Beispiel |
| --- | --- | --- | --- |
| `DATABASE_URL` | ja | Echte PostgreSQL-Anmeldung der App; ohne zweite Adresse auch für Migrationen | `postgres://haben_app:…@haben-db:5432/haben` |
| `MIGRATION_DATABASE_URL` | nein | Eigentümerverbindung nur für Migrationen und Rechtevergabe, siehe [Getrennte Datenbankrollen](#getrennte-datenbankrollen) | `postgres://haben:…@haben-db:5432/haben` |
| `HABEN_MIGRATION` | nein | `extern`: Die App migriert beim Start nicht, das tut vorher ein eigener Dienst mit `haben-entrypoint migrate` ([Secrets als Dateien](#secrets-als-dateien)). Sie prüft nur ihre eigene Anmeldung und den Stand der Datenbank und startet nicht, wenn die Migration fehlt | `extern` |
| `BETTER_AUTH_SECRET` | ja | Geheimnis für Sitzungen und Verschlüsselung der Authenticator-Schlüssel und Wiederherstellungscodes, mindestens 32 Zeichen | Ausgabe von `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | ja | Öffentliche Adresse, unter der Haben im Browser läuft. Bestimmt die Domain der Passkeys | `https://haben.example.de` |
| `OIDC_ONLY` | nein | Betriebsart: `false` (Vorgabe) ausschließlich lokale Anmeldung, `true` ausschließlich SSO. Andere Werte verhindern den Start | `false` |
| `OIDC_ISSUER` | bei `OIDC_ONLY=true` | Exakter Issuer des Anbieters; im Standardmodus ohne Wirkung | `https://auth.example.de` |
| `OIDC_CLIENT_ID` | bei `OIDC_ONLY=true` | ID des vertraulichen Clients | `haben` |
| `OIDC_CLIENT_SECRET` | bei `OIDC_ONLY=true` | Ursprüngliches Clientsecret, kein Hash | – |
| `OIDC_DISPLAY_NAME` | nein | Anzeigename der SSO-Anmeldung | `Authelia` |
| `OIDC_SCOPES` | nein | Scopes mit Leerzeichen; `openid` ist Pflicht, siehe unten | `openid profile email groups` |
| `OIDC_GROUPS_CLAIM` | nein | Name des Gruppen-Claims in UserInfo oder ID-Token, ein einzelner Name oder eine URL, kein Ausdruck. Vorgabe `groups` | `groups` |
| `OIDC_GROUP_INHABER` | bei `OIDC_ONLY=true` | Gruppe, deren Mitglieder Inhaber sind (exakt, groß-/kleinschreibungssensitiv) | `haben-inhaber` |
| `OIDC_GROUP_STEUERBERATUNG` | bei `OIDC_ONLY=true` | Gruppe für den Lesezugang der Steuerberatung; muss sich von der Inhaber-Gruppe unterscheiden | `haben-steuerberatung` |
| `HABEN_ENCRYPTION_KEY` | ja | Genau 32 Byte, base64-kodiert. Verschlüsselt ELSTER-Zertifikat, Zugangsdaten und die API-Schlüssel für Lexoffice und sevDesk | Ausgabe von `openssl rand -base64 32` |
| `STORAGE_ENCRYPTION_KEY` | nein | Genau 32 Byte, base64-kodiert, getrennt von `HABEN_ENCRYPTION_KEY`. Damit liegen die Belegdateien verschlüsselt im Volume ([Belegdateien verschlüsseln](#belegdateien-verschlüsseln)). Ohne den Schlüssel sind alle Belege verloren | Ausgabe von `openssl rand -base64 32` |
| `HABEN_SETUP_CODE` | nein | Fester Einrichtungscode für das Anlegen des Kontos (mindestens 8 Zeichen). Ohne ihn erzeugt Haben bei jedem Start einen neuen und schreibt ihn ins Log, solange es kein Konto gibt | `mein-einrichtungscode` |
| `HABEN_CSP` | nein | Standard `report-only`. Prüfe in der Browserkonsole, ob deine Seiten beim normalen Gebrauch Verstöße gegen die Content-Security-Policy melden. Mit `enforce` blockiert der Browser Verstöße. Meldungen bleiben im Browser. | `enforce` |
| `HABEN_TRUSTED_PROXIES` | nein | Proxys, deren `X-Forwarded-For` für die Client-Adresse zählt, als Adressen oder Netze mit Komma; ersetzt die Vorgabe (ein Proxy aus Loopback oder einem privaten Netz). Wann du sie brauchst: [Eigener Reverse Proxy](installation.md#x-forwarded-for) | `203.0.113.10, 2001:db8::/48` |
| `HABEN_ABWEICHUNG_UEBERNEHMEN` | nein | Jahre (mit Komma), deren Abweichung bei der Prüfung beim Update auf das Journal ausdrücklich übernommen wird; ohne sie startet Haben bei einer Abweichung nicht, siehe [Update auf das Journal](installation-backup.md#update-auf-das-journal) | `2026` |
| `ERIC_HOME` | nein | Verzeichnis eines von Hand entpackten ERiC-Pakets; hat Vorrang vor dem heruntergeladenen. Ohne beides werden Prüfen und Senden simuliert | `/opt/eric` |
| `ERIC_DIR` | nein | Ziel für das von Haben heruntergeladene ERiC. Standard `data/eric`; im Image `/var/lib/haben/eric` (Volume) | `/var/lib/haben/eric` |
| `ERIC_AUTO_INSTALL` | nein | `ja`: fehlt ERiC, lädt der Container es beim Start (Zustimmung zu den Nutzungsbedingungen) | `ja` |
| `ERIC_VERSION` | nein | Version, die `ERIC_AUTO_INSTALL` bzw. `install-cli.ts` ohne Versionsangabe lädt. Standard ist die von Haben vorgeschlagene | `45.2.6.0` |
| `ERIC_SHA256` | nein | Erwartete SHA-256 des ERiC-Pakets (64 Hex-Zeichen). Stimmt sie nicht, bricht die Installation ab. Die Prüfsumme eines Downloads steht danach im Log und in `HABEN_ERIC_SHA256` im ERiC-Verzeichnis | `3f5a…` |
| `ERIC_LOG_DIR` | nein | Logverzeichnis für ERiC. Ohne Angabe das temporäre Verzeichnis; im Image `/var/lib/haben/eric-log` | `/var/lib/haben/eric-log` |
| `ERIC_WORKER_COMMAND` | nein | Befehl, der den ERiC-Worker statt der eigenen Laufzeit startet; `worker.ts` kommt als letztes Argument dazu. Mehrere Wörter durch Leerzeichen getrennt, ohne Anführungszeichen. Für ELSTER auf arm64 das Skript aus `deploy/eric-x86_64/einrichten.sh`, siehe [ELSTER auf arm64](installation-anbindungen.md#elster-auf-arm64) | `/opt/haben-x86_64/worker.sh` |
| `ELSTER_HERSTELLER_ID` | nein | Eigene Hersteller-ID, genau fünf Ziffern. Mit ERiC nötig für Prüfen, Test- und Echtübermittlung; ohne ERiC läuft alles simuliert | `12345` |
| `DOCUMENTS_DIR` | nein | Ablage der Belegdateien. Standard `data/belege` (relativ zum Arbeitsverzeichnis); im Image `/var/lib/haben/belege` | `/var/lib/haben/belege` |
| `ANTHROPIC_API_KEY` | nein | Schaltet die KI-Auslesung von Belegen mit Claude ein. Ohne sie lässt sich der Zugang in den Einstellungen eintragen (Anthropic, OpenAI, OpenRouter, Ollama oder ein eigener OpenAI-kompatibler Dienst); mit ihr (oder `EXTRACTION_BASE_URL`, `EXTRACTION_PROVIDER`) nicht | `sk-ant-…` |
| `EXTRACTION_BASE_URL` | nein | Basis-URL eines KI-Dienstes mit OpenAI-kompatibler Schnittstelle, selbst betrieben (Ollama) oder in der Cloud (OpenRouter, OpenAI, …). Ist sie gesetzt, liest nur dieser Dienst Belege aus, auch wenn `ANTHROPIC_API_KEY` gesetzt ist ([OpenAI-kompatible Schnittstelle](installation-anbindungen.md#ki-auslesung-über-openai-kompatible-schnittstelle)) | `http://host.docker.internal:11434/v1`, `https://openrouter.ai/api/v1` |
| `EXTRACTION_MODEL` | mit `EXTRACTION_BASE_URL` | Name des Modells beim Dienst, so wie der Dienst ihn schreibt. Fehlt er, startet die App nicht | `qwen2.5vl:7b` |
| `EXTRACTION_API_KEY` | nein | Schlüssel des Dienstes, falls er einen verlangt; geht als `Authorization: Bearer …` mit | `…` |
| `EXTRACTION_PROVIDER` | nein | Anbieter ausdrücklich wählen: `anthropic` oder `openai-compatible`. Ohne Angabe gilt der eigene Dienst, sobald `EXTRACTION_BASE_URL` gesetzt ist | `openai-compatible` |
| `EXTRACTION_TIMEOUT_SECONDS` | nein | Wartezeit auf den eigenen Dienst je Beleg, 5 bis 3600. Standard `300` | `600` |
| `EXTRACTION_MAX_PAGES` | nein | Wie viele Seiten ab dem Anfang des PDFs als Bild an den eigenen Dienst gehen, 1 bis 20. Standard `4`. Gilt nur für Bilder. | `2` |
| `EXTRACTION_INPUT` | nein | Was bei PDFs an den eigenen Dienst geht: `text-und-bild` (Standard) sendet Text und Seitenbilder, `text` nur Text, `bild` nur Seitenbilder. Der [PDF-Text](belege.md#ki-auslesung) kann von allen Seiten stammen, insgesamt bis zu 40.000 Zeichen. | `text` |
| `EXTRACTION_EXTRA_BODY` | nein | Zusätzliche Felder im Request-Body an den eigenen Dienst, als JSON-Objekt. Für Modelle, die sonst ihr Antwortbudget mit Denken verbrauchen (`reasoning_tokens`), etwa DeepSeek über ein Gateway: `{"reasoning_effort":"none"}`. `model`, `messages`, `stream` und `response_format` setzt Haben selbst und überschreibt sie. Ohne Angabe geht der Body unverändert raus, siehe [KI-Auslesung](belege.md#ki-auslesung) | `{"reasoning_effort":"none"}` |
| `LAYOUTS_MAX_COUNT` | nein | Höchstzahl eigener Belegvorlagen ([Eigene Belegvorlagen](belegvorlagen.md)), damit niemand die Installation überlädt. Ohne Angabe unbegrenzt | `20` |
| `LAYOUTS_MAX_MB` | nein | Speicher für eigene Belegvorlagen in MB, Quelltexte und freigegebene Pakete zusammen. Ohne Angabe unbegrenzt; eine einzelne Vorlage hat höchstens 256 KB | `50` |
| `LAYOUTS_PACKAGES_URL` | nein | Andere Quelle für die Typst-Pakete eigener Belegvorlagen, etwa ein Spiegel ohne Zugang ins Internet; darunter je Paket `<name>-<version>.tar.gz`. Standard `https://packages.typst.org/preview` | `https://spiegel.example/typst/preview` |
| `HABEN_SCHEDULER` | nein | `off` schaltet die stündlichen [Hintergrundjobs](installation-ueberwachung.md) ab, etwa für eine zweite Instanz auf derselben Datenbank. Es schaltet auch den Takt der [Webhooks](webhooks.md) und die Ereignisse `rechnung.bezahlt`, `rechnung.zahlung` und `beleg.bezahlt` ab. Eine Instanz auf der Datenbank muss sie laufen lassen; Ereignisse dieser Instanz stellt dann meist sie selbst sofort zu, sonst die andere mit ihrem Takt. | `off` |
| `FILE_CHECK_TIME` | nein | Frühester Start der täglichen [Vollprüfung des Dokumentenspeichers](installation-backup.md#dokumentenspeicher-prüfen-und-aufräumen) in Berliner Zeit. Erlaubt ist `HH:MM` von `00:00` bis `23:59`. Ohne Angabe gilt ein Abstand von 24 Stunden. | `02:00` |
| `HABEN_LOG_LEVEL` | nein | Ab welcher Stufe der Server ins Log schreibt: `debug`, `info`, `warn` oder `error`. Standard `info`. Bei `debug` meldet jeder Hintergrundjob Start, Dauer und Ergebnis, auch einen Lauf ohne Ergebnis. IBANs, Bearer-Tokens und SQL-Parameter stehen auf keiner Stufe im Log | `debug` |
| `HABEN_LOG_FORMAT` | nein | `text` (Standard): eine Meldung je Zeile, bei einem „Interner Fehler“ mit Fehler-ID und Stack darunter. `json`: ein Objekt je Zeile mit `time`, `level`, `component` und `msg`, lesbar für Loki, Graylog, journald und andere; `component` nennt etwa den Hintergrundjob wie in den [Metriken](installation-ueberwachung.md) | `json` |
| `HABEN_METRICS_TOKEN` | nein | Bearer-Token für die [Metriken für Prometheus](installation-ueberwachung.md) unter `/api/metrics`, mindestens 32 Zeichen. Ohne ihn gibt es den Endpunkt nicht | `openssl rand -hex 32` |
| `HABEN_UPDATE_CHECK` | nein | `off` schaltet die Abfrage der neuesten Version für Einstellungen › Prüfung und Betrieb › Version ab, etwa für Instanzen ohne Internet; die Karte zeigt dann nur die installierte Version. Sonst fragt der Server höchstens einmal am Tag bei GitHub (`api.github.com`) nach dem neuesten stabilen Release, nach einem Neustart beim ersten Öffnen der Karte erneut, ohne Cookie, Token oder Angabe zur Instanz | `off` |
| `HABEN_EVATR` | nein | `off` schaltet die [Bestätigung ausländischer USt-IdNrn. beim BZSt](kontakte.md#ust-idnr-beim-bzst-bestätigen) ab, etwa für Instanzen ohne Internet. Sonst fragt der Server `api.evatr.vies.bzst.de` nur zu ausländischen USt-IdNrn. | `off` |
| `HABEN_FIRMEN` | nein | Instanzen der eigenen Firmen für die Zeile „Firma wechseln“ in der Navigation: Name und Adresse je Firma, Format unter [Firma wechseln](installation-instanzen.md#firma-wechseln) | siehe dort |
| `HABEN_FIRMENPORTAL_URL` | nein | Nur mit SSO: Adresse des Firmenportals, in das die Zeile „Zum Firmenportal“ führt, statt „Firma wechseln“ mit der Liste aus `HABEN_FIRMEN` (nicht beides), siehe [Firmenportal](installation-instanzen.md#firmenportal) | – |
| `HABEN_BETREIBER_DIR` | nein | Verzeichnis im Container für die [eigene Marke](installation-instanzen.md#eigene-marke), [Links des Betreibers](installation-instanzen.md#links-des-betreibers) und [CSS-Variablen](installation-instanzen.md#farben-und-rundungen). Nur lesbar einhängen, nach Änderungen die App neu starten | `/etc/haben/betreiber` |
| `HABEN_BETREIBER_NAME` | nein | Nur für Instanzen, die du für andere betreibst: Name des Betreibers, höchstens 80 Zeichen. Haben zeigt unten in der Navigation und auf der Anmeldeseite „Betrieben von …“, siehe [Für andere betreiben](installation-instanzen.md#für-andere-betreiben). Ohne die Variable steht die Zeile nicht da. Mit ERiC über `ERIC_HOME` nennt auch der Hinweis unter Einstellungen › ELSTER den Betreiber | `Muster Hosting` |
| `HABEN_BETREIBER_SUPPORT_URL`, `HABEN_BETREIBER_IMPRESSUM_URL`, `HABEN_BETREIBER_DATENSCHUTZ_URL` | nein | Links des Betreibers zu Support, Impressum und Datenschutzerklärung, neben dem Namen in Navigation und Anmeldeseite. Jede Adresse wirkt für sich und öffnet in einem neuen Tab; mit `ERIC_HOME` und Namen steht die Support-Adresse auch im ERiC-Hinweis unter Einstellungen › ELSTER. Nur `https://`-Adressen ohne Zugangsdaten; andere lassen Haben nicht starten. „Quellcode (AGPL)“ bleibt immer sichtbar. Die Vorlagen für Synology, TrueNAS und Unraid reichen sie nicht durch | `https://muster-hosting.example/impressum` |
| `ENABLE_BANKING_APP_ID` | nein | Application ID der Enable-Banking-Anwendung. Schaltet zusammen mit dem Schlüssel den automatischen Kontoabruf ein. Einfacher: unter Einstellungen › Bank hochladen; das geht dann vor | `0b7c3f1e-…` |
| `ENABLE_BANKING_KEY_FILE` | nein | Pfad zum privaten Schlüssel (PEM) der Anwendung. Bei Compose und Quadlets fest `/run/secrets/enablebanking.pem` | `/run/secrets/enablebanking.pem` |
| `ENABLE_BANKING_KEY` | nein | Alternativ der Schlüssel selbst; Zeilenumbrüche als `\n` erlaubt | `-----BEGIN PRIVATE KEY-----\n…` |
| `FINTS_PRODUKT_ID` | nein | Eigene Registrierungsnummer der Deutschen Kreditwirtschaft für den Kontoabruf über FinTS, bis 25 Buchstaben und Ziffern. Nur für einen eigenen Build nötig: Das offizielle Image bringt eine mit, eine hier gesetzte geht ihr vor ([Eigene Nummer](installation-anbindungen.md#eigene-nummer)) | `<Registrierungsnummer>` |
| `EBAY_DELETION_URL` | nein | Exakte öffentliche HTTPS-Adresse des optionalen [Kontolöschungs-Empfangs](bank-ebay-kontoloeschungen.md), ohne Query, Fragment oder Zugangsdaten. Im Normalbetrieb gemeinsam mit Prüf-Token und eindeutig zugeordneter eBay-Verbindung. | `https://meldungen.example.de/api/eingang/ebay-kontoloeschung` |
| `EBAY_DELETION_TOKEN` | nein | Derselbe Prüf-Token wie im eBay Developer Portal: 32–80 Buchstaben, Ziffern, `_` oder `-`. Geheim halten. | Ausgabe von `openssl rand -hex 32` |
| `EBAY_DELETION_SETUP` | nein | Nur für den Erstaufbau einer neuen Production-App: Mit `true`, URL und Prüf-Token ausschließlich die Challenge beantworten. POST bleibt im Einrichtungsmodus 404. Nach Aktivierung des Keysets und Einrichtung der Verbindung wieder entfernen. Standard `false`. | `true` |
| `EBAY_DELETION_CONNECTION_ID` | nein | Optionale feste Vorgabe für bestehende Installationen: UUID einer eBay-Verbindung derselben Entwickler-App und Umgebung. Ohne Vorgabe ordnet Haben eine einzelne Verbindung automatisch zu; bei mehreren wählst du unter Geld › Verbindungen. | UUID der Verbindung |
| `LEXOFFICE_API_URL` | nein | Andere Basis-URL der Lexware-Office-API. Standard `https://api.lexware.io/v1` | `https://api.lexoffice.io/v1` |
| `SEVDESK_API_URL` | nein | Andere Basis-URL der sevDesk-API, nur zum Testen oder falls sevDesk die Adresse ändert. Standard `https://my.sevdesk.de/api/v1`; Ablauf in [Umzug aus sevDesk](sevdesk.md) | `https://my.sevdesk.de/api/v1` |

**Die Schlüssel getrennt vom Server sichern und bei einer Wiederherstellung beibehalten**, siehe [Backup und Wiederherstellen](installation-backup.md#backup-und-wiederherstellen). `BETTER_AUTH_SECRET` und `HABEN_ENCRYPTION_KEY` ersetzen einander nicht.

Bei Compose setzt `compose.yml` diese Variablen aus `.env` (`DATABASE_URL` und `MIGRATION_DATABASE_URL` wie eingetragen, ohne `DATABASE_URL` den bisherigen Zugang aus `DB_PASSWORD`; `BETTER_AUTH_URL` aus `DOMAIN`, `BETTER_AUTH_SECRET` aus `AUTH_SECRET`, `HABEN_ENCRYPTION_KEY` aus `ENCRYPTION_KEY`). Bei den Quadlets kommen die geheimen Werte aus Podman Secrets, der Rest aus `haben.env`; für den Datenbank-Container setzt das Quadlet `POSTGRES_USER=haben` und `POSTGRES_DB=haben`, das Passwort kommt aus dem Secret `haben-db-password`.

In den App-Container reicht `compose.yml` nur die Variablen durch, die dort unter `app` › `environment` stehen. Alle anderen, etwa `HABEN_TRUSTED_PROXIES` oder `HABEN_LOG_FORMAT`, wirken in `.env` allein nicht; trag sie in der `compose.override.yml` beim Dienst `app` unter `environment` ein. Bei den Quadlets gelten alle Zeilen aus `haben.env`.

### Secrets als Dateien

Statt des Werts darf bei diesen Variablen der Pfad zu einer Datei stehen, mit `_FILE` am Namen, etwa `BETTER_AUTH_SECRET_FILE=/run/secrets/auth-secret` für ein Docker- oder Kubernetes-Secret: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `HABEN_ENCRYPTION_KEY`, `STORAGE_ENCRYPTION_KEY`, `HABEN_SETUP_CODE`, `HABEN_METRICS_TOKEN`, `OIDC_CLIENT_SECRET`, `ANTHROPIC_API_KEY`, `EXTRACTION_API_KEY` und `EBAY_DELETION_TOKEN`.

- Ein Zeilenumbruch am Ende der Datei zählt nicht mit.
- Je Variable nur eine Quelle: Stehen Variable und Datei mit verschiedenen Werten da, ist die Datei leer oder nicht lesbar, startet Haben nicht und nennt die Variable, bei der Datei auch den Pfad.
- `MIGRATION_DATABASE_URL_FILE` gilt nur in einem eigenen Dienst, der vor der App mit `haben-entrypoint migrate` die Migrationen anwendet und sich beendet. Im App-Container bliebe die Datei für den Server lesbar und höbe die [getrennten Datenbankrollen](#getrennte-datenbankrollen) auf, deshalb startet die App mit ihr nicht. Quadlets und Helm geben die Eigentümerverbindung weiter als Variable aus ihrem Secret-Speicher (`type=env` bzw. `existingSecret`).
- Die Datenbank liest das Passwort des Eigentümers aus `POSTGRES_PASSWORD_FILE` ([postgres-Image](https://hub.docker.com/_/postgres), „Docker Secrets“), das Backup aus einer [Passwortdatei von libpq](https://www.postgresql.org/docs/current/libpq-pgpass.html) in `PGPASSFILE` mit der Zeile `*:*:*:haben:<Passwort>` und den Rechten 600.
- Das Backup liest sein restic-Passwort aus `RESTIC_PASSWORD_FILE` ([restic](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html)).

Für Compose steht ein vollständiges Beispiel in `compose.override.example.yml`, Abschnitt „Secrets als Dateien“. Es nimmt die Passwörter der Datenbank, beide Schlüssel und das Backup-Passwort aus `.env`; weitere Secrets aus der Liste oben kommen nach demselben Muster dazu. App und `migrate` lesen ihre Dateien als UID 1000 (`chown 1000` und `chmod 600`), Datenbank und Backup als root (`chmod 600` genügt).

Eine bestehende Installation umstellen:

1. Ein Backup anlegen (`docker compose exec backup backup.sh`).
2. Die Werte aus `.env` in die Dateien übernehmen. In `db-password`, `pgpass` und `migration-database-url` gehört das bisherige `DB_PASSWORD`: Eine bestehende Datenbank behält ihr Passwort, `POSTGRES_PASSWORD_FILE` gilt nur beim ersten Start.
3. Die Zeilen aus `.env` löschen. Stehen `DB_PASSWORD` und die Datei beide da, startet die Datenbank nicht.
4. `docker compose up -d`.

## Datenablage

| Was | Wo |
| --- | --- |
| Buchungen, Rechnungen (XML), die PDFs der Dokumente aus der Zeit vor der Ablage im Belegverzeichnis, Voranmeldungen mit ERiC-Protokoll, Audit-Log, verschlüsseltes ELSTER-Zertifikat, verschlüsselte API-Schlüssel für Lexoffice und sevDesk | PostgreSQL, Volume `haben-db` |
| Belegdateien, aus Lexoffice übernommene Dateien und die PDFs der seither erzeugten Rechnungen, Angebote, Auftragsbestätigungen, Lieferscheine, Mahnungen und Lohnabrechnungen | Volume `haben-belege` (`DOCUMENTS_DIR`), abgelegt unter dem SHA-256 der Datei (`ab/abcdef…`), mit `STORAGE_ENCRYPTION_KEY` verschlüsselt unter `enc/<Schlüssel-ID>/` |
| ERiC, von Haben heruntergeladen | Volume `haben-eric` (Compose: `eric`), im Container `/var/lib/haben/eric` (`ERIC_DIR`). Lässt sich jederzeit neu laden, nicht im Backup |
| ERiC-Logs | Volume `haben-eric-log` (Compose: `eric-log`), im Container `/var/lib/haben/eric-log` (`ERIC_LOG_DIR`). Nur zur Fehlersuche, nicht im Backup |
| TLS-Zertifikate von Caddy | Volume `haben-caddy` |
| Backup (restic-Repository), wenn `RESTIC_REPOSITORY` nicht gesetzt ist | Volume `haben-backups` (Compose: `backups`), im Backup-Container `/backups` |

Datenbank und Belege gehören ins Backup, denn sie unterliegen der [Aufbewahrungspflicht](exporte.md#aufbewahrung) nach § 147 AO.

### Belegdateien verschlüsseln

Mit `STORAGE_ENCRYPTION_KEY` verschlüsselt Haben jede Belegdatei, bevor sie ins Volume `haben-belege` geht, auch die Teile unfertiger Uploads. Ein Abzug dieses Volumes zeigt dann weder Inhalte noch Dateinamen, die auf einen Beleg schließen lassen. Unverschlüsselt bleiben eigene [Belegvorlagen](belegvorlagen.md) im Ordner `vorlagen` und die Datenbank mit den erfassten Angaben, dem Text der Belege für die Suche und den Rechnungen als XML. Ab Werk ist die Verschlüsselung aus.

> [!IMPORTANT]
> Ohne `STORAGE_ENCRYPTION_KEY` lässt sich kein verschlüsselter Beleg mehr lesen, auch nicht aus dem Backup. Sichere den Schlüssel wie `HABEN_ENCRYPTION_KEY` getrennt vom Server ([Backup](installation-backup.md#backup-und-wiederherstellen)). Nach einem Wechsel oder dem Ausschalten bewahrst du auch den bisherigen auf, solange es Backups von vorher gibt: Nur mit ihm lassen sich deren Belege einspielen.

Die Variable gibt vor, wie die Dateien liegen sollen. Passt der Bestand nicht dazu, startet Haben nicht und nennt den Befehl. Den Schlüssel braucht auch das Backup, für den [Test-Restore](installation-backup.md#test-restore) und zum [Wiederherstellen](installation-backup.md#wiederherstellen):

- **Compose:** Er steht in der `.env`, `compose.yml` gibt ihn App und Backup.
- **Quadlets:** Er kommt als Podman-Secret `haben-storage-key`, mit den vorbereiteten Zeilen in `haben-app.container` und `haben-backup.container`.
- Die Vorlagen für Synology, TrueNAS, Unraid und Coolify reichen ihn noch nicht durch.

Bei einer neuen Installation setzt du den Schlüssel vor dem ersten Start, dann gibt es nichts umzustellen. Sonst wird bei angehaltener App umgestellt:

1. Haben und das Backup anhalten, nicht während eines laufenden Backups: `docker compose stop app backup` bzw. `systemctl --user stop haben-app haben-backup.timer`. Sonst kann ein Snapshot den Bestand halb umgestellt festhalten.
2. Den Schlüssel setzen (einschalten, neuer Schlüssel) oder entfernen (ausschalten); den bisherigen brauchst du im nächsten Schritt.
    - Compose: `STORAGE_ENCRYPTION_KEY` in der `.env`.
    - Quadlets: über das Secret `haben-storage-key` und die beiden `Secret=`-Zeilen dafür in `haben-app.container` und `haben-backup.container`, danach `systemctl --user daemon-reload`.
        - Einschalten: das Secret anlegen mit `openssl rand -base64 32 | tr -d '\n' | podman secret create haben-storage-key -` und die beiden Zeilen einkommentieren.
        - Wechseln: zuerst den bisherigen Wert mit `podman secret inspect --showsecret haben-storage-key` auslesen, dann das Secret mit `podman secret rm haben-storage-key` entfernen und wie beim Einschalten neu anlegen.
        - Ausschalten: den bisherigen Wert auslesen wie beim Wechseln und die beiden Zeilen auskommentieren.
3. Den Bestand umstellen. Beim Ausschalten und beim Wechsel braucht der Lauf den bisherigen Schlüssel als `STORAGE_ENCRYPTION_KEY_OLD` (auch als `_FILE`); `read -rs` hält ihn aus der Shell-History. Zum Einschalten entfallen die erste Zeile und `-e STORAGE_ENCRYPTION_KEY_OLD`.

    ```bash
    read -rs STORAGE_ENCRYPTION_KEY_OLD && export STORAGE_ENCRYPTION_KEY_OLD
    docker compose run --rm -e STORAGE_ENCRYPTION_KEY_OLD --entrypoint haben app dateien-umstellen
    ```

    Mit den Quadlets statt der zweiten Zeile, beim Ausschalten ohne die Zeile mit `haben-storage-key`:

    ```bash
    podman run --rm --network haben --env-file ~/.config/haben/haben.env \
      --secret haben-database-url,type=env,target=DATABASE_URL \
      --secret haben-auth-secret,type=env,target=BETTER_AUTH_SECRET \
      --secret haben-encryption-key,type=env,target=HABEN_ENCRYPTION_KEY \
      --secret haben-storage-key,type=env,target=STORAGE_ENCRYPTION_KEY \
      -e STORAGE_ENCRYPTION_KEY_OLD -v haben-belege:/var/lib/haben/belege \
      --entrypoint haben docker.io/tristanteu/haben:latest dateien-umstellen
    ```

    Mit Single Sign-on (`OIDC_ONLY=true`) kommt `--secret haben-oidc-client-secret,type=env,target=OIDC_CLIENT_SECRET` dazu, sonst startet der Befehl nicht.

    Der Befehl schreibt jede Datei neu, prüft sie und entfernt erst dann die alte Fassung. Bricht er ab, startest du ihn erneut; er macht dort weiter. Unfertige Uploads verwirft er, sie beginnen neu. Eine Datei, die sich nicht öffnen lässt, nennt er und lässt sie liegen: Ersetze sie aus dem Backup und rufe den Befehl noch einmal auf, vorher startet Haben nicht.

4. Haben und das Backup starten: `docker compose up -d` bzw. `systemctl --user start haben-app haben-backup.timer`. Das Backup läuft danach mit dem neuen Schlüssel.

Alte Fassungen bleiben in den Backups, bis deren Aufbewahrung endet. Ist ein alter Schlüssel oder Klartext in fremde Hände geraten, hilft nur ein neues Backup-Repository.
