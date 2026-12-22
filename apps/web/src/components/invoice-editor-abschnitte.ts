import { parseExchangeRate } from "@haben/core";
import { formatDate } from "../lib/format.ts";
import type { InvoiceFormat } from "../lib/invoice.ts";

// Die Abschnitte des Rechnungs- und Angebotseditors, die eingeklappt stehen (#2457, #355): was in ihrer Überschrift steht, wann sie
// von selbst offen sind und welcher Fehler an welchem Feld welchen aufklappt. Ohne React, damit es sich prüfen lässt.

export type EditorAbschnitt = "zahlung" | "steuer" | "bezug" | "dokument" | "plan" | "anhaenge" | "rabatt";

/**
 * Anker-IDs der Überschriften, eindeutig auf der Seite: Sie benennen den Bereich (`aria-labelledby`), und über sie findet
 * der Fokus den Bereich eines Felds mit Fehler. Die Anhänge vergeben ihre ID selbst und haben keine Felder im Formular.
 */
export const ABSCHNITT_ID = {
  zahlung: "editor-zahlung",
  steuer: "editor-steuer",
  bezug: "editor-bezug",
  dokument: "editor-dokument",
  plan: "plan-heading",
  rabatt: "invoice-rabatt-heading",
} as const;

/** Kurznamen der E-Rechnungsformate für die Überschrift; die Auswahl nennt sie ausführlich (`FORMAT_LABEL`) */
export const FORMAT_KURZ: Record<InvoiceFormat, string> = { zugferd: "ZUGFeRD", "xrechnung-cii": "XRechnung (CII)", "xrechnung-ubl": "XRechnung (UBL)" };

export const ZAHLUNGSART = { ueberweisung: "Überweisung", lastschrift: "SEPA-Lastschrift", bereits_bezahlt: "Bereits bezahlt" } as const;

/** Was gesetzt ist, mit Komma getrennt; Leeres fällt weg */
const liste = (teile: readonly (string | false | null | undefined)[]) => teile.filter(Boolean).join(", ");

/** Zahlung in der Überschrift: „Überweisung, 14 Tage, fällig 23.12.2026, Skonto“; das Angebot hat nur das Zahlungskonto */
export function zahlungKurz(werte: {
  rechnung: boolean;
  zahlungsart: keyof typeof ZAHLUNGSART;
  tage: number | string;
  faellig: string | null;
  skonto: boolean;
  factoring?: boolean;
}): string {
  if (!werte.rechnung) return "";
  if (werte.zahlungsart === "bereits_bezahlt") return ZAHLUNGSART.bereits_bezahlt;
  // Nur ein Ziel, das der Editor liest; bei einem leeren oder ungültigen steht der Fehler am Feld
  const tage = /^\d+$/.test(String(werte.tage).trim()) ? Number(String(werte.tage).trim()) : null;
  return liste([
    ZAHLUNGSART[werte.zahlungsart],
    tage !== null && (tage === 1 ? "1 Tag" : `${tage} Tage`),
    werte.faellig && `fällig ${formatDate(werte.faellig)}`,
    werte.skonto && "Skonto",
    werte.factoring && "abweichender Zahlungsempfänger",
  ]);
}

/** Steuer und Währung: „Inland: Regulär (19 %, 7 % oder 0 %), USD (Kurs 1,0812)“ */
export function steuerKurz(werte: { behandlung: string; waehrung: string | null; kurs: string; grundstueck: boolean; arbeitskosten: boolean }): string {
  const code = werte.waehrung?.trim().toUpperCase();
  // Nur ein Kurs, den der Editor liest; bei einem ungültigen steht der Fehler am Feld
  const kurs = parseExchangeRate(werte.kurs) ? werte.kurs.trim() : "";
  return liste([
    werte.behandlung,
    code && code !== "EUR" && (kurs ? `${code} (Kurs ${kurs})` : code),
    werte.grundstueck && "Leistung am Grundstück",
    werte.arbeitskosten && "Arbeitskosten ausgewiesen",
  ]);
}

