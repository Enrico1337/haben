import {
  addDays,
  countsInTotal,
  discountFromColumns,
  documentDiscountProblem,
  planProblem,
  quoteLineKindProblem,
  QUOTE_VALID_DAYS,
  type UnitLabel,
  quoteInvoiceProblem,
  finalAbschlaege,
  outgoingTaxIssues,
  treatmentIssues,
} from "@haben/core";
import { buildQuotePdf, texts } from "@haben/dokumente";
import { asc, eq } from "drizzle-orm";
import { land } from "../../../lib/land.ts";
import {
  ansprechpartnerSnapshot,
  contactPersonProblem,
  loadCompany,
  loadLetterhead,
  sellerIssues,
  withCustomLayout,
  type Company,
} from "../stammdaten/index.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { melden } from "../webhooks/index.ts";
import { assertNumberingCurrent, circleContact, circleFor, customerNumberConflict, documentNumber, peekNumber, takeNumber } from "./number-counter.ts";
import { lineLayout } from "./draft-line.ts";
import { openAbschlaege } from "./advance-deductions.ts";
import type { DraftInput } from "./draft-schema.ts";
import { uebernommeneBankverbindung } from "./beleg-bankverbindung.ts";
import type { ExternalReference } from "./external-reference.ts";
import { buyerFrom, buyerIssues, draftSeller, invoiceDiscountOf, lineDiscountOf } from "./invoice-document.ts";
import { insertDraft } from "./invoice-drafts.ts";
import { orderLines } from "./quote-calculation.ts";
import { quoteDocumentFor } from "./quote-document.ts";
import { quoteDraftSchema, type Quote, type QuoteDraftInput, type QuoteLine } from "./quote-draft-schema.ts";
import { insertQuoteDraft } from "./quote-drafts.ts";
import { nextRevision, revisionNumbering } from "./quote-revision.ts";
import { QuoteError } from "./quote-error.ts";
import { lockDraft, lockQuote } from "./quote-lock.ts";
import { assertDraftVersion, DRAFT_CHANGED, draftVersion } from "./draft-version.ts";
import { getQuote, quoteBilling } from "./quotes-read.ts";
import { InvoiceError } from "./invoice-error.ts";
import { withLineDetails } from "./quote-line-details.ts";
import { quoteCurrencyIssues } from "./quote-currency.ts";
import type { Invoice } from "./invoices.ts";
import { copyQuoteAttachments } from "./quote-attachments.ts";
import { storeQuoteChoices } from "./quote-choices.ts";
import { confirmationInvoiceOfQuote } from "./quote-billing.ts";
import { referenceColumns, referencesFromQuote } from "./order-references.ts";
import { defaultSkonto } from "./skonto.ts";
import { angebotMitPlatzhaltern, mitVorlage, textMitVorlage } from "./beleg-platzhalter.ts";
import { generatedPdf, storeGeneratedPdf } from "../../erzeugtes-pdf.ts";

/**
 * Angebote: eigener Nummernkreis (AN-2026-001), PDF mit der Rechnungsvorlage, keine Buchung.
 * Ein festgeschriebenes Angebot bleibt unverändert (Handelsbrief, § 257 HGB); aus ihm entsteht
 * auf Wunsch ein Rechnungsentwurf mit denselben Positionen.
 */

/** Positionen einer Abschlagsrechnung aus einer Zeile des Zahlungsplans, mit der Zeile (quote-plan.ts) */
export interface AbschlagPlanLines {
  row: number;
  lines: { description: string; quantity: number; unit: UnitLabel; unitPrice: number; taxRate: 1900 | 700 | 0; arbeitskosten?: boolean }[];
}

/** Berechnet die Positionen in der Transaktion, die das Angebot gesperrt hat, nach der Auswahl des Kunden */
export type PlanLinesFor = (tx: Tx, quote: Quote, lines: QuoteLine[], choices: number[]) => Promise<AbschlagPlanLines>;

