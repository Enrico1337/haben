import { formatEuro, gewinnermittlungImJahr, isKapitalgesellschaft, kalenderjahr, kalenderjahrZeitraum, type Cents, inCents } from "@haben/core";
import { ERSTES_ERKLAERUNGSJAHR, transferticketProblem } from "@haben/elster";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { sniff } from "../../storage.ts";
import { today } from "../../today.ts";
import { UST_ZAHLUNGEN_BETRIEBE, ustZahlungenZumEinfrieren, ZEHN_TAGE_REGEL, zehnTageKennzeichen } from "../auswertungen/index.ts";
import { MAX_DOCUMENT_SIZE } from "../belege/index.ts";
import { underSendLock } from "../elster/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { AnnualError, annualOverview } from "./annual.ts";
import { mitGewerbesteuer } from "./gbr-gewerbesteuer.ts";
import { gbrGewstFesthalten } from "./gbr-gewst-abgabe.ts";
import { feststellungFestschreiben } from "./gbr.ts";
import { gerechneteZahlen } from "./gerechnete-zahlen.ts";

/*
 * Abgabe vermerken: Eine Jahreserklärung (Umsatzsteuererklärung oder Anlage EÜR, Gewerbesteuer der gewerblichen GbR,
 * bei GmbH und UG Körperschaft- und Gewerbesteuererklärung), die außerhalb von Haben abgegeben wurde (WISO, Accountable, ELSTER-Portal,
 * Steuerberatung über DATEV), wird mit Tag der Abgabe, Transferticket,
 * Betrag und Übermittlungsprotokoll an der Erklärung festgehalten. Die Frist ist damit erledigt; der Vorgang steht im
 * Verlauf und im Jahresüberblick. Das Gegenstück für die Voranmeldung ist umsatzsteuer/vermerk.ts.
 */

/**
 * Alle Jahreserklärungen lassen sich außerhalb von Haben abgeben (#1073, bei GmbH und UG #2174). Für die
 * Umsatzsteuererklärung und die Anlage EÜR vergleicht der Vermerk den Betrag gegen den aus den Buchungen gerechneten Wert;
 * die Vermerke der Körperschaft- und Gewerbesteuer tragen keinen Betrag. Die Einkommensteuererklärung vermerkt Haben seit
 * #2739 nicht mehr; ältere Vermerke mit form = 'est' bleiben im Verlauf stehen.
 */
export type VermerkForm = "euer" | "ust" | "kst" | "gewst";

/** Erklärungen, deren Übermittlungsprotokoll keinen Steuerbetrag nennt: Er entsteht erst mit dem Bescheid (#1073) */
const mitBetrag = (form: VermerkForm): form is "ust" | "euer" => form === "ust" || form === "euer";

/** Bei Kapitalgesellschaften folgen beide Erklärungen dem Abschluss. Die gewerbliche GbR rechnet aus der EÜR. */
const nachAbschluss = (form: VermerkForm, gbrGewst: boolean) => form === "kst" || (form === "gewst" && !gbrGewst);

export interface JahresvermerkInput {
  /** Tag der Abgabe laut Übermittlungsprotokoll, JJJJ-MM-TT */
  filedOn: string;
  transferTicket: string;
  /**
   * Betrag der Erklärung in Cent: Abschlusszahlung bzw. Erstattung (USt) oder Gewinn (EÜR). Bei Körperschaft- und
   * Gewerbesteuer bleibt er leer: Das Übermittlungsprotokoll nennt keinen Steuerbetrag (#1073), und eine Schätzung gehört nicht in
   * einen Vermerk, der die Abgabe belegt.
   */
  amount?: Cents;
  /** Warum außerhalb von Haben abgegeben wurde */
  note: string;
  /** Abweichung zum gerechneten Wert ausdrücklich bestätigt; ohne sie wird ein abweichender Betrag abgelehnt */
  abweichungBestaetigt?: boolean;
  /** Übermittlungsprotokoll (PDF), optional; den Dateinamen der Auslieferung baut loadAnnualProtocol */
  file?: { bytes: Uint8Array };
}

/** Betrag in Cent; die Grenze hält einen Tippfehler davon ab, den Jahresüberblick zu sprengen */
export const vermerkBetrag = inCents(z.number().int().min(-1_000_000_000_00).max(1_000_000_000_00));

/**
 * Die Feldregeln des Vermerks an einer Stelle: Der Validator der Server-Funktion (functions/annual.ts) und das Modul
 * prüfen damit gleich, samt der Meldungen, die die Oberfläche anzeigt.
 */
