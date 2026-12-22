import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../test-db.ts";

const MIGRATIONS = fileURLToPath(new URL("../../../drizzle", import.meta.url));

/*
 * Migration 0485 (#390): Die Prüfungen am Empfänger der freien Lieferschein-Entwürfe und am Bezug der Lieferscheine heißen
 * englisch wie ihre Nachbarn.
 * Bestehende Entwürfe bleiben, die Prüfungen greifen unter den neuen Namen wie vorher.
 */
describe.skipIf(!testDatabaseUrl)("Migration 0485: Namen der Prüfungen an Empfänger und Bezug (Postgres)", { timeout: 30_000 }, () => {
  let sql: postgres.Sql;
  let migrateAll: () => Promise<void>;
  let previous: string | undefined;

  beforeAll(async () => {
    const name = decodeURIComponent(new URL(testDatabaseUrl!).pathname.slice(1));
    const admin = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
    await admin`drop database if exists ${admin(name)} with (force)`;
    await admin`create database ${admin(name)}`;
    await admin.end();
    // Der Migrator liest nur das Journal und die SQL-Dateien darin; die Snapshots (rund 190 MiB) bleiben, wo sie sind
    previous = mkdtempSync(join(tmpdir(), "haben-migrationen-"));
    const full = JSON.parse(readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8"));
    const idx = full.entries.findIndex((e: { tag: string }) => e.tag === "0485_lieferschein_check_namen");
    const entries: { tag: string }[] = full.entries.slice(0, idx);
    mkdirSync(join(previous, "meta"));
    for (const { tag } of entries) copyFileSync(join(MIGRATIONS, `${tag}.sql`), join(previous, `${tag}.sql`));
    writeFileSync(join(previous, "meta", "_journal.json"), JSON.stringify({ ...full, entries }));
    sql = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    await migrate(drizzle(sql), { migrationsFolder: previous });
    migrateAll = () => migrate(drizzle(sql), { migrationsFolder: MIGRATIONS });
  }, 120_000);

  afterAll(async () => {
    await sql?.end();
    if (previous) rmSync(previous, { recursive: true, force: true });
  });

  it("behält bestehende Entwürfe und prüft unter den neuen Namen wie vorher", async () => {
    const empfaenger = { name: "Messebau Nord", strasse: "Hallenweg 1", plz: "20095", ort: "Hamburg", land: "DE" };
    const { kontakt, ids } = await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'test:vorher', true)`;
      const [c] = await tx`insert into contacts (name) values ('Kontor Süd GmbH') returning id`;
      const [mitKontakt] = await tx`insert into delivery_note_drafts (contact_id, issue_date, delivery_date, lines)
        values (${c!.id}, '2026-12-01', '2026-12-01', '[]') returning id`;
      const [eingetippt] = await tx`insert into delivery_note_drafts (recipient, issue_date, delivery_date, lines)
        values (${JSON.stringify(empfaenger)}::jsonb, '2026-12-01', '2026-12-01', '[]') returning id`;
      return { kontakt: c!.id as string, ids: [mitKontakt!.id, eingetippt!.id].sort() };
    });
    await migrateAll();
    expect((await sql`select id from delivery_note_drafts order by id`).map((r) => r.id)).toEqual(ids);
    const checks = await sql`select conname from pg_constraint where conrelid = 'delivery_note_drafts'::regclass and contype = 'c' order by conname`;
    expect(checks.map((r) => r.conname)).toEqual(expect.arrayContaining(["delivery_note_drafts_free_recipient", "delivery_note_drafts_one_recipient"]));
    expect(checks.map((r) => r.conname)).not.toContain("delivery_note_drafts_recipient_frei");
    const bezug =
      await sql`select conrelid::regclass::text as tabelle, conname from pg_constraint where conname like '%_one_reference' or conname like '%_ein_bezug' order by 1`;
    expect(bezug).toEqual([
      { tabelle: "delivery_note_drafts", conname: "delivery_note_drafts_one_reference" },
      { tabelle: "delivery_notes", conname: "delivery_notes_one_reference" },
    ]);
    await expect(
      sql.begin(async (tx) => {
        await tx`select set_config('haben.actor', 'test:nachher', true)`;
        await tx`insert into delivery_note_drafts (contact_id, recipient, issue_date, delivery_date, lines)
          values (${kontakt}, ${JSON.stringify(empfaenger)}::jsonb, '2026-12-01', '2026-12-01', '[]')`;
      }),
    ).rejects.toThrow(/delivery_note_drafts_one_recipient/);
    expect(await sql`select * from haben_integrity_problems(100)`).toEqual([]);
  });
});
