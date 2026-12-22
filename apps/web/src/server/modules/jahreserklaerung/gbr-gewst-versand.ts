import { inCents } from "@haben/core";
import { buildGewStXml, type ElsterClient } from "@haben/elster";
import { z } from "zod";
import { UserError } from "../../errors.ts";
import { uebermitteln } from "../elster/index.ts";
import { loadCompany, missingAnnualFields } from "../stammdaten/index.ts";
import { protokolliereErklaerung, submissions } from "./abgaben.ts";
import { euerYear } from "./annual.ts";
import { companyDataIssues, yearIssues } from "./erklaerung-hinweise.ts";
import { gewstAufwand, jahresangaben } from "./erklaerung-xml.ts";
import { euerIssues } from "./euer-hinweise.ts";
import { gbrGewerbesteuerJahr } from "./gbr-gewerbesteuer.ts";
import { gewstStand, werteblatt } from "./gbr-gewst-abgabe.ts";

// Die Zahlen des Werteblatts kommen ausschließlich aus der Buchhaltung. Die Angaben zum Hauptvordruck
// ergänzt die Person vor der Abgabe. Eine pauschale Kürzung darf nie still zur Grundsteuer werden.
export const gbrGewstVersandSchema = z.object({
  stand: z.string().length(64),
  rechtsform: z.enum(["gbr", "egbr"]),
  nurHauptvordruck: z.literal(true),
  nurGrundsteuer: z.boolean(),
  rechteBeschraenktStpfl: inCents(z.number().int().min(0).max(100_000_000_000)).nullable(),
});

type Versand = z.output<typeof gbrGewstVersandSchema>;
type Optionen = {
  kind: "validate" | "test" | "send";
  today: string;
  herstellerId?: string;
  pin?: string;
  angaben: z.input<typeof gbrGewstVersandSchema>;
};

async function datenFuerVersand(year: number, today: string, angaben: Versand) {
  const firma = await loadCompany();
  if (firma.rechtsform !== "gbr" || firma.einkunftsart !== "gewerbe") throw new UserError("Die Erklärung gibt es hier nur für eine gewerbliche GbR.");
  const [euer, bisher] = await Promise.all([euerYear(year), submissions(year)]);
  const abgaben = bisher.filter((h) => h.ok && (h.kind === "send" || h.kind === "vermerk"));
  if (abgaben.some((h) => h.form === "gewst")) throw new UserError("Die Gewerbesteuererklärung ist schon abgegeben. Eine Berichtigung geht über Mein ELSTER.");
  const vermerk = abgaben.find((h) => h.form === "euer" && h.kind === "vermerk");
  if (vermerk?.amount != null && vermerk.amount !== euer.gewinn)
    throw new UserError("Der vermerkte Gewinn der Anlage EÜR weicht von der Rechnung in Haben ab. Prüfe den Gewinn und gib die Erklärung in Mein ELSTER ab.");
  const jahr = await gbrGewerbesteuerJahr(year, euer.gewinn);
  const blatt = werteblatt(jahr);
  if (!jahr?.gespeichert || !jahr.steuer || !blatt) throw new UserError("Speichere zuerst die Angaben zur Gewerbesteuer für dieses Jahr.");
  const fehler = [
    ...yearIssues(year, today),
    ...companyDataIssues(firma, missingAnnualFields(firma)),
    // § 25 Abs. 1 Nr. 6 GewStDV: Ein festgestellter Gewerbeverlust löst auch ohne laufende Einnahmen die Erklärungspflicht aus.
    ...euerIssues(euer, { vermerkt: Boolean(vermerk), gewstMitWerten: blatt.sonderergebnis !== 0 || blatt.verlustVorjahr > 0 }),
  ].filter((i) => i.tone === "fehler");
  if (fehler.length) throw new UserError(fehler.map((i) => i.text).join(" "));
  if (angaben.stand !== gewstStand(year, firma, blatt))
    throw new UserError("Das Werteblatt oder die Firmendaten haben sich geändert. Lade die Seite neu und prüfe die Angaben.");
  if (blatt.kuerzungen && (year !== 2025 || !angaben.nurGrundsteuer))
    throw new UserError("Nur die als Betriebsausgabe erfasste Grundsteuer für 2025 lässt sich hier als Kürzung übermitteln. Nutze sonst Mein ELSTER.");
  const h = gewstAufwand(jahr.steuer.hinzurechnungen);
  const rechte = angaben.rechteBeschraenktStpfl;
  if ((h.rechte > 0 && rechte === null) || (rechte ?? 0) > h.rechte)
    throw new UserError("Trag den Anteil für beschränkt Steuerpflichtige ein, höchstens die gesamten Aufwendungen für Rechte.");
  return { firma, blatt, h };
}

/** Wie beim Vermerk sperrt das Gateway nach Formular und Jahr. Unter der Sperre dasselbe XML prüfen und senden. */
export function submitGbrGewst(actor: string, year: number, client: ElsterClient, options: Optionen) {
  return uebermitteln<Record<string, unknown>>(client, {
    sperre: `haben.jahreserklaerung.gewst.${year}`,
    vorgang: options.kind,
    herstellerId: options.herstellerId,
    pin: options.pin,
    vorbereiten: async ({ test, herstellerId }) => {
      const angaben = gbrGewstVersandSchema.parse(options.angaben);
      const { firma, blatt, h } = await datenFuerVersand(year, options.today, angaben);
      const xml = buildGewStXml({
        ...jahresangaben(year, firma, test, herstellerId),
        rechtsform: angaben.rechtsform,
        gegenstand: firma.taetigkeit,
        betriebsstaette: { plz: firma.plz, ort: firma.ort },
        gewinn: blatt.gewinn + blatt.sonderergebnis,
        hinzurechnungen: h,
        rechteBeschraenktStpfl: angaben.rechteBeschraenktStpfl ?? 0,
        grundsteuer: blatt.kuerzungen,
        verlustvortrag: blatt.verlustVorjahr,
      });
      const daten = { gbrGewerbesteuer: blatt, angaben };
      if (options.kind !== "validate") {
        const pruefung = await client.validate(xml);
        await protokolliereErklaerung(actor, "gewst", year, "validate", pruefung, xml, daten);
        if (!pruefung.ok) throw new UserError(`Prüfung fehlgeschlagen. ${pruefung.message}`);
        // Die Sperre verhindert eine zweite Abgabe, aber keine Buchung während der Prüfung.
        // Vor der Signatur den Stand erneut abgleichen und nur das bereits geprüfte XML weitergeben.
        await datenFuerVersand(year, options.today, angaben);
      }
      return { xml, daten };
    },
    protokollieren: (result, xml, daten) => protokolliereErklaerung(actor, "gewst", year, options.kind, result, xml, daten),
  });
}
