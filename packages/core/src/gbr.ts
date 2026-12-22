import type { HinzurechnungArt } from "./gewerbesteuer.ts";
import type { Cents } from "./money.ts";
import { ACCOUNTS, type Kontenrahmen } from "./posting.ts";

/** Verteilung in ganzen Cent. Gleiche Reste werden nach der Reihenfolge der Beteiligtennummer verteilt. */
export function gewinnanteile(gewinn: Cents, gewichte: readonly number[]): Cents[] {
  const nenner = gewichte.reduce((sum, gewicht) => sum + BigInt(gewicht), 0n);
  if (nenner <= 0n) throw new Error("Der Verteilungsschlüssel braucht ein Gesamtgewicht größer null.");
  const betrag = BigInt(Math.abs(gewinn));
  const anteile = gewichte.map((gewicht) => {
    const zaehler = betrag * BigInt(gewicht);
    return { cent: zaehler / nenner, rest: zaehler % nenner };
  });
  const uebrig = Number(betrag - anteile.reduce((sum, anteil) => sum + anteil.cent, 0n));
  // sort ist stabil: Bei gleichem Rest entscheidet die kleinere Beteiligtennummer.
  const nachRest = [...anteile].sort((a, b) => (a.rest > b.rest ? -1 : a.rest < b.rest ? 1 : 0));
  for (const anteil of nachRest.slice(0, uebrig)) anteil.cent += 1n;
  return anteile.map(({ cent }) => Number(gewinn < 0 ? -cent : cent));
}

/**
 * Privatkonten Vollhafter/Einzelunternehmer nach DATEV: SKR03 1800–1899, SKR04 2100–2399. In SKR04 stehen Sonderausgaben,
 * Zuwendungen und Spenden (2250, ACCOUNTS.SKR04.spenden), außergewöhnliche Belastungen und Grundstücksaufwand und -ertrag
 * hinter den Privateinlagen (2200–2399), in SKR03 davor (1820–1879). Der Block der Privateinlagen endet mit 1899 bzw. 2199.
 */
const PRIVATKONTEN: Record<Kontenrahmen, { von: number; bis: number; einlagenBis: number }> = {
  SKR03: { von: 1800, bis: 1899, einlagenBis: 1899 },
  SKR04: { von: 2100, bis: 2399, einlagenBis: 2199 },
};

/**
 * Seite eines Kontos in Einlagen und Entnahmen der Feststellung (#639): jedes Privatkonto des Kontenrahmens (PRIVATKONTEN),
 * nicht nur die Sammelkonten. Einlagen sind die Konten „Privateinlagen“ (SKR03 1890–1899, SKR04 2180–2199), die übrigen
 * Privatkonten Entnahmen, etwa Privatsteuern auf 1810 bzw. 2150 oder Spenden auf 1840 bzw. 2250. Kein Privatkonto: null.
 */
export function privatSeite(kontenrahmen: Kontenrahmen, account: string): "einlage" | "entnahme" | null {
  const { von, bis, einlagenBis } = PRIVATKONTEN[kontenrahmen];
  const n = Number(account);
  if (!(n >= von && n <= bis)) return null;
  return n >= Number(ACCOUNTS[kontenrahmen].privateinlagen) && n <= einlagenBis ? "einlage" : "entnahme";
}

/** Arten im Sonderbetrieb eines Gesellschafters (§ 15 Abs. 1 Satz 1 Nr. 2 EStG; Anleitung zur Anlage EÜR, Anlage SE; #2541) */
export const SONDERBETRIEB_ARTEN = { einnahme: "Sonderbetriebseinnahme", ausgabe: "Sonderbetriebsausgabe", verguetung: "Sondervergütung" } as const;

export type SonderbetriebArt = keyof typeof SONDERBETRIEB_ARTEN;

/**
 * Unterarten im Sonderbetrieb (#2541). Eine Sondervergütung hat genau eine, nach den Vergütungen in § 15 Abs. 1 Satz 1
 * Nr. 2 EStG und den Zeilen 8 bis 10 der Anlage SE 2025 (Tätigkeit, Darlehen, Überlassung von Wirtschaftsgütern), die
 * Überlassung getrennt wie die Gruppen der Hinzurechnung nach § 8 Nr. 1 d, e und f GewStG: Die Gewerbesteuer der GbR
 * (#2542) rechnet eine erfasste Sondervergütung dort nicht hinzu. Eine Sonderbetriebsausgabe kann Zinsen sein, etwa für
 * ein Darlehen, mit dem ein Gesellschafter seine Einlage finanziert; die rechnet die Gewerbesteuer hinzu (§ 8 Nr. 1
 * Buchst. a GewStG, sonderbetriebszinsen). Eine Sonderbetriebseinnahme hat keine.
 */
