import { type Cents, wirtschaftsjahr } from "@haben/core";
import taxonomie69 from "./taxonomie-6-9.json" with { type: "json" };
import taxonomie610 from "./taxonomie-6-10.json" with { type: "json" };
import eu69 from "./taxonomie-eu-6-9.json" with { type: "json" };
import eu610 from "./taxonomie-eu-6-10.json" with { type: "json" };

/*
 * Die HGB-Taxonomien, in denen Haben die E-Bilanz übermittelt, als Auszug je Position (scripts/ebilanz/taxonomie.ts), und
 * welche für ein Wirtschaftsjahr gilt.
 */

export type EbilanzTaxonomie = "6.9" | "6.10";

/** [Pflichtgrad, Summe, Gewicht, Soll/Haben, Periodentyp] je Position; Pflichtgrad M Muss, S Summenmuss, R rechnerisch notwendig */
type Position = [req: string, parent: string | null, weight: number, balance: string, period: string];

interface Taxonomie {
  /** Datum im Namensraum der Taxonomie (de-gcd-…, de-gaap-ci-…) */
  datum: string;
  positionen: Record<string, Position>;
  /** Positionen, die eine Summe bilden (Ziel einer Rechenregel) */
  summen: Set<string>;
}

function taxonomie(datum: string, positionen: Record<string, Position>): Taxonomie {
  return { datum, positionen, summen: new Set(Object.values(positionen).flatMap(([, parent]) => (parent ? [parent] : []))) };
}

const TAXONOMIEN: Record<EbilanzTaxonomie, Taxonomie> = {
  "6.9": taxonomie("2025-04-01", taxonomie69.positionen as unknown as Record<string, Position>),
  "6.10": taxonomie("2026-04-01", taxonomie610.positionen as unknown as Record<string, Position>),
};

const EINZELUNTERNEHMEN: Record<EbilanzTaxonomie, Taxonomie> = {
  "6.9": taxonomie("2025-04-01", eu69.positionen as unknown as Record<string, Position>),
  "6.10": taxonomie("2026-04-01", eu610.positionen as unknown as Record<string, Position>),
};

/** Für Rechenketten und Kontennachweis; Mussfelder werden dagegen je Rechtsform ausgewählt. */
export function ebilanzAllePositionen(version: EbilanzTaxonomie): Readonly<Record<string, Position>> {
  return { ...EINZELUNTERNEHMEN[version].positionen, ...TAXONOMIEN[version].positionen };
}

export class EbilanzError extends Error {}

/**
 * Taxonomie für das Wirtschaftsjahr `year` (benannt nach dem Kalenderjahr seines Endes, #2880), nach seinem Beginn.
 * BMF-Schreiben vom 8. Juni 2026 (IV C 6 - S 2133-b/00067/002/023): 6.10 grundsätzlich für Wirtschaftsjahre, die nach
 * dem 31. Dezember 2026 beginnen; für 2026 nur „nicht beanstandet“. Für Wirtschaftsjahre, die vor dem 1. Januar 2027
 * beginnen, bleibt es deshalb bei 6.9 (BMF-Schreiben vom 10. Juni 2025, BStBl I S. 1450: grundsätzlich ab
 * 2026, für 2025 nicht beanstandet), die auch ERiC 44 prüft und ERiC 45 als Echtfall sendet; 6.10 nimmt ERiC 45.1 nur
 * mit Testmerker an (ERiC-Releasenotes 45.1, Kap. 3.1.8), und die Release-Notes 45.2.6.0 nennen keinen Wegfall.
 */
export function ebilanzTaxonomie(year: number, beginnMonat = 1, gruendung?: string | null): EbilanzTaxonomie {
  return ebilanzZeitraum({ year, beginnMonat, gruendung }).von > "2026-12-31" ? "6.10" : "6.9";
}

/**
 * Erster und letzter Tag des Wirtschaftsjahres der E-Bilanz und des Vorjahres, JJJJ-MM-TT (#2880). Im Jahr der Gründung
 * beginnt es mit ihr, wie in der Körperschaftsteuer (kstWirtschaftsjahr; Rumpfwirtschaftsjahr, § 8b Satz 2 Nr. 1 EStDV,
 * #2881), im Jahr danach ebenso das Vorjahr; eine Gründung außerhalb des Wirtschaftsjahres ändert nichts.
 */
