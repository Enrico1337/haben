import { DELIVERY_NOTE_FOOTER_MAX, type Delivery, deliveryRemainder, inMillis, LINE_DETAIL_MAX, LINE_QUANTITY_MAX } from "@haben/core";
import { buildDeliveryNotePdf } from "@haben/dokumente";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { deliveryAddressSchema, loadLetterhead, standardTexte, withCustomLayout } from "../stammdaten/index.ts";
import { activeDeliveryNote, changeableNote } from "./delivery-note-changes.ts";
import { DeliveryNoteError, DeliveryNoteLockedError } from "./delivery-note-error.ts";
import { date, type FreeDeliveryNoteDraftInput, freeDeliveryNoteDraftSchema, freeDraftContent, freeLines } from "./delivery-notes-free.ts";
import { deliveryVersions } from "./predecessors.ts";
import type { ExternalReference } from "./external-reference.ts";
import { deliveryNoteContent } from "./order-documents.ts";
import { assertDraftVersion, draftVersion } from "./draft-version.ts";
import { peekDocumentNumber, takeDocumentNumber } from "./number-counter.ts";
import { storeGeneratedPdf } from "../../erzeugtes-pdf.ts";

/*
 * Lieferschein als eigener Beleg zur festgeschriebenen Auftragsbestätigung (#2479). Der Entwurf übernimmt die Positionen
 * der Bestätigung mit der noch offenen Menge; festgeschrieben bekommt er eine eigene Nummer je Jahr und sein PDF, nur
 * anhängbar wie die Bestätigung selbst. Bezug je Position ist (Bestätigung, `position` aus ihrem gespeicherten Dokument):
 * Das Dokument ist unveränderlich, die Nummer also fest. Als geliefert zählen nur festgeschriebene Lieferscheine, mehr als
 * offen zu liefern ist ein Hinweis, keine Sperre (Entscheidungen in #1572).
 *
 * Storno und Korrektur (#2711): Ein Storno ist eine eigene Zeile in `delivery_note_cancellations`, der Lieferschein bleibt
 * samt PDF stehen. Eine Korrektur ist ein Entwurf mit `replacesId`; festgeschrieben ersetzt er den alten, dessen Mengen dann
 * nicht mehr zählen. Geliefert zählt nur ein Lieferschein ohne Storno und ohne festgeschriebene Korrektur.
 */

const lineSchema = z.strictObject({
  position: z.int().min(1).max(10_000).describe("Nummer der Position in der Auftragsbestätigung"),
  quantity: inMillis(z.number().int().min(0).max(LINE_QUANTITY_MAX)).describe("Menge dieser Lieferung in Tausendsteln: 1 Stück = 1000"),
  detail: z.string().trim().max(LINE_DETAIL_MAX).optional().describe("Text, der an den Positionstext der Bestätigung angehängt wird, etwa Seriennummern"),
});

export const deliveryNoteDraftSchema = z.strictObject({
  issueDate: date,
  deliveryDate: date,
  note: z.string().max(DELIVERY_NOTE_FOOTER_MAX),
  /** fehlt = bleibt, null = die des Kunden */
  deliveryAddress: deliveryAddressSchema.nullable().optional(),
  lines: z.array(lineSchema).max(500),
});
export type DeliveryNoteDraftInput = z.input<typeof deliveryNoteDraftSchema>;

const drafts = schema.deliveryNoteDrafts;
const finals = schema.deliveryNotes;
const confirmations = schema.orderConfirmations;

/**
 * Geliefert je (Bestätigung, Position) auf festgeschriebenen Lieferscheinen, für eine oder mehrere Bestätigungen in einer
 * Abfrage; Schlüssel `${bestätigung}:${position}`. Stornierte und ersetzte zählen nicht; `excludeId` lässt zusätzlich den
 * Lieferschein aus, den ein Korrekturentwurf gerade ersetzen will (#2711).
 */
