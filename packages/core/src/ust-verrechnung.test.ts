import { describe, expect, it } from "vitest";
import { datevFormelKonto, euerAusZeilen, euerZuordnung, leereEuerAusJournal } from "./journal-euer.ts";
import { kennzahlenAusJournal, type JournalKennzahlen, type JournalZeile } from "./journal-kennzahlen.ts";
import { ACCOUNTS, EXPENSE_CATEGORIES, settlementTaxShares, vorsteuerAusgleichPosting, type Kontenrahmen } from "./posting.ts";
import { steuer13bUmbuchung } from "./steuer13b-anteile.ts";
import { STEUER_KONTEN } from "./steuerzahlung.ts";
import { verprobeBuchung } from "./ust-verprobung.ts";
import { istUstAufrechnung, istUstVerrechnung, ustVerrechnungskonten } from "./ust-verrechnung.ts";

/*
 * Umbuchung der Steuersalden im Abschluss (#2647): Eine Kanzlei verrechnet zum 31.12. Umsatzsteuer, Vorsteuer und
 * Vorauszahlungen auf „Umsatzsteuer laufendes Jahr“. Die Buchung meldet nichts; alle Beträge sind erfunden.
 */

const KONTENRAHMEN: Kontenrahmen[] = ["SKR03", "SKR04"];
/** „Umsatzsteuer laufendes Jahr“ im DATEV-Kontenrahmen 2026 */
const LAUFEND = { SKR03: "1789", SKR04: "3840" } as const;
/** „Umsatzsteuerforderungen Vorjahr“ und „Umsatzsteuerforderungen frühere Jahre“ */
const FORDERUNGEN_VORJAHRE = { SKR03: ["1546", "1539"], SKR04: ["1422", "1425"] } as const;

const zeile = (account: string, debit: number, credit: number, taxCode: string | null = null): JournalZeile => ({ account, debit, credit, taxCode });
/** Eine Buchung „soll an haben“ wie ein DATEV-Buchungssatz, ohne Steuerschlüssel */
const satz = (soll: string, haben: string, betrag: number): JournalZeile[] => [zeile(soll, betrag, 0), zeile(haben, 0, betrag)];

/** Nur die Kennzahlen, die nicht null sind */
const ohneNull = (k: JournalKennzahlen) => Object.fromEntries(Object.entries(k).filter(([, v]) => v !== 0));

/** Ein erfundenes Jahr: Verkauf 19 %, Einkauf 19 % und 7 %, Leistung nach § 13b, Vorauszahlungen und Sondervorauszahlung */
function jahr(kr: Kontenrahmen): JournalZeile[][] {
  const a = ACCOUNTS[kr];
  const aufwand = EXPENSE_CATEGORIES.software[kr];
  return [
    [zeile(a.bank, 1_190_000, 0), zeile(a.erloese[1900], 0, 1_000_000, "USt19"), zeile(a.ust[1900], 0, 190_000, "USt19")],
    [zeile(aufwand, 550_000, 0), zeile(a.vorsteuer[1900], 95_000, 0, "VSt19"), zeile(a.vorsteuer[700], 3_500, 0, "VSt7"), zeile(a.bank, 0, 648_500)],
    [zeile(aufwand, 100_000, 0, "RC13bEU"), zeile(a.bank, 0, 100_000), zeile(a.vorsteuerRc, 19_000, 0, "VSt13b"), zeile(a.ustRc, 0, 19_000, "RC13bEU")],
    satz(a.ustVorauszahlung, a.bank, 80_000),
    satz(a.sondervorauszahlung, a.bank, 10_000),
  ];
}

/** Die Umbuchung der Kanzlei zum 31.12.: jedes Steuerkonto und jede Vorauszahlung auf „Umsatzsteuer laufendes Jahr“ */
function umbuchung(kr: Kontenrahmen): JournalZeile[][] {
  const a = ACCOUNTS[kr];
  const laufend = LAUFEND[kr];
  return [
    satz(a.ust[1900], laufend, 190_000),
    satz(laufend, a.vorsteuer[1900], 95_000),
    satz(laufend, a.vorsteuer[700], 3_500),
    satz(a.ustRc, laufend, 19_000),
    satz(laufend, a.vorsteuerRc, 19_000),
    satz(laufend, a.ustVorauszahlung, 80_000),
    satz(laufend, a.sondervorauszahlung, 10_000),
  ];
}

