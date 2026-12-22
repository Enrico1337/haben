import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { faelle13b, leer13b } from "../auswertungen/test-13b-vorher.ts";

/*
 * § 13b Abs. 1 UStG mit Leistung in einem Monat nach dem Belegmonat (#2181): Die Steuer entsteht mit Ablauf des Monats
 * der Leistung, wird vorher gezahlt, insoweit mit Ablauf des Monats der Zahlung (§ 13b Abs. 4 Satz 2 UStG, UStAE 13b.12
 * Abs. 3). Gebucht wird der Beleg zum Belegdatum mit der Steuer auf Parkkonten; eine Umbuchung zum Ablauf des Monats der
 * Leistung bzw. anteilig zur Zahlung bringt sie in die Voranmeldung. Erfundener Fall: Cloud-Dienst aus dem EU-Ausland
 * für Dezember 2026, Rechnung vom 20.11.2026, 1.000,00 € netto, 190,00 € Steuer.
 */
describe.skipIf(!testDatabaseUrl)("§ 13b mit Leistung nach dem Belegmonat (#2181)", () => {
  let sql: postgres.Sql;
  let f: ReturnType<typeof faelle13b>;
  let umsatzsteuer: typeof import("./index.ts");
  let db: typeof import("../../db/index.ts").db;
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let vorgang: typeof import("../auswertungen/abgleich-vorgang.ts");
  const actor = "entstehung-13b-vorher";

  beforeAll(async () => {
    sql = await setupTestDb();
    f = faelle13b(sql, actor);
    umsatzsteuer = await import("./index.ts");
    db = (await import("../../db/index.ts")).db;
    abgleich = await import("../auswertungen/abgleich.ts");
    vorgang = await import("../auswertungen/abgleich-vorgang.ts");
  }, 60_000);

  afterEach(() => vi.useRealTimers());

  afterAll(async () => {
    await sql?.end();
  });

  const voll = { ...leer13b, kz46: 100_000, kz47: 19_000, kz67: 19_000 };

  /** Journal, Erläuterung, EÜR und Vorgänge ohne Abweichung in den Monaten */
  async function ohneAbweichung(monate: [number, number][]) {
    for (const [year, month] of monate) {
      const v = await abgleich.vatAbgleich({ year, month });
      expect(
        v.zeilen.filter((z) => z.journal !== z.quelle),
        `${year}-${month}`,
      ).toEqual([]);
    }
    for (const year of new Set(monate.map(([y]) => y))) {
      expect(
        (await abgleich.euerAbgleich(year)).zeilen.filter((z) => z.journal !== z.quelle),
        `EÜR ${year}`,
      ).toEqual([]);
      expect(await vorgang.vorgangZeilen(year), `Vorgänge ${year}`).toEqual([]);
    }
  }

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    for (const versteuerung of ["ist", "soll"] as const) {
      it(`${kontenrahmen}, ${versteuerung}: unbezahlt, November leer, im Dezember Kz 46, 47 und 67`, async () => {
        await f.firma({ kontenrahmen, versteuerung });
        const id = await f.beleg({ datum: "2026-11-20" });
        expect(await f.buchungstag(id)).toBe("2026-11-20");
        expect(await f.monat(2026, 11)).toEqual(leer13b);
        expect(await f.monat(2026, 12)).toEqual(voll);
        expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
        // Die Erläuterung kommt aus der Umbuchung zum Ablauf des Dezembers, passend zum Journal
        expect(await f.erlaeuterung(2026, 11)).toEqual([]);
        expect(await f.erlaeuterung(2026, 12)).toEqual([{ date: "2026-12-31", base: 100_000, tax: 19_000, deductible: 19_000 }]);
        await ohneAbweichung([
          [2026, 11],
          [2026, 12],
        ]);
      });

      it(`${kontenrahmen}, ${versteuerung}: am 25.11. ganz bezahlt, alles im November`, async () => {
        await f.firma({ kontenrahmen, versteuerung });
        const id = await f.beleg({ datum: "2026-11-20" });
        await f.zahlung(id, -100_000, "2026-11-25");
        expect(await f.monat(2026, 11)).toEqual(voll);
        expect(await f.monat(2026, 12)).toEqual(leer13b);
        expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
        expect(await f.erlaeuterung(2026, 11)).toEqual([{ date: "2026-11-25", base: 100_000, tax: 19_000, deductible: 19_000 }]);
        expect(await f.erlaeuterung(2026, 12)).toEqual([]);
        await ohneAbweichung([
          [2026, 11],
          [2026, 12],
        ]);
      });
    }
  }

  it("halb bezahlt am 25.11.: je die Hälfte im November und im Dezember", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20" });
    await f.zahlung(id, -50_000, "2026-11-25");
    const halb = { ...leer13b, kz46: 50_000, kz47: 9_500, kz67: 9_500 };
    expect([await f.monat(2026, 11), await f.monat(2026, 12)]).toEqual([halb, halb]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("drei Drittel: kumuliert gerundet, zusammen genau die Steuer des Belegs", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20" });
    await f.zahlung(id, -33_333, "2026-11-21");
    await f.zahlung(id, -33_333, "2026-11-25");
    await f.zahlung(id, -33_334, "2026-12-15");
    // 190,00 € × 333,33/1.000 = 63,33 → 63,33 €; nach zwei Dritteln 126,67 €; der Rest 63,33 €
    expect(await f.monat(2026, 11)).toEqual({ ...leer13b, kz46: 66_666, kz47: 12_667, kz67: 12_667 });
    expect(await f.monat(2026, 12)).toEqual({ ...leer13b, kz46: 33_334, kz47: 6_333, kz67: 6_333 });
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Jahreswechsel: Leistung im Januar 2027, Zahlung am 15.01.2027, die Steuer im Januar 2027", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-12-10", von: "2027-01-01", bis: "2027-01-31" });
    await f.zahlung(id, -100_000, "2027-01-15");
    expect(await f.monat(2026, 12)).toEqual(leer13b);
    expect(await f.monat(2027, 1)).toEqual(voll);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Jahreswechsel: Leistung im Januar 2027, im Dezember bezahlt, die Steuer im Dezember 2026", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-12-10", von: "2027-01-01", bis: "2027-01-31" });
    await f.zahlung(id, -100_000, "2026-12-15");
    expect(await f.monat(2026, 12)).toEqual(voll);
    expect(await f.monat(2027, 1)).toEqual(leer13b);
    await ohneAbweichung([
      [2026, 12],
      [2027, 1],
    ]);
  });

  it("Kleinunternehmer: Kz 46 und 47 im Monat der Ausführung, keine Vorsteuer", async () => {
    await f.firma({ kleinunternehmer: true });
    await f.beleg({ datum: "2026-11-20" });
    expect(await f.monat(2026, 11)).toEqual(leer13b);
    expect(await f.monat(2026, 12)).toEqual({ ...leer13b, kz46: 100_000, kz47: 19_000 });
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Privatanteil 30 %: Kz 46 und 47 voll, Kz 67 betrieblich 133,00 €; Teilabzug 50 %: Kz 67 95,00 €", async () => {
    await f.firma();
    await f.beleg({ datum: "2026-11-20", privatanteil: 30 });
    expect(await f.monat(2026, 12)).toEqual({ ...voll, kz67: 13_300 });
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung([[2026, 12]]);

    await f.firma();
    const teil = await f.beleg({ datum: "2026-11-20", vorsteuerAnteil: 5_000 });
    await f.zahlung(teil, -50_000, "2026-11-25");
    expect(await f.monat(2026, 11)).toEqual({ ...leer13b, kz46: 50_000, kz47: 9_500, kz67: 4_750 });
    expect(await f.monat(2026, 12)).toEqual({ ...leer13b, kz46: 50_000, kz47: 9_500, kz67: 4_750 });
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("bar oder privat bezahlt: wie bisher im Belegmonat, ohne Parken", async () => {
    await f.firma();
    const cash = await import("../bank/cash.ts");
    await cash.createCashEntry(actor, { kind: "einlage", date: "2026-11-01", amount: 200_000 }, "2026-11-01");
    const bar = await f.beleg({ datum: "2026-11-20", payment: "kasse" });
    const privat = await f.beleg({ datum: "2026-11-20", payment: "privat" });
    expect([await f.buchungstag(bar), await f.buchungstag(privat)]).toEqual(["2026-11-20", "2026-11-20"]);
    expect(await f.monat(2026, 11)).toEqual({ ...leer13b, kz46: 200_000, kz47: 38_000, kz67: 38_000 });
    expect(await f.monat(2026, 12)).toEqual(leer13b);
    const [park] =
      await sql`select count(*)::int as n from journal_lines where account in ('1725', '3865') or tax_code = 'VSt13b' and account in ('1548', '1434')`;
    expect(park!.n).toBe(0);
  });

  it("privat bezahlt mit „Bezahlt am“ im Folgejahr: Steuer und Vorsteuer im Monat der Zahlung, Lauf und Guard kennen nichts Offenes (#3625)", async () => {
    // Gebucht im Januar 2027, der „Bezahlt am“-Tag 04.01.2027 ist dann kein späteres Jahr mehr (#2201)
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-05T12:00:00Z") });
    await f.firma();
    const id = await f.beleg({ datum: "2026-12-28", von: "2027-01-01", bis: "2027-01-31", payment: "privat", paidAt: "2027-01-04" });
    // Die Zahlung am 04.01.2027 liegt vor der Entstehung mit Ablauf des Januars: Beides zählt im Januar (§ 13b Abs. 4 Satz 2 UStG)
    expect([await f.monat(2026, 12), await f.monat(2027, 1)]).toEqual([leer13b, voll]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    const freigaben = async () =>
      Number((await sql`select count(*)::int as n from journal_entries where source_type = 'freigabe' and source_id = ${id}`)[0]!.n);
    expect(await freigaben()).toBe(1);
    // Der stündliche Lauf legt nichts zum Belegdatum (28.12.2026) nach und keine Vorsteuer wartet (Kleinunternehmer frei)
    expect(await umsatzsteuer.runDueFreigaben("2027-02-10")).toEqual({ gebucht: 0, fehler: [] });
    expect(await freigaben()).toBe(1);
    expect([await f.monat(2026, 12), await f.monat(2027, 1)]).toEqual([leer13b, voll]);
    expect(await db.transaction((tx) => umsatzsteuer.wartendeVorsteuer(tx, "2027-01-01"))).toEqual([]);
    await ohneAbweichung([
      [2026, 12],
      [2027, 1],
    ]);
  });

  it("privat bezahlt mit „Bezahlt am“ und Teilleistungen: freigabeNachziehen bucht nichts zum Monatsende nach (#3625)", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-05T12:00:00Z") });
    await f.firma();
    const id = await f.beleg({
      datum: "2026-12-28",
      von: "2027-01-01",
      bis: "2027-02-28",
      teilleistungen: true,
      payment: "privat",
      paidAt: "2027-01-04",
    });
    // Die Zahlung am 04.01.2027 lässt die ganze Steuer im Januar entstehen (§ 13b Abs. 4 Satz 2 UStG)
    expect([await f.monat(2027, 1), await f.monat(2027, 2)]).toEqual([voll, leer13b]);
    const buchhaltung = await import("../buchhaltung/index.ts");
    await db.transaction(async (tx) => {
      expect(await umsatzsteuer.freigabeNachziehen(tx, id, await buchhaltung.openBooks(tx), "2027-02-10")).toBe(true);
    });
    // Ohne den Zahlungstag kennt der Weg das „Bezahlt am“ nicht und storniert die Hälfte zum 31.01. und bucht sie am 10.02. nach
    const freigaben = async () =>
      Number((await sql`select count(*)::int as n from journal_entries where source_type = 'freigabe' and source_id = ${id}`)[0]!.n);
    expect(await freigaben()).toBe(1);
    expect([await f.monat(2027, 1), await f.monat(2027, 2)]).toEqual([voll, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung([
      [2027, 1],
      [2027, 2],
    ]);
  });

  it("privat bezahlt mit „Bezahlt am“ mitten im Plan: freigabeNachziehen bucht den Rest nicht zum Monatsende zurück (#3625)", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-02-11T12:00:00Z") });
    await f.firma();
    const id = await f.beleg({
      datum: "2026-12-28",
      von: "2027-01-01",
      bis: "2027-03-31",
      teilleistungen: true,
      payment: "privat",
      paidAt: "2027-02-10",
    });
    // Teilleistungen Januar bis März: Januar ein Drittel, am 10.02. zahlt „Bezahlt am“ den Rest, Februar voll, März leer
    const drittel = { ...leer13b, kz46: 33_333, kz47: 6_333, kz67: 6_333 };
    const rest = { ...leer13b, kz46: 66_667, kz47: 12_667, kz67: 12_667 };
    expect([await f.monat(2027, 1), await f.monat(2027, 2), await f.monat(2027, 3)]).toEqual([drittel, rest, leer13b]);
    const buchhaltung = await import("../buchhaltung/index.ts");
    await db.transaction(async (tx) => {
      expect(await umsatzsteuer.freigabeNachziehen(tx, id, await buchhaltung.openBooks(tx), "2027-02-20")).toBe(true);
    });
    // Ohne den Zahlungstag im Stand (erledigt13b) wäre das Ziel im Februar 2/3: −1/3 am 20.02. und +1/3 am 31.03.
    const freigaben = async () =>
      (await sql`select date::text as date from journal_entries where source_type = 'freigabe' and source_id = ${id} order by date`).map((r) => r.date);
    expect(await freigaben()).toEqual(["2027-01-31", "2027-02-10"]);
    expect([await f.monat(2027, 1), await f.monat(2027, 2), await f.monat(2027, 3)]).toEqual([drittel, rest, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung([
      [2027, 1],
      [2027, 2],
      [2027, 3],
    ]);
  });

  it("Vorkasse vor dem Belegdatum: die Steuer im Monat der Zahlung, auch vor dem Belegmonat", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20" });
    await f.zahlung(id, -100_000, "2026-10-25");
    expect(await f.monat(2026, 10)).toEqual(voll);
    expect(await f.monat(2026, 11)).toEqual(leer13b);
    expect(await f.monat(2026, 12)).toEqual(leer13b);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    expect(await f.erlaeuterung(2026, 10)).toEqual([{ date: "2026-10-25", base: 100_000, tax: 19_000, deductible: 19_000 }]);
  });

  it("Drittland und Gutschrift: unverändert zum Belegdatum", async () => {
    await f.firma();
    const drittland = await f.beleg({ datum: "2026-11-20", rc: "drittland" });
    const gutschrift = await f.beleg({ datum: "2026-11-20", netto: -20_000 });
    expect([await f.buchungstag(drittland), await f.buchungstag(gutschrift)]).toEqual(["2026-11-20", "2026-11-20"]);
    expect(await f.monat(2026, 11)).toEqual({ kz46: -20_000, kz47: -3_800, kz84: 100_000, kz85: 19_000, kz67: 15_200 });
    expect(await f.monat(2026, 12)).toEqual(leer13b);
  });

  it("Rechnung und Leistung im selben Monat: kein Parken, die Steuer im Belegmonat", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-05", von: "2026-11-10", bis: "2026-11-20" });
    expect(await f.buchungstag(id)).toBe("2026-11-05");
    expect(await f.monat(2026, 11)).toEqual(voll);
    const [park] = await sql`select count(*)::int as n from journal_lines where account in ('1725', '3865')`;
    expect(park!.n).toBe(0);
  });

  it("abgeschlossenes Jahr der Ausführung: keine Umbuchung dorthin, die Steuer bleibt geparkt bis zur Zahlung", async () => {
    await f.firma();
    await sql`insert into year_closings (year) values (2027)`;
    const id = await f.beleg({ datum: "2026-12-10", von: "2027-01-01", bis: "2027-01-31" });
    expect(await f.monat(2026, 12)).toEqual(leer13b);
    expect(await f.parkstand()).toEqual({ ust: 19_000, vorsteuer: 19_000 });
    await f.zahlung(id, -100_000, "2026-12-20");
    expect(await f.monat(2026, 12)).toEqual(voll);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("vor dem Update gebuchte Belege bleiben, wie sie sind: keine Zeile auf dem Parkkonto, keine Umbuchung", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20" });
    // Wie eine Buchung von vor #2181: die Umbuchung fehlt, die Steuer stand im Belegmonat
    await leeren(sql)`truncate journal_lines, journal_entries cascade`;
    const core = await import("@haben/core");
    const lines = core.documentPosting(
      { net: 100_000, tax: 19_000, gross: 100_000, taxes: [{ rate: 1900, base: 100_000, tax: 19_000 }] },
      "software",
      "SKR03",
      "einzelunternehmen",
      "bank",
      true,
      undefined,
      0,
      "eu",
    );
    const buchhaltung = await import("../buchhaltung/index.ts");
    const { withActor } = await import("../../db/actor.ts");
    await withActor(actor, async (tx) =>
      buchhaltung.post(tx, await buchhaltung.openBooks(tx), { date: "2026-11-20", description: "Beleg alt", sourceType: "document", sourceId: id, lines }),
    );
    expect(await f.monat(2026, 11)).toEqual(voll);
    await f.zahlung(id, -100_000, "2026-12-05");
    expect(await f.monat(2026, 12)).toEqual(leer13b);
    expect(await vorgang.vorgangZeilen(2026)).toEqual([]);
  });
});
