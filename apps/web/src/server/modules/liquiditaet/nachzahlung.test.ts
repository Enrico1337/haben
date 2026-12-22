import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { ACTOR, dkbCsv, firma, kunde } from "./test-liquiditaet.ts";

/*
 * Nachzahlung der Vorjahre in der Liquiditätsvorschau (#2538) gegen Postgres: Abschlusszahlung der Umsatzsteuer nach dem
 * Vermerk der Abgabe abzüglich einer Teilzahlung, überfällig stehen gelassen, mit der erklärten bzw. gesendeten Zahl, vor
 * der Abgabe geschätzt und nicht, solange Voranmeldungen fehlen, nicht für Kleinunternehmer; bei der GmbH Körperschaftsteuer mit Soli und Gewerbesteuer
 * aus der Steuerberechnung abzüglich Vorauszahlungen, Termin nach dem Bescheid im Postfach bzw. geschätzt, ohne Angaben ein
 * Hinweis. Einzelunternehmen mit SKR03 und Ist, GmbH mit SKR04 und Soll.
 */

const HEUTE = "2026-11-20";

describe.skipIf(!testDatabaseUrl)("Liquiditätsvorschau: Nachzahlung der Vorjahre (Postgres)", () => {
  let sql: postgres.Sql;
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let bank: typeof import("../bank/index.ts");
  let koerperschaft: typeof import("../koerperschaft/index.ts");
  let kontext: typeof import("./kontext.ts");
  let nachzahlung: typeof import("./nachzahlung.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    bank = await import("../bank/index.ts");
    koerperschaft = await import("../koerperschaft/index.ts");
    kontext = await import("./kontext.ts");
    nachzahlung = await import("./nachzahlung.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function einrichten(f: Parameters<typeof firma>[1]) {
    await firma(sql, f);
    await leeren(sql)`truncate annual_submissions, postfach_documents, postfach_requests, corporate_tax_inputs cascade`;
    // Ohne Voranmeldungen (befreit): Die ganze Steuer des Jahres ist Abschlusszahlung
    await sql`insert into vat_frequencies (year, from_month, frequency) values (2024, 1, 'keine'), (2025, 1, 'keine')`;
  }

  /** Rechnung über netto `netto` Cent zu 19 %, festgeschrieben, bei Ist am selben Tag bar bezahlt */
  async function rechnung(contactId: string, datum: string, netto: number, bezahlt: boolean) {
    const draft = await invoices.createDraft(ACTOR, {
      contactId,
      issueDate: datum,
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Beratung", quantity: 1000, unit: "Psch." as const, unitPrice: netto, taxRate: 1900 as const }],
    });
    const r = await invoices.finalizeInvoice(ACTOR, draft.id, kleinunternehmerStand);
    if (bezahlt) await bank.createCashInvoiceEntry(ACTOR, { invoiceId: r.id, date: datum, amount: r.gross }, datum);
  }

  /** Zahlungen ans Finanzamt importieren und als Steuer zuordnen: [Datum TT.MM.JJ, Betrag in Cent, Steuerart, Bezugsjahr] */
  async function zahlungen(liste: [datum: string, betrag: number, art: "ust" | "kst" | "soli" | "gewst" | "kapest" | "kapestSoli", jahr: number][]) {
    const euro = (cent: number) => `-${(cent / 100).toFixed(2).replace(".", ",")}`;
    await bank.importStatement(ACTOR, dkbCsv(liste.map(([datum, betrag, art, jahr]) => [datum, "Finanzamt Regensburg", `${art} ${jahr}`, euro(betrag)])), null);
    for (const [, betrag, art, jahr] of liste) {
      const [tx] = await sql<{ id: string }[]>`select id from bank_transactions t where purpose = ${`${art} ${jahr}`} and amount = ${-betrag}
        and not exists (select 1 from allocations a where a.transaction_id = t.id)`;
      await bank.allocate(ACTOR, { kind: "steuer", transactionId: tx!.id, amount: -betrag, steuer: { art, jahr, posten: "steuer" } });
    }
  }

  /** Abgabe vermerkt (`amount`: Betrag laut Protokoll) oder gesendet (`abschluss`: die gesendete Abschlusszahlung) */
  const abgabe = (form: string, year: number, kind: "vermerk" | "send", tag: string, figures: Record<string, number> = {}) =>
    sql`insert into annual_submissions (form, year, kind, ok, code, message, filed_on, figures, request_xml, response_xml, server_response_xml, created_at)
      values (${form}, ${year}, ${kind}, true, 0, '', ${kind === "vermerk" ? tag : null}, ${JSON.stringify(figures)}::jsonb, '', '', '', ${`${tag}T10:00:00+02:00`})`;

  it("Einzelunternehmen (SKR03, Ist): Abschlusszahlung nach dem Vermerk abzüglich Teilzahlung, überfällig; keine KSt, keine GewSt", async () => {
    await einrichten({ kontenrahmen: "SKR03", versteuerung: "ist" });
    const contactId = await kunde(contacts);
    // 2025: 1.000 € netto, 190 € Umsatzsteuer; abgegeben am 04.05.2026, fällig einen Monat danach, am 04.06.2026 ist in Bayern
    // Fronleichnam, also am 05.06.; 50 € am 02.03.2026 gezahlt
    await rechnung(contactId, "2025-03-03", 100_000, true);
    // Betrag laut Protokoll 185 € statt der gerechneten 190 €: Es gilt der erklärte
    await abgabe("ust", 2025, "vermerk", "2026-05-04", { amount: 18_500 });
    await zahlungen([["02.03.26", 5_000, "ust", 2025]]);

    const { posten, hinweise } = await nachzahlung.nachzahlungenPosten(await kontext.ladeKontext(HEUTE, "13w"));
    expect(hinweise).toEqual([]);
    expect(posten).toEqual([
      {
        datum: "2026-06-05",
        betrag: 13_500,
        richtung: "aus",
        text: "Umsatzsteuer 2025, Abschlusszahlung laut Jahreserklärung",
        quelle: { art: "nachzahlung", id: "ust-2025" },
        sicherheit: "fest",
      },
    ]);

    const betraege = async () => (await nachzahlung.nachzahlungenPosten(await kontext.ladeKontext(HEUTE, "13w"))).posten.map((p) => p.betrag);
    // Mit den Zeilenwerten aus dem Protokoll zählt die erklärte Abschlusszahlung, nicht Habens Rechnung
    await sql`insert into annual_submission_figures (submission_id, field, amount)
      select id, 'abschluss', 20000 from annual_submissions where form = 'ust' and year = 2025`;
    expect(await betraege()).toEqual([15_000]);

    // Gesendet statt vermerkt: die gesendete Abschlusszahlung, fällig einen Monat nach dem Senden
    await leeren(sql)`truncate annual_submissions cascade`;
    await abgabe("ust", 2025, "send", "2026-10-05", { abschluss: 30_000 });
    const gesendet = (await nachzahlung.nachzahlungenPosten(await kontext.ladeKontext(HEUTE, "13w"))).posten;
    expect(gesendet.map((p) => [p.datum, p.betrag, p.sicherheit])).toEqual([["2026-11-05", 25_000, "fest"]]);

    // Vor der Abgabe rechnet Haben das Jahr: geschätzt einen Monat nach heute (Sonntag 20.12. → 21.12.)
    await leeren(sql)`truncate annual_submissions cascade`;
    const vorher = (await nachzahlung.nachzahlungenPosten(await kontext.ladeKontext(HEUTE, "13w"))).posten;
    expect(vorher.map((p) => [p.datum, p.betrag, p.sicherheit])).toEqual([["2026-12-21", 14_000, "geschaetzt"]]);
    // Fehlt dann eine Voranmeldung des Jahres, steht ihre Steuer als laufende Umsatzsteuer in der Vorschau, nicht hier
    await sql`update vat_frequencies set frequency = 'vierteljaehrlich' where year = 2025`;
    expect(await betraege()).toEqual([]);
    await sql`update vat_frequencies set frequency = 'keine' where year = 2025`;

    // Kleinunternehmer geben ab 2024 keine Erklärung ab (§ 18 Abs. 3 UStG); umgestellt am Wächter vorbei, der es nach Buchungen sperrt
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update company set kleinunternehmer = true`;
    });
    expect(await betraege()).toEqual([]);
  }, 60_000);

  it("GmbH (SKR04, Soll): KSt mit Soli und GewSt abzüglich Vorauszahlungen, Termin nach Bescheid bzw. geschätzt; ohne Angaben ein Hinweis", async () => {
    await einrichten({ rechtsform: "gmbh", kontenrahmen: "SKR04", versteuerung: "soll" });
    const contactId = await kunde(contacts);
    // 2024 mit Buchung, aber ohne Angaben zur Steuerberechnung; 2025 mit 50.000 € Gewinn und Hebesatz 400 %
    await rechnung(contactId, "2024-06-03", 100_000, false);
    await rechnung(contactId, "2025-03-03", 5_000_000, false);
    await koerperschaft.saveKapgAngaben(ACTOR, 2025, { hebesatz: 400, verlustvortragKst: 0, verlustvortragGewst: 0 });
    await zahlungen([
      ["10.03.25", 200_000, "kst", 2025],
      ["10.03.25", 11_000, "soli", 2025],
      ["17.02.25", 150_000, "gewst", 2025],
    ]);
    // Körperschaftsteuerbescheid vom 28.10.2026: bekannt gegeben am Montag, 02.11., fällig 02.12.
    const [request] = await sql`insert into postfach_requests (art, test, ok, code, message, bereitstellung_ids, fehler, request_xml,
      response_xml, server_response_xml) values ('anfrage', false, true, 0, '', '{}'::text[], '[]'::jsonb, '', '', '') returning id`;
    await sql`insert into postfach_documents (referenz_id, bereitstellung_id, datenart, veranlagungszeitraum, steuernummer,
      bescheiddatum, dateibezeichnung, mime_type, filename, sha256, size, test, request_id)
      values ('ref-1', 'b-1', 'DivaBescheidKSt', '2025', '000/000/00000', '20261028', 'Körperschaftsteuerbescheid', 'application/pdf',
        'b.pdf', 'h', 1, false, ${request!.id})`;

    const { posten, hinweise } = await nachzahlung.nachzahlungenPosten(await kontext.ladeKontext(HEUTE, "13w"));
    expect(hinweise).toEqual(["Körperschaft- und Gewerbesteuer 2024 fehlen in der Vorschau, weil Hebesatz und Verlustvorträge im Abschluss 2024 fehlen."]);
    expect(posten.map((p) => [p.quelle.id, p.datum, p.richtung, p.betrag, p.sicherheit])).toEqual([
      // Umsatzsteuer nicht abgegeben: Frist 31.07. vorbei, heute + 1 Monat (Sonntag 20.12. → 21.12.)
      ["ust-2024", "2026-12-21", "aus", 19_000, "geschaetzt"],
      ["ust-2025", "2026-12-21", "aus", 950_000, "geschaetzt"],
      // 50.000 € Gewinn: KSt 15 % = 7.500 €, Soli 5,5 % davon = 412,50 €, abzüglich 2.110 € Vorauszahlungen
      ["kst-2025", "2026-12-02", "aus", 580_250, "erwartet"],
      // Ohne Abgabe: heute + 3 Monate, Samstag 20.02.2027 → 22.02.
      // Messbetrag 3,5 % = 1.750 € × 400 % = 7.000 €, abzüglich 1.500 € Vorauszahlung
      ["gewst-2025", "2027-02-22", "aus", 550_000, "geschaetzt"],
    ]);
  }, 60_000);

  it("GmbH (SKR04, Soll): Tag laut Protokoll, aufgehobene Zahlung zählt nicht, letzter echter Bescheid; ohne Buchungen kein Hinweis (TDD-Review)", async () => {
    await einrichten({ rechtsform: "gmbh", kontenrahmen: "SKR04", versteuerung: "soll" });
    const contactId = await kunde(contacts);
    // Nur 2025 gebucht: Für 2024 fehlen Angaben zur Steuerberechnung, aber ohne Buchung braucht es keinen Hinweis
    await rechnung(contactId, "2025-03-03", 100_000, false);
    await koerperschaft.saveKapgAngaben(ACTOR, 2025, { hebesatz: 400, verlustvortragKst: 0, verlustvortragGewst: 0 });
    // Abgegeben laut Protokoll am Dienstag, 01.09.2026, vermerkt erst am 15.10.: fällig Donnerstag, 01.10.
    await sql`insert into annual_submissions (form, year, kind, ok, code, message, filed_on, figures, request_xml, response_xml, server_response_xml, created_at)
      values ('ust', 2025, 'vermerk', true, 0, '', '2026-09-01', ${JSON.stringify({ amount: 19_000 })}::jsonb, '', '', '', '2026-10-15T10:00:00+02:00')`;
    // 50 € Umsatzsteuer 2025 zugeordnet und wieder aufgehoben: nichts gezahlt
    await zahlungen([["02.03.26", 5_000, "ust", 2025]]);
    const [zuordnung] = await sql<{ id: string }[]>`select id from allocations where kind = 'steuer' and tax_type = 'ust'`;
    await bank.reverseAllocation(ACTOR, zuordnung!.id, "2026-03-05");
    // Bescheid vom 10.08.2026, geändert am 28.10.2026 (bekannt gegeben 02.11., fällig 02.12.); ein Testbescheid zählt nicht
    const [request] = await sql`insert into postfach_requests (art, test, ok, code, message, bereitstellung_ids, fehler, request_xml,
      response_xml, server_response_xml) values ('anfrage', false, true, 0, '', '{}'::text[], '[]'::jsonb, '', '', '') returning id`;
    for (const [n, datum, test] of [
      [1, "20260810", false],
      [2, "20261028", false],
      [3, "20261110", true],
    ] as const) {
      await sql`insert into postfach_documents (referenz_id, bereitstellung_id, datenart, veranlagungszeitraum, steuernummer,
        bescheiddatum, dateibezeichnung, mime_type, filename, sha256, size, test, request_id)
        values (${`ref-${n}`}, ${`b-${n}`}, 'DivaBescheidKSt', '2025', '000/000/00000', ${datum}, 'Körperschaftsteuerbescheid', 'application/pdf',
          ${`b${n}.pdf`}, ${`h${n}`}, 1, ${test}, ${request!.id})`;
    }

    const { posten, hinweise } = await nachzahlung.nachzahlungenPosten(await kontext.ladeKontext(HEUTE, "13w"));
    expect(hinweise).toEqual([]);
    expect(posten.map((p) => [p.quelle.id, p.datum, p.betrag, p.sicherheit]).filter(([id]) => id !== "gewst-2025")).toEqual([
      ["ust-2025", "2026-10-01", 19_000, "fest"],
      ["kst-2025", "2026-12-02", expect.any(Number), "erwartet"],
    ]);
  }, 60_000);

  it("GmbH (SKR04, Soll): von der Bank einbehaltene Kapitalertragsteuer mit Soli mindert die Nachzahlung (TDD-Review)", async () => {
    await einrichten({ rechtsform: "gmbh", kontenrahmen: "SKR04", versteuerung: "soll" });
    const contactId = await kunde(contacts);
    await rechnung(contactId, "2025-03-03", 5_000_000, false);
    await koerperschaft.saveKapgAngaben(ACTOR, 2025, { hebesatz: 400, verlustvortragKst: 0, verlustvortragGewst: 0 });
    // Vorauszahlungen 2.110 €; auf Zinsen 2025 hat die Bank 250 € Kapitalertragsteuer und 13,75 € Soli einbehalten. Beides wird auf
    // Körperschaftsteuer und Soli angerechnet (§ 31 Abs. 1 KStG mit § 36 Abs. 2 Nr. 2 EStG, § 51a Abs. 1 EStG), ist also schon gezahlt
    await zahlungen([
      ["10.03.25", 200_000, "kst", 2025],
      ["10.03.25", 11_000, "soli", 2025],
      ["30.12.25", 25_000, "kapest", 2025],
      ["30.12.25", 1_375, "kapestSoli", 2025],
    ]);
    const { posten } = await nachzahlung.nachzahlungenPosten(await kontext.ladeKontext(HEUTE, "13w"));
    // 7.912,50 € KSt mit Soli abzüglich 2.110 € Vorauszahlungen und 263,75 € einbehalten
    expect(posten.find((p) => p.quelle.id === "kst-2025")).toMatchObject({ richtung: "aus", betrag: 553_875 });
  }, 60_000);
});
