import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

describe.skipIf(!testDatabaseUrl)("Anlagenverzeichnis (Postgres)", () => {
  let assets: typeof import("./assets.ts");
  let documents: typeof import("../belege/documents.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    assets = await import("./assets.ts");
    documents = await import("../belege/documents.ts");
    reports = await import("../auswertungen/reports.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate asset_depreciations, assets, allocations, bank_transactions, bank_imports, bank_accounts,
      journal_lines, journal_entries, document_amounts, documents, cost_centers, company cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland) values (1, 'Testfirma', 'ist', 'SKR03', 'BY')`;
  });

  const takeover = {
    name: "VW Passat",
    kind: "kfz" as const,
    method: "linear" as const,
    acquisitionDate: "2024-01-10",
    cost: 3_600_000,
    usefulLifeMonths: 72,
    openingDate: "2026-01-01",
    openingBookValue: 2_400_000,
    disposalDate: null,
    note: "",
  };

  const linesOf = async (sourceId: string) =>
    (
      await sql`select e.date::text as date, l.account, l.debit, l.credit from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_id = ${sourceId} order by e.date, e.created_at, l.debit desc, l.credit desc`
    ).map((r) => ({ ...r }));

  async function bookCar(documentDate: string, serviceFrom: string | null = null) {
    const { id } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 7]), filename: "auto.jpg" });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Autohaus",
        supplierUstId: "",
        invoiceNumber: "A-1",
        documentDate,
        serviceFrom,
        dueDate: null,
        category: "anlage",
        payment: "privat",
        note: "",
        amounts: [{ taxRate: 1900, net: 3_600_000, tax: 684_000 }],
        asset: { name: "Tesla Model 3", kind: "kfz", method: "linear", usefulLifeMonths: 72 },
      }),
    );
    await documents.bookDocument(actor, id);
    return id;
  }

  it("Beleg mit Kategorie Anlagegut: Anlagekonto statt Aufwand, AfA in der EÜR", async () => {
    const id = await bookCar("2026-03-15");
    expect(await linesOf(id)).toEqual([
      { date: "2026-03-15", account: "0320", debit: 3_600_000, credit: 0 },
      { date: "2026-03-15", account: "1576", debit: 684_000, credit: 0 },
      { date: "2026-03-15", account: "1890", debit: 0, credit: 4_284_000 },
    ]);
    const [asset] = (await assets.listAssets(2026)).filter((a) => a.documentId === id);
    expect(asset).toMatchObject({ name: "Tesla Model 3", account: "0320", cost: 3_600_000, year: { depreciation: 500_000, closing: 3_100_000 } });

    const euer = await reports.euerForYear(2026);
    const amount = (key: string) => euer.ausgaben.find((l) => l.key === key)?.amount ?? 0;
    expect(amount("afa")).toBe(500_000);
    expect(amount("vorsteuer")).toBe(684_000);
    expect(amount("ausgabe:anlage")).toBe(0);
  });

  it("prüft den Satz nach der Lieferung im Vorjahr und lässt den Buchungstag der Anlage stehen", async () => {
    const id = await bookCar("2024-01-02", "2023-12-29");
    const car = (await assets.listAssets(2024)).find((a) => a.documentId === id)!;
    const privateUse = { listPrice: 6_500_000, drive: "elektro" as const, rate: 50 as const, vat: true };
    const updated = await assets.updateAsset(actor, car.id, { name: car.name, privateUse });
    expect(updated).toMatchObject({ acquisitionDate: "2024-01-02", privateUse });
    await expect(assets.updateAsset(actor, car.id, { name: car.name, privateUse: { ...privateUse, rate: 25 } })).rejects.toThrow("0,5 %");
  });

  it.each([
    ["2022-12-30", "2023-01-02", 2022, false],
    ["2023-01-02", "2022-12-30", 2023, true],
  ] as const)("Batterieabschlag beim Plug-in-Hybrid mit Beleg vom %s und Lieferung am %s", async (beleg, lieferung, jahr, zulaessig) => {
    const id = await bookCar(beleg, lieferung);
    const car = (await assets.listAssets(jahr)).find((a) => a.documentId === id)!;
    expect(await assets.getAsset(car.id)).toMatchObject({ privateUseDate: lieferung });
    const battery = { capacity: 9_800, firstRegistrationYear: 2022 };
    const privateUse = { listPrice: 4_500_000, drive: "hybrid" as const, rate: 100 as const, vat: true, battery };
    const update = assets.updateAsset(actor, car.id, { name: car.name, privateUse });
    if (zulaessig) await expect(update).resolves.toMatchObject({ acquisitionDate: beleg, privateUse });
    else await expect(update).rejects.toThrow("Batterieabschlag nur mit 1 %");
  });

  it("Beleg als Anlage braucht die Angaben zur Anlage", async () => {
    const { id } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 8]), filename: "x.jpg" });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Händler",
        supplierUstId: "",
        invoiceNumber: "",
        documentDate: "2026-03-15",
        dueDate: null,
        category: "anlage",
        payment: "bank",
        note: "",
        amounts: [{ taxRate: 1900, net: 90_000, tax: 17_100 }],
        asset: { name: "Monitor", kind: "edv", method: "gwg", usefulLifeMonths: null },
      }),
    );
    await expect(documents.bookDocument(actor, id)).rejects.toThrow("bis 800 €");
  });

  it("Übernahme: Eröffnung und AfA beim Buchen, danach gesperrt", async () => {
    const asset = await assets.createAsset(actor, takeover);
    await expect(assets.bookDepreciation(actor, 2026, "2026-10-02")).rejects.toThrow("ab dem 1. Dezember");
    expect(await assets.bookDepreciation(actor, 2026, "2026-12-05")).toEqual({ booked: 1, vehicles: 0 });
    expect(await linesOf(asset.id)).toEqual([
      { date: "2026-01-01", account: "0320", debit: 2_400_000, credit: 0 },
      { date: "2026-01-01", account: "9000", debit: 0, credit: 2_400_000 },
      { date: "2026-12-31", account: "4832", debit: 600_000, credit: 0 },
      { date: "2026-12-31", account: "0320", debit: 0, credit: 600_000 },
    ]);
    await expect(assets.bookDepreciation(actor, 2026, "2026-12-05")).rejects.toThrow("keine AfA");
    await expect(sql`update assets set cost = 1 where id = ${asset.id}`).rejects.toThrow("unveränderlich");
    await expect(assets.deleteAsset(actor, asset.id)).rejects.toThrow("nicht mehr gelöscht");
    await expect(assets.updateAsset(actor, asset.id, { name: "VW Passat", disposalDate: "2026-06-30" })).rejects.toThrow("schon gebucht");

    // Verkauf 2027: AfA bis März, Rest als Restbuchwert
    await assets.updateAsset(actor, asset.id, { name: "VW Passat Kombi", disposalDate: "2027-03-31" });
    await assets.bookDepreciation(actor, 2027, "2028-01-10");
    const lines = await linesOf(asset.id);
    expect(lines.slice(4)).toEqual([
      { date: "2027-03-31", account: "2310", debit: 1_650_000, credit: 0 },
      { date: "2027-03-31", account: "4832", debit: 150_000, credit: 0 },
      { date: "2027-03-31", account: "0320", debit: 0, credit: 1_650_000 },
      { date: "2027-03-31", account: "0320", debit: 0, credit: 150_000 },
    ]);
    const euer = await reports.euerForYear(2027);
    expect(euer.ausgaben.find((l) => l.key === "restbuchwert")?.amount).toBe(1_650_000);
  });

  it("frühere Jahre zuerst buchen", async () => {
    await assets.createAsset(actor, { ...takeover, openingDate: "2025-01-01", openingBookValue: 3_000_000 });
    // Ohne Fahrzeug ohne den Hinweis auf „In Haben ab“ (Review #3143)
    await expect(assets.bookDepreciation(actor, 2026, "2026-12-05")).rejects.toThrow(/^Zuerst die AfA früherer Jahre buchen: VW Passat \(2025\)\.$/);
  });

  it("nimmt als ersten Tag in Haben nur einen Monatsersten oder den Anschaffungstag (#2714)", async () => {
    await expect(
      assets.createAsset(actor, { ...takeover, acquisitionDate: "2025-10-01", openingDate: "2025-12-31", openingBookValue: 114_000 }),
    ).rejects.toThrow("Der 31.12.2025 ist der letzte Tag des Jahres: Nimm den 01.01.2026 als ersten Tag in Haben; der Restbuchwert gilt zum Vortag.");
    // Beim Wechsel unter dem Jahr ist der Anschaffungstag der erste Tag in Haben
    const asset = await assets.createAsset(actor, { ...takeover, acquisitionDate: "2026-08-14", openingDate: "2026-08-14", openingBookValue: 1_200_000 });
    expect(asset.openingDate).toBe("2026-08-14");
    await expect(assets.updateAsset(actor, asset.id, { name: "Passat", openingDate: "2026-12-31" })).rejects.toThrow("letzte Tag des Jahres");
  });

  it("gebuchte Anlage mit altem 31.12. bleibt in Bezeichnung und Notiz änderbar", async () => {
    const asset = await assets.createAsset(actor, takeover);
    // So hat Haben vor dieser Version gespeichert: der 31.12. als Übernahmestichtag
    await sql`update assets set opening_date = '2025-12-31' where id = ${asset.id}`;
    await assets.bookDepreciation(actor, 2025, "2026-01-05");
    const updated = await assets.updateAsset(actor, asset.id, { name: "Passat Kombi" });
    expect(updated.name).toBe("Passat Kombi");
  });

  it("Meldungen mit mehreren Gründen stehen ohne doppelten Punkt nebeneinander", async () => {
    const asset = await assets.createAsset(actor, { ...takeover, method: "sammelposten", cost: 90_000, usefulLifeMonths: null, openingBookValue: 60_000 });
    await expect(assets.updateAsset(actor, asset.id, { name: "Passat", cost: 120_000, openingDate: "2026-12-31" })).rejects.toThrow(
      "Der 31.12.2026 ist der letzte Tag des Jahres: Nimm den 01.01.2027 als ersten Tag in Haben; der Restbuchwert gilt zum Vortag, Sammelposten nur von 250,01 € bis 1.000 € netto.",
    );
  });

  it("nicht gebuchte Übernahme lässt sich ändern und löschen", async () => {
    const asset = await assets.createAsset(actor, takeover);
    const updated = await assets.updateAsset(actor, asset.id, { name: "Passat", openingBookValue: 2_300_000 });
    expect(updated.openingBookValue).toBe(2_300_000);
    await assets.deleteAsset(actor, asset.id);
    expect(await assets.listAssets(2026)).toEqual([]);
  });

  it("weist die AfA des Laptops im Zweckbetrieb aus (#3325)", async () => {
    await sql`update company set rechtsform = 'gmbh', sphaeren = true`;
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    const kost1Id = await createCostCenter(actor, { dimension: "kost1", code: "3", name: "Kurse", sphaere: "zweckbetrieb" });
    await assets.createAsset(actor, {
      ...takeover,
      name: "Laptop",
      kind: "edv",
      acquisitionDate: "2026-01-01",
      cost: 1800_00,
      openingBookValue: 1800_00,
      usefulLifeMonths: 36,
      kost1Id,
    });
    await assets.bookDepreciation(actor, 2026, "2026-12-05");
    const { sphaerenBericht } = await import("../auswertungen/index.ts");
    const bericht = await sphaerenBericht({ von: "2026-01-01", bis: "2026-12-31", seite: 1 });
    expect(bericht!.gruppen.find((g) => g.gruppe === "zweckbetrieb")?.aufwand).toBe(600_00);
  });

  it("übernimmt beide Dimensionen in die Aufwandzeile der AfA, auch wenn KOST1 inzwischen archiviert ist (#313)", async () => {
    const { assetInputSchema, assetUpdateSchema } = await import("./asset-schema.ts");
    const { createCostCenter, setCostCenterArchived } = await import("../kostenstellen/index.ts");
    const fahrzeugA = await createCostCenter(actor, { dimension: "kost1", code: "KFZ_A", name: "Fahrzeug A" });
    const fahrzeugB = await createCostCenter(actor, { dimension: "kost1", code: "KFZ_B", name: "Fahrzeug B" });
    const betrieb = await createCostCenter(actor, { dimension: "kost2", code: "AUSSENDIENST", name: "Außendienst" });
    const asset = await assets.createAsset(actor, assetInputSchema.parse({ ...takeover, kost1Id: fahrzeugA, kost2Id: betrieb }));
    expect(asset).toMatchObject({ kost1Id: fahrzeugA, kost2Id: betrieb });
    await assets.updateAsset(actor, asset.id, assetUpdateSchema.parse({ name: asset.name, kost1Id: fahrzeugB }));
    await setCostCenterArchived(actor, fahrzeugB, true);
    expect(await assets.updateAsset(actor, asset.id, { name: "Fahrzeug B übernommen", kost1Id: fahrzeugB })).toMatchObject({ kost1Id: fahrzeugB });
    expect(await assets.bookDepreciation(actor, 2026, "2026-12-05")).toEqual({ booked: 1, vehicles: 0 });
    const zeilen = await sql`select e.date::text as date, l.account, l.debit, l.credit, l.kost1, l.kost2
      from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_id = ${asset.id} order by e.date, l.debit desc, l.credit desc`;
    expect(zeilen).toEqual([
      { date: "2026-01-01", account: "0320", debit: 2_400_000, credit: 0, kost1: null, kost2: null },
      { date: "2026-01-01", account: "9000", debit: 0, credit: 2_400_000, kost1: null, kost2: null },
      { date: "2026-12-31", account: "4832", debit: 600_000, credit: 0, kost1: "KFZ_B", kost2: "AUSSENDIENST" },
      { date: "2026-12-31", account: "0320", debit: 0, credit: 600_000, kost1: null, kost2: null },
    ]);
    await expect(assets.updateAsset(actor, asset.id, { name: asset.name, kost1Id: fahrzeugA })).rejects.toThrow("Kostenstelle");
    await expect(sql`update assets set kost1_id = ${fahrzeugA} where id = ${asset.id}`).rejects.toThrow("unveränderlich");
  });

  it("weist archivierte oder der falschen Dimension zugehörige Kostenstellen bei neuen Anlagen zurück", async () => {
    const { createCostCenter, setCostCenterArchived } = await import("../kostenstellen/index.ts");
    const archived = await createCostCenter(actor, { dimension: "kost1", code: "ABGANG", name: "Archiviert" });
    const dim2 = await createCostCenter(actor, { dimension: "kost2", code: "STANDORT", name: "Standort" });
    await setCostCenterArchived(actor, archived, true);
    await expect(assets.createAsset(actor, { ...takeover, kost1Id: archived })).rejects.toThrow("archiviert");
    await expect(assets.createAsset(actor, { ...takeover, kost1Id: dim2 })).rejects.toThrow("KOST2");
  });

  it("sperrt die Kostenstellen der AfA vor dem Audit-Eintrag, wenn eine gleichzeitig umbenannt wird", async () => {
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    const kostenstelle = await createCostCenter(actor, { dimension: "kost1", code: "RENNEN", name: "Transport" });
    await assets.createAsset(actor, { ...takeover, name: "Frühere Anlage", acquisitionDate: "2023-01-10", cost: 2_400_000, openingBookValue: 1_200_000 });
    const anlage = await assets.createAsset(actor, { ...takeover, kost1Id: kostenstelle });
    const andere = postgres(testDatabaseUrl!, { max: 1 });
    let sperreSteht!: () => void;
    const gesperrt = new Promise<void>((resolve) => {
      sperreSteht = resolve;
    });
    try {
      const umbenannt = andere.begin(async (tx) => {
        const [sperrend] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
        await tx`select id from cost_centers where id = ${kostenstelle} for update`;
        sperreSteht();
        await vi.waitFor(
          async () => {
            const [lauf] = await sql`select exists (
              select from pg_stat_activity where ${sperrend!.pid} = any(pg_blocking_pids(pid))
            ) as wartet`;
            expect(lauf?.wartet).toBe(true);
          },
          { timeout: 5000 },
        );
        await tx`select set_config('haben.actor', ${actor}, true)`;
        await tx`update cost_centers set name = 'Transporter' where id = ${kostenstelle}`;
      });
      await gesperrt;
      const [ergebnis] = await Promise.all([assets.bookDepreciation(actor, 2026, "2026-12-05"), umbenannt]);
      expect(ergebnis).toEqual({ booked: 2, vehicles: 0 });
      expect(
        await sql`select l.kost1 from journal_lines l join journal_entries e on e.id = l.entry_id
        where e.source_id = ${anlage.id} and l.account = '4832'`,
      ).toEqual([{ kost1: "RENNEN" }]);
    } finally {
      await andere.end();
    }
  }, 30_000);

  it("lehnt bei der Übernahme eines Elektroautos 1 % ab und nennt den zulässigen Satz", async () => {
    const privateUse = { listPrice: 7_000_000, drive: "elektro" as const, rate: 100 as const, vat: true };
    const input = assets.assetInputSchema.parse({ ...takeover, privateUse });
    await expect(assets.createAsset(actor, input)).rejects.toThrow("Für dieses Elektroauto gilt ein Satz von 0,25 % je Monat.");
  });

  it("2019 angeschafft und bis Jahresende abgegeben: Der Viertelansatz galt noch nicht", async () => {
    const car = { ...takeover, acquisitionDate: "2019-01-01", openingDate: "2019-01-01", openingBookValue: takeover.cost, disposalDate: "2019-12-31" };
    const privateUse = { listPrice: 6_000_000, drive: "elektro" as const, rate: 50 as const, vat: true };
    const created = await assets.createAsset(actor, { ...car, privateUse });
    await expect(assets.updateAsset(actor, created.id, { name: car.name, privateUse: { ...privateUse, rate: 25 } })).rejects.toThrow("0,5 %");
  });

  it("2019 angeschafft, ab 2020 übernommen: Erst der erste Tag in Haben entscheidet, ob 2019 mitgerechnet wird", async () => {
    const car = { ...takeover, acquisitionDate: "2019-01-01", openingDate: "2019-01-01", openingBookValue: takeover.cost };
    const privateUse = { listPrice: 6_000_000, drive: "elektro" as const, rate: 100 as const, vat: true };
    await expect(assets.createAsset(actor, { ...car, privateUse })).rejects.toThrow("2019 monatlich 0,5 % und ab 2020 monatlich 0,25 %");
    const created = await assets.createAsset(actor, { ...car, privateUse: { ...privateUse, rate: 50 } });
    const change = assets.assetUpdateSchema.parse({ name: car.name, openingDate: "2020-01-01" });
    await expect(assets.updateAsset(actor, created.id, change)).rejects.toThrow("0,25 %");
  });

  it("prüft den gespeicherten Satz auch bei einer Änderung allein des Anschaffungsdatums", async () => {
    const privateUse = { listPrice: 7_000_000, drive: "elektro" as const, rate: 25 as const, vat: true };
    const car = await assets.createAsset(actor, { ...takeover, privateUse });
    const change = assets.assetUpdateSchema.parse({ name: car.name, acquisitionDate: "2023-12-31" });
    await expect(assets.updateAsset(actor, car.id, change)).rejects.toThrow("0,5 %");
    expect((await assets.getAsset(car.id))?.asset.acquisitionDate).toBe(takeover.acquisitionDate);
  });

  it("verlangt beim Wechsel der Anlagenart, die Privatnutzung ausdrücklich zu entfernen", async () => {
    const privateUse = { listPrice: 7_000_000, drive: "elektro" as const, rate: 25 as const, vat: true };
    const car = await assets.createAsset(actor, { ...takeover, privateUse });
    const change = assets.assetUpdateSchema.parse({ name: "Schreibtisch", kind: "buero" });
    await expect(assets.updateAsset(actor, car.id, change)).rejects.toThrow("nur für Fahrzeuge");
    const updated = await assets.updateAsset(actor, car.id, { ...change, privateUse: null });
    expect(updated).toMatchObject({ kind: "buero", privateUse: null });
  });

  async function carWithOldRate() {
    const car = await assets.createAsset(actor, takeover);
    await sql`update assets set private_use = '{"listPrice":4000000,"drive":"elektro","rate":100,"vat":true}' where id = ${car.id}`;
    return car;
  }

  it("liest einen alten Satz unverändert, verlangt beim Speichern die Korrektur und lässt sie zu", async () => {
    const car = await carWithOldRate();
    expect((await assets.getAsset(car.id))?.asset.privateUse).toMatchObject({ rate: 100 });
    await expect(assets.updateAsset(actor, car.id, assets.assetUpdateSchema.parse({ name: "Neuer Name" }))).rejects.toThrow("0,25 %");
    const privateUse = { listPrice: 4_000_000, drive: "elektro" as const, rate: 25 as const, vat: true };
    const corrected = await assets.updateAsset(actor, car.id, assets.assetUpdateSchema.parse({ name: car.name, privateUse }));
    expect(corrected.privateUse).toEqual(privateUse);
    const renamed = await assets.updateAsset(actor, car.id, assets.assetUpdateSchema.parse({ name: "Neuer Name" }));
    expect(renamed.privateUse).toEqual(privateUse);
    const removed = await assets.updateAsset(actor, car.id, assets.assetUpdateSchema.parse({ name: renamed.name, privateUse: null }));
    expect(removed.privateUse).toBeNull();
  });

  it("ein gesperrter alter Satz bleibt gebucht und blockiert die Änderung der Bezeichnung nicht", async () => {
    const car = await carWithOldRate();
    await assets.bookDepreciation(actor, 2026, "2026-12-05");
    const updated = await assets.updateAsset(actor, car.id, assets.assetUpdateSchema.parse({ name: "Umbenannt" }));
    expect(updated.privateUse).toMatchObject({ rate: 100 });
    const [row] = await sql`select private_use from asset_depreciations where asset_id = ${car.id}`;
    expect(row?.private_use).toBe(12 * 40_000);
    const removal = assets.assetUpdateSchema.parse({ name: updated.name, privateUse: null });
    await expect(assets.updateAsset(actor, car.id, removal)).rejects.toThrow("schon gebucht");
  });

  it("Sonder-AfA behält die Privatnutzung vor und nach der ersten Buchung (#3191)", async () => {
    const privateUse = { listPrice: 4_000_000, drive: "elektro", rate: 25, vat: true } as const;
    const car = await assets.createAsset(actor, { ...takeover, privateUse });
    const speichern = (jahr: number) =>
      assets.updateAsset(actor, car.id, assets.assetUpdateSchema.parse({ name: car.name, specialDepreciation: [{ year: jahr, amount: 10_000 }] }));
    expect((await speichern(2027)).privateUse).toEqual(privateUse);
    await assets.bookDepreciation(actor, 2026, "2026-12-05");
    expect((await speichern(2028)).privateUse).toEqual(privateUse);
  });

  it("Vor der ersten Buchung lässt sich die Privatnutzung ausdrücklich abwählen (#3191)", async () => {
    const car = await assets.createAsset(actor, { ...takeover, privateUse: { listPrice: 4_000_000, drive: "elektro", rate: 25, vat: true } });
    const ohne = await assets.updateAsset(actor, car.id, assets.assetUpdateSchema.parse({ name: car.name, privateUse: null }));
    expect(ohne.privateUse).toBeNull();
  });

  it("Elektroauto mit 0,25 %: Entnahme in EÜR, Umsatzsteuer vom vollen Listenpreis in der Voranmeldung, Buchung je Monat", async () => {
    const figures = await import("../umsatzsteuer/vat-figures.ts");
    const car = await assets.createAsset(actor, {
      ...takeover,
      name: "Tesla Model Y",
      privateUse: { listPrice: 5_890_000, drive: "elektro", rate: 25, vat: true },
    });
    const october = await figures.computeVatFigures({ year: 2026, month: 10 });
    expect(october.revenue.filter((r) => r.type === "entnahme")).toEqual([expect.objectContaining({ assetId: car.id, base: 47_120, tax: 8_953, rate: 1900 })]);
    expect(october).toMatchObject({ kz81: 47_120, tax81: 8_953 });

    const euer = await reports.euerForYear(2026);
    const amount = (key: string) => euer.einnahmen.find((l) => l.key === key)?.amount ?? 0;
    expect(amount("privateKfz")).toBe(12 * 14_700);
    expect(amount("ustEntnahmen")).toBe(12 * 8_953);

    await assets.bookDepreciation(actor, 2026, "2026-12-05");
    const [sums] = await sql`select count(*)::int as entries, sum(l.credit) filter (where l.account = '1776')::int as vat
      from journal_entries e join journal_lines l on l.entry_id = e.id where e.source_id = ${car.id} and e.description like 'Privatnutzung%'`;
    expect(sums).toMatchObject({ vat: 12 * 8_953 });
    const [row] = await sql`select private_use, private_use_vat from asset_depreciations where asset_id = ${car.id}`;
    expect(row).toMatchObject({ private_use: 12 * 14_700, private_use_vat: 12 * 8_953 });
    await expect(
      assets.updateAsset(actor, car.id, { name: "Tesla", privateUse: { listPrice: 5_000_000, drive: "elektro", rate: 25, vat: true } }),
    ).rejects.toThrow("Privatnutzung");
    // Bezeichnung und Notiz bleiben änderbar: Das Formular schickt dabei die gebuchte Privatnutzung unverändert mit (#3161)
    const gespeichert = await assets.updateAsset(actor, car.id, { ...takeover, name: "Tesla", note: "Winterreifen", privateUse: car.privateUse });
    expect(gespeichert).toMatchObject({ name: "Tesla", note: "Winterreifen", privateUse: { listPrice: 5_890_000, drive: "elektro", rate: 25, vat: true } });
  });

  it("Gebuchtes Jahr behält die gebuchte Privatnutzung, auch wenn Haben sie heute anders rechnet (#3123)", async () => {
    const auswertung = await import("./assets-auswertung.ts");
    const { euerAbgleich } = await import("../auswertungen/abgleich.ts");
    const car = await assets.createAsset(actor, {
      ...takeover,
      name: "Tesla Model Y",
      privateUse: { listPrice: 5_890_000, drive: "elektro", rate: 25, vat: true },
    });
    await assets.bookDepreciation(actor, 2026, "2026-12-05");
    // Altbestand: vor #3123 mit 0,25 % von 58.900 € gebucht, je Monat 0,25 € mehr; dazu 1 € mehr Umsatzsteuer, damit auch die
    // gebuchte Steuer gilt und nicht die heutige Rechnung. Sperren und Siegel ließen das sonst nicht zu
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update asset_depreciations set private_use = private_use + 12 * 25, private_use_vat = private_use_vat + 12 * 100
        where asset_id = ${car.id}`;
      for (const [account, column, mehr] of [
        ["8921", "credit", 25],
        ["1776", "credit", 100],
        ["1800", "debit", 125],
      ] as const) {
        const updated = await tx`update journal_lines l set ${tx(column)} = l.${tx(column)} + ${mehr} from journal_entries e
          where e.id = l.entry_id and e.source_id = ${car.id} and e.description like 'Privatnutzung%' and l.account = ${account}`;
        expect(updated.count).toBe(12);
      }
    });

    expect(await auswertung.withdrawalsForEuer(2026)).toMatchObject({ privateKfz: 12 * 14_725, ustEntnahmen: 12 * 9_053 });
    expect((await assets.listAssets(2026)).find((a) => a.id === car.id)?.privateUseYear).toMatchObject({ withdrawal: 12 * 14_725, vat: 12 * 9_053 });
    const { zeilen } = await euerAbgleich(2026);
    expect(zeilen.find((z) => z.posten === "Private Kfz-Nutzung")).toMatchObject({ journal: 12 * 14_725, quelle: 12 * 14_725 });
    expect(zeilen.find((z) => z.posten === "Umsatzsteuer auf die private Kfz-Nutzung")).toMatchObject({ journal: 12 * 9_053, quelle: 12 * 9_053 });
    // Mit einer noch offenen Anlage rechnet die EÜR aus dem Anlagenverzeichnis, die gebuchte zählt weiter wie gebucht
    await assets.createAsset(actor, { ...takeover, name: "Schreibtisch", kind: "buero" });
    expect((await assets.listAssets(2026)).filter((a) => a.pending).map((a) => a.name)).toEqual(["Schreibtisch"]);
    const euer = await reports.euerForYear(2026);
    const amount = (key: string) => euer.einnahmen.find((l) => l.key === key)?.amount ?? 0;
    expect([amount("privateKfz"), amount("ustEntnahmen")]).toEqual([12 * 14_725, 12 * 9_053]);
    // Das nächste Jahr ist offen und rechnet richtig
    expect(await auswertung.withdrawalsForEuer(2027)).toMatchObject({ privateKfz: 12 * 14_700, ustEntnahmen: 12 * 8_953 });
  });

  it("Privatnutzung nur bei Fahrzeugen, Kleinunternehmer ohne Umsatzsteuer", async () => {
    await expect(
      assets.createAsset(actor, { ...takeover, kind: "buero", privateUse: { listPrice: 100_000, drive: "elektro", rate: 25, vat: true } }),
    ).rejects.toThrow("nur für Fahrzeuge");
    await sql`update company set kleinunternehmer = true`;
    const car = await assets.createAsset(actor, { ...takeover, privateUse: { listPrice: 4_000_000, drive: "verbrenner", rate: 100, vat: true } });
    expect(car.privateUse?.vat).toBe(false);
  });

  it("Beleg mit Privatanteil: nur der betriebliche Teil zählt als Vorsteuer und Ausgabe", async () => {
    const figures = await import("../umsatzsteuer/vat-figures.ts");
    await sql`update company set private_shares = '{"telefon": 20}'::jsonb`;
    const { id } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9]), filename: "telekom.jpg" });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Telekom",
        supplierUstId: "",
        invoiceNumber: "T-1",
        documentDate: "2026-10-05",
        dueDate: null,
        category: "telefon",
        payment: "privat",
        note: "",
        privateShare: 20,
        amounts: [{ taxRate: 1900, net: 4_000, tax: 760 }],
      }),
    );
    await documents.bookDocument(actor, id);
    expect(await linesOf(id)).toEqual([
      { date: "2026-10-05", account: "4920", debit: 3_200, credit: 0 },
      { date: "2026-10-05", account: "1800", debit: 952, credit: 0 },
      { date: "2026-10-05", account: "1576", debit: 608, credit: 0 },
      { date: "2026-10-05", account: "1890", debit: 0, credit: 4_760 },
    ]);
    expect((await figures.computeVatFigures({ year: 2026, month: 10 })).kz66).toBe(608);
    const euer = await reports.euerForYear(2026);
    expect(euer.ausgaben.find((l) => l.key === "ausgabe:telefon")?.amount).toBe(3_200);
  });
});
