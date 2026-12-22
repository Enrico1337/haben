// Eindeutige Zahlungseingänge zu Ausgangsrechnungen ohne Klick zuordnen, je Bankkonto einschaltbar

import { eindeutigeRechnungszahlung, suggestMatches } from "@haben/core";
import { INTERNAL_PROVIDERS } from "@haben/import";
import { and, eq, isNull, notInArray, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { formatDate } from "../../../lib/format.ts";
import { db, schema } from "../../db/index.ts";
import { periodReported } from "../buchhaltung/index.ts";
import { ownAccounts } from "./accounts.ts";
import { AUTO_ZUORDNUNG_ACTOR } from "./auto-zuordnung-kennzeichen.ts";

import { bestaetigeVorschlaege, type NurWenn } from "./bestaetigen.ts";
import { openItems } from "./offene-posten.ts";
import { listenGrenze, listTransactions, UMSATZ_LISTENLIMIT } from "./transaction-list.ts";
import { mitHinweisen } from "./umsatzauswahl.ts";

export { AUTO_ZUORDNUNG_ACTOR };

/**
 * Die IDs als ein Array-Parameter statt als Liste: Alle offenen Eingänge können mehr sein, als der Treiber Parameter je
 * Abfrage nimmt (65 533), wie in rechnungen/zahlungsstand.ts
 */
const unter = (spalte: AnyPgColumn, ids: readonly string[]): SQL => sql`${spalte} = any(${sql.param([...ids])}::uuid[])`;

/**
 * Die Prüfung der Automatik am frisch berechneten Vorschlag: Bestätigbar wie von Hand (`bestaetigungFuer`) ist die
 * Voraussetzung; dazu muss der Eingang ganz offen sein und genau eine Rechnung treffen (`eindeutigeRechnungszahlung`).
 * `waehrungen` nennt die Währung je Umsatz; die Liste der Umsätze führt sie nicht, und sie ändert sich nie.
 */
const eindeutigIn =
  (waehrungen: ReadonlyMap<string, string>): NurWenn =>
  (zeile, items) => {
    const vorschlag = zeile?.bestaetigung;
    if (!zeile || !vorschlag || !("input" in vorschlag) || vorschlag.input.kind !== "invoice") return false;
    if (zeile.amount <= 0 || zeile.open !== zeile.amount) return false;
    const currency = waehrungen.get(zeile.id);
    if (!currency) return false;
    const treffer = eindeutigeRechnungszahlung({ ...zeile, currency }, suggestMatches(zeile, items, items.length));
    return treffer?.item.id === vorschlag.input.invoiceId;
  };

/** Währung je Umsatz */
async function waehrungenVon(ids: readonly string[]): Promise<Map<string, string>> {
  const t = schema.bankTransactions;
  const rows = await db.select({ id: t.id, currency: t.currency }).from(t).where(unter(t.id, ids));
  return new Map(rows.map((row) => [row.id, row.currency]));
}

/**
 * Konten mit eingeschalteter Automatik; ausgeschlossene Konten haben keinen Abgleich. Ein stillgelegtes Konto nimmt noch
 * den letzten Auszug an, seine Eingänge ordnet aber nur noch eine Person zu: Der letzte Tag liegt nie in der Zukunft
 * (konto-stilllegen.ts), die Automatik endet also mit dem Stilllegen.
 */
async function kontenMitAutomatik(): Promise<string[]> {
  const t = schema.bankAccounts;
  const rows = await db
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.autoAllocationEnabled, true), isNull(t.excludedAt), isNull(t.closedOn)));
  return rows.map((row) => row.id);
}

/**
 * Welche dieser Umsätze aus einer externen Quelle der REST-API kamen (externe-quellen.ts). Das Recht `bank:importieren`
 * liefert nur und bucht nichts; bucht die Automatik solche Umsätze, setzte jedes Token mit Nummer und Betrag einer Rechnung
 * sie auf bezahlt. Dazu zählt ein Umsatz, den eine Person nach einem Konflikt als weiteren übernommen hat
 * (import-konflikt.ts): Die Klärung legt ihn an, bestätigt aber keine Zuordnung. Die eigenen Abrufe von Haben
 * (`INTERNAL_PROVIDERS`) zählen nicht dazu. Eine Quelle liefert nur auf ihr eigenes Konto, das Konto steckt also im Umsatz.
 */
