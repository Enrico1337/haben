import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("IAB im Anlagenverzeichnis (Postgres)", () => {
  let sql: postgres.Sql;
  let iab: typeof import("./iab.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    iab = await import("./iab.ts");
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland, rechtsform)
      values (1, 'Testbetrieb', 'ist', 'SKR03', 'BY', 'einzelunternehmen')`;
  }, 30_000);

  beforeEach(async () => {
    await leeren(sql)`truncate iab_zuordnungen, iab_abzuege, assets, journal_entries, cost_centers, betriebe, annual_submissions, year_closings cascade`;
    await sql`update company set mehrere_betriebe = false`;
  });

  afterAll(async () => {
    await sql?.end();
  });

  it("verhindert eine Überschreitung der Bestandsgrenze durch nachträgliche Erfassung eines Vorjahres", async () => {
    const eingabe = { art: "neu" as const, gewinn: 10_000_000, bestandVollstaendig: true };
    await iab.iabErfassen("test-user", { ...eingabe, jahr: 2025, betrag: 18_000_000, kosten: 36_000_000 });
    await expect(iab.iabErfassen("test-user", { ...eingabe, jahr: 2024, betrag: 3_000_000, kosten: 6_000_000 })).rejects.toThrow("Bestandsgrenze für 2025");
    expect(await iab.iabErfassen("test-user", { ...eingabe, jahr: 2024, betrag: 2_000_000, kosten: 4_000_000 })).toMatchObject({
      geprueft: true,
    });
  });

  it("speichert Entwürfe mit offenen Voraussetzungen und übernommene Altbestände", async () => {
    const entwurf = await iab.iabErfassen("test-user", {
      jahr: 2024,
      betrag: 100_000,
      art: "neu",
      kosten: 200_000,
      gewinn: null,
      bestandVollstaendig: false,
    });
    expect(entwurf.geprueft).toBe(false);
    const alt = await iab.iabErfassen("test-user", { jahr: 2024, betrag: 50_000, art: "altbestand" });
    expect(alt.geprueft).toBe(true);
    const neu = await iab.iabErfassen("test-user", {
      jahr: 2024,
      betrag: 80_000,
      art: "neu",
      kosten: 160_000,
      gewinn: 500_000,
      bestandVollstaendig: true,
    });
    expect(neu.geprueft).toBe(true);
    const annual = await import("../jahreserklaerung/annual.ts");
    const jahr = await annual.euerYear(2024);
    expect(jahr.figures.iabAbzug).toBe(80_000);
    expect(jahr.gewinn).toBe(-80_000);
    expect(jahr.offeneIabPruefungen).toBe(1);
  });

  it("verhindert mit einer gemeinsamen Transaktion, dass zwei Anlagen denselben offenen Betrag verbrauchen", async () => {
    const abzug = await iab.iabErfassen("test-user", { jahr: 2025, betrag: 100_000, art: "altbestand" });
    const anlagen = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('A', 'sonstiges', 'linear', '0490', '2026-01-01', 300000, 120),
             ('B', 'sonstiges', 'linear', '0490', '2026-01-01', 300000, 120) returning id`;
    const results = await Promise.allSettled(
      anlagen.map(({ id }) => iab.iabZuordnen("test-user", id, { iabId: abzug.id, hinzurechnung: 70_000, herabsetzung: 70_000, nutzungBestaetigt: true })),
    );
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await iab.iabBestand()).find(({ id }) => id === abzug.id)?.offen).toBe(30_000);
  });

  it("rechnet für die Höchstgrenze im Abzugsjahr keine erst später erfolgte Hinzurechnung ab", async () => {
    const alt = await iab.iabErfassen("test-user", { jahr: 2020, betrag: 19_000_000, art: "altbestand" });
    const [asset] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('Vorjahresfall', 'sonstiges', 'linear', '0490', '2023-01-01', 38000000, 120) returning id`;
    await iab.iabZuordnen("test-user", asset!.id, { iabId: alt.id, hinzurechnung: 19_000_000, herabsetzung: 0, nutzungBestaetigt: true });
    await expect(
      iab.iabErfassen("test-user", {
        jahr: 2022,
        betrag: 1_000_001,
        art: "neu",
        kosten: 2_000_002,
        gewinn: 10_000_000,
        bestandVollstaendig: true,
      }),
    ).rejects.toThrow(/Bestandsgrenze/);
  });

  it("weist eine nachträgliche IAB-Herabsetzung mit zu niedrigem Buchwert für die Sonder-AfA zurück", async () => {
    const { updateAsset } = await import("./assets.ts");
    const abzug = await iab.iabErfassen("test-user", { jahr: 2024, betrag: 500_000, art: "altbestand" });
    const [anlage] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('Maschine', 'sonstiges', 'linear', '0490', '2025-01-01', 1000000, 48) returning id`;
    await updateAsset("test-user", anlage!.id, { name: "Maschine", specialDepreciation: [{ year: 2027, amount: 200_000 }] });
    await expect(
      iab.iabZuordnen("test-user", anlage!.id, { iabId: abzug.id, hinzurechnung: 500_000, herabsetzung: 500_000, nutzungBestaetigt: true }),
    ).rejects.toThrow("Sonder-AfA überschreitet den verfügbaren Buchwert");
    expect(await iab.iabHerabsetzungen([anlage!.id])).toEqual(new Map());
  });

  it("führt Herabsetzung, reguläre AfA und Sonder-AfA bis ins festgeschriebene Journal", async () => {
    const assets = await import("./assets.ts");
    const abzug = await iab.iabErfassen("test-user", { jahr: 2025, betrag: 2_000_000, art: "altbestand" });
    const [anlage] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('IAB-Maschine', 'sonstiges', 'linear', '0490', '2027-01-01', 3000000, 120) returning id`;
    await iab.iabZuordnen("test-user", anlage!.id, {
      iabId: abzug.id,
      hinzurechnung: 1_500_000,
      herabsetzung: 1_500_000,
      nutzungBestaetigt: true,
    });
    // AfA auf die ursprüngliche Basis wäre 3.000 €, mit IAB sind es 1.500 €.
    expect((await assets.listAssets(2027)).find(({ id }) => id === anlage!.id)?.year).toMatchObject({
      addition: 1_500_000,
      depreciation: 150_000,
      closing: 1_350_000,
    });
    await assets.updateAsset("test-user", anlage!.id, {
      name: "IAB-Maschine",
      specialDepreciation: [{ year: 2027, amount: 600_000 }],
    });
    const { euerYear } = await import("../jahreserklaerung/annual.ts");
    const vorschau = await euerYear(2027);
    expect(vorschau.figures).toMatchObject({ afaBeweglich: 150_000, sonderAfa: 600_000, iabHerabsetzung: 1_500_000, iabHinzurechnungVorZweiJahren: 1_500_000 });
    expect(vorschau.anlagen.find(({ bezeichnung }) => bezeichnung === "IAB-Maschine")).toMatchObject({
      anschaffungskosten: 1_500_000,
      buchwertBeginn: 1_500_000,
      afa: 150_000,
      sonderAfa: 600_000,
      buchwertEnde: 750_000,
    });
    const { db } = await import("../../db/index.ts");
    expect((await assets.listAssets(2027, db, "steuerlich")).find(({ id }) => id === anlage!.id)?.steuerlicheAnschaffungskosten).toBe(1_500_000);
    const { iabAnlagenGewinn, iabAnlagenUeberleitungen } = await import("./assets-auswertung.ts");
    expect(await iabAnlagenGewinn(2027)).toBe(-1_950_000);
    const [ueberleitung] = await iabAnlagenUeberleitungen(2027);
    expect(ueberleitung).toMatchObject({
      asset: { cost: 3_000_000 },
      steuerlicheAnschaffungskosten: 1_500_000,
      differenz: { anfang: 0, zugang: -1_500_000, afa: 450_000, ende: -1_950_000, gewinn: -1_950_000 },
    });
    await assets.bookDepreciation("test-user", 2027, "2027-12-31");
    const zeilen = await sql`select l.account, l.debit, l.credit from journal_lines l
      join journal_entries e on e.id = l.entry_id where e.source_id = ${anlage!.id}`;
    expect(zeilen).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ account: "4853", debit: 1_500_000 }),
        expect.objectContaining({ account: "4830", debit: 150_000 }),
        expect.objectContaining({ account: "4851", debit: 600_000 }),
      ]),
    );
    await iab.iabZuordnungZuruecknehmen("test-user", anlage!.id, abzug.id);
    expect((await iab.iabBestand()).find((row) => row.id === abzug.id)?.offen).toBe(2_000_000);
    const nachher = await euerYear(2027);
    expect(nachher.figures.iabHerabsetzung).toBeUndefined();
    expect(nachher.figures.afaBeweglich).toBe(300_000);
    const [saldo] = await sql`select sum(l.debit - l.credit)::int as saldo from journal_lines l
      join journal_entries e on e.id = l.entry_id where e.source_id = ${anlage!.id} and l.account = '4853'`;
    expect(saldo?.saldo).toBe(0);
  });

  it("nimmt eine ungebuchte Zuordnung zurück und gibt ihren Betrag wieder frei", async () => {
    const assets = await import("./assets.ts");
    const abzug = await iab.iabErfassen("test-user", { jahr: 2025, betrag: 100_000, art: "altbestand" });
    const [anlage] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('Ruecknahme', 'sonstiges', 'linear', '0490', '2026-01-01', 300000, 120) returning id`;
    await iab.iabZuordnen("test-user", anlage!.id, { iabId: abzug.id, hinzurechnung: 100_000, herabsetzung: 100_000, nutzungBestaetigt: true });
    await expect(assets.updateAsset("test-user", anlage!.id, { name: "Ruecknahme", disposalDate: "2027-06-30" })).rejects.toThrow("Nutzungsfrist");
    await iab.iabZuordnungZuruecknehmen("test-user", anlage!.id, abzug.id);
    expect((await iab.iabBestand()).find(({ id }) => id === abzug.id)?.offen).toBe(100_000);
    expect((await assets.listAssets(2026)).find(({ id }) => id === anlage!.id)?.year?.addition).toBe(300_000);
    await assets.updateAsset("test-user", anlage!.id, { name: "Ruecknahme", disposalDate: "2027-06-30" });
    await expect(
      iab.iabZuordnen("test-user", anlage!.id, { iabId: abzug.id, hinzurechnung: 100_000, herabsetzung: 0, nutzungBestaetigt: true }),
    ).rejects.toThrow("Nutzungsfrist");
  });

  it("korrigiert einen verfallenen Rest im Abzugsjahr und behält die verwendete Hinzurechnung", async () => {
    const abzug = await iab.iabErfassen("test-user", {
      jahr: 2025,
      betrag: 2_000_000,
      art: "neu",
      kosten: 4_000_000,
      gewinn: 10_000_000,
      bestandVollstaendig: true,
    });
    const [anlage] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('Restkorrektur', 'sonstiges', 'linear', '0490', '2026-01-01', 3000000, 120) returning id`;
    await iab.iabZuordnen("test-user", anlage!.id, { iabId: abzug.id, hinzurechnung: 1_500_000, herabsetzung: 0, nutzungBestaetigt: true });
    expect(await iab.iabRestZuruecknehmen("test-user", abzug.id)).toBe(500_000);
    expect((await iab.iabEuerWerte(2025)).figures.iabAbzug).toBe(1_500_000);
    expect((await iab.iabEuerWerte(2026)).figures.iabHinzurechnungVorjahr).toBe(1_500_000);
    expect((await iab.iabBestand()).find((row) => row.id === abzug.id)).toMatchObject({ offen: 0, korrektur: 500_000 });
  });
  describe("mit mehreren Betrieben (#484)", () => {
    const erfassung = { art: "neu" as const, gewinn: 10_000_000, bestandVollstaendig: true, jahr: 2025 };
    const abzugFuer = (betriebId: string | null, betrag: number) => ({ ...erfassung, betriebId, betrag, kosten: betrag * 2 });

    async function zweiBetriebe() {
      await sql`update company set mehrere_betriebe = true`;
      const [beratung] = await sql<{ id: string }[]>`insert into betriebe (name, einkunftsart, is_fallback, created_by)
        values ('Beratung', 'selbstaendig', true, 'test') returning id`;
      const [pv] = await sql<{ id: string }[]>`insert into betriebe (name, einkunftsart, created_by)
        values ('Photovoltaik', 'gewerbe', 'test') returning id`;
      const kost = await sql<{ id: string }[]>`insert into cost_centers (dimension, code, name, betrieb_id, created_by)
        values ('kost1', 'BERATUNG', 'Beratung', ${beratung!.id}, 'test'), ('kost1', 'PV', 'Photovoltaik', ${pv!.id}, 'test') returning id`;
      return { beratung: beratung!.id, pv: pv!.id, kostBeratung: kost[0]!.id, kostPv: kost[1]!.id };
    }

    async function anlage(name: string, kost1: string | null, kosten = 3_000_000) {
      const [row] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, kost1_id, acquisition_date, cost, useful_life_months)
        values (${name}, 'sonstiges', 'linear', '0490', ${kost1}, '2026-01-01', ${kosten}, 120) returning id`;
      return row!.id;
    }

    const zuordnung = (iabId: string, hinzurechnung = 500_000) => ({ iabId, hinzurechnung, herabsetzung: 0, nutzungBestaetigt: true as const });

    it("prüft den Höchstbetrag je Betrieb: zwei Betriebe mit je 150.000 € gehen, 250.000 € in einem scheitern", async () => {
      const { beratung, pv } = await zweiBetriebe();
      expect(await iab.iabErfassen("test-user", abzugFuer(beratung, 15_000_000))).toMatchObject({ geprueft: true, betriebId: beratung });
      expect(await iab.iabErfassen("test-user", abzugFuer(pv, 15_000_000))).toMatchObject({ geprueft: true, betriebId: pv });
      await expect(iab.iabErfassen("test-user", abzugFuer(beratung, 10_000_000))).rejects.toThrow(/Bestandsgrenze/);
    });

    it("nimmt ohne Angabe den Rückfall-Betrieb, und der Altbestand ohne Betrieb zählt bei ihm", async () => {
      const { beratung, pv } = await zweiBetriebe();
      await sql`insert into iab_abzuege (jahr, betrag, art, bestand_vollstaendig, geprueft) values (2025, 15000000, 'altbestand', false, true)`;
      expect(await iab.iabErfassen("test-user", { ...abzugFuer(pv, 10_000_000) })).toMatchObject({ betriebId: pv });
      await expect(iab.iabErfassen("test-user", { ...erfassung, betrag: 10_000_000, kosten: 20_000_000 })).rejects.toThrow(/Bestandsgrenze/);
      expect(await iab.iabErfassen("test-user", { ...erfassung, betrag: 5_000_000, kosten: 10_000_000 })).toMatchObject({ betriebId: beratung });
    });

    it("nimmt die Gewinneingabe: über 200.000 € bei einem Betrieb lehnt den Abzug ab, bei dem anderen mit kleinerem Gewinn nicht", async () => {
      const { beratung, pv } = await zweiBetriebe();
      await expect(iab.iabErfassen("test-user", { ...abzugFuer(beratung, 1_000_000), gewinn: 20_000_001 })).rejects.toThrow(/Gewinn- oder Bestandsgrenze/);
      expect(await iab.iabErfassen("test-user", { ...abzugFuer(pv, 1_000_000), gewinn: 5_000_000 })).toMatchObject({ geprueft: true, betriebId: pv });
    });

    it("lehnt eine Betriebsangabe ab, solange Betriebe ausgeschaltet sind, und rechnet dann gemeinsam", async () => {
      const { pv } = await zweiBetriebe();
      await sql`update company set mehrere_betriebe = false`;
      await expect(iab.iabErfassen("test-user", abzugFuer(pv, 1_000_000))).rejects.toThrow(/nicht eingeschaltet/);
      expect(await iab.iabErfassen("test-user", abzugFuer(null, 15_000_000))).toMatchObject({ betriebId: null });
      await expect(iab.iabErfassen("test-user", abzugFuer(null, 10_000_000))).rejects.toThrow(/Bestandsgrenze/);
    });

    it("behält beim Ergänzen eines Entwurfs bei ausgeschalteten Betrieben den gespeicherten Betrieb", async () => {
      const { pv } = await zweiBetriebe();
      const [entwurf] = await sql<{ id: string }[]>`insert into iab_abzuege (jahr, betrag, art, bestand_vollstaendig, geprueft, betrieb_id)
        values (2025, 1000000, 'neu', false, false, ${pv}) returning id`;
      await sql`update company set mehrere_betriebe = false`;
      await iab.iabErfassen("test-user", { ...erfassung, betrag: 1_000_000, kosten: 2_000_000 }, entwurf!.id);
      // Ausschalten blendet die Betriebe nur aus; nach dem Einschalten gehört der IAB weiter zu seinem Betrieb
      expect((await iab.iabBestand()).find(({ id }) => id === entwurf!.id)).toMatchObject({ geprueft: true, betriebId: pv });
    });

    it("ordnet einen IAB nur einer Anlage seines Betriebs zu", async () => {
      const { beratung, pv, kostPv } = await zweiBetriebe();
      const abzug = await iab.iabErfassen("test-user", abzugFuer(beratung, 1_000_000));
      const pvAnlage = await anlage("PV-Anlage", kostPv);
      await expect(iab.iabZuordnen("test-user", pvAnlage, zuordnung(abzug.id))).rejects.toThrow(
        "Ein IAB gehört zu seinem Betrieb (§ 7g Abs. 1 Satz 1 und Abs. 2 EStG); die Anlage gehört zu Photovoltaik.",
      );
      const pvAbzug = await iab.iabErfassen("test-user", abzugFuer(pv, 1_000_000));
      await iab.iabZuordnen("test-user", pvAnlage, zuordnung(pvAbzug.id));
      // Ohne KOST1 gehört die Anlage zum Rückfall-Betrieb
      const ohneKost = await anlage("Laptop", null);
      await expect(iab.iabZuordnen("test-user", ohneKost, zuordnung(pvAbzug.id))).rejects.toThrow("die Anlage gehört zu Beratung.");
      await iab.iabZuordnen("test-user", ohneKost, zuordnung(abzug.id));
    });

    it("ändert den Betrieb eines IAB nur ohne Zuordnung, vor Abgabe der EÜR und innerhalb der Grenze des neuen Betriebs", async () => {
      const { beratung, pv, kostBeratung } = await zweiBetriebe();
      const abzug = await iab.iabErfassen("test-user", abzugFuer(beratung, 15_000_000));
      await iab.iabErfassen("test-user", abzugFuer(pv, 10_000_000));
      // Der Wechsel macht den IAB wieder zum Entwurf; die Grenze des neuen Betriebs prüft „Angaben ergänzen“
      await iab.iabBetriebAendern("test-user", abzug.id, pv);
      const ergaenzung = { ...erfassung, betrag: 15_000_000, kosten: 30_000_000 };
      await expect(iab.iabErfassen("test-user", { ...ergaenzung, betriebId: pv }, abzug.id)).rejects.toThrow(/Bestandsgrenze/);
      await iab.iabBetriebAendern("test-user", abzug.id, beratung);
      await iab.iabErfassen("test-user", { ...ergaenzung, betriebId: beratung }, abzug.id);
      const klein = await iab.iabErfassen("test-user", abzugFuer(beratung, 1_000_000));
      await iab.iabBetriebAendern("test-user", klein.id, pv);
      expect((await iab.iabBestand()).find(({ id }) => id === klein.id)?.betriebId).toBe(pv);
      await iab.iabZuordnen("test-user", await anlage("Laptop", kostBeratung), zuordnung(abzug.id, 1_000_000));
      await expect(iab.iabBetriebAendern("test-user", abzug.id, pv)).rejects.toThrow(/Zuordnung/);
      await sql`insert into annual_submissions (form, year, kind, ok, code, message, figures, request_xml, response_xml, server_response_xml)
        values ('euer', 2025, 'send', true, 0, 'ok', '{}', '', '', '')`;
      await expect(iab.iabBetriebAendern("test-user", klein.id, beratung)).rejects.toThrow(/Anlage EÜR/);
    });

    it("gibt die Werte der Anlage EÜR je Betrieb aus, die Summe ist der gemeinsame Wert", async () => {
      const { beratung, pv, kostBeratung, kostPv } = await zweiBetriebe();
      const a = await iab.iabErfassen("test-user", abzugFuer(beratung, 15_000_000));
      const b = await iab.iabErfassen("test-user", abzugFuer(pv, 10_000_000));
      await iab.iabZuordnen("test-user", await anlage("Laptop", kostBeratung, 40_000_000), { ...zuordnung(a.id, 6_000_000), herabsetzung: 3_000_000 });
      await iab.iabZuordnen("test-user", await anlage("Wechselrichter", kostPv, 30_000_000), zuordnung(b.id, 4_000_000));
      const werte = (jahr: number, betrieb?: string) => iab.iabEuerWerte(jahr, undefined, betrieb).then(({ figures }) => figures);
      expect(await werte(2025, beratung)).toEqual({ iabAbzug: 15_000_000 });
      expect(await werte(2025, pv)).toEqual({ iabAbzug: 10_000_000 });
      expect(await werte(2025)).toEqual({ iabAbzug: 25_000_000 });
      expect(await werte(2026, beratung)).toEqual({ iabHinzurechnungVorjahr: 6_000_000, iabHerabsetzung: 3_000_000 });
      expect(await werte(2026, pv)).toEqual({ iabHinzurechnungVorjahr: 4_000_000 });
      expect(await werte(2026)).toEqual({ iabHinzurechnungVorjahr: 10_000_000, iabHerabsetzung: 3_000_000 });
    });

    it("hält einen zugeordneten IAB im Betrieb seiner Anlage, auch wenn danach jemand die KOST1 der Anlage ändert", async () => {
      const { beratung, pv, kostBeratung, kostPv } = await zweiBetriebe();
      const abzug = await iab.iabErfassen("test-user", abzugFuer(beratung, 1_000_000));
      const laptop = await anlage("Laptop", kostBeratung);
      await iab.iabZuordnen("test-user", laptop, zuordnung(abzug.id));
      // Ein IAB gehört nur zu einer Anlage seines Betriebs (§ 7g Abs. 2 EStG), auch wenn die Anlage vor ihrer ersten AfA noch geändert wird
      const { updateAsset } = await import("./assets.ts");
      await expect(updateAsset("test-user", laptop, { name: "Laptop", kost1Id: kostPv })).rejects.toThrow("Nimm die Zuordnung zuerst zurück.");
      const [stand] = await sql<{ betrieb_id: string | null }[]>`select cc.betrieb_id from iab_zuordnungen z
        join assets a on a.id = z.asset_id left join cost_centers cc on cc.id = a.kost1_id where z.iab_id = ${abzug.id}`;
      expect(stand?.betrieb_id).toBe(beratung);
      const werte = (betrieb: string) => iab.iabEuerWerte(2026, undefined, betrieb).then(({ figures }) => figures);
      expect(await werte(beratung)).toEqual({ iabHinzurechnungVorjahr: 500_000 });
      expect(await werte(pv)).toEqual({});
    });

    it("übernimmt beim Wechsel des Betriebs nicht den Gewinn des alten Betriebs als geprüft", async () => {
      const { beratung, pv } = await zweiBetriebe();
      // Gewinn 100.000 € ist der Gewinn der Beratung; die Gewinngrenze gilt je Betrieb (§ 7g Abs. 1 Satz 2 Nr. 1 Buchst. b EStG, BMF vom 15.06.2022, Rz. 15)
      const abzug = await iab.iabErfassen("test-user", abzugFuer(beratung, 1_000_000));
      await iab.iabBetriebAendern("test-user", abzug.id, pv);
      const row = (await iab.iabBestand()).find(({ id }) => id === abzug.id);
      expect(row).toMatchObject({ betriebId: pv, geprueft: false, gewinn: null, bestandVollstaendig: false, betrag: 1_000_000, kosten: 2_000_000 });
    });

    it("lässt einen geprüften IAB ohne gespeicherten Betrieb beim Wechsel auf den Rückfall-Betrieb unverändert", async () => {
      const { beratung } = await zweiBetriebe();
      // vor dem Einschalten erfasst: kein Betrieb gespeichert, gilt als Rückfall-Betrieb
      const [vorher] = await sql<{ id: string }[]>`insert into iab_abzuege (jahr, betrag, art, kosten, gewinn, bestand_vollstaendig, geprueft)
        values (2025, 1000000, 'neu', 2000000, 10000000, true, true) returning id`;
      await iab.iabBetriebAendern("test-user", vorher!.id, beratung);
      expect((await iab.iabBestand()).find(({ id }) => id === vorher!.id)).toMatchObject({
        betriebId: null,
        geprueft: true,
        gewinn: 10_000_000,
        bestandVollstaendig: true,
      });
    });

    it("prüft einen rückdatierten Abzug nur gegen die Folgejahre seines Betriebs", async () => {
      const { beratung, pv } = await zweiBetriebe();
      await iab.iabErfassen("test-user", abzugFuer(pv, 18_000_000));
      expect(await iab.iabErfassen("test-user", { ...abzugFuer(beratung, 5_000_000), jahr: 2024 })).toMatchObject({ geprueft: true, betriebId: beratung });
      await iab.iabErfassen("test-user", abzugFuer(beratung, 14_000_000));
      await expect(iab.iabErfassen("test-user", { ...abzugFuer(beratung, 2_000_000), jahr: 2023 })).rejects.toThrow("Bestandsgrenze für 2025");
    });

    it("wechselt einen Altbestand nur innerhalb der Bestandsgrenze des neuen Betriebs", async () => {
      const { beratung, pv } = await zweiBetriebe();
      await iab.iabErfassen("test-user", abzugFuer(pv, 15_000_000));
      const alt = await iab.iabErfassen("test-user", { jahr: 2024, betrag: 10_000_000, art: "altbestand", betriebId: beratung });
      await expect(iab.iabBetriebAendern("test-user", alt.id, pv)).rejects.toThrow("Bestandsgrenze für 2025");
      expect((await iab.iabBestand()).find(({ id }) => id === alt.id)?.betriebId).toBe(beratung);
    });

    it("lässt die KOST1 einer Anlage mit IAB im selben Betrieb ändern und nennt beim anderen Betrieb den Grund", async () => {
      const { beratung, kostBeratung, kostPv } = await zweiBetriebe();
      const abzug = await iab.iabErfassen("test-user", abzugFuer(beratung, 1_000_000));
      const laptop = await anlage("Laptop", kostBeratung);
      await iab.iabZuordnen("test-user", laptop, zuordnung(abzug.id));
      const { updateAsset } = await import("./assets.ts");
      await expect(updateAsset("test-user", laptop, { name: "Laptop", kost1Id: kostPv })).rejects.toThrow(
        "mit dieser KOST1 gehörte die Anlage zu Photovoltaik. Nimm die Zuordnung zuerst zurück.",
      );
      // ohne KOST1 gehört die Anlage zum Rückfall-Betrieb Beratung, also zum Betrieb des IAB
      expect(await updateAsset("test-user", laptop, { name: "Laptop", kost1Id: null })).toMatchObject({ kost1Id: null });
    });

    it("weist einen IAB ohne Betrieb in der Anlage EÜR beim Rückfall-Betrieb aus, offene Reste je Betrieb", async () => {
      const { beratung, pv } = await zweiBetriebe();
      // vor dem Einschalten erfasst; offene Reste zählen erst nach Ablauf der Frist, daher 2022
      await sql`insert into iab_abzuege (jahr, betrag, art, kosten, gewinn, bestand_vollstaendig, geprueft)
        values (2022, 2000000, 'neu', 4000000, 5000000, true, true)`;
      await iab.iabErfassen("test-user", { ...abzugFuer(pv, 3_000_000), jahr: 2022 });
      expect(await iab.iabEuerWerte(2022, undefined, beratung)).toMatchObject({ figures: { iabAbzug: 2_000_000 }, offeneIabReste: 1 });
      expect(await iab.iabEuerWerte(2022, undefined, pv)).toMatchObject({ figures: { iabAbzug: 3_000_000 }, offeneIabReste: 1 });
      expect(await iab.iabEuerWerte(2022)).toMatchObject({ figures: { iabAbzug: 5_000_000 }, offeneIabReste: 2 });
    });

    it("ändert den Betrieb eines IAB nicht im abgeschlossenen Jahr", async () => {
      const { beratung, pv } = await zweiBetriebe();
      const abzug = await iab.iabErfassen("test-user", abzugFuer(beratung, 1_000_000));
      await sql.begin(async (tx) => {
        await tx`select set_config('haben.actor', 'test-user', true)`;
        await tx`insert into year_closings (year) values (2025)`;
      });
      await expect(iab.iabBetriebAendern("test-user", abzug.id, pv)).rejects.toThrow("Das Jahr 2025 ist bereits abgeschlossen.");
    });

    it("ändert den Betrieb eines bereits zurückgenommenen IAB nicht", async () => {
      const { beratung, pv } = await zweiBetriebe();
      const abzug = await iab.iabErfassen("test-user", abzugFuer(beratung, 1_000_000));
      await iab.iabRestZuruecknehmen("test-user", abzug.id);
      await expect(iab.iabBetriebAendern("test-user", abzug.id, pv)).rejects.toThrow("zurückgenommen");
      expect((await iab.iabBestand()).find(({ id }) => id === abzug.id)).toMatchObject({
        betriebId: beratung,
        geprueft: true,
        korrektur: 1_000_000,
        offen: 0,
      });
    });
  });

  it("ändert ohne Betriebe nichts an der Berichtigung der Anlage EÜR", async () => {
    const { iabBerichtigungNoetig } = await import("../jahreserklaerung/abgaben.ts");
    const abzug = await iab.iabErfassen("test-user", {
      art: "neu",
      jahr: 2025,
      betrag: 1_000_000,
      kosten: 2_000_000,
      gewinn: 5_000_000,
      bestandVollstaendig: true,
    });
    const gesendet = (await iab.iabEuerWerte(2025)).figures;
    expect(iabBerichtigungNoetig(gesendet, gesendet)).toBe(false);
    await iab.iabRestZuruecknehmen("test-user", abzug.id);
    expect(iabBerichtigungNoetig(gesendet, (await iab.iabEuerWerte(2025)).figures)).toBe(true);
  });

  it("ändert nach dem Jahresabschluss die Steuerwerte einer GmbH nicht stillschweigend", async () => {
    await sql`update company set rechtsform = 'gmbh', versteuerung = 'soll'`;
    const abzug = await iab.iabErfassen("test-user", { jahr: 2025, betrag: 100_000, art: "altbestand" });
    const [anlage] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('Geschlossene Anlage', 'sonstiges', 'linear', '0490', '2026-01-01', 300000, 120) returning id`;
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'test-user', true)`;
      await tx`insert into year_closings (year) values (2026)`;
    });
    const vorher = await iab.iabEuerWerte(2026);
    await expect(
      iab.iabZuordnen("test-user", anlage!.id, { iabId: abzug.id, hinzurechnung: 100_000, herabsetzung: 100_000, nutzungBestaetigt: true }),
    ).rejects.toThrow("abgeschlossen");
    expect(await iab.iabEuerWerte(2026)).toEqual(vorher);
  });

  it("ändert ohne Betriebe die KOST1 einer Anlage mit IAB wie bisher", async () => {
    const [k1, k2] = await sql<{ id: string }[]>`insert into cost_centers (dimension, code, name, created_by)
      values ('kost1', 'A', 'A', 'test'), ('kost1', 'B', 'B', 'test') returning id`;
    const abzug = await iab.iabErfassen("test-user", {
      art: "neu",
      jahr: 2025,
      betrag: 1_000_000,
      kosten: 2_000_000,
      gewinn: 5_000_000,
      bestandVollstaendig: true,
    });
    const [anlage] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, kost1_id, acquisition_date, cost, useful_life_months)
      values ('Laptop', 'sonstiges', 'linear', '0490', ${k1!.id}, '2026-01-01', 3000000, 120) returning id`;
    await iab.iabZuordnen("test-user", anlage!.id, { iabId: abzug.id, hinzurechnung: 500_000, herabsetzung: 0, nutzungBestaetigt: true });
    const { updateAsset } = await import("./assets.ts");
    expect(await updateAsset("test-user", anlage!.id, { name: "Laptop", kost1Id: k2!.id })).toMatchObject({ kost1Id: k2!.id });
  });
});
