import { createHash } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("REST-API für festgeschriebene Auftragsbestätigungen (Postgres)", () => {
  const path = "/auftragsbestaetigungen";
  const actor = "auftrag-test";
  const lines = [{ description: "Bausatz Alpha", quantity: 2000, unit: "Stk." as const, unitPrice: 2500, taxRate: 1900 as const }];
  let sql: postgres.Sql;
  let contactId: string;
  let writer: string;
  let reader: string;
  let unrelated: string;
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
      values (1, 'Belegtest Alpha', 'Prüfweg 1', '00001', 'Testort', 'firma@example.test', '123/456/78901', 'BY',
              'DE36000000000000000000', 'TESTDE00XXX', 'Testbank')`;
    contactId = (await createContact(actor, { ...CONTACT_DEFAULTS, name: "Belegtest Beta", strasse: "Prüfweg 2", plz: "00002", ort: "Testort" })).id;
    await setMcpEnabled(actor, true);
    const token = async (scope: import("../mcp/index.ts").TokenScope) =>
      (await createMcpToken({ name: scope, days: 30, scopes: [scope] }, new Date(), actor)).token;
    writer = await token("auftragsbestaetigungen:anlegen");
    reader = await token("auftragsbestaetigungen:lesen");
    unrelated = await token("angebote:entwuerfe");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Angenommen an einem festen Tag, damit das Belegdatum nicht vom Tag des Testlaufs abhängt */
  async function annehmen(quoteId: string, am: string, choices?: number[]) {
    await rechnungen.setQuoteDecision(actor, quoteId, "angenommen", choices);
    await sql`update quotes set decided_at = ${am}::timestamptz where id = ${quoteId}`;
  }

  function call(method: string, route = path, body?: unknown, token = writer) {
    return api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${route}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  it("veröffentlicht Rechte und PDF-Ausgabe in OpenAPI", async () => {
    const { paths } = await (await call("GET", "/openapi.json")).json();
    expect(paths[path].post.security).toEqual([{ token: ["auftragsbestaetigungen:anlegen"] }]);
    expect(paths[`${path}/{id}/pdf`].get).toMatchObject({
      security: [{ token: ["auftragsbestaetigungen:lesen"] }],
      responses: { 200: { content: { "application/pdf": {} } } },
    });
  });

  it.each(["1999-12-31", "2126-10-08"])("weist Belegdatum %s außerhalb des Jahresarchivs ab", async (issueDate) => {
    const external = { externalSource: "testshop", externalId: issueDate };
    expect((await call("POST", path, { ...external, issueDate, contactId, lines })).status).toBe(400);
    expect((await call("POST", path, { ...external, issueDate, quoteId: crypto.randomUUID() })).status).toBe(400);
  });

  it("legt eine Shop-Bestellung bei paralleler Wiederholung einmal an und liefert das gespeicherte PDF", async () => {
    const external = { externalSource: "testshop", externalId: "TEST-001" };
    const input = { ...external, contactId, issueDate: "2026-10-08", lines };
    expect((await call("POST", path, { ...input, externalId: undefined })).status).toBe(400);
    // Eine Lieferanschrift nimmt nur die Bestätigung aus einem Angebot, und die aus dem Angebot selbst
    const lager = { name: "Belegtest Lager", strasse: "Prüfweg 3", plz: "00003", ort: "Testort", land: "DE" };
    expect((await call("POST", path, { ...input, deliveryAddress: lager })).status).toBe(400);
    expect((await call("POST", path, { ...external, quoteId: crypto.randomUUID(), deliveryAddress: lager })).status).toBe(400);
    await sql`update company set email = '' where id = 1`;
    const incomplete = await call("POST", path, input);
    await sql`update company set email = 'firma@example.test' where id = 1`;
    expect(incomplete.status).toBe(422);
    expect((await incomplete.json()).error.message).toBe("Firmendaten: E-Mail-Adresse fehlt.");
    expect((await call("POST", path, input, reader)).status).toBe(403);
    expect((await call("GET", path, undefined, unrelated)).status).toBe(403);
    const results = await Promise.all([call("POST", path, input), call("POST", path, input)]);
    expect(results.map((response) => response.status).sort()).toEqual([200, 201]);
    const [first, second] = await Promise.all(results.map((response) => response.json()));
    expect(second).toEqual(first);
    expect(first).toMatchObject({ ...external, contactId, number: "AB-2026-001", quoteId: null, net: 5000, gross: 5950 });
    expect(results[0]!.headers.get("location")).toBe(`/api/v1${path}/${first.id}`);
    expect((await call("GET", `${path}?externalSource=testshop`, undefined, reader)).status).toBe(400);
    expect(await (await call("GET", `${path}?externalSource=testshop&externalId=TEST-001`, undefined, reader)).json()).toMatchObject({
      data: [first],
      total: 1,
    });
    const pdf = () => call("GET", `${path}/${first.id}/pdf`, undefined, reader);
    const download = await pdf();
    expect(download.headers.get("content-type")).toBe("application/pdf");
    expect(download.headers.get("content-disposition")).toContain("Auftragsbestaetigung-AB-2026-001.pdf");
    const bytes = Buffer.from(await download.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    await sql`update company set name = 'Belegtest Gamma' where id = 1`;
    expect(Buffer.from(await (await pdf()).arrayBuffer())).toEqual(bytes);
    expect(await (await call("POST", path, { ...input, lines: [{ ...lines[0], unitPrice: 3000 }] })).json()).toEqual(first);
    expect(await sql`select 1 from invoices`).toHaveLength(0);
    expect(await sql`select 1 from journal_entries`).toHaveLength(0);
    expect(await sql`select 1 from mail_log`).toHaveLength(0);
    expect(await sql`select 1 from quotes`).toHaveLength(0);
    expect(
      await sql`select actor, new_value ->> 'pdf_sha256' as hash, new_value -> 'omitted_sha256' -> 'pdf' as spalte
      from audit_log where table_name = 'order_confirmations' and row_id = ${first.id}`,
      // Das PDF liegt im Dokumentenspeicher (#2835): Der Eintrag nennt seinen SHA-256 und die leere Spalte
    ).toEqual([
      { actor: expect.stringMatching(/^api:.*:auftragsbestaetigungen:anlegen$/), hash: createHash("sha256").update(bytes).digest("hex"), spalte: null },
    ]);
    await expect(sql`update order_confirmations set pdf = 'falsch'`).rejects.toThrow();
    await expect(sql`delete from order_confirmations`).rejects.toThrow();
    await expect(sql`truncate order_confirmations, order_confirmation_number_counters, delivery_note_number_counters`).rejects.toThrow();
  });

  it("verwendet nur ausgewählte Angebotspositionen und vergibt nach einem Fehler keine Nummer", async () => {
    const quote = await rechnungen.finalizeQuote(
      actor,
      (
        await rechnungen.createQuoteDraft(actor, {
          contactId,
          issueDate: "2027-01-01",
          validUntil: "2027-01-31",
          serviceFrom: null,
          serviceTo: null,
          note: "",
          lines: [...lines, { ...lines[0]!, description: "Zubehör", kind: "optional" }],
        })
      ).id,
    );
    const input = { quoteId: quote.id, issueDate: "2027-01-02", externalSource: "testshop", externalId: "TEST-002" };
    expect((await call("POST", path, input)).status).toBe(422);
    await annehmen(quote.id, "2027-01-03T09:00:00+01:00");
    const early = await call("POST", path, input);
    expect(early.status).toBe(422);
    expect((await early.json()).error.message).toBe("Das Belegdatum liegt vor der Annahme des Angebots am 03.01.2027. Wähle den Tag der Annahme oder später.");
    await annehmen(quote.id, "2027-01-02T09:00:00+01:00");
    const preview = await rechnungen.confirmationQuotePreview(quote.id);
    const created = await call("POST", path, input);
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ quoteId: quote.id, number: "AB-2027-001", net: 5000, gross: 5950 });
    await annehmen(quote.id, "2027-01-02T09:00:00+01:00", [2]);
    await expect(
      rechnungen.createOrderConfirmation(actor, { quoteId: quote.id }, "2027-01-02", {
        id: crypto.randomUUID(),
        selection: preview.selection,
      }),
    ).rejects.toThrow(/Auswahl des Angebots hat sich geändert/);
    const number = await call("POST", path, { ...input, externalId: "TEST-003" });
    expect(await number.json()).toMatchObject({ number: "AB-2027-002", gross: 11900 });
  });

  it("rechnet Positions- und Gesamtrabatt aus der Anfrage ein", async () => {
    const input = {
      externalSource: "testshop",
      externalId: "TEST-004",
      contactId,
      issueDate: "2029-01-01",
      lines: [{ ...lines[0]!, discount: { kind: "prozent", value: 1000 } }],
      discount: { kind: "betrag", value: 500 },
    };
    const created = await call("POST", path, input);
    expect(created.status).toBe(201);
    // 50,00 € minus 10 % minus 5,00 € = 40,00 € netto, 19 % USt
    expect(await created.json()).toMatchObject({ net: 4000, gross: 4760 });
  });

  it("liest eine Auftragsbestätigung über ihre ID und meldet 404 für unbekannte IDs", async () => {
    const external = { externalSource: "testshop", externalId: "TEST-GET-ID" };
    const input = {
      ...external,
      contactId,
      issueDate: "2028-03-14",
      intro: "Kommission Testhalle",
      note: "Lieferung frei Baustelle",
      buyerOrderReference: "B-77",
      serviceFrom: "2028-03-15",
      serviceTo: "2028-03-20",
      lines: [{ ...lines[0], itemNumber: "ART-1" }],
    };
    const created = await (await call("POST", path, input)).json();
    expect(created.url).toBe(`http://localhost:3000/auftragsbestaetigungen/${created.id}`);
    const fetched = await call("GET", `${path}/${created.id}`, undefined, reader);
    expect(fetched.status).toBe(200);
    // Der Einzelabruf nennt dazu Texte, Lieferstand und Bezüge (#2433)
    expect(await fetched.json()).toEqual({
      ...created,
      intro: "Kommission Testhalle",
      note: "Lieferung frei Baustelle",
      buyerOrderReference: "B-77",
      serviceFrom: "2028-03-15",
      serviceTo: "2028-03-20",
      lines: [
        {
          position: 1,
          description: "Bausatz Alpha",
          itemNumber: "ART-1",
          unit: "Stk.",
          net: 5000,
          confirmed: 2000,
          delivered: 0,
          inDrafts: 0,
          open: 2000,
          invoiced: 0,
          invoicedInDrafts: 0,
        },
      ],
      references: { quote: null, invoices: [], deliveryNotes: [] },
    });
    const missing = crypto.randomUUID();
    expect((await call("GET", `${path}/${missing}`, undefined, reader)).status).toBe(404);
    expect((await call("GET", `${path}/${missing}/pdf`, undefined, reader)).status).toBe(404);
  });

  it("übernimmt Lieferanschrift (#913) und gegliederte Nummern (#2259) des Angebots", async () => {
    const lager = { name: "Belegtest Lager", strasse: "Prüfweg 3", plz: "00003", ort: "Testort", land: "DE" };
    const draft = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2028-01-01",
      validUntil: "2028-01-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      lines: [{ ...lines[0]!, heading: "Bausätze" }],
      deliveryAddress: lager,
      groupedNumbering: true,
    });
    const quote = await rechnungen.finalizeQuote(actor, draft.id);
    await annehmen(quote.id, "2028-01-01T09:00:00+01:00");
    const { confirmation } = await rechnungen.createOrderConfirmation(actor, { quoteId: quote.id }, "2028-01-02", { id: crypto.randomUUID() });
    const [row] = await sql`select document from order_confirmations where id = ${confirmation.id}`;
    expect(row!.document).toMatchObject({ deliveryAddress: lager, groupedNumbering: true, quoteReference: { number: quote.number } });
  });
});
