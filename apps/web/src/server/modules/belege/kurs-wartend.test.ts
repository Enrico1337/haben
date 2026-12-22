import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EricGeprueftClient } from "../../test-eric.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "./test-kontierung.ts";

/*
 * Status „wartend“: Ein Beleg in Fremdwährung lässt sich buchen, bevor das BMF den USt-Umrechnungskurs seines Monats
 * (§ 16 Abs. 6 UStG) veröffentlicht, also im laufenden Monat. Er wartet ungesperrt und wird gebucht, sobald
 * der Kurs in der Tabelle steht. Heute ist der 20.11.2026, der Beleg vom 05.11.2026 über 1.000,00 USD. Kurs November
 * erfunden: 1,25, damit die Euro-Beträge glatt sind (1.000,00 USD / 1,25 = 800,00 €, 19 % davon 152,00 €).
 */

const ki = vi.hoisted(() => ({ an: false }));
const race = vi.hoisted(() => ({ beforeCheck: null as null | (() => Promise<void>) }));
vi.mock("../umsatzsteuer/wartende-belege.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../umsatzsteuer/wartende-belege.ts")>();
  return {
    ...original,
    wartendeBelegeText: async (...args: Parameters<typeof original.wartendeBelegeText>) => {
      if (race.beforeCheck) await race.beforeCheck();
      return original.wartendeBelegeText(...args);
    },
  };
});
vi.mock("./extraction.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("./extraction.ts")>();
  return { ...original, extractionAvailable: () => ki.an, extractDocument: vi.fn() };
});

const NOVEMBER = { currency: "USD", month: "2026-11", rate: "1.25" };

