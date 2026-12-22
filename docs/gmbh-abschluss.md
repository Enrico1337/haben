---
title: "Abschluss für GmbH und UG: Bilanz, E-Bilanz, Ausschüttung"
description: >-
  Wie Haben bei GmbH und UG eröffnet, den Jahresabschluss mit Vermerken erstellt, beim Unternehmensregister
  hinterlegt, Körperschaft- und Gewerbesteuer rechnet, Gewinnausschüttungen bucht und die E-Bilanz übermittelt.
---

# Abschluss für GmbH und UG

Den Ablauf eines Jahres zeigt [GmbH und UG](gmbh.md), die Buchungslogik für alle Rechtsformen [Buchhaltung in Haben](buchhaltung.md).

## Saldenvortrag und Eröffnung (GmbH und UG)

Wo diese Seite 1. Januar und 31.12. nennt, gelten bei einem abweichenden [Wirtschaftsjahr](einrichtung.md#rechtsform-einzelunternehmen-gmbh-oder-ug) dessen erster und letzter Tag. Ausnahme: Verlustvorträge stehen immer zum 31.12., zum Schluss des Veranlagungszeitraums (§ 10d Abs. 4 EStG, § 10a GewStG).

Eine GmbH oder UG bilanziert: Ihre Bestandskonten laufen über den Jahreswechsel weiter. Haben trägt deshalb in der Saldenliste, im Kontenblatt und in den Kacheln der Seite **Konten** zum 1. Januar vor:

- **Bestandskonten** (Anlagen, Bank, Kasse, Forderungen, Verbindlichkeiten, Steuern, Eigenkapital, Gesellschafter) mit ihrem Saldo aus allen Vorjahren.
- **Erfolgskonten** (Erlöse und Aufwand) beginnen bei null. Ihr Ergebnis aus den Vorjahren steht als Gewinnvortrag (Saldo im Haben) bzw. Verlustvortrag vor Verwendung (im Soll) im Eigenkapital, bis eine Buchung es verwendet, etwa für eine Ausschüttung.

| Konto | SKR03 | SKR04 |
| --- | --- | --- |
| Gewinnvortrag vor Verwendung | 0860 | 2970 |
| Verlustvortrag vor Verwendung | 0868 | 2978 |

Die Summe aller Vorträge ist null wie im Journal. Bestandskonten sind nach DATEV im SKR04 die Klassen 0 bis 3, im SKR03 die Klassen 0, 1 und 7 sowie 3970 bis 3989; die Klasse 9 trägt ebenfalls vor, ebenso Debitoren und Kreditoren (10000 bis 99999) aus einem [Belegimport](belegimport.md#zahlungen-journal-und-eür).

- **Berechnet, nicht gebucht:** Bucht jemand nachträglich ins Vorjahr (eine Rechnung vom 31.12., eine Abschlussbuchung), stimmt der Vortrag sofort wieder.
- **Kontenrahmen:** Vorgetragen wird im Kontenrahmen der Firmendaten; bei GmbH und UG ist er deshalb ab der ersten Buchung fest. Im Einzelunternehmen mit EÜR beginnt jedes Jahr bei null.
- **DATEV:** Den DATEV-Export betrifft der Vortrag nicht; den Saldenvortrag in DATEV übernimmt die Steuerberatung aus dem Vorjahr.

**Eröffnungsbuchung:** Beginnt die Buchhaltung der GmbH nicht in Haben, übernimmst du die Bestände der bisherigen Buchhaltung mit **Buchung erfassen › Eröffnungsbuchung**. Sie steht am 1. Januar des ersten Jahres in Haben und bucht nur Bestandskonten, dazu den Kontostand der Bank und 9000 Saldenvorträge, zum Beispiel:

| | SKR03 | SKR04 |
| --- | --- | --- |
| Bank an Saldenvorträge | 1200 an 9000 | 1800 an 9000 |
| Saldenvorträge an Gezeichnetes Kapital, Gewinnvortrag, Gesellschafter | 9000 an 0800, 0860, 0730 | 9000 an 2900, 2970, 3510 |

- **Offene Rechnungen und Belege** übernimmst du einzeln über den [Umzug](lexoffice.md) (Forderung bzw. Verbindlichkeit an 9000), Anlagen über das [Anlagenverzeichnis](anlagen.md), die Kasse über das Kassenbuch.
- **Bankbestände aus sevDesk:** Den im Umzug bestätigten [Anfangsbestand der Bankkonten](sevdesk.md#anfangsbestand-der-bankkonten) schlägt Haben unter dem Formular der Eröffnungsbuchung vor.
- **Eröffnung aus dem DATEV-Stapel:** Liegt der Buchungsstapel der bisherigen Buchhaltung im Archiv, schlägt Haben auf derselben Seite die ganze Eröffnung aus der Schlussbilanz des letzten Stapeljahres vor und bucht sie nach deiner Bestätigung ([Eröffnung aus dem DATEV-Stapel](umzug.md#eröffnung-aus-dem-datev-stapel-gmbh-und-ug)). Danach lehnt Haben eine weitere Eröffnung von Hand ab.

Sind alle Bestände übernommen, ist 9000 ausgeglichen.

> [!IMPORTANT]
> Gibt es vor dem 1. Januar schon Buchungen in Haben, lehnt Haben eine Eröffnung ab; die Salden trägt es dann selbst vor.
> Umgekehrt lässt sich nach einer Eröffnung nichts mehr davor buchen, auch kein rückdatierter Beleg, sonst zählten die übernommenen Salden doppelt.

## Jahresabschluss (GmbH und UG)

Stichtag ist der letzte Tag des Wirtschaftsjahres aus den Firmendaten, bei Beginn Januar der 31.12. ([Wirtschaftsjahr](einrichtung.md#rechtsform-einzelunternehmen-gmbh-oder-ug), auch zum Rumpfwirtschaftsjahr).

Unter **Buchhaltung › Jahresabschluss** zeigt Haben für eine GmbH oder UG Bilanz und Gewinn- und Verlustrechnung eines Jahres in der Form einer Kleinstkapitalgesellschaft (§ 267a HGB):

- **Bilanz** nur mit den Posten, die in § 266 Abs. 2 und 3 HGB Buchstaben tragen (§ 266 Abs. 1 Satz 4): Anlagevermögen, Umlaufvermögen, Rechnungsabgrenzung; Eigenkapital, Rückstellungen, Verbindlichkeiten, Rechnungsabgrenzung. Jeder Posten klappt die Konten auf, die in ihm stehen.
- **GuV** nach § 275 Abs. 5 HGB: Umsatzerlöse, sonstige Erträge, Materialaufwand, Personalaufwand, Abschreibungen, sonstige Aufwendungen, Steuern und als Ergebnis Jahresüberschuss oder Jahresfehlbetrag. Zinserträge zählen zu den sonstigen Erträgen, Zinsaufwand zu den sonstigen Aufwendungen.

Unterjährig zeigt die [BWA](bwa.md#bwa-für-gmbh-und-ug) dieselben Erfolgskonten als Kurzfristige Erfolgsrechnung nach DATEV-Form 01, mit Zinsen, neutralen Posten und Steuern vom Einkommen und Ertrag in eigenen Zeilen.

Oben auf der Seite steht der Ablauf in fünf Schritten, darunter der nächste Schritt mit Link zu seinem Abschnitt:

1. **Offene Punkte klären:** was unter **Offene Punkte** den Abschluss sperrt.
2. **Steuern:** Hebesatz und Verlustvorträge speichern, dann die [Steuerrückstellungen](#körperschaft--und-gewerbesteuer-gmbh-und-ug) buchen.
3. **Abschließen**, sobald die Steuerberatung den Abschluss freigegeben hat. Eine außerhalb abgegebene Umsatzsteuererklärung könnt ihr auch danach [vermerken](jahreserklaerung.md#abgabe-außerhalb-von-haben-vermerken).
4. **E-Bilanz senden** ([unten](#e-bilanz-gmbh-und-ug)) oder als [außerhalb von Haben übermittelt](#e-bilanz-außerhalb-von-haben-übermittelt) vermerken.
5. **Hinterlegen** beim Unternehmensregister ([unten](#hinterlegung-beim-unternehmensregister-gmbh-und-ug)) und [vermerken](#hinterlegung-vermerken).

Nach dem Abschluss verlinkt der Satz auch die [Ausschüttung](#gewinnausschüttung-gmbh-und-ug); sie folgt dem Feststellungsbeschluss und ist kein eigener Schritt.

Die Salden sind die der [Saldenliste](buchhaltung.md#die-seite-konten) zum 31.12., mit Vortrag. Das Jahresergebnis steht im Eigenkapital. Ein Konto des Umlaufvermögens mit Haben-Saldo (überzogene Bank, Umsatzsteuer-Zahllast) steht unter den Verbindlichkeiten, eine Verbindlichkeit mit Soll-Saldo (der Gesellschafter schuldet der GmbH) im Umlaufvermögen.

**Zuordnung der Konten:** Jedes Konto gehört nach seinem Kontenbereich zu dem Posten, den der DATEV-Kontenrahmen 2026 nennt (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175), verdichtet auf die Kleinstkapitalgesellschaft. Dabei gilt:

- Nennt DATEV zwei Posten, gilt der zweite bei umgekehrtem Saldo: „Umsatzsteuer nicht fällig“ steht mit Haben-Saldo unter den Steuerrückstellungen, mit Soll-Saldo unter den sonstigen Vermögensgegenständen, das Gesellschafter-Verrechnungskonto je nach Saldo unter Verbindlichkeiten oder Forderungen.
- Anlagevermögen gibt es nur in Klasse 0. Erhaltene Anzahlungen, die DATEV offen von den Vorräten absetzt (SKR03 1722, SKR04 1190), stehen negativ im Umlaufvermögen.
- Konten ohne Posten (etwa Sonderposten, Konten der Ergebnisverwendung und andere Konten der Klasse 9 mit Saldo) und Saldenvortragskonten 9000 bis 9009, die zusammen nicht null ergeben, nennt die Seite unter **Offene Punkte**.

### Vermerke unter der Bilanz

Unter den Posten stehen Vermerke, die das Gesetz auch der Kleinstkapitalgesellschaft nicht erlässt; ohne Anhang gehören sie in die Bilanz:

- **Restlaufzeiten** ([§ 268 HGB](https://www.gesetze-im-internet.de/hgb/__268.html)): beim Umlaufvermögen die Forderungen mit einer Restlaufzeit von mehr als einem Jahr (Abs. 4 Satz 1), bei den Verbindlichkeiten die Beträge mit einer Restlaufzeit bis zu einem Jahr und von mehr als einem Jahr (Abs. 5 Satz 1). [§ 274a HGB](https://www.gesetze-im-internet.de/hgb/__274a.html) befreit kleine und Kleinstkapitalgesellschaften nur von Satz 2 bzw. Satz 3, den Erläuterungen im Anhang.
- **Gegenüber Gesellschaftern** ([§ 42 Abs. 3 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__42.html)): Ausleihungen, Forderungen und Verbindlichkeiten gegenüber Gesellschaftern sind gesondert auszuweisen oder im Anhang anzugeben; stehen sie unter anderen Posten, ist das zu vermerken. Die Kleinst-Bilanz fasst sie mit den übrigen zusammen; darunter steht deshalb „davon … Gesellschafter“. Dazu zählen das Gesellschafter-Verrechnungskonto und die Gesellschafterkonten des DATEV-Kontenrahmens (SKR03 0580–0582, 0730–0755, 1381–1383, 1490–1495, 1507–1508, 1650–1658, 1665–1668; SKR04 0960–0961, 1250–1255, 1307–1309, 1330–1335, 3340–3348, 3510–3519, 3640–3643), nicht stille Gesellschafter. Diese Vermerke rechnet Haben aus den Salden.

**Restlaufzeiten bestätigen:** Die Restlaufzeit steht nicht in jeder Buchung. Die Seite **Jahresabschluss** zeigt deshalb den Abschnitt **Restlaufzeiten** mit jedem Konto, das eine Forderung (Position unter den Forderungen der E-Bilanz) oder eine Verbindlichkeit ist, mit Betrag und dem Teil, der mehr als ein Jahr läuft:

- **Fest** ist der Teil bei Konten, deren Name im DATEV-Kontenrahmen die Restlaufzeit nennt (etwa SKR03 0631/SKR04 3151 „Verbindlichkeiten gegenüber Kreditinstituten – Restlaufzeit bis 1 Jahr“, 0640/3160 „1 bis 5 Jahre“), und bei Konten, deren Saldo auf der Gegenseite den Posten mindert.
- **Vorgeschlagen** wird für Forderungen und Verbindlichkeiten aus Lieferungen und Leistungen, was an offenen Rechnungen bzw. gebuchten Belegen am Stichtag erst mehr als ein Jahr später fällig ist. Für alle anderen Konten, auch das Gesellschafter-Verrechnungskonto, kennt Haben keine Laufzeit und schlägt 0 vor: Ohne vereinbarte Zeit ist eine Leistung sofort fällig ([§ 271 Abs. 1 BGB](https://www.gesetze-im-internet.de/bgb/__271.html)). Für ein Darlehen oder eine Stundung trägst du den Teil ein, der erst nach dem 31.12. des Folgejahres fällig ist.

Hat die Bilanz eine Vorjahresspalte, steht der Vorjahresstichtag darunter; was du für das Vorjahr bestätigt hast, gilt dort schon. **Restlaufzeiten bestätigen** speichert beide Stichtage für das Jahr, mit Änderungsprotokoll. Bestätige nach den Abschlussbuchungen; ändert sich danach ein Betrag, etwa durch eine Buchung ins Jahr, sagt die Seite, dass neu zu bestätigen ist. Ohne bestätigte Restlaufzeiten fehlen sie unter der Bilanz und in der E-Bilanz, und die Bilanz zur Hinterlegung lässt sich nicht herunterladen.

> [!WARNING]
> Bilanz und GuV sind ein **Entwurf für die Steuerberatung**. Die Rückstellungen für Körperschaft- und Gewerbesteuer rechnet und bucht Haben ([unten](#körperschaft--und-gewerbesteuer-gmbh-und-ug)); andere Abschlussbuchungen wie Abschlusskosten, Rechnungsabgrenzung und Wertberichtigungen erfasst ihr vorher als [manuelle Buchung](buchhaltung.md#manuelle-und-freie-buchungen). Die Bilanz zur Hinterlegung beim Unternehmensregister erstellt Haben aus denselben Zahlen ([unten](#hinterlegung-beim-unternehmensregister-gmbh-und-ug)).

**Jahr abschließen:** Wenn die Steuerberatung den Abschluss freigegeben hat, schließt der Knopf **‹Jahr› abschließen** (etwa „2025 abschließen“) im Abschnitt **Jahr abschließen** das Jahr ab, nach einer Rückfrage mit Häkchen. Vorher muss das Jahr vorbei sein. Haben prüft zusätzlich:

- Die AfA aller Anlagen und jeder Beleg mit Datum im Jahr sind gebucht.
- Für jeden Monat, den **Monat abrechnen** rechnen kann, liegt ab dem ersten festgeschriebenen Monat eine gültige, festgeschriebene und gebuchte Lohnabrechnung vor. Bearbeitbare Entwürfe sperren immer.
- Die Vortragskonten sind ausgeglichen, die Saldenvortragskonten 9000 bis 9009 zusammen; jedes Konto mit Saldo ist der Bilanz oder GuV zugeordnet und Aktiva und Passiva stimmen überein.

Unter **Offene Punkte** stehen:

- die sperrenden Fehler;
- als Hinweis, ohne zu sperren, Lohnmonate, die Haben nicht rechnen kann oder die als [Kein Lohn in Haben](lohn.md#kein-lohn-in-haben) vermerkt sind; eine externe Abrechnung prüft Haben nicht.

Bilanzfehler sperren auch das Senden der E-Bilanz und, solange das Jahr offen ist, der Körperschaft- und Gewerbesteuererklärung; in einem abgeschlossenen Jahr stehen sie bei den Erklärungen als Hinweis.

Haben gleicht jede Buchung samt Zeilen mit ihrem versiegelten Dokument ab. Stimmt etwas nicht, bleibt das Jahr offen. Prüft dann das [Änderungsprotokoll](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel).

Der Abschluss ist endgültig. Die Datenbank lehnt danach jede Buchung für dieses Jahr ab, auch eine Gegenbuchung. Im Änderungsprotokoll stehen die Anzahl der Buchungen und ein Prüfwert über ihre Dokumente. Beim Öffnen der Seite wiederholt Haben den Abgleich, prüft Anzahl und Prüfwert und zeigt, ob es den Abschluss bestätigen kann.

Bei älteren Abschlüssen prüft Haben den bisherigen Wert einmal beim Update und protokolliert die Umstellung. Der ursprüngliche Prüfwert bleibt erhalten. Stimmt er nicht mit den Buchungen überein, kann Haben den Abschluss nicht bestätigen.

Fehler im abgeschlossenen Jahr korrigiert ihr im laufenden Jahr, wie es das Handelsrecht vorsieht.

## Gesellschafterprotokoll (Einpersonen-GmbH)

Unter **Jahresabschluss › Gesellschafterprotokoll** erstellt Haben eine PDF-Vorlage zur Feststellung des Jahresabschlusses und zum Vortrag des Gewinns oder Verlusts auf neue Rechnung. Die Feststellung und Ergebnisverwendung beschließt der Gesellschafter ([§ 46 Nr. 1 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__46.html)); bei einer Einpersonen-GmbH ist der Beschluss unverzüglich niederzuschreiben und zu unterschreiben ([§ 48 Abs. 3 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__48.html)).

1. Prüfe den vollständigen Jahresabschluss und ob der Gesellschaftsvertrag den vollständigen Ergebnisvortrag erlaubt ([§ 29 Abs. 2 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__29.html)). Schließe dann das Jahr in Haben ab. Kann Haben den Abschluss nicht bestätigen oder gibt es Bilanzfehler, ist die Erstellung gesperrt.
2. Wähle **Beschlussvorlage erstellen**. Trage Alleingesellschafter, Ort und Beschlusstag sowie Bezeichnung und Datum der vollständigen Abschlussfassung ein. Firma, Sitz und Registerangaben kommen aus den Firmendaten. Sind Beteiligungen in den Angaben zur Körperschaftsteuer hinterlegt, müssen sie genau diesen Gesellschafter mit 100 % ausweisen.
3. Prüfe die Beträge und bestätige alleinige Beteiligung sowie Prüfung des Abschlusses. Die Vorlage enthält die Bilanzsumme, das handelsrechtliche Jahresergebnis und den bisherigen Gewinn-/Verlustvortrag. Grundlage sind die [Vortragskonten](#saldenvortrag-und-eröffnung-gmbh-und-ug), nicht steuerliche Verlustbescheide ([§ 29 Abs. 1 und 2 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__29.html)).
4. Öffne **Vorlage als PDF öffnen**, prüfe sie und unterschreibe sie. **Unterschriebenes Protokoll ablegen** nimmt ein PDF bis 20 MB an. Bestätige, dass die Datei unterschrieben ist und zu dieser Vorlage einschließlich Beschlusstag gehört. Haben erkennt oder prüft die Unterschrift nicht.

Vorlage, Abschlusszahlen und hochgeladene Dateien bleiben unverändert gespeichert; spätere Firmendaten ändern sie nicht. Eine weitere unterschriebene Fassung braucht eine Erläuterung und bleibt neben den früheren Dateien sichtbar. Ein erzeugtes PDF allein gilt in Haben noch nicht als unterschrieben. Die bezeichnete vollständige Abschlussfassung musst du gesondert aufbewahren; das Protokoll ersetzt sie nicht.

Haben prüft beim Ablegen auch die Abschlusszahlen einschließlich Vorträgen. Haben sie sich seit der Vorlage geändert, musst du den Abschluss erneut prüfen und eine neue Vorlage erstellen und unterschrieben ablegen. Gespeicherte Vorlagen und Dateien bleiben abrufbar.

Die Vorlage umfasst weder Ausschüttung noch Rücklagenbildung oder -auflösung, gilt nicht für eine UG oder mehrere Gesellschafter und enthält keine Geschäftsführerentlastung: Über die eigene Entlastung darf ein Gesellschafter nicht abstimmen ([§ 47 Abs. 4 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__47.html)). Erstellen und Ablegen lösen keine Buchung oder Übermittlung aus.

## Hinterlegung beim Unternehmensregister (GmbH und UG)

Eine Kleinstkapitalgesellschaft (§ 267a HGB) muss ihren Jahresabschluss nicht offenlegen, sondern kann nur die Bilanz beim Unternehmensregister hinterlegen (§ 326 Abs. 2 HGB). Dritte sehen sie dann nur auf Antrag und gegen Gebühr. Die Frist endet ein Jahr nach dem Bilanzstichtag, für 2025 also am 31.12.2026 (§ 325 Abs. 1a HGB); wer sie versäumt, riskiert ein Ordnungsgeld (§ 335 HGB).

Auf der Seite **Jahresabschluss** eines vergangenen Jahres erstellt Haben dafür unter **Hinterlegung beim Unternehmensregister** die Bilanz als PDF. Die Seite nennt die Frist. Solange das Jahr nicht abgeschlossen ist, weist sie darauf hin: Hinterlegt wird erst, wenn die Steuerberatung den Abschluss freigegeben hat, die Gesellschafter ihn festgestellt haben und das Jahr in Haben abgeschlossen ist. Danach ändert keine Buchung mehr die Zahlen.

**Was auf dem Blatt steht:**

- **Firma, Sitz, Registergericht und Registernummer** (§ 264 Abs. 1a HGB) aus den [Firmendaten](einrichtung.md#firmendaten). Fehlen Registergericht oder Registernummer, ist der Download gesperrt und die Seite sagt, was fehlt.
- **Die Bilanz** in der verkürzten Form wie oben, mit der **Spalte des Vorjahres** (§ 265 Abs. 2 HGB). Die Vorjahreszahlen sind die Salden zum 1. Januar samt dem, was gegen 9000 Saldenvorträge übernommen ist; im ersten Geschäftsjahr fehlt die Spalte. Posten ohne Betrag in beiden Jahren entfallen (§ 265 Abs. 8 HGB), das Eigenkapital steht immer da.
- **Vermerke** unter Umlaufvermögen, Anlagevermögen und Verbindlichkeiten zu Restlaufzeiten und gegenüber Gesellschaftern, in beiden Spalten ([oben](#vermerke-unter-der-bilanz)). Solange die Restlaufzeiten nicht bestätigt sind, ist der Download gesperrt und die Seite sagt, für welchen Stichtag sie fehlen.
- Ist das Eigenkapital durch Verluste aufgebraucht, steht das Eigenkapital mit 0,00 und der Rest als **Nicht durch Eigenkapital gedeckter Fehlbetrag** am Schluss der Aktivseite (§ 268 Abs. 3 HGB).
- **Angaben unter der Bilanz**, die den Anhang ersetzen (§ 264 Abs. 1 Satz 5 HGB): Haftungsverhältnisse (§ 268 Abs. 7, § 251 HGB), etwa Bürgschaften für Dritte, und Vorschüsse und Kredite an Geschäftsführer (§ 285 Nr. 9 Buchst. c HGB). Vorgewählt ist jeweils „Keine“; gibt es welche, wählst du „Ja, folgende“ und schreibst sie so, wie sie unter der Bilanz stehen sollen.
- **Tag der Feststellung** durch die Gesellschafter (§ 46 Nr. 1 GmbHG), Pflicht nach § 328 Abs. 1a und 5 HGB; er muss nach dem Stichtag liegen und darf nicht in der Zukunft liegen.
- Den Hinweis, dass die Gesellschaft eine Kleinstkapitalgesellschaft ist und keinen Anhang aufstellt.

Ist ein unterschriebenes [Gesellschafterprotokoll](#gesellschafterprotokoll-einpersonen-gmbh) abgelegt, übernimmt Haben den Tag der Feststellung von dort; sonst gibst du ihn ein.

Die GuV gehört nicht zur Hinterlegung. Die Angaben unter der Bilanz und ein eingegebener Tag der Feststellung werden nicht gespeichert; das PDF entsteht beim Herunterladen.

**Einreichen:** Das PDF lädst du auf der [Publikations-Plattform](https://www.publikations-plattform.de) als Hinterlegungsauftrag an das Unternehmensregister hoch. Es gelten die [Allgemeinen Nutzungsbedingungen für das Unternehmensregister](https://www.publikations-plattform.de/order/D088.pdf).

- **Formate:** Ein PDF wandelt das Register gegen ein Entgelt um (§ 9 der Nutzungsbedingungen); es muss les-, kopier- und druckbar sein, den ganzen Text enthalten, darf weder verschlüsselt sein noch JavaScript oder Formulare enthalten und muss auf A4 passen, höchstens 25 MB.
- **Ohne Umwandlung:** Wer das Entgelt sparen will, tippt die Bilanz in das Webformular der Plattform ab ([XML oder XBRL statt PDF](#xml-oder-xbrl-statt-pdf)).
- **Mitteilung:** Hinterlegen darf die Gesellschaft nur, wenn sie dem Register mitteilt, dass sie zwei der drei Merkmale einer Kleinstkapitalgesellschaft (§ 267a Abs. 1 HGB) an den maßgeblichen Stichtagen nicht überschreitet (§ 326 Abs. 2 Satz 2 HGB). Das bestätigst du beim Hinterlegungsauftrag auf der Plattform.
- **Kosten:** 18,50 € Gebühr (Nr. 1420 des [Kostenverzeichnisses zum JVKostG](https://www.gesetze-im-internet.de/jvkostg/anlage.html)), für ein PDF dazu 1,75 Cent je sichtbarem Zeichen zuzüglich Umsatzsteuer ([Gebühren und Entgelte](https://www.publikations-plattform.de/order/D051Preisliste.pdf), Stand November 2026). Ein gescanntes Dokument kostet 2,50 Cent je Zeichen.

> [!WARNING]
> Prüfe das PDF vor dem Hochladen mit der Steuerberatung. Nicht abgebildet ist eine Gesellschaft in Liquidation (§ 264 Abs. 1a Satz 2 HGB).
>
> Das Eigenkapital steht als ein Posten ohne gezeichnetes Kapital: Das genügt bei der Kleinstkapitalgesellschaft (§ 266 Abs. 1 Satz 4 HGB, nur die Posten mit Buchstaben).

??? info "Gesetzestexte"

    [§ 264](https://www.gesetze-im-internet.de/hgb/__264.html), [§ 265](https://www.gesetze-im-internet.de/hgb/__265.html), [§ 266](https://www.gesetze-im-internet.de/hgb/__266.html), [§ 267a](https://www.gesetze-im-internet.de/hgb/__267a.html), [§ 268](https://www.gesetze-im-internet.de/hgb/__268.html), [§ 274a](https://www.gesetze-im-internet.de/hgb/__274a.html), [§ 285](https://www.gesetze-im-internet.de/hgb/__285.html), [§ 325](https://www.gesetze-im-internet.de/hgb/__325.html), [§ 326](https://www.gesetze-im-internet.de/hgb/__326.html), [§ 328](https://www.gesetze-im-internet.de/hgb/__328.html), [§ 335 HGB](https://www.gesetze-im-internet.de/hgb/__335.html), [§ 42 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__42.html).

### Hinterlegung vermerken

Ist die Bilanz hinterlegt, ob von dir oder von der Steuerberatung, hältst du das nach dem Abschluss des Jahres unten im Abschnitt unter **Hinterlegt** mit **Hinterlegung vermerken** fest: Tag der Hinterlegung, frühestens der 1. Januar nach dem Stichtag, und eine Notiz, wenn du willst. Danach ist der Schritt „Hinterlegen“ erledigt. **Vermerk zurücknehmen** löscht den Vermerk nach einer Rückfrage. Beides steht im Änderungsprotokoll und ändert keine Buchung.

### XML oder XBRL statt PDF

XML oder XBRL zur Hinterlegung erzeugt Haben nicht: Schema und Dokumentation des Bundesanzeiger Verlags gibt es nur nach Freischaltung und dürfen nicht weitergegeben werden ([Nutzungsbedingungen für die Strukturdefinitionen](https://www.publikations-plattform.de/order/de/arbeitshilfenstandards/standards/xml_schemata), [Arbeitshilfe XBRL](https://www.publikations-plattform.de/order/D008.pdf)); siehe [Roadmap](roadmap.md#nicht-machbar-ohne-zertifizierung-oder-lizenz).

## Körperschaft- und Gewerbesteuer (GmbH und UG)

Auf der Seite **Jahresabschluss** rechnet Haben Körperschaftsteuer, Solidaritätszuschlag und Gewerbesteuer des Jahres aus dem Jahresergebnis und bucht die Rückstellungen dafür. Dazu braucht es je Jahr drei Angaben:

- den **Hebesatz** der Gemeinde, in ganzen Prozent; er beträgt bis 2026 mindestens 200 %, ab 2027 mindestens 280 % (§ 16 Abs. 4 Satz 2, § 36 Abs. 5b GewStG);
- den **Verlustvortrag Körperschaftsteuer** zum 31.12. des Vorjahres, wie er im Bescheid steht;
- den **Gewerbeverlust** zum 31.12. des Vorjahres, wie er im Bescheid steht.

Ohne gespeicherte Angaben schlägt Haben die des Vorjahres vor, mindestens den Mindesthebesatz; speichere sie erst, wenn sie zum Bescheid passen.

| Schritt | Was Haben rechnet |
| --- | --- |
| Jahresergebnis | aus der GuV, wie im Jahresabschluss |
| + nicht abziehbare Aufwendungen | gebuchte Körperschaftsteuer und Soli (§ 10 Nr. 2 KStG), Gewerbesteuer (§ 4 Abs. 5b EStG), Steuern für Vorjahre und Erstattungen, Kapitalertragsteuer, die Konten für nicht abziehbare Geschenke, Bewirtung und Betriebsausgaben, dazu 30 % der Bewirtungskosten (§ 4 Abs. 5 Nr. 2 EStG; Haben bucht die Bewirtung voll) |
| = Einkommen | zugleich Gewinn aus Gewerbebetrieb (§ 7 GewStG) |
| − Verlustabzug | bis 1 Mio. € voll, darüber 70 % (2024 bis 2027, § 10d Abs. 2 EStG), sonst 60 % |
| Körperschaftsteuer | 15 % des zu versteuernden Einkommens in vollen Euro; Soli 5,5 % davon, Bruchteile eines Cents fallen weg |
| + Hinzurechnung § 8 Nr. 1 GewStG | Ein Viertel des Betrags über 200.000 €. Zur Summe zählen Zinsen (voll, auch die zur Finanzierung des Anlagevermögens aus den [Darlehen](bank-steuern-darlehen.md#darlehen) und auf Kontokorrentkonten), Renten und dauernde Lasten (voll), Anteile typisch stiller Gesellschafter (voll, mit Vorzeichen), Miete und Leasing beweglicher Wirtschaftsgüter (20 %, für Elektrofahrzeuge und Fahrräder von 2020 bis 2030 10 %), unbeweglicher (50 %) und Aufwand für Rechte (25 %). Maßgeblich sind die DATEV-Konten mit Kennzeichen G und die Konten für Zinsen und Miete an Gesellschafter mit Kennzeichen K, samt Unterkonten (DATEV-Kontenrahmen 2026). Ohne Aufwendungen nach § 8b KStG und Vergütungen an Mitunternehmer. |
| − Gewerbeverlust | bis 1 Mio. € voll, darüber 60 % (§ 10a GewStG) |
| Gewerbesteuer | Gewerbeertrag auf volle 100 € abgerundet, ohne Freibetrag (Kapitalgesellschaft), Messzahl 3,5 %, mal Hebesatz |

??? info "Typisch stille Beteiligung"

    Haben liest Gewinnanteile im Soll und steuerlich wirksame Verlustanteile im Haben auf SKR03 2493 bzw. SKR04 7399 (§ 8 Nr. 1 Buchst. c GewStG). Bleibt die Summe der Finanzierungsanteile nach Abzug der Verlustanteile negativ, geht ein Viertel der negativen Summe in den Gewerbeertrag ein. Der Freibetrag gilt für positive Summen. [BFH I R 4/14](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE201510286/), [BFH I R 15/15](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE201610113/).

Zu den Entgelten für Schulden zählen gewinnmindernd abgesetzte Zinsen zu betrieblichen Steuern und die als Aufwand erfassten Abschreibungen auf Disagio oder Damnum. [Erstattungszinsen zur Umsatz- und Gewerbesteuer](bank-steuern-darlehen.md) mindern die Hinzurechnung nicht. [Ländererlasse vom 02.07.2012, Rz. 24a](https://amtliche-handbuecher.bundesfinanzministerium.de/gewsth/2024/B-Anhaenge/Anhang-01/I/anhang-1-I.html#doc482182bodyText20) · [R 8.1 Abs. 1 Satz 4 GewStR](https://gewsth.bundesfinanzministerium.de/gewsth/2024/A-Gewerbesteuergesetz/II-Bemessung-der-Gewerbesteuer/Paragraf-8/paragraf-8.html)

**Leasing für Elektrofahrzeuge und Fahrräder** liest Haben von SKR03 4575 bzw. SKR04 6565 mit den Unterkonten bis 4579 bzw. 6569 (§ 8 Nr. 1 Buchst. d Satz 2, § 36 Abs. 4 GewStG); vor 2020 und ab 2031 zählt es wie übriges Leasing. Ob ein Vertrag die Voraussetzungen erfüllt, prüft Haben nicht. Belege mit „Kfz: Leasing“ landen auf 4570 bzw. 6560; auf 4575 bzw. 6565 bringst du die Raten mit einer [manuellen Buchung](buchhaltung.md#manuelle-und-freie-buchungen) 4575 an 4570 bzw. 6565 an 6560.

**Rückstellungen zum 31.12.‹Jahr› buchen** nennt in einer Rückfrage Stichtag und Beträge und bucht dann als Umbuchung zum 31.12., was zur Steuer noch fehlt. Weil die gebuchten Steuern wieder hinzugerechnet werden, ändert eine gebuchte Rückstellung das Ergebnis nicht.

- **Buchung:** Körperschaftsteuer und Soli an Körperschaftsteuerrückstellung (SKR03 0963, SKR04 3040), Gewerbesteuer an Gewerbesteuerrückstellung (0956 bzw. 3035).
- **Vorauszahlungen,** auf die Steueraufwandskonten gebucht (SKR03 2200, 2208, 4320; SKR04 7600, 7608, 7610), sind abgezogen; im Bankabgleich ordnest du sie als [Steuerzahlung](bank-steuern-darlehen.md#steuerzahlungen) des laufenden Jahres zu. Übersteigen sie die Steuer, bucht Haben keine Erstattung; die Forderung gegen das Finanzamt bucht ihr mit der Steuerberatung.

Eine Nachzahlung für ein Vorjahr verbraucht im Bankabgleich zuerst die Rückstellung dieses Jahres, der Rest geht auf die Konten für Vorjahre. Zinsen und Zuschläge zu Körperschaft- und Gewerbesteuer (SKR03 2102, 2104, 2105, 2108, 4397; SKR04 7302, 7304, 7308, 7306, 6437) rechnet die Steuerberechnung als nicht abziehbar hinzu (§ 10 Nr. 2 KStG, § 4 Abs. 5b EStG), in der Anlage GK unter den übrigen nicht abziehbaren Aufwendungen.

**Nach dem Abschluss des Jahres** bleiben Hebesatz und Verlustvorträge änderbar, solange keine Steuerrückstellung für das Jahr gebucht ist, etwa im Verlustjahr; sie gehen dann nur in die [Erklärung](jahreserklaerung.md#körperschaft--und-gewerbesteuererklärung-gmbh-und-ug) ein. Mit gebuchter Rückstellung sind sie gesperrt, weil sich die Rückstellung im abgeschlossenen Jahr nicht mehr anpassen lässt; fehlen die Angaben ganz, lassen sie sich immer nachtragen.

Im Verlustjahr lässt sich ein **Verlustrücktrag** in die zwei Vorjahre eintragen (höchstens 1 Mio. €, § 10d Abs. 1 EStG); leer bedeutet Verzicht, der ganze Verlust geht in den Vortrag. Die Gewerbesteuer kennt keinen Rücktrag.

Nicht gerechnet werden steuerfreie Erträge (§ 8b KStG), der Spendenabzug (§ 9 KStG), verdeckte Gewinnausschüttungen und Einlagen, Kürzungen nach § 9 GewStG und die Zerlegung auf mehrere Gemeinden. Hat die GmbH davon etwas, rechnet die Steuerberatung. Aus der Rechnung macht Haben auch die [Körperschaft- und Gewerbesteuererklärung](jahreserklaerung.md#körperschaft--und-gewerbesteuererklärung-gmbh-und-ug).

## Gewinnausschüttung (GmbH und UG)

Unter **Steuern › Ausschüttungen** bucht Haben den Gewinnverwendungsbeschluss einer GmbH oder UG und meldet die Kapitalertragsteuer an. Du gibst ein:

- **Datum des Beschlusses**;
- **Auszahlungstag laut Beschluss**, wenn der Beschluss einen bestimmt;
- **Geschäftsjahr, dessen Gewinn ausgeschüttet wird** (vorbelegt mit dem Vorjahr; es steht in der Steuerbescheinigung);
- **Ausschüttung brutto**.

Ohne Auszahlungstag fließt die Ausschüttung am Tag nach dem Beschluss zu (§ 44 Abs. 2 Satz 2 EStG).

**Steuerabzug je Gesellschafter:** Gesellschafter, Beteiligung in Euro und Kirchensteuerabzugsmerkmal kommen aus den [Angaben zur Körperschaftsteuererklärung](jahreserklaerung.md#körperschaft--und-gewerbesteuererklärung-gmbh-und-ug) des Jahres.

- **Verteilung:** Betrag und Teil aus dem Einlagekonto teilt Haben nach dem Verhältnis der Beteiligungen in Euro, also der Nennbeträge der Geschäftsanteile, nicht nach dem gerundeten Anteil in Prozent ([§ 29 Abs. 3 Satz 1 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__29.html)). Übrige Cent gehen an die größten Rundungsreste.
    - Einen anderen Maßstab aus dem Gesellschaftsvertrag (§ 29 Abs. 3 Satz 2 GmbHG) bildet Haben nicht ab.
    - Steht bei einem Anteilseigner 0 € Beteiligung, bucht Haben nicht, denn jeder Geschäftsanteil lautet auf volle Euro ([§ 5 Abs. 2 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__5.html)).
    - Weicht ein Anteil in Prozent um mehr als 0,01 Prozentpunkte vom Verhältnis der Beteiligungen ab, nennt die Berechnung beide Werte; buchen geht trotzdem, nach der Beteiligung.
- **Ohne Kirchensteuer:** 25 % Kapitalertragsteuer.
- **Mit Kirchensteuer:** Die Kapitalertragsteuer ist ermäßigt auf Ertrag / (4 + Kirchensteuersatz), bei 9 % also 24,45 % (§ 43a Abs. 1 Satz 2, § 32d Abs. 1 Satz 4 EStG). Die Kirchensteuer selbst beträgt 8 oder 9 % der Kapitalertragsteuer.
- **Solidaritätszuschlag:** 5,5 % der Kapitalertragsteuer.
- **Rundung:** Bruchteile eines Cents fallen weg.
- **Einlagekonto:** Was über den ausschüttbaren Gewinn hinausgeht, kommt ohne Steuerabzug aus dem steuerlichen Einlagekonto, höchstens bis zu dessen Bestand (§ 27 Abs. 1 KStG). Der ausschüttbare Gewinn ist das Eigenkapital zum Schluss des Vorjahres, abzüglich Stammkapital und Einlagekonto und abzüglich der Ausschüttungen des Jahres davor.

**Buchung** zum Datum des Beschlusses: Gewinnvortrag (SKR03 0860, SKR04 2970) an Gesellschafter-Verrechnungskonto (0730 bzw. 3510) mit der Nettodividende und an Verbindlichkeiten aus Einbehaltungen (1746 bzw. 3760) mit Kapitalertragsteuer, Soli und Kirchensteuer.

- **Grenze:** Mehr als den Gewinnvortrag zum Beschluss schüttet Haben nicht aus.
- **Auszahlung:** Die Auszahlung an die Gesellschafter ordnest du im Bankabgleich wie jede Zahlung an sie dem Gesellschafter-Verrechnungskonto zu.
- **Steuern an das Finanzamt:** Die Überweisung der einbehaltenen Steuern ordnest du als **Kapitalertragsteuer an das Finanzamt** zu.

**Kapitalertragsteuer-Anmeldung:** Sie geht über ERiC wie unter [Abgabe an ELSTER](elster-abgabe.md#direkt-aus-haben). Die Frist ist der 10. des Monats nach dem Zufluss, an einem Wochenende oder Feiertag der nächste Werktag; sie steht in der [Fristenliste](fristen.md). Gemeldet werden:

- Kapitalerträge, Kapitalertragsteuer und Soli;
- der Gewinnverteilungsbeschluss mit Datum, Betrag und Zufluss;
- die Kirchensteuer je Religionsschlüssel aus dem Kirchensteuerabzugsmerkmal.

In der **Körperschaftsteuererklärung** des Jahres stehen die Ausschüttungen in der Anlage KSt 1 F. Dort stehen auch der ausschüttbare Gewinn und der Abzug vom Einlagekonto. Das Einlagekonto mindert sich nur um den Betrag, den die Steuerbescheinigung an die Gesellschafter als Leistung aus dem Einlagekonto ausweist (§ 27 Abs. 3 und 5 KStG). Haben setzt den berechneten Teil als bescheinigt an.

Ein **Storno** ist eine Gegenbuchung und geht nur, solange die Anmeldung nicht echt übermittelt ist. Danach korrigiert eine berichtigte Anmeldung über das ELSTER-Portal.

**Steuerbescheinigung** (§ 45a Abs. 2 EStG). Die GmbH bescheinigt jedem Gesellschafter als Schuldner der Kapitalerträge, was sie ausgeschüttet und einbehalten hat; er braucht die Bescheinigung für seine Einkommensteuererklärung. Unter jeder gebuchten Ausschüttung steht je Gesellschafter ein Link **Steuerbescheinigung … (PDF)**.

- **Muster:** Haben folgt dem amtlichen Muster II aus dem [BMF-Schreiben vom 16. Mai 2025](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Abgeltungsteuer/2025-05-16-kapitalertragSt-steuerbescheinigung.pdf) (BStBl I 2025 S. 1388; das Muster allein als PDF beim [Bayerischen Landesamt für Steuern](https://www.lfst.bayern.de/fileadmin/RESSOURCEN/Formulare/Weitere_Themen_A_bis_Z/Kapitalertragsteuer/Steuerbescheinigung_Muster_II.pdf)), als Einzelsteuerbescheinigung für den Zahlungstag. Nach Rz. 1 des Schreibens darf nach Inhalt, Aufbau und Reihenfolge nicht vom Muster abgewichen werden.
- **Inhalt:** Schuldner, Gesellschafter mit Anschrift und Identifikationsnummer, Beschluss, Zahlungstag und Geschäftsjahr, dann Kapitalerträge nach § 43 Abs. 1 Satz 1 Nr. 1 EStG, Kapitalertragsteuer, Soli, Kirchensteuer mit Religionsgemeinschaft und Leistungen aus dem Einlagekonto. Zeilen für andere Kapitalerträge lässt Haben weg, weil sie bei einer Gewinnausschüttung nicht vorkommen.
- **Woher die Angaben kommen:** Beträge, Beschluss und Geschäftsjahr aus der gebuchten Ausschüttung; Anschrift, Identifikationsnummer und Religionsgemeinschaft aus den Angaben zur Körperschaftsteuererklärung des Beschlussjahres; der Schuldner aus den Firmendaten.
- **Was fehlt, steht dort:** Fehlt die Anschrift, die Identifikationsnummer (eine Steuernummer genügt nicht) oder bei Kirchensteuer der Name der Religionsgemeinschaft, zeigt Haben das statt des Links und erzeugt keine unvollständige Bescheinigung. Den Religionsschlüssel aus dem Kirchensteuerabzugsmerkmal braucht nur die Kapitalertragsteuer-Anmeldung; die Bescheinigung verlangt den Namen.
- **Ab dem Zahlungstag:** Weil der Zahlungstag zu bescheinigen ist, gibt es die Bescheinigung erst ab dem Zufluss; zu einer stornierten Ausschüttung gibt es keine.
- **Unterschrift:** Die Bescheinigung ist maschinell erstellt und nennt den Aussteller; eine Unterschrift braucht sie dann nicht (§ 45a Abs. 2 Satz 3 EStG).
- **Übergabe und Aufbewahrung:** Gib jedem Gesellschafter seine Bescheinigung und leg eine Kopie zu den Unterlagen der Ausschüttung. Haben speichert die Bescheinigung nicht, sondern erzeugt sie bei jedem Abruf neu, mit dem Tag des Abrufs als Ausstellungsdatum. Ist eine ausgegebene Bescheinigung falsch, ersetzt die GmbH sie unverzüglich durch eine berichtigte, die als solche gekennzeichnet ist, und meldet die Berichtigung ihrem Betriebsstättenfinanzamt nach § 93c AO ([§ 45a Abs. 5 EStG](https://www.gesetze-im-internet.de/estg/__45a.html)); für eine falsche Bescheinigung haftet sie (Abs. 6). Eine berichtigte Bescheinigung erzeugt Haben nicht.

> [!WARNING]
> Haben fragt die Kirchensteuerabzugsmerkmale nicht selbst beim Bundeszentralamt für Steuern ab (KiStAM-Abfrage, jährlich zwischen 1. September und 31. Oktober); trag sie aus der Antwort ein. Nicht abgedeckt sind Ausschüttungen aus der Kapitalrücklage, verdeckte Gewinnausschüttungen, Gesellschafter im Ausland, Freistellungsaufträge und Nichtveranlagungsbescheinigungen. Die Steuerbescheinigung deckt nur Gesellschafter mit steuerlicher Identifikationsnummer ab, also natürliche Personen; für eine Gesellschaft als Gesellschafterin stellt sie die Steuerberatung aus.

## E-Bilanz (GmbH und UG)

Eine Kapitalgesellschaft übermittelt Bilanz und GuV elektronisch an das Finanzamt (§ 5b EStG), mit derselben Frist wie die Steuererklärungen. Auf der Seite **Jahresabschluss** steht dafür unten der Abschnitt **E-Bilanz**: Haben baut sie aus den Buchungen des Jahres, lässt sie von ERiC prüfen und sendet sie wie die [Jahreserklärungen](jahreserklaerung.md) mit Zertifikat und PIN.

**Taxonomie** (BMF-Schreiben vom 10. Juni 2025 und 8. Juni 2026):

| Wirtschaftsjahr beginnt | Taxonomie | ERiC |
| --- | --- | --- |
| bis 31.12.2026 | HGB-Taxonomie 6.9 | ab 43 |
| ab 01.01.2027 | HGB-Taxonomie 6.10 | ab 45; Echtfälle voraussichtlich ab dem ERiC-Release im Mai 2027 |

Ein Wirtschaftsjahr vom 01.10.2026 bis 30.09.2027 (2027) hat also noch 6.9. Im Rumpfwirtschaftsjahr ([Wirtschaftsjahr](einrichtung.md#rechtsform-einzelunternehmen-gmbh-oder-ug)) beginnt der Zeitraum der E-Bilanz am Gründungsdatum aus den [Angaben zu den Erklärungen](jahreserklaerung.md#körperschaft--und-gewerbesteuererklärung-gmbh-und-ug), und die Taxonomie richtet sich nach diesem Beginn. Im Jahr danach beginnt das Vorjahr der E-Bilanz am Gründungsdatum. Mit einem älteren ERiC nennt der Abschnitt für ein Jahr mit 6.10 einen offenen Punkt und sendet nicht.

**Was gesendet wird:** ein Einzelabschluss nach deutschem Steuerrecht, Kerntaxonomie, GuV nach dem Gesamtkostenverfahren, mit

- **Bilanz und GuV** in der Gliederung der Taxonomie. Die ist feiner als der Kleinst-Abschluss: Umsatzerlöse nach Umsatzsteuer (Regelsatz, ermäßigt, nicht steuerbar, steuerfrei), sonstige Aufwendungen nach Art (Kommunikation, Beratung, Fuhrpark, Werbung …), Anlagen nach Bilanzposition. Hat ein Jahr keine Buchung in der GuV, etwa im Gründungsjahr, steht der Jahresüberschuss mit 0 da; eine leere GuV lehnt ERiC ab.
- **Anlagenspiegel** je Bilanzposition des Anlagevermögens aus dem [Anlagenverzeichnis](anlagen.md): Anschaffungskosten am Jahresanfang, Zugänge, Abgänge, kumulierte AfA und AfA des Jahres. Eine übernommene Anlage bringt ihre Anschaffungskosten mit, die AfA davor ist der Unterschied zum übernommenen Buchwert. GWG und Sammelposten gehen ab, sobald sie abgeschrieben sind.
- **Kontennachweis:** jedes Konto mit Saldo am Jahresende einzeln, mit Nummer, Bezeichnung und Saldo auf seiner Position (§ 5b Abs. 1 EStG, für Wirtschaftsjahre ab 2025).
- **Betriebsvermögensvergleich:** Eigenkapital am Ende des Vorjahres (der EB-Wert der Eigenkapitalkonten aus Vortrag und Eröffnungsbuchung), Einlagen (Buchungen im Haben der Eigenkapitalkonten im Jahr) und Ausschüttungen (Buchungen im Soll). Er muss den Jahresüberschuss der GuV ergeben. Zahlt ihr das Stammkapital im Gründungsjahr ein, bucht das deshalb als normale Buchung, nicht als Eröffnung.
- **Davon-Positionen zu Restlaufzeiten**, sobald sie [bestätigt](#vermerke-unter-der-bilanz) sind: je Gruppe der Forderungen und Verbindlichkeiten (aus Lieferungen und Leistungen, gegenüber Kreditinstituten, gegenüber Gesellschaftern, sonstige) „Restlaufzeit bis 1 Jahr“ und „größer 1 Jahr“ und die Summen über alle Forderungen und Verbindlichkeiten. Die Taxonomie verlangt sie nicht; ohne Bestätigung fehlen sie, und der Abschnitt weist darauf hin.

Den Kontennachweis sendet Haben in 6.9 und 6.10 mit (Technischer Leitfaden 6.10, Tz. B.12.1). In 6.9 geht das nur, wenn in Bilanz und GuV je mindestens ein Konto einen Saldo hat (Technischer Leitfaden 6.9, Tz. B.12); sonst, etwa ohne Buchung in der GuV, sendet Haben stattdessen die Begründung `NoKS`, und ihr reicht den Kontennachweis auf anderem Weg beim Finanzamt ein (BMF-Schreiben vom 10. Juni 2025). Den Gesellschafter führen die Stammdaten als Mussfeld, für eine GmbH ohne Angaben (Tz. B.14.3.1.19).

**Zuordnung der Konten:** Jedes Konto, das Haben selbst bucht, hat eine feste Position, abhängig vom Saldo wie im Kleinst-Abschluss. Dabei gilt:

- Die Zwischenkonten der Umsatzsteuer, etwa für „erstattet bereits Bezahltes“ (SKR03 1548, SKR04 1434) und die geparkte Steuer nach § 13b (SKR03 1725, SKR04 3865), stehen im Soll unter den sonstigen Vermögensgegenständen, im Haben unter den Verbindlichkeiten aus Umsatzsteuer.
- Die [Verrechnungskonten der Umsatzsteuer](umsatzsteuer.md#umbuchung-der-steuerkonten-im-abschluss), auch „Umsatzsteuer laufendes Jahr“ (SKR03 1789, SKR04 3840) aus dem Journal einer Kanzlei, stehen bei den Umsatzsteuerforderungen bzw. Umsatzsteuerverbindlichkeiten.
- Die [nicht steuerbare Einnahme](bank.md#auf-eine-kategorie-buchen) (SKR03 2742, SKR04 4970) sowie [Karten-Cashback und sonstige betriebliche Erträge](bank.md#auf-eine-kategorie-buchen) (SKR03 8603, SKR04 4830) stehen in den sonstigen Erträgen.
- Gesellschafterkonten des DATEV-Kontenrahmens stehen auf den Positionen für Gesellschafter (§ 42 Abs. 3 GmbHG); Ausleihungen an Gesellschafter brauchen einen Anlagenspiegel, den Haben dafür nicht führt.
- Feste Positionen haben auch die Konten, die Haben der [Gewerbesteuer hinzurechnet](#körperschaft--und-gewerbesteuer-gmbh-und-ug), die Erlöse aus dem [Verkauf einer Anlage](anlagen.md#verkauf) und im Eigenkapital gezeichnetes Kapital, Gewinn- und Verlustvortrag und die gesetzliche Rücklage einer UG nach [§ 5a Abs. 3 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__5a.html) (SKR03 0846, SKR04 2930).
- Andere Konten, etwa aus einer manuellen Buchung, kommen auf die Auffangposition ihres Postens. Anlagevermögen, Eigenkapital und Steuern haben keine; ein solches Konto nennt der Abschnitt als offenen Punkt, und die E-Bilanz geht nicht raus, bis es umgebucht ist.

**Senden** wie unter [Abgabe an ELSTER](elster-abgabe.md#direkt-aus-haben): **Nur prüfen** geht schon vor dem Abschluss, echt senden erst, wenn das Jahr [abgeschlossen](#jahresabschluss-gmbh-und-ug) ist. Haben bietet eine Berichtigung an, wenn sich die steuerlichen Anlagenwerte durch [IAB](anlagen.md#investitionsabzugsbetrag-nach--7g-estg) oder [Sonder-AfA](anlagen.md#sonder-afa-nach--7g-estg) ändern; andere Berichtigungen reichst du über die Steuerberatung oder Mein ELSTER ein. Jeder Versuch steht mit Werten, XML und Übertragungsprotokoll im Verlauf.

> [!WARNING]
> Die E-Bilanz verwendet die gebuchten Werte und übernimmt die steuerlichen Abweichungen durch [IAB](anlagen.md#investitionsabzugsbetrag-nach--7g-estg) und [Sonder-AfA](anlagen.md#sonder-afa-nach--7g-estg). Bucht vorher die Rückstellungen für [Körperschaft- und Gewerbesteuer](#körperschaft--und-gewerbesteuer-gmbh-und-ug) und eure übrigen Abschlussbuchungen. Lasst die E-Bilanz von der Steuerberatung ansehen, bevor ihr echt sendet.

### E-Bilanz außerhalb von Haben übermittelt

Übermittelt die Steuerberatung die E-Bilanz, etwa über DATEV, vermerkst du das neben dem Sendekasten unter **Schon anders übermittelt?** mit **Übermittlung vermerken**: Tag der Übermittlung und eine Notiz, wenn du willst. Das geht, sobald das Jahr abgeschlossen ist, und nur, solange Haben die E-Bilanz nicht selbst gesendet hat.

Mit dem Vermerk ist die [Frist](fristen.md) der E-Bilanz erledigt, der Ablauf geht weiter zu „Hinterlegen“, und der Sendekasten fehlt; Haben sendet keine zweite E-Bilanz. Anders als der [Abgabevermerk einer Jahreserklärung](jahreserklaerung.md#abgabe-außerhalb-von-haben-vermerken) fragt er nicht nach Transferticket und Protokoll und lässt sich mit **Vermerk zurücknehmen** löschen. Er steht im Änderungsprotokoll und ändert keine Buchung.
