---
title: "Architektur: TanStack Start, Bun und PostgreSQL"
description: >-
  Aufbau von Haben: eine Anwendung mit TanStack Start auf Bun, PostgreSQL als Datenbank, Module,
  Ablauf von Anfragen, Audit-Hash-Kette und Siegel.
# Für Entwickler: nicht in der Suche der Website (entwicklung.md, „Navigation und Suche“)
search:
  exclude: true
---

# Architektur

Haben ist eine einzelne Anwendung auf Basis von TanStack Start, die unter Bun läuft, mit PostgreSQL als einziger Datenbank und einem Verzeichnis für Belegdateien. Für die Entwicklungsumgebung siehe [Entwicklung](entwicklung.md), für den Betrieb [Installation](installation.md).

## Überblick

```mermaid
flowchart LR
  Browser["Browser<br/>React-API mit TanStack Redact, PWA"] -->|HTTPS| Caddy["Caddy<br/>Reverse Proxy"]
  Caddy --> Web

  subgraph Web["apps/web · TanStack Start auf Bun"]
    Routes["routes/<br/>Seiten und Loader"] --> Functions["server/functions/<br/>Server Functions + authMiddleware"]
    Api["routes/api/<br/>Downloads, Export, Auth"]
    Functions --> Services["server/modules/<br/>Dienste je Fachbereich"]
    Api --> Services
    Services --> Packages["packages/<br/>core · dokumente · import · elster<br/>dazu aus bausteine: einvoice, gobd-kern, …"]
  end

  Services --> Postgres[("PostgreSQL<br/>Daten, Trigger, Audit-Log")]
  Services --> Files[("DOCUMENTS_DIR<br/>Dateien unter SHA-256")]
  Packages --> Worker["ERiC-Worker<br/>Kindprozess je Aufruf"] --> Elster["ELSTER"]
  Services -.->|optional| Anthropic["Anthropic API<br/>Belegauslesung"]
  Services -.->|oder| Local["OpenAI-kompatibler Dienst<br/>z. B. Ollama, OpenRouter"]
  Packages -.->|Umzug| Lexware["Lexware Office, sevDesk<br/>Public API"]
  Packages -.->|optional| Banking["Enable Banking<br/>Kontoabruf (PSD2)"]
  Packages -.->|optional| Fints["Banken über FinTS<br/>Kontoabruf (PIN/TAN)"]
  Packages -.->|optional| Stores["Google Play, App Store Connect<br/>Finanzberichte"]
```

Der Browser spricht nur mit der eigenen Anwendung. Seiten laden ihre Daten über Server Functions; Dateien (Rechnungs-PDFs, Belege, Protokolle, CSV, ZIP) kommen über eigene API-Routen. Nach außen verbindet sich der Server nur mit:

- **ELSTER** über ERiC, dazu `download.elster.de` für das ERiC-Paket,
- optional der **Anthropic-API** oder einem **OpenAI-kompatiblen KI-Dienst** (selbst betrieben oder in der Cloud),
- **Enable Banking** oder über **FinTS** direkt mit der Bank für den Kontoabruf,
- **Google Play** und **App Store Connect** für die Finanzberichte der App-Stores,
- dem **Datenportal des BMF** für die Umrechnungskurse,
- **GitHub** (`api.github.com`) für die neueste stabile Version (abschaltbar mit `HABEN_UPDATE_CHECK=off`),
- dem **BZSt** (`api.evatr.vies.bzst.de`) für die [Bestätigung ausländischer USt-IdNrn.](kontakte.md#ust-idnr-beim-bzst-bestätigen) am Kontakt, vor dem Festschreiben und Buchen, in der Zusammenfassenden Meldung und monatlich im Hintergrund (abschaltbar mit `HABEN_EVATR=off`),
- dem **eigenen Mailserver** (SMTP, IMAP)
- und während des Umzugs mit **Lexware Office** oder **sevDesk**.

## Module

Hier steht, wofür jedes Paket und jedes Modul zuständig ist und wo seine Grenzen liegen. Welche Datei was tut, steht im Kopfkommentar der Datei und in der `index.ts` des Moduls.

### Pakete

| Paket | Aufgabe |
| --- | --- |
| `packages/core` | Reine Fachlogik ohne Ein- und Ausgabe und ohne Datenbank: Cent-Beträge, Zeiträume und Fristen, Kontenrahmen (`kontenplan.ts`), Buchungssätze, Kennzahlen der Voranmeldung und EÜR-Zeilen aus dem Journal, Lohnsteuer nach PAP und Sozialversicherung, BWA, Liquiditätsvorschau, SEPA, Vorschläge für den Bankabgleich. Alles, was sich ohne Postgres testen lässt, gehört hierher |
| `packages/dokumente` | Daten von Haben → druckfertige Dokumente: Rechnung, Angebot, Mahnung, Lohnabrechnung und weitere PDFs mit Typst (Vorlagen in `templates/`), die Abbildung auf das Modell der E-Rechnung nach EN 16931 und der Feldvertrag der eigenen Layouts (`layout-schema.ts`) |
| `packages/import` | Daten von außen → Haben: Parser für Kontoauszüge und Exporte der Zahlungsdienstleister, DATEV-Buchungsstapel lesen und schreiben, CSV-Import, Leser und Clients für die Umzüge (Lexware Office, sevDesk, BuchhaltungsButler, Accountable, WISO) und für den Abruf von Banken (Enable Banking, FinTS), Zahlungsdienstleistern und App-Stores; dazu der Importvertrag, den jede Lieferung erfüllen muss (`importvertrag/`) |
| `packages/elster` | Alles, was an ELSTER geht: `ElsterClient` mit echtem ERiC-Client (Kindprozess, siehe [ERiC-Worker](#eric-worker)) und simuliertem Client, das XML der Anmeldungen und Erklärungen, Abruf von Postfach und Belegen, Feldkennungen für Mein ELSTER (`felder.ts`) |
| `@speicherstadt/gobd-kern` (aus [bausteine](entwicklung.md#pakete-aus-bausteine)) | Bausteine der Unveränderbarkeit ohne Bezug auf Haben: Dateispeicher unter SHA-256, auf Wunsch verschlüsselt, Dateityp am Inhalt, Prüfwert der Hash-Kette, `index.xml` nach dem Beschreibungsstandard ([#935](https://github.com/Speicherstadt/haben/issues/935)) |
| `@speicherstadt/einvoice` (aus bausteine) | Nur das Format der E-Rechnung nach EN 16931: CII, UBL, ZUGFeRD im PDF/A-3, eingehende E-Rechnungen lesen |
| `@speicherstadt/pdf` (aus bausteine) | Fremde PDFs lesen (Seiten, Seitenbild, Wörter mit Lage) mit MuPDF in einem eigenen Prozess mit Zeit- und Speichergrenze ([#2155](https://github.com/Speicherstadt/haben/issues/2155)) |

Dazu aus [bausteine](entwicklung.md#pakete-aus-bausteine): `@speicherstadt/auth-security`, `@speicherstadt/auth-baseline` (Mindestwerte der Anmeldung), `@speicherstadt/mail` (TLS-Pflicht für SMTP und IMAP), `@speicherstadt/mcp` (MCP-Endpunkt mit `Origin`-Prüfung) und `@speicherstadt/secrets` (Verschlüsselung der [Belegdateien](installation-konfiguration.md#belegdateien-verschlüsseln)).

**Länderpaket:** Ein Fork für ein anderes Land (wie [Haben AT](https://github.com/Speicherstadt/haben-at)) ersetzt deutsche Vorgaben an genau einer Stelle: `apps/web/src/lib/land.ts` exportiert `land: Land` (Typ `Land` und Standard `LAND_DE` in `packages/core/src/laenderpaket.ts`). In Haben ist das `LAND_DE`; der Fork überschreibt dort Felder über `{ ...LAND_DE, ... }`. Österreichische Werte und Regeln liegen nur in Haben AT.

- `inland`: Ländercode der Installation ([ISO 3166-1](https://www.iso.org/iso-3166-country-codes.html)). Mit ihm vergleichen die Prüfungen der Ausgangsbelege Kundenland und Leistungsort (`treatmentIssues`, `outgoingTaxIssues` verlangen ihn), die Shop-Anbindung das Land der Store-Gesellschaft. Er ist die Vorgabe für neue Kontakte (Formular, REST) und Lieferanschriften und das Ausstellerland (BT-40) neuer Belege; die E-Rechnung prüft gegen dieses Ausstellerland, und eine Anschrift dort bekommt keine Länderzeile. Festgeschriebene Belege behalten ihr Land. CSV- und DATEV-Import und der SQL-Default von `contacts.land` bleiben bei `DE`.
- `firmenPlz` und `eigeneUstId`: Format der PLZ beider Firmenanschriften und der eigenen USt-IdNr. für Formular und Server ([Firmendaten](einrichtung.md#firmendaten)).
- `kilometergeld`: Vorgaben für Fahrten ([#2359](https://github.com/Speicherstadt/haben/issues/2359)).

Die Regeln zur USt-IdNr. des Kunden, zu § 19 und § 13b UStG gehören nicht zu `Land`.

### apps/elster-helfer

Die Browser-Erweiterung „Haben für Mein ELSTER“ (Manifest V3): Sie trägt Werte aus Haben über die amtliche Feldkennung in die Formulare von Mein ELSTER ein. Das Format der Werte ist der Typ `MeinElsterWerte` aus `packages/elster/src/felder.ts`. Sie läuft nur auf den Formularseiten von Mein ELSTER und verbindet sich nicht mit Haben; jedes Release packt sie als ZIP für Chrome und Edge und als ZIP für Firefox ([Mein ELSTER mit Erweiterung](elster-mit-erweiterung.md), [Erweiterung in den Stores](entwicklung.md#erweiterung-in-den-stores)).

### apps/firmenportal

Das Firmenportal über den Instanzen der eigenen Firmen (#504), ein eigener Container ohne Datenbank. Es meldet über OpenID Connect an (`openid-client`, Authorization Code mit PKCE), zeigt die Firmen aus `PORTAL_FIRMEN`, in deren Inhaber-Gruppe die Person ist, und leitet zur Anmeldung der Instanz weiter. Die Regeln für Firmen und Gruppen teilt es mit Haben über `packages/core/src/firmen.ts`. Sitzung, Abmelden, CSP und Begrenzung stehen in den Kommentaren unter `apps/firmenportal/src/`; die Einrichtung unter [Single Sign-on](installation-sso.md).

### apps/web

| Ordner | Aufgabe |
| --- | --- |
| `src/routes/` | Dateibasiertes Routing: `_app/` alle Seiten hinter der Anmeldung, daneben die öffentlichen (Einrichtung, Anmeldung, Einladung) |
| `src/routes/api/` | HTTP-Routen für Better Auth, Dateien (PDF, XML, CSV, ZIP), REST-API (`v1/$`), MCP und Webhooks |
| `src/components/` | React-Komponenten, die mehrere Seiten nutzen |
| `src/server/functions/` | Server Functions je Bereich: `authMiddleware`, Eingaben mit Zod prüfen, Modul aufrufen. Keine Fachlogik |
| `src/server/modules/<name>/` | Dienste je Fachbereich, jeweils mit öffentlicher `index.ts` (siehe [Module im Server](#module-im-server)) |
| `src/server/*.ts` | Gemeinsame Infrastruktur ohne Fachlogik (Anmeldung, Rollen, Middleware, Verschlüsselung, Dateiablage, PDF-Leser, Umgebung, Fehler, Log); dazu `scheduler.ts`, der die Hintergrundarbeit der Module zusammensetzt |
| `src/server/db/` | Drizzle-Schema (`schema.ts`, `auth-schema.ts`), Verbindung, `withActor` für das Audit-Log, Migrationsskript |
| `apps/web/drizzle/` | SQL-Migrationen; Trigger und Funktionen stehen in eigenen Dateien (`0001_festschreibung.sql`, `*_trigger.sql`) |
| `src/styles/`, `styles.css` | Globales und seitenbezogenes Stylesheet; Farben als CSS-Variablen, Themes per `[data-theme]` und `[data-mode]`. Klassen, die mehr als eine Seite nutzt, gehören ins globale |
| `src/lib/` | Gemeinsames ohne Serverbezug: Formatierung, Theme, Better-Auth-Client für den Browser |

### Module im Server

Die Dienste liegen in `apps/web/src/server/modules/`, ein Ordner je Fachbereich. Ein Modul besitzt seine Tabellen und bietet nach außen nur an, was in seiner `index.ts` steht. Die Tabelle folgt der Schichtung von unten nach oben (`scripts/modulgrenzen/schichten.ts`): Ein Modul importiert nur Module, die vor ihm stehen.

| Modul | Aufgabe |
| --- | --- |
| `zugang` | Zugänge anderer Personen: Einladungen, Links für ein neues Passwort, Konten mit Rolle sperren und entfernen |
| `eigene-seiten` | Eigene Menüeinträge, die eine Seite außerhalb von Haben zeigen, mit Prüfung der Adresse |
| `abrufprotokoll` | Verlauf der Abrufe von Banken und Zahlungsdienstleistern, Stores, Marktplätzen und Wechselkursen: je Lauf eine Zeile, nur anhängbar (#2874) |
| `stammdaten` | Firmendaten mit Versteuerung und Kleinunternehmer je Jahr, Kontakte, Artikel, Einheiten, SEPA-Mandate, Bestätigung von USt-IdNrn. beim BZSt |
| `eigene-konten` | Eigene Sachkonten, die wie ihre Elternkategorie zählen (#270) |
| `kostenstellen` | Eigene Kostenstellen für KOST1 und KOST2 (#313) |
| `elster` | Zugang, Zertifikat und PIN, Sendesperre und Protokoll jeder Übermittlung (ELSTER-Gateway, siehe [unten](#elster-gateway)) |
| `betrieb` | Stand für Betreiber: Version, ERiC, Backup, Speicherplatz, Verlauf der Versionen, die Prüfung des Dateispeichers vor dem Start und die Befehle `haben status`, `haben eric pruefen`, `haben dateien-aufraeumen` und `haben dateien-umstellen` im Image; schreibt keine Tabellen |
| `mail` | Versand über SMTP oder Microsoft Graph mit Protokoll und Vorlagen |
| `buchhaltung` | Hauptbuch (`ledger`, einziger Schreiber des Journals), Gegenbuchungen, Anlagenverzeichnis und AfA, Pauschalen, manuelle Buchungen und Eröffnungen |
| `textebene` | PDF-Text für die Suche in Belegen, Fremdrechnungen und dem Umzugsarchiv auslesen und nachtragen |
| `rechnungen` | Rechnungen, Angebote, Auftragsbestätigungen, Lieferscheine, Mahnungen, Anhänge, Nummernkreise, E-Rechnung und Versand; dazu lesend der Zahlungsstand einer Rechnung |
| `ablage` | Festgeschriebene Rechnungen an ein Dokumentenarchiv übertragen |
| `leistungen` | Abrechenbare Zeiteinträge je Kunde und ihre Abrechnung als Rechnung |
| `vollstaendigkeit` | Was in einem Zeitraum offen ist (Bankumsätze, neue Belege, Entwürfe), nur lesend, für Vorprüfung und BWA |
| `umsatzsteuer` | Voranmeldung, Dauerfrist, Zusammenfassende Meldung: Kennzahlen aus dem Journal, Vorprüfung, Senden und Vermerken |
| `lohn` | Mitarbeiter, Lohnabrechnung, Lohnkonto, Lohnsteuer-Anmeldung und -Bescheinigung |
| `jahresabschluss` | Bilanz, GuV, Abschlusskontrollen und Jahressperre; setzt `buchhaltung` und `lohn` zusammen |
| `bank` | Bankkonten, Kontoauszüge und Abruf, Zuordnung von Umsätzen, Kassenbuch, Steuerzahlungen, Darlehen, SEPA-Dateien |
| `belege` | Eingangsbelege mit Positionen, Auslesen per KI, Buchen und Storno, Dauerbelege, Eingang per Mail (IMAP oder Microsoft Graph) |
| `sv-meldungen` | Ausfüllliste für das SV-Meldeportal und Vermerke „im Portal abgegeben“ |
| `auswertungen` | EÜR, BWA, offene Posten, DATEV-Export, [Abgleich im Journal](buchhaltung.md#abgleich-im-journal), Prüfung von Kette, Siegeln, Sperren und Dateien (`integrity`, `file-integrity`) samt Prüfwert-Mail, Sperren der Firmendaten, Kleinunternehmergrenze |
| `koerperschaft` | GmbH und UG: Angaben je Jahr, Körperschaft- und Gewerbesteuer, Steuerrückstellungen |
| `ausschuettung` | Gewinnverwendung, Kapitalertragsteuer-Anmeldung, Steuerbescheinigung |
| `jahreserklaerung` | Umsatzsteuererklärung, Anlage EÜR, Gewinn für die Einkommensteuer, Erklärungen und E-Bilanz für GmbH und UG, Hinterlegung, Werte für Mein ELSTER |
| `umstellung` | Prüfung beim Update auf das Journal als einzige Quelle (#1116) |
| `finanzamt` | Postfach und Bescheide, Fristen und Erinnerungen |
| `liquiditaet` | Liquiditätsvorschau (#1381), liest nur, je Quelle ein Adapter |
| `verfahrensdoku` | Angaben zum Betrieb und die [Verfahrensdokumentation](verfahrensdokumentation.md) aus dem Stand der Instanz |
| `archiv` | Jahresarchiv mit `index.xml`, Umzüge mit gemeinsamem Kern (`umzug-*`) und Originalbelegen (`legacy-store`), DATEV-Eröffnung und -Abschluss |
| `datenimport` | CSV-Import und der geprüfte Belegimport per Betreiber-CLI ([Belegimport](belegimport.md)) |
| `instanzwechsel` | Einstellungen und Stammdaten in eine neue Instanz übernehmen (#488) |
| `stores`, `amazon`, `etsy` | Abruf der Finanzberichte von Google Play und App Store, Amazon und Etsy |
| `zahlungsdienstleister` | Abruf der übrigen Zahlungsdienstleister über ihre API, gemeinsam für alle Anbieter (#1729) |
| `mcp` | Endpunkt für KI-Assistenten und API-Tokens mit Rechten |
| `api` | REST-API unter `/api/v1` |
| `carddav` | Adressbuch per CardDAV unter `/api/carddav`, nur zum Lesen ([Adressbuch am Handy](kontakte.md#adressbuch-am-handy)) |
| `webhooks` | Ausgehende Webhooks: Outbox in der Transaktion der Aktion (`melden`), signierte Zustellung mit Wiederholungen, Protokoll; unterste Schicht, jedes Fachmodul darf melden |

<a id="prüfung-der-modulgrenzen"></a>Die Prüfung der Modulgrenzen (`scripts/modulgrenzen/`) läuft mit `bun run lint` und löst jeden relativen Import auf, auch `export … from`, `import()` und Typimporte:

- **Aus einem anderen Modul nur über dessen `index.ts`.** Fehlt dort etwas, wird es ergänzt. Die Datei enthält nur `export { … } from "./…"`, keine Logik.
- **Infrastruktur importiert keine Module.** `server/*.ts` und `server/db/` bleiben unabhängig von der Fachlogik. SQL-Bausteine, die mehrere Module brauchen und nichts rechnen, stehen deshalb in `server/db/` ([Entscheidung](adr/belege-positionen.md)). Ausgenommen sind die Stellen, die Module zusammensetzen: `server/functions/`, `server/plugins/` und `scheduler.ts`.
- **Module importieren weder Server Functions noch Oberfläche.** Gemeinsames ohne Serverbezug liegt in `src/lib/`.
- **Ein Modul importiert nur Module unter sich**, in der Reihenfolge aus `schichten.ts`. Bewusste Ausnahmen stehen dort unter `AUSNAHMEN`; jede ist ein Ring, der noch aufzulösen ist.

Tests dürfen auch Dateien hinter der `index.ts` anderer Module importieren.

Braucht ein Modul etwas von einem Modul über sich, gehört der Code woanders hin. Lesen darf jedes Modul die Tabellen anderer; ein reiner Leser steht im untersten Modul, das ihn braucht (der Zahlungsstand einer Rechnung in `rechnungen`, obwohl `bank` die Zahlungen schreibt). Was mehrere Module zusammensetzt, steht über ihnen. Braucht ein unteres Modul ein Ergebnis von oben, übergibt es der Aufrufer als Pflicht-Parameter, etwa den vereinnahmten Umsatz für die Kleinunternehmergrenze beim Festschreiben (#1108).

## Firmendaten und Steuerstatus

`saveCompany` setzt bei jeder bewussten Speicherung `company.firmendaten_gespeichert_at` auf die Datenbankzeit. Verwaltungsupdates lassen den Wert stehen. Die technische Erstanlage ohne Bestätigung zählt erst, wenn die Firma schon vor der Einrichtung unter der Vorgabe gebucht, festgeschrieben oder gemeldet hat. Nur beim Übernehmen alter Protokolleinträge ohne diese Spalte dienen Akteur und leerer Name zum Erkennen der Vorgabe.

Der Trigger auf `company` hält den ersten Stand und jeden Wechsel in `kleinunternehmer_changes` fest. Eine Berichtigung hängt er mit dem angegebenen Tag an. `kleinunternehmerStand` liest die Zeilen in Kettenfolge. Hat die Firma die Vorgabe vor der Einrichtung nie genutzt, zählt eine unbestätigte Neuanlage nach dem Löschen (`reset`) nur für die strengere Sperre der Datenbank. Was im betroffenen Zeitraum festgehalten ist, prüfen App und Trigger mit `haben_regelbesteuerung_festgehalten`.

## Datenmodell

<a id="stammdaten"></a><a id="rechnungen-und-belege"></a><a id="buchhaltung-bank-und-umsatzsteuer"></a><a id="lohn"></a><a id="archiv-und-umzug"></a><a id="protokoll-und-anmeldung"></a>Alle Tabellen mit Zweck und Schutz stehen unter [Datenmodell](architektur-datenmodell.md).

## Anmeldung

<a id="sso-modus"></a>Rollen, Passwort, Passkeys und der SSO-Modus stehen unter [Anmeldung und SSO-Modus](architektur-anmeldung.md).

## Ablauf einer Anfrage

### Rechnung festschreiben

1. Die Seite ruft die Server Function `finalizeInvoiceDraft` auf. `authMiddleware` prüft die Sitzung.
2. `finalizeInvoice` in `server/modules/rechnungen/invoice-finalize.ts` öffnet eine Transaktion mit `withActor`.
3. In dieser Transaktion:
    - Entwurf mit `SELECT … FOR UPDATE` sperren,
    - Firmendaten, Kunde, Positionen, Beträge, umsatzsteuerliche Behandlung und Pflichtfelder des E-Rechnungsformats prüfen (`finalizeIssues`, dieselbe Prüfung wie in der Oberfläche),
    - den Nummernkreis sperren und die nächste Nummer nur lesen (`peekNumber`, Advisory Lock je Kreis: Jahr, durchlaufend oder je Kunde),
    - bei einer Korrektur die Steuer aus dem Gesamtstand neu rechnen (`correctionRecalculation`, #2079),
    - PDF und XML erzeugen, bei Leistungseinträgen dazu den Stundennachweis, das PDF im Dokumentenspeicher ablegen (`storeGeneratedPdf`, siehe [Dateiablage](#dateiablage)); bis hierhin ist nichts mit Audit-Eintrag geschrieben, die Hash-Kette also frei,
    - Zähler auf die Nummer setzen (`takeNumber`, ab hier ist die Kette gesperrt), Anhänge speichern, Rechnung mit Summen, SHA-256 des PDF, XML und `locked_at` auf `final` setzen,
    - über `ledger.post` buchen und festschreiben; der Trigger prüft Soll = Haben.
4. Schlägt ein Schritt fehl, wird alles zurückgerollt. Die Nummer ist dann nicht verbraucht; der Nummernkreis bleibt lückenlos. Ein schon abgelegtes PDF bleibt ohne Verweis im Speicher liegen.

Daneben:

- **Eigenes Layout:** Der Render-Prozess (`withCustomLayout`) setzt es ebenfalls in der Transaktion, damit es keine festgeschriebene Rechnung ohne PDF gibt; sein Zeitlimit von 5 Sekunden gilt je Auftrag.
- **Storno:** `cancelInvoice` legt den Storno-Entwurf in derselben Transaktion an und schreibt ihn fest: erst das Original sperren, dann den Nummernkreis; weil der Entwurf schon einen Audit-Eintrag schreibt, entsteht sein PDF bei gesperrter Kette.
- **Angebote:** `finalizeQuote` nummeriert sie nach demselben Muster (eigener Kreis).
- **Nummer nach einem Audit-Eintrag:** Wer schon etwas mit Audit-Eintrag geschrieben hat und danach eine Nummer braucht, sperrt den Kreis vorher (`lockNumbering`).

Die Reihenfolge der Sperren steht unter [Hauptbuch und Transaktionen](#hauptbuch-und-transaktionen).

### Hauptbuch und Transaktionen

- **Ein Schreiber.** Ins Journal schreibt nur `post(tx, books, posting)` in `server/modules/buchhaltung/ledger.ts`: Buchung anlegen, Zeilen anlegen, sperren. Die Stellen, die buchen (Rechnungen, Belege, Bank, Kasse, Pauschalen, Anlagen, offene Posten aus Lexoffice, Ausschüttungen, Lohnabrechnungen, manuelle Buchungen und Eröffnungen), rufen nur noch `post` auf. Ein Test (`hauptbuch.test.ts`) schlägt fehl, sobald eine andere Datei `journal_entries` oder `journal_lines` beschreibt.
- **Ein Schreiber der Zahlungsnebenbücher.** Bankzuordnungen, Kassenzeilen und Ausbuchungen einschließlich Gegenzeilen speichert nur `bank/settlement-store.ts`; ein Quelltest schützt diese Grenze. Er synchronisiert die Umsatzsteuer neuer Anzahlungen zwingend beim Schreiben. Die Festschreibung der Rechnung verwendet dieselbe Funktion `withAdvanceVatChange`: Unter Sperre des Anzahlungsoriginals wird derselbe Nebenbuchplan vor und nach der Änderung berechnet und nur die Differenz gebucht. Es gibt keine Rückrechnung aus Journal-Kontonummern. Schreibende Rechnungslader verwenden `lockInvoice`, damit Original und betroffene Anzahlungen schon vor dem ersten Audit-Schreiben gesperrt sind. Auswertungen laden nur Anzahlungen mit Ereignissen im Zieljahr; Jahresverfahren und Korrekturketten werden innerhalb eines Leseaufrufs zwischengespeichert.
- **Firmendaten in der Transaktion.** `openBooks(tx)` liest Kontenrahmen, Versteuerung und Kleinunternehmer in der buchenden Transaktion, die Buchungszeilen werden danach berechnet. Nach dem Einfügen hält die Transaktion die Sperre der Hash-Kette; `post` liest die Firmendaten dann noch einmal und lehnt ab, wenn sie sich dazwischen geändert haben. Die Datenbank prüft zusätzlich den Kontenrahmen jeder Buchung und lehnt Buchungen ab, die beim Commit nicht festgeschrieben sind (`0065_hauptbuch_sperren.sql`).
- **Ein Kontenrahmen je Jahr.** `post` lehnt eine Buchung ab, wenn im Jahr ihres Datums schon in einem anderen Kontenrahmen gebucht ist. Umstellen geht nur zum Jahreswechsel; danach würde eine Buchung ins Vorjahr (Aufheben einer Zuordnung, rückdatierte Rechnung) sonst Kontonummern des neuen Rahmens zwischen die des alten stellen. Eine Gegenbuchung, die die Zeilen einer Buchung aus dem alten Rahmen umdreht (Storno einer Bareinnahme, Aufheben einer Ausbuchung aus dem Vorjahr nach dem Wechsel), bucht mit den Konten derselben Rolle im neuen Rahmen (`reverseLinesIn`, `kontoImKontenrahmen` in `packages/core`); ohne eindeutige Entsprechung lehnt Haben sie ab. Die Datenbank kann das nicht prüfen, sie kennt nur den Kontenrahmen der Firmendaten.
- **Konten nach dem Buchungsjahr.** DATEV gibt SKR03 und SKR04 je Jahr heraus. Die Module kontieren mit den Konten der neuesten Ausgabe; `post` setzt für das Jahr des Buchungsdatums das Konto ein, das damals galt (`zeilenFuersJournal` und `KONTENAENDERUNGEN` in `packages/core/src/kontenaenderungen.ts`). Eine Gegenbuchung im Jahr ihrer Ursprungsbuchung spiegelt deren Konten, in einem anderen Jahr gilt dessen Konto; Konten, die der Nutzer oder eine Datei vorgibt, bleiben. Auswertungen lesen ein früheres Konto als sein heutiges. Hintergrund: [Entscheidung: Kontenrahmen je Jahr und frühere Konten](adr/kontenrahmen-ausgaben.md).
- **Transaktion ausdrücklich weitergeben.** Lesefunktionen nehmen eine Verbindung an (`q: Db | Tx = db`, etwa `loadCompany(tx)`, `getInvoice(id, tx)`, `finalizeIssues(id, tx)`), Schreibfunktionen gibt es auch ohne eigene Transaktion (`insertDraft(tx, …)`). `withActor` öffnet immer eine neue Transaktion und tritt keiner offenen bei. Ein stilles Beitreten hätte die ELSTER-Sendesperre geändert: `underSendLock` im ELSTER-Gateway hält eine Transaktion nur für die Sperre, protokolliert wird bewusst auf anderen Verbindungen, damit ein späterer Fehler das Protokoll einer Echtübermittlung nicht zurückrollt.
- **Nie auf eine zweite Verbindung warten, wenn viele es zugleich tun können.** Der Pool hat zehn; hält jede ein Aufruf, der noch eine braucht, warten alle für immer. Wer in einer Transaktion liest, gibt deshalb `tx` weiter. Der Versand über die REST-API braucht seine Sperre je Rechnung (`underSendLock`) und daneben weitere Verbindungen; er läuft über `mitSperrPlatz` (`server/db/sperr-platz.ts`), das höchstens vier solche Vorgänge zugleich zulässt.
- **Ein Anwendungsfall, eine Transaktion.** Storno (Entwurf und Festschreiben) und Angebot zu Rechnung (Entwurf und Verknüpfung) laufen in einer Transaktion. Die Abschlagsrechnungen einer Schlussrechnung prüft Haben in der Transaktion, die den Entwurf speichert. Firmendaten speichert `saveCompany` in `auswertungen/settings-guard.ts` mit Prüfung der Sperren in derselben Transaktion; die Server Function ruft nur noch das auf.
- **Reihenfolge der Sperren.** Immer Zeilen (`FOR UPDATE`, bei Rechnungen das Original vor einer Korrektur oder einem Storno), dann Nummernkreis, dann Hash-Kette, die mit dem ersten Audit-Eintrag kommt. Die Trigger aus `0065` nehmen sie in derselben Anweisung wie der Audit-Eintrag, die Reihenfolge bleibt also gleich. Wer Zeilen mit einem Fremdschlüssel auf eine Zeile anlegt, die er danach sperrt, sperrt sie vorher (siehe `cancelInvoice`), sonst verklemmen sich zwei gleichzeitige Aufrufe.
    - Ist eine Kontosperre nötig, kommt sie zuerst. Dann sperrt Haben die betroffenen Umsätze nach ID (`lockTransactions` beim Zuordnen und Aufheben, `lockImportObservations` beim Import). Dazu gehören auch Umsätze, die sonst erst ein Fremdschlüssel oder der Trigger `allocations_check` beim Commit sperrt.
    - Vor dem ersten Schreiben sperrt Haben die betroffenen Belege und Rechnungen. Bei mehreren solchen Zielen sperrt `lockPaymentTargets` zuerst die Belege, dann mit `lockInvoices` die Anzahlungen (auch die einer Schlussrechnung), die übrigen Bezugsrechnungen und Ziele ohne `correctsId` und zuletzt die darauf verweisenden Korrekturen und Stornos, jeweils nach ID. Die Rückgewährregel einer Korrektur ändert diese Reihenfolge nicht. Das gilt auch beim Aufheben. Bei einer Zahlung von Hand kommt die Zielsperre schon vor dem Anlegen des Umsatzes.
    - Kann eine spätere Rechnungszahlung die IBAN eines Kunden ergänzen, sperrt Haben nach den Rechnungen auch die betroffenen Kontakte nach ID (`FOR NO KEY UPDATE`).
    - Bei Aufteilungen und ihrer Aufhebung folgen die Umsatzsteuer-Voranmeldungen, die Darlehen und die ursprünglichen Überzahlungen, jeweils nach ID. Beim Buchen sperrt Haben danach bei Bedarf die Lohnzahlungen (`haben.lohnzahlung`) und zuletzt die Steuerrückstellung (`haben.steuerrueckstellung`), noch vor dem ersten Teil. Haben bucht die Teile in Eingabereihenfolge und ermittelt offene Beträge erst beim jeweiligen Teil.
    - Storno und Privatkennzeichnung prüfen erst in einer zweiten Abfrage, ob der Umsatz noch offen ist. Das Storno prüft dabei auch die Privatkennzeichnung. So sehen sie auch Änderungen, die während des Wartens auf die Umsatzsperre abgeschlossen wurden.
- **Webhooks.** `melden` nimmt die Hash-Kette, bevor es die Webhooks sperrt, auch wenn die Aktion noch nichts Protokolliertes geschrieben hat. Deshalb nimmt auch das Löschen eines Webhooks die Kette vor seiner Zeile.

### Bankumsatz zuordnen

1. `allocateTransaction` → `allocate` in `server/modules/bank/allocation.ts`, in einer Transaktion mit `withActor`.
2. Unter den Sperren prüft Haben Vorzeichen und offenen Betrag des Umsatzes sowie den offenen Betrag der Rechnung oder des Belegs.
3. Haben liest die Firmendaten in der Transaktion (`openBooks`), bildet den Buchungssatz mit `@haben/core` (`invoicePaymentPosting`, `documentPaymentPosting` oder `directPosting`), legt die Zuordnung an und bucht über `ledger.post` auf den Buchungstag des Umsatzes.
4. Der Trigger auf `allocations` prüft noch einmal, dass die Summe der Zuordnungen den Umsatz nicht übersteigt. Bei einem Zahlungseingang merkt sich Haben die IBAN des Kunden, falls noch keine hinterlegt ist.

Aufheben legt eine Gegenzeile und eine Gegenbuchung an, statt etwas zu löschen. Die Gegenbuchung spiegelt die Zeilen der ursprünglichen Buchung; ist das Jahr des Buchungstags in einem anderen Kontenrahmen gebucht, lehnt `post` sie ab (siehe oben).

## Dateiablage

Belegdateien, Verträge der Dauerbelege, Lexoffice-Dateien, Archivexporte, Bescheide aus dem Postfach, zusätzliche Anhänge von Rechnungen und Angeboten samt Standardanhängen, Übermittlungsprotokolle vermerkter Voranmeldungen, Protokolle aus dem SV-Meldeportal, Ausgangsrechnungen zum Übernehmen (aus dem Postfach oder der REST-API) und die PDFs der erzeugten Dokumente (Rechnung, Angebot, Auftragsbestätigung, Lieferschein, Mahnung, Lohnabrechnung) liegen im Dateisystem unter `DOCUMENTS_DIR` (Standard `data/belege`, im Container ein Volume), adressiert über ihren SHA-256: `<DOCUMENTS_DIR>/ab/abcdef…`. Daraus folgt:

- Dieselbe Datei wird nur einmal abgelegt; ein zweites Hochladen findet den vorhandenen Beleg.
- Beim Löschen eines Belegs oder Anhangs entfernt `removeFiles` (`server/datei-entfernen.ts`) die Datei erst nach dem Commit, wenn sie weiterhin ungenutzt ist.
- Vor jeder Löschung wartet `lockFileRemoval` auf beide Arten von Schreibern. Erzeugte PDFs und Anhänge sperren ihren Hash. Uploads und Importe halten mit `storeFile(bytes, tx)` bis zum Commit eine gemeinsame Sperre für beliebig viele Dateien.
- Geschrieben wird atomar über eine temporäre Datei und `rename`, mit Dateirechten 0640.
- Mit `STORAGE_ENCRYPTION_KEY` (#3434) verschlüsselt der Dateispeicher des GoBD-Kerns jede Datei im Format von `@speicherstadt/secrets` (`server/storage-verschluesselung.ts`) und legt sie unter `enc/<Schlüssel-ID>/` mit einem HMAC des Hashes als Namen ab; Teile unfertiger Uploads verschlüsselt `server/teil-upload-ablage.ts` mit ihrem Pfad als Zweck. Passt der Bestand nicht zum Schlüssel, endet `belegspeicher-start-cli.ts` vor dem Server mit 1; `haben dateien-umstellen` stellt ihn bei angehaltener App um. Der Test-Restore im Backup-Image bildet Namen, Klartext und GCM-Tag mit demselben Schlüssel über `openssl` nach (`deploy/backup/belegschluessel`); beim Einspielen bricht es ab, wenn keine Datei unter diesem Schlüssel liegt.
- Beim Lesen prüft Haben den Hash. Eine veränderte Datei fällt sofort auf („beschädigt“).
- Einmal am Tag prüft der Scheduler jede Datei, auf die ein Datensatz verweist, gestreamt und nacheinander (`modules/auswertungen/file-integrity.ts` über `pruefenAlle` des GoBD-Kerns); das Ergebnis steht in `file_checks`. Welche Spalten auf Dateien verweisen, steht einmal in `FILE_REFERENCES` (`server/db/file-in-use.ts`); `fileInUse` und die Vollprüfung lesen von dort, `deploy/backup/pruefen` hat eine Kopie, die `pruefen.test.ts` vergleicht.
- Mit `auflisten` aus dem GoBD-Kern zählt die Vollprüfung nach der Schonfrist verwaiste Dateien und temporäre Reste außerhalb von `DOCUMENTS_DIR/vorlagen`. Anzahl und Größe stehen getrennt von Integritätsbefunden in `file_checks`.
- [`haben dateien-aufraeumen --loeschen`](installation-backup.md#dokumentenspeicher-prüfen-und-aufräumen) gleicht vor jeder Löschung die Dateispalten mit dem installierten Schema ab. Bei regulären Dateien prüft der Befehl unter beiden Sperren erneut die Verweise.
- Den Dateityp erkennt Haben am Inhalt (PDF, JPEG, PNG, WebP, HEIC, XML), nicht an Endung oder Browserangabe.

Mehrere Dateien lädt der Browser einzeln hoch, Dateien über 32 MiB in Teilen (`lib/teil-upload-transfer.ts`, #1301). Die Middleware an jeder Server Function schickt sie vorab an `/api/hochladen`; im Formular stehen nur Verweise. Beim Teilen-Menü übernimmt der Service Worker denselben Weg (`share-worker.ts`, gebaut als `/sw.js`), bevor die Anfrage das Gerät verlässt. Geweckt wird er nur für dieses Teilen, über statische Routen (`addRoutes`, Chromium); ohne sie hat er keinen `fetch`-Handler, und das Teilen geht in einer Anfrage.

Der Server prüft die Teile und vor der Verarbeitung Größe und SHA-256 der vollständigen Datei. Ohne Schlüssel liest er sie dafür gestreamt von der Platte, mit `STORAGE_ENCRYPTION_KEY` liegt sie dabei ganz entschlüsselt im Speicher (`server/teil-upload-ablage.ts`). Die Funktion bekommt alle Dateien eines Formulars in einem Aufruf, damit zusammengehörige Importdateien gemeinsam verarbeitet werden. Unfertige Uploads liegen unter `<DOCUMENTS_DIR>/teil-uploads/<id>`; der stündliche Scheduler entfernt sie nach 24 Stunden ohne neuen Teil (`upload_cleanup`).

Verweise löst die Middleware nur für Konten mit Inhaberrecht auf, die allein Uploads anlegen. Kommt nur eine Datei als Verweis, setzt sie sie als `File` ein. Bei mehreren, auch in verschiedenen Feldern, nimmt die Funktion jede über `formDateien` (`server/teil-upload.ts`), nicht über `get` oder `getAll`. Mit `STORAGE_ENCRYPTION_KEY` entschlüsselt die Middleware jede nur zur Prüfung und verwirft sie; die Funktion entschlüsselt sie beim Lesen erneut. Liest sie eine nach der anderen und behält sie nicht, liegt höchstens eine zugleich entschlüsselt im Speicher (#3452).

„Ins Archiv legen“ liest einzeln hochgeladene Originale nacheinander und behält für die gemeinsame Prüfung deren Buchungsdaten statt sämtlicher Originalbytes im Arbeitsspeicher; beim Ablegen liest es jedes Original erneut. Aus DATEV-ZIPs entpackte Einträge bleiben dagegen bis zur Übernahme im Speicher. Vor der Übernahme ins Archiv wird der Hash erneut verglichen; die gemeinsame Transaktion und das Entpack-Budget bleiben erhalten.

Erzeugte Dokumente:

- `storeGeneratedPdf` (`server/erzeugtes-pdf.ts`) legt das PDF ab, bevor die Zeile geschrieben wird; die Zeile trägt nur den SHA-256 (`pdf_sha256`, bei `payslips` `sha256`), `pdf` bleibt leer. Scheitert die Ablage, wird nichts festgeschrieben und keine Nummer vergeben.
- Ältere Zeilen behalten das PDF in `pdf`: Festgeschriebene und nur anhängbare Zeilen lassen sich nicht ändern. Gelesen wird deshalb überall mit `generatedPdf`, aus der Spalte, sonst aus dem Speicher.
- In `FILE_REFERENCES` nennt `inlineColumn` die Spalte. Ist sie gefüllt, gehört zum SHA-256 keine Datei; die Zeile zählt dann weder als Nutzung noch für Vollprüfung und Test-Restore.
- Der Hash steht im Siegel (`invoices`, `quotes`, `payslips`) und im Audit-Log. Bei den nur anhängbaren Tabellen (`dunnings`, `order_confirmations`, `delivery_notes`) vergleicht „Kette prüfen“ `pdf_sha256` mit dem ersten Eintrag und meldet auch ein nachträglich in `pdf` gelegtes PDF.

Erzeugte Binärdateien gehören in den Dokumentenspeicher, Text bleibt in der Datenbank (Rechnungs-XML, SEPA-Dateien, ELSTER-Anfragen und -Antworten, Belegvorlagen). Ausnahmen in der Datenbank (`bytea`):

- das ERiC-Protokoll, weil es erst nach der Abgabe entsteht: Scheiterte dann die Ablage, wäre die Erklärung beim Finanzamt, ihr Nachweis aber nicht gespeichert;
- Logo, Briefpapier und eigene Schriften, weil sie Einstellungen sind.

Datenbank und Belegverzeichnis gehören beide ins Backup (Backup-Container aus `deploy/backup`): Ohne das Belegverzeichnis fehlen die PDFs aller seit der Ablage im Speicher festgeschriebenen Dokumente.

## ERiC-Worker

ERiC, die native Bibliothek der Finanzverwaltung, läuft nie im Anwendungsprozess. `EricProcessClient` in `packages/elster` startet für jeden Aufruf einen kurzlebigen Kindprozess (`worker.ts`), der ERiC per `koffi` lädt (über die Node-API, die Bun nachbildet), genau eine Anfrage über IPC ausführt und sich beendet.

- **Absturz oder Hänger:** Stürzt ERiC ab oder hängt, bekommt die Anwendung nur eine Fehlermeldung; nach 120 Sekunden wird der Kindprozess beendet.
- **Kein Core-Dump:** Der Kindprozess startet ohne Core-Dump (`ulimit -c 0`): Unter Bun wäre der Dump eines Absturzes mehrere GB groß, und wo ihn ein Dienst wie systemd-coredump annimmt, käme die Fehlermeldung erst nach Sekunden bis Minuten.
- **Postfachabruf:** Beim Postfachabruf sendet derselbe Kindprozess die PostfachAnfrage und lädt danach die Anhänge über Otto (`libotto.so` aus dem ERiC-Paket); die Dateien reisen base64-kodiert über IPC zurück, bestätigt wird erst, wenn die Anwendung sie gespeichert hat.

Für eine Übermittlung:

- **Zertifikat:** Haben entschlüsselt das Zertifikat und schreibt es in ein temporäres Verzeichnis (Rechte 0700, Datei 0600), das nach dem Aufruf gelöscht wird.
- **PIN:** Die PIN wird je Übermittlung abgefragt; gespeichert wird sie nur, wenn du den automatischen Postfachabruf einschaltest (verschlüsselt, für das Postfach).
- **Testmerker:** Vor dem Senden prüft der Client, dass der Testmerker im XML zur gewünschten Art passt (Test- oder Echtübermittlung).

Ohne ERiC verwendet Haben einen simulierten Client und zeigt das in der Oberfläche an.

ERiC selbst liefert Haben nicht mit.

- **Installation:** `packages/elster/src/install.ts` lädt das Paket auf Wunsch von `download.elster.de` (Einstellungen, `ERIC_AUTO_INSTALL` im Entrypoint oder `install-cli.ts`), entpackt per Stream nur die Einträge unter `Linux-x86_64/` in einen Unterordner von `ERIC_DIR` und schaltet über die Datei `AKTUELL` um, wenn Bibliothek und Plugins vollständig sind; so lässt sich auch ein Volume als Ziel nutzen. `ERIC_HOME` hat Vorrang.
- **Neuer Client:** Der ELSTER-Client wird neu erzeugt, sobald sich das ERiC-Verzeichnis ändert.
- **Andere Plattformen:** Auf Rechnern ohne Linux x86_64 startet `ERIC_WORKER_COMMAND` den Worker als x86_64-Prozess unter QEMU (`deploy/eric-x86_64/einrichten.sh`), die App selbst bleibt nativ; mit dem Befehl lassen auch Installation und Oberfläche ERiC zu (`ericPlatformSupported`).

## ELSTER-Gateway

Jede Übermittlung an die Finanzverwaltung läuft über `server/modules/elster/elster-gateway.ts`: Voranmeldung, Dauerfristverlängerung, Zusammenfassende Meldung, Jahreserklärungen, E-Bilanz, Kapitalertragsteuer-Anmeldung, Lohnsteuer-Anmeldung und -bescheinigung, Nachrichten an das Finanzamt, Änderung der Bankverbindung und Postfach. Das Gateway übernimmt, was jede davon braucht, damit eine neue Übermittlungsart nichts vergessen kann:

| Aufgabe | Funktion | Was sie sicherstellt |
| --- | --- | --- |
| Zugang | `zugang` | mit ERiC jeder Vorgang nur mit eigener Hersteller-ID, auch Prüfen und Test; der simulierte Client prüft und testet ohne sie mit der Test-ID und sendet nie echt, weil er sonst festschreiben würde, ohne dass etwas beim Finanzamt ist |
| Signatur | `signatur` | aktives Zertifikat und PIN; die gespeicherte PIN nur beim Postfach |
| Sendesperre | `underSendLock` | eine Echtübermittlung desselben Vorgangs nie zweimal gleichzeitig; Voranmeldung und Jahreserklärung sehen beim zweiten Aufruf danach „bereits gesendet“. Die Sperre allein würde Nachrichten und Anträge ohne Status nacheinander zweimal senden; die vorgeschaltete Auftragsschicht führt gleichzeitige identische Starts zusammen. Nach Abschluss bleibt ein erneuter Start möglich. Die Transaktion hält nur die Sperre, gearbeitet wird auf anderen Verbindungen |
| Protokoll | `protocolSubmission` | jeder Versuch wird gespeichert; scheitert das nach erfolgter Echtübermittlung, stehen Transferticket und XML im Server-Log (IBANs darin maskiert), und die Meldung sagt, dass nicht erneut gesendet werden soll |
| Ablauf | `uebermitteln` | Sperre, Zugang, XML bauen, prüfen oder senden, protokollieren, in dieser Reihenfolge |

Die Server-Funktionen warten nicht auf ERiC (`auftrag.ts`, #1300): Sie legen einen Auftrag in `elster_jobs` an, antworten mit seiner ID, und die Oberfläche fragt den Stand jede Sekunde ab (`useElsterAuftrag`). Je Abgabe läuft höchstens ein Auftrag; ein zweiter Klick bekommt den laufenden. Der Schlüssel ist ein SHA-256-Hash, damit Nachrichtentexte nicht im Auftrag oder Audit-Log landen und die Indexgrenze nicht überschreiten. Je Serverprozess laufen höchstens zwei Aufträge, damit Sperren den Datenbankpool nicht füllen; weitere Starts werden sofort abgelehnt.

Wer einen Auftrag ausführt, hält eine Advisory-Sperre in einer offenen Transaktion, gesetzt vor dem Anlegen und gelöst nach dem Abschließen. Ein lokales Register hält laufende Arbeit auch bei Verlust dieser Verbindung fest. Ohne lokalen Ausführer und ohne Sperre schließen Abfrage, nächster Start derselben Abgabe und Serverstart den Auftrag ab: Echtübermittlungen als „unklar“ (ERiC kann sie schon übergeben haben), alles andere als Fehler.

Wiederholt wird nichts; der nächste Sendeversuch nach „unklar“ meldet das einmal, statt zu senden. Das gilt für den vorgesehenen Betrieb mit einem App-Container; mehrere gleichzeitig aktive App-Prozesse sind nicht abgesichert (#766).

Die Bestätigung der Datenschutzhinweise prüft der Client selbst vor jedem Aufruf (`elster.ts`). Ein Test (`elster-gateway.test.ts`) schlägt fehl, sobald eine andere Datei Test-Hersteller-ID, simulierten Client, Zertifikat oder PIN selbst behandelt.

## E-Rechnung

Beim Festschreiben entsteht die Rechnung in zwei Stufen:

1. **Sichtbares PDF:** Typst setzt die Vorlage des Layouts der Belegart (`templates/layout-*.typ` auf `layout-basis.typ`, Klar in der Fassung „Klassisch“ `rechnung.typ`) mit der gewählten Schrift als PDF/A-3b. Der Compiler läuft im Prozess (`@myriaddreamin/typst-ts-node-compiler`). Die Vorschau der Editoren setzt dieselbe Vorlage aus dem Stand des Formulars als SVG, in einem eigenen Prozess (`render-worker.ts`).
2. **E-Rechnung:** `toEInvoiceData` in `daten.ts` baut aus denselben Daten das Rechnungsmodell nach EN 16931 (`model.ts` in `@speicherstadt/einvoice`, Felder in UBL-Namen). Daraus schreibt Haben das XML selbst, mit den Modulen desselben Pakets:
    - **CII** (`cii.ts`, D16B) für XRechnung CII und **ZUGFeRD** (Profil EN 16931). Bei ZUGFeRD hängt `zugferd.ts` das CII als `factur-x.xml` mit `pdf-lib` an das PDF/A-3 aus Typst (AFRelationship „Alternative“) und ergänzt dessen XMP um die Factur-X-Angaben; die übrigen Metadaten und Zeitstempel bleiben die aus Typst, dieselbe Rechnung ergibt also dasselbe PDF. Das CII speichert Haben zusätzlich neben dem PDF.
    - **UBL** (`ubl.ts`, UBL 2.1) für XRechnung UBL, als `Invoice` oder bei Storno und Korrektur als `CreditNote`; das Typst-PDF bleibt als Sichtfassung dabei.

    Die Reihenfolge der Elemente folgt jeweils dem Schema. Länder- und Währungscodes prüft `validateForFormat` gegen die Codelisten der EN 16931 (`code-lists.ts`). Das XML jeder Beispielrechnung aus `beispielrechnungen.ts` liegt in `test-fixtures/e-rechnung/`; `e-rechnung-vergleich.test.ts` meldet jede Abweichung. Die Tests in `referenzen.test.ts` suchen jede gesetzte Referenz im erzeugten XML, weil der KoSIT-Validator ein fehlendes optionales Feld nicht meldet.

Eingehende E-Rechnungen liest `@speicherstadt/einvoice` (`read-pdf.ts`, über `@haben/dokumente` eingebunden): das eingebettete XML aus ZUGFeRD-PDFs oder reines XML (CII, UBL). Die Felder des Belegs werden daraus vorbefüllt, ohne KI.

## Hintergrundarbeit

Haben hat keine Job-Queue. Ein Nitro-Plugin (`server/plugins/scheduler.ts`) startet einen Timer: 30 Sekunden nach dem Start und danach stündlich ruft `runScheduledJobs` (`server/scheduler.ts`) die fälligen Läufe der Module auf. `HABEN_SCHEDULER=off` schaltet ihn ab. Jeder Lauf meldet Erfolg oder Scheitern an die [Metriken für Prometheus](installation-ueberwachung.md) und schreibt mit einem eigenen Akteur ins Audit-Log. Verpasste Termine holen die Läufe nach; eindeutige Indizes und Zeilensperren verhindern Doppelte. Einzelheiten stehen im Kopf der jeweiligen Datei.

| Lauf | Takt | Akteur |
| --- | --- | --- |
| Wiederkehrende Rechnungen (`rechnungen/recurring.ts`) | stündlich | `system:wiederkehrend` |
| Dauerbelege als Beleg „Zu prüfen“ (`belege/dauerbelege-lauf.ts`), gebucht wird nichts | stündlich | `system:dauerbelege` |
| Kontoabruf über Enable Banking und FinTS (`bank/bank-sync.ts`, `fints-abruf.ts`); verlangt FinTS eine TAN, wartet die Verbindung | je Verbindung höchstens alle 20 Stunden, auch nach einem Fehler (PSD2 erlaubt nur wenige Zugriffe ohne den Nutzer) | `system:bankabruf` |
| Eindeutige Zahlungseingänge auf ihre Ausgangsrechnung buchen (`bank/auto-zuordnung.ts`), nur für Konten mit eingeschalteter [Automatik](bank.md#eindeutige-zahlungseingänge-automatisch-zuordnen), über denselben Weg wie „Bestätigen“ | stündlich und nach jedem Abruf oder Import, nicht nach einer Lieferung über die REST-API | `system:bank-zuordnung` |
| Umrechnungskurse des BMF, Umrechnung offener Belege und Entwürfe, danach Buchen der wartenden Belege | stündlich | `system:kurse` |
| Bestätigung der USt-IdNrn. beim BZSt (`runDueUstIdPruefung`) | höchstens einmal am Tag | `system:ustid` |
| Umbuchungen geparkter Steuer auf ihren Tag (`umsatzsteuer/freigabe-faellig.ts`) | stündlich | `system:freigaben` |
| Basiszinssatz der Bundesbank (`rechnungen/base-rate-job.ts`), nur mit „Basiszinssatz automatisch abrufen“ | höchstens einmal am Tag, bis das neue Halbjahr bestätigt ist | `system:basiszins` |
| ELSTER-Postfach (nur mit ERiC), Belege per E-Mail (IMAP oder Microsoft Graph), Erinnerungen an Fristen, Finanzberichte der App-Stores | stündlich | je Lauf |
| Textebene der PDFs für die Suche (`runDueTextebene`), als letzter Job | stündlich, höchstens 500 Dateien oder zehn Minuten | `system:textebene` |
| Prüfung aller Dateien (`runDueFileCheck`), danach die Mail mit dem Prüfwert | täglich ab [`FILE_CHECK_TIME`](installation-konfiguration.md#umgebungsvariablen) oder alle 24 Stunden, Mail wöchentlich, mit eigener Sperre neben den übrigen Läufen | – |
| Webhooks (`webhooks/zustellen.ts`): fällige Zustellungen und Abgleich für `rechnung.bezahlt`, `rechnung.zahlung` und `beleg.bezahlt`, im eigenen Timer; Zustellungen zusätzlich 300 ms nach jeder Meldung. Das Löschen der Zustellungen nach 30 Tagen läuft stündlich mit | alle 15 Sekunden | `system:webhooks` |

Außerhalb des Timers laufen als Promise im Serverprozess:

- **KI-Auslesung von Belegen:** eine Warteschlange (`belege/extraction-queue.ts`) mit genau einem Anbieter, den `extraction-config.ts` aus der Umgebung oder den Einstellungen wählt; kein Ausweichen auf einen zweiten. Beide Anbieter liefern dasselbe Zod-Schema mit Beträgen als Dezimaltext. Ins Log kommen nur Fehlercode, Anbieter und Modell, nie Beleginhalt, Antwort oder Schlüssel. Nach einem Neustart reiht `resumeExtractionQueue` laufende Belege wieder ein ([Belege](belege.md#ki-auslesung)).
- **Lexoffice-Abruf:** mit `AbortController`, Fortschritt in `lexoffice_imports`; ein Lauf ohne Fortschritt seit drei Minuten gilt als hängengeblieben, ein neuer setzt fort.

## Unveränderbarkeit und Manipulationserkennung

Was gesperrt ist und was die Prüfung meldet, steht für Nutzer und Prüfer unter [GoBD: Unveränderbarkeit](buchhaltung.md#gobd-unveränderbarkeit-in-der-datenbank); welche Tabelle welche Schutzklasse hat, unter [Datenmodell](architektur-datenmodell.md). Hier die Technik:

- **Sperren als Trigger.** Festschreibung, nur anhängbare Tabellen, Nummernkreise und die Sperren der Firmendaten stehen als Trigger in Postgres (`apps/web/drizzle/0001_festschreibung.sql` und die `*_trigger.sql`), nicht nur im Code. Zeilen-Trigger feuern bei `TRUNCATE` nicht; deshalb hat jede geschützte Tabelle und jede, deren Löschen das Audit-Log aufzeichnet, einen eigenen Trigger vor `TRUNCATE` (`truncate.test.ts` prüft die Liste am Katalog). Die Firmendaten sperren zusätzlich `DELETE` ab der ersten Buchung, damit Löschen und neu Anlegen nicht an den Sperren vorbeigeht.
- **Audit-Log.** Trigger schreiben jede Änderung an den wichtigen Tabellen mit altem und neuem Wert als JSON in `audit_log`, mit dem Akteur aus `haben.actor`, den `withActor` (`server/db/actor.ts`) in jeder schreibenden Transaktion setzt. Binärdaten, große Nachrichten und `ciphertext` bleiben draußen; bei nur anhängbaren Tabellen steht stattdessen ihr SHA-256 unter `omitted_sha256`.
- **Hash-Kette.** Jeder Eintrag bekommt eine lückenlose Nummer `seq`, `prev_hash` und `row_hash` = SHA-256(`prev_hash` ‖ Inhalt), berechnet in Postgres (`0063_hash_kette_trigger.sql`), damit der Hash nicht von einer Nachbildung des JSON in TypeScript abhängt. Ab dem ersten Eintrag hält die Transaktion die Sperre der Kette bis zum Commit (Advisory Lock); unter `REPEATABLE READ` und `SERIALIZABLE` lehnt der Trigger ab. Den Kopf hält die einzeilige Tabelle `audit_chain`.
- **Siegel.**
  - Beim Festschreiben baut eine Dokumentfunktion je Art und Format (`haben_doc_<art>_<format>`) aus dem Datensatz und seinen abhängigen Zeilen ein Dokument, einen JSON-Text mit festen Feldnamen. Ein Trigger legt ihn in `seal_documents` ab und in `seals` den SHA-256 darüber, mit seinem Format (`seal_formats`). Nur anhängbare Zeilen mit eigenem Siegel bekommen es beim Anlegen.
  - PDFs stehen nicht im Dokument, sondern einmal unter ihrem SHA-256 in `seal_contents`.
  - Die Dokumentfunktionen sind mit `BEGIN ATOMIC` angelegt und nennen jede Spalte einzeln: Sie folgen dem Umbenennen, und Postgres lehnt es ab, eine Spalte, die sie lesen, zu löschen oder im Typ zu ändern (`0480_siegel_dokumente.sql`, nach `@speicherstadt/gobd-kern`).
  - Was erst ein späteres Format liest, bleibt an den Zeilen älterer Formate leer oder bei dem Wert, den das Format beim Anlegen festgehalten hat (`seal_formats.new_fields`, Standardwert von damals). Die Prüfung liest es über die Dokumentfunktion dieses Formats, also mit deren Zuordnung der Kindzeilen; das übersteht Umbenennen und Restore.
  - Siegel aus der Zeit davor sind Format 0: Ihr Dokument ist der Text, über den ihr Hash damals ging. Spalten, die nach dem Siegel und vor der Umstellung dazukamen, bleiben dort leer oder beim Standardwert, wie er bei der Umstellung stand.
  - Nur anhängbare Tabellen ohne Siegel vergleicht die Prüfung mit ihrem ersten Eintrag im Audit-Log nach dem Stichtag `audit_hash_since`.
- **Jahresabschluss.** `haben_year_digest` prüft die Buchungen des Wirtschaftsjahres samt Zeilen gegen ihre Siegeldokumente. Für die Zeitgrenzen gelten dieselben Regeln wie für die Abschlusssperre. In der Reihenfolge Datum, ID gehen je Buchung ID, Siegelformat und SHA-256 des Dokuments in den Jahresprüfwert ein. Neue Abschlüsse speichern ihn mit dem Präfix `v1:` in `year_closings.digest`. Fehlt ein Dokument oder weicht eine Buchung ab, gilt der Abschluss als nicht intakt.
    - Bei alten Abschlüssen bleibt `year_closings.digest` unverändert. Migration 0501 rechnet den bisherigen Prüfwert einmal über die Spalten nach. Nur wenn Anzahl und Prüfwert stimmen und der Dokumentabgleich gelingt, verknüpft sie den alten Wert im Audit-Log (`year_closing_digests`) mit dem neuen. Die Prüfung nimmt diese Bestätigung nur, wenn ihr Hash zu Inhalt und Kette passt. Ohne Bestätigung bleibt der Abschluss als fehlerhaft erkennbar.
- **Nur Trigger schreiben.** Bei getrennten Rollen schreibt die App `audit_log`, `audit_chain`, `kleinunternehmer_changes`, `seals` und die Tabellen der Siegel (`seal_formats`, `seal_documents`, `seal_contents`) nur über die Trigger: Deren Funktionen laufen mit den Rechten ihres Eigentümers (`SECURITY DEFINER`, in den Compose-Vorlagen ein Superuser), die App-Anmeldung liest diese Tabellen nur und darf Triggerfunktionen nicht ausführen, also auch nicht an eigene Tabellen hängen. Die Funktionen mit `SECURITY DEFINER` darf auch ohne getrennte Rollen nur ihr Eigentümer ausführen. Jede Triggerfunktion hat den festen Suchpfad `public, pg_temp`, damit keine temporäre Tabelle einer Sitzung ihre Tabellen überdeckt.
- **Prüfung** (`auswertungen/integrity.ts`, `file-integrity.ts`): rechnet Kette und Siegel nach, jedes Siegel aus seinem Dokument, gleicht die Tabellen mit dem Dokument ab (Befundart `abgleich`, getrennt vom gebrochenen Siegel) und vergleicht den Katalog lesend mit dem ausgelieferten Sollbestand aus frisch angewendeten Migrationen (`scripts/sollbestand/`): Triggerdefinitionen, Funktionsrümpfe samt Einstellungen und die Standardwerte der versiegelten Tabellen. Die Prüfsumme der Sperren geht über den Sollbestand ohne die eingebauten Funktionen von PostgreSQL; `bun scripts/sollbestand/pruefsumme.ts <datei>` rechnet sie nach. Dazu meldet sie:
    - zusätzliche Trigger auf `audit_log`, `audit_chain` und `seals`;
    - Triggerfunktionen mit `SECURITY DEFINER`, die eine andere Rolle als ihr Eigentümer ausführen darf;
    - Zeilensicherheit und Regeln (`CREATE RULE`);
    - selbst angelegte Objekte, die Aufrufe von Haben übernehmen können (OID ab 16384, Funktionen mit dem Namen eingebauter, Suchpfad);
    - `session_replication_role = replica` als dauerhafte Vorgabe.

Für Änderungen gilt:

- Wer in einer Transaktion weitere Sperren nimmt (etwa die der Kasse), nimmt sie vor der ersten Änderung mit Audit-Eintrag; teure Arbeit (PDF, XML) gehört davor, sonst hält sie alle anderen Schreibvorgänge auf (siehe [Rechnung festschreiben](#rechnung-festschreiben)).
- Bei einer [Migration an einer versiegelten Tabelle](entwicklung.md#versiegelte-tabellen-ändern) lässt das Umbenennen einer Spalte Siegel und Jahresprüfwert unverändert.
- Eine neue Tabelle bekommt einen Audit-Trigger; eine geschützte zusätzlich ihren Trigger vor `TRUNCATE`.

## Sicherheit

- **Verschlüsselung:** ELSTER-Zertifikat und gespeicherte PIN, Lexware-API-Schlüssel, sevDesk-Token, FastBill- und MOCO-API-Schlüssel, der private Schlüssel für Enable Banking, die PIN für den Kontoabruf über FinTS, SMTP- und IMAP-Passwort, Client Secret oder privater Schlüssel für den Versand über Microsoft Graph, die Sitzungskennung des Kontoabrufs und der Schlüssel der KI-Auslesung aus den Einstellungen liegen mit AES-256-GCM verschlüsselt in der Datenbank (`server/crypto.ts`, Format IV | Tag | Chiffrat). Der Schlüssel `HABEN_ENCRYPTION_KEY` (32 Byte, base64) steht nur in der Umgebung.
- **Dateiauslieferung:** Gespeicherte Dateien gehen mit `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` und einer Content-Security-Policy hinaus: für PDFs `default-src 'none'; object-src 'self'`, sonst `sandbox`. Nur PDFs und Bilder werden im Browser angezeigt; XML und JSON kommen als Text, alles andere als Download.
- **Manipulationserkennung:** Hash-Kette und Siegel, siehe [Unveränderbarkeit und Manipulationserkennung](#unveränderbarkeit-und-manipulationserkennung).
- **Eigene Seiten:**
    - Nach der Anmeldung enthält die Navigation die Links aus `betreiber.toml` für beide Rollen und die Seiten aus `custom_pages` nur für den Inhaber. Die Betreiberlinks haben eigene Kennungen wie `betreiber-1`. Änderungen an gespeicherten Seiten verlangen eine UUID.
    - Der Rahmen hat `sandbox` ohne `allow-top-navigation` und `referrerpolicy="no-referrer"`. Haben fügt dem Ziel kein Token hinzu. [Cookies sind unabhängig vom Port](https://www.rfc-editor.org/rfc/rfc6265#section-8.5). Deshalb empfiehlt die [Anleitung](eigene-seiten.md) einen eigenen Hostnamen.
    - Weil `allow-scripts` mit `allow-same-origin` auf derselben Herkunft die Sandbox aufheben würde, lehnt `checkPageUrl` die Herkunft von `BETTER_AUTH_URL` ab, ebenso andere Protokolle als http und https und Zugangsdaten in der Adresse.
    - Die Richtlinie für `frame-src` erlaubt HTTP und HTTPS. Die eingebettete Seite bestimmt mit `frame-ancestors`, wer sie anzeigen darf. Für den Hinweis darauf ruft der Server die Adresse einmal mit GET auf (nur der Inhaber, 5 s Zeitlimit) und liest nur die Header; den Inhalt verwirft er.
    - Externe Ziele öffnen als `NewTabLink` oder im selben Tab. Menü und Schnellsuche unterdrücken in beiden Fällen den Referrer.
- **Rollen:** Die Steuerberatung erreicht nur lesende Funktionen und keine Geheimnisse; schreibend ist nur, was ausdrücklich für den Inhaber ist. Wie Middleware, `withActor` und API-Routen das durchsetzen, steht unter [Anmeldung](architektur-anmeldung.md#anmeldung).
- **Kein Geheimnis im Export:** Das Jahresarchiv enthält weder Zertifikat noch API-Schlüssel. Das Audit-Log speichert Chiffrate gar nicht erst, der Export filtert sie zusätzlich heraus.
- **Kontoabruf:**
    - Die Rückleitung der Bank (`/api/bank/callback`) verlangt eine angemeldete Sitzung und einen `state`, den Haben beim Start zufällig erzeugt und nur einmal annimmt. Der Zugriff ist lesend; Zahlungen kann Haben nicht auslösen.
    - Der private Schlüssel der Enable-Banking-Anwendung liegt in der Umgebung bzw. als Datei oder, unter Einstellungen eingetragen, verschlüsselt in `enable_banking_settings`.
    - Über FinTS spricht Haben direkt mit der Bank, nur über https (http allein zur eigenen Maschine); PIN und Bankdaten (BPD, UPD, Kundensystem-ID) liegen verschlüsselt in `fints_connections`, eine laufende TAN-Abfrage oder Wahl der Konten nur im Speicher des Servers, höchstens zehn Minuten und nur für die Person, die sie begonnen hat.
    - Antworten der Bank schreibt Haben nicht ins Log, auch keine, die sich nicht lesen lassen.
    - Lehnt die Bank im Hintergrund ab, etwa eine geänderte PIN, versucht Haben es nicht wieder, damit die Bank den Zugang nicht nach Fehlversuchen sperrt.
- **Proxy:** Caddy terminiert TLS und setzt HSTS, `X-Frame-Options: SAMEORIGIN` und `Referrer-Policy: same-origin`. `SAMEORIGIN` statt `DENY`, weil die Vorschauen von Rechnungen, Angeboten, Lieferscheinen und den Dateien des Archivs iframes auf derselben Origin sind. Die App beschränkt die Einbettung ihrer Seiten auf die eigene Herkunft. Für die OAuth-Zustimmung ist jede Einbettung gesperrt. Dateien behalten ihre eigene Richtlinie. Auf jeder Antwort steht `X-Robots-Tag: noindex, nofollow`: bei App-Antworten aus der Middleware, bei `/assets/**`, `public/` und Nitros Fehlerseiten aus dem Plugin `server/plugins/robots.ts`; im Seitenkopf steht dazu ein Meta-Tag `robots` mit dem Wert `noindex` (`routes/__root.tsx`).
- **Content-Security-Policy:** TanStack Start erhält je HTML-Antwort eine zufällige Nonce für Hydrierung, Theme und Navigation. Skripte und Verbindungen kommen von der eigenen Herkunft. Stilattribute erlauben unter anderem die Platzierung von Belegtext, Bilder auch Daten- und Blob-URLs. Standardmäßig meldet der Browser Verstöße in der Konsole. Im Modus `enforce` sperrt er auch eingebettete Objekte und beschränkt Basis-URL und Formularziel auf die eigene Herkunft. Die [Umgebungsvariablen](installation-konfiguration.md#umgebungsvariablen) beschreiben die Umstellung.
- **Cache:** Jede Antwort der App ohne eigenen `Cache-Control` bekommt `private, no-store` (`withCacheControl` in `server/security-headers.ts`): Seiten, `/_serverFn` und `/api` hängen von der Sitzung und dürfen in keinem geteilten Cache landen. `/assets/` mit Hash im Namen gilt ein Jahr (`immutable`), die übrigen Dateien aus `public/` und `/sw.js` bekommen `no-cache` und werden mit dem ETag neu geprüft (`routeRules` in `vite.config.ts`).

> [!IMPORTANT]
> `HABEN_ENCRYPTION_KEY` muss getrennt vom Datenbank-Backup gesichert werden. Ohne ihn lassen sich Zertifikat und API-Schlüssel nach einer Wiederherstellung nicht mehr entschlüsseln; das Zertifikat müsste neu hochgeladen werden.

## Entwurfsentscheidungen

Der [Fachentwurf zur Bilanzierung erhaltener Anzahlungen bei GmbH und UG](adr/erhaltene-anzahlungen.md)
aus [#750](https://github.com/Speicherstadt/haben/issues/750) ist als Entscheidung noch nicht angenommen; seinen vom
Maintainer bestätigten Kern setzt Haben um ([Anzahlungen vor Leistung](buchhaltung.md#anzahlungen-vor-leistung)).

Entscheidungen mit längerer Begründung stehen unter der Tabelle.

| Entscheidung | Warum |
| --- | --- |
| Ganze Cent statt Dezimalzahlen | Keine Rundungsfehler durch Gleitkomma; Summen stimmen auf den Cent mit Rechnung und ELSTER überein |
| Unveränderbarkeit per Postgres-Trigger | GoBD verlangt, dass festgeschriebene Daten nicht geändert werden. Trigger greifen auch bei Fehlern im Code und bei SQL von Hand, auch bei `TRUNCATE`. Mit [getrennten Rollen](installation-konfiguration.md#getrennte-datenbankrollen) kann die laufende App sie nicht abschalten. Der Betreiber behält vollen Zugriff auf Server und Datenbank; den Nachweis tragen Hash-Kette, Siegel und Backups ([Technik](#unveränderbarkeit-und-manipulationserkennung)) |
| Korrektur nur durch neue Zeilen | Storno, Gegenbuchung, Gegenzeile und berichtigte Voranmeldung lassen den ursprünglichen Stand sichtbar, statt ihn zu überschreiben |
| Audit-Log per Trigger mit Nutzer aus der Transaktion | Lückenlos, ohne dass jede Funktion selbst protokollieren muss. Akteur ist die ID des Kontos; Name, E-Mail und Rolle dazu stehen über den Trigger auf `user` in derselben Kette, auch nach dem Entfernen eines Zugangs |
| Ein Inhaber, Steuerberatung nur lesend, Passkey | Statt eines allgemeinen Rollenmodells gibt es zwei feste Rollen: den Inhaber mit allen Rechten und die Steuerberatung, die nur liest. Konten entstehen nur per Einladung, die Vorgabe jeder neuen Funktion ist „nur Inhaber“; so bleibt die Angriffsfläche klein. Weitere Rollen kommen erst, wenn sie gebraucht werden ([Anmeldung](architektur-anmeldung.md)) |
| Server Functions statt eigener REST-API für die Oberfläche | Typsichere Aufrufe von der Seite bis zur Datenbank in einem Projekt; HTTP-Routen für Dateien. Fremde Werkzeuge bekommen eine eigene, versionierte REST-API (`/api/v1`), die über dieselben Module geht |
| Fachlogik in `packages/core` ohne Ein- und Ausgabe | Buchungssätze, EÜR und Steuerberechnung sind ohne Datenbank testbar |
| Hauptbuch als einziger Schreiber des Journals | Festschreiben, Kontenrahmen und die Prüfung der Firmendaten stehen an einer Stelle; neue Buchungsarten können nichts davon vergessen |
| Transaktion ausdrücklich übergeben statt implizit beitreten | Wer eine Funktion aufruft, sieht, in welcher Transaktion sie liest; `underSendLock` arbeitet bewusst auf anderen Verbindungen und bleibt davon unberührt |
| Dateien unter SHA-256 | Keine Dubletten, Integrität bei jedem Lesen prüfbar, Hash im Export als Nachweis |
| ERiC im Kindprozess | Eine abstürzende native Bibliothek reißt die Anwendung nicht mit |
| Bun als Laufzeit und Paketmanager | Ein Programm statt Node, npm, pnpm und tsx; TypeScript läuft ohne Build (ERiC-Worker, Migrationen, Skripte). Ausgeliefert wird ohnehin als Container. Die Prüfung aller Nachrichten mit dem echten ERiC (`eric-echt.test.ts`) läuft unter Bun wie zuvor unter Node |
| Jahresexport als Stream | Ein Jahr mit vielen Belegen braucht kaum Arbeitsspeicher; die Prüfsummen entstehen beim Packen |
| Keine Job-Queue | Ein Prozess, eine Datenbank, einfacher Betrieb. Die einzigen langen Aufgaben sind wiederholbar bzw. fortsetzbar |
| PDF-Briefpapier mit MuPDF | Typst kann ein PDF in PDF/A-3b nicht direkt einbetten. Der isolierte Leser der Belegvorschau wandelt die erste Seite in ein PNG mit 200 dpi um. Die gedrehte Seitengröße bestimmt die Pixelmaße. Die [Größenlimits für Briefpapier](beleggestaltung.md#briefpapier) gelten auch für das erzeugte PNG. |

### Voranmeldung und EÜR aus dem Journal, Abgleich gespeicherter Daten gegen das Journal

Wie bei DATEV kommen die Kennzahlen der Voranmeldung (`umsatzsteuer/vat-journal.ts`) und die EÜR (`auswertungen/euer-quelle.ts`) aus Konto und Steuerschlüssel der Buchungen.

- Statt eines zweiten Rechenwegs aus den Nebenbüchern (#1116) prüft der Abgleich das Journal gegen Gespeichertes und in sich.
- Daneben rechnet die Voranmeldung nur, was das Journal nicht trägt, etwa die Privatnutzung von Fahrzeugen.
- Freie Buchungen mit Steuerschlüssel nie mit Vorsteuer: Der Vorsteuerabzug braucht eine Rechnung (§ 15 Abs. 1 Nr. 1 Satz 2 UStG).

Hintergrund: [Journal als Quelle](adr/journal-als-quelle.md), [nur noch das Journal](adr/journal-einzige-quelle.md).

### Belege aus Positionen, Altbestand gelesen statt umgeschrieben

- Jeder neue und offene Beleg trägt Kategorie, eigenes Konto und Privatanteil nur in seinen Positionen (`document_splits`), ein Privatanteil ist eine Position `privatentnahme`; die Beträge je Satz in `document_amounts` folgen daraus.
- Festgeschriebene Belege ohne Positionen bleiben versiegelt, wie sie sind: `belege/positionen.ts` liest sie als eine Position je Satz, ihr Privatanteil bleibt der Prozentsatz am Beleg; eine View wäre eine zweite Fassung davon in SQL.

Hintergrund: [Entscheidung: Belege aus Positionen](adr/belege-positionen.md).

### E-Mail über Microsoft 365 nur App-only, ohne Upload-Session

Ein zweiter Versandweg neben SMTP hinter demselben `send()` mit Protokoll (`transport`).

- **App-only:** Haben sendet unbeaufsichtigt (wiederkehrende Rechnungen, Erinnerungen); ein delegiertes Token einer Person könnte ablaufen, deshalb Client Credentials über `@azure/msal-node`, bevorzugt mit Zertifikat, das Geheimnis wie jedes andere in `ciphertext`.
- **Ohne Upload-Session:** Nur `Mail.Send`: Anhänge über 2,5 MB bräuchten eine Upload-Session und damit `Mail.ReadWrite`, also Lesezugriff auf die Postfächer; Haben bricht dann vor dem Senden mit einer Meldung ab (`graph/message.ts`).
- **Wiederholen:** Wiederholt wird nur bei 429 und 503, nicht nach einer Zeitüberschreitung, sonst ginge eine Rechnung womöglich doppelt hinaus (`graph/send.ts`).

Hintergrund: [Entscheidung E-Mail über Microsoft Graph](adr/mail-graph.md).

### TanStack Redact statt React

- Gleiche API, der Code importiert weiter aus `react`; das Plugin leitet die Imports beim Bauen um.
- Das Start-Bundle im Browser schrumpft von rund 94 auf 49 KB (gzip).
- Redact rendert synchron ohne Time-Slicing, das braucht Haben nicht.
- Die Version ist fest gepinnt, weil Redact noch 0.x ist; die Tests aus der Wurzel laden das Plugin ebenfalls (`vitest.config.ts`), damit sie prüfen, was ausgeliefert wird; zurück zu React geht es, indem man `redact()` aus beiden Dateien nimmt.

### KI-Auslesung optional, auch selbst betrieben

- Ohne Anbieter oder mit eigenem Modell bleiben alle Daten auf dem eigenen Server; E-Rechnungen werden ohnehin direkt gelesen.
- Über dieselbe OpenAI-kompatible Schnittstelle gehen auch Cloud-Dienste wie OpenRouter, ohne eigenen Anbieter im Code.
- Genau ein Anbieter, kein Ausweichen auf einen anderen.
- Anthropic nimmt bis Claude 5.5 höchstens 16 Felder an, die `null` erlauben ([Grenzen](https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules#explicit-limits)). Fehlende Texte fragt Haben dort deshalb als leeren Text ab und speichert sie wie sonst als `null` (`extraction-anthropic-format.ts`).
- Eingestellt über Umgebungsvariablen wie die übrigen Dienste. Ohne Zugriff auf die Umgebung (gehostet, NAS) lässt sich der Zugang auch in den Einstellungen eintragen, den Schlüssel verschlüsselt: Anthropic, OpenAI, OpenRouter, Ollama oder ein eigener OpenAI-kompatibler Dienst; er gilt nur, wenn die Umgebung keinen Anbieter vorgibt.

### Vorschau mit Typst statt HTML-Nachbau

Eine Vorlage statt zweier, die auseinanderlaufen können; Umbrüche und Seiten stimmen. Gemessen wurde Kompilieren plus SVG bei laufender Eingabe, auf einem MacBook Pro mit Apple M5 Pro (18 Kerne, 64 GB), im Linux-Container (OrbStack, arm64), mit `docker run --cpus` und `--memory` gedrosselt; ein echter schwacher Rechner ist nicht gemessen:

| CPUs | Je Seite | Bei 80 Positionen |
| --- | --- | --- |
| 4 | 4 ms | 19 ms |
| 0,25 | 13 ms | 205 ms |
| 0,1 | 198 ms | 603 ms |

Der Render-Prozess bleibt warm, bekommt nichts aus der Umgebung der App, kein Netz und wird nach 5 s hart beendet (`render-client.ts`).

### Belegvorschau aus Seitenbildern vom Server, MuPDF im eigenen Prozess

- Die Vorschau hängt nicht an der PDF-Anzeige des Browsers, und Bild und Wörter mit Lage kommen aus einer Quelle, sodass der Text genau über dem Bild liegt (`@speicherstadt/pdf`).
- MuPDF läuft als WebAssembly ohne Systempaket, aber nie im Serverprozess: ein eigener Prozess liest die fremde Datei, wird bei zu viel Zeit oder Speicher beendet und endet nach einer Minute ohne Auftrag von selbst; ein kaputtes oder bösartiges PDF trifft die App nicht.
- Mehrere Server-Bundles können denselben Leser nutzen. `isPdfError` erkennt seine Fehler auch dann, wenn jedes Bundle eine eigene Kopie des PDF-Bausteins enthält.
- Die geöffnete Belegvorschau schickt je angemeldetem Nutzer höchstens 16 Aufträge gleichzeitig an den Leser, über alle Belege hinweg. Seitenangaben, Bilder, Texte und Suchen teilen sich diese Grenze. Treffer im Cache und Anfragen nach derselben laufenden Arbeit belegen keinen weiteren Platz; Suchen merkt sich der Server nicht. Bei Auslastung fragt die offene Vorschau Text, Suche und Fundstellen mit wachsender Pause erneut an.
- Ein PDF-Leser im Browser (pdf.js) bräuchte in jeder App ein eigenes Bundle mit Worker und läse die fremde Datei im Browser der angemeldeten Person.
- Beleg- und Rechnungsliste nutzen denselben MuPDF-Prozess für die erste Seite (160 Pixel an der längeren Kante). Für beide Listen zusammen laufen höchstens zwei Umwandlungen gleichzeitig. Anfragen für dieselbe Datei teilen sich ein Vorschaubild. Bei Lesefehlern bleibt das Belegsymbol sichtbar.
- Bei WISO-Kontaktlisten richtet Haben die Zeilen aller Textblöcke einer Seite mit `alignTableRows` (`matchByOverlap`) am gemeinsamen Tabellenkopf aus. Bei einer gekürzten Textebene bricht der Import jeder WISO-Liste ab.
- Bei eigenen Layouts prüft Haben die Beispiele in PDF-Reihenfolge und spaltenweise je Textblock. Bei mehr als 20° Abstand zur nächsten waagerechten oder senkrechten Achse liefert der Leser die Zeile separat. Beide Ausgaben bewahren die Groß- und Kleinschreibung des PDFs. Bei unvollständiger Auslesung bricht die Prüfung ab.
- Beim Belegupload prüft Haben die ersten fünf PDF-Seiten auf Hinweise zu eigenen Ausgangsrechnungen. Haben liest jede Spalte von oben nach unten: Anschrift und Infoblock bleiben auch auf gleicher Höhe getrennt, und eine Beschriftung gehört zum Wert darunter. Bei einem Lesefehler oder einer abgeschnittenen Seite entfällt die Auswertung der Textebene, der Upload läuft weiter.
- Für die Bildeingabe bei OpenAI-kompatiblen Diensten rendert derselbe Leser die Seiten nacheinander als PNG mit 1600 Pixeln an der längeren Kante. An der Seitenzahl erkennt Haben, ob weitere Seiten über dem eingestellten Limit liegen. Für die Texteingabe ordnet der PDF-Baustein die Tabellenzellen auch bei gedrehten Seiten zeilenweise an. Seiten ohne Text behalten ihre Nummer, damit die Hinweise zu den Seitenbildern passen.

### Altbestand aus Umzügen getrennt

Gilt für jede Quelle in `LEGACY_SOURCES`. Archivierte Belege bleiben unverändert und zählen weder in Voranmeldung noch in Auswertungen; Teil der Buchhaltung werden nur ausdrücklich übernommene offene Posten.

Für Originaljournale und Zahlungsbezüge siehe [Belegimport](belegimport.md#zahlungen-journal-und-eür), für deren zeitliche Berücksichtigung die [EÜR](auswertungen.md#eür-nach-zufluss-und-abfluss) und für außerhalb von Haben abgegebene Voranmeldungen den [Abgabevermerk](umsatzsteuer.md#abgabe-außerhalb-von-haben-vermerken).

## Schnellsuche

Die Schnellsuche (`server/functions/search-query.ts`) fragt die Module über ihre `index.ts` ab und prüft die Rolle bei jeder Anfrage: Die Steuerberatung findet nur festgeschriebene Rechnungen sowie alle Belege, Buchungen und Konten. Die zuletzt geöffneten Einträge speichert der Browser nur als Typ und ID; der Server löst sie mit den aktuellen Berechtigungen auf.

Für die Suche liest der lokale MuPDF-Prozess der Belegvorschau beim Upload und im Job `document_texts` höchstens 50 Seiten und 1.000.000 Bytes Text je PDF. Der Suchtext enthält auch schräg gesetzte Zeilen. Entfällt Text wegen dieser Grenzen oder der Wortgrenze einer Seite, markiert Haben den Suchtext als gekürzt. Das gilt auch, wenn die Frist von 60 Sekunden je Datei abläuft, nachdem der Leser schon Seiten gelesen hat: Haben speichert diese Seiten. Scans ohne brauchbaren Text, dauerhaft unlesbare Dateien und PDFs, deren Seite die Speicher- oder Zeitgrenze des Lesers reißt, erhalten einen Eintrag ohne Text.

Bei vorübergehenden Lesefehlern bleibt die Datei für den nächsten Lauf offen. Läuft die Frist samt Warten auf den Leser vor der ersten Seite ab, zählt die Datei zum Stapel und der Job liest die nächste. Ist der Leser ausgelastet oder geschlossen, endet der Lauf.

Gesucht wird in PostgreSQL mit GIN-Indizes über `pg_trgm` und `haben_unaccent` („Muller“ findet „Müller“), die Textebene der PDFs über einen `tsvector`-Index ([Entscheidung](adr/suche-pdf-text.md)). Je Eingabe fragt die Suche nur die Gruppen, die Rolle und Eingabe zulassen (`search-plan.ts`), je Modul in einer Abfrage, deren Teile ihren Index behalten (`server/db/search-parts.ts`). Warum es keinen eigenen Suchdienst gibt und wie gemessen wird: [Entscheidung](adr/suche-postgres.md); wie eine neue Gruppe dazukommt: Skill [`schnellsuche-erweitern`](https://github.com/Speicherstadt/haben/blob/main/.agents/skills/schnellsuche-erweitern/SKILL.md).

## Eingehende Webhooks

Unter `/api/eingang/` liegen ausschließlich standardmäßig deaktivierte, signaturgeprüfte Empfänger mit begrenztem Body und begrenzten Anfragen. Sie schreiben nur in ihre eigene Ereignistabelle und lösen keine Löschung, Buchung oder Nachricht aus; ohne vollständige Einrichtung antworten sie mit 404. Ein eigener öffentlicher Proxy-Hostname leitet ausschließlich diesen Präfix weiter, alle anderen Pfade erhalten dort 404; der eBay-Empfänger bleibt anbieterspezifisch ([Einrichtung](installation-anbindungen.md#eingehende-ebay-webhooks)).