describe.skipIf(!testDatabaseUrl)("Belege: wartend auf den Umrechnungskurs (Postgres)", () => {
  let documents: typeof import("./index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let vat: typeof import("../umsatzsteuer/vat-figures.ts");
  let offen: typeof import("../vollstaendigkeit/offen.ts");
  let vatReturns: typeof import("../umsatzsteuer/vat.ts");
  let preflightModul: typeof import("../umsatzsteuer/vat-figures.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    vat = await import("../umsatzsteuer/vat-figures.ts");
    offen = await import("../vollstaendigkeit/offen.ts");
    vatReturns = await import("../umsatzsteuer/vat.ts");
    preflightModul = vat;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  // Nur das Datum: Ob der Kurs noch aussteht, hängt am heutigen Monat
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-20T10:00:00Z") }));
  afterEach(() => vi.useRealTimers());

  async function reset(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", rechtsform: "einzelunternehmen" | "gbr" | "gmbh" = "einzelunternehmen") {
    await leeren(sql)`truncate document_cancellations, vat_returns, cash_entries, journal_lines, journal_entries, document_amounts, documents,
      assets, exchange_rates, gbr_shares, gbr_partners, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, rechtsform, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', ${rechtsform}, ${versteuerung}, ${kontenrahmen})`;
    if (rechtsform !== "gbr") return;
    await stammdaten.saveGbrPartner(actor, { number: 1, name: "Testperson A" });
    await stammdaten.saveGbrPartner(actor, { number: 2, name: "Testperson B" });
  }

  const eingabe = (reverseCharge: "drittland" | "ig_erwerb" | null, documentDate = "2026-11-05", payment: "bank" | "kasse" | "privat" = "bank") => ({
    supplierName: reverseCharge === "ig_erwerb" ? "Beispiel Handel GmbH" : "Example Cloud Inc.",
    supplierUstId: reverseCharge === "ig_erwerb" ? "ATU12345675" : "",
    invoiceNumber: `EC-${++seq}`,
    documentDate,
    dueDate: null,
    serviceFrom: null as string | null,
    serviceTo: null as string | null,
    category: reverseCharge === "ig_erwerb" ? ("wareneinkauf" as const) : ("fremdleistung" as const),
    payment,
    note: "",
    reverseCharge,
    currency: "USD",
    exchangeRate: null as string | null,
    amounts: [{ taxRate: 1900 as const, net: 0, tax: 0, originalNet: 100_000, originalTax: reverseCharge ? 0 : 19_000 }],
  });

  async function beleg(input: ReturnType<typeof eingabe>) {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, seq % 256, Math.floor(seq / 256), 94]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `wartend-${seq}.jpg` });
    await documents.updateDocument(actor, id, mitKontierung(input));
    return id;
  }

  const stand = async (id: string) => (await documents.getDocument(id))!.document;
  const buchungen = async (id: string) => (await sql`select count(*)::int as n from journal_entries where source_id = ${id}`)[0]!.n;

  it("fehlender Kurs hebt die Prüfung des fehlenden Lieferanten nicht auf", async () => {
    await reset("SKR03", "soll");
    const id = await beleg({ ...eingabe(null), supplierName: "" });
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/Lieferant fehlt/);
    expect((await stand(id)).status).toBe("neu");
    expect(await buchungen(id)).toBe(0);
  });

  it("SKR03, Ist: § 13b Drittland wartet beim Buchen und wird mit dem veröffentlichten Kurs gebucht", async () => {
    await reset("SKR03", "ist");
    const id = await beleg(eingabe("drittland"));
    await documents.bookDocument(actor, id);
    expect(await stand(id)).toMatchObject({ status: "wartend", lockedAt: null, exchangeRate: null, net: 0 });
    expect(await buchungen(id)).toBe(0);
    // Noch nicht gebucht: Die Vorprüfung der Voranmeldung zählt ihn zu den offenen Belegen
    expect((await offen.offeneVorgaenge("2026-11-01", "2026-12-01")).belege).toBe(1);

    await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
    // Der Hintergrundlauf bringt den Kurs, die Buchung trägt den Nutzer, der freigegeben hat (GoBD)
    expect(await documents.applyPublishedRates("system:kurse")).toBe(1);
    const akteure =
      await sql`select distinct actor from audit_log where table_name = 'journal_entries' and row_id in (select id::text from journal_entries where source_id = ${id})`;
    expect(akteure.map((r) => r.actor)).toEqual([actor]);
    const gebucht = await stand(id);
    expect(gebucht).toMatchObject({ status: "gebucht", exchangeRate: "1.250000", net: 80_000, tax: 15_200, gross: 80_000 });
    expect(gebucht.lockedAt).not.toBeNull();
    expect(await buchungen(id)).toBe(1);
    const november = await vat.computeVatFigures({ year: 2026, month: 11 });
    expect({ kz84: november.kz84, kz85: november.kz85 }).toEqual({ kz84: 80_000, kz85: 15_200 });
  });

  it("MCP bezeichnet einen wartenden Beleg nicht als gebucht", async () => {
    await reset("SKR03", "ist");
    const id = await beleg(eingabe("drittland"));
    await documents.bookDocument(actor, id);
    const mcp = await import("../mcp/tools.ts");
    const tool = mcp.MCP_TOOLS.find((t) => t.name === "belege")!;
    const result = (await tool.run({ status: "alle", limit: 20, offset: 0 }, mcp.todayContext())) as { belege: { status: string }[] };
    expect(result.belege).toHaveLength(1);
    expect(result.belege[0]!.status).toBe("wartet auf Kurs");
  });

  it("REST-Filter wartend liefert nur freigegebene Belege und booked false", async () => {
    await reset("SKR03", "ist");
    const id = await beleg(eingabe("drittland"));
    await documents.bookDocument(actor, id);
    await beleg(eingabe(null));
    const api = await import("../api/documents.ts");
    const response = await api.listDocumentsHandler({
      actor,
      tokenId: "test",
      scopes: [],
      params: {},
      query: { status: "wartend" },
      body: null,
      tokenName: "test",
      baseUrl: "https://example.test",
      today: "2026-11-20",
      finalizeSource: null,
      finalizeUnpaid: false,
    });
    expect(response).toMatchObject({ status: 200, body: { total: 1, data: [{ id, status: "wartend", booked: false }] } });
  });

  it("ein vorläufiger Tabellenkurs bucht nicht; erst der BMF-Kurs vollzieht die Freigabe", async () => {
    await reset("SKR03", "ist");
    const id = await beleg(eingabe("drittland"));
    await documents.bookDocument(actor, id);
    await stammdaten.storeExchangeRates(actor, [{ ...NOVEMBER, rate: "1.6" }], "manuell");
    await documents.applyPublishedRates(actor);
    expect(await stand(id)).toMatchObject({ status: "wartend", net: 62_500, exchangeRateSource: "ust_vorlaeufig", lockedAt: null });
    expect(await buchungen(id)).toBe(0);
    await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
    await documents.applyPublishedRates("system:kurse");
    expect(await stand(id)).toMatchObject({ status: "gebucht", exchangeRate: "1.250000", exchangeRateSource: "ust", net: 80_000 });
    expect(await buchungen(id)).toBe(1);
  });

  it("auch bei gleichem Kurswert löst erst die BMF-Herkunft die Buchung aus", async () => {
    await reset("SKR03", "ist");
    const id = await beleg(eingabe("drittland"));
    await documents.bookDocument(actor, id);
    await stammdaten.storeExchangeRates(actor, [NOVEMBER], "manuell");
    await documents.applyPublishedRates(actor);
    expect(await stand(id)).toMatchObject({ status: "wartend", exchangeRateSource: "ust_vorlaeufig" });
    await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
    await documents.applyPublishedRates(actor);
    expect(await stand(id)).toMatchObject({ status: "gebucht", exchangeRateSource: "ust", net: 80_000 });
  });

  it("SKR04, Soll: eine Änderung nimmt die Freigabe zurück; der Kurs kommt, gebucht wird nicht", async () => {
    await reset("SKR04", "soll");
    const id = await beleg(eingabe(null));
    await documents.bookDocument(actor, id);
    expect((await stand(id)).status).toBe("wartend");

    await documents.updateDocument(actor, id, mitKontierung({ ...eingabe(null), note: "Betrag geprüft" }));
    expect((await stand(id)).status).toBe("neu");
    await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
    expect(await documents.applyPublishedRates(actor)).toBe(1);
    // Umgerechnet wie jeder offene Beleg: 1.000,00 USD und 190,00 USD Vorsteuer durch 1,25
    expect(await stand(id)).toMatchObject({ status: "neu", lockedAt: null, net: 80_000, tax: 15_200, gross: 95_200 });
    expect(await buchungen(id)).toBe(0);
  });

  it("lehnt die Prüfung mit Kurs ab, ist der Beleg wieder zu prüfen statt gebucht", async () => {
    await reset("SKR03", "soll");
    const id = await beleg(eingabe("ig_erwerb"));
    await documents.bookDocument(actor, id);
    expect((await stand(id)).status).toBe("wartend");
    // Inzwischen Kleinunternehmer: Den Erwerb bucht Haben dann nicht (Erwerbsschwelle, § 1a Abs. 3 UStG)
    await sql`update company set kleinunternehmer = true`;

    await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
    expect(await documents.applyPublishedRates(actor)).toBe(1);
    expect(await stand(id)).toMatchObject({ status: "neu", lockedAt: null, exchangeRate: "1.250000", net: 80_000 });
    expect(await buchungen(id)).toBe(0);
  });

  it("GbR, SKR04, Ist: privat bezahlt, gebucht beim Gesellschafter, den der Nutzer beim Buchen gewählt hat", async () => {
    await reset("SKR04", "ist", "gbr");
    const id = await beleg(eingabe("drittland", "2026-11-05", "privat"));
    await documents.bookDocument(actor, id, { gbrPartnerNumber: 2 });
    expect(await stand(id)).toMatchObject({ status: "wartend", gbrPartnerNumber: 2, wartendVon: actor });

    await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
    expect(await documents.applyPublishedRates(actor)).toBe(1);
    expect(await stand(id)).toMatchObject({ status: "gebucht", gbrPartnerNumber: null });
    const partner = await sql`select distinct gbr_partner_number as n from journal_entries where gbr_partner_number is not null`;
    expect(partner.map((r) => r.n)).toEqual([2]);
  });

  it("GmbH, SKR03, Ist: scheitert das Buchen mit Kurs an der leeren Kasse, ist der Beleg wieder zu prüfen; die anderen werden gebucht", async () => {
    await reset("SKR03", "ist", "gmbh");
    const bar = await beleg(eingabe("drittland", "2026-11-05", "kasse"));
    await documents.bookDocument(actor, bar);
    const bank = await beleg(eingabe("drittland"));
    await documents.bookDocument(actor, bank);
    expect([(await stand(bar)).status, (await stand(bank)).status]).toEqual(["wartend", "wartend"]);

    await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
    expect(await documents.applyPublishedRates(actor)).toBe(2);
    expect(await stand(bar)).toMatchObject({
      status: "neu",
      lockedAt: null,
      exchangeRate: "1.250000",
      net: 80_000,
      wartendFehler: expect.stringMatching(/Kasse/i),
    });
    expect(await buchungen(bar)).toBe(0);
    const period = { year: 2026, month: 11 };
    const hinweise = (await preflightModul.preflight(period, await preflightModul.computeVatFigures(period))).map((i) => i.text).join(" ");
    expect(hinweise).toMatch(/Beleg ist noch nicht gebucht/);
    expect(hinweise).not.toMatch(/wartet auf den Umrechnungskurs/);
    expect((await stand(bar)).wartendFehler).toMatch(/Kasse/i);
    expect(await stand(bank)).toMatchObject({ status: "gebucht", exchangeRate: "1.250000", net: 80_000 });
  });

  it("Anlage in Fremdwährung: wartet ohne Betrag und wird mit Kurs samt Anlage gebucht", async () => {
    await reset("SKR03", "soll");
    const id = await beleg({
      ...eingabe(null),
      category: "anlage" as never,
      asset: { name: "Testrechner", kind: "edv", method: "digital", usefulLifeMonths: null },
    } as never);
    await documents.bookDocument(actor, id);
    expect((await stand(id)).status).toBe("wartend");
    expect(await sql`select count(*)::int as n from assets`).toEqual([{ n: 0 }]);

    await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
    expect(await documents.applyPublishedRates(actor)).toBe(1);
    expect((await stand(id)).status).toBe("gebucht");
    expect(await sql`select cost, acquisition_date::text as tag from assets where document_id = ${id}`).toEqual([{ cost: 80_000, tag: "2026-11-05" }]);
  });

  it("neu ausgelesen ist ein wartender Beleg wieder zu prüfen: Haben bucht nicht, was die KI gelesen hat", async () => {
    await reset("SKR04", "soll");
    const id = await beleg(eingabe("drittland"));
    await documents.bookDocument(actor, id);
    expect((await stand(id)).status).toBe("wartend");

    const extraction = await import("./extraction.ts");
    vi.mocked(extraction.extractDocument).mockResolvedValueOnce({
      extraction: { source: "test" } as unknown as import("./extraction.ts").Extraction,
      fields: {
        supplierName: "Andere Firma Ltd.",
        supplierUstId: "",
        invoiceNumber: "X-99",
        documentDate: "2026-11-05",
        dueDate: null,
        currency: "USD",
        category: "fremdleistung",
        amounts: [{ taxRate: 1900, net: 500_000, tax: 0 }],
        warnings: [],
      },
    });
    ki.an = true;
    try {
      await (await documents.queueExtraction(actor, [id], { first: true })).work;
    } finally {
      ki.an = false;
    }
    expect(await stand(id)).toMatchObject({ supplierName: "Andere Firma Ltd.", status: "neu", gbrPartnerNumber: null, wartendVon: null });

    await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
    await documents.applyPublishedRates(actor);
    expect(await stand(id)).toMatchObject({ status: "neu", lockedAt: null, net: 400_000 });
    expect(await buchungen(id)).toBe(0);
  });

  it("auch ein längst vergangener Monat wartet, ohne Frist und ohne Ersatzkurs; mit dem Kurs wird gebucht", async () => {
    await reset("SKR03", "ist");
    const id = await beleg(eingabe("drittland", "2026-08-15"));
    await documents.bookDocument(actor, id);
    expect(await stand(id)).toMatchObject({ status: "wartend", exchangeRate: null, lockedAt: null });
    // Über die Warnschwelle hinaus bleibt es beim Warten; die Oberfläche warnt (kursUeberfaellig), gesperrt wird nichts
    await expect(documents.applyPublishedRates(actor)).resolves.toBe(0);
    expect((await stand(id)).status).toBe("wartend");

    await stammdaten.storeExchangeRates(actor, [{ currency: "USD", month: "2026-08", rate: "1.25" }], "bmf");
    expect(await documents.applyPublishedRates(actor)).toBe(1);
    expect(await stand(id)).toMatchObject({ status: "gebucht", exchangeRate: "1.250000", net: 80_000 });
  });

  describe("Umsatzsteuer-Voranmeldung", () => {
    const november = { year: 2026, month: 11 };
    const liveClient = () => {
      const fake = new EricGeprueftClient();
      return {
        validate: (xml: string) => fake.validate(xml),
        send: (...args: Parameters<typeof fake.send>) => fake.send(...args),
        fetchPostfach: (...args: Parameters<typeof fake.fetchPostfach>) => fake.fetchPostfach(...args),
      };
    };
    async function zertifikat() {
      const dbModul = await import("../../db/index.ts");
      const cryptoModul = await import("../../crypto.ts");
      await leeren(sql)`truncate vat_return_filings, vat_return_submissions, elster_certificates cascade`;
      await dbModul.db.insert(dbModul.schema.elsterCertificates).values({ filename: "test.pfx", ciphertext: cryptoModul.encrypt(Buffer.from("pfx")) });
    }

    it("nach abgelehnter Freigabe warnt die Vorprüfung statt wegen eines wartenden Belegs zu sperren", async () => {
      await reset("SKR03", "ist", "gmbh");
      await zertifikat();
      const id = await beleg(eingabe("drittland", "2026-11-05", "kasse"));
      await documents.bookDocument(actor, id);
      const draft = await vatReturns.saveDraft(actor, november, { mode: "berechnet" });
      await stammdaten.storeExchangeRates(actor, [{ ...NOVEMBER, rate: "1.6" }], "manuell");
      await documents.applyPublishedRates(actor);
      await expect(vatReturns.submitReturn(actor, draft.id, liveClient(), { kind: "send", pin: "1234", herstellerId: "12345" })).rejects.toThrow(
        /wartet auf den Umrechnungskurs/,
      );
      await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
      await documents.applyPublishedRates(actor);
      expect(await stand(id)).toMatchObject({ status: "neu", wartendFehler: expect.stringMatching(/Kasse/i) });
      const hinweise = (await preflightModul.preflight(november, await preflightModul.computeVatFigures(november))).map((i) => i.text).join(" ");
      expect(hinweise).toMatch(/Beleg ist noch nicht gebucht/);
      expect(hinweise).not.toMatch(/wartet auf den Umrechnungskurs/);
      expect((await vatReturns.submitReturn(actor, draft.id, liveClient(), { kind: "send", pin: "1234", herstellerId: "12345" })).ok).toBe(true);
    });

    it("Kursübernahme zwischen Berechnung und Wartendprüfung darf keine unvollständige Meldung senden", async () => {
      await reset("SKR03", "ist");
      await zertifikat();
      const id = await beleg(eingabe("drittland"));
      await documents.bookDocument(actor, id);
      expect((await stand(id)).status).toBe("wartend");
      const draft = await vatReturns.saveDraft(actor, november, { mode: "berechnet" });
      let gesendetesXml = "";
      const client = liveClient();
      const send = client.send;
      client.send = async (...args) => {
        gesendetesXml = args[0];
        return send(...args);
      };
      race.beforeCheck = async () => {
        race.beforeCheck = null;
        await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
        await documents.applyPublishedRates(actor);
        expect((await stand(id)).status).toBe("gebucht");
      };
      try {
        await expect(vatReturns.submitReturn(actor, draft.id, client, { kind: "send", pin: "1234", herstellerId: "12345" })).rejects.toThrow(
          /wartet auf den Umrechnungskurs/,
        );
        expect(gesendetesXml).toBe("");
        const result = await vatReturns.submitReturn(actor, draft.id, client, { kind: "send", pin: "1234", herstellerId: "12345" });
        expect(result.ok).toBe(true);
        expect(gesendetesXml).toContain("<Kz84>800</Kz84>");
      } finally {
        race.beforeCheck = null;
      }
    });

    it("ein erst nach dem Snapshot wartender Beleg ändert die vorbereitete Meldung nicht", async () => {
      await reset("SKR03", "ist");
      await zertifikat();
      const id = await beleg(eingabe("drittland"));
      const draft = await vatReturns.saveDraft(actor, november, { mode: "berechnet" });
      let xml = "";
      const client = liveClient();
      const send = client.send;
      client.send = async (...args) => {
        xml = args[0];
        return send(...args);
      };
      race.beforeCheck = async () => {
        race.beforeCheck = null;
        await documents.bookDocument(actor, id);
        expect((await stand(id)).status).toBe("wartend");
      };
      try {
        expect((await vatReturns.submitReturn(actor, draft.id, client, { kind: "send", pin: "1234", herstellerId: "12345" })).ok).toBe(true);
        expect(xml).not.toContain("<Kz84>800</Kz84>");
        expect((await stand(id)).status).toBe("wartend");
        await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
        await documents.applyPublishedRates(actor);
        expect((await stand(id)).status).toBe("gebucht");
        const [submission] = await sql`select request_xml from vat_return_submissions where vat_return_id = ${draft.id} and kind = 'send'`;
        expect(submission?.request_xml).toBe(xml);
        expect((await vat.computeVatFigures(november)).kz84).toBe(80_000);
        const correction = await vatReturns.createCorrection(actor, november);
        expect((await vatReturns.submitReturn(actor, correction.id, client, { kind: "send", pin: "1234", herstellerId: "12345" })).ok).toBe(true);
        expect(xml).toContain("<Kz10>1</Kz10>");
        expect(xml).toContain("<Kz84>800</Kz84>");
      } finally {
        race.beforeCheck = null;
      }
    });

    it("Kontrolle: Kursübernahme vor der Berechnung meldet 800 Euro", async () => {
      await reset("SKR03", "ist");
      await zertifikat();
      const id = await beleg(eingabe("drittland"));
      await documents.bookDocument(actor, id);
      const draft = await vatReturns.saveDraft(actor, november, { mode: "berechnet" });
      await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
      await documents.applyPublishedRates(actor);
      expect((await stand(id)).status).toBe("gebucht");
      let xml = "";
      const client = liveClient();
      const send = client.send;
      client.send = async (...args) => {
        xml = args[0];
        return send(...args);
      };
      expect((await vatReturns.submitReturn(actor, draft.id, client, { kind: "send", pin: "1234", herstellerId: "12345" })).ok).toBe(true);
      expect(xml).toContain("<Kz84>800</Kz84>");
    });

    it("Änderung am Entwurf während des Snapshots verhindert das Senden", async () => {
      await reset("SKR03", "ist");
      await zertifikat();
      const draft = await vatReturns.saveDraft(actor, november, { mode: "manuell", kz81: 100_000, kz86: 0, kz66: 0 });
      const client = liveClient();
      const send = vi.spyOn(client, "send");
      race.beforeCheck = async () => {
        race.beforeCheck = null;
        await vatReturns.saveDraft(actor, november, { mode: "manuell", kz81: 200_000, kz86: 0, kz66: 0 });
      };
      try {
        await expect(vatReturns.submitReturn(actor, draft.id, client, { kind: "send", pin: "1234", herstellerId: "12345" })).rejects.toThrow(
          /zwischenzeitlich geändert/,
        );
        expect(send).not.toHaveBeenCalled();
      } finally {
        race.beforeCheck = null;
      }
    });

    it("Vorprüfung nennt Währung und Monat; Entwurf und Prüfung gehen, Senden nicht, bis der Kurs da ist", async () => {
      await reset("SKR03", "ist");
      await zertifikat();
      const id = await beleg(eingabe("drittland"));
      await documents.bookDocument(actor, id);

      const figures = await preflightModul.computeVatFigures(november);
      const hinweise = (await preflightModul.preflight(november, figures)).map((i) => i.text).join(" ");
      expect(hinweise).toMatch(/1 Beleg wartet auf den Umrechnungskurs \(USD 11\/2026\)/);
      expect(hinweise).toMatch(/Einstellungen › Fremdwährung/);

      const draft = await vatReturns.saveDraft(actor, november, { kz81: 0, kz86: 0, kz66: 0 });
      const probe = await vatReturns.submitReturn(actor, draft.id, new EricGeprueftClient(), { kind: "test", pin: "1234" });
      expect(probe.ok).toBe(true);
      await expect(vatReturns.submitReturn(actor, draft.id, liveClient(), { kind: "send", pin: "1234", herstellerId: "12345" })).rejects.toThrow(
        /wartet auf den Umrechnungskurs/,
      );
      expect((await sql`select status from vat_returns where id = ${draft.id}`)[0]!.status).toBe("draft");

      await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
      await documents.applyPublishedRates(actor);
      const sent = await vatReturns.submitReturn(actor, draft.id, liveClient(), { kind: "send", pin: "1234", herstellerId: "12345" });
      expect(sent.ok).toBe(true);
    });

    it("Sperrtext nennt den Ausweg: mit eigenem Kurs am Beleg gebucht, lässt sich senden", async () => {
      await reset("SKR04", "soll");
      await zertifikat();
      const id = await beleg(eingabe("drittland"));
      await documents.bookDocument(actor, id);
      const draft = await vatReturns.saveDraft(actor, november, { kz81: 0, kz86: 0, kz66: 0 });
      const sperre = vatReturns.submitReturn(actor, draft.id, liveClient(), { kind: "send", pin: "1234", herstellerId: "12345" });
      await expect(sperre).rejects.toThrow(/ersten Tagen des Folgemonats/);
      await expect(sperre).rejects.toThrow(/trag am Beleg den Kurs ein und buche ihn selbst/);

      // Der genannte Ausweg: Kurs am Beleg eintragen (nimmt die Freigabe zurück), dann selbst buchen
      await documents.updateDocument(
        actor,
        id,
        mitKontierung({ ...eingabe("drittland"), invoiceNumber: (await stand(id)).invoiceNumber!, exchangeRate: "1,25" }),
      );
      expect((await stand(id)).status).toBe("neu");
      await documents.bookDocument(actor, id);
      expect(await stand(id)).toMatchObject({ status: "gebucht", exchangeRateSource: "manuell", net: 80_000, tax: 15_200 });
      const sent = await vatReturns.submitReturn(actor, draft.id, liveClient(), { kind: "send", pin: "1234", herstellerId: "12345" });
      expect(sent.ok).toBe(true);
    });

    it("nennt beim innergemeinschaftlichen Erwerb den Kursmonat der Steuerentstehung", async () => {
      await reset("SKR03", "ist");
      const id = await beleg({ ...eingabe("ig_erwerb", "2026-11-05"), serviceFrom: "2026-10-07", serviceTo: "2026-10-19" });
      await documents.bookDocument(actor, id);
      const hinweise = (await preflightModul.preflight(november, await preflightModul.computeVatFigures(november))).map((i) => i.text).join(" ");
      expect(hinweise).toContain("USD 11/2026");
    });

    it("§ 13b: Leistung im Oktober, Rechnung im Dezember: die Steuer entsteht im November, dort fehlt der wartende Beleg und sperrt das Senden", async () => {
      await reset("SKR03", "ist");
      await zertifikat();
      const id = await beleg({ ...eingabe("drittland", "2026-12-05"), serviceFrom: "2026-10-01", serviceTo: "2026-10-31" });
      await documents.bookDocument(actor, id);
      expect((await stand(id)).status).toBe("wartend");

      const hinweise = (await preflightModul.preflight(november, await preflightModul.computeVatFigures(november))).map((i) => i.text).join(" ");
      expect(hinweise).toMatch(/1 Beleg wartet auf den Umrechnungskurs \(USD 10\/2026\)/);
      const draft = await vatReturns.saveDraft(actor, november, { kz81: 0, kz86: 0, kz66: 0 });
      await expect(vatReturns.submitReturn(actor, draft.id, liveClient(), { kind: "send", pin: "1234", herstellerId: "12345" })).rejects.toThrow(
        /wartet auf den Umrechnungskurs/,
      );
    });

    it("§ 13b mit später Rechnung: Sperre nur im November, wo die Steuer entsteht, nicht im Dezember des Belegdatums", async () => {
      await reset("SKR03", "ist");
      await zertifikat();
      const id = await beleg({ ...eingabe("drittland", "2026-12-05"), serviceFrom: "2026-10-01", serviceTo: "2026-10-31" });
      await documents.bookDocument(actor, id);
      const dezember = { year: 2026, month: 12 };
      const hinweise = async (p: { year: number; month: number }) =>
        (await preflightModul.preflight(p, await preflightModul.computeVatFigures(p))).map((i) => i.text).join(" ");
      expect(await hinweise(november)).toMatch(/wartet auf den Umrechnungskurs/);
      expect(await hinweise(dezember)).not.toMatch(/wartet auf den Umrechnungskurs/);
      const betroffen = await vatReturns.saveDraft(actor, november, { kz81: 0, kz86: 0, kz66: 0 });
      await expect(vatReturns.submitReturn(actor, betroffen.id, liveClient(), { kind: "send", pin: "1234", herstellerId: "12345" })).rejects.toThrow(
        /wartet auf den Umrechnungskurs/,
      );
      const draft = await vatReturns.saveDraft(actor, dezember, { kz81: 0, kz86: 0, kz66: 0 });
      const sent = await vatReturns.submitReturn(actor, draft.id, liveClient(), { kind: "send", pin: "1234", herstellerId: "12345" });
      expect(sent.ok).toBe(true);
    });

    it("Gutschrift: bucht Haben zum Belegdatum, sperrt der wartende Beleg den Dezember und nicht den November", async () => {
      await reset("SKR03", "ist");
      const input = { ...eingabe("drittland", "2026-12-05"), serviceFrom: "2026-10-01", serviceTo: "2026-10-31" };
      const id = await beleg({ ...input, amounts: [{ taxRate: 1900 as const, net: 0, tax: 0, originalNet: -100_000, originalTax: 0 }] });
      await documents.bookDocument(actor, id);
      expect((await stand(id)).status).toBe("wartend");
      const wartende = await import("../umsatzsteuer/wartende-belege.ts");
      const belege = async (month: number) => (await wartende.wartendeBelegeImZeitraum({ year: 2026, month })).reduce((n, w) => n + w.belege, 0);
      expect([await belege(11), await belege(12)]).toEqual([0, 1]);
    });

    it("Rückfall aufs Belegdatum (Jahr der Steuerentstehung abgeschlossen): nur der Zeitraum des Belegdatums sperrt", async () => {
      await reset("SKR03", "ist");
      await zertifikat();
      await sql`insert into year_closings (year) values (2025) on conflict do nothing`;
      try {
        const id = await beleg({ ...eingabe("drittland", "2026-01-10"), serviceFrom: "2025-11-01", serviceTo: "2025-11-30" });
        await documents.bookDocument(actor, id);
        expect((await stand(id)).status).toBe("wartend");
        const draft = await vatReturns.saveDraft(actor, { year: 2026, month: 1 }, { kz81: 0, kz86: 0, kz66: 0 });
        await expect(vatReturns.submitReturn(actor, draft.id, liveClient(), { kind: "send", pin: "1234", herstellerId: "12345" })).rejects.toThrow(
          /wartet auf den Umrechnungskurs \(USD 11\/2025\)/,
        );
        const wartende = await import("../umsatzsteuer/wartende-belege.ts");
        expect(await wartende.wartendeBelegeImZeitraum({ year: 2025, month: 12 })).toEqual([]);
      } finally {
        await leeren(sql)`truncate year_closings cascade`;
      }
    });

    it("Endbuchung nach dem Senden: die abgegebene Meldung bleibt, Haben ändert sie nicht still; die Korrektur bleibt eine berichtigte Anmeldung", async () => {
      await reset("SKR03", "ist");
      await zertifikat();
      const draft = await vatReturns.saveDraft(actor, november, { kz81: 0, kz86: 0, kz66: 0 });
      await vatReturns.submitReturn(actor, draft.id, liveClient(), { kind: "send", pin: "1234", herstellerId: "12345" });
      const abgegeben = () => sql`select kz81, kz83, kz84, kz85, kz66, status from vat_returns where id = ${draft.id}`;
      const vorher = await abgegeben();

      // Gleiche Regeln wie für jeden Beleg im gemeldeten Monat: Haben bucht, die Meldung ändert sich nicht still
      const id = await beleg(eingabe("drittland"));
      await documents.bookDocument(actor, id);
      expect((await stand(id)).status).toBe("wartend");
      await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
      await documents.applyPublishedRates(actor);
      expect((await stand(id)).status).toBe("gebucht");

      expect(await abgegeben()).toEqual(vorher);
      // Das Journal kennt den Beleg jetzt; die Zahlen für eine berichtigte Anmeldung kommen wie sonst daraus
      expect(await preflightModul.computeVatFigures(november)).toMatchObject({ kz84: 80_000, kz85: 15_200 });
    });
  });

  it("gestatteter Tageskurs: der Beleg wartet nicht auf den Monatskurs, Buchen verlangt den eigenen Kurs", async () => {
    await reset("SKR03", "ist");
    await sql`update company set tageskurs = true`;
    const id = await beleg(eingabe("drittland"));
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/Tageskurs/);
    expect((await stand(id)).status).toBe("neu");
  });

  it("wird der Tageskurs gestattet, während der Beleg wartet, geht er zurück auf neu", async () => {
    await reset("SKR03", "ist");
    const id = await beleg(eingabe("drittland"));
    await documents.bookDocument(actor, id);
    await sql`update company set tageskurs = true`;
    await stammdaten.storeExchangeRates(actor, [NOVEMBER], "bmf");
    await documents.applyPublishedRates(actor);
    expect(await stand(id)).toMatchObject({ status: "neu", lockedAt: null, wartendVon: null });
    expect(await buchungen(id)).toBe(0);
  });
});
