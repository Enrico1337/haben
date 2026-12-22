import { dkbCsv } from "./test-kontoauszug.ts";
import { parseDatevBuchungsstapel } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today } from "../../today.ts";

/*
 * Direkt buchen mit Kategorie und Steuersatz im Bankabgleich mit Postgres (Roadmap Platz 1, #324): Buchung, Sperre und
 * Siegel, Voranmeldung bei Ist und Soll, EÜR und Anlage EÜR, Abgleich Journal gegen Nebenbücher, DATEV, Aufhebung und
 * Aufteilung. SKR03 und SKR04, Ist und Soll, dazu Kleinunternehmer.
 */

/** Heute als TT.MM.JJ für den Kontoauszug: Den Kleinunternehmer-Stand liest Haben aus dem Änderungsprotokoll nach Tag */
const heute = today();
const heuteDkb = `${heute.slice(8, 10)}.${heute.slice(5, 7)}.${heute.slice(2, 4)}`;

describe.skipIf(!testDatabaseUrl)("Direkt buchen mit Kategorie und Steuersatz (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let datev: typeof import("../auswertungen/datev-export.ts");
  let annual: typeof import("../jahreserklaerung/annual.ts");
  let ustErklaerung: typeof import("../jahreserklaerung/ust-erklaerung.ts");
  let figures: typeof import("../umsatzsteuer/vat-figures.ts");
  let umsatzAuswertung: typeof import("../auswertungen/gesamtumsatz.ts");
  let konten: typeof import("../eigene-konten/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    reports = await import("../auswertungen/reports.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    datev = await import("../auswertungen/datev-export.ts");
    annual = await import("../jahreserklaerung/annual.ts");
    ustErklaerung = await import("../jahreserklaerung/ust-erklaerung.ts");
    figures = await import("../umsatzsteuer/vat-figures.ts");
    umsatzAuswertung = await import("../auswertungen/gesamtumsatz.ts");
    konten = await import("../eigene-konten/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", kleinunternehmer = false, rechtsform = "einzelunternehmen") {
    await leeren(
      sql,
    )`truncate allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, year_closings, cost_centers, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform,
                                   kleinunternehmer, datev_berater_nr, datev_mandant_nr)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB',
              ${kontenrahmen}, ${versteuerung}, ${rechtsform}, ${kleinunternehmer}, '29098', '55003')`;
  }

  const umsatz = async (amount: number) => (await sql<{ id: string }[]>`select id from bank_transactions where amount = ${amount}`)[0]!.id;

  /** Zeilen der Buchungen aus Zuordnungen, je Konto Soll − Haben */
  async function salden() {
    const rows = await sql<{ account: string; saldo: number }[]>`
      select l.account, sum(l.debit - l.credit)::int as saldo from journal_lines l join journal_entries e on e.id = l.entry_id
       where e.source_type = 'allocation' group by l.account having sum(l.debit - l.credit) <> 0 order by l.account`;
    return Object.fromEntries(rows.map((r) => [r.account, r.saldo]));
  }

  const keineAbweichung = async (year: number, month: number) => {
    expect(abgleich.abweichungen((await abgleich.vatAbgleich({ year, month })).zeilen)).toEqual([]);
    expect(abgleich.abweichungen((await abgleich.euerAbgleich(year)).zeilen)).toEqual([]);
    // Nur die Zeilen dieses Tests: Siegel früherer Tests zeigen nach dem Leeren der Tabellen ins Leere
    const zeilen = await sql`select id::text from allocations union all select id::text from journal_entries`;
    const ids = new Set(zeilen.map((z) => z.id));
    expect((await sql`select art, befund, zeile::text from haben_integrity_problems(1000)`).filter((p) => ids.has(p.zeile))).toEqual([]);
  };

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)("%s, %s: Direkteinnahme und Gebühr brauchen je eine Sphäre, KOST2 bleibt frei (#3325)", async (kr, art) => {
    await firma(kr, art, false, "gmbh");
    await sql`update company set sphaeren = true`;
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    const projekt = await createCostCenter(actor, { dimension: "kost2", code: kr, name: "Projekt" });
    const sammel = await createCostCenter(actor, { dimension: "kost1", code: `G${kr}`, name: "Gemeinkosten", sphaere: "sammelposten" });
    await bank.importStatement(actor, dkbCsv([["15.10.26", "Erika Beispiel", "Auszahlung", "118,00"]]), null);
    const transactionId = await umsatz(118_00);
    const erloes = { kind: "kategorie", amount: 119_00, kategorie: { kategorie: "erloese", steuersatz: 1900 }, kost2Id: projekt } as const;
    const split = (kost1Id?: string) =>
      bank.allocateSplit(actor, {
        transactionId,
        parts: [
          { ...erloes, kost1Id: sammel },
          { kind: "gebuehren", amount: -100, kost1Id },
        ],
      });
    await expect(bank.allocate(actor, bank.allocationSchema.parse({ ...erloes, transactionId, amount: 118_00 }))).rejects.toThrow("Sphäre");
    await expect(split()).rejects.toThrow(/Teil 2.*Sphäre/);
    expect(await sql`select id from allocations`).toEqual([]);
    expect(await sql`select id from journal_entries`).toEqual([]);
    await split(sammel);
    expect(await sql`select kost1, kost2 from journal_lines where kost2 is not null`).toEqual([{ kost1: `G${kr}`, kost2: kr }]);
  });

  it("rollt eine Aufteilung vollständig zurück, wenn ein Teil die falsche Kostenstellendimension verwendet (#2521)", async () => {
    await firma("SKR03", "ist");
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    const projekt = await createCostCenter(actor, { dimension: "kost1", code: "BAUSPLIT", name: "Bauprojekt" });
    await bank.importStatement(actor, dkbCsv([["15.10.26", "Erika Beispiel", "Nettoauszahlung", "118,00"]]), null);
    await expect(
      bank.allocateSplit(actor, {
        transactionId: await umsatz(118_00),
        parts: [
          { kind: "kategorie", amount: 119_00, kategorie: { kategorie: "erloese", steuersatz: 1900 }, kost1Id: projekt },
          { kind: "gebuehren", amount: -100, kost2Id: projekt },
        ],
      }),
    ).rejects.toThrow("gehört zu KOST1");
    expect(await sql`select id from allocations`).toEqual([]);
    expect(await sql`select id from journal_entries where source_type = 'allocation'`).toEqual([]);
  });

  it.each([
    ["SKR03", "ist", "8400", "1776"],
    ["SKR04", "soll", "4400", "3806"],
  ] as const)("%s, %s: Kostenstellen einer Direkteinnahme bleiben in Journal, DATEV und Gegenbuchung (#2521)", async (kr, versteuerung, erloes, ust) => {
    await firma(kr, versteuerung);
    const { createCostCenter, setCostCenterArchived } = await import("../kostenstellen/index.ts");
    const projekt = `BAU${kr}`;
    const bereich = `NORD${kr}`;
    const kost1Id = await createCostCenter(actor, { dimension: "kost1", code: projekt, name: "Bauprojekt" });
    const kost2Id = await createCostCenter(actor, { dimension: "kost2", code: bereich, name: "Nord" });
    await bank.importStatement(actor, dkbCsv([["15.10.26", "Erika Beispiel", "Anzahlung Material", "119,00"]]), null);
    const transactionId = await umsatz(119_00);
    const buchung = { kind: "kategorie", transactionId, amount: 119_00, kategorie: { kategorie: "erloese", steuersatz: 1900 }, kost1Id, kost2Id };
    await bank.allocate(actor, bank.allocationSchema.parse(buchung));
    const journal = () => sql`
      select l.account, l.debit, l.credit, l.kost1, l.kost2, e.reverses_id from journal_lines l
      join journal_entries e on e.id = l.entry_id where e.source_type = 'allocation' order by l.debit desc, l.credit desc, l.account`;
    const vorher = await journal();
    // Die Umsatzsteuer trägt die KOST1 des Erlöses, nicht die KOST2 (#484)
    expect(vorher.filter((l) => l.kost1 || l.kost2)).toMatchObject([
      { account: erloes, debit: 0, credit: 100_00, kost1: projekt, kost2: bereich },
      { account: ust, debit: 0, credit: 19_00, kost1: projekt, kost2: null },
    ]);
    const stack = parseDatevBuchungsstapel((await datev.datevExport(2026)).bytes);
    expect(stack.bookings).toContainEqual(expect.objectContaining({ costCenter1: projekt, costCenter2: bereich }));

    await setCostCenterArchived(actor, kost1Id, true);
    const [allocation] = await sql<{ id: string }[]>`select id from allocations where transaction_id = ${transactionId}`;
    await bank.reverseAllocation(actor, allocation!.id, "2026-10-15");
    expect((await journal()).filter((l) => l.reverses_id && (l.kost1 || l.kost2))).toMatchObject([
      { account: erloes, debit: 100_00, credit: 0, kost1: projekt, kost2: bereich },
      { account: ust, debit: 19_00, credit: 0, kost1: projekt, kost2: null },
    ]);
    await expect(bank.allocate(actor, bank.allocationSchema.parse(buchung))).rejects.toThrow("ist archiviert");
  });

  it.each([
    ["SKR03", "ist", { bank: "1200", erloese: "8400", ust: "1776" }],
    ["SKR03", "soll", { bank: "1200", erloese: "8400", ust: "1776" }],
    ["SKR04", "ist", { bank: "1800", erloese: "4400", ust: "3806" }],
    ["SKR04", "soll", { bank: "1800", erloese: "4400", ust: "3806" }],
  ] as const)("%s, %s: Zahlung eines Privatkunden mit 19 % (Beispiel aus #324)", async (kr, versteuerung, konten) => {
    await firma(kr, versteuerung);
    await bank.importStatement(actor, dkbCsv([["15.10.26", "Erika Beispiel", "Reparatur Notebook", "119,00"]]), null);
    const transactionId = await umsatz(119_00);
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: 119_00, kategorie: { kategorie: "erloese", steuersatz: 1900 } });

    // Die Umsatzsteuer ist mit der Zahlung fällig, auch bei Ist: kein Umweg über „nicht fällig“
    expect(await salden()).toEqual({ [konten.bank]: 119_00, [konten.erloese]: -100_00, [konten.ust]: -19_00 });
    const [entry] = await sql`select description, locked_at from journal_entries where source_type = 'allocation'`;
    expect(entry!.description).toBe("Erika Beispiel · Erlöse 19 %");
    expect(entry!.locked_at).not.toBeNull();
    // Kategorie und Steuersatz bleiben an der Zuordnung, gesperrt und versiegelt
    const [allocation] = await sql`select id, kind, category, tax_rate from allocations`;
    expect(allocation).toMatchObject({ kind: "kategorie", category: "erloese", tax_rate: 1900 });
    await expect(sql`update allocations set tax_rate = 700 where id = ${allocation!.id}`).rejects.toThrow();
    expect(await sql`select count(*)::int as n from seals where table_name = 'allocations' and row_id = ${allocation!.id}`).toEqual([{ n: 1 }]);
    expect((await bank.transactionDetail(transactionId))?.allocations[0]?.kategorieLabel).toBe("Erlöse 19 %");

    // Voranmeldung Oktober 2026: Kz 81 mit 100 € und 19 € Steuer, bei Ist wie bei Soll am Tag der Zahlung
    const oktober = await figures.computeVatFigures({ year: 2026, month: 10 });
    expect([oktober.kz81, oktober.tax81, oktober.kz66]).toEqual([100_00, 19_00, 0]);
    expect(oktober.revenue).toMatchObject([{ type: "direkt", transactionId, date: "2026-10-15", rate: 1900, base: 100_00, tax: 19_00 }]);
    expect((await figures.computeVatFigures({ year: 2026, month: 9 })).kz81).toBe(0);

    // EÜR: 100 € steuerpflichtige Einnahme, 19 € vereinnahmte Umsatzsteuer; in der Anlage EÜR ebenso
    const euer = await reports.euerForYear(2026);
    expect(euer.einnahmen.find((l) => l.key === "einnahmenSteuerpflichtig")?.amount).toBe(100_00);
    expect(euer.einnahmen.find((l) => l.key === "vereinnahmteUst")?.amount).toBe(19_00);
    const year = await annual.euerYear(2026);
    expect([year.figures.steuerpflichtig, year.figures.vereinnahmteUst]).toEqual([100_00, 19_00]);
    await keineAbweichung(2026, 10);

    // DATEV: Erlös auf dem Automatikkonto mit BU 40 (wie bei Rechnungen), die Steuer ohne Schlüssel
    const stack = parseDatevBuchungsstapel((await datev.datevExport(2026)).bytes);
    expect(stack.bookings.map((b) => `${b.account}/${b.contraAccount}/${b.buKey}/${b.amount}`).sort()).toEqual(
      [`${konten.bank}/${konten.erloese}/40/10000`, `${konten.bank}/${konten.ust}//1900`].sort(),
    );
  });

  it("SKR04, Soll: 7 % und Erstattung an den Kunden mindern Kz 86 im Monat der Erstattung; Aufheben stellt alles zurück", async () => {
    await firma("SKR04", "soll");
    await bank.importStatement(
      actor,
      dkbCsv([
        ["03.11.26", "Max Leser", "Buchverkauf", "107,00"],
        ["20.12.26", "Max Leser", "Rückgabe", "-21,40"],
      ]),
      null,
    );
    await bank.allocate(actor, {
      kind: "kategorie",
      transactionId: await umsatz(107_00),
      amount: 107_00,
      kategorie: { kategorie: "erloese", steuersatz: 700 },
    });
    await bank.allocate(actor, {
      kind: "kategorie",
      transactionId: await umsatz(-21_40),
      amount: -21_40,
      kategorie: { kategorie: "erloese", steuersatz: 700 },
    });
    expect(await salden()).toEqual({ "1800": 85_60, "3801": -5_60, "4300": -80_00 });
    const november = await figures.computeVatFigures({ year: 2026, month: 11 });
    expect([november.kz86, november.tax86]).toEqual([100_00, 7_00]);
    const dezember = await figures.computeVatFigures({ year: 2026, month: 12 });
    expect([dezember.kz86, dezember.tax86]).toEqual([-20_00, -1_40]);
    await keineAbweichung(2026, 11);
    await keineAbweichung(2026, 12);
    expect((await reports.euerForYear(2026)).einnahmen.find((l) => l.key === "einnahmenSteuerpflichtig")?.amount).toBe(80_00);

    // Aufgehoben im November, festes Datum statt heute: Ab Dezember fiele die Gegenzeile sonst in einen anderen Monat
    const [first] = await sql`select id from allocations where amount = 10700`;
    await bank.reverseAllocation(actor, first!.id, "2026-11-30");
    expect(await salden()).toEqual({ "1800": -21_40, "3801": 1_40, "4300": 20_00 });
    const [reversal] = await sql`select category, tax_rate, amount from allocations where reverses_id = ${first!.id}`;
    expect(reversal).toMatchObject({ category: "erloese", tax_rate: 700, amount: -107_00 });
    expect((await figures.computeVatFigures({ year: 2026, month: 11 })).kz86).toBe(0);
    await keineAbweichung(2026, 11);
  });

  it.each([
    ["SKR03", "ist", { bank: "1200", aufwand: "4920" }],
    ["SKR04", "soll", { bank: "1800", aufwand: "6805" }],
  ] as const)("%s, %s: Ausgabe auf eine Kategorie brutto ohne Vorsteuer; mit Steuersatz abgelehnt", async (kr, versteuerung, konten) => {
    await firma(kr, versteuerung);
    await bank.importStatement(actor, dkbCsv([["05.05.26", "Funknetz Mobil", "Prepaid-Aufladung", "-35,70"]]), null);
    const transactionId = await umsatz(-35_70);
    await expect(
      bank.allocate(actor, { kind: "kategorie", transactionId, amount: -35_70, kategorie: { kategorie: "telefon", steuersatz: 1900 } }),
    ).rejects.toThrow(/keine Vorsteuer/);
    await expect(bank.allocate(actor, { kind: "kategorie", transactionId, amount: -35_70, kategorie: { kategorie: "anlage", steuersatz: 0 } })).rejects.toThrow(
      /nur mit Beleg/,
    );
    expect(await salden()).toEqual({});

    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: -35_70, kategorie: { kategorie: "telefon", steuersatz: 0 } });
    expect(await salden()).toEqual({ [konten.bank]: -35_70, [konten.aufwand]: 35_70 });
    const mai = await figures.computeVatFigures({ year: 2026, month: 5 });
    expect([mai.kz66, mai.kz81]).toEqual([0, 0]);
    const euer = await reports.euerForYear(2026);
    expect(euer.ausgaben.find((l) => l.key === "ausgabe:telefon")?.amount).toBe(35_70);
    expect(euer.ausgaben.find((l) => l.key === "vorsteuer")?.amount).toBe(0);
    expect((await annual.euerYear(2026)).figures.telekommunikation).toBe(35_70);
    await keineAbweichung(2026, 5);
  });

  it.each([
    ["SKR03", "ist", "ausgangsfrachten", { bank: "1200", aufwand: "4730" }],
    ["SKR04", "soll", "verpackung", { bank: "1800", aufwand: "6710" }],
  ] as const)("%s, %s: direkt gebuchte Warenabgabe „%s“ steht in Kz 227 der Anlage EÜR (#2971)", async (kr, versteuerung, kategorie, konten) => {
    await firma(kr, versteuerung);
    await bank.importStatement(actor, dkbCsv([["12.06.26", "Paketdienst Nord", "Sammelrechnung Mai", "-59,50"]]), null);
    const transactionId = await umsatz(-59_50);
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: -59_50, kategorie: { kategorie, steuersatz: 0 } });
    expect(await salden()).toEqual({ [konten.bank]: -59_50, [konten.aufwand]: 59_50 });
    expect((await figures.computeVatFigures({ year: 2026, month: 6 })).kz66).toBe(0);
    const euer = await reports.euerForYear(2026);
    expect(euer.ausgaben.find((l) => l.key === `ausgabe:${kategorie}`)?.amount).toBe(59_50);
    const anlage = await annual.euerYear(2026);
    expect(anlage.figures.verpackungTransport).toBe(59_50);
    expect(anlage.figures.uebrige).toBeUndefined();
    await keineAbweichung(2026, 6);
  });

  // Ohne Rechnung keine Vorsteuer (§ 15 Abs. 1 Satz 1 Nr. 1 UStG): Die Vorsteuer aus der Fracht kommt über den Beleg (kategorien.test.ts)
  it.each([
    ["SKR03", "ist", { bank: "1200", aufwand: "3800" }],
    ["SKR04", "soll", { bank: "1800", aufwand: "5800" }],
  ] as const)("%s, %s: direkt gebuchte Bezugsnebenkosten stehen in der Zeile des Wareneinkaufs (#3374)", async (kr, versteuerung, konten) => {
    await firma(kr, versteuerung);
    await bank.importStatement(actor, dkbCsv([["12.06.26", "Spedition Nord", "Fracht Mai", "-59,50"]]), null);
    const transactionId = await umsatz(-59_50);
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: -59_50, kategorie: { kategorie: "bezugsnebenkosten", steuersatz: 0 } });
    expect(await salden()).toEqual({ [konten.bank]: -59_50, [konten.aufwand]: 59_50 });
    expect((await figures.computeVatFigures({ year: 2026, month: 6 })).kz66).toBe(0);
    const euer = await reports.euerForYear(2026);
    expect(euer.ausgaben.find((l) => l.key === "ausgabe:bezugsnebenkosten")?.amount).toBe(59_50);
    const anlage = await annual.euerYear(2026);
    expect(anlage.figures.waren).toBe(59_50);
    expect(anlage.figures.uebrige).toBeUndefined();
    await keineAbweichung(2026, 6);
  });

  it.each([
    ["SKR03", "ist", { bank: "1200", aufwand: "3850" }],
    ["SKR04", "soll", { bank: "1800", aufwand: "5840" }],
  ] as const)("%s, %s: direkt gebuchte Zölle stehen in der Zeile des Wareneinkaufs (#3601)", async (kr, versteuerung, konten) => {
    await firma(kr, versteuerung);
    await bank.importStatement(actor, dkbCsv([["12.06.26", "Zoll Musterstadt", "Einfuhrabgaben Mai", "-45,00"]]), null);
    const transactionId = await umsatz(-45_00);
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: -45_00, kategorie: { kategorie: "zoelle", steuersatz: 0 } });
    expect(await salden()).toEqual({ [konten.bank]: -45_00, [konten.aufwand]: 45_00 });
    expect((await figures.computeVatFigures({ year: 2026, month: 6 })).kz66).toBe(0);
    const euer = await reports.euerForYear(2026);
    expect(euer.ausgaben.find((l) => l.key === "ausgabe:zoelle")?.amount).toBe(45_00);
    const anlage = await annual.euerYear(2026);
    expect(anlage.figures.waren).toBe(45_00);
    expect(anlage.figures.uebrige).toBeUndefined();
    await keineAbweichung(2026, 6);
  });

  it.each([
    ["SKR03", "soll", { bank: "1200", aufwand: "4969" }],
    ["SKR04", "ist", { bank: "1800", aufwand: "6859" }],
  ] as const)("%s, %s: direkt gebuchte Entsorgung steht bei den übrigen Betriebsausgaben (#3301)", async (kr, versteuerung, konten) => {
    await firma(kr, versteuerung);
    await bank.importStatement(actor, dkbCsv([["12.06.26", "Containerdienst Süd", "Abholung Mai", "-89,25"]]), null);
    const transactionId = await umsatz(-89_25);
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: -89_25, kategorie: { kategorie: "entsorgung", steuersatz: 0 } });
    expect(await salden()).toEqual({ [konten.bank]: -89_25, [konten.aufwand]: 89_25 });
    expect((await figures.computeVatFigures({ year: 2026, month: 6 })).kz66).toBe(0);
    expect((await reports.euerForYear(2026)).ausgaben.find((l) => l.key === "ausgabe:entsorgung")?.amount).toBe(89_25);
    expect((await annual.euerYear(2026)).figures.uebrige).toBe(89_25);
    await keineAbweichung(2026, 6);
  });

  it("SKR03, ist: ein älteres eigenes Konto auf 4969 zählt auch Entsorgung wie seine Elternkategorie (#3301)", async () => {
    await firma("SKR03", "ist");
    await sql`delete from own_accounts`;
    // Bestand von vor #3301: Damals war 4969 frei; heute meldet „Kette prüfen“ die Kollision, Haben deutet nichts um
    await sql`insert into own_accounts (kontenrahmen, account, name, parent_category, created_by)
      values ('SKR03', '4969', 'Containerdienst', 'reparatur', 'test-user')`;
    await bank.importStatement(actor, dkbCsv([["12.06.26", "Containerdienst Süd", "Abholung Mai", "-89,25"]]), null);
    const transactionId = await umsatz(-89_25);
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: -89_25, kategorie: { kategorie: "entsorgung", steuersatz: 0 } });
    expect(await salden()).toEqual({ "1200": -89_25, "4969": 89_25 });
    const anlage = await annual.euerYear(2026);
    expect(anlage.figures.erhaltung).toBe(89_25);
    expect(anlage.figures.uebrige).toBeUndefined();
    await sql`delete from own_accounts`;
  });

  it("SKR04, soll: eigenes Konto unter Ausgangsfrachten trägt dessen Nummer, die EÜR zählt es wie die Kategorie (#2918)", async () => {
    await firma("SKR04", "soll");
    await sql`delete from own_accounts`;
    const id = await konten.createOwnAccount(actor, { account: "6741", name: "Paketdienst", parentCategory: "ausgangsfrachten" });
    await bank.importStatement(actor, dkbCsv([["12.06.26", "Paketdienst Nord", "Sammelrechnung Mai", "-59,50"]]), null);
    const transactionId = await umsatz(-59_50);
    await bank.allocate(actor, {
      kind: "kategorie",
      transactionId,
      amount: -59_50,
      kategorie: { kategorie: "ausgangsfrachten", steuersatz: 0, ownAccountId: id },
    });
    expect(await salden()).toEqual({ "1800": -59_50, "6741": 59_50 });
    expect((await bank.transactionDetail(transactionId))?.allocations[0]?.kategorieLabel).toBe("Paketdienst (6741)");
    const anlage = await annual.euerYear(2026);
    expect(anlage.figures.verpackungTransport).toBe(59_50);
    expect(anlage.figures.uebrige).toBeUndefined();
    await keineAbweichung(2026, 6);
  });

  it("Aufteilung: Erlös und Privateinlage in einem Zahlungseingang", async () => {
    await firma("SKR03", "ist");
    await bank.importStatement(actor, dkbCsv([["12.08.26", "Erika Beispiel", "Reparatur und Rückzahlung", "150,00"]]), null);
    await bank.allocateSplit(actor, {
      transactionId: await umsatz(150_00),
      parts: [
        { kind: "kategorie", amount: 119_00, kategorie: { kategorie: "erloese", steuersatz: 1900 } },
        { kind: "privat", amount: 31_00 },
      ],
    });
    expect(await salden()).toEqual({ "1200": 150_00, "1776": -19_00, "1890": -31_00, "8400": -100_00 });
    expect((await figures.computeVatFigures({ year: 2026, month: 8 })).tax81).toBe(19_00);
    await keineAbweichung(2026, 8);
  });

  it("Aufteilung in zwei Erlöse zum selben Satz: EÜR rechnet die Steuer je Teil wie Journal und Voranmeldung", async () => {
    // 2 × 50 € brutto zu 19 %: je Teil 7,98 € Steuer (zusammen 15,96 €); aus 100 € gerechnet wären es 15,97 €
    await firma("SKR03", "ist");
    await bank.importStatement(actor, dkbCsv([["14.09.26", "Erika Beispiel", "Zwei Reparaturen", "100,00"]]), null);
    await bank.allocateSplit(actor, {
      transactionId: await umsatz(100_00),
      parts: [
        { kind: "kategorie", amount: 50_00, kategorie: { kategorie: "erloese", steuersatz: 1900 } },
        { kind: "kategorie", amount: 50_00, kategorie: { kategorie: "erloese", steuersatz: 1900 } },
      ],
    });
    expect(await salden()).toEqual({ "1200": 100_00, "1776": -15_96, "8400": -84_04 });
    expect((await figures.computeVatFigures({ year: 2026, month: 9 })).tax81).toBe(15_96);
    const euer = await reports.euerForYear(2026);
    expect(euer.einnahmen.find((l) => l.key === "einnahmenSteuerpflichtig")?.amount).toBe(84_04);
    expect(euer.einnahmen.find((l) => l.key === "vereinnahmteUst")?.amount).toBe(15_96);
  });

  it("Kleinunternehmer: Erlöse ohne Umsatzsteuer (§ 19 UStG), ein Steuersatz wird abgelehnt", async () => {
    await firma("SKR03", "ist", true);
    await bank.importStatement(actor, dkbCsv([[heuteDkb, "Erika Beispiel", "Reparatur", "50,00"]]), null);
    const transactionId = await umsatz(50_00);
    await expect(
      bank.allocate(actor, { kind: "kategorie", transactionId, amount: 50_00, kategorie: { kategorie: "erloese", steuersatz: 1900 } }),
    ).rejects.toThrow(/Kleinunternehmer/);
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: 50_00, kategorie: { kategorie: "erloese", steuersatz: 0 } });
    expect(await salden()).toEqual({ "1200": 50_00, "8192": -50_00 });
    const euer = await reports.euerForYear(Number(heute.slice(0, 4)));
    expect(euer.einnahmen.find((l) => l.key === "einnahmenKleinunternehmer")?.amount).toBe(50_00);
    expect(euer.einnahmen.find((l) => l.key === "vereinnahmteUst")?.amount).toBe(0);
  });

  it("Ohne Kleinunternehmer gehen 0 % nur über eine Rechnung", async () => {
    await firma("SKR03", "soll");
    await bank.importStatement(actor, dkbCsv([["12.08.26", "Erika Beispiel", "Reparatur", "50,00"]]), null);
    await expect(
      bank.allocate(actor, { kind: "kategorie", transactionId: await umsatz(50_00), amount: 50_00, kategorie: { kategorie: "erloese", steuersatz: 0 } }),
    ).rejects.toThrow(/über eine Rechnung/);
  });

  it.each([
    ["SKR03", "ist", "1200", "8100"],
    ["SKR04", "soll", "1800", "4100"],
  ] as const)("%s, %s: einen vollständig bezahlten steuerfreien Umsatz direkt buchen (#1216)", async (rahmen, versteuerung, bankkonto, erloeskonto) => {
    await firma(rahmen, versteuerung);
    await bank.importStatement(actor, dkbCsv([["06.01.26", "Erika Beispiel", "Heilbehandlung Praxis 1", "150,00"]]), null);
    const kategorie = {
      kategorie: "steuerfrei",
      steuersatz: 0,
      exemption: { number: "14", letter: "a" },
      serviceDate: "2026-01-06",
      fullPaymentAmount: 150_00,
    };
    await bank.allocate(actor, { kind: "kategorie", transactionId: await umsatz(150_00), amount: 150_00, kategorie });

    expect(await salden()).toEqual({ [bankkonto]: 150_00, [erloeskonto]: -150_00 });
    const januar = await figures.computeVatFigures({ year: 2026, month: 1 });
    expect([januar.kz48, januar.kz81, januar.tax81, januar.kz86]).toEqual([150_00, 0, 0, 0]);
    expect((await annual.euerYear(2026)).figures.steuerfrei).toBe(150_00);
    await keineAbweichung(2026, 1);
  });

  it("bucht steuerfreie Erlöse nur mit Bestätigung des vollständigen Zahlbetrags (#1216)", async () => {
    await firma("SKR03", "ist");
    await bank.importStatement(actor, dkbCsv([["06.02.26", "Erika Beispiel", "Heilbehandlung Praxis 1", "150,00"]]), null);
    const transactionId = await umsatz(150_00);
    const kategorie = { kategorie: "steuerfrei", steuersatz: 0, exemption: { number: "14", letter: "a" }, serviceDate: "2026-01-21" };
    await expect(bank.allocate(actor, { kind: "kategorie", transactionId, amount: 150_00, kategorie })).rejects.toThrow(/vollständig bezahlt/);
    const bestaetigt = { ...kategorie, fullPaymentAmount: 150_00 };
    await expect(bank.allocate(actor, { kind: "kategorie", transactionId, amount: 75_00, kategorie: bestaetigt })).rejects.toThrow(/vollständig bezahlt/);
    expect(await salden()).toEqual({});
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: 150_00, kategorie: bestaetigt });
    expect(await salden()).toEqual({ "1200": 150_00, "8100": -150_00 });
  });

  it("prüft die volle Zahlung je Aufteilung und führt ihre Kostenstellen bis zur Gegenbuchung (#1216, #2521)", async () => {
    await firma("SKR03", "ist");
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    const kost1Id = await createCostCenter(actor, { dimension: "kost1", code: "PRAXIS", name: "Praxis" });
    const kost2Id = await createCostCenter(actor, { dimension: "kost2", code: "STANDORT", name: "Standort" });
    await bank.importStatement(actor, dkbCsv([["06.02.26", "Erika Beispiel", "Sammelzahlung Beispiel", "181,00"]]), null);
    const transactionId = await umsatz(181_00);
    const kategorie = { kategorie: "steuerfrei", steuersatz: 0, exemption: { number: "14", letter: "a" }, serviceDate: "2026-01-21" };
    const aufteilen = (fullPaymentAmount: number) =>
      bank.allocateSplit(actor, {
        transactionId,
        parts: [
          { kind: "privat", amount: 31_00 },
          { kind: "kategorie", amount: 150_00, kategorie: { ...kategorie, fullPaymentAmount }, kost1Id, kost2Id },
        ],
      });
    await expect(aufteilen(181_00)).rejects.toThrow(/vollständig bezahlt/);
    expect(await salden()).toEqual({});
    await aufteilen(150_00);
    expect(await salden()).toMatchObject({ "1200": 181_00, "8100": -150_00 });
    expect((await figures.computeVatFigures({ year: 2026, month: 1 })).kz48).toBe(150_00);
    const journal = () => sql`select l.account, l.debit, l.credit, l.kost1, l.kost2 from journal_lines l
      where l.kost1 is not null or l.kost2 is not null order by l.debit`;
    const erloes = { account: "8100", debit: 0, credit: 150_00, kost1: "PRAXIS", kost2: "STANDORT" };
    expect(await journal()).toEqual([erloes]);
    const stack = parseDatevBuchungsstapel((await datev.datevExport(2026)).bytes);
    expect(stack.bookings.filter((buchung) => buchung.costCenter1 || buchung.costCenter2)).toMatchObject([
      { amount: 150_00, costCenter1: "PRAXIS", costCenter2: "STANDORT" },
    ]);

    const [allocation] = await sql<{ id: string }[]>`select id from allocations where transaction_id = ${transactionId} and category = 'steuerfrei'`;
    await bank.reverseAllocation(actor, allocation!.id, "2026-03-07");
    expect(await journal()).toEqual([erloes, { ...erloes, debit: 150_00, credit: 0 }]);
    expect((await figures.computeVatFigures({ year: 2026, month: 3 })).kz48).toBe(-150_00);
  });

  it("steuerfreie Direktbuchung: Leistung für Kz 48, Zahlung für EÜR, Aufhebung am Wirktag (#1216)", async () => {
    await firma("SKR03", "ist");
    await bank.importStatement(actor, dkbCsv([["06.02.26", "Erika Beispiel", "Heilbehandlung Praxis 1", "150,00"]]), null);
    const transactionId = await umsatz(150_00);
    const exemption = { number: "14", letter: "a" };
    const kategorie = { kategorie: "steuerfrei", steuersatz: 0, exemption, serviceDate: "2026-01-21", fullPaymentAmount: 150_00 };
    await expect(
      bank.allocate(actor, { kind: "kategorie", transactionId, amount: 150_00, kategorie: { ...kategorie, serviceDate: "2026-02-20" } }),
    ).rejects.toThrow(/bei Zahlung bereits erbracht/);
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: 150_00, kategorie });
    const kz48 = async (month: number) => (await figures.computeVatFigures({ year: 2026, month })).kz48;
    expect(await Promise.all([kz48(1), kz48(2)])).toEqual([150_00, 0]);
    expect((await annual.euerYear(2026)).figures.steuerfrei).toBe(150_00);
    expect(await salden()).toEqual({ "1200": 150_00, "8100": -150_00 });
    const [buchung] = await sql`select id, service_date::text, tax_exemption from allocations where transaction_id = ${transactionId}`;
    expect(buchung).toMatchObject({ service_date: "2026-01-21", tax_exemption: { provision: exemption, ancillary: null } });
    await bank.reverseAllocation(actor, buchung!.id, "2026-03-07");
    const [gegenzeile] = await sql`select service_date::text, tax_exemption, amount, date::text from allocations where reverses_id = ${buchung!.id}`;
    expect(gegenzeile).toMatchObject({ service_date: "2026-01-21", tax_exemption: buchung!.tax_exemption, amount: -150_00, date: "2026-03-07" });
    expect(await Promise.all([kz48(1), kz48(2), kz48(3)])).toEqual([150_00, 0, -150_00]);
    expect(await salden()).toEqual({});
    expect((await annual.euerYear(2026)).figures.steuerfrei ?? 0).toBe(0);
  });

  it("Jahreswechsel: Jahres-USt nach Leistung, Gesamtumsatz nach Zahlung und Befreiung (#1216)", async () => {
    await firma("SKR03", "ist");
    await bank.importStatement(actor, dkbCsv([["06.01.26", "Erika Beispiel", "Heilbehandlung Praxis 1", "150,00"]]), null);
    const transactionId = await umsatz(150_00);
    const kategorie = {
      kategorie: "steuerfrei",
      steuersatz: 0,
      exemption: { number: "14", letter: "a" },
      serviceDate: "2025-12-19",
      fullPaymentAmount: 150_00,
    };
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: 150_00, kategorie });
    const leistung = await ustErklaerung.ustYear(2025);
    expect(leistung.figures).toMatchObject({ kz48Zeile46: 0, kz48Zeile47: 150_00 });
    expect(leistung.kz48Gesperrt).toEqual([]);
    expect((await ustErklaerung.ustYear(2026)).figures.kz48Zeile47).toBe(0);
    expect((await annual.euerYear(2025)).figures.steuerfrei).toBeUndefined();
    expect((await annual.euerYear(2026)).figures.steuerfrei).toBe(150_00);
    const gesamtumsatz = await umsatzAuswertung.gesamtumsatzForYear(2026);
    expect(gesamtumsatz).toMatchObject({ included: 0, complete: true });
    expect(gesamtumsatz.items).toContainEqual(expect.objectContaining({ transactionId, occurredOn: "2026-01-06", decision: "excluded", net: 150_00 }));
  });

  it("Jahres-USt übernimmt Nummernzusatz und Buchstabe einer strukturierten Befreiung getrennt (#1216)", async () => {
    await firma("SKR03", "ist");
    await bank.importStatement(actor, dkbCsv([["06.01.26", "Erika Beispiel", "Arbeitsförderung Beispiel", "150,00"]]), null);
    const kategorie = {
      kategorie: "steuerfrei",
      steuersatz: 0,
      exemption: { number: "15b", letter: "a" },
      serviceDate: "2026-01-06",
      fullPaymentAmount: 150_00,
    };
    await bank.allocate(actor, { kind: "kategorie", transactionId: await umsatz(150_00), amount: 150_00, kategorie });
    expect((await ustErklaerung.ustYear(2026)).figures).toMatchObject({ kz48Zeile47: 150_00, kz48Zeile47Nummern: "15b a" });
  });

  it.each([
    ["SKR03", "ist", { bank: "1200", konto: "2742" }],
    ["SKR04", "soll", { bank: "1800", konto: "4970" }],
  ] as const)("%s, %s: nicht steuerbare Einnahme (#1131) ohne Kennzahl, Rückforderung mindert, Aufheben stellt zurück", async (kr, versteuerung, konten) => {
    await firma(kr, versteuerung);
    await bank.importStatement(
      actor,
      dkbCsv([
        ["06.01.26", "Versandlager GmbH", "Erstattung verlorene Ware", "12,50"],
        ["22.01.26", "Versandlager GmbH", "Rückforderung Erstattung", "-4,20"],
      ]),
      null,
    );
    const erstattung = await umsatz(12_50);
    const nichtSteuerbar = { kategorie: "nichtSteuerbar", steuersatz: 0 } as const;
    await expect(
      bank.allocate(actor, { kind: "kategorie", transactionId: erstattung, amount: 12_50, kategorie: { kategorie: "nichtSteuerbar", steuersatz: 1900 } }),
    ).rejects.toThrow(/keine Umsatzsteuer/);
    await bank.allocate(actor, { kind: "kategorie", transactionId: erstattung, amount: 12_50, kategorie: nichtSteuerbar });
    await bank.allocate(actor, { kind: "kategorie", transactionId: await umsatz(-4_20), amount: -4_20, kategorie: nichtSteuerbar });

    // Bank an Schadenersatz, ohne Steuerschlüssel (UStAE 1.3 Abs. 1: kein Leistungsaustausch)
    expect(await salden()).toEqual({ [konten.bank]: 8_30, [konten.konto]: -8_30 });
    const codes = await sql`select l.tax_code from journal_lines l join journal_entries e on e.id = l.entry_id where e.source_type = 'allocation'`;
    expect(codes.every((c) => c.tax_code === null)).toBe(true);
    const [entry] = await sql`select description from journal_entries where source_type = 'allocation' order by date limit 1`;
    expect(entry!.description).toBe("Versandlager GmbH · Nicht steuerbare Einnahme");
    expect((await bank.transactionDetail(erstattung))?.allocations[0]?.kategorieLabel).toBe("Nicht steuerbare Einnahme");

    // Voranmeldung Januar 2026: keine Kennzahl, nicht in der Liste der Umsätze, bei Ist wie bei Soll
    const januar = await figures.computeVatFigures({ year: 2026, month: 1 });
    expect([januar.kz81, januar.tax81, januar.kz86, januar.kz45, januar.kz48]).toEqual([0, 0, 0, 0, 0]);
    expect(januar.revenue).toEqual([]);

    // EÜR und Anlage EÜR: 8,30 € in „Umsatzsteuerfreie und nicht steuerbare Betriebseinnahmen“ (Zeile 16)
    const euer = await reports.euerForYear(2026);
    expect(euer.einnahmen.find((l) => l.key === "einnahmenSteuerfrei")?.amount).toBe(8_30);
    expect(euer.einnahmen.find((l) => l.key === "einnahmenKleinunternehmer")?.amount ?? 0).toBe(0);
    expect((await annual.euerYear(2026)).figures.steuerfrei).toBe(8_30);
    await keineAbweichung(2026, 1);

    // DATEV: kein Automatikkonto, also ohne BU-Schlüssel
    const stack = parseDatevBuchungsstapel((await datev.datevExport(2026)).bytes);
    const schadenersatz = stack.bookings.filter((b) => b.account === konten.konto || b.contraAccount === konten.konto);
    expect(schadenersatz.map((b) => b.buKey ?? "")).toEqual(["", ""]);

    // Aufheben: Gegenzeile mit derselben Kategorie, das Konto geht auf die Rückforderung zurück
    // Festes Datum im Januar statt heute: Ab 2027 fiele die Gegenzeile sonst nicht mehr in die EÜR 2026
    const [first] = await sql`select id from allocations where amount = 1250`;
    await bank.reverseAllocation(actor, first!.id, "2026-01-31");
    expect(await salden()).toEqual({ [konten.bank]: -4_20, [konten.konto]: 4_20 });
    const [reversal] = await sql`select category, tax_rate, amount from allocations where reverses_id = ${first!.id}`;
    expect(reversal).toMatchObject({ category: "nichtSteuerbar", tax_rate: 0, amount: -12_50 });
    expect((await reports.euerForYear(2026)).einnahmen.find((l) => l.key === "einnahmenSteuerfrei")?.amount).toBe(-4_20);
    await keineAbweichung(2026, 1);
  });

  it("Aufteilung: Erlös mit 19 % und nicht steuerbare Einnahme in einem Eingang (#1131)", async () => {
    await firma("SKR03", "ist");
    await bank.importStatement(actor, dkbCsv([["12.08.26", "Versandlager GmbH", "Auszahlung mit Erstattung", "150,00"]]), null);
    await bank.allocateSplit(actor, {
      transactionId: await umsatz(150_00),
      parts: [
        { kind: "kategorie", amount: 119_00, kategorie: { kategorie: "erloese", steuersatz: 1900 } },
        { kind: "kategorie", amount: 31_00, kategorie: { kategorie: "nichtSteuerbar", steuersatz: 0 } },
      ],
    });
    expect(await salden()).toEqual({ "1200": 150_00, "1776": -19_00, "2742": -31_00, "8400": -100_00 });
    const august = await figures.computeVatFigures({ year: 2026, month: 8 });
    expect([august.kz81, august.tax81]).toEqual([100_00, 19_00]);
    expect(august.revenue).toHaveLength(1);
    await keineAbweichung(2026, 8);
  });

  it.each([
    ["SKR03", "1200", "8603"],
    ["SKR04", "1800", "4830"],
  ] as const)("%s: Karten-Cashback auf sonstige betriebliche Erträge buchen (#2374)", async (kontenrahmen, bankkonto, ertragskonto) => {
    await firma(kontenrahmen, "ist", true);
    await bank.importStatement(actor, dkbCsv([[heuteDkb, "Musterbank", "Pro Cashback from plan", "0,25"]]), null);
    const transactionId = await umsatz(25);
    await expect(
      bank.allocate(actor, { kind: "kategorie", transactionId, amount: 25, kategorie: { kategorie: "kartenCashback", steuersatz: 1900 } }),
    ).rejects.toThrow(/keine Umsatzsteuer/);
    await bank.allocate(actor, { kind: "kategorie", transactionId, amount: 25, kategorie: { kategorie: "kartenCashback", steuersatz: 0 } });
    expect(await salden()).toEqual({ [bankkonto]: 25, [ertragskonto]: -25 });
    const year = Number(heute.slice(0, 4));
    const month = Number(heute.slice(5, 7));
    expect(await figures.computeVatFigures({ year, month })).toMatchObject({ kz48: 0, kz48Kleinunternehmer: 0, kz81: 0, revenue: [] });
    const euer = await annual.euerYear(year);
    expect(euer.figures).toMatchObject({ kleinunternehmer: 25, kleinunternehmerAbzuege: 25 });
    expect(euer.gewinn).toBe(25);
    const gesamtumsatz = await (await import("../auswertungen/gesamtumsatz.ts")).gesamtumsatzForYear(year);
    expect(gesamtumsatz.items).toContainEqual(expect.objectContaining({ transactionId, decision: "excluded", net: 25 }));
    const { bookings } = parseDatevBuchungsstapel((await datev.datevExport(year)).bytes);
    expect(bookings.filter((b) => b.account === ertragskonto || b.contraAccount === ertragskonto).map((b) => b.buKey ?? "")).toEqual([""]);
    await keineAbweichung(year, month);
    const [buchung] = await sql`select id from allocations where transaction_id = ${transactionId}`;
    await bank.reverseAllocation(actor, buchung!.id, heute);
    expect(await salden()).toEqual({});
    const nachAufhebung = await annual.euerYear(year);
    expect(nachAufhebung.figures.kleinunternehmerAbzuege ?? 0).toBe(0);
    expect(nachAufhebung.gewinn).toBe(0);
  });

  it("Die Datenbank lehnt eine Zuordnung „kategorie“ ohne Kategorie ab und Kategorie an anderen Arten", async () => {
    await firma("SKR03", "ist");
    await bank.importStatement(actor, dkbCsv([["12.08.26", "Erika Beispiel", "Reparatur", "50,00"]]), null);
    const transactionId = await umsatz(50_00);
    await expect(sql`insert into allocations (transaction_id, kind, amount) values (${transactionId}, 'kategorie', 5000)`).rejects.toThrow(
      /allocations_kategorie/,
    );
    await expect(
      sql`insert into allocations (transaction_id, kind, amount, category, tax_rate) values (${transactionId}, 'privat', 5000, 'erloese', 1900)`,
    ).rejects.toThrow(/allocations_kategorie/);
  });
  it("Eigenes Aufwandskonto (#270): die Aufwandszeile trägt dessen Nummer, die Zuordnung die ID; der Storno kopiert beides", async () => {
    await firma("SKR03", "ist");
    await sql`delete from own_accounts`;
    const [konto] = await sql<{ id: string }[]>`
      insert into own_accounts (kontenrahmen, account, name, parent_category, created_by)
      values ('SKR03', '4985', 'Werkstattbedarf', 'telefon', 'test-user') returning id`;
    await bank.importStatement(actor, dkbCsv([["05.05.26", "Funknetz Mobil", "Ersatzteil Telefon", "-35,70"]]), null);
    const transactionId = await umsatz(-35_70);
    await bank.allocate(actor, {
      kind: "kategorie",
      transactionId,
      amount: -35_70,
      kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId: konto!.id },
    });
    // Nur die Kontonummer ersetzt das eigene Konto; Betrag und fehlende Vorsteuer bleiben wie bei der Kategorie
    expect(await salden()).toEqual({ "1200": -35_70, "4985": 35_70 });
    const [allocation] = await sql`select id, own_account_id, category, tax_rate from allocations`;
    expect(allocation).toMatchObject({ own_account_id: konto!.id, category: "telefon", tax_rate: 0 });
    expect((await bank.transactionDetail(transactionId))?.allocations[0]?.kategorieLabel).toBe("Werkstattbedarf (4985)");

    await bank.reverseAllocation(actor, allocation!.id, "2026-05-31");
    const [reversal] = await sql`select own_account_id, amount from allocations where reverses_id = ${allocation!.id}`;
    expect(reversal).toMatchObject({ own_account_id: konto!.id, amount: 35_70 });
    expect(await salden()).toEqual({});
  });

  it.each([
    ["SKR03", "ist", "1200", "4985", "4920"],
    ["SKR04", "ist", "1800", "6950", "6805"],
    ["SKR03", "soll", "1200", "4985", "4920"],
  ] as const)(
    "%s, %s: eigenes Aufwandskonto ersetzt nur die Nummer; EÜR und Voranmeldung bleiben bei der Kategorie",
    async (kr, versteuerung, bankKonto, eigenes, kategorieKonto) => {
      await firma(kr, versteuerung);
      await sql`delete from own_accounts`;
      const [konto] = await sql<{ id: string }[]>`
        insert into own_accounts (kontenrahmen, account, name, parent_category, created_by)
        values (${kr}, ${eigenes}, 'Werkstattbedarf', 'telefon', 'test-user') returning id`;
      await bank.importStatement(
        actor,
        dkbCsv([
          ["05.05.26", "Funknetz Mobil", "Ersatzteil Telefon", "-35,70"],
          ["06.05.26", "Funknetz Mobil", "Zweite Ausgabe", "-20,00"],
        ]),
        null,
      );
      await bank.allocate(actor, {
        kind: "kategorie",
        transactionId: await umsatz(-35_70),
        amount: -35_70,
        kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId: konto!.id },
      });
      // Dieselbe Kategorie ohne eigenes Konto: Es bleibt bei ihrer Nummer
      await bank.allocate(actor, {
        kind: "kategorie",
        transactionId: await umsatz(-20_00),
        amount: -20_00,
        kategorie: { kategorie: "telefon", steuersatz: 0 },
      });
      expect(await salden()).toEqual({ [bankKonto]: -55_70, [eigenes]: 35_70, [kategorieKonto]: 20_00 });

      // EÜR und Voranmeldung lesen die Kategorie, nicht die Kontonummer: eine Zeile für beide Buchungen
      const euer = await reports.euerForYear(2026);
      expect(euer.ausgaben.find((l) => l.key === "ausgabe:telefon")?.amount).toBe(55_70);
      expect(euer.ausgaben.find((l) => l.key === "vorsteuer")?.amount).toBe(0);
      const mai = await figures.computeVatFigures({ year: 2026, month: 5 });
      expect([mai.kz66, mai.kz81]).toEqual([0, 0]);
      await keineAbweichung(2026, 5);
    },
  );

  it("lehnt ein eigenes Konto mit Klartext ab: fremde Kategorie, archiviert, fremder Kontenrahmen, Einnahme, Aufladung", async () => {
    await firma("SKR03", "ist");
    await sql`delete from own_accounts`;
    const konto = async (account: string, category: string) =>
      (
        await sql<{ id: string }[]>`
          insert into own_accounts (kontenrahmen, account, name, parent_category, created_by)
          values ('SKR03', ${account}, ${`Konto ${account}`}, ${category}, 'test-user') returning id`
      )[0]!.id;
    const telefon = await konto("4985", "telefon");
    const software = await konto("4980", "software");
    const archiviert = await konto("4951", "telefon");
    await sql`update own_accounts set archived_at = now() where id = ${archiviert}`;
    const [fremderRahmen] = await sql<{ id: string }[]>`
      insert into own_accounts (kontenrahmen, account, name, parent_category, created_by)
      values ('SKR04', '6950', 'Fremder Rahmen', 'telefon', 'test-user') returning id`;
    const einnahmeKonto = await konto("4990", "erloese");
    await bank.importStatement(
      actor,
      dkbCsv([
        ["05.05.26", "Funknetz Mobil", "Ersatzteil", "-35,70"],
        ["06.05.26", "Erika Beispiel", "Reparatur", "119,00"],
      ]),
      null,
    );
    const ausgabe = await umsatz(-35_70);
    const einnahme = await umsatz(119_00);
    await expect(
      bank.allocate(actor, {
        kind: "kategorie",
        transactionId: ausgabe,
        amount: -35_70,
        kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId: software },
      }),
    ).rejects.toThrow(/Elternkategorie/);
    await expect(
      bank.allocate(actor, {
        kind: "kategorie",
        transactionId: ausgabe,
        amount: -35_70,
        kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId: archiviert },
      }),
    ).rejects.toThrow(/archiviert/);
    await expect(
      bank.allocate(actor, {
        kind: "kategorie",
        transactionId: ausgabe,
        amount: -35_70,
        kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId: fremderRahmen!.id },
      }),
    ).rejects.toThrow(/anderen Kontenrahmen/);
    await expect(
      bank.allocate(actor, {
        kind: "kategorie",
        transactionId: einnahme,
        amount: 119_00,
        kategorie: { kategorie: "erloese", steuersatz: 1900, ownAccountId: einnahmeKonto },
      }),
    ).rejects.toThrow(/nur bei Ausgaben/);
    // Die Aufladung lehnt die ID ab, bevor sie zur Angabe wird — abgelehnt, nicht still ignoriert
    await expect(
      bank.allocate(actor, {
        kind: "aufladung",
        transactionId: ausgabe,
        amount: -35_70,
        kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId: telefon },
      }),
    ).rejects.toThrow(/eigenes Aufwandskonto/);
    expect(await salden()).toEqual({});
  });

  it("eine leere Zeichenkette am eigenen Konto wird an der Grenze zu undefined und ist die gewöhnliche Kategoriebuchung", async () => {
    await firma("SKR03", "ist");
    await bank.importStatement(actor, dkbCsv([["05.05.26", "Funknetz Mobil", "Ersatzteil", "-35,70"]]), null);
    const transactionId = await umsatz(-35_70);
    // So schickt es die Oberfläche, wenn das Feld „Eigenes Konto“ leer bleibt: "" statt undefined. Ohne die
    // Normalisierung im Schema lehnte z.uuid() jede gewöhnliche Kategoriebuchung ab
    const eingabe = bank.allocationSchema.parse({
      kind: "kategorie",
      transactionId,
      amount: -35_70,
      kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId: "" },
    });
    expect(eingabe).toMatchObject({ kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId: undefined } });
    await bank.allocate(actor, eingabe);
    expect(await salden()).toEqual({ "1200": -35_70, "4920": 35_70 });
    expect((await sql`select own_account_id from allocations`)[0]).toMatchObject({ own_account_id: null });
  });

  it("Aufteilung: ein Teil auf ein eigenes Aufwandskonto; die Aufhebung nimmt es in die Gegenzeile", async () => {
    await firma("SKR03", "ist");
    await sql`delete from own_accounts`;
    const [konto] = await sql<{ id: string }[]>`
      insert into own_accounts (kontenrahmen, account, name, parent_category, created_by)
      values ('SKR03', '4985', 'Werkstattbedarf', 'telefon', 'test-user') returning id`;
    await bank.importStatement(actor, dkbCsv([["05.05.26", "Funknetz Mobil", "Sammelrechnung", "-50,00"]]), null);
    await bank.allocateSplit(actor, {
      transactionId: await umsatz(-50_00),
      parts: [
        { kind: "kategorie", amount: -35_70, kategorie: { kategorie: "telefon", steuersatz: 0, ownAccountId: konto!.id } },
        { kind: "kategorie", amount: -14_30, kategorie: { kategorie: "telefon", steuersatz: 0 } },
      ],
    });
    expect(await salden()).toEqual({ "1200": -50_00, "4985": 35_70, "4920": 14_30 });
    const [teil] = await sql<{ id: string }[]>`select id from allocations where own_account_id is not null`;
    await bank.reverseAllocation(actor, teil!.id, "2026-05-31");
    expect(await salden()).toEqual({});
    expect((await sql`select own_account_id from allocations where reverses_id is not null`)[0]).toMatchObject({
      own_account_id: konto!.id,
    });
    await keineAbweichung(2026, 5);
  });

  it("löscht kein Konto, das nur noch an einer Zuordnung ohne Journalzeile steht", async () => {
    await firma("SKR03", "ist");
    await sql`delete from own_accounts`;
    const [konto] = await sql<{ id: string }[]>`
      insert into own_accounts (kontenrahmen, account, name, parent_category, created_by)
      values ('SKR03', '4985', 'Werkstattbedarf', 'telefon', 'test-user') returning id`;
    await bank.importStatement(actor, dkbCsv([["05.05.26", "Funknetz Mobil", "Ersatzteil", "-35,70"]]), null);
    // Eine Zuordnung ohne Journalzeile, wie sie nach einer Aufhebung bleibt: kein Journalkonto, aber die Zuordnung
    await sql`insert into allocations (transaction_id, kind, amount, category, tax_rate, own_account_id)
      values (${await umsatz(-35_70)}, 'kategorie', ${-35_70}, 'telefon', 0, ${konto!.id})`;
    await expect(konten.deleteOwnAccount(actor, konto!.id)).rejects.toThrow(/Bankumsatz zugeordnet/);
    // Archivieren geht, wie bei jedem verwendeten Konto
    await konten.setOwnAccountArchived(actor, konto!.id, true);
  });
});
