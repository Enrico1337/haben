import { describe, expect, it } from "vitest";
import { computeEuer, euerToCsv } from "./euer.ts";
import { kontenblattToCsv, kontenkennzahlen, kontenklasse, kontoart, saldenlisteToCsv, saldoAnzeige, saldoSeite, type SaldenZeile } from "./ledger.ts";
import { ACCOUNTS, type Kontenrahmen } from "./posting.ts";
import { ustVerrechnungskonten } from "./ust-verrechnung.ts";

/** Zeile der Saldenliste für ein ganzes Jahr; `vortrag` nur bei Bilanzierung (Soll positiv) */
const saldenzeile = (kontenrahmen: Kontenrahmen, account: string, soll: number, haben: number, vortrag = 0): SaldenZeile => ({
  kontenrahmen,
  account,
  name: "",
  eroeffnung: vortrag,
  vortrag,
  soll,
  haben,
  sollJahr: soll,
  habenJahr: haben,
  saldo: vortrag + soll - haben,
});

describe("Konten", () => {
  it("ordnet Kontenklassen zu", () => {
    expect(kontenklasse("SKR03", "8400")).toBe("Erlöskonten");
    expect(kontenklasse("SKR03", "1200")).toBe("Finanz- und Privatkonten");
    expect(kontenklasse("SKR04", "6815")).toBe("Betriebliche Aufwendungen");
    expect(kontenklasse("SKR03", "5000")).toBe("Sonstige Konten");
  });

  it("zeigt die Saldoseite", () => {
    expect(saldoSeite(100)).toBe("S");
    expect(saldoSeite(-100)).toBe("H");
    expect(saldoSeite(0)).toBe("");
  });

  it("schreibt Saldenliste und Kontenblatt als CSV", () => {
    const saldenliste = saldenlisteToCsv([
      {
        kontenrahmen: "SKR03",
        account: "8400",
        name: "Erlöse 19 % USt",
        eroeffnung: -10_000,
        vortrag: 0,
        soll: 0,
        haben: 50_000,
        sollJahr: 0,
        habenJahr: 60_000,
        saldo: -60_000,
      },
      {
        kontenrahmen: "SKR03",
        account: "0730",
        name: "Verbindlichkeiten gegenüber Gesellschaftern",
        eroeffnung: -30_000,
        vortrag: -25_000,
        soll: 1_000,
        haben: 0,
        sollJahr: 1_000,
        habenJahr: 5_000,
        saldo: -29_000,
      },
    ]);
    expect(saldenliste.startsWith("﻿Konto;Bezeichnung;Kontenklasse;Eröffnung (EUR);Soll (EUR);Haben (EUR);Saldo (EUR);S/H;EB-Wert (EUR);")).toBe(true);
    // Die ersten Spalten wie bisher, dahinter EB-Wert und Verkehrszahlen ab Jahresbeginn
    expect(saldenliste).toContain("8400;Erlöse 19 % USt;Erlöskonten;100,00 H;0,00;500,00;600,00;H;0,00;0,00;600,00\r\n");
    expect(saldenliste).toContain(
      "0730;Verbindlichkeiten gegenüber Gesellschaftern;Anlage- und Kapitalkonten;300,00 H;10,00;0,00;290,00;H;250,00 H;10,00;50,00\r\n",
    );
    const blatt = kontenblattToCsv(0, [
      { date: "2026-01-05", description: "Rechnung; RE-1", gegenkonten: ["1200", "1776"], soll: 0, haben: 50_000, saldo: -50_000 },
    ]);
    expect(blatt).toContain(";Eröffnung;;;;0,00;\r\n");
    expect(blatt).toContain('2026-01-05;"Rechnung; RE-1";1200, 1776;;500,00;500,00;H');
  });

  it("entschärft Formeln in Textfeldern, nicht in Beträgen", () => {
    const blatt = kontenblattToCsv(-500, [
      { date: "2026-01-05", description: '=HYPERLINK("x")', gegenkonten: ["@1200"], soll: 0, haben: 50_000, saldo: -50_000 },
    ]);
    expect(blatt).toContain(";Eröffnung;;;;5,00;H\r\n");
    expect(blatt).toContain('2026-01-05;"\'=HYPERLINK(""x"")";\'@1200;;500,00;500,00;H');
    expect(euerToCsv({ ...computeEuer(2026, []), gewinn: -1_234 })).toContain("Ergebnis;Verlust;-12,34\r\n");
  });

  it("erkennt die Kontoart und zeigt Salden ohne Buchhaltungssprache", () => {
    expect(kontoart("SKR03", "8400")).toBe("ertrag");
    expect(kontoart("SKR03", "4930")).toBe("aufwand");
    expect(kontoart("SKR03", "1200")).toBe("bestand");
    expect(kontoart("SKR03", "2650", -100)).toBe("ertrag");
    expect(kontoart("SKR04", "6815")).toBe("aufwand");
    expect(kontoart("SKR04", "4400")).toBe("ertrag");
    expect(saldoAnzeige("SKR03", "8400", -50_000)).toEqual({ betrag: 50_000, hinweis: "" });
    expect(saldoAnzeige("SKR03", "4930", 1_000)).toEqual({ betrag: 1_000, hinweis: "" });
    expect(saldoAnzeige("SKR03", "1200", 9_000)).toEqual({ betrag: 9_000, hinweis: "Guthaben" });
    expect(saldoAnzeige("SKR03", "1776", -1_900)).toEqual({ betrag: 1_900, hinweis: "Schuld" });
  });

  it.each(["SKR03", "SKR04"] as const)("%s: Personenkonten sind Bestandskonten, gleich mit welcher Ziffer sie beginnen (#2777)", (kr) => {
    for (const konto of ["10001", "20001", "30001", "40001", "50001", "60001", "70001", "80001", "90001"]) {
      expect(kontoart(kr, konto, -100), konto).toBe("bestand");
      expect(kontoart(kr, konto, 100), konto).toBe("bestand");
    }
    expect(saldoAnzeige(kr, "70001", -20_000)).toEqual({ betrag: 20_000, hinweis: "Schuld" });
    // Eine offene Rechnung auf einem Kreditor ist weder Ertrag noch Aufwand in den Kacheln
    expect(kontenkennzahlen([saldenzeile(kr, "70001", 0, 20_000)], 0)).toMatchObject({ ertraege: 0, aufwand: 0 });
  });

  it("rechnet Kennzahlen für die Kacheln", () => {
    const row = (account: string, soll: number, haben: number) => saldenzeile("SKR03", account, soll, haben);
    const k = kontenkennzahlen(
      [
        row("1200", 119_000, 5_950),
        row("1400", 119_000, 119_000),
        row("1600", 5_950, 11_900),
        row("1776", 0, 19_000),
        row("1576", 950, 0),
        row("1780", 10_000, 0),
        row("1766", 19_000, 19_000),
        row("4930", 5_000, 0),
        row("8400", 0, 100_000),
      ],
      0,
    );
    expect(k).toEqual({ bank: 113_050, forderungen: 0, verbindlichkeiten: 5_950, umsatzsteuer: 19_000 - 950 - 10_000, ertraege: 100_000, aufwand: 5_000 });
  });

  it.each([
    ["SKR03", "1588"],
    ["SKR04", "1433"],
  ] as const)("%s: entstandene Einfuhrumsatzsteuer (%s) mindert die Umsatzsteuer wie Vorsteuer", (kr, konto) => {
    expect(kontenkennzahlen([saldenzeile(kr, konto, 380_00, 0)], 0).umsatzsteuer).toBe(-380_00);
  });
});

