import type { GbrReport } from "../jahreserklaerung/index.ts";
import { csv, money, type CsvValue } from "./csv.ts";

/**
 * Feststellung als CSV; ein Vermerk von vor #2541 hält keinen Sonderbetrieb fest, die vier Spalten bleiben dann leer. Die
 * Spalten des Sonderbetriebs stehen hinten, damit eine Weiterverarbeitung der bisherigen Spalten nach Position weiter passt.
 */
export function gbrReportCsv(report: GbrReport): Uint8Array {
  const gewst = report.gewst;
  const spalten = gewst
    ? ["Messbetrag gesamt EUR", "Anteil am Messbetrag Prozent", "Messbetrag EUR", "Gewerbesteuer gesamt EUR", "Gewerbesteuer EUR", "Grundlage"]
    : [];
  function steuerwerte(number?: number) {
    if (!gewst) return [];
    const a = gewst.anteile.find((p) => p.number === number);
    if (!a) return spalten.map(() => null);
    return [
      money(gewst.messbetrag),
      money(a.prozent),
      money(a.messbetrag),
      money(gewst.betrag),
      money(a.gewst),
      gewst.laut === "bescheid" ? "Bescheid" : "Rechnung",
    ];
  }
  const rows: CsvValue[][] = report.rows.flatMap((row) => {
    const sonder: Partial<typeof row.sonderbetrieb> = row.sonderbetrieb ?? {};
    if (row.gewicht === null && row.gewinnGesamt == null && row.einlagen === 0 && row.entnahmen === 0) return [];
    return [
      [
        report.year,
        row.number,
        row.name,
        row.gewicht,
        row.gewicht === null ? null : report.gewichtSumme,
        money(row.gewinnanteil),
        money(row.einlagen),
        money(row.entnahmen),
        money(sonder.verguetungen),
        money(sonder.einnahmen),
        money(sonder.ausgaben),
        money(row.gewinnGesamt),
        ...steuerwerte(row.number),
      ],
    ];
  });
  const { einlagen, entnahmen } = report.ohneZuordnung;
  if (einlagen !== 0 || entnahmen !== 0)
    rows.push([report.year, null, "Ohne Zuordnung", null, null, null, money(einlagen), money(entnahmen), null, null, null, null, ...steuerwerte()]);
  return csv(
    [
      "Jahr",
      "Beteiligtennummer",
      "Name",
      "Anteil Zähler",
      "Anteil Nenner",
      "Gewinnanteil EUR",
      "Einlagen EUR",
      "Entnahmen EUR",
      "Sondervergütungen EUR",
      "Sonderbetriebseinnahmen EUR",
      "Sonderbetriebsausgaben EUR",
      "Gewinnanteil gesamt EUR",
      ...spalten,
    ],
    rows,
  );
}
