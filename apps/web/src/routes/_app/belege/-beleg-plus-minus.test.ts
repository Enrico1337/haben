import { flaecheIssues, formatDecimal, gemischteVorzeichen, parseEuro } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import { betraegeDerEingabe, positionenDerEingabe } from "../../../server/modules/belege/beleg-eingabe.ts";
import { positionInputSchema } from "../../../server/modules/belege/splits.ts";
import { abweichendeSteuer, positionenAusDetail, type GespeichertePosition, type GespeicherterSatz } from "./-beleg-laden.ts";
import { anteilVon, neuerAnteil, prozentAnzeige } from "./-beleg-privatanteil.ts";
import {
  aenderePosition,
  neuePosition,
  nextPositionKey,
  positionenFuerSpeichern,
  saetzeDerPositionen,
  wechsleBasis,
  type Basis,
  type PositionState,
} from "./-beleg-positionen.ts";

// beleg-eingabe.ts rechnet ohne Datenbank, holt aber über positionen.ts den Client
vi.mock("../../../server/db/index.ts", () => ({ db: {}, schema: {} }));

// Plus- und Minus-Positionen im selben Steuersatz über Speichern, Neuöffnen und Umschalten (#3608)

type Zeile = { betrag: string; prozent?: string; category?: string; satz?: number };

const eingeben = (zeilen: readonly Zeile[], basis: Basis = "brutto"): PositionState[] =>
  zeilen.flatMap(({ betrag, prozent, category = "telefon", satz = 1900 }) => {
    const position = aenderePosition(neuePosition([], satz), { category: category as PositionState["category"], betrag }, basis);
    return prozent === undefined ? [position] : [position, neuerAnteil(position.key, nextPositionKey(), prozent, satz)];
  });

function speichern(positionen: PositionState[], basis: Basis, steuer: Record<number, string> = {}) {
  const eingabe = {
    currency: "EUR",
    amounts: saetzeDerPositionen(positionen, steuer, basis)!.map((s) => ({ ...s, originalNet: null, originalTax: null, vorsteuerAnteil: null })),
    positions: positionInputSchema.array().parse(positionenFuerSpeichern(positionen, basis)),
  };
  const saetze = betraegeDerEingabe(eingabe);
  return { positionen: positionenDerEingabe(eingabe, saetze), saetze };
}

const oeffnen = (beleg: { positionen: readonly GespeichertePosition[]; saetze: readonly GespeicherterSatz[] }, basis: Basis = "brutto") =>
  positionenAusDetail(beleg.positionen, beleg.saetze, false, basis);

/** Betrag je Position und der Prozentsatz im Feld „davon privat“ */
const sichtbar = (positionen: PositionState[], basis: Basis = "brutto") =>
  positionen
    .filter((p) => p.parentKey === null)
    .map((p) => {
      const anteil = anteilVon(positionen, p.key);
      return anteil ? [p.betrag, prozentAnzeige(p, anteil, basis).text] : [p.betrag];
    });

/** Wiederholbare Zufallszahlen von 0 bis unter `limit` */
function zufallszahlen(start: number) {
  let seed = start;
  return (limit: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % limit;
  };
}

const beispiel: Zeile[] = [{ betrag: "59,99", prozent: "70" }, { betrag: "-30,00" }];

