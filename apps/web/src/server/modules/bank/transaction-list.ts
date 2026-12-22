// Umsatzliste eines oder mehrerer Konten mit Filter, Suche und Sortierung

import { ganzOffen, gebuehrReferenzen, zahlungsReferenz } from "@haben/core";
import { and, asc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { bankDuplicateConfirmedSql, bankDuplicatePendingSql, bankNeutralizedSql, bankOpenAmountSql as openAmountSql } from "../../db/bank-open.ts";
import { STANDARD_SORTIERUNG, umsatzReihenfolge, type UmsatzSortierung } from "./umsatzliste.ts";
import { bankTransactionMatch } from "./search.ts";
import { automatischZugeordnetSql } from "./auto-zuordnung-kennzeichen.ts";
import { nichtPrivat, privat } from "./privat-kennzeichnung.ts";

type TransactionFilter = "offen" | "zugeordnet" | "alle";

/** Suchtext der Liste, auf der Bankseite mit Zeitraum nach Buchungsdatum (#2330), beide Tage eingeschlossen */
export type UmsatzSuche = string | UmsatzSucheFelder;

/** Suchtext, Zeitraum und die Filter „Richtung“ (nur Zugänge oder nur Abgänge) und „Duplikate“ (nur Umsätze mit offenem Duplikatsverdacht, #2589) */
export type UmsatzSucheFelder = {
  text: string;
  von?: string | undefined;
  bis?: string | undefined;
  richtung?: "zugang" | "abgang" | undefined;
  dublette?: boolean | undefined;
};

export const UMSATZ_LISTENLIMIT = 500;

/** Offen: nicht ganz zugeordnet und nicht als privat gekennzeichnet */
const offen = () => [sql`${openAmountSql} <> 0`, nichtPrivat()];

/**
 * Zahl der offenen Umsätze eines Kontos, Zeile für Zeile wie `listTransactions` mit „offen“. `openCount` aus
 * `listAccounts` zählt beim Zahlungsdienstleister Zahlung und Gebühr als eine Zeile und passt deshalb nicht zum Blättern.
 */
export async function countOpenTransactions(accountId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.bankTransactions)
    .where(and(eq(schema.bankTransactions.bankAccountId, accountId), ...offen()));
  return row?.n ?? 0;
}

/** Filter und Suche der Umsatzliste; mehrere Konten in „Alle Konten“ der Bankseite, wohin „Alle anzeigen“ der Schnellsuche führt (#617) */
function bedingungen(accountIds: string | readonly string[], filter: TransactionFilter, suche: UmsatzSuche) {
  const { text: search, von, bis, richtung, dublette }: UmsatzSucheFelder = typeof suche === "string" ? { text: suche } : suche;
  const conditions = [inArray(schema.bankTransactions.bankAccountId, typeof accountIds === "string" ? [accountIds] : [...accountIds])];
  if (filter === "offen") conditions.push(...offen());
  if (filter === "zugeordnet") conditions.push(sql`${openAmountSql} = 0`);
  if (von) conditions.push(gte(schema.bankTransactions.bookingDate, von));
  if (bis) conditions.push(lte(schema.bankTransactions.bookingDate, bis));
  if (richtung === "zugang") conditions.push(sql`${schema.bankTransactions.amount} > 0`);
  if (richtung === "abgang") conditions.push(sql`${schema.bankTransactions.amount} < 0`);
  if (dublette) conditions.push(bankDuplicatePendingSql);
  if (search.trim()) {
    // Wie die Schnellsuche, dazu der Betrag als Text („19.9“ findet 19,90 €)
    conditions.push(
      or(bankTransactionMatch(search), sql`(${schema.bankTransactions.amount}::numeric / 100)::text like ${`%${search.trim().replace(",", ".")}%`}`)!,
    );
  }
  return conditions;
}

/**
 * Steht die Liste mit `geladen` Umsätzen an ihrer Grenze (#1974) und passen mehr, die Zahl aller Treffer in Umsätzen:
 * Zahlung und Gebühr eines Zahlungsdienstleisters zählen zweimal wie die gezeigten, denn die Grenze schneidet Umsätze.
 * `geladen` zählt die an der Grenze nachgeladenen Partner mit (gebuehrPartnerLaden); `partner` sagt, ob welche dabei
 * sind, die Liste also mehr als die ersten 500 zeigt (#2248). Den Status „Vorschlag“ bestimmt erst das Anzeigen, die
 * Zahl seiner Treffer bleibt deshalb unbekannt (`treffer: null`).
 */
export async function listenGrenze(
  accountIds: readonly string[],
  filter: TransactionFilter | "vorschlag",
  search: UmsatzSuche,
  geladen: number,
): Promise<{ treffer: number | null; partner: boolean } | null> {
  if (geladen < UMSATZ_LISTENLIMIT) return null;
  const partner = geladen > UMSATZ_LISTENLIMIT;
  if (filter === "vorschlag") return { treffer: null, partner };
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.bankTransactions)
    .where(and(...bedingungen(accountIds, filter, search)));
  const umsaetze = row?.n ?? 0;
  return umsaetze > geladen ? { treffer: umsaetze, partner } : null;
}