describe.each(KONTENRAHMEN)("Verrechnungskonten der Umsatzsteuer (%s)", (kr) => {
  const a = ACCOUNTS[kr];
  const laufend = LAUFEND[kr];

  it("erkennt Forderungen und Verbindlichkeiten aus Umsatzsteuer-Vorauszahlungen und ihre Zahlung", () => {
    const [ausVorauszahlungen, verbindlichkeit] = kr === "SKR03" ? ["1545", "1797"] : ["1420", "3860"];
    const weitere = [ausVorauszahlungen, ...FORDERUNGEN_VORJAHRE[kr], verbindlichkeit];
    const steuer = STEUER_KONTEN[kr];
    expect(ustVerrechnungskonten(kr)).toEqual([a.ustVorauszahlung, a.sondervorauszahlung, laufend, steuer.ustVorjahr, steuer.ustFruehereJahre, ...weitere]);
    const bisher = kr === "SKR03" ? ["1780", "1781", "1789", "1790", "1791"] : ["3820", "3830", "3840", "3841", "3845"];
    expect(ustVerrechnungskonten(kr)).toEqual([...bisher, ...weitere]);
    for (const konto of weitere) {
      expect(istUstVerrechnung(kr, satz(konto, laufend, 500)), konto).toBe(true);
      expect(euerAusZeilen(kr, satz(konto, a.bank, 500)).zeilen).toEqual({ gezahlteUst: 500 });
      expect(euerAusZeilen(kr, satz(a.bank, konto, 700)).zeilen).toEqual({ erstatteteUst: 700 });
      expect(datevFormelKonto(kr, konto)).toBe(true);
    }
    const nachbar = kr === "SKR03" ? "1547" : "3861";
    expect(istUstVerrechnung(kr, satz(nachbar, laufend, 500))).toBe(false);
    expect(euerZuordnung(kr, nachbar)).toBeNull();
  });

  it("Umbuchung von Steuerkonten und Vorauszahlungen auf das laufende Jahr, einzeln und als Sammelbuchung", () => {
    for (const buchung of umbuchung(kr)) expect(istUstVerrechnung(kr, buchung)).toBe(true);
    expect(istUstVerrechnung(kr, umbuchung(kr).flat())).toBe(true);
    // Im Folgejahr auf das Vorjahr
    expect(istUstVerrechnung(kr, satz(laufend, STEUER_KONTEN[kr].ustVorjahr, 1_000))).toBe(true);
  });

  it("nur Vorauszahlung gegen Vorjahre ist eine Aufrechnung, auch bei mehreren Zeilen (#2948)", () => {
    const { ustVorjahr, ustFruehereJahre } = STEUER_KONTEN[kr];
    const vorjahre = [zeile(ustVorjahr, 0, 7_000), zeile(ustFruehereJahre, 0, 4_000)];
    expect(istUstAufrechnung(kr, [zeile(a.ustVorauszahlung, 11_000, 0), ...vorjahre])).toBe(true);
    expect(istUstAufrechnung(kr, satz(ustVorjahr, ustFruehereJahre, 4_000))).toBe(false);
    for (const konto of FORDERUNGEN_VORJAHRE[kr]) expect(istUstAufrechnung(kr, satz(a.ustVorauszahlung, konto, 500)), konto).toBe(true);
    // Im Sammelabschluss steht zusätzlich „Umsatzsteuer laufendes Jahr“.
    const abschluss = [zeile(laufend, 13_000, 0), zeile(a.ustVorauszahlung, 0, 2_000), ...vorjahre];
    expect(istUstAufrechnung(kr, abschluss)).toBe(false);
  });

  it("Zahlungen und Korrekturen gegen die Bank sind keine Verrechnung", () => {
    expect(istUstVerrechnung(kr, satz(a.ustVorauszahlung, a.bank, 80_000))).toBe(false);
    expect(istUstVerrechnung(kr, satz(laufend, a.bank, 1_000))).toBe(false);
    expect(istUstVerrechnung(kr, satz(a.ust[1900], a.bank, 1_900))).toBe(false);
  });

  it("Umbuchungen allein zwischen Steuerkonten berühren kein Verrechnungskonto", () => {
    expect(istUstVerrechnung(kr, satz(a.ustNichtFaellig[1900], a.ust[1900], 1_900))).toBe(false);
    expect(istUstVerrechnung(kr, satz(a.vorsteuer[1900], a.vorsteuerNochNichtAbziehbar, 1_900))).toBe(false);
    expect(istUstVerrechnung(kr, satz(a.ustRcNochNichtEntstanden, a.ustRc, 1_900))).toBe(false);
  });
});

