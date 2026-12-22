import { describe, expect, it } from "vitest";
import { depreciationSchedule, type ScheduleAsset } from "./afa.ts";
import { anlagenspiegelZeile, EBILANZ_AUFFANG, ebilanzPosition } from "./ebilanz.ts";
import { GEWST_HINZURECHNUNG_KONTEN } from "./gewerbesteuer.ts";
import { postenForSaldo } from "./hgb.ts";
import { STEUER_KONTEN } from "./steuerzahlung.ts";
import { ustVerrechnungskonten } from "./ust-verrechnung.ts";

const PKW = "bs.ass.fixAss.tan.otherEquipm.passengerCars";
const GWG = "bs.ass.fixAss.tan.otherEquipm.gwg";

/** Buchwert am Jahresende aus der Zeile: brutto minus kumulierte AfA */
const buchwert = (z: NonNullable<ReturnType<typeof anlagenspiegelZeile>>) => z.akAnfang + z.zugaenge - z.abgaenge - (z.afaAnfang + z.afaJahr - z.afaAbgaenge);

describe.each([
  ["SKR03", "0320", "0480", "0485"],
  ["SKR04", "0520", "0670", "0675"],
] as const)("Anlagenspiegel %s", (kontenrahmen, kfz, gwg, sammelposten) => {
  const zeile = (asset: ScheduleAsset & { account: string }, year: number) => anlagenspiegelZeile(kontenrahmen, asset, depreciationSchedule(asset), year);
  // Pkw für 36.000 € im Juli 2025, sechs Jahre
  const pkw = { account: kfz, acquisitionDate: "2025-07-10", cost: 3_600_000, method: "linear" as const, usefulLifeMonths: 72 };

  it("Zugang im Anschaffungsjahr, danach Anfangsbestand, Buchwert wie im Plan", () => {
    const plan = depreciationSchedule(pkw);
    expect(zeile(pkw, 2024)).toBeNull();
    expect(zeile(pkw, 2025)).toEqual({ position: PKW, akAnfang: 0, zugaenge: 3_600_000, abgaenge: 0, afaAnfang: 0, afaJahr: 300_000, afaAbgaenge: 0 });
    const z2026 = zeile(pkw, 2026)!;
    expect(z2026).toEqual({ position: PKW, akAnfang: 3_600_000, zugaenge: 0, abgaenge: 0, afaAnfang: 300_000, afaJahr: 600_000, afaAbgaenge: 0 });
    expect(buchwert(z2026)).toBe(plan.find((r) => r.year === 2026)!.closing);
  });

  it("Erinnerungswert: nach der Nutzungsdauer 1 € Buchwert, beim Abgang gehen Kosten und AfA ab", () => {
    const memo = { ...pkw, memoValue: true };
    const z2032 = anlagenspiegelZeile(kontenrahmen, memo, depreciationSchedule(memo, 2032), 2032)!;
    expect(z2032).toMatchObject({ akAnfang: 3_600_000, afaAnfang: 3_599_900, afaJahr: 0 });
    expect(buchwert(z2032)).toBe(100);
    const verkauft = { ...memo, disposalDate: "2033-02-01" };
    const z2033 = anlagenspiegelZeile(kontenrahmen, verkauft, depreciationSchedule(verkauft), 2033)!;
    expect(z2033).toMatchObject({ abgaenge: 3_600_000, afaAbgaenge: 3_599_900 });
    expect(buchwert(z2033)).toBe(0);
  });

  it("Abgang: Anschaffungskosten und kumulierte AfA gehen ab, Buchwert 0", () => {
    const verkauft = { ...pkw, disposalDate: "2027-03-31" };
    const z = zeile(verkauft, 2027)!;
    expect(z).toMatchObject({ akAnfang: 3_600_000, abgaenge: 3_600_000, afaAnfang: 900_000, afaJahr: 150_000, afaAbgaenge: 1_050_000 });
    expect(buchwert(z)).toBe(0);
    expect(zeile(verkauft, 2028)).toBeNull();
  });

  it("Voll abgeschrieben, noch im Bestand: bleibt mit Buchwert 0", () => {
    const z = zeile(pkw, 2032)!;
    expect(z).toMatchObject({ akAnfang: 3_600_000, afaAnfang: 3_600_000, afaJahr: 0 });
    expect(buchwert(z)).toBe(0);
  });

  it("Übernahme mit Buchwert: Anschaffungskosten und AfA vor der Übernahme", () => {
    const alt = { ...pkw, opening: { date: "2026-01-01", bookValue: 2_700_000 } };
    const z = zeile(alt, 2026)!;
    expect(z).toMatchObject({ akAnfang: 3_600_000, zugaenge: 0, afaAnfang: 900_000 });
    expect(buchwert(z)).toBe(depreciationSchedule(alt).find((r) => r.year === 2026)!.closing);
    expect(zeile(alt, 2025)).toBeNull();
  });

  it("GWG: Zugang und Abgang im selben Jahr; Sammelposten scheidet nach fünf Jahren aus", () => {
    const laptop = { account: gwg, acquisitionDate: "2026-05-02", cost: 70_000, method: "gwg" as const, usefulLifeMonths: null };
    expect(zeile(laptop, 2026)).toEqual({ position: GWG, akAnfang: 0, zugaenge: 70_000, abgaenge: 70_000, afaAnfang: 0, afaJahr: 70_000, afaAbgaenge: 70_000 });
    expect(zeile(laptop, 2027)).toBeNull();
    const pool = { account: sammelposten, acquisitionDate: "2026-05-02", cost: 90_000, method: "sammelposten" as const, usefulLifeMonths: null };
    expect(buchwert(zeile(pool, 2028)!)).toBe(36_000);
    expect(zeile(pool, 2030)).toMatchObject({ abgaenge: 90_000, afaAbgaenge: 90_000, afaJahr: 18_000 });
    expect(zeile(pool, 2031)).toBeNull();
  });
});

