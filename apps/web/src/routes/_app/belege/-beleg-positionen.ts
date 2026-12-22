import {
  bruttoDerEntnahme,
  betraegeAusPositionen,
  formatDecimal,
  parseEuro,
  PRIVATENTNAHME,
  restLautBeleg,
  taxOf,
  steuerJePosition,
  type NettoSteuer,
  type BasisPoints,
  type Cents,
  type ExpenseCategory,
} from "@haben/core";
import { bruttoZerlegen } from "../../../lib/betragszeile.ts";
import { flaecheAlsAllocation, type FlaecheText } from "./-beleg-flaeche.ts";
import { anteilVon, entnahmenVon, festAusBetrag, nettoSteuer } from "./-beleg-privatanteil.ts";

/*
 * Positionen des Belegformulars (#1975, docs/adr/belege-positionen.md): je Zeile Kategorie, Beschreibung, Betrag und
 * Satz. Der Betrag steht wahlweise brutto oder netto im Feld; gespeichert wird das Netto in Belegwährung, die Beträge je
 * Satz rechnet der Server daraus (betraegeAusPositionen). Die Steuer je Satz bleibt auf den Wert laut Beleg korrigierbar.
 */

/** Wie die Beträge der Positionen im Feld stehen; bei § 13b und Erwerb immer netto, gezahlt wird ohne Steuer */
export type Basis = "brutto" | "netto";

export interface PositionState {
  key: number;
  category: ExpenseCategory | "";
  /** Eigenes Sachkonto (#270); leer = das Konto der Kategorie */
  ownAccountId: string;
  /** Kostenstellen KOST1 und KOST2 (#313); leer = ohne */
  kost1Id: string;
  kost2Id: string;
  description: string;
  taxRate: BasisPoints;
  /** Text im Betragsfeld, brutto oder netto nach der Basis */
  betrag: string;
  /**
   * Netto in Belegwährung; null, solange der Betrag nicht lesbar ist. Gespeicherte Positionen behalten ihr Netto, bis der
   * Betrag oder der Satz sich ändert: Aus dem Brutto zurückgerechnet käme sonst ein Cent anders heraus.
   */
  net: Cents | null;
  /** Nur an einem Privatanteil: Schlüssel der Position, von der er abgeht */
  parentKey: number | null;
  /** Nur an einem Privatanteil ohne Verweis (Altbestand): seine gespeicherte Steuer; sonst verteilt der Server nach Netto */
  tax: Cents | null;
  /** Nur an einem Privatanteil mit Verweis: der Prozentsatz im Feld „davon privat“ */
  prozent: string;
  /**
   * Nur an einem gespeicherten Privatanteil mit Verweis: seine Beträge (Netto, Steuer in Euro), solange weder der Prozentsatz
   * noch Betrag und Satz der Position sich ändern; dann rechnet ihn das Formular neu (-beleg-privatanteil.ts)
   */
  fest: { net: Cents; tax: Cents | null } | null;
  /**
   * Nur an einem Privatanteil: der Betrag im Feld der Entnahme, wenn er zuletzt eingegeben wurde (sonst null, dann gilt der
   * Prozentsatz). Brutto oder netto wie die Positionen; seine Beträge stehen in `fest`, der Prozentsatz wird daraus gelesen
   */
  privatBetrag: string | null;
  /**
   * Nur an einem Privatanteil nach Fläche (#2721): die zwei Flächen als Text. Den Satz daraus trägt `prozent`
   * (-beleg-flaeche.ts); fehlt das Feld oder ist es null, ist es ein gewöhnliches „davon privat“
   */
  flaeche?: FlaecheText | null;
  /** Kategorie mit Vorgabe der Firmendaten gerade gewählt: Unter der Position steht der Vorschlag zum Privatanteil */
  vorschlag: boolean;
  /** § 13b oder Erwerb hat die Position von 0 % auf 19 % gestellt (ohneNullProzent), und niemand hat den Satz seither geändert */
  vorherNullProzent?: boolean | undefined;
}

let nextKey = 1;

export function nextPositionKey(): number {
  return nextKey++;
}

