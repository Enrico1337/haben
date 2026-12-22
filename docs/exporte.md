---
title: "Exporte: DATEV-Buchungsstapel und Jahresarchiv"
description: >-
  Buchungen als DATEV-Buchungsstapel für die Steuerberatung, mit Personenkonten, und das
  Jahresarchiv als ZIP mit Prüfsummen und index.xml für die Aufbewahrung nach GoBD.
---

# Exporte

Unter **Einstellungen › Export** lädst du die Buchungen als DATEV-Buchungsstapel für die Steuerberatung und das Jahresarchiv als ZIP für die Aufbewahrung herunter. Die EÜR als CSV steht unter [Auswertungen](auswertungen.md#eür-als-csv).

## DATEV-Export für die Steuerberatung

Unter **Einstellungen › Export › DATEV-Export** lädst du die Buchungen eines Jahres, eines Quartals oder eines Monats als DATEV-Buchungsstapel herunter (Vorgabe: ganzes Jahr). Das ist die Datei, die Kanzleien in DATEV Unternehmen online oder Kanzlei-Rechnungswesen einlesen. Stimm die Übergabe einmal mit der Kanzlei ab: Manche buchen lieber brutto mit Steuerschlüssel.

- **Format:** EXTF, Formatkategorie 21, Version 13, Windows-1252, Dateiname `EXTF_Buchungsstapel_<Jahr>.csv` (für ein Quartal `…-Q1.csv`, für einen Monat `…-03.csv`).
- **Kopfdaten:** Berater- und Mandantennummer (von der Kanzlei), WJ-Beginn ist der erste Tag des Wirtschaftsjahres aus den Firmendaten, Sachkontenlänge 4, Kontenrahmen SKR03 bzw. SKR04 wie in Haben. Die Konten stehen wie im Journal, mit dem Konto ihres Buchungsjahres ([Neue Ausgabe des Kontenrahmens](buchhaltung.md#neue-ausgabe-des-kontenrahmens)).
- **Buchungssätze:** Jede Buchung aus dem Journal wird in Buchungssätze „Konto an Gegenkonto“ zerlegt. Die Summe je Konto ist genau die aus der [Saldenliste](buchhaltung.md#die-seite-konten), außer bei der Bruttozeile unter „Umsatzsteuer“.
- **Umsatzsteuer:** Haben bucht die Steuer als eigene Zeile, bei Ist-Versteuerung zuerst auf „Umsatzsteuer nicht fällig“. Damit DATEV sie nicht ein zweites Mal aus den Erlösen herausrechnet, tragen Buchungen auf Automatikkonten den BU-Schlüssel 40 (Aufhebung der Automatik), siehe unten. Ausnahme: Direkt gebuchte [sonstige betriebliche Erträge](bank.md#auf-eine-kategorie-buchen) gehen als eine Bruttozeile mit Steuerschlüssel in den Stapel, und DATEV bucht daraus Ertrag und Steuer selbst. Errechnet DATEV daraus nicht centgenau die Steuer des Journals, bleiben es getrennte Zeilen.
- **Belegfeld 1:** die Rechnungs- bzw. Belegnummer, bei Zahlungen die der bezahlten Rechnung bzw. des Belegs; darüber gleicht DATEV offene Posten aus. DATEV erlaubt dort nur Ziffern, Buchstaben und `$ & % * + - /`, höchstens 36 Zeichen ([ASCII-Import: Feldbeschreibungen](https://apps.datev.de/help-center/documents/1003221), Dok.-Nr. 1003221, Feld 11). Haben macht aus dem Punkt `-` (`RE.2026.001` wird `RE-2026-001`), lässt andere Zeichen weg und kürzt; ergeben zwei Nummern dasselbe Belegfeld, nennt die Seite beide.
- **Buchungstext:** wie im Journal, auf 60 Zeichen gekürzt. **Festschreibung:** gesetzt, wie in Haben.
- **Kostenstellen:** `KOST1` und `KOST2` aus dem Journal ([Kostenstellen](buchhaltung.md#kostenstellen)), nicht an Zeilen auf Umsatz- und Vorsteuerkonten; eine nach KOST1 geteilte Steuer geht als eine Zeile hinaus.
- **GbR:** Einlagen und Entnahmen stehen auf den Sammelkonten Privateinlagen und Privatentnahmen; die Beteiligtennummer steht nur im Journal des Jahresarchivs und in der [Feststellung](gbr-kapitalkonten.md#feststellung-für-die-gbr).

Konten und BU-Schlüssel (DATEV-Kontenrahmen SKR03 und SKR04, gültig für 2026):

| Buchung | SKR03 | SKR04 | BU-Schlüssel |
| --- | --- | --- | --- |
| Erlöse 19 % und 7 % | 8400, 8300 | 4400, 4300 | 40 |
| [Sonstige betriebliche Erträge](bank.md#auf-eine-kategorie-buchen) 19 % / 7 %, direkt gebucht: eine Zeile mit dem Bruttobetrag | 8603 | 4830 | 3 / 2 ([Steuerschlüssel](https://apps.datev.de/help-center/documents/0907055)) |
| Sachentnahme | 8910, 8915 | 4620, 4610 (früher auch 4630) | 40 |
| Private Kfz-Nutzung mit Umsatzsteuer | 8921 | 4645 | 40 |
| [Entnahme](anlagen.md#entnahme) und [Verkauf](anlagen.md#verkauf) einer Anlage mit 19 % | 8820, 8801 | 4845, 6885 | 40 |
| Kfz-Nutzung ohne Umsatzsteuer | 8924 | 4639 | keiner |
| Entnahme ohne Umsatzsteuer, Verkauf als Kleinunternehmer | 8829, 8800 | 4849, 6889 | keiner |
| Steuerfreie Verkäufe nach § 4 Nr. 1a und 1b UStG | 8827, 8828 | 4844, 4848 | keiner (die Automatik ordnet nur die Kennzahl zu) |
| Steuer- und Bestandskonten: Umsatzsteuer nicht fällig, Zwischenkonto Vorsteuer, Umsatzsteuer in Folgeperiode fällig | 1766, 1761, 1548, 1725 | 3816, 3811, 1434, 3865 | keiner (sie tragen die gebuchte Steuer selbst) |

Ein Verkauf zu 7 %, steuerfrei nach § 4 Nr. 2 bis 7 und Nr. 8 ff., nach § 13b, ins Drittland oder nicht steuerbar geht auf das normale Erlöskonto, damit DATEV die Kennzahl zuordnet.

### Personenkonten

Haben bucht offene Posten auf die Sammelkonten „Forderungen aus Lieferungen und Leistungen“ (SKR03 1400, SKR04 1200) und „Verbindlichkeiten aus Lieferungen und Leistungen“ (SKR03 1600, SKR04 3300). Viele Kanzleien führen dagegen je Kunde einen Debitor und je Lieferant einen Kreditor. Mit **DATEV-Personenkonten** unter **Einstellungen › Export › DATEV-Export** setzt der Export diese Nummern ein; Journal, Saldenliste und Auswertungen in Haben bleiben bei den Sammelkonten.

- **Nummern:** am Kontakt unter **Weitere Angaben**, Felder **DATEV-Debitor** und **DATEV-Kreditor** ([Kontakte](kontakte.md)), oder aus dem [CSV-Import](csv-import.md#kontakte). Bereiche: Debitoren 10000 bis 69999, Kreditoren 70000 bis 99999 ([DATEV-Kontenrahmen SKR 03](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf) bzw. [SKR 04](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf) 2026, jeweils S. 36).
- **Welches Konto:** Eine Rechnung und alles dazu (Zahlung, Skonto, Forderungsausfall, Storno, Korrektur, Bareinnahme) geht auf den Debitor des Kunden; ein Beleg und seine Zahlungen, Erstattungen und Skonti auf den Kreditor des Lieferanten aus den Kontakten. Die Summe der Debitoren ist der Saldo von 1400 bzw. 1200, die der Kreditoren der von 1600 bzw. 3300, jeweils zuzüglich der Personenkonten, auf die ein [Belegimport](belegimport.md#zahlungen-journal-und-eür) direkt bucht: Diese stehen schon im Journal und gehen auch ohne den Schalter mit ihrer Nummer in den Stapel.
- **Ab einem Jahr:** Der Schalter gilt ab dem Beginn des gewählten Jahres. Hat ein betroffenes Jahr schon Buchungen, speichert Haben die Änderung nur mit einem Häkchen: Ein Stapel, den die Kanzlei schon hat, sähe danach anders aus.
- **Fehlende Nummern vergibt Haben:** die nächste nach der höchsten bisher vergebenen oder gebuchten, eingetragen am Kontakt, mit Eintrag im Änderungsprotokoll. Eine Nummer, die schon einmal an einem Kontakt stand, vergibt Haben nicht noch einmal, ebenso keine, auf die Buchungen aus dem [Belegimport](belegimport.md#zahlungen-journal-und-eür) gehen: Unter ihr führt die Kanzlei schon einen Partner. Eingetragen, am Kontakt oder per Import, nimmt Haben eine solche Nummer an, etwa für den Lieferanten dieser Buchungen; seine Belege gehen dann auf dasselbe Konto. Kontakte ohne offenen Posten im Jahr bekommen keine.
- **Fest ab dem ersten Export:** Danach lässt sich die Nummer am Kontakt nicht mehr ändern oder entfernen, damit spätere Stapel dasselbe Konto tragen.
- **Eröffnung:** Eröffnungsbuchungen mit Restsalden aus der Vorgänger-Buchhaltung, etwa die [Eröffnung aus einem DATEV-Stapel](umzug.md#eröffnung-aus-dem-datev-stapel-gmbh-und-ug), und [übernommene offene Posten](umzug.md#schritt-3-offene-posten-übernehmen) ohne eigene Buchung bleiben mit ihren Zahlungen auf den Sammelkonten.
- **Steuerberatung:** Der [Zugang der Steuerberatung](steuerberatung.md) lädt den Stapel, solange alle Nummern darin schon festgeschrieben sind. Braucht er eine neue, lehnt der Export ab und nennt die Kontakte; lade ihn dann einmal selbst herunter.

Namen und Anschriften der Debitoren und Kreditoren schreibt der Buchungsstapel nicht; gib der Kanzlei dafür `stammdaten/kontakte.csv` aus dem [Jahresarchiv](#jahresexport).

#### Wenn etwas schiefgeht

| Meldung | Was du tust |
| --- | --- |
| Ein Beleg hat keinen Lieferanten aus den Kontakten | Der Export lehnt ab und nennt die Belege, statt sie still auf das Sammelkonto zu buchen. Ein gebuchter Beleg ist fest: Zahlung im [Bankabgleich](bank.md) aufheben, den Beleg mit **Beleg stornieren** aufheben ([Stornieren und neu erfassen](belege.md#stornieren-und-neu-erfassen)), **Neu erfassen** mit dem **Lieferant** aus den Kontakten, buchen und die Zahlung neu zuordnen. Buchung und Storno heben sich auf dem Sammelkonto auf. |
| „Der erste Export mit neuen Personenkonten muss vom Inhaber kommen …“ | Den Stapel einmal als Inhaber herunterladen; danach kann ihn die Steuerberatung laden. |

## Jahresexport

Unter **Einstellungen › Export › Jahresarchiv** wählst du ein Jahr und lädst mit „ZIP herunterladen“ alles herunter, was Haben zu diesem Jahr gespeichert hat. Die Datei heißt `Haben-<Jahr>-<Datum>.zip`. Ein guter Zeitpunkt ist, wenn das Jahr abgeschlossen ist: alle Umsätze zugeordnet, alle Belege gebucht, die Dezember-Voranmeldung abgegeben. Du kannst den Export jederzeit wiederholen; spätere Änderungen, etwa eine berichtigte Voranmeldung, stehen dann im neuen ZIP.

### Inhalt

Zugeordnet wird nach Datum: Rechnungen nach Rechnungsdatum, Belege nach Belegdatum (ohne Datum nach Tag des Hochladens), Buchungen nach Buchungsdatum, Bankumsätze nach Buchungstag, Voranmeldungen nach Zeitraum, das Protokoll nach Zeitpunkt der Änderung.

| Pfad | Inhalt |
| --- | --- |
| `LIESMICH.txt` | Firma, Steuernummer, Zeitraum, Erstellungszeitpunkt, Haben-Version, Erklärung aller Ordner, Prüfanleitung und Hinweise zur Aufbewahrung |
| `angebote/` | Nur wenn vorhanden: festgeschriebene Angebote als PDF, `angebote.csv` mit Antwort des Kunden, Rechnung, Beträgen in der Währung des Angebots, Währung und SHA-256; ihre [Anhänge](angebote.md#anhänge) unter `angebote/anhaenge/` (Name: Nummer_Dateiname) mit `anhaenge.csv` (Angebot, ursprünglicher Dateiname, Größe, SHA-256, ID, Angehängt am) |
| `auftragsbestaetigungen/` | Nur wenn vorhanden: festgeschriebene Auftragsbestätigungen als gespeichertes PDF, `auftragsbestaetigungen.csv` mit Nummer, Belegdatum, Kunde, Angebot (falls aus einem Angebot), Beträgen in der Währung der Bestätigung, Währung und SHA-256 |
| `lieferscheine/` | Nur wenn vorhanden: festgeschriebene [Lieferscheine](angebote.md#lieferscheine) als PDF und `lieferscheine.csv` mit Nummer, Datum, Lieferdatum, Kunde, Auftragsbestätigung, Rechnung, Storno, Ersatz und SHA-256 |
| `rechnungen/` | Festgeschriebene Rechnungen, Stornos und Korrekturen als PDF und E-Rechnungs-XML (bei ZUGFeRD steckt das XML zusätzlich im PDF); `rechnungen.csv` mit Beträgen (in Euro; bei Fremdwährung mit Währung und Kurs), Format, Zeitpunkt der Festschreibung und SHA-256. Entwürfe fehlen. Nur wenn vorhanden: [zusätzliche und nachgereichte Anhänge](rechnungen.md#zusätzliche-anhänge) unter `rechnungen/anhaenge/` (Name: Nummer_Dateiname) mit `anhaenge.csv` (Rechnung, ursprünglicher Dateiname, Größe, SHA-256, ID, Angehängt am). |
| `belege/` | Alle Belege des Jahres als Originaldatei, Name `Datum_Lieferant_Kurz-ID`; `belege.csv` mit Beträgen je Steuersatz, Kategorie und Konto (je Position), Privatanteil, Zahlung, Status, Storno, SHA-256 und ursprünglichem Dateinamen |
| `anlagen/anlagenverzeichnis.csv` | Anlagenverzeichnis des Jahres je Anlage: Anschaffung, Abschreibung mit Nutzungsdauer, degressivem Satz, Jahr des Wechsels zur linearen AfA und Erinnerungswert (Verzeichnis nach § 7a Abs. 8 EStG), Buchwert am Jahresanfang, Zugang, AfA, Sonder-AfA, Abgang, Buchwert am Jahresende, ob die AfA gebucht ist, bei privat genutzten Fahrzeugen Satz, Bruttolistenpreis, Entnahme und Umsatzsteuer der Privatnutzung |
| `anlagen/fahrzeuge.csv` | Nur wenn vorhanden: [gemietete und geleaste Fahrzeuge](anlagen.md#gemietete-und-geleaste-fahrzeuge) mit Privatnutzung im Jahr: Antrieb, Satz, Listenpreis, Wahl „Umsatzsteuer auf die Privatnutzung“ (ja oder nein), Zeitraum, „In Haben ab“, Monate, Entnahme, Umsatzsteuer im Jahr, ob gebucht |
| `pauschalen/pauschalen.csv` | Nur wenn vorhanden: Pauschalen ohne Beleg mit ihren Angaben als Eigenbeleg; Stornos als Gegenzeile |
| `kasse/kassenbuch.csv` | Nur wenn vorhanden: Kassenbuch mit fortlaufender Nummer, Anfangsbestand und Bestand nach jeder Zeile, bei Bareinnahmen die Rechnungsnummer, bei Belegen die Belegnummer, die enthaltene Umsatzsteuer, das Gegenkonto und der Tag der Erfassung, bei einer GbR Beteiligtennummer und Name des Gesellschafters einer Einlage oder Entnahme |
| `kasse/kassenbuch.pdf` | Nur wenn vorhanden: dasselbe [Kassenbuch](kasse.md#auswertungen) als Bericht mit Summen und Endbestand |
| `buchungen/journal.csv` | Journal, eine Zeile je Buchungszeile mit Konto, Kontoname, Soll, Haben, Steuerschlüssel und, bei Ist-Versteuerung an der Zahlung, der Bemessungsgrundlage; Gegenbuchungen verweisen auf die Ursprungsbuchung; bei einer GbR mit der Beteiligtennummer der Buchung oder ihrer [nachträglichen Zuordnung](gbr-kapitalkonten.md#nachträglich-zuordnen) |
| `steuer/gewerbesteuer.csv` | [Gewerbesteuer der gewerblichen GbR](gbr-gewerbesteuer.md), nach Übermittlung oder Vermerk im abgegebenen Stand |
| `steuer/gewerbesteuer/` | Nach erfolgreicher Übermittlung aus Haben die GewSt 1 A der GbR als `erklaerung.xml`, Zeitpunkt und Transferticket in `nachweis.json`, soweit vorhanden auch die Serverantwort `antwort.xml` und das Übertragungsprotokoll `protokoll.pdf` |
| `steuer/feststellung.csv` | Nur bei einer GbR mit gespeichertem Verteilungsschlüssel: Gewinn- oder Verlustanteil, [Sonderbetrieb](gbr-sonderbetrieb.md), Gesamtanteil, gegebenenfalls Anteile am Gewerbesteuer-Messbetrag und an der Gewerbesteuer, Einlagen und Entnahmen je Gesellschafter, nach dem Vermerk der Anlage EÜR im abgegebenen Stand ([Feststellung](gbr-kapitalkonten.md#feststellung-für-die-gbr)) |
| `bank/<IBAN>/umsaetze.csv` | Importierte Umsätze je Konto mit Originalbetrag, zugeordnetem und offenem Betrag sowie den Kennzeichnungen `Verrechnet` und `Dublette`. Bestätigte Dubletten haben einen offenen Betrag von 0 € |
| `bank/zuordnungen.csv` | Zuordnungen zu Rechnungen, Belegen und Direktbuchungen, aufgehobene als Gegenzeile |
| `bank/belege/<Zuordnungs-ID>/` | Externe PDFs zu steuerfreien Direktbuchungen im Zahlungsjahr. Die ID steht in `bank/zuordnungen.csv`. |
| `bank/verrechnungen.csv` | Nur wenn vorhanden: miteinander verrechnete gegenläufige Umsätze mit Notiz, ohne Buchung ([Bank](bank.md#gegenläufige-umsätze-verrechnen)); aufgehobene als Gegenzeile |
| `bank/ausbuchungen.csv` | Nur wenn vorhanden: ausgebuchte Reste (Skonto gewährt und erhalten, Forderungsausfall); aufgehobene als Gegenzeile; bei Skonto zu einer Bareinnahme die Nummer im Kassenbuch |
| `bank/importe.csv` | Importierte Auszugsdateien und Kontoabrufe mit SHA-256, Zeitraum, Salden und Hinweisen (die Dateien selbst speichert der Bankimport nicht) |
| `bank/quellen.csv` | Nur wenn vorhanden: Herkunft der abgerufenen Umsätze je Ereignis (Bankabruf, Etsy, PayPal, Stripe, eBay oder REST-Import) mit [Stichtag](bank.md#welche-umsätze-abgerufen-werden), Abruf, Umsatz und den gelieferten Referenzen |
| `bank/klaerungen.csv` | Nur wenn vorhanden: je [geklärtem Konflikt](bank.md#welche-umsätze-abgerufen-werden) im Abruf der bisherige und der gelieferte Umsatz, die Entscheidung und wer wann geklärt hat |
| `bank/von-hand.csv` | Nur wenn vorhanden: [von Hand eingetragene](bank-von-hand.md) Umsätze mit der letzten Fundstelle auf dem Kontoauszug oder in der Kontoübersicht des Anbieters, wer sie wann eingetragen hat und welchen Umsatz ein Storno aufhebt; in `bank/importe.csv` hat jeder einen Import im Format `hand` |
| `umsatzsteuer/<JJJJ-MM>/` | Je Monat die Voranmeldung als `anmeldung.json` (bei mehreren, etwa berichtigten, `anmeldung-1.json`, `anmeldung-2.json` …), `übermittlungen.csv` und je Prüfung oder Übermittlung das ERiC-Protokoll (PDF) sowie das gesendete und empfangene XML; bei einer [Abgabe außerhalb von Haben](elster-abgabe.md#abgabe-außerhalb-von-haben-vermerken) das Übermittlungsprotokoll des Vermerks (PDF), in `übermittlungen.csv` mit Kz 83 und gegebenenfalls „bezahlt in der alten Buchhaltung“ |
| `lexoffice/` | Nur bei übernommenem Altbestand aus Lexware Office, sevDesk, FastBill und den anderen Umzugsquellen, siehe unten |
| `stammdaten/` | `kontakte.csv` (aktueller Stand), `kontakt-versionen.csv` (alle Versionen), `bankkonten.csv`, `firma.json`; nur wenn vorhanden `ustid-bestaetigungen.csv` mit den [Bestätigungen beim BZSt](kontakte.md#ust-idnr-beim-bzst-bestätigen) des Jahres: gesendete Angaben, Status mit Meldung, Vergleich von Name und Anschrift und die Antwort des BZSt unverändert als Nachweis |
| `protokoll/audit.csv` | Änderungsprotokoll des Jahres mit altem und neuem Wert als JSON, in der Reihenfolge der Hash-Kette mit Ketten-Nr., Vorgänger-Hash und Hash |
| `protokoll/pruefwert.txt` | Prüfwert (Kopf der Hash-Kette) beim Erstellen des Archivs und am Ende des Jahres, zum Aufbewahren außerhalb des Servers |
| `protokoll/versionen.csv` | Eingesetzte Haben- und PostgreSQL-Versionen im Jahr mit Startzeitpunkt, Bestands-Hinweis (sofern vorhanden) und Link auf die Versionshinweise, einschließlich eines noch aus dem Vorjahr laufenden Stands |
| `verfahrensdokumentation.md` | [Verfahrensdokumentation](verfahrensdokumentation.md) in der Fassung vom Tag der Erstellung, mit Stand und Haben-Version |
| `FEHLER.txt` | Nur wenn eine Datei nicht lesbar war oder sich das PDF des Kassenbuchs nicht erstellen ließ, mit Liste der betroffenen Dateien |
| `index.xml` | Beschreibung aller CSV-Dateien für die Prüfsoftware, siehe [unten](#indexxml-für-die-prüfsoftware) |
| `pruefsummen.sha256` | SHA-256 jeder anderen Datei im Archiv |

Die Stammdaten sind nicht nach Jahr gefiltert, sondern der Stand beim Export; nur die Bestätigungen beim BZSt zählen nach dem Zeitpunkt der Anfrage.

Der Ordner `lexoffice/` enthält, falls du aus Lexoffice umgezogen bist (siehe [Umzug aus Lexoffice](lexoffice.md)):

| Pfad | Inhalt |
| --- | --- |
| `lexoffice/belege/` | Original-PDFs, E-Rechnungs-XML und Anhänge der Lexoffice-Belege des Jahres |
| `lexoffice/belege.csv` | Je Beleg Art, Richtung, Nummer, Kontakt, Beträge, Status, Zahlungsdatum, Steuersätze und Kategorien als JSON, Dateien mit SHA-256, Lexoffice-ID, [Dateistand](umzug.md#dateistand) und bei sevDesk die Tags |
| `lexoffice/dateistand.csv` | Verlauf des Dateistands von Belegen aus sevDesk, aus dem Accountable-Stapel und aus Lexoffice: fehlende Datei, fehlgeschlagener Abruf, fehlender Anhang, Bestätigung ohne Datei mit Benutzer-ID, Rücknahme einer Bestätigung, nachgeladene Datei |
| `lexoffice/zahlungen.csv` | Einzelzahlungen zu sevDesk-Vorgängen nach Zahlungsdatum: Belegnummer, Betrag, Konto, Umsatz- und Zuordnungs-ID der Quelle |
| `lexoffice/bankumsaetze.csv` | Bankumsätze aus sevDesk nach Konto und Buchungstag, auch ohne Zuordnung, mit Wertstellung, Gebühr, Status und Umbuchung; ohne die Tage, die der Zeitraum eines Kontoauszugs oder Abrufs in Haben für dasselbe Konto abdeckt |
| `lexoffice/datev-buchungen.csv` | Die Zeilen des DATEV-Buchungsstapels mit Datei und Zeilennummer im Original |
| `lexoffice/originale/<Art>/` | Die unveränderten Originalexporte des Jahres: `datev`, `idea`, `elster`, `kontoauszug`, `storebericht` (Finanzberichte von Google Play und App Store), `sonstiges` |

Aus sevDesk liegen unter `sevdesk/` außerdem die [Auftragsdokumente](sevdesk.md#angebote-auftragsbestätigungen-und-lieferscheine) (`auftraege.csv` mit Spalte „Tags“, `auftraege/`), die [Mahnungen](sevdesk.md#mahnungen) (`mahnungen.csv`), die [übermittelten Voranmeldungen](sevdesk.md#übermittelte-voranmeldungen) (`voranmeldungen.csv`) sowie der Verlauf des Jahres mit Notizen und Einträgen des Systems (`verlauf.csv`), die Notizen je Kontakt als Text (`kontaktnotizen.txt`) und beim Export die Kontaktfelder, die Haben nur archiviert, samt den eigenen (`kontaktfelder.csv`), siehe [Tags, Kontaktfelder und Verlauf](sevdesk.md#tags-kontaktfelder-und-verlauf). Dazu die Zeiten des Jahres (`zeiten.csv`) und die Textvorlagen (`textvorlagen.csv`), siehe [Dateiablage, Zeiten und Textvorlagen](sevdesk.md#dateiablage-zeiten-und-textvorlagen); die Dateiablage liegt unter `lexoffice/originale/sonstiges/`.

PDF-, XML- und Bilddateien sind byte-genau die gespeicherten Originale. Ausgenommen ist `kasse/kassenbuch.pdf`, das Haben bei jedem Export neu erstellt. Fehlt eine Belegdatei im Speicher oder passt ihr Inhalt nicht mehr zum Hash, bricht der Export nicht ab: Die Zeile in `belege.csv` trägt dann „FEHLT“, und `FEHLER.txt` nennt den Beleg. Fehlt das PDF einer Rechnung, eines Angebots, einer Auftragsbestätigung oder eines Lieferscheins oder passt es nicht zum Hash, bleibt die Spalte „Datei PDF“ in `rechnungen.csv`, `angebote.csv`, `auftragsbestaetigungen.csv` bzw. `lieferscheine.csv` leer, und `FEHLER.txt` nennt das Dokument.

### CSV-Format

Alle CSV-Dateien im Archiv und die EÜR als CSV sind gleich aufgebaut:

- UTF-8 mit BOM, Trennzeichen Semikolon, Zeilenende CRLF
- Beträge mit Dezimalkomma und ohne Tausenderpunkt (`1234,56`), negative mit Minus; in Euro, außer `angebote.csv` und `auftragsbestaetigungen.csv`, die den Betrag in der Währung des Belegs nennen
- Datumsangaben als `JJJJ-MM-TT`, Zeitpunkte in UTC nach ISO 8601
- Felder mit Semikolon, Anführungszeichen oder Zeilenumbruch in Anführungszeichen, Anführungszeichen verdoppelt (RFC 4180)
- Wahrheitswerte als `ja` bzw. `nein`

### index.xml für die Prüfsoftware

Bei einer Außenprüfung kann die Finanzverwaltung die Daten auf einem Datenträger verlangen (Datenüberlassung, Z3, § 147 Abs. 6 AO). Prüfsoftware wie IDEA liest sie ohne Handarbeit ein, wenn eine Beschreibungsdatei `index.xml` nach dem Beschreibungsstandard der Finanzverwaltung (GDPdU, Version 1.6 von 2019) dabeiliegt. Das Jahresarchiv enthält sie für jede CSV-Datei, die Haben selbst erzeugt, mit Zeichensatz, Trennzeichen und jeder Spalte; pro Jahr eine eigene.

> [!IMPORTANT]
> Die `index.xml` verweist auf die Datei `gdpdu-01-03-2019.dtd`, legt sie aber **nicht** bei: Die DTD darf nicht verändert werden, und Haben hat keine Originalfassung. Sie gehört mit der `index.xml` zusammen auf den Datenträger. Die Prüfsoftware bringt sie meist mit; sonst gibt CaseWare Germany sie kostenlos heraus (Beschreibungsstandard, [Haufe](https://www.haufe.de/id/norm/grundsaetze-zur-ordnungsmaessigen-fuehrung-und-aufbewahrung-1-beschreibungsstandard-fuer-die-datenueberlassung-HI16888200.html)).

> [!WARNING]
> **Ungeprüft:** Ob IDEA oder eine andere Prüfsoftware die `index.xml` annimmt, hat niemand ausprobiert. Offen ist auch, ob sie das Byte Order Mark am Anfang der CSV-Dateien, leere Zahl- und Datumsfelder und negative Beträge mit Minus verträgt. Beziehungen zwischen Tabellen beschreibt die Datei nicht.

### Prüfsummen prüfen

`pruefsummen.sha256` hat das Format von `sha256sum`. Nach dem Entpacken im Archivordner:

```sh
sha256sum -c pruefsummen.sha256           # Linux
shasum -a 256 -c pruefsummen.sha256       # macOS
```

Unter Windows berechnest du den Hash einzelner Dateien in PowerShell mit `Get-FileHash -Algorithm SHA256 <Datei>` und vergleichst ihn mit der Zeile in `pruefsummen.sha256`.

Zusätzlich stehen in `rechnungen.csv` und `belege.csv` die SHA-256-Werte, die Haben beim Festschreiben bzw. Hochladen berechnet hat. Sie müssen zu den Dateien im Archiv passen; so siehst du, dass sich seitdem nichts verändert hat.

### Änderungsprotokoll prüfen

Unter **Einstellungen › Prüfung und Betrieb › Änderungsprotokoll prüfen** rechnet „Kette prüfen“ die Hash-Kette des Audit-Logs und die Siegel aller festgeschriebenen Datensätze nach, zeigt die Prüfsumme der Trigger und Funktionen zum Vergleich mit den Versionshinweisen und gleicht das Journal mit Umsatzsteuer und EÜR ab ([Abgleich](buchhaltung.md#abgleich-im-journal)). In das Feld darunter fügst du einen aufbewahrten Prüfwert ein, etwa aus `protokoll/pruefwert.txt` oder aus der wöchentlichen Mail, und vergleichst ihn mit dem Protokoll. Was die Prüfung erkennt und was nicht, steht unter [Buchhaltung in Haben](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel).

Die Karte **Version** daneben zeigt die installierte und die neueste stabile Version und unter **Eingesetzte Versionen** den Verlauf der Haben- und PostgreSQL-Versionen; abschalten lässt sich die Abfrage mit `HABEN_UPDATE_CHECK` ([Umgebungsvariablen](installation-konfiguration.md#umgebungsvariablen)).

### Keine Geheimnisse im Export

Das ELSTER-Zertifikat und der Lexware-API-Schlüssel sind nie im Archiv. Im Änderungsprotokoll fehlen die verschlüsselten Inhalte, vom Zertifikat stehen nur Dateiname, Ablaufdatum, Status und Hochladezeitpunkt drin. Firmendaten, Kontakte und Bankverbindungen sind dagegen enthalten; behandle das ZIP wie deine Buchhaltung selbst.

### Aufbewahrung

Der Text in `LIESMICH.txt` fasst die Fristen nach § 147 AO und den GoBD so zusammen:

- Bücher und Aufzeichnungen: 10 Jahre
- Buchungsbelege: 8 Jahre (seit 2025)
- Handels- und Geschäftsbriefe: 6 Jahre

Die Frist beginnt mit dem Ende des Kalenderjahrs. Am einfachsten bewahrst du das ganze Archiv 10 Jahre auf, für 2025 also bis mindestens 31.12.2035, unverändert und lesbar, zum Beispiel zusätzlich zum Backup auf einem zweiten Datenträger. Elektronisch empfangene Rechnungen (E-Rechnungen) musst du elektronisch aufbewahren; ein Ausdruck reicht nicht.

> [!IMPORTANT]
> Die Fristen haben sich zuletzt geändert und können für dich abweichen. Kläre mit deiner Steuerberatung, wie lange du was aufbewahren musst, bevor du alte Daten löschst. Das Jahresarchiv ersetzt kein Backup der Datenbank und der Belegdateien (siehe [Backup und Updates](installation-backup.md)).
