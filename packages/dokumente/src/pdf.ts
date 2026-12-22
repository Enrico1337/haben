import { mitArbeitskostenHinweis } from "./arbeitskosten-hinweis.ts";
import { join } from "node:path";
import type { RenderJob } from "./render-protocol.ts";
import { compileWith, getCompiler, PACKAGE_DIR } from "./typst-compiler.ts";
import {
  accountHolder,
  activeFactoring,
  belegText,
  collectedByDirectDebit,
  formatIban,
  invoicePaymentAccount,
  paidInvoicePayment,
  pdfPaymentText,
  referenceMeta,
} from "./format.ts";
import { fileSafe } from "./dateiname.ts";
import { invoiceKindTitle, texts, TEXTS, type Texts } from "./i18n.ts";
import { columnAmount, discountText, sheetLines } from "./positionen.ts";
import { layoutTemplate, templateInputs } from "./vorlage-eingaben.ts";

export { belegText, layoutTemplate, templateInputs };
import { girocodeSvg } from "./qr.ts";
import {
  needsSellerVatId,
  TAX_TREATMENTS,
  type TaxTreatment,
  activeFooterColumns,
  bildFormat,
  customFooterRows,
  flattenFooterLine,
  legalFooterValues,
  legalInFooter,
  footerValues,
  documentAllowances,
  distinctVatRates,
  showsVatColumn,
  type LegalInfo,
} from "@haben/core";
import type { InvoiceDocument, InvoiceDocumentLine, Letterhead, Logo } from "./types.ts";
import { addressLines, deliveryAddressData, recipientLines, senderLine } from "./anschrift.ts";

const TEMPLATE = join(PACKAGE_DIR, "templates", "rechnung.typ");
const DUNNING_TEMPLATE = join(PACKAGE_DIR, "templates", "mahnung.typ");
const STEUERBESCHEINIGUNG_TEMPLATE = join(PACKAGE_DIR, "templates", "steuerbescheinigung.typ");
const HINTERLEGUNG_TEMPLATE = join(PACKAGE_DIR, "templates", "hinterlegung.typ");
const USTID_BESTAETIGUNG_TEMPLATE = join(PACKAGE_DIR, "templates", "ustid-bestaetigung.typ");
const STUNDENNACHWEIS_TEMPLATE = join(PACKAGE_DIR, "templates", "stundennachweis.typ");
/** Spaltenköpfe und Seitenzahl für das Template; bei Bruttopreisen steht in der letzten Spalte der Bruttobetrag */
export function templateLabels(t: Texts, gross = false) {
  return {
    columns: gross ? { ...t.columns, net: t.grossColumn } : t.columns,
    page: t
      .page("#", "#")
      .split("#")
      .map((part) => part.trim()),
  };
}

/** Bruttopreise gibt es nur mit Steuerausweis; ohne sind netto und brutto gleich */
export function showsGrossPrices(doc: Pick<InvoiceDocument, "taxTreatment" | "priceMode">): boolean {
  return TAX_TREATMENTS[doc.taxTreatment ?? "regulaer"].showsVat && doc.priceMode === "brutto";
}

/** Abzug als Text mit Minus; bei Storno und Korrektur (negativer Abzug) ohne */
const minus = (value: number, t: Texts) => (value >= 0 ? `\u2212${t.money(value)}` : t.money(-value));

/**
 * Gesamtrabatt in den Summen: Zwischensumme der Positionen und der Abzug, im Preismodus des Belegs; leer ohne Rabatt.
 * Die Beträge folgen aus Zeilennetto und Steuerzeilen (documentAllowances), wie in der E-Rechnung.
 */
function documentDiscountRows(doc: Pick<InvoiceDocument, "lines" | "totals" | "discount">, gross: boolean, t: Texts) {
  if (!doc.discount) return [];
  const allowances = documentAllowances(doc.lines, doc.totals, gross ? "brutto" : "netto");
  if (allowances.length === 0) return [];
  const subtotal = doc.lines.reduce((s, l) => s + columnAmount(l, gross), 0);
  const reduction = allowances.reduce((s, a) => s + a.amount, 0);
  return [
    { label: t.subtotal, value: t.money(subtotal) },
    { label: t.documentDiscount(doc.discount.kind === "prozent" ? discountText(doc.discount, t) : null), value: minus(reduction, t) },
  ];
}

