import { ACCOUNTS, EXPENSE_CATEGORIES, type Kontenrahmen, type Versteuerung } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Umzug mit dem Journal der Kanzlei (#2647): Im Abschluss verrechnet die Kanzlei Umsatzsteuer, Vorsteuer und Vorauszahlungen
// zum 31.12. auf „Umsatzsteuer laufendes Jahr“. Die Umbuchung ändert weder die Voranmeldung für Dezember noch die Übersicht
// nach Zahlung, und der Abgleich zeigt keine Abweichung. Alle Beträge sind erfunden.
describe.skipIf(!testDatabaseUrl)("Umbuchung der Steuersalden im Abschluss (Postgres)", () => {
  let sql: postgres.Sql;
  let imports: typeof import("../datenimport/index.ts");
  let vat: typeof import("./index.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let database: typeof import("../../db/index.ts");
  const actor = "verrechnung-pruefung";
  const LAUFEND = { SKR03: "1789", SKR04: "3840" } as const;
  const dezember = { year: 2026, month: 12 };

  beforeAll(async () => {
    sql = await setupTestDb();
    imports = await import("../datenimport/index.ts");
    vat = await import("./index.ts");
    reports = await import("../auswertungen/reports.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    database = await import("../../db/index.ts");
  }, 30_000);
  afterAll(async () => {
    await database?.closeDatabase();
    await sql?.end();
  });

  async function reset(kr: Kontenrahmen, mode: Versteuerung, rechtsform: "gmbh" | "einzelunternehmen", kleinunternehmer = false) {
    // Der Kleinunternehmerverlauf hängt am Prüfprotokoll und muss mit der Testfirma wechseln.
    await leeren(
      sql,
    )`truncate company, audit_log, audit_chain, journal_entries, external_imports, lexoffice_imports, vat_returns, vat_frequencies, cash_entries cascade`;
    await sql`insert into company (id,name,strasse,plz,ort,email,steuernummer,bundesland,iban,versteuerung,kontenrahmen,rechtsform,kleinunternehmer)
      values (1,'Erfundene Umzugs GmbH','Musterweg 1','93047','Regensburg','test@example.com','198/113/10010','BY','DE89370400440532013000',${mode},${kr},${rechtsform},${kleinunternehmer})`;
  }

  type Zeile = { account: string; debit: number; credit: number; taxCode?: "USt19" | "VSt19" };
  const buchung = (externalId: string, date: string, lines: Zeile[]) => ({
    kind: "journal" as const,
    externalId,
    date,
    description: `Erfunden: ${externalId}`,
    lines,
  });
  const satz = (externalId: string, soll: string, haben: string, betrag: number, settles?: string) => ({
    ...buchung(externalId, "2026-12-31", [
      { account: soll, debit: betrag, credit: 0 },
      { account: haben, debit: 0, credit: betrag },
    ]),
    ...(settles ? { settles } : {}),
  });
  const importieren = (kr: Kontenrahmen, source: string, entries: ReturnType<typeof buchung>[]) =>
    imports.runExternalImport(actor, { version: 2, source, kontenrahmen: kr, entries, settlements: [] }, async () => new Uint8Array());

  /** Vorauszahlung im November, Verkauf und Einkauf im Dezember, alles über die Bank */
  const jahr = (kr: Kontenrahmen) => {
    const a = ACCOUNTS[kr];
    return importieren(kr, "kanzlei-jahr", [
      buchung("vorauszahlung-nov", "2026-11-10", [
        { account: a.ustVorauszahlung, debit: 5_000, credit: 0 },
        { account: a.bank, debit: 0, credit: 5_000 },
      ]),
      buchung("verkauf-dez", "2026-12-05", [
        { account: a.bank, debit: 119_000, credit: 0 },
        { account: a.erloese[1900], debit: 0, credit: 100_000, taxCode: "USt19" },
        { account: a.ust[1900], debit: 0, credit: 19_000, taxCode: "USt19" },
      ]),
      buchung("einkauf-dez", "2026-12-10", [
        { account: EXPENSE_CATEGORIES.software[kr], debit: 40_000, credit: 0, taxCode: "VSt19" },
        { account: a.vorsteuer[1900], debit: 7_600, credit: 0, taxCode: "VSt19" },
        { account: a.bank, debit: 0, credit: 47_600 },
      ]),
    ]);
  };

  /** Die Umbuchung der Kanzlei zum 31.12. auf „Umsatzsteuer laufendes Jahr“ */
  const abschluss = (kr: Kontenrahmen) => {
    const a = ACCOUNTS[kr];
    return importieren(kr, "kanzlei-abschluss", [
      satz("umbuchung-ust", a.ust[1900], LAUFEND[kr], 19_000),
      satz("umbuchung-vst", LAUFEND[kr], a.vorsteuer[1900], 7_600),
      satz("umbuchung-vorauszahlung", LAUFEND[kr], a.ustVorauszahlung, 5_000),
      buchung("vortrag", "2026-01-01", [
        { account: kr === "SKR03" ? "1545" : "1420", debit: 8_500, credit: 0 },
        { account: a.bank, debit: 1_500, credit: 0 },
        { account: "9000", debit: 0, credit: 10_000 },
      ]),
      satz("umbuchung-verbindlichkeit", kr === "SKR03" ? "1797" : "3860", LAUFEND[kr], 3_400),
    ]);
  };

  const abweichungenDezember = async () => abgleich.abweichungen((await abgleich.vatAbgleich(dezember)).zeilen);

  for (const [kr, mode] of [
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)
    it(`${kr}/${mode}, GmbH: Voranmeldung Dezember, Übersicht nach Zahlung und Abgleich bleiben ohne die Umbuchung`, async () => {
      await reset(kr, mode, "gmbh");
      await jahr(kr);
      const vorher = { werte: await vat.computedValues(dezember), euer: await reports.euerForYear(2026) };
      expect(vorher.werte).toMatchObject({ kz81: 100_000, kz66: 7_600, kz83: 11_400 });
      expect(await abweichungenDezember()).toEqual([]);

      await abschluss(kr);
      expect(await vat.computedValues(dezember)).toEqual(vorher.werte);
      const euer = await reports.euerForYear(2026);
      expect({ einnahmen: euer.totalEinnahmen, ausgaben: euer.totalAusgaben }).toEqual({
        einnahmen: vorher.euer.totalEinnahmen,
        ausgaben: vorher.euer.totalAusgaben,
      });
      expect(vorher.euer.totalEinnahmen).toBe(119_000);
      expect(vorher.euer.totalAusgaben).toBe(52_600);
      expect(await abweichungenDezember()).toEqual([]);
    }, 30_000);

  it("der Ausgleich eines vorgetragenen offenen Postens stimmt weiterhin mit der DATEV-Formel überein", async () => {
    await reset("SKR03", "soll", "einzelunternehmen");
    const a = ACCOUNTS.SKR03;
    await imports.runExternalImport(
      actor,
      {
        version: 2,
        source: "kanzlei-vortrag",
        kontenrahmen: "SKR03",
        entries: [
          buchung("vortrag", "2026-01-01", [
            { account: a.forderungen, debit: 8_500, credit: 0 },
            { account: "9008", debit: 0, credit: 8_500 },
            { account: "1545", debit: 3_000, credit: 0 },
            { account: "9000", debit: 0, credit: 3_000 },
          ]),
          satz("zahlung", a.bank, a.forderungen, 8_500),
        ],
        settlements: [{ paymentExternalId: "zahlung", originalExternalId: "vortrag" }],
      },
      async () => new Uint8Array(),
    );
    expect((await reports.euerForYear(2026)).gewinn).toBe(0);
    expect(abgleich.abweichungen((await abgleich.euerAbgleich(2026)).zeilen)).toEqual([]);
  });

  it("SKR04/soll, Einzelunternehmen: EÜR und Gewinn nach der DATEV-Formel bleiben mit der Umbuchung", async () => {
    await reset("SKR04", "soll", "einzelunternehmen");
    await jahr("SKR04");
    const vorher = await reports.euerForYear(2026);
    expect({ einnahmen: vorher.totalEinnahmen, ausgaben: vorher.totalAusgaben }).toEqual({ einnahmen: 119_000, ausgaben: 52_600 });
    await abschluss("SKR04");

    const nachher = await reports.euerForYear(2026);
    expect({ einnahmen: nachher.totalEinnahmen, ausgaben: nachher.totalAusgaben }).toEqual({ einnahmen: 119_000, ausgaben: 52_600 });
    const { zeilen } = await abgleich.euerAbgleich(2026);
    // Einnahmen 1.000 € und 190 € Umsatzsteuer, Ausgaben 400 €, 76 € Vorsteuer und 50 € Vorauszahlung
    expect(zeilen.find((z) => z.posten === "EÜR: Gewinn nach der DATEV-Formel")).toMatchObject({ journal: 66_400, quelle: 66_400 });
    expect(abgleich.abweichungen(zeilen)).toEqual([]);
    expect(await abweichungenDezember()).toEqual([]);
  }, 30_000);

  for (const [kr, mode, ust, lieferung, eust, nachbar] of [
    ["SKR03", "soll", "1770", "1777", "1588", "1792"],
    ["SKR04", "ist", "3800", "3807", "1433", "1370"],
  ] as const)
    it(`${kr}/${mode}: direkte Zahlung auf DATEV-Steuerkonten stimmt mit der Gewinnformel überein`, async () => {
      const bank = ACCOUNTS[kr].bank;
      await reset(kr, mode, "einzelunternehmen");
      await importieren(kr, "kanzlei-zahlungen", [
        satz("ust-korrektur", ust, bank, 1_900),
        satz("ust-lieferung", bank, lieferung, 700),
        satz("einfuhrumsatzsteuer", eust, bank, 500),
        satz("konto-ohne-steuer", nachbar, bank, 300),
      ]);
      const euer = await reports.euerForYear(2026);
      expect(euer.einnahmen.find((z) => z.key === "vereinnahmteUst")?.amount).toBe(-1_200);
      expect(euer.ausgaben.find((z) => z.key === "vorsteuer")?.amount).toBe(500);
      expect(euer.gewinn).toBe(-1_700);
      const { zeilen } = await abgleich.euerAbgleich(2026);
      expect(zeilen.find((z) => z.posten === "EÜR: Gewinn nach der DATEV-Formel")).toMatchObject({ journal: -1_700, quelle: -1_700 });
      expect(abgleich.abweichungen(zeilen)).toEqual([]);

      await importieren(kr, "kanzlei-vortrag", [
        satz("vortrag", "9000", ust, 8_500),
        buchung("vortrag-mit-bank", "2026-01-01", [
          { account: bank, debit: 1_500, credit: 0 },
          { account: ust, debit: 8_500, credit: 0 },
          { account: "9000", debit: 0, credit: 10_000 },
        ]),
      ]);
      expect((await reports.euerForYear(2026)).gewinn).toBe(-1_700);
      expect(abgleich.abweichungen((await abgleich.euerAbgleich(2026)).zeilen)).toEqual([]);
    }, 30_000);

  for (const [kr, mode, nachsteuer, eu, mehr, weniger] of [
    ["SKR03", "ist", "1782", "1767", "1556", "1557"],
    ["SKR04", "soll", "3832", "3817", "1396", "1397"],
  ] as const) {
    const a = ACCOUNTS[kr];
    it(`${kr}/${mode}: EU-Umsatzsteuer bei Kleinunternehmern steht nachrichtlich auch in Zeile 13`, async () => {
      await reset(kr, mode, "einzelunternehmen", true);
      await importieren(kr, "kanzlei-ku", [
        satz("rechnung", a.forderungen, eu, 2_000),
        satz("teilzahlung", a.bank, a.forderungen, 750, "rechnung"),
        satz("rueckzahlung", eu, a.bank, 150),
        satz("inland", a.bank, a.erloeseSonder.kleinunternehmer, 400),
      ]);
      const { annualOverview } = await import("../jahreserklaerung/index.ts");
      const { euer } = await annualOverview(2026, "2027-03-01");
      expect(euer.gewinn).toBe(1_000);
      expect(euer.figures).toMatchObject({ kleinunternehmer: 1_000, kleinunternehmerAbzuege: 600 });
    }, 30_000);
    for (const [fall, konto, gegenkonto, erwartet] of [
      ["Nachsteuer", nachsteuer, nachsteuer, { vereinnahmteUst: 1_300 }],
      ["ausländische Umsatzsteuer", eu, eu, { steuerfrei: 1_300 }],
      ["Vorsteuerberichtigung", mehr, weniger, { erstatteteUst: 1_900, gezahlteUst: 600 }],
    ] as const)
      it(`${kr}/${mode}: ${fall} stimmt in Anlage EÜR und DATEV-Formel überein`, async () => {
        await reset(kr, mode, "einzelunternehmen");
        const vorher = await vat.computedValues(dezember);
        await importieren(kr, "kanzlei-steuer", [
          satz("eingang", a.bank, konto, 1_900),
          satz("ausgang", gegenkonto, a.bank, 600),
          satz("abschluss", konto, LAUFEND[kr], 1_300),
        ]);
        const { zeilen, hinweise } = await abgleich.euerAbgleich(2026);
        expect(zeilen.find((z) => z.posten === "EÜR: Gewinn nach der DATEV-Formel")).toMatchObject({ journal: 1_300, quelle: 1_300 });
        expect(abgleich.abweichungen(zeilen)).toEqual([]);
        const { annualOverview } = await import("../jahreserklaerung/index.ts");
        const { euer } = await annualOverview(2026, "2027-03-01");
        expect(euer.gewinn).toBe(1_300);
        expect(euer.figures).toMatchObject(erwartet);
        for (const nr of new Set([konto, gegenkonto])) {
          expect(hinweise.filter((text) => text.includes(nr))).toHaveLength(1);
          expect(euer.issues).toContainEqual({ tone: "hinweis", text: expect.stringContaining(nr) });
        }
        expect(await vat.computedValues(dezember)).toEqual(vorher);
      }, 30_000);
  }

  it("§ 15a auf demselben Konto erklärt beide Zahlungsrichtungen, auch bei mehreren Eingängen", async () => {
    await reset("SKR04", "ist", "einzelunternehmen");
    const bank = ACCOUNTS.SKR04.bank;
    await importieren("SKR04", "kanzlei-berichtigung", [
      satz("erstattung", bank, "1376", 500),
      satz("weitere-erstattung", bank, "1376", 100),
      satz("rueckzahlung", "1376", bank, 300),
    ]);
    const euer = await reports.euerForYear(2026);
    expect(euer.einnahmen.find((z) => z.key === "erstatteteUst")).toMatchObject({ amount: 600, note: expect.stringContaining("1376") });
    expect(euer.ausgaben.find((z) => z.key === "gezahlteUst")).toMatchObject({ amount: 300, note: expect.stringContaining("1376") });
    expect(euer.importHinweise).toHaveLength(2);
  });

  it("EU-Umsatzsteuer zählt nur mit dem bezahlten Anteil, ohne Hinweis für Vortrag und Umbuchung", async () => {
    await reset("SKR03", "soll", "einzelunternehmen");
    const a = ACCOUNTS.SKR03;
    await importieren("SKR03", "kanzlei-eu", [
      satz("rechnung", a.forderungen, "1768", 2_000),
      satz("teilzahlung", a.bank, a.forderungen, 750, "rechnung"),
      satz("offen", a.forderungen, "1728", 5_000),
      satz("umbuchung", "1782", LAUFEND.SKR03, 1_200),
      satz("inland", a.forderungen, "1770", 400),
      satz("zahlung-inland", a.bank, a.forderungen, 400, "inland"),
      buchung("vortrag", "2026-01-01", [
        { account: a.bank, debit: 1_500, credit: 0 },
        { account: "1528", debit: 8_500, credit: 0 },
        { account: "9000", debit: 0, credit: 10_000 },
      ]),
    ]);
    const euer = await reports.euerForYear(2026);
    expect(euer.gewinn).toBe(1_150);
    expect(euer.einnahmen.find((z) => z.key === "vereinnahmteUst")?.amount).toBe(400);
    expect(euer.einnahmen.find((z) => z.key === "einnahmenSteuerfrei")).toMatchObject({ amount: 750, note: expect.stringContaining("1768") });
    const { zeilen, hinweise } = await abgleich.euerAbgleich(2026);
    expect(abgleich.abweichungen(zeilen)).toEqual([]);
    expect(hinweise).toEqual([expect.stringContaining("1768")]);
  });

  for (const [kr, voraus, sonder, vorjahr, frueher, forderungen] of [
    ["SKR03", "1780", "1781", "1790", "1791", ["1546", "1539"]],
    ["SKR04", "3820", "3830", "3841", "3845", ["1422", "1425"]],
  ] as const)
    for (const mode of ["ist", "soll"] as const)
      it(`${kr}/${mode}: Aufrechnung des Finanzamts zählt als Erstattung und Zahlung, die Anrechnung der Sondervorauszahlung nicht`, async () => {
        await reset(kr, mode, "einzelunternehmen");
        const vorher = await vat.computedValues(dezember);
        await importieren(kr, "kanzlei-aufrechnung", [
          satz("vorjahr", voraus, vorjahr, 12_345),
          satz("nachzahlung", frueher, voraus, 4_000),
          ...forderungen.map((konto) => satz(konto, voraus, konto, 500)),
          satz("anrechnung", voraus, sonder, 9_000),
          satz("umbuchung", LAUFEND[kr], vorjahr, 7_000),
          satz("abschluss", LAUFEND[kr], voraus, 6_000),
        ]);
        const euer = await reports.euerForYear(2026);
        const betrag = 16_345 + 500 * forderungen.length;
        expect(euer.einnahmen.find((z) => z.key === "erstatteteUst")?.amount).toBe(betrag);
        expect(euer.ausgaben.find((z) => z.key === "gezahlteUst")?.amount).toBe(betrag);
        expect(euer.gewinn).toBe(0);
        expect(await vat.computedValues(dezember)).toEqual(vorher);
        expect(abgleich.abweichungen((await abgleich.euerAbgleich(2026)).zeilen)).toEqual([]);
      }, 30_000);

  /** § 13b zu 7 % bucht DATEV auf die Konten ohne Satz (DATEV-Kontenrahmen 2026, Review #2786) */
  const OHNE_SATZ_13B = { SKR03: { vorsteuer: "1578", ust: "1785" }, SKR04: { vorsteuer: "1408", ust: "3835" } } as const;

  for (const [kr, mode, rechtsform] of [
    ["SKR03", "soll", "einzelunternehmen"],
    ["SKR04", "ist", "gmbh"],
  ] as const)
    it(`${kr}/${mode}, ${rechtsform}: die Umbuchung von § 13b ohne Satz ändert Einnahmen und Ausgaben nicht`, async () => {
      const a = ACCOUNTS[kr];
      const k = OHNE_SATZ_13B[kr];
      await reset(kr, mode, rechtsform);
      await importieren(kr, "kanzlei-jahr", [
        buchung("verkauf-dez", "2026-12-05", [
          { account: a.bank, debit: 119_000, credit: 0 },
          { account: a.erloese[1900], debit: 0, credit: 100_000, taxCode: "USt19" },
          { account: a.ust[1900], debit: 0, credit: 19_000, taxCode: "USt19" },
        ]),
        buchung("leistung-13b-dez", "2026-12-10", [
          { account: EXPENSE_CATEGORIES.software[kr], debit: 10_000, credit: 0 },
          { account: a.bank, debit: 0, credit: 10_000 },
          { account: k.vorsteuer, debit: 700, credit: 0 },
          { account: k.ust, debit: 0, credit: 700 },
        ]),
      ]);
      const summen = async () => {
        const euer = await reports.euerForYear(2026);
        return { einnahmen: euer.totalEinnahmen, ausgaben: euer.totalAusgaben };
      };
      // Einnahmen 1.000 € und 190 € Umsatzsteuer, Ausgaben 100 € netto
      expect(await summen()).toEqual({ einnahmen: 119_000, ausgaben: 10_000 });
      await importieren(kr, "kanzlei-abschluss", [
        satz("umbuchung-13b-ust", k.ust, LAUFEND[kr], 700),
        satz("umbuchung-13b-vst", LAUFEND[kr], k.vorsteuer, 700),
      ]);
      expect(await summen()).toEqual({ einnahmen: 119_000, ausgaben: 10_000 });
    }, 30_000);
  /**
   * Steuerkonten im DATEV-Kontenrahmen 2026, die Haben selbst nicht bebucht (Review #2786): SKR03 1770 „Umsatzsteuer“ und
   * 1782 „Nachsteuer, UStVA Kz. 65“, SKR04 3800 und 3832 (Art.-Nr. 11174 S. 11, Art.-Nr. 11175 S. 13–14)
   */
  const DATEV_STEUER = { SKR03: { ust: "1770", nachsteuer: "1782" }, SKR04: { ust: "3800", nachsteuer: "3832" } } as const;

  for (const [kr, mode] of [
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)
    it(`${kr}/${mode}, Einzelunternehmen: Umbuchung eines DATEV-Steuerkontos, einzeln und in der Sammelbuchung, ändert nichts`, async () => {
      const a = ACCOUNTS[kr];
      const k = DATEV_STEUER[kr];
      await reset(kr, mode, "einzelunternehmen");
      await jahr(kr);
      const vorher = { werte: await vat.computedValues(dezember), euer: await reports.euerForYear(2026) };
      expect({ einnahmen: vorher.euer.totalEinnahmen, ausgaben: vorher.euer.totalAusgaben }).toEqual({ einnahmen: 119_000, ausgaben: 52_600 });

      // Einzeln: „Umsatzsteuer“ an „Umsatzsteuer laufendes Jahr“, 1.000 €; dazu die Sammelbuchung mit der Nachsteuer
      await importieren(kr, "kanzlei-abschluss", [
        satz("umbuchung-ust-ohne-satz", k.ust, LAUFEND[kr], 100_000),
        buchung("sammelbuchung", "2026-12-31", [
          { account: a.ust[1900], debit: 19_000, credit: 0 },
          { account: k.nachsteuer, debit: 500, credit: 0 },
          { account: a.vorsteuer[1900], debit: 0, credit: 7_600 },
          { account: a.ustVorauszahlung, debit: 0, credit: 5_000 },
          { account: LAUFEND[kr], debit: 0, credit: 6_900 },
        ]),
      ]);
      expect(await vat.computedValues(dezember)).toEqual(vorher.werte);
      const nachher = await reports.euerForYear(2026);
      expect({ einnahmen: nachher.totalEinnahmen, ausgaben: nachher.totalAusgaben }).toEqual({ einnahmen: 119_000, ausgaben: 52_600 });
      expect(abgleich.abweichungen((await abgleich.euerAbgleich(2026)).zeilen)).toEqual([]);
      expect(await abweichungenDezember()).toEqual([]);
    }, 30_000);
});
