import nodemailer from "nodemailer";
import type postgres from "postgres";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";
import { EREIGNIS_ARTEN } from "./arten.ts";

/** Jede Aktion meldet ihr Ereignis: echte Abläufe der Fachmodule, gezählt an den Zustellungen in der Outbox */
describe.skipIf(!testDatabaseUrl)("Webhooks: Ereignisse aus den Aktionen (Postgres)", () => {
  let webhooks: typeof import("./index.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let belege: typeof import("../belege/index.ts");
  let bank: typeof import("../bank/index.ts");
  let apiRechnungen: typeof import("../api/invoices.ts");
  let mail: typeof import("../mail/index.ts");
  let mailVersand: typeof import("../mail/mail.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 1, 2, 3]);

  const gemeldet = async () => (await sql`select type, object_id from webhook_deliveries order by occurred_at, type`).map((r) => [r.type, r.object_id]);

  beforeAll(async () => {
    sql = await setupTestDb();
    process.env.HABEN_SCHEDULER = "off";
    webhooks = await import("./index.ts");
    rechnungen = await import("../rechnungen/index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    belege = await import("../belege/index.ts");
    bank = await import("../bank/index.ts");
    apiRechnungen = await import("../api/invoices.ts");
    mail = await import("../mail/index.ts");
    mailVersand = await import("../mail/mail.ts");
    mailVersand.setMailTransportForTests(() => nodemailer.createTransport({ jsonTransport: true }));
  }, 30_000);

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate webhook_deliveries, webhooks, webhook_bezahlt, webhook_beleg_bezahlt, webhook_rechnung_zahlung, invoice_settlements, mcp_tokens, mail_log, mail_settings,
      write_offs, allocations, bank_transactions, bank_imports, bank_accounts, cash_entries, journal_lines, journal_entries, document_amounts,
      documents, quote_lines, quotes, quote_number_counters, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts,
      company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', 'SKR03')`;
    await sql`update company set mcp_enabled = true`;
    await webhooks.createWebhook(actor, { url: "http://127.0.0.1:1/haben", events: [...EREIGNIS_ARTEN] });
  }, 30_000);

  async function kunde() {
    return stammdaten.createContact(actor, {
      kundennummer: "",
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
    });
  }

  async function rechnung(contactId: string) {
    const draft = await rechnungen.createDraft(actor, {
      ...(await rechnungen.newDraftDefaults("2026-09-01")),
      contactId,
      lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 1900 }],
    });
    return rechnungen.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  }

  it("meldet Anlegen und Ändern eines Kontakts", async () => {
    const kontakt = await kunde();
    await stammdaten.updateContact(actor, kontakt.id, { ...kontakt, ort: "Bremen" } as Parameters<typeof stammdaten.updateContact>[2]);
    expect(await gemeldet()).toEqual([
      ["kontakt.angelegt", kontakt.id],
      ["kontakt.geaendert", kontakt.id],
    ]);
  });

  it("meldet Festschreiben, Versand, Zahlung und Storno einer Rechnung", async () => {
    const { id: contactId } = await kunde();
    const invoice = await rechnung(contactId);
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
    await rechnungen.sendInvoiceMail(actor, invoice.id, { to: "buchhaltung@nordwerk.example", subject: "Rechnung", body: "Hallo" });

    // Bezahlt zählt erst, wenn nichts mehr offen ist; der Abgleich meldet jede Rechnung einmal
    await bank.createCashInvoiceEntry(actor, { invoiceId: invoice.id, date: "2026-09-10", amount: 50_000 }, today);
    expect(await rechnungen.bezahltMelden()).toBe(0);
    await bank.createCashInvoiceEntry(actor, { invoiceId: invoice.id, date: "2026-09-11", amount: invoice.gross - 50_000 }, today);
    expect(await rechnungen.bezahltMelden()).toBe(1);
    expect(await rechnungen.bezahltMelden()).toBe(0);

    const zweite = await rechnung(contactId);
    const storno = await rechnungen.cancelInvoice(actor, zweite.id, today);

    expect((await gemeldet()).filter(([type]) => type.startsWith("rechnung."))).toEqual([
      ["rechnung.festgeschrieben", invoice.id],
      ["rechnung.versendet", invoice.id],
      ["rechnung.bezahlt", invoice.id],
      ["rechnung.festgeschrieben", zweite.id],
      ["rechnung.festgeschrieben", storno.id],
      ["rechnung.storniert", zweite.id],
    ]);
  }, 60_000);

  it("meldet rechnung.zahlung bei jeder Zahlung und Aufhebung, GET /rechnungen/{id} nennt die Zahlungen", async () => {
    const { id: contactId } = await kunde();
    const invoice = await rechnung(contactId);
    await kontoauszug(["400,00"], "10.09.26");
    const umsatz = (await sql`select id from bank_transactions where amount = 40000`)[0]!.id as string;
    await bank.allocate(actor, { kind: "invoice", transactionId: umsatz, invoiceId: invoice.id, amount: 40_000 });
    expect(await rechnungen.zahlungMelden()).toBe(1);
    expect(await rechnungen.zahlungMelden()).toBe(0);
    await bank.createCashInvoiceEntry(actor, { invoiceId: invoice.id, date: "2026-09-12", amount: invoice.gross - 40_000 }, today);
    expect(await rechnungen.zahlungMelden()).toBe(1);
    expect(await rechnungen.bezahltMelden()).toBe(1);
    const body = async () => (await apiRechnungen.invoiceBody(invoice.id, { today, baseUrl: "https://haben.example/api/v1" }))!;
    expect(await body()).toMatchObject({
      open: 0,
      payments: [
        { date: "2026-09-10", amount: 40_000, kind: "bank", reverses: null },
        { date: "2026-09-12", amount: invoice.gross - 40_000, kind: "kasse", reverses: null },
      ],
    });

    // Aufheben: eine Gegenzeile, die Rechnung ist wieder offen
    const zuordnung = (await sql`select id from allocations where invoice_id = ${invoice.id}`)[0]!.id as string;
    await bank.reverseAllocation(actor, zuordnung, "2026-09-20");
    expect(await rechnungen.zahlungMelden()).toBe(1);
    expect((await body()).payments.at(-1)).toMatchObject({ date: "2026-09-20", amount: -40_000, kind: "bank", reverses: zuordnung });
    expect((await body()).open).toBe(40_000);
    expect((await gemeldet()).filter(([type]) => type === "rechnung.zahlung" || type === "rechnung.bezahlt")).toEqual([
      ["rechnung.zahlung", invoice.id],
      ["rechnung.zahlung", invoice.id],
      ["rechnung.bezahlt", invoice.id],
      ["rechnung.zahlung", invoice.id],
    ]);
  }, 60_000);

  it("meldet rechnung.zahlung auch bei Verrechnung, Ausbuchung und ihrer Aufhebung", async () => {
    const { id: contactId } = await kunde();
    const invoice = await rechnung(contactId);
    const korrekturEntwurf = await rechnungen.createDraft(
      actor,
      {
        ...(await rechnungen.newDraftDefaults("2026-09-05")),
        contactId,
        lines: [{ description: "Nachlass", quantity: 1000, unit: "Psch.", unitPrice: -10_000, taxRate: 1900 }],
      },
      { kind: "korrektur", correctsId: invoice.id },
    );
    const korrektur = await rechnungen.finalizeInvoice(actor, korrekturEntwurf.id, kleinunternehmerStand);
    expect(await rechnungen.zahlungMelden()).toBe(0);
    const { ids } = await rechnungen.settleInvoices(actor, {
      invoiceId: invoice.id,
      counterInvoiceId: korrektur.id,
      amount: 11_900,
      date: "2026-09-06",
      note: "Nachlass",
    });
    // Die Verrechnung steht an beiden Belegen, also je ein Ereignis für Rechnung und Korrektur
    expect(await rechnungen.zahlungMelden()).toBe(2);
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: invoice.id, date: "2026-09-30", amount: invoice.gross - 11_900 });
    expect(await rechnungen.zahlungMelden()).toBe(1);
    const ausbuchung = (await sql`select id from write_offs where invoice_id = ${invoice.id}`)[0]!.id as string;
    await bank.reverseWriteOff(actor, ausbuchung, "2026-10-01");
    expect(await rechnungen.zahlungMelden()).toBe(1);
    await rechnungen.reverseInvoiceSettlement(actor, ids[0]!, "2026-10-02");
    expect(await rechnungen.zahlungMelden()).toBe(2);
    const { payments } = (await apiRechnungen.invoiceBody(invoice.id, { today, baseUrl: "https://haben.example/api/v1" }))!;
    expect(payments).toMatchObject([
      { date: "2026-09-06", amount: 11_900, kind: "verrechnung", reverses: null },
      { date: "2026-09-30", amount: invoice.gross - 11_900, kind: "ausbuchung", reverses: null },
      { date: "2026-10-01", amount: -(invoice.gross - 11_900), kind: "ausbuchung", reverses: ausbuchung },
      { date: "2026-10-02", amount: -11_900, kind: "verrechnung", reverses: ids[0] },
    ]);
    expect((await gemeldet()).filter(([type]) => type === "rechnung.zahlung").map(([, id]) => id)).toEqual(expect.arrayContaining([invoice.id, korrektur.id]));
  }, 60_000);

  it("nennt an der Ersatzrechnung die Zahlungen der ersetzten Rechnung und meldet sie dort", async () => {
    const { id: contactId } = await kunde();
    const original = await rechnung(contactId);
    const bar = await bank.createCashInvoiceEntry(actor, { invoiceId: original.id, date: "2026-09-10", amount: 30_000 }, today);
    expect(await rechnungen.zahlungMelden()).toBe(1);
    await rechnungen.cancelInvoice(actor, original.id, "2026-09-15");
    const entwurf = await rechnungen.createDraft(actor, {
      ...(await rechnungen.newDraftDefaults("2026-09-16")),
      contactId,
      replacesInvoiceId: original.id,
      lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 1900 }],
    });
    const ersatz = await rechnungen.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand);
    // Mit dem Festschreiben übernimmt die Ersatzrechnung die Zahlung: ein Ereignis für sie
    expect(await rechnungen.zahlungMelden()).toBe(1);
    const body = async () => (await apiRechnungen.invoiceBody(ersatz.id, { today, baseUrl: "https://haben.example/api/v1" }))!;
    expect(await body()).toMatchObject({ paid: 30_000, payments: [{ id: bar.id, amount: 30_000, kind: "kasse" }] });
    // Eine Aufhebung an der ersetzten Rechnung meldet beide
    await bank.reverseCashEntry(actor, bar.id, "2026-09-20");
    expect(await rechnungen.zahlungMelden()).toBe(2);
    expect(await body()).toMatchObject({ paid: 0, payments: [{ id: bar.id }, { amount: -30_000, reverses: bar.id }] });
  }, 60_000);

  it("meldet eine Zahlung auf den Ersatz einer Schlussrechnung auch an der ersetzten Schlussrechnung", async () => {
    await sql`update company set rechtsform = 'gmbh'`;
    const { id: contactId } = await kunde();
    const entwurf = async (issueDate: string, felder: Record<string, unknown>, unitPrice: number) =>
      rechnungen.createDraft(actor, {
        ...(await rechnungen.newDraftDefaults(issueDate)),
        contactId,
        ...felder,
        lines: [{ description: "Leistung", quantity: 1000, unit: "Psch.", unitPrice, taxRate: 1900 }],
      });
    const abschlag = await rechnungen.finalizeInvoice(
      actor,
      (await entwurf("2026-09-01", { variant: "abschlag", advanceType: "anzahlung" }, 30_000)).id,
      kleinunternehmerStand,
    );
    const schluss = async (datum: string) =>
      rechnungen.finalizeInvoice(
        actor,
        (await entwurf(datum, { variant: "schluss", deducts: [abschlag.id], serviceFrom: "2026-09-20", serviceTo: null }, 100_000)).id,
        kleinunternehmerStand,
      );
    const original = await schluss("2026-09-20");
    await rechnungen.cancelInvoice(actor, original.id, "2026-09-22");
    const ersatz = await schluss("2026-09-23");
    expect(ersatz.replacesInvoiceId).toBe(original.id);
    // Ein Ersatz ohne Zahlungen in seiner Gruppe meldet nichts
    expect(await rechnungen.zahlungMelden()).toBe(0);
    await bank.createCashInvoiceEntry(actor, { invoiceId: ersatz.id, date: "2026-09-25", amount: 10_000 }, today);
    expect(await rechnungen.zahlungMelden()).toBe(2);
    const zahlungen = async (id: string) => (await apiRechnungen.invoiceBody(id, { today, baseUrl: "https://haben.example/api/v1" }))!;
    for (const id of [original.id, ersatz.id]) expect(await zahlungen(id)).toMatchObject({ paid: 10_000, payments: [{ amount: 10_000, kind: "kasse" }] });
  }, 60_000);

  it("nennt in payments eine Gegenzeile vom selben Tag nach ihrer Zahlung", async () => {
    const { id: contactId } = await kunde();
    const invoice = await rechnung(contactId);
    const erwartet: (string | null)[] = [];
    for (const amount of [10_000, 11_000, 12_000, 13_000, 14_000, 15_000]) {
      const zahlung = await bank.createCashInvoiceEntry(actor, { invoiceId: invoice.id, date: "2026-09-10", amount }, today);
      await bank.reverseCashEntry(actor, zahlung.id, "2026-09-10");
      erwartet.push(null, zahlung.id);
    }
    const { payments } = (await apiRechnungen.invoiceBody(invoice.id, { today, baseUrl: "https://haben.example/api/v1" }))!;
    expect(payments.map((p) => p.reverses)).toEqual(erwartet);
  }, 60_000);

  it("meldet rechnung.zahlung nicht für eine als bereits bezahlt übernommene Rechnung und nicht für alte Zahlungen", async () => {
    const { id: contactId } = await kunde();
    const draft = await rechnungen.createDraft(actor, {
      ...(await rechnungen.newDraftDefaults("2026-09-01")),
      contactId,
      paymentMethod: "bereits_bezahlt",
      paidVia: "PayPal",
      paidOn: "2026-09-01",
      lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 1900 }],
    });
    await rechnungen.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    const alt = await rechnung(contactId);
    await bank.createCashInvoiceEntry(actor, { invoiceId: alt.id, date: "2026-09-10", amount: 10_000 }, today);
    await leeren(sql)`truncate webhook_deliveries, webhooks cascade`;
    // Ohne Abonnenten merkt sich der Abgleich nur den Stand; ein später angelegter Webhook bekommt die alte Zahlung nicht
    expect(await rechnungen.zahlungMelden()).toBe(0);
    await webhooks.createWebhook(actor, { url: "http://127.0.0.1:1/haben", events: ["rechnung.zahlung"] });
    expect(await rechnungen.zahlungMelden()).toBe(0);
    expect(await gemeldet()).toEqual([]);
  }, 30_000);

  it("meldet bereits bezahlte Rechnungen beim ersten Abgleich nicht nach", async () => {
    const { id: contactId } = await kunde();
    const invoice = await rechnung(contactId);
    await bank.createCashInvoiceEntry(actor, { invoiceId: invoice.id, date: "2026-09-10", amount: invoice.gross }, today);
    await leeren(sql)`truncate webhook_deliveries, webhooks cascade`;
    // Ohne Abonnenten merkt sich der Abgleich die Rechnung nur; ein später angelegter Webhook bekommt sie nicht
    expect(await rechnungen.bezahltMelden()).toBe(0);
    await webhooks.createWebhook(actor, { url: "http://127.0.0.1:1/haben", events: ["rechnung.bezahlt"] });
    expect(await rechnungen.bezahltMelden()).toBe(0);
    expect(await gemeldet()).toEqual([]);
  }, 30_000);

  it("meldet Festschreiben, Annahme und Ablehnung eines Angebots", async () => {
    const { id: contactId } = await kunde();
    const angebot = async () => {
      const draft = await rechnungen.createQuoteDraft(actor, {
        contactId,
        issueDate: "2026-10-01",
        validUntil: "2026-10-31",
        serviceFrom: "2026-11-01",
        serviceTo: "2026-11-30",
        note: "",
        lines: [{ description: "Workshop", quantity: 1000, unit: "Psch.", unitPrice: 40_000, taxRate: 1900 }],
      });
      return rechnungen.finalizeQuote(actor, draft.id);
    };
    const a = await angebot();
    await rechnungen.setQuoteDecision(actor, a.id, "angenommen");
    // Dieselbe Antwort noch einmal ist keine neue
    await rechnungen.setQuoteDecision(actor, a.id, "angenommen");
    const b = await angebot();
    await rechnungen.setQuoteDecision(actor, b.id, "abgelehnt");
    expect((await gemeldet()).filter(([type]) => type.startsWith("angebot."))).toEqual([
      ["angebot.festgeschrieben", a.id],
      ["angebot.angenommen", a.id],
      ["angebot.festgeschrieben", b.id],
      ["angebot.abgelehnt", b.id],
    ]);
  }, 30_000);

  it("meldet Hochladen und Buchen eines Belegs, eine doppelte Datei nicht", async () => {
    const fields = mitKontierung({
      supplierName: "Telekom Deutschland GmbH",
      supplierUstId: "DE123475223",
      invoiceNumber: "MF-2026-09",
      documentDate: "2026-09-29",
      dueDate: null,
      category: "internet" as const,
      payment: "privat" as const,
      note: "",
      amounts: [{ taxRate: 1900 as const, net: 3857, tax: 733 }],
    });
    const { id } = await belege.uploadDocument(actor, { bytes: JPEG, filename: "telekom.jpg" }, { fields });
    expect(await belege.uploadDocument(actor, { bytes: JPEG, filename: "nochmal.jpg" }, { fields })).toMatchObject({ duplicate: true });
    await belege.bookDocument(actor, id);
    expect(await gemeldet()).toEqual([
      ["beleg.hochgeladen", id],
      ["beleg.gebucht", id],
    ]);
  });

  /** Beleg über netto + 19 %, gebucht, sofern nicht `buchen: false` */
  async function beleg(filename: string, payment: "bank" | "privat", net: number, { buchen = true } = {}) {
    const fields = mitKontierung({
      supplierName: "Druckerei Süd GmbH",
      supplierUstId: "",
      invoiceNumber: filename,
      documentDate: "2026-09-15",
      dueDate: null,
      category: "software" as const,
      payment,
      note: "",
      amounts: [{ taxRate: 1900 as const, net, tax: Math.round(net * 0.19) }],
    });
    const { id } = await belege.uploadDocument(actor, { bytes: new Uint8Array([...JPEG, ...new TextEncoder().encode(filename)]), filename }, { fields });
    if (buchen) await belege.bookDocument(actor, id);
    return id;
  }

  /** Umsätze im Kontoauszug (DKB-CSV) an einem Tag, Beträge wie „-60,00“ */
  async function kontoauszug(betraege: string[], datum = "20.09.26") {
    const kopf = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
    const zeilen = betraege.map((betrag, i) =>
      [datum, datum, "Gebucht", "Testfirma", "Druckerei Süd GmbH", `Zahlung ${i}`, "Ausgang", "DE02100100100006820101", betrag, "", "", ""]
        .map((c) => `"${c}"`)
        .join(";"),
    );
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(`${kopf + zeilen.join("\n")}\n`), filename: "konto.csv" }, null);
  }

  it("meldet beleg.bezahlt erst, wenn nichts mehr offen ist, einmal je Beleg; privat bezahlte Belege mit dem Buchen", async () => {
    const id = await beleg("D-1.jpg", "bank", 10_000); // 119,00
    await kontoauszug(["-60,00", "-59,00"]);
    const umsatz = async (amount: number) => (await sql`select id from bank_transactions where amount = ${amount}`)[0]!.id as string;
    await bank.allocate(actor, { kind: "document", transactionId: await umsatz(-6_000), documentId: id, amount: -6_000 });
    expect(await belege.belegBezahltMelden()).toBe(0);
    await bank.allocate(actor, { kind: "document", transactionId: await umsatz(-5_900), documentId: id, amount: -5_900 });
    expect(await belege.belegBezahltMelden()).toBe(1);
    expect(await belege.belegBezahltMelden()).toBe(0);

    const privat = await beleg("P-1.jpg", "privat", 2_000);
    expect(await belege.belegBezahltMelden()).toBe(1);
    expect((await gemeldet()).filter(([type]) => type === "beleg.bezahlt")).toEqual([
      ["beleg.bezahlt", id],
      ["beleg.bezahlt", privat],
    ]);
  }, 60_000);

  it("meldet beleg.bezahlt nicht für einen ungebuchten Beleg", async () => {
    await beleg("U-1.jpg", "privat", 2_000, { buchen: false });
    expect(await belege.belegBezahltMelden()).toBe(0);
  }, 60_000);

  it("meldet beleg.bezahlt nicht für einen stornierten Beleg", async () => {
    const id = await beleg("S-1.jpg", "privat", 2_000);
    await belege.cancelDocument(actor, id, { reason: "Doppelt erfasst" }, today);
    expect(await belege.belegBezahltMelden()).toBe(0);
    expect((await gemeldet()).filter(([type]) => type === "beleg.bezahlt")).toEqual([]);
  }, 60_000);

  it("meldet bereits bezahlte Belege beim ersten Abgleich nicht nach", async () => {
    await beleg("E-1.jpg", "privat", 2_000);
    await leeren(sql)`truncate webhook_deliveries, webhooks cascade`;
    // Ohne Abonnenten merkt sich der Abgleich den Beleg nur; ein später angelegter Webhook bekommt ihn nicht
    expect(await belege.belegBezahltMelden()).toBe(0);
    await webhooks.createWebhook(actor, { url: "http://127.0.0.1:1/haben", events: ["beleg.bezahlt"] });
    expect(await belege.belegBezahltMelden()).toBe(0);
    expect(await gemeldet()).toEqual([]);
  }, 60_000);
});
