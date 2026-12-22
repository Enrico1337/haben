import { createHash } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const actor = "test-user";
const pdf = new TextEncoder().encode("%PDF-1.4\n% Originalrechnung\n%%EOF\n");
const pdfSha256 = createHash("sha256").update(pdf).digest("hex");
const adresse = { name: " beispielkunde ", street: "Originalstraße 2", zip: " 20457 ", city: " hamburg ", countryCode: "DE" };
const nummer = "RE-1";

describe.skipIf(!testDatabaseUrl)("Kontakte bei der Übernahme offener Rechnungen (Postgres)", () => {
  let sql: postgres.Sql;
  let takeOverAll: typeof import("./legacy-open.ts").takeOverAll;
  let datenimport: typeof import("../datenimport/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    ({ takeOverAll } = await import("./legacy-open.ts"));
    datenimport = await import("../datenimport/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, invoice_lines, invoices, external_imports,
      lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', 'ist', 'SKR03')`;
  });

  function rechnung(number: string) {
    return {
      kind: "invoice",
      type: "invoice",
      direction: "einnahme",
      externalId: number,
      number,
      date: "2026-09-20",
      dueDate: "2026-10-04",
      contactId: null,
      contactName: "Beispielkunde",
      currency: "EUR",
      net: 10_000,
      tax: 1_900,
      gross: 11_900,
      taxes: [{ rate: 1900, net: 10_000, tax: 1_900 }],
      taxType: "net",
      status: "open",
      payment: null,
      pdfSha256,
    };
  }

  async function importieren(entries: unknown[], kontenrahmen = "SKR03") {
    const paket = datenimport.externalImportSchema.parse({ version: 2, source: "Beispielprogramm", kontenrahmen, entries });
    await datenimport.runExternalImport(actor, paket, async () => pdf);
  }

  it("verknüpft bei der Sammelübernahme drei Rechnungen ohne Kontakt-ID mit demselben neuen Kunden", async () => {
    const nummern = ["RE-1", "RE-2", "RE-3"];
    await importieren(nummern.map(rechnung));

    const ergebnisse = await takeOverAll(actor);
    expect(ergebnisse).toHaveLength(3);
    expect(ergebnisse).toEqual(expect.arrayContaining(nummern.map((number) => ({ number }))));
    const [kunde] = await sql`select id from contacts where name = 'Beispielkunde'`;
    expect(await sql`select name from contacts`).toEqual([{ name: "Beispielkunde" }]);
    expect(await sql`select number, contact_id, status from invoices order by number`).toEqual(
      nummern.map((number) => ({ number, contact_id: kunde!.id, status: "final" })),
    );
  });

  it("verknüpft Rechnungen mit und ohne geschützte Rand-Leerzeichen im Namen mit demselben Kunden", async () => {
    const nameMitLeerzeichen = "\u00a0Beispielkunde\u00a0";
    const kaeufernamen = [nameMitLeerzeichen, nameMitLeerzeichen, "Beispielkunde"];
    const nummern = ["RE-1", "RE-2", "RE-3"];
    await importieren(nummern.map((number, i) => ({ ...rechnung(number), address: { ...adresse, name: kaeufernamen[i] } })));

    expect(await takeOverAll(actor)).toEqual(nummern.map((number) => ({ number })));
    const kontakte = await sql`select id, name from contacts`;
    expect(kontakte.map((kontakt) => kontakt.name)).toEqual([nameMitLeerzeichen]);
    expect(await sql`select contact_id, buyer ->> 'name' as name from invoices order by number`).toEqual(
      kaeufernamen.map((name) => ({ contact_id: kontakte[0]!.id, name })),
    );
  });

  it("Lieferschein zur übernommenen Rechnung: Das Lieferdatum kennt nur das Original, es gibt nichts abzugleichen (#390)", async () => {
    const { createInvoiceDeliveryNoteDraft } = await import("../rechnungen/delivery-notes-free.ts");
    const { getDeliveryNote } = await import("../rechnungen/delivery-notes-read.ts");
    await importieren([rechnung(nummer)]);
    await takeOverAll(actor);
    const [invoice] = await sql`select id from invoices where number = ${nummer}`;
    const note = await getDeliveryNote((await createInvoiceDeliveryNoteDraft(actor, invoice!.id, "2026-10-05")).id);
    expect(note).toMatchObject({ status: "draft", invoice: { number: nummer, service: null } });
  });

  it("nutzt den Kontakt trotz unterschiedlicher Schreibweise und ergänzt beim Lieferanten nur die Kundenrolle", async () => {
    const [lieferant] = await sql`insert into contacts (name, is_customer, is_supplier, strasse, plz, ort, email, ust_id)
      values (' Beispielkunde ', false, true, 'Lieferantenstraße 1', '20457', 'Hamburg', 'lieferant@example.com', 'DE123456789')
      returning id, name, strasse, plz, ort, email, ust_id, is_supplier, version`;
    await importieren([{ ...rechnung(nummer), address: adresse }]);

    expect(await takeOverAll(actor)).toEqual([{ number: nummer }]);
    expect(await sql`select id, name, strasse, plz, ort, email, ust_id, is_supplier, version, is_customer from contacts`).toEqual([
      { ...lieferant, version: lieferant!.version + 1, is_customer: true },
    ]);
    const [invoice] = await sql`select contact_id, contact_version, buyer from invoices where number = ${nummer}`;
    expect(invoice).toEqual({
      contact_id: lieferant!.id,
      contact_version: lieferant!.version + 1,
      buyer: { name: adresse.name, strasse: adresse.street, plz: adresse.zip, ort: adresse.city, land: adresse.countryCode },
    });
    const [buchung] = await sql`select description from journal_entries where source_type = 'invoice'`;
    expect(buchung!.description).toMatch(/ · {2}Beispielkunde $/);
  });

  it("legt bei zwei gleichnamigen Kontakten auch mit einer passenden Anschrift einen neuen an", async () => {
    const bestehende = await sql`insert into contacts (name, plz, ort)
      values ('Beispielkunde', '20457', 'Hamburg'), (' BEISPIELKUNDE ', '10115', 'Berlin') returning id`;
    await importieren([{ ...rechnung(nummer), address: adresse }]);

    expect(await takeOverAll(actor)).toEqual([{ number: nummer }]);
    const [invoice] = await sql`select contact_id from invoices where number = ${nummer}`;
    expect(bestehende.map(({ id }) => id)).not.toContain(invoice!.contact_id);
    expect(await sql`select id from contacts`).toHaveLength(3);
  });

  it.each([
    { plz: "10115", ort: "Hamburg", merkmal: "PLZ" },
    { plz: "20457", ort: "Berlin", merkmal: "Ort" },
  ])("legt bei abweichender $merkmal einen neuen Kontakt an", async ({ plz, ort }) => {
    const [bestehend] = await sql`insert into contacts (name, plz, ort) values ('Beispielkunde', ${plz}, ${ort}) returning id`;
    await importieren([{ ...rechnung(nummer), address: adresse }]);

    expect(await takeOverAll(actor)).toEqual([{ number: nummer }]);
    const [kontakt] = await sql`select c.id, c.plz, c.ort from contacts c join invoices i on i.contact_id = c.id where i.number = ${nummer}`;
    expect(kontakt!.id).not.toBe(bestehend!.id);
    expect(kontakt).toMatchObject({ plz: adresse.zip, ort: adresse.city });
  });

  it.each(["Original", "Kontakt"])("gleicht bei fehlender Anschrift im %s nur den Namen ab", async (ohneAnschrift) => {
    const [bestehend] = await sql`insert into contacts (name, plz, ort)
      values ('Beispielkunde', ${ohneAnschrift === "Kontakt" ? " " : "10115"}, ${ohneAnschrift === "Kontakt" ? "" : "Berlin"}) returning id, version`;
    const original = rechnung(nummer);
    await importieren([ohneAnschrift === "Original" ? original : { ...original, address: adresse }]);

    expect(await takeOverAll(actor)).toEqual([{ number: nummer }]);
    expect(await sql`select contact_id, contact_version from invoices where number = ${nummer}`).toEqual([
      { contact_id: bestehend!.id, contact_version: bestehend!.version },
    ]);
  });

  it("berücksichtigt archivierte Kontakte beim Namensabgleich nicht", async () => {
    const [archiviert] = await sql`insert into contacts (name, archived_at) values ('Beispielkunde', now()) returning id`;
    await importieren([rechnung(nummer)]);

    expect(await takeOverAll(actor)).toEqual([{ number: nummer }]);
    const [invoice] = await sql`select contact_id from invoices where number = ${nummer}`;
    expect(invoice!.contact_id).not.toBe(archiviert!.id);
  });

  it("verwendet die angegebene Kontakt-ID auch bei einem anderen gleichnamigen Kontakt", async () => {
    const [verbunden] = await sql`insert into contacts (name, is_customer, is_supplier)
      values ('Vertragskunde', false, true) returning id`;
    await sql`insert into contacts (name) values ('Beispielkunde')`;
    await importieren([{ ...rechnung(nummer), contactId: verbunden!.id }]);

    expect(await takeOverAll(actor)).toEqual([{ number: nummer }]);
    expect(await sql`select contact_id from invoices where number = ${nummer}`).toEqual([{ contact_id: verbunden!.id }]);
    expect(await sql`select is_customer from contacts where id = ${verbunden!.id}`).toEqual([{ is_customer: false }]);
  });

  it.each([
    {
      kontenrahmen: "SKR03",
      versteuerung: "ist",
      zeilen: [
        ["1400", 11_900, 0],
        ["1766", 0, 1_900],
        ["9000", 0, 10_000],
      ],
    },
    {
      kontenrahmen: "SKR04",
      versteuerung: "soll",
      zeilen: [
        ["1200", 11_900, 0],
        ["9000", 0, 11_900],
      ],
    },
  ])("bucht und versiegelt mit neuem und gefundenem Kontakt gleich ($kontenrahmen, $versteuerung)", async ({ kontenrahmen, versteuerung, zeilen }) => {
    await sql`update company set kontenrahmen = ${kontenrahmen}, versteuerung = ${versteuerung}`;
    await importieren([{ ...rechnung("RE-neu"), address: adresse }], kontenrahmen);
    expect(await takeOverAll(actor)).toEqual([{ number: "RE-neu" }]);
    await importieren([{ ...rechnung("RE-gefunden"), address: adresse }], kontenrahmen);
    expect(await takeOverAll(actor)).toEqual([{ number: "RE-gefunden" }]);

    const [kontakt] = await sql`select id from contacts`;
    for (const number of ["RE-neu", "RE-gefunden"]) {
      const [invoice] = await sql`select id, contact_id, locked_at is not null as festgeschrieben from invoices where number = ${number}`;
      expect(invoice).toMatchObject({ contact_id: kontakt!.id, festgeschrieben: true });
      const buchung = await sql`select l.account, l.debit, l.credit from journal_lines l join journal_entries e on e.id = l.entry_id
        where e.source_id = ${invoice!.id} and e.source_type = 'invoice' order by l.account`;
      expect(buchung.map(({ account, debit, credit }) => [account, debit, credit])).toEqual(zeilen);
      const [siegel] = await sql`select s.format, s.digest = encode(sha256(convert_to(d.body, 'UTF8')), 'hex') as gueltig,
        d.body::jsonb -> 'buyer' as buyer, d.body::jsonb ->> 'pdf_sha256' as pdf, d.body::jsonb -> 'gross' as gross,
        d.body::jsonb -> 'ig_advance_on_delivery' = 'null'::jsonb as ohne_anzahlungsregel,
        d.body::jsonb -> 'factoring' = 'null'::jsonb as ohne_abtretung
        from seals s join seal_documents d on d.seal_id = s.id where s.table_name = 'invoices' and s.row_id = ${invoice!.id}`;
      expect(siegel).toEqual({
        format: 5,
        ohne_anzahlungsregel: true,
        ohne_abtretung: true,
        gueltig: true,
        buyer: { name: adresse.name, strasse: adresse.street, plz: adresse.zip, ort: adresse.city, land: adresse.countryCode },
        pdf: pdfSha256,
        gross: 11_900,
      });
      expect(await sql`select * from haben_integrity_problems() where tabelle = 'invoices' and zeile = ${invoice!.id}`).toEqual([]);
    }
  });
});
