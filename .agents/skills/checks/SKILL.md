---
name: "checks"
description: "Prüfungen von Haben ausführen (lint, typecheck, Tests mit Postgres, build, Doku), mit Bun auf dem Rechner oder im Dev-Container aus compose.yml, Tests auf einem gemeinsamen Testserver mit eigenen Datenbanknamen. Vor jedem Push, im Review und immer, wenn Bun, PostgreSQL oder ein Werkzeug für die Tests fehlt."
---

# Prüfungen

Welche Prüfungen gelten, steht in `docs/mitwirken.md`; die Befehle im Container (`docs/entwicklung.md`) unter „Prüfungen ohne Bun auf dem Rechner“, eigene Instanzen unter „Mehrere Umgebungen nebeneinander“. Hier nur, wie ein Agent die Umgebung wählt und was er zurückmeldet.

## 1. Umgebung wählen

- `bun --version` gibt die Version aus `packageManager` in `package.json`: Prüfungen direkt mit Bun.
- Kein Bun oder eine andere Version: **Dev-Container aus `compose.yml`**, keine eigenen Ad-hoc-Container mit `oven/bun` o. Ä.
- Weder Bun noch Docker/Podman: der Person sagen, was fehlt, und nicht weiter raten.
- Kein PostgreSQL 19, aber ein anderes installiert: Das geht für die Tests (`initdb` in den Scratchpad, `pg_ctl … -o '-p 5433'`).

## 2. Testserver und eigene Instanz

Das Projekt `haben-dev` gehört der Person; **nie** deren Container oder Volumes anfassen, stoppen oder löschen.

**Für Tests mit Bun auf dem Rechner** teilen sich alle Agenten einen Postgres, das Projekt `haben-test` auf Port 5630 (`docs/entwicklung.md`, „Mehrere Umgebungen nebeneinander“). Nur wenn er nicht läuft (`docker ps --filter name=haben-test-db`), starten, immer mit dem Port; sonst legt Compose ihn neu an und trennt die Läufe der anderen. Er bleibt danach laufen, keiner fährt ihn herunter, kein anderer Befehl im Projekt `haben-test`:

```sh
HABEN_DEV_DB_PORT=5630 docker compose -p haben-test up -d --wait db
```

Getrennt wird über den Datenbanknamen. Jeder Agent hat einen Kurznamen `<k>` (nur `a-z0-9`, höchstens 10 Zeichen) und davor das Präfix `ag`, damit kein Name mit denen eines Laufs mit Standardnamen (`haben_test_1`, `haben_gmbh_e2e`) zusammenfällt; wer einen Subagenten startet, gibt ihm Kurznamen und `E2E_PORT` mit, parallelen Agenten verschiedene:

```sh
docker exec haben-test-db-1 createdb -U haben haben_ag<k>_test   # einmal; bei „the database system is starting up“ oder „shutting down“ wiederholen
export TEST_DATABASE_URL=postgres://haben:haben@localhost:5630/haben_ag<k>_test
export E2E_DATABASE_URL=postgres://haben:haben@localhost:5630/haben_ag<k>_e2e E2E_PORT=4100
```

`E2E_PORT` belegt bis zu 97 Ports darüber (`apps/web/e2e/durchlaeufe.ts`); parallele Agenten je ein eigenes Hundert ab 4100. Die SSO-Specs (`playwright.sso-only.config.ts`) haben feste Ports: davon nur ein Lauf gleichzeitig. Am Ende nur die eigenen Datenbanken löschen:

```sh
docker exec haben-test-db-1 psql -U haben -d postgres -Atc "select format('drop database %I with (force);', datname) from pg_database where datname like 'haben\_ag<k>\_%'" | docker exec -i haben-test-db-1 psql -U haben -d postgres -q
```

Ohne Bun auf dem Rechner gilt der gemeinsame Server nicht: Der Dev-Container teilt seine `node_modules`-Volumes je Projekt, also ein eigenes Projekt wie für den Dev-Server.

**Für einen Dev-Server** (Screenshots, Browser) und für Prüfungen ohne Bun ein eigenes Compose-Projekt, bei **jedem** Befehl dieselben Variablen:

```sh
export COMPOSE_PROJECT_NAME=haben-<branch-kurz> HABEN_DEV_PORT=3201 HABEN_DEV_DB_PORT=5632
```

Ports vorher prüfen (`lsof -i :5632` oder `docker ps`). Am Ende `docker compose down -v` mit denselben Variablen, nur die eigene Instanz.

## 3. Ausführen

- **Stufe wählen** (`docs/mitwirken.md`, „Prüfen vor dem Push“): Die volle Stufe nur, wenn es weder Pull Request noch gepushten Branch gibt (`git ls-remote --heads origin <branch>` leer); im Review nie. Sonst nur, was die Commits seit dem zuletzt gepushten Stand treffen: geänderte Dateien mit `git diff --name-only <stand> HEAD`, `<stand>` ist `origin/<branch>`, bei einem Pull Request aus einem Fork `pr-<nr>` (`git fetch origin pull/<nr>/head:pr-<nr>`); ihre Tests mit `vitest related` (`docs/entwicklung.md`, Tests). Die ganze Vitest-Suite kein zweites Mal, alle Ende-zu-Ende-Tests nie lokal, auch nicht „zur Sicherheit“ vor dem Ready oder nach dem Review.
- Die Befehle aus „Mitwirken“, im Container mit dem Präfix aus „Prüfungen ohne Bun“. Dort heißt der Datenbankserver `db`, nicht `localhost`.
- Einzelne Tests: `bun --bun vitest run <pfad>`, Postgres-Tests mit `TEST_DATABASE_URL`.
- E2E braucht die Browser von Playwright, die der Container nicht hat: dann nur in der CI. Der E2E-Server läuft auf `E2E_PORT` (Standard 3100, Agenten nach Schritt 2).
- Doku ohne Zensical: der Einzeiler aus „Prüfungen ohne Bun“, er läuft auch im Worktree.
- Vor dem Push: Nennt `bun run lint` einen Befehl mit `--clean` oder `--aufraeumen`, ihn ausführen (`checks …` als `bunx checks …`) und die geänderte Liste mitcommitten ([Automatische Prüfungen der Regeln](../../../docs/mitwirken.md#automatische-prüfungen-der-regeln)).

## 4. Übersprungenes melden

Ein grüner Lauf beweist nur, was gelaufen ist. Vitest nennt `skipped`; die Gründe stehen in der Tabelle unter „Tests“. Im Bericht und in der Beschreibung des Pull Requests: was lief, was übersprungen wurde und warum, und welche Prüfung nur die CI macht („lokal nicht geprüft, CI“).
