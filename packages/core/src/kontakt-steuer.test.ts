import { describe, expect, it } from "vitest";
import { behandlungPasstZurFirma, KEINE_KONTAKT_VORGABE, kontaktSteuerVorgabe, KLEINUNTERNEHMER_BEHANDLUNGEN } from "./kontakt-steuer.ts";
import { TAX_TREATMENT_KEYS } from "./treatment.ts";

describe("kontaktSteuerVorgabe (#2512)", () => {
  it("ohne Vorgabe am Kontakt gilt die Firmenvorgabe", () => {
    expect(kontaktSteuerVorgabe({ taxTreatment: null, taxExemption: null }, false)).toBeNull();
    expect(kontaktSteuerVorgabe(null, false)).toBeNull();
    expect(kontaktSteuerVorgabe(undefined, true)).toBeNull();
  });

  it("übernimmt die Bauleistung nach § 13b eines Stammkunden", () => {
    expect(kontaktSteuerVorgabe({ taxTreatment: "bauleistung_13b", taxExemption: null }, false)).toEqual({
      taxTreatment: "bauleistung_13b",
      exemption: null,
    });
  });

  it("übernimmt die Vorschrift nur bei „steuerfrei“", () => {
    const nr21 = { number: "21", letter: null };
    expect(kontaktSteuerVorgabe({ taxTreatment: "steuerfrei", taxExemption: nr21 }, false)).toEqual({ taxTreatment: "steuerfrei", exemption: nr21 });
    // Mit Vorsteuerabzug hängt die Vorschrift am Hinweis des Entwurfs; eine liegengebliebene gehört auch nicht zu Reverse Charge
    expect(kontaktSteuerVorgabe({ taxTreatment: "steuerfrei_vorsteuer", taxExemption: { number: "2" } }, false)).toEqual({
      taxTreatment: "steuerfrei_vorsteuer",
      exemption: null,
    });
    expect(kontaktSteuerVorgabe({ taxTreatment: "reverse_charge", taxExemption: nr21 }, false)).toEqual({ taxTreatment: "reverse_charge", exemption: null });
  });

  it("als Kleinunternehmer nur, was § 19 zulässt; sonst bleibt die Firmenvorgabe", () => {
    expect(kontaktSteuerVorgabe({ taxTreatment: "bauleistung_13b", taxExemption: null }, true)).toBeNull();
    expect(kontaktSteuerVorgabe({ taxTreatment: "regulaer", taxExemption: null }, true)).toBeNull();
    expect(kontaktSteuerVorgabe({ taxTreatment: "drittland", taxExemption: null }, true)).toEqual({ taxTreatment: "drittland", exemption: null });
  });

  it("Schadensersatz gilt nicht als Vorgabe, auch wenn er schon gespeichert ist", () => {
    // Ein einzelner Vorgang ohne Leistungsaustausch, keine Vorgabe je Kunde; im Beleg bleibt er wählbar
    expect(KEINE_KONTAKT_VORGABE).toEqual(["nicht_steuerbar"]);
    for (const kleinunternehmer of [false, true])
      expect(kontaktSteuerVorgabe({ taxTreatment: "nicht_steuerbar", taxExemption: null }, kleinunternehmer)).toBeNull();
  });

  it("nach dem Wechsel zur Regelbesteuerung gilt eine Vorgabe § 19 nicht mehr", () => {
    expect(kontaktSteuerVorgabe({ taxTreatment: "kleinunternehmer", taxExemption: null }, false)).toBeNull();
    expect(kontaktSteuerVorgabe({ taxTreatment: "kleinunternehmer", taxExemption: null }, true)).toEqual({ taxTreatment: "kleinunternehmer", exemption: null });
  });
});

describe("behandlungPasstZurFirma", () => {
  it("trennt Kleinunternehmer und Regelbesteuerung über alle Behandlungen", () => {
    for (const treatment of TAX_TREATMENT_KEYS) {
      expect(behandlungPasstZurFirma(treatment, true)).toBe(KLEINUNTERNEHMER_BEHANDLUNGEN.includes(treatment));
      expect(behandlungPasstZurFirma(treatment, false)).toBe(treatment !== "kleinunternehmer");
    }
  });
});
