import { parseDatevBuchungsstapel } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

/*
 * Zahlungen ans Finanzamt je Betrieb (#484, Stufe 2b): Ein Einzelunternehmer mit den Betrieben Beratung (Rückfall-Betrieb) und
 * Photovoltaik. Gebucht wird über die Module wie im Betrieb; die Voranmeldungen stehen als abgegeben (vermerkt) in vat_returns, damit die Kz 83
 * unabhängig von den Buchungen festliegt. Die erwarteten Werte sind von Hand aus den Beträgen gerechnet, nicht aus der Auswertung.
 */

/** Zählt die Aufrufe von betriebeUmsatzsteuer (der ganze Bericht) und von kennzahlenJeKost1 je Zeitraum (das Journal je KOST1) */
const aufrufe = { betriebeUmsatzsteuer: 0, kennzahlenJeKost1: new Map<string, number>() };
vi.mock("./betriebe-umsatzsteuer.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("./betriebe-umsatzsteuer.ts")>();
  return {
    ...original,
    betriebeUmsatzsteuer: (...args: Parameters<typeof original.betriebeUmsatzsteuer>) => {
      aufrufe.betriebeUmsatzsteuer++;
      return original.betriebeUmsatzsteuer(...args);
    },
  };
});
vi.mock("../umsatzsteuer/vat-journal.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../umsatzsteuer/vat-journal.ts")>();
  return {
    ...original,
    kennzahlenJeKost1: (...args: Parameters<typeof original.kennzahlenJeKost1>) => {
      const zeitraum = `${args[0].year}-${args[0].month}`;
      aufrufe.kennzahlenJeKost1.set(zeitraum, (aufrufe.kennzahlenJeKost1.get(zeitraum) ?? 0) + 1);
      return original.kennzahlenJeKost1(...args);
    },
  };
});

type Kontenrahmen = "SKR03" | "SKR04";

