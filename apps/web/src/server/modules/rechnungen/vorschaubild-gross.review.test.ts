import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LeseAnfrage } from "../../lese-route.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

const konto = vi.hoisted(() => ({ rolle: null as string | null }));
vi.mock("../../rollen.ts", () => ({
  pruefeZugriff: async () => (konto.rolle ? { id: "nutzer-1", role: konto.rolle } : new Response("Nicht angemeldet", { status: 401 })),
}));

// Anders als der Test des PR mit dem echten PDF-Leser: Angriffe und Grenzen der Route mit ?gross
describe.skipIf(!testDatabaseUrl)("Review #3666: /api/vorschaubild/rechnung/<id>?gross mit echtem PDF (Postgres)", () => {
  let sql: postgres.Sql;
  let rechnung: string;
  let entwurf: string;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    const invoices = await import("./index.ts");
    const stammdaten = await import("../stammdaten/index.ts");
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
    const neu = () =>
      invoices.createDraft(actor, {
        contactId: contact.id,
        issueDate: "2026-09-01",
        serviceFrom: null,
        serviceTo: null,
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 1900 }],
      });
    rechnung = (await invoices.finalizeInvoice(actor, (await neu()).id, kleinunternehmerStand)).id;
    entwurf = (await neu()).id;
  }, 60_000);

  afterAll(async () => {
    const { schliesseBelegseiten } = await import("../belege/index.ts");
    schliesseBelegseiten();
    await sql?.end();
  });

  async function hole(art: string, id: string, suche: string) {
    const { Route } = await import("../../../routes/api/vorschaubild/$art.$id.ts");
    const { handlers } = Route.options.server as { handlers: { GET: (args: LeseAnfrage<"art" | "id">) => Promise<Response> } };
    return handlers.GET({ request: new Request(`http://localhost/api/vorschaubild/${art}/${id}${suche}`), params: { art, id } });
  }

  it("ohne Anmeldung kein Bild", async () => {
    konto.rolle = null;
    expect((await hole("rechnung", rechnung, "?gross")).status).toBe(401);
  });

  it.each(["inhaber", "steuerberatung"])(
    "%s: ein größeres Bild als ohne ?gross, mit Schutzangaben",
    async (rolle) => {
      konto.rolle = rolle;
      const klein = await hole("rechnung", rechnung, "");
      const gross = await hole("rechnung", rechnung, "?gross");
      expect([klein.status, gross.status]).toEqual([200, 200]);
      expect(gross.headers.get("Content-Type")).toMatch(/^image\/(png|jpeg)$/);
      expect(gross.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(gross.headers.get("Cache-Control")).toBe("private, no-store");
      // Breite aus dem Kopf des PNG (IHDR): Die Liste braucht 160 px, das Panel eine lesbare Seite mit 1000 px
      const breite = async (r: Response) => Buffer.from(await r.arrayBuffer()).readUInt32BE(16);
      expect(await breite(klein)).toBeLessThanOrEqual(160);
      const pixel = await breite(gross);
      expect(pixel).toBeGreaterThanOrEqual(990);
      expect(pixel).toBeLessThanOrEqual(1010);
    },
    30_000,
  );

  it("Entwurf, unbekannte und kaputte ID: 404", async () => {
    konto.rolle = "inhaber";
    for (const id of [entwurf, "00000000-0000-4000-8000-000000000000", "../beleg", "1' or '1'='1"])
      expect((await hole("rechnung", id, "?gross")).status).toBe(404);
    expect((await hole("company", rechnung, "?gross")).status).toBe(404);
  });

  it("viele Anfragen zugleich nach derselben Rechnung rendern einmal und laufen nicht in die Grenze je Nutzer", async () => {
    konto.rolle = "inhaber";
    const status = await Promise.all(Array.from({ length: 40 }, async () => (await hole("rechnung", rechnung, "?gross=99999")).status));
    expect(new Set(status)).toEqual(new Set([200]));
  }, 30_000);
});
