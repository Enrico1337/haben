import { liquiditaetsVorschau, type Cents, type Horizont, type Vorschau } from "@haben/core";
import { abschlaegePosten } from "./abschlaege.ts";
import { darlehenPosten } from "./darlehen.ts";
import { dauerbelegPosten } from "./dauerbelege.ts";
import { kontostaende, type Kontostaende } from "./konten.ts";
import { ladeKontext } from "./kontext.ts";
import { lohnPostenLaden, type LohnSchalter } from "./lohn.ts";
import { nachzahlungenPosten } from "./nachzahlung.ts";
import { offenePostenPosten } from "./offene-posten.ts";
import { umsatzsteuerPostenLaden } from "./umsatzsteuer.ts";
import { vorauszahlungPosten } from "./vorauszahlungen.ts";
import { wiederkehrendPosten } from "./wiederkehrend.ts";

export type { LohnSchalter };

export interface LiquiditaetsBericht {
  vorschau: Vorschau;
  konten: Kontostaende;
  /** Aus den Firmendaten; null = keine Warnung */
  mindestbestand: Cents | null;
  /**
   * Was in der Vorschau fehlt, für den Hinweiskasten der Seite, etwa Einkommensteuer-Vorauszahlungen ohne zugeordnete
   * Zahlung, ein Darlehen ohne zugeordnete Rate, der Lohn eines Teilmonats, Abschläge ohne Leistungszeitraum oder eine
   * Steuerberechnung ohne Angaben
   */
  hinweise: string[];
  /** Schalter „Lohn in der Liquiditätsvorschau“ für die Karte unten auf der Seite */
  lohn: LohnSchalter;
  /** Schalter „Zahlungsverhalten einrechnen“ für die Karte unten auf der Seite */
  zahlungsverhalten: boolean;
}

/**
 * Liquiditätsvorschau für die Seite Auswertungen › Liquidität (#1381): Kontostände plus offene Posten, Abschläge aus
 * Zahlungsplänen, künftige Dauerbelege und wiederkehrende Rechnungen, Vorauszahlungen, Nachzahlungen der Vorjahre,
 * Darlehensraten, Löhne mit Lohnsteuer und Beiträgen und die Umsatzsteuer der noch nicht abgegebenen Zeiträume. Rechnet nur, bucht nichts. `ueberfaellige: false`
 * lässt überfällige Forderungen weg, `skonto: true` nimmt Verbindlichkeiten zum Skonto-Termin (#2538).
 */
export async function liquiditaetsvorschau(
  heute: string,
  horizont: Horizont,
  { ueberfaellige = true, skonto = false }: { ueberfaellige?: boolean; skonto?: boolean } = {},
): Promise<LiquiditaetsBericht> {
  const k = await ladeKontext(heute, horizont);
  // Nacheinander: jeder Adapter stellt mehrere Abfragen, gleichzeitig belegten sie den Pool
  const konten = await kontostaende(heute);
  const darlehen = await darlehenPosten(k);
  const lohn = await lohnPostenLaden(k);
  const vorauszahlungen = await vorauszahlungPosten(k);
  const abschlaege = await abschlaegePosten(k);
  const nachzahlungen = await nachzahlungenPosten(k);
  const posten = [
    ...(await offenePostenPosten(k, { ueberfaellige, skonto })),
    ...abschlaege.posten,
    ...(await dauerbelegPosten(k)),
    ...(await wiederkehrendPosten(k)),
    ...vorauszahlungen.posten,
    ...nachzahlungen.posten,
    ...darlehen.posten,
    ...lohn.posten,
  ];
  // Die Umsatzsteuer rechnet mit der Steuer der übrigen Posten
  const umsatzsteuer = await umsatzsteuerPostenLaden(k, posten);
  const vorschau = liquiditaetsVorschau({ heute, horizont, start: konten.bestand, posten: [...posten, ...umsatzsteuer] });
  return {
    vorschau,
    konten,
    mindestbestand: k.mindestbestand,
    hinweise: [...vorauszahlungen.hinweise, ...darlehen.hinweise, ...lohn.hinweise, ...abschlaege.hinweise, ...nachzahlungen.hinweise],
    lohn: lohn.schalter,
    zahlungsverhalten: k.zahlungsverhalten,
  };
}
