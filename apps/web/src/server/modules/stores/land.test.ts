import type { StoreSettlement } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { pdfOf } from "../../test-erzeugtes-pdf.ts";
import type { ApiRequest } from "../api/http.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

vi.mock("../../../lib/land.ts", async () => {
  const { LAND_DE } = await import("@haben/core");
  return {
    land: {
      ...LAND_DE,
      inland: "NL",
      firmenPlz: { muster: /^(\d{4})?$/, meldung: "PLZ hat vier Ziffern" },
      eigeneUstId: { muster: /^TEST\d$/, meldung: "Kennung hat die Form TEST1", beispiel: "TEST1", formatieren: (wert: string) => wert, fehler: () => null },
    },
  };
});

const tag = "2026-09-30";
const actor = "land-test";
const abrechnung: StoreSettlement = {
  reference: "land-2026-09",
  period: "2026-09",
  periodFrom: "2026-09-01",
  periodTo: tag,
  currency: "EUR",
  net: 10_000,
  euro: 10_000,
  rate: null,
  parts: [],
  lines: 1,
};
const anfrage = (body: unknown, params = {}): ApiRequest => ({
  actor,
  body,
  params,
  query: {},
  baseUrl: "https://haben.example",
  today: tag,
  tokenName: actor,
  finalizeSource: null,
  finalizeUnpaid: false,
  tokenId: "",
  scopes: [],
});