/** Spalte „Art.-Nr.“ (BT-155) nur, wenn mindestens eine Position eine Artikelnummer hat; sonst bleibt die Tabelle wie bisher */
export function itemNumberColumn(lines: Pick<InvoiceDocumentLine, "itemNumber">[], options: Letterhead["options"]): { itemNumbers: boolean } {
  return { itemNumbers: options?.itemNumber !== false && lines.some((line) => Boolean(line.itemNumber?.trim())) };
}

/**
 * Gemeinsamer Teil von Rechnung und Angebot: Adressen, Positionen, Summenzeilen, Hinweise, Fußzeile. counts nennt die
 * Positionen, die in Zwischensummen zählen (im Angebot ohne optionale und alternative).
 */
export function documentPdfData<L extends InvoiceDocumentLine>(
  doc: Pick<
    InvoiceDocument,
    | "seller"
    | "buyer"
    | "deliveryAddress"
    | "totals"
    | "taxTreatment"
    | "exemptionReason"
    | "intro"
    | "note"
    | "priceMode"
    | "discount"
    | "options"
    | "groupedNumbering"
  > & {
    lines: L[];
  },
  t: Texts,
  showBank = true,
  counts?: (line: L) => boolean,
) {
  const { seller, buyer } = doc;
  const treatment = doc.taxTreatment ?? "regulaer";
  const gross = showsGrossPrices(doc);
  const multipleRates = doc.totals.taxes.length > 1;
  // Ohne Steuerausweis (Kleinunternehmer, Reverse Charge usw.) keine Zeile „Umsatzsteuer 0 %“
  const taxes = TAX_TREATMENTS[treatment].showsVat ? doc.totals.taxes : [];
  const taxRows = taxes.map((tax) => ({
    label: t.vat(t.rate(tax.rate), multipleRates ? t.money(tax.base) : undefined),
    value: t.money(tax.tax),
  }));
  // Bruttopreise: unter dem Gesamtbetrag „darin enthalten“ Netto und Umsatzsteuer je Satz (§ 14 Abs. 4 Nr. 7 und 8 UStG)
  const includedRows = taxes.flatMap((tax) => [
    { label: t.includedNet(multipleRates ? t.rate(tax.rate) : undefined), value: t.money(tax.base) },
    { label: t.vat(t.rate(tax.rate)), value: t.money(tax.tax) },
  ]);
  return {
    author: seller.name,
    labels: templateLabels(t, gross),
    senderLine: senderLine(seller),
    recipient: recipientLines(buyer, seller.land, t),
    deliveryAddress: deliveryAddressData(doc.deliveryAddress, seller.land, t).deliveryAddress,
    ...itemNumberColumn(doc.lines, doc.options),
    lines: sheetLines(doc.lines, t, { gross, treatment, counts, grouped: doc.groupedNumbering }),
    totalRows: [...documentDiscountRows(doc, gross, t), ...(gross ? [] : [{ label: t.totalNet, value: t.money(doc.totals.net) }, ...taxRows])],
    included: gross ? { label: t.included, rows: includedRows } : null,
    grossLabel: (label: string) => (gross ? t.inclVat(label) : label),
    taxNote: mitArbeitskostenHinweis(t.note(treatment, doc.exemptionReason), doc, t),
    hideVatColumn: !showsVatColumn(doc.options?.vatColumn ?? true, TAX_TREATMENTS[treatment].showsVat ? distinctVatRates(doc.lines) : doc.totals.taxes.length),
    ...belegText("intro", doc.intro),
    ...belegText("note", doc.note),
    ...footerData(showBank ? seller : { ...seller, bank: "", iban: "", bic: "", kontoinhaber: "" }, t, doc, treatment),
  };
}

