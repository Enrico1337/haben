import { describe, expect, it } from "vitest";
import { istKleinbetragsrechnung } from "./kleinbetragsrechnung.ts";

// § 33 UStDV: https://www.gesetze-im-internet.de/ustdv_1980/__33.html
const rechnung = { format: "zugferd", currency: "EUR", gross: 1_999, taxTreatment: "regulaer", variant: null } as const;

describe("Kleinbetragsrechnung (#3639)", () => {
  it("gilt bis einschließlich 250,00 € brutto (§ 33 Satz 1 UStDV)", () => {
    expect(istKleinbetragsrechnung(rechnung)).toBe(true);
    expect(istKleinbetragsrechnung({ ...rechnung, gross: 25_000 })).toBe(true);
    expect(istKleinbetragsrechnung({ ...rechnung, gross: 25_001 })).toBe(false);
    expect(istKleinbetragsrechnung({ ...rechnung, gross: 0 })).toBe(false);
  });

  // § 34a Satz 2 UStDV: „Die §§ 33 und 34 bleiben unberührt.“ (https://www.gesetze-im-internet.de/ustdv_1980/__34a.html)
  it("gilt auch für Kleinunternehmer", () => {
    expect(istKleinbetragsrechnung({ ...rechnung, taxTreatment: "kleinunternehmer" })).toBe(true);
  });

  it("zählt bei Storno und Korrektur den Betrag ohne Vorzeichen", () => {
    expect(istKleinbetragsrechnung({ ...rechnung, gross: -1_999 })).toBe(true);
    expect(istKleinbetragsrechnung({ ...rechnung, gross: -25_001 })).toBe(false);
  });

  // § 33 Satz 3 UStDV: nicht bei Fernverkäufen (§ 3c UStG), innergemeinschaftlichen Lieferungen (§ 6a UStG) und
  // Leistungen nach § 13b UStG
  it.each(["reverse_charge", "bauleistung_13b", "ig_lieferung"] as const)("gilt nicht bei %s", (taxTreatment) => {
    expect(istKleinbetragsrechnung({ ...rechnung, taxTreatment })).toBe(false);
  });

  it("gilt nur für ZUGFeRD in Euro und nicht für eine Schlussrechnung", () => {
    expect(istKleinbetragsrechnung({ ...rechnung, format: "xrechnung-cii" })).toBe(false);
    expect(istKleinbetragsrechnung({ ...rechnung, currency: "USD" })).toBe(false);
    expect(istKleinbetragsrechnung({ ...rechnung, variant: "abschlag" })).toBe(true);
    expect(istKleinbetragsrechnung({ ...rechnung, variant: "schluss" })).toBe(false);
  });
});
