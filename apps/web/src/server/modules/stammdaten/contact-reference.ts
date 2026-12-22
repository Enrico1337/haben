import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db/index.ts";
import { isUniqueViolation } from "../../errors.ts";
import { createContact, type Contact, type ContactInput } from "./contacts.ts";

/*
 * Externe Referenz eines Kontakts (#3500): Quelle und Kennung des Kontakts in einem Dienst außerhalb von Haben, etwa einer
 * eigenen Abo-Plattform, die ihre Kunden über die REST-API anlegt und wiederfindet. Dieselbe Referenz legt keinen zweiten
 * Kontakt an, sondern liefert den vorhandenen; der eindeutige Index contacts_external_ref sichert das auch bei
 * gleichzeitigen Anfragen. Dieselben Regeln wie bei Rechnungen und Belegen (rechnungen/external-reference.ts).
 */

export const contactReferenceSchema = z.object({
  /** Quelle in Kleinbuchstaben, z. B. abo, shop, crm */
  externalSource: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-z0-9][a-z0-9._-]*$/, "Quelle in Kleinbuchstaben, Ziffern, Punkt, Bindestrich oder Unterstrich, z. B. abo")
    .refine((source) => source !== schema.FREMDSYSTEM, {
      error: () => `„${schema.FREMDSYSTEM}“ ist reserviert für übernommene Daten`,
    }),
  /** Kennung des Kontakts in der Quelle */
  externalId: z
    .string()
    .trim()
    .min(1, "Kennung fehlt")
    .max(100)
    .regex(/^[^\p{Cc}]+$/u, "Kennung ohne Steuerzeichen"),
});

export type ContactReference = z.infer<typeof contactReferenceSchema>;

export async function findContactByReference(reference: ContactReference): Promise<Contact | null> {
  const [found] = await db
    .select()
    .from(schema.contacts)
    .where(and(eq(schema.contacts.externalSource, reference.externalSource), eq(schema.contacts.externalId, reference.externalId)));
  return found ?? null;
}

/**
 * Legt einen Kontakt mit externer Referenz an, oder liefert den Kontakt, der sie schon trägt, unverändert (auch einen
 * archivierten). `created` sagt, welcher Fall eingetreten ist.
 */
export async function createContactForReference(
  actor: string,
  input: ContactInput,
  reference: ContactReference,
): Promise<{ contact: Contact; created: boolean }> {
  const existing = await findContactByReference(reference);
  if (existing) return { contact: existing, created: false };
  try {
    return { contact: await createContact(actor, input, reference), created: true };
  } catch (error) {
    // Gleichzeitig angelegt: die andere Anfrage hat gewonnen, ihr Kontakt gilt
    if (!isUniqueViolation(error, "contacts_external_ref")) throw error;
    const winner = await findContactByReference(reference);
    if (!winner) throw error;
    return { contact: winner, created: false };
  }
}
