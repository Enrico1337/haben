import { readFile } from "node:fs/promises";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DOMAIN, KEY, mockPapierkram } from "../../../test-fixtures/papierkram.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const ACTOR = "papierkram-test";
const login = { domain: DOMAIN, apiKey: KEY };
const eInvoiceFixture = new URL("../../../../../../packages/dokumente/test-fixtures/e-rechnung/rechnung-19-xr-ubl.xml", import.meta.url);
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe.skipIf(!testDatabaseUrl)("Papierkram-Umzug: Zugang, Kontakte und Rechnungen (Postgres)", () => {
  let sql: postgres.Sql;
  let papierkram: typeof import("./papierkram.ts");
  beforeAll(async () => {
    sql = await setupTestDb();
    papierkram = await import("./papierkram.ts");
  }, 30_000);
  afterAll(async () => sql?.end());

  beforeEach(async () => {
    await leeren(sql)`truncate papierkram_connection, lexoffice_imports, contacts cascade`;
  });

  it("prüft den API-Zugang vor dem Speichern und schützt den Token im Audit", async () => {
    const denied = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, { status: 401 }));
    await expect(papierkram.savePapierkramKey(ACTOR, login, denied)).rejects.toThrow("HTTP 401");
    expect(await papierkram.papierkramConnectionStatus()).toBeNull();

    await expect(papierkram.savePapierkramKey(ACTOR, login, mockPapierkram())).resolves.toEqual({ domain: DOMAIN });
    expect(await papierkram.papierkramConnectionStatus()).toMatchObject({ domain: DOMAIN, createdAt: expect.any(Date) });
    const [secret] = await sql`select ciphertext from papierkram_connection`;
    expect(Buffer.from(secret!.ciphertext).toString("utf8")).not.toContain(KEY);
    expect(await sql`select distinct actor, new_value ? 'ciphertext' as has_key from audit_log where table_name = 'papierkram_connection'`).toEqual([
      { actor: ACTOR, has_key: false },
    ]);
    await expect(sql`truncate papierkram_connection`).rejects.toThrow();
    await papierkram.removePapierkramKey(ACTOR);
    expect(await papierkram.papierkramConnectionStatus()).toBeNull();
  });

  it("übernimmt Kontakte und festgeschriebene Rechnungen samt PDF bei Wiederholung nur einmal", async () => {
    const fetch = mockPapierkram();
    await papierkram.savePapierkramKey(ACTOR, login, fetch);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch });
    expect(await papierkram.latestPapierkramImport()).toMatchObject({ status: "fertig", progress: { contacts: 2, failed: [] } });
    expect(
      await sql`select papierkram_id, kundennummer, lieferantennummer, land, is_customer, is_supplier, archived_at is not null as archiviert
      from contacts order by papierkram_id`,
    ).toEqual([
      { papierkram_id: "testfirma/11", kundennummer: "K-16", lieferantennummer: null, land: "DE", is_customer: true, is_supplier: false, archiviert: false },
      { papierkram_id: "testfirma/12", kundennummer: null, lieferantennummer: "L-9", land: "AT", is_customer: false, is_supplier: true, archiviert: true },
    ]);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch });
    expect(await papierkram.latestPapierkramImport()).toMatchObject({ status: "fertig", progress: { contacts: 0, failed: [] } });
    expect(
      await sql`select p.name, p.email, p.funktion from contact_persons p join contacts c on c.id=p.contact_id
      where c.papierkram_id = 'testfirma/11'`,
    ).toEqual([{ name: "Helene Beispiel", email: "helene@example.org", funktion: "Einkauf" }]);
    expect(await sql`select count(*)::int as anzahl from contacts`).toEqual([{ anzahl: 2 }]);
    expect(
      await sql`select v.lexoffice_id, v.number, v.gross, v.status, c.papierkram_id, v.payment->>'paidDate' as ausgeglichen
      from lexoffice_vouchers v join contacts c on c.id=v.contact_id where v.source='papierkram'`,
    ).toEqual([
      {
        lexoffice_id: "papierkram/testfirma/invoice/41",
        number: "RE-PK-1",
        gross: 11900,
        status: "paid",
        papierkram_id: "testfirma/11",
        ausgeglichen: "2025-11-12",
      },
    ]);
    expect(await sql`select count(*)::int as anzahl from lexoffice_voucher_files`).toEqual([{ anzahl: 1 }]);
    expect(await sql`select count(*)::int as anzahl from legacy_voucher_payments where source='papierkram'`).toEqual([{ anzahl: 0 }]);
    const { paymentHistoryIssue, settledOn } = await import("../auswertungen/index.ts");
    const [voucher] = await sql`select source, gross, status, payment from lexoffice_vouchers where source='papierkram'`;
    expect(paymentHistoryIssue({ source: "papierkram", gross: 11900, status: "paid", payment: voucher!.payment })).toContain("keine Einzelzahlungen");
    expect(settledOn({ source: "papierkram", gross: 11900, status: "paid", payment: voucher!.payment })).toBe("2025-11-12");
    expect(fetch.mock.calls.filter(([url]) => String(url).endsWith("/41/pdf"))).toHaveLength(1);
    expect(await sql`select count(*)::int as anzahl from journal_entries`).toEqual([{ anzahl: 0 }]);
    const { openLegacyItems } = await import("./legacy-open.ts");
    expect(await openLegacyItems("2025-11-11")).toEqual(
      expect.arrayContaining([expect.objectContaining({ number: "RE-PK-1", openKnown: false, blocker: expect.stringContaining("keine Einzelzahlungen") })]),
    );
    expect((await openLegacyItems("2025-11-12")).some(({ number }) => number === "RE-PK-1")).toBe(false);
    const { reconciliation } = await import("./umzug-abgleich.ts");
    const year = (await reconciliation()).years.find((item) => item.year === 2025);
    expect(year).toMatchObject({
      einnahmen: { gross: 11900 },
      vat: [],
      vatIssue: expect.stringContaining("Papierkram"),
      checks: expect.arrayContaining([expect.objectContaining({ ok: false, label: "Papierkram-Steuerdaten abgeglichen" })]),
    });
  });

  it("trennt Jahres-ZIP und API-Abruf und lässt Kontakte, Angebote und Bankumsätze vollständig", async () => {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${ACTOR}, true)`;
      const [zip] = await tx`insert into lexoffice_imports (source, status, progress) values ('papierkram-export', 'fertig', '{}') returning id`;
      await tx`insert into lexoffice_vouchers (import_id, source, lexoffice_id, type, direction, number, date, status, net, tax, gross, taxes, categories, raw)
        values (${zip!.id}, 'papierkram-export', 'papierkram-export/invoice/2024-1', 'invoice', 'einnahme', '2024-1',
        '2024-12-31', 'open', 10000, 1900, 11900, '[]', '[]', '{}')`;
    });
    const fetch = mockPapierkram(false, "RE-PK-1", true);
    await papierkram.savePapierkramKey(ACTOR, login, fetch);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch, belegeAbJahr: 2025 });
    expect(await papierkram.latestPapierkramImport()).toMatchObject({ status: "fertig", progress: { papierkramAbruf: { belegeAbJahr: 2025 } } });
    const requests = fetch.mock.calls.map(([url]) => new URL(String(url)));
    expect(requests.filter((url) => url.searchParams.has("document_date_range_start")).map((url) => url.pathname)).toEqual([
      "/api/v1/income/invoices",
      "/api/v1/expense/vouchers",
    ]);
    expect(requests.filter((url) => url.searchParams.get("document_date_range_start") === "2025-01-01")).toHaveLength(2);
    expect(requests.map((url) => url.pathname)).toEqual(
      expect.arrayContaining(["/api/v1/contact/companies", "/api/v1/contact/companies/11/persons", "/api/v1/income/estimates", "/api/v1/banking/transactions"]),
    );
    const { reconciliation } = await import("./umzug-abgleich.ts");
    const { years } = await reconciliation();
    expect(years.find(({ year }) => year === 2024)).toMatchObject({ belegzahl: 1, einnahmen: { gross: 11900 } });
    expect(years.find(({ year }) => year === 2025)).toMatchObject({ belegzahl: 2, einnahmen: { gross: 11900 } });
    for (const year of years) {
      expect(year.checks.map((check) => check.label)).not.toContain("Papierkram-Importwege abgeglichen");
    }
  });

  it("speichert die erste Restmenge im laufenden Abruf und meldet das 429-Kontingent auch bei null", async () => {
    const apiFetch = mockPapierkram();
    const requested = deferred();
    const allowed = deferred();
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (path === "/api/v1/contact/companies/11/persons") {
        requested.resolve();
        await allowed.promise;
      }
      if (path === "/api/v1/income/invoices/41/pdf") {
        return new Response(null, { status: 429, headers: { "X-Remaining-Quota": "0" } });
      }
      const response = await apiFetch(input, init);
      if (path === "/api/v1/contact/companies") response.headers.set("X-Remaining-Quota", "12");
      return response;
    });
    await papierkram.savePapierkramKey(ACTOR, login, fetch);
    const job = papierkram.startPapierkramImport(ACTOR, { wait: true, fetch, belegeAbJahr: 2025 });
    try {
      await Promise.race([
        requested.promise,
        job.then(() => {
          throw new Error("Ansprechpartner wurden nicht abgerufen");
        }),
      ]);
      expect(await papierkram.latestPapierkramImport()).toMatchObject({ status: "laeuft", progress: { papierkramAbruf: { remainingQuota: 12 } } });
    } finally {
      allowed.resolve();
      await job;
    }
    expect(await papierkram.latestPapierkramImport()).toMatchObject({
      status: "fehler",
      error: expect.stringContaining("API-Restkontingent: 0"),
      progress: { papierkramAbruf: { belegeAbJahr: 2025, remainingQuota: 0 } },
    });
  });

  it("holt ein zunächst fehlendes Rechnungs-PDF am selben Archivbeleg nach", async () => {
    const missing = mockPapierkram(true);
    await papierkram.savePapierkramKey(ACTOR, login, missing);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch: missing });
    const [before] = await sql`select id, raw from lexoffice_vouchers where source = 'papierkram'`;
    expect(await sql`select state from legacy_file_states where voucher_id = ${before!.id}`).toEqual([{ state: "abruf_fehlgeschlagen" }]);
    expect(await sql`select count(*)::int as anzahl from lexoffice_voucher_files`).toEqual([{ anzahl: 0 }]);

    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch: mockPapierkram() });
    expect(await sql`select id, raw from lexoffice_vouchers where source = 'papierkram'`).toEqual([before]);
    expect(await sql`select voucher_id, role from lexoffice_voucher_files`).toEqual([{ voucher_id: before!.id, role: "pdf" }]);
    expect(await sql`select state from legacy_file_states where voucher_id = ${before!.id} order by created_at`).toEqual([
      { state: "abruf_fehlgeschlagen" },
      { state: "nachgeladen" },
    ]);
  });

  it("archiviert beide Papierkram-Bankzustände mit Konto und Originalwert und lässt den Bankabgleich unverändert", async () => {
    const fetch = mockPapierkram();
    await papierkram.savePapierkramKey(ACTOR, login, fetch);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch });
    expect(await papierkram.latestPapierkramImport()).toMatchObject({
      status: "fertig",
      progress: { papierkramBank: { imported: 2, known: 0, accounts: 1 }, failed: [] },
    });
    expect(
      await sql`select status, date::text, value_date::text, amount, account_iban, account_id, raw->'saldo' as saldo
      from legacy_bank_transactions where source='papierkram' order by date`,
    ).toEqual([
      {
        status: "imported",
        date: "2025-11-10",
        value_date: "2025-11-09",
        amount: -392,
        account_iban: "DE89370400440532013000",
        account_id: "papierkram/testfirma/account/51",
        saldo: null,
      },
      {
        status: "cleared",
        date: "2025-11-24",
        value_date: "2025-11-24",
        amount: 129361,
        account_iban: "DE89370400440532013000",
        account_id: "papierkram/testfirma/account/51",
        saldo: { value: 10346 },
      },
    ]);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch });
    expect(await papierkram.latestPapierkramImport()).toMatchObject({
      status: "fertig",
      progress: { papierkramBank: { imported: 0, known: 2, accounts: 1 }, failed: [] },
    });
    expect(await sql`select count(*)::int as anzahl from bank_transactions`).toEqual([{ anzahl: 0 }]);
    expect(await sql`select count(*)::int as anzahl from journal_entries`).toEqual([{ anzahl: 0 }]);
    const { legacyBankFile } = await import("./export-legacy-bank.ts");
    const file = await legacyBankFile(2025);
    expect(file?.path).toBe("lexoffice/bankumsaetze.csv");
    const csv = file?.content instanceof Uint8Array ? new TextDecoder().decode(file.content) : "";
    expect(csv).toContain("Papierkram");
    expect(csv).toContain("1293,61");
    expect(csv).toContain("-3,92");
  });

  it("zeigt Bankbewegungen im Jahresabgleich je Währung, auch für ein Jahr ohne Belege", async () => {
    const fetch = mockPapierkram();
    await papierkram.savePapierkramKey(ACTOR, login, fetch);
    const importId = await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch });
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${ACTOR}, true)`;
      await tx`insert into legacy_bank_transactions (import_id, source, external_id, account_id, account_kind, currency, date, amount, status, raw)
        values
          (${importId}, 'papierkram', 'usd-1', 'zweites-konto', 'bank', 'USD', '2025-01-03', 2500, 'cleared', '{}'),
          (${importId}, 'papierkram', 'eur-2', 'zweites-konto', 'bank', 'EUR', '2025-02-25', 600, 'cleared', '{}'),
          (${importId}, 'papierkram', 'eur-2024', 'zweites-konto', 'bank', 'EUR', '2024-12-31', -333, 'imported', '{}'),
          (${importId}, 'sevdesk', 'nicht-papierkram', 'anderes-quellkonto', 'bank', 'EUR', '2025-10-13', 999, '50', '{}')`;
    });

    const { reconciliation } = await import("./umzug-abgleich.ts");
    const { years } = await reconciliation();
    expect(years.find((y) => y.year === 2025)).toMatchObject({
      papierkramBank: [
        { accountId: "papierkram/testfirma/account/51", accountName: "Testkonto", currency: "EUR", count: 2, incoming: 129361, outgoing: 392 },
        { accountId: "zweites-konto", accountName: null, currency: "EUR", count: 1, incoming: 600, outgoing: 0 },
        { accountId: "zweites-konto", accountName: null, currency: "USD", count: 1, incoming: 2500, outgoing: 0 },
      ],
    });
    expect(years.find((y) => y.year === 2024)).toMatchObject({
      papierkramBank: [{ accountId: "zweites-konto", currency: "EUR", count: 1, incoming: 0, outgoing: 333 }],
      einnahmen: { count: 0, gross: 0 },
      ausgaben: { count: 0, gross: 0 },
    });
  });

  it("hängt kein PDF der inzwischen geänderten Rechnung an die frühere Archivkopie", async () => {
    const missing = mockPapierkram(true);
    await papierkram.savePapierkramKey(ACTOR, login, missing);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch: missing });

    const changed = mockPapierkram(false, "RE-PK-1-KORR");
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch: changed });
    expect(await papierkram.latestPapierkramImport()).toMatchObject({
      progress: { failed: [expect.objectContaining({ number: "RE-PK-1", message: expect.stringContaining("seit dem Archivieren geändert") })] },
    });
    expect(await sql`select number from lexoffice_vouchers where source = 'papierkram'`).toEqual([{ number: "RE-PK-1" }]);
    expect(changed.mock.calls.some(([url]) => String(url).endsWith("/41/pdf"))).toBe(false);
  });

  it.each([
    [200, { "content-length": String(20 * 1024 * 1024 + 1) }, "größer als 20 MB"],
    [206, { "content-range": "bytes 0-7/20" }, "kein vollständiges PDF"],
  ] as const)("archiviert Rechnung und offenen Dateistand bei nicht verwendbarem PDF (HTTP %s)", async (status, headers, message) => {
    const apiFetch = mockPapierkram();
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) =>
      String(input).endsWith("/41/pdf") ? new Response("%PDF-1.4", { status, headers }) : apiFetch(input, init),
    );
    await papierkram.savePapierkramKey(ACTOR, login, fetch);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch });
    const [beleg] = await sql`select id from lexoffice_vouchers where source='papierkram' and number='RE-PK-1'`;
    expect(await sql`select role from lexoffice_voucher_files where voucher_id=${beleg!.id}`).toEqual([]);
    expect(await sql`select state, message from legacy_file_states where voucher_id=${beleg!.id}`).toEqual([
      { state: "abruf_fehlgeschlagen", message: expect.stringContaining(message) },
    ]);
    expect(await papierkram.latestPapierkramImport()).toMatchObject({ status: "fertig", progress: { imported: 1, files: 0 } });
  });

  it("ergänzt Papierkram-Originalanhänge ohne Änderung des Belegs und hält die gesonderte Prüfung fest", async () => {
    const fetch = mockPapierkram(false, "RE-PK-1", true);
    await papierkram.savePapierkramKey(ACTOR, login, fetch);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch });
    const [beleg] = await sql`select id, raw, payment, gross from lexoffice_vouchers where type='purchaseinvoice' and source='papierkram'`;
    const { attachPapierkramOriginal } = await import("./papierkram-originale.ts");
    const { latestFileStates, takeoverFileIssue } = await import("./dateistand.ts");
    const state = async () => (await latestFileStates([beleg!.id])).get(beleg!.id);
    expect(takeoverFileIssue("anhang_fehlt", "papierkram")).toContain("Originalanhänge");
    const pdf = { filename: "Bewirtungsbeleg.pdf", bytes: new TextEncoder().encode("%PDF-1.7 Testoriginal") };

    await expect(attachPapierkramOriginal(ACTOR, beleg!.id, pdf, false)).resolves.toEqual({ added: true, complete: false });
    expect(await state()).toBe("anhang_fehlt");
    await expect(attachPapierkramOriginal(ACTOR, beleg!.id, pdf, true)).resolves.toEqual({ added: false, complete: true });
    expect(await state()).toBe("nachgeladen");
    expect(await sql`select id, raw, payment, gross from lexoffice_vouchers where id=${beleg!.id}`).toEqual([beleg]);
    expect(await sql`select filename from lexoffice_voucher_files where voucher_id=${beleg!.id} and filename=${pdf.filename}`).toHaveLength(1);
    expect(await sql`select state, created_by, import_id from legacy_file_states where voucher_id=${beleg!.id} and state='nachgeladen'`).toEqual([
      { state: "nachgeladen", created_by: ACTOR, import_id: null },
    ]);
    expect(await sql`select count(*)::int as anzahl from journal_entries`).toEqual([{ anzahl: 0 }]);
  });

  it("schließt einen fehlenden Ausgangsbeleg erst ab, wenn das Original-PDF hinterlegt ist", async () => {
    const fetch = mockPapierkram(true);
    await papierkram.savePapierkramKey(ACTOR, login, fetch);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch });
    const [beleg] = await sql`select id from lexoffice_vouchers where source='papierkram'`;
    const { attachPapierkramOriginal } = await import("./papierkram-originale.ts");
    const { loadFile, sha256Of } = await import("../../storage.ts");
    const text = (value: string) => new TextEncoder().encode(value);
    await expect(attachPapierkramOriginal(ACTOR, beleg!.id, null, true)).rejects.toThrow("Original-PDF");
    await expect(attachPapierkramOriginal(ACTOR, beleg!.id, { filename: "blind.pdf", bytes: text("kein PDF") }, true)).rejects.toThrow("Original");
    const xml = { filename: "original.xml", bytes: await readFile(eInvoiceFixture) };
    await expect(attachPapierkramOriginal(ACTOR, beleg!.id, xml, true)).rejects.toThrow("Original-PDF");
    await expect(loadFile(sha256Of(xml.bytes))).rejects.toThrow();
    expect(await sql`select state from legacy_file_states where voucher_id=${beleg!.id}`).toEqual([{ state: "abruf_fehlgeschlagen" }]);
    const pdf = { filename: "original.pdf", bytes: text("%PDF-1.7 Original") };
    await expect(attachPapierkramOriginal(ACTOR, beleg!.id, pdf, true)).resolves.toEqual({ added: true, complete: true });
    await expect(attachPapierkramOriginal(ACTOR, beleg!.id, pdf, true)).resolves.toEqual({ added: false, complete: true });
  });

  it("akzeptiert ein originales E-Rechnungs-XML als Eingangsbeleg und beendet den parallelen PDF-Nachladelauf ohne zusätzliche Datei", async () => {
    const apiFetch = mockPapierkram(false, "RE-PK-1", true);
    const isExpensePdf = (input: unknown) => String(input).endsWith("/71/pdf");
    const noPdf = vi.fn<typeof fetch>(async (input, init) => (isExpensePdf(input) ? new Response(null, { status: 404 }) : apiFetch(input, init)));
    await papierkram.savePapierkramKey(ACTOR, login, noPdf);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch: noPdf });
    const [beleg] = await sql`select id from lexoffice_vouchers where source='papierkram' and direction='ausgabe'`;
    const requested = deferred();
    const allowed = deferred();
    const paused = vi.fn<typeof fetch>(async (input, init) => {
      if (isExpensePdf(input)) {
        requested.resolve();
        await allowed.promise;
      }
      return apiFetch(input, init);
    });
    const retry = papierkram.startPapierkramImport(ACTOR, { wait: true, fetch: paused });
    const { attachPapierkramOriginal } = await import("./papierkram-originale.ts");
    try {
      await Promise.race([
        requested.promise,
        retry.then(() => {
          throw new Error("Abruf hat das PDF nicht angefordert");
        }),
      ]);
      const upload = { filename: "original.xml", bytes: await readFile(eInvoiceFixture) };
      await expect(attachPapierkramOriginal(ACTOR, beleg!.id, upload, true)).resolves.toEqual({ added: true, complete: true });
    } finally {
      allowed.resolve();
      await retry;
    }
    expect(await sql`select role, filename from lexoffice_voucher_files where voucher_id=${beleg!.id}`).toEqual([{ role: "xml", filename: "original.xml" }]);
  });

  it("archiviert einen Ausgabebeleg mit mehreren Steuersätzen, lässt Zahlung und weitere Originale prüfbar", async () => {
    const fetch = mockPapierkram(false, "RE-PK-1", true);
    await papierkram.savePapierkramKey(ACTOR, login, fetch);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch });

    const [row] = await sql`select v.id, v.number, v.gross, v.net, v.tax, v.payment, c.papierkram_id, v.raw
      from lexoffice_vouchers v join contacts c on c.id=v.contact_id where v.lexoffice_id='papierkram/testfirma/expense_voucher/71'`;
    expect(row).toMatchObject({
      number: "AUS-PK-1",
      gross: 5885,
      net: 5368,
      tax: 517,
      payment: null,
      papierkram_id: "testfirma/12",
      raw: { state: "paid", entertainment_reason: "Projektbesprechung", documents: [{ id: 73, type: "document", uri: "https://beispiel.invalid/beleg.jpg" }] },
    });
    expect(await sql`select role from lexoffice_voucher_files where voucher_id = ${row!.id}`).toEqual([{ role: "pdf" }]);
    const { legacyVoucherDetail } = await import("./umzug-belege.ts");
    const detail = await legacyVoucherDetail(row!.id);
    expect(detail?.papierkramPositions).toEqual([
      { name: "Getränke", category: "Bewirtungskosten", gross: 1396, rate: 1900 },
      { name: "Speisen", category: "Bewirtungskosten", gross: 4489, rate: 700 },
    ]);
    expect(detail?.voucher.categories).toEqual([]);
    expect(detail?.voucher.paymentHistoryIssue).toContain("keine Einzelzahlungen");
    expect(await sql`select state from legacy_file_states where voucher_id = ${row!.id}`).toEqual([{ state: "anhang_fehlt" }]);
    expect(await sql`select count(*)::int as anzahl from legacy_voucher_payments`).toEqual([{ anzahl: 0 }]);
    expect(fetch.mock.calls.some(([url]) => String(url).includes("beispiel.invalid"))).toBe(false);
  });

  it("zeigt lesbare Positionsdaten ohne Scheinpositionen oder erfundene Steueraufteilung", async () => {
    const fetch = mockPapierkram(false, "RE-PK-1", true);
    const mixed = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const response = await fetch(input, init);
      if (!String(input).endsWith("/expense/vouchers/71")) return response;
      const raw = (await response.json()) as { line_items: unknown[] };
      return Response.json({
        ...raw,
        line_items: [null, 42, {}, { vat_rate: "0%", amount: 0 }, { name: "Ungeklärter Satz", amount: 10, vat_rate: "999%" }, ...raw.line_items],
      });
    });
    await papierkram.savePapierkramKey(ACTOR, login, mixed);
    await papierkram.startPapierkramImport(ACTOR, { wait: true, fetch: mixed });
    const [row] = await sql`select id from lexoffice_vouchers where source='papierkram' and direction='ausgabe'`;
    const { legacyVoucherDetail } = await import("./umzug-belege.ts");
    const detail = await legacyVoucherDetail(row!.id);
    expect(detail?.papierkramPositions).toEqual([
      { name: null, category: null, gross: 0, rate: 0 },
      { name: "Ungeklärter Satz", category: null, gross: 1000, rate: null },
      { name: "Getränke", category: "Bewirtungskosten", gross: 1396, rate: 1900 },
      { name: "Speisen", category: "Bewirtungskosten", gross: 4489, rate: 700 },
    ]);
    expect(detail?.voucher.taxes).toEqual([]);
    expect(detail?.voucher.categories).toEqual([]);
  });
});
