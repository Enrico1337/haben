import {
  bruttoDerEntnahme,
  mitSteuerJePosition,
  verteileSteuerLautBeleg,
  type Allocation,
  formatDecimal,
  PRIVATENTNAHME,
  taxOf,
  type BasisPoints,
  type Cents,
  type ExpenseCategory,
} from "@haben/core";
import { type Basis, nettoAus, nextPositionKey, type PositionState } from "./-beleg-positionen.ts";
import { neuerAnteil, zeilenAusGespeichert } from "./-beleg-privatanteil.ts";

// Gespeicherte Positionen und Beträge je Satz eines Belegs ins Belegformular (#1975): Beträge in Belegwährung, ein
// Privatanteil als Unterzeile „davon privat“ unter seiner Position, und welche Steuer als „laut Beleg“ kommt

/** Gespeicherte Position, wie die Detailansicht sie liefert */
export interface GespeichertePosition {
  category: string | null;
  ownAccountId: string | null;
  kost1Id?: string | null;
  kost2Id?: string | null;
  description: string;
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  originalNet: Cents | null;
  parentId?: number | null;
  /** Beim Buchen festgehaltener abziehbarer Anteil der betrieblichen Position (#484) */
  vorsteuerAnteil?: BasisPoints | null;
  /** Nur an einer Entnahme (#2721): wie ihr Betrag entstand, heute die Fläche */
  allocation?: Allocation | null;
}

/** Gespeicherte Beträge je Satz, in Euro und in Belegwährung */
export interface GespeicherterSatz {
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  originalNet: Cents | null;
  originalTax: Cents | null;
}

/**
 * Netto und Anteil an der gespeicherten Steuer des Satzes je Position, in Belegwährung (`fremd`) oder Euro. In Euro
 * verteilt der Server die Steuer schon (`tax`); in Belegwährung verteilt Haben die des Satzes nach Netto. Ein
 * festgeschriebener Altbeleg in Fremdwährung hat keine Zeilen; seine Position je Satz bekommt das Netto des Satzes.
 */
function nettoUndSteuer(positionen: readonly GespeichertePosition[], saetze: readonly GespeicherterSatz[], fremd: boolean) {
  if (!fremd) return mitSteuerJePosition(positionen, saetze).positionen.map(({ net, tax }) => ({ net, tax }));
  const satz = new Map(saetze.map((a) => [a.taxRate, a]));
  const einzig = (rate: BasisPoints) => positionen.filter((p) => p.taxRate === rate).length === 1;
  const netto = positionen.map((p) => p.originalNet ?? (einzig(p.taxRate) ? (satz.get(p.taxRate)?.originalNet ?? 0) : 0));
  const steuer = positionen.map((p, i) => taxOf(netto[i]!, p.taxRate));
  for (const [rate, a] of satz) {
    const idx = positionen.flatMap((p, i) => (p.taxRate === rate ? [i] : []));
    const verteilt =
      a.originalTax === null
        ? null
        : verteileSteuerLautBeleg(
            a.originalTax,
            idx.map((i) => ({ net: netto[i]!, platz: i + 1, parentId: positionen[i]!.parentId })),
            rate,
          );
    if (!verteilt) continue;
    for (const [j, i] of idx.entries()) steuer[i] = verteilt[j]!;
  }
  return netto.map((net, i) => ({ net, tax: steuer[i]! }));
}

/**
 * Gespeicherte Positionen fürs Formular; `fremd`: Netto laut Beleg statt Euro. Brutto steht, wie es gespeichert ist:
 * Netto und Anteil an der Steuer des Satzes, so bleiben 119,00 € zu 7 % auch nach dem Neuöffnen 119,00 €. Eine Entnahme
 * mit Verweis wird die Unterzeile „davon privat“ direkt unter ihrer Position, die dann ihr ganzes Netto trägt
 * (zeilenAusGespeichert).
 */
