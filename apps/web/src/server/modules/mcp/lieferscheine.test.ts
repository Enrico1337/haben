import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Werkzeuge lieferscheine und lieferschein (#2479) */
describe.skipIf(!testDatabaseUrl)("MCP: Lieferscheine lesen (Postgres)", () => {
  let werkzeuge: typeof import("./lieferscheine.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const link = (path: string) => `https://haben.example${path}`;

  beforeAll(async () => {
    sql = await setupTestDb();
    werkzeuge = await import("./lieferscheine.ts");
    rechnungen = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate delivery_notes, delivery_note_drafts, order_confirmations, contact_versions, contacts, company, order_confirmation_number_counters, delivery_note_number_counters cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'DE89370400440532013000')`;
  });

  it("listet festgeschriebene Lieferscheine und zeigt einen Entwurf mit offener Menge", async () => {
    const contact = await contacts.createContact(actor, {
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
    const input = rechnungen.directConfirmationSchema.parse({
      contactId: contact.id,
      issueDate: "2026-10-02",
      lines: [{ description: "Steuergerät SG-200", quantity: 10_000, unit: "Stk.", unitPrice: 25_000, taxRate: 1900 }],
    });
    const { confirmation } = await rechnungen.createOrderConfirmation(actor, input, "2026-10-02", { id: crypto.randomUUID() });
    const erster = await rechnungen.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await rechnungen.updateDeliveryNoteDraft(actor, erster.id, {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      note: "",
      lines: [{ position: 1, quantity: 6_000 }],
    });
    await rechnungen.finalizeDeliveryNote(actor, erster.id);
    const entwurf = await rechnungen.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-06");
    await rechnungen.updateDeliveryNoteDraft(actor, entwurf.id, {
      issueDate: "2026-10-06",
      deliveryDate: "2026-10-06",
      note: "",
      lines: [{ position: 1, quantity: 5_000 }],
    });

    // Entwürfe stehen nicht in der Liste
    expect(await werkzeuge.lieferscheine({ suche: "nordwerk", limit: 20, offset: 0 }, link)).toEqual({
      anzahl: 1,
      total: 1,
      limit: 20,
      offset: 0,
      lieferscheine: [
        {
          nummer: "LS-2026-001",
          datum: "2026-10-05",
          lieferdatum: "2026-10-05",
          kunde: "Nordwerk Software GmbH",
          auftragsbestaetigung: "AB-2026-001",
          rechnung: null,
          storniert: null,
          ersetztDurch: null,
          link: `https://haben.example/lieferscheine/${erster.id}`,
        },
      ],
    });
    expect((await werkzeuge.lieferscheine({ jahr: 2025, limit: 20, offset: 0 }, link)).anzahl).toBe(0);
    expect(await werkzeuge.lieferschein({ id: entwurf.id }, link)).toMatchObject({
      status: "entwurf",
      auftragsbestaetigung: "AB-2026-001",
      storniert: null,
      ersetztDurch: null,
      ersetzt: null,
      positionen: [{ position: 1, bezeichnung: "Steuergerät SG-200", menge: "5 Stk.", bestellt: "10", geliefert: "6" }],
      mehrAlsOffen: [{ position: 1, menge: "5", offen: "4" }],
    });
    await expect(werkzeuge.lieferschein({ id: crypto.randomUUID() }, link)).rejects.toThrow(/nicht gefunden/);

    // Storno (#2711): der Lieferschein bleibt lesbar und nennt den Tag
    await rechnungen.cancelDeliveryNote(actor, erster.id, "2026-10-10");
    expect((await werkzeuge.lieferscheine({ jahr: 2026, limit: 20, offset: 0 }, link)).lieferscheine).toEqual([
      expect.objectContaining({ nummer: "LS-2026-001", storniert: "2026-10-10", ersetztDurch: null }),
    ]);
    expect(await werkzeuge.lieferschein({ id: erster.id }, link)).toMatchObject({ storniert: "2026-10-10", ersetztDurch: null, ersetzt: null });
  });

  it("zeigt einen freien Lieferschein ohne Auftragsbestätigung (#390)", async () => {
    const { id } = await rechnungen.createFreeDeliveryNoteDraft("test-user", "2026-10-05");
    await rechnungen.updateFreeDeliveryNoteDraft("test-user", id, {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      note: "",
      deliveryAddress: null,
      contactId: null,
      recipient: { name: "Messebau Nord GmbH", strasse: "Halle 4", plz: "30521", ort: "Hannover", land: "DE" },
      lines: [{ description: "Leihgerät", quantity: 2_000, unit: "Stk." }],
    });
    await rechnungen.finalizeDeliveryNote("test-user", id);
    expect(await werkzeuge.lieferschein({ id }, link)).toMatchObject({
      nummer: "LS-2026-001",
      kunde: "Messebau Nord GmbH",
      auftragsbestaetigung: null,
      rechnung: null,
      positionen: [{ position: 1, bezeichnung: "Leihgerät", menge: "2 Stk." }],
    });
    expect((await werkzeuge.lieferscheine({ limit: 50, offset: 0 }, link)).lieferscheine).toMatchObject([
      { nummer: "LS-2026-001", kunde: "Messebau Nord GmbH" },
    ]);
  });

  it("nennt beim Ersatz den Vorgänger und beim Alten den Ersatz", async () => {
    const contact = await contacts.createContact(actor, {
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
    const { confirmation } = await rechnungen.createOrderConfirmation(
      actor,
      rechnungen.directConfirmationSchema.parse({
        contactId: contact.id,
        issueDate: "2026-10-02",
        lines: [{ description: "Steuergerät SG-200", quantity: 10_000, unit: "Stk.", unitPrice: 25_000, taxRate: 1900 }],
      }),
      "2026-10-02",
      { id: crypto.randomUUID() },
    );
    const first = await rechnungen.createDeliveryNoteDraft(actor, confirmation.id, "2026-10-05");
    await rechnungen.updateDeliveryNoteDraft(actor, first.id, {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      note: "",
      lines: [{ position: 1, quantity: 6_000 }],
    });
    await rechnungen.finalizeDeliveryNote(actor, first.id);
    const correction = await rechnungen.correctDeliveryNote(actor, first.id, "2026-10-06");
    await rechnungen.updateDeliveryNoteDraft(actor, correction.id, {
      issueDate: "2026-10-06",
      deliveryDate: "2026-10-05",
      note: "",
      lines: [{ position: 1, quantity: 5_000 }],
    });
    await rechnungen.finalizeDeliveryNote(actor, correction.id);

    expect((await werkzeuge.lieferscheine({ jahr: 2026, limit: 20, offset: 0 }, link)).lieferscheine).toEqual([
      expect.objectContaining({ nummer: "LS-2026-002", ersetztDurch: null }),
      expect.objectContaining({ nummer: "LS-2026-001", ersetztDurch: "LS-2026-002" }),
    ]);
    expect(await werkzeuge.lieferschein({ id: first.id }, link)).toMatchObject({ ersetztDurch: "LS-2026-002", ersetzt: null });
    expect(await werkzeuge.lieferschein({ id: correction.id }, link)).toMatchObject({ ersetztDurch: null, ersetzt: "LS-2026-001" });
  });
});
