import type { Cents } from "@haben/core";
import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { angekuendigterAbschlagSql, inVorlageSql, keinBelegSql, vorlagegrundlageSql } from "../../db/vorlagegrundlage.ts";
import {
  ABLEGEN_GRUND,
  ablegenRuecknehmbar,
  AUSGANGSRECHNUNG_GRUND,
  belegZustand,
  GUTSCHRIFT_GRUND,
  VORLAGE_BUCHEN_TEXT,
  VORLAGE_HINWEIS,
  VORLAGE_NEU_AUSLESEN_TEXT,
  type BelegZustand,
} from "../../../lib/belegliste.ts";
import { decimalToCentsGerundet } from "./betrag-lesen.ts";
import { keinBelegSql as keinBelegFlagSql } from "./kein-beleg.ts";
import { hatGespeichertePositionen } from "./positionen.ts";

export {
  angekuendigterAbschlagSql,
  angekuendigterAbschlagText,
  inVorlageRaw,
  inVorlageSql,
  inVorlageText,
  keinBelegSql,
  keinBelegText,
  vorlagegrundlageSql,
  vorlagegrundlageText,
} from "../../db/vorlagegrundlage.ts";

export { ABLEGEN_GRUND, ablegenRuecknehmbar, AUSGANGSRECHNUNG_GRUND, GUTSCHRIFT_GRUND, VORLAGE_BUCHEN_TEXT, VORLAGE_HINWEIS, VORLAGE_NEU_AUSLESEN_TEXT };

/** „In Vorlage übernommen“ für einen Beleg, für die Detailseite (Muster belegErkennung); auch ein Vertrag („Kein Beleg?“)](#3298) */
export async function inVorlageLautKi(id: string, q: Db | Tx = db): Promise<boolean> {
  const [row] = await q
    .select({ inVorlage: inVorlageSql(schema.documents) })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return row?.inVorlage ?? false;
}

/**
 * Hinweis „angekündigter Abschlag“, die abgeleitete Übernahme und das Rohflag „keinBeleg“ in einer Abfrage, für die
 * Detailseite (#3298, #3386). Das Flag zählt auch bei wartender, laufender oder gescheiterter Neuauslesung, wie
 * `inVorlage`: Die bisherige Auslesung steht noch am Beleg, und eine „Kein Beleg?“-Vorlagegrundlage bleibt gesperrt.
 */
export async function vorlageHinweiseLautKi(id: string, q: Db | Tx = db): Promise<{ inVorlage: boolean; angekuendigterAbschlag: boolean; keinBeleg: boolean }> {
  const [row] = await q
    .select({
      inVorlage: inVorlageSql(schema.documents),
      angekuendigterAbschlag: angekuendigterAbschlagSql(schema.documents),
      keinBeleg: keinBelegFlagSql(schema.documents, true),
    })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return {
    inVorlage: row?.inVorlage ?? false,
    angekuendigterAbschlag: row?.angekuendigterAbschlag ?? false,
    keinBeleg: row?.keinBeleg ?? false,
  };
}

/** Der wirksame Zustand eines Belegs; `abgelegt` geht vor `in_vorlage` (#3298) */
export function zustandVon(doc: { status: "neu" | "gebucht" | "wartend"; abgelegtAm?: Date | string | null }, inVorlage: boolean): BelegZustand {
  const abgelegtAm = doc.abgelegtAm ? (doc.abgelegtAm instanceof Date ? doc.abgelegtAm.toISOString() : doc.abgelegtAm) : null;
  return belegZustand({ status: doc.status, abgelegtAm, inVorlage });
}

