import { type Cents, gewinnermittlungImJahr, istDatevSteuerkonto, istUstVerrechnung, UST_LAUFENDES_JAHR, wirtschaftsjahrZu } from "@haben/core";
import { and, eq, gte, lt, or, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { loadCompany, wirtschaftsjahrEinstellung } from "../stammdaten/index.ts";
import type { LedgerRange } from "./ledger-zeitraum.ts";

/** Alle Zeilen der Buchungen mit einer Zeile auf „Umsatzsteuer laufendes Jahr“, je Buchung */
async function buchungenLaufendesJahr(von: string, to: string) {
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const mitKonto = (konto: string) => sql`exists (select 1 from ${l} v where v.entry_id = ${e.id} and v.account = ${konto})`;
  const zeilen = await db
    .select({ entryId: e.id, kontenrahmen: e.kontenrahmen, account: l.account, debit: l.debit, credit: l.credit })
    .from(l)
    .innerJoin(e, eq(l.entryId, e.id))
    .where(
      and(
        gte(e.date, von),
        lt(e.date, to),
        or(and(eq(e.kontenrahmen, "SKR03"), mitKonto(UST_LAUFENDES_JAHR.SKR03)), and(eq(e.kontenrahmen, "SKR04"), mitKonto(UST_LAUFENDES_JAHR.SKR04))),
      ),
    );
  const buchungen = new Map<string, typeof zeilen>();
  for (const zeile of zeilen) buchungen.set(zeile.entryId, [...(buchungen.get(zeile.entryId) ?? []), zeile]);
  return [...buchungen.values()];
}

/**
 * Zahllast, die der Abschluss einer Kanzlei ab Jahresbeginn von den Steuerkonten auf „Umsatzsteuer laufendes Jahr“ umbucht
 * (negativ = Erstattung), für die Kachel „Umsatzsteuer“ in EÜR-Jahren; null bei Bilanzierung (kontenkennzahlen in @haben/core).
 *
 * Gezählt sind nur Umbuchungen (istUstVerrechnung) und darin die Zeilen auf den Steuerkonten, nicht der Saldo des Kontos:
 * Ohne Saldenvortrag gehört, was dort sonst steht, zum Vorjahr, etwa die Umbuchung „1789 an 1790“ zu Jahresbeginn, ein
 * EB-Wert oder eine Zahlung (#2949).
 */
export async function umgebuchteUst({ from, to }: LedgerRange): Promise<Cents | null> {
  const company = await loadCompany();
  const { jahr, von } = wirtschaftsjahrZu(from, wirtschaftsjahrEinstellung(company));
  if (gewinnermittlungImJahr(company, jahr) === "bilanz") return null;
  const umbuchungen = (await buchungenLaufendesJahr(von, to)).filter((zeilen) => istUstVerrechnung(zeilen[0]!.kontenrahmen, zeilen));
  return umbuchungen
    .flat()
    .filter((z) => istDatevSteuerkonto(z.kontenrahmen, z.account))
    .reduce((summe, z) => summe + z.debit - z.credit, 0);
}
