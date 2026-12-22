import { OHNE_SONDERBETRIEB, formatEuro } from "@haben/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Anteile } from "./-gbr.tsx";

// Der Abschnitt holt Server-Funktionen; hier zählt nur die Tabelle
vi.mock("../../../server/functions/gbr.ts", () => ({
  getGbrReportCsv: vi.fn(),
  saveGbrPartnerFn: vi.fn(),
  saveGbrSharesFn: vi.fn(),
  saveGbrSpecialItemFn: vi.fn(),
  deleteGbrSpecialItemFn: vi.fn(),
}));

/* Tabelle der Feststellung mit Sonderbetrieb (#2541): Spalten und Summenzeile nur mit Posten, Summe = Gewinn + Sonderergebnis */

type Report = Parameters<typeof Anteile>[0]["report"];
type Zeile = Report["rows"][number];

const zeile = (number: number, gewinnanteil: number | null, sonder: Partial<Zeile["sonderbetrieb"]> = {}): Zeile => {
  const sonderbetrieb = { ...OHNE_SONDERBETRIEB, ...sonder };
  const mitSonder = sonderbetrieb.verguetungen + sonderbetrieb.einnahmen + sonderbetrieb.ausgaben > 0;
  return {
    number,
    name: `Testperson ${number}`,
    gewicht: gewinnanteil === null ? null : 1,
    gewinnanteil,
    sonderbetrieb,
    gewinnGesamt: gewinnanteil === null && !mitSonder ? null : (gewinnanteil ?? 0) + sonderbetrieb.ergebnis,
    einlagen: 0,
    entnahmen: 0,
  };
};

const report = (rows: Zeile[], gewinn: number, posten: number): Report => ({
  year: 2025,
  gewinn,
  gewichtSumme: rows.filter((row) => row.gewicht !== null).length,
  rows,
  ohneZuordnung: { einlagen: 0, entnahmen: 0 },
  sonderergebnis: rows.reduce((summe, row) => summe + row.sonderbetrieb.ergebnis, 0),
  sonderposten: Array.from({ length: posten }, () => ({})) as unknown as Report["sonderposten"],
  abgegeben: null,
  abweichungen: [],
});

/** Zellen je Zeile, ohne Markup */
const zeilen = (r: Report) =>
  [...renderToStaticMarkup(createElement(Anteile, { report: r })).matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map((tr) =>
    [...(tr[1] ?? "").matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/g)].map((zelle) => (zelle[1] ?? "").replace(/<[^>]+>/g, "")),
  );

describe("Feststellung der GbR: Tabelle mit Sonderbetrieb", () => {
  const rows = [
    zeile(1, 500_000, { verguetungen: 120_000, ergebnis: 120_000 }),
    zeile(2, 500_000),
    zeile(3, null, { ausgaben: 5_000, ergebnis: -5_000 }),
    zeile(4, null),
  ];

  it("zeigt Sonderergebnis und Gewinnanteil gesamt je Gesellschafter, auch ohne Anteil; Summe ist Gewinn plus Sonderergebnis", () => {
    expect(zeilen(report(rows, 1_000_000, 2))).toEqual([
      ["Nr.", "Gesellschafter", "Anteil", "Gewinnanteil", "Sonderergebnis", "Gewinnanteil gesamt", "Einlagen", "Entnahmen"],
      ["1", "Testperson 1", "1/2", formatEuro(500_000), formatEuro(120_000), formatEuro(620_000), formatEuro(0), formatEuro(0)],
      ["2", "Testperson 2", "1/2", formatEuro(500_000), formatEuro(0), formatEuro(500_000), formatEuro(0), formatEuro(0)],
      ["3", "Testperson 3", "–", "–", formatEuro(-5_000), formatEuro(-5_000), formatEuro(0), formatEuro(0)],
      ["", "Summe", "–", formatEuro(1_000_000), formatEuro(115_000), formatEuro(1_115_000), formatEuro(0), formatEuro(0)],
    ]);
  });

  it("ohne Posten im Jahr: keine Spalten zum Sonderbetrieb, keine Summenzeile", () => {
    expect(zeilen(report([zeile(1, 500_000), zeile(2, 500_000), zeile(4, null)], 1_000_000, 0))).toEqual([
      ["Nr.", "Gesellschafter", "Anteil", "Gewinnanteil", "Einlagen", "Entnahmen"],
      ["1", "Testperson 1", "1/2", formatEuro(500_000), formatEuro(0), formatEuro(0)],
      ["2", "Testperson 2", "1/2", formatEuro(500_000), formatEuro(0), formatEuro(0)],
    ]);
  });
});