export async function deliveredByConfirmation(q: Db | Tx, confirmationIds: string[], excludeId?: string): Promise<Map<string, number>> {
  if (confirmationIds.length === 0) return new Map();
  const excluding = excludeId ? sql`and n.id <> ${excludeId}` : sql``;
  const rows = await q.execute<{ confirmation: string; position: number; delivered: string }>(sql`
    select n.order_confirmation_id as confirmation, (l ->> 'position')::int as position, sum((l ->> 'quantity')::bigint) as delivered
      from ${finals} n, jsonb_array_elements(n.document -> 'lines') l
     where n.order_confirmation_id in (${sql.join(
       confirmationIds.map((id) => sql`${id}`),
       sql`, `,
     )})
       ${excluding}
       and ${activeDeliveryNote("n")}
     group by 1, 2`);
  return new Map(rows.map((r) => [`${r.confirmation}:${r.position}`, Number(r.delivered)]));
}

/** Lieferdatum, Menge und Zeitpunkt des Festschreibens je Position der Lieferscheine, die für die Bestätigung zählen (wie `deliveredByConfirmation`) */
export async function deliveriesOfConfirmation(q: Db | Tx, confirmationId: string): Promise<Delivery[]> {
  const rows = await q.execute<{ position: number; quantity: string; versions: Delivery["versions"] }>(sql`
    select (l ->> 'position')::int as position, (l ->> 'quantity')::bigint as quantity,
           ${deliveryVersions(sql`n.id`, sql`(l -> 'position')`)} as versions
      from ${finals} n, jsonb_array_elements(n.document -> 'lines') l
     where n.order_confirmation_id = ${confirmationId} and ${activeDeliveryNote("n")}`);
  return rows.map((r) => ({ ...r, quantity: Number(r.quantity) }));
}

/** Bestätigung mit ihren Positionen und der schon gelieferten Menge je Position */
export async function orderState(q: Db | Tx, confirmationId: string, excludeId?: string) {
  const [confirmation] = await q.select().from(confirmations).where(eq(confirmations.id, confirmationId));
  if (!confirmation) throw new DeliveryNoteError("Auftragsbestätigung nicht gefunden.");
  const delivered = await deliveredByConfirmation(q, [confirmationId], excludeId);
  // Optionale und alternative Positionen hat eine Bestätigung nicht, sie übernimmt nur die gewählten
  const order = confirmation.document.lines.map((line) => ({ ...line, delivered: delivered.get(`${confirmationId}:${line.position}`) ?? 0 }));
  return { confirmation, order };
}

/** Nummer und Datum eines Lieferscheins für den Bezug „Korrektur zu …“; null ohne id */
async function noteReference(q: Db | Tx, id: string | null | undefined) {
  if (!id) return null;
  const [row] = await q.select({ id: finals.id, number: finals.number, issueDate: finals.issueDate }).from(finals).where(eq(finals.id, id));
  return row ?? null;
}

async function lockDraft(tx: Tx, id: string) {
  const [draft] = await tx.select().from(drafts).where(eq(drafts.id, id)).for("update");
  if (draft) return draft;
  const [final] = await tx.select({ id: finals.id }).from(finals).where(eq(finals.id, id));
  if (final) throw new DeliveryNoteLockedError("Der Lieferschein ist festgeschrieben und lässt sich nicht mehr ändern oder löschen.");
  throw new DeliveryNoteError("Lieferschein nicht gefunden.");
}

type DraftLines = z.output<typeof deliveryNoteDraftSchema>["lines"];

/**
 * Positionen gegen die Bestätigung prüfen: jede höchstens einmal, nur Positionen der Bestätigung, und mit dem angehängten
 * Text nicht länger als ein Positionstext (#2433). `felder` nennt den Pfad im Body der REST-API.
 */
