import { invoiceDueDate, mitFestemSatz } from "@haben/core";
import type { z } from "zod";
import {
  createDraftForReference,
  findInvoiceByReference,
  createDraft,
  defaultSkonto,
  deleteDraft,
  draftInputOf,
  draftSchema,
  getInvoice,
  listInvoices,
  newDraftDefaults,
  rechnungZahlungen,
  updateDraft,
  type Invoice,
  type InvoiceLine,
  type Zahlungszeile,
} from "../rechnungen/index.ts";
import { getContact, listMandates, loadCompany, type Contact } from "../stammdaten/index.ts";
import { fail, noContent, notFound, ok, validate, type ApiRequest, type ApiResult } from "./http.ts";
import { kundenSteuer } from "./kontakt-steuer.ts";
import { deliveryAddressOf, draftCreateSchema, draftPatchSchema, invoiceQuerySchema, type invoiceSchema, type invoiceSummarySchema } from "./schemas.ts";

/*
 * Rechnungen über die REST-API: alle lesen, Entwürfe anlegen, ändern und löschen. Festschreiben und Versenden nur für
 * Entwürfe einer externen Quelle mit eigenem Recht (invoice-finalize.ts, #1918); Buchen, Stornieren und Korrigieren bleiben
 * wegen GoBD ein Klick in Haben, auf den `url` in jeder Antwort zeigt.
 */

type Summary = z.output<typeof invoiceSummarySchema>;
type ListRow = Awaited<ReturnType<typeof listInvoices>>[number];

export const INVOICE_NOT_FOUND = "Rechnung nicht gefunden.";
export const LOCKED = "Die Rechnung ist festgeschrieben und kann über die API nicht geändert oder gelöscht werden. Korrekturen gehen in Haben per Storno.";

function summaryOut(row: ListRow, baseUrl: string): Summary {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    listStatus: row.listStatus,
    number: row.number,
    contactId: row.contactId,
    customer: row.customer,
    issueDate: row.issueDate,
    dueDate: row.dueDate,
    net: row.net,
    gross: row.gross,
    paid: row.paid,
    open: row.open,
    externalSource: row.externalSource,
    externalId: row.externalId,
    paymentReference: row.paymentReference,
    recurringId: row.recurringId,
    recurringDate: row.recurringDate,
    url: `${baseUrl}/rechnungen/${row.id}`,
  };
}

function invoiceOut(row: ListRow, invoice: Invoice, lines: InvoiceLine[], payments: Zahlungszeile[], baseUrl: string): z.output<typeof invoiceSchema> {
  return {
    ...summaryOut(row, baseUrl),
    correctsId: invoice.correctsId,
    replacesInvoiceId: invoice.replacesInvoiceId,
    quoteId: invoice.quoteId,
    serviceFrom: invoice.serviceFrom,
    serviceTo: invoice.serviceTo,
    paymentTermDays: invoice.paymentTermDays,
    paymentMethod: invoice.paymentMethod,
    sepaMandateId: invoice.sepaMandateId,
    paidVia: invoice.paidVia,
    paidOn: invoice.paidOn,
    skonto: invoice.skonto,
    format: invoice.format,
    intro: invoice.intro,
    note: invoice.note,
    propertyRetention: invoice.propertyRetention,
    attachmentsInEInvoice: invoice.attachmentsInEInvoice,
    buyerOrderReference: invoice.buyerOrderReference,
    sellerOrderReference: invoice.sellerOrderReference,
    despatchAdviceReference: invoice.despatchAdviceReference,
    deliveryAddress: deliveryAddressOf(invoice),
    language: invoice.language,
    taxTreatment: invoice.taxTreatment,
    exemptionReason: invoice.exemptionReason,
    taxDetails: invoice.taxDetails,
    priceMode: invoice.priceMode,
    currency: invoice.currency,
    exchangeRate: invoice.exchangeRate,
    tax: invoice.tax,
    lines: lines.map(
      ({ position, description, detail, itemNumber, quantity, unit, unitPrice, taxRate, net, arbeitskosten, heading, subtotalAfter, hidePrice }) => ({
        position,
        description,
        detail,
        itemNumber,
        quantity,
        unit,
        unitPrice,
        taxRate,
        net,
        arbeitskosten,
        heading,
        subtotalAfter,
        hidePrice,
      }),
    ),
    createdAt: invoice.createdAt.toISOString(),
    updatedAt: invoice.updatedAt.toISOString(),
    lockedAt: invoice.lockedAt?.toISOString() ?? null,
    payments,
  };
}

