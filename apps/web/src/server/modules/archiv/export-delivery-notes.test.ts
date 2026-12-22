import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Jahresarchiv mit einem freien Lieferschein ohne Auftragsbestätigung (#390) */
describe.skipIf(!testDatabaseUrl)("Jahresarchiv, freier Lieferschein (Postgres)", () => {
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    await leeren(
      sql,
    )`truncate delivery_notes, delivery_note_drafts, order_confirmations, contact_versions, contacts, company, order_confirmation_number_counters, delivery_note_number_counters cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("nimmt den freien Lieferschein mit leeren Spalten Auftragsbestätigung und Rechnung auf", async () => {
    const notes = await import("../rechnungen/delivery-notes.ts");
    const { deliveryNoteFiles } = await import("./export-delivery-notes.ts");
    const { id } = await notes.createFreeDeliveryNoteDraft("test-user", "2026-10-05");
    await notes.updateFreeDeliveryNoteDraft("test-user", id, {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-06",
      note: "",
      deliveryAddress: null,
      contactId: null,
      recipient: { name: "Messebau Nord GmbH", strasse: "Halle 4", plz: "30521", ort: "Hannover", land: "DE" },
      lines: [{ description: "Messgerät MX-200", quantity: 1_000, unit: "Stk." }],
    });
    await notes.finalizeDeliveryNote("test-user", id);

    const problems: string[] = [];
    const files: Record<string, Uint8Array | string> = {};
    for await (const file of deliveryNoteFiles(2026, problems)) files[file.path] = file.content as Uint8Array | string;
    expect(problems).toEqual([]);
    expect(Object.keys(files).sort()).toEqual(["lieferscheine/LS-2026-001.pdf", "lieferscheine/lieferscheine.csv"]);
    const csv = files["lieferscheine/lieferscheine.csv"]!;
    const text = typeof csv === "string" ? csv : new TextDecoder().decode(csv);
    expect(text.split(/\r?\n/).find((line) => line.startsWith("LS-2026-001"))).toMatch(
      /^LS-2026-001;2026-10-05;2026-10-06;Messebau Nord GmbH;;;;;[0-9a-f]{64};LS-2026-001\.pdf;/,
    );
  });
});
