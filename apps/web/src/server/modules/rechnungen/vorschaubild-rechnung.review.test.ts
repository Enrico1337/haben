import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeseAnfrage } from "../../lese-route.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

const gross = vi.hoisted(() => ({ ausgelastet: false }));
vi.mock("../../rollen.ts", () => ({ pruefeZugriff: async () => ({ id: "nutzer-1", role: "inhaber" }) }));
// Statt des Bildes gibt die Umwandlung das PDF zurück, das sie bekommt: So zeigt die Antwort, welche Datei sie gelesen hat
vi.mock("../belege/index.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../belege/index.ts")>()),
  vorschaubild: async (_schluessel: string, laden: () => Promise<Uint8Array>) => laden(),
  // Die lesbare erste Seite (?gross) nennt davor, für wen sie erzeugt wurde
  ersteSeite: async (nutzer: string, _schluessel: string, laden: () => Promise<Buffer>) =>
    gross.ausgelastet ? "ausgelastet" : { typ: "image/webp", bytes: Buffer.concat([Buffer.from(`${nutzer}:`), await laden()]) },
}));

/*
 * TDD-Review zu #2897 (Gegenprobe): Das Vorschaubild einer festgeschriebenen Rechnung (/api/vorschaubild/rechnung/<id>)
 * entsteht aus ihrem PDF, seit #2835 aus dem Dokumentenspeicher. Zu dieser Route gab es keinen Test.
 */
describe.skipIf(!testDatabaseUrl)("Vorschaubild einer Rechnung aus dem Dokumentenspeicher (Postgres, #2835)", () => {
  let sql: postgres.Sql;
  let invoices: typeof import("./index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let storage: typeof import("../../storage.ts");
  let contactId: string;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("./index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    storage = await import("../../storage.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, invoice_lines, invoices, recurring_invoices, invoice_number_counters,
      contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 123456',
              '198/113/10010', 'DE123456789', 'BY', 'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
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

  async function festgeschrieben() {
    const draft = await invoices.createDraft(actor, {
      contactId,
      issueDate: "2026-09-01",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 1900 }],
    });
    return { draft, finalize: () => invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand) };
  }
  async function hole(id: string, suche = "") {
    const { Route } = await import("../../../routes/api/vorschaubild/$art.$id.ts");
    const { handlers } = Route.options.server as { handlers: { GET: (args: LeseAnfrage<"art" | "id">) => Promise<Response> } };
    return handlers.GET({ request: new Request(`http://localhost/api/vorschaubild/rechnung/${id}${suche}`), params: { art: "rechnung", id } });
  }

  it("liefert das Bild einer neu festgeschriebenen Rechnung aus ihrem PDF im Dokumentenspeicher", async () => {
    const final = await (await festgeschrieben()).finalize();
    expect(final.pdf).toBeNull();
    const response = await hole(final.id);
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(await storage.loadFile(final.pdfSha256!))).toBe(true);
  });

  it("mit ?gross dieselbe Seite lesbar groß, erzeugt für den angemeldeten Nutzer, mit denselben Schutzangaben", async () => {
    const final = await (await festgeschrieben()).finalize();
    const response = await hole(final.id, "?gross");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/webp");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Security-Policy")).toBe("sandbox; default-src 'none'");
    const pdf = await storage.loadFile(final.pdfSha256!);
    expect(Buffer.from(await response.arrayBuffer()).equals(Buffer.concat([Buffer.from("nutzer-1:"), pdf]))).toBe(true);
  });

  it("mit ?gross: ein Entwurf hat kein Bild, ein voller Leser bittet zu warten", async () => {
    const { draft, finalize } = await festgeschrieben();
    expect((await hole(draft.id, "?gross")).status).toBe(404);
    const final = await finalize();
    gross.ausgelastet = true;
    try {
      expect((await hole(final.id, "?gross")).status).toBe(429);
    } finally {
      gross.ausgelastet = false;
    }
  });
});
