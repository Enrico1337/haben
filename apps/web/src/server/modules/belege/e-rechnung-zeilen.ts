import { CUSTOM_RATE_MAX, formatEuro, formatTaxRate, gemischteVorzeichen, type BasisPoints, type Cents } from "@haben/core";
import type { IncomingLine } from "@haben/dokumente";

/*
 * Die Rechnungszeilen einer E-Rechnung (BG-25) als Positionen (#1975): je Zeile eine Position mit ihrer Beschreibung.
 * Danach geht es denselben Weg wie die KI-Auslesung (ExtractedFields.positionen → applyFields →
 * schreibePositionenAusZeilen).
 *
 * Übernommen wird nur, was Haben auch buchen kann; sonst bleibt es bei einer Position je Steuersatz wie bisher:
 * - Sätze über 25 % kennt document_amounts nicht (dieselbe Filterung wie bei den Beträgen je Satz, #696).
 * - Das Netto der Zeilen muss je Satz dem Netto laut Steuerübersicht entsprechen. Ein Gesamtrabatt (BG-20) oder Zuschlag
 *   (BG-21) steht nicht auf einer Zeile, und eine verlorene Zeile fiele erst beim Buchen auf (satzIssues).
 * - Ein Satz mit Plus- und Minuszeilen lässt sich nicht buchen (satzIssues weist ihn ab).
 */

/** Steuersätze, die Haben bucht (document_amounts): die Vorgaben und ein eigener Satz bis 25 % (#696) */
const supportedRate = (rate: number) => Number.isInteger(rate) && rate >= 0 && rate <= CUSTOM_RATE_MAX;

export type Rechnungszeile = { description: string; taxRate: BasisPoints; net: Cents };

/** Netto je Satz; mehrere Steuerzeilen desselben Satzes (etwa 0 % „Z“ und „E“) zählen zusammen */
function nettoJeSatz(amounts: readonly { taxRate: number; net: Cents }[]): Map<number, Cents> {
  const jeSatz = new Map<number, Cents>();
  for (const amount of amounts) jeSatz.set(amount.taxRate, (jeSatz.get(amount.taxRate) ?? 0) + amount.net);
  return jeSatz;
}

/**
 * Zeilen aus BG-25 als `positionen` der Auslesung. `undefined` heißt: keine brauchbaren Zeilen, es bleibt bei einer
 * Position je Steuersatz; den Grund nennt ein Hinweis in `warnings`.
 */
export function positionenAusRechnungszeilen(
  lines: readonly IncomingLine[],
  amounts: readonly { taxRate: number; net: Cents }[],
  warnings: string[],
): Rechnungszeile[] | undefined {
  const abweichend = (grund: string) => {
    warnings.push(`Rechnungszeilen nicht als Positionen übernommen: ${grund}`);
    return undefined;
  };
  const zeilen: Rechnungszeile[] = [];
  for (const line of lines) {
    if (!supportedRate(line.taxRate)) return abweichend(`Steuersatz ${formatTaxRate(line.taxRate)} wird nicht unterstützt`);
    // Eine Zeile ohne Betrag trägt nichts bei und wäre beim Buchen ein Fehler (satzIssues verlangt Netto je Position)
    if (line.net === 0) continue;
    zeilen.push({ description: line.description.trim().slice(0, 200), taxRate: line.taxRate, net: line.net });
  }
  if (zeilen.length === 0) return undefined;
  const betraege = nettoJeSatz(amounts);
  const gelesen = nettoJeSatz(zeilen);
  for (const [satz, netto] of gelesen) {
    const nettos = zeilen.filter((zeile) => zeile.taxRate === satz).map((zeile) => zeile.net);
    if (gemischteVorzeichen(nettos)) return abweichend(`${satz / 100} % hat Plus- und Minuszeilen`);
    const betrag = betraege.get(satz) ?? 0;
    if (netto !== betrag) return abweichend(`bei ${satz / 100} % Zeilen ${formatEuro(netto)} netto, Rechnung ${formatEuro(betrag)}`);
  }
  for (const [satz, betrag] of betraege) {
    if (betrag !== 0 && !gelesen.has(satz)) return abweichend(`bei ${satz / 100} % keine Zeile, Rechnung ${formatEuro(betrag)}`);
  }
  return zeilen;
}
