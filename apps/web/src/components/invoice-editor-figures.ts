import {
  computeInvoice,
  correctionCalculation,
  circleKey,
  counterCircle,
  documentDiscountProblem,
  customerNumberProblem,
  documentNumberLengthProblem,
  invoiceDueDate,
  isValidIban,
  issueDateBeforeLastFinalized,
  kleinunternehmerNachWechsel,
  orderRateAmounts,
  outgoingTaxIssues,
  planSchedule,
  quoteLineKindProblem,
  section4Note,
  skontoProblem,
  fixedRate,
  TAX_TREATMENTS,
  type Discount,
  type InvoiceTotals,
  type PriceMode,
  type TaxBreakdown,
  type UnitLabel,
  usesCustomerNumber,
  befreiungFehlt,
} from "@haben/core";
import { land } from "../lib/land.ts";
import { deliveryErrors } from "./DeliveryAddressFields.tsx";
import { formatDate } from "../lib/format.ts";
import { parseEditorDiscount, parseLine, positionenFehler } from "../lib/editor-lines.ts";
import { gueltigesZahlungsziel, invoiceTitle } from "../lib/invoice.ts";
import type { ContactOption } from "./invoice-editor-types.ts";
import { parsePlanRows } from "./PaymentPlanFields.tsx";
import { parseSkontoRows } from "./SkontoFields.tsx";
import { previewCustomerNumber, previewNumber } from "./invoice-editor-number.ts";
import type { InvoiceEditorState } from "./use-invoice-editor-state.ts";

// Aus dem Eingabestand des Editors gerechnet, ohne React: Positionen und Abzüge, Nummer und Fälligkeit, Zahlung und Summen,
// Fehler je Feld (useInvoiceEditorFigures)

/** Gelesene Positionen, gewählte Abschläge und ihre Abzugspositionen, Steuer- und Preisart, Währung, Titel */
export function editorLines(state: InvoiceEditorState) {
  const { abschlaege, contactId, currency, deducts, keptDeductions, kind, lines, priceMode, quotes, taxTreatment, variant } = state;
  const parsed = lines.map(parseLine);
  const schluss = kind === "rechnung" && variant === "schluss";
  /** Abschlagsrechnungen des gewählten Kunden in derselben Währung (#516); schon gewählte bleiben sichtbar */
  const customerAbschlaege = abschlaege.filter((a) => a.contactId === contactId && a.currency === currency.trim().toUpperCase());
  const customerQuotes = quotes.filter((q) => q.contactId === contactId);
  const deducted = schluss ? customerAbschlaege.filter((a) => deducts.includes(a.id)) : [];
  const { showsVat, note } = TAX_TREATMENTS[taxTreatment];
  /** Besondere Behandlung mit Hinweis auf dem Beleg: nur dann zählt der Befreiungsgrund */
  const special = note !== null;
  /** Fester Satz der Behandlung; null = Auswahl je Position */
  const lineRate = fixedRate(taxTreatment);
  /** Bruttopreise nur mit Steuerausweis; ohne sind netto und brutto gleich */
  const grossPrices = showsVat && priceMode === "brutto";
  const currencyCode = currency.trim().toUpperCase();
  // Fremdwährung bei Rechnung und Angebot (#2063); Storno und Korrektur übernehmen die Währung ihrer Rechnung
  const foreign = (kind === "rechnung" || kind === "angebot") && currencyCode !== "EUR";
  // Gegenstück zu „Einzelpreis netto“: der Betrag der ganzen Position
  const amountLabel = grossPrices ? "Gesamt brutto" : "Gesamt netto";
  // Vorschau: je Abschlagsrechnung und Steuersatz eine negative Position, wie beim Speichern
  const deductionPreview = [
    ...deducted.flatMap((a) =>
      a.rates
        .filter((r) => r.base !== 0)
        .map((r) => ({
          description: `Abzüglich Abschlagsrechnung ${a.number} vom ${formatDate(a.issueDate)}`,
          quantity: 1000,
          unit: "Psch." as UnitLabel,
          unitPrice: -(grossPrices ? r.base + r.tax : r.base),
          taxRate: r.rate as 1900 | 700 | 0,
          valid: true,
          deductionOf: a.id,
        })),
    ),
    ...keptDeductions.map((line) => ({ ...line, valid: true })),
  ];
  const title = invoiceTitle(kind, variant);
  return {
    parsed,
    schluss,
    customerAbschlaege,
    customerQuotes,
    deducted,
    special,
    showsVat,
    fixedRate: lineRate,
    grossPrices,
    currencyCode,
    foreign,
    amountLabel,
    deductionPreview,
    title,
  };
}

