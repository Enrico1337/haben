import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Erhaltene Gutschrift aus einem Beleg übernehmen (#2584): Die schon hochgeladene Datei wird als wartende Ausgangsrechnung
 * eingeliefert (kein zweiter Upload), aus der Auslesung vorbefüllt und nach dem Übernehmen abgelegt. Dieselbe Datei entsteht
 * nicht zweimal; eine verworfene wird wieder angeboten.
 */
describe.skipIf(!testDatabaseUrl)("Gutschrift aus dem Beleg übernehmen (Postgres, #2584)", () => {
  let sql: postgres.Sql;
  let gutschrift: typeof import("./gutschrift-uebernehmen.ts");
  let abschluss: typeof import("./rechnung-uebernommen.ts");
  let storage: typeof import("../../storage.ts");
  let withActor: typeof import("../../db/actor.ts").withActor;
  const actor = "test-user";
  const pdf = new TextEncoder().encode("%PDF-1.7\n% Provisionsgutschrift Nr. PG-2026-0815\n");
  let sha256: string;
  let contactId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    gutschrift = await import("./gutschrift-uebernehmen.ts");
    abschluss = await import("./rechnung-uebernommen.ts");
    storage = await import("../../storage.ts");
    ({ withActor } = await import("../../db/actor.ts"));
    sha256 = await storage.storeFile(pdf);
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate inbox_outgoing, document_amounts, documents, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'ist', 'SKR03')`;
    const [contact] = await sql`insert into contacts (name, is_customer) values ('Printshop Nord GmbH', true) returning id`;
    contactId = contact!.id;
  });

  /** Der hochgeladene Beleg: Gutschrift erkannt, Beträge wie ausgelesen (als Gutschrift an uns negativ), Aussteller mit Anschrift */
  async function beleg(
    extraction: Record<string, unknown> = {
      gutschrift: { stufe: "sicher", konfidenz: 0.99, signale: [] },
      lieferant: "Printshop Nord GmbH",
      lieferantUstId: "DE999999999",
      lieferantStrasse: "Hafenweg 3",
      lieferantPlz: "20457",
      lieferantOrt: "Hamburg",
      lieferantLand: "DE",
      lieferantEmail: "rechnung@printshop-nord.example",
    },
  ): Promise<string> {
    const [doc] = await sql`insert into documents (sha256, filename, mime_type, size, supplier_name, supplier_contact_id, invoice_number,
        document_date, currency, net, tax, gross, extracted_by, extraction)
      values (${sha256}, 'PG-2026-0815.pdf', 'application/pdf', ${pdf.byteLength}, 'Printshop Nord GmbH', ${contactId}, 'PG-2026-0815',
        '2026-09-15', 'EUR', -902, -171, -1073, 'ki', ${JSON.stringify(extraction)}::jsonb)
      returning id`;
    await sql`insert into document_amounts (document_id, tax_rate, net, tax) values (${doc!.id}, 1900, -902, -171)`;
    return doc!.id;
  }

  it("liefert dieselbe Datei als wartende Ausgangsrechnung ein, mit Nummer, Datum, Kunde und Steuer vorbefüllt", async () => {
    const id = await beleg();
    const result = await gutschrift.einliefernGutschrift(actor, id);
    expect(result).toHaveProperty("postfach");
    const [row] = await sql`select herkunft, status, sender, angaben from inbox_outgoing where id = ${(result as { postfach: string }).postfach}`;
    expect(row).toMatchObject({ herkunft: "beleg", status: "offen", sender: "Printshop Nord GmbH" });
    expect(row!.angaben).toEqual({
      number: "PG-2026-0815",
      issueDate: "2026-09-15",
      dueDate: "2026-09-15",
      contactId,
      buyerContact: {
        name: "Printshop Nord GmbH",
        ustId: "DE999999999",
        strasse: "Hafenweg 3",
        plz: "20457",
        ort: "Hamburg",
        land: "DE",
        email: "rechnung@printshop-nord.example",
      },
      taxes: [{ rate: 1900, net: 902, tax: 171 }],
      art: "gutschrift",
    });
  });

  it("füllt den Kunden auch, wenn der Beleg ihn nicht verknüpft hat, aber ein Kontakt mit dem Namen steht", async () => {
    const id = await beleg();
    await sql`update documents set supplier_contact_id = null where id = ${id}`;
    const { postfach } = (await gutschrift.einliefernGutschrift(actor, id)) as { postfach: string };
    const [row] = await sql`select angaben from inbox_outgoing where id = ${postfach}`;
    expect((row!.angaben as Record<string, unknown>).contactId).toBe(contactId);
  });

  it("erneuert die Angaben einer wartenden Datei, wenn der Beleg inzwischen mehr weiß", async () => {
    const id = await beleg();
    const { postfach } = (await gutschrift.einliefernGutschrift(actor, id)) as { postfach: string };
    await sql`update documents set supplier_contact_id = null, invoice_number = 'PG-2026-0816' where id = ${id}`;
    await gutschrift.einliefernGutschrift(actor, id);
    const [row] = await sql`select angaben from inbox_outgoing where id = ${postfach}`;
    expect(row!.angaben).toMatchObject({ number: "PG-2026-0816", contactId, buyerContact: { name: "Printshop Nord GmbH" } });
  });

  it("ergänzt beim Öffnen den Kunden eines älteren wartenden Eintrags aus dem Absendernamen", async () => {
    const id = await beleg();
    const { postfach } = (await gutschrift.einliefernGutschrift(actor, id)) as { postfach: string };
    // Eintrag aus der Zeit vor der Kunden- und Anschriftsvorbelegung: ohne Kunde und ohne Ausstellernamen in den Angaben
    await sql`update inbox_outgoing set angaben = '{"art":"gutschrift","taxes":[{"rate":1900,"net":902,"tax":171}]}'::jsonb where id = ${postfach}`;
    const { outgoingEntry } = await import("./inbox-ausgang.ts");
    const angaben = await gutschrift.angabenFuerAusBeleg((await outgoingEntry(postfach))!);
    expect(angaben).toMatchObject({ contactId, buyerContact: { name: "Printshop Nord GmbH" } });
  });

  it("nimmt bei einer E-Rechnung vom Typ 389 den Käufer als Aussteller, nicht den Verkäufer (wir)", async () => {
    const id = await beleg({
      gutschrift: { stufe: "sicher", konfidenz: 0.99, signale: [] },
      typeCode: "389",
      seller: { name: "Musterdesign Weber", vatId: "DE811907980" },
      buyer: { name: "Printshop Nord GmbH", vatId: "DE123456789" },
    });
    // Der Beleg trägt als Lieferant den Verkäufer (uns), weil die E-Rechnung uns als Verkäufer nennt
    await sql`update documents set supplier_name = 'Musterdesign Weber', supplier_contact_id = null where id = ${id}`;
    const { postfach } = (await gutschrift.einliefernGutschrift(actor, id)) as { postfach: string };
    const [row] = await sql`select sender, angaben from inbox_outgoing where id = ${postfach}`;
    expect(row).toMatchObject({ sender: "Printshop Nord GmbH" });
    expect(row!.angaben).toMatchObject({
      contactId,
      buyerContact: { name: "Printshop Nord GmbH", ustId: "DE123456789" },
    });
    expect(row!.angaben).not.toHaveProperty("buyerName");
  });

  it("lehnt das Übernehmen ab, wenn der Beleg inzwischen gebucht ist", async () => {
    const id = await beleg();
    const { postfach } = (await gutschrift.einliefernGutschrift(actor, id)) as { postfach: string };
    await sql`update documents set status = 'gebucht', locked_at = now() where id = ${id}`;
    await expect(withActor(actor, (tx) => abschluss.pruefeBelegUngebucht(tx, postfach))).rejects.toThrow(/inzwischen gebucht/);
  });

  it("übersieht einen gebuchten Beleg mit derselben Datei nicht", async () => {
    const id = await beleg();
    const { postfach } = (await gutschrift.einliefernGutschrift(actor, id)) as { postfach: string };
    // Dieselbe Datei liegt als Neuerfassung ein zweites Mal vor, diesmal gebucht; die erste Zeile bleibt neu
    await sql`insert into documents (sha256, filename, mime_type, size, status, locked_at, replaces_document_id)
      values (${sha256}, 'kopie.pdf', 'application/pdf', 10, 'gebucht', now(), ${id})`;
    await expect(withActor(actor, (tx) => abschluss.pruefeBelegUngebucht(tx, postfach))).rejects.toThrow(/inzwischen gebucht/);
  });

  it("lässt einen stornierten Beleg die Übernahme nicht dauerhaft blockieren", async () => {
    const id = await beleg();
    const { postfach } = (await gutschrift.einliefernGutschrift(actor, id)) as { postfach: string };
    // Ein stornierter Beleg bleibt gebucht und gesperrt (#237); er ist keine Ausgabe mehr und darf nicht sperren
    await sql`update documents set status = 'gebucht', locked_at = now() where id = ${id}`;
    let entryId = "";
    await sql.begin(async (tx) => {
      const [entry] = await tx`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
        values ('2026-09-15', 'Storno PG-2026-0815', 'manuell', ${id}, 'SKR03') returning id`;
      entryId = entry!.id as string;
      await tx`insert into journal_lines (entry_id, account, debit) values (${entryId}, '1600', 902)`;
      await tx`insert into journal_lines (entry_id, account, credit) values (${entryId}, '4900', 902)`;
      await tx`update journal_entries set locked_at = now() where id = ${entryId}`;
    });
    await sql`insert into document_cancellations (document_id, date, journal_entry_id) values (${id}, '2026-09-15', ${entryId})`;
    await expect(withActor(actor, (tx) => abschluss.pruefeBelegUngebucht(tx, postfach))).resolves.toBeUndefined();
  });

  it("trägt den Dateinamen nicht als Kunden vor", async () => {
    const [row] = await sql`insert into inbox_outgoing (sha256, filename, mime_type, size, sender, subject, herkunft, angaben)
      values (${sha256}, 'gutschrift.pdf', 'application/pdf', 10, 'gutschrift.pdf', '', 'beleg', '{"art":"gutschrift"}'::jsonb)
      returning *`;
    const angaben = await gutschrift.angabenFuerAusBeleg(row as never);
    expect(angaben).not.toHaveProperty("buyerContact");
    expect(angaben).not.toHaveProperty("contactId");
  });

  it("legt dieselbe Datei kein zweites Mal an", async () => {
    const id = await beleg();
    const erst = await gutschrift.einliefernGutschrift(actor, id);
    const nochmal = await gutschrift.einliefernGutschrift(actor, id);
    expect(nochmal).toEqual(erst);
    expect(await sql`select 1 from inbox_outgoing`).toHaveLength(1);
  });

  it("bietet eine verworfene Datei wieder an", async () => {
    const id = await beleg();
    const { postfach } = (await gutschrift.einliefernGutschrift(actor, id)) as { postfach: string };
    await sql`update inbox_outgoing set status = 'verworfen' where id = ${postfach}`;
    await gutschrift.einliefernGutschrift(actor, id);
    expect(await sql`select status from inbox_outgoing where id = ${postfach}`).toEqual([{ status: "offen" }]);
  });

  it("war die Datei schon übernommen, gilt der Beleg als abgelegt und keine zweite Rechnung entsteht", async () => {
    const id = await beleg();
    const { postfach } = (await gutschrift.einliefernGutschrift(actor, id)) as { postfach: string };
    await sql`update inbox_outgoing set status = 'uebernommen' where id = ${postfach}`;
    expect(await gutschrift.einliefernGutschrift(actor, id)).toEqual({ schonUebernommen: true, invoiceId: null });
    const [doc] = await sql`select abgelegt_am, abgelegt_grund from documents where id = ${id}`;
    expect(doc!.abgelegt_grund).toBe("gutschrift");
    expect(doc!.abgelegt_am).not.toBeNull();
  });

  it("lehnt einen Beleg ab, in dem Haben keine Gutschrift erkennt", async () => {
    const id = await beleg({});
    await expect(gutschrift.einliefernGutschrift(actor, id)).rejects.toThrow(/keine Gutschrift/);
  });
});
