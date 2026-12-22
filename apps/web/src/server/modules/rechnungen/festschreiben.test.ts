import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kuerzeKorrektur } from "./test-korrektur.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { pdfOf } from "../../test-erzeugtes-pdf.ts";

/** Wird während des Renderns von PDF und XML aufgerufen; der Test misst dort, ob die Hash-Kette gesperrt ist */
const rendering = vi.hoisted(() => ({ hook: null as null | (() => Promise<void>) }));

vi.mock("@haben/dokumente", async (importOriginal) => {
  const original = await importOriginal<typeof import("@haben/dokumente")>();
  return {
    ...original,
    buildEInvoice: async (...args: Parameters<typeof original.buildEInvoice>) => {
      await rendering.hook?.();
      return original.buildEInvoice(...args);
    },
  };
});

describe.skipIf(!testDatabaseUrl)("Festschreiben: PDF und XML vor der Sperre der Hash-Kette (Postgres)", () => {
  let sql: postgres.Sql;
  let other: postgres.Sql;
  let invoices: typeof import("./index.ts");
  let quotes: typeof import("./quotes.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  const actor = "test-user";
  let contactId: string;
  const year = Number(new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date()).slice(0, 4));

  /** Ist die Sperre der Hash-Kette gerade von einer anderen Transaktion belegt? (eigene Verbindung, sofort zurückgerollt) */
  async function chainLocked(): Promise<boolean> {
    const [row] = await other.begin((tx) => tx<{ free: boolean }[]>`select pg_try_advisory_xact_lock(hashtext('haben.audit_chain')) as free`);
    return !row!.free;
  }

  const draft = () => ({
    contactId,
    issueDate: `${year}-03-02`,
    serviceFrom: null,
    serviceTo: null,
    paymentTermDays: 14,
    format: "zugferd" as const,
    note: "",
    lines: [{ description: "Beratung", quantity: 1000, unit: "Std." as const, unitPrice: 10_000, taxRate: 1900 as const }],
  });

  const angebotsentwurf = () =>
    invoices.createQuoteDraft(actor, {
      contactId,
      issueDate: `${year}-03-02`,
      validUntil: `${year}-04-30`,
      serviceFrom: null,
      serviceTo: null,
      note: "",
      lines: draft().lines,
    });

  beforeAll(async () => {
    sql = await setupTestDb();
    other = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    invoices = await import("./index.ts");
    quotes = await import("./quotes.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await other?.end();
    await sql?.end();
  });

  beforeEach(async () => {
    rendering.hook = null;
    await leeren(sql)`truncate quote_lines, quotes, quote_number_counters, journal_lines, journal_entries, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, company, beleg_layouts, custom_fonts, letterhead_profiles cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    contactId = (
      await contacts.createContact(actor, {
        kundennummer: "10001",
        name: "Nordwerk Software GmbH",
        strasse: "Hafenstraße 5",
        plz: "20457",
        ort: "Hamburg",
        land: "DE",
        email: "buchhaltung@nordwerk.example",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      })
    ).id;
  });

  it("die Hash-Kette ist frei, solange PDF und XML einer Rechnung entstehen", async () => {
    const created = await invoices.createDraft(actor, draft());
    const seen: boolean[] = [];
    rendering.hook = async () => {
      seen.push(await chainLocked());
    };
    const final = await invoices.finalizeInvoice(actor, created.id, kleinunternehmerStand);
    expect(seen).toEqual([false]);
    expect(final).toMatchObject({ status: "final", number: `${year}-001`, numberCounter: 1 });
    expect(final.xml).toContain(`${year}-001`);
    // Und danach: Zähler, Rechnung und Buchung sind in derselben Transaktion geschrieben worden
    const [counter] = await sql`select last from invoice_number_counters where year = ${year}`;
    expect(counter!.last).toBe(1);
    const [entry] = await sql`select locked_at from journal_entries where source_id = ${created.id}`;
    expect(entry!.locked_at).not.toBeNull();
  }, 30_000);

  it.each([
    { fall: "Gründungsdatum im laufenden Jahr", offset: 0, grenze: 2_500_000 },
    { fall: "Gründungsdatum im Vorjahr", offset: 1, grenze: 10_000_000 },
    { fall: "Gründung unbekannt", offset: null, grenze: 10_000_000 },
  ])(
    "Kleinunternehmer ($fall): Rückfrage erst bei Überschreitung der Grenze",
    async ({ offset, grenze }) => {
      const { createCashIncome } = await import("../bank/index.ts");
      const { today } = await import("../../today.ts");
      const heute = today();
      const foundedOn = offset === null ? null : `${year - offset}-01-01`;
      await sql`update company set kleinunternehmer = true, founded_on = ${foundedOn} where id = 1`;
      const bar = (amount: number) =>
        createCashIncome(actor, { date: heute, amount, text: "Barumsatz", steuer: { behandlung: "kleinunternehmer", steuersatz: 0 } }, heute);
      const entwurf = (unitPrice: number) =>
        invoices.createDraft(actor, {
          ...draft(),
          issueDate: heute,
          taxTreatment: "kleinunternehmer",
          lines: [{ ...draft().lines[0]!, unitPrice, taxRate: 0 }],
        });
      const umsatz = grenze - 100;
      await bar(umsatz);
      const genau = await entwurf(100);
      expect(await invoices.finalizeInvoice(actor, genau.id, kleinunternehmerStand)).toMatchObject({ status: "final", numberCounter: 1 });

      const darueber = await entwurf(101);
      await expect(invoices.finalizeInvoice(actor, darueber.id, kleinunternehmerStand)).rejects.toMatchObject({ umsatz, rechnung: 101, grenze });
      expect(await sql`select status, number from invoices where id = ${darueber.id}`).toEqual([{ status: "draft", number: null }]);
      await bar(1);
      await expect(invoices.finalizeInvoice(actor, darueber.id, kleinunternehmerStand, { umsatz, rechnung: 101, grenze })).rejects.toMatchObject({
        umsatz: umsatz + 1,
      });
      const aktuell = { umsatz: umsatz + 1, rechnung: 101 };
      await expect(invoices.finalizeInvoice(actor, darueber.id, kleinunternehmerStand, { ...aktuell, grenze: grenze + 1 })).rejects.toMatchObject({ grenze });
      expect(await invoices.finalizeInvoice(actor, darueber.id, kleinunternehmerStand, { ...aktuell, grenze })).toMatchObject({
        status: "final",
        numberCounter: 2,
      });
    },
    30_000,
  );

  it("fragt ab 25.000,01 € Vorjahresumsatz auch bei einer kleinen Rechnung nach", async () => {
    const { bareinnahmePosting } = await import("@haben/core");
    const { withActor } = await import("../../db/actor.ts");
    const { openBooks, post } = await import("../buchhaltung/index.ts");
    const { today } = await import("../../today.ts");
    const heute = today();
    const vorjahr = `${year - 1}-12-31`;
    await sql`update company set kleinunternehmer = true, founded_on = ${`${year - 1}-01-01`} where id = 1`;
    const einnahme = (amount: number) =>
      withActor(actor, async (tx) => {
        const books = await openBooks(tx);
        await post(tx, books, {
          date: vorjahr,
          description: "Vorjahresumsatz",
          sourceType: "manuell",
          sourceId: crypto.randomUUID(),
          lines: bareinnahmePosting({ behandlung: "kleinunternehmer", steuersatz: 0 }, amount, books.kontenrahmen),
        });
      });
    const entwurf = () =>
      invoices.createDraft(actor, {
        ...draft(),
        issueDate: heute,
        taxTreatment: "kleinunternehmer",
        lines: [{ ...draft().lines[0]!, taxRate: 0 }],
      });

    await einnahme(2_500_000);
    const genau = await entwurf();
    expect(await invoices.finalizeInvoice(actor, genau.id, kleinunternehmerStand)).toMatchObject({ status: "final" });

    await einnahme(1);
    const darueber = await entwurf();
    const bestaetigung = { umsatz: 0, rechnung: 10_000, grenze: 10_000_000 };
    await expect(invoices.finalizeInvoice(actor, darueber.id, kleinunternehmerStand, bestaetigung)).rejects.toMatchObject({ vorjahresumsatz: 2_500_001 });
    expect(await sql`select status, number from invoices where id = ${darueber.id}`).toEqual([{ status: "draft", number: null }]);
    expect(await invoices.finalizeInvoice(actor, darueber.id, kleinunternehmerStand, { ...bestaetigung, vorjahresumsatz: 2_500_001 })).toMatchObject({
      status: "final",
    });
  }, 30_000);

  // § 19 Abs. 2 Satz 2 UStG: Der Verkauf aus dem Anlagevermögen zählt nicht zum Gesamtumsatz (#3185)
  it("schreibt einen Verkauf aus dem Anlagevermögen über der Umsatzgrenze ohne Rückfrage fest, dieselbe Rechnung ohne Kennzeichen nicht", async () => {
    const { createCashIncome } = await import("../bank/index.ts");
    const { today } = await import("../../today.ts");
    const heute = today();
    await sql`update company set kleinunternehmer = true, founded_on = ${`${year}-01-01`} where id = 1`;
    await createCashIncome(actor, { date: heute, amount: 2_400_000, text: "Barumsatz", steuer: { behandlung: "kleinunternehmer", steuersatz: 0 } }, heute);
    const entwurf = (assetDisposal: boolean) =>
      invoices.createDraft(actor, {
        ...draft(),
        issueDate: heute,
        taxTreatment: "kleinunternehmer",
        taxDetails: { exemption: null, ancillary: null, foreignPlace: null, assetDisposal },
        lines: [{ ...draft().lines[0]!, unitPrice: 200_000, taxRate: 0 }],
      });
    const ohne = await entwurf(false);
    await expect(invoices.finalizeInvoice(actor, ohne.id, kleinunternehmerStand)).rejects.toMatchObject({ rechnung: 200_000 });
    const verkauf = await entwurf(true);
    expect(await invoices.finalizeInvoice(actor, verkauf.id, kleinunternehmerStand)).toMatchObject({ status: "final" });
  }, 30_000);

  it("andere Schreibvorgänge laufen, während eine Rechnung gerendert wird", async () => {
    const created = await invoices.createDraft(actor, draft());
    let writtenMeanwhile = false;
    rendering.hook = async () => {
      // Ein Kontakt anlegen schreibt einen Audit-Eintrag; mit gesperrter Kette würde das bis zum Commit warten
      await contacts.createContact(actor, {
        kundennummer: "10002",
        name: "Südwerk AG",
        strasse: "Weg 1",
        plz: "80331",
        ort: "München",
        land: "DE",
        email: "",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      });
      writtenMeanwhile = true;
    };
    await invoices.finalizeInvoice(actor, created.id, kleinunternehmerStand);
    expect(writtenMeanwhile).toBe(true);
  }, 30_000);

  it("Nummern bleiben lückenlos und eindeutig, auch bei gleichzeitigem Festschreiben", async () => {
    const drafts = await Promise.all(Array.from({ length: 6 }, () => invoices.createDraft(actor, draft())));
    const finals = await Promise.all(drafts.map((d) => invoices.finalizeInvoice(actor, d.id, kleinunternehmerStand)));
    expect(finals.map((f) => f.numberCounter).sort((a, b) => a! - b!)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new Set(finals.map((f) => f.number)).size).toBe(6);
    const [counter] = await sql`select last from invoice_number_counters where year = ${year}`;
    expect(counter!.last).toBe(6);
  }, 60_000);

  it("ein Fehler beim Rendern verbraucht keine Nummer", async () => {
    const first = await invoices.createDraft(actor, draft());
    rendering.hook = async () => {
      throw new Error("Renderer abgestürzt");
    };
    await expect(invoices.finalizeInvoice(actor, first.id, kleinunternehmerStand)).rejects.toThrow(/Renderer abgestürzt/);
    rendering.hook = null;
    const [counter] = await sql`select last from invoice_number_counters where year = ${year}`;
    expect(counter).toBeUndefined();
    expect((await invoices.finalizeInvoice(actor, first.id, kleinunternehmerStand)).number).toBe(`${year}-001`);
  }, 30_000);

  it("ein eigenes Layout setzt in der Transaktion; scheitert es, bleibt der Entwurf und keine Nummer ist verbraucht (#609)", async () => {
    const { startvorlage } = await import("@haben/dokumente");
    const layouts = await import("../stammdaten/layouts.ts");
    const created = await layouts.createLayout(actor, { name: "Bricht", art: "beleg", source: startvorlage("beleg") });
    if (!("id" in created)) throw new Error("Rückfrage statt Anlegen");
    await layouts.assignLayout(actor, "rechnung", { kind: "eigen", id: created.id });
    // Wie ein Layout, das nach einem Update von Typst nicht mehr setzt
    await sql`update beleg_layouts set source = '#nichtda' where id = ${created.id}`;
    const entwurf = await invoices.createDraft(actor, draft());
    await expect(invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand)).rejects.toThrow(/Layout „Bricht“ ließ sich nicht setzen/);
    expect(await sql`select status, number, pdf from invoices where id = ${entwurf.id}`).toEqual([{ status: "draft", number: null, pdf: null }]);
    expect(await sql`select last from invoice_number_counters where year = ${year}`).toEqual([]);
    await sql`update beleg_layouts set source = ${startvorlage("beleg")} where id = ${created.id}`;
    expect((await invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand)).number).toBe(`${year}-001`);
  }, 60_000);

  /** Ergebnis von `vorgang`, während neun der zehn Verbindungen des Pools belegt sind; „haengt“, wenn er auf eine zweite wartet */
  async function mitEinerVerbindung<T>(vorgang: () => Promise<T>): Promise<T | "haengt"> {
    const { db } = await import("../../db/index.ts");
    let freigeben!: () => void;
    const freigabe = new Promise<void>((r) => (freigeben = r));
    let belegt = 0;
    const halter = Array.from({ length: 9 }, () =>
      db.transaction(async (tx) => {
        await tx.execute("select 1");
        belegt++;
        await freigabe;
      }),
    );
    try {
      await expect.poll(() => belegt).toBe(9);
      return await Promise.race([vorgang(), new Promise<"haengt">((r) => setTimeout(() => r("haengt"), 10_000))]);
    } finally {
      freigeben();
      await Promise.all(halter);
    }
  }

  // Holte es sich eine zweite aus dem Pool (10), warteten zehn gleichzeitige Aufrufe für immer aufeinander (#3589)
  it.each(["eingebaut", "eigen", "eigen mit neuer Schrift"] as const)(
    "kommt mit der Verbindung seiner Transaktion aus, Layout %s",
    async (kind) => {
      if (kind !== "eingebaut") {
        const { startvorlage } = await import("@haben/dokumente");
        const layouts = await import("../stammdaten/layouts.ts");
        const created = await layouts.createLayout(actor, { name: "Eigenes", art: "beleg", source: startvorlage("beleg") });
        if (!("id" in created)) throw new Error("Rückfrage statt Anlegen");
        await layouts.assignLayout(actor, "rechnung", { kind: "eigen", id: created.id });
      }
      if (kind === "eigen mit neuer Schrift") {
        // Der Prozess hat die Datei noch nicht gelesen, wie nach einem Neustart
        const { testschrift } = await import("@haben/dokumente/testschrift");
        const { saveFont } = await import("../stammdaten/schriften.ts");
        await saveFont(actor, { filename: "Testschrift-Regular.ttf", data: testschrift(), licenseConfirmed: true });
      }
      const entwurf = await invoices.createDraft(actor, draft());
      expect(await mitEinerVerbindung(() => invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand))).toMatchObject({ number: `${year}-001` });
    },
    60_000,
  );

  it("ein Angebot festzuschreiben kommt mit der Verbindung seiner Transaktion aus", async () => {
    const entwurf = await angebotsentwurf();
    expect(await mitEinerVerbindung(() => quotes.finalizeQuote(actor, entwurf.id))).toMatchObject({ status: "final" });
  }, 60_000);

  it("die nächste Nummer festzulegen wartet auf ein laufendes Festschreiben und sieht danach dessen Nummer", async () => {
    const created = await invoices.createDraft(actor, draft());
    let change: Promise<string> | undefined;
    rendering.hook = async () => {
      // Nur beim ersten Festschreiben: Sonst startete das zweite unten ein weiteres setNextNumber, auf das niemand
      // wartet und das noch läuft, wenn der nächste Test die Tabellen leert (Deadlock mit TRUNCATE)
      rendering.hook = null;
      // Während gerendert wird, hält das Festschreiben den Nummernkreis; setNextNumber wartet bis zum Commit
      change = invoices.setNextNumber(actor, `${year}-01-15`, 1).then(
        () => "gesetzt",
        (error: Error) => error.message,
      );
      await new Promise((resolve) => setTimeout(resolve, 150));
    };
    await invoices.finalizeInvoice(actor, created.id, kleinunternehmerStand);
    expect(await change).toMatch(new RegExp(`größer als ${year}-001`));
    await invoices.setNextNumber(actor, `${year}-01-15`, 40);
    const next = await invoices.finalizeInvoice(actor, (await invoices.createDraft(actor, draft())).id, kleinunternehmerStand);
    expect(next.number).toBe(`${year}-040`);
  }, 30_000);

  it("Storno und gleichzeitiges Festschreiben blockieren sich nicht gegenseitig", async () => {
    const original = await invoices.finalizeInvoice(actor, (await invoices.createDraft(actor, draft())).id, kleinunternehmerStand);
    const other = await invoices.createDraft(actor, draft());
    const today = `${year}-06-01`;
    const [storno, final] = await Promise.all([
      invoices.cancelInvoice(actor, original.id, today),
      invoices.finalizeInvoice(actor, other.id, kleinunternehmerStand),
    ]);
    expect(new Set([storno.number, final.number])).toEqual(new Set([`${year}-002`, `${year}-003`]));
  }, 30_000);

  it("Korrektur festschreiben und dieselbe Rechnung stornieren, gleichzeitig: keine Verklemmung", async () => {
    // finalizeDraft sperrt die korrigierte Rechnung und dann den Nummernkreis; das Storno muss dieselbe Reihenfolge
    // nehmen. Eine eigene Verbindung hält das Original, bis beide warten: die Korrektur zuerst, dann das Storno.
    const original = await invoices.finalizeInvoice(actor, (await invoices.createDraft(actor, draft())).id, kleinunternehmerStand);
    const correction = await invoices.createCorrection(actor, original.id, `${year}-06-01`);
    // Nicht die ganze unbezahlte Rechnung aufheben, das ist seit #2037 ein Storno: Entwurf kürzen
    await kuerzeKorrektur(invoices, actor, correction.id);
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const holder = other.begin(async (tx) => {
      await tx`select id from invoices where id = ${original.id} for update`;
      await released;
    });
    await wait(100);
    const outcome = (p: Promise<unknown>, ok: string) =>
      p.then(
        () => ok,
        (e: Error) => `${e.message} ${(e as { cause?: Error }).cause?.message ?? ""}`,
      );
    const finalizing = outcome(invoices.finalizeInvoice(actor, correction.id, kleinunternehmerStand), "korrigiert");
    await wait(300);
    const cancelling = outcome(invoices.cancelInvoice(actor, original.id, `${year}-06-02`), "storniert");
    await wait(300);
    release();
    await holder;
    const results = [await finalizing, await cancelling];
    expect(results.join(" ")).not.toMatch(/deadlock/);
    // Erst die Korrektur, dann das Storno; beides mit Nummer
    expect(results).toEqual(["korrigiert", "storniert"]);
  }, 60_000);

  it("Angebote: Nummer erst nach dem PDF geschrieben, lückenlos auch gleichzeitig", async () => {
    const drafts = await Promise.all([angebotsentwurf(), angebotsentwurf(), angebotsentwurf()]);
    const finals = await Promise.all(drafts.map((d) => quotes.finalizeQuote(actor, d.id)));
    expect(finals.map((f) => f.numberCounter).sort()).toEqual([1, 2, 3]);
    for (const f of finals) expect((await pdfOf(f)).subarray(0, 5).toString()).toBe("%PDF-");
    const [counter] = await sql`select last from quote_number_counters where year = ${year}`;
    expect(counter!.last).toBe(3);
  }, 60_000);

  /** Zwei Korrekturen über je −0,50 €: A gespeichert, dann B festgeschrieben; A rechnet beim Festschreiben neu (#2079) */
  async function veralteteKorrektur() {
    const original = await invoices.finalizeInvoice(actor, (await invoices.createDraft(actor, draft())).id, kleinunternehmerStand);
    const { draftInputOf } = await import("./external-reference.ts");
    const kleine = async () => {
      const korrektur = await invoices.createCorrection(actor, original.id, `${year}-06-01`);
      const geladen = (await invoices.getInvoice(korrektur.id))!;
      const eingabe = draftInputOf(geladen.invoice, geladen.lines);
      await invoices.updateDraft(actor, korrektur.id, { ...eingabe, lines: eingabe.lines.map((z) => ({ ...z, unitPrice: -50 })) });
      return korrektur.id;
    };
    const a = await kleine();
    await invoices.finalizeInvoice(actor, await kleine(), kleinunternehmerStand);
    return a;
  }

  it("Korrektur auf veraltetem Stand: die Hash-Kette ist frei, solange PDF und XML entstehen (#2079)", async () => {
    const a = await veralteteKorrektur();
    const seen: boolean[] = [];
    rendering.hook = async () => {
      seen.push(await chainLocked());
    };
    const final = await invoices.finalizeInvoice(actor, a, kleinunternehmerStand);
    // Neu gerechnet: Stand 99,00 € → 18,81 €, minus 18,91 € auf Rechnung und Korrektur B
    expect(final.tax).toBe(-10);
    expect(seen).toEqual([false]);
  }, 30_000);

  it("Korrektur auf veraltetem Stand und gleichzeitiges Festschreiben: keine Verklemmung (#2079)", async () => {
    const a = await veralteteKorrektur();
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let gotChain!: () => void;
    const chainTaken = new Promise<void>((resolve) => (gotChain = resolve));
    // Ein anderes Festschreiben: hält den Nummernkreis (peekNumber) und schreibt danach mit Audit-Eintrag (Kette)
    const holder = other
      .begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtext(${`haben.nummernkreis.rechnung.${year}`}))`;
        await released;
        await tx`select pg_advisory_xact_lock(hashtext('haben.audit_chain'))`;
        gotChain();
      })
      .then(
        () => "anderes",
        (e: Error) => e.message,
      );
    await wait(100);
    const finalizing = invoices.finalizeInvoice(actor, a, kleinunternehmerStand).then(
      () => "korrigiert",
      (e: Error) => `${e.message} ${(e as { cause?: Error }).cause?.message ?? ""}`,
    );
    await wait(300);
    release();
    await Promise.race([chainTaken, wait(5_000)]);
    expect([await holder, await finalizing]).toEqual(["anderes", "korrigiert"]);
  }, 30_000);
});
