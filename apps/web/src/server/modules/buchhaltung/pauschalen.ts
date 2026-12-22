import { isEinzelunternehmen, kalenderjahrZeitraum } from "@haben/core";
import { PauschaleError, prepare } from "./pauschalen-vorbereiten.ts";
import { ACCOUNTS, auslandsorte, homeofficeSatz, PAUSCHALE_KONTEN, type Cents, type Kontenrahmen, type PauschaleArt, type PostingLine } from "@haben/core";
import { and, asc, eq, getTableColumns, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { reverseLinesIn } from "./gegenbuchung.ts";
import { loadCostCenterCodes, type CostCenterCodes } from "../kostenstellen/index.ts";
import { openBooks, post } from "./ledger.ts";
import { tagespauschaleAusschlussAus } from "./pauschalen-ausschluss.ts";
import { db, schema, type Tx } from "../../db/index.ts";

/**
 * Pauschalen ohne Beleg: Homeoffice-Tagespauschale und Entfernungspauschale je Monat, Fahrten mit dem
 * Privatfahrzeug und Verpflegungsmehraufwand je Reisetag. Jede Pauschale ist eine festgeschriebene Buchung Aufwand an
 * Privateinlage; aufgehoben wird per Storno (Gegenzeile und Gegenbuchung).
 */

export { PauschaleError } from "./pauschalen-vorbereiten.ts";

export type Pauschale = typeof schema.pauschalen.$inferSelect;

/** Eine Transaktion zur Zeit legt Pauschalen an oder storniert sie, damit die Höchstzahl der Homeoffice-Tage und die Tage je Monat halten */
const sqlLock = sql`select pg_advisory_xact_lock(hashtext('haben.pauschalen'))`;

const isoDate = z.iso.date();
const description = z.string().trim().max(300);
// KOST1 der Pauschale (#484); ob sie existiert und zu KOST1 gehört, prüft createPauschale
const kost1Id = { kost1Id: z.uuid().nullable().optional() };

export const pauschaleInputSchema = z.discriminatedUnion("art", [
  z.object({
    art: z.literal("homeoffice"),
    ...kost1Id,
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Monat fehlt"),
    tage: z.number().int().min(1, "Mindestens ein Tag").max(31),
    description: description.default(""),
  }),
  z.object({
    art: z.literal("fahrt"),
    ...kost1Id,
    date: isoDate,
    description: description.min(1, "Anlass und Ziel fehlen"),
    km: z.number().positive("Kilometer fehlen").max(5000),
    // Die Fahrzeugarten kommen vom Kilometergeld des Landes (#2359); ob es einen Satz gibt, prüft prepare
    fahrzeug: z.string().trim().min(1, "Fahrzeug fehlt").max(40),
    hinUndZurueck: z.boolean().default(true),
  }),
  z.object({
    art: z.literal("verpflegung"),
    ...kost1Id,
    date: isoDate,
    description: description.min(1, "Anlass und Ort fehlen"),
    tag: z.enum(["eintaegig", "anreise", "abreise", "ganztag"]),
    // Land oder Ort aus dem BMF-Schreiben des Jahres (auslandsorte), leer im Inland; ob es ihn gibt, prüft prepare
    ausland: z.string().trim().max(120).default(""),
  }),
  z.object({
    art: z.literal("arbeitszimmer"),
    ...kost1Id,
    // Einmal je Jahr, nicht je Monat: die Pauschale ersetzt zwölf Monatsbeträge (§ 4 Abs. 5 Satz 1 Nr. 6b EStG)
    jahr: z.number().int().min(2023, "Die Jahrespauschale gibt es erst ab 2023").max(2100),
    // Die Monate selbst, nicht nur ihre Anzahl: Der Ausschluss der Tagespauschale gilt nur für die Monate mit
    // Mittelpunkt (Nr. 6c Satz 3 sagt "soweit"), dafür muss Haben wissen, welche es sind.
    monate: z.array(z.number().int().min(1).max(12)).min(1, "Mindestens ein Monat").max(12),
    description: description.default(""),
  }),
  z.object({
    art: z.literal("entfernung"),
    ...kost1Id,
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Monat fehlt"),
    tage: z.number().int().min(1, "Mindestens ein Tag").max(31),
    // Nur volle Kilometer der einfachen Strecke zählen (§ 9 Abs. 1 Satz 3 Nr. 4 Satz 1 EStG)
    km: z.number().min(1, "Mindestens ein voller Kilometer").max(5000),
    betriebsstaette: z.string().trim().min(1, "Betriebsstätte fehlt").max(300),
  }),
]);

export type PauschaleInput = z.input<typeof pauschaleInputSchema>;

export type { PauschaleZeile } from "./pauschalen-ausschluss.ts";
// Die Ausschlussrechnung liegt in einem eigenen Modul, damit diese Datei unter der Größengrenze bleibt.
// Der Re-Export hält Aufrufer und Tests beim alten Pfad.
export { jahrespauschaleBetrag, tagespauschaleAusschluss, tagespauschaleAusschlussAus } from "./pauschalen-ausschluss.ts";

/** Bücher für eine Pauschale: Sie ersetzen Ausgaben des Inhabers (Gegenkonto Privateinlage); eine GmbH erstattet sie dem Gesellschafter mit Beleg */
async function pauschalenBuecher(tx: Tx) {
  const books = await openBooks(tx);
  if (!isEinzelunternehmen(books.rechtsform)) throw new PauschaleError("Pauschalen gibt es nur im Einzelunternehmen.");
  return books;
}

/** Bucht eine Pauschale: Aufwand an Privateinlage, die KOST1 an der Aufwandszeile, nicht an der Einlage */
async function postEntry(
  tx: Tx,
  input: { id: string; art: PauschaleArt; date: string; text: string; amount: Cents; kost1: CostCenterCodes["kost1"] },
): Promise<string> {
  const books = await pauschalenBuecher(tx);
  // Die Jahrespauschale trägt eine eigene Herkunft: Mit "pauschale" würde 4288 beim Auswerten zu 4287 umgebogen und
  // landete in E6006405 statt in E6003101 (§ 4 Abs. 5 Satz 1 Nr. 6b gegen Nr. 6c EStG)
  const sourceType = input.art === "arbeitszimmer" ? "pauschaleArbeitszimmer" : "pauschale";
  return post(tx, books, {
    date: input.date,
    description: input.text,
    sourceType,
    sourceId: input.id,
    lines: [
      { account: PAUSCHALE_KONTEN[input.art][books.kontenrahmen].konto, debit: input.amount, credit: 0, taxCode: null, kost1: input.kost1 },
      { account: ACCOUNTS[books.kontenrahmen].privateinlagen, debit: 0, credit: input.amount, taxCode: null },
    ],
  });
}

/**
 * Gegenbuchung mit den Konten der ursprünglichen Buchung: Eine Homeoffice-Pauschale von vor #2015 steht auf dem Konto des
 * Arbeitszimmers, ihr Storno bucht dorthin zurück und nicht auf das heutige Konto
 */
async function postReversal(tx: Tx, input: { id: string; text: string; buchung: typeof schema.journalEntries.$inferSelect }): Promise<string> {
  const books = await pauschalenBuecher(tx);
  const { buchung } = input;
  const zeilen = await tx
    .select({
      account: schema.journalLines.account,
      debit: schema.journalLines.debit,
      credit: schema.journalLines.credit,
      taxCode: schema.journalLines.taxCode,
      basis: schema.journalLines.basis,
      kost1: schema.journalLines.kost1,
      kost2: schema.journalLines.kost2,
    })
    .from(schema.journalLines)
    .where(eq(schema.journalLines.entryId, buchung.id));
  return post(tx, books, {
    date: buchung.date,
    description: input.text,
    // Die Herkunft der aufgehobenen Buchung: Eine Gegenbuchung mit "pauschale" würde bei der Jahrespauschale zu 4287
    // umgebogen und minderte dort die Tagespauschale, während der Ursprung in E6003101 stehen bliebe
    sourceType: buchung.sourceType as typeof schema.journalEntries.$inferInsert.sourceType,
    sourceId: input.id,
    reversesId: buchung.id,
    lines: reverseLinesIn(
      buchung.kontenrahmen as Kontenrahmen,
      books.kontenrahmen,
      zeilen.map((l) => ({ ...l, taxCode: l.taxCode as PostingLine["taxCode"] })),
    ),
  });
}

/** Trägt eine Pauschale ein und bucht sie */
export async function createPauschale(actor: string, input: PauschaleInput, today: string): Promise<Pauschale> {
  const parsed = pauschaleInputSchema.parse(input);
  return withActor(actor, async (tx) => {
    await tx.execute(sqlLock);
    const p = await prepare(tx, parsed, today);
    const { kost1 } = await loadCostCenterCodes(tx, parsed);
    const id = crypto.randomUUID();
    const journalEntryId = await postEntry(tx, { id, art: p.art, date: p.date, text: p.text, amount: p.amount, kost1 });
    const [row] = await tx
      .insert(schema.pauschalen)
      .values({ id, art: p.art, date: p.date, description: p.description, details: p.details, amount: p.amount, journalEntryId })
      .returning();
    return row!;
  });
}

/** Hebt eine Pauschale per Gegenzeile und Gegenbuchung am selben Tag auf */
export async function reversePauschale(actor: string, id: string): Promise<void> {
  await withActor(actor, async (tx) => {
    await tx.execute(sqlLock);
    const [original] = await tx.select().from(schema.pauschalen).where(eq(schema.pauschalen.id, id));
    if (!original || original.reversesId) throw new PauschaleError("Pauschale nicht gefunden.");
    const [already] = await tx.select({ id: schema.pauschalen.id }).from(schema.pauschalen).where(eq(schema.pauschalen.reversesId, id));
    if (already) throw new PauschaleError("Die Pauschale ist bereits storniert.");
    const [entry] = await tx.select().from(schema.journalEntries).where(eq(schema.journalEntries.id, original.journalEntryId));
    if (!entry) throw new PauschaleError("Die Buchung der Pauschale fehlt.");
    const reversalId = crypto.randomUUID();
    const journalEntryId = await postReversal(tx, { id: reversalId, text: `Storno: ${entry.description}`, buchung: entry });
    await tx.insert(schema.pauschalen).values({
      id: reversalId,
      art: original.art,
      date: original.date,
      description: original.description,
      details: original.details,
      amount: -original.amount,
      reversesId: original.id,
      journalEntryId,
    });
  });
}

/** Pauschalen eines Jahres, neueste zuerst, mit Summen je Art, den Homeoffice-Tagen und den Auslandssätzen des Jahres */
export async function listPauschalen(year: number) {
  // Die KOST1 steht nur an der Aufwandszeile der Buchung (die Einlage trägt keine), wie bei Direktbuchung und Bareinnahme
  const kost1 = sql<
    string | null
  >`(select l.kost1 from journal_lines l where l.entry_id = ${schema.pauschalen.journalEntryId} and l.kost1 is not null limit 1)`;
  const rows = await db
    .select({ ...getTableColumns(schema.pauschalen), kost1 })
    .from(schema.pauschalen)
    .where(and(gte(schema.pauschalen.date, kalenderjahrZeitraum(year).von), lt(schema.pauschalen.date, kalenderjahrZeitraum(year + 1).von)))
    .orderBy(asc(schema.pauschalen.date), asc(schema.pauschalen.createdAt));
  const reversed = new Set(rows.flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
  const active = rows.filter((r) => !r.reversesId && !reversed.has(r.id));
  const sum = (art: PauschaleArt) => active.filter((r) => r.art === art).reduce((s, r) => s + r.amount, 0);
  const satz = homeofficeSatz(year);
  // Record statt vier fester Schlüssel: Eine neue Art fällt sonst still aus Summe und Kacheln, ohne Typfehler
  const totals = Object.fromEntries(Object.keys(PAUSCHALE_KONTEN).map((art) => [art, sum(art as PauschaleArt)])) as Record<PauschaleArt, Cents>;
  const gezahlt = Object.values(totals).reduce((s, betrag) => s + betrag, 0);
  // Der Ausschluss mindert die Anlage EÜR, nicht die gebuchte Pauschale. Damit die Seite nicht zwei Zahlen für dieselbe
  // Größe nennt wie die EÜR, steht hier beides getrennt: die einkommenswirksame Summe und der Anteil daneben (#3151).
  const ausschluss = tagespauschaleAusschlussAus(rows);
  return {
    year,
    entries: rows
      .filter((r) => !r.reversesId)
      .map((r) => ({ ...r, storniert: reversed.has(r.id) }))
      .reverse(),
    totals,
    ausschluss,
    summe: { gezahlt, einkommenswirksam: gezahlt - ausschluss.betrag },
    homeoffice: {
      tage: active.filter((r) => r.art === "homeoffice").reduce((s, r) => s + Number(r.details.tage ?? 0), 0),
      maxTage: satz?.maxTage ?? 0,
      proTag: satz?.proTag ?? 0,
    },
    // Die Länder kommen mit den Daten statt aus @haben/core, damit nicht jedes Jahr im Bundle des Browsers steht
    auslandsorte: auslandsorte(year),
  };
}