/**
 * Ein Privatanteil verweist auf seine Position, steht als Unterzeile darunter und wandert mit ihr. Eine Entnahme ohne
 * Verweis (ganz privat, oder aus der Zeit vor dem Verweis) ist eine eigene Position (docs/adr/positionen-parent-id.md).
 */
export const istAnteil = (p: Pick<PositionState, "parentKey">) => p.parentKey !== null;

/** Netto eines eingegebenen Betrags; brutto zerlegt wie die Betragszeilen (bruttoZerlegen) */
export function nettoAus(betrag: Cents, taxRate: BasisPoints, basis: Basis): Cents {
  return basis === "netto" ? betrag : bruttoZerlegen(betrag, taxRate).net;
}

/** Text fürs Betragsfeld aus dem Netto; brutto mit der Steuer, die der Satz darauf rechnet */
export function betragText(net: Cents, taxRate: BasisPoints, basis: Basis): string {
  return formatDecimal(basis === "netto" ? net : net + taxOf(net, taxRate));
}

/** Liest den Betragstext; leer ist 0, unlesbar null */
function lies(text: string): Cents | null {
  return parseEuro(text.trim() || "0");
}

/** Eine Position nach einer Eingabe: Betrag oder Satz rechnen das Netto neu, dann fällt eine eigene Steuer weg */
export function aenderePosition(p: PositionState, patch: Partial<Omit<PositionState, "key">>, basis: Basis): PositionState {
  // Eine eigene Steuer gibt es nur an einer Privatentnahme (mitSteuer); mit einer anderen Kategorie fällt sie weg
  const next = {
    ...p,
    ...(patch.taxRate !== undefined ? { vorherNullProzent: undefined } : {}),
    ...patch,
    ...(patch.category !== undefined && patch.category !== PRIVATENTNAHME ? { tax: null } : {}),
  };
  const betragGeaendert = patch.betrag !== undefined && patch.betrag !== p.betrag;
  const satzGeaendert = patch.taxRate !== undefined && patch.taxRate !== p.taxRate;
  if (!betragGeaendert && !satzGeaendert) return next;
  // Brutto bleibt beim Wechsel des Satzes stehen, das Netto folgt; netto bleibt das Netto, auch wenn ohneNullProzent den
  // Text noch brutto vor sich hat
  if (!betragGeaendert && basis === "netto") return { ...next, tax: null };
  const gelesen = lies(next.betrag);
  return { ...next, net: gelesen === null ? null : nettoAus(gelesen, next.taxRate, basis), tax: null };
}

/**
 * Eine Position der Liste ändern. Ein anderer Satz gilt auch für ihren Privatanteil; ändern sich Betrag oder Satz der
 * Position oder der Prozentsatz ihrer Unterzeile, rechnet das Formular die Entnahme neu statt ihre gespeicherten Beträge
 * zu behalten
 */
export function aenderePositionen(
  positionen: readonly PositionState[],
  key: number,
  patch: Partial<Omit<PositionState, "key">>,
  basis: Basis,
  /** Steuer laut Beleg je Satz: Steht eine, bleibt beim Zusammenführen das Netto, sonst änderte sich das Brutto */
  steuer: SteuerLautBeleg = {},
): PositionState[] {
  const vorher = positionen.find((p) => p.key === key);
  if (!vorher) return [...positionen];
  const nachher = aenderePosition(vorher, patch, basis);
  // Ganz privat: Der Anteil geht in der Position auf, eine Entnahme hat keinen Privatanteil (verweisIssues); die Position
  // trägt ihren ganzen Betrag schon (davon privat). Brutto eingegeben zerlegt Haben das Brutto neu wie eine Eingabe, sonst
  // hielte das Neuöffnen die gespeicherte Steuer für abweichend (docs/adr/privatanteil-rundung.md)
  if (patch.category === PRIVATENTNAHME && positionen.some((p) => p.parentKey === key)) {
    const brutto = basis === "brutto" && !steuer[nachher.taxRate]?.trim() ? lies(nachher.betrag) : null;
    const ganz = { ...nachher, tax: null, ...(brutto === null ? {} : { net: nettoAus(brutto, nachher.taxRate, "brutto") }) };
    return positionen.flatMap((p) => (p.key === key ? [ganz] : p.parentKey === key ? [] : [p]));
  }
  const neuGerechnet = nachher.net !== vorher.net || nachher.taxRate !== vorher.taxRate || nachher.betrag !== vorher.betrag;
  // Das zuletzt bearbeitete Feld der Unterzeile gilt: ein Prozentsatz rechnet die Entnahme nach B2, ein Betrag bleibt, wie er
  // eingegeben ist (festAusBetrag); auch wenn sich danach die Position ändert
  const position = positionen.find((p) => p.key === vorher.parentKey);
  return positionen.map((p) => {
    if (p.key === key) {
      // Ein Betrag verwirft den Prozentsatz: Sonst stünde verdeckt ein anderer im Feld, als es zeigt (Position hinzufügen)
      if (patch.privatBetrag != null && position) return { ...nachher, prozent: "", fest: festAusBetrag(position, patch.privatBetrag, basis) };
      // Jede Eingabe ins Prozentfeld gilt, auch eine, die dem gespeicherten Text gleicht, solange ein Betrag galt
      const prozentNeu = patch.prozent !== undefined && (patch.prozent !== vorher.prozent || vorher.privatBetrag !== null);
      return prozentNeu ? { ...nachher, fest: null, privatBetrag: null } : nachher;
    }
    if (p.parentKey !== key || !neuGerechnet) return p;
    const neu = { ...p, taxRate: nachher.taxRate, tax: null };
    return { ...neu, fest: p.privatBetrag === null ? null : festAusBetrag(nachher, p.privatBetrag, basis) };
  });
}

