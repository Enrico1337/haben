// Jahresaufstellung des häuslichen Arbeitszimmers (#2934, #3538), A4 hoch, Zielbild 3-Seiten-Form: Seite 1 mit Kopf,
// betriebenem Anteil netto, Abzugsmethode und Konto der Anlage EÜR, Jahresübersicht nach Kostenart, Zeile zu E6003101,
// USt-Hinweis, Belegverzeichnis und Umfang; danach je ein Halbjahr (Januar bis Juni, Juli bis Dezember) mit Monatssummen.
// Alle Texte und Beträge kommen fertig formatiert als JSON über sys.inputs.data; diese Vorlage rechnet nichts und liest nur `d`.

// Beleg-Spalte: Ein Dateiname ohne Leerstelle (#3485) bricht in der Spalte um, statt in die Bezeichnung zu laufen
#import "footer-format.typ": zellentext

#let d = json(bytes(sys.inputs.data))

#let muted = rgb("666666")
#let ink = rgb("111111")
#let rule = rgb("d5d5d5")
#let semibold(body) = text(font: "IBM Plex Sans SmBld", body)

#set document(title: d.docTitle, author: d.firma)
#set text(font: "IBM Plex Sans", size: 9pt, fill: ink, lang: "de", region: "de", number-type: "lining", number-width: "tabular")
#set par(leading: 0.55em, spacing: 0.9em)
#set page(
  paper: "a4",
  margin: (top: 16mm, bottom: 18mm, left: 15mm, right: 15mm),
  footer: context grid(
    columns: (1fr, auto),
    text(size: 7.5pt, fill: muted, d.fussLinks),
    text(size: 7.5pt, fill: muted, [Seite #counter(page).display() von #counter(page).final().first()]),
  ),
)

// Kopfzeile links Titel / EÜR Jahr, rechts Stand
#grid(
  columns: (1fr, auto),
  text(size: 8pt, fill: muted, d.kopfLinks),
  text(size: 8pt, fill: muted, d.standText),
)
#v(1.5mm)
#semibold(text(size: 15pt, d.title))
#if d.steuerpflichtiger != "" [
  #linebreak()
  #text(size: 9.5pt, d.steuerpflichtiger)
]
#if d.anschriftDesBetriebs != "" [
  #linebreak()
  #text(size: 9.5pt, d.anschriftDesBetriebs)
]
#if d.objektzeile != "" [
  #linebreak()
  #text(size: 9.5pt, d.objektzeile)
]
#v(2mm)

// BETRIEBLICHER ANTEIL NETTO mit Fläche und Flächenanteil; entfällt in einem Jahr nur mit Pauschale
#if d.betrieblicherAnteil != none [
  #block(width: 100%, fill: rgb("f4f4f4"), inset: 2.5mm, radius: 1mm)[
    #grid(
      columns: (1fr, auto),
      align: (left + bottom, right + bottom),
      text(size: 8pt, fill: muted, d.betrieblicherAnteil.titel),
      semibold(text(size: 14pt, d.betrieblicherAnteil.betrag)),
    )
    #for f in d.betrieblicherAnteil.flaechen [
      #text(size: 8pt, fill: muted, f)
    ]
  ]
  #v(2mm)
]

#if d.abzugsmethode != "" [
  #text(size: 8.5pt, d.abzugsmethode)
  #v(1mm)
]
#text(size: 8.5pt, semibold(d.kontoZeile))

// Trenn-Satz nur im gesperrten Fehlerfall: Pauschale und tatsächliche Kosten zugleich gebucht (#3523, #3573)
#if d.leitung != "" [
  #v(2mm)
  #block(fill: rgb("f4f4f4"), inset: 2.5mm, radius: 1mm, width: 100%, text(size: 8pt, d.leitung))
]

