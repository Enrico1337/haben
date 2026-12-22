import nodemailer from "nodemailer";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import type { UmsatzStand } from "./umsatzgrenze.ts";

describe.skipIf(!testDatabaseUrl)("Entwürfe einer externen Quelle festschreiben und versenden (#1918)", () => {
  let rechnungen: typeof import("./index.ts");
  let external: typeof import("./external-finalize.ts");
  let mail: typeof import("../mail/mail.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const apiActor = "api:00000000-0000-0000-0000-000000000001:eBay";
  const sent: { to: string; subject: string }[] = [];
  let mailFails = false;
  /** Läuft im Mailserver vor jeder Mail, etwa als Verzögerung */
  let vorJederMail: () => Promise<void> = async () => {};
  let contactId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    external = await import("./external-finalize.ts");
    mail = await import("../mail/mail.ts");
    contacts = await import("../stammdaten/contacts.ts");
    mail.setMailTransportForTests(() => {
      const transport = nodemailer.createTransport({ jsonTransport: true });
      return {
        sendMail: async (message: { to: string; subject: string }) => {
          await vorJederMail();
          if (mailFails) throw new Error("Postfach voll");
          sent.push(message);
          return transport.sendMail(message);
        },
      } as unknown as ReturnType<typeof nodemailer.createTransport>;
    });
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    sent.length = 0;
    mailFails = false;
    vorJederMail = async () => {};
    await leeren(sql)`truncate mail_log, mail_settings, journal_lines, journal_entries, invoice_lines, invoice_taxes, invoices,
      invoice_number_counters, sepa_mandate_files, sepa_mandate_revocations, sepa_mandates, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, bank, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', true)`;
    contactId = (
      await contacts.createContact(actor, {
        name: "Erika Käuferin",
        strasse: "Hafenstraße 5",
        plz: "20457",
        ort: "Hamburg",
        land: "DE",
        email: "abc@members.ebay.com",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      } as never)
    ).id;
  }, 30_000);

  async function ebayDraft(overrides: Record<string, unknown> = {}, reference = { externalSource: "ebay", externalId: "12-34567-89012" }) {
    const input = rechnungen.draftSchema.parse({
      contactId,
      issueDate: "2026-09-01",
      serviceFrom: "2026-09-01",
      serviceTo: null,
      paymentTermDays: 0,
      paymentMethod: "bereits_bezahlt",
      paidVia: "eBay",
      paidOn: "2026-09-01",
      format: "zugferd",
      note: "",
      taxTreatment: "kleinunternehmer",
      priceMode: "brutto",
      lines: [{ description: "Steuer-Software 2026", quantity: 1000, unit: "Stk.", unitPrice: 1_990, taxRate: 0 }],
      ...overrides,
    });
    return (await rechnungen.createDraftForReference(actor, input, reference)).invoice;
  }

  const run = (id: string, senden = false, umsatzStand: UmsatzStand = kleinunternehmerStand) =>
    external.finalizeExternalDraft(apiActor, id, { source: "ebay", senden, umsatzStand });

  /** Wie run, mit dem Schalter „auch unbezahlte Entwürfe“ am Token */
  const runUnbezahlt = (id: string, senden = false) =>
    external.finalizeExternalDraft(apiActor, id, { source: "ebay", senden, umsatzStand: kleinunternehmerStand, auchUnbezahlt: true });

  const UEBERWEISUNG = { paymentMethod: "ueberweisung", paidVia: null, paidOn: null, paymentTermDays: 14 };

  const status = async (id: string) => (await rechnungen.getInvoice(id))!.invoice.status;

  async function mailSettings() {
    await mail.saveMailSettings(actor, {
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "max",
      password: "geheim",
      fromAddress: "rechnung@testfirma.example",
      reminderTo: "max@testfirma.example",
      remindersEnabled: false,
      reminderDays: [],
    });
  }

  it("schreibt einen Entwurf der eigenen Quelle fest; ein zweiter Aufruf liefert dieselbe Rechnung ohne neue Nummer", async () => {
    const draft = await ebayDraft();
    const first = await run(draft.id);
    expect(first).toMatchObject({ ok: true, finalized: true, versand: { status: "nicht_verlangt" } });
    const number = first.ok ? first.invoice.number : null;
    expect(number).toBeTruthy();
    const second = await run(draft.id);
    expect(second).toMatchObject({ ok: true, finalized: false, invoice: { number } });
    expect(await sql`select actor from audit_log where table_name = 'invoices' and row_id = ${draft.id} order by id desc limit 1`).toEqual([
      { actor: apiActor },
    ]);
  }, 30_000);

  it("fasst keine Entwürfe einer anderen Quelle und keine ohne externe Referenz an", async () => {
    const etsy = await ebayDraft({}, { externalSource: "etsy", externalId: "4711" });
    expect(await run(etsy.id)).toMatchObject({ ok: false, code: "forbidden" });
    const manual = await rechnungen.createDraft(actor, rechnungen.draftSchema.parse({ ...(await rechnungen.getInvoice(etsy.id))!.invoice, lines: [] }));
    expect(await run(manual.id)).toMatchObject({ ok: false, code: "unprocessable" });
    expect(await status(etsy.id)).toBe("draft");
  }, 30_000);

  it("verlangt „Bereits bezahlt“ und meldet die Hinweise des Editors, ohne etwas zu schreiben", async () => {
    const offen = await ebayDraft(UEBERWEISUNG, { externalSource: "ebay", externalId: "1" });
    expect(await run(offen.id)).toMatchObject({ ok: false, code: "unprocessable", message: expect.stringMatching(/Bereits bezahlt/) });
    const ohnePosition = await ebayDraft({ lines: [] }, { externalSource: "ebay", externalId: "2" });
    expect(await run(ohnePosition.id)).toMatchObject({ ok: false, code: "unprocessable", issues: ["Keine Positionen", "Gesamtbetrag muss positiv sein"] });
    expect([await status(offen.id), await status(ohnePosition.id)]).toEqual(["draft", "draft"]);
  }, 30_000);

  it("schreibt nicht fest, wenn die Rechnung die Kleinunternehmergrenze überschreiten könnte", async () => {
    const draft = await ebayDraft();
    const kurzVorDerGrenze: UmsatzStand = async () => ({
      aktuell: { netto: 99_990_00 },
      vorjahr: { netto: 0 },
      jahresgrenze: 100_000_00,
      vorjahresgrenzeUeberschritten: false,
    });
    await expect(run(draft.id, false, kurzVorDerGrenze)).rejects.toThrow(/Kleinunternehmergrenze/);
    expect(await status(draft.id)).toBe("draft");
  }, 30_000);

  it("mit senden: ohne E-Mail-Zugang oder ohne Adresse wird nichts festgeschrieben", async () => {
    const draft = await ebayDraft();
    expect(await run(draft.id, true)).toMatchObject({ ok: false, code: "unprocessable", message: expect.stringMatching(/kein E-Mail-Zugang/) });
    await mailSettings();
    await sql`update contacts set email = '', kommunikation = '[]' where id = ${contactId}`;
    expect(await run(draft.id, true)).toMatchObject({ ok: false, code: "unprocessable", message: expect.stringMatching(/keine E-Mail-Adresse/) });
    expect(await status(draft.id)).toBe("draft");
  }, 30_000);

  it("mit senden: genau eine Mail, auch bei einem zweiten Aufruf", async () => {
    await mailSettings();
    const draft = await ebayDraft();
    expect(await run(draft.id, true)).toMatchObject({ ok: true, finalized: true, versand: { status: "gesendet" } });
    expect(await run(draft.id, true)).toMatchObject({ ok: true, finalized: false, versand: { status: "schon_gesendet" } });
    expect(sent.map((m) => m.to)).toEqual(["abc@members.ebay.com"]);
  }, 30_000);

  it("scheitert nur der Versand, bleibt die Rechnung festgeschrieben, und ein neuer Aufruf holt die Mail nach", async () => {
    await mailSettings();
    const draft = await ebayDraft();
    mailFails = true;
    expect(await run(draft.id, true)).toMatchObject({
      ok: true,
      finalized: true,
      versand: { status: "fehlgeschlagen", fehler: expect.stringMatching(/Postfach voll/) },
    });
    expect(await status(draft.id)).toBe("final");
    mailFails = false;
    expect(await run(draft.id, true)).toMatchObject({ ok: true, finalized: false, versand: { status: "gesendet" } });
    expect(sent).toHaveLength(1);
  }, 30_000);

  it("mit senden: keine Mail für eine von Hand festgeschriebene Rechnung, die nicht „Bereits bezahlt“ ist", async () => {
    await mailSettings();
    const offen = await ebayDraft(UEBERWEISUNG);
    await rechnungen.finalizeInvoice(actor, offen.id, kleinunternehmerStand);
    expect(await run(offen.id, true)).toMatchObject({ ok: false, code: "unprocessable" });
    expect(sent).toHaveLength(0);
  }, 30_000);

  describe("mit dem Schalter „auch unbezahlte Entwürfe“", () => {
    it("schreibt einen Entwurf mit Überweisung fest, und ein zweiter Aufruf vergibt keine zweite Nummer", async () => {
      const offen = await ebayDraft(UEBERWEISUNG);
      const first = await runUnbezahlt(offen.id);
      expect(first).toMatchObject({ ok: true, finalized: true, versand: { status: "nicht_verlangt" } });
      const number = first.ok ? first.invoice.number : null;
      expect(number).toBeTruthy();
      expect(await runUnbezahlt(offen.id)).toMatchObject({ ok: true, finalized: false, invoice: { number } });
      expect(await sql`select count(*)::int as n from invoices where number = ${number}`).toEqual([{ n: 1 }]);
      expect(await sql`select actor from audit_log where table_name = 'invoices' and row_id = ${offen.id} order by id desc limit 1`).toEqual([
        { actor: apiActor },
      ]);
      // Die Zahlungsart bleibt: offen wie von Hand festgeschrieben, bezahlt erst über den Bankabgleich
      expect((await rechnungen.getInvoice(offen.id))!.invoice).toMatchObject({ status: "final", paymentMethod: "ueberweisung", paidOn: null });
    }, 30_000);

    it("ohne den Schalter bleibt es bei „Bereits bezahlt“", async () => {
      const offen = await ebayDraft(UEBERWEISUNG);
      expect(await run(offen.id)).toMatchObject({ ok: false, code: "unprocessable", message: expect.stringMatching(/Bereits bezahlt/) });
      expect(await status(offen.id)).toBe("draft");
    }, 30_000);

    it("die Prüfungen bleiben: fremde Quelle, Hinweise des Editors und die Kleinunternehmergrenze", async () => {
      const etsy = await ebayDraft(UEBERWEISUNG, { externalSource: "etsy", externalId: "4711" });
      expect(await runUnbezahlt(etsy.id)).toMatchObject({ ok: false, code: "forbidden" });
      const ohnePosition = await ebayDraft({ ...UEBERWEISUNG, lines: [] }, { externalSource: "ebay", externalId: "2" });
      expect(await runUnbezahlt(ohnePosition.id)).toMatchObject({
        ok: false,
        code: "unprocessable",
        issues: ["Keine Positionen", "Gesamtbetrag muss positiv sein"],
      });
      const anDerGrenze = await ebayDraft(UEBERWEISUNG, { externalSource: "ebay", externalId: "3" });
      const kurzVorDerGrenze: UmsatzStand = async () => ({
        aktuell: { netto: 99_990_00 },
        vorjahr: { netto: 0 },
        jahresgrenze: 100_000_00,
        vorjahresgrenzeUeberschritten: false,
      });
      await expect(
        external.finalizeExternalDraft(apiActor, anDerGrenze.id, { source: "ebay", senden: false, umsatzStand: kurzVorDerGrenze, auchUnbezahlt: true }),
      ).rejects.toThrow(/Kleinunternehmergrenze/);
      expect([await status(etsy.id), await status(ohnePosition.id), await status(anDerGrenze.id)]).toEqual(["draft", "draft", "draft"]);
    }, 30_000);

    it("mit senden: genau eine Mail, auch für eine von Hand festgeschriebene offene Rechnung", async () => {
      await mailSettings();
      const offen = await ebayDraft(UEBERWEISUNG, { externalSource: "ebay", externalId: "1" });
      expect(await runUnbezahlt(offen.id, true)).toMatchObject({ ok: true, finalized: true, versand: { status: "gesendet" } });
      expect(await runUnbezahlt(offen.id, true)).toMatchObject({ ok: true, finalized: false, versand: { status: "schon_gesendet" } });
      const vonHand = await ebayDraft(UEBERWEISUNG, { externalSource: "ebay", externalId: "2" });
      await rechnungen.finalizeInvoice(actor, vonHand.id, kleinunternehmerStand);
      expect(await runUnbezahlt(vonHand.id, true)).toMatchObject({ ok: true, finalized: false, versand: { status: "gesendet" } });
      expect(sent).toHaveLength(2);
    }, 30_000);

    it("Lastschrift mit gültigem Mandat: mit dem Schalter festgeschrieben, ohne ihn 422; ohne Gläubiger-ID der Hinweis des Editors", async () => {
      const stammdaten = await import("../stammdaten/index.ts");
      const mandateId = await stammdaten.createMandate(
        actor,
        contactId,
        {
          reference: "KD-1042-01",
          signedOn: "2026-08-01",
          scheme: "CORE",
          firstSequence: "FRST",
          debtorName: "Erika Käuferin",
          debtorIban: "DE02120300000000202051",
        },
        "2026-09-01",
      );
      const lastschrift = { paymentMethod: "lastschrift", sepaMandateId: mandateId, paidVia: null, paidOn: null, paymentTermDays: 14 };
      const entwurf = await ebayDraft(lastschrift);
      expect(await run(entwurf.id)).toMatchObject({ ok: false, code: "unprocessable", message: expect.stringMatching(/Bereits bezahlt/) });
      // Die Hinweise des Editors gelten auch hier: ohne Gläubiger-ID kein Einzug
      expect(await runUnbezahlt(entwurf.id)).toMatchObject({ ok: false, code: "unprocessable", message: expect.stringMatching(/Gläubiger-ID fehlt/) });
      expect(await status(entwurf.id)).toBe("draft");
      await sql`update company set glaeubiger_id = 'DE98ZZZ09999999999' where id = 1`;
      expect(await runUnbezahlt(entwurf.id)).toMatchObject({
        ok: true,
        finalized: true,
        invoice: { status: "final", paymentMethod: "lastschrift", sepaMandateId: mandateId },
      });
    }, 30_000);

    it.each([
      ["SKR03", "ist"],
      ["SKR04", "soll"],
    ] as const)("bucht im %s bei %s-Versteuerung wie das Festschreiben von Hand", async (kontenrahmen, versteuerung) => {
      await sql`update company set kontenrahmen = ${kontenrahmen}, versteuerung = ${versteuerung} where id = 1`;
      const viaApi = await ebayDraft(UEBERWEISUNG, { externalSource: "ebay", externalId: "A" });
      const vonHand = await ebayDraft(UEBERWEISUNG, { externalSource: "ebay", externalId: "B" });
      await runUnbezahlt(viaApi.id);
      await rechnungen.finalizeInvoice(actor, vonHand.id, kleinunternehmerStand);
      const lines = (id: string) => sql`select l.account, l.debit, l.credit from journal_lines l join journal_entries e on e.id = l.entry_id
        where e.source_type = 'invoice' and e.source_id = ${id} order by l.account, l.debit`;
      expect(await lines(viaApi.id)).toEqual(await lines(vonHand.id));
    });
  });

  /** Wartet, bis eine Verbindung dieser Datenbank auf eine Sperre wartet */
  async function wartetAufSperre() {
    const watch = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    try {
      for (let i = 0; i < 200; i++) {
        const [row] = await watch`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
        if (row!.n >= 1) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error("keine wartende Verbindung");
    } finally {
      await watch.end();
    }
  }

  it("ändert ein zweites Token die Zahlungsart, während das Festschreiben auf die Sperre wartet: nichts festgeschrieben", async () => {
    const draft = await ebayDraft();
    const holderSql = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    let weiter!: () => void;
    const freigabe = new Promise<void>((r) => (weiter = r));
    let gesperrt!: () => void;
    const istGesperrt = new Promise<void>((r) => (gesperrt = r));
    // Wie PATCH /rechnungen/{id} eines zweiten Tokens mit rechnungen:entwuerfe, in einer eigenen Verbindung
    const patch = holderSql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'api:00000000-0000-0000-0000-000000000002:Entwürfe', true)`;
      await tx`select id from invoices where id = ${draft.id} for update`;
      gesperrt();
      await freigabe;
      await tx`update invoices set payment_method = 'ueberweisung', paid_via = null, paid_on = null, payment_term_days = 14 where id = ${draft.id}`;
    });
    try {
      await istGesperrt;
      // Die Prüfung sieht noch „Bereits bezahlt“, dann wartet das Festschreiben auf die Sperre des Entwurfs
      const festschreiben = run(draft.id);
      await wartetAufSperre();
      weiter();
      await patch;
      expect(await festschreiben).toMatchObject({ ok: false, code: "unprocessable", message: expect.stringMatching(/Bereits bezahlt/) });
      expect((await rechnungen.getInvoice(draft.id))!.invoice).toMatchObject({ status: "draft", paymentMethod: "ueberweisung" });
    } finally {
      weiter();
      await patch.catch(() => {});
      await holderSql.end();
    }
  }, 30_000);

  it("versendet keine stornierte Rechnung, mit und ohne den Schalter; ohne senden kommt sie zurück", async () => {
    await mailSettings();
    const offen = await ebayDraft(UEBERWEISUNG, { externalSource: "ebay", externalId: "1" });
    const bezahlt = await ebayDraft({}, { externalSource: "ebay", externalId: "2" });
    for (const { id } of [offen, bezahlt]) {
      await rechnungen.finalizeInvoice(actor, id, kleinunternehmerStand);
      await rechnungen.cancelInvoice(actor, id, "2026-09-02");
    }
    expect(await runUnbezahlt(offen.id, true)).toMatchObject({ ok: false, code: "unprocessable", message: expect.stringMatching(/storniert/) });
    expect(await run(bezahlt.id, true)).toMatchObject({ ok: false, code: "unprocessable", message: expect.stringMatching(/storniert/) });
    expect(await runUnbezahlt(offen.id)).toMatchObject({ ok: true, finalized: false, versand: { status: "nicht_verlangt" } });
    expect(sent).toHaveLength(0);
  }, 30_000);

  it("zwei gleichzeitige Aufrufe liefern beide die Rechnung, statt dass einer mit 422 scheitert", async () => {
    const draft = await ebayDraft();
    const results = await Promise.all([run(draft.id), run(draft.id)]);
    expect(results.map((r) => r.ok && r.finalized).sort()).toEqual([false, true]);
    expect(new Set(results.map((r) => r.ok && r.invoice.number)).size).toBe(1);
  }, 30_000);

  describe("mit senden, gleichzeitig (#3589)", () => {
    type Ergebnis = Awaited<ReturnType<typeof run>>;
    const versand = (r: Ergebnis) => (r.ok ? r.versand.status : r.code);

    /** Rechnung der Quelle als Entwurf oder schon festgeschrieben */
    async function rechnung(stand: "Entwurf" | "festgeschrieben", externalId: string) {
      const draft = await ebayDraft({}, { externalSource: "ebay", externalId });
      if (stand === "festgeschrieben") await rechnungen.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
      return draft.id;
    }

    it.each(["Entwurf", "festgeschrieben"] as const)("zwei Aufrufe zugleich, Rechnung vorher %s: eine Mail, dieselbe Nummer", async (stand) => {
      await mailSettings();
      const id = await rechnung(stand, "4711");
      const results = await Promise.all([run(id, true), run(id, true)]);
      expect(results.map(versand).sort()).toEqual(["gesendet", "schon_gesendet"]);
      expect(sent).toHaveLength(1);
      expect(new Set(results.map((r) => r.ok && r.invoice.number)).size).toBe(1);
    });

    it("scheitert der erste Versand, während ein zweiter Aufruf auf ihn wartet, verschickt der zweite die Mail", async () => {
      await mailSettings();
      const id = await rechnung("festgeschrieben", "4711");
      let mails = 0;
      vorJederMail = async () => {
        mails++;
        if (mails > 1) return;
        await wartetAufSperre();
        throw new Error("Postfach voll");
      };
      const results = await Promise.all([run(id, true), run(id, true)]);
      // Mit diesem Grund: Wartete kein zweiter Aufruf an der Sperre, scheiterte der erste an wartetAufSperre
      const gescheitert = results.find((r) => versand(r) === "fehlgeschlagen");
      expect(gescheitert).toMatchObject({ versand: { fehler: expect.stringContaining("Postfach voll") } });
      expect(results.map(versand).sort()).toEqual(["fehlgeschlagen", "gesendet"]);
      expect(sent).toHaveLength(1);
      expect(versand(await run(id, true))).toBe("schon_gesendet");
    }, 30_000);

    it("wird die Rechnung in Haben storniert, während ein zweiter Aufruf wartet, geht keine Mail mehr", async () => {
      await mailSettings();
      const id = await rechnung("festgeschrieben", "4711");
      let mails = 0;
      vorJederMail = async () => {
        mails++;
        if (mails > 1) return;
        await wartetAufSperre();
        await rechnungen.cancelInvoice(actor, id, "2026-09-02");
        throw new Error("Postfach voll");
      };
      const results = await Promise.all([run(id, true), run(id, true)]);
      expect(sent).toHaveLength(0);
      expect(results.map((r) => r.ok && r.versand.status === "fehlgeschlagen" && r.versand.fehler).sort()).toEqual([
        expect.stringContaining("storniert"),
        expect.stringContaining("Postfach voll"),
      ]);
    }, 30_000);

    it.each(["Entwurf", "festgeschrieben"] as const)(
      "zwölf Rechnungen zugleich, vorher %s, mehr als Verbindungen im Pool (10): alle Antworten kommen, je Rechnung eine Mail",
      async (stand) => {
        await mailSettings();
        const ids: string[] = [];
        for (let i = 0; i < 12; i++) ids.push(await rechnung(stand, `B${i}`));
        let laufend = 0;
        let hoechstens = 0;
        vorJederMail = async () => {
          hoechstens = Math.max(hoechstens, ++laufend);
          // So lange, dass ohne Grenze alle Sperren zugleich gehalten würden
          await new Promise((r) => setTimeout(r, 200));
          laufend--;
        };
        const alle = Promise.all(ids.map((id) => run(id, true))).then((results) => results.map(versand));
        const frist = new Promise<"haengt">((r) => setTimeout(() => r("haengt"), 15_000));
        expect(await Promise.race([alle, frist])).toEqual(Array(12).fill("gesendet"));
        expect(sent).toHaveLength(12);
        // Die Sperre gilt je Rechnung: Verschiedene Rechnungen gehen nebeneinander hinaus
        expect(hoechstens).toBeGreaterThan(1);
      },
      45_000,
    );

    it("bricht die Verbindung ab, bevor die Sperre steht: fehlgeschlagen in der Antwort, und der nächste Aufruf verschickt die Mail", async () => {
      const { db } = await import("../../db/index.ts");
      await mailSettings();
      const id = await rechnung("festgeschrieben", "4711");
      const abbruch = vi.spyOn(db, "transaction").mockRejectedValue(new Error("Verbindung zur Datenbank verloren"));
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        // Öfter, als Sperren zugleich erlaubt sind: Jeder Platz muss wieder frei werden
        for (let i = 0; i < 5; i++) expect(versand(await run(id, true))).toBe("fehlgeschlagen");
      } finally {
        abbruch.mockRestore();
        log.mockRestore();
      }
      expect(sent).toHaveLength(0);
      expect(versand(await run(id, true))).toBe("gesendet");
      expect(sent).toHaveLength(1);
    });
  });

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)("bucht im %s bei %s-Versteuerung wie das Festschreiben von Hand", async (kontenrahmen, versteuerung) => {
    await sql`update company set kontenrahmen = ${kontenrahmen}, versteuerung = ${versteuerung} where id = 1`;
    const viaApi = await ebayDraft({}, { externalSource: "ebay", externalId: "A" });
    const vonHand = await ebayDraft({}, { externalSource: "ebay", externalId: "B" });
    await run(viaApi.id);
    await rechnungen.finalizeInvoice(actor, vonHand.id, kleinunternehmerStand);
    const lines = (id: string) => sql`select l.account, l.debit, l.credit from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_type = 'invoice' and e.source_id = ${id} order by l.account, l.debit`;
    expect(await lines(viaApi.id)).toEqual(await lines(vonHand.id));
  });

  // § 33 UStDV mit § 34a Satz 2 UStDV: Bis 250 € brutto genügt auch Kleinunternehmern eine Rechnung ohne Anschrift des Kunden
  // (#3639). eBay liefert Name und Straße nur etwa 90 Tage; ältere Bestellungen kommen ohne Straße an
  it("schreibt eine Kleinbetragsrechnung ohne Straße des Kunden fest, über die API und von Hand; über 250 € nicht", async () => {
    await sql`update contacts set strasse = '' where id = ${contactId}`;
    const viaApi = await ebayDraft({}, { externalSource: "ebay", externalId: "K1" });
    expect(await run(viaApi.id)).toMatchObject({ ok: true, finalized: true });
    const [gespeichert] = await sql<{ xml: string; pdf_sha256: string | null }[]>`select xml, pdf_sha256 from invoices where id = ${viaApi.id}`;
    expect(gespeichert!.pdf_sha256).toBeTruthy();
    expect(gespeichert!.xml).toMatch(/<ram:BuyerTradeParty>[\s\S]*<ram:PostcodeCode>20457<\/ram:PostcodeCode>\s*<ram:CityName>Hamburg<\/ram:CityName>/);
    expect(gespeichert!.xml).not.toMatch(/<ram:BuyerTradeParty>[\s\S]*<ram:LineOne>[\s\S]*<\/ram:BuyerTradeParty>/);

    const vonHand = await ebayDraft(
      { lines: [{ description: "Steuer-Software 2026", quantity: 1000, unit: "Stk.", unitPrice: 25_000, taxRate: 0 }] },
      {
        externalSource: "ebay",
        externalId: "K2",
      },
    );
    expect((await rechnungen.finalizeInvoice(actor, vonHand.id, kleinunternehmerStand)).status).toBe("final");

    const zuGross = await ebayDraft(
      { lines: [{ description: "Steuer-Software 2026", quantity: 1000, unit: "Stk.", unitPrice: 25_001, taxRate: 0 }] },
      {
        externalSource: "ebay",
        externalId: "K3",
      },
    );
    expect(await rechnungen.finalizeIssues(zuGross.id)).toContain("Anschrift des Kunden unvollständig");
    expect(await run(zuGross.id)).toMatchObject({ ok: false, code: "unprocessable", issues: ["Anschrift des Kunden unvollständig"] });
  });
});