/** Druckfertige Texte für das Typst-Template; formatiert wird ausschließlich hier. */
export function pdfData(doc: InvoiceDocument) {
  const { buyer } = doc;
  const t = texts(doc.language, doc.currency);
  const title = invoiceKindTitle(t, doc);

  const meta: ReturnType<typeof referenceMeta> = [
    { label: t.invoiceNumber, value: doc.number },
    { label: t.invoiceDate, value: t.date(doc.issueDate) },
  ];
  if (doc.serviceFrom && doc.serviceTo && doc.serviceFrom !== doc.serviceTo) {
    meta.push({ label: t.servicePeriod, value: t.period(doc.serviceFrom, doc.serviceTo) });
  } else {
    // Ohne eigenes Leistungsdatum gilt das Rechnungsdatum, wie im XML; ausgeschrieben, damit es auf dem Blatt steht
    meta.push({ label: t.serviceDate, value: t.date(doc.serviceFrom ?? doc.serviceTo ?? doc.issueDate) });
  }
  if (showsCustomerNumber(doc)) meta.push({ label: t.customerNumber, value: buyer.kundennummer! });
  if (buyer.unsereLieferantennummer) meta.push({ label: t.supplierNumber, value: buyer.unsereLieferantennummer });
  meta.push(...referenceMeta(doc.references, t));
  meta.push(...deliveryAddressData(doc.deliveryAddress, doc.seller.land, t).meta);
  if (buyer.leitwegId) meta.push({ label: t.leitwegId, value: buyer.leitwegId, group: "referenz" });
  // Bei Reverse Charge ist die USt-IdNr. des Kunden Pflichtangabe (§ 14a Abs. 1 UStG)
  if (buyer.ustId) meta.push({ label: t.buyerVatId, value: buyer.ustId });

  const paid = paidInvoicePayment(doc);
  const factoring = activeFactoring(doc);
  const account = invoicePaymentAccount(doc);
  const note = factoring ? [factoring.notice, doc.note].filter(Boolean).join("\n\n") : doc.note;
  const { totalRows, included, grossLabel, ...body } = documentPdfData({ ...doc, note }, t, !paid && !factoring);
  // Fremdwährung: die Umsatzsteuer zusätzlich in Euro (§ 14 Abs. 4 Nr. 8 UStG, Abschn. 14.5 UStAE)
  const euroTax = doc.euroTax
    ? {
        label: t.inEuro(doc.euroTax.rate),
        rows: [
          ...doc.euroTax.taxes.map((tax) => ({ label: t.vatInEuro(t.rate(tax.rate)), value: t.euro(tax.tax) })),
          ...(doc.euroTax.taxes.length > 1 ? [{ label: t.vatTotal, value: t.euro(doc.euroTax.tax) }] : []),
        ],
      }
    : null;
  return {
    ...body,
    // Bestehendes Pflichtfeld des Feldvertrags: auch eingefrorene v1-Layouts drucken und prüfen diesen Text.
    taxNote: [body.taxNote, doc.propertyRetention ? t.propertyRetention : null].filter(Boolean).join("\n") || null,
    docTitle: `${title} ${doc.number}`,
    title,
    reference: doc.corrects ? t.reference(doc.corrects.number, t.date(doc.corrects.issueDate)) : null,
    meta,
    totals: { rows: totalRows, gross: { label: grossLabel(t.totalGross), value: t.money(doc.totals.gross) }, included, euroTax },
    payment: pdfPaymentText(doc, t),
    // GiroCode nur für Rechnungen mit Zahlbetrag in Euro und Überweisungskonto (SEPA kennt nur Euro); nicht bei
    // Lastschrift, sonst zahlt der Kunde doppelt
    qr:
      doc.kind === "rechnung" &&
      doc.currency === "EUR" &&
      doc.totals.gross > 0 &&
      account.iban &&
      doc.options?.giroCode !== false &&
      !paid &&
      !collectedByDirectDebit(doc)
        ? girocodeSvg({
            name: account.name,
            iban: account.iban,
            ...(account.bic ? { bic: account.bic } : {}),
            amount: doc.totals.gross,
            text: t.girocodeText(doc.number),
          })
        : null,
  };
}

