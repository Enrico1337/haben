import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arbeitszimmerAufstellung, type AufstellungBelegQuelle, type AufstellungZeile } from "@haben/core";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { arbeitszimmerAufstellungPdfData, buildArbeitszimmerAufstellungPdf, type AufstellungFirma } from "./arbeitszimmer-aufstellung.ts";

/*
 * Das Blatt der Jahresaufstellung (#2934, #3538) als PDF: drei Seiten Zielbild (Kopf/Jahresübersicht/Verzeichnis, Januar bis
 * Juni, Juli bis Dezember), die Zahlen kommen fertig aus der reinen Funktion. Keine Zahl der Vorlage entsteht aus einer
 * eigenen Rechnung. Alle Beträge, Flächen und Belege sind erfunden und rund.
 */

function pdfText(pdf: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), "haben-arbeitszimmer-"));
  try {
    writeFileSync(join(dir, "aufstellung.pdf"), pdf);
    return execFileSync("pdftotext", ["-layout", join(dir, "aufstellung.pdf"), "-"], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const firma: AufstellungFirma = { name: "Testfirma", strasse: "Beispielweg 12", plz: "12345", ort: "Musterstadt" };

const flaecheVorn = { arbeitszimmer: 16, wohnung: 48, prozent: 3_334 };
const flaecheHinten = { arbeitszimmer: 20, wohnung: 48, prozent: 4_167 };

function quelle(over: Partial<AufstellungBelegQuelle> = {}): AufstellungBelegQuelle {
  const id = over.id ?? "b1";
  return {
    id,
    quelldokument: over.quelldokument ?? id,
    rechnungsnummer: "MB-1",
    dateiname: "miete.pdf",
    belegdatum: "2026-02-10",
    lieferant: "Hausverwaltung Muster",
    vorlagenname: null,
    beschreibung: "Miete Arbeitszimmer",
    dokumentId: "b1",
    ...over,
  };
}

function zeile(over: Partial<AufstellungZeile> = {}): AufstellungZeile {
  return {
    beleg: "b1",
    bezeichnung: "Miete Arbeitszimmer",
    datum: "2026-02-10",
    netto: 33_340,
    steuer: 6_335,
    brutto: 39_675,
    betrieblich: 33_340,
    privat: 66_660,
    konto: "4288",
    zeile: "E6003101",
    flaeche: flaecheVorn,
    ...over,
  };
}

const belege = [
  quelle({ id: "b1" }),
  quelle({ id: "b2", rechnungsnummer: "MB-2", dateiname: "abschlag.pdf", belegdatum: "2026-03-10", beschreibung: "Abschlag März" }),
  quelle({ id: "b3", rechnungsnummer: "MB-3", dateiname: "miete2.pdf", belegdatum: "2026-09-10", beschreibung: "Miete ab September" }),
  quelle({ id: "b4", rechnungsnummer: "MB-4", dateiname: "miete3.pdf", belegdatum: "2026-12-10", beschreibung: "Miete Dezember" }),
];

const aufstellung = () =>
  arbeitszimmerAufstellung({
    jahr: 2026,
    kosten: [
      zeile(),
      zeile({
        beleg: "b2",
        datum: "2026-03-10",
        betrieblich: 12_000,
        netto: 12_000,
        steuer: 2_280,
        brutto: 14_280,
        privat: 36_000,
        bezeichnung: "Abschlag Strom",
      }),
      zeile({ beleg: "b3", datum: "2026-09-10", flaeche: flaecheHinten, betrieblich: 10_000, netto: 10_000, steuer: 1_900, brutto: 11_900, privat: 14_000 }),
      zeile({ beleg: "b4", datum: "2026-12-10", flaeche: flaecheHinten, betrieblich: 10_000, netto: 10_000, steuer: 1_900, brutto: 11_900, privat: 14_000 }),
    ],
    ohneZahlung: [],
    belege,
    pauschale: null,
    vorsteuerAbziehbar: 17_100,
  });

describe("Jahresaufstellung Arbeitszimmer als PDF (#3538)", () => {
  it("formatiert Kopf, Spalten, Jahresübersicht, Verzeichnis und Halbjahre aus den gelieferten Zahlen", () => {
    const a = aufstellung();
    const d = arbeitszimmerAufstellungPdfData(a, firma, "2026-12-31");
    expect(d.docTitle).toBe("Jahresaufstellung Arbeitszimmer 2026 Testfirma");
    expect(d.kopfLinks).toBe("Jahresaufstellung Arbeitszimmer 2026 / EÜR 2026");
    expect(d.standText).toBe("Stand 31.12.2026");
    expect(d.title).toBe("Häusliches Arbeitszimmer");
    expect(d.steuerpflichtiger).toBe("Steuerpflichtiger: Testfirma");
    expect(d.anschriftDesBetriebs).toBe("Anschrift des Betriebs: Beispielweg 12, 12345 Musterstadt");
    expect(d.objektzeile).toBe("Februar bis Dezember 2026 · 4 Quelldokumente · 4 Buchungsvorgänge · 4 Buchungspositionen");
    expect(d.betrieblicherAnteil).toMatchObject({ titel: "BETRIEBLICHER ANTEIL NETTO", betrag: "653,40" });
    expect(d.betrieblicherAnteil?.flaechen).toEqual([
      "Arbeitszimmer 16,00 m² / Wohnung 48,00 m² · Flächenanteil 33,34 % · Februar bis März",
      "Arbeitszimmer 20,00 m² / Wohnung 48,00 m² · Flächenanteil 41,67 % · September bis Dezember",
    ]);
    expect(d.kontoZeile).toBe("Konto 4288 / Anlage EÜR E6003101");
    expect(d.jahresuebersicht?.zeilen.map((z) => z.kostenart)).toEqual(["Miete Arbeitszimmer", "Abschlag Strom"]);
    expect(d.jahresuebersicht?.summe).toMatchObject({ kostenart: "Summe in Euro", netto: "653,40", brutto: "777,55", privat: "1.306,60", gesamt: "2.084,15" });
    // #3624: Die Kontrollsumme samt Klammer zum Mischbeleg ist entfallen; unter der Jahresübersicht steht die Summe
    // von `betrieblich` als Zeile zu E6003101, und der USt-Hinweis nennt nur noch Spalte und § 15 UStG.
    expect(d.e6003101Zeile).toBe("In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen: 653,40 €");
    expect(d.ustHinweis).toBe("Die Spalte „USt betr.“ zeigt die Umsatzsteuer auf den betrieblichen Anteil. Ob sie abziehbar ist, richtet sich nach § 15 UStG.");
    expect(d.ustHinweis).not.toContain("Die gebuchte Vorsteuer");
    expect(d.ustHinweis).not.toContain("Kein zusätzlicher Abzug");
    expect(d.ustHinweis).not.toContain("weiteren Positionen");
    expect(d.ustHinweis).not.toContain("entspricht den im Journal erfassten Vorsteuerbeträgen");
    expect(d.ustHinweis).not.toContain("Die Abzugsberechtigung richtet sich");
    expect(d.ustHinweis).not.toContain("entscheidet die Buchung");
    expect(d.ustHinweis).not.toContain("Als Vorsteuer gebucht und abziehbar");
    expect(d.ustHinweis).not.toContain("ganze Vorsteuer des Belegs");
    expect(d.belegverzeichnis.zeilen.map((b) => [b.id, b.referenz])).toEqual([
      ["A", "miete.pdf"],
      ["B", "abschlag.pdf"],
      ["C", "miete2.pdf"],
      ["D", "miete3.pdf"],
    ]);
    expect(d.halbjahre.map((h) => h.titel)).toEqual(["Januar bis Juni", "Juli bis Dezember"]);
    const februar = d.halbjahre[0]!.monate[0]!;
    expect(februar.name).toBe("Februar");
    expect(februar.zeilen[0]).toEqual({
      datum: "10.02.2026",
      id: "A",
      buchung: "Miete Arbeitszimmer",
      netto: "333,40",
      steuer: "63,35",
      brutto: "396,75",
      privat: "666,60",
      gesamt: "1.063,35",
    });
    expect(februar.summe).toEqual({ netto: "333,40", steuer: "63,35", brutto: "396,75", privat: "666,60", gesamt: "1.063,35" });
    expect(d.halbjahre[1]!.summe).toMatchObject({ netto: "200,00", brutto: "238,00", privat: "280,00", gesamt: "518,00" });
    expect(d.erstellt).toBe("Erstellt am 31.12.2026");
  });

  it("erzeugt drei Seiten PDF/A mit Text, Verzeichnis, Halbjahren und Summen", async () => {
    const pdf = buildArbeitszimmerAufstellungPdf(aufstellung(), firma, "2026-12-31");
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(1_000);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getTitle()).toBe("Jahresaufstellung Arbeitszimmer 2026 Testfirma");
    expect(doc.getPageCount()).toBe(3);

    const text = pdfText(pdf);
    const flach = text.replace(/\s+/g, " ");
    expect(text).toContain("Häusliches Arbeitszimmer");
    expect(flach).toContain("Steuerpflichtiger: Testfirma");
    expect(flach).toContain("Anschrift des Betriebs: Beispielweg 12, 12345 Musterstadt");
    expect(flach).toContain("Februar bis Dezember 2026 · 4 Quelldokumente · 4 Buchungsvorgänge · 4 Buchungspositionen");
    // #3621: Die Anschrift steht genau einmal auf dem Blatt (in der Zeile „Anschrift des Betriebs“), nicht zusätzlich in der Kopfzeile
    expect(flach.match(/Beispielweg 12/g)).toHaveLength(1);
    expect(flach).toContain("Der Nachweis der räumlichen und persönlichen Voraussetzungen für den Betriebsausgabenabzug erfolgt gesondert.");
    expect(flach).toContain("BETRIEBLICHER ANTEIL NETTO");
    expect(flach).toContain("Konto 4288 / Anlage EÜR E6003101");
    // #3624: Die E6003101-Zeile steht unter der Jahresübersicht, die Kontrollsumme samt Klammer ist weg
    expect(flach).toContain("In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen: 653,40 €");
    expect(flach).not.toContain("Die gebuchte Vorsteuer");
    expect(flach).not.toContain("Kein zusätzlicher Abzug");
    expect(flach).not.toContain("weiteren Positionen");
    expect(flach).toContain("Die Spalte „USt betr.“ zeigt die Umsatzsteuer auf den betrieblichen Anteil.");
    expect(flach).toContain("Ob sie abziehbar ist, richtet sich nach § 15 UStG.");
    expect(flach).toContain("Jahresübersicht nach Kostenart");
    expect(flach).toContain("Belegverzeichnis");
    expect(flach).toContain("Umfang der Aufstellung");
    // #3582: echtes Teilzitat in Anführungszeichen, nicht der lange Paraphrase-Satz
    expect(flach).toContain(
      "Aufwendungen für das häusliche Arbeitszimmer sind nach § 4 Abs. 7 EStG „einzeln und getrennt von den sonstigen Betriebsausgaben aufzuzeichnen“.",
    );
    expect(flach).not.toContain("werden gemäß § 4 Abs. 7 EStG einzeln und getrennt");
    expect(flach).not.toContain("Der Steuerpflichtige hat die Aufwendungen");
    // #3583: neuer Schlusssatz, kein Mittelpunkt-Absatz
    expect(flach).toContain("Erstellt mit Haben auf Grundlage der erfassten Journalbuchungen.");
    expect(flach).not.toContain("dieses Blatt rechnet nichts nach");
    expect(flach).not.toContain("Mittelpunkt");
    expect(text).toContain("Seite 1 von 3");
    expect(text).toContain("Seite 3 von 3");
    expect(flach).toContain("Januar bis Juni");
    expect(flach).toContain("Juli bis Dezember");
    expect(flach).toContain("Summe Februar");
    expect(flach).toContain("Summe Halbjahr");
    // Die Belegkennung steht in der Spalte ID und im Verzeichnis
    expect(flach).toContain("16,00 m² / Wohnung 48,00 m²");
    expect(text).toContain("333,40");
    expect(text).toContain("63,35");
    expect(text).toContain("E6003101");
    // Fußzeile mit Titel / Ort / Jahr
    expect(flach).toContain("Häusliches Arbeitszimmer / Musterstadt / 2026");
  });

  it("nennt Steuerpflichtigen und Anschrift des Betriebs aus den Firmendaten und lässt leere Teile weg (#3621)", () => {
    const a = aufstellung();
    const d = arbeitszimmerAufstellungPdfData(a, firma, "2026-12-31");
    expect(d.steuerpflichtiger).toBe("Steuerpflichtiger: Testfirma");
    expect(d.anschriftDesBetriebs).toBe("Anschrift des Betriebs: Beispielweg 12, 12345 Musterstadt");
    expect(d.objektzeile.startsWith("Beispielweg")).toBe(false);
    // Ohne Straße und PLZ bleibt der Ort
    const nurOrt = arbeitszimmerAufstellungPdfData(a, { name: "Testfirma", strasse: "", plz: "", ort: "Musterstadt" }, "2026-12-31");
    expect(nurOrt.anschriftDesBetriebs).toBe("Anschrift des Betriebs: Musterstadt");
    expect(nurOrt.steuerpflichtiger).toBe("Steuerpflichtiger: Testfirma");
    // Ohne Anschrift entfällt die Anschrift-des-Betriebs-Zeile ganz, die Kopfzeile der Zahlen bleibt
    const ohne = arbeitszimmerAufstellungPdfData(a, { name: "Testfirma", strasse: "", plz: "", ort: "" }, "2026-12-31");
    expect(ohne.anschriftDesBetriebs).toBe("");
    expect(ohne.objektzeile).toBe("Februar bis Dezember 2026 · 4 Quelldokumente · 4 Buchungsvorgänge · 4 Buchungspositionen");
    const text = pdfText(buildArbeitszimmerAufstellungPdf(a, { name: "Testfirma", strasse: "", plz: "", ort: "" }, "2026-12-31")).replace(/\s+/g, " ");
    expect(text).not.toContain("Beispielweg");
    expect(text).not.toContain("Anschrift des Betriebs:");
    expect(text).toContain("Steuerpflichtiger: Testfirma");
    // Leere Firmendaten: beide Zeilen entfallen samt Beschriftung
    const leer = arbeitszimmerAufstellungPdfData(a, { name: "", strasse: "", plz: "", ort: "" }, "2026-12-31");
    expect(leer.steuerpflichtiger).toBe("");
    expect(leer.anschriftDesBetriebs).toBe("");
    const textLeer = pdfText(buildArbeitszimmerAufstellungPdf(a, { name: "", strasse: "", plz: "", ort: "" }, "2026-12-31")).replace(/\s+/g, " ");
    expect(textLeer).not.toContain("Steuerpflichtiger");
    expect(textLeer).not.toContain("Anschrift des Betriebs:");
  });

  it("druckt bei mehreren Flächen je Fläche eine Zeile und zählt Buchungen ohne Fläche", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [zeile(), zeile({ beleg: "b2", datum: "2026-03-10", flaeche: flaecheHinten }), zeile({ beleg: "b3", datum: "2026-04-10", flaeche: null })],
      ohneZahlung: [],
      belege,
      pauschale: null,
      vorsteuerAbziehbar: 0,
    });
    const d = arbeitszimmerAufstellungPdfData(a, firma, "2026-12-31");
    expect(d.betrieblicherAnteil?.flaechen).toEqual([
      "Arbeitszimmer 16,00 m² / Wohnung 48,00 m² · Flächenanteil 33,34 % · Februar",
      "Arbeitszimmer 20,00 m² / Wohnung 48,00 m² · Flächenanteil 41,67 % · März",
      "1 Buchung ohne Fläche",
    ]);
    expect(d.kontoZeile).toBe("Konto 4288 / Anlage EÜR E6003101");
    // Die drei Zeilen tragen je 333,40 € betrieblich (zusammen 1.000,20 €) und in „USt betr.“ 63,35 € / 19,00 €; die E6003101-Zeile nennt die Summe von betrieblich
    expect(d.e6003101Zeile).toBe("In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen: 1.000,20 €");
  });

  it("N1: behauptet ohne Umsatzsteuer auf den Zeilen keinen Verzicht und nennt die eine Zeile im Kopf", () => {
    // 0 % Satz: Die Zeile trägt weder Umsatzsteuer noch Vorsteuer; „ohne Vorsteuerabzug gebucht“ wäre hier nicht belegt
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [zeile({ netto: 10_000, steuer: 0, brutto: 10_000, betrieblich: 10_000, privat: 0 })],
      ohneZahlung: [],
      belege: [quelle()],
      pauschale: null,
      vorsteuerAbziehbar: 0,
    });
    const d = arbeitszimmerAufstellungPdfData(a, firma, "2026-12-31");
    expect(d.objektzeile).toBe("Februar 2026 · 1 Quelldokument · 1 Buchungsvorgang · 1 Buchungsposition");
    expect(d.ustHinweis).toBe("Die Spalte „USt betr.“ zeigt die Umsatzsteuer auf den betrieblichen Anteil. Ob sie abziehbar ist, richtet sich nach § 15 UStG.");
    expect(d.e6003101Zeile).toBe("In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen: 100,00 €");
    expect(d.ustHinweis).not.toContain("ohne Vorsteuerabzug");
  });

  it("nimmt für die E6003101-Zeile die Summe von betrieblich, nicht die Nettosumme — Kleinunternehmer brutto (#3624)", () => {
    // Ohne Vorsteuerabzug bucht das Journal brutto unter keineVSt: netto 100,00 + 19,00 USt → betrieblich 119,00,
    // netto 100,00 + 7,00 USt → betrieblich 107,00. Die Summe netto wäre 200,00, in E6003101 stehen 226,00.
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [
        zeile({ betrieblich: 11_900, netto: 10_000, steuer: 1_900, brutto: 11_900, privat: 0 }),
        zeile({ beleg: "b2", datum: "2026-03-10", betrieblich: 10_700, netto: 10_000, steuer: 700, brutto: 10_700, privat: 0 }),
      ],
      ohneZahlung: [],
      belege,
      pauschale: null,
      vorsteuerAbziehbar: 0,
    });
    const d = arbeitszimmerAufstellungPdfData(a, firma, "2026-12-31");
    expect(d.jahresuebersicht?.summe.netto).toBe("200,00");
    expect(d.e6003101Zeile).toBe("In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen: 226,00 €");
    const flach = pdfText(buildArbeitszimmerAufstellungPdf(a, firma, "2026-12-31")).replace(/\s+/g, " ");
    expect(flach).toContain("In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen: 226,00 €");
  });

  it("zeigt bei gemischten Konten beide im Kopf", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [zeile({ konto: "4288" }), zeile({ beleg: "b2", datum: "2026-03-10", konto: "6348" })],
      ohneZahlung: [],
      belege,
      pauschale: null,
      vorsteuerAbziehbar: 0,
    });
    expect(arbeitszimmerAufstellungPdfData(a, firma, "2026-12-31").kontoZeile).toBe("Konten 4288, 6348 / Anlage EÜR E6003101");
  });

  it("N5: zeigt ein Jahr nur mit Pauschale ohne Halbjahre und ohne betrieblichen Anteil", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [],
      ohneZahlung: [],
      belege: [],
      pauschale: { betrag: 105_000, monate: [1, 2, 3, 4, 5, 6, 10, 11, 12] },
      vorsteuerAbziehbar: 0,
    });
    const d = arbeitszimmerAufstellungPdfData(a, firma, "2026-12-31");
    expect(d.pauschale?.betrag).toBe("1.050,00");
    expect(d.pauschale?.monate).toBe("1, 2, 3, 4, 5, 6, 10, 11, 12");
    expect(d.pauschale?.satz).toContain("Die Jahrespauschale beträgt 1.260 € im Jahr und ermäßigt sich um 105 €");
    expect(d.betrieblicherAnteil).toBeNull();
    expect(d.jahresuebersicht).toBeNull();
    expect(d.halbjahre).toEqual([]);
    expect(d.kontoZeile).toBe("Anlage EÜR E6003101");
    expect(d.abzugsmethode).toContain("Jahrespauschale nach § 4 Abs. 5 Satz 1 Nr. 6b EStG");
    // N1 (#3538): Ohne Zeilen gibt es die Spalte „USt betr.“ nicht, also auch keinen Hinweis darauf
    expect(d.ustHinweis).toBe("");
    expect(d.e6003101Zeile).toBe("");

    const text = pdfText(buildArbeitszimmerAufstellungPdf(a, firma, "2026-12-31"));
    expect(text).toContain("Jahrespauschale 2026, gebuchte Monate: 1, 2, 3, 4, 5, 6, 10, 11, 12");
    expect(text).toContain("1.050,00");
    expect(text).toContain("1.260 €");
    expect(text).not.toContain("945,00");
    expect(text).not.toContain("Januar bis Juni");
    expect(text).not.toContain("BETRIEBLICHER ANTEIL NETTO");
    expect(text).not.toContain("Jahresübersicht nach Kostenart");
    expect(text).not.toContain("Buchungspositionen");
    // N1 (#3538): Ein Jahr nur mit Pauschale hat keine Spalte „USt betr.“, keinen Vorsteuer-Hinweis und keine E6003101-Zeile zu tatsächlichen Aufwendungen
    expect(text).not.toContain("USt betr.");
    expect(text).not.toContain("Die gebuchte Vorsteuer");
    expect(text).not.toContain("berücksichtigte tatsächliche Aufwendungen");
  });

  it("druckt ein leeres Halbjahr mit Hinweis und Summe 0,00", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [zeile({ datum: "2026-02-10" })],
      ohneZahlung: [],
      belege: [quelle()],
      pauschale: null,
      vorsteuerAbziehbar: 0,
    });
    const text = pdfText(buildArbeitszimmerAufstellungPdf(a, firma, "2026-12-31"));
    expect(text.replace(/\s+/g, " ")).toContain("Keine Buchungen in diesem Halbjahr.");
    expect(text.replace(/\s+/g, " ")).toContain("Summe Halbjahr 0,00 0,00 0,00 0,00 0,00");
  });

  it("setzt Texte ohne Typst-Quellcode auszuführen", async () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [zeile({ bezeichnung: `#panic("kein Code") ${"Muster ".repeat(30)}`, beleg: "b1" })],
      ohneZahlung: [],
      belege: [quelle({ rechnungsnummer: `"] #panic("x")`, dateiname: "lang.pdf" })],
      pauschale: null,
      vorsteuerAbziehbar: 0,
    });
    const pdf = buildArbeitszimmerAufstellungPdf(a, { ...firma, name: 'Firma "mit" #Zeichen' }, "2026-12-31");
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    expect(pdfText(pdf)).toContain("kein Code");
  });

  it("bevorzugt den Dateinamen und fällt auf Rechnungsnummer und Belegdatum zurück (#3600)", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [
        zeile({ beleg: "b1" }),
        zeile({ beleg: "b2", datum: "2026-03-10" }),
        zeile({ beleg: "b3", datum: "2026-04-10" }),
        zeile({ beleg: "b4", datum: "2026-05-10" }),
      ],
      ohneZahlung: [],
      belege: [
        quelle({ id: "b1", rechnungsnummer: "  MB-1 ", dateiname: "", belegdatum: "2026-02-10" }),
        quelle({ id: "b2", rechnungsnummer: "", dateiname: "Mietvertrag_Musterstrasse_12_2024.pdf", belegdatum: "2026-03-10" }),
        quelle({ id: "b3", rechnungsnummer: "", dateiname: "", belegdatum: "2026-04-10" }),
        quelle({ id: "b4", rechnungsnummer: "", dateiname: "", belegdatum: null }),
      ],
      pauschale: null,
      vorsteuerAbziehbar: 0,
    });
    const d = arbeitszimmerAufstellungPdfData(a, firma, "2026-12-31");
    expect(d.belegverzeichnis.zeilen.map((b) => b.referenz)).toEqual([
      "MB-1",
      "Mietvertrag_Musterstrasse_12_2024.pdf",
      "Beleg vom 10.04.2026",
      "Beleg vom 10.05.2026",
    ]);
    // Der lange Dateiname bricht in der Referenzspalte um, statt quer durch die Tabelle zu laufen; sein Anfang steht im Text
    const text = pdfText(buildArbeitszimmerAufstellungPdf(a, firma, "2026-12-31"));
    expect(text).toContain("Mietvertrag_Musterstrasse_12_2024.");
    expect(text).toContain("pdf");
  });

  it("zeigt die Hinweise auf Geschäftsraummiete und den Block „Ohne Zahlung“ nur, wenn es die Daten gibt (#3591)", () => {
    const ohne = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [zeile()],
      ohneZahlung: [],
      belege: [quelle()],
      pauschale: null,
      vorsteuerAbziehbar: 0,
    });
    const datenOhne = arbeitszimmerAufstellungPdfData(ohne, firma, "2026-12-31");
    expect(datenOhne.hinweise.join(" ")).not.toContain("E6003201");
    expect(datenOhne.umfang.text).not.toContain("Belege ohne Zahlung");
    expect(datenOhne.umfang.text).toContain("Maßgeblich ist das Zahlungsdatum nach § 11 Abs. 2 EStG, nicht das Buchungsdatum.");
    expect(datenOhne.umfang.text).toContain("Aufwendungen für das häusliche Arbeitszimmer sind nach § 4 Abs. 7 EStG");
    // #3623: Schlusssatz des Umfangs
    expect(datenOhne.umfang.text).toContain("Der Nachweis der räumlichen und persönlichen Voraussetzungen für den Betriebsausgabenabzug erfolgt gesondert.");
    const blattOhne = pdfText(buildArbeitszimmerAufstellungPdf(ohne, firma, "2026-12-31")).replace(/\s+/g, " ");
    expect(blattOhne).not.toContain("E6003201");
    expect(blattOhne).not.toContain("Ein Anteil, der als Miete für Geschäftsräume gebucht ist");
    expect(blattOhne).not.toContain("Belege ohne Zahlung stehen ohne Datum");

    const mit = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [zeile()],
      ohneZahlung: [
        zeile({ beleg: "b2", datum: null, bezeichnung: "Offener Abschlag", betrieblich: 9_500, netto: 8_000, steuer: 1_520, brutto: 9_520, privat: 0 }),
      ],
      belege: [quelle(), quelle({ id: "b2", rechnungsnummer: "OFFEN-1", belegdatum: "2026-06-10" })],
      pauschale: null,
      vorsteuerAbziehbar: 0,
      geschaeftsraummiete: true,
    });
    const datenMit = arbeitszimmerAufstellungPdfData(mit, firma, "2026-12-31");
    expect(datenMit.hinweise.join(" ")).toContain("Ein Anteil, der als Miete für Geschäftsräume gebucht ist, steht in der Zeile E6003201");
    expect(datenMit.umfang.text).toContain("Belege ohne Zahlung stehen ohne Datum im Block „Ohne Zahlung“ und zählen in keine Summe.");
    const blattMit = pdfText(buildArbeitszimmerAufstellungPdf(mit, firma, "2026-12-31")).replace(/\s+/g, " ");
    expect(blattMit).toContain("Ein Anteil, der als Miete für Geschäftsräume gebucht ist");
    expect(blattMit).toContain("Belege ohne Zahlung stehen ohne Datum im Block „Ohne Zahlung“");
  });

  it("führt Belege ohne Zahlung am Ende mit Strich in der Datumsspalte und nennt sie im Hinweis", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [zeile({ datum: "2026-02-10" })],
      ohneZahlung: [
        zeile({ beleg: "b2", datum: null, bezeichnung: "Offener Abschlag", betrieblich: 9_500, netto: 8_000, steuer: 1_520, brutto: 9_520, privat: 0 }),
      ],
      belege: [quelle({ id: "b1" }), quelle({ id: "b2", rechnungsnummer: "OFFEN-1", dateiname: "", belegdatum: "2026-06-10" })],
      pauschale: null,
      vorsteuerAbziehbar: 0,
    });
    const d = arbeitszimmerAufstellungPdfData(a, firma, "2026-12-31");
    expect(d.ohneZahlung.zeilen).toHaveLength(1);
    expect(d.ohneZahlung.zeilen[0]).toMatchObject({ datum: "–", id: "B", buchung: "Offener Abschlag", gesamt: "95,20" });
    expect(d.hinweise.some((h) => h.includes("Ohne Zahlung gebucht: B (OFFEN-1) über 95,00"))).toBe(true);
    const text = pdfText(buildArbeitszimmerAufstellungPdf(a, firma, "2026-12-31"));
    expect(text.replace(/\s+/g, " ")).toContain("Ohne Zahlung");
    expect(text.replace(/\s+/g, " ")).toContain("Offener Abschlag");
  });

  it("streicht den Kasten „zeigt beide getrennt“, nennt die Abzugsmethode und trennt nur im Fehlerfall (#3573)", () => {
    const nurKosten = aufstellung();
    const text = pdfText(buildArbeitszimmerAufstellungPdf(nurKosten, firma, "2026-12-31")).replace(/\s+/g, " ");
    expect(text).not.toContain("zeigt beide getrennt");
    expect(text).not.toContain("stehen anstelle voneinander");
    expect(text).toContain(
      "Gewählte Abzugsmethode für 2026: Tatsächliche Aufwendungen gemäß § 4 Abs. 5 Satz 1 Nr. 6b EStG. Die Jahrespauschale wird nicht in Anspruch genommen.",
    );
    expect(arbeitszimmerAufstellungPdfData(nurKosten, firma, "2026-12-31").leitung).toBe("");

    // Gesperrter Fehlerfall: Pauschale und tatsächliche Kosten zugleich gebucht → der Trenn-Satz steht über den Blöcken
    const beide = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [zeile()],
      ohneZahlung: [],
      belege: [quelle()],
      pauschale: { betrag: 63_000, monate: [1, 2, 3, 4, 5, 6, 9, 10, 11, 12] },
      vorsteuerAbziehbar: 0,
    });
    const datenBeide = arbeitszimmerAufstellungPdfData(beide, firma, "2026-12-31");
    expect(datenBeide.leitung).toContain("nur eines von beidem");
    expect(datenBeide.leitung).not.toContain("zeigt beide getrennt");
    // Der Trenn-Satz steht oben und nicht noch einmal in der Hinweisliste
    expect(datenBeide.hinweise).not.toContain(datenBeide.leitung);
    const textBeide = pdfText(buildArbeitszimmerAufstellungPdf(beide, firma, "2026-12-31")).replace(/\s+/g, " ");
    expect(textBeide).toContain("gebucht sind hier beide Wege zugleich");
    expect(textBeide).not.toContain("zeigt beide getrennt");

    // Vor 2023 trägt der bestehende Hinweis den Grund, nicht „wird nicht in Anspruch genommen“
    const vor2023 = arbeitszimmerAufstellung({
      jahr: 2022,
      kosten: [zeile({ datum: "2022-02-10" })],
      ohneZahlung: [],
      belege: [quelle({ belegdatum: "2022-02-10" })],
      pauschale: null,
      vorsteuerAbziehbar: 0,
    });
    const textAlt = pdfText(buildArbeitszimmerAufstellungPdf(vor2023, firma, "2022-12-31")).replace(/\s+/g, " ");
    expect(textAlt).toContain("Die Jahrespauschale gibt es erst ab 2023");
    expect(textAlt).not.toContain("wird nicht in Anspruch genommen");
    expect(textAlt).not.toContain("zeigt beide getrennt");
  });

  it("hält Datum und Kennung in den Tabellen auseinander, auch bei zweibuchstabigen Kennungen (#3575)", () => {
    // Je Monat drei Belege an verschiedenen Tagen: 28 Kennungen von A bis AB; im layout-Text darf keine Datumsangabe an die ID stoßen
    const kosten: AufstellungZeile[] = [];
    const quellen: AufstellungBelegQuelle[] = [];
    for (let i = 0; i < 28; i++) {
      const monat = String(Math.floor(i / 3) + 1).padStart(2, "0");
      const tag = String((i % 3) * 9 + 10);
      const id = `beleg-${i}`;
      kosten.push(zeile({ beleg: id, datum: `2026-${monat}-${tag}` }));
      quellen.push(quelle({ id, rechnungsnummer: `R-${i}` }));
    }
    const a = arbeitszimmerAufstellung({ jahr: 2026, kosten, ohneZahlung: [], belege: quellen, pauschale: null, vorsteuerAbziehbar: 0 });
    const text = pdfText(buildArbeitszimmerAufstellungPdf(a, firma, "2026-12-31"));
    // Datum (TT.MM.JJJJ) und Kennung stehen in eigenen Spalten; im layout-Text trennt sie mindestens ein Leerzeichen
    expect(text).not.toMatch(/\d{2}\.\d{2}\.\d{4}[A-Z]/);
    const tabellenzeilen = text.split("\n").filter((zeileImText) => /^\s*\d{2}\.\d{2}\.\d{4}\s+[A-Z]{1,2}\s/.test(zeileImText));
    expect(tabellenzeilen).toHaveLength(28);
    expect(text).toMatch(/\d{2}\.\d{2}\.\d{4}\s+AB\s/);
  });

  it("vergibt eine Kennung je Quelldokument, dedupliziert das Verzeichnis und nennt die Kopfzahlen (#3576, #3579)", async () => {
    // Zwölf Monatsausprägungen eines Dauerbelegs (eine Quelldatei) und zwei gewöhnliche Belege (zwei eigene Dateien)
    const monate = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}-10`);
    const kosten: AufstellungZeile[] = [
      ...monate.map((datum, i) => zeile({ beleg: `miete-${i + 1}`, datum, bezeichnung: "Miete Arbeitszimmer" })),
      zeile({ beleg: "strom-1", datum: "2026-03-20", bezeichnung: "Wasser/Abwasser", betrieblich: 5_000, netto: 5_000, steuer: 950, brutto: 5_950, privat: 0 }),
      zeile({
        beleg: "strom-1",
        datum: "2026-03-20",
        bezeichnung: "Abschlag Strom",
        betrieblich: 10_000,
        netto: 10_000,
        steuer: 1_900,
        brutto: 11_900,
        privat: 0,
      }),
      zeile({
        beleg: "strom-2",
        datum: "2026-05-20",
        bezeichnung: "Abschlag Strom",
        betrieblich: 10_000,
        netto: 10_000,
        steuer: 1_900,
        brutto: 11_900,
        privat: 0,
      }),
    ];
    const quellen = [
      ...monate.map((belegdatum, i) =>
        quelle({
          id: `miete-${i + 1}`,
          quelldokument: "sha256:dauer-1",
          rechnungsnummer: "",
          dateiname: "mietvertrag.pdf",
          vorlagenname: "Miete Arbeitszimmer",
          belegdatum,
        }),
      ),
      quelle({ id: "strom-1", rechnungsnummer: "SW-1", dateiname: null, belegdatum: "2026-03-20", beschreibung: "Abschlag Strom" }),
      quelle({ id: "strom-2", rechnungsnummer: "SW-2", dateiname: null, belegdatum: "2026-05-20", beschreibung: "Abschlag Strom" }),
    ];
    const a = arbeitszimmerAufstellung({ jahr: 2026, kosten, ohneZahlung: [], belege: quellen, pauschale: null, vorsteuerAbziehbar: 0 });
    // Das Verzeichnis nennt drei Einträge, keinen zweiten für die zwölf Monatsausprägungen derselben Quelldatei
    expect(a.belege.map((b) => [b.id, b.referenz])).toEqual([
      ["A", "mietvertrag.pdf"],
      ["B", "SW-1"],
      ["C", "SW-2"],
    ]);
    const imJahr = a.halbjahre.flatMap((h) => h.monate.flatMap((m) => m.zeilen));
    expect(imJahr.filter((z) => z.bezeichnung === "Miete Arbeitszimmer").map((z) => z.belegId)).toEqual(Array.from({ length: 12 }, () => "A"));
    const d = arbeitszimmerAufstellungPdfData(a, firma, "2026-12-31");
    expect(d.belegverzeichnis.zeilen.map((b) => b.id)).toEqual(["A", "B", "C"]);
    expect(d.objektzeile).toContain("Januar bis Dezember 2026 · 3 Quelldokumente · 14 Buchungsvorgänge · 15 Buchungspositionen");
    // Die Deduplizierung hält Seite 1 zusammen: drei Seiten im Zielbild, nicht fünf
    const doc = await PDFDocument.load(buildArbeitszimmerAufstellungPdf(a, firma, "2026-12-31"));
    expect(doc.getPageCount()).toBe(3);
  });

  it("hält Seite 1 auch bei acht Quelldokumenten und neun Kostenarten zusammen (#3538)", async () => {
    // Wie eine volle Abnahme: acht Quelldokumente A–H mit langen Referenzen (das Verzeichnis braucht 18 Zeilen), neun
    // Kostenarten in der Jahresübersicht und die beiden festen Hinweise. Ohne die verdichteten Abstände läuft der letzte
    // Hinweis auf Seite 2 und das Blatt hat vier Seiten statt drei. Alle Namen, Nummern und Beträge sind erfunden.
    const arten = [
      "Miete Arbeitszimmer",
      "Vorauszahlungen Betriebskosten und Heizung",
      "Abschlag Wasser",
      "Abschlag Strom",
      "Grundsteuer",
      "Gebäudeversicherung",
      "Haftpflichtversicherung",
      "Winterdienst",
      "Schornsteinfeger",
    ];
    const kosten: AufstellungZeile[] = [];
    for (let i = 0; i < 63; i++) {
      kosten.push(
        zeile({
          beleg: `b${(i % 8) + 1}`,
          bezeichnung: arten[i % arten.length]!,
          datum: `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 3) * 8 + 10).padStart(2, "0")}`,
          netto: 10_000 + i * 100,
          steuer: 1_900,
          brutto: 11_900,
          betrieblich: 10_000,
          privat: 30_000,
        }),
      );
    }
    const lang = [
      ["2022-07-06_Hausverwaltung_Muster_Mietvertrag_Wohnung.pdf", "Hausverwaltung Muster GmbH", "Miete Arbeitszimmer"],
      ["2026-08-31_Hausverwaltung_Muster_Jahresabrechnung.pdf", "Hausverwaltung Muster GmbH", "Vorauszahlungen Betriebskosten"],
      ["2026-10-01_Stadtwerke_Muster_Abschlag_Wasser.pdf", "Stadtwerke Muster", "Abschlag Wasser"],
      ["2026-01-24_Versorger_Muster_Abschlag_Strom.pdf", "Versorger Muster Energie", "Abschlag Strom"],
      ["2026-03-01_Gemeinde_Muster_Grundsteuerbescheid.pdf", "Gemeinde Muster", "Grundsteuer"],
      ["2026-04-01_Versicherung_Muster_Gebaeudeversicherung.pdf", "Versicherung Muster AG", "Gebäudeversicherung"],
      ["2026-05-01_Versicherung_Muster_Haftpflichtversicherung.pdf", "Versicherung Muster AG", "Haftpflichtversicherung"],
      ["2026-11-01_Winterdienst_Muster_Rechnung_2026.pdf", "Winterdienst Muster", "Winterdienst"],
    ] as const;
    const quellen = lang.map(([dateiname, lieferant, beschreibung], i) =>
      quelle({ id: `b${i + 1}`, rechnungsnummer: "", dateiname, lieferant, beschreibung, belegdatum: `2026-0${i + 1}-01` }),
    );
    kosten.push(zeile({ beleg: "b8", bezeichnung: "Schornsteinfeger", datum: "2026-06-15" }));
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten,
      ohneZahlung: [],
      belege: quellen,
      pauschale: null,
      vorsteuerAbziehbar: 0,
      geschaeftsraummiete: true,
    });
    expect(a.belege.map((b) => b.id)).toEqual(["A", "B", "C", "D", "E", "F", "G", "H"]);
    expect(a.jahresuebersicht).toHaveLength(9);
    const pdf = buildArbeitszimmerAufstellungPdf(a, firma, "2026-12-31");
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(3);
    // #3580: Der letzte Hinweis steht auf Seite 1, nicht auf einer fast leeren Seite 2
    const seiten = pdfText(pdf)
      .split("\f")
      .filter((s) => s.trim() !== "");
    expect(seiten).toHaveLength(3);
    const seite1 = seiten[0]!.replace(/\s+/g, " ");
    expect(seite1).toContain("Umfang der Aufstellung");
    expect(seite1).toContain("Ein Anteil, der als Miete für Geschäftsräume gebucht ist");
    // Der Mittelpunkt-Absatz ist mit #3583 entfallen; Seite 1 trägt jetzt die Hinweise ohne ihn
    expect(seite1).not.toContain("Mittelpunkt der gesamten betrieblichen Tätigkeit");
    expect(seite1).toContain("Seite 1 von 3");
  });

  it("bricht so um, dass keine Seite fast leer ist und die Monatssummen bei ihren Zeilen stehen (#3580)", async () => {
    // Volle Abnahme: acht Quelldokumente, neun Kostenarten, lange Referenzen — nach #3579/#3583 passt Seite 1 und das Blatt hat 3 Seiten
    const arten = ["Miete Arbeitszimmer", "Vorauszahlungen Betriebskosten und Heizung", "Abschlag Wasser", "Abschlag Strom", "Grundsteuer"];
    const kosten: AufstellungZeile[] = [];
    for (let i = 0; i < 36; i++) {
      kosten.push(
        zeile({
          beleg: `b${(i % 8) + 1}`,
          bezeichnung: arten[i % arten.length]!,
          datum: `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 3) * 8 + 10).padStart(2, "0")}`,
          betrieblich: 10_000,
          netto: 10_000,
          steuer: 1_900,
          brutto: 11_900,
          privat: 0,
        }),
      );
    }
    const quellen = Array.from({ length: 8 }, (_, i) =>
      quelle({ id: `b${i + 1}`, rechnungsnummer: "", dateiname: `2026-0${i + 1}-01_Beleg_Muster_${i + 1}.pdf`, belegdatum: `2026-0${i + 1}-01` }),
    );
    const a = arbeitszimmerAufstellung({ jahr: 2026, kosten, ohneZahlung: [], belege: quellen, pauschale: null, vorsteuerAbziehbar: 0 });
    const pdf = buildArbeitszimmerAufstellungPdf(a, firma, "2026-12-31");
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(3);
    const seiten = pdfText(pdf)
      .split("\f")
      .map((s) => s.replace(/\s+/g, " ").trim())
      .filter((s) => s !== "");
    expect(seiten).toHaveLength(3);
    // Keine Seite trägt fast nichts: jede hat eine volle Tabelle oder Jahresübersicht mit Verzeichnis und Hinweisen
    for (const [i, seite] of seiten.entries()) {
      expect(seite.length, `Seite ${i + 1} ist fast leer`).toBeGreaterThan(600);
    }
    // Die Monatstabellen stehen mit ihren Summen auf ihrer Halbjahresseite; die Seiten sind nicht auseinandergerissen
    expect(seiten[1]).toContain("Januar bis Juni");
    expect(seiten[1]).toContain("Summe Halbjahr");
    expect(seiten[2]).toContain("Juli bis Dezember");
    expect(seiten[2]).toContain("Summe Halbjahr");
    expect(seiten[2]).toContain("Erstellt mit Haben auf Grundlage der erfassten Journalbuchungen.");
    // Jede Monatssumme steht auf derselben Seite wie die Zeilen ihres Monats
    const monatsnummer: Record<string, string> = {
      Januar: "01",
      Februar: "02",
      März: "03",
      April: "04",
      Mai: "05",
      Juni: "06",
      Juli: "07",
      August: "08",
      September: "09",
      Oktober: "10",
      November: "11",
      Dezember: "12",
    };
    for (const seite of [seiten[1]!, seiten[2]!]) {
      for (const [name, nr] of Object.entries(monatsnummer)) {
        if (!seite.includes(`Summe ${name} `)) continue;
        expect(seite, `${name} hat keine Zeile auf ihrer Seite`).toMatch(new RegExp(`\\d{2}\\.${nr}\\.2026\\b`));
      }
    }
  });
});
