import { formatEuro } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const actor = "test-user";

/*
 * Sonderbetrieb je Gesellschafter (#2541): Sondervergütungen, Sonderbetriebseinnahmen und -ausgaben stehen nicht im Journal,
 * kommen in der Feststellung zum Anteil am Gesamthandsgewinn.
 */
describe.skipIf(!testDatabaseUrl)("GbR: Sonderbetrieb je Gesellschafter (Postgres)", () => {
  let sql: postgres.Sql;
  let stammdaten: typeof import("../stammdaten/index.ts");
  let jahreserklaerung: typeof import("./index.ts");
  let archiv: typeof import("../archiv/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    stammdaten = await import("../stammdaten/index.ts");
    jahreserklaerung = await import("./index.ts");
    archiv = await import("../archiv/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, annual_submissions, gbr_special_items, documents, gbr_shares, gbr_partners, company cascade`;
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", rechtsform: "gbr" | "einzelunternehmen" = "gbr") {
    await sql`insert into company (id, name, strasse, plz, ort, steuernummer, bundesland, rechtsform, kontenrahmen, versteuerung)
      values (1, 'Testgesellschaft GbR', 'Musterstraße 1', '93047', 'Regensburg', '198/113/10010', 'BY', ${rechtsform}, ${kontenrahmen}, ${versteuerung})`;
    if (rechtsform !== "gbr") return;
    await stammdaten.saveGbrPartner(actor, { number: 1, name: "Testperson A" });
    await stammdaten.saveGbrPartner(actor, { number: 2, name: "Testperson B" });
    await stammdaten.saveGbrShares(actor, 2025, [
      { partnerNumber: 1, weight: 1 },
      { partnerNumber: 2, weight: 1 },
    ]);
  }

  const posten = (partnerNumber: number, kind: "einnahme" | "ausgabe" | "verguetung", amount: number, date = "2025-06-30") =>
    jahreserklaerung.saveGbrSpecialItem(actor, Number(date.slice(0, 4)), {
      partnerNumber,
      kind,
      subkind: kind === "verguetung" ? "taetigkeit" : null,
      amount,
      date,
      text: `${kind} ${partnerNumber}`,
    });

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const) {
    it(`Feststellung: Anteil + Sonderergebnis je Gesellschafter (${kontenrahmen}, ${versteuerung})`, async () => {
      await firma(kontenrahmen, versteuerung);
      await posten(1, "verguetung", 120_000);
      await posten(2, "ausgabe", 30_000);
      await posten(2, "einnahme", 10_000);
      await posten(1, "verguetung", 99_900, "2026-01-01");
      await posten(1, "verguetung", 88_800, "2024-12-31");
      await posten(2, "einnahme", 1, "2025-12-31");
      await posten(2, "einnahme", 2, "2025-01-01");

      const report = await jahreserklaerung.gbrReport(2025, 1_000_000);
      expect(report.rows.map((r) => [r.number, r.gewinnanteil, r.sonderbetrieb, r.gewinnGesamt])).toEqual([
        [1, 500_000, { einnahmen: 0, ausgaben: 0, verguetungen: 120_000, ergebnis: 120_000 }, 620_000],
        [2, 500_000, { einnahmen: 10_003, ausgaben: 30_000, verguetungen: 0, ergebnis: -19_997 }, 480_003],
      ]);
      expect(report.sonderergebnis).toBe(100_003);
      // 01.01. und 31.12. gehören zum Jahr, 31.12. des Vorjahres und 01.01. des Folgejahres nicht
      expect((await jahreserklaerung.gbrFeststellung(2025, 1_000_000)).sonderposten.map((p) => p.amount)).toEqual([2, 120_000, 30_000, 10_000, 1]);
      // Nicht im Journal: die EÜR der Gesamthand bleibt, wie sie ist
      expect(await sql`select count(*)::int as n from journal_entries`).toEqual([{ n: 0 }]);
      expect((await jahreserklaerung.euerYear(2025)).gewinn).toBe(0);
    }, 60_000);
  }

  it("ohne Anteil im Jahr: der Sonderbetrieb allein macht die Zeile", async () => {
    await firma("SKR03", "ist");
    await stammdaten.saveGbrPartner(actor, { number: 3, name: "Testperson C" });
    await posten(3, "ausgabe", 5_000);
    const row = (await jahreserklaerung.gbrReport(2025, 0)).rows.find((r) => r.number === 3);
    expect(row).toMatchObject({ gewinnanteil: null, gewinnGesamt: -5_000 });
    expect((await jahreserklaerung.gbrReport(2025, 0)).rows.find((r) => r.number === 1)).toMatchObject({ gewinnanteil: 0, gewinnGesamt: 0 });
  });

  // Ohne Schlüssel ist der Anteil am Gesamthandsgewinn unbekannt, also auch der Gewinnanteil gesamt
  it("ohne Schlüssel im Jahr kein Gewinnanteil gesamt, nur das Sonderergebnis", async () => {
    await firma("SKR03", "ist");
    await posten(1, "verguetung", 10_000, "2026-03-01");
    const report = await jahreserklaerung.gbrReport(2026, 50_000);
    expect(report.gewichtSumme).toBe(0);
    expect(report.rows.map((r) => [r.number, r.gewinnanteil, r.sonderbetrieb.ergebnis, r.gewinnGesamt])).toEqual([
      [1, null, 10_000, null],
      [2, null, 0, null],
    ]);
  });

  // Das Formular steht in einem Jahr; der Server nimmt nur ein Datum in diesem Jahr an
  it("nimmt nur ein Datum im Jahr des Formulars an", async () => {
    await firma("SKR03", "ist");
    const eintrag = (date: string) => ({ partnerNumber: 1, kind: "einnahme" as const, amount: 1, date, text: "x" });
    for (const date of ["1900-01-01", "2024-12-31", "2026-01-01"])
      await expect(jahreserklaerung.saveGbrSpecialItem(actor, 2025, eintrag(date))).rejects.toThrow("Datum im Jahr 2025 eintragen.");
    await expect(jahreserklaerung.saveGbrSpecialItem(actor, 2025, eintrag("2025-02-30"))).rejects.toThrow("Datum fehlt oder gibt es nicht.");
    expect(await jahreserklaerung.listGbrSpecialItems(2025)).toEqual([]);
  });

  it("legt an, löscht und lehnt Unpassendes ab", async () => {
    await firma("SKR04", "soll");
    const protokoll = async () => (await sql`select count(*)::int as n from audit_log where table_name = 'gbr_special_items'`)[0]?.n;
    const vorher = await protokoll();
    const id = await jahreserklaerung.saveGbrSpecialItem(actor, 2025, {
      partnerNumber: 2,
      kind: "einnahme",
      amount: 2_000,
      date: "2025-07-01",
      text: "Zinsen",
    });
    expect(await jahreserklaerung.listGbrSpecialItems(2025)).toMatchObject([{ id, partnerNumber: 2, kind: "einnahme", amount: 2_000, text: "Zinsen" }]);
    expect(await protokoll()).toBe(vorher + 1);

    await expect(posten(7, "einnahme", 1)).rejects.toThrow("Gesellschafter nicht gefunden.");
    await expect(posten(1, "einnahme", 0)).rejects.toThrow("Betrag größer null eintragen.");
    await expect(
      jahreserklaerung.saveGbrSpecialItem(actor, 2025, { partnerNumber: 1, kind: "einnahme", amount: 1, date: "2025-01-01", text: " " }),
    ).rejects.toThrow("Text fehlt.");
    // Meldungen auf Deutsch, auch für die Grenzen des Schemas
    const gueltig = { partnerNumber: 1, kind: "einnahme" as const, amount: 1, date: "2025-01-01", text: "x" };
    await expect(jahreserklaerung.saveGbrSpecialItem(actor, 2025, { ...gueltig, amount: 100_000_000_001 })).rejects.toThrow("Betrag zu groß.");
    await expect(jahreserklaerung.saveGbrSpecialItem(actor, 2025, { ...gueltig, amount: 1.5 })).rejects.toThrow("Betrag in ganzen Cent.");
    await expect(jahreserklaerung.saveGbrSpecialItem(actor, 2025, { ...gueltig, kind: "miete" as never })).rejects.toThrow("Art wählen.");
    await expect(jahreserklaerung.saveGbrSpecialItem(actor, 2025, { ...gueltig, text: "x".repeat(201) })).rejects.toThrow("Text mit höchstens 200 Zeichen.");

    // Berichtigt wird durch Löschen und neu Erfassen; das Änderungsprotokoll behält den gelöschten Posten
    await jahreserklaerung.deleteGbrSpecialItem(actor, id);
    expect(await jahreserklaerung.listGbrSpecialItems(2025)).toEqual([]);
    expect(await protokoll()).toBe(vorher + 2);
    await expect(jahreserklaerung.deleteGbrSpecialItem(actor, id)).rejects.toThrow("Eintrag nicht gefunden.");
  });

  // #2541: Zinsen als Merkmal der Sonderbetriebsausgabe, nicht im Freitext; Summen bleiben gleich
  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const) {
    it(`Zinsen als Sonderbetriebsausgabe: gleiche Feststellung und CSV, getrennt erkennbar (${kontenrahmen}, ${versteuerung})`, async () => {
      await firma(kontenrahmen, versteuerung);
      const zinsen = { partnerNumber: 1, kind: "ausgabe" as const, amount: 30_000, date: "2025-03-31", text: "Darlehen für die Einlage" };
      const ohne = await jahreserklaerung.saveGbrSpecialItem(actor, 2025, zinsen);
      const vorher = await jahreserklaerung.gbrReport(2025, 100_000);
      const csvVorher = new TextDecoder().decode((await archiv.feststellungCsv(2025)).bytes);
      await jahreserklaerung.deleteGbrSpecialItem(actor, ohne);
      const id = await jahreserklaerung.saveGbrSpecialItem(actor, 2025, { ...zinsen, subkind: "zinsen" });
      expect(await jahreserklaerung.listGbrSpecialItems(2025)).toMatchObject([{ id, kind: "ausgabe", subkind: "zinsen", amount: 30_000 }]);
      const nachher = await jahreserklaerung.gbrReport(2025, 100_000);
      expect(nachher.rows).toEqual(vorher.rows);
      expect(nachher.sonderergebnis).toBe(-30_000);
      expect(new TextDecoder().decode((await archiv.feststellungCsv(2025)).bytes)).toBe(csvVorher);
    }, 60_000);
  }

  // #2541: Unterart Pflicht bei der Sondervergütung (Anlage SE Zeilen 8 bis 10), Zinsen nur bei der Ausgabe, sonst keine
  it("Unterart passt zur Art, auch in der Datenbank", async () => {
    await firma("SKR03", "ist");
    const eintrag = { partnerNumber: 1, amount: 1, date: "2025-01-01", text: "x" };
    await expect(jahreserklaerung.saveGbrSpecialItem(actor, 2025, { ...eintrag, kind: "verguetung" })).rejects.toThrow(
      "Wähle, wofür die Sondervergütung gezahlt wird.",
    );
    for (const [kind, subkind] of [
      ["verguetung", "zinsen"],
      ["einnahme", "zinsen"],
      ["einnahme", "taetigkeit"],
      ["ausgabe", "darlehen"],
    ] as const)
      await expect(jahreserklaerung.saveGbrSpecialItem(actor, 2025, { ...eintrag, kind, subkind })).rejects.toThrow("Diese Unterart passt nicht zur Art.");
    await expect(jahreserklaerung.saveGbrSpecialItem(actor, 2025, { ...eintrag, kind: "ausgabe", subkind: "miete" as never })).rejects.toThrow(
      "Unterart unbekannt.",
    );
    for (const [kind, subkind] of [
      ["verguetung", "zinsen"],
      ["verguetung", null],
      ["einnahme", "zinsen"],
      ["ausgabe", "darlehen"],
    ] as const)
      await expect(
        sql`insert into gbr_special_items (partner_number, date, kind, subkind, amount, text) values (1, '2025-01-01', ${kind}, ${subkind}, 1, 'x')`,
      ).rejects.toThrow(/gbr_special_items_subkind/);
    expect(await jahreserklaerung.listGbrSpecialItems(2025)).toEqual([]);
  });

  it("hält jede Unterart der Sondervergütung fest; das Sonderergebnis zählt sie gleich", async () => {
    await firma("SKR04", "ist");
    for (const subkind of ["taetigkeit", "darlehen", "unbeweglich", "beweglich", "rechte"] as const)
      await jahreserklaerung.saveGbrSpecialItem(actor, 2025, { partnerNumber: 1, kind: "verguetung", subkind, amount: 100, date: "2025-02-01", text: subkind });
    expect((await jahreserklaerung.listGbrSpecialItems(2025)).map((i) => [i.kind, i.subkind])).toEqual([
      ["verguetung", "taetigkeit"],
      ["verguetung", "darlehen"],
      ["verguetung", "unbeweglich"],
      ["verguetung", "beweglich"],
      ["verguetung", "rechte"],
    ]);
    expect((await jahreserklaerung.gbrReport(2025, 0)).rows[0]?.sonderbetrieb).toEqual({ einnahmen: 0, ausgaben: 0, verguetungen: 500, ergebnis: 500 });
  });

  // #2541: freiwilliger Verweis auf einen Beleg der GbR, nur auf einen vorhandenen
  it("verweist auf einen Beleg der GbR; ein gelöschter Entwurf lässt den Verweis leer, der Posten bleibt", async () => {
    await firma("SKR03", "ist");
    const [beleg] = await sql<
      { id: string }[]
    >`insert into documents (sha256, filename, mime_type, size, status, supplier_name, invoice_number, document_date, net, tax, gross)
      values (${"d".repeat(64)}, 'miete.pdf', 'application/pdf', 4, 'neu', 'Testperson A', 'M-2025-03', '2025-03-01', 120000, 0, 120000) returning id`;
    const eintrag = { partnerNumber: 1, kind: "verguetung" as const, subkind: "unbeweglich" as const, amount: 120_000, date: "2025-03-01", text: "Büromiete" };
    await expect(jahreserklaerung.saveGbrSpecialItem(actor, 2025, { ...eintrag, documentId: "00000000-0000-4000-8000-000000000000" })).rejects.toThrow(
      "Beleg nicht gefunden.",
    );
    const id = await jahreserklaerung.saveGbrSpecialItem(actor, 2025, { ...eintrag, documentId: beleg!.id });
    expect(await jahreserklaerung.listGbrSpecialItems(2025)).toMatchObject([
      { id, documentId: beleg!.id, beleg: { supplierName: "Testperson A", invoiceNumber: "M-2025-03", documentDate: "2025-03-01" } },
    ]);
    expect(await jahreserklaerung.gbrBelegeFuerSonderbetrieb(2025)).toMatchObject([{ id: beleg!.id, supplierName: "Testperson A", gross: 120_000 }]);
    expect(await jahreserklaerung.gbrBelegeFuerSonderbetrieb(2026)).toEqual([]);
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx`delete from documents where id = ${beleg!.id}`;
    });
    expect(await jahreserklaerung.listGbrSpecialItems(2025)).toMatchObject([{ id, documentId: null, beleg: null, amount: 120_000 }]);
  });

  it("gibt es nur in der GbR", async () => {
    await firma("SKR03", "ist", "einzelunternehmen");
    await expect(posten(1, "einnahme", 1)).rejects.toThrow("Den Sonderbetrieb gibt es nur in der GbR.");
  });

  it("Abweichung vom Vermerk: Sonderergebnis geändert; ein Vermerk von vor #2541 hat dafür keinen Vergleichsstand", async () => {
    await firma("SKR03", "ist");
    const abgegeben = await jahreserklaerung.gbrReport(2025, 10_000);
    await posten(2, "verguetung", 500);
    const heute = await jahreserklaerung.gbrReport(2025, 10_000);
    expect(jahreserklaerung.feststellungAbweichungen(abgegeben, heute)).toEqual([
      `2 · Testperson B: Sondervergütungen ${formatEuro(500)} statt ${formatEuro(0)}`,
    ]);
    const alt = { ...abgegeben, rows: abgegeben.rows.map(({ sonderbetrieb: _s, gewinnGesamt: _g, ...row }) => row) } as unknown as typeof abgegeben;
    expect(jahreserklaerung.feststellungAbweichungen(alt, abgegeben)).toEqual([]);
    // Wer den Sonderbetrieb eines früher vermerkten Jahres nachträgt, hat nichts geändert, was abgegeben war: Bis #2541
    // erfasste man ihn außerhalb von Haben. Sonst stünde „Sondervergütungen 5,00 € statt 0,00 €“ als Abweichung da.
    expect(jahreserklaerung.feststellungAbweichungen(alt, heute)).toEqual([]);
    // Der Anteil eines alten Vermerks bleibt vergleichbar
    const andererAnteil = { ...heute, rows: heute.rows.map((row) => (row.number === 1 ? { ...row, gewinnanteil: 1 } : row)) };
    expect(jahreserklaerung.feststellungAbweichungen(alt, andererAnteil)).toEqual([
      `1 · Testperson A: Gewinnanteil ${formatEuro(1)} statt ${formatEuro(5_000)}`,
    ]);
  });

  it("Abweichung bei einem Gesellschafter ohne Anteil, der nach dem Vermerk Sonderbetrieb bekommt", async () => {
    await firma("SKR04", "soll");
    await stammdaten.saveGbrPartner(actor, { number: 3, name: "Testperson C" });
    const abgegeben = await jahreserklaerung.gbrReport(2025, 10_000);
    expect(abgegeben.rows[2]).toMatchObject({ number: 3, gewicht: null });
    await posten(3, "ausgabe", 700);
    const heute = await jahreserklaerung.gbrReport(2025, 10_000);
    expect(jahreserklaerung.feststellungAbweichungen(abgegeben, heute)).toEqual([
      `3 · Testperson C: Sonderbetriebsausgaben ${formatEuro(700)} statt ${formatEuro(0)}`,
    ]);
  });

  it("löschen gibt es nur in der GbR", async () => {
    await firma("SKR03", "ist");
    const id = await posten(1, "einnahme", 100);
    await sql`update company set rechtsform = 'einzelunternehmen' where id = 1`;
    await expect(jahreserklaerung.deleteGbrSpecialItem(actor, id)).rejects.toThrow("Den Sonderbetrieb gibt es nur in der GbR.");
    expect(await jahreserklaerung.listGbrSpecialItems(2025)).toHaveLength(1);
  });

  // gleiches Sonderergebnis, aber andere Arten; die CSV weicht in drei Spalten ab, die Seite muss es nennen
  it("Abweichung je Art, auch bei gleichem Sonderergebnis", async () => {
    await firma("SKR04", "soll");
    const id = await jahreserklaerung.saveGbrSpecialItem(actor, 2025, {
      partnerNumber: 1,
      kind: "verguetung",
      subkind: "unbeweglich",
      amount: 500,
      date: "2025-05-01",
      text: "Miete",
    });
    const abgegeben = await jahreserklaerung.gbrReport(2025, 10_000);
    await jahreserklaerung.deleteGbrSpecialItem(actor, id);
    await posten(1, "einnahme", 500);
    const heute = await jahreserklaerung.gbrReport(2025, 10_000);
    expect(heute.rows[0]?.sonderbetrieb.ergebnis).toBe(abgegeben.rows[0]?.sonderbetrieb.ergebnis);
    expect(jahreserklaerung.feststellungAbweichungen(abgegeben, heute)).toEqual([
      `1 · Testperson A: Sondervergütungen ${formatEuro(0)} statt ${formatEuro(500)}, Sonderbetriebseinnahmen ${formatEuro(500)} statt ${formatEuro(0)}`,
    ]);
  });

  it("ohne Anteil und ohne Sonderbetrieb: Gewinnanteil gesamt null, keine Zeile in der CSV", async () => {
    await firma("SKR04", "ist");
    await stammdaten.saveGbrPartner(actor, { number: 3, name: "Testperson C" });
    await stammdaten.saveGbrPartner(actor, { number: 4, name: "Testperson D" });
    await posten(4, "einnahme", 250);
    const report = await jahreserklaerung.gbrReport(2025, 10_001);
    expect(report.rows.slice(2).map((r) => [r.number, r.gewinnanteil, r.gewinnGesamt])).toEqual([
      [3, null, null],
      [4, null, 250],
    ]);
    const csv = new TextDecoder().decode((await archiv.feststellungCsv(2025)).bytes);
    expect(csv).not.toContain("Testperson C");
    expect(csv).toContain("2025;4;Testperson D;;;;0,00;0,00;0,00;2,50;0,00;2,50\r\n");
  });

  it("Abweichung: nach dem Vermerk angelegter Gesellschafter ohne Anteil nennt nur den Sonderbetrieb", async () => {
    await firma("SKR03", "ist");
    const abgegeben = await jahreserklaerung.gbrReport(2025, 10_000);
    await stammdaten.saveGbrPartner(actor, { number: 3, name: "Testperson C" });
    await posten(3, "ausgabe", 700);
    const heute = await jahreserklaerung.gbrReport(2025, 10_000);
    expect(jahreserklaerung.feststellungAbweichungen(abgegeben, heute)).toEqual([
      `3 · Testperson C: Sonderbetriebsausgaben ${formatEuro(700)} statt ${formatEuro(0)}`,
    ]);
  });

  it("Grenzwerte: 1.000.000.000,00 € und 200 Zeichen gehen, Text ohne Rand", async () => {
    await firma("SKR04", "ist");
    const mitText = (partnerNumber: number, kind: "ausgabe" | "einnahme", amount: number, date: string, text: string) =>
      jahreserklaerung.saveGbrSpecialItem(actor, 2025, { partnerNumber, kind, amount, date, text });
    await mitText(1, "ausgabe", 100_000_000_000, "2025-01-01", `  ${"x".repeat(200)}  `);
    await mitText(2, "einnahme", 1, "2025-12-31", "  Miete  ");
    expect((await jahreserklaerung.listGbrSpecialItems(2025)).map((i) => [i.amount, i.text.length, i.subkind])).toEqual([
      [100_000_000_000, 200, null],
      [1, 5, null],
    ]);
    const report = await jahreserklaerung.gbrReport(2025, 0);
    expect(report.sonderergebnis).toBe(-99_999_999_999);
    expect(report.rows[0]?.gewinnGesamt).toBe(-100_000_000_000);
  });
});
