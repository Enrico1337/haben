import { kostenstellenZurWahl } from "../modules/kostenstellen/index.ts";
import { inCents, previousMonthKey } from "@haben/core";
import { notFound } from "@tanstack/react-router";
import {
  correctionDetails,
  correctionSelectionSchema,
  invoiceIdsByText,
  invoicesSentByMail,
  leistungsmonatHinweisFuer,
  listDeliveryNotes,
  mailsForInvoice,
} from "../modules/rechnungen/index.ts";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { bankkontoStand } from "../../lib/kontenkarten.ts";
import { ausbuchbarerRest, invoicePaymentList, listAccounts, listWriteOffs, zahlungVonHandMoeglich } from "../modules/bank/index.ts";
import { buchungenZu } from "../modules/buchhaltung/index.ts";
import { kleinunternehmerStand, openPositions, umsatzImMonat } from "../modules/auswertungen/index.ts";
import { deliverSoon, deliveryForInvoice } from "../modules/ablage/index.ts";
import { serviceEntriesOfInvoice } from "../modules/leistungen/index.ts";
import { editorContext } from "../modules/stammdaten/index.ts";
import { authMiddleware, readMiddleware } from "../middleware.ts";
import {
  cancelInvoice,
  copyInvoice,
  createCorrection,
  createDraft,
  deleteDraft,
  documentPreview,
  documentPreviewSchema,
  draftSchema,
  finalizeInvoice,
  UmsatzgrenzeError,
  finalizeIssues,
  type getInvoice,
  invoiceSummary,
  lastFinalizedByCircle,
  listInvoices,
  newDraftDefaults,
  numbering,
  contactNumbering,
  abschlagLinks,
  openAbschlaege,
  invoiceSettlementReversalSchema,
  invoiceSettlementSchema,
  invoiceSettlementView,
  reverseInvoiceSettlement,
  settleInvoices,
  setNextNumber,
  updateDraft,
} from "../modules/rechnungen/index.ts";
import { db, schema } from "../db/index.ts";
import { dunningsFor, invoiceEditorQuotes, invoiceWithVersion, quoteOfInvoice } from "../modules/rechnungen/index.ts";
import { today } from "../today.ts";
import { detailId, draftVersionSchema, textSucheSchema } from "./schemas.ts";

/** Ohne PDF und XML, die gehen über die Download-Routen; das PDF liegt in der Spalte oder im Dokumentenspeicher (#2835) */
function withoutFiles<T extends { pdf: unknown; pdfSha256: string | null; xml: unknown }>({ pdf, xml, ...rest }: T) {
  return { ...rest, hasPdf: pdf !== null || rest.pdfSha256 !== null, hasXml: xml !== null };
}

export const getInvoices = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .handler(async ({ context }) => {
    const [invoices, mailed] = await Promise.all([listInvoices(today()), invoicesSentByMail()]);
    // Entwürfe sind Arbeitsstand des Inhabers, für die Steuerberatung zählt nur Festgeschriebenes
    const visible = context.user.role === "inhaber" ? invoices : invoices.filter((invoice) => invoice.status !== "draft");
    return visible.map((invoice) => ({ ...invoice, mailed: mailed.has(invoice.id) }));
  });

/** Rechnungen, die über Positionen oder Texte zur Suche der Liste passen (#2075); für die Steuerberatung ohne Entwürfe */
export const getInvoiceTextHits = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(textSucheSchema)
  .handler(({ data, context }) => invoiceIdsByText(data.suche, { includeDrafts: context.user.role === "inhaber" }));

/** Blatt der Vorschau aus dem Stand des Formulars, für Rechnung und Angebot; gespeichert wird nichts */
export const renderDocumentPreview = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(documentPreviewSchema)
  .handler(({ data }) => documentPreview(data));

