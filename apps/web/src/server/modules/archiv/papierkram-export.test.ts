import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "../../../../../../packages/import/test-fixtures/papierkram-export");
const fixture = (name: string) => readFileSync(join(fixtureDir, name));

function sampleZip(): Uint8Array {
  return zipSync({
    "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
    "CSVs/Rechnungen.csv": fixture("Rechnungen.csv"),
    "CSVs/Belege.csv": fixture("Belege.csv"),
    "CSVs/Zahlungseingaenge.csv": fixture("Zahlungseingaenge.csv"),
    "CSVs/Bankverbindungen.csv": fixture("Bankverbindungen.csv"),
    "CSVs/Kontoumsaetze.csv": fixture("Kontoumsaetze.csv"),
    "CSVs/Angebote.csv": fixture("Angebote.csv"),
    "CSVs/Lieferscheine.csv": fixture("Lieferscheine.csv"),
    "CSVs/Mahnungen.csv": fixture("Mahnungen.csv"),
    "Rechnungen/Rechnung_1001_Muster_Consulting_2026_01_05.pdf": strToU8("%PDF-1.4 invoice"),
    "Belege/301_1.pdf": strToU8("%PDF-1.4 expense-1"),
    "Belege/302_1.pdf": strToU8("%PDF-1.4 expense-2"),
    "Angebote/Angebot_A-1001_Muster_Consulting_2026-03-06.pdf": strToU8("%PDF-1.4 offer"),
    "Angebote/Angebot_A-1002_Beispiel_Bau_2026_03_10.pdf": strToU8("%PDF-1.4 offer-2"),
    "Lieferscheine/Lieferschein_LS-1001_Muster_Consulting_2026-03-10.pdf": strToU8("%PDF-1.4 delivery"),
    "Mahnungen/Mahnung_R-1002-M1_Beispiel_Bau_2026-07-17.pdf": strToU8("%PDF-1.4 dunning"),
  });
}

