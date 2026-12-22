import { describe, expect, it } from "vitest";
import { legacyVatByMonth, type LegacyVatVoucher } from "./legacy-vat.ts";

// #3629: Skonto oder eine andere Minderung des Entgelts berichtigt die Steuer im Monat der Minderung (§ 17 Abs. 1 UStG).
// Bei Ist-Versteuerung steckt sie schon in der geringeren Zahlung; bei Soll und für die Vorsteuer kommt sie dazu.
const invoice: LegacyVatVoucher = {
  direction: "einnahme",
  date: "2025-03-28",
  net: 10_000,
  tax: 1_900,
  gross: 11_900,
  taxes: [{ rate: 1900, net: 10_000, tax: 1_900 }],
  payments: [{ date: "2025-04-02", amount: 11_662 }],
  reductions: [{ date: "2025-04-02", amount: 238 }],
};
const purchase: LegacyVatVoucher = {
  direction: "ausgabe",
  date: "2025-03-15",
  net: 10_000,
  tax: 1_900,
  gross: 11_900,
  taxes: [{ rate: 1900, net: 10_000, tax: 1_900 }],
  payments: [],
  reductions: [{ date: "2025-04-20", amount: 238 }],
};

const month = (rows: ReturnType<typeof legacyVatByMonth>, m: string) => rows.find((r) => r.month === m);

describe("Minderung des Entgelts im Altbestand", () => {
  it("Soll: Umsatz im Monat der Rechnung, Minderung im Monat des Skontos", () => {
    const rows = legacyVatByMonth([invoice], "soll");
    expect(month(rows, "2025-03")).toMatchObject({ kz81: 10_000, tax81: 1_900 });
    expect(month(rows, "2025-04")).toMatchObject({ kz81: -200, tax81: -38 });
  });

  it("Ist: zählt nur die Zahlung, die Minderung nicht noch einmal", () => {
    const rows = legacyVatByMonth([invoice], "ist");
    expect(month(rows, "2025-04")).toMatchObject({ kz81: 9_800, tax81: 1_862 });
  });

  it.each(["soll", "ist"] as const)("Vorsteuer bei %s: Beleg im Monat des Belegs, Minderung im Monat des Skontos", (versteuerung) => {
    const rows = legacyVatByMonth([purchase], versteuerung);
    expect(month(rows, "2025-03")).toMatchObject({ kz66: 1_900 });
    expect(month(rows, "2025-04")).toMatchObject({ kz66: -38 });
  });

  it("Gutschrift: Minderung mit dem Vorzeichen des Belegs", () => {
    const credit = {
      ...invoice,
      net: -10_000,
      tax: -1_900,
      gross: -11_900,
      taxes: [{ rate: 1900, net: -10_000, tax: -1_900 }],
      reductions: [{ date: "2025-04-02", amount: -238 }],
    };
    expect(month(legacyVatByMonth([credit], "soll"), "2025-04")).toMatchObject({ kz81: 200, tax81: 38 });
  });
});