async function ausExternerQuelle(umsatzIds: readonly string[]): Promise<Set<string>> {
  const m = schema.importMovements;
  const q = schema.importSources;
  const r = schema.importResolutions;
  const extern = notInArray(q.provider, [...INTERNAL_PROVIDERS]);
  const [geliefert, uebernommen] = await Promise.all([
    db
      .selectDistinct({ id: m.transactionId })
      .from(m)
      .innerJoin(q, eq(q.id, m.sourceId))
      .where(and(unter(m.transactionId, umsatzIds), extern)),
    db
      .selectDistinct({ id: r.transactionId })
      .from(r)
      .innerJoin(schema.importConflicts, eq(schema.importConflicts.id, r.conflictId))
      .innerJoin(m, eq(m.id, schema.importConflicts.movementId))
      .innerJoin(q, eq(q.id, m.sourceId))
      .where(and(unter(r.transactionId, umsatzIds), extern)),
  ]);
  return new Set([...geliefert, ...uebernommen].flatMap((row) => (row.id ? [row.id] : [])));
}

/**
 * Alle offenen Eingänge dieser Konten aus der Umsatzliste, die je Abfrage höchstens eine Seite liefert: die erste Seite,
 * und steht sie an der Grenze, die übrigen Seiten nach der Zahl der Treffer.
 */
async function alleOffenenEingaenge(kontoIds: readonly string[]) {
  const suche = { text: "", richtung: "zugang" } as const;
  const erste = await listTransactions(kontoIds, "offen", suche, undefined, 0);
  const treffer = (await listenGrenze(kontoIds, "offen", suche, erste.length))?.treffer ?? 0;
  const weitere = Array.from({ length: Math.max(0, Math.ceil(treffer / UMSATZ_LISTENLIMIT) - 1) }, (_, i) => (i + 1) * UMSATZ_LISTENLIMIT);
  const seiten = await Promise.all(weitere.map((offset) => listTransactions(kontoIds, "offen", suche, undefined, offset)));
  return [erste, ...seiten].flat();
}

/**
 * Offene Eingänge dieser Konten, die nie zugeordnet waren und nicht über die REST-API kamen. Wer eine Zuordnung aufhebt,
 * hat entschieden: Die Automatik bucht denselben Umsatz nicht wieder.
 */
async function offeneEingaenge(kontoIds: readonly string[]) {
  const umsaetze = await alleOffenenEingaenge(kontoIds);
  if (umsaetze.length === 0) return [];
  // Nur die Zuordnungen und Lieferungen dieser Umsätze, nicht aller je gebuchten der Konten
  const ids = umsaetze.map((umsatz) => umsatz.id);
  const [beruehrt, extern] = await Promise.all([
    db.selectDistinct({ id: schema.allocations.transactionId }).from(schema.allocations).where(unter(schema.allocations.transactionId, ids)),
    ausExternerQuelle(ids),
  ]);
  const schonZugeordnet = new Set(beruehrt.map((row) => row.id));
  return umsaetze.filter((umsatz) => !schonZugeordnet.has(umsatz.id) && !extern.has(umsatz.id));
}

/** Ob der Umsatz eine Zuordnung hat, etwa aus einem gleichzeitigen Lauf (Import und stündlicher Lauf) oder von Hand */
async function zugeordnet(transactionId: string): Promise<boolean> {
  const [zeile] = await db.select({ id: schema.allocations.id }).from(schema.allocations).where(eq(schema.allocations.transactionId, transactionId)).limit(1);
  return zeile !== undefined;
}

/** Was die Automatik zu einem Umsatz meldet, statt zu buchen */
interface Meldung {
  umsatzId: string;
  text: string;
}

/**
 * Die zuletzt gemeldete Meldung je Umsatz im stündlichen Lauf. Ein Eingang, der sich nie buchen lässt, soll die
 * Überwachung nicht jede Stunde neu warnen lassen (docs/installation-ueberwachung.md: ein Fehler zählt einmal, dann
 * wartet der Job, wie der Kontoabruf). Neu gemeldet wird, wenn sich die Meldung ändert oder der Umsatz zwischendurch
 * ohne Meldung war; nach einem Neustart einmal. Versucht wird es trotzdem jede Stunde.
 */
const gemeldet = new Map<string, string>();