/** Was vor dem Festschreiben fehlt; leere Liste = bereit */
export async function quoteIssues(id: string): Promise<string[]> {
  const data = await getQuote(id);
  if (!data) return ["Angebot nicht gefunden"];
  const { quote, lines, contact } = data;
  const company = await loadCompany();
  const issues = sellerIssues(company).map((issue) => `Firmendaten: ${issue}`);
  issues.push(...outgoingTaxIssues(quote.taxTreatment, quote.taxDetails, company.kleinunternehmer, land.inland));
  issues.push(
    ...treatmentIssues(
      quote.taxTreatment,
      {
        rates: lines.map((line) => line.taxRate),
        sellerUstId: company.ustId,
        buyerUstId: contact?.ustId,
        buyerCountry: contact?.land,
        buyerPostalCode: contact?.plz,
        buyerVatTerritory: contact?.vatTerritory,
        foreignPlace: quote.taxDetails?.foreignPlace,
        exemptionReason: quote.exemptionReason,
      },
      land.inland,
    ),
  );
  if (quote.taxTreatment === "steuerfrei" && !quote.exemptionReason) issues.push("Befreiungsvorschrift fehlt");
  if (data.revisions.previous && data.revisions.previous.contactId !== quote.contactId) {
    issues.push("Eine Revision geht an denselben Kunden wie die ersetzte Fassung");
  }
  issues.push(...buyerIssues(company.quoteNumberFormat, contact));
  if (lines.length === 0) issues.push("Keine Positionen");
  if (quote.gross <= 0) issues.push("Angebotssumme muss positiv sein");
  const kindProblem = quoteLineKindProblem(lines);
  if (kindProblem) issues.push(kindProblem);
  // Nur die Positionen, die zur Summe zählen: Aus ihnen entsteht der Zahlungsplan (#516)
  issues.push(...quoteCurrencyIssues(quote, lines.filter(countsInTotal), company));
  const planIssue = planProblem(quote.paymentPlan, quote.priceMode === "brutto" ? quote.gross : quote.net);
  if (planIssue) issues.push(planIssue);
  return issues;
}

type Contact = typeof schema.contacts.$inferSelect;

/**
 * Wie bei Rechnungen: Nummer lesen, PDF erzeugen, erst dann mit `take` schreiben (number-counter.ts); {KUNDENNR} wird zur
 * Kundennummer des Käufers, der Kreis beim Zähler je Kunde der des Kunden (#1426)
 */
async function counterNumbering(tx: Tx, company: Company, quote: Quote, contact: Contact, kundennummer: string | undefined) {
  const circle = await circleFor(tx, "angebot", quote.issueDate);
  const numberContactId = circleContact(company.quoteCounterPerCustomer, quote.contactId!);
  if (numberContactId !== null) {
    const conflict = await customerNumberConflict(tx, contact);
    if (conflict) {
      throw new QuoteError(`Die Kundennummer ${contact.kundennummer} hat auch „${conflict}“; mit Zähler je Kunde muss sie eindeutig sein.`);
    }
  }
  const counter = await peekNumber(tx, "angebot", circle, numberContactId);
  const number = await documentNumber(tx, "angebot", company.quoteNumberFormat, quote.issueDate, counter, kundennummer);
  return {
    number,
    columns: { numberYear: circle, numberCounter: counter, numberContactId },
    take: async () => {
      await takeNumber(tx, "angebot", circle, counter, numberContactId);
      const used = { format: company.quoteNumberFormat, date: quote.issueDate, year: circle, contactId: numberContactId };
      await assertNumberingCurrent(tx, "angebot", used, quote.contactId!);
    },
  };
}

/**
 * Festschreiben: Nummer ziehen, PDF erzeugen, sperren – in einer Transaktion, ohne Lücke bei Fehlern. Mit `version` nur
 * der Stand, den die Person gespeichert oder geladen hat (draft-version.ts).
 */