describe("ebilanzPosition", () => {
  it.each([
    ["SKR03", "1200", -1, "bs.eqLiab.liab.bank.other"],
    ["SKR04", "1800", 1, "bs.ass.currAss.cashEquiv.bank"],
    ["SKR04", "6300", 1, "is.netIncome.regular.operatingTC.otherCost.miscellaneous"],
    // Ohne feste Position: Auffangposition des DATEV-Postens
    ["SKR04", "6450", 1, "is.netIncome.regular.operatingTC.otherCost.misc"],
    ["SKR03", "4100", 1, "is.netIncome.regular.operatingTC.staff.misc"],
    // Wareneinkauf (Handelsware): bezogene Waren
    ["SKR03", "3200", 1, "is.netIncome.regular.operatingTC.grossTradingProfit.materialServices.material.purchased.unknownVAT"],
    ["SKR04", "5200", 1, "is.netIncome.regular.operatingTC.grossTradingProfit.materialServices.material.purchased.unknownVAT"],
    // Zwischenkonto einer Gutschrift „erstattet bereits Bezahltes“ (#786): sonstige Vermögensgegenstände aus
    // Umsatzsteuer, im Haben (Berichtigung noch nicht gezogen) Verbindlichkeiten aus Umsatzsteuer – nie eine Erfolgszeile
    ["SKR03", "1548", 1_900, "bs.ass.currAss.receiv.other.vat"],
    ["SKR03", "1548", -1_900, "bs.eqLiab.liab.other.theroffTax.vat"],
    ["SKR04", "1434", 1_900, "bs.ass.currAss.receiv.other.vat"],
    ["SKR04", "1434", -1_900, "bs.eqLiab.liab.other.theroffTax.vat"],
    // Geparkte Umsatzsteuer nach § 13b (#2181, „Umsatzsteuer in Folgeperiode fällig“): Verbindlichkeit aus Umsatzsteuer
    ["SKR03", "1725", -1_900, "bs.eqLiab.liab.other.theroffTax.vat"],
    ["SKR04", "3865", -1_900, "bs.eqLiab.liab.other.theroffTax.vat"],
    // „Umsatzsteuer laufendes Jahr“ aus dem Abschluss einer Kanzlei (#2949): im DATEV-Kontenrahmen 2026 derselbe Posten wie die
    // Umsatzsteuer Vorjahr; Taxonomie „Umsatzsteuerforderungen“ bzw. „Umsatzsteuerverbindlichkeiten“, nicht die Auffangposition
    ["SKR03", "1789", 1_900, "bs.ass.currAss.receiv.other.vat"],
    ["SKR03", "1789", -1_900, "bs.eqLiab.liab.other.theroffTax.vat"],
    ["SKR04", "3840", 1_900, "bs.ass.currAss.receiv.other.vat"],
    ["SKR04", "3840", -1_900, "bs.eqLiab.liab.other.theroffTax.vat"],
    // Forderungen und Verbindlichkeiten aus Vorauszahlungen führt der Kontenrahmen nur auf einer Seite der Bilanz
    ["SKR03", "1545", -1_900, "bs.ass.currAss.receiv.other.vat"],
    ["SKR04", "1420", -1_900, "bs.ass.currAss.receiv.other.vat"],
    ["SKR03", "1797", 1_900, "bs.eqLiab.liab.other.theroffTax.vat"],
    ["SKR04", "3860", 1_900, "bs.eqLiab.liab.other.theroffTax.vat"],
    // Erlöse zu 0 % nach § 12 Abs. 3 UStG (#3407): eigene Position der Taxonomie, die Erlöse ohne Kennzahl bleiben „unknownVAT“
    ["SKR03", "8290", -1_000, "is.netIncome.regular.operatingTC.grossTradingProfit.totalOutput.netSales.grossSales.0VATrateUStG12_3"],
    ["SKR04", "4290", -1_000, "is.netIncome.regular.operatingTC.grossTradingProfit.totalOutput.netSales.grossSales.0VATrateUStG12_3"],
    ["SKR03", "8200", -1_000, "is.netIncome.regular.operatingTC.grossTradingProfit.totalOutput.netSales.grossSales.unknownVAT"],
    // Bauleistung, für die der Kunde die Steuer schuldet (#1934): eigene Position der Taxonomie
    ["SKR03", "8337", -1_000, "is.netIncome.regular.operatingTC.grossTradingProfit.totalOutput.netSales.grossSales.UStG13b"],
    ["SKR04", "4337", -1_000, "is.netIncome.regular.operatingTC.grossTradingProfit.totalOutput.netSales.grossSales.UStG13b"],
    // An Lieferanten gezahlte Mahngebühren und Verzugszinsen (#610): Sonstiger Aufwand bzw. regelmäßige Zinsaufwendungen
    ["SKR03", "4900", 300, "is.netIncome.regular.operatingTC.otherCost.miscellaneous"],
    ["SKR04", "6300", 300, "is.netIncome.regular.operatingTC.otherCost.miscellaneous"],
    ["SKR03", "2110", 1_875, "is.netIncome.regular.fin.netInterest.expenses.regularInterest.other"],
    ["SKR04", "7310", 1_875, "is.netIncome.regular.fin.netInterest.expenses.regularInterest.other"],
    // Anlagevermögen ohne Anlagenspiegel und Steuern ohne Art: keine
    ["SKR04", "0010", 1, null],
    ["SKR04", "7640", 1, null],
    // Nicht steuerbare Einnahme (#1131): Mussfeld „insuranceRefunds“ der Taxonomie, nicht die Auffangposition; das Konto
    // trennt den Sachverhalt schon in der Buchführung (BMF-Schreiben vom 28.09.2011, Rz. 19)
    ["SKR03", "2742", -1_250, "is.netIncome.regular.operatingTC.otherOpRevenue.insuranceRefunds"],
    ["SKR04", "4970", -1_250, "is.netIncome.regular.operatingTC.otherOpRevenue.insuranceRefunds"],
    ["SKR04", "4970", 420, "is.netIncome.regular.operatingTC.otherOpRevenue.insuranceRefunds"],
    // Karten-Cashback (#2374): DATEV „Sonstige betriebliche Erträge“ (SKR03 8603, SKR04 4830) auf „übrige sonstige
    // betriebliche Erträge“, nicht auf der Auffangposition „nicht zuordenbar“ (BMF-Schreiben vom 28.09.2011, Rz. 19)
    ["SKR03", "8603", -25, "is.netIncome.regular.operatingTC.otherOpRevenue.miscellaneous"],
    ["SKR03", "8603", 25, "is.netIncome.regular.operatingTC.otherOpRevenue.miscellaneous"],
    ["SKR04", "4830", -25, "is.netIncome.regular.operatingTC.otherOpRevenue.miscellaneous"],
    ["SKR04", "4830", 25, "is.netIncome.regular.operatingTC.otherOpRevenue.miscellaneous"],
    // Gesetzliche Rücklage der UG (§ 5a Abs. 3 GmbHG, § 266 Abs. 3 A. III. 1. HGB; DATEV-Kontenrahmen 2026: SKR03 S. 3,
    // SKR04 S. 10, unter „Gewinnrücklagen“): eigene Position, keine Auffangposition im Eigenkapital
    ["SKR03", "0846", -25_000, "bs.eqLiab.equity.revenueRes.legal"],
    ["SKR04", "2930", -25_000, "bs.eqLiab.equity.revenueRes.legal"],
    ["SKR03", "2493", 25_000, "is.netIncome.incomeSharing.gain.silentTypical"],
    ["SKR03", "2493", -25_000, "is.netIncome.incomeSharing.loss.typPart"],
    ["SKR04", "7399", 25_000, "is.netIncome.incomeSharing.gain.silentTypical"],
    ["SKR04", "7399", -25_000, "is.netIncome.incomeSharing.loss.typPart"],
  ] as const)("%s %s Saldo %i → %s", (kontenrahmen, account, saldo, position) => {
    expect(ebilanzPosition(kontenrahmen, account, saldo)).toBe(position);
  });
});

