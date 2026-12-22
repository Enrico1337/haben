import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/** „Lieferschein anhängen“ im Rechnungsentwurf: das gespeicherte PDF eines festgeschriebenen Lieferscheins als Anhang */
describe.skipIf(!testDatabaseUrl)("Lieferschein an Rechnungsentwurf hängen (Postgres)", () => {
  let notes: typeof import("./delivery-notes.ts") & typeof import("./delivery-notes-read.ts");
  let changes: typeof import("./delivery-note-changes.ts");
  let invoices: typeof import("./index.ts");
  let attachments: typeof import("./attachments.ts");
  let lieferscheine: typeof import("./invoice-delivery-notes.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let versions: typeof import("./draft-version.ts");
  let dbModul: typeof import("../../db/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let nordwerk: string;
  let rheinpixel: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    notes = { ...(await import("./delivery-notes.ts")), ...(await import("./delivery-notes-read.ts")) };
    changes = await import("./delivery-note-changes.ts");
    invoices = await import("./index.ts");
    attachments = await import("./attachments.ts");
    lieferscheine = await import("./invoice-delivery-notes.ts");
    contacts = await import("../stammdaten/contacts.ts");
    versions = await import("./draft-version.ts");
    dbModul = await import("../../db/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate invoice_attachments, invoice_lines, invoices, invoice_number_counters, delivery_notes, delivery_note_drafts,
      order_confirmations, documents, contact_versions, contacts, company, audit_log, order_confirmation_number_counters, delivery_note_number_counters cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    nordwerk = await kontakt("Nordwerk Software GmbH", "10001");
    rheinpixel = await kontakt("Rheinpixel GmbH", "10002");
  });

  async function kontakt(name: string, kundennummer: string) {
    const { id } = await contacts.createContact(actor, {
      kundennummer,
      name,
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
    return id;
  }

  /** Freier Lieferschein an den Kontakt, festgeschrieben */
  async function lieferschein(contactId: string, deliveryDate = "2026-10-06") {
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    await notes.updateFreeDeliveryNoteDraft(actor, id, {
      issueDate: "2026-10-05",
      deliveryDate,
      note: "",
      deliveryAddress: null,
      contactId,
      recipient: null,
      lines: [{ description: "Unterhaltsreinigung Büro", quantity: 1_000, unit: "Psch." }],
    });
    return notes.finalizeDeliveryNote(actor, id);
  }

  async function entwurf(contactId: string) {
    return invoices.createDraft(actor, {
      contactId,
      issueDate: "2026-10-31",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Unterhaltsreinigung Büro", quantity: 1000, unit: "Psch.", unitPrice: 50_000, taxRate: 1900 }],
    });
  }

  it("listet nur wirksame Lieferscheine des Kunden, die neuesten zuerst", async () => {
    const erster = await lieferschein(nordwerk, "2026-10-06");
    const storniert = await lieferschein(nordwerk);
    const ersetzt = await lieferschein(nordwerk);
    await lieferschein(rheinpixel);
    await changes.cancelDeliveryNote(actor, storniert.id, "2026-10-07");
    const korrektur = await changes.correctDeliveryNote(actor, ersetzt.id, "2026-10-08");
    const neu = await notes.finalizeDeliveryNote(actor, korrektur.id);

    expect(await lieferscheine.deliveryNotesForInvoice(nordwerk)).toEqual([
      { id: neu.id, number: neu.number, deliveryDate: "2026-10-06", reference: null },
      { id: erster.id, number: "LS-2026-001", deliveryDate: "2026-10-06", reference: null },
    ]);
    expect(await lieferscheine.deliveryNotesForInvoice(crypto.randomUUID())).toEqual([]);
  });

  it("hängt das gespeicherte PDF an, dasselbe nur einmal, und nennt die Nummer", async () => {
    const note = await lieferschein(nordwerk);
    const { id } = await entwurf(nordwerk);
    const added = await lieferscheine.attachDeliveryNoteToInvoice(actor, id, note.id);
    expect(added).toMatchObject({ duplicate: false, number: "LS-2026-001", filename: "Lieferschein-LS-2026-001.pdf" });

    const [anhang] = await attachments.listInvoiceAttachments(id);
    expect(anhang).toMatchObject({ id: added.id, filename: "Lieferschein-LS-2026-001.pdf" });
    const gespeichert = await notes.deliveryNoteFile(note.id);
    expect(Buffer.from((await attachments.loadInvoiceAttachment(added.id))!.bytes).equals(Buffer.from(gespeichert.pdf))).toBe(true);

    expect(await lieferscheine.attachDeliveryNoteToInvoice(actor, id, note.id)).toMatchObject({ id: added.id, duplicate: true });
    expect(await attachments.listInvoiceAttachments(id)).toHaveLength(1);
  });

  it("führt den Stand des Entwurfs mit, wie beim Hochladen (basis)", async () => {
    const note = await lieferschein(nordwerk);
    const { id } = await entwurf(nordwerk);
    const vorher = await versions.draftVersion(dbModul.db, "rechnung", id);
    expect(vorher).toEqual(expect.any(String));
    const added = await lieferscheine.attachDeliveryNoteToInvoice(actor, id, note.id, vorher!);
    const nachher = await versions.draftVersion(dbModul.db, "rechnung", id);
    expect(nachher).not.toBe(vorher);
    expect(added.version).toBe(nachher);
    // Ein veralteter Stand (anderer Tab) wird nicht übernommen
    const zweiter = await lieferschein(nordwerk, "2026-10-09");
    expect((await lieferscheine.attachDeliveryNoteToInvoice(actor, id, zweiter.id, vorher!)).version).toBeNull();
  });

  it("lehnt fremde, stornierte, ersetzte, nicht festgeschriebene Lieferscheine und festgeschriebene Rechnungen ab", async () => {
    const { id } = await entwurf(nordwerk);
    const fremd = await lieferschein(rheinpixel);
    await expect(lieferscheine.attachDeliveryNoteToInvoice(actor, id, fremd.id)).rejects.toThrow(
      `Lieferschein ${fremd.number} geht an einen anderen Kunden als diese Rechnung.`,
    );
    const storniert = await lieferschein(nordwerk);
    await changes.cancelDeliveryNote(actor, storniert.id, "2026-10-07");
    await expect(lieferscheine.attachDeliveryNoteToInvoice(actor, id, storniert.id)).rejects.toThrow("Lieferschein LS-2026-002 ist storniert.");

    const ersetzt = await lieferschein(nordwerk);
    const korrektur = await changes.correctDeliveryNote(actor, ersetzt.id, "2026-10-08");
    const { number } = await notes.finalizeDeliveryNote(actor, korrektur.id);
    await expect(lieferscheine.attachDeliveryNoteToInvoice(actor, id, ersetzt.id)).rejects.toThrow(`Lieferschein LS-2026-003 ist durch ${number} ersetzt.`);

    const { id: offen } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    await expect(lieferscheine.attachDeliveryNoteToInvoice(actor, id, offen)).rejects.toThrow(/Lieferschein nicht gefunden/);
    expect(await attachments.listInvoiceAttachments(id)).toEqual([]);

    expect((await invoices.finalizeInvoice(actor, id, kleinunternehmerStand)).lockedAt).not.toBeNull();
    const note = await lieferschein(nordwerk);
    await expect(lieferscheine.attachDeliveryNoteToInvoice(actor, id, note.id)).rejects.toThrow(invoices.InvoiceError);
    expect(await attachments.listInvoiceAttachments(id)).toEqual([]);
  });
});
