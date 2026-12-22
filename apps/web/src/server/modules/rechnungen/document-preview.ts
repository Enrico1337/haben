import {
  computeInvoice,
  correctionCalculation,
  DEFAULT_OPTIONS,
  discountSchema,
  ITEM_NUMBER_MAX,
  type LayoutDocumentType,
  LINE_DESCRIPTION_MAX,
  LINE_DETAIL_MAX,
  letterheadDesignInputSchema,
  orderRateAmounts,
  paymentPlanSchema,
  planSchedule,
  QUOTE_LINE_KINDS,
  skontoStufeSchema,
  TAX_TREATMENT_KEYS,
  type UnitLabel,
  inBasisPoints,
  inCents,
  inMillis,
} from "@haben/core";
import { land } from "../../../lib/land.ts";
import {
  asDraft,
  type Buyer,
  type Seller,
  type InvoiceDocument,
  type Letterhead,
  pdfData,
  quotePdfData,
  type QuoteDocument,
  type RenderedSheet,
  renderJob,
  type SheetData,
  sheetText,
  type SheetTextPart,
  templateInputs,
  texts,
} from "@haben/dokumente";
import { z } from "zod";
import { db } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import {
  customLayoutFor,
  mitEingebautemLayout,
  customLayoutJob,
  fontsForRender,
  dataForVersion,
  ansprechpartnerSnapshot,
  backgroundPreview,
  contactPersonProblem,
  deliveryAddressSchema,
  getContact,
  layoutRenderer,
  loadCompany,
  loadLetterhead,
  rendererFor,
  typstMeldung,
} from "../stammdaten/index.ts";
import { deductedRefs } from "./advance-deductions.ts";
import { buyerFrom, draftSeller, lineLayoutOf } from "./invoice-document.ts";
import { directDebitFor } from "./lastschrift.ts";
import { documentDeliveryAddress } from "./delivery-address.ts";
import { documentReferences, referenceColumns, referenceFieldsSchema } from "./order-references.ts";
import { quoteCalculation } from "./quote-calculation.ts";
import { factoringSchema } from "./factoring.ts";
import { outgoingTaxColumns, outgoingTaxDetailsSchema } from "./tax-details.ts";
import { angebotMitPlatzhaltern, rechnungMitPlatzhaltern } from "./beleg-platzhalter.ts";

/*
 * Echtes Blatt für die Vorschau der Belegeditoren: dieselbe Vorlage und dieselben Daten wie beim PDF, aber aus dem
 * Stand des Formulars. Gespeichert wird nichts. Beim Tippen ist vieles noch unfertig, deshalb prüft das Schema weniger
 * als das Speichern; unvollständige Positionen lässt der Editor weg.
 */

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .or(z.literal(""));

