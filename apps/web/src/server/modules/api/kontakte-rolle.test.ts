import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Rolle der Kontakte über die REST-API (#3507): isCustomer und isSupplier lesen, GET /kontakte nach role filtern */

describe.skipIf(!testDatabaseUrl)("REST-API: Rolle der Kontakte (Postgres, #3507)", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  type Kontakt = { id: string; name: string; isCustomer: boolean; isSupplier: boolean };
  type Seite = { data: Kontakt[]; total: number; limit: number; offset: number };
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let token: string;
  const ids: Record<string, string> = {};

  const namen = (seite: { body: Seite }) => seite.body.data.map((kontakt) => kontakt.name);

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

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    stammdaten = await import("../stammdaten/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, contact_versions, contacts, company cascade`;
    await mcp.setMcpEnabled(actor, true);
    const scopes: Scope[] = ["kontakte:lesen", "kontakte:schreiben"];
    token = (await mcp.createMcpToken({ name: "Rolle", days: 30, scopes }, new Date(), actor)).token;
    const anlegen = async (name: string, rolle: { isCustomer: boolean; isSupplier: boolean }) => {
      const created = await call("POST", "/kontakte", { name, ...rolle });
      expect(created.status).toBe(201);
      ids[name] = created.body.id;
    };
    await anlegen("Papier GmbH", { isCustomer: false, isSupplier: true });
    await anlegen("Webshop-Kunden", { isCustomer: true, isSupplier: false });
    await anlegen("Anna Muster", { isCustomer: true, isSupplier: false });
    await anlegen("Tonwerk Beispiel GmbH", { isCustomer: true, isSupplier: true });
    await anlegen("Archiv Kundin Berta Beispiel", { isCustomer: true, isSupplier: false });
    await anlegen("Archiv Lager GmbH", { isCustomer: false, isSupplier: true });
    await stammdaten.setContactArchived(actor, ids["Archiv Kundin Berta Beispiel"]!, true);
    await stammdaten.setContactArchived(actor, ids["Archiv Lager GmbH"]!, true);
  });

  it("nennt isCustomer und isSupplier bei Liste, Einzelabruf, Anlegen und Ändern: Kunde, Lieferant und beides", async () => {
    const liste = await call("GET", "/kontakte");
    const rollen = Object.fromEntries(liste.body.data.map((k: Kontakt) => [k.name, [k.isCustomer, k.isSupplier]]));
    expect(rollen).toEqual({
      "Anna Muster": [true, false],
      "Papier GmbH": [false, true],
      "Tonwerk Beispiel GmbH": [true, true],
      "Webshop-Kunden": [true, false],
    });
    expect((await call("GET", `/kontakte/${ids["Papier GmbH"]}`)).body).toMatchObject({ isCustomer: false, isSupplier: true });
    expect((await call("GET", `/kontakte/${ids["Tonwerk Beispiel GmbH"]}`)).body).toMatchObject({ isCustomer: true, isSupplier: true });
    const geaendert = await call("PATCH", `/kontakte/${ids["Anna Muster"]}`, { isSupplier: true });
    expect(geaendert.body).toMatchObject({ isCustomer: true, isSupplier: true });
  });

  it("role=kunde liefert nur Kunden, role=lieferant nur Lieferanten; wer beides ist, steht in beiden", async () => {
    const kunden = await call("GET", "/kontakte?role=kunde");
    expect(kunden.status).toBe(200);
    expect(namen(kunden)).toEqual(["Anna Muster", "Tonwerk Beispiel GmbH", "Webshop-Kunden"]);
    expect(kunden.body.total).toBe(3);
    const lieferanten = await call("GET", "/kontakte?role=lieferant");
    expect(namen(lieferanten)).toEqual(["Papier GmbH", "Tonwerk Beispiel GmbH"]);
    expect(lieferanten.body.total).toBe(2);
  });

  it("ohne role bleibt die Liste, wie sie war: alle aktiven Kontakte", async () => {
    const alle = await call("GET", "/kontakte");
    expect(namen(alle)).toEqual(["Anna Muster", "Papier GmbH", "Tonwerk Beispiel GmbH", "Webshop-Kunden"]);
    expect(alle.body.total).toBe(4);
  });

  it("lässt sich mit q, archived, limit und offset kombinieren; total zählt die gefilterten Treffer", async () => {
    expect(namen(await call("GET", "/kontakte?role=kunde&q=muster"))).toEqual(["Anna Muster"]);
    expect(namen(await call("GET", "/kontakte?role=lieferant&q=muster"))).toEqual([]);
    expect(namen(await call("GET", "/kontakte?role=lieferant&q=gmbh"))).toEqual(["Papier GmbH", "Tonwerk Beispiel GmbH"]);

    const mitArchiv = await call("GET", "/kontakte?role=kunde&archived=true");
    expect(namen(mitArchiv)).toEqual(["Anna Muster", "Archiv Kundin Berta Beispiel", "Tonwerk Beispiel GmbH", "Webshop-Kunden"]);
    expect(mitArchiv.body.total).toBe(4);
    expect(namen(await call("GET", "/kontakte?role=lieferant&archived=true"))).toEqual(["Archiv Lager GmbH", "Papier GmbH", "Tonwerk Beispiel GmbH"]);

    const seite = await call("GET", "/kontakte?role=kunde&limit=2&offset=1");
    expect(namen(seite)).toEqual(["Tonwerk Beispiel GmbH", "Webshop-Kunden"]);
    expect(seite.body).toMatchObject({ total: 3, limit: 2, offset: 1 });
  });

  it("lehnt einen ungültigen Wert für role mit 400 und dem Feld ab", async () => {
    for (const wert of ["customer", "supplier", "Kunde", "alle", ""]) {
      const falsch = await call("GET", `/kontakte?role=${wert}`);
      expect(falsch.status).toBe(400);
      expect(falsch.body.error).toMatchObject({ code: "validation_failed" });
      expect(falsch.body.error.issues.map((issue: { path: string }) => issue.path)).toContain("role");
    }
  });
});
