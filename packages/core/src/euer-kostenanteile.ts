import { roundHalfAwayFromZero } from "./money.ts";

export interface EuerKostenanteil {
  kost1: string | null;
  kost2: string | null;
  betrag: number;
}

/** Rundet einen Bruch mit positivem Nenner kaufmännisch, bei beiden Vorzeichen symmetrisch. */
export function rundeBruch(zaehler: bigint, nenner: bigint): bigint {
  const absolut = zaehler < 0n ? -zaehler : zaehler;
  const gerundet = (2n * absolut + nenner) / (2n * nenner);
  return zaehler < 0n ? -gerundet : gerundet;
}

/**
 * Verteilt einen bereits gerundeten EÜR-Betrag auf die KOST-Paare seiner Grundlage.
 * Die Differenzen der kumuliert gerundeten Beträge ergeben zusammen genau den Zielbetrag.
 */
export function euerKostenanteile(teile: readonly EuerKostenanteil[] | undefined, ziel: number): EuerKostenanteil[] | undefined {
  if (!teile?.length) return undefined;
  const gesamt = teile.reduce((summe, teil) => summe + BigInt(teil.betrag), 0n);
  return gesamt === 0n ? undefined : kostenstand(teile, gesamt, ziel);
}

/** Zahlungsstand einer gegenläufigen Kostengruppe, deren eigener Saldo kein Verhältnis vorgibt. */
export function saldierterKostenstand(teile: readonly EuerKostenanteil[] | undefined, gesamt: number, bezahlt: number) {
  if (!teile?.length || gesamt === 0 || teile.reduce((summe, teil) => summe + BigInt(teil.betrag), 0n) !== 0n) return undefined;
  return kostenstand(teile, BigInt(gesamt), bezahlt);
}

function kostenstand(teile: readonly EuerKostenanteil[], gesamt: bigint, ziel: number): EuerKostenanteil[] {
  const paare = new Map<string, Omit<EuerKostenanteil, "betrag"> & { betrag: bigint }>();
  for (const { kost1, kost2, betrag } of teile) {
    const schluessel = JSON.stringify([kost1, kost2]);
    paare.set(schluessel, { kost1, kost2, betrag: (paare.get(schluessel)?.betrag ?? 0n) + BigInt(betrag) });
  }

  const nenner = gesamt < 0n ? -gesamt : gesamt;
  const faktor = BigInt(gesamt < 0n ? -ziel : ziel);
  // let: ungerundete Zwischensumme, damit jede Rundung auf dem vollständigen Stand beruht.
  let kumuliert = 0n;
  // let: zuletzt zugeteilter Stand, von dem der Anteil des nächsten KOST-Paars abgezogen wird.
  let zugeteilt = 0n;
  return [...paare.keys()].sort().map((schluessel) => {
    const { kost1, kost2, betrag } = paare.get(schluessel)!;
    kumuliert += betrag;
    const naechsterStand = rundeBruch(faktor * kumuliert, nenner);
    const anteil = naechsterStand - zugeteilt;
    zugeteilt = naechsterStand;
    return { kost1, kost2, betrag: Number(anteil) };
  });
}
/** Die ursprünglichen KOST-Effekte eines vollständig wirksamen, saldierten Journalpostens. */
export function saldierteKostenanteile(teile: readonly EuerKostenanteil[] | undefined, zehntel: number): EuerKostenanteil[] | undefined {
  if (teile?.reduce((summe, teil) => summe + teil.betrag, 0) !== 0) return undefined;
  const wirksam = teile.map((teil) => ({ ...teil, betrag: roundHalfAwayFromZero((teil.betrag * zehntel) / 10) }));
  const rest = -wirksam.reduce((summe, teil) => summe + teil.betrag, 0);
  if (rest) wirksam.push({ kost1: null, kost2: null, betrag: rest });
  return wirksam;
}
