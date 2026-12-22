---
title: "Entwicklung: an Haben mitarbeiten"
description: >-
  Lokale Entwicklungsumgebung mit Bun und PostgreSQL, Befehle, Tests, Migrationen und Konventionen
  für alle, die an Haben mitarbeiten wollen.
# Für Entwickler: nicht in der Suche der Website (entwicklung.md, „Navigation und Suche“)
search:
  exclude: true
---

# Entwicklung

Den Aufbau im Detail beschreibt [Architektur](architektur.md).

## Voraussetzungen

- [Bun](https://bun.com) in der Version aus `packageManager` in `package.json` (Laufzeit und Paketmanager zugleich; Node, npm und pnpm braucht Haben nicht)
- PostgreSQL 19, lokal oder als Container
- Alternativ zu beiden: Docker oder Podman mit Compose, siehe [Mit Docker Compose](#mit-docker-compose)
- Optional: ein C-Compiler (`cc`) für die ERiC-Tests mit nachgebauter Bibliothek, Java 25 (wie in der CI) für den KoSIT-Validator
- Optional: poppler-utils (`pdftotext`, `pdffonts`, `pdfimages`) für die Tests erzeugter PDFs, siehe [Übersprungene Tests](#übersprungene-tests)

## Lokale Umgebung

```sh
git clone https://github.com/Speicherstadt/haben.git
cd haben
bun install
cp apps/web/.env.example apps/web/.env
```

In `apps/web/.env` trägst du mindestens `DATABASE_URL`, `BETTER_AUTH_SECRET` und `HABEN_ENCRYPTION_KEY` ein (beide mit `openssl rand -base64 32`). `BETTER_AUTH_URL` bleibt `http://localhost:3000`. Alle Variablen erklärt [Konfiguration](installation-konfiguration.md#umgebungsvariablen).

> [!NOTE]
> Leere Zeilen wie `ELSTER_HERSTELLER_ID=` gelten als nicht gesetzt. Ohne ERiC (`ERIC_HOME` oder unter Einstellungen geladen nach `ERIC_DIR`) arbeitet Haben mit dem simulierten ELSTER-Client, ohne `ANTHROPIC_API_KEY`, `EXTRACTION_BASE_URL` oder Zugang in den Einstellungen ohne KI-Auslesung. Für die Auslesung mit einem eigenen Modell genügt ein lokales Ollama mit `EXTRACTION_BASE_URL=http://localhost:11434/v1` und `EXTRACTION_MODEL=qwen2.5vl:7b`.

Läuft die Instanz hinter einem Proxy mit eigener Domain, lehnt Vite fremde Hostnamen ab („Blocked request. This host … is not allowed"). Die erlaubten Hosts gehören nicht in `vite.config.ts`, sondern in die Umgebungsvariable — sie gilt dann nur für die eigene Umgebung:

```sh
__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.example.org bun run dev
```

Mehrere Domains mit Komma trennen, ein führender Punkt schließt Subdomains ein. `localhost` ist immer erlaubt.

Datenbank anlegen und Migrationen anwenden. Das Migrationsskript liest `DATABASE_URL` wie der Dev-Server aus `apps/web/.env`; eine Variable in der Umgebung geht vor:

```sh
createdb haben
export DATABASE_URL=postgres://haben:haben@localhost:5432/haben
bun run db:migrate
bun run dev        # http://localhost:3000
```

Den Einrichtungscode für das erste Konto schreibt der Server ins Terminal; mit `HABEN_SETUP_CODE` in `apps/web/.env` bleibt er fest.

### Testdaten

Statt sich von Hand einzurichten, füllt `bun run dev:daten` eine Datenbank ohne Konto mit Testdaten: das Konto `max@example.com` (Passwort `ein-sehr-langes-e2e-passwort`), Firmendaten, Kunden und Lieferanten, Rechnungen als Entwurf, festgeschrieben und überfällig mit Mahnung, Angebot, Auftragsbestätigung mit Lieferschein, Serienrechnung, Dauerbeleg mit Vertrag, Belege und Bankumsätze, genug für Screenshots und zum Ausprobieren jedes Belegeditors. Der Befehl liest `DATABASE_URL` wie der Dev-Server und migriert; eine Datenbank mit Konto lässt er unberührt. Für frische Daten eine neue Datenbank anlegen:

```sh
createdb haben_testdaten
DATABASE_URL=postgres://haben:haben@localhost:5432/haben_testdaten bun run dev:daten
DATABASE_URL=postgres://haben:haben@localhost:5432/haben_testdaten bun run dev
```

Belegdateien landen ohne weitere Angabe in `apps/web/data/belege` (`DOCUMENTS_DIR`, von Git ignoriert).

## Mit Docker Compose

Ohne Bun und PostgreSQL auf dem eigenen Rechner startet `compose.yml` im Hauptordner die ganze Entwicklungsumgebung:

```sh
git clone https://github.com/Speicherstadt/haben.git
cd haben
docker compose up   # http://localhost:3000
```

Compose startet PostgreSQL 19 (dasselbe Image `tristanteu/haben-db` wie im Betrieb), installiert die Abhängigkeiten, wendet die Migrationen an und startet den Dev-Server. Der Projektordner ist in den Container eingehängt; Änderungen am Code lädt der Dev-Server beim Speichern neu. Nach einer Änderung an `bun.lock` reicht ein Neustart (`docker compose restart app`); nach einer Änderung an `deploy/dev/` oder einer neuen Bun-Version baut `docker compose up --build` den Container neu. Den Einrichtungscode für das erste Konto zeigt das Log (`docker compose logs app`). [Testdaten](#testdaten) statt der Einrichtung legt im laufenden Container an, mit den Schlüsseln aus dem Volume:

```sh
docker compose exec -u bun app sh -c 'set -a; . /var/lib/haben/schluessel.env; bun run dev:daten'
```

- **Schlüssel:** `BETTER_AUTH_SECRET` und `HABEN_ENCRYPTION_KEY` erzeugt der Container beim ersten Start zufällig und legt sie im Volume `daten` ab, zusammen mit den Belegen und einem heruntergeladenen ERiC. Feste Schlüssel stehen nicht im Repository.
- **`apps/web/.env`** ist nicht nötig. Liegt sie vor, gelten ihre übrigen Werte auch im Container (etwa `ANTHROPIC_API_KEY` oder `HABEN_SETUP_CODE`); Datenbank, Adresse, Schlüssel, Belegordner und ERiC setzt `compose.yml`.
- **`node_modules`** liegen in eigenen Volumes, damit der Container seine nativen Pakete für Linux hat, auch wenn der Rechner macOS ist. Fehlen die Ordner auf dem Rechner, legt Docker sie unter Linux leer und mit Besitzer root an; ein späteres `bun install` ohne Container scheitert dann an den Rechten. Wer beides nutzen will, führt `bun install` deshalb zuerst auf dem Rechner aus. Ein neuer Workspace braucht ein eigenes Volume in `compose.yml`; ein Fork trägt die Volumes seiner eigenen Pakete in `compose.override.yml` ein, das Docker Compose von selbst dazunimmt.
- **Ports:** Die App lauscht auf `127.0.0.1:3000`, die Datenbank auf `127.0.0.1:5432` (Benutzer und Passwort `haben`). Läuft dort schon etwas, wählen `HABEN_DEV_PORT` und `HABEN_DEV_DB_PORT` andere Ports, etwa `HABEN_DEV_DB_PORT=5433 docker compose up`.
- **Linux:** Der Benutzer im Container hat die ID 1000. Ist die eigene eine andere (`id -u`), baut `HABEN_DEV_UID=$(id -u) HABEN_DEV_GID=$(id -g) docker compose up --build` den Container passend, sonst kann der Dev-Server Dateien wie `src/routeTree.gen.ts` nicht schreiben. Die Volumes übernimmt der Container beim nächsten Start für die neue ID. Befehle im Container startest du als dieser Benutzer, damit neue Dateien dir gehören: `docker compose exec -u bun app bun …`.

Die Datenbank im Container eignet sich auch für die Tests vom Rechner aus. Die Testdatenbanken legst du einmal an:

```sh
docker compose exec db createdb -U haben haben_test
docker compose exec db createdb -U haben haben_e2e
```

`docker compose down` hält die Umgebung an, die Daten bleiben erhalten. `docker compose down -v` löscht Datenbank, Belege und Schlüssel.

### Prüfungen ohne Bun auf dem Rechner

Ist Bun nicht installiert, laufen die Prüfungen im selben Container. `run` startet dafür einen eigenen Container neben dem Dev-Server und die Datenbank mit; `-u bun` sorgt dafür, dass neue Dateien dir gehören:

```sh
docker compose run --rm -u bun app bun install --frozen-lockfile   # einmal, wenn `docker compose up` noch nie lief
docker compose run --rm -u bun app bun run lint
docker compose run --rm -u bun app bun run typecheck
docker compose run --rm -u bun app bun run build
docker compose exec db createdb -U haben haben_test                 # einmal, die Datenbank muss laufen
docker compose run --rm -u bun -e TEST_DATABASE_URL=postgres://haben:haben@db:5432/haben_test app bun run test
```

Im Container ist `db` der Name des Datenbankservers, nicht `localhost`. Die Ende-zu-Ende-Tests brauchen die Browser von Playwright, die der Container nicht hat; sie laufen in der CI oder mit Bun auf dem Rechner.

Mit [getrennten Datenbankrollen](installation-konfiguration.md#getrennte-datenbankrollen) bleibt `DATABASE_URL` die App-Anmeldung; `MIGRATION_DATABASE_URL` führt Migration und Rechtevergabe aus. `TEST_DATABASE_URL` braucht weiterhin einen Betreiber mit Superuser- und `CREATEDB`-Rechten für die isolierten Testdatenbanken. Für den abgesicherten Browserlauf bleibt `E2E_DATABASE_URL` die Betreiberbasis; `E2E_APP_DATABASE_URL` ergänzt die echte Serveranmeldung. Der E2E-Reset legt ausschließlich Testrollen namens `haben_e2e_app` oder `haben_e2e_app_<kennung>` an. Ohne die zusätzliche Adresse bleibt der bisherige Testweg erhalten.

Die Doku baut ein Container mit Python, wie in der CI mit Zensical. Er läuft unter der eigenen Nutzerkennung, damit `site/` und `.cache/` danach nicht `root` gehören. Git braucht er nicht, der Befehl geht also auch in einem Git-Worktree; ohne git im Container fehlt nur das Änderungsdatum unter den Seiten:

```sh
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/docs -w /docs python:3.15-slim sh -c 'pip install -q --user -r requirements-docs.txt && python -m zensical build --strict && python scripts/doku-listen/haben_doku_listen.py site'
```

Die Adresse der Website (Canonical, `og:url`, Sitemap, `robots.txt`) liest der Build aus der Variable `DOKU_URL`, ohne sie gilt `https://haben.app/`. Ein anderes Repository mit eigener Doku, etwa Haben AT, setzt sie am Repository (nicht an der Organisation) auf seine Adresse mit abschließendem Schrägstrich. Ohne Docker geht das lokal mit `export DOKU_URL=…` und `zensical build --strict`, danach `python scripts/doku-startseite/haben_doku_startseite.py site "$DOKU_URL"` und `python scripts/doku-llms/haben_doku_llms.py docs site mkdocs.yml "$DOKU_URL"`. Der zweite legt für Sprachmodelle und Agenten jede Seite im Index als Markdown neben ihre HTML-Fassung und schreibt `llms.txt`.

### Mehrere Umgebungen nebeneinander

`compose.yml` heißt fest `haben-dev`; ein zweiter Klon oder ein Git-Worktree mit demselben Namen würde Container und Datenbank des ersten übernehmen. Für jede weitere Umgebung deshalb einen eigenen Projektnamen und freie Ports wählen:

```sh
HABEN_DEV_PORT=3001 HABEN_DEV_DB_PORT=5433 docker compose -p haben-mein-branch up
```

Projektname und Ports gelten für jeden Befehl dieser Umgebung, auch für `run`, `exec` und `down`; `run` startet die Datenbank mit und stieße auf dem Standardport mit einer laufenden Umgebung zusammen. `docker compose -p haben-mein-branch down -v` räumt die Umgebung samt Daten wieder ab.

Tests mit Bun auf dem Rechner brauchen keine eigene Umgebung: Vitest und Playwright legen ihre Datenbanken neben dem Namen in `TEST_DATABASE_URL` und `E2E_DATABASE_URL` an ([Tests](#tests)). Mehrere Worktrees teilen sich deshalb einen Postgres, auch gleichzeitig, mit eigenen Datenbanknamen und eigenem `E2E_PORT`; die SSO-Specs haben feste Ports und laufen nur einzeln.

## Befehle

| Befehl | Was er tut |
| --- | --- |
| `bun run dev` | Dev-Server der Web-App auf Port 3000 (Vite) |
| `bun run build` | Baut die Web-App (`apps/web/.output`) |
| `bun run typecheck` | `bun check` in jedem Paket, in `apps/web` zusätzlich für `e2e` (Ende-zu-Ende-Tests und beide Playwright-Konfigurationen), danach für `deploy` (das Werkzeug in `deploy/instanzen`, kein Workspace, Gründe in `deploy/tsconfig.json`, und den [Compose-Generator](compose-generator.md)) und für die Skripte unter `scripts/`. [`bun check`](https://bun.com/docs/runtime/check) meldet dieselben Fehler wie `tsc` aus TypeScript 7.1, braucht aber viel weniger Zeit und Speicher; `--no-script`, damit nie ein Skript namens `check` statt der Prüfung läuft |
| `bun run typecheck:tsc` | Dieselben Projekte mit `tsc` (TypeScript 7, der Compiler in Go); läuft in der CI als Gegenprobe zu `bun check` |
| `bun run lint` | Biome über das ganze Repository (Lint und Formatierung), danach Modulgrenzen, Seitenabdeckung, Dateigröße, 4px-Raster, natives Aufklappen, `let`, Einheiten und Skills ([Automatische Prüfungen der Regeln](mitwirken.md#automatische-prüfungen-der-regeln)) |
| `bun run format` | Formatiert JavaScript, TypeScript und JSON mit Biome |
| `bunx knip@5.88.1 --include files,dependencies,unlisted` | Unbenutzte Dateien und Abhängigkeiten (Einstiegspunkte in `knip.jsonc`); nicht in der CI, vor dem Löschen mit `git grep` gegenprüfen |
| `bun run test` | Alle Tests mit Vitest (nicht `bun test`: das wäre der Test-Runner von Bun) |
| `bun run db:generate` | Migration aus Schemaänderungen erzeugen (drizzle-kit) |
| `bun run db:migrate` | Ausstehende Migrationen anwenden |
| `bun run db:check-migrations <Zielbranch oder Commit>` | [Migrationen](#migrationen) mit Neuinstallation und Update prüfen |
| `bun run db:pruefliste <Tabelle>` | [Prüfliste für eine neue Custom-Migration](#migrationen) ausgeben |
| `bun run db:reconcile` | [Eigene Migrationen](#migrationen) mit dem aktuellen `main` abgleichen |
| `bun run e2e` | Ende-zu-Ende-Tests mit Playwright (braucht `E2E_DATABASE_URL`, siehe [Ende-zu-Ende-Tests mit Playwright](#ende-zu-ende-tests-mit-playwright)) |
| `bun run --cwd apps/web start` | Gebaute App starten (`.output/server/index.mjs`) |
| `bun run --cwd packages/dokumente kosit [ausgabeverzeichnis]` | Beispielrechnungen erzeugen und mit dem KoSIT-Validator prüfen |
| `bun run --cwd packages/dokumente zugferd [ausgabeverzeichnis]` | ZUGFeRD-PDFs der Beispielrechnungen erzeugen und mit dem Mustang-Validator prüfen ([ZUGFeRD-PDFs](#zugferd-pdfs)) |
| `pip install -r requirements-docs.txt && zensical serve` | Diese Dokumentation als Website lokal auf Port 8000 (Zensical); `zensical build --strict` und `python scripts/doku-listen/haben_doku_listen.py site` wie in der CI. Regeln für die Seiten unter der Tabelle |
| `bun run docs:screenshots` | Nimmt die Bilder in README und Doku neu auf (`docs/screenshot-*.png`, hell und dunkel, siehe [Bilder für README und Doku](#bilder-für-readme-und-doku)), danach Vorschaubild und Hero |
| `bun run --cwd apps/firmenportal start` | Startet das Firmenportal (#504); die Variablen wie in `deploy/firmenportal/firmenportal.env.example`, etwa in `apps/firmenportal/.env` (Bun liest sie selbst). Mit `PORTAL_URL=http://localhost:…` geht die Anmeldung nur in Chromium: Safari und WebKit speichern die `Secure`-Cookies dort nicht, für sie gehört TLS davor; Tests laufen mit `bun run test` (`apps/firmenportal/src/*.test.ts`, gegen einen OIDC-Testanbieter auf Loopback) |
| `bun run --cwd apps/elster-helfer build` | Baut die Erweiterung „Haben für Mein ELSTER“ nach `apps/elster-helfer/dist`; diesen Ordner lädt Chrome als entpackte Erweiterung. Die ZIPs für Chrome und Firefox wie im Release: `bun scripts/elster-helfer/paket.ts v<Version> <Ordner>` |
| `bun run elster-helfer:store-bilder` | Nimmt die Bilder der Store-Einträge der Erweiterung neu auf (`apps/elster-helfer/store/bilder`, mit Chromium von Playwright) |
| `bun scripts/prs/rangliste.ts` | Rangliste der offenen Pull Requests vorschlagen (Skill `prs-abarbeiten`), mit `gh` |
| `bun scripts/prs/migrationen.ts` | [Migrationswarteschlange](#migrationen) mit angemeldetem `gh` anzeigen |
| `bun scripts/release/vorschau.ts` | Vorschau auf das nächste Release: Art, Commits, Issues, die es schließt, und Hinweise (Skill `release`), nur mit git |
| `bun run docs:social-preview` | Rendert `scripts/social-preview/social-preview.html` nach `docs/social-preview.png` (1280 × 640, Bild für Settings › Social preview) |
| `bun run docs:hero` | Rendert `scripts/hero/hero.html` nach `docs/hero-hell.png` und `docs/hero-dunkel.png` (1280 × 360 bei doppelter Auflösung, Bild oben in der README; Slogan in IBM Plex Serif aus `packages/dokumente/fonts`) |

Seiten der Doku:

- **Front Matter:** `title:` (für Suchmaschinen, höchstens etwa 60 Zeichen; die Navigation nimmt den Namen aus `mkdocs.yml`) und `description:` (höchstens etwa 160 Zeichen, Pflicht). Daraus setzt `overrides/main.html` Beschreibung und Open Graph. Eine Seite, deren Inhalt anderswohin umgezogen ist, bleibt mit `weiterleitung:` auf das neue Ziel (etwa `installation-anbindungen.html#kontoabruf-über-fints` oder eine andere Website), `search: exclude: true` und einem Eintrag unter `not_in_nav` in `mkdocs.yml`: Sie leitet sofort weiter, steht mit `noindex` nicht im Index und nicht in der Sitemap.
- **Hinweise** im Stil von GitHub (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]` allein in der ersten Zeile); die deutschen Titel setzt `scripts/doku-hinweise`.
- **Listen:** eine Leerzeile vor jeder Liste und vor dem Punkt nach einem eingerückten Absatz, sonst stehen die Punkte auf der Website im Fließtext (prüft `scripts/doku-listen` nach dem Build). Was zu einem Punkt gehört (weiterer Absatz, Code, Tabelle, Unterliste), ist um vier Leerzeichen eingerückt; mit zwei oder drei steht es außerhalb des Punkts.
- **Kurz halten:** So viel wie nötig, so wenig wie möglich. Ein Satz bleibt, wenn ihn jemand braucht, um Haben zu nutzen, zu betreiben oder daran mitzuarbeiten, um zu wissen, was nach Recht, Steuer oder GoBD gilt, oder um Datenverlust oder eine Sicherheitslücke zu vermeiden. Nicht in die Doku gehören:

    - wie der Code intern entscheidet: Kommentar im Code; nur Grundsätzliches (Module, Hash-Kette, Siegel) in `architektur.md`;
    - Schritte für Agenten: Skill unter `.agents/skills/`;
    - was eine alte Version anders machte, wenn niemand danach handeln muss: Beschreibung des Pull Requests unter „Für das Release“ (Ausnahme unter „Versionen“);
    - Sätze, die nur wiederholen, ankündigen oder zusammenfassen.

    Jedes Thema steht an einer Stelle, die anderen verweisen. Ein Absatz oder Listenpunkt hat höchstens 100 Wörter (Hinweis von „PR-Regeln“); mehrere Fälle werden eine Liste, Fehler und was dann zu tun ist eine Tabelle.

- **Versionen:** Eine Versionsnummer steht nur da, wenn die Version veröffentlicht ist und Betreiber sie zum Handeln brauchen, etwa „Images bis 0.17.0 haben die Nummer noch nicht“; wer sie beim Schreiben schätzt, irrt leicht. Sonst nennt die Seite, was gilt, etwa das Jahr, ab dem etwas zählt.
- **Skills:** Die Beschreibung im Front Matter sagt nur, wann ein Agent den Skill lädt; sie steht in jeder Session im Kontext. Der Hauptteil trägt den Ablauf, den jeder Aufruf braucht; Vorlagen, lange Befehlslisten und was nur eine Rolle braucht, liegen unter `references/` im Ordner des Skills, und der Hauptteil sagt, wann sie zu lesen sind. Was ein Skript entscheiden kann, entscheidet ein Skript, nicht ein Absatz im Skill.
- **Unterseiten statt langer Seiten:** Eine Seite bleibt unter etwa 8.000 Wörtern. Was nur ein Teil der Leser braucht (ein Anbieter, eine Rechtsform, ein Sonderfall, eine Nachschlagetabelle), steht auf einer eigenen Seite mit flachem Namen wie `bank-zahlungsdienstleister.md`, nicht in einem Unterordner: Kurzlinks wie `haben.app/bank/` legt `scripts/doku-kurzlinks` nur für Seiten direkt unter `docs/` an, und ein Ordner `bank/` nähme `bank.md` den Kurzlink. Die Anker bleiben gleich; an der alten Stelle steht ein kurzer Abschnitt mit den alten Ankern als `<a id>` und einem Verweis, damit Links aus ausgelieferten Versionen und von außen weiter treffen.
- **Navigation und Suche:** Eine neue Seite steht in der Navigation in `mkdocs.yml`; `ueberblick.md` nennt je Bereich nur die Einstiege. Seiten für Entwickler (Bereich „Entwicklung“) tragen `search: exclude: true`, damit die Suche Nutzer nicht dorthin führt.
- Was der Build sonst ergänzt (Änderungsdatum, Weiterleitungen, kanonische Startseite), machen die Skripte `scripts/doku-*`; Tests mit `python -m unittest discover -s scripts/<ordner>`.

## Tests

Die Tests laufen mit Vitest (`vitest.config.ts`), in der CI nach gemessener Dauer in vier Teilen (`bun scripts/ci/test-teil.ts <n>/4`, Budget 4 Minuten je Teil, [Laufzeiten](#laufzeiten-der-tests)); Dateien ohne Mocks oder Umgebungsänderungen teilen sich dabei einen Worker (`--no-isolate`). Aus `apps/web` heraus gestartet gilt dieselbe Konfiguration (`apps/web/vitest.config.ts`), ohne die Server-Plugins der App.

```sh
bun run test
TEST_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_test bun run test
bun --bun vitest run packages/core     # nur ein Bereich
TEST_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_test bun --bun vitest related --run $(git diff --name-only origin/<branch> HEAD)   # nur Tests, die die geänderten Dateien importieren
```

`related` folgt den Imports: Eine Änderung in `apps/web` wählt meist eine Handvoll Dateien, eine in `packages/core` über dessen `index.ts` drei Viertel der Suite.

### Tests mit Postgres

Die Integrationstests in `apps/web/src/server` brauchen `TEST_DATABASE_URL`, sonst werden sie übersprungen.

- **Datenbank je Worker:** Jeder Worker klont seine Datenbank neben der genannten einmal aus der migrierten Vorlage, leert sie zwischen Testdateien per `DELETE` und stellt Startzeilen der Migrationen sowie alle Sequenzen wieder her; ändert ein Test Schema, Defaults, Constraints, Trigger, Funktionen, Rollen, Schemata oder Datenbank-Parameter, klont der nächste Aufruf selbsttätig neu (`apps/web/src/server/test-db.ts`). Auch `leeren` löscht für bekannte Tabellen der Vorlage per `DELETE` statt `TRUNCATE`.
- **Platzhalter-PDF:** Um bei den fünf Belegarten ohne eigenes Layout (Rechnungen, Angebote, Auftragsbestätigungen, Lieferscheine, Mahnungen und Entwurfsvorschauen) nicht jedes Mal Typst samt Schriften zu starten, setzt `setupTestDb()` ein minimales Platzhalter-PDF (XML und Einbettung laufen weiter echt); Tests, die PDF-Inhalt, Schriften oder Bilder prüfen, rufen `setupTestDb({ echtePdf: true })` auf.
- **Rechte:** Der Benutzer braucht `CREATEDB` und, damit die Tests gesperrte Tabellen leeren können, Superuser-Rechte. Der aus `compose.yml` hat beides.

> [!IMPORTANT]
> `TEST_DATABASE_URL` niemals auf einen Server mit echten Daten zeigen lassen. Die Tests löschen und überschreiben die Datenbanken `<name>_vorlage` und `<name>_<Nummer>` daneben.

### Nachbauten für Tests

- **sevDesk-Umzug:** Neue Tests des sevDesk-Umzugs nehmen `sevdeskFakeFetch` (`apps/web/src/server/modules/archiv/test-sevdesk-api.ts`) und beantworten nur die Pfade, auf die es ihnen ankommt; den Rest beantwortet es wie ein leeres Konto in Buchhaltungsversion 1.0. Ein neuer Abrufschritt, der kein leeres Ergebnis verträgt, etwa `/AccountingType/{id}`, bekommt seine Grundantwort dort und nicht in jedem einzelnen Test.
- **Skripte für die Konsole:** Tests der Skripte aus `apps/web/public`, die in der Konsole eines anderen Programms laufen (`lexware-sicherung.js`, `fastbill-belege.js`, `fastbill-datev.js`), nehmen `fakeBrowser` und `runInConsole` (`apps/web/src/server/modules/archiv/test-browser-skript.ts`): Downloads und Blob-Adressen nachgebaut, Pausen ohne echtes Warten.

### Temp-Ordner

- **Ordner je Lauf:** Vitest setzt für jeden Lauf `TMPDIR` auf einen eigenen Ordner `haben-test-<PID>-…` und löscht ihn am Ende; was Tests mit `tmpdir()` anlegen, verschwindet mit. Alle Worker des Laufs teilen sich diesen Ordner: Ein Test, der prüft, dass Code seine Temp-Ordner aufräumt, setzt `TMPDIR` auf einen eigenen Ordner (`vi.stubEnv("TMPDIR", …)`, wie in `packages/elster/src/process-client.test.ts`) und prüft, dass der danach leer ist.
- **Abgebrochene Läufe:** Den Ordner eines abgebrochenen Laufs löscht ein späterer Lauf bei seinem Start, wenn der Prozess des abgebrochenen nicht mehr läuft.
- **Im Arbeitsspeicher:** Die CI legt den Ordner mit `TMPDIR=/dev/shm` in den Arbeitsspeicher: Die Dateiablage ruft für jede neue Belegdatei `fsync` auf, und auf der Platte wartete das unter der Last der parallelen Worker sekundenlang. Wackeln Tests mit Belegdateien lokal, hilft unter Linux dasselbe; die ganze Suite belegt dort mit 4 Workern bis rund 4 GB Arbeitsspeicher.

Ältere Versionen ließen ihre Temp-Ordner direkt in `$TMPDIR` liegen. Einmalig löschen, wenn gerade kein Testlauf läuft, auch keiner in einem anderen Worktree:

```sh
find "${TMPDIR:-${TMP:-${TEMP:-/tmp}}}" -mindepth 1 -maxdepth 1 -type d \( -name 'haben-belege-*' -o -name 'haben-migration*' -o -name 'haben-mandate-*' -o -name 'haben-trigger-*' -o -name 'haben-firmendaten-migration-*' -o -name 'eric-test-*' -o -name 'eric-review-*' \) -exec rm -rf {} +
```

### Übersprungene Tests

Einige Tests brauchen Werkzeuge oder Daten, die nicht überall da sind. Fehlen sie, werden die Tests übersprungen oder schlagen fehl; ein grüner Lauf heißt dann nur, dass der Rest grün ist. Was übersprungen wurde, gehört deshalb in die Beschreibung des Pull Requests:

| Fehlt | Folge | Im Dev-Container | In der CI |
| --- | --- | --- | --- |
| `AUTHELIA_TEST_ISSUER`, `AUTHELIA_TEST_USERS_FILE` | Reale Authelia-Referenztests ohne eigene Testinstanz übersprungen | nein | nein |
| `TEST_DATABASE_URL` | alle Postgres-Tests übersprungen | mit `-e`, siehe oben | ja |
| `pdftotext`, `pdffonts`, `pdfimages` (poppler-utils) | Tests zu Text, Schriften und Bildern in erzeugten PDFs werden übersprungen oder schlagen fehl | ja | ja |
| `helm` | Tests des Helm-Charts in `scripts/deploy-vorlagen/helm.test.ts` übersprungen | nein | ja |
| `zip`, `unzip` | Test des Pakets „Haben für Mein ELSTER“ schlägt fehl | ja | ja |
| `cc` | ERiC-Tests mit nachgebauter Bibliothek übersprungen | nein | ja |
| ERiC (`ERIC_HOME` oder `ERIC_DIR`) | Tests mit echtem ERiC übersprungen | nein | nein |
| Netz | Schema der Deutschen Kreditwirtschaft für SEPA übersprungen | ja | ja, sonst Fehler |
| `HABEN_SUCHMESSUNG=1` | Messung der Schnellsuche mit den Mengen aus #617 übersprungen (`search-messung.test.ts`, [Entscheidung](adr/suche-postgres.md)); läuft ein bis zwei Minuten: `docker compose run --rm -u bun -e TEST_DATABASE_URL=postgres://haben:haben@db:5432/haben_test -e HABEN_SUCHMESSUNG=1 app bun --bun vitest run apps/web/src/server/functions/search-messung.test.ts` | mit `-e` | nachts und vor jedem Release (`ci-voll.yml`) |
| `ERIC_DOKU` (Dokumentation von ERiC mit den Schemas für Lohnsteuerbescheinigung und Gewerbesteuer) | Schema-Tests in `packages/elster/src/lstb.test.ts` und `packages/elster/src/kst.test.ts` übersprungen | nein | nein |
| Java, wenn `ERIC_DOKU` gesetzt ist | beide Schema-Tests schlagen fehl. Sonst brauchen nur `kosit` und `zugferd` Java (eigene Befehle, keine Tests) | nein | `kosit` und `zugferd` als eigene Jobs |

### Umgebungsvariablen für Tests und Image

Für Betreiber nicht gedacht, deshalb nicht in [Konfiguration](installation-konfiguration.md):

| Variable | Wofür |
| --- | --- |
| `ENABLE_BANKING_API_URL`, `STRIPE_API_URL`, `PAYPAL_API_URL` (Live und Sandbox), `AMAZON_SP_API_URL`, `AMAZON_LWA_TOKEN_URL`, `ETSY_API_URL`, `ETSY_TOKEN_URL`, `ETSY_AUTH_URL`, `EBAY_API_URL`, `EBAY_TOKEN_URL`, `EBAY_AUTH_URL`, `GOOGLE_PLAY_TOKEN_URL`, `GOOGLE_PLAY_STORAGE_URL`, `APP_STORE_CONNECT_URL`, `EVATR_API_URL`, `FASTBILL_API_URL`, `MOCO_API_URL`, `ERIC_DOWNLOAD_URL` | andere Adresse des Anbieters, etwa ein Nachbau auf `localhost` in Tests; ohne Angabe die echte |
| `PDF_WORKER_PATH` | Prozess für die Vorschau von PDF-Belegen; im Image gesetzt, nötig für jeden gebauten Server (`bun run --cwd apps/web start`), nicht für den Entwicklungsserver |
| `ERIC_WORKER_PATH`, `HABEN_EINVOICE_DIR` | Pfad zum ERiC-Worker bzw. zu `packages/dokumente` (Typst-Vorlage, Schriften); im Image gesetzt |
| `ELSTER_SIMULIERT_DAUER_MS` | ohne ERiC: so viele Millisekunden braucht jede Antwort des simulierten Clients, für Tests mit langsamem ERiC |
| `PORT` | Port des App-Servers, im Image `3000` |
| `HABEN_COMMIT` | Commit des Images aus dem gleichnamigen Build-Argument, `haben status` zeigt ihn |

### Tests mit echtem ERiC

ERiC darf nicht im Repository oder in der CI liegen. Ist es lokal da (`ERIC_HOME` oder per `install-cli.ts` nach `ERIC_DIR` geladen), prüft ERiC zusätzlich lokal Schema und Plausibilität; gesendet wird nichts:

- `packages/elster/src/eric-*.test.ts` bauen jede Nachricht in vielen Varianten; ohne ERiC werden sie übersprungen. Fälle für ein Jahr, dessen Plugin dem geladenen ERiC fehlt, ebenso.
- Die Integrationstests in `apps/web/src/server` lassen über `EricGeprueftClient` (`test-eric.ts`) jedes XML aus ihren Szenarien von ERiC prüfen.

```sh
bun packages/elster/src/install-cli.ts --lizenz-akzeptiert   # einmalig, lädt nach ERIC_DIR (Standard data/eric)
ERIC_DIR=data/eric bun --bun vitest run packages/elster
ERIC_DIR=data/eric TEST_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_test bun run test
bun packages/elster/src/check-formats-cli.ts   # Nachrichten des Postfachs; auch als Knopf unter Einstellungen › ELSTER › ERiC
```

Ohne Linux x86_64 (arm64) laufen die Tests mit `ERIC_WORKER_COMMAND` wie unter [ELSTER auf arm64](installation-anbindungen.md#elster-auf-arm64); emuliert dauert ein Aufruf rund 25 Sekunden, alle Dateien zusammen rund 40 Minuten. Die Test-Hersteller-ID `74931` sperrt ERiC seit 39.4 auch für die lokale Prüfung (Entwicklerhandbuch, Kap. 10.1.1); die Tests nehmen `ELSTER_HERSTELLER_ID` oder eine Platzhalter-ID.

### Schemas der SEPA-Überweisung und -Lastschrift

`sepa.test.ts` (pain.001.001.09) und `sepa-lastschrift.test.ts` (pain.008.001.08) in `packages/core/src` prüfen die Dateien gegen das Schema von ISO 20022 und gegen das Technical Validation Subset der Deutschen Kreditwirtschaft (Anlage 3 des DFÜ-Abkommens). Die ISO-Schemas dürfen frei weitergegeben werden und liegen in `packages/core/test-fixtures/sepa/`. Die der DK stehen auf ebics.de ohne Lizenzangabe; der Test lädt sie deshalb von einem festen Commit und prüft den SHA-256. Ohne Netz wird das lokal übersprungen, in der CI schlägt es fehl. Eine neue Version der Anlage 3 bringt neues Schema, URL und Prüfsumme in den Test.

### KoSIT-Validator

Der CI-Job `kosit` erzeugt die Beispielrechnungen aus `packages/dokumente/src/beispielrechnungen.ts` in allen Formaten und prüft sie mit dem KoSIT-Validator und der XRechnung-Konfiguration. Lokal mit Java 25 und Validator und Konfiguration von GitHub (`itplr-kosit/validator`, `itplr-kosit/validator-configuration-xrechnung`, Versionen in `.github/workflows/ci.yml` unter `KOSIT_VALIDATOR` und `KOSIT_XRECHNUNG`):

```sh
KOSIT_JAR=/pfad/validator-<version>-standalone.jar \
KOSIT_CONFIG=/pfad/scenarios.xml \
bun run --cwd packages/dokumente kosit /tmp/haben-kosit
```

Ohne die Variablen sucht das Skript unter `/var/tmp/kosit/` (das `*-standalone.jar` in `validator/`, `xr/scenarios.xml`). Neue Versionen von Validator, Konfiguration und Mustang bringt Renovate als Pull Request; dessen Jobs `kosit` und `zugferd` prüfen die Rechnungen damit.

### ZUGFeRD-PDFs

Der CI-Job `zugferd` erzeugt die ZUGFeRD-PDFs der Beispielrechnungen und prüft sie mit dem [Mustang-Validator](https://github.com/ZUGFeRD/mustangproject): das PDF als PDF/A-3 (veraPDF) und das eingebettete `factur-x.xml` nach Factur-X. Lokal mit Java und `Mustang-CLI-<version>.jar` aus den Releases von `ZUGFeRD/mustangproject` (Version in `.github/workflows/ci.yml` unter `MUSTANG`):

```sh
MUSTANG_JAR=/pfad/Mustang-CLI-<version>.jar bun run --cwd packages/dokumente zugferd /tmp/haben-zugferd
```

### Ende-zu-Ende-Tests mit Playwright

```sh
createdb haben_e2e            # einmalig; der Name muss auf „e2e“ enden, die Datenbank wird bei jedem Lauf geleert
E2E_DATABASE_URL=postgres://haben@localhost:5432/haben_e2e bun run e2e
bun run e2e barrierefreiheit  # eine Datei
```

Playwright startet selbst die Server ab Port 3100 (`E2E_PORT`), alle gleichzeitig (`e2e/server-gleichzeitig.ts`); vorher leert `e2e/vorbereiten.ts` die Datenbanken aller und spielt die Migrationen ein, mehrere gleichzeitig; lokal ist das der Entwicklungsserver, in der CI der gebaute (`E2E_SERVER_COMMAND`). Die Datenbanken der eigenen Durchläufe legt `e2e/reset-db.ts` neben der genannten an; dafür braucht der Benutzer `CREATEDB`. Chromium kommt einmalig mit `bun --bun playwright install chromium` in `apps/web`, oder ein vorhandenes über `PLAYWRIGHT_CHROMIUM_EXECUTABLE`.

Für den vollständigen Browserlauf mit getrennten App-Rollen braucht die eigene Testinstanz `max_connections=400`; die CI setzt dies bei der Initialisierung. Jeder Durchlauf startet einen eigenen Server mit bis zu elf Verbindungen (Pool und Sperre), dazu kommen zusätzliche Server für Beenden, verzögerte Anfragen und viele Firmen. Diese Einstellung betrifft nur die Testdatenbank.

Die Tests sind auf Projekte in `apps/web/playwright.config.ts` verteilt; was eine Datei prüft, steht in ihrem Kopf:

- **`ablauf`** (`app.spec.ts`) spielt den Betrieb in einer leeren Datenbank Schritt für Schritt über die Oberfläche durch, mit eigenem Server.
- **`grundbestand`** legt dieselben Daten über die Server-Module an, in Sekunden statt Minuten (`e2e/grundbestand/`), und speichert die Sitzung. Ändert `app.spec.ts` oder ein Abschnitt `ablauf-*.spec.ts`, was `mit-daten` vorfindet, zieht `e2e/grundbestand/` mit.
- **`mit-daten`** liest mit diesen Daten und dieser Sitzung, in drei Projekten `mit-daten`, `mit-daten-2` und `mit-daten-3`, auf die `e2e/zuschnitt.ts` die Dateien aus `MIT_DATEN_DATEIEN` nach Dauer verteilt; fest in `mit-daten` bleiben `barrierefreiheit.spec.ts` ([Barrierefreiheit und Tastatur](barrierefreiheit.md#wie-das-geprüft-wird)), `csp.spec.ts` und `zz-doku-screenshots.spec.ts`. Darunter auch `seiten.spec.ts` (jede Seite am Desktop und am Handy). Playwright startet `grundbestand` mit, auch wenn nur eine dieser Dateien laufen soll.
- **Eigene Durchläufe** mit eigenem Server und eigener Datenbank für Themen, die eigene Daten brauchen, etwa eine GmbH oder eine festgeschriebene Erklärung. Ein langer Strang von Tests, die nacheinander laufen, weil sie dieselbe Einstellung ändern, wird nach Thema in mehrere Durchläufe geteilt, wie `gestaltung-*.spec.ts`. Ports und Datenbanken stehen in `e2e/durchlaeufe.ts`.
- **Abschnitte** eines langen Durchlaufs laufen parallel, jeder mit eigenem Server und eigener Datenbank; innerhalb eines Abschnitts bleibt die Reihenfolge seriell. So sind `belege-steuern`, `rechnungen`, `gmbh` und `ablauf` (`app.spec.ts`) in `belege-steuern-*.spec.ts`, `rechnungen-*.spec.ts`, `gmbh-*.spec.ts` und `ablauf-*.spec.ts` geteilt.
  - Der Durchlauf richtet sich ein und sichert den Stand danach mit `abzugSichern("<durchlauf>", page.context())`; jeder Abschnitt spielt ihn im `beforeAll` mit `abzugEinspielen("<durchlauf>", "<abschnitt>")` in seine Datenbank ein und meldet sich mit der zurückgegebenen Sitzung an (`durchlaufSeite(browser, sitzung)`).
  - Ein Abschnitt steht in `DURCHLAEUFE` und mit seinem Durchlauf in `ABZUG_AUS`; ein Teil der CI mit dem Abschnitt führt den Durchlauf mit aus.
  - Ein Durchlauf kann einen zweiten Stand sichern, `abzugSichern("<durchlauf>", page.context(), "<stand>")`, den Abschnitte mit `abzugEinspielen("<durchlauf>", "<abschnitt>", "<stand>")` übernehmen, etwa `gmbh` für `gmbh-geschaeftsbrief` und `gmbh-abschluss`. Die Tests vor dem zweiten Stand verlängern den Durchlauf. Das lohnt sich, solange er nicht länger braucht als der längste Durchlauf ohne Abschnitte in seinem Teil der CI: Alle Abschnitte beginnen erst, wenn diese fertig sind (`e2e/zuschnitt.ts`).
- **`ohne-daten`** für Tests, die keine Daten brauchen.

Ein neuer Test gehört in den Durchlauf seines Themas; zu `mit-daten` nur, wenn er dessen Daten braucht, neue Daten dafür in `e2e/grundbestand/`. Er wartet auf Ereignisse, nie eine feste Zeit (`waitForTimeout`) und nie auf `networkidle` (500 ms Pause nach jeder letzten Anfrage): auf die Hydrierung (`gehe`, `warteAufHydrierung`), nach einer Navigation im Browser auf die geladene Seite (`warteAufSeite`), nach Speichern oder Buchen auf die Server-Functions (`mitServerAufrufen`), nach dem Aufklappen eines `EinklappAbschnitt`, bis sein Inhalt ganz aufgeglitten ist (`aufgeklappt`), auf Antworten, mit Assertionen wie `toBeVisible`, `expect.poll` oder `page.clock`; soll etwas nicht passieren, erst das auslösende Ereignis abwarten, dann prüfen (`e2e/warten.ts`).

Startet ein Test selbst einen Server (wie `beenden.spec.ts`), nimmt er `starteEigenenServer` und `warteAufServer` aus `e2e/eigener-server.ts`: Endet der Server vorzeitig, scheitert das Warten sofort mit Exit-Code und Ausgabe.

Den Service Worker der App blockieren `playwright.config.ts` und `playwright.sso-only.config.ts`, weil `page.route` Anfragen nicht sieht, die er abfängt; eine Spec, die ihn selbst prüft, erlaubt ihn mit `test.use({ serviceWorkers: "allow" })` wie `bb-import.spec.ts`.

In der CI laufen die Kernprojekte im Job `e2e-teil` in so vielen Teilen, wie seine Matrix Zahlen hat, alle gleichzeitig; jeder baut die App selbst, die drei mit `mit-daten` legen vorher den Grundbestand an. `e2e/zuschnitt.ts` verteilt die Projekte nach den [gemessenen Laufzeiten](#laufzeiten-der-tests) so, dass die Teile ähnlich lange brauchen. Dabei rechnet es mit, dass Playwright die Projekte mit Abhängigkeit (Abschnitte, `mit-daten`) erst startet, wenn alle ohne fertig sind, und dass jeder Server beim Start Zeit kostet.

Ein Teil mit Abschnitten von `rechnungen` oder `belege-steuern` hat nur die einer Familie samt ihrem Durchlauf; neben anderen Servern brauchten die langen Abschnitte bis zum Vierfachen. Die wenigen Abschnitte von `gmbh` und `ablauf` laufen bei den übrigen Durchläufen, ihr Durchlauf nur im Teil mit ihnen. `playwright.config.ts` ordnet die Projekte nach Dauer, damit das längste zuerst beginnt.

`E2E_TEIL=<k>/<n> bun run e2e` startet nur die Projekte und Server des k-ten von n Teilen, `E2E_TEIL=<name>` einen Teil aus `NACHTLAUF_TEILE` (`barrierefreiheit-voll`, `handy-webkit`); ohne die Variable läuft alles. `--project` (etwa `bun run e2e --project=rechnungen-kontakte`) startet nur die Server der genannten Projekte und ihrer Abhängigkeiten; eine Datei allein (`bun run e2e barrierefreiheit`) startet alle.

`e2e-sso` und `e2e-webkit` (`handy-webkit`, ebenfalls mit dem Grundbestand) laufen im Pull Request nur bei passenden Änderungen (`changes` in `ci.yml`); `e2e-sso` läuft außerdem bei jedem Push auf `main` und im Release. Die vollständige Seitenmatrix von `barrierefreiheit.spec.ts` (`E2E_VOLL=1`), `handy-webkit` und `search-messung.test.ts` prüft der Workflow `ci-voll.yml` jede Nacht auf `main` und vor jedem Release (`release.yml`).

- **Neue Dateien, Durchläufe und Teile:** Eine neue Datei für `mit-daten` kommt in `MIT_DATEN_DATEIEN`, ein neuer Durchlauf in `DURCHLAEUFE`; verteilt werden sie von selbst. Liegt die Schätzung eines Teils mehr als 5 % über 5 Minuten oder, wenn die länger ist, über der längsten Einheit allein, schlägt `e2e-teile.test.ts` fehl: dann eine Zahl mehr in die Matrix von `e2e-teil` in `ci.yml` oder das längste Projekt teilen.
- **Ziel:** jeder E2E-Job unter 5 Minuten; ab 4:30 warnt der Lauf. Ein Teil ist nie kürzer als sein längstes Projekt (ein Abschnitt samt seinem Durchlauf), denn ein Durchlauf oder Abschnitt läuft seriell auf einem Worker. Jedes Projekt hat deshalb eine Grenze: 4 Minuten, für heute schon längere Projekte der Wert in `DAUER_AUSNAHMEN` (`e2e/dauern.ts`). Darüber wird der Job rot; Dauern und Grenzen stehen in der Zusammenfassung des Jobs. Abhilfe: eine serielle Spec in Abschnitte teilen, die vom Abzug beginnen (wie `belege-steuern`, `ABZUG_AUS`). Eine Ausnahme wird nur kleiner, eine neue ist keine Abhilfe.
- **Bericht und Traces** hängen als Artefakt `e2e-bericht-teil-<teil>` (`ci.yml`) bzw. `e2e-bericht-barrierefreiheit-voll` und `e2e-bericht-handy-webkit` (`ci-voll.yml`) am Lauf.

### Laufzeiten der Tests

Die CI verteilt Vitest-Dateien und E2E-Projekte nach ihrer Dauer in grünen Läufen: `scripts/ci/vitest-laufzeiten.json` und `apps/web/e2e/laufzeiten.json`.

- `bun scripts/ci/laufzeiten.ts` liest sie mit `gh` aus den Logs der letzten drei grünen Läufe auf `main` neu, `bun scripts/ci/laufzeiten.ts <run-id> …` aus bestimmten. Je Test zählt der langsamste Lauf, weil die Dauer je nach Runner schwankt.
- Neu messen lohnt, wenn Teile auseinanderlaufen (die Zusammenfassung des Jobs zeigt die Dauer jedes Teils) oder viele Tests dazugekommen sind; eine Datei oder ein Projekt ohne Messung bekommt bis dahin eine Schätzung.
- Vitest-Teil 1 bekommt weniger Dateien, weil er vorher noch die PDF-Funktionen ohne Poppler prüft.

Die E2E-Jobs der CI mit Chromium laufen im Image `ghcr.io/speicherstadt/haben-ci` (`.github/ci-image/Containerfile`: Ubuntu mit Chromium samt Systembibliotheken, Bun und `psql`); die mit WebKit laufen ohne Container. Der Tag besteht aus der Playwright-Version und einem Hash über Containerfile und Bun-Version (`.github/ci-image/tag.sh`). Der Workflow `ci-image.yml` baut es nach einer Änderung daran auf `main` oder von Hand; bis dahin, also auch im Pull Request, der Playwright oder Bun hebt, laufen die Jobs ohne Container und holen Browser und Pakete selbst.

### Bilder für README und Doku

Die Bilder in README und Doku (`docs/screenshot-*.png`) nimmt `e2e/zz-doku-screenshots.spec.ts` mit dem Grundbestand auf; `bun run docs:screenshots` startet nur diese Datei und den Grundbestand, nicht die ganze Suite. Ohne `DOKU_SCREENSHOTS=1` überspringt sich die Spec, die CI wird also nicht langsamer.

Jedes Bild entsteht in Wald hell und dunkel (`screenshot-<name>-dunkel.png`), die Stationen der Startseite zusätzlich in Handybreite (`screenshot-<name>-mobil.png`, die Übersicht als `screenshot-mobil.png`), ohne Rahmen im Bild: Kante und Schatten setzt die Doku per CSS, und Webseiten mit eigenem CSS (speicherstadt.org, teufel-it.de) nehmen die Bilder, wie sie sind. Die README wählt per `<picture>` und `prefers-color-scheme`, die Doku per `#only-light` und `#only-dark`. Die Hinweise zur Einrichtung von ERiC und Hersteller-ID blendet die Spec aus, damit die Bilder Haben eingerichtet zeigen.

```sh
E2E_DATABASE_URL=postgres://haben@localhost:5432/haben_e2e bun run docs:screenshots
```

Der Workflow **Update screenshots** läuft nach jedem erfolgreichen Release von selbst, wenn sich seit den letzten Bildern etwas in `apps/web`, `packages` oder den Skripten für Vorschaubild und Hero geändert hat: Er nimmt die Bilder im Playwright-Image auf und committet, was sich geändert hat. Zwischendurch, etwa auf einem Branch, startet man ihn von Hand (Actions › Run workflow); dann macht er immer Bilder.

## Migrationen

Das Schema steht in `apps/web/src/server/db/schema.ts`, die Migrationen in `apps/web/drizzle/`.

1. Schema anpassen.
2. `bun run db:generate` erzeugt die SQL-Migration und den Snapshot in `drizzle/meta/`. Snapshots nie von Hand schreiben.
3. `bun run db:migrate` wendet sie lokal an. Im Container passiert das beim Start automatisch.

Trigger und Funktionen (Festschreibung, Versionierung, Audit-Log) kann drizzle-kit nicht aus dem Schema ableiten. Sie stehen in eigenen SQL-Migrationen, z. B. `0001_festschreibung.sql`, `0003_rechnungen_trigger.sql` oder `0010_lexoffice_trigger.sql`. Eine leere Migration dafür legst du so an und schreibst das SQL von Hand hinein:

```sh
cd apps/web && bun --bun drizzle-kit generate --custom --name=mein_trigger
```

Jede Triggerfunktion bekommt `SET search_path = public, pg_temp`. Schreibt sie in eine [nur von Triggern beschriebene Tabelle](architektur.md#unveränderbarkeit-und-manipulationserkennung), braucht sie auch `SECURITY DEFINER`. [`CREATE OR REPLACE FUNCTION`](https://www.postgresql.org/docs/18/sql-createfunction.html) verwirft beides; eine Migration, die eine solche Funktion neu anlegt, schreibt es wieder dazu. `apps/web/src/server/db/roles-audit-trigger.test.ts` prüft beides an allen Triggerfunktionen. Ausführen darf eine neue Funktion zunächst [jede Rolle (`PUBLIC`)](https://www.postgresql.org/docs/18/ddl-priv.html#DDL-PRIV-DEFAULT); eine Triggerfunktion mit `SECURITY DEFINER` bekommt deshalb `REVOKE EXECUTE … FROM PUBLIC` dazu (wie in `0475_triggerfunktionen_ohne_public.sql`), sonst meldet die Prüfung der Sperren sie.

Ändert eine Migration Trigger, `haben_*`-Funktionen, Erweiterungen oder den Standardwert einer Spalte in einer Tabelle, die in ein Siegel eingeht (auch mit einer neuen Spalte), oder in `audit_log`, `audit_chain`, `seals` oder den Tabellen der Siegel, muss auch der ausgelieferte Sollbestand zur [Manipulationserkennung](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel) aktualisiert werden:

- `TEST_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_test bun apps/web/src/server/db/write-trigger-inventory.ts` erzeugt ihn ausschließlich aus einer dafür neu angelegten und frisch migrierten Testdatenbank. `apps/web/src/server/db/trigger-inventory.test.ts` schlägt fehl, solange `trigger-inventory.json` daneben abweicht.
- Zeilensicherheit, Policies und Regeln in `public` meldet die Prüfung immer; eine Migration legt keine an.
- Eine Funktion, die eine Migration anlegt, heißt `haben_…` oder gehört zu einem Trigger, sonst meldet die Prüfung sie als zusätzliche Funktion; den Namen einer eingebauten Funktion trägt sie nie.
- Beim Wechsel der PostgreSQL-Hauptversion den Sollbestand neu erzeugen: Die von [`pg_get_functiondef` und `pg_get_expr`](https://www.postgresql.org/docs/18/functions-info.html#FUNCTIONS-INFO-CATALOG-TABLE) rekonstruierte SQL-Darstellung kann sich ändern, und der Sollbestand enthält die eingebauten Funktionen dieser Version, die nicht fest eingebaut sind, und die Objekte der Erweiterungen.

**Migrationswarteschlange.** Unter GitHub Actions → Migrationswarteschlange siehst du in der Zusammenfassung des täglichen Laufs, welche offenen PRs dieselbe Nummer beanspruchen oder auf einen anderen PR warten. Du kannst den Workflow auf `main` auch von Hand starten. Er liest nur den aktuellen Stand. Die Reihenfolge ist ein Vorschlag. Der Maintainer gibt weiterhin Bescheid, wann du dran bist.

Die Vorschau vergleicht bei PRs mit SQL-Migration den eigenen Anteil mit `main`. Lassen sich Basis oder Sollbestand nicht ermitteln, erhält der PR einen Prüfhinweis und keinen Platz. Sie nennt Konfliktdateien und gemeinsam geänderte Objekte im Sollbestand, auch wenn Git sie zusammenführen könnte. Für PRs ohne weitere Dateikonflikte prüft sie auch das Zusammenspiel zu zweit. „Nur Metadaten/Inventar“ bedeutet, dass Git nur dort Konflikte sieht und keine gemeinsamen Änderungen am selben Inventarobjekt auffallen. Das sagt nichts über die Wirkung des SQL aus.

Dazu lädt Git die Commits ohne Checkout in ein temporäres Verzeichnis (`git merge-tree` mit `--merge-base`). Enthält ein PR einen Vorgänger, zählt dessen unveränderte SQL-Datei am selben Pfad nur beim Vorgänger. Bei gleichem Inhalt allein prüfe den Hinweis von Hand. Ändert sich der Stand während der Analyse, wiederholt die Vorschau den Vergleich einmal.

Ohne Vorgabe sortiert die Vorschau nach PR-Nummer. Nur PRs mit neuen SQL-Migrationen für `main` erhalten einen Platz. Entwürfe, abhängige und pausierte PRs bleiben ohne Platz sichtbar. Ein Mergekonflikt ändert die Reihenfolge nicht. Ändert sich der Stand beim Einlesen, starte den Lauf erneut. Ist eine Dateiliste unvollständig, prüfe den PR auf GitHub.

Mit `folge` legst du fest, welche PRs einen Platz bekommen und in welcher Reihenfolge. Mit `pause` setzt du einzelne aus. Trenne die Nummern durch Kommas. Lässt du ein Feld leer, gilt die jeweilige Repository-Variable `MIGRATIONSFOLGE` oder `MIGRATIONSPAUSE`, sofern gesetzt. Im folgenden lokalen Beispiel pausiert PR 3210.

```sh
MIGRATIONSFOLGE=3163,3210,3212 MIGRATIONSPAUSE=3210 bun scripts/prs/migrationen.ts
```

**Vor der Freigabe** kommen Pull Requests mit Migration einzeln dran. Gleiche deinen PR-Branch mit `main` ab, sobald du dran bist. Bei aufeinander aufbauenden PRs warte zuerst den Merge des Vorgängers ab und prüfe die Basis. Alle Migrationen seit dem gemeinsamen Vorfahren müssen deine eigenen sein. Bestehende Migrationen bleiben unverändert, weil sie auf laufenden Installationen schon angewendet sind.

Ändern sich bis zum Merge auf `main` die Migrationen, das Schema oder der Sollbestand, wiederhole den Abgleich. Andere Änderungen auf `main` erfordern keinen erneuten Abgleich. Ein neuer Push auf den PR-Branch erfordert eine neue Freigabe.

Starte im sauberen Arbeitsverzeichnis mit installierten Paketen, Git mit `merge-tree --write-tree` und einer Testdatenbank auf PostgreSQL 19. Verwende den Befehl nur für vertrauten Code. Er führt Schema und Migrationen aus beiden Branches aus.

**Ältere PR-Branches** können über `origin/main` in einem Fork neue Migrationen übersehen oder die Option `--pruefliste` ignorieren. Ruft `scripts/migrationen/abgleichen.ts` noch `origin/main` ab, fehlt es oder kennt es die benötigte Option nicht, nutze einen aktuellen Checkout von `Speicherstadt/haben` auf `main` mit installierten Paketen. Bleibe im Stammverzeichnis deines PR-Branches und ersetze `bun run db:reconcile` durch `bun ../haben-main/scripts/migrationen/abgleichen.ts`. Fehlt `db:pruefliste`, verwende entsprechend `bun ../haben-main/scripts/migrationen/pruefliste.ts`.

```sh
TEST_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_test bun run db:reconcile
```

Der Abgleich holt `main` direkt von `Speicherstadt/haben` und zeigt den Commit an. Das gilt auch, wenn `origin` auf deinen Fork zeigt oder fehlt. Enthält dein Branch diesen Stand bereits, endet der Abgleich ohne Änderungen.

Sonst probiert das Skript den Merge in einem temporären Verzeichnis. Drizzle erzeugt höchstens einen Schema-Schritt und beliebig viele eigene SQL-Schritte in der bisherigen Reihenfolge neu. Ohne ausdrückliche Anmeldung zur Prüfliste muss das SQL bytegenau gleich bleiben. Eine frische Datenbank liefert den Sollbestand. Schlägt der Abruf fehl oder ändert sich `main` während der Probe, beginnt kein Merge.

**Prüfliste ergänzen.** Bei einer [nur anhängbaren Tabelle ohne Siegel](#konventionen) gibt `bun run db:pruefliste allocation_files` die vollständige Funktion `haben_audited_append_only_tables()` auf Basis von `HEAD` aus. Ersetze den Beispielnamen durch die neue Tabelle, mehrere durch Kommas getrennt ohne Leerzeichen. Übernimm die Ausgabe als eigenen Schritt nach den Triggern in die neue Custom-Migration. Erzeuge anschließend den Sollbestand.

Fügt ein anderer PR vor dir Tabellen hinzu, gib beim lokalen Abgleich deine eigenen Namen nochmals an, etwa `bun run db:reconcile --pruefliste=allocation_files`. Voraussetzung ist eine konstante Liste wie in `0482_bilanzbeginn_schutz.sql`.

Nur diese Funktion wird aus der Liste auf `main` und den angemeldeten Namen sortiert neu erzeugt. PostgreSQL prüft die Definitionen, der Abgleich vergleicht den Sollbestand und die tatsächlichen Trigger. Bei Löschungen, Duplikaten, unangemeldeten Ergänzungen oder anderen Funktionskonflikten bricht er ab. Der Workflow der Warteschlange führt den Generator nie aus.

- Bei abweichendem SQL, mehreren Schema-Schritten, Änderungen derselben Triggerfunktion oder Konflikten im Quellcode führst du die Änderungen von Hand zusammen. Das gilt auch für Schema-Migrationen mit ergänztem SQL, etwa bei [versiegelten Tabellen](#versiegelte-tabellen-ändern). Erzeuge Journal und Snapshots immer mit Drizzle.
- Gelingt die Probe, steht der Merge ohne Commit bereit. Bei neuer Nummer nennt `db:reconcile` die `.ts`- und `.md`-Dateien mit dem vollständigen alten Migrationsnamen. Prüfe reine Nummernverweise selbst. Kontrolliere die Änderungen mit `git diff --cached MERGE_HEAD`, passe Verweise an und führe die betroffenen Tests aus. Mit `git merge --abort` verwirfst du den vorbereiteten Merge.

Die **Migrationsprüfung der CI** kannst du lokal auf dem zusammengeführten Stand gegen den aktuellen Zielbranch wiederholen. Verwende wie beim Abgleich nur vertrauten Code und eine separate Testinstanz mit dem Recht `CREATEDB`. Der Befehl liest auch neue Dateien im Arbeitsverzeichnis. Er verändert den Checkout nicht.

```sh
git fetch --no-tags https://github.com/Speicherstadt/haben.git refs/heads/main &&
  TEST_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_test bun run db:check-migrations FETCH_HEAD
```

Der Check vergleicht Journal, SQL und Snapshots mit dem Zielbranch und lässt Drizzle das Schema gegen den letzten Snapshot prüfen. Anschließend vergleicht er eine Neuinstallation mit dem Update eines Bestands vom Zielbranch in zwei frischen Datenbanken. Auf beiden Wegen müssen alle Tabellen und Spalten des letzten Snapshots vorhanden sein. Prüfe bei Abweichungen die gemeldete Migration, die Siegel, die Audit-Kette und den Sollbestand. Neue Siegelformate müssen dieselben Definitionen wie bei der Neuinstallation protokollieren. Für andere beabsichtigte Ergänzungen der Audit-Kette gehört ein eigener Nachweis in die Migrationsprüfung.

Rechnet eine Datenmigration mit Logik, die nur in TypeScript steht (etwa aus `@haben/core`), schreibst du sie nicht in SQL nach, sondern als Schritt in `apps/web/src/server/db/migrate.ts`:

- nach den SQL-Migrationen, unter derselben Sperre;
- in einer Transaktion mit dem Akteur `system:migration`;
- so, dass ein weiterer Start nichts mehr findet.

Weil dieser Schritt erst nach allen SQL-Migrationen läuft, darf keine spätere SQL-Migration die Spalten entfernen oder umdeuten, die er liest, solange eine Installation ihn noch vor sich haben kann. Braucht ein Versionssprung eine Zwischenversion, prüft die SQL-Migration die betroffenen Daten vor der Änderung und nennt im Fehlerfall den Updateweg.

Im Betrieb laufen Migrationen nie neben der App: Der Container migriert, bevor er den Server startet (`deploy/entrypoint.sh`, in der Entwicklung `deploy/dev/start.sh`), und jeder Weg in `deploy/` beendet beim Update den alten Container vor dem neuen, Helm mit `strategy: Recreate`; ein neuer Weg muss das ebenso halten. Zwei gleichzeitig startende Container migrieren über eine Sperre in `migrate.ts` nacheinander. Eine Migration darf deshalb Tabellen sperren (`LOCK TABLE`), ohne die Reihenfolge auf die App abzustimmen, deren Schreibzugriffe selbst verschieden sperren (die Kette im Audit-Log mal vor, mal nach der Tabelle, die sie schreiben). Ein Update, das den neuen startet, solange der alte noch läuft (Rolling Update), ist nicht vorgesehen, schon weil die Migrationen nur vorwärts gehen ([Kubernetes](kubernetes.md)). Lokal kann `bun run db:migrate` neben dem Dev-Server an einer solchen Sperre abbrechen; dann den Server kurz anhalten.

### Versiegelte Tabellen ändern

Ein Siegel geht über ein Dokument, das eine Dokumentfunktion je Art und Format (`haben_doc_<art>_<format>`, mit `BEGIN ATOMIC`) aus den Tabellen baut ([Unveränderbarkeit](architektur.md#unveränderbarkeit-und-manipulationserkennung)). Eine Migration an einer versiegelten Tabelle oder ihren Kindtabellen steht zwischen `SELECT haben_migration_begin();` und `SELECT haben_migration_check();`. Die Prüfung danach bricht ab, wenn es einen Befund gibt, den es vorher nicht gab, oder einer fehlt. Beseitigt die Migration einen Befund mit Absicht, sagt sie es mit `haben_migration_check(befunde_beseitigen => true)`.

`haben_seal_format` legt ein neues Format an und bricht ab, wenn seine Dokumentfunktion eine Spalte oder Kindtabelle nicht mehr liest, die das vorige Format las. Eine gewollte Ausnahme nennt die Migration mit `weglassen => '{tabelle.spalte}'` oder `'{tabelle}'`. Das neue Format steht im Audit-Log: Die Migration setzt vorher selbst `SELECT set_config('haben.actor', 'system:migration', true);`, weil eine frühere ihn zurückgesetzt haben kann; sonst gilt eine neue Instanz als Bestand mit Daten.

| Änderung | Was die Migration dazu tut |
| --- | --- |
| Tabelle oder Spalte umbenennen | Die Dokumentfunktionen folgen dem Umbenennen. Die Feldnamen im Dokument bleiben gleich. Ausdrücke mit alten Namen anpassen, etwa in PL/pgSQL-Triggern oder Aufrufen von `haben_seal_builder_sql` |
| Neue Spalte | ein neues Format mit der Spalte, sonst schlägt `siegel-dokumente.test.ts` fehl; kein Standardwert, der an festgeschriebenen Zeilen etwas einträgt |
| Neue Kindtabelle | ein neues Format mit ihr unter `teile` in der Beschreibung der Art; `siegel-dokumente.test.ts` merkt nicht, wenn es fehlt. Die `teile` des vorigen Formats bleiben |
| Standardwert ändern oder entfernen | nur die Klammer und ein neuer Sollbestand; die Prüfung vergleicht mit dem Wert beim Anlegen des Formats |
| Typ ändern, Spalte verlegen | Postgres lehnt das ab, solange eine Dokumentfunktion die Spalte liest. Die Migration löscht die Funktionen, ändert das Schema und legt sie unter demselben Namen neu an, sodass sie für die alten Zeilen dasselbe Dokument liefern; ein neues Format für neue Siegel |
| Neue Art | `haben_seal_rows` um die Art ergänzen, Dokumentfunktion und Format 1 anlegen, Trigger `EXECUTE FUNCTION haben_seal('<art>')` |

```sql
SELECT haben_migration_begin();
ALTER TABLE pauschalen ADD COLUMN vermerk text;
-- Neues Format aus der Beschreibung der Art wie in 0480 (tabelle, teile, spalten, ohne, zusatz), mit allen teile des vorigen;
-- die Funktion lässt sich auch von Hand schreiben
DO $$ BEGIN EXECUTE haben_seal_builder_sql('haben_doc_pauschalen_2', '{"tabelle": "pauschalen"}'); END $$;
SELECT haben_seal_format('pauschalen', 'haben_doc_pauschalen_2', haben_seal_paths('pauschalen', '{}'));
SELECT haben_migration_check();
```

Der Abgleich braucht jede Spalte, deren Werte in Dokumenten stehen ([bausteine#48](https://github.com/Speicherstadt/bausteine/issues/48)). Solange es Siegel eines Formats gibt, bleiben das Format und seine Dokumentfunktion erhalten.

## Jahreswerte

Haben verwendet für die Lohnsteuer den Programmablaufplan (PAP) des BMF in `packages/core/src/lohnsteuer/` und für gewerbliche Minijobs die Sätze und Grenzen des jeweiligen Kalenderjahres in `packages/core/src/sozialversicherung/`. Fehlen sie für ein Jahr, rechnet Haben nicht, auch nicht mit denen des Vorjahres (`packages/core/src/jahressperre.ts`).

Fehlen die Werte des laufenden Jahres, schlagen die Jahreswechsel-Tests in der CI fehl, also frühestens am 1. Januar. Die des nächsten Jahres meldet ab Dezember der Workflow unten als Issue, ohne Pull Requests zu blockieren.

Ebenso hängen die Verpflegungspauschalen im Ausland am jährlichen BMF-Schreiben (`packages/core/src/auslandspauschalen.ts`; fehlt ein Jahr, bietet Haben dort nur das Inland an), die E-Bilanz an der jährlichen Taxonomie, ELSTER an der ERiC-Version, die Kontenzuordnung an SKR03 und SKR04 von DATEV, das Finanzamt zur Steuernummer an der Finanzamtsliste von ELSTER (`packages/core/src/finanzaemter.json`) und die Vorgaben des Steuersatzes am Eingangsbeleg an der Tabelle `TAX_RATE_TABLE` mit Gültigkeit (`packages/core/src/tax-rate.ts`).

Was davon neu erscheint, beobachtet der Workflow **Jahreswerte prüfen** (`.github/workflows/jahreswerte.yml`, montags, am 1. Dezember und auf Knopfdruck). Je Befund öffnet er ein Issue mit dem Label `jahreswerte` und einer Kennung im Titel, etwa `[jahreswerte:pap-2027]`; ein zweites zur selben Kennung gibt es nicht, ein geänderter Befund kommt als Kommentar. Eine Quelle, die nicht antwortet oder sich nicht lesen lässt, ist nur eine Warnung; eine Norm, die nicht antwortet, merkt sich der Lauf im Artefakt `jahreswerte-stand` für den nächsten. Die Schritte zum Nachziehen stehen im Skill [`jahreswerte`](https://github.com/Speicherstadt/haben/blob/main/.agents/skills/jahreswerte/SKILL.md).

| Kennung | Befund |
| --- | --- |
| `pap-<Jahr>`, `pap-<Jahr>-geaendert` | Der [BMF-Steuerrechner](https://www.bmf-steuerrechner.de/) hat einen PAP für ein Jahr ohne PAP in Haben oder eine geänderte Fassung (anderer SHA-256) |
| `sv-<Jahr>` | Die Sozialversicherungsrechengrößen-Verordnung ist erschienen und die Werte für Minijobs fehlen noch |
| `pap-<Jahr>-fehlt`, `sv-<Jahr>-fehlt` | Im Dezember fehlen in Haben PAP oder Minijob-Werte des nächsten Jahres, ob schon veröffentlicht oder nicht |
| `ausland-<Jahr>-fehlt` | Im Dezember fehlen in Haben die Auslandspauschalen des nächsten Jahres, ob schon veröffentlicht oder nicht |
| `eric`, `eric-<Version>-entfernt` | Auf download.elster.de gibt es eine neuere Version als `DEFAULT_ERIC_VERSION`, die keine BETA ist, oder die eingestellte ist weg; mit ihr kommen auch neue Taxonomien der E-Bilanz |
| `datev-skr03`, `datev-skr04` | Der Stand im DATEV-Shop ist ein anderer als `HABEN_KONTENRAHMEN_STAND` in `scripts/jahreswerte/datev.ts` |
| `finanzaemter` | Die Finanzamtsliste auf download.elster.de hat neue, entfallene oder umbenannte Finanzämter gegenüber `packages/core/src/finanzaemter.json`; ein neuer Stand ohne solche Änderung zählt nicht |
| `norm-<id>` | Der Text einer Norm aus `scripts/jahreswerte/normen.json` hat einen anderen SHA-256, oder die Seite ist weg (Gesetzeswächter) |
| `normen-unerreichbar` | Normen aus `normen.json` waren in diesem und im vorigen Lauf nicht abrufbar |

Nicht geprüft werden die Seiten von esteuer.de (unvollständige Zertifikatskette) und des BMF (antworten oft mit 503) und der Basiszinssatz, der in den Einstellungen jeder Installation steht.

gesetze-im-internet.de verwirft seit November 2026 die Verbindungen von GitHub-Runnern meist schon beim Aufbau, vermutlich je nach Adresse des Runners ([#2329](https://github.com/Speicherstadt/haben/issues/2329)). Der Workflow liest die Normen und `sv-<Jahr>` deshalb aus einem Spiegel ([#2338](https://github.com/Speicherstadt/haben/issues/2338)):

- **Abruf:** Ein Job im Kubernetes-Cluster von Thomas Baumeister ruft die Seiten täglich ab und committet sie in [Speicherstadt/haben-normen](https://github.com/Speicherstadt/haben-normen); dessen Historie zeigt auch, was sich an einer Seite geändert hat. Fällt der Cluster weg, ruft jemand [`spiegel.py`](https://github.com/Speicherstadt/haben-normen/blob/main/spiegel.py) täglich auf einem anderen Rechner in Deutschland auf, mit eigenem Token, der nur auf haben-normen schreiben darf (`GITHUB_TOKEN`, `SPIEGEL_REPO`).
- **Adressen:** Die Adressen nimmt der Job aus `normen.json` auf `main`; eine neue oder geänderte Norm steht erst nach dem Merge und dem nächsten Abruf im Spiegel, bis dahin warnt der Workflow `nicht im Spiegel`.
- **Nicht erreichbar:** Fehlt der Spiegel, ist er älter als drei Tage, fehlt eine Seite darin oder antwortete sie beim Abruf nicht, zählt sie als nicht erreichbar: Bei den Normen kommt nach zwei Läufen `normen-unerreichbar`, bei `sv-<Jahr>` bleibt es eine Warnung, im Dezember meldet `sv-<Jahr>-fehlt` fehlende Werte trotzdem. Solange das Issue offen ist, prüft die Normen, wer es bearbeitet, auf dem eigenen Rechner; lokal liest das Skript ohne `--spiegel` direkt von der Seite.

Wie das Skript sucht, steht in `scripts/jahreswerte/`; lokal ohne Issues: `bun scripts/jahreswerte/pruefen.ts --trocken`.

## Konventionen

### Geld, Sätze und Mengen

- **Geld in ganzen Cent** (`Cents`), nie als Gleitkommazahl. Parser rechnen Dezimaltext direkt in Cent um. Eingegebene Beträge liest `parseEuro`, in Formularen, Schnellsuche und CSV-Import; einen ungültigen meldet `amountError`. Kontoauszüge und Exporte anderer Programme lesen die Parser in `packages/import` nach deren Format.
- **Steuersätze in Basispunkten** (`BasisPoints`): 1900 = 19 %, 700 = 7 %.
- **Mengen in Tausendsteln** (`Millis`): 152 Stunden = 152000, 0,5 Tage = 500.
- **Privatanteil mit bis zu zwei Nachkommastellen, Hebesatz und Kirchensteuersatz der Ausschüttung in ganzen Prozent** (`Prozent`): 20 = 20 %, 81.63 = 81,63 %. Bei Basispunkten ist 100 = 1 %. Den Privatanteil am Beleg liest `privatSatz` (0,01 bis 99,99 %, Komma oder Punkt), angezeigt wird er mit `prozentText`.
- **Einheit im Typ:** `Cents`, `BasisPoints`, `Millis` und `Prozent` tragen ihre Einheit (`packages/core/src/einheit.ts`, #1132), verschiedene Einheiten passen nicht zueinander. Eine schlichte Zahl passt weiter, auch ohne `as`. `as Cents` deutet dagegen auch eine andere Einheit um; `bun run lint` meldet es für alle vier.
    - Spalten für Beträge, Sätze und Mengen tragen sie in `apps/web/src/server/db/schema.ts` mit `.$type<Cents>()`, `.$type<BasisPoints>()`, `.$type<Millis>()` oder `.$type<Prozent>()`, Felder in JSON-Spalten mit denselben Typen; eine Migration entsteht dadurch nicht. Cent-Spalten sind `bigint` mit `mode: "number"`, also bis 2⁵³ Cent statt 21,4 Mio. € je Wert (#2587); `bun run lint` meldet eine Cent-Spalte, die nicht mit `bigint` und `mode: "number"` beginnt.
    - Zod-Schemas bekommen sie über `inCents`, `inBasisPoints`, `inMillis` und `inProzent` (`packages/core/src/einheit-schema.ts`): `inCents(z.number().int().min(0)).nullable()`; Prüfung, Meldungen und JSON-Schema bleiben gleich.
    - SQL über Cent liefert `bigint`, und der Treiber gibt das als Text zurück: `sum(…)::bigint` mit `.mapWith(Number)` im `select` oder `Number(…)` am Ergebnis von `execute`. Kein `::int` auf Cent, das endet bei 21,4 Mio. € (#2587). In den Tests liest `testClient` (`apps/web/src/server/test-db-client.ts`) `bigint` dagegen als Zahl, damit Zusicherungen Beträge vergleichen; die Verbindung der App liefert bei rohem SQL weiter Text, deshalb wandelt der Code dort selbst.
    - Basispunkte gehen nicht über `parseEuro` und `formatDecimal`, die nur Cent kennen: Prozentfelder lesen über `parsePercent` (mit `negative` auch negativ) oder für ganze Prozent über `parseWholePercent`; angezeigt wird mit `formatPercent` oder, ohne `%`, mit `formatHundredths`. In den Importen gilt das auch für `parseGermanAmount`; für einen Satz in derselben Schreibweise („19,00“) gibt es `parseGermanRate`.

### GoBD, Audit und Geheimnisse

- **Unveränderlichkeit (GoBD) in der Datenbank:** Festgeschriebene Rechnungen, Buchungen, gesendete Voranmeldungen, Bankumsätze und übernommene Lexoffice-Daten sperren Postgres-Trigger gegen `UPDATE` und `DELETE`, ebenso gegen `TRUNCATE`. Korrekturen sind neue Datensätze (Storno, Gegenbuchung, berichtigte Anmeldung). Beim Festschreiben einer Buchung prüft ein Trigger Soll = Haben. Eine Sperre oder ein Siegel wird nie gelockert, damit etwas funktioniert.
    - Eine neue Tabelle mit Trigger gegen `DELETE` oder mit Audit-Trigger braucht auch einen vor `TRUNCATE` (`haben_reject_truncate`, sonst schlägt `apps/web/src/server/db/truncate.test.ts` fehl).
    - Eine Migration an einer versiegelten Tabelle (`invoices`, `journal_entries`, …) oder ihren Kindtabellen folgt [Versiegelte Tabellen ändern](#versiegelte-tabellen-ändern). Daten festgeschriebener Zeilen ändert sie nicht, sie füllt auch keine neue Spalte für sie.
    - An Zeilen eines älteren Formats erwartet die Prüfung in Spalten, die erst ein späteres Format liest, `NULL` oder den Standardwert beim Anlegen dieses Formats, in solchen Kindtabellen keine Zeile (`siegel-dokumente.test.ts`). `haben_seal_format` hält beides fest und bricht ab, wenn das Dokument eine neue Spalte nicht unter ihrem Namen führt.
    - An Zeilen aus der Zeit vor den Dokumenten (Format 0) erwartet sie in Spalten, die das Siegel nicht abdeckt, `NULL` oder den Standardwert bei der Umstellung (`apps/web/src/server/db/siegel-altbestand.test.ts`).
    - Ausnahmen: Am Angebot stehen die Spalten, die nach dem Festschreiben änderbar bleiben, nicht im Dokument; an der Anlage nur die, die `haben_reject_booked_asset` ab der ersten Buchung sperrt, und eine Spalte der Anlage, die je gebuchtem Jahr fest wird (wie die Sonder-AfA), kommt in den Teil `assets` des AfA-Dokuments. `siegel-dokumente.test.ts` nennt diese Spalten.
    - Eine neue nur anhängbare Tabelle ohne Siegel bekommt einen Audit-Trigger beim Einfügen, und dieselbe Migration trägt sie in `haben_audited_append_only_tables()` ein (sonst schlägt `apps/web/src/server/modules/auswertungen/integrity-anhaengbar.test.ts` fehl).
- **Audit-Log:** Änderungen laufen über `withActor` (`apps/web/src/server/db/actor.ts`), damit der Trigger sie dem Nutzer zuschreibt. Neue Tabellen bekommen einen Audit-Trigger.
- **GoBD-Bausteine gibt es einmal:** Neue Tabellen nutzen die vorhandenen Trigger-Funktionen (`haben_audit`, `haben_append_only`, `haben_reject_truncate`, `haben_seal`), Dateien und Prüfwert die aus `@speicherstadt/gobd-kern` (`apps/web/src/server/storage.ts`, `apps/web/src/lib/pruefwert.ts`). Es gibt keine eigene Hash-Kette, Siegel- oder Sperrlogik und kein direktes Schreiben in `audit_log` (Ausnahme: der Hinweis einer Migration, die das Format von Daten umsetzt, wie in `0480_siegel_dokumente.sql`); ein Ereignis ohne eigene Tabelle bekommt eine Ereignistabelle mit Audit-Trigger wie `token_events` (`0186_oidc_gruppen_trigger.sql`). Was ohne Bezug auf Haben auch andere Apps brauchen, gehört in [`gobd-kern` in bausteine](#pakete-aus-bausteine).
- **Geheimnisse** (Schlüssel, Passwörter, Tokens) liegen mit AES-256-GCM verschlüsselt in einer Spalte namens `ciphertext`, die `haben_audit` auslässt. Ausnahme: Das native 2FA-Plugin von Better Auth verschlüsselt Authenticator-Schlüssel und Wiederherstellungscodes mit XChaCha20-Poly1305 aus `BETTER_AUTH_SECRET` ([Implementierung](https://github.com/better-auth/better-auth/blob/v1.7.20/packages/better-auth/src/crypto/index.ts)). Für die Kompatibilität zum Plugin bleibt dessen Format erhalten; `two_factor.ciphertext` und `two_factor.backup_codes_ciphertext` sind beide vom Audit ausgeschlossen.

### Server, Module und Abfragen

- **Server-Funktionen bleiben dünn:** In `apps/web/src/server/functions/` hängt jede Funktion mit Daten `authMiddleware` an, validiert die Eingabe mit Zod und ruft die Logik im passenden Modul unter `apps/web/src/server/modules/` auf.
- **Modulgrenzen:** Aus einem anderen Modul nur über dessen `index.ts` importieren; die Prüfung in `scripts/modulgrenzen/` bricht `bun run lint` und damit die CI sonst ab ([Automatische Prüfungen der Regeln](mitwirken.md#automatische-prüfungen-der-regeln)). Fehlt dort ein Name, ergänze ihn in der `index.ts`. Ein Modul importiert nur Module, die in `scripts/modulgrenzen/schichten.ts` vor ihm stehen. Neuer Code gehört in das Modul, dessen Tabellen er schreibt ([Module im Server](architektur.md#module-im-server)).
- **ERiC nie im App-Prozess:** Jeder Aufruf geht über einen kurzlebigen Kindprozess (`packages/elster/src/worker.ts`).
- **Kein `void` vor einer Abfrage:** Drizzle schickt eine Abfrage erst bei `await`, `.then(…)` oder `.catch(…)` ab, `void db.update(…)` speichert also nie etwas. Kann der Aufrufer nicht warten, hängt `.catch(…)` mit einem Eintrag im Log daran. `bun run lint` meldet `void` vor einer solchen Abfrage über `db` oder `tx`.
- **Teure Lesezugriffe ohne JIT:** Abfragen mit korrelierten Unterabfragen über alle Archivbelege (`effectivePayment` und Verwandte aus `modules/auswertungen/`) schätzt PostgreSQL mit Kosten, die mit dem Quadrat der Belege wachsen. Über `jit_above_cost` kompiliert es dann Hunderte Funktionen: Bei 1000 Belegen dauerte der Abgleich je Jahr so gut 3 s statt 14 ms. Solche Abfragen laufen über `ohneJit` (`apps/web/src/server/db/ohne-jit.ts`), das `jit` nur für die eigene Transaktion abschaltet; `apps/web/src/server/modules/archiv/archiv-jit.test.ts` prüft die Pläne mit `auto_explain`. Der DATEV-Jahresabgleich gleicht Belegnummern über eindeutige Schlüssel ab. So kann er alle Nummernvarianten aus sevDesk prüfen, ohne je Buchung erneut den Belegbestand zu lesen.

### Code und Werkzeuge

- **Funktional statt objektorientiert:** reine Funktionen, die Daten nehmen und Daten zurückgeben, Seiteneffekte am Rand; Abhängigkeiten werden übergeben. Funktionskomponenten und Hooks, keine Klassen (außer den Unterklassen von `UserError`), Fehler als Werte, wo der Code das schon so macht. Klare Namen, keine Doppelungen und kein toter Code, Kommentare sagen warum.
    - Kein `let` im Produktionscode (Tests ausgenommen): zuerst eine Funktion extrahieren, die den Wert zurückgibt, sonst `const` mit Ausdrücken, `map`/`filter`/`reduce` oder `Array.from`. Maßstab ist, dass der Ersatz besser liest als die Schleife: Eine kleine Funktion, deren Schleife einen Cursor bewegt und ihn zurückgibt (nächster Werktag, eine Kette hoch, die Stelle eines Parsers), behält ihr `let` mit `// let: <Grund>` direkt darüber. `bun run lint` meldet jedes neue `let` ohne diese Markierung.
    - Kein Ersatz für `let` sind Mutation über Umwege, etwa ein leeres `{} as …`, das später `Object.assign` oder Zuweisungen füllen; eine Rekursion, deren Tiefe ein Kommentar begründen muss; `[x, ...rekursion()]`; `Array.from({ length: n })` als Schleife ohne Abbruch; ein `reduce`, das seinen Akkumulator verändert; ein zweiter Durchlauf, der die Bedingung des ersten umgekehrt wiederholt.
- **Eine Datei tut eine Sache:** ab etwa 400 Zeilen teilen (auch CSS und Typst-Vorlagen), eine Funktion über 80 Zeilen ohne Leerzeilen (Tests ausgenommen). Ältere größere Dateien stehen in `.checks/large-files.txt`; Neues kommt möglichst in eine eigene Datei; wer eine davon berührt, teilt sie gleich mit, wo es ohne großen Umbau geht (Pfadfinder-Regel in [Mitwirken](mitwirken.md), [Automatische Prüfungen der Regeln](mitwirken.md#automatische-prüfungen-der-regeln)). Ein Refactor ändert kein Verhalten.
- **Formatierung mit Biome:** `bun run format` formatiert JavaScript, TypeScript und JSON (160 Zeichen breit, doppelte Anführungszeichen); `bun run lint` und die CI prüfen das. CSS und Markdown formatiert Biome nicht. Reine Formatier-Commits stehen in `.git-blame-ignore-revs`; damit `git blame` sie lokal überspringt, einmal `git config blame.ignoreRevsFile .git-blame-ignore-revs` und `git config blame.markIgnoredLines true`.
- **Lint mit Biome:** Abgeschaltete Regeln stehen mit Grund in `biome.jsonc`. Eine Ausnahme an einer Stelle steht direkt davor als `// biome-ignore lint/<gruppe>/<regel>: <Grund>`.
- **Imports mit `.ts`-Endung** (`allowImportingTsExtensions`). Der ERiC-Worker und das Migrationsskript laufen unter Bun direkt aus den Quellen, ohne Build.
- **Bun statt Node:** Die Skripte starten Vite, Vitest, Playwright, Biome, tsc und drizzle-kit mit `bun --bun`; ohne den Schalter nähme Bun das `node` aus deren Startzeile, falls eines installiert ist. Install-Skripte führt `bun install` nur für die Pakete in `trustedDependencies` aus (esbuild lädt sein Binary, koffi sein natives Modul für ERiC). `bunfig.toml` legt die Abhängigkeiten wie früher pnpm isoliert ab: Jedes Paket sieht nur, was es selbst einträgt.
- **Technik nach `tech-stack.md`** in [firsttris/workflows](https://github.com/firsttris/workflows). Abweichungen hier: schlichtes CSS mit Variablen in `apps/web/src/styles.css` statt Tailwind, eine eigene `Icon`-Komponente statt lucide, Typst für das PDF der Rechnung.

### Sprache und Namen

- **Oberfläche auf Deutsch**, auch Fehlermeldungen, die beim Nutzer ankommen.
- **Namen:** Ein neuer Name folgt seinen Nachbarn, in Code, Schema und Schnittstellen.
    - Nachbarn sind die Spalten derselben Tabelle, die Felder derselben Ressource in REST-API, MCP und Feldvertrag, die Namen derselben Datei. Bei Enum-Werten sind es die Werte desselben Felds. An `documents` heißt ein neuer Betrag also englisch (`stated_gross` neben `gross`), eine neue Adressangabe an Kontakten deutsch (neben `strasse`, `plz`, `ort`). Ein neues MCP-Werkzeug heißt wie die vorhandenen (`ueberfaellige_rechnungen`), ein neuer Belegstatus deutsch wie `"gebucht"`, ein neuer Rechnungsstatus englisch wie `"final"`.
    - Sind die Nachbarn gemischt, zählen die fachlich nächsten: ein neuer Schalter an Kontakten wie `is_customer`, eine neue Anschrift wie `strasse`.
    - Ohne Nachbarn, etwa bei einer neuen Tabelle oder Ressource, ist der Name englisch. Deutsche Fachbegriffe bleiben erlaubt, wo der englische ungenau wäre (`belegAnteile`, `kirchensteuer`).
    - Innerhalb einer Datei hat ein eigener neuer Begriff eine Sprache: nicht `BelegKopf` neben `DocumentHeader`. Namen aus Schema und Schnittstelle bleiben, wie sie sind.
    - Die Sprache kommt von den Nachbarn, die Schreibweise ist die übliche, auch wenn ein Nachbar davon abweicht:
        - Tabellen, Spalten, Enum-Werte und MCP-Werkzeuge in `snake_case` (`wieder_offen`).
        - Variablen, Funktionen und die Felder von REST-API, MCP und Feldvertrag in `camelCase` (`isCustomer`, `unitPrice`), Komponenten und Typen in `PascalCase`, feste Werte auf oberster Ebene in `UPPER_SNAKE_CASE` (`PAYMENT_PROVIDERS`).
        - Dateien und CSS-Klassen in `kebab-case`; eine Datei in `components/` heißt wie ihre Komponente.
        - Ein Wahrheitswert liest sich als Aussage (`active`, `geprueft`, `isCustomer`).
        - Umlaute werden umschrieben (`uebernommen`).
        - Was ein Werkzeug oder Standard vorschreibt, bleibt, in jeder Schreibweise: Routen nach TanStack Router, `SKILL.md`, Felder nach OAuth wie `redirect_uris`.
        - Fachbegriffe nur abgekürzt, wo die Quelle es tut (`kz`, `ust`), technische Abkürzungen wie bei den Nachbarn (`tx`, `ctx`, `btn`). Codes aus einer Quelle behalten deren Schreibweise (`SKR03`, `CORE`, `BW`).
    - Bestehende Namen werden nicht nur wegen der Sprache oder Schreibweise umbenannt.

### Oberfläche und Belegvorlagen

- **Props:** Komponenten kommen mit etwa zwölf Props aus. Werte für viele Seiten lesen sie aus dem Routen-Kontext. Zusammengehörige Angaben wie Titel, Text und Knopf einer Rückfrage bilden ein Objekt. Ein Sammelobjekt für einen ganzen Bereich macht die Abhängigkeiten unsichtbar. Für Formularbausteine mit HTML-Attributen gilt die Zahl nicht.
- **Oberfläche:** Gestaltung, Knopfarten, Seitenkopf, Rückfragen, Vorschau der Belegeditoren und Barrierefreiheit stehen in [`DESIGN.md`](https://github.com/Speicherstadt/haben/blob/main/DESIGN.md).
- **Daten der Belegvorlagen:** Jedes Feld, das eine Vorlage bekommt, steht mit Beschreibung im Feldvertrag (`packages/dokumente/src/layout-schema.ts`). Danach schreibt `bun scripts/feldvertrag/schreiben.ts` den Skill `belegvorlage` und die Feldtabellen in [Eigene Belegvorlagen](belegvorlagen.md) neu. Felder kommen nur dazu: Wegfallen, umbenennen oder den Typ wechseln darf keines einer veröffentlichten Version, sonst brechen eigene Layouts. Steigt `LAYOUT_SCHEMA_VERSION`, friert `bun scripts/feldvertrag/einfrieren.ts` den neuen Stand einmal als `layout-schema.v<n>.json` ein; eine vorhandene Datei überschreibt es nie.

### Quellen und Umzüge

- **Quellen statt Gedächtnis:** Details richten sich nach der Quelle, und wo sie ein Detail entscheidet, steht sie im Kommentar und in der Commit-Nachricht.
    - **E-Rechnung:** EN 16931 und XRechnung (Business Terms wie BT-22), geprüft vom KoSIT-Validator mit `itplr-kosit/validator-configuration-xrechnung` (Versionen in `.github/workflows/ci.yml`).
    - **ELSTER:** die [Entwicklerdokumentation von ERiC](https://www.elster.de/elsterweb/entwickler/infoseite/eric).
    - **DATEV:** die Formatbeschreibung für EXTF/Buchungsstapel; Exporte von Lexware Office weichen davon ab ([Lexoffice](lexoffice.md)).
    - **Kontenrahmen:** SKR03 und SKR04 von DATEV in dem Stand, den `HABEN_KONTENRAHMEN_STAND` in `scripts/jahreswerte/datev.ts` nennt (Kontonummer, Bezeichnung, Funktion); DATEV entscheidet nur über Format und Kontenrahmen. Widerspricht eine Kontenfunktion dem Gesetz, einer ELSTER-Kennzahl oder der Taxonomie der E-Bilanz, gilt die Norm.
    - **APIs:** [Enable Banking](https://enablebanking.com/docs/api/reference/), [Lexware Office](https://developers.lexware.io/docs/), [Selling Partner API von Amazon](https://developer-docs.amazon.com/sp-api/) (Reports API, Settlement Reports).
    - **FinTS:** die [Spezifikation FinTS 3.0](https://www.fints.org/de/spezifikation) der Deutschen Kreditwirtschaft (Formals, PIN/TAN, Messages).
- **Umzüge: Unsicheres gibt eine Person frei.** Was aus der Quelle nicht eindeutig folgt, bleibt sichtbar offen („unklar“, „zu prüfen“), bis eine Person entscheidet; die Entscheidung wird mit Name und Zeit protokolliert, etwa die Kontoart einer Gutschrift von Hand ([#888](https://github.com/Speicherstadt/haben/issues/888)) oder „ohne Datei“ bestätigt ([#345](https://github.com/Speicherstadt/haben/issues/345)). Haben trägt keine Bestätigung ein, die niemand gegeben hat, und ändert sich die Quelle danach, gilt sie nicht automatisch weiter. Was eindeutig und belegt aus der Quelle folgt, übernimmt Haben ohne Rückfrage.
- **Browser-Skripte für den Umzug** (`apps/web/public/lexware-sicherung.js`, `fastbill-belege.js`, `fastbill-datev.js`): Sie holen nur die eigenen Daten der Person, wo die dokumentierte Schnittstelle sie nicht hergibt, und sind nach unserer Einschätzung zulässig ([Darf ich das?](umzug.md#darf-ich-das)). Gibt es eine dokumentierte Schnittstelle, ist sie der erste Weg. Ein solches Skript:

    - läuft nur im angemeldeten Browser der Person und ruft nur die Adressen auf, die die Web-Oberfläche selbst aufruft;
    - ändert beim Anbieter nichts: ein Formular schickt es nur ab, wenn es wie ein Export nur eine Datei liefert (eine Suche per POST, die nur liest, zählt nicht dazu);
    - macht Pausen und schickt nichts an Haben oder Dritte; das Ergebnis ist ein Download;
    - enthält keinen Code des Anbieters und umgeht keinen Schutz: keine Captchas, keine Umgehung von Rate-Limits, keine Sitzungs- oder CSRF-Token auf den Server, auch nicht in einer Datei des Downloads;
    - nennt Marken der Anbieter nur als Namen, ohne Logos.

    Jeder Kasten, der ein solches Skript in die Konsole einfügen lässt, trägt die Warnung vor fremdem Code (`KonsolenWarnung` in `apps/web/src/components/archiv/`) und steht in deren Test `KonsolenWarnung.test.ts`.

### Konten und Kontenrahmen

- **Geänderte Konten:** DATEV gibt SKR03 und SKR04 je Jahr heraus. Ändert sich ein Konto, das Haben bebucht, wird die Nummer nicht überschrieben: Die Änderung kommt als Zeile in `KONTENAENDERUNGEN` (`packages/core/src/kontenaenderungen.ts`), mit dem letzten Buchungsjahr des früheren Kontos, wenn DATEV das neue erst ab einem Jahr führt, und mit der Fundstelle bei DATEV. Kein Modul führt eine eigene Liste früherer Konten. Was daraus folgt, steht unter [Hauptbuch und Transaktionen](architektur.md#hauptbuch-und-transaktionen), der Hintergrund in der [Entscheidung: Kontenrahmen je Jahr und frühere Konten](adr/kontenrahmen-ausgaben.md).
- **Neue Systemkonten:** Bei neuen Kategorien oder Kontenfunktionen prüfen, dass `reservedAccountNumbers` (`packages/core/src/own-accounts.ts`) die Nummern erfasst. Eine beim Anlegen freie Nummer kann bereits in `own_accounts` stehen, auch archiviert oder in einem früheren Kontenrahmen. „Kette prüfen“ meldet solche [Kontenkollisionen](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel). Bestehende Kontenzuordnungen und Buchungszeilen nicht automatisch umdeuten oder umschreiben; dafür braucht es einen gesondert abgestimmten Umgang mit dem Bestand.

### Pakete und Abhängigkeiten

- **Jedes Paket ist die einzige Stelle für sein Thema:** Fachlogik ohne Datenbank steht in `packages/core`, ELSTER-XML und ERiC in `packages/elster`, druckfertige Dokumente in `packages/dokumente`, Parser für Kontoauszüge und Exporte anderer Programme in `packages/import` (was genau wohin gehört: [Pakete](architektur.md#pakete)). Das Format der E-Rechnung, die Unveränderbarkeit und die Bausteine für Anmeldung, Mail und MCP kommen aus [bausteine](#pakete-aus-bausteine). Die App ruft sie auf und baut nichts davon nach. Pakete importieren nichts aus `apps/`; das prüft `scripts/modulgrenzen/`.
- **Wenige Abhängigkeiten:** Jedes Paket ist Angriffsfläche und ein Update, das gepflegt werden muss. Eine neue Abhängigkeit kommt nur dazu, wenn wenige Zeilen eigener Code oder ein vorhandenes Paket nicht reichen. Der Pull Request nennt je Paket unter `## Neue Abhängigkeiten`, wofür es nötig ist, warum eigener Code nicht reicht, die Lizenz und wie viele Pakete es mitbringt ([Automatische Prüfungen der Regeln](mitwirken.md#automatische-prüfungen-der-regeln)).

### Pakete aus bausteine

Was auch andere Apps der Speicherstadt brauchen, liegt in [Speicherstadt/bausteine](https://github.com/Speicherstadt/bausteine), nicht in `packages/`: `@speicherstadt/einvoice` (Format der E-Rechnung, über `packages/dokumente`), `@speicherstadt/gobd-kern` (Dateispeicher, Prüfwert, Beschreibungsstandard, Sperren, Verfahrensdoku), `@speicherstadt/secrets` (Format der Verschlüsselung, für die Belegdateien), `@speicherstadt/auth-security` (Client-Adresse, Einrichtungscode, API-Tokens), `@speicherstadt/auth-baseline` (Mindestwerte für Better Auth), `@speicherstadt/mail` (SMTP und IMAP mit TLS-Pflicht), `@speicherstadt/mcp` (MCP-Endpunkt über Streamable HTTP) und `@speicherstadt/pdf` (Seiten fremder PDFs als Bild und Text mit Lage, gelesen in einem eigenen Prozess). Jeder Merge dort legt ein Release mit der Datei an; Haben bindet sie über deren URL ein, `bun.lock` hält den Hash fest:

```bash
bun add --cwd apps/web https://github.com/Speicherstadt/bausteine/releases/download/gobd-kern-vX.Y.Z/gobd-kern.tgz
```

`einvoice` mit `--cwd packages/dokumente`.

Eine Änderung an einem dieser Pakete ist ein Pull Request an bausteine und danach einer an Haben mit der neuen Version. Eine neue Version von `@speicherstadt/gobd-kern` zählt wie eine Änderung an Siegeln: fachlich heikel und erst ein Release Candidate.

## Projektstruktur

Pakete, Apps und Module im Server mit ihren Grenzen stehen unter [Architektur: Module](architektur.md#module). Daneben:

| Pfad | Inhalt |
| --- | --- |
| `scripts/modulgrenzen/` | Prüfung der Modulgrenzen, läuft mit `bun run lint` |
| `scripts/jahreswerte/` | Prüfung der amtlichen Jahreswerte, Normen und ERiC-Version für den Workflow „Jahreswerte prüfen“ |
| `scripts/auslandspauschalen/` | Liest die Auslandspauschalen aus dem PDF des BMF-Schreibens (Skill `jahreswerte`) |
| `deploy` | Compose, Quadlets, Caddyfile, Startskript, Befehl `haben` im Image (`haben.sh`); `deploy/backup`: Backup-Image auf dem gemeinsamen Image aus Bausteine, mit Habens Skripten `ablegen`, `einspielen`, `pruefen` und `melden`; `deploy/instanzen`: Werkzeug für mehrere Instanzen (TypeScript, läuft mit Bun ohne `bun install`, nur `node:`-Module und Bun) |
| `docs`, `mkdocs.yml` | Diese Dokumentation; auf `main` baut `.github/workflows/docs.yml` sie nach `DOKU_URL`, ohne die Variable nach https://haben.app/ |

## Neues Bankformat

Die Parser liegen in `packages/import/src/`. Ohne eigenen Parser liest Haben eine CSV über die [Spaltenzuordnung](bank-spaltenzuordnung.md) (`bank-zuordnung/`); ein eigener Parser lohnt sich für verbreitete Banken und für alles, was eine Zuordnung nicht kann: eigene IBAN und Kontostand aus dem Kopfblock, Referenzen aus einem Buchungstext.

1. Eigene Datei anlegen, z. B. `meinebank.ts`, mit einer Erkennungsfunktion für die Kopfzeile (`isMeinebankHeader`) und einem Parser, der ein `ParsedStatement` liefert. `dkb.ts` und `n26.ts` sind gute Vorlagen; Hilfen für Beträge, Datum und IBAN stehen in `text.ts`, `table.ts` und `common.ts`.
2. Das Format in `StatementFormat` in `types.ts` ergänzen.
3. In `parse.ts` die Erkennung in `detect()` und den Fall in `parseStatement()` eintragen. Erkannt wird am Inhalt, nicht am Dateinamen.
4. Eine anonymisierte Beispieldatei unter `packages/import/test-fixtures/` ablegen und Tests in `parse.test.ts` ergänzen, auch für die Deduplizierung.

Das Format wird als Text in `bank_imports.format` gespeichert. Eine Migration braucht es trotzdem: Das Format kommt in die Liste der Dateiformate in `haben_bank_duplicate_import_blocked`; die Funktion übernimmst du aus der neuesten Migration, die sie ändert (`git grep -l "FUNCTION haben_bank_duplicate_import_blocked" apps/web/drizzle`, die letzte Datei), denn jede ersetzt sie samt der ganzen Liste. Sonst lassen sich zwei gleiche Zeilen derselben Datei nicht von Hand als Dublette markieren. Den Sollbestand ziehst du nach, wie unter [Migrationen](#migrationen) beschrieben. Liefert die Datei keine eigene IBAN, muss das Konto vor dem Import angelegt werden (wie bei N26).

## Neuer Zahlungsdienstleister

Ein Zahlungsdienstleister mit API läuft über die gemeinsame Anbindung im Modul `zahlungsdienstleister` ([#1729](https://github.com/Speicherstadt/haben/issues/1729)): Client und Lieferung in `packages/import/src/<anbieter>/`, ein Adapter nach dem Vertrag in `adapter.ts` und sein Eintrag in `anbieter.ts`. Tabelle, Zeitplan und Einstellungen nehmen ihn ohne Migration auf; dazu kommt er in einige feste Listen (`PAYMENT_PROVIDERS`, interne Quellen, Formatnamen). Die Schritte stehen im Skill [`anbindung-hinzufuegen`](https://github.com/Speicherstadt/haben/blob/main/.agents/skills/anbindung-hinzufuegen/SKILL.md).

## Neue Ausgabenkategorie

Die Kategorien stehen in `EXPENSE_CATEGORIES` in `packages/core/src/kontenplan.ts`, je mit Bezeichnung, Aufwandskonto für SKR03 und SKR04 und unter `nicht` dem, was für sie nicht gilt (leer: alles gilt; die Gründe stehen bei `KategorieEigenschaft`):

- `aufwand`: Betriebsausgabe in EÜR und BWA
- `direkt`: unter „Direkt buchen“ ohne Beleg
- `eigenesKonto`: Elternkategorie eines eigenen Kontos
- `dauerbeleg`: Vorlage für Dauerbelege

Für einen einzelnen Gegenstand setzt der Steckbrief zusätzlich `gegenstand: true`. Daran erkennt Haben, wann beim [Privatanteil](belege.md#privatanteil) die Mindestnutzung für den Vorsteuerabzug gilt.

Ein neuer Eintrag erscheint automatisch in der Auswahl am Beleg, in der Anweisung für die KI-Auslesung, im Journal und in der EÜR. Ist er Aufwand, verlangt der Typecheck seine Zeile der Anlage EÜR (`EUER_CATEGORY_FIELDS` in `jahreserklaerung/annual.ts`) und seine Position in der E-Bilanz (`KATEGORIEN` in `ebilanz.ts`). Die Kategorie steht als Text am Beleg, eine Migration ist nicht nötig. Für übernommene Lexoffice-Belege kannst du in `apps/web/src/server/modules/archiv/legacy-open.ts` (`CATEGORY_HINTS`) ein Suchmuster ergänzen. Die Kontonummern stimmst du mit der Steuerberatung ab.

## Veröffentlichen

Warum alles auf `main` bleibt und wann es welche Version gibt, steht unter [Releases](releases.md).

Ein Tag `vX.Y.Z` veröffentlicht eine Version über `.github/workflows/release.yml`:

1. Der Tag muss zu `version` in der `package.json` im Wurzelverzeichnis passen.
2. Die reguläre CI (`ci.yml`) läuft, außer die CI auf `main` hat denselben Code schon geprüft; die Vollprüfung (`ci-voll.yml`) läuft vor jedem Release immer.
3. Das Image geht für `linux/amd64` und `linux/arm64` als `:x.y.z`, `:x.y` und `:latest` nach Docker Hub (`tristanteu/haben`) und GHCR (`ghcr.io/speicherstadt/haben`).
4. Danach entsteht das GitHub-Release mit erzeugten Notizen und der Erweiterung „Haben für Mein ELSTER“ als ZIP für Chrome und für Firefox ([Erweiterung in den Stores](#erweiterung-in-den-stores)). Der Job `sollbestand` hängt den Sollbestand der Sperren als `haben-sollbestand-X.Y.Z.json` an und schreibt seine Prüfsumme in die Notizen ([Manipulationserkennung](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel)). Derselbe Job hängt die OpenAPI-Beschreibung als `haben-openapi-X.Y.Z.json` an ([REST-API](api.md)). Über die Notizen kommen von Hand die [Hinweise für das Release](mitwirken.md#branches-titel-und-commits) aus den Pull Requests. Eine fertige Version schließt die umgesetzten Issues (siehe [Branches, Titel und Commits](mitwirken.md#branches-titel-und-commits)).

Vor dem Tag erzeugt `bun scripts/plz-orte/erzeugen.ts` (mit Netz) die Orte zur PLZ für das Kontaktformular neu aus GeoNames ([Kontakte](kontakte.md)) und schreibt Datenstand und SHA-256 der Quelle nach `scripts/plz-orte/quelle.json`; die geänderten Dateien kommen per Pull Request auf `main`. Entfallene PLZ nennt das Skript; sie sieht der Maintainer vor dem Merge an.

Den Tag legt Actions › *Bump version* (`bump.yml`) mit patch, minor oder major an: Er committet `Release vX.Y.Z` auf `main` (für einen Fix auf `release/X.Y`, siehe unten) und taggt, mit dem Deploy Key aus `BUMP_DEPLOY_KEY`, der auf der Bypass-Liste des Rulesets steht ([firsttris/workflows](https://github.com/firsttris/workflows#bump-version)). Wer selbst auf der Bypass-Liste steht, kann lokal `bun run release:patch` (oder `:minor`, `:major`) nehmen. Von Hand gestartet (Actions › Release › Run workflow) veröffentlicht der Workflow nur `:edge`, ohne Release.

Secrets im Environment `release` (*Settings › Environments*), nicht unter den Secrets des Repositorys: Die bekäme jeder Workflow, auch einer, den jemand mit Schreibrecht auf einem eigenen Branch pusht. Das Environment gibt sie nur an den Branch `main` und die Tags `v*`. Tags `v*` dürfen laut Ruleset nur der Maintainer und der Deploy Key anlegen, verschieben und löschen, sonst käme jeder mit einem eigenen Tag an die Secrets. Die Jobs aus firsttris/workflows laufen im Environment; die Workflows hier übergeben die Secrets trotzdem mit Namen, sonst sind sie dort leer ([firsttris/workflows](https://github.com/firsttris/workflows#secrets-in-the-environment-release)).

- `DOCKER_PAT`: Docker-Hub-Token mit Schreibrecht für `tristanteu/haben`. Für GHCR reicht `GITHUB_TOKEN`, das Paket muss nach dem ersten Push einmal auf öffentlich gestellt werden.
- `BUMP_DEPLOY_KEY`: privater Schlüssel des Deploy Keys mit Schreibrecht, für *Bump version* und *Update screenshots*.

Unter den Secrets des Repositorys:

- `FINTS_PRODUKT_ID`: die Registrierungsnummer des Projekts für FinTS, die `release.yml` als Build-Secret ins Image gibt (`:edge` und `:next` eingeschlossen). Eine neue Nummer kommt erst mit dem nächsten Commit ins Image, nicht mit einem zweiten Lauf desselben. Fehlt das Secret in `Speicherstadt/haben` oder kann es keine Nummer sein, bricht der Job `fints-nummer` das Release ab, bevor das Image der App gebaut wird; ein Fork baut ohne Nummer. Geheim ist sie nicht: Jede Instanz schickt sie an die Bank, und sie steht im Image.

### Erweiterung in den Stores

Eine fertige Version, die `apps/elster-helfer` (ohne `store/`) oder `scripts/elster-helfer/paket.ts` seit der vorigen fertigen Version geändert hat, lädt die Erweiterung nach dem GitHub-Release mit [`browser-extension-stores.yml`](https://github.com/firsttris/workflows#browser-extension-stores) hoch: in den **Chrome Web Store** als Entwurf, den man im Dashboard zur Prüfung einreicht, zu **Mozilla Add-ons** mit dem Quellarchiv des Tags und zu **Microsoft Edge Add-ons** mit dem Paket für Chrome. Die Stores prüfen jede Version, deshalb nur dann.

Die Variable `EXTENSION_STORES` des Repositorys nennt die Stores, etwa `chrome firefox edge`; ohne sie geht nichts hin. Ein Store kommt dazu, sobald sein Eintrag besteht: Die erste Version reicht der Maintainer im Dashboard ein, mit Texten und Bildern aus [`apps/elster-helfer/store/`](https://github.com/Speicherstadt/haben/tree/main/apps/elster-helfer/store); daher stammen die IDs für die Secrets.

| Store | Secrets | Woher |
| --- | --- | --- |
| Chrome Web Store | `CHROME_EXTENSION_ID`, `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN` | [chrome-webstore-upload-keys](https://github.com/fregante/chrome-webstore-upload-keys); die ID der Erweiterung im Dashboard nach dem ersten Upload |
| Mozilla Add-ons | `AMO_JWT_ISSUER`, `AMO_JWT_SECRET` | [API-Schlüssel](https://addons.mozilla.org/developers/addon/api/key/) |
| Microsoft Edge Add-ons | `EDGE_PRODUCT_ID`, `EDGE_CLIENT_ID`, `EDGE_API_KEY` | [Publish API](https://partner.microsoft.com/dashboard/microsoftedge/publishapi) |

Die Secrets liegen unter denen des Repositorys, nicht im Environment `release`: `browser-extension-stores.yml` läuft in keinem Environment. Jeder mit Schreibrecht käme über einen eigenen Workflow an sie heran, und die Schlüssel gelten für das ganze Konto beim jeweiligen Store, nicht nur für diese Erweiterung.

Eine vorhandene Version erneut hochladen, etwa nach einer Ablehnung: Actions › *Erweiterung in die Stores* auf dem Tag starten und die Stores anhaken, oder `gh workflow run erweiterung-stores.yml --ref v<Version> -f firefox=true`.

### Release Candidates

Größere Änderungen, etwa Migrationen oder Änderungen an Festschreibung, Audit-Log, Siegeln oder ELSTER, gehen vorher als Release Candidate raus. Alles bleibt auf `main`, die RCs sind nur Tags:

1. *Bump version* → `preminor` (oder `prepatch`, `premajor`): aus `0.1.9` wird `v0.2.0-rc.1`. Das Image heißt `:0.2.0-rc.1` und `:next`; `:latest` bleibt auf `0.1.9`, das GitHub-Release ist ein Pre-release.
2. Fehler gefunden: fixen, dann *Bump version* → `prerelease` → `v0.2.0-rc.2`.
3. Läuft stabil: *Bump version* → `patch` → `v0.2.0`, jetzt auch `:latest`.

Zwischen RC und fertiger Version nur Fixes mergen, sonst geht Ungetestetes mit raus. RCs nur mit Backup testen: Eine Migration aus einem RC ist danach schon auf den Testinstanzen angewendet und wird nicht mehr geändert. Ausgelöst wird ein Release nur auf Freigabe des Maintainers; die Schritte stehen im Skill [`release`](https://github.com/Speicherstadt/haben/blob/main/.agents/skills/release/SKILL.md).

### Fix für die fertige Version

Sind seit der fertigen Version schon neue Funktionen auf `main`, kommt ein Fix über einen kurzen Branch:

1. Fix per Pull Request auf `main` mergen.
2. `git branch release/0.17 v0.17.0` am letzten Tag von 0.17 (nach einem Patch von `main` also `v0.17.1`) und pushen, falls es ihn noch nicht gibt.
3. Den Fix mit `git cherry-pick -x <commit>` übernehmen, als Pull Request gegen `release/0.17`.
4. *Bump version* → `patch` mit „Use workflow from“ `release/0.17`: taggt die nächste Patch-Version auf dem Branch, `release.yml` veröffentlicht wie sonst.

Auf `release/*` keine Migration und nur Fixes für die neueste fertige Version: Jeder Tag ohne `-` (kein Release Candidate) setzt `:latest`, ein `v0.17.1` nach `v0.18.0` stellte es zurück. Vor dem ersten Fix über `release/*` legt der Maintainer dafür ein Ruleset an wie für `main` (Pull Request, Status-Checks), dazu „Restrict creations“ und „Restrict deletions“, mit dem Deploy Key aus `BUMP_DEPLOY_KEY` auf der Bypass-Liste. Erst dann kommt `release/*` ins Environment `release`, sonst bekäme jeder Branch dieses Namens die Secrets und damit jeder, der einen anlegen darf.

## Mitwirken

<a id="etwas-übernehmen"></a><a id="branches-titel-und-commits"></a><a id="mit-ki-werkzeugen"></a><a id="leitplanken-für-agenten"></a><a id="automatische-prüfungen-der-regeln"></a><a id="wenn-eine-prüfung-anschlägt"></a><a id="issues-schreiben"></a><a id="beiträge-annehmen"></a><a id="review"></a><a id="doku-prüfung"></a>Wie ein Beitrag entsteht und geprüft wird, steht unter [Mitwirken](mitwirken.md).

## SSO entwickeln und prüfen

Die SSO-Anbindung nutzt Better Auth 1.7.14 (`genericOAuth`, `addOAuthServerContext`, `getOAuthState`). Bei Updates besonders prüfen: Signatur- und Nonce-Prüfung vor `getUserInfo`, Reihenfolge von State, Codeaustausch und Kontoanlage im Callback (`oauth2/callback.mjs`), das Rate-Limit für `/sign-in/*` und dass Fehler weiterhin als Redirect mit `error` enden (darauf baut das Rollback in `auth-transaction.ts`). Keine Sicherheitsoption abschalten, um einen Anbieter passend zu machen. Aufbau: [SSO-Modus](architektur-anmeldung.md#sso-modus).

| Test | Was er prüft |
| --- | --- |
| `sso-groups.test.ts`, `sso-policy.test.ts`, `oidc-config.test.ts` | Gruppenentscheidung, Frist, wirksame Rolle und gesperrte Endpunkte je Betriebsart, Konfiguration (ohne Datenbank) |
| `sso.test.ts` | Ersteinrichtung, automatische Anlage, Claims, Parallelität, Replay, Datenbankfehler, Beförderung, Herabstufung, Gruppenentzug trotz Fehler-Redirect, feste Frist, gesperrte lokale Wege und Verwaltung |
| `sso-moduswechsel.test.ts` | Wechsel in beide Richtungen, laufende Callbacks, Übernahme bestehender Konten, fehlender lokaler Rückfallzugang |

Die Postgres-Tests starten mit `sso-test-provider.ts` einen Anbieter auf Loopback mit RSA-signierten ID-Tokens, JWKS, PKCE und Gruppen nur über UserInfo, wie Authelia. Sie brauchen `TEST_DATABASE_URL` und nur erfundene Identitäten.

### Browserprüfung

```sh
E2E_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_sso_e2e bun run --cwd apps/web e2e --config playwright.sso-only.config.ts
```

Die Datenbank muss auf `e2e` enden und wird geleert; die Ports 3216 (Testanbieter, `e2e/oidc-provider.ts`), 3217 (Firmenportal, `e2e/sso-firmenportal.spec.ts`; mit `E2E_SERVER_COMMAND` hinter TLS wie Haben, das Firmenportal selbst dann auf 3221, `e2e/sso-firmenportal-server.ts`), 3218 (mit `E2E_SERVER_COMMAND` hinter TLS, Haben selbst dann auf 3219, `e2e/sso-production-server.ts`) und 3220 (Firmenportal in `e2e/sso-firmenportal-abmelden.spec.ts`) müssen frei sein, und `openssl` erzeugt die Testzertifikate. Was der Durchlauf prüft, steht im Kopf von `e2e/sso-only.spec.ts` und der beiden `e2e/sso-firmenportal*.spec.ts`; `SSO_ONLY_SCREENSHOT_DIR` legt Bilder in hell und dunkel, Desktop und Handy ab. Der Betriebscode bekommt keine Ausnahme für HTTP.

### Mit Authelia

`oidc-authelia.test.ts` läuft nur mit `AUTHELIA_TEST_ISSUER` gegen eine eigene Authelia-Instanz auf Loopback (geprüft mit Authelia 4.39) und wird sonst übersprungen. Die Instanz braucht TLS (dem Zertifikat der Test-CA über `NODE_EXTRA_CA_CERTS` vertrauen, die TLS-Prüfung bleibt an), den Client aus [Single Sign-on › Authelia konfigurieren](installation-sso.md#authelia-konfigurieren) mit Callback `http://localhost:3000/api/auth/callback/oidc`, Clientsecret `secret` und testweise `consent_mode: implicit`, `refresh_interval: always`, ein Dateibackend mit `watch: true` und die Testnutzer aus dem Kopf der Testdatei mit synthetischem TOTP-Schlüssel. Der Test ändert die Gruppen in der Benutzerdatei (`AUTHELIA_TEST_USERS_FILE`) bei bestehender Authelia-Sitzung und prüft, dass Haben die neue Rolle beim nächsten Durchlauf übernimmt und beim Entzug ablehnt.

```sh
NODE_EXTRA_CA_CERTS=/pfad/test-ca.crt AUTHELIA_TEST_ISSUER=https://127.0.0.1:9091 AUTHELIA_TEST_USERS_FILE=/pfad/users.yml   TEST_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_test bun run test apps/web/src/server/oidc-authelia.test.ts
```

Testinstanz, Schlüssel und Konten sind ausschließlich für den Test; niemals Werte daraus im Betrieb verwenden.


[Zurück zur Übersicht](ueberblick.md)
