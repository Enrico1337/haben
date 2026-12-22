import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Gegenprobe Review #3189: Vorschau des Entwurfs zur Auftragsbestätigung setzt die Mengen und den Hinweis des Formulars */
describe.skipIf(!testDatabaseUrl)("Vorschau des Lieferscheins zur Bestätigung (Postgres)", () => {
  let notes: typeof import("./delivery-notes.ts");
  let preview: typeof import("./delivery-note-preview.ts");
  let confirmations: typeof import("./order-confirmations.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const text = (parts: { lines: string[] }[]) => parts.flatMap((part) => part.lines).join("\n");

  beforeAll(async () => {
    sql = await setupTestDb();
    notes = await import("./delivery-notes.ts");
    preview = await import("./delivery-note-preview.ts");
    confirmations = await import("./order-confirmations.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await leeren(sql)`truncate delivery_notes, delivery_note_drafts, order_confirmations, quote_choices, quote_lines, quotes,
      quote_number_counters, contact_versions, contacts, company, order_confirmation_number_counters, delivery_note_number_counters cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
  });

  it("setzt die Mengen und den Hinweis des Formulars, nicht die gespeicherten", async () => {
    const { id: contactId } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Nordwerk Software GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const lines = [
      { description: "Steuergerät SG-200", quantity: 10_000, unit: "Stk." as const, unitPrice: 25_000, taxRate: 1900 as const },
      { description: "Montagesatz", quantity: 4_000, unit: "Stk." as const, unitPrice: 3_500, taxRate: 1900 as const },
    ];
    const { confirmation } = await confirmations.createOrderConfirmation(
      actor,
      confirmations.directConfirmationSchema.parse({ contactId, issueDate: "2026-10-02", lines }),
      "2026-10-02",
      { id: crypto.randomUUID() },
    );
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    const draft = {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-09",
      note: "Teillieferung, Rest folgt.",
      deliveryAddress: null,
      lines: [
        { position: 1, quantity: 3_000, detail: "S/N 4711" },
        { position: 2, quantity: 0 },
      ],
    };
    const gesetzt = text((await preview.deliveryNotePreview({ id, draft })).text);
    expect(gesetzt).toContain("Steuergerät SG-200");
    expect(gesetzt).toContain("S/N 4711");
    expect(gesetzt).not.toContain("Montagesatz");
    expect(gesetzt).toContain("09.10.2026");
    expect(gesetzt).toContain("Teillieferung, Rest folgt.");
  });
});
