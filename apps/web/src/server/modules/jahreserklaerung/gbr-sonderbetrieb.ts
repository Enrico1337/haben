import { kalenderjahrZeitraum, inCents, kalenderjahr, unterartPasst } from "@haben/core";
import { and, asc, desc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { gbrPartnerNumberSchema, loadCompany } from "../stammdaten/index.ts";

/*
 * GbR: Sondervergütungen, Sonderbetriebseinnahmen und -ausgaben je Gesellschafter (§ 15 Abs. 1 Satz 1 Nr. 2 EStG für die
 * Vergütungen, für Einnahmen und Ausgaben die Anleitung zur Anlage EÜR, Anlage SE; #2541),
 * etwa die Kosten des eigenen Autos eines Gesellschafters oder die Miete, die die Gesellschaft ihm zahlt. Die Posten stehen
 * nicht im Journal; die EÜR der Gesamthand bleibt, wie sie ist. In der Feststellung kommen sie zum Anteil des Gesellschafters
 * dazu. Eine Sondervergütung rechnet nur richtig, wenn die Zahlung in der GbR als Betriebsausgabe gebucht ist; als Entnahme
 * oder Gewinnvorab gebucht, mindert sie den Gewinn der GbR nicht und gehört nicht hierher, sonst zählte sie doppelt
 * (docs/gbr-sonderbetrieb.md).
 */

/**
 * Ein Posten im Sonderbetrieb eines Gesellschafters, Betrag in Cent. Unterart wie `unterartPasst`: Pflicht bei einer
 * Sondervergütung (Tätigkeit, Darlehen, Überlassung; Anlage SE Zeilen 8 bis 10), Zinsen bei einer Ausgabe, sonst keine.
 * Optional ein Verweis auf einen Beleg der GbR.
 */
export const gbrSpecialItemSchema = z
  .object({
    partnerNumber: gbrPartnerNumberSchema,
    date: z.iso.date("Datum fehlt oder gibt es nicht."),
    kind: z.enum(["einnahme", "ausgabe", "verguetung"], "Art wählen."),
    subkind: z.enum(["zinsen", "taetigkeit", "darlehen", "unbeweglich", "beweglich", "rechte"], "Unterart unbekannt.").nullable().default(null),
    amount: inCents(z.number().int("Betrag in ganzen Cent.").min(1, "Betrag größer null eintragen.").max(100_000_000_000, "Betrag zu groß.")),
    text: z.string().trim().min(1, "Text fehlt.").max(200, "Text mit höchstens 200 Zeichen."),
    documentId: z.uuid("Beleg unbekannt.").nullable().default(null),
  })
  .refine((p) => p.kind !== "verguetung" || p.subkind !== null, "Wähle, wofür die Sondervergütung gezahlt wird.")
  .refine((p) => unterartPasst(p.kind, p.subkind), "Diese Unterart passt nicht zur Art.");

async function nurGbr(tx: Tx): Promise<void> {
  if ((await loadCompany(tx)).rechtsform !== "gbr") throw new UserError("Den Sonderbetrieb gibt es nur in der GbR.");
}

export function listGbrSpecialItems(year: number, q: Db | Tx = db) {
  const s = schema.gbrSpecialItems;
  // Je Kalenderjahr wie die übrige Feststellung (gbr.ts)
  const { von, bis } = kalenderjahrZeitraum(year);
  return q
    .select({
      id: s.id,
      partnerNumber: s.partnerNumber,
      date: s.date,
      kind: s.kind,
      subkind: s.subkind,
      amount: s.amount,
      text: s.text,
      documentId: s.documentId,
      /** Lieferant, Nummer und Datum des verknüpften Belegs, für die Tabelle */
      beleg: { supplierName: schema.documents.supplierName, invoiceNumber: schema.documents.invoiceNumber, documentDate: schema.documents.documentDate },
    })
    .from(s)
    .leftJoin(schema.documents, eq(schema.documents.id, s.documentId))
    .where(and(gte(s.date, von), lte(s.date, bis)))
    .orderBy(asc(s.date), asc(s.createdAt));
}

export type GbrSpecialItem = Awaited<ReturnType<typeof listGbrSpecialItems>>[number];

/** Legt einen Posten des Jahres an, in dem das Formular steht; berichtigt wird durch Löschen und neu Erfassen */
export async function saveGbrSpecialItem(actor: string, year: number, input: z.input<typeof gbrSpecialItemSchema>): Promise<string> {
  const parsed = gbrSpecialItemSchema.safeParse(input);
  if (!parsed.success) throw new UserError(parsed.error.issues[0]?.message ?? "Eingabe ungültig.");
  const data = parsed.data;
  if (kalenderjahr(data.date) !== year) throw new UserError(`Datum im Jahr ${year} eintragen.`);
  const s = schema.gbrSpecialItems;
  return withActor(actor, async (tx) => {
    await nurGbr(tx);
    const [partner] = await tx.select({ id: schema.gbrPartners.id }).from(schema.gbrPartners).where(eq(schema.gbrPartners.id, data.partnerNumber));
    if (!partner) throw new UserError("Gesellschafter nicht gefunden.");
    if (data.documentId) {
      const [beleg] = await tx.select({ id: schema.documents.id }).from(schema.documents).where(eq(schema.documents.id, data.documentId));
      if (!beleg) throw new UserError("Beleg nicht gefunden.");
    }
    const [row] = await tx.insert(s).values(data).returning({ id: s.id });
    return row!.id;
  });
}

export async function deleteGbrSpecialItem(actor: string, id: string): Promise<void> {
  const s = schema.gbrSpecialItems;
  await withActor(actor, async (tx) => {
    await nurGbr(tx);
    const [row] = await tx.delete(s).where(eq(s.id, id)).returning({ id: s.id });
    if (!row) throw new UserError("Eintrag nicht gefunden.");
  });
}

/**
 * Belege der GbR mit Datum im Jahr, neueste zuerst, für den Verweis an einem Posten (#2541). Nur Belege, die schon in Haben
 * sind: Belege des Gesellschafters selbst gehören nicht in die GbR (docs/gbr-sonderbetrieb.md).
 */
export async function gbrBelegeFuerSonderbetrieb(year: number) {
  const d = schema.documents;
  const { von, bis } = kalenderjahrZeitraum(year);
  return db
    .select({ id: d.id, documentDate: d.documentDate, supplierName: d.supplierName, invoiceNumber: d.invoiceNumber, gross: d.gross })
    .from(d)
    .where(and(gte(d.documentDate, von), lte(d.documentDate, bis)))
    .orderBy(desc(d.documentDate), asc(d.supplierName));
}
