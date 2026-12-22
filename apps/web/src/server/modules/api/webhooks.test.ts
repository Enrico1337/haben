import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { empfaengerStarten, type Empfaenger } from "../webhooks/test-empfaenger.ts";

/** Webhooks über die REST-API: ein Token verwaltet nur seine eigenen und abonniert nur, was es lesen darf */
describe.skipIf(!testDatabaseUrl)("REST-API /api/v1/webhooks (Postgres)", () => {
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let webhooks: typeof import("../webhooks/index.ts");
  let sql: postgres.Sql;
  let empfaenger: Empfaenger;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    process.env.HABEN_SCHEDULER = "off";
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber') on conflict do nothing`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    webhooks = await import("../webhooks/index.ts");
    webhooks.setAnstossenForTests(false);
    empfaenger = await empfaengerStarten();
  }, 30_000);

  afterAll(async () => {
    await empfaenger.close();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate webhook_deliveries, webhooks, mcp_calls, mcp_tokens cascade`;
    empfaenger.received.length = 0;
    empfaenger.status = 200;
  });

  type Scope = import("../mcp/index.ts").TokenScope;

  async function token(scopes: Scope[], name = "n8n") {
    await mcp.setMcpEnabled(actor, true);
    return (await mcp.createMcpToken({ name, days: 30, scopes }, new Date(), actor)).token;
  }

  async function call(tokenValue: string, method: string, path: string, body?: unknown) {
    const response = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${tokenValue}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    const text = await response.text();
    return { status: response.status, headers: response.headers, json: text ? JSON.parse(text) : null };
  }

  it("legt einen Webhook an, zeigt das Secret nur dabei und listet nur die des eigenen Tokens", async () => {
    const t = await token(["webhooks:verwalten", "rechnungen:lesen", "kontakte:schreiben"]);
    const created = await call(t, "POST", "/webhooks", {
      url: empfaenger.url,
      events: ["rechnung.bezahlt", "kontakt.angelegt"],
      description: "n8n: Haben Trigger",
    });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({
      url: empfaenger.url,
      events: ["rechnung.bezahlt", "kontakt.angelegt"],
      description: "n8n: Haben Trigger",
      enabled: true,
      secret: expect.stringMatching(/^whsec_/),
    });
    expect(created.headers.get("Location")).toBe(`/api/v1/webhooks/${created.json.id}`);

    // In den Einstellungen angelegt: gehört keinem Token, die API sieht ihn nicht
    const eigener = await webhooks.createWebhook(actor, { url: empfaenger.url, events: ["beleg.gebucht"] });
    const liste = await call(t, "GET", "/webhooks");
    expect(liste.status).toBe(200);
    expect(liste.json.data.map((w: { id: string }) => w.id)).toEqual([created.json.id]);
    expect(JSON.stringify(liste.json)).not.toContain("whsec_");
    expect((await call(t, "GET", `/webhooks/${created.json.id}`)).json).not.toHaveProperty("secret");
    expect((await call(t, "GET", `/webhooks/${eigener.webhook.id}`)).status).toBe(404);
    expect((await call(t, "DELETE", `/webhooks/${eigener.webhook.id}`)).status).toBe(404);

    // Ein anderes Token sieht ihn auch nicht
    const anderes = await token(["webhooks:verwalten"], "Zapier");
    expect((await call(anderes, "GET", "/webhooks")).json.data).toEqual([]);

    expect((await call(t, "DELETE", `/webhooks/${created.json.id}`)).status).toBe(204);
    expect((await call(t, "GET", "/webhooks")).json.data).toEqual([]);
  });

  it("zeigt, ob Haben an den Webhook sendet, etwa nicht mehr nach einem Umzug auf eine andere Adresse", async () => {
    const t = await token(["webhooks:verwalten", "rechnungen:lesen"]);
    const created = await call(t, "POST", "/webhooks", { url: empfaenger.url, events: ["rechnung.bezahlt"] });
    expect(created.json).toMatchObject({ enabled: true, deliverable: true });
    await sql`update webhooks set haben_url = 'https://alt.example.de'`;
    expect((await call(t, "GET", `/webhooks/${created.json.id}`)).json).toMatchObject({ enabled: true, deliverable: false });
    expect((await call(t, "GET", "/webhooks")).json.data).toEqual([expect.objectContaining({ deliverable: false })]);
  });

  it("abonniert nur Ereignisse zu Daten, die das Token lesen darf", async () => {
    const t = await token(["webhooks:verwalten", "rechnungen:lesen"]);
    const abgelehnt = await call(t, "POST", "/webhooks", { url: empfaenger.url, events: ["rechnung.bezahlt", "beleg.gebucht"] });
    expect(abgelehnt.status).toBe(403);
    expect(abgelehnt.json.error.message).toContain("beleg.gebucht");
    expect(abgelehnt.json.error.message).toContain("belege:lesen");
    expect(await sql`select 1 from webhooks`).toHaveLength(0);
    const nurBelege = await token(["webhooks:verwalten", "belege:lesen"], "belege");
    expect((await call(nurBelege, "POST", "/webhooks", { url: empfaenger.url, events: ["rechnung.zahlung"] })).status).toBe(403);

    const ohneRecht = await token(["rechnungen:lesen"], "ohne");
    expect((await call(ohneRecht, "GET", "/webhooks")).status).toBe(403);
  });

  it("prüft Adresse und Ereignisse", async () => {
    const t = await token(["webhooks:verwalten", "rechnungen:lesen"]);
    expect((await call(t, "POST", "/webhooks", { url: "ftp://example.com", events: ["rechnung.bezahlt"] })).status).toBe(400);
    expect((await call(t, "POST", "/webhooks", { url: empfaenger.url, events: [] })).status).toBe(400);
    expect((await call(t, "POST", "/webhooks", { url: empfaenger.url, events: ["rechnung.gibtsnicht"] })).status).toBe(400);
  });

  it("sendet ein signiertes Testereignis", async () => {
    const t = await token(["webhooks:verwalten", "rechnungen:lesen"]);
    const { json } = await call(t, "POST", "/webhooks", { url: empfaenger.url, events: ["rechnung.bezahlt"] });
    // Ohne Body, wie die OpenAPI-Beschreibung den Aufruf beschreibt
    const test = await call(t, "POST", `/webhooks/${json.id}/test`);
    expect(test).toMatchObject({ status: 200, json: { ok: true, httpStatus: 200, error: null } });
    expect(JSON.parse(empfaenger.received[0]!.body)).toMatchObject({ type: "webhook.test" });

    empfaenger.status = 500;
    expect((await call(t, "POST", `/webhooks/${json.id}/test`, {})).json).toEqual({ ok: false, httpStatus: 500, error: "HTTP 500" });
  });

  it("nennt im Testergebnis nur grobe Gründe, nichts über das Netz hinter Haben", async () => {
    const t = await token(["webhooks:verwalten", "rechnungen:lesen"]);
    const { json } = await call(t, "POST", "/webhooks", { url: "http://127.0.0.1:1/zu", events: ["rechnung.bezahlt"] });
    expect((await call(t, "POST", `/webhooks/${json.id}/test`)).json).toEqual({ ok: false, httpStatus: null, error: "Nicht erreichbar" });

    const gesperrt = await call(t, "POST", "/webhooks", { url: "http://169.254.169.254/latest/meta-data", events: ["rechnung.bezahlt"] });
    expect(gesperrt.status).toBe(422);
    expect(gesperrt.json.error.message).toContain("gesperrt");
  });

  it("jede Ereignisart hat ihren Lesepfad in der API mit genau ihrem Leserecht", async () => {
    const { API_ROUTES } = await import("./routes.ts");
    const { TOKEN_SCOPES } = await import("../mcp/tokens.ts");
    const { WEBHOOK_EREIGNISSE } = await import("../webhooks/index.ts");
    // Sonst zeigt data.url ins Leere oder kein Token darf die Art abonnieren
    for (const [art, { pfad, recht }] of Object.entries(WEBHOOK_EREIGNISSE)) {
      expect.soft(API_ROUTES.find((r) => r.method === "GET" && r.path === `/${pfad}/{id}`)?.scope, art).toBe(recht);
      expect.soft(TOKEN_SCOPES, art).toContain(recht);
    }
  });

  it("beschreibt die Endpunkte in der OpenAPI-Beschreibung", async () => {
    const { openApiDocument } = await import("./openapi.ts");
    const doc = openApiDocument() as { paths: Record<string, unknown>; components: { schemas: Record<string, unknown> } };
    expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining(["/webhooks", "/webhooks/{id}", "/webhooks/{id}/test"]));
    expect(doc.components.schemas).toHaveProperty("WebhookCreated");
  });
});
