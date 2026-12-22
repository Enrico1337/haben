import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const MIGRATION = readFileSync(new URL("../../../../drizzle/0549_nummernkreise_ab_ls_trigger.sql", import.meta.url), "utf8");

/** Format, durchlaufender Zähler und nächste Nummer für Auftragsbestätigungen und Lieferscheine (#3610) */
describe.skipIf(!testDatabaseUrl)("Nummernkreise der Auftragsbestätigungen und Lieferscheine (Postgres, #3610)", () => {
  const actor = "test-user";
  const line = { description: "Steuergerät SG-200", quantity: 1000, unit: "Stk." as const, unitPrice: 25_000, taxRate: 1900 as const };
  let sql: postgres.Sql;
  let contactId: string;
  let rechnungen: typeof import("./index.ts");
  let notes: typeof import("./delivery-notes.ts");
  let formats: typeof import("./number-formats.ts");
  let numbering: typeof import("./invoice-numbering.ts");
  let archiv: typeof import("../archiv/export-order-confirmations.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    notes = await import("./delivery-notes.ts");
    formats = await import("./number-formats.ts");
    numbering = await import("./invoice-numbering.ts");
    archiv = await import("../archiv/export-order-confirmations.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate delivery_notes, delivery_note_drafts, order_confirmations, order_confirmation_number_counters,
      delivery_note_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    const { createContact } = await import("../stammdaten/index.ts");
    const { CONTACT_DEFAULTS } = await import("../api/contacts-schemas.ts");
    contactId = (await createContact(actor, { ...CONTACT_DEFAULTS, name: "Nordwerk Software GmbH", strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg" }))
      .id;
  });

  const bestaetigung = async (issueDate: string) =>
    (
      await rechnungen.createOrderConfirmation(actor, rechnungen.directConfirmationSchema.parse({ contactId, issueDate, lines: [line] }), issueDate, {
        id: crypto.randomUUID(),
      })
    ).confirmation;
  const lieferschein = async (issueDate: string) => {
    const { id } = await notes.createDeliveryNoteDraft(actor, (await bestaetigung(issueDate)).id, issueDate);
    return (await notes.finalizeDeliveryNote(actor, id)).number;
  };
  const save = (extra: Partial<import("./number-formats.ts").NumberFormats>) =>
    formats.saveNumberFormats(actor, { invoice: "{JJJJ}-{NNN}", quote: "AN-{JJJJ}-{NNN}", ...extra });

  it("ohne Einstellung wie bisher: AB-JJJJ-NNN und LS-JJJJ-NNN, je Jahr neu", async () => {
    expect((await bestaetigung("2026-12-30")).number).toBe("AB-2026-001");
    expect(await lieferschein("2026-12-31")).toBe("LS-2026-001");
    expect((await bestaetigung("2027-01-02")).number).toBe("AB-2027-001");
    expect(await lieferschein("2027-01-02")).toBe("LS-2027-001");
    // Vier Bestätigungen, zwei je Jahr; die Zähler stehen in ihren Jahreskreisen
    expect(await sql`select year, last from order_confirmation_number_counters order by year`).toEqual([
      { year: 2026, last: 2 },
      { year: 2027, last: 2 },
    ]);
  });

  it("Umzug: Format ohne Jahr, Zähler läuft weiter, nächste Nummer 647 und 369; im Folgejahr ohne Neustart", async () => {
    await save({ orderConfirmation: "AB{NNNN}", orderConfirmationRunning: true, deliveryNote: "LS{NNNN}", deliveryNoteRunning: true });
    await numbering.setNextNumber(actor, "2026-12-20", 647, "auftragsbestaetigung");
    await numbering.setNextNumber(actor, "2026-12-20", 369, "lieferschein");
    expect(await numbering.numbering("2026-12-20", "auftragsbestaetigung")).toMatchObject({ running: true, circle: 0, last: 646, next: "AB0647" });
    expect(await numbering.numbering("2026-12-20", "lieferschein")).toMatchObject({ running: true, circle: 0, last: 368, next: "LS0369" });

    const ab = await bestaetigung("2026-12-28");
    expect(ab.number).toBe("AB0647");
    const { id } = await notes.createDeliveryNoteDraft(actor, ab.id, "2026-12-29");
    expect((await notes.finalizeDeliveryNote(actor, id)).number).toBe("LS0369");
    // lieferschein() legt je Lieferschein eine Bestätigung an: AB0648 dazu, dann LS0370
    expect(await lieferschein("2027-01-04")).toBe("LS0370");
    expect((await bestaetigung("2027-01-05")).number).toBe("AB0649");
    expect(await sql`select number, number_year from order_confirmations order by number`).toEqual([
      { number: "AB0647", number_year: 0 },
      { number: "AB0648", number_year: 0 },
      { number: "AB0649", number_year: 0 },
    ]);

    // Das Jahresarchiv und die Liste nach Jahr finden sie über das Belegdatum, nicht über den Kreis 0
    const files: string[] = [];
    for await (const file of archiv.orderConfirmationFiles(2027, [])) files.push(file.path);
    expect(files.filter((path) => path.endsWith(".pdf"))).toEqual(["auftragsbestaetigungen/AB0648.pdf", "auftragsbestaetigungen/AB0649.pdf"]);
    expect((await rechnungen.listFinalDeliveryNotes({ year: 2027 })).map((note) => note.number)).toEqual(["LS0370"]);
  });

  it("Migration 0549: die Zähler beginnen hinter der höchsten vergebenen Nummer je Jahr", async () => {
    await bestaetigung("2025-11-03");
    await lieferschein("2025-11-04");
    await bestaetigung("2026-01-05");
    // Stand vor der Migration: Zählertabellen leer (der Trigger gegen Sinken bleibt dafür aus)
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from order_confirmation_number_counters`;
      await tx`delete from delivery_note_number_counters`;
    });
    const seed = MIGRATION.split("--> statement-breakpoint").filter((step) => /^\s*INSERT INTO/.test(step));
    expect(seed).toHaveLength(2);
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'system:migration', true)`;
      for (const step of seed) await tx.unsafe(step);
    });
    expect(await sql`select year, last from order_confirmation_number_counters order by year`).toEqual([
      { year: 2025, last: 2 },
      { year: 2026, last: 1 },
    ]);
    expect(await sql`select year, last from delivery_note_number_counters order by year`).toEqual([{ year: 2025, last: 1 }]);
    expect((await bestaetigung("2025-12-01")).number).toBe("AB-2025-003");
    expect(await lieferschein("2026-01-06")).toBe("LS-2026-001");
  });

  it("die nächste Nummer geht nur vorwärts", async () => {
    await bestaetigung("2026-05-04");
    await expect(numbering.setNextNumber(actor, "2026-05-04", 1, "auftragsbestaetigung")).rejects.toThrow(
      "Die nächste Nummer muss größer als AB-2026-001 sein.",
    );
    await numbering.setNextNumber(actor, "2026-05-04", 10, "auftragsbestaetigung");
    expect((await bestaetigung("2026-05-05")).number).toBe("AB-2026-010");
    await expect(numbering.setNextNumber(actor, "2026-05-04", 5, "lieferschein", contactId)).rejects.toThrow(
      "Der Zähler je Kunde ist für Lieferscheine nicht eingeschaltet.",
    );
  });

  it("beim Umschalten auf „läuft weiter“ geht es hinter der letzten Nummer des Jahres weiter", async () => {
    expect((await bestaetigung("2026-03-02")).number).toBe("AB-2026-001");
    expect((await bestaetigung("2026-03-03")).number).toBe("AB-2026-002");
    await save({ orderConfirmation: "AB{NNNN}", orderConfirmationRunning: true });
    expect((await bestaetigung("2026-03-04")).number).toBe("AB0003");
  });

  it("verlangt das Jahr im Format, solange der Zähler jedes Jahr neu beginnt", async () => {
    await expect(save({ orderConfirmation: "AB{NNNN}" })).rejects.toThrow(/^Nummernformat für Auftragsbestätigungen: /);
    await expect(save({ deliveryNote: "LS{NNNN}" })).rejects.toThrow(/^Nummernformat für Lieferscheine: /);
    // Läuft der Lieferschein-Zähler weiter, darf sein Format auch ohne neues Format im Aufruf wieder jährlich werden
    await save({ deliveryNote: "LS{NNNN}", deliveryNoteRunning: true });
    await expect(save({ deliveryNoteRunning: false })).rejects.toThrow(/^Nummernformat für Lieferscheine: /);
  });

  it("meldet eine nach Formatwechsel schon vergebene Nummer klar, statt den Unique-Index zu verletzen", async () => {
    await save({ orderConfirmation: "AB-2026-{NNN}", orderConfirmationRunning: true });
    expect((await bestaetigung("2026-06-01")).number).toBe("AB-2026-001");
    // Zurück auf je Jahr: Der Jahreskreis 2026 steht noch bei 0, die erste Nummer wäre wieder AB-2026-001
    await save({ orderConfirmation: "AB-{JJJJ}-{NNN}", orderConfirmationRunning: false });
    await expect(bestaetigung("2026-06-02")).rejects.toThrow(
      "Die Nummer AB-2026-001 ist schon vergeben. Bitte unter Einstellungen › Rechnungen das Nummernformat anpassen.",
    );
    expect(await sql`select count(*)::int as n from order_confirmations`).toEqual([{ n: 1 }]);
  });

  it("Lieferscheine: beim Umschalten auf „läuft weiter“ geht es hinter der letzten Nummer des Jahres weiter", async () => {
    expect(await lieferschein("2026-03-02")).toBe("LS-2026-001");
    expect(await lieferschein("2026-03-03")).toBe("LS-2026-002");
    await save({ deliveryNote: "LS{NNNN}", deliveryNoteRunning: true });
    expect(await lieferschein("2026-03-04")).toBe("LS0003");
  });

  it("ändern sich die Einstellungen zwischen Lesen und Verbrauchen der Nummer, rollt das Festschreiben zurück", async () => {
    const counter = await import("./number-counter.ts");
    const { withActor } = await import("../../db/actor.ts");
    await expect(
      withActor(actor, async (tx) => {
        const numbered = await counter.peekDocumentNumber(tx, "auftragsbestaetigung", "2026-05-04");
        expect(numbered.number).toBe("AB-2026-001");
        // Eine andere Sitzung speichert ein neues Format, bevor die Nummer verbraucht ist
        await save({ orderConfirmation: "AU-{JJJJ}-{NNN}" });
        await counter.takeDocumentNumber(tx, "auftragsbestaetigung", numbered, "2026-05-04");
      }),
    ).rejects.toThrow("Die Nummernkreise wurden gerade in den Einstellungen geändert.");
    expect((await bestaetigung("2026-05-04")).number).toBe("AU-2026-001");
  });

  it("das Jahresarchiv bietet das Jahr eines Belegs im durchlaufenden Kreis an", async () => {
    await save({ orderConfirmation: "AB{NNNN}", orderConfirmationRunning: true, deliveryNote: "LS{NNNN}", deliveryNoteRunning: true });
    await lieferschein("2019-06-03");
    const { exportYears } = await import("../archiv/index.ts");
    const years = await exportYears(new Date("2026-12-20T12:00:00Z"));
    expect(years).toContain(2019);
    expect(years).not.toContain(0);
    const files: string[] = [];
    const { deliveryNoteFiles } = await import("../archiv/export-delivery-notes.ts");
    for await (const file of deliveryNoteFiles(2019, [])) files.push(file.path);
    expect(files.filter((path) => path.endsWith(".pdf"))).toEqual(["lieferscheine/LS0001.pdf"]);
  });

  it("vergibt beim durchlaufenden Zähler auch zwei gleichzeitigen Bestätigungen fortlaufende Nummern", async () => {
    await save({ orderConfirmation: "AB{NNNN}", orderConfirmationRunning: true });
    const results = await Promise.all([bestaetigung("2026-12-31"), bestaetigung("2027-01-01")]);
    expect(results.map((c) => c.number).sort()).toEqual(["AB0001", "AB0002"]);
  });
});
