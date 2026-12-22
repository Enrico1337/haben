import { depreciationSchedule } from "@haben/core";
import { describe, expect, it } from "vitest";
import mitKontoart from "../../test-fixtures/sevdesk/buchhaltung-1.0/asset-mit-kontoart.json" with { type: "json" };
import { mapSevAsset, sevAnlageRow } from "./anlagen.ts";
import { type SevAsset, sevAssetSchema } from "./types-anlagen.ts";

/*
 * Wechsel aus sevDesk mitten im Jahr (#472): Die Anlagen kommen zum 01.01., die offenen Posten zum Stichtag, etwa dem
 * 28.11.2026. Was dazwischen angeschafft wurde, steht samt Beleg und Vorsteuer in sevDesk; als Beleg in Haben gebucht,
 * zöge Haben die Vorsteuer ein zweites Mal. Erfundene Varianten des anonymisierten Pkw aus sevDesk 1.0.
 */

const ANLAGEN = "2026-01-01";
const pkw = sevAssetSchema.parse(mitKontoart.objects.find((a) => a.id === "ID_1"));
const am = (date: string) => `${date}T00:00:00+01:00`;
const variante = (patch: Partial<SevAsset>, ersterTag?: string) => mapSevAsset({ ...pkw, ...patch }, ANLAGEN, ersterTag);
const BELEG = "Am oder nach dem ersten Tag in Haben angeschafft: als Beleg mit der Kategorie Anlagegut buchen";

describe("Wechsel zum 1. Januar: offene Posten zum 31.12.2025", () => {
  const ersterTag = "2026-01-01";

  it("vor dem Stichtag angeschafft: Restbuchwert zum 01.01.", () => {
    const anlage = variante({ acquisitionDate: am("2025-12-31") }, ersterTag);
    expect(anlage).toMatchObject({ stand: "uebernehmen", openingDate: ANLAGEN, openingBookValue: 1_200_000 - Math.round(1_200_000 / 84) });
  });

  it("am und nach dem Stichtag angeschafft: als Beleg in Haben", () => {
    for (const date of ["2026-01-01", "2026-08-14"]) {
      expect(variante({ acquisitionDate: am(date) }, ersterTag)).toMatchObject({ stand: "ausgeschlossen", grund: BELEG });
    }
    // Ohne Wechselstichtag wie zum 1. Januar
    expect(variante({ acquisitionDate: am("2026-01-01") })).toMatchObject({ stand: "ausgeschlossen", grund: BELEG });
  });
});

describe("Wechsel mitten im Jahr: offene Posten zum 28.11.2026", () => {
  const ersterTag = "2026-11-29";

  it("vor dem 01.01. angeschafft: unverändert mit Restbuchwert zum 01.01.", () => {
    expect(variante({}, ersterTag)).toMatchObject({
      stand: "uebernehmen",
      openingDate: ANLAGEN,
      openingBookValue: 1_200_000 - Math.round((1_200_000 * 20) / 84),
    });
  });

  it("im Wechseljahr vor dem Stichtag angeschafft: zum Anschaffungstag ohne Beleg, AfA ab dem Anschaffungsmonat", () => {
    const anlage = variante({ acquisitionDate: am("2026-08-14") }, ersterTag);
    expect(anlage).toMatchObject({ stand: "uebernehmen", method: "linear", usefulLifeMonths: 84, openingDate: "2026-08-14", openingBookValue: 1_200_000 });
    expect(anlage.hinweise).toContain(
      "Im Jahr des Wechsels angeschafft: Beleg und Vorsteuer stehen in sevDesk, Haben übernimmt die Anlage ohne Beleg zum Anschaffungstag",
    );
    const row = sevAnlageRow(anlage, "kfz");
    expect(row).toMatchObject({ openingDate: "2026-08-14", openingBookValue: 1_200_000 });
    // § 7 Abs. 1 Satz 4 EStG: August bis Dezember, 5 von 84 Monaten
    const plan = depreciationSchedule({ ...row, opening: { date: row.openingDate, bookValue: row.openingBookValue } });
    expect(plan.slice(0, 2).map((r) => [r.year, r.depreciation])).toEqual([
      [2026, Math.round((1_200_000 * 5) / 84)],
      [2027, Math.round((1_200_000 * 17) / 84) - Math.round((1_200_000 * 5) / 84)],
    ]);
  });

  it("am Stichtag angeschafft: noch in sevDesk, ohne Beleg", () => {
    expect(variante({ acquisitionDate: am("2026-11-28") }, ersterTag)).toMatchObject({
      stand: "uebernehmen",
      openingDate: "2026-11-28",
      openingBookValue: 1_200_000,
    });
  });

  it("am ersten Tag in Haben und danach angeschafft: als Beleg in Haben", () => {
    for (const date of ["2026-11-29", "2026-12-03"]) {
      expect(variante({ acquisitionDate: am(date) }, ersterTag)).toMatchObject({ stand: "ausgeschlossen", grund: BELEG });
    }
  });

  it("Erster Tag in Haben erst im Folgejahr: was ab ihm angeschafft wurde, bleibt ein Beleg in Haben", () => {
    const anlage = mapSevAsset({ ...pkw, acquisitionDate: am("2026-12-05") }, "2027-01-01", ersterTag);
    expect(anlage).toMatchObject({ stand: "ausgeschlossen", grund: BELEG });
  });

  it("GWG im Wechseljahr: voll abgeschrieben im Anschaffungsjahr (§ 6 Abs. 2 EStG), von Haben", () => {
    const gwg = variante(
      { acquisitionDate: am("2026-03-02"), usefulLife: "0", status: "500", purchasePrice: "799.00", purchasePriceAccounting: "799.00" },
      ersterTag,
    );
    expect(gwg).toMatchObject({ stand: "uebernehmen", method: "gwg", usefulLifeMonths: null, openingDate: "2026-03-02", openingBookValue: 79_900 });
    const row = sevAnlageRow(gwg, "edv");
    const plan = depreciationSchedule({ ...row, opening: { date: row.openingDate, bookValue: row.openingBookValue } });
    expect(plan.map((r) => [r.year, r.depreciation])).toEqual([[2026, 79_900]]);
    // Ein GWG aus dem Vorjahr bleibt erledigt
    expect(
      variante({ acquisitionDate: am("2025-03-02"), usefulLife: "0", status: "500", purchasePrice: "799.00", purchasePriceAccounting: "799.00" }, ersterTag),
    ).toMatchObject({
      stand: "erledigt",
    });
  });

  it("im Wechseljahr angeschafft und vor dem Stichtag verkauft: übernehmen mit Hinweis zum Abgang", () => {
    const anlage = variante({ acquisitionDate: am("2026-02-01"), saleDate: am("2026-06-30") }, ersterTag);
    expect(anlage.stand).toBe("uebernehmen");
    expect(anlage.hinweise).toContain("In sevDesk am 30.06.2026 verkauft: Abgang nach dem Übernehmen auf der Seite der Anlage eintragen");
  });
});
