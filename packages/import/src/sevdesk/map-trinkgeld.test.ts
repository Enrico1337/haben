import { describe, expect, it } from "vitest";
import { mapSevVoucher } from "./map.ts";
import belege from "../../test-fixtures/sevdesk/buchhaltung-1.0/beleg-trinkgeld.json" with { type: "json" };
import { sevVoucherPosSchema, sevVoucherSchema } from "./types.ts";

/*
 * #3629: Trinkgeld (`tip`) führt sevDesk am Beleg außerhalb der Positionen und zählt es in `sumGross` mit. Es trägt keine
 * Umsatzsteuer und wird eine Kategorie mit 0 % auf dem Konto der Hauptposition; bisher fiel der Unterschied zwischen Kopf und
 * Positionen in den größten Steuersatz. Die Form belegt `beleg-trinkgeld.json` aus einem Echtkonto: `tip` steht nur in
 * `sumGross`, nicht in `sumNet`, `sumTax` und den Positionen. Die übrigen Beträge erfunden.
 */

const kopf = (extra: Record<string, unknown>) =>
  sevVoucherSchema.parse({ id: "401", voucherDate: "2025-05-14", status: "1000", creditDebit: "C", voucherType: "VOU", ...extra });

const position = (id: number, account: string, taxRate: string, sumNet: string, sumTax: string) => ({
  id,
  accountingType: { id: account, objectName: "AccountingType" },
  taxRate,
  sumNet,
  sumTax,
  sumGross: String(Number(sumNet) + Number(sumTax)),
});

describe("mapSevVoucher: Trinkgeld", () => {
  const echt = (beleg: { voucher: unknown; positions: unknown[] }) =>
    mapSevVoucher(
      sevVoucherSchema.parse(beleg.voucher),
      beleg.positions.map((p) => sevVoucherPosSchema.parse(p)),
    ).voucher;

  it("bucht das Trinkgeld eines echten Belegs mit einer Position als 0-%-Teil der Bewirtung", () => {
    const voucher = echt(belege.eineposition);
    expect(voucher).toMatchObject({ net: 8_480, tax: 1_520, gross: 10_000 });
    expect(voucher.categories).toEqual([
      { categoryId: "44", net: 8_000, tax: 1_520, rate: 1900 },
      { categoryId: "44", net: 480, tax: 0, rate: 0 },
    ]);
    expect(voucher.taxes).toEqual([
      { rate: 1900, net: 8_000, tax: 1_520 },
      { rate: 0, net: 480, tax: 0 },
    ]);
  });

  it("lässt bei einem echten Beleg mit 19 % und 7 % beide Steuersätze unverändert", () => {
    const voucher = echt(belege.zweipositionen);
    expect(voucher).toMatchObject({ net: 3_270, tax: 330, gross: 3_600 });
    expect(voucher.taxes).toEqual([
      { rate: 1900, net: 1_000, tax: 190 },
      { rate: 700, net: 2_000, tax: 140 },
      { rate: 0, net: 270, tax: 0 },
    ]);
    expect(voucher.categories.at(-1)).toEqual({ categoryId: "44", net: 270, tax: 0, rate: 0 });
  });

  it("bucht das Trinkgeld einer Bewirtung mit 0 % auf das Konto der Bewirtung, nicht in den Satz von 19 %", () => {
    const { voucher } = mapSevVoucher(kopf({ sumNet: "100.00", sumTax: "19.00", sumGross: "124.00", tip: "5" }), [position(1, "bewirtung", "19", "100", "19")]);
    expect(voucher).toMatchObject({ net: 10_500, tax: 1_900, gross: 12_400 });
    expect(voucher.categories).toEqual([
      { categoryId: "bewirtung", net: 10_000, tax: 1_900, rate: 1900 },
      { categoryId: "bewirtung", net: 500, tax: 0, rate: 0 },
    ]);
    expect(voucher.taxes).toEqual([
      { rate: 1900, net: 10_000, tax: 1_900 },
      { rate: 0, net: 500, tax: 0 },
    ]);
  });

  it("nimmt das Konto der Position mit dem größten Nettobetrag", () => {
    const { voucher } = mapSevVoucher(kopf({ sumNet: "60.00", sumTax: "5.40", sumGross: "67.90", tip: "2.50" }), [
      position(1, "speisen", "7", "50", "3.50"),
      position(2, "getraenke", "19", "10", "1.90"),
    ]);
    expect(voucher.categories.at(-1)).toEqual({ categoryId: "speisen", net: 250, tax: 0, rate: 0 });
    expect(voucher.taxes).toEqual([
      { rate: 700, net: 5_000, tax: 350 },
      { rate: 1900, net: 1_000, tax: 190 },
      { rate: 0, net: 250, tax: 0 },
    ]);
  });

  it("gibt einer Gutschrift das Trinkgeld mit ihrem Vorzeichen", () => {
    const { voucher } = mapSevVoucher(kopf({ sumNet: "-100.00", sumTax: "-19.00", sumGross: "-124.00", tip: "5" }), [
      position(1, "bewirtung", "19", "-100", "-19"),
    ]);
    expect(voucher.categories.at(-1)).toEqual({ categoryId: "bewirtung", net: -500, tax: 0, rate: 0 });
    expect(voucher.taxes.find((t) => t.rate === 0)).toEqual({ rate: 0, net: -500, tax: 0 });
  });

  it.each([
    ["0", "0"],
    ["leer", null],
    ["maskiert wie in den Testdaten", "<anon>"],
  ])("ohne Trinkgeld (%s) keine weitere Kategorie", (_fall, tip) => {
    const { voucher } = mapSevVoucher(kopf({ sumNet: "100.00", sumTax: "19.00", sumGross: "119.00", tip }), [position(1, "buero", "19", "100", "19")]);
    expect(voucher.categories).toHaveLength(1);
    expect(voucher.taxes).toEqual([{ rate: 1900, net: 10_000, tax: 1_900 }]);
  });

  it("erzeugt bei einem Einnahmebeleg (creditDebit D) keine steuerfreie 0-%-Trinkgeld-Zeile (UStAE 10.1 Abs. 5)", () => {
    const { voucher } = mapSevVoucher(kopf({ creditDebit: "D", sumNet: "100.00", sumTax: "19.00", sumGross: "124.00", tip: "5" }), [
      position(1, "erloes", "19", "100", "19"),
    ]);
    expect(voucher.categories).toHaveLength(1);
    expect(voucher.taxes.find((t) => t.rate === 0)).toBeUndefined();
  });
});