function checkLines(order: { position: number; detail?: string }[], lines: DraftLines) {
  const detailOf = new Map(order.map((line) => [line.position, line.detail ?? ""]));
  const seen = new Set<number>();
  lines.forEach((line, i) => {
    const current = detailOf.get(line.position);
    if (current === undefined)
      throw new DeliveryNoteError(`Position ${line.position} gehört nicht zur Auftragsbestätigung.`, { felder: [`lines.${i}.position`] });
    if (seen.has(line.position)) throw new DeliveryNoteError(`Position ${line.position} steht zweimal im Lieferschein.`, { felder: [`lines.${i}.position`] });
    seen.add(line.position);
    if (line.detail && withDetail(current, line.detail).length > LINE_DETAIL_MAX) {
      throw new DeliveryNoteError(`Der Text der Position ${line.position} wäre länger als ${LINE_DETAIL_MAX} Zeichen.`, { felder: [`lines.${i}.detail`] });
    }
  });
}

/** Text der Position mit dem angehängten in einer neuen Zeile, wie `lineDetails` bei der Rechnung aus dem Angebot (#2473) */
export const withDetail = (text: string, added: string | undefined) => (added ? (text ? `${text}\n${added}` : added) : text);

/** Angaben für einen neuen Entwurf; was fehlt, kommt aus der Bestätigung (REST-API, #2433) */
export interface NewDeliveryNote {
  issueDate?: string;
  deliveryDate?: string;
  note?: string;
  /** fehlt = die der Bestätigung, null = die des Kunden */
  deliveryAddress?: z.output<typeof deliveryAddressSchema> | null;
  /** fehlt = jede Position mit ihrer Restmenge; sonst nur die genannten */
  lines?: DraftLines;
}

export const byReference = (table: typeof drafts | typeof finals, reference: ExternalReference) =>
  and(eq(table.externalSource, reference.externalSource), eq(table.externalId, reference.externalId));

/** Entwurf oder festgeschriebener Lieferschein mit dieser externen Referenz */
export async function findDeliveryNoteByReference(reference: ExternalReference, q: Db | Tx = db): Promise<string | null> {
  const [draft] = await q.select({ id: drafts.id }).from(drafts).where(byReference(drafts, reference));
  if (draft) return draft.id;
  const [final] = await q.select({ id: finals.id }).from(finals).where(byReference(finals, reference));
  return final?.id ?? null;
}

/**
 * Neuer Entwurf zur Bestätigung, ohne Angaben jede Position mit ihrer Restmenge. Geliefert wird am Ende des
 * Leistungszeitraums der Bestätigung wie beim Lieferschein zur Rechnung (#1865), mit nur „Leistung ab“ an diesem Tag, ohne
 * Leistungsdatum heute. Mit externer Referenz (REST-API) liefert ein zweiter Aufruf den vorhandenen, auch gleichzeitig:
 * Die Sperre je Referenz reiht beide hintereinander, der eindeutige Index fängt den Rest.
 */
export async function createDeliveryNoteDraft(
  actor: string,
  confirmationId: string,
  today: string,
  input: NewDeliveryNote = {},
  reference?: ExternalReference,
): Promise<{ id: string; created: boolean }> {
  return withActor(actor, async (tx) => {
    const existing = await vorhandenZurReferenz(tx, reference);
    if (existing) return { id: existing, created: false };
    const { confirmation, order } = await orderState(tx, confirmationId);
    if (input.lines) checkLines(order, input.lines);
    const { fuss } = await standardTexte("lieferschein", tx);
    const doc = confirmation.document;
    const [row] = await tx
      .insert(drafts)
      .values({
        orderConfirmationId: confirmationId,
        issueDate: input.issueDate ?? today,
        deliveryDate: input.deliveryDate ?? doc.serviceTo ?? doc.serviceFrom ?? today,
        note: input.note ?? fuss,
        lines: input.lines ?? order.map((line) => ({ position: line.position, quantity: deliveryRemainder(line.quantity, line.delivered) })),
        deliveryAddress: input.deliveryAddress === undefined ? (doc.deliveryAddress ?? null) : input.deliveryAddress,
        ...(reference ?? {}),
      })
      .returning({ id: drafts.id });
    return { id: row!.id, created: true };
  });
}

