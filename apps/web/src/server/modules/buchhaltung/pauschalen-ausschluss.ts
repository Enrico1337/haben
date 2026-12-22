import { type Cents, type PauschaleArt, betriebeAktiv, pauschaleMonateAusDetails, kalenderjahrZeitraum } from "@haben/core";
import { and, gte, lt, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { betriebJeKennung, listBetriebe, listCostCenters } from "../kostenstellen/index.ts";
import { loadCompany } from "../stammdaten/index.ts";

export interface PauschaleZeile {
  // id und reversesId braucht nur die Storno-Auflösung; die reine Rechnung kommt ohne sie aus.
  id?: string;
  art: PauschaleArt;
  date: string;
  amount: Cents;
  details: Record<string, string | number | boolean | number[]>;
  reversesId?: string | null;
  /** Betrieb der Pauschale (#484), wenn Betriebe eingeschaltet sind: der Betrieb ihrer KOST1, sonst der Rückfall-Betrieb */
  betrieb?: string | null;
}

/** Tagespauschale im Jahr, die mit dem Arbeitszimmer zusammenfällt, und die Monate dazu */
export interface TagespauschaleAusschluss {
  betrag: Cents;
  monate: number[];
}

/**
 * Die Tagespauschale, die im Jahr mit dem Arbeitszimmer zusammenfällt. Nr. 6c Satz 3 sagt „soweit“: Wer den
 * Mittelpunkt nur einen Teil des Jahres hat, verliert die Tagespauschale nur für diese Monate. Ohne Arbeitszimmer
 * gibt es nichts auszuschließen.
 *
 * Mit `betrieb` (#484) zählt nur die Tagespauschale dieses Betriebs. Das Arbeitszimmer gilt für alle Betriebe: Die Jahrespauschale ist
 * personenbezogen (BMF-Schreiben vom 15.8.2023, Rn. 1 und 20), und Nr. 6c Satz 3 schließt die Tagespauschale für die Zeiträume aus,
 * für die sie abgezogen wird (Rn. 39), nicht nur für eine Tätigkeit; die Jahrespauschale eines Betriebs schließt also die
 * Tagespauschale jedes Betriebs in diesen Monaten aus.
 *
 * Die Rechnung steht ohne Datenbank da, damit sie ohne Postgres geprüft werden kann.
 */
export function tagespauschaleAusschlussAus(rows: readonly PauschaleZeile[], betrieb?: string): TagespauschaleAusschluss {
  // Ein Storno ist eine eigene Zeile mit reversesId (reversePauschale). Die aufgehobene Buchung zählt damit so
  // wenig wie ihre Gegenzeile; sonst bliebe ein aufgehobenes Arbeitszimmer im Ausschluss stehen.
  const aufgehoben = new Set(rows.flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
  const aktiv = rows.filter((r) => !r.reversesId && !(r.id !== undefined && aufgehoben.has(r.id)));
  const mittelpunkt = new Set(aktiv.filter((r) => r.art === "arbeitszimmer").flatMap((r) => pauschaleMonateAusDetails(r.details)));
  const betragImMonat = aktiv
    .filter((r) => r.art === "homeoffice" && (betrieb === undefined || r.betrieb === betrieb))
    .reduce((summen, r) => {
      const monat = Number(r.date.slice(5, 7));
      return summen.set(monat, (summen.get(monat) ?? 0) + r.amount);
    }, new Map<number, Cents>());
  // Nur die Monate, die wirklich zusammenfallen: Ein Arbeitszimmer-Monat ohne Tagespauschale nimmt nichts heraus
  // und gehört deshalb nicht in die Liste, die der Hinweis nennt.
  const betroffen = [...betragImMonat].filter(([monat, betrag]) => betrag > 0 && mittelpunkt.has(monat)).sort(([a], [b]) => a - b);
  return { betrag: betroffen.reduce((summe, [, betrag]) => summe + betrag, 0), monate: betroffen.map(([monat]) => monat) };
}

/**
 * Die Pauschalen des Jahres; mit `betrieb` (und eingeschalteten Betrieben) trägt jede Zeile den Betrieb ihrer KOST1 (die steht an der
 * Aufwandszeile der Buchung), sonst den Rückfall-Betrieb. `jeBetrieb` sagt, ob nach Betrieben gerechnet wird.
 */
async function pauschalenDesJahres(year: number, q: Db | Tx, betrieb: string | undefined) {
  const kost1 = sql<
    string | null
  >`(select l.kost1 from journal_lines l where l.entry_id = ${schema.pauschalen.journalEntryId} and l.kost1 is not null limit 1)`;
  const rows = await q
    .select({
      id: schema.pauschalen.id,
      art: schema.pauschalen.art,
      date: schema.pauschalen.date,
      amount: schema.pauschalen.amount,
      details: schema.pauschalen.details,
      reversesId: schema.pauschalen.reversesId,
      kost1,
    })
    .from(schema.pauschalen)
    .where(and(gte(schema.pauschalen.date, kalenderjahrZeitraum(year).von), lt(schema.pauschalen.date, kalenderjahrZeitraum(year + 1).von)));
  if (betrieb === undefined || !betriebeAktiv(await loadCompany(q))) return { rows: rows.map((r) => ({ ...r, betrieb: undefined })), jeBetrieb: false };
  const rueckfall = (await listBetriebe(q)).find((b) => b.isFallback)?.id;
  const kennungen = betriebJeKennung(await listCostCenters(q));
  return { rows: rows.map((r) => ({ ...r, betrieb: (r.kost1 && kennungen.get(r.kost1)) || rueckfall })), jeBetrieb: true };
}

/**
 * Liest die Pauschalen des Jahres und rechnet den Ausschluss; mit `betrieb` (#484) nur für die Tagespauschale dieses Betriebs, ohne
 * eingeschaltete Betriebe für alle
 */
export async function tagespauschaleAusschluss(year: number, q: Db | Tx = db, betrieb?: string): Promise<TagespauschaleAusschluss> {
  const { rows, jeBetrieb } = await pauschalenDesJahres(year, q, betrieb);
  return tagespauschaleAusschlussAus(rows, jeBetrieb ? betrieb : undefined);
}

/** Betrag der gebuchten Jahrespauschale eines Jahres nach Storno (0, wenn keine gebucht ist); mit `betrieb` (#484) nur die dieses Betriebs */
export async function jahrespauschaleBetrag(year: number, q: Db | Tx = db, betrieb?: string): Promise<Cents> {
  const { rows, jeBetrieb } = await pauschalenDesJahres(year, q, betrieb);
  const aufgehoben = new Set(rows.flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
  const gilt = (r: (typeof rows)[number]) => !jeBetrieb || r.betrieb === betrieb;
  return rows.filter((r) => r.art === "arbeitszimmer" && !r.reversesId && !aufgehoben.has(r.id) && gilt(r)).reduce((sum, r) => sum + r.amount, 0);
}