/** Sichtbare Rechnung als PDF/A-3b (Grundlage für ZUGFeRD). */
export function renderInvoicePdf(doc: InvoiceDocument): Uint8Array {
  return compilePdf(TEMPLATE, pdfData(doc), doc.issueDate, "Rechnungs-PDF", doc);
}

/** Entwurfs-PDF und sein Dateiname */
export interface DraftPdf {
  pdf: Uint8Array;
  filename: string;
}

/**
 * Daten der Vorlage als Entwurf (Issue #342): „ENTWURF“ über jeder Seite (templates/entwurf.typ), statt des GiroCodes
 * ein Platzhalter gleicher Größe, damit niemand einen Entwurf bezahlt
 */
export function asDraft<T extends object>(data: T & { qr?: string | null }, t: Pick<Texts, "draft">) {
  return { ...data, qr: null, draft: t.draft.mark, qrPlaceholder: data.qr ? t.draft.girocode : null };
}

/** Dateiname eines Entwurfs, z. B. „Rechnung-Entwurf-2026-10-02.pdf“ oder „Invoice-Draft-2026-10-02.pdf“ */
export function draftFilename(title: string, date: string, t: Pick<Texts, "draft">): string {
  return `${fileSafe(title)}-${t.draft.file}-${date}.pdf`;
}

/**
 * Rechnungsentwurf als PDF/A-3b aus derselben Vorlage wie die festgeschriebene Rechnung, ohne eingebettetes XML;
 * statt der Nummer steht „ENTWURF“ im Kopf
 */
export function renderInvoiceDraftPdf(doc: Omit<InvoiceDocument, "number">): DraftPdf {
  const t = texts(doc.language, doc.currency);
  const data = pdfData({ ...doc, number: t.draft.mark });
  return { pdf: compilePdf(TEMPLATE, asDraft(data, t), doc.issueDate, "Entwurfs-PDF", doc), filename: draftFilename(data.title, doc.issueDate, t) };
}

/** Angebot als PDF/A-3b; die Daten kommen fertig formatiert aus quotePdfData */
export function renderQuotePdfData(data: object, date: string, letterhead: Letterhead): Uint8Array {
  return compilePdf(TEMPLATE, data, date, "Angebots-PDF", letterhead);
}

/** Mahnung als PDF/A-3b; die Daten kommen fertig formatiert aus dunningPdfData */
export function renderDunningPdf(data: object, date: string, letterhead: Letterhead): Uint8Array {
  return compilePdf(DUNNING_TEMPLATE, data, date, "Mahnungs-PDF", letterhead);
}

/** Steuerbescheinigung als PDF/A-3b; die Daten kommen fertig formatiert aus steuerbescheinigungPdfData */
export function renderSteuerbescheinigungPdf(data: object, date: string, letterhead: Letterhead): Uint8Array {
  return compilePdf(STEUERBESCHEINIGUNG_TEMPLATE, data, date, "Steuerbescheinigung", letterhead);
}

/** Bilanz zur Hinterlegung als PDF/A-3b, ohne Logo und Akzentfarbe; die Daten kommen aus hinterlegungPdfData */
export function renderHinterlegungPdf(data: object, date: string): Uint8Array {
  return compilePdf(HINTERLEGUNG_TEMPLATE, data, date, "Bilanz-PDF", {});
}

/** Stundennachweis zu einer Rechnung als PDF/A-3b mit dem Logo des Briefkopfs; die Daten kommen aus timesheetPdfData (#417) */
export function renderStundennachweisPdf(data: object, date: string, letterhead: Letterhead): Uint8Array {
  return compilePdf(STUNDENNACHWEIS_TEMPLATE, data, date, "Stundennachweis", letterhead);
}

/** Antwort des BZSt zu einer USt-IdNr. als PDF/A-3b, ohne Logo; die Daten kommen aus ustidBestaetigungPdfData */
export function renderUstidBestaetigungPdf(data: object, date: string): Uint8Array {
  return compilePdf(USTID_BESTAETIGUNG_TEMPLATE, data, date, "Bestätigung-PDF", {});
}