export async function finalizeQuote(actor: string, id: string, version?: string): Promise<Quote> {
  // Ein geänderter Entwurf zuerst nennen, nicht was in dessen Stand fehlt; verbindlich prüft es die Sperre unten
  if (version !== undefined && (await draftVersion(db, "angebot", id)) !== version) throw new QuoteError(DRAFT_CHANGED);
  const issues = await quoteIssues(id);
  if (issues.length > 0) throw new QuoteError(`Noch nicht bereit: ${issues.join(", ")}.`);
  return withActor(actor, async (tx) => {
    const quote = await lockDraft(tx, id);
    await assertDraftVersion(tx, "angebot", id, version, (message) => new QuoteError(message));
    const company = await loadCompany(tx);
    const lines = await tx.select().from(schema.quoteLines).where(eq(schema.quoteLines.quoteId, id)).orderBy(asc(schema.quoteLines.position));
    const [contact] = await tx.select().from(schema.contacts).where(eq(schema.contacts.id, quote.contactId!));
    const seller = await draftSeller(tx, company, quote);
    const buyer = buyerFrom(contact!, await ansprechpartnerSnapshot(tx, quote.contactPersonId));
    const numbering = quote.replacesQuoteId ? await revisionNumbering(tx, quote) : await counterNumbering(tx, company, quote, contact!, buyer.kundennummer);
    const { number } = numbering;
    // Platzhalter in Einleitung und Hinweis (#1334) auflösen; so stehen sie auch im Angebot
    const doc = angebotMitPlatzhaltern(quoteDocumentFor(quote, lines, seller, buyer, number), company);
    const pdf = await withCustomLayout("angebot", await loadLetterhead(tx), (letterhead) => buildQuotePdf({ ...doc, ...letterhead }), tx);
    const pdfSha256 = await storeGeneratedPdf(tx, pdf);
    const now = new Date();
    await numbering.take();
    const [finalized] = await tx
      .update(schema.quotes)
      .set({
        status: "final",
        number,
        ...numbering.columns,
        contactVersion: contact!.version,
        seller,
        // Ab hier gilt die Kopie des Zahlungskontos im Verkäufer; ohne Verweis lässt sich das Konto löschen (#1887)
        bankverbindungId: null,
        buyer,
        net: doc.totals.net,
        tax: doc.totals.tax,
        gross: doc.totals.gross,
        ...textMitVorlage(quote, doc),
        pdfSha256,
        lockedAt: now,
        updatedAt: now,
      })
      .where(eq(schema.quotes.id, id))
      .returning();
    await melden(tx, "angebot.festgeschrieben", id);
    return finalized!;
  });
}

/** Abschlag: eine Position zum Steuersatz mit dem größten Anteil am Angebot, Betrag offen */
function abschlagPosition(
  lines: { quantity: number; unitPrice: number; taxRate: number }[],
  quote: { number: string | null; issueDate: string },
  t: ReturnType<typeof texts>,
) {
  const mainRate = lines.reduce<{ rate: number; amount: number } | null>((best, line) => {
    const amount = Math.abs(line.quantity * line.unitPrice);
    return !best || amount > best.amount ? { rate: line.taxRate, amount } : best;
  }, null)?.rate;
  return {
    description: t.abschlagFromQuote(quote.number ?? "", t.date(quote.issueDate)),
    quantity: 1000,
    unit: "Psch." as UnitLabel,
    unitPrice: 0,
    taxRate: (mainRate ?? 0) as 1900 | 700 | 0,
  };
}

/**
 * Rechnungsentwurf aus dem Angebot: Kunde, Positionen, Leistungszeitraum und Umsatzsteuer übernommen,
 * Datum heute, Zahlungsziel, Skonto und Format wie bei neuen Rechnungen. Das Angebot gilt damit als angenommen.
 * Entwurf und Verknüpfung entstehen in einer Transaktion mit gesperrtem Angebot.
 *
 * - `abschlag`: Abschlagsrechnung mit einer Position „Abschlag gemäß Angebot …“, den Betrag trägst du ein. Das Angebot
 *   bleibt offen für weitere Abschläge und die Schlussrechnung.
 * - `schluss`: Schlussrechnung mit allen Positionen; abgezogen werden die festgeschriebenen Abschläge dieses Angebots.
 *
 * Die REST-API (#2432) hängt `extraLines` nach den Positionen des Angebots an, `lineDetails` Text an einzelne (#2473), und gibt dem
 * Entwurf eine externe Referenz; der eindeutige Index invoices_external_ref verhindert ein Duplikat.
 */