export const SONDERBETRIEB_UNTERARTEN = {
  zinsen: "Zinsen",
  taetigkeit: "Tätigkeit",
  darlehen: "Darlehen",
  unbeweglich: "Miete für Räume und Grundstücke",
  beweglich: "Miete für Geräte und Fahrzeuge",
  rechte: "Lizenzen und andere Rechte",
} as const;

export type SonderbetriebUnterart = keyof typeof SONDERBETRIEB_UNTERARTEN;

/** Unterarten einer Sondervergütung, in der Folge der Anlage SE */
export const VERGUETUNG_UNTERARTEN = ["taetigkeit", "darlehen", "unbeweglich", "beweglich", "rechte"] as const satisfies readonly SonderbetriebUnterart[];

export type VerguetungUnterart = (typeof VERGUETUNG_UNTERARTEN)[number];

/** Zeile der Anlage SE 2025, in der eine Sondervergütung steht (Vordruck „Anlage SE 2025“, Zeilen 8 bis 10) */
export const ANLAGE_SE_ZEILE: Record<VerguetungUnterart, 8 | 9 | 10> = { taetigkeit: 8, darlehen: 9, unbeweglich: 10, beweglich: 10, rechte: 10 };

/** Ob Art und Unterart zusammenpassen; dieselbe Regel wie der CHECK `gbr_special_items_subkind` */
export function unterartPasst(kind: SonderbetriebArt, subkind: SonderbetriebUnterart | null): boolean {
  if (kind === "verguetung") return subkind !== null && (VERGUETUNG_UNTERARTEN as readonly string[]).includes(subkind);
  if (kind === "ausgabe") return subkind === null || subkind === "zinsen";
  return subkind === null;
}

export interface Sonderergebnis {
  einnahmen: Cents;
  ausgaben: Cents;
  verguetungen: Cents;
  /** Einnahmen + Vergütungen − Ausgaben */
  ergebnis: Cents;
}

export const OHNE_SONDERBETRIEB: Sonderergebnis = { einnahmen: 0, ausgaben: 0, verguetungen: 0, ergebnis: 0 };

/** Sonderergebnis je Gesellschafter aus den erfassten Posten eines Jahres */
export function sonderergebnisse(posten: readonly { partnerNumber: number; kind: SonderbetriebArt; amount: Cents }[]): Map<number, Sonderergebnis> {
  const ergebnisse = new Map<number, Sonderergebnis>();
  for (const { partnerNumber, kind, amount } of posten) {
    const e = { ...(ergebnisse.get(partnerNumber) ?? OHNE_SONDERBETRIEB) };
    if (kind === "einnahme") e.einnahmen += amount;
    else if (kind === "verguetung") e.verguetungen += amount;
    else e.ausgaben += amount;
    e.ergebnis = e.einnahmen + e.verguetungen - e.ausgaben;
    ergebnisse.set(partnerNumber, e);
  }
  return ergebnisse;
}

/** Summe der Zinsen unter den Sonderbetriebsausgaben eines Jahres, für die Hinzurechnung nach § 8 Nr. 1 Buchst. a GewStG (#2542) */
export const sonderbetriebszinsen = (posten: readonly { kind: SonderbetriebArt; subkind: SonderbetriebUnterart | null; amount: Cents }[]): Cents =>
  posten.reduce((summe, p) => (p.kind === "ausgabe" && p.subkind === "zinsen" ? summe + p.amount : summe), 0);

/** Gruppe der Hinzurechnung nach § 8 Nr. 1 GewStG je Unterart der Sondervergütung; die Tätigkeit gehört zu keiner */
const GRUPPE_DER_VERGUETUNG: Record<Exclude<VerguetungUnterart, "taetigkeit">, HinzurechnungArt> = {
  darlehen: "zinsen",
  unbeweglich: "unbeweglich",
  beweglich: "beweglich",
  rechte: "rechte",
};

/** Erfasste Sondervergütungen eines Jahres je Gruppe der Hinzurechnung, die die Gewerbesteuer der GbR herausnimmt (#2542) */
export function sonderverguetungenJeGruppe(
  posten: readonly { kind: SonderbetriebArt; subkind: SonderbetriebUnterart | null; amount: Cents }[],
): Partial<Record<HinzurechnungArt, Cents>> {
  const summen: Partial<Record<HinzurechnungArt, Cents>> = {};
  for (const { kind, subkind, amount } of posten) {
    const art =
      kind === "verguetung" && subkind && subkind in GRUPPE_DER_VERGUETUNG ? GRUPPE_DER_VERGUETUNG[subkind as keyof typeof GRUPPE_DER_VERGUETUNG] : null;
    if (art) summen[art] = (summen[art] ?? 0) + amount;
  }
  return summen;
}
