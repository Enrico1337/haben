import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import correctionFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/accounting-correction.json" with { type: "json" };
import statusFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/statusverlauf.json" with { type: "json" };
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { sevdeskFakeFetch } from "./test-sevdesk-api.ts";

/*
 * #3629: Korrekturen (AccountingCorrection) und Statusverlauf (InvoiceLog, VoucherLog) beim Abruf aus sevDesk.
 * Belege 9101 (Sonstiges, 1 Cent), 9102 (Kosten des Geldverkehrs) und 9105 (Zahlung ohne Bankumsatz) wie am echten Konto;
 * die Rechnungen 9401 bis 9404 mit Skonto, Mahngebühr, Teilzahlung und Kursschwankung sind erfunden (am Konto nicht vorhanden).
 */
describe.skipIf(!testDatabaseUrl)("sevDesk-Korrekturen und Zahlungsverlauf (Postgres)", () => {
  let sql: postgres.Sql;
  let archive: typeof import("./umzug-abgleich.ts") & typeof import("./umzug-belege.ts");
  let legacy: typeof import("./legacy-open.ts");
  let sevdesk: typeof import("./sevdesk.ts");
  const calls: string[] = [];

  const ref = (id: string, objectName: string) => ({ id, objectName });
  const voucher = (id: string, fields: Record<string, unknown>) => ({
    id,
    objectName: "Voucher",
    voucherType: "VOU",
    creditDebit: "C",
    taxType: "default",
    currency: "EUR",
    supplierName: "Lieferant",
    create: "2023-01-01T00:00:00+01:00",
    ...fields,
  });
  const invoice = (id: string, fields: Record<string, unknown>) => ({
    id,
    objectName: "Invoice",
    invoiceNumber: `RE-${id}`,
    invoiceDate: "2026-03-20T00:00:00+01:00",
    status: "1000",
    currency: "EUR",
    sumNet: "100",
    sumTax: "19",
    sumGross: "119",
    taxType: "default",
    invoiceType: "RE",
    contact: ref("1", "Contact"),
    create: "2026-03-20T10:00:00+01:00",
    ...fields,
  });
  // CheckAccountTransactionLog mit eingebettetem Umsatz, Aufbau wie test-fixtures/…/check-account-transaction-log.json
  const bank = (id: string, object: ReturnType<typeof ref>, amount: number, date: string, create: string) => ({
    id,
    objectName: "CheckAccountTransactionLog",
    create,
    checkAccountTransaction: {
      id: `t${id}`,
      objectName: "CheckAccountTransaction",
      valueDate: `${date}T00:00:00+01:00`,
      amount: String(amount),
      checkAccount: ref("501", "CheckAccount"),
      status: "400",
      deletedAt: null,
    },
    fromStatus: "100",
    toStatus: "400",
    amountPaid: amount,
    bookingDate: `${date}T00:00:00+01:00`,
    object,
  });
  const correction = (id: string, object: ReturnType<typeof ref>, type: string, ammount: string, create: string) => ({
    id,
    objectName: "AccountingCorrection",
    create,
    object,
    ammount,
    correctionType: type,
    enshrined: null,
  });

  const vouchers = [
    voucher("9101", {
      voucherDate: "2025-06-03T00:00:00+02:00",
      status: "1000",
      sumNet: "267.13",
      sumTax: "50.76",
      sumGross: "317.89",
      paidAmount: 317.88,
      payDate: "2025-07-31T00:00:00+02:00",
    }),
    voucher("9102", {
      voucherDate: "2023-12-01T00:00:00+01:00",
      status: "1000",
      sumNet: "8.04",
      sumTax: "1.53",
      sumGross: "9.57",
      paidAmount: 9.57,
      payDate: "2023-12-05T00:00:00+01:00",
    }),
    voucher("9105", {
      voucherDate: "2023-06-01T00:00:00+02:00",
      status: "1000",
      sumNet: "32",
      sumTax: "6.08",
      sumGross: "38.08",
      paidAmount: 38.08,
      payDate: "2023-06-12T00:00:00+02:00",
    }),
  ];
  const invoices = [
    invoice("9401", { paidAmount: 116.62, payDate: "2026-04-02T00:00:00+02:00" }),
    invoice("9402", { paidAmount: 124, payDate: "2026-04-02T00:00:00+02:00" }),
    invoice("9403", { status: "750", paidAmount: 50, payDate: "2026-04-02T00:00:00+02:00" }),
    invoice("9404", { paidAmount: 122.57, payDate: "2026-04-02T00:00:00+02:00" }),
    invoice("9405", { status: "200", paidAmount: 0, payDate: null }),
    invoice("9406", { invoiceDate: "2025-12-20T00:00:00+01:00", paidAmount: 116.62, payDate: "2026-01-05T00:00:00+01:00" }),
  ];
  const bankLogs = [
    bank("8101", ref("9101", "Voucher"), -317.88, "2025-07-31", "2025-09-19T21:53:20+02:00"),
    bank("8102", ref("9102", "Voucher"), -11.3, "2023-12-05", "2024-02-09T17:30:26+01:00"),
    bank("8103", ref("9102", "Voucher"), 1.73, "2024-01-15", "2024-02-09T17:30:26+01:00"),
    bank("8401", ref("9401", "Invoice"), 116.62, "2026-04-02", "2026-04-03T09:00:00+02:00"),
    bank("8402", ref("9402", "Invoice"), 124, "2026-04-02", "2026-04-03T09:00:00+02:00"),
    bank("8403", ref("9403", "Invoice"), 50, "2026-04-02", "2026-04-03T09:00:00+02:00"),
    bank("8404", ref("9404", "Invoice"), 122.57, "2026-04-02", "2026-04-03T09:00:00+02:00"),
    // Erst nach dem Abruf der Archivkopie zugeordnet (Eintrag in der Zukunft des Testlaufs)
    bank("8406", ref("9406", "Invoice"), 116.62, "2026-01-05", "2026-01-06T09:00:00+01:00"),
    bank("8405", ref("9405", "Invoice"), 119, "2026-05-02", "2099-01-01T00:00:00+01:00"),
  ];
  const corrections = [
    ...correctionFixture.objects,
    correction("7401", ref("9401", "Invoice"), "CB", "2.38", "2026-04-03T09:00:01+02:00"),
    correction("7402", ref("9402", "Invoice"), "OF", "5", "2026-04-03T09:00:01+02:00"),
    correction("7403", ref("9403", "Invoice"), "N", "69", "2026-04-03T09:00:01+02:00"),
    correction("7404", ref("9404", "Invoice"), "CF", "3.57", "2026-04-03T09:00:01+02:00"),
    correction("7406", ref("9406", "Invoice"), "CB", "2.38", "2026-01-06T09:00:01+01:00"),
  ];

  beforeAll(async () => {
    sql = await setupTestDb();
    archive = { ...(await import("./umzug-abgleich.ts")), ...(await import("./umzug-belege.ts")) };
    legacy = await import("./legacy-open.ts");
    sevdesk = await import("./sevdesk.ts");
    const importPkg = await import("@haben/import");
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
      'DE123456789', 'BY', 'DE89370400440532013000', 'ist', 'SKR03')`;
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new importPkg.SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep: async () => {},
          fetch: sevdeskFakeFetch(({ path, method, list }) => {
            calls.push(`${method} ${path}`);
            if (/^\/Invoice\/94\d\d\/getPositions$/.test(path)) return list([{ id: 1, taxRate: "19", sumNet: "100", sumTax: "19" }]);
            switch (path) {
              case "/Contact":
                return list([{ id: "1", name: "Kunde GmbH", customerNumber: "1001" }]);
              case "/Invoice":
                return list(invoices);
              case "/Voucher":
                return list(vouchers);
              case "/CheckAccount":
                return list([{ id: "501", name: "Geschäftskonto", currency: "EUR" }]);
              case "/CheckAccountTransactionLog":
                return list(bankLogs);
              case "/AccountingCorrection":
                return list(corrections);
              case "/InvoiceLog":
                return list(statusFixture.InvoiceLog.objects);
              case "/VoucherLog":
                return list(statusFixture.VoucherLog.objects);
              case "/CreditNoteLog":
                return list(statusFixture.CreditNoteLog.objects);
            }
          }),
        }),
    );
    await sevdesk.saveSevdeskKey("test-user", "0123456789abcdef0123456789abcdef");
    await sevdesk.startSevdeskImport("test-user", { wait: true });
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  const idOf = async (lexofficeId: string) => (await sql`select id from lexoffice_vouchers where lexoffice_id = ${lexofficeId}`)[0]!.id as string;
  const rows = (lexofficeId: string) => sql`select p.external_id, p.account_name, p.date::text as date, p.amount from legacy_voucher_payments p
    join lexoffice_vouchers v on v.id = p.voucher_id where v.lexoffice_id = ${lexofficeId} order by p.date, p.external_id`;
  const detail = async (lexofficeId: string) => (await archive.legacyVoucherDetail(await idOf(lexofficeId)))!.voucher;

  it("ruft Korrekturen und Statusverläufe nur lesend ab", async () => {
    expect((await sevdesk.latestSevdeskImport())!.progress.failed).toEqual([]);
    expect(calls).toEqual(expect.arrayContaining(["GET /AccountingCorrection", "GET /InvoiceLog", "GET /VoucherLog", "GET /CreditNoteLog"]));
    expect(calls.filter((c) => !c.startsWith("GET "))).toEqual([]);
  });

  it("Sonstiges (O): der fehlende Cent gleicht den Beleg am Tag der Zahlung aus, ohne Sperre", async () => {
    expect(await rows("voucher/9101")).toEqual([
      { external_id: "8101", account_name: "Geschäftskonto", date: "2025-07-31", amount: -31788 },
      { external_id: "correction/7001", account_name: "Korrektur: Sonstiges", date: "2025-07-31", amount: -1 },
    ]);
    const v = await detail("voucher/9101");
    expect(v.paymentHistoryIssue).toBeNull();
    expect(v.payment!.items).toMatchObject([
      { type: "partPaymentFinancialTransaction", amount: -31788 },
      { type: "paymentDifference", amount: -1, account: "Korrektur: Sonstiges" },
    ]);
  });

  it("Zahlung ohne Bankumsatz aus dem Statusverlauf, eine Zahlung in Statusverlauf und Bankzuordnung zählt einmal", async () => {
    expect(await rows("voucher/9105")).toEqual([{ external_id: "voucherlog/6106", account_name: "ohne Bankumsatz", date: "2023-06-12", amount: -3808 }]);
    expect((await detail("voucher/9105")).paymentHistoryIssue).toBeNull();
  });

  it("Kosten des Geldverkehrs (MTC): aus der Korrektur nichts, der Gebührenbeleg zählt allein", async () => {
    expect((await rows("voucher/9102")).map((r) => r.external_id)).toEqual(["8102", "8103"]);
  });

  it("Teilzahlung (N): der Rest bleibt offen", async () => {
    expect((await rows("invoice/9403")).map((r) => r.external_id)).toEqual(["8403"]);
    const id = await idOf("invoice/9403");
    expect((await legacy.openLegacyItems("2026-04-30")).find((i) => i.id === id)).toMatchObject({ open: 6900 });
    expect((await detail("invoice/9403")).paymentHistoryIssue).toBeNull();
  });

  it("Skonto, Mahngebühr und Kursschwankung gleichen den Beleg aus", async () => {
    expect(await rows("invoice/9401")).toMatchObject([
      { external_id: "8401" },
      { external_id: "correction/7401", account_name: "Korrektur: Skonto", amount: 238 },
    ]);
    expect(await rows("invoice/9402")).toMatchObject([
      { external_id: "8402" },
      { external_id: "correction/7402", account_name: "Korrektur: Mahngebühr", amount: -500 },
    ]);
    expect(await rows("invoice/9404")).toMatchObject([
      { external_id: "8404" },
      { external_id: "correction/7404", account_name: "Korrektur: Kursschwankung", amount: -357 },
    ]);
    for (const id of ["invoice/9401", "invoice/9402", "invoice/9404"]) expect((await detail(id)).paymentHistoryIssue).toBeNull();
    const open = await legacy.openLegacyItems("2026-03-31");
    for (const id of ["invoice/9401", "invoice/9402", "invoice/9404"]) {
      const voucherId = await idOf(id);
      expect(open.find((i) => i.id === voucherId)).toMatchObject({ open: 11900 });
    }
  });

  // #2645 (Teil): Die Zahlung liegt vor, zählt aber erst, wenn ein neuerer Stand des Belegs sie erklärt
  it("hält die spätere Zahlung eines bei Abruf offenen Belegs fest, ohne sie schon zu zählen", async () => {
    expect((await rows("invoice/9405")).map((r) => r.external_id)).toEqual(["8405"]);
    const id = await idOf("invoice/9405");
    const item = (await legacy.openLegacyItems("2026-06-30")).find((i) => i.id === id)!;
    expect(item).toMatchObject({ open: 11900 });
    expect(item.blocker ?? "").not.toMatch(/Zahlungshistorie/);
  });

  describe.each(["SKR03", "SKR04"])("Umsatzsteuer bei %s", (kontenrahmen) => {
    const month = async (versteuerung: "ist" | "soll", m: string) => {
      await sql`update company set versteuerung = ${versteuerung}, kontenrahmen = ${kontenrahmen} where id = 1`;
      const year = (await archive.reconciliation()).years.find((y) => y.year === 2026)!;
      expect(year.vatIssue).toBeNull();
      return year.vat.find((v) => v.month === m);
    };

    // 9401: 116,62 gezahlt, 2,38 Skonto. 9402: 124 gezahlt, davon 5 Mahngebühr. 9403: 50 von 119. 9404: 122,57, davon 3,57 Kursgewinn.
    it("Ist: Skonto mindert, Mahngebühr und Kursschwankung zählen nicht als Entgelt", async () => {
      expect(await month("ist", "2026-04")).toMatchObject({ kz81: 9800 + 10000 + 4202 + 10000, tax81: 1862 + 1900 + 798 + 1900 });
    });

    it("Soll: Rechnungen im März, Skonto mindert im April", async () => {
      expect(await month("soll", "2026-03")).toMatchObject({ kz81: 50000, tax81: 9500 });
      expect(await month("soll", "2026-04")).toMatchObject({ kz81: -200, tax81: -38 });
    });

    // 9406: Rechnung vom Dezember 2025, Skonto bei Zahlung im Januar 2026
    it("Skonto im Folgejahr berichtigt die Steuer im Januar (Soll) bzw. zählt nur die Zahlung (Ist)", async () => {
      expect(await month("soll", "2026-01")).toMatchObject({ kz81: -200, tax81: -38 });
      expect(await month("ist", "2026-01")).toMatchObject({ kz81: 9800, tax81: 1862 });
    });
  });

  const sevVoucher = (items: { type: string; date: string; amount: number }[], gross = 11_952) => ({
    source: "sevdesk" as const,
    gross,
    status: "paid",
    payment: { status: "balanced", openAmount: 0, paidDate: "2025-04-02", items, history: "sevdesk" as const },
  });

  describe("legacyPayments mit sevDesk-Korrekturen", () => {
    let legacyPayments: typeof import("./umzug-umsatzsteuer.ts").legacyPayments;
    let legacyReductions: typeof import("./umzug-umsatzsteuer.ts").legacyReductions;
    beforeAll(async () => {
      ({ legacyPayments, legacyReductions } = await import("./umzug-umsatzsteuer.ts"));
    });

    it("verrechnet eine Kursschwankung mit der Zahlung desselben Tages, damit die Steuer nicht einzeln gerundet wird", () => {
      const v = sevVoucher([
        { type: "partPaymentFinancialTransaction", date: "2025-04-02", amount: 11_786 },
        { type: "exchangeRateDifference", date: "2025-04-02", amount: 166 },
      ]);
      expect(legacyPayments(v)).toEqual([{ date: "2025-04-02", amount: 11_952 }]);
    });

    it("zieht eine Mahngebühr von der Zahlung ab", () => {
      const v = sevVoucher(
        [
          { type: "partPaymentFinancialTransaction", date: "2025-04-02", amount: 12_400 },
          { type: "dunningFee", date: "2025-04-02", amount: -500 },
        ],
        11_900,
      );
      expect(legacyPayments(v)).toEqual([{ date: "2025-04-02", amount: 11_900 }]);
    });

    it("Skonto ist keine Zahlung, aber eine Minderung mit dem Vorzeichen des Belegs", () => {
      const v = sevVoucher(
        [
          { type: "partPaymentFinancialTransaction", date: "2025-04-02", amount: -11_662 },
          { type: "cashDiscount", date: "2025-04-02", amount: -238 },
        ],
        11_900,
      );
      expect(legacyPayments(v)).toEqual([{ date: "2025-04-02", amount: 11_662 }]);
      expect(legacyReductions(v)).toEqual([{ date: "2025-04-02", amount: 238 }]);
    });
  });
});