/** Der Satz auf dem Beleg: Was § 13b oder Erwerb auf 19 % gestellt hat, zählt nicht zur Steuer, die er zu 19 % ausweist */
export const satzLautBeleg = (p: PositionState): BasisPoints => (p.vorherNullProzent ? 0 : p.taxRate);

/** Die Sätze, deren Beträge eine Änderung der Position berührt (Betrag, Satz oder Verschmelzen zu Privatentnahme) */
export function beruehrteSaetze(p: PositionState | undefined, patch: Partial<Omit<PositionState, "key">>): BasisPoints[] {
  if (!p) return [];
  const saetze: BasisPoints[] = [];
  if (patch.betrag !== undefined && patch.betrag !== p.betrag) saetze.push(satzLautBeleg(p));
  if (patch.taxRate !== undefined && patch.taxRate !== p.taxRate) saetze.push(satzLautBeleg(p), patch.taxRate);
  if (patch.category === PRIVATENTNAHME && p.category !== PRIVATENTNAHME) saetze.push(satzLautBeleg(p));
  return saetze;
}

/**
 * Brutto ↔ netto: die Texte neu aus dem Netto, das Netto bleibt; ein leeres Feld bleibt leer, sonst zählte die Zeile. Nach
 * brutto teilt sich die Steuer des Satzes, wie sie netto aus der Summe gerechnet war, auf die Positionen (steuerJePosition):
 * Je Position gerundet wich sie um Cents davon ab, und „laut Beleg“ stünde neben einem anderen „gerechnet“.
 */
export function wechsleBasis(positionen: PositionState[], basis: Basis): PositionState[] {
  const umrechnen = (p: PositionState) => p.privatBetrag === null && p.net !== null && p.betrag.trim() !== "";
  const mitAnteil = new Set(positionen.filter(istAnteil).map((p) => p.parentKey));
  // Wer den Rundungscent zuerst nimmt: betrieblich, dann mit Privatanteil, zuletzt ganz privat (keine Vorsteuer)
  const rang = (p: PositionState) => (p.category === PRIVATENTNAHME ? 2 : mitAnteil.has(p.key) ? 1 : 0);
  const zeilen = positionen.filter(umrechnen).map((p) => ({ key: p.key, taxRate: p.taxRate, net: p.net!, rang: rang(p) }));
  const steuer = basis === "brutto" ? steuerJePosition(zeilen) : null;
  return positionen.map((p) => {
    // Ein eingegebener Privatanteil bleibt derselbe Betrag und steht danach brutto bzw. netto im Feld
    if (p.privatBetrag !== null) {
      if (!p.fest) return p;
      if (basis === "netto") return { ...p, privatBetrag: formatDecimal(p.fest.net) };
      // Ohne eigene Steuer (Fremdwährung) aus dem Netto und der Steuer der Position, wie es beim Öffnen steht
      const position = positionen.find((x) => x.key === p.parentKey);
      const gesamt = position ? nettoSteuer(position, "netto") : null;
      const brutto = p.fest.tax !== null ? p.fest.net + p.fest.tax : gesamt ? bruttoDerEntnahme(gesamt, p.fest.net) : p.fest.net + taxOf(p.fest.net, p.taxRate);
      return { ...p, privatBetrag: formatDecimal(brutto) };
    }
    if (!umrechnen(p)) return p;
    const anteil = steuer?.get(p.key);
    return { ...p, betrag: anteil === undefined ? betragText(p.net!, p.taxRate, basis) : formatDecimal(p.net! + anteil) };
  });
}