export async function quoteToInvoice(
  actor: string,
  id: string,
  today: string,
  variant: "abschlag" | "schluss" | null = null,
  options: {
    choices?: number[] | null;
    planLines?: PlanLinesFor;
    extraLines?: DraftInput["lines"];
    reference?: ExternalReference;
    /** REST-API (#2473): Text je Position des Angebots (Nummer im Angebot), angehängt an deren Positionstext, etwa Seriennummern */
    lineDetails?: { position: number; detail: string }[];
    /** REST-API (#913): ersetzt die Lieferanschrift des Angebots für diese Rechnung, null = wie Rechnungsanschrift; fehlt = die des Angebots */
    deliveryAddress?: DraftInput["deliveryAddress"];
  } = {},
): Promise<Invoice> {
  return withActor(actor, async (tx) => {
    const locked = await lockQuote(tx, id);
    const problem = quoteInvoiceProblem(locked) ?? (await confirmationInvoiceOfQuote(id, tx));
    if (problem) throw new QuoteError(problem);
    // Wie die Oberfläche: Nach festgeschriebenen Abschlägen rechnet nur die Schlussrechnung ab, sonst doppelt (#2432)
    if (variant === null && finalAbschlaege(await quoteBilling(id, null, tx)).length > 0) {
      throw new QuoteError("Zum Angebot gibt es Abschlagsrechnungen; die Schlussrechnung bitte in Haben erstellen.");
    }
    // Auswahl des Kunden zuerst festhalten: Rechnung, Abschläge und Auftragsbestätigung beruhen auf ihr
    if (options.choices) await storeQuoteChoices(tx, id, options.choices);
    const { lines: allLines, contact, choices } = (await getQuote(id, tx))!;
    const lines = withLineDetails(orderLines(allLines, choices), options.lineDetails ?? []);
    const company = await loadCompany(tx);
    const t = texts(locked.language);
    const planned = variant === "abschlag" && options.planLines ? await options.planLines(tx, locked, allLines, choices) : null;
    const abschlagLine = abschlagPosition(lines, locked, t);
    const advances =
      variant === "schluss"
        ? (await openAbschlaege(null, tx)).filter((a) => a.quoteId === id && a.contactId === locked.contactId && a.taxTreatment === locked.taxTreatment)
        : [];
    const deducts = advances.map((a) => a.id);
    // Angebotsdaten sind geplant, keine bestätigte Schlussleistung. Neue Schlussrechnungen schlagen heute vor;
    // das tatsächliche Leistungsdatum lässt sich vor der Festschreibung im Entwurf berichtigen.
    const newFinal = advances.some((a) => a.advanceType !== null);
    // Die Person des Angebots geht in die Rechnung über, solange sie noch aktiv ist; sonst wählt man in der Rechnung neu
    const contactPersonId =
      locked.contactPersonId && (await contactPersonProblem(tx, locked.contactId, locked.contactPersonId)) === null ? locked.contactPersonId : null;
    const invoiceLines: DraftInput["lines"] = [
      ...lines.map((line) => ({
        description: line.description,
        detail: line.detail,
        itemNumber: line.itemNumber,
        quantity: line.quantity,
        unit: line.unit as UnitLabel,
        unitPrice: line.unitPrice,
        taxRate: line.taxRate as 1900 | 700 | 0,
        ...lineDiscountOf(line),
        arbeitskosten: line.arbeitskosten,
        ...lineLayout(line),
      })),
      ...(options.extraLines ?? []),
    ];
    // Zusatzzeilen der API (#2432) wie draftSchema prüfen (höchstens 200 Positionen, Gesamtrabatt); ohne sie hat finalizeQuote schon geprüft
    if (options.extraLines?.length && variant !== "abschlag") {
      if (invoiceLines.length > 200) throw new InvoiceError("Höchstens 200 Positionen je Rechnung, mit den Positionen des Angebots.");
      const discountProblem = documentDiscountProblem(invoiceLines, invoiceDiscountOf(locked).discount);
      if (discountProblem) throw new InvoiceError(discountProblem);
    }
    const invoice = await insertDraft(
      tx,
      {
        contactId: locked.contactId,
        contactPersonId,
        bankverbindungId: await uebernommeneBankverbindung(tx, locked),
        issueDate: today,
        serviceFrom: newFinal ? today : locked.serviceFrom,
        serviceTo: newFinal ? null : locked.serviceTo,
        paymentTermDays: company.paymentTermDays,
        skonto: defaultSkonto(company, contact, company.paymentTermDays),
        format: contact?.defaultFormat ?? (contact?.leitwegId ? "xrechnung-cii" : company.defaultFormat),
        intro: mitVorlage(locked).intro,
        note: texts(locked.language).fromQuote(locked.number ?? "", texts(locked.language).date(locked.issueDate)),
        ...referencesFromQuote(locked),
        taxTreatment: locked.taxTreatment,
        exemptionReason: locked.exemptionReason,
        taxDetails: locked.taxDetails,
        priceMode: locked.priceMode,
        groupedNumbering: locked.groupedNumbering,
        deliveryAddress: options.deliveryAddress === undefined ? locked.deliveryAddress : options.deliveryAddress,
        language: locked.language,
        currency: locked.currency,
        variant,
        deducts,
        quoteId: id,
        // Der Abschlag ist schon rabattiert berechnet; Rechnung und Schlussrechnung übernehmen die Rabatte des Angebots
        ...(variant === "abschlag" ? {} : invoiceDiscountOf(locked)),
        lines: variant === "abschlag" ? (planned?.lines ?? [abschlagLine]) : invoiceLines,
      },
      { ...(planned ? { paymentPlanRow: planned.row } : {}), ...options.reference },
    );
    // invoice_id setzt insertDraft (syncQuoteBilling): ein Abschlag rechnet das Angebot noch nicht ab, erst die Schlussrechnung
    // bzw. die Rechnung über alles
    await tx
      .update(schema.quotes)
      .set({ decision: "angenommen", decidedAt: locked.decidedAt ?? new Date(), updatedAt: new Date() })
      .where(eq(schema.quotes.id, id));
    if (locked.decision !== "angenommen") await melden(tx, "angebot.angenommen", id);
    return invoice;
  });
}

