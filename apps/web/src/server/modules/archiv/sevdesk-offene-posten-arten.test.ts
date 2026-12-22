import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import belege from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/belege-credit-debit.json";
import gutschriften from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/gutschrift.json";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

/*
 * Offene Posten aus sevDesk nach dem Echtlauf vom 29.11.2026 (#472), Daten erfunden:
 * - Belege auf Privat-, Darlehens- und (GmbH, UG) Gesellschafter- und Ertragsteuerkonten sind keine offenen Posten. Mit
 *   Datei und ohne Teilzahlung hätte Haben sie sonst als Betriebsausgabe „Sonstiges“ übernommen.
 * - Offene Gutschriften und Einnahmebelege stehen mit Grund in der Liste, statt ohne Grund zu fehlen.
 */

type Raw = Record<string, unknown>;
const TOKEN = "0123456789abcdef0123456789abcdef";
const BELEG = (belege as unknown as { voucher: Raw; positions: Raw[] }[])[0]!;
const GUTSCHRIFT = (gutschriften as unknown as { creditNote: Raw; positions: Raw[] }[])[0]!;

/** Kontostamm je Konto: SKR03, SKR04 */
const KONTEN: Record<string, [string, string]> = {
  ID_BUERO: ["4930", "6815"],
  ID_PRIVAT: ["1800", "2100"],
  ID_DARLEHEN: ["0630", "3150"],
  ID_GEWST: ["4320", "7610"],
  ID_ERLOES: ["8400", "4400"],
};

const pdf = (text: string) =>
  json({
    objects: { base64Encoded: true, content: Buffer.from(`%PDF-1.4\n% ${text}\n`).toString("base64"), filename: `${text}.pdf`, mimetype: "application/pdf" },
  });

/** Offener Beleg vom Dezember 2025 mit Datei; C Ausgabe, D Einnahme; Brutto je Position in Euro */
function beleg(id: string, number: string, creditDebit: "C" | "D", accounts: string[], gross = "100.00") {
  const voucher = {
    ...BELEG.voucher,
    id,
    description: number,
    creditDebit,
    status: "100",
    paidAmount: 0,
    payDate: null,
    voucherDate: "2025-12-10T00:00:00+01:00",
    deliveryDate: "2025-12-10T00:00:00+01:00",
    paymentDeadline: "2025-12-24T00:00:00+01:00",
    document: { id: `DOC_${id}`, objectName: "Document" },
    sumNet: String(Number(gross) * accounts.length),
    sumTax: "0",
    sumGross: String(Number(gross) * accounts.length),
    sumNetAccounting: String(Number(gross) * accounts.length),
    sumTaxAccounting: "0",
    sumGrossAccounting: String(Number(gross) * accounts.length),
  };
  const positions = accounts.map((account, i) => ({
    ...BELEG.positions[0]!,
    id: `${id}${i}`,
    voucher: { id, objectName: "Voucher" },
    accountingType: { id: account, objectName: "AccountingType" },
    taxRate: "0",
    sumNet: gross,
    sumTax: "0",
    sumGross: gross,
    sumNetAccounting: gross,
    sumTaxAccounting: "0",
    sumGrossAccounting: gross,
  }));
  return { voucher, positions };
}

const BELEGE = [
  beleg("7101", "B-2025-0101", "C", ["ID_BUERO"]),
  beleg("7102", "B-2025-0102", "C", ["ID_PRIVAT"], "649.00"),
  beleg("7103", "B-2025-0103", "C", ["ID_DARLEHEN"], "500.00"),
  beleg("7104", "B-2025-0104", "C", ["ID_GEWST"], "320.00"),
  beleg("7105", "B-2025-0105", "C", ["ID_BUERO", "ID_PRIVAT"]),
  beleg("7106", "E-2025-0106", "D", ["ID_ERLOES"], "350.00"),
  beleg("7107", "B-2025-0107", "C", ["ID_BUERO", "ID_GEWST"]),
];

