import { quoteBaseNumber, quoteRevisionNumber, quoteRevisionProblem } from "@haben/core";
import { and, eq } from "drizzle-orm";
import { db, schema, type Tx } from "../../db/index.ts";
import { QuoteError } from "./quote-error.ts";
import { lockQuote } from "./quote-lock.ts";
import type { Quote } from "./quote-draft-schema.ts";
import { quoteBilling } from "./quotes-read.ts";

/** quoteRevisionProblem mit den Belegen, die auf die Fassung zeigen; stornierte Rechnungen zählen nicht */
async function revisionProblem(tx: Tx, previous: Awaited<ReturnType<typeof lockQuote>>) {
  const invoice = (await quoteBilling(previous.id, previous.invoiceId, tx)).some((b) => !b.cancelled);
  const [confirmation] = await tx
    .select({ id: schema.orderConfirmations.id })
    .from(schema.orderConfirmations)
    .where(eq(schema.orderConfirmations.quoteId, previous.id))
    .limit(1);
  return quoteRevisionProblem(previous, { invoice, orderConfirmation: Boolean(confirmation) });
}

/**
 * Nummer einer Revision (#1570): die der ersten Fassung mit Zusatz, ohne Zähler, also ohne Lücke im Nummernkreis. Die
 * ersetzte Fassung bleibt bis zum Ende gesperrt, damit sie nicht gleichzeitig angenommen oder abgerechnet wird.
 */
export async function revisionNumbering(tx: Tx, quote: Quote) {
  const previous = await lockQuote(tx, quote.replacesQuoteId!);
  const problem = await revisionProblem(tx, previous);
  if (problem) throw new QuoteError(problem);
  return { number: quoteRevisionNumber(quoteBaseNumber(previous.number!, previous.revision), quote.revision), columns: {}, take: async () => {} };
}

/** Spalten der nächsten Revision; die bisherige Fassung bleibt dafür gesperrt, bis der Entwurf steht */
export async function nextRevision(tx: Tx, id: string) {
  const previous = await lockQuote(tx, id);
  const problem = await revisionProblem(tx, previous);
  if (problem) throw new QuoteError(problem);
  const [draft] = await tx.select({ id: schema.quotes.id }).from(schema.quotes).where(eq(schema.quotes.replacesQuoteId, id));
  if (draft) throw new QuoteError(`Zu ${previous.number} gibt es schon den Entwurf der Revision ${(previous.revision ?? 1) + 1}.`);
  return { replacesQuoteId: id, revision: (previous.revision ?? 1) + 1 };
}

/** Nummer der festgeschriebenen Revision, die eine Fassung ersetzt, sonst null */
export async function replacedByNumber(quoteId: string): Promise<string | null> {
  const [next] = await db
    .select({ number: schema.quotes.number })
    .from(schema.quotes)
    .where(and(eq(schema.quotes.replacesQuoteId, quoteId), eq(schema.quotes.status, "final")));
  return next?.number ?? null;
}