describe.each(KONTENRAHMEN)("Kennzahlen mit der Umbuchung im Abschluss (%s)", (kr) => {
  const a = ACCOUNTS[kr];

  for (const versteuerung of ["soll", "ist"] as const) {
    it(`${versteuerung}: die Umbuchung auf das laufende Jahr ändert keine Kennzahl`, () => {
      const ohne = kennzahlenAusJournal(kr, versteuerung, jahr(kr));
      expect(ohneNull(ohne)).toEqual({ kz81: 1_000_000, tax81: 190_000, kz66: 98_500, kz46: 100_000, kz47: 19_000, kz67: 19_000 });
      expect(kennzahlenAusJournal(kr, versteuerung, [...jahr(kr), ...umbuchung(kr)])).toEqual(ohne);
      expect(kennzahlenAusJournal(kr, versteuerung, [...jahr(kr), umbuchung(kr).flat()])).toEqual(ohne);
    });
  }

  it.each(["soll", "ist"] as const)("%s: Vorsteuer auf Forderungen der Vorjahre umgebucht: keine Kennzahl, keine Meldung der Verprobung", (versteuerung) => {
    for (const konto of FORDERUNGEN_VORJAHRE[kr]) {
      const buchung = satz(konto, a.vorsteuer[1900], 500);
      expect(ohneNull(kennzahlenAusJournal(kr, versteuerung, [buchung])), konto).toEqual({});
      expect(verprobeBuchung(kr, versteuerung, buchung), konto).toEqual([]);
    }
  });

  it("Buchung mit Bemessungsgrundlage auf der Umsatzsteuer zählt wie bisher", () => {
    const buchung = [zeile(a.bank, 11_900, 0), { ...zeile(a.ust[1900], 0, 1_900), basis: 10_000 }, { ...zeile(a.erloese[1900], 0, 10_000), basis: 10_000 }];
    expect(ohneNull(kennzahlenAusJournal(kr, "soll", [buchung]))).toEqual({ kz81: 10_000, tax81: 1_900 });
  });

  it("Korrektur „Umsatzsteuer an Bank“ zählt wie bisher", () => {
    expect(ohneNull(kennzahlenAusJournal(kr, "soll", [satz(a.ust[1900], a.bank, 1_900)]))).toEqual({ tax81: -1_900 });
  });

  it("Haben-eigene Umbuchungen (#2181, #786) zählen wie bisher", () => {
    const umbuchung13b = steuer13bUmbuchung({ base: 100_000, tax: 19_000, abziehbar: 19_000 }, kr);
    expect(ohneNull(kennzahlenAusJournal(kr, "soll", [umbuchung13b]))).toEqual({ kz46: 100_000, kz47: 19_000, kz67: 19_000 });
    const gutschrift = { net: -10_000, tax: -1_900, gross: -11_900, taxes: [{ rate: 1900 as const, base: -10_000, tax: -1_900 }] };
    const ausgleich = vorsteuerAusgleichPosting(settlementTaxShares(gutschrift, 0, [], 11_900), kr);
    expect(ohneNull(kennzahlenAusJournal(kr, "soll", [ausgleich]))).toEqual({ kz66: -1_900 });
  });
});

/** Gewinn nach der DATEV-Formel aus einer Buchung: negativer Saldo der Formelkonten, also Haben − Soll */
const formelGewinn = (kr: Kontenrahmen, zeilen: JournalZeile[]) =>
  zeilen.filter((z) => datevFormelKonto(kr, z.account)).reduce((s, z) => s + z.credit - z.debit, 0);

