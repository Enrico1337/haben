import { writeFileSync } from "node:fs";
import { parseDatevBuchungsstapel } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { EricGeprueftClient } from "../../test-eric.ts";
import { dkbCsv } from "../bank/test-kontoauszug.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import golden from "./euer-ohne-betriebe.json" with { type: "json" };

/*
 * Ohne eingeschaltete Betriebe bleibt die Anlage EÜR, wie sie ist (#484, Stufe 3). Ein Einzelunternehmen mit Kostenstellen ohne
 * Betriebe, Anlagen (linear, GWG, Sammelposten, Kfz mit Privatnutzung, Maschine mit IAB), Tagespauschale, Jahrespauschale, Fahrt, Verpflegung und Entfernungspauschale und
 * Zahlungen ans Finanzamt (Vorauszahlungen, eine im Januar nach der Zehn-Tage-Regel, Abschlusszahlung des Vorjahres) läuft für SKR03 mit
 * Soll und SKR04 mit Ist durch. Festgehalten sind die Werte der Anlage EÜR (`euerYear`), das XML, die Werte einer Testübermittlung
 * (so, wie `annual_submissions.figures` sie speichert) und der DATEV-Stapel des Jahres.
 *
 * Die Datei `euer-ohne-betriebe.json` ist ein festes Ergebnis, keine Vorlage: Sie ist auf `upstream/main` 31d8c184d entstanden, vor
 * der ersten Änderung von Stufe 3, und ändert sich in keinem Pull Request von Stufe 3. Bewusst ändert sie sich nur, wenn sich
 * die Anlage EÜR selbst ändert: dann mit `GOLDEN_SCHREIBEN=1 bun --bun vitest run <diese Datei>` neu schreiben, mit
 * `bun --bun biome format --write` formatieren und den Diff Zeile für Zeile prüfen.
 */

const schreiben = process.env.GOLDEN_SCHREIBEN === "1";
const neu: Record<string, unknown> = {};