export const vermerkFelder = {
  filedOn: z.iso.date("Bitte den Tag der Abgabe angeben."),
  transferTicket: z.string().trim().min(10, "Bitte das Transferticket aus dem Übermittlungsprotokoll angeben.").max(64, "Das Transferticket ist zu lang."),
  /** Bei Körperschaft- und Gewerbesteuer bleibt der Betrag leer (#1073) */
  amount: vermerkBetrag.optional(),
  note: z.string().trim().min(10, "Bitte kurz begründen, warum außerhalb von Haben abgegeben wurde.").max(2000, "Die Begründung ist zu lang."),
};

export const vermerkSchema = z.object({
  ...vermerkFelder,
  abweichungBestaetigt: z.boolean().optional(),
  file: z.object({ bytes: z.instanceof(Uint8Array) }).optional(),
});

/** Was gegen die Eingaben spricht, die ohne Datenbank prüfbar sind, oder null */
export function vermerkProblem(data: z.infer<typeof vermerkSchema>, heute: string): string | null {
  if (data.filedOn > heute) return "Der Tag der Abgabe liegt in der Zukunft.";
  // Wie bei der Voranmeldung: Das Ticket steht so im Übermittlungsprotokoll, ein Muster hält Tippfehler fest
  const ticketProblem = transferticketProblem(data.transferTicket);
  if (ticketProblem) return ticketProblem;
  if (!data.file) return null;
  if (data.file.bytes.byteLength === 0) return "Die Datei des Protokolls ist leer.";
  if (data.file.bytes.byteLength > MAX_DOCUMENT_SIZE) return "Das Protokoll ist größer als 20 MB.";
  if (sniff(data.file.bytes)?.kind !== "pdf") return "Das Übermittlungsprotokoll muss eine PDF-Datei sein.";
  return null;
}

const FORM_LABEL: Record<VermerkForm, string> = {
  ust: "Umsatzsteuererklärung",
  euer: "Anlage EÜR",
  kst: "Körperschaftsteuererklärung",
  gewst: "Gewerbesteuererklärung",
};

export interface Jahresvermerk {
  id: string;
  form: VermerkForm;
  year: number;
  filedOn: string | null;
  transferTicket: string | null;
  note: string | null;
  amount: number | null;
  hasPdf: boolean;
  createdAt: Date;
}

const VERMERK_COLUMNS = {
  id: schema.annualSubmissions.id,
  form: schema.annualSubmissions.form,
  year: schema.annualSubmissions.year,
  filedOn: schema.annualSubmissions.filedOn,
  transferTicket: schema.annualSubmissions.transferTicket,
  note: schema.annualSubmissions.note,
  amount: sql<number | null>`(${schema.annualSubmissions.figures}->>'amount')::bigint`.mapWith(Number),
  hasPdf: sql<boolean>`${schema.annualSubmissions.protocolPdf} is not null`,
  createdAt: schema.annualSubmissions.createdAt,
};

/**
 * Anlage EÜR und Einkommensteuererklärung werden außerhalb von Haben in einer Übermittlung abgegeben, das Protokoll nennt
 * ein Transferticket für beide (#1371). Dasselbe Ticket ist deshalb an einem älteren Vermerk der Einkommensteuer desselben
 * Jahres zulässig (bis #2739 ließ sie sich vermerken); Haben übermittelt die EÜR allein, ihr Ticket teilt keine andere Erklärung.
 */
function gemeinsamUebermittelt(form: VermerkForm, year: number, zeile: { form: string; year: number; kind: string }): boolean {
  const paar = new Set([form, zeile.form]);
  return zeile.kind === "vermerk" && zeile.year === year && paar.size === 2 && paar.has("euer") && paar.has("est");
}

/** Lehnt ein Transferticket ab, das schon an einer anderen Erklärung steht, außer am Gegenstück aus EÜR und ESt */
async function pruefeTicketFrei(form: VermerkForm, year: number, transferTicket: string): Promise<void> {
  const verwendet = await db
    .select({ form: schema.annualSubmissions.form, year: schema.annualSubmissions.year, kind: schema.annualSubmissions.kind })
    .from(schema.annualSubmissions)
    .where(eq(schema.annualSubmissions.transferTicket, transferTicket));
  const used = verwendet.find((zeile) => !gemeinsamUebermittelt(form, year, zeile));
  if (used) throw new AnnualError(`Das Transferticket ist schon bei der Erklärung ${used.year} hinterlegt.`);
}

