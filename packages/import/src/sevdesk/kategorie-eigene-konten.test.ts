import { describe, expect, it } from "vitest";
import antworten from "../../test-fixtures/sevdesk/buchhaltung-1.0/accounting-type-eigene.json" with { type: "json" };
import { sevAccountCategory, sevAccountNumbersOf } from "./kategorie.ts";

/*
 * #3629: Eigene Kategorien aus sevDesk (AccountingType mit hoher ID) haben weder `skr03` noch `skr04`, nur die Nummer unter
 * `accountingSystemNumber` mit dem Kontenrahmen des sevDesk-Kontos in `accountingSystem` (1 SKR03, 2 SKR04). Antworten aus
 * einem Echtkonto mit SKR03 (accounting-type-eigene.json), die SKR04-Nummern nach DATEV-Kontenrahmen 2026 (SKR03
 * Art.-Nr. 11174, SKR04 Art.-Nr. 11175).
 */

const eigen = (number: string, system: string) => ({ skr03: null, skr04: null, accountingSystemNumber: { number, accountingSystem: { id: system } } });
const kat = (number: string, chart: "SKR03" | "SKR04") => sevAccountCategory([sevAccountNumbersOf(eigen(number, chart === "SKR03" ? "1" : "2"))]);
const ausDatei = (name: string) => [antworten.eigenesKonto, ...antworten.weitereEigeneKonten].find((a) => a.name === name)!;

describe("sevAccountNumbersOf", () => {
  it("liest die Antworten aus dem Echtkonto: eigenes Konto mit der Nummer in SKR03, Standardkonto mit skr03 und skr04", () => {
    expect(sevAccountNumbersOf(antworten.eigenesKonto)).toEqual({ skr03: "1705", skr04: null });
    expect(sevAccountNumbersOf(antworten.standardkonto)).toEqual({ skr03: "640", skr04: "1365" });
  });

  it("nimmt die Nummer im Kontenrahmen aus accountingSystem, SKR04 ebenso", () => {
    expect(sevAccountNumbersOf(eigen(" 3560 ", "2"))).toEqual({ skr03: null, skr04: "3560" });
  });

  it("bleibt ohne Nummer bei anderem oder fehlendem Kontenrahmen, ohne embed und ohne Nummer", () => {
    expect(sevAccountNumbersOf(eigen("3705", "3"))).toEqual({ skr03: null, skr04: null });
    expect(sevAccountNumbersOf({ skr03: null, skr04: null, accountingSystemNumber: { number: "1705" } })).toEqual({ skr03: null, skr04: null });
    expect(sevAccountNumbersOf({ skr03: null, skr04: null, accountingSystemNumber: { id: "1175637", objectName: "AccountingSystemNumber" } })).toEqual({
      skr03: null,
      skr04: null,
    });
    expect(sevAccountNumbersOf({ skr03: "", skr04: null, accountingSystemNumber: null })).toEqual({ skr03: null, skr04: null });
  });
});