/** Stellt den Satz der Positionen, auf die `trifft` zutrifft; das Netto bleibt, ihr Privatanteil folgt (aenderePositionen) */
function satzStellen(positionen: readonly PositionState[], trifft: (p: PositionState) => boolean, patch: Partial<Omit<PositionState, "key">>) {
  return positionen.filter((p) => !istAnteil(p) && trifft(p)).reduce((liste, p) => aenderePositionen(liste, p.key, patch, "netto"), [...positionen]);
}

/** § 13b und Erwerb: 0 % wird 19 %; die Position merkt es sich für wiederNullProzent */
export const ohneNullProzent = (positionen: readonly PositionState[]) =>
  satzStellen(positionen, (p) => p.taxRate === 0, { taxRate: 1900, vorherNullProzent: true });

/** § 13b oder Erwerb abgewählt: Was ohneNullProzent auf 19 % gestellt hat, bekommt wieder 0 %, wie der Beleg es ausweist */
export const wiederNullProzent = (positionen: readonly PositionState[]) => satzStellen(positionen, (p) => p.vorherNullProzent === true, { taxRate: 0 });

/** Leere Position; Kategorie, Konto, Kostenstellen und Satz der letzten Position, die kein Privatanteil ist (ohne deren Privatanteil) */
export function neuePosition(positionen: readonly PositionState[], satz: BasisPoints, betrag = ""): PositionState {
  const vorige = positionen.findLast((p) => !istAnteil(p));
  return {
    key: nextPositionKey(),
    category: vorige?.category ?? "",
    ownAccountId: vorige?.ownAccountId ?? "",
    kost1Id: vorige?.kost1Id ?? "",
    kost2Id: vorige?.kost2Id ?? "",
    description: "",
    taxRate: vorige?.taxRate ?? satz,
    betrag,
    net: lies(betrag) ?? 0,
    parentKey: null,
    tax: null,
    prozent: "",
    fest: null,
    privatBetrag: null,
    vorschlag: false,
  };
}

/**
 * Position für den Rest zum Gesamt laut Beleg, wie eine neue Position. Der Rest ist ein Brutto; davon ist Netto, was die
 * Steuer nicht schon deckt: Steht die Steuer des Satzes laut Beleg fest (`steuerFest`) oder schuldet man sie selbst
 * (§ 13b, Erwerb, gezahlt wird netto), ist der ganze Rest Netto, sonst teilt Haben ihn in Netto und Steuer auf
 */
export function restPosition(
  positionen: readonly PositionState[],
  satz: BasisPoints,
  rest: Cents,
  basis: Basis,
  ohneSteuer: (taxRate: BasisPoints) => boolean,
): PositionState {
  const neu = neuePosition(positionen, satz);
  const fest = ohneSteuer(neu.taxRate);
  const net = fest ? rest : basis === "brutto" ? bruttoZerlegen(rest, neu.taxRate).net : nettoFuerRest(positionen, neu.taxRate, rest);
  // Brutto steht der Rest selbst im Feld; die Steuer der Position ist dann Brutto minus Netto (saetzeDerPositionen)
  return { ...neu, net, betrag: formatDecimal(basis === "brutto" ? rest : net) };
}

/**
 * Was nach der Rest-Position noch fehlt, in Steuer des Satzes: Netto eingegeben ergibt nicht jeder Rest ein Netto, dessen
 * Steuer auf den Cent passt (119,00 € zu 7 %: 111,21 € ergeben 118,99 €, 111,22 € ergeben 119,01 €). 0, wenn es aufgeht.
 */
