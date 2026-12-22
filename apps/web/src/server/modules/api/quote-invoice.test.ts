import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Rechnungsentwurf aus einem Angebot über die REST-API (#2432): derselbe Weg wie „Rechnung aus Angebot“ in Haben, dazu
 * Zusatzzeilen nach den Positionen des Angebots und eine externe Referenz.
 */

describe.skipIf(!testDatabaseUrl)("REST-API POST /angebote/{id}/rechnung (Postgres, #2432)", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;
  let entwuerfe: string;

  const line = (extra = {}) => ({
    description: "Messgerät",
    itemNumber: "MG-100",
    quantity: 2000,
    unit: "Stk." as const,
    unitPrice: 50_000,
    taxRate: 1900 as const,
    ...extra,
  });
  const serial = (number: string) => ({ description: `Seriennummer ${number}`, quantity: 1000, unit: "Stk.", unitPrice: 0, taxRate: 1900, hidePrice: true });

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    rechnungen = await import("../rechnungen/index.ts");
    stammdaten = await import("../stammdaten/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, quote_choices, quote_lines, quotes, quote_number_counters, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank, payment_term_days)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', 21)`;
    await mcp.setMcpEnabled(actor, true);
    const contact = await stammdaten.createContact(actor, {
      kundennummer: "10001",
      name: "Händler GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "einkauf@haendler.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: "zugferd",
    });
    contactId = contact.id;
    entwuerfe = await token(["rechnungen:entwuerfe"]);
  });

  async function token(scopes: Scope[]) {
    return (await mcp.createMcpToken({ name: "Auslieferung", days: 30, scopes }, new Date(), actor)).token;
  }

  function call(tokenValue: string, path: string, body?: object) {
    return api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { Authorization: `Bearer ${tokenValue}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  /** Festgeschriebenes Angebot mit 10 % Rabatt auf die erste Position, einer optionalen Position und Referenzen */
  async function finalQuote() {
    const created = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-10-01",
      validUntil: "2099-12-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      buyerOrderReference: "B-4711",
      lines: [
        line({ discount: { kind: "prozent", value: 1000 } }),
        line({ description: "Wandhalter", itemNumber: "WH-1", quantity: 1000, unitPrice: 4000 }),
        line({ description: "Kalibrierschein", itemNumber: "KS-1", quantity: 1000, unitPrice: 9000, kind: "optional" }),
      ],
    });
    return rechnungen.finalizeQuote(actor, created.id);
  }

  const linesOf = (invoice: { lines: { description: string; quantity: number; unitPrice: number; net: number; hidePrice: boolean }[] }) =>
    invoice.lines.map(({ description, quantity, unitPrice, net, hidePrice }) => ({ description, quantity, unitPrice, net, hidePrice }));

  it("legt denselben Entwurf an wie „Rechnung aus Angebot“ in Haben und nimmt das Angebot an", async () => {
    const viaApi = await finalQuote();
    const viaUi = await finalQuote();
    const response = await call(entwuerfe, `/angebote/${viaApi.id}/rechnung`, { choices: [3] });
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(response.headers.get("Location")).toBe(`/api/v1/rechnungen/${body.id}`);

    const ui = await rechnungen.quoteToInvoice(actor, viaUi.id, body.issueDate, null, { choices: [3] });
    const expected = (await call(entwuerfe, `/rechnungen/${ui.id}`).then((r) => r.json())) as typeof body;
    expect(body).toMatchObject({ status: "draft", contactId, quoteId: viaApi.id, buyerOrderReference: "B-4711", net: expected.net, gross: expected.gross });
    expect(linesOf(body)).toEqual(linesOf(expected));
    expect(body.lines.map((l: { description: string }) => l.description)).toEqual(["Messgerät", "Wandhalter", "Kalibrierschein"]);
    expect(body.net).toBe(90_000 + 4000 + 9000);
    expect((await rechnungen.getQuote(viaApi.id))!.quote).toMatchObject({ decision: "angenommen" });
  });

  it("hängt Zusatzzeilen ohne Preis nach den Positionen an, ohne die Summe zu ändern", async () => {
    const quote = await finalQuote();
    const response = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, { lines: [serial("A-0001"), serial("A-0002")] });
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.lines.map((l: { description: string }) => l.description)).toEqual(["Messgerät", "Wandhalter", "Seriennummer A-0001", "Seriennummer A-0002"]);
    expect(body.lines.slice(2)).toEqual([expect.objectContaining({ hidePrice: true, net: 0 }), expect.objectContaining({ hidePrice: true, net: 0 })]);
    expect(body.net).toBe(90_000 + 4000);
    // Zeilen zu 0,00 € sperren das Festschreiben nicht (#2430)
    expect(await rechnungen.finalizeIssues(body.id)).toEqual([]);
  });

  it("hängt lineDetails an den Text der Position an, und die Rechnung lässt sich festschreiben (#2473)", async () => {
    const created = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-10-01",
      validUntil: "2099-12-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      lines: [line({ detail: "Mit Netzteil" }), line({ description: "Wandhalter", itemNumber: "WH-1", quantity: 1000, unitPrice: 4000 })],
    });
    const quote = await rechnungen.finalizeQuote(actor, created.id);
    const response = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, {
      lineDetails: [
        { position: 1, detail: "Seriennummern: A123, A124" },
        { position: 2, detail: "Seriennummer: W9" },
      ],
    });
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.lines.map((l: { detail: string }) => l.detail)).toEqual(["Mit Netzteil\nSeriennummern: A123, A124", "Seriennummer: W9"]);
    expect(body.net).toBe(100_000 + 4000);
    const final = await rechnungen.finalizeInvoice(actor, body.id, kleinunternehmerStand);
    expect(final.status).toBe("final");
  });

  it("lehnt lineDetails für unbekannte oder nicht gewählte Positionen und zu lange Texte mit 422 am Feld ab (#2473)", async () => {
    const quote = await finalQuote();
    const unknown = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, { lineDetails: [{ position: 9, detail: "S/N 1" }] });
    expect(unknown.status).toBe(422);
    const unknownBody = await unknown.json();
    expect(unknownBody.error.message).toContain("Position 9");
    expect(unknownBody.error.issues).toEqual([expect.objectContaining({ path: "lineDetails.0.position" })]);

    // Position 3 ist optional und nicht gewählt
    const notChosen = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, {
      lineDetails: [
        { position: 1, detail: "S/N 1" },
        { position: 3, detail: "S/N 2" },
      ],
    });
    expect(notChosen.status).toBe(422);
    expect((await notChosen.json()).error.issues).toEqual([expect.objectContaining({ path: "lineDetails.1.position" })]);

    // Jeder Text passt für sich, angehängt an denselben Positionstext wird er zu lang
    const tooLong = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, {
      lineDetails: [
        { position: 1, detail: "x".repeat(1500) },
        { position: 1, detail: "y".repeat(600) },
      ],
    });
    expect(tooLong.status).toBe(422);
    expect((await tooLong.json()).error.issues).toEqual([expect.objectContaining({ path: "lineDetails.1.detail" })]);
    expect((await rechnungen.getQuote(quote.id))!.quote).toMatchObject({ invoiceId: null });

    const chosen = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, { choices: [3], lineDetails: [{ position: 3, detail: "Schein Nr. 7" }] });
    expect(chosen.status).toBe(201);
    expect((await chosen.json()).lines[2].detail).toBe("Schein Nr. 7");
  });

  it("liefert mit derselben externen Referenz den vorhandenen Entwurf, ohne Referenz 409", async () => {
    const quote = await finalQuote();
    const reference = { externalSource: "alfcon", externalId: "auftrag-17" };
    const first = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, reference);
    expect(first.status).toBe(201);
    const { id } = await first.json();
    const again = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, { ...reference, lines: [serial("A-0003")] });
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ id, ...reference });
    expect((await rechnungen.getInvoice(id))!.lines).toHaveLength(2);

    const without = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, {});
    expect(without.status).toBe(409);
    expect((await without.json()).error.message).toContain("bereits eine Rechnung");
  });

  it("die Referenz einer stornierten Rechnung: 409 mit Nummer und ID statt der Rechnung, nicht storniert 200 (#1315)", async () => {
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
    const quote = await finalQuote();
    const reference = { externalSource: "alfcon", externalId: "auftrag-storniert" };
    const { id } = await (await call(entwuerfe, `/angebote/${quote.id}/rechnung`, reference)).json();
    const final = await rechnungen.finalizeInvoice(actor, id, kleinunternehmerStand);
    const again = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, reference);
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ id, status: "final" });

    await rechnungen.cancelInvoice(actor, id, today);
    const cancelled = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, reference);
    expect(cancelled.status).toBe(409);
    const { error } = await cancelled.json();
    expect(error).toMatchObject({ code: "conflict", existingId: id });
    expect(error.message).toContain(final.number);
    expect(error.message).toContain(id);
    expect(error.message).toContain("replacesInvoiceId");
    // Kein zweiter Entwurf zum Angebot
    const rows = await sql`select id from invoices where quote_id = ${quote.id} and kind = 'rechnung'`;
    expect(rows.map((row) => row.id)).toEqual([id]);
  });

  it("lehnt Entwürfe, unbekannte Angebote, halbe Referenzen und fehlende Rechte ab", async () => {
    const draft = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-10-01",
      validUntil: "2099-12-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      lines: [line()],
    });
    expect((await call(entwuerfe, `/angebote/${draft.id}/rechnung`, {})).status).toBe(409);
    expect((await call(entwuerfe, "/angebote/00000000-0000-4000-8000-000000000000/rechnung", {})).status).toBe(404);
    const quote = await finalQuote();
    expect((await call(entwuerfe, `/angebote/${quote.id}/rechnung`, { externalSource: "alfcon" })).status).toBe(400);
    expect((await call(entwuerfe, `/angebote/${quote.id}/rechnung`, { choices: [1] })).status).toBe(422);
    expect((await call(await token(["angebote:entwuerfe", "rechnungen:lesen"]), `/angebote/${quote.id}/rechnung`, {})).status).toBe(403);
    expect((await rechnungen.getQuote(quote.id))!.quote).toMatchObject({ decision: null, invoiceId: null });
  });

  it("legt bei gleichzeitigen Aufrufen mit derselben Referenz nur einen Entwurf an", async () => {
    const quote = await finalQuote();
    const reference = { externalSource: "alfcon", externalId: "auftrag-gleichzeitig" };
    const responses = await Promise.all([1, 2, 3].map(() => call(entwuerfe, `/angebote/${quote.id}/rechnung`, reference)));
    const bodies = await Promise.all(responses.map((r) => r.json()));
    expect(responses.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    expect(new Set(bodies.map((b) => b.id)).size).toBe(1);
  });

  it("lehnt Zusatzzeilen ab, mit denen der Gesamtrabatt des Angebots höher wäre als die Summe", async () => {
    const created = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-10-01",
      validUntil: "2099-12-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      discount: { kind: "betrag", value: 10_000 },
      lines: [line({ quantity: 1000, unitPrice: 100_000 })],
    });
    const quote = await rechnungen.finalizeQuote(actor, created.id);
    const response = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, {
      lines: [{ description: "Rücknahme Altgerät", quantity: 1000, unit: "Stk.", unitPrice: -95_000, taxRate: 1900 }],
    });
    expect(response.status).toBe(422);
    expect((await response.json()).error.message).toContain("Gesamtrabatt");
    expect((await rechnungen.getQuote(quote.id))!.quote).toMatchObject({ invoiceId: null });
  });

  it("lehnt Zusatzzeilen ab, mit denen die Rechnung mehr als 200 Positionen hätte wie im Editor", async () => {
    const quote = await finalQuote();
    const lines = Array.from({ length: 199 }, (_, i) => serial(`B-${i}`));
    const response = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, { lines });
    expect(response.status).toBe(422);
    expect((await response.json()).error.message).toContain("200 Positionen");
    expect((await rechnungen.getQuote(quote.id))!.quote).toMatchObject({ invoiceId: null });
    expect((await call(entwuerfe, `/angebote/${quote.id}/rechnung`, { lines: lines.slice(1) })).status).toBe(201);
  });

  it("lehnt die Rechnung über alles ab, wenn es schon festgeschriebene Abschläge gibt, wie die Oberfläche", async () => {
    const quote = await finalQuote();
    const created = await rechnungen.quoteToInvoice(actor, quote.id, "2026-10-05", "abschlag");
    const { invoice, lines } = (await rechnungen.getInvoice(created.id))!;
    await rechnungen.updateDraft(actor, invoice.id, {
      contactId: invoice.contactId,
      issueDate: invoice.issueDate,
      serviceFrom: invoice.serviceFrom,
      serviceTo: invoice.serviceTo,
      paymentTermDays: invoice.paymentTermDays,
      format: invoice.format,
      note: invoice.note,
      variant: "abschlag",
      quoteId: invoice.quoteId,
      lines: lines.map((l) => ({ description: l.description, quantity: l.quantity, unit: "Psch." as const, unitPrice: 30_000, taxRate: 1900 as const })),
    });
    await rechnungen.finalizeInvoice(actor, invoice.id, kleinunternehmerStand);

    const response = await call(entwuerfe, `/angebote/${quote.id}/rechnung`, {});
    expect(response.status).toBe(409);
    expect((await response.json()).error.message).toContain("Schlussrechnung");
    expect((await rechnungen.getQuote(quote.id))!.quote).toMatchObject({ invoiceId: null });
  });

  it("nimmt die Lieferanschrift des Angebots, ersetzt sie mit deliveryAddress oder entfernt sie mit null (#913)", async () => {
    const lager = { name: "Händler GmbH, Lager", adresszusatz: "", strasse: "Lagerweg 7", plz: "80331", ort: "München", land: "DE" };
    const endkunde = { name: "Praxis Dr. Beispiel", adresszusatz: "z. Hd. Frau Muster", strasse: "Hauptstraße 1", plz: "93047", ort: "Regensburg", land: "DE" };
    const mitLager = async () => {
      const created = await rechnungen.createQuoteDraft(actor, {
        contactId,
        issueDate: "2026-10-01",
        validUntil: "2099-12-31",
        serviceFrom: null,
        serviceTo: null,
        note: "",
        deliveryAddress: lager,
        lines: [line()],
      });
      return rechnungen.finalizeQuote(actor, created.id);
    };
    const ohne = await call(entwuerfe, `/angebote/${(await mitLager()).id}/rechnung`, {});
    expect((await ohne.json()).deliveryAddress).toEqual(lager);
    const ersetzt = await call(entwuerfe, `/angebote/${(await mitLager()).id}/rechnung`, { deliveryAddress: endkunde });
    expect(ersetzt.status).toBe(201);
    expect((await ersetzt.json()).deliveryAddress).toEqual(endkunde);
    const entfernt = await call(entwuerfe, `/angebote/${(await mitLager()).id}/rechnung`, { deliveryAddress: null });
    expect((await entfernt.json()).deliveryAddress).toBeNull();
    const plz = await call(entwuerfe, `/angebote/${(await mitLager()).id}/rechnung`, { deliveryAddress: { ...endkunde, plz: "9304" } });
    expect(plz.status).toBe(400);
    expect((await plz.json()).error.issues).toContainEqual(expect.objectContaining({ path: "deliveryAddress.plz" }));
  });
});
