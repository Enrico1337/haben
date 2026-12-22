---
title: "Umsatzsteuer-Voranmeldung per ELSTER übermitteln"
description: >-
  Die Umsatzsteuer-Voranmeldung für Monat oder Quartal aus den Buchungen berechnen, jede Kennzahl
  nachvollziehen und an ELSTER abgeben; dazu Dauerfristverlängerung und Zusammenfassende Meldung.
---

# Umsatzsteuer-Voranmeldung

Haben berechnet die Umsatzsteuer-Voranmeldung für den Monat oder das Quartal aus deinen Buchungen. Du siehst, welche Zahlungen, Rechnungen und Belege hinter jeder Kennzahl stehen, kannst die Werte mit Begründung überschreiben und gibst sie direkt über ERiC oder in Mein ELSTER ab.

<img src="screenshot-umsatzsteuer.png" alt="Voranmeldung für einen Monat mit den Kennzahlen 81, 86, 66 und 83 links und dem Bereich An ELSTER übermitteln mit Zertifikat, PIN und Testoption rechts" width="900">

## Voraussetzungen

- **Firmendaten** mit Name, Anschrift, Bundesland und einer Steuernummer, die zum Bundesland passt, dazu die **Versteuerungsart** (Ist oder Soll), siehe [Einrichtung](einrichtung.md). Fehlt etwas, sind Prüfen und Senden gesperrt.
- Zum Senden aus Haben ERiC, eine eigene Hersteller-ID und ein ELSTER-Zertifikat ([ELSTER einrichten](einrichtung-elster.md)). Ohne sie gibst du in Mein ELSTER ab ([Abgabe an ELSTER](elster-abgabe.md)).

