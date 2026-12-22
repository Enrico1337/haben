import { EXPENSE_CATEGORIES, kalenderjahrZeitraum, pauschaleMonateAusDetails, type AufstellungPauschale, type Kontenrahmen } from "@haben/core";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";

/*
 * Datenbankabfragen der Arbeitszimmer-Jahresaufstellung (#3538): Journalzeilen, Ziel-Belege, Ereignisbuchungen und die
 * gebuchte Jahrespauschale des Jahres. Die Aufstellung selbst baut arbeitszimmer-aufstellung-kostenzeilen.ts.
 */

/**
 * Die Konten des häuslichen Arbeitszimmers, SKR03 und SKR04 (kontenplan.ts). Ein eigenes Sachkonto (#270) kann es hier
 * nicht geben: `EXPENSE_CATEGORIES.arbeitszimmer.nicht` führt „eigenesKonto“, `ownAccountProblem` lehnt die
 * Elternkategorie ab und `ownAccountParents` führt sie nicht (ADR arbeitszimmer-eine-kategorie: 4288 und 6348 sind die
 * einzigen Konten). Deshalb genügt der Vergleich der rohen Journalzeile gegen diese zwei Nummern; eine Auflösung wie im
 * EÜR-Lauf (`resolveOwnAccount`) hätte hier nichts zu tun.
 */
export const KONTEN: string[] = [EXPENSE_CATEGORIES.arbeitszimmer.SKR03, EXPENSE_CATEGORIES.arbeitszimmer.SKR04];

/** Das Konto, auf dem die Aufwendungen des Arbeitszimmers stehen, in der Anlage EÜR (euer-felder.ts) */
export const KENNZAHL = "E6003101";

/** Eine Journalzeile, wie die Aufstellung sie braucht: Konto, Betrag, Steuerschlüssel, Kostenstelle und Buchung */
export interface Journalzeile {
  entryId: string;
  account: string;
  debit: number;
  credit: number;
  taxCode: string | null;
  kost1: string | null;
  kost2: string | null;
}

/** Eine Dokumentbuchung (`sourceType` document) eines Belegs, mit ihren Zeilen in Journalreihenfolge */
export interface Dokumentbuchung {
  entryId: string;
  date: string;
  kontenrahmen: Kontenrahmen;
  zeilen: Journalzeile[];
}

/** Die gebuchte Jahrespauschale des Jahres nach Storno: Betrag und Monate, oder null ohne Buchung */
export async function pauschaleImJahr(year: number, q: Db | Tx): Promise<AufstellungPauschale | null> {
  const p = schema.pauschalen;
  const zeitraum = kalenderjahrZeitraum(year); // Kalenderjahr: Arbeitszimmer nur mit EÜR (Einzelunternehmen, GbR)
  const rows = await q
    .select({ id: p.id, amount: p.amount, details: p.details, reversesId: p.reversesId })
    .from(p)
    .where(and(eq(p.art, "arbeitszimmer"), gte(p.date, zeitraum.von), lte(p.date, zeitraum.bis)));
  const aufgehoben = new Set(rows.flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
  const aktiv = rows.filter((r) => !r.reversesId && !aufgehoben.has(r.id));
  if (aktiv.length === 0) return null;
  const monate = [...new Set(aktiv.flatMap((r) => pauschaleMonateAusDetails(r.details)))].sort((a, b) => a - b);
  return { betrag: aktiv.reduce((summe, r) => summe + r.amount, 0), monate };
}

/** Alle Dokumentbuchungen (`sourceType` document) der Belege, ohne Jahresfilter, nach Datum, Anlage und ID */
export async function dokumentBuchungen(ids: readonly string[], q: Db | Tx): Promise<Map<string, Dokumentbuchung[]>> {
  const result = new Map<string, Dokumentbuchung[]>();
  if (ids.length === 0) return result;
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const rows = await q
    .select({
      sourceId: e.sourceId,
      entryId: e.id,
      date: e.date,
      kontenrahmen: e.kontenrahmen,
      account: l.account,
      debit: l.debit,
      credit: l.credit,
      taxCode: l.taxCode,
      kost1: l.kost1,
      kost2: l.kost2,
    })
    .from(l)
    .innerJoin(e, eq(e.id, l.entryId))
    .where(and(eq(e.sourceType, "document"), inArray(e.sourceId, [...ids])))
    .orderBy(e.date, e.createdAt, e.id);
  const jeBuchung = new Map<string, Dokumentbuchung & { sourceId: string }>();
  for (const r of rows) {
    const key = `${r.sourceId}|${r.entryId}`;
    const zeile: Journalzeile = {
      entryId: r.entryId,
      account: r.account,
      debit: r.debit,
      credit: r.credit,
      taxCode: r.taxCode,
      kost1: r.kost1,
      kost2: r.kost2,
    };
    const vorhanden = jeBuchung.get(key);
    if (vorhanden) {
      vorhanden.zeilen.push(zeile);
    } else {
      jeBuchung.set(key, {
        sourceId: r.sourceId,
        entryId: r.entryId,
        date: r.date,
        kontenrahmen: r.kontenrahmen as Kontenrahmen,
        zeilen: [zeile],
      });
    }
  }
  for (const b of jeBuchung.values()) {
    const liste = result.get(b.sourceId) ?? [];
    liste.push({ entryId: b.entryId, date: b.date, kontenrahmen: b.kontenrahmen, zeilen: b.zeilen });
    result.set(b.sourceId, liste);
  }
  return result;
}

/** Die Zeilen der Ereignisbuchungen, je Buchungs-ID */
export async function ereignisZeilen(ids: readonly string[], q: Db | Tx): Promise<Map<string, Journalzeile[]>> {
  const result = new Map<string, Journalzeile[]>();
  if (ids.length === 0) return result;
  const l = schema.journalLines;
  const rows = await q
    .select({
      entryId: l.entryId,
      account: l.account,
      debit: l.debit,
      credit: l.credit,
      taxCode: l.taxCode,
      kost1: l.kost1,
      kost2: l.kost2,
    })
    .from(l)
    .where(inArray(l.entryId, [...ids]));
  for (const r of rows) {
    const liste = result.get(r.entryId) ?? [];
    liste.push({
      entryId: r.entryId,
      account: r.account,
      debit: r.debit,
      credit: r.credit,
      taxCode: r.taxCode,
      kost1: r.kost1,
      kost2: r.kost2,
    });
    result.set(r.entryId, liste);
  }
  return result;
}
