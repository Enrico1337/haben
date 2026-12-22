import { describe, expect, it } from "vitest";
import { SevdeskClient } from "../client.ts";
import { aufzeichnenderFetch, speicherImArbeitsspeicher } from "./aufzeichnung.ts";
import { sevdeskSicherungsplan } from "./plan.ts";
import { wiedergabeFetch } from "./wiedergabe.ts";

/* #3629: Auftrags-PDFs im Skript nur unter denselben Sperren wie createOrderPdfImporter (geprüfte Version, Nachkontrolle) */

const ORIGIN = "https://my.sevdesk.de";
const BASE = `${ORIGIN}/api/v1`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const PDF = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
const auftrag = (id: string, version = "1") => ({
  id,
  objectName: "Order",
  orderNumber: `AN-${id}`,
  orderDate: "2024-03-05T00:00:00+01:00",
  orderType: "AN",
  status: "200",
  version,
  currency: "EUR",
  sumNet: "100",
  sumGross: "119",
  addressCountry: { id: "1", objectName: "StaticCountry" },
});

/** sevDesk mit zwei Angeboten; `aendert`: das PDF eines Auftrags ändert ihn (andere Version danach); `umsortiert`: danach dieselben Felder in anderer Reihenfolge */
function sevdesk(buchhaltung: string, aendert: string | null = null, umsortiert = false, scheitert = false) {
  const pdfs: string[] = [];
  const geaendert = new Set<string>();
  const fetch = (async (u: string | URL) => {
    const url = new URL(String(u));
    const pfad = url.pathname.replace("/api/v1", "");
    const ersteSeite = (url.searchParams.get("offset") ?? "0") === "0";
    const liste = (a: unknown[]) => json({ objects: ersteSeite ? a : [], total: a.length });
    if (pfad === "/Tools/bookkeepingSystemVersion") return json({ objects: { version: buchhaltung } });
    if (pfad === "/Order") return liste([auftrag("1"), auftrag("2")]);
    const pdf = /^\/Order\/(\d+)\/getPdf$/.exec(pfad);
    if (pdf) {
      pdfs.push(pdf[1]!);
      if (pdf[1] === aendert) geaendert.add(pdf[1]!);
      if (scheitert) return json({ error: { message: "kaputt" } }, 500);
      return new Response(PDF, { headers: { "content-type": "application/pdf" } });
    }
    const einzeln = /^\/Order\/(\d+)$/.exec(pfad);
    if (einzeln) {
      const a = auftrag(einzeln[1]!, geaendert.has(einzeln[1]!) ? "2" : "1");
      const nachPdf = umsortiert && pdfs.includes(einzeln[1]!);
      // Auch verschachtelte Felder in anderer Reihenfolge, wie sie ein Server liefern darf
      return json({ objects: [nachPdf ? { ...a, addressCountry: { objectName: "StaticCountry", id: "1" } } : a] });
    }
    return liste([]);
  }) as typeof globalThis.fetch;
  return { fetch, pdfs };
}

async function aufzeichnen(buchhaltung: string, aendert: string | null = null, umsortiert = false, scheitert = false) {
  const konto = sevdesk(buchhaltung, aendert, umsortiert, scheitert);
  const speicher = speicherImArbeitsspeicher();
  const { fetch } = aufzeichnenderFetch({ fetch: konto.fetch, speicher, origin: ORIGIN, baseUrl: BASE });
  const client = new SevdeskClient({ apiKey: "web-sitzung", baseUrl: BASE, fetch, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} });
  await sevdeskSicherungsplan(client, { stichtag: "2026-12-21" });
  return { pdfs: konto.pdfs, speicher };
}

