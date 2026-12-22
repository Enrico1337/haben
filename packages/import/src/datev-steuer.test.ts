import { describe, expect, it } from "vitest";
import { datevSalden, datevSteuerHinweise, datevYearSums } from "./index.ts";

/*
 * Steuer wie DATEV (#2594): Automatikkonten des Kontenrahmens 2026, Steuerschlüssel nach der Steuerschlüssel-Tabelle
 * (Dok.-Nr. 0907055) und § 13b. Beträge erfunden.
 */

const b = (amount: number, side: "S" | "H", account: string, contraAccount: string, buKey = "") => ({ amount, side, account, contraAccount, buKey });

const K = {
  SKR03: {
    bank: "1200",
    debitor: "10001",
    kreditor: "70001",
    verbindlichkeiten: "1600",
    fremdleistung19: "3106",
    sachbezug19: "8611",
    leistungAusland19: "3125",
    aufwand: "4930",
    rap: "0980",
    anlage: "0420",
    warenBestand: "3980",
    gemischt: "2300",
    vorsteuer19: "1576",
    ust19: "1776",
    vorsteuerRc: "1577",
    ustRc: "1787",
    ustLaufend: "1789",
    ustForderungFrueher: "1539",
    vorauszahlung: "1780",
  },
  SKR04: {
    bank: "1800",
    debitor: "10001",
    kreditor: "70001",
    verbindlichkeiten: "3300",
    fremdleistung19: "5906",
    sachbezug19: "4947",
    leistungAusland19: "5925",
    aufwand: "6815",
    rap: "1900",
    anlage: "0650",
    warenBestand: "1140",
    gemischt: "7300",
    vorsteuer19: "1406",
    ust19: "3806",
    vorsteuerRc: "1407",
    ustRc: "3837",
    ustLaufend: "3840",
    ustForderungFrueher: "1425",
    vorauszahlung: "3820",
  },
} as const;

const salden = (rows: { account: string; saldo: number }[]) => Object.fromEntries(rows.map((r) => [r.account, r.saldo]));

