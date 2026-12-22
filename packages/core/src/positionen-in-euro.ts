import { bruttoAnteileGruppe, type NettoSteuer, type Privatanteil } from "./beleg-anteile.ts";
import { allocateSplitTax, gemischteVorzeichen, ohneAusgewieseneSteuer, steuerBeiPlusUndMinus } from "./document-split.ts";
import { PRIVATENTNAHME, type ExpenseCategory } from "./kontenplan.ts";
import type { BasisPoints, Cents } from "./money.ts";
import { flaechenSatz, type Allocation } from "./privatanteil-flaeche.ts";
import { bruttoDerEntnahme, privatanteilInProzent } from "./privatanteile.ts";
import { distribute } from "./rabatt.ts";

type Position = {
  category: string | null;
  taxRate: BasisPoints;
  net: Cents;
  tax?: Cents | null;
  originalNet?: Cents | null;
  parentId?: number | null;
  allocation?: Allocation | null;
};
type Satz = NettoSteuer & { taxRate: BasisPoints };

type Steuerzeile = { net: Cents; platz: number; parentId?: number | null | undefined };

/** Für Gleichstände gilt die Formularreihenfolge: jede Entnahme direkt hinter ihrer Ausgangsposition. */
const formularplatz = (z: Steuerzeile) => (z.parentId == null ? 2 * z.platz : 2 * z.parentId + 1);

/**
 * Steuer eines Satzes in Belegwährung je gespeicherter Zeile. Der Rest nach dem Abschneiden geht an den größten
 * Nettobetrag; bei Plus und Minus im Satz trägt jede Zeile die Steuer ihres Nettos (#3608), sofern der Beleg eine ausweist.
 */
export function verteileSteuerLautBeleg(summe: Cents, zeilen: readonly Steuerzeile[], taxRate: BasisPoints): Cents[] | null {
  const nettos = zeilen.map((z) => z.net);
  if (gemischteVorzeichen(nettos)) {
    if (ohneAusgewieseneSteuer(nettos, taxRate, summe)) return nettos.map(() => 0);
    return steuerBeiPlusUndMinus(
      nettos.map((net) => ({ net })),
      taxRate,
      summe,
    );
  }
  const basis = zeilen.reduce((summe, z) => summe + z.net, 0);
  if (basis === 0) return null;
  const roh = zeilen.map((z) => Math.trunc((summe * z.net) / basis));
  const groesste = zeilen.reduce((best, z, i) => {
    const bisher = zeilen[best]!;
    if (Math.abs(z.net) === Math.abs(bisher.net)) return formularplatz(z) < formularplatz(bisher) ? i : best;
    return Math.abs(z.net) > Math.abs(bisher.net) ? i : best;
  }, 0);
  roh[groesste]! += summe - roh.reduce((a, b) => a + b, 0);
  return roh;
}

/**
 * Eine abgespaltene Entnahme behält ihre eigene Steuer, die übrigen Positionen teilen sich den Rest (#1976). Weist der Beleg
 * bei Plus und Minus im Satz keine Steuer aus, bleibt es an jeder Position bei 0 €, anders als bei Belegen in Euro auch neben
 * einer Entnahme (allocateSplitTax): In Fremdwährung sucht das Formular nicht nach Entwürfen von vor #3608.
 */
export function mitSatzsteuer<P extends Position>(positionen: readonly P[], saetze: readonly Satz[]): (Omit<P, "tax"> & { tax: Cents })[] {
  const verteilt = allocateSplitTax(
    positionen.map((p) => ({ category: p.category as ExpenseCategory, taxRate: p.taxRate, net: p.net, ...(p.tax != null ? { tax: p.tax } : {}) })),
    [...saetze],
  );
  const ohneSteuer = saetze.filter(({ taxRate, tax }) => {
    const nettos = positionen.flatMap((p) => (p.taxRate === taxRate ? [p.net] : []));
    return gemischteVorzeichen(nettos) && ohneAusgewieseneSteuer(nettos, taxRate, tax);
  });
  return positionen.map((p, i) => ({ ...p, tax: ohneSteuer.some((satz) => satz.taxRate === p.taxRate) ? 0 : verteilt[i]!.tax }));
}