describe("Plus und Minus im selben Steuersatz (#3608)", () => {
  it("59,99 € mit 70 % privat neben −30,00 € stehen nach dem Speichern wie eingegeben da", () => {
    const beleg = speichern(eingeben(beispiel), "brutto");
    expect(beleg.positionen.map((p) => [p.net, p.tax])).toEqual([
      [1_513, 287],
      [3_528, 671],
      [-2_521, -479],
    ]);
    expect(sichtbar(oeffnen(beleg))).toEqual([["59,99", "70"], ["-30,00"]]);
    expect(abweichendeSteuer(beleg.positionen, beleg.saetze, false, false)).toEqual([]);
  });

  it("Umschalten auf Netto und zurück ändert nach dem Speichern weder Betrag noch Privatanteil", () => {
    const geoeffnet = oeffnen(speichern(eingeben(beispiel), "brutto"));
    const netto = wechsleBasis(geoeffnet, "netto");
    expect(sichtbar(netto, "netto")).toEqual([["50,41", "70"], ["-25,21"]]);
    expect(sichtbar(wechsleBasis(netto, "brutto"))).toEqual([["59,99", "70"], ["-30,00"]]);
  });

  it("ohne die Minus-Position gespeichert bleiben die übrigen Beträge", () => {
    const geoeffnet = oeffnen(speichern(eingeben(beispiel), "brutto"));
    const beleg = speichern(
      geoeffnet.filter((p) => p.betrag !== "-30,00"),
      "brutto",
    );
    expect(beleg.saetze.map((s) => [s.net, s.tax])).toEqual([[5_041, 958]]);
    expect(sichtbar(oeffnen(beleg))).toEqual([["59,99", "70"]]);
  });

  it.each<[string, Zeile[]]>([
    ["hebt sich ohne Privatanteil auf", [{ betrag: "119,00" }, { betrag: "-119,00" }]],
    ["hebt sich mit Privatanteil auf", [{ betrag: "119,00", prozent: "40" }, { betrag: "-119,00" }]],
    ["fast aufgehoben", [{ betrag: "119,00" }, { betrag: "-118,99" }]],
    ["Minus überwiegt", [{ betrag: "9,99", prozent: "25" }, { betrag: "-119,00" }]],
    [
      "Privatanteil auch am Abzug",
      [
        { betrag: "59,99", prozent: "70" },
        { betrag: "-30,00", prozent: "70" },
      ],
    ],
    ["ganz private Position", [{ betrag: "9,99", category: "privatentnahme" }, { betrag: "42,25" }, { betrag: "-9,98" }]],
    ["andere Sätze daneben", [{ betrag: "59,99", prozent: "70" }, { betrag: "-30,00" }, { betrag: "10,70", satz: 700 }, { betrag: "-5,00", satz: 0 }]],
  ])("%s: dieselben Beträge nach zweimal Speichern", (_fall, zeilen) => {
    const erwartet = zeilen.map(({ betrag, prozent }) => (prozent === undefined ? [betrag] : [betrag, prozent]));
    const einmal = oeffnen(speichern(eingeben(zeilen), "brutto"));
    expect(sichtbar(einmal)).toEqual(erwartet);
    expect(sichtbar(oeffnen(speichern(einmal, "brutto")))).toEqual(erwartet);
  });

  it("zufällige Belege: jedes Brutto und jede Entnahme bleibt, die Summe je Satz ist die Steuer des Belegs", () => {
    const zufall = zufallszahlen(3608);
    for (let lauf = 0; lauf < 400; lauf++) {
      const zeilen = Array.from({ length: 2 + zufall(6) }, (_, i) => ({
        betrag: formatDecimal((i % 2 ? -1 : 1) * (500 + zufall(20_000))),
        satz: zufall(4) ? 1900 : 700,
        ...(zufall(2) ? { prozent: String(5 + zufall(90)) } : zufall(4) ? {} : { category: "privatentnahme" }),
      }));
      const positionen = eingeben(zeilen);
      const beleg = speichern(positionen, "brutto");
      const geoeffnet = oeffnen(beleg);
      const fall = JSON.stringify(zeilen);
      // Mit nur einem Vorzeichen gilt die Teilung zwischen Betrieb und freier Entnahme (#1976), die einen Cent verschieben kann
      const gemischt = (satz: number) => gemischteVorzeichen(zeilen.filter((z) => z.satz === satz).map((z) => (z.betrag.startsWith("-") ? -1 : 1)));
      const brutto = (liste: readonly { satz: number; betrag: string }[]) => liste.filter((z) => gemischt(z.satz)).map((z) => z.betrag);
      expect(brutto(geoeffnet.filter((p) => p.parentKey === null).map((p) => ({ satz: p.taxRate, betrag: p.betrag }))), fall).toEqual(brutto(zeilen));
      const entnahmen = positionenFuerSpeichern(positionen, "brutto").filter((p) => p.parentId !== null);
      expect(
        beleg.positionen.filter((p) => p.parentId != null).map((p) => [p.net, p.tax]),
        fall,
      ).toEqual(entnahmen.map((p) => [p.net, p.tax]));
      for (const satz of beleg.saetze) {
        const summe = beleg.positionen.filter((p) => p.taxRate === satz.taxRate).reduce((s, p) => s + p.tax, 0);
        expect(summe, fall).toBe(satz.tax);
      }
    }
  });

  it("ein Privatanteil nach Fläche neben einer Minus-Position passt beim Speichern zur Fläche", () => {
    // 20 von 80 m² betrieblich: 75 % von 119,00 € sind 89,25 € (75,00 € und 14,25 €); mit 0 € Steuer wies flaecheIssues das ab
    const raum = { category: "miete", taxRate: 1900, ownAccountId: null, description: "" };
    const eingabe = {
      currency: "EUR",
      amounts: [],
      positions: positionInputSchema.array().parse([
        { ...raum, net: 2_500 },
        { ...raum, category: "privatentnahme", net: 7_500, tax: 1_425, parentId: 1, allocation: { kind: "area", business: 20, total: 80 } },
        { ...raum, net: -5_000 },
      ]),
    };
    const positionen = positionenDerEingabe(eingabe, betraegeDerEingabe(eingabe));
    expect(positionen.map((p) => p.tax)).toEqual([475, 1_425, -950]);
    expect(flaecheIssues(positionen)).toEqual([]);
  });

  it("weist der Beleg 0,00 € Steuer aus, trägt auch keine Position eine", () => {
    const beleg = speichern(eingeben([{ betrag: "119,00" }, { betrag: "-59,50" }]), "brutto", { 1900: "0,00" });
    expect(beleg.saetze.map((s) => [s.net, s.tax])).toEqual([[5_000, 0]]);
    expect(beleg.positionen.map((p) => p.tax)).toEqual([0, 0]);
    // Auch beim Öffnen, obwohl jede Position 0 € trägt wie in einem Entwurf von vor #3608
    expect(sichtbar(oeffnen(beleg))).toEqual([["100,00"], ["-50,00"]]);
    expect(abweichendeSteuer(beleg.positionen, beleg.saetze, false, false).map((s) => s.tax)).toEqual([0]);
  });

  it("eine Steuer von 0,00 €, die nur durch Rundung entsteht, ist keine Steuer laut Beleg", () => {
    // 9,99 € sind 8,39 und 1,60 €, −10,00 € sind −8,40 und −1,60 €; aus dem Netto gerechnet wären es 1,59 und −1,60 €
    const beleg = speichern(eingeben([{ betrag: "9,99" }, { betrag: "-10,00" }]), "brutto");
    expect(beleg.saetze.map((s) => s.tax)).toEqual([0]);
    expect(sichtbar(oeffnen(beleg))).toEqual([["9,99"], ["-10,00"]]);
  });

  it("0,00 € laut Beleg gelten, sobald die Positionen mehr als einen Cent je Position ergäben", () => {
    // 100,00 und −99,85 € netto ergäben 0,03 € Steuer bei zwei Positionen
    const beleg = speichern(eingeben([{ betrag: "119,00" }, { betrag: "-118,82" }]), "brutto", { 1900: "0,00" });
    expect(sichtbar(oeffnen(beleg))).toEqual([["100,00"], ["-99,85"]]);
  });

  it("noch einmal gespeichert verschiebt eine Steuer laut Beleg neben einer freien Privatentnahme keinen Cent", () => {
    // Gerechnet wären es 10,96 €, laut Beleg sind es 11,01 €
    const zeilen = [{ betrag: "21,45", category: "privatentnahme" }, { betrag: "-91,02" }, { betrag: "138,23" }];
    const einmal = oeffnen(speichern(eingeben(zeilen), "brutto", { 1900: "11,01" }));
    expect(sichtbar(oeffnen(speichern(einmal, "brutto", { 1900: "11,01" })))).toEqual(sichtbar(einmal));
  });

  it("eine Position, deren Steuer auf 0 Cent rundet, macht den Beleg nicht zum alten Entwurf", () => {
    const zeilen: Zeile[] = [{ betrag: "0,02" }, { betrag: "82,87", prozent: "29" }, { betrag: "-6,86" }];
    expect(sichtbar(oeffnen(speichern(eingeben(zeilen), "brutto")))).toEqual([["0,02"], ["82,87", "29"], ["-6,86"]]);
  });

  it("eine abweichende Steuer laut Beleg verschiebt die Positionen nur um die Abweichung", () => {
    const beleg = speichern(eingeben([{ betrag: "119,00" }, { betrag: "-117,81" }]), "brutto", { 1900: "0,21" });
    expect(beleg.positionen.map((p) => p.tax)).toEqual([1_901, -1_880]);
    expect(abweichendeSteuer(beleg.positionen, beleg.saetze, false, true).map((s) => s.tax)).toEqual([21]);
  });
});

