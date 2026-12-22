import type { z } from "zod";
import type { TokenScope } from "../mcp/index.ts";
import { articleQuerySchema, createArticleHandler, getArticleHandler, listArticlesHandler, updateArticleHandler } from "./articles.ts";
import { BANK_IMPORT_DESCRIPTION, createBankImportHandler, listBankSourcesHandler } from "./bankimporte.ts";
import { createContactHandler, getContactHandler, listContactsHandler, updateContactHandler } from "./contacts.ts";
import { ASSET_ROUTES } from "./anlagen.ts";
import { UPLOAD_LIMIT, type Handler } from "./http.ts";
import { createDocumentHandler, getDocumentHandler, listDocumentsHandler } from "./documents.ts";
import { createInvoiceHandler, deleteInvoiceHandler, getInvoiceHandler, listInvoicesHandler, updateInvoiceHandler } from "./invoices.ts";
import { INVOICE_ATTACHMENT_ROUTES } from "./invoice-attachments.ts";
import { INVOICE_FINALIZE_ROUTES } from "./invoice-finalize.ts";
import { MANDATE_ROUTES } from "./mandate.ts";
import { EXTERNAL_INVOICE_ROUTES } from "./fremdrechnungen.ts";
import { ORDER_CONFIRMATION_ROUTES } from "./order-confirmations.ts";
import { CONFIRMATION_INVOICE_ROUTES } from "./confirmation-invoice.ts";
import { INVOICE_PDF_ROUTES, QUOTE_PDF_ROUTES } from "./pdfs.ts";
import { DELIVERY_NOTE_ROUTES } from "./delivery-notes.ts";
import { SERVICE_ENTRY_ROUTES } from "./leistungen.ts";
import { WEBHOOK_ROUTES } from "./webhooks.ts";
import { createQuoteHandler, deleteQuoteHandler, getQuoteHandler, listQuotesHandler, updateQuoteHandler } from "./quotes.ts";
import { quoteQuerySchema } from "./quotes-schemas.ts";
import { QUOTE_INVOICE_ROUTES } from "./quote-invoice.ts";
import { RECURRING_INVOICE_ROUTES } from "./recurring-invoices.ts";
import { OVERVIEW_ROUTES } from "./uebersicht.ts";
import { DOCUMENT_MEDIA_TYPES, documentQuerySchema } from "./belege-schemas.ts";
import { contactQuerySchema } from "./contacts-schemas.ts";
import { invoiceQuerySchema } from "./schemas.ts";

/*
 * Alle Endpunkte von /api/v1 an einer Stelle: Pfad, Recht, Handler und was die OpenAPI-Beschreibung über sie sagt.
 * router.ts verteilt danach, openapi.ts beschreibt danach; beides kann nicht auseinanderlaufen.
 */

export type Method = "GET" | "POST" | "PATCH" | "DELETE";

/** Datei-Upload: Grenze des Bodys und was der Endpunkt annimmt; Router und OpenAPI-Beschreibung lesen dasselbe */
export interface Multipart {
  limit: number /** Höchstens so viele Bytes */;
  fields: readonly string[] /** Felder, in denen die Datei kommen darf (eine Datei je Anfrage) */;
  mediaTypes: readonly string[] /** Medientypen der Datei für die OpenAPI-Beschreibung; Haben erkennt den Typ am Inhalt */;
  formats: string /** Die Formate in Worten, etwa „PDF, Bild oder E-Rechnungs-XML“ */;
}

export interface ApiRoute {
  method: Method;
  /** Pfad unter /api/v1 in der Schreibweise von OpenAPI, Parameter wie {id} oder {anhangId} (immer eine UUID) */
  path: string;
  scope: TokenScope;
  summary: string;
  description?: string;
  tag:
    | "Kontakte"
    | "Lastschriftmandate"
    | "Rechnungen"
    | "Angebote"
    | "Auftragsbestätigungen"
    | "Lieferscheine"
    | "Belege"
    | "Anlagen"
    | "Artikel"
    | "Leistungen"
    | "Bank"
    | "Übersicht"
    | "Webhooks";
  query?: z.ZodObject;
  /** Name in requestSchemas */
  requestBody?: string;
  /** Body als multipart/form-data statt JSON */
  multipart?: Multipart;
  /** Status → Name in responseSchemas (null: ohne Inhalt oder eine Datei vom Typ mediaType) und Beschreibung */
  responses: Record<number, { schema: string | null; mediaType?: string; description: string }>;
  /** Fehler, die nur dieser Endpunkt kennt: Status → Beschreibung */
  errors?: Record<number, string>;
  handler: Handler;
}

