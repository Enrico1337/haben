import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Arbeitszimmer-Jahresaufstellung bei Abrechnungsbelegen (#3369, #3538): Gebucht wird bei einer Abrechnung über einen Zeitraum
 * die Differenz aus Aufwand und Zahlungen (Saldo), nicht die Aufstellung der Kosten (#3005, docs/adr/abrechnung-privatanteil.md).
 * Die Aufstellung muss deshalb dieselben Werte tragen wie das Journal: den Saldo je Steuersatz und seinen privaten Anteil
 * aus `abrechnungPrivatteil`, nicht die Kostenpositionen. Alle Beträge sind erfunden.
 */

function pdfText(pdf: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), "haben-az-abrechnung-"));
  try {
    writeFileSync(join(dir, "aufstellung.pdf"), pdf);
    return execFileSync("pdftotext", ["-layout", join(dir, "aufstellung.pdf"), "-"], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe.skipIf(!testDatabaseUrl)("Jahresaufstellung Arbeitszimmer bei Abrechnungen (Postgres, #3369)", () => {
  let documents: typeof import("../belege/documents.ts");
  let aufstellung: typeof import("./arbeitszimmer-aufstellung.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let fileSeq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("../belege/documents.ts");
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
      journal_lines, journal_entries, document_splits, document_amounts, documents, recurring_documents, pauschalen, year_closings, company cascade`;
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04") {
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer, rechtsform)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'ist', ${kontenrahmen}, false, 'einzelunternehmen')`;
  }

  /** 24 von 48 qm: die Hälfte betrieblich, die Hälfte privat */
  const flaeche = { kind: "area", business: 24_000, total: 48_000 } as const;

  /** Eine Position, wie das Formular sie schickt; die Steuer der Entnahme rechnet der Server nach */
  interface Position {
    category: "arbeitszimmer" | "privatentnahme";
    ownAccountId: null;
    taxRate: number;
    net: number;
    description: string;
    parentId: number | null;
    allocation?: { kind: "area"; business: number; total: number };
  }

  /** Die Positionen eines Belegs: je Satz die betriebliche Position und die Entnahme nach Fläche (halbe-halbe); `beschreibung` am Posten überschreibt den gemeinsamen Text */
  function positionen(kosten: readonly { taxRate: number; gesamt: number; privat: number; beschreibung?: string }[], beschreibung: string): Position[] {
    const zeilen: Position[] = [];
    for (const k of kosten) {
      zeilen.push({
        category: "arbeitszimmer",
        ownAccountId: null,
        taxRate: k.taxRate,
        net: k.gesamt - k.privat,
        description: k.beschreibung ?? beschreibung,
        parentId: null,
      });
      if (k.privat === 0) continue;
      const platz = zeilen.length;
      zeilen.push({ category: "privatentnahme", ownAccountId: null, taxRate: k.taxRate, net: k.privat, description: "", parentId: platz, allocation: flaeche });
    }
    return zeilen;
  }

  /** Eine Datei, die als Bild durchgeht; der Name zählt mit, damit die Belegnummer im Test vorhersagbar bleibt */
  async function hochladen(praefix: string) {
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x53, fileSeq % 256, Math.floor(fileSeq / 256), 61]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `${praefix}-${fileSeq}.jpg` });
    return id;
  }

  /** Ein gewöhnlicher Beleg (Terminbeleg) mit Arbeitszimmer-Position und Entnahme nach Fläche; `privat` 0 heißt: keine Entnahme */
  async function terminBeleg(datum: string, gesamt: number, privat: number, beschreibung = "Miete Arbeitszimmer") {
    const id = await hochladen("arbeitszimmer");
    const steuer = (net: number) => Math.round((net * 19) / 100);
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
      amounts: [{ taxRate: 1900, net: gesamt, tax: steuer(gesamt) }],
      positions: positionen([{ taxRate: 1900, gesamt, privat }], beschreibung),
    } as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);
    return id;
  }

  /**
   * Ein Abrechnungsbeleg über einen Zeitraum (#3005): die Positionen sind die Aufstellung der Kosten, gebucht wird der Saldo
   * `saldo` aus Aufwand minus Zahlungen. Die Beträge je Satz und den Privatanteil rechnet der Server beim Speichern und
   * Buchen (`abrechnungAmounts`, `abrechnungPrivatteil`).
   */
  async function abrechnungBeleg(
    datum: string,
    kosten: readonly { taxRate: number; gesamt: number; privat: number; beschreibung?: string }[],
    saldo: number,
    zahlungen: number,
    beschreibung: string,
    vorDemBuchen?: (id: string) => Promise<void>,
    optionen: { betrag?: number; buchen?: boolean } = {},
  ) {
    const id = await hochladen("abrechnung");
    const zeilen = positionen(kosten, beschreibung);
    const aufwand = zeilen.reduce((summe, p) => summe + p.net + Math.round((p.net * p.taxRate) / 10_000), 0);
    await documents.updateDocument(actor, id, {
      supplierName: "Hausverwaltung Muster",
      supplierUstId: "",
      invoiceNumber: `AZ-${fileSeq}`,
      documentDate: datum,
      dueDate: null,
      category: null,
      payment: "bank",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      amounts: [],
      positions: zeilen,
      abrechnung: { aufwand, zahlungen: [zahlungen], saldo, kostensumme: aufwand, betrag: optionen.betrag ?? saldo },
    } as Parameters<typeof documents.updateDocument>[2]);
    if (vorDemBuchen) await vorDemBuchen(id);
    if (optionen.buchen !== false) await documents.bookDocument(actor, id);
    return id;
  }

  /** Saldo eines Kontos im Journal (Soll minus Haben) */
  async function saldoKonto(konto: string) {
    const [row] = await sql<{ saldo: number }[]>`select coalesce(sum(l.debit - l.credit), 0)::int as saldo
      from journal_lines l join journal_entries e on e.id = l.entry_id where l.account = ${konto}`;
    return row!.saldo;
  }

  const zaehlen = async (a: import("@haben/core").ArbeitszimmerAufstellung) => ({
    zeilen: [...a.halbjahre.flatMap((h) => h.monate.flatMap((m) => m.zeilen)), ...a.ohneZahlung],
    summe: (feld: "betrieblich" | "privat" | "netto" | "steuer" | "brutto") =>
      [...a.halbjahre.flatMap((h) => h.monate.flatMap((m) => m.zeilen)), ...a.ohneZahlung].reduce((s, z) => s + z[feld], 0),
  });

  const KONTENRAHMEN = [
    { kontenrahmen: "SKR03", aufwand: "4288", entnahme: "1800", einlage: "1890" },
    { kontenrahmen: "SKR04", aufwand: "6348", entnahme: "2100", einlage: "2180" },
  ] as const;

  for (const { kontenrahmen, aufwand, entnahme, einlage } of KONTENRAHMEN) {
    it(`trägt für ${kontenrahmen} dieselben Werte wie das Journal (Terminbeleg, Abrechnung mit USt, 0 %, Gutschrift)`, async () => {
      await firma(kontenrahmen);
      await terminBeleg("2025-02-10", 40_000, 20_000);
      // Aufwand 1.000,00 € und 190,00 € USt, davon 50 % privat; Zahlungen 833,00 €, Nachzahlung 357,00 €
      await abrechnungBeleg("2025-04-15", [{ taxRate: 1900, gesamt: 100_000, privat: 50_000 }], 35_700, 83_300, "Betriebskosten");
      // Hausverwaltung ohne USt: Aufwand 300,00 €, Zahlungen 180,00 €, Nachzahlung 120,00 €
      await abrechnungBeleg("2025-06-20", [{ taxRate: 0, gesamt: 30_000, privat: 15_000 }], 12_000, 18_000, "Hausverwaltung");
      // Gutschrift: Aufwand wie oben, Zahlungen 1.428,00 €, Guthaben 238,00 €
      await abrechnungBeleg("2025-09-30", [{ taxRate: 1900, gesamt: 100_000, privat: 50_000 }], -23_800, 142_800, "Gutschrift Betriebskosten");

      const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
      const { zeilen, summe } = await zaehlen(a);
      const zeile = (datei: string) => zeilen.find((z) => z.referenz === datei)!;
      // #3600: Die Referenz ist der vollständige Dateiname, nicht mehr die Rechnungsnummer
      // Terminbeleg unverändert: Entnahme brutto 200,00 + 38,00 USt
      expect(zeile("arbeitszimmer-1.jpg")).toMatchObject({
        bezeichnung: "Miete Arbeitszimmer",
        konto: aufwand,
        netto: 20_000,
        steuer: 3_800,
        brutto: 23_800,
        betrieblich: 20_000,
        privat: 23_800,
      });
      // Abrechnung mit USt: Saldo 300,00 netto und 57,00 USt, je Satz einmal gerundet, davon 50 % privat
      expect(zeile("abrechnung-2.jpg")).toMatchObject({ konto: aufwand, netto: 15_000, steuer: 2_850, brutto: 17_850, betrieblich: 15_000, privat: 17_850 });
      // 0 %: Saldo 120,00 netto, privat 60,00
      expect(zeile("abrechnung-3.jpg")).toMatchObject({ konto: aufwand, netto: 6_000, steuer: 0, brutto: 6_000, betrieblich: 6_000, privat: 6_000 });
      // Guthaben dreht Saldo und Entnahme ins Minus
      expect(zeile("abrechnung-4.jpg")).toMatchObject({
        konto: aufwand,
        netto: -10_000,
        steuer: -1_900,
        brutto: -11_900,
        betrieblich: -10_000,
        privat: -11_900,
      });

      // Der Terminbeleg ist privat bezahlt und steht in den Halbjahren; die drei Belege auf Ziel haben keine Zahlung und
      // stehen ohne Datum im Block „Ohne Zahlung“ — alle vier zusammen sind der Saldo des Journals
      expect(a.halbjahre[0]!.monate.flatMap((m) => m.zeilen)).toHaveLength(1);
      expect(a.ohneZahlung.map((z) => z.datum)).toEqual([null, null, null]);
      expect(summe("betrieblich")).toBe(31_000);
      expect(summe("privat")).toBe(35_750);
      // Die Summe privat ist der Saldo der Privatentnahmen im Journal, betrieblich der des Arbeitszimmerkontos
      expect(await saldoKonto(aufwand)).toBe(summe("betrieblich"));
      expect(await saldoKonto(entnahme)).toBe(summe("privat"));
      // Der privat bezahlte Terminbeleg steht auf der Privateinlage (1890/2180) mit dem Bruttobetrag
      expect(await saldoKonto(einlage)).toBe(-47_600);

      // Auf dem PDF stehen die Zeilen des Terminbelegs in den Halbjahren und die drei unbezahlten Belege im Block
      // „Ohne Zahlung“, mit Netto und USt des betrieblichen Anteils
      const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
      const blatt = pdfText(datei.pdf).replace(/\s+/g, " ");
      expect(blatt).toContain("Ohne Zahlung");
      // Die Abrechnungsbelege tragen den Buchungstext nach Saldo und Art (#3577), nicht ihre Kostenbeschreibungen
      expect(blatt).toContain("Nachzahlung Betriebskosten und Heizung");
      expect(blatt).toContain("Gutschrift Betriebskosten und Heizung");
      expect(blatt).toContain("150,00");
      expect(blatt).toContain("28,50");
      expect(blatt).toContain("238,00");
      expect(a.zusammenfassung.netto).toBe(20_000);
    }, 30_000);
  }

  it("setzt eine Abrechnung mit zwei Steuersätzen je Satz in eine eigene Zeile", async () => {
    await firma("SKR03");
    // Aufwand 1.000,00 € netto (600,00 zu 19 %, 400,00 zu 0 %), je halb privat; Zahlungen 914,00 €, Nachzahlung 200,00 €
    await abrechnungBeleg(
      "2025-05-05",
      [
        { taxRate: 1900, gesamt: 60_000, privat: 30_000 },
        { taxRate: 0, gesamt: 40_000, privat: 20_000 },
      ],
      20_000,
      91_400,
      "Betriebskosten gemischt",
    );

    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    // Der Beleg auf Ziel ist nicht bezahlt: seine zwei Zeilen stehen ohne Datum im Block „Ohne Zahlung“
    expect(a.kopf.zeilen).toBe(0);
    const zeilen = a.ohneZahlung;
    expect(zeilen).toHaveLength(2);
    // 19 %: Saldo 120,00 brutto sind 100,84 netto und 19,16 USt; davon 50 % privat (50,42 netto und 9,58 USt).
    // 0 %: Saldo 80,00 netto, davon 40,00 privat.
    expect(zeilen.map((z) => [z.netto, z.steuer, z.brutto, z.betrieblich, z.privat]).sort((x, y) => x[0]! - y[0]!)).toEqual([
      [4_000, 0, 4_000, 4_000, 4_000],
      [5_042, 958, 6_000, 5_042, 6_000],
    ]);
    expect(zeilen.map((z) => z.flaeche)).toEqual([
      { arbeitszimmer: 24, wohnung: 48, prozent: 5_000 },
      { arbeitszimmer: 24, wohnung: 48, prozent: 5_000 },
    ]);
    const { summe } = await zaehlen(a);
    expect(summe("betrieblich")).toBe(9_042);
    expect(summe("privat")).toBe(10_000);
    expect(await saldoKonto("4288")).toBe(9_042);
    expect(await saldoKonto("1800")).toBe(10_000);
    expect(a.hinweise.filter((h) => h.includes("keiner Position") || h.includes("steht nicht fest"))).toEqual([]);
  }, 30_000);

  it("lässt eine Zeile leer und weist darauf hin, wenn ihr Betrag nicht zum ganzen Beleg passt", async () => {
    await firma("SKR03");
    // Ein Beleg mit einer Position zu 19 %: 100,00 netto und 19,00 USt, keine Entnahme
    const id = await terminBeleg("2025-02-10", 10_000, 0);
    // Eine weitere Buchung auf demselben Konto zum selben Beleg mit einem Betrag, der zu keiner Gruppe passt
    await sql.begin(async (tx) => {
      const [entry] = await tx<{ id: string }[]>`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
        values ('2025-03-01', 'Nachtrag Arbeitszimmer', 'document', ${id}, 'SKR03') returning id`;
      await tx`insert into journal_lines (entry_id, account, debit, credit, tax_code)
        values (${entry!.id}, '4288', 5_000, 0, 'VSt19'), (${entry!.id}, '1890', 0, 5_000, null)`;
      await tx`update journal_entries set locked_at = now() where id = ${entry!.id}`;
    });

    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    const zeilen = a.halbjahre.flatMap((h) => h.monate.flatMap((m) => m.zeilen));
    expect(zeilen).toHaveLength(2);
    expect(zeilen.find((z) => z.datum === "2025-02-10")).toMatchObject({ betrieblich: 10_000, netto: 10_000, steuer: 1_900, brutto: 11_900, privat: 0 });
    // Die Zeile mit 50,00 € trägt Netto, Steuer und Privatanteil nicht: Der Beleg hat 100,00 € netto, nicht 50,00 €.
    // Betr. brutto steht mit 0,00 €, damit die 119,00 € des Belegs nicht um 50,00 € doppelt erscheinen.
    expect(zeilen.find((z) => z.datum === "2025-03-01")).toMatchObject({ betrieblich: 5_000, netto: 0, steuer: 0, brutto: 0, privat: 0 });
    const hinweis = a.hinweise.filter((h) => h.includes("keiner Position des Belegs"));
    expect(hinweis).toHaveLength(1);
    expect(hinweis[0]).toContain("50,00\u00a0€");
  }, 30_000);

  it("nennt die Buchung einer Betriebskosten-Gutschrift „Gutschrift Betriebskosten und Heizung“ statt der ersten Kostenposition (#3577, #3668)", async () => {
    await firma("SKR03");
    // Dreizehn Kostenposten zu 19 %, je halb privat: 1.547,00 € Aufwand brutto (13 × 119,00 €), Zahlungen 1.785,00 € → Guthaben 238,00 €.
    // Der erste Posten „Hausmeister“ steht nur zufällig vorn; der eine Posten „Wasser“ unter dreizehn macht daraus keine Wasserabrechnung.
    const posten = [
      "Hausmeister",
      "Versicherung",
      "Grundsteuer",
      "Müllabfuhr",
      "Schornsteinfeger",
      "Außenanlage",
      "Beleuchtung",
      "Aufzug",
      "Heizungswartung",
      "Wasser",
      "Reinigung",
      "Fahrstuhl",
      "Sonstiges",
    ];
    await abrechnungBeleg(
      "2025-09-30",
      posten.map((beschreibung) => ({ taxRate: 1900, gesamt: 10_000, privat: 5_000, beschreibung })),
      -23_800,
      178_500,
      "Betriebskosten",
    );

    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.ohneZahlung).toHaveLength(1);
    expect(a.ohneZahlung[0]).toMatchObject({ bezeichnung: "Gutschrift Betriebskosten und Heizung", netto: -10_000, steuer: -1_900, privat: -11_900 });

    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    const blatt = pdfText(datei.pdf).replace(/\s+/g, " ");
    expect(blatt).toContain("Gutschrift Betriebskosten und Heizung");
    expect(blatt).not.toContain("Hausmeister");
    expect(blatt).not.toContain("Gutschrift Frischwasser");
    // Auch der Kurztext im Belegverzeichnis trägt den Buchungstext, nicht die erste Kostenposition
    expect(blatt).toContain("Hausverwaltung Muster · Gutschrift Betriebskosten und Heizung");
  }, 30_000);

  it("nennt die Buchung einer Betriebskosten-Nachzahlung „Nachzahlung Betriebskosten und Heizung“ (#3577, #3668)", async () => {
    await firma("SKR03");
    // 19 %: Hausmeister 600,00 €, 0 %: Grundsteuer 400,00 €, je halb privat; Zahlungen 914,00 €, Nachzahlung 200,00 €
    await abrechnungBeleg(
      "2025-05-05",
      [
        { taxRate: 1900, gesamt: 60_000, privat: 30_000, beschreibung: "Hausmeister" },
        { taxRate: 0, gesamt: 40_000, privat: 20_000, beschreibung: "Grundsteuer" },
      ],
      20_000,
      91_400,
      "Betriebskosten",
    );

    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.ohneZahlung).toHaveLength(2);
    expect(a.ohneZahlung.map((z) => z.bezeichnung)).toEqual(["Nachzahlung Betriebskosten und Heizung", "Nachzahlung Betriebskosten und Heizung"]);
  }, 30_000);

  it("gibt einer Wasser-Abrechnung je Satz die Beschreibung ihres Postens: „Gutschrift Frischwasser“ und „Gutschrift Abwasser“ (#3577, #3616, #3668)", async () => {
    await firma("SKR03");
    // Wasser 7 % (300,00 €, davon 60,00 € Grundpreis) und Abwasser 0 % (100,00 €), je halb privat; Aufwand 421,00 €,
    // Zahlungen 669,00 € → Guthaben 248,00 €. Jede Kostenposition nennt Wasser (auch Abwasser), also ist es eine
    // Wasserabrechnung: Je Satz gilt die erste Beschreibung seiner Posten; ein Posten, der nur „Wasser“ heißt, trägt
    // den Art-Text „Frischwasser“ (#3668), der Belegtext lautet „Gutschrift Frischwasser“.
    await abrechnungBeleg(
      "2025-08-20",
      [
        { taxRate: 700, gesamt: 24_000, privat: 12_000, beschreibung: "Wasser" },
        { taxRate: 700, gesamt: 6_000, privat: 3_000, beschreibung: "Wasser Grundpreis" },
        { taxRate: 0, gesamt: 10_000, privat: 5_000, beschreibung: "Abwasser" },
      ],
      -24_800,
      66_900,
      "Wasserabrechnung",
    );

    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.ohneZahlung).toHaveLength(2);
    expect(a.ohneZahlung.map((z) => z.bezeichnung)).toEqual(["Gutschrift Frischwasser", "Gutschrift Abwasser"]);
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    const blatt = pdfText(datei.pdf).replace(/\s+/g, " ");
    expect(blatt).toContain("Gutschrift Frischwasser");
    expect(blatt).toContain("Gutschrift Abwasser");
    // Das Belegverzeichnis führt weiter den Art-Text des Belegs, nicht die einzelne Positionsbeschreibung
    expect(blatt).toContain("Hausverwaltung Muster · Gutschrift Frischwasser");
    expect(blatt).not.toContain("Wasserabrechnung");
    expect(blatt).not.toContain("Wasser Grundpreis");
  }, 30_000);

  it("trennt die Gutschrift einer Wasser-Abrechnung in „Gutschrift Frischwasser“ und „Gutschrift Abwasser“ (#3616)", async () => {
    await firma("SKR03");
    // Frischwasser 7 % (200,00 € brutto) und Abwasser 0 % (100,00 € brutto), keine private Nutzung; Zahlungen 157,00 €
    // gegen Aufwand 314,00 € → Guthaben 157,00 €, je Satz im Verhältnis der Kosten (7 %: 107,00 €, 0 %: 50,00 €).
    await abrechnungBeleg(
      "2025-08-20",
      [
        { taxRate: 700, gesamt: 20_000, privat: 0, beschreibung: "Frischwasser" },
        { taxRate: 0, gesamt: 10_000, privat: 0, beschreibung: "Abwasser" },
      ],
      -15_700,
      31_400,
      "Wasserabrechnung",
    );

    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.ohneZahlung).toHaveLength(2);
    const frisch = a.ohneZahlung.find((z) => z.bezeichnung === "Gutschrift Frischwasser")!;
    const abwasser = a.ohneZahlung.find((z) => z.bezeichnung === "Gutschrift Abwasser")!;
    expect(frisch).toMatchObject({ netto: -9_782, steuer: -685, brutto: -10_467, betrieblich: -9_782 });
    expect(Math.abs(frisch.privat)).toBe(0);
    expect(abwasser).toMatchObject({ netto: -5_233, brutto: -5_233, betrieblich: -5_233 });
    expect(Math.abs(abwasser.steuer)).toBe(0);
    expect(Math.abs(abwasser.privat)).toBe(0);
    // Die zwei Zeilen zusammen sind der unveränderte Gutschriftbetrag des Journals
    expect(frisch.netto + frisch.steuer + abwasser.netto).toBe(-15_700);
    const { summe } = await zaehlen(a);
    expect(summe("betrieblich")).toBe(-15_015);
    expect(await saldoKonto("4288")).toBe(-15_015);
    expect(await saldoKonto("1571")).toBe(-685);

    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    const blatt = pdfText(datei.pdf).replace(/\s+/g, " ");
    expect(blatt).toContain("Gutschrift Frischwasser");
    expect(blatt).toContain("Gutschrift Abwasser");
    // Belegverzeichnis: der Kurztext des Belegs bleibt der Art-Text, nicht eine einzelne Kostenart
    expect(blatt).toContain("Hausverwaltung Muster · Gutschrift Frischwasser");
  }, 30_000);

  it("nennt die Nachzahlung einer Wasser-Abrechnung nach ihrer Kostenart: „Nachzahlung Frischwasser“/„Nachzahlung Abwasser“ (#3616)", async () => {
    await firma("SKR03");
    // Frischwasser 7 % (200,00 € brutto) und Abwasser 0 % (100,00 € brutto), Zahlungen 157,00 € → Nachzahlung 157,00 €
    await abrechnungBeleg(
      "2025-08-20",
      [
        { taxRate: 700, gesamt: 20_000, privat: 0, beschreibung: "Frischwasser" },
        { taxRate: 0, gesamt: 10_000, privat: 0, beschreibung: "Abwasser" },
      ],
      15_700,
      15_700,
      "Wasserabrechnung",
    );

    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.ohneZahlung).toHaveLength(2);
    expect(a.ohneZahlung.map((z) => z.bezeichnung).sort()).toEqual(["Nachzahlung Abwasser", "Nachzahlung Frischwasser"]);
    expect(a.ohneZahlung.find((z) => z.bezeichnung === "Nachzahlung Frischwasser")).toMatchObject({ netto: 9_782, steuer: 685, brutto: 10_467 });
    expect(a.ohneZahlung.find((z) => z.bezeichnung === "Nachzahlung Abwasser")).toMatchObject({ netto: 5_233, brutto: 5_233 });
    expect(Math.abs(a.ohneZahlung.find((z) => z.bezeichnung === "Nachzahlung Abwasser")!.steuer)).toBe(0);
  }, 30_000);

  it("fällt für einen Satz ohne Beschreibung auf den Art-Text der Abrechnung zurück (#3616)", async () => {
    await firma("SKR03");
    // Frischwasser 7 % (200,00 € brutto) und Abwasser 0 % (100,00 € brutto) ohne eigene Beschreibung; die eine Art ist
    // über den 7 %-Posten belegt, der 0 %-Satz trägt deshalb den Art-Text „Gutschrift Frischwasser“ (#3668).
    // Der 7 %-Posten trägt bewusst eine Mischbeschreibung, damit sich der Rückfall von seiner eigenen Beschreibung unterscheidet.
    await abrechnungBeleg(
      "2025-08-20",
      [
        { taxRate: 700, gesamt: 20_000, privat: 0, beschreibung: "Frischwasser Zähler" },
        { taxRate: 0, gesamt: 10_000, privat: 0, beschreibung: "" },
      ],
      -15_700,
      31_400,
      "Wasserabrechnung",
    );

    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.ohneZahlung).toHaveLength(2);
    expect(a.ohneZahlung.map((z) => z.bezeichnung)).toEqual(["Gutschrift Frischwasser Zähler", "Gutschrift Frischwasser"]);
  }, 30_000);

  it("benennt die allein tragende Zeile einer Ein-Satz-Abrechnung einer Art „Gutschrift Frischwasser“ (#3616)", async () => {
    await firma("SKR03");
    // Frischwasser 7 % (200,00 € brutto, 14,00 € USt), keine private Nutzung; Guthaben 100,00 €. Die eine Aufwandszeile
    // trägt den ganzen Beleg (`ganz.beschreibung`); sie heißt wie ihre Gruppe, der Belegtext im Belegverzeichnis bleibt der
    // Art-Text „Gutschrift Frischwasser“ (#3668). Der Fall hält die Änderung an `ganz.beschreibung` fest (Plan-Review-R1-Blocker 2).
    await abrechnungBeleg("2025-08-20", [{ taxRate: 700, gesamt: 20_000, privat: 0, beschreibung: "Frischwasser" }], -10_000, 31_400, "Wasserabrechnung");

    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.ohneZahlung).toHaveLength(1);
    expect(a.ohneZahlung[0]!.bezeichnung).toBe("Gutschrift Frischwasser");
    expect(a.ohneZahlung[0]!.netto + a.ohneZahlung[0]!.steuer).toBe(-10_000);
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    const blatt = pdfText(datei.pdf).replace(/\s+/g, " ");
    expect(blatt).toContain("Gutschrift Frischwasser");
    // Belegverzeichnis/Kurztext: weiter der Buchungstext des Belegs, nicht die einzelne Positionsbeschreibung
    expect(blatt).toContain("Hausverwaltung Muster · Gutschrift Frischwasser");
    expect(blatt).not.toContain("Wasserabrechnung");
  }, 30_000);

  it("trimmt umschließende Leerzeichen einer gespeicherten Positionsbeschreibung (#3616)", async () => {
    await firma("SKR03");
    // Rohwerte wie aus Import oder Altbestand umgehen den Eingabefilter (`splits.ts` trimmt beim Speichern); in die
    // Bezeichnung gehören sie ohne umschließende Leerzeichen. Die Schreibweise bleibt die gespeicherte Beschreibung.
    await abrechnungBeleg(
      "2025-08-20",
      [
        { taxRate: 700, gesamt: 20_000, privat: 0, beschreibung: "Frischwasser" },
        { taxRate: 0, gesamt: 10_000, privat: 0, beschreibung: "Abwasser" },
      ],
      -15_700,
      31_400,
      "Wasserabrechnung",
      async (docId) => {
        await sql`update document_splits set description = '  Frischwasser  ' where document_id = ${docId} and category = 'arbeitszimmer' and tax_rate = 700`;
        await sql`update document_splits set description = ' Abwasser ' where document_id = ${docId} and category = 'arbeitszimmer' and tax_rate = 0`;
      },
    );

    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.ohneZahlung).toHaveLength(2);
    expect(a.ohneZahlung.map((z) => z.bezeichnung)).toEqual(["Gutschrift Frischwasser", "Gutschrift Abwasser"]);
  }, 30_000);

  it("setzt ganz.beschreibung einer Ein-Art-Abrechnung mit zwei Sätzen auf die erste Gruppe (#3616)", async () => {
    await firma("SKR03");
    const id = await abrechnungBeleg(
      "2025-08-20",
      [
        { taxRate: 700, gesamt: 20_000, privat: 0, beschreibung: "Frischwasser" },
        { taxRate: 0, gesamt: 10_000, privat: 0, beschreibung: "Abwasser" },
      ],
      -15_700,
      31_400,
      "Wasserabrechnung",
    );
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { schema } = await import("../../db/index.ts");
    const { belege } = await import("./arbeitszimmer-belege.ts");
    const beleg = (await belege([id], drizzle(sql, { schema }) as unknown as Parameters<typeof belege>[1])).get(id)!;
    expect(beleg.gruppen.map((g) => g.beschreibung)).toEqual(["Gutschrift Frischwasser", "Gutschrift Abwasser"]);
    expect(beleg.ganz.beschreibung).toBe("Gutschrift Frischwasser");
  }, 30_000);

  it("nimmt bei mehreren Beschreibungen eines Satzes die erste in Lesereihenfolge (#3616)", async () => {
    await firma("SKR03");
    // Dieselbe Wasser-Abrechnung wie oben, aber „Wasser Grundpreis“ steht vor „Wasser“: Je Satz gilt die erste nicht-leere
    // Beschreibung seiner Posten in Positionsreihenfolge, auch wenn die knappere dahinter steht — wie bei jeder gewöhnlichen
    // Gruppe (#3519). Nur ein Posten, der genau „Wasser“ heißt, trägt den Art-Text „Frischwasser“; die Zusammensetzung bleibt
    // „Wasser Grundpreis“ (#3668). Der Test hält die Reihenfolge fest, statt sie zu verschweigen; die Gegenrichtung steht oben.
    await abrechnungBeleg(
      "2025-08-20",
      [
        { taxRate: 700, gesamt: 6_000, privat: 3_000, beschreibung: "Wasser Grundpreis" },
        { taxRate: 700, gesamt: 24_000, privat: 12_000, beschreibung: "Wasser" },
        { taxRate: 0, gesamt: 10_000, privat: 5_000, beschreibung: "Abwasser" },
      ],
      -24_800,
      66_900,
      "Wasserabrechnung",
    );

    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.ohneZahlung).toHaveLength(2);
    expect(a.ohneZahlung.map((z) => z.bezeichnung)).toEqual(["Gutschrift Wasser Grundpreis", "Gutschrift Abwasser"]);
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    const blatt = pdfText(datei.pdf).replace(/\s+/g, " ");
    expect(blatt).toContain("Gutschrift Wasser Grundpreis");
    expect(blatt).toContain("Gutschrift Abwasser");
    expect(blatt).not.toContain("Wasserabrechnung");
  }, 30_000);

  it("benennt eine Strom-Abrechnung „Gutschrift Strom“ und hält das Wortkriterium bei „Grundpreis“ fest (#3577)", async () => {
    await firma("SKR03");
    // Strom 19 %: 100,00 € und 20,00 € Grundpreis, je halb privat. Beide Beschreibungen tragen „Strom“ („Strom Grundpreis“),
    // also Gutschrift Strom; Zahlungen 214,20 € gegen Aufwand 142,80 € → Guthaben 71,40 €.
    await abrechnungBeleg(
      "2025-08-20",
      [
        { taxRate: 1900, gesamt: 20_000, privat: 10_000, beschreibung: "Strom" },
        { taxRate: 1900, gesamt: 4_000, privat: 2_000, beschreibung: "Strom Grundpreis" },
      ],
      -7_140,
      21_420,
      "Stromabrechnung",
    );
    // Gegenprobe zum Wortkriterium: Ein Posten, der nur „Grundpreis“ heißt, enthält `strom` nicht; dann bleibt es
    // Betriebskosten und Heizung (#3668).
    await abrechnungBeleg(
      "2025-08-21",
      [
        { taxRate: 1900, gesamt: 20_000, privat: 10_000, beschreibung: "Strom" },
        { taxRate: 1900, gesamt: 4_000, privat: 2_000, beschreibung: "Grundpreis" },
      ],
      7_140,
      7_140,
      "Stromabrechnung",
    );

    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.ohneZahlung).toHaveLength(2);
    expect(a.ohneZahlung.map((z) => z.bezeichnung).sort()).toEqual(["Gutschrift Strom", "Nachzahlung Betriebskosten und Heizung"]);
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    const blatt = pdfText(datei.pdf).replace(/\s+/g, " ");
    expect(blatt).toContain("Gutschrift Strom");
    expect(blatt).toContain("Nachzahlung Betriebskosten und Heizung");
    expect(blatt).not.toContain("Stromabrechnung");
  }, 30_000);

  it("lässt bei Saldo 0 die erste Positionsbeschreibung stehen und nimmt keine Ein-Art-Benennung (#3616)", async () => {
    await firma("SKR03");
    // Der Beleg nennt Saldo 0 (Aufwand und Zahlungen gleich), der eingetragene Betrag weicht davon ab (etwa nach einer
    // Korrektur an der Maske). Ohne Richtung gilt keine Ein-Art-Benennung „Gutschrift Frischwasser“/„Gutschrift
    // Abwasser“: Belegtext und jede Gruppe tragen die erste nicht-leere Positionsbeschreibung. Gespeichert als Entwurf,
    // denn die Betragsprobe gegen den Saldo hält die Buchung an.
    const id = await abrechnungBeleg(
      "2025-08-20",
      [
        { taxRate: 700, gesamt: 20_000, privat: 0, beschreibung: "Frischwasser" },
        { taxRate: 0, gesamt: 10_000, privat: 0, beschreibung: "Abwasser" },
      ],
      0,
      31_400,
      "Wasserabrechnung",
      undefined,
      { betrag: -15_700, buchen: false },
    );
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { schema } = await import("../../db/index.ts");
    const { belege } = await import("./arbeitszimmer-belege.ts");
    const beleg = (await belege([id], drizzle(sql, { schema }) as unknown as Parameters<typeof belege>[1])).get(id)!;
    expect(beleg.beschreibung).toBe("Frischwasser");
    expect(beleg.gruppen.map((g) => g.beschreibung)).toEqual(["Frischwasser", "Frischwasser"]);
    expect(beleg.ganz.beschreibung).toBe("Frischwasser");
  }, 30_000);

  it("führt die Gruppen einer Abrechnung nach Steuersatz absteigend, unabhängig von der Zeilenreihenfolge der Beträge (#3616)", async () => {
    await firma("SKR03");
    // Drei Sätze derselben Wasser-Abrechnung, keine private Nutzung: 19 % „Wasser Grundpreis“, 7 % „Frischwasser“,
    // 0 % „Abwasser“. Die Betragszeilen stehen in der Tabelle in aufsteigender Satzreihenfolge (in dieser Reihenfolge
    // eingefügt), die Gruppen müssen trotzdem absteigend kommen: höchster Satz zuerst, wie die Betragsliste des Belegs.
    // Daran hängt auch `ganz.beschreibung`, das die erste Gruppe nimmt.
    const id = await abrechnungBeleg(
      "2025-08-20",
      [
        { taxRate: 1900, gesamt: 10_000, privat: 0, beschreibung: "Wasser Grundpreis" },
        { taxRate: 700, gesamt: 20_000, privat: 0, beschreibung: "Frischwasser" },
        { taxRate: 0, gesamt: 10_000, privat: 0, beschreibung: "Abwasser" },
      ],
      -10_000,
      53_300,
      "Wasserabrechnung",
      async (docId) => {
        const zeilen = await sql<{ taxRate: number; net: number; tax: number }[]>`
          select tax_rate as "taxRate", net, tax from document_amounts where document_id = ${docId} order by tax_rate asc`;
        await sql`delete from document_amounts where document_id = ${docId}`;
        for (const z of zeilen) {
          await sql`insert into document_amounts (document_id, tax_rate, net, tax) values (${docId}, ${z.taxRate}, ${z.net}, ${z.tax})`;
        }
      },
    );
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { schema } = await import("../../db/index.ts");
    const { belege } = await import("./arbeitszimmer-belege.ts");
    const beleg = (await belege([id], drizzle(sql, { schema }) as unknown as Parameters<typeof belege>[1])).get(id)!;
    expect(beleg.gruppen.map((g) => g.satz)).toEqual([1900, 700, 0]);
    expect(beleg.gruppen.map((g) => g.beschreibung)).toEqual(["Gutschrift Wasser Grundpreis", "Gutschrift Frischwasser", "Gutschrift Abwasser"]);
    expect(beleg.ganz.beschreibung).toBe("Gutschrift Wasser Grundpreis");
  }, 30_000);
});
