import { datumDeutsch } from "@haben/core";
import {
  DUNNING_LEVELS,
  formatEuro,
  formatPercent,
  invoiceTemplateKind,
  joinEmails,
  type MAIL_PLACEHOLDERS,
  MAX_EMAIL_RECIPIENTS,
  skontoFristen,
  splitEmails,
  legalInfo,
  type DunningLevel,
  type MailTemplateKind,
} from "@haben/core";
import { invoiceFilename, invoiceKindTitle, legalLines, texts, type Language } from "@haben/dokumente";
import { and, desc, eq, or } from "drizzle-orm";
import { z } from "zod";
import { loadCompany, type Company } from "../stammdaten/index.ts";
import { db, schema } from "../../db/index.ts";
import { MAX_INVOICE_ATTACHMENTS } from "./attachment-limit.ts";
import { dunningFilename } from "./dunning.ts";
import { attachmentsForMail, listInvoiceAttachments } from "./attachments.ts";
import { listQuoteAttachments, quoteAttachmentsForMail } from "./quote-attachments.ts";
import { invoiceDocumentTotals } from "./invoice-taxes.ts";
import { invoiceTitle, withCurrentBuyer } from "./invoice-document.ts";
import { escapeHtml, loadMailSettings, MailError, send } from "../mail/index.ts";
import { fillTemplate, kundenNamen } from "./beleg-platzhalter.ts";
import { mailChoices } from "./mail-vorlagen.ts";
import { replacedByNumber } from "./quote-revision.ts";
import { ansprechpartnerEmailOf, empfaengerMitQuelle } from "./mail-empfaenger.ts";
import { generatedPdf, generatedPdfAttachment } from "../../erzeugtes-pdf.ts";

/**
 * Rechnungen, Angebote und Mahnungen per E-Mail: Empfänger aus der Rechnung bzw. dem Kontakt, Betreff und Text aus
 * der Vorlage der Art in der Sprache des Belegs oder einer benannten zur Wahl (mailTemplateChoices in @haben/core), PDF und bei XRechnung das XML im
 * Anhang. Jeder Versand steht im Mail-Protokoll.
 */

// Dieselbe Ersetzung wie in Einleitung und Hinweis der Belege (#1334)
export { fillTemplate };

/** Text in einfaches HTML: Absätze und Zeilenumbrüche, alles escaped */
export function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

/**
 * E-Mails mit Rechnung, Angebot oder Mahnung sind Geschäftsbriefe (§ 35a Abs. 1 GmbHG). Bei GmbH und UG hängt Haben
 * die Pflichtangaben beim Senden als Signatur an, damit sie beim Bearbeiten des Textes nicht verloren gehen; leer beim
 * Einzelunternehmen.
 */
export function legalSignature(company: Company, language: Language = "de"): string {
  const lines = legalLines(legalInfo(company), texts(language));
  return lines.length > 0 ? ["-- ", company.name, ...lines].join("\n") : "";
}

/** Text der E-Mail als Klartext und HTML, mit der Signatur darunter */
function mailBody(body: string, signature: string) {
  const text = signature ? `${body}\n\n${signature}` : body;
  return { text, html: textToHtml(text) };
}

const recipientsSchema = z
  .string()
  .trim()
  .min(1, "Empfänger fehlt")
  .max(1000)
  .refine(
    (value) => {
      const list = splitEmails(value);
      return list.length > 0 && list.length <= MAX_EMAIL_RECIPIENTS && list.every((v) => z.email().safeParse(v).success);
    },
    { message: "Bis zu fünf gültige E-Mail-Adressen, durch Komma getrennt" },
  )
  .transform((value) => joinEmails(splitEmails(value)));

export const outgoingMailSchema = z.object({
  to: recipientsSchema,
  // Zeilenumbrüche haben im Betreff nichts zu suchen (Header-Injection), auch nicht aus Vorlagen
  subject: z
    .string()
    .trim()
    .min(1, "Betreff fehlt")
    .max(300)
    .transform((value) => value.replace(/\s*[\r\n]+\s*/g, " ")),
  body: z.string().trim().min(1, "Text fehlt").max(10_000),
  copyToMe: z.boolean().default(false),
  /** Kopie an den Ansprechpartner am Beleg (#912); nur Rechnung und Mahnung */
  ansprechpartnerCopy: z.boolean().default(false),
});

