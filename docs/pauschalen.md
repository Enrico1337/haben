---
title: "Pauschalen ohne Beleg: Homeoffice, Arbeitszimmer, Fahrten, Verpflegung"
description: >-
  Betriebsausgaben ohne Rechnung buchen: Homeoffice-Tagespauschale, Jahrespauschale fürs Arbeitszimmer,
  Fahrten mit dem eigenen Fahrzeug, Verpflegungsmehraufwand und Entfernungspauschale.
---

# Pauschalen ohne Beleg

Unter **Pauschalen** trägst du Betriebsausgaben ein, für die es keine Rechnung gibt:

- Homeoffice-Tage,
- die Jahrespauschale für ein häusliches Arbeitszimmer,
- Fahrten mit dem eigenen Fahrzeug,
- Verpflegungsmehraufwand auf Geschäftsreisen,
- Wege zwischen Wohnung und Betriebsstätte (Entfernungspauschale).

Pauschalen gibt es nur im Einzelunternehmen; bei einer GbR, GmbH oder UG fehlen sie im Menü (siehe [Rechtsform](einrichtung.md#rechtsform-einzelunternehmen-gmbh-oder-ug)). Haben bucht jede Pauschale sofort als Ausgabe an Privateinlage, weil du sie privat getragen hast. Ein „Bezahlt am“ gibt es nur an privat bezahlten Belegen ([Belege bezahlen](belege-bezahlen.md#bezahlung)). In der [Anlage EÜR](jahreserklaerung.md) landet sie in der passenden Zeile.

Halte fest, wann du wo warst, zum Beispiel im Kalender oder in einer Fahrtenliste. Das Finanzamt kann danach fragen. Die Eingabe in Haben ist der Eigenbeleg.

## Homeoffice-Tagespauschale

| Jahr | je Tag | höchstens | Welche Tage zählen | Quelle |
|---|---|---|---|---|
| ab 2023 | 6 € | 210 Tage, 1.260 € | Tage, an denen du überwiegend in der Wohnung gearbeitet und keine erste Tätigkeitsstätte aufgesucht hast | § 4 Abs. 5 Satz 1 Nr. 6c EStG |
| 2020 bis 2022 | 5 € | 120 Tage, 600 € | Tage, an denen du ausschließlich in der Wohnung gearbeitet und keine Betätigungsstätte außerhalb aufgesucht hast | § 4 Abs. 5 Satz 1 Nr. 6b Satz 4 EStG in der Fassung des JStG 2020, nach § 52 Abs. 6 EStG für 2020 bis 2022 |

- Ab 2023 zählt ein Tag auch dann, wenn du auswärts oder an der ersten Tätigkeitsstätte gearbeitet hast, sofern dir dauerhaft kein anderer Arbeitsplatz zur Verfügung steht (Nr. 6c Satz 2).
- Du trägst die Tage je Monat ein. Haben bucht sie zum Monatsletzten.
- Arbeitest du in einem Monat für mehrere Betriebe, teile die Tage auf: ein Eintrag je Betrieb mit einer KOST1 dieses [Betriebs](buchhaltung.md#mehrere-betriebe). Einen Tag, an dem du für mehrere gearbeitet hast, trägst du nur bei einem ein: Die Pauschale gilt je Kalendertag einmal, auch bei mehreren Tätigkeiten ([BMF-Schreiben vom 15.8.2023, Rn. 29](https://lsth.bundesfinanzministerium.de/lsth/2026/B-Anhaenge/Anhang-19/I/anhang-19-I.html)). Verzichtest du auf die Aufteilung, ordne alle Tage einem Betrieb zu, für den die Voraussetzungen vorliegen.
- Haben lässt über alle Einträge nicht mehr Tage zu, als der Monat hat, und nicht mehr, als im Jahr erlaubt sind. Ob du denselben Tag bei zwei Betrieben einträgst, prüft Haben nicht.
- Konto: SKR03 4287, SKR04 6347 („Tagespauschale für die Tätigkeit in der häuslichen Wohnung“). Für Buchungsjahre bis 2024 steht sie auf 4288 bzw. 6348, ab Buchungsjahr 2025 auf 4287 bzw. 6347, weil DATEV das Konto der Tagespauschale erst ab 2025 führt. Versionen bis einschließlich 0.15.1 buchten auch 2025 und 2026 dorthin. Seit #2391 gehört 4288 dem Arbeitszimmer; alte Buchungen bleiben, wo sie sind, und zählen weiter als Tagespauschale, weil ihre Herkunft das entscheidet.
- Anlage EÜR: Zeile „Tagespauschale“ (Kennzahl E6006405) ab 2024; für 2023 steht sie in E6003101, siehe den 2023-Fall beim Arbeitszimmer.

## Arbeitszimmer-Jahrespauschale

| Jahr | im Jahr | Kürzung | Welche Monate zählen | Quelle |
|---|---|---|---|---|
| ab 2023 | 1.260 € | 105 € je vollem Kalendermonat ohne Mittelpunkt | Monate, in denen das Arbeitszimmer den Mittelpunkt deiner gesamten betrieblichen Tätigkeit bildet | § 4 Abs. 5 Satz 1 Nr. 6b EStG |

- Du wählst die Monate mit Mittelpunkt einzeln aus, nicht Tage: Die Pauschale gilt fürs Jahr und wird einmal gebucht. Bei 12 Monaten sind es 1.260 €, bei 11 Monaten 1.155 €. Die Monate selbst sind nötig, weil sie bestimmen, für welchen Zeitraum die Tagespauschale ausfällt.
- Buchen kannst du sie ab dem 31.12. des Jahres; Haben bucht sie auf diesen Tag. Vorher steht nicht fest, in wie vielen vollen Monaten der Mittelpunkt fehlte (Nr. 6b Satz 4).
- Konto: SKR03 4288, SKR04 6348 („Aufwendungen für ein häusliches Arbeitszimmer (abziehbarer Anteil)“).
- Anlage EÜR: Zeile „Aufwendungen für ein häusliches Arbeitszimmer“ (Kennzahl E6003101). Für 2023 gilt der Altfall: Der Vordruck hatte kein eigenes Feld für die Tagespauschale, deshalb trägt E6003101 dort das Arbeitszimmer und, was von der Tagespauschale nach dem Ausschluss bleibt.
- Wer die tatsächlichen Kosten ansetzt, nimmt diese Pauschale nicht: Nr. 6b Satz 3 stellt beides gegeneinander.
- Haben bucht die Jahrespauschale ganz bei einem Betrieb: Wähle bei der Buchung dessen Kostenstelle. Grundsätzlich ist sie nach dem Nutzungsumfang auf die Tätigkeiten aufzuteilen. Das BMF-Schreiben vom 15.8.2023 beanstandet aber nicht, wenn du sie insgesamt einer Tätigkeit zuordnest (Rn. 17 Satz 3), und schließt eine Vervielfachung aus (Rn. 18). Eine Aufteilung nach dem Nutzungsumfang kennt Haben nicht.
- Die Jahrespauschale eines Betriebs schließt in ihren Monaten die Tagespauschale aller Betriebe aus: Die Jahrespauschale ist personenbezogen ([BMF-Schreiben vom 15.8.2023, Rn. 1 und 20](https://lsth.bundesfinanzministerium.de/lsth/2026/B-Anhaenge/Anhang-19/I/anhang-19-I.html)), und Nr. 6c Satz 3 schließt die Tagespauschale für die Zeiträume aus, für die sie abgezogen wird (Rn. 39), nicht nur für eine Tätigkeit.

Arbeitszimmer und Homeoffice-Tagespauschale schließen sich aus, aber nur für dieselben Monate: Nr. 6c Satz 3 EStG sagt „soweit". Das BMF-Schreiben vom 15.8.2023 grenzt den Ausschluss in Rn. 39 auf die Zeiträume ab, für die Nr. 6b abgezogen wird, und rechnet in Rn. 21 vor (7/12 = 735 € zuzüglich Tagespauschale für die übrigen Monate). Beides darf gebucht sein; in die Anlage EÜR geht das Arbeitszimmer, und von der Tagespauschale fallen nur die Monate weg, in denen du den Mittelpunkt hattest. Die übrigen Monate bleiben. Die Jahreserklärung nennt dir die betroffenen Monate und den Betrag.

Tatsächliche Kosten auf der Kategorie Arbeitszimmer und die Jahrespauschale im selben Jahr gehen nicht zusammen: Nr. 6b Satz 3 gibt die Pauschale nur anstelle der Aufwendungen, und die Anleitung zur Anlage EÜR führt die Aufwendungen dann als nicht abziehbar (2025 Zeile 65, für 2023 Zeile 63). Diesen Ausweis kann Haben noch nicht; die Jahreserklärung sperrt deshalb die Übermittlung, bis du eine der beiden Buchungen aufhebst. Auch eine Erstattung auf der Kategorie, etwa aus der Nebenkostenabrechnung, sperrt.

Beide Ansichten nennen dieselbe Zahl: In der eingeklappten Liste der Anlage EÜR steht die Tagespauschale nach dem Ausschluss, bei vollem Ausschluss fehlt die Zeile ganz, und für 2023 steht sie wie das Arbeitszimmer in E6003101 — so, wie sie übermittelt wird. Die Karte **Zusammen** auf der Seite Pauschalen nennt denselben einkommenswirksamen Betrag der Pauschalen; die gebuchte Pauschale und der ausgeschlossene Anteil stehen dort beschriftet daneben, und der Hinweis nennt die Monate dazu. Die Summenzeile **Summe Betriebsausgaben** der Anlage EÜR trägt dagegen alle Ausgaben des Jahres: Sie stimmt mit der Karte überein, solange neben den Pauschalen keine weitere Ausgabe gebucht ist.

Liegen auf der Kategorie Arbeitszimmer Belege und daneben eine Tagespauschale, aber keine Jahrespauschale, bleibt beides in der Summe: Ein Beleg trägt keinen Zeitraum, deshalb kann Haben die Monate nicht vergleichen und nimmt nichts heraus. Die Jahreserklärung sagt das als Hinweis und sperrt die Übermittlung nicht.

### Jahresaufstellung für den Steuerberater

In der Jahreserklärung steht an der Anlage EÜR der Abruf **Jahresaufstellung des Arbeitszimmers (PDF)**. Mit datierten Zeilen im Jahr kommt das Blatt als kompakte 3-Seiten-Form: Seite 1 trägt unter der Überschrift **Steuerpflichtiger** (Firmenname) und **Anschrift des Betriebs** (aus `company.strasse`, `company.plz`, `company.ort`, leere Teile entfallen), die Kopfzeile mit Zeitraum, Quelldokumenten, Buchungsvorgängen und Buchungspositionen, den betrieblichen Anteil netto mit Fläche und Flächenanteil, die gewählte Abzugsmethode, Konto und Kennzahl der Anlage EÜR, die Jahresübersicht nach Kostenart, die Zeile zu E6003101, den USt-Hinweis, das Belegverzeichnis und den Umfang der Aufstellung.

Die **Jahresübersicht** sortiert sachlich nach Kostenart: Miete, Betriebskosten und Heizung, Gutschrift Betriebskosten und Heizung, Nachzahlung Betriebskosten und Heizung, Strom (Abschlag, Nachzahlung, Gutschrift), Wasser (Frischwasser, Gutschrift Frischwasser, Abwasser, Gutschrift Abwasser), danach die übrigen alphabetisch. Die Summenzeile bleibt unten.

Danach folgen je eine Seite für Januar bis Juni und Juli bis Dezember mit den Zeilen je Monat, Monatssummen und der „Summe Halbjahr“; reicht Seite 1 nicht, läuft das Verzeichnis auf die nächste Seite und die Halbjahre rücken nach.

Ein Jahr nur mit Pauschale oder nur mit Belegen ohne Zahlung hat keine datierten Zeilen: Dann fehlen die beiden Halbjahresseiten, der Block „Betrieblicher Anteil netto“, die Jahresübersicht, die Zeile zu E6003101 und der USt-Hinweis, und die Kontenzeile lautet nur „Anlage EÜR E6003101“ ohne Kontonummer. Bei reiner Pauschale fehlt auch das Belegverzeichnis.

Belege ohne Zahlung stehen am Ende in einer eigenen Tabelle „Ohne Zahlung“, erste Spalte „–“. Es rechnet nichts nach: Die Jahrespauschale steht erst dann auf dem Blatt, wenn sie gebucht ist, und wird nie zu den tatsächlichen Kosten addiert — in E6003101 gehört nur eines von beidem.

Die **Kopfzeile** nennt den Zeitraum und drei Zahlen: „Januar bis Dezember 2026 · {n} Quelldokumente · {n} Buchungsvorgänge · {n} Buchungspositionen“. Ein Quelldokument ist die Quelldatei: Belege mit demselben `sha256` in `documents` zählen zusammen, unabhängig von Rolle, Periode, Kostenart und Rechnungsnummer. Die Spalte `documents.sha256` ist `notNull`, einen Fallback auf den Dateinamen gibt es nicht. Ein Buchungsvorgang ist ein Beleg (je Monatsausprägung eines Dauerbelegs einer, ein gewöhnlicher Beleg einer), eine Buchungsposition eine Zeile auf dem Blatt.

Die Zeilen stehen am **wirksamen Zahlungsdatum nach § 11 Abs. 2 EStG**, nicht am Buchungsdatum. Dafür nutzt das Blatt dieselben Ereignisse wie die Anlage EÜR: Ein Beleg auf Ziel zählt im Jahr seiner Zahlung, eine Teilzahlung trägt je Ereignis ihren anteiligen Betrag (die Spalten teilen sich kumulativ im Verhältnis der gebuchten Anteile), eine Verrechnung zählt am Tag der Aufrechnung, und ein Zahlungsstorno steht mit umgekehrtem Vorzeichen am Tag der Gegenbuchung. Ausnahme sind direkt gebuchte Zeilen ohne offenen Posten (privat bezahlt, Kasse, manuell, Import): Sie stehen an ihrem Buchungstag.

Ein Beleg ohne Zahlung steht ohne Datum im Block „Ohne Zahlung“ und zählt in keine Summe; das Blatt erscheint auch dann, wenn das Jahr nur solche Belege oder nur eine Pauschale hat. Ein Belegstorno (offener Posten null) zählt gar nicht.

Zahlt jemand denselben Beleg in Raten über mehrere Kalenderjahre, beginnt jedes Jahresblatt wieder bei Null und rundet je Jahr für sich; die Blätter zusammen können deshalb um einen Cent vom Beleg abweichen.

Die Spalten je Zeile sind **Betr. netto**, **USt betr.**, **Betr. brutto**, **Privat brutto** und **Gesamt**. „USt betr.“ ist die Umsatzsteuer auf den betrieblichen Anteil, nicht der abziehbare Teil; „Betr. brutto“ ist Netto plus USt, „Privat brutto“ die Entnahme brutto, „Gesamt“ beides zusammen.

Unter der Jahresübersicht steht die Zeile **In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen: … €**. Sie nennt die Zeile E6003101 der Anlage EÜR desselben Laufs (ohne Vorsteuerabzug brutto, § 9b Abs. 1 EStG). Bei einer Ratenzahlung über die Jahresgrenze rechnet die Anlage EÜR über alle Raten fort; der Abgleich-Hinweis nennt die Cent-Differenz. Für 2023 trägt E6003101 außerdem die verbleibende Tagespauschale, weil es dafür kein eigenes Feld gab; die Zeile folgt dieser Faltung und der Abgleich-Hinweis nennt sie. Ohne EÜR-Figur gilt die Summe von `betrieblich` der Zeilen des Jahres.

Ist zusätzlich die Jahrespauschale gebucht (gesperrter Fehlerfall), steht sie als eigener Block daneben und die Zeile ist mit „ohne Jahrespauschale“ gekennzeichnet.

Der **USt-Hinweis** unter der Jahresübersicht sagt, was die Spalte „USt betr.“ zeigt: die Umsatzsteuer auf den betrieblichen Anteil. Ob sie abziehbar ist, richtet sich nach § 15 UStG. Bei einem Mischbeleg zeigt „USt betr.“ nur die Umsatzsteuer der Arbeitszimmer-Position, auch wenn die Vorsteuer der Buchung die des ganzen Belegs ist.

Der Umfang der Aufstellung zitiert das Gesetz: Aufwendungen für das häusliche Arbeitszimmer sind nach § 4 Abs. 7 EStG „einzeln und getrennt von den sonstigen Betriebsausgaben aufzuzeichnen“. Den Block „Ohne Zahlung“ nennt er nur, wenn es Belege ohne Zahlung gibt. Den Abschluss bildet der Satz „Der Nachweis der räumlichen und persönlichen Voraussetzungen für den Betriebsausgabenabzug erfolgt gesondert.“

Die **Bezeichnung** einer Zeile kommt aus der ersten nicht-leeren Beschreibung der Arbeitszimmer-Positionen der Gruppe; fehlt sie, aus dem Namen des Dauerbelegs, sonst aus dem Lieferanten, zuletzt aus „Aufwendungen für das häusliche Arbeitszimmer“. Die Beschreibung beschriftet die Gruppe je Satz und Kostenstelle; die Gruppen entstehen aus Satz und Kostenstelle, nicht aus der Beschreibung. Feld und Platzhalter stehen unter [Dauerbelege › Platzhalter](belege.md#platzhalter).

Für einen Abrechnungsbeleg über gemischte Kostenarten (Betriebskosten und Heizung) richtet sich die Bezeichnung der Buchung nicht nach einer einzelnen Kostenposition — deren Reihenfolge stammt aus der Auslesung: Die Buchung trägt den Saldo und heißt nach seiner Richtung „Gutschrift Betriebskosten und Heizung“ bei negativem, „Nachzahlung Betriebskosten und Heizung“ bei positivem Saldo. Fehlt der Saldo, entscheidet das Vorzeichen des Betrags; bei 0 bleibt die erste Positionsbeschreibung stehen.

Enthält jede nicht-leere Beschreibung der Kostenpositionen dasselbe Wort `wasser` oder `strom` — auch in Zusammensetzungen wie „Abwasser“ oder „Strom Grundpreis“ —, steht die Art im Text: „Gutschrift Frischwasser“, „Gutschrift Strom“. Je Satz gilt dann die erste nicht-leere Beschreibung seiner Posten, etwa „Gutschrift Frischwasser“ (7 %) und „Gutschrift Abwasser“ (0 %); ein Posten, der nur „Wasser“ heißt, trägt den Art-Text „Frischwasser“. Fehlt eine solche Beschreibung, bleibt der Art-Text.

Ohne Richtung (Saldo 0) gilt keine Ein-Art-Benennung: Dann bleibt es bei der ersten nicht-leeren Positionsbeschreibung des Belegs. Ein Posten, der nur „Grundpreis“ heißt, trägt das Wort nicht; dann heißt es „Betriebskosten und Heizung“ ([#3577](https://github.com/Speicherstadt/haben/issues/3577), [#3616](https://github.com/Speicherstadt/haben/issues/3616), [#3668](https://github.com/Speicherstadt/haben/issues/3668)).

Das **Belegverzeichnis** vergibt Kennungen `A` bis `Z`, dann `AA`, `AB` … je **Quelldokument** in der Reihenfolge des ersten Auftretens auf dem Blatt: Alle Belege derselben Quelldatei (gleicher `sha256`) tragen dieselbe Kennung, unabhängig von Rolle, Periode, Kostenart und Rechnungsnummer; eine Buchung ohne Beleg hat ihre eigene. Einträge ohne Datum sortiert es nach ihrer Referenz, der Block „Ohne Zahlung“ behält dagegen die Eingabereihenfolge. Datum und Kennung stehen in eigenen Spalten, damit sie nicht aneinanderkleben.

Die Referenz ist der vollständige Dateiname (`documents.filename`), sonst die Rechnungsnummer, sonst „Beleg vom {Belegdatum}“ (aus dem Belegdatum, sonst dem wirksamen Datum der ersten Zeile); fehlen alle drei, steht „Beleg ohne Datum“. Der Kurztext ist „Lieferant · Rolle“ (bei einer Vorlage der Vorlagenname, bei einem gewöhnlichen Beleg die Positionsbeschreibung, bei einem Abrechnungsbeleg der Buchungstext); fehlt einer der beiden Teile, steht nur der vorhandene, fehlen beide, „–“. Die Fläche je Beleg kommt aus der Entnahme; hat ein Beleg zwei Räume, bleibt sie leer und wird im Kopf als „ohne Fläche“ gezählt.

Ein zusammengelegter Eintrag über mehrere Belege derselben Quelldatei zeigt die aussagekräftigste verfügbare Dokumentreferenz: den ersten Dateinamen der Datei in der Reihenfolge ihres Auftretens auf dem Blatt, sonst die erste Rechnungsnummer, sonst die Referenz der ersten Zeile („Beleg vom …“) ([#3600](https://github.com/Speicherstadt/haben/issues/3600)). Sein Kurztext nennt alle Rollen dieser Belege: Hat die Datei nur eine Rolle (etwa nur Abschläge oder nur die Miete), bleibt er wie bei einem einzelnen Beleg.

Hat die Datei mehrere Rollen — Vorlagen oder Abschläge und dazu eine Abrechnung mit Gutschrift oder Nachzahlung —, steht die erste Rolle vorn, die zweite dahinter mit „einschließlich“ und jede weitere mit „sowie“, samt den Perioden der Belege („Abschlag Wasser 2025/26 und 2026/27 einschließlich Gutschrift Frischwasser sowie Nachzahlung Frischwasser“). Die Rolle liest Haben aus dem Vorlagennamen (Vorauszahlung, Abschlag, Miete) und dem Buchungstext des Abrechnungsbelegs (Gutschrift, Nachzahlung).

Die Abzugsmethode nennt das Blatt ausdrücklich: bei tatsächlichen Aufwendungen „Tatsächliche Aufwendungen gemäß § 4 Abs. 5 Satz 1 Nr. 6b EStG. Die Jahrespauschale wird nicht in Anspruch genommen.“, bei der Jahrespauschale „Jahrespauschale nach § 4 Abs. 5 Satz 1 Nr. 6b EStG; tatsächliche Aufwendungen werden nicht angesetzt.“ Vor 2023 trägt der Hinweis, dass es die Pauschale erst ab 2023 gibt.

Sind Pauschale und tatsächliche Kosten zugleich gebucht (gesperrter Fehlerfall), steht stattdessen der Trenn-Satz „Jahrespauschale und tatsächliche Kosten stehen anstelle voneinander …“ über den Blöcken; sonst steht dort kein Satz, denn die Pauschale wird erst gezeigt, wenn sie gebucht ist.

Haben sperrt die Übermittlung, solange Pauschale und tatsächliche Kosten im selben Jahr gebucht sind. Ein Anteil, der als Miete gebucht ist, steht in der Zeile der Miete und deshalb nicht auf dem Blatt; der Hinweis dazu („Ein Anteil, der als Miete für Geschäftsräume gebucht ist, steht in der Zeile E6003201 …“) steht nur auf dem Blatt, wenn die Anlage EÜR des Jahres in der Figur `miete` (Zeile E6003201) einen von 0 abweichenden Betrag hat. Der Abruf erscheint, sobald das Jahr Aufwendungen (bezahlt oder ohne Zahlung) oder eine Pauschale auf dem Arbeitszimmer hat ([#2934](https://github.com/Speicherstadt/haben/issues/2934)).

Bei einer Abrechnung über einen Zeitraum zeigt die Zeile den gebuchten Saldo mit seinem privaten Anteil, nicht die Aufstellung der Kosten; Netto und USt sind dann die des betrieblichen Anteils am Saldo.

Trägt eine Buchungszeile einen Betrag, der zu keiner Position des Belegs eindeutig gehört — zwei Positionen mit demselben Betrag ohne Satz im Steuerschlüssel, oder die nicht abziehbare Vorsteuer bei teilweisem Vorsteuerabzug (§ 15 Abs. 4 UStG) —, nennt das Blatt die Zeile in einem Hinweis. Bei der mehrdeutigen Zeile stehen Netto und USt mit 0,00 €, der gebuchte Betrag unter „Betr. brutto“. Bei der nicht abziehbaren Vorsteuer stehen alle Spalten mit 0,00 €, weil der Betrag zusätzlich gebucht ist und sonst in „Betr. brutto“ und „Gesamt“ doppelt zählte; er steht allein in E6003101 und wird im Hinweis genannt.

Auch der Privatanteil steht in diesen Hinweiszeilen mit 0,00 €; die Summe privat des Blattes kann deshalb zu niedrig sein, wenn solche Zeilen eine Entnahme tragen.

Ein Beleg aus dem Altbestand (vor [#1975](https://github.com/Speicherstadt/haben/issues/1975) gebucht, ohne gespeicherte Positionen) zählt mit Kategorie, Privatanteil und Beträgen des Belegs; das Blatt nimmt dieselben Werte wie das Journal. Eine eigenständige Position `privatentnahme` ohne Verweis auf eine Arbeitszimmer-Position (etwa eine privat gekaufte Sache auf demselben Beleg) steht nicht unter „Privat brutto“: Sie gehört zu keiner Aufwandszeile des Arbeitszimmers und bucht nur auf SKR03 1800, SKR04 2100.

Ein Altbestandsbeleg mit 100 % Privatanteil erscheint nicht auf dem Blatt: Das Journal bucht ihn ganz auf SKR03 1800, SKR04 2100 und nichts auf das Arbeitszimmerkonto. Ebenso erscheint er nicht, wenn sein betrieblicher Anteil auf 0 Cent rundet (etwa 1 Cent netto zu 0 % bei 50 % Privatanteil): Das Journal bucht dann nur die Entnahme auf 1800/2100, das Blatt führt seine Zeilen aber nach dem Arbeitszimmerkonto und hat für ihn keine.

## Fahrten mit dem Privatfahrzeug

Für Fahrten zu Kunden und Terminen und auf Geschäftsreisen gelten diese Kilometersätze nach dem Bundesreisekostengesetz:

| Fahrzeug | je gefahrenem Kilometer |
|---|---|
| Auto | 0,30 € |
| Motorrad, Roller, Moped | 0,20 € |

- Du gibst die einfache Strecke an. **Hin und zurück** verdoppelt sie. Haben rundet sie auf eine Nachkommastelle.
- Konto: SKR03 4673, SKR04 6673.
- Anlage EÜR: „Fahrtkosten für nicht zum Betriebsvermögen gehörende Fahrzeuge (Nutzungseinlage)“ (E6006103).

Arbeitest du dauerhaft beim selben Kunden, kann dort eine Betriebsstätte entstehen. Dann zählt statt des Kilometersatzes die [Entfernungspauschale](#wege-zwischen-wohnung-und-betriebsstätte). Die Drei-Monats-Grenze gilt nur für die Verpflegungspauschale.

Ein Fahrzeug im Betriebsvermögen buchst du über seine Kosten und die [Privatnutzung](anlagen.md), nicht hier.

## Verpflegungsmehraufwand

Auf Geschäftsreisen im Inland gilt nach § 9 Abs. 4a EStG je Reisetag:

| Reisetag | ab 2020 | bis 2019 |
|---|---|---|
| eintägig, mehr als 8 Stunden weg von Wohnung und Betriebsstätte | 14 € | 12 € |
| An- oder Abreisetag einer Reise mit Übernachtung | 14 € | 12 € |
| voller Tag, 24 Stunden unterwegs | 28 € | 24 € |

Gestellte Mahlzeiten kürzen die Verpflegungspauschale im Einzelunternehmen nicht ([BMF-Schreiben vom 23. Dezember 2014, Rn. 12](https://esth.bundesfinanzministerium.de/esth/2025/B-Anhaenge/Anhang-16/XVII/inhalt.html)). Die Kürzung um 20 % bzw. 40 % gilt für Arbeitnehmer, nicht für diese Betriebsausgaben.

- Du trägst eine Zeile je Reisetag ein.
- Am selben Ort gibt es die Pauschale nur in den ersten drei Monaten.
- Konto: SKR03 4674, SKR04 6674.
- Anlage EÜR: „Verpflegungsmehraufwendungen“ unter den beschränkt abziehbaren Betriebsausgaben (E6005002).

### Im Ausland

Im Ausland gelten je Land, für manche Städte eigene Sätze, die das Bundesfinanzministerium jedes Jahr bekannt macht (BMF-Schreiben „Steuerliche Behandlung von Reisekosten und Reisekostenvergütungen bei betrieblich und beruflich veranlassten Auslandsreisen“, § 9 Abs. 4a Satz 5 EStG). Unter **Land** suchst du das Land oder die Stadt, etwa „Bern“; Haben nimmt die Sätze aus dem Schreiben des Jahres. Ohne Wahl gilt das Inland.

| Beispiel 2026 | voller Tag | An- oder Abreisetag, eintägig mehr als 8 Stunden |
|---|---|---|
| Schweiz – Bern | 82 € | 55 € |
| Schweiz – Genf | 70 € | 47 € |
| Schweiz – im Übrigen | 70 € | 47 € |

Welches Land für einen Tag zählt, regelt das Schreiben:

- Anreise ins Ausland oder zurück ohne Arbeit: der Ort, den du vor 24 Uhr Ortszeit erreichst.
- Abreisetag und eintägige Reise ins Ausland: der letzte Ort, an dem du gearbeitet hast.
- Zwischentage: in der Regel der Ort, den du vor 24 Uhr Ortszeit erreichst.
- Ein Land, das nicht in der Liste steht: der Satz für Luxemburg; Übersee- und Außengebiete: der Satz des Mutterlands. Die Sätze der Philippinen gelten auch für Mikronesien, die von Trinidad und Tobago auch für Antigua und Barbuda, Dominica, Grenada, Guyana, St. Kitts und Nevis, St. Lucia, St. Vincent und die Grenadinen sowie Suriname.

An der Pauschale stehen Land und Fundstelle des Schreibens. Haben kennt die Schreiben ab 2020; für 2022 gelten nach dem BMF-Schreiben vom 27. September 2021 die Sätze von 2021. Für ein Jahr ohne Schreiben in Haben bietet das Feld nur das Inland an.

Die Übernachtungspauschalen aus demselben Schreiben gelten nur, wenn ein Arbeitgeber erstattet. Als Selbständiger setzt du die tatsächlichen Kosten an (R 4.12 Abs. 2 und 3 EStR): Die Hotelrechnung buchst du als [Beleg](belege.md). Enthält der Gesamtpreis Verpflegung ohne gesonderten Preis, kürzt du die Übernachtungs- und Reisenebenkosten um 20 % des vollen Verpflegungssatzes für Frühstück bzw. 40 % für Mittag- oder Abendessen ([BMF-Schreiben vom 23. Dezember 2014, Rn. 11](https://esth.bundesfinanzministerium.de/esth/2025/B-Anhaenge/Anhang-16/XVII/inhalt.html)). Die Verpflegungspauschale bleibt davon unberührt.

Früher mit Mahlzeitenkürzung gebuchte Pauschalen bleiben unverändert. Eine falsche Buchung kannst du stornieren und neu eintragen.

## Wege zwischen Wohnung und Betriebsstätte

Für die Wege von der Wohnung zur Betriebsstätte, zum Beispiel zum gemieteten Praxisraum oder Atelier, zählt nicht der Kilometersatz der Fahrten, sondern nur die Entfernungspauschale: § 4 Abs. 5 Satz 1 Nr. 6 Satz 2 EStG verweist dafür auf § 9 Abs. 1 Satz 3 Nr. 4 EStG. Sie gilt für jeden Tag, an dem du die Betriebsstätte aufsuchst, einmal; Hin- und Rückweg sind damit abgegolten. Ein Beispiel für 2026: 15 Tage × 12 km × 0,38 € = 68,40 €. Als „Fahrt“ mit Hin- und Rückweg würden es 15 × 24 km × 0,30 € = 108,00 €, also 39,60 € zu viel.

| Jahr | je vollem Kilometer der einfachen Strecke |
|---|---|
| ab 2026 | 0,38 € vom ersten Kilometer an |
| 2022 bis 2025 | 0,30 € bis zum 20. Kilometer, ab dem 21. Kilometer 0,38 € |
| 2021 | 0,30 € bis zum 20. Kilometer, ab dem 21. Kilometer 0,35 € |
| bis 2020 | 0,30 € |

Quelle: § 9 Abs. 1 Satz 3 Nr. 4 EStG; für 2025 die Anleitung zur Anlage EÜR 2025, Zeile 73.

- Du trägst die Wege je Monat ein: **Monat**, **Tage an der Betriebsstätte** (höchstens so viele, wie der Monat hat, alle Einträge des Monats zusammen), **Kilometer einfach** und die **Betriebsstätte** als Text. Haben bucht zum Monatsletzten.
- Es zählen nur volle Kilometer; Haben rundet ab.
- Konto: SKR03 4678, SKR04 6688. DATEV kennt dafür kein eigenes Konto für das Privatfahrzeug; bestätige die Wahl mit der Steuerberatung.
- Anlage EÜR: „Mindestens abziehbare Kraftfahrzeugkosten für Wege zwischen Wohnung und Betriebsstätte, Familienheimfahrten“ (Zeile 73 der Anlage EÜR 2025, Kennung E6003702), nicht die Nutzungseinlage der Fahrten.

Haben rechnet nur Wege mit dem eigenen Fahrzeug, das nicht zum Betriebsvermögen gehört. Nicht abgebildet sind:

- ein Fahrzeug im Betriebsvermögen mit nicht abziehbarem Anteil nach § 4 Abs. 5 Satz 1 Nr. 6 Satz 3 EStG (Anlage EÜR Zeile 72 kürzt dort die Kfz-Kosten); wer eines hat, trägt diese Art nicht zusätzlich ein, sonst zählen Kosten und Pauschale doppelt,
- höhere tatsächliche Kosten für öffentliche Verkehrsmittel und der Höchstbetrag von 4.500 € für andere Verkehrsmittel als das eigene Auto,
- Familienheimfahrten und doppelte Haushaltsführung.

Haben prüft nicht, ob du für denselben Tag auch eine [Homeoffice-Pauschale](#homeoffice-tagespauschale) einträgst. Was als Betriebsstätte gilt, ist eine Frage des Einzelfalls und gehört in die Steuerberatung.

## Buchung und Storno

Jede Pauschale wird beim Eintragen gebucht und festgeschrieben, zum Beispiel Homeoffice:

| Soll | Haben | Betrag |
|---|---|---|
| 4287 Tagespauschale für die Tätigkeit in der häuslichen Wohnung | 1890 Privateinlagen | 72,00 € |

Die Einlage erscheint in der Anlage EÜR bei den Einlagen. Umsatzsteuer und Vorsteuer sind nicht betroffen.

Gibt es KOST1-Kostenstellen, kannst du über dem Formular unter **Kostenstelle** eine wählen. Sie bleibt nach dem Buchen und beim Wechsel der Art stehen, bis du sie änderst. Haben setzt sie an die Aufwandszeile, die Einlage trägt keine; die Liste zeigt sie in der Spalte **KOST1**. Der Storno übernimmt sie.

Eine falsche Eingabe hebst du mit **Stornieren** auf. Die Rückfrage nennt Datum oder Monat mit Jahr, Beschreibung, Angaben und Betrag der Zeile.

- Haben schreibt eine Gegenzeile mit negativem Betrag und eine Gegenbuchung am selben Tag, auf die Konten der ursprünglichen Buchung.
- Das Original bleibt durchgestrichen stehen.
- Danach trägst du die Pauschale richtig neu ein.

Ändern oder Löschen geht nicht (GoBD). Ein Datum bzw. bei Homeoffice und Wegen zur Betriebsstätte ein Monat in der Zukunft ist nicht möglich. Im [Jahresarchiv](auswertungen.md) stehen die Pauschalen mit allen Angaben außer der Kostenstelle in `pauschalen/pauschalen.csv`.