describe.skipIf(!testDatabaseUrl)("Zahlungen ans Finanzamt je Betrieb (Postgres, #484)", { timeout: 30_000 }, () => {
  let auswertung: typeof import("./betriebe-ust-zahlungen.ts");
  let bank: typeof import("../bank/index.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let documents: typeof import("../belege/documents.ts");
  let reports: typeof import("./reports.ts");
  let datev: typeof import("./datev-export.ts");
  let figures: typeof import("../umsatzsteuer/index.ts");
  let sql: postgres.Sql;
  const actor = "betriebe-ust-zahlungen";
  let lauf = 0;
  let pv: string;
  let kost: { BER: string; PV: string; ALT: string };

  beforeAll(async () => {
    sql = await setupTestDb();
    auswertung = await import("./betriebe-ust-zahlungen.ts");
    bank = await import("../bank/index.ts");
    invoices = await import("../rechnungen/index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    documents = await import("../belege/documents.ts");
    reports = await import("./reports.ts");
    datev = await import("./datev-export.ts");
    figures = await import("../umsatzsteuer/index.ts");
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
                                   datev_berater_nr, datev_mandant_nr)
      values (1, 'Testfirma', 'einzelunternehmen', true, 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '0941 1', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', ${kr}, ${versteuerung}, '29098', '55003')`;
    const betrieb = async (name: string, isFallback: boolean) =>
      (
        await sql<
          { id: string }[]
        >`insert into betriebe (name, einkunftsart, is_fallback, created_by) values (${name}, 'gewerbe', ${isFallback}, 'test') returning id`
      )[0]!.id;
    const ber = await betrieb("Beratung", true);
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

  /** Sondervorauszahlung des Jahres angemeldet und am `datum` gezahlt */
  async function sondervorauszahlung(jahr: number, datum: string, betrag: number) {
    await sql`insert into vat_extensions (year, active, sondervorauszahlung) values (${jahr}, true, ${betrag})`;
    await bank.allocate(actor, { kind: "sondervorauszahlung", transactionId: await umsatz(datum, -betrag), amount: -betrag });
  }

  const ergebnis = async (year: number) => (await auswertung.betriebeUstZahlungen(year))!;
  /** Zeilen „gezahlt“ und „erstattet“ eines Betriebs in Euro */
  const zeile = (r: Awaited<ReturnType<typeof ergebnis>>, name: string) => {
    const b = r.betriebe.find((x) => x.name === name)!;
    return { gezahlt: b.gezahlt / 100, erstattet: b.erstattet / 100 };
  };
  /** Der Saldo der gemeinsamen EÜR: gezahlte minus erstattete Umsatzsteuer */
  async function euerSaldo(year: number) {
    const e = await reports.euerForYear(year);
    const betrag = (key: string) => [...e.einnahmen, ...e.ausgaben].find((l) => l.key === key)?.amount ?? 0;
    return betrag("gezahlteUst") - betrag("erstatteteUst");
  }
  const summe = (r: Awaited<ReturnType<typeof ergebnis>>) => r.betriebe.reduce((s, b) => s + b.gezahlt - b.erstattet, 0);

  describe.each([["SKR03", "soll"] as const, ["SKR04", "soll"] as const])("%s, %s: Erstattung, spätere Buchung, Aufhebung", (kr, versteuerung) => {
    it("teilt die Erstattung nach der Zahllast je Betrieb: Beratung zahlt 190 € (Zeile 59), Photovoltaik bekommt 285 € (Zeile 18)", async () => {
      await reset(kr, versteuerung);
      await rechnung("2026-01-10", 100_000, "BER");
      await beleg("2026-01-12", 150_000);
      const januar = await vermerkt(2026, 1, -9_500);
      await zahlung(januar, "2026-02-20", 9_500);
      const r = await ergebnis(2026);
      expect(r.zeilen).toEqual({ erstattet: 18, gezahlt: 59 });
      expect(zeile(r, "Beratung")).toEqual({ gezahlt: 190, erstattet: 0 });
      expect(zeile(r, "Photovoltaik")).toEqual({ gezahlt: 0, erstattet: 285 });
      expect(r.betriebe.map((b) => [b.name, b.zahllast / 100])).toEqual([
        ["Beratung", 190],
        ["Photovoltaik", -285],
      ]);
      expect(r.saldo).toBe(-9_500);
      expect(await euerSaldo(2026)).toBe(-9_500);
      expect(summe(r)).toBe(-9_500);
    });

    it("teilt nach einer späteren Buchung ohne Berichtigung neu; die Summe bleibt der Saldo der gemeinsamen EÜR", async () => {
      await beleg("2026-01-20", 50_000);
      const r = await ergebnis(2026);
      expect(zeile(r, "Beratung")).toEqual({ gezahlt: 285, erstattet: 0 });
      expect(zeile(r, "Photovoltaik")).toEqual({ gezahlt: 0, erstattet: 380 });
      expect(summe(r)).toBe(await euerSaldo(2026));
    });

    it("eine aufgehobene und neu zugeordnete Zahlung ergibt dieselben Anteile; die Aufhebung steht in der Zeile des Originals", async () => {
      const vorher = await ergebnis(2026);
      const [zuordnung] = await sql<{ id: string }[]>`select id from allocations where kind = 'ustVorauszahlung' and reverses_id is null`;
      await bank.reverseAllocation(actor, zuordnung!.id);
      const aufgehoben = await ergebnis(2026);
      expect(zeile(aufgehoben, "Beratung")).toEqual({ gezahlt: 0, erstattet: 0 });
      expect(zeile(aufgehoben, "Photovoltaik")).toEqual({ gezahlt: 0, erstattet: 0 });
      const [umsatzZeile] = await sql<{ transaction_id: string }[]>`select transaction_id from allocations where id = ${zuordnung!.id}`;
      const [januar] = await sql<{ id: string }[]>`select id from vat_returns where year = 2026 and month = 1`;
      await bank.allocate(actor, { kind: "ustva", transactionId: umsatzZeile!.transaction_id, vatReturnId: januar!.id, amount: 9_500 });
      const neu = await ergebnis(2026);
      expect(neu.betriebe.map((b) => [b.name, b.gezahlt, b.erstattet])).toEqual(vorher.betriebe.map((b) => [b.name, b.gezahlt, b.erstattet]));
      expect(neu.saldo).toBe(await euerSaldo(2026));
    });
  });

  it("vermerkt, dann nachgebucht: je Betrieb gezahlt minus erstattet ist seine eigene Zahllast, auch ohne Abschlusszahlung", async () => {
    await reset("SKR03", "soll");
    // Januar bis März als abgegeben eingetragen, bevor die Rechnungen und Belege der Monate gebucht sind
    const anmeldungen = await Promise.all([1, 2, 3].map((m) => vermerkt(2026, m, 9_500)));
    for (const monat of [1, 2, 3]) {
      await rechnung(`2026-0${monat}-10`, 100_000, "BER");
      await beleg(`2026-0${monat}-12`, 50_000);
    }
    for (const [i, id] of anmeldungen.entries()) await zahlung(id, `2026-0${i + 2}-15`, -9_500);
    const r = await ergebnis(2026);
    expect(zeile(r, "Beratung")).toEqual({ gezahlt: 570, erstattet: 0 });
    expect(zeile(r, "Photovoltaik")).toEqual({ gezahlt: 0, erstattet: 285 });
    expect(r.betriebe.map((b) => b.zahllast / 100)).toEqual([570, -285]);
    expect(r.saldo).toBe(28_500);
    expect(summe(r)).toBe(await euerSaldo(2026));
  });

  it("SKR04 Ist: die Zahlung für Dezember am 8. Januar zählt im Jahr davor (Zeile 58 im Vordruck 2025), nicht im Jahr der Zahlung (Zeile 59)", async () => {
    await reset("SKR04", "ist");
    await rechnung("2025-12-05", 100_000, "PV", [
      ["2025-12-10", 59_500],
      ["2025-12-20", 59_500],
    ]);
    const dezember = await vermerkt(2025, 12, 19_000);
    await zahlung(dezember, "2026-01-08", -19_000);
    const r2025 = await ergebnis(2025);
    expect(r2025.zeilen).toEqual({ erstattet: 18, gezahlt: 58 });
    expect(zeile(r2025, "Photovoltaik")).toEqual({ gezahlt: 190, erstattet: 0 });
    expect(zeile(r2025, "Beratung")).toEqual({ gezahlt: 0, erstattet: 0 });
    const r2026 = await ergebnis(2026);
    expect(r2026.zeilen).toEqual({ erstattet: 18, gezahlt: 59 });
    expect(summe(r2026)).toBe(0);
    expect(summe(r2025)).toBe(await euerSaldo(2025));
  });

  it("Sondervorauszahlung mit Dauerfristverlängerung: nach den Anteilen des Vorjahres, im Dezember mit denselben angerechnet, über zwei EÜR-Jahre", async () => {
    await reset("SKR03", "soll");
    // Vorjahr: Zahllast Dezember 2025 Beratung 190 €, Photovoltaik 570 €, Kz 83 760 €: Anteil der Photovoltaik 75 %
    await rechnung("2025-12-10", 100_000, "BER");
    await rechnung("2025-12-11", 300_000, "PV");
    await vermerkt(2025, 12, 76_000);
    await sondervorauszahlung(2026, "2026-02-05", 60_000);
    // Dezember 2026: Beratung 380 €, Photovoltaik 95 €, davon 600 € Sondervorauszahlung angerechnet: Kz 83 −125 €
    await rechnung("2026-12-15", 200_000, "BER");
    await rechnung("2026-12-16", 50_000, "PV");
    const dezember = await vermerkt(2026, 12, -12_500, 60_000);
    await zahlung(dezember, "2027-02-20", 12_500);
    const r2026 = await ergebnis(2026);
    expect(zeile(r2026, "Beratung")).toEqual({ gezahlt: 150, erstattet: 0 });
    expect(zeile(r2026, "Photovoltaik")).toEqual({ gezahlt: 450, erstattet: 0 });
    const r2027 = await ergebnis(2027);
    expect(zeile(r2027, "Beratung")).toEqual({ gezahlt: 230, erstattet: 0 });
    expect(zeile(r2027, "Photovoltaik")).toEqual({ gezahlt: 0, erstattet: 355 });
    // Über beide Jahre trägt jeder Betrieb genau seine Zahllast 2026: Beratung 150 + 230 = 380, Photovoltaik 450 − 355 = 95
    expect(summe(r2026) + summe(r2027)).toBe(60_000 - 12_500);
    expect(r2026.betriebe.map((b) => b.zahllast / 100)).toEqual([380, 95]);
  });

  it("Abschlusszahlung 2025, gezahlt 2026, mit einer nicht bezahlten Vorauszahlung: der fehlende Teil kommt über den Abschluss in die EÜR 2026", async () => {
    await reset("SKR03", "soll");
    await rechnung("2025-11-10", 100_000, "PV");
    await rechnung("2025-12-10", 200_000, "PV");
    await rechnung("2025-12-12", 100_000, "BER");
    await vermerkt(2025, 11, 19_000);
    const dezember = await vermerkt(2025, 12, 57_000);
    await zahlung(dezember, "2026-01-20", -57_000);
    // Die Novembersteuer der Photovoltaik fehlt in den Vorauszahlungen und kommt mit der Jahreserklärung
    await bank.allocate(actor, {
      kind: "steuer",
      transactionId: await umsatz("2026-03-10", -19_000),
      amount: -19_000,
      steuer: { art: "ust", jahr: 2025, posten: "steuer" },
    });
    const r = await ergebnis(2026);
    expect(zeile(r, "Photovoltaik")).toEqual({ gezahlt: 570, erstattet: 0 });
    expect(zeile(r, "Beratung")).toEqual({ gezahlt: 190, erstattet: 0 });
    expect(summe(r)).toBe(await euerSaldo(2026));
  });

  it("Rest an den Rückfall-Betrieb: übernommene Buchung auf 1780 und eine Zahlung ohne Bezug ohne Treffer; Σ je Betrieb = Saldo der gemeinsamen EÜR", async () => {
    await reset("SKR03", "soll");
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      const [{ id: importId }] = (await tx`select gen_random_uuid() as id`) as unknown as [{ id: string }];
      const [entry] = await tx`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
        values ('2026-04-15', 'Erfunden: Umsatzsteuer', 'import', ${importId}, 'SKR03') returning id`;
      await tx`insert into journal_lines (entry_id, account, debit, credit) values (${entry!.id}, '1780', 50_000, 0), (${entry!.id}, '1200', 0, 50_000)`;
      await tx`update journal_entries set locked_at = now() where id = ${entry!.id}`;
      await tx`insert into external_imports (id, source, external_id, kind, payload_hash, payload, entry_id)
        values (${importId}, 'kanzlei-alt', 'ust-1', 'journal', 'erfunden', '{}'::jsonb, ${entry!.id})`;
    });
    await bank.allocate(actor, { kind: "ustVorauszahlung", transactionId: await umsatz("2026-05-05", -12_345), amount: -12_345 });
    const r = await ergebnis(2026);
    expect(zeile(r, "Beratung")).toEqual({ gezahlt: 623.45, erstattet: 0 });
    expect(zeile(r, "Photovoltaik")).toEqual({ gezahlt: 0, erstattet: 0 });
    // Der Dialog der Beratung zeigt die Zahlung (123,45 €) und den Rest (500 €); zusammen ergeben sie die Zeile
    const beratung = r.betriebe.find((b) => b.name === "Beratung")!;
    expect(beratung.rest).toBe(50_000);
    expect(beratung.zahlungen.reduce((s, z) => s + z.anteil, 0) + beratung.rest).toBe(62_345);
    expect(r.betriebe.find((b) => b.name === "Photovoltaik")!.rest).toBe(0);
    expect(r.saldo).toBe(62_345);
    expect(summe(r)).toBe(await euerSaldo(2026));
  });

  it("Aufhebung im Folgejahr einer Zahlung ohne Bezug: die Aufhebung zählt im Jahr ihres Tages; Σ je Betrieb = Saldo der gemeinsamen EÜR", async () => {
    await reset("SKR03", "soll");
    // Dezember 2025 ohne Bezug zugeordnet, am 20. Januar 2026 aufgehoben (Gegenzeile mit eigenem Tag, #782)
    await bank.allocate(actor, { kind: "ustVorauszahlung", transactionId: await umsatz("2025-12-15", -12_345), amount: -12_345 });
    const [zuordnung] = await sql<{ id: string }[]>`select id from allocations where kind = 'ustVorauszahlung' and reverses_id is null`;
    await bank.reverseAllocation(actor, zuordnung!.id, "2026-01-20");
    // Gemeinsame EÜR 2026: die Aufhebung mindert die Zeile gezahlt um 123,45 € (#651), Saldo −123,45 €
    expect(await euerSaldo(2026)).toBe(-12_345);
    const r = await ergebnis(2026);
    expect(r.saldo).toBe(-12_345);
    expect(summe(r)).toBe(-12_345);
    expect(zeile(r, "Beratung")).toEqual({ gezahlt: -123.45, erstattet: 0 });
  });

  it("Gegenprobe: Berichtigung nach unten vor der Zahlung, verrechnet: die Zahlung folgt der Kz 83 der Berichtigung, Photovoltaik erstattet 95 €", async () => {
    await reset("SKR03", "soll");
    await rechnung("2026-01-10", 100_000, "BER");
    const januar = await vermerkt(2026, 1, 19_000);
    // Danach gebucht und berichtigt: Kz 83 190 € → 95 €; die Minderung ist mit der offenen Zahllast verrechnet (vatPostenStand)
    await beleg("2026-01-12", 50_000);
    await vermerkt(2026, 1, 9_500, 0, januar);
    await zahlung(januar, "2026-02-20", -9_500);
    const r = await ergebnis(2026);
    expect(zeile(r, "Beratung")).toEqual({ gezahlt: 190, erstattet: 0 });
    expect(zeile(r, "Photovoltaik")).toEqual({ gezahlt: 0, erstattet: 95 });
    expect(summe(r)).toBe(9_500);
    expect(summe(r)).toBe(await euerSaldo(2026));
  });

  it("Gegenprobe: Zahlung ohne Bezug, die erst die Berichtigung genau trifft, gehört zum Zeitraum: Photovoltaik trägt ihre 190 €", async () => {
    await reset("SKR03", "soll");
    await rechnung("2026-01-10", 100_000, "BER");
    const januar = await vermerkt(2026, 1, 19_000);
    await zahlung(januar, "2026-02-10", -19_000);
    // Nachgebucht und berichtigt (Kz 83 380 €); die Nachzahlung von 190 € kommt ohne Bezug und trifft den Posten der Berichtigung
    await rechnung("2026-01-20", 100_000, "PV");
    await vermerkt(2026, 1, 38_000, 0, januar);
    await bank.allocate(actor, { kind: "ustVorauszahlung", transactionId: await umsatz("2026-03-10", -19_000), amount: -19_000 });
    const r = await ergebnis(2026);
    expect(zeile(r, "Beratung")).toEqual({ gezahlt: 190, erstattet: 0 });
    expect(zeile(r, "Photovoltaik")).toEqual({ gezahlt: 190, erstattet: 0 });
    expect(r.betriebe.find((b) => b.name === "Photovoltaik")!.zahlungen.map((z) => z.konto)).toEqual(["Januar 2026", "Januar 2026"]);
    expect(summe(r)).toBe(await euerSaldo(2026));
  });

  it("Gegenprobe: Sondervorauszahlung nach Vorjahr mit Kz 39, Abschluss eines Jahres mit Sondervorauszahlung: je Betrieb die eigene Zahllast", async () => {
    await reset("SKR03", "soll");
    // Vorjahr: Zahllast Dezember 2025 Beratung 190 €, Photovoltaik 570 €; Kz 39 200 €, Kz 83 560 €. Grundlage 760 €: Photovoltaik 75 %
    await rechnung("2025-12-10", 100_000, "BER");
    await rechnung("2025-12-11", 300_000, "PV");
    await vermerkt(2025, 12, 56_000, 20_000);
    await sondervorauszahlung(2026, "2026-02-05", 60_000);
    // November 2026: Photovoltaik 190 €, vermerkt, nicht bezahlt; kommt mit dem Abschluss 2026
    await rechnung("2026-11-10", 100_000, "PV");
    await vermerkt(2026, 11, 19_000);
    // Dezember 2026: Beratung 380 €, Photovoltaik 95 €, Kz 39 600 €, Kz 83 −125 €; erstattet am 20. Februar 2027
    await rechnung("2026-12-15", 200_000, "BER");
    await rechnung("2026-12-16", 50_000, "PV");
    await zahlung(await vermerkt(2026, 12, -12_500, 60_000), "2027-02-20", 12_500);
    await bank.allocate(actor, {
      kind: "steuer",
      transactionId: await umsatz("2027-03-10", -19_000),
      amount: -19_000,
      steuer: { art: "ust", jahr: 2026, posten: "steuer" },
    });
    // 2026: Sondervorauszahlung 600 € nach 25 % / 75 %
    const r2026 = await ergebnis(2026);
    expect(zeile(r2026, "Beratung")).toEqual({ gezahlt: 150, erstattet: 0 });
    expect(zeile(r2026, "Photovoltaik")).toEqual({ gezahlt: 450, erstattet: 0 });
    // 2027: Dezember Photovoltaik 95 − 450 = −355, Beratung 230; Abschluss Photovoltaik 285 − (450 − 355) = 190, Beratung 0
    const r2027 = await ergebnis(2027);
    expect(zeile(r2027, "Beratung")).toEqual({ gezahlt: 230, erstattet: 0 });
    expect(zeile(r2027, "Photovoltaik")).toEqual({ gezahlt: 190, erstattet: 355 });
    expect(summe(r2027)).toBe(await euerSaldo(2027));
    // Über beide Jahre die eigene Zahllast 2026: Beratung 380 €, Photovoltaik 285 €
    expect(r2026.betriebe.map((b) => b.zahllast / 100)).toEqual([380, 285]);
  });

  it("SKR04 Ist, KOST1 ohne Betrieb: Teilzahlung 60 € und 35 €, die erste aufgehoben und neu zugeordnet; am Ende je Betrieb die eigene Zahllast", async () => {
    await reset("SKR04", "ist");
    // KOST1 ohne Betrieb gehört zur Beratung (Rückfall-Betrieb): Zahllast 190 €; Photovoltaik −95 € (Vorsteuer); Kz 83 95 €
    await rechnung("2026-01-10", 100_000, "ALT", [["2026-01-15", 119_000]]);
    await beleg("2026-01-12", 50_000);
    const januar = await vermerkt(2026, 1, 9_500);
    await zahlung(januar, "2026-02-10", -6_000);
    await zahlung(januar, "2026-02-12", -3_500);
    const [erste] = await sql<{ id: string; transaction_id: string }[]>`select id, transaction_id from allocations
      where kind = 'ustVorauszahlung' and reverses_id is null and amount = -6000`;
    await bank.reverseAllocation(actor, erste!.id, "2026-02-15");
    await bank.allocate(actor, { kind: "ustva", transactionId: erste!.transaction_id, vatReturnId: januar, amount: -6_000 });
    const r = await ergebnis(2026);
    expect(zeile(r, "Beratung")).toEqual({ gezahlt: 190, erstattet: 0 });
    expect(zeile(r, "Photovoltaik")).toEqual({ gezahlt: 0, erstattet: 95 });
    expect(r.betriebe.map((b) => b.zahllast / 100)).toEqual([190, -95]);
    expect(summe(r)).toBe(await euerSaldo(2026));
  });

  it("Zahlung für Dezember am 11. Januar zählt im Jahr der Zahlung, geteilt nach dem Dezember", async () => {
    await reset("SKR03", "soll");
    await rechnung("2025-12-10", 100_000, "PV");
    await rechnung("2025-12-11", 50_000, "BER");
    await zahlung(await vermerkt(2025, 12, 28_500), "2026-01-11", -28_500);
    const r2025 = await ergebnis(2025);
    expect(summe(r2025)).toBe(0);
    const r2026 = await ergebnis(2026);
    expect(zeile(r2026, "Photovoltaik")).toEqual({ gezahlt: 190, erstattet: 0 });
    expect(zeile(r2026, "Beratung")).toEqual({ gezahlt: 95, erstattet: 0 });
    expect(summe(r2026)).toBe(await euerSaldo(2026));
  });

  it("Vorjahr ohne Betriebe (nur KOST1 ohne Betrieb): Sondervorauszahlung ganz an die Beratung, im Dezember neutral", async () => {
    await reset("SKR03", "soll");
    await rechnung("2025-12-10", 400_000, "ALT");
    await vermerkt(2025, 12, 76_000);
    await sondervorauszahlung(2026, "2026-02-05", 60_000);
    await rechnung("2026-12-15", 200_000, "BER");
    await rechnung("2026-12-16", 50_000, "PV");
    await zahlung(await vermerkt(2026, 12, -12_500, 60_000), "2027-02-20", 12_500);
    const r2026 = await ergebnis(2026);
    expect(zeile(r2026, "Beratung")).toEqual({ gezahlt: 600, erstattet: 0 });
    expect(zeile(r2026, "Photovoltaik")).toEqual({ gezahlt: 0, erstattet: 0 });
    // Dezember: Photovoltaik 95 €, Beratung −125 − 95 = −220 €; über beide Jahre Beratung 380 €, Photovoltaik 95 €
    const r2027 = await ergebnis(2027);
    expect(zeile(r2027, "Beratung")).toEqual({ gezahlt: 0, erstattet: 220 });
    expect(zeile(r2027, "Photovoltaik")).toEqual({ gezahlt: 95, erstattet: 0 });
    expect(summe(r2027)).toBe(await euerSaldo(2027));
  });

  it("Leistung: Dauerfristverlängerung mit Sondervorauszahlung in zwei Jahren, betriebeUmsatzsteuer nur für die 12 Zeiträume des angezeigten Jahres, kennzahlenJeKost1 je Zeitraum einmal", async () => {
    await reset("SKR03", "soll");
    await rechnung("2025-12-10", 100_000, "BER");
    await rechnung("2025-12-11", 300_000, "PV");
    await vermerkt(2025, 12, 76_000);
    await sondervorauszahlung(2026, "2026-02-05", 60_000);
    await rechnung("2026-12-15", 200_000, "BER");
    await rechnung("2026-12-16", 50_000, "PV");
    // Dezember mit Dauerfristverlängerung: fällig am 10. Februar, zählt in der EÜR 2027
    await zahlung(await vermerkt(2026, 12, -12_500, 60_000), "2027-02-08", 12_500);
    await sondervorauszahlung(2027, "2027-02-09", 40_000);
    aufrufe.betriebeUmsatzsteuer = 0;
    aufrufe.kennzahlenJeKost1.clear();
    const r = await ergebnis(2027);
    expect(summe(r)).toBe(await euerSaldo(2027));
    // Der ganze Bericht nur für 2027 (zwölf Monate); 2025 und 2026 liest Haben nur als Zahllast je Betrieb aus dem Journal je KOST1
    expect(aufrufe.betriebeUmsatzsteuer).toBeLessThanOrEqual(12);
    expect([...aufrufe.kennzahlenJeKost1.values()].filter((n) => n > 1)).toEqual([]);
  });

  // Review Runde 2: Andere Jahre als das angezeigte liest Haben über zahllastJeBetrieb, nicht über den ganzen Bericht. Die Versteuerung
  // wirkt in kennzahlenJeKost1 nur auf Bemessungsgrundlagen, nicht auf die Zahllast; der Test hält die Gleichwertigkeit fest.
  it("Gleichwertigkeit: Vorjahr nach Ist und vierteljährlich, Jahr nach Soll und monatlich, Betrieb neu im Jahr: je Zeitraum dieselbe Zahllast wie im ganzen Bericht", async () => {
    await reset("SKR03", "ist");
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'test', true)`;
      await tx`insert into vat_frequencies (year, from_month, frequency) values (2025, 1, 'vierteljaehrlich'), (2026, 1, 'monatlich')`;
    });
    // 4. Quartal 2025 nach Ist: Beratung 190 €, KOST1 ohne Betrieb 190 € (gehört zur Beratung); Photovoltaik 570 € erst bei Zahlung, also 0 €
    await rechnung("2025-10-05", 100_000, "ALT", [["2025-10-15", 119_000]]);
    await rechnung("2025-11-10", 100_000, "BER", [["2025-11-20", 119_000]]);
    await rechnung("2025-12-11", 300_000, "PV");
    await vermerkt(2025, 44, 38_000);
    await sql`update company set versteuerung = 'soll'`;
    const stammdatenFirma = await import("../stammdaten/company.ts");
    expect([await stammdatenFirma.versteuerungForYear(2025), await stammdatenFirma.versteuerungForYear(2026)]).toEqual(["ist", "soll"]);
    // Betrieb Lehre erst 2026 angelegt; März 2026 Lehre 190 €, bezahlt
    const lehre = (
      await sql<
        { id: string }[]
      >`insert into betriebe (name, einkunftsart, is_fallback, created_by) values ('Lehre', 'selbstaendig', false, 'test') returning id`
    )[0]!.id;
    (kost as Record<string, string>).LEHRE = (
      await sql<
        { id: string }[]
      >`insert into cost_centers (dimension, code, name, betrieb_id, created_by) values ('kost1', 'KLEHRE', 'KLEHRE', ${lehre}, 'test') returning id`
    )[0]!.id;
    await rechnung("2026-03-10", 100_000, "LEHRE" as never);
    await zahlung(await vermerkt(2026, 3, 19_000), "2026-04-10", -19_000);
    // Sondervorauszahlung 2026 nach dem Vorjahr: Grundlage 380 €, Photovoltaik und Lehre 0 € → ganz an die Beratung
    await sondervorauszahlung(2026, "2026-02-05", 60_000);
    const r = await ergebnis(2026);
    expect(zeile(r, "Beratung")).toEqual({ gezahlt: 600, erstattet: 0 });
    expect(zeile(r, "Photovoltaik")).toEqual({ gezahlt: 0, erstattet: 0 });
    expect(zeile(r, "Lehre")).toEqual({ gezahlt: 190, erstattet: 0 });
    expect(summe(r)).toBe(await euerSaldo(2026));
    // Gleichwertigkeit: je Zeitraum beider Jahre und Betrieb außer dem Rückfall-Betrieb dieselbe Zahllast wie im ganzen Bericht
    const bericht = await import("./betriebe-umsatzsteuer.ts");
    const billig = await bericht.zahllastJeBetrieb();
    const zeitraeume = [41, 42, 43, 44].map((month) => ({ year: 2025, month })).concat([...Array(12).keys()].map((m) => ({ year: 2026, month: m + 1 })));
    for (const period of zeitraeume) {
      const voll = (await bericht.betriebeUmsatzsteuer(period))!;
      const je = await billig(period);
      expect([...je.keys()].sort()).toEqual(
        voll.gruppen
          .filter((g) => r.betriebe.some((b) => b.gruppe === g.gruppe && !b.isFallback))
          .map((g) => g.gruppe)
          .sort(),
      );
      for (const [b, z] of je) expect([period, b, z]).toEqual([period, b, voll.gruppen.find((g) => g.gruppe === b)!.zahllast]);
    }
  });

  it("Schalter aus: keine Auswertung; EÜR, Voranmeldung und DATEV-Export sind mit und ohne Betriebe auf denselben Daten gleich", async () => {
    await reset("SKR03", "soll");
    await rechnung("2026-01-10", 100_000, "BER");
    await beleg("2026-01-12", 150_000);
    await zahlung(await vermerkt(2026, 1, -9_500), "2026-02-20", 9_500);
    const stand = async () => ({
      euer: await reports.euerForYear(2026),
      voranmeldung: await figures.computeVatFigures({ year: 2026, month: 1 }),
      stapel: parseDatevBuchungsstapel((await datev.datevExport(2026)).bytes).bookings,
    });
    const mit = await stand();
    expect(await auswertung.betriebeUstZahlungen(2026)).not.toBeNull();
    await sql`update company set mehrere_betriebe = false`;
    expect(await auswertung.betriebeUstZahlungen(2026)).toBeNull();
    expect(await stand()).toEqual(mit);
  });
});
