import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SevdeskClient } from "./client.ts";
import { mapSevStoredDocument, sevFolderPaths } from "./dateiablage.ts";
import { mapSevContactDetails, SEV_EXEMPT_VAT_HINT } from "./kontaktfelder.ts";
import type { SevContact } from "./types.ts";
import type { SevContactTimeTracking, SevDocumentFolder, SevStoredDocument, SevTextTemplate } from "./types-zusatzdaten.ts";
import { mapSevTextTemplate, mapSevTimeTracking } from "./zeiten.ts";

const fixture = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../test-fixtures/sevdesk/buchhaltung-1.0/${name}`, import.meta.url), "utf8")) as T;

// #3629: Dateiablage, weitere Kontaktfelder, Zeiten und Textvorlagen aus sevDesk
describe("Dateiablage aus sevDesk", () => {
  const { Document, DocumentFolder } = fixture<{ Document: { objects: SevStoredDocument[] }; DocumentFolder: { objects: SevDocumentFolder[] } }>(
    "dateiablage.json",
  );
  const paths = sevFolderPaths(DocumentFolder.objects);

  it("baut den Pfad der Ordner bis „Kunden“", () => {
    expect(paths.get("2012")).toBe("<anon> / <anon>");
    expect(paths.get("1")).toBe("<anon>");
  });

  it("hält einen Kreis in den Ordnern an", () => {
    const loop = sevFolderPaths([
      { id: "a", name: "A", parent: { id: "b", objectName: "DocumentFolder" } },
      { id: "b", name: "B", parent: { id: "a", objectName: "DocumentFolder" } },
    ]);
    expect(loop.get("a")).toBe("B / A");
  });

  it("nennt Kontakt, Ordner, Tag und den Beleg, dessen PDF sevDesk ablegt", () => {
    const [invoicePdf, orderPdf, own, loose, png] = Document.objects.map((d) => mapSevStoredDocument(d, paths));
    expect(invoicePdf).toMatchObject({ documentId: "3001", baseObject: "invoice/5003", contactId: "7002", folder: "<anon> / <anon>", date: "2026-12-17" });
    expect(orderPdf!.baseObject).toBe("order/6008");
    expect(own).toMatchObject({ baseObject: null, contactId: "7011", filename: "<anon>.pdf", contentHash: expect.stringMatching(/^0+2$/) });
    expect(loose).toMatchObject({ contactId: null, folder: "", folderId: null, filename: "<anon>.pdf" });
    expect(png!.filename).toBe("<anon>.png");
  });

  it("hängt die Endung nicht doppelt an und nimmt einen unbekannten Ordner mit seiner Nummer", () => {
    const mapped = mapSevStoredDocument({ id: 9, filename: "scan.PDF", extension: "pdf", folder: { id: "77", objectName: "DocumentFolder" } }, paths);
    expect(mapped).toMatchObject({ filename: "scan.PDF", folder: "Ordner 77", baseObject: null, date: null });
  });

  it("ruft Dateiablage, Ordner, Zeiten und Textvorlagen seitenweise ab", async () => {
    const paths: string[] = [];
    const client = new SevdeskClient({
      apiKey: "token",
      minIntervalMs: 0,
      sleep: async () => {},
      fetch: (async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        paths.push(url.pathname);
        return new Response(JSON.stringify({ objects: url.searchParams.get("offset") === "0" ? [{ id: "1" }] : [] }), {
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch,
    });
    for (const name of ["Document", "DocumentFolder", "ContactTimeTracking", "TextTemplate"] as const) {
      const items = client.archiveList(name);
      const out = [];
      for await (const item of items) out.push(item);
      expect(out).toEqual([{ id: "1" }]);
    }
    expect([...new Set(paths)]).toEqual(["/api/v1/Document", "/api/v1/DocumentFolder", "/api/v1/ContactTimeTracking", "/api/v1/TextTemplate"]);
  });
});

describe("Weitere Kontaktfelder aus sevDesk", () => {
  const [plain, agency, tooLong, empty] = fixture<{ Contact: { objects: SevContact[] } }>("kontakt-standardfelder.json").Contact.objects.map(
    mapSevContactDetails,
  );

  it("übernimmt eine Käuferreferenz ohne Form einer Leitweg-ID nicht und hält Bankverbindung und Zahlungsziel nur fürs Archiv", () => {
    expect(plain).toMatchObject({ leitwegId: "", problems: { leitwegId: "Käuferreferenz „9“ ist keine Leitweg-ID, nur im Archiv" } });
    expect(plain!.archiveOnly).toEqual([
      { name: "Käuferreferenz", value: "9" },
      { name: "Zahlungsziel", value: "14 Tage" },
      { name: "IBAN", value: "<anon>" },
      { name: "BIC", value: "<anon>" },
    ]);
  });

  it("nennt Behörde, Rabatt in Prozent, Skonto, Mandatsreferenz und meldet „umsatzsteuerbefreit“", () => {
    expect(agency).toMatchObject({ leitwegId: "04011000-1234512345-06", problems: { steuerfrei: SEV_EXEMPT_VAT_HINT } });
    expect(agency!.archiveOnly).toEqual([
      { name: "Käuferreferenz", value: "04011000-1234512345-06" },
      { name: "Behörde", value: "ja" },
      { name: "Rabatt", value: "2,5 %" },
      { name: "Skonto", value: "2 % in 10 Tagen" },
      { name: "Umsatzsteuerbefreit", value: "ja" },
      { name: "Mandatsreferenz", value: "<anon>" },
    ]);
  });

  it("übernimmt eine Leitweg-ID in ihrer Form, mit und ohne Feinadressierung", () => {
    const leitweg = (buyerReference: string) => mapSevContactDetails({ id: "1", buyerReference } as SevContact).leitwegId;
    expect(leitweg("991-01234-44")).toBe("991-01234-44");
    expect(leitweg("04011000-44")).toBe("04011000-44");
    expect(leitweg("99")).toBe("");
    expect(leitweg("ABC-12")).toBe("");
  });

  it("lässt eine zu lange Leitweg-ID weg und nennt den Grund; ein fester Rabatt in Euro", () => {
    expect(tooLong).toMatchObject({ leitwegId: "", problems: { leitwegId: "Leitweg-ID: höchstens 46 Zeichen" } });
    expect(tooLong!.archiveOnly).toContainEqual({ name: "Rabatt", value: "15 €" });
  });

  it("hat ohne Angaben nichts zu übernehmen", () => {
    expect(empty).toEqual({ sevdeskId: "7104", leitwegId: "", problems: {}, archiveOnly: [] });
  });
});

describe("Zeiten und Textvorlagen aus sevDesk", () => {
  const { ContactTimeTracking, TextTemplate } = fixture<{
    ContactTimeTracking: { objects: SevContactTimeTracking[] };
    TextTemplate: { objects: SevTextTemplate[] };
  }>("zeiten-textvorlagen.json");

  it("rechnet Stunden in Minuten und Beträge in Cent", () => {
    const [zero, oneMinute, billed] = ContactTimeTracking.objects.map(mapSevTimeTracking);
    expect(zero).toMatchObject({ date: "2025-02-24", minutes: 0, billable: true, usedAt: null, contactId: "7011", userId: "9005", status: "400" });
    expect(oneMinute!.minutes).toBe(1);
    expect(billed).toMatchObject({ minutes: 90, hourlyNet: 8000, sumNet: 12000, sumGross: 14280, usedAt: "2026-01-12", taxRate: "19" });
  });

  it("benennt Belegart, Textart und Kategorie und entfernt das HTML", () => {
    const [signature, head] = TextTemplate.objects.map(mapSevTextTemplate);
    expect(signature).toMatchObject({ objectType: "alle", textType: "Signatur", category: "E-Mail", main: true, text: "<anon>", html: "<anon>" });
    expect(head).toMatchObject({ objectType: "Rechnung", textType: "Kopftext", category: "Beleg" });
    expect(mapSevTextTemplate({ id: 1, objectType: "XY", textType: null }).objectType).toBe("XY");
  });
});
