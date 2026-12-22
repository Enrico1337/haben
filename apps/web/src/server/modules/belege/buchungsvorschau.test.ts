import type { ExpenseCategory } from "@haben/core";
import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { LAUT_BELEG } from "./laut-beleg.ts";
import { mitKontierung } from "./test-kontierung.ts";

/*
 * „So wird gebucht“ (#1975): Die Vorschau rechnet aus dem Stand des Formulars dieselben Zeilen, die das Buchen schreibt,
 * ohne zu speichern. Telefonrechnung wie im Entwurf: Tarif 29,40 €, Datenoption 8,32 €, Ausland 0,85 € netto zu 19 %,
 * der Tarif mit 14,00 € brutto privat (11,76 € netto, 2,24 € Steuer).
 */

const KONTEN = {
  SKR03: { telefon: "4920", internet: "4925", vorsteuer: "1576", privat: "1800", verbindlichkeiten: "1600" },
  SKR04: { telefon: "6805", internet: "6810", vorsteuer: "1406", privat: "2100", verbindlichkeiten: "3300" },
} as const;

describe.skipIf(!testDatabaseUrl)("Buchungsvorschau eines Belegs (Postgres, #1975)", () => {
  let documents: typeof import("./documents.ts");
  let vorschau: typeof import("./buchungsvorschau.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    vorschau = await import("./buchungsvorschau.ts");
  }, 30_000);

  afterEach(() => vi.useRealTimers());

  afterAll(async () => {
    await sql?.end();
  });

  async function reset(kontenrahmen: "SKR03" | "SKR04") {
    await leeren(sql)`truncate document_cancellations, write_offs, allocations, cash_entries, journal_lines, journal_entries,
      document_splits, document_amounts, documents, exchange_rates, year_closings, cost_centers, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'soll', ${kontenrahmen}, false)`;
  }

  type Eingabe = Parameters<typeof documents.updateDocument>[2];

  const position = (category: ExpenseCategory, net: number, extra: { tax?: number; parentId?: number; description?: string; kost1Id?: string } = {}) => ({
    category,
    taxRate: 1900,
    net,
    tax: extra.tax ?? null,
    description: extra.description ?? "",
    parentId: extra.parentId ?? null,
    ...(extra.kost1Id ? { kost1Id: extra.kost1Id } : {}),
  });

  const eingabe = (fall: Partial<Eingabe> = {}) =>
    ({
      supplierName: "Funknetz Mobil GmbH",
      supplierUstId: "",
      invoiceNumber: `MF-${seq}`,
      documentDate: "2026-11-04",
      dueDate: null,
      category: null,
      ownAccountId: null,
      payment: "bank",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      positions: [
        position("telefon", 2_940 - 1_176, { description: "Tarif Business M" }),
        position("internet", 832, { description: "Datenoption 10 GB" }),
        position("telefon", 85, { description: "Verbindungen Ausland" }),
        position("privatentnahme", 1_176, { tax: 224, parentId: 1 }),
      ],
      amounts: [{ taxRate: 1900, net: 0, tax: 733 }],
      statedGross: 4_590,
      ...fall,
    }) as Eingabe;

  async function beleg(fall: Partial<Eingabe> = {}) {
    seq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, seq % 256, Math.floor(seq / 256), 72]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `vorschau-${seq}.jpg` });
    await documents.updateDocument(actor, id, mitKontierung(eingabe(fall)));
    return id;
  }

  /** Die Buchungen zum Beleg wie im Journal: Beleg und getrennte Zahlung, je mit Tag und Zeilen mit Betrag */
  const gebucht = async (id: string) => {
    const zeilen = await sql<{ art: string; date: string; account: string; debit: string; credit: string }[]>`
      select e.source_type as art, e.date::text as date, l.account, l.debit, l.credit
      from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_type in ('document', 'belegzahlung') and e.source_id = ${id}`;
    return zeilen
      .map((l) => ({ art: l.art === "document" ? "beleg" : "zahlung", datum: l.date, account: l.account, debit: Number(l.debit), credit: Number(l.credit) }))
      .filter((l) => l.debit !== 0 || l.credit !== 0);
  };

  /** Das Journal hält keine Reihenfolge der Zeilen fest */
  const sortiert = <Z extends { account: string; debit: number; datum?: string }>(zeilen: Z[]) =>
    [...zeilen].sort((a, b) => (a.datum ?? "").localeCompare(b.datum ?? "") || a.account.localeCompare(b.account) || a.debit - b.debit);

  /** Alle Zeilen der Vorschau flach, wie gebucht() sie liefert */
  const flach = (ergebnis: Awaited<ReturnType<typeof vorschau.buchungsvorschau>>) => {
    if (!("buchungen" in ergebnis)) throw new Error(ergebnis.problem);
    return ergebnis.buchungen.flatMap((b) => b.zeilen.map(({ account, debit, credit }) => ({ art: b.art, datum: b.datum, account, debit, credit })));
  };

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    it(`zeigt genau die Zeilen, die das Buchen schreibt, mit Namen (${kontenrahmen})`, async () => {
      await reset(kontenrahmen);
      const k = KONTEN[kontenrahmen];
      const id = await beleg();
      const ergebnis = await vorschau.buchungsvorschau(id, mitKontierung(eingabe()));
      const zeilen = flach(ergebnis);
      await documents.bookDocument(actor, id);
      expect(sortiert(zeilen)).toEqual(sortiert(await gebucht(id)));
      // Aufwand nur betrieblich, Vorsteuer ohne den privaten Teil, die Entnahme brutto
      const soll = (account: string) => zeilen.filter((z) => z.account === account).reduce((s, z) => s + z.debit, 0);
      expect(soll(k.telefon)).toBe(1_764 + 85);
      expect(soll(k.internet)).toBe(832);
      expect(soll(k.vorsteuer)).toBe(733 - 224);
      expect(soll(k.privat)).toBe(1_400);
      expect(zeilen.find((z) => z.account === k.verbindlichkeiten)).toMatchObject({ credit: 4_590, debit: 0 });
      if (!("buchungen" in ergebnis)) throw new Error(ergebnis.problem);
      expect(ergebnis.buchungen[0]!.zeilen.find((z) => z.account === k.vorsteuer)?.name).toMatch(/Vorsteuer/);
    });
  }

  it("rechnet mit dem Stand des Formulars und speichert nichts", async () => {
    await reset("SKR03");
    const id = await beleg();
    const [vorher] = await sql<{ updated_at: Date }[]>`select updated_at from documents where id = ${id}`;
    const ergebnis = await vorschau.buchungsvorschau(
      id,
      mitKontierung(eingabe({ positions: [position("internet", 10_000)], amounts: [{ taxRate: 1900, net: 0, tax: 1_900 }] })),
    );
    expect(ergebnis).toEqual({
      kontenrahmen: "SKR03",
      buchungen: [
        {
          datum: "2026-11-04",
          art: "beleg",
          zeilen: [
            { account: "4925", name: expect.any(String), debit: 10_000, credit: 0 },
            { account: "1576", name: expect.any(String), debit: 1_900, credit: 0 },
            { account: "1600", name: expect.any(String), debit: 0, credit: 11_900 },
          ],
        },
      ],
      hinweis: null,
    });
    const [nachher] = await sql<{ updated_at: Date }[]>`select updated_at from documents where id = ${id}`;
    expect(nachher!.updated_at).toEqual(vorher!.updated_at);
    expect(await sql`select 1 from document_splits where document_id = ${id} and category = 'internet' and net = 10000`).toHaveLength(0);
  });

  it("nennt den Grund, wenn sich so nicht buchen lässt", async () => {
    await reset("SKR03");
    const id = await beleg();
    const ergebnis = await vorschau.buchungsvorschau(
      id,
      mitKontierung(
        eingabe({
          reverseCharge: "ig_erwerb",
          positions: [position("wareneinkauf", 10_000), position("buero", 5_000)],
          amounts: [{ taxRate: 1900, net: 0, tax: 0 }],
        }),
      ),
    );
    expect(ergebnis).toEqual({ problem: expect.stringMatching(/Erwerb/) });
  });

  it("§ 13b privat bezahlt: Beleg zum Tag der Entstehung, die Zahlung als eigene Buchung zum Belegdatum (#2147)", async () => {
    await reset("SKR04");
    const fall: Partial<Eingabe> = {
      payment: "privat",
      reverseCharge: "eu",
      serviceFrom: "2026-10-01",
      serviceTo: "2026-10-31",
      positions: [position("software", 100_000)],
      amounts: [{ taxRate: 1900, net: 0, tax: 0 }],
      statedGross: 100_000,
    };
    const id = await beleg(fall);
    const ergebnis = await vorschau.buchungsvorschau(id, mitKontierung(eingabe(fall)));
    const zeilen = flach(ergebnis);
    expect(zeilen.filter((z) => z.art === "zahlung")).toEqual([
      { art: "zahlung", datum: "2026-11-04", account: KONTEN.SKR04.verbindlichkeiten, debit: 100_000, credit: 0 },
      { art: "zahlung", datum: "2026-11-04", account: expect.any(String), debit: 0, credit: 100_000 },
    ]);
    expect(new Set(zeilen.filter((z) => z.art === "beleg").map((z) => z.datum))).toEqual(new Set(["2026-10-31"]));
    await documents.bookDocument(actor, id);
    expect(sortiert(zeilen)).toEqual(sortiert(await gebucht(id)));
  });

  it("privat bezahlt mit „Bezahlt am“: Beleg am Belegdatum, die Zahlung an diesem Tag (#3625)", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-05T12:00:00Z") });
    await reset("SKR03");
    const fall: Partial<Eingabe> = {
      documentDate: "2026-12-28",
      payment: "privat",
      paidAt: "2027-01-04",
      positions: [position("software", 100_000)],
      amounts: [{ taxRate: 1900, net: 0, tax: 19_000 }],
      statedGross: 119_000,
    };
    const id = await beleg(fall);
    const ergebnis = await vorschau.buchungsvorschau(id, mitKontierung(eingabe(fall)));
    const zeilen = flach(ergebnis);
    expect(new Set(zeilen.filter((z) => z.art === "beleg").map((z) => z.datum))).toEqual(new Set(["2026-12-28"]));
    expect(zeilen.filter((z) => z.art === "zahlung").map((z) => z.datum)).toEqual(["2027-01-04", "2027-01-04"]);
    await documents.bookDocument(actor, id);
    expect(sortiert(zeilen)).toEqual(sortiert(await gebucht(id)));
  });

  it("mit Kostenstellen rechnet sie in der Transaktion ohne Schreibrecht und mit den Codes im Buchungssatz", async () => {
    await reset("SKR03");
    await sql`insert into cost_centers (dimension, code, name, created_by) values ('kost1', 'A', 'Fahrzeug A', 'test')`;
    const [kostA] = await sql<{ id: string }[]>`select id from cost_centers where code = 'A'`;
    const fall = { positions: [position("internet", 10_000, { kost1Id: kostA!.id })], amounts: [{ taxRate: 1900, net: 0, tax: 1_900 }], statedGross: 11_900 };
    const id = await beleg(fall);
    const ergebnis = await vorschau.buchungsvorschau(id, mitKontierung(eingabe(fall)));
    const zeilen = flach(ergebnis);
    await documents.bookDocument(actor, id);
    expect(sortiert(zeilen)).toEqual(sortiert(await gebucht(id)));
  });

  it("nennt die Freigabe der Vorsteuer, wenn die Leistung erst nach dem Buchen ausgeführt wird (#693)", async () => {
    await reset("SKR03");
    const fall = { serviceFrom: "2026-12-01", serviceTo: "2026-12-31" };
    const id = await beleg(fall);
    expect(await vorschau.buchungsvorschau(id, mitKontierung(eingabe(fall)))).toMatchObject({ hinweis: expect.stringMatching(/Ausführung der Leistung/) });
  });

  it("Review: im abgeschlossenen Jahr nennt sie den Grund statt Zeilen, wie das Buchen ablehnt", async () => {
    await reset("SKR03");
    const id = await beleg();
    await sql`insert into year_closings (year) values (2026)`;
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/2026 ist abgeschlossen/);
    expect(await vorschau.buchungsvorschau(id, mitKontierung(eingabe()))).toEqual({ problem: expect.stringMatching(/2026 ist abgeschlossen/) });
  });

  it("Review: bar aus der leeren Kasse nennt sie den Grund statt Zeilen, wie das Buchen ablehnt", async () => {
    await reset("SKR03");
    const id = await beleg({ payment: "kasse" });
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/Kassenbestand/);
    expect(await vorschau.buchungsvorschau(id, mitKontierung(eingabe({ payment: "kasse" })))).toEqual({ problem: expect.stringMatching(/Kassenbestand/) });
  });

  it("ohne Belegdatum nennt sie, was zum Buchen fehlt", async () => {
    await reset("SKR03");
    const id = await beleg();
    expect(await vorschau.buchungsvorschau(id, mitKontierung(eingabe({ documentDate: null })))).toEqual({
      problem: expect.stringMatching(/^Noch nicht bereit: .*Belegdatum/),
    });
  });

  it("ein im Formular verworfener Satz laut Beleg fällt beim Speichern aus der Auslesung, die übrigen bleiben", async () => {
    await reset("SKR03");
    const id = await beleg();
    await sql`update documents set extracted_by = 'ki', extraction = ${JSON.stringify({ [LAUT_BELEG]: { gesamt: 4_590, steuer: { 1900: 733, 700: 733 }, zeilen: true } })}::jsonb where id = ${id}`;
    await documents.updateDocument(actor, id, mitKontierung(eingabe({ lautBelegVerworfen: [700] })));
    const [doc] = await sql<{ extraction: Record<string, unknown> }[]>`select extraction from documents where id = ${id}`;
    expect(doc!.extraction[LAUT_BELEG]).toEqual({ gesamt: 4_590, steuer: { 1900: 733 }, zeilen: true });
  });
});
