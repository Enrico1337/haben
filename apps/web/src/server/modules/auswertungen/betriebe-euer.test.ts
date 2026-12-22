import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { EuerResult } from "@haben/core";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { dkbCsv } from "../bank/test-kontoauszug.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";
import type { LeseAnfrage } from "../../lese-route.ts";

/*
 * Anlage EÜR je Betrieb (#484, Stufe 3, PR 3-4): Ein Einzelunternehmer mit den Betrieben Beratung (Rückfall-Betrieb, selbständig),
 * Photovoltaik (gewerblich) und Lehre (selbständig). Gebucht wird über die Module wie im Betrieb. Die erwarteten Werte sind von Hand
 * aus den Beträgen gerechnet. Die Invariante: Für jede Zeile außer den Zahlungen ans Finanzamt (18 und 59) ist die Summe der Betriebe die
 * gemeinsame EÜR, für 18 und 59 der Saldo, und der Gewinn aller Betriebe ist der gemeinsame Gewinn.
 */

// Die Route für die Steuerberatung, die auch diese CSV abruft: Zugriff „lesen“ (lese-route.ts)
vi.mock("../../rollen.ts", () => ({ pruefeZugriff: async () => ({ id: "stb", name: "Kanzlei", email: "k@example.de", role: "steuerberatung" }) }));

type Kontenrahmen = "SKR03" | "SKR04";
const TODAY = "2026-10-02";
const betrag = (e: EuerResult, key: string) => [...e.einnahmen, ...e.ausgaben].find((l) => l.key === key)?.amount ?? 0;

