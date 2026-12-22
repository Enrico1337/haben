import { buildEInvoice } from "@haben/dokumente";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sampleDocument } from "../../../../../../packages/dokumente/src/samples.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { kuerzeKorrektur } from "../rechnungen/test-korrektur.ts";
import { mitKontierung } from "./test-kontierung.ts";

/*
 * Dieselbe Datei als Beleg und als Ausgangsrechnung (#3543): Wer sie übernimmt, gleich auf welchem Weg, erledigt damit den
 * offenen Beleg. Sonst ließe sich eine eigene Rechnung oder eine erhaltene Gutschrift zusätzlich als Ausgabe buchen.
 */
describe.skipIf(!testDatabaseUrl)("Offener Beleg derselben Datei beim Übernehmen als Ausgangsrechnung (Postgres, #3543)", () => {
  let sql: postgres.Sql;
  let belege: typeof import("./index.ts");
  let foreign: typeof import("../rechnungen/fremdrechnung.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let enqueue: typeof import("./extraction-queue.ts").enqueue;
  const actor = "test-user";
  const pdf = new TextEncoder().encode("%PDF-1.7\n% Rechnung SHOP-2041\n");
  let contactId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    belege = await import("./index.ts");
    foreign = await import("../rechnungen/fremdrechnung.ts");
    rechnungen = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    ({ enqueue } = await import("./extraction-queue.ts"));
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "ist" | "soll" = "ist") {
    await leeren(sql)`truncate inbox_outgoing, recurring_documents, document_amounts, documents, write_offs, allocations, journal_lines, journal_entries,
      invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, skonto)
      values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', 'rechnung@mustermann.example', '+49 30 1234567', '13/345/67890',
              'DE123456789', 'BE', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen}, 14, '[]'::jsonb)`;
    ({ id: contactId } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Printshop Nord GmbH",
      strasse: "Hafenweg 3",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    }));
  }

  /** Als Beleg hereingekommen und fertig kontiert: Nichts außer der Übernahme hält ihn vom Buchen ab */
  async function beleg(bytes = pdf, invoiceNumber = "SHOP-2041") {
    const { id } = await belege.uploadDocument(
      actor,
      { bytes, filename: `${invoiceNumber}.pdf` },
      {
        fields: mitKontierung({
          supplierName: "Printshop Nord GmbH",
          supplierUstId: "",
          invoiceNumber,
          documentDate: "2026-09-15",
          dueDate: null,
          category: "software",
          payment: "bank",
          note: "",
          amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
        }),
      },
    );
    return id;
  }

  const angaben = (art: "rechnung" | "gutschrift" = "rechnung", number = "SHOP-2041") => ({
    number,
    issueDate: "2026-09-15",
    dueDate: "2026-09-29",
    art,
    contactId,
    taxes: [{ rate: 1900, net: 10_000, tax: 1_900 }],
  });

  /** Wie „Ausgangsrechnung hochladen“ und, mit `postfach`, wie „Übernehmen“ unter „Zu übernehmen“ */
  const uebernehmen = (
    art: "rechnung" | "gutschrift" = "rechnung",
    postfach: string | null = null,
    { bytes = pdf, number = "SHOP-2041" }: { bytes?: Uint8Array; number?: string } = {},
  ) => foreign.adoptForeignInvoice(actor, angaben(art, number), bytes, kleinunternehmerStand, null, belege.rechnungUebernommen(actor, { postfach, art }));

  /** Bis so viele Verbindungen auf eine Sperre warten; sonst liefe der Test durch, ohne dass sich etwas überschneidet */
  async function warteAufSperren(anzahl: number) {
    for (const _ of Array.from({ length: 500 })) {
      const [w] = await sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (w!.n >= anzahl) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("Niemand wartet auf eine Sperre");
  }

  const stand = async (id: string) => {
    const [row] = await sql`select status, abgelegt_am is not null as abgelegt, abgelegt_grund as grund from documents where id = ${id}`;
    return { ...row };
  };
  const OFFEN = { status: "neu", abgelegt: false, grund: null };

  it.each([
    ["SKR03", "ist", "rechnung", "ausgangsrechnung"],
    ["SKR04", "soll", "gutschrift", "gutschrift"],
  ] as const)("%s, %s: hochgeladen als %s erledigt den Beleg mit Verweis auf die Rechnung", async (kontenrahmen, versteuerung, art, grund) => {
    await firma(kontenrahmen, versteuerung);
    const id = await beleg();
    const { id: invoiceId } = await uebernehmen(art);

    expect(await stand(id)).toEqual({ status: "neu", abgelegt: true, grund });
    expect(await belege.belegErkennung(id)).toMatchObject({ rechnungId: invoiceId, rechnungStorniert: false });
    await expect(belege.bookDocument(actor, id)).rejects.toThrow(/wird nicht gebucht/);
    await expect(belege.ablegenZuruecknehmen(actor, id)).rejects.toThrow(/solange die Rechnung gilt/);
    expect(await sql`select source_type from journal_entries`).toEqual([{ source_type: "invoice" }]);
  });

  it("erledigt den Beleg auch, wenn die Rechnung über „Zu übernehmen“ kam, nicht aus dem Beleg", async () => {
    await firma();
    const id = await beleg();
    const { row } = await belege.einliefernAusgang("api:test:Webshop", { bytes: pdf, filename: "SHOP-2041.pdf" }, { tokenName: "Webshop", angaben: null });
    const { id: invoiceId } = await uebernehmen("rechnung", row.id);
    expect(await stand(id)).toEqual({ status: "neu", abgelegt: true, grund: "ausgangsrechnung" });
    expect(await sql`select status, invoice_id from inbox_outgoing`).toEqual([{ status: "uebernommen", invoice_id: invoiceId }]);
  });

  it("lässt gebuchte Belege, Belege mit anderer Datei und Termin-Belege, wie sie sind", async () => {
    await firma();
    const gebucht = await beleg();
    await belege.bookDocument(actor, gebucht);
    const andere = await beleg(new TextEncoder().encode("%PDF-1.7\n% Rechnung SHOP-2042\n"), "SHOP-2042");
    const [vorlage] = await sql`insert into recurring_documents (name, supplier_name, amounts, recurrence, anchor_day, start_date, next_date, sha256, filename,
        mime_type, size)
      values ('Miete', 'Nordlicht', '[]'::jsonb, 'P1M', 1, '2026-01-01', '2026-02-01', ${"a".repeat(64)}, 'vertrag.pdf', 'application/pdf', 1) returning id`;
    // Ein Termin-Beleg trägt die Datei seines Dauerbelegs und bleibt Buchungskandidat
    const [termin] = await sql`insert into documents (sha256, filename, mime_type, size, recurring_document_id, recurring_period)
      select sha256, filename, mime_type, size, ${vorlage!.id}, '2026-09-01' from documents where id = ${gebucht} returning id`;

    await uebernehmen();
    expect(await stand(gebucht)).toEqual({ status: "gebucht", abgelegt: false, grund: null });
    expect(await stand(andere)).toEqual(OFFEN);
    expect(await stand(termin!.id)).toEqual(OFFEN);
  });

  it("gibt den Beleg wieder frei, sobald die Rechnung storniert ist", async () => {
    await firma();
    const id = await beleg();
    const { id: invoiceId } = await uebernehmen();
    await rechnungen.cancelInvoice(actor, invoiceId, "2026-09-20");

    expect(await belege.belegErkennung(id)).toMatchObject({ rechnungId: invoiceId, rechnungStorniert: true });
    await belege.ablegenZuruecknehmen(actor, id);
    expect(await stand(id)).toEqual(OFFEN);
    await belege.bookDocument(actor, id);
    expect(await stand(id)).toMatchObject({ status: "gebucht" });
  });

  it("hält auch einen vorher von Hand abgelegten Beleg zurück, solange die Rechnung gilt", async () => {
    await firma();
    const id = await beleg();
    await belege.ablegenDocument(actor, id);
    const { id: invoiceId } = await uebernehmen();
    await expect(belege.ablegenZuruecknehmen(actor, id)).rejects.toThrow(/solange die Rechnung gilt/);
    await expect(belege.bookDocument(actor, id)).rejects.toThrow(/wird nicht gebucht/);
    expect(await sql`select source_type from journal_entries`).toEqual([{ source_type: "invoice" }]);

    await rechnungen.cancelInvoice(actor, invoiceId, "2026-09-20");
    await belege.ablegenZuruecknehmen(actor, id);
    expect(await stand(id)).toEqual(OFFEN);
  });

  it("zeigt nach Storno und Rückgängig wieder, was die Auslesung zu melden hatte", async () => {
    await firma();
    const bytes = (await buildEInvoice(sampleDocument({ number: "SHOP-7" }))).pdf;
    const { id } = await belege.uploadDocument(actor, { bytes, filename: "SHOP-7.pdf" });
    const hinweis = async () => (await sql`select extraction_error from documents where id = ${id}`)[0]!.extraction_error;
    expect(await hinweis()).toMatch(/^Das ist eine eigene Ausgangsrechnung, keine Ausgabe\./);
    const { id: invoiceId } = await uebernehmen("rechnung", null, { bytes, number: "SHOP-7" });
    await rechnungen.cancelInvoice(actor, invoiceId, "2026-09-20");
    await belege.ablegenZuruecknehmen(actor, id);
    expect(await hinweis()).toMatch(/^Das ist eine eigene Ausgangsrechnung, keine Ausgabe\./);
  }, 30_000);

  it("gibt den Beleg nach einer Korrektur nicht frei: Die Rechnung gilt gemindert weiter", async () => {
    await firma();
    const id = await beleg();
    const { id: invoiceId } = await uebernehmen();
    const korrektur = await rechnungen.createCorrection(actor, invoiceId, "2026-09-20");
    await kuerzeKorrektur(rechnungen, actor, korrektur.id);
    await rechnungen.finalizeInvoice(actor, korrektur.id, kleinunternehmerStand);
    expect(await belege.belegErkennung(id)).toMatchObject({ rechnungId: invoiceId, rechnungStorniert: false });
    await expect(belege.ablegenZuruecknehmen(actor, id)).rejects.toThrow(/solange die Rechnung gilt/);
  }, 60_000);

  it("richtet sich nach Storno und neuer Übernahme derselben Datei nach der geltenden Rechnung", async () => {
    await firma();
    const id = await beleg();
    const { id: vertippt } = await uebernehmen("rechnung", null, { number: "SHOP-2014" });
    await rechnungen.cancelInvoice(actor, vertippt, "2026-09-20");
    const { id: richtig } = await uebernehmen();
    expect(await belege.belegErkennung(id)).toMatchObject({ rechnungId: richtig, rechnungStorniert: false });
    await expect(belege.ablegenZuruecknehmen(actor, id)).rejects.toThrow(/solange die Rechnung gilt/);
  });

  it("lehnt „Als Gutschrift übernehmen“ ab, wenn der Beleg inzwischen gebucht oder die Rechnung storniert ist", async () => {
    await firma();
    const alsGutschrift = async (bytes: Uint8Array<ArrayBuffer>, nummer: string) => {
      const id = await beleg(bytes, nummer);
      await sql`update documents set extraction = '{"gutschrift": {"stufe": "sicher"}}'::jsonb where id = ${id}`;
      return { id, ...((await belege.einliefernGutschrift(actor, id)) as { postfach: string }) };
    };
    const gebucht = await alsGutschrift(pdf, "SHOP-2041");
    await belege.bookDocument(actor, gebucht.id);
    await expect(uebernehmen("gutschrift", gebucht.postfach)).rejects.toThrow(/inzwischen gebucht/);
    expect(await sql`select number from invoices`).toEqual([]);

    const bytes = new TextEncoder().encode("%PDF-1.7\n% Gutschrift PG-815\n");
    const storniert = await alsGutschrift(bytes, "PG-815");
    const { id: invoiceId } = await uebernehmen("gutschrift", storniert.postfach, { bytes, number: "PG-815" });
    await rechnungen.cancelInvoice(actor, invoiceId, "2026-09-20");
    await belege.ablegenZuruecknehmen(actor, storniert.id);
    await expect(belege.einliefernGutschrift(actor, storniert.id)).rejects.toThrow(/ist storniert.*nur mit einer anderen Nummer/);
    expect(await stand(storniert.id)).toEqual(OFFEN);
  });

  it("führt „Als Gutschrift übernehmen“ nach Storno und neuer Übernahme zur geltenden Rechnung", async () => {
    await firma();
    const { row } = await belege.einliefernAusgang("api:test:Webshop", { bytes: pdf, filename: "SHOP-2041.pdf" }, { tokenName: "Webshop", angaben: null });
    const { id: vertippt } = await uebernehmen("gutschrift", row.id, { number: "SHOP-2014" });
    await rechnungen.cancelInvoice(actor, vertippt, "2026-09-20");
    const { id: richtig } = await uebernehmen("gutschrift");
    // Dieselbe Datei kommt danach noch als Beleg herein
    const id = await beleg();
    await sql`update documents set extraction = '{"gutschrift": {"stufe": "sicher"}}'::jsonb where id = ${id}`;
    expect(await belege.einliefernGutschrift(actor, id)).toEqual({ schonUebernommen: true, invoiceId: richtig });
    expect(await stand(id)).toEqual({ status: "neu", abgelegt: true, grund: "gutschrift" });
  });

  it("verklemmt sich nicht mit „Mit KI auslesen“ für mehrere Belege", async () => {
    await firma();
    const erster = await beleg(new TextEncoder().encode("%PDF-1.7\n% Rechnung SHOP-2040\n"), "SHOP-2040");
    const id = await beleg();
    const laufend: Promise<PromiseSettledResult<unknown>[]>[] = [];
    await sql.begin(async (tx) => {
      // Solange die Audit-Kette vergeben ist, bleibt das Einreihen nach dem ersten Beleg stehen; dann kommt die Übernahme dazu
      await tx`select haben_lock_audit_chain()`;
      const einreihen = enqueue(actor, [erster, id]);
      await warteAufSperren(1);
      laufend.push(Promise.allSettled([einreihen, uebernehmen()]));
      await warteAufSperren(2);
    });
    const [ergebnis] = await Promise.all(laufend);
    expect(ergebnis!.map((r) => (r.status === "rejected" ? String(r.reason?.cause ?? r.reason) : "ok"))).toEqual(["ok", "ok"]);
  }, 30_000);

  it("verklemmt sich nicht mit dem Buchen desselben Belegs", async () => {
    await firma();
    const id = await beleg();
    const abschluss = belege.rechnungUebernommen(actor, { postfach: null });
    const zweitesFenster: Promise<PromiseSettledResult<void>[]>[] = [];
    const uebernahme = foreign.adoptForeignInvoice(actor, angaben(), pdf, kleinunternehmerStand, null, async (tx, invoiceId) => {
      // Die Rechnung ist gebucht und hält die Audit-Kette, der Beleg ist noch offen: Jetzt bucht ihn ein zweites Fenster
      zweitesFenster.push(Promise.allSettled([belege.bookDocument("zweites-fenster", id)]));
      await warteAufSperren(1);
      await abschluss(tx, invoiceId);
    });
    await expect(uebernahme).resolves.toMatchObject({ id: expect.any(String) });
    const [[buchen]] = (await Promise.all(zweitesFenster)) as [[PromiseSettledResult<void>]];
    // Das Buchen wartete und sieht danach den abgelegten Beleg, statt als „deadlock detected“ abzubrechen
    expect(buchen).toMatchObject({ status: "rejected", reason: { message: expect.stringMatching(/wird nicht gebucht/) } });
    expect(await stand(id)).toEqual({ status: "neu", abgelegt: true, grund: "ausgangsrechnung" });
  }, 30_000);
});
