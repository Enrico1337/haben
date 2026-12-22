import type { z } from "zod";
import {
  createMandate,
  findMandate,
  getContact,
  listMandates,
  MandateReferenceError,
  MandateRevokedError,
  revokeMandate,
  sameMandate,
  type Mandate,
} from "../stammdaten/index.ts";
import { fail, notFound, ok, validate, type ApiRequest, type ApiResult } from "./http.ts";
import {
  mandateCreateSchema,
  mandateListQuerySchema,
  mandateQuerySchema,
  mandateRevocationSchema,
  type mandateSchema,
  type MANDATE_REASONS,
} from "./mandate-schemas.ts";
import type { ApiRoute } from "./routes.ts";

/*
 * SEPA-Lastschriftmandate über die REST-API (#2637): lesen mit Status am Stichtag, anlegen und widerrufen über dieselben
 * Funktionen wie die Oberfläche. Ändern und löschen gibt es nicht (nur anhängbare Tabellen); das PDF bleibt in Haben.
 * Wiederholungen sind sicher: Dieselben Angaben liefern das vorhandene Mandat oder den vorhandenen Widerruf.
 */

const REASON: Record<Exclude<Mandate["status"]["art"], "gueltig">, (typeof MANDATE_REASONS)[number]> = {
  "noch-nicht": "noch_nicht_gueltig",
  widerrufen: "widerrufen",
  abgelaufen: "abgelaufen",
};

function statusOut(status: Mandate["status"], date: string): z.output<typeof mandateSchema>["status"] {
  if (status.art === "gueltig") return { date, valid: true, reason: null, validUntil: status.bis, since: null };
  const since = status.art === "noch-nicht" ? status.ab : status.seit;
  return { date, valid: false, reason: REASON[status.art], validUntil: null, since };
}

function mandateOut(mandate: Mandate, date: string, baseUrl: string): z.output<typeof mandateSchema> {
  const { revocation } = mandate;
  return {
    id: mandate.id,
    contactId: mandate.contactId,
    reference: mandate.reference,
    signedOn: mandate.signedOn,
    scheme: mandate.scheme,
    firstSequence: mandate.firstSequence,
    lastCollectionBefore: mandate.lastCollectionBefore,
    debtorName: mandate.debtorName,
    debtorIban: mandate.debtorIban,
    debtorBic: mandate.debtorBic,
    hasFile: mandate.file !== null,
    revocation: revocation && { revokedOn: revocation.revokedOn, reason: revocation.reason, createdAt: revocation.createdAt.toISOString() },
    status: statusOut(mandate.status, date),
    url: `${baseUrl}/kontakte/${mandate.contactId}`,
    createdAt: mandate.createdAt.toISOString(),
  };
}

const location = (id: string) => ({ Location: `/api/v1/mandate/${id}` });

export async function listMandatesHandler(request: ApiRequest): Promise<ApiResult> {
  const query = validate(mandateListQuerySchema, request.query);
  if ("failure" in query) return query.failure;
  const { am = request.today, limit, offset } = query.data;
  if (!(await getContact(request.params.id!))) return notFound("Kontakt nicht gefunden.");
  const all = await listMandates(request.params.id!, am);
  return ok({ data: all.slice(offset, offset + limit).map((m) => mandateOut(m, am, request.baseUrl)), total: all.length, limit, offset });
}

export async function getMandateHandler(request: ApiRequest): Promise<ApiResult> {
  const query = validate(mandateQuerySchema, request.query);
  if ("failure" in query) return query.failure;
  const { am = request.today } = query.data;
  const mandate = await findMandate(request.params.id!, am);
  return mandate ? ok(mandateOut(mandate, am, request.baseUrl)) : notFound("Mandat nicht gefunden.");
}

/** Vergebene Referenz: beim selben Kontakt mit denselben Angaben das vorhandene Mandat, sonst 409; über andere Kontakte nichts */
async function existingMandate(request: ApiRequest, input: z.output<typeof mandateCreateSchema>, error: MandateReferenceError): Promise<ApiResult> {
  if (error.existingContactId !== request.params.id) {
    return fail("conflict", `Die Mandatsreferenz ${input.reference} ist schon an einem anderen Kontakt vergeben.`);
  }
  const existing = (await findMandate(error.existingId, request.today))!;
  if (!sameMandate(existing, input)) {
    return fail("conflict", `Die Mandatsreferenz ${input.reference} gibt es bei diesem Kontakt schon mit anderen Angaben.`, { existingId: existing.id });
  }
  return ok({ ...mandateOut(existing, request.today, request.baseUrl), angelegt: false }, 200, location(existing.id));
}