export type OutgoingMail = z.input<typeof outgoingMailSchema>;

/** Bei Rechnung (#272) und Angebot (#415) zusätzlich: welche Anhänge am Beleg mitgehen */
export const invoiceMailSchema = outgoingMailSchema.extend({
  attachmentIds: z.array(z.uuid()).max(MAX_INVOICE_ATTACHMENTS).default([]),
});

export type InvoiceMail = z.input<typeof invoiceMailSchema>;

/** Zusätzliche Anhänge zur Auswahl im Formular */
const choosable = (list: { id: string; filename: string; size: number }[]) => list.map(({ id, filename, size }) => ({ id, filename, size }));

async function loadInvoice(id: string) {
  const [invoice] = await db.select().from(schema.invoices).where(eq(schema.invoices.id, id));
  if (!invoice) throw new MailError("Rechnung nicht gefunden.");
  if (invoice.status !== "final" || !invoice.number) throw new MailError("Nur festgeschriebene Rechnungen lassen sich versenden.");
  return { ...invoice, number: invoice.number };
}

/** Betrag für die E-Mail in der Währung der Rechnung, wie auf dem PDF */
async function displayGross(invoice: typeof schema.invoices.$inferSelect): Promise<string> {
  const gross = invoice.currency === "EUR" ? invoice.gross : (await invoiceDocumentTotals(invoice.id)).gross;
  return texts(invoice.language, invoice.currency).money(gross);
}

/** Skontostufen der Rechnung für {zahlbar}: Frist und Satz, ohne Betrag */
function skontoTerms(invoice: typeof schema.invoices.$inferSelect) {
  return invoice.kind === "rechnung" ? skontoFristen(invoice.skonto, invoice.issueDate, invoice.gross) : [];
}

/** Werte aus dem Beleg. Den Absender ergänzt mailChoices für alle Vorlagen aus der Sitzung. */
type MailValues<G extends keyof typeof MAIL_PLACEHOLDERS> = Record<Exclude<keyof (typeof MAIL_PLACEHOLDERS)[G], "absender">, string>;

function invoiceValues(invoice: typeof schema.invoices.$inferSelect, firma: string, betrag: string, language = invoice.language): MailValues<"rechnung"> {
  const skonto = skontoTerms(invoice);
  // #2635: Lastschriften und bereits bezahlte Rechnungen dürfen keine weitere Zahlung anfordern.
  const zahlbar = invoice.kind === "rechnung" && invoice.gross > 0 && invoice.paymentMethod === "ueberweisung";
  if (language === "en") {
    const t = texts("en");
    const discounts = skonto.map((s) => ` or by ${t.date(s.until)} less ${t.percent(s.percent)} cash discount`).join("");
    return {
      art: invoiceKindTitle(t, invoice),
      nummer: invoice.number ?? "",
      datum: t.date(invoice.issueDate),
      betrag,
      faellig: t.date(invoice.dueDate),
      zahlbar: zahlbar ? `, payable by ${t.date(invoice.dueDate)}${discounts ? ` without deduction${discounts}` : ""}` : "",
      ...kundenNamen(invoice.buyer),
      firma,
    };
  }
  return {
    art: invoiceTitle(invoice),
    nummer: invoice.number ?? "",
    datum: datumDeutsch(invoice.issueDate),
    betrag,
    faellig: datumDeutsch(invoice.dueDate),
    zahlbar: zahlbar ? `, zahlbar bis zum ${datumDeutsch(invoice.dueDate)}${skonto.length > 0 ? ` ohne Abzug${germanDiscounts(skonto)}` : ""}` : "",
    ...kundenNamen(invoice.buyer),
    firma,
  };
}

function germanDiscounts(skonto: ReturnType<typeof skontoTerms>): string {
  return skonto.map((s) => ` oder bis zum ${datumDeutsch(s.until)} abzüglich ${formatPercent(s.percent)} Skonto`).join("");
}

