---
title: "Belege aus dem Ausland: Reverse Charge, Erwerb, Einfuhr"
description: >-
  Eingangsrechnungen aus dem Ausland in Haben: Reverse Charge nach § 13b (auch für Bauleistungen im Inland), innergemeinschaftlicher Erwerb, Einfuhrumsatzsteuer und Belege in Fremdwährung.
---

# Belege aus dem Ausland

| Auf dem Tisch liegt | In Haben | Abschnitt |
| --- | --- | --- |
| Rechnung ohne Umsatzsteuer für eine Dienstleistung aus dem Ausland (Software, Cloud, Beratung) oder eine Bauleistung im Inland | **Umsatzsteuer**: **§ 13b, EU-Leistung**, **§ 13b, Drittland-Leistung** oder **§ 13b, Bauleistung im Inland** | [Reverse Charge](#reverse-charge-als-leistungsempfänger--13b) |
| Rechnung ohne Umsatzsteuer für Ware, die aus einem anderen EU-Land zu dir kommt | **Umsatzsteuer**: **§ 1a, Erwerb aus der EU** | [Innergemeinschaftlicher Erwerb](#innergemeinschaftlicher-erwerb--1a-ustg) |
| Einfuhrabgabenbescheid des Zolls | Kategorie **Einfuhrumsatzsteuer (Bescheid des Zolls)**; der Zoll desselben Bescheids als eigener Beleg mit **Zölle und Einfuhrabgaben** | [Einfuhrumsatzsteuer](#einfuhrumsatzsteuer) |
| Rechnung in US-Dollar, Pfund oder einer anderen Währung | **Währung** unter **Steuer und Währung** | [Fremdwährung](#fremdwährung) |

Was Haben bei § 13b, beim innergemeinschaftlichen Erwerb und bei Fremdwährung nicht abdeckt, steht unter [Grenzen](#grenzen).

## Reverse Charge als Leistungsempfänger (§ 13b)

Viele Anbieter von Software und Cloud-Diensten aus dem EU-Ausland (Google, Microsoft, AWS, JetBrains, Adobe aus Irland oder den Niederlanden) stellen Unternehmern Rechnungen ohne Umsatzsteuer mit dem Hinweis „Reverse Charge“. Die Steuer schuldest dann du (§ 13b UStG) und ziehst sie im selben Zug als Vorsteuer wieder ab.

Unter **Umsatzsteuer** in den Belegdaten wählst du bei einer Rechnung ohne deutsche Umsatzsteuer, wenn die Steuer bei dir liegt:

| Auswahl | Wann | Kennzahlen |
| --- | --- | --- |
| § 13b, EU-Leistung | sonstige Leistung eines Unternehmers mit Sitz in einem anderen EU-Land | Kz 46 (netto) und 47 (Steuer) |
| § 13b, Drittland-Leistung | Leistung eines Unternehmers ohne Sitz in der EU, z. B. aus den USA, ohne deutsche Umsatzsteuer | Kz 84 (netto) und 85 (Steuer) |
| § 13b, Bauleistung im Inland | Bauleistung eines Unternehmers aus Deutschland an dich, wenn du selbst nachhaltig Bauleistungen erbringst ([§ 13b Abs. 2 Nr. 4, Abs. 5 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html)); die Rechnung weist keine Umsatzsteuer aus und nennt die „Steuerschuldnerschaft des Leistungsempfängers“ | Kz 84 (netto) und 85 (Steuer) |

Nachweis, dass du selbst nachhaltig Bauleistungen erbringst, ist die Bescheinigung USt 1 TG deines Finanzamts; Haben prüft das nicht.

Ohne Wahl bleibt es bei **Vom Lieferanten ausgewiesen**, mit oder ohne deutsche Umsatzsteuer auf der Rechnung, auch bei der Rechnung eines Kleinunternehmers oder bei 0 %. Die Kennzahlen der Voranmeldung stehen eingeklappt unter **Details zur Voranmeldung**.

- **Netto eintragen,** wie auf der Rechnung, und den deutschen Steuersatz wählen (19 % oder 7 %). Die Summen unter den Positionen zeigen die berechnete Steuer („USt 19 %, von dir geschuldet“).
- **Positionen zu 0 %** stellt Haben auf 19 %, auch beim [Erwerb](#innergemeinschaftlicher-erwerb--1a-ustg). Wählst du vor dem Speichern wieder **Vom Lieferanten ausgewiesen**, stehen sie wieder auf 0 %, außer du hast den Satz inzwischen selbst geändert.
- **Leistungszeitraum** unter **Leistung** eintragen; danach richtet sich der Monat der Meldung (siehe [Wann gemeldet wird](#wann-gemeldet-wird)).
- **Bezahlt wird netto;** der Bankabgleich erwartet den Nettobetrag.
- **Hinweis:** Hat der Lieferant eine USt-IdNr. aus einem anderen EU-Land und steht keine Steuer auf dem Beleg, weist Haben darauf hin.
- **Vorschlag der KI:** Erkennt die [KI-Auslesung](belege.md#ki-auslesung) einen Reverse-Charge-Hinweis, schlägt sie § 13b oder den Erwerb vor und setzt 19 % statt der ausgewiesenen 0 %. Passt der Vorschlag nicht, wählst du **Vom Lieferanten ausgewiesen** und stellst den Satz selbst wieder auf 0 %. Gebucht wird erst, wenn du bestätigst.

??? info "Vereinigtes Königreich und Nordirland"

    Das Vereinigte Königreich ist seit 2021 Drittland ([§ 1 Abs. 2a UStG](https://www.gesetze-im-internet.de/ustg_1980/__1.html), UStAE 1.10 Abs. 2 Satz 2); Nordirland zählt nur bei Lieferungen und Erwerben von Waren zum Gemeinschaftsgebiet ([§ 30 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__30.html)). Für eine sonstige Leistung eines Unternehmers von dort passt **§ 13b, Drittland-Leistung**.

### Buchung

Gebucht wird (SKR03, SKR04 in Klammern):

- Aufwand netto an Verbindlichkeiten bzw. Privateinlage,
- Vorsteuer nach § 13b auf 1577 (1407) an Umsatzsteuer nach § 13b auf 1787 (3837).

Ein Beleg mit § 13b kann auch [mehrere Kategorien](belege.md#mehrere-kategorien-auf-einem-beleg) haben, etwa die Sammelrechnung eines Zahlungsdienstleisters. Der Aufwand steht je Zeile auf dem Konto ihrer Kategorie, mit dem Steuerschlüssel RC13bEU, RC13bDrittland bzw. RC13bInland; Steuer und Vorsteuer stehen je Satz einmal. Ohne Vorsteuerabzug fehlt die Vorsteuerzeile; neben jedem Netto steht auf demselben Konto sein Anteil an der Steuer als Aufwand (Steuerschlüssel `keineVSt`). Voranmeldung und EÜR zählen wie ohne Aufteilung.

??? info "Beispiel: Sammelrechnung aus dem EU-Ausland mit vier Kategorien"

    Alles zu 19 % (SKR04 in Klammern):

    | Konto | Soll | Haben |
    | --- | ---: | ---: |
    | 4970 (6855) Kontoführung und Gebühren | 120,00 | |
    | 3100 (5900) Fremdleistungen | 60,00 | |
    | 4900 (6300) Sonstiger Aufwand | 20,00 | |
    | 4600 (6600) Werbung | 50,00 | |
    | 1577 (1407) Vorsteuer nach § 13b | 47,50 | |
    | 1787 (3837) Umsatzsteuer nach § 13b | | 47,50 |
    | 1600 (3300) Verbindlichkeiten | | 250,00 |

    Ohne Vorsteuerabzug stehen im Beispiel 22,80 €, 11,40 €, 3,80 € und 9,50 € Steuer als Aufwand auf den vier Konten.

### Wann gemeldet wird

Gebucht und gemeldet wird im Monat, in dem die Steuer entsteht:

- **EU-Leistung:** im Monat der Leistung.
- **Drittland und Bauleistung:** mit der Rechnung, spätestens im Monat nach der Leistung.
- **EU-Leistung mit Entgelt je Monat** (Abo oder Wartung mit Monatspreis): Ist für eine EU-Leistung über mehrere Monate ein Entgelt je Monat vereinbart, setzt du unter **Steuer und Währung** das Häkchen **Teilleistungen je Monat**; Haben meldet dann je Monat seinen Teil.

Regeln, Parkkonten und Ausnahmen stehen unter [§ 13b als Leistungsempfänger](umsatzsteuer.md#-13b-als-leistungsempfänger).

### Voranmeldung und EÜR

- **Voranmeldung:** Steuer und Vorsteuer heben sich auf.
- **Ohne Vorsteuerabzug** schuldest du die Steuer trotzdem, ziehst aber nichts ab: Sie wird Teil des Aufwands und ist mit der Voranmeldung zu zahlen.
- **EÜR:** Es zählt der gezahlte Nettobetrag; die Steuer an das Finanzamt erscheint dort, wenn sie gezahlt wird.

??? info "Mit Privatanteil"

    Mit Privatanteil ist die Steuer wie beim Erwerb voll geschuldet. Abziehbar ist nur der betriebliche Teil. Beachte bei Gegenständen die [Mindestnutzung](belege.md#mindestnutzung-für-den-vorsteuerabzug). Den privaten Teil der Steuer zahlt der Betrieb mit der Voranmeldung, er ist aber keine Betriebsausgabe: Die EÜR zählt ihn mit der Zahlung des Belegs in Zeile 17 („Vereinnahmte Umsatzsteuer sowie Umsatzsteuer auf unentgeltliche Wertabgaben“).

    Beispiel: 1.000,00 € netto, 190,00 € Steuer, Privatanteil 30 %: 700,00 € Ausgabe, 57,00 € in Zeile 17; mit der Voranmeldung gehen 57,00 € ans Finanzamt (190,00 € Steuer, 133,00 € Vorsteuer).

    Im Journal steht der private Teil des Nettos mit dem Steuerschlüssel des § 13b auf den Entnahmen, die private Steuer ohne Schlüssel; so trägt das Journal die volle Bemessungsgrundlage wie die Voranmeldung (Kz 46/84, beim Erwerb Kz 89/93).

## Innergemeinschaftlicher Erwerb (§ 1a UStG)

Kaufst du als Unternehmer **Ware** bei einem Unternehmer aus einem anderen EU-Land und gelangt sie aus diesem Land nach Deutschland, stellt er dir die Rechnung ohne Umsatzsteuer, mit seiner und deiner USt-IdNr. Die Umsatzsteuer (Erwerbsteuer) schuldest dann du und ziehst sie im selben Zug als Vorsteuer wieder ab.

Beispiel: Hardware von einem Händler aus den Niederlanden für 500 € netto; daraus entstehen 95 € Erwerbsteuer und 95 € Vorsteuer, an den Händler gehen 500 €.

1. Unter **Umsatzsteuer** **§ 1a, Erwerb aus der EU** wählen. Die Steuerbehandlung ist unabhängig von der Kategorie: Ware zum Weiterverkauf („Wareneinkauf (Handelsware)“), Büroausstattung, Hardware und auch ein **Anlagegut** gehen.
2. Das Netto aus der Rechnung eintragen und 19 % oder 7 % wählen. Die Summen unter den Positionen zeigen die berechnete Steuer („USt 19 %, von dir geschuldet“); bei Änderungen am Netto oder am Satz rechnet Haben sie neu.
3. Unter **Steuer und Währung** die **USt-IdNr. des Lieferanten** aus einem anderen EU-Land eintragen, im Aufbau dieses Landes wie bei der [Vorprüfung der ZM](umsatzsteuer.md#vorprüfung-der-zm); ohne sie bucht Haben nicht. Mit einer deutschen USt-IdNr. ist es kein innergemeinschaftlicher Erwerb.
4. Das Lieferdatum unter **Leistung von** oder **Leistung bis** eintragen; danach richtet sich, in welchem Monat die Erwerbsteuer spätestens zählt (siehe [Buchung und Voranmeldung](#buchung-und-voranmeldung)).

Bezahlt wird der Nettobetrag. Bei einem Anlagegut kommt der Nettobetrag wie sonst ins [Anlagenverzeichnis](anlagen.md), Erwerbsteuer und Vorsteuer stehen daneben; dafür ist vollständiger Vorsteuerabzug nötig (siehe [Grenzen](#grenzen)).

### Buchung und Voranmeldung

Gebucht wird (SKR03, SKR04 in Klammern), Konten aus dem DATEV-Kontenrahmen 2026:

- Aufwand bzw. Anlagekonto netto an Verbindlichkeiten bzw. Privateinlage,
- Vorsteuer aus innergemeinschaftlichem Erwerb 19 % auf 1574 (1404), 7 % auf 1572 (1402), an Umsatzsteuer aus innergemeinschaftlichem Erwerb 19 % auf 1774 (3804), 7 % auf 1772 (3802).

Der Aufwand steht auf dem Konto der Kategorie, nicht auf den DATEV-Automatikkonten 3425/3420 (5425/5420); die Steuer steht als eigene Zeile im Journal, deshalb rechnet DATEV sie beim [Export](auswertungen.md) nicht ein zweites Mal heraus.

- **[Voranmeldung](umsatzsteuer.md#innergemeinschaftlicher-erwerb):** das Netto in **Kz 89** (19 %) bzw. **Kz 93** (7 %), die Vorsteuer in **Kz 61**; beides hebt sich auf.
- **Monat:** Die Erwerbsteuer zählt im Monat des **Belegdatums**, auch bei Ist-Versteuerung, spätestens im Monat nach der Lieferung (§ 13 Abs. 1 Nr. 6 UStG). Beispiel: Lieferung am 20.10., Rechnung vom 10.01.: Voranmeldung November.
- **Privatanteil:** Die Erwerbsteuer ist voll geschuldet, als Vorsteuer abziehbar nur der betriebliche Teil (§ 15 Abs. 1 Satz 1 Nr. 3 UStG). Unterhalb der [Mindestnutzung](belege.md#mindestnutzung-für-den-vorsteuerabzug) hält Haben beim Buchen an.
- **EÜR:** Es zählt der gezahlte Nettobetrag; Erwerbsteuer und Vorsteuer heben sich auf.

### Kein Erwerb

- **Dienstleistungen** aus dem EU-Ausland (Software-Abos, Cloud, Beratung): § 13b, siehe oben.
- **Händler aus dem EU-Ausland mit deutscher Umsatzsteuer** auf der Rechnung, etwa im Versandhandel oder über einen Marktplatz: ein gewöhnlicher Beleg mit Vorsteuer. Der Sitz des Händlers oder der Marktplatz allein machen keinen Erwerb.
- **Privatkauf:** Ware, die du von Anfang an nur privat kaufst, ist kein innergemeinschaftlicher Erwerb ([§ 1a Abs. 1 Nr. 2 Buchst. a UStG](https://www.gesetze-im-internet.de/ustg_1980/__1a.html)), außer einem neuen Fahrzeug ([§ 1b UStG](https://www.gesetze-im-internet.de/ustg_1980/__1b.html)); dann wählst du nicht **§ 1a, Erwerb aus der EU**.

## USt-IdNr. des Lieferanten bestätigen

Der innergemeinschaftliche Erwerb und § 13b für eine EU-Leistung setzen voraus, dass ein Unternehmer an dich leistet ([§ 1a Abs. 1 Nr. 3 UStG](https://www.gesetze-im-internet.de/ustg_1980/__1a.html), [§ 13b Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html)). Öffnest du bei einem solchen Beleg **Buchen**, prüft Haben in der Rückfrage die USt-IdNr. des Lieferanten wie [am Kontakt](kontakte.md#ust-idnr-beim-bzst-bestätigen): die vom Beleg, sonst die des gewählten Kontakts. Ist die letzte Antwort des BZSt älter als 30 Tage oder nicht gültig, fragt Haben einfach nach und speichert die Antwort am Lieferanten-Kontakt.

- **Nicht gültig oder nicht erreichbar:** Ein Hinweis steht in der Rückfrage; buchen kannst du trotzdem. Bei § 13b sagt er auch, wenn sich die Nummer gar nicht bestätigen lässt, etwa bei falschem Aufbau oder einer deutschen Nummer; beim Erwerb sperrt das schon „Vor dem Buchen“.
- **Lieferant nur als Name:** Es gibt keinen Kontakt für den Nachweis; Haben fragt nicht und sagt das. Wähl oder leg dafür unter **Lieferant** einen Kontakt an.
- **Keine Abfrage** bei § 13b aus dem Drittland oder als Bauleistung im Inland und bei normalen Belegen, ebenso wenn der Betreiber die Abfrage abgeschaltet hat ([Konfiguration](installation-konfiguration.md#umgebungsvariablen)).
- **Vereinigtes Königreich:** Bei § 13b EU mit einer britischen (`GB`) oder nordirischen (`XI`) Nummer, oder an einem Kontakt mit Land `GB` ohne EU-Nummer, fragt Haben nicht und weist auf **§ 13b, Drittland-Leistung** hin, auch bei abgeschalteter Abfrage. Eine EU-Nummer an einem britischen Kontakt, etwa einer Betriebsstätte in der EU ([§ 13b Abs. 7 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html)), prüft Haben wie jede andere.

## Einfuhrumsatzsteuer

Bei der Einfuhr von Waren aus dem Drittland erhebt der Zoll die Einfuhrumsatzsteuer. Sie ist als Vorsteuer abziehbar (§ 15 Abs. 1 Satz 1 Nr. 2 UStG) und steht in der Voranmeldung in Kz 62.

1. Den Bescheid des Zolls (Einfuhrabgabenbescheid) als Beleg hochladen und die Kategorie **Einfuhrumsatzsteuer (Bescheid des Zolls)** wählen.
2. Nur die Steuer eintragen, als **ein Betrag zu 0 %**. Den Zoll und andere Abgaben desselben Bescheids buchst du als eigenen Beleg mit der Kategorie **Zölle und Einfuhrabgaben** ([Kategorien](belege.md#kategorien)), nicht in diesem Beleg.
3. Die Rechnung des Lieferanten über die Ware getrennt buchen, ohne Vorsteuer, mit der Kategorie der Ware.

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 1588 Entstandene Einfuhrumsatzsteuer | 1433 | 380,00 | |
| 1600 Verbindlichkeiten | 3300 Verbindlichkeiten | | 380,00 |

- **Voranmeldung:** Kz 62 im Monat des Belegdatums, bei Ist- und Soll-Versteuerung; sie mindert die Zahllast (Kz 83) wie Vorsteuer.
- **EÜR:** gezahlte Vorsteuer, wenn der Bescheid bezahlt ist (im Bankabgleich wie jeder Beleg); keine Betriebsausgabe.
- **Nicht unterstützt:** Teilabzug, Kleinunternehmer und Belege ohne Vorsteuerabzug (dann gehört die Einfuhrumsatzsteuer zu den Kosten der Ware; buche sie mit deren Kategorie), Privatanteil, § 13b und Aufteilung mit anderen Kategorien. Die Umsatzsteuer-Jahreserklärung übermittelt Haben für ein Jahr mit Einfuhrumsatzsteuer nicht; die Seite nennt die Werte für das ELSTER-Portal.

## Fremdwährung

Rechnungen in US-Dollar, Pfund oder einer anderen Währung (Software-Abos, Hosting, Werbung) buchst du so:

1. Unter **Steuer und Währung** bei **Währung** den Code eintragen, z. B. `USD`. Bei E-Rechnungen und der KI-Auslesung steht er schon da.
2. Die Beträge so eintragen, wie sie auf dem Beleg stehen, also in der Fremdwährung.
3. **Kurs: 1 EUR = …** leer lassen. Für die Umsatzsteuer gilt der Umsatzsteuer-Umrechnungskurs, den das Bundesministerium der Finanzen (BMF) für jeden Monat veröffentlicht (§ 16 Abs. 6 UStG). Haben nimmt den Kurs für den Monat, in dem die Leistung ausgeführt wurde (das Datum bei **Leistung bis**, sonst bei **Leistung von**), aus den [abgerufenen Kursen](einrichtung.md#fremdwährung) und zeigt ihn mit Herkunft an, z. B. „1 EUR = 1,0812 USD (USt-Umrechnungskurs 09/2026)“.

Ohne Leistungszeitraum und bei einer Leistung nach dem Belegdatum gilt der Monat des Belegdatums. Beim innergemeinschaftlichen Erwerb gilt der Monat, in dem die Erwerbsteuer entsteht: der des Belegdatums, bei einer späten Rechnung der Monat nach der Lieferung (Art. 91 Abs. 2 MwStSystRL).

Beispiel: 100,00 USD netto zu 19 % bei 1 EUR = 1,0812 USD ergibt 92,49 € netto und 17,57 € Vorsteuer (19,00 USD / 1,0812).

> [!NOTE]
> Das BMF veröffentlicht die Kurse eines Monats [regelmäßig am ersten Werktag des Folgemonats](https://www.bundesfinanzministerium.de/Datenportal/Daten/offene-daten/steuern-zoelle/umsatzsteuer-umrechnungskurse/umsatzsteuer-umrechnungskurse.html). Ein vorläufig von Hand eingetragener Tabellenkurs rechnet wartende Belege um, bucht sie aber nicht. Erst ein abgerufener oder hochgeladener BMF-Kurs löst die automatische Buchung aus. Einen gebuchten Beleg ändert ein später abgerufener oder geänderter Kurs nicht.

- **Kurs fehlt noch:** Buchst du den Beleg, prüft Haben alles andere und setzt ihn auf **Wartend** (blauer Punkt, darunter „Kurs 11/26“). Das gilt für jeden Monat, dessen Kurs fehlt, auch für einen länger zurückliegenden; Haben setzt nie einen Ersatzkurs. Mit dem Kurs bucht Haben den Beleg so, wie du ihn freigegeben hast, mit dem Datum, das er auch sonst bekäme, und mit dir als Akteur. Fehlt bei eingeschalteten [Sphären](buchhaltung.md#sphären) eine KOST1 mit Sphäre, wartet er nicht, sondern nennt gleich die Position.
- **Bis dahin ist er nicht festgeschrieben:** Jede Änderung am Beleg nimmt die Freigabe zurück, auch ein neues Auslesen mit der KI, und er ist wieder „Zu prüfen“. Lehnt das Buchen mit dem Kurs ab, etwa weil sich die Firmendaten geändert haben oder die Kasse leer wäre, bleibt er umgerechnet, aber ungebucht „Zu prüfen“. Der Beleg zeigt den Grund und die verfallene Freigabe, bis er erneut gebucht oder freigegeben wird.
- **Kurs überfällig:** Fehlt der Kurs mehr als sieben Tage nach Monatsende, warnt der Beleg mit Währung und Monat. **Einstellungen › Fremdwährung** zeigt dazu die Zahl der Belege. Die sieben Tage sind eine Warnschwelle von Haben, keine gesetzliche Frist; gebucht wird deshalb nicht anders. Rufe die Kurse ab oder lade die CSV-Datei des BMF hoch.
- **Voranmeldung:** Ein wartender Beleg fehlt in den Zahlen, bis er gebucht ist. Entwurf und Prüfung bleiben möglich. Für **Senden** bereitet Haben Zahlen und Wartendprüfung aus demselben Datenstand vor. Wartet darin ein Beleg, den Haben in diesem Zeitraum buchen würde, lehnt Haben das Senden ab. Brauchst du die Voranmeldung, bevor das BMF den Kurs bekanntgibt, trag am Beleg den Kurs ein und buche ihn selbst; das nimmt die Freigabe zurück. Spätere Freigaben oder Buchungen ändern die vorbereitete oder gesendete Anmeldung nicht; gegebenenfalls gibst du eine berichtigte Anmeldung ab.
- **Gestatteter Tageskurs** ([§ 16 Abs. 6 Satz 3 UStG](https://www.gesetze-im-internet.de/ustg_1980/__16.html)): Der Monatskurs des BMF gilt für dich nicht, also wartet kein Beleg. Trag den Kurs des Tages selbst ein. Ein wartender Beleg geht zurück auf „Zu prüfen“, sobald Haben den BMF-Kurs übernimmt oder du den Beleg änderst.

??? info "Beispiel: Kurs und Voranmeldung bei § 13b aus dem Drittland"

    Beispiel: Beratung aus dem Drittland vom 07. bis 19.10., Rechnung vom 05.11.: Kurs für 10/2026; die Steuer nach § 13b steht trotzdem in der Voranmeldung für November, weil sie mit der Rechnung entsteht ([§ 13b Abs. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html)).

### Eigener Kurs

Einen eigenen Kurs trägst du ein,

- wenn das Finanzamt dir den Tageskurs gestattet hat: Einstellung **Tageskurs** unter **Einstellungen › Fremdwährung**, dann mit **Kursdatum**; ohne Kursdatum nimmt Haben dasselbe Datum wie für den USt-Kurs;
- oder wenn du einen Kurs aus der Bankabrechnung nehmen willst.

Ein eigener Kurs bleibt; ein übernommener USt-Kurs wechselt mit, wenn sich der Monat des Kurses ändert (Belegdatum, Leistungszeitraum oder innergemeinschaftlicher Erwerb). Jede Änderung steht im Audit-Log des Belegs.

### Umrechnung

- **Je Zeile:** Haben rechnet jede Zeile durch den Kurs in Euro um und rundet kaufmännisch auf den Cent. Unter **Gesamt** steht der Betrag in Euro, die Euro-Beträge je Steuersatz zeigt die Vorschau unter **Steuer und Währung**.
- **Gebucht wird in Euro:** Gebucht, in die Voranmeldung übernommen und im Bankabgleich zugeordnet wird nur der Euro-Betrag. Währung, Kurs und Originalbeträge bleiben am Beleg gespeichert und stehen im Jahresexport in `belege.csv`.
- **§ 13b:** Auf der Rechnung steht keine Steuer. Haben rechnet dann das Netto in Euro um und berechnet die Steuer aus diesem Euro-Betrag.
- **Andere Belastung der Bank:** Belastet die Bank einen anderen Euro-Betrag als den umgerechneten, gleichst du die Differenz im Bankabgleich als [Kursdifferenz](bank.md#kursdifferenz-bei-fremdwährung) aus.

## Grenzen

- **Kurs bei Fremdwährung:** Wird vor der Leistung gezahlt, nennt § 16 Abs. 6 UStG den Monat der Zahlung; Haben kennt die Zahlung nicht und nimmt den Monat der Leistung, liegt sie nach dem Belegdatum, den Belegmonat. Beim Erwerb nimmt Haben den Monat, in dem die Erwerbsteuer entsteht.
- **Bar oder privat bezahlt** mit [DATEV-Personenkonten](exporte.md#personenkonten) und ohne Lieferanten aus den Kontakten: § 13b und Erwerb zählen nach Belegdatum, auch wenn die Steuer früher entstanden ist ([Zahlung zum Beleg](buchhaltung-buchungssaetze.md#zahlung-zum-beleg)).
- **Teilleistungen je Monat** nur für EU-Leistungen in Euro, nicht an einer Gutschrift, für ganze Monate ab **Leistung von**, gleichmäßig verteilt, höchstens 60. Andere Teilleistungen erfasst du je Teilleistung als eigenen Beleg. In einer Bilanz (GmbH, UG) stehen Aufwand und Verbindlichkeit spätestens zum Ende des Monats, in dem die erste Teilleistung endet.
- **Zahlung vor der Leistung** bei § 13b aus dem Drittland, bei einer Bauleistung oder bei einer EU-Leistung im oder vor dem Belegmonat ohne **Teilleistungen je Monat**: Die Steuer entsteht insoweit schon mit Ablauf des Monats der Zahlung (§ 13b Abs. 4 Satz 2 UStG); Haben bucht zu dem Tag, an dem sie ohne die Zahlung entstünde.
- **Gutschrift nach § 13b vor der Ausführung:** Haben mindert Kz 46/47 schon im Monat der Gutschrift, obwohl die Steuer erst mit der Leistung aus dem geminderten Entgelt entsteht (§ 13b Abs. 1, § 17 Abs. 1 UStG), und meldet die Steuer der Rechnung mit ihrer Umbuchung voll. Bei vollem Vorsteuerabzug ändert das die Zahllast nicht (Kz 47 = Kz 67).
    - [Verrechnest](belege-bezahlen.md#verrechnen-ohne-zahlung) du die Gutschrift im Monat ihres Datums mit der Rechnung, heben sich beide in diesem Monat auf, und mit der Ausführung kommt nur der Rest.
- **Dauerleistung über mehr als ein Jahr** ohne Teilentgelte: Die Steuer spätestens mit Ablauf jedes Kalenderjahres (§ 13b Abs. 3 UStG) rechnet Haben nicht; bei einer EU-Leistung meldet es sie mit Ablauf des Monats, in dem der Leistungszeitraum endet, bei Zahlung über die Bank vorher mit der Zahlung.
- **§ 13b** nur für sonstige Leistungen ausländischer Unternehmer (Kz 46/47 und 84/85) und für Bauleistungen von Unternehmern im Inland (Kz 84/85), nicht für Gebäudereinigung, Gold, Metalle oder Mobilfunkgeräte, nicht bei Anlagegütern und nicht für „Wareneinkauf (Handelsware)“. Waren aus dem EU-Ausland sind ein [innergemeinschaftlicher Erwerb](#innergemeinschaftlicher-erwerb--1a-ustg).
- **Innergemeinschaftlicher Erwerb** nur steuerpflichtig zu 19 % oder 7 % (Kz 89/93 und 61). Nicht unterstützt:
    - steuerfreie Erwerbe (§ 4b UStG, Kz 91) und Erwerbe zu anderen Sätzen (Kz 95/98),
    - neue Fahrzeuge ohne USt-IdNr. des Lieferanten,
    - Erwerbe als Kleinunternehmer oder mit nur steuerfreien Umsätzen (Erwerbsschwelle, § 1a Abs. 3 UStG),
    - Erwerbe einer Anlage ohne vollständigen Vorsteuerabzug,
    - Dreiecksgeschäfte als letzter Abnehmer (§ 25b UStG),
    - Aufteilung auf mehrere Kategorien und erhaltenes Skonto.
