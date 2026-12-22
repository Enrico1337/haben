import type { Cents } from "./money.ts";
import { rundeBruch } from "./euer-kostenanteile.ts";

/*
 * Zahlungen ans Finanzamt je Betrieb (#484, Stufe 2b). Haben bucht keine KOST1 an diese Zahlungen; die Aufteilung auf die
 * Betriebe ist eine Vorgabe von Haben für die Auswertung, mit der Steuerberatung abzustimmen (die Anleitung zur Anlage EÜR
 * verlangt bei mehreren Betrieben eine Aufteilung „entsprechend der auf den einzelnen Betrieb entfallenden Zahlungen“, sagt aber nicht,
 * wie diese zu bestimmen sind). Die Anteile hängen an einem Konto der Zahlungen: dem Zeitraum
 * einer Voranmeldung, der Sondervorauszahlung eines Jahres oder dem Abschluss eines Jahres. Je Ereignis eines Kontos gilt
 *
 *   zugeordnet_b = Summe der Anteile früherer Ereignisse (b ≠ Rückfall-Betrieb)
 *   rest_b       = ziel_b − zugeordnet_b
 *   offen        = soll − Summe der Zahlungen früherer Ereignisse
 *   anteil_b     = rund(z · rest_b / offen)     (b ≠ Rückfall-Betrieb), der Rückfall-Betrieb trägt den Rest und den Rundungscent
 *
 * Ist z = offen, steht je Betrieb genau rest_b, ohne Rundung; ist offen = 0, ist anteil_b = 0 und der Rückfall-Betrieb trägt alles.
 * Stufe 3 (Anlage EÜR je Betrieb) liest die Zeilen der erstatteten und gezahlten Umsatzsteuer (`euerUstZeilen`) aus diesen Anteilen
 * (`betriebeUstZahlungen`), nicht aus den Kostenanteilen der EÜR.
 */

/** Eine Zahlung oder Erstattung (`z`, ans Finanzamt positiv) oder ihre Aufhebung (`aufhebt`: Zuordnung des Originals) */
export interface UstZahlungEreignis {
  id: string;
  /** Nur die feste Reihenfolge für Teilzahlungen und Rundung (mit `id`), kein Fachdatum */
  createdAt: string;
  aufhebt: string | null;
  z: Cents;
  /** Was das Konto nach diesem Ereignis in Summe verlangt (Voranmeldung: Kz 83; sonst die kumulierten Zahlungen einschließlich `z`) */
  soll: Cents;
  /** Was jeder Betrieb am Konto trägt, ohne den Rückfall-Betrieb */
  ziel: ReadonlyMap<string, Cents>;
  /** Die Anteile, wie eine abgegebene Anlage EÜR sie festhält (Betrieb zu Anteil): Sie ersetzen die Formel; ein Betrieb ohne Eintrag trägt 0 */
  fest?: ReadonlyMap<string, Cents>;
}

/**
 * Die feste Reihenfolge der Ereignisse eines Kontos: erst die mit festen Anteilen (sie sind schon zugeordnet), dann nach `createdAt`, dann `id`;
 * eine Aufhebung mit ihrem Original. So gleicht ein späteres Ereignis, das noch nicht fest ist, den Unterschied aus, auch wenn es früher
 * angelegt wurde als ein festes, und ein Original zählt nie seine eigene Aufhebung als frühere Zahlung.
 */