export function restSteuerAusgleich(positionen: readonly PositionState[], neu: PositionState, rest: Cents, steuer: SteuerLautBeleg, basis: Basis): Cents {
  const steuerDesSatzes = (liste: readonly PositionState[]) => saetzeDerPositionen(liste, steuer, basis)?.find((s) => s.taxRate === neu.taxRate)?.tax ?? 0;
  const zuwachs = (neu.net ?? 0) + steuerDesSatzes([...positionen, neu]) - steuerDesSatzes(positionen);
  return rest - zuwachs;
}

/**
 * Netto eingegeben rechnet Haben die Steuer aus dem Netto des ganzen Satzes (saetzeDerPositionen): Das Netto des Rests ist
 * das, mit dem Netto und neue Steuer des Satzes zusammen den Rest ergeben, auf den Cent, wo es eins gibt
 */
function nettoFuerRest(positionen: readonly PositionState[], taxRate: BasisPoints, rest: Cents): Cents {
  const satzNetto = gefuellt(positionen).reduce((s, p) => (p.taxRate === taxRate ? s + (p.net ?? 0) : s), 0);
  const geschaetzt = bruttoZerlegen(rest, taxRate).net;
  const ergibt = (n: Cents) => n + taxOf(satzNetto + n, taxRate) - taxOf(satzNetto, taxRate);
  return [0, -1, 1, -2, 2].map((d) => geschaetzt + d).find((n) => ergibt(n) === rest) ?? geschaetzt;
}

/**
 * Eine Position ohne Betrag und Beschreibung zählt nicht: nicht gespeichert, nicht gerechnet. Die Kategorie allein reicht
 * nicht, die übernimmt eine neue Zeile von der vorigen.
 */
const leer = (p: PositionState) => p.description.trim() === "" && p.betrag.trim() === "";

/** Die Positionen, die zählen; eine Unterzeile „davon privat“ steckt im Betrag ihrer Position */
export const gefuellt = (positionen: readonly PositionState[]) => positionen.filter((p) => p.parentKey === null && !leer(p));

/** Sind alle Beträge lesbar? */
export const lesbar = (positionen: readonly PositionState[]) => positionen.every((p) => p.net !== null);

/** Steuer laut Beleg je Satz als Text; leer = wie der Satz aus dem Netto rechnet */
export type SteuerLautBeleg = Record<number, string>;

/**
 * Beträge je Satz aus den Positionen in Belegwährung: Netto summiert, Steuer laut Beleg, wo sie eingetragen ist, sonst
 * gerechnet. Brutto eingegeben ist das die Summe aus Brutto minus Netto, so ergeben 119,00 € zu 7 % auch 119,00 € (111,21 €
 * und 7,79 €, nicht die 7,78 € aus dem Netto); netto eingegeben die Steuer aus dem Netto des Satzes. null, solange ein Betrag
 * nicht lesbar ist.
 */
export function saetzeDerPositionen(
  positionen: readonly PositionState[],
  steuer: SteuerLautBeleg,
  basis: Basis,
): { taxRate: BasisPoints; net: Cents; tax: Cents; berechnet: Cents }[] | null {
  const zaehlen = gefuellt(positionen);
  if (!lesbar(zaehlen)) return null;
  const brutto = basis === "brutto" ? zaehlen.map((p) => lies(p.betrag)) : null;
  if (brutto?.some((b) => b === null)) return null;
  return betraegeAusPositionen(zaehlen.map((p) => ({ taxRate: p.taxRate, net: p.net! }))).map((s) => {
    const berechnet = brutto ? zaehlen.reduce((summe, p, i) => (p.taxRate === s.taxRate ? summe + brutto[i]! - p.net! : summe), 0) : taxOf(s.net, s.taxRate);
    const text = steuer[s.taxRate]?.trim();
    const korrektur = text ? parseEuro(text) : null;
    return { ...s, tax: korrektur ?? berechnet, berechnet };
  });
}

