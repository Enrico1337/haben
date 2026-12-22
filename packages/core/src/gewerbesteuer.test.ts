import { describe, expect, it } from "vitest";
import {
  GEWST_FREIBETRAG_PERSONENGESELLSCHAFT,
  gewerbesteuer,
  gewstAnteilProzent,
  gewstErklaerungsgruende,
  hinzurechnungAusEuer,
  hinzurechnungAusSalden,
  VERLUST_SOCKEL,
} from "./gewerbesteuer.ts";
import type { EuerLineKey } from "./euer.ts";
import type { Kontenrahmen } from "./posting.ts";

const hebesatz = 400;
const gbr = (gewinn: number, angaben: { verlustvortrag?: number; kuerzungen?: number } = {}) =>
  gewerbesteuer(gewinn, [], { hebesatz, verlustvortrag: angaben.verlustvortrag ?? 0, kuerzungen: angaben.kuerzungen }, GEWST_FREIBETRAG_PERSONENGESELLSCHAFT);

describe("Gewerbesteuer der Personengesellschaft (#2542)", () => {
  // § 11 Abs. 1 Satz 3 Nr. 1 GewStG: auf volle 100 € abrunden, dann Freibetrag 24.500 €, höchstens der abgerundete Ertrag
  it("Freibetrag 24.500 € nach dem Abrunden, Messzahl 3,5 %, Hebesatz", () => {
    expect(GEWST_FREIBETRAG_PERSONENGESELLSCHAFT).toBe(2_450_000);
    const g = gbr(5_000_099);
    expect(g).toMatchObject({ freibetrag: 2_450_000, gewerbeertrag: 2_550_000, messbetrag: 89_250, gewst: 357_000 });
  });

  it("Freibetrag höchstens in Höhe des abgerundeten Gewerbeertrags", () => {
    expect(gbr(2_005_099)).toMatchObject({ freibetrag: 2_000_000, gewerbeertrag: 0, messbetrag: 0, gewst: 0 });
  });

  // § 25 Abs. 1 Nr. 1 GewStDV: Gewerbeertrag über 24.500 €; Nr. 6: zum Schluss des Vorjahres festgestellter Fehlbetrag
  it("Erklärungspflicht über 24.500 € oder mit festgestelltem Gewerbeverlust des Vorjahres", () => {
    expect(gewstErklaerungsgruende(gbr(2_450_000), 0)).toEqual([]);
    expect(gewstErklaerungsgruende(gbr(2_450_001), 0)).toEqual(["gewerbeertrag"]);
    // Gewinn 20.000 €, Verlustvortrag 5.000 €: unter 24.500 €, aber ein Fehlbetrag ist festgestellt
    expect(gewstErklaerungsgruende(gbr(2_000_000, { verlustvortrag: 500_000 }), 500_000)).toEqual(["fehlbetrag"]);
    expect(gewstErklaerungsgruende(gbr(3_000_000, { verlustvortrag: 500_000 }), 500_000)).toEqual(["gewerbeertrag", "fehlbetrag"]);
  });

  // § 10a GewStG kürzt den maßgebenden Gewerbeertrag, § 11 Abs. 1 Satz 3 rundet ab und zieht danach den Freibetrag ab
  it("Verlustabzug vor dem Freibetrag", () => {
    expect(gbr(3_000_000, { verlustvortrag: 2_000_000 })).toMatchObject({
      verlustabzug: 2_000_000,
      freibetrag: 1_000_000,
      gewerbeertrag: 0,
      verlustvortrag: 0,
    });
  });

  it("Kürzungen nach § 9 GewStG mindern den Ertrag vor dem Freibetrag", () => {
    expect(gbr(5_000_000, { kuerzungen: 1_000_000 })).toMatchObject({ kuerzungen: 1_000_000, gewerbeertrag: 1_550_000 });
  });

  it("Verlustvortrag nach § 10a GewStG und Fehlbetrag im Verlustjahr", () => {
    expect(gbr(5_000_000, { verlustvortrag: 1_000_000 })).toMatchObject({ verlustabzug: 1_000_000, gewerbeertrag: 1_550_000, verlustvortrag: 0 });
    const verlust = gbr(-1_000_000, { verlustvortrag: 300_000 });
    expect(verlust).toMatchObject({ verlustabzug: 0, gewerbeertrag: 0, freibetrag: 0, gewst: 0, verlustvortrag: 1_300_000 });
    // Ohne Gewinn: Pflicht nur, weil zum Ende des Vorjahres ein Fehlbetrag festgestellt ist (§ 25 Abs. 1 Nr. 6 GewStDV)
    expect(gewstErklaerungsgruende(verlust, 300_000)).toEqual(["fehlbetrag"]);
    expect(gewstErklaerungsgruende(gbr(-1_000_000), 0)).toEqual([]);
  });

  // #2542: Mindestbesteuerung nach § 10a Satz 1 und 2 GewStG, Sockel 1 Mio. €, darüber 60 %
  it("Mindestbesteuerung: Gewerbeertrag 3 Mio. €, Vortrag 5 Mio. €", () => {
    expect(VERLUST_SOCKEL).toBe(100_000_000);
    // 1 Mio. € voll, von den übrigen 2 Mio. € 60 %: Abzug 2,2 Mio. €, 0,8 Mio. € bleiben, 2,8 Mio. € tragen weiter
    expect(gbr(300_000_000, { verlustvortrag: 500_000_000 })).toMatchObject({
      verlustabzug: 220_000_000,
      freibetrag: 2_450_000,
      gewerbeertrag: 77_550_000,
      messbetrag: 2_714_250,
      gewst: 10_857_000,
      verlustvortrag: 280_000_000,
    });
  });

  // #2542, § 25 Abs. 1 Nr. 6 GewStDV: Pflicht nur bei Fehlbetrag zum Schluss des Vorjahres
  it("Verlust im laufenden Jahr ohne Vortrag bleibt eine Empfehlung", () => {
    const verlust = gbr(-5_000_000);
    expect(verlust.verlustvortrag).toBe(5_000_000);
    expect(gewstErklaerungsgruende(verlust, 0)).toEqual([]);
    // Im Folgejahr ist dieser Verlust festgestellt: dann Pflicht nach Nr. 6
    expect(gewstErklaerungsgruende(gbr(0, { verlustvortrag: 5_000_000 }), 5_000_000)).toEqual(["fehlbetrag"]);
  });

  // § 35 Abs. 2 Satz 4 EStG: Anteil am Messbetrag als Prozentsatz mit zwei Nachkommastellen
  it("Anteil am Messbetrag als Prozentsatz mit zwei Nachkommastellen", () => {
    expect([gewstAnteilProzent(1, 3), gewstAnteilProzent(2, 3)]).toEqual([3333, 6667]);
    expect([gewstAnteilProzent(1, 2), gewstAnteilProzent(60, 100), gewstAnteilProzent(1, 8)]).toEqual([5000, 6000, 1250]);
  });

  it("ohne Freibetrag wie bei der GmbH", () => {
    expect(gewerbesteuer(5_000_099, [], { hebesatz, verlustvortrag: 0 }, 0)).toMatchObject({ freibetrag: 0, gewerbeertrag: 5_000_000, messbetrag: 175_000 });
  });
});

