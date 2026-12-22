import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { formatDecimal, privatanteilInProzent, verweisIssues } from "@haben/core";
import { alsBeleg, mitKontierung } from "./test-kontierung.ts";

/*
 * Belege aus Positionen (#1975, docs/adr/belege-positionen.md): Jeder Beleg speichert seine Kontierung als Positionen,
 * die Beträge je Satz folgen daraus. Ein Beleg mit einer Kategorie für alle Sätze kommt über mitKontierung als
 * Positionen. Telefon-Beispiel aus dem Issue: Internet 33,60 € netto zu 25 % privat, Telefon 8,53 €
 * netto zu 40 % privat; gebucht 30,32 € Aufwand, 5,76 € Vorsteuer, 14,06 € Entnahme.
 */

const KONTEN = {
  SKR03: { internet: "4925", telefon: "4920", buero: "4930", entnahme: "1800", vorsteuer: "1576", verbindlichkeiten: "1600" },
  SKR04: { internet: "6810", telefon: "6805", buero: "6815", entnahme: "2100", vorsteuer: "1406", verbindlichkeiten: "3300" },
} as const;

describe.skipIf(!testDatabaseUrl)("Belege aus Positionen (Postgres, #1975)", () => {
  let documents: typeof import("./index.ts");
  let belegliste: typeof import("./belegliste.ts");
  let duplizieren: typeof import("./duplizieren.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let positionenModul: typeof import("./positionen.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let fileSeq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./index.ts");
    belegliste = await import("./belegliste.ts");
    duplizieren = await import("./duplizieren.ts");
    stammdaten = await import("../stammdaten/index.ts");
    positionenModul = await import("./positionen.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function reset(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(sql)`truncate document_cancellations, vat_returns, write_offs, allocations, cash_entries, asset_depreciations, assets,
      journal_lines, journal_entries, document_splits, document_amounts, documents, exchange_rates, year_closings, cost_centers, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', ${versteuerung}, ${kontenrahmen}, false)`;
  }

  async function beleg(felder: Record<string, unknown>): Promise<string> {
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, fileSeq % 256, Math.floor(fileSeq / 256), 41]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `pos-${fileSeq}.jpg` });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Telekom Deutschland GmbH",
        supplierUstId: "",
        invoiceNumber: `TK-${fileSeq}`,
        documentDate: "2026-09-15",
        dueDate: null,
        payment: "bank",
        note: "",
        amounts: [],
        ...felder,
      } as never),
    );
    return id;
  }

  const positionen = async (id: string) =>
    (await documents.getDocument(id))!.positionen.map(({ category, taxRate, net, tax, description, originalNet }) => ({
      category,
      taxRate,
      net,
      tax,
      description,
      originalNet,
    }));

  const salden = async (id: string) =>
    Object.fromEntries(
      (
        await sql<{ account: string; saldo: number }[]>`select l.account, sum(l.debit - l.credit)::int as saldo
          from journal_lines l join journal_entries e on e.id = l.entry_id
         where e.source_type = 'document' and e.source_id = ${id} group by l.account order by l.account`
      ).map((r) => [r.account, r.saldo]),
    );

  it.each(["SKR03", "SKR04"] as const)("%s: prüft die Sphäre je Mietanteil und storniert beide Anteile in ihrer Sphäre (#3325)", async (kr) => {
    await reset(kr, "soll");
    await sql`update company set rechtsform = 'gmbh', sphaeren = true`;
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    const ideell = await createCostCenter(actor, { dimension: "kost1", code: "1", name: "Verein", sphaere: "ideell" });
    const zweck = await createCostCenter(actor, { dimension: "kost1", code: "3", name: "Kurse", sphaere: "zweckbetrieb" });
    const miete = (kost1Id?: string) =>
      beleg({
        positions: [
          { category: "miete", taxRate: 0, net: 700_00, kost1Id: ideell },
          { category: "miete", taxRate: 0, net: 300_00, kost1Id },
        ],
        amounts: [{ taxRate: 0, net: 1000_00, tax: 0 }],
      });
    const alt = await miete();
    await expect(documents.bookDocument(actor, alt)).rejects.toThrow(/: Position 2 ohne Sphäre/);
    const id = await miete(zweck);
    await documents.bookDocument(actor, id);
    const { sphaerenBericht } = await import("../auswertungen/index.ts");
    const aufwand = async () => {
      const bericht = await sphaerenBericht({ von: "2026-01-01", bis: "2026-12-31", seite: 1 });
      return Object.fromEntries(bericht!.gruppen.map((g) => [g.gruppe, g.aufwand]));
    };
    expect(await aufwand()).toMatchObject({ ideell: 700_00, zweckbetrieb: 300_00 });
    const { cancelDocument } = await import("./cancellation.ts");
    await cancelDocument(actor, id, {}, "2026-10-05");
    expect(await aufwand()).toMatchObject({ ideell: 0, zweckbetrieb: 0 });

    await sql`update company set sphaeren = false`;
    await documents.bookDocument(actor, alt);
    await sql`update company set sphaeren = true`;
    expect(await aufwand()).toMatchObject({ ideell: 700_00, ohneZuordnung: 300_00 });
    await cancelDocument(actor, alt, {}, "2026-10-05");
    expect(await aufwand()).toMatchObject({ ideell: 0, ohneZuordnung: 0 });
  });

  it("behält beim Buchen und Storno beide Fahrzeugkostenstellen auf demselben Konto (#313)", async () => {
    await reset("SKR03", "ist");
    await sql`update company set datev_berater_nr = '29098', datev_mandant_nr = '55003' where id = 1`;
    const { createCostCenter, setCostCenterArchived } = await import("../kostenstellen/index.ts");
    const erste = await createCostCenter(actor, { dimension: "kost1", code: "KFZ_A", name: "Fahrzeug A" });
    const zweite = await createCostCenter(actor, { dimension: "kost1", code: "KFZ_B", name: "Fahrzeug B" });
    const standort = await createCostCenter(actor, { dimension: "kost2", code: "001", name: "Standort" });
    const id = await beleg({
      positions: [
        { category: "kfzBetrieb", taxRate: 1900, net: 6_000, kost1Id: erste, kost2Id: standort },
        { category: "kfzBetrieb", taxRate: 1900, net: 4_000, kost1Id: zweite },
      ],
      amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
    });
    expect((await documents.getDocument(id))!.positionen.map(({ kost1Id, net, tax }) => ({ kost1Id, net, tax }))).toEqual([
      { kost1Id: erste, net: 6_000, tax: 1_140 },
      { kost1Id: zweite, net: 4_000, tax: 760 },
    ]);
    await documents.bookDocument(actor, id);
    expect(await salden(id)).toEqual({ 1576: 1_900, 1600: -11_900, 4530: 10_000 });
    const bank = await import("../bank/index.ts");
    const kontoauszug = [
      '"Girokonto";"DE12 1203 0000 1234 5678 90"',
      '""',
      '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
      '"17.09.26";"17.09.26";"Gebucht";"Testfirma";"Muster-Tankstelle";"Teilzahlung";"Ausgang";"";"-59,50";"";"";""',
    ].join("\n");
    await bank.importStatement(actor, { filename: "teilzahlung.csv", bytes: new TextEncoder().encode(kontoauszug) }, null);
    const [umsatz] = await sql<{ id: string }[]>`select id from bank_transactions where purpose = 'Teilzahlung'`;
    await bank.allocate(actor, { kind: "document", transactionId: umsatz!.id, documentId: id, amount: -5_950 });
    const { kostenstellenBericht } = await import("../auswertungen/kostenstellen-bericht.ts");
    const bericht = await kostenstellenBericht({ von: "2026-09-01", bis: "2026-09-30", seite: 1 });
    expect(bericht.gruppen.map((g) => [g.code, g.betrag])).toEqual([
      [null, 0],
      ["KFZ_A", 6_000],
      ["KFZ_B", 4_000],
    ]);
    const [zuordnung] = await sql<{ id: string }[]>`select id from allocations where document_id = ${id}`;
    await bank.reverseAllocation(actor, zuordnung!.id, "2026-09-18");
    await setCostCenterArchived(actor, erste, true);
    const { cancelDocument } = await import("./cancellation.ts");
    const storno = await cancelDocument(actor, id, {}, "2026-10-05");
    const zeilen = await sql`select l.kost1, l.debit, l.credit from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_type = 'document' and e.source_id = ${id} and l.account = '4530' order by l.kost1, l.credit`;
    expect(zeilen).toEqual([
      { kost1: "KFZ_A", debit: 6_000, credit: 0 },
      { kost1: "KFZ_A", debit: 0, credit: 6_000 },
      { kost1: "KFZ_B", debit: 4_000, credit: 0 },
      { kost1: "KFZ_B", debit: 0, credit: 4_000 },
    ]);
    expect(await salden(id)).toEqual({ 1576: 0, 1600: 0, 4530: 0 });

    const { datevExport } = await import("../auswertungen/datev-export.ts");
    const { parseDatevBuchungsstapel } = await import("@haben/import");
    const { bookings } = parseDatevBuchungsstapel((await datevExport(2026)).bytes);
    const kosten = bookings.filter((b) => b.account === "4530" || b.contraAccount === "4530");
    expect(kosten.map((b) => [b.account, b.date, b.amount, b.costCenter1, b.costCenter2]).sort()).toEqual([
      ["1600", storno.date, 4_000, "KFZ_B", ""],
      ["1600", storno.date, 6_000, "KFZ_A", "001"],
      ["4530", "2026-09-15", 4_000, "KFZ_B", ""],
      ["4530", "2026-09-15", 6_000, "KFZ_A", "001"],
    ]);
    const vorsteuer = bookings.filter((b) => b.account === "1576" || b.contraAccount === "1576");
    expect(vorsteuer.map((b) => [b.amount, b.costCenter1, b.costCenter2])).toEqual([
      [1_900, "", ""],
      [1_900, "", ""],
    ]);
  });

  it.each(["kost1", "kost2"] as const)("lässt einen Konflikt in %s als Entwurf offen (#313)", async (dimension) => {
    await reset("SKR03", "soll");
    await sql`update company set datev_berater_nr = '29098', datev_mandant_nr = '55003' where id = 1`;
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    const a = await createCostCenter(actor, { dimension, code: "MIX_A", name: "Aufwand" });
    const b = await createCostCenter(actor, { dimension, code: "MIX_B", name: "Minderung" });
    const feld = `${dimension}Id` as const;
    const amounts = [
      { taxRate: 1900, net: 10_000, tax: 1_900 },
      { taxRate: 700, net: -9_000, tax: -630 },
    ];
    const positions = [
      { category: "kfzBetrieb", taxRate: 1900, net: 10_000, [feld]: a },
      { category: "buero", taxRate: 700, net: -9_000, [feld]: b },
    ];
    const konflikt = await beleg({ amounts, positions });
    await expect(documents.bookDocument(actor, konflikt)).rejects.toThrow(`Verschiedene ${dimension.toUpperCase()}-Kennungen`);
    expect(await salden(konflikt)).toEqual({});
    expect((await documents.getDocument(konflikt))!.positionen.map((line) => line[feld])).toEqual([a, b]);
    const mitGleicherKostenstelle = await beleg({ amounts, positions: positions.map((line) => ({ ...line, [feld]: a })) });
    await documents.bookDocument(actor, mitGleicherKostenstelle);
    expect(await salden(mitGleicherKostenstelle)).toMatchObject({ 4530: 10_000, 4930: -9_000, 1600: -2_270 });

    const { datevExport } = await import("../auswertungen/datev-export.ts");
    const { parseDatevBuchungsstapel } = await import("@haben/import");
    const { bookings } = parseDatevBuchungsstapel((await datevExport(2026)).bytes);
    const kostenstelle = dimension === "kost1" ? { costCenter1: "MIX_A" } : { costCenter2: "MIX_A" };
    expect(bookings).toContainEqual(expect.objectContaining({ account: "4530", contraAccount: "4930", amount: 9_000, ...kostenstelle }));
  });

  it("ändert die Rundung des abziehbaren Bewirtungsaufwands durch Kostenstellen nicht (#313)", async () => {
    await reset("SKR03", "ist");
    const { euerForYear } = await import("../auswertungen/reports.ts");
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    const a = await createCostCenter(actor, { dimension: "kost1", code: "PROJKOST_A", name: "Projekt A" });
    const b = await createCostCenter(actor, { dimension: "kost1", code: "PROJKOST_B", name: "Projekt B" });
    const erfassen = async (kost1Ids?: [string, string]) => {
      const id = await beleg({
        payment: "privat",
        positions: [
          { category: "bewirtung", taxRate: 0, net: 1_002, kost1Id: kost1Ids?.[0] },
          { category: "bewirtung", taxRate: 0, net: 1_003, kost1Id: kost1Ids?.[1] },
        ],
      });
      await documents.bookDocument(actor, id);
      return id;
    };
    const neutral = await erfassen();
    const vor = await euerForYear(2026);
    const aufwand = (euer: typeof vor) => euer.ausgaben.find(({ key }) => key === "ausgabe:bewirtung")?.amount;
    // § 4 Abs. 5 Satz 1 Nr. 2 EStG: 20,05 € × 70 % = 14,035 €, gerundet 14,04 €.
    expect(aufwand(vor)).toBe(1_404);
    expect(vor.bewirtungNichtAbziehbar).toBe(601);
    const mitKostenstellen = await erfassen([a, b]);
    const nach = await euerForYear(2026);
    expect(await salden(mitKostenstellen)).toEqual(await salden(neutral));
    expect(aufwand(nach)).toBe(2_808);
    expect(nach.bewirtungNichtAbziehbar).toBe(1_202);

    const { cancelDocument } = await import("./cancellation.ts");
    await cancelDocument(actor, mitKostenstellen, {}, "2026-10-05");
    const storniert = await euerForYear(2026);
    expect(aufwand(storniert)).toBe(1_404);
    expect(storniert.bewirtungNichtAbziehbar).toBe(601);
  });

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const) {
    it(`${kontenrahmen}, ${versteuerung}: Positionen mit Entnahme und korrigierter Steuer je Satz buchen das Telefon-Beispiel`, async () => {
      await reset(kontenrahmen, versteuerung);
      const k = KONTEN[kontenrahmen];
      const id = await beleg({
        positions: [
          { category: "internet", taxRate: 1900, net: 2_520, description: "Internet" },
          { category: "privatentnahme", taxRate: 1900, net: 840, description: "25 % von Internet" },
          { category: "telefon", taxRate: 1900, net: 512, description: "Telefon" },
          { category: "privatentnahme", taxRate: 1900, net: 341, description: "40 % von Telefon" },
        ],
        // 19 % von 42,13 € sind gerundet 8,00 €; die Rechnung weist 8,01 € aus, und gebucht wird dieser Wert
        amounts: [{ taxRate: 1900, net: 0, tax: 801 }],
      });
      const geladen = (await documents.getDocument(id))!;
      expect(geladen.amounts.map(({ taxRate, net, tax }) => ({ taxRate, net, tax }))).toEqual([{ taxRate: 1900, net: 4_213, tax: 801 }]);
      expect(geladen.document).toMatchObject({ category: null, ownAccountId: null, privateShare: 0, gross: 5_014 });
      // Jede Position behält ihre Beschreibung
      expect(geladen.positionen.map((p) => p.description)).toEqual(["Internet", "25 % von Internet", "Telefon", "40 % von Telefon"]);
      await documents.bookDocument(actor, id);
      expect(await salden(id)).toEqual({
        [k.internet]: 2_520,
        [k.telefon]: 512,
        [k.vorsteuer]: 576,
        [k.entnahme]: 1_406,
        [k.verbindlichkeiten]: -5_014,
      });
    });
  }

  // Regel der Steuerberatung (#1975): Privatanteil vom Brutto der Position, kaufmännisch gerundet, der Betrieb trägt den Rest
  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const) {
    it(`${kontenrahmen}, ${versteuerung}: eine vom Brutto abgespaltene Entnahme behält ihre Steuer, 14,00 € Entnahme und 5,09 € Vorsteuer`, async () => {
      await reset(kontenrahmen, versteuerung);
      const k = KONTEN[kontenrahmen];
      // Telefon 34,99 € brutto, davon 40 % privat = 14,00 € (11,76 € netto, 2,24 € Steuer); Internet 9,90 €, Telefon 1,01 €
      const id = await beleg({
        positions: [
          { category: "telefon", taxRate: 1900, net: 1_764, description: "Telefon" },
          { category: "privatentnahme", taxRate: 1900, net: 1_176, tax: 224, description: "" },
          { category: "internet", taxRate: 1900, net: 832, description: "Internet" },
          { category: "telefon", taxRate: 1900, net: 85, description: "Telefon" },
        ],
        amounts: [{ taxRate: 1900, net: 0, tax: 733 }],
      });
      expect((await positionen(id)).map((p) => [p.category, p.net, p.tax])).toEqual([
        ["telefon", 1_764, 335],
        ["privatentnahme", 1_176, 224],
        ["internet", 832, 158],
        ["telefon", 85, 16],
      ]);
      await documents.bookDocument(actor, id);
      expect(await salden(id)).toEqual({
        [k.telefon]: 1_849,
        [k.internet]: 832,
        [k.vorsteuer]: 509,
        [k.entnahme]: 1_400,
        [k.verbindlichkeiten]: -4_590,
      });
    });

    it(`${kontenrahmen}, ${versteuerung}: ein Privatanteil in Prozent wird vom Brutto gerechnet`, async () => {
      await reset(kontenrahmen, versteuerung);
      const k = KONTEN[kontenrahmen];
      // 25 % von 11,92 € brutto = 2,98 €; Netto und Steuer je für sich gerundet wären 2,51 € + 0,48 € = 2,99 €
      const id = await beleg({ category: "telefon", privateShare: 25, amounts: [{ taxRate: 1900, net: 1_002, tax: 190 }] });
      expect((await positionen(id)).map((p) => [p.category, p.net, p.tax])).toEqual([
        ["telefon", 752, 142],
        ["privatentnahme", 250, 48],
      ]);
      await documents.bookDocument(actor, id);
      expect(await salden(id)).toEqual({ [k.telefon]: 752, [k.vorsteuer]: 142, [k.entnahme]: 298, [k.verbindlichkeiten]: -1_192 });
    });
  }

  it("lehnt eine eigene Steuer an einer betrieblichen Position ab", async () => {
    await reset("SKR03", "soll");
    await expect(
      beleg({
        positions: [{ category: "telefon", taxRate: 1900, net: 1_000, tax: 190, description: "" }],
        amounts: [],
      }),
    ).rejects.toThrow(/nur an einer Privatentnahme/);
  });

  it("verteilt nach Netto, wenn zu einem Satz nur eine Entnahme gehört und ihre Steuer nicht die ganze Steuer ist", async () => {
    await reset("SKR04", "ist");
    const id = await beleg({
      amounts: [
        { taxRate: 1900, net: 1_000, tax: 190 },
        { taxRate: 700, net: 500, tax: 35 },
      ],
      positions: [
        { category: "telefon", taxRate: 1900, net: 1_000, description: "" },
        { category: "privatentnahme", taxRate: 700, net: 500, tax: 20, description: "" },
      ],
    });
    // Ohne betriebliche Position zu 7 % bliebe der Rest von 0,15 € ohne Zeile, und der Beleg wäre nicht buchbar
    expect((await positionen(id)).map((p) => [p.category, p.taxRate, p.tax])).toEqual([
      ["telefon", 1900, 190],
      ["privatentnahme", 700, 35],
    ]);
  }, 60_000);

  // Beide Eingabearten, Kontenrahmen und Versteuerungsarten je einmal (docs/mitwirken.md)
  const varianten = [
    ["brutto", "SKR03", "soll"],
    ["netto", "SKR04", "ist"],
  ] as const;
  it.each(varianten)("Fremdwährung: angezeigter Privatanteil %s erneut eingegeben bucht gleich (%s, %s, #2782)", async (basis, kontenrahmen, versteuerung) => {
    await reset(kontenrahmen, versteuerung);
    await stammdaten.storeExchangeRates(actor, [{ currency: "USD", month: "2026-09", rate: "1" }], "bmf");
    const { positionenAusDetail } = await import("../../../routes/_app/belege/-beleg-laden.ts");
    const { aenderePositionen, positionenFuerSpeichern } = await import("../../../routes/_app/belege/-beleg-positionen.ts");
    const { entnahme } = await import("../../../routes/_app/belege/-beleg-privatanteil.ts");
    const daten = {
      supplierUstId: "",
      dueDate: null,
      note: "",
      currency: "USD",
      statedGross: 1006,
      documentDate: "2026-09-15",
      supplierName: "Telekom Deutschland GmbH",
      payment: "bank" as const,
      amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 845, originalTax: 161 }],
    };
    const id = await beleg({
      ...daten,
      positions: [
        { category: "telefon", taxRate: 1900, net: 211, description: "" },
        { category: "privatentnahme", taxRate: 1900, net: 634, description: "", parentId: 1 },
      ],
    });
    const detail = (await documents.getDocument(id))!;
    const zeilen = positionenAusDetail(detail.positionen, detail.amounts, true, basis);
    const anteil = zeilen[1]!;
    const privat = entnahme(zeilen[0]!, anteil, basis)!;
    const anzeige = anteil.privatBetrag ?? formatDecimal(basis === "brutto" ? privat.net + privat.tax : privat.net);
    const vorher = await positionen(id);
    const wieder = aenderePositionen(zeilen, anteil.key, { privatBetrag: anzeige }, basis);
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        ...daten,
        invoiceNumber: detail.document.invoiceNumber,
        positions: positionenFuerSpeichern(wieder, basis),
      } as never),
    );
    expect.soft(anzeige).toBe(basis === "brutto" ? "7,55" : "6,34");
    expect.soft(await positionen(id)).toEqual(vorher);
    expect((await documents.getDocument(id))!.document.statedGross).toBe(1006);
    await documents.bookDocument(actor, id);
    expect.soft((await salden(id))[KONTEN[kontenrahmen].entnahme]).toBe(755);
  });

  it.each(varianten)("Privatanteil in USD bei bekanntem und späterem Kurs (%s, %s, %s, #2470)", async (_basis, rahmen, art) => {
    await reset(rahmen, art);
    const daten = {
      currency: "USD",
      supplierName: "Telekom Deutschland GmbH",
      supplierUstId: "",
      documentDate: "2026-09-15",
      payment: "bank",
      dueDate: null,
      note: "",
      amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 502, originalTax: 95 }],
      positions: [
        { category: "telefon", taxRate: 1900, net: 301, description: "Telefon" },
        { category: "privatentnahme", taxRate: 1900, net: 201, parentId: 1 },
      ],
    };
    const wartend = await beleg(daten);
    await stammdaten.storeExchangeRates(actor, [{ currency: "USD", month: "2026-09", rate: "1.10" }], "bmf");
    expect(await documents.applyPublishedRates(actor)).toBe(1);
    const sofort = await beleg(daten);
    // 40 % von 5,42 € brutto = 2,17 €, von 0,86 € Steuer = 0,34 €. Für den Betrieb bleiben 0,52 € Vorsteuer.
    for (const id of [sofort, wartend]) {
      const betraege = await positionen(id);
      expect(betraege.map(({ net, tax }) => [net, tax])).toEqual([
        [273, 52],
        [183, 34],
      ]);
      const { invoiceNumber } = (await documents.getDocument(id))!.document;
      await documents.updateDocument(actor, id, mitKontierung({ ...daten, invoiceNumber } as never));
      expect(await positionen(id)).toEqual(betraege);
      await documents.bookDocument(actor, id);
      expect((await salden(id))[KONTEN[rahmen].vorsteuer]).toBe(52);
    }
  });

  it("verwendet bei identischem USD-Netto den passenden ganzen Satz (#2470)", async () => {
    await reset("SKR03", "soll");
    await stammdaten.storeExchangeRates(actor, [{ currency: "USD", month: "2026-09", rate: "1.10" }], "bmf");
    const id = await beleg({
      currency: "USD",
      amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 631, originalTax: 120 }],
      positions: [
        { category: "telefon", taxRate: 1900, net: 379 },
        { category: "privatentnahme", taxRate: 1900, net: 252, parentId: 1 },
      ],
    });
    // 39,90 % und 40 % ergeben dieselben USD-Cent. In Euro runden 40 % von 1,09 € auf 0,44 €.
    expect((await positionen(id)).map(({ net, tax }) => [net, tax])).toEqual([
      [345, 65],
      [229, 44],
    ]);
  });

  it("in Fremdwährung zählt eine mitgeschickte Steuer der Entnahme nicht, ihre Steuer folgt dem Euro-Netto", async () => {
    await reset("SKR03", "soll");
    await stammdaten.storeExchangeRates(actor, [{ currency: "USD", month: "2026-09", rate: "1.25" }], "bmf");
    const id = await beleg({
      currency: "USD",
      exchangeRate: null,
      amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 10_000, originalTax: 1_900 }],
      positions: [
        { category: "telefon", taxRate: 1900, net: 7_500, description: "" },
        { category: "privatentnahme", taxRate: 1900, net: 2_500, tax: 400, description: "" },
      ],
    });
    // 100,00 USD zum Kurs 1,25 = 80,00 € netto, 15,20 € Steuer; nach Netto 60,00 € mit 11,40 € und 20,00 € mit 3,80 €
    expect((await positionen(id)).map((p) => [p.category, p.net, p.tax])).toEqual([
      ["telefon", 6_000, 1_140],
      ["privatentnahme", 2_000, 380],
    ]);
  }, 60_000);

  it("speichert eine Kategorie mit Privatanteil als Position und Entnahme und lädt sie so wieder", async () => {
    await reset("SKR03", "soll");
    const id = await beleg({
      category: "telefon",
      privateShare: 40,
      amounts: [
        { taxRate: 1900, net: 853, tax: 162 },
        { taxRate: 700, net: 1_999, tax: 140 },
      ],
    });
    expect(await positionen(id)).toEqual([
      { category: "telefon", taxRate: 1900, net: 512, tax: 97, description: "", originalNet: null },
      { category: "privatentnahme", taxRate: 1900, net: 341, tax: 65, description: "", originalNet: null },
      { category: "telefon", taxRate: 700, net: 1_199, tax: 84, description: "", originalNet: null },
      { category: "privatentnahme", taxRate: 700, net: 800, tax: 56, description: "", originalNet: null },
    ]);
    const geladen = (await documents.getDocument(id))!;
    expect(geladen.document).toMatchObject({ category: null, privateShare: 0 });
    expect(alsBeleg(geladen)).toMatchObject({ category: "telefon", ownAccountId: null });
    // Liste und REST-API nennen die eine Kategorie; als „aufgeteilt“ gilt der Beleg nicht
    const [zeile] = (await belegliste.listDocuments()).filter((d) => d.id === id);
    expect(zeile).toMatchObject({ category: "telefon", splitCount: 0, ownAccount: null });
  });

  it("Zeilen einer Kategorie über zwei Sätze sind ein Beleg mit einer Kategorie, auch beim Erwerb", async () => {
    await reset("SKR04", "ist");
    const id = await beleg({
      supplierUstId: "NL123456789B01",
      reverseCharge: "ig_erwerb",
      positions: [
        { category: "buero", taxRate: 1900, net: 10_000 },
        { category: "buero", taxRate: 700, net: 5_000 },
      ],
      amounts: [
        { taxRate: 1900, net: 10_000, tax: 1_900 },
        { taxRate: 700, net: 5_000, tax: 350 },
      ],
    });
    const geladen = (await documents.getDocument(id))!;
    expect(alsBeleg(geladen).category).toBe("buero");
    await documents.bookDocument(actor, id);
    const s = await salden(id);
    expect(s[KONTEN.SKR04.buero]).toBe(15_000);
    expect(s[KONTEN.SKR04.verbindlichkeiten]).toBe(-15_000);
  });

  it("Fremdwährung ohne Kurs: der Privatanteil bleibt im Netto laut Beleg und folgt dem Kurs, wenn er erscheint", async () => {
    await reset("SKR03", "soll");
    const id = await beleg({
      category: "software",
      privateShare: 20,
      currency: "USD",
      exchangeRate: null,
      amounts: [{ taxRate: 0, net: 0, tax: 0, originalNet: 9_999, originalTax: 0 }],
    });
    expect(await positionen(id)).toEqual([
      { category: "software", taxRate: 0, net: 0, tax: 0, description: "", originalNet: 7_999 },
      { category: "privatentnahme", taxRate: 0, net: 0, tax: 0, description: "", originalNet: 2_000 },
    ]);
    await stammdaten.storeExchangeRates(actor, [{ currency: "USD", month: "2026-09", rate: "1.0812" }], "bmf");
    expect(await documents.applyPublishedRates(actor)).toBe(1);
    // 99,99 USD sind 92,48 €; 20 % davon wie beim Prozentsatz am Beleg gerundet
    expect(await positionen(id)).toEqual([
      { category: "software", taxRate: 0, net: 7_398, tax: 0, description: "", originalNet: 7_999 },
      { category: "privatentnahme", taxRate: 0, net: 1_850, tax: 0, description: "", originalNet: 2_000 },
    ]);
  });

  it("Fremdwährung mit Aufteilung aus dem früheren Formular: die Positionen bleiben, auch mit dem Kurs", async () => {
    await reset("SKR03", "soll");
    const id = await beleg({
      currency: "USD",
      exchangeRate: null,
      amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 10_000, originalTax: 1_900 }],
      positions: [
        { category: "telefon", taxRate: 1900, net: 7_500 },
        { category: "privatentnahme", taxRate: 1900, net: 2_500 },
      ],
    });
    // Stand eines offenen Belegs aus dem früheren Formular: Die Aufteilung blieb, als die Währung danach umgestellt wurde;
    // ihre Zeilen haben kein Netto laut Beleg, ihr Netto ist das eingegebene
    await sql`update document_splits set original_net = null, net = case category when 'telefon' then 7500 else 2500 end where document_id = ${id}`;
    // Mit dem Kurs folgen die Positionen dem Euro-Netto im Verhältnis ihrer Beträge, statt zu einem Privatanteil zu werden
    await stammdaten.storeExchangeRates(actor, [{ currency: "USD", month: "2026-09", rate: "1.25" }], "bmf");
    expect(await documents.applyPublishedRates(actor)).toBe(1);
    expect((await positionen(id)).map(({ category, net }) => ({ category, net }))).toEqual([
      { category: "telefon", net: 6_000 },
      { category: "privatentnahme", net: 2_000 },
    ]);
  });

  it("lehnt Kategorie, Konto und Privatanteil am ganzen Beleg ab, statt sie still fallen zu lassen; leer gehen sie durch", async () => {
    await reset("SKR03", "soll");
    const { id } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 41, 41, 1]), filename: "alt.jpg" });
    const alt: Parameters<typeof documents.updateDocument>[2] = {
      supplierName: "Telekom Deutschland GmbH",
      supplierUstId: "",
      invoiceNumber: "TK-ALT",
      documentDate: "2026-09-15",
      dueDate: null,
      payment: "bank",
      note: "",
      amounts: [{ taxRate: 1900, net: 1_000, tax: 190 }],
      positions: [{ category: "telefon", taxRate: 1900, net: 1_000 }],
    };
    for (const feld of [{ category: "telefon" }, { privateShare: 25 }, { ownAccountId: crypto.randomUUID() }, { splits: [{ category: "telefon" }] }]) {
      await expect(documents.updateDocument(actor, id, { ...alt, ...feld } as never)).rejects.toThrow(/stehen in den Positionen/);
    }
    // Ein Formular von davor schickt sie leer mit
    await documents.updateDocument(actor, id, { ...alt, category: null, ownAccountId: null, privateShare: 0, splits: [] });
    expect((await positionen(id)).map((p) => p.category)).toEqual(["telefon"]);
  });

  it("ein Entwurf ohne Kategorie hat Positionen ohne Kategorie und lässt sich erst mit einer buchen", async () => {
    await reset("SKR03", "soll");
    const id = await beleg({ category: null, amounts: [{ taxRate: 1900, net: 1_000, tax: 190 }] });
    expect(await positionen(id)).toEqual([{ category: null, taxRate: 1900, net: 1_000, tax: 190, description: "", originalNet: null }]);
    const geladen = (await documents.getDocument(id))!;
    expect(documents.bookingIssues(geladen.document, geladen.amounts, "2026-09-20", geladen.positionen)).toContain("Kategorie fehlt");
    expect(alsBeleg(geladen).category).toBeNull();
    const [zeile] = (await belegliste.listDocuments()).filter((d) => d.id === id);
    expect(zeile).toMatchObject({ category: null, splitCount: 0 });
  });

  it("ein offener Alt-Entwurf mit Aufteilung und Privatanteil am Beleg behält seine Aufteilung, auch im Duplikat", async () => {
    await reset("SKR03", "soll");
    const id = await beleg({
      amounts: [{ taxRate: 1900, net: 3_360, tax: 638 }],
      positions: [
        { category: "internet", taxRate: 1900, net: 2_000 },
        { category: "telefon", taxRate: 1900, net: 1_360 },
      ],
    });
    // Stand aus der Zeit vor den Positionen, den Migration 0352 stehen lässt: Aufteilung und daneben ein Privatanteil am
    // Beleg (über einen eigenen Aufruf der Serverfunktion; das Formular schickte mit Aufteilung 0 %, seit #287). Es gelten
    // die gespeicherten Positionen; der Prozentsatz am Beleg wird keine Entnahme, auch nicht im Duplikat
    await sql`update documents set private_share = 25 where id = ${id}`;
    const aufteilung = [
      { category: "internet", net: 2_000 },
      { category: "telefon", net: 1_360 },
    ];
    const kontierung = async (beleg: string) => (await positionen(beleg)).map(({ category, net }) => ({ category, net }));
    expect(await kontierung(id)).toEqual(aufteilung);
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 7, 7, 8]);
    const kopie = await duplizieren.duplicateDocument(actor, id, { bytes, filename: "kopie-aufteilung.jpg" });
    expect(await kontierung(kopie.id)).toEqual(aufteilung);
  });

  it("Duplizieren übernimmt Kategorie und Privatanteil mit derselben Rundung", async () => {
    await reset("SKR03", "soll");
    const id = await beleg({ category: "telefon", privateShare: 25, amounts: [{ taxRate: 1900, net: 1_001, tax: 190 }] });
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 7, 7, 7]);
    const kopie = await duplizieren.duplicateDocument(actor, id, { bytes, filename: "kopie.jpg" });
    expect(await positionen(kopie.id)).toEqual(await positionen(id));
  });

  it("Duplizieren macht aus festgeschriebenem Altbestand ohne Zeilen Positionen mit Kategorie und Entnahme", async () => {
    await reset("SKR03", "soll");
    const id = await beleg({ category: "telefon", privateShare: 25, amounts: [{ taxRate: 1900, net: 1_001, tax: 190 }] });
    const erwartet = await positionen(id);
    // Stand aus der Zeit vor den Positionen: gebucht, Kategorie und Privatanteil am Beleg, keine Zeilen (Migration 0352
    // lässt ihn so). An den Triggern vorbei hergestellt; das Duplikat liest nur
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from document_splits where document_id = ${id}`;
      await tx`update documents set category = 'telefon', private_share = 25, locked_at = now() where id = ${id}`;
    });
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 7, 7, 9]);
    const kopie = await duplizieren.duplicateDocument(actor, id, { bytes, filename: "kopie-altbestand.jpg" });
    expect(await positionen(kopie.id)).toEqual(erwartet);
    expect(erwartet.map((p) => p.category)).toEqual(["telefon", "privatentnahme"]);
    const geladen = (await documents.getDocument(kopie.id))!;
    expect(geladen.document).toMatchObject({ category: null, ownAccountId: null, privateShare: 0, lockedAt: null });
  });

  describe("Positionen aus Belegzeilen (#1975)", () => {
    const altbeleg = (privateShare = 0) => ({ category: "edv" as const, ownAccountId: null, privateShare, fremd: false });
    const saetze = [{ taxRate: 1900 as const, net: 12000, tax: 2280 }];

    it("macht aus drei Zeilen drei Positionen statt einer Summe", () => {
      const ergebnis = positionenModul.positionenAusZeilen(
        [
          { description: "Server A", taxRate: 1900 as const, net: 5000 },
          { description: "Server B", taxRate: 1900 as const, net: 4000 },
          { description: "Montage", taxRate: 1900 as const, net: 3000 },
        ],
        altbeleg(),
        saetze,
      );
      expect(ergebnis).toHaveLength(3);
      expect(ergebnis.map((p) => p.description)).toEqual(["Server A", "Server B", "Montage"]);
      expect(ergebnis.reduce((summe, p) => summe + p.net, 0)).toBe(12000);
      expect(ergebnis.reduce((summe, p) => summe + p.tax, 0)).toBe(2280);
    });

    it("spaltet den Privatanteil je Zeile ab: jede Zeile bekommt ihre eigene Entnahme mit Verweis", () => {
      const ergebnis = positionenModul.positionenAusZeilen(
        [
          { description: "Internet", taxRate: 1900 as const, net: 3360 },
          { description: "Telefon", taxRate: 1900 as const, net: 853 },
        ],
        { ...altbeleg(40), category: "telefon" as const },
        [{ taxRate: 1900 as const, net: 4213, tax: 800 }],
      );
      // Die Steuer des Satzes verteilt sich nach Netto: 800 × 3.360 / 4.213 = 638,03 → 638; 800 × 853 / 4.213 = 161,97 → 162.
      // Je Zeile 40 % vom Brutto, die Steuer 40 % von ihrer Steuer, das Netto der Rest:
      // Internet 3.360 + 638 = 3.998 brutto → 1.599 privat, Steuer 638 × 40 % = 255,20 → 255, Netto 1.344;
      // Telefon 853 + 162 = 1.015 brutto → 406 privat, Steuer 162 × 40 % = 64,80 → 65, Netto 341.
      expect(ergebnis.map((p) => [p.category, p.taxRate, p.net, p.tax, p.parentId])).toEqual([
        ["telefon", 1900, 2016, 383, undefined],
        ["telefon", 1900, 512, 97, undefined],
        ["privatentnahme", 1900, 1344, 255, 1],
        ["privatentnahme", 1900, 341, 65, 2],
      ]);
      // Die Summe bleibt die des Belegs, Entnahme und Betrieb zusammen
      expect(ergebnis.reduce((summe, p) => summe + p.net, 0)).toBe(4213);
      expect(ergebnis.reduce((summe, p) => summe + p.tax, 0)).toBe(800);
      // Die betrieblichen Zeilen behalten ihre Beschreibung, die Entnahme trägt keine
      expect(ergebnis.filter((p) => p.category !== "privatentnahme").map((p) => p.description)).toEqual(["Internet", "Telefon"]);
      expect(verweisIssues(ergebnis)).toEqual([]);
    });

    it("100 % Vorgabe: jede Zeile wird eine Position Privatentnahme, ohne betriebliche Zeile zu 0,00 €", () => {
      const ergebnis = positionenModul.positionenAusZeilen(
        [
          { description: "Internet", taxRate: 1900 as const, net: 3360 },
          { description: "Telefon", taxRate: 1900 as const, net: 853 },
        ],
        { ...altbeleg(100), category: "telefon" as const, kost1Id: "00000000-0000-4000-8000-000000000001" },
        [{ taxRate: 1900 as const, net: 4213, tax: 800 }],
      );
      expect(ergebnis.map((p) => [p.category, p.description, p.net, p.tax, p.parentId, p.ownAccountId, p.kost1Id])).toEqual([
        ["privatentnahme", "Internet", 3360, 638, undefined, null, undefined],
        ["privatentnahme", "Telefon", 853, 162, undefined, null, undefined],
      ]);
      expect(verweisIssues(ergebnis)).toEqual([]);
    });

    it("100 % ohne Zeilen: eine Position Privatentnahme je Satz", () => {
      const ergebnis = positionenModul.positionenAusBeleg({ ...altbeleg(100), category: "telefon" as const }, [
        { taxRate: 1900 as const, net: 4213, tax: 800 },
        { taxRate: 700 as const, net: 1000, tax: 70 },
      ]);
      expect(ergebnis.map((p) => [p.category, p.taxRate, p.net, p.tax, p.parentId ?? null])).toEqual([
        ["privatentnahme", 1900, 4213, 800, null],
        ["privatentnahme", 700, 1000, 70, null],
      ]);
    });

    it("rechnet den Prozentwert aus dem Auslesepfad je Zeile zurück (W1)", () => {
      // Vorher fasste positionenAusZeilen die Entnahme je Satz zusammen (1.685 €, ohne Verweis); die Rückrechnung verteilte
      // sie nach Netto (1.685 × 3.360 / 4.213 = 1.344,03 → 1.344 und 1.685 × 853 / 4.213 = 341,97 → 341), was nach B2
      // 40 % ergibt — oder, wenn der Rest anders fällt, gar keinen Wert. Mit Verweis je Zeile trägt jede Entnahme ihre
      // eigene Rechnung: 3.360 + 638 = 3.998 brutto zu 40 % = 1.599 − 255 Steuer = 1.344; 853 + 162 = 1.015 zu 40 %
      // = 406 − 65 = 341. Beide ergeben genau 40 %. Seit #3035 rundet der Auslesepfad je Steuersatz aus der Summe
      // (bruttoAnteileGruppe); hier fällt der Cent wie bisher, jede Zeile rechnet weiter auf 40 % zurück.
      const ergebnis = positionenModul.positionenAusZeilen(
        [
          { description: "Internet", taxRate: 1900 as const, net: 3360 },
          { description: "Telefon", taxRate: 1900 as const, net: 853 },
        ],
        { ...altbeleg(40), category: "telefon" as const },
        [{ taxRate: 1900 as const, net: 4213, tax: 800 }],
      );
      const betrieb = ergebnis.filter((p) => p.category !== "privatentnahme");
      const entnahmen = ergebnis.filter((p) => p.category === "privatentnahme");
      const gesamt = betrieb.map((b, i) => ({
        description: b.description,
        net: b.net + entnahmen[i]!.net,
        tax: b.tax + entnahmen[i]!.tax,
      }));
      expect(gesamt.map((z) => [z.description, z.net, z.tax])).toEqual([
        ["Internet", 3360, 638],
        ["Telefon", 853, 162],
      ]);
      expect(gesamt.map((z, i) => privatanteilInProzent(z, entnahmen[i]!))).toEqual([40, 40]);
    });

    it("rundet den Privatanteil im Auslesepfad je Steuersatz, nicht je Zeile (#3035)", () => {
      // 13 Zeilen à 77,00 € (64,71 + 12,29) zu 19 %, zusammen 1.001,00 €; 81,25 % privat
      // sind 81,25 % von 1.001,00 € = 813,3125 → 813,31 €. Je Zeile gerundet ergäben die 13 Entnahmen 813,28 €.
      const zeilen = Array.from({ length: 13 }, (_, i) => ({ description: `Miete ${i + 1}`, taxRate: 1900 as const, net: 6_471 }));
      const ergebnis = positionenModul.positionenAusZeilen(zeilen, { ...altbeleg(81.25), category: "miete" as const }, [
        { taxRate: 1900 as const, net: 84_123, tax: 15_977 },
      ]);
      const entnahmen = ergebnis.filter((p) => p.category === "privatentnahme");
      const summe = (feld: "net" | "tax") => entnahmen.reduce((s, p) => s + p[feld], 0);
      expect(entnahmen).toHaveLength(13);
      // Einmal aus der Summe: 683,50 € Netto und 129,81 € Steuer, zusammen 813,31 € (je Zeile 683,41 / 129,87)
      expect([summe("net"), summe("tax")]).toEqual([68_350, 12_981]);
      // Jede Zeile bleibt höchstens einen Cent neben ihrem genauen Anteil von 6.256,25 cent
      expect(entnahmen.map((p) => p.net + p.tax)).toEqual([6_257, 6_257, 6_257, ...Array.from({ length: 10 }, () => 6_256)]);
    });

    it("50 erkannte Zeilen mit Privatanteil ergeben 100 Positionen, die sich wieder speichern lassen (Review #2467)", async () => {
      const { MAX_POSITIONEN, positionInputSchema } = await import("./splits.ts");
      const zeilen = Array.from({ length: 50 }, (_, i) => ({ description: `Zeile ${i + 1}`, taxRate: 1900 as const, net: 1_000 }));
      const ergebnis = positionenModul.positionenAusZeilen(zeilen, { ...altbeleg(40), category: "telefon" as const }, [
        { taxRate: 1900 as const, net: 50_000, tax: 9_500 },
      ]);
      expect(ergebnis).toHaveLength(100);
      const eingabe = ergebnis.map((p) => ({ ...p, parentId: p.parentId ?? null }));
      expect(positionInputSchema.array().max(MAX_POSITIONEN).safeParse(eingabe).success).toBe(true);
    });

    it("jede Entnahme gehört zu ihrer Zeile (parentId), auch bei mehreren Zeilen eines Satzes", () => {
      const ergebnis = positionenModul.positionenAusZeilen(
        [
          { description: "Internet", taxRate: 1900 as const, net: 3000 },
          { description: "Zeitschrift", taxRate: 700 as const, net: 1000 },
          { description: "Buch", taxRate: 700 as const, net: 500 },
        ],
        { ...altbeleg(40), category: "telefon" as const },
        [
          { taxRate: 1900 as const, net: 3000, tax: 570 },
          { taxRate: 700 as const, net: 1500, tax: 105 },
        ],
      );
      // 19 %: 3.000 + 570 = 3.570 brutto → 1.428 privat, Steuer 228, Netto 1.200.
      // 7 %: die Steuer 105 verteilt nach Netto 70 und 35. 1.000 + 70 = 1.070 → 428 privat, Steuer 28, Netto 400;
      // 500 + 35 = 535 → 214 privat, Steuer 14, Netto 200.
      expect(ergebnis.map((p) => [p.category, p.taxRate, p.net, p.tax, p.parentId])).toEqual([
        ["telefon", 1900, 1800, 342, undefined],
        ["telefon", 700, 600, 42, undefined],
        ["telefon", 700, 300, 21, undefined],
        ["privatentnahme", 1900, 1200, 228, 1],
        ["privatentnahme", 700, 400, 28, 2],
        ["privatentnahme", 700, 200, 14, 3],
      ]);
      expect(verweisIssues(ergebnis)).toEqual([]);
    });

    it("rechnet den Privatanteil je Zeile vom Brutto", () => {
      // 25 % von 11,92 € brutto = 2,98 € (2,50 € netto, 0,48 € Steuer), nicht 2,51 € + 0,48 €
      const ergebnis = positionenModul.positionenAusZeilen(
        [{ description: "Telefon", taxRate: 1900 as const, net: 1_002 }],
        { ...altbeleg(25), category: "telefon" as const },
        [{ taxRate: 1900 as const, net: 1_002, tax: 190 }],
      );
      expect(ergebnis.map((p) => [p.category, p.net, p.tax])).toEqual([
        ["telefon", 752, 142],
        ["privatentnahme", 250, 48],
      ]);
    });

    it("ohne Zeilen entstehen keine Positionen", () => {
      expect(positionenModul.positionenAusZeilen([], altbeleg(), saetze)).toEqual([]);
    });
  });

  // Das Formular mit Positionen (#1975) speichert einen Entwurf auch ohne Kategorie; erst das Buchen verlangt sie
  it("Position ohne Kategorie: gespeichert als Entwurf, Buchen verlangt die Kategorie", async () => {
    await reset("SKR03", "ist");
    const id = await beleg({
      positions: [
        { category: "telefon", taxRate: 1900, net: 1_000, description: "Tarif" },
        { category: null, taxRate: 700, net: 500, description: "Noch offen" },
      ],
      statedGross: 1_725,
    });
    expect(await positionen(id)).toEqual([
      { category: "telefon", taxRate: 1900, net: 1_000, tax: 190, description: "Tarif", originalNet: null },
      { category: null, taxRate: 700, net: 500, tax: 35, description: "Noch offen", originalNet: null },
    ]);
    expect((await documents.getDocument(id))!.document.statedGross).toBe(1_725);
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/Kategorie/);
  });
});
