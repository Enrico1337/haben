import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Die Jahresaufstellung des Arbeitszimmers aus Journal und Belegen (#2934, #3538), gegen Postgres: Bezugsbasis ist das
 * wirksame Zahlungsdatum (§ 11 Abs. 2 EStG), die Zeilen stehen in zwei Halbjahren mit Monatssummen, Belege tragen Kennungen
 * und ein Verzeichnis, das PDF entsteht. Der gemischte Fall — Pauschale und Belege im selben Jahr — ist gesperrt
 * (`arbeitszimmerIssues`) und wird hier nicht gebucht. Alle Beträge, Flächen und Belege sind erfunden und rund.
 */

function pdfText(pdf: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), "haben-az-jahr-"));
  try {
    writeFileSync(join(dir, "aufstellung.pdf"), pdf);
    return execFileSync("pdftotext", ["-layout", join(dir, "aufstellung.pdf"), "-"], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const alleZeilen = (a: import("@haben/core").ArbeitszimmerAufstellung) => [...a.halbjahre.flatMap((h) => h.monate.flatMap((m) => m.zeilen)), ...a.ohneZahlung];

describe.skipIf(!testDatabaseUrl)("Jahresaufstellung Arbeitszimmer (Postgres)", () => {
  let documents: typeof import("../belege/documents.ts");
  let cancellation: typeof import("../belege/cancellation.ts");
  let pauschalen: typeof import("../buchhaltung/pauschalen.ts");
  let annual: typeof import("./annual.ts");
  let aufstellung: typeof import("./arbeitszimmer-aufstellung.ts");
  let database: typeof import("../../db/index.ts");
  let mitAkteur: typeof import("../../db/actor.ts").withActor;
  let sql: postgres.Sql;
  const actor = "test-user";
  const TODAY = "2026-01-15";
  let fileSeq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    database = await import("../../db/index.ts");
    mitAkteur = (await import("../../db/actor.ts")).withActor;
    documents = await import("../belege/documents.ts");
    cancellation = await import("../belege/cancellation.ts");
    pauschalen = await import("../buchhaltung/pauschalen.ts");
    annual = await import("./annual.ts");
    aufstellung = await import("./arbeitszimmer-aufstellung.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    fileSeq = 0;
    await leeren(
      sql,
    )`truncate document_settlements, document_cancellations, vat_returns, allocations, bank_transactions, bank_imports, bank_accounts, cash_entries,
      journal_lines, journal_entries, document_splits, document_amounts, documents, pauschalen, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer, rechtsform)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'ist', 'SKR03', false, 'einzelunternehmen')`;
  });

  const flaeche = { kind: "area", business: 16_000, total: 48_000 } as const;

  /** Betrieblicher Anteil in Hundertsteln Prozent, aufgerundet wie `flaechenSatz`: 16.000 von 48.000 sind 3.334 */
  const betrieblichProzent = (a: { business: number; total: number }) => Math.ceil((a.business * 10_000) / a.total);

  /**
   * Ein Beleg mit einer Arbeitszimmer-Position und der Entnahme darunter, 33,34 % betrieblich. Die Fläche ist wählbar,
   * der Privatanteil folgt dann ihrem Satz — `flaecheIssues` prüft ihn centgenau.
   */
  async function arbeitszimmerBeleg(
    datum: string,
    betrieblich: number,
    payment: "privat" | "bank",
    beschreibung = "Miete Arbeitszimmer",
    flaecheWahl: { kind: "area"; business: number; total: number } = flaeche,
  ) {
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x53, fileSeq % 256, Math.floor(fileSeq / 256), 61]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `arbeitszimmer-${fileSeq}.jpg` });
    const steuer = Math.round((betrieblich * 19) / 100);
    const prozent = betrieblichProzent(flaecheWahl);
    const ganz = betrieblich + Math.round((betrieblich * (10_000 - prozent)) / prozent);
    await documents.updateDocument(actor, id, {
      supplierName: "Hausverwaltung Muster",
      supplierUstId: "",
      invoiceNumber: `AZ-${fileSeq}`,
      documentDate: datum,
      dueDate: null,
      category: null,
      payment,
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      amounts: [{ taxRate: 1900, net: ganz, tax: Math.round((ganz * 19) / 100) }],
      positions: [
        { category: "arbeitszimmer", ownAccountId: null, taxRate: 1900, net: betrieblich, description: beschreibung, parentId: null },
        {
          category: "privatentnahme",
          ownAccountId: null,
          taxRate: 1900,
          net: ganz - betrieblich,
          tax: Math.round((ganz * 19) / 100) - steuer,
          description: "",
          parentId: 1,
          allocation: flaecheWahl,
        },
      ],
    } as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);
    return id;
  }

  /**
   * Ein Beleg mit Arbeitszimmer-Position und ihrer „davon privat“-Entnahme ohne Fläche (`allocation` null), wie das
   * Formular sie speichert, wenn der Anteil als Prozent oder Betrag eingegeben ist; `privat` null heißt: keine Entnahme.
   */
  async function arbeitszimmerBelegOhneFlaeche(datum: string, betrieblich: number, privat: number | null) {
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x53, fileSeq % 256, Math.floor(fileSeq / 256), 61]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `arbeitszimmer-ohne-flaeche-${fileSeq}.jpg` });
    const steuer = (net: number) => Math.round((net * 19) / 100);
    const positions = [
      { category: "arbeitszimmer" as const, ownAccountId: null, taxRate: 1900, net: betrieblich, description: "Miete Arbeitszimmer", parentId: null },
      ...(privat === null
        ? []
        : [{ category: "privatentnahme" as const, ownAccountId: null, taxRate: 1900, net: privat, tax: steuer(privat), description: "", parentId: 1 }]),
    ];
    const netto = betrieblich + (privat ?? 0);
    await documents.updateDocument(actor, id, {
      supplierName: "Hausverwaltung Muster",
      supplierUstId: "",
      invoiceNumber: `AZ-${fileSeq}`,
      documentDate: datum,
      dueDate: null,
      category: null,
      payment: "privat",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      amounts: [{ taxRate: 1900, net: netto, tax: steuer(netto) }],
      positions,
    } as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);
    return id;
  }

  /** Ein Beleg mit zwei Arbeitszimmer-Positionen in verschiedenen Räumen (16 von 48 und 8 von 48 qm), je mit Entnahme */
  async function arbeitszimmerBelegZweiRaeume(datum: string) {
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x53, fileSeq % 256, Math.floor(fileSeq / 256), 61]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `arbeitszimmer-zwei-${fileSeq}.jpg` });
    const entnahme = (net: number, parentId: number, business: number) => ({
      category: "privatentnahme" as const,
      ownAccountId: null,
      taxRate: 1900,
      net,
      tax: Math.round((net * 19) / 100),
      description: "",
      parentId,
      allocation: { kind: "area" as const, business, total: 48_000 },
    });
    await documents.updateDocument(actor, id, {
      supplierName: "Hausverwaltung Muster",
      supplierUstId: "",
      invoiceNumber: `AZ-${fileSeq}`,
      documentDate: datum,
      dueDate: null,
      category: null,
      payment: "privat",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      amounts: [{ taxRate: 1900, net: 1_200, tax: 228 }],
      positions: [
        { category: "arbeitszimmer", ownAccountId: null, taxRate: 1900, net: 200, description: "Raum eins", parentId: null },
        entnahme(400, 1, 16_000),
        { category: "arbeitszimmer", ownAccountId: null, taxRate: 1900, net: 100, description: "Raum zwei", parentId: null },
        entnahme(500, 3, 8_000),
      ],
    } as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);
    return id;
  }

  /**
   * Ein Beleg mit zwei Arbeitszimmer-Positionen zu verschiedenen Steuersätzen (19 % und 7 %), je mit ihrer Entnahme und
   * derselben Fläche: Das Journal bucht ihn in zwei Aufwandszeilen, eine je Satz.
   */
  async function arbeitszimmerBelegZweiSaetze(datum: string) {
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x53, fileSeq % 256, Math.floor(fileSeq / 256), 61]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `arbeitszimmer-saetze-${fileSeq}.jpg` });
    const steuer = (net: number, rate: number) => Math.round((net * rate) / 10_000);
    // Der Privatanteil folgt der Fläche (33,34 % betrieblich): Entnahme und Steuer je Satz
    const satz = (rate: number, netto: number) => {
      const privat = Math.round((netto * 66_660) / 33_340);
      return {
        position: { category: "arbeitszimmer" as const, ownAccountId: null, taxRate: rate, net: netto, description: `Aufwand ${rate}`, parentId: null },
        entnahme: {
          category: "privatentnahme" as const,
          ownAccountId: null,
          taxRate: rate,
          net: privat,
          tax: steuer(privat, rate),
          description: "",
          parentId: 0,
          allocation: flaeche,
        },
        net: netto + privat,
        tax: steuer(netto, rate) + steuer(privat, rate),
      };
    };
    const neunzehn = satz(1900, 20_000);
    const sieben = satz(700, 10_000);
    await documents.updateDocument(actor, id, {
      supplierName: "Hausverwaltung Muster",
      supplierUstId: "",
      invoiceNumber: `AZ-${fileSeq}`,
      documentDate: datum,
      dueDate: null,
      category: null,
      payment: "privat",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      amounts: [
        { taxRate: 1900, net: neunzehn.net, tax: neunzehn.tax },
        { taxRate: 700, net: sieben.net, tax: sieben.tax },
      ],
      positions: [neunzehn.position, { ...neunzehn.entnahme, parentId: 1 }, sieben.position, { ...sieben.entnahme, parentId: 3 }],
    } as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);
    return id;
  }

  it("führt zwei Flächen im Kopf und die Zeilen in den Halbjahren (Umzug)", async () => {
    await arbeitszimmerBeleg("2025-02-10", 33_340, "privat", "Miete bis Juni");
    await arbeitszimmerBeleg("2025-06-10", 33_340, "privat", "Miete bis Juni");
    await arbeitszimmerBeleg("2025-07-10", 33_340, "privat", "Miete ab Juli", { kind: "area", business: 24_000, total: 48_000 });
    await arbeitszimmerBeleg("2025-12-10", 33_340, "privat", "Miete ab Juli", { kind: "area", business: 24_000, total: 48_000 });
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.flaechen).toEqual([
      { flaeche: { arbeitszimmer: 16, wohnung: 48, prozent: 3_334 }, von: 2, bis: 6 },
      { flaeche: { arbeitszimmer: 24, wohnung: 48, prozent: 5_000 }, von: 7, bis: 12 },
    ]);
    expect(a.halbjahre[0]!.monate.map((m) => [m.name, m.zeilen.length])).toEqual([
      ["Februar", 1],
      ["Juni", 1],
    ]);
    expect(a.halbjahre[1]!.monate.map((m) => [m.name, m.zeilen.length])).toEqual([
      ["Juli", 1],
      ["Dezember", 1],
    ]);
    expect(a.kopf.zeilen).toBe(4);
    expect(a.kopf.zeitraum).toBe("Februar bis Dezember 2025");
    expect(a.zusammenfassung.netto).toBe(133_360);
    expect(a.pauschale).toBeNull();
    expect(a.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([]);
    expect(a.belege.map((b) => b.id)).toEqual(["A", "B", "C", "D"]);
  });

  it("nimmt Fläche, Bezeichnung, Referenz und den privaten Anteil aus den Positionen des Belegs", async () => {
    await arbeitszimmerBeleg("2025-02-10", 33_340, "privat");
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    const zeile = alleZeilen(a)[0]!;
    expect(zeile.flaeche).toEqual({ arbeitszimmer: 16, wohnung: 48, prozent: 3_334 });
    expect(zeile.bezeichnung).toBe("Miete Arbeitszimmer");
    expect(zeile.belegId).toBe("A");
    // #3600: Die Referenz ist der vollständige Dateiname (documents.filename), nicht die Rechnungsnummer
    expect(zeile.referenz).toBe("arbeitszimmer-1.jpg");
    expect(zeile.datum).toBe("2025-02-10");
    expect(zeile.konto).toBe("4288");
    expect(zeile.zeile).toBe("E6003101");
    expect(zeile.betrieblich).toBe(33_340);
    expect(zeile.netto).toBe(33_340);
    expect(zeile.steuer).toBe(6_335);
    expect(zeile.brutto).toBe(39_675);
    // Die Entnahme bucht das Journal brutto (1800/2100): 666,60 netto plus 126,65 USt
    expect(zeile.privat).toBe(79_325);
    expect(a.zusammenfassung).toEqual({
      netto: 33_340,
      steuer: 6_335,
      brutto: 39_675,
      privat: 79_325,
      gesamt: 119_000,
      vorsteuerAbziehbar: 6_335,
    });
    expect(a.belege).toEqual([{ id: "A", referenz: "arbeitszimmer-1.jpg", kurztext: "Hausverwaltung Muster · Miete Arbeitszimmer" }]);
  });

  it("zeigt den Hinweis zur Geschäftsraummiete nur mit Buchungen auf E6003201 (#3591)", async () => {
    await arbeitszimmerBeleg("2025-02-10", 33_340, "privat");
    const ohneMiete = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(ohneMiete.hinweise.join(" ")).not.toContain("E6003201");

    // Eine Miete für Geschäftsräume im Jahr: Sie steht in E6003201 und nicht auf dem Blatt; der Hinweis erklärt das
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x53, fileSeq % 256, Math.floor(fileSeq / 256), 61]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `geschaeftsraum-${fileSeq}.jpg` });
    await documents.updateDocument(actor, id, {
      supplierName: "Vermieter Muster",
      supplierUstId: "",
      invoiceNumber: `MM-${fileSeq}`,
      documentDate: "2025-02-15",
      dueDate: null,
      category: null,
      payment: "privat",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      amounts: [{ taxRate: 0, net: 100_000, tax: 0 }],
      positions: [{ category: "miete", ownAccountId: null, taxRate: 0, net: 100_000, description: "Miete Geschäftsraum", parentId: null }],
    } as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);

    const mitMiete = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(mitMiete.hinweise.join(" ")).toContain("Ein Anteil, der als Miete für Geschäftsräume gebucht ist, steht in der Zeile E6003201");
    expect(mitMiete.belege.map((b) => b.referenz)).toEqual(["arbeitszimmer-1.jpg"]);
  });

  it("zählt eine Privatentnahme ohne Fläche mit ihrem gebuchten Betrag in privat und Summe privat", async () => {
    await arbeitszimmerBelegOhneFlaeche("2025-02-10", 20_000, 40_000);
    await arbeitszimmerBelegOhneFlaeche("2025-03-10", 10_000, null);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    const zeilen = a.halbjahre[0]!.monate.flatMap((m) => m.zeilen);
    const mitEntnahme = zeilen.find((z) => z.referenz === "arbeitszimmer-ohne-flaeche-1.jpg")!;
    const ohneEntnahme = zeilen.find((z) => z.referenz === "arbeitszimmer-ohne-flaeche-2.jpg")!;
    // Die Entnahme bucht das Journal brutto: 400,00 netto plus 76,00 USt
    expect(mitEntnahme).toMatchObject({ betrieblich: 20_000, privat: 47_600, flaeche: null });
    expect(ohneEntnahme).toMatchObject({ betrieblich: 10_000, privat: 0, flaeche: null });
    expect(a.zusammenfassung.privat).toBe(47_600);
    expect(a.zeilenOhneFlaeche).toBe(2);
  });

  it("führt einen Beleg mit zwei Räumen auf eine Zeile ohne Fläche zusammen", async () => {
    await arbeitszimmerBelegZweiRaeume("2025-02-10");
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    const zeilen = alleZeilen(a);
    expect(zeilen).toHaveLength(1);
    // Die Entnahmen buchen brutto: 400,00 + 76,00 USt und 500,00 + 95,00 USt
    expect(zeilen[0]).toMatchObject({ netto: 300, steuer: 57, brutto: 357, betrieblich: 300, privat: 1_071, flaeche: null });
    expect(a.zeilenOhneFlaeche).toBe(1);
    expect(a.flaechen).toEqual([]);
  });

  it("setzt Netto, Steuer, brutto und Privatanteil je Buchungszeile, nicht je Beleg", async () => {
    await arbeitszimmerBelegZweiSaetze("2025-02-10");
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    const zeilen = alleZeilen(a);
    expect(zeilen).toHaveLength(2);
    expect(zeilen.map((z) => [z.netto, z.steuer, z.brutto, z.betrieblich, z.privat]).sort((x, y) => x[0]! - y[0]!)).toEqual([
      [10_000, 700, 10_700, 10_000, 21_394],
      [20_000, 3_800, 23_800, 20_000, 47_586],
    ]);
    expect(a.zusammenfassung.netto).toBe(30_000);
    // 599,82 EUR privat netto plus 89,98 EUR USt auf dem Beleg, nicht 1.379,60 EUR
    expect(a.zusammenfassung.privat).toBe(68_980);
    expect(zeilen[0]!.flaeche).toEqual({ arbeitszimmer: 16, wohnung: 48, prozent: 3_334 });
    // Ein Beleg, zwei Zeilen: eine Kennung, ein Verzeichniseintrag
    expect(a.belege).toHaveLength(1);
    expect(zeilen.map((z) => z.belegId)).toEqual(["A", "A"]);
  });

  it("gibt der Stornozeile ihr Vorzeichen auch in Netto und Steuer mit", async () => {
    const storniert = await arbeitszimmerBeleg("2025-02-10", 25_000, "privat");
    await cancellation.cancelDocument(actor, storniert, { reason: "Doppelt erfasst" }, TODAY);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    const zeilen = alleZeilen(a);
    expect(zeilen).toHaveLength(2);
    const storno = zeilen.find((z) => z.betrieblich < 0)!;
    expect(storno.netto).toBe(-25_000);
    expect(storno.steuer).toBe(-4_750);
    expect(storno.brutto).toBe(-29_750);
    expect(storno.privat).toBeLessThan(0);
    expect(zeilen.reduce((summe, z) => summe + z.netto, 0)).toBe(0);
    expect(a.zusammenfassung.gesamt).toBe(0);
    expect(a.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([]);
  });

  it("lässt die gebuchte Pauschale nicht als Aufwand durchgehen und druckt die Pauschale ohne Kontozeile", async () => {
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2025, monate: [1, 2, 3, 4, 5, 6] }, TODAY);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(alleZeilen(a)).toEqual([]);
    expect(a.kopf.zeilen).toBe(0);
    expect(a.konten).toEqual([]);
    expect(a.pauschale).toMatchObject({ betrag: 63_000, monate: [1, 2, 3, 4, 5, 6] });
    expect(a.hinweise.join(" ")).toContain("keine Aufwendungen");
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    const blatt = pdfText(datei.pdf).replace(/\s+/g, " ");
    expect(blatt).toContain("Anlage EÜR E6003101");
    expect(blatt).not.toContain("Konto 4288");
    expect(blatt).not.toContain("Januar bis Juni");
    // N1 (#3538): Kein Vorsteuer-Hinweis, keine Spalte „USt betr.“ und keine E6003101-Zeile zu tatsächlichen Aufwendungen in einem Jahr nur mit Pauschale
    expect(blatt).not.toContain("Die gebuchte Vorsteuer");
    expect(blatt).not.toContain("USt betr.");
    expect(blatt).not.toContain("berücksichtigte tatsächliche Aufwendungen");
  });

  it("erzeugt das PDF mit den Summen im Text, und ein Jahr ohne Daten hat keines", async () => {
    await arbeitszimmerBeleg("2025-02-10", 33_340, "privat");
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    expect(datei.filename).toBe("Jahresaufstellung-Arbeitszimmer-2025.pdf");
    expect(new TextDecoder().decode(datei.pdf.slice(0, 5))).toBe("%PDF-");
    const text = pdfText(datei.pdf);
    const blatt = text.replace(/\s+/g, " ");
    expect(blatt).toContain("Jahresaufstellung Arbeitszimmer 2025");
    expect(blatt).toContain("Häusliches Arbeitszimmer");
    // #3621: Steuerpflichtiger und Anschrift des Betriebs stehen unter der Überschrift, die Anschrift nicht doppelt (#3623: Umfang-Satz)
    expect(blatt).toContain("Steuerpflichtiger: Testfirma");
    expect(blatt).toContain("Anschrift des Betriebs: Musterstraße 1, 93047 Regensburg");
    expect(blatt.match(/Musterstraße 1/g)).toHaveLength(1);
    expect(blatt).toContain("Der Nachweis der räumlichen und persönlichen Voraussetzungen für den Betriebsausgabenabzug erfolgt gesondert.");
    expect(blatt).toContain("333,40");
    expect(blatt).toContain("16,00 m² / Wohnung 48,00 m²");
    expect(blatt).toContain("Belegverzeichnis");
    expect(blatt).toContain("Jahresübersicht nach Kostenart");
    // #3583: Mittelpunkt-Absatz entfällt, neuer Schlusssatz; „Umfang der Aufstellung“ bleibt
    expect(blatt).toContain("Umfang der Aufstellung");
    expect(blatt).not.toContain("führt dieses Blatt bei tatsächlichen Kosten nicht");
    expect(blatt).toContain("Erstellt mit Haben auf Grundlage der erfassten Journalbuchungen.");
    expect(blatt).not.toContain("dieses Blatt rechnet nichts nach");
    expect(await aufstellung.arbeitszimmerAufstellungDatei(2024, "2025-12-31")).toBeNull();
    expect(await aufstellung.arbeitszimmerAufstellungJahr(2024)).toBeNull();
    expect(await aufstellung.arbeitszimmerAufstellungVorhanden(2024)).toBe(false);
  });

  it("nimmt eine Buchung am 31.12. ins Jahr und eine am 01.01. des Folgejahres nicht", async () => {
    await arbeitszimmerBeleg("2025-12-31", 33_340, "privat", "Miete Silvester");
    await arbeitszimmerBeleg("2026-01-01", 12_500, "privat", "Miete Neujahr");
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(alleZeilen(a)).toHaveLength(1);
    expect(alleZeilen(a)[0]).toMatchObject({ referenz: "arbeitszimmer-1.jpg", datum: "2025-12-31", betrieblich: 33_340 });
    expect(a.zusammenfassung.netto).toBe(33_340);
    const b = (await aufstellung.arbeitszimmerAufstellungJahr(2026))!;
    expect(alleZeilen(b)).toHaveLength(1);
    expect(alleZeilen(b)[0]).toMatchObject({ referenz: "arbeitszimmer-2.jpg", datum: "2026-01-01", betrieblich: 12_500 });
  });

  it("stellt einen Beleg auf Ziel ohne Zahlung ohne Datum in den Block „Ohne Zahlung“ und zählt ihn nicht", async () => {
    // payment „bank“ ohne Bankzuordnung: gebucht auf Verbindlichkeiten, in der EÜR erst mit der Zahlung (§ 11 EStG)
    await arbeitszimmerBeleg("2025-02-10", 33_340, "bank");
    const euer = await annual.euerYear(2025);
    expect(euer.figures.arbeitszimmer ?? 0).toBe(0);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.kopf.zeilen).toBe(0);
    expect(a.kopf.zeitraum).toBeNull();
    expect(a.ohneZahlung).toHaveLength(1);
    expect(a.ohneZahlung[0]).toMatchObject({ belegId: "A", referenz: "arbeitszimmer-1.jpg", datum: null, betrieblich: 33_340, netto: 33_340, steuer: 6_335 });
    expect(a.zusammenfassung).toEqual({ netto: 0, steuer: 0, brutto: 0, privat: 0, gesamt: 0, vorsteuerAbziehbar: 0 });
    expect(a.hinweise.some((h) => h.includes("Ohne Zahlung gebucht: A (arbeitszimmer-1.jpg) über 333,40"))).toBe(true);
    // Blatt und Anlage EÜR zählen denselben Zahlungstag: Der offene Beleg ist keine Differenz mehr (B1, #3538)
    expect(a.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([]);
    // Das Tor des Abrufs ist die Datenlage und nicht die EÜR-Zahl
    expect(await aufstellung.arbeitszimmerAufstellungVorhanden(2025)).toBe(true);
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    const blatt = pdfText(datei.pdf).replace(/\s+/g, " ");
    expect(blatt).toContain("Ohne Zahlung");
    expect(blatt).toContain("333,40");
  });

  it("nennt eine abweichende Jahrespauschale, ohne bei gleicher Kostensumme einen Rundungsbetrag zu behaupten", async () => {
    // Das Blatt liest über `q` (hier die offene Transaktion), die Anlage EÜR den festgeschriebenen Stand: Nur die
    // Jahrespauschale weicht ab, die Kostensumme ist auf beiden Seiten 0,00 €. Der Hinweis darf dann keinen
    // Rundungsbetrag der Kosten nennen — sonst stünden dort zwei gleiche Zahlen.
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2025, monate: [1, 2, 3, 4, 5, 6] }, TODAY);
    const a = await mitAkteur(actor, async (tx) => {
      const [vorlage] = await tx
        .select({ journalEntryId: database.schema.pauschalen.journalEntryId })
        .from(database.schema.pauschalen)
        .where(eq(database.schema.pauschalen.art, "arbeitszimmer"));
      // Künstlicher Zustand: direktes Insert in die nur anhängbare Tabelle, erreichbar nur über die
      // Transaktionsgrenze (kein Produktionsaufrufer übergibt `q`, euerYear liest die festgeschriebene DB).
      // Es umgeht createPauschale — eine zweite Arbeitszimmer-Pauschale 2025 ist dort abgelehnt, und
      // 7_000 entspricht nicht dem Satz für zwei Monate (210,00 €). Die Anlage EÜR sieht die Zeile nicht.
      await tx.insert(database.schema.pauschalen).values({
        art: "arbeitszimmer",
        date: "2025-12-31",
        description: "Arbeitszimmer",
        details: { jahr: 2025, monate: [7, 8] },
        amount: 7_000,
        journalEntryId: vorlage!.journalEntryId,
      });
      return (await aufstellung.arbeitszimmerAufstellungJahr(2025, tx))!;
    });
    expect(a.pauschale).toMatchObject({ betrag: 70_000 });
    expect(a.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([
      "Abgleich mit der Anlage EÜR: Die Zeilen dieses Blattes ergeben 0,00\u00a0€, die Zeile E6003101 ohne Jahrespauschale 0,00\u00a0€. " +
        "Die Jahrespauschale dieses Blattes beträgt 700,00\u00a0€, die Anlage EÜR rechnet mit 630,00\u00a0€.",
    ]);
  });

  it("druckt in der E6003101-Zeile bei gebuchter Jahrespauschale nur die tatsächlichen Aufwendungen mit dem Zusatz „ohne Jahrespauschale“ (#3624)", async () => {
    await arbeitszimmerBeleg("2025-02-10", 33_340, "privat");
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2025, monate: [1, 2, 3, 4, 5, 6] }, TODAY);
    const euer = await annual.euerYear(2025);
    // figures.arbeitszimmer trägt Belege und Pauschale: 333,40 + 630,00 = 963,40; die tatsächlichen Aufwendungen bleiben 333,40
    expect(euer.figures.arbeitszimmer ?? 0).toBe(96_340);
    expect(euer.jahrespauschale).toBe(63_000);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.e6003101).toBe(33_340);
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    const blatt = pdfText(datei.pdf).replace(/\s+/g, " ");
    expect(blatt).toContain("In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen (ohne Jahrespauschale): 333,40 €");
    expect(blatt).not.toContain("In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen: 963,40 €");
  });

  it("faltet für 2023 die verbleibende Tagespauschale in die E6003101-Zeile wie die Anlage EÜR (#3624)", async () => {
    // 2023 hatte die Tagespauschale noch kein eigenes Feld; das XML trägt sie mit dem Arbeitszimmer in E6003101. Ein
    // Arbeitszimmer-Beleg sperrt die Tagespauschale nicht (Nr. 6c Satz 3 gilt nur „soweit“, ein Beleg trägt keinen
    // Zeitraum), deshalb bleibt der Ausschluss 0 und die zehn Homeoffice-Tage im März stehen ganz.
    await arbeitszimmerBeleg("2023-02-10", 33_340, "privat");
    await pauschalen.createPauschale(actor, { art: "homeoffice", month: "2023-03", tage: 10 }, TODAY);
    const euer = await annual.euerYear(2023);
    expect(euer.figures.arbeitszimmer).toBe(33_340);
    expect(euer.figures.tagespauschale).toBe(6_000);
    expect(euer.tagespauschaleAusschluss).toEqual({ betrag: 0, monate: [] });
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2023))!;
    expect(a.e6003101).toBe(39_340);
    expect(a.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([
      "Abgleich mit der Anlage EÜR: Die Zeilen dieses Blattes ergeben 333,40\u00a0€, die Zeile E6003101 ohne Jahrespauschale 393,40\u00a0€. " +
        "Darin steckt die verbleibende Tagespauschale von 60,00\u00a0€: Für 2023 führt die Anlage EÜR sie in derselben Zeile E6003101, weil es dafür noch kein eigenes Feld gab.",
    ]);
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2023, "2023-12-31"))!;
    const blatt = pdfText(datei.pdf).replace(/\s+/g, " ");
    expect(blatt).toContain("In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen: 393,40 €");
  });

  it("nennt für 2023 die verbleibende Tagespauschale neben der gebuchten Jahrespauschale (#3624)", async () => {
    // Die Arbeitszimmer-Pauschale nur für März (105,00 €) sperrt die Tagespauschale im selben Monat (Nr. 6c Satz 3); die
    // zehn Homeoffice-Tage im April bleiben mit 60,00 € in E6003101. Der Beleg vom Februar steht daneben.
    await arbeitszimmerBeleg("2023-02-10", 33_340, "privat");
    await pauschalen.createPauschale(actor, { art: "homeoffice", month: "2023-03", tage: 10 }, TODAY);
    await pauschalen.createPauschale(actor, { art: "homeoffice", month: "2023-04", tage: 10 }, TODAY);
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2023, monate: [3] }, TODAY);
    const euer = await annual.euerYear(2023);
    expect(euer.tagespauschaleAusschluss).toEqual({ betrag: 6_000, monate: [3] });
    expect(euer.figures.arbeitszimmer).toBe(43_840);
    expect(euer.jahrespauschale).toBe(10_500);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2023))!;
    expect(a.e6003101).toBe(39_340);
    expect(a.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([
      "Abgleich mit der Anlage EÜR: Die Zeilen dieses Blattes ergeben 333,40\u00a0€, die Zeile E6003101 ohne Jahrespauschale 393,40\u00a0€. " +
        "Darin steckt die verbleibende Tagespauschale von 60,00\u00a0€: Für 2023 führt die Anlage EÜR sie in derselben Zeile E6003101, weil es dafür noch kein eigenes Feld gab.",
    ]);
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2023, "2023-12-31"))!;
    const blatt = pdfText(datei.pdf).replace(/\s+/g, " ");
    expect(blatt).toContain("In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen (ohne Jahrespauschale): 393,40 €");
  });
});