export const API_ROUTES: ApiRoute[] = [
  {
    method: "GET",
    path: "/kontakte",
    scope: "kontakte:lesen",
    tag: "Kontakte",
    summary: "Kontakte auflisten",
    description:
      "Ohne archivierte Kontakte, nach Name sortiert. Mit q z. B. nach der E-Mail-Adresse eines Käufers suchen, mit externalSource und externalId den Kontakt zu einer Kennung aus einem anderen System finden.",
    query: contactQuerySchema,
    responses: { 200: { schema: "ContactList", description: "Eine Seite Kontakte" } },
    handler: listContactsHandler,
  },
  {
    method: "POST",
    path: "/kontakte",
    scope: "kontakte:schreiben",
    tag: "Kontakte",
    summary: "Kontakt anlegen",
    description:
      "Mit externalSource und externalId idempotent: Gibt es die Referenz schon, kommt der vorhandene Kontakt unverändert mit 200 zurück, auch ein archivierter.",
    requestBody: "ContactCreate",
    responses: {
      201: { schema: "Contact", description: "Angelegt; Location zeigt auf den Kontakt" },
      200: { schema: "Contact", description: "Zu dieser externen Referenz gibt es schon einen Kontakt, er bleibt unverändert" },
    },
    handler: createContactHandler,
  },
  {
    method: "GET",
    path: "/kontakte/{id}",
    scope: "kontakte:lesen",
    tag: "Kontakte",
    summary: "Kontakt lesen",
    responses: { 200: { schema: "Contact", description: "Der Kontakt" } },
    handler: getContactHandler,
  },
  {
    method: "PATCH",
    path: "/kontakte/{id}",
    scope: "kontakte:schreiben",
    tag: "Kontakte",
    summary: "Kontakt ändern",
    description:
      "Nur die genannten Felder ändern sich. Jede Änderung legt eine neue Version an; Rechnungen behalten den Stand, mit dem sie geschrieben wurden. " +
      "externalSource und externalId setzen oder ersetzen die Referenz, beide null entfernen sie.",
    requestBody: "ContactPatch",
    responses: { 200: { schema: "Contact", description: "Der geänderte Kontakt" } },
    errors: { 409: "Die Referenz trägt schon ein anderer Kontakt; existingId nennt ihn" },
    handler: updateContactHandler,
  },
  ...MANDATE_ROUTES,
  {
    method: "GET",
    path: "/rechnungen",
    scope: "rechnungen:lesen",
    tag: "Rechnungen",
    summary: "Rechnungen auflisten",
    description: "Entwürfe zuerst, dann nach Nummer absteigend. Mit externalSource und externalId die Rechnung zu einer Bestellung finden.",
    query: invoiceQuerySchema,
    responses: { 200: { schema: "InvoiceList", description: "Eine Seite Rechnungen" } },
    handler: listInvoicesHandler,
  },
  {
    method: "POST",
    path: "/rechnungen",
    scope: "rechnungen:entwuerfe",
    tag: "Rechnungen",
    summary: "Rechnungsentwurf anlegen",
    description:
      "Legt einen Entwurf an; festgeschrieben wird in Haben. Nicht angegebene Felder nehmen die Vorgaben aus den Firmendaten, Format und Sprache die des Kontakts. " +
      "Mit externalSource und externalId idempotent: Gibt es die Referenz schon, kommt die vorhandene Rechnung unverändert mit 200 zurück, eine stornierte als 409.",
    requestBody: "InvoiceDraftCreate",
    responses: {
      201: { schema: "Invoice", description: "Entwurf angelegt; Location zeigt auf ihn" },
      200: { schema: "Invoice", description: "Zu dieser externen Referenz gibt es schon eine nicht stornierte Rechnung, sie bleibt unverändert" },
    },
    errors: { 409: "Die Rechnung zur externen Referenz ist storniert; existingId nennt sie" },
    handler: createInvoiceHandler,
  },
  ...RECURRING_INVOICE_ROUTES,
  ...QUOTE_INVOICE_ROUTES,
  ...INVOICE_FINALIZE_ROUTES,
  ...EXTERNAL_INVOICE_ROUTES,
  ...INVOICE_ATTACHMENT_ROUTES,
  ...INVOICE_PDF_ROUTES,
  ...ORDER_CONFIRMATION_ROUTES,
  ...CONFIRMATION_INVOICE_ROUTES,
  ...DELIVERY_NOTE_ROUTES,
  {
    method: "GET",
    path: "/rechnungen/{id}",
    scope: "rechnungen:lesen",
    tag: "Rechnungen",
    summary: "Rechnung lesen",
    description: "Entwürfe und festgeschriebene Rechnungen, mit Positionen und offenem Betrag.",
    responses: { 200: { schema: "Invoice", description: "Die Rechnung" } },
    handler: getInvoiceHandler,
  },
  {
    method: "PATCH",
    path: "/rechnungen/{id}",
    scope: "rechnungen:entwuerfe",
    tag: "Rechnungen",
    summary: "Rechnungsentwurf ändern",
    description:
      "Nur solange Entwurf. Nur die genannten Felder ändern sich. lines ersetzt alle Positionen, sofern Rechnung und Positionen keine Kostenstellenzuordnung haben. Ohne lines bleiben die Zuordnungen erhalten. Die externe Referenz bleibt.",
    requestBody: "InvoiceDraftPatch",
    responses: { 200: { schema: "Invoice", description: "Der geänderte Entwurf" } },
    errors: {
      409: "Die Rechnung ist festgeschrieben oder die Belegart lässt sich nur in Haben ändern",
      422: "Ungültige Eingabe (z. B. unbekannter Kontakt oder lines bei einem Entwurf mit Kostenstellen)",
    },
    handler: updateInvoiceHandler,
  },
  {
    method: "DELETE",
    path: "/rechnungen/{id}",
    scope: "rechnungen:entwuerfe",
    tag: "Rechnungen",
    summary: "Rechnungsentwurf löschen",
    description: "Nur solange Entwurf; danach ist die externe Referenz wieder frei.",
    responses: { 204: { schema: null, description: "Gelöscht" } },
    errors: { 409: "Die Rechnung ist festgeschrieben" },
    handler: deleteInvoiceHandler,
  },
  {
    method: "GET",
    path: "/angebote",
    scope: "angebote:lesen",
    tag: "Angebote",
    summary: "Angebote auflisten",
    description: "Entwürfe zuerst, dann nach Nummer absteigend. Mit number das Angebot zu einer Nummer finden, etwa um sie an einem Auftrag zu prüfen.",
    query: quoteQuerySchema,
    responses: { 200: { schema: "QuoteList", description: "Eine Seite Angebote" } },
    handler: listQuotesHandler,
  },
  {
    method: "POST",
    path: "/angebote",
    scope: "angebote:entwuerfe",
    tag: "Angebote",
    summary: "Angebotsentwurf anlegen",
    description:
      "Legt einen Entwurf an; festgeschrieben und versendet wird in Haben. Nicht angegebene Felder nehmen die Vorgaben eines neuen Angebots in Haben: " +
      "Gültigkeit ab dem Angebotsdatum, Kopf- und Fußtext aus den Standard-Textbausteinen, Steuer aus den Firmendaten, die Sprache die des Kontakts; " +
      "dazu die Standardanhänge. Mit externalSource und externalId liefert eine Wiederholung das vorhandene Angebot.",
    requestBody: "QuoteDraftCreate",
    responses: {
      200: { schema: "Quote", description: "Angebot zur externen Referenz vorhanden; Location zeigt auf das Angebot" },
      201: { schema: "Quote", description: "Entwurf angelegt; Location zeigt auf ihn" },
    },
    errors: { 422: "Den Kontakt gibt es nicht, oder er ist kein Kunde" },
    handler: createQuoteHandler,
  },
  ...QUOTE_PDF_ROUTES,
  {
    method: "GET",
    path: "/angebote/{id}",
    scope: "angebote:lesen",
    tag: "Angebote",
    summary: "Angebot lesen",
    description: "Entwürfe und festgeschriebene Angebote, mit Positionen, der Antwort des Kunden und der Rechnung, die daraus entstanden ist.",
    responses: { 200: { schema: "Quote", description: "Das Angebot" } },
    handler: getQuoteHandler,
  },
  {
    method: "PATCH",
    path: "/angebote/{id}",
    scope: "angebote:entwuerfe",
    tag: "Angebote",
    summary: "Angebotsentwurf ändern",
    description:
      "Nur solange Entwurf. Nur die genannten Felder ändern sich; lines ersetzt alle Positionen samt ihren Rabatten. Gesamtrabatt und Zahlungsplan " +
      "aus Haben bleiben; wechselt der Kunde, entfällt der Ansprechpartner.",
    requestBody: "QuoteDraftPatch",
    responses: { 200: { schema: "Quote", description: "Der geänderte Entwurf" } },
    errors: {
      409: "Das Angebot ist festgeschrieben, oder Gesamtrabatt bzw. Zahlungsplan aus Haben passen nicht zu den neuen Positionen",
      422: "Den Kontakt gibt es nicht, oder er ist kein Kunde",
    },
    handler: updateQuoteHandler,
  },
  {
    method: "DELETE",
    path: "/angebote/{id}",
    scope: "angebote:entwuerfe",
    tag: "Angebote",
    summary: "Angebotsentwurf löschen",
    description: "Nur solange Entwurf, mit seinen Anhängen.",
    responses: { 204: { schema: null, description: "Gelöscht" } },
    errors: { 409: "Das Angebot ist festgeschrieben" },
    handler: deleteQuoteHandler,
  },
  {
    method: "GET",
    path: "/belege",
    scope: "belege:lesen",
    tag: "Belege",
    summary: "Belege auflisten",
    description:
      "Zuletzt hochgeladene Belege zuerst, wie die Liste in Haben ohne gewählte Spalte. Mit externalSource und externalId sehen, ob ein Dokument schon da und gebucht ist.",
    query: documentQuerySchema,
    responses: { 200: { schema: "DocumentList", description: "Eine Seite Belege" } },
    handler: listDocumentsHandler,
  },
  {
    method: "POST",
    path: "/belege",
    scope: "belege:anlegen",
    tag: "Belege",
    summary: "Beleg hochladen",
    description:
      "Legt einen Eingangsbeleg als „Zu prüfen“ an, wie der Upload unter Belege: E-Rechnungen werden sofort gelesen, andere PDFs und Fotos von der " +
      "KI-Auslesung im Hintergrund, wenn sie eingerichtet ist. Gebucht wird in Haben. Mit externalSource und externalId idempotent: Gibt es die " +
      "Referenz schon, kommt der vorhandene Beleg unverändert mit 200 zurück. Dieselbe Datei ohne Referenz liefert ebenfalls den vorhandenen Beleg; " +
      "liegt sie mit einer anderen oder ohne Referenz schon vor, antwortet die API mit 409 und existingId.",
    requestBody: "DocumentUpload",
    multipart: { limit: UPLOAD_LIMIT, fields: ["datei", "file"], mediaTypes: DOCUMENT_MEDIA_TYPES, formats: "PDF, Bild oder E-Rechnungs-XML" },
    responses: {
      201: { schema: "Document", description: "Beleg angelegt; Location zeigt auf ihn" },
      200: { schema: "Document", description: "Diese Referenz oder ohne Referenz diese Datei gibt es schon; der Beleg bleibt unverändert" },
    },
    errors: { 409: "Dieselbe Datei liegt mit einer anderen oder ohne Referenz schon vor; existingId nennt den Beleg" },
    handler: createDocumentHandler,
  },
  {
    method: "GET",
    path: "/belege/{id}",
    scope: "belege:lesen",
    tag: "Belege",
    summary: "Beleg lesen",
    description: "Stand der Prüfung: Status, ob gebucht, was vor dem Buchen noch fehlt, und der Link zur Seite in Haben.",
    responses: { 200: { schema: "Document", description: "Der Beleg" } },
    handler: getDocumentHandler,
  },
  ...ASSET_ROUTES,
  {
    method: "GET",
    path: "/artikel",
    scope: "artikel:lesen",
    tag: "Artikel",
    summary: "Katalogartikel auflisten",
    description: "Nach Artikelnummer und Bezeichnung sortiert. Standardmäßig sind nur aktive Artikel enthalten.",
    query: articleQuerySchema,
    responses: { 200: { schema: "ArticleList", description: "Eine Seite Artikel" } },
    handler: listArticlesHandler,
  },
  {
    method: "POST",
    path: "/artikel",
    scope: "artikel:schreiben",
    tag: "Artikel",
    summary: "Katalogartikel anlegen",
    description: "Jeder erfolgreiche Aufruf legt einen Artikel an. Der Einzelpreis enthält bei priceIncludesTax = true die Umsatzsteuer.",
    requestBody: "ArticleCreate",
    responses: { 201: { schema: "Article", description: "Angelegt. Location zeigt auf den Artikel." } },
    errors: { 422: "Die Einheit ist in Haben nicht bekannt" },
    handler: createArticleHandler,
  },
  {
    method: "GET",
    path: "/artikel/{id}",
    scope: "artikel:lesen",
    tag: "Artikel",
    summary: "Katalogartikel lesen",
    responses: { 200: { schema: "Article", description: "Der Artikel" } },
    handler: getArticleHandler,
  },
  {
    method: "PATCH",
    path: "/artikel/{id}",
    scope: "artikel:schreiben",
    tag: "Artikel",
    summary: "Katalogartikel ändern",
    description: "Nur die genannten Felder ändern sich. Ein leeres Objekt gibt den Artikel zurück.",
    requestBody: "ArticlePatch",
    responses: { 200: { schema: "Article", description: "Der Artikel nach der Änderung" } },
    errors: { 422: "Die Einheit ist in Haben nicht bekannt oder der neue Einzelpreis liegt unter einem festen Kundenrabatt" },
    handler: updateArticleHandler,
  },
  ...SERVICE_ENTRY_ROUTES,
  {
    method: "GET",
    path: "/bankquellen",
    scope: "bank:importieren",
    tag: "Bank",
    summary: "Freigegebene Quellen auflisten",
    description: "Die am Konto freigegebenen externen Quellen mit Stichtag, Abrufstand und offenen Konflikten; daraus plant ein Dienst sein nächstes Fenster.",
    responses: { 200: { schema: "BankSourceList", description: "Alle freigegebenen Quellen" } },
    handler: listBankSourcesHandler,
  },
  {
    method: "POST",
    path: "/bankimporte",
    scope: "bank:importieren",
    tag: "Bank",
    summary: "Bankumsätze liefern",
    description: BANK_IMPORT_DESCRIPTION,
    requestBody: "BankImport",
    responses: {
      201: { schema: "BankImportResult", description: "Angenommen; Umsätze angelegt" },
      200: { schema: "BankImportResult", description: "Dieselbe Lieferung kam schon; nichts neu angelegt" },
    },
    errors: {
      404: "Die Quelle (provider, externalAccountId) ist in Haben nicht freigegeben",
      409: "Konflikt: eine schon übernommene Bewegung kommt mit anderem Betrag, Tag oder anderer Art, die Quelle hat noch einen offenen Konflikt, oder derselbe idempotencyKey kam mit anderem Inhalt. Klären in Haben unter Bank.",
      413: "Mehr als 1.000 Bewegungen in einer Lieferung",
      422: "Verstoß gegen den Importvertrag (Version, Feld, Fenster, Kontoart); eine Bewegung in anderer Währung oder vor dem Stichtag nimmt Haben nicht an und nennt sie in warnings",
    },
    handler: createBankImportHandler,
  },
  ...OVERVIEW_ROUTES,
  ...WEBHOOK_ROUTES,
];
