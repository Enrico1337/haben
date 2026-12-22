import { describe, expect, it } from "vitest";
import { sevAccountCategory } from "./kategorie.ts";

/*
 * Standardkonten von sevDesk mit Nummer, für die Haben keine eigene Ausgabenkategorie hat (Echtlauf #472): Sie dürfen nicht
 * „nicht erkannt“ bleiben. Paare SKR03/SKR04 nach DATEV-Kontenrahmen 2026 (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175).
 */

const kat = (skr03: string | null, skr04: string | null) => sevAccountCategory([{ skr03, skr04 }]);

describe("sevAccountCategory: Standardkonten ohne eigene Kategorie", () => {
  it.each([
    ["4957", "6827", "buchfuehrung"],
    ["4985", "6845", "betriebsbedarf"],
    ["3000", "5100", "wareneinkauf"],
    ["4550", "6550", "kfzSonstige"],
    // Kosten der Warenabgabe (#2918)
    ["4730", "6740", "ausgangsfrachten"],
    // Eingangsfrachten beim Wareneinkauf (#3374)
    ["3800", "5800", "bezugsnebenkosten"],
    // Zölle und Einfuhrabgaben (#3601)
    ["3850", "5840", "zoelle"],
  ] as const)("SKR03 %s / SKR04 %s ist die Ausgabenkategorie %s", (skr03, skr04, kategorie) => {
    expect(kat(skr03, skr04)).toMatchObject({ art: "ausgabe", kategorie });
    expect(kat(skr03, null)).toMatchObject({ art: "ausgabe", kategorie });
    expect(kat(null, skr04)).toMatchObject({ art: "ausgabe", kategorie });
  });

  it.each([
    ["2110", "7310", "Zinsaufwendungen für kurzfristige Verbindlichkeiten"],
    ["2120", "7320", "Zinsaufwendungen für langfristige Verbindlichkeiten"],
    ["4194", "6036", "Pauschale Steuer für Minijobber"],
    ["4195", "6035", "Löhne für Minijobs"],
    ["4390", "6430", "Sonstige Abgaben"],
  ] as const)("SKR03 %s / SKR04 %s ist Ausgabe „%s“, ohne eigene Kategorie in Haben", (skr03, skr04, name) => {
    expect(kat(skr03, skr04)).toEqual({ art: "ausgabe", kategorie: "sonstiges", name });
    expect(kat(skr03, null)).toEqual({ art: "ausgabe", kategorie: "sonstiges", name });
    expect(kat(null, skr04)).toEqual({ art: "ausgabe", kategorie: "sonstiges", name });
  });

  it.each([
    ["1780", "3820", "Umsatzsteuer-Vorauszahlungen", "umsatzsteuer"],
    ["1781", "3830", "Umsatzsteuer-Vorauszahlungen 1/11", "sondervorauszahlung"],
    ["1790", "3841", "Umsatzsteuerverbindlichkeiten Vorjahr", "umsatzsteuer"],
    ["1791", "3845", "Umsatzsteuerverbindlichkeiten frühere Jahre", "umsatzsteuer"],
    ["1820", "2200", "Sonderausgaben beschränkt", "privat"],
    ["1830", "2230", "Sonderausgaben unbeschränkt", "privat"],
    ["1850", "2280", "Außergewöhnliche Belastungen", "privat"],
    ["1360", "1460", "Geldtransit", "geldtransit"],
    ["1840", "2250", "Zuwendungen, Spenden", "privat"],
    ["0640", "3160", "Darlehen", "darlehen"],
    ["1555", "1365", "Darlehen", "darlehen"],
  ] as const)("SKR03 %s / SKR04 %s ist neutral „%s“ mit Kontoart %s", (skr03, skr04, name, kontoart) => {
    expect(kat(skr03, skr04)).toEqual({ art: "neutral", name, kontoart });
    expect(kat(skr03, null)).toEqual({ art: "neutral", name, kontoart });
    expect(kat(null, skr04)).toEqual({ art: "neutral", name, kontoart });
  });

  it("gibt jedem neutralen Konto eine Kontoart für den Abgleich je Jahr", () => {
    expect(kat("1800", "2100")).toEqual({ art: "neutral", name: "Privatentnahmen", kontoart: "privat" });
    expect(kat("1890", "2180")).toEqual({ art: "neutral", name: "Privateinlagen", kontoart: "privat" });
    expect(kat("1810", "2150")).toEqual({ art: "neutral", name: "Privatsteuern", kontoart: "privat" });
    expect(kat("0730", "3510")).toMatchObject({ kontoart: "gesellschafter" });
    expect(kat("0750", "3517")).toMatchObject({ kontoart: "gesellschafter" });
    expect(kat("0755", "3519")).toMatchObject({ kontoart: "gesellschafter" });
    expect(kat("0800", "2900")).toMatchObject({ kontoart: "kapital" });
    expect(kat("2200", "7600")).toMatchObject({ kontoart: "ertragsteuern" });
    expect(kat("2208", "7608")).toMatchObject({ kontoart: "ertragsteuern" });
    expect(kat("4320", "7610")).toMatchObject({ kontoart: "ertragsteuern" });
  });

  it.each([
    ["0320", "0520", "Pkw"],
    ["0380", "0560", "Sonstige Transportmittel"],
    ["0420", "0650", "Büroeinrichtung"],
    ["0490", "0690", "Sonstige Betriebs- und Geschäftsausstattung"],
  ] as const)("SKR03 %s / SKR04 %s ist das Anlagekonto „%s“, keine Ausgabe einer Kategorie", (skr03, skr04, name) => {
    expect(kat(skr03, skr04)).toEqual({ art: "anlage", name });
    expect(kat(skr03.replace(/^0/, ""), skr04.replace(/^0/, ""))).toEqual({ art: "anlage", name });
  });

  it("ordnet aufgenommene und gewährte Darlehen beide als Darlehen ein, auch gemischt wie im Standardkonto von sevDesk", () => {
    // SKR03 0640 Verbindlichkeiten gegenüber Kreditinstituten (1 bis 5 Jahre), SKR04 1365 Darlehen (Forderung, über 1 Jahr):
    // nicht dasselbe Konto, aber dieselbe Kontoart
    expect(kat("0640", "1365")).toEqual({ art: "neutral", name: "Darlehen", kontoart: "darlehen" });
    // Buchhaltungsversion 1.0 liefert die Nummern ohne führende Null
    expect(kat("640", "1365")).toEqual({ art: "neutral", name: "Darlehen", kontoart: "darlehen" });
    expect(kat("1550", "1360")).toMatchObject({ kontoart: "darlehen" });
    expect(kat("1551", "1361")).toMatchObject({ kontoart: "darlehen" });
  });

  it("bleibt unklar, wenn die Nummern nicht zusammengehören", () => {
    // Zinsen nach SKR03, Löhne nach SKR04
    expect(kat("2110", "6035")).toBeNull();
    // SKR03 Ausgangsfrachten, SKR04 4730 ist Gewährte Skonti (Erlösschmälerung)
    expect(kat("4730", "4730")).toBeNull();
    // SKR03 Löhne für Minijobs, SKR04 4195 liegt im Erlösbereich
    expect(kat("4195", "4195")).toBeNull();
    // Seit dem Kontenrahmen 2026 freie Konten (früher „Sonstige Aufwendungen unregelmäßig“): die Nummer allein sagt nichts
    expect(kat("2309", "6969")).toBeNull();
  });
});
