import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import customFieldFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/contact-custom-field.json" with { type: "json" };
import feedFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/feed.json" with { type: "json" };
import tagRelationFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/tag-relation.json" with { type: "json" };
import tagFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/tag.json" with { type: "json" };
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

// #2377, #2378: Tags, eigene Kontaktfelder und Verlauf aus sevDesk unverändert ins Archiv, sichtbar im Jahresexport
describe.skipIf(!testDatabaseUrl)("sevDesk: Tags, Kontaktfelder und Verlauf (Postgres)", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef";
  let sql: postgres.Sql;
  let sevdesk: typeof import("./sevdesk.ts");
  let feedExport: typeof import("./export-legacy-verlauf.ts");
  let legacyExport: typeof import("./export-legacy.ts");
  let archiveExport: typeof import("./export.ts");
  let belege: typeof import("./umzug-belege.ts");
  /** Antwortstatus je Endpunkt; 200 liefert die Fixture */
  const status: Record<string, number> = {};
  let feed: unknown[] = feedFixture.objects;
  const tags = tagFixture.objects.map((t, i) => ({ ...t, name: ["Messe", "Fahrzeug", "Ohne", "Kunde A"][i] }));

  beforeAll(async () => {
    sql = await setupTestDb();
    sevdesk = await import("./sevdesk.ts");
    feedExport = await import("./export-legacy-verlauf.ts");
    legacyExport = await import("./export-legacy.ts");
    archiveExport = await import("./export.ts");
    belege = await import("./umzug-belege.ts");
    const importPkg = await import("@haben/import");
    const answers: Record<string, () => unknown[]> = {
      "/Tag": () => tags,
      "/TagRelation": () => tagRelationFixture.objects,
      "/ContactCustomField": () => customFieldFixture.ContactCustomField.objects,
      "/ContactCustomFieldSetting": () => customFieldFixture.ContactCustomFieldSetting.objects,
      "/Feed": () => feed,
      "/DocumentFolder": () => [],
      "/ContactTimeTracking": () => [],
      "/TextTemplate": () => [],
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
            const answer = answers[path];
            if (!answer) return undefined;
            const code = status[path] ?? 200;
            return code === 200 ? list(answer()) : json({ error: { message: "kaputt" } }, code);
          }),
        }),
    );
    await sevdesk.saveSevdeskKey("test-user", TOKEN);
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const feedRows = () => sql<{ external_id: string; type_id: string; object_name: string; date: string | null; text: string | null; source_updated: string }[]>`
    select external_id, type_id, object_name, date::text, text, source_updated from legacy_feed_entries order by external_id, source_updated`;
  const decode = (content: unknown) => new TextDecoder().decode(content as Uint8Array);

  it("endet still, wenn sevDesk die Endpunkte nicht kennt (404)", async () => {
    // /Contact braucht schon der erste Schritt; sein Stand kommt leer ins Archiv
    for (const path of [
      "/Tag",
      "/TagRelation",
      "/ContactCustomField",
      "/ContactCustomFieldSetting",
      "/DocumentFolder",
      "/ContactTimeTracking",
      "/TextTemplate",
      "/Feed",
    ])
      status[path] = 404;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const latest = (await sevdesk.latestSevdeskImport())!;
    expect(latest.status).toBe("fertig");
    expect(latest.progress.failed).toEqual([]);
    expect(await sql`select 1 from sevdesk_list_snapshots where endpoint <> 'Contact'`).toHaveLength(0);
    expect(await feedRows()).toEqual([]);
    for (const path of Object.keys(status)) delete status[path];
  });

  it("meldet einen fehlgeschlagenen Verlauf und archiviert die Listen trotzdem", async () => {
    status["/Feed"] = 500;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const latest = (await sevdesk.latestSevdeskImport())!;
    expect(latest.status).toBe("fertig");
    expect(latest.progress.failed.map((f) => f.number)).toEqual(["Verlauf"]);
    expect(latest.progress.sevdeskLists).toEqual({
      Tag: 4,
      TagRelation: 5,
      ContactCustomField: 3,
      ContactCustomFieldSetting: 2,
      Contact: 0,
      DocumentFolder: 0,
      ContactTimeTracking: 0,
      TextTemplate: 0,
    });
    expect(await feedRows()).toEqual([]);
    delete status["/Feed"];
  });

  it("archiviert Listen und Verlauf unverändert, Notiz mit Text, angelegter Kontakt ohne", async () => {
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const latest = (await sevdesk.latestSevdeskImport())!;
    const [snapshot] = await sql<{ raw: unknown }[]>`select raw from sevdesk_list_snapshots where endpoint = 'TagRelation' order by created_at desc limit 1`;
    expect(snapshot!.raw).toEqual(tagRelationFixture.objects);
    const rows = await feedRows();
    expect(rows).toHaveLength(feedFixture.objects.length);
    expect(rows.find((r) => r.external_id === "301")).toMatchObject({ type_id: "1", object_name: "Contact", date: "2026-12-01", text: "<anon>" });
    expect(rows.find((r) => r.external_id === "302")).toMatchObject({ type_id: "2", text: null, date: "2023-07-05" });
    const [raw] = await sql<{ raw: unknown }[]>`select raw from legacy_feed_entries where external_id = '306'`;
    expect(raw!.raw).toEqual(feedFixture.objects[5]);
    expect(latest.progress.sevdeskFeed).toEqual({ imported: 7, known: 0, notes: 1 });
  });

  it("speichert unveränderte Listen nicht noch einmal", async () => {
    const before = await sql`select 1 from sevdesk_list_snapshots`;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect(await sql`select 1 from sevdesk_list_snapshots`).toHaveLength(before.length);
  });

  it("legt beim zweiten Abruf nichts doppelt an; eine bearbeitete Notiz kommt als weitere Fassung, die alte bleibt", async () => {
    feed = feedFixture.objects.map((f) => (f.id === "301" ? { ...f, text: "<anon> neu", update: "2026-12-02T08:00:00+01:00" } : f));
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const versions = (await feedRows()).filter((r) => r.external_id === "301");
    expect(versions.map((v) => v.text)).toEqual(["<anon>", "<anon> neu"]);
    expect((await sevdesk.latestSevdeskImport())!.progress.sevdeskFeed).toEqual({ imported: 1, known: 6, notes: 1 });
    feed = feedFixture.objects;
  });

  it("meldet einen Verlauf, den Postgres nicht speichern kann, und bricht den Umzug nicht ab", async () => {
    feed = [{ ...feedFixture.objects[0]!, id: "399", text: "a\u0000b" }];
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const latest = (await sevdesk.latestSevdeskImport())!;
    expect(latest.status).toBe("fertig");
    expect(latest.progress.failed.map((f) => f.number)).toEqual(["Verlauf"]);
    feed = feedFixture.objects;
  });

  it("sperrt Ändern, Löschen und Leeren", async () => {
    await expect(sql`update legacy_feed_entries set text = 'x'`).rejects.toThrow();
    await expect(sql`delete from legacy_feed_entries`).rejects.toThrow();
    await expect(sql`truncate legacy_feed_entries`).rejects.toThrow();
    await expect(sql`update sevdesk_list_snapshots set raw = '[]'`).rejects.toThrow();
    await expect(sql`truncate sevdesk_list_snapshots`).rejects.toThrow();
  });

  describe("im Jahresexport und in der Belegansicht", () => {
    let voucherId: string;

    beforeAll(async () => {
      await sql`insert into contacts (name, sevdesk_id, kundennummer) values ('Nordwerk GmbH', '8001', '1001')`;
      const [row] = await sql<{ id: string }[]>`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, status,
          contact_name, net, tax, gross, taxes, categories, raw)
        values ('voucher/9111', 'sevdesk', (select id from lexoffice_imports limit 1), 'purchaseinvoice', 'ausgabe', 'B-1', '2025-03-14', 'paid',
          'Lieferant', 10000, 1900, 11900, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb)
        returning id`;
      voucherId = row!.id;
    });

    async function files(year: number) {
      const out = new Map<string, string>();
      for await (const f of feedExport.sevdeskHistoryFiles(year)) out.set(f.path, decode(f.content));
      return out;
    }

    it("nennt den Verlauf des Jahres mit Art, Objekt und Bezug, jede Fassung einer Notiz", async () => {
      const csv2025 = (await files(2025)).get("sevdesk/verlauf.csv")!;
      expect(csv2025).toContain("2025-03-14;2025-03-14T08:12:01.000Z;2025-03-14T08:12:01.000Z;Systemeintrag;21;Beleg;9111;B-1;<anon>;303");
      expect(csv2025).not.toContain("Notiz");
      const csv2026 = (await files(2026)).get("sevdesk/verlauf.csv")!;
      expect(csv2026.match(/;Notiz;1;Kontakt;8001;Nordwerk GmbH;/g)).toHaveLength(2);
    });

    it("schreibt die Notizen je Kontakt als Text, von einer bearbeiteten die jüngste Fassung", async () => {
      const text = (await files(2026)).get("sevdesk/kontaktnotizen.txt")!;
      expect(text).toContain("Nordwerk GmbH (sevDesk-Kontakt 8001)");
      expect(text).toContain("2026-12-01T22:19:30+01:00, geändert 2026-12-02T08:00:00+01:00\n<anon> neu");
      expect(text).not.toContain("<anon>\n");
      expect((await files(2025)).has("sevdesk/kontaktnotizen.txt")).toBe(false);
    });

    it("nennt die eigenen Kontaktfelder in jedem Jahr, mit dem Kontakt in Haben", async () => {
      const csv = (await files(2019)).get("sevdesk/kontaktfelder.csv")!;
      expect(csv).toContain("Nordwerk GmbH;1001;<anon>;<anon>;8001;");
      expect(csv).toContain(";;Feld 459;<anon>;8002;");
    });

    it("schreibt die Tags in die Belegliste und zeigt sie am archivierten Beleg", async () => {
      const problems: string[] = [];
      let belegeCsv = "";
      for await (const f of legacyExport.legacyFiles(2025, problems)) if (f.path === "lexoffice/belege.csv") belegeCsv = decode(f.content);
      const [header, line] = belegeCsv.replace(/^﻿/, "").split("\r\n");
      expect(header!.endsWith(";Tags")).toBe(true);
      expect(line!.endsWith(";Fahrzeug")).toBe(true);
      expect((await belege.legacyVoucherDetail(voucherId))!.voucher.tags).toEqual(["Fahrzeug"]);
    });

    it("behält die Tags des letzten vollständigen Abrufs, wenn danach nur /Tag scheitert", async () => {
      status["/Tag"] = 500;
      await sevdesk.startSevdeskImport("test-user", { wait: true });
      delete status["/Tag"];
      expect((await belege.legacyVoucherDetail(voucherId))!.voucher.tags).toEqual(["Fahrzeug"]);
    });

    it("schreibt die Kontaktfelder auch bei sehr vielen Werten, ohne die Parametergrenze von Postgres zu reißen", async () => {
      const [last] = await sql<{ id: string }[]>`select id from lexoffice_imports order by started_at desc limit 1`;
      const many = Array.from({ length: 70_000 }, (_, i) => ({
        id: String(i),
        objectName: "ContactCustomField",
        contact: { id: String(100_000 + i), objectName: "Contact" },
        contactCustomFieldSetting: { id: "451", objectName: "ContactCustomFieldSetting" },
        value: "x",
      }));
      await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{"failed":[],"files":0}', 'sevdesk')`;
      const [run] = await sql<{ id: string }[]>`select id from lexoffice_imports where id <> ${last!.id} order by started_at desc limit 1`;
      await sql`insert into sevdesk_list_snapshots (import_id, endpoint, raw) values (${run!.id}, 'ContactCustomField', ${JSON.stringify(many)}::jsonb)`;
      const csv = (await files(2025)).get("sevdesk/kontaktfelder.csv")!;
      expect(csv.split("\r\n").length).toBeGreaterThan(70_000);
    }, 120_000);

    it("bietet ein Jahr an, aus dem nur Verlauf stammt", async () => {
      expect(await archiveExport.exportYears()).toContain(2023);
    });
  });
});
