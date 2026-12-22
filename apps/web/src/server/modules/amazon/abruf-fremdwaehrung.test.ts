import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Amazon in GBP (#2565) gegen Postgres: ohne Kurs nichts im Konto, mit Kurs der Vortrag einmal im leeren Konto, kein
 * zweiter Vortrag und keine Dublette bei einem anderen Kurs, Ausgleich zwischen zwei Amazon-Konten als Geldtransit-Vorschlag.
 */

const datei = readFileSync(new URL("../../../../../../packages/import/test-fixtures/amazon-settlement-uk.txt", import.meta.url));
const mitId = (id: string) => new Uint8Array(Buffer.from(datei.toString("utf8").replaceAll("10000000001", id)));

describe.skipIf(!testDatabaseUrl)("Amazon-Abrechnung in GBP (Postgres)", () => {
  let bank: typeof import("../bank/index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let sql: postgres.Sql;
  let konto: string;
  const actor = "test-user";
  const zeilen = (art?: string) =>
    sql`select type, amount, purpose from bank_transactions where bank_account_id = ${konto} ${art ? sql`and type = ${art}` : sql``} order by booking_date, id`;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("../bank/index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    konto = (await bank.createProviderAccount(actor, { name: "Amazon UK", provider: "amazon", marketplace: "Amazon.co.uk" })).id;
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("importiert ohne Umrechnungskurs nichts und nennt den fehlenden Kurs", async () => {
    await expect(bank.importStatement(actor, { bytes: mitId("10000000001"), filename: "uk.txt" }, null)).rejects.toThrow(
      /GBP fehlt der Umsatzsteuer-Umrechnungskurs 11\/2026/,
    );
    expect(await zeilen()).toHaveLength(0);
  });

  it("bucht mit Kurs den Vortrag einmal im leeren Konto, ohne Auszahlung bei negativem Saldo", async () => {
    await stammdaten.storeExchangeRates(actor, [{ currency: "GBP", month: "2026-11", rate: "0.8650" }], "manuell");
    const r = await bank.importStatement(actor, { bytes: mitId("10000000001"), filename: "uk.txt" }, null);
    expect(r.accountId).toBe(konto);
    expect(await zeilen("Vortrag")).toHaveLength(1);
    expect(await zeilen("Auszahlung")).toHaveLength(0);
    expect(r.warnings.join(" ")).toContain("Amazon trägt den Saldo");
  });

  it("bucht den Vortrag der nächsten Abrechnung nicht noch einmal", async () => {
    await bank.importStatement(actor, { bytes: mitId("10000000002"), filename: "uk2.txt" }, null);
    expect(await zeilen("Vortrag")).toHaveLength(1);
  });

  it("erkennt dieselbe Abrechnung auch bei geändertem Kurs wieder", async () => {
    const vorher = (await zeilen()).length;
    await stammdaten.storeExchangeRates(actor, [{ currency: "GBP", month: "2026-11", rate: "0.9000" }], "manuell");
    const r = await bank.importStatement(actor, { bytes: mitId("10000000001"), filename: "uk.txt" }, null);
    expect(r.added).toBe(0);
    expect((await zeilen()).length).toBe(vorher);
  });

  describe("Kette von Abrechnungen, jede trägt den Saldo der vorigen als „Payable to Amazon“ vor", () => {
    // Zeitraum, Gesamtsaldo und Vortrag nach den echten Abrechnungen von Juni bis November 2026 (Beträge in GBP)
    const kette: [string, string, number, number][] = [
      ["2026-06-14", "2026-06-28", 13.58, 0],
      ["2026-06-28", "2026-07-12", -0.2, 0],
      ["2026-07-12", "2026-07-26", -18.07, -0.2],
      ["2026-07-26", "2026-08-09", -13.83, -18.07],
      ["2026-08-09", "2026-08-23", -30.12, -13.83],
      ["2026-08-23", "2026-09-06", -25.4, -30.12],
      ["2026-09-06", "2026-09-20", -39.86, -25.4],
      ["2026-09-20", "2026-10-04", -37.33, -39.86],
      ["2026-10-04", "2026-10-18", -51.75, -37.33],
      ["2026-10-18", "2026-11-01", -83.42, -51.75],
      ["2026-11-01", "2026-11-15", -81.12, -83.42],
      ["2026-11-15", "2026-11-29", -83.78, -81.12],
    ];
    const tag = (iso: string) => iso.split("-").reverse().join(".");
    const abrechnung = ([von, bis, gesamt, vortrag]: (typeof kette)[number], nr: number) => {
      const kopf = (w: Record<number, string>) => {
        const c: string[] = Array(24).fill("");
        c[0] = `2000000${nr}`;
        for (const [k, v] of Object.entries(w)) c[Number(k)] = v;
        return c.join("\t");
      };
      const zeile = (art: string, beschr: string, betrag: number, typ = "Order") =>
        kopf({ 6: typ, 7: `999-${nr}`, 11: "Amazon.co.uk", 12: art, 13: beschr, 14: betrag.toFixed(2), 16: tag(von) });
      const rows = [
        "settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tmerchant-order-id\tadjustment-id\tshipment-id\tmarketplace-name\tamount-type\tamount-description\tamount\tfulfillment-id\tposted-date",
        kopf({ 1: `${tag(von)} 21:09:32 UTC`, 2: `${tag(bis)} 21:09:32 UTC`, 3: `${tag(bis)} 21:09:32 UTC`, 4: gesamt.toFixed(2), 5: "GBP" }),
        zeile("ItemPrice", "Principal", Math.round((gesamt - vortrag) * 100) / 100),
      ];
      if (vortrag !== 0) rows.push(kopf({ 6: "other-transaction", 12: "other-transaction", 13: "Payable to Amazon", 14: vortrag.toFixed(2), 16: tag(von) }));
      return new TextEncoder().encode(rows.join("\n"));
    };
    // Verkauf = Gesamtsaldo − Vortrag, damit die Positionen zum Gesamtsaldo passen
    const dateien = kette.map(abrechnung);

    async function importiere(name: string, reihenfolge: number[]) {
      const id = (await bank.createProviderAccount(actor, { name, provider: "amazon", marketplace: "Amazon.co.uk" })).id;
      for (const i of reihenfolge) await bank.importStatement(actor, { bytes: dateien[i]!, filename: `k${i}.txt` }, id);
      const [r] = await sql`select coalesce(sum(amount), 0)::int as summe from bank_transactions where bank_account_id = ${id}`;
      return r!.summe as number;
    }
    const chronologisch = kette.map((_, i) => i);
    // Der Saldo der letzten Abrechnung (−83,78 GBP) zum Kurs 0,8353, auf wenige Cent genau (Rundung je Umsatz)
    const erwartet = -Math.round(8378 / 0.8353);

    it("ergibt in jeder Importfolge den Gesamtsaldo der letzten Abrechnung", async () => {
      await stammdaten.storeExchangeRates(
        actor,
        ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"].map((month) => ({ currency: "GBP", month, rate: "0.8353" })),
        "manuell",
      );
      const folgen: Record<string, number[]> = {
        "UK chronologisch": chronologisch,
        "UK neueste zuerst": [...chronologisch].reverse(),
        "UK gemischt": [11, 3, 0, 8, 5, 10, 1, 7, 2, 9, 4, 6],
      };
      for (const [name, folge] of Object.entries(folgen)) expect(Math.abs((await importiere(name, folge)) - erwartet), name).toBeLessThanOrEqual(12);
    });

    it("geht bei positivem Saldo nach einem Vortrag bis auf die Rundung auf null", async () => {
      // Konto beginnt mit Vortrag −10 GBP (Amazon trägt ihn vor), die nächste Abrechnung endet mit +5 GBP: ausgezahlt wird
      const folge = [abrechnung(["2026-10-04", "2026-10-18", -10, -10], 90), abrechnung(["2026-10-18", "2026-11-01", 5, -10], 91)];
      const id = (await bank.createProviderAccount(actor, { name: "UK positiv nach Vortrag", provider: "amazon", marketplace: "Amazon.co.uk" })).id;
      for (const [i, bytes] of folge.entries()) await bank.importStatement(actor, { bytes, filename: `p${i}.txt` }, id);
      const [r] =
        await sql`select coalesce(sum(amount), 0)::int as summe, count(*) filter (where type = 'Vortrag')::int as vortrag from bank_transactions where bank_account_id = ${id}`;
      expect(r!.vortrag).toBe(1);
      expect(Math.abs(r!.summe)).toBeLessThanOrEqual(2);
    });
  });

  describe("Ausgleich zwischen zwei Amazon-Marktplatzkonten (#3659)", () => {
    it("bucht beide Seiten eines Marktplatzausgleichs in einem Schritt als Geldtransit und lehnt unpassende Paare ab", async () => {
      const deDatei = readFileSync(new URL("../../../../../../packages/import/test-fixtures/amazon-settlement-ausgleich-de.txt", import.meta.url));
      const frDatei = readFileSync(new URL("../../../../../../packages/import/test-fixtures/amazon-settlement-ausgleich-fr.txt", import.meta.url));
      const de = (await bank.createProviderAccount(actor, { name: "Amazon DE", provider: "amazon", marketplace: "Amazon.de" })).id;
      const fr = (await bank.createProviderAccount(actor, { name: "Amazon FR", provider: "amazon", marketplace: "Amazon.fr" })).id;
      const itKonto = (await bank.createProviderAccount(actor, { name: "Amazon IT", provider: "amazon", marketplace: "Amazon.it" })).id;
      await bank.importStatement(actor, { bytes: new Uint8Array(deDatei), filename: "ausgleich-de.txt" }, de);
      await bank.importStatement(actor, { bytes: new Uint8Array(frDatei), filename: "ausgleich-fr.txt" }, fr);

      const [deAusgleich] = await sql`select id from bank_transactions where bank_account_id = ${de} and amount = 2136`;
      const [frAusgleich] = await sql`select id from bank_transactions where bank_account_id = ${fr} and amount = -2136`;
      expect(deAusgleich?.id).toBeTruthy();
      expect(frAusgleich?.id).toBeTruthy();

      // Positivfall: beide Seiten als Geldtransit buchen und Journalzeilen auf 1360 (Geldtransit) prüfen
      await bank.allocateTransfer(actor, { transactionId: deAusgleich!.id, counterpartId: frAusgleich!.id });
      const zuordnungen = await sql`select id, transaction_id, kind, amount from allocations where transaction_id in (${deAusgleich!.id}, ${frAusgleich!.id})`;
      expect(zuordnungen).toHaveLength(2);
      expect(zuordnungen.every((z) => z.kind === "geldtransit")).toBe(true);
      expect(zuordnungen.reduce((s, z) => s + Number(z.amount), 0)).toBe(0);
      const transitZeilen = await sql`
        select jl.account, jl.debit, jl.credit
        from journal_lines jl
        join journal_entries je on je.id = jl.entry_id
        where je.source_type = 'allocation'
          and je.source_id in (${zuordnungen[0]!.id}, ${zuordnungen[1]!.id})
          and jl.account = '1360'
      `;
      expect(transitZeilen).toHaveLength(2);
      expect(transitZeilen.reduce((s, z) => s + Number(z.debit) - Number(z.credit), 0)).toBe(0);

      // Negativfall: Ausgleich auf FR verweist auf Amazon.it (−0,07 €), Gegenseite auf IT nennt keinen Ausgleich gegen FR
      const [frIt] = await sql`select id, import_id from bank_transactions where bank_account_id = ${fr} and amount = -7`;
      const [itSonstig] = await sql`
        insert into bank_transactions (import_id, bank_account_id, booking_date, amount, currency, counterparty_name, purpose, dedup_hash)
        values (${frIt!.import_id}, ${itKonto}, '2026-09-20', 7, 'EUR', 'Amazon', 'Verkauf · Bestellung 999-1', 'hash-it-sonstig-3659')
        returning id
      `;
      // transactionDetail darf einen normalen Verkauf mit demselben Betrag nicht als Gegenbuchung vorschlagen
      const detailNurVerkauf = await bank.transactionDetail(frIt!.id);
      expect(detailNurVerkauf?.direct?.counterpart).toBeNull();
      await expect(bank.allocateTransfer(actor, { transactionId: frIt!.id, counterpartId: itSonstig!.id })).rejects.toThrow(
        /verweisen nicht auf den jeweils anderen Marktplatz/,
      );

      // Gibt es neben dem zeitlich näheren Verkauf (20.09.) den echten Ausgleich (21.09.), wählt transactionDetail den Ausgleich
      const [itAusgleich] = await sql`
        insert into bank_transactions (import_id, bank_account_id, booking_date, amount, currency, counterparty_name, purpose, dedup_hash)
        values (${frIt!.import_id}, ${itKonto}, '2026-09-21', 7, 'EUR', 'Amazon', 'Ausgleich gegen Amazon.fr · Cross-Account Debt Adjustment against FR', 'hash-it-ausgleich-3659')
        returning id
      `;
      const detailMitAusgleich = await bank.transactionDetail(frIt!.id);
      expect(detailMitAusgleich?.direct?.counterpart?.id).toBe(itAusgleich!.id);

      // Negativfall: zwei verschiedene Zahlungsdienstleister (PayPal ↔ Amazon) bleiben abgelehnt
      const pp = (await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" })).id;
      const [ppTx] = await sql`
        insert into bank_transactions (import_id, bank_account_id, booking_date, amount, currency, counterparty_name, purpose, dedup_hash)
        values (${frIt!.import_id}, ${pp}, '2026-09-20', 7, 'EUR', 'Amazon', 'Ausgleich gegen Amazon.fr', 'hash-pp-3659')
        returning id
      `;
      await expect(bank.allocateTransfer(actor, { transactionId: frIt!.id, counterpartId: ppTx!.id })).rejects.toThrow(
        /nicht der Zahlungsdienstleister die Gegenpartei/,
      );
    });
  });
});