/** PDF und bei XRechnung das XML; nur für festgeschriebene Rechnungen (loadInvoice), die eine Nummer haben */
async function invoiceAttachments(invoice: typeof schema.invoices.$inferSelect & { number: string }) {
  const attachments: { filename: string; content: Buffer | string; contentType: string }[] = [];
  const pdf = await generatedPdf(invoice.pdf, invoice.pdfSha256);
  if (pdf) attachments.push({ filename: invoiceFilename(invoice, "pdf"), content: pdf, contentType: "application/pdf" });
  // ZUGFeRD trägt das XML im PDF; XRechnung braucht es als eigene Datei
  if (invoice.xml && invoice.format !== "zugferd") {
    attachments.push({ filename: invoiceFilename(invoice, "xml"), content: invoice.xml, contentType: "application/xml" });
  }
  return attachments;
}

/** Vorschlag für das Formular: Empfänger, Betreff und Text aus der Vorlage */
export async function invoiceMailDraft(invoiceId: string, senderName = "") {
  const [invoice, company, settings] = await Promise.all([loadInvoice(invoiceId), loadCompany(), loadMailSettings()]);
  const values = invoiceValues(invoice, company.name, await displayGross(invoice));
  const templates = mailChoices(settings, invoiceTemplateKind(invoice), invoice.language, values, senderName);
  const empfaenger = await empfaengerMitQuelle(invoice);
  return {
    to: empfaenger.to,
    empfaengerQuelle: empfaenger.quelle,
    subject: templates[0]!.subject,
    body: templates[0]!.body,
    templates,
    ansprechpartnerEmail: ansprechpartnerEmailOf(invoice.buyer),
    signature: legalSignature(company, invoice.language),
    attachments: (await invoiceAttachments(invoice)).map((a) => a.filename),
    /** Zusätzliche Anhänge an der Rechnung zur Auswahl */
    extraAttachments: choosable(await listInvoiceAttachments(invoiceId)),
    configured: Boolean(settings),
  };
}

/** Versand mit PDF (und bei XRechnung XML) und den ausgewählten Zusatzanhängen; das Protokoll nennt alle Dateinamen */
export async function sendInvoiceMail(actor: string, invoiceId: string, input: InvoiceMail) {
  const mail = invoiceMailSchema.parse(input);
  const [invoice, settings, company] = await Promise.all([loadInvoice(invoiceId), loadMailSettings(), loadCompany()]);
  if (!settings) throw new MailError("Es ist kein E-Mail-Zugang eingerichtet (Einstellungen › E-Mail-Versand).");
  const extra = await attachmentsForMail(invoiceId, mail.attachmentIds);
  return send(actor, {
    kind: "rechnung",
    to: mail.to,
    ...(mail.ansprechpartnerCopy && ansprechpartnerEmailOf(invoice.buyer) ? { cc: ansprechpartnerEmailOf(invoice.buyer) } : {}),
    ...(mail.copyToMe ? { bcc: settings.fromAddress } : {}),
    subject: mail.subject,
    ...mailBody(mail.body, legalSignature(company, invoice.language)),
    attachments: [...(await invoiceAttachments(invoice)), ...extra],
    invoiceId,
  });
}

/** Für wiederkehrende Rechnungen: mit der Vorlage an die Adresse des Kunden, ohne Formular und ohne Zusatzanhänge */
export async function sendInvoiceMailWithTemplate(actor: string, invoiceId: string) {
  const draft = await invoiceMailDraft(invoiceId);
  if (!draft.configured) throw new MailError("Es ist kein E-Mail-Zugang eingerichtet.");
  if (!draft.to) throw new MailError("Der Kunde hat keine E-Mail-Adresse.");
  return sendInvoiceMail(actor, invoiceId, { to: draft.to, subject: draft.subject, body: draft.body });
}

async function loadDunning(id: string) {
  const [dunning] = await db.select().from(schema.dunnings).where(eq(schema.dunnings.id, id));
  if (!dunning) throw new MailError("Mahnung nicht gefunden.");
  const invoice = await loadInvoice(dunning.invoiceId);
  // Die Mahnung ist ein neuer Brief: `{kunde}` nennt denselben Namen wie ihr PDF
  return { dunning, invoice: invoice.buyer ? { ...invoice, buyer: await withCurrentBuyer(db, invoice.buyer, invoice.contactId) } : invoice };
}

