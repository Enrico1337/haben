import { deliveryRemainder, overDeliveries } from "@haben/core";
import { buildDeliveryNoteDraftPdf } from "@haben/dokumente";
import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { loadLetterhead, withCustomLayout } from "../stammdaten/index.ts";
import { byReference, deliveredByConfirmation, draftContent, orderState, withDetail } from "./delivery-notes.ts";
import { DeliveryNoteError } from "./delivery-note-error.ts";
import { type InvoiceRef, invoiceRefs } from "./delivery-note-invoice.ts";
import { cancellationsAndReplacements } from "./delivery-notes-list.ts";
import { invoicedByPosition, invoicesOfConfirmation } from "./confirmation-invoice.ts";
import type { ExternalReference } from "./external-reference.ts";
import { generatedPdf } from "../../erzeugtes-pdf.ts";

/*
 * Lieferscheine lesen (#2479, #2433): einzeln mit Mengen, als Listen und als PDF, dazu der Lieferstand je Position einer
 * Auftragsbestätigung. Geschrieben wird in delivery-notes.ts.
 */

const drafts = schema.deliveryNoteDrafts;
const finals = schema.deliveryNotes;
const confirmations = schema.orderConfirmations;

type DraftRow = typeof drafts.$inferSelect;
type ConfirmationRow = typeof confirmations.$inferSelect;
type FinalRow = Pick<
  typeof finals.$inferSelect,
  "id" | "number" | "issueDate" | "contactId" | "orderConfirmationId" | "invoiceId" | "replacesId" | "document" | "externalSource" | "externalId"
>;

/** Verweis auf einen Lieferschein für Storno und Korrektur (#2711) */
type NoteRef = { id: string; number: string };

/** Freier Entwurf (#390): Empfänger und Positionen stehen in ihm selbst, ohne bestellte und gelieferte Mengen */
function freeDraftNote(draft: DraftRow, customer: string, replaces: NoteRef | null, invoice: InvoiceRef | null) {
  const lines = draft.lines.map((line) => ({
    position: line.position,
    description: line.description ?? "",
    unit: line.unit ?? "",
    itemNumber: line.itemNumber ?? "",
    ordered: null,
    delivered: null,
    quantity: line.quantity,
    addedDetail: "",
    baseDetail: "",
    detail: line.detail ?? "",
    heading: line.heading ?? "",
    subtotalAfter: line.subtotalAfter ?? false,
  }));
  return {
    status: "draft" as const,
    id: draft.id,
    number: null,
    issueDate: draft.issueDate,
    deliveryDate: draft.deliveryDate,
    note: draft.note,
    deliveryAddress: draft.deliveryAddress,
    externalSource: draft.externalSource,
    externalId: draft.externalId,
    confirmation: null,
    invoice,
    customer,
    contactId: draft.contactId,
    recipient: draft.recipient,
    replaces,
    lines,
    overDeliveries: [],
  };
}

function draftNote(draft: DraftRow, confirmation: ConfirmationRow, delivered: Map<string, number>, replaces: NoteRef | null) {
  const byPosition = new Map(draft.lines.map((line) => [line.position, line]));
  const lines = confirmation.document.lines.map((line) => ({
    position: line.position,
    description: line.description,
    itemNumber: line.itemNumber ?? "",
    unit: line.unit,
    ordered: line.quantity,
    delivered: delivered.get(`${confirmation.id}:${line.position}`) ?? 0,
    quantity: byPosition.get(line.position)?.quantity ?? 0,
    addedDetail: byPosition.get(line.position)?.detail ?? "",
    /** Text der Position in der Bestätigung; der angehängte kommt in einer neuen Zeile dazu */
    baseDetail: line.detail ?? "",
    detail: withDetail(line.detail ?? "", byPosition.get(line.position)?.detail),
  }));
  return {
    status: "draft" as const,
    id: draft.id,
    number: null,
    issueDate: draft.issueDate,
    deliveryDate: draft.deliveryDate,
    note: draft.note,
    deliveryAddress: draft.deliveryAddress,
    externalSource: draft.externalSource,
    externalId: draft.externalId,
    confirmation: { id: confirmation.id, number: confirmation.number, customer: confirmation.document.buyer.name, land: confirmation.document.buyer.land },
    invoice: null,
    customer: confirmation.document.buyer.name,
    contactId: confirmation.contactId,
    recipient: null,
    replaces,
    lines,
    overDeliveries: overDeliveries(lines),
  };
}