export function ebilanzZeitraum(input: { year: number; beginnMonat?: number; gruendung?: string | null | undefined }) {
  const einstellung = { beginnMonat: input.beginnMonat ?? 1 };
  // Mit Gründung im Jahr beginnt es mit ihr (wirtschaftsjahr in @haben/core); null, wenn sie nach dem Ende liegt
  const beginn = (year: number) =>
    (input.gruendung && wirtschaftsjahr(year, { ...einstellung, gruendung: input.gruendung })?.von) || wirtschaftsjahr(year, einstellung)!.von;
  const bis = (year: number) => wirtschaftsjahr(year, einstellung)!.bis;
  return { von: beginn(input.year), bis: bis(input.year), vorjahrVon: beginn(input.year - 1), vorjahrBis: bis(input.year - 1) };
}

/** Datum im Namensraum der Taxonomie, z. B. 2026-04-01 für 6.10 */
export function ebilanzTaxonomieDatum(version: EbilanzTaxonomie): string {
  return TAXONOMIEN[version].datum;
}

export function ebilanzPositionen(version: EbilanzTaxonomie, einzelunternehmen = false): Readonly<Record<string, Position>> {
  return (einzelunternehmen ? EINZELUNTERNEHMEN : TAXONOMIEN)[version].positionen;
}

function position(version: EbilanzTaxonomie, name: string): Position {
  const p = TAXONOMIEN[version].positionen[name] ?? EINZELUNTERNEHMEN[version].positionen[name];
  if (!p) throw new EbilanzError(`Position ${name} gibt es in der Taxonomie ${version} nicht`);
  return p;
}

/** Soll/Haben der Position: debit oder credit */
export function ebilanzSaldoSeite(version: EbilanzTaxonomie, name: string): string {
  return position(version, name)[3];
}

/** Summen nach den Rechenregeln: jede Position mit Wert gibt ihn, mit Gewicht, an ihre Summe weiter */
export function ebilanzSummen(werte: Readonly<Record<string, Cents>>, version: EbilanzTaxonomie): Map<string, Cents> {
  const result = new Map<string, Cents>();
  for (const [name, value] of Object.entries(werte)) {
    position(version, name);
    if (value === 0) continue;
    let current: string | null = name;
    let factor = 1;
    while (current) {
      result.set(current, (result.get(current) ?? 0) + factor * value);
      const [, parent, weight]: Position = position(version, current);
      factor *= weight;
      current = parent;
    }
  }
  return result;
}

/**
 * Positionen, die einen Wert tragen dürfen: ohne Unterpositionen mit Pflichtgrad (Muss, Summenmuss, rechnerisch
 * notwendig). Freiwillige Unterpositionen, etwa die Entwicklung des gezeichneten Kapitals, dürfen leer bleiben.
 */
export function istEbilanzBlatt(name: string, version: EbilanzTaxonomie): boolean {
  const positionen = ebilanzAllePositionen(version);
  if (!positionen[name]) return false;
  return !Object.values(positionen).some(([req, parent]) => req !== "" && parent === name);
}

/** Kette der Summen bis zur Wurzel (bs.ass, bs.eqLiab, is.netIncome) */
export function ebilanzSummenkette(name: string, version: EbilanzTaxonomie): string[] {
  const chain: string[] = [];
  for (let p: string | null = name; p; p = position(version, p)[1]) chain.push(p);
  return chain;
}

/** Steht die Position in einer Rechenregel, als Summand oder als Summe? Davon-Vermerke etwa stehen in keiner. */
export function istRechnerischVerknuepft(name: string, version: EbilanzTaxonomie): boolean {
  const t = TAXONOMIEN[version];
  const eu = EINZELUNTERNEHMEN[version];
  return Boolean(t.positionen[name]?.[1] ?? eu.positionen[name]?.[1]) || t.summen.has(name) || eu.summen.has(name);
}
