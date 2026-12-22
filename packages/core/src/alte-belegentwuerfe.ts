import { steuerDerBelegpositionen } from "./beleg-positionssteuer.ts";
import { gemischteVorzeichen, ohneAusgewieseneSteuer } from "./document-split.ts";
import { PRIVATENTNAHME } from "./kontenplan.ts";
import { taxIncluded, taxOf, type BasisPoints, type Cents } from "./money.ts";
import { bruttoDerEntnahme, privatanteilInProzent } from "./privatanteile.ts";

interface Position {
  category: string | null;
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  parentId?: number | null;
}
interface Satz {
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
}

/** Plus und Minus im Satz und 0 € Steuer an jeder Position; ohne Entnahme können das auch 0 € laut Beleg sein, die bleiben */
function istOhneSteuer(positionen: readonly Position[], { taxRate, tax }: Satz): boolean {
  const zeilen = positionen.filter((p) => p.taxRate === taxRate);
  const nettos = zeilen.map((p) => p.net);
  if (taxRate === 0 || !gemischteVorzeichen(nettos) || zeilen.some((p) => p.tax !== 0)) return false;
  return zeilen.some((p) => p.category === PRIVATENTNAHME) || !ohneAusgewieseneSteuer(nettos, taxRate, tax);
}

/**
 * Die Steuer des Satzes und der Rundungscent je Position. Gerechnet aus dem Netto weicht die Summe um Cent von der
 * gespeicherten Steuer ab: 9,98 € und 9,99 € haben dasselbe Netto. Die Cent gehen an die Positionen, deren Brutto damit noch
 * dasselbe Netto ergibt, die mit dem größten Rest zuerst. Reichen sie nicht, steht eine Steuer laut Beleg am Satz. Bei 0 €
 * wurde der Beleg stattdessen mit den falsch angezeigten Beträgen noch einmal gespeichert; dann gilt die gerechnete.
 */
function rundungImSatz<S extends Satz>(positionen: readonly Position[], satz: S): { satz: S; cents: Map<number, number> } {
  const ganze = positionen.flatMap((p, i) =>
    p.taxRate === satz.taxRate && p.parentId == null ? [{ i, net: p.net + (positionen.find((kind) => kind.parentId === i + 1)?.net ?? 0) }] : [],
  );
  const gerechnet = ganze.reduce<Cents>((summe, p) => summe + taxOf(p.net, satz.taxRate), 0);
  const fehlt = satz.tax - gerechnet;
  const richtung = Math.sign(fehlt);
  const rest = (net: Cents) => net * satz.taxRate - taxOf(net, satz.taxRate) * 10_000;
  const passend = ganze
    .filter(({ net }) => {
      const brutto = net + taxOf(net, satz.taxRate) + richtung;
      return brutto - taxIncluded(brutto, satz.taxRate) === net;
    })
    .sort((a, b) => richtung * (rest(b.net) - rest(a.net)));
  if (Math.abs(fehlt) <= passend.length) return { satz, cents: new Map(passend.slice(0, Math.abs(fehlt)).map(({ i }) => [i, richtung])) };
  return { satz: satz.tax === 0 ? { ...satz, tax: gerechnet } : satz, cents: new Map() };
}

/**
 * Bis #3608 speicherte Haben bei Plus und Minus im selben Satz 0 € Steuer an jeder Position, das Formular zeigte dann das
 * Netto als Brutto. Solche Entwürfe bekommen ihre Steuer beim Öffnen und Duplizieren wieder: aus dem Netto der ganzen
 * Position, die der Entnahme aus ihrem Anteil daran. Nur für Belege in Euro; in Belegwährung ist je Position keine Steuer
 * gespeichert.
 */
export function mitSteuerJePosition<P extends Position, S extends Satz>(positionen: readonly P[], saetze: readonly S[]): { positionen: P[]; saetze: S[] } {
  const alte = new Map(saetze.filter((satz) => istOhneSteuer(positionen, satz)).map((satz) => [satz.taxRate, rundungImSatz(positionen, satz)]));
  if (alte.size === 0) return { positionen: [...positionen], saetze: [...saetze] };
  const steuern = steuerDerBelegpositionen(
    positionen.map((p, i) => ({ ...p, tax: null, rundungscent: alte.get(p.taxRate)?.cents.get(i) ?? 0 })),
    [...alte.values()].map(({ satz }) => satz),
  );
  positionen.forEach((p, i) => {
    const eltern = (p.parentId ?? 0) - 1;
    if (!positionen[eltern] || !alte.has(p.taxRate)) return;
    const ganz = { net: positionen[eltern].net + p.net, tax: steuern[eltern]! + steuern[i]! };
    steuern[i] = bruttoDerEntnahme(ganz, p.net, privatanteilInProzent(ganz, { net: p.net, tax: steuern[i]! }, true)) - p.net;
    steuern[eltern] = ganz.tax - steuern[i]!;
  });
  return {
    positionen: positionen.map((p, i) => (alte.has(p.taxRate) ? { ...p, tax: steuern[i]! } : p)),
    saetze: saetze.map((satz) => alte.get(satz.taxRate)?.satz ?? satz),
  };
}
