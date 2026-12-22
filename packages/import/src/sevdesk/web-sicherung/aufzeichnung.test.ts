import { describe, expect, it } from "vitest";
import { SevdeskClient } from "../client.ts";
import { isStatus } from "../error.ts";
import { aufzeichnenderFetch, speicherImArbeitsspeicher } from "./aufzeichnung.ts";
import { SEV_WEB_TEILE_HOECHSTENS, sevWebSchluessel } from "./format.ts";
import { teilBauen, teileEinteilen, teileFuerHaben } from "./teile.ts";
import { leseSevdeskSicherung, SevdeskWebSicherungError, wiedergabeFetch } from "./wiedergabe.ts";

/* #3629: Aufzeichnen im Browser, Anhalten bei 401, Fortsetzen ohne Doppeltes, Wiedergabe in Haben */

const ORIGIN = "https://my.sevdesk.de";
const BASE = `${ORIGIN}/api/v1`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const PDF = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");

/** sevDesk mit Anmeldung über Cookie; `abmelden` lässt jede weitere Anfrage mit 401 enden */
function sevdesk() {
  const anfragen: string[] = [];
  let abgemeldet = false;
  const fetch = (async (u: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(u));
    anfragen.push(`${init.method ?? "GET"} ${url.pathname}${url.search}`);
    if (abgemeldet || new Headers(init.headers).has("authorization")) return json({ message: "Authentication required" }, 401);
    if (url.pathname === "/api/v1/Contact") return json({ objects: url.searchParams.get("offset") === "0" ? [{ id: "7", name: "Kindl" }] : [], total: 1 });
    if (url.pathname === "/api/v1/Invoice") return json({ objects: url.searchParams.get("offset") === "0" ? [{ id: "101" }, { id: "102" }] : [], total: 2 });
    if (url.pathname === "/api/v1/Invoice/101/getPdf")
      return json({ objects: { filename: "RE-101.pdf", mimeType: "application/pdf", base64encoded: true, content: Buffer.from(PDF).toString("base64") } });
    if (url.pathname === "/api/v1/Invoice/102/getPdf") return json({ error: { message: "kaputt" } }, 503);
    if (url.pathname === "/api/v1/Progress/getProgress") return json({ objects: { percent: anfragen.length } });
    return json({ error: { message: "unbekannt" } }, 404);
  }) as typeof globalThis.fetch;
  const abmelden = () => {
    abgemeldet = true;
  };
  const anmelden = () => {
    abgemeldet = false;
  };
  return { fetch, anfragen, abmelden, anmelden };
}

const clientMit = (fetch: typeof globalThis.fetch) =>
  new SevdeskClient({ apiKey: "web-sitzung", baseUrl: BASE, fetch, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} });

const alle = async <T>(g: AsyncGenerator<T>) => {
  const out: T[] = [];
  for await (const o of g) out.push(o);
  return out;
};

describe("aufzeichnenderFetch", () => {
  it("hält bei 401 an, speichert nichts davon und fragt danach nicht mehr", async () => {
    const api = sevdesk();
    const speicher = speicherImArbeitsspeicher();
    const { fetch, zustand } = aufzeichnenderFetch({ fetch: api.fetch, speicher, origin: ORIGIN, baseUrl: BASE });
    const client = clientMit(fetch);
    await alle(client.contacts());
    api.abmelden();
    const fehler = await alle(client.invoices()).catch((e: unknown) => e);
    expect(isStatus(fehler, 401)).toBe(true);
    expect(zustand.abgelaufen).toBe(true);
    const bisher = api.anfragen.length;
    expect(isStatus(await client.invoicePdf("101").catch((e: unknown) => e), 401)).toBe(true);
    expect(api.anfragen).toHaveLength(bisher);
    expect([...speicher.antworten.keys()].some((k) => k.startsWith("GET /Invoice"))).toBe(false);
  });

  it("setzt nach dem Neuladen mit demselben Speicher fort, ohne etwas doppelt zu fragen", async () => {
    const api = sevdesk();
    const speicher = speicherImArbeitsspeicher();
    const erster = aufzeichnenderFetch({ fetch: api.fetch, speicher, origin: ORIGIN, baseUrl: BASE });
    await alle(clientMit(erster.fetch).contacts());
    api.abmelden();
    await alle(clientMit(erster.fetch).invoices()).catch(() => null);
    // Neu geladen: neuer Zustand, derselbe Speicher (IndexedDB im Browser)
    api.anmelden();
    const gezaehlt = api.anfragen.length;
    const zweiter = aufzeichnenderFetch({ fetch: api.fetch, speicher, origin: ORIGIN, baseUrl: BASE });
    const client = clientMit(zweiter.fetch);
    expect(await alle(client.contacts())).toEqual([{ id: "7", name: "Kindl" }]);
    await alle(client.invoices());
    const neu = api.anfragen.slice(gezaehlt);
    expect(neu.every((a) => a.startsWith("GET /api/v1/Invoice?"))).toBe(true);
    expect(new Set(neu).size).toBe(neu.length);
    expect(zweiter.zustand.ausSpeicher).toBeGreaterThan(0);
  });

  it("hält Fehler von sevDesk (5xx) und den Fortschritt eines Exports nicht fest", async () => {
    const api = sevdesk();
    const speicher = speicherImArbeitsspeicher();
    const { fetch } = aufzeichnenderFetch({ fetch: api.fetch, speicher, origin: ORIGIN, baseUrl: BASE });
    const client = clientMit(fetch);
    await expect(client.invoicePdf("102")).rejects.toThrow();
    const erst = await client.datevExportProgress("h");
    const dann = await client.datevExportProgress("h");
    expect(dann!.percent).toBeGreaterThan(erst!.percent);
    expect([...speicher.antworten.keys()]).toEqual([]);
  });
});

