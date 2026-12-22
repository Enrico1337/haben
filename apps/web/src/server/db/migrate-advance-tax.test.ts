import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../test-db.ts";
import { siegelFormate } from "./test-siegel-formate.ts";

const MIGRATIONS = fileURLToPath(new URL("../../../drizzle", import.meta.url));

describe.skipIf(!testDatabaseUrl)("Migration der Anzahlungsart: vorhandene Abschläge (Postgres)", () => {
  it("ändert weder Buchungen noch Belegstände, Audit-Kette oder bestehende Siegel", async () => {
    const name = decodeURIComponent(new URL(testDatabaseUrl!).pathname.slice(1));
    const admin = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
    await admin`drop database if exists ${admin(name)} with (force)`;
    await admin`create database ${admin(name)}`;
    await admin.end();
    const previous = mkdtempSync(join(tmpdir(), "haben-migration-advance-tax-"));
    cpSync(MIGRATIONS, previous, { recursive: true });
    const full = JSON.parse(readFileSync(join(MIGRATIONS, "meta/_journal.json"), "utf8"));
    const addition = (full.entries as { idx: number; tag: string }[]).find((e) => e.tag.endsWith("_abschlag_steuerzeitpunkt"));
    if (!addition) throw new Error("Migration der Anzahlungsart fehlt.");
    writeFileSync(
      join(previous, "meta/_journal.json"),
      JSON.stringify({ ...full, entries: full.entries.filter((e: { idx: number }) => e.idx < addition.idx) }),
    );
    const sql = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    try {
      await migrate(drizzle(sql), { migrationsFolder: previous });
      await sql`insert into company(id,name,versteuerung) values(1,'Testfirma','soll')`;
      const [invoice] = await sql`insert into invoices(issue_date,due_date,variant,net,tax,gross,pdf)
        values('2026-12-01','2026-12-15','abschlag',30000,5700,35700,${Buffer.from("%PDF Testbestand")}) returning id`;
      const id = invoice!.id;
      await sql`insert into invoice_lines(invoice_id,position,description,quantity,unit,unit_price,tax_rate,net)
        values(${id},1,'Anforderung',1000,'Psch.',30000,1900,30000)`;
      await sql`insert into invoice_taxes(invoice_id,rate,base,tax) values(${id},1900,30000,5700)`;
      await sql.begin(async (tx) => {
        const [entry] = await tx`insert into journal_entries(date,description,source_type,source_id,kontenrahmen)
          values('2026-12-01','Vorhandener Soll-Abschlag','invoice',${id},'SKR03') returning id`;
        await tx`insert into journal_lines(entry_id,account,debit,credit,tax_code) values
          (${entry!.id},'1400',35700,0,null),(${entry!.id},'8400',0,30000,'USt19'),(${entry!.id},'1776',0,5700,'USt19')`;
        await tx`update journal_entries set locked_at = now() where id = ${entry!.id}`;
      });
      await sql`update invoices set status='final',number='2026-001',locked_at=now() where id=${id}`;
      const oldInvoice = await sql`select to_jsonb(i) as value from invoices i where id=${id}`;
      const oldEntries = await sql`select * from journal_entries order by id`;
      const oldLines = await sql`select to_jsonb(l) as value from journal_lines l order by id`;
      const oldSeals = await sql`select * from seals order by id`;
      const oldAudit = await sql`select * from audit_log order by seq`;
      await migrate(drizzle(sql), { migrationsFolder: MIGRATIONS });
      expect(await sql`select ig_delivery_report_date, ig_advance_on_delivery from invoices where id=${id}`).toEqual([
        { ig_delivery_report_date: null, ig_advance_on_delivery: null },
      ]);
      expect(
        await sql`select to_jsonb(i)-'advance_type'-'property_retention'-'advance_accounting'-'replaces_invoice_id'-'service_date'-'ig_delivery_report_date'-'ig_advance_on_delivery'-'tax_details'-'paid_via'-'paid_on'-'reduction_rule'-'exempt_rule'-'number_contact_id'-'intro_vorlage'-'note_vorlage'-'bankverbindung_id'-'grouped_numbering'-'delivery_address'-'payment_reference'-'attachments_in_einvoice'-'order_confirmation_id'-'default_kost1_id'-'default_kost2_id'-'factoring'
          as value from invoices i where id=${id}`,
      ).toEqual(oldInvoice);
      expect(await sql`select tax_details, factoring from invoices where id=${id}`).toEqual([{ tax_details: null, factoring: null }]);
      expect((await sql`select advance_type from invoices where id=${id}`)[0]!.advance_type).toBeNull();
      expect(await sql`select advance_accounting,replaces_invoice_id from invoices where id=${id}`).toEqual([
        { advance_accounting: null, replaces_invoice_id: null },
      ]);
      expect((await sql`select property_retention from invoices where id=${id}`)[0]!.property_retention).toBe(false);
      expect(await sql`select paid_via, paid_on from invoices where id=${id}`).toEqual([{ paid_via: null, paid_on: null }]);
      expect(await sql`select reduction_rule from invoices where id=${id}`).toEqual([{ reduction_rule: null }]);
      // Altbestand ohne Verwendungszweck (Migration 0434, #2554)
      expect(await sql`select payment_reference from invoices where id=${id}`).toEqual([{ payment_reference: "" }]);
      expect(await sql`select * from journal_entries order by id`).toEqual(oldEntries.map((entry) => ({ ...entry, gbr_partner_number: null })));
      expect(await sql`select to_jsonb(l)-'kost1'-'kost2'-'euer_gruppierung' as value from journal_lines l order by id`).toEqual(oldLines);
      expect(await sql`select distinct kost1, kost2, euer_gruppierung from journal_lines`).toEqual([{ kost1: null, kost2: null, euer_gruppierung: null }]);
      // Die Migration der Siegel (0480) trägt nur das Format 0 nach; Spalten, Hash und Zeitpunkt bleiben
      expect(await sql`select id, table_name, row_id, columns, digest, genesis, created_at from seals order by id`).toEqual(oldSeals);
      expect(await sql`select distinct format from seals`).toEqual([{ format: 0 }]);
      // Bisherige Einträge unverändert; neu sind nur die Zeile der Prüfung beim Update (Migration 0275, #1116) und das
      // Briefkopf-Profil mit dem bisherigen Layout für die eingerichtete Firma (Migration 0312, #113)
      // Dazu der Nachtrag von vat_items_since, das 0138 vor seinem Audit-Trigger anlegt, mit Hinweis (Migration 0339, #861)
      // und der Stichtag der Hashes von PDF und XML (Migration 0356, #2038); dann die Formate der Siegel und der Hinweis
      // auf die Umstellung der vorhandenen Siegel (Migration 0480, #2780)
      const audit = await sql`select * from audit_log order by seq`;
      const { formate, spaeter } = await siegelFormate(sql);
      expect(audit.slice(0, oldAudit.length)).toEqual(oldAudit);
      expect(audit.slice(oldAudit.length).map((a) => [a.table_name, a.action])).toEqual([
        ["journal_umstellung", "INSERT"],
        ["letterhead_profiles", "INSERT"],
        ["vat_items_since", "INSERT"],
        ["audit_chain", "INSERT"],
        ["audit_hash_since", "INSERT"],
        ...Array.from({ length: formate }, () => ["seal_formats", "INSERT"]),
        ["seal_documents", "INSERT"],
        // Spätere Formate und Arten legt je eine eigene Migration an (siegelFormate)
        ...Array.from({ length: spaeter }, () => ["seal_formats", "INSERT"]),
      ]);
      expect(await sql`select * from haben_integrity_problems(100)`).toEqual([]);
    } finally {
      await sql.end();
      rmSync(previous, { recursive: true });
    }
  }, 120_000);
});
