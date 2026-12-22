import { OHNE_SONDERBETRIEB } from "@haben/core";
import { describe, expect, it } from "vitest";
import type { GbrReport } from "../jahreserklaerung/index.ts";
import { csvKopfzeile, spaltenTyp } from "./beschreibung.ts";
import { gbrReportCsv } from "./gbr-csv.ts";

const decode = (report: GbrReport) => new TextDecoder().decode(gbrReportCsv(report));

describe("Feststellungs-CSV", () => {
  it("beschreibt alle Geldspalten in der index.xml als Zahlen mit zwei Nachkommastellen", () => {
    const bytes = gbrReportCsv({ year: 2025, gewinn: 0, gewichtSumme: 0, rows: [], ohneZuordnung: { einlagen: 0, entnahmen: 0 }, sonderergebnis: 0 });
    const geld = csvKopfzeile(bytes).filter((name) => name.endsWith(" EUR"));
    expect(geld).toHaveLength(7);
    for (const name of geld) expect(spaltenTyp("steuer/feststellung.csv", name)).toEqual({ art: "zahl", nachkommastellen: 2 });
  });

  it("bewahrt genaue Verhältniszahlen und maskiert Formeln in Namen", () => {
    const csv = decode({
      year: 2025,
      gewinn: -101,
      gewichtSumme: 3,
      rows: [
        {
          number: 1,
          name: '=HYPERLINK("Test")',
          gewicht: 1,
          gewinnanteil: -34,
          sonderbetrieb: OHNE_SONDERBETRIEB,
          gewinnGesamt: -34,
          einlagen: 20,
          entnahmen: 0,
        },
        { number: 2, name: "Testperson B", gewicht: 2, gewinnanteil: -67, sonderbetrieb: OHNE_SONDERBETRIEB, gewinnGesamt: -67, einlagen: 0, entnahmen: 0 },
      ],
      ohneZuordnung: { einlagen: 0, entnahmen: 10 },
      sonderergebnis: 0,
    });
    expect(csv).toContain(`2025;1;"'=HYPERLINK(""Test"")";1;3;-0,34;0,20;0,00;0,00;0,00;0,00;-0,34\r\n`);
    expect(csv).toContain("2025;2;Testperson B;2;3;-0,67;0,00;0,00;0,00;0,00;0,00;-0,67\r\n");
    expect(csv).toContain("2025;;Ohne Zuordnung;;;;0,00;0,10;;;;\r\n");
  });

  it("Sonderbetrieb je Gesellschafter (#2541), auch ohne Anteil im Jahr", () => {
    const csv = decode({
      year: 2025,
      gewinn: 1_000,
      gewichtSumme: 1,
      rows: [
        {
          number: 1,
          name: "Testperson A",
          gewicht: 1,
          gewinnanteil: 1_000,
          sonderbetrieb: { einnahmen: 50, ausgaben: 30, verguetungen: 200, ergebnis: 220 },
          gewinnGesamt: 1_220,
          einlagen: 0,
          entnahmen: 0,
        },
        {
          number: 2,
          name: "Testperson B",
          gewicht: null,
          gewinnanteil: null,
          sonderbetrieb: { einnahmen: 0, ausgaben: 10, verguetungen: 0, ergebnis: -10 },
          gewinnGesamt: -10,
          einlagen: 0,
          entnahmen: 0,
        },
        {
          number: 3,
          name: "Testperson C",
          gewicht: null,
          gewinnanteil: null,
          sonderbetrieb: OHNE_SONDERBETRIEB,
          gewinnGesamt: null,
          einlagen: 0,
          entnahmen: 0,
        },
      ],
      ohneZuordnung: { einlagen: 0, entnahmen: 0 },
      sonderergebnis: 210,
    });
    expect(csv).toContain(
      "Gewinnanteil EUR;Einlagen EUR;Entnahmen EUR;Sondervergütungen EUR;Sonderbetriebseinnahmen EUR;Sonderbetriebsausgaben EUR;Gewinnanteil gesamt EUR\r\n",
    );
    expect(csv).toContain("2025;1;Testperson A;1;1;10,00;0,00;0,00;2,00;0,50;0,30;12,20\r\n");
    expect(csv).toContain("2025;2;Testperson B;;;;0,00;0,00;0,00;0,00;0,10;-0,10\r\n");
    expect(csv).not.toContain("Testperson C");
  });

  it("ein Vermerk von vor #2541 ohne Sonderbetrieb: auch der Gesamtanteil bleibt unbekannt", () => {
    const alt = {
      year: 2024,
      gewinn: 100,
      gewichtSumme: 1,
      rows: [{ number: 1, name: "Testperson A", gewicht: 1, gewinnanteil: 100, einlagen: 0, entnahmen: 0 }],
      ohneZuordnung: { einlagen: 0, entnahmen: 0 },
    } as unknown as GbrReport;
    expect(decode(alt)).toContain("2024;1;Testperson A;1;1;1,00;0,00;0,00;;;;\r\n");
  });
});
