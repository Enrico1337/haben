import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { pdfOf } from "../../test-erzeugtes-pdf.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/* Neue Revision eines festgeschriebenen Angebots (#1570): gleiche Nummer mit Zusatz, die bisherige Fassung bleibt und ist ersetzt */
describe.skipIf(!testDatabaseUrl)("Revisionen von Angeboten (Postgres)", () => {
  let quotes: typeof import("./quotes.ts");
  let invoices: typeof import("./index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;

  const draft = (overrides = {}) => ({
    contactId,
    issueDate: "2026-10-01",
    validUntil: "2026-10-31",
    serviceFrom: "2026-11-01",
    serviceTo: "2026-11-30",
    note: "",
    lines: [{ description: "Workshop Architektur", quantity: 40_000, unit: "Std." as const, unitPrice: 9500, taxRate: 1900 as const }],
    ...overrides,
  });

  const finalQuote = async () => quotes.finalizeQuote(actor, (await invoices.createQuoteDraft(actor, draft())).id);
  const status = async (id: string) => invoices.quoteStatus((await invoices.getQuote(id))!.quote, "2026-10-05");

  beforeAll(async () => {
    sql = await setupTestDb();
    quotes = await import("./quotes.ts");
    invoices = await import("./index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate mail_log, quote_lines, quotes, quote_number_counters, journal_lines, journal_entries, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank, payment_term_days)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', 21)`;
    const contact = await contacts.createContact(actor, {
      kundennummer: "10001",
      name: "Nordwerk Software GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "einkauf@nordwerk.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: "xrechnung-cii",
    });
    contactId = contact.id;
  });

  it("schreibt die Revision mit gleicher Nummer und Zusatz fest, ohne Zähler; die bisherige Fassung bleibt und ist ersetzt", async () => {
    const first = await finalQuote();
    const revision = await quotes.copyQuote(actor, first.id, "2026-10-03", true);
    expect(revision).toMatchObject({ status: "draft", revision: 2, replacesQuoteId: first.id, issueDate: "2026-10-03", serviceFrom: "2026-11-01" });
    // Bis zum Festschreiben gilt die bisherige Fassung
    expect(await status(first.id)).toBe("offen");
    const final = await quotes.finalizeQuote(actor, revision.id);
    expect(final).toMatchObject({ number: "AN-2026-001 Rev. 2", numberYear: null, numberCounter: null });
    expect((await pdfOf(final)).subarray(0, 5).toString()).toBe("%PDF-");
    expect(await sql`select last from quote_number_counters`).toEqual([{ last: 1 }]);
    expect(await status(first.id)).toBe("ersetzt");
    const old = (await invoices.getQuote(first.id))!;
    expect(old.quote).toMatchObject({ number: "AN-2026-001", pdfSha256: first.pdfSha256, replacedBy: "AN-2026-001 Rev. 2" });
    expect(old.revisions.next).toMatchObject({ id: revision.id, number: "AN-2026-001 Rev. 2" });
    expect((await invoices.getQuote(revision.id))!.revisions.previous).toMatchObject({ id: first.id, number: "AN-2026-001" });
    // Das nächste neue Angebot zieht den nächsten Zähler, ohne Lücke
    expect((await finalQuote()).number).toBe("AN-2026-002");
    // Revision 3 trägt die Nummer der ersten Fassung
    const third = await quotes.finalizeQuote(actor, (await quotes.copyQuote(actor, final.id, "2026-10-04", true)).id);
    expect(third.number).toBe("AN-2026-001 Rev. 3");
    const list = await invoices.listQuotes("2026-10-05");
    expect(list.filter((q) => q.number?.startsWith("AN-2026-001")).map((q) => [q.number, q.listStatus])).toEqual([
      ["AN-2026-001 Rev. 3", "offen"],
      ["AN-2026-001 Rev. 2", "ersetzt"],
      ["AN-2026-001", "ersetzt"],
    ]);
  });

  it("nur die jüngste Fassung lässt sich annehmen und abrechnen; die Rechnung nennt Nummer und Revision", async () => {
    const first = await finalQuote();
    const revision = await quotes.finalizeQuote(actor, (await quotes.copyQuote(actor, first.id, "2026-10-03", true)).id);
    await expect(invoices.setQuoteDecision(actor, first.id, "angenommen")).rejects.toThrow(/ersetzt durch AN-2026-001 Rev\. 2/);
    await expect(quotes.quoteToInvoice(actor, first.id, "2026-10-05")).rejects.toThrow(/ersetzt durch/);
    const invoice = await quotes.quoteToInvoice(actor, revision.id, "2026-10-05");
    expect(invoice.note).toContain("AN-2026-001 Rev. 2");
  });

  it("neue Revision auch nach Ablehnung oder Ablauf, nicht nach Annahme, nicht doppelt und nicht aus einem Entwurf", async () => {
    const rejected = await finalQuote();
    await invoices.setQuoteDecision(actor, rejected.id, "abgelehnt");
    const revision = await quotes.copyQuote(actor, rejected.id, "2026-11-15", true);
    await expect(quotes.copyQuote(actor, rejected.id, "2026-11-15", true)).rejects.toThrow(/schon den Entwurf der Revision 2/);
    await expect(quotes.copyQuote(actor, revision.id, "2026-11-15", true)).rejects.toThrow(/Entwurf/);
    // Ein gelöschter Entwurf gibt den Platz frei
    await invoices.deleteQuoteDraft(actor, revision.id);
    await quotes.finalizeQuote(actor, (await quotes.copyQuote(actor, rejected.id, "2026-11-15", true)).id);
    expect(await status(rejected.id)).toBe("ersetzt");

    const accepted = await finalQuote();
    await invoices.setQuoteDecision(actor, accepted.id, "angenommen");
    await expect(quotes.copyQuote(actor, accepted.id, "2026-10-05", true)).rejects.toThrow(/angenommen/);
  });

  it("wird die bisherige Fassung vor dem Festschreiben der Revision angenommen, bleibt diese Entwurf", async () => {
    const first = await finalQuote();
    const revision = await quotes.copyQuote(actor, first.id, "2026-10-03", true);
    await invoices.setQuoteDecision(actor, first.id, "angenommen");
    await expect(quotes.finalizeQuote(actor, revision.id)).rejects.toThrow(/angenommen/);
    expect((await invoices.getQuote(revision.id))!.quote.status).toBe("draft");
  });

  it("keine Revision, wenn ein Abschlag oder eine Auftragsbestätigung auf die Fassung zeigt, auch nach zurückgenommener Annahme", async () => {
    // Sonst gälte die Fassung mit dem Abschlag als ersetzt, und die Schlussrechnung der Revision zöge ihn nicht ab (Review #3494)
    const mitAbschlag = await finalQuote();
    await quotes.quoteToInvoice(actor, mitAbschlag.id, "2026-10-05", "abschlag");
    await invoices.setQuoteDecision(actor, mitAbschlag.id, "abgelehnt");
    await expect(quotes.copyQuote(actor, mitAbschlag.id, "2026-10-06", true)).rejects.toThrow(/Rechnung/);

    const mitAb = await finalQuote();
    await invoices.setQuoteDecision(actor, mitAb.id, "angenommen");
    const confirmations = await import("./order-confirmations.ts");
    const { today } = await import("../../today.ts");
    await confirmations.createOrderConfirmation(actor, { quoteId: mitAb.id }, today(), { id: crypto.randomUUID() });
    await invoices.setQuoteDecision(actor, mitAb.id, null);
    await expect(quotes.copyQuote(actor, mitAb.id, "2026-10-06", true)).rejects.toThrow(/Auftragsbestätigung/);
  });

  it("ein stornierter Abschlag steht einer neuen Revision nicht im Weg", async () => {
    // quoteBilling las „storniert“ immer als false: ohne Tabellennamen zeigte corrects_id auf die eigene Zeile (Review #3494)
    await sql`update company set telefon = '+49 941 123456'`;
    const first = await finalQuote();
    const abschlag = await invoices.createDraft(actor, {
      contactId,
      issueDate: "2026-10-05",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd" as const,
      note: "",
      variant: "abschlag",
      quoteId: first.id,
      lines: [{ description: "Abschlag", quantity: 1000, unit: "Psch." as const, unitPrice: 100_000, taxRate: 1900 as const }],
    });
    const final = await invoices.finalizeInvoice(actor, abschlag.id, kleinunternehmerStand);
    await invoices.cancelInvoice(actor, final.id, "2026-10-06");
    await invoices.setQuoteDecision(actor, first.id, null);
    const revision = await quotes.copyQuote(actor, first.id, "2026-10-07", true);
    expect(revision).toMatchObject({ revision: 2, replacesQuoteId: first.id });
  });

  it("eine ersetzte Fassung geht nicht mehr per E-Mail hinaus, die jüngste schon", async () => {
    // Sonst ginge ein veralteter Preis an den Kunden (Design-Review #3494); die Sperre greift vor dem E-Mail-Zugang
    const invoiceMail = await import("./invoice-mail.ts");
    const first = await finalQuote();
    const revision = await quotes.finalizeQuote(actor, (await quotes.copyQuote(actor, first.id, "2026-10-03", true)).id);
    const mail = { to: "einkauf@nordwerk.example", subject: "Angebot", body: "Anbei." };
    await expect(invoiceMail.sendQuoteMail(actor, first.id, mail)).rejects.toThrow(`Das Angebot ist ersetzt durch ${revision.number}`);
    await expect(invoiceMail.sendQuoteMail(actor, revision.id, mail)).rejects.toThrow(/E-Mail-Zugang/);
  });

  it("eine ersetzte Fassung lässt sich auch über den Rechnungseditor nicht abrechnen", async () => {
    await sql`update company set telefon = '+49 941 123456'`;
    const first = await finalQuote();
    await quotes.finalizeQuote(actor, (await quotes.copyQuote(actor, first.id, "2026-10-03", true)).id);
    const editor = await invoices.invoiceEditorQuotes();
    expect(editor.map((q) => q.id)).not.toContain(first.id);
    const rechnung = await invoices.createDraft(actor, {
      contactId,
      issueDate: "2026-12-01",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd" as const,
      note: "",
      variant: "abschlag",
      quoteId: first.id,
      lines: [{ description: "Abschlag", quantity: 1000, unit: "Psch." as const, unitPrice: 100_000, taxRate: 1900 as const }],
    });
    await expect(invoices.finalizeInvoice(actor, rechnung.id, kleinunternehmerStand)).rejects.toThrow(/ersetzt durch AN-2026-001 Rev. 2/);
  });

  it("wird die Revision gerade festgeschrieben, sieht eine gleichzeitige Annahme der bisherigen Fassung sie danach als ersetzt", async () => {
    const first = await finalQuote();
    const revision = await quotes.copyQuote(actor, first.id, "2026-10-03", true);
    // Zweite Verbindung wie finalizeQuote der Revision: sperrt die bisherige Fassung und schreibt die Revision fest
    const other = await sql.reserve();
    try {
      await other`begin`;
      await other`select set_config('haben.actor', ${actor}, true)`;
      await other`select id from quotes where id = ${first.id} for update`;
      await other`update quotes set status = 'final', number = 'AN-2026-001 Rev. 2', locked_at = now() where id = ${revision.id}`;
      const annahme = invoices.setQuoteDecision(actor, first.id, "angenommen").then(
        () => "angenommen",
        (e: Error) => e.message,
      );
      await new Promise((r) => setTimeout(r, 500));
      await other`commit`;
      expect(await annahme).toMatch(/ersetzt/);
    } finally {
      other.release();
    }
  });

  it("eine Revision geht an denselben Kunden; eine Kopie ist keine Revision", async () => {
    const first = await finalQuote();
    const other = await contacts.createContact(actor, {
      kundennummer: "10002",
      name: "Südwerk GmbH",
      strasse: "Bergweg 1",
      plz: "80331",
      ort: "München",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: "zugferd",
    });
    const revision = await quotes.copyQuote(actor, first.id, "2026-10-03", true);
    await invoices.updateQuoteDraft(actor, revision.id, draft({ contactId: other.id, issueDate: "2026-10-03", validUntil: "2026-11-02" }));
    expect(await quotes.quoteIssues(revision.id)).toContain("Eine Revision geht an denselben Kunden wie die ersetzte Fassung");
    const copy = await quotes.copyQuote(actor, first.id, "2026-10-03");
    expect(copy).toMatchObject({ revision: null, replacesQuoteId: null, serviceFrom: null });
    expect((await quotes.finalizeQuote(actor, copy.id)).number).toBe("AN-2026-002");
  });
});
