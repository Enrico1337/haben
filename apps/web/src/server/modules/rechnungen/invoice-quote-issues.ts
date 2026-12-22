import { and, eq, ne, or, sql } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { deductionIds, openAbschlaege } from "./advance-deductions.ts";
import { cancelledIds } from "./cancelled-invoices.ts";
import type { Invoice, InvoiceLine } from "./invoices.ts";
import { billsWholeQuote } from "./quote-billing.ts";
import { replacedBySql } from "./quotes-read.ts";

/** Was gegen das gewählte Angebot spricht: Stand, Kunde, Entscheidung, schon abgerechnet, offene Abschläge */
export async function quoteIssues(invoice: Invoice, quoteId: string, lines: InvoiceLine[], q: Db | Tx): Promise<string[]> {
  const issues: string[] = [];
  const [quote] = await q
    .select({
      number: schema.quotes.number,
      status: schema.quotes.status,
      contactId: schema.quotes.contactId,
      decision: schema.quotes.decision,
      replacedBy: replacedBySql,
    })
    .from(schema.quotes)
    .where(eq(schema.quotes.id, quoteId));
  if (quote?.status !== "final") issues.push("Das gewählte Angebot ist nicht festgeschrieben");
  else if (quote.contactId !== invoice.contactId) issues.push(`Angebot ${quote.number} gehört zu einem anderen Kunden`);
  else if (quote.decision === "abgelehnt") issues.push(`Angebot ${quote.number} ist als abgelehnt markiert`);
  else if (quote.replacedBy) issues.push(`Angebot ${quote.number} ist ersetzt durch ${quote.replacedBy}; abgerechnet wird die jüngste Revision`);
  else {
    // Schon über das Ganze abgerechnet (auch ältere Rechnungen, die nur über quotes.invoice_id verknüpft sind):
    // keine zweite Rechnung, keine weiteren Abschläge
    const [billed] = await q
      .select({ number: schema.invoices.number })
      .from(schema.invoices)
      .where(
        and(
          ne(schema.invoices.id, invoice.id),
          eq(schema.invoices.kind, "rechnung"),
          eq(schema.invoices.status, "final"),
          billsWholeQuote,
          sql`${schema.invoices.id} not in (${cancelledIds})`,
          or(eq(schema.invoices.quoteId, quoteId), sql`${schema.invoices.id} = (select invoice_id from quotes where id = ${quoteId})`),
        ),
      )
      .limit(1);
    if (billed) issues.push(`Angebot ${quote.number} ist schon mit Rechnung ${billed.number} abgerechnet`);
    if (invoice.variant === "schluss") {
      // Festgeschriebene Abschläge dieses Angebots, die keine Schlussrechnung abzieht, müssen hier abgezogen werden;
      // sonst wäre der Auftrag doppelt abgerechnet
      const deducted = new Set(deductionIds(lines));
      for (const a of (await openAbschlaege(invoice.id, q)).filter((a) => a.quoteId === quoteId && !deducted.has(a.id))) {
        issues.push(`Abschlagsrechnung ${a.number} zum Angebot ist noch nicht abgezogen`);
      }
    }
  }
  return issues;
}
