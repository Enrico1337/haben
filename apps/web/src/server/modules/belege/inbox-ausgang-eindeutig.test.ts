import { ACCOUNTS } from "@haben/core";
import { buildEInvoice } from "@haben/dokumente";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sampleDocument } from "../../../../../../packages/dokumente/src/samples.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { pdfOhneEInvoice, pdfWithXml } from "../../test-pdf.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/**
 * „Alle eindeutigen übernehmen“ unter „Zu übernehmen“ (#2628): Was eindeutig ist, bucht genau wie „Übernehmen“ im
 * unveränderten Formular, in SKR03 und SKR04, Ist und Soll, regulär und als Kleinunternehmer. Was nicht eindeutig ist oder
 * beim Buchen scheitert, bleibt mit Grund offen, ohne die übrigen aufzuhalten. Die Entscheidung selbst prüft
 * fremdrechnung-eindeutig.test.ts ohne Datenbank.
 */
describe.skipIf(!testDatabaseUrl)("Alle eindeutigen Ausgangsrechnungen übernehmen (Postgres)", () => {
  let belege: typeof import("./index.ts");
  let foreign: typeof import("../rechnungen/fremdrechnung.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    belege = await import("./index.ts");
    foreign = await import("../rechnungen/fremdrechnung.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Erfundene Firma wie in sampleSeller (dieselbe USt-IdNr., sonst warnte der Vorschlag) und der Sammelkontakt des Shops */
  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", kleinunternehmer = false) {
    await leeren(sql)`truncate inbox_outgoing, documents, write_offs, allocations, journal_lines, journal_entries, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, skonto, kleinunternehmer)
      values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', 'rechnung@mustermann.example', '+49 30 1234567', '13/345/67890',
              'DE123456789', 'BE', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen}, 14, '[]'::jsonb, ${kleinunternehmer})`;
    return kunde("Webshop-Kunden");
  }

  async function kunde(name: string) {
    const { id } = await contacts.createContact(actor, {
      kundennummer: "",
      name,
      strasse: "Hafenweg 3",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    return id;
  }

  const webshop = { name: "Webshop-Kunden", strasse: "Hafenweg 3", plz: "20457", ort: "Hamburg", land: "DE" };

  /** ZUGFeRD aus dem Shop: eine Bestellung zu 25,13 € netto, 19 % USt 4,77 € (25,13 × 0,19 = 4,7747), brutto 29,90 € */
  const bestellung = (number: string) =>
    buildEInvoice(
      sampleDocument({
        number,
        buyer: webshop,
        lines: [{ description: "Bestellung", quantity: 1000, unit: "Stk.", unitPrice: 2_513, taxRate: 1900 } as const],
      }),
    ).then((r) => r.pdf);

  /** Wie POST /rechnungen/extern; ohne Angaben gilt allein die Datei */
  const einliefern = async (bytes: Uint8Array, filename: string, angaben: Record<string, unknown> | null = null) =>
    (await belege.einliefernAusgang("api:test:Webshop", { bytes, filename }, { tokenName: "Webshop", angaben })).row.id;

  const salden = async () =>
    Object.fromEntries(
      (await sql`select account, sum(debit - credit)::int as saldo from journal_lines group by account having sum(debit - credit) <> 0`).map((r) => [
        r.account,
        r.saldo,
      ]),
    );

  /** Was an einer übernommenen Rechnung zählt, ohne die Kennungen, die je Lauf neu entstehen */
  const rechnungen = async () =>
    (
      await sql`select number, status, issue_date::text, due_date::text, service_date::text, tax_treatment, net, tax, gross, external_source,
                       payment_reference, pdf_sha256 from invoices order by number`
    ).map((r) => ({ ...r }));

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)(
    "%s, %s: bucht genau wie „Übernehmen“ im unveränderten Formular",
    async (kontenrahmen, versteuerung) => {
      const pdf = await bestellung("SHOP-1042");

      // Vergleich: über das Formular, mit dem Vorschlag, wie er dasteht
      let kundeId = await firma(kontenrahmen, versteuerung);
      let eintrag = await einliefern(pdf, "SHOP-1042.pdf");
      const datei = { bytes: pdf, filename: "SHOP-1042.pdf", mimeType: "application/pdf" };
      const vorschlag = await foreign.foreignInvoiceProposal(datei);
      expect(vorschlag.contactId).toBe(kundeId);
      await foreign.adoptForeignInvoiceFile(actor, { ...vorschlag, contactId: kundeId }, datei, kleinunternehmerStand, (tx, id) =>
        belege.markOutgoingAdopted(actor, eintrag, id, tx),
      );
      const perFormular = { salden: await salden(), rechnungen: await rechnungen() };

      kundeId = await firma(kontenrahmen, versteuerung);
      eintrag = await einliefern(pdf, "SHOP-1042.pdf");
      expect(await belege.eindeutigePruefen([eintrag])).toEqual([
        { id: eintrag, eindeutig: true, nummer: "SHOP-1042", kunde: "Webshop-Kunden", steuer: "19 % USt", brutto: 2_990 },
      ]);
      const [ergebnis] = await belege.eindeutigeUebernehmen(actor, [eintrag], kleinunternehmerStand);
      expect(ergebnis).toMatchObject({ id: eintrag, nummer: "SHOP-1042", invoiceId: expect.any(String) });

      expect({ salden: await salden(), rechnungen: await rechnungen() }).toEqual(perFormular);
      const a = ACCOUNTS[kontenrahmen];
      expect(perFormular.salden).toEqual({
        [a.forderungen]: 2_990,
        [a.erloese[1900]]: -2_513,
        [versteuerung === "ist" ? a.ustNichtFaellig[1900] : a.ust[1900]]: -477,
      });
      // Verwendungszweck aus der E-Rechnung (BT-83) für den Bankabgleich (#2554)
      expect(perFormular.rechnungen).toMatchObject([{ number: "SHOP-1042", status: "final", tax_treatment: "regulaer", payment_reference: "SHOP-1042" }]);
      expect(await sql`select status, invoice_id from inbox_outgoing`).toEqual([
        { status: "uebernommen", invoice_id: (ergebnis as { invoiceId: string }).invoiceId },
      ]);
    },
    60_000,
  );

  it("SKR04, Ist, 19 % und 7 % auf einer Rechnung: regulär, je Satz gebucht", async () => {
    await firma("SKR04", "ist");
    // 100,00 € zu 19 % (19,00 €) und 50,00 € zu 7 % (3,50 €), brutto 172,50 €
    const lines = [
      { description: "Kurs", quantity: 1000, unit: "Stk.", unitPrice: 10_000, taxRate: 1900 } as const,
      { description: "Buch", quantity: 1000, unit: "Stk.", unitPrice: 5_000, taxRate: 700 } as const,
    ];
    const pdf = (await buildEInvoice(sampleDocument({ number: "SHOP-2001", buyer: webshop, lines }))).pdf;
    const eintrag = await einliefern(pdf, "SHOP-2001.pdf");
    expect(await belege.eindeutigePruefen([eintrag])).toMatchObject([{ eindeutig: true, steuer: "19 % und 7 % USt", brutto: 17_250 }]);
    expect(await belege.eindeutigeUebernehmen(actor, [eintrag], kleinunternehmerStand)).toMatchObject([{ invoiceId: expect.any(String) }]);
    const a = ACCOUNTS.SKR04;
    expect(await salden()).toEqual({
      [a.forderungen]: 17_250,
      [a.erloese[1900]]: -10_000,
      [a.erloese[700]]: -5_000,
      [a.ustNichtFaellig[1900]]: -1_900,
      [a.ustNichtFaellig[700]]: -350,
    });
  }, 30_000);

  it("Kleinunternehmer (SKR03, Soll): E-Rechnung mit Kategorie E nach § 19 UStG, ohne Umsatzsteuer", async () => {
    await firma("SKR03", "soll", true);
    const lines = [{ description: "Bestellung", quantity: 1000, unit: "Stk.", unitPrice: 2_990, taxRate: 0 } as const];
    const pdf = (await buildEInvoice(sampleDocument({ number: "KU-1", buyer: webshop, lines, taxTreatment: "kleinunternehmer" }))).pdf;
    const eintrag = await einliefern(pdf, "KU-1.pdf");
    expect(await belege.eindeutigePruefen([eintrag])).toMatchObject([{ eindeutig: true, steuer: "§ 19 UStG", brutto: 2_990 }]);
    expect(await belege.eindeutigeUebernehmen(actor, [eintrag], kleinunternehmerStand)).toMatchObject([{ invoiceId: expect.any(String) }]);
    expect(await sql`select tax_treatment, net, tax, gross from invoices`).toEqual([{ tax_treatment: "kleinunternehmer", net: 2_990, tax: 0, gross: 2_990 }]);
    const a = ACCOUNTS.SKR03;
    expect(await salden()).toEqual({ [a.forderungen]: 2_990, [a.erloeseSonder.kleinunternehmer]: -2_990 });
  }, 30_000);

  it("Kleinunternehmergrenze: die Rechnung mit Rückfrage bleibt offen, nichts gebucht", async () => {
    await firma("SKR03", "ist", true);
    // 120.000 € im laufenden Jahr: über der Grenze von 100.000 € (§ 19 Abs. 1 UStG), Haben fragt nach
    const lines = [{ description: "Großauftrag", quantity: 1000, unit: "Psch.", unitPrice: 12_000_000, taxRate: 0 } as const];
    const pdf = (await buildEInvoice(sampleDocument({ number: "KU-GROSS", buyer: webshop, lines, taxTreatment: "kleinunternehmer" }))).pdf;
    const eintrag = await einliefern(pdf, "KU-GROSS.pdf");
    expect(await belege.eindeutigeUebernehmen(actor, [eintrag], kleinunternehmerStand)).toEqual([
      { id: eintrag, nummer: "KU-GROSS", grund: "Haben fragt bei dieser Rechnung nach der Kleinunternehmergrenze; übernimm sie im Formular." },
    ]);
    expect(await sql`select count(*)::int as n from invoices`).toEqual([{ n: 0 }]);
    expect(await sql`select status from inbox_outgoing`).toEqual([{ status: "offen" }]);
  }, 30_000);

  it("legt den offenen Beleg derselben Datei ab (#3543)", async () => {
    await firma("SKR03", "ist");
    const pdf = await bestellung("SHOP-7");
    const { id } = await belege.uploadDocument(actor, { bytes: pdf, filename: "SHOP-7.pdf" });
    await belege.eindeutigeUebernehmen(actor, [await einliefern(pdf, "SHOP-7.pdf")], kleinunternehmerStand);
    expect(await sql`select abgelegt_grund from documents where id = ${id}`).toEqual([{ abgelegt_grund: "ausgangsrechnung" }]);
  }, 30_000);

  it("was nicht eindeutig ist oder beim Buchen scheitert, bleibt mit Grund offen; die übrigen werden übernommen", async () => {
    await firma("SKR03", "ist");
    const ohneXml = await einliefern(pdfOhneEInvoice(), "PDF-1.pdf");
    const erste = await einliefern(await bestellung("SHOP-1"), "SHOP-1.pdf");
    // Dieselbe Nummer in einer anderen Datei: schon die Rückfrage nennt sie nicht als eindeutig, beim Übernehmen gibt es sie nach der ersten schon
    const doppelt = await einliefern(
      (await buildEInvoice({ ...sampleDocument({ number: "SHOP-1", buyer: webshop }), issueDate: "2026-10-03" })).pdf,
      "SHOP-1-nochmal.pdf",
    );
    const storno = await einliefern((await buildEInvoice({ ...sampleDocument({ kind: "storno", number: "SHOP-S1", buyer: webshop }) })).pdf, "SHOP-S1.pdf");
    const zweite = await einliefern(await bestellung("SHOP-2"), "SHOP-2.pdf");
    const ids = [ohneXml, erste, doppelt, storno, zweite];

    expect(await belege.eindeutigePruefen(ids)).toEqual([
      { id: ohneXml, eindeutig: false, nummer: null, grund: "Das PDF enthält keine E-Rechnung." },
      { id: erste, eindeutig: true, nummer: "SHOP-1", kunde: "Webshop-Kunden", steuer: "19 % USt", brutto: 2_990 },
      {
        id: doppelt,
        eindeutig: false,
        nummer: "SHOP-1",
        grund: "Die Rechnungsnummer SHOP-1 tragen mehrere Rechnungen; die weiteren übernimmst du im Formular.",
      },
      { id: storno, eindeutig: false, nummer: "SHOP-S1", grund: expect.any(String) },
      { id: zweite, eindeutig: true, nummer: "SHOP-2", kunde: "Webshop-Kunden", steuer: "19 % USt", brutto: 2_990 },
    ]);
    // Prüfen bucht nichts
    expect(await sql`select count(*)::int as n from invoices`).toEqual([{ n: 0 }]);

    const ergebnis = await belege.eindeutigeUebernehmen(actor, ids, kleinunternehmerStand);
    expect(ergebnis).toEqual([
      { id: ohneXml, nummer: null, grund: "Das PDF enthält keine E-Rechnung." },
      { id: erste, nummer: "SHOP-1", invoiceId: expect.any(String) },
      { id: doppelt, nummer: "SHOP-1", grund: "Die Rechnungsnummer SHOP-1 gibt es in Haben schon." },
      { id: storno, nummer: "SHOP-S1", grund: expect.any(String) },
      { id: zweite, nummer: "SHOP-2", invoiceId: expect.any(String) },
    ]);
    expect((await sql`select number from invoices order by number`).map((r) => r.number)).toEqual(["SHOP-1", "SHOP-2"]);
    expect((await sql`select filename, status from inbox_outgoing order by filename`).map((r) => ({ ...r }))).toEqual([
      { filename: "PDF-1.pdf", status: "offen" },
      { filename: "SHOP-1-nochmal.pdf", status: "offen" },
      { filename: "SHOP-1.pdf", status: "uebernommen" },
      { filename: "SHOP-2.pdf", status: "uebernommen" },
      { filename: "SHOP-S1.pdf", status: "offen" },
    ]);
    // Zweimal 29,90 €
    expect((await salden())[ACCOUNTS.SKR03.forderungen]).toBe(5_980);

    // Ein zweiter Aufruf (zweites Fenster, wiederholte Anfrage) bucht nichts doppelt
    const nochmal = await belege.eindeutigeUebernehmen(actor, [erste, zweite], kleinunternehmerStand);
    expect(nochmal).toEqual([
      { id: erste, nummer: null, grund: "Diese Ausgangsrechnung wartet nicht mehr auf das Übernehmen." },
      { id: zweite, nummer: null, grund: "Diese Ausgangsrechnung wartet nicht mehr auf das Übernehmen." },
    ]);
    expect((await salden())[ACCOUNTS.SKR03.forderungen]).toBe(5_980);
  }, 60_000);

  it("Nummer, die es in Haben schon gibt: schon vor der Rückfrage nicht eindeutig, beim Übernehmen erneut geprüft", async () => {
    await firma("SKR03", "ist");
    const erste = await einliefern(await bestellung("SHOP-5"), "SHOP-5.pdf");
    expect(await belege.eindeutigeUebernehmen(actor, [erste], kleinunternehmerStand)).toMatchObject([{ id: erste, invoiceId: expect.any(String) }]);

    const grund = "Die Rechnungsnummer SHOP-5 gibt es in Haben schon.";
    const nochmal = await einliefern(
      (await buildEInvoice({ ...sampleDocument({ number: "SHOP-5", buyer: webshop }), issueDate: "2026-10-03" })).pdf,
      "SHOP-5-b.pdf",
    );
    expect(await belege.eindeutigePruefen([nochmal])).toEqual([{ id: nochmal, eindeutig: false, nummer: "SHOP-5", grund }]);

    // Vergeben zwischen Rückfrage und Übernehmen (etwa in einem zweiten Fenster): Das Übernehmen prüft erneut und bucht nicht
    const spaeter = await einliefern(await bestellung("SHOP-6"), "SHOP-6.pdf");
    expect(await belege.eindeutigePruefen([spaeter])).toMatchObject([{ id: spaeter, eindeutig: true }]);
    const anders = await einliefern(
      (await buildEInvoice({ ...sampleDocument({ number: "SHOP-6", buyer: webshop }), issueDate: "2026-10-03" })).pdf,
      "SHOP-6-b.pdf",
    );
    await belege.eindeutigeUebernehmen(actor, [anders], kleinunternehmerStand);
    expect(await belege.eindeutigeUebernehmen(actor, [spaeter], kleinunternehmerStand)).toEqual([
      { id: spaeter, nummer: "SHOP-6", grund: "Die Rechnungsnummer SHOP-6 gibt es in Haben schon." },
    ]);
    expect((await sql`select number from invoices order by number`).map((r) => r.number)).toEqual(["SHOP-5", "SHOP-6"]);
  }, 60_000);

  it("Rechnungsnummer mit Schrägstrich ist eindeutig und wird mit ihrer Nummer übernommen (#3491)", async () => {
    await firma("SKR03", "ist");
    const schraeg = await einliefern(await bestellung("RE-2026/0042"), "RE-2026-0042.pdf");
    const danach = await einliefern(await bestellung("SHOP-9"), "SHOP-9.pdf");

    expect(await belege.eindeutigePruefen([schraeg])).toMatchObject([{ id: schraeg, eindeutig: true, nummer: "RE-2026/0042" }]);

    const ergebnis = await belege.eindeutigeUebernehmen(actor, [schraeg, danach], kleinunternehmerStand);
    expect(ergebnis).toEqual([
      { id: schraeg, nummer: "RE-2026/0042", invoiceId: expect.any(String) },
      { id: danach, nummer: "SHOP-9", invoiceId: expect.any(String) },
    ]);
    expect((await sql`select number from invoices order by number`).map((r) => r.number)).toEqual(["RE-2026/0042", "SHOP-9"]);
  }, 30_000);

  it("E-Rechnung ohne Fälligkeit (BT-9): nur mit der Fälligkeit aus den Angaben der REST-API eindeutig", async () => {
    await firma("SKR03", "ist");
    // Im Shop schon bezahlt (PayPal): Die E-Rechnung nennt keine Fälligkeit, der Vorschlag nähme 14 Tage an
    const doc = { ...sampleDocument({ number: "SHOP-PP1", buyer: webshop }), paidPayment: { paidVia: "PayPal", paidOn: "2026-10-01" } };
    const pdf = (await buildEInvoice(doc)).pdf;
    const ohneAngaben = await einliefern(pdf, "SHOP-PP1.pdf");
    expect(await belege.eindeutigePruefen([ohneAngaben])).toEqual([
      { id: ohneAngaben, eindeutig: false, nummer: "SHOP-PP1", grund: "Die Rechnung nennt kein Fälligkeitsdatum." },
    ]);

    await sql`delete from inbox_outgoing`;
    const mitAngaben = await einliefern(pdf, "SHOP-PP1.pdf", { dueDate: "2026-10-30" });
    expect(await belege.eindeutigeUebernehmen(actor, [mitAngaben], kleinunternehmerStand)).toMatchObject([{ id: mitAngaben, invoiceId: expect.any(String) }]);
    expect(await sql`select number, due_date::text from invoices`).toEqual([{ number: "SHOP-PP1", due_date: "2026-10-30" }]);
  }, 30_000);

  it("E-Rechnung ohne Leistungsdatum (BT-72, BG-14): nur mit dem Leistungszeitraum aus den Angaben der REST-API eindeutig", async () => {
    await firma("SKR04", "soll");
    // Ohne Datum gälte bei Soll das Rechnungsdatum (02.10.2026) als Monat der Steuer, auch wenn die Leistung im September lag
    // Haben selbst schreibt immer ein Datum (BT-72, sonst das Rechnungsdatum); ein Shop lässt es oft weg
    const { xml } = await buildEInvoice(sampleDocument({ number: "SHOP-LZ1", buyer: webshop }));
    const ohneDatum = xml
      .replace(/<ram:BillingSpecifiedPeriod>[\s\S]*?<\/ram:BillingSpecifiedPeriod>/, "")
      .replace(/<ram:ActualDeliverySupplyChainEvent>[\s\S]*?<\/ram:ActualDeliverySupplyChainEvent>/, "");
    expect(ohneDatum).not.toMatch(/BillingSpecifiedPeriod|ActualDeliverySupplyChainEvent/);
    const pdf = pdfWithXml(ohneDatum);
    const ohneAngaben = await einliefern(pdf, "SHOP-LZ1.pdf");
    expect(await belege.eindeutigePruefen([ohneAngaben])).toEqual([
      { id: ohneAngaben, eindeutig: false, nummer: "SHOP-LZ1", grund: "Die Rechnung nennt kein Leistungsdatum und keinen Leistungszeitraum." },
    ]);

    await sql`delete from inbox_outgoing`;
    const mitAngaben = await einliefern(pdf, "SHOP-LZ1.pdf", { serviceFrom: "2026-09-01", serviceTo: "2026-09-30" });
    expect(await belege.eindeutigeUebernehmen(actor, [mitAngaben], kleinunternehmerStand)).toMatchObject([{ id: mitAngaben, invoiceId: expect.any(String) }]);
    expect(await sql`select number, service_date::text from invoices`).toEqual([{ number: "SHOP-LZ1", service_date: "2026-09-30" }]);
  }, 30_000);

  it("zwei Kontakte mit dem Namen von der Rechnung: kein eindeutiger Kunde, außer die Angaben der REST-API nennen ihn", async () => {
    const webshopId = await firma("SKR03", "ist");
    await kunde("Webshop-Kunden");
    const pdf = await bestellung("SHOP-7");
    const ohneAngaben = await einliefern(pdf, "SHOP-7.pdf");
    expect(await belege.eindeutigePruefen([ohneAngaben])).toEqual([
      { id: ohneAngaben, eindeutig: false, nummer: "SHOP-7", grund: "Zu „Webshop-Kunden“ gibt es keinen eindeutigen Kunden." },
    ]);

    await sql`delete from inbox_outgoing`;
    const mitAngaben = await einliefern(pdf, "SHOP-7.pdf", { contactId: webshopId });
    expect(await belege.eindeutigePruefen([mitAngaben])).toMatchObject([{ id: mitAngaben, eindeutig: true, kunde: "Webshop-Kunden" }]);
  }, 30_000);

  // Das Formular bietet archivierte Kontakte nicht an (listContactChoices): Das Feld „Kunde“ bliebe leer, der Mensch wählt
  it("Kunde nur als archivierter Kontakt, über den Namen oder die Angaben der REST-API: nicht eindeutig, nichts gebucht", async () => {
    const webshopId = await firma("SKR03", "ist");
    await contacts.setContactArchived(actor, webshopId, true);
    const pdf = await bestellung("SHOP-ARCH");
    const grund = "Der Kunde „Webshop-Kunden“ ist archiviert; wähle den Kunden im Formular.";
    const ueberName = await einliefern(pdf, "SHOP-ARCH.pdf");
    expect(await belege.eindeutigePruefen([ueberName])).toEqual([{ id: ueberName, eindeutig: false, nummer: "SHOP-ARCH", grund }]);

    await sql`delete from inbox_outgoing`;
    const ueberAngaben = await einliefern(pdf, "SHOP-ARCH.pdf", { contactId: webshopId });
    expect(await belege.eindeutigeUebernehmen(actor, [ueberAngaben], kleinunternehmerStand)).toEqual([{ id: ueberAngaben, nummer: "SHOP-ARCH", grund }]);
    expect(await sql`select count(*)::int as n from invoices`).toEqual([{ n: 0 }]);
  }, 30_000);
});
