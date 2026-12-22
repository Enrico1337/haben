<div align="center">

<h1>Haben ist, was dir gehört.</h1>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dunkel.png">
  <img src="docs/hero-hell.png" alt="Haben, Deine Bücher. Dein Server.: E-Rechnung über 1.725,50 € festgeschrieben, Zahlungseingang zugeordnet, in der Voranmeldung Oktober mit Kennzahl 81 enthalten und an ELSTER übermittelt" width="900">
</picture>

**Open-Source-Buchhaltung, selbst gehostet: für Freiberufler, Selbstständige, Kleinunternehmer und kleine GmbHs.**

Rechnungen mit E-Rechnung (ZUGFeRD, XRechnung), Belege, Bankabgleich, EÜR oder Bilanz mit E-Bilanz und die Steuern
direkt an ELSTER. Für die GoBD gebaut, auf deinem Server; Daten gehen nur an Dienste, die du selbst einschaltest.

![Status: Beta](https://img.shields.io/badge/Status-Beta-orange)
[![CI](https://github.com/Speicherstadt/haben/actions/workflows/ci.yml/badge.svg)](https://github.com/Speicherstadt/haben/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Speicherstadt/haben?logo=github&label=release)](https://github.com/Speicherstadt/haben/releases/latest)
[![Lizenz: AGPL-3.0](https://img.shields.io/badge/Lizenz-AGPL--3.0-blue)](LICENSE)
[![Doku](https://img.shields.io/badge/Doku-haben.app-4f46e5?logo=zensical&logoColor=white)](https://haben.app/)
[![Docker Pulls](https://img.shields.io/docker/pulls/tristanteu/haben?logo=docker&logoColor=white)](https://hub.docker.com/r/tristanteu/haben)

[Warum?](#warum-haben) •
[Funktionen](#funktionen) •
[Schnellstart](#schnellstart) •
[FAQ](#faq) •
[Dokumentation](https://haben.app/) •
[Entwicklung](#entwicklung)

🖼️ **[Rundgang in Bildern](https://haben.app/)**: Rechnung, Beleg, Bankabgleich und Voranmeldung, ohne Installation

<sub>English: self-hosted open-source bookkeeping for German freelancers, small businesses and small limited companies (GmbH, UG), with e-invoicing (ZUGFeRD, XRechnung), bank reconciliation, EÜR or balance sheet with E-Bilanz, and VAT, corporate and trade tax returns via ELSTER. The app and its [documentation](https://haben.app/) are in German. **Want a version for your country? [Open an issue](https://github.com/Speicherstadt/haben/issues/new); an Austrian one is underway in [haben-at](https://github.com/Speicherstadt/haben-at).**</sub>

</div>

> [!WARNING]
> **Beta:** Haben wird noch stark weiterentwickelt. Datenmodell und Abläufe können sich von Version zu Version
> ändern, und Migrationen lassen sich nicht zurückspielen. Vor jedem Update ein Backup machen
> (`docker compose exec backup backup.sh`, siehe [Backup und Wiederherstellen](https://haben.app/installation-backup.html#backup-und-wiederherstellen))
> und Auswertungen und Meldungen ans Finanzamt vor dem Absenden prüfen.

## Warum Haben?

**Digitale Souveränität fängt mit deinen eigenen Büchern an.** 🇩🇪 🇪🇺

Rechnungen schreiben, Belege sammeln, Konto abgleichen, Voranmeldung schicken: Das geht auch ohne Abo und ohne
fremde Cloud. Haben ist die Open-Source-Alternative dazu: eine Web-App für Buchhaltung, Steuern und Rechnungen, die
du auf deinem eigenen Server betreibst.

**Für wen?** Freiberufler und Selbstständige mit EÜR, Kleinunternehmer nach § 19 UStG und kleine GmbHs oder
UGs mit Bilanz; Ist- oder Soll-Versteuerung, Kontenrahmen SKR03 oder SKR04. Die Steuerberatung
kann einen eigenen Zugang bekommen.

- **Ein Weg vom Beleg bis zum Finanzamt**: festschreiben, Zahlung zuordnen, Voranmeldung prüfen und senden
- **Nachprüfbar statt „vertrau uns“**: Jede Kennzahl führt zu den Rechnungen, Belegen und Zahlungen dahinter, und
  beim Umzug rechnet Haben deine alten Jahre nach, siehe [Woher weiß ich, dass die Zahlen stimmen?](#faq)
- **Für die GoBD gebaut**: Festschreibung per Postgres-Trigger, Audit-Log, Korrekturen nur über Storno
- **Deine Daten bleiben bei dir**: eigener Server, Schlüssel verschlüsselt, Jahresarchiv mit Prüfsummen; KI nur auf Wunsch, auch mit eigenem Modell auf deinem Server

## Funktionen

Kurz je Bereich; die Details stehen auf der verlinkten Seite der [Dokumentation](https://haben.app/).

| Bereich | Was Haben kann |
|---|---|
| 🧾 [Rechnungen](https://haben.app/rechnungen.html) | Live-Vorschau, ZUGFeRD/XRechnung (mit dem KoSIT-Validator geprüft), [eigene Layouts](https://haben.app/belegvorlagen.html) in Typst, Storno, Abschlags- und wiederkehrende Rechnungen, Mahnwesen mit Basiszinssatz von der Bundesbank, Versand per E-Mail |
| 📝 [Angebote](https://haben.app/angebote.html) | Optionale und alternative Positionen, Zahlungsplan mit Abschlagsrechnungen, mit einem Klick zur Rechnung |
| 📎 [Belege](https://haben.app/belege.html) | Hochladen per Drag-and-drop, Kamera oder E-Mail, aus Kundenportalen mit [Abgeholt](#rechnungen-aus-online-portalen); E-Rechnungen direkt gelesen, sonst optional per KI (Claude, Ollama, OpenRouter …); Dauerbelege, SEPA-Überweisung |
| 🏦 [Bankabgleich](https://haben.app/bank.html) | Automatischer Abruf über Enable Banking oder FinTS oder Import (DKB, N26, CAMT.053, PayPal, Stripe …), Vorschläge mit Begründung, Steuerzahlungen und Darlehen |
| 📤 [Voranmeldung](https://haben.app/umsatzsteuer.html) · [Abgabe an ELSTER](https://haben.app/elster-abgabe.html) | Kennzahlen aus den Buchungen (Ist oder Soll) mit Herkunft jeder Zahl, Zusammenfassende Meldung; Übermittlung per ERiC oder über Mein ELSTER, siehe [FAQ](#faq) |
| 📑 [Jahreserklärungen](https://haben.app/jahreserklaerung.html) · [Finanzamt](https://haben.app/finanzamt.html) | USt-Erklärung, Anlage EÜR, Gewinn für die Einkommensteuer; Bescheide und Nachrichten über ELSTER, Herabsetzung der Vorauszahlungen |
| 🏢 [GmbH und UG](https://haben.app/gmbh.html) | Bilanz und GuV, E-Bilanz per ERiC, Körperschaft- und Gewerbesteuer, Gesellschafter-Verrechnungskonto, Gewinnausschüttung mit Kapitalertragsteuer |
| 👥 [Lohn](https://haben.app/lohn.html) | Abrechnung nach dem Programmablaufplan des BMF, Minijob und Gesellschafter-Geschäftsführer, Lohnsteuer-Anmeldung über ELSTER, Lohnkonto |
| 📊 [Auswertungen](https://haben.app/auswertungen.html) | EÜR, BWA mit Vorjahresvergleich, offene Posten, Monatsverlauf, Jahresexport als ZIP mit SHA-256-Prüfsummen |
| 📚 [Buchhaltung](https://haben.app/buchhaltung.html) | Doppelte Buchführung nach SKR03/SKR04, Journal, Saldenliste, Kontenblätter, DATEV-Export |
| 📦 [Umzug](#haben-und-die-alternativen) | Aus [Lexware Office](https://haben.app/lexoffice.html), [sevDesk](https://haben.app/sevdesk.html), [FastBill](https://haben.app/fastbill.html), [MOCO](https://haben.app/moco.html), [BuchhaltungsButler](https://haben.app/buchhaltungsbutler.html), [Accountable](https://haben.app/accountable.html) oder als [JSON-Paket](https://haben.app/belegimport.html), mit Abgleich je Jahr |

Außerdem: [Fristen](https://haben.app/fristen.html) mit Kalender-Feed,
[Pauschalen](https://haben.app/pauschalen.html), [Kasse](https://haben.app/kasse.html),
[Anlagen und AfA](https://haben.app/anlagen.html), [CSV-Import](https://haben.app/csv-import.html),
[REST-API](https://haben.app/api.html), [Webhooks](https://haben.app/webhooks.html), [Dokumentenarchiv](https://haben.app/dokumentenarchiv.html),
[KI-Assistenten (MCP)](https://haben.app/ki-assistenten.html), [eigene Seiten](https://haben.app/eigene-seiten.html) im Menü,
Anmeldung mit [Passkey](https://haben.app/einrichtung.html#konto-anlegen) oder [Single Sign-on](https://haben.app/installation-sso.html),
Lesezugang für die [Steuerberatung](https://haben.app/steuerberatung.html),
installierbar als [App](https://haben.app/einrichtung.html#als-app-installieren);
[Barrierefreiheit](https://haben.app/barrierefreiheit.html): per Tastatur bedienbar, in der CI gegen WCAG 2.2 AA geprüft.

### Rechnungen aus Online-Portalen

Amazon, Google, Tesla, der Mobilfunkanbieter und Co. legen ihre Rechnungen nur in ihrem Kundenportal ab.
[Abgeholt](https://github.com/Speicherstadt/abgeholt) (in Entwicklung) holt sie dort ab, auf deinem eigenen Rechner,
und schickt sie über die [REST-API](https://haben.app/belege.html#belege-aus-der-rest-api) als Beleg an Haben.
Rechnungen, die per E-Mail kommen, holt Haben [selbst ab](https://haben.app/belege.html#belege-per-e-mail).

## Screenshots

<table>
  <tr>
    <td colspan="2"><a href="docs/screenshot-uebersicht.png?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-uebersicht-dunkel.png"><img src="docs/screenshot-uebersicht.png" alt="Übersicht in Haben: offene Forderungen, Umsatz, Umsatzsteuer-Zahllast, Kontostand und die nächsten Aufgaben"></picture></a><br><sub><b>Übersicht</b>: offene Forderungen, Umsatz, Zahllast und die nächsten Aufgaben</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screenshot-rechnung.png?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-rechnung-dunkel.png"><img src="docs/screenshot-rechnung.png" alt="Rechnungseditor mit Positionen links und Live-Vorschau des PDFs rechts"></picture></a><br><sub><b>Rechnung schreiben</b>: Vorschau des PDFs, während du tippst</sub></td>
    <td width="50%"><a href="docs/screenshot-bank.png?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-bank-dunkel.png"><img src="docs/screenshot-bank.png" alt="Bankabgleich: Umsatz von Rheinpixel GmbH mit dem Vorschlag Rechnung 2026-003 und dem Bild der Rechnung"></picture></a><br><sub><b>Bankabgleich</b>: Vorschlag mit Begründung, Enter ordnet zu</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screenshot-umsatzsteuer.png?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-umsatzsteuer-dunkel.png"><img src="docs/screenshot-umsatzsteuer.png" alt="Voranmeldung mit Kennzahlen 81, 86, 66 und 83 und dem Bereich zum Übermitteln an ELSTER"></picture></a><br><sub><b>Voranmeldung</b>: aus den Buchungen berechnet, direkt an ELSTER</sub></td>
    <td width="50%"><a href="docs/screenshot-auswertungen.png?raw=true"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-auswertungen-dunkel.png"><img src="docs/screenshot-auswertungen.png" alt="Auswertungen 2026 mit Einnahmen, Ausgaben, Gewinn und Monatsdiagramm"></picture></a><br><sub><b>Auswertungen</b>: EÜR nach Zufluss und Abfluss</sub></td>
  </tr>
</table>

## Haben und die Alternativen

Haben läuft auf deinem eigenen Server, ohne Abo. Der Umzug übernimmt Rechnungen, Belege, Buchungen und Kontakte und
gleicht je Jahr ab, damit du vor der Kündigung siehst, dass alles da ist.

| | Was es ist | Umzug nach Haben |
|---|---|---|
| Lexware Office (früher lexoffice) | Buchhaltung und Rechnungen als Cloud-Dienst im Abo | Über die Public API, eine Sicherung aus der Web-Oberfläche oder den DATEV-Export ([Umzug](https://haben.app/lexoffice.html)) |
| sevDesk | Buchhaltung und Rechnungen als Cloud-Dienst im Abo | Mit API-Token samt Anlagen, ohne ihn per Sicherung aus der Web-Oberfläche oder über die Exporte ([Umzug](https://haben.app/sevdesk.html)) |
| FastBill | Rechnungen und Buchhaltung online im Abo | Rechnungen, Gutschriften, Ausgaben, Einnahmen, Angebote, Kunden und Artikel über die API ([Umzug](https://haben.app/fastbill.html)) |
| MOCO | Projekte, Zeiterfassung und Rechnungen für Agenturen im Abo | Rechnungen mit Stornos und Zahlungen, Angebote und Kontakte über die API ([Umzug](https://haben.app/moco.html)) |
| BuchhaltungsButler · Accountable | Online-Buchhaltung im Abo | Aus den Exportdateien (DATEV-Buchungsstapel und Belege) ([BuchhaltungsButler](https://haben.app/buchhaltungsbutler.html), [Accountable](https://haben.app/accountable.html)) |
| DATEV | Software und Datenformat der Steuerberatung | Kein Umzug nötig: Du buchst in Haben, die Steuerberatung bekommt einen [Lesezugang](https://haben.app/steuerberatung.html) oder den DATEV-Buchungsstapel |

## Schnellstart

Haben läuft als vier Container: die App (`tristanteu/haben`, amd64 und arm64), PostgreSQL, Caddy für HTTPS und ein
tägliches Backup mit restic.
Du brauchst einen Linux-Server mit Docker oder Podman und eine Domain, die auf ihn zeigt (Ports 80 und 443),
denn Passkeys funktionieren nur über HTTPS.

Keinen eigenen Server oder keine eigene IT? Dann hosten wir es für dich bei [Haben Cloud](https://haben.cloud/), oder ein IT-Dienstleister aus dem [Partnerprogramm](https://speicherstadt.org/partner/) richtet es dir ein.

Such dir den Weg aus, der zu deinem Server passt:

- **Docker Compose:** `compose.yml` und `.env` aus dem aktuellen Release holen, `.env` ausfüllen, dann
  `docker compose up -d`. Die Befehle stehen unter [Docker Compose](https://haben.app/installation.html#docker-compose).
- **Podman Quadlets:** Dateien, Secrets und Start unter [Podman Quadlets](https://haben.app/installation.html#podman-quadlets).
- **Vorlagen:** [Synology](https://haben.app/synology.html) und [TrueNAS](https://haben.app/truenas.html) (beide ohne
  Kommandozeile), [Unraid](https://haben.app/unraid.html), [Coolify](https://haben.app/coolify.html) und ein Helm-Chart
  für [Kubernetes](https://haben.app/kubernetes.html).
- **Von einem Agenten:** Gib Claude Code oder einem anderen Coding-Agenten dieses Repository und SSH-Zugang zu deinem
  Server und sag: „Setz Haben auf meinem Server auf, nach der [Installationsanleitung](https://haben.app/installation.html).“

Danach öffnest du **https://deine-domain**, legst dein Konto an und richtest Firmendaten, Nummernkreis und ELSTER ein,
wie in [Erste Schritte](https://haben.app/einrichtung.html) beschrieben. ERiC für die ELSTER-Übermittlung steht in
[Anbindungen](https://haben.app/installation-anbindungen.html), Backup und Updates in
[Backup und Updates](https://haben.app/installation-backup.html), alle Umgebungsvariablen in
[Konfiguration](https://haben.app/installation-konfiguration.html).

> [!IMPORTANT]
> Sichere `AUTH_SECRET`, `ENCRYPTION_KEY` und `RESTIC_PASSWORD` zusätzlich an einem zweiten Ort.
> Für Quadlets heißen die Secrets `haben-auth-secret`, `haben-encryption-key` und `haben-restic-password`.
> Ohne diese Werte sind die verschlüsselten Daten nicht wiederherstellbar, siehe
> [Backup und Wiederherstellen](https://haben.app/installation-backup.html#backup-und-wiederherstellen).

## FAQ

<details>
<summary><b>Was kostet Haben?</b></summary>

Die Software ist kostenlos (AGPL). Du brauchst nur einen Server, etwa einen VPS ab rund 5 € im Monat.
</details>

<details>
<summary><b>Woher weiß ich, dass die Zahlen stimmen?</b></summary>

Du kannst nachrechnen: Vor dem Umzug rechnet Haben deine alten Jahre nach, zum Vergleich mit deinen Voranmeldungen
und dem Abschluss der Steuerberatung ([Abgleich je Jahr](https://haben.app/umzug.html#schritt-5-abgleich-je-jahr)).
Danach führt jede Kennzahl zu den Rechnungen, Belegen und Zahlungen dahinter
([Abgleich im Journal](https://haben.app/buchhaltung.html#abgleich-im-journal)), und das Änderungsprotokoll ist eine
versiegelte Hashkette ([Hash-Kette und Siegel](https://haben.app/buchhaltung.html#manipulationserkennung-hash-kette-und-siegel)).

Nachprüfbar heißt nicht geprüft: Ein Testat gibt es nicht, und eine falsch verstandene Steuerregel rechnet Haben
nachvollziehbar falsch. Die fachliche Prüfung bleibt bei dir und deiner Steuerberatung.
</details>

<details>
<summary><b>Ist Haben GoBD-konform?</b></summary>

Haben setzt die technischen Anforderungen der GoBD um: Gebuchtes wird festgeschrieben und lässt sich nur per Storno
korrigieren, jede Änderung steht im Audit-Log, und das Jahresarchiv hat SHA-256-Prüfsummen. Zur Ordnungsmäßigkeit
gehören außerdem dein Betrieb (Backups, Aufbewahrung) und deine Verfahrensdokumentation: Haben erzeugt sie als Vorlage aus
der eigenen Instanz, zum Ergänzen und Gegenlesen durch die Steuerberatung ([Verfahrensdokumentation](https://haben.app/verfahrensdokumentation.html)).
Ein Testat für die Software gibt es nicht. Siehe [Buchhaltung in Haben](https://haben.app/buchhaltung.html).
</details>

<details>
<summary><b>Wie kommen Voranmeldung und Erklärungen zu ELSTER?</b></summary>

Direkt aus Haben oder über das Portal Mein ELSTER ([alle Wege im Vergleich](https://haben.app/elster-abgabe.html)):
- **Direkt aus Haben** per ERiC, für Voranmeldung, Umsatzsteuererklärung und Anlage EÜR, dazu Bescheide
  aus dem ELSTER-Postfach. Dafür brauchst du eine eigene Hersteller-ID; die Beantragung dauert Tage bis Wochen
  ([ELSTER einrichten](https://haben.app/einrichtung-elster.html)).
- **Über Mein ELSTER**, ohne Hersteller-ID: Die Voranmeldung lädst du als XML-Datei hoch. Voranmeldung, Umsatzsteuererklärung, Anlage EÜR
  und den Gewinn in der Einkommensteuererklärung trägt die Browser-Erweiterung [Haben für Mein ELSTER](https://haben.app/elster-mit-erweiterung.html)
  ein (für Chrome, Firefox und Edge aus deren Stores), oder ein [KI-Assistent](https://haben.app/elster-mit-assistent.html) wie Claude in Chrome.
  Absenden machst du dort selbst; die Abgabe der Voranmeldung vermerkst du danach in Haben mit Transferticket und Protokoll.
</details>

<details>
<summary><b>Kann meine Steuerberatung damit arbeiten?</b></summary>

Ja, mit einem [eigenen Zugang](https://haben.app/steuerberatung.html), der nur lesen kann, oder über den
[DATEV-Export](https://haben.app/exporte.html#datev-export-für-die-steuerberatung) im Kontenrahmen SKR03 oder SKR04.
</details>

<details>
<summary><b>Können mehrere Personen Haben nutzen?</b></summary>

Haben ist für dich und deine eigene Firma gedacht: Im Standardmodus gibt es genau einen Inhaber mit allen Rechten. Dazu kannst du deine
Steuerberatung per Einladungslink mit einem [Zugang, der nur lesen kann](https://haben.app/steuerberatung.html), dazuholen.
Mit [Single Sign-on](https://haben.app/installation-sso.html) sind auch mehrere Inhaber
möglich; die Rolle kommt dann bei jeder Anmeldung aus der Gruppe im Anmeldedienst.
</details>

<details>
<summary><b>Kann ich Claude oder andere Agenten mit meiner Buchhaltung nutzen?</b></summary>

Ja, über MCP, und nur lesend: „Welche Rechnungen sind überfällig?“ Buchen und Senden an ELSTER
machst du weiter selbst. Siehe [KI-Assistenten (MCP)](https://haben.app/ki-assistenten.html). Für
eigene Werkzeuge und Automationen gibt es die [REST-API](https://haben.app/api.html).
</details>

<details>
<summary><b>Ist das sicher?</b></summary>

Wir prüfen automatisiert, und du kannst es auch: Der Code ist offen. Ein unabhängiges Audit gibt es bisher nicht.

- **Automatisiert geprüft:** mit Cloudflares [Security Audit Skill](https://github.com/cloudflare/security-audit-skill) und
  `/security-review` von Claude Code. Lass deinen Agenten gern selbst über dieses Repository laufen.
- **Abgesichert:** Zugangsdaten verschlüsselt in der Datenbank, ERiC getrennt vom App-Prozess, Rollen für Inhaber und
  Steuerberatung, Festschreibung per Datenbank-Trigger, Änderungsprotokoll als Hashkette.
- **Wenige Abhängigkeiten:** Was mit wenigen Zeilen eigenem Code geht, holt Haben nicht als Paket dazu: Jedes Paket
  weniger ist eine mögliche Lücke und ein Update weniger. Die App kommt mit gut zwanzig direkten Paketen zur Laufzeit
  aus, ohne Komponentenbibliothek, mit schlichtem CSS.
- **Aktuell gehalten:** Renovate bringt Updates der Abhängigkeiten als Pull Request durch die CI; bekannte Lücken
  (Dependabot-Warnungen und OSV-Datenbank) behebt es außerhalb des Zeitplans, siehe
  [SECURITY.md](SECURITY.md#abhängigkeiten-aktuell-halten).
- **Offen für alle:** Jeder kann den Code lesen und Lücken melden, bitte vertraulich wie in [SECURITY.md](SECURITY.md)
  beschrieben.
</details>

<details>
<summary><b>Wird Haben mit KI entwickelt?</b></summary>

Ja, zu einem großen Teil mit Coding-Agenten, aber nicht ungeprüft: Jede Änderung bringt Tests mit, frische Agenten
reviewen sie und melden nur, was ein fehlschlagender Test belegt, und gemergt wird von einem Menschen. Die fachliche
Prüfung durch eine Steuerberatung ersetzt das nicht. Wie das abläuft, an einem echten Beispiel:
[Agentic Engineering bei Haben](https://haben.app/agentic-engineering.html).
</details>

## Dokumentation

Alles im Detail, mit Suche: **https://haben.app/**. Zum Einstieg [Erste Schritte](https://haben.app/einrichtung.html)
und [ELSTER einrichten](https://haben.app/einrichtung-elster.html), zum Hintergrund
[Buchhaltung in Haben](https://haben.app/buchhaltung.html) mit den [Buchungssätzen](https://haben.app/buchhaltung-buchungssaetze.html),
zum Stand die [Roadmap](https://haben.app/roadmap.html).

## Entwicklung

[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Bun](https://img.shields.io/badge/Bun-000000?logo=bun&logoColor=white)](https://bun.sh)
[![TanStack](https://img.shields.io/badge/TanStack-Start%20%7C%20Router-ff4154?logo=reactquery&logoColor=white)](https://tanstack.com/start)
[![React](https://img.shields.io/badge/React-149eca?logo=react&logoColor=white)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-646cff?logo=vite&logoColor=white)](https://vite.dev)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Drizzle-4169e1?logo=postgresql&logoColor=white)](https://orm.drizzle.team)

Voraussetzungen: Bun in der Version aus `packageManager` in `package.json`, Git und PostgreSQL 19. Bun ist Laufzeit und Paketmanager zugleich.

```bash
bun install
cp apps/web/.env.example apps/web/.env   # DATABASE_URL, BETTER_AUTH_SECRET, HABEN_ENCRYPTION_KEY eintragen
bun run db:migrate
bun run dev                               # http://localhost:3000
```

Oder ohne Bun und PostgreSQL auf dem Rechner, mit Docker: `docker compose up` im Hauptordner startet Datenbank,
Migrationen und Dev-Server mit Neuladen beim Speichern
([Mit Docker Compose](https://haben.app/entwicklung.html#mit-docker-compose)).

Aufbau und Abläufe beschreibt die [Architektur](https://haben.app/architektur.html), alles Weitere [Entwicklung](https://haben.app/entwicklung.html).

| Paket | Inhalt |
|---|---|
| `apps/web` | Oberfläche, Server Functions, Datenbank, Anmeldung |
| `packages/core` | Beträge, Zeiträume, Voranmeldung, EÜR, Buchungssätze, Zuordnungsvorschläge |
| `packages/dokumente` | Druckfertige Dokumente aus Habens Daten: Rechnungs-PDF, Angebot, Mahnung, Lohn- und Steuerdokumente; E-Rechnung daraus |
| `packages/elster` | ERiC-Anbindung im Worker-Prozess, XML für Anmeldungen und Erklärungen, Postfach |
| `packages/import` | Kontoauszüge und Zahlungsdienstleister, Kontoabruf (Enable Banking, FinTS), DATEV, Umzug aus Lexware Office und sevDesk, CSV-Import |
| [bausteine](https://github.com/Speicherstadt/bausteine) | Mit anderen Apps geteilt: Format der E-Rechnung, unveränderbare Ablage nach GoBD, Bausteine für Anmeldung, Mail und MCP |
| `apps/elster-helfer` | Browser-Erweiterung „Haben für Mein ELSTER“ (TypeScript, Vite): trägt die Werte aus Haben in die Formulare ein |
| `apps/firmenportal` | [Firmenportal](https://haben.app/installation-instanzen.html#firmenportal) für mehrere Firmen mit je eigener Instanz: zeigt nach der Anmeldung per SSO die eigenen Firmen, ohne Datenbank |

## Mitwirken

Fehler und Ideen gern als Issue. Wer mitbauen will, sucht sich eine Aufgabe im [Project „Roadmap Haben“](https://github.com/orgs/Speicherstadt/projects/3) aus, etwa mit dem Label `einstieg`, und kommentiert im Issue `/übernehmen`. Wie es dann bis zum Merge weitergeht, zeigt [Agentic Engineering bei Haben](https://haben.app/agentic-engineering.html).
Was vor einem Pull Request laufen muss und was er enthält, steht unter [Mitwirken](https://haben.app/mitwirken.html). Programmieren musst du dafür nicht: Wissen zu Steuern und Buchhaltung hilft genauso.

---

<div align="center">

⭐ **Gefällt dir Haben?** Ein [Stern auf GitHub](https://github.com/Speicherstadt/haben) hilft anderen, es zu finden.

[Fehler melden](https://github.com/Speicherstadt/haben/issues/new) &nbsp;·&nbsp; [Idee besprechen](https://github.com/Speicherstadt/haben/discussions/categories/ideas) &nbsp;·&nbsp; [Frage stellen](https://github.com/Speicherstadt/haben/discussions/categories/q-a) &nbsp;·&nbsp; [Discord](https://discord.gg/CT2GQytSYH)

Weitere Open-Source-Apps für deinen eigenen Server, etwa für Mail, Office-Dokumente und ein Dokumentenarchiv: **[speicherstadt.org](https://speicherstadt.org)**

<sub>Lizenz: <a href="LICENSE">AGPL-3.0</a> · © Tristan Teufel und Mitwirkende · Spiegel: <a href="https://git.speicherstadt.org/speicherstadt/haben">git.speicherstadt.org</a><br>
Wer eine veränderte Fassung von Haben für andere übers Netz betreibt, muss ihnen den Quellcode anbieten (§ 13 AGPL); der Link steht in der Navigation. Für IT-Dienstleister, Hoster und Steuerberatungen: <a href="https://speicherstadt.org/partner/">Partnerprogramm</a>.<br>
Haben ist keine Steuerberatung. Konten, Kategorien und Aufbewahrung vor dem Echtbetrieb mit deiner Steuerberatung abgleichen.<br>
ELSTER ist eine Marke der Finanzverwaltung; Lexware Office (lexoffice), sevDesk, FastBill, MOCO, BuchhaltungsButler, Accountable und DATEV sind Marken ihrer Inhaber. Haben steht weder mit der Finanzverwaltung noch mit diesen Unternehmen in Verbindung.</sub>

</div>