/** Prüft die Eingaben, soweit es dafür keine Sperre braucht: Felder, Jahr, Rechtsform und ob ein Betrag dazugehört */
async function eingabePruefen(form: VermerkForm, year: number, input: JahresvermerkInput, heute: string) {
  if (!(form in FORM_LABEL)) throw new AnnualError("Diese Jahreserklärung lässt sich nicht vermerken.");
  const parsed = vermerkSchema.safeParse(input);
  if (!parsed.success) throw new AnnualError(parsed.error.issues[0]?.message ?? "Angaben unvollständig.");
  const data = parsed.data;
  const problem = vermerkProblem(data, heute);
  if (problem) throw new AnnualError(problem);
  // Veranlagungszeitraum ist das Kalenderjahr (§ 25 Abs. 1 EStG, § 7 Abs. 3 KStG), auch bei abweichendem Wirtschaftsjahr
  if (year >= kalenderjahr(heute)) throw new AnnualError("Die Erklärung lässt sich erst nach Ablauf des Jahres vermerken.");
  if (year < ERSTES_ERKLAERUNGSJAHR) throw new AnnualError(`Jahreserklärungen gibt es ab ${ERSTES_ERKLAERUNGSJAHR}.`);
  // Die Erklärung eines Jahres kann frühestens am 1. Januar des Folgejahres abgegeben worden sein
  if (data.filedOn <= kalenderjahrZeitraum(year).bis)
    throw new AnnualError(`Der Tag der Abgabe liegt vor dem Ende des Jahres ${year}; so früh kann die Erklärung nicht abgegeben worden sein.`);
  // Kapitalgesellschaften bilanzieren (§ 6, § 238 HGB); eine EÜR nach § 4 Abs. 3 EStG gibt es für sie nicht
  // wie checkAnnual beim Senden
  const firma = await loadCompany();
  const { rechtsform } = firma;
  const kapg = isKapitalgesellschaft(rechtsform);
  if (form === "euer" && gewinnermittlungImJahr(firma, year) === "bilanz") throw new AnnualError("Im Bilanzjahr gibt es keine Anlage EÜR.");
  const gbrGewst = form === "gewst" && rechtsform === "gbr" && firma.einkunftsart === "gewerbe";
  if (nachAbschluss(form, gbrGewst) && !kapg) {
    const weitere = form === "gewst" ? " sowie gewerbliche GbR" : "";
    throw new AnnualError(`Die ${FORM_LABEL[form]} gibt es nur für GmbH und UG${weitere}.`);
  }
  // Bei Umsatzsteuer und EÜR steht der Betrag in der abgegebenen Erklärung; das Übermittlungsprotokoll der
  // Körperschaft- und Gewerbesteuer nennt keinen, er entsteht erst mit dem Bescheid (#1073)
  if (!mitBetrag(form) && data.amount !== undefined)
    throw new AnnualError(`Das Übermittlungsprotokoll der ${FORM_LABEL[form]} nennt keinen Betrag; der Vermerk bleibt ohne.`);
  if (mitBetrag(form) && data.amount === undefined) throw new AnnualError("Der Betrag laut Übermittlungsprotokoll fehlt.");
  return { data, gbrGewst };
}

/**
 * Unter der Sendesperre: Stand des Jahres (abgeschlossen), schon vermerkt oder über Haben übermittelt, Transferticket frei.
 */
async function bestandPruefen(form: VermerkForm, year: number, transferTicket: string, gbrGewst: boolean): Promise<void> {
  const [closed] = await db.select({ year: schema.yearClosings.year }).from(schema.yearClosings).where(eq(schema.yearClosings.year, year));
  if (nachAbschluss(form, gbrGewst) && !closed) throw new AnnualError(`Die ${FORM_LABEL[form]} lässt sich erst vermerken, wenn ${year} abgeschlossen ist.`);
  if (closed && form === "euer") throw new AnnualError(`Das Jahr ${year} ist abgeschlossen; eine Abgabe außerhalb von Haben lässt sich nicht mehr vermerken.`);
  const [schonVermerkt] = await db
    .select({ id: schema.annualSubmissions.id })
    .from(schema.annualSubmissions)
    .where(and(eq(schema.annualSubmissions.form, form), eq(schema.annualSubmissions.year, year), eq(schema.annualSubmissions.kind, "vermerk")));
  if (schonVermerkt) throw new AnnualError(`Für die ${FORM_LABEL[form]} ${year} ist die Abgabe schon vermerkt.`);
  const [gesendet] = await db
    .select({ id: schema.annualSubmissions.id })
    .from(schema.annualSubmissions)
    .where(
      and(
        eq(schema.annualSubmissions.form, form),
        eq(schema.annualSubmissions.year, year),
        eq(schema.annualSubmissions.kind, "send"),
        eq(schema.annualSubmissions.ok, true),
      ),
    );
  if (gesendet) throw new AnnualError(`Die ${FORM_LABEL[form]} ${year} ist schon über Haben übermittelt; ein Vermerk ist nicht nötig.`);
  await pruefeTicketFrei(form, year, transferTicket);
}

