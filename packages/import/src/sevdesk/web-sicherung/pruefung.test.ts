import { describe, expect, it } from "vitest";
import { SevdeskClient } from "../client.ts";
import { aufzeichnenderFetch, speicherImArbeitsspeicher } from "./aufzeichnung.ts";
import { datevLinkImBrowser, pruefeSevdeskAnfrage, SevdeskAnfrageAbgelehnt } from "./pruefung.ts";

/* #3629: Das Sicherungsskript liest nur; einziger POST ist der DATEV-Auftrag mit enshrineDocuments=false. */

const ORIGIN = "https://my.sevdesk.de";
const BASE = `${ORIGIN}/api/v1`;
const url = (pfad: string) => new URL(pfad, ORIGIN);

describe("pruefeSevdeskAnfrage", () => {
  it("lässt GET unter /api/v1 mit Anmeldung durch", () => {
    expect(pruefeSevdeskAnfrage("GET", url("/api/v1/Invoice?limit=100"), ORIGIN)).toEqual({ mitAnmeldung: true });
  });

  it("lässt den DATEV-Auftrag nur mit enshrineDocuments=false durch", () => {
    expect(pruefeSevdeskAnfrage("POST", url("/api/v1/Export/createDatevCsvZipExportJob?enshrineDocuments=false&scope=EXTCD"), ORIGIN).mitAnmeldung).toBe(true);
    for (const query of ["", "?enshrineDocuments=true", "?enshrineDocuments=1", "?enshrineDocuments=false&enshrineDocuments=true"])
      expect(() => pruefeSevdeskAnfrage("POST", url(`/api/v1/Export/createDatevCsvZipExportJob${query}`), ORIGIN)).toThrow(SevdeskAnfrageAbgelehnt);
  });

  it.each([
    ["POST", "/api/v1/Voucher/Factory/saveVoucher"],
    ["PUT", "/api/v1/Invoice/1/sendBy"],
    ["DELETE", "/api/v1/Contact/7"],
    ["PATCH", "/api/v1/Invoice/1"],
    ["GET", "/api/v1/BookingJob/Factory/bookAllFailedBookingJobs"],
    ["GET", "/admin/steuerberater"],
    ["GET", "/api/v1/Booking%4Aob/Factory/bookAllFailedBookingJobs"],
    ["GET", "/api/v1/%E0%A4%A"],
  ])("lehnt %s %s ab", (method, pfad) => {
    expect(() => pruefeSevdeskAnfrage(method, url(pfad), ORIGIN)).toThrow(SevdeskAnfrageAbgelehnt);
  });

  it("lehnt fremde Hosts ab, außer GET ohne Anmeldung an den Dateispeicher des DATEV-Exports", () => {
    expect(() => pruefeSevdeskAnfrage("GET", new URL("https://haben.example/api/v1/Invoice"), ORIGIN)).toThrow(SevdeskAnfrageAbgelehnt);
    const s3 = new URL("https://bucket.s3.eu-central-1.amazonaws.com/export.zip?X-Amz-Signature=1");
    expect(pruefeSevdeskAnfrage("GET", s3, ORIGIN)).toEqual({ mitAnmeldung: false });
    expect(() => pruefeSevdeskAnfrage("PUT", s3, ORIGIN)).toThrow(SevdeskAnfrageAbgelehnt);
  });
});

describe("DATEV-Auftrag aus dem Skript", () => {
  it("sendet POST /Export/createDatevCsvZipExportJob mit enshrineDocuments=false, ohne Authorization, mit Cookie", async () => {
    const gesendet: { url: string; init: RequestInit }[] = [];
    const { fetch } = aufzeichnenderFetch({
      fetch: (async (u: string | URL, init: RequestInit) => {
        gesendet.push({ url: String(u), init });
        return new Response(JSON.stringify({ objects: "job-1" }), { status: 201, headers: { "content-type": "application/json" } });
      }) as typeof globalThis.fetch,
      speicher: speicherImArbeitsspeicher(),
      origin: ORIGIN,
      baseUrl: BASE,
    });
    const client = new SevdeskClient({ apiKey: "web-sitzung", baseUrl: BASE, fetch, minIntervalMs: 0 });
    expect(await client.createDatevExportJob("2025-01-01", "2025-12-31")).toBe("job-1");
    expect(gesendet).toHaveLength(1);
    const [{ url: u, init }] = gesendet as [{ url: string; init: RequestInit }];
    expect(init.method).toBe("POST");
    expect(new URL(u).pathname).toBe("/api/v1/Export/createDatevCsvZipExportJob");
    expect(new URL(u).searchParams.getAll("enshrineDocuments")).toEqual(["false"]);
    expect(init.credentials).toBe("same-origin");
    expect(new Headers(init.headers).has("authorization")).toBe(false);
  });
});

describe("DATEV-Export über den Link im Browser", () => {
  const S3 = "https://sevdesk-exports.s3.eu-central-1.amazonaws.com/datev.zip?X-Amz-Signature=abc";

  it("nur nach einem Netzfehler von fetch und nur zum Dateispeicher", () => {
    expect(datevLinkImBrowser(new TypeError("Failed to fetch"), S3)).toBe(true);
    // Die Prüfung in downloadDatevExport hat abgelehnt (fremder Host, http, Größe): nie über den Link
    expect(datevLinkImBrowser(new Error("Der Link zum DATEV-Export zeigt nicht auf den Dateispeicher von sevDesk."), S3)).toBe(false);
    expect(datevLinkImBrowser(new TypeError("Failed to fetch"), "https://evil.example/datev.zip")).toBe(false);
    expect(datevLinkImBrowser(new TypeError("Failed to fetch"), "http://sevdesk-exports.s3.amazonaws.com/datev.zip")).toBe(false);
    expect(datevLinkImBrowser(new TypeError("Failed to fetch"), "javascript:alert(1)")).toBe(false);
  });
});
