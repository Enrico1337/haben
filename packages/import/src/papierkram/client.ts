import { kalenderjahrZeitraum } from "@haben/core";
import { setTimeout as sleepFor } from "node:timers/promises";
import { z } from "zod";
import { parseContentDispositionFilename } from "../dateiname.ts";
import { backoff, parseRetryAfter, RETRY_STATUSES } from "../retry.ts";

/** Lesender Abruf aus der [Papierkram OpenAPI v1](https://api-doc.papierkram.de/api/v1/api-docs/api/v1/swagger.json). */
const resources = {
  companies: "/contact/companies",
  invoices: "/income/invoices",
  vouchers: "/expense/vouchers",
  estimates: "/income/estimates",
  bankConnections: "/banking/bank_connections",
} as const;

type Resource = keyof typeof resources;
type PdfResource = "invoices" | "vouchers" | "estimates";
const idSchema = z.number().int().positive();
const recordSchema = z.looseObject({ id: idSchema });
const pageSchema = z.object({ type: z.literal("list"), page: idSchema, has_more: z.boolean(), entries: z.array(recordSchema) });
const infoSchema = z.object({ api: z.object({ version: z.string().min(1) }) });
const PAGE_SIZE = 100;
const MAX_PAGES = 10_000;
const REQUEST_TIMEOUT_MS = 60_000;
const MAX_RETRIES = 3;
// Dieselbe Grenze wie beim Nachreichen einer Originaldatei in Haben.
const MAX_PDF_BYTES = 20 * 1024 * 1024;

export type PapierkramRecord = z.infer<typeof recordSchema>;

interface PapierkramClientOptions {
  domain: string;
  apiKey: string;
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
  belegeAbJahr?: number;
  onRemainingQuota?: (quota: number) => void | Promise<void>;
}

export class PapierkramApiError extends Error {
  readonly remainingQuota: number | undefined;

  constructor(
    message: string,
    readonly status: number,
    readonly path: string,
    options?: ErrorOptions & { remainingQuota?: number },
  ) {
    super(message, options);
    this.name = "PapierkramApiError";
    this.remainingQuota = options?.remainingQuota;
  }
}

/** Erlaubt nur die Konto-Subdomain oder deren feste HTTPS-Adresse ohne Zugangsdaten, Port oder weitere Pfade. */
export function papierkramDomain(value: string): string | null {
  const match = /^(?:([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)|(?:https:\/\/)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.papierkram\.de(?:\/api\/v1)?\/?)$/i.exec(
    value.trim(),
  );
  return (match?.[1] ?? match?.[2])?.toLowerCase() ?? null;
}

function idSegment(id: number): string {
  return String(idSchema.parse(id));
}

async function pdfBytes(response: Response, id: number, path: string): Promise<Uint8Array> {
  if (response.status !== 200 || response.headers.has("content-range")) {
    void response.body?.cancel().catch(() => undefined);
    throw new PapierkramApiError(`Papierkram liefert für Beleg ${id} kein vollständiges PDF.`, response.status, path);
  }
  const tooLarge = () => new PapierkramApiError(`Das Papierkram-PDF für Beleg ${id} ist größer als 20 MB.`, response.status, path);
  if (Number(response.headers.get("content-length")) > MAX_PDF_BYTES) {
    void response.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }
  // let: Der Stream zählt die bisher empfangenen Bytes vor jeder Weitergabe.
  let size = 0;
  const limited = response.body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, output) {
        size += chunk.byteLength;
        if (size > MAX_PDF_BYTES) throw tooLarge();
        output.enqueue(chunk);
      },
    }),
  );
  const bytes = new Uint8Array(await new Response(limited).arrayBuffer());
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new PapierkramApiError(`Papierkram liefert für Beleg ${id} kein PDF.`, response.status, path);
  }
  return bytes;
}

/** X-Remaining-Quota und 429 sind in info.description der oben verlinkten OpenAPI beschrieben. */
function remainingQuota(headers: Headers): number | undefined {
  const raw = headers.get("x-remaining-quota");
  if (raw === null || !/^\d+$/.test(raw)) return undefined;
  const quota = Number(raw);
  return Number.isSafeInteger(quota) ? quota : undefined;
}

function firstResponseQuota(onQuota: PapierkramClientOptions["onRemainingQuota"]) {
  // let: Auch eine erste Antwort ohne Header zählt, damit spätere Werte den Startwert nicht ersetzen.
  let responseSeen = false;
  return (headers: Headers) => {
    if (responseSeen) return;
    responseSeen = true;
    const quota = remainingQuota(headers);
    if (quota !== undefined) return onQuota?.(quota);
  };
}