/** Rechnung mit Positionen und Stand aus der Rechnungsliste, oder null */
async function loadInvoice(id: string, today: string) {
  const [detail, [row], payments] = await Promise.all([getInvoice(id), listInvoices(today, id), rechnungZahlungen(id)]);
  return detail && row ? { ...detail, row, payments } : null;
}

/** Die Rechnung, wie GET /rechnungen/{id} sie liefert, oder null */
export async function invoiceBody(id: string, request: Pick<ApiRequest, "today" | "baseUrl">): Promise<z.output<typeof invoiceSchema> | null> {
  const loaded = await loadInvoice(id, request.today);
  return loaded ? invoiceOut(loaded.row, loaded.invoice, loaded.lines, loaded.payments, request.baseUrl) : null;
}

async function respondWith(id: string, request: ApiRequest, status = 200, headers: Record<string, string> = {}): Promise<ApiResult> {
  const body = await invoiceBody(id, request);
  return body ? ok(body, status, headers) : notFound(INVOICE_NOT_FOUND);
}

const location = (id: string) => ({ Location: `/api/v1/rechnungen/${id}` });

/** Die angelegte Rechnung, Location führt zu ihr */
export function respondCreated(id: string, request: ApiRequest): Promise<ApiResult> {
  return respondWith(id, request, 201, location(id));
}

/**
 * Antwort, wenn die externe Referenz schon eine Rechnung trägt, für jeden Weg, der mit Referenz anlegt (Entwurf, aus dem
 * Angebot, zur Auftragsbestätigung), auch wenn eine gleichzeitige Anfrage gewonnen hat: die Rechnung unverändert mit 200.
 * Ist sie storniert, 409 (#1315), sonst hielte ein Shop die stornierte Rechnung für die zur Bestellung. Storniert heißt wie
 * in der Rechnungsliste: Es gibt ein festgeschriebenes Storno; eine Korrektur hebt die Rechnung nicht auf.
 */
export async function respondToReference(id: string, request: ApiRequest): Promise<ApiResult> {
  const body = await invoiceBody(id, request);
  if (!body) return notFound(INVOICE_NOT_FOUND);
  if (body.listStatus !== "storniert") return ok(body, 200, location(id));
  return fail(
    "conflict",
    `Die Rechnung ${body.number} (ID ${id}) zu dieser externen Referenz ist storniert; die Referenz bleibt bei ihr. Eine neue Rechnung legst du ohne die Referenz an; ersetzt sie die stornierte unverändert, nennt sie diese in replacesInvoiceId.`,
    { existingId: id },
  );
}

/** Unbekannter Kontakt als 422; ob er Kunde ist, prüft das Modul beim Schreiben */
export async function contactProblem(contactId: string | null | undefined): Promise<ApiResult | null> {
  if (!contactId || (await getContact(contactId))) return null;
  return fail("unprocessable", "Kontakt nicht gefunden. Erst über /kontakte anlegen.");
}

/** Skonto gibt es nur auf Rechnungen in Euro; ohne Angabe ist die Währung Euro */
function isEuro(currency: unknown): boolean {
  return (
    String(currency ?? "EUR")
      .trim()
      .toUpperCase() === "EUR"
  );
}

/**
 * Lastschrift wie im Editor: Skonto geht nicht zusammen mit Lastschrift (directDebitIssues); ohne `sepaMandateId` gilt das
 * einzige Mandat des Kunden, das am Einzugstag (Fälligkeit) gültig ist. Ob ein genanntes Mandat zum Kunden gehört, prüft
 * das Modul beim Schreiben (draftMandateProblem).
 */
