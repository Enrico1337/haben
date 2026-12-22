import { type EbTransaction, enableBankingBatch, enableBankingStatement, entryReferenceOf } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import type { BankError } from "./bank-error.ts";

/*
 * Eindeutige Zahlungseingänge ohne Klick zuordnen: Einstellung je Bankkonto, aus, solange niemand sie einschaltet.
 * Gebucht wird über „Vorschläge bestätigen“ (bestaetigen.ts), also dieselbe Buchung wie von Hand.
 */

const COMPANY_IBAN = "DE89370400440532013000";
const CUSTOMER_IBAN = "DE02100100100006820101";
const KONTO_IBAN = "DE12120300001234567890";

/** Konten je Kontenrahmen: Bank, Umsatzsteuer 19 %, Erlöse 19 %, Forderungen */
const KONTEN = {
  SKR03: { bank: "1200", ust: "1776", erloese: "8400" },
  SKR04: { bank: "1800", ust: "3806", erloese: "4400" },
} as const;

type Zeile = [date: string, name: string, purpose: string, amount: string];

function dkbCsv(rows: Zeile[]) {
  const header = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n`;
  const columns = `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
  const body = rows
    .map(([date, name, purpose, amount]) => {
      const ausgang = amount.startsWith("-");
      return [
        date,
        date,
        "Gebucht",
        ausgang ? "Testfirma" : name,
        ausgang ? name : "Testfirma",
        purpose,
        ausgang ? "Ausgang" : "Eingang",
        CUSTOMER_IBAN,
        amount,
        "",
        "",
        "",
      ]
        .map((c) => `"${c}"`)
        .join(";");
    })
    .join("\n");
  return { bytes: new TextEncoder().encode(`﻿${header}${columns}${body}\n`), filename: "auszug.csv" };
}