describe.each(["SKR03", "SKR04"] as const)("Steuer wie DATEV (%s)", (kontenrahmen) => {
  const k = K[kontenrahmen];
  const nichts = { net: 0, tax: 0 };

  it("Automatikkonto Fremdleistungen 19 % Vorsteuer: brutto in netto und Vorsteuer", () => {
    const stapel = [b(11_900, "S", k.fremdleistung19, k.bank)];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [k.bank]: -11_900, [k.fremdleistung19]: 10_000, [k.vorsteuer19]: 1_900 });
    expect(datevYearSums(stapel, kontenrahmen)).toEqual({ einnahmen: nichts, ausgaben: { net: 10_000, tax: 1_900 } });
  });

  it("Automatikkonto Sachbezüge 19 % USt: brutto in netto und Umsatzsteuer", () => {
    const stapel = [b(1_190, "S", k.bank, k.sachbezug19)];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [k.bank]: 1_190, [k.sachbezug19]: -1_000, [k.ust19]: -190 });
    expect(datevYearSums(stapel, kontenrahmen)).toEqual({ einnahmen: { net: 1_000, tax: 190 }, ausgaben: nichts });
  });

  it.each([
    ["Automatikkonto für Leistungen ausländischer Unternehmer", "leistungAusland19", ""],
    ["Steuerschlüssel 94", "aufwand", "94"],
    ["Steuerschlüssel 506", "aufwand", "506"],
  ] as const)("§ 13b über %s: Aufwand netto, gleich hohe Vorsteuer und Umsatzsteuer", (_fall, konto, bu) => {
    const stapel = [b(10_000, "H", k.kreditor, k[konto], bu)];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({
      [k[konto]]: 10_000,
      [k.vorsteuerRc]: 1_900,
      [k.ustRc]: -1_900,
      [k.verbindlichkeiten]: -10_000,
    });
    // In den Jahressummen nur netto, wie ein Beleg nach § 13b per API (Steuer 0)
    expect(datevYearSums(stapel, kontenrahmen)).toEqual({ einnahmen: nichts, ausgaben: { net: 10_000, tax: 0 } });
    expect(datevSteuerHinweise(stapel, kontenrahmen)).toEqual([]);
  });

  it("BU 9 auf der aktiven Rechnungsabgrenzung: netto und Vorsteuer", () => {
    const stapel = [b(1_190, "H", k.kreditor, k.rap, "9")];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [k.rap]: 1_000, [k.vorsteuer19]: 190, [k.verbindlichkeiten]: -1_190 });
    expect(datevYearSums(stapel, kontenrahmen)).toEqual({ einnahmen: nichts, ausgaben: { net: 0, tax: 190 } });
  });

  it("BU 40 auf einem Automatikkonto: der volle Betrag ohne Steuer", () => {
    const stapel = [b(11_900, "S", k.fremdleistung19, k.bank, "40")];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [k.bank]: -11_900, [k.fremdleistung19]: 11_900 });
    expect(datevYearSums(stapel, kontenrahmen)).toEqual({ einnahmen: nichts, ausgaben: { net: 11_900, tax: 0 } });
  });

  it.each(["9", "401", "5401", "5009", "0401"])("Steuerschlüssel %s teilt 19 % Vorsteuer ab", (bu) => {
    // Rechnung und Gutschrift; 5 vor dem Schlüssel ist die Minderung der Bemessungsgrundlage, gerechnet wie der Schlüssel
    const stapel = [b(1_190, "S", k.aufwand, k.bank, bu), b(595, "H", k.aufwand, k.bank, bu)];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [k.aufwand]: 1_000 - 500, [k.vorsteuer19]: 190 - 95, [k.bank]: -1_190 + 595 });
    expect(datevYearSums(stapel, kontenrahmen)).toEqual({ einnahmen: nichts, ausgaben: { net: 500, tax: 95 } });
    expect(datevSteuerHinweise(stapel, kontenrahmen)).toEqual([]);
  });

  it("unbekannter Steuerschlüssel: Betrag wie gebucht und ein Hinweis", () => {
    const stapel = [b(1_190, "S", k.aufwand, k.bank, "77"), b(2_380, "S", k.aufwand, k.bank, "77")];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [k.aufwand]: 3_570, [k.bank]: -3_570 });
    expect(datevYearSums(stapel, kontenrahmen)).toEqual({ einnahmen: nichts, ausgaben: { net: 3_570, tax: 0 } });
    expect(datevSteuerHinweise(stapel, kontenrahmen)).toEqual([expect.stringContaining("Steuerschlüssel 77")]);
    expect(datevSteuerHinweise(stapel, kontenrahmen)[0]).toContain("2 Buchungen");
  });

  it("Steuerschlüssel auf einem Erfolgskonto der Klasse mit gemischtem Inhalt (SKR03 2, SKR04 7): netto und Vorsteuer", () => {
    // Die Klasse zählt in @haben/core (kontoart) zu Erlös und Aufwand, nicht zu den Beständen
    const stapel = [b(1_190, "S", k.gemischt, k.rap, "9")];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [k.gemischt]: 1_000, [k.vorsteuer19]: 190, [k.rap]: -1_190 });
    expect(datevSteuerHinweise(stapel, kontenrahmen)).toEqual([]);
  });

  it("Steuerschlüssel gegenüber einem Konto mit KU (SKR03 1780, SKR04 3820): die Steuer auf der anderen Seite", () => {
    const stapel = [b(1_190, "S", k.rap, k.vorauszahlung, "9")];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [k.rap]: 1_000, [k.vorsteuer19]: 190, [k.vorauszahlung]: -1_190 });
    expect(datevSteuerHinweise(stapel, kontenrahmen)).toEqual([]);
  });

  it("Steuerschlüssel auf einem Sachkonto mit KU gegenüber einem Personenkonto (Waren-Bestand SKR03 3980, SKR04 1140): die Steuer auf dem Sachkonto", () => {
    // Ein Personenkonto trägt nie Steuer; so kommt etwa der Wareneinkauf auf Bestand aus BuchhaltungsButler
    const stapel = [b(11_900, "H", k.kreditor, k.warenBestand, "9")];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [k.warenBestand]: 10_000, [k.vorsteuer19]: 1_900, [k.verbindlichkeiten]: -11_900 });
    expect(datevSteuerHinweise(stapel, kontenrahmen)).toEqual([]);
  });

  it("Steuerschlüssel zwischen zwei Personenkonten: keine Steuer und ein Hinweis", () => {
    const stapel = [b(1_190, "S", k.debitor, k.kreditor, "9")];
    expect(datevSteuerHinweise(stapel, kontenrahmen)).toEqual([expect.stringContaining("Steuerschlüssel 9")]);
  });

  it.each([
    ["beide ohne KU und keines ein Erfolgskonto", "anlage", "rap"],
    ["beide mit KU", "bank", "verbindlichkeiten"],
  ] as const)("Steuerschlüssel zwischen zwei Konten, %s: keine Steuer und ein Hinweis, weil die Seite offen ist", (_fall, soll, haben) => {
    const stapel = [b(1_190, "S", k[soll], k[haben], "9")];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [k[soll]]: 1_190, [k[haben]]: -1_190 });
    expect(datevSteuerHinweise(stapel, kontenrahmen)).toEqual([expect.stringContaining("Steuerschlüssel 9")]);
  });

  it("Jahressummen ohne die Umbuchungen der Steuerkonten im Abschluss", () => {
    // Die Kanzlei bucht zum Jahresende Umsatzsteuer, Vorsteuer und § 13b auf „Umsatzsteuer laufendes Jahr“ um
    const jahr = [b(11_900, "S", k.fremdleistung19, k.bank), b(10_000, "H", k.kreditor, k.leistungAusland19)];
    const umbuchungen = [
      b(1_900, "S", k.ustLaufend, k.vorsteuer19),
      b(1_900, "S", k.ustLaufend, k.vorsteuerRc),
      b(1_900, "S", k.ustRc, k.ustLaufend),
      b(500, "S", k.ustLaufend, k.vorauszahlung),
      // Vorsteuer aus früheren Jahren, die das Finanzamt noch erstattet
      b(700, "S", k.ustForderungFrueher, k.vorsteuer19),
    ];
    expect(datevYearSums([...jahr, ...umbuchungen], kontenrahmen)).toEqual(datevYearSums(jahr, kontenrahmen));
    expect(datevYearSums(jahr, kontenrahmen)).toEqual({ einnahmen: nichts, ausgaben: { net: 20_000, tax: 1_900 } });
  });
});