describe("Inhaltsart der Dateien", () => {
  it("liest die JSON-Hülle von getPdf auch, wenn sevDesk sie als application/pdf auszeichnet", async () => {
    // Am Konto gesehen (21.12.2026): Auf Accept „application/json, application/pdf, */*“ antwortet getPdf in der
    // Web-Sitzung mit Content-Type application/pdf, der Inhalt ist aber die JSON-Hülle mit dem PDF in base64
    const huelle = { objects: { filename: "RE-101.pdf", mimetype: "application/pdf", base64Encoded: true, content: Buffer.from(PDF).toString("base64") } };
    const fetch = (async () =>
      new Response(JSON.stringify(huelle), { headers: { "content-type": "application/pdf; charset=UTF-8" } })) as unknown as typeof globalThis.fetch;
    const speicher = speicherImArbeitsspeicher();
    const aufzeichnung = aufzeichnenderFetch({ fetch, speicher, origin: ORIGIN, baseUrl: BASE });
    const datei = await clientMit(aufzeichnung.fetch).invoicePdf("101");
    expect(new TextDecoder().decode(datei?.bytes)).toBe(new TextDecoder().decode(PDF));
    expect(datei?.filename).toBe("RE-101.pdf");
    expect([...speicher.antworten.values()][0]?.contentType).toBe("application/json");
  });

  it("lässt eine echte PDF-Antwort unverändert", async () => {
    const fetch = (async () => new Response(PDF, { headers: { "content-type": "application/pdf" } })) as unknown as typeof globalThis.fetch;
    const aufzeichnung = aufzeichnenderFetch({ fetch, speicher: speicherImArbeitsspeicher(), origin: ORIGIN, baseUrl: BASE });
    const datei = await clientMit(aufzeichnung.fetch).invoicePdf("101");
    expect(datei?.bytes).toEqual(PDF);
    expect(datei?.mimeType).toBe("application/pdf");
  });
});

