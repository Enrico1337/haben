import { quoteEditProblem } from "@haben/core";
import { eq } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import type { Quote } from "./quote-draft-schema.ts";
import { QuoteError } from "./quote-error.ts";
import { replacedBySql } from "./quotes-read.ts";

/*
 * Sperren eines Angebots für die Transaktion: der Entwurf zum Ändern, jedes Angebot für Antwort und Rechnung. Mehrere Angebote
 * in fester Reihenfolge sperrt lockQuotes (quote-billing.ts).
 */

/** Sperrt den Entwurf für die Transaktion; auch für seine Anhänge (quote-attachments.ts) */
export async function lockDraft(tx: Tx, id: string): Promise<Quote> {
  const [quote] = await tx.select().from(schema.quotes).where(eq(schema.quotes.id, id)).for("update");
  if (!quote) throw new QuoteError("Angebot nicht gefunden.");
  const problem = quoteEditProblem(quote);
  if (problem) throw new QuoteError(problem);
  return quote;
}

/**
 * Sperrt ein Angebot, mit der Nummer der Revision, die es ersetzt (#1570). Die Revision sperrt beim Festschreiben die
 * ersetzte Fassung (quote-revision.ts). replacedBy kommt aus einer eigenen Anweisung nach der Sperre: Unter READ COMMITTED
 * sieht erst sie eine Revision, die festgeschrieben wurde, während diese Transaktion auf die Sperre wartete.
 */
export async function lockQuote(tx: Tx, id: string): Promise<Quote & { replacedBy: string | null }> {
  const [quote] = await tx.select().from(schema.quotes).where(eq(schema.quotes.id, id)).for("update");
  if (!quote) throw new QuoteError("Angebot nicht gefunden.");
  const [next] = await tx.select({ replacedBy: replacedBySql }).from(schema.quotes).where(eq(schema.quotes.id, id));
  return { ...quote, replacedBy: next?.replacedBy ?? null };
}