/** Wie sich der private Anteil einer verknüpften Entnahme bestimmt; null, wenn sie die ganze Position ist oder nichts */
function anteilDerEntnahme(position: Position, original: NettoSteuer, privateSteuer: Cents): Privatanteil | null {
  const net = position.originalNet ?? position.net;
  if (position.allocation) return { prozent: flaechenSatz(position.allocation).privat };
  if (!original.net || net === original.net) return null;
  const prozent = privatanteilInProzent(original, { net, tax: privateSteuer }, true);
  return prozent !== null ? { prozent } : { teil: bruttoDerEntnahme(original, net), gesamt: original.net + original.tax };
}

/** Die ganze Position als Entnahme, sofern sie es ist: bei Netto 0 nichts, sonst ihr ganzer Eurobetrag */
function ganzeEntnahme(position: Position, original: NettoSteuer, euro: NettoSteuer): NettoSteuer | null {
  const net = position.originalNet ?? position.net;
  if (!original.net || net === original.net) return net === 0 ? { net: 0, tax: 0 } : euro;
  return null;
}

/**
 * Erst die Beträge des Satzes auf die ganzen Positionen verteilen, dann eine verknüpfte Entnahme nach B2 vom Euro-Brutto
 * abspalten. Für freie Entnahmen gilt weiter die Verteilung nach Netto (#2470, docs/adr/privatanteil-rundung.md).
 */
export function positionenInEuro<P extends Position>(positionen: readonly P[], saetze: readonly (Satz & { originalTax: Cents | null })[]) {
  const ergebnis = positionen.map((p): Omit<P, "net" | "tax"> & { net: Cents; tax: Cents | null } => ({ ...p, net: 0, tax: null }));
  const lautBeleg = (i: number) => positionen[i]!.originalNet ?? positionen[i]!.net;
  for (const satz of saetze) {
    const indices = positionen.flatMap((p, i) => (p.taxRate === satz.taxRate ? [i] : []));
    const kinder = new Map<number, number>();
    for (const i of indices) {
      const p = positionen[i]!;
      const ziel = (p.parentId ?? 0) - 1;
      const eltern = positionen[ziel];
      if (p.category === PRIVATENTNAHME && eltern && eltern.taxRate === satz.taxRate && eltern.category !== PRIVATENTNAHME && !kinder.has(ziel))
        kinder.set(ziel, i);
    }
    const verknuepft = new Set(kinder.values());
    const gruppen = indices.filter((i) => !verknuepft.has(i));
    const gewichte = gruppen.map((i) => lautBeleg(i) + (kinder.has(i) ? lautBeleg(kinder.get(i)!) : 0));
    const netto = distribute(satz.net, gewichte);
    const steuer = distribute(satz.tax, gewichte);
    const belegsteuer = verteileSteuerLautBeleg(
      satz.originalTax ?? 0,
      indices.map((i) => ({ net: lautBeleg(i), platz: i + 1, parentId: positionen[i]!.parentId })),
      satz.taxRate,
    );
    const steuerDerZeile = new Map(indices.map((i, k) => [i, belegsteuer?.[k] ?? 0]));
    const verbunden = gruppen.flatMap((i, k) => {
      ergebnis[i]!.net = netto[k]!;
      const kind = kinder.get(i);
      if (kind === undefined) return [];
      const privateSteuer = steuerDerZeile.get(kind)!;
      const original = { net: gewichte[k]!, tax: steuerDerZeile.get(i)! + privateSteuer };
      return [{ eltern: i, kind, original, privateSteuer, euro: { net: netto[k]!, tax: steuer[k]! } }];
    });
    // Die verknüpften Entnahmen dieses Satzes runden je privatem Anteil gemeinsam (#3035): einmal aus der Summe des
    // Anteils, nicht je Position; ein anderer Anteil rundet für sich
    const gruppe = verbunden.flatMap((z) => {
      const anteil = anteilDerEntnahme(positionen[z.kind]!, z.original, z.privateSteuer);
      return anteil === null ? [] : [{ ...z, anteil }];
    });
    const geteilt = bruttoAnteileGruppe(gruppe.map((z) => ({ betrag: z.euro, anteil: z.anteil })));
    const privat = new Map(gruppe.map((z, k) => [z.kind, geteilt[k]!.private]));
    for (const z of verbunden) {
      const teil = privat.get(z.kind) ?? ganzeEntnahme(positionen[z.kind]!, z.original, z.euro) ?? { net: 0, tax: 0 };
      ergebnis[z.eltern]!.net -= teil.net;
      Object.assign(ergebnis[z.kind]!, teil);
    }
  }
  return mitSatzsteuer(ergebnis, saetze);
}