/** Wirksamer Zustand, Hinweis, Dauerbelege und Abschlagzeilen für die Beleg-Detailseite (#3298) */
export async function detailVorlage(
  id: string,
  doc: { status: "neu" | "gebucht" | "wartend"; abgelegtAm: Date | null },
  extraction: Record<string, unknown> | null,
) {
  const { inVorlage, angekuendigterAbschlag, keinBeleg } = await vorlageHinweiseLautKi(id);
  return {
    inVorlage,
    angekuendigterAbschlag,
    // Für den Hinweis an einer „Kein Beleg?“-Vorlagegrundlage, die Vorlagegrundlage bleibt und gesperrt ist (#3386)
    keinBelegInVorlage: inVorlage && keinBeleg,
    zustand: zustandVon(doc, inVorlage),
    vorlagen: await vorlagenZumBeleg(id),
    abschlag: await abschlagZeilen(id, extraction),
  };
}

/** Dauerbelege, deren Datei dieselbe ist wie die dieses Belegs; mehrere möglich (#3298) */
export async function vorlagenZumBeleg(id: string, q: Db | Tx = db): Promise<{ id: string; name: string }[]> {
  const [doc] = await q.select({ sha256: schema.documents.sha256 }).from(schema.documents).where(eq(schema.documents.id, id));
  if (!doc) return [];
  return vorlagenZumSha(doc.sha256, q);
}

/** Dauerbelege zu einer Datei (SHA-256), nach Namen sortiert */
export async function vorlagenZumSha(sha256: string, q: Db | Tx = db): Promise<{ id: string; name: string }[]> {
  return q
    .select({ id: schema.recurringDocuments.id, name: schema.recurringDocuments.name })
    .from(schema.recurringDocuments)
    .where(eq(schema.recurringDocuments.sha256, sha256))
    .orderBy(asc(schema.recurringDocuments.name), asc(schema.recurringDocuments.id));
}

/**
 * Sichtcheck vor dem Sperren (#3386): offene Originale, die durch einen Dauerbeleg mit dieser Datei NEU „In Vorlage
 * übernommen“ würden. Gefragt wird nur, wenn noch keine Vorlage mit derselben Datei besteht (sonst sind die Originale
 * längst in Vorlage) und das Original offen ist: `status = 'neu'`, an keinem Termin, nicht abgelegt, mit dem Hinweis
 * „angekündigter Abschlag“ oder „Kein Beleg?“ — auch wenn die Neuauslesung wartet, läuft oder gescheitert ist
 * (`auchLaufend`, also auch `'fehler'`), denn die bisherige Auslesung steht noch am Beleg.
 */
export async function offeneOriginaleZurSha(sha256: string, q: Db | Tx = db): Promise<{ id: string; name: string }[]> {
  const rows = await q
    .select({ id: schema.documents.id, supplierName: schema.documents.supplierName, filename: schema.documents.filename })
    .from(schema.documents)
    .where(
      and(
        eq(schema.documents.status, "neu"),
        isNull(schema.documents.recurringDocumentId),
        isNull(schema.documents.abgelegtAm),
        eq(schema.documents.sha256, sha256),
        or(angekuendigterAbschlagSql(schema.documents, true), keinBelegSql(schema.documents, true)),
        sql`not exists (select 1 from recurring_documents vorlage where vorlage.sha256 = ${schema.documents.sha256})`,
      ),
    )
    .orderBy(asc(schema.documents.documentDate), asc(schema.documents.id));
  return rows.map((row) => ({ id: row.id, name: row.supplierName || row.filename }));
}

/** Prüft im Transaktionskontext, ob der Beleg abgelegt oder in Vorlage übernommen ist */
export async function vorlagegrundlageInTx(tx: Tx, id: string): Promise<boolean> {
  const [row] = await tx
    .select({ treffer: vorlagegrundlageSql(schema.documents) })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return row?.treffer ?? false;
}

/** Vorlagegrundlage (abgelegt oder in Vorlage übernommen) für einen Beleg, für den Wächter vor dem Neuauslesen (#3386) */
export async function vorlagegrundlageLautKi(id: string, q: Db | Tx = db): Promise<boolean> {
  const [row] = await q
    .select({ treffer: vorlagegrundlageSql(schema.documents) })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return row?.treffer ?? false;
}

/** Eine Zeile der KI-Auslesung, die „Abschlag laut Schreiben“ als Aufschluesselung zeigt (#3298) */
export interface AbschlagZeile {
  beschreibung: string;
  /** Steuersatz in Basispunkten */
  satz: number;
  /** Netto in Cent */
  netto: Cents;
}