describe("ebilanzPosition: Verrechnung der Umsatzsteuer mit dem Finanzamt (#2949)", () => {
  it.each(["SKR03", "SKR04"] as const)("%s: jedes Konto wie die Umsatzsteuer Vorjahr, keins auf einer Auffangposition", (kontenrahmen) => {
    const vorjahr = STEUER_KONTEN[kontenrahmen].ustVorjahr;
    const auffang = new Set(Object.values(EBILANZ_AUFFANG));
    for (const konto of ustVerrechnungskonten(kontenrahmen)) {
      for (const saldo of [100, -100]) {
        const position = ebilanzPosition(kontenrahmen, konto, saldo);
        expect(auffang.has(position), `${konto} ${saldo}`).toBe(false);
        // Gleicher Bilanzposten, gleiche Position
        if (postenForSaldo(kontenrahmen, konto, saldo) === postenForSaldo(kontenrahmen, vorjahr, saldo))
          expect(position, `${konto} ${saldo}`).toBe(ebilanzPosition(kontenrahmen, vorjahr, saldo));
      }
    }
  });
});

/*
 * Miete, Pacht, Leasing und Zinsen der Gewerbesteuer-Hinzurechnung (#1327): Positionen der Taxonomie 6.9 und 6.10 statt
 * Auffangposition. Kfz-Leasing ist Leasing beweglicher Wirtschaftsgüter, nicht Fuhrpark (label-guidance-de: Fuhrpark
 * „ohne Abschreibungen, Zinsen und Leasingkosten“, Leasing beweglich „Inkl. Aufwendungen für Kfz-Leasing“).
 */
