import { wirkung, type PaymentPlanRow } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { ACTOR, firma, kunde } from "./test-liquiditaet.ts";

/*
 * Abschläge aus Zahlungsplänen in der Liquiditätsvorschau (#2538) gegen Postgres: Entwurf und Zeile ohne Rechnung als Posten,
 * festgeschriebene Abschläge nur als offene Forderung, Storno macht die Zeile wieder offen, Steuer am Zahltag (bei Soll
 * höchstens am Ende der Leistung),
 * was nicht zählt (abgelehnt, als Ganzes oder über die Auftragsbestätigung abgerechnet, bezahlter Entwurf, fremde Währung, ohne
 * Leistungszeitraum) und das Zahlungsverhalten des Kunden. GmbH mit SKR04 und Soll, Einzelunternehmen mit SKR03 und Ist.
 */

const HEUTE = "2026-11-20";

describe.skipIf(!testDatabaseUrl)("Liquiditätsvorschau: Abschläge aus Zahlungsplänen (Postgres)", () => {
  let sql: postgres.Sql;
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let bank: typeof import("../bank/index.ts");
  let kontext: typeof import("./kontext.ts");
  let abschlaege: typeof import("./abschlaege.ts");
  let offene: typeof import("./offene-posten.ts");
  let umsatzsteuer: typeof import("./umsatzsteuer.ts");
  let vorschau: typeof import("./vorschau.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    bank = await import("../bank/index.ts");
    kontext = await import("./kontext.ts");
    abschlaege = await import("./abschlaege.ts");
    offene = await import("./offene-posten.ts");
    umsatzsteuer = await import("./umsatzsteuer.ts");
    vorschau = await import("./vorschau.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const prozent = (label: string, value: number): PaymentPlanRow => ({ label, share: { kind: "prozent", value: value * 100 }, due: "Lieferung" });
  const PLAN: PaymentPlanRow[] = [
    prozent("Anzahlung", 30),
    prozent("Abschlag", 30),
    prozent("Abschlag", 20),
    { label: "Schluss", share: { kind: "rest" }, due: "Abnahme" },
  ];

  /** Angebot über 10.000 € netto zu 19 %, festgeschrieben und am 10.11. angenommen */
  async function angebot(contactId: string, extra: Record<string, unknown> = {}, entscheidung: "angenommen" | "abgelehnt" = "angenommen") {
    const draft = await invoices.createQuoteDraft(ACTOR, {
      contactId,
      issueDate: "2026-11-02",
      validUntil: "2026-12-31",
      serviceFrom: "2026-11-16",
      serviceTo: "2027-01-29",
      note: "",
      lines: [{ description: "Umbau Lager", quantity: 1000, unit: "Psch." as const, unitPrice: 1_000_000, taxRate: 1900 as const }],
      paymentPlan: PLAN,
      ...extra,
    });
    const quote = await invoices.finalizeQuote(ACTOR, draft.id);
    await invoices.setQuoteDecision(ACTOR, quote.id, entscheidung);
    // Angenommen am 10.11.; decided_at bleibt am versiegelten Angebot änderbar
    await sql`update quotes set decided_at = '2026-11-10T09:00:00Z' where id = ${quote.id}`;
    return quote;
  }

  const finalisieren = (id: string) => invoices.finalizeInvoice(ACTOR, id, kleinunternehmerStand);

  it.each([
    ["gmbh", "SKR04", "soll"],
    ["einzelunternehmen", "SKR03", "ist"],
  ] as const)(
    "Entwurf zur Fälligkeit, offene Zeile geschätzt, festgeschriebene nur als Forderung, Steuer nach Versteuerung; Storno öffnet die Zeile (%s, %s, %s)",
    async (rechtsform, kontenrahmen, versteuerung) => {
      await firma(sql, { rechtsform, kontenrahmen, versteuerung });
      const contactId = await kunde(contacts);
      const quote = await angebot(contactId);
      const anzahlung = await finalisieren((await invoices.abschlagFromPlan(ACTOR, quote.id, "2026-11-16", 0, null)).id);
      // Entwurf vom 18.11., 14 Tage Zahlungsziel: fällig Mittwoch, 02.12.
      await invoices.abschlagFromPlan(ACTOR, quote.id, "2026-11-18", 1, null);

      const k = await kontext.ladeKontext(HEUTE, "13w");
      const { posten, hinweise } = await abschlaege.abschlaegePosten(k);
      expect(hinweise).toEqual([]);
      // Bei Ist wie bei Soll entsteht die Steuer einer Anzahlung mit der Zahlung (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 4 UStG); ein
      // Abschlag, der erst nach dem Ende der Leistung kommt, ist bei Soll keine Anzahlung mehr (Satz 1)
      expect(posten).toEqual([
        {
          datum: "2026-12-02",
          betrag: 357_000,
          richtung: "ein",
          text: `2. Abschlag 30\u00a0% · ${quote.number} · Nordwerk Software GmbH`,
          quelle: { art: "abschlag", id: quote.id },
          sicherheit: "erwartet",
          steuer: { betrag: 57_000, datum: "2026-12-02" },
        },
        {
          // Ohne Rechnung, nicht die erste Zeile: Ende der Leistung 29.01.2027 + 14 Tage
          datum: "2027-02-12",
          betrag: 238_000,
          richtung: "ein",
          text: `3. Abschlag 20\u00a0% · ${quote.number} · Nordwerk Software GmbH`,
          quelle: { art: "abschlag", id: quote.id },
          sicherheit: "geschaetzt",
          steuer: { betrag: 38_000, datum: versteuerung === "soll" ? "2027-01-29" : "2027-02-12" },
        },
      ]);
      // Der festgeschriebene Abschlag steht einmal, als offene Forderung bzw. Anforderung
      const forderungen = await offene.offenePostenPosten(k, { ueberfaellige: true });
      expect(forderungen.filter((p) => p.quelle.id === anzahlung.id)).toHaveLength(1);

      // Die Steuer der Abschläge geht in die geschätzte Umsatzsteuer des Zeitraums, in dem sie entsteht, und ist mit ihm
      // fällig wie jede andere; 6 Monate, damit der Zeitraum des letzten Abschlags mitzählt
      const k6 = await kontext.ladeKontext(HEUTE, "6m");
      const jeZeitraum = async (liste: typeof posten) =>
        new Map((await umsatzsteuer.umsatzsteuerPostenLaden(k6, liste)).map((p) => [p.quelle.id, { datum: p.datum, wirkung: wirkung(p) }]));
      const [mit, ohne] = [await jeZeitraum(posten), await jeZeitraum([])];
      const differenz = [...mit].flatMap(([id, p]) =>
        p.wirkung !== (ohne.get(id)?.wirkung ?? 0) ? [[id, p.datum, p.wirkung - (ohne.get(id)?.wirkung ?? 0)]] : [],
      );
      // Monatliche Voranmeldung, fällig am 10. des Folgemonats (§ 18 Abs. 1 UStG), am Wochenende am Werktag danach (§ 108 Abs. 3 AO)
      expect(differenz).toEqual([
        ["2026-12", "2027-01-11", -57_000],
        versteuerung === "soll" ? ["2027-01", "2027-02-10", -38_000] : ["2027-02", "2027-03-10", -38_000],
      ]);

      // Storno der Anzahlung: Zeile 1 ist wieder offen und zählt zur Annahme bzw. ab heute plus Zahlungsziel
      await invoices.cancelInvoice(ACTOR, anzahlung.id, "2026-11-19");
      const nachStorno = await abschlaege.abschlaegePosten(await kontext.ladeKontext(HEUTE, "13w"));
      expect(nachStorno.posten.map((p) => [p.text.slice(0, 2), p.datum, p.betrag, p.sicherheit])).toEqual([
        ["1.", "2026-12-04", 357_000, "geschaetzt"],
        ["2.", "2026-12-02", 357_000, "erwartet"],
        // 29.01.2027 + 14 Tage
        ["3.", "2027-02-12", 238_000, "geschaetzt"],
      ]);
    },
    60_000,
  );

  it("abgelehnt, als Ganzes oder über die Auftragsbestätigung abgerechnet, bezahlter Entwurf oder fremde Währung nicht; ohne Leistungszeitraum mit Hinweis (SKR03, Ist)", async () => {
    await firma(sql, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const contactId = await kunde(contacts);
    await angebot(contactId, {}, "abgelehnt");
    const ganz = await angebot(contactId);
    await invoices.quoteToInvoice(ACTOR, ganz.id, "2026-11-12");
    const ohneZeitraum = await angebot(contactId, { serviceFrom: null, serviceTo: null });
    // Über die Auftragsbestätigung abgerechnet: Der Plan des Angebots gilt nicht mehr
    const bestaetigt = await angebot(contactId);
    const { confirmation } = await invoices.createOrderConfirmation(ACTOR, { quoteId: bestaetigt.id }, "2026-11-11", { id: crypto.randomUUID() });
    await invoices.confirmationToInvoice(ACTOR, confirmation.id, "2026-11-12");
    // Anzahlung als Entwurf „bereits bezahlt“: Das Geld ist schon da, die übrigen Zeilen zählen
    const bezahlt = await angebot(contactId);
    const barEntwurf = await invoices.abschlagFromPlan(ACTOR, bezahlt.id, "2026-11-16", 0, null);
    await sql`update invoices set payment_method = 'bereits_bezahlt', paid_on = '2026-11-16', paid_via = 'bar' where id = ${barEntwurf.id}`;
    const zuerich = await contacts.createContact(ACTOR, {
      kundennummer: "",
      name: "Zürich Digital AG",
      strasse: "Bahnhofstrasse 1",
      plz: "8001",
      ort: "Zürich",
      land: "CH",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const chf = await angebot(zuerich.id, {
      currency: "CHF",
      taxTreatment: "drittland",
      exemptionReason: "Nicht im Inland steuerbare Leistung",
      lines: [{ description: "Umbau Filiale Zürich", quantity: 1000, unit: "Psch." as const, unitPrice: 1_000_000, taxRate: 0 as const }],
    });

    const bericht = await vorschau.liquiditaetsvorschau(HEUTE, "13w");
    const posten = bericht.vorschau.zeitraeume.flatMap((z) => z.posten).filter((p) => p.quelle.art === "abschlag");
    // Ohne Leistungszeitraum nur die erste Zeile; zum Angebot mit bezahltem Entwurf die beiden weiteren zum Ende der Leistung
    expect(posten.map((p) => [p.quelle.id, p.text.slice(0, 2), p.datum])).toEqual([
      [ohneZeitraum.id, "1.", "2026-12-04"],
      [bezahlt.id, "2.", "2027-02-12"],
      [bezahlt.id, "3.", "2027-02-12"],
    ]);
    expect(bericht.hinweise).toEqual(
      expect.arrayContaining([
        `Angebot ${ohneZeitraum.number}: 2 Abschläge aus dem Zahlungsplan fehlen in der Vorschau, weil das Angebot keinen Leistungszeitraum nennt.`,
        `Angebot ${chf.number}: Der Zahlungsplan in CHF fehlt in der Vorschau, sie rechnet in Euro.`,
      ]),
    );
  }, 60_000);

  it("Soll: Leistung in einem schon abgegebenen Monat, die Steuer der Abschläge fehlt nicht (Nachtrag, SKR04)", async () => {
    await firma(sql, { kontenrahmen: "SKR04", versteuerung: "soll" });
    const contactId = await kunde(contacts);
    // Leistung bis 31.10., Voranmeldung Oktober schon gesendet (ohne die Abschläge: keine Rechnung im Journal)
    await angebot(contactId, { serviceFrom: "2026-09-01", serviceTo: "2026-10-31" });
    await sql`insert into vat_returns (year, month, status, kz81, kz86, kz66, kz83, sent_at) values (2026, 10, 'sent', 0, 0, 0, 0, now())`;
    const k = await kontext.ladeKontext(HEUTE, "13w");
    const { posten } = await abschlaege.abschlaegePosten(k);
    // Drei offene Zeilen (30 %, 30 %, 20 % von 10.000 € netto): 1.520 € Umsatzsteuer
    expect(posten.reduce((s, p) => s + (p.steuer?.betrag ?? 0), 0)).toBe(152_000);
    const summe = async (liste: typeof posten) => (await umsatzsteuer.umsatzsteuerPostenLaden(k, liste)).reduce((s, p) => s + wirkung(p), 0);
    // Die Steuer ist geschuldet (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 1 UStG) und geht ab, auch wenn ihr Monat schon abgegeben ist
    expect((await summe(posten)) - (await summe([]))).toBe(-152_000);
  }, 60_000);

  it("nennt ein Angebot in fremder Währung nicht mehr, wenn alle Abschläge festgeschrieben sind (SKR04, Soll)", async () => {
    await firma(sql, { kontenrahmen: "SKR04", versteuerung: "soll" });
    const zuerich = await contacts.createContact(ACTOR, {
      kundennummer: "",
      name: "Zürich Digital AG",
      strasse: "Bahnhofstrasse 1",
      plz: "8001",
      ort: "Zürich",
      land: "CH",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const chf = await angebot(zuerich.id, {
      currency: "CHF",
      taxTreatment: "drittland",
      exemptionReason: "Nicht im Inland steuerbare Leistung",
      lines: [{ description: "Umbau Filiale Zürich", quantity: 1000, unit: "Psch." as const, unitPrice: 1_000_000, taxRate: 0 as const }],
    });
    const hinweise = async () => (await abschlaege.abschlaegePosten(await kontext.ladeKontext(HEUTE, "13w"))).hinweise;
    // Der Kurs des Monats der Leistung, damit die Abschläge Euro-Summen haben und sich festschreiben lassen
    const { storeExchangeRates } = await import("../stammdaten/exchange-rates.ts");
    await storeExchangeRates(ACTOR, [{ currency: "CHF", month: "2027-01", rate: "0.94" }], "bmf");
    const abschlag = async (datum: string, zeile: number) => finalisieren((await invoices.abschlagFromPlan(ACTOR, chf.id, datum, zeile, null)).id);
    for (const zeile of [0, 1]) await abschlag("2026-11-16", zeile);
    // Die dritte Zeile ist noch offen
    expect(await hinweise()).toEqual([`Angebot ${chf.number}: Der Zahlungsplan in CHF fehlt in der Vorschau, sie rechnet in Euro.`]);
    await abschlag("2026-11-17", 2);
    // Offen ist nur noch der Rest, den die Schlussrechnung abrechnet: Es fehlt nichts
    expect(await hinweise()).toEqual([]);
  }, 60_000);

  it("folgt dem Zahlungsverhalten des Kunden (#2759) (SKR03, Ist)", async () => {
    await firma(sql, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const contactId = await kunde(contacts);
    // Drei bezahlte Rechnungen, fällig 14 Tage nach Rechnungsdatum, bezahlt 5, 12 und 20 Tage danach: Median 12
    for (const [datum, zahltag] of [
      ["2026-06-01", "2026-06-20"],
      ["2026-07-01", "2026-07-27"],
      ["2026-08-03", "2026-09-06"],
    ] as const) {
      const draft = await invoices.createDraft(ACTOR, {
        contactId,
        issueDate: datum,
        serviceFrom: null,
        serviceTo: null,
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        lines: [{ description: "Beratung", quantity: 1000, unit: "Std." as const, unitPrice: 100_000, taxRate: 1900 as const }],
      });
      const r = await finalisieren(draft.id);
      await bank.createCashInvoiceEntry(ACTOR, { invoiceId: r.id, date: zahltag, amount: 119_000 }, zahltag);
    }
    const quote = await angebot(contactId);
    const { posten } = await abschlaege.abschlaegePosten(await kontext.ladeKontext(HEUTE, "13w"));
    // 04.12. + 12 Tage = 16.12.
    expect(posten[0]).toMatchObject({
      quelle: { id: quote.id },
      datum: "2026-12-16",
      zahlungsverhalten: { faellig: "2026-12-04", tage: 12 },
      steuer: { betrag: 57_000, datum: "2026-12-16" },
    });
  }, 60_000);

  it("Annahme nach deutscher Zeit; ohne Plan, der nach der Auswahl des Kunden nicht aufgeht (SKR03, Ist, TDD-Review)", async () => {
    await firma(sql, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const contactId = await kunde(contacts);
    // Angenommen am 10.11. um 00:30 Uhr in Berlin, in UTC noch der 09.11.
    const quote = await angebot(contactId);
    await sql`update quotes set decided_at = '2026-11-09T23:30:00Z' where id = ${quote.id}`;
    // Plan mit 5.000 € Anzahlung; der Kunde wählt die Alternative über 1.000 € netto, der Plan übersteigt dann den Auftrag
    const draft = await invoices.createQuoteDraft(ACTOR, {
      contactId,
      issueDate: "2026-11-02",
      validUntil: "2026-12-31",
      serviceFrom: "2026-11-16",
      serviceTo: "2027-01-29",
      note: "",
      lines: [
        { description: "Umbau Lager", quantity: 1000, unit: "Psch." as const, unitPrice: 1_000_000, taxRate: 1900 as const, kind: null },
        { description: "Umbau Lager, klein", quantity: 1000, unit: "Psch." as const, unitPrice: 100_000, taxRate: 1900 as const, kind: "alternative" as const },
      ],
      paymentPlan: [
        { label: "Anzahlung", share: { kind: "betrag", value: 500_000 }, due: "Auftragserteilung" },
        { label: "Schluss", share: { kind: "rest" }, due: "Abnahme" },
      ],
    });
    const zuGross = await invoices.finalizeQuote(ACTOR, draft.id);
    await invoices.setQuoteDecision(ACTOR, zuGross.id, "angenommen", [2]);

    const { posten } = await abschlaege.abschlaegePosten(await kontext.ladeKontext("2026-11-09", "13w"));
    // 10.11. + 14 Tage = Dienstag, 24.11. (mit dem UTC-Tag 09.11. wäre es der 23.11.)
    expect(posten.map((p) => [p.quelle.id, p.text.slice(0, 2), p.datum])).toEqual([
      [quote.id, "1.", "2026-11-24"],
      [quote.id, "2.", "2027-02-12"],
      [quote.id, "3.", "2027-02-12"],
    ]);
  }, 60_000);
});
