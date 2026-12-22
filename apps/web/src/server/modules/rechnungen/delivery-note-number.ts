import { DEFAULT_DELIVERY_NOTE_NUMBER_FORMAT, usesCustomerNumber } from "@haben/core";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";

/** Ob das Nummernformat der Lieferscheine {KUNDENNR} enthält: Dann braucht jeder einen Kunden aus den Kontakten (#390) */
export async function deliveryNoteNumberNeedsCustomer(): Promise<boolean> {
  const [company] = await db.select({ format: schema.company.deliveryNoteNumberFormat }).from(schema.company).where(eq(schema.company.id, 1));
  return usesCustomerNumber(company?.format ?? DEFAULT_DELIVERY_NOTE_NUMBER_FORMAT);
}
