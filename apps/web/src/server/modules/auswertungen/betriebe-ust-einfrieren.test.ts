import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { EricGeprueftClient } from "../../test-eric.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

/*
 * Zahlungen ans Finanzamt nach der Abgabe der Anlage EÜR (#484, Stufe 3-1): Ein Einzelunternehmer mit den Betrieben Beratung
 * (Rückfall-Betrieb) und Photovoltaik. Die Abgabe (Übermittlung mit dem Fake-Client oder Vermerk) hält die Anteile der Zahlungen ans Finanzamt
 * fest, die im Jahr zählen; eine spätere Buchung im Jahr ändert sie nicht mehr. Die erwarteten Werte sind von Hand aus den Beträgen gerechnet.
 */

const TODAY = "2026-10-02";
const SCHLUESSEL = "ustZahlungenBetriebe";

type Kontenrahmen = "SKR03" | "SKR04";

describe.skipIf(!testDatabaseUrl)("Zahlungen ans Finanzamt einfrieren (Postgres, #484)", () => {
  let auswertung: typeof import("./betriebe-ust-zahlungen.ts");
  let bank: typeof import("../bank/index.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let documents: typeof import("../belege/documents.ts");
  let annual: typeof import("../jahreserklaerung/annual.ts");
  let vermerk: typeof import("../jahreserklaerung/vermerk.ts");
  let crypto: typeof import("../../crypto.ts");
  let sql: postgres.Sql;
  const actor = "betriebe-ust-einfrieren";
  let lauf = 0;
  let ber: string;
  let pv: string;
  let kost: { BER: string; PV: string; ALT: string };

  beforeAll(async () => {
    sql = await setupTestDb();
    auswertung = await import("./betriebe-ust-zahlungen.ts");
    bank = await import("../bank/index.ts");
    invoices = await import("../rechnungen/index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    documents = await import("../belege/documents.ts");
    annual = await import("../jahreserklaerung/annual.ts");
    vermerk = await import("../jahreserklaerung/vermerk.ts");
    crypto = await import("../../crypto.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function reset(kr: Kontenrahmen, versteuerung: "ist" | "soll") {
    await leeren(
      sql,
    )`truncate annual_submissions, year_closings, vat_return_filings, vat_return_submissions, vat_returns, vat_frequencies, vat_extensions, write_offs,
      allocations, bank_transactions, bank_imports, bank_accounts, external_imports, journal_lines, journal_entries, document_amounts, document_splits, documents,
      invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, cost_centers, betriebe, company cascade`;
    await sql`insert into company (id, name, rechtsform, mehrere_betriebe, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, kontenrahmen, versteuerung,
                                   datev_berater_nr, datev_mandant_nr, einkunftsart, taetigkeit)
      values (1, 'Testfirma', 'einzelunternehmen', true, 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '0941 1', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', ${kr}, ${versteuerung}, '29098', '55003', 'gewerbe', 'Beratung und Photovoltaik')`;
    await sql`insert into elster_certificates (filename, ciphertext) values ('test.pfx', ${crypto.encrypt(new Uint8Array([1, 2, 3]))})`;
    const betrieb = async (name: string, isFallback: boolean) =>
      (
        await sql<
          { id: string }[]
        >`insert into betriebe (name, einkunftsart, is_fallback, created_by) values (${name}, 'gewerbe', ${isFallback}, 'test') returning id`
      )[0]!.id;
    ber = await betrieb("Beratung", true);
    pv = await betrieb("Photovoltaik", false);
    const kostenstelle = async (code: string, betriebId: string | null) =>
      (
        await sql<
          { id: string }[]
        >`insert into cost_centers (dimension, code, name, betrieb_id, created_by) values ('kost1', ${code}, ${code}, ${betriebId}, 'test') returning id`
      )[0]!.id;
    kost = { BER: await kostenstelle("KBER", ber), PV: await kostenstelle("KPV", pv), ALT: await kostenstelle("KALT", null) };
  }

  /** Ein Umsatz auf dem Konto: Betrag mit Vorzeichen in Cent */
  async function umsatz(datum: string, betrag: number) {
    const euro = (Math.abs(betrag) / 100).toFixed(2).replace(".", ",");
    const [jahr, monat, tag] = datum.split("-");
    const csv =
      `"Girokonto";"DE89 3704 0044 0532 0130 00"\n\n` +
      `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
      `"${tag}.${monat}.${jahr!.slice(2)}";"${tag}.${monat}.${jahr!.slice(2)}";"Gebucht";"Finanzamt";"Testfirma";"Zahlung ${++lauf}";"${betrag < 0 ? "Ausgang" : "Eingang"}";"DE02100100100006820101";"${betrag < 0 ? "-" : ""}${euro}";"";"";""\n`;
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: `ust-${lauf}.csv` }, null);
    return (await sql`select id from bank_transactions where purpose = ${`Zahlung ${lauf}`}`)[0]!.id as string;
  }

  /** Rechnung über `netto` Cent zu 19 % in einem Betrieb (Soll: gebucht zum Rechnungsdatum); bei Ist `bezahlt` in Teilen am angegebenen Tag */
  async function rechnung(datum: string, netto: number, betrieb: keyof typeof kost, bezahlt: [string, number][] = []) {
    const kontakt = await stammdaten.createContact(actor, {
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
      lines: [{ description: "Leistung", quantity: 1000, unit: "Psch.", unitPrice: netto, taxRate: 1900, kost1Id: kost[betrieb] }],
    } as never);
    const rechnung = await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    for (const [tag, betrag] of bezahlt) {
      await bank.allocate(actor, { kind: "invoice", transactionId: await umsatz(tag, betrag), invoiceId: rechnung.id, amount: betrag });
    }
  }

  /** Beleg über `netto` Cent mit 19 % Vorsteuer im Betrieb Photovoltaik */
  async function beleg(datum: string, netto: number) {
    lauf++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, lauf % 256, Math.floor(lauf / 256), 91]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `ust-${lauf}.jpg` });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Stadtwerke Beispiel GmbH",
        supplierUstId: "",
        invoiceNumber: `U-${lauf}`,
        documentDate: datum,
        dueDate: null,
        payment: "bank",
        note: "",
        category: "software",
        amounts: [{ taxRate: 1900, net: netto, tax: Math.round(netto * 0.19) }],
        positions: [{ category: "software", taxRate: 1900, net: netto, kost1Id: kost.PV }],
      } as never),
    );
    await documents.bookDocument(actor, id);
  }

  /** Eine abgegebene (vermerkte) Voranmeldung mit festgelegter Kz 83 und Kz 39; `berichtigt` ist die berichtigte Anmeldung, jede neue ist die zuletzt abgegebene */
  async function vermerkt(year: number, month: number, kz83: number, kz39 = 0, berichtigt: string | null = null) {
    return sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'test', true)`;
      const [r] = await tx<{ id: string }[]>`insert into vat_returns (year, month, status, source, kz83, kz39, sent_at, berichtigt, corrects_id)
        values (${year}, ${month}, 'sent', 'berechnet', ${kz83}, ${kz39}, now() + make_interval(secs => ${++lauf}), ${berichtigt !== null}, ${berichtigt}) returning id`;
      return r!.id;
    });
  }

  /** Zahlung (negativ) oder Erstattung (positiv) im Bankabgleich der Voranmeldung zugeordnet */
  async function zahlung(vatReturnId: string, datum: string, betrag: number) {
    const transactionId = await umsatz(datum, betrag);
    await bank.allocate(actor, { kind: "ustva", transactionId, vatReturnId, amount: betrag });
    return transactionId;
  }

  const ergebnis = async (year: number) => (await auswertung.betriebeUstZahlungen(year))!;
  const summe = (r: Awaited<ReturnType<typeof ergebnis>>) => r.betriebe.reduce((s, b) => s + b.gezahlt - b.erstattet, 0);

  /** Die Anlage EÜR `year` über Haben übermitteln (Fake-Client, kein ERiC); `berichtigung` für die zweite Abgabe im Jahr */
  async function senden(year: number, berichtigung = false) {
    const client = new EricGeprueftClient();
    const lokal = { validate: client.validate.bind(client), send: client.send.bind(client), fetchPostfach: client.fetchPostfach.bind(client) };
    const r = await annual.submitAnnual(actor, "euer", year, lokal, { kind: "send", pin: "1234", herstellerId: "12345", today: TODAY, berichtigung });
    expect(r.ok).toBe(true);
  }

  /** Die Anlage EÜR `year` außerhalb von Haben abgegeben und vermerkt */
  async function vermerken(year: number) {
    const gewinn = (await annual.euerYear(year)).gewinn;
    await vermerk.vermerkeJahresabgabe(
      actor,
      "euer",
      year,
      {
        filedOn: `${year + 1}-02-01`,
        transferTicket: "1234567890123",
        amount: gewinn,
        note: "Mit der Steuerberatung abgegeben",
      },
      TODAY,
    );
  }

  /** Prüflauf, Testübermittlung oder Übermittlung der Anlage EÜR `year`; `scheitert`: ELSTER lehnt die Übermittlung ab */
  async function abgabe(year: number, kind: "validate" | "test" | "send", scheitert = false) {
    const client = new EricGeprueftClient();
    const send = scheitert
      ? async (...args: Parameters<typeof client.send>) => ({ ...(await client.send(...args)), ok: false, code: 610301200, message: "Abgelehnt" })
      : client.send.bind(client);
    const lokal = { validate: client.validate.bind(client), send, fetchPostfach: client.fetchPostfach.bind(client) };
    return annual.submitAnnual(actor, "euer", year, lokal, { kind, pin: "1234", herstellerId: "12345", today: TODAY });
  }

  /** Die gespeicherten Anteile der Abgaben (Zuordnung zu Betrieb zu Cent) in der Reihenfolge der Abgaben; null: der Schlüssel fehlt */
  async function gespeichert() {
    const rows = await sql<{ figures: Record<string, unknown> }[]>`select figures from annual_submissions
      where form = 'euer' and ok and kind in ('send', 'vermerk') order by created_at`;
    return rows.map((r) => (r.figures[SCHLUESSEL] ?? null) as Record<string, Record<string, number>> | null);
  }

  const betriebe = (r: Awaited<ReturnType<typeof ergebnis>>) => r.betriebe.map((b) => [b.name, b.gezahlt / 100, b.erstattet / 100]);

  /**
   * November 2025: Beratung 190 € Zahllast, Photovoltaik 95 € Vorsteuer, Kz 83 95 €, am 15. Dezember gezahlt. Nach der Formel trägt Beratung
   * 190 €, Photovoltaik erstattet 95 €.
   */
  async function novemberGezahlt() {
    await reset("SKR03", "soll");
    await rechnung("2025-11-10", 100_000, "BER");
    await beleg("2025-11-12", 50_000);
    await zahlung(await vermerkt(2025, 11, 9_500), "2025-12-15", -9_500);
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 190, 0],
      ["Photovoltaik", 0, 95],
    ]);
  }

  describe.each([["senden"], ["vermerken"]] as const)("SKR03, Soll: Abgabe durch %s", (wie) => {
    it("eine Buchung nach der Abgabe ändert die Aufteilung des Jahres nicht; die Abschlusszahlung des Folgejahres trägt den Unterschied", async () => {
      await novemberGezahlt();
      await (wie === "senden" ? senden(2025) : vermerken(2025));
      const abgegeben = await ergebnis(2025);
      // Eine Vorsteuer mehr im November: ohne Abgabe teilte Haben die Zahlung neu (Photovoltaik erstattet 190 €, Beratung zahlt 285 €)
      await beleg("2025-11-20", 50_000);
      const danach = await ergebnis(2025);
      expect(betriebe(danach)).toEqual([
        ["Beratung", 190, 0],
        ["Photovoltaik", 0, 95],
      ]);
      expect(danach.betriebe.map((b) => b.zahlungen.map((z) => z.anteil))).toEqual(abgegeben.betriebe.map((b) => b.zahlungen.map((z) => z.anteil)));
      expect(danach.betriebe.flatMap((b) => b.zahlungen).every((z) => z.eingefroren)).toBe(true);
      expect(Object.values((await gespeichert())[0]!)).toEqual([{ [ber]: 19_000, [pv]: -9_500 }]);
      // Eigene Zahllast 2025 jetzt Beratung 190 €, Photovoltaik −190 €; zugeordnet sind 190 € und −95 €: die Erstattung des Abschlusses
      // (95 €) gehört ganz Photovoltaik, Beratung nichts
      await bank.allocate(actor, {
        kind: "steuer",
        transactionId: await umsatz("2026-03-10", 9_500),
        amount: 9_500,
        steuer: { art: "ust", jahr: 2025, posten: "steuer" },
      });
      const r2026 = await ergebnis(2026);
      expect(betriebe(r2026)).toEqual([
        ["Beratung", 0, 0],
        ["Photovoltaik", 0, 95],
      ]);
      expect(r2026.betriebe.flatMap((b) => b.zahlungen).every((z) => !z.eingefroren)).toBe(true);
    }, 60_000);
  });

  it("Zehn-Tage-Regel: die Dezember-Vorauszahlung vom 8. Januar gehört 2025 an; die eingefrorenen Anteile folgen ihr", async () => {
    await reset("SKR03", "soll");
    await rechnung("2025-12-10", 100_000, "BER");
    await beleg("2025-12-12", 50_000);
    await zahlung(await vermerkt(2025, 12, 9_500), "2026-01-08", -9_500);
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 190, 0],
      ["Photovoltaik", 0, 95],
    ]);
    expect(betriebe(await ergebnis(2026))).toEqual([
      ["Beratung", 0, 0],
      ["Photovoltaik", 0, 0],
    ]);
    await senden(2025);
    await beleg("2025-12-20", 50_000);
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 190, 0],
      ["Photovoltaik", 0, 95],
    ]);
    expect(betriebe(await ergebnis(2026))).toEqual([
      ["Beratung", 0, 0],
      ["Photovoltaik", 0, 0],
    ]);
    expect(Object.values((await gespeichert())[0]!)).toEqual([{ [ber]: 19_000, [pv]: -9_500 }]);
  }, 60_000);

  it("eine zweite Abgabe im selben Jahr (Berichtigung wegen IAB) rechnet mit den festen Anteilen und speichert dieselben", async () => {
    await novemberGezahlt();
    await senden(2025);
    await beleg("2025-11-20", 50_000);
    const { iabErfassen } = await import("../buchhaltung/iab.ts");
    await iabErfassen(actor, { jahr: 2025, art: "neu", betrag: 150_000, kosten: 300_000, gewinn: 100_000, bestandVollstaendig: true });
    await senden(2025, true);
    const [erste, zweite] = await gespeichert();
    expect(Object.values(erste!)).toEqual([{ [ber]: 19_000, [pv]: -9_500 }]);
    expect(zweite).toEqual(erste);
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 190, 0],
      ["Photovoltaik", 0, 95],
    ]);
  }, 60_000);

  /** Wie novemberGezahlt, aber ohne Bezug zugeordnet: Die Zahlung trifft den Posten November genau und gehört so zu seinem Zeitraum */
  async function novemberOhneBezug() {
    await reset("SKR03", "soll");
    await rechnung("2025-11-10", 100_000, "BER");
    await beleg("2025-11-12", 50_000);
    const november = await vermerkt(2025, 11, 9_500);
    await bank.allocate(actor, { kind: "ustVorauszahlung", transactionId: await umsatz("2025-12-15", -9_500), amount: -9_500 });
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 190, 0],
      ["Photovoltaik", 0, 95],
    ]);
    await senden(2025);
    return november;
  }

  it("eine eingefrorene Zahlung ohne Bezug, die nach der Abgabe aufgehoben wird, bleibt im abgegebenen Jahr wie abgegeben", async () => {
    await novemberOhneBezug();
    // Die Aufhebung nimmt dem Original den Treffer (vatPayments lässt aufgehobene Zahlungen weg): ohne Konto
    const [zuordnung] = await sql<{ id: string }[]>`select id from allocations where kind = 'ustVorauszahlung' and reverses_id is null`;
    await bank.reverseAllocation(actor, zuordnung!.id, "2026-01-20");
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 190, 0],
      ["Photovoltaik", 0, 95],
    ]);
    // Die Aufhebung 2026 trägt die negierten festen Anteile in den Zeilen des Originals (#651); Σ = Saldo der gemeinsamen EÜR (−95 €)
    const r2026 = await ergebnis(2026);
    expect(betriebe(r2026)).toEqual([
      ["Beratung", -190, 0],
      ["Photovoltaik", 0, -95],
    ]);
    expect(summe(r2026)).toBe(-9_500);
  }, 60_000);

  it("eine eingefrorene Zahlung ohne Bezug, deren Posten eine spätere Berichtigung verrechnet, bleibt im abgegebenen Jahr wie abgegeben", async () => {
    const november = await novemberOhneBezug();
    // Nachgebucht und berichtigt (Kz 83 95 € → 0 €): Der Posten der Berichtigung (−95 €) verrechnet den ersten, die Zahlung trifft keinen mehr
    await beleg("2025-11-20", 50_000);
    await vermerkt(2025, 11, 0, 0, november);
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 190, 0],
      ["Photovoltaik", 0, 95],
    ]);
  }, 60_000);

  it("ohne eingeschaltete Betriebe schreibt die Abgabe den Schlüssel nicht", async () => {
    await novemberGezahlt();
    await sql`update company set mehrere_betriebe = false`;
    expect(await auswertung.betriebeUstZahlungen(2025)).toBeNull();
    await senden(2025);
    const [zeile] = await sql<{ figures: Record<string, unknown> }[]>`select figures from annual_submissions where form = 'euer' and kind = 'send'`;
    expect(Object.keys(zeile!.figures)).not.toContain(SCHLUESSEL);
  }, 60_000);

  it("SKR04, Ist: eine Rechnung nach der Abgabe ändert die Aufteilung des Jahres nicht", async () => {
    await reset("SKR04", "ist");
    await rechnung("2025-11-10", 100_000, "BER", [["2025-11-15", 119_000]]);
    await rechnung("2025-11-11", 100_000, "PV", [["2025-11-16", 119_000]]);
    // Kz 83 190 €: die Photovoltaik trägt ihre 190 €, Beratung nichts
    await zahlung(await vermerkt(2025, 11, 19_000), "2025-12-15", -19_000);
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 0, 0],
      ["Photovoltaik", 190, 0],
    ]);
    await senden(2025);
    await rechnung("2025-11-20", 100_000, "PV", [["2025-11-25", 119_000]]);
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 0, 0],
      ["Photovoltaik", 190, 0],
    ]);
  }, 60_000);

  it("Gegenprobe: Prüflauf und Testübermittlung halten nichts fest; eine Buchung danach teilt das Jahr neu", async () => {
    await novemberGezahlt();
    expect((await abgabe(2025, "validate")).ok).toBe(true);
    expect((await abgabe(2025, "test")).ok).toBe(true);
    // Beide Läufe speichern den Schlüssel mit (prepare), gelten aber nicht als Abgabe
    const [zaehlung] = await sql<
      { n: number }[]
    >`select count(*)::int as n from annual_submissions where figures ? ${SCHLUESSEL} and kind in ('validate', 'test')`;
    expect(zaehlung?.n).toBe(2);
    await beleg("2025-11-20", 50_000);
    // Photovoltaik jetzt −190 € Zahllast im November: die Zahlung von 95 € gibt ihr −190 €, Beratung 285 €
    const r = await ergebnis(2025);
    expect(betriebe(r)).toEqual([
      ["Beratung", 285, 0],
      ["Photovoltaik", 0, 190],
    ]);
    expect(r.betriebe.flatMap((b) => b.zahlungen).some((z) => z.eingefroren)).toBe(false);
  }, 60_000);

  it("Gegenprobe: eine abgelehnte Übermittlung hält nichts fest; eine Buchung danach teilt das Jahr neu", async () => {
    await novemberGezahlt();
    expect((await abgabe(2025, "send", true)).ok).toBe(false);
    const [zaehlung] = await sql<{ n: number }[]>`select count(*)::int as n from annual_submissions where figures ? ${SCHLUESSEL} and kind = 'send' and not ok`;
    expect(zaehlung?.n).toBe(1);
    await beleg("2025-11-20", 50_000);
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 285, 0],
      ["Photovoltaik", 0, 190],
    ]);
  }, 60_000);

  it("Aufhebung im abgegebenen Jahr, Original in einem Jahr ohne feste Aufteilung: eine spätere Buchung beim Original ändert das abgegebene Jahr nicht", async () => {
    await novemberGezahlt();
    // Die Anlage EÜR 2025 ist vor dieser Regel vermerkt (ohne Schlüssel): 2025 teilt Haben weiter nach dem heutigen Journal
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'test', true)`;
      await tx`insert into annual_submissions (form, year, kind, ok, code, message, transfer_ticket, filed_on, figures, request_xml, response_xml, server_response_xml)
        values ('euer', 2025, 'vermerk', true, 0, 'Außerhalb von Haben abgegeben', 'alt-2025', '2026-02-01', '{}'::jsonb, '', '', '')`;
    });
    const [original] = await sql<{ id: string }[]>`select id from allocations where kind = 'ustVorauszahlung' and reverses_id is null`;
    await bank.reverseAllocation(actor, original!.id, "2026-01-20");
    // 2026: die Aufhebung der Zahlung von 95 € steht mit umgekehrtem Vorzeichen in den Zeilen des Originals (#651)
    const vorher = await ergebnis(2026);
    expect(betriebe(vorher)).toEqual([
      ["Beratung", -190, 0],
      ["Photovoltaik", 0, -95],
    ]);
    expect(summe(vorher)).toBe(-9_500);
    // Die Anlage EÜR 2026 wird vermerkt und hält die Aufhebung fest (Beratung −190 €, Photovoltaik 95 €)
    const gewinn = (await annual.euerYear(2026)).gewinn;
    await vermerk.vermerkeJahresabgabe(
      actor,
      "euer",
      2026,
      { filedOn: "2027-02-01", transferTicket: "1234567890126", amount: gewinn, note: "Mit der Steuerberatung abgegeben" },
      "2027-03-01",
    );
    expect(Object.values((await gespeichert()).at(-1)!)).toEqual([{ [ber]: -19_000, [pv]: 9_500 }]);
    // Danach eine Rechnung der Photovoltaik im November 2025 (95 € Umsatzsteuer): Ihre Zahllast im November ist jetzt 0 €, das
    // Original (2025, nicht fest) gibt ihr 0 €. Das abgegebene Jahr 2026 bleibt, wie es abgegeben ist; Σ = Saldo der gemeinsamen EÜR
    await rechnung("2025-11-25", 50_000, "PV");
    const danach = await ergebnis(2026);
    expect(betriebe(danach)).toEqual([
      ["Beratung", -190, 0],
      ["Photovoltaik", 0, -95],
    ]);
    expect(summe(danach)).toBe(danach.saldo);
  }, 60_000);

  it("Teilzahlungen im Januar: die feste vom 5. Januar (Zehn-Tage-Regel, 2025) zählt vor der nicht festen vom 20. Januar, die eine spätere Buchung ausgleicht", async () => {
    await reset("SKR03", "soll");
    await rechnung("2025-12-10", 100_000, "BER");
    await beleg("2025-12-12", 50_000);
    const dezember = await vermerkt(2025, 12, 9_500);
    // Die vom 20. Januar (2026, nicht fest) ist zuerst zugeordnet, die vom 5. Januar (2025) danach
    await zahlung(dezember, "2026-01-20", -4_000);
    await zahlung(dezember, "2026-01-05", -5_500);
    await senden(2025);
    expect(Object.values((await gespeichert())[0]!)).toEqual([{ [ber]: 11_000, [pv]: -5_500 }]);
    // Photovoltaik jetzt 190 € Vorsteuer im Dezember: Die feste Zahlung bleibt (Photovoltaik −55 €), die vom 20. Januar bekommt den ganzen Rest (−135 €)
    await beleg("2025-12-20", 50_000);
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 110, 0],
      ["Photovoltaik", 0, 55],
    ]);
    expect(betriebe(await ergebnis(2026))).toEqual([
      ["Beratung", 175, 0],
      ["Photovoltaik", 0, 135],
    ]);
  }, 60_000);
  /** Die Anlage EÜR `year` ohne eingeschaltete Betriebe vermerkt (ohne Schlüssel, wie jede Abgabe vor dieser Regel); danach Betriebe wieder an */
  async function ohneBetriebeVermerkt(year: number) {
    await sql`update company set mehrere_betriebe = false`;
    await vermerken(year);
    await sql`update company set mehrere_betriebe = true`;
  }

  /** Die Anlage EÜR 2026 vermerkt (nach der Abgabe 2025) */
  async function vermerkt2026() {
    const gewinn = (await annual.euerYear(2026)).gewinn;
    await vermerk.vermerkeJahresabgabe(
      actor,
      "euer",
      2026,
      { filedOn: "2027-02-01", transferTicket: "1234567890126", amount: gewinn, note: "Mit der Steuerberatung abgegeben" },
      "2027-03-01",
    );
  }

  it("Review R2: Abschluss 2024, 2025 gezahlt und 2026 aufgehoben; der Vermerk 2026 ändert das nicht feste Jahr 2025 nicht", async () => {
    await reset("SKR03", "soll");
    await rechnung("2024-11-10", 100_000, "BER");
    await beleg("2024-11-12", 50_000);
    // Zahllast 2024: Beratung 190 €, Photovoltaik −95 €. Die Abschlusszahlung 2024 über 95 € am 10.03.2025 gibt Photovoltaik −95 €, Beratung 190 €
    await bank.allocate(actor, {
      kind: "steuer",
      transactionId: await umsatz("2025-03-10", -9_500),
      amount: -9_500,
      steuer: { art: "ust", jahr: 2024, posten: "steuer" },
    });
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 190, 0],
      ["Photovoltaik", 0, 95],
    ]);
    await ohneBetriebeVermerkt(2025);
    const [original] = await sql<{ id: string }[]>`select id from allocations where kind = 'steuer' and reverses_id is null`;
    await bank.reverseAllocation(actor, original!.id, "2026-01-20");
    const vorher = await ergebnis(2025);
    expect(betriebe(vorher)).toEqual([
      ["Beratung", 190, 0],
      ["Photovoltaik", 0, 95],
    ]);
    expect(betriebe(await ergebnis(2026))).toEqual([
      ["Beratung", -190, 0],
      ["Photovoltaik", 0, -95],
    ]);
    // Die Anlage EÜR 2026 hält die Aufhebung fest (Beratung −190 €, Photovoltaik 95 €). Am Journal ändert sich nichts: 2025 bleibt, wie es war
    await vermerkt2026();
    expect(Object.values((await gespeichert()).at(-1)!)).toEqual([{ [ber]: -19_000, [pv]: 9_500 }]);
    expect(betriebe(await ergebnis(2025))).toEqual(betriebe(vorher));
  }, 60_000);

  it("Review R2: Original in einem Jahr ohne feste Aufteilung, Aufhebung fest; nach einer Buchung teilt Haben das Original nach dem heutigen Journal", async () => {
    await novemberGezahlt();
    await ohneBetriebeVermerkt(2025);
    const [original] = await sql<{ id: string }[]>`select id from allocations where kind = 'ustVorauszahlung' and reverses_id is null`;
    await bank.reverseAllocation(actor, original!.id, "2026-01-20");
    await vermerkt2026();
    expect(Object.values((await gespeichert()).at(-1)!)).toEqual([{ [ber]: -19_000, [pv]: 9_500 }]);
    // Rechnung der Photovoltaik im November 2025 (95 € Umsatzsteuer): Zahllast November jetzt Beratung 190 €, Photovoltaik 0 €, Kz 83 weiter 95 €.
    // 2025 ist nicht fest: Die Zahlung von 95 € trägt Photovoltaik 0 €, Beratung 95 €
    await rechnung("2025-11-25", 50_000, "PV");
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 95, 0],
      ["Photovoltaik", 0, 0],
    ]);
  }, 60_000);
  it("Review R2, Gegenprobe: Abschluss in zwei Teilen, die feste Teilzahlung zuletzt zugeordnet; die nicht feste gleicht eine Buchung danach aus", async () => {
    await reset("SKR03", "soll");
    await rechnung("2024-11-10", 100_000, "BER");
    await beleg("2024-11-12", 50_000);
    const abschluss = async (datum: string, betrag: number) =>
      bank.allocate(actor, {
        kind: "steuer",
        transactionId: await umsatz(datum, betrag),
        amount: betrag,
        steuer: { art: "ust", jahr: 2024, posten: "steuer" },
      });
    // Zahllast 2024: Beratung 190 €, Photovoltaik −95 €. Der Abschluss (95 €) in zwei Teilen; die vom 10.03.2026 ist zuerst zugeordnet und trägt
    // als erste Zahlung das ganze Ziel (Photovoltaik −95 €, Beratung 135 €), die vom 10.03.2025 nur noch Beratung 55 €
    await abschluss("2026-03-10", -4_000);
    await abschluss("2025-03-10", -5_500);
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 55, 0],
      ["Photovoltaik", 0, 0],
    ]);
    await senden(2025);
    // Photovoltaik 2024 jetzt −190 €: Die feste Zahlung bleibt, die vom 10.03.2026 (40 €) trägt Photovoltaik −190 €, Beratung 230 €
    await beleg("2024-11-20", 50_000);
    expect(betriebe(await ergebnis(2025))).toEqual([
      ["Beratung", 55, 0],
      ["Photovoltaik", 0, 0],
    ]);
    expect(betriebe(await ergebnis(2026))).toEqual([
      ["Beratung", 230, 0],
      ["Photovoltaik", 0, 190],
    ]);
  }, 60_000);
});