export const getInvoiceSummary = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => {
    const now = today();
    const [accounts, open, summary, revenuePreviousMonth] = await Promise.all([
      listAccounts(),
      openPositions(now),
      invoiceSummary(now),
      // Umsatzerlöse des Vormonats aus dem Journal, auch aus Buchungen ohne Rechnung in Haben, etwa aus dem Datenimport
      umsatzImMonat(previousMonthKey(now)),
    ]);
    return {
      ...summary,
      revenuePreviousMonth,
      // Offene Verbindlichkeiten wie in den Auswertungen: gebuchte, über die Bank zu zahlende Belege
      payables: {
        total: open.payablesTotal,
        count: open.payables.length,
        overdueCount: open.payables.filter((p) => p.daysOverdue > 0).length,
        nextDue: open.payables[0]?.dueDate ?? null,
      },
      bank: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        purpose: a.purpose,
        openCount: a.openCount,
        staleOpenCount: a.staleOpenCount,
        // Ein Zahlungsdienstleister steht hier weiter ohne Stand; ein Bankkonto wie auf seiner Karte (#2735)
        balance: a.purpose === "zahlungsdienstleister" ? (a.lastImport?.closingBalance ?? null) : bankkontoStand(a),
        balanceDate: a.lastImport?.periodTo ?? null,
        /** Der Stand ist kein Endsaldo eines Imports, sondern Anfangsbestand plus Umsätze (#2735) */
        balanceFromOpening: a.lastImport?.closingBalance == null && a.providerOpening !== null,
      })),
    };
  });

/** Editor-Daten samt offenen Abschlagsrechnungen für die Schlussrechnung */
async function invoiceEditorContext(status: "draft" | "final") {
  const [context, abschlaege, lastFinalized, quotes, kostenstellen] = await Promise.all([
    editorContext("rechnung", status),
    openAbschlaege(),
    lastFinalizedByCircle(),
    invoiceEditorQuotes(),
    kostenstellenZurWahl(),
  ]);
  return {
    ...context,
    kostenstellen,
    abschlaege: abschlaege.map(
      ({
        id,
        contactId,
        quoteId,
        number,
        issueDate,
        gross,
        rates,
        taxTreatment,
        currency,
        taxDetails,
        exemptionReason,
        priceMode,
        propertyRetention,
        groupedNumbering,
      }) => ({
        id,
        contactId,
        quoteId,
        number,
        issueDate,
        gross,
        rates,
        taxTreatment,
        currency,
        taxDetails,
        exemptionReason,
        priceMode,
        propertyRetention,
        groupedNumbering,
      }),
    ),
    lastFinalized,
    /** Festgeschriebene Angebote für den Bezug von Abschlags- und Schlussrechnungen */
    quotes: quotes.map((q) => ({ ...q, number: q.number ?? "" })),
  };
}

export const getNewInvoice = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => ({ draft: await newDraftDefaults(today()), kontext: await invoiceEditorContext("draft") }));

/** Bezüge für den Rechnungsaustausch im Editor und am festgeschriebenen Beleg. */
async function replacementReferences({ invoice, correctedBy }: NonNullable<Awaited<ReturnType<typeof getInvoice>>>) {
  if (invoice.kind !== "rechnung" || invoice.variant !== null) return { replaces: null, replacedBy: null };
  const { id, number, replacesInvoiceId, status, kind, variant } = schema.invoices;
  const { issueDate, serviceDate } = schema.invoices;
  const [ersetzt] = invoice.replacesInvoiceId
    ? await db.select({ id, number, issueDate, serviceDate }).from(schema.invoices).where(eq(id, invoice.replacesInvoiceId)).limit(1)
    : [];
  // Leistungstag des Originals: Er gilt für den Ersatz weiter, auch für § 19 nach dem Wechsel (#2014, replacementPerformanceDate)
  const replaces = ersetzt && { id: ersetzt.id, number: ersetzt.number, leistungstag: ersetzt.serviceDate ?? ersetzt.issueDate };
  const [replacedBy] = correctedBy.some((row) => row.kind === "storno" && row.status === "final")
    ? await db
        .select({ id, number })
        .from(schema.invoices)
        .where(and(eq(replacesInvoiceId, invoice.id), eq(status, "final"), eq(kind, "rechnung"), isNull(variant)))
        .limit(1)
    : [];
  return { replaces: replaces ?? null, replacedBy: replacedBy ?? null };
}

