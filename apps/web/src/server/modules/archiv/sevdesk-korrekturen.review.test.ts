import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Review #3629: Belege früherer Abrufe tragen bei creditDebit C die Richtung „einnahme“ (sevdesk-richtung.ts, #472); die
 * Zeile bleibt so. Zahlungen ohne Bankumsatz und Korrekturen brauchen trotzdem die Richtung des Geldes einer Ausgabe.
 */
describe.skipIf(!testDatabaseUrl)("Review #3629: Zahlungsverlauf bei Belegen früherer Abrufe (Postgres)", () => {
  let sql: postgres.Sql;
  let archive: typeof import("./umzug-abgleich.ts") & typeof import("./umzug-belege.ts");
  let payments: typeof import("./sevdesk-payments.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    archive = { ...(await import("./umzug-abgleich.ts")), ...(await import("./umzug-belege.ts")) };
    payments = await import("./sevdesk-payments.ts");
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
      'DE123456789', 'BY', 'DE89370400440532013000', 'ist', 'SKR03')`;
    const [imp] = await sql`insert into lexoffice_imports (source, status, progress) values ('sevdesk', 'fertig', '{}') returning id`;
    const balanced = { status: "balanced", openAmount: 0, paidDate: "2025-07-31", items: [] };
    // Beleg eines früheren Abrufs: Ausgabe (C), gespeichert als Einnahme mit positivem Brutto
    await sql`insert into lexoffice_vouchers
      (lexoffice_id, source, import_id, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, payment, raw)
      values ('voucher/9101', 'sevdesk', ${imp!.id}, 'salesinvoice', 'einnahme', 'B-1', '2025-06-03', 'paid', 'Lieferant', 26713, 5076, 31789,
      '[{"rate":1900,"net":26713,"tax":5076}]', '[]', ${JSON.stringify(balanced)}::jsonb,
      '{"id":"9101","objectName":"Voucher","creditDebit":"C","status":"1000","paidAmount":317.88,"payDate":"2025-07-31T00:00:00+02:00"}')`;
    const client = {
      async *checkAccountTransactionLogs() {
        yield {
          id: "8101",
          objectName: "CheckAccountTransactionLog",
          create: "2025-09-19T21:53:20+02:00",
          checkAccountTransaction: { id: "t8101", objectName: "CheckAccountTransaction", valueDate: "2025-07-31T00:00:00+02:00", deletedAt: null },
          amountPaid: -317.88,
          bookingDate: "2025-07-31T00:00:00+02:00",
          object: { id: "9101", objectName: "Voucher" },
        };
      },
      async *checkAccounts() {},
      async *accountingCorrections() {
        yield {
          id: "7001",
          objectName: "AccountingCorrection",
          create: "2025-09-19T21:53:21+02:00",
          object: { id: "9101", objectName: "Voucher" },
          ammount: "0.01",
          correctionType: "O",
        };
      },
      async *statusLogs() {},
    } as unknown as Parameters<typeof payments.importSevdeskPayments>[2];
    const progress = { failed: [] } as unknown as Parameters<typeof payments.importSevdeskPayments>[3];
    await payments.importSevdeskPayments("test", imp!.id as string, client, progress, new AbortController().signal);
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("Sonstiges (O) an einer Ausgabe eines früheren Abrufs: Vorzeichen der Ausgabe, Beleg ausgeglichen", async () => {
    const rows = await sql`select external_id, amount from legacy_voucher_payments order by external_id`;
    expect(rows.map((r) => [r.external_id, Number(r.amount)])).toEqual([
      ["8101", -31788],
      ["correction/7001", -1],
    ]);
    const [{ id }] = (await sql`select id from lexoffice_vouchers where lexoffice_id = 'voucher/9101'`) as unknown as [{ id: string }];
    expect((await archive.legacyVoucherDetail(id))!.voucher.paymentHistoryIssue).toBeNull();
  });
});
