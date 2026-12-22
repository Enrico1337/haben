import { germanDay, sichtbareAnlagen, wirtschaftsjahrZu } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/* Anlagenverzeichnis über die REST-API lesen (#3467). Erfundene Daten. */

describe.skipIf(!testDatabaseUrl)("REST-API GET /anlagen (Postgres, #3467)", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let assets: typeof import("../buchhaltung/assets.ts");
  let documents: typeof import("../belege/documents.ts");
  let schemas: typeof import("./anlagen.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber') on conflict do nothing`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    assets = await import("../buchhaltung/assets.ts");
    documents = await import("../belege/documents.ts");
    schemas = await import("./anlagen.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, asset_depreciations, assets, cost_centers, allocations, bank_transactions, bank_imports,
      bank_accounts, journal_lines, journal_entries, document_amounts, documents, company cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland) values (1, 'Werkstatt Beispiel', 'ist', 'SKR03', 'BY')`;
    await mcp.setMcpEnabled(actor, true);
  }, 30_000);

  async function token(scopes: Scope[]) {
    return (await mcp.createMcpToken({ name: "Projektübersicht", days: 30, scopes }, new Date(), actor)).token;
  }

  async function get(tokenValue: string, path: string) {
    const response = await api.handleApiRequest(new Request(`http://localhost:3000/api/v1${path}`, { headers: { Authorization: `Bearer ${tokenValue}` } }));
    return { status: response.status, json: (await response.json()) as Record<string, unknown> };
  }

  let receipt = 10;
  /** Gebuchter Beleg mit der Kategorie Anlagegut; gibt Beleg und daraus entstandene Anlage zurück */
  async function kaufMitBeleg(date: string, net: number, asset: { name: string; kind: "sonstiges"; method: "linear" | "degressiv"; usefulLifeMonths: number }) {
    const { id } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, receipt++]), filename: `${asset.name}.jpg` });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Maschinenhandel",
        supplierUstId: "",
        invoiceNumber: `R-${receipt}`,
        documentDate: date,
        dueDate: null,
        category: "anlage",
        payment: "bank",
        note: "",
        amounts: [{ taxRate: 1900, net, tax: Math.round((net * 1900) / 10_000) }],
        asset,
      }),
    );
    await documents.bookDocument(actor, id);
    const [created] = await sql`select id from assets where document_id = ${id}`;
    return { documentId: id, assetId: created!.id as string };
  }

  it("verlangt das Recht anlagen:lesen; Belege lesen oder das Recht für KI-Assistenten reicht nicht", async () => {
    const { assetId } = await kaufMitBeleg("2026-03-10", 1_200_000, { name: "Fräse", kind: "sonstiges", method: "linear", usefulLifeMonths: 84 });
    for (const scopes of [["haben:lesen"], ["belege:lesen"]] as Scope[][]) {
      const ohne = await token(scopes);
      for (const path of ["/anlagen", `/anlagen/${assetId}`]) {
        const antwort = await get(ohne, path);
        expect(antwort.status, `${scopes[0]} ${path}`).toBe(403);
        expect(antwort.json).toMatchObject({ error: { code: "forbidden", message: expect.stringContaining("anlagen:lesen") } });
      }
    }
  });

  it("liefert dieselben Anlagen, AfA und Restbuchwerte wie das Anlagenverzeichnis, linear und degressiv", async () => {
    const fraese = await kaufMitBeleg("2026-03-10", 1_200_000, { name: "Fräse", kind: "sonstiges", method: "linear", usefulLifeMonths: 84 });
    const presse = await kaufMitBeleg("2025-07-01", 1_000_000, { name: "Presse", kind: "sonstiges", method: "degressiv", usefulLifeMonths: 120 });
    const t = await token(["anlagen:lesen"]);

    const antwort = await get(t, "/anlagen?year=2026");
    expect(antwort.status).toBe(200);
    const liste = schemas.assetListSchema.parse(antwort.json);
    expect(liste).toMatchObject({ year: 2026, total: 2, limit: 100, offset: 0 });

    // Das Beispiel aus dem Issue: 12.000 € netto im März, 7 Jahre linear
    expect(liste.data.find((a) => a.id === fraese.assetId)).toMatchObject({
      name: "Fräse",
      method: "linear",
      usefulLifeMonths: 84,
      cost: 1_200_000,
      acquisitionDate: "2026-03-10",
      status: "active",
      documentId: fraese.documentId,
      costCenters: { kost1: null, kost2: null },
      url: `http://localhost:3000/anlagen/${fraese.assetId}`,
      fiscalYear: { year: 2026, opening: 0, addition: 1_200_000, depreciation: 142_857, disposal: 0, closing: 1_057_143 },
    });

    // Gegen die Oberfläche: dieselbe Auswahl und dieselben Zahlen wie /anlagen?jahr=2026
    const oberflaeche = sichtbareAnlagen(await assets.listAssets(2026), 2026);
    expect(liste.data.map((a) => a.id)).toEqual(oberflaeche.map((a) => a.id));
    for (const a of oberflaeche) {
      const ausApi = liste.data.find((d) => d.id === a.id)!;
      expect(ausApi.fiscalYear.depreciation + ausApi.fiscalYear.specialDepreciation, a.name).toBe(
        (a.year?.depreciation ?? 0) + (a.year?.specialDepreciation ?? 0),
      );
      expect(ausApi.fiscalYear.closing, a.name).toBe(a.year?.closing ?? a.closing ?? 0);
      expect(ausApi.privateUse, a.name).toEqual(
        a.privateUseYear && { months: a.privateUseYear.months, withdrawal: a.privateUseYear.withdrawal, vat: a.privateUseYear.vat },
      );
      expect(ausApi.pending, a.name).toBe(a.pending);
    }
    const degressiv = liste.data.find((a) => a.id === presse.assetId)!;
    expect(degressiv).toMatchObject({ method: "degressiv", degressiveRate: expect.any(Number) });
    expect(degressiv.fiscalYear.opening).toBe(oberflaeche.find((a) => a.id === presse.assetId)!.year!.opening);

    // Wie die Spalte Status der Seite: offen bis zum Buchen der AfA, danach gebucht
    expect(liste.data.find((a) => a.id === fraese.assetId)).toMatchObject({ pending: true, privateUse: null });
    await assets.bookDepreciation(actor, 2025, "2026-12-01");
    await assets.bookDepreciation(actor, 2026, "2026-12-01");
    const gebucht = schemas.assetListSchema.parse((await get(t, "/anlagen?year=2026")).json);
    expect(gebucht.data.map((a) => a.pending)).toEqual([false, false]);
  });

  it("blättert in fester Reihenfolge, auch bei gleichem Datum und Namen", async () => {
    const erste = await kaufMitBeleg("2026-03-10", 1_200_000, { name: "Fräse", kind: "sonstiges", method: "linear", usefulLifeMonths: 84 });
    const zweite = await kaufMitBeleg("2026-03-10", 1_200_000, { name: "Fräse", kind: "sonstiges", method: "linear", usefulLifeMonths: 84 });
    const t = await token(["anlagen:lesen"]);
    const seite = async (offset: number) =>
      schemas.assetListSchema.parse((await get(t, `/anlagen?year=2026&limit=1&offset=${offset}`)).json).data.map((a) => a.id);

    const eins = await seite(0);
    // Eine Änderung zwischen zwei Seiten verschiebt die Zeile in Postgres; ohne feste Reihenfolge käme sie zweimal
    await sql`update assets set note = 'geändert' where id = ${eins[0]!}`;
    const zwei = await seite(1);
    // Bei gleichem Datum und Namen entscheidet die ID
    expect([...eins, ...zwei]).toEqual([erste.assetId, zweite.assetId].sort());
  });

  it("nennt in der Einzelansicht den Beleg und den Plan, am Beleg umgekehrt die Anlage", async () => {
    const { assetId, documentId } = await kaufMitBeleg("2026-03-10", 1_200_000, { name: "Fräse", kind: "sonstiges", method: "linear", usefulLifeMonths: 84 });
    const ohneAnlage = (await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 99]), filename: "strom.jpg" })).id;
    const t = await token(["anlagen:lesen", "belege:lesen"]);

    const anlage = await get(t, `/anlagen/${assetId}`);
    expect(anlage.status).toBe(200);
    const detail = schemas.assetDetailSchema.parse(anlage.json);
    expect(detail).toMatchObject({ id: assetId, documentId, account: "0490" });
    expect(detail.schedule[0]).toEqual({
      year: 2026,
      opening: 0,
      addition: 1_200_000,
      depreciation: 142_857,
      specialDepreciation: 0,
      disposal: 0,
      closing: 1_057_143,
    });
    // Der ganze Plan: 7 Jahre ab März 2026, die letzten zwei Monate 2033
    expect(detail.schedule.at(-1)).toMatchObject({ year: 2033, closing: 0 });

    expect((await get(t, `/belege/${documentId}`)).json).toMatchObject({ id: documentId, assetId });
    expect((await get(t, `/belege/${ohneAnlage}`)).json).toMatchObject({ id: ohneAnlage, assetId: null });

    expect((await get(t, "/anlagen/00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("filtert nach Stand: im Bestand oder abgegangen", async () => {
    const fraese = await kaufMitBeleg("2026-03-10", 1_200_000, { name: "Fräse", kind: "sonstiges", method: "linear", usefulLifeMonths: 84 });
    const alt = await assets.createAsset(actor, {
      name: "Alte Bohrmaschine",
      kind: "sonstiges",
      method: "linear",
      acquisitionDate: "2022-01-10",
      cost: 360_000,
      usefulLifeMonths: 72,
      openingDate: "2025-01-01",
      openingBookValue: 180_000,
      disposalDate: "2026-05-31",
      note: "",
    });
    const t = await token(["anlagen:lesen"]);
    const ids = async (year: number, status: string) =>
      schemas.assetListSchema.parse((await get(t, `/anlagen?year=${year}&status=${status}`)).json).data.map((a) => a.id);

    expect(await ids(2026, "active")).toEqual([fraese.assetId]);
    expect(await ids(2026, "disposed")).toEqual([alt.id]);
    // Im Jahr vor dem Abgang ist sie noch im Bestand
    expect(await ids(2025, "active")).toEqual([alt.id]);
    expect(await ids(2025, "disposed")).toEqual([]);
    expect((await get(t, "/anlagen?status=verkauft")).status).toBe(400);
  });

  it("nennt die Nummern beider Kostenstellen in Liste und Einzelansicht", async () => {
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    const kost1Id = await createCostCenter(actor, { dimension: "kost1", code: "KFZ_A", name: "Fahrzeug A" });
    const kost2Id = await createCostCenter(actor, { dimension: "kost2", code: "WERK", name: "Werk" });
    const { assetId } = await kaufMitBeleg("2026-03-10", 1_200_000, { name: "Fräse", kind: "sonstiges", method: "linear", usefulLifeMonths: 84 });
    const { assetUpdateSchema } = await import("../buchhaltung/asset-schema.ts");
    await assets.updateAsset(actor, assetId, assetUpdateSchema.parse({ name: "Fräse", kost1Id, kost2Id }));
    const t = await token(["anlagen:lesen"]);

    expect((await get(t, `/anlagen/${assetId}`)).json.costCenters).toEqual({ kost1: "KFZ_A", kost2: "WERK" });
    expect(schemas.assetListSchema.parse((await get(t, "/anlagen?year=2026")).json).data[0]!.costCenters).toEqual({ kost1: "KFZ_A", kost2: "WERK" });
  });

  it("liefert privateUse: null im Jahr ohne Privatnutzungsmonate (abgegangener Sammelposten-Fahrrad)", async () => {
    const fahrrad = await assets.createAsset(actor, {
      name: "Dienstrad",
      kind: "transport",
      method: "sammelposten",
      acquisitionDate: "2025-02-01",
      cost: 90_000,
      usefulLifeMonths: null,
      openingDate: "2025-02-01",
      openingBookValue: 90_000,
      disposalDate: "2025-11-30",
      privateUse: { vehicle: "fahrrad", listPrice: 100_000, vat: true, withCostDeduction: true },
      note: "",
    });
    const t = await token(["anlagen:lesen"]);

    // Im Abgangsjahr 2025 lief die Privatnutzung von Februar bis November (10 Monate)
    const jahr2025 = schemas.assetListSchema.parse((await get(t, "/anlagen?year=2025")).json);
    expect(jahr2025.data.find((a) => a.id === fahrrad.id)?.privateUse?.months).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);

    // Im Folgejahr 2026 läuft der Sammelposten weiter (§ 6 Abs. 2a Satz 3 EStG), aber ohne Privatnutzung -> null
    const jahr2026 = schemas.assetListSchema.parse((await get(t, "/anlagen?year=2026")).json);
    const eintrag2026 = jahr2026.data.find((a) => a.id === fahrrad.id);
    expect(eintrag2026).toMatchObject({
      status: "disposed",
      fiscalYear: { year: 2026, opening: 72_000, addition: 0, depreciation: 18_000, specialDepreciation: 0, disposal: 0, closing: 54_000 },
      privateUse: null,
    });
  });

  it("rechnet Abgang linear und Sammelposten korrekt und liefert Status in der Einzelansicht", async () => {
    // Linearer Abgang im Anschaffungsjahr: 12.000 € ab März, 84 Monate, Abgang August -> 6 Monate AfA = 85.714 Cent, Restbuchwert-Abgang = 1.114.286 Cent
    const lin = await assets.createAsset(actor, {
      name: "Abgangs-Fräse",
      kind: "sonstiges",
      method: "linear",
      acquisitionDate: "2026-03-10",
      cost: 1_200_000,
      usefulLifeMonths: 84,
      openingDate: "2026-03-10",
      openingBookValue: 1_200_000,
      disposalDate: "2026-08-15",
      note: "",
    });
    // Sammelposten mit Abgang im Folgejahr: läuft nach § 6 Abs. 2a Satz 3 EStG über 5 Jahre weiter
    const zukunftJahr = Number(germanDay().slice(0, 4)) + 1;
    const pool = await assets.createAsset(actor, {
      name: "Regalsystem",
      kind: "sonstiges",
      method: "sammelposten",
      acquisitionDate: `${zukunftJahr - 1}-02-01`,
      cost: 100_000,
      usefulLifeMonths: null,
      openingDate: `${zukunftJahr - 1}-02-01`,
      openingBookValue: 100_000,
      disposalDate: `${zukunftJahr}-06-30`,
      note: "",
    });
    const t = await token(["anlagen:lesen"]);

    const linDetail = schemas.assetDetailSchema.parse((await get(t, `/anlagen/${lin.id}`)).json);
    expect(linDetail.status).toBe("disposed");
    expect(linDetail.schedule).toEqual([
      { year: 2026, opening: 1_200_000, addition: 0, depreciation: 85_714, specialDepreciation: 0, disposal: 1_114_286, closing: 0 },
    ]);

    const poolDetail = schemas.assetDetailSchema.parse((await get(t, `/anlagen/${pool.id}`)).json);
    // Abgang liegt in der Zukunft -> Stand heute noch active
    expect(poolDetail.status).toBe("active");
    expect(poolDetail.schedule.map((r) => ({ year: r.year, depreciation: r.depreciation, disposal: r.disposal, closing: r.closing }))).toEqual([
      { year: zukunftJahr - 1, depreciation: 20_000, disposal: 0, closing: 80_000 },
      { year: zukunftJahr, depreciation: 20_000, disposal: 0, closing: 60_000 },
      { year: zukunftJahr + 1, depreciation: 20_000, disposal: 0, closing: 40_000 },
      { year: zukunftJahr + 2, depreciation: 20_000, disposal: 0, closing: 20_000 },
      { year: zukunftJahr + 3, depreciation: 20_000, disposal: 0, closing: 0 },
    ]);
  });

  it("berücksichtigt GmbH (Handelsplan), SKR04, Soll-Versteuerung und abweichendes Wirtschaftsjahr ohne year-Parameter", async () => {
    await sql`update company set rechtsform = 'gmbh', kontenrahmen = 'SKR04', versteuerung = 'soll', wirtschaftsjahr_beginn = 7 where id = 1`;
    const laufendesWj = wirtschaftsjahrZu(germanDay(), { beginnMonat: 7 }).jahr;
    const gmbhAnlage = await assets.createAsset(actor, {
      name: "CNC-Zentrum",
      kind: "sonstiges",
      method: "linear",
      acquisitionDate: `${laufendesWj - 1}-07-01`,
      cost: 1_000_000,
      usefulLifeMonths: 120,
      openingDate: `${laufendesWj - 1}-07-01`,
      openingBookValue: 1_000_000,
      disposalDate: null,
      note: "",
    });
    const { assetUpdateSchema } = await import("../buchhaltung/asset-schema.ts");
    await assets.updateAsset(
      actor,
      gmbhAnlage.id,
      assetUpdateSchema.parse({ name: "CNC-Zentrum", specialDepreciation: [{ year: laufendesWj, amount: 200_000 }] }),
    );
    const t = await token(["anlagen:lesen"]);

    // Ohne year gilt das laufende Wirtschaftsjahr
    const ohneJahr = schemas.assetListSchema.parse((await get(t, "/anlagen")).json);
    expect(ohneJahr.year).toBe(laufendesWj);
    expect(ohneJahr.data).toHaveLength(1);
    // SKR04 Anlagekonto 0690 und Handelsplan (ohne steuerliche Sonder-AfA)
    expect(ohneJahr.data[0]).toMatchObject({
      id: gmbhAnlage.id,
      account: "0690",
      fiscalYear: { year: laufendesWj, specialDepreciation: 0 },
    });

    const detail = schemas.assetDetailSchema.parse((await get(t, `/anlagen/${gmbhAnlage.id}`)).json);
    expect(detail.account).toBe("0690");
    expect(detail.schedule[0]?.specialDepreciation).toBe(0);
  });
});
