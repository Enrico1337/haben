import { INVOICE_PAYMENT_METHODS, PRICE_MODES, TAX_TREATMENT_KEYS, inBasisPoints, inCents, inMillis } from "@haben/core";
import type { DeliveryAddress } from "@haben/dokumente";
import { z } from "zod";
import { paymentsSchema } from "./zahlungen-schema.ts";
import { draftSchema, externalReferenceSchema } from "../rechnungen/index.ts";

/*
 * Schemas der REST-API: Eingaben, Antworten und Fehler. Die Eingaben bauen auf den Schemas der Module auf (contactSchema in
 * contacts-schemas.ts, draftSchema), damit die API genau so prüft wie die Oberfläche; aus allen zusammen entsteht die OpenAPI-Beschreibung
 * (openapi.ts). Die Tests prüfen die Antworten gegen die Antwort-Schemas, damit die Beschreibung stimmt.
 *
 * Geld in ganzen Cent, Steuersätze in Basispunkten (1900 = 19 %), Mengen in Tausendsteln (1 Stück = 1000), wie überall
 * in Haben.
 */

/** Benannte Schemas für components/schemas der OpenAPI-Beschreibung: Eingaben als Eingabe-, Antworten als Ausgabetyp */
export const requestSchemas = z.registry<{ id: string }>();
export const responseSchemas = z.registry<{ id: string }>();

export const CENTS = "Betrag in ganzen Cent (Euro), z. B. 5712 = 57,12 €";
export const isoDate = z.iso.date();
export const timestamp = z.iso.datetime({ offset: true }).describe("Zeitpunkt nach ISO 8601");

// ── Fehler ────────────────────────────────────────────────────────────────────

