import { parseDateSearch, parseEuroSearchRange, quoteStatus } from "@haben/core";
import { replacedBySql } from "./quotes-read.ts";
import { and, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { amountIn, inEinerVon, likePattern, numberRank, unaccentIlike } from "../../../lib/search.ts";
import { type Fundstelle, fundstelleText } from "../../../lib/volltext.ts";
import { db, schema } from "../../db/index.ts";
import { firstHits, partsFor, runSearchParts, searchPart } from "../../db/search-parts.ts";
import { fundstelleFeld, volltextMuster } from "../../db/volltext.ts";
import { today } from "../../today.ts";
import { dunningsFor } from "./dunning.ts";
import { invoiceListFields, invoiceListQuery, withListStatus } from "./invoices.ts";
import { deliveryNotesPart } from "./search-delivery-notes.ts";
import { recurringInvoicesPart } from "./search-recurring.ts";
import { invoiceFundstelle, invoiceTextIds, quoteFundstelle, quoteTextIds } from "./search-volltext.ts";

export type { DeliveryNoteHit } from "./search-delivery-notes.ts";
export type { RecurringInvoiceHit } from "./search-recurring.ts";

type Lookup = string | { id: string };

const kontaktIds = (pattern: string) => db.select({ id: schema.contacts.id }).from(schema.contacts).where(unaccentIlike(schema.contacts.name, pattern));

const fundstelleAus = (fund: Fundstelle | null, query: Lookup) => (fund && typeof query === "string" ? fundstelleText(fund, query) : null);

/**
 * Rechnungen für die Befehlspalette (#617) mit Status wie in der Rechnungsliste und der letzten Mahnung; ab drei Zeichen
 * Text auch nach Positionen, Einleitung, Hinweis und Lieferscheinnummer (#2075) und dem Original-PDF übernommener
 * Rechnungen (#2160)
 */
function invoicesPart(query: Lookup, { includeDrafts }: { includeDrafts: boolean }, limit: number) {
  const invoices = schema.invoices;
  const pattern = typeof query === "string" ? likePattern(query) : "";
  const range = typeof query === "string" ? parseEuroSearchRange(query) : null;
  const queryDate = typeof query === "string" ? parseDateSearch(query) : null;
  const muster = typeof query === "string" ? volltextMuster(query) : null;
  // Felder der Rechnung selbst: Trigramm- und Betragsindizes, die PostgreSQL mit OR verbindet
  const eigene = or(
    unaccentIlike(invoices.number, pattern),
    unaccentIlike(invoices.buyerOrderReference, pattern),
    unaccentIlike(invoices.sellerOrderReference, pattern),
    unaccentIlike(sql`${invoices.buyer} ->> 'name'`, pattern),
    range !== null ? amountIn(invoices.gross, range) : undefined,
    queryDate !== null ? eq(invoices.issueDate, queryDate) : undefined,
  );
  const kurz = typeof query === "string" ? or(eigene, inArray(invoices.contactId, kontaktIds(pattern))) : undefined;
  const filter = and(
    includeDrafts ? undefined : ne(invoices.status, "draft"),
    typeof query === "string"
      ? inEinerVon(invoices.id, [
          db.select({ id: invoices.id }).from(invoices).where(eigene),
          db
            .select({ id: invoices.id })
            .from(invoices)
            .where(inArray(invoices.contactId, kontaktIds(pattern))),
          ...(muster !== null && typeof query === "string" ? invoiceTextIds(muster, query) : []),
        ])
      : eq(invoices.id, query.id),
  );
  return searchPart(
    { ...invoiceListFields, fundstelle: fundstelleFeld(kurz, muster, invoiceFundstelle(typeof query === "string" ? query : "")) },
    (fields) => invoiceListQuery(fields, filter, db, typeof query === "string" ? numberRank(invoices.number, query) : undefined).limit(limit + 1),
    async (rows) => {
      // invoiceListQuery kennt nur die Spalten der Liste; die Fundstelle kommt in derselben Zeile mit
      const fundstellen = new Map(rows.map((row) => [row.id, fundstelleAus((row as typeof row & { fundstelle: Fundstelle | null }).fundstelle, query)]));
      const { hits, more } = firstHits(await withListStatus(rows, today()), limit);
      const dunnings = await dunningsFor(hits.map((hit) => hit.id));
      return {
        hits: hits.map(({ id, number, customer, gross, issueDate, status, kind, listStatus, dueDate, paid, open, settledOn, cancelledBy, correctsNumber }) => {
          const dunning = dunnings.find((entry) => entry.invoiceId === id);
          return {
            id,
            number,
            customer,
            gross,
            issueDate,
            status,
            kind,
            listStatus,
            dueDate,
            paid,
            open,
            settledOn,
            cancelledBy,
            correctsNumber,
            dunning: dunning ? { level: dunning.level, dueDate: dunning.dueDate } : null,
            /** Wo der Treffer passt, wenn nur über Position oder Text, etwa „Position: Wartung Objekt Nord“ */
            fundstelle: fundstellen.get(id) ?? null,
          };
        }),
        more,
      };
    },
  );
}

export type InvoiceHit = Awaited<ReturnType<ReturnType<typeof invoicesPart>["finish"]>>["hits"][number];

/** Angebote für die Befehlspalette (#617); ab drei Zeichen Text auch nach Positionen, Einleitung und Hinweis (#2075) */
function quotesPart(query: Lookup, limit: number) {
  const quotes = schema.quotes;
  const pattern = typeof query === "string" ? likePattern(query) : "";
  const range = typeof query === "string" ? parseEuroSearchRange(query) : null;
  const queryDate = typeof query === "string" ? parseDateSearch(query) : null;
  const muster = typeof query === "string" ? volltextMuster(query) : null;
  const eigene = or(
    unaccentIlike(quotes.number, pattern),
    unaccentIlike(sql`${quotes.buyer} ->> 'name'`, pattern),
    range !== null ? amountIn(quotes.gross, range) : undefined,
    queryDate !== null ? eq(quotes.issueDate, queryDate) : undefined,
  );
  const kurz = typeof query === "string" ? or(eigene, inArray(quotes.contactId, kontaktIds(pattern))) : undefined;
  return searchPart(
    {
      id: quotes.id,
      number: quotes.number,
      gross: quotes.gross,
      currency: quotes.currency,
      issueDate: quotes.issueDate,
      status: quotes.status,
      validUntil: quotes.validUntil,
      decision: quotes.decision,
      invoiceId: quotes.invoiceId,
      replacedBy: replacedBySql,
      invoiceNumber: sql<string | null>`(select i.number from invoices i where i.id = ${quotes.invoiceId})`,
      contactName: schema.contacts.name,
      buyerName: sql<string | null>`${quotes.buyer} ->> 'name'`,
      fundstelle: fundstelleFeld(kurz, muster, quoteFundstelle),
    },
    (fields) =>
      db
        .select(fields)
        .from(quotes)
        .leftJoin(schema.contacts, eq(schema.contacts.id, quotes.contactId))
        .where(
          typeof query === "string"
            ? inEinerVon(quotes.id, [
                db.select({ id: quotes.id }).from(quotes).where(eigene),
                db
                  .select({ id: quotes.id })
                  .from(quotes)
                  .where(inArray(quotes.contactId, kontaktIds(pattern))),
                ...(muster !== null ? quoteTextIds(muster) : []),
              ])
            : eq(quotes.id, query.id),
        )
        .orderBy(...(typeof query === "string" ? [numberRank(quotes.number, query)] : []), desc(quotes.issueDate), desc(quotes.createdAt))
        .limit(limit + 1),
    (rows) => {
      const date = today();
      return {
        hits: rows.slice(0, limit).map(({ id, number, gross, currency, issueDate, buyerName, contactName, fundstelle, ...facts }) => ({
          id,
          number,
          gross,
          currency,
          issueDate,
          customer: buyerName ?? contactName ?? "–",
          listStatus: quoteStatus(facts, date),
          validUntil: facts.validUntil,
          invoiceNumber: facts.invoiceNumber,
          fundstelle: fundstelleAus(fundstelle, query),
        })),
        more: rows.length > limit,
      };
    },
  );
}

export type QuoteHit = Awaited<ReturnType<ReturnType<typeof quotesPart>["finish"]>>["hits"][number];

/** Teile der gemeinsamen Abfrage der Rechnungen, nur die gefragten Gruppen; eigene Funktion, damit ein Test ihren Plan prüft */
export function rechnungenSearchParts(query: string, groups: readonly string[], options: { includeDrafts: boolean }, limit = 5) {
  return partsFor(groups, {
    invoices: () => invoicesPart(query, options, limit),
    quotes: () => quotesPart(query, limit),
    recurringInvoices: () => recurringInvoicesPart(query, limit),
    deliveryNotes: () => deliveryNotesPart(query, limit),
  });
}

/** Rechnungen, Angebote, wiederkehrende Rechnungen und Lieferscheine für die Befehlspalette in einer Abfrage; Entwürfe nur mit `includeDrafts` */
export function searchRechnungen(query: string, groups: readonly string[], options: { includeDrafts: boolean }, limit = 5) {
  return runSearchParts(rechnungenSearchParts(query, groups, options, limit));
}

/** Eine Rechnung für „Zuletzt angesehen“ in der Befehlspalette */
export async function searchInvoices(query: { id: string }, options: { includeDrafts: boolean }, limit = 1) {
  return (await runSearchParts({ invoices: invoicesPart(query, options, limit) })).invoices;
}

/** Ein Angebot für „Zuletzt angesehen“ in der Befehlspalette */
export async function searchQuotes(query: { id: string }, limit = 1) {
  return (await runSearchParts({ quotes: quotesPart(query, limit) })).quotes;
}