// Jahresübersicht nach Kostenart
#if d.jahresuebersicht != none [
  #v(2.5mm)
  #semibold(text(size: 11pt, d.jahresuebersicht.titel))
  #v(1mm)
  #table(
    columns: (1fr, 22mm, 22mm, 22mm, 22mm, 22mm),
    align: (left + bottom, right + bottom, right + bottom, right + bottom, right + bottom, right + bottom),
    stroke: (x, y) => if y == 0 { (bottom: 0.6pt + ink) } else { (bottom: 0.4pt + rule) },
    inset: (x: 1.4mm, y: 0.85mm),
    table.header(
      text(size: 8pt, fill: muted, [Kostenart]),
      text(size: 8pt, fill: muted, [Betr. netto]),
      text(size: 8pt, fill: muted, [USt betr.]),
      text(size: 8pt, fill: muted, [Betr. brutto]),
      text(size: 8pt, fill: muted, [Privat brutto]),
      text(size: 8pt, fill: muted, [Gesamt €]),
    ),
    ..d.jahresuebersicht.zeilen.map(j => (
      j.kostenart,
      j.netto,
      j.steuer,
      j.brutto,
      j.privat,
      j.gesamt,
    )).flatten(),
    semibold(d.jahresuebersicht.summe.kostenart),
    semibold(d.jahresuebersicht.summe.netto),
    semibold(d.jahresuebersicht.summe.steuer),
    semibold(d.jahresuebersicht.summe.brutto),
    semibold(d.jahresuebersicht.summe.privat),
    semibold(d.jahresuebersicht.summe.gesamt),
  )
]

// E6003101-Zeile (#3624): die Zeile E6003101 der Anlage EÜR (ohne Jahrespauschale; 2023 samt der verbleibenden Tagespauschale)
#if d.e6003101Zeile != "" [
  #v(2mm)
  #semibold(text(size: 9.5pt, d.e6003101Zeile))
]

// Jahrespauschale statt tatsächlicher Kosten (zwischen Jahresübersicht und Hinweis/Verzeichnis)
#if d.pauschale != none [
  #v(2.5mm)
  #semibold(text(size: 11pt, d.pauschale.titel))
  #v(1mm)
  #table(
    columns: (1fr, auto),
    align: (left + bottom, right + bottom),
    stroke: (x, y) => (bottom: 0.4pt + rule),
    inset: (x: 1.5mm, y: 1.2mm),
    d.pauschale.zeile,
    semibold(d.pauschale.betrag),
  )
  #v(1.5mm)
  #text(size: 8pt, fill: muted, d.pauschale.satz)
]

// USt-Hinweis, ohne Kontrollsumme (#3624)
#v(2mm)
#text(size: 8pt, fill: muted, d.ustHinweis)

// Belegverzeichnis: verwirft Belegkennungen auf Seite 1, die Spalte ID der Tabellen trägt den Buchstaben
#if d.belegverzeichnis.zeilen.len() > 0 [
  #v(2.5mm)
  #semibold(text(size: 11pt, d.belegverzeichnis.titel))
  #v(1mm)
  #table(
    columns: (10mm, 60mm, 1fr),
    align: (left + bottom, left + bottom, left + bottom),
    stroke: (x, y) => if y == 0 { (bottom: 0.6pt + ink) } else { (bottom: 0.4pt + rule) },
    inset: (x: 1.4mm, y: 0.85mm),
    table.header(
      text(size: 8pt, fill: muted, [ID]),
      text(size: 8pt, fill: muted, [Referenz]),
      text(size: 8pt, fill: muted, [Kurztext]),
    ),
    ..d.belegverzeichnis.zeilen.map(b => (
      semibold(b.id),
      zellentext(b.referenz),
      b.kurztext,
    )).flatten(),
  )
]

// Umfang der Aufstellung
#v(2.5mm)
#semibold(text(size: 10pt, d.umfang.titel))
#v(1mm)
#text(size: 8pt, d.umfang.text)

// Hinweise gesammelt unter den Tabellen
#if d.hinweise.len() > 0 [
  #v(2.5mm)
  #semibold(text(size: 10pt, d.hinweiseTitel))
  #v(1mm)
  #for h in d.hinweise [
    #block(above: 0.2em, below: 0.6em)[– #h]
  ]
]