/**
 * Speichert den Entwurf und gibt seinen neuen Stand zurück, mit dem das Festschreiben ihn prüft. Mit `basis` nur, wenn der
 * Entwurf noch auf diesem Stand ist (Speichern vor dem Festschreiben, draft-version.ts)
 */
export async function updateDeliveryNoteDraft(actor: string, id: string, input: DeliveryNoteDraftInput, basis?: string): Promise<{ version: string }> {
  const values = deliveryNoteDraftSchema.parse(input);
  return withActor(actor, async (tx) => {
    const draft = await lockDraft(tx, id);
    await assertDraftVersion(tx, "lieferschein", id, basis, (message) => new DeliveryNoteError(message));
    if (!draft.orderConfirmationId) throw new DeliveryNoteError("Der Lieferschein hat keine Auftragsbestätigung; seine Positionen stehen im Entwurf selbst.");
    const { order } = await orderState(tx, draft.orderConfirmationId);
    checkLines(order, values.lines);
    await tx
      .update(drafts)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(drafts.id, id));
    return { version: (await draftVersion(tx, "lieferschein", id))! };
  });
}

/**
 * Sperre je externer Referenz, dann der Lieferschein dazu, falls es ihn schon gibt: Ein zweiter Aufruf, auch gleichzeitig,
 * liefert den vorhandenen; der eindeutige Index fängt den Rest
 */
