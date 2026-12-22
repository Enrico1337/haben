import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import * as schema from "../../db/schema.ts";

const migrationsFolder = fileURLToPath(new URL("../../../../drizzle", import.meta.url));

// Jeder Test spielt die Migrationen ab 0498 ein und prüft die ganze Kette; das braucht in der CI mehr als die 5 s Vorgabe.
describe.skipIf(!testDatabaseUrl)("Regelbesteuerung ab aus dem bisherigen Protokoll (Postgres, #2843)", { timeout: 120_000 }, () => {
  let sql: postgres.Sql;
  let previous: string;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  const year = Number(today.slice(0, 4));
  const vj = year - 1;
  const januar = `${year}-01-01`;

  beforeAll(async () => {
    const initial = await setupTestDb();
    await initial.end();
    previous = mkdtempSync(join(tmpdir(), "haben-kleinunternehmer-"));
    cpSync(migrationsFolder, previous, { recursive: true });
    const journal = join(previous, "meta", "_journal.json");
    const full = JSON.parse(readFileSync(journal, "utf8"));
    const idx = full.entries.findIndex((e: { tag: string }) => e.tag.endsWith("_kleinunternehmer_changes"));
    expect(idx).toBeGreaterThan(0);
    writeFileSync(journal, JSON.stringify({ ...full, entries: full.entries.slice(0, idx) }));
  }, 30_000);
  beforeEach(async () => {
    const name = decodeURIComponent(new URL(testDatabaseUrl!).pathname.slice(1));
    const admin = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
    try {
      await admin`drop database if exists ${admin(name)} with (force)`;
      await admin`create database ${admin(name)}`;
    } finally {
      await admin.end();
    }
    sql = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(sql), { migrationsFolder: previous });
  }, 90_000);
  afterEach(async () => {
    await sql?.end();
  });

  async function update() {
    const db = drizzle(sql, { schema });
    const vorher = await sql`select seq, row_hash from audit_log order by seq`;
    await migrate(db, { migrationsFolder });
    await migrate(db, { migrationsFolder });
    expect(await sql`select seq, row_hash from audit_log where seq <= ${vorher.at(-1)!.seq} order by seq`).toEqual(vorher);
    expect(await sql`select * from haben_integrity_problems()`).toEqual([]);
    return db;
  }

  it("übernimmt Wechsel und berichtigte Tage einmalig in der Kettenfolge", async () => {
    await sql`insert into company (id) values (1)`;
    await sql`update company set name = 'Test'`;
    await sql`update company set kleinunternehmer = true`;
    await sql`update company set kleinunternehmer = false, regelbesteuerung_ab = '2024-06-01'`;
    await sql`update company set regelbesteuerung_ab = '2024-01-01'`;
    const db = await update();
    const { kleinunternehmerStand } = await import("../stammdaten/kleinunternehmer-verlauf.ts");
    expect((await kleinunternehmerStand(db)).aenderungen).toEqual([
      { date: today, value: true },
      { date: "2024-06-01", value: false, ab: true },
      { date: "2024-01-01", value: false, ab: true },
    ]);
  });

  it("übernimmt eine vor der Einrichtung benutzte Vorgabe", async () => {
    await sql`insert into company (id) values (1)`;
    await sql`insert into vat_returns (year, month, status) values (${vj}, 6, 'sent')`;
    await sql`update company set kleinunternehmer = true`;
    const db = await update();
    const { kleinunternehmerForMonth } = await import("../stammdaten/kleinunternehmer-verlauf.ts");
    expect(await kleinunternehmerForMonth(vj, 6, db)).toBe(false);
    expect(await kleinunternehmerForMonth(year, 12, db)).toBe(true);
  });

  const ohneApp = (set: string) => sql.unsafe(`update company set ${set} where id = 1`);

  /** Ein Eintrag wie vor firmendaten_gespeichert_at (Migration 0115 ff.), angehängt an die Kette */
  async function alterEintrag(akteur: string, aktion: string, alt: object | null, neu: object) {
    await sql`insert into audit_log (actor, table_name, row_id, action, old_value, new_value)
      values (${akteur}, 'company', '1', ${aktion}, ${alt === null ? null : JSON.stringify(alt)}::jsonb, ${JSON.stringify(neu)}::jsonb)`;
  }

  /** Ein Eintrag mit festem Zeitpunkt, an haben_audit_chain vorbei, Hash und Kopf wie die Kette */
  async function eintragAm(at: string, aktion: string, neu: object | null, alt: object | null = null, tabelle = "company") {
    const json = (v: object | null) => (v === null ? null : JSON.stringify(v));
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      const [eintrag] = await tx<{ seq: string }[]>`
        insert into audit_log (at, actor, table_name, row_id, action, old_value, new_value, seq, prev_hash, row_hash)
        select ${at}::timestamptz, 'test', ${tabelle}, '1', ${aktion}, ${json(alt)}::jsonb, ${json(neu)}::jsonb, coalesce(max(seq), 0) + 1,
          coalesce((select row_hash from audit_log order by seq desc limit 1), haben_audit_genesis()), ''::bytea
        from audit_log returning seq`;
      if (!eintrag) throw new Error("Der Protokolleintrag fehlt.");
      await tx`update audit_log a set row_hash = haben_audit_hash(a.prev_hash, a) where seq = ${eintrag.seq}`;
      await tx`update audit_chain set (seq, hash) = (select seq, row_hash from audit_log order by seq desc limit 1) where id = 1`;
    });
  }

  it("behält eine Bestätigung, die in der Kette nach dem Wechsel steht, aber vom Vortag datiert", async () => {
    // now() ist der Beginn der Transaktion (0347): Speichert sie über Mitternacht erst nach einem Wechsel, steht
    // ihr früherer Tag später in der Kette. Der bisherige Verlauf zog den Wechsel damit auf diesen Tag vor.
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`insert into company (id, name, kleinunternehmer) values (1, 'Test', false)`;
    });
    const firma = { id: 1, name: "Test" };
    const januar24 = { ...firma, kleinunternehmer: true, firmendaten_gespeichert_at: "2024-01-10T12:00:00+01:00" };
    const april = { ...firma, kleinunternehmer: false, firmendaten_gespeichert_at: "2024-04-01T00:00:05+02:00" };
    await eintragAm("2024-01-10T12:00:00+01:00", "INSERT", januar24);
    await eintragAm("2024-04-01T00:00:05+02:00", "UPDATE", april, januar24);
    // Sie hat den Wechsel schon gesehen: nur die Speicherung ist neu, der Stand derselbe.
    await eintragAm("2024-03-31T23:59:58+02:00", "UPDATE", { ...april, firmendaten_gespeichert_at: "2024-03-31T23:59:58+02:00" }, april);
    const db = await update();
    const { kleinunternehmerForMonth, kleinunternehmerStand } = await import("../stammdaten/kleinunternehmer-verlauf.ts");
    expect((await kleinunternehmerStand(db)).aenderungen).toEqual([
      { date: "2024-01-10", value: true },
      { date: "2024-04-01", value: false },
      { date: "2024-03-31", value: false },
    ]);
    expect(await kleinunternehmerForMonth(2024, 3, db)).toBe(false);
  });

  it("behält eine benutzte Vorgabe, die nach dem Wechsel neu angelegt wurde, aber vom Vortag datiert", async () => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`insert into company (id, name, kleinunternehmer) values (1, '', false)`;
    });
    const vorgabe = { id: 1, name: "", kleinunternehmer: false, firmendaten_gespeichert_at: null };
    const klein = { ...vorgabe, name: "Test", kleinunternehmer: true, firmendaten_gespeichert_at: "2024-01-10T12:00:00+01:00" };
    const regel = { ...klein, kleinunternehmer: false, firmendaten_gespeichert_at: "2024-04-01T00:00:05+02:00" };
    await eintragAm("2024-01-05T12:00:00+01:00", "INSERT", vorgabe);
    await eintragAm("2024-01-08T12:00:00+01:00", "INSERT", { id: 1, year: 2023, month: 12, status: "sent" }, null, "vat_returns");
    await eintragAm("2024-01-10T12:00:00+01:00", "UPDATE", klein, vorgabe);
    await eintragAm("2024-04-01T00:00:05+02:00", "UPDATE", regel, klein);
    // Löschen und technisch neu anlegen in einer Transaktion vom Vortag, in der Kette nach dem Wechsel
    await eintragAm("2024-03-31T23:59:58+02:00", "DELETE", null, regel);
    await eintragAm("2024-03-31T23:59:58+02:00", "INSERT", vorgabe);
    const db = await update();
    const { kleinunternehmerForMonth, kleinunternehmerStand } = await import("../stammdaten/kleinunternehmer-verlauf.ts");
    expect((await kleinunternehmerStand(db)).aenderungen).toEqual([
      { date: "2024-01-05", value: false },
      { date: "2024-01-10", value: true },
      { date: "2024-04-01", value: false },
      { date: "2024-03-31", value: false },
    ]);
    expect(await kleinunternehmerForMonth(2024, 3, db)).toBe(false);
  });

  it.skipIf(today === januar)("alte unbestätigte Erstanlage ohne firmendaten_gespeichert_at zählt nicht (Gegenprobe system:setup)", async () => {
    await alterEintrag("system:setup", "INSERT", null, { id: 1, name: "", kleinunternehmer: false });
    const db = await update();
    const company = await import("../stammdaten/company.ts");
    const verlauf = await import("../stammdaten/kleinunternehmer-verlauf.ts");
    await company.loadCompany(db);
    await ohneApp("name = 'Musterbetrieb Test'");
    await ohneApp("kleinunternehmer = true");
    expect(await verlauf.kleinunternehmerForMonth(vj, 12, db)).toBe(true);
    await ohneApp(`kleinunternehmer = false, regelbesteuerung_ab = '${januar}'`);
    expect(await verlauf.kleinunternehmerForMonth(year, 1, db)).toBe(false);
  });

  it.skipIf(today === januar)("alte bestätigte Regelbesteuerung ohne firmendaten_gespeichert_at zählt (Gegenprobe NOT neu ? …)", async () => {
    await alterEintrag("system:setup", "INSERT", null, { id: 1, name: "", kleinunternehmer: false });
    await alterEintrag("altbestand:inhaber", "UPDATE", { id: 1, name: "", kleinunternehmer: false }, { id: 1, name: "Altbetrieb", kleinunternehmer: false });
    const db = await update();
    const company = await import("../stammdaten/company.ts");
    const verlauf = await import("../stammdaten/kleinunternehmer-verlauf.ts");
    await company.loadCompany(db);
    await ohneApp("name = 'Musterbetrieb Test'");
    await ohneApp("kleinunternehmer = true");
    expect(await verlauf.kleinunternehmerForMonth(vj, 12, db)).toBe(false);
    await expect(ohneApp(`kleinunternehmer = false, regelbesteuerung_ab = '${januar}'`)).rejects.toThrow("nach dem letzten Wechsel zum Kleinunternehmer");
  });
});
