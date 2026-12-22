import {
  isKapitalgesellschaft,
  kalenderjahr,
  nachzahlungPosten,
  parseBescheiddatum,
  type Cents,
  type LiquiditaetsPosten,
  type NachzahlungJahr,
  type NachzahlungsArt,
} from "@haben/core";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { ustAbschluss } from "../jahreserklaerung/index.ts";
import { kapgSteuernJahr } from "../koerperschaft/index.ts";
import type { Kontext } from "./kontext.ts";

/*
 * Nachzahlung oder Erstattung der beiden letzten abgeschlossenen Jahre (#2538, Termine im Kern: liquiditaet-nachzahlung.ts):
 * Abschlusszahlung der Umsatzsteuer-Jahreserklärung für alle, die sie abgeben, bei GmbH und UG dazu Körperschaftsteuer mit
 * Soli und Gewerbesteuer aus der Steuerberechnung des Abschlusses (kapgSteuernJahr). Abgezogen wird, was im Bankabgleich
 * mit Steuerart und Bezugsjahr zugeordnet ist (Vorauszahlungen, Teilzahlungen, einbehaltene Kapitalertragsteuer); die Vorauszahlungen der Vorschau
 * betreffen nur das laufende Jahr. Solange eine Voranmeldung des Jahres fehlt, steht ihre Steuer als laufende Umsatzsteuer
 * in der Vorschau (umsatzsteuer.ts) und die Abschlusszahlung noch nicht.
 */

/** Jahre, deren Nachzahlung die Vorschau zeigt: die beiden letzten vor dem laufenden */
const JAHRE = 2;

/** Im Bankabgleich für Steuerart und Jahr gezahlt, Erstattungen abgezogen; nicht aufgehoben, nur der Teil „Steuer“ */
async function gezahlt(jahre: number[]): Promise<Map<string, Cents>> {
  const rows = await db.execute<{ art: string; jahr: number; gezahlt: number }>(sql`
    select a.tax_type as art, a.tax_year as jahr, -sum(a.amount) as gezahlt
    from allocations a
    where a.kind = 'steuer' and a.tax_item = 'steuer' and a.reverses_id is null
      and not exists (select 1 from allocations r where r.reverses_id = a.id)
      and a.tax_type in ('ust', 'kst', 'soli', 'kapest', 'kapestSoli', 'gewst') and a.tax_year in (${sql.join(
        jahre.map((j) => sql`${j}`),
        sql`, `,
      )})
    group by a.tax_type, a.tax_year`);
  return new Map([...rows].map((r) => [`${r.art}-${r.jahr}`, Number(r.gezahlt)]));
}

/** Tag des Eingangs je Erklärung: die letzte erfolgreiche Übermittlung oder der Vermerk „außerhalb von Haben abgegeben“ */
async function abgaben(jahre: number[]): Promise<Map<string, string>> {
  const rows = await db.execute<{ form: string; jahr: number; tag: string }>(sql`
    select form, year as jahr, max(coalesce(filed_on, (created_at at time zone 'Europe/Berlin')::date))::text as tag
    from annual_submissions
    where ok and kind in ('send', 'vermerk') and form in ('ust', 'kst', 'gewst') and year in (${sql.join(
      jahre.map((j) => sql`${j}`),
      sql`, `,
    )})
    group by form, year`);
  return new Map([...rows].map((r) => [`${r.form}-${r.jahr}`, r.tag]));
}

/** Datum des letzten Körperschaftsteuerbescheids je Jahr aus dem ELSTER-Postfach */
async function bescheide(jahre: number[]): Promise<Map<number, string>> {
  const rows = await db.execute<{ jahr: string; datum: string }>(sql`
    select veranlagungszeitraum as jahr, bescheiddatum as datum from postfach_documents
    where datenart = 'DivaBescheidKSt' and not test and veranlagungszeitraum in (${sql.join(
      jahre.map((j) => sql`${String(j)}`),
      sql`, `,
    )})`);
  const ergebnis = new Map<number, string>();
  for (const r of rows) {
    const datum = parseBescheiddatum(r.datum);
    const jahr = Number(r.jahr);
    if (datum && datum > (ergebnis.get(jahr) ?? "")) ergebnis.set(jahr, datum);
  }
  return ergebnis;
}

/** Jahre mit Buchungen: Ohne fehlende Angaben zur Steuerberechnung gibt es dann einen Hinweis */
async function jahreMitBuchungen(jahre: number[]): Promise<Set<number>> {
  const rows = await db.execute<{ jahr: number }>(sql`
    select distinct haben_wirtschaftsjahr(date) as jahr from journal_entries
    where haben_wirtschaftsjahr(date) in (${sql.join(
      jahre.map((j) => sql`${j}`),
      sql`, `,
    )})`);
  return new Set([...rows].map((r) => Number(r.jahr)));
}

export async function nachzahlungenPosten(k: Kontext): Promise<{ posten: LiquiditaetsPosten[]; hinweise: string[] }> {
  const jahre = Array.from({ length: JAHRE }, (_, i) => kalenderjahr(k.heute) - JAHRE + i);
  const kapg = isKapitalgesellschaft(k.rechtsform);
  const [bezahlt, abgegeben, bescheid, gebucht] = await Promise.all([
    gezahlt(jahre),
    abgaben(jahre),
    bescheide(jahre),
    kapg ? jahreMitBuchungen(jahre) : new Set<number>(),
  ]);
  const jahr = (art: NachzahlungsArt, j: number, steuer: Cents, gezahltArten: string[]): NachzahlungJahr => ({
    art,
    jahr: j,
    steuer,
    gezahlt: gezahltArten.reduce((s, a) => s + (bezahlt.get(`${a}-${j}`) ?? 0), 0),
    abgabe: abgegeben.get(`${art}-${j}`) ?? null,
    bescheid: bescheid.get(j) ?? null,
  });
  const regeln = { heute: k.heute, bundesland: k.bundesland, bankdatenAb: k.bankdatenAb };
  const posten: LiquiditaetsPosten[] = [];
  const hinweise: string[] = [];
  // Nacheinander: Erklärung und Steuerberechnung lesen je das ganze Journal des Jahres
  for (const j of jahre) {
    const ust = await ustAbschluss(j);
    if (ust && ust.fehlendeMonate === 0) posten.push(...nachzahlungPosten(jahr("ust", j, ust.abschluss, ["ust"]), regeln));
    if (!kapg) continue;
    const steuern = (await kapgSteuernJahr(j))?.steuern;
    if (steuern) {
      // Von der Bank einbehaltene Kapitalertragsteuer mit Soli wird angerechnet (§ 31 Abs. 1 KStG mit § 36 Abs. 2 Nr. 2 EStG)
      posten.push(...nachzahlungPosten(jahr("kst", j, steuern.kst + steuern.soli, ["kst", "soli", "kapest", "kapestSoli"]), regeln));
      posten.push(...nachzahlungPosten(jahr("gewst", j, steuern.gewst, ["gewst"]), regeln));
    } else if (gebucht.has(j)) {
      hinweise.push(`Körperschaft- und Gewerbesteuer ${j} fehlen in der Vorschau, weil Hebesatz und Verlustvorträge im Abschluss ${j} fehlen.`);
    }
  }
  return { posten, hinweise };
}
