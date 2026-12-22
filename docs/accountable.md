---
title: "Umzug aus Accountable mit Abgleich je Jahr"
description: >-
  Von Accountable zu Haben wechseln: DATEV-Export mit Originaldokumenten hochladen, Kategorien und
  offene Posten aus Daten.xlsx, im unveränderlichen Archiv aufbewahren und das Abo kündigen.
---

# Umzug aus Accountable

Accountable bietet keinen API-Zugang an (Stand November 2026). Haben liest deshalb den DATEV-Export: den Buchungsstapel, die Belege und die Verknüpfung zwischen beiden. Den Ablauf, der für jeden Umzug gilt (Stichtag, offene Posten, Exporte, Abgleich je Jahr, Checkliste), beschreibt [Umzug nach Haben](umzug.md); hier steht, was bei Accountable anders ist. Unter **Einstellungen › Import** wählst du unter **Bisherige Buchhaltung** „Accountable“ und klickst **Import starten**.

> [!WARNING]
> Der Import ist gegen echte Exporte (Stand November 2026) gebaut und damit getestet. Accountable kann Aufbau und Belegnamen ohne Ankündigung ändern. Prüfe nach dem Hochladen den Punkt „Jeder Beleg hat eine Datei“ und kündige erst, wenn der Abgleich für jedes Jahr aufgeht.

## Schritt 1: Export bei Accountable erstellen

1. In Accountable auf „Datenexport“ gehen und „DATEV“ wählen.
2. Den Kontenrahmen so wählen, wie er in Haben eingestellt ist, bei einer Einzelunternehmung in der Regel SKR03.
3. „Originaldokumente beifügen“ einschalten. Ohne diesen Schalter enthält der Export keine PDFs.
4. Zeitraum: das ganze Geschäftsjahr (`01.01.` bis `31.12.`).
5. „Export-Datei erstellen“ und herunterladen.

Die Datei heißt `Accountable_<Vorname>_<Nachname>_skr03_<Datum>_<Zufall>.zip`; den DATEV-Export erkennst du am Kontenrahmen im Namen. Die anderen Exporte (Excel, Originaldokumente, PDF, Vermögenswerte) brauchst du für den Umzug nicht.

> [!WARNING]
> Lade die ZIP unverändert hoch, höchstens 100 MB je Datei. Benennst du darin Dateien um, geht die Verknüpfung von Buchung und Beleg verloren.

## Schritt 2: Export hochladen und übernehmen

<a id="was-in-der-datei-steckt"></a><a id="was-übernommen-wird"></a><a id="belegverknüpfung-außerhalb-des-imports"></a>Wähle eine oder mehrere Exportdateien und klicke **Hochladen und übernehmen**. Der Fortschritt zeigt gefundene Belege, übernommene und angekommene Dateien; fehlende Belege und private Zeilen stehen als Hinweis am Lauf. Ein Jahr wird nur einmal übernommen: Liegt dafür schon ein Buchungsstapel im Archiv, bricht der Lauf ab. Dieselbe ZIP noch einmal übernimmt nur, was fehlt.