describe.skipIf(!testDatabaseUrl)("Papierkram-Export-Import (Postgres)", () => {
  let pk: typeof import("./papierkram-export.ts");
  let legacy: typeof import("./legacy-open.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    pk = await import("./papierkram-export.ts");
    legacy = await import("./legacy-open.ts");
  }, 90_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from archive_files`;
    });
    await leeren(
      sql,
    )`truncate legacy_dunning_files, legacy_dunnings, legacy_order_files, legacy_order_documents, legacy_bank_transactions, legacy_voucher_payments, lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'ist', 'einzelunternehmen')`;
  });

  it("legt Kontakte, Belege, Aufträge, Mahnungen, PDFs und Zahlungen an und zieht PDFs beim zweiten Lauf nach", async () => {
    const withoutPdf = zipSync({
      "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
      "CSVs/Rechnungen.csv": fixture("Rechnungen.csv"),
      "CSVs/Belege.csv": fixture("Belege.csv"),
      "CSVs/Zahlungseingaenge.csv": fixture("Zahlungseingaenge.csv"),
      "CSVs/Angebote.csv": fixture("Angebote.csv"),
      "CSVs/Lieferscheine.csv": fixture("Lieferscheine.csv"),
      "CSVs/Mahnungen.csv": fixture("Mahnungen.csv"),
    });
    const preview = pk.pkSummary(pk.previewPapierkramExport(sampleZip()));
    expect(preview).toMatchObject({
      invoices: 3,
      expenses: 4,
      offers: 2,
      deliveryNotes: 1,
      dunnings: 1,
      withFile: 7,
      invoiceGross: 304_640,
      expenseGross: 69_766,
      paymentsGross: 259_019,
    });

    const first = await pk.startPapierkramExportImport("test-user", withoutPdf, "papierkram-2026-ohne-pdf.zip");
    expect(first).toMatchObject({ imported: 7, skipped: 0, files: 0, offers: 2, deliveryNotes: 1, dunnings: 1 });
    expect(await sql`select count(*)::int as n from lexoffice_voucher_files`).toEqual([{ n: 0 }]);
    expect(await sql`select count(*)::int as n from legacy_order_documents where source = 'papierkram-export'`).toEqual([{ n: 3 }]);
    expect(await sql`select count(*)::int as n from legacy_dunnings where source = 'papierkram-export'`).toEqual([{ n: 1 }]);
    expect(await sql`select origin from legacy_order_files`).toEqual([]);
    expect(await sql`select total from legacy_dunnings`).toEqual([{ total: 25_840 }]);

    const sums = await sql`select
        coalesce(sum(gross) filter (where direction = 'einnahme'), 0)::int as invoice_gross,
        coalesce(sum(abs(gross)) filter (where direction = 'ausgabe'), 0)::int as expense_gross
      from lexoffice_vouchers where source = 'papierkram-export'`;
    expect(sums).toEqual([{ invoice_gross: preview.invoiceGross, expense_gross: preview.expenseGross }]);
    expect(await sql`select count(*)::int as n from legacy_voucher_payments`).toEqual([{ n: preview.paymentRows }]);

    const contacts = await sql`select name, kundennummer, telefon from contacts where name = 'Magentafarbener Mobilfunkanbieter'`;
    expect(contacts).toEqual([{ name: "Magentafarbener Mobilfunkanbieter", kundennummer: null, telefon: "+49301234567" }]);

    const second = await pk.startPapierkramExportImport("test-user", sampleZip(), "papierkram-2026.zip");
    expect(second).toMatchObject({ imported: 0, skipped: 7 });
    expect(second.files).toBeGreaterThanOrEqual(7);
    expect(await sql`select count(*)::int as n from lexoffice_voucher_files`).toEqual([{ n: 3 }]);
    expect(await sql`select count(*)::int as n from legacy_order_files`).toEqual([{ n: 3 }]);
    expect(await sql`select distinct origin from legacy_order_files`).toEqual([{ origin: "import" }]);
    expect(await sql`select count(*)::int as n from legacy_dunning_files`).toEqual([{ n: 1 }]);
    expect(await sql`select count(*)::int as n from legacy_voucher_payments`).toEqual([{ n: 4 }]);
    expect(await sql`select count(*)::int as n from legacy_bank_transactions where source = 'papierkram-export'`).toEqual([{ n: 3 }]);
    const bankAgain = await pk.startPapierkramExportImport("test-user", sampleZip(), "papierkram-2026-bank-nochmal.zip");
    expect(bankAgain.bankTransactions).toBe(3);
    expect(await sql`select count(*)::int as n from legacy_bank_transactions where source = 'papierkram-export'`).toEqual([{ n: 3 }]);
    expect(await sql`select count(*)::int as n from legacy_order_documents where source = 'papierkram-export'`).toEqual([{ n: 3 }]);
    expect(await sql`select count(*)::int as n from legacy_dunnings where source = 'papierkram-export'`).toEqual([{ n: 1 }]);
  }, 30_000);

  it("liefert übernommene Belege für offene Posten (nicht Archiv-only)", async () => {
    const bytes = sampleZip();
    await pk.startPapierkramExportImport("test-user", bytes, "papierkram-2026.zip");
    const fromPk = (await sql`select count(*)::int as n from lexoffice_vouchers where source = 'papierkram-export'`)[0]!;
    expect(fromPk.n).toBe(7);
    // Quelle nicht wie sevdesk-export aus openLegacyItems ausgeschlossen
    const items = await legacy.openLegacyItems();
    expect(items.some((item) => item.source === "sevdesk-export")).toBe(false);
    const partial = items.find((item) => item.source === "papierkram-export" && item.number === "304");
    expect(partial).toBeTruthy();
  }, 30_000);

  it("hängt Zahlungszeilen aus einem späteren Jahres-ZIP an schon archivierte Belege (#3019)", async () => {
    const empty = "";
    const kontakte = [
      "Name;Kontaktart;Kunden-/Lieferantennr.;Straße (Post);PLZ (Post);Stadt (Post);Land (Post);Straße (Haus);PLZ (Haus);Stadt (Haus);Land;Website;E-Mail;Telefon;Fax;UStID;Notiz;Kontonummer;Bankname;BLZ;IBAN;BIC;SEPA-Mandatsreferenz;SEPA-Lastschrift akzeptiert;Anrede (Standardempfänger);Titel (Standardempfänger);Vorname (Standardempfänger);Nachname (Standardempfänger);E-Mail (Standardempfänger);Telefonnummer (Standardempfänger);Fax (Standardempfänger);Handynummer (Standardempfänger);Skype (Standardempfänger);Notiz (Standardempfänger)",
      [
        "Muster Consulting",
        "Kunde",
        "10001",
        "Musterstraße 1",
        "12345",
        "Musterstadt",
        "Deutschland",
        "Musterstraße 1",
        "12345",
        "Musterstadt",
        "Deutschland",
        empty,
        "info@muster.example",
        ...Array(21).fill(empty),
      ].join(";"),
      "",
    ].join("\n");
    const rechnungenHeader =
      "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen\n";
    const belegeHeader =
      "Belegnummer;Gegenstand;Lieferant;Datum;Zahlungsfrist;Zahlung am;Status;Netto;USt.;Brutto;Privatanteil;Herkunftsort;Kategorien;Projekte;Projektkunden;Projektkunden-Nr;Zusatz;Notizen\n";
    const zahlungenHeader = "Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag\n";
    const year2025 = zipSync({
      "CSVs/Kontakte.csv": strToU8(kontakte),
      "CSVs/Rechnungen.csv": strToU8(
        `${rechnungenHeader}R-0001;;Muster Consulting;Deutschland;;10001;15.11.2025;29.11.2025;Unbezahlt;Rechnung;840,34;159,66;1.000,00;0,00;0,00;;;;\n`,
      ),
      "CSVs/Belege.csv": strToU8(belegeHeader),
      "CSVs/Zahlungseingaenge.csv": strToU8(`${zahlungenHeader}Zahlung zu R-0001;10001;R-0001;;2025-12-10;1.000,00\n`),
    });
    const year2026 = zipSync({
      "CSVs/Kontakte.csv": strToU8(kontakte),
      "CSVs/Rechnungen.csv": strToU8(rechnungenHeader),
      "CSVs/Belege.csv": strToU8(belegeHeader),
      "CSVs/Zahlungseingaenge.csv": strToU8(`${zahlungenHeader}Zahlung zu R-0001 (storniert);10001;R-0001;;2026-02-01;-1.000,00\n`),
    });

    await pk.startPapierkramExportImport("test-user", year2025, "papierkram-2025.zip");
    expect(await sql`select count(*)::int as n from lexoffice_vouchers where lexoffice_id = 'papierkram-export/invoice/R-0001'`).toEqual([{ n: 1 }]);
    expect(await sql`select count(*)::int as n from legacy_voucher_payments`).toEqual([{ n: 1 }]);

    const secondPreview = pk.pkSummary(pk.previewPapierkramExport(year2026));
    expect(secondPreview.warnings.some((w) => /Zahlungszeile.*ohne passenden Beleg/.test(w))).toBe(true);

    await pk.startPapierkramExportImport("test-user", year2026, "papierkram-2026.zip");
    expect(await sql`select count(*)::int as n from legacy_voucher_payments`).toEqual([{ n: 2 }]);
    expect(await sql`select amount::int as amount from legacy_voucher_payments order by date`).toEqual([{ amount: 100_000 }, { amount: -100_000 }]);

    // Stichtag zwischen Zahlung 2025 und Zahlungsstorno 2026: am 31.12.2025 war die Rechnung bezahlt (offen = 0)
    const beforeReversal = await legacy.openLegacyItems("2025-12-31");
    expect(beforeReversal.find((item) => item.source === "papierkram-export" && item.number === "R-0001")).toBeUndefined();

    // Stichtag nach dem Zahlungsstorno: Netto der Zeilen beider Jahre ergibt wieder den vollen offenen Betrag
    const items = await legacy.openLegacyItems("2026-06-30");
    const open = items.find((item) => item.source === "papierkram-export" && item.number === "R-0001");
    expect(open).toMatchObject({ open: 100_000, openKnown: true });

    // Wiederholter Import desselben Folgejahres-ZIPs bleibt idempotent
    await pk.startPapierkramExportImport("test-user", year2026, "papierkram-2026.zip");
    expect(await sql`select count(*)::int as n from legacy_voucher_payments`).toEqual([{ n: 2 }]);
  }, 30_000);

  it("legt gleichnamige Kontakte mit eigener Nummer getrennt an und Kunde und Lieferant zu einem zusammen (#3024)", async () => {
    const zip = zipSync({
      "CSVs/Kontakte.csv": strToU8(
        [
          "Name;Kontaktart;Kunden-/Lieferantennr.",
          "Doppel GmbH;Lieferant;L-0007",
          "Doppel GmbH;Kunde;K-0012",
          "Zwilling Beratung;Kunde;K-0020",
          "Zwilling Beratung;Kunde;K-0021",
        ].join("\n"),
      ),
      "CSVs/Rechnungen.csv": strToU8(
        [
          "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen",
          "3001;;Zwilling Beratung;Deutschland;;K-0020;05.01.2026;19.01.2026;Unbezahlt;Rechnung;100,00;19,00;119,00;0,00;0,00;;;;",
          "3002;;Zwilling Beratung;Deutschland;;K-0021;06.01.2026;20.01.2026;Unbezahlt;Rechnung;100,00;19,00;119,00;0,00;0,00;;;;",
          "3003;;Doppel GmbH;Deutschland;;K-0012;07.01.2026;21.01.2026;Unbezahlt;Rechnung;100,00;19,00;119,00;0,00;0,00;;;;",
        ].join("\n"),
      ),
      "CSVs/Belege.csv": strToU8(
        [
          "Belegnummer;Gegenstand;Lieferant;Datum;Zahlungsfrist;Zahlung am;Status;Netto;USt.;Brutto;Privatanteil;Herkunftsort;Kategorien;Projekte;Projektkunden;Projektkunden-Nr;Zusatz;Notizen",
          "B-3001;Ware;Doppel GmbH;08.01.2026;22.01.2026;;unpaid;-100,00;-19,00;-119,00;0;inland;;;;;;",
        ].join("\n"),
      ),
      "CSVs/Zahlungseingaenge.csv": strToU8("Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag"),
    });
    const kontakte = () => sql`select name, kundennummer, lieferantennummer, is_customer, is_supplier from contacts order by name, kundennummer`;
    const erwartet = [
      { name: "Doppel GmbH", kundennummer: "K-0012", lieferantennummer: "L-0007", is_customer: true, is_supplier: true },
      { name: "Zwilling Beratung", kundennummer: "K-0020", lieferantennummer: null, is_customer: true, is_supplier: false },
      { name: "Zwilling Beratung", kundennummer: "K-0021", lieferantennummer: null, is_customer: true, is_supplier: false },
    ];
    const first = await pk.startPapierkramExportImport("test-user", zip, "papierkram-2026.zip");
    const lauf = (id: string) =>
      sql`select (progress->>'contacts')::int as neu, (progress->>'contactsLinked')::int as verknuepft from lexoffice_imports where id = ${id}`;
    expect(first).toMatchObject({ contacts: 3, imported: 4 });
    expect(await lauf(first.id)).toEqual([{ neu: 3, verknuepft: 0 }]);
    expect(await kontakte()).toEqual(erwartet);
    // Jeder Beleg hängt am Kontakt seiner Nummer, der Beleg ohne Nummer am Kontakt mit der Lieferantenrolle
    expect(await sql`select v.number, c.kundennummer from lexoffice_vouchers v join contacts c on c.id = v.contact_id order by v.number`).toEqual([
      { number: "3001", kundennummer: "K-0020" },
      { number: "3002", kundennummer: "K-0021" },
      { number: "3003", kundennummer: "K-0012" },
      { number: "B-3001", kundennummer: "K-0012" },
    ]);

    const second = await pk.startPapierkramExportImport("test-user", zip, "papierkram-2026-nochmal.zip");
    expect(await lauf(second.id)).toEqual([{ neu: 0, verknuepft: 3 }]);
    expect(await kontakte()).toEqual(erwartet);
  }, 30_000);

  describe("gleichnamige Kontakte über mehrere Läufe (#3024)", () => {
    const RECHNUNG_KOPF =
      "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen";
    const BELEG_KOPF =
      "Belegnummer;Gegenstand;Lieferant;Datum;Zahlungsfrist;Zahlung am;Status;Netto;USt.;Brutto;Privatanteil;Herkunftsort;Kategorien;Projekte;Projektkunden;Projektkunden-Nr;Zusatz;Notizen";
    const rechnung = (nr: string, kunde: string, kundennr: string, datum: string) =>
      `${nr};;${kunde};Deutschland;;${kundennr};${datum};${datum};Unbezahlt;Rechnung;100,00;19,00;119,00;0,00;0,00;;;;`;
    const zip = (kontakte: string[], rechnungen: string[] = [], belege: string[] = []) =>
      zipSync({
        "CSVs/Kontakte.csv": strToU8(["Name;Kontaktart;Kunden-/Lieferantennr.", ...kontakte].join("\n")),
        "CSVs/Rechnungen.csv": strToU8([RECHNUNG_KOPF, ...rechnungen].join("\n")),
        "CSVs/Belege.csv": strToU8([BELEG_KOPF, ...belege].join("\n")),
        "CSVs/Zahlungseingaenge.csv": strToU8("Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag"),
      });
    const kontakte = () => sql`select name, kundennummer, lieferantennummer from contacts order by name, kundennummer nulls first, lieferantennummer`;

    it("legt im Folgejahr den zweiten gleichnamigen Kunden an, auch wenn er in der Datei vor dem bekannten steht", async () => {
      await pk.startPapierkramExportImport(
        "test-user",
        zip(["Zwilling Beratung;Kunde;K-0020"], [rechnung("2001", "Zwilling Beratung", "K-0020", "05.01.2025")]),
        "papierkram-2025.zip",
      );
      await pk.startPapierkramExportImport(
        "test-user",
        zip(
          ["Zwilling Beratung;Kunde;K-0021", "Zwilling Beratung;Kunde;K-0020"],
          [rechnung("3001", "Zwilling Beratung", "K-0020", "05.01.2026"), rechnung("3002", "Zwilling Beratung", "K-0021", "06.01.2026")],
        ),
        "papierkram-2026.zip",
      );
      expect(await kontakte()).toEqual([
        { name: "Zwilling Beratung", kundennummer: "K-0020", lieferantennummer: null },
        { name: "Zwilling Beratung", kundennummer: "K-0021", lieferantennummer: null },
      ]);
      expect(await sql`select v.number, c.kundennummer from lexoffice_vouchers v join contacts c on c.id = v.contact_id order by v.number`).toEqual([
        { number: "2001", kundennummer: "K-0020" },
        { number: "3001", kundennummer: "K-0020" },
        { number: "3002", kundennummer: "K-0021" },
      ]);
    }, 30_000);

    it("verknüpft einen Namen, der in der Datei mehrfach steht, nie über den Namen: auch der zweite Lauf legt nichts dazu", async () => {
      await sql`insert into contacts (name) values ('Zwilling Beratung')`;
      const datei = zip(["Zwilling Beratung;Kunde;K-0020", "Zwilling Beratung;Kunde;K-0021"]);
      const erwartet = [
        { name: "Zwilling Beratung", kundennummer: null, lieferantennummer: null },
        { name: "Zwilling Beratung", kundennummer: "K-0020", lieferantennummer: null },
        { name: "Zwilling Beratung", kundennummer: "K-0021", lieferantennummer: null },
      ];
      await pk.startPapierkramExportImport("test-user", datei, "papierkram-2026.zip");
      expect(await kontakte()).toEqual(erwartet);
      await pk.startPapierkramExportImport("test-user", datei, "papierkram-2026-nochmal.zip");
      expect(await kontakte()).toEqual(erwartet);
    }, 30_000);

    it("verknüpft einen Namen, der in der Datei einmal steht, weiter mit dem vorhandenen Kontakt", async () => {
      await sql`insert into contacts (name) values ('Einzeln KG')`;
      await pk.startPapierkramExportImport("test-user", zip(["Einzeln KG;Kunde;K-0030"]), "papierkram-2026.zip");
      expect(await sql`select count(*)::int as n from contacts`).toEqual([{ n: 1 }]);
    }, 30_000);

    it("hält Kunden- und Lieferantennummer auseinander: gleiche Nummer, andere Rolle, anderer Kontakt", async () => {
      await pk.startPapierkramExportImport(
        "test-user",
        zip(["Alpha GmbH;Kunde;31", "Beta GmbH;Lieferant;31"], [rechnung("3001", "Alpha GmbH", "31", "05.01.2026")]),
        "papierkram-2026.zip",
      );
      expect(await kontakte()).toEqual([
        { name: "Alpha GmbH", kundennummer: "31", lieferantennummer: null },
        { name: "Beta GmbH", kundennummer: null, lieferantennummer: "31" },
      ]);
      expect(await sql`select c.name from lexoffice_vouchers v join contacts c on c.id = v.contact_id`).toEqual([{ name: "Alpha GmbH" }]);
    }, 30_000);

    it("hängt einen Beleg ohne Nummer bei gleichnamigen Lieferanten an den ersten der Datei", async () => {
      await pk.startPapierkramExportImport(
        "test-user",
        zip(
          ["Zwilling Beratung;Lieferant;L-0020", "Zwilling Beratung;Lieferant;L-0021"],
          [],
          ["B-3001;Ware;Zwilling Beratung;08.01.2026;22.01.2026;;unpaid;-100,00;-19,00;-119,00;0;inland;;;;;;"],
        ),
        "papierkram-2026.zip",
      );
      expect(await sql`select v.number, c.lieferantennummer from lexoffice_vouchers v join contacts c on c.id = v.contact_id`).toEqual([
        { number: "B-3001", lieferantennummer: "L-0020" },
      ]);
    }, 30_000);

    it("legt Zeilen ohne Nummer unter einem getrennt angelegten Namen im zweiten Lauf nicht noch einmal an", async () => {
      const datei = zipSync({
        "CSVs/Kontakte.csv": strToU8(
          [
            "Name;Kontaktart;Kunden-/Lieferantennr.;IBAN",
            "Zwilling Beratung;Kunde;K-0020;",
            "Zwilling Beratung;Kunde;K-0021;",
            "Zwilling Beratung;Lieferant;;",
            "Stadtwerke Beispiel;Lieferant;;DE02120300000000202051",
            "Stadtwerke Beispiel;Lieferant;;DE02500105170137075030",
          ].join("\n"),
        ),
        "CSVs/Rechnungen.csv": strToU8(RECHNUNG_KOPF),
        "CSVs/Belege.csv": strToU8(BELEG_KOPF),
        "CSVs/Zahlungseingaenge.csv": strToU8("Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag"),
      });
      const stand = () => sql`select name, kundennummer, iban from contacts order by name, kundennummer nulls last, iban`;
      const erwartet = [
        { name: "Stadtwerke Beispiel", kundennummer: null, iban: "DE02120300000000202051" },
        { name: "Stadtwerke Beispiel", kundennummer: null, iban: "DE02500105170137075030" },
        { name: "Zwilling Beratung", kundennummer: "K-0020", iban: "" },
        { name: "Zwilling Beratung", kundennummer: "K-0021", iban: "" },
        { name: "Zwilling Beratung", kundennummer: null, iban: "" },
      ];
      await pk.startPapierkramExportImport("test-user", datei, "papierkram-2025.zip");
      expect(await stand()).toEqual(erwartet);
      await pk.startPapierkramExportImport("test-user", datei, "papierkram-2026.zip");
      expect(await stand()).toEqual(erwartet);
    }, 30_000);

    it("hängt den Beleg an den gleichnamigen Lieferanten und die Rechnung ohne Nummer an den Kunden, wer immer in der Datei zuerst steht", async () => {
      const beleg = (nr: string, lieferant: string) => `${nr};Ware;${lieferant};08.01.2026;22.01.2026;;unpaid;-100,00;-19,00;-119,00;0;inland;;;;;;`;
      await pk.startPapierkramExportImport(
        "test-user",
        zipSync({
          "CSVs/Kontakte.csv": strToU8(
            [
              "Name;Kontaktart;Kunden-/Lieferantennr.;UStID",
              "Kunde Zuerst;Kunde;K-1;NL123456789B01",
              "Kunde Zuerst;Lieferant;L-1;DE123456789",
              "Lieferant Zuerst;Lieferant;L-2;DE223456789",
              "Lieferant Zuerst;Kunde;K-2;NL223456789B01",
            ].join("\n"),
          ),
          "CSVs/Rechnungen.csv": strToU8(
            [RECHNUNG_KOPF, rechnung("3001", "Kunde Zuerst", "", "05.01.2026"), rechnung("3002", "Lieferant Zuerst", "", "05.01.2026")].join("\n"),
          ),
          "CSVs/Belege.csv": strToU8([BELEG_KOPF, beleg("B-3001", "Kunde Zuerst"), beleg("B-3002", "Lieferant Zuerst")].join("\n")),
          "CSVs/Zahlungseingaenge.csv": strToU8("Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag"),
        }),
        "papierkram-2026.zip",
      );
      expect(
        await sql`select v.number, c.kundennummer, c.lieferantennummer from lexoffice_vouchers v join contacts c on c.id = v.contact_id order by v.number`,
      ).toEqual([
        { number: "3001", kundennummer: "K-1", lieferantennummer: null },
        { number: "3002", kundennummer: "K-2", lieferantennummer: null },
        { number: "B-3001", kundennummer: null, lieferantennummer: "L-1" },
        { number: "B-3002", kundennummer: null, lieferantennummer: "L-2" },
      ]);
    }, 30_000);

    describe("Zeilen ohne Nummer mit USt-IdNr. und IBAN", () => {
      const datei = (kontakte: string[], extra: Record<string, Uint8Array> = {}) =>
        zipSync({
          "CSVs/Kontakte.csv": strToU8(["Name;Kontaktart;Kunden-/Lieferantennr.;UStID;IBAN", ...kontakte].join("\n")),
          "CSVs/Rechnungen.csv": strToU8(RECHNUNG_KOPF),
          "CSVs/Belege.csv": strToU8(BELEG_KOPF),
          "CSVs/Zahlungseingaenge.csv": strToU8("Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag"),
          ...extra,
        });
      const anzahl = async () => (await sql`select count(*)::int as n from contacts`)[0]!.n as number;

      it.each([
        ["gültige und ungültige IBAN", ["Stadtwerke Beispiel;Lieferant;;;DE02120300000000202051", "Stadtwerke Beispiel;Lieferant;;;DE02-1203-0000"], 2],
        ["USt-IdNr. und Steuernummer im Feld UStID", ["Stadtwerke Beispiel;Lieferant;;DE123456789;", "Stadtwerke Beispiel;Lieferant;;12/345/67890;"], 2],
        [
          "zwei IBAN und eine Zeile ohne",
          [
            "Stadtwerke Beispiel;Lieferant;;;DE02120300000000202051",
            "Stadtwerke Beispiel;Lieferant;;;DE02500105170137075030",
            "Stadtwerke Beispiel;Lieferant;;;",
          ],
          3,
        ],
        [
          "USt-IdNr., nur IBAN, andere USt-IdNr.",
          [
            "Stadtwerke Beispiel;Lieferant;;DE123456789;",
            "Stadtwerke Beispiel;Lieferant;;;DE02120300000000202051",
            "Stadtwerke Beispiel;Lieferant;;DE223456789;",
          ],
          3,
        ],
      ])(
        "legt sie in keinem weiteren Lauf noch einmal an (%s)",
        async (_titel, kontakte, erwartet) => {
          for (const jahr of [2024, 2025, 2026]) {
            await pk.startPapierkramExportImport("test-user", datei(kontakte), `papierkram-${jahr}.zip`);
            expect(await anzahl()).toBe(erwartet);
          }
        },
        30_000,
      );

      it("findet jede über ihre eigene USt-IdNr. wieder", async () => {
        const kontakte = ["Namensvetter;Lieferant;;DE123456789;", "Namensvetter;Lieferant;;DE223456789;"];
        await pk.startPapierkramExportImport("test-user", datei(kontakte), "papierkram-2025.zip");
        await pk.startPapierkramExportImport("test-user", datei(kontakte), "papierkram-2026.zip");
        expect(await sql`select name, ust_id from contacts order by ust_id`).toEqual([
          { name: "Namensvetter", ust_id: "DE123456789" },
          { name: "Namensvetter", ust_id: "DE223456789" },
        ]);
      }, 30_000);

      it("hängt ein Angebot ohne Kundennummer an den gleichnamigen Kunden, auch wenn der Lieferant in der Datei zuerst steht", async () => {
        await pk.startPapierkramExportImport(
          "test-user",
          datei(["Lieferant Zuerst;Lieferant;L-2;DE223456789;", "Lieferant Zuerst;Kunde;K-2;NL223456789B01;"], {
            "CSVs/Angebote.csv": strToU8(
              [
                "Angebots-Nr.;Betreff;Kunde;Kundennummer;Datum;Sendungsdatum;Status;Typ;Netto;USt.;Brutto;Notiz",
                "A-3001;Wartung;Lieferant Zuerst;;06.03.2026;06.03.2026;Angenommen;Angebot;100,00;19,00;119,00;",
              ].join("\n"),
            ),
          }),
          "papierkram-2026.zip",
        );
        expect(await sql`select o.number, c.kundennummer from legacy_order_documents o join contacts c on c.id = o.contact_id`).toEqual([
          { number: "A-3001", kundennummer: "K-2" },
        ]);
      }, 30_000);
    });
  });

  it("zählt im Abgleich je Jahr weder die stornierte Rechnung noch ihre Stornorechnung (#3022)", async () => {
    const kopf =
      "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen";
    const zeile = (nummer: string, status: string, typ: string, netto: string, ust: string, brutto: string) =>
      `${nummer};;Muster Consulting;Deutschland;;10001;05.03.2026;19.03.2026;${status};${typ};${netto};${ust};${brutto};0,00;0,00;;;;`;
    const bytes = zipSync({
      "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
      "CSVs/Rechnungen.csv": strToU8(
        [
          kopf,
          zeile("R-0001", "Bezahlt", "Rechnung", "1.000,00", "190,00", "1.190,00"),
          zeile("R-0002", "Storniert", "Rechnung", "500,00", "95,00", "595,00"),
          zeile("R-0002-1", "Bezahlt", "Stornorechnung", "-500,00", "-95,00", "-595,00"),
        ].join("\n"),
      ),
      "CSVs/Belege.csv": fixture("Belege.csv"),
      "CSVs/Zahlungseingaenge.csv": strToU8(
        [
          "Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag",
          "Zahlung zu R-0001;10001;R-0001;;2026-03-20;1190,00",
          "Zahlung zu R-0002-1;10001;R-0002-1;;2026-04-02;-595,00",
        ].join("\n"),
      ),
    });
    await pk.startPapierkramExportImport("test-user", bytes, "papierkram-2026.zip");

    const abgleich = await import("./umzug-abgleich.ts");
    const year = (await abgleich.reconciliation()).years.find((y) => y.year === 2026)!;
    expect(year.einnahmen).toMatchObject({ count: 1, net: 100_000, tax: 19_000 });
    // Ist-Versteuerung: Die Zahlung der Stornorechnung im April mindert die Umsatzsteuer nicht
    expect(year.vat.find((m) => m.month === "2026-03")).toMatchObject({ kz81: 100_000, tax81: 19_000 });
    expect(year.vat.some((m) => m.month === "2026-04")).toBe(false);
    expect(year.vat.reduce((sum, m) => sum + m.kz81, 0)).toBe(100_000);

    const { vouchers } = await (await import("./umzug-umsatzsteuer.ts")).legacyVouchersForPeriod({
      period: "2026",
      direction: "einnahme",
      search: "R-000",
      withPayments: true,
      limit: 50,
    });
    expect(vouchers.map((v) => [v.number, v.status]).sort()).toEqual([
      ["R-0001", "paid"],
      ["R-0002", "voided"],
      ["R-0002-1", "voided"],
    ]);
  }, 30_000);

  it("legt ein Jahres-ZIP unter dem Geschäftsjahr aus seinen Belegen ab, nicht nach dem Dateinamen (#3026)", async () => {
    const belegeKopf =
      "Belegnummer;Gegenstand;Lieferant;Datum;Zahlungsfrist;Zahlung am;Status;Netto;USt.;Brutto;Privatanteil;Herkunftsort;Kategorien;Projekte;Projektkunden;Projektkunden-Nr;Zusatz;Notizen";
    const rechnungenKopf =
      "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen";
    const bytes = zipSync({
      "CSV/Kontakte.csv": fixture("Kontakte.csv"),
      "CSV/Rechnungen.csv": strToU8(
        `${rechnungenKopf}\nR-0001;;Muster Consulting;Deutschland;;10001;15.11.2025;29.11.2025;Unbezahlt;Rechnung;840,34;159,66;1.000,00;0,00;0,00;;;;\n`,
      ),
      "CSV/Belege.csv": strToU8(belegeKopf),
      "CSV/Zahlungseingänge.csv": strToU8("Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag\n"),
    });
    await pk.startPapierkramExportImport("test-user", bytes, "papierkram-export-2026-12-18.zip");
    const [datei] = await sql`select year from archive_files order by uploaded_at desc limit 1`;
    expect(datei?.year).toBe(2025);
  }, 30_000);

  it("legt gleiche Kontoumsätze beim erneuten Import und aus dem nächsten Jahres-ZIP nicht doppelt an (#3026)", async () => {
    const kopf = "Status;Zahlungswert;Zahlungswährung;Bankverbindung-ID;Buchungsdatum;Instref;Verwendungszweck";
    const zip = (zeilen: string[]) =>
      zipSync({
        "CSV/Kontakte.csv": fixture("Kontakte.csv"),
        "CSV/Rechnungen.csv": fixture("Rechnungen.csv"),
        "CSV/Belege.csv": fixture("Belege.csv"),
        "CSV/Zahlungseingaenge.csv": fixture("Zahlungseingaenge.csv"),
        "CSV/Kontoumsaetze.csv": strToU8([kopf, ...zeilen].join("\n")),
      });
    const zaehlen = async () => (await sql`select count(*)::int as n from legacy_bank_transactions where source = 'papierkram-export'`)[0]?.n;
    // Bestand vor dem PR: nur eine der beiden gleichen Zeilen archiviert
    await pk.startPapierkramExportImport("test-user", zip(["cleared;10,00;EUR;2;01.03.2026;;Büro"]), "alt.zip");
    expect(await zaehlen()).toBe(1);
    const doppelt = ["cleared;10,00;EUR;2;01.03.2026;;Büro", "cleared;10,00;EUR;2;01.03.2026;;Büro", "cleared;5,00;EUR;2;02.03.2026;X;Büro"];
    await pk.startPapierkramExportImport("test-user", zip(doppelt), "papierkram-2026.zip");
    expect(await zaehlen()).toBe(3);
    await pk.startPapierkramExportImport("test-user", zip(doppelt), "papierkram-2026-nochmal.zip");
    expect(await zaehlen()).toBe(3);
    // Späterer Export mit denselben Zeilen in anderer Reihenfolge und einer neuen
    await pk.startPapierkramExportImport(
      "test-user",
      zip(["cleared;5,00;EUR;2;02.03.2026;X;Büro", ...doppelt.slice(0, 2), "cleared;7,00;EUR;2;03.01.2027;;Neu"]),
      "papierkram-2027.zip",
    );
    expect(await zaehlen()).toBe(4);
  }, 60_000);

  it("ordnet Konten ohne ID-Spalte nach der Reihenfolge kein PayPal zu, das Umsätze aus dem Jahresarchiv nimmt (#3026)", async () => {
    await leeren(sql)`truncate bank_transactions, bank_imports, bank_accounts cascade`;
    const [paypal] = await sql`insert into bank_accounts (name, purpose, provider) values ('PayPal', 'zahlungsdienstleister', 'paypal') returning id`;
    await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped, period_from, period_to)
      values (${paypal!.id}, 'paypal-maerz', ${"9".repeat(64)}, 'paypal-csv', 0, 0, '2026-03-01', '2026-03-31')`;
    // In Wahrheit ist Kennung 1 PayPal und 2 das Geschäftskonto: Die angenommene Reihenfolge stimmt nicht
    const zip = zipSync({
      "CSV/Kontakte.csv": fixture("Kontakte.csv"),
      "CSV/Rechnungen.csv": fixture("Rechnungen.csv"),
      "CSV/Belege.csv": fixture("Belege.csv"),
      "CSV/Zahlungseingaenge.csv": fixture("Zahlungseingaenge.csv"),
      "CSV/Bankverbindungen.csv": strToU8(["Name;IBAN", "Geschäft;DE89370400440532013000", "PayPal;"].join("\n")),
      "CSV/Kontoumsaetze.csv": strToU8(
        [
          "Status;Zahlungswert;Zahlungswährung;Bankverbindung-ID;Buchungsdatum;Instref;Verwendungszweck",
          "cleared;-12,34;EUR;1;05.03.2026;PP1;PayPal-Zahlung",
          "cleared;250,00;EUR;2;06.03.2026;GK1;Eingang",
        ].join("\n"),
      ),
    });
    await pk.startPapierkramExportImport("test-user", zip, "ohne-id.zip");
    const file = await (await import("./export-legacy-bank.ts")).legacyBankFile(2026);
    const text = new TextDecoder().decode(file?.content as Uint8Array);
    expect(text).toContain("GK1");
    expect(text).toContain("PP1");
  }, 60_000);

  it("zählt Erlös-Belege als Einnahme und Steuer, Privates und Geldtransit weder als Einnahme noch als Ausgabe (#3023)", async () => {
    const beleg = (nr: string, netto: string, ust: string, brutto: string, kategorien: string) =>
      `${nr};Buchung;Beispiel GmbH;10.02.2026;;2026-02-10;paid;${netto};${ust};${brutto};0;domestic;${kategorien};;;;;`;
    const zip = zipSync({
      "CSVs/Kontakte.csv": strToU8("Name;Kontaktart;Kunden-/Lieferantennr."),
      "CSVs/Rechnungen.csv": strToU8(
        "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen",
      ),
      "CSVs/Belege.csv": strToU8(
        [
          "Belegnummer;Gegenstand;Lieferant;Datum;Zahlungsfrist;Zahlung am;Status;Netto;USt.;Brutto;Privatanteil;Herkunftsort;Kategorien;Projekte;Projektkunden;Projektkunden-Nr;Zusatz;Notizen",
          beleg("B-1", "100,00", "19,00", "119,00", "Provisionserlöse"),
          beleg("B-2", "5,00", "0,00", "5,00", "Zinsen und ähnliche Erträge"),
          beleg("B-3", "300,00", "0,00", "300,00", "Umsatzsteuervorauszahlung Guthaben"),
          beleg("B-4", "-500,00", "0,00", "-500,00", "Umsatzsteuervorauszahlungen"),
          beleg("B-5", "-9.000,00", "0,00", "-9.000,00", "Privatentnahmen allgemein"),
          beleg("B-6", "-1,25", "0,00", "-1,25", "Zinsabschlagsteuer"),
          beleg("B-7", "-100,00", "-19,00", "-119,00", "Wareneingang"),
          beleg("B-8", "21,00", "3,99", "24,99", "Wareneingang"),
        ].join("\n"),
      ),
      "CSVs/Zahlungseingaenge.csv": strToU8("Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag"),
    });
    await pk.startPapierkramExportImport("test-user", zip, "papierkram-2026.zip");
    const { reconciliation } = await import("./umzug-abgleich.ts");
    const jahr = (await reconciliation()).years.find((y) => y.year === 2026)!;
    expect(jahr.einnahmen).toMatchObject({ count: 2, net: 10_500, tax: 1900, gross: 12_400 });
    expect(jahr.ausgaben).toMatchObject({ count: 2, net: 7900, tax: 1501, gross: 9401 });
    expect(jahr.neutral.map((n) => [n.kind, n.count, n.zufluss, n.abfluss])).toEqual([
      ["privat", 2, 0, 900_125],
      ["umsatzsteuer", 2, 30_000, 50_000],
    ]);
  }, 30_000);

  it("sperrt offene Belege, die weder Einnahme noch Ausgabe sind, mit dem Weg über den Bankabgleich (#3023)", async () => {
    const beleg = (nr: string, brutto: string, kategorien: string) =>
      `${nr};Buchung;Beispiel GmbH;10.02.2026;;;unpaid;${brutto};0,00;${brutto};0;domestic;${kategorien};;;;;`;
    const zip = zipSync({
      "CSVs/Kontakte.csv": strToU8("Name;Kontaktart;Kunden-/Lieferantennr."),
      "CSVs/Rechnungen.csv": strToU8(
        "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen",
      ),
      "CSVs/Belege.csv": strToU8(
        [
          "Belegnummer;Gegenstand;Lieferant;Datum;Zahlungsfrist;Zahlung am;Status;Netto;USt.;Brutto;Privatanteil;Herkunftsort;Kategorien;Projekte;Projektkunden;Projektkunden-Nr;Zusatz;Notizen",
          beleg("B-1", "-500,00", "Umsatzsteuervorauszahlungen"),
          beleg("B-2", "-9.000,00", "Privatentnahmen allgemein"),
          beleg("B-3", "-182,00", "Gewerbesteuer"),
          beleg("B-4", "-50,00", "Telefon"),
          "B-5;Buchung;Beispiel GmbH;10.02.2026;;;unpaid;-100,00;-19,00;-119,00;0;domestic;Privatentnahmen allgemein;;;;;",
        ].join("\n"),
      ),
      "CSVs/Zahlungseingaenge.csv": strToU8("Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag"),
    });
    await pk.startPapierkramExportImport("test-user", zip, "papierkram-2026.zip");
    const items = await legacy.openLegacyItems("2026-06-30");
    const grund = (nr: string) => items.find((item) => item.source === "papierkram-export" && item.number === nr)?.blocker;
    expect(grund("B-1")).toMatch(/^Umsatzsteuer an das Finanzamt/);
    expect(grund("B-2")).toMatch(/^Privatentnahme – kein offener Posten/);
    expect(grund("B-3")).toMatch(/^Gewerbesteuer oder nicht abziehbare Nebenleistung zu Steuern – keine Betriebsausgabe/);
    // Gewöhnliche Ausgabe: gesperrt nur, weil dem Beleg die Datei fehlt
    expect(grund("B-4")).toBe("keine Datei aus Papierkram-Export");
    // Mit Umsatzsteuer bleibt der Beleg Ausgabe wie im Abgleich, trotz privater Kategorie
    expect(grund("B-5")).toBe("keine Datei aus Papierkram-Export");
  }, 30_000);
});
