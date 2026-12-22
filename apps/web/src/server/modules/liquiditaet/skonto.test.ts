import { readFileSync } from "node:fs";
import { wirkung } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";
import { ACTOR, dkbCsv, firma } from "./test-liquiditaet.ts";

/*
 * Verbindlichkeiten zum Skonto-Termin (#2538) gegen Postgres: Skonto aus der E-Rechnung (BT-20) nur mit dem Schalter, nur
 * auf ganz offene Belege, Vorsteuerkorrektur (§ 17 Abs. 1 Satz 2 UStG) in der geschätzten Umsatzsteuer. SKR03 mit Ist,
 * SKR04 mit Soll.
 */

/** E-Rechnung (CII) mit Skonto nach XRechnung BR-DE-18: 2 % in 7 Tagen, 1 % in 14 Tagen; `n` macht die Datei einzigartig */
const einvoice = (n: number) =>
  new TextEncoder().encode(
    `${readFileSync(new URL("../../../test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8").replace(
      "<a:SpecifiedTradePaymentTerms>",
      "<a:SpecifiedTradePaymentTerms><a:Description>#SKONTO#TAGE=7#PROZENT=2.00#\n#SKONTO#TAGE=14#PROZENT=1.00#\n</a:Description></a:SpecifiedTradePaymentTerms><a:SpecifiedTradePaymentTerms>",
    )}<!-- ${n} -->`,
  );

// Am Tag nach der Rechnung vom 15.09.2026: 2 % laufen bis 22.09.
const HEUTE = "2026-09-16";

