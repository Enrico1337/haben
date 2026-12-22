import { describe, expect, it } from "vitest";
import { isLegacyVatPayment, legacyNeutralKind } from "./legacy-einordnung.ts";
import { euerZuordnung } from "./journal-euer.ts";
import { legacyAccountKind, legacyAccountKindOf, type LegacyAccountKind } from "./legacy-kontoart.ts";

/*
 * Kontoart je Position aus dem Kontostamm von sevDesk (#472): Ein Einzelunternehmen erkennt Privates, Darlehen und die
 * Umsatzsteuer an das Finanzamt an der Nummer des Buchungskontos, denn sevDesk setzt das Kennzeichen `privat` nie.
 * Nummern nach DATEV-Kontenrahmen 2026 (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175).
 */

describe("legacyAccountKind", () => {
  it.each([
    ["SKR03", "1800", "privat"],
    ["SKR03", "1890", "privat"],
    ["SKR03", "1810", "privat"],
    ["SKR03", "1840", "privat"],
    ["SKR03", "1830", "privat"],
    ["SKR03", "1850", "privat"],
    ["SKR03", "1360", "geldtransit"],
    ["SKR03", "0640", "darlehen"],
    ["SKR03", "1705", "darlehen"],
    ["SKR03", "1555", "darlehen"],
    ["SKR03", "0800", "kapital"],
    ["SKR03", "0730", "gesellschafter"],
    ["SKR03", "2200", "ertragsteuern"],
    ["SKR03", "4320", "ertragsteuern"],
    ["SKR03", "1780", "umsatzsteuer"],
    ["SKR03", "1781", "sondervorauszahlung"],
    ["SKR03", "1790", "umsatzsteuer"],
    ["SKR03", "1791", "umsatzsteuer"],
    ["SKR04", "2100", "privat"],
    ["SKR04", "2180", "privat"],
    ["SKR04", "2150", "privat"],
    ["SKR04", "2250", "privat"],
    ["SKR04", "2200", "privat"],
    ["SKR04", "2280", "privat"],
    ["SKR04", "1460", "geldtransit"],
    ["SKR04", "3160", "darlehen"],
    ["SKR04", "3560", "darlehen"],
    ["SKR04", "1365", "darlehen"],
    ["SKR04", "2900", "kapital"],
    ["SKR04", "3510", "gesellschafter"],
    ["SKR04", "7600", "ertragsteuern"],
    ["SKR04", "7610", "ertragsteuern"],
    ["SKR04", "3820", "umsatzsteuer"],
    ["SKR04", "3830", "sondervorauszahlung"],
    ["SKR04", "3841", "umsatzsteuer"],
    ["SKR04", "3845", "umsatzsteuer"],
  ] as const)("%s %s ist %s", (kr, account, expected) => {
    expect(legacyAccountKind(kr, account)).toBe(expected);
  });

  it.each([
    ["SKR03", "4930"],
    ["SKR03", "2110"],
    ["SKR03", "8400"],
    ["SKR03", "1776"],
    ["SKR04", "6815"],
    ["SKR04", "7310"],
    ["SKR04", "4400"],
  ] as const)("%s %s ist Einnahme bzw. Ausgabe (Zinsen, Erlöse, Umsatzsteuer eines Umsatzes)", (kr, account) => {
    expect(legacyAccountKind(kr, account)).toBeNull();
  });

  // #3629: nicht abziehbare Nebenleistungen zu Steuern wie die Gewerbesteuer; die abziehbaren bleiben Ausgabe
  it.each([
    ["SKR03", ["2102", "2104", "2105", "2108", "4397"], ["2103", "2107", "2111", "4396"]],
    ["SKR04", ["7302", "7304", "7306", "7308", "6437"], ["7303", "7305", "7311", "6436"]],
  ] as const)("%s: nicht abziehbare Zinsen und Zuschläge zu Steuern sind Ertragsteuern, abziehbare Ausgabe", (kr, nicht, abziehbar) => {
    for (const account of nicht) expect(legacyAccountKind(kr, account), account).toBe("ertragsteuern");
    for (const account of abziehbar) expect(legacyAccountKind(kr, account), account).toBeNull();
  });

  it("füllt kurze Nummern auf vier Stellen auf", () => {
    expect(legacyAccountKind("SKR03", "730")).toBe("gesellschafter");
  });
});

describe("Review: Umsatzsteuer aus Vorjahren", () => {
  it.each([
    ["SKR03", "1790"],
    ["SKR03", "1791"],
    ["SKR04", "3841"],
    ["SKR04", "3845"],
  ] as const)("%s %s ist Umsatzsteuer an das Finanzamt wie in der EÜR von Haben", (kr, account) => {
    expect(euerZuordnung(kr, account)).toBe("ustZahlung");
    expect(legacyAccountKind(kr, account)).toBe("umsatzsteuer");
  });

  it("Erstattung aus der Jahreserklärung im Einzelunternehmen ist weder Einnahme noch Ausgabe", () => {
    const voucher = { privat: false, categories: ["Sonstiges"], tax: 0, accountKinds: [legacyAccountKind("SKR03", "1790")] };
    expect(legacyNeutralKind(voucher, "einzelunternehmen")).toBe("umsatzsteuer");
    expect(isLegacyVatPayment({ number: "B-17", contactName: "Finanzamt Hamburg-Mitte", ...voucher })).toBe(true);
  });
});

