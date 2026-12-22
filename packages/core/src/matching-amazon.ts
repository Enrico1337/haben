import type { ProviderMatcher } from "./matching-direkt.ts";

/** „Ausgleich gegen Amazon.de“ im Zweck einer Amazon-Position (`Cross-Account Debt Adjustment`, #2565) */
const AMAZON_AUSGLEICH = /Ausgleich gegen (Amazon\.[a-z.]+)/i;

/** Der im Verwendungszweck genannte Gegenmarktplatz („Ausgleich gegen Amazon.de“, #2565), sonst null */
export function amazonAusgleichMarktplatz(purpose: string | null | undefined): string | null {
  return purpose ? (AMAZON_AUSGLEICH.exec(purpose)?.[1] ?? null) : null;
}

/** Prüft an einer Amazon-Gegenbuchung, ob sie im Verwendungszweck auf diesen Marktplatz verweist (#3659) */
export function amazonAusgleichMatcher(marketplace: string | null | undefined): ProviderMatcher | null {
  if (!marketplace) return null;
  const target = marketplace.toLowerCase();
  return (tx) => amazonAusgleichMarktplatz(tx.purpose)?.toLowerCase() === target;
}
