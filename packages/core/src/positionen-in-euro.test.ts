import { describe, expect, it } from "vitest";
import { positionenInEuro, verteileSteuerLautBeleg } from "./positionen-in-euro.ts";

const zeile = (position: number, category: string, originalNet: number, parentId: number | null = null) => ({
  position,
  category,
  originalNet,
  parentId,
  taxRate: 1900,
  net: 0,
  tax: 0,
  description: "",
  ownAccountId: null,
});
const satz = (net: number, tax: number, originalNet: number, originalTax: number) => ({
  net,
  tax,
  originalNet,
  originalTax,
  taxRate: 1900,
  vorsteuerAnteil: null,
});

describe("Eurobeträge der Entnahme bei einem späteren Kurs", () => {
  it.each([1, -1])("rechnet einen festen Privatbetrag über sein Brutto um (Vorzeichen %i)", (v) => {
    const neu = positionenInEuro([zeile(1, "telefon", v * 8766), zeile(2, "privatentnahme", v * 1234, 1)], [satz(v * 8000, v * 1520, v * 10000, v * 1900)]);
    // 14,68 von 119,00 USD brutto entsprechen 11,74 € brutto und 1,88 € Steuer.
    expect(neu.map(({ net, tax }) => [net, tax])).toEqual([
      [v * 7014, v * 1332],
      [v * 986, v * 188],
    ]);
  });

  it("verwendet bei mehrdeutigem Netto den gespeicherten Flächenschlüssel", () => {
    const miete = zeile(1, "miete", 379);
    const entnahme = { ...zeile(2, "privatentnahme", 252, 1), allocation: { kind: "area", business: 60_100, total: 100_000 } as const };
    const neu = positionenInEuro([miete, entnahme], [satz(574, 109, 631, 120)]);
    // 39,90 % und 40 % ergeben dieselben USD-Cent. Die Fläche entscheidet hier für 39,90 % von 1,09 € Steuer.
    expect(neu.map(({ net, tax }) => [net, tax])).toEqual([
      [344, 66],
      [230, 43],
    ]);
  });

  it("verteilt eine Entnahme ohne Verweis auch bei erkennbarem Prozentsatz nach Netto", () => {
    const neu = positionenInEuro([zeile(1, "telefon", 379), zeile(2, "privatentnahme", 252)], [satz(574, 109, 631, 120)]);
    expect(neu.map(({ net, tax, parentId }) => [net, tax, parentId])).toEqual([
      [345, 66, null],
      [229, 43, null],
    ]);
  });

  it("rundet zwei verknüpfte Entnahmen desselben Satzes einmal aus der Summe (#3035)", () => {
    const achtel = { kind: "area", business: 12_000, total: 64_000 } as const;
    const neu = positionenInEuro(
      [
        zeile(1, "miete", 1_015),
        { ...zeile(2, "privatentnahme", 981, 1), allocation: achtel },
        zeile(3, "miete", 1_015),
        { ...zeile(4, "privatentnahme", 981, 3), allocation: achtel },
      ],
      [satz(2_030, 386, 2_416, 459)],
    );
    // Beide Mieten zusammen 2.416 Cent brutto, davon 81,25 % privat: 1.963 Cent, je 981,5. Über die Summe trägt die erste
    // Entnahme den halben Cent (982), die zweite 981; je Position geteilt hätten beide 982.
    const entnahmen = neu.filter((p) => p.category === "privatentnahme");
    expect(entnahmen.map((p) => p.net + p.tax)).toEqual([982, 981]);
    // Das Netto der Ausgangspositionen folgt der Entnahme: 1.015 − 825 und 1.015 − 824
    expect(neu.filter((p) => p.category === "miete").map((p) => p.net)).toEqual([190, 191]);
  });

  it("bezieht einen Privatanteil nur auf seine Ausgangsposition desselben Satzes", () => {
    const neu = positionenInEuro([zeile(1, "telefon", 301), zeile(2, "internet", 502), zeile(3, "privatentnahme", 201, 1)], [satz(912, 172, 1004, 190)]);
    expect(neu.map(({ net, tax }) => [net, tax])).toEqual([
      [273, 52],
      [456, 86],
      [183, 34],
    ]);
  });
});

describe("Steuer laut Beleg bei Plus und Minus im selben Satz (#3608)", () => {
  const zeilen = (...netto: number[]) => netto.map((net, i) => ({ net, platz: i + 1 }));

  it("gibt jeder Zeile die Steuer ihres Nettos statt eines Vielfachen davon", () => {
    // 59,99 und −59,00 USD brutto: Nach Netto trüge die erste Zeile 50,41 × 0,16 / 0,83 = 9,72 USD
    expect(verteileSteuerLautBeleg(16, zeilen(5_041, -4_958), 1900)).toEqual([958, -942]);
    expect(verteileSteuerLautBeleg(0, zeilen(10_000, -10_000), 1900)).toEqual([1_900, -1_900]);
  });

  it("lässt jede Zeile ohne Steuer, wenn der Beleg keine ausweist", () => {
    expect(verteileSteuerLautBeleg(0, zeilen(10_000, -5_000), 1900)).toEqual([0, 0]);
  });

  it("lässt auch in Euro jede Position ohne Steuer, neben einer Privatentnahme ebenso", () => {
    // 100,00 USD mit 70 % privat und −50,00 USD zum Kurs 1
    const position = (category: string, originalNet: number, parentId: number | null = null) => ({ category, taxRate: 1900, net: 0, originalNet, parentId });
    const euro = positionenInEuro(
      [position("software", 3_000), position("privatentnahme", 7_000, 1), position("software", -5_000)],
      [{ taxRate: 1900, net: 5_000, tax: 0, originalTax: 0 }],
    );
    expect(euro.map((p) => [p.net, p.tax])).toEqual([
      [3_000, 0],
      [7_000, 0],
      [-5_000, 0],
    ]);
  });

  it("verteilt bei einem Vorzeichen weiter nach Netto, den Rest an die größte Zeile", () => {
    expect(verteileSteuerLautBeleg(120, zeilen(379, 252), 1900)).toEqual([73, 47]);
    expect(verteileSteuerLautBeleg(-120, zeilen(-379, -252), 1900)).toEqual([-73, -47]);
    expect(verteileSteuerLautBeleg(0, zeilen(0, 0), 1900)).toBeNull();
  });

  it("behält den privaten Anteil, wenn der Beleg keine Steuer nennt (§ 13b)", () => {
    const paar = [zeile(1, "software", 6_000), zeile(2, "privatentnahme", 4_000, 1)];
    const ohneSteuer = (originalNet: number) => ({ ...satz(originalNet, 0, originalNet, 0), originalTax: null });
    const entnahme = positionenInEuro([...paar, zeile(3, "software", -5_000)], [ohneSteuer(5_000)])[1]!;
    // Wie ohne die Minus-Position: 40 % von 100,00 € netto
    expect(positionenInEuro(paar, [ohneSteuer(10_000)])[1]!.net).toBe(4_000);
    expect(entnahme.net).toBe(4_000);
  });
});
