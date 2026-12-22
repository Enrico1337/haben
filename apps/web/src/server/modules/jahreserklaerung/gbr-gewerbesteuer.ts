import {
  type Cents,
  GEWST_FREIBETRAG_PERSONENGESELLSCHAFT,
  gewerbesteuer,
  gewinnanteile,
  gewstAnteilProzent,
  gewstErklaerungsgruende,
  HOECHSTER_HEBESATZ,
  hinzurechnungAusEuer,
  inCents,
  inProzent,
  mindestHebesatz,
  sonderbetriebszinsen,
  sonderergebnisse,
  sonderverguetungenJeGruppe,
} from "@haben/core";
import { z } from "zod";
import { UserError } from "../../errors.ts";
import { euerMitZinskonten } from "../auswertungen/index.ts";
import { gbrGewerbesteuerGespeichert, gbrGewerbesteuerSpeichern } from "../koerperschaft/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { euerYear } from "./annual.ts";
import { gbrReport, type GbrReport } from "./gbr.ts";
import { listGbrSpecialItems } from "./gbr-sonderbetrieb.ts";

/*
 * Gewerbesteuer der gewerblichen GbR (#2542): Gewinn laut EÜR und Sonderergebnis der Gesellschafter (#2541; § 7 Satz 1
 * GewStG, § 15 Abs. 1 Satz 1 Nr. 2 EStG), Hinzurechnung aus den Ausgaben der EÜR und den Zinsen im Sonderbetrieb, Kürzungen
 * und Verlustvortrag wie eingetragen, Freibetrag für Personengesellschaften (§ 11 Abs. 1 Satz 3 Nr. 1 GewStG). Dazu der
 * Anteil jedes Gesellschafters am Messbetrag nach dem Verteilungsschlüssel des Jahres (§ 35 Abs. 2 Satz 2 EStG). Zahlungen
 * der GbR an Gesellschafter stehen in der GbR auf denselben Konten wie an Fremde (die Konten für Gesellschafter sind dort
 * nicht bebuchbar, #2650); was als Sondervergütung erfasst ist, nimmt die Hinzurechnung je Unterart aus ihrer Gruppe
 * (sonderverguetungenJeGruppe), denn es steht wieder im Gewinn (§ 15 Abs. 1 Satz 1 Nr. 2 EStG). Die Angaben
 * stehen je Jahr in corporate_tax_inputs unter „gbrGewerbesteuer“, wie die der GmbH (#2542: kein Grund für feste Spalten).
 */

const cents = inCents(z.number("Betrag fehlt.").int("Betrag in ganzen Cent.").min(0, "Betrag nicht negativ.").max(100_000_000_000, "Betrag zu groß."));

export const gbrGewerbesteuerAngabenSchema = z.object({
  hebesatz: inProzent(z.number("Hebesatz fehlt.").int("Hebesatz in ganzen Prozent.").max(HOECHSTER_HEBESATZ, "Hebesatz bitte prüfen.")),
  verlustvortrag: cents,
  kuerzungen: cents,
  /** Tatsächlich zu zahlende Gewerbesteuer laut Bescheid (§ 35 Abs. 2 Satz 1 EStG); null, solange keiner eingetragen ist */
  gewstBescheid: cents.nullable().default(null),
});

export type GbrGewerbesteuerAngaben = z.output<typeof gbrGewerbesteuerAngabenSchema>;

async function gewerblicheGbr(): Promise<boolean> {
  const company = await loadCompany();
  return company.rechtsform === "gbr" && company.einkunftsart === "gewerbe";
}

async function gespeichert(year: number): Promise<GbrGewerbesteuerAngaben | null> {
  const parsed = gbrGewerbesteuerAngabenSchema.safeParse(await gbrGewerbesteuerGespeichert(year));
  return parsed.success ? parsed.data : null;
}

export async function saveGbrGewerbesteuerAngaben(actor: string, year: number, input: z.input<typeof gbrGewerbesteuerAngabenSchema>): Promise<void> {
  const parsed = gbrGewerbesteuerAngabenSchema.safeParse(input);
  if (!parsed.success) throw new UserError(parsed.error.issues[0]?.message ?? "Eingabe ungültig.");
  if (!(await gewerblicheGbr())) throw new UserError("Die Gewerbesteuer rechnet Haben hier nur für eine gewerbliche GbR.");
  const mindest = mindestHebesatz(year);
  if (parsed.data.hebesatz < mindest) throw new UserError(`Der Hebesatz beträgt ${year} mindestens ${mindest} %.`);
  await gbrGewerbesteuerSpeichern(actor, year, parsed.data);
}

