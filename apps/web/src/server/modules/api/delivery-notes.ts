import { formatQuantity } from "@haben/core";
import type { z } from "zod";
import { fileResponse } from "../../file-response.ts";
import {
  createDeliveryNoteDraft,
  createFreeDeliveryNoteDraft,
  deleteDeliveryNoteDraft,
  DeliveryNoteError,
  DeliveryNoteLockedError,
  deliveryNoteFile,
  getDeliveryNote,
  getDeliveryNotes,
  getOrderConfirmation,
  listDeliveryNoteIds,
  updateDeliveryNoteDraft,
  updateFreeDeliveryNoteDraft,
} from "../rechnungen/index.ts";
import { createSchema, type deliveryNoteSchema, freieZeilen, patchSchema, querySchema, zeilenZurBestaetigung } from "./delivery-notes-schemas.ts";
import { fail, noContent, notFound, ok, validate, type ApiRequest, type ApiResult } from "./http.ts";
import type { ApiRoute } from "./routes.ts";
import { deliveryAddressOf } from "./schemas.ts";

/*
 * Lieferscheine über die REST-API (#2433): lesen, Entwürfe zu einer festgeschriebenen Auftragsbestätigung anlegen, ändern
 * und löschen. Festgeschrieben wird in Haben. Eine Übermenge sperrt nichts (#1572), die Antwort nennt sie unter warnings.
 * Ohne Auftragsbestätigung (#390) geht der Entwurf an einen Kontakt oder einen eingetippten Empfänger, mit eigenen Positionen.
 */

const path = "/lieferscheine";
const tag = "Lieferscheine" as const;
const scopes = { read: "lieferscheine:lesen", write: "lieferscheine:entwuerfe" } as const;
const NOT_FOUND = "Lieferschein nicht gefunden.";
const LOCKED = "Der Lieferschein ist festgeschrieben und lässt sich nicht mehr ändern oder löschen.";
type Note = NonNullable<Awaited<ReturnType<typeof getDeliveryNote>>>;

function body(note: Note, baseUrl: string): z.output<typeof deliveryNoteSchema> {
  // Mehr als offen gibt es nur im Entwurf zur Bestätigung; der freie (#390) und der festgeschriebene haben keine
  const warnings = note.overDeliveries;
  const unitOf = new Map(note.lines.map((line) => [line.position, line.unit]));
  return {
    id: note.id,
    status: note.status,
    number: note.number,
    orderConfirmationId: note.confirmation?.id ?? null,
    orderConfirmationNumber: note.confirmation?.number ?? null,
    invoiceId: note.invoice?.id ?? null,
    invoiceNumber: note.invoice?.number ?? null,
    customer: note.customer,
    contactId: note.contactId,
    recipient: note.recipient ? { adresszusatz: "", ...note.recipient } : null,
    issueDate: note.issueDate,
    deliveryDate: note.deliveryDate,
    note: note.note,
    deliveryAddress: deliveryAddressOf(note),
    externalSource: note.externalSource,
    externalId: note.externalId,
    lines: note.lines.map((line) => ({
      position: line.position,
      description: line.description,
      itemNumber: line.itemNumber ?? "",
      unit: line.unit,
      quantity: line.quantity,
      // Zur Bestätigung nur der angehängte Text, ohne sie (#390) die zweite Zeile der Position selbst
      detail: note.confirmation ? line.addedDetail : line.detail,
    })),
    warnings: warnings.map((w) => ({
      ...w,
      message: `Position ${w.position}: mehr als offen (offen ${formatQuantity(w.remainder)} ${unitOf.get(w.position)}); festschreiben geht trotzdem.`,
    })),
    pdfUrl: `${baseUrl}/api/v1${path}/${note.id}/pdf`,
    url: `${baseUrl}${path}/${note.id}`,
  };
}

async function respondWith(id: string, request: ApiRequest, status = 200, headers: Record<string, string> = {}): Promise<ApiResult> {
  const note = await getDeliveryNote(id);
  return note ? ok(body(note, request.baseUrl), status, headers) : notFound(NOT_FOUND);
}

const created = (id: string, request: ApiRequest, status: 200 | 201) => respondWith(id, request, status, { Location: `/api/v1${path}/${id}` });

