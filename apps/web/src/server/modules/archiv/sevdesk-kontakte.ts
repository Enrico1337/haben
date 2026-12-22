import {
  firstByContact,
  isSevMainContact,
  mapSevContact,
  mapSevContactDetails,
  type SevCommunicationWay,
  type SevContactAddress,
  type SevContactDetails,
  type SevdeskClient,
} from "@haben/import";
import { and, eq, isNull, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { schema, type Tx } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import type { Save } from "./umzug-lauf.ts";

/*
 * Kontakte aus sevDesk beim Abruf (sevdesk.ts): neu anlegen, über den Namen verknüpfen oder Rollen ergänzen. Die Leitweg-ID
 * füllt nur ein leeres Feld, wie beim Umzug aus FastBill (#3629). Was Haben nicht übernimmt, nennt der Abruf in der Liste der
 * fehlgeschlagenen Belege, solange das Feld in Haben leer ist; angelegt ist der Kontakt trotzdem.
 */

/** 1. Kontakte mit erster Adresse und Haupt-E-Mail; eindeutige Rollen auch im Bestand ergänzen */
export async function importSevdeskContacts(actor: string, client: SevdeskClient, progress: LexofficeImportProgress, save: Save) {
  const addresses: SevContactAddress[] = [];
  for await (const a of client.contactAddresses()) addresses.push(a);
  const mails: SevCommunicationWay[] = [];
  for await (const m of client.emailAddresses()) mails.push(m);
  const addressBy = firstByContact(addresses);
  const mailBy = firstByContact(mails);
  for await (const raw of client.contacts()) {
    if (!isSevMainContact(raw)) continue;
    const contact = mapSevContact(raw, addressBy.get(String(raw.id)), mailBy.get(String(raw.id)));
    const details = mapSevContactDetails(raw);
    const confirmedRole = contact.role === "supplier" ? { isSupplier: true } : contact.role === "customer" ? { isCustomer: true } : {};
    const problems = await withActor(actor, async (tx) => {
      const [known] = await tx.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.sevdeskId, contact.sevdeskId));
      if (known) {
        // Ohne Herkunft je Rollenfeld lässt sich eine zweite Rolle nicht sicher als Importfehler erkennen.
        if (contact.role) {
          const roleColumn = contact.role === "supplier" ? schema.contacts.isSupplier : schema.contacts.isCustomer;
          await tx
            .update(schema.contacts)
            .set(confirmedRole)
            .where(and(eq(schema.contacts.id, known.id), eq(roleColumn, false)));
        }
        return fillEmpty(tx, known.id, details);
      }
      const [sameName] = await tx
        .select({ id: schema.contacts.id })
        .from(schema.contacts)
        .where(and(isNull(schema.contacts.sevdeskId), sql`lower(${schema.contacts.name}) = lower(${contact.name})`))
        .limit(1);
      if (sameName) {
        await tx
          .update(schema.contacts)
          .set({ sevdeskId: contact.sevdeskId, ...confirmedRole })
          .where(eq(schema.contacts.id, sameName.id));
        progress.contactsLinked += 1;
        return fillEmpty(tx, sameName.id, details);
      }
      const [created] = await tx
        .insert(schema.contacts)
        .values({
          sevdeskId: contact.sevdeskId,
          // Haben braucht eine Rolle; unklare Kategorien erhalten nur bei Neuanlage die bisherige Kunden-Ausgangsrolle.
          isCustomer: contact.role !== "supplier",
          isSupplier: contact.role === "supplier",
          kundennummer: contact.kundennummer,
          name: contact.name,
          strasse: contact.strasse,
          plz: contact.plz,
          ort: contact.ort,
          land: contact.land,
          email: contact.email,
          ustId: contact.ustId,
        })
        .returning({ id: schema.contacts.id });
      progress.contacts += 1;
      return fillEmpty(tx, created!.id, details);
    });
    if (problems.length > 0)
      progress.failed.push({
        lexofficeId: `sevdesk/contact/${contact.sevdeskId}`,
        number: contact.kundennummer ?? contact.name,
        message: `Kontakt übernommen, ohne: ${problems.join("; ")}`,
      });
    await save();
  }
}

/**
 * Leitweg-ID nur in ein leeres Feld. Gibt zurück, was danach noch fehlt und warum: eine zu lange Leitweg-ID, solange das
 * Feld leer ist, und „umsatzsteuerbefreit“, solange der Kontakt keine eigene Umsatzsteuer-Vorgabe hat.
 */
async function fillEmpty(tx: Tx, contactId: string, details: SevContactDetails): Promise<string[]> {
  const c = schema.contacts;
  if (details.leitwegId)
    await tx
      .update(c)
      .set({ leitwegId: details.leitwegId })
      .where(and(eq(c.id, contactId), eq(c.leitwegId, "")));
  const [after] = await tx.select({ leitwegId: c.leitwegId, taxTreatment: c.taxTreatment }).from(c).where(eq(c.id, contactId));
  const open = { leitwegId: !after?.leitwegId, steuerfrei: after?.taxTreatment == null };
  return (Object.keys(details.problems) as (keyof typeof details.problems)[]).filter((field) => open[field]).map((field) => details.problems[field]!);
}
