import { istKleinbetragsrechnung, treatmentIssues } from "@haben/core";
import { COUNTRY_CODES, CURRENCY_CODES, UNIT_CODES } from "@speicherstadt/einvoice/code-lists";
import { unitCodeOf } from "./einheit-code.ts";
import { activeFactoring, invoicePaymentAccount, isCreditNote, paidInvoicePayment } from "./format.ts";
import type { InvoiceDocument } from "./types.ts";

const blank = (value: string | undefined) => !value?.trim();

/**
 * Fehlende Angaben für das gewählte Format, als deutsche Meldungen.
 * Leer heißt: PDF und XML lassen sich erzeugen. Inland ist das Land des Ausstellers (BT-40).
 */
export function validateForFormat(doc: InvoiceDocument): string[] {
  const { seller, buyer } = doc;
  const problems: string[] = [];
  const xrechnung = doc.format !== "zugferd";

  if (blank(seller.name)) problems.push("Name des Rechnungsstellers fehlt");
  if (doc.kind === "rechnung" && doc.factoring && doc.totals.gross <= 0) {
    problems.push("Ein abweichender Zahlungsempfänger setzt einen positiven Zahlbetrag voraus");
  }
  const factoring = activeFactoring(doc);
  if (factoring && factoring.name.trim() === seller.name.trim()) {
    problems.push("Der abweichende Zahlungsempfänger muss sich vom Rechnungssteller unterscheiden");
  }
  if (blank(seller.strasse) || blank(seller.plz) || blank(seller.ort)) problems.push("Anschrift des Rechnungsstellers unvollständig");
  if (blank(seller.email)) problems.push("E-Mail-Adresse des Rechnungsstellers fehlt");
  if (blank(seller.steuernummer) && blank(seller.ustId)) problems.push("Steuernummer oder USt-IdNr. fehlt");
  if (xrechnung && blank(seller.telefon)) problems.push("Telefonnummer fehlt (für XRechnung Pflicht)");
  if (!isCreditNote(doc) && doc.totals.gross > 0 && !paidInvoicePayment(doc) && blank(invoicePaymentAccount(doc).iban)) problems.push("IBAN fehlt");

  if (blank(buyer.name)) problems.push("Name des Kunden fehlt");
  // Bis 250 € genügt eine Kleinbetragsrechnung ohne Anschrift des Kunden (§ 33 UStDV, #3639); der Name bleibt Pflicht (oben)
  const kleinbetrag = istKleinbetragsrechnung({
    format: doc.format,
    currency: doc.currency,
    gross: doc.totals.gross,
    taxTreatment: doc.taxTreatment ?? "regulaer",
    variant: doc.variant,
  });
  if (!kleinbetrag && (blank(buyer.strasse) || blank(buyer.plz) || blank(buyer.ort))) problems.push("Anschrift des Kunden unvollständig");
  if (xrechnung && blank(buyer.email) && blank(buyer.leitwegId)) {
    problems.push("E-Mail-Adresse oder Leitweg-ID des Kunden fehlt (für XRechnung Pflicht)");
  }

  // Codes nach EN 16931; ein unbekannter ergäbe XML, das der Empfänger ablehnt
  if (!COUNTRY_CODES.has(seller.land.toUpperCase())) problems.push(`Ländercode des Rechnungsstellers „${seller.land}“ unbekannt`);
  if (!COUNTRY_CODES.has(buyer.land.toUpperCase())) problems.push(`Ländercode des Kunden „${buyer.land}“ unbekannt`);
  if (!CURRENCY_CODES.has(doc.currency)) problems.push(`Währung „${doc.currency}“ unbekannt`);

  if (doc.lines.length === 0) problems.push("Rechnung hat keine Positionen");
  // Eigene Einheiten (#748): Ohne Code nach UN/ECE Rec. 20/21 (BR-CL-23) lehnt der Empfänger die E-Rechnung ab
  for (const line of new Map(doc.lines.map((l) => [l.unit, l])).values()) {
    const code = unitCodeOf(line);
    if (!code) problems.push(`Einheit „${line.unit}“ hat keinen Code für die E-Rechnung`);
    else if (!UNIT_CODES.has(code)) problems.push(`Code „${code}“ der Einheit „${line.unit}“ steht nicht in UN/ECE Rec. 20/21`);
  }
  if (doc.totals.taxes.some((t) => t.rate !== 1900 && t.rate !== 700 && t.rate !== 0)) {
    problems.push("Nur Steuersätze 19 %, 7 % und 0 % werden unterstützt");
  }
  if (isCreditNote(doc) && !doc.corrects) problems.push("Bezug zur ursprünglichen Rechnung fehlt");
  problems.push(
    ...treatmentIssues(
      doc.taxTreatment ?? "regulaer",
      {
        rates: doc.lines.map((l) => l.taxRate),
        sellerUstId: seller.ustId,
        buyerUstId: buyer.ustId,
        buyerCountry: buyer.land,
        buyerPostalCode: buyer.plz,
        buyerVatTerritory: buyer.vatTerritory,
        foreignPlace: doc.foreignPlace,
        exemptionReason: doc.exemptionReason,
        correctsInvoice: isCreditNote(doc),
      },
      seller.land,
    ),
  );

  problems.push(...supportingDocumentIssues(doc));

  return problems;
}

/** Rechnungsbegründende Unterlagen (BG-24): Kennung (BR-52), eindeutiger Dateiname (XRechnung BR-DE-22), nicht leer */
function supportingDocumentIssues(doc: InvoiceDocument): string[] {
  const problems: string[] = [];
  const filenames = new Set<string>();
  for (const unterlage of doc.supportingDocuments ?? []) {
    if (blank(unterlage.id)) problems.push("Kennung einer rechnungsbegründenden Unterlage fehlt (BR-52)");
    if (blank(unterlage.filename)) problems.push("Dateiname einer rechnungsbegründenden Unterlage fehlt");
    else if (filenames.has(unterlage.filename)) problems.push(`Dateiname „${unterlage.filename}“ steht zweimal in der E-Rechnung (BR-DE-22)`);
    filenames.add(unterlage.filename);
    if (unterlage.content.byteLength === 0) problems.push(`Unterlage „${unterlage.filename}“ ist leer`);
  }
  return problems;
}
