/**
 * Gründe eines Vorschlags, an denen mehr hängt als die Anzeige: `eindeutigeRechnungszahlung` (matching-eindeutig.ts)
 * liest an ihnen ab, ob ein Vorschlag den Posten beim Namen nennt. Die Texte stehen so in der Begründung der Bankliste.
 */
export const GRUND_BETRAG_EXAKT = "Betrag stimmt exakt";
export const GRUND_RECHNUNGSNUMMER = "Rechnungsnummer im Verwendungszweck";
export const GRUND_KORREKTURNUMMER = "Nummer der Korrektur im Verwendungszweck";
export const GRUND_VERWENDUNGSZWECK = "Verwendungszweck der Rechnung";
export const GRUND_ZEITRAUM = "Zeitraum im Verwendungszweck";
/** Referenz einer Überweisung oder Lastschrift aus Haben im Umsatz */
export const grundReferenz = (referenz: string) => `Überweisung aus Haben (${referenz})`;
export const grundBestellnummer = (nummer: string) => `Bestellnummer im Verwendungszweck (${nummer})`;

const REFERENZ = grundReferenz("");
const BESTELLNUMMER = grundBestellnummer("");
const anfang = (muster: string) => muster.slice(0, muster.indexOf("(") + 1);

/** Ob der Grund eine Referenz aus Haben nennt (EndToEndId einer Überweisung oder Lastschrift) */
export const istGrundReferenz = (grund: string) => grund.startsWith(anfang(REFERENZ));

/** Ob der Grund den Posten beim Namen nennt: Nummer, Verwendungszweck, Zeitraum, Referenz oder Bestellnummer */
export function nenntPosten(grund: string): boolean {
  return (
    grund === GRUND_RECHNUNGSNUMMER ||
    grund === GRUND_KORREKTURNUMMER ||
    grund === GRUND_VERWENDUNGSZWECK ||
    grund === GRUND_ZEITRAUM ||
    istGrundReferenz(grund) ||
    grund.startsWith(anfang(BESTELLNUMMER))
  );
}