export function positionenAusDetail(
  positionen: readonly GespeichertePosition[],
  saetze: readonly GespeicherterSatz[],
  fremd: boolean,
  basis: Basis,
): PositionState[] {
  const werte = nettoUndSteuer(positionen, saetze, fremd);
  const inBelegwaehrung = positionen.map((p, i) => ({ ...p, net: werte[i]!.net, tax: werte[i]!.tax }));
  return zeilenAusGespeichert(inBelegwaehrung, fremd).flatMap(({ position: p, anteil }) => {
    const position: PositionState = {
      key: nextPositionKey(),
      category: (p.category ?? "") as ExpenseCategory | "",
      ownAccountId: p.ownAccountId ?? "",
      kost1Id: p.kost1Id ?? "",
      kost2Id: p.kost2Id ?? "",
      description: p.description,
      taxRate: p.taxRate,
      betrag: formatDecimal(basis === "brutto" ? p.net + p.tax : p.net),
      net: p.net,
      parentKey: null,
      // Die eigene Steuer eines Privatanteils ohne Verweis geht mit, solange er sich nicht ändert
      // (docs/adr/privatanteil-rundung.md), wenn mehrere Positionen eines Satzes eine Entnahme teilen
      tax: !fremd && p.category === PRIVATENTNAHME ? p.tax : null,
      prozent: "",
      fest: null,
      privatBetrag: null,
      vorschlag: false,
    };
    if (!anteil) return [position];
    const unterzeile = neuerAnteil(position.key, nextPositionKey(), anteil.prozent, p.taxRate);
    // Ohne ganzen Prozentsatz gilt die Entnahme als Betrag: Er steht im Feld und bleibt, auch wenn sich die Position ändert
    // In Belegwährung ist je Unterzeile nur das Netto gespeichert. Daraus ergibt sich der eingegebene Bruttobetrag.
    const brutto = fremd ? bruttoDerEntnahme({ net: p.net, tax: p.tax }, anteil.fest.net) : anteil.fest.net + anteil.fest.tax;
    const privatBetrag = anteil.prozent ? null : formatDecimal(basis === "brutto" ? brutto : anteil.fest.net);
    return [position, { ...unterzeile, fest: fremd ? { net: anteil.fest.net, tax: null } : anteil.fest, privatBetrag, flaeche: anteil.flaeche }];
  });
}

/**
 * Sätze, deren gespeicherte Steuer als „laut Beleg“ ins Formular kommt: ausgelesen (`ausBeleg`) alle, von Hand erfasst nur
 * eine abweichende. Abweichend ist sie, wenn weder netto (Steuer aus dem Netto des Satzes) noch brutto eingegeben dasselbe
 * herauskäme; brutto heißt: Jede Position ergibt aus Netto plus ihrem Anteil an der Steuer wieder ihr Netto.
 */
export function abweichendeSteuer(
  positionen: readonly GespeichertePosition[],
  saetze: readonly GespeicherterSatz[],
  fremd: boolean,
  ausBeleg: boolean,
): GespeicherterSatz[] {
  const werte = nettoUndSteuer(positionen, saetze, fremd);
  const einzeln = positionen.map((p, i) => ({ ...p, ...werte[i]! }));
  // So, wie das Formular sie zeigt: eine Position samt „davon privat“ hat ihr ganzes Brutto (zeilenAusGespeichert)
  const zusammen = zeilenAusGespeichert(einzeln, fremd).map((z) => z.position);
  // Brutto erfasst, wenn jede Position aus ihrem Brutto wieder ihr Netto ergibt: einzeln gespeichert (Position und
  // Entnahme je für sich) oder so, wie das Formular sie zeigt
  const ausBrutto = (zeilen: readonly { taxRate: BasisPoints; net: Cents; tax: Cents }[], rate: BasisPoints) => {
    const imSatz = zeilen.filter((p) => p.taxRate === rate);
    return imSatz.length > 0 && imSatz.every((p) => nettoAus(p.net + p.tax, rate, "brutto") === p.net);
  };
  return saetze.filter((a) => {
    if (ausBeleg) return true;
    const net = fremd ? (a.originalNet ?? 0) : a.net;
    const tax = fremd ? (a.originalTax ?? 0) : a.tax;
    if (tax === taxOf(net, a.taxRate)) return false;
    return !ausBrutto(einzeln, a.taxRate) && !ausBrutto(zusammen, a.taxRate);
  });
}
