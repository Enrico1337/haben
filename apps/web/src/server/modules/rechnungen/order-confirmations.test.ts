import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Festschreiben einer Auftragsbestätigung aus der Oberfläche (#1572); die REST-API prüft api/order-confirmations.test.ts */
describe.skipIf(!testDatabaseUrl)("Auftragsbestätigungen festschreiben (Postgres)", () => {
  const actor = "auftrag-modul-test";
  const line = { description: "Bausatz Alpha", quantity: 2000, unit: "Stk." as const, unitPrice: 2500, taxRate: 1900 as const };
  let sql: postgres.Sql;
  let contactId: string;
  let supplierId: string;
  let rechnungen: typeof import("./index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    const { createContact } = await import("../stammdaten/index.ts");
    const { CONTACT_DEFAULTS } = await import("../api/contacts-schemas.ts");
    await sql`insert into "user"(id, name, email, role) values (${actor}, 'Testkonto', 'konto@example.test', 'inhaber')`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Belegtest Alpha', 'Prüfweg 1', '00001', 'Testort', 'firma@example.test', '123/456/78901', 'DE136695976', 'BY',
              'DE36000000000000000000', 'TESTDE00XXX', 'Testbank')`;
    contactId = (await createContact(actor, { ...CONTACT_DEFAULTS, name: "Belegtest Beta", strasse: "Prüfweg 2", plz: "00002", ort: "Testort" })).id;
    const supplier = {
      ...CONTACT_DEFAULTS,
      isCustomer: false,
      isSupplier: true,
      name: "Belegtest Lieferant",
      strasse: "Prüfweg 4",
      plz: "00004",
      ort: "Testort",
    };
    supplierId = (await createContact(actor, supplier)).id;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const direct = (issueDate: string, extra: Record<string, unknown> = {}) => ({ contactId, issueDate, lines: [line], ...extra });
  // Wie die Server Function: erst das Schema, dann das Modul
  const festschreiben = (input: unknown, id = crypto.randomUUID()) =>
    rechnungen.createOrderConfirmation(actor, rechnungen.orderConfirmationInputSchema.parse(input), "2029-01-01", { id });

  async function angenommenesAngebot(issueDate: string, decidedAt: string, note = "") {
    const draft = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate,
      validUntil: `${issueDate.slice(0, 4)}-12-31`,
      serviceFrom: null,
      serviceTo: null,
      note,
      lines: [line],
    });
    const quote = await rechnungen.finalizeQuote(actor, draft.id);
    await rechnungen.setQuoteDecision(actor, quote.id, "angenommen");
    // Fester Tag der Annahme, damit das Belegdatum nicht vom Tag des Testlaufs abhängt
    await sql`update quotes set decided_at = ${decidedAt}::timestamptz where id = ${quote.id}`;
    return quote;
  }

  it("liefert bei Wiederholung mit derselben requestId die vorhandene Bestätigung", async () => {
    const requestId = crypto.randomUUID();
    const first = await festschreiben(direct("2029-03-01"), requestId);
    const again = await festschreiben(direct("2029-03-01", { lines: [{ ...line, unitPrice: 9900 }] }), requestId);
    expect(first.created).toBe(true);
    expect(again).toEqual({ confirmation: first.confirmation, created: false });
    expect(await sql`select number from order_confirmations where id = ${requestId}`).toEqual([{ number: first.confirmation.number }]);
  });

  it("vergibt bei zwei gleichzeitigen Bestätigungen fortlaufende Nummern ohne Lücke", async () => {
    const results = await Promise.all([festschreiben(direct("2030-05-01")), festschreiben(direct("2030-05-01"))]);
    expect(results.map(({ confirmation }) => confirmation.number).sort()).toEqual(["AB-2030-001", "AB-2030-002"]);
  });

  it("setzt in Platzhalter Nummer und Datum der Bestätigung ein, nicht die des Angebots", async () => {
    const created = await festschreiben(direct("2031-02-03", { intro: "Bestätigung {nummer} vom {datum}" }));
    const [row] = await sql`select document ->> 'intro' as intro from order_confirmations where id = ${created.confirmation.id}`;
    expect(row!.intro).toBe(`Bestätigung ${created.confirmation.number} vom 03.02.2031`);

    const quote = await angenommenesAngebot("2031-01-10", "2031-01-12T10:00:00+01:00", "Zu {nummer} vom {datum}");
    const fromQuote = await festschreiben({ quoteId: quote.id, issueDate: "2031-01-15" });
    const [doc] = await sql`select document ->> 'note' as note from order_confirmations where id = ${fromQuote.confirmation.id}`;
    expect(fromQuote.confirmation.number).not.toBe(quote.number);
    expect(doc!.note).toBe(`Zu ${fromQuote.confirmation.number} vom 15.01.2031`);
  });

  it("weist ein Belegdatum vor der Annahme des Angebots ab, am Tag der Annahme nicht", async () => {
    const quote = await angenommenesAngebot("2032-03-01", "2032-03-10T00:30:00+01:00");
    await expect(festschreiben({ quoteId: quote.id, issueDate: "2032-03-09" })).rejects.toThrow(
      "Das Belegdatum liegt vor der Annahme des Angebots am 10.03.2032. Wähle den Tag der Annahme oder später.",
    );
    expect((await festschreiben({ quoteId: quote.id, issueDate: "2032-03-10" })).confirmation.number).toBe("AB-2032-001");
  });

  it("zeigt am Angebot die Bestätigungen und im Formular den Kunden wie im PDF", async () => {
    const quote = await angenommenesAngebot("2033-01-10", "2033-01-10T10:00:00+01:00");
    expect((await rechnungen.confirmationQuotePreview(quote.id)).existing).toEqual([]);
    const first = await festschreiben({ quoteId: quote.id, issueDate: "2033-01-11" });
    const second = await festschreiben({ quoteId: quote.id, issueDate: "2033-01-12" });
    const expected = [first, second].map(({ confirmation: { id, number, issueDate } }) => ({ id, number, issueDate }));
    expect(await rechnungen.orderConfirmationsForQuote(quote.id)).toEqual(expected);
    // Die Bestätigung nimmt die aktuelle Anschrift des Kunden, nicht die im Angebot gespeicherte
    await sql`update contacts set name = 'Belegtest Gamma' where id = ${contactId}`;
    try {
      const preview = await rechnungen.confirmationQuotePreview(quote.id);
      expect(preview).toMatchObject({ customer: "Belegtest Gamma", existing: expected, decidedOn: "2033-01-10" });
      const third = await festschreiben({ quoteId: quote.id, issueDate: "2033-01-13" });
      const [row] = await sql`select document #>> '{buyer,name}' as name from order_confirmations where id = ${third.confirmation.id}`;
      expect(row!.name).toBe(preview.customer);
    } finally {
      await sql`update contacts set name = 'Belegtest Beta' where id = ${contactId}`;
    }
  });

  it("nennt die Währung des Angebots in Vorschau und Liste", async () => {
    // Soll-Versteuerung: Mit deutscher Umsatzsteuer geht ein Angebot in Fremdwährung nur dort (#109, Abschn. 16.4 UStAE)
    await sql`update company set versteuerung = 'soll'`;
    const draft = await rechnungen.createQuoteDraft(actor, {
      contactId,
      issueDate: "2034-01-10",
      validUntil: "2034-12-31",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      currency: "CHF",
      lines: [line],
    });
    const quote = await rechnungen.finalizeQuote(actor, draft.id);
    await rechnungen.setQuoteDecision(actor, quote.id, "angenommen");
    await sql`update quotes set decided_at = '2034-01-10T10:00:00+01:00'::timestamptz where id = ${quote.id}`;
    // Beträge in der Währung des Angebots: 50,00 CHF netto, 59,50 CHF brutto
    expect(await rechnungen.confirmationQuotePreview(quote.id)).toMatchObject({ currency: "CHF", gross: 5_950 });
    const { confirmation } = await festschreiben({ quoteId: quote.id, issueDate: "2034-01-11" });
    const list = await rechnungen.listOrderConfirmations({ limit: 50, offset: 0, search: confirmation.number });
    expect(list.data[0]).toMatchObject({ currency: "CHF", gross: 5_950 });
  });

  it.each([
    [
      "Kleinunternehmerregelung ohne die Einstellung",
      { taxTreatment: "kleinunternehmer" },
      /Kleinunternehmerregelung ist in den Einstellungen nicht eingeschaltet/,
    ],
    ["Reverse Charge ohne USt-IdNr.", { taxTreatment: "reverse_charge" }, /Reverse Charge braucht die USt-IdNr. des Kunden/],
    ["steuerfrei ohne Vorschrift", { taxTreatment: "steuerfrei" }, /Bei steuerfreien Umsätzen bitte die Vorschrift angeben/],
  ])("prüft die Umsatzsteuer der direkten Bestätigung: %s", async (_name, tax, message) => {
    await expect(festschreiben(direct("2034-01-01", { ...tax, lines: [{ ...line, taxRate: 0 }] }))).rejects.toThrow(message);
  });

  it("übernimmt das ausdrücklich bestätigte Sondergebiet in eine direkte Ausfuhr-Auftragsbestätigung", async () => {
    const { CONTACT_DEFAULTS } = await import("../api/contacts-schemas.ts");
    const { createContact } = await import("../stammdaten/index.ts");
    const contact = await createContact(actor, {
      ...CONTACT_DEFAULTS,
      name: "Inselhandel",
      strasse: "Postfach 124",
      plz: "27499",
      ort: "Helgoland",
      vatTerritory: "helgoland",
    });
    const input = direct("2034-02-01", { contactId: contact.id, taxTreatment: "ausfuhr", lines: [{ ...line, taxRate: 0 }] });
    const { confirmation } = await festschreiben(input);
    const [row] = await sql`select document -> 'buyer' as buyer from order_confirmations where id = ${confirmation.id}`;
    expect(row?.buyer).toMatchObject({ land: "DE", plz: "27499", vatTerritory: "helgoland" });
  });

  it("behält den bestätigten Leistungsort am Luganer See vom Auftrag bis zum Rechnungsentwurf", async () => {
    const taxDetails = {
      exemption: null,
      ancillary: null,
      assetDisposal: false,
      foreignPlace: { country: "IT", vatTerritory: "luganer-see", noForeignVat: true },
    };
    const { confirmation } = await festschreiben(direct("2034-02-08", { taxTreatment: "drittland", taxDetails, lines: [{ ...line, taxRate: 0 }] }));
    const draft = await rechnungen.confirmationToInvoice(actor, confirmation.id, "2034-02-08");
    expect(draft.taxDetails?.foreignPlace).toEqual(taxDetails.foreignPlace);
  });

  it("weist eine negative Summe und eine unbekannte Einheit ab und vergibt dafür keine Nummer", async () => {
    await expect(festschreiben(direct("2035-01-01", { lines: [{ ...line, unitPrice: -2500 }] }))).rejects.toThrow("Die Auftragssumme darf nicht negativ sein.");
    await expect(festschreiben(direct("2035-01-01", { lines: [{ ...line, unit: "Fass" }] }))).rejects.toThrow(/^Unbekannte Einheit „Fass“/);
    expect((await festschreiben(direct("2035-01-01"))).confirmation.number).toBe("AB-2035-001");
  });

  it("rechnet Positions- und Gesamtrabatt der direkten Bestätigung ein und speichert beide im Beleg", async () => {
    const { confirmation } = await festschreiben(
      direct("2037-01-01", { lines: [{ ...line, discount: { kind: "prozent", value: 1000 } }], discount: { kind: "betrag", value: 500 } }),
    );
    // 2 × 25,00 € = 50,00 €, minus 10 % = 45,00 €, minus 5,00 € = 40,00 € netto, 19 % USt 7,60 €
    expect({ net: confirmation.net, gross: confirmation.gross }).toEqual({ net: 4000, gross: 4760 });
    const [row] = await sql`select document from order_confirmations where id = ${confirmation.id}`;
    expect(row!.document.lines[0].discount).toEqual({ kind: "prozent", value: 1000 });
    expect(row!.document.discount).toEqual({ kind: "betrag", value: 500 });
  });

  it("weist einen Rabatt über der Position oder der Summe ab, auch wenn die Summe positiv bleibt", async () => {
    const zweite = { ...line, description: "Bausatz Beta" };
    await expect(festschreiben(direct("2037-02-01", { lines: [{ ...line, discount: { kind: "betrag", value: 5001 } }, zweite] }))).rejects.toThrow(
      "Position 1: Der Rabatt ist höher als die Position.",
    );
    await expect(festschreiben(direct("2037-02-01", { discount: { kind: "betrag", value: 5001 } }))).rejects.toThrow(
      "Der Gesamtrabatt ist höher als die Summe der Positionen.",
    );
  });

  it("weist einen Leistungszeitraum ab, der vor seinem Beginn endet", async () => {
    await expect(festschreiben(direct("2037-03-01", { serviceFrom: "2037-03-10", serviceTo: "2037-03-09" }))).rejects.toThrow(
      "Der Leistungszeitraum endet vor seinem Beginn.",
    );
  });

  it("weist Zeilenbeträge über 20 Mio. EUR ab", async () => {
    // 1 × 20.000.000,01 €; die Grenze zählt die Beträge ohne Vorzeichen
    await expect(festschreiben(direct("2037-04-01", { lines: [{ ...line, quantity: 1000, unitPrice: 2_000_000_001 }] }))).rejects.toThrow(
      /^Die Zeilenbeträge dürfen zusammen höchstens 20\.000\.000,00/,
    );
  });

  it("bestätigt nur Kunden, keine reinen Lieferanten", async () => {
    await expect(festschreiben({ ...direct("2037-05-01"), contactId: supplierId })).rejects.toThrow("„Belegtest Lieferant“ ist kein Kunde.");
  });

  it("nimmt ohne Angabe die Kleinunternehmerregelung der Firma", async () => {
    await sql`update company set kleinunternehmer = true where id = 1`;
    try {
      const { confirmation } = await festschreiben(direct("2037-06-01", { lines: [{ ...line, taxRate: 0 }] }));
      const [row] = await sql`select document ->> 'taxTreatment' as treatment from order_confirmations where id = ${confirmation.id}`;
      expect(row!.treatment).toBe("kleinunternehmer");
      expect(confirmation.gross).toBe(confirmation.net);
    } finally {
      await sql`update company set kleinunternehmer = false where id = 1`;
    }
  });

  it("findet in der Liste nach Nummer, Kunde und Bestellnummer", async () => {
    const { createContact } = await import("../stammdaten/index.ts");
    const { CONTACT_DEFAULTS } = await import("../api/contacts-schemas.ts");
    const delta = (await createContact(actor, { ...CONTACT_DEFAULTS, name: "Belegtest Delta", strasse: "Prüfweg 5", plz: "00005", ort: "Testort" })).id;
    const byNumber = (await festschreiben(direct("2041-01-01"))).confirmation;
    const byCustomer = (await festschreiben({ ...direct("2041-01-02"), contactId: delta })).confirmation;
    const reference = { externalSource: "testshop", externalId: "SHOP-4711" };
    const byOrder = (
      await rechnungen.createOrderConfirmation(actor, rechnungen.orderConfirmationInputSchema.parse(direct("2041-01-03")), "2041-01-03", { reference })
    ).confirmation;
    const ids = async (search: string) => (await rechnungen.listOrderConfirmations({ limit: 50, offset: 0, search })).data.map((row) => row.id);
    expect(await ids("ab-2041-001")).toEqual([byNumber.id]);
    expect(await ids("belegtest delta")).toEqual([byCustomer.id]);
    expect(await ids("shop-4711")).toEqual([byOrder.id]);
    expect(await ids("gibt-es-nicht")).toEqual([]);
    // Die Liste unterscheidet mit der Zahl ohne Suche den Leerzustand von „Keine passt“
    expect(await rechnungen.orderConfirmationCount()).toBe((await rechnungen.listOrderConfirmations({ limit: 1, offset: 0 })).total);
  });

  it("nennt das PDF einer englischen Bestätigung auf Englisch", async () => {
    const english = await festschreiben(direct("2036-01-01", { language: "en" }));
    const german = await festschreiben(direct("2036-01-01"));
    expect((await rechnungen.loadOrderConfirmationPdf(english.confirmation.id))?.filename).toBe("Order-confirmation-AB-2036-001.pdf");
    expect((await rechnungen.loadOrderConfirmationPdf(german.confirmation.id))?.filename).toBe("Auftragsbestaetigung-AB-2036-002.pdf");
  });
});
