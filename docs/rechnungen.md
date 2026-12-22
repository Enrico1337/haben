---
title: "E-Rechnung schreiben: ZUGFeRD und XRechnung"
description: >-
  Ausgangsrechnungen als E-Rechnung schreiben: ZUGFeRD (PDF/A-3, EN 16931) oder XRechnung 3.0 in
  CII oder UBL, festgeschrieben und versiegelt, per Mail versendet.
---

# Rechnungen und E-Rechnung

Haben schreibt Ausgangsrechnungen als E-Rechnung: ZUGFeRD (PDF/A-3 mit eingebettetem XML, Profil EN 16931) oder XRechnung 3.0 in CII- oder UBL-Syntax. Eine Rechnung ist zuerst ein Entwurf, den du beliebig ändern kannst. Mit dem Festschreiben bekommt sie ihre Nummer, PDF und XML werden erzeugt, sie wird gebucht und ist danach unveränderlich. Haben prüft seine E-Rechnungen mit dem offiziellen KoSIT-Validator.

<a id="zahlung-und-mahnung"></a><a id="fälligkeit"></a><a id="skonto"></a><a id="girocode"></a><a id="lastschrift"></a><a id="sammeldatei-für-die-bank"></a><a id="mahnwesen"></a><a id="kontakte"></a><a id="ansprechpartner"></a><a id="rechnungen-und-belege-am-kontakt"></a><a id="sepa-lastschriftmandate"></a>Weitere Seiten zu Rechnungen: [Zahlung und Mahnung](rechnungen-zahlung.md) (Fälligkeit, Skonto, GiroCode, Lastschrift, Mahnwesen), [Artikel, Einheiten und Textbausteine](rechnungen-texte.md), [Umsatzsteuer und Buchung](rechnungen-umsatzsteuer.md), [Stornieren, korrigieren, ausbuchen](rechnungen-korrigieren.md); Kunden und Ansprechpartner unter [Kontakte](kontakte.md).

<img src="screenshot-rechnung.png" alt="Rechnungseditor mit Kunde, Leistungszeitraum, Positionen und Live-Vorschau der Rechnung rechts daneben" width="900">

## Voraussetzungen

Bevor du die erste Rechnung festschreibst, brauchst du:

- **Firmendaten** unter Einstellungen: Firmenname, Anschrift, E-Mail-Adresse, IBAN und Steuernummer oder USt-IdNr. Fehlt etwas, zeigt der Editor oben „Vor dem Festschreiben: …“ mit einem Link „Firmendaten ergänzen“. Siehe [Erste Schritte](einrichtung.md).
- **Einen Kontakt** für den Kunden (siehe [Kontakte](kontakte.md)).
- Für XRechnung zusätzlich eine **Telefonnummer** in den Firmendaten und beim Kunden eine **E-Mail-Adresse** oder **Leitweg-ID**; die Leitweg-ID steht im Kontakt unter **Weitere Angaben**.

## So gehst du vor