export function createPapierkramClient(options: PapierkramClientOptions) {
  const domain = papierkramDomain(options.domain);
  if (!domain) throw new Error("Papierkram-Subdomain fehlt oder ist ungültig.");
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new Error("Papierkram-API-Schlüssel fehlt.");
  const baseUrl = `https://${domain}.papierkram.de/api/v1`;
  const fetchFn = options.fetch ?? globalThis.fetch;
  const signal = options.signal;
  const reportFirstQuota = firstResponseQuota(options.onRemainingQuota);
  if (options.belegeAbJahr !== undefined && (!Number.isInteger(options.belegeAbJahr) || options.belegeAbJahr < 1000 || options.belegeAbJahr > 9999)) {
    throw new Error("Papierkram-Startjahr muss ein vierstelliges Jahr sein.");
  }
  const belegeAb = options.belegeAbJahr === undefined ? undefined : kalenderjahrZeitraum(options.belegeAbJahr).von;
  const sleep = options.sleep ?? ((ms: number) => sleepFor(ms, undefined, { signal }));

  async function request(path: string, accept: string): Promise<Response> {
    // let: Jeder wiederholte Abruf erhöht den Zähler für Backoff und Abbruch.
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      // let: Die Antwort bleibt nach der Behandlung von Transportfehlern für den HTTP-Status verfügbar.
      let response: Response;
      try {
        response = await fetchFn(baseUrl + path, {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}`, Accept: accept },
          redirect: "manual",
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
      } catch (cause) {
        signal?.throwIfAborted();
        if (attempt === MAX_RETRIES) throw new PapierkramApiError("Papierkram konnte nicht erreicht werden.", 0, path, { cause });
        await sleep(backoff(attempt));
        continue;
      }
      await reportFirstQuota(response.headers);
      if (response.ok) return response;
      await response.body?.cancel();
      const retryAfter = response.headers.get("retry-after");
      // Laut OpenAPI unterscheidet der Header die zeitliche Grenze vom Monatskontingent.
      if (response.status === 429 && retryAfter === null) {
        throw new PapierkramApiError("Das Papierkram-API-Kontingent ist erschöpft. Setze den Abruf mit weiteren Credits fort.", 429, path, {
          remainingQuota: remainingQuota(response.headers),
        });
      }
      if (!RETRY_STATUSES.has(response.status) || attempt === MAX_RETRIES) {
        throw new PapierkramApiError(`Papierkram antwortet auf GET ${path} mit HTTP ${response.status}.`, response.status, path, {
          remainingQuota: response.status === 429 ? remainingQuota(response.headers) : undefined,
        });
      }
      await sleep(parseRetryAfter(retryAfter, Date.now()) ?? backoff(attempt));
    }
  }

  async function json(path: string) {
    const response = await request(path, "application/json");
    return response.json().catch((cause: unknown) => {
      throw new PapierkramApiError(`Papierkram liefert für GET ${path} kein gültiges JSON.`, response.status, path, { cause });
    });
  }

  async function* listPages(path: string, filters: Record<string, string> = {}): AsyncGenerator<PapierkramRecord> {
    const seen = new Set<number>();
    // let: Der Iterator fragt die Seiten nacheinander an und prüft die Seite der Antwort.
    for (let page = 1; page <= MAX_PAGES; page++) {
      const query = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE), ...filters });
      const parsed = pageSchema.safeParse(await json(`${path}?${query}`));
      if (!parsed.success || parsed.data.page !== page || (parsed.data.has_more && parsed.data.entries.length === 0)) {
        throw new PapierkramApiError(`Die Liste von Papierkram enthält keine gültige Seite ${page}.`, 200, path);
      }
      for (const record of parsed.data.entries) {
        if (seen.has(record.id)) continue;
        seen.add(record.id);
        yield record;
      }
      if (!parsed.data.has_more) return;
    }
    throw new PapierkramApiError("Papierkram meldet zu viele Seiten. Der Abruf wurde abgebrochen.", 200, path);
  }

  async function detail(resource: Resource, id: number): Promise<PapierkramRecord> {
    const path = `${resources[resource]}/${idSegment(id)}`;
    const parsed = recordSchema.safeParse(await json(path));
    if (!parsed.success || parsed.data.id !== id) {
      throw new PapierkramApiError(`Papierkram liefert keine gültigen Daten für Beleg ${id}.`, 200, path);
    }
    return parsed.data;
  }

  async function pdf(resource: PdfResource, id: number) {
    const path = `${resources[resource]}/${idSegment(id)}/pdf`;
    const response = await request(path, "application/pdf");
    const bytes = await pdfBytes(response, id, path);
    return { bytes, mimeType: "application/pdf", filename: parseContentDispositionFilename(response.headers.get("content-disposition") ?? "") };
  }

  return {
    async info() {
      const parsed = infoSchema.safeParse(await json("/info"));
      if (!parsed.success) throw new PapierkramApiError("Papierkram liefert keine gültige API-Version.", 200, "/info");
      return parsed.data;
    },
    list(resource: Resource) {
      // Die OpenAPI definiert den Belegdatumsfilter nur für GET /income/invoices und GET /expense/vouchers.
      const filters = belegeAb !== undefined && (resource === "invoices" || resource === "vouchers") ? { document_date_range_start: belegeAb } : undefined;
      return listPages(resources[resource], filters);
    },
    people: (companyId: number) => listPages(`${resources.companies}/${idSegment(companyId)}/persons`),
    transactions: (bankConnectionId: number) => listPages("/banking/transactions", { bank_connection_id: idSegment(bankConnectionId) }),
    detail,
    pdf,
  };
}
