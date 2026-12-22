import { isSevOrderImportable, lexDate, lexToCents, type SevDocumentPos, type SevdeskClient, type SevOrder } from "@haben/import";
import { and, between, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { ORDER_KINDS, orderSourceName } from "../../../lib/auftraege.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { textebeneAnfrage } from "../../db/volltext.ts";
import { UserError } from "../../errors.ts";
import { loadFile, storeFile } from "../../storage.ts";
import { storeLegacyOrder } from "./legacy-store.ts";
import { archivPdfIds } from "./search.ts";
import { yearEnd, yearStart } from "./jahr.ts";

export { ORDER_KINDS, ORDER_STATUSES } from "../../../lib/auftraege.ts";
export class OrderArchiveError extends UserError {}

/** Wie der Sicherungsplan der Web-Oberfläche (isSevOrderImportable), damit beide dieselben Aufträge abrufen */
export function isImportableOrder(order: SevOrder): order is SevOrder & { orderType: keyof typeof ORDER_KINDS } {
  return isSevOrderImportable(order) && Object.hasOwn(ORDER_KINDS, order.orderType);
}

/**
 * Nur Metadaten-Endpunkte: getPdf kann laut OpenAPI den Quellvorgang verändern. `loadPositions` liefert die Positionen, im
 * Umzug aus dem Massenabruf; ohne sie je Auftrag über die API.
 */
export async function importOrder(
  actor: string,
  importId: string,
  client: SevdeskClient,
  order: SevOrder,
  loadPositions: (orderId: string) => Promise<SevDocumentPos[]> = (id) => client.orderPositions(id),
): Promise<boolean> {
  if (!isImportableOrder(order)) return false;
  const externalId = String(order.id);
  const [existing] = await db
    .select({ id: schema.legacyOrderDocuments.id })
    .from(schema.legacyOrderDocuments)
    .where(eq(schema.legacyOrderDocuments.externalId, externalId));
  if (existing) return false;
  const date = lexDate(order.orderDate);
  if (!date) throw new OrderArchiveError(`Auftragsdokument ${externalId}: Belegdatum fehlt oder ist ungültig.`);
  const currency = order.currency?.trim().toUpperCase() || "EUR";
  // sevDesk Model_OrderResponse: sum*ForeignCurrency sind die Summen in Fremdwährung;
  // fehlende Fremdwährungswerte niemals als EUR-Basisbeträge mit anderem Währungscode anzeigen.
  const foreign = currency !== "EUR";
  const positions = await loadPositions(externalId);
  const relatedObjects = await client.orderRelatedObjects(externalId);
  return withActor(actor, async (tx) => {
    const [contact] = order.contact
      ? await tx
          .select({ id: schema.contacts.id, name: schema.contacts.name })
          .from(schema.contacts)
          .where(eq(schema.contacts.sevdeskId, String(order.contact.id)))
      : [];
    const amount = (value: string | number | null | undefined) => {
      if (value == null || String(value).trim() === "") return null;
      const number = typeof value === "number" ? value : Number(value.replace(",", "."));
      if (!Number.isFinite(number) || !Number.isSafeInteger(lexToCents(number))) throw new OrderArchiveError("Ungültiger Quellbetrag im Auftragsdokument.");
      return lexToCents(number);
    };
    const row = await storeLegacyOrder(
      tx,
      {
        externalId,
        importId,
        kind: order.orderType,
        number: order.orderNumber ?? "",
        date,
        status: String(order.status),
        contactId: contact?.id ?? null,
        contactName: order.address?.split(/\r?\n/)[0]?.trim() || contact?.name || "",
        currency,
        net: amount(foreign ? order.sumNetForeignCurrency : order.sumNet),
        tax: amount(foreign ? order.sumTaxForeignCurrency : order.sumTax),
        gross: amount(foreign ? order.sumGrossForeignCurrency : order.sumGross),
        raw: { order, positions, relatedObjects },
      },
      [],
    );
    return Boolean(row);
  });
}

export async function orderArchiveYears(): Promise<number[]> {
  // Kalenderjahr: Archivjahr (SQL)
  const rows = await db.selectDistinct({ year: sql<number>`extract(year from ${schema.legacyOrderDocuments.date})::int` }).from(schema.legacyOrderDocuments);
  return rows.map((r) => r.year).sort((a, b) => b - a);
}

export async function orderArchiveOverview() {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      // Fester äußerer Tabellenbezug: Drizzle kürzt interpolierte Spalten in Einzeltabellen-SELECTs auf „id“.
      withoutPdf: sql<number>`count(*) filter (where not exists (select 1 from legacy_order_files f where f.order_id = legacy_order_documents.id))::int`,
    })
    .from(schema.legacyOrderDocuments);
  return { count: row?.count ?? 0, withoutPdf: row?.withoutPdf ?? 0, years: await orderArchiveYears() };
}

/** Dokumentarten mit Treffern im gewählten Jahr für Auswahl und Zähler im Archiv. */
export function orderKindCounts(year: number) {
  const o = schema.legacyOrderDocuments;
  return db
    .select({ kind: o.kind, count: count() })
    .from(o)
    .where(between(o.date, yearStart(year), yearEnd(year)))
    .groupBy(o.kind);
}