Ob du monatlich, vierteljährlich oder gar keine Voranmeldung abgibst, stellst du unter [Voranmeldungszeitraum](#voranmeldungszeitraum) ein; ohne Einstellung gilt monatlich.

Bist du als Kleinunternehmer eingetragen, zeigt die Seite oben einen Hinweis: Als Kleinunternehmer gibst du in der Regel keine Voranmeldung ab. Nötig ist sie nur, wenn du selbst Steuer schuldest, etwa für Leistungen ausländischer Unternehmer an dich (Reverse Charge) oder bei Ist-Versteuerung für eine Leistung aus der Zeit vor dem Wechsel, die dir jetzt bezahlt wird. Auch die Korrektur einer Rechnung mit Umsatzsteuer nach dem Wechsel mindert weiter die Umsatzsteuer; wie die Berichtigung zum Finanzamt kommt, klärst du mit der Steuerberatung ([Umsatzsteuer der Rechnung](rechnungen-umsatzsteuer.md#sonderfälle-was-du-prüfst-und-wo-es-gemeldet-wird)).

## So gehst du vor

1. **Umsatzsteuer** öffnen. Haben öffnet den ältesten abgelaufenen Zeitraum, der noch nicht abgegeben ist; andere wählst du über **Zeitraum**. Den laufenden Zeitraum gibst du erst nach seinem Ablauf ab (§ 18 Abs. 1 UStG). Hast du frühere Zeiträume außerhalb von Haben abgegeben, [vermerke die Abgabe](#abgabe-außerhalb-von-haben-vermerken).
2. Die Hinweise oben abarbeiten (siehe [Vorprüfung](#vorprüfung)).
3. Kennzahlen prüfen (Kz ist die Nummer des Felds im ELSTER-Formular), bei Bedarf die [Quellen](#quellen-aufklappen) aufklappen.
4. Abgeben: **Nur prüfen**, **Prüfen und testweise senden**, dann **Prüfen und senden**, oder ohne Hersteller-ID über Mein ELSTER, siehe [Übermitteln an ELSTER](#übermitteln-an-elster).
5. Die Zahllast zahlen; die Zahlung ordnest du im Bankabgleich der Voranmeldung zu ([Zahlung an das Finanzamt](#zahlung-an-das-finanzamt)).

Mit **Entwurf speichern** sicherst du den Stand ohne Prüfung. Unter den Kennzahlen sagt ein Satz, was Kz 83 für dich heißt, etwa „Du zahlst 1.234,00 € bis 10.12.2026.“

## Voranmeldungszeitraum

Der Voranmeldungszeitraum ist nach § 18 Abs. 2 UStG das Kalendervierteljahr. Monatlich gibst du ab, wenn die Steuer des Vorjahres mehr als 9.000 € betrug. Bei höchstens 2.000 € kann dich das Finanzamt von den Voranmeldungen befreien; dann gibst du nur die Jahreserklärung ab. Festgelegt wird der Zeitraum vom Finanzamt; Haben übernimmt, was du einträgst, und schlägt nur vor.

Auf der Seite **Umsatzsteuer** klappst du dafür unten **Fristen und Zeitraum ändern** auf. Im Bereich **Voranmeldungszeitraum &lt;Jahr&gt;**:

| Feld | Bedeutung |
| --- | --- |
| Zeitraum | monatlich, vierteljährlich oder keine Voranmeldung (befreit) |
| Gilt ab | Januar für das ganze Jahr; April, Juli oder Oktober für einen Wechsel im Jahr |

Der Vorschlag kommt aus der Steuer des Vorjahres laut Buchungen (Summe der Zahllast Kz 83):

| Steuer des Vorjahres | Vorschlag | Vorschrift |
| --- | --- | --- |
| mehr als 9.000 € | monatlich | § 18 Abs. 2 Satz 2 UStG |
| mehr als 2.000 € bis 9.000 € | vierteljährlich | § 18 Abs. 2 Satz 1 UStG |
| höchstens 2.000 € | Befreiung möglich, sonst vierteljährlich | § 18 Abs. 2 Satz 3 UStG |
| Überschuss über 9.000 € | vierteljährlich, monatlich wählbar | § 18 Abs. 2a UStG |

Die Grenzen gelten ab 2025 (Viertes Bürokratieentlastungsgesetz); für Jahre bis 2024 rechnet der Vorschlag mit 7.500 € und 1.000 €.

Neugründungen: Ab 2027 ist im Jahr der Gründung und im Folgejahr der Monat der Voranmeldungszeitraum (§ 18 Abs. 2 Satz 4 UStG), Haben schlägt dann monatlich vor. Für 2021 bis 2026 ist das ausgesetzt (§ 18 Abs. 2 Satz 6 UStG); dann rechnet Haben eine Tätigkeit im Vorjahr auf ein Jahr hoch, im Gründungsjahr gibt es keinen Vorschlag.

Ein Jahr ohne eigene Einstellung übernimmt die des Vorjahres. Die Einstellung bestimmt, ob die Auswahl **Zeitraum** Monate oder Quartale zeigt, wann die Voranmeldung [fällig](fristen.md#welche-fristen) ist (der 10. nach Ablauf des Zeitraums, § 18 Abs. 1 UStG) und welche Monate die Umsatzsteuererklärung als fehlend meldet. **Befreit** heißt: keine Voranmeldung und keine Frist dafür.

### Wechsel des Zeitraums

Normalerweise wechselt der Zeitraum zum Jahreswechsel. Mitten im Jahr wechselst du nur, wenn das Finanzamt es festlegt, und nur zu Beginn eines Quartals; ein Quartal lässt sich nicht teilen.

Passt eine gesendete Voranmeldung nicht zum neuen Zeitraum, lehnt Haben die Einstellung ab und nennt die Zeiträume; wähle den Wechsel dann ab einem späteren Quartal. Eine berichtigte Anmeldung zu einer gesendeten geht immer. Entwürfe, die nicht mehr zum Zeitraum passen, bleiben stehen, lassen sich aber nicht mehr senden. Jede Änderung steht im Änderungsprotokoll.

Die [Umsatzsteuererklärung](jahreserklaerung.md#umsatzsteuererklärung) nimmt den ersten Eintrag eines Jahres als Beginn der Tätigkeit, wenn kein früheres Jahr einen hat; sonst als Wechsel.

## Dauerfristverlängerung

Mit der Dauerfristverlängerung gibst du jede Voranmeldung einen Monat später ab und zahlst auch einen Monat später (§ 46 UStDV): die für Oktober am 10. Dezember statt am 10. November, die für das 3. Quartal am 10. November statt am 10. Oktober. Das Finanzamt muss sie auf Antrag gewähren, außer der Steueranspruch erscheint gefährdet.

| Abgabe | Antrag | Sondervorauszahlung |
| --- | --- | --- |
| monatlich, auch nur in einem Teil des Jahres | Antrag einmal; die Sondervorauszahlung meldest du jedes Jahr zum gesetzlichen Termin der ersten monatlichen Voranmeldung an, ganz monatlich am 10. Februar (§ 48 Abs. 1 und 2 UStDV) | ein Elftel der Vorauszahlungen des Vorjahres (§ 47 UStDV), abgezogen in der letzten Voranmeldung des Jahres (Kz 39) |
| nur vierteljährlich | einmal, gilt bis zur Rücknahme oder zum Widerruf | keine |
| befreit | nicht nötig | keine |

- **Erst monatlich, dann vierteljährlich:** wie ganz monatlich, denn wer monatlich abgibt, bekommt die Verlängerung nur mit Sondervorauszahlung ([§ 47 Abs. 1 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__47.html)).
- **Erst vierteljährlich, dann monatlich,** etwa ab April: Haben setzt die Sondervorauszahlung zum Termin der ersten monatlichen Voranmeldung an, hier am 10. Mai, denn erst für sie gilt die Verlängerung mit Sondervorauszahlung ([§ 48 Abs. 1 Satz 1 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__48.html)). Ausdrücklich regeln das weder UStDV noch Umsatzsteuer-Anwendungserlass; klär den Termin im Zweifel mit dem Finanzamt, auch hier gibt es Verspätungs- und Säumniszuschläge (Abschnitt 18.4 Abs. 3 UStAE).
- **Gründungsjahr:** Die Sondervorauszahlung meldest du mit dem Antrag an, zum Termin der ersten monatlichen Voranmeldung ab dem **Gründungsdatum** aus den Firmendaten, bei Beginn im Juni am 10. Juli ([§ 48 Abs. 1 Satz 1, 4 und 5 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__48.html)). Auch ob das Jahr als monatlich zählt, entscheiden die Zeiträume ab der Gründung. Ohne Gründungsdatum nimmt Haben das ganze Jahr.

Auf der Seite **Umsatzsteuer** steht dafür in **Fristen und Zeitraum ändern** der Bereich **Dauerfristverlängerung &lt;Jahr&gt;**.

Eine Verlängerung, deren Sondervorauszahlung schon übermittelt oder gezahlt ist, beendest du erst zum Folgejahr: Die Sondervorauszahlung wird in der letzten Voranmeldung angerechnet, für die die Verlängerung gilt (§ 48 Abs. 4 UStDV). Endet sie doch im Lauf des Jahres, klärst du die Anrechnung mit dem Finanzamt.

### Sondervorauszahlung berechnen

Haben schlägt die Sondervorauszahlung aus den gesendeten Voranmeldungen des Vorjahres vor:

- Summe der Vorauszahlungen (Kz 83) **zuzüglich** der im Vorjahr abgezogenen Sondervorauszahlung (Kz 39), denn um sie war die Vorauszahlung für den letzten Zeitraum gemindert,
- davon ein Elftel, abgeschnitten auf volle Euro,
- warst du nur einen Teil des Vorjahres tätig, hochgerechnet auf ein Jahr; angefangene Monate zählen voll (§ 47 Abs. 2 UStDV),
- ein Überschuss ergibt 0 €.

Beispiel: 39.000 € Vorauszahlungen und 5.000 € im Dezember abgezogen ergeben 44.000 €, davon ein Elftel 4.000 €.

Unter dem Feld steht, aus wie vielen gesendeten Voranmeldungen die Summe stammt. Fehlen welche, etwa weil du sie außerhalb von Haben abgegeben hast, trägst du den Betrag selbst ein. Im ersten Jahr der Tätigkeit zählen die zu erwartenden Vorauszahlungen dieses Jahres (§ 47 Abs. 3 UStDV); die kennt Haben nicht, dann gibt es keinen Vorschlag.

### Antrag senden

Den Antrag sendest du wie die Voranmeldung ([Abgabe an ELSTER](elster-abgabe.md#direkt-aus-haben)): bei monatlicher Abgabe als Anmeldung der Sondervorauszahlung (Kz 38), bei nur vierteljährlicher ohne Betrag. Nach der echten Übermittlung trägt Haben die Verlängerung für das Jahr ein. Eine geänderte Sondervorauszahlung sendest du mit dem Haken **Berichtigte Anmeldung (Kz 10)**.

Hast du die Verlängerung außerhalb von Haben beantragt, setzt du unter **Außerhalb von Haben** den Haken **Dauerfristverlängerung besteht für &lt;Jahr&gt;** und, bei monatlicher Abgabe, die angemeldete Sondervorauszahlung. Nimmst du den Antrag zurück oder widerruft ihn das Finanzamt, entfernst du den Haken ab dem Jahr, ab dem sie nicht mehr gilt. Ein Jahr ohne eigenen Eintrag übernimmt den Stand des Vorjahres.

Die Verlängerung kann verschieben, in welches EÜR-Jahr die Vorauszahlung für Dezember gehört ([Zehn-Tage-Regel](auswertungen.md#umsatzsteuer-vorauszahlung-um-den-jahreswechsel), [§ 18 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__18.html), [§ 46 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__46.html)). Betrifft die Änderung eine schon übermittelte EÜR oder Einkommensteuererklärung, nennt Haben sie; ob eine Berichtigung nötig ist, klärst du mit der Steuerberatung.

### Was sich ändert

- **Fälligkeit und Fristen:** einen Monat später. Bei monatlicher Abgabe steht ab dem zweiten Jahr mit Buchungen die **Sondervorauszahlung** unter [Fristen](fristen.md#welche-fristen), bis sie für das Jahr eingetragen ist.
- **Kz 39:** In der letzten Voranmeldung des Jahres zieht Haben die angemeldete Sondervorauszahlung ab; Kz 83 sinkt um den Betrag und kann negativ werden. Trägst du sie erst nach dem Senden ein, legst du eine berichtigte Anmeldung an.
- **Umsatzsteuererklärung:** Das Vorauszahlungssoll enthält die Sondervorauszahlung.

### Buchen

Die Zahlung der Sondervorauszahlung ordnest du im [Bankabgleich](bank.md) als **Sondervorauszahlung bei Dauerfristverlängerung (Zahlung oder Erstattung)** zu, eine Erstattung nur, wenn das Finanzamt die Sondervorauszahlung selbst erstattet, etwa nach einer berichtigten Anmeldung. Einen Überschuss aus der Anrechnung in Kz 39 ordnest du der letzten Voranmeldung des Jahres als [offenen Posten](bank.md#voranmeldung-zahllast-und-erstattung) zu. Die Sondervorauszahlung bucht Haben auf das Konto „Umsatzsteuer-Vorauszahlungen 1/11“:

| Kontenrahmen | Buchung |
| --- | --- |
| SKR03 | 1781 an 1200 (Bank) |
| SKR04 | 3830 an 1800 (Bank) |

In der EÜR zählt sie wie jede Umsatzsteuer-Vorauszahlung als gezahlte Umsatzsteuer, im Jahr der Zahlung.

## Zusammenfassende Meldung

Leistungen an Unternehmer im EU-Ausland mit Reverse Charge (Kz 21) und innergemeinschaftliche Lieferungen (Kz 41) meldest du zusätzlich dem Bundeszentralamt für Steuern (BZSt), je USt-IdNr. des Kunden und Umsatzart die Summe eines Kalendervierteljahres, bis zum 25. Tag nach Quartalsende (§ 18a Abs. 1, 2 und 7 UStG). Eine Dauerfristverlängerung gilt dafür nicht. Kleinunternehmer melden nichts (§ 18a Abs. 4 UStG). Kunden in Monaco zählen dabei wie Kunden in Frankreich ([Sondergebiete](umsatzsteuer-sondergebiete.md#monaco)).

Die Seite **Umsatzsteuer › Zusammenfassende Meldung** erreichst du über den Hinweis auf der Voranmeldung, sobald es im Zeitraum Kz 21 oder 41 gibt, und über die Frist unter [Fristen](fristen.md). Quartale ohne solche Umsätze tauchen nirgends auf; eine Nullmeldung gibt es nicht.

### Woher die Zeilen kommen

| Umsatz | Quartal |
| --- | --- |
| Rechnung mit **EU: Dienstleistung, Kunde schuldet die Steuer (Reverse Charge)**, Umsatzart S (sonstige Leistung) | Quartal des Leistungstags wie bei Kz 21 ([§ 18a Abs. 8 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__18a.html)) |
| Rechnung mit **EU: Ware, steuerfrei (innergemeinschaftliche Lieferung)**, Umsatzart L (Lieferung) | Quartal des [Meldezeitpunkts für Kz 41](#umsätze-ohne-steuer-kz-21-41-43-45-und-48) ([§ 18a Abs. 8 Satz 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__18a.html)) |
| Storno und Rechnungskorrektur (Gutschrift) dazu | ihr eigenes Datum: Sie mindern das Quartal, in dem sie ausgestellt sind (§ 18a Abs. 7 Satz 2 mit § 17 UStG); überwiegen sie, steht die Zeile negativ. Bei einer vorab ausgestellten EU-Warenrechnung mindert eine Korrektur vor der Lieferung den Umsatz im Lieferquartal. Bei vollständigem Storno gleichen sich beide Beträge dort aus. Eine weitere Ausnahme ist das [Papierstorno einer neuen Bilanz-Schlussrechnung](rechnungen.md#abschlags--und-schlussrechnung) |
| Skonto und Forderungsausfall dazu | Quartal der Ausbuchung. Bei einer vorab ausgestellten EU-Warenrechnung wirkt eine Minderung frühestens im Lieferquartal. Für Skonto vor der Schlussleistung gelten die [Regeln für Anzahlungen auf EU-Lieferungen und für Bilanz-Anzahlungsketten](#umsätze-ohne-steuer-kz-21-41-43-45-und-48) |

Bei EU-Warenrechnungen, die vor dem Update ohne Meldetag festgeschrieben wurden, mindern Storno und Rechnungskorrektur weiterhin das Quartal ihrer Ausstellung, Skonto und Forderungsausfall das Quartal der Ausbuchung.

Haben fasst alles je USt-IdNr. des Kunden und Umsatzart zusammen und meldet volle Euro. Unter **Rechnungen dazu** steht jede Rechnung mit ihrem Betrag. Aus Lexoffice übernommene Rechnungen zählen nicht mit, ihre Meldung lief dort.

### Vorprüfung der ZM

| Prüfung | Folge |
| --- | --- |
| Eigene USt-IdNr. fehlt oder hat eine falsche Prüfziffer | Senden gesperrt; in den Firmendaten eintragen. Die ZM geht nur mit USt-IdNr. |
| Anschrift unvollständig (Straße, fünfstellige PLZ, Ort) | Senden gesperrt |
| USt-IdNr. eines Kunden fehlt, ist deutsch, britisch, bei sonstigen Leistungen nordirisch (XI gilt nur für Lieferungen) oder ohne Länderkennzeichen eines anderen Mitgliedstaats | Senden gesperrt, mit Rechnung und Kunde |
| USt-IdNr. eines Kunden passt nicht zum Aufbau in ihrem Land ([Übersicht des BZSt](https://www.bzst.de/SharedDocs/Downloads/DE/Merkblaetter/ust_idnr_aufbau.html), [FAQ der EU-Kommission zu VIES](https://ec.europa.eu/taxation_customs/vies/#/faq), Frage 11) | Warnung; Senden geht, eine schon gemeldete Nummer lässt sich mit einer Berichtigung zurücknehmen |
| Zu einer gemeldeten USt-IdNr. fehlt die [Bestätigung des BZSt](kontakte.md#ust-idnr-beim-bzst-bestätigen), oder sie ist nicht „gültig“ | Warnung; **Beim BZSt bestätigen** in der Karte **Meldezeilen** fragt die Nummern ab. Senden geht. Rückwirkend bestätigt das BZSt nichts |
| Voranmeldungen des Quartals noch nicht alle gesendet | Hinweis; der Abgleich mit Kz 21 folgt danach |
| Summe weicht von Kz 21 bzw. Kz 41 der gesendeten Voranmeldungen ab | Warnung. Bis zu einem Euro je Zeile und Voranmeldung ist Rundung; mehr heißt: Voranmeldung oder Meldung braucht eine Berichtigung |
| Mehr als 50.000 € Lieferungen im Quartal | Senden gesperrt: Die Meldung ist dann monatlich abzugeben (§ 18a Abs. 1 Satz 2 UStG), das kann Haben nicht; gib sie im BZStOnline-Portal ab |
| Lieferungen im Quartal | Hinweis: Lagen sie in einem der vier vorangegangenen Quartale über 50.000 €, ist ebenfalls monatlich zu melden; für jede Lieferung gehört der Gelangensnachweis (§ 17a UStDV) zu den Unterlagen |

### Senden

Wie die Voranmeldung über ERiC ([Abgabe an ELSTER](elster-abgabe.md#direkt-aus-haben)), mit demselben Zertifikat und eigener Hersteller-ID. Ein Quartal nimmt ERiC erst ab dem ersten Tag seines zweiten Monats an. Die Frist ist erledigt, sobald die Meldung echt übermittelt ist; danach ändert sie niemand mehr.

### Außerhalb von Haben abgegeben

Hast du die Meldung in Mein ELSTER oder im BZStOnline-Portal abgegeben, etwa weil Haben das Senden sperrt, hältst du das unter **Schon anders abgegeben?** fest. Der Bereich steht offen, solange die Vorprüfung das Senden sperrt oder die eigene Hersteller-ID fehlt, und verschwindet, sobald eine Meldung übermittelt oder vermerkt ist.

| Feld | Aus dem Übermittlungsprotokoll |
| --- | --- |
| Tag der Abgabe | Datum der Übermittlung, nicht in der Zukunft und nicht vor Beginn des Quartals; bei Monatsmeldungen der Tag der letzten |
| Transferticket oder Vorgangsnummer | die Kennung aus dem Protokoll; jede nur einmal |
| Übermittlungsprotokoll (PDF) | Pflicht; bei Monatsmeldungen die Protokolle der Monate in einer PDF |

Die Meldezeilen tippst du nicht ab: Als gemeldet gelten die Zeilen, die Haben zeigt, und mit **Abgabe vermerken** bestätigst du, dass sie dem Protokoll entsprechen. Weichen sie ab, korrigiere erst Rechnungen oder Kontakte. Je Quartal gibt es einen Vermerk, auch bei drei Monatsmeldungen; er lässt sich nicht ändern oder zurücknehmen und steht mit dem Protokoll im **Verlauf**. Danach ist die Frist erledigt, und Haben vergleicht wie nach einer Übermittlung ([Berichtigung](#berichtigung)).

### Berichtigung

Nach der Echtübermittlung oder dem Vermerk vergleicht Haben die Zeilen aus den Rechnungen mit dem Stand beim BZSt. Ändert sich eine Zeile, etwa weil eine Rechnung mit Datum im Quartal erst später festgeschrieben wird, zeigt der Bereich **Übermittelt** (nach einem Vermerk **Abgegeben**) die Zeilen, die eine Berichtigung senden würde: nur die geänderten, eine entfallene mit 0 €. Die Berichtigung geht innerhalb eines Monats, nachdem du den Fehler erkannt hast (§ 18a Abs. 10 UStG). Haben berichtigt nur das Quartal: Hast du monatlich gemeldet und vermerkt, berichtige die Monatsmeldung dort, wo du sie abgegeben hast.

Ein Storno oder eine Gutschrift in einem späteren Quartal ist keine Berichtigung: Sie mindert das Quartal, in dem sie ausgestellt ist.

### Grenzen

- Keine Dreiecksgeschäfte (Umsatzart D, § 25b UStG): Die Rechnungen von Haben kennen sie nicht.
- Keine Monatsmeldung (§ 18a Abs. 1 Satz 2 und Abs. 3 UStG). Die vier vorangegangenen Quartale prüft Haben nicht.
- Eine außerhalb von Haben abgegebene Berichtigung lässt sich nicht [vermerken](#außerhalb-von-haben-abgegeben).

## Wie die Kennzahlen entstehen

Haben rechnet die Kennzahlen wie DATEV aus Konto und Steuerschlüssel der Buchungen im Zeitraum ([Steuerschlüssel und Kennzahlen](buchhaltung.md#steuerschlüssel-und-kennzahlen)), nicht aus einer eigenen Eingabe. Die Abschnitte unten sagen, welcher Vorgang in welchem Zeitraum zählt. Ob das Journal in sich und zu den gespeicherten Daten passt, prüft der [Abgleich](buchhaltung.md#abgleich-im-journal). Gesendete Voranmeldungen ändern sich durch Updates nicht. Bei mehreren [Betrieben](buchhaltung.md#mehrere-betriebe) führt **Je Betrieb aufschlüsseln** unter den Kennzahlen zu Umsatzsteuer, Vorsteuer und Zahllast je Betrieb in **Auswertungen › Betriebe**.

<a id="umsatzsteuer-kz-81-und-86"></a>
### Umsatzsteuer (Kz 81, 86 und 87)

| Versteuerung | Maßgeblich | Quelle |
| --- | --- | --- |
| Ist (vereinnahmte Entgelte) | Buchungsdatum des Zahlungseingangs | Zuordnungen im [Bankabgleich](bank.md). Bei Teilzahlungen zählt der Anteil der Zahlung, bei mehreren Steuersätzen anteilig je Satz. Aufgehobene Zuordnungen wirken am Tag der Aufhebung ([Zuordnung aufheben](bank.md#zuordnung-aufheben)). |
| Soll (vereinbarte Entgelte) | [Leistungstag](#leistungstag-bei-soll-versteuerung), ohne Angabe das Rechnungsdatum; Ausnahmen: [Anzahlungen](rechnungen.md#abschlags--und-schlussrechnung) und [Vorauszahlungen auf normale Rechnungen](rechnungen.md#vorauszahlung-auf-normale-rechnungen) | Festgeschriebene Rechnungen, Stornos und Korrekturen des Monats je Steuersatz; auf schon bezahltes Entgelt mindern Storno und Korrektur erst mit der [Rückzahlung](rechnungen-korrigieren.md#bereits-bezahlte-rechnung). |

Kz 81 ist die Bemessungsgrundlage zu 19 %, Kz 86 die zu 7 %. Dazu zählen:

- regulär besteuerte Rechnungen,
- Bankumsätze, die [direkt auf eine Einnahmekategorie](bank.md#auf-eine-kategorie-buchen) gebucht sind, bei Ist und Soll am Buchungstag; eine nicht steuerbare Einnahme zählt nicht,
- Bareinnahmen ohne Rechnung im [Kassenbuch](kasse.md) und [freie Buchungen mit Steuerschlüssel](buchhaltung.md#manuelle-und-freie-buchungen) einschließlich der Sachentnahme,
- in Kz 81 die private Nutzung von [Firmenwagen](anlagen.md#private-nutzung-von-firmenwagen), auch [gemieteter und geleaster](anlagen.md#gemietete-und-geleaste-fahrzeuge), und von [Fahrrädern](anlagen.md#private-nutzung-von-fahrrädern-und-e-bikes) im Monat der Nutzung und die Entnahme einer Anlage mit Vorsteuerabzug im Monat der Entnahme ([Entnahme](anlagen.md#entnahme)), beide auch bei Ist.

Kz 87 ist die Bemessungsgrundlage zu 0 % nach [§ 12 Abs. 3 UStG](https://www.gesetze-im-internet.de/ustg_1980/__12.html) für Photovoltaikanlagen ([Anleitung zur Umsatzsteuer-Voranmeldung 2026](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/2025-12-29-vordruckmuster-USt-voranmeldung-2026.pdf?__blob=publicationFile&v=7#page=9), Zeile 15); wann 0 % gilt, steht unter [Umsatzsteuer auf der Rechnung](rechnungen-umsatzsteuer.md#umsatzsteuer-auf-der-rechnung). In Kz 87 stehen die Positionen zu 0 % regulär besteuerter Rechnungen, im selben Zeitraum wie Kz 81 und 86. Den Steuersatz von 0 % gibt es ab 2023 ([UStAE 12.1 Abs. 1](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf?__blob=publicationFile&v=44#page=460)).

Ohne Kennzahl bleiben 0 %:

- in [freien Buchungen](buchhaltung.md#manuelle-und-freie-buchungen) mit dem Schlüssel `frei`,
- in [übernommenen Rechnungen](umzug.md#wie-gebucht-wird),
- in Rechnungen, die Haben noch auf 8200 bzw. 4200 mit `frei` gebucht hat. Zahlungen, Ausbuchungen, Stornos und Korrekturen, die Haben heute dazu bucht, zählen in Kz 87.

Darauf weist die Vorprüfung hin. Gehören sie in Kz 87, trägst du sie unter [Werte von Hand ändern](#werte-von-hand-ändern) ein; die [Umsatzsteuererklärung](jahreserklaerung.md#umsatzsteuererklärung) rechnet Haben ohne sie.

Ausbuchungen (§ 17 UStG, gewährtes Skonto und Forderungsausfall, siehe [Bank](bank.md#rest-ausbuchen-skonto-und-forderungsausfall)) mindern bei Soll Kz 81, 86 bzw. 87 und die Steuer im Monat der Ausbuchung, anteilig je Steuersatz. Bei Ist zählt nur, was bezahlt wurde.

Ein Forderungsausfall bei Soll steht zusätzlich in Kz 50, der Minderung der Bemessungsgrundlage ([§ 17 Abs. 2 Nr. 1 Satz 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html), [Anleitung zur UStVA 2026](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_ustva_2026#kz50)). Kz 50 ist in Kz 81, 86 und 87 schon enthalten und ändert die Zahllast nicht; Skonto zählt dort nicht. Zahlt der Kunde doch, steigen Kz 81, 86 und 87 im Monat der Aufhebung wieder; Kz 50 ist nie negativ. Die [Umsatzsteuererklärung](jahreserklaerung.md#umsatzsteuererklärung) übermittelt die Summe des Jahres in Kz 650.

<a id="umsätze-ohne-steuer-kz-21-41-43-45-und-48"></a>
### Umsätze ohne Steuer (Kz 21, 41, 43, 45, 48 und 60)

Für bestätigte Gebietsangaben bei Lieferung oder Leistung siehe [Umsatzsteuerliche Sondergebiete](umsatzsteuer-sondergebiete.md).

Rechnungen ohne Steuerausweis (siehe [Rechnungen](rechnungen.md#umsatzsteuer-auf-der-rechnung)) meldet Haben mit ihrer Bemessungsgrundlage, ohne Steuer; sie ändern Kz 83 nicht. Echter Schadensersatz und nachgewiesene Mahnkosten stehen in keiner Kennzahl ([Umsatzsteuer auf der Rechnung](rechnungen.md#umsatzsteuer-auf-der-rechnung)).

| Kennzahl | Umsatzsteuer an der Rechnung | Maßgeblich |
| --- | --- | --- |
| 21 | EU: Dienstleistung, Kunde schuldet die Steuer (Reverse Charge) | [Leistungstag](#leistungstag-bei-soll-versteuerung), unabhängig von Ist/Soll ([§ 18b Satz 3 UStG](https://www.gesetze-im-internet.de/ustg_1980/__18b.html)) |
| 41 | EU: Ware, steuerfrei (innergemeinschaftliche Lieferung) | Rechnungsdatum, frühestens bei Lieferung und spätestens am letzten Tag des Folgemonats, bei Soll und Ist ([§ 18b Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__18b.html), [ELSTER zu Kz 41](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_ustva_2026#kz41)) |
| 43 | Nicht-EU-Ausland: Ware, steuerfrei (Ausfuhrlieferung); Inland: Steuerfrei mit Vorsteuerabzug (§ 4 Nr. 2 bis 7 UStG) | [Leistungstag](#leistungstag-bei-soll-versteuerung), unabhängig von Ist/Soll; Anzahlungen nicht, die Schlussrechnung mit der ganzen Leistung. Storno und Korrektur im Monat ihres Datums, auf schon bezahltes Entgelt erst mit der [Rückzahlung](rechnungen-korrigieren.md#bereits-bezahlte-rechnung); Skonto und Forderungsausfall im Monat der Ausbuchung |
| 45 | Übrige im Ausland steuerbare Dienstleistungen (Drittland oder EU ohne Reverse Charge) | Haben verwendet bei Soll und Ist das Rechnungsdatum. Die [ELSTER-Anleitung zu Kz 45](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_ustva_2026#kz45) nennt keinen eigenen Meldezeitpunkt. Für Ist entspricht die Zuordnung der DATEV-Buchungspraxis ([DATEV-Dok. 1080673](https://help-center.apps.datev.de/documents/1080673)) |
| 60 | Inland: Bauleistung, Kunde schuldet die Steuer (Reverse Charge) | das Rechnungsdatum, spätestens der letzte Tag des Monats nach dem [Leistungstag](#leistungstag-bei-soll-versteuerung), auch bei Ist ([§ 13b Abs. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html), [DATEV-Dok. 1007335](https://help-center.apps.datev.de/documents/1007335)) |
| 48 | Inland: Steuerfreie Leistung, z. B. Heilbehandlung oder Unterricht (§ 4 UStG, ohne Vorsteuerabzug) | wie Kz 43; Bareinnahme ohne Rechnung: Tag der Zahlung |
| 48 | Umsatz als Kleinunternehmer (§ 19 Abs. 1 UStG), ab 2025 | wie Kz 43; Bareinnahme und Direktbuchung: Tag der Zahlung |

Für Kz 41 legt Haben den Meldetag beim Festschreiben fest. Beispiel: Lieferung am 28. März, Rechnung am 3. April ergibt den 3. April. Bei einer Rechnung vom 2. Oktober zählt dieselbe Lieferung zum 30. April und damit in beiden Fällen zur ZM für das zweite Quartal. Vor dem Update festgeschriebene Lieferungen bleiben in Voranmeldung und ZM im Zeitraum der Rechnung.

Kz 41 und 43 sind steuerfreie Umsätze **mit** Vorsteuerabzug: Die Vorsteuer aus den Einkäufen dafür bleibt abziehbar.

Für Kz 43 und 48 gilt laut [Anleitung zur UStVA 2026](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_ustva_2026#kz43): Anzahlungen nicht eintragen, den Gesamtbetrag im Zeitraum der Leistung, auch bei Ist. Das gilt auch für Umsätze als Kleinunternehmer ([§ 19 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html), [Kz 48](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_ustva_2026#kz48)). Haben meldet sie erst ab 2025, seit sie steuerfrei sind. Storno, Korrektur und Ausbuchung einer Leistung vor 2025 zählen deshalb auch später nicht.

Bei Rechnungen nach § 19 entscheidet nach dem [Wechsel zur Regelbesteuerung](einrichtung.md#wechsel-zur-regelbesteuerung) der ursprüngliche Leistungstag ([Abschn. 19.7 Abs. 3 UStAE](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-03-18-sonderregelung-kleinunternehmer.pdf?__blob=publicationFile&v=3)).

- Lag der Voranmeldungszeitraum der Leistung ganz in deiner Zeit als Kleinunternehmer, mindern Storno, Korrektur und Ausbuchung Kz 48 in Haben auch später nicht.
- Lag die Leistung vor dem Wechsel, aber im selben Voranmeldungszeitraum, mindern sie Kz 48 wie sonst.
- Gilt die Regelbesteuerung rückwirkend schon am Leistungstag, bleiben die irrtümlich nach § 19 ausgestellte Rechnung und ihr Storno aus Kz 48. Das gilt auch bei einem Storno im Folgemonat.

Die Entnahme einer Anlage, für die du vor dem Wechsel zu § 19 Vorsteuer gezogen hast, steht als Kleinunternehmer in Kz 48 ([§ 3 Abs. 1b Satz 2 und Abs. 9a Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__3.html), [Entnahme](anlagen.md#entnahme)), die private Nutzung eines solchen Firmenwagens oder Fahrrads nicht.

**Storno und Korrektur einer Schlussrechnung (Kz 43 und 48):** Die bezahlte Anzahlung, die die Schlussrechnung abzieht, zählt zum schon bezahlten Entgelt, bis sie zurückgezahlt ist oder eine neue Schlussrechnung sie wieder abzieht. Beim [Ersatz einer Schlussrechnung von GmbH und UG](rechnungen.md#abschlags--und-schlussrechnung) als Kleinunternehmer mindert das Papierstorno Kz 48 an seinem Datum um die ganze Leistung, der Ersatz zählt sie wieder im Leistungsmonat.

Bei neuen Bilanz-Anzahlungs-/Schlussketten von GmbH und UG gehen Anforderungen bei Reverse Charge, innergemeinschaftlicher Lieferung und Leistungen ins Drittland nicht in die Meldung ein; mit der Schlussrechnung zählt der gesamte Leistungsbetrag, gemindert um Skonto auf die Anforderung. Beim [bloßen Schlussrechnungsaustausch](rechnungen.md#abschlags--und-schlussrechnung) bleibt der gemeldete Umsatz bestehen.

**EU-Warenlieferungen beim Einzelunternehmen:** Bei neuen Anzahlungsanforderungen melden Kz 41 und ZM erst mit der Schlussrechnung den gesamten Lieferbetrag abzüglich Skonto. Die ZM verwendet die USt-IdNr. auf der Schlussrechnung. Der Meldetag richtet sich nach der Tabelle zu Kz 41. Vor dem Update festgeschriebene Anforderungen können bereits gemeldet sein. Prüfe dann Kz 41 und ZM für den Zeitraum der Anforderung und für den Meldezeitraum der Lieferung. [ELSTER-Anleitung zu Kz 41](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_ustva_2026#kz41)

Kz 87, 21, 41, 43, 45, 48, 50 und 60 stehen in der Tabelle nur, wenn sie nicht null sind oder du die Werte von Hand überschreibst.

### Leistungstag bei Soll-Versteuerung

Bei Soll-Versteuerung entsteht die Umsatzsteuer mit Ablauf des Voranmeldungszeitraums, in dem die Leistung ausgeführt ist, nicht mit der Rechnung ([§ 13 Abs. 1 Nr. 1 Buchst. a Satz 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html)). Haben nimmt dafür den **Leistungstag**: **Leistung bis**, ist nur **Leistung von** angegeben dieser Tag, ohne Angabe das Rechnungsdatum. Beispiel: Beratung im Oktober, Rechnung vom 03.11. mit Leistungszeitraum 01.10. bis 31.10.: Die Steuer gehört in die Voranmeldung für Oktober. Das gilt unabhängig von Ist und Soll auch für Kz 21, 43 und 48 sowie für EU-Dienstleistungen in der ZM.

Nicht nach dem Leistungstag zählen Anzahlungen vor der Leistung (die Steuer entsteht mit der Zahlung, [Abschlags- und Schlussrechnung](rechnungen.md#abschlags--und-schlussrechnung)), Stornos und Korrekturen (im Monat ihres Datums, § 17 UStG) sowie die [Sonderfälle Kz 41, 45 und 60](#umsätze-ohne-steuer-kz-21-41-43-45-und-48).

Weicht der Meldetag vom Rechnungsdatum ab und hast du die Voranmeldung für den Meldetag schon abgegeben, zeigt Haben nach dem Festschreiben an der Rechnung den Zeitraum und den Betrag an. Fehlt der Umsatz in der abgegebenen Voranmeldung, lege für diesen Zeitraum eine [berichtigte Anmeldung](#berichtigte-anmeldung) an ([§ 153 Abs. 1 AO](https://www.gesetze-im-internet.de/ao_1977/__153.html)).

Vereinbarte **Teilleistungen** (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 2 und 3 UStG) schreibst du als eigene Rechnungen, je Teilleistung mit ihrem Leistungszeitraum, oder als Abschlag mit **Teilleistung bereits erbracht**.

### Vorsteuer (Kz 66)

Die Vorsteuer kommt aus gebuchten [Belegen](belege.md), bei Ist- wie bei Soll-Versteuerung, auch zu einem [eigenen Satz](belege.md#eigener-steuersatz). Bei [anteiligem Vorsteuerabzug](belege.md#anteiliger-vorsteuerabzug) zählt nur der abziehbare Teil, bei [Privatanteil](belege.md#privatanteil) höchstens der betriebliche. Unterhalb der [Mindestnutzung](belege.md#mindestnutzung-für-den-vorsteuerabzug) entfällt der Abzug. In welchem Monat sie zählt:

| Fall | Monat des Abzugs | Vorschrift |
| --- | --- | --- |
| Leistung bis zum Belegdatum ausgeführt | Belegdatum | § 15 Abs. 1 Satz 1 Nr. 1 UStG |
| Leistung erst nach dem Belegdatum (Rechnung im Voraus, Abschlag; **Leistung von/bis** am Beleg) | Monat der Ausführung, auch wenn erst später oder nie bezahlt wird; bis dahin steht sie auf dem Zwischenkonto SKR03 1548 / SKR04 1434 | § 15 Abs. 1 Satz 1 Nr. 1 UStG |
| Vorher über die Bank gezahlt oder verrechnet | der bezahlte Teil im Monat der Zahlung, frühestens im Monat der Rechnung | § 15 Abs. 1 Satz 1 Nr. 1 Satz 3 UStG, UStAE 15.3 Abs. 1 |
| Bar bezahlt oder privat ohne abweichendes „Bezahlt am“ | Belegdatum | |
| Privat bezahlt mit abweichendem „Bezahlt am“ vor der Ausführung | Monat der Zahlung („Bezahlt am“), frühestens im Monat der Rechnung | § 15 Abs. 1 Satz 1 Nr. 1 Satz 3 UStG, UStAE 15.3 Abs. 1 |
| Erhaltenes Skonto | mindert im Monat der Ausbuchung | § 17 Abs. 1 UStG |
| Gutschrift mit **erstattet bereits Bezahltes** | mindert erst, wenn das Geld zurückkommt oder verrechnet wird, anteilig je Vorgang ([Gutschrift für schon Bezahltes](belege.md#gutschrift-für-schon-bezahltes)) | § 17 Abs. 1 Satz 2 und 8 UStG, UStAE 17.1 Abs. 2 Satz 3 |
| andere Gutschrift | Belegdatum | |

In der EÜR bleibt die Vorsteuer Betriebsausgabe im Jahr der Zahlung (§ 11 Abs. 2 EStG). Bei Teilleistungen (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 3 UStG) ist jede ein eigener Beleg mit eigenem Zeitraum; Abschlags- und Schlussrechnungen zu einer Teilleistung tragen deren Zeitraum, die Endrechnung zählt nur den Rest (UStAE 15.3 Abs. 5). Eine Kursdifferenz vor der Ausführung ändert die Vorsteuer nicht (§ 16 Abs. 6 UStG). Vom Zwischenkonto bucht Haben die Vorsteuer zum Leistungsdatum um; liegt es in einem späteren Jahr, erst an diesem Tag.

§ 13b, innergemeinschaftlicher Erwerb und Einfuhrumsatzsteuer haben eigene Zeitpunkte (unten).

### § 13b als Leistungsempfänger

Aus [Belegen mit § 13b](belege-ausland.md#reverse-charge-als-leistungsempfänger--13b) im Monat, in dem die Steuer entsteht, bei Ist- wie bei Soll-Versteuerung:

| Leistung | Monat | Beispiel |
| --- | --- | --- |
| eines Unternehmers aus dem EU-Ausland | Monat der Leistung, auch wenn die Rechnung später kommt ([§ 13b Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html)) | Cloud-Dienst für Oktober, Rechnung vom 03.11.: Oktober |
| aus dem Drittland, Bauleistung eines Unternehmers im Inland | Monat der Rechnung, spätestens der Monat nach der Leistung (§ 13b Abs. 2 Nr. 1 und 4 UStG, UStAE 13b.12 Abs. 1 Nr. 2) | Leistung im Oktober, Rechnung vom 15.01.: November |
| ohne Leistungszeitraum am Beleg | Belegdatum | |

Bei einem [importierten Kanzleijournal](belegimport.md) erkennt Haben auch die DATEV-Konten für § 13b ohne Satz (SKR03 1578/1785, SKR04 1408/3835). Beispiel für eine vollständig bezahlte Leistung, die im Journal als EU-Leistung nach § 13b gekennzeichnet ist: Bei 200 € netto, 7 % Steuer und 25 % Privatanteil meldet Haben 200 € in Kz 46 und 14 € in Kz 47. Ist der betriebliche Anteil voll vorsteuerabzugsberechtigt, stehen 10,50 € in Kz 67. Die übrigen 3,50 € zählen in der EÜR als Umsatzsteuer auf die Entnahme.

**Vorauszahlung an einen EU-Unternehmer** (Leistung in einem Monat nach dem Belegmonat, etwa Jahresabo oder Rechnung vorab):

- Die Steuer entsteht im Monat der Leistung; der vorher über die Bank gezahlte Teil im Monat der Zahlung, auch vor dem Rechnungsdatum (§ 13b Abs. 4 Satz 2 UStG, UStAE 13b.12 Abs. 3). Bar bezahlt oder privat ohne abweichendes „Bezahlt am“ zählt der Belegmonat; mit einem „Bezahlt am“ vor der Entstehung zählt der gezahlte Teil im Monat dieses Tags.
- Beispiel: Rechnung vom 20.11. für Dezember, am 25.11. halb bezahlt: Voranmeldung November und Dezember je zur Hälfte.
- Ist das Jahr der Ausführung abgeschlossen, meldet Haben die Steuer erst mit der Zahlung. Bei vollem Vorsteuerabzug ändert das die Zahllast nicht (Kz 47 = Kz 67), sonst klär die Berichtigung mit der Steuerberatung.

**Teilleistungen je Monat** (Abo oder Wartung eines EU-Unternehmers mit Monatspreis, am Beleg so markiert):

- Je Teilleistung entsteht die Steuer mit Ablauf des Monats, in dem sie endet, auch wenn die Rechnung später kommt; vorher Gezahltes zählt mit (§ 13b Abs. 4 mit § 13 Abs. 1 Nr. 1 Buchst. a Satz 2 und 3 UStG, UStAE 13.4). Eine einmalige Leistung in Raten ist keine Teilleistung.
- Die Monate zählen ab **Leistung von**; **Leistung bis** muss einen ganzen Monat abschließen. Netto und Steuer verteilt Haben gleichmäßig, den Restcent auf die letzte.
- Beispiel: Abo Januar bis März, 300,00 € netto, Rechnung vom 05.04.: Januar, Februar und März je 100,00 € in Kz 46 und 19,00 € in Kz 47 und 67.
- Fremdwährung geht nicht: Erfasse dann jede Teilleistung als eigenen Beleg (§ 16 Abs. 6 UStG, [Grenzen](belege-ausland.md#grenzen)).

Eine Gutschrift berichtigt im Monat ihres Datums (§ 17 Abs. 1 UStG). Lässt sich am Tag der Entstehung nicht buchen (etwa abgeschlossenes Jahr), bucht Haben zum Belegdatum. Ist der Monat schon gemeldet, zeigt der [Abgleich im Journal](buchhaltung.md#abgleich-im-journal) die Voranmeldung als abweichend; dann ist eine [berichtigte Anmeldung](#berichtigte-anmeldung) fällig.

| Kz | Inhalt |
| --- | --- |
| 46 / 47 | Sonstige Leistungen eines Unternehmers aus dem EU-Ausland (§ 13b Abs. 1): Netto in vollen Euro, Steuer centgenau |
| 84 / 85 | Leistungen nach § 13b Abs. 2, hier von Unternehmern aus dem Drittland (Nr. 1) und Bauleistungen von Unternehmern im Inland (Nr. 4): Netto in vollen Euro, Steuer centgenau |
| 67 | Vorsteuer aus diesen Leistungen, bei Privatanteil nur der betriebliche Teil, bei anteiligem Abzug nur der abziehbare Teil; ohne Vorsteuerabzug 0 |

Die Zeilen erscheinen nur, wenn es solche Belege gibt oder du die Werte von Hand überschreibst.

### Innergemeinschaftlicher Erwerb

Aus [Belegen mit innergemeinschaftlichem Erwerb](belege-ausland.md#innergemeinschaftlicher-erwerb--1a-ustg) im Monat, in dem die Erwerbsteuer entsteht, bei Ist wie bei Soll: mit der Rechnung, spätestens mit Ablauf des Monats nach dem Erwerb ([§ 13 Abs. 1 Nr. 6 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html)), nicht mit der Zahlung. Beispiel: Lieferung am 20.10., Rechnung vom 10.01.: Voranmeldung November. Ohne Lieferdatum am Beleg zählt das Belegdatum.

| Kz | Inhalt |
| --- | --- |
| 89 | Steuerpflichtige innergemeinschaftliche Erwerbe zu 19 %: Netto in vollen Euro, die Steuer rechnet das Formular daraus wie bei Kz 81 |
| 93 | Steuerpflichtige innergemeinschaftliche Erwerbe zu 7 %: ebenso |
| 61 | Vorsteuer aus dem innergemeinschaftlichen Erwerb (§ 15 Abs. 1 Satz 1 Nr. 3 UStG), centgenau; bei Privatanteil nur der betriebliche Teil, bei anteiligem Abzug nur der abziehbare Teil |

Bei vollem Vorsteuerabzug heben sich Erwerbsteuer und Kz 61 auf, bis auf die Rundung.

### Übernahmen aus Lexoffice

Bei der [Migration aus Lexoffice](lexoffice.md) übernommene offene Posten sind schon in Lexoffice gemeldet und werden nicht doppelt gezählt:

- Übernommene Belege zählen nie für Kz 66.
- Übernommene Rechnungen zählen bei Soll-Versteuerung nicht.
- Bei Ist-Versteuerung zählt der Zahlungseingang auf eine übernommene Rechnung mit, auch in Kz 43 und 48, denn die Steuer war in Lexoffice noch nicht fällig.

### Umbuchung der Steuerkonten im Abschluss

Eine Kanzlei schließt das Jahr, indem sie zum 31.12. die Salden von Umsatzsteuer, Vorsteuer und Vorauszahlungen auf 1789 bzw. 3840 bucht. Kommt ihr Journal über den [JSON-Eingang](belegimport.md) nach Haben, zählt diese Umbuchung in keiner Kennzahl, auch nicht in der Erklärung, und die [Verprobung](buchhaltung.md#abgleich-im-journal) prüft sie nicht. Haben erkennt sie an zwei Merkmalen:

- Alle Zeilen stehen auf Umsatz- und Vorsteuerkonten oder auf den Konten, über die die Umsatzsteuer mit dem Finanzamt verrechnet wird. Umsatz- und Vorsteuerkonten sind alle Konten des DATEV-Kontenrahmens ([SKR03](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf#page=8), [SKR04](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf#page=5)), die eine Umsatz- oder Vorsteuer nennen, auch die, die Haben selbst nicht bebucht: SKR03 1528–1529, 1548, 1556–1579, 1584–1588, 1725, 1728, 1760–1788, 1794 und 1798; SKR04 1376–1377, 1396–1419, 1431–1434, 1436, 3798, 3800–3839, 3851 und 3865. Nicht dazu gehören die Gegenkonten für die Vorsteuer nach § 4 Abs. 3 EStG (SKR03 1580–1582, SKR04 1480–1482) und die Steuerzahlungen an andere Länder.
- Mindestens eine Zeile steht auf einem solchen Verrechnungskonto: Vorauszahlungen, Sondervorauszahlung, „Umsatzsteuer laufendes Jahr“, Vorjahr und frühere Jahre ([SKR03](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf#page=11) 1780, 1781, 1789, 1790, 1791; [SKR04](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf#page=14) 3820, 3830, 3840, 3841, 3845). Dazu gehören auch Forderungen aus Vorauszahlungen und aus Vorjahren ([SKR03](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf#page=8) 1545, 1546 und 1539, [SKR04](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf#page=5) 1420, 1422 und 1425) sowie Verbindlichkeiten aus Vorauszahlungen (SKR03 1797, SKR04 3860).

### Rundung und Kz 83

ELSTER erwartet die Bemessungsgrundlagen in vollen Euro. Haben schneidet die Cent ab, für ein Quartal einmal für das ganze Quartal, und rechnet die Steuer aus dem abgeschnittenen Betrag:

| Kennzahl | Inhalt | Rundung |
| --- | --- | --- |
| 81, 86 | Steuerpflichtige Umsätze 19 % und 7 % | volle Euro, Cent abgeschnitten; Steuer = 19 % bzw. 7 % davon, auf Cent gerundet |
| 87 | Steuerpflichtige Umsätze 0 % (§ 12 Abs. 3 UStG) | volle Euro, Cent abgeschnitten |
| 21, 41, 43, 45, 48, 60 | Umsätze ohne Steuer | volle Euro, Cent abgeschnitten |
| 50 | Minderung der Bemessungsgrundlage bei Forderungsausfall, in 81, 86 und 87 enthalten | volle Euro, Cent abgeschnitten; nie negativ |
| 89, 93 | Innergemeinschaftliche Erwerbe 19 % und 7 % | volle Euro, Cent abgeschnitten; Steuer = 19 % bzw. 7 % davon, auf Cent gerundet |
| 66 | Vorsteuer aus Rechnungen anderer Unternehmer | centgenau |
| 46, 84 | Leistungen nach § 13b | volle Euro, Cent abgeschnitten; nur zusammen mit der Steuer in Kz 47 bzw. 85 gemeldet, das leere Feld als 0 |
| 47, 85, 67 | Steuer und Vorsteuer nach § 13b | centgenau |
| 61, 62 | Vorsteuer aus innergemeinschaftlichem Erwerb, Einfuhrumsatzsteuer | centgenau |
| 64 | Berichtigung des Vorsteuerabzugs nach § 15a UStG, nur [von Hand](#berichtigung-nach--15a-kz-64) | centgenau; zurückzuzahlen mit Minus |
| 39 | Abzug der Sondervorauszahlung (nur letzte Voranmeldung des Jahres, siehe [Dauerfristverlängerung](#dauerfristverlängerung)) | centgenau |
| 83 | Verbleibende Umsatzsteuer-Vorauszahlung | Steuer 81 + Steuer 86 + Steuer 89 + Steuer 93 + Kz 47 + Kz 85 − Kz 66 − Kz 67 − Kz 61 − Kz 62 − Kz 64 − Kz 39 |

Ist Kz 83 negativ, heißt die Zeile „Verbleibender Überschuss (Erstattung)“.

Beispiel: Zahlungseingänge zu 19 % mit 2.345,67 € netto ergeben Kz 81 = 2.345 € und eine Steuer von 445,55 €.

### Quellen aufklappen

Unter jeder Kennzahl steht, wie viele Zahlungseingänge, Rechnungen oder Belege dahinterstehen. Ein Klick klappt die Liste auf, jeweils mit Link zur Rechnung, zum Beleg oder, bei einer „Direktbuchung“, zum Bankumsatz. Die Beträge dort sind centgenau, also vor dem Abschneiden. [Freie Buchungen](buchhaltung.md#manuelle-und-freie-buchungen) stehen nicht in den Quellen; sie zählen trotzdem und stehen im Journal unter der Herkunft „Manuell“.

## Werte von Hand ändern

Unter der Tabelle steht der Link **Werte von Hand ändern (nur in Ausnahmen)**. Damit gibst du die Kennzahlen selbst ein; dann ist eine **Begründung der Abweichung** Pflicht (mindestens 10 Zeichen). Darunter stehen die berechneten Werte zum Vergleich. Gespeichert werden die eingegebenen Werte, die Begründung und die berechneten Werte zum Zeitpunkt des Speicherns. Nach dem Senden zeigt die Seite „Manuell überschrieben: …“ mit der Begründung.

Manuelle Werte außer Kz 50 dürfen negativ sein, etwa wenn im Monat Gutschriften überwiegen. **Zurück zu den berechneten Werten** verwirft die Eingabe.

### Berichtigung nach § 15a (Kz 64)

Die Berichtigung des Vorsteuerabzugs nach [§ 15a UStG](https://www.gesetze-im-internet.de/ustg_1980/__15a.html) rechnet Haben nicht. Hat die Steuerberatung sie gerechnet, trägst du sie unter **Werte von Hand ändern** in Kz 64 ein: nachträglich abziehbare Vorsteuer ohne Vorzeichen, zurückzuzahlende mit Minus ([Anleitung zur Umsatzsteuer-Voranmeldung 2026, Zeile 44](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/2025-12-29-vordruckmuster-USt-voranmeldung-2026.pdf?__blob=publicationFile&v=7#page=14)). Damit gilt die ganze Anmeldung als von Hand geändert ([Veralteter Entwurf](#veralteter-entwurf)); trag Kz 64 erst ein, wenn der Zeitraum gebucht ist. Mit Wert steht Kz 64 auch nach dem Senden in der Tabelle, und eine [berichtigte Anmeldung](#berichtigte-anmeldung) übernimmt sie.

In welche Meldung die Berichtigung gehört ([§ 44 Abs. 3 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__44.html), UStAE 15a.11 Abs. 4 und 6):

- **Mehr als 6.000 €** für ein Wirtschaftsgut im Jahr: in die Voranmeldung des Zeitraums, in dem sich die Verhältnisse geändert haben.
- **Verkauf oder Lieferung nach § 3 Abs. 1b UStG** (Entnahme, unentgeltliche Zuwendung): für dieses und die restlichen Jahre in die Voranmeldung des Zeitraums der Lieferung, auch unter 6.000 €.
- **Sonst** nur in die Umsatzsteuererklärung.

In der Umsatzsteuererklärung trägst du alle Berichtigungen des Jahres ein, auch die schon in Kz 64 gemeldeten ([Berichtigung nach § 15a](jahreserklaerung.md#berichtigung-nach--15a)).

## Veralteter Entwurf

Ein gespeicherter berechneter Entwurf friert die Zahlen nicht ein. Ändern sich danach Buchungen im Monat, zeigt die Seite: „Die Buchungen haben sich seit dem Speichern geändert; angezeigt sind die aktuellen Werte. Beim Senden werden sie übernommen.“ Manuelle Entwürfe bleiben, wie sie sind.

## Vorprüfung

Solange die Anmeldung nicht abgegeben ist, prüft Haben, was im Monat noch fehlt und die Zahlen verfälschen könnte. Jeder Hinweis verlinkt auf die passende Seite. Die Hinweise blockieren nichts, außer wartenden Belegen beim Senden.

Ein noch nicht freigegebener Beleg ohne Kurs löst nur eine Warnung aus, wenn sein Belegdatum im Zeitraum liegt oder fehlt: Er ist wie andere ungebuchte Belege noch zu prüfen. Ein zum Buchen freigegebener, auf den BMF-Kurs wartender Beleg sperrt dagegen die betroffene Meldung, wenn er im Datenstand der Sendevorbereitung wartet. So verhindert Haben, dass die freigegebene Buchung unbemerkt in der Meldung fehlt.

| Hinweis | Gewicht | Prüfung |
| --- | --- | --- |
| … Ausgaben im Zeitraum ohne Beleg oder Zuordnung | Warnung | Bankausgänge im Monat, die nicht voll zugeordnet sind. Ohne Beleg wird keine Vorsteuer angesetzt. |
| … Zahlungseingänge im Zeitraum noch nicht zugeordnet | Warnung bei Ist, Hinweis bei Soll | Bankeingänge im Monat ohne volle Zuordnung. Bei Ist fehlt sonst Umsatzsteuer. |
| … Belege sind noch nicht gebucht | Warnung | Ungebuchte Belege mit Belegdatum im Monat oder ganz ohne Belegdatum; Vorlagegrundlagen (abgelegt oder in Vorlage) zählen nicht. |
| … Belege warten auf den Umrechnungskurs | Warnung, sperrt **Senden** | Wartende Belege, die Haben im Zeitraum buchen würde, fehlen in den Zahlen; was du tun kannst, steht unter [Fremdwährung](belege-ausland.md#fremdwährung). |
| … Rechnungsentwürfe mit Datum im Zeitraum | Hinweis | Nicht festgeschriebene Rechnungen mit Rechnungsdatum im Monat. |
| Umsätze zu 0 % ohne Kennzahl | Warnung | Haben meldet sie nicht; welche das sind und was du tust, steht unter [Umsatzsteuer (Kz 81, 86 und 87)](#umsatzsteuer-kz-81-und-86). |
| Im Journal passt etwas nicht | Warnung | Eine Buchung, deren Steuer nicht zur Bemessungsgrundlage passt, oder die gesendete ZM des Quartals passt nicht zu Kz 21 bzw. 41 ([Abgleich im Journal](buchhaltung.md#abgleich-im-journal)). |
| Umbuchungen vom Zwischenkonto fehlen | Warnung | Eine fällige Umbuchung geparkter Vorsteuer ließ sich nicht buchen oder steht noch aus (im [Zugang der Steuerberatung](steuerberatung.md) und in den [KI-Werkzeugen](ki-assistenten.md) bucht Haben nichts); ihre Steuer fehlt, bis der Inhaber die Voranmeldung öffnet. |
| Bitte prüfen: Vorsteuer … | Hinweis | Die Vorsteuer eines Belegs weicht von Netto mal Satz ab, meist weil der Lieferant je Position rundet. |

Verrechnete und als [privat gekennzeichnete](bank.md#privates-konto-umsätze-ohne-buchungsart) Bankumsätze zählen nicht.

## Fälligkeit

Die Voranmeldung ist am 10. nach Ablauf des Zeitraums fällig (§ 18 Abs. 1 UStG), mit [Dauerfristverlängerung](#dauerfristverlängerung) einen Monat später; wie Wochenenden und Feiertage zählen, steht unter [Fristen](fristen.md#welche-fristen). Das Datum steht unter den Kennzahlen.

## Übermitteln an ELSTER

Rechts steht der Bereich **An ELSTER übermitteln** mit Zertifikat, **Zertifikats-PIN** und dem Haken **Nur Testübermittlung**. Wie du prüfst, testweise und echt sendest und was ohne ERiC (simuliert), ohne Hersteller-ID oder ohne Zertifikat geht, steht unter [Abgabe an ELSTER](elster-abgabe.md#direkt-aus-haben).

<a id="ohne-hersteller-id-xml-import-in-mein-elster"></a>
<a id="simulierter-modus"></a>
Ohne Hersteller-ID gibst du in Mein ELSTER ab, am einfachsten über den [XML-Import](elster-abgabe.md#xml-import-in-mein-elster) mit **XML für Mein ELSTER**, sonst mit **Werte für Mein ELSTER kopieren** und der [Erweiterung](elster-mit-erweiterung.md#umsatzsteuer-voranmeldung).

### Abgabe außerhalb von Haben vermerken

Hast du die Voranmeldung außerhalb von Haben abgegeben, vermerkst du das unter **Schon anders abgegeben?** mit Tag, Transferticket, Kz 83 laut Protokoll und dem Übermittlungsprotokoll ([Abgabe vermerken](elster-abgabe.md#abgabe-außerhalb-von-haben-vermerken)). Haben vergleicht nur Kz 83 laut Protokoll mit der Anmeldung, weil sie über Zahllast und Zahlung entscheidet; welche Abweichung es annimmt, steht dort.

### Verlauf und Protokoll

Der Bereich **Verlauf** listet für den Zeitraum jede Prüfung, Testübermittlung und Übermittlung, rechts „OK“ oder „Fehler“ mit dem Zeitpunkt. Darunter stehen Transfer-Ticket und bei einem Fehler die Meldung mit dem Code. Dazu kommt jeder Abgabevermerk als „Abgegeben“ mit dem Tag der Abgabe, gegebenenfalls mit „bezahlt in der alten Buchhaltung“. **Protokoll** öffnet das PDF. Darunter stehen die zuletzt abgegebenen Voranmeldungen aller Zeiträume mit ihrer Zahllast. Im [Jahresexport](exporte.md#jahresexport) liegen die Protokolle unter `umsatzsteuer/<JJJJ-MM>/`.

## Zahlung an das Finanzamt

Jede abgegebene Voranmeldung, gesendet oder vermerkt, ist ein offener Posten über ihre Zahllast (Kz 83): eine Lastschrift bzw. bei einem Überschuss eine Erstattung, für [bereits in der alten Buchhaltung bezahlte Anmeldungen](#in-der-alten-buchhaltung-bezahlt) erst bei einer Zahlung mit Bezug. Der Bereich **Zahlung an das Finanzamt** zeigt Betrag, Fälligkeit, die zugeordneten Zahlungen und was offen ist. Offene Posten stehen außerdem unter [Auswertungen](auswertungen.md) in **Umsatzsteuer gegenüber dem Finanzamt** und in der Übersicht; eine überfällige Zahllast erscheint dort als Aufgabe.

| Fall | Posten | Fällig |
| --- | --- | --- |
| Zahllast (Kz 83 positiv) | Ausgang über Kz 83 | am 10. nach Ablauf des Zeitraums (§ 18 Abs. 1 Satz 4 UStG), mit [Dauerfristverlängerung](#dauerfristverlängerung) einen Monat später (§ 46 UStDV), am nächsten Werktag; nicht vor dem Tag der Abgabe, denn vorher tritt keine Säumnis ein (§ 240 Abs. 1 Satz 3 AO) |
| Überschuss (Kz 83 negativ) | Eingang über den Betrag | Die Erstattung kommt erst mit der Zustimmung des Finanzamts (§ 168 Satz 2 AO); angezeigt wird der früheste Tag wie oben |
| Berichtigte Anmeldung | eigener Posten über die Differenz zur berichtigten | wie oben, frühestens am Tag der Berichtigung |
| Letzter Zeitraum des Jahres mit Sondervorauszahlung | Kz 83 nach Abzug von Kz 39, oft ein Überschuss | mit Dauerfristverlängerung am 10. Februar |

Die Sondervorauszahlung selbst ist kein Posten der Voranmeldung (siehe [Buchen](#buchen)).

Bei mehreren [Betrieben](buchhaltung.md#mehrere-betriebe) teilt Haben die Zahlungen für die Anlage EÜR auf die Betriebe; eine Zahlung ohne Bezug nur, wenn sie den Posten genau trifft.

### In der alten Buchhaltung bezahlt

Nach einem Umzug über den [JSON-Eingang](belegimport.md#zahlungen-journal-und-eür), etwa aus den DATEV-Stapeln der Kanzlei, stehen die Zahlungen an das Finanzamt und seine Erstattungen schon im Journal. Vermerkst du eine solche Voranmeldung, setzt du im Bereich **Außerhalb von Haben abgegeben** den Haken **In der alten Buchhaltung bezahlt (Zahlung im übernommenen Journal)**. Solange keine Zahlung mit Bezug zugeordnet ist, entfällt die Aufgabe „nicht bezahlt“ und die Anmeldung bleibt auch zum 31.12. aus den [offenen Posten der Auswertungen](auswertungen.md#offene-posten). Ordnest du später eine Zahlung mit Bezug zu, zählt der verbleibende Betrag wieder als offen.

Der Haken gilt je Voranmeldung. Liegt die Zahlung nach dem [Stichtag](umzug.md#stichtag), etwa für Dezember oder das 4. Quartal (mit Dauerfristverlängerung auch für November), steht sie nicht im übernommenen Journal: Diese Voranmeldung vermerkst du ohne Haken und ordnest die Zahlung im Bankabgleich zu.

Der Haken wird mit dem Vermerk festgeschrieben und gehört zum Siegel. Vermerkst du die Berichtigung einer so vermerkten Anmeldung, ist er vorbelegt; ohne Haken, vermerkt oder über ERiC gesendet, ist die Berichtigung ein Posten über die Differenz.

### Zuordnen im Bankabgleich

Bei einer Lastschrift oder Erstattung des Finanzamts schlägt der Bankabgleich die passende Voranmeldung vor ([Voranmeldung: Zahllast und Erstattung](bank.md#voranmeldung-zahllast-und-erstattung)); sonst wählst du sie in der Auswahl; steht ein anderer Vorschlag da, öffnet sie **Rechnung oder Beleg wählen** am Pfeil neben dem Hauptknopf. Mehr als offen ist, lässt sich nicht zuordnen, und nur in der Richtung des Postens.

- **Teilzahlung:** Der Rest bleibt offen, bis die nächste Zahlung kommt.
- **Säumniszuschlag:** Zieht das Finanzamt nach der Fälligkeit mehr ein, schlägt Haben nur die Zahllast vor. Der Zuschlag (§ 240 AO, 1 % je angefangenem Monat, nicht bei Zahlung in der Schonfrist von drei Tagen) ist keine Umsatzsteuer, sondern Betriebsausgabe; den Rest ordnest du als [Steuerzahlung](bank-steuern-darlehen.md#steuerzahlungen) zu.
- **Berichtigung nach unten:** Ist die erste Zahllast noch nicht bezahlt, verrechnet Haben die Minderung damit; war sie schon bezahlt, ist die Minderung eine Erstattung.
- **Zahlung ohne Bezug** („Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“ ohne Voranmeldung) gleicht einen Posten nur aus, wenn sie ihn genau trifft; sonst Zuordnung aufheben und der Voranmeldung zuordnen.
- **Aufheben** einer Zuordnung öffnet den Posten wieder.

## Berichtigte Anmeldung

Eine abgegebene Anmeldung ist gesperrt. Stellst du danach einen Fehler fest, legst du mit **Berichtigte Anmeldung anlegen** einen neuen Entwurf an. Er übernimmt die Werte der zuletzt abgegebenen Anmeldung und trägt Kz 10 = 1. War die ursprüngliche Anmeldung aus den Buchungen berechnet, rechnet Haben die berichtigte vor dem Senden neu; korrigierst du also erst die Buchungen, landen die richtigen Werte darin. Senden oder vermerken geht wie bei der ersten Anmeldung.

In einem Jahr, dessen Abweichungen beim [Update auf das Journal](installation-backup.md#update-auf-das-journal) übernommen wurden, beginnt die Berichtigung mit den gesendeten Werten in den Eingabefeldern, und Haben zeigt je Kennzahl den gesendeten Wert, den aus dem Journal und die Differenz. Eine beim Vermerk angenommene Rundung steht dort als Differenz bei Kz 83; die Berichtigung übernimmt sie nicht, sie rechnet Kz 83 aus ihren Werten. Stammt die Differenz aus der Übernahme, bleibt der gesendete Wert; war der gesendete Wert falsch, gehört die Korrektur in die Berichtigung ([§ 153 Abs. 1 Satz 1 Nr. 1 AO](https://www.gesetze-im-internet.de/ao_1977/__153.html)).

Festgeschrieben wird die Anmeldung, nicht der Monat: Buchungen im Monat sind danach weiter möglich. Ergeben sich daraus andere Kennzahlen als abgegeben, zeigt die Seite des Monats einen Hinweis mit den neuen Werten; prüfe dann, ob du eine berichtigte Anmeldung brauchst.

## Fremdwährung

Belege und Rechnungen in Fremdwährung zählen mit ihren Euro-Beträgen, umgerechnet mit dem Umsatzsteuer-Umrechnungskurs des BMF für den Monat (§ 16 Abs. 6 UStG) oder dem eingetragenen Kurs. Das gilt auch für § 13b: Haben rechnet das Netto um und die Steuer daraus. Kursdifferenzen beim Bezahlen ändern die Umsatzsteuer nicht. Bei Ist-Versteuerung lassen sich Rechnungen in Fremdwährung mit deutscher Steuer nicht festschreiben ([Rechnungen in Fremdwährung](rechnungen.md#rechnungen-in-fremdwährung)).

## Grenzen

- Nur die Kennzahlen 81, 86, 87, 21, 39, 41, 43, 45, 46, 47, 48, 50, 60, 61, 62, 64 (nur von Hand), 66, 67, 83, 84, 85, 89, 93 und 10. Nicht unterstützt: innergemeinschaftliche Lieferungen an Abnehmer ohne USt-IdNr. und neue Fahrzeuge (Kz 44, 49), steuerfreie Erwerbe (Kz 91), Erwerbe zu anderen Sätzen (Kz 95/98) und Dreiecksgeschäfte (Kz 42, § 25b UStG). Die Einfuhrumsatzsteuer (Kz 62) kommt aus Belegen der Kategorie „Einfuhrumsatzsteuer“ ([Belege](belege-ausland.md#einfuhrumsatzsteuer)).
- Wann Haben die Umsatzsteuer-Jahreserklärung nicht übermittelt, steht unter [Jahreserklärungen › Umsatzsteuererklärung](jahreserklaerung.md#umsatzsteuererklärung).