describe.each(KONTENRAHMEN)("Abgleich mit der Umbuchung im Abschluss (%s)", (kr) => {
  const a = ACCOUNTS[kr];
  const laufend = LAUFEND[kr];

  for (const versteuerung of ["soll", "ist"] as const)
    it(`${versteuerung}: die Verprobung meldet an der Umbuchung nichts`, () => {
      for (const buchung of umbuchung(kr)) expect(verprobeBuchung(kr, versteuerung, buchung)).toEqual([]);
      expect(verprobeBuchung(kr, versteuerung, umbuchung(kr).flat())).toEqual([]);
    });

  it("die DATEV-Formel zählt alle Verrechnungskonten, die Umbuchung ändert ihren Gewinn nicht", () => {
    for (const konto of ustVerrechnungskonten(kr)) expect(datevFormelKonto(kr, konto)).toBe(true);
    for (const buchung of umbuchung(kr)) expect(formelGewinn(kr, buchung)).toBe(0);
  });

  it("eine Zahlung über das laufende Jahr ist gezahlte bzw. erstattete Umsatzsteuer, in der EÜR wie in der DATEV-Formel", () => {
    expect(euerZuordnung(kr, laufend)).toBe("ustZahlung");
    const zahlung = satz(laufend, a.bank, 6_400);
    expect(euerAusZeilen(kr, zahlung, "sonst", leereEuerAusJournal(), false).zeilen).toEqual({ gezahlteUst: 6_400 });
    expect(formelGewinn(kr, zahlung)).toBe(-6_400);
    const erstattung = satz(a.bank, laufend, 1_500);
    expect(euerAusZeilen(kr, erstattung, "sonst", leereEuerAusJournal(), false).zeilen).toEqual({ erstatteteUst: 1_500 });
    expect(formelGewinn(kr, erstattung)).toBe(1_500);
  });
});

/**
 * Weitere Steuerkonten im DATEV-Kontenrahmen 2026 (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175), unabhängig von ACCOUNTS
 * nachgeschlagen: Umsatzsteuer 7 %, Erwerbsteuer und Vorsteuer aus dem Erwerb 19 %, Einfuhrumsatzsteuer (Review #2647),
 * § 13b ohne Satz, auf den DATEV die Leistungen zu 7 % bucht: SKR03 1578 „Abziehbare Vorsteuer nach § 13b UStG“ und 1785
 * „Umsatzsteuer nach § 13b UStG“, SKR04 1408 und 3835 (Review #2786)
 */
const WEITERE = {
  SKR03: { erloese7: "8300", ust7: "1771", wareneingang: "3200", ustIge19: "1774", vorsteuerIge19: "1574", eust: "1588", vorsteuer13b: "1578", ust13b: "1785" },
  SKR04: { erloese7: "4300", ust7: "3801", wareneingang: "5200", ustIge19: "3804", vorsteuerIge19: "1404", eust: "1433", vorsteuer13b: "1408", ust13b: "3835" },
} as const;

describe.each(KONTENRAHMEN)("Umbuchung weiterer Steuerkonten auf das laufende Jahr (%s)", (kr) => {
  const a = ACCOUNTS[kr];
  const w = WEITERE[kr];
  const laufend = LAUFEND[kr];
  // Verkauf zu 7 % und Erwerb von Waren aus der EU zu 19 %, beides über die Bank
  const weiteresJahr: JournalZeile[][] = [
    [zeile(a.bank, 107_000, 0), zeile(w.erloese7, 0, 100_000, "USt7"), zeile(w.ust7, 0, 7_000, "USt7")],
    [
      zeile(w.wareneingang, 200_000, 0, "IGE19"),
      zeile(w.vorsteuerIge19, 38_000, 0, "VStIGE"),
      zeile(w.ustIge19, 0, 38_000, "IGE19"),
      zeile(a.bank, 0, 200_000),
    ],
  ];
  const weitereUmbuchung = [satz(w.ust7, laufend, 7_000), satz(w.ustIge19, laufend, 38_000), satz(laufend, w.vorsteuerIge19, 38_000)];

  for (const versteuerung of ["soll", "ist"] as const)
    it(`${versteuerung}: die Umbuchung von 7 %, Erwerbsteuer und Erwerbsvorsteuer ändert keine Kennzahl`, () => {
      const erwartet = { kz86: 100_000, tax86: 7_000, kz89: 200_000, tax89: 38_000, kz61: 38_000 };
      expect(ohneNull(kennzahlenAusJournal(kr, versteuerung, weiteresJahr))).toEqual(erwartet);
      expect(ohneNull(kennzahlenAusJournal(kr, versteuerung, [...weiteresJahr, ...weitereUmbuchung]))).toEqual(erwartet);
    });

  it("die Umbuchung der Einfuhrumsatzsteuer auf das laufende Jahr ist eine Verrechnung", () => {
    expect(istUstVerrechnung(kr, satz(laufend, w.eust, 5_000))).toBe(true);
  });

  // Leistung nach § 13b zu 7 %, wie DATEV sie bucht: netto aus der Bank, Umsatz- und Vorsteuer gleich hoch ohne Satz
  const leistung13b = [zeile(EXPENSE_CATEGORIES.software[kr], 10_000, 0), zeile(a.bank, 0, 10_000), zeile(w.vorsteuer13b, 700, 0), zeile(w.ust13b, 0, 700)];

  it("die Umbuchung von § 13b ohne Satz auf das laufende Jahr ist eine Verrechnung", () => {
    expect(istUstVerrechnung(kr, satz(w.ust13b, laufend, 700))).toBe(true);
    expect(istUstVerrechnung(kr, satz(laufend, w.vorsteuer13b, 700))).toBe(true);
  });

  for (const versteuerung of ["soll", "ist"] as const)
    it(`${versteuerung}: eine Sammelbuchung mit § 13b ohne Satz ändert keine Kennzahl`, () => {
      const sammelbuchung = [...satz(w.ust7, laufend, 7_000), ...satz(w.ust13b, laufend, 700), ...satz(laufend, w.vorsteuer13b, 700)];
      const erwartet = { kz86: 100_000, tax86: 7_000, kz89: 200_000, tax89: 38_000, kz61: 38_000, kz47: 700, kz67: 700 };
      expect(ohneNull(kennzahlenAusJournal(kr, versteuerung, [...weiteresJahr, leistung13b]))).toEqual(erwartet);
      expect(ohneNull(kennzahlenAusJournal(kr, versteuerung, [...weiteresJahr, leistung13b, sammelbuchung]))).toEqual(erwartet);
    });
});