async function lastschriftProblem(input: z.output<typeof draftSchema>): Promise<ApiResult | null> {
  if (input.paymentMethod !== "lastschrift") return null;
  if (input.skonto?.length) return fail("unprocessable", "Skonto und Lastschrift gehen nicht zusammen: eingezogen wird der volle Betrag.");
  if (input.sepaMandateId) return null;
  if (!input.contactId) return fail("unprocessable", "Für die Lastschrift fehlt der Kunde (contactId).");
  const dueDate = invoiceDueDate(input.issueDate, input.paymentTermDays, (await loadCompany()).bundesland);
  const valid = (await listMandates(input.contactId, dueDate)).filter((mandate) => mandate.status.art === "gueltig");
  const day = dueDate.split("-").reverse().join(".");
  if (valid.length === 0)
    return fail("unprocessable", `Der Kunde hat am Einzugstag ${day} kein gültiges Lastschriftmandat. Lege es in Haben an oder nenne sepaMandateId.`);
  if (valid.length > 1) {
    return fail(
      "unprocessable",
      `Der Kunde hat am Einzugstag ${day} mehrere gültige Lastschriftmandate. Nenne sepaMandateId (${valid.map((m) => m.id).join(", ")}).`,
    );
  }
  input.sepaMandateId = valid[0]!.id;
  return null;
}

/** Vorgaben eines Kunden wie im Rechnungseditor (chooseContact): sein Format, mit Leitweg-ID XRechnung, und seine Sprache */
function contactDefaults(contact: Contact | undefined): { format?: NonNullable<Contact["defaultFormat"]>; language?: Contact["language"] } {
  if (!contact) return {};
  const format = contact.defaultFormat ?? (contact.leitwegId ? "xrechnung-cii" : null);
  return { ...(format ? { format } : {}), language: contact.language };
}

export async function listInvoicesHandler(request: ApiRequest): Promise<ApiResult> {
  const query = validate(invoiceQuerySchema, request.query);
  if ("failure" in query) return query.failure;
  const { status, kind, externalSource, externalId, limit, offset } = query.data;
  // Zod nimmt die UUID auch in Großbuchstaben an, Postgres liefert sie klein
  const contactId = query.data.contactId?.toLowerCase();
  const recurringId = query.data.recurringId?.toLowerCase();
  const rows = (await listInvoices(request.today)).filter(
    (row) =>
      (!status || row.status === status) &&
      (!kind || row.kind === kind) &&
      (!contactId || row.contactId === contactId) &&
      (!externalSource || row.externalSource === externalSource) &&
      (!externalId || row.externalId === externalId) &&
      (!recurringId || row.recurringId === recurringId),
  );
  return ok({ data: rows.slice(offset, offset + limit).map((row) => summaryOut(row, request.baseUrl)), total: rows.length, limit, offset });
}

export async function getInvoiceHandler(request: ApiRequest): Promise<ApiResult> {
  return respondWith(request.params.id!, request);
}

/**
 * Neuer Entwurf mit den Vorgaben der Oberfläche (Zahlungsziel, Skonto, Format, Steuer des Kunden oder aus den Firmendaten). Mit externer
 * Referenz idempotent: gibt es sie schon, kommt diese Rechnung unverändert mit 200 zurück statt eines Duplikats, eine
 * stornierte als 409 (respondToReference).
 */
