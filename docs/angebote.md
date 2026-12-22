---
title: "Angebote schreiben und mit einem Klick zur Rechnung machen"
description: >-
  Angebote im selben Editor wie Rechnungen schreiben, als PDF versenden und nach der Annahme mit
  einem Klick in eine E-Rechnung umwandeln; Auftragsbestätigungen und Lieferscheine.
---

# Angebote

Unter **Angebote** schreibst du Angebote mit demselben Editor wie Rechnungen. Nimmt der Kunde an, machst du daraus mit einem Klick eine Rechnung. Das Suchfeld über der Liste filtert nach Nummer, Kunde und Bruttobetrag, ab drei Zeichen auch nach [Positionen und Texten](suche.md#was-sie-findet). Die Suche bleibt beim Neuladen und Teilen der Adresse erhalten.

Rechts in jeder Zeile eines eigenen Angebots stehen dieselben Schnellaktionen wie in der [Rechnungsliste](rechnungen.md#rechnungsliste-und-status), **Entwurf löschen** nur bei Entwürfen. [Importierte Angebote](#importierte-angebote) haben keine.

## Angebot schreiben

**Neues Angebot** öffnet den Editor. Die Felder sind dieselben wie bei der [Rechnung](rechnungen.md#so-gehst-du-vor): Kunde und [Ansprechpartner](kontakte.md#ansprechpartner), Leistungszeitraum, [Bestellnummer](rechnungen.md#bestellnummer-auftrag-und-lieferschein), [Lieferanschrift](rechnungen.md#lieferanschrift), [Umsatzsteuer](rechnungen-umsatzsteuer.md#umsatzsteuer-auf-der-rechnung), Sprache, [Zahlungskonto](rechnungen-zahlung.md#zahlungskonto), [Netto- oder Bruttopreise](rechnungen.md#nettopreise-oder-bruttopreise), [Positionen](rechnungen.md#positionen) mit Beschreibung, Artikelnummer und [Rabatten](rechnungen.md#rabatte), [Gliederung](rechnungen.md#überschriften-zwischensummen-und-paketpreise), [§ 35a EStG](rechnungen-umsatzsteuer.md#arbeits--maschinen--und-fahrtkosten--35a-estg) sowie Kopf- und Fußtext aus [Textbausteinen](rechnungen-texte.md#textbausteine) mit [Platzhaltern](rechnungen-texte.md#platzhalter) wie `{gueltig}`. Zusätzlich hat ein Angebot:

- **Gültig bis**, vorbelegt mit 30 Tagen,
- **optionale** und **alternative** Positionen, die nicht zur Summe zählen (unten),
- einen **Zahlungsplan** (unten),
- **Anhänge** wie AGB oder eine Leistungsbeschreibung (unten).

Die Angebotssumme muss positiv sein. Was du hier einträgst, übernimmt die Rechnung aus dem Angebot (siehe [Antwort und Rechnung](#antwort-und-rechnung)).

Unter den Positionen stehen die Summen. Darunter stehen eingeklappt **Zahlung** (Zahlungskonto, nur mit mehreren Konten), **Zahlungsplan**, **Steuer und Währung**, **Bestellung und Lieferung**, **Sprache** und **Anhänge**, jeweils mit dem Gesetzten oder der Zahl der Teile und Dateien in der Überschrift. Ein gespeicherter Plan ist beim Öffnen aufgeklappt; ein Fehler an einem Feld in einem zugeklappten Abschnitt klappt ihn auf.

- **Vorschau** und **Entwurf als PDF** funktionieren [wie bei der Rechnung](rechnungen.md#vorschau).
- **Kopieren** im Menü **⋯** legt aus einem gespeicherten Entwurf einen neuen an; so hebst du einen Entwurf als Vorlage für ähnliche Angebote auf.
- Bei [ungespeicherten Änderungen](rechnungen.md#ungespeicherte-änderungen) fragt Haben vor dem Verlassen nach, wie bei der Rechnung.

### Angebote in Fremdwährung

Für Kunden im Ausland trägst du bei **Währung** den Code ein, z. B. `CHF`, und die Preise in dieser Währung, wie bei der [Rechnung in Fremdwährung](rechnungen.md#rechnungen-in-fremdwährung). PDF, Vorschau und Auftragsbestätigung zeigen die Beträge in dieser Währung; der Lieferschein trägt keine Preise.

- Ein Angebot trägt **keinen Kurs**: Es wird nicht gebucht. Den Kurs nimmt die Rechnung daraus nach dem Monat der Leistung, wie jede Rechnung in Fremdwährung.
- **Zahlungsplan nur ohne deutsche Umsatzsteuer:** Aus jeder Zeile entsteht eine Abschlagsrechnung, und eine Anzahlung vor Leistung mit deutscher Umsatzsteuer gibt es in Fremdwährung nicht ([Abschläge in Fremdwährung](rechnungen.md#abschläge-in-fremdwährung)). Mit deutscher Steuer rechnest du über alles ab oder teilst die Leistung als Teilleistung ab.
- Bei **Ist-Versteuerung** geht ein Angebot in Fremdwährung nur ohne deutsche Umsatzsteuer, also an Unternehmen im Ausland. Mit deutscher Umsatzsteuer lehnt Haben es beim Festschreiben ab, mit demselben Grund wie die Rechnung daraus.
- Liste und Seite des Angebots zeigen den Betrag in seiner Währung; die Zeile über der Liste summiert je Währung, ohne Umrechnung.

### Optionale und alternative Positionen

Wie in Lexware Office bietest du Wahlmöglichkeiten an:

- **Optional** ist eine Zusatzleistung, die der Kunde dazu bestellen kann, etwa eine Schulung.
- Eine **Alternative** ist eine andere Variante der Position darüber, ihrer Hauptposition, etwa „Website mit Shop“ statt „Website“. Der Kunde nimmt genau eine Variante.

So legst du sie an:

- **Alternative hinzufügen** unter einer Position legt eine Alternative an; sie trägt die Nummer der Hauptposition mit Buchstaben, etwa 1a. Eingerückt und mit einer Linie davor steht sie unter ihrer Hauptposition. Sie wandert mit ihrer Hauptposition. Mehrere Alternativen tauschst du untereinander am Griff vor ihrer Nummer.
- **Optionale Position hinzufügen** daneben legt eine optionale Position an; ebenso **Optionale Position** am Pfeil von **Position hinzufügen**.
- Im Menü `⋯` der Position stellst du um: **Als optional anbieten** und zurück mit **Als feste Position anbieten**, auch bei einer Alternative. Folgen ihr weitere Alternativen, wählst du: Sie rückt als feste Position hinter die Hauptposition und deren Alternativen, oder sie bleibt an ihrer Stelle und die folgenden Alternativen gehören dann zu ihr. Mindestens eine Position muss zur Summe zählen.

Beide zählen nicht zur Angebotssumme, auch nicht für Gesamtrabatt und Zahlungsplan. Im PDF steht darüber „Optional“ bzw. „Alternative zu Pos. 1“ und unter dem Betrag „nicht in der Angebotssumme“.

Auf dem festgeschriebenen Angebot hältst du unter **Auswahl des Kunden** fest, was er nimmt: optionale Positionen per Haken, je Hauptposition eine Variante. Rechnung, Abschläge, Auftragsbestätigung und Lieferschein übernehmen nur die gewählten Positionen, ohne Auswahl die Hauptpositionen. Sobald eine Rechnung zum Angebot festgeschrieben ist, ist die Auswahl fest; nach dem Storno dieser Rechnung lässt sie sich wieder ändern.

### Zahlungsplan

Bei größeren Aufträgen legst du im Abschnitt **Zahlungsplan** fest, in welchen Teilen abgerechnet wird, z. B.:

| Nr. | Bezeichnung | Anteil | Fällig bei |
| --- | --- | --- | --- |
| 1 | Anzahlung | 30 % | Auftragserteilung |
| 2 | Abschlag | 40 % | Lieferung |
| 3 | Schlussrechnung | Rest | Abnahme |

- Je Zahlung ein **Prozentsatz** des Angebotsbetrags oder ein **fester Betrag** im Preismodus des Angebots.
- Die letzte Zahlung ist immer der **Rest**; ihn rechnet die Schlussrechnung ab. Höchstens 12 Zahlungen.
- Die **Fälligkeit** ist Text, etwa „Lieferung“.
- **Vorlage übernehmen** setzt einen Plan aus den [Vorlagen](einrichtung.md#vorlagen-für-den-zahlungsplan) ein, ab Werk 30/40/30 und 50/50.
- Der Plan steht im Angebots-PDF unter den Summen; mit **Zahlungsplan auch in der Auftragsbestätigung** auch dort.

Bei mehreren Steuersätzen teilt sich jede Zahlung anteilig auf: Bei 7.000 € zu 19 % und 3.000 € zu 7 % ergeben 30 % also 2.100 € und 900 €.

Ist das Angebot angenommen, rechnet die [Liquiditätsvorschau](liquiditaet.md#abschläge-aus-zahlungsplänen) mit den noch nicht festgeschriebenen Abschlägen.

### Anhänge

PDF-Dateien wie AGB, Widerrufsbelehrung oder eine Leistungsbeschreibung hängst du im Entwurf an, genau wie [an einer Rechnung](rechnungen.md#zusätzliche-anhänge), höchstens zehn je Angebot. Beim Versand wählst du, welche mitgehen.

- Was mit fast jedem Angebot mitgeht, hinterlegst du einmal als [Standardanhang](einrichtung.md#standardanhänge-für-angebote). Neue Angebote haben ihn dann schon; bestehende Entwürfe bekommen ihn nicht.
- Mit dem Festschreiben sind die Anhänge gesperrt.
- In die Rechnung aus dem Angebot gehen sie nicht über.

### Festschreiben

**Festschreiben** vergibt die Nummer und erzeugt das PDF:

- Angebote haben einen eigenen Nummernkreis, ab Werk `AN-2026-001` ([Nummernformat](einrichtung.md#nummernformat)).
- Das PDF hat dasselbe Layout wie die Rechnung, mit dem Satz „Dieses Angebot gilt bis zum …“ oder deinem eigenen aus den [Firmendaten](einrichtung.md#firmendaten). Eine E-Rechnung gibt es für Angebote nicht.
- Gebucht wird nichts: Ein Angebot ist kein Geschäftsvorfall.

Ein festgeschriebenes Angebot ändert sich nicht mehr. Für eine geänderte Fassung desselben Angebots gibt es [Revisionen](#neue-revision). **Kopieren** legt dagegen einen neuen Entwurf ohne Bezug zum Original an, der beim Festschreiben eine neue Nummer bekommt. Er übernimmt alles außer Datum, „Gültig bis“ und Leistungszeitraum: Das Datum ist heute, „Gültig bis“ hat dieselbe Laufzeit wie bisher.

### Neue Revision

Ändert sich nach dem Versand etwas, etwa ein Preis oder die Gültigkeit, legt **Neue Revision** am festgeschriebenen Angebot einen Entwurf mit dessen Inhalt an. Datum und „Gültig bis“ sind neu wie beim Kopieren, der Leistungszeitraum bleibt.

- Beim Festschreiben trägt die Revision die Nummer des Angebots mit Zusatz: `AN-2026-004 Rev. 2`, danach `Rev. 3`. Der Nummernkreis zählt dafür nicht weiter. Rechnung und Auftragsbestätigung aus der Revision nennen diese Nummer.
- Die bisherige Fassung bekommt den Status **Ersetzt**. Sie bleibt unverändert samt PDF abrufbar. Eine Antwort des Kunden lässt sich an ihr nicht mehr festhalten oder zurücknehmen, abrechnen oder per E-Mail senden lässt sie sich auch nicht. Beide Seiten verweisen aufeinander.
- Eine Revision geht an denselben Kunden.
- Auch nach Ablauf oder Ablehnung gibt es eine neue Revision, nicht aber, solange das Angebot angenommen ist oder es dazu eine Rechnung (auch einen Entwurf oder Abschlag) oder eine Auftragsbestätigung gibt: Diese Belege beziehen sich auf genau diese Fassung, auch wenn die Annahme danach zurückgenommen wurde. Eine stornierte Rechnung zählt nicht.
- Je Fassung gibt es höchstens eine Revision. Liegt ihr Entwurf schon vor, öffnet ihn der Knopf **Revision … bearbeiten** (etwa „Revision 2 bearbeiten“); gelöscht, lässt sich die Revision neu anlegen.

## Per E-Mail senden

**Angebot senden** schickt das PDF über deinen [E-Mail-Zugang](einrichtung-email.md), mit Betreff und Text aus der Vorlage Angebot und den angehakten [Anhängen](#anhänge), [wie bei der Rechnung](rechnungen.md#per-e-mail-versenden). Jeder Versand steht beim Angebot; ✉ in der Liste markiert versendete Angebote. Für Kunden mit Sprache Englisch sind Angebot und E-Mail englisch ([Rechnungen auf Englisch](rechnungen.md#rechnungen-auf-englisch)).

## Antwort und Rechnung

Auf der Seite des Angebots hältst du die Antwort des Kunden fest:

| Status | Bedeutung | Darunter in der Liste |
| --- | --- | --- |
| Entwurf | noch nicht festgeschrieben | – |
| Offen | festgeschrieben, Gültigkeit läuft | wie viele Tage es noch gilt |
| Abgelaufen | keine Antwort und „Gültig bis“ ist vorbei | seit wie vielen Tagen |
| Angenommen | als angenommen markiert; die Rechnung steht an | noch nicht abgerechnet |
| Abgelehnt | als abgelehnt markiert | – |
| Abgerechnet | aus dem Angebot ist eine Rechnung entstanden | Nummer der Rechnung, sobald sie festgeschrieben ist |
| Ersetzt | eine [neue Revision](#neue-revision) ist festgeschrieben | Nummer der Revision |

Bei eingeschaltetem **Rechnungen schreiben** unter [Einstellungen › Bereiche](einrichtung.md#bereiche-ausblenden) legt **Rechnung erstellen** einen Rechnungsentwurf an und markiert das Angebot als angenommen. Der Entwurf übernimmt:

- Kunde, Ansprechpartner, Kopftext, Positionen, Leistungszeitraum, Umsatzsteuer, Währung, Preismodus, Rabatte, Lieferanschrift und Zahlungskonto,
- Bestell- und Lieferscheinnummer, als eigene Auftragsnummer die des Angebots, sonst die Angebotsnummer,
- Datum heute, Zahlungsziel und Skonto wie bei einer neuen Rechnung, das E-Rechnungsformat des Kunden,
- den Hinweis „Gemäß unserem Angebot AN-2026-001 vom …“.

Vor dem Festschreiben passt du den Entwurf an, etwa die tatsächlich geleisteten Stunden. Jedes Angebot lässt sich nur einmal abrechnen; löschst du den Rechnungsentwurf, wieder. Gibt es schon eine [Rechnung zu einer Auftragsbestätigung](#rechnungen-zur-auftragsbestätigung) des Angebots, fehlen hier die Knöpfe für Rechnungen; du rechnest an der Bestätigung weiter ab. Ein abgelehntes Angebot rechnet Haben nicht ab; mit **Antwort zurücknehmen** setzt du es wieder auf offen.

Eigene Werkzeuge lesen Angebote und legen Entwürfe über die [REST-API](api.md#angebote) an; welche Rechte das Token dafür braucht, steht dort.

### In Abschlägen abrechnen

Bei größeren Aufträgen rechnest du das Angebot in Teilen ab ([Abschlags- und Schlussrechnung](rechnungen.md#abschlags--und-schlussrechnung)):

1. **Mit Zahlungsplan:** Die Übersicht **Zahlungsplan** am Angebot zeigt je Zahlung Plan, Rechnung und Status. **Abschlagsrechnung erstellen** legt zu einer Zahlung den Entwurf an, den Betrag anteilig je Steuersatz aus dem Auftrag; im Entwurf kannst du ihn ändern. Je Zahlung gibt es eine Abschlagsrechnung.
2. **Ohne Zahlungsplan:** **Abschlagsrechnung erstellen** legt einen Entwurf mit einer Position zu 0,00 € an; den Betrag trägst du ein.
3. **Schlussrechnung erstellen** erscheint, sobald ein Abschlag festgeschrieben ist. Sie übernimmt alle Positionen des Angebots und zieht die Abschläge **dieses** Angebots ab. Erst sie rechnet das Angebot ab.

Unter **Rechnungen zu diesem Angebot** stehen alle Abschläge und die Schlussrechnung mit Status, darunter wie viel schon abgerechnet ist.

## Importierte Angebote

Angebote aus dem [lokalen JSON-Import](belegimport.md) stehen unter **Verkauf › Angebote**. Öffne eine als **Importiert** gekennzeichnete Zeile für das Original-PDF. Bei offenen Angeboten erfassen **Annehmen** und **Ablehnen** die Kundenantwort für die Liste. Im Archiv steht der ursprüngliche Status.

**Auftragsbestätigung erstellen** steht bei offenen oder angenommenen Angeboten mit eindeutig übernehmbaren Positionen zur Verfügung. Wähle die beauftragten Optionen aus und ordne bei Bedarf einen Kunden zu. Angebote mit Alternativpositionen oder verknüpfter Rechnung sind von der Aktion ausgenommen. Haben schreibt die Bestätigung mit Bezug zur ursprünglichen Angebotsnummer fest und erfasst bei einem offenen Angebot die Annahme. Den [Rechnungsentwurf erstellst du an der Auftragsbestätigung](#rechnungen-zur-auftragsbestätigung).

Mit **Als Entwurf übernehmen** legst du ein neues Angebot auf Basis des Originals an. Es ersetzt die importierte Zeile in der Angebotsliste. Das Original bleibt im Archiv. Setze den Vorgang am Entwurf oder an der bereits erstellten Auftragsbestätigung fort. Sind die Positionen nicht eindeutig übernehmbar, beginnt der Entwurf ohne Positionen.

## Auftragsbestätigung und Lieferschein

In den Listen haben Auftragsbestätigungen und festgeschriebene Lieferscheine **PDF herunterladen** und **Drucken**, Lieferschein-Entwürfe **Entwurf löschen** im Menü `⋯`.

Eine **festgeschriebene Auftragsbestätigung** hat eine eigene Nummer, ab Werk `AB-2026-001` ([Nummernformat](einrichtung.md#nummernformat)), und ein gespeichertes PDF. Sie bucht nichts und erzeugt keine Rechnung. Du legst sie an:

- **direkt** unter **Verkauf › Auftragsbestätigungen** mit Kunde, Belegdatum und Positionen wie im Rechnungseditor. Wähle Artikel aus dem Katalog oder gib sie von Hand ein. [Rabatte je Kunde](rechnungen-texte.md#rabatte-je-kunde) gelten auch hier. Die Bestellnummer des Kunden steht eingeklappt unter **Bestellung**.
- **aus einem angenommenen Angebot** mit **Bestätigung festschreiben** unter **Antwort des Kunden**: mit der Auswahl des Kunden, Preisen, Rabatten und Lieferanschrift, auf Wunsch mit Zahlungsplan; das Belegdatum liegt frühestens am Tag der Annahme. Zu einem Angebot kann es mehrere geben.
- über die [REST-API](api.md#auftragsbestätigungen).

Außerdem gibt es bei einem angenommenen Angebot die **Auftragsbestätigung (PDF)** auf Abruf, mit den Positionen nach der Auswahl des Kunden, datiert auf den Tag der Annahme. Sie entsteht bei jedem Abruf neu, bucht nichts und nimmt Firma und Kunde aus dem aktuellen Stand ([Pflichtangaben](rechnungen.md#pflichtangaben-einer-gmbh-oder-ug)).

### Lieferscheine

Lieferscheine legst du an einer festgeschriebenen Auftragsbestätigung an, beliebig viele, etwa für Teillieferungen, an einer festgeschriebenen Rechnung oder ohne beides (unten). Entwürfe zu einer Bestätigung und ohne sie legt auch eine Integration über die [REST-API](api.md#lieferscheine) an:

- **Entwurf:** Er übernimmt die Positionen mit der noch offenen Menge und als Fußtext den [Standard-Textbaustein](rechnungen-texte.md#standard-je-belegart). Datum, Lieferdatum, Lieferanschrift (ab Werk die der Bestätigung), Mengen, je Position mit **Beschreibung ergänzen** etwa Seriennummern und den Fußtext änderst du bis zum Festschreiben; eine Position mit Menge 0 steht nicht darauf. Mehr als offen geht, mit einem Hinweis.
- **Entwurf speichern** und **Festschreiben** stehen im Seitenkopf, am Handy in der Leiste unten, **Entwurf löschen** im Menü **⋯** daneben. **Vorschau** zeigt den Lieferschein, wie du ihn gerade eingibst, angeheftet oder als Überblendung wie bei der [Rechnung](rechnungen.md#vorschau), ohne Gestaltung. **Entwurf speichern** geht erst mit Änderungen. Bei [ungespeicherten Änderungen](rechnungen.md#ungespeicherte-änderungen) fragt Haben vor dem Verlassen nach.
- **Festschreiben** gibt die nächste Nummer, ab Werk `LS-2026-001` ([Nummernformat](einrichtung.md#nummernformat)), und speichert das PDF.
- **Stornieren** hebt die Lieferung auf: Der Lieferschein bleibt mit seinem PDF erhalten, ist als storniert erkennbar und zählt nicht mehr als geliefert. **Korrigieren** legt einen neuen Lieferschein mit denselben Mengen an, den du vor dem Festschreiben änderst; festgeschrieben verweist er auf den alten und zählt statt seiner. Wird eine Korrektur storniert, bleibt auch der ersetzte Lieferschein unwirksam; die Mengen sind offen und für eine neue Lieferung legst du einen neuen Lieferschein an.
- Als **geliefert** zählt nur, was auf festgeschriebenen Lieferscheinen steht, die weder storniert noch ersetzt sind. Ist zu einem Angebot ein solcher Lieferschein festgeschrieben, lässt sich „angenommen“ nicht mehr zurücknehmen.

**Ohne Auftragsbestätigung**, etwa für ein Leih- oder Vorführgerät, legst du einen Lieferschein mit **Neuer Lieferschein** unter **Verkauf › Lieferscheine** an. Er geht an einen **Kunden aus den Kontakten**, mit seiner Lieferanschrift, oder an einen **Empfänger ohne Kontakt**, den du nur für diesen Lieferschein eintippst. Bei einem Kunden gilt die Sprache aus dem Kontakt, für einen Empfänger ohne Kontakt ist der Lieferschein auf Deutsch.

- Die Positionen trägst du frei ein oder wählst einen Artikel, jede mit einer Menge über 0.
- Wie in der Rechnung verschiebst du sie am Griff vorn, auch mit der Tastatur, und gliederst sie mit **Überschrift**.
- Eine Rückgabe vermerkst du in der Beschreibung der Position oder im Fußtext.

Nummer, Vorschau, Entwurf löschen, Festschreiben, Stornieren und Korrigieren sind beim Lieferschein ohne Auftragsbestätigung wie oben, nur zählt keine Menge als geliefert. Enthält das Nummernformat der Lieferscheine `{KUNDENNR}`, geht er nur an einen Kunden aus den Kontakten: Ohne Kundennummer bekäme er keine Nummer.

**Aus einer Rechnung** legt **Lieferschein anlegen** in der Karte **Lieferscheine** der festgeschriebenen Rechnung einen solchen Entwurf an, mit ihren Positionen ohne Preise und ihrer Gliederung, ihrem Kunden und ihrer Lieferanschrift; Lieferdatum ist das Leistungsdatum der Rechnung.

- Die Positionen änderst du wie beim Lieferschein ohne Bestätigung, auch hier zählt keine Menge als geliefert.
- Liegt das Lieferdatum in einem anderen Monat als die Leistung auf der Rechnung, weist Haben am Feld und vor dem Festschreiben darauf hin, sperrt aber nicht. Die Rechnung muss den Zeitpunkt der Lieferung nennen, der Kalendermonat genügt ([§ 14 Abs. 4 Satz 1 Nr. 6 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html), [§ 31 Abs. 4 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__31.html)). Der Hinweis entfällt bei einer Anzahlung und bei einer übernommenen Rechnung ohne Leistungszeitraum.
- Ist das Datum auf der Rechnung falsch, stornierst du sie und schreibst eine neue. **Ersatzrechnung erstellen** passt dafür nicht, sie behält den [Leistungszeitraum](rechnungen-korrigieren.md#rechnung-für-dieselbe-leistung-austauschen). Für Schlussrechnungen gelten [eigene Regeln](rechnungen.md#abschlags--und-schlussrechnung).
- Zu einer Rechnung kann es mehrere geben; die Karte zeigt sie alle mit Status, Storno und Ersatz.

Alle Lieferscheine stehen unter **Verkauf › Lieferscheine**: Entwürfe zuerst, dann die festgeschriebenen, die neuesten zuerst, jeder mit Kunde, Lieferdatum, Bezug (Auftragsbestätigung oder Rechnung) und Status. Die Suche nimmt Nummer, Kunde oder Nummer des Bezugs.

Das PDF zeigt Positionen mit Menge und Text, ohne Preise, mit Bezug auf die Auftragsbestätigung oder Rechnung, Bestell- und Auftragsnummer (beim Lieferschein ohne Bezug entfallen diese drei), der [Lieferanschrift](rechnungen.md#lieferanschrift) und einem Feld für die Empfangsbestätigung; eine Korrektur nennt dort zusätzlich den ersetzten Lieferschein. Lieferscheine buchen nichts. An eine Rechnung an denselben Kunden hängst du sein PDF im Entwurf mit [Lieferschein anhängen](rechnungen.md#zusätzliche-anhänge).

### Rechnungen zur Auftragsbestätigung

Unter **Rechnungen** an der festgeschriebenen Auftragsbestätigung legt **Rechnung erstellen** einen Rechnungsentwurf über alles an, was noch auf keiner Rechnung steht; **Nur Geliefertes berechnen** im Menü daneben nimmt je Position nur, was festgeschriebene Lieferscheine geliefert haben. Eine Integration legt solche Entwürfe über die [REST-API](api.md#rechnung-zur-auftragsbestätigung) an.

- Der Entwurf übernimmt Kunde, Positionen mit Einzelpreis, Rabatt und Steuersatz, Gesamtrabatt, Umsatzsteuer, Leistungszeitraum, Lieferanschrift, Währung (eine Rechnung in Fremdwährung ohne Skonto) und Bestellnummer der Bestätigung, als eigene Auftragsnummer die der Bestätigung oder, wenn sie keine hat, ihre Nummer, und den Hinweis „Gemäß unserer Auftragsbestätigung AB-2026-001 vom …“. Die Mengen änderst du im Entwurf.
- Bei **Nur Geliefertes berechnen** ist der Leistungszeitraum das erste bis letzte Lieferdatum der Lieferungen, die noch auf keiner Rechnung stehen. Bei [Soll-Versteuerung](umsatzsteuer.md#leistungstag-bei-soll-versteuerung) zählt die ganze Rechnung im Monat des letzten Tags: Reichen die Lieferungen über mehrere Monate, kürze im Entwurf Mengen und Zeitraum auf einen Monat und wähle die Funktion für den Rest noch einmal.
- Prüfe den Zeitraum im Entwurf, wenn eine andere Rechnung storniert ist oder vor ihrem Lieferschein entstand: Welche Lieferung zu welcher Rechnung gehört, schließt Haben aus Datum, Menge und Reihenfolge.
- Als **berechnet** zählt je Position, was auf Rechnungen zur Bestätigung steht, auch auf Entwürfen; stornierte zählen nicht, ihre Ersatzrechnung wieder. Mehr als bestätigt geht, mit einem Hinweis an der Bestätigung.
- Beim Anlegen nimmt Haben eine Position mit festem Rabattbetrag nur mit der ganzen Menge, eine Bestätigung mit festem Gesamtrabatt nur auf einmal über alles. Änderst du danach im Entwurf die Menge, passe den Rabatt mit an.
- Ist das Angebot der Bestätigung schon am Angebot abgerechnet (Rechnung aus dem Angebot, Abschlag oder Schlussrechnung), fehlt der Knopf, und die Karte nennt den Grund. Umgekehrt fehlen am Angebot die Knöpfe zur Rechnung, sobald es eine Rechnung zur Bestätigung gibt. Beim Festschreiben prüft Haben das noch einmal, auch für eine Ersatzrechnung nach Storno und einen Abschlag von Hand: Ist das Angebot auf dem anderen Weg schon festgeschrieben abgerechnet, lässt sich die Rechnung nicht festschreiben.
- Gibt es zu einem Angebot mehrere Bestätigungen, gelten sie als Fassungen derselben Bestellung: Abgerechnet wird über eine von ihnen. Hat eine schon eine Rechnung, auch einen Entwurf, fehlt an den anderen der Knopf, und die Karte nennt die Bestätigung, an der du weiter abrechnest. Nach dem Storno ihrer Rechnungen geht es über eine andere.

## Aufbewahrung

Angebote sind Handelsbriefe (§ 257 HGB, § 147 AO) und werden sechs Jahre aufbewahrt.

- Nach dem Festschreiben sind sie unveränderlich und samt Positionen, Anhängen und PDF [versiegelt](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel); nur Antwort des Kunden, Auswahl und Rechnungsbezug ändern sich noch, mit Änderungsprotokoll.
- Im [Jahresarchiv](exporte.md#jahresexport) liegen sie unter `angebote/`, mit `angebote.csv` und den Anhängen.
- Festgeschriebene Auftragsbestätigungen und Lieferscheine lassen sich weder ändern noch löschen; einen Lieferschein stornierst oder korrigierst du wie oben, das Original bleibt.
