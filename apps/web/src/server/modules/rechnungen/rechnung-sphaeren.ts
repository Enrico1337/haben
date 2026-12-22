import { positionNumbers } from "@haben/core";
import { asc, eq } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { ohneSphaere, SPHAERE_ANLEGEN } from "../kostenstellen/index.ts";
import type { Company } from "../stammdaten/index.ts";
import type { Invoice, InvoiceLine } from "./invoices.ts";

/** Abzüge einer Schlussrechnung bleiben außen vor: Ihr Erlös steht an der Leistung, der Editor zeigt an ihnen keine KOST1. */
function erloespositionen(invoice: Pick<Invoice, "groupedNumbering">, lines: readonly InvoiceLine[]) {
  const nummern = positionNumbers(lines, invoice.groupedNumbering);
  return lines.flatMap((line, i) => (line.deductionOf || line.net === 0 ? [] : [{ ort: `Position ${nummern[i]}`, kost1Id: line.kost1Id }]));
}

/**
 * Was einer Rechnung oder Korrektur an Sphären fehlt (#3325); leere Liste = nichts.
 * - Storno und Rechnungsaustausch behalten die Kostenstellen des Originals.
 * - Eine Anzahlung trägt keine Kostenstellen; ihr Erlös steht an der Schlussrechnung.
 * - Die Korrektur einer Rechnung ohne Sphäre darf ohne bleiben. Sonst stünde die Minderung in einer Sphäre, der Erlös
 *   aber unter „Ohne Zuordnung“.
 */
export async function sphaerenIssues(q: Db | Tx, company: Company, invoice: Invoice, lines: readonly InvoiceLine[]): Promise<string[]> {
  if (invoice.kind === "storno" || invoice.replacesInvoiceId) return [];
  if (invoice.variant === "abschlag" && invoice.advanceType !== "teilleistung") return [];
  const problem = await ohneSphaere(q, company, erloespositionen(invoice, lines));
  if (!problem) return [];
  if (invoice.kind === "korrektur" && invoice.correctsId) {
    const [original] = await q.select().from(schema.invoices).where(eq(schema.invoices.id, invoice.correctsId));
    const zeilen = await q
      .select()
      .from(schema.invoiceLines)
      .where(eq(schema.invoiceLines.invoiceId, invoice.correctsId))
      .orderBy(asc(schema.invoiceLines.position));
    if (original && (await ohneSphaere(q, company, erloespositionen(original, zeilen)))) return [];
  }
  return [`${problem}; wähle dort unter „Kostenstellen“ eine KOST1 mit Sphäre. ${SPHAERE_ANLEGEN}`];
}
