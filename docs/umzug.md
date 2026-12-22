---
title: "Umzug nach Haben: Bestand übernehmen und alte Buchhaltung kündigen"
description: >-
  Ablauf für jeden Umzug nach Haben: Stichtag und offene Posten, Exporte und DATEV-Stapel ablegen,
  Abgleich je Jahr, unveränderliches Archiv und Checkliste vor der Kündigung.
---

# Umzug nach Haben

Haben übernimmt deinen Bestand aus der bisherigen Buchhaltung, damit du das Abo kündigen kannst; der Abgleich je Jahr zeigt vorher, ob alles da ist. Der Umzug läuft unter **Einstellungen › Import**: Wähle unter **Bisherige Buchhaltung** dein Programm und klicke **Import starten**. Die Schritte stehen auf einer eigenen Seite; **Einstellungen › Import** über dem Titel führt zurück.

| Bisherige Buchhaltung | Weg | Seite |
| --- | --- | --- |
| Lexware Office (Lexoffice) | Public API, Skript über die Web-Oberfläche oder nur Exporte | [Umzug aus Lexoffice](lexoffice.md) |
| sevDesk | REST-API, ohne sie ein Skript im Browser, oder Export „Buchungsdaten & Belegbilder“ | [Umzug aus sevDesk](sevdesk.md) |
| FastBill | API, dazu zwei Skripte im Browser | [Umzug aus FastBill](fastbill.md) |
| MOCO | API, nur Rechnungen, Angebote, Kontakte, Zeiten und wiederkehrende Zusatzleistungen | [Umzug aus MOCO](moco.md) |
| BuchhaltungsButler | Exportdateien mit Testlauf | [Umzug aus BuchhaltungsButler](buchhaltungsbutler.md) |
| Accountable | DATEV-Export mit Originaldokumenten | [Umzug aus Accountable](accountable.md) |
| WISO EÜR & Kasse | Buchungs-CSV, Listen per CSV-Import | [Umzug aus WISO](wiso.md) |
| Papierkram | Jahres-ZIP (CSV, PDFs; optional Zeiten, Artikel, Kontoumsätze) oder API (Kontakte, Belege, Angebote, Kontoumsätze) | [Umzug aus Papierkram](papierkram.md) |
| eigener Exportadapter | geprüftes JSON-Paket über die Betreiber-CLI | [Belegimport](belegimport.md) |

<img src="screenshot-archiv.png" alt="Einstellungen › Import mit dem CSV-Import und dem Start des Umzugs" width="900">

## Worum es geht