/** Fachliche Ablehnung mit dem Feld im Body, sonst weiter an den Router */
function rejected(error: unknown): ApiResult | null {
  // Auch wenn er erst zwischen Prüfung und Sperre festgeschrieben wurde
  if (error instanceof DeliveryNoteLockedError) return fail("conflict", LOCKED);
  if (!(error instanceof DeliveryNoteError)) return null;
  return fail("unprocessable", error.message, error.felder.length ? { issues: error.felder.map((p) => ({ path: p, message: error.message })) } : {});
}

/** Wirft das Modul fachlich ab, Antwort mit Feld; sonst weiter an den Router */
async function abfangen(run: () => Promise<ApiResult>): Promise<ApiResult> {
  try {
    return await run();
  } catch (error) {
    const result = rejected(error);
    if (result) return result;
    throw error;
  }
}

const nurOhneBestaetigung = (felder: string[]) =>
  fail("unprocessable", `${felder.join(" und ")} gibt es nur beim Lieferschein ohne Auftragsbestätigung.`, {
    issues: felder.map((path) => ({ path, message: `${path} gibt es nur ohne Auftragsbestätigung.` })),
  });

async function create(request: ApiRequest): Promise<ApiResult> {
  const parsed = validate(createSchema, request.body);
  if ("failure" in parsed) return parsed.failure;
  const { orderConfirmationId, contactId, recipient, externalSource, externalId, lines, ...input } = parsed.data;
  const reference = externalSource !== undefined && externalId !== undefined ? { externalSource, externalId } : undefined;
  if (orderConfirmationId === undefined) return createFree(request, { contactId, recipient, lines, ...input }, reference);
  const fremd = [...(contactId === undefined ? [] : ["contactId"]), ...(recipient === undefined ? [] : ["recipient"])];
  if (fremd.length) return nurOhneBestaetigung(fremd);
  const zeilen = lines && zeilenZurBestaetigung(lines);
  if (zeilen && "failure" in zeilen) return zeilen.failure;
  if (!(await getOrderConfirmation(orderConfirmationId))) {
    return fail("unprocessable", "Auftragsbestätigung nicht gefunden.", {
      issues: [{ path: "orderConfirmationId", message: "Auftragsbestätigung nicht gefunden." }],
    });
  }
  // Gleichzeitig mit derselben Referenz reiht die Sperre in createDeliveryNoteDraft beide hintereinander
  return abfangen(async () => {
    const draft = await createDeliveryNoteDraft(
      request.actor,
      orderConfirmationId,
      request.today,
      { ...input, ...(zeilen ? { lines: zeilen.data } : {}) },
      reference,
    );
    return created(draft.id, request, draft.created ? 201 : 200);
  });
}

type CreateInput = Omit<z.output<typeof createSchema>, "orderConfirmationId" | "externalSource" | "externalId">;

/** Ohne Bestätigung (#390): Kontakt oder Empfänger und Positionen sind Pflicht */
async function createFree(request: ApiRequest, input: CreateInput, reference: { externalSource: string; externalId: string } | undefined) {
  const { contactId, recipient, lines, deliveryAddress, ...rest } = input;
  if ((contactId === undefined) === (recipient === undefined)) {
    const message = "Ohne Auftragsbestätigung braucht der Lieferschein entweder contactId oder recipient.";
    return fail("unprocessable", message, { issues: [{ path: "contactId", message }] });
  }
  if (!lines?.length) {
    const message = "Ohne Auftragsbestätigung braucht der Lieferschein Positionen.";
    return fail("unprocessable", message, { issues: [{ path: "lines", message }] });
  }
  const zeilen = freieZeilen(lines);
  if ("failure" in zeilen) return zeilen.failure;
  return abfangen(async () => {
    const draft = await createFreeDeliveryNoteDraft(
      request.actor,
      request.today,
      // Ohne Lieferdatum am Tag des Lieferscheins
      {
        ...rest,
        deliveryDate: rest.deliveryDate ?? rest.issueDate ?? request.today,
        contactId: contactId ?? null,
        recipient: recipient ?? null,
        deliveryAddress: deliveryAddress ?? null,
        lines: zeilen.data,
      },
      reference,
    );
    return created(draft.id, request, draft.created ? 201 : 200);
  });
}

