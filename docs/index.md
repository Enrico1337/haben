---
title: Open-Source-Buchhaltung für Freiberufler, selbst gehostet
description: >-
  Haben: Rechnungen mit E-Rechnung, Belege, Bankabgleich, EÜR oder Bilanz und die Steuern direkt an
  ELSTER – auf deinem eigenen Server, ohne Abo. Ein Rundgang in Bildern.
image: social-preview.png
hide:
  - navigation
  - toc
---

<!-- Die Seite zum Weitergeben: was Haben kann, in Bildern. Betrieb und Details stehen auf den
     verlinkten Seiten; die Bilder entstehen mit bun run docs:screenshots (entwicklung.md). -->

<div class="showcase-hero" markdown>

<p class="showcase-kicker">Open-Source-Buchhaltung, selbst gehostet</p>

# Haben ist, was dir gehört.

<p class="showcase-claim">Rechnungen, Belege und Steuern auf deinem eigenen Server, von der E-Rechnung bis
zur Voranmeldung an ELSTER. Ohne Abo, für alle, die lieber arbeiten als buchen.</p>

[Installieren](installation.md){ .md-button .md-button--primary } [Ohne eigenen Server](https://haben.cloud/){ .md-button }

<p class="showcase-hinweis" markdown><strong>Beta:</strong> vor jedem Update ein Backup. [Alle Funktionen im Detail](ueberblick.md)</p>

</div>

<div class="showcase-shot showcase-shot--hero" markdown>
![Übersicht in Haben: offene Forderungen, Umsatz, Umsatzsteuer-Zahllast, Kontostand und die nächsten Aufgaben](screenshot-uebersicht.png#only-light){ .showcase-breit width="1440" height="900" }
![Übersicht in Haben: offene Forderungen, Umsatz, Umsatzsteuer-Zahllast, Kontostand und die nächsten Aufgaben](screenshot-uebersicht-dunkel.png#only-dark){ .showcase-breit width="1440" height="900" }
![Übersicht am Handy: die nächsten Aufgaben, offene Forderungen, Umsatz, Zahllast und Kontostand](screenshot-mobil.png#only-light){ .showcase-schmal width="390" height="844" loading="lazy" }
![Übersicht am Handy: die nächsten Aufgaben, offene Forderungen, Umsatz, Zahllast und Kontostand](screenshot-mobil-dunkel.png#only-dark){ .showcase-schmal width="390" height="844" loading="lazy" }
</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Rechnungen</span>

## Das PDF entsteht, während du tippst

Positionen links, die fertige Rechnung rechts. Beim Festschreiben wird sie zur E-Rechnung nach
ZUGFeRD oder XRechnung, geprüft mit dem Validator der KoSIT. Abschlags- und wiederkehrende
Rechnungen, Mahnungen und Versand per E-Mail gehören dazu.

[Rechnungen und E-Rechnung](rechnungen.md)
</div>
<div class="showcase-shot" markdown>
![Rechnungseditor mit Positionen links und Live-Vorschau des PDFs rechts](screenshot-rechnung.png#only-light){ .showcase-breit width="1440" height="900" loading="lazy" }
![Rechnungseditor mit Positionen links und Live-Vorschau des PDFs rechts](screenshot-rechnung-dunkel.png#only-dark){ .showcase-breit width="1440" height="900" loading="lazy" }
![Rechnungsentwurf am Handy: Kunde, Datum und Zahlungsziel, unten Vorschau und Festschreiben](screenshot-rechnung-mobil.png#only-light){ .showcase-schmal width="390" height="844" loading="lazy" }
![Rechnungsentwurf am Handy: Kunde, Datum und Zahlungsziel, unten Vorschau und Festschreiben](screenshot-rechnung-mobil-dunkel.png#only-dark){ .showcase-schmal width="390" height="844" loading="lazy" }
</div>
</div>

<div class="showcase-feature showcase-feature--flip" markdown>
<div markdown>
<span class="showcase-kicker">Belege</span>

## Egal, wie der Beleg ankommt

Per Drag-and-drop, mit der Kamera am Handy oder als Anhang an eine E-Mail. E-Rechnungen liest
Haben direkt, alles andere auf Wunsch per KI – auch mit einem eigenen Modell auf deinem Server.
Du prüfst, wählst die Kategorie und buchst.

[Belege](belege.md)
</div>
<div class="showcase-shot" markdown>
![Gebuchte Mobilfunkrechnung der Funknetz Mobil GmbH: links das Original, rechts Belegdaten und Positionen mit Kategorie, Betrag und Satz](screenshot-belege.png#only-light){ .showcase-breit width="1440" height="900" loading="lazy" }
![Gebuchte Mobilfunkrechnung der Funknetz Mobil GmbH: links das Original, rechts Belegdaten und Positionen mit Kategorie, Betrag und Satz](screenshot-belege-dunkel.png#only-dark){ .showcase-breit width="1440" height="900" loading="lazy" }
![Gebuchte Mobilfunkrechnung der Funknetz Mobil GmbH am Handy mit dem Original](screenshot-belege-mobil.png#only-light){ .showcase-schmal width="390" height="844" loading="lazy" }
![Gebuchte Mobilfunkrechnung der Funknetz Mobil GmbH am Handy mit dem Original](screenshot-belege-mobil-dunkel.png#only-dark){ .showcase-schmal width="390" height="844" loading="lazy" }
</div>
</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Bankabgleich</span>

## Enter, und die Zahlung ist zugeordnet

Die Umsätze kommen über Enable Banking (PSD2) oder FinTS von selbst oder als Datei von DKB, ING, N26,
PayPal, Stripe und vielen anderen.
Zu jedem Umsatz schlägt Haben die passende Rechnung oder den Beleg vor und sagt, warum: Betrag,
Rechnungsnummer, IBAN, Name.

[Bankimport und Abgleich](bank.md)
</div>
<div class="showcase-shot" markdown>
![Bankabgleich: Umsatz von Rheinpixel GmbH mit dem Vorschlag Rechnung 2026-003 und dem Bild der Rechnung](screenshot-bank.png#only-light){ .showcase-breit width="1440" height="900" loading="lazy" }
![Bankabgleich: Umsatz von Rheinpixel GmbH mit dem Vorschlag Rechnung 2026-003 und dem Bild der Rechnung](screenshot-bank-dunkel.png#only-dark){ .showcase-breit width="1440" height="900" loading="lazy" }
![Bankabgleich am Handy: Umsatz von Rheinpixel GmbH mit dem Vorschlag Rechnung 2026-003](screenshot-bank-mobil.png#only-light){ .showcase-schmal width="390" height="844" loading="lazy" }
![Bankabgleich am Handy: Umsatz von Rheinpixel GmbH mit dem Vorschlag Rechnung 2026-003](screenshot-bank-mobil-dunkel.png#only-dark){ .showcase-schmal width="390" height="844" loading="lazy" }
</div>
</div>

<div class="showcase-feature showcase-feature--flip" markdown>
<div markdown>
<span class="showcase-kicker">Umsatzsteuer</span>

## Die Voranmeldung rechnet sich selbst

Jede Kennzahl kommt aus den Buchungen, nach Ist oder Soll, und du siehst, woher jede Zahl stammt.
Gesendet wird direkt per ERiC an ELSTER oder, ganz ohne Hersteller-ID, über Mein ELSTER.

[Umsatzsteuer-Voranmeldung](umsatzsteuer.md)
</div>
<div class="showcase-shot" markdown>
![Voranmeldung mit Kennzahlen 81, 86, 66 und 83 und dem Bereich zum Übermitteln an ELSTER](screenshot-umsatzsteuer.png#only-light){ .showcase-breit width="1440" height="900" loading="lazy" }
![Voranmeldung mit Kennzahlen 81, 86, 66 und 83 und dem Bereich zum Übermitteln an ELSTER](screenshot-umsatzsteuer-dunkel.png#only-dark){ .showcase-breit width="1440" height="900" loading="lazy" }
![Voranmeldung am Handy: Zahllast und Kennzahlen 81, 86 und 66](screenshot-umsatzsteuer-mobil.png#only-light){ .showcase-schmal width="390" height="844" loading="lazy" }
![Voranmeldung am Handy: Zahllast und Kennzahlen 81, 86 und 66](screenshot-umsatzsteuer-mobil-dunkel.png#only-dark){ .showcase-schmal width="390" height="844" loading="lazy" }
</div>
</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Auswertungen</span>

## Wie läuft das Jahr?

Einnahmen, Ausgaben und Gewinn nach Monaten, die Anlage EÜR, offene Posten. Zum Jahresende das
ganze Jahr als ZIP mit Prüfsummen – für die Aufbewahrung und für die Steuerberatung.

[Auswertungen und Jahresexport](auswertungen.md)
</div>
<div class="showcase-shot" markdown>
![Auswertungen 2026 mit Einnahmen, Ausgaben, Gewinn und Monatsdiagramm](screenshot-auswertungen.png#only-light){ .showcase-breit width="1440" height="900" loading="lazy" }
![Auswertungen 2026 mit Einnahmen, Ausgaben, Gewinn und Monatsdiagramm](screenshot-auswertungen-dunkel.png#only-dark){ .showcase-breit width="1440" height="900" loading="lazy" }
![Auswertungen 2026 am Handy mit Einnahmen, Ausgaben, Gewinn und offenen Forderungen](screenshot-auswertungen-mobil.png#only-light){ .showcase-schmal width="390" height="844" loading="lazy" }
![Auswertungen 2026 am Handy mit Einnahmen, Ausgaben, Gewinn und offenen Forderungen](screenshot-auswertungen-mobil-dunkel.png#only-dark){ .showcase-schmal width="390" height="844" loading="lazy" }
</div>
</div>

<div class="showcase-feature showcase-feature--flip" markdown>
<div markdown>
<span class="showcase-kicker">Umzug</span>

## Umziehen und prüfen, dass alles da ist

Rechnungen, Belege, Kontakte und Buchungen ziehen aus Lexware Office, sevDesk, FastBill,
BuchhaltungsButler und Accountable mit um, Rechnungen, Angebote und Kontakte aus MOCO; die Originale
bleiben im Archiv. Ein Abgleich je Jahr zeigt,
dass alles da ist, bevor du kündigst.

[Lexware Office](lexoffice.md) · [sevDesk](sevdesk.md) · [FastBill](fastbill.md) · [MOCO](moco.md) · [BuchhaltungsButler](buchhaltungsbutler.md) · [Accountable](accountable.md) · [Papierkram](papierkram.md) · [CSV-Import](csv-import.md)
</div>
<div class="showcase-shot" markdown>
![Umzug aus Lexware Office unter Einstellungen › Import](screenshot-archiv-oben.png#only-light){ .showcase-breit width="1440" height="900" loading="lazy" }
![Umzug aus Lexware Office unter Einstellungen › Import](screenshot-archiv-oben-dunkel.png#only-dark){ .showcase-breit width="1440" height="900" loading="lazy" }
![Umzug aus Lexware Office am Handy](screenshot-archiv-mobil.png#only-light){ .showcase-schmal width="390" height="844" loading="lazy" }
![Umzug aus Lexware Office am Handy](screenshot-archiv-mobil-dunkel.png#only-dark){ .showcase-schmal width="390" height="844" loading="lazy" }
</div>
</div>

<div class="showcase-center" markdown>

<span class="showcase-kicker">GmbH und UG</span>

## Auch mit Bilanz

</div>

<div class="showcase-cards" markdown>
<div markdown>
**🏢 Bilanz und GuV**

Doppelte Buchführung nach SKR03 oder SKR04, Jahresabschluss und E-Bilanz an das Finanzamt.
[GmbH und UG](gmbh.md)
</div>
<div markdown>
**📑 Steuererklärungen**

Körperschaft- und Gewerbesteuer neben der Umsatzsteuer, über ELSTER.
[Jahreserklärungen](jahreserklaerung.md)
</div>
<div markdown>
**👥 Lohn**

Abrechnung mit Lohnsteuer-Anmeldung, im Einzelunternehmen wie in der GmbH, dort auch für den
Gesellschafter-Geschäftsführer.
[Lohn](lohn.md)
</div>
<div markdown>
**💼 Gesellschafter**

Verrechnungskonto und Gewinnausschüttung mit Kapitalertragsteuer.
[Gewinnausschüttung](gmbh-abschluss.md#gewinnausschüttung-gmbh-und-ug)
</div>
</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Am Handy</span>

## Wie eine App. Ohne App Store.

Haben lässt sich auf dem Handy und am Desktop als App installieren. Den Beleg fotografierst oder
teilst du direkt hinein, die Übersicht hast du unterwegs dabei.

[Als App installieren](einrichtung.md#als-app-installieren)
</div>
<div class="showcase-phone" markdown>
![Übersicht am Handy: die nächsten Aufgaben, offene Forderungen, Umsatz, Zahllast und Kontostand](screenshot-mobil.png#only-light){ width="390" height="844" loading="lazy" }
![Übersicht am Handy: die nächsten Aufgaben, offene Forderungen, Umsatz, Zahllast und Kontostand](screenshot-mobil-dunkel.png#only-dark){ width="390" height="844" loading="lazy" }
</div>
</div>

<div class="showcase-center" markdown>

## Und warum Haben?

<p class="showcase-claim">Digitale Souveränität fängt mit deinen eigenen Büchern an. 🇩🇪 🇪🇺</p>

</div>

<div class="showcase-cards showcase-cards--sechs" markdown>
<div markdown>
**🏠 Deine Daten bleiben bei dir**

Auf deinem Server, Zugangsdaten verschlüsselt. Kein Dienst liest deine Rechnungen mit, solange du keinen einschaltest.
</div>
<div markdown>
**💶 Kein Abo**

Haben ist Open Source unter AGPL-3.0. Bezahlt wird nur der Server.
</div>
<div markdown>
**🔒 GoBD von Anfang an**

Festschreibung in der Datenbank, Audit-Log, Korrekturen nur per Storno.
</div>
<div markdown>
**📮 Direkt ans Finanzamt**

Voranmeldung, Zusammenfassende Meldung und Jahreserklärungen über ELSTER.
</div>
<div markdown>
**🧮 Zahlen zum Nachrechnen**

Unter jeder Kennzahl die Belege dahinter, das Journal
[gegen Belege, Anmeldungen und Kontoauszüge geprüft](buchhaltung.md#abgleich-im-journal), vor dem Umzug
[deine alten Jahre zum Vergleich](umzug.md#schritt-5-abgleich-je-jahr).
</div>
<div markdown>
**🤝 Mit deiner Steuerberatung**

[Eigener Zugang](steuerberatung.md), der nur lesen kann, oder
[DATEV-Export](exporte.md#datev-export-für-die-steuerberatung) in SKR03 oder SKR04.
</div>
</div>

<p class="showcase-nachsatz" markdown>Code, Roadmap und jedes Review sind öffentlich: [Mitmachen](mitwirken.md) kannst du auch ohne zu
programmieren. Gebaut wird mit Agenten, gemergt von einem Menschen: [Agentic Engineering bei Haben](agentic-engineering.md).</p>

<a id="was-du-brauchst"></a>

<div class="showcase-center" markdown>

## Selbst betreiben oder betreiben lassen

<p class="showcase-claim">Die Software ist dieselbe. Der Unterschied ist, wer sich um Server,
Updates und Backups kümmert.</p>

</div>

<div class="showcase-cards" markdown>
<div markdown>
**🖥️ Einen Server**

Linux mit Docker oder Podman, etwa ein VPS ab rund 5 € im Monat, und eine Domain für HTTPS.
[Installation](installation.md)
</div>
<div markdown>
**📦 Oder dein NAS**

Vorlagen für [Synology](synology.md) und [TrueNAS](truenas.md) ohne Kommandozeile, dazu
[Unraid](unraid.md) und [Coolify](coolify.md).
</div>
<div markdown>
**🤖 Einrichten lassen**

Wer nicht selbst installieren will, gibt Claude Code oder einem anderen Agenten SSH-Zugang zum Server
und die [Installationsanleitung](installation.md).
</div>
<div markdown>
**☁️ Oder gehostet**

[Haben Cloud](https://haben.cloud/): deine Instanz auf Servern in Deutschland, mit
Updates, Backups und Hersteller-ID für ELSTER. [Ohne eigenen Server](gehostet.md)
</div>
</div>

<div class="showcase-hero" markdown>

## Deine Bücher. <span class="showcase-akzent">Dein Server.</span>

<p class="showcase-claim">Gemacht für Freiberufler, Selbstständige, Kleinunternehmer und kleine GmbHs
und UGs.</p>

[Installieren](installation.md){ .md-button .md-button--primary } [Mitwirken](mitwirken.md){ .md-button } [Quellcode auf GitHub](https://github.com/Speicherstadt/haben){ .md-button }

</div>
