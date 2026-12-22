import { csvDecimal, toCsv, type Cents } from "./money.ts";
import { istBankSachkonto } from "./bank-sachkonto.ts";
import { istPersonenkonto } from "./personenkonten.ts";
import { ACCOUNTS, EXPENSE_CATEGORIES, type Kontenrahmen } from "./posting.ts";
import { ustVerrechnungskonten } from "./ust-verrechnung.ts";

/** Kontenklassen nach der ersten Ziffer der Kontonummer */
export const KONTENKLASSEN: Record<Kontenrahmen, Record<string, string>> = {
  SKR03: {
    "0": "Anlage- und Kapitalkonten",
    "1": "Finanz- und Privatkonten",
    "2": "Abgrenzungskonten",
    "3": "Wareneingangs- und Bestandskonten",
    "4": "Betriebliche Aufwendungen",
    "7": "Bestände an Erzeugnissen",
    "8": "Erlöskonten",
    "9": "Vortrags- und statistische Konten",
  },
  SKR04: {
    "0": "Anlagevermögen",
    "1": "Umlaufvermögen",
    "2": "Eigenkapital",
    "3": "Fremdkapital",
    "4": "Betriebliche Erträge",
    "5": "Betriebliche Aufwendungen (Material, Waren)",
    "6": "Betriebliche Aufwendungen",
    "7": "Weitere Erträge und Aufwendungen",
    "9": "Vortrags- und statistische Konten",
  },
};

export function kontenklasse(kontenrahmen: Kontenrahmen, account: string): string {
  return KONTENKLASSEN[kontenrahmen][account.charAt(0)] ?? "Sonstige Konten";
}

export type Kontoart = "ertrag" | "aufwand" | "bestand";

/**
 * Art eines Kontos nach Kontenklasse: Erlöse, Aufwand oder Bestand (Bank, Forderungen, Steuern,
 * Privat). Klassen mit gemischtem Inhalt (SKR03 2, SKR04 7) ordnet die Seite des Saldos zu. In SKR03 sind
 * 3970–3989 Bestände an Roh-, Hilfs- und Betriebsstoffen und Waren, also Bestandskonten; 3990 „Verrechnete Stoffkosten“
 * ist wieder Materialaufwand. Geprüft gegen die Bilanz- und GuV-Posten im DATEV-Kontenrahmen 2026 (Art.-Nr. 11174 und
 * 11175): Bilanzposten genau bei Bestandskonten, ausgenommen die Konten der Ergebnisverwendung (SKR03 2795–2868,
 * SKR04 7700–7751), die nach dem Jahresergebnis stehen. Personenkonten (fünfstellig, dort S. 36) sind Forderungen bzw.
 * Verbindlichkeiten je Kunde oder Lieferant, also Bestand, gleich mit welcher Ziffer sie beginnen.
 */
export function kontoart(kontenrahmen: Kontenrahmen, account: string, saldo = 0): Kontoart {
  if (istPersonenkonto(account)) return "bestand";
  const klasse = account.charAt(0);
  const gemischt = saldo < 0 ? "ertrag" : "aufwand";
  if (kontenrahmen === "SKR03") {
    if (klasse === "8") return "ertrag";
    if (klasse === "3" && Number(account) >= 3970 && Number(account) <= 3989) return "bestand";
    if (klasse === "3" || klasse === "4") return "aufwand";
    if (klasse === "2") return gemischt;
    return "bestand";
  }
  if (klasse === "4") return "ertrag";
  if (klasse === "5" || klasse === "6") return "aufwand";
  if (klasse === "7") return gemischt;
  return "bestand";
}

export interface SaldoAnzeige {
  /** Betrag aus Sicht des Kontos: Erlöse und Aufwand positiv, Bestände ohne Vorzeichen */
  betrag: Cents;
  /** Erläuterung für Bestandskonten, sonst leer */
  hinweis: "Guthaben" | "Schuld" | "";
}

/** Saldo so, wie man ihn ohne Buchhaltungswissen liest */
export function saldoAnzeige(kontenrahmen: Kontenrahmen, account: string, saldo: Cents): SaldoAnzeige {
  const art = kontoart(kontenrahmen, account, saldo);
  if (art === "ertrag") return { betrag: -saldo, hinweis: "" };
  if (art === "aufwand") return { betrag: saldo, hinweis: "" };
  return { betrag: Math.abs(saldo), hinweis: saldo > 0 ? "Guthaben" : saldo < 0 ? "Schuld" : "" };
}

export interface Kontenkennzahlen {
  /** Bankkonto laut Buchungen ab Jahresbeginn; in GmbH und UG mit Vortrag aus den Vorjahren */
  bank: Cents;
  forderungen: Cents;
  verbindlichkeiten: Cents;
  /** Fällige Umsatzsteuer abzüglich Vorsteuer und geleisteter Vorauszahlungen, auch nach der Umbuchung im Abschluss; negativ = Erstattung */
  umsatzsteuer: Cents;
  /** Erlöse und Aufwand im Zeitraum */
  ertraege: Cents;
  aufwand: Cents;
}

/**
 * Konten der Kachel „Umsatzsteuer“: fällige Umsatzsteuer, Vorsteuer und die Verrechnung mit dem Finanzamt. Ohne Saldenvortrag
 * (EÜR) davon nur die Vorauszahlungen: Eine Zahlung für das Vorjahr (SKR03 1790) stünde sonst ohne ihre Schuld da und sähe wie
 * eine Erstattung aus. Mit Vortrag tilgt sie die vorgetragene Schuld, auch wenn die auf „Umsatzsteuer laufendes Jahr“ steht (#2949).
 */