/** Zahlungsziel, Fälligkeit, nächste Nummer und was an Datum und Nummer nicht stimmt */
export function editorNumber(state: InvoiceEditorState, contact: ContactOption | null) {
  const {
    bundesland,
    corrects,
    initial,
    issueDate,
    lastFinalized,
    numberCounters,
    numberFormat,
    numberRunning,
    numberPerCustomer,
    paymentTermDays,
    quote,
    validUntil,
  } = state;
  const { contactId, kind, taxTreatment } = state;
  const term = Number(paymentTermDays);
  const termValid = gueltigesZahlungsziel(paymentTermDays);
  // Bei ungültigem Zahlungsziel keine Fälligkeit statt des Rechnungsdatums (#2849)
  const dueDate = termValid ? invoiceDueDate(issueDate || initial.issueDate, term, bundesland) : "";
  // Wie beim Festschreiben: Jahr und Monat aus dem Rechnungsdatum, nicht aus dem heutigen Tag
  const numberDate = issueDate || initial.issueDate;
  const circle = counterCircle(numberRunning, numberDate);
  // Der Kreis der Vorschau wie beim Festschreiben: beim Zähler je Kunde der Kreis des gewählten Kunden — auch für
  // Storno und Korrektur, die wie eine neue Rechnung im Kreis nach heutiger Einstellung nummerieren (#1426)
  const kundenkreis = Boolean(numberPerCustomer && contactId);
  const circleContactId = kundenkreis ? contactId! : null;
  const nextNumber = previewNumber(numberFormat, numberDate, (numberCounters[circleKey(circle, circleContactId)] ?? 0) + 1, contact, corrects, kundenkreis);
  // Dasselbe Problem wie in buyerIssues, aber live aus dem Formular: Bei einem neuen oder geänderten Entwurf steht sonst nichts da
  const customerNumberIssue = usesCustomerNumber(numberFormat) ? customerNumberProblem(previewCustomerNumber(contact, corrects, kundenkreis)) : null;
  // Zu lang für DATEV (Belegfeld 1, 36 Zeichen): dasselbe hält das Festschreiben auf, Angebote exportiert DATEV nicht
  const numberLengthIssue = quote ? null : documentNumberLengthProblem(nextNumber);
  const earlierThanLast = !quote ? issueDateBeforeLastFinalized(lastFinalized, numberRunning, numberDate, circleContactId) : null;
  // Vor dem Festschreiben die USt-IdNr. beim BZSt bestätigen (#1385)
  const ustIdPruefen =
    kind === "rechnung" && (taxTreatment === "reverse_charge" || taxTreatment === "ig_lieferung") ? { contactId, behandlung: taxTreatment } : null;
  const validUntilOk = Boolean(validUntil) && validUntil >= (issueDate || initial.issueDate);
  return { term, termValid, dueDate, numberDate, nextNumber, customerNumberIssue, numberLengthIssue, earlierThanLast, ustIdPruefen, validUntilOk };
}