describe.skipIf(!testDatabaseUrl)("Liquiditätsvorschau: Verbindlichkeiten zum Skonto-Termin (Postgres)", () => {
  let sql: postgres.Sql;
  let bank: typeof import("../bank/index.ts");
  let documents: typeof import("../belege/documents.ts");
  let kontext: typeof import("./kontext.ts");
  let offene: typeof import("./offene-posten.ts");
  let umsatzsteuer: typeof import("./umsatzsteuer.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("../bank/index.ts");
    documents = await import("../belege/documents.ts");
    kontext = await import("./kontext.ts");
    offene = await import("./offene-posten.ts");
    umsatzsteuer = await import("./umsatzsteuer.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Gebuchte E-Rechnung über 215,63 € (154,32 € zu 19 %, 29,90 € zu 7 %), fällig 29.09. */
  async function eRechnung(n: number) {
    const { id } = await documents.uploadDocument(ACTOR, { bytes: einvoice(n), filename: `RE-2026-081${n}.xml` });
    await documents.updateDocument(
      ACTOR,
      id,
      mitKontierung({
        supplierName: "Netzwerk Hosting GmbH",
        supplierUstId: "DE987654328",
        invoiceNumber: `RE-2026/081${n}`,
        documentDate: "2026-09-15",
        dueDate: "2026-09-29",
        category: "software",
        payment: "bank",
        note: "",
        amounts: [
          { taxRate: 1900, net: 15_432, tax: 2_932 },
          { taxRate: 700, net: 2_990, tax: 209 },
        ],
      }),
    );
    await documents.bookDocument(ACTOR, id);
    return id;
  }

  async function beleg() {
    const { id } = await documents.uploadDocument(ACTOR, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]), filename: "telekom.jpg" });
    await documents.updateDocument(
      ACTOR,
      id,
      mitKontierung({
        supplierName: "Telekom",
        supplierUstId: "",
        invoiceNumber: "T-1",
        documentDate: "2026-09-10",
        dueDate: "2026-09-24",
        category: "telefon",
        payment: "bank",
        note: "",
        amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
      }),
    );
    await documents.bookDocument(ACTOR, id);
    return id;
  }

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)(
    "mit dem Schalter zum letzten Tag der höchsten Stufe, um das Skonto gekürzt, mit Vorsteuerkorrektur; teilbezahlt und ohne E-Rechnung zur Fälligkeit (%s, %s)",
    async (kontenrahmen, versteuerung) => {
      await firma(sql, { kontenrahmen, versteuerung });
      const skonto = await eRechnung(1);
      const teilbezahlt = await eRechnung(2);
      const telekom = await beleg();
      await bank.importStatement(ACTOR, dkbCsv([["15.09.26", "Netzwerk Hosting", "Teilzahlung", "-100,00"]]), null);
      const [tx] = await sql<{ id: string }[]>`select id from bank_transactions`;
      await bank.allocate(ACTOR, { kind: "document", transactionId: tx!.id, documentId: teilbezahlt, amount: -10_000 });

      const k = await kontext.ladeKontext(HEUTE, "13w");
      const ohne = await offene.offenePostenPosten(k, { ueberfaellige: true });
      const mit = await offene.offenePostenPosten(k, { ueberfaellige: true, skonto: true });
      const kurz = (posten: typeof mit) => posten.map((p) => [p.quelle.id, p.datum, p.betrag]);
      expect(kurz(ohne)).toEqual([
        [telekom, "2026-09-24", 11_900],
        [skonto, "2026-09-29", 21_563],
        [teilbezahlt, "2026-09-29", 11_563],
      ]);
      // 2 % von 215,63 € = 4,31 €, darin 0,63 € Vorsteuer (3.141 / 21.563)
      expect(mit.find((p) => p.quelle.id === skonto)).toEqual({
        datum: "2026-09-22",
        betrag: 21_132,
        richtung: "aus",
        text: "RE-2026/0811 · Netzwerk Hosting GmbH",
        quelle: { art: "beleg", id: skonto },
        sicherheit: "fest",
        skonto: { faellig: "2026-09-29", prozent: 200, abzug: 431 },
        steuer: { betrag: 63, datum: "2026-09-22" },
      });
      expect(kurz(mit.filter((p) => p.quelle.id !== skonto))).toEqual(kurz(ohne.filter((p) => p.quelle.id !== skonto)));

      // Die Vorsteuerkorrektur erhöht die geschätzte Zahllast, bei Ist wie bei Soll
      const summe = async (liste: typeof mit) => (await umsatzsteuer.umsatzsteuerPostenLaden(k, liste)).reduce((s, p) => s + wirkung(p), 0);
      expect((await summe(mit)) - (await summe(ohne))).toBe(-63);

      // Nach Ablauf aller Stufen bleibt die Fälligkeit
      const spaet = await offene.offenePostenPosten(await kontext.ladeKontext("2026-09-30", "13w"), { ueberfaellige: true, skonto: true });
      expect(spaet.find((p) => p.quelle.id === skonto)).not.toHaveProperty("skonto");
    },
    60_000,
  );

  it("Schalter reicht bis in Vorschau und MCP-Werkzeug; als Kleinunternehmer ohne Vorsteuerkorrektur (SKR03, Ist, TDD-Review)", async () => {
    await firma(sql, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await eRechnung(3);
    const vorschau = await import("./vorschau.ts");
    const bericht = await vorschau.liquiditaetsvorschau(HEUTE, "13w", { skonto: true });
    const posten = bericht.vorschau.zeitraeume.flatMap((z) => z.posten).find((p) => p.quelle.id === id);
    expect(posten).toMatchObject({ datum: "2026-09-22", betrag: 21_132, skonto: { faellig: "2026-09-29", abzug: 431 } });
    const { liquiditaet } = await import("../mcp/liquiditaet.ts");
    const mcp = await liquiditaet({ horizont: "13w", ueberfaellige: true, skonto: true, limit: 200, offset: 0 }, HEUTE, (pfad) => pfad);
    expect(mcp.posten.find((p) => p.link === `/belege/${id}`)).toMatchObject({
      betrag: 211.32,
      skonto: { faelligkeit: "2026-09-29", prozent: 2, abzug: 4.31 },
    });

    // Kleinunternehmer ziehen keine Vorsteuer ab, das Skonto nimmt also keine zurück; umgestellt am Wächter vorbei
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update company set kleinunternehmer = true`;
    });
    const ku = await offene.offenePostenPosten(await kontext.ladeKontext(HEUTE, "13w"), { ueberfaellige: true, skonto: true });
    const kuPosten = ku.find((p) => p.quelle.id === id);
    expect(kuPosten).toMatchObject({ betrag: 21_132, skonto: { abzug: 431 } });
    expect(kuPosten).not.toHaveProperty("steuer");
  }, 60_000);
});