describe("Sicherungsplan: Auftrags-PDFs", () => {
  it("holt in einer nicht geprüften Buchhaltungsversion kein Auftrags-PDF", async () => {
    const { pdfs } = await aufzeichnen("3.0");
    expect(pdfs).toEqual([]);
  });

  it("holt in Version 1.0 jedes PDF und den Auftrag danach frisch", async () => {
    const { pdfs, speicher } = await aufzeichnen("1.0");
    expect(pdfs).toEqual(["1", "2"]);
    expect([...speicher.antworten.keys()]).toEqual(expect.arrayContaining(["GET /Order/1", "GET /Order/1 nach PDF"]));
  });

  it("hält dieselben Felder in anderer Reihenfolge nicht für eine Änderung", async () => {
    const { pdfs } = await aufzeichnen("1.0", null, true);
    expect(pdfs).toEqual(["1", "2"]);
  });

  it("prüft auch nach einem gescheiterten PDF nach und holt dann keine weiteren", async () => {
    // Wie retrievePdf in order-pdfs.ts: Auch ein fehlgeschlagener Abruf kann den Auftrag verändert haben
    const { pdfs, speicher } = await aufzeichnen("1.0", "1", false, true);
    expect(pdfs).toEqual(["1"]);
    expect(speicher.antworten.has("GET /Order/1 nach PDF")).toBe(true);
  });

  it("hört nach einer Änderung am Auftrag mit weiteren Auftrags-PDFs auf, und die Wiedergabe sieht die Änderung", async () => {
    const { pdfs, speicher } = await aufzeichnen("1.0", "1");
    expect(pdfs).toEqual(["1"]);
    // Wiedergabe wie createOrderPdfImporter: Stand vor und nach dem PDF unterscheiden sich wie bei sevDesk
    const wiedergabe = wiedergabeFetch({ antworten: speicher.antworten }, BASE);
    const client = new SevdeskClient({ apiKey: "web-sicherung", baseUrl: BASE, fetch: wiedergabe.fetch, minIntervalMs: 0, maxRetries: 0 });
    const vorher = await client.order("1");
    await client.orderPdf("1");
    const nachher = await client.order("1");
    expect([vorher.version, nachher.version]).toEqual(["1", "2"]);
    expect(wiedergabe.fehlend).toEqual([]);
  });
});

/** sevDesk mit Rechnung 101, deren getPdf `pdfStatus` liefert, und ihrer Kopie DA2 in der Dateiablage */
function mitAblage(pdfStatus: number) {
  const dateien: string[] = [];
  const fetch = (async (u: string | URL) => {
    const url = new URL(String(u));
    const pfad = url.pathname.replace("/api/v1", "");
    const ersteSeite = (url.searchParams.get("offset") ?? "0") === "0";
    const liste = (a: unknown[]) => json({ objects: ersteSeite ? a : [], total: a.length });
    if (pfad === "/Tools/bookkeepingSystemVersion") return json({ objects: { version: "2.0" } });
    if (pfad === "/Invoice" && !url.searchParams.get("invoiceType"))
      return liste([{ id: "101", objectName: "Invoice", status: "1000", invoiceType: "RE", currency: "EUR", sumNet: "0" }]);
    if (pfad === "/Invoice/101/getPdf")
      return pdfStatus === 200 ? new Response(PDF, { headers: { "content-type": "application/pdf" } }) : json({ error: { message: "nicht da" } }, pdfStatus);
    if (pfad === "/Document")
      return liste([{ id: "DA2", objectName: "Document", baseObject: { id: "101", objectName: "Invoice" }, filename: "RE-1001", extension: "pdf" }]);
    const datei = /^\/Document\/(\w+)\/download$/.exec(pfad);
    if (datei) {
      dateien.push(datei[1]!);
      return new Response(PDF, { headers: { "content-type": "application/pdf" } });
    }
    return liste([]);
  }) as typeof globalThis.fetch;
  return { fetch, dateien };
}

describe("Sicherungsplan: Dateiablage", () => {
  async function dateienBei(pdfStatus: number) {
    const konto = mitAblage(pdfStatus);
    const speicher = speicherImArbeitsspeicher();
    const { fetch } = aufzeichnenderFetch({ fetch: konto.fetch, speicher, origin: ORIGIN, baseUrl: BASE });
    const client = new SevdeskClient({ apiKey: "web-sitzung", baseUrl: BASE, fetch, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} });
    await sevdeskSicherungsplan(client, { stichtag: "2026-12-22" });
    return konto.dateien;
  }

  it("lässt die Kopie einer Rechnung aus, deren PDF getPdf schon geliefert hat", async () => {
    expect(await dateienBei(200)).toEqual([]);
  });

  it.each([404, 400])("holt die Kopie, wenn getPdf mit %i kein PDF liefert", async (status) => {
    // Sonst fehlte sie im Lauf aus der Sicherung, und importSevdeskFileStore scheiterte mit 410
    expect(await dateienBei(status)).toEqual(["DA2"]);
  });
});
