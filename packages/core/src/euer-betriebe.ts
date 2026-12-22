import { rundeBruch } from "./euer-kostenanteile.ts";
import type { EuerKontoZeile } from "./journal-euer.ts";
import type { Cents } from "./money.ts";

/*
 * Anlage EÜR je Betrieb (#484, Stufe 3): Wohin ein Teil der EÜR gehört. Ein Betrieb ist eine Eigenschaft der KOST1-Kostenstelle; die
 * übrigen Zuordnungen sind Vorgaben von Haben (Plan 3.5), mit der Steuerberatung abzustimmen:
 *
 *  - Buchungen einer Anlage (auch Privatnutzung und Entnahme): Betrieb der Anlage. Gemietete und geleaste Fahrzeuge: Rückfall-Betrieb.
 *  - Gewerbesteuer und ihre Nebenleistungen: der eine Betrieb mit Einkunftsart Gewerbe, sonst der Rückfall-Betrieb.
 *  - Zinsen und Zuschläge zur Umsatzsteuer: nach den Anteilen der Betriebe an der gezahlten Umsatzsteuer (Zeile „gezahlt“).
 *  - Gezahlte und erstattete Umsatzsteuer: aus den Zahlungen je Betrieb (betriebeUstZahlungen), nicht aus dem Journal.
 *  - Sonst die KOST1 der Zeile; ohne KOST1 oder mit KOST1 ohne Betrieb der Rückfall-Betrieb, als „ohne Zuordnung“.
 */

export interface EuerBetriebeZuordnung {
  rueckfall: string;
  /** KOST1-Kennung zu Betrieb; eine Kennung ohne Betrieb (Altbestand) fehlt */
  betriebJeKennung: ReadonlyMap<string, string>;
  /** Anlage zu Betrieb, nur Anlagen mit KOST1 eines Betriebs */
  betriebJeAnlage: ReadonlyMap<string, string>;
  /** Der Betrieb mit Einkunftsart Gewerbe, wenn es genau einen gibt */
  gewerbebetrieb: string | null;
}

export interface EuerBetriebTeil {
  betrieb: string;
  betrag: Cents;
  /** Der Betrieb steht fest (KOST1, Anlage oder Regel); sonst trägt ihn der Rückfall-Betrieb „ohne Zuordnung“ */
  zugeordnet: boolean;
}

/** Herkunft einer Buchung: `sourceType` und `sourceId` des Journals */
export interface EuerQuelle {
  sourceType: string;
  sourceId: string;
}

/**
 * `betrag` nach den positiven Anteilen, kaufmännisch gerundet je Betrieb; der Rückfall-Betrieb trägt den Rest. Ohne positive Anteile
 * trägt er alles. Das Ergebnis ergibt zusammen `betrag`.
 */
export function nachAnteilen(betrag: Cents, anteile: ReadonlyMap<string, Cents>, rueckfall: string): Map<string, Cents> {
  const positive = [...anteile].filter(([b, a]) => b !== rueckfall && a > 0);
  const summe = [...anteile.values()].filter((a) => a > 0).reduce((s, a) => s + a, 0);
  const je = new Map<string, Cents>();
  for (const [betrieb, anteil] of positive) {
    const gerundet = Number(rundeBruch(BigInt(Math.abs(betrag)) * BigInt(anteil), BigInt(summe)));
    je.set(betrieb, Math.sign(betrag) * gerundet);
  }
  je.set(rueckfall, betrag - [...je.values()].reduce((s, a) => s + a, 0));
  return je;
}

/** Der Betrieb einer KOST1-Kennung; null bei fehlender Kennung oder Kennung ohne Betrieb */
const betriebDerKennung = (kost1: string | null, z: EuerBetriebeZuordnung) => (kost1 === null ? null : (z.betriebJeKennung.get(kost1) ?? null));

/**
 * Die Betriebe, zu denen ein Teil der EÜR gehört, mit dem Anteil je Betrieb. Gezahlte und erstattete Umsatzsteuer ergeben nichts
 * (sie kommen aus den Zahlungen je Betrieb). `ustAnteile`: gezahlte Umsatzsteuer je Betrieb im Jahr.
 */
export function euerTeilZuordnen(
  teil: { key: EuerKontoZeile; betrag: Cents; kost1: string | null },
  quelle: EuerQuelle,
  z: EuerBetriebeZuordnung,
  ustAnteile: ReadonlyMap<string, Cents>,
): EuerBetriebTeil[] {
  const { key, betrag } = teil;
  const ein = (betrieb: string | null | undefined, zugeordnet = true): EuerBetriebTeil[] =>
    betrieb ? [{ betrieb, betrag, zugeordnet }] : [{ betrieb: z.rueckfall, betrag, zugeordnet: false }];
  if (key === "gezahlteUst" || key === "erstatteteUst") return [];
  if (quelle.sourceType === "fahrzeug") return ein(null);
  if (quelle.sourceType === "asset") return ein(z.betriebJeAnlage.get(quelle.sourceId));
  if (key === "gewerbesteuerNichtAbziehbar") return [{ betrieb: z.gewerbebetrieb ?? z.rueckfall, betrag, zugeordnet: z.gewerbebetrieb !== null }];
  if (key === "steuerNebenleistungen") {
    return [...nachAnteilen(betrag, ustAnteile, z.rueckfall)]
      .map(([betrieb, b]) => ({ betrieb, betrag: b, zugeordnet: true }))
      .filter((t) => t.betrag !== 0 || t.betrieb === z.rueckfall);
  }
  return ein(betriebDerKennung(teil.kost1, z));
}

/**
 * Der Betrieb einer Zeile auf einem Privatkonto (Entnahme oder Einlage): die KOST1 der Zeile; ohne sie der eine Betrieb der übrigen
 * Zeilen mit Wirkung auf die EÜR oder auf Anlagekonten derselben Buchung, ohne Steueranteile (privat bezahlter Beleg, auch einer Anlage,
 * Pauschale, Privatnutzung), sonst der Rückfall-Betrieb. Buchungen einer Anlage:
 * Betrieb der Anlage. Eine Zeile ohne KOST1 und eine KOST1 ohne Betrieb zählen als Rückfall-Betrieb.
 */
export function betriebDerPrivatzeile(
  zeile: { kost1: string | null; andereKost1: readonly (string | null)[] },
  quelle: EuerQuelle,
  z: EuerBetriebeZuordnung,
): string {
  if (quelle.sourceType === "asset") return z.betriebJeAnlage.get(quelle.sourceId) ?? z.rueckfall;
  if (zeile.kost1 !== null) return betriebDerKennung(zeile.kost1, z) ?? z.rueckfall;
  const betriebe = new Set(zeile.andereKost1.map((k) => (k === null ? z.rueckfall : (betriebDerKennung(k, z) ?? z.rueckfall))));
  return betriebe.size === 1 ? [...betriebe][0]! : z.rueckfall;
}