// Je Halbjahr eine Seite mit den Zeilen je Monat, Monatssummen und „Summe Halbjahr“. Der Umbruch ist weich (#3580): Reicht
// Seite 1 einmal über, beginnt das erste Halbjahr auf derselben Seite wie der Rest statt auf einer fast leeren Folgeseite.
#for h in d.halbjahre [
  #pagebreak(weak: true)
  #semibold(text(size: 12pt, h.titel))
  #v(1.5mm)
  #if h.leer [
    #text(fill: muted, d.leerHalbjahr)
    #v(2mm)
  ]
  #table(
    columns: (21mm, 9mm, 1fr, 20mm, 18mm, 20mm, 20mm, 20mm),
    align: (left + bottom, left + bottom, left + bottom, right + bottom, right + bottom, right + bottom, right + bottom, right + bottom),
    stroke: (x, y) => if y == 0 { (bottom: 0.6pt + ink) } else { (bottom: 0.4pt + rule) },
    inset: (x: 1.2mm, y: 0.9mm),
    table.header(
      text(size: 8pt, fill: muted, [Datum]),
      text(size: 8pt, fill: muted, [ID]),
      text(size: 8pt, fill: muted, [Buchung]),
      text(size: 8pt, fill: muted, [Betr. netto]),
      text(size: 8pt, fill: muted, [USt betr.]),
      text(size: 8pt, fill: muted, [Betr. brutto]),
      text(size: 8pt, fill: muted, [Privat brutto]),
      text(size: 8pt, fill: muted, [Gesamt €]),
    ),
    ..h.monate.map(m => (
      ..m.zeilen.map(z => (
        z.datum,
        semibold(z.id),
        [#z.buchung],
        z.netto,
        z.steuer,
        z.brutto,
        z.privat,
        z.gesamt,
      )).flatten(),
      table.cell(colspan: 3, semibold("Summe " + m.name)),
      semibold(m.summe.netto),
      semibold(m.summe.steuer),
      semibold(m.summe.brutto),
      semibold(m.summe.privat),
      semibold(m.summe.gesamt),
    )).flatten(),
    table.cell(colspan: 3, semibold("Summe Halbjahr")),
    semibold(h.summe.netto),
    semibold(h.summe.steuer),
    semibold(h.summe.brutto),
    semibold(h.summe.privat),
    semibold(h.summe.gesamt),
  )
]

// Belege ohne Zahlung: eigene Tabelle nach dem zweiten Halbjahr, gleiche Spalten, erste Zelle „–“
#if d.ohneZahlung.zeilen.len() > 0 [
  #v(6mm)
  #semibold(text(size: 12pt, d.ohneZahlung.titel))
  #v(1.5mm)
  #table(
    columns: (21mm, 9mm, 1fr, 20mm, 18mm, 20mm, 20mm, 20mm),
    align: (left + bottom, left + bottom, left + bottom, right + bottom, right + bottom, right + bottom, right + bottom, right + bottom),
    stroke: (x, y) => if y == 0 { (bottom: 0.6pt + ink) } else { (bottom: 0.4pt + rule) },
    inset: (x: 1.2mm, y: 0.9mm),
    table.header(
      text(size: 8pt, fill: muted, [Datum]),
      text(size: 8pt, fill: muted, [ID]),
      text(size: 8pt, fill: muted, [Buchung]),
      text(size: 8pt, fill: muted, [Betr. netto]),
      text(size: 8pt, fill: muted, [USt betr.]),
      text(size: 8pt, fill: muted, [Betr. brutto]),
      text(size: 8pt, fill: muted, [Privat brutto]),
      text(size: 8pt, fill: muted, [Gesamt €]),
    ),
    ..d.ohneZahlung.zeilen.map(z => (
      z.datum,
      semibold(z.id),
      [#z.buchung],
      z.netto,
      z.steuer,
      z.brutto,
      z.privat,
      z.gesamt,
    )).flatten(),
  )
]

// Wachposten: Zeilen mit Zahlungsdatum außerhalb des Jahres (der Server übergibt solche Zeilen nicht)
#if d.ausserhalb != none [
  #v(6mm)
  #semibold(text(size: 12pt, d.ausserhalb.titel))
  #v(1.5mm)
  #table(
    columns: (21mm, 9mm, 1fr, 20mm, 18mm, 20mm, 20mm, 20mm),
    align: (left + bottom, left + bottom, left + bottom, right + bottom, right + bottom, right + bottom, right + bottom, right + bottom),
    stroke: (x, y) => if y == 0 { (bottom: 0.6pt + ink) } else { (bottom: 0.4pt + rule) },
    inset: (x: 1.2mm, y: 0.9mm),
    table.header(
      text(size: 8pt, fill: muted, [Datum]),
      text(size: 8pt, fill: muted, [ID]),
      text(size: 8pt, fill: muted, [Buchung]),
      text(size: 8pt, fill: muted, [Betr. netto]),
      text(size: 8pt, fill: muted, [USt betr.]),
      text(size: 8pt, fill: muted, [Betr. brutto]),
      text(size: 8pt, fill: muted, [Privat brutto]),
      text(size: 8pt, fill: muted, [Gesamt €]),
    ),
    ..d.ausserhalb.zeilen.map(z => (
      z.datum,
      semibold(z.id),
      [#z.buchung],
      z.netto,
      z.steuer,
      z.brutto,
      z.privat,
      z.gesamt,
    )).flatten(),
  )
]

#v(5mm)
#text(size: 7.5pt, fill: muted, d.fussnote)
