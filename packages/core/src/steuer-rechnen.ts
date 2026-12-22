import type { BasisPoints, Cents } from "./money.ts";

/* Rechenschritte, die Körperschaft- und Gewerbesteuer teilen; nicht Teil der Schnittstelle von @haben/core */

/** Sockel der Mindestbesteuerung (§ 10d Abs. 2 EStG, § 10a GewStG) */
export const VERLUST_SOCKEL: Cents = 100_000_000;

export const anteil = (betrag: Cents, basispunkte: BasisPoints): Cents => Math.floor((betrag * basispunkte) / 10_000);

/** Verlustabzug mit Mindestbesteuerung: bis zum Sockel voll, darüber nur die Quote des übersteigenden Betrags */
export function verlustabzug(einkommen: Cents, vortrag: Cents, quote: BasisPoints): Cents {
  if (einkommen <= 0 || vortrag <= 0) return 0;
  const grenze = Math.min(einkommen, VERLUST_SOCKEL) + anteil(Math.max(0, einkommen - VERLUST_SOCKEL), quote);
  return Math.min(vortrag, grenze);
}

export const abrunden = (betrag: Cents, auf: Cents) => (betrag > 0 ? Math.floor(betrag / auf) * auf : 0);
