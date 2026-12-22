import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abweichendeSteuer, positionenAusDetail } from "../../../routes/_app/belege/-beleg-laden.ts";
import { positionenFuerSpeichern, saetzeDerPositionen } from "../../../routes/_app/belege/-beleg-positionen.ts";
import { anteilVon, entnahmeVon, prozentAnzeige } from "../../../routes/_app/belege/-beleg-privatanteil.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "./test-kontierung.ts";

// Ein Entwurf von vor #3608 (0 € Steuer an jeder Position des Satzes) wird dupliziert, ohne ihn vorher zu öffnen und zu
// speichern. Beispiel aus dem Issue: 59,99 € mit 70 % privat und −30,00 € zu 19 %

describe.skipIf(!testDatabaseUrl)("Beleg mit Plus und Minus duplizieren (Postgres)", () => {
  let documents: typeof import("./index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let datei = 0;
  const jpeg = () => ({
    bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, ++datei, 36, 8]),
    filename: `funknetz-${datei}.jpg`,
  });

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./index.ts");
    await leeren(sql)`truncate journal_lines, journal_entries, document_splits, document_amounts, documents, company cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, rechtsform) values (1, 'Testfirma', 'ist', 'SKR03', 'einzelunternehmen')`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** `steuer` des Satzes: 0 €, wenn der Beleg mit den falsch angezeigten Beträgen noch einmal gespeichert wurde */
  async function alterEntwurf(steuer = 479): Promise<string> {
    const { id } = await documents.uploadDocument(actor, jpeg());
    const [position, entnahme, abzug] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await sql`insert into document_amounts (document_id, tax_rate, net, tax) values (${id}, 1900, 2520, ${steuer})`;
    await sql`insert into document_splits (id, document_id, position, category, tax_rate, net, tax, parent_id) values
      (${position}, ${id}, 1, 'telefon', 1900, 1513, 0, null),
      (${entnahme}, ${id}, 2, 'privatentnahme', 1900, 3528, 0, ${position}),
      (${abzug}, ${id}, 3, 'telefon', 1900, -2521, 0, null)`;
    return id;
  }

  const kopieVon = async (id: string) => (await documents.duplicateDocument(actor, id, jpeg())).id;

  async function formular(id: string) {
    const { positionen, amounts } = (await documents.getDocument(id))!;
    expect(abweichendeSteuer(positionen, amounts, false, false)).toEqual([]);
    return positionenAusDetail(positionen, amounts, false, "brutto");
  }

  it.each([479, 0])("das Duplikat zeigt dieselben Beträge und denselben Privatanteil wie sein Original (Steuer des Satzes %i Cent)", async (steuer) => {
    const anzeige = async (id: string) => {
      const positionen = await formular(id);
      return positionen
        .filter((p) => p.parentKey === null)
        .map((p) => {
          const anteil = anteilVon(positionen, p.key);
          return anteil ? [p.betrag, prozentAnzeige(p, anteil, "brutto").text, entnahmeVon(positionen, anteil, "brutto")] : [p.betrag];
        });
    };
    // 70 % von 59,99 € sind 41,99 €: 35,28 € netto und 6,71 € Steuer
    const eingegeben = [["59,99", "70", { net: 3_528, tax: 671 }], ["-30,00"]];
    const id = await alterEntwurf(steuer);
    expect(await anzeige(id)).toEqual(eingegeben);
    expect(await anzeige(await kopieVon(id))).toEqual(eingegeben);
  });

  it.each(["Original", "Duplikat"])("ohne die Minus-Position gebucht ist nur die betriebliche Vorsteuer abziehbar: %s", async (welcher) => {
    const original = await alterEntwurf();
    const id = welcher === "Original" ? original : await kopieVon(original);
    const positionen = (await formular(id)).filter((p) => p.betrag !== "-30,00");
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Funknetz Mobil GmbH",
        supplierUstId: "",
        invoiceNumber: `FN-${datei}`,
        documentDate: "2026-09-15",
        dueDate: null,
        payment: "bank",
        note: "",
        reverseCharge: null,
        currency: "EUR",
        exchangeRate: null,
        amounts: saetzeDerPositionen(positionen, {}, "brutto")!.map(({ taxRate, net, tax }) => ({ taxRate, net, tax })),
        positions: positionenFuerSpeichern(positionen, "brutto"),
      } as never),
    );
    await documents.bookDocument(actor, id);
    const zeilen = await sql`select l.account, l.debit from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_type = 'document' and e.source_id = ${id} and l.debit > 0 order by l.account`;
    // 9,58 € Steuer, davon 6,71 € privat; Entnahme 41,99 € brutto (SKR03: 1576 Vorsteuer, 1800 Privatentnahme, 4920 Telefon)
    expect(zeilen.map((z) => [z.account, z.debit])).toEqual([
      ["1576", 287],
      ["1800", 4_199],
      ["4920", 1_513],
    ]);
  });
});
