import { describe, expect, it } from "vitest";
import {
  ANLAGE_SE_ZEILE,
  gewinnanteile,
  isKapitalgesellschaft,
  OHNE_SONDERBETRIEB,
  privatSeite,
  privatZulaessig,
  sonderbetriebszinsen,
  sonderergebnisse,
  sonderverguetungenJeGruppe,
  steuerartenFor,
  unterartPasst,
  VERGUETUNG_UNTERARTEN,
} from "./index.ts";
import { freieBuchungFindings } from "./freie-buchung.ts";
import { kontenOhneEuerZeile, ohneEuerZeile } from "./journal-euer.ts";
import { ACCOUNTS } from "./posting.ts";

// Die Reihenfolge entspricht der stabilen Beteiligtennummer.
describe("GbR", () => {
  it("ermittelt den Gewinn per EÜR und führt keine persönlichen Steuern der Beteiligten", () => {
    expect(isKapitalgesellschaft("gbr")).toBe(false);
    expect(privatZulaessig("gbr")).toBe(true);
    expect(steuerartenFor("gbr")).toEqual(["ust", "gewst"]);
  });

  it("verteilt Gewinn und Verlust in ganzen Cent nach den größten Resten", () => {
    expect(gewinnanteile(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(gewinnanteile(-101, [1, 1, 1])).toEqual([-34, -34, -33]);
    expect(gewinnanteile(3, [1, 2, 2, 0])).toEqual([1, 1, 1, 0]);
  });

  it("verteilt auch große Centbeträge ohne Rundungsverlust", () => {
    const gewinn = Number.MAX_SAFE_INTEGER;
    expect(gewinnanteile(gewinn, [1_000_000, 1_000_000]).reduce((sum, anteil) => sum + anteil, 0)).toBe(gewinn);
  });

  it("zählt alle Privatkonten des Kontenrahmens, Einlagen 1890–1899 bzw. 2180–2199", () => {
    const seiten = (kontenrahmen: "SKR03" | "SKR04", konten: string[]) => konten.map((konto) => privatSeite(kontenrahmen, konto));
    expect(seiten("SKR03", ["1800", "1810", "1889", "1890", "1899", "1799", "1900", "18100"])).toEqual([
      "entnahme",
      "entnahme",
      "entnahme",
      "einlage",
      "einlage",
      null,
      null,
      null,
    ]);
    // DATEV SKR04: Sonderausgaben, Spenden, außergewöhnliche Belastungen und Grundstück stehen hinter den Einlagen (2200–2399)
    expect(seiten("SKR04", ["2100", "2150", "2179", "2180", "2199", "2200", "2399", "2099", "2400"])).toEqual([
      "entnahme",
      "entnahme",
      "entnahme",
      "einlage",
      "einlage",
      "entnahme",
      "entnahme",
      null,
      null,
    ]);
  });

  // DATEV SKR04 2200 und 2230 Sonderausgaben, 2250 Zuwendungen, Spenden (ACCOUNTS.SKR04.spenden), 2280 außergewöhnliche
  // Belastungen (legacy-kontoart.ts), 2300 Grundstücksaufwand, 2350 Grundstücksertrag; in SKR03 1820 bis 1870
  it("zählt SKR04 2200 bis 2399 wie SKR03 1820 bis 1879 als Entnahme", () => {
    const skr03 = ["1820", "1830", "1840", "1850", "1860", "1870"].map((konto) => privatSeite("SKR03", konto));
    const skr04 = ["2200", "2230", "2250", "2280", "2300", "2350"].map((konto) => privatSeite("SKR04", konto));
    expect(skr03).toEqual(Array(6).fill("entnahme"));
    expect(skr04).toEqual(skr03);
  });
});

describe("GbR: Sonderbetrieb (#2541)", () => {
  it("summiert je Gesellschafter: Einnahmen + Vergütungen − Ausgaben", () => {
    const ergebnisse = sonderergebnisse([
      { partnerNumber: 1, kind: "verguetung", amount: 1_000 },
      { partnerNumber: 1, kind: "ausgabe", amount: 300 },
      { partnerNumber: 2, kind: "einnahme", amount: 50 },
      { partnerNumber: 1, kind: "einnahme", amount: 20 },
    ]);
    expect(ergebnisse.get(1)).toEqual({ einnahmen: 20, ausgaben: 300, verguetungen: 1_000, ergebnis: 720 });
    expect(ergebnisse.get(2)).toEqual({ einnahmen: 50, ausgaben: 0, verguetungen: 0, ergebnis: 50 });
    expect(ergebnisse.has(3)).toBe(false);
    expect(sonderergebnisse([]).size).toBe(0);
  });

  it("zählt Zinsen als Sonderbetriebsausgabe (#2541)", () => {
    const posten = [
      { partnerNumber: 1, kind: "ausgabe", subkind: "zinsen", amount: 400 },
      { partnerNumber: 1, kind: "ausgabe", subkind: null, amount: 100 },
      { partnerNumber: 1, kind: "ausgabe", subkind: "zinsen", amount: 5 },
      { partnerNumber: 2, kind: "verguetung", subkind: null, amount: 50 },
    ] as const;
    expect(sonderergebnisse(posten).get(1)).toEqual({ einnahmen: 0, ausgaben: 505, verguetungen: 0, ergebnis: -505 });
  });

  it("summiert die Zinsen unter den Sonderbetriebsausgaben, sonst nichts", () => {
    const posten = [
      { partnerNumber: 1, kind: "ausgabe", subkind: "zinsen", amount: 405 },
      { partnerNumber: 2, kind: "ausgabe", subkind: "zinsen", amount: 95 },
      { partnerNumber: 1, kind: "ausgabe", subkind: null, amount: 100 },
      { partnerNumber: 1, kind: "verguetung", subkind: null, amount: 7 },
      { partnerNumber: 2, kind: "einnahme", subkind: null, amount: 9 },
    ] as const;
    expect(sonderbetriebszinsen(posten)).toBe(500);
    expect(sonderbetriebszinsen([])).toBe(0);
  });

  it("verändert die leere Vorlage nicht", () => {
    sonderergebnisse([{ partnerNumber: 1, kind: "ausgabe", amount: 5 }]);
    expect(OHNE_SONDERBETRIEB).toEqual({ einnahmen: 0, ausgaben: 0, verguetungen: 0, ergebnis: 0 });
  });
});

/* Unterarten (#2541): Anlage SE 2025, Zeile 8 Tätigkeit, 9 Darlehen, 10 Überlassung von Wirtschaftsgütern */
describe("GbR: Unterarten im Sonderbetrieb", () => {
  it("ordnet jede Unterart der Sondervergütung ihrer Zeile der Anlage SE zu", () => {
    expect(VERGUETUNG_UNTERARTEN.map((u) => [u, ANLAGE_SE_ZEILE[u]])).toEqual([
      ["taetigkeit", 8],
      ["darlehen", 9],
      ["unbeweglich", 10],
      ["beweglich", 10],
      ["rechte", 10],
    ]);
  });

  it("verlangt bei der Sondervergütung eine ihrer Unterarten, erlaubt bei der Ausgabe nur Zinsen und bei der Einnahme keine", () => {
    for (const u of VERGUETUNG_UNTERARTEN) {
      expect(unterartPasst("verguetung", u)).toBe(true);
      expect(unterartPasst("ausgabe", u)).toBe(false);
      expect(unterartPasst("einnahme", u)).toBe(false);
    }
    expect(unterartPasst("verguetung", null)).toBe(false);
    expect(unterartPasst("verguetung", "zinsen")).toBe(false);
    expect(unterartPasst("ausgabe", null)).toBe(true);
    expect(unterartPasst("ausgabe", "zinsen")).toBe(true);
    expect(unterartPasst("einnahme", null)).toBe(true);
    expect(unterartPasst("einnahme", "zinsen")).toBe(false);
  });
});

/* #2542: erfasste Sondervergütungen gehen je Gruppe aus der Hinzurechnung nach § 8 Nr. 1 GewStG */
describe("GbR: Sondervergütungen je Gruppe der Hinzurechnung", () => {
  it("Darlehen zu den Zinsen, Überlassung zu ihrer Gruppe, Tätigkeit und andere Arten zu keiner", () => {
    const p = (
      kind: "verguetung" | "ausgabe" | "einnahme",
      subkind: "taetigkeit" | "darlehen" | "unbeweglich" | "beweglich" | "rechte" | "zinsen" | null,
      amount: number,
    ) => ({
      kind,
      subkind,
      amount,
    });
    expect(
      sonderverguetungenJeGruppe([
        p("verguetung", "darlehen", 100),
        p("verguetung", "darlehen", 50),
        p("verguetung", "unbeweglich", 200),
        p("verguetung", "beweglich", 30),
        p("verguetung", "rechte", 7),
        p("verguetung", "taetigkeit", 1_000),
        p("ausgabe", "zinsen", 400),
        p("einnahme", null, 900),
      ]),
    ).toEqual({ zinsen: 150, unbeweglich: 200, beweglich: 30, rechte: 7 });
    expect(sonderverguetungenJeGruppe([])).toEqual({});
  });
});

/*
 * Warum die Hinzurechnung der GbR die Sondervergütungen aus dem Sonderbetrieb nimmt und nicht von Konten für Gesellschafter
 * (#2542): Diese Konten haben keine Zeile der EÜR, die GbR kann sie weder frei buchen noch importieren (#2650). Miete,
 * Zinsen und Leasing an Gesellschafter landen auf denselben Konten wie an Fremde.
 */
describe("GbR: Konten für Gesellschafter sind nicht bebuchbar", () => {
  const GESELLSCHAFTER = { SKR03: ["4222", "4958", "2114", "2117"], SKR04: ["6313", "6833", "7316", "7317"] } as const;
  const WIE_FREMDE = { SKR03: ["4210", "4960", "2110"], SKR04: ["6310", "6835", "7310"] } as const;
  it.each(["SKR03", "SKR04"] as const)("%s: freie Buchung lehnt sie ab, die Konten für Fremde nicht", (kr) => {
    const bank = ACCOUNTS[kr].bank;
    for (const konto of GESELLSCHAFTER[kr]) {
      expect(ohneEuerZeile(kr, konto)).toBe(true);
      expect(kontenOhneEuerZeile(kr, [{ account: konto }, { account: bank }])).toEqual([konto]);
      const lines = [
        { account: konto, debit: 100_000, credit: 0 },
        { account: bank, debit: 0, credit: 100_000 },
      ];
      expect(freieBuchungFindings(lines, { kontenrahmen: kr, rechtsform: "gbr", kleinunternehmer: false })).toContainEqual({
        text: `Konto ${konto} hat keine Zeile in der EÜR`,
        row: 0,
        field: "account",
      });
    }
    for (const konto of WIE_FREMDE[kr]) expect(ohneEuerZeile(kr, konto)).toBe(false);
  });
});