async function rechne(year: number, angaben: GbrGewerbesteuerAngaben, gewinn?: Cents) {
  const { kontenrahmen } = await loadCompany();
  const [{ euer, gebuehren, steuerzinsen }, gewinnJahr, posten] = await Promise.all([
    euerMitZinskonten(year),
    gewinn ?? euerYear(year).then((e) => e.gewinn),
    listGbrSpecialItems(year),
  ]);
  // Gewinn aus Gewerbebetrieb der Mitunternehmerschaft: Gesamthand und Sonderbetrieb aller Gesellschafter
  const sonderergebnis = [...sonderergebnisse(posten).values()].reduce((summe, e) => summe + e.ergebnis, 0);
  const hinzurechnungen = hinzurechnungAusEuer(
    kontenrahmen,
    year,
    euer.ausgaben,
    gebuehren,
    sonderbetriebszinsen(posten),
    sonderverguetungenJeGruppe(posten),
    steuerzinsen,
  );
  const g = gewerbesteuer(gewinnJahr + sonderergebnis, hinzurechnungen, angaben, GEWST_FREIBETRAG_PERSONENGESELLSCHAFT);
  return { gewinn: gewinnJahr, sonderergebnis, ...g, erklaerungsgruende: gewstErklaerungsgruende(g, angaben.verlustvortrag) };
}

/**
 * Angaben des Jahres: gespeichert, sonst aus dem Vorjahr fortgeschrieben (derselbe Hebesatz, mindestens der Mindesthebesatz,
 * der Verlustvortrag nach der Rechnung des Vorjahres, keine Kürzungen), sonst keine.
 */
async function angabenFor(year: number): Promise<{ angaben: GbrGewerbesteuerAngaben | null; gespeichert: boolean }> {
  const stored = await gespeichert(year);
  if (stored) return { angaben: stored, gespeichert: true };
  const vorjahr = await gespeichert(year - 1);
  if (!vorjahr) return { angaben: null, gespeichert: false };
  const v = await rechne(year - 1, vorjahr);
  const hebesatz = Math.max(vorjahr.hebesatz, mindestHebesatz(year));
  return { angaben: { hebesatz, verlustvortrag: v.verlustvortrag, kuerzungen: 0, gewstBescheid: null }, gespeichert: false };
}

/** Werteblatt der Gewerbesteuer und Anteile am Messbetrag je Gesellschafter; null, wenn das Unternehmen keine gewerbliche GbR ist */
export async function gbrGewerbesteuerJahr(year: number, gewinn: Cents, feststellung?: GbrReport) {
  if (!(await gewerblicheGbr())) return null;
  const { angaben, gespeichert: istGespeichert } = await angabenFor(year);
  if (!angaben) return { angaben: null, gespeichert: false, steuer: null, tatsaechlich: null, anteile: [] };
  const steuer = await rechne(year, angaben, gewinn);
  const report = feststellung ?? (await gbrReport(year, gewinn));
  // § 35 Abs. 2 Satz 1 EStG: festgestellt wird die tatsächlich zu zahlende Gewerbesteuer; ohne Bescheid die eigene Rechnung
  const tatsaechlich =
    angaben.gewstBescheid === null ? { betrag: steuer.gewst, laut: "rechnung" as const } : { betrag: angaben.gewstBescheid, laut: "bescheid" as const };
  return { angaben, gespeichert: istGespeichert, steuer, tatsaechlich, anteile: anteile(report, steuer.messbetrag, tatsaechlich.betrag) };
}

/**
 * § 35 Abs. 2 EStG: Anteil je Gesellschafter nach dem allgemeinen Gewinnverteilungsschlüssel, ohne Vorabgewinnanteile
 * (Satz 2), als Prozentsatz mit zwei Nachkommastellen (Satz 4). Daneben in Euro, mit dem Restcent wie
 * beim Gewinn, und die tatsächlich zu zahlende Gewerbesteuer (Satz 1): laut Bescheid, ohne Eintrag laut dieser Rechnung.
 */
function anteile(report: Awaited<ReturnType<typeof gbrReport>>, messbetrag: Cents, gewst: Cents) {
  if (report.gewichtSumme === 0) return [];
  const mit = report.rows.filter((r) => r.gewicht !== null);
  const gewichte = mit.map((r) => r.gewicht ?? 0);
  const mess = gewinnanteile(messbetrag, gewichte);
  const steuer = gewinnanteile(gewst, gewichte);
  return mit.map((r, i) => ({
    number: r.number,
    name: r.name,
    prozent: gewstAnteilProzent(gewichte[i] ?? 0, report.gewichtSumme),
    messbetrag: mess[i] ?? 0,
    gewst: steuer[i] ?? 0,
  }));
}

/** Die Feststellung verwendet ihren eigenen Schlüssel und Gewinn, auch beim Vermerk mit abweichendem EÜR-Betrag. */
export async function mitGewerbesteuer(report: GbrReport) {
  if (!report.gewichtSumme) return report;
  const g = await gbrGewerbesteuerJahr(report.year, report.gewinn, report);
  if (!g?.tatsaechlich || !g.steuer) return report;
  return { ...report, gewst: { laut: g.tatsaechlich.laut, messbetrag: g.steuer.messbetrag, betrag: g.tatsaechlich.betrag, anteile: g.anteile } };
}

/** Für die Fristen nur gespeicherte Angaben berücksichtigen. Ein Vorschlag ersetzt keinen Verlustfeststellungsbescheid. */
export async function gbrGewstPflicht(year: number) {
  const angaben = await gespeichert(year);
  if (!angaben) return null;
  if (angaben.verlustvortrag > 0) return true;
  return (await rechne(year, angaben)).erklaerungsgruende.length > 0;
}