/**
 * Die Zeilen für „Abschlag laut Schreiben“ (#3298, #3386): die **gespeicherten** Positionen des Belegs, dieselbe Quelle
 * wie die Positionsliste. Die rohe KI-Auslesung gilt nur für Altbestand ohne gespeicherte Positionen — eine Korrektur
 * von Hand steht in `document_splits` und nicht in der Auslesung, sonst bliebe die Anzeige samt Klammer auf dem
 * falschen Stand (#3386).
 */
export async function abschlagZeilen(id: string, extraction: Record<string, unknown> | null, q: Db | Tx = db): Promise<AbschlagZeile[]> {
  if (await hatGespeichertePositionen(id, q)) return abschlagZeilenAusSplits(id, q);
  return abschlagZeilenAus(extraction);
}

/**
 * Die Hauptzeilen der gespeicherten Positionen (`parent_id is null`) für „Abschlag laut Schreiben“ (#3386, #3479). Eine
 * leere Beschreibung bleibt stehen: `document_splits.description` hat `""` als Vorgabe und die Anzeige braucht nur Netto
 * und Satz. Unterzeilen (Privatanteil als „davon privat“, nach Fläche oder Prozentsatz) gehören zur Position und zählen
 * mit: jede Wurzel trägt das Netto ihrer Kindzeilen, Satz und Beschreibung bleiben die der Wurzel. Eine Entnahme ohne
 * Verweis ist eine eigene Position und bleibt eine Zeile für sich.
 */
export async function abschlagZeilenAusSplits(id: string, q: Db | Tx = db): Promise<AbschlagZeile[]> {
  const zeilen = await q
    .select({
      id: schema.documentSplits.id,
      parentId: schema.documentSplits.parentId,
      beschreibung: schema.documentSplits.description,
      satz: schema.documentSplits.taxRate,
      netto: schema.documentSplits.net,
    })
    .from(schema.documentSplits)
    .where(eq(schema.documentSplits.documentId, id))
    .orderBy(asc(schema.documentSplits.position));
  const kinder = new Map<string, number>();
  for (const zeile of zeilen) {
    if (zeile.parentId === null) continue;
    kinder.set(zeile.parentId, (kinder.get(zeile.parentId) ?? 0) + zeile.netto);
  }
  return zeilen
    .filter((zeile) => zeile.parentId === null)
    .map((zeile) => ({
      beschreibung: zeile.beschreibung.trim().slice(0, 200),
      satz: zeile.satz,
      netto: zeile.netto + (kinder.get(zeile.id) ?? 0),
    }));
}

/**
 * Die Belegzeilen aus `documents.extraction.positionen` (rohe KI-Antwort, Beschreibung/Steuersatz/Netto als Text) fuer
 * „Abschlag laut Schreiben“ (#3298), nur noch fuer Altbestand ohne gespeicherte Positionen (#3386); unlesbare oder
 * fehlende Zeilen fallen weg.
 */
export function abschlagZeilenAus(extraction: Record<string, unknown> | null): AbschlagZeile[] {
  const roh = extraction?.positionen;
  if (!Array.isArray(roh)) return [];
  const zeilen: AbschlagZeile[] = [];
  for (const eintrag of roh) {
    if (!eintrag || typeof eintrag !== "object") continue;
    const e = eintrag as Record<string, unknown>;
    const beschreibung = typeof e.beschreibung === "string" ? e.beschreibung.trim().slice(0, 200) : "";
    const satzRoh = typeof e.steuersatz === "string" ? Number(e.steuersatz) : Number.NaN;
    const netto = typeof e.netto === "string" ? decimalToCentsGerundet(e.netto) : null;
    if (!beschreibung || !Number.isFinite(satzRoh) || !netto) continue;
    zeilen.push({ beschreibung, satz: Math.round(satzRoh * 100), netto: netto.cents });
  }
  return zeilen;
}
