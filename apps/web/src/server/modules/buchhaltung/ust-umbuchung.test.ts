import { ACCOUNTS, kontenkennzahlen, type Kontenrahmen, type SaldenZeile, STEUER_KONTEN, UST_LAUFENDES_JAHR } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Der Test führt den Handler von getSaldenliste aus und ersetzt die HTTP-Laufzeit.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: () => ({ handler: (handler: unknown) => handler }),
      handler: (handler: unknown) => handler,
    }),
  }),
}));
vi.mock("../../middleware.ts", () => ({ readMiddleware: {} }));

type Zeile = [account: string, debit: number, credit: number];
type Handler = (eingabe: { data: { year: number; period: string } }) => Promise<{ rows: SaldenZeile[]; umgebuchteUst: number | null }>;

// Journal einer Kanzlei über den JSON-Eingang, Kachel „Umsatzsteuer“ auf der Seite „Konten“ (#2949). Alle Beträge sind erfunden.
describe.skipIf(!testDatabaseUrl)("Kachel Umsatzsteuer: Umbuchung auf „Umsatzsteuer laufendes Jahr“ (Postgres)", () => {
  let sql: postgres.Sql;
  let imports: typeof import("../datenimport/index.ts");
  let saldenliste: Handler;

  beforeAll(async () => {
    sql = await setupTestDb();
    imports = await import("../datenimport/index.ts");
    saldenliste = (await import("../../functions/ledger.ts")).getSaldenliste as unknown as Handler;
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function einzelunternehmen(kr: Kontenrahmen, beginnMonat = 1) {
    await leeren(
      sql,
    )`truncate accounting_transitions, year_closings, company, audit_log, audit_chain, journal_entries, external_imports, vat_returns, cash_entries cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform, wirtschaftsjahr_beginn)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', ${kr}, 'ist', 'einzelunternehmen', ${beginnMonat})`;
  }

  const buche = (kontenrahmen: Kontenrahmen, date: string, zeilen: Zeile[]) =>
    imports.runExternalImport(
      "test-user",
      {
        version: 2,
        source: "kanzlei",
        kontenrahmen,
        entries: [
          {
            kind: "journal",
            externalId: crypto.randomUUID(),
            date,
            description: "Erfundene Buchung",
            lines: zeilen.map(([account, debit, credit]) => ({ account, debit, credit })),
          },
        ],
        settlements: [],
      },
      async () => new Uint8Array(),
    );

  async function kachel(year: number, period = "jahr") {
    const data = await saldenliste({ data: { year, period } });
    return kontenkennzahlen(data.rows, data.umgebuchteUst).umsatzsteuer;
  }

  describe.each(["SKR03", "SKR04"] as const)("%s", (kr) => {
    const a = ACCOUNTS[kr];
    const ust = a.ust[1900];
    const laufend = UST_LAUFENDES_JAHR[kr];

    it("EÜR-Jahr: Eine Zahlung für Vorauszahlung und Vorjahr zusammen mindert die Zahllast um die Vorauszahlung", async () => {
      await einzelunternehmen(kr);
      await buche(kr, "2026-01-20", [
        [a.bank, 380_00, 0],
        [ust, 0, 380_00],
      ]);
      await buche(kr, "2026-03-10", [
        [a.ustVorauszahlung, 100_00, 0],
        [laufend, 50_00, 0],
        [a.bank, 0, 150_00],
      ]);
      expect(await kachel(2026)).toBe(280_00);
    }, 30_000);

    it("EÜR-Jahr: Ein Saldenvortrag mit noch nicht fälliger Umsatzsteuer ist keine Erstattung", async () => {
      await einzelunternehmen(kr);
      await buche(kr, "2026-01-01", [
        ["9000", 290_00, 0],
        [a.ustNichtFaellig[1900], 0, 190_00],
        [laufend, 0, 100_00],
      ]);
      expect(await kachel(2026)).toBe(0);
    }, 30_000);

    it("EÜR-Jahr: Eine Erstattung aus Vorsteuer bleibt nach der Umbuchung stehen", async () => {
      await einzelunternehmen(kr);
      await buche(kr, "2026-02-01", [
        [a.bank, 380_00, 0],
        [ust, 0, 380_00],
      ]);
      await buche(kr, "2026-02-02", [
        [a.vorsteuer[1900], 500_00, 0],
        [a.bank, 0, 500_00],
      ]);
      expect(await kachel(2026)).toBe(-120_00);
      await buche(kr, "2026-12-31", [
        [ust, 380_00, 0],
        [laufend, 0, 380_00],
      ]);
      await buche(kr, "2026-12-31", [
        [laufend, 500_00, 0],
        [a.vorsteuer[1900], 0, 500_00],
      ]);
      expect(await kachel(2026)).toBe(-120_00);
    }, 30_000);

    it("EÜR-Jahr: Eine Umbuchung vor dem gewählten Zeitraum zählt ab Jahresbeginn", async () => {
      await einzelunternehmen(kr);
      await buche(kr, "2026-02-01", [
        [a.bank, 380_00, 0],
        [ust, 0, 380_00],
      ]);
      await buche(kr, "2026-06-30", [
        [ust, 380_00, 0],
        [laufend, 0, 380_00],
      ]);
      for (const zeitraum of ["q1", "q2", "q3", "m6", "m12", "jahr"]) expect(await kachel(2026, zeitraum), zeitraum).toBe(380_00);
    }, 30_000);

    it("EÜR-Jahr ab Juli: Die Umbuchung zum 31.12. zählt bis zum Ende des Wirtschaftsjahres", async () => {
      await einzelunternehmen(kr, 7);
      await buche(kr, "2025-08-01", [
        [a.bank, 380_00, 0],
        [ust, 0, 380_00],
      ]);
      await buche(kr, "2025-12-31", [
        [ust, 380_00, 0],
        [laufend, 0, 380_00],
      ]);
      for (const zeitraum of ["q1", "q2", "q3", "m6", "jahr"]) expect(await kachel(2026, zeitraum), zeitraum).toBe(380_00);
      expect(await kachel(2027)).toBe(0);
    }, 30_000);

    it("Wechsel von der EÜR zur Bilanz: ab dem ersten Bilanzjahr zählt der Saldo samt Vortrag", async () => {
      await einzelunternehmen(kr);
      await buche(kr, "2025-06-01", [
        [a.bank, 190_00, 0],
        [ust, 0, 190_00],
      ]);
      await buche(kr, "2025-12-31", [
        [ust, 190_00, 0],
        [laufend, 0, 190_00],
      ]);
      await sql`insert into year_closings (year) values (2025)`;
      const { bilanzEntwurf, bilanzFestschreiben } = await import("../gewinnermittlung/index.ts");
      const { stand } = await bilanzEntwurf({ year: 2026, kind: "wechsel" }, "2027-03-01");
      const balances = [
        { account: a.bank, saldo: 190_00 },
        { account: laufend, saldo: -190_00 },
      ];
      await bilanzFestschreiben("test-user", { year: 2026, kind: "wechsel", stand, balances, corrections: [], bestaetigt: true }, "2027-03-01");
      expect([await kachel(2025), await kachel(2026)]).toEqual([190_00, 190_00]);
      await buche(kr, "2026-03-10", [
        [STEUER_KONTEN[kr].ustVorjahr, 190_00, 0],
        [a.bank, 0, 190_00],
      ]);
      expect([await kachel(2026, "m2"), await kachel(2026), await kachel(2027)]).toEqual([190_00, 0, 0]);
    }, 30_000);
  });
});