/**
 * Steuerkonten im DATEV-Kontenrahmen 2026, die Haben selbst nicht bebucht, eine Kanzlei aber auf das laufende Jahr umbucht
 * (Review #2786, Befund des Maintainers): Umsatzsteuer ohne Satz, aus EU-Lieferungen, aus Erwerb ohne Vorsteuerabzug,
 * Nachsteuer (Kz 65), unrichtig ausgewiesene Steuer (Kz 69), Neufahrzeuge, Dreiecksgeschäft, OSS, im anderen EU-Land
 * steuerpflichtig, Umsatzsteuerlager, nicht fällig; Vorsteuer aus Dreiecksgeschäft, Neufahrzeugen, Umsatzsteuerlager,
 * § 15a und aufzuteilende Vorsteuer. SKR03 Art.-Nr. 11174 S. 8–11, SKR04 Art.-Nr. 11175 S. 4–5 und 13–14.
 */
const DATEV_STEUER = {
  SKR03: {
    ust: ["1728", "1760", "1762", "1764", "1767", "1768", "1769", "1770", "1777", "1778", "1779", "1782", "1783", "1784", "1794", "1798"],
    vorsteuer: ["1528", "1529", "1556", "1557", "1558", "1559", "1560", "1561", "1562", "1563", "1566", "1567", "1569", "1573", "1584", "1585"],
  },
  SKR04: {
    ust: ["3798", "3800", "3807", "3808", "3809", "3810", "3812", "3814", "3817", "3818", "3819", "3831", "3832", "3834", "3839", "3851"],
    vorsteuer: ["1376", "1377", "1396", "1397", "1398", "1399", "1410", "1411", "1412", "1413", "1416", "1417", "1419", "1431", "1432", "1436"],
  },
} as const;

/**
 * Benachbarte Konten ohne Steuer im selben Kontenrahmen: Gegenkonto Vorsteuer § 4 Abs. 3 EStG, durchlaufende Posten,
 * Steuerzahlungen an andere Länder, Interimskonten
 */
const KEINE_STEUER = { SKR03: ["1580", "1590", "1729", "1754", "1792"], SKR04: ["1370", "1480", "3799", "3854"] } as const;

