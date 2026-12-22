import { UserError } from "../../errors.ts";
import { euerYear, gbrReport, mitGewerbesteuer } from "../jahreserklaerung/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { gbrReportCsv } from "./gbr-csv.ts";

/** Die CSV der Feststellung zum Herunterladen: nur in der GbR und erst mit Verteilungsschlüssel des Jahres */
export async function feststellungCsv(year: number): Promise<{ filename: string; bytes: Uint8Array }> {
  if ((await loadCompany()).rechtsform !== "gbr") throw new UserError("Diesen Bericht gibt es nur für die GbR.");
  const report = await gbrReport(year, (await euerYear(year)).gewinn);
  if (report.gewichtSumme === 0) throw new UserError("Erfasse zuerst den Verteilungsschlüssel für das Jahr.");
  return { filename: `Feststellung-${year}.csv`, bytes: gbrReportCsv(await mitGewerbesteuer(report)) };
}
