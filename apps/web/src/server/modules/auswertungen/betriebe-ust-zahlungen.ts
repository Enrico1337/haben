import {
  betriebeAktiv,
  filingPeriodsOfYear,
  kalenderjahr,
  GRUPPE_OHNE_BETRIEB,
  GRUPPE_OHNE_KOST1,
  nachReihenfolge,
  periodLabel,
  ustZahlungAnteile,
  ustZeilenJeBetrieb,
  vorjahresAnteil,
  type Cents,
  type UstZahlungEreignis,
  type VatPeriod,
} from "@haben/core";
import { euerUstZeilen } from "@haben/elster";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { listBetriebe } from "../kostenstellen/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { loadFrequencies, returnsForPeriod, ustvaPosten } from "../umsatzsteuer/index.ts";
import { betriebeUmsatzsteuer, zahllastJeBetrieb } from "./betriebe-umsatzsteuer.ts";
import { anteileZumEinfrieren, eingefroreneAnteile, type FesteAnteile } from "./betriebe-ust-einfrieren.ts";
import { euerVerschiebung } from "./euer-jahreswechsel.ts";
import { euerForYear } from "./reports.ts";

/*
 * Zahlungen ans Finanzamt je Betrieb (#484, Stufe 2b), für die Zeilen „gezahlt“ und „erstattet“ der Anlage EÜR je Betrieb. Haben bucht
 * keine KOST1 an diese Zahlungen und teilt sie beim Lesen: nach der Zahllast je Betrieb, wie sie heute im Journal steht
 * (betriebeUmsatzsteuer), mit der Formel aus @haben/core (ust-zahlung-betriebe.ts). Journal, Voranmeldung, gemeinsame EÜR und
 * DATEV-Export bleiben unverändert. Die Aufteilung ist eine Vorgabe von Haben, mit der Steuerberatung abzustimmen. Die Zahlungen,
 * die in einer abgegebenen Anlage EÜR zählen, teilt Haben nicht neu: Die Abgabe hat ihre Anteile festgehalten, und sie gelten
 * statt der Formel (betriebe-ust-einfrieren.ts). Spätere Buchungen gleichen die nächste Zahlung desselben Kontos aus, die noch nicht fest ist, sonst den Abschluss.
 *
 * Ein Konto ist der Zeitraum einer Voranmeldung (a), die Sondervorauszahlung eines Jahres (b) oder der Abschluss eines Jahres (c). Das
 * Jahr in der EÜR bestimmt der Buchungstag im Journal mit der Verschiebung der Vorauszahlungen im Januar (euerVerschiebung). Zahlungen
 * ohne Konto (ohne Bezug und ohne genauen Treffer) trägt der Rückfall-Betrieb ganz, solange keine Abgabe sie festhält. Was keine Zuordnung erklärt (übernommene Buchungen), trägt er
 * als Rest gegen die gemeinsame EÜR.
 * Stufe 3 liest die Zeilen der erstatteten und gezahlten Umsatzsteuer (euerUstZeilen) je Betrieb von hier, nicht aus den
 * Kostenanteilen. Die Zeilen der Zinsen (57) und Zuschläge (61) brauchen je Betrieb dieselbe Aufteilung, weil der Aufteilungssatz
 * der Anleitung direkt nach ihnen steht (Vordruck 2026).
 */

export interface UstZahlungZeile {
  id: string;
  datum: string;
  /** „USt 03/2026“, „Sondervorauszahlung 2026“, „Abschluss 2025“; null ohne Konto (Zahlung ohne Bezug ohne Treffer) */
  konto: string | null;
  /** Die Zahlung ans Finanzamt (positiv) bzw. Erstattung (negativ), ganz */
  betrag: Cents;
  /** Der Anteil des Betriebs daran */
  anteil: Cents;
  /** Der Anteil steht fest, wie ihn die abgegebene Anlage EÜR festhält (betriebe-ust-einfrieren.ts) */
  eingefroren: boolean;
}