describe.skipIf(!testDatabaseUrl)("Installation mit abweichenden Ländervorgaben (Postgres)", () => {
  let sql: postgres.Sql;
  let firma: typeof import("../stammdaten/company.ts");
  let api: typeof import("../api/contacts.ts");
  let stores: typeof import("./connections.ts");
  let drafts: typeof import("./drafts.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into company (id, name, strasse, plz, ort, email, ust_id, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '1234', 'Testort', 'rechnung@example.com', 'TEST1', 'DE89370400440532013000', 'soll', 'SKR04')`;
    const { encrypt } = await import("../../crypto.ts");
    await sql`insert into store_connections (store, config, ciphertext, fetch_from)
      values ('googleplay', '{"store":"googleplay","bucket":"test"}', ${encrypt(Buffer.from("Testschlüssel"))}, '2026-09-01')`;
    firma = await import("../stammdaten/company.ts");
    api = await import("../api/contacts.ts");
    stores = await import("./connections.ts");
    drafts = await import("./drafts.ts");
    rechnungen = await import("../rechnungen/index.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  it("verwendet dieselbe PLZ-Regel für beide Firmenanschriften und das konfigurierte UID-Format am Server", async () => {
    const company = await firma.loadCompany();
    const anschrift = { ...company, plz: " 1234 ", postanschriftPlz: " 4567 ", postanschriftStrasse: "Postfach 9", postanschriftOrt: "Testort" };
    expect(firma.companySchema.parse(anschrift)).toMatchObject({ plz: "1234", postanschriftPlz: "4567", ustId: "TEST1" });
    expect(firma.companySchema.safeParse({ ...company, plz: "", ustId: "" }).success).toBe(true);
    const falsch = firma.companySchema.safeParse({ ...anschrift, plz: "10115", postanschriftPlz: "10115", ustId: "DE136695976" });
    expect(falsch.error?.issues.map(({ path }) => path)).toEqual([["plz"], ["postanschriftPlz"], ["ustId"]]);
  });

  it("speichert die REST-Vorgabe NL und bewahrt ein ausdrücklich angegebenes DE auch bei späterem PATCH", async () => {
    for (const inland of [undefined, "DE"]) {
      const result = await api.createContactHandler(anfrage({ name: `Kontakt ${inland ?? "mit Vorgabe"}`, ...(inland ? { land: inland } : {}) }));
      expect(result).toMatchObject({ status: 201, body: { land: inland ?? "NL" } });
      const [kontakt] = await sql`select id, land from contacts where name = ${`Kontakt ${inland ?? "mit Vorgabe"}`}`;
      expect(kontakt?.land).toBe(inland ?? "NL");
      const antwort = await api.updateContactHandler(anfrage({ name: "Geänderter Kontakt" }, { id: kontakt!.id }));
      expect(antwort).toMatchObject({ status: 200, body: { land: inland ?? "NL" } });
    }
  });

  it("verwendet dasselbe Inland für Store-Auswahl, Speicherung und Entwurf", async () => {
    expect(["NL", "FR", "CH"].map((land) => drafts.storeTreatment(land))).toEqual([null, "reverse_charge", "drittland"]);
    const [nl, fr] = await sql`insert into contacts (name, land, strasse, plz, ort, ust_id) values
      ('Inland Store', 'NL', 'Musterweg 1', '1234 AB', 'Testort', ''),
      ('EU Store', 'FR', 'Rue Exemple 1', '75001', 'Paris', 'FR40303265045') returning id`;
    const auswahl = (await stores.storeContactChoices()).map(({ id }) => id);
    expect(auswahl).not.toContain(nl!.id);
    expect(auswahl).toContain(fr!.id);
    await expect(stores.setStoreContact(actor, { store: "googleplay", contactId: nl!.id })).rejects.toThrow(/im Ausland/);
    await sql`update store_connections set config = jsonb_set(config, '{contactId}', to_jsonb(${nl!.id}::text)) where store = 'googleplay'`;
    expect(await drafts.createSettlementDrafts(actor, "googleplay", [abrechnung], tag)).toEqual({
      created: 0,
      messages: [expect.stringContaining("sitzt im Inland (Niederlande)")],
    });
    await stores.setStoreContact(actor, { store: "googleplay", contactId: fr!.id });
    expect(await drafts.createSettlementDrafts(actor, "googleplay", [abrechnung], tag)).toMatchObject({ created: 1 });
    const [draft] = await sql`select id, tax_treatment, contact_id from invoices where external_id = ${abrechnung.reference}`;
    expect(draft).toMatchObject({ tax_treatment: "reverse_charge", contact_id: fr!.id });

    const ort = (country: string) => ({ exemption: null, ancillary: null, foreignPlace: { country, noForeignVat: true }, assetDisposal: false });
    await sql`update invoices set tax_details = ${JSON.stringify(ort("NL"))}::jsonb where id = ${draft!.id}`;
    const ortFehler = "Der tatsächliche Leistungsort passt nicht zur gewählten EU-/Drittland-Behandlung";
    expect(await rechnungen.finalizeIssues(draft!.id)).toContain(ortFehler);
    await sql`update invoices set tax_details = ${JSON.stringify(ort("FR"))}::jsonb where id = ${draft!.id}`;
    expect(await rechnungen.finalizeIssues(draft!.id)).not.toContain(ortFehler);

    const final = await rechnungen.finalizeInvoice(actor, draft!.id, kleinunternehmerStand);
    expect(final.seller?.land).toBe("NL");
    // CII: CountryID der Ausstelleranschrift (BT-40) und der Käuferanschrift (BT-55).
    const aussteller = final.xml?.match(/<ram:SellerTradeParty>[\s\S]*?<\/ram:SellerTradeParty>/)?.[0];
    const kaeufer = final.xml?.match(/<ram:BuyerTradeParty>[\s\S]*?<\/ram:BuyerTradeParty>/)?.[0];
    expect(aussteller?.match(/<ram:PostalTradeAddress>[\s\S]*?<\/ram:PostalTradeAddress>/)?.[0]).toContain("<ram:CountryID>NL</ram:CountryID>");
    expect(kaeufer?.match(/<ram:PostalTradeAddress>[\s\S]*?<\/ram:PostalTradeAddress>/)?.[0]).toContain("<ram:CountryID>FR</ram:CountryID>");
    const { withCurrentSeller } = await import("../rechnungen/invoice-document.ts");
    const damals = { ...final.seller!, land: "DE" };
    expect(withCurrentSeller(damals, await firma.loadCompany()).land).toBe("DE");
    expect(damals.land).toBe("DE");

    const pdfVorher = await pdfOf(final);
    await api.updateContactHandler(anfrage({ name: "Store mit geändertem Namen" }, { id: fr!.id }));
    const [gespeichert] = await sql`select seller, buyer, pdf, pdf_sha256, xml from invoices where id = ${final.id}`;
    expect(gespeichert).toMatchObject({
      seller: { land: "NL" },
      buyer: { land: "FR", name: "EU Store" },
      pdf: final.pdf,
      pdf_sha256: final.pdfSha256,
      xml: final.xml,
    });
    expect(await pdfOf({ pdf: gespeichert!.pdf, pdfSha256: gespeichert!.pdf_sha256 })).toEqual(pdfVorher);
    expect(await sql`select land from contacts where id = ${fr!.id}`).toEqual([{ land: "FR" }]);
  });
});