function finalNote(row: FinalRow, cancelled: string | null, replacedBy: NoteRef | null, replaces: NoteRef | null) {
  const { document } = row;
  return {
    status: "final" as const,
    id: row.id,
    number: row.number,
    issueDate: row.issueDate,
    deliveryDate: document.deliveryDate,
    note: document.note ?? "",
    deliveryAddress: document.deliveryAddress ?? null,
    externalSource: row.externalSource,
    externalId: row.externalId,
    cancelled,
    replacedBy,
    replaces,
    // Ohne Bestätigung (#390) ist der Kunde der Empfänger aus dem Dokument
    confirmation:
      row.orderConfirmationId && document.reference
        ? { id: row.orderConfirmationId, number: document.reference.number, customer: document.buyer.name, land: document.buyer.land }
        : null,
    invoice: row.invoiceId && document.reference ? { id: row.invoiceId, number: document.reference.number } : null,
    customer: document.buyer.name,
    contactId: row.contactId,
    recipient: null,
    lines: document.lines.map(({ addedDetail, ...line }) => ({
      ...line,
      detail: line.detail ?? "",
      addedDetail: addedDetail ?? "",
      baseDetail: "",
      ordered: null,
      delivered: null,
    })),
    overDeliveries: [],
  };
}

/**
 * Lieferscheine zu diesen Ids in ihrer Reihenfolge, Entwürfe mit Mengen je Position der Bestätigung; unbekannte fehlen.
 * Höchstens fünf Abfragen, dazu eine je Korrekturentwurf (Seite der REST-API, #2433, #2711).
 */
export async function getDeliveryNotes(ids: string[]) {
  if (ids.length === 0) return [];
  const [draftRows, finalRows] = await Promise.all([
    db.select().from(drafts).where(inArray(drafts.id, ids)),
    db
      .select({
        id: finals.id,
        number: finals.number,
        issueDate: finals.issueDate,
        contactId: finals.contactId,
        orderConfirmationId: finals.orderConfirmationId,
        invoiceId: finals.invoiceId,
        replacesId: finals.replacesId,
        document: finals.document,
        externalSource: finals.externalSource,
        externalId: finals.externalId,
      })
      .from(finals)
      .where(inArray(finals.id, ids)),
  ]);
  const confirmationIds = [...new Set(draftRows.flatMap((d) => (d.orderConfirmationId ? [d.orderConfirmationId] : [])))];
  const finalIds = finalRows.map((f) => f.id);
  const predecessorIds = [...new Set([...draftRows, ...finalRows].flatMap((row) => (row.replacesId ? [row.replacesId] : [])))];
  // Kunde eines freien Entwurfs (#390): der eingetippte Empfänger oder der Name des Kontakts
  const contactIds = [...new Set(draftRows.flatMap((d) => (d.contactId ? [d.contactId] : [])))];
  const invoiceIds = [...new Set(draftRows.flatMap((d) => (d.invoiceId ? [d.invoiceId] : [])))];
  const [confirmationRows, delivered, { cancelled, replacedBy }, predecessors, contactRows, invoiceOf] = await Promise.all([
    confirmationIds.length ? db.select().from(confirmations).where(inArray(confirmations.id, confirmationIds)) : [],
    deliveredByConfirmation(db, confirmationIds),
    cancellationsAndReplacements(finalIds),
    predecessorIds.length ? db.select({ id: finals.id, number: finals.number }).from(finals).where(inArray(finals.id, predecessorIds)) : [],
    contactIds.length
      ? db.select({ id: schema.contacts.id, name: schema.contacts.name }).from(schema.contacts).where(inArray(schema.contacts.id, contactIds))
      : [],
    invoiceRefs(invoiceIds),
  ]);
  const contactName = new Map(contactRows.map((k) => [k.id, k.name]));
  const confirmationOf = new Map(confirmationRows.map((c) => [c.id, c]));
  const predecessorNumber = new Map(predecessors.map((row) => [row.id, row.number]));
  const ref = (id: string | null): NoteRef | null => (id ? { id, number: predecessorNumber.get(id) ?? "" } : null);
  // Der Korrekturentwurf zählt seinen Vorgänger nicht als geliefert; je solchem Entwurf eine eigene Abfrage (selten)
  const deliveredForDraft = new Map<string, Map<string, number>>();
  for (const draft of draftRows) {
    if (draft.replacesId && draft.orderConfirmationId)
      deliveredForDraft.set(draft.id, await deliveredByConfirmation(db, [draft.orderConfirmationId], draft.replacesId));
  }
  const notes = new Map<string, ReturnType<typeof draftNote> | ReturnType<typeof freeDraftNote> | ReturnType<typeof finalNote>>([
    ...draftRows.map(
      (d) =>
        [
          d.id,
          d.orderConfirmationId
            ? draftNote(d, confirmationOf.get(d.orderConfirmationId)!, deliveredForDraft.get(d.id) ?? delivered, ref(d.replacesId))
            : freeDraftNote(d, d.recipient?.name ?? contactName.get(d.contactId ?? "") ?? "", ref(d.replacesId), invoiceOf.get(d.invoiceId ?? "") ?? null),
        ] as const,
    ),
    ...finalRows.map((f) => [f.id, finalNote(f, cancelled(f.id), replacedBy(f.id), ref(f.replacesId))] as const),
  ]);
  return ids.flatMap((id) => notes.get(id) ?? []);
}

