import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Externe Referenz am Kontakt (#3500): Ein Dienst findet seine Kontakte in Haben über Quelle und Kennung wieder, wie
 * bei Rechnungen und Belegen. Anlegen mit derselben Referenz liefert den vorhandenen Kontakt.
 */

describe.skipIf(!testDatabaseUrl)("REST-API: Kontakte mit externalSource und externalId (Postgres, #3500)", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let webhooks: typeof import("../webhooks/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let token: string;

  const referenz = { externalSource: "abo", externalId: "K-4711" };
  const gemeldet = async () => (await sql`select type, object_id from webhook_deliveries order by occurred_at, type`).map((r) => [r.type, r.object_id]);

  beforeAll(async () => {
    sql = await setupTestDb();
    process.env.HABEN_SCHEDULER = "off";
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    webhooks = await import("../webhooks/index.ts");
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

  it("legt mit Referenz an, liefert sie beim Lesen und gibt bei einer Wiederholung den vorhandenen Kontakt unverändert zurück", async () => {
    await webhooks.createWebhook(actor, { url: "http://127.0.0.1:1/haben", events: ["kontakt.angelegt", "kontakt.geaendert"] });
    const neu = await call("POST", "/kontakte", { name: "Erika Mustermann", ...referenz });
    expect(neu.status).toBe(201);
    expect(neu.body).toMatchObject(referenz);
    expect((await call("GET", `/kontakte/${neu.body.id}`)).body).toMatchObject(referenz);

    const nochmal = await call("POST", "/kontakte", { name: "Erika Musterfrau", ort: "Berlin", ...referenz });
    expect(nochmal.status).toBe(200);
    expect(nochmal.body).toMatchObject({ id: neu.body.id, name: "Erika Mustermann", ort: "", version: 1 });
    expect(await sql`select count(*)::int as n from contacts`).toEqual([{ n: 1 }]);
    // Die Wiederholung ändert nichts und meldet deshalb auch nichts
    expect(await gemeldet()).toEqual([["kontakt.angelegt", neu.body.id]]);
  });

  it("liefert ohne Referenz null in beiden Feldern", async () => {
    const neu = await call("POST", "/kontakte", { name: "Max Mustermann" });
    expect(neu.body).toMatchObject({ externalSource: null, externalId: null });
  });

  it("legt bei gleichzeitigem Anlegen mit derselben Referenz nur einen Kontakt an", async () => {
    const [a, b] = await Promise.all([
      call("POST", "/kontakte", { name: "Erika Mustermann", ...referenz }),
      call("POST", "/kontakte", { name: "Erika Mustermann", ...referenz }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.id).toBe(b.body.id);
    expect(await sql`select count(*)::int as n from contacts`).toEqual([{ n: 1 }]);
  });

  it("verlangt beide Felder zusammen und dieselben Regeln wie bei Rechnungen und Belegen", async () => {
    const nurQuelle = await call("POST", "/kontakte", { name: "Erika Mustermann", externalSource: "abo" });
    expect(nurQuelle.status).toBe(400);
    expect(nurQuelle.body.error.message).toContain("externalSource und externalId nur zusammen");
    expect((await call("POST", "/kontakte", { name: "Erika Mustermann", externalId: "K-1" })).status).toBe(400);
    expect((await call("POST", "/kontakte", { name: "Erika Mustermann", externalSource: "Abo Plattform", externalId: "K-1" })).status).toBe(400);
    expect((await call("POST", "/kontakte", { name: "Erika Mustermann", externalSource: "abo", externalId: "K\n1" })).status).toBe(400);
    expect(await sql`select count(*)::int as n from contacts`).toEqual([{ n: 0 }]);
  });

  it("lehnt die Quelle fremdsystem ab: reserviert für übernommene Daten", async () => {
    const neu = await call("POST", "/kontakte", { name: "Erika Mustermann", externalSource: "fremdsystem", externalId: "K-1" });
    expect(neu.status).toBe(400);
    expect(neu.body.error.message).toContain("reserviert für übernommene Daten");
    const kontakt = await call("POST", "/kontakte", { name: "Max Mustermann" });
    const geaendert = await call("PATCH", `/kontakte/${kontakt.body.id}`, { externalSource: " fremdsystem ", externalId: "K-1" });
    expect(geaendert.status).toBe(400);
    expect(geaendert.body.error.message).toContain("reserviert für übernommene Daten");
    expect(await sql`select count(*)::int as n from contacts where external_source is not null`).toEqual([{ n: 0 }]);
  });

  it("dieselbe Kennung aus einer anderen Quelle ist ein anderer Kontakt", async () => {
    const a = await call("POST", "/kontakte", { name: "Erika Mustermann", ...referenz });
    const b = await call("POST", "/kontakte", { name: "Erika Mustermann", externalSource: "shop", externalId: referenz.externalId });
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.id).not.toBe(b.body.id);
  });

  it("findet den Kontakt über die Referenz", async () => {
    const gesucht = await call("POST", "/kontakte", { name: "Erika Mustermann", ...referenz });
    await call("POST", "/kontakte", { name: "Erika Mustermann", externalSource: "abo", externalId: "K-4712" });
    await call("POST", "/kontakte", { name: "Max Mustermann" });
    const treffer = await call("GET", "/kontakte?externalSource=abo&externalId=K-4711");
    expect(treffer.body).toMatchObject({ total: 1, data: [{ id: gesucht.body.id, ...referenz }] });
    expect((await call("GET", "/kontakte?externalSource=abo")).body.total).toBe(2);
    expect((await call("GET", "/kontakte?externalSource=shop&externalId=K-4711")).body.total).toBe(0);
  });

  it("setzt, ersetzt und entfernt die Referenz per PATCH; sie bleibt über Versionen gleich und landet in der Version", async () => {
    await webhooks.createWebhook(actor, { url: "http://127.0.0.1:1/haben", events: ["kontakt.geaendert"] });
    const kontakt = await call("POST", "/kontakte", { name: "Erika Mustermann" });
    const id = kontakt.body.id;
    const gesetzt = await call("PATCH", `/kontakte/${id}`, referenz);
    expect(gesetzt.status).toBe(200);
    expect(gesetzt.body).toMatchObject({ ...referenz, version: 2 });
    expect(await gemeldet()).toEqual([["kontakt.geaendert", id]]);

    // Ein PATCH ohne die Felder lässt die Referenz stehen
    expect((await call("PATCH", `/kontakte/${id}`, { ort: "Berlin" })).body).toMatchObject({ ...referenz, ort: "Berlin", version: 3 });
    const versionen = await sql`select version, data->>'external_source' as quelle, data->>'external_id' as kennung
      from contact_versions where contact_id = ${id} order by version`;
    expect(versionen).toEqual([
      { version: 1, quelle: null, kennung: null },
      { version: 2, quelle: "abo", kennung: "K-4711" },
      { version: 3, quelle: "abo", kennung: "K-4711" },
    ]);

    expect((await call("PATCH", `/kontakte/${id}`, { externalSource: "shop", externalId: "S-1" })).body).toMatchObject({
      externalSource: "shop",
      externalId: "S-1",
    });
    expect((await call("PATCH", `/kontakte/${id}`, { externalSource: null, externalId: null })).body).toMatchObject({
      externalSource: null,
      externalId: null,
    });
    expect((await call("PATCH", `/kontakte/${id}`, { externalSource: null })).status).toBe(400);
    expect((await call("PATCH", `/kontakte/${id}`, { externalSource: "abo", externalId: null })).status).toBe(400);
  });

  it("lehnt per PATCH eine Referenz ab, die schon ein anderer Kontakt trägt, und nennt ihn", async () => {
    const vorhanden = await call("POST", "/kontakte", { name: "Erika Mustermann", ...referenz });
    const anderer = await call("POST", "/kontakte", { name: "Max Mustermann" });
    const konflikt = await call("PATCH", `/kontakte/${anderer.body.id}`, referenz);
    expect(konflikt.status).toBe(409);
    expect(konflikt.body.error).toMatchObject({ code: "conflict", existingId: vorhanden.body.id });
    // Dieselbe Referenz am eigenen Kontakt nochmal setzen ist kein Konflikt
    expect((await call("PATCH", `/kontakte/${vorhanden.body.id}`, { ...referenz, ort: "Köln" })).status).toBe(200);
  });

  it("sichert Paar und Eindeutigkeit auch in der Datenbank", async () => {
    await expect(sql`insert into contacts (name, external_source) values ('Erika Mustermann', 'abo')`).rejects.toThrow(/contacts_external_ref_pair/);
    await sql`insert into contacts (name, external_source, external_id) values ('Erika Mustermann', 'abo', 'K-1')`;
    await expect(sql`insert into contacts (name, external_source, external_id) values ('Max Mustermann', 'abo', 'K-1')`).rejects.toThrow(
      /contacts_external_ref/,
    );
  });
});
