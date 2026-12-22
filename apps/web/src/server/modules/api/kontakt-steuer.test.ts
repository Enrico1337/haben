import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Umsatzsteuer-Vorgabe am Kontakt (#2512) über die REST-API: lesen, ändern, und neue Entwürfe beginnen damit */

describe.skipIf(!testDatabaseUrl)("REST-API: Umsatzsteuer-Vorgabe des Kunden (Postgres, #2512)", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let token: string;
  let contactId: string;

  const line = { description: "Trockenbau", quantity: 1000, unit: "Std.", unitPrice: 6_000, taxRate: 1900 };

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(
      sql,
    )`truncate mcp_calls, mcp_tokens, recurring_invoices, quote_lines, quotes, invoice_lines, invoices, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, bank, payment_term_days)
      values (1, 'Testfirma', 'Musterstraße 1', '72072', 'Tübingen', 'rechnung@example.com', '86/123/45678', 'BW',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', 14)`;
    await mcp.setMcpEnabled(actor, true);
    const scopes: Scope[] = ["kontakte:lesen", "kontakte:schreiben", "rechnungen:entwuerfe", "angebote:entwuerfe", "rechnungen:vorlagen-anlegen"];
    token = (await mcp.createMcpToken({ name: "Steuer", days: 30, scopes }, new Date(), actor)).token;
    const contact = await call("POST", "/kontakte", { name: "Bauträger Beispiel GmbH", taxTreatment: "bauleistung_13b" });
    expect(contact.status).toBe(201);
    contactId = contact.body.id;
  });

  async function call(method: string, path: string, body?: object) {
    const response = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return { status: response.status, body: response.status === 204 ? null : await response.json() };
  }

  it("liest und ändert die Vorgabe am Kontakt; die Vorschrift bleibt bei ihrer Behandlung", async () => {
    expect((await call("GET", `/kontakte/${contactId}`)).body).toMatchObject({ taxTreatment: "bauleistung_13b", taxExemption: null });
    const frei = await call("PATCH", `/kontakte/${contactId}`, { taxTreatment: "steuerfrei", taxExemption: { number: "21" } });
    expect(frei.body).toMatchObject({ taxTreatment: "steuerfrei", taxExemption: { number: "21" } });
    // Ein PATCH ohne die Steuerfelder lässt beide stehen
    expect((await call("PATCH", `/kontakte/${contactId}`, { ort: "Reutlingen" })).body).toMatchObject({
      taxTreatment: "steuerfrei",
      taxExemption: { number: "21" },
    });
    expect((await call("PATCH", `/kontakte/${contactId}`, { taxTreatment: null })).body).toMatchObject({ taxTreatment: null, taxExemption: null });
  });

  it.each(["/rechnungen", "/angebote"])("ein neuer Entwurf (%s) beginnt mit der Vorgabe; der feste Satz gilt für alle Positionen", async (collection) => {
    const created = await call("POST", collection, { contactId, lines: [line] });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ taxTreatment: "bauleistung_13b", tax: 0 });
    expect(created.body.lines[0]).toMatchObject({ taxRate: 0 });

    // Eine eigene Angabe geht vor
    const eigene = await call("POST", collection, { contactId, taxTreatment: "regulaer", lines: [line] });
    expect(eigene.body).toMatchObject({ taxTreatment: "regulaer" });
    expect(eigene.body.lines[0]).toMatchObject({ taxRate: 1900 });
  });

  it("eine neue Vorlage beginnt mit der Vorgabe des Kunden", async () => {
    const created = await call("POST", "/rechnungen/wiederkehrend", {
      name: "Wartung",
      contactId,
      nextDate: "2027-01-31",
      recurrence: "P1M",
      lines: [{ ...line, unit: "Psch." }],
    });
    expect(created.status).toBe(201);
    const [row] = await sql`select tax_treatment, lines from recurring_invoices where id = ${created.body.id}`;
    expect(row).toMatchObject({ tax_treatment: "bauleistung_13b", lines: [expect.objectContaining({ taxRate: 0 })] });
  });

  it("lehnt Schadensersatz als Vorgabe ab wie die Auswahl am Kontakt; die bisherige Vorgabe bleibt", async () => {
    for (const [method, path] of [
      ["PATCH", `/kontakte/${contactId}`],
      ["POST", "/kontakte"],
    ] as const) {
      const abgelehnt = await call(method, path, { name: "Schaden Beispiel GmbH", taxTreatment: "nicht_steuerbar" });
      expect(abgelehnt.status).toBe(400);
      expect(JSON.stringify(abgelehnt.body)).toContain("keine Vorgabe je Kunde");
    }
    expect((await call("GET", `/kontakte/${contactId}`)).body).toMatchObject({ taxTreatment: "bauleistung_13b" });
    // Im Beleg selbst bleibt „nicht steuerbar“ wählbar
    const entwurf = await call("POST", "/rechnungen", { contactId, taxTreatment: "nicht_steuerbar", lines: [{ ...line, taxRate: 0 }] });
    expect(entwurf.status).toBe(201);
    expect(entwurf.body).toMatchObject({ taxTreatment: "nicht_steuerbar" });
  });

  it("ein PATCH an einem Kontakt mit schon gespeichertem Schadensersatz gelingt und lässt die unwirksame Vorgabe weg", async () => {
    // So konnte es die API vor der Sperre speichern
    await sql`update contacts set tax_treatment = 'nicht_steuerbar' where id = ${contactId}`;
    // Sie wirkt nicht, also zeigt die API keine
    expect((await call("GET", `/kontakte/${contactId}`)).body).toMatchObject({ taxTreatment: null });
    const geaendert = await call("PATCH", `/kontakte/${contactId}`, { name: "Bauträger Neu GmbH" });
    expect(geaendert.status).toBe(200);
    expect(geaendert.body).toMatchObject({ name: "Bauträger Neu GmbH", taxTreatment: null });
  });

  it("als Kleinunternehmer gilt eine Vorgabe nur, wenn § 19 sie zulässt", async () => {
    await sql`update company set kleinunternehmer = true`;
    const created = await call("POST", "/rechnungen", { contactId, lines: [{ ...line, taxRate: 0 }] });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ taxTreatment: "kleinunternehmer" });
  });
});
