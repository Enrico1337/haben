import { roundHalfAwayFromZero, type BasisPoints, type Cents } from "./money.ts";
import { skontoOffer, type SkontoTerm } from "./skonto.ts";
import { abziehbareSteuer } from "./vorsteuerabzug.ts";

/*
 * Verbindlichkeit zum Skonto-Termin in der Liquiditätsvorschau (#2538, Schalter `skonto`): Läuft heute noch eine Stufe aus
 * der E-Rechnung (BT-20), zahlt man am letzten Tag ihrer Frist den Betrag ohne Skonto. Das Skonto mindert die Vorsteuer im
 * Monat der Ausbuchung (§ 17 Abs. 1 Satz 2 UStG), bei Ist und Soll gleich: Die Zahllast steigt um den Steueranteil des
 * Abzugs, so weit die Vorsteuer des Belegs abziehbar war.
 */

export interface SkontoBeleg {
  terms: SkontoTerm[];
  belegdatum: string;
  /** Offener Betrag, positiv */
  offen: Cents;
  /** Steuer und Brutto des Belegs: Der Abzug enthält Steuer im selben Verhältnis */
  tax: Cents;
  gross: Cents;
  /** Abziehbarer Anteil der Vorsteuer (10000 = voll), 0 ohne Vorsteuerabzug */
  vorsteuerAnteil: BasisPoints;
}

export interface SkontoTermin {
  /** Letzter Tag der Frist der höchsten laufenden Stufe */
  datum: string;
  prozent: BasisPoints;
  abzug: Cents;
  /** Vorsteuer, die das Skonto zurücknimmt, positiv */
  vorsteuer: Cents;
}

/** Termin und Abzug, wenn heute noch eine Stufe läuft; sonst null (die Fälligkeit bleibt) */
export function skontoTermin(beleg: SkontoBeleg, heute: string): SkontoTermin | null {
  const angebot = skontoOffer(beleg.terms, beleg.belegdatum, heute, beleg.offen);
  if (!angebot) return null;
  const steueranteil = beleg.gross === 0 ? 0 : roundHalfAwayFromZero((angebot.amount * beleg.tax) / beleg.gross);
  return { datum: angebot.until, prozent: angebot.term.percent, abzug: angebot.amount, vorsteuer: abziehbareSteuer(steueranteil, beleg.vorsteuerAnteil) };
}