const ohneIds = (wert: unknown) => JSON.parse(JSON.stringify(wert).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>"));

const TODAY = "2026-10-02";

describe.skipIf(!testDatabaseUrl)("Anlage EÜR ohne Betriebe: feste Werte (Postgres, #484)", () => {
  let annual: typeof import("./annual.ts");
  let assets: typeof import("../buchhaltung/assets.ts");
  let iab: typeof import("../buchhaltung/iab.ts");
  let pauschalen: typeof import("../buchhaltung/pauschalen.ts");
  let bank: typeof import("../bank/index.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let documents: typeof import("../belege/documents.ts");
  let datev: typeof import("../auswertungen/datev-export.ts");
  let kostenstellen: typeof import("../kostenstellen/index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let crypto: typeof import("../../crypto.ts");
  let sql: postgres.Sql;
  const actor = "euer-ohne-betriebe";
  let lauf = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    annual = await import("./annual.ts");
    assets = await import("../buchhaltung/assets.ts");
    iab = await import("../buchhaltung/iab.ts");
    pauschalen = await import("../buchhaltung/pauschalen.ts");
    bank = await import("../bank/index.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    documents = await import("../belege/documents.ts");
    datev = await import("../auswertungen/datev-export.ts");
    kostenstellen = await import("../kostenstellen/index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    crypto = await import("../../crypto.ts");
  }, 60_000);

  afterAll(async () => {
    if (schreiben) writeFileSync(new URL("./euer-ohne-betriebe.json", import.meta.url), `${JSON.stringify(neu, null, 2)}\n`);
    await sql?.end();
  });

  async function reset(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(
      sql,
    )`truncate annual_submissions, year_closings, vat_return_filings, vat_return_submissions, vat_returns, vat_frequencies, vat_extensions, write_offs,
      allocations, bank_transactions, bank_imports, bank_accounts, external_imports, journal_lines, journal_entries, document_amounts, document_splits,
      documents, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, cost_centers, betriebe, asset_depreciations, assets,
      iab_zuordnungen, iab_abzuege, elster_certificates, pauschalen, company cascade`;
    await sql`insert into company (id, name, rechtsform, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   einkunftsart, taetigkeit, kleinunternehmer, datev_berater_nr, datev_mandant_nr)
      values (1, 'Testfirma', 'einzelunternehmen', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen}, 'selbstaendig', 'Softwareentwicklung', false, '29098', '55003')`;
    await sql`insert into elster_certificates (filename, ciphertext) values ('test.pfx', ${crypto.encrypt(new Uint8Array([1, 2, 3]))})`;
    lauf = 0;
  }

  async function beleg(kost1Id: string, datum: string, category: "telefon" | "buero" | "software", payment: "bank" | "privat", net: number) {
    lauf++;
    const { id } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, lauf]), filename: `beleg-${lauf}.jpg` });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Telekom",
        supplierUstId: "",
        invoiceNumber: `B-${lauf}`,
        documentDate: datum,
        dueDate: null,
        category,
        payment,
        note: "",
        amounts: [{ taxRate: 1900, net, tax: Math.round(net * 0.19) }],
        positions: [{ category, taxRate: 1900, net, kost1Id }],
      } as never),
    );
    await documents.bookDocument(actor, id);
    return id;
  }

  /** Eine abgegebene (vermerkte) Voranmeldung, damit Zahlungen ihrem Zeitraum zugeordnet sind */
  async function vermerkt(year: number, month: number, kz83: number) {
    return sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'test', true)`;
      const [r] = await tx<{ id: string }[]>`insert into vat_returns (year, month, status, source, kz83, kz39, sent_at, berichtigt)
        values (${year}, ${month}, 'sent', 'berechnet', ${kz83}, 0, now() + make_interval(secs => ${++lauf}), false) returning id`;
      return r!.id;
    });
  }

  async function umsatz(datum: string, partei: string, zweck: string, betrag: number) {
    const [tag, monat, jahr] = datum.split(".");
    const text = (Math.abs(betrag) / 100).toFixed(2).replace(".", ",");
    await bank.importStatement(actor, dkbCsv([[datum, partei, zweck, `${betrag < 0 ? "-" : ""}${text}`]]), null);
    return (await sql`select id from bank_transactions where purpose = ${zweck} and booking_date = ${`20${jahr}-${monat}-${tag}`}`)[0]!.id as string;
  }

  /** Das Szenario: alles aus 2025, die Zahlungen ans Finanzamt reichen bis in den Januar 2026 */
  async function szenario(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await reset(kontenrahmen, versteuerung);
    const a = await kostenstellen.createCostCenter(actor, { dimension: "kost1", code: "PROJEKT_A", name: "A" });
    const b = await kostenstellen.createCostCenter(actor, { dimension: "kost1", code: "PROJEKT_B", name: "B" });
    const kontakt = await contacts.createContact(actor, {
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
    const draft = await invoices.createDraft(actor, {
      contactId: kontakt.id,
      issueDate: "2025-09-05",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [
        { description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: 300_000, taxRate: 1900, kost1Id: a },
        { description: "Einrichtung", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 1900, kost1Id: b },
      ],
    } as never);
    const rechnung = await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    const telefon = await beleg(a, "2025-09-27", "telefon", "bank", 3_857);
    await beleg(b, "2025-08-15", "buero", "privat", 1_000);

    await bank.allocate(actor, {
      kind: "invoice",
      transactionId: await umsatz("01.10.25", "Nordwerk Software GmbH", `RE ${rechnung.number}`, 476_000),
      invoiceId: rechnung.id,
      amount: 476_000,
    });
    await bank.allocate(actor, { kind: "document", transactionId: await umsatz("29.09.25", "Telekom", "MF B-1", -4_590), documentId: telefon, amount: -4_590 });
    await bank.allocate(actor, { kind: "gebuehren", transactionId: await umsatz("30.09.25", "DKB", "Kontoführung", -990), amount: -990 });
    await bank.allocate(actor, { kind: "privat", transactionId: await umsatz("24.09.25", "Eigene Überweisung", "Privat", -300_000), amount: -300_000 });

    // Zahlungen ans Finanzamt: Abschluss 2024 im März, Vorauszahlung ohne Bezug, November im Dezember, Dezember am 8. Januar 2026
    await bank.allocate(actor, {
      kind: "steuer",
      transactionId: await umsatz("10.03.25", "Finanzamt Regensburg", "USt 2024", -35_000),
      amount: -35_000,
      steuer: { art: "ust", jahr: 2024, posten: "steuer" },
    } as never);
    await bank.allocate(actor, {
      kind: "ustVorauszahlung",
      transactionId: await umsatz("10.09.25", "Finanzamt Regensburg", "USt 08/2025", -50_000),
      amount: -50_000,
    });
    const november = await vermerkt(2025, 11, 19_000);
    await bank.allocate(actor, {
      kind: "ustva",
      transactionId: await umsatz("12.12.25", "Finanzamt Regensburg", "USt 11/2025", -19_000),
      vatReturnId: november,
      amount: -19_000,
    });
    const dezember = await vermerkt(2025, 12, 23_000);
    await bank.allocate(actor, {
      kind: "ustva",
      transactionId: await umsatz("08.01.26", "Finanzamt Regensburg", "USt 12/2025", -23_000),
      vatReturnId: dezember,
      amount: -23_000,
    });

    // Anlagen: Kfz mit Privatnutzung, linear, GWG, Sammelposten, Maschine mit IAB
    await assets.createAsset(actor, {
      name: "Tesla Model Y",
      kind: "kfz",
      method: "linear",
      acquisitionDate: "2024-01-10",
      cost: 3_600_000,
      usefulLifeMonths: 72,
      openingDate: "2025-01-01",
      openingBookValue: 3_000_000,
      disposalDate: null,
      note: "",
      privateUse: { listPrice: 5_890_000, drive: "elektro", rate: 25, vat: true },
    });
    const anlage = { kind: "sonstiges", openingDate: null, openingBookValue: null, disposalDate: null, note: "" } as const;
    await assets.createAsset(actor, {
      ...anlage,
      name: "Kamera",
      method: "linear",
      acquisitionDate: "2025-03-10",
      cost: 240_000,
      usefulLifeMonths: 48,
    } as never);
    await assets.createAsset(actor, {
      ...anlage,
      kind: "edv",
      name: "Monitor",
      method: "gwg",
      acquisitionDate: "2025-04-02",
      cost: 50_000,
      usefulLifeMonths: null,
    } as never);
    await assets.createAsset(actor, {
      ...anlage,
      name: "Regal",
      method: "sammelposten",
      acquisitionDate: "2025-05-02",
      cost: 60_000,
      usefulLifeMonths: null,
    } as never);
    const abzug = await iab.iabErfassen(actor, { jahr: 2024, betrag: 100_000, art: "altbestand" });
    const maschine = await assets.createAsset(actor, {
      ...anlage,
      name: "Maschine",
      method: "linear",
      acquisitionDate: "2025-02-01",
      cost: 1_200_000,
      usefulLifeMonths: 120,
    } as never);
    await iab.iabZuordnen(actor, maschine.id, { iabId: abzug.id, hinzurechnung: 100_000, herabsetzung: 100_000, nutzungBestaetigt: true });
    await assets.bookDepreciation(actor, 2025, TODAY);

    // Jahrespauschale Arbeitszimmer ab Juli, Tagespauschale im März und im September (September entfällt)
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2025, monate: [7, 8, 9, 10, 11, 12] }, TODAY);
    await pauschalen.createPauschale(actor, { art: "homeoffice", month: "2025-03", tage: 10 }, TODAY);
    await pauschalen.createPauschale(actor, { art: "homeoffice", month: "2025-09", tage: 12 }, TODAY);
    // Fahrt, Verpflegung und Entfernungspauschale: Alle Arten laufen durch dieselbe Buchung (postEntry)
    await pauschalen.createPauschale(
      actor,
      { art: "fahrt", date: "2025-06-12", description: "Kunde Hamburg", km: 123, fahrzeug: "pkw", hinUndZurueck: true },
      TODAY,
    );
    await pauschalen.createPauschale(actor, { art: "verpflegung", date: "2025-06-12", description: "Kunde Hamburg", tag: "eintaegig" }, TODAY);
    await pauschalen.createPauschale(actor, { art: "entfernung", month: "2025-10", tage: 15, km: 12, betriebsstaette: "Praxisraum" }, TODAY);

    const euer = await annual.euerYear(2025);
    const company = await stammdaten.loadCompany();
    const { xml } = await annual.annualXml("euer", 2025, { company, data: euer }, true, "00000");
    // Eine Testübermittlung speichert die Werte wie jede Abgabe; der Fake-Client sendet nichts
    const client = new EricGeprueftClient();
    await annual.submitAnnual(actor, "euer", 2025, client, { kind: "test", pin: "1234", today: TODAY });
    const [gespeichert] = await sql`select figures from annual_submissions where kind = 'test'`;
    return {
      euer: ohneIds(euer),
      xml,
      figures: ohneIds(gespeichert!.figures),
      // Die Reihenfolge der Sätze desselben Tages ist nicht fest; verglichen wird als Menge
      stapel: parseDatevBuchungsstapel((await datev.datevExport(2025)).bytes)
        .bookings.map((x) => JSON.stringify(x.raw))
        .sort()
        .map((x) => JSON.parse(x)),
    };
  }

  it.each([
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)(
    "%s, %s: euerYear, XML, gespeicherte Werte und DATEV-Stapel sind die festen Werte",
    async (kr, versteuerung) => {
      const ergebnis = await szenario(kr, versteuerung);
      const erwartet = { euer: ergebnis.euer, xml: ergebnis.xml, figures: ergebnis.figures, stapel: ergebnis.stapel };
      if (schreiben) {
        neu[`${kr} ${versteuerung}`] = erwartet;
        return;
      }
      // Ohne Zahlen wäre die Gleichheit leer
      expect(ergebnis.euer.figures.gezahlteUst).toBeGreaterThan(0);
      expect(ergebnis.euer.anlagen.length).toBeGreaterThanOrEqual(3);
      expect([ergebnis.euer.figures.gwg, ergebnis.euer.figures.sammelposten, ergebnis.euer.figures.iabHerabsetzung].every((w) => w! > 0)).toBe(true);
      expect(ergebnis.euer.jahrespauschale).toBeGreaterThan(0);
      expect(ergebnis.figures).toHaveProperty("ustVorauszahlungZehnTage");
      expect(ergebnis.stapel.length).toBeGreaterThan(0);
      expect(erwartet).toEqual(golden[`${kr} ${versteuerung}` as keyof typeof golden]);
    },
    120_000,
  );
});
