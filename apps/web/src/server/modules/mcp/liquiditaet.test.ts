import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { EmployeeInput } from "../lohn/employees.ts";
import { ACTOR, firma } from "../liquiditaet/test-liquiditaet.ts";

/*
 * Werkzeug liquiditaet (#1381) gegen Postgres: dieselben Zahlen wie die Vorschau der Seite, Horizont und Schalter für
 * überfällige Forderungen, Blättern der Posten, Mindestbestand im gewählten Horizont, alte Kontostände, keine IBAN und keine
 * Steuernummer. Das Werkzeug unterscheidet nicht nach Kontenrahmen oder Versteuerung; der Vergleich mit der Vorschau läuft
 * trotzdem mit SKR03/Ist und SKR04/Soll, die Vorschau selbst decken die Tests in modules/liquiditaet ab.
 */

const HEUTE = "2026-11-20";
const IBANS = ["DE02100100100006820101", "DE02120300000000202051", "DE02500105170137075030"] as const;

describe.skipIf(!testDatabaseUrl)("MCP-Werkzeug liquiditaet (Postgres)", () => {
  let sql: postgres.Sql;
  let tools: typeof import("./tools.ts");
  let mcp: typeof import("./index.ts");
  let server: typeof import("./server.ts");
  let liquiditaet: typeof import("../liquiditaet/index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");

  // Eingabe wie der MCP-Server sie prüft, mit den Standardwerten des Schemas
  const run = (args: Record<string, unknown> = {}) => {
    const tool = tools.MCP_TOOLS.find((t) => t.name === "liquiditaet")!;
    return tool.run(z.object(tool.input).parse(args), { today: HEUTE }) as Promise<Ergebnis>;
  };

  beforeAll(async () => {
    sql = await setupTestDb();
    tools = await import("./tools.ts");
    mcp = await import("./index.ts");
    server = await import("./server.ts");
    liquiditaet = await import("../liquiditaet/index.ts");
    stammdaten = await import("../stammdaten/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /**
   * Giro 10.000 € vom 19.11., Steuerkonto 2.000 € vom 10.11. (alt), Rücklage 5.000 €; Miete 5.000 € je Monat ab 01.12.,
   * überfällige Rechnung 3.000 € (fällig 01.11.), eine über 1.500 € am Tag der ersten Miete und eine über 1.000 € am 10.02.,
   * damit Tiefpunkt und Ende auseinanderliegen
   */
  async function bestand(kontenrahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "ist" | "soll" = "ist") {
    await firma(sql, { kontenrahmen, versteuerung });
    for (const [name, purpose, iban, stand, bis] of [
      ["Giro", "geschaeft", IBANS[0], 1_000_000, "2026-11-19"],
      ["Steuerkonto", "steuer", IBANS[1], 200_000, "2026-11-10"],
      ["Rücklage", "ruecklage", IBANS[2], 500_000, "2026-11-19"],
    ] as const) {
      const [konto] = await sql<{ id: string }[]>`insert into bank_accounts (name, purpose, iban) values (${name}, ${purpose}, ${iban}) returning id`;
      await sql`insert into bank_imports (bank_account_id, filename, sha256, format, period_from, period_to, closing_balance, added, skipped)
        values (${konto!.id}, 'a.csv', ${name.padEnd(64, "0")}, 'camt', '2026-11-01', ${bis}, ${stand}, 1, 0)`;
    }
    await sql`insert into recurring_documents (name, status, supplier_name, payment, amounts, tax_shown, kleinbetrag,
        recurrence, anchor_day, start_date, next_date, due_days, sha256, filename, mime_type, size)
      values ('Miete', 'aktiv', 'Vermieter', 'bank', ${JSON.stringify([{ taxRate: 0, net: 500_000, tax: 0, category: "miete" }])}::jsonb, false, false,
              'P1M', 1, '2026-01-01', '2026-12-01', 0, ${"b".repeat(64)}, 'vertrag.pdf', 'application/pdf', 1)`;
    const kaeufer = JSON.stringify({ name: "Nordwerk Software GmbH" });
    await sql`insert into invoices (kind, status, number, locked_at, issue_date, due_date, net, tax, gross, buyer) values
      ('rechnung', 'final', 'RE-0001', now(), '2026-10-18', '2026-11-01', 300000, 0, 300000, ${kaeufer}::jsonb),
      ('rechnung', 'final', 'RE-0002', now(), '2026-11-15', '2026-12-01', 150000, 0, 150000, ${kaeufer}::jsonb),
      ('rechnung', 'final', 'RE-0003', now(), '2026-11-15', '2027-02-10', 100000, 0, 100000, ${kaeufer}::jsonb)`;
  }

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)("liefert dieselben Zahlen wie die Vorschau der Seite (%s, %s)", async (kontenrahmen, versteuerung) => {
    await bestand(kontenrahmen, versteuerung);
    const ergebnis = await run();
    const { vorschau } = await liquiditaet.liquiditaetsvorschau(HEUTE, "13w");
    const euro = (c: number) => c / 100;

    expect(ergebnis).toMatchObject({ heute: HEUTE, bis: "2027-02-18", horizont: "13w", ueberfaelligeForderungen: true });
    expect(ergebnis.zusammenfassung).toEqual({
      start: euro(vorschau.start),
      ende: euro(vorschau.ende),
      tiefpunkt: { datum: vorschau.tiefpunkt.datum, stand: euro(vorschau.tiefpunkt.stand) },
      eingaenge: euro(vorschau.eingaenge),
      ausgaenge: euro(vorschau.ausgaenge),
      ruecklage: 5000,
    });
    // Start ohne Rücklage: 10.000 € + 2.000 €; drei Mieten, drei Rechnungen; Tiefpunkt nach der dritten Miete
    expect(ergebnis.zusammenfassung).toMatchObject({
      start: 12000,
      eingaenge: 5500,
      ausgaenge: 15000,
      ende: 2500,
      tiefpunkt: { datum: "2027-02-01", stand: 1500 },
    });
    expect(ergebnis.zeitraeume).toHaveLength(vorschau.zeitraeume.length);
    expect(ergebnis.zeitraeume[0]).toEqual({
      von: "2026-11-20",
      bis: "2026-11-22",
      anfang: 12000,
      eingaenge: 0,
      ausgaenge: 0,
      ende: 12000,
      tiefpunkt: { datum: "2026-11-20", stand: 12000 },
      anzahlPosten: 0,
    });
    expect(ergebnis.zeitraeume[2]).toEqual({
      von: "2026-11-30",
      bis: "2026-12-06",
      anfang: 15000,
      eingaenge: 1500,
      ausgaenge: 5000,
      ende: 11500,
      tiefpunkt: { datum: "2026-12-01", stand: 11500 },
      anzahlPosten: 2,
    });
    expect(ergebnis.total).toBe(vorschau.zeitraeume.flatMap((z) => z.posten).length);
    expect(ergebnis.posten[0]).toEqual({
      datum: "2026-11-23",
      betrag: 3000,
      richtung: "eingang",
      text: "RE-0001 · Nordwerk Software GmbH",
      quelle: { art: "Rechnung", id: expect.any(String) },
      sicherheit: "geschätzt",
      ueberfaellig: true,
      faellig: "2026-11-01",
      privat: false,
      // Jeder Posten verlinkt seine Quelle wie die Seite
      link: expect.stringMatching(/\/rechnungen\/[0-9a-f-]{36}$/),
    });
    expect(ergebnis.posten[2]).toMatchObject({
      datum: "2026-12-01",
      betrag: 5000,
      richtung: "ausgang",
      quelle: { art: "Dauerbeleg" },
      link: expect.stringMatching(/\/dauerbelege\/[0-9a-f-]{36}$/),
      sicherheit: "erwartet",
      ueberfaellig: false,
    });
    expect(ergebnis.link).toMatch(/\/auswertungen\/liquiditaet$/);
  });

  it("Horizont und Schalter für überfällige Forderungen wirken wie auf der Seite und stehen im Link", async () => {
    await bestand();
    const kurz = await run({ horizont: "4w" });
    expect(kurz).toMatchObject({ bis: "2026-12-17", horizont: "4w", total: 3 });
    expect(kurz.zeitraeume.map((z) => z.von)).toEqual(["2026-11-20", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"]);
    expect(kurz.zusammenfassung).toMatchObject({ ende: 11500, eingaenge: 4500, ausgaenge: 5000 });
    expect(kurz.link).toMatch(/\/auswertungen\/liquiditaet\?horizont=4w$/);

    const ohne = await run({ horizont: "4w", ueberfaellige: false });
    expect(ohne).toMatchObject({ ueberfaelligeForderungen: false, total: 2 });
    expect(ohne.posten.map((p) => p.text)).toEqual(["RE-0002 · Nordwerk Software GmbH", "Miete · Vermieter"]);
    expect(ohne.zusammenfassung).toMatchObject({ eingaenge: 1500, ende: 8500 });
    expect(ohne.link).toMatch(/\?horizont=4w&ueberfaellige=false$/);

    // Skonto ab Werk aus; an steht es in Ergebnis und Link (ohne E-Rechnung mit Skonto ändert es hier nichts)
    expect(kurz).toMatchObject({ skonto: false });
    const skonto = await run({ horizont: "4w", skonto: true });
    expect(skonto).toMatchObject({ skonto: true, total: 3 });
    expect(skonto.link).toMatch(/\?horizont=4w&skonto=true$/);

    const monate = await run({ horizont: "12m" });
    expect(monate.zeitraeume[1]).toMatchObject({ von: "2026-12-01", bis: "2026-12-31" });
  });

  it("vermerkt private Posten, etwa die Einkommensteuer im Einzelunternehmen, und nennt die Quelle lesbar mit Link", async () => {
    const { postenAusgabe: ausgabe } = await import("./liquiditaet.ts");
    const postenAusgabe = (p: Parameters<typeof ausgabe>[0]) => ausgabe(p, (pfad) => `https://haben.example${pfad}`);
    expect(
      postenAusgabe({
        datum: "2026-12-10",
        betrag: 123_456,
        richtung: "aus",
        text: "Einkommensteuer, wie zuletzt gezahlt",
        quelle: { art: "vorauszahlung", id: "2026" },
        sicherheit: "geschaetzt",
        privat: true,
      }),
    ).toEqual({
      datum: "2026-12-10",
      betrag: 1234.56,
      richtung: "ausgang",
      text: "Einkommensteuer, wie zuletzt gezahlt",
      quelle: { art: "Vorauszahlung", id: "2026" },
      sicherheit: "geschätzt",
      ueberfaellig: false,
      privat: true,
      link: "https://haben.example/bank?umsatz=2026&konto=alle&filter=alle",
    });
    // Löhne aus früheren Zeiträumen haben keine Quelle: id null statt leerem Text
    expect(
      postenAusgabe({
        datum: HEUTE,
        betrag: 210_000,
        richtung: "aus",
        text: "Löhne aus früheren Zeiträumen",
        quelle: { art: "lohn", id: "" },
        sicherheit: "fest",
      }).quelle,
    ).toEqual({ art: "Lohn", id: null });
    // Abschlag aus dem Zahlungsplan: Link auf das Angebot (#2538)
    expect(
      postenAusgabe({
        datum: "2026-12-04",
        betrag: 357_000,
        richtung: "ein",
        text: "1. Anzahlung 30 % · AN-2026-004 · Muster GmbH",
        quelle: { art: "abschlag", id: "a1" },
        sicherheit: "geschaetzt",
      }),
    ).toMatchObject({ quelle: { art: "Abschlag", id: "a1" }, link: "https://haben.example/angebote/a1" });
    // Nachzahlung der Vorjahre: Umsatzsteuer in die Jahreserklärung, Körperschaftsteuer in den Abschluss
    expect(
      postenAusgabe({
        datum: "2026-12-02",
        betrag: 200_000,
        richtung: "aus",
        text: "Körperschaftsteuer und Soli 2025, Nachzahlung laut Steuerberechnung",
        quelle: { art: "nachzahlung", id: "kst-2025" },
        sicherheit: "erwartet",
      }),
    ).toMatchObject({ quelle: { art: "Nachzahlung", id: "kst-2025" }, link: "https://haben.example/abschluss/2025" });
    // Zum Skonto-Termin: Betrag schon gekürzt, dazu Fälligkeit, Satz und Abzug in Euro
    expect(
      postenAusgabe({
        datum: "2026-09-22",
        betrag: 21_132,
        richtung: "aus",
        text: "RE-2026/0815 · Netzwerk Hosting GmbH",
        quelle: { art: "beleg", id: "b1" },
        sicherheit: "fest",
        skonto: { faellig: "2026-09-29", prozent: 250, abzug: 431 },
      }),
    ).toMatchObject({ betrag: 211.32, skonto: { faelligkeit: "2026-09-29", prozent: 2.5, abzug: 4.31 }, link: "https://haben.example/belege/b1" });
    // Zahlungsverhalten liefert den erwarteten Termin und die Fälligkeit getrennt (#2759)
    expect(
      postenAusgabe({
        datum: "2026-03-11",
        betrag: 119_000,
        richtung: "ein",
        text: "RE-0001 · Nordwerk Software GmbH",
        quelle: { art: "rechnung", id: "r1" },
        sicherheit: "erwartet",
        zahlungsverhalten: { faellig: "2026-02-27", tage: 12 },
      }),
    ).toMatchObject({ datum: "2026-03-11", zahlungsverhalten: { faelligkeit: "2026-02-27", tageNachFaelligkeit: 12 } });
  });

  it("blättert die Posten mit limit und offset, ohne einen doppelt", async () => {
    await bestand();
    const alle = await run();
    expect(alle.total).toBe(6);
    const seiten = await Promise.all([0, 2, 4].map((offset) => run({ limit: 2, offset })));
    expect(seiten.map((s) => [s.limit, s.offset, s.posten.length])).toEqual([
      [2, 0, 2],
      [2, 2, 2],
      [2, 4, 2],
    ]);
    expect(seiten.flatMap((s) => s.posten)).toEqual(alle.posten);
    // Zusammenfassung und Zeiträume hängen nicht an der Seite
    expect(seiten[2]!.zusammenfassung).toEqual(alle.zusammenfassung);
    expect(seiten[2]!.zeitraeume).toEqual(alle.zeitraeume);
  });

  it("blättert an den Grenzen: angebrochene letzte Seite, offset am und hinter dem Ende, limit außerhalb 1 bis 200", async () => {
    await bestand();
    const alle = await run();
    expect((await run({ limit: 4, offset: 4 })).posten).toEqual(alle.posten.slice(4));
    for (const offset of [6, 100]) {
      const leer = await run({ offset });
      expect([leer.total, leer.offset, leer.posten]).toEqual([6, offset, []]);
      expect(leer.zusammenfassung).toEqual(alle.zusammenfassung);
    }
    for (const falsch of [{ limit: 0 }, { limit: 201 }, { offset: -1 }, { limit: 1.5 }]) expect(() => run(falsch)).toThrow();
  });

  it("warnt vor dem Mindestbestand im gewählten Horizont wie die Seite, ohne ihn gar nicht", async () => {
    await bestand();
    expect((await run()).mindestbestand).toBeNull();

    await stammdaten.setMindestbestand(ACTOR, 800_000);
    // 13 Wochen: nach der zweiten Miete am 01.01. 6.500 €, 1.500 € darunter; derselbe Tag wie in der Übersicht
    const lang = await run();
    expect(lang.mindestbestand).toEqual({
      betrag: 8000,
      unterschritten: {
        datum: "2027-01-01",
        stand: 6500,
        fehlt: 1500,
        text: "Kontostand unterschreitet Mindestbestand am 01.01.2027. Erwartet 6.500,00 €, 1.500,00 € unter dem Mindestbestand von 8.000,00 €.",
      },
    });
    expect(await liquiditaet.mindestbestandWarnung(HEUTE)).toMatchObject({ datum: "2027-01-01", stand: 650_000 });
    // 4 Wochen: der Stand bleibt über 8.000 €
    expect((await run({ horizont: "4w" })).mindestbestand).toEqual({ betrag: 8000, unterschritten: null });
  });

  it("ohne bekannten Kontostand keine Warnung, dafür ein Hinweis", async () => {
    await bestand();
    await stammdaten.setMindestbestand(ACTOR, 800_000);
    await leeren(sql)`truncate bank_imports cascade`;
    const ergebnis = await run();
    expect(ergebnis.mindestbestand).toEqual({ betrag: 8000, unterschritten: null });
    expect(ergebnis.hinweise).toEqual([
      expect.stringContaining("kein Konto im Startwert"),
      (await import("../liquiditaet/vorauszahlungen.ts")).EST_VORAUSZAHLUNG_UNBEKANNT,
    ]);
    // Die Rücklage zählt nicht zum Startwert; ohne Stand fehlt sie in der Rücklage
    expect(ergebnis.konten.map((k) => [k.name, k.warnung])).toEqual([
      ["Giro", "Kein Kontostand bekannt; das Konto fehlt im Startwert."],
      ["Rücklage", "Kein Kontostand bekannt; das Konto fehlt in der Rücklage."],
      ["Steuerkonto", "Kein Kontostand bekannt; das Konto fehlt im Startwert."],
    ]);
    expect(ergebnis.konten.map((k) => [k.stand, k.datum])).toEqual(Array(3).fill([null, null]));
  });

  it("gibt die Hinweise der Vorschau weiter, etwa ein Darlehen ohne Rate", async () => {
    await bestand();
    const bank = await import("../bank/index.ts");
    await bank.createLoan(ACTOR, {
      name: "Leasingbank",
      lender: "sonstige",
      term: "ohne",
      purpose: "betrieb",
      openingBalance: 5000_00,
      openingDate: "2026-10-31",
    });
    expect((await run()).hinweise).toEqual([
      // Im Einzelunternehmen ohne zugeordnete Zahlung zur Einkommensteuer fehlen deren Vorauszahlungen (#2739)
      (await import("../liquiditaet/vorauszahlungen.ts")).EST_VORAUSZAHLUNG_UNBEKANNT,
      "Für das Darlehen „Leasingbank“ ist noch keine Rate zugeordnet; sie fehlt in der Vorschau.",
    ]);
  });

  it("nennt je Konto Stand, Tag und offene Umsätze, warnt bei altem Stand und gibt weder IBAN noch Steuernummer heraus", async () => {
    await bestand();
    // Zwei Umsätze auf dem Giro ohne Zuordnung
    await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, purpose, dedup_hash)
      select i.bank_account_id, i.id, '2026-11-18', -100 * g, 'Händler', 'Kauf ' || g, 'giro-' || g
      from bank_imports i join bank_accounts a on a.id = i.bank_account_id, generate_series(1, 2) g where a.name = 'Giro'`;
    const ergebnis = await run();
    // Reihenfolge wie die Bankseite
    expect(ergebnis.konten).toEqual([
      { name: "Giro", zweck: "geschaeft", imStartwert: true, stand: 10000, datum: "2026-11-19", offeneUmsaetze: 2 },
      { name: "Rücklage", zweck: "ruecklage", imStartwert: false, stand: 5000, datum: "2026-11-19", offeneUmsaetze: 0 },
      {
        name: "Steuerkonto",
        zweck: "steuer",
        imStartwert: true,
        stand: 2000,
        datum: "2026-11-10",
        offeneUmsaetze: 0,
        warnung: "Kontostand vom 2026-11-10, älter als 3 Tage.",
      },
    ]);
    expect(ergebnis.hinweise).toEqual([(await import("../liquiditaet/vorauszahlungen.ts")).EST_VORAUSZAHLUNG_UNBEKANNT]);
    const text = JSON.stringify(ergebnis);
    for (const kennung of [...IBANS, "DE89370400440532013000", "198/113/10010", "DE123456789"]) expect(text).not.toContain(kennung);
  });

  it("nennt den Lohn als Summe je Zahltag, ohne Namen, IBAN, Steuer-ID oder Versicherungsnummer der Beschäftigten", async () => {
    await bestand();
    const lohn = await import("../lohn/index.ts");
    const leerenLohn = () => leeren(sql)`truncate payslip_cancellations, payslips, payroll_runs, employees, year_closings cascade`;
    await leerenLohn();
    try {
      const person = {
        vorname: "Erika",
        nachname: "Muster",
        strasse: "Lindenweg 1",
        plz: "93047",
        ort: "Regensburg",
        geburtsdatum: "1980-04-12",
        steuerId: "47291830467",
        steuerklasse: 1,
        konfession: null,
        art: "minijob",
        monatsgehalt: 520_00,
        krankenversicherung: "gesetzlich",
        zusatzbeitrag: 310,
        krankenkasse: "Techniker Krankenkasse",
        krankenkasseBetriebsnummer: "15027365",
        kinderlosenzuschlag: false,
        u1Satz: 160,
        u2Satz: 44,
        personengruppe: "109",
        beitragsgruppen: "6100",
        taetigkeitsschluessel: "431143111",
        svNummer: "12120480m123",
        statusfeststellung: "",
        eintritt: "2024-01-01",
        iban: "DE75 5121 0800 1245 1261 99",
      } satisfies EmployeeInput;
      await lohn.saveEmployee(ACTOR, null, person);
      await lohn.saveEmployee(ACTOR, null, { ...person, vorname: "Max", nachname: "Beispiel", steuerId: "57549285017", svNummer: "65170839j003" });
      await stammdaten.setLiquiditaetLohn(ACTOR, true);
      await lohn.abrechnen(ACTOR, { year: 2026, month: 11, zahltag: "2026-11-30" });
      for (const p of await sql<{ id: string }[]>`select id from payslips where locked_at is null`) {
        await lohn.festschreiben(ACTOR, { id: p.id }, HEUTE);
      }
      const [summe] = await sql<{ s: number }[]>`select sum(auszahlung)::int as s from payslips where month = 11`;

      const ergebnis = await run({ limit: 200 });
      const loehne = ergebnis.posten.filter((p) => p.quelle.art === "Lohn");
      // Beide November-Löhne in einem Posten am Zahltag, die Folgemonate fortgeschrieben
      expect(loehne[0]).toMatchObject({ datum: "2026-11-30", betrag: summe!.s / 100, text: "Löhne November 2026", richtung: "ausgang" });
      expect(loehne.length).toBeGreaterThan(1);
      const text = JSON.stringify(ergebnis);
      for (const kennung of [
        "Erika",
        "Muster",
        "Max",
        "Beispiel",
        "47291830467",
        "57549285017",
        "12120480m123",
        "65170839j003",
        "DE75",
        "5121 0800",
        "51210800",
      ]) {
        expect(text).not.toContain(kennung);
      }
    } finally {
      await leerenLohn();
    }
  });

  it("steht mit dem Recht haben:lesen in der Werkzeugliste, ohne es nicht", async () => {
    server.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens cascade`;
    await sql`insert into "user"(id,name,email,role) values (${ACTOR}, 'Testinhaber', 'inhaber@example.de', 'inhaber') on conflict do nothing`;
    await mcp.setMcpEnabled(ACTOR, true);
    const liste = async (scopes: Parameters<typeof mcp.createMcpToken>[0]["scopes"]) => {
      const { token } = await mcp.createMcpToken({ name: "Test", days: 30, scopes }, new Date(), ACTOR);
      return server.handleMcpRequest(
        new Request("http://localhost:3000/api/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
        }),
      );
    };
    const mit = (await (await liste(["haben:lesen"])).json()) as { result: { tools: { name: string; description: string }[] } };
    expect(mit.result.tools.find((t) => t.name === "liquiditaet")?.description).toContain("Schätzung");
    expect((await liste(["kontakte:lesen"])).status).toBe(403);
    expect(tools.MCP_TOOLS.find((t) => t.name === "liquiditaet")!.scope).toBe("haben:lesen");
  });
});

type Ergebnis = Awaited<ReturnType<typeof import("./liquiditaet.ts")["liquiditaet"]>>;
