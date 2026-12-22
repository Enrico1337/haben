import { countryName } from "./format.ts";
import { TEXTS, type Texts } from "./i18n.ts";
import type { MetaZeile } from "./format.ts";
import type { Address, Buyer, DeliveryAddress, Seller } from "./types.ts";

/** Anschriften auf den Belegen: Zeilen einer Anschrift, Absenderzeile und Empfängerblock */

/** `inland`: Land des Ausstellers (BT-40); eine Anschrift dort bekommt keine Länderzeile */
export function addressLines(address: Address, inland: string, t: Texts = TEXTS.de): string[] {
  // Der Adresszusatz (Abteilung, c/o) steht vor der Straße (#914). Leere Felder ergeben keine Zeile: Eine Kleinbetragsrechnung
  // kommt ohne Anschrift des Kunden aus, auf dem Beleg steht dann nur, was am Kontakt steht (#3639)
  const lines = [address.adresszusatz, address.strasse, `${address.plz} ${address.ort}`.trim()].filter((zeile): zeile is string => !!zeile?.trim());
  if (address.land.toUpperCase() !== inland.toUpperCase()) lines.push(countryName(address.land, t.countryLocale).toUpperCase());
  return lines;
}

/** Kleine Absenderzeile über dem Anschriftfeld; der Adresszusatz der Firma (c/o) steht zwischen Name und Straße (#923) */
export function senderLine(seller: Seller): string {
  return [seller.name, ...(seller.adresszusatz ? [seller.adresszusatz] : []), seller.strasse, `${seller.plz} ${seller.ort}`].join(" · ");
}

/**
 * Empfängerblock aller Belege, eine Zeile je Eintrag: Name des Käufers, bei einem Ansprechpartner „z. Hd. …“ (#424),
 * dann die Anschrift. Die Zeile kommt als Eintrag im Feld `recipient` bei jeder Vorlage an, auch bei eigenen.
 */
export function recipientLines(buyer: Buyer, inland: string, t: Texts = TEXTS.de): string[] {
  return [buyer.name, ...(buyer.ansprechpartner ? [t.attention(buyer.ansprechpartner.name)] : []), ...addressLines(buyer, inland, t)];
}

/**
 * Abweichende Lieferanschrift (#913) auf Rechnung, Angebot, Auftragsbestätigung und Lieferschein: als Zeile im Kopfblock
 * (meta, Gruppe „referenz“), die jedes Layout schon setzt, und als Block für eigene Layouts, die sie neben die Anschrift
 * stellen wollen. Ohne abweichende Anschrift nichts.
 */
export function deliveryAddressData(address: DeliveryAddress | undefined, inland: string, t: Texts = TEXTS.de) {
  if (!address) return { meta: [] as MetaZeile[], deliveryAddress: null };
  const lines = [address.name, ...addressLines(address, inland, t)];
  return {
    meta: [{ label: t.deliveryAddress, value: lines.join(", "), group: "referenz" as const }],
    deliveryAddress: { label: t.deliveryAddress, lines },
  };
}