/** Mahnungen sind deutsch (auch das PDF), also auch Datum und Art in der Mail, selbst bei einer englischen Rechnung */
function dunningValues(dunning: typeof schema.dunnings.$inferSelect, invoice: typeof schema.invoices.$inferSelect, firma: string): MailValues<"mahnung"> {
  return {
    ...invoiceValues(invoice, firma, formatEuro(dunning.total), "de"),
    stufe: DUNNING_LEVELS[dunning.level as DunningLevel].label,
    betrag: formatEuro(dunning.total),
    frist: datumDeutsch(dunning.dueDate),
  };
}

export async function dunningMailDraft(dunningId: string, senderName = "") {
  const [{ dunning, invoice }, company, settings] = await Promise.all([loadDunning(dunningId), loadCompany(), loadMailSettings()]);
  const values = dunningValues(dunning, invoice, company.name);
  const templates = mailChoices(settings, `mahnung-${dunning.level as DunningLevel}` satisfies MailTemplateKind, "de", values, senderName);
  const empfaenger = await empfaengerMitQuelle(invoice, "mahnung");
  return {
    to: empfaenger.to,
    empfaengerQuelle: empfaenger.quelle,
    subject: templates[0]!.subject,
    body: templates[0]!.body,
    templates,
    ansprechpartnerEmail: ansprechpartnerEmailOf(invoice.buyer),
    signature: legalSignature(company),
    attachments: [dunningFilename(dunning.level as DunningLevel, invoice.number!)],
    configured: Boolean(settings),
  };
}

export async function sendDunningMail(actor: string, dunningId: string, input: OutgoingMail) {
  const mail = outgoingMailSchema.parse(input);
  const [{ dunning, invoice }, settings, company] = await Promise.all([loadDunning(dunningId), loadMailSettings(), loadCompany()]);
  if (!settings) throw new MailError("Es ist kein E-Mail-Zugang eingerichtet (Einstellungen › E-Mail-Versand).");
  return send(actor, {
    kind: "mahnung",
    to: mail.to,
    ...(mail.ansprechpartnerCopy && ansprechpartnerEmailOf(invoice.buyer) ? { cc: ansprechpartnerEmailOf(invoice.buyer) } : {}),
    ...(mail.copyToMe ? { bcc: settings.fromAddress } : {}),
    subject: mail.subject,
    ...mailBody(mail.body, legalSignature(company)),
    attachments: [await generatedPdfAttachment(dunningFilename(dunning.level as DunningLevel, invoice.number!), dunning)],
    invoiceId: invoice.id,
    dunningId,
  });
}

/** Versand zu einer Rechnung samt ihrer Mahnungen, neueste zuerst */
export async function mailsForInvoice(invoiceId: string) {
  return db
    .select({
      id: schema.mailLog.id,
      kind: schema.mailLog.kind,
      recipient: schema.mailLog.recipient,
      subject: schema.mailLog.subject,
      ok: schema.mailLog.ok,
      error: schema.mailLog.error,
      sentFolder: schema.mailLog.sentFolder,
      sentFolderError: schema.mailLog.sentFolderError,
      attachments: schema.mailLog.attachments,
      dunningId: schema.mailLog.dunningId,
      createdAt: schema.mailLog.createdAt,
    })
    .from(schema.mailLog)
    .where(and(eq(schema.mailLog.invoiceId, invoiceId), or(eq(schema.mailLog.kind, "rechnung"), eq(schema.mailLog.kind, "mahnung"))))
    .orderBy(desc(schema.mailLog.createdAt));
}

/** Erfolgreich per E-Mail versandte Rechnungen, für die Liste */
export async function invoicesSentByMail(): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ invoiceId: schema.mailLog.invoiceId })
    .from(schema.mailLog)
    .where(and(eq(schema.mailLog.kind, "rechnung"), eq(schema.mailLog.ok, true)));
  return new Set(rows.flatMap((r) => (r.invoiceId ? [r.invoiceId] : [])));
}