export interface BetriebeUstZahlungenBetrieb {
  gruppe: string;
  name: string;
  isFallback: boolean;
  /** Zahllast des Jahres wie gebucht (Summe der Voranmeldungszeiträume), ohne Abzug einer Sondervorauszahlung */
  zahllast: Cents;
  gezahlt: Cents;
  erstattet: Cents;
  zahlungen: UstZahlungZeile[];
  /** Was in der Zeile des Rückfall-Betriebs über die Zahlungen hinaus mitzählt (Buchungen ohne Zuordnung, Abweichung gegen die gemeinsame EÜR); gezahlt positiv, sonst erstattet; bei den anderen 0 */
  rest: Cents;
}

export interface BetriebeUstZahlungen {
  year: number;
  /** Zeilen der Anlage EÜR im Vordruck des Jahres */
  zeilen: { erstattet: number; gezahlt: number };
  betriebe: BetriebeUstZahlungenBetrieb[];
  /** Gezahlte minus erstattete Umsatzsteuer der gemeinsamen EÜR: die Summe aller Betriebe */
  saldo: Cents;
}

interface Zahlung {
  id: string;
  createdAt: string;
  aufhebt: string | null;
  z: Cents;
  datum: string;
  /** Die festen Anteile aus einer abgegebenen Anlage EÜR */
  fest?: Map<string, Cents>;
  /** Kontoart und Jahr, bei (a) mit dem Zeitraum; null ohne Konto */
  konto: { art: "a" | "b" | "c"; jahr: number; monat: number } | null;
}

/** Alle Zuordnungen ans Finanzamt mit Buchungstag im Journal; Aufhebungen mit dem Konto ihres Originals */
async function zahlungen(q: Db | Tx): Promise<Zahlung[]> {
  const a = schema.allocations;
  const v = schema.vatReturns;
  const e = schema.journalEntries;
  const rows = await q
    .select({
      id: a.id,
      createdAt: a.createdAt,
      reversesId: a.reversesId,
      amount: a.amount,
      kind: a.kind,
      vatReturnId: a.vatReturnId,
      jahr: v.year,
      monat: v.month,
      taxYear: a.taxYear,
      datum: e.date,
    })
    .from(a)
    .innerJoin(e, and(eq(e.sourceType, "allocation"), eq(e.sourceId, a.id)))
    .leftJoin(v, eq(v.id, a.vatReturnId))
    .where(
      or(
        inArray(a.kind, ["ustVorauszahlung", "sondervorauszahlung"]),
        and(eq(a.kind, "steuer"), eq(a.taxType, "ust"), eq(a.taxItem, "steuer"), sql`${a.taxYear} is not null`),
      ),
    );
  // Zahlung ohne Bezug, die einen Posten genau trifft, gehört zu dessen Zeitraum (vatPostenStand)
  const ohneBezug = new Map((await ustvaPosten(q)).posten.flatMap((p) => p.zahlungen.filter((z) => z.ohneBezug).map((z) => [z.id, p] as const)));
  const konto = (r: (typeof rows)[number]): Zahlung["konto"] => {
    if (r.kind === "sondervorauszahlung") return { art: "b", jahr: kalenderjahr(r.datum), monat: 0 };
    if (r.kind === "steuer") return { art: "c", jahr: r.taxYear!, monat: 0 };
    const posten = ohneBezug.get(r.id);
    if (r.jahr !== null && r.monat !== null) return { art: "a", jahr: r.jahr, monat: r.monat };
    return posten ? { art: "a", jahr: posten.year, monat: posten.month } : null;
  };
  const originale = new Map(rows.filter((r) => !r.reversesId).map((r) => [r.id, konto(r)]));
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    aufhebt: r.reversesId,
    z: -r.amount,
    datum: r.datum,
    konto: r.reversesId ? (originale.get(r.reversesId) ?? null) : konto(r),
  }));
}