/** Beträge der Gutschriften: 100 € netto zu 19 %; die anonymisierte Fixture nennt 100 € Steuer */
const BETRAEGE = { sumNet: "100.0", sumTax: "19.0", sumGross: "119.0", sumNetAccounting: "100.0", sumTaxAccounting: "19.0", sumGrossAccounting: "119.0" };

/** Offene Gutschrift an einen Kunden auf das Erlöskonto und offene Provisionsgutschrift (Ausgabe) */
const GUTSCHRIFTEN = [
  {
    ...GUTSCHRIFT.creditNote,
    ...BETRAEGE,
    id: "7201",
    creditNoteNumber: "GS-2025-0005",
    creditNoteDate: "2025-12-18T00:00:00+01:00",
    status: "200",
    payDate: null,
    accountingType: { id: "ID_ERLOES", objectName: "AccountingType" },
  },
  {
    ...GUTSCHRIFT.creditNote,
    ...BETRAEGE,
    id: "7202",
    creditNoteNumber: "GS-2025-0006",
    creditNoteDate: "2025-12-19T00:00:00+01:00",
    status: "200",
    payDate: null,
    bookingCategory: "PROVISION",
  },
];

describe.skipIf(!testDatabaseUrl).each([
  ["SKR03", "ist", "einzelunternehmen"],
  ["SKR04", "soll", "gmbh"],
] as const)("Offene Posten aus sevDesk nach Art, %s, %s, %s (Postgres)", { timeout: 30_000 }, (kontenrahmen, versteuerung, rechtsform) => {
  let sql: postgres.Sql;
  let legacy: typeof import("./legacy-open.ts");
  let items: Awaited<ReturnType<typeof legacy.openLegacyItems>>;
  const item = (number: string) => items.find((i) => i.number === number);

  beforeAll(async () => {
    sql = await setupTestDb();
    legacy = await import("./legacy-open.ts");
    const sevdesk = await import("./sevdesk.ts");
    const importPkg = await import("@haben/import");
    await leeren(sql)`truncate allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, document_amounts, documents,
      lexoffice_voucher_files, lexoffice_vouchers, sevdesk_accounting_types, lexoffice_imports, sevdesk_connection, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', ${kontenrahmen}, ${versteuerung}, ${rechtsform})`;
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new importPkg.SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep: async () => {},
          fetch: sevdeskFakeFetch(({ path, url, method, list }) => {
            expect(method).toBe("GET");
            const account = /^\/AccountingType\/([^/]+)$/.exec(path)?.[1];
            if (account && KONTEN[account]) {
              const [skr03, skr04] = KONTEN[account];
              return json({ objects: [{ id: account, objectName: "AccountingType", skr03, skr04 }] });
            }
            const file = /^\/(Document\/DOC_(\d+)\/download|(Invoice|CreditNote)\/(\d+)\/getPdf)$/.exec(path);
            if (file) return pdf(file[2] ?? file[4]!);
            if (path === "/Voucher") return list(url.searchParams.get("voucherType") ? [] : BELEGE.map((b) => b.voucher));
            if (path === "/VoucherPos") return list(BELEGE.find((b) => b.voucher.id === url.searchParams.get("voucher[id]"))?.positions ?? []);
            if (path === "/CreditNote") return list(GUTSCHRIFTEN);
            if (path === "/CreditNotePos")
              return list(
                GUTSCHRIFT.positions.map((p) => ({
                  ...p,
                  ...BETRAEGE,
                  taxRate: "19",
                  creditNote: { id: url.searchParams.get("creditNote[id]"), objectName: "CreditNote" },
                })),
              );
            if (path === "/Invoice") return list([]);
          }),
        }),
    );
    await sevdesk.saveSevdeskKey("test-user", TOKEN);
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    items = await legacy.openLegacyItems("2025-12-31");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("übernimmt einen offenen Beleg auf einem Aufwandskonto weiter", () => {
    expect(item("B-2025-0101")).toMatchObject({ claim: "payable", blocker: null });
  });

  it("sperrt einen Beleg auf dem Privatkonto: im Einzelunternehmen Privatentnahme, in der GmbH Gesellschafter", async () => {
    const expected =
      rechtsform === "gmbh"
        ? /^Gesellschafter – kein offener Posten; .*„Gesellschafter \(Verrechnungskonto\)“/
        : /^Privatentnahme – kein offener Posten; .*„Privat“/;
    expect(item("B-2025-0102")?.blocker).toMatch(expected);
    await expect(legacy.takeOverLegacyItem("test-user", item("B-2025-0102")!.id, "2025-12-31")).rejects.toThrow(/Nicht übernehmbar/);
  });

  it("sperrt die Tilgung eines Darlehens", () => {
    expect(item("B-2025-0103")?.blocker).toMatch(/^Darlehen – kein offener Posten; .*„Darlehen“/);
  });

  it("sperrt Gewerbesteuer: als Beleg übernommen, zöge Haben sie als Betriebsausgabe ab (§ 4 Abs. 5b EStG)", () => {
    if (rechtsform === "gmbh") expect(item("B-2025-0104")?.blocker).toMatch(/^Steuern vom Einkommen – kein offener Posten; .*„Steuerzahlung“/);
    else
      expect(item("B-2025-0104")?.blocker).toMatch(
        /^Gewerbesteuer oder nicht abziehbare Nebenleistung zu Steuern – keine Betriebsausgabe, kein offener Posten; .*„Steuerzahlung“/,
      );
  });

  it("sperrt einen Beleg, der nur teils auf einem solchen Konto steht", () => {
    expect(item("B-2025-0105")?.blocker).toMatch(/^teils Privates, Darlehen oder Steuern vom Einkommen – /);
    expect(item("B-2025-0107")?.blocker).toMatch(/^teils Privates, Darlehen oder Steuern vom Einkommen – /);
  });

  it("zeigt einen offenen Einnahmebeleg mit Grund statt ohne", () => {
    expect(item("E-2025-0106")).toMatchObject({ type: "salesinvoice", claim: "receivable", open: 35_000, blocker: expect.stringMatching(/^Einnahmebeleg – /) });
  });

  it("übernimmt eine offene Gutschrift an einen Kunden als Korrektur; ihre Rechnung liegt nicht im Archiv", async () => {
    const kunde = item("GS-2025-0005")!;
    expect(kunde).toMatchObject({ type: "creditnote", direction: "einnahme", claim: "payable", blocker: null });
    const { kind, id } = await legacy.takeOverLegacyItem("test-user", kunde.id, "2025-12-31");
    expect(kind).toBe("invoice");
    const [korrektur] = await sql`select kind, corrects_id, gross, note from invoices where id = ${id}`;
    expect(korrektur).toMatchObject({ kind: "korrektur", corrects_id: null, gross: -kunde.open });
    expect(korrektur!.note).not.toMatch(/alten Büchern/);
  });

  it("übernimmt eine Provisionsgutschrift (Gutschriftverfahren) als Eingangsbeleg; die Vorsteuer meldete sevDesk mit dem Belegdatum", async () => {
    const provision = item("GS-2025-0006")!;
    expect(provision).toMatchObject({ type: "purchasecreditnote", direction: "ausgabe", claim: "payable", blocker: null });
    expect(provision.open).toBeGreaterThan(0);
    const { kind, id } = await legacy.takeOverLegacyItem("test-user", provision.id, "2025-12-31");
    expect(kind).toBe("document");
    const [doc] = await sql`select net, tax, gross from documents where id = ${id}`;
    expect(doc!.gross).toBe(provision.open);
    expect(doc!.net + doc!.tax).toBe(doc!.gross);
    const lines = await sql`select e.date::text as date, l.account, l.debit, l.credit, l.tax_code from journal_lines l
      join journal_entries e on e.id = l.entry_id where e.source_id = ${id} order by l.account`;
    const verbindlichkeiten = kontenrahmen === "SKR03" ? "1600" : "3300";
    expect(lines.map((l) => [l.date, l.account, l.debit, l.credit, l.tax_code])).toEqual([
      ["2026-01-01", verbindlichkeiten, 0, provision.open, null],
      ["2026-01-01", "9000", provision.open, 0, null],
    ]);

    // Zahlung im Januar über den Bankabgleich: nur Ausgabe in der EÜR (§ 11 Abs. 2 EStG); die Vorsteuer meldete sevDesk
    const bank = await import("../bank/index.ts");
    const betrag = (provision.open / 100).toFixed(2).replace(".", ",");
    const csv = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n"12.01.26";"12.01.26";"Gebucht";"Nordlicht";"Vermittler";"GS-2025-0006";"Ausgang";"DE02100100100006820101";"-${betrag}";"";"";""\n`;
    await bank.importStatement("test-user", { bytes: new TextEncoder().encode(csv), filename: "provision.csv" }, null);
    const [tx] = await sql`select id from bank_transactions`;
    await bank.allocate("test-user", { kind: "document", transactionId: tx!.id, documentId: id, amount: -provision.open });
    // Offen bleibt nur die übernommene Gutschrift an den Kunden aus dem Test davor
    expect((await bank.openItems()).map((i) => i.number)).toEqual(["GS-2025-0005"]);
    const figures = await import("../umsatzsteuer/vat-figures.ts");
    expect(await figures.computeVatFigures({ year: 2026, month: 1 })).toMatchObject({ kz66: 0, kz81: 0, tax81: 0, kz86: 0, tax86: 0 });
    const reports = await import("../auswertungen/reports.ts");
    expect((await reports.euerForYear(2026)).totalAusgaben).toBe(provision.open);
    const abgleich = await import("../auswertungen/abgleich.ts");
    expect(abgleich.abweichungen((await abgleich.abgleichJahr(2026, "2026-11-30")).zeilen)).toEqual([]);
  });
});

/*
 * Dieselben Gründe gelten für Lexoffice: Offene Gutschriften und Einnahmebelege standen bisher ebenfalls nicht in der Liste.
 * Bei GmbH und UG erkennt Haben Steuern vom Einkommen dort am Namen der Kategorie, wie im Abgleich.
 */
describe.skipIf(!testDatabaseUrl).each([
  ["SKR03", "soll", "einzelunternehmen"],
  ["SKR04", "ist", "ug"],
] as const)("Offene Posten aus Lexoffice nach Art, %s, %s, %s (Postgres)", (kontenrahmen, versteuerung, rechtsform) => {
  let sql: postgres.Sql;
  let legacy: typeof import("./legacy-open.ts");

  async function lexBeleg(type: string, direction: "einnahme" | "ausgabe", number: string, gross: number, category = "") {
    await sql`insert into lexoffice_vouchers (source, lexoffice_id, import_id, type, direction, number, date, due_date, status, contact_name, net, tax, gross, taxes, categories, payment, raw)
      values ('lexoffice', ${crypto.randomUUID()}, (select id from lexoffice_imports limit 1), ${type}, ${direction}, ${number}, '2025-12-15', '2025-12-29', 'open',
        'Kontor Hansen', ${gross}, 0, ${gross}, ${JSON.stringify([{ rate: 0, net: gross, tax: 0 }])}::jsonb,
        ${JSON.stringify(category ? [{ categoryId: "k", name: category, rate: 0, net: gross, tax: 0 }] : [])}::jsonb,
        ${JSON.stringify({ status: "open", openAmount: gross, paidDate: null, items: [] })}::jsonb, '{}'::jsonb)`;
  }

  beforeAll(async () => {
    sql = await setupTestDb();
    legacy = await import("./legacy-open.ts");
    await leeren(sql)`truncate lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', ${kontenrahmen}, ${versteuerung}, ${rechtsform})`;
    await sql`insert into lexoffice_imports (source, status, progress) values ('lexoffice', 'fertig', '{}')`;
    await lexBeleg("salescreditnote", "einnahme", "GS-L-1", -11_900);
    await lexBeleg("purchasecreditnote", "ausgabe", "GS-L-2", -5_000);
    await lexBeleg("salesinvoice", "einnahme", "E-L-3", 20_000);
    await lexBeleg("purchaseinvoice", "ausgabe", "KSt-2024", 150_000, "Körperschaftsteuer");
    await lexBeleg("purchaseinvoice", "ausgabe", "DL-2025", 80_000, "Darlehen Tilgung");
    await lexBeleg("purchaseinvoice", "ausgabe", "GewSt-2024", 32_000, "Gewerbesteuer");
    await lexBeleg("purchaseinvoice", "ausgabe", "ESt-2024", 64_900, "Einkommensteuer");
    await lexBeleg("purchaseinvoice", "ausgabe", "LSt-2025", 41_000, "Lohn- und Kirchensteuer");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("zeigt Gutschriften und Einnahmebelege; die Gutschrift an einen Kunden ist eine Verbindlichkeit, die vom Lieferanten eine Forderung", async () => {
    const items = await legacy.openLegacyItems("2025-12-31");
    expect(
      items.filter((i) => !["KSt-2024", "DL-2025", "GewSt-2024", "ESt-2024", "LSt-2025"].includes(i.number)).map((i) => [i.number, i.claim, i.open, i.blocker]),
    ).toEqual([
      ["E-L-3", "receivable", 20_000, expect.stringMatching(/^Einnahmebeleg – /)],
      // Übernehmbar als Korrektur bzw. wie ein Eingangsbeleg (legacy-open-gutschrift.test.ts); hier fehlt nur die Datei
      ["GS-L-1", "payable", 11_900, "keine Datei aus Lexoffice"],
      ["GS-L-2", "receivable", 5_000, "keine Datei aus Lexoffice"],
    ]);
  });

  it("sperrt Körperschaftsteuer nur bei GmbH und UG, am Namen der Kategorie", async () => {
    const item = (await legacy.openLegacyItems("2025-12-31")).find((i) => i.number === "KSt-2024")!;
    if (rechtsform === "ug") expect(item.blocker).toMatch(/^Steuern vom Einkommen – kein offener Posten/);
    else expect(item.blocker).toBe("keine Datei aus Lexoffice");
  });

  it("nennt bei der Tilgung eines Darlehens in GmbH und UG das Darlehen im Bankabgleich, nicht nur das Stammkapital", async () => {
    const item = (await legacy.openLegacyItems("2025-12-31")).find((i) => i.number === "DL-2025")!;
    if (rechtsform === "ug") expect(item.blocker).toMatch(/Darlehen – kein offener Posten; .*„Darlehen“/);
    else expect(item.blocker).toBe("keine Datei aus Lexoffice");
  });

  it("sperrt Gewerbesteuer und im Einzelunternehmen die Einkommensteuer am Namen der Kategorie", async () => {
    const items = await legacy.openLegacyItems("2025-12-31");
    const blocker = (number: string) => items.find((i) => i.number === number)!.blocker;
    if (rechtsform === "ug") {
      expect(blocker("GewSt-2024")).toMatch(/^Steuern vom Einkommen – kein offener Posten/);
      // Einkommensteuer des Gesellschafters, von der Gesellschaft gezahlt
      expect(blocker("ESt-2024")).toMatch(/^Gesellschafter – kein offener Posten/);
    } else {
      expect(blocker("GewSt-2024")).toMatch(
        /^Gewerbesteuer oder nicht abziehbare Nebenleistung zu Steuern – keine Betriebsausgabe, kein offener Posten; .*„Steuerzahlung“/,
      );
      expect(blocker("ESt-2024")).toMatch(/^Einkommensteuer – privat, kein offener Posten; .*„Steuerzahlung“/);
      // Lohn- und Kirchensteuer der Angestellten ist Betriebsausgabe
      expect(blocker("LSt-2025")).toBe("keine Datei aus Lexoffice");
    }
  });
});
