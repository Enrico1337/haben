import { describe, expect, it, vi } from "vitest";
import { createPapierkramClient, papierkramDomain } from "./client.ts";

const domain = "muster";
const apiKey = "test-token";
const response = (page: number, hasMore: boolean, ids: number[]) =>
  Response.json({ type: "list", page, has_more: hasMore, entries: ids.map((id) => ({ id, raw_field: "erhalten" })) });

async function collect<T>(records: AsyncIterable<T>): Promise<T[]> {
  const result: T[] = [];
  for await (const record of records) result.push(record);
  return result;
}

describe("Papierkram-API (lesender Abruf)", () => {
  it.each([
    [" Muster ", "muster"],
    ["https://Muster.papierkram.de/api/v1", "muster"],
    ["muster.papierkram.de", "muster"],
    ["www.papierkram.de.evil.test", null],
    ["https://muster.papierkram.de@evil.test/", null],
    ["http://muster.papierkram.de", null],
  ])("ordnet die Konto-Adresse %s zur Subdomain %s zu", (input, erwartet) => {
    expect(papierkramDomain(input)).toBe(erwartet);
  });

  it("holt alle Seiten mit Bearer-Token und behält die Antwortfelder", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response(1, true, [101, 102]))
      .mockResolvedValueOnce(response(2, false, [102, 103]));
    const client = createPapierkramClient({ domain, apiKey, fetch });

    expect(await collect(client.list("invoices"))).toEqual([
      { id: 101, raw_field: "erhalten" },
      { id: 102, raw_field: "erhalten" },
      { id: 103, raw_field: "erhalten" },
    ]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://muster.papierkram.de/api/v1/income/invoices?page=1&page_size=100",
      "https://muster.papierkram.de/api/v1/income/invoices?page=2&page_size=100",
    ]);
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      method: "GET",
      headers: { Authorization: "Bearer test-token", Accept: "application/json" },
      redirect: "manual",
    });
  });

  it.each([
    ["invoices", "/income/invoices"],
    ["vouchers", "/expense/vouchers"],
    ["companies", "/contact/companies"],
    ["estimates", "/income/estimates"],
    ["bankConnections", "/banking/bank_connections"],
  ] as const)("begrenzt %s nur bei Rechnungen und Belegen auf das Startjahr", async (resource, path) => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response(1, true, [101]))
      .mockResolvedValueOnce(response(2, false, [102]));
    const client = createPapierkramClient({ domain, apiKey, fetch, belegeAbJahr: 2025 });

    await collect(client.list(resource));

    const filter = resource === "invoices" || resource === "vouchers" ? "&document_date_range_start=2025-01-01" : "";
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      `https://muster.papierkram.de/api/v1${path}?page=1&page_size=100${filter}`,
      `https://muster.papierkram.de/api/v1${path}?page=2&page_size=100${filter}`,
    ]);
  });

  it.each([0, -1, 999, 10_000, 2025.5, Number.NaN])("weist ungültiges Startjahr %s ab", (belegeAbJahr) => {
    expect(() => createPapierkramClient({ domain, apiKey, fetch: vi.fn(), belegeAbJahr })).toThrow(/Jahr/);
  });

  it("liest das Restkontingent der ersten Antwort und liefert den Wert im endgültigen 429", async () => {
    // Gekürzter, anonymisierter Originalmitschnitt der Rechnungsseite aus #416 (Kommentar 6736346706).
    // Die Header für den Kontingenttest sind nachgebildet.
    const first = Response.json(
      {
        type: "list",
        page: 1,
        page_size: 100,
        total_pages: 3,
        total_entries: 250,
        has_more: true,
        entries: [{ type: "invoice", id: 400002, document_date: "2026-11-23", invoice_no: null, state: "draft", total_gross: 2571.69 }],
      },
      { headers: { "X-Remaining-Quota": "12" } },
    );
    const rateLimit = new Response(null, { status: 429, headers: { "Retry-After": "1", "X-Remaining-Quota": "11" } });
    const quotaLimit = new Response(null, { status: 429, headers: { "X-Remaining-Quota": "0" } });
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(first).mockResolvedValueOnce(rateLimit).mockResolvedValueOnce(quotaLimit);
    const sleep = vi.fn<(ms: number) => Promise<void>>().mockResolvedValue(undefined);
    const onRemainingQuota = vi.fn();
    const client = createPapierkramClient({ domain, apiKey, fetch, sleep, onRemainingQuota, belegeAbJahr: 2026 });

    const invoices = client.list("invoices");
    expect(await invoices.next()).toEqual({
      done: false,
      value: { type: "invoice", id: 400002, document_date: "2026-11-23", invoice_no: null, state: "draft", total_gross: 2571.69 },
    });
    await invoices.return(undefined);
    await expect(client.pdf("invoices", 400003)).rejects.toMatchObject({ status: 429, remainingQuota: 0 });
    expect(onRemainingQuota).toHaveBeenCalledExactlyOnceWith(12);
    expect(sleep).toHaveBeenCalledExactlyOnceWith(1000);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://muster.papierkram.de/api/v1/income/invoices?page=1&page_size=100&document_date_range_start=2026-01-01",
      "https://muster.papierkram.de/api/v1/income/invoices/400003/pdf",
      "https://muster.papierkram.de/api/v1/income/invoices/400003/pdf",
    ]);
  });

  it.each([null, "", "-1", "1.5", "9007199254740992"])("ignoriert ungültiges oder fehlendes Restkontingent %s", async (header) => {
    const first = response(1, true, [101]);
    if (header !== null) first.headers.set("X-Remaining-Quota", header);
    const second = response(2, false, [102]);
    second.headers.set("X-Remaining-Quota", "12");
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const onRemainingQuota = vi.fn();
    const client = createPapierkramClient({ domain, apiKey, fetch, onRemainingQuota });

    await collect(client.list("invoices"));

    expect(onRemainingQuota).not.toHaveBeenCalled();
  });

  it("bricht einen falschen Seitenumschlag mit Hinweis ab", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(1, true, []));
    const client = createPapierkramClient({ domain, apiKey, fetch });
    await expect(collect(client.list("vouchers"))).rejects.toThrow("Seite 1");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("meldet eine Umleitung und sendet den Token nur an das gewählte Konto", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, { status: 302, headers: { Location: "https://example.org/" } }));
    const client = createPapierkramClient({ domain, apiKey, fetch });
    await expect(client.detail("vouchers", 42)).rejects.toMatchObject({ status: 302 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("beachtet Retry-After und verknüpft den Abruf mit der Konto-ID", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "2" } }))
      .mockResolvedValueOnce(response(1, false, [21]));
    const sleep = vi.fn<(ms: number) => Promise<void>>().mockResolvedValue(undefined);
    const client = createPapierkramClient({ domain, apiKey, fetch, sleep });

    expect(await collect(client.transactions(19))).toEqual([{ id: 21, raw_field: "erhalten" }]);
    expect(sleep).toHaveBeenCalledWith(2000);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(
      Array(2).fill("https://muster.papierkram.de/api/v1/banking/transactions?page=1&page_size=100&bank_connection_id=19"),
    );
  });

  it("prüft die Verbindung mit dem lesenden Info-Aufruf", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ api: { version: "1.0.0" } }));
    const client = createPapierkramClient({ domain, apiKey, fetch });
    expect(await client.info()).toEqual({ api: { version: "1.0.0" } });
    expect(fetch.mock.calls[0]?.[0]).toBe("https://muster.papierkram.de/api/v1/info");
  });

  it("meldet das erschöpfte API-Kontingent ohne Wiederholung", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, { status: 429, headers: { "X-Remaining-Quota": "0" } }));
    const sleep = vi.fn<(ms: number) => Promise<void>>().mockResolvedValue(undefined);
    const client = createPapierkramClient({ domain, apiKey, fetch, sleep });
    await expect(client.pdf("invoices", 42)).rejects.toThrow("API-Kontingent");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("liest das Beleg-PDF und liefert den Dateinamen aus dem Header", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response("%PDF-1.4", {
        headers: { "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=rechnung.pdf" },
      }),
    );
    const client = createPapierkramClient({ domain, apiKey, fetch });
    const file = await client.pdf("vouchers", 42);
    expect(file).toMatchObject({ filename: "rechnung.pdf", bytes: new TextEncoder().encode("%PDF-1.4") });
    expect(fetch.mock.calls[0]?.[0]).toBe("https://muster.papierkram.de/api/v1/expense/vouchers/42/pdf");
  });

  it("lehnt eine fremde Detail-ID und eine HTML-Seite als PDF ab", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ id: 43 }))
      .mockResolvedValueOnce(new Response("<html>", { headers: { "Content-Type": "text/html" } }));
    const client = createPapierkramClient({ domain, apiKey, fetch });
    await expect(client.detail("invoices", 42)).rejects.toThrow("Beleg 42");
    await expect(client.pdf("invoices", 42)).rejects.toThrow("kein PDF");
  });

  it("bricht ein angekündigt zu großes Original-PDF ab", async () => {
    const body = new Response("%PDF-1.4", { headers: { "content-length": String(20 * 1024 * 1024 + 1) } });
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(body);
    const client = createPapierkramClient({ domain, apiKey, fetch });
    await expect(client.pdf("invoices", 42)).rejects.toThrow("20 MB");
  });

  it("stoppt ein Original-PDF ohne Längenangabe am Größenlimit", async () => {
    const cancel = vi.fn();
    const block = new Uint8Array(1024 * 1024);
    block.set(new TextEncoder().encode("%PDF-1.4"));
    let read = 0;
    const body = new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          if (read++ === 24) controller.close();
          else controller.enqueue(block);
        },
        cancel,
      }),
    );
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(body);
    const client = createPapierkramClient({ domain, apiKey, fetch });
    const outcome = await client.pdf("estimates", 42).then(
      () => "PDF geladen",
      (error: Error) => error.message,
    );
    expect(outcome).toContain("20 MB");
    expect(cancel).toHaveBeenCalledOnce();
    expect(read).toBeLessThan(24);
  });

  it("behandelt eine Teillieferung nicht als Original-PDF", async () => {
    const body = new Response("%PDF-1.4", { status: 206, headers: { "content-range": "bytes 0-7/20" } });
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(body);
    const client = createPapierkramClient({ domain, apiKey, fetch });
    await expect(client.pdf("vouchers", 42)).rejects.toThrow("vollständiges PDF");
  });

  it("meldet den fehlenden Originalstand auch wenn das Abbrechen der Teillieferung fehlschlägt", async () => {
    const body = new Response(
      new ReadableStream<Uint8Array>({
        cancel() {
          throw new Error("Verbindung beendet");
        },
      }),
      { status: 206 },
    );
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(body);
    const client = createPapierkramClient({ domain, apiKey, fetch });
    await expect(client.pdf("vouchers", 42)).rejects.toMatchObject({ status: 206, message: expect.stringContaining("vollständiges PDF") });
  });
});