describe.skipIf(!testDatabaseUrl)("Eindeutige Zahlungseingänge automatisch zuordnen (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let auto: typeof import("./auto-zuordnung.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    auto = await import("./auto-zuordnung.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "ist" | "soll" = "soll") {
    await leeren(sql)`truncate write_offs, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company, vat_returns, annual_submissions, year_closings cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', ${COMPANY_IBAN}, ${versteuerung}, ${kontenrahmen}, 14)`;
  }

  async function kunde(name = "Nordwerk Software GmbH") {
    return contacts.createContact(actor, {
      kundennummer: "",
      name,
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "buchhaltung@nordwerk.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
  }

  /** Festgeschriebene Rechnung vom 25.09.2026 über `netto` Cent mit 19 %; 50.000 netto sind 595,00 € brutto */
  async function rechnung(contactId: string, netto = 50_000) {
    const defaults = await invoices.newDraftDefaults("2026-09-25");
    const draft = await invoices.createDraft(actor, {
      ...defaults,
      contactId,
      skonto: [],
      lines: [{ description: "Abo Oktober", quantity: 1000, unit: "Psch.", unitPrice: netto, taxRate: 1900 }],
    });
    return invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  }

  /** Legt das Konto über einen leeren Auszug an und schaltet die Einstellung ein */
  async function konto(ein = true) {
    await bank.importStatement(actor, dkbCsv([["01.10.26", "Niemand", "Kontoführung", "-1,00"]]), null);
    const [row] = await sql<{ id: string; name: string }[]>`select id, name from bank_accounts where iban = ${KONTO_IBAN}`;
    if (ein) await bank.updateAccount(actor, { id: row!.id, name: row!.name, autoAllocationEnabled: true });
    return row!.id;
  }

  const eingang = (rows: Zeile[]) => bank.importStatement(actor, dkbCsv(rows), null);
  const zuordnungen = () =>
    sql<{ purpose: string; kind: string; amount: number; invoice_id: string | null }[]>`
      select t.purpose, a.kind, a.amount, a.invoice_id from allocations a join bank_transactions t on t.id = a.transaction_id order by t.purpose`;
  const salden = async () =>
    Object.fromEntries(
      (await sql`select account, sum(debit - credit)::int as saldo from journal_lines group by account having sum(debit - credit) <> 0 order by 1`).map((r) => [
        r.account,
        r.saldo,
      ]),
    );

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    for (const versteuerung of ["ist", "soll"] as const) {
      it(`${kontenrahmen}, ${versteuerung}: bucht den eindeutigen Eingang beim Import, mit derselben Buchung wie das Bestätigen von Hand`, async () => {
        const k = KONTEN[kontenrahmen];
        // Vergleich: dieselbe Zahlung von Hand bestätigt
        await firma(kontenrahmen, versteuerung);
        const { id: kundeVonHand } = await kunde();
        const vonHand = await rechnung(kundeVonHand);
        await konto(false);
        await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${vonHand.number}`, "595,00"]]);
        expect(await zuordnungen()).toEqual([]);
        const [offen] = await sql<{ id: string }[]>`select id from bank_transactions where amount > 0`;
        const { bestaetigeVorschlaege } = await import("./bestaetigen.ts");
        await bestaetigeVorschlaege(actor, [offen!.id]);
        const erwartet = await salden();
        expect(erwartet[k.bank]).toBe(595_00);

        await firma(kontenrahmen, versteuerung);
        const { id: contactId } = await kunde();
        const r = await rechnung(contactId);
        await konto();
        await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
        expect(await zuordnungen()).toEqual([{ purpose: `Rechnung ${r.number}`, kind: "invoice", amount: 595_00, invoice_id: r.id }]);
        expect(await salden()).toEqual(erwartet);
      });
    }
  }

  it("ohne die Einstellung bleibt der Eingang ein Vorschlag, auch im Lauf", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    await konto(false);
    await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
    expect(await zuordnungen()).toEqual([]);
  });

  it("bucht nicht: Nummer fehlt, Betrag weicht ab, Ausgang, zwei Rechnungen mit demselben Betrag", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const gleich1 = await rechnung(contactId, 20_000);
    await rechnung(contactId, 20_000);
    await konto();
    await eingang([
      ["06.10.26", "Nordwerk Software GmbH", "Danke für die Zusammenarbeit", "595,00"],
      ["06.10.26", "Nordwerk Software GmbH", `Teilzahlung ${r.number}`, "500,00"],
      ["06.10.26", "Nordwerk Software GmbH", `Erstattung ${r.number}`, "-595,00"],
      ["06.10.26", "Nordwerk Software GmbH", `Rechnung ${gleich1.number}`, "238,00"],
    ]);
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
    expect(await zuordnungen()).toEqual([]);
  });

  it("bucht nicht, wenn nur der Ziffernteil der Nummer im Verwendungszweck steht, bietet ihn aber zum Bestätigen an", async () => {
    await firma();
    await sql`update company set invoice_number_format = 'RE-{JJJJ}{NNN}'`;
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    expect(r.number).toBe("RE-2026001");
    const kontoId = await konto();
    // „Ware 2026001“: Ohne die Ziffernprüfung steckte RE-2026001 darin, der Betrag passt genau
    await eingang([["06.10.26", "Nordwerk Software GmbH", "Ware 2026001", "595,00"]]);
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
    expect(await zuordnungen()).toEqual([]);
    const [umsatz] = (await bank.listTransactions(kontoId, "alle", "")).filter((u) => u.purpose === "Ware 2026001");
    const detail = await bank.transactionDetail(umsatz!.id);
    expect(detail?.suggestions[0]?.item.id).toBe(r.id);
  });

  it("bucht nicht mit Skonto, auch wenn der gekürzte Betrag in der Frist kommt", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const defaults = await invoices.newDraftDefaults("2026-09-25");
    const draft = await invoices.createDraft(actor, {
      ...defaults,
      contactId,
      skonto: [{ days: 14, percent: 200 }],
      lines: [{ description: "Abo Oktober", quantity: 1000, unit: "Psch.", unitPrice: 50_000, taxRate: 1900 }],
    });
    const r = await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    await konto();
    // 2 % von 595,00 € = 11,90 €
    await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "583,10"]]);
    expect(await zuordnungen()).toEqual([]);
  });

  it("zwei Eingänge zur selben Rechnung: der erste wird gebucht, der zweite bleibt offen", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    await konto();
    await eingang([
      ["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"],
      ["07.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number} nochmal`, "595,00"],
    ]);
    const gebucht = await zuordnungen();
    expect(gebucht).toHaveLength(1);
    expect(gebucht[0]).toMatchObject({ kind: "invoice", amount: 595_00, invoice_id: r.id });
  });

  it("der Lauf bucht, was beim Import noch ein Vorschlag blieb", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const kontoId = await konto(false);
    await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
    expect(await zuordnungen()).toEqual([]);
    const [name] = await sql<{ name: string }[]>`select name from bank_accounts where id = ${kontoId}`;
    await bank.updateAccount(actor, { id: kontoId, name: name!.name, autoAllocationEnabled: true });
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 1, fehler: [] });
    expect(await zuordnungen()).toMatchObject([{ kind: "invoice", amount: 595_00, invoice_id: r.id }]);
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
  });

  it("zwei Läufe zugleich (Import und stündlicher Lauf): einmal gebucht, und keiner meldet einen Fehler", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const kontoId = await konto(false);
    await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
    const [name] = await sql<{ name: string }[]>`select name from bank_accounts where id = ${kontoId}`;
    await bank.updateAccount(actor, { id: kontoId, name: name!.name, autoAllocationEnabled: true });
    const laeufe = await Promise.all([auto.automatischZuordnen(), auto.automatischZuordnen(), auto.automatischZuordnen()]);
    expect(await zuordnungen()).toMatchObject([{ kind: "invoice", amount: 595_00, invoice_id: r.id }]);
    expect(laeufe.reduce((summe, lauf) => summe + lauf.gebucht, 0)).toBe(1);
    // Was ein anderer Lauf oder eine Person inzwischen gebucht hat, ist kein Fehler; sonst warnt die Überwachung grundlos
    expect(laeufe.flatMap((lauf) => lauf.fehler)).toEqual([]);
  });

  for (const versteuerung of ["ist", "soll"] as const) {
    it(`${versteuerung}: bucht nicht in einen Monat mit gesendeter Voranmeldung, lässt den Vorschlag und meldet es einmal`, async () => {
      await firma("SKR03", versteuerung);
      const { id: contactId } = await kunde();
      const r = await rechnung(contactId);
      const kontoId = await konto();
      // Die Voranmeldung für Oktober ist gesendet; der Auszug mit dem Eingang vom 6. Oktober kommt erst danach
      await sql`insert into vat_returns (year, month, status, kz81, kz86, kz66, kz83, sent_at) values (2026, 10, 'sent', 0, 0, 0, 0, now())`;
      await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
      expect(await zuordnungen()).toEqual([]);
      const lauf = await auto.automatischZuordnen({ einmalMelden: true });
      expect(lauf.gebucht).toBe(0);
      expect(lauf.fehler).toEqual([expect.stringMatching(/Nordwerk Software GmbH vom 06\.10\.2026.*schon gemeldet/)]);
      expect(await auto.automatischZuordnen({ einmalMelden: true })).toEqual({ gebucht: 0, fehler: [] });
      expect(await zuordnungen()).toEqual([]);
      // Von Hand bleibt der Vorschlag, wie ohne die Automatik
      const [umsatz] = (await bank.listTransactions(kontoId, "offen", "")).filter((u) => u.amount > 0);
      expect((await bank.transactionDetail(umsatz!.id))?.suggestions[0]?.item.id).toBe(r.id);
    });
  }

  it("im stündlichen Lauf meldet ein Eingang, der sich nicht buchen lässt, seine Warnung einmal, nicht jede Stunde", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const kontoId = await konto(false);
    await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
    // Abgeschlossenes Jahr: Gebucht wird darin nie mehr, auch von Hand nicht
    await sql`insert into year_closings (year) values (2026)`;
    const [name] = await sql<{ name: string }[]>`select name from bank_accounts where id = ${kontoId}`;
    await bank.updateAccount(actor, { id: kontoId, name: name!.name, autoAllocationEnabled: true });
    const erster = await auto.automatischZuordnen({ einmalMelden: true });
    expect(erster.gebucht).toBe(0);
    expect(erster.fehler).toHaveLength(1);
    // Derselbe Umsatz mit derselben Meldung: Die Überwachung warnt nicht jede Stunde neu
    expect(await auto.automatischZuordnen({ einmalMelden: true })).toEqual({ gebucht: 0, fehler: [] });
    expect(await auto.automatischZuordnen({ einmalMelden: true })).toEqual({ gebucht: 0, fehler: [] });
    // Nach einem Import steht die Meldung weiter im Log
    expect((await auto.automatischZuordnen()).fehler).toEqual(erster.fehler);
    expect(await zuordnungen()).toEqual([]);
  });

  it("im stündlichen Lauf vergisst die Automatik Meldungen ohne Anlass und meldet einen Eingang, der zwischendurch ohne Meldung war, wieder", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const kontoId = await konto(false);
    await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
    await sql`insert into year_closings (year) values (2026)`;
    const [name] = await sql<{ name: string }[]>`select name from bank_accounts where id = ${kontoId}`;
    const schalten = (ein: boolean) => bank.updateAccount(actor, { id: kontoId, name: name!.name, autoAllocationEnabled: ein });
    await schalten(true);
    expect((await auto.automatischZuordnen({ einmalMelden: true })).fehler).toHaveLength(1);
    // Ausgeschaltet meldet der Lauf nichts; der Merker gilt nur für Meldungen des letzten Laufs und wächst nicht weiter
    await schalten(false);
    expect(await auto.automatischZuordnen({ einmalMelden: true })).toEqual({ gebucht: 0, fehler: [] });
    await schalten(true);
    expect((await auto.automatischZuordnen({ einmalMelden: true })).fehler).toHaveLength(1);
    expect(await zuordnungen()).toEqual([]);
  });

  it("hinterlegt die IBAN des Zahlers nicht am Kontakt; das bleibt der Bestätigung von Hand", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    await konto();
    // Wer Nummer und Betrag kennt, bezahlt die Rechnung; die Stammdaten des Kunden ändert er damit nicht
    await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
    expect(await zuordnungen()).toMatchObject([{ kind: "invoice", invoice_id: r.id }]);
    const iban = async () => (await sql<{ iban: string | null }[]>`select iban from contacts where id = ${contactId}`)[0]!.iban ?? "";
    expect(await iban()).toBe("");

    // Von Hand zugeordnet merkt sich Haben die IBAN wie bisher für künftige Vorschläge
    const zweite = await rechnung(contactId, 20_000);
    await eingang([["07.10.26", "Nordwerk Software GmbH", "Danke", "200,00"]]);
    const [offen] = await sql<{ id: string }[]>`select id from bank_transactions where amount = 20000`;
    await bank.allocate(actor, { transactionId: offen!.id, kind: "invoice", invoiceId: zweite.id, amount: 200_00 });
    expect(await iban()).toBe(CUSTOMER_IBAN);
  });

  it("ein Eingang in anderer Währung als die Rechnung bleibt ein Vorschlag, auch bei gleichem Betrag und ganzer Nummer", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const kontoId = await konto();
    // Ein Umsatz in US-Dollar mit demselben Betrag; die Datei-Importe kennen eine Währung je Umsatz (bank_transactions.currency)
    await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, currency, counterparty_name, purpose, dedup_hash)
      select bank_account_id, import_id, '2026-10-06', 59500, 'USD', 'Nordwerk Software GmbH', ${`Rechnung ${r.number}`}, 'usd-1'
        from bank_transactions where bank_account_id = ${kontoId} limit 1`;
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
    expect(await zuordnungen()).toEqual([]);
  });

  it("liest alle offenen Eingänge, auch hinter der Grenze einer Seite der Umsatzliste", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const kontoId = await konto(false);
    await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
    // Neuere Eingänge ohne Rechnung füllen die erste Seite (500, neueste zuerst); der passende steht auf der zweiten
    await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, currency, counterparty_name, purpose, dedup_hash)
      select bank_account_id, import_id, '2026-10-20', 1000, 'EUR', 'Erika Mustermann', 'Spende', 'fuellung-' || n
        from bank_transactions, generate_series(1, 600) as n where bank_account_id = ${kontoId} and amount > 0`;
    await sql`update bank_accounts set auto_allocation_enabled = true where id = ${kontoId}`;
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 1, fehler: [] });
    expect(await zuordnungen()).toMatchObject([{ kind: "invoice", invoice_id: r.id }]);
  });

  it("hinter der Grenze einer Seite: eine aufgehobene Zuordnung zählt weiter, eine bestehende an einem anderen Umsatz stört nicht", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const aufgehoben = await rechnung(contactId);
    const offen = await rechnung(contactId, 60_000);
    const vonHand = await rechnung(contactId, 70_000);
    const kontoId = await konto(false);
    await eingang([
      ["06.10.26", "Nordwerk Software GmbH", `Rechnung ${aufgehoben.number}`, "595,00"],
      ["06.10.26", "Nordwerk Software GmbH", `Rechnung ${offen.number}`, "714,00"],
      ["06.10.26", "Nordwerk Software GmbH", `Rechnung ${vonHand.number}`, "833,00"],
    ]);
    const umsatz = async (zweck: string) => (await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${zweck}`)[0]!.id;
    const { bestaetigeVorschlaege } = await import("./bestaetigen.ts");
    await bestaetigeVorschlaege(actor, [await umsatz(`Rechnung ${aufgehoben.number}`), await umsatz(`Rechnung ${vonHand.number}`)]);
    const [zuordnung] = await sql<{ id: string }[]>`
      select a.id from allocations a join bank_transactions t on t.id = a.transaction_id where t.purpose = ${`Rechnung ${aufgehoben.number}`}`;
    await bank.reverseAllocation(actor, zuordnung!.id);
    // Neuere Eingänge ohne Rechnung füllen die erste Seite; die drei Eingänge stehen auf der zweiten
    await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, currency, counterparty_name, purpose, dedup_hash)
      select bank_account_id, import_id, '2026-10-20', 1000, 'EUR', 'Erika Mustermann', 'Spende', 'fuellung-' || n
        from bank_transactions, generate_series(1, 600) as n where id = ${await umsatz(`Rechnung ${offen.number}`)}`;
    await sql`update bank_accounts set auto_allocation_enabled = true where id = ${kontoId}`;
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 1, fehler: [] });
    // Die aufgehobene behält nur Zuordnung und Gegenbuchung; neu gebucht ist allein der nie zugeordnete Eingang
    expect((await zuordnungen()).map((z) => [z.invoice_id, z.amount]).sort((a, b) => Number(a[1]) - Number(b[1]))).toEqual([
      [aufgehoben.id, -595_00],
      [aufgehoben.id, 595_00],
      [offen.id, 714_00],
      [vonHand.id, 833_00],
    ]);
  });

  it("hinter der Grenze einer Seite: ein Eingang der REST-API und einer nach einem Konflikt übernommener bleiben Vorschläge", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const geliefert = await rechnung(contactId);
    const uebernommen = await rechnung(contactId, 60_000);
    const ausDatei = await rechnung(contactId, 70_000);
    const kontoId = await konto(false);
    // Vor dem Stichtag der Quelle, sonst nimmt das Konto sie nicht
    await eingang([["01.10.26", "Nordwerk Software GmbH", `Rechnung ${ausDatei.number}`, "833,00"]]);
    await bank.addExternalSource(actor, { accountId: kontoId, provider: "eigene-abo-plattform", externalAccountId: "konto-1", cutoverDate: "2026-10-02" });
    const bewegung = (sourceEventId: string, amount: number, purpose: string) => ({
      sourceEventId,
      component: "main",
      kind: "payment",
      bookingDate: "2026-10-06",
      amount,
      currency: "EUR",
      counterpartyName: "Nordwerk Software GmbH",
      purpose,
    });
    const lieferung = (key: string, erste: ReturnType<typeof bewegung>) => ({
      contractVersion: 1,
      provider: "eigene-abo-plattform",
      externalAccountId: "konto-1",
      idempotencyKey: key,
      fetchedAt: "2026-10-07T08:00:00+02:00",
      coverage: { from: "2026-10-02", to: "2026-10-06" },
      part: { fetchId: key, index: 0, last: true },
      movements: [erste, bewegung("E-2", 595_00, `Rechnung ${geliefert.number}`)],
    });
    expect(await bank.importExternalBatch("api:t:Dienst", lieferung("harmlos", bewegung("E-1", 1_00, "Spende")))).toMatchObject({ status: "ok" });
    expect(await bank.importExternalBatch("api:t:Dienst", lieferung("geaendert", bewegung("E-1", 714_00, `Rechnung ${uebernommen.number}`)))).toMatchObject({
      status: "conflict",
    });
    const [offen] = await bank.openConflicts();
    await bank.resolveConflict(actor, { conflictId: offen!.id, decision: "add" });
    // Neuere Eingänge ohne Rechnung füllen die erste Seite; die drei Eingänge stehen auf der zweiten
    await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, currency, counterparty_name, purpose, dedup_hash)
      select bank_account_id, import_id, '2026-10-20', 1000, 'EUR', 'Erika Mustermann', 'Spende', 'fuellung-' || n
        from bank_transactions, generate_series(1, 600) as n where purpose = ${`Rechnung ${ausDatei.number}`}`;
    await sql`update bank_accounts set auto_allocation_enabled = true where id = ${kontoId}`;
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 1, fehler: [] });
    expect((await zuordnungen()).map((z) => z.invoice_id)).toEqual([ausDatei.id]);
  });

  it("auf einem stillgelegten Konto bleibt der Eingang ein Vorschlag, auch im letzten Auszug", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const kontoId = await konto();
    // Letzter Tag des Kontos; den letzten Auszug bis dahin nimmt ein stillgelegtes Konto noch an (docs/bank.md, Konto stilllegen)
    await sql`update bank_accounts set closed_on = '2026-10-31' where id = ${kontoId}`;
    await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
    expect(await zuordnungen()).toEqual([]);
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
    expect(await zuordnungen()).toEqual([]);
  });

  it("steht im Änderungsprotokoll unter eigenem Akteur, in Liste und Detail als automatisch, und lässt sich aufheben", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const kontoId = await konto();
    await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
    const [zuordnung] = await sql<{ id: string; transaction_id: string }[]>`select id, transaction_id from allocations`;
    const protokoll = await sql<{ actor: string }[]>`
      select actor from audit_log where table_name = 'allocations' and row_id = ${zuordnung!.id} and action = 'INSERT'`;
    expect(protokoll).toEqual([{ actor: auto.AUTO_ZUORDNUNG_ACTOR }]);
    expect(auto.AUTO_ZUORDNUNG_ACTOR).toBe("system:bank-zuordnung");

    const liste = await bank.listTransactions(kontoId, "alle", "");
    expect(liste.map((u) => [u.purpose, u.automatisch])).toEqual([
      [`Rechnung ${r.number}`, true],
      ["Kontoführung", false],
    ]);
    const detail = await bank.transactionDetail(zuordnung!.transaction_id);
    expect(detail?.allocations.map((a) => a.automatisch)).toEqual([true]);

    await bank.reverseAllocation(actor, zuordnung!.id);
    const danach = await bank.listTransactions(kontoId, "alle", "");
    expect(danach.find((u) => u.id === zuordnung!.transaction_id)).toMatchObject({ open: 595_00, automatisch: false });
    // Aufgehoben von Hand: Die Automatik bucht denselben Umsatz nicht wieder
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
  });

  it("von Hand bestätigt ist nicht automatisch", async () => {
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const kontoId = await konto(false);
    await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
    const [offen] = await sql<{ id: string }[]>`select id from bank_transactions where amount > 0`;
    const { bestaetigeVorschlaege } = await import("./bestaetigen.ts");
    await bestaetigeVorschlaege(actor, [offen!.id]);
    const liste = await bank.listTransactions(kontoId, "zugeordnet", "");
    expect(liste.map((u) => u.automatisch)).toEqual([false]);
  });

  it("meldet die bezahlte Rechnung an Webhooks wie nach dem Bestätigen von Hand", async () => {
    await firma();
    await leeren(sql)`truncate webhook_deliveries, webhooks, webhook_bezahlt, mcp_tokens cascade`;
    await sql`update company set mcp_enabled = true`;
    const webhooks = await import("../webhooks/index.ts");
    await webhooks.createWebhook(actor, { url: "http://127.0.0.1:1/haben", events: ["rechnung.bezahlt"] });
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    await konto();
    expect(await invoices.bezahltMelden()).toBe(0);
    await eingang([["06.10.26", "Nordwerk Software GmbH", `Rechnung ${r.number}`, "595,00"]]);
    expect(await invoices.bezahltMelden()).toBe(1);
    expect((await sql`select type, object_id from webhook_deliveries`).map((z) => [z.type, z.object_id])).toEqual([["rechnung.bezahlt", r.id]]);
  });

  it("das Ein- und Ausschalten steht im Änderungsprotokoll", async () => {
    await firma();
    const kontoId = await konto();
    const [name] = await sql<{ name: string }[]>`select name from bank_accounts where id = ${kontoId}`;
    await bank.updateAccount(actor, { id: kontoId, name: name!.name, autoAllocationEnabled: false });
    const protokoll = await sql<{ actor: string; alt: boolean; neu: boolean }[]>`
      select actor, (old_value->>'auto_allocation_enabled')::boolean as alt, (new_value->>'auto_allocation_enabled')::boolean as neu
        from audit_log where table_name = 'bank_accounts' and row_id = ${kontoId} and action = 'UPDATE' order by seq`;
    expect(protokoll).toEqual([
      { actor, alt: false, neu: true },
      { actor, alt: true, neu: false },
    ]);
  });

  it("ein Privatkonto nimmt die Einstellung nicht an, und der Wechsel zum Privatkonto schaltet sie aus", async () => {
    await firma();
    const kontoId = await konto();
    await bank.updateAccount(actor, { id: kontoId, name: "Privat", purpose: "privat" });
    const [nach] = await sql<{ auto_allocation_enabled: boolean }[]>`select auto_allocation_enabled from bank_accounts where id = ${kontoId}`;
    expect(nach!.auto_allocation_enabled).toBe(false);
    await expect(bank.updateAccount(actor, { id: kontoId, name: "Privat", autoAllocationEnabled: true })).rejects.toThrow(/nur an einem Bankkonto/);
  });

  it("eine Lieferung über die REST-API mit dem Recht bank:importieren bucht nichts, auch nicht im stündlichen Lauf", async () => {
    // Angriff: Ein Token, das laut Recht nur Umsätze liefert und nichts bucht, liefert einen erfundenen Eingang mit Nummer
    // und Betrag einer offenen Rechnung in ein Konto mit eingeschalteter Automatik; die Rechnung stünde dann als bezahlt da
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const kontoId = await konto();
    await bank.addExternalSource(actor, { accountId: kontoId, provider: "eigene-abo-plattform", externalAccountId: "konto-1", cutoverDate: "2026-10-02" });
    await sql`insert into "user"(id, name, email, role) values (${actor}, 'Testinhaber', 'inhaber@example.com', 'inhaber') on conflict do nothing`;
    const mcp = await import("../mcp/index.ts");
    const api = await import("../api/index.ts");
    await mcp.setMcpEnabled(actor, true);
    const { token } = await mcp.createMcpToken({ name: "Abo-Lieferung", days: 30, scopes: ["bank:importieren"] }, new Date(), actor);
    const lieferung = {
      contractVersion: 1,
      provider: "eigene-abo-plattform",
      externalAccountId: "konto-1",
      idempotencyKey: "angriff-1",
      fetchedAt: "2026-10-07T08:00:00+02:00",
      coverage: { from: "2026-10-02", to: "2026-10-06" },
      part: { fetchId: "angriff-1", index: 0, last: true },
      movements: [
        {
          sourceEventId: "E-1",
          component: "main",
          kind: "payment",
          bookingDate: "2026-10-06",
          amount: 595_00,
          currency: "EUR",
          counterpartyName: "Nordwerk Software GmbH",
          purpose: `Rechnung ${r.number}`,
        },
      ],
    };
    const antwort = await api.handleApiRequest(
      new Request("http://localhost:3000/api/v1/bankimporte", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(lieferung),
      }),
    );
    expect(antwort.status).toBe(201);
    await auto.automatischZuordnen({ einmalMelden: true });
    expect(await zuordnungen()).toEqual([]);
    const [rechnungJetzt] = await sql<{ status: string }[]>`select status from invoices where id = ${r.id}`;
    expect(rechnungJetzt!.status).toBe("final");
  }, 30_000);

  it("ein Umsatz der REST-API, den eine Person nach einem Konflikt als weiteren übernimmt, bleibt ohne Klick ein Vorschlag", async () => {
    // Angriff: Die Quelle liefert erst einen harmlosen Eingang, dann dasselbe Ereignis mit Nummer und Betrag einer offenen
    // Rechnung. Wer den Konflikt mit „als weiteren Umsatz übernehmen“ klärt, legt den Umsatz an (import_resolutions, keine
    // Zeile in import_movements), bestätigt aber keine Zuordnung
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const kontoId = await konto();
    await bank.addExternalSource(actor, { accountId: kontoId, provider: "eigene-abo-plattform", externalAccountId: "konto-1", cutoverDate: "2026-10-02" });
    const lieferung = (key: string, amount: number, purpose: string) => ({
      contractVersion: 1,
      provider: "eigene-abo-plattform",
      externalAccountId: "konto-1",
      idempotencyKey: key,
      fetchedAt: "2026-10-07T08:00:00+02:00",
      coverage: { from: "2026-10-02", to: "2026-10-06" },
      part: { fetchId: key, index: 0, last: true },
      movements: [
        {
          sourceEventId: "E-1",
          component: "main",
          kind: "payment",
          bookingDate: "2026-10-06",
          amount,
          currency: "EUR",
          counterpartyName: "Nordwerk Software GmbH",
          purpose,
        },
      ],
    });
    expect(await bank.importExternalBatch("api:t:Dienst", lieferung("harmlos", 1_00, "Spende"))).toMatchObject({ status: "ok" });
    expect(await bank.importExternalBatch("api:t:Dienst", lieferung("geaendert", 595_00, `Rechnung ${r.number}`))).toMatchObject({ status: "conflict" });
    const [offen] = await bank.openConflicts();
    await bank.resolveConflict(actor, { conflictId: offen!.id, decision: "add" });
    await auto.automatischZuordnen({ einmalMelden: true });
    expect(await zuordnungen()).toEqual([]);
    const [rechnungJetzt] = await sql<{ status: string }[]>`select status from invoices where id = ${r.id}`;
    expect(rechnungJetzt!.status).toBe("final");
  });

  it("ein Umsatz aus dem eigenen Abruf von Haben, den eine Person nach einem Konflikt als weiteren übernimmt, bucht die Automatik", async () => {
    // Gegenstück: Nur eine Klärung an einer externen Quelle hält die Automatik an, nicht eine am Abruf von Haben
    await firma();
    const { id: contactId } = await kunde();
    const r = await rechnung(contactId);
    const kontoId = await konto();
    const { db } = await import("../../db/index.ts");
    const abruf = async (fetchId: string, amount: string, purpose: string) => {
      const transactions: EbTransaction[] = [
        {
          entry_reference: "ER-1",
          transaction_amount: { currency: "EUR", amount },
          credit_debit_indicator: "CRDT",
          status: "BOOK",
          booking_date: "2026-10-06",
          debtor: { name: "Nordwerk Software GmbH" },
          remittance_information: [purpose],
        },
      ];
      const fenster = { transactions, balances: [], dateFrom: "2026-10-02", dateTo: "2026-10-06" };
      const input = {
        batch: enableBankingBatch({ externalAccountId: "hash-1", ...fenster, fetchedAt: "2026-10-07T08:00:00+02:00", fetchId }),
        binding: { provider: "enablebanking", externalAccountId: "hash-1", accountKind: "bank" as const },
        statement: enableBankingStatement({ account: { uid: "u", account_id: { iban: KONTO_IBAN }, name: "Girokonto" }, ...fenster }),
        eventOf: entryReferenceOf(transactions),
        source: { filename: `Abruf ${fetchId}`, sha256: fetchId.padEnd(64, "0") },
      };
      try {
        await db.transaction((t) => bank.storeBatch(t, input, kontoId));
      } catch (error) {
        await db.transaction((t) => bank.recordRefusedBatch(t, kontoId, input, error as BankError));
      }
    };
    await abruf("abruf-1", "1.00", "Spende");
    await abruf("abruf-2", "595.00", `Rechnung ${r.number}`);
    const [offen] = await bank.openConflicts();
    await bank.resolveConflict(actor, { conflictId: offen!.id, decision: "add" });
    await auto.automatischZuordnen({ einmalMelden: true });
    expect(await zuordnungen()).toEqual([{ purpose: `Rechnung ${r.number}`, kind: "invoice", amount: 595_00, invoice_id: r.id }]);
  });

  it("ein Fehler der Automatik lässt den Import nicht scheitern", async () => {
    await firma();
    await konto();
    await expect(auto.zuordnenNachImport(async () => Promise.reject(new Error("kaputt")))).resolves.toBeUndefined();
  });
});
