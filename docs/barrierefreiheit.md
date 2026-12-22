---
title: "Barrierefreiheit und Tastaturbedienung"
description: >-
  Haben ist vollständig per Tastatur bedienbar und wird in der CI automatisch gegen WCAG 2.2 AA
  geprüft – mit Tastenkürzeln und Hinweisen für Screenreader.
---

# Barrierefreiheit und Tastatur

Haben lässt sich vollständig mit der Tastatur bedienen und erfüllt nach den automatischen Prüfungen die Kriterien der WCAG 2.2 auf Stufe AA. Jede Änderung wird in der CI mit [axe-core](https://github.com/dequelabs/axe-core) und eigenen Tastaturtests geprüft ([Wie das geprüft wird](#wie-das-geprüft-wird)).

> [!NOTE]
> Automatische Prüfungen finden etwa ein Drittel bis die Hälfte aller Barrieren. Mit Screenreadern (NVDA, VoiceOver, Orca) ist Haben noch nicht systematisch getestet. Wenn dir etwas auffällt, freuen wir uns über ein [Issue](https://github.com/Speicherstadt/haben/issues).

## Mit der Tastatur bedienen

| Taste | Wirkung |
| --- | --- |
| `Tab` / `Umschalt+Tab` | Zum nächsten bzw. vorigen Bedienelement. Das Element mit dem Fokus hat immer einen sichtbaren Rahmen. |
| `Enter` | Link öffnen, Knopf auslösen, Formular absenden |
| `Leertaste` | Knopf auslösen, Haken setzen, Abschnitt oder Gruppen-Flyout öffnen |
| `Strg+K` / `⌘+K`, `/` | [Schnellsuche](suche.md) öffnen (`/` nur außerhalb von Eingabefeldern, am Handy auch über die Lupe neben **Menü**); darin `Pfeil hoch`/`runter`, `Home`/`End` und `Enter` zum Öffnen |
| `Strg+B` / `⌘+B` | Seitenleiste am Desktop ein- und ausklappen (nicht in Eingabefeldern) |
| `?` | Übersicht der Tastenkürzel öffnen. Sie zeigt nur, was auf der aktuellen Seite wirkt: zuerst die Kürzel der Seite, zuletzt unter **Global** die, die überall gelten (nur außerhalb von Eingabefeldern; ohne Tastatur über **Tastenkürzel anzeigen** in der [Schnellsuche](suche.md#aktionen)) |
| `Pfeil hoch`/`runter`, `Pfeil rechts`/`links` | In der eingeklappten Seitenleiste von Symbol zu Symbol, Marke und Schnellsuche eingeschlossen; `Pfeil rechts` öffnet das Flyout einer Gruppe, darin von Link zu Link, `Pfeil links` schließt es wieder |
| `Esc` | Schließt ein Gruppen-Flyout der eingeklappten Seitenleiste, das Menü auf dem Handy, die Befehlspalette oder die Übersicht der Tastenkürzel und gibt den Fokus an den Auslöser zurück; blendet den Namen eines Symbols der eingeklappten Leiste aus |

- **Zum Inhalt springen:** Der erste `Tab` auf jeder Seite zeigt den Link **Zum Inhalt springen**. Mit `Enter` überspringst du die Navigation.
- **Nach einem Seitenwechsel** steht der Fokus am Anfang des Inhalts, nicht mehr in der Navigation. Der nächste `Tab` führt zum ersten Element der neuen Seite. Filter und Suche ändern nur die Liste, der Fokus bleibt, wo er ist. Nach den Aktionen **Beleg hochladen** und **Umsätze importieren** der [Schnellsuche](suche.md#aktionen) steht er auf dem Knopf für die Dateiauswahl.
- **Links in einen neuen Tab** (Anleitungen, PDFs, Protokolle): Der Screenreader liest „(öffnet in neuem Tab)“ mit dem Namen des Links.
- **Anmelden:** Nach **Passwort verwenden** steht der Fokus im Feld **E-Mail**.
- **Knopfzeilen:** `Tab` geht die Knöpfe in der Folge durch, in der sie zu sehen sind. Eine Hauptaktion wie **Speichern** steht zuletzt, ein Gefahrknopf wie **Löschen** zuerst und fragt nach, bevor er Gespeichertes löscht. Ausnahme ist die Rückfrage am Handy: **Abbrechen** steht unter der Aktion, hat beim Öffnen den Fokus, und `Tab` geht von dort nach oben zur Aktion.
- **Fehlende Angaben:** Der Knopf eines Formulars bleibt bedienbar, auch wenn noch etwas fehlt. Ein Druck darauf schreibt unter jedes betroffene Feld, was fehlt, und setzt den Fokus ins erste davon; der Screenreader liest Feldname und Fehler. Eine Blase des Browsers erscheint dabei nie. Gesperrt ist ein Knopf nur, während er arbeitet, wenn es nichts zu tun gibt oder wenn der Grund direkt darüber steht, etwa ein fehlendes ELSTER-Zertifikat.
- **Nach einer Auswahl** liest der Screenreader zum Beispiel den Hinweis zum geringwertigen Wirtschaftsgut oder zu einem Sondergebiet in der Kundenanschrift vor. Fehlt bei der gewählten Umsatzsteuer-Behandlung eine Bestätigung, hörst du das am Feld „Umsatzsteuer“. Der Fokus bleibt, wo er ist. Die Erklärung zur degressiven Abschreibung hörst du am Feld für den Abschreibungssatz. Hinweise, die beim Tippen im selben Feld mitlaufen, hörst du mit dem Feld.
- **Dateien hochladen:** Statt Drag-and-drop öffnen **Dateien auswählen** und **Foto aufnehmen** den Dateidialog des Systems.
- **Positionen verschieben** (Rechnung, Angebot, wiederkehrende Rechnung, Lieferschein ohne Auftragsbestätigung): `Enter` oder `Leertaste` am Griff vorn an der Position öffnet **Nach oben** und **Nach unten**; am Griff einer Überschrift heißen sie **Gruppe nach oben** und **Gruppe nach unten** und verschieben ihre ganze Gruppe. Der Fokus bleibt am Griff, der Screenreader nennt die neue Stelle.
- **Kunde, Lieferant, Artikel und Ort suchen:** Beim Tippen erscheint eine Trefferliste, beim Ort die Orte zur deutschen PLZ. `Pfeil runter` und `Pfeil hoch` bewegen den aktiven Treffer und laufen an den Enden um; unter dem letzten erreichen sie Aktionen wie „Neuen Kunden anlegen“, die `Enter` auslöst. `Enter` übernimmt einen Treffer, bei Kunden, Lieferanten und Ort auch `Tab`, nie eine Aktion; `Esc` schließt die Liste, in einem Dialog nur die Liste. Ist keine Liste zu sehen, schickt `Enter` das Formular ab, `Esc` schließt einen Dialog. `Alt+Pfeil runter` öffnet sie, ohne den Treffer zu wechseln. `Pos1`, `Ende` und `Bild auf`/`Bild ab` bleiben im Feld. Den gewählten Kontakt bearbeitet der Stift im Feld.
- **Platzhalter in Textfeldern** (Kopf- und Fußtext von Rechnung und Angebot, Zahlungssatz, Textbausteine, E-Mail-Vorlagen, Fußzeile, Zusatzfelder der Ablage, Vertragsnummer, Beschreibung der Dauerbeleg-Positionen und Notiz eines Dauerbelegs): `{` öffnet die Liste der Platzhalter an der Schreibmarke. Weitere Buchstaben filtern, die Pfeile wählen, `Enter` oder `Tab` setzt ein, `Esc` schließt die Liste und lässt den Text stehen. **{ } Platzhalter** über dem Feld erreichst du mit `Umschalt+Tab`. Im Menü öffnet `Pfeil rechts` eine Gruppe, `Pfeil links` und `Esc` gehen zurück. Haben ersetzt das Kontextmenü des Browsers nicht, Rechtschreibvorschläge und Einfügen bleiben dort.
- **Steuersatz am Beleg:** Tippen zeigt die passenden Sätze und den getippten als letzte Zeile. Die Pfeile bewegen, `Enter` und `Tab` übernehmen, `Esc` stellt den vorigen Satz wieder her; Mehrdeutiges übernimmt das Feld beim Verlassen nicht.
- **Auswahl** (etwa Umsatzsteuer im Rechnungseditor, Schrift der Beleggestaltung):
    - Geschlossen: `Enter`, `Leertaste` oder die Pfeile öffnen die Liste beim gewählten Eintrag, `Pos1` und `Ende` beim ersten und letzten, ein Buchstabe beim nächsten passenden nach dem gewählten; mehrere Buchstaben schnell nacheinander suchen weiter, derselbe Buchstabe wiederholt geht zum nächsten.
    - Offen: Die Pfeile bewegen und laufen an den Enden um; `Pos1` und `Ende` springen zum ersten und letzten Eintrag, `Bild auf` und `Bild ab` um zehn, ohne Umlauf. Ausgegraute Einträge lassen sich ansteuern, damit der Grund vorgelesen wird, aber nicht wählen.
    - Schließen: `Enter`, `Leertaste` und `Alt`+`Pfeil hoch` übernehmen, `Tab` übernimmt und geht weiter, `Esc` schließt ohne Änderung.
    - Am Handy öffnet die Liste als Blatt von unten, mit denselben Tasten.
    - Bei der Schrift in der Vorschau zeigt das Blatt den aktiven Eintrag zur Probe; `Enter` und `Leertaste` übernehmen dort, ohne die Liste zu schließen, `Esc` nimmt die Probe zurück.
- **Datum:** Tippe das Datum als `TT.MM.JJJJ` (auch „3.11.2026“ oder „03112026“). `Tab` führt bei einem ausgefüllten optionalen Feld zuerst zu **Datum leeren**, dann zu **Kalender öffnen**; `Enter` öffnet den Kalender im erkennbaren Monat der Eingabe, sonst auf dem gewählten Tag oder heute. Liegt der Starttag außerhalb des erlaubten Zeitraums, öffnet der Kalender am nächstgelegenen erlaubten Tag. `Alt`+`Pfeil runter` öffnet ihn direkt aus dem Feld.
    - Im Kalender: Die Pfeile wandern um einen Tag bzw. eine Woche, `Pos1` und `Ende` zum Anfang und Ende der Woche, `Bild auf` und `Bild ab` um einen Monat, mit `Umschalt` um ein Jahr. `Enter` oder `Leertaste` wählen, `Esc` schließt ohne Änderung, der Fokus geht zurück ins Feld.
    - Der Monat über den Tagen ist ein Knopf („Juni 2026, Monat und Jahr wählen“): `Enter` zeigt die zwölf Monate mit dem Jahr zwischen zwei Pfeilen, der Fokus steht auf dem gezeigten Monat. Ein Monat führt zurück zu den Tagen, mit demselben Tag, am Monatsende mit dem letzten, beides innerhalb der erlaubten Tage.
    - Das Jahr über den Monaten ist ebenso ein Knopf („2026, Jahr wählen“): `Enter` zeigt zwölf Jahre, die Pfeile daneben blättern um zwölf, der Fokus steht auf dem gezeigten Jahr. Ein Jahr führt zurück zu den Monaten.
    - `Esc` führt in Monaten und Jahren ohne Wechsel eine Stufe zurück zum Knopf, der sie geöffnet hat; der Kalender bleibt offen.
    - Ist ein getippter Text beim Verlassen kein Datum oder liegt der Tag außerhalb des Erlaubten, bleibt er stehen; das Feld ist als ungültig markiert, die Meldung steht darunter und wird mit dem Feld vorgelesen. Gibt es einen Tag nicht, nennt sie den Grund, etwa „Den 31.04.2026 gibt es nicht, der April hat 30 Tage.“ Bis das Datum stimmt, speichert das Formular nicht und setzt den Fokus in dieses Feld.
    - Am Handy öffnet der Kalender als Blatt von unten, mit denselben Tasten.
- Unter **Darstellung** unten in der Navigation wechseln `Pfeil links` und `Pfeil rechts` zwischen Farbe und Modus. Gibt der Betreiber die Farbe fest vor, bleibt nur die Spalte für den Modus. Die Pfeile hoch und runter zeigen den Eintrag zur Probe. `Enter` übernimmt ihn, `Esc` stellt die gespeicherte Wahl wieder her. Am Handy öffnet sich ein Blatt mit Optionsfeldern.
- **Diagramm unter Auswertungen:** Mit `Tab` springst du von Monat zu Monat und siehst die Werte. Dieselben Zahlen stehen unter **Als Tabelle**.

Tastenkürzel einzelner Seiten und der Textfelder, wie sie auch die Übersicht mit `?` zeigt:

| Seite | Kürzel |
| --- | --- |
| [Bankabgleich](bank.md#zuordnen) | `Enter` ordnet zu, `J` nächster, `K` voriger Umsatz, `Leertaste` markiert einen Umsatz mit bestätigbarem Vorschlag zum gemeinsamen Bestätigen |
| [Beleg prüfen](belege.md#belege-nacheinander-prüfen) | `J`/`→` nächster, `K`/`←` voriger Beleg, `Strg+Enter` / `⌘+Enter` bucht, `Esc` zurück zur Liste |
| [Seitenansicht eines Belegs](belege.md) mit dem Fokus in den Seiten | `Strg++` / `⌘++` heranzoomen, `Strg+-` / `⌘+-` herauszoomen, `Strg+0` / `⌘+0` auf Breite einpassen |
| [Belegtexte](rechnungen-texte.md#fett-kursiv-unterstrichen-und-listen) und andere Textfelder mit den Knöpfen **F**, **K**, **U** | `Strg+B` / `⌘+B` fett, `Strg+I` / `⌘+I` kursiv, `Strg+U` / `⌘+U` unterstrichen |

Die Kürzel der Seiten wirken nicht, solange der Fokus in einem Eingabefeld steht; nur `Strg+Enter` bucht einen Beleg auch aus einem Eingabefeld. Steht der Fokus in einem Bereich, der seitlich rollt (ein herangezoomter Beleg, eine breite Tabelle), rollen `←` und `→` den Bereich, statt den Beleg zu wechseln. Haben zeigt die Kürzel so, wie sie auf deiner Tastatur stehen: am Mac, iPhone und iPad mit `⌘`, sonst mit `Strg`.

## Darstellung

- **Kontraste:** Text, Links und Knöpfe erreichen in allen vier Farben, hell und dunkel, mindestens 4,5:1, Fokusrahmen und Bedienelemente mindestens 3:1. Auf dem weißen Beleg behalten Fundstellen und Suchtreffer die Farben des hellen Modus.
- **Vergrößern:** Die Seiten passen sich der Breite an. Auch bei 390 px Breite (Handy oder stark vergrößert) gibt es keine waagrechte Bildlaufleiste. Breite Tabellen scrollen dann in ihrer Karte; ist eine Tabelle breiter als der Platz, erreichst du sie mit `Tab` und scrollst mit den Pfeiltasten.
- **Tippflächen** sind mindestens 24 × 24 px groß, Knöpfe und Eingabefelder auf Touch-Geräten 44 px hoch.
- **Weniger Bewegung:** Ist im System „Bewegung reduzieren“ eingestellt, verzichtet Haben auf Übergänge.
- **Sprache:** Die Seiten sind als Deutsch ausgezeichnet (`lang="de"`), damit Vorlese- und Übersetzungsprogramme richtig betonen.

## PDFs

In Rechnungen, Angeboten, Mahnungen und den übrigen PDFs, die Haben selbst setzt, findet ein Screenreader den Titel als Überschrift, erkennt Tabellen und liest den Firmennamen als Alternativtext zum Logo. Briefpapier, Falzmarken und den großen Entwurfsstempel überspringt er. Bei Entwürfen von Rechnungen und Mahnungen nennt der Dokumenttitel den Entwurfsstatus. Bei einem [eigenen Layout](belegvorlagen.md) bestimmt die Vorlage die Dokumentstruktur und den Titel (`set document(title: d.docTitle)`). Das Übermittlungsprotokoll von ELSTER erzeugt ERiC.

Hat ein PDF aus Haben einen Dokumenttitel, bittet es das PDF-Programm, ihn statt des Dateinamens im Fenster zu zeigen.

Die PDFs der eingebauten Layouts erfüllen die automatisch prüfbaren Regeln von PDF/UA-1 ([veraPDF](https://verapdf.org/)), sind aber nicht als PDF/UA gekennzeichnet, weil eigene Layouts das nicht sicher erfüllen. Lesereihenfolge und Sinn der Alternativtexte hat noch kein Mensch geprüft.

## Wie das geprüft wird

Die CI prüft:

- mit [axe-core](https://github.com/dequelabs/axe-core) gegen WCAG 2.0 bis 2.2 (A und AA), am Desktop und am Handy (320 px), bei jeder Änderung die Kernseiten, jede Nacht alle Seiten; die Farbkontraste in jeder Farbe hell und dunkel
- Anmelden nur mit der Tastatur, den Sprunglink, den Fokus nach einem Seitenwechsel und einen sichtbaren Fokusrahmen von mindestens 2 px
- Handy-Menü und Schnellsuche: `Esc` schließt sie und gibt den Fokus an den Auslöser zurück

Wie die Tests laufen, steht unter [Entwicklung](entwicklung.md#ende-zu-ende-tests-mit-playwright).

Für neue Oberflächen gelten die Regeln aus [`DESIGN.md`](https://github.com/Speicherstadt/haben/blob/main/DESIGN.md#barrierefreiheit) (Felder, Auswahllisten, Fokusring, Reihenfolge der Knöpfe), dazu:

- Dialoge sind `<dialog>` mit `showModal()`: Der Fokus geht hinein, `Esc` schließt, beim Schließen kehrt er auf den Auslöser zurück.
- Wer `outline: none` setzt, zeigt den Fokus anders; was beim Scrollen stehen bleibt, verdeckt kein Element mit Fokus (WCAG 2.4.11).
- Verschwindet das Element mit dem Fokus, bekommt das nächste sinnvolle Element den Fokus.