describe.each(KONTENRAHMEN)("Umbuchung von DATEV-Steuerkonten, die Haben nicht bebucht (%s)", (kr) => {
  const a = ACCOUNTS[kr];
  const laufend = LAUFEND[kr];
  const { ust, vorsteuer } = DATEV_STEUER[kr];

  it("ist eine Verrechnung, einzeln und in der Sammelbuchung", () => {
    for (const konto of ust) expect(istUstVerrechnung(kr, satz(konto, laufend, 1_000)), konto).toBe(true);
    for (const konto of vorsteuer) expect(istUstVerrechnung(kr, satz(laufend, konto, 1_000)), konto).toBe(true);
    const sammelbuchung = [...umbuchung(kr).flat(), ...ust.flatMap((k) => satz(k, laufend, 1_000)), ...vorsteuer.flatMap((k) => satz(laufend, k, 1_000))];
    expect(istUstVerrechnung(kr, sammelbuchung)).toBe(true);
  });

  for (const versteuerung of ["soll", "ist"] as const)
    it(`${versteuerung}: die Sammelbuchung mit einem solchen Konto ändert keine Kennzahl`, () => {
      const ohne = kennzahlenAusJournal(kr, versteuerung, jahr(kr));
      const sammelbuchung = [...umbuchung(kr).flat(), ...satz(ust[0], laufend, 1_000)];
      expect(kennzahlenAusJournal(kr, versteuerung, [...jahr(kr), sammelbuchung])).toEqual(ohne);
    });

  it("die DATEV-Formel zählt sie, die Umbuchung ändert ihren Gewinn nicht", () => {
    for (const konto of [...ust, ...vorsteuer]) {
      expect(datevFormelKonto(kr, konto), konto).toBe(true);
      expect(formelGewinn(kr, satz(konto, laufend, 1_000)), konto).toBe(0);
    }
  });

  it("ordnet Zahlungen und Rückzahlungen auf inländischen Umsatzsteuerkonten der vereinnahmten Steuer zu", () => {
    const konten = kr === "SKR03" ? ["1760", "1762", "1764", "1770", "1777", "1778", "1798"] : ["3800", "3807", "3808", "3810", "3812", "3814", "3831"];
    for (const konto of konten) {
      expect(euerAusZeilen(kr, satz(a.bank, konto, 700), "importZahlung").zeilen, konto).toEqual({ vereinnahmteUst: 700 });
      expect(euerAusZeilen(kr, satz(konto, a.bank, 300), "importZahlung").zeilen, konto).toEqual({ vereinnahmteUst: -300 });
    }
  });

  it("ordnet nur bezahlte Nachsteuer und im anderen EU-Land geschuldete Umsatzsteuer dem Umsatz zu", () => {
    const nachsteuer = kr === "SKR03" ? "1782" : "3832";
    const ausland = kr === "SKR03" ? ["1728", "1767", "1768"] : ["3798", "3817", "3818"];
    expect(euerZuordnung(kr, nachsteuer)).toBeNull();
    expect(euerZuordnung(kr, nachsteuer, "importZahlung")).toBe("vereinnahmteUst");
    for (const konto of ausland) {
      expect(euerZuordnung(kr, konto), konto).toBeNull();
      expect(euerAusZeilen(kr, satz(a.bank, konto, 700), "importZahlung").zeilen, konto).toEqual({ einnahmenSteuerfrei: 700 });
      expect(euerAusZeilen(kr, satz(konto, a.bank, 300), "importZahlung").zeilen, konto).toEqual({ einnahmenSteuerfrei: -300 });
      expect(euerZuordnung(kr, konto, "importZahlung", true), konto).toBe("einnahmenKleinunternehmer");
    }
  });

  it("trennt Erstattung und Zahlung bei § 15a nach der Zahlungsrichtung", () => {
    const konten = kr === "SKR03" ? ["1528", "1529", "1556", "1557", "1558", "1559"] : ["1376", "1377", "1396", "1397", "1398", "1399"];
    for (const konto of konten) {
      expect(euerZuordnung(kr, konto), konto).toBeNull();
      expect(euerAusZeilen(kr, satz(a.bank, konto, 700), "importZahlung").zeilen, konto).toEqual({ erstatteteUst: 700 });
      expect(euerAusZeilen(kr, satz(konto, a.bank, 300), "importZahlung").zeilen, konto).toEqual({ gezahlteUst: 300 });
    }
  });

  it("Konten ohne Steuer daneben bleiben außen vor, auch gegen die Bank", () => {
    for (const konto of KEINE_STEUER[kr]) expect(istUstVerrechnung(kr, satz(konto, laufend, 1_000)), konto).toBe(false);
    for (const konto of KEINE_STEUER[kr]) expect(euerZuordnung(kr, konto, "importZahlung"), konto).toBeNull();
    for (const konto of ust) expect(istUstVerrechnung(kr, satz(konto, a.bank, 1_000)), konto).toBe(false);
  });
});