/*
 * „Umsatzsteuer laufendes Jahr“ (#2949): Eine Kanzlei bucht die Steuersalden im Abschluss dorthin (DATEV-Kontenrahmen 2026, SKR03
 * Art.-Nr. 11174 S. 11, SKR04 Art.-Nr. 11175 S. 14). Die Kachel zeigt danach dieselbe Zahllast wie davor.
 */
describe.each([
  ["SKR03", { ust: "1776", vorsteuer: "1576", vorauszahlung: "1780", laufend: "1789", vorjahr: "1790", frueher: "1791" }],
  ["SKR04", { ust: "3806", vorsteuer: "1406", vorauszahlung: "3820", laufend: "3840", vorjahr: "3841", frueher: "3845" }],
] as const)("Kachel Umsatzsteuer: Verrechnung mit dem Finanzamt (%s)", (kr, k) => {
  const zeile = (account: string, soll: number, haben: number, vortrag = 0) => saldenzeile(kr, account, soll, haben, vortrag);
  const kachel = (zeilen: SaldenZeile[], umgebuchteUst: number | null) => kontenkennzahlen(zeilen, umgebuchteUst).umsatzsteuer;

  it("mit Vortrag zählt das laufende Jahr im Haben als Zahllast, im Soll als Erstattung", () => {
    expect(kachel([zeile(k.laufend, 0, 1_900_00)], null)).toBe(1_900_00);
    expect(kachel([zeile(k.laufend, 700_00, 0)], null)).toBe(-700_00);
  });

  it("ohne Vortrag zählt vom laufenden Jahr nur, was der Abschluss umgebucht hat", () => {
    expect(kachel([zeile(k.laufend, 0, 1_900_00)], 1_900_00)).toBe(1_900_00);
    expect(kachel([zeile(k.laufend, 700_00, 0)], -700_00)).toBe(-700_00);
    // „1789 an 1790“ zu Jahresbeginn: Die Schuld steht im Vorjahr
    expect(kachel([zeile(k.laufend, 150_00, 0), zeile(k.vorjahr, 0, 150_00)], 0)).toBe(0);
  });

  it("bleibt nach der Umbuchung im Abschluss gleich", () => {
    const vorher = [zeile(k.ust, 0, 1_900_00), zeile(k.vorsteuer, 950_00, 0), zeile(k.vorauszahlung, 800_00, 0)];
    const nachher = [
      zeile(k.ust, 1_900_00, 1_900_00),
      zeile(k.vorsteuer, 950_00, 950_00),
      zeile(k.vorauszahlung, 800_00, 800_00),
      zeile(k.laufend, 1_750_00, 1_900_00),
    ];
    expect([kachel(vorher, 0), kachel(vorher, null)]).toEqual([150_00, 150_00]);
    expect([kachel(nachher, 150_00), kachel(nachher, null)]).toEqual([150_00, 150_00]);
  });

  it("ohne Vortrag zählen Vorauszahlungen, aber keine Zahlungen auf den Vorjahreskonten", () => {
    const vorauszahlungen: string[] = [k.vorauszahlung, ACCOUNTS[kr].sondervorauszahlung];
    for (const konto of vorauszahlungen) expect(kachel([zeile(konto, 150_00, 0)], 0), konto).toBe(-150_00);
    const uebrige = ustVerrechnungskonten(kr).filter((konto) => !vorauszahlungen.includes(konto));
    expect(uebrige).toEqual(expect.arrayContaining([k.vorjahr, k.frueher]));
    for (const konto of uebrige) expect(kachel([zeile(konto, 150_00, 0)], 0), konto).toBe(0);
  });

  it("mit Vortrag tilgt die Zahlung für das Vorjahr die vorgetragene Schuld", () => {
    const vorgetragen = zeile(k.laufend, 0, 0, -150_00);
    expect(kachel([vorgetragen], null)).toBe(150_00);
    expect(kachel([vorgetragen, zeile(k.vorjahr, 150_00, 0)], null)).toBe(0);
    expect(kachel([vorgetragen, zeile(k.frueher, 150_00, 0)], null)).toBe(0);
    // Die Kanzlei bucht den Vortrag auf das Vorjahr um: weiter dieselbe Schuld
    expect(kachel([zeile(k.laufend, 150_00, 0, -150_00), zeile(k.vorjahr, 0, 150_00)], null)).toBe(150_00);
  });

  it("mit Vortrag zählt jedes Konto der Verrechnung genau einmal", () => {
    for (const konto of ustVerrechnungskonten(kr)) expect(kachel([zeile(konto, 0, 100_00)], null), konto).toBe(100_00);
  });
});