/** Summen der Vorschau; eine Korrektur rechnet ihre Steuer aus dem Gesamtstand wie beim Speichern und Festschreiben (#2079) */
export function previewTotalsOf(
  lines: Parameters<typeof computeInvoice>[0],
  priceMode: PriceMode,
  discount: Discount | null,
  correctionBasis: TaxBreakdown[] | null,
): InvoiceTotals {
  const own = computeInvoice(lines, priceMode, discount);
  return (correctionBasis ? correctionCalculation(own, lines, priceMode, correctionBasis) : own).totals;
}

/** Zahlungsweg, Skonto, Rabatt, Summen, Zahlungsplan und Steuerhinweis */
export function editorPayment(
  state: InvoiceEditorState,
  { parsed, deductionPreview, grossPrices, foreign }: ReturnType<typeof editorLines>,
  term: number,
  termValid: boolean,
) {
  const {
    correctionBasis,
    discountText,
    editable,
    exemptionReason,
    kind,
    issueDate,
    kleinunternehmer,
    kleinunternehmerStand,
    paidOn,
    paidVia,
    paymentMethod,
    planRows,
    quote,
    replaces,
    serviceFrom,
    serviceTo,
    skontoRows,
    taxDetails,
    taxTreatment,
  } = state;
  // Skonto nur auf Rechnungen in Euro, die der Kunde bezahlt; nicht auf Storno, Korrektur und Angebot
  const lastschrift = kind === "rechnung" && paymentMethod === "lastschrift";
  const alreadyPaid = kind === "rechnung" && paymentMethod === "bereits_bezahlt";
  const paidPayment = alreadyPaid && paidVia.trim() && paidOn ? { paidVia, paidOn } : null;
  // Skonto kommt bei Überweisung in Euro in Frage.
  const skontoAllowed = kind === "rechnung" && !foreign && paymentMethod === "ueberweisung";
  const skonto = parseSkontoRows(skontoAllowed ? skontoRows : []);
  const skontoIssue = !skonto.valid ? "Je Stufe einen Satz (z. B. 2) und eine Frist in Tagen angeben." : termValid ? skontoProblem(skonto.stufen, term) : null;
  const parsedDiscount = parseEditorDiscount(discountText, kind === "korrektur");
  const discount = parsedDiscount === "ungültig" ? null : parsedDiscount;
  // Optionale und alternative Positionen zählen nicht zur Summe, auch nicht für den Gesamtrabatt und den Zahlungsplan
  const counted = [...parsed.filter((l) => !quote || l.kind === null), ...deductionPreview].filter((l) => l.valid);
  const discountIssue =
    parsedDiscount === "ungültig" ? "Rabatt muss ein Prozentsatz bis 100 % oder ein Betrag sein" : documentDiscountProblem(counted, discount);
  const previewTotals = previewTotalsOf(counted, grossPrices ? "brutto" : "netto", discountIssue ? null : discount, correctionBasis);
  const previewGross = previewTotals.gross;
  const kindIssue = quote ? quoteLineKindProblem(parsed.map((l, i) => ({ position: i + 1, kind: l.kind }))) : null;
  const plan = parsePlanRows(quote ? planRows : []);
  const planAmounts = orderRateAmounts(previewTotals, grossPrices ? "brutto" : "netto");
  const planPreview = plan.valid && plan.rows.length > 0 ? planSchedule(plan.rows, planAmounts, grossPrices ? "brutto" : "netto") : [];
  const planIssue = !plan.valid || (plan.rows.length > 0 && planPreview.some((r) => r.rates.some((x) => x.amount < 0)));
  const taxNote = taxTreatment === "steuerfrei" ? (section4Note(taxDetails?.exemption) ?? exemptionReason) : exemptionReason;
  // Nur Rechnungen: Die Behandlung richtet sich nach dem Stand im Jahr der Leistung (#2014, #2938); ein Ersatz ohne
  // eigenen Leistungszeitraum hat den Leistungstag des Originals (replacementPerformanceDate)
  const belegdatum = replaces?.leistungstag ?? issueDate;
  const kleinunternehmerAmLeistungstag =
    kind === "rechnung" && kleinunternehmerStand
      ? kleinunternehmerNachWechsel(kleinunternehmerStand, { belegdatum, leistungVon: serviceFrom || null, leistungBis: serviceTo || null })
      : undefined;
  const taxIssues = editable ? outgoingTaxIssues(taxTreatment, taxDetails, kleinunternehmer, land.inland, kleinunternehmerAmLeistungstag) : [];
  return {
    lastschrift,
    alreadyPaid,
    paidPayment,
    skontoAllowed,
    skonto,
    skontoIssue,
    discount,
    discountIssue,
    previewGross,
    previewNet: previewTotals.net,
    previewTaxes: previewTotals.taxes,
    kindIssue,
    plan,
    planAmounts,
    planIssue,
    taxNote,
    kleinunternehmerAmLeistungstag,
    taxIssues,
  };
}

