import type { ElsterResult } from "@haben/elster";
import { withActor } from "../../db/actor.ts";
import { EUER_IAB_KORREKTUREN, type EuerFigures } from "@haben/elster";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import type { VerlaufForm } from "./typen.ts";

export async function submissions(year: number) {
  return (
    db
      .select({
        id: schema.annualSubmissions.id,
        form: schema.annualSubmissions.form,
        kind: schema.annualSubmissions.kind,
        ok: schema.annualSubmissions.ok,
        code: schema.annualSubmissions.code,
        message: schema.annualSubmissions.message,
        transferTicket: schema.annualSubmissions.transferTicket,
        correctsId: schema.annualSubmissions.correctsId,
        filedOn: schema.annualSubmissions.filedOn,
        note: schema.annualSubmissions.note,
        amount: sql<number | null>`(${schema.annualSubmissions.figures}->>'amount')::bigint`.mapWith(Number),
        hasPdf: sql<boolean>`${schema.annualSubmissions.protocolPdf} is not null`,
        createdAt: schema.annualSubmissions.createdAt,
      })
      .from(schema.annualSubmissions)
      // Die E-Bilanz steht auf der Abschluss-Seite (ebilanz.ts)
      .where(and(eq(schema.annualSubmissions.year, year), inArray(schema.annualSubmissions.form, ["ust", "euer", "est", "kst", "gewst"])))
      .orderBy(desc(schema.annualSubmissions.createdAt))
      .then((rows) => rows as (Omit<(typeof rows)[number], "form"> & { form: VerlaufForm })[])
  );
}

export function iabBerichtigungNoetig(vorher: Record<string, unknown>, aktuell: EuerFigures): boolean {
  return [...EUER_IAB_KORREKTUREN, "iabHerabsetzung" as const].some((feld) => (vorher[feld] ?? 0) !== (aktuell[feld] ?? 0));
}

export async function gesendeteEuerWerte(id: string) {
  const [abgabe] = await db.select({ figures: schema.annualSubmissions.figures }).from(schema.annualSubmissions).where(eq(schema.annualSubmissions.id, id));
  return abgabe?.figures ?? {};
}

export async function loadAnnualProtocol(id: string) {
  const [row] = await db
    .select({ form: schema.annualSubmissions.form, year: schema.annualSubmissions.year, pdf: schema.annualSubmissions.protocolPdf })
    .from(schema.annualSubmissions)
    .where(eq(schema.annualSubmissions.id, id));
  if (!row?.pdf) return null;
  const name = {
    ust: "Umsatzsteuererklaerung",
    euer: "EUER",
    est: "Einkommensteuererklaerung",
    kst: "Koerperschaftsteuererklaerung",
    gewst: "Gewerbesteuererklaerung",
    ebilanz: "E-Bilanz",
  }[row.form];
  return { pdf: row.pdf, filename: `${name}-${row.year}-Protokoll.pdf` };
}

/** Körperschaft- und Gewerbesteuer verwenden denselben Übertragungsnachweis. */
export function protokolliereErklaerung(
  actor: string,
  form: "kst" | "gewst",
  year: number,
  kind: "validate" | "test" | "send",
  result: ElsterResult,
  xml: string,
  figures: Record<string, unknown>,
  correctsId: string | null = null,
) {
  return withActor(actor, (tx) =>
    tx.insert(schema.annualSubmissions).values({
      form,
      year,
      kind,
      ok: result.ok,
      code: result.code,
      message: result.message,
      transferTicket: result.transferTicket ?? null,
      figures,
      correctsId,
      requestXml: xml,
      responseXml: result.responseXml,
      serverResponseXml: result.serverResponseXml,
      protocolPdf: result.pdf ? Buffer.from(result.pdf) : null,
    }),
  );
}