export const documentPreviewSchema = z.object({
  kind: z.enum(["rechnung", "storno", "korrektur", "angebot"]),
  number: z.string().max(100),
  issueDate: date,
  dueDate: date,
  validUntil: date.nullable(),
  serviceFrom: date.nullable(),
  serviceTo: date.nullable(),
  // Unfertige Feldtexte kommen als 0 an; ein leeres dueDate hält ihre Fälligkeit in der Vorschau leer
  paymentTermDays: z.number().int().min(0).max(1000).catch(0),
  contactId: z.uuid().nullable(),
  /** Ansprechpartner des Kunden (#424), für die Zeile „z. Hd.“ in der Vorschau */
  contactPersonId: z.uuid().nullable().default(null),
  /** Gewähltes Zahlungskonto (#1887); null = Standard aus den Firmendaten */
  bankverbindungId: z.uuid().nullable().default(null),
  factoring: factoringSchema.nullable().catch(null).optional(),
  ...referenceFieldsSchema,
  // Unfertige Lieferanschrift beim Tippen: Die Vorschau zeigt sie erst, wenn sie vollständig ist
  deliveryAddress: deliveryAddressSchema.nullable().catch(null).default(null),
  lines: z
    .array(
      z.object({
        description: z.string().max(500),
        detail: z.string().max(LINE_DETAIL_MAX).default(""),
        itemNumber: z.string().max(ITEM_NUMBER_MAX).default(""),
        // Ganzzahlig, aber ohne Vorzeichenprüfung: Abzüge der Schlussrechnung, Storno und Korrektur sind negativ
        quantity: inMillis(z.number().int()),
        unit: z.string().max(20),
        unitPrice: inCents(z.number().int()),
        taxRate: inBasisPoints(z.number().int()),
        discount: z.nullable(discountSchema).default(null),
        kind: z.enum(QUOTE_LINE_KINDS).nullable().default(null),
        /** Arbeits-, Maschinen- und Fahrtkosten (§ 35a EStG, #712) */
        arbeitskosten: z.boolean().default(false),
        /** Überschrift, Zwischensumme und ausgeblendeter Preis auf dem Blatt (#2084) */
        heading: z.string().max(LINE_DESCRIPTION_MAX).default(""),
        subtotalAfter: z.boolean().default(false),
        hidePrice: z.boolean().default(false),
        /** Abzug einer Abschlagsrechnung: zählt nicht zur Grundlage des Gesamtrabatts (discountBasis) */
        deductionOf: z.string().max(100).optional(),
      }),
    )
    .max(500),
  discount: z.nullable(discountSchema).default(null),
  plan: paymentPlanSchema,
  intro: z.string().max(4000),
  note: z.string().max(4000),
  propertyRetention: z.boolean().default(false),
  groupedNumbering: z.boolean().default(false),
  taxTreatment: z.enum(TAX_TREATMENT_KEYS),
  exemptionReason: z.string().max(600),
  // Unfertige Ortsangaben beim Tippen blockieren die reine Vorschau nicht; gespeichert wird hier nichts.
  taxDetails: outgoingTaxDetailsSchema.catch(null),
  priceMode: z.enum(["netto", "brutto"]),
  language: z.enum(["de", "en"]),
  variant: z.enum(["abschlag", "schluss"]).nullable(),
  corrects: z.object({ number: z.string().nullable(), issueDate: z.string() }).nullable(),
  /** Korrektur: Gesamtstand je Satz von Rechnung und festgeschriebenen Korrekturen, wie im Editor (#2079) */
  correctionBasis: z
    .array(z.object({ rate: inBasisPoints(z.number().int()), base: inCents(z.number().int()), tax: inCents(z.number().int()) }))
    .max(10)
    .nullable()
    .default(null),
  currency: z.string().max(3),
  // Beim Tippen lässt der Editor auch Fristen über 120 Tage durch; solche Stufen fehlen auf dem Blatt, wie das Speichern sie ablehnt
  skonto: z
    .array(z.object({ days: z.number(), percent: inBasisPoints(z.number()) }))
    .max(10)
    .transform((stufen) => stufen.filter((stufe) => skontoStufeSchema.safeParse(stufe).success)),
  sepaMandateId: z.uuid().nullable(),
  paidPayment: z.object({ paidVia: z.string().trim().min(1).max(120), paidOn: z.iso.date() }).optional(),
  design: letterheadDesignInputSchema,
});

export type DocumentPreviewInput = z.input<typeof documentPreviewSchema>;
type Input = z.output<typeof documentPreviewSchema>;

export class DocumentPreviewError extends UserError {}

export interface DocumentPreview extends RenderedSheet {
  text: SheetTextPart[];
}

/** Ungespeicherte Gestaltung aus dem Panel über der gespeicherten */
export function withDesign(letterhead: Letterhead, design: Input["design"]): Letterhead {
  // Die Optionen der Layouts gehören nicht zu den Schaltern; renderPreview nimmt sie mit dem Layout der Belegart
  const { accent, layoutOptions: _layoutOptions, ...options } = design;
  // Wie beim Speichern (saveDesign): Eine eigene Farbe gilt statt der des Layouts, solange das Panel nichts anderes sagt
  const eigeneFarbe = accent ? { accentFromLayout: false } : {};
  return { ...letterhead, ...(accent ? { accent } : {}), options: { ...DEFAULT_OPTIONS, ...letterhead.options, ...eigeneFarbe, ...options } };
}

async function previewBuyer(contactId: string | null, contactPersonId: string | null): Promise<Buyer> {
  const found = contactId ? await getContact(contactId) : null;
  // Die Vorschau zeigt „z. Hd.“ wie das spätere PDF: nur eine Person dieses Kunden, sonst keine Zeile
  const person =
    found && (await contactPersonProblem(db, found.contact.id, contactPersonId, contactPersonId)) === null
      ? await ansprechpartnerSnapshot(db, contactPersonId)
      : undefined;
  return found ? buyerFrom(found.contact, person) : { name: "[Kunde wählen]", strasse: "", plz: "", ort: "", land: land.inland };
}

