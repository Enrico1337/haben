import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/** „Nur Geliefertes berechnen“: Leistungszeitraum aus den Lieferdaten der Lieferscheine (#390) */
describe.skipIf(!testDatabaseUrl)("Nur Geliefertes berechnen (Postgres)", () => {
  let rechnungen: typeof import("./index.ts");
  let confirmations: typeof import("./order-confirmations.ts");
  let notes: typeof import("./delivery-notes.ts");
  let changes: typeof import("./delivery-note-changes.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const heute = "2026-10-05";
  let contactId: string;
  const lines = [{ description: "Steuergerät SG-200", quantity: 10_000, unit: "Stk." as const, unitPrice: 25_000, taxRate: 1900 as const }];

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    confirmations = await import("./order-confirmations.ts");
    notes = await import("./delivery-notes.ts");
    changes = await import("./delivery-note-changes.ts");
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

  type Herkunft = "REST" | "Haben";
  const extern = (herkunft: Herkunft, externalId: string) => (herkunft === "REST" ? { externalSource: "versand", externalId } : undefined);

  type Menge = { position: number; quantity: number };

  async function liefern(confirmationId: string, deliveryDate: string, quantity: number | Menge[], herkunft: Herkunft = "Haben") {
    const input = { deliveryDate, lines: typeof quantity === "number" ? [{ position: 1, quantity }] : quantity };
    const note = await notes.createDeliveryNoteDraft(actor, confirmationId, heute, input, extern(herkunft, deliveryDate));
    return (await notes.finalizeDeliveryNote(actor, note.id)).id;
  }

  async function korrigieren(noteId: string, deliveryDate: string, quantity: number | Menge[]) {
    const { id } = await changes.correctDeliveryNote(actor, noteId, heute);
    await notes.updateDeliveryNoteDraft(actor, id, {
      issueDate: heute,
      deliveryDate,
      note: "",
      lines: typeof quantity === "number" ? [{ position: 1, quantity }] : quantity,
    });
    await notes.finalizeDeliveryNote(actor, id);
  }

  async function berechnen(confirmationId: string, options: Parameters<typeof rechnungen.confirmationToInvoice>[3] = { scope: "geliefert" }) {
    const { id, serviceFrom, serviceTo } = await rechnungen.confirmationToInvoice(actor, confirmationId, heute, options);
    return { id, zeitraum: [serviceFrom, serviceTo] };
  }
  const tag = (date: string) => [date, date];

  it("nennt die Lieferdaten der berechneten Lieferungen, nicht den Zeitraum der Bestätigung", async () => {
    const { id } = await bestaetigung({ serviceFrom: "2026-12-01", serviceTo: "2026-12-31" });
    await liefern(id, "2026-09-15", 2_000);
    await liefern(id, "2026-08-10", 3_000);
    // Ein stornierter Lieferschein zählt weder bei der Menge noch beim Datum
    await changes.cancelDeliveryNote(actor, await liefern(id, "2026-07-01", 1_000), heute);
    expect((await berechnen(id)).zeitraum).toEqual(["2026-08-10", "2026-09-15"]);

    // Die nächste Rechnung nennt nur die neue Lieferung
    await liefern(id, "2026-10-04", 1_000);
    expect((await berechnen(id)).zeitraum).toEqual(tag("2026-10-04"));

    // „Rechnung erstellen“ über den Rest behält den Zeitraum der Bestätigung
    expect((await berechnen(id, {})).zeitraum).toEqual(["2026-12-01", "2026-12-31"]);
  });

  it("Storno, gelöschter Entwurf und nachgetragene Lieferung verschieben keine andere Lieferung", async () => {
    const { id } = await bestaetigung();
    await liefern(id, "2026-09-15", 2_000);
    const erste = await berechnen(id);
    expect(erste.zeitraum).toEqual(tag("2026-09-15"));
    await rechnungen.finalizeInvoice(actor, erste.id, kleinunternehmerStand);

    // Nachgetragen: Der September steht schon auf der festgeschriebenen Rechnung
    await liefern(id, "2026-08-10", 3_000);
    const zweite = await berechnen(id);
    expect(zweite.zeitraum).toEqual(tag("2026-08-10"));

    await rechnungen.cancelInvoice(actor, erste.id, heute);
    expect((await berechnen(id)).zeitraum).toEqual(tag("2026-09-15"));

    await rechnungen.deleteDraft(actor, zweite.id);
    expect((await berechnen(id)).zeitraum).toEqual(tag("2026-08-10"));
  });

  it("eine Rechnung ohne Leistungszeitraum steht für ihr Rechnungsdatum", async () => {
    const { id } = await bestaetigung();
    await liefern(id, heute, 3_000);
    await berechnen(id, { quantities: [{ position: 1, quantity: 3_000 }] });
    await liefern(id, "2026-08-10", 3_000);
    expect((await berechnen(id)).zeitraum).toEqual(tag("2026-08-10"));
  });

  // Über die REST-API (externe Referenz) entsteht die Rechnung oft beim Versand, festgeschrieben wird der Lieferschein erst
  // danach in Haben: Die Reihenfolge sagt dann nichts, es zählt das Datum
  it.each<{ rechnung: Herkunft; lieferschein: Herkunft }>([
    { rechnung: "REST", lieferschein: "REST" },
    { rechnung: "REST", lieferschein: "Haben" },
    { rechnung: "Haben", lieferschein: "REST" },
  ])("Rechnung aus $rechnung vor dem Lieferschein aus $lieferschein: es zählt das Datum", async ({ rechnung, lieferschein }) => {
    const { id } = await bestaetigung();
    await liefern(id, "2026-08-10", 3_000, lieferschein);
    const reference = extern(rechnung, "bestellung-1");
    await berechnen(id, { quantities: [{ position: 1, quantity: 3_000 }], ...(reference ? { reference } : {}) });
    await liefern(id, heute, 3_000, lieferschein);
    expect((await berechnen(id)).zeitraum).toEqual(tag("2026-08-10"));
  });

  describe("nach einer Rechnung über mehrere Monate wird eine Lieferung nachgetragen", () => {
    async function dreiMonateBerechnet() {
      const { id } = await bestaetigung();
      await liefern(id, "2026-08-01", 1_000);
      await liefern(id, "2026-09-10", 1_000);
      const letzter = await liefern(id, "2026-10-04", 1_000);
      const rechnung = await berechnen(id);
      expect(rechnung.zeitraum).toEqual(["2026-08-01", "2026-10-04"]);
      await rechnungen.finalizeInvoice(actor, rechnung.id, kleinunternehmerStand);
      return { id, letzter, rechnungId: rechnung.id };
    }

    it("sie ist noch nicht berechnet", async () => {
      const { id } = await dreiMonateBerechnet();
      await liefern(id, "2026-08-20", 1_000);
      expect((await berechnen(id)).zeitraum).toEqual(tag("2026-08-20"));
    });

    it("auch wenn davor ein berechneter Lieferschein korrigiert ist", async () => {
      const { id, letzter } = await dreiMonateBerechnet();
      await korrigieren(letzter, "2026-10-04", 1_000);
      await liefern(id, "2026-08-20", 1_000);
      expect((await berechnen(id)).zeitraum).toEqual(tag("2026-08-20"));
    });

    it("auch wenn danach eine Ersatzrechnung an die Stelle der Rechnung tritt", async () => {
      const { id, rechnungId } = await dreiMonateBerechnet();
      await liefern(id, "2026-08-20", 1_000);
      await rechnungen.cancelInvoice(actor, rechnungId, heute);
      await rechnungen.copyInvoice(actor, rechnungId, heute, { replacement: true });
      expect((await berechnen(id)).zeitraum).toEqual(tag("2026-08-20"));
    });
  });

  it("ein in den nächsten Monat korrigiertes Lieferdatum gibt die berechnete Lieferung nicht wieder frei", async () => {
    const { id } = await bestaetigung({ serviceFrom: "2026-08-31", serviceTo: "2026-08-31" });
    const august = await liefern(id, "2026-08-31", 3_000);
    await liefern(id, "2026-10-04", 3_000);
    await berechnen(id, { quantities: [{ position: 1, quantity: 3_000 }] });
    await korrigieren(august, "2026-09-01", 3_000);
    expect((await berechnen(id)).zeitraum).toEqual(tag("2026-10-04"));
  });

  it("nach der Korrektur eines berechneten Lieferdatums bleibt eine nachgetragene Lieferung offen", async () => {
    const { id } = await bestaetigung();
    await liefern(id, "2026-07-10", 1_000);
    const august = await liefern(id, "2026-08-20", 1_000);
    expect((await berechnen(id)).zeitraum).toEqual(["2026-07-10", "2026-08-20"]);
    await korrigieren(august, "2026-09-01", 1_000);
    await liefern(id, "2026-07-14", 1_000);
    expect((await berechnen(id)).zeitraum).toEqual(tag("2026-07-14"));
  });

  it("eine Ersatzrechnung ohne Leistungszeitraum steht für das Datum der ersetzten", async () => {
    const { id } = await bestaetigung();
    const september = "2026-09-10";
    await liefern(id, september, 3_000);
    const { id: rechnungId } = await rechnungen.confirmationToInvoice(actor, id, september, { quantities: [{ position: 1, quantity: 3_000 }] });
    await rechnungen.finalizeInvoice(actor, rechnungId, kleinunternehmerStand);
    await rechnungen.cancelInvoice(actor, rechnungId, heute);
    await rechnungen.copyInvoice(actor, rechnungId, heute, { replacement: true });
    await liefern(id, "2026-10-04", 3_000);
    expect((await berechnen(id)).zeitraum).toEqual(tag("2026-10-04"));
  });

  it("eine bei der Korrektur ergänzte Position erbt das frühere Lieferdatum nicht", async () => {
    const zweiPositionen = [...lines, { ...lines[0]!, description: "Kabelsatz KS-10" }];
    const { id } = await bestaetigung({ lines: zweiPositionen, serviceFrom: "2026-09-01", serviceTo: "2026-09-30" });
    const korrigiert = await liefern(id, "2026-09-05", 1_000);
    await liefern(id, "2026-09-10", [{ position: 2, quantity: 1_000 }]);
    await berechnen(id, { quantities: [{ position: 2, quantity: 1_000 }] });
    await korrigieren(korrigiert, "2026-06-10", [
      { position: 1, quantity: 1_000 },
      { position: 2, quantity: 1_000 },
    ]);
    expect((await berechnen(id)).zeitraum).toEqual(tag("2026-06-10"));
  });

  it("berechnet höchstens die bestätigte Menge", async () => {
    const { id } = await bestaetigung();
    await liefern(id, "2026-08-10", 8_000);
    await liefern(id, "2026-09-15", 5_000);
    const rechnung = await berechnen(id);
    expect(rechnung.zeitraum).toEqual(["2026-08-10", "2026-09-15"]);
    expect((await sql`select quantity::int as quantity from invoice_lines where invoice_id = ${rechnung.id}`).map((r) => r.quantity)).toEqual([10_000]);
  });
});
