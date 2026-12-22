import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/** Rechnung zur Auftragsbestätigung mit Teilmengen und berechneter Menge je Position (#2828) */
describe.skipIf(!testDatabaseUrl)("Rechnung zur Auftragsbestätigung (Postgres)", () => {
  let rechnungen: typeof import("./index.ts");
  let confirmations: typeof import("./order-confirmations.ts");
  let notes: typeof import("./delivery-notes.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const heute = "2026-10-05";
  let contactId: string;
  const lines = [
    { description: "Steuergerät SG-200", quantity: 10_000, unit: "Stk." as const, unitPrice: 25_000, taxRate: 1900 as const },
    {
      description: "Montagesatz",
      quantity: 4_000,
      unit: "Stk." as const,
      unitPrice: 3_500,
      taxRate: 1900 as const,
      discount: { kind: "prozent" as const, value: 1000 },
    },
  ];

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    confirmations = await import("./order-confirmations.ts");
    notes = await import("./delivery-notes.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate delivery_notes, delivery_note_drafts, order_confirmations, quote_choices, quote_lines, quotes,
      quote_number_counters, invoices, invoice_number_counters, journal_lines, journal_entries, contact_versions, contacts, company, order_confirmation_number_counters, delivery_note_number_counters cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    contactId = (
      await contacts.createContact(actor, {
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
      })
    ).id;
  });

  async function bestaetigung(extra: Record<string, unknown> = {}) {
    const input = confirmations.directConfirmationSchema.parse({ contactId, issueDate: "2026-10-02", lines, buyerOrderReference: "PO-77", ...extra });
    return (await confirmations.createOrderConfirmation(actor, input, heute, { id: crypto.randomUUID() })).confirmation;
  }

  const zeilen = async (invoiceId: string) =>
    (await sql`select quantity, confirmation_position, net from invoice_lines where invoice_id = ${invoiceId} order by position`).map((r) => [
      r.confirmation_position,
      r.quantity,
      Number(r.net),
    ]);
  const berechnet = async (confirmationId: string) => {
    const { final, drafts } = await rechnungen.invoicedByPosition((await import("../../db/index.ts")).db, confirmationId);
    return { final: Object.fromEntries(final), drafts: Object.fromEntries(drafts) };
  };

  it("Teilmenge, dann der Rest; Preis, Rabatt und Bezüge aus der Bestätigung", async () => {
    const confirmation = await bestaetigung();
    const erste = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute, { quantities: [{ position: 1, quantity: 3_000 }] });
    expect(erste).toMatchObject({
      orderConfirmationId: confirmation.id,
      contactId,
      buyerOrderReference: "PO-77",
      sellerOrderReference: "AB-2026-001",
      quoteId: null,
    });
    expect(erste.note).toBe("Gemäß unserer Auftragsbestätigung AB-2026-001 vom 02.10.2026.");
    expect(await zeilen(erste.id)).toEqual([[1, 3_000, 75_000]]);

    // Ohne Mengen: was weder festgeschrieben noch im Entwurf berechnet ist; der Positionsrabatt bleibt
    const zweite = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute);
    expect(await zeilen(zweite.id)).toEqual([
      [1, 7_000, 175_000],
      [2, 4_000, 12_600],
    ]);
    expect(await berechnet(confirmation.id)).toEqual({ final: {}, drafts: { 1: 10_000, 2: 4_000 } });
    await expect(rechnungen.confirmationToInvoice(actor, confirmation.id, heute)).rejects.toThrow("Alle Positionen sind schon berechnet.");

    const state = await rechnungen.confirmationDeliveryState(confirmation.id);
    expect(state!.invoices.map((i) => i.id)).toEqual([erste.id, zweite.id]);
    expect(state!.lines.map((l) => [l.invoiced, l.invoicedInDrafts])).toEqual([
      [0, 10_000],
      [0, 4_000],
    ]);
  });

  it("eigene Auftragsnummer der Bestätigung geht als BT-14 in die Rechnung", async () => {
    const confirmation = await bestaetigung({ sellerOrderReference: "A-4711" });
    expect((await rechnungen.confirmationToInvoice(actor, confirmation.id, heute)).sellerOrderReference).toBe("A-4711");
  });

  it("Bestätigung in Fremdwährung: Rechnung in derselben Währung, ohne Skonto (wie quoteToInvoice seit 0472)", async () => {
    // Fremdwährung mit deutscher Umsatzsteuer nur bei Soll-Versteuerung (Abschn. 16.4 UStAE)
    await sql`update company set versteuerung = 'soll', skonto = '[{"days": 10, "percent": 200}]'`;
    const draft = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-10-01",
      validUntil: "2026-10-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      currency: "CHF",
      lines,
    } as never);
    const quote = await rechnungen.finalizeQuote(actor, draft.id);
    await rechnungen.setQuoteDecision(actor, quote.id, "angenommen");
    await sql`update quotes set decided_at = '2026-10-01T10:00:00+02:00' where id = ${quote.id}`;
    const { confirmation } = await confirmations.createOrderConfirmation(actor, { quoteId: quote.id }, "2026-10-02", { id: crypto.randomUUID() });
    expect(await rechnungen.confirmationToInvoice(actor, confirmation.id, heute)).toMatchObject({ currency: "CHF", skonto: [] });
  });

  it("Speichern im Editor behält den Bezug, eine Rechnung ohne Bestätigung nimmt ihn nicht an", async () => {
    const confirmation = await bestaetigung();
    const entwurf = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute);
    const { invoice, lines: rows } = (await rechnungen.getInvoice(entwurf.id))!;
    const input = rechnungen.draftInputOf(invoice, rows);
    await rechnungen.updateDraft(actor, entwurf.id, { ...input, lines: [{ ...input.lines[1]!, quantity: 1_000 }] });
    expect(await berechnet(confirmation.id)).toEqual({ final: {}, drafts: { 2: 1_000 } });

    const kopie = await rechnungen.createDraft(actor, { ...input, quoteId: null });
    expect((await zeilen(kopie.id)).map((z) => z[0])).toEqual([null, null]);
  });

  it("nur Geliefertes: festgeschriebene Lieferscheine, abzüglich schon berechnet", async () => {
    const confirmation = await bestaetigung();
    await expect(rechnungen.confirmationToInvoice(actor, confirmation.id, heute, { scope: "geliefert" })).rejects.toThrow(/nichts geliefert/);
    const note = await notes.createDeliveryNoteDraft(actor, confirmation.id, heute, { lines: [{ position: 1, quantity: 6_000 }] });
    await notes.finalizeDeliveryNote(actor, note.id);
    await rechnungen.confirmationToInvoice(actor, confirmation.id, heute, { quantities: [{ position: 1, quantity: 2_000 }] });
    const geliefert = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute, { scope: "geliefert" });
    expect(await zeilen(geliefert.id)).toEqual([[1, 4_000, 100_000]]);
  });

  it("festgeschrieben zählt als berechnet, storniert nicht mehr", async () => {
    const confirmation = await bestaetigung();
    const entwurf = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute, { quantities: [{ position: 2, quantity: 4_000 }] });
    await rechnungen.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand);
    expect(await berechnet(confirmation.id)).toEqual({ final: { 2: 4_000 }, drafts: {} });
    await rechnungen.cancelInvoice(actor, entwurf.id, heute);
    expect(await berechnet(confirmation.id)).toEqual({ final: {}, drafts: {} });
  });

  it("Positionen, Text je Position und feste Rabatte werden geprüft", async () => {
    const confirmation = await bestaetigung();
    await expect(rechnungen.confirmationToInvoice(actor, confirmation.id, heute, { quantities: [{ position: 3, quantity: 1_000 }] })).rejects.toThrow(
      "Position 3 gehört nicht zur Auftragsbestätigung.",
    );
    await expect(
      rechnungen.confirmationToInvoice(actor, confirmation.id, heute, {
        quantities: [{ position: 1, quantity: 1_000 }],
        lineDetails: [{ position: 2, detail: "SN 1" }],
      }),
    ).rejects.toThrow("Position 2 wird mit dieser Rechnung nicht berechnet.");
    const mitText = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute, {
      quantities: [{ position: 1, quantity: 1_000 }],
      lineDetails: [{ position: 1, detail: "SN 1" }],
    });
    expect((await sql`select detail from invoice_lines where invoice_id = ${mitText.id}`)[0]!.detail).toBe("SN 1");

    const fest = await bestaetigung({ discount: { kind: "betrag", value: 1_000 } });
    await expect(rechnungen.confirmationToInvoice(actor, fest.id, heute, { quantities: [{ position: 1, quantity: 1_000 }] })).rejects.toThrow(
      /festen Gesamtrabatt/,
    );
    expect((await rechnungen.confirmationToInvoice(actor, fest.id, heute)).discountAmount).toBe(1_000);
  });

  it("Ersatzrechnung nach Storno zählt weiter als berechnet, sonst rechnet die Bestätigung doppelt", async () => {
    const confirmation = await bestaetigung();
    const erste = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute, { quantities: [{ position: 2, quantity: 4_000 }] });
    await rechnungen.finalizeInvoice(actor, erste.id, kleinunternehmerStand);
    await rechnungen.cancelInvoice(actor, erste.id, heute);
    const ersatz = await rechnungen.copyInvoice(actor, erste.id, heute, { replacement: true });
    await rechnungen.finalizeInvoice(actor, ersatz.id, kleinunternehmerStand);
    // Der Ersatz berechnet dieselben 4 Montagesätze
    expect(await berechnet(confirmation.id)).toEqual({ final: { 2: 4_000 }, drafts: {} });
    const naechste = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute);
    expect((await zeilen(naechste.id)).map((z) => z[0])).toEqual([1]);
  });

  it("einfache Kopie einer Rechnung zur Bestätigung übernimmt den Bezug nicht", async () => {
    const confirmation = await bestaetigung();
    const erste = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute);
    const kopie = await rechnungen.copyInvoice(actor, erste.id, heute);
    expect(kopie.orderConfirmationId).toBeNull();
    expect((await zeilen(kopie.id)).map((z) => z[0])).toEqual([null, null]);
  });

  it("Rechnung aus Angebot storniert: Rechnung zur Bestätigung wieder möglich", async () => {
    const draft = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-10-01",
      validUntil: "2026-10-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      lines,
    } as never);
    const quote = await rechnungen.finalizeQuote(actor, draft.id);
    await rechnungen.setQuoteDecision(actor, quote.id, "angenommen");
    await sql`update quotes set decided_at = '2026-10-01T10:00:00+02:00' where id = ${quote.id}`;
    const { confirmation } = await confirmations.createOrderConfirmation(actor, { quoteId: quote.id }, "2026-10-02", { id: crypto.randomUUID() });
    const ausAngebot = await rechnungen.quoteToInvoice(actor, quote.id, heute);
    await rechnungen.finalizeInvoice(actor, ausAngebot.id, kleinunternehmerStand);
    await rechnungen.cancelInvoice(actor, ausAngebot.id, heute);
    const r = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute, { quantities: [{ position: 1, quantity: 1_000 }] });
    expect(r.orderConfirmationId).toBe(confirmation.id);
  });

  it("Lieferanschrift: ohne Angabe die der Bestätigung, mit Angabe die angegebene", async () => {
    const anschrift = { name: "Nordwerk Lager", strasse: "Kaiweg 9", plz: "20457", ort: "Hamburg", land: "DE" };
    const draft = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-10-01",
      validUntil: "2026-10-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      lines,
      deliveryAddress: anschrift,
    } as never);
    const quote = await rechnungen.finalizeQuote(actor, draft.id);
    await rechnungen.setQuoteDecision(actor, quote.id, "angenommen");
    await sql`update quotes set decided_at = '2026-10-01T10:00:00+02:00' where id = ${quote.id}`;
    const { confirmation } = await confirmations.createOrderConfirmation(actor, { quoteId: quote.id }, "2026-10-02", { id: crypto.randomUUID() });
    const ohne = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute, { quantities: [{ position: 1, quantity: 1_000 }] });
    expect(ohne.deliveryAddress).toMatchObject(anschrift);
    const andere = { name: "Baustelle Süd", strasse: "Feldweg 1", plz: "93047", ort: "Regensburg", land: "DE" };
    const mit = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute, {
      quantities: [{ position: 1, quantity: 1_000 }],
      deliveryAddress: andere,
    });
    expect(mit.deliveryAddress).toMatchObject(andere);
  });

  it("Rechnung zur Bestätigung storniert: Rechnung aus Angebot wieder möglich", async () => {
    const draft = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-10-01",
      validUntil: "2026-10-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      lines,
    } as never);
    const quote = await rechnungen.finalizeQuote(actor, draft.id);
    await rechnungen.setQuoteDecision(actor, quote.id, "angenommen");
    await sql`update quotes set decided_at = '2026-10-01T10:00:00+02:00' where id = ${quote.id}`;
    const { confirmation } = await confirmations.createOrderConfirmation(actor, { quoteId: quote.id }, "2026-10-02", { id: crypto.randomUUID() });
    const zurAb = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute, { quantities: [{ position: 1, quantity: 1_000 }] });
    await rechnungen.finalizeInvoice(actor, zurAb.id, kleinunternehmerStand);
    await rechnungen.cancelInvoice(actor, zurAb.id, heute);
    const ausAngebot = await rechnungen.quoteToInvoice(actor, quote.id, heute);
    expect(ausAngebot.quoteId).toBe(quote.id);
  });
});