async function loadQuote(id: string) {
  const [quote] = await db.select().from(schema.quotes).where(eq(schema.quotes.id, id));
  if (!quote) throw new MailError("Angebot nicht gefunden.");
  if (quote.status !== "final" || !quote.number || !(quote.pdf || quote.pdfSha256)) throw new MailError("Nur festgeschriebene Angebote lassen sich versenden.");
  // Nur die jüngste Fassung geht hinaus, sonst bekäme der Kunde einen veralteten Preis (#1570)
  const nachfolger = await replacedByNumber(id);
  if (nachfolger) throw new MailError(`Das Angebot ist ersetzt durch ${nachfolger}; sende die jüngste Revision.`);
  return quote;
}

function quoteValues(quote: typeof schema.quotes.$inferSelect, firma: string): MailValues<"angebot"> {
  // Betrag in der Währung des Angebots, wie auf dem PDF (#2063); gross steht schon darin
  const betrag = texts(quote.language, quote.currency).money(quote.gross);
  if (quote.language === "en") {
    const t = texts("en");
    return {
      nummer: quote.number ?? "",
      datum: t.date(quote.issueDate),
      gueltig: t.date(quote.validUntil),
      betrag,
      ...kundenNamen(quote.buyer),
      firma,
    };
  }
  return {
    nummer: quote.number ?? "",
    datum: datumDeutsch(quote.issueDate),
    gueltig: datumDeutsch(quote.validUntil),
    betrag,
    ...kundenNamen(quote.buyer),
    firma,
  };
}

/** Vorschlag für das Formular beim Angebot */
export async function quoteMailDraft(quoteId: string, senderName = "") {
  const [quote, company, settings] = await Promise.all([loadQuote(quoteId), loadCompany(), loadMailSettings()]);
  const values = quoteValues(quote, company.name);
  const templates = mailChoices(settings, "angebot", quote.language, values, senderName);
  const empfaenger = await empfaengerMitQuelle(quote, "angebot");
  return {
    to: empfaenger.to,
    empfaengerQuelle: empfaenger.quelle,
    subject: templates[0]!.subject,
    body: templates[0]!.body,
    templates,
    signature: legalSignature(company, quote.language),
    attachments: [`Angebot-${quote.number}.pdf`],
    /** Zusätzliche Anhänge am Angebot zur Auswahl */
    extraAttachments: choosable(await listQuoteAttachments(quoteId)),
    configured: Boolean(settings),
  };
}

/** Versand mit dem PDF und den ausgewählten Zusatzanhängen; das Protokoll nennt alle Dateinamen */
export async function sendQuoteMail(actor: string, quoteId: string, input: InvoiceMail) {
  const mail = invoiceMailSchema.parse(input);
  const [quote, settings, company] = await Promise.all([loadQuote(quoteId), loadMailSettings(), loadCompany()]);
  if (!settings) throw new MailError("Es ist kein E-Mail-Zugang eingerichtet (Einstellungen › E-Mail-Versand).");
  const extra = await quoteAttachmentsForMail(quoteId, mail.attachmentIds);
  return send(actor, {
    kind: "angebot",
    to: mail.to,
    ...(mail.copyToMe ? { bcc: settings.fromAddress } : {}),
    subject: mail.subject,
    ...mailBody(mail.body, legalSignature(company, quote.language)),
    attachments: [await generatedPdfAttachment(`Angebot-${quote.number}.pdf`, quote), ...extra],
    quoteId,
  });
}

/** Versand eines Angebots, neueste zuerst */
export async function mailsForQuote(quoteId: string) {
  return db
    .select({
      id: schema.mailLog.id,
      recipient: schema.mailLog.recipient,
      subject: schema.mailLog.subject,
      ok: schema.mailLog.ok,
      error: schema.mailLog.error,
      attachments: schema.mailLog.attachments,
      createdAt: schema.mailLog.createdAt,
    })
    .from(schema.mailLog)
    .where(eq(schema.mailLog.quoteId, quoteId))
    .orderBy(desc(schema.mailLog.createdAt));
}

/** Erfolgreich per E-Mail versandte Angebote, für die Liste */
export async function quotesSentByMail(): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ quoteId: schema.mailLog.quoteId })
    .from(schema.mailLog)
    .where(and(eq(schema.mailLog.kind, "angebot"), eq(schema.mailLog.ok, true)));
  return new Set(rows.flatMap((r) => (r.quoteId ? [r.quoteId] : [])));
}