export async function createMandateHandler(request: ApiRequest): Promise<ApiResult> {
  const input = validate(mandateCreateSchema, request.body);
  if ("failure" in input) return input.failure;
  if (!(await getContact(request.params.id!))) return notFound("Kontakt nicht gefunden.");
  try {
    const id = await createMandate(request.actor, request.params.id!, input.data, request.today);
    const created = (await findMandate(id, request.today))!;
    return ok({ ...mandateOut(created, request.today, request.baseUrl), angelegt: true }, 201, location(id));
  } catch (error) {
    if (error instanceof MandateReferenceError) return existingMandate(request, input.data, error);
    throw error;
  }
}

export async function revokeMandateHandler(request: ApiRequest): Promise<ApiResult> {
  const input = validate(mandateRevocationSchema, request.body);
  if ("failure" in input) return input.failure;
  const id = request.params.id!;
  if (!(await findMandate(id, request.today))) return notFound("Mandat nicht gefunden.");
  const revoked = await revokeMandate(request.actor, id, input.data).then(
    () => true,
    (error: unknown) => {
      // Derselbe Widerruf noch einmal ändert nichts; ein anderer lehnt die API ab wie die Oberfläche (422)
      const same = error instanceof MandateRevokedError && error.revocation.revokedOn === input.data.revokedOn && error.revocation.reason === input.data.reason;
      if (same) return false;
      throw error;
    },
  );
  const mandate = (await findMandate(id, request.today))!;
  return ok({ ...mandateOut(mandate, request.today, request.baseUrl), widerrufen: revoked });
}

export const MANDATE_ROUTES: ApiRoute[] = [
  {
    method: "GET",
    path: "/kontakte/{id}/mandate",
    scope: "mandate:lesen",
    tag: "Lastschriftmandate",
    summary: "Lastschriftmandate eines Kontakts auflisten",
    description: "Das jüngste zuerst, auch widerrufene und abgelaufene, je Mandat mit Status am Stichtag am (ohne Angabe heute).",
    query: mandateListQuerySchema,
    responses: { 200: { schema: "MandateList", description: "Eine Seite Mandate" } },
    handler: listMandatesHandler,
  },
  {
    method: "POST",
    path: "/kontakte/{id}/mandate",
    scope: "mandate:schreiben",
    tag: "Lastschriftmandate",
    summary: "Lastschriftmandat anlegen",
    description:
      "Mit denselben Prüfungen wie in Haben; Mandate gibt es nur von Kunden. Wiederholbar: Dieselbe Referenz beim selben Kontakt mit denselben Angaben " +
      "liefert das vorhandene Mandat mit 200 und angelegt: false. Ändern lässt sich ein Mandat nicht: widerrufen und ein neues mit eigener Referenz anlegen.",
    requestBody: "MandateCreate",
    responses: {
      201: { schema: "MandateCreated", description: "Angelegt; Location zeigt auf das Mandat" },
      200: { schema: "MandateCreated", description: "Dasselbe Mandat gab es schon; nichts angelegt, Location zeigt auf es" },
    },
    errors: {
      409: "Die Referenz ist vergeben: beim selben Kontakt mit anderen Angaben (existingId nennt das Mandat) oder an einem anderen Kontakt",
      422: "Fachlich abgelehnt, etwa ungültige IBAN, außerhalb des EWR, Unterschrift in der Zukunft oder der Kontakt ist kein Kunde",
    },
    handler: createMandateHandler,
  },
  {
    method: "GET",
    path: "/mandate/{id}",
    scope: "mandate:lesen",
    tag: "Lastschriftmandate",
    summary: "Lastschriftmandat lesen",
    description: "Mit Status am Stichtag am (ohne Angabe heute), etwa am Fälligkeitstag einer Rechnung.",
    query: mandateQuerySchema,
    responses: { 200: { schema: "Mandate", description: "Das Mandat" } },
    handler: getMandateHandler,
  },
  {
    method: "POST",
    path: "/mandate/{id}/widerruf",
    scope: "mandate:schreiben",
    tag: "Lastschriftmandate",
    summary: "Lastschriftmandat widerrufen",
    description:
      "Ab revokedOn zieht Haben auf das Mandat nicht mehr ein. Je Mandat ein Widerruf: Derselbe noch einmal liefert das Mandat mit widerrufen: false.",
    requestBody: "MandateRevocation",
    responses: { 200: { schema: "MandateRevoked", description: "Das Mandat mit dem Widerruf, Status heute" } },
    errors: { 422: "Der Widerruf liegt vor der Unterschrift, oder das Mandat ist schon mit anderem Datum oder Grund widerrufen" },
    handler: revokeMandateHandler,
  },
];
