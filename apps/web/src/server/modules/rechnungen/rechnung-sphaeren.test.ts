import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import type { DraftInput } from "./draft-schema.ts";

/* Sphäre beim Festschreiben von Rechnungen (#3325), unabhängig davon, welche Buchung die Erlöse trägt */
describe.skipIf(!testDatabaseUrl)("Sphäre beim Festschreiben von Rechnungen (Postgres, #3325)", () => {
  let sql: postgres.Sql;
  let invoices: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let contactId: string;
  const actor = "rechnung-sphaeren";

  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("./index.ts");
    bank = await import("../bank/index.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate seals, audit_log, company, invoice_settlements, invoices, invoice_number_counters, contacts, journal_entries, cash_entries, cost_centers cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, bundesland, iban, kontenrahmen, versteuerung, rechtsform, sphaeren)
      values (1, 'Nordlicht gGmbH', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '0941 1', '198/113/10010',
      'BY', 'DE89370400440532013000', 'SKR03', 'soll', 'gmbh', true)`;
    const { createContact } = await import("../stammdaten/index.ts");
    const kontakt = { kundennummer: "", name: "Nordwerk Software GmbH", strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg", land: "DE" };
    contactId = (await createContact(actor, { ...kontakt, email: "rechnung@nordwerk.example", ustId: "", iban: "", leitwegId: "", defaultFormat: null })).id;
  });

  const zeile = (unitPrice: number, extra: Record<string, unknown> = {}) => ({
    description: "Leistung",
    quantity: 1000,
    unit: "Psch.",
    unitPrice,
    taxRate: 1900,
    ...extra,
  });
  const eingabe = (extra: Record<string, unknown>) =>
    ({
      contactId,
      issueDate: "2026-10-05",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [zeile(250_00)],
      ...extra,
    }) as unknown as DraftInput;
  const fest = async (extra: Record<string, unknown>, art?: { kind: "korrektur"; correctsId: string }) => {
    const entwurf = await invoices.createDraft(actor, eingabe(extra), ...(art ? [art] : []));
    return invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand);
  };
  const stelle = async (code: string, sphaere: "ideell" | "zweckbetrieb" | null) =>
    (await import("../kostenstellen/index.ts")).createCostCenter(actor, { dimension: "kost1", code, name: code, sphaere });
  async function ertraege() {
    const { sphaerenBericht } = await import("../auswertungen/index.ts");
    const bericht = await sphaerenBericht({ von: "2026-01-01", bis: "2026-12-31", seite: 1 });
    return Object.fromEntries(bericht!.gruppen.filter((g) => g.ertrag !== 0).map((g) => [g.gruppe, g.ertrag]));
  }
  async function anzahlung(netto: number) {
    const rechnung = await fest({ variant: "abschlag", advanceType: "anzahlung", issueDate: "2026-10-01", lines: [zeile(netto)] });
    await bank.createCashInvoiceEntry(actor, { invoiceId: rechnung.id, date: "2026-10-03", amount: rechnung.gross }, "2026-12-01");
    return rechnung.id;
  }
  const schluss = (deducts: string, ...lines: unknown[]) =>
    fest({ variant: "schluss", deducts: [deducts], issueDate: "2026-11-10", serviceFrom: "2026-11-10", lines });

  it.each([
    ["SKR03", "ist"],
    ["SKR03", "soll"],
    ["SKR04", "ist"],
    ["SKR04", "soll"],
  ])("%s, %s: prüft mit und ohne Leistungsdatum und bucht mit Sphäre", async (kontenrahmen, versteuerung) => {
    await sql`update company set kontenrahmen = ${kontenrahmen}, versteuerung = ${versteuerung}`;
    const kost1Id = await stelle("1", "ideell");
    for (const serviceFrom of [null, "2026-10-05"]) {
      await expect(fest({ serviceFrom })).rejects.toThrow("Position 1 ohne Sphäre");
      expect(await sql`select id from journal_entries`).toEqual([]);
    }
    for (const serviceFrom of [null, "2026-10-05"]) await fest({ serviceFrom, lines: [zeile(250_00, { kost1Id })] });
    expect(await ertraege()).toEqual({ ideell: 500_00 });
  });

  it("nennt schon im Entwurf alle Positionen mit ihrer Nummer auf dem Blatt", async () => {
    const mit = await stelle("1", "ideell");
    const ohne = await stelle("ALT", null);
    const lines = [
      zeile(100_00, { heading: "Kurse", kost1Id: mit }),
      zeile(100_00, { subtotalAfter: true, kost1Id: ohne }),
      zeile(0),
      zeile(100_00, { heading: "Material" }),
    ];
    const entwurf = await invoices.createDraft(actor, eingabe({ groupedNumbering: true, lines }));
    const { finalizeIssues } = await import("./invoice-finalize.ts");
    expect(await finalizeIssues(entwurf.id)).toEqual([expect.stringContaining("Position 1.2 (KOST1 „ALT“) und Position 3.1 ohne Sphäre")]);
  });

  it("Schlussrechnung: prüft die Leistung, auch voll gedeckt, aber nicht den Abzug", async () => {
    const kost1Id = await stelle("1", "ideell");
    const voll = await anzahlung(300_00);
    await expect(schluss(voll, zeile(300_00))).rejects.toThrow("Position 1 ohne Sphäre");
    await schluss(voll, zeile(300_00, { kost1Id }));
    expect(await ertraege()).toEqual({ ideell: 300_00 });
    // Die Anzahlung zu 19 %, die Leistung zu 7 %: Der Abzug bucht ohne Kostenstelle und gleicht sich aus
    await schluss(await anzahlung(100_00), zeile(500_00, { taxRate: 700, kost1Id }));
    expect(await ertraege()).toEqual({ ideell: 800_00 });
  });

  it.each([null, "2026-10-05"])("Korrektur folgt der ursprünglichen Rechnung (Leistungsdatum %s)", async (serviceFrom) => {
    const kost1Id = await stelle("1", "ideell");
    await sql`update company set sphaeren = false`;
    const alt = await fest({ serviceFrom, lines: [zeile(1000_00)] });
    await sql`update company set sphaeren = true`;
    const nachlass = (correctsId: string, extra = {}) =>
      fest({ issueDate: "2026-11-02", serviceFrom, lines: [zeile(-200_00, extra)] }, { kind: "korrektur", correctsId });
    await nachlass(alt.id);
    expect(await ertraege()).toEqual({ ohneZuordnung: 800_00 });
    const neu = await fest({ serviceFrom, lines: [zeile(1000_00, { kost1Id })] });
    await expect(nachlass(neu.id)).rejects.toThrow("Position 1 ohne Sphäre");
    await nachlass(neu.id, { kost1Id });
    expect(await ertraege()).toEqual({ ohneZuordnung: 800_00, ideell: 800_00 });
  });

  it("storniert eine alte Rechnung ohne Sphäre", async () => {
    await sql`update company set sphaeren = false`;
    const alt = await fest({ serviceFrom: "2026-10-05" });
    await sql`update company set sphaeren = true`;
    await invoices.cancelInvoice(actor, alt.id, "2026-10-06");
    expect(await ertraege()).toEqual({});
  });

  it("REST: nennt fehlende Sphären in issues", async () => {
    const { finalizeExternalDraft } = await import("./external-finalize.ts");
    const { draftSchema } = await import("./draft-schema.ts");
    const input = draftSchema.parse(eingabe({ paymentTermDays: 0, paymentMethod: "bereits_bezahlt", paidVia: "Shop", paidOn: "2026-10-05" }));
    const { invoice } = await invoices.createDraftForReference(actor, input, { externalSource: "shop", externalId: "1" });
    const antwort = await finalizeExternalDraft(actor, invoice.id, { source: "shop", senden: false, umsatzStand: kleinunternehmerStand });
    expect(antwort).toMatchObject({ issues: [expect.stringContaining("Position 1 ohne Sphäre")] });
  });

  it("Minusposition ohne Umsatzsteuer: sagt, wie sich verschiedene Sphären abrechnen lassen", async () => {
    const zweck = await stelle("3", "zweckbetrieb");
    const ideell = await stelle("1", "ideell");
    const rechnung = (kost1Id: string) =>
      fest({ taxTreatment: "nicht_steuerbar", lines: [zeile(1000_00, { taxRate: 0, kost1Id: zweck }), zeile(-100_00, { taxRate: 0, kost1Id })] });
    await expect(rechnung(ideell)).rejects.toThrow("dieselbe Kostenstelle oder erfasse sie in getrennten Belegen");
    await rechnung(zweck);
  });
});