/** Entwurf mit Mengen je Position der Bestätigung oder festgeschriebener Lieferschein; null, wenn es ihn nicht gibt */
export async function getDeliveryNote(id: string) {
  const [note] = await getDeliveryNotes([id]);
  return note ?? null;
}

/**
 * Lieferscheine zu einer Bestätigung, zu den Bestätigungen eines Angebots oder zu einer Rechnung (#2995), Entwürfe zuerst,
 * dann die festgeschriebenen absteigend nach Nummer
 */
export async function listDeliveryNotes(filter: { confirmationId: string } | { quoteId: string } | { invoiceId: string }) {
  const of = (table: typeof drafts | typeof finals) =>
    "invoiceId" in filter
      ? eq(table.invoiceId, filter.invoiceId)
      : "confirmationId" in filter
        ? eq(table.orderConfirmationId, filter.confirmationId)
        : sql`${table.orderConfirmationId} in (select ${confirmations.id} from ${confirmations} where ${confirmations.quoteId} = ${filter.quoteId})`;
  const [open, done] = await Promise.all([
    db
      .select({ id: drafts.id, issueDate: drafts.issueDate, confirmationId: drafts.orderConfirmationId, replacesId: drafts.replacesId })
      .from(drafts)
      .where(of(drafts))
      .orderBy(desc(drafts.createdAt)),
    db
      .select({ id: finals.id, number: finals.number, issueDate: finals.issueDate, confirmationId: finals.orderConfirmationId, replacesId: finals.replacesId })
      .from(finals)
      .where(of(finals))
      .orderBy(desc(finals.issueDate), desc(finals.createdAt)),
  ]);
  const [{ cancelled, replacedBy }, predecessors] = await Promise.all([
    cancellationsAndReplacements(done.map((n) => n.id)),
    [...open, ...done].some((n) => n.replacesId)
      ? db
          .select({ id: finals.id, number: finals.number })
          .from(finals)
          .where(inArray(finals.id, [...new Set([...open, ...done].flatMap((n) => (n.replacesId ? [n.replacesId] : [])))]))
      : [],
  ]);
  const predecessorNumber = new Map(predecessors.map((row) => [row.id, row.number]));
  const replacesNumber = (replacesId: string | null) => (replacesId ? (predecessorNumber.get(replacesId) ?? null) : null);
  return [
    ...open.map((d) => ({
      ...d,
      number: null,
      status: "draft" as const,
      cancelled: null,
      replacedBy: null,
      replacesNumber: replacesNumber(d.replacesId),
    })),
    ...done.map((n) => ({
      ...n,
      status: "final" as const,
      cancelled: cancelled(n.id),
      replacedBy: replacedBy(n.id)?.number ?? null,
      replacesNumber: replacesNumber(n.replacesId),
    })),
  ];
}

/**
 * Seite der Lieferscheine für die REST-API (#2433): Entwürfe zuerst, neueste vorn, dann die festgeschriebenen absteigend
 * nach Nummer; wahlweise zu einer Bestätigung, in einem Status oder zu einer externen Referenz. Nur die Ids, den Inhalt
 * liest getDeliveryNote.
 */
export async function listDeliveryNoteIds(query: {
  confirmationId?: string;
  status?: "draft" | "final";
  reference?: ExternalReference;
  limit: number;
  offset: number;
}) {
  const where = (table: typeof drafts | typeof finals) =>
    and(
      query.confirmationId ? eq(table.orderConfirmationId, query.confirmationId) : undefined,
      query.reference ? byReference(table, query.reference) : undefined,
    );
  const withDrafts = query.status !== "final";
  const withFinals = query.status !== "draft";
  const [[draftCount], [finalCount]] = await Promise.all([
    withDrafts ? db.select({ n: count() }).from(drafts).where(where(drafts)) : [{ n: 0 }],
    withFinals ? db.select({ n: count() }).from(finals).where(where(finals)) : [{ n: 0 }],
  ]);
  const draftTotal = draftCount!.n;
  // Entwürfe füllen die Seite zuerst, der Rest kommt aus den festgeschriebenen
  const draftIds = withDrafts
    ? await db
        .select({ id: drafts.id })
        .from(drafts)
        .where(where(drafts))
        .orderBy(desc(drafts.createdAt), desc(drafts.id))
        .limit(query.limit)
        .offset(query.offset)
    : [];
  const rest = query.limit - draftIds.length;
  const finalIds =
    withFinals && rest > 0
      ? await db
          .select({ id: finals.id })
          .from(finals)
          .where(where(finals))
          .orderBy(desc(finals.issueDate), desc(finals.createdAt))
          .limit(rest)
          .offset(Math.max(0, query.offset - draftTotal))
      : [];
  return { ids: [...draftIds, ...finalIds].map((r) => r.id), total: draftTotal + finalCount!.n, limit: query.limit, offset: query.offset };
}