describe("Sicherung in Teilen und Wiedergabe", () => {
  async function aufgezeichnet() {
    const api = sevdesk();
    const speicher = speicherImArbeitsspeicher();
    const { fetch } = aufzeichnenderFetch({ fetch: api.fetch, speicher, origin: ORIGIN, baseUrl: BASE });
    const client = clientMit(fetch);
    await alle(client.contacts());
    await alle(client.invoices());
    await client.invoicePdf("101");
    await client.document("404");
    return speicher.antworten;
  }

  const kopf = { sicherung: "lauf-1", erstellt: "2026-12-20T10:00:00.000Z", stichtag: "2026-12-20", origin: ORIGIN };

  function teile(antworten: Map<string, import("./format.ts").SevWebAntwort>, grenze: number) {
    const einteilung = teileEinteilen(
      [...antworten].map(([k, a]) => [k, a.body.byteLength]),
      grenze,
    );
    return einteilung.map((schluessel, n) => ({
      name: `teil-${n + 1}.zip`,
      bytes: teilBauen(
        kopf,
        n + 1,
        einteilung.length,
        schluessel.map((k) => [k, antworten.get(k)!]),
      ),
    }));
  }

  it("liefert über die Teile dieselben Antworten wie sevDesk, auch Dateien und 404", async () => {
    const antworten = await aufgezeichnet();
    const parts = teile(antworten, 200);
    expect(parts.length).toBeGreaterThan(1);
    const sicherung = leseSevdeskSicherung(parts.reverse());
    expect(sicherung.stichtag).toBe("2026-12-20");
    const { fetch, fehlend } = wiedergabeFetch(sicherung, "https://my.sevdesk.de/api/v1");
    const client = clientMit(fetch);
    expect(await alle(client.contacts())).toEqual([{ id: "7", name: "Kindl" }]);
    expect((await alle(client.invoices())).map((i) => i.id)).toEqual(["101", "102"]);
    expect((await client.invoicePdf("101"))!.bytes).toEqual(PDF);
    expect(await client.document("404")).toBeNull();
    expect(fehlend).toEqual([]);
    // Nicht gesichert: der Client wirft, der Schlüssel steht in fehlend
    await expect(client.invoicePdf("102")).rejects.toThrow(/Nicht in der Sicherung: GET \/Invoice\/102\/getPdf\?preventSendBy=true/);
    expect(fehlend).toEqual(["GET /Invoice/102/getPdf?preventSendBy=true"]);
  });

  it("verlangt alle Teile eines Laufs", async () => {
    const parts = teile(await aufgezeichnet(), 200);
    expect(() => leseSevdeskSicherung(parts.slice(1))).toThrow(SevdeskWebSicherungError);
    expect(() => leseSevdeskSicherung(parts.slice(1))).toThrow(/Es fehlen? (Teil|die Teile) 1 /);
    const fremd = teilBauen({ ...kopf, sicherung: "lauf-2" }, 1, parts.length, []);
    expect(() => leseSevdeskSicherung([...parts.slice(1), { name: "fremd.zip", bytes: fremd }])).toThrow(/anderen Sicherung/);
  });

  it("lehnt eine Teilzahl über der Grenze des Uploads und einen Teil hinter der letzten Nummer ab", () => {
    const zuViele = teilBauen(kopf, 1, SEV_WEB_TEILE_HOECHSTENS + 1, []);
    expect(() => leseSevdeskSicherung([{ name: "a.zip", bytes: zuViele }])).toThrow(/keine Sicherung/);
    const dahinter = teilBauen(kopf, 3, 2, []);
    expect(() => leseSevdeskSicherung([{ name: "b.zip", bytes: dahinter }])).toThrow(/keine Sicherung/);
  });

  it("teilt nie in mehr Teile, als Haben in einem Upload annimmt", () => {
    const mb = 1024 * 1024;
    // 30 Antworten zu je 40 MB: zu 50 MB wären es 30 Teile, zu 95 MB passen zwei in einen
    const gross = Array.from({ length: 30 }, (_, n) => [`k${n}`, 40 * mb] as [string, number]);
    expect(teileFuerHaben(gross).length).toBeLessThanOrEqual(SEV_WEB_TEILE_HOECHSTENS);
    const zuGross = Array.from({ length: 50 }, (_, n) => [`k${n}`, 90 * mb] as [string, number]);
    expect(() => teileFuerHaben(zuGross)).toThrow(/mehr als 20 Teile/);
  });

  it("ordnet Abfragen unabhängig von ihrer Reihenfolge zu", () => {
    expect(sevWebSchluessel("get", `${BASE}/Invoice?offset=0&limit=100&countAll=true`, BASE)).toBe(
      sevWebSchluessel("GET", `${BASE}/Invoice?countAll=true&limit=100&offset=0`, BASE),
    );
    expect(sevWebSchluessel("GET", "https://other.example/api/v1/Invoice", BASE)).toBe("GET https://other.example/api/v1/Invoice");
  });

  it("lehnt ungültige HTTP-Statuscodes und Header-Werte in anfragen.json ab", () => {
    const ungueltigStatus = teilBauen(kopf, 1, 1, [
      ["GET /Contact", { status: 999, contentType: "application/json", contentDisposition: null, body: new Uint8Array() }],
    ]);
    expect(() => leseSevdeskSicherung([{ name: "status.zip", bytes: ungueltigStatus }])).toThrow(SevdeskWebSicherungError);

    const statusUnter200 = teilBauen(kopf, 1, 1, [
      ["GET /Contact", { status: 101, contentType: "application/json", contentDisposition: null, body: new Uint8Array() }],
    ]);
    expect(() => leseSevdeskSicherung([{ name: "status101.zip", bytes: statusUnter200 }])).toThrow(SevdeskWebSicherungError);

    const ungueltigHeader = teilBauen(kopf, 1, 1, [
      ["GET /Contact", { status: 200, contentType: "application/json\r\nX-Test: 1", contentDisposition: null, body: new Uint8Array() }],
    ]);
    expect(() => leseSevdeskSicherung([{ name: "header.zip", bytes: ungueltigHeader }])).toThrow(SevdeskWebSicherungError);
  });
});
