import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { dkbCsv } from "./test-kontoauszug.ts";

/* Sphäre bei Direktbuchungen im Bankabgleich (#3325): Vorschläge und Gebühren ohne eigene Auswahl */
describe.skipIf(!testDatabaseUrl)("Sphäre im Bankabgleich (Postgres, #3325)", () => {
  let sql: postgres.Sql;
  let bank: typeof import("./index.ts");
  let bestaetigen: typeof import("./bestaetigen.ts");
  const actor = "bank-sphaeren";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    bestaetigen = await import("./bestaetigen.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: string, versteuerung: string) {
    await leeren(
      sql,
    )`truncate allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, year_closings, cost_centers, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform, sphaeren)
      values (1, 'Nordlicht gGmbH', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', ${kontenrahmen}, ${versteuerung}, 'gmbh', true)`;
    await bank.importStatement(
      actor,
      dkbCsv([
        ["13.10.26", "Erika Beispiel", "Platz 1", "119,00"],
        ["14.10.26", "Erika Beispiel", "Platz 2", "119,00"],
        ["15.10.26", "Erika Beispiel", "Platz 3", "119,00"],
        ["16.10.26", "Hausbank", "Entgelt", "-3,00"],
      ]),
      null,
    );
  }
  beforeEach(() => firma("SKR03", "soll"));

  const stelle = async (code: string, sphaere: "vermoegensverwaltung" | "wirtschaftlich") =>
    (await import("../kostenstellen/index.ts")).createCostCenter(actor, { dimension: "kost1", code, name: "Platz", sphaere });
  const idVon = async (zweck: string) => (await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${zweck}`)[0]!.id;
  const erloes = async (zweck: string, kost1Id: string) =>
    bank.allocate(
      actor,
      bank.allocationSchema.parse({
        kind: "kategorie",
        transactionId: await idVon(zweck),
        amount: 119_00,
        kategorie: { kategorie: "erloese", steuersatz: 1900 },
        kost1Id,
      }),
    );
  async function vorgabe(defaultKost1Id: string) {
    const [konto] = await sql<{ id: string; name: string }[]>`select id, name from bank_accounts`;
    await bank.updateAccount(actor, { ...konto!, defaultKost1Id } as never);
  }
  async function vorschlag(zweck: string) {
    const konten = await bank.listAccounts();
    const zeilen = await bank.umsatzauswahl(konten, "offen", "", { feld: "datum", richtung: "ab" } as never);
    return zeilen.find((zeile) => zeile.purpose === zweck)!.bestaetigung;
  }
  const kost1Von = async (zweck: string) =>
    (
      await sql<{ kost1: string }[]>`select distinct l.kost1 from journal_lines l join journal_entries e on e.id = l.entry_id
        join allocations a on a.id = e.source_id join bank_transactions t on t.id = a.transaction_id where t.purpose = ${zweck} and l.kost1 is not null`
    ).map((z) => z.kost1);

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ])("%s, %s: bestätigt mit der gelernten KOST1 statt der Vorgabe des Kontos und zeigt sie", async (kontenrahmen, versteuerung) => {
    await firma(kontenrahmen, versteuerung);
    const vermoegen = await stelle("2", "vermoegensverwaltung");
    await vorgabe(await stelle("4", "wirtschaftlich"));
    await erloes("Platz 1", vermoegen);
    await erloes("Platz 2", vermoegen);
    expect(await vorschlag("Platz 3")).toMatchObject({ text: expect.stringMatching(/ · KOST1 2 Platz$/), input: { kost1Id: vermoegen } });
    await bestaetigen.bestaetigeVorschlaege(actor, [await idVon("Platz 3")]);
    expect(await kost1Von("Platz 3")).toEqual(["2"]);
  });

  it("bietet kein Bestätigen an, wenn die KOST1 wechselte", async () => {
    await erloes("Platz 1", await stelle("2", "vermoegensverwaltung"));
    await erloes("Platz 2", await stelle("4", "wirtschaftlich"));
    expect(await vorschlag("Platz 3")).toBeNull();
    await sql`update company set sphaeren = false`;
    expect(await vorschlag("Platz 3")).not.toBeNull();
  });

  it("nimmt ohne gelernte KOST1 die Vorgabe des Kontos, ohne Vorgabe gibt es kein Bestätigen", async () => {
    await sql`update company set sphaeren = false`;
    for (const zweck of ["Platz 1", "Platz 2"]) await erloes(zweck, null as never);
    await sql`update company set sphaeren = true`;
    expect(await vorschlag("Platz 3")).toBeNull();
    const kost1Id = await stelle("4", "wirtschaftlich");
    await vorgabe(kost1Id);
    expect(await vorschlag("Platz 3")).toMatchObject({ input: { kost1Id } });
  });

  it("übergeht gelernte Kostenstellen ohne Sphäre und archivierte", async () => {
    const { createCostCenter, setCostCenterArchived } = await import("../kostenstellen/index.ts");
    await sql`update company set sphaeren = false`;
    const ohne = await createCostCenter(actor, { dimension: "kost1", code: "ALT", name: "Alt", sphaere: null });
    await erloes("Platz 1", ohne);
    await sql`update company set sphaeren = true`;
    const archiviert = await stelle("2", "vermoegensverwaltung");
    await erloes("Platz 2", archiviert);
    await setCostCenterArchived(actor, archiviert, true);
    const kost1Id = await stelle("4", "wirtschaftlich");
    await vorgabe(kost1Id);
    expect(await vorschlag("Platz 3")).toMatchObject({ input: { kost1Id } });
  });

  it("Gebühr ohne Auswahl nimmt die Vorgabe des Kontos; fehlt sie oder ist sie archiviert, nennt die Meldung den Ort", async () => {
    const { setCostCenterArchived } = await import("../kostenstellen/index.ts");
    const kost1Id = await stelle("4", "wirtschaftlich");
    const transactionId = await idVon("Entgelt");
    const gebuehr = () => bank.allocate(actor, bank.allocationSchema.parse({ kind: "gebuehren", transactionId, amount: -3_00 }));
    await expect(gebuehr()).rejects.toThrow(/^Gebühr ohne Sphäre.*am Bankkonto unter „Name und Zweck“/);
    await vorgabe(kost1Id);
    await setCostCenterArchived(actor, kost1Id, true);
    await expect(gebuehr()).rejects.toThrow("Gebühr ohne Sphäre");
    await setCostCenterArchived(actor, kost1Id, false);
    await gebuehr();
    expect(await kost1Von("Entgelt")).toEqual(["4"]);
  });
});
