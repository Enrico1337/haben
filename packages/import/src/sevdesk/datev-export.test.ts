import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SevdeskApiError, SevdeskClient } from "./client.ts";
import { DATEV_EXPORT_QUERY } from "./datev-auftrag.ts";

const auftrag = JSON.parse(readFileSync(new URL("../../test-fixtures/sevdesk/buchhaltung-1.0/datev-exportauftrag.json", import.meta.url), "utf8")) as Record<
  string,
  { status: number; body: unknown; query?: Record<string, string> }
>;

type Call = { url: URL; method: string; auth: string | null };
const S3 = "https://sevexport-filestorage-workload-prod.s3.eu-central-1.amazonaws.com/datei.zip";

function client(answer: (url: URL, method: string) => Response) {
  const calls: Call[] = [];
  const c = new SevdeskClient({
    apiKey: "token",
    minIntervalMs: 0,
    sleep: async () => {},
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      calls.push({ url, method, auth: new Headers(init?.headers).get("authorization") });
      return answer(url, method);
    }) as typeof fetch,
  });
  return { c, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("DATEV-Export über die API (Version 1.0)", () => {
  it("schreibt nie fest: enshrineDocuments ist in jedem Zeitraum false", () => {
    for (const [from, to] of <[string, string][]>[
      ["2025-01-01", "2025-12-31"],
      ["2024-03-31", "2024-10-27"],
      ["2026-02-01", "2026-02-28"],
    ]) {
      expect(DATEV_EXPORT_QUERY(from, to).enshrineDocuments).toBe("false");
    }
  });

  it("rechnet den Zeitraum wie im echten Auftrag in Sekunden ab Mitternacht Europe/Berlin, Sommer- und Winterzeit", () => {
    const q = DATEV_EXPORT_QUERY("2025-10-01", "2025-10-31");
    expect({ startDate: q.startDate, endDate: q.endDate }).toEqual({ startDate: auftrag.auftrag!.query!.startDate, endDate: auftrag.auftrag!.query!.endDate });
    expect({ ...q, includeDocumentImages: auftrag.auftrag!.query!.includeDocumentImages }).toEqual(auftrag.auftrag!.query);
  });

  it("legt den Auftrag mit genau einem POST an, ohne Wiederholung bei einem Fehler", async () => {
    const ok = client(() => json(auftrag.auftrag!.body, 201));
    expect(await ok.c.createDatevExportJob("2025-10-01", "2025-10-31")).toBe("00000000-0000-0000-0000-000000000001");
    expect(ok.calls.map((x) => [x.method, x.url.pathname, x.url.searchParams.get("enshrineDocuments")])).toEqual([
      ["POST", "/api/v1/Export/createDatevCsvZipExportJob", "false"],
    ]);
    const kaputt = client(() => json({ error: { message: "kaputt" } }, 503));
    await expect(kaputt.c.createDatevExportJob("2025-10-01", "2025-10-31")).rejects.toThrow(/POST \/Export\/createDatevCsvZipExportJob/);
    expect(kaputt.calls).toHaveLength(1);
  });

  it("liest Hash, Fortschritt und Download-Link wie sevDesk sie liefert, alles per GET", async () => {
    const { c, calls } = client((url) => {
      if (url.pathname.endsWith("/generateDownloadHash")) return json(auftrag.generateDownloadHash!.body);
      if (url.pathname.endsWith("/getProgress")) return json(url.searchParams.get("hash")?.startsWith("0") ? auftrag.getProgress!.body : { objects: false });
      return json(auftrag.jobDownloadInfo!.body);
    });
    const hash = await c.datevExportProgressHash("job");
    expect(await c.datevExportProgress(hash)).toEqual({ percent: 100, failure: false, errors: [] });
    expect(await c.datevExportProgress("unbekannt")).toBeNull();
    expect((await c.datevExportDownloadInfo("job")).filename).toMatch(/^BITTE-ENTPACKEN_Buchungsstapel/);
    expect(calls.every((x) => x.method === "GET")).toBe(true);
  });

  it("lädt nur vom Dateispeicher (S3) über https, nie mit Token, und nie von anderen Hosts", async () => {
    const { c, calls } = client(() => new Response(new Uint8Array([80, 75, 3, 4])));
    await c.datevExportDownload("https://sevexport-filestorage-workload-prod.s3.eu-central-1.amazonaws.com/datei.zip?X-Amz-Signature=x");
    expect(calls.map((x) => x.auth)).toEqual([null]);
    for (const link of [
      "http://bucket.s3.eu-central-1.amazonaws.com/a.zip",
      "https://my.sevdesk.de/api/v1/a.zip",
      "https://intern.example/a.zip",
      "https://169.254.169.254/a",
    ])
      await expect(c.datevExportDownload(link)).rejects.toBeInstanceOf(SevdeskApiError);
    expect(calls).toHaveLength(1);
  });

  it("bricht den Download ab, sobald er größer als die Grenze wird", async () => {
    const gross = (laenge: number, ankuendigen: boolean) =>
      client(() => new Response(new Uint8Array(laenge), { headers: ankuendigen ? { "content-length": String(laenge) } : {} })).c;
    await expect(gross(2000, true).datevExportDownload(S3, 1000)).rejects.toThrow(/größer als/);
    await expect(gross(2000, false).datevExportDownload(S3, 1000)).rejects.toThrow(/größer als/);
    expect((await gross(500, false).datevExportDownload(S3, 1000)).byteLength).toBe(500);
  });

  it("hat im Client genau eine Stelle, die nicht liest", () => {
    // Alle Dateien des Zugangs ohne Tests: der Client in client.ts, seine Anfragen in anfragen.ts und was dazukommt
    const ordner = new URL("./", import.meta.url);
    const quelle = readdirSync(ordner)
      .filter((datei) => datei.endsWith(".ts") && !datei.endsWith(".test.ts"))
      .map((datei) => readFileSync(new URL(datei, ordner), "utf8"))
      .join("\n");
    expect(quelle.match(/method: "(POST|PUT|PATCH|DELETE)"/g)).toEqual(['method: "POST"']);
    expect(quelle).not.toMatch(/updateExportConfig|enshrineDocuments: "true"|\/enshrine\b/);
  });
});
