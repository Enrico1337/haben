import { formatEuro } from "@haben/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Werteblatt } from "./-gbr-gewerbesteuer.tsx";

vi.mock("../../../server/functions/gbr.ts", () => ({ saveGbrGewerbesteuerFn: vi.fn(), getGbrGewstCsv: vi.fn() }));
vi.mock("../../../server/functions/annual.ts", () => ({ fileAnnualElsewhere: vi.fn() }));
vi.mock("../../../server/functions/eric.ts", () => ({ getElsterAuftrag: vi.fn() }));

/* Werteblatt der Gewerbesteuer der GbR (#2542): Das Sonderergebnis der Gesellschafter steht als eigene Zeile, wenn es eines gibt */

type Steuer = Parameters<typeof Werteblatt>[0]["s"];

const steuer = (sonderergebnis: number): Steuer => ({
  gewinn: 5_850_000,
  sonderergebnis,
  hinzurechnungen: [],
  hinzurechnung: 0,
  kuerzungen: 0,
  ertragVorVerlust: 5_850_000 + sonderergebnis,
  verlustabzug: 0,
  gewerbeertrag: 0,
  freibetrag: 0,
  messbetrag: 0,
  gewst: 0,
  verlustvortrag: 0,
  erklaerungsgruende: [],
});

/** Beschriftung und Betrag je Zeile, ohne Markup */
const zeilen = (s: Steuer) =>
  [...renderToStaticMarkup(createElement(Werteblatt, { year: 2025, s, hebesatz: 400 })).matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map((tr) =>
    [...(tr[1] ?? "").matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/g)].map((zelle) => (zelle[1] ?? "").replace(/<[^>]+>/g, "")),
  );

describe("Gewerbesteuer der GbR: Werteblatt", () => {
  it("nennt das Sonderergebnis der Gesellschafter nach dem Gewinn laut Anlage EÜR", () => {
    expect(zeilen(steuer(-23_800_000)).slice(0, 2)).toEqual([
      ["Gewinn laut Anlage EÜR", formatEuro(5_850_000)],
      ["+ Sonderergebnis der Gesellschafter (Sonderbetrieb)", formatEuro(-23_800_000)],
    ]);
  });

  it("ohne Sonderbetrieb keine Zeile dafür", () => {
    expect(zeilen(steuer(0)).map(([label]) => label)).not.toContain("+ Sonderergebnis der Gesellschafter (Sonderbetrieb)");
  });
});
