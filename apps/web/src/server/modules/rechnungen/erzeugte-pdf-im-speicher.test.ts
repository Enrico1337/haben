import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

// Ein Fehler beim Ablegen (volles oder fehlendes Volume) lässt sich nur über die Ablage selbst nachstellen
vi.mock("../../storage.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../storage.ts")>();
  return { ...original, storeFile: vi.fn(original.storeFile) };
});

const sha256 = (inhalt: Uint8Array) => createHash("sha256").update(inhalt).digest("hex");
const pfad = (hash: string) => join(process.env.DOCUMENTS_DIR!, hash.slice(0, 2), hash);

/*
 * Erzeugte Dokumente im Dokumentenspeicher (#2835): Beim Festschreiben liegt das PDF unter seinem SHA-256 im Speicher,
 * die Spalte `pdf` bleibt leer; Zeilen aus der Zeit davor behalten das PDF in der Spalte und bleiben lesbar.
 */
describe.skipIf(!testDatabaseUrl)("Erzeugte Dokumente im Dokumentenspeicher (Postgres, #2835)", () => {
  let invoices: typeof import("./index.ts");
  let quotes: typeof import("./quotes.ts");
  let dunning: typeof import("./dunning.ts");
  let confirmations: typeof import("./order-confirmations.ts");
  let notes: typeof import("./delivery-notes-read.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let storage: typeof import("../../storage.ts");
  let fileUse: typeof import("../../db/file-in-use.ts");
  let dbIndex: typeof import("../../db/index.ts");
  let fileCheck: typeof import("../auswertungen/file-integrity.ts");
  let sql: postgres.Sql;
  let contactId: string;
  const actor = "test-user";
  const bestand = Buffer.from("%PDF-1.7 Bestand vor der Ablage im Speicher");
  const lines = [{ description: "Beratung", quantity: 1000, unit: "Psch." as const, unitPrice: 100_000, taxRate: 1900 as const }];

  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("./index.ts");
    quotes = await import("./quotes.ts");
    dunning = await import("./dunning.ts");
    confirmations = await import("./order-confirmations.ts");
    notes = await import("./delivery-notes-read.ts");
    stammdaten = await import("../stammdaten/index.ts");
    storage = await import("../../storage.ts");
    fileUse = await import("../../db/file-in-use.ts");
    dbIndex = await import("../../db/index.ts");
    fileCheck = await import("../auswertungen/file-integrity.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate file_checks, delivery_notes, delivery_note_drafts, order_confirmations, dunnings, journal_lines, journal_entries,
      quote_lines, quotes, quote_number_counters, invoice_lines, invoices, recurring_invoices, invoice_number_counters, contact_versions, contacts,
      company, order_confirmation_number_counters, delivery_note_number_counters cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, bic, bank, dunning)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 123456',
              '198/113/10010', 'DE123456789', 'BY', 'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank',
              '{"baseRate": 127, "fees": {"1": 0, "2": 500, "3": 1000}, "deadlineDays": 10}'::jsonb)`;
    const contact = await stammdaten.createContact(actor, {
      kundennummer: "10001",
      name: "Nordwerk Software GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "rechnung@nordwerk.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    contactId = contact.id;
  });

  const rechnungsEntwurf = () =>
    invoices.createDraft(actor, {
      contactId,
      issueDate: "2026-09-01",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines,
    });
  /** Befunde aus „Kette prüfen“ zu diesen Zeilen; der Rest der Testdatenbank ist nach dem Leeren kein Maßstab */
  const befunde = (...ids: string[]) => sql`select art, tabelle, befund from haben_integrity_problems(1000) where zeile = any(${ids})`;
  const inUse = (hash: string) => dbIndex.db.transaction((tx) => fileUse.fileInUse(tx, hash));

  it("Rechnung: PDF im Speicher unter pdf_sha256, Spalte leer; der Hash zählt als Nutzung der Datei", async () => {
    const final = await invoices.finalizeInvoice(actor, (await rechnungsEntwurf()).id, kleinunternehmerStand);
    expect(final.pdf).toBeNull();
    expect(final.pdfSha256).toMatch(/^[0-9a-f]{64}$/);
    const datei = await storage.loadFile(final.pdfSha256!);
    expect(datei.subarray(0, 5).toString()).toBe("%PDF-");
    expect(await inUse(final.pdfSha256!)).toBe(true);
    // Das Siegel der Rechnung gilt, „Kette prüfen“ meldet zu ihr nichts
    expect(await befunde(final.id)).toEqual([]);
  });

  it("Angebot und Mahnung: PDF im Speicher, die Lesefunktion liefert dieselben Bytes", async () => {
    const angebot = await invoices.createQuoteDraft(actor, {
      contactId,
      issueDate: "2026-09-01",
      validUntil: "2026-09-30",
      serviceFrom: null,
      serviceTo: null,
      note: "",
      lines,
    });
    const fest = await quotes.finalizeQuote(actor, angebot.id);
    expect(fest.pdf).toBeNull();
    expect((await quotes.loadQuotePdf(fest.id))!.pdf).toEqual(await storage.loadFile(fest.pdfSha256!));

    const rechnung = await invoices.finalizeInvoice(actor, (await rechnungsEntwurf()).id, kleinunternehmerStand);
    const mahnung = await dunning.createDunning(
      actor,
      { invoiceId: rechnung.id, level: 1, dueDate: "2026-10-25", fee: 0, flatFee: false, interest: null, intro: "Bitte zahlen.", closing: "" },
      "2026-10-15",
    );
    const [zeile] = await sql<{ pdf: Buffer | null; pdf_sha256: string }[]>`select pdf, pdf_sha256 from dunnings where id = ${mahnung.id}`;
    expect(zeile!.pdf).toBeNull();
    expect((await dunning.loadDunningPdf(mahnung.id))!.pdf).toEqual(await storage.loadFile(zeile!.pdf_sha256));
    // Nur anhängbar: Der erste Eintrag im Audit-Log nennt den SHA-256 und die leere Spalte, der Abgleich meldet nichts
    expect(
      await sql`select new_value ->> 'pdf_sha256' as hash, new_value -> 'omitted_sha256' -> 'pdf' as spalte from audit_log
        where table_name = 'dunnings' and row_id = ${mahnung.id}`,
    ).toEqual([{ hash: zeile!.pdf_sha256, spalte: null }]);
    expect(await befunde(fest.id, rechnung.id, mahnung.id)).toEqual([]);
  });

  it("scheitert die Ablage, bleibt die Rechnung Entwurf ohne Nummer, und der Nummernkreis ist unberührt", async () => {
    const entwurf = await rechnungsEntwurf();
    vi.mocked(storage.storeFile).mockRejectedValueOnce(Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }));
    await expect(invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand)).rejects.toThrow(/ENOSPC/);
    expect(await sql`select status, number, pdf, pdf_sha256, locked_at from invoices where id = ${entwurf.id}`).toEqual([
      { status: "draft", number: null, pdf: null, pdf_sha256: null, locked_at: null },
    ]);
    expect(await sql`select 1 from invoice_number_counters`).toHaveLength(0);
    expect(await sql`select 1 from journal_entries`).toHaveLength(0);
    // Danach geht es wieder, mit der ersten Nummer
    const final = await invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand);
    expect(final.numberCounter).toBe(1);
  });

  it("die Vollprüfung meldet ein fehlendes PDF mit Art und Nummer; Lesen scheitert, statt etwas anderes zu liefern", async () => {
    const final = await invoices.finalizeInvoice(actor, (await rechnungsEntwurf()).id, kleinunternehmerStand);
    expect((await fileCheck.runFileCheck()).problems).toEqual([]);
    await rm(pfad(final.pdfSha256!));
    const result = await fileCheck.runFileCheck(new Date(Date.now() + 1000));
    expect(result.problems).toEqual([
      { tabelle: "invoices", art: "PDF einer Rechnung", zeile: final.id, datei: final.number, sha256: final.pdfSha256, befund: "fehlt", weitere: 0 },
    ]);
    await expect(storage.loadFile(final.pdfSha256!)).rejects.toThrow(/ENOENT/);
  });

  /** Zeilen, wie sie vor #2835 entstanden: das PDF in der Spalte, keine Datei im Speicher */
  async function altbestand() {
    const hash = sha256(bestand);
    const [rechnung] = await sql<{ id: string }[]>`insert into invoices (issue_date, due_date, net, tax, gross)
      values ('2025-01-10', '2025-01-24', 10000, 1900, 11900) returning id`;
    await sql`insert into invoice_lines (invoice_id, position, description, quantity, unit, unit_price, tax_rate, net)
      values (${rechnung!.id}, 1, 'Beratung', 1000, 'h', 10000, 1900, 10000)`;
    await sql`insert into invoice_taxes (invoice_id, rate, base, tax) values (${rechnung!.id}, 1900, 10000, 1900)`;
    await sql`update invoices set status = 'final', number = 'RE-2025-001', pdf = ${bestand}, pdf_sha256 = ${hash}, locked_at = now()
      where id = ${rechnung!.id}`;
    const [angebot] = await sql<{ id: string }[]>`insert into quotes (issue_date, valid_until, net, tax, gross)
      values ('2025-01-05', '2025-02-05', 10000, 1900, 11900) returning id`;
    await sql`insert into quote_lines (quote_id, position, description, quantity, unit, unit_price, tax_rate, net)
      values (${angebot!.id}, 1, 'Beratung', 1000, 'h', 10000, 1900, 10000)`;
    await sql`update quotes set status = 'final', number = 'AN-2025-001', pdf = ${bestand}, pdf_sha256 = ${hash}, locked_at = now()
      where id = ${angebot!.id}`;
    const [mahnung] = await sql<{ id: string }[]>`insert into dunnings (invoice_id, level, date, due_date, open, total, intro, closing, pdf, pdf_sha256)
      values (${rechnung!.id}, 1, '2025-02-01', '2025-02-15', 11900, 11900, 'Guten Tag', 'Grüße', ${bestand}, ${hash}) returning id`;
    const [bestaetigung] = await sql<{ id: string }[]>`insert into order_confirmations (number, number_year, number_counter, issue_date, document, pdf)
      values ('AB-2025-001', 2025, 1, '2025-01-10', '{}', ${bestand}) returning id`;
    const [lieferschein] = await sql<
      { id: string }[]
    >`insert into delivery_notes (number, number_year, number_counter, issue_date, order_confirmation_id, document, pdf)
      values ('LS-2025-001', 2025, 1, '2025-01-12', ${bestaetigung!.id}, '{}', ${bestand}) returning id`;
    return { hash, rechnung: rechnung!.id, angebot: angebot!.id, mahnung: mahnung!.id, bestaetigung: bestaetigung!.id, lieferschein: lieferschein!.id };
  }

  it("Bestand: das PDF kommt weiter aus der Spalte; ohne Datei im Speicher meldet die Vollprüfung nichts", async () => {
    const alt = await altbestand();
    expect(existsSync(pfad(alt.hash))).toBe(false);
    const { invoice } = (await invoices.getInvoice(alt.rechnung))!;
    expect(invoice.pdf).toEqual(bestand);
    expect((await quotes.loadQuotePdf(alt.angebot))!.pdf).toEqual(bestand);
    expect((await dunning.loadDunningPdf(alt.mahnung))!.pdf).toEqual(bestand);
    expect((await confirmations.loadOrderConfirmationPdf(alt.bestaetigung))!.pdf).toEqual(bestand);
    expect(Buffer.from((await notes.deliveryNoteFile(alt.lieferschein)).pdf)).toEqual(bestand);

    const result = await fileCheck.runFileCheck();
    expect(result).toMatchObject({ files: 0, problemCount: 0 });
    // Kein Verweis auf eine Datei: Ein Beleg mit demselben Inhalt ließe sich löschen, ohne dass der Bestand etwas verliert
    expect(await inUse(alt.hash)).toBe(false);
    expect(await befunde(alt.rechnung, alt.angebot, alt.mahnung, alt.bestaetigung, alt.lieferschein)).toEqual([]);
  });
});