/**
 * Vermerkt die Abgabe außerhalb von Haben. Unter derselben Sendesperre wie die Übermittlung über ERiC, damit nicht beide
 * zugleich festschreiben. Je Formular und Jahr ist nur ein Vermerk möglich; ein Transferticket gehört zu genau einer
 * Erklärung, nur Anlage EÜR und ein älterer Vermerk der Einkommensteuererklärung desselben Jahres teilen sich eins.
 * Die Umsatzsteuererklärung lässt sich auch nach dem Jahresabschluss vermerken (#2232), Körperschaft- und
 * Gewerbesteuer wie bei der Übermittlung erst danach. Der Abschluss schreibt die Buchungen des Jahres fest
 * (Migration 0098, § 146 Abs. 4 AO); der Vermerk ändert keine, er hängt nur eine unveränderliche Zeile an. Die
 * Erklärung nach § 18 Abs. 3 UStG gibt eine beratene GmbH oft erst nach dem Abschluss ab (§ 149 Abs. 3 AO).
 *
 * Der Betrag laut Protokoll bleibt maßgeblich und wird unverändert gespeichert. Weicht er vom in Haben gerechneten Wert ab,
 * verlangt der Vermerk eine ausdrückliche Bestätigung; die Abweichung bleibt an der Zeile festgehalten. Eine harte Sperre
 * ohne Ausweg brächte nur, dass eine bereits erfolgte Abgabe nicht in Haben steht.
 */