/**
 * Das Journal und die Zeiträume eines Rechenlaufs: die Zahllast je Betrieb und Zeitraum rechnet Haben einmal. Für das angezeigte Jahr
 * braucht die Anzeige den ganzen Bericht (betriebeUmsatzsteuer, auch für den Rückfall-Betrieb); jeder andere Zeitraum liest nur die
 * Zahllast der Betriebe mit eigener KOST1 aus dem Journal (zahllastJeBetrieb), denn Ziel und Anteile des Vorjahres brauchen nur sie.
 */
function zahllastCache(q: Db | Tx, rueckfall: string, angezeigt: number, billig: (period: VatPeriod) => Promise<Map<string, Cents>>) {
  const bekannt = new Map<string, Promise<Map<string, Cents>>>();
  return (period: VatPeriod): Promise<Map<string, Cents>> => {
    const schluessel = `${period.year}-${period.month}`;
    if (!bekannt.has(schluessel)) {
      bekannt.set(
        schluessel,
        period.year !== angezeigt
          ? billig(period)
          : betriebeUmsatzsteuer(period, q).then((bericht) => {
              const je = new Map<string, Cents>();
              // „KOST1 ohne Betrieb“ und „Ohne KOST1“ gehören zum Rückfall-Betrieb
              for (const g of bericht?.gruppen ?? []) {
                const betrieb = g.gruppe === GRUPPE_OHNE_BETRIEB || g.gruppe === GRUPPE_OHNE_KOST1 ? rueckfall : g.gruppe;
                je.set(betrieb, (je.get(betrieb) ?? 0) + g.zahllast);
              }
              return je;
            }),
      );
    }
    return bekannt.get(schluessel)!;
  };
}

/** Die Ereignisse eines Kontos in der Reihenfolge der Anteile; `soll` und `ziel` je nach den bis dahin kumulierten Zahlungen */
function ereignisse(liste: Zahlung[], soll: (kumuliert: Cents) => Cents, ziel: (soll: Cents) => Map<string, Cents>): UstZahlungEreignis[] {
  const sortiert = nachReihenfolge(liste);
  return sortiert.map((z, i) => {
    const s = soll(sortiert.slice(0, i + 1).reduce((summe, x) => summe + x.z, 0));
    return { id: z.id, createdAt: z.createdAt, aufhebt: z.aufhebt, z: z.z, soll: s, ziel: ziel(s), ...(z.fest && { fest: z.fest }) };
  });
}

type Anteile = Map<string, Map<string, Cents>>;

/** Was die Konten eines Jahres brauchen: Zahllast je Betrieb und Zeitraum (einmal gerechnet) und die abgegebenen Voranmeldungen */
interface Rechner {
  rueckfall: string;
  ohneRueckfall: string[];
  zeitraeume: (jahr: number) => VatPeriod[];
  zahllast: (period: VatPeriod) => Promise<Map<string, Cents>>;
  /** Summe der Zahllast je Betrieb über die Zeiträume eines Jahres */
  jahresZahllast: (jahr: number) => Promise<Map<string, Cents>>;
  /** Die zuletzt abgegebene Voranmeldung des Zeitraums (bei Berichtigungen die berichtigte) */
  anmeldung: (period: VatPeriod) => Promise<{ kz83: Cents; kz39: Cents } | undefined>;
}

async function rechner(q: Db | Tx, rueckfall: string, ohneRueckfall: string[], angezeigt: number): Promise<Rechner> {
  const zahllast = zahllastCache(q, rueckfall, angezeigt, await zahllastJeBetrieb(q));
  const frequenzen = await loadFrequencies(q);
  const anmeldungen = new Map<string, Promise<{ kz83: Cents; kz39: Cents } | undefined>>();
  const zeitraeume = (jahr: number) => filingPeriodsOfYear(frequenzen, jahr);
  return {
    rueckfall,
    ohneRueckfall,
    zeitraeume,
    zahllast,
    jahresZahllast: async (jahr) => {
      const summe = new Map<string, Cents>();
      for (const period of zeitraeume(jahr)) for (const [b, z] of await zahllast(period)) summe.set(b, (summe.get(b) ?? 0) + z);
      return summe;
    },
    anmeldung: (period) => {
      const schluessel = `${period.year}-${period.month}`;
      if (!anmeldungen.has(schluessel)) {
        anmeldungen.set(
          schluessel,
          returnsForPeriod(period, q).then(
            (liste) => liste.filter((r) => r.status === "sent").sort((a, b) => (b.sentAt?.getTime() ?? 0) - (a.sentAt?.getTime() ?? 0))[0],
          ),
        );
      }
      return anmeldungen.get(schluessel)!;
    },
  };
}

