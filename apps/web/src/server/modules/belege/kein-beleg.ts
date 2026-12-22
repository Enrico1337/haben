import { eq, sql } from "drizzle-orm";
import { parseIso } from "../../../lib/date-input.ts";
import { db, schema } from "../../db/index.ts";
import { KEIN_BELEG_HINWEIS, type ExtractedFields } from "./extraction-schema.ts";
import { type RechnungZurDatei, rechnungZurDatei } from "./rechnung-zur-datei.ts";

/** Status der KI-Auslesung, deren Antwort zählt: nur die fertige, mit `auchLaufend` auch wartende, laufende und gescheiterte */
const auslesungZaehlt = (d: typeof schema.documents, auchLaufend: boolean) =>
  auchLaufend ? sql`${d.extractionStatus} in ('fertig', 'wartet', 'laeuft', 'fehler')` : sql`${d.extractionStatus} = 'fertig'`;

/**
 * Laut KI gar kein Beleg (#2353): nach fertiger KI-Auslesung, deren Antwort es sagt, und nicht bei einer erkannten eigenen
 * Ausgangsrechnung, deren Hinweis vorgeht. Wartet der Beleg auf eine neue Auslesung oder ist sie fehlgeschlagen, gilt die
 * alte Antwort nicht mehr; mit `auchLaufend` zählt die gespeicherte Antwort dann doch (wie `inVorlage`, #3386). Die eine
 * Regel für Liste, Schnellsuche und Detailseite.
 */
export const keinBelegSql = (d: typeof schema.documents, auchLaufend = false) =>
  sql<boolean>`coalesce(${d.extractedBy} = 'ki' and ${auslesungZaehlt(d, auchLaufend)} and (${d.extraction} ->> 'keinBeleg')::boolean
    and (${d.extraction} -> 'eigeneRechnung') is null and (${d.extraction} -> 'gutschrift') is null, false)`;

/** keinBelegSql für einen Beleg, für die Detailseite */
export async function keinBelegLautKi(id: string, auchLaufend = false): Promise<boolean> {
  const [zeile] = await db
    .select({ keinBeleg: keinBelegSql(schema.documents, auchLaufend) })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return zeile?.keinBeleg ?? false;
}

/**
 * Detailseite: kein Beleg laut KI (wie `keinBelegLautKi`, ohne laufende Auslesung), erhaltene Gutschrift (#2584) und die
 * Rechnung zur Datei, auch eine stornierte (dann lässt sich das Ablegen zurücknehmen, #3543)
 */
export async function belegErkennung(id: string): Promise<{ keinBeleg: boolean; gutschrift: boolean } & RechnungZurDatei> {
  const [zeile] = await db
    .select({
      keinBeleg: keinBelegSql(schema.documents),
      gutschrift: sql<boolean>`(${schema.documents.extraction} -> 'gutschrift') is not null`,
      sha256: schema.documents.sha256,
    })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  if (!zeile) return { keinBeleg: false, gutschrift: false, rechnungId: null, rechnungStorniert: false };
  return { keinBeleg: zeile.keinBeleg, gutschrift: zeile.gutschrift, ...(await rechnungZurDatei(zeile.sha256)) };
}

/**
 * Laut KI gar kein Beleg: Nur der Absender bleibt, damit man in der Liste sieht, von wem es kam. Preise, Nummer und Datum
 * eines Angebots oder Katalogs sind keine Ausgabe und werden nicht gespeichert; Hinweise zu ihnen lässt toFields weg.
 * Ein Datum am Anfang des Dateinamens setzt applyFields als Belegdatum (#3389).
 */
export function ohneBelegdaten(fields: ExtractedFields): ExtractedFields {
  const { positionen: _zeilen, ...rest } = fields;
  return {
    ...rest,
    invoiceNumber: "",
    documentDate: null,
    dueDate: null,
    serviceFrom: null,
    serviceTo: null,
    reverseCharge: null,
    amounts: [],
    statedGross: null,
    abrechnung: null,
  };
}

/**
 * Datum am Anfang eines Dateinamens („2022-07-06 Mietvertrag.pdf“) als Belegdatum (#3389). Nur der Anfang zählt, und
 * direkt nach dem Tag darf keine Ziffer stehen („2022-07-061“ ist kein Datum); was kein Kalendertag ist, ergibt null.
 */
export function datumAusDateiname(filename: string): string | null {
  const treffer = /^(\d{4}-\d{2}-\d{2})(?=\D|$)/.exec(filename)?.[1];
  return treffer && parseIso(treffer) ? treffer : null;
}

/** Die Hinweise am Beleg ohne den zu „kein Beleg“; sie stehen mit „ · “ getrennt in einer Spalte */
export function ohneKeinBelegHinweis(hinweise: string | null): string | null {
  const rest = (hinweise ?? "").split(" · ").filter((h) => h !== "" && !h.startsWith(KEIN_BELEG_HINWEIS));
  return rest.length > 0 ? rest.join(" · ") : null;
}