function umsatzsteuerKonten(kontenrahmen: Kontenrahmen, mitVortrag: boolean): ReadonlySet<string> {
  const a = ACCOUNTS[kontenrahmen];
  return new Set([
    ...Object.values(a.ust),
    ...Object.values(a.vorsteuer),
    a.ustRc,
    a.vorsteuerRc,
    ...Object.values(a.ustIge),
    ...Object.values(a.vorsteuerIge),
    // Entstandene Einfuhrumsatzsteuer (Kz 62) ist Vorsteuer wie die übrigen
    EXPENSE_CATEGORIES.einfuhrumsatzsteuer[kontenrahmen],
    ...(mitVortrag ? ustVerrechnungskonten(kontenrahmen) : [a.ustVorauszahlung, a.sondervorauszahlung]),
  ]);
}

/**
 * Kennzahlen für die Kacheln über der Saldenliste. `umgebuchteUst` ist in EÜR-Jahren die Zahllast, die der Abschluss auf
 * „Umsatzsteuer laufendes Jahr“ umgebucht hat; null bei Bilanzierung, dort zählt der Saldo des Kontos samt Vortrag.
 */
export function kontenkennzahlen(rows: SaldenZeile[], umgebuchteUst: Cents | null): Kontenkennzahlen {
  const mitVortrag = umgebuchteUst === null;
  const result: Kontenkennzahlen = { bank: 0, forderungen: 0, verbindlichkeiten: 0, umsatzsteuer: umgebuchteUst ?? 0, ertraege: 0, aufwand: 0 };
  const steuer = { SKR03: umsatzsteuerKonten("SKR03", mitVortrag), SKR04: umsatzsteuerKonten("SKR04", mitVortrag) };
  for (const r of rows) {
    const a = ACCOUNTS[r.kontenrahmen];
    // Alle Bank-Sachkonten zusammen (#1853)
    if (istBankSachkonto(r.kontenrahmen, r.account)) result.bank += r.saldo;
    else if (r.account === a.forderungen) result.forderungen += r.saldo;
    else if (r.account === a.verbindlichkeiten) result.verbindlichkeiten -= r.saldo;
    else if (steuer[r.kontenrahmen].has(r.account)) result.umsatzsteuer -= r.saldo;
    const art = kontoart(r.kontenrahmen, r.account, r.saldo);
    if (art === "ertrag") result.ertraege += r.haben - r.soll;
    if (art === "aufwand") result.aufwand += r.soll - r.haben;
  }
  return result;
}

/** Saldo mit Seite wie in der Buchhaltung üblich: 1.234,00 S oder 56,00 H */
export function saldoSeite(saldo: Cents): "S" | "H" | "" {
  return saldo > 0 ? "S" : saldo < 0 ? "H" : "";
}

export interface SaldenZeile {
  kontenrahmen: Kontenrahmen;
  account: string;
  name: string;
  /** Saldo vor dem Zeitraum: Vortrag und Bewegungen ab Jahresbeginn; positiv = Soll */
  eroeffnung: Cents;
  /** EB-Wert: Saldenvortrag aus den Vorjahren und Eröffnungsbuchungen (GmbH, UG), sonst 0 */
  vortrag: Cents;
  /** Bewegungen im Zeitraum */
  soll: Cents;
  haben: Cents;
  /** Bewegungen ab Jahresbeginn bis zum Ende des Zeitraums, ohne EB-Wert (Verkehrszahlen kumuliert) */
  sollJahr: Cents;
  habenJahr: Cents;
  /** eroeffnung + soll − haben */
  saldo: Cents;
}

export interface KontenblattZeile {
  date: string;
  description: string;
  /** Gegenkonten derselben Buchung */
  gegenkonten: string[];
  soll: Cents;
  haben: Cents;
  /** Laufender Saldo nach der Zeile */
  saldo: Cents;
}

/**
 * Saldenliste als CSV, zugleich Summen- und Saldenliste: Die ersten Spalten wie bisher, dahinter EB-Wert und die
 * Verkehrszahlen ab Jahresbeginn wie in der Summen- und Saldenliste der Steuerberatung.
 */
export function saldenlisteToCsv(rows: SaldenZeile[]): string {
  const mitSeite = (cents: Cents) => csvDecimal(Math.abs(cents)) + (cents ? ` ${saldoSeite(cents)}` : "");
  return toCsv([
    [
      "Konto",
      "Bezeichnung",
      "Kontenklasse",
      "Eröffnung (EUR)",
      "Soll (EUR)",
      "Haben (EUR)",
      "Saldo (EUR)",
      "S/H",
      "EB-Wert (EUR)",
      "Soll kumuliert (EUR)",
      "Haben kumuliert (EUR)",
    ],
    ...rows.map((r) => [
      r.account,
      r.name,
      kontenklasse(r.kontenrahmen, r.account),
      csvDecimal(Math.abs(r.eroeffnung)) + (r.eroeffnung ? ` ${saldoSeite(r.eroeffnung)}` : ""),
      r.soll,
      r.haben,
      Math.abs(r.saldo),
      saldoSeite(r.saldo),
      mitSeite(r.vortrag),
      r.sollJahr,
      r.habenJahr,
    ]),
  ]);
}

export function kontenblattToCsv(eroeffnung: Cents, rows: KontenblattZeile[]): string {
  return toCsv([
    ["Datum", "Buchungstext", "Gegenkonto", "Soll (EUR)", "Haben (EUR)", "Saldo (EUR)", "S/H"],
    ["", "Eröffnung", "", "", "", Math.abs(eroeffnung), saldoSeite(eroeffnung)],
    ...rows.map((r) => [r.date, r.description, r.gegenkonten.join(", "), r.soll || "", r.haben || "", Math.abs(r.saldo), saldoSeite(r.saldo)]),
  ]);
}