/** Je Feld ein Satz, solange etwas nicht stimmt; Skonto, Rabatt, Art und Zahlungsplan zeigen ihren Fehler selbst */
export function editorFieldErrors(
  state: InvoiceEditorState,
  { validUntilOk, termValid }: ReturnType<typeof editorNumber>,
  payment: ReturnType<typeof editorPayment>,
): Record<string, string | null> {
  const { advanceType, contactId, delivery, issueDate, kind, lines, paidOn, paidVia, quote, serviceFrom, taxTreatment, variant } = state;
  const { alreadyPaid, skontoIssue, discountIssue, kindIssue, planIssue, taxIssues, taxNote } = payment;
  return {
    ...positionenFehler(lines),
    issueDate: issueDate ? null : "Wähle das Datum.",
    // Ohne Kunden lässt sich ein Entwurf speichern, aber nicht festschreiben und nicht als PDF ausgeben
    contact: contactId ? null : "Wähle den Kunden.",
    // Die Prüfung, ob die Teilleistung am Rechnungsdatum erbracht ist, bleibt beim Festschreiben am Server
    serviceFrom:
      kind === "rechnung" && variant === "abschlag" && advanceType === "teilleistung" && !serviceFrom
        ? "Wähle den Tag, an dem die Teilleistung erbracht wurde."
        : null,
    validUntil: quote && !validUntilOk ? "Wähle, bis wann das Angebot gilt, frühestens ab seinem Datum." : null,
    term: !quote && !alreadyPaid && !termValid ? "Trag das Zahlungsziel in ganzen Tagen von 0 bis 120 ein." : null,
    paidVia: alreadyPaid && !paidVia.trim() ? "Gib den Zahlungsdienstleister oder „bar“ an." : null,
    paidOn: alreadyPaid && !paidOn ? "Gib das Zahlungsdatum an." : null,
    skonto: skontoIssue,
    discount: discountIssue,
    kind: kindIssue,
    plan: planIssue ? "Zahlungsplan" : null,
    tax: taxIssues[0] ?? null,
    exemption: befreiungFehlt(taxTreatment, taxNote),
    ...deliveryErrors(delivery),
    ...factoringFieldErrors(state),
  };
}

/** In der Vorschau sind unvollständige Angaben zulässig, beim Speichern und Festschreiben müssen sie gültig sein. */
function factoringFieldErrors({ factoring, kind, paymentMethod }: InvoiceEditorState): Record<string, string | null> {
  if (!factoring || kind !== "rechnung" || paymentMethod !== "ueberweisung") return {};
  return {
    factoringName: factoring.name.trim() ? null : "Gib den Namen des Zahlungsempfängers ein.",
    factoringIban: isValidIban(factoring.iban) ? null : "Gib eine gültige IBAN des Zahlungsempfängers ein.",
    factoringNotice: factoring.notice.trim() ? null : "Gib den Abtretungsvermerk ein.",
  };
}
