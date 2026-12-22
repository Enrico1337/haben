import { describe, expect, it } from "vitest";
import { ebilanzTaxonomie } from "./ebilanz/taxonomie.ts";
import { buildEbilanzXml } from "./ebilanz/xbrl.ts";
import { buildKstXml, type KstXmlInput } from "./kst.ts";

/*
 * Erklärungen einer GmbH mit Wirtschaftsjahr ab Oktober (#2880): Das Jahr 2025 läuft vom 01.10.2024 bis 30.09.2025 und
 * gehört zum Veranlagungszeitraum 2025 (§ 7 Abs. 4 Satz 2 KStG). Alle Angaben sind erfunden.
 */

const OKTOBER = 10;
const ohne = { kst: 0, soli: 0, kapest: 0, gewst: 0, sonstige: 0 };
const kst: KstXmlInput = {
  steuernummer13: "2893081508152",
  bundesland: "BW",
  absender: { name: "Nordlicht GmbH", strasse: "Hauptstraße 1", plz: "70173", ort: "Stuttgart" },
  herstellerId: "12345",
  produktVersion: "0.1.0",
  test: true,
  year: 2025,
  beginnMonat: OKTOBER,
  rechtsform: "gmbh",
  sitz: "Stuttgart",
  anteilseigner: [{ name: "Erika", strasse: "Weg 1", plzOrt: "70173 Stuttgart", beteiligung: 2_500_000, anteil: 10_000, geaendert: false }],
  jahresergebnis: 0,
  hinzurechnungen: ohne,
  verlustvortrag: 0,
  verlustruecktrag: 0,
  einlagekonto: 0,
  leistungen: [],
  eigenkapital: 0,
  nennkapital: 0,
  vertraege: [],
};

describe("Körperschaftsteuer im Wirtschaftsjahr ab Oktober", () => {
  it("Wirtschaftsjahr und Besitzdauer vom 01.10.2024 bis 30.09.2025, auch in der Anlage KSt 1 F", () => {
    const xml = buildKstXml(kst);
    expect(xml).toContain("<E8002606>01.10.2024</E8002606>");
    expect(xml).toContain("<E8002607>30.09.2025</E8002607>");
    expect(xml).toContain("<E8122106>01.10.2024</E8122106>");
    expect(xml).toContain("<E8122107>30.09.2025</E8122107>");
    expect(xml).not.toContain("31.12.2025");
    expect(xml).toContain('version="2025"');
  });

  it("Gründung im Wirtschaftsjahr: im Oktober 2024 ja, im Oktober 2025 nicht mehr", () => {
    expect(buildKstXml({ ...kst, gruendung: "2024-10-15" })).toContain("<E8002606>15.10.2024</E8002606>");
    expect(() => buildKstXml({ ...kst, gruendung: "2025-10-01" })).toThrow("nicht in 2025");
    expect(() => buildKstXml({ ...kst, gruendung: "2024-09-30" })).toThrow("nicht in 2025");
  });
});