export const getInvoiceDetail = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(detailId)
  .handler(async ({ data, context }) => {
    const { found: result, attachments, version } = await invoiceWithVersion(data);
    if (!result || (context.user.role !== "inhaber" && result.invoice.status === "draft")) throw notFound();
    const issues = result.invoice.status === "draft" ? await finalizeIssues(data) : [];
    // Hinweis statt Sperre (#694): Der Leistungsmonat kann in einer schon übermittelten Voranmeldung liegen.
    const leistungsmonat = await leistungsmonatHinweisFuer(result.invoice);
    // Mahnungen und ob die Rechnung gerade überfällig ist (offen und Fälligkeit vorbei)
    const listed = result.invoice.status === "final" ? (await listInvoices(today(), data))[0] : undefined;
    return {
      ...result,
      version,
      invoice: withoutFiles(result.invoice),
      ...(await replacementReferences(result)),
      issues,
      ...(context.user.role === "inhaber" ? await correctionDetails(result.invoice) : { correctionBasis: null, correctionRemainder: null }),
      leistungsmonat,
      attachments: attachments.map(({ id, filename, size }) => ({ id, filename, size })),
      dunnings: await dunningsFor([data]),
      // Lieferscheine aus der festgeschriebenen Rechnung (#2995); nur für den Inhaber, die Steuerberatung sieht keine Lieferscheine
      deliveryNotes:
        context.user.role === "inhaber" && result.invoice.status === "final" && result.invoice.kind === "rechnung"
          ? await listDeliveryNotes({ invoiceId: data })
          : [],
      mails: result.invoice.status === "final" ? await mailsForInvoice(data) : [],
      /** Weitergabe an das Dokumentenarchiv (Einstellungen › Export) */
      ablage: result.invoice.status === "final" ? await deliveryForInvoice(result.invoice) : null,
      overdue: listed?.listStatus === "ueberfaellig",
      // Buchung der Rechnung im Journal (#1855); Zahlungen führen über ihren Umsatz dorthin
      buchungen: (await buchungenZu(["invoice"], [data])).get(data) ?? [],
      fromQuote: await quoteOfInvoice(data, result.invoice.quoteId),
      open: listed?.open ?? 0,
      listStatus: listed?.listStatus ?? null,
      /** Für die Auskunft unter dem Status im Seitenkopf */
      statusFacts: listed
        ? {
            listStatus: listed.listStatus,
            dueDate: listed.dueDate,
            gross: listed.gross,
            paid: listed.paid,
            open: listed.open,
            settledOn: listed.settledOn,
            cancelledBy: listed.cancelledBy,
            correctsNumber: listed.correctsNumber,
          }
        : null,
      writeOffs: result.invoice.status === "final" ? await listWriteOffs({ invoiceId: data }) : [],
      /** Höchstens ausbuchbar: offen, gemindert um offene Korrekturen (#2136), wie es das Ausbuchen auf dem Server prüft */
      ausbuchbar: (listed?.open ?? 0) > 0 ? (await ausbuchbarerRest(data)).rest : 0,
      /** Zahlungen über die Bank und bar im Kassenbuch */
      payments: result.invoice.status === "final" ? await invoicePaymentList(data) : [],
      /** „Zahlung von Hand eintragen“ (#1867): offen über das Konto, mit einem Konto für Umsätze von Hand */
      zahlungVonHand: result.invoice.status === "final" && (await zahlungVonHandMoeglich(context.user.role, { kind: "invoice", invoiceId: data })),
      /** Leistungen, aus denen die Rechnung entstanden ist (Nachweis); die Steuerberatung sieht sie nicht, wie die Seite Leistungen */
      serviceEntries: context.user.role === "inhaber" ? await serviceEntriesOfInvoice(data) : [],
      ...(await abschlagLinks(data)),
      kontext: await invoiceEditorContext(result.invoice.status),
    };
  });

/**
 * Verrechnung einer Ausgangsrechnung mit ihrer Kundenkorrektur (#877): die Anzeige am Beleg liest hier den offenen Rest,
 * die Zeilen der Verrechnung und die Gegenbelege; gebucht und aufgehoben wird über die beiden Aufrufe darunter.
 */