export const ERROR_CODES = [
  "unauthorized",
  "forbidden",
  "not_found",
  "method_not_allowed",
  "invalid_json",
  "invalid_multipart",
  "unsupported_media_type",
  "payload_too_large",
  "validation_failed",
  "conflict",
  "unprocessable",
  "rate_limited",
  "internal_error",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const errorSchema = z
  .object({
    error: z.object({
      code: z.enum(ERROR_CODES).describe("Maschinenlesbare Art des Fehlers"),
      message: z.string().describe("Meldung auf Deutsch, für Menschen"),
      issues: z
        .array(z.object({ path: z.string().describe("Feld mit Punkten, z. B. lines.0.quantity"), message: z.string() }))
        .optional()
        .describe("Nur bei validation_failed: was an welchem Feld nicht stimmt"),
      existingId: z.uuid().optional().describe("Nur bei conflict wegen einer Dublette: der vorhandene Datensatz"),
    }),
  })
  .register(responseSchemas, { id: "Error" });

// ── Listen ────────────────────────────────────────────────────────────────────

export const pageQuery = {
  limit: z.coerce.number().int().min(1).max(500).default(100).describe("Höchstens so viele Einträge, 1 bis 500"),
  offset: z.coerce.number().int().min(0).default(0).describe("So viele Einträge überspringen"),
};

export const page = <T extends z.ZodType>(item: T) =>
  z.object({
    data: z.array(item),
    total: z.number().int().describe("Anzahl aller Treffer, unabhängig von limit und offset"),
    limit: z.number().int(),
    offset: z.number().int(),
  });

// ── Rechnungen ────────────────────────────────────────────────────────────────

const draftFields = draftSchema.shape;
// Positionsrabatte und Kostenstellen bleiben der Oberfläche vorbehalten, wie Abschlags- und Schlussrechnung
// Den Bezug zur Auftragsbestätigung setzt nur POST /auftragsbestaetigungen/{id}/rechnung (#2828)
const lineFields = draftFields.lines.element.omit({ discount: true, confirmationPosition: true, kost1Id: true, kost2Id: true }).shape;

export const lineInputSchema = z
  .object({
    ...lineFields,
    // Die Felder kommen aus @haben/core (zod/mini) und kennen kein .describe; z.describe als Prüfung gibt es für beide
    quantity: lineFields.quantity.check(z.describe("Menge in Tausendsteln: 1 Stück = 1000, 1,5 Stunden = 1500")),
    unit: lineFields.unit.check(
      z.describe("Einheit: Std., Tag, Monat, Stk., Psch., km oder die Bezeichnung einer eigenen Einheit (Einstellungen › Rechnungen › Einheiten)"),
    ),
    unitPrice: lineFields.unitPrice.check(z.describe("Einzelpreis in Cent, netto oder brutto je nach priceMode")),
    taxRate: lineFields.taxRate.check(z.describe("Steuersatz in Basispunkten: 1900 = 19 %, 700 = 7 %, 0")),
    detail: lineFields.detail.describe("Mehrzeiliger Text unter der Bezeichnung (BT-154)"),
    itemNumber: lineFields.itemNumber.describe("Artikelnummer des Verkäufers (BT-155); leer = keine"),
    arbeitskosten: lineFields.arbeitskosten.describe(
      "Arbeits-, Maschinen- und Fahrtkosten (§ 35a EStG); ihr Anteil steht dann unter den Summen und im XML. Fehlt = nein",
    ),
    heading: lineFields.heading.describe("Überschrift als eigene Zeile über der Position im PDF; leer = keine"),
    subtotalAfter: lineFields.subtotalAfter.describe("Zwischensumme nach der Position im PDF: Beträge seit der vorigen. Fehlt = nein"),
    hidePrice: lineFields.hidePrice.describe(
      "Einzelpreis, Betrag und Rabatt im PDF leer; die E-Rechnung (XML) nennt nur die Pauschale der Positionen ohne Preis bis zur nächsten Überschrift oder Zwischensumme, je Steuersatz. Fehlt = nein",
    ),
  })
  .strict()
  .register(requestSchemas, { id: "InvoiceLineInput" });

/**
 * Felder eines Entwurfs, die die API annimmt. Den Bezug auf ein Angebot setzt nur POST /angebote/{id}/rechnung (#2432);
 * Abschlags- und Schlussrechnung, abzuziehende Abschläge, Storno und Korrektur bleiben der Oberfläche vorbehalten.
 */
const draftApiFields = {
  contactId: draftFields.contactId.describe("Kontakt aus /kontakte; null = noch ohne Kunde"),
  issueDate: draftFields.issueDate.describe("Rechnungsdatum JJJJ-MM-TT, Vorgabe heute"),
  serviceFrom: draftFields.serviceFrom,
  serviceTo: draftFields.serviceTo,
  replacesInvoiceId: draftFields.replacesInvoiceId.describe("Rechnungsaustausch: UUID der bereits stornierten Rechnung; null entfernt den Bezug"),
  paymentTermDays: draftFields.paymentTermDays.describe("Zahlungsziel in Tagen, Vorgabe aus den Firmendaten"),
  paymentMethod: z
    .enum(INVOICE_PAYMENT_METHODS)
    .describe("Zahlungsart; bereits_bezahlt erfordert paidVia und paidOn, lastschrift ein Mandat des Kunden und kein Skonto"),
  sepaMandateId: draftFields.sepaMandateId.describe(
    "Bei lastschrift: Mandat des Kunden; ohne Angabe das einzige am Fälligkeitstag gültige Mandat des Kunden, bei keinem oder mehreren 422",
  ),
  paidVia: draftFields.paidVia.describe("Bei bereits_bezahlt: Zahlungsdienstleister (z. B. eBay) oder bar"),
  paidOn: draftFields.paidOn.describe("Bei bereits_bezahlt: Zahlungsdatum JJJJ-MM-TT, auch vor dem Rechnungsdatum"),
  skonto: draftFields.skonto.describe(
    "Skontostufen: Frist in Tagen ab Rechnungsdatum (höchstens das Zahlungsziel) und Satz in Basispunkten (200 = 2 %); [] = ohne Skonto. Vorgabe vom Kontakt, sonst aus den Firmendaten; nur in Euro",
  ),
  format: draftFields.format.describe("Vorgabe: Standardformat des Kontakts, mit Leitweg-ID XRechnung, sonst aus den Firmendaten"),
  intro: draftFields.intro.describe("Kopftext über den Positionen, Vorgabe: Standard-Kopftext für Rechnungen aus den Textbausteinen"),
  note: draftFields.note.describe("Fußtext unter den Summen, Vorgabe: Standard-Fußtext für Rechnungen aus den Textbausteinen"),
  propertyRetention: draftFields.propertyRetention.describe("Aufbewahrungshinweis für Grundstücksleistungen im PDF und in der E-Rechnung; Vorgabe false"),
  attachmentsInEInvoice: draftFields.attachmentsInEInvoice.describe(
    "Beim Festschreiben Anhänge samt Stundennachweis als rechnungsbegründende Unterlagen (BG-24) ins XML; höchstens 10 MB, sonst 422. Vorgabe false",
  ),
  buyerOrderReference: draftFields.buyerOrderReference.describe("Bestellnummer des Kunden, in der E-Rechnung BT-13; leer = keine"),
  sellerOrderReference: draftFields.sellerOrderReference.describe("Eigene Auftragsnummer, in der E-Rechnung BT-14; leer = keine"),
  despatchAdviceReference: draftFields.despatchAdviceReference.describe("Lieferscheinnummer, in der E-Rechnung BT-16; leer = keine"),
  deliveryAddress: draftFields.deliveryAddress
    .removeDefault()
    .describe(
      "Abweichende Lieferanschrift: Empfänger (name), adresszusatz, strasse, plz, ort und land (ISO 3166-1, z. B. DE); im PDF im Kopfblock, in der E-Rechnung BT-70 und BG-15. null = wie die Anschrift des Kunden",
    ),
  taxTreatment: draftFields.taxTreatment,
  exemptionReason: draftFields.exemptionReason,
  taxDetails: draftFields.taxDetails,
  priceMode: draftFields.priceMode.describe("Einzelpreise netto oder brutto inkl. USt"),
  language: draftFields.language.describe("Sprache des PDFs, Vorgabe die des Kontakts"),
  currency: draftFields.currency.describe("Währung als dreistelliger Code, Vorgabe EUR"),
  exchangeRate: draftFields.exchangeRate.describe("1 EUR = Kurs, z. B. 1,0812; leer = USt-Umrechnungskurs des Leistungsmonats"),
  exchangeRateDate: draftFields.exchangeRateDate,
  lines: z.array(lineInputSchema).min(1, "Mindestens eine Position").max(200),
};

const referenceFields = {
  externalSource: externalReferenceSchema.shape.externalSource.describe("Plattform des Vorgangs, z. B. etsy oder ebay; nur zusammen mit externalId"),
  externalId: externalReferenceSchema.shape.externalId.describe("Bestellnummer auf der Plattform; mit externalSource eindeutig"),
};

/** Jedes Feld optional: Anlegen nimmt Vorgaben, Ändern lässt Ungenanntes stehen */
export const optional = <T extends Record<string, z.ZodType>>(shape: T) =>
  Object.fromEntries(Object.entries(shape).map(([key, value]) => [key, value.optional()])) as { [K in keyof T]: z.ZodOptional<T[K]> };

export const draftCreateSchema = z
  .object({
    ...optional(draftApiFields),
    // Die Vorgabe vom Kunden gilt nur beim Anlegen (#2512)
    taxTreatment: draftApiFields.taxTreatment
      .optional()
      .describe(
        "Umsatzsteuer der Rechnung; ohne Angabe die des Kunden (taxTreatment am Kontakt, dann mit festem Satz für alle Positionen), sonst aus den Firmendaten",
      ),
    lines: draftApiFields.lines,
    ...optional(referenceFields),
  })
  .strict()
  .refine((d) => (d.externalSource === undefined) === (d.externalId === undefined), {
    message: "externalSource und externalId nur zusammen angeben",
    path: ["externalId"],
  })
  .register(requestSchemas, { id: "InvoiceDraftCreate" });

/** Änderung eines Entwurfs: nur die genannten Felder; lines ersetzt alle Positionen. Die Referenz bleibt. */
export const draftPatchSchema = z.object(optional(draftApiFields)).strict().register(requestSchemas, { id: "InvoiceDraftPatch" });

const lineSchema = z.object({
  position: z.number().int(),
  description: z.string(),
  detail: z.string(),
  itemNumber: z.string().describe("Artikelnummer des Verkäufers (BT-155); leer = keine"),
  quantity: inMillis(z.number().int()).describe("Tausendstel"),
  unit: z.string(),
  unitPrice: inCents(z.number().int()).describe("Cent, wie eingegeben (netto oder brutto)"),
  taxRate: inBasisPoints(z.number().int()).describe("Basispunkte"),
  net: inCents(z.number().int()).describe("Zeilennetto in Cent"),
  arbeitskosten: z.boolean().describe("Arbeits-, Maschinen- und Fahrtkosten (§ 35a EStG)"),
  heading: z.string().describe("Überschrift über der Position im PDF; leer = keine"),
  subtotalAfter: z.boolean().describe("Zwischensumme nach der Position im PDF"),
  hidePrice: z.boolean().describe("Preis ausgeblendet; im XML in einer Pauschale mit den Positionen ohne Preis bis zur Überschrift oder Zwischensumme"),
});

/** Abweichende Lieferanschrift (#913) in den Antworten von Rechnung und Angebot */
export const deliveryAddressOut = z
  .object({ name: z.string(), adresszusatz: z.string(), strasse: z.string(), plz: z.string(), ort: z.string(), land: z.string() })
  .nullable()
  .describe("Abweichende Lieferanschrift (BT-70, BG-15); null = wie die Anschrift des Kunden");

/** Gespeicherte Lieferanschrift für die Antwort; ein fehlender Adresszusatz ist leer */
export function deliveryAddressOf(row: { deliveryAddress: DeliveryAddress | null }): z.output<typeof deliveryAddressOut> {
  return row.deliveryAddress ? { adresszusatz: "", ...row.deliveryAddress } : null;
}

const LIST_STATUS = ["entwurf", "offen", "teilbezahlt", "bezahlt", "ausgebucht", "ueberfaellig", "storniert", "storno", "korrektur"] as const;

const invoiceSummaryShape = {
  id: z.uuid(),
  kind: z.enum(["rechnung", "storno", "korrektur"]),
  status: z.enum(["draft", "final"]).describe("draft = Entwurf, änderbar; final = festgeschrieben, unveränderlich"),
  listStatus: z.enum(LIST_STATUS).describe("Stand wie in der Rechnungsliste von Haben"),
  number: z.string().nullable().describe("Rechnungsnummer, erst ab dem Festschreiben"),
  contactId: z.uuid().nullable(),
  customer: z.string().describe("Name des Kunden"),
  issueDate: isoDate,
  dueDate: isoDate,
  net: inCents(z.number().int()).describe(CENTS),
  gross: inCents(z.number().int()).describe(CENTS),
  paid: inCents(z.number().int()).describe(`Bezahlt laut Bankabgleich; ${CENTS}`),
  open: inCents(z.number().int()).describe(`Noch offen; ${CENTS}`),
  externalSource: z.string().nullable(),
  externalId: z.string().nullable(),
  paymentReference: z
    .string()
    .describe(
      "Verwendungszweck einer Rechnung aus einem Fremdsystem (BT-83), mit dem der Bankabgleich die Zahlung findet; leer = keiner, bei eigenen Rechnungen immer",
    ),
  recurringId: z.uuid().nullable().describe("Vorlage aus /rechnungen/wiederkehrend, aus der die Rechnung entstand; null = keine"),
  recurringDate: isoDate.nullable().describe("Termin der Vorlage, für den die Rechnung entstand; null = keine Vorlage"),
  url: z.url().describe("Seite der Rechnung in Haben, dort wird festgeschrieben und versendet"),
};

export const invoiceSummarySchema = z.object(invoiceSummaryShape).register(responseSchemas, { id: "InvoiceSummary" });
export const invoiceListSchema = page(invoiceSummarySchema).register(responseSchemas, { id: "InvoiceList" });

export const invoiceSchema = z
  .object({
    ...invoiceSummaryShape,
    correctsId: z.uuid().nullable().describe("Storno und Korrektur: die ursprüngliche Rechnung"),
    replacesInvoiceId: z.uuid().nullable().describe("Rechnungsaustausch: die ersetzte Rechnung"),
    quoteId: z.uuid().nullable().describe("Angebot aus /angebote, aus dem die Rechnung entstand; null = keins"),
    serviceFrom: isoDate.nullable(),
    serviceTo: isoDate.nullable(),
    paymentTermDays: z.number().int(),
    paymentMethod: z.enum(INVOICE_PAYMENT_METHODS),
    sepaMandateId: z.uuid().nullable().describe("Bei lastschrift: das Mandat, sonst null"),
    paidVia: z.string().nullable(),
    paidOn: isoDate.nullable(),
    skonto: z
      .array(z.object({ days: z.number().int(), percent: inBasisPoints(z.number().int()) }))
      .describe("Skontostufen: Frist in Tagen, Satz in Basispunkten"),
    format: z.enum(["zugferd", "xrechnung-cii", "xrechnung-ubl"]),
    intro: z.string(),
    note: z.string(),
    propertyRetention: z.boolean(),
    attachmentsInEInvoice: z.boolean().describe("Anhänge samt Stundennachweis im XML der E-Rechnung (BG-24)"),
    buyerOrderReference: z.string().describe("Bestellnummer des Kunden (BT-13); leer = keine"),
    sellerOrderReference: z.string().describe("Eigene Auftragsnummer (BT-14); leer = keine"),
    despatchAdviceReference: z.string().describe("Lieferscheinnummer (BT-16); leer = keine"),
    deliveryAddress: deliveryAddressOut,
    language: z.enum(["de", "en"]),
    taxTreatment: z.enum(TAX_TREATMENT_KEYS),
    exemptionReason: z.string(),
    taxDetails: draftFields.taxDetails,
    priceMode: z.enum(PRICE_MODES),
    currency: z.string(),
    exchangeRate: z.string().nullable().describe("1 EUR = Kurs; Beträge in Cent sind bei Fremdwährung in Euro umgerechnet"),
    tax: inCents(z.number().int()).describe(CENTS),
    lines: z.array(lineSchema),
    createdAt: timestamp,
    updatedAt: timestamp,
    lockedAt: timestamp.nullable().describe("Zeitpunkt des Festschreibens"),
    payments: paymentsSchema,
  })
  .register(responseSchemas, { id: "Invoice" });

export const invoiceQuerySchema = z
  .object({
    status: z.enum(["draft", "final"]).optional(),
    kind: z.enum(["rechnung", "storno", "korrektur"]).optional(),
    contactId: z.uuid().optional(),
    externalSource: z.string().trim().min(1).max(40).optional().describe("Nur Rechnungen dieser Plattform"),
    externalId: z.string().trim().min(1).max(100).optional().describe("Mit externalSource: die Rechnung zu dieser Bestellung"),
    recurringId: z.uuid().optional().describe("Nur Rechnungen aus dieser Vorlage"),
    ...pageQuery,
  })
  .strict();
