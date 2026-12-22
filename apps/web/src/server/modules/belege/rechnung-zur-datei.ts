import { and, eq, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { cancelledIds } from "../rechnungen/index.ts";

/** Die Ausgangsrechnung aus derselben Datei wie ein Beleg; `rechnungId` null, solange es keine gibt */
export interface RechnungZurDatei {
  rechnungId: string | null;
  rechnungStorniert: boolean;
}

/**
 * Die festgeschriebene Rechnung aus derselben Datei (#2584) und ob sie storniert ist (#3543). Gibt es mehrere, etwa nach
 * Storno und neuer Übernahme, geht eine geltende vor.
 */
export async function rechnungZurDatei(sha256: string, q: Db | Tx = db): Promise<RechnungZurDatei> {
  const rechnungStorniert = sql<boolean>`${schema.invoices.id} in (${cancelledIds})`;
  const [rechnung] = await q
    .select({ rechnungId: schema.invoices.id, rechnungStorniert })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.pdfSha256, sha256), eq(schema.invoices.status, "final")))
    .orderBy(rechnungStorniert)
    .limit(1);
  return rechnung ?? { rechnungId: null, rechnungStorniert: false };
}
