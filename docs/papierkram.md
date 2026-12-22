---
title: Umzug aus Papierkram
description: Kontakte, Belege und Bankumsätze aus Papierkram per Jahres-ZIP oder API sichern und abgleichen.
---

# Umzug aus Papierkram

Öffne **Einstellungen › Import**, wähle unter **Bisherige Buchhaltung** den passenden Papierkram-Weg und klicke **Import starten**: den [Jahres-Export](#jahres-export) oder den [Abruf per API](#abruf-per-api). Importiere die Belege eines Jahres über einen der beiden Wege. Haben führt API und ZIP unter eigener Herkunft. Ein gemischter Import kann dieselben Belege zweimal zählen. Der **Abgleich je Jahr** bleibt dann offen. Vergleiche die Summen mit den Originalunterlagen und nutze die ZIP nach einem API-Abruf zum Nachtragen fehlender Originale.

Den Stichtag, offene Posten und ergänzende Exporte behandelt [Umzug nach Haben](umzug.md).

## Jahres-Export

Unter **Bisherige Buchhaltung** wählst du **Papierkram-Export** und öffnest mit **Import starten** den Jahres-Export. Du brauchst dafür keinen API-Schlüssel.

Export in Papierkram: **Einstellungen › Export** (eine ZIP je Geschäftsjahr). [Datenexport aus Papierkram](https://www.papierkram.de/hilfe/datenexport/)

## ZIP-Aufbau

Typische Ordner (je nach Export `CSV/` oder `CSVs/`; Haben sucht die Dateien rekursiv):

| Pfad / Datei | Inhalt |
| --- | --- |
| `CSV/Kontakte.csv` | Stammdaten Kunden/Lieferanten |
| `CSV/Rechnungen.csv` | Ausgangsrechnungen |
| `CSV/Belege.csv` | Eingangsbelege |
| `CSV/Zahlungseingänge.csv` | Zahlungszeilen (auch ohne Umlaut im Dateinamen) |
| `CSV/Kontoumsätze.csv` | Bankumsätze (optional; auch ohne Umlaut im Dateinamen) |
| `CSV/Bankverbindungen.csv` | Konten zu den Umsätzen (optional; ID-Spalte wenn vorhanden) |
| `CSV/Zeiteinträge.csv` | Zeiteinträge → [Leistungen](leistungen.md) (optional; auch ohne Umlaut) |
| `CSV/Waren_oder_Dienstleistungen.csv` | Artikelstammdaten (optional) |
| `CSV/Angebote.csv` | Angebote → Archiv-Auftragsdokumente (optional) |
| `CSV/Lieferscheine.csv` | Lieferscheine → Archiv (optional; ohne Beträge) |
| `CSV/Mahnungen.csv` | Mahnungen → Archiv (optional; keine Forderung) |
| `CSV/Projekte.csv` | wird **nicht** importiert (Projekt nur als Text an Zeiteinträgen) |
| `Rechnungen/*.pdf` | Rechnungs-PDFs |
| `Belege/*.pdf` | Beleg-PDFs |
| `Angebote/*.pdf` | Angebots-PDFs |
| `Lieferscheine/*.pdf` | Lieferschein-PDFs |
| `Mahnungen/*.pdf` | Mahnungs-PDFs |
| `SEPA-Lastschriftmandate/` | wird **ignoriert** |

**Erkennung:** ZIP gilt als Papierkram-Export, wenn alle vier Pflicht-CSVs (Kontakte, Rechnungen, Belege, Zahlungseingänge) irgendwo im Archiv liegen. Fehlt eine, bricht der Testlauf ab. Grenze: 100 MB je Upload.

**Mehrere Jahre:** Eine ZIP je Geschäftsjahr nacheinander. Kontakte (Nummer/Name), Belege, Aufträge, Mahnungen, Kontoumsätze, Zeiteinträge (Fingerprint) und Artikel (Nummer bzw. Bezeichnung) werden nicht verdoppelt. Zahlungszeilen zu Rechnungen oder Belegen eines früheren Jahres-ZIPs (Zahlung oder Storno im Folgejahr) hängt Haben beim Import an die schon archivierten Belege; der Testlauf warnt nur bezogen auf das aktuelle ZIP.

Das Jahr der ZIP unter **Archiv › Originaldateien** kommt für neue Importe aus den Belegdaten im Export, sonst aus den übrigen datierten Zeilen und zuletzt aus dem Dateinamen. Bereits abgelegte ZIPs behalten ihr bisheriges Jahr.

## CSV-Formate

Trennzeichen `;`, Beträge deutsch (`1.234,56`), UTF-8.

| Datei | Datumsspalten | Beträge / Dauer | Status |
| --- | --- | --- | --- |
| `Rechnungen.csv`, `Belege.csv` | Beleg-/Rechnungsdatum, Fristen: `TT.MM.JJJJ` | Belege oft **negativ** (Ausgabe) | Rechnungen deutsch (`Bezahlt`, `Entwurf`, …); Belege englisch (`paid`, `partially_paid`, …) |
| `Zahlungseingänge.csv` | `JJJJ-MM-TT` | Vorzeichen aus Papierkram (Ausgaben negativ) | — |
| `Kontoumsätze.csv` | Buchungsdatum / Valuta: `TT.MM.JJJJ` | `Zahlungswert` deutsch mit Vorzeichen | `imported` / `discarded` / `cleared` (alle archiviert) |
| `Zeiteinträge.csv` | `TT.MM.JJJJ` | Dauer `hh:mm` (nicht die Spalte `Betrag`) | `Nicht-Abrechenbar` ja/nein; kein Feld „abgerechnet“ |
| `Waren_oder_Dienstleistungen.csv` | — | `Netto-Preis`; `USt.-Satz` 0/7/19 | — |
| `Angebote.csv` | `TT.MM.JJJJ` | Netto/USt./Brutto deutsch | Status-Text (`Angenommen`, `Abgelehnt`, …) |
| `Lieferscheine.csv` | Datum deutsch; Sendungsdatum oft ISO mit Uhrzeit | keine Beträge | — |
| `Mahnungen.csv` | Mahnung deutsch; Rechnungs-/Frist-Daten oft ISO; Sendungsdatum mit Offset | `Rechnungsbetrag` oft Punkt-Dezimal (`258.4`) | `Level` als Stufe |

### Abbildung der Belege

| Papierkram | Haben |
| --- | --- |
| Rechnung (nicht Entwurf) | Archivbeleg, Richtung Einnahme, ID `papierkram-export/invoice/<Rechnungsnr.>` |
| Beleg mit negativem Betrag | Archivbeleg, Richtung Ausgabe, Beträge positiv, ID `papierkram-export/expense/<Belegnummer>` |
| Beleg mit positivem Betrag | Nach der Spalte `Kategorien`, siehe [Belege, die keine Ausgabe sind](#belege-die-keine-ausgabe-sind): Einnahme, Zufluss ohne Einfluss auf Einnahmen und Ausgaben, sonst Gutschrift eines Lieferanten (Ausgabe, Beträge negativ) |
| `Typ` Abschlag/Anzahlung | `downpaymentinvoice` |
| Netto und USt. (das CSV nennt keinen Satz) | Steuersatz 19, 7, 16 oder 5 %, wenn die USt. auf einen Cent zu genau einem dieser Sätze passt. Passt keiner (mehrere Sätze in einem Beleg) oder passen bei wenigen Cent mehrere, bleibt USt. ÷ Netto, und der Beleg ist bei der Übernahme zu prüfen. Ohne USt. 0 %, ebenso wenn die USt. ein anderes Vorzeichen hat als das Netto oder es übersteigt. Schon importierte Belege behalten ihren Satz |
| Status bezahlt / `paid` | Zahlungsstand `balanced` |
| `partially_paid` bzw. mehrere Zahlungszeilen | `partlyPaid`, offener Rest = \|Brutto\| − Summe \|Zahlungen\| |
| Beleg `canceled` oder `deleted`, Rechnung „Storniert“ | Beleg `voided`, Zahlungsstand `cancelled`, nichts offen; Zahlung und Stornozeile bleiben am Beleg sichtbar. Unter „Offene Posten übernehmen“ steht er gesperrt mit „Original storniert“, auch ohne Zahlungszeilen und auch, wenn 0.18.0 ihn als offen importiert hat: [nichts zu tun](umzug.md#was-nicht-übernommen-wird). Ist er nach dem Stichtag ausgestellt, steht dort stattdessen „nach dem Stichtag ausgestellt“; auch dann ist nichts zu tun |
| `Typ` „Stornorechnung“ | Wie das stornierte Original `voided` mit Zahlungsstand `cancelled`: Im [Abgleich je Jahr](umzug.md#schritt-5-abgleich-je-jahr) zählen beide nicht, die Einnahmen stimmen auch, wenn Original und Stornorechnung in verschiedenen Jahres-ZIPs liegen. Die Belegliste zeigt beide. Eine Gutschrift mit anderem `Typ` zählt weiter |
| Privatanteil, Herkunftsort | Rohdaten / Bemerkung; **keine** Privatanteil-Buchung |
| Kategorie | Bemerkung und Einordnung, siehe [Belege, die keine Ausgabe sind](#belege-die-keine-ausgabe-sind) |

### Belege, die keine Ausgabe sind

Papierkram führt unter den Belegen auch Erlöse ohne Rechnung, Zahlungen an das Finanzamt, Privates und Umbuchungen. Der Export nennt dazu nur den Namen der Kategorie. Haben ordnet einen Beleg danach ein, wenn der Name es eindeutig sagt:

| Kategorie nennt | Beispiele | In Haben |
| --- | --- | --- |
| Erlös, Einnahme, Ertrag | „Provisionserlöse“, „Zinsen und ähnliche Erträge“, „Sonstige Einnahme (Erlöse)“ | Positiver Betrag: Einnahme (`salesinvoice`) |
| Umsatzsteuer zusammen mit Vorauszahlung, Erstattung, Nachzahlung, Guthaben, Zahllast oder Vorjahr; Sondervorauszahlung | „Umsatzsteuervorauszahlungen“, „Umsatzsteuer Erstattung frühere Jahre“ | Weder Einnahme noch Ausgabe: Umsatzsteuer an das Finanzamt |
| Privat, Einkommen-, Kirchen-, Zinsabschlag-, Kapitalertragsteuer | „Privatentnahmen allgemein“, „Privateinlagen“, „Zinsabschlagsteuer“ | Weder Einnahme noch Ausgabe: Privat (GmbH und UG: Gesellschafter) |
| Geldtransit, Darlehen, Tilgung | „Geldtransit“ | Weder Einnahme noch Ausgabe |
| Gewerbe- oder Körperschaftsteuer | „Gewerbesteuer Nachzahlung oder Erstattung“ | Einzelunternehmen: zählt im Abgleich als Ausgabe, die Erstattung mindert sie; unter „Offene Posten übernehmen“ gesperrt, weil sie keine Betriebsausgabe ist. GmbH und UG: Steuern vom Einkommen, weder Einnahme noch Ausgabe |
| Alles andere | „Wareneingang“, „Telefon“ | Ausgabe; mit positivem Betrag Gutschrift eines Lieferanten |

- Kosten bleiben Ausgabe, auch wenn der Name Zinsen, ein Darlehen oder Privates nennt („Zinsaufwendungen für Darlehen“), ebenso Vorsteuer, Lohnsteuer, Einfuhrumsatzsteuer, die Steuer nach § 13b UStG und Säumniszuschläge oder Zinsen zur Umsatzsteuer.
- Ein Beleg mit negativem Betrag bleibt Ausgabe, auch mit einer Erlös-Kategorie: Der Name allein bringt keine Ausgabe auf die Einnahme-Seite.
- „Erlöse 19 % Umsatzsteuer“ und „Umsatzsteuerfreie Erlöse“ sind Erlöse; „Steuern vom Einkommen und Ertrag“ ist keiner.
- Bei Ist-Versteuerung zählt eine Einnahme in der Umsatzsteuer je Monat erst mit ihrer Zahlungszeile aus `Zahlungseingaenge.csv`. Ein Beleg mit Status `paid` ohne solche Zeile fehlt dort.
- Stehen mehrere Kategorien an einem Beleg, gilt eine Einordnung nur, wenn jede Kategorie sie ergibt. Der Export nennt keinen Betrag je Kategorie.
- Ein Beleg mit Umsatzsteuer bleibt Einnahme bzw. Ausgabe, auch mit einer privaten Kategorie.
- Was weder Einnahme noch Ausgabe ist, steht im [Abgleich je Jahr](umzug.md#schritt-5-abgleich-je-jahr) getrennt mit Zufluss und Abfluss und unter „Offene Posten übernehmen“ gesperrt mit dem Hinweis, wie die Zahlung im Bankabgleich zuzuordnen ist. Das gilt auch für Belege, die eine frühere Version importiert hat; eine Erstattung steht bei ihnen als negativer Abfluss statt als Zufluss.
- Der Testlauf nennt bis zu fünf Kategorien der Belege mit positivem Betrag, die Gutschrift eines Lieferanten bleiben; die Erstattung der Gewerbe- oder Körperschaftsteuer fehlt darin, sie ist als Gutschrift richtig. Ist ein Erlös darunter, etwa unter einer selbst benannten Kategorie, zählt er in Haben als negative Ausgabe: Der Gewinn stimmt, Einnahmen und Ausgaben sind um den Betrag zu niedrig.
- Belege mit Erlös-Kategorie, die eine Version bis 0.19.1 importiert hat, bleiben Gutschrift eines Lieferanten: Ein erneuter Upload ändert vorhandene Belege nicht.

Prüfe bei ausländischen Steuersätzen den Originalbeleg. Bei 1,37 € netto und 0,27 € USt. erkennt Haben wegen der Toleranz von einem Cent 19 %. Tatsächlich könnten es 20 % sein.

### Zahlungseingänge

Jede Zeile hängt an `Rechnungsnummer` oder `Belegnummer`. Mehrere Zeilen = Teilzahlungen. Fehlt die Zeile, gilt nur der Status bzw. `Zahlung am` / `letztes Bezahldatum` als Stand — **ohne** erfundene Einzelzahlung.

### Kontakte

Aus `Kontakte.csv`: Name, Rolle (Kunde/Lieferant), Nummer, Anschrift, E-Mail, Telefon (wenn syntaktisch gültig), USt-IdNr., IBAN. Landestext → ISO-2 (`Deutschland` → `DE`). Vorhandene Kontakte: Treffer über Kunden-/Lieferantennummer, sonst eindeutiger Name. Lieferanten nur auf Belegen, die nicht in `Kontakte.csv` stehen, bleiben ohne `contactId` (Name am Beleg).

Steht ein Name mehrfach in `Kontakte.csv`, etwa weil Papierkram Kunde und Lieferant derselben Firma als zwei Zeilen führt:

- **Ein Kontakt**, wenn sich die Zeilen in Kundennummer, Lieferantennummer, USt-IdNr. und IBAN nicht widersprechen: mit beiden Rollen und beiden Nummern. Die erste Zeile gilt, spätere ergänzen leere Felder; die Anschrift kommt als Ganzes aus der ersten Zeile, die eine hat.
- **Je Zeile ein Kontakt**, sobald sich zwei widersprechen, etwa zwei Kunden mit eigener Nummer.
- Der Testlauf nennt die Namen beider Fälle und zählt die Kontakte danach.
- Getrennt angelegte Kontakte findet der nächste Import über ihre Nummer wieder, nicht über den Namen. Eine Zeile ohne Nummer findet er über den Namen am Kontakt ohne Nummer mit derselben USt-IdNr. und IBAN; Zeilen ohne Nummer, die darin gleich sind, teilen sich einen Kontakt. Stand der Name schon ohne Nummer in Haben, kommt für jede Zeile mit Nummer ein Kontakt dazu.
- Ein Beleg hängt am ersten gleichnamigen Lieferanten der Datei; Rechnungen, Angebote, Lieferscheine und Mahnungen ohne Kundennummer und Zeiteinträge am ersten gleichnamigen Kunden.

Eine Kundennummer trifft nur Kundennummern, eine Lieferantennummer nur Lieferantennummern: Kunde 31 und Lieferant 31 sind zwei Kontakte.

### Kontoumsätze

Aus `Kontoumsätze.csv` und optional `Bankverbindungen.csv`: alle Zeilen (auch `discarded` und `cleared`) landen in `legacy_bank_transactions` unter der Quelle `papierkram-export` — **nur Archiv**, nicht gebucht und nicht im Bankabgleich (wie die Bankumsätze aus sevDesk). Fehlt das Buchungsdatum, gilt die Valuta; fehlt auch die, lässt der Testlauf die Zeile aus und nennt ihre Zahl. `Bankverbindung-ID` ist die Kontokennung; Name und IBAN kommen aus `Bankverbindungen.csv`. Fehlt dort die ID-Spalte, ordnet Haben die Konten angenommenerweise in ihrer Zeilenreihenfolge den steigenden Kennungen in den Umsätzen zu, wenn es genauso viele sind, und übernimmt dann nur den Namen, weder IBAN noch Kontoart.

Ohne eigene Umsatz-ID (`Instref`) bildet Haben eine stabile Kennung aus Konto, Datum, Betrag und weiteren Feldern; gleiche Zeilen einer Datei bleiben einzeln und die zweite und jede weitere bekommt eine laufende Nummer (`…-2`, `…-3`). Im Jahresexport erscheinen sie unter `lexoffice/bankumsaetze.csv`, ohne Tage, die Haben für dasselbe Konto selbst führt (nicht bei Konten aus einer `Bankverbindungen.csv` ohne ID-Spalte).

### Zeiteinträge {#zeiteintraege}

Aus `Zeiteinträge.csv`: Dauer `hh:mm` → Minuten, `Nicht-Abrechenbar` → nicht abrechenbar, Projekt als Freitext. Kunde über den Namen aus `Kontakte.csv` (nach dem Kontaktimport). Stabile Kennung aus Datum, Zeiten, Kunde, Projekt, Dauer und Kommentar — ein zweiter Import aktualisiert offene Einträge statt sie zu verdoppeln. Haben zwei Zeilen einer Datei dieselbe Kennung (etwa gleiche Zeit mit anderer `Aufgabe` oder `Dienstleistung`), bekommt die zweite und jede weitere Zeile eine laufende Nummer angehängt (`…-2`, `…-3`), und der Testlauf nennt ihre Zahl; ein zweiter Import trifft dieselben Einträge wieder. Die CSV kennzeichnet **nicht**, ob eine Zeit in Papierkram schon abgerechnet war; solche Zeilen können unter Leistungen als offen erscheinen und müssen ggf. von Hand bereinigt werden.

### Artikel {#artikel}

Aus `Waren_oder_Dienstleistungen.csv`: Bezeichnung, Artikelnummer, Beschreibung, Netto-Preis, Einheit (`Stunde` → `Std.`, `1`/leer → `Stk.`), Steuersatz 0/7/19 % (auch als Anteil: `0.19`, `0.07`, `0`). Der Testlauf nennt nicht übernehmbare Artikel mit Grund. Vorhandene Artikel mit gleicher Nummer (sonst gleicher Bezeichnung) bleiben unverändert.

### Angebote und Lieferscheine {#auftraege}

Aus `Angebote.csv` / `Lieferscheine.csv` ins Archiv (`legacy_order_documents`), ohne Buchungswirkung: Angebote als `AN` mit Netto/USt/Brutto, Lieferscheine als `LI` ohne Beträge. Kennung `papierkram-export/offer/<Nr.>` bzw. `…/delivery/<Nr.>`. Auftragsbestätigungen fehlen im Jahres-ZIP und werden nicht erzeugt. Positionen zu Rechnungen/Belegen liefert der ZIP nicht (nur Summen bzw. Artikelnummern).

### Mahnungen {#mahnungen}

Aus `Mahnungen.csv` ins Archiv (`legacy_dunnings`), keine Forderung und kein Umsatz: Stufe aus `Level`, Verweis auf die gemahnte Rechnung über `papierkram-export/invoice/<Rechnungsnummer>`, Betrag aus `Rechnungsbetrag` (auch englische Schreibweise). Spalte `Rechnungsfirst` ist die Frist der Rechnung (Papierkram-Tippfehler), die Mahnungsfrist steht in `Fälligkeitsdatum`.

## PDF-Zuordnung

| Art | Dateiname | Regel |
| --- | --- | --- |
| Beleg | `{Belegnummer}_1.pdf` | Nummer vor `_n`; `_2`, `_3`, … = weitere Anhänge |
| Rechnung | `Rechnung_<nr>_<Kunde>_<YYYY-MM-DD>.pdf` | Nummer bis zum ersten `_` nach `Rechnung_`; Datum auch mit `_` (`YYYY_MM_DD`) |
| Entwurf | `Rechnung_Entwurf_…` | wird **nicht** übernommen |
| Angebot | `Angebot_<nr>_<Kunde>_<YYYY-MM-DD>.pdf` | wie Rechnung, Präfix `Angebot_` |
| Lieferschein | `Lieferschein_<nr>_…` | Präfix `Lieferschein_` |
| Mahnung | `Mahnung_<nr>_…` | Präfix `Mahnung_` |

Fehlende PDFs: Warnung im Testlauf, Beleg bzw. Dokument landet trotzdem. Zweiter Upload derselben IDs hängt fehlende Dateien und Zahlungszeilen nach; schon vorhandene Belege und Aufträge werden nicht erneut angelegt.

## Testlauf und Import

1. ZIP wählen → **Testlauf starten** (nur lesen).
2. Gegenprobe in der Vorschau: Anzahlen (Kontakte, Rechnungen, Belege, Zahlungszeilen, Angebote, Lieferscheine, Mahnungen, Zeiteinträge, Artikel, Kontoumsätze/Bankkonten, mit/ohne PDF), Summen Brutto Rechnungen / Belege, Summe aller Zahlungszeilen (Vorzeichen wie in der CSV — **nicht** gleich Brutto Rechnungen + Belege).
3. **Diese Daten importieren** → Belege, Aufträge, Mahnungen und Kontoumsätze unveränderlich archiviert, Zeiteinträge und Artikel in den Stammdaten/Leistungen; Original-ZIP unter Archivdateien.
4. Weitere Jahres-ZIPs ebenso — Duplikate werden übersprungen.

Entwürfe (`Rechnungsnr.` oder Status `Entwurf`) zählen als ausgelassen, landen nicht im Archiv.

## Nach dem Import

Im [Abgleich je Jahr](umzug.md#schritt-5-abgleich-je-jahr) können fehlende Beleg-PDFs und fehlende DATEV-/ELSTER-/Kontoauszüge als unvollständig stehen; die Jahres-ZIP liegt schon unter Archivdateien. Offene Posten und Nummernkreis: wie [Umzug nach Haben](umzug.md#schritt-3-offene-posten-übernehmen) bzw. [Rechnungsnummern weiterzählen](umzug.md#rechnungsnummern-weiterzählen).

| Meldung bei offenen Posten | Bedeutung |
| --- | --- |
| Übernehmen | Offen und mit PDF |
| keine Datei aus Papierkram-Export | Offen, PDF fehlt schon im ZIP |
| teilweise bezahlt – Rest … | Skonto oder Rest trotz Status „bezahlt“ — Rest erst in Papierkram ausgleichen oder in Haben buchen |

Nur Posten ohne Blocker übernehmen. Zeiteinträge unter Leistungen prüfen (CSV ohne „abgerechnet“).

## Was fehlt / woanders her

| Fehlt im ZIP-Umzug | Alternative |
| --- | --- |
| SEPA-Mandate | manuell / später |
| Live-Bankabgleich (Abruf, CAMT/CSV) | [Bank](bank.md); Kontoumsätze aus dem ZIP sind nur Archiv |
| Auftragsbestätigungen | außerhalb dieses Umzugs sichern |
| Positionszeilen zu Rechnungen/Belegen | Original-PDF, beim API-Abruf auch vorhandene Quellpositionen |
| DATEV-/GoBD-Stapel, ELSTER, Kontoauszüge | [Exporte ablegen](umzug.md#schritt-4-exporte-ablegen) |

Beim Jahres-Export kommen offene Beträge aus dem Zahlungsstand in Schritt 3 zur Prüfung.

Vor der Kündigung: [Checkliste](umzug.md#vor-der-kündigung).

## Abruf per API

1. Öffne in Haben **Einstellungen › Import**, wähle unter **Bisherige Buchhaltung** **Papierkram (API)** und klicke **Import starten**.
2. Gib die Subdomain und den API-Schlüssel deines Papierkram-Kontos ein. Bei `firma.papierkram.de` ist die Subdomain `firma`. Prüfe und speichere den Zugang. Haben liest die Daten aus Papierkram. [API-Hilfe von Papierkram](https://www.papierkram.de/hilfe/api/)
3. Wähle bei Bedarf **Belege ab Jahr** und starte den Abruf. Mit `2025` fragt Haben Rechnungen und Eingangsbelege ab dem 1. Januar 2025 einschließlich bei Papierkram an. Kontakte, Ansprechpartner, Angebote und Bankumsätze ruft Haben weiterhin für alle Jahre ab. Ohne Startjahr werden auch alle Rechnungen und Eingangsbelege abgerufen.
4. Ergänze die Buchungs- und Steuerexporte sowie die Kontoauszüge und vergleiche die Daten je Jahr mit Papierkram.

Nutze für ältere Geschäftsjahre je eine [Jahres-ZIP](#jahres-export), wenn du deren Belege noch nicht per API archiviert hast. Das ZIP enthält auch die offenen Posten dieser Jahre. Das Startjahr gilt nur für neue Abrufe. Bereits per API archivierte Belege bleiben im Abgleich enthalten und können sich mit danach übernommenen ZIP-Belegen überschneiden.

Der Fortschritt zeigt das API-Restkontingent aus der ersten Antwort, sofern Papierkram den Wert meldet. Bricht der Abruf wegen des Kontingents ab, zeigt Haben den Wert aus der Antwort beim Abbruch, sofern vorhanden. Starte den Abruf erneut, sobald wieder Kontingent verfügbar ist. Das Startjahr bleibt vorausgewählt und Haben erkennt bereits archivierte Einträge wieder.

Kontakte findest du unter **Kontakte**, Ausgangsrechnungen und Eingangsbelege im **Archiv**, Angebote unter **Auftragsdokumente**. Die Bankumsätze des Altbestands liegen im Jahresarchiv unter `lexoffice/bankumsaetze.csv`. Tage, für die Haben das Konto bereits selbst führt, stehen im Bankteil des Jahresarchivs.

Öffne unter **Archiv › Belege** einen Papierkram-Ausgabebeleg. Unter **Positionen aus Papierkram** siehst du die Bezeichnung, die Quellkategorie, den Steuersatz und den Bruttobetrag je Position, soweit sie vorliegen.

### Originaldateien und Zahlungen prüfen

Lade in Papierkram unter **Einstellungen › Export** die Jahres-ZIP herunter und prüfe fehlende Originaldateien und Anhänge daran. Haben übernimmt aus dem API-Abruf keine laufenden offenen Posten. Wenn du sie übernimmst, braucht jede Zahlung einen Nachweis mit Datum, Betrag und Bezug zum Beleg. Prüfe dafür die Zahlungsbuchungen im Bank- oder Kassenkontenblatt. Fasst das Kontenblatt mehrere Zahlungen zusammen, prüfe die einzelnen Zahlungen anhand der Originalunterlagen. [Datenexport aus Papierkram](https://www.papierkram.de/hilfe/datenexport/) · [Kontenblätter aus Papierkram exportieren](https://www.papierkram.de/hilfe/summen-und-saldenliste/#kontenblatter-exportieren)

Wenn ein Abruf fehlgeschlagen ist oder Originalanhänge zu prüfen sind, öffne den Papierkram-Beleg unter **Archiv › Belege**. Entpacke die Jahres-ZIP und wähle unter **Dateistand** die passende **Originaldatei**. Mit **Dateistand speichern** ergänzt du jeweils eine Datei bis 20 MB. Der automatische PDF-Abruf hat dieselbe Grenze. Sichere größere Originaldateien aus der Jahres-ZIP in deinem eigenen Archiv.

Für den Abschluss braucht eine Ausgangsrechnung ihr Original-PDF. Bei einem Eingangsbeleg genügt als Original auch ein Bild oder eine lesbare E-Rechnungs-XML. Markiere **Alle Originaldateien mit Papierkram abgeglichen** nach der Sichtprüfung und speichere den Dateistand. Bereits vorhandene Dateien musst du dabei nicht erneut hochladen. Der Dateiverlauf hält die Bestätigung mit Namen und Zeitpunkt fest.

### Laufender Bankabgleich

Im **Abgleich je Jahr** siehst du die archivierten Bewegungen pro Quellkonto und Währung. Vergleiche Anzahl, Zuflüsse und Abflüsse mit deinen Unterlagen. Die Summen sind Bewegungen im Archiv und kein Kontostand oder Vollständigkeitsnachweis.

Für den laufenden Abgleich wählst du in Haben unter **Bank** das entsprechende Konto und importierst einen Originalauszug der Bank, möglichst CAMT.053. Prüfe, dass der Zeitraum zusammenhängend ist und sich mit bereits importierten Auszügen nicht überschneidet. Vor dem ersten automatischen Abruf wählst du unter **Umsätze abrufen ab** den Tag nach dem letzten Tag, den der importierte Auszug abdeckt. [Bankimport in Haben](bank.md#so-gehst-du-vor) · [Beginn des Bankabrufs](bank.md#welche-umsätze-abgerufen-werden)

Stelle Papierkram erst ab, wenn du die Originale, den Bankbestand und die weitere Bearbeitung der offenen Posten geprüft hast.
