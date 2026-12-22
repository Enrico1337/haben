import { LINE_DESCRIPTION_MAX, LINE_QUANTITY_MAX } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Freier Lieferschein ohne Auftragsbestätigung (#390), etwa für ein Leihgerät */
describe.skipIf(!testDatabaseUrl)("Freier Lieferschein (Postgres)", () => {
  let notes: typeof import("./delivery-notes.ts") & typeof import("./delivery-notes-read.ts");
  let list: typeof import("./delivery-notes-list.ts");
  let changes: typeof import("./delivery-note-changes.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const messe = { name: "Messebau Nord GmbH", strasse: "Halle 4", plz: "30521", ort: "Hannover", land: "DE" };
  const leihgeraet = { description: "Messgerät MX-200 (Leihgerät)", detail: "Rückgabe bis 30.10.2026", itemNumber: "MX-200", quantity: 1_000, unit: "Stk." };

  beforeAll(async () => {
    sql = await setupTestDb();
    notes = { ...(await import("./delivery-notes.ts")), ...(await import("./delivery-notes-read.ts")) };
    list = await import("./delivery-notes-list.ts");
    changes = await import("./delivery-note-changes.ts");
    contacts = await import("../stammdaten/contacts.ts");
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

  const angaben = (over: Record<string, unknown> = {}) => ({
    issueDate: "2026-10-05",
    deliveryDate: "2026-10-06",
    note: "Bitte nach dem Test zurücksenden.",
    deliveryAddress: null,
    contactId: null,
    recipient: messe,
    lines: [leihgeraet],
    ...over,
  });

  async function kontakt(name: string, language: "de" | "en" = "de") {
    const { id } = await contacts.createContact(actor, {
      language,
      kundennummer: "K-0042",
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

  it("ohne Empfänger nicht festschreibbar; mit eingetipptem Empfänger eigene Nummer, ohne Bezug und ohne Kontakt", async () => {
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    expect(await notes.getDeliveryNote(id)).toMatchObject({ status: "draft", confirmation: null, customer: "", lines: [], deliveryDate: "2026-10-05" });
    await expect(notes.finalizeDeliveryNote(actor, id)).rejects.toThrow(/Kontakt oder trage den Empfänger/);

    await notes.updateFreeDeliveryNoteDraft(actor, id, angaben());
    expect(await notes.getDeliveryNote(id)).toMatchObject({
      customer: "Messebau Nord GmbH",
      recipient: messe,
      lines: [{ position: 1, description: leihgeraet.description, detail: leihgeraet.detail, itemNumber: "MX-200", quantity: 1_000, unit: "Stk." }],
    });
    expect((await notes.deliveryNoteFile(id)).filename).toBe("Lieferschein-Entwurf-2026-10-05.pdf");

    expect(await notes.finalizeDeliveryNote(actor, id)).toEqual({ id, number: "LS-2026-001" });
    const [row] = await sql`select order_confirmation_id, contact_id, document from delivery_notes where id = ${id}`;
    expect(row).toMatchObject({ order_confirmation_id: null, contact_id: null });
    expect(row!.document.reference).toBeUndefined();
    expect(row!.document).toMatchObject({ number: "LS-2026-001", deliveryDate: "2026-10-06", note: "Bitte nach dem Test zurücksenden.", buyer: messe });
    expect(row!.document.lines).toEqual([
      {
        position: 1,
        description: leihgeraet.description,
        detail: leihgeraet.detail,
        itemNumber: "MX-200",
        heading: "",
        subtotalAfter: false,
        quantity: 1_000,
        unit: "Stk.",
      },
    ]);
    expect(await notes.getDeliveryNote(id)).toMatchObject({ status: "final", confirmation: null, customer: "Messebau Nord GmbH" });
    // Schnellsuche: ohne Bestätigung keine Nummer, die Befehlspalette lässt „zu …“ dann weg
    const { searchRechnungen } = await import("./search.ts");
    const { deliveryNotes } = await searchRechnungen("Messebau", ["deliveryNotes"], { includeDrafts: false });
    expect(deliveryNotes?.hits).toEqual([expect.objectContaining({ number: "LS-2026-001", customer: "Messebau Nord GmbH", confirmationNumber: null })]);
  });

  it("mit Kontakt: Kunde und Kundennummer aus dem Kontakt", async () => {
    const contactId = await kontakt("Nordwerk Software GmbH");
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    await notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ contactId, recipient: null }));
    expect(await notes.getDeliveryNote(id)).toMatchObject({ customer: "Nordwerk Software GmbH", contactId });
    await notes.finalizeDeliveryNote(actor, id);
    const [row] = await sql`select contact_id, document from delivery_notes where id = ${id}`;
    expect(row!.contact_id).toBe(contactId);
    expect(row!.document.buyer).toMatchObject({ name: "Nordwerk Software GmbH", kundennummer: "K-0042" });
    expect(row!.document.lines.map((l: { description: string }) => l.description)).toEqual([leihgeraet.description]);
  });

  it("lehnt Kontakt und Empfänger zugleich, unbekannte Einheit, fremden Kontakt und vertauschte Arten ab", async () => {
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    const contactId = await kontakt("Nordwerk Software GmbH");
    await expect(notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ contactId }))).rejects.toThrow(/Entweder einen Kontakt/);
    await expect(notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ lines: [{ ...leihgeraet, unit: "Fass" }] }))).rejects.toThrow(/Einheit „Fass“/);
    await expect(notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ recipient: null, contactId: crypto.randomUUID() }))).rejects.toThrow(
      /Kontakt nicht gefunden/,
    );
    await expect(
      notes.updateDeliveryNoteDraft(actor, id, { issueDate: "2026-10-05", deliveryDate: "2026-10-05", note: "", lines: [{ position: 1, quantity: 1_000 }] }),
    ).rejects.toThrow(/keine Auftragsbestätigung/);
    await expect(notes.finalizeDeliveryNote(actor, id)).rejects.toThrow(/Kontakt oder trage den Empfänger/);
    await notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ lines: [] }));
    await expect(notes.finalizeDeliveryNote(actor, id)).rejects.toThrow(/Mindestens eine Position/);
  });

  it("Korrektur übernimmt Empfänger und Positionen, Storno wie beim Lieferschein zur Bestätigung", async () => {
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    await notes.updateFreeDeliveryNoteDraft(actor, id, angaben());
    await notes.finalizeDeliveryNote(actor, id);

    const korrektur = await changes.correctDeliveryNote(actor, id, "2026-10-08");
    expect(await notes.getDeliveryNote(korrektur.id)).toMatchObject({
      confirmation: null,
      recipient: messe,
      replaces: { id, number: "LS-2026-001" },
      lines: [{ position: 1, description: leihgeraet.description, detail: leihgeraet.detail, quantity: 1_000, unit: "Stk." }],
    });
    await notes.updateFreeDeliveryNoteDraft(actor, korrektur.id, angaben({ issueDate: "2026-10-08", lines: [{ ...leihgeraet, quantity: 2_000 }] }));
    expect(await notes.finalizeDeliveryNote(actor, korrektur.id)).toMatchObject({ number: "LS-2026-002" });
    const [row] = await sql`select replaces_id, document from delivery_notes where id = ${korrektur.id}`;
    expect(row).toMatchObject({ replaces_id: id, document: { replaces: { number: "LS-2026-001", date: "2026-10-05" } } });
    expect(await changes.cancelDeliveryNote(actor, korrektur.id, "2026-10-09")).toEqual({ date: "2026-10-09" });

    // In der Liste ohne Auftragsbestätigung, mit Kunde
    const seite = await list.listAllDeliveryNotes({ limit: 50, offset: 0 });
    expect(seite.data.map((n) => [n.number, n.customer, n.confirmationNumber, n.cancelled, n.replacedBy])).toEqual([
      ["LS-2026-002", "Messebau Nord GmbH", null, "2026-10-09", null],
      ["LS-2026-001", "Messebau Nord GmbH", null, null, "LS-2026-002"],
    ]);
  });

  it("Korrektur zum Kontakt bleibt beim Kontakt, auf Englisch wie er (#390)", async () => {
    const contactId = await kontakt("Nordwerk Software GmbH", "en");
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    await notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ contactId, recipient: null }));
    await notes.finalizeDeliveryNote(actor, id);
    const [alt] = await sql`select document from delivery_notes where id = ${id}`;
    expect(alt!.document.language).toBe("en");

    const korrektur = await changes.correctDeliveryNote(actor, id, "2026-10-08");
    expect(await notes.getDeliveryNote(korrektur.id)).toMatchObject({ contactId, recipient: null, customer: "Nordwerk Software GmbH" });
    await notes.finalizeDeliveryNote(actor, korrektur.id);
    const [neu] = await sql`select contact_id, document from delivery_notes where id = ${korrektur.id}`;
    expect(neu).toMatchObject({ contact_id: contactId, document: { language: "en", buyer: { kundennummer: "K-0042" } } });
  });

  it("listet einen freien Entwurf mit eingetipptem Empfänger unter dessen Namen und findet ihn darüber (#390)", async () => {
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    await notes.updateFreeDeliveryNoteDraft(actor, id, angaben());
    expect((await list.listAllDeliveryNotes({ limit: 50, offset: 0 })).data.map((n) => [n.status, n.customer])).toEqual([["draft", "Messebau Nord GmbH"]]);
    expect((await list.listAllDeliveryNotes({ search: "messebau", limit: 50, offset: 0 })).data.map((n) => n.id)).toEqual([id]);
  });

  it("listet einen freien Entwurf mit dem Namen des Kontakts und findet ihn darüber", async () => {
    const contactId = await kontakt("Nordwerk Software GmbH");
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    await notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ contactId, recipient: null }));
    await notes.createFreeDeliveryNoteDraft(actor, "2026-10-06");
    const alle = await list.listAllDeliveryNotes({ limit: 50, offset: 0 });
    expect(alle.data.map((n) => [n.status, n.customer, n.confirmationId])).toEqual([
      ["draft", "", null],
      ["draft", "Nordwerk Software GmbH", null],
    ]);
    expect((await list.listAllDeliveryNotes({ search: "nordwerk", limit: 50, offset: 0 })).data.map((n) => n.id)).toEqual([id]);
  });

  it("freies Speichern lehnt einen Entwurf zur Auftragsbestätigung ab und lässt seine Mengen", async () => {
    const confirmations = await import("./order-confirmations.ts");
    const contactId = await kontakt("Nordwerk Software GmbH");
    const { confirmation } = await confirmations.createOrderConfirmation(
      actor,
      confirmations.directConfirmationSchema.parse({
        contactId,
        issueDate: "2026-10-02",
        lines: [{ description: "Steuergerät SG-200", quantity: 10_000, unit: "Stk.", unitPrice: 25_000, taxRate: 1900 }],
      }),
      "2026-10-02",
      { id: crypto.randomUUID() },
    );
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    // Ohne Kontakt und Empfänger greift die Prüfung der Datenbank nicht; nur die Prüfung im Code hält die Positionen
    await expect(
      notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ recipient: null, lines: [{ description: "Fremde Position", quantity: 3_000, unit: "Stk." }] })),
    ).rejects.toThrow(/gehört zu einer Auftragsbestätigung/);
    const [row] = await sql`select lines from delivery_note_drafts where id = ${id}`;
    expect(row!.lines).toEqual([{ position: 1, quantity: 10_000 }]);
    // Die Datenbank lehnt schon einen der beiden ab, nicht erst beide zugleich (Review #3100)
    const setzen = (spalten: { contact_id?: string; recipient?: string }) =>
      sql.begin(async (tx) => {
        await tx`select set_config('haben.actor', 'test:pruefung', true)`;
        await tx`update delivery_note_drafts set ${tx(spalten)} where id = ${id}`;
      });
    await expect(setzen({ contact_id: contactId })).rejects.toThrow(/delivery_note_drafts_free_recipient/);
    await expect(setzen({ recipient: JSON.stringify(messe) })).rejects.toThrow(/delivery_note_drafts_free_recipient/);
  });

  it("Korrektur eines Lieferscheins an einen eingetippten Empfänger behält den Adresszusatz", async () => {
    const empfaenger = { ...messe, adresszusatz: "Stand B12" };
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    await notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ recipient: empfaenger }));
    await notes.finalizeDeliveryNote(actor, id);
    const korrektur = await changes.correctDeliveryNote(actor, id, "2026-10-08");
    expect((await notes.getDeliveryNote(korrektur.id))!.recipient).toEqual(empfaenger);
  });

  it("speichert keine Menge 0; einen älteren Entwurf mit Menge 0 schreibt es nicht fest und nennt die Position", async () => {
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    const netzteil = { ...leihgeraet, description: "Netzteil", quantity: 0 };
    await expect(notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ lines: [leihgeraet, netzteil] }))).rejects.toThrow();
    // Gespeichert vor dieser Prüfung oder aus einem veralteten Tab: Die Position fiele sonst still weg
    await notes.updateFreeDeliveryNoteDraft(actor, id, angaben());
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'test', true)`;
      const lines = [
        { position: 1, description: leihgeraet.description, quantity: 1_000, unit: "Stk." },
        { position: 2, description: "Netzteil", quantity: 0, unit: "Stk." },
      ];
      await tx`update delivery_note_drafts set lines = ${JSON.stringify(lines)}::jsonb where id = ${id}`;
    });
    await expect(notes.finalizeDeliveryNote(actor, id)).rejects.toThrow(/Position 2/);
    // Auch wenn keine Position eine Menge hat, nennt die Meldung die erste statt nur „Mindestens eine Position …“
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'test', true)`;
      const lines = [{ position: 1, description: leihgeraet.description, quantity: 0, unit: "Stk." }];
      await tx`update delivery_note_drafts set lines = ${JSON.stringify(lines)}::jsonb where id = ${id}`;
    });
    await expect(notes.finalizeDeliveryNote(actor, id)).rejects.toThrow(/Position 1/);
    expect(await sql`select id from delivery_notes where id = ${id}`).toHaveLength(0);
  });

  it("prüft Bezeichnung, Einheit und Obergrenze der Menge wie die Rechnungsposition", async () => {
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    const mit = (line: Record<string, unknown>) => notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ lines: [{ ...leihgeraet, ...line }] }));
    await expect(mit({ description: "   " })).rejects.toThrow(/Bezeichnung fehlt/);
    await expect(mit({ description: "x".repeat(LINE_DESCRIPTION_MAX + 1) })).rejects.toThrow();
    await expect(mit({ quantity: LINE_QUANTITY_MAX + 1 })).rejects.toThrow();
    await expect(mit({ unit: "Stückchen11" })).rejects.toThrow(/Einheit höchstens 10 Zeichen/);
    await mit({ description: "  Messgerät  ", quantity: LINE_QUANTITY_MAX });
    expect((await notes.getDeliveryNote(id))!.lines).toMatchObject([{ description: "Messgerät", quantity: LINE_QUANTITY_MAX }]);
  });

  it("mit {KUNDENNR} im Nummernformat lässt sich ein eingetippter Empfänger nicht festschreiben", async () => {
    await sql`update company set delivery_note_number_format = 'LS-{KUNDENNR}-{JJJJ}-{NNN}' where id = 1`;
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    await notes.updateFreeDeliveryNoteDraft(actor, id, angaben());
    await expect(notes.finalizeDeliveryNote(actor, id)).rejects.toThrow(/braucht eine Kundennummer/);
  });
  it("schreibt nur den Stand fest, den die Person gespeichert hat; ändert ein zweiter Tab ihn dazwischen, bleibt der Entwurf", async () => {
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    // Tab A speichert und fragt nach dem Festschreiben; Tab B speichert eine andere Menge, bevor A bestätigt
    const tabA = await notes.updateFreeDeliveryNoteDraft(actor, id, angaben());
    const tabB = await notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ lines: [{ ...leihgeraet, quantity: 5_000 }] }));
    expect(tabB.version).not.toBe(tabA.version);

    await expect(notes.finalizeDeliveryNote(actor, id, tabA.version)).rejects.toThrow(/zwischenzeitlich geändert/);
    expect(await notes.getDeliveryNote(id)).toMatchObject({ status: "draft", lines: [{ quantity: 5_000 }] });

    // Mit dem Stand, den B gespeichert hat, geht es
    expect(await notes.finalizeDeliveryNote(actor, id, tabB.version)).toEqual({ id, number: "LS-2026-001" });
    const [row] = await sql`select document from delivery_notes where id = ${id}`;
    expect(row!.document.lines).toMatchObject([{ quantity: 5_000 }]);
  });

  it("Speichern vor dem Festschreiben überschreibt nicht, was ein zweiter Tab gespeichert hat", async () => {
    const { id } = await notes.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    const tabA = await notes.updateFreeDeliveryNoteDraft(actor, id, angaben());
    await notes.updateFreeDeliveryNoteDraft(actor, id, angaben({ lines: [{ ...leihgeraet, quantity: 5_000 }] }));
    await expect(notes.updateFreeDeliveryNoteDraft(actor, id, angaben(), tabA.version)).rejects.toThrow(/zwischenzeitlich geändert/);
    expect(await notes.getDeliveryNote(id)).toMatchObject({ status: "draft", lines: [{ quantity: 5_000 }] });
  });
});