describe("E-Bilanz im Wirtschaftsjahr ab Oktober", () => {
  const gmbh = {
    year: 2026,
    beginnMonat: OKTOBER,
    taxonomie: "6.9" as const,
    konten: [],
    steuernummer13: "5192050001265",
    firma: { name: "Nordlicht GmbH", strasse: "Hafenallee 3", plz: "28217", ort: "Bremen" },
    herstellerId: "12345",
    produktVersion: "0.0.0",
    test: true,
    erstellt: "2026-11-02",
    werte: { "bs.ass.currAss.cashEquiv.bank": 100_000, "bs.eqLiab.equity.subscribed.corp": 100_000 },
    bvv: { eigenkapitalVorjahr: 0, ausschuettungen: 0, einlagen: 100_000 },
    anlagen: [],
  };

  it("Zeitraum, Bilanzstichtag und Vorjahr nach dem Wirtschaftsjahr", () => {
    const xml = buildEbilanzXml(gmbh);
    const fakt = (name: string) => xml.match(new RegExp(`report\\.period\\.${name}[^>]*>([^<]*)<`))?.[1];
    expect(fakt("fiscalYearBegin")).toBe("2025-10-01");
    expect(fakt("fiscalYearEnd")).toBe("2026-09-30");
    expect(fakt("balSheetClosingDate")).toBe("2026-09-30");
    expect(fakt("fiscalPreviousYearBegin")).toBe("2024-10-01");
    expect(fakt("fiscalPreviousYearEnd")).toBe("2025-09-30");
    expect(fakt("balSheetClosingDatePreviousYear")).toBe("2025-09-30");
    expect(xml).toContain("<ebilanz:stichtag>20260930</ebilanz:stichtag>");
    expect(xml).toContain("<xbrli:instant>2026-09-30</xbrli:instant>");
    expect(xml).toContain("<xbrli:startDate>2025-10-01</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate>");
  });

  it("Taxonomie 6.10 erst für Wirtschaftsjahre, die nach dem 31.12.2026 beginnen", () => {
    expect(ebilanzTaxonomie(2027, OKTOBER)).toBe("6.9");
    expect(ebilanzTaxonomie(2028, OKTOBER)).toBe("6.10");
    expect(ebilanzTaxonomie(2027)).toBe("6.10");
  });

  it("Rumpfwirtschaftsjahr ab der Gründung: beginnt am Gründungstag wie die Körperschaftsteuer (#2881)", () => {
    const xml = buildEbilanzXml({ ...gmbh, gruendung: "2026-03-15" });
    const fakt = (name: string) => xml.match(new RegExp(`report\\.period\\.${name}[^>]*>([^<]*)<`))?.[1];
    expect(fakt("fiscalYearBegin")).toBe("2026-03-15");
    expect(fakt("fiscalYearEnd")).toBe("2026-09-30");
    expect(xml).toContain("<xbrli:startDate>2026-03-15</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate>");
    expect(xml).not.toContain("<xbrli:startDate>2025-10-01</xbrli:startDate>");
  });

  it("Im Jahr nach dem Rumpfwirtschaftsjahr beginnt das Vorjahr am Gründungstag (#2881)", () => {
    const xml = buildEbilanzXml({ ...gmbh, year: 2027, gruendung: "2026-03-15" });
    const fakt = (name: string) => xml.match(new RegExp(`report\\.period\\.${name}[^>]*>([^<]*)<`))?.[1];
    expect(fakt("fiscalYearBegin")).toBe("2026-10-01");
    expect(fakt("fiscalYearEnd")).toBe("2027-09-30");
    expect(fakt("fiscalPreviousYearBegin")).toBe("2026-03-15");
    expect(fakt("fiscalPreviousYearEnd")).toBe("2026-09-30");
    expect(fakt("balSheetClosingDatePreviousYear")).toBe("2026-09-30");
  });

  // Nur das Vorjahr, das mit der Gründung beginnt, ändert sich; vor und nach ihm bleibt der reguläre Zeitraum
  it.each([
    [OKTOBER, 2026, "2026-03-15", "2024-10-01", "2025-09-30"],
    [OKTOBER, 2028, "2026-03-15", "2026-10-01", "2027-09-30"],
    [OKTOBER, 2027, "2025-09-01", "2025-10-01", "2026-09-30"],
    // Auch im Kalenderjahr: gegründet im März 2026, das Vorjahr von 2027 beginnt am Gründungstag
    [1, 2027, "2026-03-15", "2026-03-15", "2026-12-31"],
  ])("Beginn Monat %i, Jahr %i, gegründet am %s: Vorjahr vom %s bis %s", (beginnMonat, year, gruendung, von, bis) => {
    const xml = buildEbilanzXml({ ...gmbh, beginnMonat, year, gruendung });
    const fakt = (name: string) => xml.match(new RegExp(`report\\.period\\.${name}[^>]*>([^<]*)<`))?.[1];
    expect(fakt("fiscalPreviousYearBegin")).toBe(von);
    expect(fakt("fiscalPreviousYearEnd")).toBe(bis);
  });

  it("Taxonomie nach dem tatsächlichen Beginn: ein Rumpfwirtschaftsjahr ab dem 01.02.2027 bekommt 6.10", () => {
    expect(ebilanzTaxonomie(2027, OKTOBER, "2027-02-01")).toBe("6.10");
    expect(ebilanzTaxonomie(2027, OKTOBER, "2026-12-31")).toBe("6.9");
    // Eine Gründung vor dem regulären Beginn ändert nichts
    expect(ebilanzTaxonomie(2027, OKTOBER, "2020-05-01")).toBe("6.9");
  });
});
