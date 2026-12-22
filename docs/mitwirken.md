---
title: "Mitwirken an Haben: Fehler melden, Doku, Code, Review"
description: >-
  Wie du bei Haben mitmachst: Fehler melden, Doku verbessern, testen oder Code beitragen. Dazu die Regeln
  für Pull Requests, die automatischen Prüfungen, Review und Merge.
---

# Mitwirken

**Programmieren musst du nicht.** Wissen zu Steuern und Buchhaltung hilft genauso viel.

<div class="grid cards" markdown>

- :material-bug-outline:{ .lg .middle } **Fehler melden**

    ---

    Etwas rechnet falsch oder hakt? Ein [Issue](#issues-schreiben) mit den Schritten genügt, Fragen gehen auf Discord oder in die Discussions.

- :material-book-edit-outline:{ .lg .middle } **Doku verbessern**

    ---

    Ein Satz stimmt nicht oder fehlt? Der Stift oben rechts auf jeder Seite öffnet sie auf GitHub zum Bearbeiten; als Titel genügt `Doku: was sich ändert`, den Rest übernehmen wir. Ein Issue genügt auch.

- :material-flask-outline:{ .lg .middle } **Neue Versionen testen**

    ---

    Release Candidates auf einer Testinstanz ausprobieren und melden, was auffällt ([Releases](releases.md)).

- :material-code-tags:{ .lg .middle } **Code beitragen**

    ---

    Eine Karte aus der Roadmap übernehmen und als Pull Request bauen, siehe [Dein erster Pull Request](#dein-erster-pull-request).

</div>

## Issues schreiben

Für neue Issues gibt es Formulare unter **Issues › New issue** (`.github/ISSUE_TEMPLATE/`), jedes mit nur einem Pflichtfeld; ein leeres Issue bleibt möglich. Was wohin gehört:

| Wohin | Wofür |
| --- | --- |
| [Discord](https://discord.gg/CT2GQytSYH) | Schnelle Hilfe und lockerer Austausch, etwa eine kurze Rückfrage zur Einrichtung. Flüchtig, nicht über Suchmaschinen auffindbar. |
| [GitHub Discussions](https://github.com/Speicherstadt/haben/discussions) | Fragen und Ideen, deren Antwort bleiben soll: durchsuchbar, verlinkbar, eine Antwort lässt sich als Lösung markieren. Dazu Ankündigungen und Meinungsbilder. |
| Issues | Bestätigte Fehler und konkrete Wünsche; sie kommen ins [Board](https://github.com/orgs/Speicherstadt/projects/3). Entschieden wird im Issue, auch über Ideen aus Discord oder Discussions. |

Stellt sich eine Frage als Fehler heraus, wird aus der Discussion ein Issue; ein Issue, das eigentlich eine Frage ist, wird zur Discussion.

> [!WARNING]
> Keine echten Belegdaten, Steuernummern, IBANs, Zugangsdaten oder Zertifikate, weder im Issue noch in Discussions oder auf Discord. Beispiele mit erfundenen Beträgen, Dateien nur anonymisiert.

- Ein Issue behandelt ein Thema und passt auf ein bis zwei Bildschirme; Quellcode steht als Link.
- Fachliche Aussagen belegt eine Quelle, kein Ratgeber; was unsicher ist oder die Steuerberatung entscheiden muss, steht ausdrücklich darin.
- Der Titel nennt das Ergebnis, nicht den Anlass.
- Agenten legen Issues nur auf Anweisung an und kennzeichnen sie; die Schritte stehen im Skill `issue-schreiben`.

??? info "Gliederung für größere Vorhaben"

    | Abschnitt | Inhalt |
    | --- | --- |
    | Anlass | Was soll möglich sein, und warum? Ein Alltagsbeispiel mit erfundenen Beträgen. Bei Fehlern: Schritte, erwartet und tatsächlich, Meldung im Wortlaut, Haben-Version. |
    | Stand in Haben | Was Haben heute tut, **auf dem aktuellen `main` geprüft**, mit Commit und Links auf Doku oder Code. Nicht aus dem Gedächtnis. |
    | Vorschlag | Was sich ändern soll, bei Bedarf in Stufen. Grenzen nennen: was ausdrücklich nicht dazugehört. |
    | Akzeptanzkriterien | Drei bis sechs prüfbare Punkte als `- [ ]`, zu denen ein Test oder ein Blick in die Oberfläche Ja oder Nein sagt. Bei Buchungen und Steuer: SKR03 und SKR04, Ist und Soll. |
    | Bezug | Verwandte Issues und Pull Requests, Karte im [Project „Roadmap Haben“](https://github.com/orgs/Speicherstadt/projects/3), Primärquellen mit Link (Gesetz, BMF-Schreiben, Formularanleitung, Formatbeschreibung), bei Fremdprogrammen die Hilfe-Seite. Quellen aus früheren Pull Requests dürfen mit Link auf den Pull Request übernommen werden. |

??? info "Labels"

    Beim Anlegen kommt der Typ als Label dazu: `fehler`, `wunsch`, `steuer`, `umzug`, `frage`, `technik`, `doku`. Fehlt er, ergänzt ihn `board-pflegen` zusammen mit Themen-Labels und dem Platz in der Roadmap, nach OK des Maintainers. Daneben gibt es:

    | Label | Bedeutung |
    | --- | --- |
    | `oberfläche` | Bedienung, Layout, Handy-Ansicht |
    | `buchung` | Konten, Buchungsabläufe, offene Posten, DATEV-Konten |
    | `schnittstelle` | REST-API, MCP, Connectoren, laufende Importe |
    | `technik` | Abhängigkeiten, CI, Werkzeuge fürs Projekt |
    | `doku` | Dokumentation (`docs/`, Website) |
    | `sammlung` | Sammel-Issue zum Nachverfolgen |
    | `einstieg` | Klein und abgegrenzt, gut für den Einstieg (siehe [Etwas übernehmen](#etwas-übernehmen)) |
    | `jahreswerte` | Befund des Workflows „Jahreswerte prüfen“ |

## Dein erster Pull Request

1. **Aufgabe übernehmen:** eine Karte aussuchen und im Issue `/übernehmen` kommentieren ([Etwas übernehmen](#etwas-übernehmen)).
2. **Branch anlegen:** mit Schreibrecht in `Speicherstadt/haben`, sonst im eigenen Fork ([Branches, Titel und Commits](#branches-titel-und-commits)).
3. **Bauen:** mit Tests, Doku und Aufräumen in den berührten Dateien ([Was in einen Pull Request gehört](#was-in-einen-pull-request-gehört)).
4. **Prüfen:** lint, typecheck, Tests und Build vor dem Push ([Prüfen vor dem Push](#prüfen-vor-dem-push)).
5. **Pull Request:** als Entwurf öffnen, dann Selbstprüfung und unabhängiges Review mitbringen ([Beiträge annehmen](#beiträge-annehmen), [Review](#review)); KI-Agenten sind willkommen ([Mit KI-Werkzeugen](#mit-ki-werkzeugen)).
6. **Merge:** per Squash bei grüner CI, durch einen Maintainer oder mit seiner Zustimmung ([Wer mergt was](#wer-mergt-was)).

## Etwas übernehmen

Aufgaben stehen im [Project „Roadmap Haben“](https://github.com/orgs/Speicherstadt/projects/3).

1. **Aussuchen:** eine Karte aus „Geplant“, möglichst von oben.
    - Die Reihenfolge im Board ist unsere Priorität: Was oben steht, brauchen die Nutzer am dringendsten, oder es blockiert anderes, etwa die Jahreswerte vor dem Jahreswechsel.
    - Reizt dich eine Karte weiter unten, nimm sie gern; ein kurzer Satz im Issue, warum, hilft beim Planen.
    - Für den Einstieg eignen sich Karten mit Aufwand „S“ und Issues mit dem Label [`einstieg`](https://github.com/Speicherstadt/haben/issues?q=is%3Aopen+label%3Aeinstieg).
    - Ein Entwurf ohne Issue bekommt zuerst ein Issue; bei Karten aus „Später“ den Umfang am besten erst kurz im Issue klären.
2. **Übernehmen:** im Issue eine Zeile `/übernehmen` kommentieren, gern mit einem kurzen Plan darunter.
    - Der Workflow „Übernehmen“ (`.github/workflows/uebernehmen.yml`) weist dir das Issue zu, schiebt die Karte nach „In Arbeit“ und bestätigt es im Issue. Schreibrecht brauchst du dafür nicht.
    - Er lehnt mit Begründung ab, wenn das Issue schon vergeben ist, noch keine Karte hat oder die Karte schon in „Im nächsten Release“ oder „Erledigt“ steht. Eine Karte in „In Arbeit“ ohne Zuweisung, etwa weil ein Pull Request sie vorgezogen hat, lässt sich übernehmen.
    - Wie viele Karten jemand übernimmt, ist nicht begrenzt.
3. **Nachfragen und Freigeben:** Kommt 14 Tage lang weder ein Pull Request mit `Refs` oder `Umgesetzt` noch ein Kommentar von dir, fragt der Workflow im Issue nach. Kommt danach sieben Tage nichts, hebt er die Zuweisung auf, und die Karte geht zurück nach „Geplant“. Wer aufhören will, kommentiert `/freigeben`; ein Maintainer kann eine Zuweisung jederzeit von Hand ändern, etwa wenn der Plan nicht passt.
4. **Bauen:** wie im Folgenden beschrieben, mit `Umgesetzt #…` in der Beschreibung und vor „Ready for review“ mit der [Selbstprüfung](#beiträge-annehmen). Ein früher Entwurf als Pull Request hilft, wenn du unsicher bist, ob der Weg passt.

## Branches, Titel und Commits

- **Branch:** Wer Schreibrecht hat, legt den Branch direkt in `Speicherstadt/haben` an, alle anderen in ihrem Fork.
    - Direkt auf `main` wird nicht gepusht, außer zur Reparatur eines roten `main` ([Wer mergt was](#wer-mergt-was)).
    - Vor jedem Push prüfen, ob der Pull Request des Branches noch offen ist; ist er gemergt, neu von `origin/main` und ein neuer Pull Request.
    - Force-Push nur mit `--force-with-lease` auf den eigenen Branch nach einem Merge.
- **Entwurf:** Ein Pull Request bleibt Entwurf, solange noch an ihm gearbeitet wird; die CI startet erst mit „Ready for review“.
    - Danach belegt jeder Push alle Jobs neu, und die Runner teilt sich die ganze Organisation: Commits sammeln und gemeinsam pushen, auch im Review (die Fixes einer Runde mit einem Push).
    - Für größere Nacharbeit setzt der Autor zurück auf Entwurf (`gh pr ready --undo`).
    - Bei reinen Markdown-Änderungen genügt der Doku-Build. Ausgenommen sind gelöschte oder verschobene Dateien und alle Dateien unter `apps/web/drizzle/`. Der Job `changes` in `ci.yml` wählt für jeden Pull Request die passenden Prüfungen aus, darunter `container`, `dev-compose`, `e2e-sso` und `e2e-webkit`.
    - Auf `main` laufen die Prüfungen der E-Rechnung und der Images für Nutzer ebenso nur bei passenden Änderungen, ein neuer Merge bricht den Lauf des vorigen ab; nachts und vor jedem Release läuft die Vollprüfung (`ci-voll.yml`).
- **Titel:** `Bereich: was sich ändert (#Issue)`, etwa „Belege: eigene Ausgangsrechnung beim Upload erkennen (#104)“.
    - Die Nummer nur, falls es ein Issue gibt. Jede Nummer aus `Umgesetzt #…` gehört hinein; bei `Refs #…` nur, wenn es ein Issue ist und kein anderer Pull Request.
    - Der Bereich ist ein bis drei Wörter, groß geschrieben (klein nur bei Namen wie „sevDesk“), ohne Punkt am Ende (siehe [Automatische Prüfungen der Regeln](#automatische-prüfungen-der-regeln)).
    - Pull Requests werden per Squash gemergt; der Titel wird der Commit auf `main`. Der Workflow „PR-Regeln“ prüft das, auch für Entwürfe; Pull Requests von Bots wie Renovate behalten ihre eigenen Titel.
- **Beschreibung:** Beim Squash wird sie die Nachricht des Commits auf `main` (Einstellung `PR_BODY`) und bleibt so in der Historie.
    - Sie muss deshalb bis zum Merge zum Stand passen: Ändert ein weiterer Push, was der Pull Request tut oder wie er geprüft wurde, ändert sie sich mit, auch nach Fixes aus dem Review und nach einem Rebase.
    - Sie nennt alles, was der Pull Request ändert, und beschreibt das Ergebnis, nicht den Weg dorthin; Zwischenstände und Antworten auf Reviews gehören in Kommentare.
- **Hinweis für das Release:** Muss jemand beim Update etwas wissen oder tun (geändertes Verhalten, eine Schnittstelle, Doppelte bei einem erneuten Import), steht das in der Beschreibung unter der Überschrift `## Für das Release`, vor der Kennzeichnung „🤖 Generated with …“. Das Release setzt diese Abschnitte über die Liste der Änderungen; was Nutzer dauerhaft wissen müssen, steht zusätzlich in der Doku.
- **Issues in der Beschreibung:** `Umgesetzt #…`, wenn der Pull Request das Issue fertig macht, sonst `Refs #…` (ein Teil).
    - Hält der Pull Request nur etwas zu einem Issue fest, ohne daran zu arbeiten (etwa eine Entscheidung in `roadmap.md`), steht `#…` ohne Stichwort; mit `Refs` schöbe das Board die Karte nach „In Arbeit“.
    - Mehrere gehen als Liste: `Umgesetzt #12, #13`. Kommt ein Issue in mehreren Pull Requests, trägt der letzte Teil `Umgesetzt`; sonst bleibt das Issue nach dem Release offen.
    - Wird `Refs #…` erst nach dem Merge zu `Umgesetzt #…`, zählt das Release es trotzdem, aber nur für ein Issue, das schon beim Merge mit `Refs` dastand.
    - Nie `Closes` oder `Fixes`: GitHub schlösse das Issue schon beim Merge, die Nutzer haben es aber erst mit dem Release; „PR-Regeln“ meldet es als Fehler.
- **Commits im Pull Request:** gern im Stil von [Conventional Commits](https://www.conventionalcommits.org/de/) auf Deutsch, etwa `fix(belege): Fremdwährung in der Rechnungswährung vergleichen` (Empfehlung, keine Prüfung).

### Vom Issue zum Release

Das [Project „Roadmap Haben“](https://github.com/orgs/Speicherstadt/projects/3) zieht die Karte mit (Workflows „Board“ und „Übernehmen“, `scripts/board/`), nie zurück:

| Ereignis | Karte |
| --- | --- |
| Issue zugewiesen oder Pull Request mit `Refs` oder `Umgesetzt` geöffnet | „In Arbeit“ |
| Pull Request mit `Umgesetzt` gemergt | „Im nächsten Release“ |
| Eine fertige Version (kein Release Candidate) schließt diese Issues mit Link auf das Release (Job `issues-schliessen` in `release.yml`) | „Erledigt“ |

- Fehlt danach etwas, kommt es in ein neues Issue mit Verweis auf das alte.
- Die Workflows brauchen das Secret `PROJECT_TOKEN` (klassisches Token mit Scope `project`). Ein anderes Repository mit eigenem Board setzt dessen Nummer als Variable `BOARD_NUMMER` (am Repository, nicht an der Organisation); Haben braucht sie nicht.
- Was die Automatik nicht sieht, also neue Issues einordnen, offene Gespräche und Übernahme-Wünsche finden und aufräumen, erledigt der Skill [`board-pflegen`](https://github.com/Speicherstadt/haben/blob/main/.agents/skills/board-pflegen/SKILL.md); jedes Issue bekommt dabei einen kurzen Kommentar mit dem Ergebnis.

## Was in einen Pull Request gehört

- **Ein Thema:** Ein Pull Request trägt nur seine eigenen Commits.
- **Aufräumen (Pfadfinder-Regel):** Was beim Arbeiten in den berührten Dateien auffällt, etwa ein wackeliger Test, eine zu lange Funktion, toter Code oder ein unnötig verschachtelter Abschnitt, wird im selben Pull Request mit verbessert und in der Beschreibung unter „Aufgeräumt“ genannt.
    - Das Verhalten ändert sich dabei nicht, die Tests zeigen es; ein wackeliger Test wird an der Ursache behoben, nicht abgeschwächt.
    - Nicht über die berührten Dateien hinaus. Bestehende Migrationen, versiegelte Spalten und GoBD-Sperren sind kein Aufräumen (nie ändern, `CLAUDE.md`, Never); in fachlich heiklen Dateien gilt auch das Aufräumen als heikel ([Wer mergt was](#wer-mergt-was)).
- **Tests für das, was sich ändert:** Vitest für Logik, Postgres-Integrationstests neben dem Modul, Playwright in `apps/web/e2e/` für das, was ein Nutzer anklickt. Ein Bugfix beginnt mit einem Test, der fehlschlägt.
    - Änderungen an Buchungen oder Steuerberechnung mit Testfällen für SKR03 und SKR04 sowie Ist und Soll: Jede der vier Angaben kommt in einem Fall vor, das volle Kreuzprodukt mit weiteren Varianten nur, wo sich der Weg durch den Code dabei unterscheidet.
    - Ein Fall gegen Postgres kostet bei jedem Lauf der CI rund eine Sekunde; was ohne Datenbank geht (Konten, Beträge, Fristen), wird ohne Datenbank getestet.
- **Doku:** die Seite in `docs/`, die das Verhalten beschreibt, im selben Pull Request, kurz und für Menschen; Schritte für Agenten gehören in einen Skill, Interna eines Skripts in seine Kommentare (siehe [Befehle](entwicklung.md#befehle), „Kurz halten“). Das README nur, wenn ein Bereich dazukommt oder wegfällt oder seine einzeilige Beschreibung nicht mehr passt; die Tabellenzeile dort bleibt kurz.
- **Schema:** Änderungen mit erzeugter Migration; Trigger in einer eigenen SQL-Migration.
- **Texte in der Oberfläche** auf Deutsch.
- **Aussehen:** Screenshots vorher und nachher in der Beschreibung, hell und dunkel, wo es darauf ankommt auch am Handy; die Bilder für „vorher“ entstehen vor der ersten Änderung.
    - Wer in [`Speicherstadt/haben-bilder`](https://github.com/Speicherstadt/haben-bilder) schreiben darf (Maintainer, Collaborators), legt sie dort ab, je Pull Request ein Ordner `pr-<n>/`; alle anderen hängen sie als Anhang an, nie als Branch im Haupt-Repository (Skill [`pr-screenshots`](https://github.com/Speicherstadt/haben/blob/main/.agents/skills/pr-screenshots/SKILL.md)).
    - Die Bilder in README und Doku erneuert danach [Update screenshots](entwicklung.md#bilder-für-readme-und-doku).

## Prüfen vor dem Push

Lokal wird in zwei Stufen geprüft; die volle Suite samt allen Ende-zu-Ende-Tests prüft die CI vor jedem Merge. Ohne Bun auf dem Rechner siehe [Prüfungen ohne Bun auf dem Rechner](entwicklung.md#prüfungen-ohne-bun-auf-dem-rechner).

**Einmal je Pull Request, vor dem ersten Push:**

```sh
bun run lint
bun run typecheck
TEST_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_test bun run test
bun run build
E2E_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_e2e bun run e2e <datei>   # nur neue und berührte Spec-Dateien; ohne Browser von Playwright nur in der CI
zensical build --strict && python scripts/doku-listen/haben_doku_listen.py site  # wenn docs/ oder mkdocs.yml geändert sind
```

**Bei jedem weiteren Push** (Nachbessern, Fixes aus dem Review) `lint` und `typecheck`, dazu nur die Tests, die die neuen Commits treffen:

- neue und geänderte Tests, `vitest related` mit den geänderten Dateien ([Tests](entwicklung.md#tests)), die Spec-Dateien der berührten Seiten, der Doku-Build bei Änderungen in `docs/`;
- wählt `vitest related` fast die ganze Suite (etwa bei einer Änderung in `packages/core`), reichen die Tests neben der geänderten Datei und die ihrer direkten Aufrufer;
- nach einem Rebase ohne Konflikt reichen `lint` und `typecheck`, mit Konflikt kommen die Tests der Dateien mit Konflikt dazu;
- ist die CI rot, nur die fehlgeschlagenen Tests ([Review](#review), Punkt 5).

Die ganze Vitest-Suite läuft lokal kein zweites Mal, alle Ende-zu-Ende-Tests laufen nie lokal: Parallele Sessions lasten sonst den Rechner aus, und die CI prüft jeden Stand, der nicht Entwurf ist. Was übersprungen wurde oder nur die CI prüft, gehört in die Beschreibung des Pull Requests.

> [!CAUTION]
> Beide Datenbanken leeren die Tests (siehe [Tests](entwicklung.md#tests)). Nie auf einen Server mit echten Daten zeigen lassen.

## Automatische Prüfungen der Regeln

Was sich sicher entscheiden lässt, prüft ein Skript; was nicht, erscheint als Hinweis.

- **Vor dem Push** prüft die [Werkbank](https://github.com/Speicherstadt/werkbank#entwicklung) auf dem Stand aus `.github/workflows/pr-regeln.yml` mit `bun ../werkbank/werkzeug/pr-regeln/pruefen.ts --titel "…" --beschreibung <datei>` die PR-Regeln lokal in unter einer Sekunde. Der Workflow prüft zusätzlich die Skills mit `werkzeug/skills/pruefen.ts`. Die PR-Regeln vergleichen den Branch mit `origin/main` (`--basis` für einen anderen Stand). Den Hinweis auf Selbstprüfung und Review gibt es nur im Workflow.
- **Im Pull Request** steht, was „PR-Regeln“ meldet, als ein Kommentar, bei jedem Push aktualisiert (Workflow „PR-Regeln Kommentar“; er startet aus der Fassung auf `main`, eine Änderung an ihm wirkt also erst nach dem Merge).
- **`checks`** ist das gemeinsame Paket [`@firsttris/checks`](https://github.com/firsttris/workflows#checks), eingestellt in `checks.json`. Nennt `bun run lint` einen Befehl mit `--clean` (`.checks/large-files.txt`, `.checks/let.txt`) oder `--aufraeumen` (`altstellen.json`), läuft er im selben Pull Request, und die geänderte Liste wird mitcommittet.
- Nach dem Aufteilen von Komponenten aktualisiert `bunx checks props --clean` die Liste in `.checks/props.txt`.

??? info "Alle Regeln, die ein Skript prüft"

    | Regel | Prüfung | Wirkung |
    | --- | --- | --- |
    | Module nur über `index.ts` importieren | `scripts/modulgrenzen/` in `bun run lint` | Fehler |
    | Ein Modul importiert nur Module, die in `scripts/modulgrenzen/schichten.ts` vor ihm stehen, außer den Ausnahmen dort | `scripts/modulgrenzen/` in `bun run lint` | Fehler |
    | Pakete importieren nichts aus `apps/` | `scripts/modulgrenzen/` in `bun run lint` | Fehler |
    | Jede Seite in `e2e/seiten.spec.ts` und `e2e/barrierefreiheit.spec.ts`, außer den Ausnahmen in `.checks/pages.txt` | `checks pages` in `bun run lint` | Fehler |
    | Höchstens 400 Zeilen je Datei, außer den alten in `.checks/large-files.txt`: TypeScript unter `src/` und `scripts/` ohne Tests, CSS unter `apps/*/src/`, die Typst-Vorlagen ohne die eingefrorenen in `kompatibel/` | `checks file-size` in `bun run lint` | Fehler |
    | `padding*`, `margin*`, `gap`, `row-gap` und `column-gap` in `apps/web/src/**/*.css` und in `style={…}` der TSX-Dateien auf dem 4px-Raster ([DESIGN.md](https://github.com/Speicherstadt/haben/blob/main/DESIGN.md#schrift-und-abstände)), außer den alten Stellen in `scripts/raster/altstellen.json` | `scripts/raster/` in `bun run lint` | Fehler |
    | Kein `let` in `.ts`, `.tsx`, `.js` und `.mjs` ohne Tests ([Konventionen](entwicklung.md#konventionen), „Funktional statt objektorientiert“), außer den alten Stellen in `.checks/let.txt` und denen mit `// let: <Grund>` direkt darüber | `checks let` in `bun run lint` | Fehler |
    | Außerhalb von `packages/core` rechnet niemand ein Jahr aus einem Datum oder seine Grenzen selbst, sondern ruft die Funktionen in `packages/core/src/wirtschaftsjahr.ts` auf ([#701](https://github.com/Speicherstadt/haben/issues/701)): in den TS- und TSX-Dateien unter `apps/` und `packages/` außer `packages/core` und Tests kein `${jahr}-01-01` oder `${jahr}-12-31`, kein `.slice(0, 4)` (auf jedem Wert, nicht nur auf Datumsfeldern), kein `getFullYear()` oder `getUTCFullYear()` und kein SQL mit `extract(year …)` oder `date_part('year', …)`, außer den Ausnahmen in `scripts/jahresbezug/altstellen.json`, jede mit einem Kommentar an der Stelle (`// Kalenderjahr: …` oder `// Kein Buchungsjahr: …`) | `scripts/jahresbezug/` in `bun run lint` | Fehler |
    | Höchstens 80 Zeilen je Funktion ohne Leerzeilen, außer in Tests | Biome-Regel `noExcessiveLinesPerFunction` im Editor und in `bun run lint` | Hinweis |
    | Formularfelder über `Field`, mehrere Eingaben unter einem Namen über `FieldGroup`, kein eigenes Element mit der Klasse `field` | `scripts/felder/` (Biome-Regel) in `bun run lint`; dazu die Prüfung `fieldsOffComponent` im Test „Ohne axe-Verstöße (WCAG 2.2 AA), Felder und Kontrollkästchen“ in `e2e/barrierefreiheit.spec.ts` | Fehler |
    | Auswahllisten über `Field`, kein `<select>` außerhalb | `scripts/felder/keine-nackte-auswahl.grit` (Biome-Regel) in `bun run lint`; Ausnahmen mit `// biome-ignore lint/plugin: Grund` | Fehler |
    | Jedes `<form>` mit `noValidate`, damit der Browser keine eigene Prüfblase zeigt ([DESIGN.md](https://github.com/Speicherstadt/haben/blob/main/DESIGN.md#gesperrte-knöpfe)) | `scripts/felder/kein-form-ohne-novalidate.grit` (Biome-Regel) in `bun run lint` | Fehler |
    | Breite Tabellen (`.report-table` ohne `stack-table`) über `ScrollTable` oder in einer `ScrollBox`, `.data-table` nur in einer `ScrollBox`, kein eigenes `.table-scroll` ([DESIGN.md](https://github.com/Speicherstadt/haben/blob/main/DESIGN.md#barrierefreiheit)) | `scripts/tabellen/keine-nackte-tabelle.grit` (Biome-Regel) in `bun run lint`; Ausnahmen mit `// biome-ignore lint/plugin: Grund` | Fehler |
    | Karten (`card`) ohne eigene Breite im `style` ([DESIGN.md](https://github.com/Speicherstadt/haben/blob/main/DESIGN.md#seitenbreite)) | `scripts/karten/keine-eigene-breite.grit` (Biome-Regel) in `bun run lint`; Ausnahmen mit `// biome-ignore lint/plugin: Grund` | Fehler |
    | Links in einen neuen Tab nur über `NewTabLink`, kein eigenes `target="_blank"` ([DESIGN.md](https://github.com/Speicherstadt/haben/blob/main/DESIGN.md#barrierefreiheit)) | `scripts/links/neuer-tab-nur-ueber-baustein.grit` (Biome-Regel) in `bun run lint` | Fehler |
    | Kein `as Cents`, `as BasisPoints`, `as Millis` oder `as Prozent` ([Einheit im Typ](entwicklung.md#konventionen)) | `scripts/einheiten/kein-as-einheit.grit` (Biome-Regel) in `bun run lint` | Fehler |
    | Jede Spalte vom Typ `Cents` ist `bigint` mit `mode: "number"` ([Einheit im Typ](entwicklung.md#konventionen)) | `scripts/einheiten/pruefen.ts` in `bun run lint` | Fehler |
    | Kein natives Aufklappen: `<details>` nur in `EinklappAbschnitt`, kein Dreieck (`▶`, `▸`, `▾` …) in TSX-Dateien ([DESIGN.md](https://github.com/Speicherstadt/haben/blob/main/DESIGN.md#aufklappen)), außer den alten Stellen in `scripts/aufklappen/altstellen.json` | `scripts/aufklappen/` in `bun run lint` | Fehler |
    | Kein `waitForTimeout` in Playwright-Tests ([Ende-zu-Ende-Tests](entwicklung.md#ende-zu-ende-tests-mit-playwright)) | `scripts/warten/keine-feste-wartezeit.grit` (Biome-Regel) in `bun run lint` | Fehler |
    | Dateien aus dem Formular einer Server Function über `formDateien`, nicht über `getAll` mit Filter auf `File` ([Dateiablage](architektur.md#dateiablage)) | `scripts/uploads/dateien-ueber-formdateien.grit` (Biome-Regel) in `bun run lint` | Fehler |
    | Kein `void` vor einer Abfrage über `db` oder `tx` ([Server, Module und Abfragen](entwicklung.md#server-module-und-abfragen)) | `scripts/abfragen/kein-void-vor-abfrage.grit` (Biome-Regel) in `bun run lint` | Fehler |
    | Alte große Datei wächst um 20 Zeilen oder mehr (außer `schema.ts`) | PR-Regeln der Werkbank | Hinweis |
    | Eine Komponente überschreitet die [Richtgröße für Props](entwicklung.md#oberfläche-und-belegvorlagen) neu oder wächst darüber hinaus | `checks pr` in der CI | Hinweis |
    | Funktion über 80 Zeilen neu oder gewachsen, außer in Tests | PR-Regeln der Werkbank, gezählt wie die Biome-Regel | Hinweis |
    | Seite unter `docs/` wächst über 8.000 Wörter oder darüber um 300 und mehr ([Seiten der Doku](entwicklung.md#befehle)) | PR-Regeln der Werkbank | Hinweis |
    | Absatz oder Listenpunkt unter `docs/` (ohne ADRs) mit mehr als 100 Wörtern, neu oder geändert ([Befehle](entwicklung.md#befehle), „Kurz halten“) | PR-Regeln der Werkbank | Hinweis |
    | Titel `Bereich: was sich ändert`, `(#Issue)` für jedes Issue aus `Umgesetzt` (fehlt eins aus `Refs`: Hinweis) | PR-Regeln der Werkbank | Fehler |
    | Issues mit `Umgesetzt #…` oder `Refs #…`, nicht `Closes` oder `Fixes` | PR-Regeln der Werkbank | Fehler |
    | Doku zum geänderten Verhalten | PR-Regeln der Werkbank: Code unter `apps/web/src`, `apps/firmenportal/src` oder `packages/*/src` ohne Änderung in `docs/` | Hinweis |
    | Bugfix beginnt mit einem Test | PR-Regeln der Werkbank: `fix`-Commit ohne geänderten Test | Hinweis |
    | Selbstprüfung und unabhängiges Review mitbringen ([Beiträge annehmen](#beiträge-annehmen)) | PR-Regeln der Werkbank: Pull Request außerhalb des Entwurfs von jemandem ohne Schreibrecht, nennt `tdd-review` für Code, `doku-pruefen` für Markdown (`docs/`, `mkdocs.yml`, `LICENSE`), bei beidem beide | Hinweis |
    | Neue Abhängigkeit nur mit Begründung ([Konventionen](entwicklung.md#konventionen), „Wenige Abhängigkeiten“) | PR-Regeln der Werkbank: neues Paket in einer `package.json` (auch von `devDependencies` nach `dependencies`); ohne den Paketnamen unter `## Neue Abhängigkeiten` in der Beschreibung Fehler | Hinweis, ohne Begründung Fehler |
    | Änderungen an Workflows, Containerdefinitionen oder neue Pakete | PR-Regeln der Werkbank erinnern an die unabhängige Sicherheitsprüfung | Hinweis |
    | Fachlich heikle Pfade: Merge erst nach „OK“ des Maintainers ([Wer mergt was](#wer-mergt-was)) | PR-Regeln der Werkbank: `heikel` und `heiklePakete` in `.github/werkbank.json` | Hinweis |
    | Skills: Beschreibung höchstens 320 Zeichen, Hauptteil höchstens 1.500 Wörter (außer erzeugten), jede Datei unter `references/` in `SKILL.md` genannt und vorhanden; `CLAUDE.md` und `AGENTS.md` höchstens 10.000 Zeichen, jeder Skill in `AGENTS.md` genannt ([Befehle](entwicklung.md#befehle), „Skills“) | `scripts/skills/` in `bun run lint` | Fehler |
    | Jedes Feld der Belegvorlagen im Feldvertrag, mit Beschreibung | `layout-schema.test.ts` in `bun run test` | Fehler |
    | Kein Feld einer Version fällt weg, wird umbenannt oder wechselt den Typ | `layout-schema.test.ts` gegen `layout-schema.v<n>.json` | Fehler |
    | Alte Layouts ergeben mit heutigen Daten ein PDF | `layout-kompatibel.test.ts` mit `templates/kompatibel/` | Fehler |
    | Skill `belegvorlage` und Feldtabellen aktuell | `layout-anleitung.test.ts` | Fehler |
    | Eyebrow der Menüseiten ist `menueGruppe(…)`, nicht von Hand getippt | `menue-gruppe.test.ts` in `bun run test` | Fehler |
    | Doku baut ohne Warnung | Workflow „Docs“ auch im Pull Request | Fehler |
    | Jede Seite in `docs/` mit `description:` im Front Matter | Workflow „Docs“ (`docs.yml`) | Fehler |
    | Leerzeile vor jeder Liste in `docs/` ([Seiten der Doku](entwicklung.md#befehle), „Listen“) | `scripts/doku-listen/` im Workflow „Docs“ | Fehler |
    | Jede versiegelte, nur anhängbare oder gegen Löschen gesperrte Tabelle und jede, deren Löschen das Audit-Log aufzeichnet, hat einen Trigger vor `TRUNCATE` | `apps/web/src/server/db/truncate.test.ts` in `bun run test` (mit Postgres) | Fehler |
    | Jede nur anhängbare Tabelle hat ein Siegel oder steht mit Audit-Trigger in `haben_audited_append_only_tables()` | `apps/web/src/server/modules/auswertungen/integrity-anhaengbar.test.ts` in `bun run test` (mit Postgres) | Fehler |

    Wie die Prüfungen im Einzelnen entscheiden und wo sie nicht hinsehen, steht in den Kommentaren der Skripte und des Pakets.

### Wenn eine Prüfung anschlägt

Titel, Issue-Verweise, Dateigröße, 4px-Raster, Jahresbezug und Selbstprüfung sagen in der Meldung selbst, was zu tun ist. Sonst:

| Meldung | Was tun |
| --- | --- |
| Modulgrenzen | Den fehlenden Namen in der `index.ts` des anderen Moduls ergänzen. Steht das andere Modul höher, gehört der Code meist woanders hin ([Module im Server](architektur.md#module-im-server)); was ein Paket aus `apps/` braucht, in das Paket verschieben. |
| Seitenabdeckung | Die neue Seite in beide Spec-Dateien aufnehmen, nicht in `.checks/pages.txt`; dort stehen nur Seiten mit Grund (`<spec> <seite> <grund>`), etwa reine Weiterleitungen. Wer eine mit `open` markierte Seite in die Spec aufnimmt, streicht ihre Zeile. |
| Funktionslänge | Eine neue oder über 80 Zeilen gewachsene Funktion vor dem Merge teilen: Ein Teil kommt in eine eigene Funktion mit Namen; wächst eine schon lange, kommt das Neue in eine eigene. Ein Grund in der Beschreibung reicht hier nicht. Ältere lange Funktionen in den berührten Dateien teilt der Pull Request gleich mit, wo es ohne großen Umbau geht (Pfadfinder-Regel); Pflicht ist das nicht. |
| Felder und Auswahllisten | Das Feld in `Field` setzen, mehrere Eingaben unter einem Namen in `FieldGroup`. Eine bewusst allein stehende Liste bekommt `// biome-ignore lint/plugin: Grund`. |
| Alte große Datei wächst, Doku-Seite zu lang, Code ohne Doku, Fix ohne Test | Beheben, oder der Grund steht in der Beschreibung (bleibt in der Datei, weil …; Refactor ohne neues Verhalten; Fix an nichts Testbarem wie der CI). |

## Mit KI-Werkzeugen

Mit KI-Agenten zu arbeiten ist ausdrücklich in Ordnung; ein großer Teil von Haben ist so entstanden. Der Transparenz halber wird es gekennzeichnet, mehr nicht:

- im Commit mit einer Zeile `Co-Authored-By: <Werkzeug oder Modell> <Adresse>`, wie sie die Werkzeuge meist selbst setzen;
- in der Beschreibung des Pull Requests mit einer Zeile wie „🤖 Generated with <Werkzeug>“.

Das ändert nichts am Review. Verantwortlich für den Inhalt bleibt, wer den Pull Request einreicht. Weitere Angaben, etwa ein Link zur Session, sind erlaubt, aber nicht nötig.

Die Regeln für Agenten stehen in [`AGENTS.md`](https://github.com/Speicherstadt/haben/blob/main/AGENTS.md) und [`CLAUDE.md`](https://github.com/Speicherstadt/haben/blob/main/CLAUDE.md), die Schritte in den Skills unter `.agents/skills/` (`.claude/skills` verweist dorthin). Skills aus der [Werkbank](https://github.com/Speicherstadt/werkbank) nennt `.agents/skills/.werkbank.json`; Änderungen daran gehören in die Werkbank, Haben-spezifische Ergänzungen liegen optional in `projekt.md` neben `SKILL.md` und bleiben beim Sync erhalten.

<a id="leitplanken-für-agenten"></a>Warum dem Ergebnis trotzdem zu trauen ist und wie der Ablauf an einem Beispiel aussieht, steht unter [Agentic Engineering](agentic-engineering.md#leitplanken-für-agenten).

## Für Maintainer: prüfen und mergen

### Beiträge annehmen

Bevor ein Pull Request ins [Review](#review) geht, egal von wem, beantwortet ein Maintainer oder Collaborator, der ihn nicht geschrieben hat, vier Fragen. Ein Befund braucht hier keinen roten Test, aber einen Beleg: eine Stelle im Diff, einen Satz aus der Quelle oder eine Regel.

1. **Wollen wir das?**
    - Es passt zu Haben (Buchhaltung für Freiberufler und kleine GmbHs, nichts aus [Bewusst nicht](roadmap.md#bewusst-nicht), nichts, was ohne Zertifizierung nicht geht) und hat ein Issue, am besten eine zugewiesene Karte ([Etwas übernehmen](#etwas-übernehmen)); ohne Issue entscheidet der Maintainer zuerst, ob er die Änderung will.
    - Es gibt sie noch nicht, und sie wurde nicht mit Grund abgelehnt.
    - Der Nutzen ist größer als die dauerhafte Last: Jede Einstellung, Abhängigkeit, Tabelle, externe Verbindung und jeder Sonderfall muss gepflegt werden, eine Migration bleibt für immer; eine neue Abhängigkeit braucht eine zur AGPL-3.0 passende Lizenz und Pflege.
    - Ein Thema je Pull Request; vorhandene Daten bleiben beim Update richtig, geänderte Schnittstellen nennt die Beschreibung; jedes Akzeptanzkriterium ist erfüllt, sonst `Refs #…`.
2. **Nach den Quellen gebaut und fachlich richtig?**
    - Jedes fachliche Detail steht mit Primärquelle im Kommentar und in der Commit-Nachricht ([Konventionen](entwicklung.md#konventionen)).
    - Wer prüft, liest die Quelle selbst, für SKR03 und SKR04, Ist und Soll, Einzelunternehmen und GmbH und den richtigen Rechtsstand, und rechnet einen typischen und einen Randfall gegen die Erwartungen der Tests nach: Ein Test mit derselben falschen Annahme wie der Code ist trotzdem grün.
    - Was die Quelle nicht eindeutig entscheidet, bleibt eine offene Frage. In voller Tiefe gilt das, wo sich ändern kann, was gebucht, versteuert, gemeldet oder festgeschrieben wird.
3. **Die einfachste und beste Lösung?**
    - Jeder Teil des Diffs dient einem Akzeptanzkriterium oder ist Aufräumen nach der Pfadfinder-Regel; keine Abstraktion mit einem Nutzer, keine Einstellung auf Vorrat, keine zweite Lösung für ein gelöstes Problem.
    - Wer den Verlauf des Autors nicht kennt, versteht den Code in einem Durchgang. Eine Regel für alle Wege steht an der Stelle, durch die alle laufen. Befund ist das, wenn sich die einfachere Lösung oder die gemeinsame Stelle konkret benennen lässt.
    - Wäre ein anderer Weg besser, auch wenn er nicht kürzer ist? Er nutzt, was es in Haben schon gibt (Funktion, Komponente, Muster), behebt die Ursache statt einer Stelle, an der sie sich zeigt, und bedenkt die Randfälle und die Bedienung, die Nutzer erwarten. Befund ist auch das nur mit konkret benanntem Weg; ohne Beleg ist es ein Vorschlag.
    - Ersetzt ein Fix oder Umbau einen Weg, fällt der alte weg. Eine Weiche, ein Alias oder ein Rückfall für den alten Weg braucht einen benannten Grund: eine Schnittstelle, auf die sich jemand verlässt (REST-API, MCP, Exporte, Feldvertrag der Belegvorlagen), vorhandene Daten beim Update oder eine Sicherheitsgrenze. Ein Test, der den alten Weg prüft, ist kein solcher Grund.
4. **Nach unseren Regeln?** [Konventionen](entwicklung.md#konventionen), diese Seite und [`DESIGN.md`](https://github.com/Speicherstadt/haben/blob/main/DESIGN.md). Was ein Skript prüft, meldet „PR-Regeln“; der Rest von Hand.

**Selbstprüfung:**

- Beitragende beantworten die vier Fragen vor „Ready for review“ selbst, in einem frischen Agenten oder durch jemand anderen, bessern nach und posten das Ergebnis mit Belegen und offenen Fragen als Kommentar.
- Sie läuft einmal; was danach nachgebessert wird, kommt als Nachtrag mit den Commits in denselben Kommentar. Eine neue braucht erst ein geänderter Umfang oder Ansatz.
- Danach bringen Beitragende auch das unabhängige [Review](#review) mit, durch jemand anderen oder einen frischen Agenten (Punkt 1).
- Dann prüft der Maintainer die Selbstprüfung nur nach und reviewt nicht noch einmal. Ob die Änderung gewollt ist und ob es einen besseren Weg gibt (Frage 3), entscheidet er weiter selbst; bei fachlich heiklen Änderungen liest er mindestens eine Quelle selbst und rechnet einen Fall gegen.
- Bei Beitragenden ohne Schreibrecht prüfen wir erst, wenn beides vorliegt und bis zu ihrem letzten Commit reicht; sonst bitten wir einmal im Pull Request darum. Was sie auf unsere Befunde hin nachbessern, prüfen wir selbst.
- Ändert ein Pull Request nur Werte in Datendateien unter `test-fixtures/` (CSV, JSON, XML) und sonst nichts, auch keine Skripte dort, genügen ein unabhängiges Review und ein Blick des Maintainers auf den Diff.

**Ergebnis:**

- Nicht gewollt oder offene Grundsatzfrage: Der Maintainer entscheidet, ein grundsätzlich abgelehntes Thema kommt nach [Bewusst nicht](roadmap.md#bewusst-nicht).
- Gewollt, aber unvollständig: Kleinigkeiten ergänzen wir selbst; fehlt mehr, darf der Beitragende zwei Tage lang selbst nachbessern, danach machen wir es fertig.
- Dann Review und Merge bei grüner CI; fachlich heikle Änderungen (auch Migrationen auf bestehenden Daten) erst nach einem „OK“ des Maintainers auf eine kurze Zusammenfassung mit Quelle und Gegenrechnung.

Rückmeldungen folgen dem [Verhaltenskodex](https://github.com/Speicherstadt/haben/blob/main/CODE_OF_CONDUCT.md) und trennen, was vor dem Merge nötig ist, von Vorschlägen. Mit Claude Code führt der Skill `beitrag-pruefen` durch. Alle offenen Pull Requests nacheinander, vom einfachsten Merge an, arbeitet der Skill `prs-abarbeiten` ab.

### Review

Jeder Pull Request mit Code bekommt vor dem Merge ein unabhängiges **TDD-Review**, jeder mit Markdown eine [Doku-Prüfung](#doku-prüfung); ändert er beides, laufen beide nebeneinander, von zwei Prüfern. Berührt der Code Eingänge von außen, Rechte, Geheimnisse, neue Abhängigkeiten, Workflows oder Container, prüft parallel ein weiterer Agent mit `sicherheit-pruefen` (Befund nur mit Angriffstest). Mit Claude Code führt der Skill `tdd-review` durch.

1. **Unabhängig:** Wer den Code geschrieben hat, reviewt ihn nicht selbst. Ein KI-Agent, der mitgeschrieben hat, startet dafür einen neuen Agenten ohne diesen Verlauf; der ist unabhängig, auch wenn ihn der Autor gestartet hat. Ein mitgebrachtes Review dieser Art (Schritte 2 bis 5 im Pull Request erkennbar) zählt, außer nach seinem Abschlusskommentar kamen noch Commits dazu, wir haben selbst Commits ergänzt oder ein fachlicher Zweifel bleibt.
2. **Nur mit rotem Test:** Jeder Verdacht wird ein Test im bestehenden Framework. Nur ein Test, der auf dem Stand des Pull Requests fehlschlägt, ist ein Befund; Stil und Namen sind keiner.
    - Einzige Ausnahme ist die **Gegenprobe** beim Verdacht, dass neue oder geänderte Logik keinen Test hat: die Zeile probeweise entfernen oder verfälschen. Bleibt jeder Test grün (übersprungene zählen nicht), ist die Zeile ungetestet.
    - Der Test, der nur mit der Probeänderung rot wird, ist dann der Befund. Er kommt ohne Fix als eigener Commit auf den Branch.
3. **Im Pull Request:** Befunde mit Testname und Ausgabe als Kommentar, auch wenn es keine gibt.
4. **Red → Green:** Test und Fix als eigene Commits obendrauf, direkt auf den Branch des Pull Requests (im Fork mit „Allow edits by maintainers“, um das wir sonst bitten; ein eigener Pull Request ist der letzte Ausweg). Keine Tests abschwächen, keine Sperren lockern, keine Commits von Beitragenden umschreiben. Ein Branch, der nur hinter `main` liegt, braucht vor dem Merge kein Update.
5. **Grün:** Lokal nur die neuen Tests und was die Fixes berühren, wie bei jedem weiteren Push ([Prüfen vor dem Push](#prüfen-vor-dem-push)); die volle Suite muss in der CI grün sein.
    - Ist sie rot: das Log des fehlgeschlagenen Jobs einmal lesen, nur die fehlgeschlagenen Tests lokal wiederholen, beheben, einmal pushen.
    - Einen Job neu starten nur bei einem erkannten Fehler der Infrastruktur, höchstens einmal, nie um grün zu bekommen.
    - Dann ein Abschlusskommentar mit den behobenen Befunden und dem, was lokal lief.
6. **Merge:** durch einen Maintainer oder, mit dessen Zustimmung, einen Collaborator, immer per **Squash** des Pull Requests selbst; vorher passen Titel und Beschreibung zum Stand.
    - Bei einem Ersatz-Pull-Request steht `Co-authored-by:` mit dem Beitragenden in der Beschreibung, und sein Pull Request wird mit Link auf den Ersatz geschlossen.
    - Danach ein kurzer Bericht an den, der die Prüfung aufgerufen hat: zwei, drei Sätze, was das Problem war und was sich geändert hat, darunter als Liste PR-Link, Befunde, CI-Stand und was offen bleibt.

**Runden:**

- Eine; eine zweite nur, wenn die erste Fixes am Code gebracht hat, denn die hat sonst niemand geprüft. Ein Codex- oder anderes KI-Review zählt zur selben Runde und prüft denselben Stand.
- Weitere Runden nur nach einem schweren Befund (Sicherheit, falsche Buchung oder Steuer, GoBD, Datenverlust), und nur für den Fix; höchstens vier Runden.
- Bleibt danach ein schwerer Befund offen, wird nicht gemergt, und der Maintainer entscheidet, ob der Pull Request geteilt oder neu angesetzt wird.
- Befunde, die nur mit konstruierten Eingaben auftreten, werden notiert, nicht behoben, außer bei Sicherheit.

### Wer mergt was

| Änderung | Gemergt wird |
| --- | --- |
| Alles nach Review (und Doku-Prüfung) bei grüner CI auf dem aktuellen Stand | vom Maintainer oder, mit dessen Zustimmung, von einem Collaborator, selbst oder über einen Agenten, den sie dafür aufrufen (Skills `beitrag-pruefen`, `prs-abarbeiten`) |
| Fachlich heikel: was gebucht, versteuert, an ELSTER oder die Sozialversicherung gemeldet, ausgewertet oder festgeschrieben wird, dazu Migrationen auf bestehenden Daten | erst nach einem „OK“ des Maintainers auf eine kurze Zusammenfassung mit Quelle und Gegenrechnung ([Beiträge annehmen](#beiträge-annehmen)); „PR-Regeln“ weist auf Pfade und Paketversionen aus `.github/werkbank.json` hin, Buchungslogik anderswo prüft der Reviewer |
| Ohne Issue, grundsätzliche Entscheidung, Ablehnen | entscheidet der Maintainer zuerst |
| Release | nur nach ausdrücklichem „OK“ des Maintainers ([Veröffentlichen](entwicklung.md#veröffentlichen)) |
| Ein Check ist auf dem Pull Request rot und auf `main` genauso: derselbe Job mit demselben Fehler | trotzdem, wie oben, wenn der Pull Request die fehlschlagende Stelle nicht berührt und nicht fachlich heikel ist; der Merge-Kommentar verlinkt den roten Lauf auf `main` |
| Reparatur eines roten `main` | direkt auf `main`, vom Maintainer oder auf seine Anweisung: nur was den Check wieder grün macht, nichts fachlich Heikles (sonst als Pull Request), kein Test abgeschwächt; die Commit-Nachricht verlinkt den roten Lauf. Danach prüft jemand anderes den Commit, Befunde kommen als Pull Request |
| Rote CI, die der Pull Request verursacht oder die auf `main` nicht genauso rot ist, offener schwerer Befund nach vier Runden, Code ohne TDD-Review, Markdown ohne Doku-Prüfung | nicht |

Haben steht unter der AGPL-3.0.

### Doku-Prüfung

Für Markdown (Doku, Skills, `CLAUDE.md`, `AGENTS.md`, `DESIGN.md`) gibt es keinen roten Test. Die Markdown-Dateien eines Pull Requests prüft deshalb jemand, der den Text nicht geschrieben hat. Ein Befund braucht ein Zitat und den Beleg dagegen: Code, Quelle oder die andere Stelle. Mit Claude Code führt der Skill `doku-pruefen` durch.

- **Stimmt:** mit dem Code und mit der genannten Quelle.
- **Kurz und einmal:** „Kurz halten“ unter [Befehle](entwicklung.md#befehle).
- **Nichts Erzeugtes von Hand**, etwa `docs/belegvorlagen.md` aus dem Feldvertrag.
- **Skills, `CLAUDE.md` und `AGENTS.md`** weichen keine Regel unter „Never“ in `CLAUDE.md` auf.

Befunde behebt der Prüfer mit eigenen Commits; gemergt wird nach einer Runde bei grüner CI.
