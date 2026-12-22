import { describe, expect, it } from "vitest";
import { belegPrivat } from "./beleg-anteile.ts";
import { positionenAusSaetzen } from "./beleg-positionen.ts";
import { allocateSplitTax, documentSplitPosting, privatanteilAbspalten, splitIssues, type AllocatedSplitLine } from "./document-split.ts";
import { documentPosting } from "./document-posting.ts";
import { totalsFromTaxes } from "./invoice.ts";
import { kennzahlenAusJournal } from "./journal-kennzahlen.ts";
import { PRIVATENTNAHME, type ExpenseCategory, type PostingLine } from "./posting.ts";

/*
 * Privatanteil vom Brutto (#1975), nach der Regel der Steuerberatung: Der Privatanteil wird vom Bruttobetrag der Position
 * gerechnet und kaufmännisch gerundet, betrieblich ist der Rest. Die Steuer der Entnahme ist der gerundete Anteil an
 * der Steuer der Position (§ 15 Abs. 4 UStG), abziehbar bleibt die Steuer des Belegs minus diese Steuer.
 *
 * Beispiel aus der neuen Belegansicht, 19 %: Netto 38,57 €, Steuer 7,33 €, Gesamt 45,90 €. Positionen brutto: Telefon
 * 34,99 €, davon 40 % privat; Internet 9,90 €; Telefon 1,01 €. 40 % von 34,99 € sind 13,996 €, gerundet 14,00 € Entnahme
 * (11,76 € netto, 2,24 € Steuer), Telefon betrieblich 20,99 €, abziehbare Vorsteuer 5,09 €.
 */

const KONTEN = {
  SKR03: { telefon: "4920", internet: "4925", entnahme: "1800", vorsteuer: "1576", verbindlichkeiten: "1600" },
  SKR04: { telefon: "6805", internet: "6810", entnahme: "2100", vorsteuer: "1406", verbindlichkeiten: "3300" },
} as const;

const FAELLE = [
  ["SKR03", "soll"],
  ["SKR03", "ist"],
  ["SKR04", "soll"],
  ["SKR04", "ist"],
] as const;

const amounts = [{ taxRate: 1900, net: 3_857, tax: 733 }];
const totals = totalsFromTaxes([{ rate: 1900, base: 3_857, tax: 733 }]);
const sumOf = (werte: number[]) => werte.reduce((s, w) => s + w, 0);
const entnahmeSteuer = (lines: AllocatedSplitLine[]) => sumOf(lines.filter((l) => l.category === PRIVATENTNAHME).map((l) => l.tax));

/** Die drei Positionen vor dem Abspalten, mit ihrem Anteil an der Steuer: brutto 34,99 €, 9,90 € und 1,01 € */
const vorher = allocateSplitTax(
  [
    { category: "telefon", taxRate: 1900, net: 2_940 },
    { category: "internet", taxRate: 1900, net: 832 },
    { category: "telefon", taxRate: 1900, net: 85 },
  ],
  amounts,
);

function abgespalten(): AllocatedSplitLine[] {
  return allocateSplitTax(privatanteilAbspalten(vorher, 1, 40), amounts);
}

const saldo = (zeilen: readonly PostingLine[], konto: string) => sumOf(zeilen.filter((z) => z.account === konto).map((z) => z.debit - z.credit));

