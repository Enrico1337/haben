import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Grenzfälle der externen Referenz am Kontakt (#3500) aus dem Review: Wiederholung bei archiviertem Kontakt und
 * gleichzeitiges Setzen derselben Referenz per PATCH an zwei Kontakten.
 */

describe.skipIf(!testDatabaseUrl)("REST-API: externe Referenz am Kontakt, Grenzfälle (Postgres, #3500)", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let schemas: typeof import("./contacts-schemas.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let token: string;

  const referenz = { externalSource: "abo", externalId: "K-4711" };

  beforeAll(async () => {
    sql = await setupTestDb();
    process.env.HABEN_SCHEDULER = "off";
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    stammdaten = await import("../stammdaten/index.ts");
    schemas = await import("./contacts-schemas.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate webhook_deliveries, webhooks, mcp_calls, mcp_tokens, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '72072', 'Tübingen', 'rechnung@example.com', '86/123/45678', 'BW',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    await mcp.setMcpEnabled(actor, true);
    const scopes: Scope[] = ["kontakte:lesen", "kontakte:schreiben"];
    token = (await mcp.createMcpToken({ name: "Abo", days: 30, scopes }, new Date(), actor)).token;
  });

  async function call(method: string, path: string, body?: object) {
    const response = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return { status: response.status, body: await response.json() };
  }

  it("liefert bei einer Wiederholung auch einen archivierten Kontakt unverändert mit 200 statt eines neuen", async () => {
    const neu = await call("POST", "/kontakte", { name: "Erika Mustermann", ...referenz });
    await stammdaten.setContactArchived(actor, neu.body.id, true);
    const nochmal = await call("POST", "/kontakte", { name: "Erika Musterfrau", ...referenz });
    expect(nochmal.status).toBe(200);
    expect(nochmal.body).toMatchObject({ id: neu.body.id, name: "Erika Mustermann", archived: true });
    expect(await sql`select count(*)::int as n from contacts`).toEqual([{ n: 1 }]);
  });

  it("lehnt die Referenz eines anderen Kontakts auch ohne Prüfung der API ab, ohne den Kontakt zu ändern", async () => {
    const vorhanden = await stammdaten.createContact(actor, kontakt("Erika Mustermann"), referenz);
    const anderer = await stammdaten.createContact(actor, kontakt("Max Mustermann"));
    await expect(stammdaten.updateContact(actor, anderer.id, kontakt("Max Mustermann", "Berlin"), referenz)).rejects.toThrow(
      "Diese Referenz trägt schon ein anderer Kontakt.",
    );
    expect(await sql`select id, ort, version, external_source from contacts order by name`).toEqual([
      { id: vorhanden.id, ort: "", version: 1, external_source: "abo" },
      { id: anderer.id, ort: "", version: 1, external_source: null },
    ]);
  });

  it("vergibt bei gleichzeitigem PATCH derselben Referenz an zwei Kontakte sie nur einmal und antwortet ohne 500", async () => {
    const a = await call("POST", "/kontakte", { name: "Erika Mustermann" });
    const b = await call("POST", "/kontakte", { name: "Max Mustermann" });
    const antworten = await Promise.all([call("PATCH", `/kontakte/${a.body.id}`, referenz), call("PATCH", `/kontakte/${b.body.id}`, referenz)]);
    const status = antworten.map((antwort) => antwort.status).sort();
    expect(status[0]).toBe(200);
    expect([409, 422]).toContain(status[1]);
    expect(await sql`select count(*)::int as n from contacts where external_source = 'abo'`).toEqual([{ n: 1 }]);
  });

  /** Eingabe wie aus dem Formular, mit den Vorgaben der API */
  function kontakt(name: string, ort = "") {
    return stammdaten.contactSchema.parse({ ...schemas.CONTACT_DEFAULTS, name, ort });
  }
});
