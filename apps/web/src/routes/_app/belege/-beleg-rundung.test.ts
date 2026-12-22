import { formatDecimal } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import { betraegeDerEingabe, positionenDerEingabe } from "../../../server/modules/belege/beleg-eingabe.ts";
import { positionInputSchema } from "../../../server/modules/belege/splits.ts";
import { positionenAusDetail } from "./-beleg-laden.ts";
import { neuerAnteil } from "./-beleg-privatanteil.ts";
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

vi.mock("../../../server/db/index.ts", () => ({ db: {}, schema: {} }));

function wiederOeffnen(positionen: PositionState[], basis: Basis = "brutto") {
  const amounts = saetzeDerPositionen(positionen, {}, basis)!.map((s) => ({ ...s, originalNet: null, originalTax: null, vorsteuerAnteil: null }));
  const eingabe = {
    currency: "EUR",
    amounts,
    positions: positionInputSchema.array().parse(positionenFuerSpeichern(positionen, basis)),
  };
  const euro = betraegeDerEingabe(eingabe);
  return positionenAusDetail(positionenDerEingabe(eingabe, euro), euro, false, "brutto").map((p) => p.betrag);
}

describe("Steuer je Position beim Speichern und Öffnen", () => {
  it.each([
    ["14,87", "42,25"],
    ["42,25", "14,87"],
    ["9,98", "9,99"],
    ["9,99", "9,98"],
  ])("bewahrt direkte Bruttoeingabe %s und %s", (a, b) => {
    const positionen = [a, b].map((betrag) => aenderePosition(neuePosition([], 1900), { category: "buero", betrag }, "brutto"));
    expect(wiederOeffnen(positionen)).toEqual([a, b]);
  });

  it.each(["42,25", "-42,25"])("behält den Betrag %s mit abgespaltenem Privatanteil", (betrag) => {
    const erste = aenderePosition(neuePosition([], 1900), { category: "telefon", betrag }, "brutto");
    const zweite = aenderePosition(neuePosition([], 1900), { category: "buero", betrag: betrag.startsWith("-") ? "-14,87" : "14,87" }, "brutto");
    const anteil = neuerAnteil(erste.key, nextPositionKey(), "50", 1900);
    expect(wiederOeffnen([erste, anteil, zweite])).toEqual([erste.betrag, "", zweite.betrag]);
  });

  it("verteilt im Formular und auf dem Server für Rechnungen und Gutschriften denselben Rundungscent", () => {
    let seed = 2859;
    const zufall = (limit: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % limit;
    };
    for (let lauf = 0; lauf < 150; lauf++) {
      const basis = lauf % 4 < 2 ? "netto" : "brutto";
      const positionen = Array.from({ length: 2 + zufall(18) }, () =>
        aenderePosition(
          neuePosition([], zufall(3) ? 1900 : 700),
          { category: "buero", betrag: formatDecimal((lauf % 2 ? -1 : 1) * (1 + zufall(50000))) },
          basis,
        ),
      );
      const brutto = basis === "netto" ? wechsleBasis(positionen, "brutto") : positionen;
      expect(wiederOeffnen(positionen, basis)).toEqual(brutto.map((p) => p.betrag));
      if (basis === "netto") expect(wiederOeffnen(brutto)).toEqual(brutto.map((p) => p.betrag));
    }
  });
});

it("behält bei gemischten Vorzeichen mit Entnahme die eingegebenen Beträge (#3608)", () => {
  const positionen = [
    ["buero", "11,90"],
    ["software", "-11,90"],
    ["privatentnahme", "1,19"],
  ] as const;
  const zeilen = positionen.map(([category, betrag]) => aenderePosition(neuePosition([], 1900), { category, betrag }, "brutto"));
  expect(wiederOeffnen(zeilen)).toEqual(["11,90", "-11,90", "1,19"]);
});
