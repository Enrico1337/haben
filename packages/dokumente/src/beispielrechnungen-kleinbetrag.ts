// Kleinbetragsrechnungen ohne Anschrift des Kunden (#3639); Teil von BEISPIELRECHNUNGEN
import { sampleBuyer, sampleDocument, sampleSeller } from "./samples.ts";
import type { InvoiceDocument } from "./types.ts";

/**
 * § 33 UStDV: bis 250 € brutto ohne Anschrift des Leistungsempfängers. In der E-Rechnung bleibt von der Postanschrift des
 * Käufers (BG-8) nur der Ländercode (BT-55), den EN 16931 als einziges Feld darin verlangt (BR-11). Nur ZUGFeRD: XRechnung
 * verlangt weiter die Anschrift (`validateForFormat`)
 */
const ohneAnschrift = { ...sampleBuyer, strasse: "", plz: "", ort: "", email: undefined };
const fachbuch = { description: "Fachbuch", quantity: 1000, unit: "Stk." as const, unitPrice: 1680, taxRate: 1900 as const };

export const KLEINBETRAG: Record<string, InvoiceDocument> = {
  "kleinbetrag-ohne-anschrift-zugferd": sampleDocument({ buyer: ohneAnschrift, lines: [fachbuch] }),
  "kleinbetrag-ohne-strasse-kleinunternehmer-zugferd": {
    ...sampleDocument({ buyer: { ...sampleBuyer, strasse: "" }, lines: [{ ...fachbuch, unitPrice: 1999, taxRate: 0 }], taxTreatment: "kleinunternehmer" }),
    seller: { ...sampleSeller, ustId: undefined },
  },
  "kleinbetrag-ohne-anschrift-storno-zugferd": sampleDocument({ kind: "storno", buyer: ohneAnschrift, lines: [fachbuch] }),
};