/** Anteile aller Zahlungen der Konten des Jahres: erst Zeiträume (a) und Sondervorauszahlung (b), dann der Abschluss (c) */
async function anteileDesJahres(r: Rechner, alle: Zahlung[], jahr: number): Promise<Anteile> {
  const anteile: Anteile = new Map();
  const speichern = (e: UstZahlungEreignis[]) => {
    for (const [id, a] of ustZahlungAnteile(e, r.rueckfall)) anteile.set(id, a);
  };
  const dieses = alle.filter((z) => z.konto?.jahr === jahr);
  const art = (a: "a" | "b" | "c") => dieses.filter((z) => z.konto!.art === a);
  const letzter = r.zeitraeume(jahr).at(-1)?.month;
  const anrechnung = letzter === undefined ? 0 : ((await r.anmeldung({ year: jahr, month: letzter }))?.kz39 ?? 0);
  // Anteile des Vorjahres: Zahllast je Betrieb gegenüber der Grundlage der Sondervorauszahlung (Kz 83 und Kz 39 der Anmeldungen)
  const vorjahr =
    art("b").length > 0 || anrechnung !== 0
      ? {
          zahllast: await r.jahresZahllast(jahr - 1),
          grundlage: (await Promise.all(r.zeitraeume(jahr - 1).map(r.anmeldung))).reduce((s, m) => s + (m?.kz83 ?? 0) + (m?.kz39 ?? 0), 0),
        }
      : null;
  const anteil = (b: string, betrag: Cents) => (vorjahr ? vorjahresAnteil(vorjahr.zahllast.get(b) ?? 0, vorjahr.grundlage, betrag) : 0);
  for (const monat of new Set(art("a").map((z) => z.konto!.monat))) {
    const period = { year: jahr, month: monat };
    const z = await r.zahllast(period);
    const abzug = monat === letzter ? anrechnung : 0;
    const ziel = new Map(r.ohneRueckfall.map((b) => [b, (z.get(b) ?? 0) - anteil(b, abzug)]));
    const soll = (await r.anmeldung(period))?.kz83 ?? 0;
    speichern(
      ereignisse(
        art("a").filter((x) => x.konto!.monat === monat),
        () => soll,
        () => ziel,
      ),
    );
  }
  speichern(
    ereignisse(
      art("b"),
      (k) => k,
      (soll) => new Map(r.ohneRueckfall.map((b) => [b, anteil(b, soll)])),
    ),
  );
  if (art("c").length > 0) {
    const eigene = await r.jahresZahllast(jahr);
    const schon = (b: string) => [...art("a"), ...art("b")].reduce((s, z) => s + (anteile.get(z.id)?.get(b) ?? 0), 0);
    // Eigene Zahllast des Jahres minus alles, was dem Betrieb aus den Zeiträumen und der Sondervorauszahlung schon zugeordnet ist
    const ziel = new Map(r.ohneRueckfall.map((b) => [b, (eigene.get(b) ?? 0) - schon(b)]));
    speichern(
      ereignisse(
        art("c"),
        (k) => k,
        () => ziel,
      ),
    );
  }
  return anteile;
}

const kontoName = (z: Zahlung) =>
  !z.konto
    ? null
    : z.konto.art === "a"
      ? periodLabel({ year: z.konto.jahr, month: z.konto.monat })
      : `${z.konto.art === "b" ? "Sondervorauszahlung" : "Abschluss"} ${z.konto.jahr}`;