describe("ebilanzPosition: häusliches Arbeitszimmer (#2391)", () => {
  const OC = "is.netIncome.regular.operatingTC.otherCost";

  // Die Jahrespauschale hat keinen Vermieter, und bei Eigentum sind die ersetzten Aufwendungen AfA und Schuldzinsen.
  // leaseFix.other behauptete "Miete an Dritte"; DATEV ordnet 4287 und 4280 otherOrdinary zu.
  it.each([
    ["SKR03", "4288"],
    ["SKR04", "6348"],
  ] as const)("%s: das Konto der Kategorie liegt bei otherOrdinary, nicht bei der Miete", (kontenrahmen, konto) => {
    expect(ebilanzPosition(kontenrahmen, konto, -126_000)).toBe(`${OC}.otherOrdinary`);
  });

  it("die Position ist ein Blatt im Teilbaum der sonstigen Aufwendungen", () => {
    const position = ebilanzPosition("SKR03", "4288", -126_000)!;
    expect(position.startsWith(`${OC}.`)).toBe(true);
    expect(position).not.toContain("leaseFix");
    expect(position).not.toContain("misc");
  });
});

describe("ebilanzPosition: Miete, Pacht, Leasing und Zinsen", () => {
  const OC = "is.netIncome.regular.operatingTC.otherCost";
  const LEASING_BEWEGLICH = `${OC}.leasingAll.moveable.other`;
  const MIETE_BEWEGLICH = `${OC}.leaseMoveable.other`;
  const LEASING_UNBEWEGLICH = `${OC}.leasingAll.immovable.other`;
  const MIETE_UNBEWEGLICH = `${OC}.leaseFix.other`;
  const ZINSEN = "is.netIncome.regular.fin.netInterest.expenses.regularInterest.other";
  const RENTEN = "is.netIncome.regular.fin.netInterest.expenses.annuities";
  const FIN = "is.netIncome.regular.fin.netInterest.expenses";

  it.each([
    ["SKR03", ["4570", "4575", "4810", "4965"], LEASING_BEWEGLICH],
    ["SKR04", ["6498", "6560", "6565", "6840"], LEASING_BEWEGLICH],
    ["SKR03", ["4960", "4961", "4963"], MIETE_BEWEGLICH],
    ["SKR04", ["6835", "6836", "6838"], MIETE_BEWEGLICH],
    ["SKR03", ["4215"], LEASING_UNBEWEGLICH],
    ["SKR04", ["6316"], LEASING_UNBEWEGLICH],
    ["SKR03", ["4211", "4220", "4550"], MIETE_UNBEWEGLICH],
    ["SKR04", ["6315", "6317", "6550"], MIETE_UNBEWEGLICH],
    ["SKR03", ["2107"], `${FIN}.regularInterest.AO233a.deductible`],
    ["SKR04", ["7305"], `${FIN}.regularInterest.AO233a.deductible`],
    ["SKR03", ["2111"], `${FIN}.regularInterest.AO234to237.deductible`],
    ["SKR04", ["7311"], `${FIN}.regularInterest.AO234to237.deductible`],
    ["SKR03", ["2123", "2124"], `${FIN}.amortDiscount`],
    ["SKR04", ["7323", "7324"], `${FIN}.amortDiscount`],
    ["SKR03", ["2100", "2109", "2118", "2119", "2125", "2129"], ZINSEN],
    ["SKR04", ["7300", "7309", "7318", "7319", "7325", "7329"], ZINSEN],
    ["SKR03", ["2127"], RENTEN],
    ["SKR04", ["7327"], RENTEN],
  ] as const)("%s %j → %s", (kontenrahmen, konten, position) => {
    for (const account of konten) expect(ebilanzPosition(kontenrahmen, account, 100_00), account).toBe(position);
  });

  // Fremdleistungen für Miete, Pacht und Lizenzen bei den bezogenen Leistungen wie die Kategorie Fremdleistungen (3100/5900)
  it.each([
    ["SKR03", ["3100", "3170", "3175", "3180"]],
    ["SKR04", ["5900", "5970", "5975", "5980"]],
  ] as const)("%s %j → bezogene Leistungen", (kontenrahmen, konten) => {
    const position = "is.netIncome.regular.operatingTC.grossTradingProfit.materialServices.services.unknownVAT";
    for (const account of konten) expect(ebilanzPosition(kontenrahmen, account, 100_00), account).toBe(position);
  });

  // Zinsen und Miete an Gesellschafter auf den Positionen für Kapitalgesellschaften (label-guidance-de 6.9 und 6.10, #1346)
  it.each([
    ["SKR03", "2114", "2117", "4222", "4958"],
    ["SKR04", "7316", "7317", "6313", "6833"],
  ] as const)("%s: Zinsen und Miete an Gesellschafter", (kontenrahmen, darlehen, ueber25, unbeweglich, beweglich) => {
    const position = (account: string) => ebilanzPosition(kontenrahmen, account, 100_00);
    expect(position(darlehen)).toBe("is.netIncome.regular.fin.netInterest.expenses.regularInterest.PartnersLoans.other");
    expect(position(ueber25)).toBe("is.netIncome.regular.fin.netInterest.expenses.regularInterest.PartnersLoans.participationOver25pt");
    expect(position(unbeweglich)).toBe(`${OC}.leaseFix.shareholders`);
    expect(position(beweglich)).toBe(`${OC}.leaseMoveable.shareholders`);
  });

  it.each([
    ["SKR03", "4571", "4570"],
    ["SKR03", "2135", "2129"],
    ["SKR04", "6561", "6560"],
    ["SKR04", "6843", "6840"],
  ] as const)("%s: das Unterkonto %s der Hinzurechnung steht wie sein Standardkonto %s (#1348)", (kontenrahmen, unterkonto, standardkonto) => {
    expect(ebilanzPosition(kontenrahmen, unterkonto, 100_00)).toBe(ebilanzPosition(kontenrahmen, standardkonto, 100_00));
  });

  // Mit den Unterkonten bis zum nächsten Standardkonto (#1348)
  it.each(["SKR03", "SKR04"] as const)("%s: kein Konto der Hinzurechnung auf einer Auffangposition", (kontenrahmen) => {
    const auffang = new Set(Object.values(EBILANZ_AUFFANG));
    const konten = Object.values(GEWST_HINZURECHNUNG_KONTEN[kontenrahmen]).flat();
    expect(konten.filter((account) => auffang.has(ebilanzPosition(kontenrahmen, account, 100_00)))).toEqual([]);
  });
});
