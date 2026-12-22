import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../test-db.ts";

const MIGRATIONS = fileURLToPath(new URL("../../../drizzle", import.meta.url));
const sha256 = (inhalt: Buffer) => createHash("sha256").update(inhalt).digest("hex");

/*
 * Migration `erzeugte_dokumente_im_speicher` (#2835): Erzeugte Dokumente liegen im Dokumentenspeicher, `pdf` wird
 * bei Mahnung, Auftragsbestätigung und Lieferschein nullable, die beiden letzten bekommen `pdf_sha256`. Der Test sucht
 * die Migration am Namen, weil sich ihre Nummer bis zum Merge ändert. Der Bestand hier entsteht vor der Migration, mit
 * dem PDF in der Spalte, versiegelt und im Audit-Log; danach müssen Siegel, Hash-Kette und der Abgleich der nur
 * anhängbaren Tabellen (0339, 0358) dasselbe ergeben, und neue Zeilen ohne `pdf` dürfen keinen Befund auslösen.
 */
describe.skipIf(!testDatabaseUrl)("Migration: erzeugte Dokumente im Dokumentenspeicher (Postgres)", () => {
  let sql: postgres.Sql;
  let vorher: { siegel: { row_id: string; digest: string }[]; kette: { seq: number; row_hash: string }[] };
  const pdf = Buffer.from("%PDF-1.7 Bestand");
  const ID = {
    rechnung: "00000000-0000-4000-8000-0000000000a1",
    angebot: "00000000-0000-4000-8000-0000000000a2",
    mahnung: "00000000-0000-4000-8000-0000000000a3",
    bestaetigung: "00000000-0000-4000-8000-0000000000a4",
    lieferschein: "00000000-0000-4000-8000-0000000000a5",
  };
  const befunde = () => sql`select art, tabelle, zeile, befund from haben_integrity_problems()`;

  beforeAll(async () => {
    const name = decodeURIComponent(new URL(testDatabaseUrl!).pathname.slice(1));
    const admin = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
    await admin`drop database if exists ${admin(name)} with (force)`;
    await admin`create database ${admin(name)}`;
    await admin.end();
    const vorherFolder = mkdtempSync(join(tmpdir(), "haben-migrationen-"));
    cpSync(MIGRATIONS, vorherFolder, { recursive: true });
    const full = JSON.parse(readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8"));
    const idx = full.entries.findIndex((e: { tag: string }) => e.tag.endsWith("_erzeugte_dokumente_im_speicher"));
    if (idx < 0) throw new Error("Migration erzeugte_dokumente_im_speicher fehlt im Journal.");
    writeFileSync(join(vorherFolder, "meta", "_journal.json"), JSON.stringify({ ...full, entries: full.entries.slice(0, idx) }));
    sql = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    await migrate(drizzle(sql), { migrationsFolder: vorherFolder });
    await bestand();
    vorher = {
      siegel: [...(await sql<{ row_id: string; digest: string }[]>`select row_id, digest from seals order by row_id`)],
      kette: [...(await sql<{ seq: number; row_hash: string }[]>`select seq, row_hash from audit_log order by seq`)],
    };
    expect(await befunde()).toEqual([]);
    await migrate(drizzle(sql), { migrationsFolder: MIGRATIONS });
  }, 180_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Je Dokumentart eine Zeile, wie sie vor #2835 entstand: das PDF in der Spalte */
  async function bestand() {
    await sql`insert into company (id, name, versteuerung) values (1, 'Testfirma', 'ist')`;
    await sql`insert into invoices (id, issue_date, due_date, net, tax, gross) values (${ID.rechnung}, '2025-03-01', '2025-03-15', 10000, 1900, 11900)`;
    await sql`insert into invoice_lines (invoice_id, position, description, quantity, unit, unit_price, tax_rate, net)
      values (${ID.rechnung}, 1, 'Beratung', 1000, 'C62', 10000, 1900, 10000)`;
    await sql`insert into invoice_taxes (invoice_id, rate, base, tax) values (${ID.rechnung}, 1900, 10000, 1900)`;
    await sql`update invoices set status = 'final', number = 'RE-2025-0001', number_year = 2025, number_counter = 1, pdf = ${pdf},
      pdf_sha256 = ${sha256(pdf)}, locked_at = now() where id = ${ID.rechnung}`;
    await sql`insert into quotes (id, issue_date, valid_until, net, tax, gross) values (${ID.angebot}, '2025-02-01', '2025-03-01', 10000, 1900, 11900)`;
    await sql`insert into quote_lines (quote_id, position, description, quantity, unit, unit_price, tax_rate, net)
      values (${ID.angebot}, 1, 'Beratung', 1000, 'C62', 10000, 1900, 10000)`;
    await sql`update quotes set status = 'final', number = 'AN-2025-0001', pdf = ${pdf}, pdf_sha256 = ${sha256(pdf)}, locked_at = now()
      where id = ${ID.angebot}`;
    await sql`insert into dunnings (id, invoice_id, level, date, due_date, open, total, intro, closing, pdf, pdf_sha256)
      values (${ID.mahnung}, ${ID.rechnung}, 1, '2025-04-01', '2025-04-15', 11900, 11900, 'Guten Tag', 'Grüße', ${pdf}, ${sha256(pdf)})`;
    await sql`insert into order_confirmations (id, number, number_year, number_counter, issue_date, document, pdf)
      values (${ID.bestaetigung}, 'AB-2025-001', 2025, 1, '2025-02-10', '{}', ${pdf})`;
    await sql`insert into delivery_notes (id, number, number_year, number_counter, issue_date, order_confirmation_id, document, pdf)
      values (${ID.lieferschein}, 'LS-2025-001', 2025, 1, '2025-02-12', ${ID.bestaetigung}, '{}', ${pdf})`;
  }

  it("lässt Siegel und Hash-Kette unverändert, und „Kette prüfen“ meldet am Bestand nichts Neues", async () => {
    expect(vorher.siegel.length).toBeGreaterThan(0);
    expect(await sql`select row_id, digest from seals order by row_id`).toEqual(vorher.siegel);
    const letzter = vorher.kette.at(-1)!.seq;
    expect(await sql`select seq, row_hash from audit_log where seq <= ${letzter} order by seq`).toEqual(vorher.kette);
    // Danach nur, was spätere Migrationen anhängen: Formate der Siegel und Hinweis auf ihre Umstellung (0480, #2780) und
    // die Zähler der Auftragsbestätigungen und Lieferscheine hinter ihrer höchsten Nummer (0549, #3610)
    expect(
      await sql`select table_name, actor from audit_log where seq > ${letzter}
        and not (table_name in ('seal_formats', 'seal_documents', 'order_confirmation_number_counters', 'delivery_note_number_counters')
          and actor = 'system:migration')`,
    ).toEqual([]);
    expect(await sql`select year, last from order_confirmation_number_counters`).toEqual([{ year: 2025, last: 1 }]);
    expect(await sql`select year, last from delivery_note_number_counters`).toEqual([{ year: 2025, last: 1 }]);
    expect(await befunde()).toEqual([]);
  });

  it("ändert den Sollbestand der Trigger, Funktionen und Standardwerte nicht", async () => {
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { checkTriggerIntegrity } = await import("./trigger-inventory.ts");
    expect(await checkTriggerIntegrity(drizzle(sql))).toEqual({ problems: [], hints: [] });
  });

  it("behält das PDF des Bestands in der Spalte", async () => {
    for (const tabelle of ["invoices", "quotes", "dunnings", "order_confirmations", "delivery_notes"]) {
      const [row] = await sql<{ pdf: Buffer }[]>`select pdf from ${sql(tabelle)} limit 1`;
      expect(Buffer.from(row!.pdf), tabelle).toEqual(pdf);
    }
    expect(await sql`select pdf_sha256 from order_confirmations union all select pdf_sha256 from delivery_notes`).toEqual([
      { pdf_sha256: null },
      { pdf_sha256: null },
    ]);
  });

  it("nimmt neue Zeilen nur mit dem SHA-256 an und meldet sie nicht; ohne PDF und ohne SHA-256 lehnt die Datenbank ab", async () => {
    const hash = sha256(Buffer.from("%PDF-1.7 neu"));
    await sql`insert into dunnings (invoice_id, level, date, due_date, open, total, intro, closing, pdf_sha256)
      values (${ID.rechnung}, 2, '2025-05-01', '2025-05-15', 11900, 11900, 'Guten Tag', 'Grüße', ${hash})`;
    const [ab] = await sql<{ id: string }[]>`insert into order_confirmations (number, number_year, number_counter, issue_date, document, pdf_sha256)
      values ('AB-2025-002', 2025, 2, '2025-02-11', '{}', ${hash}) returning id`;
    await sql`insert into delivery_notes (number, number_year, number_counter, issue_date, order_confirmation_id, document, pdf_sha256)
      values ('LS-2025-002', 2025, 2, '2025-02-13', ${ab!.id}, '{}', ${hash})`;
    expect(await befunde()).toEqual([]);

    await expect(
      sql`insert into order_confirmations (number, number_year, number_counter, issue_date, document) values ('AB-2025-003', 2025, 3, '2025-02-11', '{}')`,
    ).rejects.toThrow(/order_confirmations_has_pdf/);
    await expect(
      sql`insert into delivery_notes (number, number_year, number_counter, issue_date, order_confirmation_id, document)
        values ('LS-2025-003', 2025, 3, '2025-02-13', ${ab!.id}, '{}')`,
    ).rejects.toThrow(/delivery_notes_has_pdf/);
  });
});