/** Entgeltabrechnung, Lohnkonto, BWA und Kassenbuch als PDF/A-3b, ohne Briefkopf; die Daten kommen fertig formatiert aus lohnabrechnungPdfData, lohnkontoPdfData, bwaPdfData bzw. cashBookPdfData */
export function renderLohnPdf(
  template: "lohnabrechnung.typ" | "lohnkonto.typ" | "lohnsteuerbescheinigung.typ" | "bwa.typ" | "kassenbuch.typ",
  data: object,
  date: string,
  label: string,
  letterhead: Letterhead,
): Uint8Array {
  return compilePdf(join(PACKAGE_DIR, "templates", template), data, date, label, letterhead);
}

/** Fußzeile wie auf der Rechnung: Kontakt, Bank, Steuernummern und WEEE-Reg.-Nr. */
export function footerColumns(seller: InvoiceDocument["seller"], t: Texts = TEXTS.de): string[][] {
  const contact = [seller.name, ...addressLines(seller, seller.land, t), seller.email];
  if (seller.telefon) contact.push(`${t.phone} ${seller.telefon}`);
  const bank: string[] = [];
  if (seller.bank) bank.push(seller.bank);
  if (accountHolder(seller) !== seller.name) bank.push(`${t.accountHolder} ${accountHolder(seller)}`);
  if (seller.iban) bank.push(`IBAN ${formatIban(seller.iban)}`);
  if (seller.bic) bank.push(`BIC ${seller.bic}`);
  const tax: string[] = [];
  if (seller.steuernummer) tax.push(`${t.taxNumber} ${seller.steuernummer}`);
  if (seller.ustId) tax.push(`${t.vatId} ${seller.ustId}`);
  if (seller.weeeNummer) tax.push(`${t.weee} ${seller.weeeNummer}`);
  return [contact, bank, tax];
}

/** Pflichtangaben einer GmbH oder UG (§ 35a Abs. 1 GmbHG), je Angabe ein Text; leer ohne Angaben */
export function legalLines(info: LegalInfo | undefined, t: Texts = TEXTS.de): string[] {
  if (!info) return [];
  const { legal } = t;
  const register = [info.registerCourt, info.registerNumber].filter(Boolean).join(", ");
  return [
    info.legalForm ? `${legal.legalForm}: ${info.legalForm}` : "",
    info.seat ? `${info.soleTrader ? legal.establishment : legal.seat}: ${info.seat}` : "",
    // Ohne Gericht steht die Nummer für sich, z. B. „HRB 12345 HB“
    info.registerCourt ? `${legal.registerCourt}: ${register}` : register,
    info.managingDirectors.length > 0 ? `${legal.managingDirectors}: ${info.managingDirectors.join(", ")}` : "",
    info.supervisoryBoardChair ? `${legal.supervisoryBoardChair}: ${info.supervisoryBoardChair}` : "",
  ].filter(Boolean);
}

/**
 * Die Pflichtangaben als eine Zeile über die ganze Breite unter den Spalten des Fußes; null ohne Angaben, dann bleibt
 * der Fuß wie beim Einzelunternehmen.
 */
export function legalLine(info: LegalInfo | undefined, t: Texts = TEXTS.de): string | null {
  const lines = legalLines(info, t);
  return lines.length > 0 ? lines.join(" · ") : null;
}

/**
 * Fuß für die Vorlagen: Spalten und die Pflichtangaben der Gesellschaft (legal). Stehen deren Platzhalter in der eigenen
 * Fußzeile, ist legal null; ein eigenes Layout, das das nicht kennt (legalFieldOnly), bekommt die Platzhalter leer (#1651).
 */