/**
 * Bucht auf den Konten mit eingeschalteter Automatik jeden eindeutigen Zahlungseingang auf seine Rechnung, über
 * `bestaetigeVorschlaege`, also mit denselben Prüfungen, Sperren und derselben Buchung wie „Bestätigen“ in der Liste.
 * Jeder Umsatz in seiner eigenen Transaktion: Scheitert einer, bleiben die anderen gebucht, und zwei Eingänge zur selben
 * Rechnung buchen nur den ersten, weil der zweite danach keinen Vorschlag mehr hat. Ohne eingeschaltetes Konto kostet
 * der Lauf eine Abfrage.
 */
async function zuordnen(): Promise<{ gebucht: number; meldungen: Meldung[] }> {
  const kontoIds = await kontenMitAutomatik();
  if (kontoIds.length === 0) return { gebucht: 0, meldungen: [] };
  const umsaetze = await offeneEingaenge(kontoIds);
  if (umsaetze.length === 0) return { gebucht: 0, meldungen: [] };
  // Vorauswahl mit einem Stand für alle; gebucht wird je Umsatz am neu berechneten Vorschlag
  const [items, own, waehrungen] = await Promise.all([openItems(), ownAccounts(), waehrungenVon(umsaetze.map((umsatz) => umsatz.id))]);
  const eindeutig = eindeutigIn(waehrungen);
  const kandidaten = (await mitHinweisen(umsaetze, items, own, own)).filter((zeile) => eindeutig(zeile, items));
  const gebucht: number[] = [];
  const meldungen: Meldung[] = [];
  for (const { id, bookingDate, counterpartyName } of kandidaten) {
    // Von Hand bucht Haben auch in einen gemeldeten Monat, und der Abgleich im Journal verlangt danach eine berichtigte
    // Meldung; ohne Klick sähe das niemand. Ein abgeschlossenes Jahr ließe die Buchung ohnehin scheitern
    if (await periodReported(db, bookingDate)) {
      const umsatz = `${counterpartyName || "ohne Gegenpartei"} vom ${formatDate(bookingDate)}`;
      meldungen.push({
        umsatzId: id,
        text: `Automatische Zuordnung: Der Umsatz ${umsatz} bleibt ein Vorschlag, sein Zeitraum ist schon gemeldet (Voranmeldung, Jahreserklärung oder abgeschlossenes Jahr). Ordne ihn von Hand zu, wenn er dorthin gehört.`,
      });
      continue;
    }
    try {
      gebucht.push(await bestaetigeVorschlaege(AUTO_ZUORDNUNG_ACTOR, [id], { nur: eindeutig, buchung: { ibanAmKontakt: false } }));
    } catch (error) {
      // Hat ein anderer Lauf oder eine Person den Umsatz inzwischen zugeordnet, ist nichts schiefgegangen
      if (await zugeordnet(id)) continue;
      meldungen.push({ umsatzId: id, text: `Automatische Zuordnung: ${error instanceof Error ? error.message : "Unbekannter Fehler"}` });
    }
  }
  return { gebucht: gebucht.reduce((summe, anzahl) => summe + anzahl, 0), meldungen };
}

/**
 * Ein Lauf der Automatik mit seinen Meldungen. `einmalMelden` (stündlicher Lauf, scheduler.ts) lässt Meldungen weg, die
 * schon im vorigen Lauf zum selben Umsatz kamen; nach einem Import stehen alle im Log.
 */
export async function automatischZuordnen({ einmalMelden = false }: { einmalMelden?: boolean } = {}): Promise<{
  gebucht: number;
  fehler: string[];
}> {
  const { gebucht, meldungen } = await zuordnen();
  if (!einmalMelden) return { gebucht, fehler: meldungen.map((m) => m.text) };
  const neu = meldungen.filter((m) => gemeldet.get(m.umsatzId) !== m.text);
  gemeldet.clear();
  for (const m of meldungen) gemeldet.set(m.umsatzId, m.text);
  return { gebucht, fehler: neu.map((m) => m.text) };
}

/**
 * Nach einem Import oder Abruf: Der Import ist dann schon gespeichert, ein Fehler der Automatik darf ihn nicht scheitern
 * lassen. Er steht im Log, und der stündliche Lauf (scheduler.ts) versucht es erneut.
 */
export async function zuordnenNachImport(lauf: typeof automatischZuordnen = automatischZuordnen): Promise<void> {
  try {
    const { gebucht, fehler } = await lauf();
    if (gebucht > 0) console.log(`Automatische Zuordnung: ${gebucht} Zahlungseingänge zugeordnet`);
    for (const meldung of fehler) console.warn(meldung);
  } catch (error) {
    console.error("Automatische Zuordnung", error);
  }
}
