import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Vorschau des Lieferschein-Entwurfs (#3119): setzt den ungespeicherten Stand mit derselben Vorlage wie das PDF */
describe.skipIf(!testDatabaseUrl)("Vorschau des Lieferscheins (Postgres)", () => {
  let notes: typeof import("./delivery-notes.ts");
  let preview: typeof import("./delivery-note-preview.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const messe = { name: "Messebau Nord GmbH", strasse: "Halle 4", plz: "30521", ort: "Hannover", land: "DE" };
  const text = (parts: { lines: string[] }[]) => parts.flatMap((part) => part.lines).join("\n");

  beforeAll(async () => {
    sql = await setupTestDb();
    notes = await import("./delivery-notes.ts");
    preview = await import("./delivery-note-preview.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate delivery_notes, delivery_note_drafts, order_confirmations, contact_versions, contacts, company, order_confirmation_number_counters, delivery_note_number_counters cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
  });

  it("setzt Empfänger, Lieferdatum und Positionen des Formulars, ohne zu speichern", async () => {
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    const draft = {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-07",
      note: "Bitte nach dem Test zurücksenden.",
      deliveryAddress: null,
      contactId: null,
      recipient: messe,
      lines: [{ description: "Messgerät MX-200", itemNumber: "MX-200", quantity: 2_500, unit: "Stk." }],
    };
    const result = await preview.deliveryNotePreview({ id, draft });
    expect(result.svg.startsWith("<svg")).toBe(true);
    const gesetzt = text(result.text);
    expect(gesetzt).toContain("Messebau Nord GmbH");
    expect(gesetzt).toContain("Messgerät MX-200");
    expect(gesetzt).toContain("07.10.2026");
    expect(gesetzt).toContain("Bitte nach dem Test zurücksenden.");
    // Nichts gespeichert: Der Entwurf hat weiter keinen Empfänger und keine Positionen
    const [row] = await sql<{ recipient: unknown; lines: unknown[] }[]>`select recipient, lines from delivery_note_drafts where id = ${id}`;
    expect(row).toMatchObject({ recipient: null, lines: [] });
  });

  it("meldet einen fehlenden Empfänger statt eines leeren Blatts", async () => {
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    const draft = { issueDate: "2026-10-05", deliveryDate: "2026-10-05", note: "", deliveryAddress: null, contactId: null, recipient: null, lines: [] };
    await expect(preview.deliveryNotePreview({ id, draft })).rejects.toThrow("Wähle einen Kontakt oder trage den Empfänger ein.");
  });
});
