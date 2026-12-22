import { and, desc, eq, isNull, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema } from "../../db/index.ts";
import { addInvoiceAttachment } from "./attachments.ts";
import { cancellationsAndReplacements } from "./delivery-notes-list.ts";
import { deliveryNoteFile } from "./delivery-notes-read.ts";
import { InvoiceError } from "./invoice-error.ts";

/*
 * Lieferschein an den Rechnungsentwurf hängen: Statt das PDF herunter- und wieder hochzuladen,
 * wählt man einen festgeschriebenen Lieferschein des Kunden. Haben hängt sein gespeichertes PDF wie jeden anderen Anhang
 * an (attachments.ts): dieselbe Höchstzahl, dieselbe Prüfung auf Duplikate, mit „Anhänge in die E-Rechnung“ im XML.
 */

const finals = schema.deliveryNotes;
const successors = alias(finals, "successor");

export type InvoiceDeliveryNote = {
  id: string;
  number: string;
  deliveryDate: string;
  /** Nummer der Auftragsbestätigung oder der Rechnung, aus der er entstand; null beim freien */
  reference: string | null;
};

/**
 * Was sich an eine Rechnung an diesen Kunden hängen lässt: seine festgeschriebenen Lieferscheine, die weder storniert noch
 * durch eine Korrektur ersetzt sind, die neuesten zuerst. Lieferscheine an einen eingetippten Empfänger haben keinen Kunden
 * und stehen nicht in der Liste.
 */
export async function deliveryNotesForInvoice(contactId: string): Promise<InvoiceDeliveryNote[]> {
  return db
    .select({
      id: finals.id,
      number: finals.number,
      deliveryDate: sql<string>`${finals.document} ->> 'deliveryDate'`,
      reference: sql<string | null>`${finals.document} #>> '{reference,number}'`,
    })
    .from(finals)
    .leftJoin(schema.deliveryNoteCancellations, eq(schema.deliveryNoteCancellations.deliveryNoteId, finals.id))
    .where(
      and(
        eq(finals.contactId, contactId),
        isNull(schema.deliveryNoteCancellations.id),
        notExists(db.select({ id: successors.id }).from(successors).where(eq(successors.replacesId, finals.id))),
      ),
    )
    .orderBy(desc(finals.issueDate), desc(finals.createdAt));
}

/**
 * Hängt das gespeicherte PDF eines festgeschriebenen Lieferscheins an den Rechnungsentwurf. Abgelehnt wird ein Lieferschein an
 * einen anderen Kunden als den gespeicherten der Rechnung und einer, der storniert oder ersetzt ist und so keine Lieferung
 * mehr belegt. Liefert die Nummer mit, damit der Editor sie als
 * Lieferscheinnummer (BT-16) vorschlagen kann.
 */
export async function attachDeliveryNoteToInvoice(
  actor: string,
  invoiceId: string,
  deliveryNoteId: string,
  basis?: string,
): Promise<{ id: string; duplicate: boolean; version?: string | null; number: string; filename: string }> {
  const [note] = await db.select({ number: finals.number, contactId: finals.contactId }).from(finals).where(eq(finals.id, deliveryNoteId));
  if (!note) throw new InvoiceError("Lieferschein nicht gefunden. Anhängen lassen sich nur festgeschriebene Lieferscheine.");
  // Gegen den gespeicherten Kunden der Rechnung, nicht nur über die Liste: ein fremder Lieferschein gehört nicht an sie
  const [invoice] = await db.select({ contactId: schema.invoices.contactId }).from(schema.invoices).where(eq(schema.invoices.id, invoiceId));
  if (!invoice) throw new InvoiceError("Rechnung nicht gefunden.");
  if (!invoice.contactId || note.contactId !== invoice.contactId)
    throw new InvoiceError(`Lieferschein ${note.number} geht an einen anderen Kunden als diese Rechnung. Wähle erst den Kunden und speichere den Entwurf.`);
  const { cancelled, replacedBy } = await cancellationsAndReplacements([deliveryNoteId]);
  if (cancelled(deliveryNoteId)) throw new InvoiceError(`Lieferschein ${note.number} ist storniert.`);
  const successor = replacedBy(deliveryNoteId);
  if (successor) throw new InvoiceError(`Lieferschein ${note.number} ist durch ${successor.number} ersetzt.`);
  // PDF und Dateiname wie beim Herunterladen; note ist festgeschrieben, also nie das Bild eines Entwurfs
  const { pdf: bytes, filename } = await deliveryNoteFile(deliveryNoteId);
  const added = await addInvoiceAttachment(actor, invoiceId, { bytes, filename }, basis);
  return { ...added, number: note.number, filename };
}
