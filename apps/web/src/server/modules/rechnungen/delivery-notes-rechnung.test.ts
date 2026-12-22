import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/** Lieferschein aus der festgeschriebenen Rechnung als eigener Beleg mit Nummer (#390) */
describe.skipIf(!testDatabaseUrl)("Lieferschein aus der Rechnung (Postgres)", () => {
  let invoices: typeof import("./index.ts");
  let notes: typeof import("./delivery-notes.ts") & typeof import("./delivery-notes-read.ts") & typeof import("./delivery-notes-free.ts");
  let list: typeof import("./delivery-notes-list.ts");
  let changes: typeof import("./delivery-note-changes.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;

  const lines = [
    {
      description: "Dichtungssatz",
      itemNumber: "ET-1042",
      detail: "Satz für Pumpe P3",
      quantity: 3000,
      unit: "Stk." as const,
      unitPrice: 1250,
      taxRate: 1900 as const,
    },
    { description: "Montage vor Ort", quantity: 1500, unit: "Std." as const, unitPrice: 8500, taxRate: 1900 as const },
  ];

  const rechnung = async (over: Record<string, unknown> = {}) => {
    const draft = await invoices.createDraft(actor, {
      contactId,
      issueDate: "2026-10-02",
      serviceFrom: "2026-09-01",
      serviceTo: "2026-09-30",
      paymentTermDays: 14,
      format: "zugferd" as const,
      note: "",
      buyerOrderReference: "4500012345",
      deliveryAddress: { name: "Nordwerk Lager", strasse: "Lagerweg 7", plz: "80331", ort: "München", land: "DE" },
      lines,
      ...over,
    });
    return invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  };

  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("./index.ts");
    notes = { ...(await import("./delivery-notes.ts")), ...(await import("./delivery-notes-read.ts")), ...(await import("./delivery-notes-free.ts")) };
    list = await import("./delivery-notes-list.ts");
    changes = await import("./delivery-note-changes.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate delivery_notes, delivery_note_drafts, journal_lines, journal_entries, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, company, order_confirmation_number_counters, delivery_note_number_counters cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank, payment_term_days)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', 14)`;
    const contact = await contacts.createContact(actor, {
      kundennummer: "10001",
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
    contactId = contact.id;
  });

  it("übernimmt Positionen ohne Preise, Kunde, Lieferanschrift und Leistungsdatum; festgeschrieben mit Nummer und Bezug auf die Rechnung", async () => {
    const invoice = await rechnung();
    const { id } = await notes.createInvoiceDeliveryNoteDraft(actor, invoice.id, "2026-10-05");
    expect(await notes.getDeliveryNote(id)).toMatchObject({
      status: "draft",
      issueDate: "2026-10-05",
      deliveryDate: "2026-09-30",
      confirmation: null,
      invoice: { id: invoice.id, number: invoice.number },
      contactId,
      customer: "Nordwerk Software GmbH",
      deliveryAddress: { name: "Nordwerk Lager", ort: "München" },
      lines: [
        { position: 1, description: "Dichtungssatz", itemNumber: "ET-1042", detail: "Satz für Pumpe P3", quantity: 3000, unit: "Stk." },
        { position: 2, description: "Montage vor Ort", itemNumber: "", detail: "", quantity: 1500, unit: "Std." },
      ],
    });

    // Positionen bleiben änderbar; der Bezug auf die Rechnung bleibt dabei
    await notes.updateFreeDeliveryNoteDraft(actor, id, {
      issueDate: "2026-10-05",
      deliveryDate: "2026-09-30",
      note: "",
      deliveryAddress: null,
      contactId,
      recipient: null,
      lines: [{ description: "Dichtungssatz", itemNumber: "ET-1042", quantity: 2000, unit: "Stk." }],
    });
    const { number } = await notes.finalizeDeliveryNote(actor, id);
    const [row] = await sql`select invoice_id, order_confirmation_id, contact_id, document from delivery_notes where id = ${id}`;
    expect(row).toMatchObject({ invoice_id: invoice.id, order_confirmation_id: null, contact_id: contactId });
    expect(row!.document).toMatchObject({
      number,
      reference: { kind: "rechnung", number: invoice.number, issueDate: "2026-10-02" },
      serviceFrom: "2026-09-01",
      references: { buyerOrder: "4500012345" },
      lines: [{ description: "Dichtungssatz", quantity: 2000 }],
    });
    expect(row!.document.lines[0]).not.toHaveProperty("net");
    expect(await notes.getDeliveryNote(id)).toMatchObject({ status: "final", invoice: { id: invoice.id, number: invoice.number } });

    // Liste und MCP nennen die Rechnung, nicht als Auftragsbestätigung
    const seite = await list.listAllDeliveryNotes({ search: invoice.number!, limit: 10, offset: 0 });
    expect(seite.data).toMatchObject([{ id, invoiceId: invoice.id, invoiceNumber: invoice.number, confirmationId: null, confirmationNumber: null }]);
    expect(await list.listFinalDeliveryNotes({})).toMatchObject([{ id, invoiceNumber: invoice.number, confirmationNumber: null }]);
  });

  it("der Entwurf kennt die Leistung, die die Rechnung nennt, auch wenn sie nur ihr Datum trägt", async () => {
    const service = async (over: Record<string, unknown>) => {
      const { id } = await notes.createInvoiceDeliveryNoteDraft(actor, (await rechnung(over)).id, "2026-10-05");
      const note = await notes.getDeliveryNote(id);
      return note?.status === "draft" ? note.invoice?.service : undefined;
    };
    expect(await service({})).toEqual({ belegdatum: "2026-10-02", leistungVon: "2026-09-01", leistungBis: "2026-09-30" });
    expect(await service({ serviceFrom: null, serviceTo: null })).toEqual({ belegdatum: "2026-10-02", leistungVon: null, leistungBis: null });
    // Teilleistung ist erbracht und wird abgeglichen
    expect(await service({ variant: "abschlag", advanceType: "teilleistung" })).toMatchObject({ leistungBis: "2026-09-30" });
    // Anzahlung: Die Lieferung steht noch aus, es gibt nichts abzugleichen
    expect(await service({ variant: "abschlag", advanceType: "anzahlung", serviceFrom: null, serviceTo: null })).toBeNull();
  });

  it("mehrere je Rechnung ohne Mengenabgleich; die Korrektur behält den Bezug", async () => {
    const invoice = await rechnung();
    const erster = await notes.createInvoiceDeliveryNoteDraft(actor, invoice.id, "2026-10-05");
    const zweiter = await notes.createInvoiceDeliveryNoteDraft(actor, invoice.id, "2026-10-05");
    await notes.finalizeDeliveryNote(actor, erster.id);
    await notes.finalizeDeliveryNote(actor, zweiter.id);
    const korrektur = await changes.correctDeliveryNote(actor, erster.id, "2026-10-07");
    expect(await notes.getDeliveryNote(korrektur.id)).toMatchObject({
      invoice: { id: invoice.id },
      contactId,
      lines: [{ quantity: 3000 }, { quantity: 1500 }],
    });
    await notes.finalizeDeliveryNote(actor, korrektur.id);
    const [row] = await sql`select invoice_id, document -> 'reference' ->> 'number' as bezug from delivery_notes where id = ${korrektur.id}`;
    expect(row).toMatchObject({ invoice_id: invoice.id, bezug: invoice.number });
  });

  it("die Rechnung listet ihre Lieferscheine: Entwurf, festgeschrieben, ersetzt und storniert, nicht die einer anderen (#2995)", async () => {
    const invoice = await rechnung();
    const andere = await rechnung();
    const ersetzt = await notes.createInvoiceDeliveryNoteDraft(actor, invoice.id, "2026-10-05");
    const storniert = await notes.createInvoiceDeliveryNoteDraft(actor, invoice.id, "2026-10-05");
    await notes.finalizeDeliveryNote(actor, ersetzt.id);
    await notes.finalizeDeliveryNote(actor, storniert.id);
    await changes.cancelDeliveryNote(actor, storniert.id, "2026-10-06");
    const korrektur = await changes.correctDeliveryNote(actor, ersetzt.id, "2026-10-07");
    await notes.finalizeDeliveryNote(actor, korrektur.id);
    const offen = await notes.createInvoiceDeliveryNoteDraft(actor, invoice.id, "2026-10-08");
    await notes.createInvoiceDeliveryNoteDraft(actor, andere.id, "2026-10-08");
    const liste = await notes.listDeliveryNotes({ invoiceId: invoice.id });
    expect(liste.map((n) => [n.id, n.status, n.number, n.cancelled, n.replacedBy])).toEqual([
      [offen.id, "draft", null, null, null],
      [korrektur.id, "final", "LS-2026-003", null, null],
      [storniert.id, "final", "LS-2026-002", "2026-10-06", null],
      [ersetzt.id, "final", "LS-2026-001", null, "LS-2026-003"],
    ]);
  });

  it("Rechnung ohne Kontakt: der Käufer wird eingetippter Empfänger; Storno liefert keinen Lieferschein", async () => {
    const invoice = await rechnung();
    const storno = await invoices.cancelInvoice(actor, invoice.id, "2026-10-03");
    await expect(notes.createInvoiceDeliveryNoteDraft(actor, storno.id, "2026-10-05")).rejects.toThrow(/nur zu festgeschriebenen Rechnungen/);

    // Festschreiben verlangt heute einen Kontakt; ohne steht der Käufer nur im Beleg. Dafür die Sperre in diesem Test umgehen
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update invoices set contact_id = null where id = ${invoice.id}`;
    });
    const { id } = await notes.createInvoiceDeliveryNoteDraft(actor, invoice.id, "2026-10-05");
    expect(await notes.getDeliveryNote(id)).toMatchObject({ contactId: null, recipient: { name: "Nordwerk Software GmbH", ort: "Hamburg" } });
  });

  it("trägt den Ansprechpartner der Rechnung wie bisher der Lieferschein auf Abruf (#424)", async () => {
    const persons = await import("../stammdaten/contact-persons.ts");
    const mara = { name: "Mara Beispiel", email: "mara@nordwerk.example", telefon: "+49 40 7654321", funktion: "Einkauf" };
    const invoice = await rechnung({ contactPersonId: await persons.createContactPerson(actor, contactId, mara) });
    expect(invoice.buyer?.ansprechpartner).toEqual(mara);
    const { id } = await notes.createInvoiceDeliveryNoteDraft(actor, invoice.id, "2026-10-05");
    await notes.finalizeDeliveryNote(actor, id);
    const [row] = await sql`select document -> 'buyer' -> 'ansprechpartner' as ansprechpartner from delivery_notes where id = ${id}`;
    expect(row!.ansprechpartner).toEqual(mara);
  });

  it("Schlussrechnung: der Abzug eines Abschlags ist keine Lieferung", async () => {
    const abschlag = await rechnung({ variant: "abschlag", lines: [lines[1]] });
    const schluss = await rechnung({ variant: "schluss", deducts: [abschlag.id] });
    const { id } = await notes.createInvoiceDeliveryNoteDraft(actor, schluss.id, "2026-10-05");
    expect((await notes.getDeliveryNote(id))!.lines.map((line) => line.description)).toEqual(["Dichtungssatz", "Montage vor Ort"]);
  });

  it("KI-Assistent: Liste und Lieferschein nennen die Rechnung, die Suche findet ihre Nummer", async () => {
    const mcp = await import("../mcp/lieferscheine.ts");
    const link = (path: string) => `https://haben.example${path}`;
    const invoice = await rechnung();
    const { id } = await notes.createInvoiceDeliveryNoteDraft(actor, invoice.id, "2026-10-05");
    expect(await mcp.lieferschein({ id }, link)).toMatchObject({ status: "entwurf", auftragsbestaetigung: null, rechnung: invoice.number });
    await notes.finalizeDeliveryNote(actor, id);
    expect((await mcp.lieferscheine({ suche: invoice.number!, limit: 20, offset: 0 }, link)).lieferscheine).toEqual([
      expect.objectContaining({ nummer: "LS-2026-001", auftragsbestaetigung: null, rechnung: invoice.number }),
    ]);
  });

  it("die Datenbank lässt keinen Lieferschein mit Bestätigung und Rechnung zugleich zu", async () => {
    const invoice = await rechnung();
    await expect(
      sql`insert into delivery_note_drafts (order_confirmation_id, invoice_id, issue_date, delivery_date, lines)
          values (gen_random_uuid(), ${invoice.id}, '2026-10-05', '2026-10-05', '[]')`,
    ).rejects.toThrow(/delivery_note_drafts_one_reference/);
  });
});
