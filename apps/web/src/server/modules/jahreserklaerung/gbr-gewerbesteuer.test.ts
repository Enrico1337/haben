import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Gewerbesteuer der gewerblichen GbR (#2542): Freibetrag 24.500 € (§ 11 Abs. 1 Satz 3 Nr. 1 GewStG), Hinzurechnung aus den
 * Ausgaben der EÜR, Anteile am Messbetrag nach dem Schlüssel (§ 35 Abs. 2 Satz 2 EStG), Vorschlag aus dem Vorjahr.
 */
const actor = "test-user";
const HEUTE = "2026-01-15";

describe.skipIf(!testDatabaseUrl)("GbR: Gewerbesteuer der gewerblichen GbR (Postgres)", () => {
  let sql: postgres.Sql;
  let stammdaten: typeof import("../stammdaten/index.ts");
  let jahreserklaerung: typeof import("./index.ts");
  let buchhaltung: typeof import("../buchhaltung/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    stammdaten = await import("../stammdaten/index.ts");
    jahreserklaerung = await import("./index.ts");
    buchhaltung = await import("../buchhaltung/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate annual_submissions, corporate_tax_inputs, journal_entries, gbr_partners, gbr_shares, company cascade`;
  });

  const KONTEN = {
    SKR03: { privat: "1800", einlage: "1890", erloes: "8400", miete: "4210" },
    SKR04: { privat: "2100", einlage: "2180", erloes: "4400", miete: "6310" },
  } as const;

  /** GbR mit zwei Gesellschaftern zu gleichen Teilen, Erlös 59.500 € brutto, Miete 1.000 €: Gewinn laut EÜR 58.500 € */
  async function gbr(
    kontenrahmen: "SKR03" | "SKR04",
    versteuerung: "ist" | "soll",
    einkunftsart: "gewerbe" | "selbstaendig" | null = "gewerbe",
    schluessel = true,
  ) {
    await sql`insert into company (id, name, strasse, plz, ort, steuernummer, bundesland, rechtsform, kontenrahmen, versteuerung, einkunftsart)
      values (1, 'Testgesellschaft GbR', 'Musterstraße 1', '93047', 'Regensburg', '198/113/10010', 'BY', 'gbr', ${kontenrahmen}, ${versteuerung}, ${einkunftsart})`;
    await stammdaten.saveGbrPartner(actor, { number: 1, name: "Testperson A" });
    await stammdaten.saveGbrPartner(actor, { number: 2, name: "Testperson B" });
    if (schluessel)
      await stammdaten.saveGbrShares(actor, 2025, [
        { partnerNumber: 1, weight: 1 },
        { partnerNumber: 2, weight: 1 },
      ]);
    const k = KONTEN[kontenrahmen];
    const buche = (date: string, lines: { account: string; debit: number; credit: number; taxCode?: "USt19" }[]) =>
      buchhaltung.createManualEntry(actor, { date, description: "Test", lines }, HEUTE);
    await buche("2025-03-01", [
      { account: k.privat, debit: 5_950_000, credit: 0 },
      { account: k.erloes, debit: 0, credit: 5_950_000, taxCode: "USt19" },
    ]);
    await buche("2025-04-01", [
      { account: k.miete, debit: 100_000, credit: 0 },
      { account: k.einlage, debit: 0, credit: 100_000 },
    ]);
  }

  const jahr = async (year: number) => jahreserklaerung.gbrGewerbesteuerJahr(year, (await jahreserklaerung.euerYear(year)).gewinn);

  const vermerk = { filedOn: "2026-01-10", transferTicket: "GBR123456789", note: "In Mein ELSTER abgegeben." };

  it("vermerkt die GewSt 1 A ohne Jahresabschluss und erhält das Werteblatt für das Jahresarchiv", async () => {
    await gbr("SKR03", "ist");
    const { gewerbesteuerCsv, gewerbesteuerArchiv } = await import("../archiv/gbr-gewst-csv.ts");
    const { gbrGewstAnsicht, vermerkeJahresabgabe, saveGbrGewerbesteuerAngaben } = jahreserklaerung;
    const abgeben = () => vermerkeJahresabgabe(actor, "gewst", 2025, vermerk, HEUTE);
    await expect(abgeben()).rejects.toThrow(/Speichere zuerst/);
    const angaben = { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 };
    await saveGbrGewerbesteuerAngaben(actor, 2025, angaben);
    const vor = await gewerbesteuerCsv(2025);
    expect(new TextDecoder().decode(vor.bytes)).toContain("2025;Hebesatz;;400,00");
    expect(vor.filename).toBe("Gewerbesteuer-2025.csv");
    const text = (inhalt: Uint8Array) => new TextDecoder().decode(inhalt);
    expect(text(vor.bytes)).toContain("2025;Gewerbesteuer;4760,00;");
    const gespeichert = await abgeben();
    expect(gespeichert).toMatchObject({ form: "gewst", transferTicket: vermerk.transferTicket, amount: null });
    await expect(abgeben()).rejects.toThrow(/schon vermerkt/);
    await saveGbrGewerbesteuerAngaben(actor, 2025, { ...angaben, gewstBescheid: 500_000 });
    expect((await gbrGewstAnsicht(2025, 5_850_000))?.abweichung).toBe(false);
    await saveGbrGewerbesteuerAngaben(actor, 2025, { ...angaben, kuerzungen: 100_000 });
    expect((await gbrGewstAnsicht(2025, 5_850_000))?.abweichung).toBe(true);
    expect(text((await gewerbesteuerCsv(2025)).bytes)).toContain("2025;Gewerbesteuer;4620,00;");
    const archiv = await gewerbesteuerArchiv(2025);
    expect(archiv?.path).toBe("steuer/gewerbesteuer.csv");
    expect(text(archiv!.content)).toBe(text(vor.bytes));
  }, 60_000);

  it("die Feststellung enthält die Anteile laut Bescheid und bewahrt sie beim Vermerk", async () => {
    await gbr("SKR03", "ist");
    const { feststellungCsv } = await import("../archiv/index.ts");
    const angaben = { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0, gewstBescheid: 400_000 };
    expect(await jahreserklaerung.gbrGewstPflicht(2025)).toBeNull();
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, angaben);
    expect(await jahreserklaerung.gbrGewstPflicht(2025)).toBe(true);
    const csv = new TextDecoder().decode((await feststellungCsv(2025)).bytes);
    expect(csv).toContain("Anteil am Messbetrag Prozent");
    expect(csv).toContain(";1190,00;50,00;595,00;4000,00;2000,00;Bescheid");
    await jahreserklaerung.vermerkeJahresabgabe(actor, "euer", 2025, { ...vermerk, amount: 5_850_000 }, HEUTE);
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { ...angaben, kuerzungen: 4_000_000 });
    expect(await jahreserklaerung.gbrGewstPflicht(2025)).toBe(false);
    const abgegeben = await jahreserklaerung.abgegebeneFeststellung(2025);
    expect(abgegeben?.feststellung.gewst?.anteile[0]).toMatchObject({ number: 1, prozent: 5000, messbetrag: 59_500, gewst: 200_000 });
  }, 60_000);

  it("ein vermerktes Verlustjahr ohne Buchungen ist als Archivjahr wählbar", async () => {
    await gbr("SKR04", "ist");
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2023, { hebesatz: 400, verlustvortrag: 300_000, kuerzungen: 0 });
    await jahreserklaerung.vermerkeJahresabgabe(actor, "gewst", 2023, vermerk, HEUTE);
    const { exportYears } = await import("../archiv/index.ts");
    expect(await exportYears(new Date("2026-03-01T12:00:00Z"))).toContain(2023);
  }, 60_000);

  it("eine freiberufliche GbR kann weder Gewerbesteuer vermerken noch das Werteblatt herunterladen", async () => {
    await gbr("SKR04", "ist", "selbstaendig");
    const { gewerbesteuerCsv } = await import("../archiv/index.ts");
    await expect(jahreserklaerung.vermerkeJahresabgabe(actor, "gewst", 2025, vermerk, HEUTE)).rejects.toThrow(/gewerbliche GbR/);
    await expect(gewerbesteuerCsv(2025)).rejects.toThrow(/kein Werteblatt/);
  }, 60_000);

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const) {
    it(`Freibetrag, Hinzurechnung aus der EÜR und Anteile am Messbetrag (${kontenrahmen}, ${versteuerung})`, async () => {
      await gbr(kontenrahmen, versteuerung);
      expect(await jahr(2025)).toEqual({ angaben: null, gespeichert: false, steuer: null, tatsaechlich: null, anteile: [] });
      await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 });

      const g = await jahr(2025);
      expect(g?.gespeichert).toBe(true);
      expect(g?.steuer).toMatchObject({
        gewinn: 5_850_000,
        hinzurechnung: 0,
        freibetrag: 2_450_000,
        gewerbeertrag: 3_400_000,
        messbetrag: 119_000,
        gewst: 476_000,
        erklaerungsgruende: ["gewerbeertrag"],
      });
      // Miete für Geschäftsräume: unbewegliche Wirtschaftsgüter, die Hälfte (§ 8 Nr. 1 e GewStG); unter dem Freibetrag von 200.000 €
      expect(g?.steuer?.hinzurechnungen.map((z) => [z.art, z.brutto, z.betrag])).toEqual([["unbeweglich", 100_000, 50_000]]);
      // § 35 Abs. 2 Satz 4 EStG: Prozentsatz mit zwei Nachkommastellen; Satz 1 und Abs. 4: Anteil an der Gewerbesteuer
      expect(g?.anteile).toEqual([
        { number: 1, name: "Testperson A", prozent: 5000, messbetrag: 59_500, gewst: 238_000 },
        { number: 2, name: "Testperson B", prozent: 5000, messbetrag: 59_500, gewst: 238_000 },
      ]);
    }, 60_000);
  }

  it("Vorschlag aus dem Vorjahr: Hebesatz, Gewerbeverlust nach der Rechnung, keine Kürzungen", async () => {
    await gbr("SKR03", "ist");
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 380, verlustvortrag: 1_000_000, kuerzungen: 200_000 });
    expect((await jahr(2025))?.steuer).toMatchObject({
      kuerzungen: 200_000,
      verlustabzug: 1_000_000,
      gewerbeertrag: 2_200_000,
      verlustvortrag: 0,
      erklaerungsgruende: ["gewerbeertrag", "fehlbetrag"],
    });
    const folgejahr = await jahr(2026);
    expect(folgejahr).toMatchObject({ angaben: { hebesatz: 380, verlustvortrag: 0, kuerzungen: 0 }, gespeichert: false });
    // Ohne Gewinn 2026 kein Gewerbeertrag, keine Pflicht zur Erklärung
    expect(folgejahr?.steuer).toMatchObject({ gewinn: 0, gewerbeertrag: 0, freibetrag: 0, erklaerungsgruende: [] });
  }, 60_000);

  // § 25 Abs. 1 Nr. 6 GewStDV: Gewinn 20.000 €, Gewerbeverlust 5.000 € zum Ende des Vorjahres festgestellt
  it("Erklärung auch unter 24.500 €, wenn zum Ende des Vorjahres ein Gewerbeverlust festgestellt ist", async () => {
    await gbr("SKR04", "soll");
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 500_000, kuerzungen: 0 });
    const g = await jahreserklaerung.gbrGewerbesteuerJahr(2025, 2_000_000);
    expect(g?.steuer).toMatchObject({ verlustabzug: 500_000, gewerbeertrag: 0, erklaerungsgruende: ["fehlbetrag"] });
  }, 60_000);

  it("Vorschlag hebt den Hebesatz auf den Mindesthebesatz des Jahres an", async () => {
    await gbr("SKR03", "soll");
    await stammdaten.saveGbrShares(actor, 2026, [
      { partnerNumber: 1, weight: 1 },
      { partnerNumber: 2, weight: 1 },
    ]);
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2026, { hebesatz: 250, verlustvortrag: 0, kuerzungen: 0 });
    expect((await jahr(2027))?.angaben).toEqual({ hebesatz: 280, verlustvortrag: 0, kuerzungen: 0, gewstBescheid: null });
  }, 60_000);

  it("ungleiche Anteile: Prozentsatz gerundet, Euro mit dem Restcent", async () => {
    await gbr("SKR03", "ist", "gewerbe", false);
    await stammdaten.saveGbrShares(actor, 2025, [
      { partnerNumber: 1, weight: 1 },
      { partnerNumber: 2, weight: 2 },
    ]);
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 });
    expect((await jahr(2025))?.anteile).toEqual([
      { number: 1, name: "Testperson A", prozent: 3333, messbetrag: 39_667, gewst: 158_667 },
      { number: 2, name: "Testperson B", prozent: 6667, messbetrag: 79_333, gewst: 317_333 },
    ]);
  }, 60_000);

  // #2542, § 35 Abs. 2 Satz 1 EStG: festgestellt wird auch die tatsächlich zu zahlende Gewerbesteuer
  it("tatsächlich zu zahlende Gewerbesteuer laut Bescheid, Anteile daraus; ohne Eingabe die gerechnete", async () => {
    await gbr("SKR03", "ist");
    const angaben = { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 };
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, angaben);
    const ohne = await jahr(2025);
    expect(ohne?.tatsaechlich).toEqual({ betrag: ohne?.steuer?.gewst, laut: "rechnung" });
    expect(ohne?.anteile.map((a) => a.gewst)).toEqual([238_000, 238_000]);
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { ...angaben, gewstBescheid: 400_001 });
    const mit = await jahr(2025);
    expect(mit?.tatsaechlich).toEqual({ betrag: 400_001, laut: "bescheid" });
    expect(mit?.anteile.map((a) => [a.prozent, a.messbetrag, a.gewst])).toEqual([
      [5000, 59_500, 200_001],
      [5000, 59_500, 200_000],
    ]);
    // Die eigene Rechnung bleibt daneben stehen; der Vorschlag fürs Folgejahr übernimmt keinen Bescheid
    expect(mit?.steuer?.gewst).toBe(476_000);
    expect((await jahr(2026))?.angaben).toMatchObject({ gewstBescheid: null });
    await expect(jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { ...angaben, gewstBescheid: -1 })).rejects.toThrow("Betrag nicht negativ.");
    // Angaben von vor dem Feld gelten ohne Bescheid
    await sql`update corporate_tax_inputs set data = data #- '{gbrGewerbesteuer,gewstBescheid}' where year = 2025`;
    expect((await jahr(2025))?.tatsaechlich).toMatchObject({ laut: "rechnung" });
  }, 60_000);

  // R 8.1 Abs. 1 Satz 9 GewStR: Geldbeschaffungs- und laufende Verwaltungskosten sind keine Entgelte für Schulden; wie bei der GmbH
  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    it(`Darlehensgebühren in der Zeile Schuldzinsen zählen nicht als Zinsen (${kontenrahmen})`, async () => {
      await gbr(kontenrahmen, "ist");
      const [zinsen, gebuehren] = kontenrahmen === "SKR03" ? ["2110", "2141"] : ["7310", "7355"];
      const einlage = KONTEN[kontenrahmen].einlage;
      for (const [konto, betrag] of [
        [zinsen, 30_000_000],
        [gebuehren, 5_000_000],
      ] as const)
        await buchhaltung.createManualEntry(
          actor,
          {
            date: "2025-05-01",
            description: "Darlehen",
            lines: [
              { account: konto, debit: betrag, credit: 0 },
              { account: einlage, debit: 0, credit: betrag },
            ],
          },
          HEUTE,
        );
      await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 });
      const steuer = (await jahr(2025))?.steuer;
      expect(steuer?.hinzurechnungen.map((z) => [z.art, z.brutto, z.betrag])).toEqual([
        ["zinsen", 30_000_000, 30_000_000],
        ["unbeweglich", 100_000, 50_000],
      ]);
      // 300.500 € − 200.000 € Freibetrag, davon ein Viertel
      expect(steuer?.hinzurechnung).toBe(2_512_500);
    }, 60_000);
  }

  // Zinsen für betriebliche Steuerschulden nur bei Gewinnminderung (GewStH 2024, Anhang 1 I Rn. 24a).
  it("berücksichtigt abziehbare AO-Zinsen aus der EÜR neben den Schuldzinsen", async () => {
    await gbr("SKR03", "ist");
    await buchhaltung.createManualEntry(
      actor,
      {
        date: "2025-05-01",
        description: "Betriebliche Schuldzinsen",
        lines: [
          { account: "2110", debit: 20_000_000, credit: 0 },
          { account: "2107", debit: 300_000, credit: 0 },
          { account: "2111", debit: 100_000, credit: 0 },
          { account: "1890", debit: 0, credit: 20_400_000 },
        ],
      },
      HEUTE,
    );
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 });
    const s = (await jahr(2025))?.steuer;
    expect(s?.hinzurechnungen.find((z) => z.art === "zinsen")?.brutto).toBe(20_400_000);
    // Einschließlich 500 € Finanzierungsanteil der Miete aus gbr() ergibt sich (204.500 − 200.000) / 4.
    expect(s?.hinzurechnung).toBe(112_500);
  });

  it("nicht für ein gewerbliches Einzelunternehmen", async () => {
    // Die Rechtsform lässt sich nach der ersten Buchung nicht mehr ändern: eigene Firma ohne Buchungen
    await sql`insert into company (id, name, strasse, plz, ort, steuernummer, bundesland, rechtsform, kontenrahmen, versteuerung, einkunftsart)
      values (1, 'Testperson A', 'Musterstraße 1', '93047', 'Regensburg', '198/113/10010', 'BY', 'einzelunternehmen', 'SKR03', 'ist', 'gewerbe')`;
    expect(await jahr(2025)).toBeNull();
  });

  it("nur für die gewerbliche GbR, Eingaben mit deutschen Meldungen", async () => {
    await gbr("SKR03", "ist", null);
    expect(await jahr(2025)).toBeNull();
    await sql`update company set einkunftsart = 'selbstaendig'`;
    expect(await jahr(2025)).toBeNull();
    await expect(jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 })).rejects.toThrow(
      "Die Gewerbesteuer rechnet Haben hier nur für eine gewerbliche GbR.",
    );
    await sql`update company set einkunftsart = 'gewerbe'`;
    const gueltig = { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 };
    await expect(jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { ...gueltig, hebesatz: 199 })).rejects.toThrow(
      "Der Hebesatz beträgt 2025 mindestens 200 %.",
    );
    await expect(jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { ...gueltig, hebesatz: 400.5 })).rejects.toThrow("Hebesatz in ganzen Prozent.");
    await expect(jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { ...gueltig, kuerzungen: -1 })).rejects.toThrow("Betrag nicht negativ.");
    await expect(jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { ...gueltig, verlustvortrag: 1.5 })).rejects.toThrow("Betrag in ganzen Cent.");
    // Grenzen wie beim Sonderbetrieb (#2541): Hebesatz höchstens HOECHSTER_HEBESATZ, Beträge höchstens 1 Mrd. €
    await expect(jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { ...gueltig, hebesatz: 1501 })).rejects.toThrow("Hebesatz bitte prüfen.");
    await expect(jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { ...gueltig, verlustvortrag: 100_000_000_001 })).rejects.toThrow("Betrag zu groß.");
    await expect(jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { ...gueltig, kuerzungen: 100_000_000_001 })).rejects.toThrow("Betrag zu groß.");
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 1500, verlustvortrag: 100_000_000_000, kuerzungen: 100_000_000_000 });
  }, 60_000);

  // Ohne Schlüssel im Jahr kein Anteil am Messbetrag (§ 35 Abs. 2 Satz 2 EStG braucht den Schlüssel)
  it("ohne Verteilungsschlüssel im Jahr: Steuer gerechnet, keine Anteile am Messbetrag", async () => {
    await gbr("SKR04", "ist", "gewerbe", false);
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 });
    const g = await jahr(2025);
    expect(g?.steuer?.messbetrag).toBe(119_000);
    expect(g?.anteile).toEqual([]);
  }, 60_000);

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const) {
    it(`Sonderbetrieb: Sonderergebnis im Gewinn, Zinsen in der Hinzurechnung (${kontenrahmen}, ${versteuerung})`, async () => {
      await gbr(kontenrahmen, versteuerung);
      await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 });
      const posten = (
        partnerNumber: number,
        kind: "verguetung" | "ausgabe",
        amount: number,
        subkind: "zinsen" | "taetigkeit" | null = null,
        date = "2025-06-30",
      ) => jahreserklaerung.saveGbrSpecialItem(actor, Number(date.slice(0, 4)), { partnerNumber, kind, subkind, amount, date, text: "Test" });

      // Sondervergütung 12.000 €: 58.500 € + 12.000 € = 70.500 €, nach Freibetrag 46.000 €, Messbetrag 1.610 €, Steuer 6.440 €
      await posten(1, "verguetung", 1_200_000, "taetigkeit");
      await posten(1, "verguetung", 9_900_000, "taetigkeit", "2026-01-01");
      const mitVerguetung = await jahr(2025);
      expect(mitVerguetung?.steuer).toMatchObject({
        gewinn: 5_850_000,
        sonderergebnis: 1_200_000,
        hinzurechnung: 0,
        ertragVorVerlust: 7_050_000,
        gewerbeertrag: 4_600_000,
        messbetrag: 161_000,
        gewst: 644_000,
      });
      // § 35 Abs. 2 Satz 2 EStG: Anteile nach dem Schlüssel, die Sondervergütung verschiebt sie nicht
      expect(mitVerguetung?.anteile.map((a) => [a.number, a.prozent, a.messbetrag, a.gewst])).toEqual([
        [1, 5000, 80_500, 322_000],
        [2, 5000, 80_500, 322_000],
      ]);

      // Eine Sonderbetriebsausgabe ohne Unterart mindert den Gewinn und wird nicht hinzugerechnet
      await posten(2, "ausgabe", 25_000_000);
      const mitAusgabe = await jahr(2025);
      expect(mitAusgabe?.steuer).toMatchObject({ sonderergebnis: -23_800_000, hinzurechnung: 0, ertragVorVerlust: -17_950_000, gewst: 0 });
      expect(mitAusgabe?.steuer?.hinzurechnungen.map((z) => [z.art, z.brutto, z.betrag])).toEqual([["unbeweglich", 100_000, 50_000]]);

      // Dieselben 250.000 € als Zinsen: voll bei den Zinsen (§ 8 Nr. 1 a GewStG); mit der halben Miete 250.500 €, über dem
      // Freibetrag von 200.000 € bleiben 50.500 €, ein Viertel 12.625 €
      await sql`update gbr_special_items set subkind = 'zinsen' where kind = 'ausgabe'`;
      const mitZinsen = await jahr(2025);
      expect(mitZinsen?.steuer?.hinzurechnungen.map((z) => [z.art, z.brutto, z.betrag])).toEqual([
        ["zinsen", 25_000_000, 25_000_000],
        ["unbeweglich", 100_000, 50_000],
      ]);
      expect(mitZinsen?.steuer).toMatchObject({
        gewinn: 5_850_000,
        sonderergebnis: -23_800_000,
        hinzurechnung: 1_262_500,
        ertragVorVerlust: -16_687_500,
        gewst: 0,
        verlustvortrag: 16_687_500,
      });
    });
  }

  /*
   * #2542, Abweichung von der Skizze vom 05.12.: Zahlungen an Gesellschafter stehen in der GbR auf denselben Konten wie an
   * Fremde (die Konten für Gesellschafter sind dort nicht bebuchbar, #2650). Was als Sondervergütung erfasst ist, steht wieder
   * im Gewinn (§ 15 Abs. 1 Satz 1 Nr. 2 EStG), ist nicht „abgesetzt“ (§ 8 GewStG) und geht aus seiner Gruppe heraus.
   * Gebucht: Miete 1.000 € (aus gbr) + 500.000 € für Räume, Zinsen 100.000 €.
   */
  const KONTEN_ZINSEN = { SKR03: "2110", SKR04: "7310" } as const;
  async function mitEntgelten(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await gbr(kontenrahmen, versteuerung);
    const k = KONTEN[kontenrahmen];
    for (const [konto, betrag] of [
      [k.miete, 50_000_000],
      [KONTEN_ZINSEN[kontenrahmen], 10_000_000],
    ] as const)
      await buchhaltung.createManualEntry(
        actor,
        {
          date: "2025-05-01",
          description: "Test",
          lines: [
            { account: konto, debit: betrag, credit: 0 },
            { account: k.einlage, debit: 0, credit: betrag },
          ],
        },
        HEUTE,
      );
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 });
  }
  const verguetung = (subkind: "taetigkeit" | "darlehen" | "unbeweglich" | "beweglich" | "rechte", amount: number) =>
    jahreserklaerung.saveGbrSpecialItem(actor, 2025, { partnerNumber: 1, kind: "verguetung", subkind, amount, date: "2025-05-01", text: "An Gesellschafter" });
  const gruppen = async () => (await jahr(2025))?.steuer?.hinzurechnungen.map((z) => [z.art, z.brutto, z.betrag, z.ohneSonderverguetungen ?? 0]);

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const) {
    it(`Sondervergütung für Räume geht aus der Hinzurechnung; über 200.000 € ändert das die Steuer (${kontenrahmen}, ${versteuerung})`, async () => {
      await mitEntgelten(kontenrahmen, versteuerung);
      // Ohne Sondervergütung: Miete 501.000 € zur Hälfte, Zinsen 100.000 €; 350.500 € über 200.000 €, ein Viertel 37.625 €
      expect(await gruppen()).toEqual([
        ["zinsen", 10_000_000, 10_000_000, 0],
        ["unbeweglich", 50_100_000, 25_050_000, 0],
      ]);
      expect((await jahr(2025))?.steuer?.hinzurechnung).toBe(3_762_500);
      // 480.000 € der Miete gingen an Gesellschafter 1: Miete 21.000 € zur Hälfte, mit den Zinsen 110.500 €, unter 200.000 €
      await verguetung("unbeweglich", 48_000_000);
      expect(await gruppen()).toEqual([
        ["zinsen", 10_000_000, 10_000_000, 0],
        ["unbeweglich", 2_100_000, 1_050_000, 48_000_000],
      ]);
      expect((await jahr(2025))?.steuer).toMatchObject({ hinzurechnung: 0, sonderergebnis: 48_000_000 });
    });
  }

  it("Sondervergütung nimmt höchstens die Summe ihrer Gruppe heraus; eine Tätigkeitsvergütung keine Gruppe", async () => {
    await mitEntgelten("SKR04", "ist");
    // Darlehen 150.000 € bei 100.000 € Zinsen: die Gruppe zeigt den Abzug und bleibt bei 0, nichts geht in eine andere Gruppe über
    await verguetung("darlehen", 15_000_000);
    await verguetung("taetigkeit", 100_000_000);
    await verguetung("rechte", 500_000);
    expect(await gruppen()).toEqual([
      ["zinsen", 0, 0, 10_000_000],
      ["unbeweglich", 50_100_000, 25_050_000, 0],
    ]);
    // Ohne Zinsen 250.500 € über 200.000 €: ein Viertel 12.625 €
    expect((await jahr(2025))?.steuer?.hinzurechnung).toBe(1_262_500);
  });

  it("Sondervergütung für Geräte geht aus der Gruppe beweglich; Zinsen im Sonderbetrieb kommen nach dem Abzug dazu", async () => {
    await mitEntgelten("SKR03", "soll");
    await buchhaltung.createManualEntry(
      actor,
      {
        date: "2025-05-02",
        description: "Test",
        lines: [
          { account: "4960", debit: 300_000, credit: 0 },
          { account: KONTEN.SKR03.einlage, debit: 0, credit: 300_000 },
        ],
      },
      HEUTE,
    );
    await verguetung("beweglich", 100_000);
    await verguetung("darlehen", 10_000_000);
    await jahreserklaerung.saveGbrSpecialItem(actor, 2025, {
      partnerNumber: 2,
      kind: "ausgabe",
      subkind: "zinsen",
      amount: 200_000,
      date: "2025-05-01",
      text: "Darlehen für die Einlage",
    });
    expect(await gruppen()).toEqual([
      ["zinsen", 200_000, 200_000, 10_000_000],
      ["beweglich", 200_000, 40_000, 100_000],
      ["unbeweglich", 50_100_000, 25_050_000, 0],
    ]);
  });

  it("Vorschlag übernimmt den Gewerbeverlust nach der Rechnung des Vorjahres, samt Sonderbetrieb des Vorjahres", async () => {
    await gbr("SKR04", "soll");
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 10_000_000, kuerzungen: 0 });
    const ausgabe = (amount: number, date: string) =>
      jahreserklaerung.saveGbrSpecialItem(actor, Number(date.slice(0, 4)), { partnerNumber: 1, kind: "ausgabe", subkind: null, amount, date, text: "Test" });
    // Gewinn 58.500 €, Vortrag 100.000 €: Abzug 58.500 €, 41.500 € tragen weiter
    expect((await jahr(2026))?.angaben).toEqual({ hebesatz: 400, verlustvortrag: 4_150_000, kuerzungen: 0, gewstBescheid: null });
    // Sonderbetriebsausgabe 10.000 € in 2025: Ertrag 48.500 €, 51.500 € tragen weiter; ein Posten in 2026 ändert den Vortrag nicht
    await ausgabe(1_000_000, "2025-12-31");
    await ausgabe(7_700_000, "2026-01-01");
    const folgejahr = await jahr(2026);
    expect(folgejahr?.angaben?.verlustvortrag).toBe(5_150_000);
    // 2026: kein Gewinn, Sonderbetriebsausgabe 77.000 €: Der Fehlbetrag kommt zum Vortrag
    expect(folgejahr?.steuer).toMatchObject({ sonderergebnis: -7_700_000, verlustabzug: 0, verlustvortrag: 12_850_000, erklaerungsgruende: ["fehlbetrag"] });
    // Verlust in 2025: weitere 100.000 € Sonderbetriebsausgabe, Ertrag −51.500 €, Vortrag 151.500 €
    await ausgabe(10_000_000, "2025-01-01");
    expect((await jahr(2026))?.angaben?.verlustvortrag).toBe(15_150_000);
  });

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    it(`Darlehensgebühren anderer Jahre mindern die Zinsen des Jahres nicht (${kontenrahmen})`, async () => {
      await gbr(kontenrahmen, "ist");
      const [zinsen, gebuehren] = kontenrahmen === "SKR03" ? ["2110", "2141"] : ["7310", "7355"];
      const einlage = KONTEN[kontenrahmen].einlage;
      for (const [date, konto, betrag] of [
        ["2025-05-01", zinsen, 30_000_000],
        ["2025-01-01", gebuehren, 2_000_000],
        ["2025-12-31", gebuehren, 3_000_000],
        ["2024-12-31", gebuehren, 4_000_000],
        ["2026-01-01", gebuehren, 6_000_000],
      ] as const)
        await buchhaltung.createManualEntry(
          actor,
          {
            date,
            description: "Darlehen",
            lines: [
              { account: konto, debit: betrag, credit: 0 },
              { account: einlage, debit: 0, credit: betrag },
            ],
          },
          HEUTE,
        );
      await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 });
      // Schuldzinsen 300.000 € mit 50.000 € Gebühren des Jahres; die Gebühren vom 31.12.2024 und 01.01.2026 bleiben außen vor
      expect((await jahr(2025))?.steuer?.hinzurechnungen.map((z) => [z.art, z.brutto])).toEqual([
        ["zinsen", 30_000_000],
        ["unbeweglich", 100_000],
      ]);
    });
  }

  it("Bescheid über 0 € gilt als Bescheid, die Anteile an der Gewerbesteuer sind 0", async () => {
    await gbr("SKR03", "ist");
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0, gewstBescheid: 0 });
    const g = await jahr(2025);
    expect(g?.steuer?.gewst).toBe(476_000);
    expect(g?.tatsaechlich).toEqual({ betrag: 0, laut: "bescheid" });
    expect(g?.anteile.map((a) => [a.messbetrag, a.gewst])).toEqual([
      [59_500, 0],
      [59_500, 0],
    ]);
  });

  it("Gesellschafter ohne Anteil im Schlüssel des Jahres hat keinen Anteil am Messbetrag", async () => {
    await gbr("SKR03", "ist");
    await stammdaten.saveGbrPartner(actor, { number: 3, name: "Testperson C" });
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 });
    expect((await jahr(2025))?.anteile).toEqual([
      { number: 1, name: "Testperson A", prozent: 5000, messbetrag: 59_500, gewst: 238_000 },
      { number: 2, name: "Testperson B", prozent: 5000, messbetrag: 59_500, gewst: 238_000 },
    ]);
  });

  it("Hebesatz genau am Mindesthebesatz des Jahres wird gespeichert, 2027 erst ab 280 %", async () => {
    await gbr("SKR03", "ist");
    const angaben = { verlustvortrag: 0, kuerzungen: 0 };
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { ...angaben, hebesatz: 200 });
    expect(await jahr(2025)).toMatchObject({ angaben: { hebesatz: 200 }, gespeichert: true });
    await expect(jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2027, { ...angaben, hebesatz: 279 })).rejects.toThrow(
      "Der Hebesatz beträgt 2027 mindestens 280 %.",
    );
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2027, { ...angaben, hebesatz: 280 });
    expect(await jahr(2027)).toMatchObject({ angaben: { hebesatz: 280 }, gespeichert: true });
  });

  it("speichert nur den Teil gbrGewerbesteuer, andere Teile der Zeile bleiben", async () => {
    await gbr("SKR03", "ist");
    await sql`insert into corporate_tax_inputs (year, data) values (2025, '{"hebesatz": 410, "verlustvortragKst": 7, "verlustvortragGewst": 9, "erklaerung": {"x": 1}}')`;
    expect(await jahr(2025)).toMatchObject({ angaben: null });
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 5, kuerzungen: 0 });
    const [row] = await sql`select data from corporate_tax_inputs where year = 2025`;
    expect(row?.data).toEqual({
      hebesatz: 410,
      verlustvortragKst: 7,
      verlustvortragGewst: 9,
      erklaerung: { x: 1 },
      gbrGewerbesteuer: { hebesatz: 400, verlustvortrag: 5, kuerzungen: 0, gewstBescheid: null },
    });
  });

  it("unlesbare gespeicherte Angaben zählen als keine Angaben", async () => {
    await gbr("SKR03", "ist");
    await jahreserklaerung.saveGbrGewerbesteuerAngaben(actor, 2025, { hebesatz: 400, verlustvortrag: 0, kuerzungen: 0 });
    await sql`update corporate_tax_inputs set data = jsonb_set(data, '{gbrGewerbesteuer,hebesatz}', '"vierhundert"') where year = 2025`;
    expect(await jahr(2025)).toEqual({ angaben: null, gespeichert: false, steuer: null, tatsaechlich: null, anteile: [] });
  });
});