function invoiceDocument(
  input: Input,
  seller: Seller,
  buyer: Buyer,
  letterhead: Letterhead,
  directDebit: InvoiceDocument["directDebit"],
  deducted: NonNullable<InvoiceDocument["deducted"]>,
): InvoiceDocument {
  if (input.kind === "angebot") throw new DocumentPreviewError("Ein Angebot ist keine Rechnung.");
  const own = computeInvoice(input.lines, input.priceMode, input.discount);
  // Eine Korrektur rechnet ihre Steuer aus dem Gesamtstand wie beim Speichern und Festschreiben (#2079)
  const { lineNets, totals } =
    input.kind === "korrektur" && input.correctionBasis ? correctionCalculation(own, input.lines, input.priceMode, input.correctionBasis) : own;
  const treatment = input.taxTreatment;
  const { exemptionReason } = outgoingTaxColumns(input);
  return {
    ...letterhead,
    kind: input.kind,
    format: "zugferd",
    number: input.number,
    issueDate: input.issueDate,
    dueDate: input.dueDate,
    paymentTermDays: input.paymentTermDays,
    ...(input.kind === "rechnung" && input.skonto.length > 0 ? { skonto: input.skonto } : {}),
    ...(input.serviceFrom ? { serviceFrom: input.serviceFrom } : {}),
    ...(input.serviceTo ? { serviceTo: input.serviceTo } : {}),
    currency: input.currency,
    seller,
    buyer,
    ...(input.kind === "rechnung" && !input.sepaMandateId && !input.paidPayment && input.factoring ? { factoring: input.factoring } : {}),
    lines: input.lines.map((line, index) => ({
      position: index + 1,
      description: line.description,
      ...(line.detail ? { detail: line.detail } : {}),
      ...(line.itemNumber ? { itemNumber: line.itemNumber } : {}),
      quantity: line.quantity,
      unit: line.unit as UnitLabel,
      unitPrice: line.unitPrice,
      taxRate: line.taxRate,
      net: lineNets[index]!,
      ...(line.discount ? { discount: line.discount } : {}),
      ...(line.deductionOf ? { deductionOf: line.deductionOf } : {}),
      ...(line.arbeitskosten ? { arbeitskosten: true } : {}),
      ...lineLayoutOf(line),
    })),
    totals,
    ...(input.discount ? { discount: input.discount } : {}),
    ...(input.corrects ? { corrects: { number: input.corrects.number ?? "–", issueDate: input.corrects.issueDate } } : {}),
    ...(input.intro ? { intro: input.intro } : {}),
    ...(input.note ? { note: input.note } : {}),
    ...(input.propertyRetention ? { propertyRetention: true } : {}),
    ...(input.groupedNumbering ? { groupedNumbering: true } : {}),
    // Die Standardbehandlung fehlt im Dokument (fehlt = regulär, InvoiceDocument.taxTreatment)
    ...(treatment !== "regulaer" ? { taxTreatment: treatment } : {}),
    ...(input.priceMode === "brutto" ? { priceMode: input.priceMode } : {}),
    ...(exemptionReason ? { exemptionReason } : {}),
    language: input.language,
    ...(input.variant ? { variant: input.variant } : {}),
    ...(deducted.length > 0 ? { deducted } : {}),
    ...documentReferences(referenceColumns(input)),
    ...documentDeliveryAddress(input),
    ...(directDebit ? { directDebit } : {}),
    ...(input.kind === "rechnung" && input.paidPayment ? { paidPayment: input.paidPayment } : {}),
  };
}

function quoteDocument(input: Input, seller: Seller, buyer: Buyer, letterhead: Letterhead): QuoteDocument {
  const { exemptionReason } = outgoingTaxColumns(input);
  const lines = input.lines.map((line, index) => ({ ...line, position: index + 1 }));
  const calc = quoteCalculation(lines, input.priceMode, input.discount);
  const paymentPlan = input.plan.length > 0 ? planSchedule(input.plan, orderRateAmounts(calc.totals, input.priceMode), input.priceMode) : [];
  return {
    ...letterhead,
    number: input.number,
    issueDate: input.issueDate,
    validUntil: input.validUntil || input.issueDate,
    ...(input.serviceFrom ? { serviceFrom: input.serviceFrom } : {}),
    ...(input.serviceTo ? { serviceTo: input.serviceTo } : {}),
    seller,
    buyer,
    lines: lines.map((line, index) => ({
      position: line.position,
      description: line.description,
      ...(line.detail ? { detail: line.detail } : {}),
      ...(line.itemNumber ? { itemNumber: line.itemNumber } : {}),
      quantity: line.quantity,
      unit: line.unit as UnitLabel,
      unitPrice: line.unitPrice,
      taxRate: line.taxRate,
      net: calc.lineNets[index]!,
      ...(line.discount ? { discount: line.discount } : {}),
      ...(line.kind ? { kind: line.kind } : {}),
      ...(line.arbeitskosten ? { arbeitskosten: true } : {}),
      ...lineLayoutOf(line),
    })),
    totals: calc.totals,
    ...(input.discount ? { discount: input.discount } : {}),
    ...(paymentPlan.length > 0 ? { paymentPlan } : {}),
    ...(input.intro ? { intro: input.intro } : {}),
    ...(input.note ? { note: input.note } : {}),
    ...documentReferences(referenceColumns(input)),
    ...documentDeliveryAddress(input),
    // Die Standardbehandlung fehlt im Dokument (fehlt = regulär, InvoiceDocument.taxTreatment)
    ...(input.taxTreatment !== "regulaer" ? { taxTreatment: input.taxTreatment } : {}),
    ...(exemptionReason ? { exemptionReason } : {}),
    ...(input.priceMode === "brutto" ? { priceMode: input.priceMode } : {}),
    ...(input.groupedNumbering ? { groupedNumbering: true } : {}),
    language: input.language,
    currency: input.currency,
  };
}

