import { UserError } from "../../errors.ts";
import { abgegebeneGbrGewst, aktuelleGbrGewst, type GbrGewstWerte } from "../jahreserklaerung/index.ts";
import { csv, money } from "./csv.ts";

/** Für den Download der aktuelle Rechenstand, im Jahresarchiv vorrangig das vermerkte Werteblatt. */
function werteCsv(year: number, s: GbrGewstWerte) {
  const zeile = (name: string, betrag: number) => [year, name, money(betrag), null];
  return csv(
    ["Jahr", "Wert", "EUR", "Prozent"],
    [
      [year, "Hebesatz", null, money(s.hebesatz * 100)],
      zeile("Gewinn laut Anlage EÜR", s.gewinn),
      zeile("Sonderergebnis", s.sonderergebnis),
      zeile("Gewinn aus Gewerbebetrieb", s.gewinn + s.sonderergebnis),
      ...s.gruppen.flatMap((g) => [
        ...(g.ohneSonderverguetungen ? [zeile(`Herausgerechnete Sondervergütungen (${g.art})`, g.ohneSonderverguetungen)] : []),
        zeile(`Ausgaben (${g.art})`, g.brutto),
        zeile(`Finanzierungsanteil (${g.art})`, g.betrag),
      ]),
      zeile("Hinzurechnung", s.hinzurechnung),
      zeile("Kürzungen", s.kuerzungen),
      zeile("Gewerbeertrag vor Verlustabzug", s.ertragVorVerlust),
      zeile("Gewerbeverlust aus dem Vorjahr", s.verlustVorjahr),
      zeile("Verlustabzug", s.verlustabzug),
      zeile("Freibetrag", s.freibetrag),
      zeile("Gewerbeertrag nach Freibetrag", s.gewerbeertrag),
      zeile("Steuermessbetrag", s.messbetrag),
      zeile("Gewerbesteuer", s.gewst),
      zeile("Gewerbeverlust zum Jahresende", s.verlustvortrag),
    ],
  );
}

export async function gewerbesteuerCsv(year: number) {
  const blatt = await aktuelleGbrGewst(year);
  if (!blatt) throw new UserError("Für dieses Jahr gibt es kein Werteblatt der Gewerbesteuer einer gewerblichen GbR.");
  return { filename: `Gewerbesteuer-${year}.csv`, bytes: werteCsv(year, blatt) };
}

export async function gewerbesteuerArchiv(year: number) {
  const blatt = (await abgegebeneGbrGewst(year)) ?? (await aktuelleGbrGewst(year));
  return blatt ? { path: "steuer/gewerbesteuer.csv", content: werteCsv(year, blatt), compress: true } : null;
}