Nach der Kündigung kommst du nicht mehr an Rechnungen, Belege und Buchungen in der alten Buchhaltung. Das Finanzamt kann aber noch Jahre später danach fragen ([§ 147 AO](https://www.gesetze-im-internet.de/ao_1977/__147.html)). Haben holt deshalb alles, was die Schnittstelle oder der Export hergibt, legt die Exporte unverändert daneben und zeigt je Geschäftsjahr, ob etwas fehlt. Was einmal im Archiv ist, lässt sich nicht mehr ändern oder löschen.

Bei Belegen, Auftragsdokumenten und DATEV-Buchungen stehen die Filter und das gewählte Jahr in der Adresse. Ohne Jahreswahl öffnet Haben das jüngste Archivjahr. Gibt es keine Treffer, öffnet **Filter zurücksetzen** die ungefilterte Liste desselben Jahres.

Der Altbestand bleibt von deiner laufenden Buchhaltung getrennt: Er fließt nicht in Bankabgleich, Voranmeldung und Auswertungen von Haben ein. Die einzige Ausnahme sind offene Posten, die du in [Schritt 3](#schritt-3-offene-posten-übernehmen) ausdrücklich übernimmst.

> [!WARNING]
> Kündige erst, wenn der Abgleich für jedes Jahr aufgeht. Wie weit der Abruf je Programm gegen echte Konten geprüft ist, steht auf der Seite des Programms.

> [!NOTE]
> Stimme den Umzug mit deiner Steuerberatung ab, besonders die Saldenvorträge zum Jahreswechsel und die Frage, welche Unterlagen du in welcher Form aufbewahren musst.

## Wann umziehen: am besten zum Jahreswechsel

Am einfachsten ist der Wechsel zum **1. Januar**. Das Jahr davor schließt du im alten Programm ab (EÜR und Voranmeldungen kommen dann vollständig aus einem System), und in Haben beginnt das neue Jahr ohne Altlasten:

- **Bank:** Ein neu verbundenes Konto ruft Haben ab dem 1. Januar des laufenden Jahres ab ([Bank](bank.md#welche-umsätze-abgerufen-werden)). Verbindest du im Januar, beginnen die Umsätze genau am Jahresanfang, ohne Überschneidung mit dem alten Programm.
- **Offene Posten** übernimmst du zum 31. Dezember (Schritt 3), **Anlagen** mit dem Restbuchwert zum 1. Januar ([Anlagen](anlagen.md#übernahme-aus-lexoffice), [CSV-Import](csv-import.md#anlagen)).
- **Das alte Programm** brauchst du danach nur noch für den Abschluss des alten Jahres.

Ein Wechsel **unter dem Jahr** geht auch, ist aber aufwendiger: Die Monate vor dem Wechsel stehen im alten Programm, die danach in Haben, und für die EÜR musst du beides zusammenführen. Beim Verbinden der Bank trägst du unter **Umsätze abrufen ab** den ersten Tag in Haben ein ([Bank](bank.md#automatischer-abruf)); Umsätze ab diesem Tag, die der Abruf nicht mehr liefert, importierst du als Datei ([Datei und Abruf mischen](bank.md#datei-und-abruf-mischen)).

Umsätze bis zum [Stichtag](#stichtag) gehören nicht in den Bankabgleich, weder per Abruf noch als Datei: Sie sind im alten Programm gebucht, und jede Zuordnung buchte sie in Haben noch einmal. Verbinde die Bank deshalb erst nach dem Stichtag, denn ein Abruf kann nicht in der Zukunft beginnen. Die Kontoauszüge bis zum Stichtag legst du als PDF in [Schritt 4](#schritt-4-exporte-ablegen) ab.

> [!CAUTION]
> Willst du Haben vorher ausprobieren, nimm dafür eine eigene Instanz und starte die echte Buchhaltung zum Jahreswechsel neu: Importierte Bankumsätze und Buchungen lassen sich nicht löschen.

## Voraussetzungen

- Firmendaten, Kontenrahmen und Versteuerungsart (Ist oder Soll) sind in Haben eingerichtet, wie im alten Programm ([Einrichtung](einrichtung.md)). Die Versteuerungsart bestimmt, wie offene Posten gebucht und wie die Umsatzsteuer im Abgleich gerechnet wird.
- Für einen Abruf über eine API braucht der Server HTTPS-Zugriff auf den Anbieter; welche Adresse, steht auf der Seite des Programms.

## Die Schritte

Die Seite nach **Import starten** führt Schritt für Schritt: Oben stehen alle Schritte, darunter der aktuelle, mit **Zurück** und **Weiter** gehst du durch; ein Klick auf einen Schritt oben springt direkt dorthin. Der Schritt steht in der Adresse: Neu laden bleibt dort, Zurück im Browser geht zum vorigen Schritt. Bei einem Weg ohne API fallen Schritt 1 und 2 weg oder werden zum Hochladen des Exports.

1. **Verbindung:** Zugang zum alten Programm eintragen.
2. **Abruf:** Kontakte, Rechnungen und Belege holen.
3. **Offene Posten** zum Stichtag übernehmen.
4. **Exporte ablegen:** DATEV-Stapel, Export für die Betriebsprüfung, ELSTER-Protokolle, Kontoauszüge.
5. **Abgleich je Jahr** prüfen.

Bei sevDesk steht nach den offenen Posten noch ein Schritt für die [Anlagen](sevdesk.md#schritt-4-anlagen-übernehmen); Exporte und Abgleich sind dort Schritt 5 und 6.

## Schritt 1: Verbindung

Trag den Zugang ein (API-Schlüssel, Token oder Login, je nach Programm) und klicke **Prüfen und speichern**. Haben fragt damit einmal beim Anbieter an; klappt das, stimmen die Angaben. Der Zugang wird verschlüsselt gespeichert und steht weder im Änderungsprotokoll noch im Jahresexport.

Haben liest nur und ändert im alten Programm nichts; die einzige Ausnahme ist der Auftrag für den DATEV-Export bei sevDesk, [über die API](sevdesk.md#schritt-3-5-und-6) oder [per Skript](sevdesk.md#sicherung-aus-der-web-oberfläche). Entferne den Zugang nach dem Umzug in Haben. Das löscht ihn nur in Haben; widerrufe ihn auch beim Anbieter.

## Schritt 2: Abruf

**Alles abrufen** startet den Abruf im Hintergrund; du kannst die Seite verlassen, der Fortschritt aktualisiert sich. Es läuft immer nur ein Abruf, gleich aus welcher Quelle. Der Abruf hält die Grenzen der API ein und dauert bei einigen hundert Belegen eine Weile.

- **Kontakte:** Gibt es in Haben schon einen Kontakt mit demselben Namen (Groß- und Kleinschreibung egal), der nicht aus derselben Quelle stammt, verknüpft Haben ihn, statt einen zweiten anzulegen; er behält seine Angaben. Der Fortschritt zählt das unter „verknüpft“.
- **Belege:** Beträge rechnet Haben in Cent um; maßgeblich sind Brutto und Steuer des Belegs, Netto ergibt sich daraus. Entwürfe bleiben draußen.
- **Fortsetzen:** Ein neuer Abruf überspringt alles, was schon im Archiv liegt, und holt fehlende Belege und Dateien nach.

Der Schritt ist erledigt, wenn ein Lauf fertig und die Liste der fehlgeschlagenen Belege leer ist.

### Wenn etwas schiefgeht

| Was du siehst | Was du tust |
| --- | --- |
| Lauf mit Fehlermeldung abgebrochen: Zugang ungültig oder Berechtigung fehlt | Zugang und Tarif beim Anbieter prüfen, neu eintragen, **Erneut abrufen** |
| Lauf abgebrochen, etwa nach einem Neustart des Servers oder mit **Abbrechen** | **Erneut abrufen** setzt dort fort |
| Belege in der Liste der fehlgeschlagenen Belege | **Erneut abrufen**; bleibt einer, die Meldung lesen und im alten Programm prüfen |
| Beleg ohne Datei oder mit fehlendem Anhang | **Erneut abrufen**; sonst den [Dateistand](#dateistand) klären. Bis dahin lässt er sich als offener Posten nicht übernehmen |

## Schritt 3: Offene Posten übernehmen

Rechnungen, die deine Kunden noch nicht bezahlt haben, und Eingangsrechnungen, die du noch zahlen musst, sollen nach dem Umzug in Haben bezahlt werden. Dieser Schritt listet sie auf, sobald Belege da sind. Mit **Übernehmen** (oder **Alle … übernehmen**) holst du sie herüber:

- Eine offene **Ausgangsrechnung** wird eine festgeschriebene Rechnung in Haben, mit dem Original-PDF und der Nummer aus dem alten Programm; ohne Nummer bekommt sie `LX-` (Lexoffice), `SD-` (sevDesk) oder `FB-` (FastBill) plus die Kennung von dort. Je Steuersatz entsteht eine Position.
- Ein offener **Ausgabebeleg** wird ein gebuchter Beleg mit Zahlung „Bank“, mit Datei, Lieferant, Nummer, Datum, Fälligkeit und Beträgen je Steuersatz. Die Kategorie leitet Haben aus dem alten Programm ab; sie zählt nur für die Aufteilung in der EÜR.
- Die offene **Zahllast einer Voranmeldung** wird kein Beleg, denn sie ist keine Betriebsausgabe. Ihre Lastschrift ordnest du im Bankabgleich als **Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)** zu (SKR03 1780, SKR04 3820); in der EÜR steht sie in der Zeile „An das Finanzamt gezahlte Umsatzsteuer“.


Fehlt der Ausgangsrechnung ein verknüpfter Kontakt, nutzt Haben einen einzelnen aktiven Kontakt gleichen Namens (ohne Rand-Leerzeichen, unabhängig von Groß- und Kleinschreibung) und ergänzt bei Bedarf die Kundenrolle. Bei keinem oder mehreren Treffern oder wenn sich die beiderseits angegebene PLZ oder der Ort unterscheiden, legt Haben den Kontakt aus der Rechnungsadresse neu an.

> [!CAUTION]
> **Übernehmen** lässt sich nicht rückgängig machen: Die Rechnung ist danach festgeschrieben, der Beleg gebucht, und der [Stichtag](#stichtag) steht für alle weiteren Posten fest. Eine übernommene Rechnung korrigierst du nur noch mit einer [Stornorechnung](rechnungen-korrigieren.md#storno-und-rechnungskorrektur); einen übernommenen Beleg kannst du gar nicht stornieren, weil er schon im alten Programm gebucht ist, mit Vorsteuerabzug auch angemeldet ([Stornieren](belege.md#stornieren-und-neu-erfassen)). Prüfe vorher Stichtag, Kontakt und Beträge.

Danach ordnest du die Zahlung wie gewohnt im [Bankabgleich](bank.md) zu. Sie muss in Haben ankommen: Ruft Haben die Bank erst ab einem späteren Tag ab, lädst du den Kontoauszug für die Tage zwischen Stichtag und Abrufbeginn als Datei hoch.

### Stichtag

Der Stichtag ist der letzte Tag der alten Buchhaltung, beim Wechsel zum Jahresanfang der 31. Dezember. Offen ist, was an diesem Tag offen war, nicht beim Abruf: Eine Rechnung vom Dezember, die im Januar bezahlt wurde, steht in der Liste, mit dem Betrag, der nach dem Stichtag bezahlt wurde. Eine Zahlung am Stichtag selbst gehört noch zur alten Buchhaltung.

| Fall | Stichtag, den Haben vorschlägt |
| --- | --- |
| Eine Eröffnung ist gebucht (GmbH und UG) | Der Tag vor der Eröffnung, fest |
| Einzelunternehmen, schon ein Posten übernommen | Der Tag vor der Buchung der ersten Übernahme, fest |
| GmbH oder UG mit DATEV-Stapel im Archiv | 31.12. des letzten Stapeljahres, fest; dort setzt die [Eröffnung aus dem Stapel](#eröffnung-aus-dem-datev-stapel-gmbh-und-ug) an |
| GmbH oder UG sonst | 31.12. des letzten Jahres der alten Buchhaltung, höchstens des Vorjahres |
| Einzelunternehmen | 31.12. des letzten Jahres der alten Buchhaltung; reicht sie ins laufende Jahr, der Tag vor heute |

Das letzte Jahr der alten Buchhaltung ist das Jahr des letzten Belegs bzw. DATEV-Stapels. Im Einzelunternehmen änderst du den Stichtag vor der ersten Übernahme mit **Stichtag ändern**, etwa beim Wechsel unter dem Jahr auf den Tag vor dem Beginn in Haben. Sobald ein Posten übernommen ist, steht er fest.

### Wie gebucht wird

Erlös und Aufwand stehen schon in den alten Büchern. Haben bucht deshalb gegen den Saldenvortrag (Konto 9000), am Tag nach dem Stichtag; die Buchungssätze stehen unter [Buchungssätze](buchhaltung-buchungssaetze.md#eröffnungsbuchungen-für-offene-posten-aus-lexoffice).

| Fall | Umsatz- bzw. Vorsteuer |
| --- | --- |
| Rechnung, Ist-Versteuerung | Noch nicht angemeldet; fällig mit dem Zahlungseingang in Haben, in der Voranmeldung des Zahlungsmonats |
| Rechnung, Soll-Versteuerung | Schon im alten Programm angemeldet; Haben zählt sie nicht noch einmal |
| Rechnung zu 0 % | Ohne Kennzahl, auch Zahlung, Ausbuchung, Storno und Korrektur in Haben: Haben übernimmt Rechnungen aus Lexoffice und sevDesk als „Regulär“ ohne ihre Steuerart, und 0 % kann dort auch steuerfrei, Ausland oder Kleinunternehmer sein. War es Photovoltaik (§ 12 Abs. 3 UStG), trägst du in der Voranmeldung unter [Werte von Hand ändern](umsatzsteuer.md#werte-von-hand-ändern) in Kz 87 ein, was Haben sonst melden würde: bei Ist Zahlungen und Erstattungen, bei Soll nur Minderungen wie Skonto, Forderungsausfall (auch in Kz 50), Storno und Korrektur. Die [Umsatzsteuererklärung](jahreserklaerung.md#umsatzsteuererklärung) rechnet Haben ohne diese Beträge |
| Eingangsbeleg | Vorsteuer schon im alten Programm angemeldet; Haben zählt sie nicht noch einmal |
| Eingangsbeleg als Kleinunternehmer oder [ohne Vorsteuerabzug](belege.md#ohne-vorsteuerabzug) | Keine Vorsteuer ([§ 15 Abs. 2 Satz 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html), als Kleinunternehmer mit [§ 19 Abs. 1](https://www.gesetze-im-internet.de/ustg_1980/__19.html)); die Zahlung zählt in der EÜR brutto in der Kategorie des Belegs |
| Eingangsbeleg mit [nicht abziehbaren Geschenken](belege.md#kategorien) | Keine Vorsteuer ([§ 15 Abs. 1a UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)); die Zahlung zählt in der EÜR brutto in der Spalte „nicht abziehbar“. Hat das alte Programm die Vorsteuer abgezogen, korrigierst du dort |
| Gutschrift an einen Kunden, Ist-Versteuerung | Minderung noch nicht angemeldet; die Rückzahlung im Bankabgleich mindert sie im Monat der Zahlung ([§ 17 Abs. 1 Satz 8 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html)) |
| Gutschrift an einen Kunden (Soll) oder vom Lieferanten | Mit dem Datum der Gutschrift im alten Programm gemeldet; Haben zählt sie nicht noch einmal. Erstattet sie schon Bezahltes, wäre die Minderung erst mit der Rückzahlung fällig (§ 17 Abs. 1 Satz 8 UStG); eine Abweichung zeigt der Abgleich |

Ob Haben bei einem übernommenen Eingangsbeleg Vorsteuer abzieht, richtet sich nach dem Kleinunternehmer-Stand am Tag der Leistung, nicht nach dem Eingang der Rechnung oder dem Tag der Übernahme ([UStAE 15.1 Abs. 5 und 6](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-15/ae-15-1.html)):

- Den Tag der Leistung nimmt Haben aus dem Leistungsdatum, wenn das alte Programm eines mitliefert, sonst das Belegdatum. Bei einem Leistungszeitraum ist es sein letzter Tag, auch wenn er über den Wechsel reicht: Eine sonstige Leistung über einen Zeitraum ist erst mit seinem Ende ausgeführt ([UStAE 13.1 Abs. 3 Satz 2](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-13/ae-13-1.html)).
- Waren Teilleistungen vereinbart, etwa je Monat, oder fasst der Beleg mehrere Lieferungen oder Leistungen zusammen, zählt jede für sich (UStAE 15.2 Abs. 2 Satz 11, 13.1 Abs. 2 Satz 3 und Abs. 3 Satz 1). Das weiß Haben nicht; reicht ein solcher Beleg über den Wechsel, kläre ihn mit der Steuerberatung.
- Den Tag des Wechsels kennt Haben aus „Regelbesteuerung ab“: in den [Firmendaten](einrichtung.md#wechsel-zur-regelbesteuerung) oder, wenn du bis zum Umzug Kleinunternehmer warst, in den [Fragen zur Einrichtung](einrichtung.md#fragen-zur-einrichtung) bei „Warst du vorher Kleinunternehmer?“. Sonst ist es der Tag, an dem du den Haken in den Firmendaten geändert hast. Trage ihn vor der ersten Übernahme ein. Die Übernahmebuchung am Tag nach dem Stichtag sperrt diesen und frühere Wechseltage.
- Warst du am Belegdatum Kleinunternehmer, am Tag der Leistung aber regelbesteuert, etwa bei einer Vorauszahlungsrechnung vor dem Wechsel zur Regelbesteuerung oder bei einer Rechnung nach dem Wechsel zum Kleinunternehmer für eine Leistung davor, zieht Haben die Vorsteuer ab. Das alte Programm hat sie nicht angemeldet, darauf weist die Notiz am Beleg hin. Trage sie nach:
    - für die Zeit, in der du Leistung und Rechnung beide hattest ([UStAE 15.2 Abs. 2 Satz 6](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf?__blob=publicationFile&v=44#page=584)), bei Zahlung nach dem Wechsel, aber vor der Leistung, für die Zeit der Zahlung ([UStAE 15.3 Abs. 1 Satz 2](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf?__blob=publicationFile&v=44#page=615)),
    - in einer Voranmeldung nach dem Stichtag mit [Werte von Hand ändern](umsatzsteuer.md#werte-von-hand-ändern), für eine Zeit davor als Berichtigung,
    - in der Umsatzsteuererklärung des Jahres, die Haben ohne diesen Betrag rechnet: Gib sie dann in [Mein ELSTER](elster-abgabe.md#über-mein-elster) ab.
- Warst du am Belegdatum regelbesteuert, am Tag der Leistung aber Kleinunternehmer, zieht Haben keine Vorsteuer ab, etwa bei einer Rechnung nach dem Wechsel zur Regelbesteuerung für eine Leistung davor oder bei einer Rechnung vor dem Wechsel zum Kleinunternehmer für eine Leistung danach. Das alte Programm hat sie angemeldet, darauf weist die Notiz am Beleg hin. Berichtige die Voranmeldung, in der sie steht.
- Hast du auf eine Rechnung, deren Leistung erst nach dem Wechsel lag, schon vor dem Wechsel gezahlt, kläre sie mit der Steuerberatung: Für das Gezahlte gilt statt Nachtragen oder Berichtigen nur [§ 15a UStG](https://www.gesetze-im-internet.de/ustg_1980/__15a.html) zum Tag des Wechsels ([amtlicher UStAE, Abschnitt 15.3 Abs. 2, Stand 13.11.2026](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf?__blob=publicationFile&v=44#page=615)).

„Ohne Vorsteuerabzug“ nimmt Haben wie beim Buchen aus den Firmendaten beim Übernehmen; steuerlich zählt auch dafür der Stand am Tag der Leistung ([UStAE 15.12 Abs. 2](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-15/ae-15-12.html)). Hat sich die Einstellung bis zur Übernahme geändert, oder der Kleinunternehmer-Stand mit dem Umzug und Haben kennt den Stand davor nicht (etwa beim Wechsel zum Kleinunternehmer), gibst du die Anlage EÜR in [Mein ELSTER](elster-abgabe.md#über-mein-elster) ab und setzt dort die Steuer dieser Belege um:

- Leistung aus der Zeit als Kleinunternehmer oder ohne Vorsteuerabzug: von den gezahlten Vorsteuerbeträgen in die Kategorie.
- Leistung aus der Zeit mit Vorsteuerabzug: aus der Kategorie zu den gezahlten Vorsteuerbeträgen.

Zahlungen nach dem Stichtag zählen in EÜR und Voranmeldung von Haben: In der EÜR zählt der Zufluss ([§ 11 Abs. 1 EStG](https://www.gesetze-im-internet.de/estg/__11.html)), bei Ist-Versteuerung entsteht die Umsatzsteuer mit der Vereinnahmung ([§ 13 Abs. 1 Nr. 1 Buchst. b UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html)). Die Buchung gegen 9000 berührt die EÜR nicht.

### Was nicht übernommen wird

Statt des Knopfs steht der Grund da. Eine Gutschrift an einen Kunden wird Korrektur ihrer Rechnung, wenn diese übernommen ist, sonst eine Korrektur ohne Rechnung in Haben.

| Hinweis | Was du tust |
| --- | --- |
| nach dem Stichtag ausgestellt | Gehört in die Bücher von Haben: dort als Rechnung bzw. Beleg erfassen, oder im Einzelunternehmen den Stichtag später setzen. Eine Gutschrift an einen Kunden zu einer Rechnung davor, die du nicht als offenen Posten übernommen hast, übernimmst du mit [Ausgangsrechnung hochladen](rechnungen.md#storno-oder-korrektur-zu-einer-rechnung-vor-dem-start); zu einer übernommenen erstellst du in Haben eine [Rechnungskorrektur](rechnungen-korrigieren.md#storno-und-rechnungskorrektur) |
| bis zum Stichtag teilweise bezahlt | Den Rest im alten Programm ausgleichen oder die Zahlung in Haben direkt buchen |
| Stand am Stichtag unklar | Im alten Programm prüfen, wann und was gezahlt wurde, und von Hand erfassen |
| Stand am Stichtag unklar (Original storniert) | Nichts: Ein storniertes Original ist weder Forderung noch Verbindlichkeit |
| Fremdwährung, Steuersatz außer 19, 7 und 0 %, Betrag nicht positiv | Von Hand in Haben erfassen |
| Umsatzsteuer an das Finanzamt | Die Zahlung im Bankabgleich als „Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“ zuordnen, eine Sondervorauszahlung als „Sondervorauszahlung bei Dauerfristverlängerung (Zahlung oder Erstattung)“ |
| Gutschrift zu Rechnung …, die noch offen ist | Erst die Rechnung übernehmen; **Alle … übernehmen** macht das in dieser Reihenfolge |
| Einnahmebeleg | Keine Rechnung: den Zahlungseingang direkt buchen. Ist die Umsatzsteuer schon angemeldet (Soll-Versteuerung), darf sie in Haben nicht noch einmal anfallen |
| Privatentnahme bzw. -einlage, Stammkapital oder Darlehen, Gesellschafter, Steuern vom Einkommen, Geldtransit | Weder Einnahme noch Ausgabe: die Zahlung im Bankabgleich der genannten Art zuordnen, Stammkapital direkt buchen |
| Gewerbesteuer, Einkommensteuer (Einzelunternehmen) | Gewerbesteuer ist keine Betriebsausgabe ([§ 4 Abs. 5b EStG](https://www.gesetze-im-internet.de/estg/__4.html)), Einkommen- und Kirchensteuer sind privat ([§ 12 Nr. 3 EStG](https://www.gesetze-im-internet.de/estg/__12.html)): als „Steuerzahlung“ zuordnen |
| Datei fehlt, Abruf fehlgeschlagen oder XML der E-Rechnung fehlt | Datei im alten Programm anhängen und **Erneut abrufen**; bei einer Sicherung oder einem Export die neue Datei hochladen |

Außerdem lehnt Haben ab, wenn die Rechnungsnummer in Haben schon vergeben ist, wenn sich die Steuer aus den Positionen nicht centgenau nachbilden lässt ([Netto- oder Bruttopreise](rechnungen.md#nettopreise-oder-bruttopreise)) oder wenn die Datei schon als Beleg in Haben liegt (dann bezahlst du dort).

## Schritt 4: Exporte ablegen

Was die API nicht liefert, lädst du als Datei hoch: Art, Geschäftsjahr (beim DATEV-Stapel optional) und eine oder mehrere Dateien wählen (bis zu 50 auf einmal, je höchstens 100 MB), dann **Ins Archiv legen**. Haben übernimmt einen Upload ganz oder gar nicht und nennt bei einer Ablehnung den Grund; lade ihn dann ohne diese Datei noch einmal hoch.

| Art | Was | Was Haben damit macht |
| --- | --- | --- |
| DATEV-Buchungsstapel | je Geschäftsjahr die CSV mit den Buchungen, von der Kanzlei auch als ZIP | Ablegen und zeilenweise einlesen |
| IDEA-Export | Export für die Betriebsprüfung (GoBD) | Ablegen |
| ELSTER-Protokoll | Übertragungsprotokolle der Voranmeldungen | Ablegen |
| Kontoauszug | von der Bank, als PDF | Ablegen |
| Sonstiges | alles andere, was du aufheben willst | Ablegen |

Jede Datei bleibt byte-genau erhalten, Haben erkennt sie an ihrem SHA-256. Dieselbe Datei zweimal lehnt Haben ab.

> [!IMPORTANT]
> Bei IDEA-Export, ELSTER-Protokollen und Kontoauszügen ist das **Geschäftsjahr** Pflicht; danach richten sich Abgleich und Jahresexport.

### DATEV-Buchungsstapel

Haben erkennt einen Buchungsstapel am Inhalt: DATEV-Format EXTF (oder DTVF), Formatkategorie 21. Andere DATEV-Exporte legt es als **Sonstiges** ab und sagt es dir; Debitoren/Kreditoren übernimmst du über den [CSV-Import der Kontakte](csv-import.md#kontakte-aus-datev).

- **Spalten:** Haben sucht sie über ihren Namen, auch die vereinfachten aus Lexware Office. Pflicht sind Umsatz, Soll/Haben-Kennzeichen, Konto, Gegenkonto und Belegdatum.
- **Geschäftsjahr:** Lässt du es leer, nimmt Haben das Jahr aus der Kopfzeile.
- **Fehler** wie ein negativer Umsatz, ein fehlendes Konto oder ein unmögliches Datum lehnen die ganze Datei ab, mit Zeilennummer.
- **Ein Zeitraum nur einmal:** Liegt eine schon eingelesene Buchung im Zeitraum des neuen Stapels, lehnt Haben ihn ab. Herausnehmen lässt sich ein Stapel nicht.
- **Ein Jahr aus der Kanzlei:** DATEV liefert ein Jahr als viele Stapel, die sich überschneiden. Lade sie in einem Upload hoch. Steht dieselbe Buchung in zwei Stapeln, lehnt Haben ab, außer der Upload enthält ihren Storno per Generalumkehr.
- **ZIP aus DATEV:** Haben packt sie aus und legt jeden Stapel mit dem Jahr aus seiner Kopfzeile ab. Jede andere ZIP liegt unverändert im Archiv.

Unter **DATEV-Buchungen** siehst du die Zeilen je Jahr, durchsuchbar nach Text, Belegfeld und Konto, mit den Filtern „Nur ohne passenden Beleg“ und „Aufladung ohne Bezug“ (Aufladungen eines Guthabens ohne Belegnummer, [Bank](bank.md#aufladung-eines-guthabens)). Ein Belegfeld ohne Ziffer gilt nicht als Belegnummer. Wo eine Steuerautomatik greift, sind die Beträge brutto. Ein [KI-Assistent](ki-assistenten.md#voranmeldungen-aus-lexware-office-vergleichen) liest Salden und Buchungen ebenfalls.

## Schritt 5: Abgleich je Jahr

Für jedes Geschäftsjahr, aus dem Belege, Buchungen oder Dateien vorliegen, zeigt Haben eine Karte mit Prüfungen. Ein Jahr ist „vollständig“, wenn alle erfüllt sind:

| Prüfung | Erfüllt, wenn |
| --- | --- |
| Belege und Rechnungen per API abgerufen | mindestens ein Beleg mit Datum in diesem Jahr vorliegt |
| Jeder Beleg hat eine Datei | kein Beleg des Jahres ohne Datei ist; bestätigte und Buchungen ohne Beleg zählen getrennt ([Dateistand](#dateistand)). **Belege mit fehlender Datei ansehen** zeigt die Liste |
| DATEV-Buchungsstapel übernommen | Buchungen mit Datum in diesem Jahr eingelesen sind |
| Jede Buchung mit Belegnummer findet ihren Beleg | jede Buchung mit Belegfeld 1 einen Beleg mit derselben Nummer (Leerzeichen, führende Nullen und Groß-/Kleinschreibung egal) oder über den Beleglink findet; Buchungen ohne Belegnummer, etwa Umbuchungen, zählt Haben nur |
| IDEA-Export archiviert | eine Datei der Art IDEA mit diesem Jahr vorliegt |
| ELSTER-Protokolle archiviert | mindestens ein ELSTER-Protokoll mit diesem Jahr vorliegt |
| Kontoauszüge archiviert | mindestens ein Kontoauszug mit diesem Jahr vorliegt |

Daneben stehen Einnahmen netto, Umsatzsteuer, Ausgaben netto und Vorsteuer nach Belegdatum und die letzte Rechnungsnummer des Jahres. Vergleiche die Summen mit den Auswertungen im alten Programm.

Was weder Einnahme noch Ausgabe ist (Privates, Geldtransit, Darlehen, bei GmbH und UG Gesellschafter, Kapital und Steuern vom Einkommen), fehlt in diesen Summen und steht in einer eigenen Tabelle **Weder Einnahme noch Ausgabe**. Weicht eine Summe ab, steckt der Unterschied oft hier.

Gibt es für ein Jahr keine Belege, rechnet Haben die Summen näherungsweise aus dem DATEV-Stapel: Erlöse und Aufwand nach Kontenklassen (SKR03 8 sowie 3 und 4, SKR04 4 sowie 5 und 6), die Steuer wie im [Abschluss aus dem Stapel](#abschluss-aus-dem-datev-stapel-gmbh-und-ug) oder aus den Steuerkonten. Bei § 13b und beim innergemeinschaftlichen Erwerb zählt nur der Nettobetrag; Umbuchungen zwischen Steuerkonten zählen nicht.

### Umsatzsteuer je Monat

Hat ein Jahr Belege, klappt in seiner Karte **Umsatzsteuer je Monat** die Kennzahlen je Monat auf, gerechnet aus diesen Belegen. Wie die Steuerarten des alten Programms auf die Kennzahlen kommen, steht auf seiner Seite.

| Spalte | Inhalt |
| --- | --- |
| Kz 81, Kz 86 | Bemessungsgrundlage der Umsätze zu 19 bzw. 7 % |
| Kz 66 | Vorsteuer aus Ausgabebelegen nach Belegdatum |
| Kz 21, 41, 43, 45, 60 … | Sonderfälle nach der Steuerart der Rechnung; erscheinen nur, wenn im Jahr etwas drinsteht |
| Steuerfrei | Kz 48 nach § 4 Nr. 8–29 UStG, als Kleinunternehmer ab 2025 ebenfalls Kz 48 ([Umsätze ohne Steuer](umsatzsteuer.md#umsätze-ohne-steuer-kz-21-41-43-45-und-48)) |
| OSS | Fernverkäufe und elektronische Dienstleistungen über das OSS-Verfahren; gehören nicht in die Voranmeldung |
| Andere Sätze | 0 %, Altsätze und unbekannte Steuerarten, nur zur Information |

Bei Soll-Versteuerung zählen Einnahmen nach Belegdatum. Bei Ist-Versteuerung zählen sie im Monat der einzelnen Zahlungen; eine Teilzahlung lässt den Rest offen, Skonto, Mahnkosten und Forderungsausfälle zählen nicht, eine Zahlung an einer stornierten Rechnung ebenfalls nicht. Kz 21, 41, 45 und 60 zählen auch bei Ist-Versteuerung im Monat der Rechnung. Gutschriften mindern die Umsätze.

Lege die übermittelten Voranmeldungen (ELSTER-Protokolle) daneben und vergleiche Monat für Monat. ELSTER meldet Bemessungsgrundlagen in vollen Euro, kleine Abweichungen sind normal. Größere entstehen durch nachträgliche Korrekturen, von Hand angepasste Voranmeldungen oder Stornos im alten Programm; kläre sie vor der Kündigung.

### Rechnungsnummern weiterzählen

Im laufenden Jahr erinnert die Karte daran, die nächste Rechnungsnummer in den [Einstellungen](einrichtung.md) auf die Nummer nach der letzten aus dem alten Programm zu setzen, damit der Nummernkreis lückenlos weiterläuft.

## Dateistand

Fehlt einem Beleg eine Datei, hält Haben fest, warum. Belegansicht, Abgleich und Jahresexport zeigen den Stand:

| Stand | Wann | Was du tust |
| --- | --- | --- |
| Abruf fehlgeschlagen | Das alte Programm nennt eine Datei, gibt sie aber nicht heraus | **Erneut abrufen** |
| Anhang fehlt | Das PDF ist da, das XML der E-Rechnung kam mit Fehler | **Erneut abrufen** |
| Ohne Datei | Der Beleg kam ohne Datei | Datei im alten Programm anhängen und **Erneut abrufen**, bei einem Export neu hochladen; bestätigen lässt sich das nicht |
| Ohne Datei, zu prüfen | sevDesk nennt am Beleg keine Datei | In sevDesk nachsehen; gibt es wirklich keine, in der Belegansicht bestätigen |
| Ohne Datei, bestätigt | Du hast es bestätigt | Nichts; zählt im Abgleich getrennt |
| Ohne Beleg | Die Buchung hat keinen Einzelbeleg (Accountable, Buchungen ohne Beleg aus der Lexoffice-Sicherung, WISO) | Bei einer Ausgabe aus Accountable oder der Lexoffice-Sicherung auf Wunsch mit **Buchung ohne Beleg bestätigen** festhalten; sonst bleibt es ein Merkmal der Buchung |

Die Bestätigung speichert Name, Uhrzeit und Notiz und lässt sich mit Grund zurücknehmen; jeder Stand bleibt im Verlauf. Eine Rechnung oder Gutschrift lässt sich nicht als „ohne Datei“ bestätigen. Die Bestätigung ändert nichts an der Steuer: Für den Vorsteuerabzug braucht es die Rechnung ([§ 15 Abs. 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)).

## Skripte im Browser

Wo die Schnittstelle Daten nicht hergibt, holt ein Skript aus deiner Haben-Instanz sie in deinem angemeldeten Browser: die Sicherung aus [Lexware Office](lexoffice.md#sicherung-aus-der-web-oberfläche) und [sevDesk](sevdesk.md#sicherung-aus-der-web-oberfläche) sowie [Belege](fastbill.md#belege-die-fastbill-nur-im-browser-herausgibt) und [Buchungsstapel](fastbill.md#buchungsstapel-per-skript) aus FastBill. Du kopierst es in Haben mit **Skript kopieren**, fügst es in der Konsole der Entwicklerwerkzeuge (F12) ein und lädst die heruntergeladenen Dateien in Haben hoch. Es schickt nichts an Haben und ändert beim Anbieter nichts, außer dem [Auftrag für den DATEV-Export bei sevDesk](sevdesk.md#sicherung-aus-der-web-oberfläche).

> [!WARNING]
> Füge in die Konsole nur dieses Skript aus deiner eigenen Haben-Instanz ein, nie Code, den dir jemand schickt. Kein Support fragt dich danach.

### Darf ich das?

Wir halten das für zulässig, können es aber nicht zusichern; das ist keine Rechtsberatung. Das Skript ist dafür gedacht, deine eigenen Daten zum Umzug mitzunehmen, nicht für den laufenden Betrieb. Du holst sie mit deiner eigenen Anmeldung, das Skript umgeht keinen Schutz und ändert nichts an deinen Daten. Dafür sprechen:

- **EU Data Act** ([Verordnung (EU) 2023/2854](https://eur-lex.europa.eu/eli/reg/2023/2854/oj), Art. 23 ff., seit 12. September 2025): Anbieter von Cloud- und Software-Diensten dürfen den Wechsel zu einem anderen Dienst und die Mitnahme deiner Daten nicht behindern.
- **Datenübertragbarkeit** ([Art. 20 DSGVO](https://eur-lex.europa.eu/eli/reg/2016/679/oj)), soweit die Daten dich als Person betreffen, etwa als Einzelunternehmer.
- **Aufbewahrungspflicht** ([§ 147 AO](https://www.gesetze-im-internet.de/ao_1977/__147.html)): Du musst Rechnungen, Belege und Buchungen zehn Jahre vorlegen können, auch nach der Kündigung.

Lies trotzdem die AGB deines Anbieters; sie gelten zwischen dir und ihm. Haben gehört nicht zu den Anbietern, aus denen es Daten übernimmt, und wird von ihnen weder unterstützt noch geprüft; ihre Namen sind Marken ihrer Inhaber.

## Offene Zeiten (FastBill und MOCO)

Zeiten, die noch auf keiner Rechnung stehen, kommen als [Zeiteinträge](leistungen.md) zum Kunden.

Bei FastBill und MOCO gibt es den Kasten **Offene Zeiten**, sobald der Zugang hinterlegt ist:

1. **Vorschau holen** ruft Zeiten und Projekte ab und zeigt je Kunde Anzahl, Dauer und Summe netto, dazu was nicht geht.
2. **… Zeiteinträge übernehmen** legt sie an. Fehlt ein Kunde in Haben, zuerst **Alles abrufen**.

Ein erneutes Übernehmen aktualisiert offene Einträge, statt sie zu verdoppeln; was in Haben schon abgerechnet ist, bleibt. Rechne übernommene Zeiten danach nur noch in Haben ab, damit keine zweimal auf eine Rechnung kommt. Was je Programm nicht übernommen wird, steht unter [FastBill](fastbill.md#offene-zeiten) und [MOCO](moco.md#offene-zeiten).

Aus Papierkram kommen die Zeiteinträge mit dem [Jahres-ZIP](papierkram.md#zeiteintraege) (kein eigener Kasten); die CSV kennzeichnet nicht, was schon abgerechnet war.

## Unveränderlich archiviert

Abgerufene Belege, ihre Dateien, archivierte Exporte und DATEV-Buchungen kann niemand mehr ändern oder löschen ([Architektur](architektur.md)). Jede abgelegte Datei und jeder Abruf stehen im Änderungsprotokoll.

Unter **Belege** findest du den Altbestand je Jahr, filterbar nach Einnahmen und Ausgaben, nach Nummer, Kontakt oder Notiz, ab drei Zeichen nach dem [Text im PDF](suche.md#was-sie-findet) und mit dem Filter „ohne Datei“. Unter **Originaldateien** liegen die hochgeladenen Exporte. Archivierte Belege stehen auch auf der [Kontaktseite](kontakte.md#rechnungen-und-belege-am-kontakt).

Im [Jahresexport](exporte.md#jahresexport) steht der Altbestand jedes Jahres unter `lexoffice/`, gleich aus welchem Programm: Belege mit Dateien, `belege.csv` mit der Spalte „Quelle“, `datev-buchungen.csv` und die Originalexporte unter `originale/`. Angebote und andere Auftragsdokumente liegen unter `sevdesk/`, `fastbill/` bzw. `moco/`.

## GmbH und UG

Für eine GmbH oder UG läuft der Umzug genauso. Weil sie bilanziert, kommen zu den offenen Posten die übrigen Bestände zum Stichtag dazu. Liegt der DATEV-Stapel des Vorjahres im Archiv, schlägt Haben die ganze [Eröffnung aus dem Stapel](#eröffnung-aus-dem-datev-stapel-gmbh-und-ug) vor. Ohne Stapel erfasst du Bank, Stammkapital, Gewinnvortrag und Gesellschafter-Verrechnungskonto als [Eröffnungsbuchung](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug) von Hand gegen 9000, Anlagen über das [Anlagenverzeichnis](anlagen.md); die Werte stehen in der Schlussbilanz des Vorjahres. Den ganzen Ablauf zeigt [GmbH und UG](gmbh.md).

### Abschluss aus dem DATEV-Stapel (GmbH und UG)

Unter **DATEV-Buchungen** rechnet Haben aus dem Stapel eines Jahres Bilanz, GuV, Körperschaft- und Gewerbesteuer wie den [Jahresabschluss](gmbh-abschluss.md#jahresabschluss-gmbh-und-ug) aus dem eigenen Journal. So vergleichst du ein altes Jahr mit dem Abschluss der Steuerberatung. Gebucht wird nichts.

- **Steuer:**
  - Auf einem Automatikkonto und mit Steuerschlüssel ist der Betrag brutto und wird auf Erlös-/Aufwandskonto und Umsatz-/Vorsteuer aufgeteilt (19 % oder 7 %: SKR03 1776, 1771, 1576, 1571; SKR04 3806, 3801, 1406, 1401).
  - Bei § 13b und innergemeinschaftlichem Erwerb bleibt der Betrag netto; Vorsteuer und Umsatzsteuer kommen in gleicher Höhe dazu (§ 13b mit 19 %: SKR03 1577 und 1787, SKR04 1407 und 3837).
  - Drei- und vierstellige Schlüssel gelten wie zweistellige (401 wie 9, 5401 als Minderung); Schlüssel 40 hebt die Automatik auf. Gegenüber einem Personenkonto gilt der Schlüssel dem Sachkonto, sonst dem Konto ohne „KU“ (bei beiden dem Erfolgskonto). Nicht nachgerechnete Fälle (etwa unbekannte oder nicht abziehbare Schlüssel, Sätze außer 7 und 19 %, § 13a, Dreiecksgeschäfte) bleiben wie gebucht und stehen als Hinweis über der Bilanz.
- **Personenkonten:** Jeder Debitor (erste Ziffer 1–6) und Kreditor (7–9) wird einzeln saldiert und nach seinem Saldo ausgewiesen ([§ 246 Abs. 2 Satz 1 HGB](https://www.gesetze-im-internet.de/hgb/__246.html)): Debitoren mit Sollsaldo auf Forderungen (SKR03 1400, SKR04 1200) und mit Habensaldo auf sonstigen Verbindlichkeiten (SKR03 1700, SKR04 3500); Kreditoren mit Habensaldo auf Verbindlichkeiten (SKR03 1600, SKR04 3300) und mit Sollsaldo auf sonstigen Vermögensgegenständen (SKR03 1500, SKR04 1300).
- **Bestände zum Jahresbeginn:** aus den Saldenvortragskonten 9000 bis 9009 des Stapels (Hinweis nur, wenn sie zusammen nicht null ergeben), sonst aus den Stapeln der Vorjahre samt Saldierung der Personenkonten. Fehlt beides, ist die Bilanz unvollständig; GuV und Steuern stimmen trotzdem.
- **Kontenrahmen:** der aus den Firmendaten. Nennt ein Stapel einen anderen, meldet Haben einen Fehler.

Hebesatz und Verlustvorträge trägst du unter **Buchhaltung › Jahresabschluss** für das Jahr ein.

### Eröffnung aus dem DATEV-Stapel (GmbH und UG)

Für das erste Jahr in Haben schlägt Haben die Eröffnungsbuchung aus der Schlussbilanz des letzten archivierten Stapeljahres vor: alle Bestandskonten mit Saldo gegen 9000 am 1. Januar, das Ergebnis als Gewinn- bzw. Verlustvortrag (SKR03 0860/0868, SKR04 2970/2978). Die Eröffnungsbilanz stimmt damit mit der Schlussbilanz des Vorjahres überein ([§ 252 Abs. 1 Nr. 1 HGB](https://www.gesetze-im-internet.de/hgb/__252.html)).

1. **Buchungen › Buchung erfassen** öffnen und **Eröffnungsbuchung** wählen; der Vorschlag steht unter dem Formular.
2. Die Zeilen prüfen und die Bilanzsumme mit der Bilanz der Steuerberatung vergleichen.
3. **Eröffnung buchen** und im Dialog **Buchen**. Die Zeilen lassen sich nicht bearbeiten; korrigiere danach mit einer Umbuchung.

Statt des Knopfs steht der Grund da, wenn

- das Jahr nach dem Stapel noch nicht begonnen hat,
- ein Stapel einen anderen Kontenrahmen hat als die Firmendaten,
- die Schlussbilanz nicht aufgeht (Konto ohne Posten in der Bilanz, Saldenvortragskonten 9000 bis 9009 zusammen nicht null, Aktiva ungleich Passiva),
- es vor dem 1. Januar schon Buchungen in Haben gibt oder schon eine Eröffnung gebucht ist (zuerst stornieren),
- offene Posten oder Anlagen erst nach dem Eröffnungsjahr gegen 9000 übernommen wurden,
- die Kasse in der Schlussbilanz im Minus steht.

Hat sich seit dem Anzeigen etwas geändert, lehnt Haben ab; lade die Seite neu. Bringt der Stapel keine Eröffnungsbuchungen mit und gibt es keinen davor, bucht Haben mit Hinweis (Gründungsjahr); sonst lege zuerst den Stapel des Vorjahres ins Archiv.

| Bereich | Wie Haben die Eröffnung berücksichtigt |
| --- | --- |
| Offene Posten | Schon übernommene Posten rechnet der Vorschlag heraus. Ein später übernommener Posten mit Datum davor bekommt Rechnung bzw. Beleg für den Bankabgleich, aber keine zweite Buchung gegen 9000 |
| Anlagen | Ebenso; die Anlage verweist dann auf die Eröffnung |
| Umsatzsteuer | Die Steuerkonten werden mit ihrem Saldo vorgetragen und zählen nicht in der Voranmeldung, denn sie gehören zu Zeiträumen des Vorjahres ([§ 18 Abs. 1](https://www.gesetze-im-internet.de/ustg_1980/__18.html), [§ 16 Abs. 1 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__16.html)). Die Zahllast für Dezember ordnest du im Bankabgleich als **Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)** zu (SKR03 1780, SKR04 3820) |
| Kasse | Der Kassenbestand wird Anfangsbestand im [Kassenbuch](kasse.md), ohne eigene Zeile |

Stornieren lässt sich die Eröffnung wie jede manuelle Buchung, solange nichts ohne eigene Buchung auf ihr aufbaut (später übernommene Posten, Anlagen, ein Kassenbuch, das sonst negativ würde); sonst korrigierst du mit einer Umbuchung.

## Vor der Kündigung

- [ ] Abruf bzw. Import ist fertig, die Liste der fehlgeschlagenen Belege ist leer
- [ ] Jeder Beleg hat eine Datei oder ist geprüft als ohne Datei bestätigt
- [ ] Für jedes Geschäftsjahr: DATEV-Buchungsstapel, Export für die Betriebsprüfung, ELSTER-Protokolle und Kontoauszüge abgelegt, jeweils mit Jahr
- [ ] Einnahmen, Ausgaben, Umsatz- und Vorsteuer je Jahr mit dem alten Programm verglichen
- [ ] Umsatzsteuer je Monat mit den übermittelten Voranmeldungen verglichen
- [ ] Offene Posten übernommen oder die Gründe geklärt
- [ ] Nächste Rechnungsnummer in Haben gesetzt
- [ ] Jahresexport für jedes übernommene Jahr heruntergeladen und die Prüfsummen geprüft
- [ ] Backup von Datenbank und Belegdateien läuft ([Backup und Updates](installation-backup.md))
- [ ] Zugang in Haben entfernt und beim Anbieter widerrufen

Was je Programm dazukommt, steht auf seiner Seite unter „Vor der Kündigung“.
