import { describe, expect, it } from "vitest";
import { skontoTermin, type SkontoBeleg } from "./liquiditaet-skonto.ts";

const HEUTE = "2026-11-20";

// 1.190 € brutto, 190 € Vorsteuer, vom 12.11.: 3 % bis 22.11., 2 % bis 02.12.
const beleg = (rest: Partial<SkontoBeleg> = {}): SkontoBeleg => ({
  terms: [
    { days: 10, percent: 300 },
    { days: 20, percent: 200 },
  ],
  belegdatum: "2026-11-12",
  offen: 119_000,
  tax: 19_000,
  gross: 119_000,
  vorsteuerAnteil: 10_000,
  ...rest,
});

describe("Verbindlichkeit zum Skonto-Termin", () => {
  it("zahlt am letzten Tag der höchsten laufenden Stufe und nimmt die Vorsteuer des Abzugs zurück", () => {
    // 3 % von 1.190 € = 35,70 €, darin 5,70 € Vorsteuer
    expect(skontoTermin(beleg(), HEUTE)).toEqual({ datum: "2026-11-22", prozent: 300, abzug: 3_570, vorsteuer: 570 });
  });

  it("nimmt nach Ablauf der ersten Stufe die zweite, am letzten Tag der Frist noch diese", () => {
    expect(skontoTermin(beleg(), "2026-11-23")).toMatchObject({ datum: "2026-12-02", prozent: 200, abzug: 2_380 });
    expect(skontoTermin(beleg(), "2026-12-02")).toMatchObject({ datum: "2026-12-02", prozent: 200 });
  });

  it("gibt null, wenn keine Stufe mehr läuft", () => {
    expect(skontoTermin(beleg(), "2026-12-03")).toBeNull();
    expect(skontoTermin(beleg({ terms: [] }), HEUTE)).toBeNull();
  });

  it("rechnet vom Grundwert (BT-115-Basis) und die Vorsteuer bei 7 %", () => {
    // 2 % von 500 € = 10 €; bei 7 % stecken darin 0,65 € Vorsteuer
    const termin = skontoTermin(beleg({ terms: [{ days: 20, percent: 200, base: 50_000 }], offen: 107_000, tax: 7_000, gross: 107_000 }), HEUTE);
    expect(termin).toEqual({ datum: "2026-12-02", prozent: 200, abzug: 1_000, vorsteuer: 65 });
  });

  it("rundet den Steueranteil des Abzugs kaufmännisch auf den Cent (TDD-Review)", () => {
    // 2 % von 215,63 € = 4,31 €; darin 4,31 € × 31,41 / 215,63 = 0,6278 € Vorsteuer → 0,63 €, nicht abgeschnitten 0,62 €
    const termin = skontoTermin(beleg({ terms: [{ days: 20, percent: 200 }], offen: 21_563, tax: 3_141, gross: 21_563 }), HEUTE);
    expect(termin).toMatchObject({ abzug: 431, vorsteuer: 63 });
  });

  it("nimmt nur den abziehbaren Teil der Vorsteuer zurück, ohne Vorsteuerabzug keinen", () => {
    expect(skontoTermin(beleg({ vorsteuerAnteil: 5_000 }), HEUTE)!.vorsteuer).toBe(285);
    expect(skontoTermin(beleg({ vorsteuerAnteil: 0 }), HEUTE)!.vorsteuer).toBe(0);
  });
});
