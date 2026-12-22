import { and, eq, isNotNull, ne, or } from "drizzle-orm";
import { documentNotCancelled } from "../../db/document-cancelled.ts";
import { schema, type Tx } from "../../db/index.ts";
import type { ForeignArt, NachDemBuchen } from "../rechnungen/index.ts";
import { belegeDerDateiAblegen } from "./ablegen.ts";
import { DocumentError } from "./document-error.ts";
import { markOutgoingAdopted } from "./inbox-ausgang.ts";
import { AUSGANGSRECHNUNG_GRUND, GUTSCHRIFT_GRUND } from "./vorlagegrundlage.ts";

/**
 * Abschluss jeder Übernahme als Ausgangsrechnung, in der Transaktion, die bucht: Wartete die Datei unter „Zu übernehmen“
 * (`postfach`), ist der Eintrag erledigt. Kam dieselbe Datei vorher auch als Beleg herein (Upload, Mail, Abruf), wird der
 * offene Beleg abgelegt, gleich auf welchem Weg die Rechnung kam; sonst ließe er sich noch als Ausgabe buchen (#3543).
 * Derselbe Geschäftsvorfall darf nicht mehrfach aufgezeichnet werden (GoBD vom 28.11.2019, Rz. 41), und Vorsteuer gibt es
 * nur aus der Leistung eines anderen Unternehmers (§ 15 Abs. 1 Satz 1 Nr. 1 UStG), nicht aus der eigenen.
 */
export function rechnungUebernommen(actor: string, { postfach, art = "rechnung" }: { postfach: string | null; art?: ForeignArt }): NachDemBuchen {
  return async (tx, invoiceId) => {
    if (postfach) {
      await markOutgoingAdopted(actor, postfach, invoiceId, tx);
      await pruefeBelegUngebucht(tx, postfach);
    }
    const [rechnung] = await tx.select({ sha256: schema.invoices.pdfSha256 }).from(schema.invoices).where(eq(schema.invoices.id, invoiceId));
    if (rechnung?.sha256) await belegeDerDateiAblegen(tx, rechnung.sha256, art === "gutschrift" ? GUTSCHRIFT_GRUND : AUSGANGSRECHNUNG_GRUND);
  };
}

/**
 * Eine Gutschrift aus einem Beleg (`herkunft: "beleg"`, #2584) wird nicht übernommen, wenn der Beleg inzwischen gebucht ist:
 * Sonst stünde dieselbe Datei als Ausgabe und als Erlös in den Büchern.
 */
export async function pruefeBelegUngebucht(tx: Tx, outgoingId: string): Promise<void> {
  const [row] = await tx
    .select({ sha256: schema.inboxOutgoing.sha256, herkunft: schema.inboxOutgoing.herkunft })
    .from(schema.inboxOutgoing)
    .where(eq(schema.inboxOutgoing.id, outgoingId));
  if (row?.herkunft !== "beleg") return;
  // Der Filter fragt direkt nach dem gebuchten Beleg: Dieselbe Datei kann mehrfach vorliegen, und eine beliebige Zeile wäre
  // die falsche Antwort. Ein stornierter Beleg bleibt gebucht und gesperrt, gilt aber nicht mehr (#237): Er blockiert nicht.
  const [beleg] = await tx
    .select({ id: schema.documents.id })
    .from(schema.documents)
    .where(and(eq(schema.documents.sha256, row.sha256), or(ne(schema.documents.status, "neu"), isNotNull(schema.documents.lockedAt)), documentNotCancelled()))
    .limit(1);
  if (beleg)
    throw new DocumentError("Der Beleg wurde inzwischen gebucht; die Gutschrift lässt sich nicht als Ausgangsrechnung übernehmen. Storniere den Beleg zuerst.");
}
