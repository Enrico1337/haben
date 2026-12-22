import { allocateSplitTax, gemischteVorzeichen, type DocumentRateAmount } from "./document-split.ts";
import { PRIVATENTNAHME, type ExpenseCategory } from "./kontenplan.ts";
import { taxOf, type BasisPoints, type Cents } from "./money.ts";

interface Steuerposition {
  key: number;
  net: Cents;
  taxRate: BasisPoints;
  /** Betrieblich, mit Privatanteil oder ganz privat. */
  rang: number;
}

/** Steuer je Satz auf die Positionen verteilen. Jede trägt höchstens einen Rundungscent, bevorzugt
 * die betrieblichen Positionen mit dem größten Rest in Richtung der Differenz. */
export function steuerJePosition(positionen: readonly Steuerposition[]): Map<number, Cents> {
  const steuern = new Map<number, Cents>();
  for (const rate of new Set(positionen.map((p) => p.taxRate))) {
    const satz = positionen.filter((p) => p.taxRate === rate);
    const zeilen = satz.map((p) => {
      const steuer = taxOf(p.net, rate);
      steuern.set(p.key, steuer);
      return { ...p, steuer, rest: p.net * rate - steuer * 10_000 };
    });
    const differenz =
      taxOf(
        satz.reduce((summe, p) => summe + p.net, 0),
        rate,
      ) - zeilen.reduce((summe, z) => summe + z.steuer, 0);
    const richtung = Math.sign(differenz);
    if (!richtung) continue;
    const reihe = zeilen.filter((z) => Math.sign(z.rest) === richtung || (z.net !== 0 && z.rang < 2 && (z.steuer + richtung) * Math.sign(z.net) >= 0));
    reihe.sort((a, b) => a.rang - b.rang || richtung * (b.rest - a.rest));
    for (const z of reihe.slice(0, Math.abs(differenz))) steuern.set(z.key, z.steuer + richtung);
  }
  return steuern;
}

interface Belegposition {
  category: string | null;
  net: Cents;
  taxRate: BasisPoints;
  tax?: Cents | null;
  parentId?: number | null;
  rundungscent?: number;
}

/** Beim Speichern gelten die Steuer laut Beleg und der Anteil der Entnahmen (#1976). Für die
 * Rundung im Formular gehört der abgespaltene Privatanteil wieder zu seiner Ausgangsposition. */
export function steuerDerBelegpositionen(positionen: readonly Belegposition[], euro: readonly DocumentRateAmount[]): Cents[] {
  const gemischt = new Set(
    positionen.map((p) => p.taxRate).filter((rate) => gemischteVorzeichen(positionen.flatMap((p) => (p.taxRate === rate ? [p.net] : [])))),
  );
  // Bei Plus und Minus im Satz (#3608) trägt eine freie Entnahme Rundung und Abweichung mit wie jede andere Position. Ihre
  // gespeicherte Steuer ist schon so verteilt; gälte sie beim nächsten Speichern als fest, verschöbe sich ein Cent
  const feste = (p: Belegposition) => (gemischt.has(p.taxRate) && p.parentId == null ? null : (p.tax ?? null));
  const steuern = allocateSplitTax(
    positionen.map((p) => {
      const tax = feste(p);
      return { category: p.category as ExpenseCategory, taxRate: p.taxRate, net: p.net, ...(tax !== null ? { tax } : {}) };
    }),
    [...euro],
  ).map((p) => p.tax);
  const kinder = new Map(positionen.flatMap((p, i) => (p.parentId == null ? [] : [[p.parentId, i] as const])));
  const ganze = positionen.flatMap((p, i) => {
    if (p.parentId != null) return [];
    const kind = kinder.get(i + 1);
    return [
      {
        key: i,
        taxRate: p.taxRate,
        net: p.net + (kind === undefined ? 0 : positionen[kind]!.net),
        rang: p.category === PRIVATENTNAHME ? 2 : kind === undefined ? 0 : 1,
      },
    ];
  });
  const verteilt = steuerJePosition(ganze);
  // Ohne Zuteilung bleibt der Satz unverteilt, etwa ohne Beträge des Satzes (Abrechnung über einen Zeitraum).
  const verteilteSaetze = new Set(positionen.flatMap((p, i) => (steuern[i] ? [p.taxRate] : [])));
  for (const taxRate of verteilteSaetze) {
    // Freie Entnahmen können untereinander runden. Fest vorgegebene Entnahmen behalten ihren Betrag.
    const satz = ganze.filter((p) => p.taxRate === taxRate);
    const betrieblich = satz.filter((p) => p.rang < 2);
    const frei = satz.filter((p) => p.rang === 2 && feste(positionen[p.key]!) === null);
    // Bei Plus und Minus teilt allocateSplitTax nicht zwischen Betrieb und Entnahme; der Rundungscent einer Position darf
    // deshalb auf beiden Seiten stehen
    const gruppen = gemischt.has(taxRate) ? [[...betrieblich, ...frei]] : [betrieblich, frei];
    for (const gruppe of gruppen) {
      const ziel = gruppe.reduce((summe, p) => summe + steuern[p.key]!, 0);
      // Das eingegebene Brutto unterscheidet z. B. 9,98 und 9,99 bei gleichem Netto von 8,39.
      // Bei einer Steuerkorrektur oder abweichender Entnahme gilt weiterhin der Anteil laut Beleg.
      for (const eingabe of [true, false]) {
        if (eingabe && gruppe.some((p) => positionen[p.key]!.rundungscent === undefined)) continue;
        const teile = gruppe.map((p) => {
          const steuer = eingabe ? taxOf(p.net, p.taxRate) + positionen[p.key]!.rundungscent! : verteilt.get(p.key)!;
          const kind = kinder.get(p.key + 1);
          return steuer - (kind === undefined ? 0 : steuern[kind]!);
        });
        if (teile.some((t, i) => t !== 0 && Math.sign(t) !== Math.sign(positionen[gruppe[i]!.key]!.net))) continue;
        if (teile.reduce((summe, t) => summe + t, 0) !== ziel) continue;
        gruppe.forEach((p, i) => {
          steuern[p.key] = teile[i]!;
        });
        break;
      }
    }
  }
  return steuern;
}