export async function listOrderDocuments(filter: { year: number; search: string; kind?: keyof typeof ORDER_KINDS }) {
  const o = schema.legacyOrderDocuments;
  const term = filter.search.trim();
  const anfrage = textebeneAnfrage(term);
  return db
    .select({
      id: o.id,
      kind: o.kind,
      number: o.number,
      date: o.date,
      contactName: o.contactName,
      status: o.status,
      currency: o.currency,
      gross: o.gross,
      files: sql<number>`(select count(*)::int from legacy_order_files f where f.order_id = legacy_order_documents.id)`,
    })
    .from(o)
    .where(
      and(
        between(o.date, yearStart(filter.year), yearEnd(filter.year)),
        filter.kind ? eq(o.kind, filter.kind) : undefined,
        term
          ? or(
              ilike(o.number, `%${term}%`),
              ilike(o.contactName, `%${term}%`),
              // Ab drei Zeichen Text auch im Text der PDFs (#2160)
              anfrage === null ? undefined : inArray(o.id, archivPdfIds("auftrag", anfrage)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(o.date), desc(o.number), desc(o.id));
}

export async function orderDocumentDetail(id: string) {
  const [document] = await db.select().from(schema.legacyOrderDocuments).where(eq(schema.legacyOrderDocuments.id, id));
  if (!document) return null;
  const files = await db.select().from(schema.legacyOrderFiles).where(eq(schema.legacyOrderFiles.orderId, id)).orderBy(schema.legacyOrderFiles.createdAt);
  const attempts = await db
    .select()
    .from(schema.legacyOrderPdfAttempts)
    .where(eq(schema.legacyOrderPdfAttempts.orderId, id))
    .orderBy(schema.legacyOrderPdfAttempts.createdAt);
  const { raw, ...fields } = document;
  const text = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : "");
  // sevDesk liefert positions, FastBill ITEMS und Papierkram line_items.
  const items = fields.source === "papierkram" ? raw.line_items : [raw.positions, raw.ITEMS].find(Array.isArray);
  const positions = Array.isArray(items)
    ? items
        .filter((p): p is Record<string, unknown> => Boolean(p) && typeof p === "object")
        .map((p, index) => ({
          id: text(p.id ?? p.ESTIMATE_ITEM_ID) || String(index),
          name: text(p.name ?? p.DESCRIPTION),
          quantity: text(p.quantity ?? p.QUANTITY),
          price: text(fields.source === "papierkram" && raw.gross === true ? p.price_gross : (p.price ?? p.UNIT_PRICE)),
          taxRate: text(fields.source === "papierkram" ? p.vat_rate : (p.taxRate ?? p.VAT_PERCENT)),
          text: text(fields.source === "papierkram" ? p.description : p.text),
        }))
    : [];
  return {
    document: {
      ...fields,
      sourceName: orderSourceName(fields.source, text(raw.sourceName)),
      sourceExternalId: fields.source === "import" ? text(raw.externalId) : fields.externalId,
      positions,
      relatedObjects: JSON.stringify(raw.relatedObjects ?? []),
    },
    files,
    attempts: attempts.map(({ before, after, ...attempt }) => ({ ...attempt, states: JSON.stringify({ before, after }, null, 2) })),
  };
}

export async function orderDocumentFile(id: string) {
  const [file] = await db.select().from(schema.legacyOrderFiles).where(eq(schema.legacyOrderFiles.id, id));
  return file ? { ...file, bytes: await loadFile(file.sha256) } : null;
}

/** Anhängen statt Ersetzen: auch manuell nachgereichte Original-PDFs bleiben als eigener Stand erhalten. */
export async function attachOrderPdf(actor: string, orderId: string, file: { bytes: Uint8Array; filename: string }) {
  if (file.bytes.byteLength === 0 || file.bytes.byteLength > 20 * 1024 * 1024 || !Buffer.from(file.bytes.subarray(0, 5)).equals(Buffer.from("%PDF-")))
    throw new OrderArchiveError("Bitte eine PDF-Datei mit höchstens 20 MB auswählen.");
  const [document] = await db
    .select({ id: schema.legacyOrderDocuments.id })
    .from(schema.legacyOrderDocuments)
    .where(eq(schema.legacyOrderDocuments.id, orderId));
  if (!document) throw new OrderArchiveError("Archivdokument nicht gefunden.");
  return withActor(actor, async (tx) => {
    const sha256 = await storeFile(file.bytes, tx);
    const [row] = await tx
      .insert(schema.legacyOrderFiles)
      .values({
        orderId,
        filename: file.filename.slice(0, 200),
        mimeType: "application/pdf",
        sha256,
        size: file.bytes.byteLength,
        origin: "manuell",
      })
      .onConflictDoNothing({ target: [schema.legacyOrderFiles.orderId, schema.legacyOrderFiles.sha256] })
      .returning({ id: schema.legacyOrderFiles.id });
    return { added: Boolean(row) };
  });
}
