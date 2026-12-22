import { kalenderjahrZeitraum, type Cents } from "@haben/core";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { kleinunternehmerForYear } from "../stammdaten/index.ts";
import { abgabeNichtErsetzt } from "./abgabe-stand.ts";
import { ustYear } from "./ust-erklaerung.ts";
import { erklaerteZeilen } from "./zeilenwerte.ts";

/**
 * Abschlusszahlung der Umsatzsteuer-Jahreserklärung für die Liquiditätsvorschau (#2538). Nach der Abgabe gilt, was erklärt
 * ist: beim Vermerk die Zeile aus dem Protokoll oder der Betrag laut Protokoll (wie annualOverview, #1076), nach dem Senden
 * die gesendete Zahl. Erst vor der Abgabe rechnet Haben das ganze Jahr; `fehlendeMonate` sind dann die Monate ohne gesendete
 * Voranmeldung, deren Steuer noch in der Abschlusszahlung und zugleich in der laufenden Umsatzsteuer der Vorschau steckt.
 * Null für Kleinunternehmer ab 2024 (§ 18 Abs. 3 UStG).
 */
export async function ustAbschluss(year: number): Promise<{ abschluss: Cents; fehlendeMonate: number } | null> {
  if ((await kleinunternehmerForYear(year)) && year >= 2024) return null;
  const s = schema.annualSubmissions;
  const abgaben = await db
    .select({
      id: s.id,
      kind: s.kind,
      gesendet: sql<number | null>`(${s.figures}->>'abschluss')::bigint`.mapWith(Number),
      betrag: sql<number | null>`(${s.figures}->>'amount')::bigint`.mapWith(Number),
    })
    .from(s)
    .where(and(eq(s.year, year), eq(s.form, "ust"), eq(s.ok, true), inArray(s.kind, ["send", "vermerk"]), abgabeNichtErsetzt))
    .orderBy(desc(s.createdAt));
  const vermerk = abgaben.find((a) => a.kind === "vermerk");
  const erklaert = vermerk ? ((await erklaerteZeilen(vermerk.id)).abschluss ?? vermerk.betrag) : null;
  const gesendet = abgaben.find((a) => a.kind === "send")?.gesendet ?? null;
  const abschluss = erklaert ?? gesendet;
  if (abschluss !== null) return { abschluss, fehlendeMonate: 0 };
  // Ein Jahr ohne Buchung hat keine Steuer; die Rechnung über zwölf Monate spart sich die Vorschau dann
  const { von, bis } = kalenderjahrZeitraum(year);
  const [gebucht] = await db.execute<{ ja: boolean }>(sql`select exists (select 1 from journal_entries where date between ${von} and ${bis}) as ja`);
  if (!gebucht?.ja) return { abschluss: 0, fehlendeMonate: 0 };
  const ust = await ustYear(year);
  return { abschluss: ust.abschluss, fehlendeMonate: ust.missingMonths.length };
}
