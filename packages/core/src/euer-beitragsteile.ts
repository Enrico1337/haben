import type { EuerAusJournal, EuerKontoZeile } from "./journal-euer.ts";
import type { EuerLineKey } from "./euer.ts";
import type { Cents } from "./money.ts";

/*
 * Ein Beitrag einer Buchung zur EÜR (EuerAusJournal mit Konten) in Teile je Zeile, Konto und Kostenstelle. Der Kontennachweis gibt die
 * belegte Zuordnung vor; was er je Zeile nicht erklärt, bleibt als Rest ohne Konto und Kostenstelle. Gemeinsame Grundlage der EÜR je
 * Kostenstelle (#2829) und der EÜR je Betrieb (#484, Stufe 3).
 */

export interface BeitragsTeil<K extends EuerKontoZeile = EuerLineKey> {
  key: K;
  betrag: Cents;
  /** Konto der Buchungszeile; null beim Rest ohne Konto */
  konto: string | null;
  kost1: string | null;
  kost2: string | null;
}

const NICHT_ABZIEHBAR = ["bewirtungNichtAbziehbar", "geschenkeNichtAbziehbar", "gewerbesteuerNichtAbziehbar"] as const;
const istNichtAbziehbar = (key: EuerKontoZeile) => (NICHT_ABZIEHBAR as readonly string[]).includes(key);

/** Die Teile eines Beitrags; die nicht abziehbaren Teile (nachrichtlich, kein Gewinn) nur mit `mitNichtAbziehbar` */
export function beitragsTeile(beitrag: EuerAusJournal, mitNichtAbziehbar?: false): BeitragsTeil[];
export function beitragsTeile(beitrag: EuerAusJournal, mitNichtAbziehbar: true): BeitragsTeil<EuerKontoZeile>[];
export function beitragsTeile(beitrag: EuerAusJournal, mitNichtAbziehbar = false): BeitragsTeil<EuerKontoZeile>[] {
  const teile: BeitragsTeil<EuerKontoZeile>[] = [];
  const kontensummen = new Map<EuerKontoZeile, Cents>();
  for (const konto of beitrag.konten ?? []) {
    if (!mitNichtAbziehbar && istNichtAbziehbar(konto.zeile)) continue;
    kontensummen.set(konto.zeile, (kontensummen.get(konto.zeile) ?? 0) + konto.betrag);
    for (const teil of konto.kostenanteile ?? [{ kost1: null, kost2: null, betrag: konto.betrag }]) {
      if (teil.betrag !== 0) teile.push({ key: konto.zeile, betrag: teil.betrag, konto: konto.konto, kost1: teil.kost1, kost2: teil.kost2 });
    }
  }
  const gesamt: [EuerKontoZeile, Cents][] = Object.entries(beitrag.zeilen) as [EuerLineKey, Cents][];
  if (mitNichtAbziehbar) for (const key of NICHT_ABZIEHBAR) gesamt.push([key, beitrag[key]]);
  for (const [key, betrag] of gesamt) {
    const rest = betrag - (kontensummen.get(key) ?? 0);
    if (rest !== 0) teile.push({ key, betrag: rest, konto: null, kost1: null, kost2: null });
  }
  return teile;
}