- **Belege:** Aus jeder Ausgabe im Stapel wird ein Archivbeleg mit Datum, Brutto, Steuer, Lieferant (aus dem Buchungstext) und Datei. Ohne BU-Schlüssel gilt der Betrag als steuerfrei gebucht.
- **Keine Belege in Haben:** Accountable bucht zahlungsbasiert; die Belege sind dort bezahlt und die Vorsteuer angemeldet. Was am Stichtag noch offen war, übernimmst du in [Schritt 3](umzug.md#schritt-3-offene-posten-übernehmen).
- **Private Zeilen** (SKR03 1800 bis 1899 und 1360, SKR04 2100 bis 2199 und 1460) zählt der Import, legt dafür aber nichts an; dazu gehören auch Privatanteile, etwa am Arbeitszimmer.
- <a id="belegnummern-sind-synthetisch"></a>**Belegnummern:** Accountable vergibt für Ausgaben keine; im Archiv stehen sie unter `TTMMJJJJ_Cent`, etwa `04112026_3841` für 38,41 €. Vergleiche deshalb Summen je Jahr und Umsatzsteuer je Monat statt Einzelposten.
- **Buchung ohne Beleg:** Eine Buchung ohne Einzelbeleg steht als „Ohne Beleg“ im Archiv und lässt sich in der Belegansicht bestätigen ([Dateistand](umzug.md#dateistand)). Hat sie einen Beleg, dessen Datei im Export fehlt, oder meldet `Daten.xlsx` „Dokument Vorhanden“, geht das nicht: Dann gibt es einen Beleg, er hängt an einer anderen Zeile.

### Kategorie und Zahlungsstatus

Kategorie und Zahlungsstatus kommen aus dem Sheet „Ausgaben“ in `Daten.xlsx` im Export, denn der Buchungscode dort ist feiner als der Kontenrahmen:

| Code | Accountable | Kategorie in Haben |
| --- | --- | --- |
| 0490 | Elektronik/IT | Hardware (GWG bis 800 € netto); darüber je Buchung Anlagegut (wird abgeschrieben) |
| 3800, 5800 | | Bezugsnebenkosten (Fracht und Versand beim Wareneinkauf) |
| 3850, 5840 | | Zölle und Einfuhrabgaben |
| 0420, 4280, 4930 | Büroeinrichtung, Dekoration, Büromaterial | Bürobedarf (Haben hat keine eigene für Möbel) |
| 4288 | Miete/Nebenkosten häusliches Arbeitszimmer | Arbeitszimmer, eigene Zeile der Anlage EÜR, siehe unten |
| 4635 | | Geschenke an Geschäftspartner über 50 €, nicht abziehbar ([Kategorien](belege.md#kategorien)) |
| 4670 | Öffentliche Verkehrsmittel | Reisekosten: Fahrten |
| 4710, 6710 | | Verpackungsmaterial |
| 4730, 6740 | | Ausgangsfrachten (Versand an Kunden) |
| 4806 | Hosting | Hosting und IT-Dienste |
| 4909 | Fremdleistungen | Fremdleistungen |
| 4910 | Briefmarken & Porto | Porto |
| 4920, 4925 | Telefon, Internet | Telefon bzw. Internet |
| 4964 | Software-Abo | Software und Lizenzen |
| 4969, 6859 | | Entsorgung |
| 4970 | Bankgebühren | Kontoführung und Gebühren |
| 4985 | Werkzeuge und Kleingeräte | gibt es in Haben nicht: auf 4980 (Sonstiger Betriebsbedarf) umbuchen |
| anderer Code | | Sonstiger Aufwand, der Code als Hinweis am Lauf |

„Nicht bezahlt“ heißt offener Posten über den Bruttobetrag. Fehlt `Daten.xlsx`, gilt jeder Beleg als bezahlt.

> [!WARNING]
> Belege mit Code 4288 landen seit #2391 in der Kategorie `arbeitszimmer` und in der Anlage EÜR unter „Aufwendungen für ein häusliches Arbeitszimmer“ (E6003101). Abziehbar ist das Arbeitszimmer nur als Mittelpunkt deiner Arbeit ([§ 4 Abs. 5 Satz 1 Nr. 6b EStG](https://www.gesetze-im-internet.de/estg/__4.html)), sonst gilt die [Tagespauschale](pauschalen.md#homeoffice-tagespauschale); Haben prüft das nicht. Prüfe diese Belege und den Abzug in der EÜR.

> [!WARNING]
> <a id="rechnungen-mit-mehreren-buchungscodes"></a>**Rechnungen mit mehreren Buchungscodes:** Verteilt Accountable eine Rechnung auf mehrere Konten, kommt sie als mehrere Zeilen ohne gemeinsame Nummer; Haben fasst sie nicht zusammen. Prüfe Zeilen mit gleichem Lieferanten und Datum, sonst fehlen Teile in Aufwand und Vorsteuer. Wer einen eigenen Exportadapter nutzt, kann sie dort zusammenfassen und über den [Belegimport](belegimport.md) übernehmen.

## Was nicht übernommen wird

| Fehlt | Woher |
| --- | --- |
| IDEA-Export für die Betriebsprüfung | Accountable, Export „IDEA“, als IDEA-Export ablegen |
| Steuererklärungen | Accountable bzw. das Finanzamt, als PDF ablegen |
| Ausgangsrechnungen: Der Stapel enthält keine Positionen, der Import zählt und meldet sie nur | in Haben neu schreiben oder über die Eröffnungsbuchung führen |
| Kontakte | [CSV-Import](csv-import.md#kontakte) oder von Hand |
| <a id="bankumsätze-kommen-aus-den-kontoauszügen"></a>Bankumsätze | bis zum [Stichtag](umzug.md#stichtag) Kontoauszüge als PDF [ablegen](umzug.md#schritt-4-exporte-ablegen), danach Abruf oder Datei ([Bank](bank.md)); wechselst du die Quelle eines Kontos, achte auf [Dubletten](bank.md#dubletten) |
| Übermittelte Voranmeldungen | Protokolle ablegen |
| Anlagenverzeichnis (`Abschreibungstabelle.xlsx` wird nur archiviert) | [Anlagen übernehmen](anlagen.md) |

## Schritt 3 bis 5

Offene Posten, Exporte und Abgleich laufen wie unter [Umzug nach Haben](umzug.md#schritt-3-offene-posten-übernehmen). Bei Accountable:

- Den Buchungsstapel aus dem Export musst du nicht noch einmal ablegen; der Abgleich findet die Buchungen an ihren Belegnummern oder am Beleglink.
- Erlösbuchungen zählen bei „Jede Buchung mit Belegnummer findet ihren Beleg“ nicht mit, weil Accountable keine Ausgangsrechnungen exportiert.
- Die letzte Rechnungsnummer steht nicht im Stapel; trage sie aus Accountable in den Einstellungen nach.

## Vor der Kündigung

Zur [gemeinsamen Checkliste](umzug.md#vor-der-kündigung):

- [ ] IDEA-Export und Steuererklärungen getrennt abgelegt
- [ ] Kontakte angelegt (CSV-Import oder von Hand)
- [ ] Ausgangsrechnungen, die du weiter brauchst, in Haben geschrieben oder über die Eröffnungsbuchung geführt
- [ ] Belege mit Code 4288 (Arbeitszimmer) und Konto 4985 geprüft, 4985 bei Bedarf auf 4980 geändert
- [ ] Rechnungen mit mehreren Buchungscodes geprüft
