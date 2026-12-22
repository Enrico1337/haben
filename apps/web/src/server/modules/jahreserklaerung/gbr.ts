import { formatEuro, gewinnanteile, kalenderjahrZeitraum, OHNE_SONDERBETRIEB, privatSeite, sonderergebnisse, type Cents } from "@haben/core";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { gbrPartnerDerBuchung, gleicheTeileFestschreiben, loadCompany } from "../stammdaten/index.ts";
import { type GbrSpecialItem, listGbrSpecialItems } from "./gbr-sonderbetrieb.ts";

/**
 * Einlagen und Entnahmen je Gesellschafter auf allen Privatkonten (privatSeite), mit nachträglichen Zuordnungen
 * (gbrPartnerDerBuchung). Ohne Beteiligtennummer (null) stehen etwa nicht zugeordnete Buchungen aus dem Import,
 * automatisch gebuchte Dauerbelege und Belege und manuelle Buchungen von vor #2540.
 */
async function privateBewegungen(year: number, q: Db | Tx) {
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const gesellschafter = gbrPartnerDerBuchung();
  const reihen = await q
    .select({ number: gesellschafter, kontenrahmen: e.kontenrahmen, konto: l.account, saldo: sql<string>`sum(${l.debit} - ${l.credit})` })
    .from(e)
    .innerJoin(l, eq(e.id, l.entryId))
    .where(and(gte(e.date, kalenderjahrZeitraum(year).von), lt(e.date, kalenderjahrZeitraum(year + 1).von)))
    .groupBy(gesellschafter, e.kontenrahmen, l.account);
  const bewegungen = new Map<number | null, { einlagen: Cents; entnahmen: Cents }>();
  for (const reihe of reihen) {
    const seite = privatSeite(reihe.kontenrahmen, reihe.konto);
    if (!seite) continue;
    const summe = bewegungen.get(reihe.number) ?? { einlagen: 0, entnahmen: 0 };
    if (seite === "einlage") summe.einlagen -= Number(reihe.saldo);
    else summe.entnahmen += Number(reihe.saldo);
    bewegungen.set(reihe.number, summe);
  }
  return bewegungen;
}

/**
 * Anteil am Gesamthandsgewinn nach § 709 Abs. 3 BGB und Sonderbetrieb je Gesellschafter (§ 15 Abs. 1 Satz 1 Nr. 2 EStG, #2541)
 * als Grundlage der Feststellung nach § 180 Abs. 1 Satz 1 Nr. 2 Buchst. a AO. Die Posten im Sonderbetrieb liest es selbst,
 * wenn der Aufrufer sie nicht schon gelesen hat.
 */
export async function gbrReport(year: number, gewinn: Cents, q: Db | Tx = db, posten?: readonly GbrSpecialItem[]) {
  const p = schema.gbrPartners;
  const s = schema.gbrShares;
  const [beteiligte, bewegungen, sonderposten] = await Promise.all([
    q
      .select({ number: p.id, name: p.name, gewicht: s.weight })
      .from(p)
      .leftJoin(s, and(eq(s.partnerNumber, p.id), eq(s.year, year)))
      .orderBy(p.id),
    privateBewegungen(year, q),
    posten ?? listGbrSpecialItems(year, q),
  ]);
  const sonder = sonderergebnisse(sonderposten);
  const gewichte = beteiligte.map(({ gewicht }) => gewicht ?? 0);
  const gewichtSumme = gewichte.reduce((summe, gewicht) => summe + gewicht, 0);
  const ergebnisse = gewichtSumme > 0 ? gewinnanteile(gewinn, gewichte) : [];
  const leer = { einlagen: 0, entnahmen: 0 };
  const rows = beteiligte.map((p, i) => {
    const gewinnanteil = p.gewicht === null ? null : (ergebnisse[i] ?? null);
    const sonderbetrieb = sonder.get(p.number) ?? OHNE_SONDERBETRIEB;
    return {
      ...p,
      gewinnanteil,
      sonderbetrieb,
      /**
       * Anteil an der Gesamthand und Sonderergebnis; null ohne Schlüssel im Jahr (Anteil unbekannt) und ohne Anteil und
       * Sonderbetrieb. Ohne eigenen Anteil in einem Jahr mit Schlüssel ist der Anteil an der Gesamthand 0.
       */
      gewinnGesamt: gewichtSumme === 0 || (gewinnanteil === null && !sonder.has(p.number)) ? null : (gewinnanteil ?? 0) + sonderbetrieb.ergebnis,
      ...(bewegungen.get(p.number) ?? leer),
    };
  });
  return {
    year,
    gewinn,
    gewichtSumme,
    rows,
    ohneZuordnung: bewegungen.get(null) ?? leer,
    /** Summe der Sonderergebnisse, für die Summenzeile der Feststellung */
    sonderergebnis: [...sonder.values()].reduce((summe, e) => summe + e.ergebnis, 0),
  };
}