export function nachReihenfolge<T extends { createdAt: string; id: string; aufhebt: string | null; fest?: unknown }>(liste: readonly T[]): T[] {
  const fest = new Set(liste.filter((e) => e.fest).map((e) => e.id));
  const rang = (e: T) => Number(!fest.has(e.aufhebt ?? e.id));
  return [...liste].sort(
    (a, b) => rang(a) - rang(b) || (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** `betrag · zaehler / nenner`, kaufmännisch gerundet */
function bruchteil(betrag: Cents, zaehler: Cents, nenner: Cents): Cents {
  const [z, n] = nenner < 0 ? [-BigInt(betrag) * BigInt(zaehler), -BigInt(nenner)] : [BigInt(betrag) * BigInt(zaehler), BigInt(nenner)];
  return Number(rundeBruch(z, n));
}

/** Anteil der Betriebe am Konto eines Vorjahres: `betrag` nach dem Anteil `vb` (Zahllast des Betriebs) an `v` (Grundlage); `v ≤ 0` ergibt 0 */
export function vorjahresAnteil(vb: Cents, v: Cents, betrag: Cents): Cents {
  return v <= 0 ? 0 : bruchteil(betrag, vb, v);
}

/**
 * Anteile je Ereignis und Betrieb für die Ereignisse eines Kontos, in der Reihenfolge `nachReihenfolge`. Der Rückfall-Betrieb
 * steht in jedem Ergebnis; die Anteile ergeben zusammen `z`. Eine Aufhebung bekommt die negierten Anteile ihres Originals.
 * Hat ein Ereignis feste Anteile (`fest`), gelten sie für die Betriebe statt der Formel; der Rückfall-Betrieb trägt, was zu `z` fehlt,
 * und die späteren Ereignisse desselben Kontos zählen sie wie jeden früheren Anteil in `zugeordnet`.
 */
export function ustZahlungAnteile(ereignisse: readonly UstZahlungEreignis[], rueckfall: string): Map<string, Map<string, Cents>> {
  const anteile = new Map<string, Map<string, Cents>>();
  const zugeordnet = new Map<string, Cents>();
  const sortiert = nachReihenfolge(ereignisse);
  for (const [i, e] of sortiert.entries()) {
    const anteil = new Map<string, Cents>();
    const original = e.aufhebt ? anteile.get(e.aufhebt) : undefined;
    if (e.fest) {
      for (const [betrieb, betrag] of e.fest) if (betrieb !== rueckfall) anteil.set(betrieb, betrag);
    } else if (original) {
      for (const [betrieb, betrag] of original) if (betrieb !== rueckfall) anteil.set(betrieb, -betrag);
    } else {
      const offen = e.soll - sortiert.slice(0, i).reduce((summe, vorher) => summe + vorher.z, 0);
      for (const [betrieb, ziel] of e.ziel) {
        if (betrieb !== rueckfall) anteil.set(betrieb, offen === 0 ? 0 : bruchteil(e.z, ziel - (zugeordnet.get(betrieb) ?? 0), offen));
      }
    }
    for (const [betrieb, betrag] of anteil) zugeordnet.set(betrieb, (zugeordnet.get(betrieb) ?? 0) + betrag);
    anteil.set(rueckfall, e.z - [...anteil.values()].reduce((s, b) => s + b, 0));
    anteile.set(e.id, anteil);
  }
  return anteile;
}

export interface UstZeile {
  gezahlt: Cents;
  erstattet: Cents;
}

/**
 * Zeilen je Betrieb (Zeile „gezahlt“ und „erstattet“ der Anlage EÜR): ein positiver Anteil geht in `gezahlt`, ein negativer
 * als Betrag in `erstattet`, auch wenn insgesamt gezahlt wird. Eine Aufhebung steht in der Zeile ihres Originals mit
 * umgekehrtem Vorzeichen (#651).
 */
export function ustZeilenJeBetrieb(
  ereignisse: readonly Pick<UstZahlungEreignis, "id" | "aufhebt">[],
  anteile: ReadonlyMap<string, ReadonlyMap<string, Cents>>,
): Map<string, UstZeile> {
  const zeilen = new Map<string, UstZeile>();
  for (const e of ereignisse) {
    for (const [betrieb, betrag] of anteile.get(e.id) ?? []) {
      const zeile = zeilen.get(betrieb) ?? { gezahlt: 0, erstattet: 0 };
      zeilen.set(betrieb, zeile);
      // Die Aufhebung trägt das umgekehrte Vorzeichen ihres Originals, auch wenn ihre Anteile fest sind
      const massgebend = e.aufhebt ? -betrag : betrag;
      if (massgebend > 0) zeile.gezahlt += betrag;
      else if (massgebend < 0) zeile.erstattet -= betrag;
    }
  }
  return zeilen;
}
