import { einspruchsfrist } from "./einspruch.ts";
import { abgabefrist } from "./fristen.ts";
import { naechsterWerktag } from "./holidays.ts";
import { postenAus, type LiquiditaetsPosten, type Sicherheit } from "./liquiditaet.ts";
import { nachBankdatenBeginn } from "./liquiditaet-steuern.ts";
import type { Cents } from "./money.ts";
import { addMonthsAnchored } from "./recurring.ts";
import type { Bundesland } from "./steuernummer.ts";

/*
 * Nachzahlung oder Erstattung für ein abgeschlossenes Jahr in der Liquiditätsvorschau (#2538): die Abschlusszahlung der
 * Umsatzsteuer-Jahreserklärung und bei GmbH und UG Körperschaftsteuer mit Soli und Gewerbesteuer aus der Steuerberechnung
 * des Abschlusses, jeweils abzüglich dessen, was im Bankabgleich für das Jahr schon gezahlt ist (Vorauszahlungen,
 * Teilzahlungen). Einkommen- und Gewerbesteuer im Einzelunternehmen rechnet Haben nicht (#2739).
 *
 * Termine:
 * - Umsatzsteuer: einen Monat nach Eingang der Erklärung (§ 18 Abs. 4 Satz 1 UStG), fest, eine Erstattung erwartet, weil sie
 *   erst mit der Zustimmung des Finanzamts wirkt (§ 168 Satz 2 AO). Vor der Abgabe geschätzt: einen Monat nach heute,
 *   frühestens zur Abgabefrist.
 * - Körperschaftsteuer und Gewerbesteuer: einen Monat nach Bekanntgabe des Bescheids (§ 31 Abs. 1 KStG mit § 36 Abs. 4 EStG,
 *   § 20 Abs. 2 GewStG). Mit dem Körperschaftsteuerbescheid im ELSTER-Postfach steht der Termin, der Betrag bleibt Habens
 *   Rechnung: erwartet. Ohne Bescheid geschätzt: drei Monate nach der Abgabe, frühestens einen Monat nach heute; vor der
 *   Abgabe drei Monate nach heute, frühestens zur Abgabefrist. Den Bescheid der Gemeinde zur Gewerbesteuer kennt Haben nicht.
 * Ein Termin vor heute bleibt überfällig stehen, welche Sicherheit er auch hat, aber nur nach dem ersten Bankumsatz
 * (`nachBankdatenBeginn`).
 */

export type NachzahlungsArt = "ust" | "kst" | "gewst";

export interface NachzahlungJahr {
  art: NachzahlungsArt;
  jahr: number;
  /** Steuer des Jahres abzüglich Vorauszahlungssoll (Umsatzsteuer) bzw. ganze Steuer (KSt mit Soli, GewSt); negativ: Erstattung */
  steuer: Cents;
  /** Im Bankabgleich für das Jahr gezahlt, Erstattungen abgezogen */
  gezahlt: Cents;
  /** Tag des Eingangs der Erklärung (Senden oder Vermerk), null vor der Abgabe */
  abgabe: string | null;
  /** Datum des Körperschaftsteuerbescheids, null ohne */
  bescheid: string | null;
}

export interface NachzahlungRegeln {
  heute: string;
  bundesland: Bundesland | null;
  /** Tag des ersten Bankumsatzes der Konten im Bestand; null ohne Umsätze */
  bankdatenAb: string | null;
}

const TEXT: Record<NachzahlungsArt, string> = {
  ust: "Umsatzsteuer",
  kst: "Körperschaftsteuer und Soli",
  gewst: "Gewerbesteuer",
};

/** Monate später; gibt es den Tag nicht, das Monatsende (§ 188 Abs. 3 BGB) */
const monateSpaeter = (datum: string, monate: number) => addMonthsAnchored(datum, monate, Number(datum.slice(8, 10)));
const spaeter = (a: string, b: string) => (a > b ? a : b);

function termin(j: NachzahlungJahr, erstattung: boolean, r: NachzahlungRegeln): { datum: string; sicherheit: Sicherheit } {
  const werktag = (datum: string) => naechsterWerktag(datum, r.bundesland);
  if (j.art === "ust") {
    if (j.abgabe) return { datum: werktag(monateSpaeter(j.abgabe, 1)), sicherheit: erstattung ? "erwartet" : "fest" };
    return { datum: werktag(spaeter(abgabefrist(j.jahr, r.bundesland), monateSpaeter(r.heute, 1))), sicherheit: "geschaetzt" };
  }
  if (j.art === "kst" && j.bescheid) return { datum: einspruchsfrist(j.bescheid, r.bundesland).fristende, sicherheit: "erwartet" };
  if (j.abgabe) return { datum: werktag(spaeter(monateSpaeter(j.abgabe, 3), monateSpaeter(r.heute, 1))), sicherheit: "geschaetzt" };
  return { datum: werktag(spaeter(abgabefrist(j.jahr, r.bundesland), monateSpaeter(r.heute, 3))), sicherheit: "geschaetzt" };
}

/** Posten der noch offenen Nachzahlung (Ausgang) bzw. Erstattung (Eingang) eines Jahres; leer, wenn nichts offen ist */
export function nachzahlungPosten(j: NachzahlungJahr, r: NachzahlungRegeln): LiquiditaetsPosten[] {
  const offen = j.steuer - j.gezahlt;
  if (offen === 0) return [];
  const erstattung = offen < 0;
  const { datum, sicherheit } = termin(j, erstattung, r);
  if (datum < r.heute && !nachBankdatenBeginn(datum, r.bankdatenAb)) return [];
  const was =
    j.art === "ust"
      ? erstattung
        ? "Erstattung laut Jahreserklärung"
        : "Abschlusszahlung laut Jahreserklärung"
      : erstattung
        ? "Erstattung laut Steuerberechnung"
        : "Nachzahlung laut Steuerberechnung";
  return postenAus(-offen, { datum, text: `${TEXT[j.art]} ${j.jahr}, ${was}`, quelle: { art: "nachzahlung", id: `${j.art}-${j.jahr}` }, sicherheit });
}