export type GbrReport = Awaited<ReturnType<typeof gbrReport>> & {
  gewst?: {
    laut: "rechnung" | "bescheid";
    messbetrag: Cents;
    betrag: Cents;
    anteile: { number: number; prozent: number; messbetrag: Cents; gewst: Cents }[];
  };
};

/*
 * Abgegebenes Jahr (#639): Die GbR schließt in Haben kein Jahr ab. Wie die gerechneten Zahlen der EÜR hält deshalb der
 * Vermerk der Anlage EÜR die Feststellung fest (annual_submissions.figures.feststellung, vermerk.ts). Spätere Änderungen
 * an Schlüssel, Gesellschaftern, Einlagen oder Entnahmen sperrt nichts; die Seite nennt die Abweichung, das Jahresarchiv
 * legt den abgegebenen Stand ab.
 */

/**
 * Im Vermerk der Anlage EÜR einer GbR: Schlüssel festschreiben, Feststellung mit dem Gewinn laut Protokoll für figures.
 * Mit weniger als zwei Gesellschaftern gibt es keinen Schlüssel und nichts, was als abgegeben gelten kann; die Seite und
 * das Archiv zeigen dann wie bei Vermerken von vor #639 den heutigen Stand.
 */
export async function feststellungFestschreiben(tx: Tx, year: number, gewinn: Cents): Promise<{ feststellung?: GbrReport }> {
  if ((await loadCompany(tx)).rechtsform !== "gbr") return {};
  await gleicheTeileFestschreiben(tx, year);
  const feststellung = await gbrReport(year, gewinn, tx);
  return feststellung.gewichtSumme > 0 ? { feststellung } : {};
}

/** Die Feststellung, wie sie beim Vermerk der Anlage EÜR stand, oder null */
export async function abgegebeneFeststellung(year: number): Promise<{ filedOn: string; feststellung: GbrReport } | null> {
  const a = schema.annualSubmissions;
  const [vermerk] = await db
    .select({ filedOn: a.filedOn, figures: a.figures })
    .from(a)
    .where(and(eq(a.form, "euer"), eq(a.year, year), eq(a.kind, "vermerk")));
  const feststellung = vermerk?.figures.feststellung as GbrReport | undefined;
  return vermerk?.filedOn && feststellung ? { filedOn: vermerk.filedOn, feststellung } : null;
}

const anteil = (row: GbrReport["rows"][number] | undefined, summe: number) => (row?.gewicht == null ? "–" : `${row.gewicht}/${summe}`);
const euro = (cents: Cents | null | undefined) => (cents == null ? "–" : formatEuro(cents));

type Bewegungen = { einlagen?: Cents; entnahmen?: Cents } | undefined;

/**
 * Geänderte Einlagen und Entnahmen. Ein Vermerk, dessen festgehaltene Feststellung diese Felder nicht trägt, hat dafür
 * keinen Vergleichsstand (`vergleichbar` false); sonst stünde jede Bewegung des Jahres als neu da.
 */
function bewegungenAbweichung(a: Bewegungen, h: Bewegungen, vergleichbar: boolean): string[] {
  if (!vergleichbar) return [];
  return (["einlagen", "entnahmen"] as const).flatMap((art) => {
    const vorher = a?.[art] ?? 0;
    const jetzt = h?.[art] ?? 0;
    return jetzt === vorher ? [] : [`${art === "einlagen" ? "Einlagen" : "Entnahmen"} ${euro(jetzt)} statt ${euro(vorher)}`];
  });
}

/** Spalten des Sonderbetriebs wie in der CSV: je Art einzeln, damit ein Tausch der Art bei gleichem Saldo auffällt */
const SONDER_SPALTEN = [
  ["verguetungen", "Sondervergütungen"],
  ["einnahmen", "Sonderbetriebseinnahmen"],
  ["ausgaben", "Sonderbetriebsausgaben"],
] as const;