describe.skipIf(!testDatabaseUrl)("Anlage EÜR je Betrieb (Postgres, #484)", { timeout: 60_000 }, () => {
  let auswertung: typeof import("./betriebe-euer.ts");
  let reports: typeof import("./reports.ts");
  let annual: typeof import("../jahreserklaerung/annual.ts");
  let assets: typeof import("../buchhaltung/assets.ts");
  let iab: typeof import("../buchhaltung/iab.ts");
  let pauschalen: typeof import("../buchhaltung/pauschalen.ts");
  let bank: typeof import("../bank/index.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let documents: typeof import("../belege/documents.ts");
  let sql: postgres.Sql;
  const actor = "betriebe-euer";
  let lauf = 0;
  let betriebe: { BER: string; PV: string; LEHRE: string };
  let kost: { BER: string; PV: string; LEHRE: string; ALT: string };

  beforeAll(async () => {
    sql = await setupTestDb();
    reports = await import("./reports.ts");
    annual = await import("../jahreserklaerung/annual.ts");
    assets = await import("../buchhaltung/assets.ts");
    iab = await import("../buchhaltung/iab.ts");
    pauschalen = await import("../buchhaltung/pauschalen.ts");
    bank = await import("../bank/index.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    documents = await import("../belege/documents.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Erst hier geladen: Das Modul gibt es erst mit der Umsetzung, die Fixtures laufen bis dahin */
  const jeBetrieb = async (year: number) => {
    auswertung ??= await import("./betriebe-euer.ts");
    return (await auswertung.euerJeBetrieb(year))!.je;
  };

  async function reset(kr: Kontenrahmen, versteuerung: "ist" | "soll") {
    await leeren(
      sql,
    )`truncate annual_submissions, year_closings, vat_return_filings, vat_return_submissions, vat_returns, vat_frequencies, vat_extensions, write_offs,
      allocations, bank_transactions, bank_imports, bank_accounts, external_imports, journal_lines, journal_entries, document_amounts, document_splits, documents,
      invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, cost_centers, betriebe, asset_depreciations, assets, iab_zuordnungen, iab_abzuege,
      pauschalen, company cascade`;
    await sql`insert into company (id, name, rechtsform, mehrere_betriebe, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, kontenrahmen, versteuerung,
                                   einkunftsart, taetigkeit, kleinunternehmer, datev_berater_nr, datev_mandant_nr)
      values (1, 'Testfirma', 'einzelunternehmen', true, 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '0941 1', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', ${kr}, ${versteuerung}, 'selbstaendig', 'Beratung', false, '29098', '55003')`;
    const betrieb = async (name: string, einkunftsart: string, isFallback: boolean) =>
      (
        await sql<
          { id: string }[]
        >`insert into betriebe (name, einkunftsart, is_fallback, created_by) values (${name}, ${einkunftsart}, ${isFallback}, 'test') returning id`
      )[0]!.id;
    betriebe = {
      BER: await betrieb("Beratung", "selbstaendig", true),
      PV: await betrieb("Photovoltaik", "gewerbe", false),
      LEHRE: await betrieb("Lehre", "selbstaendig", false),
    };
    const kostenstelle = async (code: string, betriebId: string | null) =>
      (
        await sql<
          { id: string }[]
        >`insert into cost_centers (dimension, code, name, betrieb_id, created_by) values ('kost1', ${code}, ${code}, ${betriebId}, 'test') returning id`
      )[0]!.id;
    kost = {
      BER: await kostenstelle("KBER", betriebe.BER),
      PV: await kostenstelle("KPV", betriebe.PV),
      LEHRE: await kostenstelle("KLEHRE", betriebe.LEHRE),
      ALT: await kostenstelle("KALT", null),
    };
    lauf = 0;
  }

  async function umsatz(datum: string, betragCent: number, partei = "Finanzamt") {
    const [jahr, monat, tag] = datum.split("-");
    const zweck = `Zahlung ${++lauf}`;
    await bank.importStatement(
      actor,
      dkbCsv([
        [`${tag}.${monat}.${jahr!.slice(2)}`, partei, zweck, `${betragCent < 0 ? "-" : ""}${(Math.abs(betragCent) / 100).toFixed(2).replace(".", ",")}`],
      ]),
      null,
    );
    return (await sql`select id from bank_transactions where purpose = ${zweck}`)[0]!.id as string;
  }

  /** Rechnung über `netto` Cent zu 19 % in einem Betrieb; `bezahlt`: Teilzahlungen (Tag, Brutto) */
  async function rechnung(datum: string, netto: number, k: keyof typeof kost, bezahlt: [string, number][] = []) {
    const kontakt = await contacts.createContact(actor, {
      kundennummer: "",
      name: `Nordwerk Software GmbH ${++lauf}`,
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "rechnung@nordwerk.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const draft = await invoices.createDraft(actor, {
      contactId: kontakt.id,
      issueDate: datum,
      serviceFrom: datum,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Leistung", quantity: 1000, unit: "Psch.", unitPrice: netto, taxRate: 1900, kost1Id: kost[k] }],
    } as never);
    const r = await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    for (const [tag, b] of bezahlt) await bank.allocate(actor, { kind: "invoice", transactionId: await umsatz(tag, b, "Kunde"), invoiceId: r.id, amount: b });
    return r;
  }

  /** Beleg mit Positionen (Kostenstelle, Netto zu 19 %), bar oder privat bezahlt bzw. offen für die Bank */
  async function beleg(
    datum: string,
    positionen: [keyof typeof kost | null, number][],
    payment: "bank" | "privat" = "privat",
    category = "software",
    asset: object | null = null,
  ) {
    lauf++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, lauf % 256, Math.floor(lauf / 256), 77]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `b-${lauf}.jpg` });
    const netto = positionen.reduce((s, [, n]) => s + n, 0);
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Stadtwerke Beispiel GmbH",
        supplierUstId: "",
        invoiceNumber: `E-${lauf}`,
        documentDate: datum,
        dueDate: null,
        category,
        payment,
        note: "",
        amounts: [{ taxRate: 1900, net: netto, tax: Math.round(netto * 0.19) }],
        positions: positionen.map(([k, n]) => ({ category, taxRate: 1900, net: n, kost1Id: k ? kost[k] : null })),
        asset,
      } as never),
    );
    await documents.bookDocument(actor, id);
    return id;
  }

  async function vermerkt(year: number, month: number, kz83: number, kz39 = 0) {
    return sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'test', true)`;
      const [r] = await tx<{ id: string }[]>`insert into vat_returns (year, month, status, source, kz83, kz39, sent_at, berichtigt)
        values (${year}, ${month}, 'sent', 'berechnet', ${kz83}, ${kz39}, now() + make_interval(secs => ${++lauf}), false) returning id`;
      return r!.id;
    });
  }

  async function ustZahlung(vatReturnId: string, datum: string, b: number) {
    await bank.allocate(actor, { kind: "ustva", transactionId: await umsatz(datum, b), vatReturnId, amount: b });
  }

  const kfz = {
    name: "Tesla Model Y",
    kind: "kfz",
    method: "linear",
    acquisitionDate: "2024-01-10",
    cost: 3_600_000,
    usefulLifeMonths: 72,
    openingDate: "2025-01-01",
    openingBookValue: 3_000_000,
    disposalDate: null,
    note: "",
    privateUse: { listPrice: 5_890_000, drive: "elektro", rate: 25, vat: true },
  } as const;
  const sonstige = { kind: "sonstiges", openingDate: null, openingBookValue: null, disposalDate: null, note: "" } as const;

  /** Die Invariante: Summe der Betriebe = gemeinsame EÜR; für 18 und 59 der Saldo */
  async function pruefeInvariante(year: number) {
    const gemeinsam = await reports.euerForYear(year);
    const je = [...(await jeBetrieb(year)).values()].map((b) => b.euer);
    const schluessel = new Set([...gemeinsam.einnahmen, ...gemeinsam.ausgaben, ...je.flatMap((e) => [...e.einnahmen, ...e.ausgaben])].map((l) => l.key));
    for (const key of schluessel) {
      if (key === "gezahlteUst" || key === "erstatteteUst") continue;
      expect(
        je.reduce((s, e) => s + betrag(e, key), 0),
        key,
      ).toBe(betrag(gemeinsam, key));
    }
    const saldo = (e: EuerResult) => betrag(e, "gezahlteUst") - betrag(e, "erstatteteUst");
    expect(je.reduce((s, e) => s + saldo(e), 0)).toBe(saldo(gemeinsam));
    expect(je.reduce((s, e) => s + e.gewinn, 0)).toBe(gemeinsam.gewinn);
    for (const key of ["bewirtungNichtAbziehbar", "geschenkeNichtAbziehbar", "gewerbesteuerNichtAbziehbar"] as const) {
      expect(
        je.reduce((s, e) => s + e[key], 0),
        key,
      ).toBe(gemeinsam[key]);
    }
    return { gemeinsam, je: await jeBetrieb(year) };
  }

  describe.each([
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)("%s, %s: ein Jahr mit allem", (kr, versteuerung) => {
    it("die Summe der Betriebe ist die gemeinsame EÜR (Invariante)", async () => {
      await reset(kr, versteuerung);
      await rechnung("2025-09-05", 300_000, "BER", [["2025-10-01", 357_000]]);
      await rechnung("2025-09-06", 100_000, "PV", [["2025-10-02", 119_000]]);
      await rechnung("2025-09-07", 50_000, "LEHRE", [["2025-10-03", 59_500]]);
      await beleg("2025-09-27", [["PV", 3_857]], "bank", "telefon");
      await beleg("2025-08-15", [
        ["LEHRE", 1_000],
        [null, 2_000],
      ]);
      await beleg("2025-08-16", [["ALT", 500]]);
      await bank.allocate(actor, { kind: "gebuehren", transactionId: await umsatz("2025-09-30", -990, "DKB"), amount: -990 });
      await bank.allocate(actor, { kind: "privat", transactionId: await umsatz("2025-09-24", -300_000, "Eigene Überweisung"), amount: -300_000 });
      const dezember = await vermerkt(2025, 12, 23_000);
      await ustZahlung(dezember, "2025-12-20", -23_000);
      await bank.allocate(actor, {
        kind: "steuer",
        transactionId: await umsatz("2025-11-10", -35_000),
        amount: -35_000,
        steuer: { art: "ust", jahr: 2024, posten: "steuer" },
      } as never);
      // Anlagen: Kfz (Photovoltaik), linear (Lehre), GWG, Sammelposten, Maschine mit IAB (Photovoltaik)
      await assets.createAsset(actor, { ...kfz, kost1Id: kost.PV } as never);
      await assets.createAsset(actor, {
        ...sonstige,
        name: "Kamera",
        method: "linear",
        acquisitionDate: "2025-03-10",
        cost: 240_000,
        usefulLifeMonths: 48,
        kost1Id: kost.LEHRE,
      } as never);
      await assets.createAsset(actor, {
        ...sonstige,
        kind: "edv",
        name: "Monitor",
        method: "gwg",
        acquisitionDate: "2025-04-02",
        cost: 50_000,
        usefulLifeMonths: null,
        kost1Id: kost.LEHRE,
      } as never);
      await assets.createAsset(actor, {
        ...sonstige,
        name: "Regal",
        method: "sammelposten",
        acquisitionDate: "2025-05-02",
        cost: 60_000,
        usefulLifeMonths: null,
        kost1Id: kost.PV,
      } as never);
      const abzug = await iab.iabErfassen(actor, { jahr: 2024, betrag: 100_000, art: "altbestand", betriebId: betriebe.PV });
      const maschine = await assets.createAsset(actor, {
        ...sonstige,
        name: "Maschine",
        method: "linear",
        acquisitionDate: "2025-02-01",
        cost: 1_200_000,
        usefulLifeMonths: 120,
        kost1Id: kost.PV,
      } as never);
      await iab.iabZuordnen(actor, maschine.id, { iabId: abzug.id, hinzurechnung: 100_000, herabsetzung: 100_000, nutzungBestaetigt: true });
      await assets.bookDepreciation(actor, 2025, TODAY);
      await pauschalen.createPauschale(actor, { art: "homeoffice", month: "2025-05", tage: 10, kost1Id: kost.PV }, TODAY);
      await pauschalen.createPauschale(actor, { art: "homeoffice", month: "2025-05", tage: 8, kost1Id: kost.LEHRE }, TODAY);
      await pauschalen.createPauschale(
        actor,
        { art: "fahrt", date: "2025-06-12", description: "Kunde", km: 123, fahrzeug: "pkw", hinUndZurueck: true, kost1Id: kost.LEHRE },
        TODAY,
      );

      const { je } = await pruefeInvariante(2025);
      expect(je.size).toBe(3);
      // Ohne diese Zahlen wäre die Gleichheit leer
      expect(betrag(je.get(betriebe.PV)!.euer, "afa")).toBeGreaterThan(0);
      expect(betrag(je.get(betriebe.LEHRE)!.euer, "gwg")).toBeGreaterThan(0);
      expect(betrag(je.get(betriebe.PV)!.euer, "sammelposten")).toBeGreaterThan(0);
      expect(betrag(je.get(betriebe.BER)!.euer, "einnahmenSteuerpflichtig")).toBe(300_000);
      expect(betrag(je.get(betriebe.PV)!.euer, "einnahmenSteuerpflichtig")).toBe(100_000);
      expect(
        betrag(je.get(betriebe.PV)!.euer, "gezahlteUst") +
          betrag(je.get(betriebe.BER)!.euer, "gezahlteUst") +
          betrag(je.get(betriebe.LEHRE)!.euer, "gezahlteUst"),
      ).toBeGreaterThan(0);
      // Beleg ohne KOST1 und mit KOST1 ohne Betrieb stehen beim Rückfall-Betrieb, als „ohne Zuordnung“ ausgewiesen
      expect(je.get(betriebe.BER)!.ohneZuordnung).toBeLessThan(0);
      expect(je.get(betriebe.PV)!.ohneZuordnung).toBe(0);
    });
  });

  it("Rechnung Beratung, in zwei Teilen über den Jahreswechsel bezahlt: der Anteil zählt im Jahr der Zahlung", async () => {
    await reset("SKR04", "ist");
    await rechnung("2025-12-05", 100_000, "BER", [
      ["2025-12-20", 59_500],
      ["2026-01-05", 59_500],
    ]);
    for (const jahr of [2025, 2026]) {
      const { je } = await pruefeInvariante(jahr);
      expect(betrag(je.get(betriebe.BER)!.euer, "einnahmenSteuerpflichtig")).toBe(50_000);
      expect(betrag(je.get(betriebe.BER)!.euer, "vereinnahmteUst")).toBe(9_500);
      expect(je.get(betriebe.PV)!.euer.gewinn).toBe(0);
    }
  });

  it("Beleg 50/50 Photovoltaik und Lehre, privat bezahlt: Aufwand je Hälfte; die Einlage bleibt wegen zweier Betriebe beim Rückfall-Betrieb", async () => {
    await reset("SKR03", "ist");
    await beleg("2025-05-10", [
      ["PV", 10_000],
      ["LEHRE", 10_000],
    ]);
    const { je } = await pruefeInvariante(2025);
    expect(betrag(je.get(betriebe.PV)!.euer, "ausgabe:software")).toBe(10_000);
    expect(betrag(je.get(betriebe.LEHRE)!.euer, "ausgabe:software")).toBe(10_000);
    const figures = async (b: string) => (await annual.euerYear(2025, b)).figures;
    expect((await figures(betriebe.BER)).einlagen).toBe(23_800);
    expect((await figures(betriebe.PV)).einlagen ?? 0).toBe(0);
    expect((await figures(betriebe.LEHRE)).einlagen ?? 0).toBe(0);
  });

  it("Beleg nur Photovoltaik, privat bezahlt: die Einlage zählt bei Photovoltaik (übrige Zeilen der Buchung)", async () => {
    await reset("SKR03", "ist");
    await beleg("2025-05-10", [["PV", 10_000]]);
    expect((await annual.euerYear(2025, betriebe.PV)).figures.einlagen).toBe(11_900);
    expect((await annual.euerYear(2025, betriebe.BER)).figures.einlagen ?? 0).toBe(0);
  });

  it.each(["SKR03", "SKR04"] as const)(
    "Tagespauschale Lehre (%s): die Einlage der Pauschale zählt bei Lehre wie ihr Aufwand (Plan 3.5, übrige Zeilen der Buchung)",
    async (kr) => {
      await reset(kr, "ist");
      // 8 Tage × 6 € = 48 €, gebucht Aufwand (SKR03 4287, SKR04 6347; KOST1 Lehre) an Privateinlage (ohne KOST1)
      await pauschalen.createPauschale(actor, { art: "homeoffice", month: "2025-05", tage: 8, kost1Id: kost.LEHRE }, TODAY);
      const lehre = await annual.euerYear(2025, betriebe.LEHRE);
      expect(betrag((await jeBetrieb(2025)).get(betriebe.LEHRE)!.euer, "pauschale:homeoffice")).toBe(4_800);
      expect(lehre.figures.einlagen).toBe(4_800);
      expect((await annual.euerYear(2025, betriebe.BER)).figures.einlagen ?? 0).toBe(0);
    },
  );

  it("Beleg Photovoltaik und ohne KOST1, privat bezahlt: zwei Betriebe (ohne KOST1 ist der Rückfall-Betrieb), die Einlage bleibt dort", async () => {
    await reset("SKR03", "ist");
    await beleg("2025-05-10", [
      ["PV", 10_000],
      [null, 10_000],
    ]);
    const { je } = await pruefeInvariante(2025);
    expect(betrag(je.get(betriebe.PV)!.euer, "ausgabe:software")).toBe(10_000);
    expect(betrag(je.get(betriebe.BER)!.euer, "ausgabe:software")).toBe(10_000);
    // Plan 3.5: „Ohne KOST1 … Rückfall-Betrieb“; die übrigen Zeilen gehören also zu zwei Betrieben
    expect((await annual.euerYear(2025, betriebe.PV)).figures.einlagen ?? 0).toBe(0);
    expect((await annual.euerYear(2025, betriebe.BER)).figures.einlagen).toBe(23_800);
  });

  it("Altbeleg Photovoltaik, privat bezahlt, Vorsteuerzeile ohne KOST1: die Steuerzeile zählt nicht als Zeile des Rückfall-Betriebs, die Einlage bleibt bei Photovoltaik", async () => {
    await reset("SKR03", "ist");
    await beleg("2025-05-10", [["PV", 10_000]]);
    // Ältere Buchungen tragen die KOST1 nur an der Nettozeile
    const geaendert = await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      return tx`update journal_lines set kost1 = null where account = '1576' returning id`;
    });
    expect(geaendert.length).toBeGreaterThan(0);
    await pruefeInvariante(2025);
    expect((await annual.euerYear(2025, betriebe.PV)).figures.einlagen).toBe(11_900);
    expect((await annual.euerYear(2025, betriebe.BER)).figures.einlagen ?? 0).toBe(0);
  });

  it.each(["SKR03", "SKR04"] as const)(
    "Anlage Photovoltaik als Beleg (%s), privat bezahlt: die Einlage zählt bei Photovoltaik (Anlagekonto als übrige Zeile der Buchung)",
    async (kr) => {
      await reset(kr, "ist");
      // Anlagenkonto (SKR03 0490, SKR04 0690) und Vorsteuer mit KOST1 Photovoltaik an Privateinlage ohne KOST1
      await beleg("2025-05-10", [["PV", 300_000]], "privat", "anlage", { name: "Wechselrichter", kind: "sonstiges", method: "linear", usefulLifeMonths: 120 });
      expect((await annual.euerYear(2025, betriebe.PV)).figures.einlagen).toBe(357_000);
      expect((await annual.euerYear(2025, betriebe.BER)).figures.einlagen ?? 0).toBe(0);
    },
  );

  it("Kfz mit KOST1 Photovoltaik: AfA und Privatnutzung stehen bei Photovoltaik, nicht beim Rückfall-Betrieb", async () => {
    await reset("SKR03", "ist");
    await assets.createAsset(actor, { ...kfz, kost1Id: kost.PV } as never);
    await assets.bookDepreciation(actor, 2025, TODAY);
    const { je } = await pruefeInvariante(2025);
    const pv = je.get(betriebe.PV)!.euer;
    expect(betrag(pv, "afa")).toBeGreaterThan(0);
    expect(betrag(pv, "privateKfz")).toBeGreaterThan(0);
    expect(betrag(je.get(betriebe.BER)!.euer, "privateKfz")).toBe(0);
    expect(je.get(betriebe.BER)!.euer.gewinn).toBe(0);
    expect(je.get(betriebe.BER)!.ohneZuordnung).toBe(0);
  });

  it("AfA nach Plan, noch nicht gebucht: je Betrieb aus dem Plan, die Invariante hält", async () => {
    await reset("SKR04", "ist");
    await assets.createAsset(actor, { ...kfz, kost1Id: kost.PV } as never);
    await assets.createAsset(actor, {
      ...sonstige,
      name: "Kamera",
      method: "linear",
      acquisitionDate: "2025-03-10",
      cost: 240_000,
      usefulLifeMonths: 48,
      kost1Id: kost.LEHRE,
    } as never);
    await assets.createAsset(actor, {
      ...sonstige,
      name: "Regal",
      method: "sammelposten",
      acquisitionDate: "2025-05-02",
      cost: 60_000,
      usefulLifeMonths: null,
    } as never);
    const { je, gemeinsam } = await pruefeInvariante(2025);
    expect(betrag(gemeinsam, "afa")).toBeGreaterThan(0);
    expect(betrag(je.get(betriebe.PV)!.euer, "afa")).toBeGreaterThan(0);
    expect(betrag(je.get(betriebe.LEHRE)!.euer, "afa")).toBeGreaterThan(0);
    // Ohne KOST1 an der Anlage: Rückfall-Betrieb
    expect(betrag(je.get(betriebe.BER)!.euer, "sammelposten")).toBe(betrag(gemeinsam, "sammelposten"));
  });

  it("Leasingwagen (ohne Anlage): die Privatnutzung steht vor und nach dem Buchen nur beim Rückfall-Betrieb, als „ohne Zuordnung“", async () => {
    await reset("SKR04", "ist");
    await leeren(sql)`truncate leased_vehicle_years, leased_vehicles cascade`;
    const vehicles = await import("../buchhaltung/leased-vehicles.ts");
    // Elektro ab 15.07.2025, Listenpreis 80.000 €: 0,25 % = 200 € Entnahme je Monat, 6 Monate = 1.200 €;
    // Umsatzsteuer auf 1 % − 20 % = 640 € je Monat: 121,60 € × 6 = 729,60 € (wie leased-vehicles.test.ts)
    await vehicles.createLeasedVehicle(actor, {
      name: "Leasingwagen",
      listPrice: 8_000_000,
      drive: "elektro",
      rate: 25,
      vat: true,
      leaseStart: "2025-07-15",
      openingDate: null,
      leaseEnd: null,
      note: "",
    });
    const pruefe = async () => {
      const { je } = await pruefeInvariante(2025);
      expect(betrag(je.get(betriebe.BER)!.euer, "privateKfz")).toBe(120_000);
      expect(betrag(je.get(betriebe.BER)!.euer, "ustEntnahmen")).toBe(72_960);
      expect(je.get(betriebe.BER)!.ohneZuordnung).toBe(192_960);
      for (const b of [betriebe.PV, betriebe.LEHRE]) {
        expect(betrag(je.get(b)!.euer, "privateKfz")).toBe(0);
        expect(je.get(b)!.euer.gewinn).toBe(0);
      }
    };
    try {
      await pruefe();
      await assets.bookDepreciation(actor, 2025, TODAY);
      await pruefe();
    } finally {
      // reset() leert die Fahrzeuge nicht
      await leeren(sql)`truncate leased_vehicle_years, leased_vehicles cascade`;
    }
  });

  it("Anlage ohne KOST1: die AfA nach Plan zählt wie gebucht als „ohne Zuordnung“ des Rückfall-Betriebs", async () => {
    await reset("SKR03", "ist");
    await assets.createAsset(actor, {
      ...sonstige,
      name: "Kamera",
      method: "linear",
      acquisitionDate: "2025-03-10",
      cost: 240_000,
      usefulLifeMonths: 48,
    } as never);
    const vorher = (await jeBetrieb(2025)).get(betriebe.BER)!;
    expect(betrag(vorher.euer, "afa")).toBe(50_000);
    await assets.bookDepreciation(actor, 2025, TODAY);
    const nachher = (await jeBetrieb(2025)).get(betriebe.BER)!;
    expect(nachher.euer.gewinn).toBe(vorher.euer.gewinn);
    // Gebucht weist Haben die AfA der Anlage ohne Betrieb als „ohne Zuordnung“ aus; vorher aus dem Plan muss es dasselbe sein
    expect(nachher.ohneZuordnung).toBe(-50_000);
    expect(vorher.ohneZuordnung).toBe(nachher.ohneZuordnung);
  });

  it("Gewerbesteuer: bei genau einem Gewerbebetrieb dort, bei zweien beim Rückfall-Betrieb mit Hinweis", async () => {
    await reset("SKR03", "ist");
    await bank.allocate(actor, {
      kind: "steuer",
      transactionId: await umsatz("2025-11-10", -30_000),
      amount: -30_000,
      steuer: { art: "gewst", jahr: 2025, posten: "steuer" },
    } as never);
    let { je } = await pruefeInvariante(2025);
    expect(je.get(betriebe.PV)!.euer.gewerbesteuerNichtAbziehbar).toBe(30_000);
    expect(je.get(betriebe.BER)!.euer.gewerbesteuerNichtAbziehbar).toBe(0);
    await sql`update betriebe set einkunftsart = 'gewerbe' where id = ${betriebe.LEHRE}`;
    ({ je } = await pruefeInvariante(2025));
    expect(je.get(betriebe.PV)!.euer.gewerbesteuerNichtAbziehbar).toBe(0);
    expect(je.get(betriebe.BER)!.euer.gewerbesteuerNichtAbziehbar).toBe(30_000);
    expect(je.get(betriebe.BER)!.hinweise.join(" ")).toMatch(/Gewerbesteuer/);
  });

  it("Säumniszuschlag zur Umsatzsteuer: nach den Anteilen der Betriebe an der gezahlten Umsatzsteuer (Zeile 59)", async () => {
    await reset("SKR03", "soll");
    await rechnung("2025-12-10", 100_000, "BER");
    await rechnung("2025-12-11", 300_000, "PV");
    await ustZahlung(await vermerkt(2025, 12, 76_000), "2025-12-20", -76_000);
    await bank.allocate(actor, {
      kind: "steuer",
      transactionId: await umsatz("2025-12-21", -1_000),
      amount: -1_000,
      steuer: { art: "ust", jahr: 2025, posten: "saeumnis" },
    } as never);
    const { je } = await pruefeInvariante(2025);
    expect(betrag(je.get(betriebe.BER)!.euer, "gezahlteUst")).toBe(19_000);
    expect(betrag(je.get(betriebe.PV)!.euer, "gezahlteUst")).toBe(57_000);
    expect(betrag(je.get(betriebe.PV)!.euer, "steuerNebenleistungen")).toBe(750);
    expect(betrag(je.get(betriebe.BER)!.euer, "steuerNebenleistungen")).toBe(250);
  });

  it("Tagespauschale: 10 Tage Photovoltaik und 8 Tage Lehre im Mai ergeben je Betrieb die Zeile", async () => {
    await reset("SKR03", "ist");
    await pauschalen.createPauschale(actor, { art: "homeoffice", month: "2025-05", tage: 10, kost1Id: kost.PV }, TODAY);
    await pauschalen.createPauschale(actor, { art: "homeoffice", month: "2025-05", tage: 8, kost1Id: kost.LEHRE }, TODAY);
    const { je } = await pruefeInvariante(2025);
    expect(betrag(je.get(betriebe.PV)!.euer, "pauschale:homeoffice")).toBe(6_000);
    expect(betrag(je.get(betriebe.LEHRE)!.euer, "pauschale:homeoffice")).toBe(4_800);
    expect(betrag(je.get(betriebe.BER)!.euer, "pauschale:homeoffice")).toBe(0);
  });

  it("Jahrespauschale (Lehre) Januar bis Juni kürzt die Tagespauschale von Photovoltaik im März; Lehre verliert nichts", async () => {
    await reset("SKR03", "ist");
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2025, monate: [1, 2, 3, 4, 5, 6], kost1Id: kost.LEHRE }, TODAY);
    await pauschalen.createPauschale(actor, { art: "homeoffice", month: "2025-03", tage: 10, kost1Id: kost.PV }, TODAY);
    await pauschalen.createPauschale(actor, { art: "homeoffice", month: "2025-09", tage: 5, kost1Id: kost.LEHRE }, TODAY);
    const pv = await annual.euerYear(2025, betriebe.PV);
    const lehre = await annual.euerYear(2025, betriebe.LEHRE);
    expect(pv.tagespauschaleAusschluss).toEqual({ betrag: 6_000, monate: [3] });
    expect(pv.jahrespauschale).toBe(0);
    expect(lehre.tagespauschaleAusschluss).toEqual({ betrag: 0, monate: [] });
    expect(lehre.jahrespauschale).toBeGreaterThan(0);
    const gemeinsam = await annual.euerYear(2025);
    expect(gemeinsam.tagespauschaleAusschluss.betrag).toBe(pv.tagespauschaleAusschluss.betrag + lehre.tagespauschaleAusschluss.betrag);
    expect(pv.gewinn + lehre.gewinn + (await annual.euerYear(2025, betriebe.BER)).gewinn).toBe(gemeinsam.gewinn);
  });

  it("IAB: Abzug und Hinzurechnung je Betrieb, die Summe ist der gemeinsame Wert", async () => {
    await reset("SKR03", "ist");
    await iab.iabErfassen(actor, {
      jahr: 2025,
      art: "neu",
      betrag: 1_000_000,
      kosten: 2_000_000,
      gewinn: 5_000_000,
      bestandVollstaendig: true,
      betriebId: betriebe.LEHRE,
    });
    const alt = await iab.iabErfassen(actor, { jahr: 2024, betrag: 100_000, art: "altbestand", betriebId: betriebe.PV });
    const maschine = await assets.createAsset(actor, {
      ...sonstige,
      name: "Maschine",
      method: "linear",
      acquisitionDate: "2025-02-01",
      cost: 1_200_000,
      usefulLifeMonths: 120,
      kost1Id: kost.PV,
    } as never);
    await iab.iabZuordnen(actor, maschine.id, { iabId: alt.id, hinzurechnung: 100_000, herabsetzung: 100_000, nutzungBestaetigt: true });
    const [pv, lehre, ber, gemeinsam] = await Promise.all([
      annual.euerYear(2025, betriebe.PV),
      annual.euerYear(2025, betriebe.LEHRE),
      annual.euerYear(2025, betriebe.BER),
      annual.euerYear(2025),
    ]);
    expect(pv.figures.iabHinzurechnungVorjahr).toBe(100_000);
    expect(pv.figures.iabAbzug).toBeUndefined();
    expect(lehre.figures.iabAbzug).toBe(1_000_000);
    expect(lehre.figures.iabHinzurechnungVorjahr).toBeUndefined();
    expect(ber.figures.iabAbzug).toBeUndefined();
    expect((pv.figures.iabAbzug ?? 0) + (lehre.figures.iabAbzug ?? 0)).toBe(gemeinsam.figures.iabAbzug);
    expect(pv.figures.iabHerabsetzung).toBe(gemeinsam.figures.iabHerabsetzung);
  });

  it("AVEÜR: Sammelposten 2025 in Photovoltaik, GWG 2025 in Lehre; die Anlagen stehen beim Betrieb ihrer KOST1", async () => {
    await reset("SKR04", "ist");
    await assets.createAsset(actor, {
      ...sonstige,
      name: "Regal",
      method: "sammelposten",
      acquisitionDate: "2025-05-02",
      cost: 60_000,
      usefulLifeMonths: null,
      kost1Id: kost.PV,
    } as never);
    await assets.createAsset(actor, {
      ...sonstige,
      kind: "edv",
      name: "Monitor",
      method: "gwg",
      acquisitionDate: "2025-04-02",
      cost: 50_000,
      usefulLifeMonths: null,
      kost1Id: kost.LEHRE,
    } as never);
    await assets.createAsset(actor, {
      ...sonstige,
      name: "Kamera",
      method: "linear",
      acquisitionDate: "2025-03-10",
      cost: 240_000,
      usefulLifeMonths: 48,
    } as never);
    await assets.bookDepreciation(actor, 2025, TODAY);
    const [pv, lehre, ber] = await Promise.all([
      annual.euerYear(2025, betriebe.PV),
      annual.euerYear(2025, betriebe.LEHRE),
      annual.euerYear(2025, betriebe.BER),
    ]);
    expect(pv.anlagen.map((a) => [a.gruppe, a.bezeichnung])).toEqual([["sammelposten", "Regal"]]);
    expect(pv.figures.sammelposten).toBeGreaterThan(0);
    // Ein GWG steht nicht im Verzeichnis, nur in Zeile 31 der Anlage
    expect(lehre.anlagen).toEqual([]);
    expect(lehre.figures.gwg).toBe(50_000);
    expect(ber.anlagen.map((a) => a.bezeichnung)).toEqual(["Kamera"]);
  });

  it("Betrieb mit nur Erstattung: Zeile 18 > 0 und Zeile 59 leer, beim Rückfall-Betrieb umgekehrt (Umgliederung je Betrieb)", async () => {
    await reset("SKR03", "soll");
    await rechnung("2026-01-10", 100_000, "BER");
    await beleg("2026-01-12", [["PV", 150_000]], "bank");
    await ustZahlung(await vermerkt(2026, 1, -9_500), "2026-02-20", 9_500);
    const pv = await annual.euerYear(2026, betriebe.PV);
    const ber = await annual.euerYear(2026, betriebe.BER);
    expect(pv.figures.erstatteteUst).toBe(28_500);
    expect(pv.figures.gezahlteUst).toBeUndefined();
    expect(ber.figures.gezahlteUst).toBe(19_000);
    expect(ber.figures.erstatteteUst).toBeUndefined();
    await pruefeInvariante(2026);
  });

  describe("Größerer Bestand (Zufall mit festem Seed 484)", () => {
    /** mulberry32: derselbe Seed erzeugt überall dieselbe Folge */
    const zufall = (seed: number) => {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };

    it("90 Belege, 40 Rechnungen mit Teilzahlungen und 6 Anlagen: die Invariante hält; Laufzeit je Betrieb gegen die gemeinsame EÜR", async () => {
      await reset("SKR04", "ist");
      const r = zufall(484);
      const ziehe = <T>(liste: readonly T[]) => liste[Math.floor(r() * liste.length)]!;
      const tag = (jahr: number) => `${jahr}-${String(1 + Math.floor(r() * 12)).padStart(2, "0")}-${String(1 + Math.floor(r() * 28)).padStart(2, "0")}`;
      const stellen = ["BER", "PV", "LEHRE", "ALT", null] as const;
      for (let i = 0; i < 90; i++) {
        const positionen = Array.from(
          { length: 1 + Math.floor(r() * 3) },
          () => [ziehe(stellen), 1_000 + Math.floor(r() * 90_000)] as [keyof typeof kost | null, number],
        );
        const zahlung = ziehe(["privat", "bank"] as const);
        const id = await beleg(tag(2025), positionen, zahlung, ziehe(["software", "telefon", "buero"]));
        if (zahlung === "bank" && r() < 0.7) {
          const netto = positionen.reduce((s, [, n]) => s + n, 0);
          const brutto = netto + Math.round(netto * 0.19);
          await bank.allocate(actor, { kind: "document", transactionId: await umsatz(tag(2025), -brutto, "Lieferant"), documentId: id, amount: -brutto });
        }
      }
      for (let i = 0; i < 40; i++) {
        const netto = 10_000 + Math.floor(r() * 400_000);
        const brutto = netto + Math.round(netto * 0.19);
        const erste = Math.floor(brutto * (0.3 + r() * 0.4));
        const zahlungen: [string, number][] = [];
        if (r() < 0.8) zahlungen.push([tag(2025), erste]);
        if (zahlungen.length && r() < 0.7)
          zahlungen.push([r() < 0.5 ? tag(2025) : `2026-01-${String(2 + Math.floor(r() * 20)).padStart(2, "0")}`, brutto - erste]);
        await rechnung(`2025-${String(1 + Math.floor(r() * 12)).padStart(2, "0")}-05`, netto, ziehe(["BER", "PV", "LEHRE", "ALT"] as const), zahlungen);
      }
      for (let i = 0; i < 6; i++) {
        await assets.createAsset(actor, {
          ...sonstige,
          name: `Anlage ${i}`,
          method: ziehe(["linear", "gwg", "sammelposten"] as const),
          acquisitionDate: tag(2025),
          cost: 26_000 + Math.floor(r() * 53_000),
          usefulLifeMonths: 48,
          kost1Id: ziehe([kost.BER, kost.PV, kost.LEHRE, undefined]),
        } as never);
      }
      const messen = async <T>(f: () => Promise<T>) => {
        const von = performance.now();
        const wert = await f();
        return { wert, ms: Math.round(performance.now() - von) };
      };
      const gemeinsam = await messen(() => annual.euerYear(2025));
      const proBetrieb = await messen(() => annual.euerYear(2025, betriebe.PV));
      const zahlungen = await messen(async () => (await import("./betriebe-ust-zahlungen.ts")).betriebeUstZahlungen(2025));
      const ganz = await messen(() => pruefeInvariante(2025));
      console.log(
        `Laufzeit EÜR 2025 (90 Belege, 40 Rechnungen, 6 Anlagen): gemeinsam ${gemeinsam.ms} ms, ein Betrieb (Durchlauf aller Betriebe) ${proBetrieb.ms} ms, davon Zahlungen ans Finanzamt (Stufe 2b) ${zahlungen.ms} ms, Invariante samt gemeinsamer EÜR ${ganz.ms} ms`,
      );
      expect(gemeinsam.wert.gewinn).not.toBe(0);
      // Die Zahlungen ans Finanzamt (höchstens 24 Voranmeldungszeiträume) kosten schon seit 2b; der Durchlauf je Betrieb selbst bleibt unter dem Dreifachen
      expect(proBetrieb.ms - zahlungen.ms).toBeLessThan(gemeinsam.ms * 3 + 300);
    }, 300_000);
  });

  describe("Ausgabe", () => {
    it("euerYear ohne Betrieb ist die gemeinsame Anlage; ein unbekannter Betrieb wird abgelehnt", async () => {
      await reset("SKR03", "ist");
      await rechnung("2025-09-05", 100_000, "PV", [["2025-10-01", 119_000]]);
      const gemeinsam = await annual.euerYear(2025);
      expect(gemeinsam.gewinn).toBe(119_000);
      expect((await annual.euerYear(2025, betriebe.PV)).gewinn).toBe(119_000);
      expect((await annual.euerYear(2025, betriebe.LEHRE)).gewinn).toBe(0);
      await expect(annual.euerYear(2025, "00000000-0000-4000-8000-000000000000")).rejects.toThrow(/Betrieb/);
    });

    it("REST: ohne Parameter bytegleich zur bisherigen CSV, mit ?betrieb= die Zeilen des Betriebs, unbekannter Betrieb 404", async () => {
      await reset("SKR03", "ist");
      await rechnung("2025-09-05", 100_000, "PV", [["2025-10-01", 119_000]]);
      const { Route } = await import("../../../routes/api/auswertungen/$jahr.ts");
      const { euerToCsv } = await import("@haben/core");
      const { handlers } = Route.options.server as { handlers: { GET: (args: LeseAnfrage<"jahr">) => Promise<Response> } };
      const abruf = (abfrage = "") => handlers.GET({ request: new Request(`http://localhost/api/auswertungen/2025${abfrage}`), params: { jahr: "2025" } });
      const ohne = await abruf();
      expect(Buffer.from(await ohne.arrayBuffer()).equals(Buffer.from(euerToCsv(await reports.euerForYear(2025))))).toBe(true);
      const pv = await (await abruf(`?betrieb=${betriebe.PV}`)).text();
      expect(pv).toContain("Gewinn;1190,00");
      const lehre = await (await abruf(`?betrieb=${betriebe.LEHRE}`)).text();
      expect(lehre).toContain("Gewinn;0,00");
      expect((await abruf("?betrieb=gibtsnicht")).status).toBe(404);
    });
  });
});
