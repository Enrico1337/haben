import { formatDecimal, type BasisPoints, type Cents } from "@haben/core";
import {
  type Basis,
  gefuellt,
  gesamtLautBeleg,
  neuePosition,
  type PositionState,
  restFehlt,
  restPosition,
  restSteuerAusgleich,
  restZumBeleg,
  saetzeDerPositionen,
  satzLautBeleg,
  type SteuerLautBeleg,
  wechsleBasis,
} from "./-beleg-positionen.ts";

/*
 * Steuer laut Beleg, die Haben selbst festhält (#1975): Beim Umschalten brutto ↔ netto bliebe die Steuer je Satz nicht immer
 * gleich (brutto rechnet sie aus Brutto minus Netto, netto aus dem Netto). Wo sie sich um Cents änderte, steht sie danach als
 * Steuer laut Beleg, damit das Umschalten keinen Betrag ändert. Ändert sich danach ein Betrag des Satzes oder fällt eine
 * Position weg, folgt sie wieder den Beträgen; eine eingetippte Steuer bleibt.
 */

/** Brutto ↔ netto: die umgeschalteten Positionen und die Steuer je Satz, die Haben dafür festhält */
export function basisWechseln(
  positionen: PositionState[],
  steuerLautBeleg: SteuerLautBeleg,
  von: Basis,
  nach: Basis,
): { positionen: PositionState[]; halten: SteuerLautBeleg } {
  const umgeschaltet = wechsleBasis(positionen, nach);
  const vorher = saetzeDerPositionen(positionen, steuerLautBeleg, von);
  const nachher = saetzeDerPositionen(umgeschaltet, steuerLautBeleg, nach);
  const halten = (vorher ?? []).filter((s) => !steuerLautBeleg[s.taxRate]?.trim() && nachher?.find((n) => n.taxRate === s.taxRate)?.tax !== s.tax);
  return { positionen: umgeschaltet, halten: Object.fromEntries(halten.map((s) => [s.taxRate, formatDecimal(s.tax)])) };
}

/** Die Steuer laut Beleg ohne die Sätze, deren festgehaltene Steuer wieder den Beträgen folgt */
export function ohneSaetze(steuerLautBeleg: SteuerLautBeleg, saetze: readonly BasisPoints[]): SteuerLautBeleg {
  return Object.fromEntries(Object.entries(steuerLautBeleg).filter(([satz]) => !saetze.includes(Number(satz))));
}

/** Die Sätze, deren Summe sich ändert, wenn die Positionen wegfallen; eine leere Zeile zählt nicht und ändert nichts */
export const saetzeDerEntfernten = (entfernt: readonly PositionState[]): BasisPoints[] => gefuellt(entfernt).map(satzLautBeleg);

/**
 * Ergänzt die Position für den Rest zum Gesamt laut Beleg: Eine automatisch festgehaltene Steuer desselben Satzes wird
 * vorab freigegeben, damit sie nicht als feste Rechnungssteuer den ganzen Rest ins Netto schiebt; eine von Hand eingetragene
 * Steuer laut Beleg bleibt. Geht der Rest netto nicht auf den Cent auf, hält Haben die neue Steuer des Satzes fest.
 */
export function restErgaenzen(
  positionen: readonly PositionState[],
  steuerLautBeleg: SteuerLautBeleg,
  gehalten: ReadonlySet<BasisPoints>,
  gesamt: string,
  rest: Cents,
  basis: Basis,
  reverseCharge: boolean,
): { neu: PositionState | null; steuer: SteuerLautBeleg; freigegeben: BasisPoints | null; neuGehalten: BasisPoints | null } {
  const zielSatz = neuePosition(positionen, 1900).taxRate;
  const freigegeben = gehalten.has(zielSatz) ? zielSatz : null;
  const basisSteuer = freigegeben !== null ? ohneSaetze(steuerLautBeleg, [freigegeben]) : steuerLautBeleg;
  const fest = (taxRate: BasisPoints) => reverseCharge || Boolean(basisSteuer[taxRate]?.trim());
  const effektiverRest = freigegeben !== null ? (restZumBeleg(saetzeDerPositionen(positionen, basisSteuer, basis), gesamt, reverseCharge) ?? rest) : rest;
  if (freigegeben !== null) {
    // Deckt das Freigeben der gehaltenen Steuer den Rest schon ganz ab, entfällt eine 0,00-€-Position
    if (effektiverRest === 0) return { neu: null, steuer: basisSteuer, freigegeben, neuGehalten: null };
    // Überschießt das Freigeben (Vorzeichen kippt), reicht das Nachstellen der gehaltenen Steuer statt einer Gegenposition
    if (!restFehlt(effektiverRest, gesamtLautBeleg(gesamt) ?? 0)) {
      const vorher = saetzeDerPositionen(positionen, steuerLautBeleg, basis)?.find((s) => s.taxRate === freigegeben);
      if (vorher) {
        return { neu: null, steuer: { ...steuerLautBeleg, [freigegeben]: formatDecimal(vorher.tax + rest) }, freigegeben: null, neuGehalten: freigegeben };
      }
    }
  }
  const neu = restPosition(positionen, 1900, effektiverRest, basis, fest);
  // Geht der Rest netto nicht auf den Cent auf, hält Haben die Steuer des Satzes so fest, dass er aufgeht
  const ausgleich = fest(neu.taxRate) ? 0 : restSteuerAusgleich(positionen, neu, effektiverRest, basisSteuer, basis);
  const satz = saetzeDerPositionen([...positionen, neu], basisSteuer, basis)?.find((s) => s.taxRate === neu.taxRate);
  if (ausgleich !== 0 && satz) {
    return {
      neu,
      steuer: { ...basisSteuer, [neu.taxRate]: formatDecimal(satz.tax + ausgleich) },
      freigegeben,
      neuGehalten: neu.taxRate,
    };
  }
  return { neu, steuer: basisSteuer, freigegeben, neuGehalten: null };
}