describe("Privatanteil vom Brutto (Regel der Steuerberatung, #1975)", () => {
  it("die Positionen vor dem Abspalten haben brutto 34,99 €, 9,90 € und 1,01 €", () => {
    expect(vorher.map((l) => l.net + l.tax)).toEqual([3_499, 990, 101]);
  });

  it("spaltet 40 % von 34,99 € brutto ab: Entnahme 14,00 € (11,76 € netto, 2,24 € Steuer), Vorsteuer der Position 3,35 €", () => {
    // 5,59 € Steuer der Position zu 40 % = 2,236 € → 2,24 €; 34,99 € zu 40 % = 13,996 € → 14,00 €
    const [betrieblich, privat] = privatanteilAbspalten(vorher, 1, 40);
    expect(privat).toEqual({ category: PRIVATENTNAHME, taxRate: 1900, net: 1_176, tax: 224, parentId: 1 });
    expect(betrieblich).toEqual({ category: "telefon", taxRate: 1900, net: 1_764, tax: 335 });
  });

  it("allocateSplitTax lässt der Entnahme ihre Steuer, der Betrieb trägt den Rest: Telefon betrieblich 20,99 €", () => {
    const lines = abgespalten();
    expect(lines.map((l) => [l.category, l.net, l.tax])).toEqual([
      ["telefon", 1_764, 335],
      [PRIVATENTNAHME, 1_176, 224],
      ["internet", 832, 158],
      ["telefon", 85, 16],
    ]);
    expect(entnahmeSteuer(lines)).toBe(224);
    expect(sumOf(lines.map((l) => l.tax))).toBe(733);
    expect(splitIssues(lines, amounts)).toEqual([]);
  });

  for (const [kontenrahmen, versteuerung] of FAELLE) {
    it(`${kontenrahmen}, ${versteuerung}: bucht 14,00 € Entnahme und 5,09 € Vorsteuer (Kz 66)`, () => {
      const k = KONTEN[kontenrahmen];
      const buchung = documentSplitPosting(totals, abgespalten(), kontenrahmen, "einzelunternehmen", "bank");
      expect(saldo(buchung, k.entnahme)).toBe(1_400);
      expect(saldo(buchung, k.vorsteuer)).toBe(509);
      expect(saldo(buchung, k.telefon)).toBe(1_764 + 85);
      expect(saldo(buchung, k.internet)).toBe(832);
      expect(saldo(buchung, k.verbindlichkeiten)).toBe(-4_590);
      expect(kennzahlenAusJournal(kontenrahmen, versteuerung, [buchung]).kz66).toBe(509);
    });
  }

  it("spiegelt eine Gutschrift: −14,00 € Entnahme, −2,24 € Steuer", () => {
    const telefon = vorher[0]!;
    const [, privat] = privatanteilAbspalten([{ ...telefon, net: -telefon.net, tax: -telefon.tax }], 1, 40);
    expect([privat!.net, privat!.tax]).toEqual([-1_176, -224]);
  });

  it("verteilt nach Netto, wenn die Steuer der Entnahme nicht zur Steuer des Satzes passt", () => {
    // Steuer laut Rechnung nachträglich auf 2,00 € korrigiert: Die 2,24 € der Entnahme wären mehr als der ganze Satz
    const lines = abgespalten();
    const korrigiert = allocateSplitTax(lines, [{ taxRate: 1900, net: 3_857, tax: 200 }]);
    expect(entnahmeSteuer(korrigiert)).toBe(61);
    expect(sumOf(korrigiert.map((l) => l.tax))).toBe(200);
  });

  it("verteilt nach Netto, wenn zum Satz nur Entnahmen gehören und ihre Steuer nicht die ganze Steuer des Satzes ist", () => {
    // Steuer laut Rechnung zu 19 % auf 1,90 € korrigiert, die Entnahme trägt noch 1,89 €: Ohne betriebliche Position zu
    // 19 % bliebe ein Cent ohne Zeile, und der Beleg wäre nicht mehr buchbar
    const betraege = [
      { taxRate: 700, net: 1_000, tax: 70 },
      { taxRate: 1900, net: 1_000, tax: 190 },
    ];
    const lines = allocateSplitTax(
      [
        { category: "telefon", taxRate: 700, net: 1_000 },
        { category: PRIVATENTNAHME as ExpenseCategory, taxRate: 1900, net: 1_000, tax: 189 },
      ],
      betraege,
    );
    expect(lines.map((l) => l.tax)).toEqual([70, 190]);
    expect(splitIssues(lines, betraege)).toEqual([]);
  });

  it("weist gemischte Vorzeichen beim Buchen weiter ab, auch mit Steuer an der Entnahme; jede Zeile behält ihre Steuer (#3608)", () => {
    const lines = [
      { category: "telefon" as const, taxRate: 1900, net: 2_000 },
      { category: "internet" as const, taxRate: 1900, net: -1_000 },
      { category: PRIVATENTNAHME as ExpenseCategory, taxRate: 1900, net: 500, tax: 95 },
    ];
    const satz = [{ taxRate: 1900, net: 1_500, tax: 285 }];
    const allocated = allocateSplitTax(lines, satz);
    expect(allocated.map((l) => l.tax)).toEqual([380, -190, 95]);
    expect(splitIssues(allocated, satz)).toEqual(["Aufteilung 19 %: Zeilen mit Plus und Minus gemischt; eine Gutschrift hat nur negative Zeilen"]);
  });

  describe("über den Prozentsatz (Kontierung mit Privatanteil, Firmendaten, Dauerbelege)", () => {
    // 25 % von 10,02 € netto und 1,90 € Steuer: vom Brutto 11,92 € sind es 2,98 €. Netto und Steuer getrennt gerundet
    // ergäben 2,51 € + 0,48 € = 2,99 €
    const saetze = [{ taxRate: 1900, net: 1_002, tax: 190 }];

    it("rechnet den Anteil je Satz vom Brutto: Entnahme 2,98 € (2,50 € netto, 0,48 € Steuer)", () => {
      expect(positionenAusSaetzen("telefon", 25, saetze)).toEqual([
        { category: "telefon", taxRate: 1900, net: 752, tax: 142 },
        { category: PRIVATENTNAHME, taxRate: 1900, net: 250, tax: 48, parentId: 1 },
      ]);
    });

    for (const [kontenrahmen, versteuerung] of FAELLE) {
      it(`${kontenrahmen}, ${versteuerung}: bucht 2,98 € Entnahme und 1,42 € Vorsteuer (Kz 66)`, () => {
        const k = KONTEN[kontenrahmen];
        const zeilen = positionenAusSaetzen("telefon", 25, saetze).map((p) => ({ ...p, category: p.category as ExpenseCategory }));
        const t = totalsFromTaxes([{ rate: 1900, base: 1_002, tax: 190 }]);
        const buchung = documentPosting(t, "telefon", kontenrahmen, "einzelunternehmen", "bank", true, undefined, belegPrivat(0, zeilen).entnahme);
        expect(saldo(buchung, k.entnahme)).toBe(298);
        expect(saldo(buchung, k.vorsteuer)).toBe(142);
        expect(saldo(buchung, k.telefon)).toBe(752);
        expect(kennzahlenAusJournal(kontenrahmen, versteuerung, [buchung]).kz66).toBe(142);
      });
    }
  });
});