describe("Entwürfe, die Haben vor #3608 ohne Steuer je Position gespeichert hat", () => {
  /** So stand der Beleg aus dem Issue in der Datenbank: richtiges Netto, 0 € Steuer an jeder Position des Satzes */
  const ohneSteuer = (tax: number) => ({
    positionen: speichern(eingeben(beispiel), "brutto").positionen.map((p) => ({ ...p, tax: 0 })),
    saetze: [{ taxRate: 1900, net: 2_520, tax, originalNet: null, originalTax: null }],
  });

  // 0 € Steuer am Satz steht dort, wenn der Beleg mit den falsch angezeigten Beträgen noch einmal gespeichert wurde
  it.each([479, 0])("öffnen wieder mit den eingegebenen Beträgen (Steuer des Satzes %i Cent)", (tax) => {
    const beleg = ohneSteuer(tax);
    const geoeffnet = oeffnen(beleg);
    expect(sichtbar(geoeffnet)).toEqual([["59,99", "70"], ["-30,00"]]);
    expect(abweichendeSteuer(beleg.positionen, beleg.saetze, false, false)).toEqual([]);
    expect(speichern(geoeffnet, "brutto").positionen.map((p) => [p.net, p.tax])).toEqual([
      [1_513, 287],
      [3_528, 671],
      [-2_521, -479],
    ]);
  });

  it("behalten eine von Hand eingetragene Steuer laut Beleg", () => {
    const beleg = ohneSteuer(500);
    expect(abweichendeSteuer(beleg.positionen, beleg.saetze, false, false).map((satz) => satz.tax)).toEqual([500]);
    const nochmal = speichern(oeffnen(beleg), "brutto", { 1900: "5,00" });
    expect(nochmal.positionen.reduce((summe, p) => summe + p.tax, 0)).toBe(500);
  });

  // 9,99 € (8,39 und 1,60) mit 50 % privat und −5,00 € (−4,20 und −0,80); aus dem Netto gerechnet wären es 0,79 € Steuer
  it.each([
    ["gerechnete", 80, ["9,99", "50"]],
    // Der Cent, den keine Position aus ihrem Brutto tragen kann, steht an der größten
    ["laut Beleg um 2 Cent abweichende", 81, ["10,00", "50,10"]],
  ])("behalten beim Öffnen und Speichern die %s Steuer des Satzes (%i Cent)", (_art, tax, position) => {
    const { positionen } = speichern(eingeben([{ betrag: "9,99", prozent: "50" }, { betrag: "-5,00" }]), "brutto");
    const beleg = { positionen: positionen.map((p) => ({ ...p, tax: 0 })), saetze: [{ taxRate: 1900, net: 419, tax, originalNet: null, originalTax: null }] };
    const geoeffnet = oeffnen(beleg);
    expect(sichtbar(geoeffnet)[0]).toEqual(position);
    const lautBeleg = Object.fromEntries(abweichendeSteuer(beleg.positionen, beleg.saetze, false, false).map((s) => [s.taxRate, formatDecimal(s.tax)]));
    expect(speichern(geoeffnet, "brutto", lautBeleg).saetze.map((s) => s.tax)).toEqual([tax]);
  });

  it.each<Zeile[][]>([
    [[{ betrag: "48,73", prozent: "48" }, { betrag: "-9,75" }]],
    [[{ betrag: "59,99", prozent: "70" }, { betrag: "-30,00" }, { betrag: "10,70", satz: 700 }]],
  ])("rechnen die Entnahme aus ihrem Anteil und lassen andere Sätze stehen (%j)", (zeilen) => {
    const { positionen, saetze } = speichern(eingeben(zeilen), "brutto");
    const alt = positionen.map((p) => (p.taxRate === 1900 ? { ...p, tax: 0 } : p));
    expect(sichtbar(oeffnen({ positionen: alt, saetze }))).toEqual(zeilen.map(({ betrag, prozent }) => (prozent ? [betrag, prozent] : [betrag])));
  });

  it("zufällige Entwürfe: jedes Brutto höchstens einen Cent daneben, die Steuer des Satzes bleibt und erscheint nicht als „laut Beleg“", () => {
    const zufall = zufallszahlen(1976);
    for (let lauf = 0; lauf < 400; lauf++) {
      const zeilen = Array.from({ length: 2 + zufall(6) }, (_, i) => ({
        betrag: formatDecimal((i % 2 ? -1 : 1) * (500 + zufall(20_000))),
        ...(zufall(2) ? { prozent: String(5 + zufall(90)) } : {}),
      }));
      const { positionen, saetze } = speichern(eingeben(zeilen), "brutto");
      const alt = positionen.map((p) => ({ ...p, tax: 0 }));
      const fall = JSON.stringify(zeilen);
      const geoeffnet = oeffnen({ positionen: alt, saetze }).filter((p) => p.parentKey === null);
      const daneben = geoeffnet.map((p, i) => Math.abs(parseEuro(p.betrag)! - parseEuro(zeilen[i]!.betrag)!));
      expect(Math.max(...daneben), fall).toBeLessThanOrEqual(1);
      expect(abweichendeSteuer(alt, saetze, false, false), fall).toEqual([]);
      expect(speichern(oeffnen({ positionen: alt, saetze }), "brutto").saetze, fall).toEqual(saetze);
    }
  });

  it("lassen Belege in Ruhe, deren Satz keine Steuer oder nur ein Vorzeichen hat", () => {
    const zeile = (net: number, taxRate: number): GespeichertePosition => ({
      category: "telefon",
      ownAccountId: null,
      description: "",
      taxRate,
      net,
      tax: 0,
      originalNet: null,
    });
    const satz = (net: number, taxRate: number): GespeicherterSatz => ({ taxRate, net, tax: 0, originalNet: null, originalTax: null });
    expect(sichtbar(oeffnen({ positionen: [zeile(5_000, 0), zeile(-2_000, 0)], saetze: [satz(3_000, 0)] }))).toEqual([["50,00"], ["-20,00"]]);
    expect(sichtbar(oeffnen({ positionen: [zeile(5_000, 1900), zeile(2_000, 1900)], saetze: [satz(7_000, 1900)] }))).toEqual([["50,00"], ["20,00"]]);
  });
});
