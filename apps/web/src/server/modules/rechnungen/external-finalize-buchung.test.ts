import { ACCOUNTS } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Buchung eines unbezahlten Entwurfs, den ein Token mit dem Schalter „Auch unbezahlte Entwürfe festschreiben“
 * festschreibt (#3558): regelbesteuert zu 19 %, je Kontenrahmen und Versteuerung. Bei Ist-Versteuerung entsteht die
 * Umsatzsteuer erst mit der Zahlung (§ 13 Abs. 1 Nr. 1 Buchst. b UStG): bis dahin steht sie auf „Umsatzsteuer nicht
 * fällig“ und fehlt in der Voranmeldung. Danach sind Kette und Siegel intakt.
 */

describe.skipIf(!testDatabaseUrl)("Unbezahlte Entwürfe per API festschreiben: Buchung und Prüfkette (#3558)", () => {
  let rechnungen: typeof import("./index.ts");
  let external: typeof import("./external-finalize.ts");
  let vat: typeof import("../umsatzsteuer/index.ts");
  let integrity: typeof import("../auswertungen/integrity.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const apiActor = "api:00000000-0000-0000-0000-000000000001:Abo";
  let contactId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    external = await import("./external-finalize.ts");
    vat = await import("../umsatzsteuer/index.ts");
    integrity = await import("../auswertungen/integrity.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    // Mit Siegeln und neuer Kette: Siegel früherer Fälle ohne ihre Belege wären sonst ein Befund
    await leeren(sql)`truncate seals, audit_log, audit_chain, journal_lines, journal_entries, invoice_lines, invoice_taxes, invoices, invoice_number_counters,
      contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    const contacts = await import("../stammdaten/contacts.ts");
    contactId = (
      await contacts.createContact(actor, {
        name: "Erika Mustermann",
        strasse: "Hafenstraße 5",
        plz: "20457",
        ort: "Hamburg",
        land: "DE",
        email: "erika@example.com",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      } as never)
    ).id;
  }, 30_000);

  it.each([
    ["SKR03", "soll"],
    ["SKR03", "ist"],
    ["SKR04", "soll"],
    ["SKR04", "ist"],
  ] as const)(
    "%s, %s-Versteuerung: Forderung, Erlös und Umsatzsteuer; Kette und Siegel intakt",
    async (kontenrahmen, versteuerung) => {
      await sql`update company set kontenrahmen = ${kontenrahmen}, versteuerung = ${versteuerung} where id = 1`;
      const input = rechnungen.draftSchema.parse({
        contactId,
        issueDate: "2026-09-01",
        serviceFrom: "2026-09-01",
        serviceTo: null,
        paymentTermDays: 14,
        paymentMethod: "ueberweisung",
        paidVia: null,
        paidOn: null,
        format: "zugferd",
        note: "",
        taxTreatment: "regulaer",
        priceMode: "netto",
        lines: [{ description: "Abo September 2026", quantity: 1000, unit: "Stk.", unitPrice: 10_000, taxRate: 1900 }],
      });
      const { invoice: draft } = await rechnungen.createDraftForReference(actor, input, { externalSource: "abo", externalId: "A-1" });
      const result = await external.finalizeExternalDraft(apiActor, draft.id, {
        source: "abo",
        senden: false,
        umsatzStand: kleinunternehmerStand,
        auchUnbezahlt: true,
      });
      expect(result).toMatchObject({ ok: true, finalized: true, invoice: { status: "final", net: 10_000, tax: 1_900, gross: 11_900, paidOn: null } });

      const a = ACCOUNTS[kontenrahmen];
      const steuerkonto = versteuerung === "ist" ? a.ustNichtFaellig[1900] : a.ust[1900];
      // Salden der Buchungen zur Rechnung; bei Soll steht die Steuer nach der Umbuchung im Monat der Leistung auf „fällig“
      const salden = await sql`select l.account, sum(l.debit - l.credit)::int as saldo from journal_lines l
      join journal_entries e on e.id = l.entry_id where e.source_type = 'invoice' and e.source_id = ${draft.id}
      group by l.account having sum(l.debit - l.credit) <> 0 order by l.account`;
      expect(Object.fromEntries(salden.map((z) => [z.account, z.saldo]))).toEqual({
        [a.forderungen]: 11_900,
        [a.erloese[1900]]: -10_000,
        [steuerkonto]: -1_900,
      });
      // Ist: vor dem Zahlungseingang keine Umsatzsteuer in der Voranmeldung
      expect(await vat.computeVatFigures({ year: 2026, month: 9 })).toMatchObject(
        versteuerung === "soll" ? { kz81: 10_000, tax81: 1_900 } : { kz81: 0, tax81: 0 },
      );

      const report = await integrity.checkIntegrity();
      expect([...report.problems, ...report.triggerHints]).toEqual([]);
      expect(report.seals).toBeGreaterThan(0);
    },
    30_000,
  );
});
