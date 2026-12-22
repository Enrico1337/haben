import type { z } from "zod";
import { parseContentDispositionFilename } from "../dateiname.ts";
import { backoff, parseRetryAfter, RETRY_STATUSES } from "../retry.ts";
import { contentType, parseJson, type RawResponse } from "./antwort.ts";
import { errorMessage, isStatus, SevdeskApiError } from "./error.ts";
import { blaettern, totalOf } from "./seiten.ts";
import { listSchema, type sevFileBodySchema, sevFileResponseSchema, type SevFile } from "./types.ts";

/* Anfragen des sevDesk-Clients (client.ts): Optionen, Drossel, Wiederholungen, Abbruch, Listen über alle Seiten und Dateien */

export const SEVDESK_DEFAULT_BASE_URL = "https://my.sevdesk.de/api/v1";

const PAGE_SIZE = 100;
/** Schutz gegen eine Endlosschleife, falls die API immer volle Seiten liefert. */
const MAX_PAGES = 10_000;

export interface SevdeskClientOptions {
  apiKey: string;
  /** Standard "https://my.sevdesk.de/api/v1" */
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Mindestabstand zwischen zwei Request-Starts (Standard 250 ms). */
  minIntervalMs?: number;
  /** Wiederholungen bei 429/502/503/504 und Netzwerkfehlern (Standard 5). */
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Uhr für die Drosselung (Standard Date.now) – für Tests injizierbar. */
  now?: () => number;
  signal?: AbortSignal;
}

/** Die Optionen mit ihren Standardwerten, dazu der Stand der Drossel (`gate`, `lastStart`), den nur `throttle` ändert */
export interface Connection {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly fetch: typeof fetch;
  readonly minIntervalMs: number;
  readonly maxRetries: number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  readonly signal: AbortSignal | undefined;
  gate: Promise<void>;
  lastStart: number | null;
}

export function createConnection(options: SevdeskClientOptions): Connection {
  if (!options.apiKey.trim()) throw new Error("API-Token fehlt");
  const signal = options.signal;
  return {
    apiKey: options.apiKey.trim(),
    baseUrl: (options.baseUrl ?? SEVDESK_DEFAULT_BASE_URL).replace(/\/+$/, ""),
    fetch: options.fetch ?? globalThis.fetch.bind(globalThis),
    minIntervalMs: options.minIntervalMs ?? 250,
    maxRetries: options.maxRetries ?? 5,
    signal,
    sleep: options.sleep ?? ((ms) => abortableSleep(ms, signal)),
    now: options.now ?? Date.now,
    gate: Promise.resolve(),
    lastStart: null,
  };
}

/** Alle Einträge einer Liste; Blättern und Vollständigkeit in seiten.ts */
export function pages<S extends z.ZodType>(connection: Connection, path: string, query: Record<string, string>, item: S): AsyncGenerator<z.infer<S>> {
  const seite = async (q: Record<string, string>) => {
    const data = (await json(connection, path, { ...query, ...q }, listSchema(item))) as { objects: z.infer<S>[]; total?: string | number | null };
    return { objects: data.objects, total: totalOf(data.total) };
  };
  return blaettern(path, seite, { pageSize: PAGE_SIZE, maxPages: MAX_PAGES });
}

export async function all<S extends z.ZodType>(connection: Connection, path: string, query: Record<string, string>, item: S): Promise<z.infer<S>[]> {
  const out: z.infer<S>[] = [];
  for await (const o of pages(connection, path, query, item)) out.push(o);
  return out;
}

export async function json<S extends z.ZodType>(connection: Connection, path: string, query: Record<string, string>, schema: S): Promise<z.infer<S>> {
  const res = await request(connection, path, query, "application/json");
  return parseJson(res, path, schema);
}