export async function vermerkeJahresabgabe(actor: string, form: VermerkForm, year: number, input: JahresvermerkInput, heute = today()): Promise<Jahresvermerk> {
  const { data, gbrGewst } = await eingabePruefen(form, year, input, heute);
  const transferTicket = data.transferTicket.trim();

  return underSendLock(`haben.jahreserklaerung.${form}.${year}`, "send", async () => {
    await bestandPruefen(form, year, transferTicket, gbrGewst);
    const gewst = gbrGewst ? await gbrGewstFesthalten(year) : {};

    // Eine erfolgte Abgabe lässt sich nicht zurücknehmen: Der Betrag laut Protokoll gilt, aber eine Abweichung muss
    // ausdrücklich bestätigt werden, statt sie stillschweigend zu übernehmen.
    // Ohne Betrag (Körperschaft- und Gewerbesteuer) gibt es nichts zu vergleichen
    const pruefung = data.amount === undefined ? null : await vermerkPruefung(form, year, data.amount);
    const abweichung = pruefung?.abweichung ?? 0;
    if (pruefung && abweichung !== 0 && !data.abweichungBestaetigt) throw new AnnualError(abweichungMeldung(data.amount!, pruefung.berechnet, abweichung));

    // Wie bei der Übermittlung: Welche Januarzahlungen die abgegebene EÜR verschiebt, bleibt fest (ZEHN_TAGE_REGEL, #583)
    const zehnTage = form === "euer" ? { [ZEHN_TAGE_REGEL]: await zehnTageKennzeichen(year) } : {};
    // Mit eingeschalteten Betrieben auch, wie die Zahlungen ans Finanzamt verteilt sind (betriebe-ust-einfrieren.ts)
    const betriebe = form === "euer" ? await ustZahlungenZumEinfrieren(year) : null;
    // Alle gerechneten Zahlen wie bei einer Übermittlung, damit die Prüfung gegen das Journal später jede Zeile vergleicht
    // (erklaert-pruefen.ts; Vorschlag von thomas-baumeister in #1144). Körperschaft- und Gewerbesteuer prüft
    // dieser Abgleich nicht; sie haben hier keine.
    const gerechnet = mitBetrag(form) ? { gerechnet: await gerechneteZahlen(form, year) } : {};

    return withActor(actor, async (tx) => {
      // GbR: Die Anlage EÜR gehört zur Feststellung; ihr Schlüssel wird festgeschrieben und sie liegt am Vermerk (#639),
      // mit dem Gewinn laut Protokoll: Mit bestätigter Abweichung wurde nicht der in Haben gerechnete festgestellt
      const feststellung = form === "euer" && data.amount !== undefined ? await feststellungFestschreiben(tx, year, data.amount) : {};
      if (feststellung.feststellung) feststellung.feststellung = await mitGewerbesteuer(feststellung.feststellung);
      const [row] = await tx
        .insert(schema.annualSubmissions)
        .values({
          form,
          year,
          kind: "vermerk",
          ok: true,
          code: 0,
          message: "Außerhalb von Haben abgegeben",
          transferTicket,
          // Ohne Abweichung bleibt die Zeile wie bisher; mit Bestätigung hält sie den Vergleich dauerhaft fest
          figures: {
            ...(data.amount === undefined ? {} : { amount: data.amount }),
            ...(pruefung && abweichung !== 0 ? { berechnet: pruefung.berechnet, abweichung, abweichungBestaetigt: true } : {}),
            ...zehnTage,
            ...(betriebe && { [UST_ZAHLUNGEN_BETRIEBE]: betriebe }),
            ...gerechnet,
            ...feststellung,
            ...gewst,
          },
          filedOn: data.filedOn,
          note: data.note,
          requestXml: "",
          responseXml: "",
          serverResponseXml: "",
          protocolPdf: data.file ? Buffer.from(data.file.bytes) : null,
        })
        .returning({
          id: schema.annualSubmissions.id,
          form: schema.annualSubmissions.form,
          year: schema.annualSubmissions.year,
          filedOn: schema.annualSubmissions.filedOn,
          transferTicket: schema.annualSubmissions.transferTicket,
          note: schema.annualSubmissions.note,
          hasPdf: sql<boolean>`${schema.annualSubmissions.protocolPdf} is not null`,
          createdAt: schema.annualSubmissions.createdAt,
        });
      return { ...row!, form: row!.form as VermerkForm, amount: data.amount ?? null };
    });
  });
}

/** Abgabevermerke eines Jahres, für Übersicht und Verlauf */
export async function jahresvermerke(year: number): Promise<Jahresvermerk[]> {
  const rows = await db
    .select(VERMERK_COLUMNS)
    .from(schema.annualSubmissions)
    .where(and(eq(schema.annualSubmissions.year, year), eq(schema.annualSubmissions.kind, "vermerk")))
    .orderBy(desc(schema.annualSubmissions.createdAt));
  return rows.map((row) => ({ ...row, form: row.form as VermerkForm }));
}

/**
 * Vergleicht den angegebenen Betrag mit dem aus den Buchungen gerechneten Wert der Erklärung. Der gerechnete Wert ist
 * nicht maßgeblich (außerhalb von Haben kann eine andere Rechnung gelten), eine Abweichung verlangt aber eine
 * ausdrückliche Bestätigung.
 */
export async function vermerkPruefung(form: VermerkForm, year: number, amount: Cents | null) {
  const overview = await annualOverview(year, today());
  const berechnet = form === "ust" ? overview.ust.abschluss : overview.euer.gewinn;
  // Ohne Betrag gibt es keinen Vergleich: Die Vermerke der Körperschaft- und Gewerbesteuer tragen keinen (#1073)
  if (amount === null) return { berechnet, abweichung: 0, hinweis: null };
  return { berechnet, abweichung: amount - berechnet, hinweis: abweichungHinweis(amount, berechnet) };
}

function abweichungHinweis(amount: Cents, berechnet: Cents): string | null {
  if (amount === berechnet) return null;
  return `Der angegebene Betrag (${formatEuro(amount)}) weicht vom gerechneten Wert (${formatEuro(berechnet)}) ab.`;
}

/** Fehlermeldung, die beide Beträge und die Differenz nennt und die Bestätigung verlangt */
function abweichungMeldung(amount: Cents, berechnet: Cents, abweichung: Cents): string {
  return `Der Betrag laut Protokoll (${formatEuro(amount)}) weicht um ${formatEuro(Math.abs(abweichung))} vom in Haben gerechneten Wert (${formatEuro(berechnet)}) ab. Bitte die Abweichung prüfen und ausdrücklich bestätigen.`;
}
