import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "./test-kontierung.ts";

/* Sphäre beim Buchen von Belegen (#3325): Vorschau, Hinweise, Bestandskonten und Belege, die auf den Kurs warten */
describe.skipIf(!testDatabaseUrl)("Sphäre beim Buchen von Belegen (Postgres, #3325)", () => {
  let sql: postgres.Sql;
  let documents: typeof import("./index.ts");
  let buchungsvorschau: typeof import("./buchungsvorschau.ts").buchungsvorschau;
  const actor = "beleg-sphaeren";
  let folge = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./index.ts");
    ({ buchungsvorschau } = await import("./buchungsvorschau.ts"));
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate document_cancellations, journal_lines, journal_entries, document_splits, document_amounts, documents, exchange_rates,
      year_closings, cost_centers, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform, sphaeren)
      values (1, 'Nordlicht gGmbH', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'soll', 'gmbh', true)`;
  });

  const eingabe = (extra: Record<string, unknown>) =>
    mitKontierung({
      supplierName: "Telekom Deutschland GmbH",
      supplierUstId: "",
      invoiceNumber: `R-${++folge}`,
      documentDate: "2026-09-15",
      dueDate: null,
      payment: "bank",
      note: "",
      amounts: [{ taxRate: 1900, net: 500_00, tax: 95_00 }],
      ...extra,
    } as never);
  async function beleg(input: ReturnType<typeof eingabe>) {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, ++folge % 256, 78]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `sphaere-${folge}.jpg` });
    await documents.updateDocument(actor, id, input);
    return id;
  }

  it.each(["SKR03", "SKR04"])("%s: Vorschau und Buchen nennen nur die Position mit Aufwand", async (kontenrahmen) => {
    await sql`update company set kontenrahmen = ${kontenrahmen}`;
    const input = eingabe({
      positions: [
        { category: "hardware", taxRate: 1900, net: 400_00 },
        { category: "telefon", taxRate: 1900, net: 100_00 },
      ],
    });
    const id = await beleg(input);
    expect(await buchungsvorschau(id, input)).toEqual({ problem: expect.stringMatching(/: Position 2 ohne Sphäre/) });
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/: Position 2 ohne Sphäre/);
  });

  it("REST-API und MCP nennen die fehlende Sphäre als offenen Punkt", async () => {
    const id = await beleg(eingabe({ category: "telefon" }));
    const offen = async () => {
      const api = await import("../api/documents.ts");
      const mcp = await import("../mcp/belege.ts");
      const anfrage = { actor, tokenName: "Test", tokenId: "test", scopes: [], params: { id }, query: {}, body: null };
      const rest = await api.getDocumentHandler({
        ...anfrage,
        baseUrl: "http://localhost:3000",
        today: "2026-10-05",
        finalizeSource: null,
        finalizeUnpaid: false,
      });
      return [(rest.body as { issues: string[] }).issues, (await mcp.beleg({ id }, (pfad) => pfad, "2026-10-05")).offenePunkte];
    };
    const hinweis = expect.stringContaining("Position 1 ohne Sphäre");
    expect(await offen()).toEqual([[hinweis], [hinweis]]);
    await sql`update company set sphaeren = false`;
    expect(await offen()).toEqual([[], []]);
  });

  it("hält einen Beleg in Fremdwährung gleich an, statt ihn erst mit dem Kurs scheitern zu lassen", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-20T10:00:00Z") });
    const cloud = {
      supplierName: "Example Cloud Inc.",
      documentDate: "2026-11-05",
      reverseCharge: "drittland",
      currency: "USD",
      exchangeRate: null,
      category: "fremdleistung",
      amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 1000_00, originalTax: 0 }],
    };
    const id = await beleg(eingabe(cloud));
    await expect(documents.bookDocument(actor, id)).rejects.toThrow("Position 1 ohne Sphäre");
    expect(await sql`select status from documents where id = ${id}`).not.toEqual([{ status: "wartend" }]);
    await sql`update company set sphaeren = false`;
    await documents.bookDocument(actor, id);
    expect(await sql`select status from documents where id = ${id}`).toEqual([{ status: "wartend" }]);
  });
});