export async function optionalFile(
  connection: Connection,
  path: string,
  query: Record<string, string>,
  options: { maxRetries?: number; redirect?: "error" } = {},
): Promise<SevFile | null> {
  let res: RawResponse;
  try {
    res = await request(connection, path, query, "application/json, application/pdf, */*", options);
  } catch (e) {
    if (isStatus(e, 400, 404)) return null;
    throw e;
  }
  const type = contentType(res.headers);
  if (!type.includes("json")) {
    const disposition = res.headers.get("content-disposition");
    return {
      bytes: res.bytes,
      mimeType: type || "application/octet-stream",
      filename: disposition ? parseContentDispositionFilename(disposition) : null,
    };
  }
  const parsed = parseJson(res, path, sevFileResponseSchema);
  const body = ("objects" in parsed ? parsed.objects : parsed) as z.infer<typeof sevFileBodySchema>;
  const base64 = body.base64encoded ?? body.base64Encoded ?? true;
  const bytes = base64 ? base64Bytes(body.content) : new TextEncoder().encode(body.content);
  if (bytes.byteLength === 0) return null;
  return {
    bytes,
    mimeType: (body.mimeType ?? body.mimetype ?? "application/pdf").split(";")[0]!.trim().toLowerCase() || "application/octet-stream",
    filename: body.filename ? (parseContentDispositionFilename(`attachment; filename="${body.filename.replace(/"/g, "")}"`) ?? null) : null,
  };
}

export async function request(
  connection: Connection,
  path: string,
  query: Record<string, string>,
  accept: string,
  options: { maxRetries?: number; redirect?: "error"; method?: "GET" | "POST" } = {},
): Promise<RawResponse> {
  const params = new URLSearchParams(query).toString();
  const url = connection.baseUrl + path + (params ? `?${params}` : "");
  const method = options.method ?? "GET";
  const maxRetries = options.maxRetries ?? connection.maxRetries;
  for (let attempt = 0; ; attempt++) {
    checkAborted(connection, path);
    await throttle(connection);
    checkAborted(connection, path);
    let res: Response;
    try {
      res = await connection.fetch(url, {
        method,
        headers: { Authorization: connection.apiKey, Accept: accept },
        signal: connection.signal,
        redirect: options.redirect ?? "follow",
      });
    } catch (cause) {
      if (connection.signal?.aborted || isAbortError(cause)) {
        throw new SevdeskApiError("Import abgebrochen", 0, path, { cause });
      }
      if (attempt < maxRetries) {
        await connection.sleep(backoff(attempt));
        continue;
      }
      const msg = cause instanceof Error ? cause.message : String(cause);
      throw new SevdeskApiError(`Netzwerkfehler bei ${method} ${path}: ${msg}`, 0, path, { cause });
    }

    if (res.ok) {
      return { status: res.status, headers: res.headers, bytes: new Uint8Array(await res.arrayBuffer()) };
    }

    const body = await res.text().catch(() => "");
    if (RETRY_STATUSES.has(res.status) && attempt < maxRetries) {
      const retryAfter = parseRetryAfter(res.headers.get("retry-after"), connection.now());
      await connection.sleep(retryAfter ?? backoff(attempt));
      continue;
    }
    throw new SevdeskApiError(errorMessage(res.status, `${method} ${path}`, body), res.status, path);
  }
}

/**
 * base64 nach Bytes. Auf dem Server mit Buffer (nachsichtig bei Zeilenumbrüchen und Füllzeichen); im Browser, wo das
 * Sicherungsskript den Client bündelt (sevdesk/web-sicherung), mit atob.
 */
function base64Bytes(text: string): Uint8Array {
  if (typeof Buffer !== "undefined") return Uint8Array.from(Buffer.from(text, "base64"));
  return Uint8Array.from(atob(text.replace(/[^A-Za-z0-9+/=]/g, "")), (c) => c.charCodeAt(0));
}

/** Serialisiert die Request-Starts mit mindestens minIntervalMs Abstand. */
function throttle(connection: Connection): Promise<void> {
  const next = connection.gate.then(async () => {
    if (connection.lastStart !== null) {
      const wait = connection.lastStart + connection.minIntervalMs - connection.now();
      if (wait > 0) await connection.sleep(wait);
    }
    connection.lastStart = connection.now();
  });
  // Ein Fehler (z. B. Abbruch im sleep) darf die Kette nicht dauerhaft blockieren.
  connection.gate = next.catch(() => undefined);
  return next;
}

export function checkAborted(connection: Connection, path: string): void {
  if (connection.signal?.aborted) throw new SevdeskApiError("Import abgebrochen", 0, path, { cause: connection.signal.reason });
}

function isAbortError(e: unknown): boolean {
  return e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");
}

function abortableSleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(signal!.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