Um eine Rechnung anzulegen, schalte **Rechnungen schreiben** unter [Einstellungen › Bereiche](einrichtung.md#bereiche-ausblenden) ein.

1. Unter **Rechnungen** auf **Neue Rechnung** klicken.
2. **Kunde** wählen, nach Name, Kundennummer oder Ort suchen. Fehlt er, legst du ihn unten in der Liste mit **Neuen Kunden anlegen** an, ohne den Entwurf zu verlassen. Format und Skonto kommen vom Kontakt; hat er eine Leitweg-ID und kein Standardformat, stellt Haben auf XRechnung 3.0 (CII) um.
3. **Rechnungsdatum** eintragen, optional **Leistung von** und **Leistung bis**. Sind beide leer, gilt das Rechnungsdatum als Leistungsdatum. Bei einer Zahlung vor der Leistung zählt der eingetragene Tag, siehe [Vorauszahlung](#vorauszahlung-auf-normale-rechnungen).
4. [Positionen](#positionen) erfassen. **Position hinzufügen** übernimmt Einheit und Steuersatz der letzten Zeile. Rechts über den Positionen wählst du **Netto** oder **Brutto** (siehe [Netto- oder Bruttopreise](#nettopreise-oder-bruttopreise)); Vorgabe ist netto. Unter den Positionen fügen **Überschrift**, **Zwischensumme** und **Gesamtrabatt** die [Gliederung](#überschriften-zwischensummen-und-paketpreise) und den [Gesamtrabatt](#rabatte) an. Darunter stehen die Summen wie auf dem Blatt: Summe netto, Umsatzsteuer je Satz und Gesamtbetrag.
5. Optional **Kopftext hinzufügen** über den Positionen und **Fußtext hinzufügen** unter den Summen (je bis 2000 Zeichen). Ein [Standard-Text](rechnungen-texte.md#standard-je-belegart) steht schon da; **Textbaustein einfügen** übernimmt einen gespeicherten Text.
6. Was eine Vorgabe hat, steht unter den Positionen eingeklappt; die Überschrift nennt, was gesetzt ist, etwa „Überweisung, 14 Tage, fällig 28.12.2026“:
   - **Zahlung:** **Zahlungsziel in Tagen** (ganze Tage von 0 bis 120) mit der [Fälligkeit](rechnungen-zahlung.md#fälligkeit), Zahlungsart, [Zahlungskonto](rechnungen-zahlung.md#zahlungskonto) und [Skonto](rechnungen-zahlung.md#skonto). Bei ungültigem Zahlungsziel bleibt die Fälligkeit auch in der Blattvorschau leer, bis du den Wert korrigierst.
   - **Steuer und Währung:** die [Umsatzsteuer](rechnungen-umsatzsteuer.md), im Normalfall „Regulär“, die **Währung** ([Fremdwährung](#rechnungen-in-fremdwährung)), der [Aufbewahrungshinweis](rechnungen-umsatzsteuer.md#aufbewahrungshinweis-bei-grundstücksleistungen) für private Grundstücksleistungen und die Kosten nach [§ 35a EStG](rechnungen-umsatzsteuer.md#arbeits--maschinen--und-fahrtkosten--35a-estg).
   - **Bestellung und Lieferung:** **Bestellnummer**, **Eigene Auftragsnummer**, **Lieferscheinnummer** ([Bestellnummer, Auftrag und Lieferschein](#bestellnummer-auftrag-und-lieferschein)) und eine abweichende [Lieferanschrift](#lieferanschrift).
   - **Rechnungsart, E-Rechnung und Sprache:** **Rechnungsart** ([Abschlags- und Schlussrechnung](#abschlags--und-schlussrechnung)), **E-Rechnungsformat** ([Format wählen](#format-wählen)), [Anhänge in die E-Rechnung](#anhänge-in-der-e-rechnung) und **Sprache** ([Rechnungen auf Englisch](#rechnungen-auf-englisch)).
   - Ein Fehler an einem Feld darin, auch einer vom Server, klappt den Abschnitt auf und setzt den Fokus dorthin.
7. **Speichern** oder direkt **Festschreiben**. Der Dialog nennt Nummer, Kunde und Betrag; erst **Festschreiben** dort führt es aus. Liegt das Rechnungsdatum vor dem der letzten Rechnung im Nummernkreis, weist er darauf hin.

Die Überschrift im Editor nennt die voraussichtliche Nummer; vergeben wird sie erst beim Festschreiben. Einen Entwurf, den du nicht mehr brauchst, entfernst du im Menü **⋯** mit **Entwurf löschen**, am Laptop rechts neben **Festschreiben**, am Handy in der Leiste unten.

### Ungespeicherte Änderungen

Verlässt du den Editor oder ein Formular wie den [Kontakt](kontakte.md) mit Änderungen, die noch nicht gespeichert sind, fragt Haben in einem Dialog nach, ob sie wegsollen: über die Navigation, mit „Zurück“ im Browser und über die Schnellsuche. **Ohne Speichern verlassen** verwirft sie, **Abbrechen** lässt dich mit allen Eingaben auf der Seite. Beim Schließen oder Neuladen des Tabs fragt der Browser. Ein neuer Entwurf, in den du noch nichts eingetragen hast, fragt nicht; nach dem Speichern auch nicht.

### Vorschau

**Vorschau** im Kopf des Editors zeigt die Rechnung so, wie sie gerade im Formular steht, aus derselben Vorlage wie das PDF, mit dem Layout der Belegart ([eigene Layouts](belegvorlagen.md#hochladen-und-zuordnen)). Statt des GiroCodes steht ein Platzhalter, damit niemand eine Vorschau bezahlt. **Schließen** oder Esc bringt dich an dieselbe Stelle im Formular zurück.

- Ist das Fenster breit genug, heftet **Neben Formular anheften** im Menü neben **Vorschau** sie rechts an; **Ausblenden** gibt dem Formular die volle Breite zurück. Haben merkt sich die Wahl in diesem Browser.
- Setzt dein Server das Blatt langsam, erscheint **Aktualisieren**, und das Blatt wird nur auf Klick neu gesetzt.
- **Gestaltung** (Zahnrad) zeigt Layout, Farbe, Schrift, Logo und weitere Optionen neben dem Blatt. Gespeichert wird erst mit **Gestaltung speichern**; schließt du die Vorschau vorher, gehen die Änderungen verloren. Die Gestaltung gilt dann für alles, was ab jetzt erzeugt wird, festgeschriebene PDFs bleiben. Dasselbe stellst du unter [Einstellungen › Beleggestaltung](beleggestaltung.md#logo-und-blatt) ein.

### Entwurf als PDF

**Entwurf als PDF herunterladen** im Menü **⋯** lädt den Entwurf als PDF herunter, etwa zur Prüfung durch die Steuerberatung, sobald ein Kunde gewählt ist. Es entsteht aus derselben Vorlage wie das endgültige PDF.

- Auf jeder Seite steht groß **ENTWURF** (englisch **DRAFT**), im Kopf statt der Nummer „ENTWURF“, statt des [GiroCodes](rechnungen-zahlung.md#girocode) ein Platzhalter.
- Hast du seit dem Speichern etwas geändert, heißt der Eintrag **Speichern und PDF herunterladen**.
- Der Download vergibt keine Nummer, bucht und versendet nichts und bettet kein XML ein.

Das Entwurfs-PDF lädt nur der Inhaber; die [Steuerberatung](steuerberatung.md) sieht keine Entwürfe.

### Bestellnummer, Auftrag und Lieferschein

Viele Auftraggeber verlangen ihre Bestellnummer auf jeder Rechnung und weisen Rechnungen ohne sie zurück; ihre Software sucht sie in einem eigenen Feld der E-Rechnung, nicht im Freitext. Dafür gibt es drei Felder, jedes optional und bis 100 Zeichen:

| Feld | Im PDF (Kopfblock) |
| --- | --- |
| Bestellnummer | Ihre Bestellung (Your order) |
| Eigene Auftragsnummer | Unser Auftrag (Our order) |
| Lieferscheinnummer | Lieferschein (Delivery note) |

- Die Nummern gehören hierher, nicht in den Kopftext: Der Kopftext steht in der E-Rechnung nur als Freitext, den keine Software auswertet.
- Storno und Korrektur übernehmen die Nummern. Eine Rechnung aus einem Angebot übernimmt Bestell- und Lieferscheinnummer und als eigene Auftragsnummer die des Angebots oder die Angebotsnummer.
- Der [Lieferschein](angebote.md#lieferscheine) zur Rechnung zeigt Bestell- und Auftragsnummer.

### Lieferanschrift

Geht die Ware nicht an die Rechnungsanschrift, sondern etwa an ein Lager oder eine Baustelle, wählst du unter **Bestellung und Lieferung** die **Lieferanschrift**:

- **Gespeicherte Anschrift:** eine der [Lieferanschriften am Kontakt](kontakte.md#lieferanschriften); eine Vorgabe dort steht beim Wählen des Kunden schon drin.
- **Abweichende Lieferanschrift:** Empfänger, Straße, PLZ, Ort und Land.

Der Beleg speichert die Lieferanschrift als Kopie und zeigt sie im PDF und in der E-Rechnung. Die Umsatzsteuer richtet sich weiter nach dem Kunden; liegt die Lieferanschrift in einem anderen Land, zeigt der Editor einen Hinweis, und du prüfst die gewählte Umsatzsteuer. Storno, Korrektur, Rechnung aus einem Angebot und Lieferschein übernehmen sie.

### Positionen

Sind [Kostenstellen](buchhaltung.md#kostenstellen) eingerichtet, öffne unter den Positionen **Kostenstellen**. Wähle KOST1, KOST2 oder beide als Vorbelegung für neue Positionen. Mit **Positionen ohne Zuordnung vorbelegen** übernimmst du die Vorgabe auch in bestehende freie Felder. Je Position kannst du die Zuordnung ändern oder auf **Ohne Kostenstelle** setzen. Bereits zugeordnete archivierte Kostenstellen bleiben erhalten. Nur aktive Kostenstellen werden vorbelegt. Die Zuordnung steht im Journal und im DATEV-Buchungsstapel. Bei Anzahlungsanforderungen erfolgt sie an der Schlussleistung. Beim [Rechnungsaustausch](rechnungen-korrigieren.md#rechnung-für-dieselbe-leistung-austauschen) bleiben die ursprünglichen Kostenstellen fest. Bei eingeschalteten [Sphären](buchhaltung.md#sphären) braucht jede Position mit Erlös zum Festschreiben eine KOST1 mit Sphäre, Anzahlungen erst an der Schlussrechnung.

| Feld | Werte |
| --- | --- |
| Bezeichnung | Name der Position, eine Zeile, z. B. `Beratung Softwarearchitektur`. Pflicht. |
| Beschreibung | Über **Beschreibung ergänzen**: mehrzeiliger Text zur Position, bis 2000 Zeichen, im PDF kleiner unter der Bezeichnung. |
| Art.-Nr. | Optional, bis 50 Zeichen, kommt aus dem [Artikelkatalog](rechnungen-texte.md#artikelkatalog) mit. Im PDF als eigene Spalte, wenn eine Position eine Nummer hat; der Schalter **Artikelnummer** unter [Gestaltung](beleggestaltung.md#logo-und-blatt) blendet sie aus. |
| Menge | Bis zu drei Nachkommastellen, z. B. `0,5` oder `152`. Größer als null. |
| Einheit | `Std.`, `Tag`, `Monat`, `Stk.`, `Psch.`, `km` und die [eigenen Einheiten](rechnungen-texte.md#eigene-einheiten) |
| Einzelpreis | z. B. `95,00`. Auch `0,00` geht, etwa für eine kostenlose Lieferung; der Editor weist darauf hin, falls der Preis vergessen ist. Für einen Nachlass nimm den [Rabatt](#rabatte). |
| Rabatt | Optional, als Prozent (`5 %`) oder Betrag (`30`). |
| Steuersatz | 19 %, 7 % oder 0 % |
| Kosten für § 35a EStG | Nur mit dem Haken **Anteil der Arbeits-, Maschinen- und Fahrtkosten ausweisen**, siehe [§ 35a EStG](rechnungen-umsatzsteuer.md#arbeits--maschinen--und-fahrtkosten--35a-estg). |

Der Zeilenbetrag ist Menge mal Einzelpreis, kaufmännisch auf Cent gerundet. Er steht schon, solange die Bezeichnung fehlt, aber blass: Erst eine vollständige Position zählt zur Summe. Die Umsatzsteuer rechnet Haben nach EN 16931 je Steuersatz auf die Summe der Zeilen, nicht je Zeile.

Über jeder Position steht eine Linie mit ihrer Nummer. Die Reihenfolge änderst du am Griff davor: ziehen oder anklicken und **Nach oben** bzw. **Nach unten** wählen. Am Ende der Linie stehen das Menü `⋯` und der Mülleimer.

In einer Rechnung, einem Angebot, einer Auftragsbestätigung, einer Vorlage für wiederkehrende Rechnungen und einem Lieferschein ohne Auftragsbestätigung kopierst du eine Position über **⋯ → Duplizieren**. Die Kopie lässt sich getrennt bearbeiten. Alternativen bleiben bei ihrer Hauptposition. Endet die ursprüngliche Position mit einer Zwischensumme, steht die Kopie dahinter.

### Überschriften, Zwischensummen und Paketpreise

**Überschrift** und **Zwischensumme** unter den Positionen hängen eine Überschrift mit neuer Position bzw. eine Zwischensumme ans Ende. Mitten in der Liste gliedert das Menü `⋯` an jeder Position die Rechnung, etwa für ein Paket, das der Kunde nur zusammen bezahlt:

- **Überschrift darüber einfügen:** eine eigene Zeile über der Position, z. B. „Paket Website“. Sie beginnt eine Gruppe; der Griff an der Überschrift verschiebt die ganze Gruppe. Zeigst du auf die Überschrift, umrahmt ein Rahmen, was mitwandert.
- **Zwischensumme darunter einfügen:** eine Zeile mit der Summe seit der vorigen Zwischensumme, sonst seit der ersten Position; mit gegliederter Nummerierung (unten) ab der Überschrift der Gruppe.
- **Preis ausblenden:** Einzelpreis, Betrag und Rabatt der Position bleiben im PDF leer; sie zählt trotzdem in den Summen. Über der Position steht dann „Preis ausgeblendet“.

Der Mülleimer an einer Überschrift oder Zwischensumme entfernt sie wieder, die Positionen bleiben.

Mit **Positionen nach Überschriften nummerieren (1, 2.1, 2.2)** zählt Haben gegliedert. Beträge, Umsatzsteuer und Buchung ändern sich durch die Gliederung nicht. Auf dem Lieferschein stehen die Überschriften, keine Zwischensummen.

In der E-Rechnung fasst Haben Positionen ohne Preis zu einer Pauschale zusammen, das PDF zeigt sie einzeln; das ist zulässig, solange beide dieselben Leistungen und dasselbe Entgelt je Steuersatz nennen ([Abschn. 14c.1 Abs. 4a UStAE](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf?__blob=publicationFile&v=57), [§ 14 Abs. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)). Steht eine Position ohne Preis allein in ihrer Pauschale, nennt die E-Rechnung ihren Betrag; das zeigt der Editor an der Position.

### Nettopreise oder Bruttopreise

Zwischen Unternehmen sind Nettopreise üblich, das ist die Vorgabe. Wer an Verbraucher verkauft, nennt Endpreise inklusive Umsatzsteuer, z. B. 9,80 € für einen Fotoabzug, die netto oft nicht centgenau zu treffen sind. Mit **Brutto** rechts über den Positionen gibst du die Endpreise direkt ein.

| | Netto (Vorgabe) | Brutto |
| --- | --- | --- |
| Einzelpreis | ohne Umsatzsteuer | mit Umsatzsteuer |
| Berechnung | Summe netto je Steuersatz, Umsatzsteuer darauf | Summe brutto je Steuersatz, Umsatzsteuer daraus herausgerechnet (bei 19 % brutto × 19/119), Netto ist die Differenz |
| Letzte Spalte in Vorschau und PDF | Netto | Brutto |
| Summenblock | Summe netto, Umsatzsteuer je Satz, Gesamtbetrag | Gesamtbetrag (inkl. USt), darunter „darin enthalten“ Netto und Umsatzsteuer je Satz |

- Der Gesamtbetrag stimmt auf den Cent mit den Endpreisen überein; die Steuer kann einen Cent von der Summe der einzelnen Zeilen abweichen, wie EN 16931 es vorsieht.
- Bruttopreise gibt es nur bei „Regulär“.
- Den Preismodus zu wechseln rechnet die eingegebenen Preise nicht um.
- Storno, Korrektur, Rechnungen aus Angebot oder Vorlage und Schlussrechnungen aus einer Abschlagsrechnung übernehmen den Preismodus.
- Die E-Rechnung enthält immer Nettobeträge; Haben verteilt das Netto so auf die Positionen, dass ihre Summe genau stimmt.

### Artikel, Einheiten und Textbausteine

<a id="artikelkatalog"></a><a id="eigene-einheiten"></a><a id="fett-kursiv-unterstrichen-und-listen"></a><a id="textbausteine"></a><a id="standard-je-belegart"></a><a id="platzhalter-in-einleitung-und-hinweis"></a>Artikelkatalog, eigene Einheiten, Formatierung, Textbausteine und Platzhalter stehen unter [Artikel, Einheiten und Textbausteine](rechnungen-texte.md).

### Umsatzsteuer auf der Rechnung

<a id="verkauf-aus-dem-anlagevermögen"></a><a id="buchungen"></a><a id="aufbewahrungshinweis-bei-grundstücksleistungen"></a><a id="arbeits--maschinen--und-fahrtkosten--35a-estg"></a>Welche Umsatzsteuer du wählst, was dann auf der Rechnung steht (auch Aufbewahrungshinweis und § 35a EStG) und wie Haben bucht, steht unter [Umsatzsteuer und Buchung von Rechnungen](rechnungen-umsatzsteuer.md).

### Format wählen

| Auswahl im Editor | Was entsteht |
| --- | --- |
| ZUGFeRD · EN 16931 (PDF mit XML) | PDF/A-3 mit eingebettetem XML (CII, Profil EN 16931). Das XML steht zusätzlich einzeln zum Download bereit. |
| XRechnung 3.0 (CII) | XRechnung als CII-XML; das PDF ist eine Sichtkopie. |
| XRechnung 3.0 (UBL) | XRechnung als UBL-XML; das PDF ist eine Sichtkopie. |

Haben schlägt das Format so vor: Standardformat des Kontakts, sonst XRechnung (CII) bei vorhandener Leitweg-ID, sonst das Standardformat aus den Einstellungen. Als Rat: ZUGFeRD passt für die meisten Kunden, XRechnung nur, wenn der Kunde sie verlangt; im Zweifel CII.

### Was vor dem Festschreiben geprüft wird

Der Editor listet auf, was noch fehlt:

- Firmendaten: Name, Anschrift, E-Mail-Adresse, IBAN, Steuernummer oder USt-IdNr.
- Kunde gewählt, mindestens eine Position.
- Umsatzsteuer passt (siehe [Umsatzsteuer](rechnungen-umsatzsteuer.md#sonderfälle-was-du-prüfst-und-wo-es-gemeldet-wird)), auch zum Kleinunternehmerstatus.
- Als Kleinunternehmer fragt Haben nach, wenn die Rechnung die [Umsatzgrenze](einrichtung.md#kleinunternehmer) überschreiten könnte; ein [Verkauf aus dem Anlagevermögen](auswertungen.md#gesamtumsatz-nach--19-ustg) zählt dabei nicht mit. Bei Abbruch bleibt der Entwurf. Eine wiederkehrende Rechnung mit **Sofort festschreiben** wartet dann als Entwurf auf deine Bestätigung.
- Eine Rechnung braucht einen positiven Gesamtbetrag, eine Rechnungskorrektur einen negativen. Eine Rechnung nur aus Positionen zu 0,00 € lässt sich deshalb nicht festschreiben.
- GmbH und UG: Fehlen [Pflichtangaben](#pflichtangaben-einer-gmbh-oder-ug), zeigt der Editor einen Hinweis; festschreiben geht trotzdem.
- Festgeschrieben wird der Stand, den der Editor zeigt. Hat ihn inzwischen etwas anderes geändert, etwa ein zweiter Tab, die REST-API oder der Abruf eines Wechselkurses, bleibt der Entwurf; lade die Seite neu und prüfe ihn. Das gilt auch für Angebot und Lieferschein.
- Pflichtangaben je Format:

| Angabe | ZUGFeRD | XRechnung |
| --- | --- | --- |
| Name und vollständige Anschrift des Rechnungsstellers | Pflicht | Pflicht |
| E-Mail-Adresse des Rechnungsstellers | Pflicht | Pflicht |
| Steuernummer oder USt-IdNr. | Pflicht | Pflicht |
| Telefonnummer des Rechnungsstellers | – | Pflicht |
| IBAN (bei Rechnungen mit positivem Betrag) | Pflicht | Pflicht |
| Name des Kunden | Pflicht | Pflicht |
| Vollständige Anschrift des Kunden | Pflicht, außer bei einer Kleinbetragsrechnung | Pflicht |
| E-Mail-Adresse oder Leitweg-ID des Kunden | – | Pflicht |
| Bezug zur ursprünglichen Rechnung (Storno, Korrektur) | Pflicht | Pflicht |

**Kleinbetragsrechnung:** Bis 250,00 € brutto genügt eine Rechnung ohne Anschrift des Kunden ([§ 33 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__33.html)), auch als Kleinunternehmer ([§ 34a Satz 2 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__34a.html)). Fehlen am Kontakt Straße, PLZ oder Ort, schreibt Haben eine solche Rechnung trotzdem fest, und der Editor sagt das unter dem Kunden. Auf dem PDF und in der E-Rechnung steht nur, was am Kontakt steht. Das gilt auch für Storno und Korrektur mit einem Betrag bis 250 €. Ausgenommen sind:

- [Reverse Charge](rechnungen-umsatzsteuer.md#sonderfälle-was-du-prüfst-und-wo-es-gemeldet-wird) (EU-Dienstleistung oder Bauleistung, § 13b UStG) und innergemeinschaftliche Lieferung (§ 6a UStG), nach [§ 33 Satz 3 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__33.html);
- in Haben außerdem Rechnungen in einer anderen Währung als Euro und eine Schlussrechnung, deren Gesamtbetrag nach Abzug der Abschläge nicht der der Leistung ist.

## Was beim Festschreiben passiert

Gelingt ein Schritt nicht, bleibt der Entwurf ohne Nummer, und im Nummernkreis entsteht keine Lücke.

1. **Nummer:** fortlaufend je Jahr des Rechnungsdatums, ab Werk `JJJJ-NNN`, also `2026-034` ([Nummernformat](einrichtung.md#nummernformat)).
2. **Anschriften eingefroren:** Absender aus den Firmendaten (bzw. der [abweichenden Postanschrift](einrichtung.md#abweichende-postanschrift)) und Kunde aus dem Kontakt werden mit der Rechnung gespeichert; spätere Änderungen am Kontakt ändern sie nicht.
3. **PDF und XML:** PDF/A-3 aus dem Layout der Belegart ([Eigene Belegvorlagen](belegvorlagen.md)) und die E-Rechnung im gewählten Format. Beide werden nie neu erzeugt.
4. **Buchung:** Haben legt den Buchungssatz an ([Buchungen](rechnungen-umsatzsteuer.md#buchungen)). Ohne Buchung bleiben bei GmbH und UG Anzahlungsanforderungen vor der Leistung und einige Folgebelege, in jeder Rechtsform eine Schlussrechnung, deren Rest die Abschläge ganz decken ([Abschlags- und Schlussrechnung](#abschlags--und-schlussrechnung)).
5. **Gesperrt und versiegelt:** Rechnung, Positionen und [Anhänge](#zusätzliche-anhänge) lassen sich nicht mehr ändern oder löschen; das Siegel schließt die Anhänge ein ([Manipulationserkennung](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel)).

## Pflichtangaben einer GmbH oder UG

Auf allen Geschäftsbriefen einer GmbH oder UG an einen bestimmten Empfänger müssen stehen ([§ 35a Abs. 1 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__35a.html)):

- Rechtsform und Sitz der Gesellschaft,
- Registergericht und Registernummer,
- alle Geschäftsführer und gegebenenfalls der Vorsitzende des Aufsichtsrats, mit Familiennamen und mindestens einem ausgeschriebenen Vornamen.

Angaben zum Kapital sind nicht Pflicht; wer welche macht, muss Stammkapital und ausstehende Einlagen nennen (§ 35a Abs. 1 Satz 2 GmbHG). Haben macht keine.

Haben nimmt die Angaben aus den [Firmendaten](einrichtung.md#firmendaten) und setzt sie in den Fuß aller Belege (Rechnung, Storno, Korrektur, Angebot, Auftragsbestätigung, Lieferschein, Mahnung, Steuerbescheinigung), in die E-Rechnung und als Signatur unter E-Mails. Wie sie im Fuß stehen, steht unter [Pflichtangaben in der Fußzeile](beleggestaltung.md#pflichtangaben-einer-gmbh-oder-ug). Die Rechtsform steht nur davor, wenn der Firmenname sie nicht schon nennt (§ 4, § 5a Abs. 1 GmbHG). Die WEEE-Reg.-Nr. aus den Firmendaten steht in jeder Rechtsform im Fuß und in der E-Rechnung, nicht in der Signatur.

**Hinweis, keine Sperre:** Fehlt etwas, zeigen Firmendaten und Editor einen Hinweis; festschreiben bleibt möglich, etwa für eine Gesellschaft in Gründung ohne Registernummer. Die Rechnung bleibt umsatzsteuerlich gültig, denn § 14 Abs. 4 UStG verlangt die Angaben nicht; fehlende Angaben kann das Registergericht mit Zwangsgeld durchsetzen ([§ 79 Abs. 1 GmbHG](https://www.gesetze-im-internet.de/gmbhg/__79.html)).

**Festgeschriebene Belege bleiben, wie sie sind.** Mahnung und Auftragsbestätigung auf Abruf entstehen dagegen bei jedem Abruf neu, ein Lieferschein zur Rechnung beim Festschreiben, mit Namen, Anschrift und Pflichtangaben aus den aktuellen Firmendaten und dem aktuellen Kontakt, auch zu einer älteren Rechnung. Bankverbindung, Steuernummer und Kundennummer bleiben wie auf der Rechnung.

## Vorauszahlung auf normale Rechnungen

Zahlt der Kunde vor der Leistung, trag den Leistungstag unter **Leistung von** (bei einem Zeitraum zählt **Leistung bis**) ein und ordne die Zahlung mit ihrem tatsächlichen Tag zu. Dann versteuert Haben den Betrag im Voranmeldungszeitraum des Zahlungseingangs, auch bei Soll ([§ 13 Abs. 1 Nr. 1 Buchst. a Satz 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html)); die Restzahlung wird nicht erneut besteuert. Sind beide Felder leer, behandelt Haben eine frühere Zahlung nicht als Vorauszahlung. Das gilt für Rechnungen in Euro mit regulärer deutscher Umsatzsteuer.

Beispiel: Leistung und Rechnung am 20. Januar über 700 € netto und 133 € Steuer, Zahlung am 13. Dezember des Vorjahres: Die 133 € Steuer gehören in die Voranmeldung für Dezember. GmbH und UG führen den Nettobetrag bis zur Leistung als [erhaltene Anzahlung](buchhaltung.md#anzahlungen-vor-leistung); die EÜR bleibt beim Zufluss ([§ 11 Abs. 1 EStG](https://www.gesetze-im-internet.de/estg/__11.html)).

Eine früher ohne Leistungstag festgeschriebene Rechnung stornierst du im Monat der Leistung, stellst sie mit Leistungszeitraum neu aus und ordnest die Zahlung der neuen Rechnung zu. Ist der Monat des Zahlungseingangs schon gemeldet, zeigt die [Umsatzsteuerseite](umsatzsteuer.md) die Abweichung zur Berichtigung.

## Rabatte

Einen Nachlass gibst du in Rechnungen und Angeboten als **Positionsrabatt** oder **Gesamtrabatt** ein, jeweils als Prozent (`10 %`) oder Betrag (`50,00`).

- **Positionsrabatt:** im Feld **Rabatt** der Position. Der Zeilenbetrag ist Menge × Einzelpreis abzüglich Rabatt; ein Betrag darf die Position nicht übersteigen.
- **Gesamtrabatt:** **Gesamtrabatt** unter den Positionen holt das Feld als erste Zeile der Summen; ein gespeicherter steht beim Öffnen da, der Mülleimer davor entfernt ihn. Er gilt für die Summe nach den Positionsrabatten und teilt sich bei mehreren Steuersätzen im Verhältnis der Summen auf.
- Ein Betrag gilt im Preismodus der Rechnung, bei Bruttopreisen also brutto.
- In der Schlussrechnung gilt der Gesamtrabatt nur für die Leistung, nicht für die Abzüge der Abschlagsrechnungen.
- **Skonto** bleibt getrennt: Er gilt für den Betrag nach Rabatt und nur bei früher Zahlung ([Skonto](rechnungen-zahlung.md#skonto)).

Im PDF steht der Positionsrabatt unter der Bezeichnung, der Gesamtrabatt über den Summen; die E-Rechnung enthält beide als Abzüge nach EN 16931. Gebucht wird das Netto nach Rabatt auf das Erlöskonto, ohne eigenes Rabattkonto, denn der Rabatt mindert das Entgelt schon auf der Rechnung (§ 10 Abs. 1 UStG). Wiederkehrende Rechnungen kennen keine Rabatte.

## Rechnungen in Fremdwährung

Für Kunden im Ausland trägst du im Editor unter **Steuer und Währung** bei **Währung** den Code ein, z. B. `USD`, und die Preise in dieser Währung. PDF und E-Rechnung zeigen alle Beträge in dieser Währung, die Umsatzsteuer zusätzlich in Euro, wie es § 14 Abs. 4 Nr. 8 UStG mit Abschn. 14.5 UStAE verlangt.

- Gebucht wird in Euro. Lass **Kurs** leer: Haben nimmt den Umsatzsteuer-Umrechnungskurs des Monats der Leistung. Ist er noch nicht veröffentlicht, bleibt die Rechnung ein Entwurf, bis Haben ihn abgerufen hat oder du einen Kurs einträgst. Mit gestattetem Tageskurs trägst du Kurs und Kursdatum selbst ein.
- Storno und Korrektur übernehmen den Kurs der Rechnung.
- Offene Posten und Auswertungen rechnen in Euro. Zahlt der Kunde umgerechnet etwas anderes, gleichst du die [Kursdifferenz](bank.md#kursdifferenz-bei-fremdwährung) im Bankabgleich aus.
- Bei **Ist-Versteuerung** gehen Rechnungen in Fremdwährung nur ohne deutsche Umsatzsteuer, also an Unternehmen im Ausland. Mit deutscher Umsatzsteuer wäre das Entgelt mit dem Kurs des Zahlungsmonats umzurechnen (Abschn. 16.4 UStAE); solche Rechnungen stellst du in Euro aus.
- In Fremdwährung gibt es keinen GiroCode, keine wiederkehrenden Rechnungen und keine Mahnungen aus Haben. Abschlags- und Schlussrechnungen gehen ohne deutsche Umsatzsteuer und als Teilleistung bei Soll-Versteuerung; eine Anzahlung vor Leistung mit deutscher Umsatzsteuer gibt es nicht ([Abschläge in Fremdwährung](#abschläge-in-fremdwährung)).

## Abschlags- und Schlussrechnung

Bei größeren Aufträgen rechnest du in Teilen ab: zuerst Abschlagsrechnungen, am Ende eine Schlussrechnung über alles.

1. **Abschlagsrechnung:** Neue Rechnung, unter **Rechnungsart, E-Rechnung und Sprache** bei **Rechnungsart** „Abschlagsrechnung“ wählen und den Teilbetrag als Position eintragen, z. B. „1. Abschlag 30 % gemäß Angebot AN-2026-004“. Gibt es ein Angebot, wählst du es unter **Angebot** oder legst den Abschlag im Angebot an ([In Abschlägen abrechnen](angebote.md#in-abschlägen-abrechnen)); mit [Zahlungsplan](angebote.md#zahlungsplan) rechnet Haben den Betrag selbst aus.
2. **Schlussrechnung:** In der Abschlagsrechnung bzw. im Angebot **Schlussrechnung erstellen** oder bei einer neuen Rechnung „Schlussrechnung“ wählen. Haben schlägt die offenen Abschlagsrechnungen des Angebots, sonst des Kunden zum Abzug vor; per Häkchen wählst du sie ab oder an. Unter **Positionen** steht die gesamte Leistung, die Abzüge setzt Haben je Abschlagsrechnung und Steuersatz darunter.

Wann die Umsatzsteuer entsteht ([§ 13 Abs. 1 Nr. 1 Buchst. a UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html), [Abschnitt 13.5 UStAE](https://ao.bundesfinanzministerium.de/usth/2023/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-13/ae-13-5.html)):

- **Anzahlung vor Leistung** (Vorgabe): Die Steuer entsteht mit dem Zahlungseingang, bei Teilzahlung anteilig, bei Soll spätestens mit der Schlussleistung. Bei steuerfreien Umsätzen und Ausfuhr meldet erst die Schlussrechnung die ganze Leistung in [Kz 48 bzw. 43](umsatzsteuer.md#umsätze-ohne-steuer-kz-21-41-43-45-und-48).
- **Teilleistung bereits erbracht:** Haken setzen und den Leistungstag unter **Leistung von** eintragen (bei einem Zeitraum zählt **Leistung bis**), nicht nach dem Rechnungsdatum. Bei Soll entsteht die Steuer mit der Teilleistung.
- **Schlussrechnung:** Es zählt der eingetragene Leistungstag, sonst das Rechnungsdatum. Aus einem Angebot schlägt der Entwurf heute vor; trag vor dem Festschreiben den tatsächlichen Tag ein. Bei Soll wird dann auch die Steuer auf noch unbezahlte Anzahlungen fällig. Nach einem Wechsel der Versteuerungsart gilt das Verfahren des Leistungsjahres ([UStAE 13.6 Abs. 3](https://ao.bundesfinanzministerium.de/usth/2023/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-13/ae-13-6.html)).

GmbH und UG buchen eine Anzahlungsanforderung erst mit der Zahlung, als erhaltene Anzahlung; Buchung und Bilanzierung stehen unter [Anzahlungen vor Leistung](buchhaltung.md#anzahlungen-vor-leistung). Eine Bank- oder Barzahlung vor dem Leistungstag einer solchen Schlussrechnung lässt sich nicht zuordnen; nimm dafür eine Abschlagsrechnung.

**Schlussrechnung bei GmbH und UG ersetzen:** Das Storno einer Schlussrechnung nimmt die erbrachte Leistung nicht zurück. Einen Ersatz nach dem Storno nimmt Haben nur mit denselben Abschlägen, demselben Kunden, derselben Steuerbehandlung, demselben Leistungstag und denselben Beträgen je Satz an; bisherige Zahlungen zählen auf den offenen Rest, das Storno eröffnet keine Erstattung. Eine echte Entgeltminderung braucht eine eigene, datierte [Korrektur](rechnungen-korrigieren.md) ([§ 17 Abs. 1 Satz 8 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html)).

Regeln:

- Abziehen lassen sich nur festgeschriebene, nicht stornierte Abschlagsrechnungen desselben Kunden mit derselben Umsatzsteuer-Behandlung, jede nur einmal.
- Das Angebot einer Rechnung muss festgeschrieben sein, zum selben Kunden gehören und darf weder abgelehnt noch durch eine [neue Revision](angebote.md#neue-revision) ersetzt sein.
- Eine Schlussrechnung zu einem Angebot muss alle festgeschriebenen Abschläge dieses Angebots abziehen.
- Ist ein Angebot mit einer Schlussrechnung oder einer Rechnung über alles abgerechnet, lässt sich keine weitere Rechnung dazu festschreiben, bis diese storniert ist.
- Die Abschläge dürfen die Gesamtleistung nicht übersteigen; ein Rest von 0 € ist erlaubt.
- Eine abgezogene Abschlagsrechnung lässt sich erst stornieren, wenn die Schlussrechnung storniert ist.

### Abschläge in Fremdwährung

Für Kunden im Ausland rechnest du auch in Abschlägen ab, wenn keine deutsche Umsatzsteuer anfällt, etwa bei einer Leistung an einen Kunden in der Schweiz. Ebenso geht eine **Teilleistung** mit deutscher Umsatzsteuer bei Soll-Versteuerung: Ihre Steuer entsteht mit der Leistung, der Kurs ist der des Leistungsmonats.

Eine **Anzahlung vor Leistung mit deutscher Umsatzsteuer** gibt es in Fremdwährung nicht. Ihre Steuer entsteht erst mit der Zahlung, umgerechnet mit dem Kurs des Monats, in dem das Geld kommt ([§ 13 Abs. 1 Nr. 1 Buchst. a Satz 4](https://www.gesetze-im-internet.de/ustg_1980/__13.html), [§ 16 Abs. 6 Satz 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__16.html)). Dieser Monat steht beim Ausstellen der Abschlagsrechnung noch nicht fest, und die Rechnung muss ihren Steuerbetrag in Euro zeigen ([Art. 230 MwStSystRL](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:32006L0112), [§ 14 Abs. 4 Nr. 8 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)). Rechne dann in Euro ab oder teile die Leistung als Teilleistung ab; Haben sagt es beim Festschreiben.

- Abziehen lässt eine Schlussrechnung nur Abschlagsrechnungen **derselben Währung**.
- Ohne deutsche Umsatzsteuer rechnet Haben die Anzahlung zum Kurs der Abschlagsrechnung um, auch wenn der Kunde erst im Folgemonat zahlt. Für den Rest gilt der Kurs der Schlussrechnung.
- Bei GmbH und UG bucht Haben die vollständig bezahlte Anzahlung bis zur Leistung mit dem Euro-Betrag der Abschlagsrechnung als [erhaltene Anzahlung](buchhaltung.md#anzahlungen-vor-leistung). Die [Kursdifferenz](bank.md#kursdifferenz-bei-fremdwährung) zum Bankeingang ist am Zahlungstag Aufwand oder Ertrag. Liegt zwischen Zahlung und Leistung ein Jahreswechsel, stimme diesen Ansatz mit deiner Steuerberatung ab.
- In den [Kennzahlen 43, 45 und 48](umsatzsteuer.md#umsätze-ohne-steuer-kz-21-41-43-45-und-48) setzt Haben für Anzahlung und Rest dieselben Euro-Beträge an wie im Journal.
- Ein [Angebot in Fremdwährung](angebote.md#angebote-in-fremdwährung) bekommt seinen Zahlungsplan nur ohne deutsche Umsatzsteuer.

## Rechnungen auf Englisch

Für Kunden im Ausland stellst du im Kontakt **Sprache von Rechnungen und Angeboten** auf Englisch; im Editor änderst du sie je Beleg unter **Rechnungsart, E-Rechnung und Sprache** bei **Sprache**. Auf Englisch erscheinen:

- im PDF Titel, Beschriftungen, Einheiten, Datumsangaben („10 Sept 2026“), Beträge („€1,190.00“), Zahlungsaufforderung, Hinweise zur Umsatzsteuer und Fußzeile,
- Betreff und Text der E-Mail aus der englischen [Vorlage](#per-e-mail-versenden),
- Positionen aus dem Artikelkatalog, wenn der Artikel englische Texte hat.

Storno und Korrektur übernehmen die Sprache der Rechnung, wiederkehrende Rechnungen die des Kontakts. Mahnungen bleiben deutsch. Eigene Texte erscheinen so, wie du sie schreibst.

## Wiederkehrende Rechnungen

Für Pauschalen, Wartungsverträge oder Hosting legst du unter **Rechnungen › Wiederkehrend › Neue Vorlage** eine Vorlage an. Haben erzeugt daraus zu jedem Termin eine Rechnung.

Der Editor ist aufgebaut wie der für Rechnungen: oben Name der Vorlage und Kunde, dann die Termine, darunter die Positionen mit Summen. Zahlung, Steuer, E-Rechnung und was am Termin passiert stehen eingeklappt darunter.

| Feld | Bedeutung |
|---|---|
| Name der Vorlage | für die Liste, Pflicht |
| Intervall | wöchentlich, alle 2 oder 4 Wochen, monatlich, alle 2 Monate, vierteljährlich, halbjährlich, jährlich oder mit eigenem Abstand **alle … Monate** bzw. **alle … Jahre** |
| Nächste Rechnung am | Rechnungsdatum des nächsten Termins. Fehlt der Tag im Zielmonat, gilt das Monatsende. |
| Letzte Rechnung bis | optional. Danach entstehen keine Rechnungen mehr, und die Vorlage wird inaktiv. |
| Leistungszeitraum | **Laufender Zeitraum:** ab dem Rechnungsmonat (Vorauszahlung). **Vergangener Zeitraum:** die Monate davor (Abrechnung). **Bis zum Rechnungsmonat** (bei Wochen **Bis zum Rechnungsdatum**): bis einschließlich Rechnungsmonat. **Kein Leistungszeitraum:** es gilt das Rechnungsdatum. |
| Am Termin | **Als Entwurf anlegen:** du prüfst und schreibst selbst fest. **Sofort festschreiben:** Nummer, PDF, E-Rechnung und Buchung. **Festschreiben und per E-Mail senden** schickt sie dazu an den Kunden ([Versand](#per-e-mail-versenden)). Ohne Häkchen bei **Vorlage aktiv** entstehen keine Rechnungen. |
| Kunde, Kopftext, Positionen, Netto oder Brutto, Fußtext, Zahlungsziel, E-Rechnung, Umsatzsteuer, Aufbewahrungshinweis, § 35a EStG | wie im Rechnungseditor |
| Zahlungsart | Überweisung oder SEPA-Lastschrift ([Lastschrift](rechnungen-zahlung.md#lastschrift)) |

Unter **Kostenstellen je Position** kannst du KOST1 und KOST2 für jede Position wählen. Neue Rechnungen übernehmen die Zuordnung aus der Vorlage. Beim Festschreiben geht sie mit der jeweiligen Position ins Journal und in den DATEV-Export. Änderungen an der Vorlage gelten für künftige Rechnungen. Ist eine zugeordnete Kostenstelle archiviert, zeigt die Vorlage den Fehler. Wähle eine verfügbare Kostenstelle oder entferne die Zuordnung. Der Termin bleibt fällig. Bei eingeschalteten [Sphären](buchhaltung.md#sphären) wähle in der Vorlage für jede Position mit Erlös eine KOST1 mit Sphäre, sonst lässt sich die Rechnung nicht festschreiben.

In Kopftext, Überschriften, Bezeichnung und Beschreibung der Positionen und Fußtext ersetzt Haben zusätzlich zu den [Platzhaltern für den Belegtext](rechnungen-texte.md#platzhalter):

| Platzhalter | Beispiel |
|---|---|
| `{monat}` | November |
| `{jahr}` | 2026 |
| `{quartal}` | Q4 |
| `{zeitraum}` | November 2026, bei mehreren Monaten Oktober – Dezember 2026, bei Wochen 23.11.2026 – 29.11.2026 |

Bezug ist der Leistungszeitraum, sonst das Rechnungsdatum: „Wartung {monat} {jahr}“ wird zu „Wartung November 2026“. **Nächste Rechnung** neben dem Formular, in schmaleren Fenstern darunter, zeigt sie mit ihrem Leistungszeitraum.

- Fällige Rechnungen entstehen spätestens eine Stunde nach dem Termin; war Haben aus, holt es verpasste Termine mit ihrem Datum nach. **… fällige jetzt anlegen** in der Liste startet den Lauf sofort.
- Der Lauf nimmt sich die Vorlagen nach **Nächste Rechnung am** vor, bei gleichem Datum nach dem Namen. Mit **Sofort festschreiben** bekommen die Rechnungen in dieser Reihenfolge ihre Nummern; die nachgeholten Termine einer Vorlage sind alle dran, bevor die nächste Vorlage folgt.
- Scheitert das Festschreiben, etwa weil die IBAN fehlt, bleibt ein Entwurf. Scheitert nur der Versand, ist die Rechnung festgeschrieben und du schickst sie von Hand. Die Vorlage zeigt den Fehler.
- Eine Vorlage mit erzeugten Rechnungen kannst du deaktivieren, eine ohne löschen (**⋯ › Vorlage löschen**).
- Vorlagen aus sevDesk, FastBill und MOCO kommen pausiert an ([sevDesk](sevdesk.md#wiederkehrende-rechnungen), [FastBill](fastbill.md#wiederkehrende-rechnungen), [MOCO](moco.md#wiederkehrende-zusatzleistungen)).

## Rechnungsliste und Status

Die Liste unter **Rechnungen** zeigt Nummer, Kunde, Datum, Bruttobetrag und Status, neueste zuerst; ein Klick öffnet PDF, Angaben und Zahlungen. Das Suchfeld filtert nach Nummer, Kunde, Bestell- und Auftragsnummer und Betrag, ab drei Zeichen auch nach [Positionen und Texten](suche.md#was-sie-findet). Überfällige Rechnungen sind farbig hinterlegt, ✉ markiert per E-Mail versendete.

Rechts in jeder Zeile lädt **PDF herunterladen** das PDF, **Drucken** öffnet es in einem neuen Tab. Das Menü `⋯` öffnet die Rechnung, legt mit **Kopieren** einen neuen Entwurf an (wie **Kopieren** an der [festgeschriebenen Rechnung](#festgeschriebene-rechnung)) und löscht einen Entwurf nach einer Rückfrage. Am Handy stehen alle diese Aktionen im Menü `⋯`.

Wähle ein Jahr, Quartal, einen Monat oder einen eigenen **Zeitraum** nach Rechnungsdatum. Bei Entwürfen zählt das eingetragene Datum. **Offen** umfasst auch teilbezahlte und überfällige Rechnungen. Die Zahl bei **Überfällig** berücksichtigt Zeitraum und Suche. **Erledigt** zeigt bezahlte, ausgebuchte und stornierte Rechnungen. Stornorechnungen und Korrekturen siehst du nur unter **Alle**. Beim Neuladen, Zurückgehen und Teilen der Adresse bleiben die Filter erhalten. **Filter zurücksetzen** löscht auch die Suche.

Den Status leitet Haben aus den Zuordnungen im Bankabgleich und den Bareinnahmen im Kassenbuch ab.

| Status | Bedeutung | Darunter |
| --- | --- | --- |
| Entwurf | Noch nicht festgeschrieben, ohne Nummer. | – |
| Offen | Festgeschrieben, nicht fällig, noch keine Zahlung zugeordnet. | fällig am |
| Teilbezahlt | Ein Teil ist bezahlt, die Fälligkeit ist noch nicht überschritten. | gezahlt von brutto |
| Bezahlt | Der volle Betrag ist im Bankabgleich zugeordnet oder bar eingenommen, gegebenenfalls abzüglich Skonto. | Tag der letzten Zahlung |
| Ausgebucht | Erledigt, mit einem Forderungsausfall (siehe [Ausbuchen](rechnungen-korrigieren.md#ausbuchen)). | als Forderungsausfall |
| Überfällig | Fälligkeit überschritten und noch etwas offen. | seit wie vielen Tagen, bei Teilzahlung mit dem offenen Rest |
| Storniert | Zu dieser Rechnung gibt es eine festgeschriebene Stornorechnung. | Nummer der Stornorechnung |
| Storno | Die Stornorechnung selbst. | Nummer der stornierten Rechnung |
| Korrektur | Eine Rechnungskorrektur. | Nummer der korrigierten Rechnung |

## Festgeschriebene Rechnung

Die Detailseite zeigt das PDF, die Eckdaten, unter **Im Journal** die Buchungen und den Anfang der Prüfsumme des PDFs. **PDF öffnen** zeigt es in einem eigenen Tab. Hervorgehoben ist der nächste Schritt: **Rechnung senden**, solange sie noch nicht beim Kunden ist, **Zahlungserinnerung erstellen** bzw. **Nächste Mahnstufe**, sobald sie überfällig ist und das [Mahnwesen](rechnungen-zahlung.md#mahnwesen) eingeschaltet ist, oder bei einer stornierten Rechnung **Ersatzrechnung erstellen** ([Ersatzrechnung](rechnungen-korrigieren.md#rechnung-für-dieselbe-leistung-austauschen)).

- **PDF herunterladen** liefert `<Belegart>-<Nummer>.pdf`, etwa `Rechnung-RE-2026-0034.pdf`; **XML herunterladen** `<Belegart>-<Nummer>-cii.xml` bzw. `-ubl.xml`. Beide sind genau die Dateien vom Festschreiben.
- Die Karte **Lieferscheine** zeigt die Lieferscheine aus der Rechnung. **Lieferschein anlegen** legt dort einen Entwurf mit Positionen und Mengen an, ohne Preise; festgeschrieben bekommt er eine eigene Nummer ([Lieferscheine](angebote.md#lieferscheine)).
- **Kopieren** legt einen neuen Entwurf an. Er übernimmt alles außer Datum (heute), Nummer, Leistungszeitraum, Kurs, Anhängen und dem Bezug zu einem Angebot; aus „bereits bezahlt“ wird Überweisung. Auch eine stornierte Rechnung und ein Entwurf lassen sich kopieren, Storno, Korrektur, Abschlags- und Schlussrechnung nicht.
- Unter **Zahlungen** stehen die Zahlungen aus dem [Bankabgleich](bank.md) und dem [Kassenbuch](kasse.md#rechnung-bar-bezahlt). Solange die Rechnung offen ist, führt bei [eingeblendeter](einrichtung.md#bereiche-ausblenden) Kasse **Barzahlung in der Kasse erfassen** ins Kassenbuch und, mit einem Konto für Umsätze von Hand, **Zahlung von Hand eintragen** zum [Umsatz von Hand](bank-von-hand.md#von-rechnung-oder-beleg-aus).
- Mit einer [Ablage im Dokumentenarchiv](dokumentenarchiv.md) steht unter den Eckdaten der Stand der Übertragung.

## Zusätzliche Anhänge

Manche Kunden wollen mit der Rechnung weitere Unterlagen: Lieferscheine, Stundenzettel, Leistungsnachweise, Abnahmeprotokolle.

1. Den Entwurf einmal speichern. Danach steht unter den Positionen der eingeklappte Abschnitt **Anhänge**, in der Überschrift mit der Zahl der Dateien.
2. **PDF anhängen** öffnet die Dateiauswahl; mehrere Dateien gehen auf einmal.
3. **Lieferschein anhängen** zeigt die festgeschriebenen [Lieferscheine](angebote.md#lieferscheine) des gewählten Kunden, die weder storniert noch ersetzt sind; die Wahl hängt ihr PDF an, ohne Herunterladen und Hochladen. Ist die [Lieferscheinnummer](#bestellnummer-auftrag-und-lieferschein) noch leer, trägt Haben die Nummer dort ein; sie gilt nach dem Speichern. Den Knopf gibt es nur an einer Rechnung mit Kunden; hast du den Kunden gewechselt, bittet der Dialog erst ums Speichern. Lieferscheine an einen Empfänger ohne Kontakt stehen nicht in der Liste.
4. **Entfernen** nimmt einen Anhang nach einer Rückfrage wieder ab, solange die Rechnung ein Entwurf ist. Nutzt sonst nichts die Datei, ist sie danach aus Haben gelöscht; hast du sie nur hier, lade sie vorher herunter.

Erlaubt sind PDF-Dateien bis 20 MB, höchstens zehn je Rechnung, den [Stundennachweis](leistungen.md#stundennachweis) eingerechnet. Mit dem Festschreiben sind die bestehenden Anhänge im Siegel der Rechnung gesperrt. An einer festgeschriebenen Rechnung lassen sich über **PDF anhängen** weitere PDFs nachreichen — auch direkt im Formular unter **Per E-Mail**; sie werden dauerhaft an der Rechnung gespeichert, lassen sich nicht mehr löschen und stehen mit Datum im Änderungsprotokoll sowie im [Jahresarchiv](exporte.md#jahresexport) unter `rechnungen/anhaenge/`. Rechnung und Siegel bleiben unverändert. Eigene Werkzeuge hängen PDFs über die [REST-API](api.md#anhänge-an-rechnungsentwürfen) an Entwürfe. Dieselben Anhänge im Entwurf gibt es am [Angebot](angebote.md#anhänge).

### Anhänge in der E-Rechnung

Ohne weitere Wahl gehen die Anhänge nur als eigene Dateien mit der E-Mail. Mit **Anhänge in die E-Rechnung** unter **Rechnungsart, E-Rechnung und Sprache** bettet Haben beim Festschreiben alle Anhänge samt Stundennachweis in das XML ein, in jedem Format. Das brauchst du, wenn der Empfänger Anlagen nur eingebettet annimmt: Die Rechnungseingangsplattform des Bundes nimmt per E-Mail nur eine XRechnung ohne weitere Dateien an ([Leitfaden OZG-RE](https://xrechnung-bdr.de/edi/assets/ozg/de/Leitfaden-OZG-RE.pdf), S. 28). Ein Link auf ein externes Ziel genügt nicht ([Abschnitt 14.5 Abs. 15 UStAE](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf?__blob=publicationFile&v=57)).

Das XML darf höchstens 10 MB groß werden, so viel nimmt die Plattform des Bundes an; das sind etwa 7 MB Anhänge. Ist es mehr, lehnt das Festschreiben ab: Anhänge verkleinern oder den Schalter ausschalten.

## Per E-Mail versenden

Mit einem E-Mail-Zugang ([Einstellungen › E-Mail › E-Mail-Versand](einrichtung-email.md)) verschickt Haben festgeschriebene Rechnungen, Stornos, Korrekturen und Mahnungen. Auf der Seite der Rechnung unter **Per E-Mail**:

1. **Rechnung senden** (nach einem Versand **Erneut senden**) öffnet das Formular, vorbelegt mit dem Empfänger aus dem Kontakt (die Adressen der Stufe für die Belegart, siehe [Kontakte](kontakte.md)) und Betreff und Text aus der Vorlage; unter dem Feld steht, woher die Adresse kommt. Unter **Vorlage** wählst du eine andere, wenn es mehrere gibt. Mehrere Empfänger trennst du mit Komma (höchstens fünf).
2. Unter **Zusätzliche Anhänge mitsenden** hakst du ab, was nicht mitgehen soll. Über **PDF anhängen** kannst du weitere PDFs auswählen; versehentlich gewählte Dateien lassen sich vor dem Klick auf **Jetzt senden** über **Entfernen** wieder aus der Auswahl nehmen. Beim Senden werden sie dauerhaft an der Rechnung gespeichert.
3. **Kopie an …** schickt eine Kopie an den Ansprechpartner am Beleg; ohne Haken geht sie nicht mit. Beim Angebot entfällt sie, weil er dort schon der Empfänger ist.
4. **Blindkopie an mich** schickt eine Kopie an den Absender aus den Einstellungen.
5. **Jetzt senden** verschickt die Mail sofort.

Bei GmbH und UG hängt Haben die [Pflichtangaben](#pflichtangaben-einer-gmbh-oder-ug) als Signatur unter den Text.

| Format | Anhang |
| --- | --- |
| ZUGFeRD | `<Belegart>-<Nummer>.pdf` mit eingebettetem XML |
| XRechnung | `<Belegart>-<Nummer>.pdf` zur Ansicht und `<Belegart>-<Nummer>-cii.xml` bzw. `-ubl.xml` als E-Rechnung |
| Mahnung | das PDF der Mahnung, z. B. `Zahlungserinnerung-<Nummer>.pdf` |

Jeder Versand steht mit Zeitpunkt, Empfänger und Anhängen unter **Per E-Mail**, auch fehlgeschlagene mit der Meldung des Servers und der [Ablage im Postfach](einrichtung-email.md#e-mail-versand). Das Protokoll ist unveränderlich.

**Vorlagen:** Betreff und Text stellst du unter Einstellungen › E-Mail in der Karte **E-Mail-Vorlagen** ein, je Sprache und Art:

| Vorlage | gilt für | leer |
| --- | --- | --- |
| Rechnung (allgemein) | alle Rechnungen ohne eigene Vorlage ihrer Art | Standardtext |
| Abschlagsrechnung, Schlussrechnung, Stornorechnung, Rechnungskorrektur | diese Art | Vorlage Rechnung, sonst Standardtext |
| Angebot | Angebote | Standardtext |
| Mahnung (allgemein) | alle Mahnstufen ohne eigene Vorlage | Standardtext |
| Zahlungserinnerung, 1. Mahnung, Letzte Mahnung | diese Stufe | Vorlage Mahnung, sonst Standardtext |

- Es gilt die Sprache der Rechnung bzw. des Angebots; Mahnungen sind immer deutsch.
- Betreff und Text fallen einzeln zurück; unter dem Feld steht, was gilt, wenn es leer bleibt.
- **Vorlage hinzufügen** legt neben **Standard** weitere Vorlagen mit eigenem Namen an, etwa je Leistung; beim Versand wählst du zwischen ihnen.
- Die Felder erscheinen erst mit eingerichtetem E-Mail-Zugang; **Entfernen** beim Zugang löscht auch die Vorlagen.
- Welche Platzhalter gelten, steht unter [Platzhalter](rechnungen-texte.md#platzhalter).

## Stornieren und korrigieren

<a id="storno-und-rechnungskorrektur"></a><a id="rechnung-für-dieselbe-leistung-austauschen"></a><a id="bereits-bezahlte-rechnung"></a><a id="ausbuchen"></a><a id="verrechnen-ohne-zahlung"></a>Storno, Rechnungskorrektur, Ersatzrechnung, Rest ausbuchen und Verrechnen stehen unter [Rechnung stornieren, korrigieren, ausbuchen](rechnungen-korrigieren.md).

## Entwürfe aus der REST-API

Eigene Werkzeuge, etwa für Bestellungen aus Etsy oder eBay, legen über die [REST-API](api.md) Kontakte und Rechnungsentwürfe an. Du prüfst sie im Editor und schreibst sie fest. Nur ein Token mit dem Recht zum Festschreiben schreibt bereits bezahlte Entwürfe seiner Quelle selbst fest und versendet sie, unbezahlte nur mit dem Haken dafür am Token ([Festschreiben und versenden](api.md#festschreiben-und-versenden)). Kommt dieselbe Bestellung noch einmal, entsteht kein zweiter Entwurf.

## Rechnungen aus einem Fremdsystem

Schreibt ein anderes Programm deine Rechnungen, etwa ein Kundenportal oder eine Praxissoftware, übernimmst du sie laufend nach Haben. Übernimm eine Rechnung nur, wenn sie in keinem anderen Programm mehr verbucht wird: Der Erlös steht dann in Haben.

1. Auf der Seite **Rechnungen** **Ausgangsrechnung hochladen** wählen (nur der Inhaber) und das PDF wählen. Oder die Datei kommt von selbst unter **Zu übernehmen** an: per E-Mail aus dem [Ordner für Ausgangsrechnungen](belege.md#belege-per-e-mail) oder über die [REST-API](api.md#ausgangsrechnungen-aus-einem-fremdsystem).
2. Ist es eine ZUGFeRD-Rechnung, schlägt Haben Nummer, Datum, Fälligkeit, Leistungszeitraum, Steuer je Satz und den Kunden vor; sonst trägst du die Angaben ein.
3. Kunde und Steuerbehandlung prüfen, bei steuerfreien Umsätzen die Befreiungsvorschrift, bei Leistungen ins Ausland das Land des tatsächlichen Leistungsorts. Beim Verkauf einer Anlage **Verkauf aus dem Anlagevermögen** auf **Ja** stellen ([Verkauf aus dem Anlagevermögen](rechnungen-umsatzsteuer.md#verkauf-aus-dem-anlagevermögen)). Bei Soll **Leistung von** und **Leistung bis** eintragen, wenn die Leistung in einem anderen Monat liegt als das Rechnungsdatum.
4. Optional unter **Bankabgleich** Bestellnummer, Auftragsnummer und Verwendungszweck: Mit ihnen findet der [Bankabgleich](bank.md#vorschläge) die Zahlung.
5. **Übernehmen**. Die Rechnung steht festgeschrieben in der Liste, mit Nummer und PDF aus dem Fremdsystem, und ist gebucht wie eine eigene ([Buchungen](rechnungen-umsatzsteuer.md#buchungen)). Trägt sie eine Nummer in deinem [Nummernformat](einrichtung.md#rechnungsnummern) über deinem Zähler, bekommt deine nächste eigene Rechnung eine höhere Nummer; sonst bleibt dein Nummernkreis unberührt.

Liegt dieselbe Datei noch als offener Beleg unter **Belege**, ist er danach **Abgelegt** („als Ausgangsrechnung“) und nicht mehr als Ausgabe buchbar; am Beleg steht **Zur Rechnung**. Ein schon gebuchter oder auf den Umrechnungskurs wartender Beleg bleibt, wie er ist; gebucht zählt dieselbe Datei als Ausgabe und als Erlös, bis du den Beleg [stornierst](belege.md#stornieren-und-neu-erfassen). Kommt die Datei erst nach der Übernahme als Beleg herein, bleibt er offen: Leg ihn unter **⋯ › Ablegen — kein Buchungsbeleg** ab oder lösche ihn.

Die [Schnellsuche](suche.md#was-sie-findet) und die Rechnungsliste finden auch Text im Original-PDF. Für bereits übernommene Rechnungen liest Haben den Text nach dem Update schrittweise im Hintergrund aus.

Es gelten dieselben Prüfungen wie beim Festschreiben, bei Kleinunternehmern auch die Umsatzgrenze. Nach dem [Wechsel zur Regelbesteuerung](einrichtung.md#wechsel-zur-regelbesteuerung) bietet das Formular § 19 wie der Editor an, wenn die Leistung noch unter § 19 fällt ([Umsatzsteuer der Rechnung](rechnungen-umsatzsteuer.md#sonderfälle-was-du-prüfst-und-wo-es-gemeldet-wird)); bei Steuerkategorie E schlägt Haben ihn dann vor. Nach dem [Wechsel zum Kleinunternehmer](einrichtung.md#wechsel-zum-kleinunternehmer) bietet es für eine Leistung aus einem Jahr davor alle Behandlungen außer § 19 an und schlägt die aus der E-Rechnung vor. Eine eingebettete E-Rechnung muss zu deinen Angaben passen.

**Alle eindeutigen übernehmen** unter **Zu übernehmen** übernimmt nach einer Rückfrage mit Nummer, Kunde, Steuerbehandlung und Betrag alle Rechnungen, bei denen das Formular nichts zu entscheiden hätte, gebucht wie mit **Übernehmen**. Eindeutig ist eine Rechnung, wenn

- im PDF eine E-Rechnung steckt, die kein Storno und keine Rechnungskorrektur ist und zu der Haben keinen Hinweis zeigt,
- der Kunde feststeht, als nicht archivierter Kontakt, der zum Käufer auf der E-Rechnung passt, oder als [Sammelkontakt](#sammelkontakt-für-privatkunden), den die Angaben der REST-API nennen,
- die E-Rechnung oder die Angaben der REST-API ein Fälligkeitsdatum und ein Leistungsdatum oder einen Leistungszeitraum nennen,
- es die Nummer in Haben noch nicht gibt; tragen mehrere Rechnungen dieselbe Nummer, übernimmt Haben nur die erste, die sonst eindeutig ist,
- die Steuer nur eine Behandlung zulässt: regulär zu 19 % oder 7 % (Steuerkategorie S), als Kleinunternehmer § 19 UStG (Kategorie E).

Die übrigen bleiben mit ihrem Grund stehen, auch eine Rechnung mit Rückfrage zur Umsatzgrenze; nach der Übernahme öffnen sie nacheinander im Formular. Eine Gutschrift ist nie eindeutig: Haben prüft ihre Steuer einzeln, übernimm sie im Formular. Ist keine eindeutig, nennt Haben nur die Gründe; übernimm sie dann mit **Alle übernehmen**. Ist etwas ausgewählt, gilt der Knopf nur für die Auswahl.

| Geht nicht | was du tust |
| --- | --- |
| Fremdwährung, Anzahlungsrechnung (ohne E-Rechnung erkennt Haben sie nicht: übernimm nur Rechnungen über erbrachte Leistungen), Betrag 0 € oder Steuersätze außer 19 %, 7 % und 0 % | von Hand im Editor erfassen |
| Margenbesteuerung (§ 25 UStG), Dreiecksgeschäft, § 13b außer Bauleistung, steuerpflichtige und steuerfreie Positionen auf einer Rechnung | von Hand im Editor erfassen |
| Steuer lässt sich nicht centgenau aus Netto je Satz nachbilden | Beträge wie auf der Rechnung prüfen; sonst von Hand erfassen |
| Nummer gibt es schon, eigene oder fremde, oder sie enthält Steuerzeichen | Nummer im Fremdsystem ändern |
| Zahlungsziel über 365 Tage oder Datei über 20 MB | Angaben bzw. Datei anpassen |

Die Nummer bleibt, wie sie auf der Rechnung steht, auch mit `/` oder `\` (`RE-2026/0042`). In Dateinamen von Download, E-Mail-Anhang und Jahresarchiv wird daraus `-` (`RE-2026-0042`).

Rechtsgrundlagen: Entstehung der Steuer nach [§ 13 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html), Aufbewahrung der Rechnung in der ausgestellten Form nach [§ 14b UStG](https://www.gesetze-im-internet.de/ustg_1980/__14b.html) und § 147 AO.

### Sammelkontakt für Privatkunden

Ein Webshop mit vielen Einmalkäufern müsste für jede Person einen Kontakt anlegen, und Kontakte lassen sich nur archivieren, nicht löschen. Stattdessen kennzeichnest du im [Kontakt](kontakte.md) einen Kunden als **Sammelkontakt**, z. B. „Webshop-Kunden“, und gibst seine `contactId` in den [Angaben der REST-API](api.md#ausgangsrechnungen-aus-einem-fremdsystem) mit. Dann steht der Kunde auch fest, wenn der Name auf der E-Rechnung nicht zum Kontakt passt, sofern

- der Käufer auf der E-Rechnung **keine USt-IdNr.** nennt: Unternehmen mit USt-IdNr. gehören an ihren eigenen Kontakt, bei ihnen bleibt es bei der Prüfung auf den Käufer samt Grund „passt nicht zum Käufer auf der E-Rechnung“,
- alle übrigen Bedingungen von **Alle eindeutigen übernehmen** erfüllt sind (Fälligkeit, Leistungsdatum, freie Nummer, Steuer wie oben).

Haben wählt einen Sammelkontakt nie von selbst: Ohne `contactId` bleibt die Rechnung unter **Zu übernehmen**, und im Formular wählst du ihn wie jeden Kunden. Gibt es zum Käufernamen eigene Kontakte, bleibt die Rechnung unter **Zu übernehmen**; bei genau einem schlägt Haben ihn vor und weist darauf hin, dass die REST-API einen anderen Kunden nennt. Gebucht wird wie nach dem Formular; Forderung und offener Posten gehören dem Sammelkontakt. Der tatsächliche Käufer steht im Original-PDF, das unverändert bleibt. Das Kennzeichen hat keine Betragsgrenze.

> [!NOTE]
> Die Rechnung muss den Leistungsempfänger mit Namen und Anschrift nennen ([§ 14 Abs. 4 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)); bis 250 € Gesamtbetrag genügt eine Kleinbetragsrechnung ohne ihn ([§ 33 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__33.html)). Das gilt für das PDF aus dem Shop. Der Sammelkontakt ist nur die Zuordnung in deinen Büchern; ob sie dort genügt, klärt deine Steuerberatung.
>
> Storno, Korrektur und Mahnung aus Haben nennen den Sammelkontakt als Empfänger, nicht den Käufer. Storno und Korrektur erstellst du im Shop und [übernimmst](#storno-und-korrektur-aus-dem-fremdsystem) sie, Mahnungen schreibst du im Shop oder von Hand.

### Erhaltene Gutschrift

Rechnet ein Kunde mit einer **Gutschrift** ab ([Gutschriftverfahren](https://www.gesetze-im-internet.de/ustg_1980/__14.html), § 14 Abs. 2 Satz 5 UStG), ist sie deine Ausgangsrechnung: Erlös und Umsatzsteuer stehen dir zu, Nummer und PDF bleiben die des Kunden.

- **Aus einem Beleg:** Lädst du das PDF unter **Belege** hoch, erkennt Haben die Gutschrift am Wort „Gutschrift“ im Titel und an deiner Steuernummer oder USt-IdNr. als Angaben des Leistenden ([§ 14 Abs. 4 Satz 1 Nr. 10 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)); eine E-Rechnung erkennt es schon am Typ 389. Die Datei geht ohne zweiten Upload nach **Rechnungen › Zu übernehmen**; Nummer, Datum, Kunde und Steuer sind vorbefüllt, die Anschrift, soweit die Auslesung sie kennt (eine E-Rechnung nennt keine). Danach ist der Beleg **Abgelegt** („als Gutschrift“), gebucht ist die Rechnung.
- **Direkt:** **Ausgangsrechnung hochladen** nimmt sie ebenso an; Typ 389 erkennt Haben selbst, beim PDF ohne E-Rechnung hakst du **Der Kunde hat diese Rechnung ausgestellt (Gutschrift)** an.
- **Fälligkeit:** Oft nennt sie keine. Lass **Fällig am** leer; sie gilt mit ihrem Datum, den Zahlungseingang findet der [Bankabgleich](bank.md#vorschläge) über Betrag, Kunde und Verwendungszweck.
- **Leistungszeitraum:** Nennt sie einen Monat („Zeitraum 08/2026“), trage bei Soll **Leistung von** und **Leistung bis** ein: Die Steuer entsteht mit Ablauf des Monats, in dem die Leistung ausgeführt wurde ([§ 13 Abs. 1 Nr. 1 Buchst. a UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html)).
- **Steuer:** Haben übernimmt den Ausweis und prüft ihn gegen deine Versteuerung; weicht er ab, etwa 19 % als Kleinunternehmer, lehnt es ab.

Eine Gutschrift des Lieferanten an dich (Aufwandsminderung) bleibt ein Beleg.

### Storno und Korrektur aus dem Fremdsystem

Storniert oder korrigiert das andere Programm eine hier übernommene Rechnung, übernimmst du das Storno oder die Rechnungskorrektur auf demselben Weg. Es muss eine E-Rechnung im PDF sein, die die Rechnung als vorausgegangene Rechnung nennt (BT-25; ein Datum in BT-26 muss zu ihr passen). Hebt die Datei Netto und Steuer je Satz der Rechnung genau auf, ist sie ein Storno, sonst eine Korrektur. Haben bucht sie zu ihrem Datum wie ein eigenes [Storno oder eine eigene Korrektur](rechnungen-korrigieren.md#storno-und-rechnungskorrektur) ([§ 17 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html)); Nummer und PDF bleiben wie im Fremdsystem.

- **Storno übernehmen**: Ist die Rechnung schon storniert, korrigiert, teilweise ausgebucht oder verrechnet, lehnt Haben ab; nach einer Korrektur stornierst du sie in Haben.
- **Korrektur übernehmen**: Die Datei mindert die Rechnung, auch nach einer früheren Korrektur. Haben zeigt Netto und Steuer je Satz und den Betrag der Rechnung vorher und danach. Netto und Steuer je Satz rechnet Haben aus dem Gesamtstand der Rechnung wie bei einer eigenen Korrektur; weicht die Datei davon ab, lehnt Haben ab.

War die Rechnung schon bezahlt, mindert die Umsatzsteuer auf die Überzahlung erst die Rückzahlung, die du im Bankabgleich zuordnest ([Bereits bezahlte Rechnung](rechnungen-korrigieren.md#bereits-bezahlte-rechnung)).

Die Korrektur folgt der Steuerbehandlung der Rechnung, auch nach einem Wechsel zur Regelbesteuerung oder zum Kleinunternehmer ([Umsatzsteuer der Rechnung](rechnungen-umsatzsteuer.md#sonderfälle-was-du-prüfst-und-wo-es-gemeldet-wird)). Haben lehnt eine Korrektur ab, wenn

- ihre Steuerkategorie nicht zur Behandlung der Rechnung passt oder sie einen Satz mindert, den die Rechnung nicht hat,
- sie einen Betrag erhöht (eine Nachberechnung ist eine neue Rechnung) oder älter als die Rechnung ist,
- sie die Rechnung unter 0 oder unter einen als Forderungsausfall ausgebuchten Teil mindert,
- sie zusammen mit früheren Korrekturen eine unbezahlte Rechnung ganz aufhebt: Das ist ein Storno; storniere die Rechnung in Haben,
- die Rechnung storniert ist.

### Storno oder Korrektur zu einer Rechnung vor dem Start

Mindert das andere Programm nach dem Start in Haben eine Rechnung, die noch in den alten Büchern steht, übernimmst du das Storno oder die Rechnungskorrektur ebenso, voll oder teilweise. Start ist der Tag nach dem [Stichtag](umzug.md#stichtag), sobald er feststeht, sonst der Tag der ersten Buchung in Haben. Die Datei muss eine E-Rechnung im PDF sein, die die Rechnung mit Nummer und Datum nennt (BT-25, BT-26); das Datum der Rechnung liegt vor dem Start, das der Korrektur nicht. Haben fragt, ob die Rechnung im alten Programm bezahlt war:

- **Ja, bezahlt**: **Storno oder Korrektur übernehmen** legt die Korrektur mit Nummer und PDF aus dem Fremdsystem an und bucht sie. Die Rückzahlung an den Kunden ordnest du ihr im Bankabgleich zu; erst sie mindert die Umsatzsteuer, bei Soll wie bei Ist ([Bereits bezahlte Rechnung](rechnungen-korrigieren.md#bereits-bezahlte-rechnung)).
- **Nein, noch offen**: **Im Archiv ablegen** legt das Original unter **Sonstiges** ab; Haben bucht nichts. Die Forderung buchst du im alten Programm aus. Galt im Jahr der Leistung Soll, mindert die Korrektur die Umsatzsteuer im Zeitraum ihres Datums ([§ 17 Abs. 1 Satz 8 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html)):

    - **Voranmeldung:** Haben nennt sie, Monat oder Quartal nach deinem [Voranmeldungszeitraum](umsatzsteuer.md#voranmeldungszeitraum), und die Minderung je Kennzahl. Um sie änderst du dort die berechneten Werte mit [Werte von Hand ändern](umsatzsteuer.md#werte-von-hand-ändern). Gibst du keine Voranmeldung ab, nennt Haben nur die Umsatzsteuererklärung.
    - **Umsatzsteuererklärung:** Haben rechnet sie aus den Buchungen, ohne diese Minderung ([Umsatzsteuererklärung](jahreserklaerung.md#umsatzsteuererklärung)). Du gibst sie [über Mein ELSTER](elster-abgabe.md#über-mein-elster) mit der Minderung ab und [vermerkst die Abgabe](elster-abgabe.md#abgabe-außerhalb-von-haben-vermerken) in Haben.
    - **Archiv:** Die Notiz am Original nennt Voranmeldung und Umsatzsteuererklärung, ohne Beträge.

Die Steuer folgt der Rechnung: Lag ihre Leistung in deiner Zeit als Kleinunternehmer, bleibt die Korrektur nach § 19 UStG, auch nach dem [Wechsel zur Regelbesteuerung](einrichtung.md#wechsel-zur-regelbesteuerung) ([Abschn. 19.7 Abs. 3 UStAE](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-03-18-sonderregelung-kleinunternehmer.pdf?__blob=publicationFile&v=3)); lag sie in einem Jahr vor dem [Wechsel zum Kleinunternehmer](einrichtung.md#wechsel-zum-kleinunternehmer), mindert sie die Umsatzsteuer ([Abschn. 19.7 Abs. 8 UStAE](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-03-18-sonderregelung-kleinunternehmer.pdf?__blob=publicationFile&v=3)). Tag der Leistung ist das Ende des Leistungszeitraums der E-Rechnung, sonst das Datum der Rechnung.

Haben lehnt ab und nennt den Grund statt der Frage, wenn

- die Nummer in Haben schon vergeben ist oder in Haben noch nichts gebucht ist,
- die E-Rechnung mehr als eine Rechnung nennt, den Betrag erhöht (eine Nachberechnung ist eine neue Rechnung) oder nicht auf Euro lautet,
- sie andere Sätze als 0, 7 und 19 % bzw. andere Steuerkategorien als S, Z und E trägt, Kategorie und Satz nicht zusammenpassen (S mit Steuersatz, Z und E mit 0 %) oder die Beträge je Satz nicht den Gesamtbetrag ergeben,
- Firmendaten oder Steuer dagegen sprechen, etwa § 19 für eine Leistung nach dem Wechsel zur Regelbesteuerung.

Liegt die Rechnung schon in Haben, etwa als [offener Posten aus dem Umzug](umzug.md#schritt-3-offene-posten-übernehmen), erstellst du die [Rechnungskorrektur](rechnungen-korrigieren.md#storno-und-rechnungskorrektur) dort.

## Übernommene Rechnungen

Offene Rechnungen, die du beim Umzug als offene Posten übernimmst ([Schritt 3](umzug.md#schritt-3-offene-posten-übernehmen)), erscheinen festgeschrieben mit ihrer bisherigen Nummer und dem Original-PDF; unter **Format** steht die Herkunft. Gebucht werden sie gegen den Saldenvortrag statt als Erlös, auch Storno und Korrektur, siehe [Wie gebucht wird](umzug.md#wie-gebucht-wird).

## Grenzen

- Nur die Steuersätze 19 %, 7 % und 0 %. Fremdwährung mit den Einschränkungen unter [Rechnungen in Fremdwährung](#rechnungen-in-fremdwährung).
- Innergemeinschaftliche Lieferungen nur an Kunden mit USt-IdNr. Nicht unterstützt: Lieferungen an Abnehmer ohne USt-IdNr. und neue Fahrzeuge (Kz 44, 49), Dreiecksgeschäfte (§ 25b UStG), Lieferungen in ein Konsignationslager (§ 6b UStG), das innergemeinschaftliche Verbringen eigener Ware und Versandhandel an Privatkunden im EU-Ausland (One-Stop-Shop).
- Für Ausfuhrlieferungen verwendet Haben die Kundenanschrift einschließlich erkannter oder bestätigter [Sondergebiete](umsatzsteuer-sondergebiete.md). Den Ausfuhrnachweis führst du selbst.
- Bauleistung (§ 13b UStG) nicht als Abschlags- und Schlussrechnung: Bei Anzahlungen entsteht die Steuer des Kunden schon mit der Zahlung (§ 13b Abs. 4 Satz 2 UStG).
- Skonto nur vom ganzen Rechnungsbetrag, höchstens drei Stufen, nur in Euro. Keine Zuschläge auf Belegebene; Abschläge auf Belegebene nur als [Gesamtrabatt](#rabatte).
- Höchstens 200 Positionen je Rechnung.
- Keine Vertrags- und Projektnummer; keine Vorgabe der Bestellnummer am Kontakt; wiederkehrende Rechnungen ohne Bestellnummer, Lieferanschrift, Rabatte und Anhänge.
- Das Rechnungsdatum ersetzt keinen Leistungsnachweis, auch wenn bar bei der Leistung bezahlt und die Rechnung später ausgestellt wurde: Trag den Leistungstag vor dem Festschreiben ein (siehe [Vorauszahlung](#vorauszahlung-auf-normale-rechnungen)).
- Rechnungen gehen per E-Mail über deinen SMTP-Zugang oder über [Microsoft 365](einrichtung-email.md#e-mail-über-microsoft-365), nicht über Peppol oder die Portale öffentlicher Auftraggeber (ZRE, OZG-RE). Über Microsoft 365 gehen Anhänge nur bis 2,5 MB zusammen.
- Zusätzliche Anhänge nur als PDF, bis 20 MB je Datei und zehn je Rechnung. Viele Mailserver nehmen Mails ab etwa 25 MB nicht mehr an; das Versandprotokoll zeigt dann die Meldung des Servers. Versendet die [REST-API](api.md#festschreiben-und-versenden) eine Rechnung beim Festschreiben, gehen die Anhänge nicht mit; Mahnungen gehen ohne die Anhänge der Rechnung.
- Vom Fremdsystem zu einer übernommenen Rechnung nur Stornos und Korrekturen mit E-Rechnung, die mindern; nach einer Korrektur kein Storno aus dem Fremdsystem. Zu einer Rechnung vor dem Start nur Minderungen mit E-Rechnung; war sie im alten Programm nur teilweise bezahlt, kennt Haben die Überzahlung nicht: Kläre die Minderung mit der Steuerberatung.
