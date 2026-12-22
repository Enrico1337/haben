import type { z } from "zod";
import { gespeicherteKontaktVorgabe, kontaktwege } from "@haben/core";
import {
  contactSchema as contactInputSchema,
  createContact,
  createContactForReference,
  findContactByReference,
  getContact,
  listContacts,
  updateContact,
  type Contact,
  type ContactReference,
} from "../stammdaten/index.ts";
import { fail, notFound, ok, validate, type ApiRequest, type ApiResult } from "./http.ts";
import { CONTACT_DEFAULTS, contactCreateSchema, contactPatchSchema, contactQuerySchema, type contactSchema } from "./contacts-schemas.ts";

/*
 * Kontakte über die REST-API: auflisten, lesen, anlegen, ändern. Gelöscht wird nie, Kontakte sind versioniert (GoBD).
 * Mit externalSource und externalId findet ein Dienst seine Kontakte wieder (#3500), Anlegen damit ist idempotent.
 */

type ContactOut = z.output<typeof contactSchema>;

export function contactOut(contact: Contact, baseUrl: string): ContactOut {
  return {
    id: contact.id,
    kundennummer: contact.kundennummer,
    name: contact.name,
    adresszusatz: contact.adresszusatz,
    strasse: contact.strasse,
    plz: contact.plz,
    ort: contact.ort,
    land: contact.land,
    email: contact.email,
    telefon: contact.telefon,
    kommunikation: kontaktwege(contact),
    ustId: contact.ustId,
    iban: contact.iban,
    leitwegId: contact.leitwegId,
    unsereLieferantennummer: contact.unsereLieferantennummer,
    hourlyRateCents: contact.hourlyRateCents,
    isCustomer: contact.isCustomer,
    isSupplier: contact.isSupplier,
    isSammelkontakt: contact.isSammelkontakt,
    defaultFormat: contact.defaultFormat,
    language: contact.language,
    taxTreatment: gespeicherteKontaktVorgabe(contact.taxTreatment),
    taxExemption: contact.taxExemption,
    lieferanschriften: contact.lieferanschriften.map((address) => ({ adresszusatz: "", ...address })),
    externalSource: contact.externalSource,
    externalId: contact.externalId,
    version: contact.version,
    archived: contact.archivedAt !== null,
    url: `${baseUrl}/kontakte/${contact.id}`,
    createdAt: contact.createdAt.toISOString(),
    updatedAt: contact.updatedAt.toISOString(),
  };
}

/**
 * Eingabe der Oberfläche aus einem gespeicherten Kontakt, für Änderungen einzelner Felder. Mit allen Feldern des
 * Schemas: Was hier fehlt, setzte contactSchema auf seine Vorgabe zurück (etwa einen Lieferanten wieder auf Kunde).
 */
function inputOf(contact: Contact) {
  const { kundennummer, name, strasse, plz, ort, land, email, telefon, ustId, iban, leitwegId, defaultFormat, language, isCustomer, isSupplier } = contact;
  return {
    kundennummer: kundennummer ?? "",
    name,
    adresszusatz: contact.adresszusatz,
    strasse,
    plz,
    ort,
    land,
    email,
    telefon,
    ustId,
    iban,
    leitwegId,
    defaultFormat,
    language,
    isCustomer,
    isSupplier,
    lieferantennummer: contact.lieferantennummer ?? "",
    unsereLieferantennummer: contact.unsereLieferantennummer,
    // Die Vorschrift nur mit ihrer Behandlung (#2512): So ändert ein PATCH die eine, ohne die andere zu verlieren
    taxTreatment: gespeicherteKontaktVorgabe(contact.taxTreatment),
    taxExemption: contact.taxExemption,
  };
}

const matches = (contact: Contact, needle: string) =>
  [contact.name, contact.email, contact.kundennummer ?? ""].some((field) => field.toLocaleLowerCase("de").includes(needle));

export async function listContactsHandler(request: ApiRequest): Promise<ApiResult> {
  const query = validate(contactQuerySchema, request.query);
  if ("failure" in query) return query.failure;
  const { q, archived, role, externalSource, externalId, limit, offset } = query.data;
  const needle = q?.toLocaleLowerCase("de");
  const all = (await listContacts(archived === "true", role)).filter(
    (contact) =>
      (!needle || matches(contact, needle)) &&
      (!externalSource || contact.externalSource === externalSource) &&
      (!externalId || contact.externalId === externalId),
  );
  return ok({ data: all.slice(offset, offset + limit).map((c) => contactOut(c, request.baseUrl)), total: all.length, limit, offset });
}

export async function getContactHandler(request: ApiRequest): Promise<ApiResult> {
  const found = await getContact(request.params.id!);
  return found ? ok(contactOut(found.contact, request.baseUrl)) : notFound("Kontakt nicht gefunden.");
}

/** Referenz aus der geprüften Eingabe: undefined ohne Angabe, null zum Entfernen (nur PATCH) */
function referenceOf({ externalSource, externalId }: { externalSource?: string | null; externalId?: string | null }): ContactReference | null | undefined {
  if (externalSource === undefined || externalId === undefined) return undefined;
  return externalSource === null || externalId === null ? null : { externalSource, externalId };
}

/**
 * Neuer Kontakt. Mit externer Referenz idempotent wie POST /rechnungen: Gibt es sie schon, kommt dieser Kontakt
 * unverändert mit 200 zurück statt eines Duplikats.
 */
export async function createContactHandler(request: ApiRequest): Promise<ApiResult> {
  const shape = validate(contactCreateSchema, request.body);
  if ("failure" in shape) return shape.failure;
  // Geprüft und bereinigt wird mit dem Schema der Oberfläche, auf den unveränderten Eingaben samt Vorgaben
  const input = validate(contactInputSchema, { ...CONTACT_DEFAULTS, ...(request.body as object) });
  if ("failure" in input) return input.failure;
  const reference = referenceOf(shape.data);
  const { contact, created } = reference
    ? await createContactForReference(request.actor, input.data, reference)
    : { contact: await createContact(request.actor, input.data), created: true };
  return ok(contactOut(contact, request.baseUrl), created ? 201 : 200, { Location: `/api/v1/kontakte/${contact.id}` });
}

export async function updateContactHandler(request: ApiRequest): Promise<ApiResult> {
  const shape = validate(contactPatchSchema, request.body);
  if ("failure" in shape) return shape.failure;
  const found = await getContact(request.params.id!);
  if (!found) return notFound("Kontakt nicht gefunden.");
  const input = validate(contactInputSchema, { ...inputOf(found.contact), ...(request.body as object) });
  if ("failure" in input) return input.failure;
  const reference = referenceOf(shape.data);
  const owner = reference ? await findContactByReference(reference) : null;
  if (owner && owner.id !== found.contact.id) return fail("conflict", `Diese Referenz trägt schon der Kontakt „${owner.name}“.`, { existingId: owner.id });
  return ok(contactOut(await updateContact(request.actor, found.contact.id, input.data, reference), request.baseUrl));
}
