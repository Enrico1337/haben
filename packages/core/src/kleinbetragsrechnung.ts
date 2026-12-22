import type { Cents } from "./money.ts";
import type { TaxTreatment } from "./treatment.ts";

/** Höchstbetrag einer Kleinbetragsrechnung, brutto (§ 33 UStDV) */
export const KLEINBETRAG_GRENZE: Cents = 25_000;

/**
 * Behandlungen, bei denen § 33 Satz 3 UStDV die Kleinbetragsrechnung ausschließt: innergemeinschaftliche Lieferung (§ 6a UStG)
 * und Leistungen, für die der Kunde die Steuer schuldet (§ 13b UStG). Fernverkäufe nach § 3c UStG kennt Haben nicht als Behandlung.
 * https://www.gesetze-im-internet.de/ustdv_1980/__33.html
 */
const OHNE_KLEINBETRAG: ReadonlySet<TaxTreatment> = new Set(["reverse_charge", "bauleistung_13b", "ig_lieferung"]);

/**
 * Ob ein Beleg als Kleinbetragsrechnung ohne Anschrift des Kunden auskommt (#3639): Gesamtbetrag bis einschließlich 250 € brutto
 * (§ 33 Satz 1 UStDV), auch für Kleinunternehmer (§ 34a Satz 2 UStDV: „Die §§ 33 und 34 bleiben unberührt.“). Storno und Korrektur
 * zählen mit ihrem eigenen Betrag ohne Vorzeichen: Das Storno trägt den Käufer der Rechnung, ohne die Ausnahme ließe sich eine
 * Kleinbetragsrechnung ohne Anschrift nicht stornieren.
 *
 * Bewusst enger als das Gesetz: nur ZUGFeRD (XRechnung verlangt PLZ und Ort, BR-DE-8 und BR-DE-9), nur in Euro (die Grenze ist ein
 * Eurobetrag) und nicht bei einer Schlussrechnung, deren Gesamtbetrag nach Abzug der Abschläge nicht der der Leistung ist.
 */
export function istKleinbetragsrechnung(beleg: {
  format: string;
  currency: string;
  gross: Cents;
  taxTreatment: TaxTreatment;
  variant?: string | null;
}): boolean {
  if (beleg.format !== "zugferd" || beleg.currency.trim().toUpperCase() !== "EUR" || beleg.variant === "schluss") return false;
  const betrag = Math.abs(beleg.gross);
  return betrag > 0 && betrag <= KLEINBETRAG_GRENZE && !OHNE_KLEINBETRAG.has(beleg.taxTreatment);
}
