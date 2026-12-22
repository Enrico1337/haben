---
title: "Roadmap: was als Nächstes kommt"
description: >-
  Wo die Planung von Haben steht, was bewusst nicht kommt, was ohne Zertifizierung nicht geht und
  was blockiert ist.
---

# Roadmap

Was als Nächstes kommt, steht im **[Project „Roadmap Haben“ auf GitHub](https://github.com/orgs/Speicherstadt/projects/3)**.
Jede Karte ist ein Issue oder ein Entwurf, mit Aufwand, Bereich und Hinweis:

| Spalte | Bedeutung |
| --- | --- |
| Später | Kommt nach den geplanten Karten |
| Geplant | Wird gebaut, von oben nach unten |
| In Arbeit | Jemand baut daran |
| Im nächsten Release | Umgesetzt und gemergt, kommt mit der nächsten Version |
| Erledigt | Veröffentlicht; das Issue ist geschlossen. Fehlt danach etwas, gern ein neues Issue mit Verweis auf das alte |

Die Reihenfolge: zuerst Fehler bei Steuer und Buchung, dann kleine Wünsche aus dem Alltag, dann was
Freiberuflern und kleinen GmbHs beim Buchen am meisten fehlt. Wünsche kommen als
[Issue](https://github.com/Speicherstadt/haben/issues/new/choose); beim Einordnen bekommt jedes Issue einen kurzen
Kommentar, ob und wo es ins Board kommt, oder eine Rückfrage; was umgesetzt ist, steht im jeweiligen
Kapitel der Doku und in den [Releases](https://github.com/Speicherstadt/haben/releases).

## In Abstimmung

- **Ist-Kosten je Kostenstelle über die REST-API**, damit Projektwerkzeuge gebuchte Kosten mit ihrer Planung
  vergleichen können: Vorschlag und Abnahmefall in [#1957](https://github.com/Speicherstadt/haben/issues/1957),
  noch nicht verfügbar. Heute zeigt die [Kostenstellenauswertung](buchhaltung.md#kostenstellen) die Beträge.

## Bewusst nicht

| Thema | Grund |
| --- | --- |
| Lagerbestand und Bestellungen an Lieferanten | Kein Kern einer Buchhaltung; gehört in eine Warenwirtschaft. Haben setzt bei der Rechnung des Lieferanten an ([#1528](https://github.com/Speicherstadt/haben/issues/1528)) |
| Private Einkommensteuererklärung | Arbeitslohn, Vorsorge, Kinder und Belege der vorausgefüllten Steuererklärung gehören zum Haushalt, nicht in die Buchhaltung des Betriebs; den Gewinn liefert Haben [für die Einkommensteuer](jahreserklaerung.md#für-die-einkommensteuer) ([#2739](https://github.com/Speicherstadt/haben/issues/2739)) |
| Eigener Suchdienst (Elasticsearch, Meilisearch, Typesense o. Ä.) | Die Schnellsuche bleibt in PostgreSQL: keine Kopie der Finanzdaten außerhalb der Datenbank, Rechte und Backup an einer Stelle. Mit den Mengen aus #617 bleibt sie unter 100 ms (p95). Neu bewertet wird erst, wenn sie das trotz Index und Abfrage nicht mehr schafft oder unscharfe Suche gewünscht wird ([Entscheidung](adr/suche-postgres.md), [#1051](https://github.com/Speicherstadt/haben/issues/1051)) |
| Stoppuhr, Projektverwaltung mit Budget und Laufzeit je Projekt oder Kunde, Teamplanung und Kalenderabgleich in beide Richtungen | Gehören in eigene Werkzeuge; den Rahmen eines Auftrags bildet die [Auftragsbestätigung](angebote.md#rechnungen-zur-auftragsbestätigung) ab (neue Rechnungen übernehmen je Position den offenen Rest, bei Überschreitung ein Hinweis, [#3537](https://github.com/Speicherstadt/haben/issues/3537)); abrechenbare Leistungen erfasst Haben selbst oder übernimmt sie über die API („Abrechenbare Leistungen“, [#417](https://github.com/Speicherstadt/haben/issues/417), [#2640](https://github.com/Speicherstadt/haben/issues/2640)) |
| Eigene Shop-Anbindungen, Bestellungen und Versand | Abrechnungen der Zahlungsdienste, API und n8n decken das ab. Bestellungen mit Status, Druck-Buttons, Sendungsnummern und Webhook-Aktionen würden Haben zum Versandtool machen; eigene Seiten bekommen bewusst keine Anmeldung von Haben, weil eine fremde Seite mit der Sitzung festschreiben oder an ELSTER senden könnte ([#199](https://github.com/Speicherstadt/haben/issues/199)) |
| Lastschrifteinzug über einen Zahlungsdienst | Gehört zum Zahlungsdienst |
| Updates aus der Oberfläche | Die App bräuchte Rechte auf dem Server (etwa den Docker-Socket); wer sie übernimmt, hätte den ganzen Server. Updates laufen über den Weg der Installation ([Backup und Updates](installation-backup.md), [#1115](https://github.com/Speicherstadt/haben/issues/1115), [#2167](https://github.com/Speicherstadt/haben/issues/2167)) |
| Native Apps | Haben ist eine installierbare Web-App mit Kamera und Teilen-Menü; zwei App-Stores zu pflegen lohnt nicht |
| CRM mit Aufgaben und Push-Erinnerungen, Mitarbeiterportal | Kein Kern einer Buchhaltung für kleine Betriebe |
| Kundenportal | Bräuchte je Instanz eine öffentliche Oberfläche neben den Finanzdaten, mit Impressum und Datenschutz für jeden Betreiber, und bei der Annahme von Angeboten die Pflichten aus § 312j BGB. Rechnungen gehen per E-Mail mit PDF, E-Rechnung und GiroCode; ein fremdes Portal holt die PDFs über die [REST-API](api.md) ([#577](https://github.com/Speicherstadt/haben/issues/577)) |
| Mehrere Firmen in einer Installation | Eine Instanz je Firma, Begründung unter [Mehrere Instanzen](installation.md#mehrere-instanzen) ([#66](https://github.com/Speicherstadt/haben/issues/66)) |
| Vereine und gemeinnützige Körperschaften | Brauchen Sphären (ideeller Bereich, Vermögensverwaltung, Zweckbetrieb, wirtschaftlicher Geschäftsbetrieb), Zuwendungsbestätigungen, Anlage Gem und einen Vereinskontenrahmen wie SKR42 oder SKR49. Das planen wir nicht selbst; ausgeschlossen ist es nicht, wenn jemand mit Erfahrung in Vereinsbuchhaltung es umsetzen und dauerhaft betreuen will, nach einem gemeinsamen Entwurf, wie die Sphären ins Datenmodell passen ([#412](https://github.com/Speicherstadt/haben/issues/412), [#497](https://github.com/Speicherstadt/haben/issues/497)) |
| Mehrere Geschäftsidentitäten mit eigenen Steuerdaten | Ein Unternehmer hat ein Unternehmen (§ 2 Abs. 1 Satz 2 UStG), auf der Rechnung steht sein vollständiger Name; Marken mit Logo, Kontakt und Bankkonto kommen als Profile ([#245](https://github.com/Speicherstadt/haben/issues/245)) |
| E-Mails als HTML mit Editor | Hoher Aufwand (Editor, Vorschau, sicheres HTML, Darstellung in vielen Mailprogrammen) bei wenig Nutzen; auch kein schlichter HTML-Rahmen mit Logo und Signatur. Textvorlagen je Art und Sprache mit Platzhaltern gibt es ([#115](https://github.com/Speicherstadt/haben/issues/115)) |
| Vorlagen mit HTML-Renderer | Ein Renderer wie WeasyPrint brächte Python in den Container und ein Risiko für PDF/A; auch kein eigener Renderer-Container und kein zweiter Dienst, der die PDFs von Typst nachbearbeitet (etwa Gotenberg für Briefpapier), denn zwei Wege zu PDF/A und ZUGFeRD wären doppelt zu prüfen und zu pflegen. Nachbearbeiten mit pdf-lib, wie beim Anhängen von `factur-x.xml` in `@speicherstadt/einvoice`, bleibt der eine Weg. Die Gestaltung läuft über die Typst-Vorlage, auch mit [eigenen Layouts](belegvorlagen.md) ([#113](https://github.com/Speicherstadt/haben/issues/113), [#1590](https://github.com/Speicherstadt/haben/issues/1590)) |
| Eigenes lernendes Modell für Vorschläge | Vorschläge lernen ohne Modell aus allen früheren Zuordnungen ([Bank](bank.md#vorschläge-ohne-rechnung-und-geldtransit), [Belege](belege.md#vorschläge-aus-früheren-belegen), [#295](https://github.com/Speicherstadt/haben/issues/295)); ein Modell kostet Pflege ohne deutlichen Gewinn ([#107](https://github.com/Speicherstadt/haben/issues/107)) |
| Zins- und Tilgungspläne berechnen | Den Plan liefert die Bank, die Rate lässt sich aufgeteilt buchen; Zinsmethoden, Sondertilgungen und Schlussraten je Vertrag nachzurechnen kostet viel Pflege für wenig Gewinn. Vertrag und Tilgungsplan der Bank sollen als Unterlagen ans Darlehen ([#326](https://github.com/Speicherstadt/haben/issues/326)) |
| Storno, Korrektur und ELSTER über die API | Über die API schreibt nur ein eigenes Recht Entwürfe einer Quelle fest, bereits bezahlte und mit dem Haken am Token auch unbezahlte ([#1918](https://github.com/Speicherstadt/haben/issues/1918)); was eine Rechnung zurücknimmt oder ans Finanzamt geht, bleibt ein Klick in Haben ([#96](https://github.com/Speicherstadt/haben/issues/96), [#104](https://github.com/Speicherstadt/haben/issues/104)) |
| Frei vergebene Rechnungsnummer je Entwurf | Nummern vergibt Haben beim Festschreiben aus dem Nummernkreis; eine Nummer von Hand müsste Eindeutigkeit und Zähler selbst absichern ([#328](https://github.com/Speicherstadt/haben/issues/328)) |
| Bankumsatz frei auf jedes Konto mit Steuerschlüssel buchen | Voranmeldung, EÜR und E-Bilanz hängen an den Kategorien; im Bankabgleich wird [direkt auf eine Kategorie gebucht](bank.md#auf-eine-kategorie-buchen), auch auf ein [eigenes Aufwandskonto](buchhaltung.md#eigene-konten) mit geerbter Zuordnung. Was ohne Bankumsatz gebucht werden muss, etwa eine Sachentnahme, geht als [freie Buchung mit Steuerschlüssel](buchhaltung.md#manuelle-und-freie-buchungen) ([#324](https://github.com/Speicherstadt/haben/issues/324), [#502](https://github.com/Speicherstadt/haben/issues/502)) |
| Bankumsatz ignorieren | Jeder Umsatz auf einem Geschäftskonto ist ein Geschäftsvorfall und wird gebucht ([§ 146 Abs. 1 AO](https://www.gesetze-im-internet.de/ao_1977/__146.html)), sonst weicht der Bankbestand ab. Für private Umsätze, Hin- und Rückbuchungen, Dubletten und Konten einer anderen Firma gibt es eigene Wege im [Bankabgleich](bank.md) ([#3238](https://github.com/Speicherstadt/haben/issues/3238)) |
| Personenkonten im Journal | Offene Posten führt Haben je Rechnung und Beleg; Personenkonten braucht die Steuerberatung im DATEV-Export, dort setzt Haben sie ein ([Personenkonten](exporte.md#personenkonten)) ([#327](https://github.com/Speicherstadt/haben/issues/327)). Aus einem [Belegimport](belegimport.md#zahlungen-journal-und-eür) übernommene zählen wie die Sammelkonten ([#2777](https://github.com/Speicherstadt/haben/issues/2777)) |
| Texterkennung (OCR) vor dem Modell | Für Scans und Fotos liest ein Vision-Modell besser als OCR mit Textmodell; eine OCR-Engine wäre eine weitere Abhängigkeit im Container ([#128](https://github.com/Speicherstadt/haben/issues/128), [#329](https://github.com/Speicherstadt/haben/issues/329)) |
| Getrennte Verzeichnisse für Kunden und Lieferanten | Eine Firma ist oft beides und stünde sonst doppelt drin; ein Kontakt hat die Rollen Kunde und Lieferant ([#224](https://github.com/Speicherstadt/haben/issues/224)) |
| Angaben zu den Abzugsvoraussetzungen des Arbeitszimmers (Mittelpunkt, Mitbenutzung, Grundriss) | Erklärungen des Steuerpflichtigen, keine Buchung; die Jahresaufstellung ermittelt nur die Aufwendungen ([#3526](https://github.com/Speicherstadt/haben/issues/3526)) |
| Zweite Farbe auf Rechnungen | Text und Beträge in der Akzentfarbe lesen sich schlecht; die Grautöne leiten sich aus der Akzentfarbe ab ([#222](https://github.com/Speicherstadt/haben/issues/222)) |
| Bankkonto vor dem Anlegen benennen, IBAN auf Rechnungen aus dem Zweck | Benennen vor dem Anlegen würde den Ablauf mit Enable Banking unterbrechen, und der Zweck eines Kontos setzt nicht die IBAN auf Rechnungen ([#105](https://github.com/Speicherstadt/haben/issues/105)). |
| Fremdwährungsrechnung mit deutscher Umsatzsteuer bei Ist-Versteuerung | Gesperrt statt nachgebildet: Sonst änderte sich die Steuer einer festgeschriebenen Rechnung mit dem Kurs bei der Zahlung ([#109](https://github.com/Speicherstadt/haben/issues/109)) |
| Eigene Anbindung einzelner Dokumentenarchive (etwa Paperless-ngx oder Belegt), Beleg nur als Link | Haben bleibt lose gekoppelt und offen für jedes Archiv: Alle schicken Belege über dieselbe [API](api.md#belege), keines bekommt Sonderlogik in Haben; festgeschriebene Rechnungen gibt Haben ebenso allgemein an eine Adresse weiter ([Dokumentenarchiv](dokumentenarchiv.md)). Das Original gehört nach Haben (§ 147 AO); ein Link auf ein fremdes Archiv sichert weder Unveränderbarkeit noch Aufbewahrung ([#631](https://github.com/Speicherstadt/haben/issues/631)) |
| Sozialversicherungspflichtig Beschäftigte selbst abrechnen | Ein Lohnbüro oder ein systemgeprüftes Programm übernimmt die Abrechnung ([#1205](https://github.com/Speicherstadt/haben/issues/1205), [#2833](https://github.com/Speicherstadt/haben/issues/2833)). Das Buchen externer Abrechnungen ist [geplant](https://github.com/Speicherstadt/haben/issues/2159). |
| Andere Datenbank oder Aufteilung in Dienste | Unveränderbarkeit nach GoBD hängt an Triggern in PostgreSQL; ohne sie hinge sie nur an Berechtigungen und App-Code ([#63](https://github.com/Speicherstadt/haben/issues/63)) |
| Eigener `dev`-Branch | Trunk-based auf `main`, Release Candidates als Tags mit `:next` ([#92](https://github.com/Speicherstadt/haben/issues/92)) |
| Paket `packages/contracts` | Server-Funktionen mit Zod und die Schnittstellen der Module (`index.ts`) decken die Verträge ab ([#81](https://github.com/Speicherstadt/haben/issues/81)) |

## Nicht machbar ohne Zertifizierung oder Lizenz

| Thema | Warum nicht | Was Haben stattdessen tut |
| --- | --- | --- |
| Meldungen an die Sozialversicherung, Beitragsnachweise, Erstattungsanträge | Nur aus systemgeprüften Programmen (§ 95b SGB IV, Prüfung durch die ITSG) | [Ausfüllliste](lohn.md#sv-meldeportal) für Minijobs zum Eintragen im SV-Meldeportal der ITSG |
| Datenübermittlung zur Betriebsprüfung der Rentenversicherung (euBP) | Nur aus systemgeprüften Programmen (§ 28p Abs. 6a SGB IV mit § 95b SGB IV) | Lohnbüro oder systemgeprüftes Entgeltprogramm; die Buchungen über den DATEV-Export |
| Eigenes Geschäftskonto | Banklizenz | Abruf bestehender Konten über Enable Banking oder FinTS |
| DATEV-Online-Schnittstellen | Kostenpflichtige Partnerschaft mit DATEV | DATEV-Export (Buchungsstapel) |
| Hinterlegung des Jahresabschlusses als XML oder XBRL | Schema und XBRL-Vorgaben des Bundesanzeiger Verlags gibt es nur nach einer Freischaltung, ihre Nutzungsbedingungen untersagen die Weitergabe; die Testplattform nur auf Anfrage ([Hinterlegung](gmbh-abschluss.md#xml-oder-xbrl-statt-pdf)) | Bilanz als PDF, das das Register gegen ein Entgelt je Zeichen umwandelt, oder Abtippen im Webformular |
| Kassensystem mit TSE | Elektronische Kassen brauchen eine zertifizierte technische Sicherheitseinrichtung (§ 146a AO) | Kein Kassensystem für den Ladenverkauf; das Kassenbuch führt Bargeld, das nicht über eine Registrierkasse läuft ([Kasse](kasse.md)) |

## Blockiert

| Thema | Was fehlt |
| --- | --- |
| Bescheide automatisch prüfen | Die Liste der Bescheidwertnummern, um festgesetzte Steuer und neue Vorauszahlungen aus den Bescheiddaten (ESB) zu lesen und mit der Erklärung zu vergleichen. Das Satzformat steht im ERiC-Entwicklerhandbuch (Kap. 15.4), die Liste (`Bescheidnr_*.zip`) laut Handbuch (Kap. 9.1) im ELSTER-Entwicklerbereich, nicht im Dokumentationspaket. Automatischer Abruf und Einspruchsfrist sind fertig ([Finanzamt](finanzamt.md#automatisch-abrufen)) |
| Lohnsteuerbescheinigung ab 2026 über ERiC | Die Schnittstelle der LSTMitteilung (Verfahren ElsterKMV), die ab 2026 die Datenart LStB ablöst; sie steht nur auf esteuer.de, nicht im ERiC-Paket. Bis dahin übermittelst du im ELSTER-Portal und vermerkst die Übermittlung ([Lohn](lohn.md#lohnsteuerbescheinigung)) |

Schemas und Feldlisten der Datenarten, die ERiC kennt, stehen in der **Jahresdokumentation** der Finanzverwaltung. Sie liegt ohne Anmeldung neben den ERiC-Paketen auf download.elster.de, als `ERiC-<Version>-Dokumentation.zip` im Ordner der Hauptversion (für 44.3.6.0: [`eric_44/ERiC-44.3.6.0-Dokumentation.zip`](https://download.elster.de/download/eric/eric_44/ERiC-44.3.6.0-Dokumentation.zip)).

## Quellen

Bei der Suche nach Feldkennungen und Abläufen geprüft:

| Quelle | Lizenz | Was drin ist |
| --- | --- | --- |
| [viking](https://github.com/capocasa/viking) | MIT | UStVA, USt-Erklärung, EÜR, ESt mit Anlagen, Sonstige Nachricht, Bankverbindung, Postfach mit Otto; Vorbild für Haben |
| [erica](https://github.com/digitalservicebund/erica) (DigitalService, Steuerlotse) | MIT | Belegabruf (VaSt) und vereinfachte Einkommensteuererklärung |
| [EasyCash&Tax](https://github.com/Thomas-Mielke-Software/EasyCash) | GPL-3.0 | Feldkennungen der Anlage EÜR und AVEÜR |
| [finamt](https://github.com/spaceoctahedron/finamt) | AGPL-3.0 | Umsatzsteuererklärung |
| [elster-form-helper-api](https://github.com/dennismenken/elster-form-helper-api) | MIT | Zeilen und Texte der Vordrucke für USt, GewSt und KSt 2020–2025, aber keine Feldkennungen |
| [sturm](https://github.com/C-0711/sturm.0711.io) | ohne Lizenzangabe | Feldliste der Jahresdokumentation 2024 (Kontext, Kennung, Format) für alle Anlagen der Einkommensteuer |
| [lohnsteuer-bmf](https://pypi.org/project/lohnsteuer-bmf/) | MIT | Lohnsteuer und Parameter 2024–2026 nach BMF-Programmablaufplan; Querprobe für die Tests der Lohnsteuer |