/** Bezüge des Kunden und Lieferanschrift: „Bestellnr. 4500012345, Lieferanschrift“ */
export function bezugKurz(werte: { buyerOrderReference: string; sellerOrderReference: string; despatchAdviceReference: string; delivery: boolean }): string {
  const nummer = (titel: string, wert: string) => wert.trim() && `${titel} ${wert.trim()}`;
  return liste([
    nummer("Bestellnr.", werte.buyerOrderReference),
    nummer("Auftragsnr.", werte.sellerOrderReference),
    nummer("Lieferschein", werte.despatchAdviceReference),
    werte.delivery && "Lieferanschrift",
  ]);
}

/** Rechnungsart, E-Rechnung und Sprache: „Abschlagsrechnung, ZUGFeRD, Anhänge in der E-Rechnung, Deutsch“; beim Angebot (`art` null) nur die Sprache */
export function dokumentKurz(werte: { art: string | null; format: InvoiceFormat | null; anhaengeImXml: boolean; language: "de" | "en" }): string {
  return liste([
    werte.art,
    werte.format && FORMAT_KURZ[werte.format],
    werte.anhaengeImXml && "Anhänge in der E-Rechnung",
    werte.language === "en" ? "Englisch" : "Deutsch",
  ]);
}

const zaehle = (anzahl: number, einzahl: string, mehrzahl: string) => (anzahl === 0 ? "" : `${anzahl} ${anzahl === 1 ? einzahl : mehrzahl}`);
export const planKurz = (zeilen: number): string => zaehle(zeilen, "Teil", "Teile");
export const anhaengeKurz = (dateien: number): string => zaehle(dateien, "Datei", "Dateien");

/**
 * Die Felder je Abschnitt, wie die Prüfung im Browser (`editorFieldErrors`) und der Server sie nennen: Bei einer Zod-Prüfung
 * ist es der Pfad des Fehlers (`felder` am UserError, lib/format.ts), nie der Meldungstext. Beim Server heißt die Anschrift
 * `deliveryAddress`, im Browser `delivery…` je Feld.
 */
const FELDER = {
  zahlung: /^(term|paymentTermDays|paymentMethod|paidVia|paidOn|mandateId|bankverbindungId|factoring\w*|skonto\w*)$/,
  steuer: /^(tax|taxTreatment|taxDetails|exemption\w*|currency|exchangeRate|exchangeRateDate|propertyRetention|arbeitskosten\w*)$/,
  bezug: /^(buyerOrderReference|sellerOrderReference|despatchAdviceReference|delivery\w*)$/,
  dokument: /^(variant|advanceType|format|attachmentsInEInvoice|language)$/,
  plan: /^(plan|paymentPlan\w*)$/,
  rabatt: /^discount$/,
} as const;

/**
 * Die Abschnitte, in denen ein Fehler liegt, je mit dem ersten Feld, in der Reihenfolge der Meldung. Der Server nennt die
 * Pfadteile flach (`issueFelder`): Der Rabatt einer Position (`lines.0.discount`) und der Gesamtrabatt (`discount`) lassen sich
 * nicht unterscheiden. shortcut: `discount` öffnet immer den Gesamtrabatt, auch bei einem Fehler allein an einer Position;
 * lieber zu viel öffnen als einen Fehler verbergen. Eine saubere Trennung bräuchte den vollen Pfad im UserError.
 */
export function abschnitteFuerFelder(felder: readonly string[]): { abschnitt: keyof typeof FELDER; feld: string }[] {
  const treffer: { abschnitt: keyof typeof FELDER; feld: string }[] = [];
  for (const feld of felder) {
    for (const abschnitt of Object.keys(FELDER) as (keyof typeof FELDER)[]) {
      if (FELDER[abschnitt].test(feld) && !treffer.some((t) => t.abschnitt === abschnitt)) treffer.push({ abschnitt, feld });
    }
  }
  return treffer;
}