export async function createInvoiceHandler(request: ApiRequest): Promise<ApiResult> {
  const shape = validate(draftCreateSchema, request.body);
  if ("failure" in shape) return shape.failure;
  const problem = await contactProblem(shape.data.contactId);
  if (problem) return problem;
  const contact = shape.data.contactId ? (await getContact(shape.data.contactId))?.contact : undefined;
  const { externalSource, externalId, ...fields } = request.body as Record<string, unknown>;
  const steuer = await kundenSteuer(contact, fields);
  const merged = { ...(await newDraftDefaults(request.today)), ...contactDefaults(contact), ...steuer, ...fields };
  // Skonto ohne Angabe wie im Editor: vom Kunden, sonst aus den Firmendaten, passend zum Zahlungsziel; in Fremdwährung und bei Lastschrift keins
  if (!("skonto" in fields))
    merged.skonto =
      isEuro(fields.currency) && fields.paymentMethod !== "lastschrift" ? defaultSkonto(await loadCompany(), contact, merged.paymentTermDays) : [];
  const input = validate(draftSchema, merged);
  if ("failure" in input) return input.failure;
  if (steuer) input.data.lines = mitFestemSatz(input.data.lines, input.data.taxTreatment);
  const reference =
    shape.data.externalSource && shape.data.externalId ? { externalSource: shape.data.externalSource, externalId: shape.data.externalId } : null;
  const existing = reference && (await findInvoiceByReference(reference));
  if (existing) return respondToReference(existing.id, request);
  const directDebit = await lastschriftProblem(input.data);
  if (directDebit) return directDebit;
  const { invoice, created } = reference
    ? await createDraftForReference(request.actor, input.data, reference)
    : { invoice: await createDraft(request.actor, input.data), created: true };
  return created ? respondCreated(invoice.id, request) : respondToReference(invoice.id, request);
}

/** Ändert nur die genannten Felder eines Entwurfs; lines ersetzt alle Positionen */
export async function updateInvoiceHandler(request: ApiRequest): Promise<ApiResult> {
  const shape = validate(draftPatchSchema, request.body);
  if ("failure" in shape) return shape.failure;
  const found = await getInvoice(request.params.id!);
  if (!found) return notFound(INVOICE_NOT_FOUND);
  const { invoice, lines } = found;
  if (invoice.status !== "draft") return fail("conflict", LOCKED);
  if (invoice.kind !== "rechnung" || invoice.variant || (invoice.quoteId && !invoice.replacesInvoiceId) || invoice.orderConfirmationId) {
    return fail(
      "conflict",
      "Storno, Korrektur, Abschlags- und Schlussrechnung sowie Rechnungen zu einem Angebot oder einer Auftragsbestätigung bitte in Haben bearbeiten.",
    );
  }
  const body = request.body as Record<string, unknown>;
  const merged = { ...draftInputOf(invoice, lines), ...body, factoring: invoice.factoring };
  // Ein Ansprechpartner gehört zu genau einem Kunden (#424): Wechselt der Kunde, entfällt die Person, die jemand in Haben gewählt hat;
  // die API selbst setzt keine
  // Ebenso die Bankverbindung (#1887): Ohne Angabe gilt dann die Vorgabe des neuen Kunden (bankverbindungFuerEntwurf)
  if ("contactId" in body && body.contactId !== invoice.contactId) Object.assign(merged, { contactPersonId: null, bankverbindungId: undefined });
  // Das Mandat gehört zu einem Kunden: Wechselt er, gilt ohne Angabe wieder dessen einziges gültiges Mandat
  if ("contactId" in body && body.contactId !== invoice.contactId && !("sepaMandateId" in body)) merged.sepaMandateId = null;
  // Ohne Angabe passt sich das Skonto an wie beim Anlegen, damit ein Client ohne Skonto Zahlungsziel und Währung ändern
  // kann: Fristen über das neue Zahlungsziel hinaus entfallen, in Fremdwährung und bei Lastschrift keins
  if (!("skonto" in body)) {
    merged.skonto =
      isEuro(merged.currency) && merged.paymentMethod !== "lastschrift" ? (merged.skonto ?? []).filter((s) => s.days <= Number(merged.paymentTermDays)) : [];
  }
  const input = validate(draftSchema, merged);
  if ("failure" in input) return input.failure;
  const problem = (await contactProblem(input.data.contactId)) ?? (await lastschriftProblem(input.data));
  if (problem) return problem;
  await updateDraft(request.actor, invoice.id, input.data, undefined, "lines" in body ? "ersetzen" : "beibehalten");
  return respondWith(invoice.id, request);
}

export async function deleteInvoiceHandler(request: ApiRequest): Promise<ApiResult> {
  const found = await getInvoice(request.params.id!);
  if (!found) return notFound(INVOICE_NOT_FOUND);
  if (found.invoice.status !== "draft") return fail("conflict", LOCKED);
  await deleteDraft(request.actor, found.invoice.id);
  return noContent();
}