async function update(request: ApiRequest): Promise<ApiResult> {
  const parsed = validate(patchSchema, request.body);
  if ("failure" in parsed) return parsed.failure;
  const current = await getDeliveryNote(request.params.id!);
  if (!current) return notFound(NOT_FOUND);
  if (current.status !== "draft") return fail("conflict", LOCKED);
  if (!current.confirmation) return updateFree(request, current, parsed.data);
  const { lines, contactId, recipient, ...fields } = parsed.data;
  const fremd = [...(contactId === undefined ? [] : ["contactId"]), ...(recipient === undefined ? [] : ["recipient"])];
  if (fremd.length) return nurOhneBestaetigung(fremd);
  const zeilen = lines && zeilenZurBestaetigung(lines);
  if (zeilen && "failure" in zeilen) return zeilen.failure;
  return abfangen(async () => {
    await updateDeliveryNoteDraft(request.actor, current.id, {
      issueDate: fields.issueDate ?? current.issueDate,
      deliveryDate: fields.deliveryDate ?? current.deliveryDate,
      note: fields.note ?? current.note,
      ...(fields.deliveryAddress === undefined ? {} : { deliveryAddress: fields.deliveryAddress }),
      lines:
        zeilen?.data ??
        current.lines
          .filter((line) => line.quantity > 0 || line.addedDetail)
          .map((line) => ({ position: line.position, quantity: line.quantity, ...(line.addedDetail ? { detail: line.addedDetail } : {}) })),
    });
    return respondWith(current.id, request);
  });
}

/** Freier Entwurf (#390): nur die genannten Felder ändern sich; Überschriften aus einer Rechnung bleiben, solange lines fehlt */
async function updateFree(request: ApiRequest, current: Note, patch: z.output<typeof patchSchema>) {
  const zeilen = patch.lines && freieZeilen(patch.lines);
  if (zeilen && "failure" in zeilen) return zeilen.failure;
  const empfaenger =
    patch.contactId !== undefined
      ? { contactId: patch.contactId, recipient: null }
      : patch.recipient !== undefined
        ? { contactId: null, recipient: patch.recipient }
        : { contactId: current.contactId, recipient: current.recipient };
  return abfangen(async () => {
    await updateFreeDeliveryNoteDraft(request.actor, current.id, {
      issueDate: patch.issueDate ?? current.issueDate,
      deliveryDate: patch.deliveryDate ?? current.deliveryDate,
      note: patch.note ?? current.note,
      deliveryAddress: patch.deliveryAddress === undefined ? current.deliveryAddress : patch.deliveryAddress,
      ...empfaenger,
      lines:
        zeilen?.data ??
        current.lines.map((line) => ({
          description: line.description,
          unit: line.unit,
          quantity: line.quantity,
          ...(line.detail ? { detail: line.detail } : {}),
          ...(line.itemNumber ? { itemNumber: line.itemNumber } : {}),
          ...("heading" in line && line.heading ? { heading: line.heading } : {}),
          ...("subtotalAfter" in line && line.subtotalAfter ? { subtotalAfter: true } : {}),
        })),
    });
    return respondWith(current.id, request);
  });
}

async function remove(request: ApiRequest): Promise<ApiResult> {
  const current = await getDeliveryNote(request.params.id!);
  if (!current) return notFound(NOT_FOUND);
  if (current.status !== "draft") return fail("conflict", LOCKED);
  return abfangen(async () => {
    await deleteDeliveryNoteDraft(request.actor, current.id);
    return noContent();
  });
}

async function list(request: ApiRequest): Promise<ApiResult> {
  const parsed = validate(querySchema, request.query);
  if ("failure" in parsed) return parsed.failure;
  const { orderConfirmationId, status, externalSource, externalId, limit, offset } = parsed.data;
  const result = await listDeliveryNoteIds({
    confirmationId: orderConfirmationId,
    status,
    ...(externalSource && externalId ? { reference: { externalSource, externalId } } : {}),
    limit,
    offset,
  });
  // Eine Seite mit festen Abfragen, nicht je Lieferschein einzeln
  const notes = await getDeliveryNotes(result.ids);
  return ok({ data: notes.map((n) => body(n, request.baseUrl)), total: result.total, limit, offset });
}

