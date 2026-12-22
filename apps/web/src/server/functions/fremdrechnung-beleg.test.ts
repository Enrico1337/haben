import { buildEInvoice } from "@haben/dokumente";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sampleDocument } from "../../../../../packages/dokumente/src/samples.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../test-db.ts";

/* Die Server Functions mit ersetzter HTTP-Laufzeit gegen Postgres: Storno und Korrektur aus dem Fremdsystem, die auch als Beleg hereinkamen */
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: (pruefen: (wert: unknown) => unknown) => ({
        handler: (h: (args: { data: unknown; context: unknown }) => unknown) => async (args: { data: unknown; context: unknown }) =>
          h({ ...args, data: pruefen(args.data) }),
      }),
    }),
  }),
}));
vi.mock("../middleware.ts", () => ({ authMiddleware: {} }));

type Aufruf = (args: { data: FormData; context: unknown }) => Promise<{ id: string }>;

describe.skipIf(!testDatabaseUrl)("Storno und Korrektur hochladen erledigt den Beleg derselben Datei (Postgres, #3543)", () => {
  let sql: postgres.Sql;
  let belege: typeof import("../modules/belege/index.ts");
  let fns: typeof import("./fremdrechnung.ts");
  let contacts: typeof import("../modules/stammdaten/contacts.ts");
  const actor = "test-user";
  const context = { user: { id: actor } };
  const bezug = { number: "2026-034", issueDate: "2026-10-02" };

  beforeAll(async () => {
    sql = await setupTestDb();
    belege = await import("../modules/belege/index.ts");
    fns = await import("./fremdrechnung.ts");
    contacts = await import("../modules/stammdaten/contacts.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma() {
    await leeren(sql)`truncate inbox_outgoing, recurring_documents, document_amounts, documents, write_offs, allocations, journal_lines, journal_entries,
      invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, skonto)
      values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', 'rechnung@mustermann.example', '+49 30 1234567', '13/345/67890',
              'DE123456789', 'BE', 'DE89370400440532013000', 'soll', 'SKR04', 14, '[]'::jsonb)`;
    const kunde = { kundennummer: "", name: "Musterkunde GmbH", strasse: "Marktplatz 3", plz: "93047", ort: "Regensburg", land: "DE" };
    return (await contacts.createContact(actor, { ...kunde, email: "", ustId: "", iban: "", leitwegId: "", defaultFormat: null })).id;
  }

  const senden = (fn: unknown, pdf: Uint8Array, feld: string, angaben: unknown) => {
    const data = new FormData();
    data.set("file", new File([new Uint8Array(pdf)], `${feld}.pdf`, { type: "application/pdf" }));
    data.set(feld, JSON.stringify(angaben));
    return (fn as Aufruf)({ data, context });
  };

  const grund = async (id: string) => (await sql`select abgelegt_grund from documents where id = ${id}`)[0]!.abgelegt_grund;

  it.each(["storno", "korrektur"] as const)(
    "legt den offenen Beleg ab: %s",
    async (art) => {
      const contactId = await firma();
      const zeile = { description: "Teil", quantity: 1000, unit: "Psch.", unitPrice: 10_000, taxRate: 1900 } as const;
      const rechnung = (await buildEInvoice(sampleDocument())).pdf;
      const minderung = (await buildEInvoice({ ...sampleDocument({ kind: art, ...(art === "korrektur" ? { lines: [zeile] } : {}) }), corrects: bezug })).pdf;
      const foreign = await import("../modules/rechnungen/fremdrechnung.ts");
      const { id: invoiceId } = await senden(fns.adoptForeignInvoiceFn, rechnung, "rechnung", {
        ...(await foreign.foreignInvoiceProposal({ bytes: rechnung, filename: "r.pdf", mimeType: "application/pdf" })),
        contactId,
      });
      const { id: belegId } = await belege.uploadDocument(actor, { bytes: minderung, filename: `${art}.pdf` });
      expect(await grund(belegId)).toBeNull();
      const vorschlag = await foreign.foreignInvoiceProposal({ bytes: minderung, filename: `${art}.pdf`, mimeType: "application/pdf" });
      await senden(art === "storno" ? fns.adoptForeignCancellationFn : fns.adoptForeignCorrectionFn, minderung, art, {
        invoiceId,
        number: vorschlag.number,
        issueDate: vorschlag.issueDate,
      });
      expect(await grund(belegId)).toBe("ausgangsrechnung");
    },
    60_000,
  );
});