export const getInvoiceSettlements = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.uuid())
  .handler(async ({ data }) => invoiceSettlementView(data));

export const settleInvoiceFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(invoiceSettlementSchema)
  .handler(async ({ data, context }) => settleInvoices(context.user.id, data));

export const reverseInvoiceSettlementFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(invoiceSettlementReversalSchema)
  .handler(async ({ data, context }) => {
    await reverseInvoiceSettlement(context.user.id, data.id, data.date, data.note);
    return { ok: true as const };
  });

export const saveInvoiceDraft = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  // basis: nur beim Speichern direkt vor dem Festschreiben (draft-version.ts)
  .validator(z.object({ id: z.uuid().nullable(), draft: draftSchema, basis: draftVersionSchema.optional() }))
  .handler(async ({ data, context }) => {
    const saved = data.id ? await updateDraft(context.user.id, data.id, data.draft, data.basis) : await createDraft(context.user.id, data.draft);
    return { id: saved.id, version: saved.version };
  });

export const removeInvoiceDraft = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    await deleteDraft(context.user.id, data);
    return { ok: true };
  });

export const finalizeInvoiceDraft = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      id: z.uuid(),
      /** Stand, den der Editor gespeichert oder geladen hat (draft-version.ts) */
      version: draftVersionSchema,
      bestaetigt: z
        .object({ umsatz: inCents(z.int()), rechnung: inCents(z.int()), grenze: inCents(z.int()), vorjahresumsatz: inCents(z.int()).optional() })
        .optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    try {
      const invoice = await finalizeInvoice(context.user.id, data.id, kleinunternehmerStand, data.bestaetigt, data.version);
      deliverSoon();
      return { status: "final" as const, id: invoice.id };
    } catch (error) {
      if (!(error instanceof UmsatzgrenzeError)) throw error;
      return {
        status: "umsatzgrenze" as const,
        id: data.id,
        umsatz: error.umsatz,
        rechnung: error.rechnung,
        grenze: error.grenze,
        vorjahresumsatz: error.vorjahresumsatz,
      };
    }
  });

export const cancelFinalInvoice = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    const storno = await cancelInvoice(context.user.id, data, today());
    deliverSoon();
    return { id: storno.id, number: storno.number };
  });

export const correctFinalInvoice = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), selection: correctionSelectionSchema.optional() }))
  .handler(async ({ data, context }) => {
    const draft = await createCorrection(context.user.id, data.id, today(), data.selection);
    return { id: draft.id };
  });

export const copyInvoiceAsDraft = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    const draft = await copyInvoice(context.user.id, data, today());
    return { id: draft.id };
  });

export const copyInvoiceAsReplacementDraft = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    const draft = await copyInvoice(context.user.id, data, today(), { replacement: true });
    return { id: draft.id };
  });

/** Nummernkreise für Rechnungen, Angebote, Auftragsbestätigungen und Lieferscheine, heute: im Jahr oder durchlaufend */
export const getNumbering = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => {
    const date = today();
    const [invoice, quote, orderConfirmation, deliveryNote] = await Promise.all([
      numbering(date, "rechnung"),
      numbering(date, "angebot"),
      numbering(date, "auftragsbestaetigung"),
      numbering(date, "lieferschein"),
    ]);
    return { invoice, quote, orderConfirmation, deliveryNote };
  });

/** Die Nummernkreise eines Kunden (#1426): je Art nur, wenn deren Zähler je Kunde läuft, sonst null */
export const getCustomerNumbering = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  // Wie die übrigen Loader der Kontaktseite: eine kaputte Kennung ist 404, nicht 500 (seiten.spec.ts, „kaputte Adresse“)
  .validator(({ contactId }: { contactId: string }) => ({ contactId: detailId(contactId) }))
  .handler(async ({ data }) => contactNumbering(today(), data.contactId));

export const saveNextNumber = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      kind: z.enum(["rechnung", "angebot", "auftragsbestaetigung", "lieferschein"]).default("rechnung"),
      next: z.number().int().min(1).max(999_999),
      contactId: z.string().uuid().nullable().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await setNextNumber(context.user.id, today(), data.next, data.kind, data.contactId ?? null);
    return { ok: true };
  });