async function get(request: ApiRequest): Promise<ApiResult> {
  return respondWith(request.params.id!, request);
}

async function download(request: ApiRequest): Promise<ApiResult> {
  if (!(await getDeliveryNote(request.params.id!))) return notFound(NOT_FOUND);
  const file = await deliveryNoteFile(request.params.id!);
  return fileResponse(file.pdf, { mimeType: "application/pdf", filename: file.filename }, true);
}

export const DELIVERY_NOTE_ROUTES: ApiRoute[] = [
  {
    method: "GET",
    path,
    tag,
    scope: scopes.read,
    summary: "Lieferscheine auflisten",
    description:
      "Entwürfe zuerst, dann festgeschriebene nach Belegdatum absteigend. Mit externalSource und externalId den Lieferschein zu einem Vorgang finden.",
    query: querySchema,
    responses: { 200: { schema: "DeliveryNoteList", description: "Eine Seite Lieferscheine" } },
    handler: list,
  },
  {
    method: "POST",
    path,
    tag,
    scope: scopes.write,
    summary: "Lieferscheinentwurf anlegen",
    description:
      "Entwurf zu einer festgeschriebenen Auftragsbestätigung oder ohne sie an contactId oder recipient mit eigenen Positionen; festgeschrieben wird in Haben. Als geliefert zählen nur festgeschriebene Lieferscheine, die weder storniert noch ersetzt sind. " +
      "Mehr als offen ist erlaubt: Die Antwort nennt es unter warnings. Dieselbe externe Referenz liefert den vorhandenen Lieferschein, auch festgeschrieben.",
    requestBody: "DeliveryNoteCreate",
    responses: {
      201: { schema: "DeliveryNote", description: "Entwurf angelegt; Location zeigt auf ihn" },
      200: { schema: "DeliveryNote", description: "Lieferschein zur externen Referenz vorhanden, unverändert" },
    },
    errors: {
      422: "Die Auftragsbestätigung oder der Kontakt fehlt oder ist unbekannt, eine Position gehört nicht zur Bestätigung, steht doppelt, ihr Text würde zu lang, ihre Einheit ist unbekannt oder Felder beider Arten sind gemischt (issues nennt das Feld)",
    },
    handler: create,
  },
  {
    method: "GET",
    path: `${path}/{id}`,
    tag,
    scope: scopes.read,
    summary: "Lieferschein lesen",
    responses: { 200: { schema: "DeliveryNote", description: "Der Lieferschein" } },
    handler: get,
  },
  {
    method: "PATCH",
    path: `${path}/{id}`,
    tag,
    scope: scopes.write,
    summary: "Lieferscheinentwurf ändern",
    description:
      "Nur solange Entwurf. Nur die genannten Felder ändern sich; lines ersetzt alle Positionen. Ohne Auftragsbestätigung ersetzt contactId den recipient und umgekehrt.",
    requestBody: "DeliveryNotePatch",
    responses: { 200: { schema: "DeliveryNote", description: "Der geänderte Entwurf" } },
    errors: {
      409: "Der Lieferschein ist festgeschrieben",
      422: "Eine Position gehört nicht zur Auftragsbestätigung, steht doppelt, ihr Text würde zu lang, ihre Einheit oder der Kontakt ist unbekannt oder Felder beider Arten sind gemischt (issues nennt das Feld)",
    },
    handler: update,
  },
  {
    method: "DELETE",
    path: `${path}/{id}`,
    tag,
    scope: scopes.write,
    summary: "Lieferscheinentwurf löschen",
    description: "Nur solange Entwurf; danach ist die externe Referenz wieder frei.",
    responses: { 204: { schema: null, description: "Gelöscht" } },
    errors: { 409: "Der Lieferschein ist festgeschrieben" },
    handler: remove,
  },
  {
    method: "GET",
    path: `${path}/{id}/pdf`,
    tag,
    scope: scopes.read,
    summary: "PDF herunterladen",
    description: "Festgeschrieben das gespeicherte PDF, im Entwurf frisch gesetzt mit „ENTWURF“.",
    responses: { 200: { schema: null, mediaType: "application/pdf", description: "PDF-Datei" } },
    handler: download,
  },
];