/** Rest zum Gesamt laut Beleg; null ohne Gesamt oder solange etwas nicht lesbar ist */
export function restZumBeleg(saetze: readonly { net: Cents; tax: Cents }[] | null, gesamtText: string, steuerSelbstBerechnet: boolean): Cents | null {
  const gesamt = gesamtLautBeleg(gesamtText);
  if (saetze === null || gesamt === null || gesamt === undefined) return null;
  return restLautBeleg(gesamt, saetze, steuerSelbstBerechnet);
}

/**
 * Fehlt der Rest noch (true) oder ist zu viel verteilt (false)? Es fehlt, was dasselbe Vorzeichen wie das Gesamt hat: Bei einer
 * Gutschrift über −119,00 € fehlen nach −59,50 € noch −59,50 €
 */
export const restFehlt = (rest: Cents, gesamt: Cents) => (gesamt < 0 ? rest < 0 : rest > 0);

/** Gesamt laut Beleg aus dem Feld: null = leer (kein Abgleich), undefined = unlesbar */
export function gesamtLautBeleg(text: string): Cents | null | undefined {
  if (!text.trim()) return null;
  return parseEuro(text) ?? undefined;
}

/**
 * Was saveDocument als `positions` bekommt; `parentId` ist der Platz (ab 1) der Ausgangsposition in derselben Liste. Eine
 * Position mit Unterzeile „davon privat“ geht als betrieblicher Rest und dahinter die Entnahme mit ihrer Steuer (B2,
 * -beleg-privatanteil.ts); in Fremdwährung verteilt der Server die Steuer mit dem Kurs.
 */
export function positionenFuerSpeichern(positionen: readonly PositionState[], basis: Basis) {
  // Die Entnahmen je Steuersatz als Gruppe (#3035), gefiltert auf die Positionen, die in den Beleg gehen
  const zaehlen = new Set(gefuellt(positionen).map((p) => p.key));
  const entnahmen = entnahmenVon(positionen, basis, (p) => zaehlen.has(p.key));
  return speicherzeilen(positionen, basis, entnahmen).map(({ key: _key, ...zeile }) => zeile);
}

/** Mit Formularschlüsseln, damit die Vorsteuervorschau jede gespeicherte Entnahme ihrer Unterzeile zuordnen kann. */
export function speicherzeilen(positionen: readonly PositionState[], basis: Basis, entnahmen: ReadonlyMap<number, NettoSteuer | null>) {
  const zeilen = gefuellt(positionen).flatMap((p) => {
    const anteil = anteilVon(positionen, p.key);
    const privat = anteil ? (entnahmen.get(anteil.key) ?? null) : null;
    const gesamt = basis === "brutto" ? nettoSteuer(p, basis) : null;
    const rundungscent = gesamt ? gesamt.tax - taxOf(gesamt.net, p.taxRate) : undefined;
    const position = {
      ...(rundungscent !== undefined && Math.abs(rundungscent) <= 1 ? { rundungscent } : {}),
      category: (p.category || null) as ExpenseCategory | null,
      ownAccountId: p.ownAccountId || null,
      kost1Id: p.kost1Id || null,
      kost2Id: p.kost2Id || null,
      taxRate: p.taxRate,
      net: (p.net ?? 0) - (privat?.net ?? 0),
      tax: p.tax,
      description: p.description.trim(),
      key: p.key,
      von: null as number | null,
    };
    // Ein gespeicherter Flächenschlüssel gilt auch dann, wenn sein Teil in Belegwährung auf null rundet.
    const gespeicherteFlaeche = anteil?.flaeche && anteil.fest;
    if (!privat || (privat.net === 0 && privat.tax === 0 && !gespeicherteFlaeche)) return [position];
    const teil = {
      category: PRIVATENTNAHME as ExpenseCategory,
      ownAccountId: null,
      kost1Id: null,
      kost2Id: null,
      taxRate: p.taxRate,
      net: privat.net,
      tax: privat.tax,
      description: "",
      allocation: anteil?.flaeche ? flaecheAlsAllocation(anteil.flaeche) : null,
    };
    return [position, { ...teil, key: anteil!.key, von: p.key }];
  });
  const platz = new Map(zeilen.map((z, i) => [z.key, i + 1]));
  return zeilen.map(({ von, ...z }) => ({ ...z, parentId: von === null ? null : (platz.get(von) ?? null) }));
}
