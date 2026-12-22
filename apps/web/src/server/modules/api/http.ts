import type { z } from "zod";
import { de } from "zod/locales";
import { fileResponse } from "../../file-response.ts";
import { MAX_DOCUMENT_SIZE, type FileProblem } from "../../grenzen.ts";
import type { TokenScope } from "../mcp/index.ts";
import type { ErrorCode } from "./schemas.ts";

/*
 * Antworten der REST-API als Daten: Handler geben ein ApiResult zurück, erst router.ts macht daraus eine Response. Fehler
 * haben immer dieselbe Form { error: { code, message, issues? } } mit deutscher Meldung (errorSchema).
 */

export type ApiResult =
  | Response
  | {
      status: number;
      body?: unknown;
      headers?: Record<string, string>;
      /** Datei statt JSON, etwa das PDF einer festgeschriebenen Rechnung; geht immer als Download */
      file?: { bytes: Uint8Array; mimeType: string; filename: string };
    };

export interface Issue {
  path: string;
  message: string;
}

/** Was ein Handler von der Anfrage sieht; Anmeldung und Recht sind schon geprüft */
export interface ApiRequest {
  /** Akteur im Audit-Log: api:<Token-ID>:<Name des Tokens>, siehe apiActor in router.ts */
  actor: string;
  /** Pfadparameter, z. B. id */
  params: Record<string, string>;
  /** Query-Parameter als Objekt, je Name der erste Wert */
  query: Record<string, string>;
  /** Geparster JSON-Body bei POST und PATCH; bei multipart/form-data die Felder als Objekt, Dateien als File */
  body: unknown;
  /** Name des Tokens, wie ihn der Inhaber vergeben hat; nennt in Haben die Quelle eingelieferter Dateien */
  tokenName: string;
  /** Adresse von Haben ohne Schrägstrich am Ende, für Links in den Antworten */
  baseUrl: string;
  /** Heutiges Datum in Deutschland, JJJJ-MM-TT */
  today: string;
  /** Externe Quelle, deren Entwürfe das Token festschreiben darf (rechnungen:festschreiben), sonst null */
  finalizeSource: string | null;
  /** Schalter am Token: auch Entwürfe festschreiben, die nicht „Bereits bezahlt“ sind */
  finalizeUnpaid: boolean;
  /** Das Token selbst: Webhooks gehören dem Token, das sie anlegt, und abonnieren nur, was seine Rechte lesen */
  tokenId: string;
  scopes: TokenScope[];
}

export type Handler = (request: ApiRequest) => Promise<ApiResult>;

/** Grenze des Bodys bei einem Datei-Upload: die größte Datei wie unter Belege und Platz für die übrigen Felder des Formulars */
export const UPLOAD_LIMIT = MAX_DOCUMENT_SIZE + 1024 * 1024;

/** Größte Datei in MB, für Beschreibungen */
export const MAX_DOCUMENT_MB = MAX_DOCUMENT_SIZE / 1024 / 1024;

export const ok = (body: unknown, status = 200, headers: Record<string, string> = {}): ApiResult => ({ status, body, headers });

export const noContent = (): ApiResult => ({ status: 204 });

export const fileResult = (bytes: Uint8Array, mimeType: string, filename: string): ApiResult => ({ status: 200, file: { bytes, mimeType, filename } });

const STATUS: Record<ErrorCode, number> = {
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  invalid_json: 400,
  invalid_multipart: 400,
  unsupported_media_type: 415,
  payload_too_large: 413,
  validation_failed: 400,
  conflict: 409,
  unprocessable: 422,
  rate_limited: 429,
  internal_error: 500,
};

export function fail(code: ErrorCode, message: string, extra: { issues?: Issue[]; existingId?: string; headers?: Record<string, string> } = {}): ApiResult {
  const details = { ...(extra.issues ? { issues: extra.issues } : {}), ...(extra.existingId ? { existingId: extra.existingId } : {}) };
  return { status: STATUS[code], body: { error: { code, message, ...details } }, headers: extra.headers };
}

export const notFound = (message: string) => fail("not_found", message);

/** Zod-Fehler als Liste je Feld, die Meldungen wie in der Oberfläche */
export function validationFailed(error: z.ZodError): ApiResult {
  const issues = error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message }));
  const summary = [...new Set(issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)))].join("; ");
  return fail("validation_failed", `Ungültige Eingabe. ${summary}`, { issues });
}

/** Meldungen von Zod auf Deutsch, wo ein Schema keine eigene hat (etwa „Ungültige Option: erwartet eine von 1900|700|0“) */
const { localeError } = de();

/** Ergebnis von safeParse als Daten oder fertige Fehlerantwort */
export function validate<T extends z.ZodType>(schema: T, value: unknown): { data: z.output<T> } | { failure: ApiResult } {
  const parsed = schema.safeParse(value, { error: localeError });
  return parsed.success ? { data: parsed.data } : { failure: validationFailed(parsed.error) };
}

export function toResponse(result: ApiResult): Response {
  if (result instanceof Response) return result;
  if (result.file) return fileResponse(result.file.bytes, result.file, true);
  const headers = {
    "Cache-Control": "no-store",
    ...(result.body === undefined ? {} : { "Content-Type": "application/json; charset=utf-8" }),
    ...result.headers,
  };
  return new Response(result.body === undefined ? null : JSON.stringify(result.body), { status: result.status, headers });
}

/** Einwand gegen eine hochgeladene Datei (Beleg oder Anhang) als Antwort: zu groß 413, falsches Format 415, leer 400 am Feld */
export function fileProblemFailure(problem: FileProblem, field: string): ApiResult {
  if (problem.kind === "zu_gross") return fail("payload_too_large", problem.message);
  if (problem.kind === "format") return fail("unsupported_media_type", problem.message);
  return fail("validation_failed", problem.message, { issues: [{ path: field, message: problem.message }] });
}