async function vorhandenZurReferenz(tx: Tx, reference: ExternalReference | undefined): Promise<string | null> {
  if (!reference) return null;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`haben.lieferscheine.${reference.externalSource}.${reference.externalId}`}))`);
  return findDeliveryNoteByReference(reference, tx);
}

async function pruefeKontakt(tx: Tx, contactId: string | null) {
  if (!contactId) return;
  const [contact] = await tx.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.id, contactId));
  if (!contact) throw new DeliveryNoteError("Kontakt nicht gefunden.", { felder: ["contactId"] });
}

/**
 * Freier Entwurf ohne Bestätigung (#390). Ohne Angaben (Oberfläche) heute geliefert, ohne Empfänger und Positionen, mit
 * dem Standard-Hinweis; die REST-API gibt Empfänger und Positionen gleich mit, dazu wahlweise eine externe Referenz.
 */
export async function createFreeDeliveryNoteDraft(
  actor: string,
  today: string,
  input: Partial<FreeDeliveryNoteDraftInput> = {},
  reference?: ExternalReference,
): Promise<{ id: string; created: boolean }> {
  return withActor(actor, async (tx) => {
    const existing = await vorhandenZurReferenz(tx, reference);
    if (existing) return { id: existing, created: false };
    const { fuss } = await standardTexte("lieferschein", tx);
    const { lines, ...values } = freeDeliveryNoteDraftSchema.parse({
      issueDate: today,
      deliveryDate: today,
      note: fuss,
      deliveryAddress: null,
      contactId: null,
      recipient: null,
      lines: [],
      ...input,
    });
    await pruefeKontakt(tx, values.contactId);
    const [row] = await tx
      .insert(drafts)
      .values({ ...values, lines: await freeLines(tx, lines), ...(reference ?? {}) })
      .returning({ id: drafts.id });
    return { id: row!.id, created: true };
  });
}

/** Freien Entwurf speichern (#390): Empfänger, Positionen und Angaben; ein Kontakt muss es geben. `basis` wie beim Entwurf zur Bestätigung */
export async function updateFreeDeliveryNoteDraft(actor: string, id: string, input: FreeDeliveryNoteDraftInput, basis?: string): Promise<{ version: string }> {
  const { lines, ...values } = freeDeliveryNoteDraftSchema.parse(input);
  return withActor(actor, async (tx) => {
    const draft = await lockDraft(tx, id);
    await assertDraftVersion(tx, "lieferschein", id, basis, (message) => new DeliveryNoteError(message));
    if (draft.orderConfirmationId) throw new DeliveryNoteError("Der Lieferschein gehört zu einer Auftragsbestätigung; ihre Positionen bleiben.");
    await pruefeKontakt(tx, values.contactId);
    await tx
      .update(drafts)
      .set({ ...values, lines: await freeLines(tx, lines), updatedAt: new Date() })
      .where(eq(drafts.id, id));
    return { version: (await draftVersion(tx, "lieferschein", id))! };
  });
}

export async function deleteDeliveryNoteDraft(actor: string, id: string): Promise<void> {
  await withActor(actor, async (tx) => {
    await lockDraft(tx, id);
    await tx.delete(drafts).where(eq(drafts.id, id));
  });
}

type Draft = typeof drafts.$inferSelect;

/** Inhalt des Lieferscheins aus dem Entwurf: Positionen der Bestätigung mit ihrer Nummer bzw. die eigenen (#390), ohne die ohne Menge */
export async function draftContent(q: Db | Tx, draft: Draft) {
  const replaces = await noteReference(q, draft.replacesId);
  const replacesInfo = replaces ? { replaces: { number: replaces.number, date: replaces.issueDate } } : {};
  if (!draft.orderConfirmationId) {
    const content = await freeDraftContent(q, draft);
    if (!content) throw new DeliveryNoteError("Wähle einen Kontakt oder trage den Empfänger ein.");
    return { confirmation: null, content: { ...content, ...replacesInfo } };
  }
  // Die offenen Mengen eines Korrekturentwurfs zeigt erst das Lesen (delivery-notes-read.ts); der Inhalt hier braucht sie nicht
  const { confirmation, order } = await orderState(q, draft.orderConfirmationId);
  const quantities = new Map(draft.lines.map((line) => [line.position, line.quantity]));
  const added = new Map(draft.lines.map((line) => [line.position, line.detail]));
  const doc = confirmation.document;
  // Die Lieferscheinnummer der Bestätigung nennt der Lieferschein nicht noch einmal
  const { despatchAdvice: _despatchAdvice, ...references } = doc.references ?? {};
  // ponytail: Eine Überschrift an einer ausgelassenen Position entfällt mit ihr, und gegliederte Nummern (2.1) rechnet der
  // Lieferschein aus seinen Positionen; bei Teillieferungen weichen sie dann ab (docs/angebote.md, Lieferscheine)
  const lines = order.filter((line) => (quantities.get(line.position) ?? 0) > 0).map((line) => ({ ...line, quantity: quantities.get(line.position)! }));
  const base = {
    number: confirmation.number,
    issueDate: confirmation.issueDate,
    date: draft.issueDate,
    deliveryDate: draft.deliveryDate,
    serviceFrom: doc.serviceFrom ?? null,
    seller: doc.seller,
    buyer: doc.buyer,
    contactId: confirmation.contactId,
    language: doc.language ?? "de",
    groupedNumbering: doc.groupedNumbering ?? false,
    references,
    deliveryAddress: draft.deliveryAddress,
    lines: lines.map((line) => ({
      ...line,
      detail: withDetail(line.detail ?? "", added.get(line.position)),
      itemNumber: line.itemNumber ?? "",
      heading: line.heading ?? "",
      subtotalAfter: line.subtotalAfter ?? false,
    })),
  };
  const content = await deliveryNoteContent(q, "auftragsbestaetigung", base, draft.note);
  // Die Positionen behalten die Nummer der Bestätigung; über sie zählt die Lieferung
  // Den angehängten Text behält die Zeile auch für sich, damit die REST-API zeigt, was sie angehängt hat
  const lineOf = (i: number) => {
    const position = lines[i]!.position;
    const addedDetail = added.get(position);
    return { position, ...(addedDetail ? { addedDetail } : {}) };
  };
  return {
    confirmation,
    content: {
      ...content,
      ...replacesInfo,
      lines: content.lines.map((line, i) => ({ ...line, ...lineOf(i) })),
    },
  };
}

/**
 * Festschreiben: Nummer nach dem Format aus den Einstellungen und PDF entstehen gemeinsam, der Entwurf weicht der
 * festgeschriebenen Zeile mit derselben id. Die Nummer kommt aus dem Nummernkreis (number-counter.ts, #3610); gerendert wird vor dem ersten Schreiben
 * mit Audit-Eintrag, damit die Hash-Kette nicht für das Setzen gesperrt bleibt. Mit `version` nur der Stand, den die
 * Person gespeichert hat (draft-version.ts).
 */
export async function finalizeDeliveryNote(actor: string, id: string, version?: string): Promise<{ id: string; number: string }> {
  return withActor(actor, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('haben.lieferscheine'))`);
    const draft = await lockDraft(tx, id);
    await assertDraftVersion(tx, "lieferschein", id, version, (message) => new DeliveryNoteError(message));
    // Eine Korrektur ersetzt nur einen Lieferschein, der inzwischen weder storniert noch selbst ersetzt ist (#2711)
    if (draft.replacesId) await changeableNote(tx, draft.replacesId);
    const { confirmation, content } = await draftContent(tx, draft);
    // Mit dem Lieferschein bleibt die Annahme des Angebots fest (setQuoteDecision); bis zum Commit ändert sie niemand
    // Nach zurückgenommener Annahme entsteht kein Lieferschein mehr, sonst hielte er eine Antwort fest, die es nicht mehr gibt
    if (confirmation?.quoteId) {
      const [quote] = await tx.select({ decision: schema.quotes.decision }).from(schema.quotes).where(eq(schema.quotes.id, confirmation.quoteId)).for("share");
      if (quote?.decision !== "angenommen") throw new DeliveryNoteError("Das Angebot zur Auftragsbestätigung ist nicht mehr angenommen.");
    }
    // Ein freier Entwurf von vor der Prüfung beim Speichern oder aus einem veralteten Tab: lieber nennen als still weglassen
    const withoutQuantity = draft.orderConfirmationId ? undefined : draft.lines.find((line) => line.quantity <= 0);
    if (withoutQuantity) throw new DeliveryNoteError(`Position ${withoutQuantity.position} hat keine Menge. Trag eine Menge über 0 ein oder entferne sie.`);
    if (content.lines.length === 0) throw new DeliveryNoteError("Mindestens eine Position mit Menge eintragen.");
    const numbered = await peekDocumentNumber(tx, "lieferschein", draft.issueDate, content.buyer.kundennummer);
    const { number, numberYear, numberCounter } = numbered;
    const document = { ...content, number };
    const pdf = await withCustomLayout("lieferschein", await loadLetterhead(tx), (letterhead) => buildDeliveryNotePdf({ ...document, ...letterhead }), tx);
    const pdfSha256 = await storeGeneratedPdf(tx, pdf);
    await takeDocumentNumber(tx, "lieferschein", numbered, draft.issueDate);
    await tx.insert(finals).values({
      id,
      number,
      numberYear,
      numberCounter,
      issueDate: draft.issueDate,
      contactId: confirmation ? confirmation.contactId : draft.contactId,
      orderConfirmationId: confirmation?.id ?? null,
      invoiceId: draft.invoiceId,
      replacesId: draft.replacesId,
      document,
      pdfSha256,
      externalSource: draft.externalSource,
      externalId: draft.externalId,
    });
    await tx.delete(drafts).where(eq(drafts.id, id));
    return { id, number };
  });
}
