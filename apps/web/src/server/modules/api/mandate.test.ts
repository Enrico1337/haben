import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * REST-API für SEPA-Lastschriftmandate (#2637): Ein Fremdsystem liest die Mandate eines Kunden mit Status am Stichtag,
 * legt neue an und widerruft sie. Eigene Rechte mandate:lesen und mandate:schreiben; Wiederholungen legen nichts doppelt an.
 */

describe.skipIf(!testDatabaseUrl)("REST-API /api/v1/…/mandate (Postgres, #2637)", () => {
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;
  let year: number;

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    year = Number((await import("../../today.ts")).today().slice(0, 4));
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, sepa_mandate_files, sepa_mandate_revocations, sepa_mandates, invoice_lines, invoice_taxes,
      invoices, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, bank, glaeubiger_id)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Testbank', 'DE98ZZZ09999999999')`;
    [{ id: contactId }] = (await sql`insert into contacts (name) values ('Erika Mustermann') returning id`) as unknown as [{ id: string }];
  });

  type Scope = import("../mcp/index.ts").TokenScope;
  async function token(scopes: Scope[]) {
    await mcp.setMcpEnabled(actor, true);
    return (await mcp.createMcpToken({ name: "Abo-Plattform", days: 30, scopes }, new Date(), actor)).token;
  }

  type Json = Record<string, unknown> & { id: string; error?: { code: string; message: string; existingId?: string } };
  async function call(tokenValue: string, method: string, path: string, body?: unknown) {
    const response = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), Authorization: `Bearer ${tokenValue}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    const text = await response.text();
    return { status: response.status, headers: response.headers, json: text ? (JSON.parse(text) as Json) : null };
  }

  const mandat = (extra: Record<string, unknown> = {}) => ({
    reference: "ABO-1001",
    signedOn: `${year - 1}-03-02`,
    scheme: "CORE",
    firstSequence: "FRST",
    debtorName: "Erika Mustermann",
    debtorIban: "DE02 1203 0000 0000 2020 51",
    ...extra,
  });

  it("legt ein Mandat an (201), liefert es beim Kontakt mit Status am Stichtag und einzeln", async () => {
    const t = await token(["mandate:schreiben"]);
    const created = await call(t, "POST", `/kontakte/${contactId}/mandate`, mandat());
    expect(created.status).toBe(201);
    expect(created.headers.get("Location")).toBe(`/api/v1/mandate/${created.json!.id}`);
    expect(created.json).toMatchObject({
      angelegt: true,
      contactId,
      reference: "ABO-1001",
      signedOn: `${year - 1}-03-02`,
      scheme: "CORE",
      firstSequence: "FRST",
      lastCollectionBefore: null,
      debtorName: "Erika Mustermann",
      debtorIban: "DE02120300000000202051",
      debtorBic: "",
      hasFile: false,
      revocation: null,
      status: { valid: true, reason: null },
    });
    expect(created.json).not.toHaveProperty("createdBy");

    const list = await call(t, "GET", `/kontakte/${contactId}/mandate?am=${year - 1}-02-01`);
    expect(list.status).toBe(200);
    expect(list.json).toMatchObject({
      total: 1,
      data: [{ id: created.json!.id, status: { date: `${year - 1}-02-01`, valid: false, reason: "noch_nicht_gueltig", since: `${year - 1}-03-02` } }],
    });
    const gueltig = await call(t, "GET", `/mandate/${created.json!.id}?am=${year - 1}-06-30`);
    expect(gueltig.json).toMatchObject({ status: { date: `${year - 1}-06-30`, valid: true, reason: null, validUntil: `${year + 2}-03-01`, since: null } });
    const abgelaufen = await call(t, "GET", `/mandate/${created.json!.id}?am=${year + 2}-03-02`);
    expect(abgelaufen.json).toMatchObject({ status: { valid: false, reason: "abgelaufen", since: `${year + 2}-03-02`, validUntil: null } });
    // Ohne am gilt heute (deutscher Kalendertag)
    expect((await call(t, "GET", `/mandate/${created.json!.id}`)).json).toMatchObject({ status: { valid: true } });
  });

  it("steht im Änderungsprotokoll mit dem Token als Akteur, Anlage und Widerruf", async () => {
    const t = await token(["mandate:schreiben"]);
    const { id } = (await call(t, "POST", `/kontakte/${contactId}/mandate`, mandat())).json!;
    expect((await call(t, "POST", `/mandate/${id}/widerruf`, { revokedOn: `${year - 1}-09-30`, reason: "Bankwechsel" })).status).toBe(200);
    const [tokenRow] = await sql`select id from mcp_tokens`;
    // Das Änderungsprotokoll leert kein Test; nur die Zeilen dieses Mandats
    const audit = await sql`select table_name, actor from audit_log
      where (table_name = 'sepa_mandates' and new_value->>'id' = ${id}) or (table_name = 'sepa_mandate_revocations' and new_value->>'mandate_id' = ${id})
      order by seq`;
    expect(audit).toEqual([
      { table_name: "sepa_mandates", actor: `api:${tokenRow!.id}:Abo-Plattform` },
      { table_name: "sepa_mandate_revocations", actor: `api:${tokenRow!.id}:Abo-Plattform` },
    ]);
  });

  it("legt übernommene CORE- und B2B-Mandate mit letztem Einzug vor Haben an", async () => {
    const t = await token(["mandate:schreiben"]);
    const b2b = await call(
      t,
      "POST",
      `/kontakte/${contactId}/mandate`,
      mandat({ reference: "ABO-B2B", scheme: "B2B", firstSequence: "RCUR", lastCollectionBefore: `${year - 1}-05-02`, debtorBic: "cobadeffxxx" }),
    );
    expect(b2b.status).toBe(201);
    expect(b2b.json).toMatchObject({ scheme: "B2B", firstSequence: "RCUR", lastCollectionBefore: `${year - 1}-05-02`, debtorBic: "COBADEFFXXX" });
    // Der Verfall zählt ab dem letzten Einzug, nicht ab der Unterschrift
    expect((await call(t, "GET", `/mandate/${b2b.json!.id}?am=${year - 1}-06-01`)).json).toMatchObject({ status: { validUntil: `${year + 2}-05-01` } });
  });

  it("lehnt fachlich ab wie die Oberfläche (422 mit Grund) und prüft die Form (400)", async () => {
    const t = await token(["mandate:schreiben"]);
    const path = `/kontakte/${contactId}/mandate`;
    const ungueltig = await call(t, "POST", path, mandat({ debtorIban: "DE00120300000000202051" }));
    expect(ungueltig.status).toBe(422);
    expect(ungueltig.json!.error!.message).toBe("Die IBAN DE00120300000000202051 ist ungültig.");
    const vorEinzug = await call(t, "POST", path, mandat({ firstSequence: "FRST", lastCollectionBefore: `${year - 1}-04-01` }));
    expect(vorEinzug.status).toBe(422);
    expect(vorEinzug.json!.error!.message).toBe("Nach einem Einzug vor Haben ist der nächste eine Folgelastschrift.");
    expect((await call(t, "POST", path, mandat({ signedOn: `${year + 1}-01-01` }))).json!.error!.message).toBe(
      "Das Datum der Unterschrift liegt in der Zukunft.",
    );
    expect((await call(t, "POST", path, mandat({ scheme: "COR1" }))).status).toBe(400);
    expect((await call(t, "POST", path, mandat({ signedOn: `${year - 1}-02-30` }))).status).toBe(400);
    expect((await call(t, "POST", path, mandat({ unbekannt: 1 }))).status).toBe(400);
    await sql`update contacts set is_customer = false, is_supplier = true where id = ${contactId}`;
    const lieferant = await call(t, "POST", path, mandat());
    expect(lieferant.status).toBe(422);
    expect(lieferant.json!.error!.message).toBe("Ein Lastschriftmandat gibt es nur von Kunden.");
    expect((await sql`select count(*)::int as n from sepa_mandates`)[0]!.n).toBe(0);
  });

  it("Wiederholung: dieselben Angaben 200 mit dem vorhandenen, abweichende 409 mit existingId", async () => {
    const t = await token(["mandate:schreiben"]);
    const path = `/kontakte/${contactId}/mandate`;
    const first = await call(t, "POST", path, mandat());
    const again = await call(t, "POST", path, mandat({ debtorIban: "DE02120300000000202051" }));
    expect(again.status).toBe(200);
    expect(again.json).toMatchObject({ id: first.json!.id, angelegt: false });
    expect(again.headers.get("Location")).toBe(`/api/v1/mandate/${first.json!.id}`);

    const anders = await call(t, "POST", path, mandat({ debtorIban: "DE89370400440532013000" }));
    expect(anders.status).toBe(409);
    expect(anders.json!.error).toMatchObject({ code: "conflict", existingId: first.json!.id });
    expect(anders.json!.error!.message).toMatch(/ABO-1001/);
    expect((await sql`select count(*)::int as n from sepa_mandates`)[0]!.n).toBe(1);
  });

  it("nennt bei einer Referenz eines anderen Kontakts weder dessen Namen noch dessen Mandat", async () => {
    const t = await token(["mandate:schreiben"]);
    const [{ id: other }] = (await sql`insert into contacts (name) values ('Max Mustermann') returning id`) as unknown as [{ id: string }];
    await call(t, "POST", `/kontakte/${other}/mandate`, mandat());
    const fremd = await call(t, "POST", `/kontakte/${contactId}/mandate`, mandat());
    expect(fremd.status).toBe(409);
    expect(fremd.json!.error!.message).not.toMatch(/Max Mustermann/);
    expect(fremd.json!.error).not.toHaveProperty("existingId");
  });

  it("antwortet 404 für einen unbekannten Kontakt oder ein unbekanntes Mandat", async () => {
    const t = await token(["mandate:schreiben"]);
    const unbekannt = "00000000-0000-4000-8000-000000000000";
    expect((await call(t, "GET", `/kontakte/${unbekannt}/mandate`)).status).toBe(404);
    expect((await call(t, "POST", `/kontakte/${unbekannt}/mandate`, mandat())).status).toBe(404);
    expect((await call(t, "GET", `/mandate/${unbekannt}`)).status).toBe(404);
    expect((await call(t, "POST", `/mandate/${unbekannt}/widerruf`, { revokedOn: `${year - 1}-09-30` })).status).toBe(404);
    expect((await call(t, "GET", `/kontakte/${contactId}/mandate?am=gestern`)).status).toBe(400);
  });

  it("braucht eigene Rechte: lesen reicht nicht zum Anlegen, kein anderes Recht schließt sie ein (403)", async () => {
    const schreiben = await token(["mandate:schreiben"]);
    const { id } = (await call(schreiben, "POST", `/kontakte/${contactId}/mandate`, mandat())).json!;
    const lesen = await token(["mandate:lesen"]);
    expect((await call(lesen, "GET", `/kontakte/${contactId}/mandate`)).status).toBe(200);
    expect((await call(lesen, "GET", `/mandate/${id}`)).status).toBe(200);
    expect((await call(lesen, "POST", `/kontakte/${contactId}/mandate`, mandat({ reference: "ABO-1002" }))).status).toBe(403);
    expect((await call(lesen, "POST", `/mandate/${id}/widerruf`, { revokedOn: `${year - 1}-09-30` })).status).toBe(403);
    const andere = await token(["kontakte:schreiben", "rechnungen:entwuerfe", "uebersicht:lesen", "webhooks:verwalten"]);
    const verboten = await call(andere, "GET", `/kontakte/${contactId}/mandate`);
    expect(verboten.status).toBe(403);
    expect(verboten.json!.error!.message).toMatch(/mandate:lesen/);
    expect((await call(andere, "GET", `/mandate/${id}`)).status).toBe(403);
  });

  it("Widerruf: danach widerrufen, Wiederholung 200 ohne zweiten Widerruf, abweichend 422", async () => {
    const t = await token(["mandate:schreiben"]);
    const { id } = (await call(t, "POST", `/kontakte/${contactId}/mandate`, mandat())).json!;
    const vorher = await call(t, "POST", `/mandate/${id}/widerruf`, { revokedOn: `${year - 1}-02-28`, reason: "" });
    expect(vorher.status).toBe(422);
    expect(vorher.json!.error!.message).toBe("Der Widerruf liegt vor der Unterschrift.");

    const widerruf = { revokedOn: `${year - 1}-09-30`, reason: "Bankwechsel" };
    const revoked = await call(t, "POST", `/mandate/${id}/widerruf`, widerruf);
    expect(revoked.status).toBe(200);
    expect(revoked.json).toMatchObject({
      id,
      widerrufen: true,
      revocation: widerruf,
      status: { valid: false, reason: "widerrufen", since: widerruf.revokedOn },
    });
    const again = await call(t, "POST", `/mandate/${id}/widerruf`, widerruf);
    expect(again.status).toBe(200);
    expect(again.json).toMatchObject({ id, widerrufen: false, revocation: widerruf });
    const anders = await call(t, "POST", `/mandate/${id}/widerruf`, { ...widerruf, reason: "Kündigung" });
    expect(anders.status).toBe(422);
    expect(anders.json!.error!.message).toMatch(/schon widerrufen/);
    expect((await sql`select count(*)::int as n from sepa_mandate_revocations`)[0]!.n).toBe(1);
    expect((await call(t, "GET", `/mandate/${id}?am=${year - 1}-09-29`)).json).toMatchObject({ status: { valid: true } });
  });

  it("nach einem Widerruf per API wählt ein Lastschrift-Entwurf das Mandat nicht mehr", async () => {
    const t = await token(["mandate:schreiben", "rechnungen:entwuerfe"]);
    const { id } = (await call(t, "POST", `/kontakte/${contactId}/mandate`, mandat())).json!;
    const entwurf = {
      contactId,
      paymentMethod: "lastschrift",
      issueDate: `${year}-01-02`,
      lines: [{ description: "Abo Januar", quantity: 1000, unit: "Stk.", unitPrice: 1_900, taxRate: 1900 }],
    };
    const vorher = await call(t, "POST", "/rechnungen", entwurf);
    expect(vorher.status).toBe(201);
    expect(vorher.json).toMatchObject({ sepaMandateId: id });
    expect((await call(t, "POST", `/mandate/${id}/widerruf`, { revokedOn: `${year - 1}-12-31`, reason: "Kündigung" })).status).toBe(200);
    const nachher = await call(t, "POST", "/rechnungen", entwurf);
    expect(nachher.status).toBe(422);
    expect(nachher.json!.error!.message).toMatch(/kein gültiges Lastschriftmandat/);
  });

  it("Liste blättert mit limit und offset, das jüngste zuerst; total zählt alle", async () => {
    const t = await token(["mandate:schreiben"]);
    const path = `/kontakte/${contactId}/mandate`;
    await call(t, "POST", path, mandat({ reference: "ABO-ALT", signedOn: `${year - 2}-01-10` }));
    await call(t, "POST", path, mandat({ reference: "ABO-NEU", signedOn: `${year - 1}-01-10` }));
    await call(t, "POST", path, mandat({ reference: "ABO-MITTE", signedOn: `${year - 1}-01-05` }));
    const seite = await call(t, "GET", `${path}?limit=1&offset=1`);
    expect(seite.json).toMatchObject({ total: 3, limit: 1, offset: 1 });
    expect((seite.json!.data as { reference: string }[]).map((m) => m.reference)).toEqual(["ABO-MITTE"]);
    const rest = await call(t, "GET", `${path}?limit=2&offset=1`);
    expect((rest.json!.data as { reference: string }[]).map((m) => m.reference)).toEqual(["ABO-MITTE", "ABO-ALT"]);
    expect((await call(t, "GET", `${path}?offset=3`)).json).toMatchObject({ total: 3, data: [] });
  });

  it("zweiter Widerruf mit gleichem Grund, aber anderem Datum: 422, der erste bleibt", async () => {
    const t = await token(["mandate:schreiben"]);
    const { id } = (await call(t, "POST", `/kontakte/${contactId}/mandate`, mandat())).json!;
    expect((await call(t, "POST", `/mandate/${id}/widerruf`, { revokedOn: `${year - 1}-09-30`, reason: "Bankwechsel" })).status).toBe(200);
    const anderesDatum = await call(t, "POST", `/mandate/${id}/widerruf`, { revokedOn: `${year - 1}-10-31`, reason: "Bankwechsel" });
    expect(anderesDatum.status).toBe(422);
    expect(anderesDatum.json!.error!.message).toBe("Das Mandat ist schon widerrufen.");
    expect((await call(t, "GET", `/mandate/${id}`)).json).toMatchObject({ revocation: { revokedOn: `${year - 1}-09-30` } });
  });
});
