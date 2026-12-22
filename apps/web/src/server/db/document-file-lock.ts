import { sql } from "drizzle-orm";
import type { Tx } from "./index.ts";

/**
 * Sperrt die offenen Belege mit dieser Datei. Wer eine Ausgangsrechnung übernimmt, legt sie am Ende ab (#3543) und hält dann
 * längst die Kette im Audit-Log. Buchen nimmt erst den Beleg, dann die Kette; andersherum warteten beide aufeinander. Hier statt
 * im Modul `belege`, weil `rechnungen` dieses nicht importieren darf.
 */
export async function lockOpenDocumentsOfFile(tx: Tx, sha256: string): Promise<void> {
  await tx.execute(sql`select id from documents where sha256 = ${sha256} and status = 'neu' order by id for update`);
}