export async function betriebeUstZahlungen(year: number, q: Db | Tx = db): Promise<BetriebeUstZahlungen | null> {
  if (!betriebeAktiv(await loadCompany(q))) return null;
  const betriebe = await listBetriebe(q);
  const rueckfall = betriebe.find((b) => b.isFallback)?.id;
  if (!rueckfall) return null;
  const r = await rechner(
    q,
    rueckfall,
    betriebe.filter((b) => !b.isFallback).map((b) => b.id),
    year,
  );
  const fest = await eingefroreneAnteile(q);
  const alle = (await zahlungen(q)).map((z) => ({ ...z, ...(fest.has(z.id) && { fest: fest.get(z.id) }) }));
  const { herein, hinaus } = await euerVerschiebung(year, q);
  const imJahr = alle.filter((z) => herein.has(z.id) || (kalenderjahr(z.datum) === year && !hinaus.has(z.id)));
  const anteile: Anteile = new Map();
  for (const jahr of new Set(imJahr.flatMap((z) => (z.konto ? [z.konto.jahr] : [])))) {
    for (const [id, a] of await anteileDesJahres(r, alle, jahr)) anteile.set(id, a);
  }
  // Ohne Konto trägt der Rückfall-Betrieb die ganze Zahlung; eine feste Aufteilung gilt auch hier, denn ob eine Zahlung ein Konto hat,
  // hängt am heutigen Stand der Posten. Auch eine Aufhebung im Folgejahr findet so den Anteil ihres Originals
  const ohneKonto = ereignisse(
    alle.filter((z) => !anteile.has(z.id)),
    () => 0,
    () => new Map(),
  );
  for (const [id, a] of ustZahlungAnteile(ohneKonto, rueckfall)) anteile.set(id, a);

  const zeilen = ustZeilenJeBetrieb(imJahr, anteile);
  const euer = await euerForYear(year, q);
  const euerBetrag = (key: string) => [...euer.einnahmen, ...euer.ausgaben].find((l) => l.key === key)?.amount ?? 0;
  const saldo = euerBetrag("gezahlteUst") - euerBetrag("erstatteteUst");
  const rest = saldo - imJahr.reduce((s, z) => s + z.z, 0);
  const eigene = await r.jahresZahllast(year);
  return {
    year,
    zeilen: euerUstZeilen(year),
    saldo,
    betriebe: betriebe.map((b) => {
      const zeile = zeilen.get(b.id) ?? { gezahlt: 0, erstattet: 0 };
      const mitRest = b.isFallback ? { gezahlt: zeile.gezahlt + Math.max(rest, 0), erstattet: zeile.erstattet + Math.max(-rest, 0) } : zeile;
      return {
        gruppe: b.id,
        name: b.name,
        isFallback: b.isFallback,
        zahllast: eigene.get(b.id) ?? 0,
        ...mitRest,
        rest: b.isFallback ? rest : 0,
        zahlungen: imJahr
          .flatMap((z) => {
            const betrag = anteile.get(z.id)?.get(b.id) ?? 0;
            return betrag === 0 ? [] : [{ id: z.id, datum: z.datum, konto: kontoName(z), betrag: z.z, anteil: betrag, eingefroren: fest.has(z.id) }];
          })
          .sort((x, y) => x.datum.localeCompare(y.datum) || x.id.localeCompare(y.id)),
      };
    }),
  };
}

/** Die Anteile der Zahlungen, die in der Anlage EÜR `year` zählen, zum Festhalten mit ihrer Abgabe; null ohne eingeschaltete Betriebe */
export async function ustZahlungenZumEinfrieren(year: number, q: Db | Tx = db): Promise<FesteAnteile | null> {
  const zahlungen = await betriebeUstZahlungen(year, q);
  return zahlungen && anteileZumEinfrieren(zahlungen);
}
