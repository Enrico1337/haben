import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Lieferscheine über die REST-API (#2433) */
describe.skipIf(!testDatabaseUrl)("REST-API für Lieferscheine (Postgres)", () => {
  const actor = "lieferschein-test";
  let sql: postgres.Sql;
  let contactId: string;
  let writer: string;
  let reader: string;
  let api: typeof import("./index.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    api = await import("./index.ts");
    rechnungen = await import("../rechnungen/index.ts");
    const { createContact } = await import("../stammdaten/index.ts");
    const { CONTACT_DEFAULTS } = await import("./contacts-schemas.ts");
    const { createMcpToken, setMcpEnabled } = await import("../mcp/index.ts");
    await sql`insert into "user"(id, name, email, role) values (${actor}, 'Testkonto', 'konto@example.test', 'inhaber')`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, bank)
      values (1, 'Lieferung Alpha', 'Prüfweg 1', '00001', 'Testort', 'firma@example.test', '123/456/78901', 'BY',
              'DE36000000000000000000', 'TESTDE00XXX', 'Testbank')`;
    contactId = (await createContact(actor, { ...CONTACT_DEFAULTS, name: "Lieferung Beta", strasse: "Prüfweg 2", plz: "00002", ort: "Testort" })).id;
    await setMcpEnabled(actor, true);
    const token = async (scope: import("../mcp/index.ts").TokenScope) =>
      (await createMcpToken({ name: scope, days: 30, scopes: [scope] }, new Date(), actor)).token;
    writer = await token("lieferscheine:entwuerfe");
    reader = await token("lieferscheine:lesen");
  }, 30_000);

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate delivery_notes, delivery_note_drafts, order_confirmations, journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, quote_lines, quotes, quote_number_counters, order_confirmation_number_counters, delivery_note_number_counters cascade`;
  });

  afterAll(async () => {
    await sql?.end();
  });

  function call(method: string, route: string, body?: unknown, token = writer) {
    return api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${route}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  /** Bestätigung über 20 Stück Bausatz und 1 Handbuch */
  async function bestaetigung() {
    const input = rechnungen.directConfirmationSchema.parse({
      contactId,
      issueDate: "2026-10-02",
      lines: [
        { description: "Bausatz Alpha", quantity: 20_000, unit: "Stk.", unitPrice: 2500, taxRate: 1900, detail: "Farbe Grün" },
        { description: "Handbuch", quantity: 1_000, unit: "Stk.", unitPrice: 500, taxRate: 1900 },
      ],
    });
    return (await rechnungen.createOrderConfirmation(actor, input, "2026-10-02", { id: crypto.randomUUID() })).confirmation;
  }

  const stand = async (id: string) => {
    const response = await call("GET", `/auftragsbestaetigungen/${id}`, undefined, await auftragsLeser());
    expect(response.status).toBe(200);
    return response.json();
  };
  let abLeser: string | undefined;
  async function auftragsLeser() {
    const { createMcpToken } = await import("../mcp/index.ts");
    abLeser ??= (await createMcpToken({ name: "ab", days: 30, scopes: ["auftragsbestaetigungen:lesen"] }, new Date(), actor)).token;
    return abLeser;
  }

  it("liest einen freien Lieferschein ohne Auftragsbestätigung (#390): Bestätigung null, Kunde aus dem Empfänger", async () => {
    const { id } = await rechnungen.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    await rechnungen.updateFreeDeliveryNoteDraft(actor, id, {
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      note: "",
      deliveryAddress: null,
      contactId: null,
      recipient: { name: "Lieferung Gamma", strasse: "Prüfweg 3", plz: "00003", ort: "Testort", land: "DE" },
      lines: [{ description: "Leihgerät", quantity: 1_000, unit: "Stk.", detail: "Seriennummer 4711" }],
    });
    const entwurf = await call("GET", `/lieferscheine/${id}`, undefined, reader);
    expect(entwurf.status).toBe(200);
    expect(await entwurf.json()).toMatchObject({
      status: "draft",
      orderConfirmationId: null,
      orderConfirmationNumber: null,
      customer: "Lieferung Gamma",
      lines: [{ position: 1, description: "Leihgerät", unit: "Stk.", quantity: 1_000, detail: "Seriennummer 4711" }],
      warnings: [],
    });
    await rechnungen.finalizeDeliveryNote(actor, id);
    expect(await (await call("GET", `/lieferscheine/${id}`, undefined, reader)).json()).toMatchObject({
      status: "final",
      number: "LS-2026-001",
      orderConfirmationId: null,
      customer: "Lieferung Gamma",
      lines: [{ position: 1, detail: "Seriennummer 4711" }],
    });
  });

  it("Lieferschein aus der Rechnung (#390): invoiceId und invoiceNumber, Bestätigung null", async () => {
    const { kleinunternehmerStand } = await import("../auswertungen/test-umsatz-stand.ts");
    const draft = await rechnungen.createDraft(actor, {
      contactId,
      issueDate: "2026-10-02",
      serviceFrom: "2026-10-02",
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Bausatz Alpha", quantity: 2_000, unit: "Stk.", unitPrice: 2500, taxRate: 1900, heading: "Lieferung", subtotalAfter: true }],
    });
    const invoice = await rechnungen.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    const { id } = await rechnungen.createInvoiceDeliveryNoteDraft(actor, invoice.id, "2026-10-05");
    const erwartet = { orderConfirmationId: null, orderConfirmationNumber: null, invoiceId: invoice.id, invoiceNumber: invoice.number };
    expect(await (await call("GET", `/lieferscheine/${id}`, undefined, reader)).json()).toMatchObject({ status: "draft", ...erwartet });
    // PATCH ohne lines behält die Positionen samt Gliederung aus der Rechnung
    const vorher = await sql`select lines from delivery_note_drafts where id = ${id}`;
    expect((await call("PATCH", `/lieferscheine/${id}`, { note: "Teillieferung" })).status).toBe(200);
    expect(await sql`select lines from delivery_note_drafts where id = ${id}`).toEqual(vorher);
    expect(vorher[0]!.lines).toMatchObject([{ heading: "Lieferung", subtotalAfter: true }]);
    await rechnungen.finalizeDeliveryNote(actor, id);
    expect(await (await call("GET", `/lieferscheine/${id}`, undefined, reader)).json()).toMatchObject({ status: "final", ...erwartet });
  });

  const leihgeraet = { description: "Messgerät MX-3", itemNumber: "MX-3", detail: "Leihgerät, Rückgabe bis 30.10.", quantity: 1_000, unit: "Stk." };
  const gamma = { name: "Lieferung Gamma", strasse: "Prüfweg 3", plz: "00003", ort: "Testort", land: "DE" };

  it("legt einen Lieferschein ohne Auftragsbestätigung an (#390): Empfänger, eigene Positionen, externe Referenz", async () => {
    const neu = { recipient: gamma, lines: [leihgeraet], issueDate: "2026-10-05", externalSource: "lager", externalId: "paket-7" };
    const response = await call("POST", "/lieferscheine", neu);
    expect(response.status).toBe(201);
    const note = await response.json();
    expect(note).toMatchObject({
      status: "draft",
      orderConfirmationId: null,
      invoiceId: null,
      contactId: null,
      recipient: { ...gamma, adresszusatz: "" },
      customer: "Lieferung Gamma",
      issueDate: "2026-10-05",
      deliveryDate: "2026-10-05",
      deliveryAddress: null,
      lines: [{ position: 1, description: "Messgerät MX-3", itemNumber: "MX-3", detail: "Leihgerät, Rückgabe bis 30.10.", quantity: 1_000, unit: "Stk." }],
      warnings: [],
    });
    expect(response.headers.get("Location")).toBe(`/api/v1/lieferscheine/${note.id}`);
    // Dieselbe Referenz liefert den vorhandenen, unverändert
    const wieder = await call("POST", "/lieferscheine", { ...neu, lines: [{ ...leihgeraet, quantity: 2_000 }] });
    expect(wieder.status).toBe(200);
    expect(await wieder.json()).toMatchObject({ id: note.id, lines: [{ quantity: 1_000 }] });
  });

  it("ändert einen freien Entwurf (#390): nur die genannten Felder, Kontakt ersetzt Empfänger; festgeschrieben 409", async () => {
    const { id } = await (await call("POST", "/lieferscheine", { recipient: gamma, lines: [leihgeraet] })).json();
    const hinweis = await call("PATCH", `/lieferscheine/${id}`, { note: "Bitte zurückschicken" });
    expect(hinweis.status).toBe(200);
    expect(await hinweis.json()).toMatchObject({
      note: "Bitte zurückschicken",
      recipient: { name: "Lieferung Gamma" },
      lines: [{ itemNumber: "MX-3", detail: leihgeraet.detail }],
    });
    const kunde = await call("PATCH", `/lieferscheine/${id}`, { contactId, lines: [{ description: "Netzteil", quantity: 2_000, unit: "Stk." }] });
    expect(await kunde.json()).toMatchObject({
      contactId,
      recipient: null,
      customer: "Lieferung Beta",
      lines: [{ position: 1, description: "Netzteil", itemNumber: "", detail: "" }],
    });
    await rechnungen.finalizeDeliveryNote(actor, id);
    expect((await call("PATCH", `/lieferscheine/${id}`, { note: "Zu spät" })).status).toBe(409);
  });

  it("422 ohne Auftragsbestätigung: Empfänger, Positionen, Menge, Einheit und Kontakt geprüft; Felder der Arten nicht vermischt", async () => {
    const issues = async (body: unknown) => {
      const response = await call("POST", "/lieferscheine", body);
      expect(response.status).toBe(422);
      return ((await response.json()).error.issues as { path: string }[]).map((i) => i.path);
    };
    expect(await issues({ lines: [leihgeraet] })).toEqual(["contactId"]);
    expect(await issues({ contactId, recipient: gamma, lines: [leihgeraet] })).toEqual(["contactId"]);
    expect(await issues({ contactId })).toEqual(["lines"]);
    expect(await issues({ contactId, lines: [{ position: 1, quantity: 1_000 }] })).toEqual(["lines.0.position", "lines.0.description", "lines.0.unit"]);
    expect(await issues({ contactId, lines: [leihgeraet, { ...leihgeraet, quantity: 0 }] })).toEqual(["lines.1.quantity"]);
    expect(await issues({ contactId: crypto.randomUUID(), lines: [leihgeraet] })).toEqual(["contactId"]);
    const einheit = await call("POST", "/lieferscheine", { contactId, lines: [leihgeraet, { ...leihgeraet, unit: "Fass" }] });
    expect(einheit.status).toBe(422);
    expect((await einheit.json()).error).toMatchObject({
      message: expect.stringMatching(/Einheit „Fass“ gibt es nicht/),
      issues: [{ path: "lines.1.unit" }],
    });
    const ab = await bestaetigung();
    expect(await issues({ orderConfirmationId: ab.id, contactId, lines: [{ position: 1, quantity: 1_000, unit: "Stk." }] })).toEqual(["contactId"]);
    expect(await issues({ orderConfirmationId: ab.id, lines: [{ position: 1, quantity: 1_000, unit: "Stk." }] })).toEqual(["lines.0.unit"]);
    expect(await sql`select count(*)::int as n from delivery_note_drafts`).toEqual([{ n: 0 }]);
  });

  it("PATCH eines freien Entwurfs: recipient ersetzt den Kontakt, beide zugleich 400, position, Einheit und Menge 0 422 (#390)", async () => {
    const { id } = await (await call("POST", "/lieferscheine", { contactId, lines: [leihgeraet] })).json();
    const response = await call("PATCH", `/lieferscheine/${id}`, { recipient: gamma });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ contactId: null, recipient: { name: "Lieferung Gamma" }, customer: "Lieferung Gamma" });
    const beide = await call("PATCH", `/lieferscheine/${id}`, { contactId, recipient: gamma });
    expect(beide.status).toBe(400);
    expect((await beide.json()).error.issues).toMatchObject([{ path: "recipient" }]);
    const position = await call("PATCH", `/lieferscheine/${id}`, { lines: [{ ...leihgeraet, position: 1 }] });
    expect(position.status).toBe(422);
    expect((await position.json()).error.issues).toMatchObject([{ path: "lines.0.position" }]);
    const einheit = await call("PATCH", `/lieferscheine/${id}`, { lines: [{ ...leihgeraet, unit: "Fass" }] });
    expect(einheit.status).toBe(422);
    expect((await einheit.json()).error.issues).toMatchObject([{ path: "lines.0.unit" }]);
    const ohneMenge = await call("PATCH", `/lieferscheine/${id}`, { lines: [{ ...leihgeraet, quantity: 0 }] });
    expect(ohneMenge.status).toBe(422);
    expect((await ohneMenge.json()).error).toMatchObject({ message: "Position 1: Menge muss über 0 liegen.", issues: [{ path: "lines.0.quantity" }] });
  });

  it("PATCH eines Entwurfs zur Bestätigung: contactId und recipient ergeben 422 statt still übergangen (#390)", async () => {
    const ab = await bestaetigung();
    const { id } = await (await call("POST", "/lieferscheine", { orderConfirmationId: ab.id })).json();
    const response = await call("PATCH", `/lieferscheine/${id}`, { contactId, note: "Neu" });
    expect(response.status).toBe(422);
    expect((await response.json()).error.issues).toMatchObject([{ path: "contactId" }]);
    expect(await sql`select note from delivery_note_drafts where id = ${id}`).not.toEqual([{ note: "Neu" }]);
  });

  it("löscht einen freien Entwurf wie jeden anderen (#390)", async () => {
    const { id } = await rechnungen.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    expect((await call("DELETE", `/lieferscheine/${id}`)).status).toBe(204);
    expect((await call("GET", `/lieferscheine/${id}`, undefined, reader)).status).toBe(404);
  });

  it("Akzeptanz: zwei Entwürfe über 5 und 15 von 20, nach dem Festschreiben 20 geliefert und 0 offen", async () => {
    const ab = await bestaetigung();
    const erster = await call("POST", "/lieferscheine", { orderConfirmationId: ab.id, lines: [{ position: 1, quantity: 5_000 }] });
    expect(erster.status).toBe(201);
    const zweiter = await call("POST", "/lieferscheine", {
      orderConfirmationId: ab.id,
      lines: [{ position: 1, quantity: 15_000, detail: "S/N 100-114" }],
      deliveryDate: "2026-10-09",
    });
    expect(zweiter.status).toBe(201);
    expect(zweiter.headers.get("Location")).toMatch(/^\/api\/v1\/lieferscheine\/[0-9a-f-]{36}$/);
    const [a, b] = [await erster.json(), await zweiter.json()];
    expect(b).toMatchObject({
      url: `http://localhost:3000/lieferscheine/${b.id}`,
      status: "draft",
      number: null,
      orderConfirmationNumber: "AB-2026-001",
      // Der Kunde der Bestätigung schon im Entwurf, nicht erst nach dem Festschreiben
      contactId,
      deliveryDate: "2026-10-09",
      warnings: [],
      lines: [
        { position: 1, description: "Bausatz Alpha", quantity: 15_000, detail: "S/N 100-114" },
        { position: 2, description: "Handbuch", quantity: 0, detail: "" },
      ],
    });

    expect((await stand(ab.id)).lines).toEqual([
      {
        position: 1,
        description: "Bausatz Alpha",
        itemNumber: "",
        unit: "Stk.",
        net: 50_000,
        confirmed: 20_000,
        delivered: 0,
        inDrafts: 20_000,
        open: 20_000,
        invoiced: 0,
        invoicedInDrafts: 0,
      },
      {
        position: 2,
        description: "Handbuch",
        itemNumber: "",
        unit: "Stk.",
        net: 500,
        confirmed: 1_000,
        delivered: 0,
        inDrafts: 0,
        open: 1_000,
        invoiced: 0,
        invoicedInDrafts: 0,
      },
    ]);
    await rechnungen.finalizeDeliveryNote(actor, a.id);
    await rechnungen.finalizeDeliveryNote(actor, b.id);
    const nachher = await stand(ab.id);
    expect(nachher.lines[0]).toMatchObject({ confirmed: 20_000, delivered: 20_000, inDrafts: 0, open: 0 });
    expect(nachher.references).toEqual({
      quote: null,
      invoices: [],
      deliveryNotes: [
        { id: b.id, number: "LS-2026-002", status: "final" },
        { id: a.id, number: "LS-2026-001", status: "final" },
      ],
    });
    // Der angehängte Text steht im festgeschriebenen Lieferschein nach dem der Bestätigung
    const [row] = await sql`select document from delivery_notes where id = ${b.id}`;
    expect(row!.document.lines[0]).toMatchObject({ detail: "Farbe Grün\nS/N 100-114", addedDetail: "S/N 100-114" });
    expect((await (await call("GET", `/lieferscheine/${b.id}`, undefined, reader)).json()).lines[0].detail).toBe("S/N 100-114");
  });

  it("Übermenge: 201 mit Hinweis und Restmenge statt 422", async () => {
    const ab = await bestaetigung();
    const response = await call("POST", "/lieferscheine", { orderConfirmationId: ab.id, lines: [{ position: 1, quantity: 21_000 }] });
    expect(response.status).toBe(201);
    expect((await response.json()).warnings).toEqual([
      { position: 1, quantity: 21_000, remainder: 20_000, message: "Position 1: mehr als offen (offen 20 Stk.); festschreiben geht trotzdem." },
    ]);
  });

  it("festgeschrieben: PATCH und DELETE geben 409, ein Entwurf lässt sich ändern und löschen", async () => {
    const ab = await bestaetigung();
    const draft = await (await call("POST", "/lieferscheine", { orderConfirmationId: ab.id })).json();
    expect(draft.lines.map((l: { quantity: number }) => l.quantity)).toEqual([20_000, 1_000]);
    const patched = await call("PATCH", `/lieferscheine/${draft.id}`, {
      lines: [{ position: 2, quantity: 1_000 }],
      deliveryAddress: { name: "Lager Süd", strasse: "Lagerweg 7", plz: "80331", ort: "München", land: "DE" },
    });
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({ lines: [{ quantity: 0 }, { quantity: 1_000 }], deliveryAddress: { name: "Lager Süd", adresszusatz: "" } });
    // Ohne lines bleiben Mengen und Text
    expect(
      (await (await call("PATCH", `/lieferscheine/${draft.id}`, { note: "Bitte klingeln" })).json()).lines.map((l: { quantity: number }) => l.quantity),
    ).toEqual([0, 1_000]);
    await rechnungen.finalizeDeliveryNote(actor, draft.id);
    expect((await call("PATCH", `/lieferscheine/${draft.id}`, { note: "später" })).status).toBe(409);
    expect((await call("DELETE", `/lieferscheine/${draft.id}`)).status).toBe(409);
    expect((await call("GET", `/lieferscheine/${draft.id}`, undefined, reader)).status).toBe(200);
    const zweiter = await (await call("POST", "/lieferscheine", { orderConfirmationId: ab.id })).json();
    expect((await call("DELETE", `/lieferscheine/${zweiter.id}`)).status).toBe(204);
    expect((await call("GET", `/lieferscheine/${zweiter.id}`, undefined, reader)).status).toBe(404);
  });

  it("422 mit Feld bei unbekannter Position, zu langem Text oder ohne Auftragsbestätigung", async () => {
    const ab = await bestaetigung();
    const issues = async (body: unknown) => {
      const response = await call("POST", "/lieferscheine", body);
      expect(response.status).toBe(422);
      return (await response.json()).error.issues;
    };
    expect(await issues({ orderConfirmationId: ab.id, lines: [{ position: 9, quantity: 1_000 }] })).toEqual([
      expect.objectContaining({ path: "lines.0.position" }),
    ]);
    expect(await issues({ orderConfirmationId: ab.id, lines: [{ position: 1, quantity: 1_000, detail: "x".repeat(1995) }] })).toEqual([
      expect.objectContaining({ path: "lines.0.detail" }),
    ]);
    expect(await issues({ orderConfirmationId: crypto.randomUUID() })).toEqual([expect.objectContaining({ path: "orderConfirmationId" })]);
  });

  it("externe Referenz: 201 neu, 200 vorhanden, auch gleichzeitig; Liste filtert nach Bestätigung, Status und Referenz", async () => {
    const ab = await bestaetigung();
    const body = { orderConfirmationId: ab.id, lines: [{ position: 2, quantity: 1_000 }], externalSource: "versand", externalId: "PAKET-7" };
    const statuses = (await Promise.all([call("POST", "/lieferscheine", body), call("POST", "/lieferscheine", body)])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 201]);
    await call("POST", "/lieferscheine", { orderConfirmationId: ab.id });
    const list = async (query: string) =>
      (await (await call("GET", `/lieferscheine?${query}`, undefined, reader)).json()) as { total: number; data: { externalId: string | null }[] };
    expect((await list(`orderConfirmationId=${ab.id}`)).total).toBe(2);
    expect((await list("externalSource=versand&externalId=PAKET-7")).data.map((n) => n.externalId)).toEqual(["PAKET-7"]);
    expect((await list("status=final")).total).toBe(0);
    expect((await list("status=draft&limit=1")).data).toHaveLength(1);
    expect((await call("GET", "/lieferscheine?externalSource=versand", undefined, reader)).status).toBe(400);
  });

  it("Rechte und OpenAPI: lesen reicht nicht zum Anlegen; das PDF gibt es als application/pdf", async () => {
    const ab = await bestaetigung();
    expect((await call("POST", "/lieferscheine", { orderConfirmationId: ab.id }, reader)).status).toBe(403);
    const draft = await (await call("POST", "/lieferscheine", { orderConfirmationId: ab.id })).json();
    const pdf = await call("GET", `/lieferscheine/${draft.id}/pdf`, undefined, reader);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    const { paths } = await (await call("GET", "/openapi.json", undefined, reader)).json();
    expect(paths["/lieferscheine"].post.security).toEqual([{ token: ["lieferscheine:entwuerfe"] }]);
    expect(paths["/lieferscheine/{id}"].patch.responses["409"]).toBeDefined();
  });

  it("Liste über mehrere Bestätigungen: Lieferstand je Bestätigung, Entwürfe zuerst, gleich viele Abfragen bei mehr Einträgen", async () => {
    const a = await bestaetigung();
    const b = await bestaetigung();
    const geliefert = await (await call("POST", "/lieferscheine", { orderConfirmationId: a.id, lines: [{ position: 1, quantity: 15_000 }] })).json();
    await rechnungen.finalizeDeliveryNote(actor, geliefert.id);
    const entwurfA = await (await call("POST", "/lieferscheine", { orderConfirmationId: a.id, lines: [{ position: 1, quantity: 10_000 }] })).json();
    const entwurfB = await (await call("POST", "/lieferscheine", { orderConfirmationId: b.id, lines: [{ position: 1, quantity: 10_000 }] })).json();

    const { db } = await import("../../db/index.ts");
    const select = vi.spyOn(db, "select");
    const execute = vi.spyOn(db, "execute");
    const abfragen = async (query: string) => {
      select.mockClear();
      execute.mockClear();
      const page = await (await call("GET", `/lieferscheine?${query}`, undefined, reader)).json();
      return { page, anzahl: select.mock.calls.length + execute.mock.calls.length };
    };
    // Ein Entwurf oder zwei zu verschiedenen Bestätigungen: gleich viele Abfragen
    const einer = await abfragen("status=draft&limit=1");
    const zwei = await abfragen("status=draft&limit=10");
    const alle = await abfragen("limit=10");
    select.mockRestore();
    execute.mockRestore();
    expect(einer.page.data).toHaveLength(1);
    expect(zwei.page.data).toHaveLength(2);
    expect(zwei.anzahl).toBe(einer.anzahl);

    // Neueste Entwürfe zuerst, dann der festgeschriebene; die Übermenge zählt die Lieferung je Bestätigung
    expect(alle.page.total).toBe(3);
    expect(
      alle.page.data.map((n: { id: string; status: string; warnings: { remainder: number }[] }) => [n.id, n.status, n.warnings.map((w) => w.remainder)]),
    ).toEqual([
      [entwurfB.id, "draft", []],
      [entwurfA.id, "draft", [5_000]],
      [geliefert.id, "final", []],
    ]);
  });

  it("PATCH ohne lines und ohne deliveryAddress behält Lieferanschrift und Text einer Position ohne Menge; null setzt die des Kunden", async () => {
    const ab = await bestaetigung();
    const lager = { name: "Lager Süd", strasse: "Lagerweg 7", plz: "80331", ort: "München", land: "DE" };
    const draft = await (
      await call("POST", "/lieferscheine", {
        orderConfirmationId: ab.id,
        deliveryAddress: lager,
        lines: [
          { position: 1, quantity: 0, detail: "S/N 100-114" },
          { position: 2, quantity: 1_000 },
        ],
      })
    ).json();
    const patched = await (await call("PATCH", `/lieferscheine/${draft.id}`, { note: "Bitte klingeln" })).json();
    expect(patched).toMatchObject({ note: "Bitte klingeln", deliveryAddress: { name: "Lager Süd" } });
    expect(patched.lines.map((l: { quantity: number; detail: string }) => [l.quantity, l.detail])).toEqual([
      [0, "S/N 100-114"],
      [1_000, ""],
    ]);
    const kunde = await (await call("PATCH", `/lieferscheine/${draft.id}`, { deliveryAddress: null })).json();
    expect(kunde).toMatchObject({ note: "Bitte klingeln", deliveryAddress: null });
  });

  it("Liste blättert von den Entwürfen in die festgeschriebenen, ohne einen auszulassen oder doppelt zu nennen", async () => {
    const ab = await bestaetigung();
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      ids.push((await (await call("POST", "/lieferscheine", { orderConfirmationId: ab.id, lines: [{ position: 2, quantity: 250 }] })).json()).id);
    }
    await rechnungen.finalizeDeliveryNote(actor, ids[0]!);
    await rechnungen.finalizeDeliveryNote(actor, ids[1]!);
    const seite = async (query: string) =>
      (await (await call("GET", `/lieferscheine?${query}`, undefined, reader)).json()) as { total: number; data: { id: string }[] };
    const einzeln: string[] = [];
    for (let offset = 0; offset < 5; offset++) einzeln.push(...(await seite(`limit=1&offset=${offset}`)).data.map((n) => n.id));
    // Entwürfe neueste zuerst, dann die festgeschriebenen nach Belegdatum absteigend
    expect(einzeln).toEqual([ids[3], ids[2], ids[1], ids[0]]);
    expect((await seite("limit=3&offset=1")).data.map((n) => n.id)).toEqual([ids[2], ids[1], ids[0]]);
    expect((await seite("limit=3&offset=3")).total).toBe(4);
  });

  it("references.invoices nennt alle Rechnungen zum Angebot, auch Abschläge und Entwürfe, ohne stornierte", async () => {
    const { finalizeQuote, quoteToInvoice } = await import("../rechnungen/quotes.ts");
    const { createQuoteDraft, setQuoteDecision } = await import("../rechnungen/index.ts");
    const { kleinunternehmerStand } = await import("../auswertungen/test-umsatz-stand.ts");
    const quote = await finalizeQuote(
      actor,
      (
        await createQuoteDraft(actor, {
          contactId,
          issueDate: "2026-10-01",
          validUntil: "2026-10-31",
          serviceFrom: null,
          serviceTo: null,
          note: "",
          lines: [{ description: "Bausatz Alpha", quantity: 20_000, unit: "Stk.", unitPrice: 2500, taxRate: 1900 }],
        } as never)
      ).id,
    );
    await setQuoteDecision(actor, quote.id, "angenommen");
    // Die Bestätigung liegt frühestens am Tag der Annahme (#2499)
    await sql`update quotes set decided_at = '2026-10-01T10:00:00+02:00' where id = ${quote.id}`;
    const ab = (await rechnungen.createOrderConfirmation(actor, { quoteId: quote.id }, "2026-10-02", { id: crypto.randomUUID() })).confirmation;
    const abschlag = await quoteToInvoice(actor, quote.id, "2026-10-03", "abschlag");
    const { references } = await stand(ab.id);
    expect(references.quote).toEqual({ id: quote.id, number: quote.number });
    expect(references.invoices).toEqual([{ id: abschlag.id, number: null, status: "draft", kind: "rechnung", variant: "abschlag" }]);
    await rechnungen.deleteDraft(actor, abschlag.id);
    const rechnung = await quoteToInvoice(actor, quote.id, "2026-10-04");
    const fest = await rechnungen.finalizeInvoice(actor, rechnung.id, kleinunternehmerStand);
    expect((await stand(ab.id)).references.invoices).toEqual([{ id: rechnung.id, number: fest.number, status: "final", kind: "rechnung", variant: null }]);
    // Storniert: weder die Rechnung noch ihr Storno
    await rechnungen.cancelInvoice(actor, rechnung.id, "2026-10-05");
    expect((await stand(ab.id)).references.invoices).toEqual([]);
  });
});