export function footerData(seller: InvoiceDocument["seller"], t: Texts = TEXTS.de, letterhead: Letterhead = {}, treatment: TaxTreatment = "regulaer") {
  const { options } = letterhead;
  // Nur mit Briefpapier: Ohne stünden die Pflichtangaben nirgends
  if ((letterhead.background || letterhead.backgroundPdf) && options?.footerHidden) return { footer: [], footerFormatted: null, legal: null };
  const columns = options ? activeFooterColumns(options) : null;
  if (!columns) return { footer: footerColumns(seller, t), footerFormatted: null, legal: legalLine(seller.legalInfo, t) };
  const legal = !letterhead.legalFieldOnly && legalInFooter(columns, seller.legalInfo) ? null : legalLine(seller.legalInfo, t);
  const values = { ...footerValues(seller), iban: seller.iban ? formatIban(seller.iban) : "" };
  const footerRows = customFooterRows(columns, letterhead.legalFieldOnly ? { ...values, ...legalFooterValues(undefined) } : values, {
    labels: { taxNumber: t.taxNumber, vatId: t.vatId, weee: t.weee },
    needsVatId: needsSellerVatId(treatment),
    alignValues: options?.footerAlignValues ?? false,
  });
  const footerFormatted = footerRows.map((column) => column.map(flattenFooterLine));
  const footer = footerFormatted.map((column) => column.map((line) => line.map((run) => run.text).join("")));
  const aligned = footerRows.some((column) => column.some((row) => row.label));
  return { footer, footerFormatted, ...(aligned ? { footerRows } : {}), legal };
}

/** Erkennt PNG und JPEG an den ersten Bytes (bildFormat in @haben/core); anderes lehnt Haben als Logo ab */
export function logoFormat(data: Uint8Array): Logo["format"] | null {
  return bildFormat(data);
}

/** Kundennummer auf dem Blatt; das XML nennt sie unabhängig davon als Käuferkennung */
export const showsCustomerNumber = (doc: Letterhead & { buyer: { kundennummer?: string } }): boolean =>
  Boolean(doc.buyer.kundennummer) && doc.options?.customerNumber !== false;

/** Auftrag für den Render-Prozess: gleiche Vorlage und Daten wie beim PDF, Logo und Briefpapier als Dateien neben der Vorlage */
export function renderJob(art: "beleg" | "mahnung", data: object, letterhead: Letterhead): RenderJob {
  const template = layoutTemplate(art, letterhead);
  const workspace = join(PACKAGE_DIR, "templates");
  const files = [
    ...(letterhead.logo ? [{ name: `logo.${letterhead.logo.format}`, base64: Buffer.from(letterhead.logo.data).toString("base64") }] : []),
    ...(letterhead.background
      ? [{ name: `briefpapier.${letterhead.background.format}`, base64: Buffer.from(letterhead.background.data).toString("base64") }]
      : []),
  ];
  return { workspace, main: join(workspace, template), data: templateInputs(data, letterhead), files };
}

function compilePdf(template: string, data: object, date: string, label: string, letterhead: Letterhead): Uint8Array {
  if (letterhead.pdfFrom && (template === TEMPLATE || template === DUNNING_TEMPLATE)) {
    return letterhead.pdfFrom({ template: template === TEMPLATE ? "rechnung.typ" : "mahnung.typ", data: templateInputs(data, letterhead), date });
  }
  // Eingebautes Layout der Belegart statt der bisherigen Vorlage
  const vorlage =
    template === TEMPLATE || template === DUNNING_TEMPLATE
      ? join(PACKAGE_DIR, "templates", layoutTemplate(template === TEMPLATE ? "beleg" : "mahnung", letterhead))
      : template;
  const typst = getCompiler();
  // Logo und Briefpapier liegen nur für diesen Lauf als Dateien neben der Vorlage
  const shadows = [
    ...(letterhead.logo ? [[`logo.${letterhead.logo.format}`, letterhead.logo.data] as const] : []),
    ...(letterhead.background ? [[`briefpapier.${letterhead.background.format}`, letterhead.background.data] as const] : []),
  ].map(([file, bytes]) => [join(PACKAGE_DIR, "templates", file), bytes] as const);
  for (const [path, bytes] of shadows) typst.mapShadow(path, Buffer.from(bytes));
  try {
    return compileWith(typst, vorlage, templateInputs(data, letterhead), date, label);
  } finally {
    for (const [path] of shadows) typst.unmapShadow(path);
  }
}