describe("sevAccountCategory: eigene Konten aus dem Echtkonto", () => {
  it.each([
    ["Darlehen", "1705", "3560", { art: "neutral", kontoart: "darlehen" }],
    ["Umsatzsteuer frühere Jahre", "1791", "3845", { art: "neutral", kontoart: "umsatzsteuer" }],
    ["Umsatzsteuer-Vorauszahlungen 1/11", "1781", "3830", { art: "neutral", kontoart: "sondervorauszahlung" }],
    ["Nachzahlungen zur Einkommensteuer", "1810", "2150", { art: "neutral", kontoart: "privat" }],
    ["Gewerbesteuernachzahlungen und -erstattungen für Vorjahre, § 4 Abs. 5b EStG", "2281", "7641", { art: "neutral", kontoart: "ertragsteuern" }],
    ["Steuerlich abzugsfähige Verspätungszuschläge und Zwangsgelder", "4396", "6436", { art: "ausgabe", kategorie: "sonstiges" }],
    ["Steuerlich nicht abzugsfähige Verspätungszuschläge und Zwangsgelder", "4397", "6437", { art: "neutral", kontoart: "ertragsteuern" }],
    ["Zinsaufwendungen § 233a AO nicht abzugsfähig", "2105", "7308", { art: "neutral", kontoart: "ertragsteuern" }],
    ["Zinsaufwendungen §§ 234 bis 237 AO nicht abzugsfähig", "2108", "7306", { art: "neutral", kontoart: "ertragsteuern" }],
    ["Sonstiger Betriebsbedarf", "4980", "6850", { art: "ausgabe", kategorie: "betriebsbedarf" }],
    ["Reparaturen und Instandhaltungen von anderen Anlagen und BGA", "4805", "6470", { art: "ausgabe", kategorie: "reparatur" }],
    ["Beiträge zur Berufsgenossenschaft", "4138", "6120", { art: "ausgabe", kategorie: "berufsgenossenschaft" }],
    // Die Nummer zählt, nicht der Name, den man in sevDesk frei vergibt: 4960 ist „Mieten für Einrichtungen“
    ["Versicherungsbeiträge (netto, steuerfrei)", "4960", "6835", { art: "ausgabe", kategorie: "geraeteMiete" }],
    ["Geringwertige Wirtschaftsgüter", "480", "670", { art: "ausgabe", kategorie: "hardware" }],
    ["Sonstige Betriebs- und Geschäftsausstattung", "490", "690", { art: "anlage" }],
    ["Sonstige Transportmittel", "380", "560", { art: "anlage" }],
  ] as const)("„%s“ (SKR03 %s, SKR04 %s)", (name, skr03, skr04, expected) => {
    expect(sevAccountCategory([sevAccountNumbersOf(ausDatei(name))])).toMatchObject(expected);
    expect(kat(skr03, "SKR03")).toMatchObject(expected);
    expect(kat(skr04, "SKR04")).toMatchObject(expected);
  });

  it.each([
    ["Benzin PKW", "4531"],
    ["Sonstige KFZ Kosten PKW", "4581"],
    ["Mobilfunkverträge aus Miete", "3401"],
  ])("„%s“ (%s) ist kein Konto des DATEV-Kontenrahmens und bleibt nicht erkannt", (name, number) => {
    expect(sevAccountCategory([sevAccountNumbersOf(ausDatei(name))])).toBeNull();
    expect(kat(number, "SKR03")).toBeNull();
  });
});

describe("sevAccountCategory: Nebenleistungen zu Steuern und Bewirtung (#3629)", () => {
  it.each([
    ["2103", "7303", "Steuerlich abzugsfähige andere Nebenleistungen zu Steuern"],
    ["2107", "7305", "Zinsaufwendungen § 233a AO abzugsfähig"],
    ["2111", "7311", "Zinsaufwendungen §§ 234 bis 237 AO abzugsfähig"],
    ["4396", "6436", "Steuerlich abzugsfähige Verspätungszuschläge und Zwangsgelder"],
  ] as const)("SKR03 %s / SKR04 %s ist Ausgabe „%s“", (skr03, skr04, name) => {
    expect(sevAccountCategory([{ skr03, skr04 }])).toEqual({ art: "ausgabe", kategorie: "sonstiges", name });
    expect(sevAccountCategory([{ skr04 }])).toEqual({ art: "ausgabe", kategorie: "sonstiges", name });
  });

  it.each([
    ["2102", "7302"],
    ["2104", "7304"],
    ["2105", "7308"],
    ["2108", "7306"],
    ["4397", "6437"],
  ] as const)("SKR03 %s / SKR04 %s ist nicht abziehbar, neutral wie die Ertragsteuern", (skr03, skr04) => {
    expect(sevAccountCategory([{ skr03, skr04 }])).toMatchObject({ art: "neutral", kontoart: "ertragsteuern" });
  });

  it("der nicht abzugsfähige Teil einer Bewirtung gehört zur Bewirtung", () => {
    expect(sevAccountCategory([{ skr03: "4654", skr04: "6644" }])).toMatchObject({ art: "ausgabe", kategorie: "bewirtung" });
  });
});