describe("Hinzurechnung aus der EÜR (#2542)", () => {
  const ausgaben: { key: EuerLineKey; amount: number }[] = [
    // Darin 5.000 € Kreditprovisionen und Verwaltungskostenbeiträge (2141 bzw. 7355), die nicht als Zinsen zählen
    { key: "schuldzinsen", amount: 8_500_000 },
    { key: "schuldzinsenAnlage", amount: 2_000_000 },
    { key: "ausgabe:miete", amount: 30_000_000 },
    { key: "ausgabe:geraeteLeasing", amount: 1_000_000 },
    { key: "ausgabe:kfzLeasing", amount: 500_000 },
    { key: "ausgabe:software", amount: 400_000 },
    { key: "ausgabe:buero", amount: 9_999_900 },
  ];

  for (const kontenrahmen of ["SKR03", "SKR04"] as Kontenrahmen[]) {
    it(`je Gruppe nach dem Konto der Kategorie, Schuldzinsen bei den Zinsen (${kontenrahmen})`, () => {
      const gruppen = hinzurechnungAusEuer(kontenrahmen, 2025, ausgaben, 500_000);
      expect(gruppen.map((g) => [g.art, g.brutto, g.betrag])).toEqual([
        ["zinsen", 10_000_000, 10_000_000],
        ["beweglich", 1_500_000, 300_000],
        ["unbeweglich", 30_000_000, 15_000_000],
        ["rechte", 400_000, 100_000],
      ]);
      // 254.000 € − 200.000 € Freibetrag, davon ein Viertel (§ 8 Nr. 1 GewStG)
      expect(gewerbesteuer(0, gruppen, { hebesatz, verlustvortrag: 0 }, 0).hinzurechnung).toBe(1_350_000);
    });
  }

  it("dieselben Gruppen wie aus den Salden der Konten", () => {
    const salden = [
      { account: "2110", saldo: 8_000_000 },
      { account: "2126", saldo: 2_000_000 },
      { account: "4210", saldo: 30_000_000 },
      { account: "4965", saldo: 1_000_000 },
      { account: "4570", saldo: 500_000 },
      { account: "4964", saldo: 400_000 },
    ];
    const ausSalden = hinzurechnungAusSalden("SKR03", 2025, salden);
    // Die GmbH zählt die Gebühren (2141) nicht zu den Zinsen; die EÜR nimmt sie aus der Zeile Schuldzinsen heraus
    const ausEuer = hinzurechnungAusEuer("SKR03", 2025, ausgaben, 500_000);
    expect(ausEuer).toEqual(ausSalden);
  });

  it("ohne passende Ausgaben keine Gruppe", () => {
    expect(hinzurechnungAusEuer("SKR04", 2025, [{ key: "ausgabe:buero", amount: 100 }])).toEqual([]);
  });

  it("Gerätemiete bei den beweglichen, negative Summe einer Gruppe zählt nicht", () => {
    expect(hinzurechnungAusEuer("SKR04", 2025, [{ key: "ausgabe:geraeteMiete", amount: 100_000 }]).map((g) => [g.art, g.betrag])).toEqual([
      ["beweglich", 20_000],
    ]);
    // Eine Erstattung höher als die Miete des Jahres: negative Zeile, keine negative Hinzurechnung
    expect(hinzurechnungAusEuer("SKR03", 2025, [{ key: "ausgabe:miete", amount: -50_000 }])).toEqual([]);
    // Nur Gebühren in der Zeile Schuldzinsen: keine Zinsen
    expect(hinzurechnungAusEuer("SKR03", 2025, [{ key: "schuldzinsen", amount: 30_000 }], 30_000)).toEqual([]);
  });

  it("Zinsen im Sonderbetrieb zählen voll bei den Zinsen, auch neben Gebühren über den Schuldzinsen der EÜR", () => {
    const zinsen = (ausgaben: { key: EuerLineKey; amount: number }[], gebuehren: number, sonderzinsen: number) =>
      hinzurechnungAusEuer("SKR04", 2025, ausgaben, gebuehren, sonderzinsen).map((g) => [g.art, g.brutto, g.betrag]);
    expect(zinsen([], 0, 40_000)).toEqual([["zinsen", 40_000, 40_000]]);
    expect(zinsen([{ key: "schuldzinsen", amount: 30_000 }], 10_000, 40_000)).toEqual([["zinsen", 60_000, 60_000]]);
    // Gebühren höher als die Zeile der EÜR mindern die Zinsen im Sonderbetrieb nicht
    expect(zinsen([{ key: "schuldzinsen", amount: 30_000 }], 50_000, 40_000)).toEqual([["zinsen", 40_000, 40_000]]);
  });

  it("negative Steuerzinsen (Erstattung) erzeugen keine negative Hinzurechnung", () => {
    const gruppen = hinzurechnungAusEuer("SKR03", 2025, [], 0, 0, {}, -100_000);
    expect(gruppen).toEqual([]);
    const ergebnis = gewerbesteuer(5_000_000, gruppen, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 }, 2_450_000);
    expect(ergebnis.hinzurechnung).toBe(0);
  });
});
