import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/**
 * Ein Angebot rechnet auf einem Weg ab (#2828): am Angebot oder über eine seiner Auftragsbestätigungen. Die Sperre greift beim
 * Anlegen und beim Festschreiben, auch für Ersatzrechnung, Abschlag von Hand und ältere Entwürfe.
 */
describe.skipIf(!testDatabaseUrl)("Rechnung zur Auftragsbestätigung: keine Doppelabrechnung (Postgres)", () => {
  let rechnungen: typeof import("./index.ts");
  let confirmations: typeof import("./order-confirmations.ts");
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

  async function angenommen() {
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
    return { quote, confirmation };
  }

  async function festschreiben(entwurf: Promise<{ id: string }>) {
    const { number, status, net, gross } = await rechnungen.finalizeInvoice(actor, (await entwurf).id, kleinunternehmerStand);
    return { number, status, net, gross };
  }

  it.each(["Angebot", "Bestätigung"])("Doppelabrechnung: nach Wechsel des Abrechnungswegs kein Ersatz für die Rechnung aus %s", async (weg) => {
    const { quote, confirmation } = await angenommen();
    const angebot = () => rechnungen.quoteToInvoice(actor, quote.id, heute);
    const bestaetigt = () => rechnungen.confirmationToInvoice(actor, confirmation.id, heute);
    const [zuerst, danach] = weg === "Angebot" ? ([angebot, bestaetigt] as const) : ([bestaetigt, angebot] as const);
    const original = await zuerst();
    await rechnungen.finalizeInvoice(actor, original.id, kleinunternehmerStand);
    await rechnungen.cancelInvoice(actor, original.id, heute);
    expect(await festschreiben(danach())).toMatchObject({ status: "final", net: 262_600 });
    const ersatz = rechnungen.copyInvoice(actor, original.id, heute, { replacement: true });
    await expect(festschreiben(ersatz)).rejects.toThrow(/Angebot|Auftragsbestätigung/);
  });

  it("Doppelabrechnung: nach vollständiger Rechnung zur Bestätigung kein manueller Abschlag am Angebot", async () => {
    const { quote, confirmation } = await angenommen();
    expect(await festschreiben(rechnungen.confirmationToInvoice(actor, confirmation.id, heute))).toMatchObject({ status: "final", net: 262_600 });
    const abschlag = rechnungen.draftSchema.parse({
      contactId,
      quoteId: quote.id,
      variant: "abschlag",
      advanceType: "anzahlung",
      issueDate: heute,
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Abschlag", quantity: 1000, unit: "Stk.", unitPrice: 12_500, taxRate: 1900 }],
    });
    await expect(festschreiben(rechnungen.createDraft(actor, abschlag))).rejects.toThrow(/Angebot|Auftragsbestätigung/);
  });

  it("am Angebot: erst die Bestätigung abgerechnet sperrt Rechnung aus Angebot, und umgekehrt", async () => {
    const a = await angenommen();
    await rechnungen.confirmationToInvoice(actor, a.confirmation.id, heute, { quantities: [{ position: 1, quantity: 1_000 }] });
    await expect(rechnungen.quoteToInvoice(actor, a.quote.id, heute)).rejects.toThrow(
      /Zur Auftragsbestätigung AB-2026-001 gibt es schon einen Rechnungsentwurf/,
    );
    // Die Angebotsseite zeigt denselben Grund statt der Knöpfe
    expect(await rechnungen.confirmationInvoiceOfQuote(a.quote.id)).toMatch(/^Zur Auftragsbestätigung AB-2026-001 gibt es schon/);
    expect(await rechnungen.quoteBilledProblem(a.quote.id)).toBeNull();

    const b = await angenommen();
    await rechnungen.quoteToInvoice(actor, b.quote.id, heute);
    await expect(rechnungen.confirmationToInvoice(actor, b.confirmation.id, heute)).rejects.toThrow(/schon am Angebot abgerechnet/);
    // Die Karte an der Bestätigung zeigt denselben Grund statt des Knopfs
    expect(await rechnungen.quoteBilledProblem(b.quote.id)).toMatch(/schon am Angebot abgerechnet/);
  });

  const abschlagAmAngebot = (quoteId: string) =>
    rechnungen.createDraft(
      actor,
      rechnungen.draftSchema.parse({
        contactId,
        quoteId,
        variant: "abschlag",
        advanceType: "anzahlung",
        issueDate: heute,
        serviceFrom: null,
        serviceTo: null,
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        lines: [{ description: "Abschlag", quantity: 1000, unit: "Stk.", unitPrice: 12_500, taxRate: 1900 }],
      }),
    );

  it("Doppelabrechnung: gleichzeitig Rechnung zur Bestätigung und Abschlag am Angebot festschreiben, nur eine gelingt", async () => {
    const { quote, confirmation } = await angenommen();
    const ab = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute);
    const abschlag = await abschlagAmAngebot(quote.id);
    const r = await Promise.allSettled([
      rechnungen.finalizeInvoice(actor, ab.id, kleinunternehmerStand),
      rechnungen.finalizeInvoice(actor, abschlag.id, kleinunternehmerStand),
    ]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("Doppelabrechnung: stornierter Abschlag am Angebot sperrt Teilrechnungen zur Bestätigung nicht", async () => {
    const { quote, confirmation } = await angenommen();
    const abschlag = await abschlagAmAngebot(quote.id);
    await rechnungen.finalizeInvoice(actor, abschlag.id, kleinunternehmerStand);
    await rechnungen.cancelInvoice(actor, abschlag.id, heute);
    expect(
      await festschreiben(rechnungen.confirmationToInvoice(actor, confirmation.id, heute, { quantities: [{ position: 1, quantity: 1_000 }] })),
    ).toMatchObject({ status: "final" });
    expect(await festschreiben(rechnungen.confirmationToInvoice(actor, confirmation.id, heute))).toMatchObject({ status: "final" });
  });

  it("Doppelabrechnung: ältere Rechnung ohne quote_id, nur über quotes.invoice_id, sperrt die Rechnung zur Bestätigung", async () => {
    const { quote, confirmation } = await angenommen();
    const ab = await rechnungen.confirmationToInvoice(actor, confirmation.id, heute);
    const alt = await rechnungen.quoteToInvoice(actor, (await angenommen()).quote.id, heute);
    await rechnungen.finalizeInvoice(actor, alt.id, kleinunternehmerStand);
    await sql`update quotes set invoice_id = ${alt.id} where id = ${quote.id}`;
    await expect(festschreiben(Promise.resolve(ab))).rejects.toThrow(/schon am Angebot abgerechnet/);
  });

  // Eine zweite Bestätigung zum selben Angebot ist eine neue Fassung derselben Bestellung (eine Bestätigung lässt sich weder
  // ändern noch stornieren): Abgerechnet wird über eine von beiden, sonst wäre die Bestellung doppelt berechnet
  it("zwei Bestätigungen zum selben Angebot: abgerechnet wird über eine, nach Storno über die andere", async () => {
    const { quote, confirmation } = await angenommen();
    const { confirmation: zweite } = await confirmations.createOrderConfirmation(actor, { quoteId: quote.id }, "2026-10-03", { id: crypto.randomUUID() });
    const teil = rechnungen.confirmationToInvoice(actor, confirmation.id, heute, { quantities: [{ position: 1, quantity: 1_000 }] });
    const erste = await festschreiben(teil);
    await expect(rechnungen.confirmationToInvoice(actor, zweite.id, heute)).rejects.toThrow(/Zur Auftragsbestätigung AB-2026-001 gibt es schon Rechnung/);
    // Teilrechnungen zur ersten gehen weiter
    expect(await festschreiben(rechnungen.confirmationToInvoice(actor, confirmation.id, heute))).toMatchObject({ status: "final" });
    // Nach dem Storno aller Rechnungen zur ersten geht es über die zweite
    const ersteIds = (await sql`select id from invoices where order_confirmation_id = ${confirmation.id} and kind = 'rechnung'`).map((r) => r.id as string);
    for (const id of ersteIds) await rechnungen.cancelInvoice(actor, id, heute);
    expect(await festschreiben(rechnungen.confirmationToInvoice(actor, zweite.id, heute))).toMatchObject({ status: "final", net: 262_600 });
    // Eine Ersatzrechnung zur ersten schreibt sich dann nicht mehr fest: Die Prüfung beim Festschreiben sieht die zweite
    const [ersatzZu] = ersteIds;
    await expect(festschreiben(rechnungen.copyInvoice(actor, ersatzZu!, heute, { replacement: true }))).rejects.toThrow(
      /über die Auftragsbestätigung AB-2026-002 abgerechnet/,
    );
    expect(erste.status).toBe("final");
  });
});
