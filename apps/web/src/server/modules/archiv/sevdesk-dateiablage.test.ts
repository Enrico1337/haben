import { createHash } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ablageFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/dateiablage.json" with { type: "json" };
import kontaktFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/kontakt-standardfelder.json" with { type: "json" };
import zeitenFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/zeiten-textvorlagen.json" with { type: "json" };
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

// #3629: Dateiablage als „Sonstiges“ ins Archiv, weitere Kontaktfelder, Zeiten und Textvorlagen aus sevDesk
describe.skipIf(!testDatabaseUrl)("sevDesk: Dateiablage, Kontaktfelder, Zeiten und Textvorlagen (Postgres)", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef";
  let sql: postgres.Sql;
  let sevdesk: typeof import("./sevdesk.ts");
  let legacyExport: typeof import("./export-legacy.ts");
  let feedExport: typeof import("./export-legacy-verlauf.ts");
  let timeExport: typeof import("./export-legacy-zeiten.ts");
  let archiveExport: typeof import("./export.ts");

  /** Inhalt je Datei in sevDesk; contentHash ist wie bei sevDesk der SHA-256 davon */
  const bytesOf = (id: string) => new TextEncoder().encode(`%PDF-1.4 Datei ${id}`);
  const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const withHash = (doc: (typeof ablageFixture.Document.objects)[number]) => (doc.contentHash ? { ...doc, contentHash: sha(bytesOf(doc.id)) } : doc);
  let documents: unknown[] = ablageFixture.Document.objects.map(withHash);
  let times: unknown[] = zeitenFixture.ContactTimeTracking.objects;
  const downloads: string[] = [];
  const failing = new Set<string>();

  beforeAll(async () => {
    sql = await setupTestDb();
    sevdesk = await import("./sevdesk.ts");
    legacyExport = await import("./export-legacy.ts");
    feedExport = await import("./export-legacy-verlauf.ts");
    timeExport = await import("./export-legacy-zeiten.ts");
    archiveExport = await import("./export.ts");
    const importPkg = await import("@haben/import");
    const answers: Record<string, () => unknown[]> = {
      "/Contact": () => kontaktFixture.Contact.objects,
      "/Document": () => documents,
      "/DocumentFolder": () => ablageFixture.DocumentFolder.objects,
      "/ContactTimeTracking": () => times,
      "/TextTemplate": () => zeitenFixture.TextTemplate.objects,
    };
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new importPkg.SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep: async () => {},
          fetch: sevdeskFakeFetch(({ path, method, list }) => {
            expect(method).toBe("GET");
            const download = /^\/Document\/([^/]+)\/download$/.exec(path);
            if (download) {
              downloads.push(download[1]!);
              if (failing.has(download[1]!)) return json({ error: { message: "kaputt" } }, 500);
              const content = Buffer.from(bytesOf(download[1]!)).toString("base64");
              return json({ objects: { base64Encoded: true, content, filename: "<anon>", mimetype: "application/pdf" } });
            }
            const answer = answers[path];
            return answer ? list(answer()) : undefined;
          }),
        }),
    );
    await sevdesk.saveSevdeskKey("test-user", TOKEN);
    // Rechnung 5003 hat Haben schon mit ihrem PDF übernommen, ein Beleg trägt den Inhalt der Datei 3014
    await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{"failed":[],"files":0}', 'sevdesk')`;
    for (const [lexofficeId, number] of [
      ["invoice/5003", "RE-1"],
      ["invoice/5004", "RE-2"],
      ["voucher/9001", "B-1"],
    ])
      await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, raw)
        values (${lexofficeId!}, 'sevdesk', (select id from lexoffice_imports limit 1), 'invoice', 'einnahme', ${number!}, '2026-12-16', 'paid',
          'Kunde', 10000, 1900, 11900, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb)`;
    await sql`insert into lexoffice_voucher_files (voucher_id, role, lexoffice_file_id, filename, mime_type, sha256, size)
      values ((select id from lexoffice_vouchers where lexoffice_id = 'voucher/9001'), 'anhang', '8888', 'beleg.png', 'image/png', ${sha(bytesOf("3014"))}, 10),
        ((select id from lexoffice_vouchers where lexoffice_id = 'invoice/5003'), 'pdf', null, 'RE-1.pdf', 'application/pdf', ${sha(bytesOf("pdf-5003"))}, 10)`;
    // Ein Kontakt mit eigener Leitweg-ID in Haben, die bleibt
    await sql`insert into contacts (name, sevdesk_id, leitweg_id) values ('Nordwerk GmbH', '7101', 'BLEIBT')`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const archived = () =>
    sql<{ filename: string; year: number; note: string; kind: string; document_id: string }[]>`
      select filename, year, note, kind, meta->'sevdeskDocument'->>'id' as document_id from archive_files
      where meta ? 'sevdeskDocument' order by meta->'sevdeskDocument'->>'id'`;
  const latest = async () => (await sevdesk.latestSevdeskImport())!;
  const decode = (content: unknown) => new TextDecoder().decode(content as Uint8Array);

  it("legt die Dateien an Kontakten und ohne Bezug als Sonstiges ab, nicht das PDF einer übernommenen Rechnung oder die Datei eines Belegs", async () => {
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const run = await latest();
    expect(run.status).toBe("fertig");
    expect(run.progress.sevdeskFileStore).toEqual({ imported: 3, known: 0, withVoucher: 2 });
    const rows = await archived();
    expect(rows.map((r) => r.document_id)).toEqual(["3006", "3010", "3013"]);
    expect(rows.every((r) => r.kind === "sonstiges")).toBe(true);
    expect(rows.map((r) => r.year)).toEqual([2026, 2023, 2026]);
    expect(rows[0]!.filename).toBe("<anon>.pdf");
    expect(rows[1]!.note).toBe("sevDesk-Dateiablage, Ordner „<anon> / <anon>“, Kontakt sevDesk 7011");
    expect(rows[2]!.note).toBe("sevDesk-Dateiablage");
    // 3014 trägt den Inhalt einer Belegdatei: Mit contentHash muss Haben sie nicht erst laden
    expect(downloads.sort()).toEqual(["3006", "3010", "3013"]);
  });

  it("lädt beim erneuten Abruf nichts noch einmal", async () => {
    downloads.length = 0;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect((await latest()).progress.sevdeskFileStore).toEqual({ imported: 0, known: 3, withVoucher: 2 });
    expect(downloads).toEqual([]);
    expect(await archived()).toHaveLength(3);
  });

  it("nennt eine Datei, die nicht kommt, legt die übrigen ab und erkennt einen schon archivierten Inhalt unter neuer Kennung", async () => {
    const base = ablageFixture.Document.objects[3]!;
    documents = [
      ...ablageFixture.Document.objects.map(withHash),
      { ...base, id: "3020", contentHash: sha(bytesOf("3020")) },
      { ...base, id: "3021", contentHash: sha(bytesOf("3010")) },
    ];
    failing.add("3020");
    downloads.length = 0;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const run = await latest();
    expect(run.status).toBe("fertig");
    expect(run.progress.failed.filter((f) => f.lexofficeId.startsWith("document/"))).toEqual([
      { lexofficeId: "document/3020", number: "<anon>.pdf", message: expect.stringContaining("Datei der Dateiablage:") },
    ]);
    expect(run.progress.sevdeskFileStore).toEqual({ imported: 0, known: 4, withVoucher: 2 });
    expect(downloads).toEqual(["3020"]);
    failing.clear();
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect((await archived()).map((r) => r.document_id)).toContain("3020");
    documents = ablageFixture.Document.objects.map(withHash);
  });

  it("holt das PDF eines Belegs ohne Datei aus der Ablage; erkennt eine Belegdatei an Kennung und, ohne Prüfsumme, nach dem Laden", async () => {
    const invoicePdf = ablageFixture.Document.objects[0]!;
    const loose = ablageFixture.Document.objects[3]!;
    await sql`insert into lexoffice_voucher_files (voucher_id, role, lexoffice_file_id, filename, mime_type, sha256, size)
      values ((select id from lexoffice_vouchers where lexoffice_id = 'voucher/9001'), 'anhang', '3031', 'b.pdf', 'application/pdf', 'f0', 10),
        ((select id from lexoffice_vouchers where lexoffice_id = 'voucher/9001'), 'anhang', '7777', 'c.pdf', 'application/pdf', ${sha(bytesOf("3032"))}, 10)`;
    documents = [
      ...ablageFixture.Document.objects.map(withHash),
      { ...invoicePdf, id: "3030", baseObject: { id: "5004", objectName: "Invoice" } },
      { ...loose, id: "3031", contentHash: null },
      { ...loose, id: "3032", contentHash: null },
    ];
    downloads.length = 0;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect((await latest()).progress.sevdeskFileStore).toEqual({ imported: 1, known: 3, withVoucher: 4 });
    expect(downloads.sort()).toEqual(["3030", "3032"]);
    expect((await archived()).map((r) => r.document_id)).toContain("3030");
    expect((await archived()).map((r) => r.document_id)).not.toContain("3032");
    documents = ablageFixture.Document.objects.map(withHash);
  });

  it("überspringt die Kopie eines Auftrags, den Haben schon mit Datei hat, und eine Datei mit dem Inhalt einer Auftragsdatei", async () => {
    // Auftrag 4201 mit PDF, Auftrag 4202 ohne Datei: dessen Kopie aus der Ablage kommt ins Archiv
    for (const id of ["4201", "4202"])
      await sql`insert into legacy_order_documents (external_id, source, import_id, kind, number, date, status, contact_name, currency, raw)
        values (${id}, 'sevdesk', (select id from lexoffice_imports limit 1), 'AN', ${`AN-${id}`}, '2026-12-16', '200', 'Kunde', 'EUR', '{}'::jsonb)`;
    await sql`insert into legacy_order_files (order_id, filename, mime_type, sha256, size, origin)
      values ((select id from legacy_order_documents where external_id = '4201'), 'AN-4201.pdf', 'application/pdf', ${sha(bytesOf("order-4201"))}, 10, 'sevdesk')`;
    const copy = ablageFixture.Document.objects[0]!;
    const loose = ablageFixture.Document.objects[3]!;
    documents = [
      ...ablageFixture.Document.objects.map(withHash),
      { ...copy, id: "3041", contentHash: null, baseObject: { id: "4201", objectName: "Order" } },
      { ...copy, id: "3042", contentHash: null, baseObject: { id: "4202", objectName: "Order" } },
      { ...loose, id: "3043", contentHash: sha(bytesOf("order-4201")) },
    ];
    downloads.length = 0;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect(downloads).toEqual(["3042"]);
    const ids = (await archived()).map((r) => r.document_id);
    expect(ids).toContain("3042");
    expect(ids).not.toContain("3041");
    expect(ids).not.toContain("3043");
    documents = ablageFixture.Document.objects.map(withHash);
  });

  it("füllt die Leitweg-ID nur in leere Felder und nennt, was Haben nicht übernimmt", async () => {
    const leitweg = await sql<
      { sevdesk_id: string; leitweg_id: string }[]
    >`select sevdesk_id, leitweg_id from contacts where sevdesk_id like '71%' order by sevdesk_id`;
    expect(leitweg).toEqual([
      { sevdesk_id: "7101", leitweg_id: "BLEIBT" },
      { sevdesk_id: "7102", leitweg_id: "04011000-1234512345-06" },
      { sevdesk_id: "7103", leitweg_id: "" },
      { sevdesk_id: "7104", leitweg_id: "" },
    ]);
    const contactProblems = (await latest()).progress.failed.filter((f) => f.lexofficeId.startsWith("sevdesk/contact/"));
    expect(contactProblems.map((f) => [f.lexofficeId, f.message])).toEqual([
      ["sevdesk/contact/7102", expect.stringContaining("in sevDesk umsatzsteuerbefreit")],
      ["sevdesk/contact/7103", "Kontakt übernommen, ohne: Leitweg-ID: höchstens 46 Zeichen"],
    ]);
  });

  it("nennt „umsatzsteuerbefreit“ nicht mehr, sobald der Kontakt eine Umsatzsteuer-Vorgabe hat", async () => {
    await sql`update contacts set tax_treatment = 'steuerfrei' where sevdesk_id = '7102'`;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect((await latest()).progress.failed.map((f) => f.lexofficeId)).not.toContain("sevdesk/contact/7102");
  });

  describe("im Jahresexport", () => {
    async function files(year: number) {
      const out = new Map<string, string>();
      for await (const f of feedExport.sevdeskHistoryFiles(year)) out.set(f.path, decode(f.content));
      for await (const f of timeExport.sevdeskTimeFiles(year)) out.set(f.path, decode(f.content));
      return out;
    }

    it("legt die Dateien des Jahres unter originale/sonstiges ab", async () => {
      const paths: string[] = [];
      for await (const f of legacyExport.legacyFiles(2023, [])) paths.push(f.path);
      expect(paths.filter((p) => p.startsWith("lexoffice/originale/sonstiges/"))).toEqual([expect.stringMatching(/anon\.pdf$/)]);
    });

    it("nennt die Kontaktfelder ohne Feld in Haben mit dem Kontakt", async () => {
      const csv = (await files(2019)).get("sevdesk/kontaktfelder.csv")!;
      expect(csv).toContain("Nordwerk GmbH;;Zahlungsziel;14 Tage;7101;");
      expect(csv).toContain("Nordwerk GmbH;;IBAN;<anon>;7101;");
      expect(csv).toContain(";Behörde;ja;7102;");
      expect(csv).toContain(";Rabatt;15 €;7103;");
    });

    it("schreibt die Zeiten des Jahres und die Textvorlagen in jedem Jahr", async () => {
      const zeiten2025 = (await files(2025)).get("sevdesk/zeiten.csv")!;
      expect(zeiten2025.trim().split("\r\n")).toHaveLength(3);
      const zeiten2026 = (await files(2026)).get("sevdesk/zeiten.csv")!;
      expect(zeiten2026).toContain("2026-01-05;;;90;ja;2026-01-12;80,00;120,00;142,80;19;<anon>;500;9005;7002;4003");
      const vorlagen = (await files(2019)).get("sevdesk/textvorlagen.csv")!;
      expect(vorlagen).toContain("<anon>;alle;Signatur;E-Mail;ja;<anon>;<anon>;5101");
      expect((await files(2019)).has("sevdesk/zeiten.csv")).toBe(false);
    });

    it("bietet ein Jahr an, aus dem nur Zeiten stammen", async () => {
      times = [{ ...zeitenFixture.ContactTimeTracking.objects[0]!, id: "4999", date: "2018-05-02T10:00:00+02:00" }];
      await sevdesk.startSevdeskImport("test-user", { wait: true });
      expect(await archiveExport.exportYears()).toContain(2018);
      // Zeiten früherer Abrufe bleiben im Export, auch wenn sevDesk sie nicht mehr nennt
      expect((await files(2018)).get("sevdesk/zeiten.csv")).toContain(";4999");
      expect((await files(2026)).get("sevdesk/zeiten.csv")).toContain(";4003");
      times = zeitenFixture.ContactTimeTracking.objects;
    });
  });
});
