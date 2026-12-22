import { describe, expect, it } from "vitest";
import { sichtbareAnlagen } from "@haben/core";
import { offenGrund, privatnutzungText } from "./-liste.ts";

/*
 * #530: Ein Fahrrad nach dem Ende der AfA hat keine Zeile im Plan und keinen Buchwert mehr, aber Umsatzsteuer auf die
 * Privatnutzung, und „AfA … buchen“ steht für das Jahr an. Die Liste muss es dann zeigen.
 */
const fahrrad = { vehicle: "fahrrad" as const, listPrice: 4_080_00, vat: true, withCostDeduction: true };
const ohneAfa = { year: null, closing: 0, pending: false, bookedYears: [] };

describe("Liste der Anlagen", () => {
  it("zeigt eine Anlage ohne AfA und Buchwert, wenn sie im Jahr privat genutzt wird", () => {
    const rad = { ...ohneAfa, privateUse: fahrrad, privateUseYear: { months: [1, 2, 3], withdrawal: 0, vat: 3 * 6_08 } };
    const weg = { ...ohneAfa, privateUse: null, privateUseYear: null };
    expect(sichtbareAnlagen([rad, weg], 2026)).toEqual([rad]);
  });

  it("zeigt das Fahrrad nach der AfA als offen, solange die Umsatzsteuer nicht gebucht ist", () => {
    const rad = { ...ohneAfa, pending: true, privateUse: fahrrad, privateUseYear: { months: [1], withdrawal: 0, vat: 6_08 } };
    expect(offenGrund(rad)).toBe("Privatnutzung nicht gebucht");
    expect(offenGrund({ ...rad, year: { depreciation: 489_80, disposal: 0 } })).toBe("AfA nicht gebucht");
    expect(offenGrund({ ...rad, pending: false })).toBeNull();
  });

  it("nennt beim Fahrrad die Umsatzsteuer, beim Pkw die Entnahme", () => {
    expect(privatnutzungText({ ...ohneAfa, privateUse: fahrrad, privateUseYear: { months: [1], withdrawal: 0, vat: 6_08 } })).toMatch(
      /^ · Privatnutzung, Umsatzsteuer 6,08\s€$/,
    );
    const pkw = { listPrice: 40_000_00, drive: "verbrenner" as const, rate: 100 as const, vat: true };
    expect(privatnutzungText({ ...ohneAfa, privateUse: pkw, privateUseYear: { months: [1], withdrawal: 400_00, vat: 60_80 } })).toMatch(
      /^ · Privatnutzung 400,00\s€$/,
    );
    expect(privatnutzungText({ ...ohneAfa, privateUse: pkw, privateUseYear: { months: [], withdrawal: 0, vat: 0 } })).toBe("");
  });

  it("Pkw ohne Vorsteuer nach der AfA: offen ist die Entnahme auf die Privatnutzung, ohne Umsatzsteuer", () => {
    // 1 % von 40.000 € = 400 € Entnahme je Monat (§ 6 Abs. 1 Nr. 4 Satz 2 EStG); ohne Vorsteuerabzug keine Umsatzsteuer
    const pkw = { listPrice: 40_000_00, drive: "verbrenner" as const, rate: 100 as const, vat: false };
    const months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    expect(offenGrund({ ...ohneAfa, pending: true, privateUse: pkw, privateUseYear: { months, withdrawal: 12 * 400_00, vat: 0 } })).toBe(
      "Privatnutzung nicht gebucht",
    );
  });

  it("voll abgeschriebene Anlage ohne Privatnutzung, nur die Entnahme beim Abgang offen: nennt die Entnahme, nicht die AfA", () => {
    expect(offenGrund({ ...ohneAfa, pending: true, privateUse: null, privateUseYear: null })).toBe("Entnahme nicht gebucht");
  });
});
