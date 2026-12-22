/*
 * Konten-Konstanten und Zuordnung der Ausgabenkategorien zur E-Bilanz (§ 5b EStG, HGB-Taxonomien 6.9
 * und 6.10, de-gaap-ci). Ausgelagert aus ebilanz.ts: Die Datei steht an der Grenze der Dateigröße.
 */
import type { Aufwandskategorie } from "./posting.ts";

export const IS = "is.netIncome.regular.operatingTC";
export const SALES = `${IS}.grossTradingProfit.totalOutput.netSales`;
export const GS = `${SALES}.grossSales`;
export const MAT = `${IS}.grossTradingProfit.materialServices`;
export const OC = `${IS}.otherCost`;

/** Position bei Soll-Saldo, Position bei Haben-Saldo; fehlt die zweite, gilt die erste mit negativem Wert */
export type EbilanzZiel = readonly [soll: string, haben?: string];

export const VAT_RECEIVABLE = "bs.ass.currAss.receiv.other.vat";
export const TAX_LIABILITY = "bs.eqLiab.liab.other.theroffTax.vat";
export const UMSATZSTEUER: EbilanzZiel = [VAT_RECEIVABLE, TAX_LIABILITY];
export const GESELLSCHAFTER: EbilanzZiel = ["bs.ass.currAss.receiv.other.shareholders", "bs.eqLiab.liab.shareholders.gmbh"];

/** Aufwand der Ausgabenkategorien; Anlagen (hardware, anlage) stehen bei den Anlagekonten */
export const KATEGORIEN: Record<Exclude<Aufwandskategorie, "hardware">, string> = {
  // DATEV „Aufwendungen für die zeitlich befristete Überlassung von Rechten (Lizenzen)“; der Empfänger kann im Ausland sitzen
  software: `${OC}.concessLicenses.nonallocable`,
  // DATEV 4806/6495 „Wartungskosten für Hard- und Software“
  edv: `${OC}.fixing`,
  // Erhaltungsaufwand für andere Anlagen und Betriebs- und Geschäftsausstattung (DATEV 4805/6470)
  reparatur: `${OC}.fixing`,
  // Miete für unbewegliche Wirtschaftsgüter an Dritte (DATEV 4210/6310); an Gesellschafter wäre leaseFix.shareholders
  miete: `${OC}.leaseFix.other`,
  // Häusliches Arbeitszimmer (#2391): sonstige betriebliche Aufwendungen, nicht leaseFix.other (Begründung im ADR).
  arbeitszimmer: `${OC}.otherOrdinary`,
  // Miete bzw. Mietleasing beweglicher Wirtschaftsgüter (DATEV 4960/6835, 4965/6840), wie in ebilanz-hinzurechnung.ts
  geraeteMiete: `${OC}.leaseMoveable.other`,
  geraeteLeasing: `${OC}.leasingAll.moveable.other`,
  telefon: `${OC}.communication`,
  internet: `${OC}.communication`,
  porto: `${OC}.communication`,
  buero: `${OC}.administration`,
  literatur: `${OC}.administration`,
  betriebsbedarf: `${OC}.miscellaneous`,
  // Die HGB-Taxonomie hat keine Position für Entsorgung; disposFixAss und disposCurrAss sind Abgänge von Vermögen (#3301)
  entsorgung: `${OC}.miscellaneous`,
  // Frachten / Verpackung (#2918): DATEV-E-Bilanz-Kontenrahmen SKR03 4700-4730, SKR04 6700-6740
  verpackung: `${OC}.freight`,
  ausgangsfrachten: `${OC}.freight`,
  fortbildung: `${OC}.training`,
  // Reisekosten Unternehmer: die Taxonomie kennt nur Reisekosten Arbeitnehmer
  fahrtkosten: `${OC}.miscellaneous`,
  uebernachtung: `${OC}.miscellaneous`,
  werbung: `${OC}.marketing`,
  // Gebucht wird der volle Betrag; den nicht abziehbaren Teil (§ 4 Abs. 5 Nr. 2 EStG) rechnet die Steuerberatung heraus
  bewirtung: `${OC}.limitedDeductible.entertainment.other`,
  // Bis 50 € je Empfänger und Jahr abziehbar (§ 4 Abs. 5 Nr. 1 EStG), so die Kategorie
  geschenke: `${OC}.limitedDeductible.gifts.deductible`,
  geschenkeNichtAbziehbar: `${OC}.limitedDeductible.gifts.nondeductible`, // wie 4635/6620 in ERTRAGSTEUERN (#2474)
  beratung: `${OC}.legalConsulting`,
  buchfuehrung: `${OC}.legalConsulting`,
  // Mit oder ohne Vorsteuer, je nach Beleg
  wareneinkauf: `${MAT}.material.purchased.unknownVAT`,
  // § 275 Abs. 2 Nr. 5a HGB (Material/Waren), nicht die Nr.-5-Auffangposition materialServices.misc (#3374)
  bezugsnebenkosten: `${MAT}.material.misc`,
  // Wie die Bezugsnebenkosten: Anschaffungsnebenkosten der Ware, Material/Waren statt Nr.-5-Auffangposition (#3601)
  zoelle: `${MAT}.material.misc`,
  fremdleistung: `${MAT}.services.unknownVAT`,
  geldverkehr: `${OC}.miscellaneous`,
  kfzBetrieb: `${OC}.vehicles`,
  kfzVersicherung: `${OC}.vehicles`,
  kfzReparatur: `${OC}.vehicles`,
  // Leasing, nicht Fuhrpark: die Taxonomie zählt Kfz-Leasing zum Leasing beweglicher Wirtschaftsgüter (ebilanz-hinzurechnung.ts)
  kfzLeasing: `${OC}.leasingAll.moveable.other`,
  kfzSonstige: `${OC}.vehicles`,
  kfzSteuer: "is.netIncome.otherTaxes.other",
  versicherung: `${OC}.insurance`,
  beitraege: `${OC}.insurance`,
  // Soziale Abgaben bzw. Altersversorgung der Arbeitnehmer (§ 275 Abs. 2 Nr. 6b HGB)
  berufsgenossenschaft: "is.netIncome.regular.operatingTC.staff.social.socExp.other",
  versorgungskassen: "is.netIncome.regular.operatingTC.staff.social.pensions.other",
  sonstiges: `${OC}.miscellaneous`,
};
