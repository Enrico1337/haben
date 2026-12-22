import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/* Werkzeug `euer` mit und ohne Betrieb (#484, Stufe 3): Ohne Angabe wie bisher, mit Angabe die Zeilen des Betriebs und `ohneZuordnung`. */

describe.skipIf(!testDatabaseUrl)("MCP euer je Betrieb (Postgres, #484)", { timeout: 30_000 }, () => {
  let sql: postgres.Sql;
  let euer: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  let pv: string;
  const actor = "mcp-euer-betriebe";

  beforeAll(async () => {
    sql = await setupTestDb();
    const { JAHRESERKLAERUNG_TOOLS } = await import("./jahreserklaerung.ts");
    const tool = JAHRESERKLAERUNG_TOOLS.find((t) => t.name === "euer")!;
    euer = async (args) => (await tool.run(args as never, { today: "2026-03-01" })) as Record<string, unknown>;
    const documents = await import("../belege/documents.ts");
    await leeren(
      sql,
    )`truncate journal_lines, journal_entries, document_amounts, document_splits, documents, cost_centers, betriebe, bank_transactions, bank_imports, bank_accounts, allocations, company cascade`;
    await sql`insert into company (id, name, rechtsform, mehrere_betriebe, strasse, plz, ort, steuernummer, bundesland, kontenrahmen, versteuerung, einkunftsart, taetigkeit, kleinunternehmer)
      values (1, 'Testfirma', 'einzelunternehmen', true, 'Musterstraße 1', '77815', 'Bühl', '35/123/45678', 'BW', 'SKR03', 'ist', 'selbstaendig', 'Beratung', false)`;
    await sql`insert into betriebe (name, einkunftsart, is_fallback, created_by) values ('Beratung', 'selbstaendig', true, 'test')`;
    pv = (
      await sql<
        { id: string }[]
      >`insert into betriebe (name, einkunftsart, is_fallback, created_by) values ('Photovoltaik', 'gewerbe', false, 'test') returning id`
    )[0]!.id;
    const [kpv] = await sql<
      { id: string }[]
    >`insert into cost_centers (dimension, code, name, betrieb_id, created_by) values ('kost1', 'KPV', 'KPV', ${pv}, 'test') returning id`;
    const { id } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]), filename: "b.jpg" });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Stadtwerke",
        supplierUstId: "",
        invoiceNumber: "E-1",
        documentDate: "2026-02-10",
        dueDate: null,
        category: "software",
        payment: "privat",
        note: "",
        amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
        positions: [{ category: "software", taxRate: 1900, net: 10_000, kost1Id: kpv!.id }],
      } as never),
    );
    await documents.bookDocument(actor, id);
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("ohne betrieb: die gemeinsame EÜR wie bisher, mit Monatswerten und ohne Betriebsangaben", async () => {
    const gemeinsam = await euer({ jahr: 2026 });
    expect(gemeinsam).toHaveProperty("monate");
    expect(gemeinsam).not.toHaveProperty("betrieb");
    expect(gemeinsam).not.toHaveProperty("ohneZuordnung");
    expect(gemeinsam.gewinn).toBe(-119);
  });

  it("mit betrieb (Name oder id): die Zeilen des Betriebs und ohneZuordnung", async () => {
    for (const angabe of ["Photovoltaik", pv]) {
      const je = await euer({ jahr: 2026, betrieb: angabe });
      expect(je).toMatchObject({ jahr: 2026, betrieb: "Photovoltaik", gewinn: -119, ohneZuordnung: 0 });
    }
    expect(await euer({ jahr: 2026, betrieb: "Beratung" })).toMatchObject({ betrieb: "Beratung", gewinn: 0, ohneZuordnung: 0 });
  });

  it("ein unbekannter Betrieb ist ein Fehler mit den Namen der Betriebe", async () => {
    await expect(euer({ jahr: 2026, betrieb: "Gibtsnicht" })).rejects.toThrow(/Photovoltaik/);
  });
});
