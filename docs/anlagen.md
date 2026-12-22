---
title: "Anlagen und AfA: Abschreibung und Anlagenverzeichnis"
description: >-
  Anlagegüter über 800 € netto erfassen und abschreiben: lineare AfA, GWG, Sammelposten,
  Anlagenverzeichnis (AVEÜR) und Übernahme aus Lexoffice und sevDesk.
---

# Anlagen und AfA

Wirtschaftsgüter, die länger als ein Jahr im Betrieb bleiben und mehr als 800 € netto kosten, etwa ein Auto oder Büromöbel, sind keine Ausgabe im Jahr des Kaufs. Ihre Anschaffungskosten verteilen sich als Absetzung für Abnutzung (AfA) über die Nutzungsdauer. Haben führt dafür ein Anlagenverzeichnis, rechnet die AfA je Jahr aus, nimmt sie in die EÜR auf und bucht sie zum Jahresende.

## So gehst du vor

1. **Neue Anschaffung:** Lade die Rechnung als [Beleg](belege.md) hoch und wähle die Kategorie **Anlagegut (wird abgeschrieben)**. Gib Bezeichnung, Art, Abschreibung und gegebenenfalls die Nutzungsdauer an und buche den Beleg. Dabei entsteht die Anlage im Verzeichnis.
2. **Anlage aus Lexoffice oder einer anderen Buchhaltung:** Unter **Anlagen › Anlage übernehmen** trägst du sie mit dem Restbuchwert zum Vortag ein (siehe [Übernahme](#übernahme-aus-einer-anderen-buchhaltung)). Viele auf einmal übernimmst du unter **Einstellungen › Import** (**Was importieren?** „Anlagen“) aus einer Liste ([CSV-Import](csv-import.md#anlagen)). Aus sevDesk holt Haben das Anlagenverzeichnis selbst ([Umzug aus sevDesk](sevdesk.md#schritt-4-anlagen-übernehmen)).
3. **Zum Jahresende:** Ab dem 1. Dezember buchst du unter **Anlagen** mit **AfA … buchen** die Abschreibungen des Jahres. Die Übersicht erinnert daran („Abschreibung (AfA) … buchen“).

In der EÜR steht die AfA schon vorher, sobald die Anlage im Verzeichnis ist.

Im Abschnitt **Anlage** kannst du eingerichtete Kostenstellen für KOST1 und KOST2 wählen. Die AfA-Buchung übernimmt beide Angaben. Sobald für die Anlage eine AfA- oder Eröffnungsbuchung vorliegt, sind die Kostenstellen gesperrt.

## Art und Abschreibung

| Art | Vorschlag | Anlagekonto SKR03 / SKR04 | AfA-Konto SKR03 / SKR04 |
|---|---|---|---|
| Fahrzeug | linear, 6 Jahre | 0320 / 0520 | 4832 / 6222 |
| Computer, Hardware und Software | Nutzungsdauer 1 Jahr | 0420 / 0650 | 4830 / 6220 |
| Büromöbel und Büroeinrichtung | linear, 13 Jahre | 0420 / 0650 | 4830 / 6220 |
| Sonstige Betriebs- und Geschäftsausstattung | linear, Nutzungsdauer selbst eintragen | 0490 / 0690 | 4830 / 6220 |
| Sonstige Transportmittel (z. B. Anhänger, Lastenrad, Boot) | linear, Nutzungsdauer selbst eintragen | 0380 / 0560 | 4832 / 6222 |

Die Vorschläge folgen der amtlichen AfA-Tabelle. Du kannst Abschreibung und Nutzungsdauer ändern.

**Sonstige Transportmittel** sind bewegliche Transportmittel, die kein Pkw oder Lkw sind, etwa Anhänger, Lastenräder, Boote oder Gabelstapler:

- **Nutzungsdauer:** trägst du für das einzelne Wirtschaftsgut nach der AfA-Tabelle ein (Anhänger etwa 11 Jahre, Fahrräder 7 Jahre); die sechs Jahre für Pkw schlägt Haben hier nicht vor.
- **Nur für die Art Fahrzeug** gibt es die Privatnutzung nach der Listenpreismethode und die AfA für Elektrofahrzeuge (§ 7 Abs. 2a EStG). Für Fahrräder und E-Bikes gibt es die [Umsatzsteuer auf die Privatnutzung](#private-nutzung-von-fahrrädern-und-e-bikes).
- **Sonst wie jede Anlage:** Zugang, AfA, Abgang und Verkauf; in der Anlage AVEÜR stehen sie bei den übrigen beweglichen Wirtschaftsgütern, in der E-Bilanz unter „sonstige Transportmittel“.

| Abschreibung | Wie Haben rechnet |
|---|---|
| Linear über die Nutzungsdauer | Monatsgenau ab dem Monat der Anschaffung (§ 7 Abs. 1 EStG). Wer im März kauft, schreibt im ersten Jahr 10/12 ab, der Rest kommt im letzten Jahr. Rundungsreste gleicht Haben aus, sodass am Ende genau die Anschaffungskosten abgeschrieben sind. |
| Degressiv mit Wechsel zur linearen | Fester Satz vom Buchwert am Jahresanfang, im Anschaffungsjahr monatsgenau (§ 7 Abs. 2 EStG). Haben wechselt von selbst zur linearen AfA, sobald diese höher ist ([Degressive AfA](#degressive-afa)). |
| Elektrofahrzeug (§ 7 Abs. 2a EStG) | 75 % der Anschaffungskosten im Anschaffungsjahr, unabhängig vom Monat, danach 10, 5, 5, 3 und 2 % ([Elektrofahrzeuge](#elektrofahrzeuge)). |
| Computer und Software (Nutzungsdauer 1 Jahr) | Voll im Jahr der Anschaffung, unabhängig vom Monat (BMF-Schreiben vom 22.02.2022). |
| Geringwertiges Wirtschaftsgut | Allein nutzbar und bis 800 € netto: du darfst es voll im Jahr der Anschaffung absetzen, ein Wahlrecht (§ 6 Abs. 2 EStG). Konten 0480 / 0670, AfA 4855 / 6260. |
| Sammelposten | Allein nutzbar und von 250,01 € bis 1.000 € netto: du darfst es gleichmäßig verteilen, je ein Fünftel im Anschaffungsjahr und in den vier folgenden Jahren, ein Wahlrecht (§ 6 Abs. 2a EStG). Ein Abgang ändert daran nichts. Konten 0485 / 0675, AfA 4862 / 6264. |

GWG und Sammelposten prüft Haben gegen die Grenzen. Maßgeblich ist der Nettobetrag, auch wenn die Anschaffungskosten die Vorsteuer enthalten (ohne Vorsteuerabzug).

Kleine Anschaffungen bis 800 € netto kannst du weiter mit der Kategorie **Hardware (GWG bis 800 € netto)** als Ausgabe buchen, ohne Eintrag im Anlagenverzeichnis.

## Degressive AfA

Bewegliche Wirtschaftsgüter darfst du statt linear degressiv abschreiben, wenn du sie in einem dieser Zeiträume angeschafft hast:

| Anschaffung | Höchstens | Rechtsgrundlage |
|---|---|---|
| 01.07.2025 bis 31.12.2027 | das Dreifache des linearen Satzes, höchstens 30 % | § 7 Abs. 2 EStG (Gesetz für ein steuerliches Investitionssofortprogramm vom 14.07.2025) |
| 01.04.2024 bis 31.12.2024 | das Doppelte, höchstens 20 % | § 7 Abs. 2 EStG a. F. (Wachstumschancengesetz) i. V. m. § 52 Abs. 15 Satz 4 EStG |
| 01.01.2020 bis 31.12.2022 | das Zweieinhalbfache, höchstens 25 % | wie oben |

- **Satz:** Haben schlägt den Höchstsatz vor; einen niedrigeren Satz kannst du eintragen. Der Satz gilt dann unverändert für jedes Jahr, berechnet vom Buchwert am Jahresanfang.
- **Erstes und letztes Jahr:** Im Anschaffungsjahr zählt jeder Monat ab dem Monat der Anschaffung, im Abgangsjahr jeder Monat bis zum Abgang (§ 7 Abs. 2 Satz 3 i. V. m. Abs. 1 Satz 4 EStG, R 7.4 Abs. 8 EStR).
- **Wechsel zur linearen AfA:** Ist der Buchwert geteilt durch die restliche Nutzungsdauer mindestens so hoch wie die degressive AfA, schreibt Haben ab diesem Jahr linear weiter (§ 7 Abs. 3 EStG); zurück geht es nicht.
- **Früher wechseln:** mit **Linear ab Jahr**, auch nachdem schon AfA gebucht ist, aber nur für ein Jahr, für das noch nichts gebucht ist.

Beispiel: Maschine für 100.000 € im September 2025, Nutzungsdauer 10 Jahre, Satz 30 %:

| Jahr | AfA | Rechnung |
|---|---|---|
| 2025 | 10.000,00 € | 30 % × 100.000 € × 4/12 |
| 2026 | 27.000,00 € | 30 % × 90.000 € |
| 2027 bis 2032 | 18.900,00 € bis 3.176,52 € | 30 % vom jeweiligen Buchwert |
| 2033 und 2034 | je 2.779,46 € | Wechsel: 7.411,89 € über 32 Restmonate |
| 2035 | 1.852,97 € | Rest bis August |

Die degressive AfA steht in der EÜR und der Anlage AVEÜR in denselben Zeilen wie die lineare (AfA auf bewegliche Wirtschaftsgüter), gebucht wird auf dasselbe Konto. Satz und Wechseljahr stehen im Anlagenverzeichnis des Jahresexports, wie es § 7a Abs. 8 EStG verlangt.

## Elektrofahrzeuge

Für Elektrofahrzeuge nach § 9 Abs. 2 KraftStG, die du vom 01.07.2025 bis 31.12.2027 angeschafft hast, gilt statt linearer oder degressiver AfA wahlweise eine feste Staffel (§ 7 Abs. 2a EStG): 75 % der Anschaffungskosten im Anschaffungsjahr, egal in welchem Monat, im ersten Folgejahr 10 %, dann zweimal 5 %, 3 % und 2 %.

- **In Haben:** im Einzelunternehmen und in der GbR, nur für Anlagen der Art **Fahrzeug** und nur für reine Elektrofahrzeuge; ist bei der Privatnutzung ein anderer Antrieb erfasst, lehnt Haben die Methode ab.
- **Abgang:** Bei einem Abgang zählt der Satz des Jahres zeitanteilig bis zum Abgangsmonat, der Rest ist Restbuchwert.
- **EÜR und AVEÜR:** Das Gesetz nennt die Staffel „Absetzung für Abnutzung“, nicht Sonderabschreibung. Sie steht deshalb in der Anlage EÜR in der Zeile **AfA auf bewegliche Wirtschaftsgüter** und in der Anlage AVEÜR in der Spalte AfA; die Spalte für Sonderabschreibungen ist § 7g EStG vorbehalten. Haben meldet das Fahrzeug in der AVEÜR als Elektrofahrzeug.
- **Buchung:** auf das Konto für Kfz-Abschreibungen.

In GmbH und UG bietet Haben die Staffel nicht an. Sie ist eine rein steuerliche Abschreibung; in der Handelsbilanz wird planmäßig über die Nutzungsdauer abgeschrieben (§ 253 Abs. 3 Satz 1 HGB). Die degressive AfA bleibt in der GmbH wählbar, sie ist auch nach HGB eine planmäßige Methode.

## Investitionsabzugsbetrag nach § 7g EStG

Mit einem Investitionsabzugsbetrag (IAB) ziehst du künftige Anschaffungskosten vorab vom Gewinn ab. Das geht im Einzelunternehmen, in der GbR, GmbH und UG.

| Voraussetzung ([§ 7g Abs. 1 bis 4 EStG](https://www.gesetze-im-internet.de/estg/__7g.html)) | Grenze |
| --- | --- |
| Abzug | höchstens 50 % der voraussichtlichen Kosten |
| Gewinn vor IAB | höchstens 200.000 € |
| Offener Bestand einschließlich des neuen Abzugs | höchstens 200.000 € |
| Investition | abnutzbares bewegliches Wirtschaftsgut, bis zum Ende des Folgejahres vermietet oder in einer inländischen Betriebsstätte zu mindestens 90 % betrieblich genutzt |
| Frist | drei Wirtschaftsjahre nach dem Abzugsjahr |

1. **Erfassen:** Unter **Anlagen → Investitionsabzugsbeträge** einen neuen IAB anlegen oder den offenen Rest eines schon erklärten übernehmen. Haben prüft Kosten, Gewinn und Bestand; bis zur Prüfung bleibt die Übermittlung der betroffenen Steuererklärung gesperrt.
2. **Zuordnen:** Im Investitionsjahr den IAB der Anlage zuordnen, wahlweise mit Herabsetzung der Basis für AfA und Sonder-AfA. Jahreserklärung, Anlage AVEÜR und E-Bilanz übernehmen die Werte.
3. **Rest zurücknehmen:** Bleibt nach Fristablauf ein Rest offen, nimmst du ihn mit **Rest zurücknehmen** im ursprünglichen Abzugsjahr zurück. Hat Haben die Erklärung schon gesendet, bietet es eine Berichtigung an (etwa **Anlage EÜR berichtigen**); außerhalb von Haben abgegebene Erklärungen berichtigst du über Mein ELSTER oder deine Steuerberatung.

Die Liste zeigt den offenen Betrag mit Frist und kennzeichnet fehlende Angaben als **Zu prüfen**. **Angaben ergänzen** öffnet das Erfassungsformular; Fehler stehen direkt am betroffenen Feld. Das Fragezeichen neben dem Titel erklärt den IAB bei Mauszeiger, Tastaturfokus oder Tipp. Vor dem Zurücknehmen fragt Haben nach: beim Rest mit Abzugsjahr und offenem Betrag, bei einer Zuordnung mit Anlage, Hinzurechnung und Herabsetzung.

Bei [mehreren Betrieben](buchhaltung.md#mehrere-betriebe) gilt § 7g je Betrieb ([BMF vom 15.06.2022](https://esth.bundesfinanzministerium.de/esth/2024/C-Anhaenge/Anhang-18/inhalt.html), Rz. 10 und 15):

- **Höchstbetrag und Gewinn:** Beim Erfassen wählst du den Betrieb, vorgewählt ist der für Buchungen ohne KOST1. Die Grenze von 200.000 € für den offenen Bestand rechnet Haben je Betrieb, den Gewinn trägst du für den gewählten Betrieb ein. Ein IAB, den du ohne eingeschaltete Betriebe erfasst hast, zählt zum Betrieb für Buchungen ohne KOST1.
- **Zuordnen:** Die Anlage gehört über ihre KOST1 zu einem Betrieb, ohne KOST1 oder mit einer KOST1 ohne Betrieb zu dem für Buchungen ohne KOST1. Ein IAB lässt sich nur einer Anlage seines Betriebs zuordnen (§ 7g Abs. 1 Satz 1 und Abs. 2 EStG); das gilt auch, wenn du später die KOST1 der Anlage änderst. Bei ausgeschalteten Betrieben prüft Haben den Betrieb beim Zuordnen nicht und rechnet die Grenzen gemeinsam; ein gespeicherter Betrieb bleibt erhalten.
- **Betrieb ändern:** In der Liste wählst du einen anderen Betrieb, solange keine Anlage zugeordnet und kein Rest zurückgenommen ist. Bei einem neuen Abzug muss außerdem das Abzugsjahr offen und dessen Anlage EÜR nicht abgegeben sein; er steht danach wieder unter **Zu prüfen**, und **Angaben ergänzen** prüft Gewinn, Bestand und Folgejahre des neuen Betriebs. Einen bereits erklärten Altbestand stellst du auf den Betrieb um, in dem du ihn erklärt hast; Haben prüft dann die Bestandsgrenze des neuen Betriebs.
- **Nutzung:** Nutzt ein anderer deiner Betriebe die Anlage zu mehr als 10 %, ist das schädlich, außer bei Vermietung (Rz. 45). Unschädlich ist es auch, wenn ein einheitliches Unternehmen nur aus steuerlichen Gründen in zwei Betriebe geteilt ist und du die Anlage höchstens zu 10 % privat nutzt (Rz. 46); dann müssen Gewinngrenze und Höchstbetrag auch für beide Betriebe zusammen eingehalten sein (Rz. 47). Haben prüft weder die Nutzung noch die gemeinsamen Grenzen; die Bestätigung beim Zuordnen weist darauf hin.

Bei einem Abgang vor Ende des Folgejahres verlangt Haben zuerst die Rücknahme der Zuordnung; steuerliche Ausnahmen für vorzeitige Abgänge klärst du außerhalb von Haben. Hebst du eine Zuordnung auf, ist der Betrag wieder frei; schon gebuchte AfA berichtigt Haben im Einzelunternehmen und in der GbR mit einer Differenzbuchung in den offenen Jahren, bei GmbH und UG ändert sich der steuerliche Abschreibungsplan.

## Sonder-AfA nach § 7g EStG

Auf der Seite einer begünstigten Anlage mit linearer oder degressiver AfA trägst du die Beträge für das Anschaffungsjahr und die vier Folgejahre ein. Bei einem positiven Betrag bestätigst du die Voraussetzungen nach [§ 7g EStG](https://www.gesetze-im-internet.de/estg/__7g.html).

Speichere die eingetragenen Jahresbeträge mit **Sonder-AfA speichern** und die übrigen Angaben mit **Speichern** am Ende der Karte. Änderst du das Anschaffungsjahr, speichere es zuerst. Haben zeigt dann die neuen Jahresfelder an.

- **Höchstbetrag:** Insgesamt sind höchstens 40 % der steuerlichen Anschaffungs- oder Herstellungskosten möglich. Eine Herabsetzung durch einen IAB mindert diese Bemessungsgrundlage. Für Anschaffungen vor 2024 gelten höchstens 20 % ([§ 52 Abs. 16 Satz 6 EStG](https://www.gesetze-im-internet.de/estg/__52.html), [BMF zum Wachstumschancengesetz](https://www.bundesfinanzministerium.de/Monatsberichte/Ausgabe/2024/04/Inhalte/Kapitel-3-Analysen/3-4-wachstumschancengesetz.html)).
- **Einzelunternehmen und GbR:** Haben bucht die Sonder-AfA separat und weist sie in EÜR, AVEÜR und im CSV-Anlagenverzeichnis aus.
- **GmbH und UG:** Haben erfasst sie nur im steuerlichen Abschreibungsplan; die Werte fließen in E-Bilanz, Körperschaft- und Gewerbesteuer ein.
- **Gesperrt** sind die Beträge für schon gebuchte Jahre und bei einem Abgang im Anschaffungs- oder Folgejahr.
- **Übernahme zum 1. Januar:** Du erfasst auch die bisher beanspruchten Jahresbeträge. Im Einzelunternehmen und in der GbR muss der Übernahmebuchwert zum steuerlichen Plan passen, bei GmbH und UG erfasst du den handelsrechtlichen.

Nach dem fünften Jahr verteilt Haben den Restwert linear über die Restnutzungsdauer ([§ 7a Abs. 9 EStG](https://www.gesetze-im-internet.de/estg/__7a.html)).

Eine degressive Anlage, deren Übernahmebuchwert bereits durch Sonder-AfA gemindert ist, lässt sich in der Erfassungsmaske derzeit nur linear übernehmen.

## Erinnerungswert

Mit **Erinnerungswert 1 € bis zum Abgang stehen lassen** schreibt Haben eine Anlage nur bis auf 1 € ab, wie es in der Bilanz nach HGB üblich ist, damit sie im Verzeichnis bleibt. Der Euro geht mit dem Abgang als Restbuchwert in den Aufwand.

- **Bei welcher AfA:** linear, degressiv und Elektro-AfA, nicht bei GWG, Sammelposten und Computern mit einjähriger Nutzungsdauer.
- **In der EÜR** heißt der Erinnerungswert 1 € weniger AfA im letzten Jahr und 1 € Restbuchwert beim Abgang; Haben schlägt ihn deshalb nicht von selbst vor.

## Anschaffung per Beleg

Beim Buchen eines Belegs mit der Kategorie **Anlagegut** bucht Haben den Nettobetrag auf das Anlagekonto statt in den Aufwand:

```
0320 Pkw                    36.000,00   an  1600 Verbindlichkeiten   42.840,00
1576 Vorsteuer 19 %          6.840,00
```

- **Vorsteuer:** zählt wie bei jedem Beleg in der Voranmeldung und, sobald bezahlt, in der EÜR. Der nicht abziehbare Teil gehört zu den Anschaffungskosten.
- **Kaufpreis:** ist keine Ausgabe; er wirkt nur über die AfA.
- **Innergemeinschaftlicher Erwerb:** Es gelten die [Grenzen der Belege aus dem Ausland](belege-ausland.md#grenzen).

Die Anlage übernimmt Datum und Betrag vom Beleg. Art und Anlagekonto stehen damit fest.

- **Bis zur ersten gebuchten AfA** kannst du auf der Seite der Anlage noch Abschreibung (außer GWG und Sammelposten), Nutzungsdauer, degressiven Satz und Erinnerungswert ändern; bei degressiver AfA nimmt Haben zuerst den Höchstsatz.
- **Verknüpft:** Von der Anlage führt ein Link zum Beleg und umgekehrt.

Gutschriften zu Anlagen, etwa ein nachträglicher Rabatt, werden nicht unterstützt.

<a id="übernahme-aus-lexoffice"></a>
## Übernahme aus einer anderen Buchhaltung

Aus Lexoffice und den meisten anderen Programmen kommt kein Anlagenverzeichnis über die Schnittstelle. Öffne es dort und trage je Anlage in Haben ein:

| Feld | Woher |
|---|---|
| Bezeichnung, Art, Abschreibung, Nutzungsdauer | wie in der bisherigen Buchhaltung |
| Anschaffungsdatum und Anschaffungskosten netto | aus dem Anlagenverzeichnis |
| Erster Tag in Haben | in der Regel der 01.01. des ersten Jahres, das du in Haben buchst; ein Monatserster oder der Anschaffungstag |
| Restbuchwert zum Vortag | Buchwert am Tag davor, beim 01.01. der 31.12. des Vorjahres laut bisheriger Buchhaltung |

Ab dem Monat des ersten Tages in Haben schreibt Haben den Restbuchwert über die restliche Nutzungsdauer ab. Beispiel: Ein Auto für 36.000 € vom März 2024 mit sechs Jahren Nutzungsdauer hat zum 01.01.2026 noch 50 Monate. Bei einem Restbuchwert von 25.000 € sind das 6.000 € im Jahr.

Voll abgeschriebene Anlagen, GWG aus Vorjahren und Computer mit einjähriger Nutzungsdauer musst du nicht übernehmen. Ausnahme: Fährst du einen solchen [Firmenwagen](#private-nutzung-von-firmenwagen) oder ein solches [Fahrrad](#private-nutzung-von-fahrrädern-und-e-bikes) weiter privat, übernimm die Anlage mit Restbuchwert 0 €, sonst fehlt die Privatnutzung.

**Wechsel unter dem Jahr:** Eine Anlage, die im Wechseljahr vor dem ersten Tag in Haben angeschafft wurde, steht samt Vorsteuer schon in der alten Buchhaltung. Buche sie nicht als Beleg, sondern übernimm sie einzeln, linear oder als GWG, mit dem Anschaffungstag als erstem Tag in Haben und den Anschaffungskosten als Restbuchwert; Haben schreibt dann ab dem Anschaffungsmonat ab. Der CSV-Import nimmt nur Anlagen vor seinem ersten Tag in Haben.

**Degressive und Elektro-AfA** übernimmt Haben nur zum 01.01. eines Jahres nach der Anschaffung und nur, wenn der Restbuchwert zum eigenen Plan passt (bis 1 € Rundung je Jahr).

- **Abweichender Restbuchwert:** Eine abweichende Zahl heißt meist, dass die bisherige Buchhaltung anders gerechnet oder schon zur linearen AfA gewechselt hat. Dann lehnt Haben ab und nennt den rechnerischen Wert; du übernimmst die Anlage linear mit Restbuchwert und Restnutzungsdauer, was rechtlich der Wechsel nach § 7 Abs. 3 EStG ist.
- **Schon gewechselt:** Hat die bisherige Buchhaltung schon gewechselt, trägst du beim linearen Übernehmen zusätzlich **Linear ab Jahr** ein.

Mehrere Anlagen übernimmst du unter **Einstellungen › Import** (**Was importieren?** „Anlagen“) aus einer Liste, mit denselben Regeln und einem ersten Tag in Haben für die ganze Datei ([CSV-Import](csv-import.md#anlagen)).

Solange nichts gebucht ist, lässt sich eine übernommene Anlage ändern und löschen. Mit der ersten AfA-Buchung bucht Haben auch die Eröffnung:

```
0320 Pkw   25.000,00   an  9000 Saldenvorträge Sachkonten   25.000,00   (zum ersten Tag in Haben)
```

## AfA buchen

**AfA … buchen** bucht für alle Anlagen die Abschreibung des Jahres, dazu die Privatnutzung [gemieteter und geleaster Fahrzeuge](#gemietete-und-geleaste-fahrzeuge). Das geht ab dem 1. Dezember des Jahres, für Vorjahre jederzeit. Frühere Jahre müssen zuerst gebucht sein. Die Rückfrage nennt die Zahl der Anlagen und die Summe der AfA. Denselben Knopf hat der Fehler zur fehlenden AfA auf der [Jahreserklärung](jahreserklaerung.md). Gebucht wird je Anlage zum 31.12., bei einem Abgang zum Abgangsdatum:

```
4832 Abschreibungen auf Kfz   6.000,00   an  0320 Pkw   6.000,00
```

Die Buchungen sind wie alle anderen sofort festgeschrieben. Danach ist die Anlage festgeschrieben und [versiegelt](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel); Bezeichnung und Notiz bleiben änderbar, ebenso für noch nicht gebuchte Jahre die Sonder-AfA, ein Abgang und bei degressiver AfA der Wechsel zur linearen.

## Abgang

Wird eine Anlage verkauft, entnommen oder verschrottet, trägst du auf der Seite der Anlage unter **Abgang** das Datum ein. Haben schreibt bis einschließlich des Abgangsmonats ab und bucht den verbleibenden Buchwert als Aufwand:

```
4832 Abschreibungen auf Kfz                    1.500,00   an  0320 Pkw   1.500,00
2310 Anlagenabgänge Sachanlagen
     (Restbuchwert bei Buchverlust)           16.500,00   an  0320 Pkw  16.500,00
```

Der Abgang lässt sich nur in ein Jahr legen, für das die AfA noch nicht gebucht ist; ist sie gebucht, sind Datum und Entnahme gesperrt.

### Verkauf

1. Den Verkaufserlös stellst du als [Rechnung](rechnungen-umsatzsteuer.md#verkauf-aus-dem-anlagevermögen) mit **Verkauf aus dem Anlagevermögen: Ja** und der Umsatzsteuer, die für den Verkauf gilt.
2. Den Abgang trägst du zusätzlich an der Anlage ein; die Rechnung kennt die Anlage nicht.

Haben bucht den Erlös auf „Erlöse aus Verkäufen Sachanlagevermögen … (bei Buchgewinn)“ (DATEV-Kontenrahmen 2026), Steuerschlüssel und Umsatzsteuer wie bei jeder Rechnung:

| Umsatzsteuer der Rechnung | SKR03 | SKR04 |
| --- | --- | --- |
| 19 % | 8820 | 4845 |
| Ausfuhr (§ 4 Nr. 1a UStG) | 8827 | 4844 |
| innergemeinschaftliche Lieferung (§ 4 Nr. 1b UStG) | 8828 | 4848 |
| Kleinunternehmer | 8829 | 4849 |
| 7 %, steuerfrei nach § 4 Nr. 2 bis 7 und Nr. 8 ff., § 13b, Drittland, nicht steuerbar | das Erlöskonto der Rechnung wie ohne das Feld | ebenso |

In der EÜR steht der Erlös mit der Zahlung in Zeile 19 „Veräußerung oder Entnahme von Anlagevermögen“, der Restbuchwert getrennt als Ausgabe ([amtliche Anleitung EÜR 2025, Zeile 19](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025)). Als Kleinunternehmer zählt er nicht in Zeile 12 und nicht im [Gesamtumsatz](auswertungen.md#gesamtumsatz-nach--19-ustg) ([§ 19 Abs. 2 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html)).

Die Konten „bei Buchgewinn“ nimmt Haben immer, weil die Rechnung den Restbuchwert nicht kennt; für die EÜR ist das gleich. Wer bilanziert und mit Verlust verkauft, lässt beim Abschluss auf die Konten „bei Buchverlust“ umbuchen (SKR03 8801, 8807, 8808, 8800; SKR04 6885, 6884, 6888, 6889).

### Entnahme

Im Einzelunternehmen und in der GbR; in GmbH und UG wäre es eine verdeckte Gewinnausschüttung, die Haben nicht abbildet. Nimmst du eine Anlage ins Privatvermögen, wählst du unter **Art des Abgangs** „Entnahme ins Privatvermögen“ und trägst ein:

| Feld | Bedeutung |
|---|---|
| Entnahmewert netto | Was der Gegenstand zum Zeitpunkt der Entnahme im Einkauf kosten würde ([§ 10 Abs. 4 Satz 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__10.html), UStAE 10.6 Abs. 1). Für die EÜR gilt der Teilwert ([§ 6 Abs. 1 Nr. 4 Satz 1 EStG](https://www.gesetze-im-internet.de/estg/__6.html)), bei gebrauchten beweglichen Gegenständen in der Regel derselbe Betrag. |
| Beim Kauf Vorsteuer gezogen | Auch bei teilweisem Abzug. Vorbelegt aus dem Anschaffungsbeleg, bei übernommenen Anlagen aus. |

Die **Umsatzsteuer** fällt im Monat der Entnahme an, bei Ist- und Soll-Versteuerung gleich ([§ 13 Abs. 1 Nr. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html): Sie entsteht mit Ablauf des Voranmeldungszeitraums, in dem entnommen wird):

| Beim Kauf | Voranmeldung |
|---|---|
| mit Vorsteuer, regelbesteuert | 19 % auf den Entnahmewert in Kz 81 ([§ 3 Abs. 1b Satz 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__3.html)) |
| mit Vorsteuer, als Kleinunternehmer (vor dem Wechsel gekauft) | ab 2025 Entnahmewert in Kz 48, steuerfrei nach § 19 Abs. 1 UStG ([Umsätze ohne Steuer](umsatzsteuer.md#umsätze-ohne-steuer-kz-21-41-43-45-und-48)); im [Gesamtumsatz](auswertungen.md#gesamtumsatz-nach--19-ustg) zählt er nicht (UStAE 19.2 Abs. 4) |
| ohne Vorsteuer | nicht steuerbar (§ 3 Abs. 1b Satz 2 UStG), keine Kennzahl |

In der **EÜR** steht der Entnahmewert als „Veräußerung oder Entnahme von Anlagevermögen“ (Zeile 19), die Umsatzsteuer darauf als „Umsatzsteuer auf unentgeltliche Wertabgaben“ (Zeile 17), der Restbuchwert wie bei jedem Abgang ([amtliche Anleitung EÜR 2025, Zeilen 17 und 19](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025)).

**Buchung:** Mit **AfA … buchen** bucht Haben zum Abgangsdatum zusätzlich die Entnahme auf „Erlöse aus Verkäufen Sachanlagevermögen“. Ist der Entnahmewert mindestens so hoch wie der Restbuchwert, ist es ein Buchgewinn, sonst ein Buchverlust; der Restbuchwert folgt derselben Unterscheidung. Beispiel mit 800 € Entnahmewert und 450 € Restbuchwert:

```
1800 Privatentnahmen                    952,00   an  8820 Erlöse aus Verkäufen
                                                          Sachanlagevermögen 19 % USt   800,00
                                                     1776 Umsatzsteuer 19 %             152,00
2315 Anlagenabgänge Sachanlagen
     (Restbuchwert bei Buchgewinn)      450,00   an  0490 Sonstige BGA                  450,00
```

| | SKR03 Erlös / Restbuchwert | SKR04 Erlös / Restbuchwert |
|---|---|---|
| mit Umsatzsteuer, Buchgewinn | 8820 / 2315 | 4845 / 4855 |
| mit Umsatzsteuer, Buchverlust | 8801 / 2310 | 6885 / 6895 |
| ohne Umsatzsteuer (Kleinunternehmer oder ohne Vorsteuer beim Kauf), Buchgewinn | 8829 / 2315 | 4849 / 4855 |
| ohne Umsatzsteuer, Buchverlust | 8800 / 2310 | 6889 / 6895 |

## Private Nutzung von Firmenwagen

Fährt der Gesellschafter einen Wagen der GmbH oder UG privat, ist das Arbeitslohn (Sachbezug) in der Lohnabrechnung; in GmbH und UG fehlt das Feld deshalb.

Nutzt du das Fahrzeug zu mehr als 50 % betrieblich und führst kein Fahrtenbuch, rechnet Haben die private Nutzung nach der Listenpreismethode ([§ 6 Abs. 1 Nr. 4 EStG](https://www.gesetze-im-internet.de/estg/__6.html)). Hake auf der Seite der Anlage **Auch privat genutzt** an. Sobald du den Bruttolistenpreis einträgst, siehst du die monatliche Entnahme und gegebenenfalls die Umsatzsteuer.

| Feld | Bedeutung |
|---|---|
| Bruttolistenpreis | Inländischer Listenpreis bei Erstzulassung inklusive Sonderausstattung und Umsatzsteuer, nicht der Kaufpreis. Haben rundet auf volle 100 € ab, für die Entnahme bei 0,5 % und 0,25 % erst nach dem Halbieren bzw. Vierteln, mit [Batterieabschlag](#batterieabschlag) erst nach dem Abzug. |
| Antrieb | Verbrenner, Plug-in-Hybrid oder Elektro |
| Satz je Monat | Haben schlägt den Satz nach Antrieb, Bruttolistenpreis und Anschaffungsdatum vor. |
| Batteriekapazität (kWh) | Nur wo der [Batterieabschlag](#batterieabschlag) gilt: Feld 22 der Zulassungsbescheinigung Teil 1. Leer, wenn der Listenpreis die Batterie nicht enthält. |
| Jahr der Erstzulassung | Mit der Kapazität; beim Neuwagen das Jahr der Anschaffung (vorbelegt), beim Gebrauchtwagen das der ersten Zulassung. |
| Umsatzsteuer auf die Privatnutzung | Aus, wenn du beim Kauf keine Vorsteuer gezogen hast. Als Kleinunternehmer immer aus. |

| Antrieb | Satz |
|---|---|
| Verbrenner | 1 % |
| Plug-in-Hybrid, begünstigt | 0,5 % |
| Plug-in-Hybrid, nicht begünstigt | 1 % |
| Elektro, vor 2019 angeschafft | 1 % |
| Elektro, 2019 bis 2030 angeschafft, bis zur Preisgrenze | 2019 noch 0,5 %, ab 2020 0,25 % |
| Elektro, 2019 bis 2030 angeschafft, über der Preisgrenze | 0,5 % |

Die Preisgrenze gilt für den ungerundeten Bruttolistenpreis. Sie liegt bei 60.000 € für Anschaffungen bis Ende 2023, 70.000 € von Januar 2024 bis Juni 2025 und 100.000 € ab Juli 2025 ([§ 52 Abs. 12 Satz 4 bis 6 EStG](https://www.gesetze-im-internet.de/estg/__52.html)).

- **Reine Elektroautos** prüft Haben bei Anschaffung bis Ende 2030. Passt der Satz nicht, nennt Haben beim Speichern der Anlage den zulässigen Satz. Bei bestehenden Anlagen geschieht das erst beim nächsten Speichern und nur, solange die Privatnutzung änderbar ist. Gebuchte Jahre bleiben unverändert.
- **Bei einer Anlage aus einem Beleg** zählt für Satz und Batterieabschlag das Lieferdatum ([§ 9a EStDV](https://www.gesetze-im-internet.de/estdv_1955/__9a.html)). Hast du im Beleg kein Leistungsdatum erfasst, verwendet Haben den Buchungstag der Anlage.
- **Übergang 2019/2020** für Elektroautos bis 60.000 € Listenpreis, die du 2019 angeschafft hast. Bei Abgang noch 2019 schlägt Haben 0,5 % vor. Erfasst du beide Zeiträume in Haben, schlägt Haben 0,25 % vor und lehnt nur 1 % ab. Der gespeicherte Satz wechselt nicht automatisch zum Jahreswechsel.
- **Bei Plug-in-Hybriden** prüfst du selbst, ob [CO₂-Ausstoß oder Reichweite für die Begünstigung ausreichen](https://www.gesetze-im-internet.de/estg/__6.html). Sonst stellst du den Satz auf 1 %. Für Anschaffungen vor 2019 schlägt Haben 1 % vor.

Für Anschaffungen ab 2031 schlägt Haben nach derzeitigem Recht auch bei Elektroautos und Plug-in-Hybriden 1 % vor ([§ 6 Abs. 1 Nr. 4 Satz 2 EStG](https://www.gesetze-im-internet.de/estg/__6.html)).

Weicht der Satz vom Vorschlag ab, erklärt ein Hinweis am Feld den Grund, etwa „Für einen Verbrenner gilt 1 %.“ Er zeigt auch, wann bei 1 % ein [Batterieabschlag](#batterieabschlag) möglich ist oder durch ein geändertes Anschaffungsdatum entfällt.

Die Pauschale fällt in jedem Monat ab der Anschaffung bzw. dem ersten Tag in Haben an, bis einschließlich des Abgangsmonats. Beispiel Elektroauto mit 58.990 € Listenpreis: Ein Viertel sind 14.747,50 €, abgerundet 14.700 €, davon 1 % sind 147,00 € Entnahme im Monat ([BMF-Schreiben vom 05.11.2021](https://amtliche-handbuecher.bundesfinanzministerium.de/lsth/2026/B-Anhaenge/Anhang-24/IV/IV-6/inhalt.html), Rdnr. 12).

**Umsatzsteuer:** Die Privatnutzung ist eine unentgeltliche Wertabgabe.

- **Bemessung:** 1 % des vollen Listenpreises abzüglich 20 % für Kosten ohne Vorsteuer, auch bei Elektroautos; die Ermäßigung gilt nur für die Einkommensteuer. Im Beispiel 471,20 € Bemessung und 89,53 € Umsatzsteuer im Monat.
- **Voranmeldung:** Die unentgeltliche Wertabgabe steht in der [Voranmeldung](umsatzsteuer.md) unter Kz 81 als „Privatnutzung“, auch bei Ist-Versteuerung im Monat der Nutzung.
- **Als Kleinunternehmer** meldet Haben die Privatnutzung nicht, auch wenn du den Wagen vor dem Wechsel mit Vorsteuer gekauft hast. Steuerbar ist sie dann weiter und zählt zum Gesamtumsatz ([§ 3 Abs. 9a Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__3.html), [§ 19 Abs. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html)); die Pauschale passt aber nicht, weil du keine Vorsteuer mehr ziehst (UStAE 15.23 Abs. 5). Ermittle den Wert mit deiner Steuerberatung und trag ihn unter [Werte von Hand ändern](umsatzsteuer.md#werte-von-hand-ändern) in Kz 48 ein; im [Gesamtumsatz](auswertungen.md#gesamtumsatz-nach--19-ustg) lässt er sich nicht ergänzen.

**EÜR:** Die Entnahme steht als „Private Kfz-Nutzung“ in den Einnahmen, die Umsatzsteuer darauf als „Umsatzsteuer auf unentgeltliche Wertabgaben“.

**Buchung:** Mit **AfA … buchen** zum Jahresende bucht Haben je Monat zum Monatsende:

```
1800 Privatentnahmen   236,53   an  8921 Kfz-Nutzung 19 % USt    147,00
                                    1776 Umsatzsteuer 19 %         89,53
```

Liegt die Entnahme über der Bemessung, etwa bei Verbrennern, geht sie bis zur Höhe der Bemessung auf 8921 (SKR04 4645), der Rest ohne Umsatzsteuer auf 8924 (SKR04 4639). Die Kennzahl 81 rechnet Haben aus der Bemessung, nicht aus dem Erlöskonto.

Ist schon gebucht, lässt sich die Privatnutzung nicht mehr ändern. Die Seite der Anlage nennt dann die eingetragenen Werte und was sich daraus nach heutiger Rechnung je Monat ergibt. Anlagenverzeichnis, EÜR und Abgleich zeigen für gebuchte Jahre die gebuchten Beträge, auch wenn Haben heute anders rechnet.

### Batterieabschlag

Elektroautos, die vor 2019 angeschafft wurden, und Plug-in-Hybride, die vor 2023 angeschafft wurden, mindern mit 1 % den Listenpreis für die Entnahme um die Kosten der Batterie ([§ 6 Abs. 1 Nr. 4 Satz 2 Nr. 1 EStG](https://www.gesetze-im-internet.de/estg/__6.html), [BMF-Schreiben vom 05.11.2021](https://amtliche-handbuecher.bundesfinanzministerium.de/lsth/2026/B-Anhaenge/Anhang-24/IV/IV-6/inhalt.html), Rdnr. 7 bis 10). Ein Elektroauto, angeschafft 2019 bis 2022, bekommt immer einen Bruchteil (Nr. 2 bis 4, Rdnr. 11) und damit keinen Abschlag. Je kWh zieht Haben einen Betrag nach dem Jahr der Anschaffung ab, beim Gebrauchtwagen nach dem der Erstzulassung, gedeckelt:

| Jahr | je kWh | höchstens |
|---|---|---|
| 2013 und früher | 500 € | 10.000 € |
| 2014 | 450 € | 9.500 € |
| 2015 | 400 € | 9.000 € |
| 2016 | 350 € | 8.500 € |
| 2017 | 300 € | 8.000 € |
| 2018 | 250 € | 7.500 € |
| 2019 | 200 € | 7.000 € |
| 2020 | 150 € | 6.500 € |
| 2021 | 100 € | 6.000 € |
| 2022 | 50 € | 5.500 € |

Beispiel Elektroauto von 2018 mit 25,4 kWh und 45.000 € Listenpreis: 45.000 € − 6.350 € = 38.650 €, abgerundet 38.600 €, davon 1 % sind 386,00 € Entnahme im Monat statt 450,00 €. Die Umsatzsteuer rechnet weiter mit dem vollen Listenpreis, hier 360,00 € Bemessung (UStAE 15.23 Abs. 5 Satz 4 Nr. 1 Buchst. a Satz 2).

Mietest du die Batterie separat, trag den Listenpreis ohne Batterie ein und lass die Kapazität leer (Rdnr. 9). Gibt es dasselbe Auto auch mit Batterie zu kaufen, erlaubt Rdnr. 10 für die Entnahme den Vergleichspreis mit Batterie samt Abschlag. Haben verwendet einen gemeinsamen Listenpreis. Bei eingeschalteter Umsatzsteuer kann ein höherer Vergleichspreis auch deren Bemessung erhöhen. Klär diesen Fall mit deiner Steuerberatung.

Trag die Kapazität ein, bevor du in Haben für das Fahrzeug erstmals AfA oder Privatnutzung buchst, auch bei [voll abgeschriebenen Fahrzeugen](#übernahme-aus-einer-anderen-buchhaltung). Fehlt die Kapazität dann, kannst du sie nicht mehr nachtragen und Haben rechnet weiter ohne Abschlag. Wie du gebuchte und künftige Jahre berichtigst, klärst du mit deiner Steuerberatung.

## Gemietete und geleaste Fahrzeuge

Die Listenpreismethode gilt auch für ein Fahrzeug, das du mietest oder least und zu mehr als 50 % betrieblich fährst (BMF-Schreiben vom 18.11.2009, BStBl I S. 1326, Rz. 1). Es steht nicht im Anlagenverzeichnis; im Einzelunternehmen und in der GbR erfasst du es unter **Anlagen › Gemietete und geleaste Fahrzeuge › Fahrzeug erfassen**:

| Feld | Bedeutung |
|---|---|
| Leasing ab | Erster Tag der Nutzung, auch bei Miete. Danach richtet sich der Vorschlag für den Satz: Bei Leasing zählt der Beginn, nicht die Erstzulassung (BMF-Schreiben vom 05.11.2021, BStBl I S. 2205, Rdnr. 21). |
| Leasing bis | Leer, solange du es nutzt |
| In Haben ab | Leer, wenn Haben ab **Leasing ab** rechnen soll. Lief das Leasing schon vor deinem ersten Jahr in Haben oder hast du die Privatnutzung bisher selbst als [freie Buchung](buchhaltung.md#manuelle-und-freie-buchungen) gebucht: der Monatserste, ab dem Haben rechnet. Ohne das Feld verlangt Haben beim Buchen erst die Jahre davor, und von Hand Gebuchtes zählt doppelt. Der Satz bleibt nach **Leasing ab**. |
| Bruttolistenpreis, Antrieb, Satz je Monat | Wie beim [Firmenwagen](#private-nutzung-von-firmenwagen). Bei Miete und Leasing nennt der Hinweis am Satz nur die Bedingung für Plug-in-Hybride. |
| Umsatzsteuer auf die Privatnutzung | An, wenn du die Vorsteuer aus Raten und laufenden Kosten voll ziehst (UStAE 15.23 Abs. 7 Satz 4). Teilst du sie nach der Nutzung auf, fällt keine Umsatzsteuer an: dann aus (Satz 3). Als Kleinunternehmer gilt die Wahl für Monate mit [Regelbesteuerung](einrichtung.md#wechsel-zur-regelbesteuerung). |

- **Rechnung:** Entnahme, Umsatzsteuer, Kz 81, EÜR und [BWA](bwa.md#abschreibungen) wie beim Firmenwagen. Der erste und der letzte Monat zählen voll.
- **Als Kleinunternehmer** rechnet Haben ohne Umsatzsteuer: Ohne Vorsteuer aus den Raten ist die Privatnutzung nicht steuerbar (UStAE 3.4 Abs. 2 Satz 1); anders als beim gekauften Firmenwagen trägst du nichts in Kz 48 ein.
- **Buchung:** unter **Anlagen** mit **AfA und Privatnutzung … buchen**, ohne offene AfA mit **Privatnutzung … buchen**. Gebucht wird je Monat zum Monatsende wie beim Firmenwagen.
- **Nach der ersten Buchung** stehen Listenpreis, Antrieb, Satz, Umsatzsteuer, Beginn und **In Haben ab** fest; **Leasing bis** lässt sich nur noch in ein Jahr legen, das nicht gebucht ist. Löschen geht nur ohne Buchung.
- **Leasingraten und laufende Kosten** buchst du weiter als Beleg (etwa „Kfz: Leasing“), ohne Privatanteil: Die Privatnutzung steckt schon in der Entnahme. Teilst du die Vorsteuer auf, trägst du an diesen Belegen den betrieblichen Anteil unter **Abziehbare Vorsteuer in %** ein ([Anteiliger Vorsteuerabzug](belege.md#anteiliger-vorsteuerabzug)).

Im [Jahresexport](exporte.md#jahresexport) liegt `anlagen/fahrzeuge.csv`.

## Private Nutzung von Fahrrädern und E-Bikes

Fährst du ein Fahrrad oder E-Bike des Betriebs zu mehr als 50 % betrieblich und auch privat, hakst du auf der Seite der Anlage (Art **Sonstige Transportmittel**) **Fahrrad oder E-Bike, auch privat genutzt** an. Das gilt für Räder ohne Kennzeichen-, Versicherungs- und Führerscheinpflicht ([UStAE 15.24 Abs. 1](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-15/ae-15-24.html)); ein S-Pedelec ist ein Fahrzeug wie ein [Firmenwagen](#private-nutzung-von-firmenwagen). Wie dort fehlt das Häkchen in GmbH und UG.

| Feld | Bedeutung |
|---|---|
| Unverbindliche Preisempfehlung | Preisempfehlung des Herstellers bei Inbetriebnahme inklusive Umsatzsteuer, nicht der Kaufpreis, auf volle 100 € abgerundet. So gilt es für Fahrräder an Arbeitnehmer (UStAE 15.24 Abs. 3 Satz 3); Haben wendet es auf dich entsprechend an. |
| Umsatzsteuer auf die Privatnutzung | Wie beim [Firmenwagen](#private-nutzung-von-firmenwagen), samt dem Hinweis für Kleinunternehmer: aus ohne Vorsteuer beim Kauf, als Kleinunternehmer immer aus. |
| 20 % Abschlag für Kosten ohne Vorsteuer | Vereinfachung für Kosten wie die Versicherung; du kannst sie abwählen. |

- **Einkommensteuer:** Die private Nutzung bleibt außer Ansatz ([§ 6 Abs. 1 Nr. 4 Satz 6 EStG](https://www.gesetze-im-internet.de/estg/__6.html), bis Ende 2030 nach [§ 52 Abs. 12 EStG](https://www.gesetze-im-internet.de/estg/__52.html)), also keine Entnahme und keine „Private Kfz-Nutzung“ in der EÜR.
- **Umsatzsteuer:** Die Privatnutzung ist trotzdem eine unentgeltliche Wertabgabe. Haben rechnet sie nach der 1-%-Regelung, ein Fahrtenbuch gibt es für Fahrräder nicht (UStAE 15.24 Abs. 2): 1 % der Preisempfehlung, mit Abschlag abzüglich 20 %, darauf 19 % Umsatzsteuer. Beispiel mit 4.080 €: 32 € Bemessung und 6,08 € Umsatzsteuer im Monat, ohne Abschlag 40 € und 7,60 €.
- **Voranmeldung und EÜR:** wie beim Firmenwagen, Kz 81 als „Privatnutzung“ und „Umsatzsteuer auf unentgeltliche Wertabgaben“.
- **Buchung:** Mit **AfA … buchen** je Monat `1800 Privatentnahmen an 1776 Umsatzsteuer 19 %` (SKR04 2100 an 3806), auch in einem Jahr ohne AfA, etwa nach dem Ende der Abschreibung.
- **Bis 50 % betrieblich:** Die Pauschale gilt nicht, und das Häkchen bleibt aus. Den privaten Anteil schätzt du aus den Kosten mit Vorsteuer (UStAE 15.23 Abs. 5 Satz 4 Nr. 2 und 3). Eine [freie Buchung](buchhaltung.md#manuelle-und-freie-buchungen) mit Umsatzsteuer zählt in der EÜR als Einnahme, obwohl die Nutzung dort außer Ansatz bleibt: Wert, Voranmeldung und EÜR klärst du mit der Steuerberatung.

Ist schon gebucht, gilt dasselbe wie beim [Firmenwagen](#private-nutzung-von-firmenwagen).

## In der EÜR

Die [EÜR](auswertungen.md) bekommt je nach Bedarf die Zeilen **AfA auf bewegliche Wirtschaftsgüter**, **Sonderabschreibungen nach § 7g EStG**, **Sofortabschreibung geringwertiger Wirtschaftsgüter**, **Auflösung Sammelposten** und **Restbuchwert ausgeschiedener Anlagegüter**, bei einem [Verkauf](#verkauf) oder einer [Entnahme](#entnahme) dazu **Veräußerung oder Entnahme von Anlagevermögen**.

- **Vor der AfA-Buchung:** Solange die AfA des Jahres nicht gebucht ist, kommen die Werte aus dem Abschreibungsplan, der Verkaufserlös aus der Rechnung; AfA und Privatnutzung, die ohne Anlage bzw. Fahrzeug gebucht oder übernommen sind, zählen dazu.
- **Danach** kommen sie aus dem Journal ([EÜR nach Zufluss und Abfluss](auswertungen.md#eür-nach-zufluss-und-abfluss)); der [Abgleich](buchhaltung.md#abgleich-im-journal) prüft, dass gebuchte AfA und Plan übereinstimmen.

Im [Jahresexport](exporte.md#jahresexport) liegt das Anlagenverzeichnis als `anlagen/anlagenverzeichnis.csv`.
Ein eigenes Programm liest das Anlagenverzeichnis über die [REST-API](api.md#anlagen).

## Grenzen

- Nur bewegliche Wirtschaftsgüter, keine Gebäude und keine immateriellen Wirtschaftsgüter außer Software.
- Lineare und degressive AfA, die Staffel für Elektrofahrzeuge, GWG und Sammelposten. Leistungs-AfA und Absetzungen für außergewöhnliche Abnutzung sind nicht verfügbar.
- Degressive AfA nur für Anschaffungen ab 2020 in den oben genannten Zeiträumen; ältere degressive Anlagen übernimmst du linear mit Restbuchwert.
- Private Kfz-Nutzung nur nach der Listenpreismethode: kein Fahrtenbuch, keine Fahrten zwischen Wohnung und Betriebsstätte (0,03 %) und keine Kostendeckelung.
- Privatnutzung nur für Fahrzeuge, auch gemietete oder geleaste, und für Fahrräder und E-Bikes im Anlagenverzeichnis, beim Fahrrad nur nach der 1-%-Regelung; für Anhänger, Boote und andere Transportmittel rechnet Haben keine. Ein gemietetes oder geleastes Fahrrad gehört nicht unter [Gemietete und geleaste Fahrzeuge](#gemietete-und-geleaste-fahrzeuge): Dort rechnet Haben eine Entnahme wie beim Firmenwagen, die es beim [Fahrrad](#private-nutzung-von-fahrrädern-und-e-bikes) nicht gibt.
- Wechselst du im Monat das Fahrzeug, rechnet Haben den Monat für beide voll; anzusetzen ist nur der Listenpreis des Fahrzeugs, das du in dem Monat an mehr Tagen genutzt hast (BMF-Schreiben vom 18.11.2009, Rz. 9). Ist das Fahrzeug, das in dem Monat nicht zählt, gemietet oder geleast: Endet es, lass es im Monat davor enden; beginnt es, trag als **In Haben ab** den Ersten des folgenden Monats ein. Liegt der Monat davor in einem gebuchten Jahr oder sind beide Fahrzeuge eigene, klärst du den Monat mit der Steuerberatung.
- Den [Batterieabschlag](#batterieabschlag) rechnet Haben nur für Fahrzeuge im Anlagenverzeichnis. Für Miete und Leasing gelten dieselben Voraussetzungen, wobei statt der Anschaffung der Vertragsbeginn zählt (BMF-Schreiben vom 05.11.2021, Rdnr. 7, 11 und 21). Klär die Entnahme dann mit deiner Steuerberatung. `anlagen/anlagenverzeichnis.csv` im Jahresexport nennt ihn nicht, nur die geminderte Entnahme.
- Gebuchte AfA lässt sich nicht stornieren.
- Eine Entnahme versteuert Haben immer mit 19 % und mit einem Wert für Umsatzsteuer und EÜR. Gilt für den Gegenstand der ermäßigte Satz ([§ 12 Abs. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__12.html)) oder war nur ein später eingebauter Bestandteil mit Vorsteuer belastet (dann zählt nur dessen Restwert, UStAE 10.6 Abs. 2), klärst du die Werte mit der Steuerberatung.
- Kontenzuordnung vor dem Echtbetrieb mit dem Steuerberater abgleichen.