/** Spalten eines Umsatzes der Liste */
const spalten = () => ({
  /** Auf einem privaten Konto als „kein Betriebsvorgang" gekennzeichnet und ganz offen (#1088) */
  privat: privat().mapWith(Boolean),
  duplicatePending: bankDuplicatePendingSql.mapWith(Boolean),
  duplicateConfirmed: bankDuplicateConfirmedSql.mapWith(Boolean),
  id: schema.bankTransactions.id,
  bankAccountId: schema.bankTransactions.bankAccountId,
  bookingDate: schema.bankTransactions.bookingDate,
  amount: schema.bankTransactions.amount,
  counterpartyName: schema.bankTransactions.counterpartyName,
  counterpartyIban: schema.bankTransactions.counterpartyIban,
  purpose: schema.bankTransactions.purpose,
  type: schema.bankTransactions.type,
  bankReference: schema.bankTransactions.bankReference,
  endToEndId: schema.bankTransactions.endToEndId,
  open: openAmountSql.mapWith(Number),
  neutralized: bankNeutralizedSql.mapWith(Boolean),
  // Kennzeichen „von Hand“ in der Liste (#1867)
  vonHand: sql<boolean>`exists (select 1 from ${schema.bankManualEntries} m where m.transaction_id = ${schema.bankTransactions}.id)`.mapWith(Boolean),
  /** Trägt eine nicht aufgehobene Zuordnung der Automatik (auto-zuordnung-kennzeichen.ts): „automatisch“ unter dem Status */
  automatisch: sql<boolean>`exists (
    select 1 from ${schema.allocations} a
     where a.transaction_id = ${schema.bankTransactions}.id and a.reverses_id is null
       and not exists (select 1 from ${schema.allocations} r where r.reverses_id = a.id)
       and ${automatischZugeordnetSql(sql`a.id`)})`.mapWith(Boolean),
});

/** Höchstens 500 Umsätze, sortiert vor der Grenze (umsatzliste.ts); ohne Sortierung der neueste oben */
export async function listTransactions(
  accountIds: string | readonly string[],
  filter: TransactionFilter,
  search: UmsatzSuche,
  sortierung: UmsatzSortierung = STANDARD_SORTIERUNG,
  offset?: number,
  /** Nur diese Umsätze (Sammelbestätigung, #1440) */
  ids?: readonly string[],
) {
  const conditions = bedingungen(accountIds, filter, search);
  if (ids) conditions.push(inArray(schema.bankTransactions.id, [...ids]));
  const order = umsatzReihenfolge(sortierung);
  // Beim seitenweisen Lesen braucht auch ein Gleichstand eine eindeutige Reihenfolge.
  if (offset !== undefined) order.push(asc(schema.bankTransactions.id));
  return db
    .select(spalten())
    .from(schema.bankTransactions)
    .where(and(...conditions))
    .orderBy(...order)
    .limit(UMSATZ_LISTENLIMIT)
    .offset(offset ?? 0);
}

/**
 * Partner hinter der Grenze (#2248): Nach Betrag oder Gegenpartei sortiert stehen Zahlung und Gebühr eines
 * Zahlungsdienstleisters weit auseinander, und die Grenze schneidet sie auseinander. Steht die Liste an ihrer Grenze,
 * holt dies zu den ganz offenen `geladen` Umsätzen der Konten in `dienstleister` über die Referenz (`zahlung-gebuehr.ts`
 * in `@haben/core`) die Gebühr zur Zahlung und die Zahlung zur Gebühr, sofern sie zu Filter und Suche passen, in der
 * Sortierung der Liste. Nur ganz offene werden eine Zeile; im Filter „Zugeordnet“ fragt dies deshalb nicht. Ob daraus
 * eine Zeile wird, entscheidet `mitGebuehrPartnern`.
 */
export async function gebuehrPartnerLaden(
  dienstleister: readonly string[],
  filter: TransactionFilter,
  search: UmsatzSuche,
  sortierung: UmsatzSortierung,
  geladen: readonly { id: string; bankAccountId: string; bankReference: string | null; amount: number; open: number }[],
) {
  if (geladen.length < UMSATZ_LISTENLIMIT || dienstleister.length === 0) return [];
  const konten = new Set(dienstleister);
  const referenzen = new Set(
    geladen.flatMap((u) => {
      if (!konten.has(u.bankAccountId) || !ganzOffen(u)) return [];
      const zahlung = zahlungsReferenz(u.bankReference);
      return zahlung ? [zahlung] : gebuehrReferenzen(u.bankReference);
    }),
  );
  if (referenzen.size === 0) return [];
  const schon = new Set(geladen.map((u) => u.id));
  const partner = await db
    .select(spalten())
    .from(schema.bankTransactions)
    .where(and(...bedingungen(dienstleister, filter, search), inArray(schema.bankTransactions.bankReference, [...referenzen])))
    .orderBy(...umsatzReihenfolge(sortierung), asc(schema.bankTransactions.id));
  return partner.filter((u) => !schon.has(u.id));
}