/**
 * Neuer Entwurf mit Kunde, Positionen und Anhängen eines vorhandenen Angebots, Datum und Gültigkeit neu. Mit `revision` die
 * nächste Fassung desselben Angebots (#1570): Sie behält den Leistungszeitraum und ersetzt das Angebot beim Festschreiben.
 */
export async function copyQuote(actor: string, id: string, today: string, revision = false): Promise<Quote> {
  const data = await getQuote(id);
  if (!data) throw new QuoteError("Angebot nicht gefunden.");
  const { quote, lines } = data;
  const validDays = Math.max(0, Math.round((Date.parse(quote.validUntil) - Date.parse(quote.issueDate)) / 86_400_000));
  const input: QuoteDraftInput = {
    contactId: quote.contactId,
    bankverbindungId: await uebernommeneBankverbindung(db, quote),
    // Eine Kopie behält die Person, solange sie noch aktiv ist
    contactPersonId: quote.contactPersonId && (await contactPersonProblem(db, quote.contactId, quote.contactPersonId)) === null ? quote.contactPersonId : null,
    issueDate: today,
    validUntil: addDays(today, validDays || QUOTE_VALID_DAYS),
    serviceFrom: revision ? quote.serviceFrom : null,
    serviceTo: revision ? quote.serviceTo : null,
    // Mit Platzhaltern, wie im Entwurf des Originals, nicht mit dessen Werten (#1334)
    ...mitVorlage(quote),
    ...referenceColumns(quote),
    taxTreatment: quote.taxTreatment,
    exemptionReason: quote.exemptionReason,
    taxDetails: quote.taxDetails,
    priceMode: quote.priceMode,
    groupedNumbering: quote.groupedNumbering,
    deliveryAddress: quote.deliveryAddress,
    language: quote.language,
    currency: quote.currency,
    discount: discountFromColumns(quote.discountPercent, quote.discountAmount),
    paymentPlan: quote.paymentPlan,
    paymentPlanInConfirmation: quote.paymentPlanInConfirmation,
    lines: lines.map((line) => ({
      description: line.description,
      detail: line.detail,
      itemNumber: line.itemNumber,
      quantity: line.quantity,
      unit: line.unit as UnitLabel,
      unitPrice: line.unitPrice,
      taxRate: line.taxRate as 1900 | 700 | 0,
      kind: line.kind,
      ...lineDiscountOf(line),
      arbeitskosten: line.arbeitskosten,
      ...lineLayout(line),
    })),
  };
  const parsed = quoteDraftSchema.parse(input);
  return withActor(actor, async (tx) => {
    const copy = await insertQuoteDraft(tx, parsed, undefined, revision ? await nextRevision(tx, id) : undefined);
    await copyQuoteAttachments(tx, id, copy.id);
    return copy;
  });
}

export async function loadQuotePdf(id: string) {
  const [row] = await db.select().from(schema.quotes).where(eq(schema.quotes.id, id));
  const pdf = row && (await generatedPdf(row.pdf, row.pdfSha256));
  if (!pdf || !row.number) return null;
  return { pdf, filename: `Angebot-${row.number}.pdf` };
}