describe("legacyAccountKindOf", () => {
  it("braucht übereinstimmende Nummern nach SKR03 und SKR04 und über alle Antworten", () => {
    expect(legacyAccountKindOf([{ skr03: "1800", skr04: "2100" }])).toBe("privat");
    expect(legacyAccountKindOf([{ skr03: "1780", skr04: null }])).toBe("umsatzsteuer");
    // Standardkonto aus sevDesk: Darlehen bei Kreditinstituten nach SKR03, gewährtes Darlehen nach SKR04; beides Darlehen
    expect(legacyAccountKindOf([{ skr03: "0640", skr04: "1365" }])).toBe("darlehen");
    expect(legacyAccountKindOf([{ skr03: "", skr04: "3820" }])).toBe("umsatzsteuer");
    expect(legacyAccountKindOf([{ skr03: "1800", skr04: "6815" }])).toBeNull();
    expect(legacyAccountKindOf([{ skr03: "1800" }, { skr03: "1780" }])).toBeNull();
    // Eine Antwort ohne Nummer zählt nicht: Eigene Konten aus sevDesk hatten vor embed=accountingSystemNumber keine (#3629)
    expect(
      legacyAccountKindOf([
        { skr03: "1800", skr04: "2100" },
        { skr03: "", skr04: null },
      ]),
    ).toBe("privat");
    expect(legacyAccountKindOf([{ skr03: null, skr04: null }])).toBeNull();
    expect(legacyAccountKindOf([])).toBeNull();
  });
});

describe("legacyNeutralKind mit Kontoart (sevDesk)", () => {
  const kind = (accountKinds: (LegacyAccountKind | null)[], rechtsform: "einzelunternehmen" | "gmbh", tax = 0, categories?: string[]) =>
    legacyNeutralKind({ privat: false, categories: categories ?? accountKinds.map(() => ""), tax, accountKinds }, rechtsform);

  it("Einzelunternehmen: Privates, Geldtransit, Darlehen und Umsatzsteuer an das Finanzamt sind weder Einnahme noch Ausgabe", () => {
    expect(kind(["privat"], "einzelunternehmen")).toBe("privat");
    expect(kind(["geldtransit"], "einzelunternehmen")).toBe("geldtransit");
    expect(kind(["darlehen"], "einzelunternehmen")).toBe("kapital");
    expect(kind(["umsatzsteuer"], "einzelunternehmen")).toBe("umsatzsteuer");
    expect(kind(["sondervorauszahlung"], "einzelunternehmen")).toBe("umsatzsteuer");
    expect(kind(["privat", "privat"], "einzelunternehmen")).toBe("privat");
  });

  it("Einzelunternehmen: Gewerbesteuer bleibt Ausgabe (§ 4 Abs. 5b EStG nur außerbilanziell), Konten der GmbH ändern nichts", () => {
    expect(kind(["ertragsteuern"], "einzelunternehmen")).toBeNull();
    expect(kind(["gesellschafter"], "einzelunternehmen")).toBeNull();
    expect(kind(["kapital"], "einzelunternehmen")).toBeNull();
  });

  it("nur neutral, wenn jede Position es ist; ein Konto ohne Kontoart oder Umsatzsteuer im Beleg lässt ihn Einnahme bzw. Ausgabe", () => {
    expect(kind(["privat", null], "einzelunternehmen")).toBeNull();
    expect(kind(["privat"], "einzelunternehmen", 1_900)).toBeNull();
    expect(kind([], "einzelunternehmen")).toBeNull();
  });

  it("GmbH: dieselben Arten wie über den Namen, dazu die Umsatzsteuer an das Finanzamt", () => {
    expect(kind(["gesellschafter"], "gmbh")).toBe("gesellschafter");
    expect(kind(["privat"], "gmbh")).toBe("gesellschafter");
    expect(kind(["darlehen"], "gmbh")).toBe("kapital");
    expect(kind(["kapital"], "gmbh")).toBe("kapital");
    expect(kind(["ertragsteuern"], "gmbh")).toBe("ertragsteuern");
    expect(kind(["umsatzsteuer"], "gmbh")).toBe("umsatzsteuer");
    expect(kind(["geldtransit"], "gmbh")).toBe("geldtransit");
  });

  it("GmbH: ohne Kontoart gilt weiter der Name (keine Verschlechterung)", () => {
    expect(kind([null], "gmbh", 0, ["Körperschaftsteuer"])).toBe("ertragsteuern");
    expect(kind(["umsatzsteuer", null], "gmbh", 0, ["Umsatzsteuer-Vorauszahlungen", "Körperschaftsteuer"])).toBeNull();
  });

  it("Lexoffice ohne Kontoart: unverändert das Kennzeichen", () => {
    expect(legacyNeutralKind({ privat: false, categories: ["Privatentnahme"], tax: 0 }, "einzelunternehmen")).toBeNull();
    expect(legacyNeutralKind({ privat: true, categories: ["Privatentnahme"], tax: 0 }, "einzelunternehmen")).toBe("privat");
  });
});

describe("isLegacyVatPayment mit Kontoart (sevDesk)", () => {
  const vat = (accountKinds: (LegacyAccountKind | null)[], tax = 0) =>
    isLegacyVatPayment({ number: "B-9", contactName: "Finanzamt Bremen-Mitte", categories: accountKinds.map(() => ""), tax, accountKinds });

  it("erkennt die Umsatzsteuer an das Finanzamt am Konto der Vorauszahlungen", () => {
    expect(vat(["umsatzsteuer"])).toBe(true);
    expect(vat(["umsatzsteuer", "umsatzsteuer"])).toBe(true);
    expect(vat(["sondervorauszahlung"])).toBe(true);
  });

  it("nicht bei anderen Konten, gemischten Positionen oder eigener Vorsteuer", () => {
    expect(vat(["privat"])).toBe(false);
    expect(vat(["umsatzsteuer", null])).toBe(false);
    expect(vat(["umsatzsteuer"], 1_900)).toBe(false);
  });
});