/**
 * Lieferstand einer Bestätigung (#2433): je Position bestätigt, geliefert (nur festgeschriebene Lieferscheine), in
 * Entwürfen und offen, dazu die Bezüge auf Angebot, Lieferscheine und die Rechnungen zum Angebot. null ohne Bestätigung.
 */
export async function confirmationDeliveryState(confirmationId: string) {
  const [exists] = await db.select({ id: confirmations.id, quoteId: confirmations.quoteId }).from(confirmations).where(eq(confirmations.id, confirmationId));
  if (!exists) return null;
  const [{ confirmation, order }, draftRows, notes, invoiced] = await Promise.all([
    orderState(db, confirmationId),
    // Ein Korrekturentwurf ersetzt einen Lieferschein und zählt nicht zusätzlich als Entwurf (#2711)
    db
      .select({ lines: drafts.lines })
      .from(drafts)
      .where(and(eq(drafts.orderConfirmationId, confirmationId), isNull(drafts.replacesId))),
    listDeliveryNotes({ confirmationId }),
    invoicedByPosition(db, confirmationId),
  ]);
  const inDrafts = new Map<number, number>();
  for (const { lines } of draftRows) for (const line of lines) inDrafts.set(line.position, (inDrafts.get(line.position) ?? 0) + line.quantity);
  const [quote] = exists.quoteId
    ? await db.select({ id: schema.quotes.id, number: schema.quotes.number }).from(schema.quotes).where(eq(schema.quotes.id, exists.quoteId))
    : [];
  const invoices = await invoicesOfConfirmation(confirmationId, exists.quoteId);
  const doc = confirmation.document;
  return {
    // Texte und Leistungszeitraum für eine Auftragsverwaltung, die daraus Kommission und Liefertermin liest
    texts: {
      intro: doc.intro ?? "",
      note: doc.note ?? "",
      buyerOrderReference: doc.references?.buyerOrder ?? "",
      serviceFrom: doc.serviceFrom ?? null,
      serviceTo: doc.serviceTo ?? null,
    },
    lines: order.map((line) => ({
      position: line.position,
      description: line.description,
      itemNumber: line.itemNumber ?? "",
      unit: line.unit,
      net: line.net,
      confirmed: line.quantity,
      delivered: line.delivered,
      inDrafts: inDrafts.get(line.position) ?? 0,
      open: deliveryRemainder(line.quantity, line.delivered),
      invoiced: invoiced.final.get(line.position) ?? 0,
      invoicedInDrafts: invoiced.drafts.get(line.position) ?? 0,
    })),
    quote: quote ? { id: quote.id, number: quote.number } : null,
    invoices,
    deliveryNotes: notes.map((n) => ({ id: n.id, number: n.number, status: n.status })),
  };
}

/** PDF: gespeichert, beim Entwurf frisch gesetzt mit „ENTWURF“ */
export async function deliveryNoteFile(id: string): Promise<{ pdf: Uint8Array; filename: string }> {
  const [row] = await db
    .select({ pdf: finals.pdf, sha256: finals.pdfSha256, number: finals.number, language: sql<string>`${finals.document} ->> 'language'` })
    .from(finals)
    .where(eq(finals.id, id));
  if (row)
    return { pdf: (await generatedPdf(row.pdf, row.sha256))!, filename: `${row.language === "en" ? "Delivery-note" : "Lieferschein"}-${row.number}.pdf` };
  const [draft] = await db.select().from(drafts).where(eq(drafts.id, id));
  if (!draft) throw new DeliveryNoteError("Lieferschein nicht gefunden.");
  const { content } = await draftContent(db, draft);
  return withCustomLayout("lieferschein", await loadLetterhead(), (letterhead) => buildDeliveryNoteDraftPdf({ ...content, ...letterhead }));
}