/**
 * Anteil, Gewinnanteil, Sonderbetrieb je Art und Name eines Gesellschafters, der abgegeben oder heute einen Anteil oder
 * Sonderbetrieb hat. Ein Vermerk von vor #2541 hält keinen Sonderbetrieb fest und hat dafür keinen Vergleichsstand
 * (`mitSonder` false), wie bei Einlagen und Entnahmen: Bis dahin erfasste man ihn außerhalb von Haben, ein nachgetragener
 * Posten ist keine Änderung des Abgegebenen.
 */
function anteilAbweichung(
  a: GbrReport["rows"][number] | undefined,
  h: GbrReport["rows"][number] | undefined,
  abgegeben: GbrReport,
  heute: GbrReport,
  mitSonder: boolean,
) {
  const sonderVorher = (mitSonder ? a?.sonderbetrieb : undefined) ?? OHNE_SONDERBETRIEB;
  const sonderJetzt = (mitSonder ? h?.sonderbetrieb : undefined) ?? OHNE_SONDERBETRIEB;
  const ohneSonder = SONDER_SPALTEN.every(([key]) => sonderVorher[key] === 0 && sonderJetzt[key] === 0);
  if (a?.gewicht == null && h?.gewicht == null && ohneSonder) return [];
  const teile: string[] = [];
  const gleicherAnteil = a?.gewicht != null && h?.gewicht != null && a.gewicht * heute.gewichtSumme === h.gewicht * abgegeben.gewichtSumme;
  if (!gleicherAnteil && (a?.gewicht != null || h?.gewicht != null))
    teile.push(`Anteil ${anteil(h, heute.gewichtSumme)} statt ${anteil(a, abgegeben.gewichtSumme)}`);
  if ((h?.gewinnanteil ?? null) !== (a?.gewinnanteil ?? null)) teile.push(`Gewinnanteil ${euro(h?.gewinnanteil)} statt ${euro(a?.gewinnanteil)}`);
  for (const [key, label] of SONDER_SPALTEN)
    if (sonderJetzt[key] !== sonderVorher[key]) teile.push(`${label} ${formatEuro(sonderJetzt[key])} statt ${formatEuro(sonderVorher[key])}`);
  if (a && h && a.name !== h.name) teile.push(`Name ${h.name} statt ${a.name}`);
  return teile;
}

/**
 * Je Gesellschafter eine Zeile, wo Anteil, Gewinnanteil, eine Art des Sonderbetriebs, Name, Einlagen oder Entnahmen heute
 * anders sind als abgegeben, dazu die Bewegungen ohne Zuordnung. Eine nach dem Vermerk gebuchte Entnahme im abgegebenen
 * Jahr steht so auf der Seite.
 */
export function feststellungAbweichungen(abgegeben: GbrReport, heute: GbrReport): string[] {
  const vorher = new Map(abgegeben.rows.map((row) => [row.number, row]));
  const jetzt = new Map(heute.rows.map((row) => [row.number, row]));
  const nummern = [...new Set([...vorher.keys(), ...jetzt.keys()])].sort((a, b) => a - b);
  const mitBewegungen = abgegeben.rows.every((row) => typeof row.einlagen === "number" && typeof row.entnahmen === "number");
  const mitSonder = abgegeben.rows.every((row) => row.sonderbetrieb !== undefined);
  const zeilen = nummern.flatMap((nummer) => {
    const a = vorher.get(nummer);
    const h = jetzt.get(nummer);
    const teile = [...anteilAbweichung(a, h, abgegeben, heute, mitSonder), ...bewegungenAbweichung(a, h, mitBewegungen)];
    return teile.length > 0 ? [`${nummer} · ${h?.name ?? a?.name}: ${teile.join(", ")}`] : [];
  });
  const ohne = bewegungenAbweichung(abgegeben.ohneZuordnung, heute.ohneZuordnung, abgegeben.ohneZuordnung !== undefined);
  return ohne.length > 0 ? [...zeilen, `Ohne Zuordnung: ${ohne.join(", ")}`] : zeilen;
}

/** Feststellung für die Seite: heutiger Stand, dazu Tag des Vermerks und Abweichungen vom abgegebenen Stand */
export async function gbrFeststellung(year: number, gewinn: Cents) {
  const sonderposten = await listGbrSpecialItems(year);
  const [report, abgegeben] = await Promise.all([gbrReport(year, gewinn, db, sonderposten), abgegebeneFeststellung(year)]);
  return {
    ...report,
    sonderposten,
    abgegeben: abgegeben ? { filedOn: abgegeben.filedOn } : null,
    abweichungen: abgegeben ? feststellungAbweichungen(abgegeben.feststellung, report) : [],
  };
}