/** Das Blatt als SVG samt Text für Screenreader; statt des GiroCodes ein Platzhalter, damit niemand eine Vorschau bezahlt */
export async function documentPreview(input: Input): Promise<DocumentPreview> {
  const [company, stored, buyer] = await Promise.all([loadCompany(), loadLetterhead(), previewBuyer(input.contactId, input.contactPersonId)]);
  const letterhead = withDesign(stored, input.design);
  const directDebit = input.dueDate
    ? await directDebitFor(
        {
          kind: input.kind,
          contactId: input.contactId,
          currency: input.currency,
          dueDate: input.dueDate,
          skonto: input.skonto,
          paymentMethod: input.sepaMandateId ? "lastschrift" : "ueberweisung",
          sepaMandateId: input.sepaMandateId,
        },
        company,
        db,
      )
    : undefined;
  const seller = await draftSeller(db, company, {
    bankverbindungId: input.bankverbindungId,
    paymentMethod: input.sepaMandateId ? "lastschrift" : "ueberweisung",
  });
  // Abgezogene Abschlagsrechnungen wie im Entwurfs-PDF, mit ihrem Anteil nach § 35a EStG (#1667); nur IDs, die es geben kann
  const deducted = input.kind === "rechnung" ? await deductedRefs(input.lines.filter((line) => z.uuid().safeParse(line.deductionOf).success)) : [];
  const t = texts(input.language, input.currency);
  const data =
    input.kind === "angebot"
      ? quotePdfData(angebotMitPlatzhaltern(quoteDocument(input, seller, buyer, letterhead), company))
      : pdfData(rechnungMitPlatzhaltern(invoiceDocument(input, seller, buyer, letterhead, directDebit, deducted), company));
  const { draft: _noMark, ...sheet } = asDraft(data, t);
  return renderPreview(
    input.kind === "angebot" ? "angebot" : "rechnung",
    "rechnung.typ",
    sheet,
    letterhead,
    () => sheetText(sheet as unknown as SheetData),
    input.design.layoutOptions,
  );
}

/**
 * Setzt die Daten eines Blatts als SVG. Mit eigenem Layout dasselbe wie beim Festschreiben: Quelltext aus der Datenbank,
 * Daten wie für die eingebaute Vorlage. Auch für die Mahnung (dunningPreview).
 */
export async function renderPreview(
  type: LayoutDocumentType,
  template: "rechnung.typ" | "mahnung.typ",
  sheet: object,
  letterhead: Letterhead,
  text: () => SheetTextPart[],
  /** Ungespeicherte Optionen der eingebauten Layouts aus dem Panel */
  layoutOptions?: Record<string, Record<string, string>>,
): Promise<DocumentPreview> {
  const previewLetterhead = letterhead.backgroundPdf ? { ...letterhead, background: await backgroundPreview() } : letterhead;
  const layout = await customLayoutFor(type);
  const job = layout
    ? await customLayoutJob(layout, dataForVersion(layout.schemaVersion, templateInputs(sheet, previewLetterhead)), previewLetterhead, await fontsForRender())
    : renderJob(template === "mahnung.typ" ? "mahnung" : "beleg", sheet, await mitEingebautemLayout(type, previewLetterhead, layoutOptions));
  try {
    const renderer = layout ? await rendererFor(layout) : layoutRenderer;
    const sheet = await renderer.render(job);
    // Fehlende Schriften zählen nur bei eigenen Layouts (#1376); die eingebauten bringen ihre Schriften mit
    return { ...sheet, missingFonts: layout ? sheet.missingFonts : [], text: text() };
  } catch (error) {
    if (layout) throw new DocumentPreviewError(`Das Layout „${layout.name}“ ließ sich nicht setzen: ${typstMeldung(error)}`);
    throw new DocumentPreviewError(
      `Die Vorschau ließ sich nicht erzeugen. ${error instanceof Error && error.message.includes("Zeitlimit") ? error.message : "Das PDF ist davon nicht betroffen."}`,
    );
  }
}
