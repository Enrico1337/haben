import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../../server/test-db.ts";
import { sichtbareAnlagen } from "@haben/core";
import { offenGrund } from "./-liste.ts";

/*
 * #530, aus dem TDD-Review in PR #3127: Offen kann ohne AfA auch nur die Entnahme beim Abgang sein (yearPlan.hasWork:
 * withdrawal.value), dann nennt der Status nicht die Privatnutzung. Ein E-Bike, ohne
 * Vorsteuer gekauft (Umsatzsteuer auf die Privatnutzung aus), voll abgeschrieben, wird 2026 ins Privatvermögen entnommen:
 * Die Privatnutzung ist 0 € (keine Entnahme nach § 6 Abs. 1 Nr. 4 Satz 6 EStG, keine Umsatzsteuer), offen ist nur die
 * Entnahme von 300 €.
 */

describe.skipIf(!testDatabaseUrl)("Status in der Liste, wenn nur die Entnahme beim Abgang offen ist (Postgres)", () => {
  let assets: typeof import("../../../server/modules/buchhaltung/assets.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    assets = await import("../../../server/modules/buchhaltung/assets.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("nennt nicht die Privatnutzung, wenn auf sie nichts zu buchen ist", async () => {
    await leeren(sql)`truncate asset_depreciations, assets, journal_lines, journal_entries, vat_returns, year_closings, company, seals,
      audit_log, audit_chain cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland) values (1, 'Testfirma', 'soll', 'SKR03', 'BY')`;

    // Januar 2018, 7 Jahre: Ende 2024 voll abgeschrieben; mit Restbuchwert 0 € übernommen (docs/anlagen.md, Übernahme)
    await assets.createAsset(actor, {
      name: "E-Bike",
      kind: "transport",
      method: "linear",
      acquisitionDate: "2018-01-15",
      cost: 8_400_00,
      usefulLifeMonths: 84,
      openingDate: "2025-01-01",
      openingBookValue: 0,
      disposalDate: "2026-06-30",
      disposalWithdrawal: { value: 300_00, inputVat: false },
      note: "",
      privateUse: { vehicle: "fahrrad", listPrice: 4_080_00, vat: false, withCostDeduction: true },
    });

    const [rad] = await assets.listAssets(2026);
    // Vorbedingung: sichtbar (Monate mit Privatnutzung), offen, Privatnutzung ohne Betrag, keine Zeile im Plan
    expect(rad).toMatchObject({ year: null, pending: true, privateUseYear: { months: [1, 2, 3, 4, 5, 6], withdrawal: 0, vat: 0 } });
    const grund = offenGrund(rad!);
    expect(grund).not.toBeNull();
    expect(grund).not.toBe("Privatnutzung nicht gebucht");
  }, 60_000);

  // Vorher auch ohne Fahrrad: offen und in „AfA … buchen“ gezählt, aber nicht in der Liste
  it("zeigt eine voll abgeschriebene Anlage, deren Entnahme im Jahr offen ist", async () => {
    await leeren(sql)`truncate asset_depreciations, assets, journal_lines, journal_entries, vat_returns, year_closings, company, seals,
      audit_log, audit_chain cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland) values (1, 'Testfirma', 'soll', 'SKR03', 'BY')`;
    // Notebook Januar 2023 für 1.800 €, 3 Jahre: Ende 2025 voll abgeschrieben, 2026 für 200 € ins Privatvermögen entnommen
    await assets.createAsset(actor, {
      name: "Notebook",
      kind: "edv",
      method: "linear",
      acquisitionDate: "2023-01-10",
      cost: 1_800_00,
      usefulLifeMonths: 36,
      openingDate: "2025-01-01",
      openingBookValue: 600_00,
      disposalDate: "2026-03-31",
      disposalWithdrawal: { value: 200_00, inputVat: true },
      note: "",
      privateUse: null,
    });
    const liste = await assets.listAssets(2026);
    expect(liste).toMatchObject([{ name: "Notebook", year: null, pending: true }]);
    expect(sichtbareAnlagen(liste, 2026).map((a) => a.name)).toEqual(["Notebook"]);
  }, 60_000);

  it("bleibt nach dem Buchen der Entnahme mit „Gebucht“ in der Liste des Jahres", async () => {
    await leeren(sql)`truncate asset_depreciations, assets, journal_lines, journal_entries, vat_returns, year_closings, company, seals,
      audit_log, audit_chain cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland) values (1, 'Testfirma', 'soll', 'SKR03', 'BY')`;
    // Wie in -liste-offen.test.ts: Notebook Januar 2023 für 1.800 €, 3 Jahre, 2025 noch 600 € AfA, 2026 für 200 € entnommen
    await assets.createAsset(actor, {
      name: "Notebook",
      kind: "edv",
      method: "linear",
      acquisitionDate: "2023-01-10",
      cost: 1_800_00,
      usefulLifeMonths: 36,
      openingDate: "2025-01-01",
      openingBookValue: 600_00,
      disposalDate: "2026-03-31",
      disposalWithdrawal: { value: 200_00, inputVat: true },
      note: "",
      privateUse: null,
    });
    await expect(assets.bookDepreciation(actor, 2025, "2025-12-15")).resolves.toEqual({ booked: 1, vehicles: 0 });

    // Vor dem Buchen offen und sichtbar
    const vorher = await assets.listAssets(2026);
    expect(sichtbareAnlagen(vorher, 2026).map((a) => a.name)).toEqual(["Notebook"]);
    expect(offenGrund(vorher[0]!)).toBe("Entnahme nicht gebucht");

    await expect(assets.bookDepreciation(actor, 2026, "2026-12-15")).resolves.toEqual({ booked: 1, vehicles: 0 });
    const nachher = await assets.listAssets(2026);
    expect(nachher).toMatchObject([{ name: "Notebook", year: null, pending: false, bookedYears: [2025, 2026] }]);
    expect(sichtbareAnlagen(nachher, 2026).map((a) => a.name)).toEqual(["Notebook"]);

    // Nur im gebuchten Jahr: nach dem Abgang und vor der Übernahme steht sie nicht mehr da
    const im2027 = await assets.listAssets(2027);
    expect(im2027).toMatchObject([{ name: "Notebook", year: null, closing: 0, pending: false, privateUseYear: null, bookedYears: [2025, 2026] }]);
    expect(sichtbareAnlagen(im2027, 2027)).toEqual([]);
    const im2024 = await assets.listAssets(2024);
    expect(im2024).toMatchObject([{ name: "Notebook", year: null, closing: null, pending: false, bookedYears: [2025, 2026] }]);
    expect(sichtbareAnlagen(im2024, 2024)).toEqual([]);
  }, 60_000);
});
