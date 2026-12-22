import {
  betriebeAktiv,
  betriebeGruppe,
  computeUstva,
  currentMonth,
  GRUPPE_OHNE_BETRIEB,
  GRUPPE_OHNE_KOST1,
  JOURNAL_KENNZAHLEN,
  kz83LautProtokollPasst,
  kz83WieGebucht,
  leereJournalKennzahlen,
  periodLabel,
  standardPeriodImJahr,
  type BetriebeGruppe,
  type Cents,
  type JournalKennzahlen,
  type VatPeriod,
} from "@haben/core";
import { db, type Db, type Tx } from "../../db/index.ts";
import { betriebJeKennung, listBetriebe, listCostCenters } from "../kostenstellen/index.ts";
import { invoiceTaxReader } from "../rechnungen/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { computeVatFigures, kennzahlenJeKost1, kz39For, loadFrequencies, returnsForPeriod } from "../umsatzsteuer/index.ts";

/*
 * Umsatzsteuer je Betrieb (#484, Stufe 2a): die Kennzahlen der Voranmeldung eines Monats oder Quartals nach der KOST1 der
 * Journalzeilen, in den Gruppen der Auswertung nach Betrieben (Betriebe, KOST1 ohne Betrieb, Ohne KOST1). Die Gruppen rechnen
 * mit denselben Buchungen und derselben Schleife wie die Voranmeldung (kennzahlenJeKost1). Was die Voranmeldung nicht aus
 * dem Journal nimmt (Privatnutzung von Fahrzeugen, entnommene Anlagen, Umsätze als Kleinunternehmer, Kz 43 und 48 nach
 * dem Leistungstag bei Rechnungen ohne KOST1), ist der Rest: `computeVatFigures` minus die Summe der Gruppen, je Kennzahl. Er steht in
 * „Ohne KOST1“; so ergeben die Gruppen je Kennzahl genau die Voranmeldung, wie gebucht, noch nicht auf volle Euro
 * abgeschnitten. Die Anmeldung selbst bleibt gemeinsam (§ 2 Abs. 1 Satz 2 UStG); Voranmeldung und Erklärung ändert das nicht.
 */

export interface BetriebeUmsatzsteuerGruppe {
  gruppe: BetriebeGruppe;
  name: string;
  isFallback: boolean;
  hinweis: string | null;
  kennzahlen: JournalKennzahlen;
  /** Geschuldete Steuer: Kz 81, 86 mit der Steuer, 47, 85, 89, 93 */
  umsatzsteuer: Cents;
  /** Abziehbare Vorsteuer: Kz 66, 67, 61, 62 */
  vorsteuer: Cents;
  /** Umsatzsteuer minus Vorsteuer, wie gebucht (ohne Abzug einer Sondervorauszahlung) */
  zahllast: Cents;
}

export interface BetriebeUmsatzsteuer {
  period: VatPeriod;
  zeitraum: string;
  versteuerung: "ist" | "soll";
  gruppen: BetriebeUmsatzsteuerGruppe[];
  /** Summe aller Gruppen, die Kennzahlen der Voranmeldung wie gebucht */
  gesamt: Omit<BetriebeUmsatzsteuerGruppe, "gruppe" | "name" | "isFallback" | "hinweis">;
  /** Teil von „Ohne KOST1“, der nicht aus dem Journal kommt; null, wenn es ihn nicht gibt */
  rest: JournalKennzahlen | null;
  kz83: {
    /** Kz 83 der Voranmeldung aus den Kennzahlen in vollen Euro, mit Abzug der Sondervorauszahlung */
    voranmeldung: Cents;
    /** Abschneiden der Bemessungsgrundlagen auf volle Euro: Kz 83 der Voranmeldung ohne Sondervorauszahlung minus die Zahllast */
    rundung: Cents;
    /** Abzug der Sondervorauszahlung (Kz 39) als negativer Betrag, in der letzten Voranmeldung des Jahres */
    sondervorauszahlung: Cents;
    /** Zuletzt gesendete Anmeldung mit einer Kz 83, die weder der Voranmeldung noch der gebuchten Steuer entspricht */
    gesendet: { kz83: Cents; sentAt: string | null } | null;
  };
}

function zeile(kennzahlen: JournalKennzahlen) {
  const umsatzsteuer = kennzahlen.tax81 + kennzahlen.tax86 + kennzahlen.tax89 + kennzahlen.tax93 + kennzahlen.kz47 + kennzahlen.kz85;
  const vorsteuer = kennzahlen.kz66 + kennzahlen.kz67 + kennzahlen.kz61 + kennzahlen.kz62;
  return { kennzahlen, umsatzsteuer, vorsteuer, zahllast: kz83WieGebucht({ ...kennzahlen, kz39: 0 }) };
}

const hatWerte = (k: JournalKennzahlen) => JOURNAL_KENNZAHLEN.some((f) => k[f] !== 0);

/** Die Kennzahlen je KOST1 in den Gruppen der Auswertung: die Betriebe, „KOST1 ohne Betrieb“ und „Ohne KOST1“; dazu die Summe aller Gruppen */
function summenJeGruppe(
  jeKost1: Map<string | null, JournalKennzahlen>,
  kostenstellen: Awaited<ReturnType<typeof listCostCenters>>,
  betriebe: Awaited<ReturnType<typeof listBetriebe>>,
) {
  const kennungen = betriebJeKennung(kostenstellen);
  const summen = new Map<BetriebeGruppe, JournalKennzahlen>(
    [...betriebe.map((b) => b.id), GRUPPE_OHNE_BETRIEB, GRUPPE_OHNE_KOST1].map((g) => [g, leereJournalKennzahlen()]),
  );
  const summeAllerGruppen = leereJournalKennzahlen();
  for (const [kost1, k] of jeKost1) {
    const summe = summen.get(betriebeGruppe(kost1, kennungen))!;
    for (const feld of JOURNAL_KENNZAHLEN) {
      summe[feld] += k[feld];
      summeAllerGruppen[feld] += k[feld];
    }
  }
  return { summen, summeAllerGruppen };
}

/**
 * Die Zahllast je Betrieb mit eigener KOST1 im Zeitraum, nur aus dem Journal je KOST1 (kennzahlenJeKost1) und derselben Gruppierung wie
 * `betriebeUmsatzsteuer`, ohne die Voranmeldung selbst. Für diese Betriebe ist es dieselbe Zahl wie `gruppen[b].zahllast`. Den
 * Rückfall-Betrieb (Rest, „KOST1 ohne Betrieb“, „Ohne KOST1“) liefert nur `betriebeUmsatzsteuer`; der Leser liefert ihn nicht.
 */
export async function zahllastJeBetrieb(q: Db | Tx = db): Promise<(period: VatPeriod) => Promise<Map<string, Cents>>> {
  const taxes = invoiceTaxReader(q);
  const [kostenstellen, betriebe] = await Promise.all([listCostCenters(q), listBetriebe(q)]);
  return async (period) => {
    const jeKost1 = await kennzahlenJeKost1(period, await taxes.modeForYear(period.year), q);
    const { summen } = summenJeGruppe(jeKost1, kostenstellen, betriebe);
    return new Map(betriebe.filter((b) => !b.isFallback).map((b) => [b.id, zeile(summen.get(b.id)!).zahllast]));
  };
}

/** Kennzahlen und Zahllast je Betrieb im Zeitraum; ohne eingeschaltete Betriebe `null` */
export async function betriebeUmsatzsteuer(period: VatPeriod, q: Db | Tx = db): Promise<BetriebeUmsatzsteuer | null> {
  if (!betriebeAktiv(await loadCompany(q))) return null;
  const [figures, kz39, kostenstellen, betriebe, anmeldungen] = await Promise.all([
    computeVatFigures(period, q),
    kz39For(period, q),
    listCostCenters(q),
    listBetriebe(q),
    returnsForPeriod(period, q),
  ]);
  const jeKost1 = await kennzahlenJeKost1(period, figures.versteuerung, q);
  const fallback = betriebe.find((b) => b.isFallback);
  const { summen, summeAllerGruppen } = summenJeGruppe(jeKost1, kostenstellen, betriebe);
  // Der Rest: was die Voranmeldung zum Journal dazurechnet und keine KOST1 trägt. Er gehört zu „Ohne KOST1“.
  const rest = leereJournalKennzahlen();
  for (const feld of JOURNAL_KENNZAHLEN) {
    rest[feld] = figures[feld] - summeAllerGruppen[feld];
    summen.get(GRUPPE_OHNE_KOST1)![feld] += rest[feld];
  }
  const gruppen = [
    ...betriebe.map((b) => ({ gruppe: b.id, name: b.name, isFallback: b.isFallback, hinweis: null as string | null, ...zeile(summen.get(b.id)!) })),
    // Altbestand zeigt der Bericht nur, wenn er im Zeitraum Kennzahlen trägt
    ...(hatWerte(summen.get(GRUPPE_OHNE_BETRIEB)!)
      ? [{ gruppe: GRUPPE_OHNE_BETRIEB, name: "KOST1 ohne Betrieb", isFallback: false, hinweis: null, ...zeile(summen.get(GRUPPE_OHNE_BETRIEB)!) }]
      : []),
    {
      gruppe: GRUPPE_OHNE_KOST1,
      name: "Ohne KOST1",
      isFallback: false,
      hinweis: fallback ? `Gehört zu ${fallback.name}` : null,
      ...zeile(summen.get(GRUPPE_OHNE_KOST1)!),
    },
  ];
  const gesamt = zeile(Object.fromEntries(JOURNAL_KENNZAHLEN.map((f) => [f, figures[f]])) as JournalKennzahlen);
  const ustva = computeUstva({ ...figures, kz39 });
  const gesendet = anmeldungen.filter((r) => r.status === "sent").sort((a, b) => (b.sentAt?.getTime() ?? 0) - (a.sentAt?.getTime() ?? 0))[0];
  // Wie der Vermerk der Abgabe: Kz 83 laut Anmeldung gilt, wenn sie der Voranmeldung oder (bei berechneter) der gebuchten Steuer entspricht
  const abweichend = gesendet && !kz83LautProtokollPasst({ source: gesendet.source, kz83: ustva.kz83 }, gesendet.kz83, kz83WieGebucht({ ...figures, kz39 }));
  return {
    period,
    zeitraum: periodLabel(period),
    versteuerung: figures.versteuerung,
    gruppen,
    gesamt,
    rest: hatWerte(rest) ? rest : null,
    kz83: {
      voranmeldung: ustva.kz83,
      rundung: ustva.kz83 + kz39 - gesamt.zahllast,
      sondervorauszahlung: 0 - kz39,
      gesendet: abweichend ? { kz83: gesendet.kz83, sentAt: gesendet.sentAt?.toISOString() ?? null } : null,
    },
  };
}

/** Der Zeitraum der Ansicht ohne Angabe: der zuletzt abgelaufene der Firma, bei vierteljährlicher Abgabe das Quartal */
export async function betriebeUstStandardzeitraum(year: number, heute: VatPeriod = currentMonth(), q: Db | Tx = db): Promise<VatPeriod> {
  return standardPeriodImJahr(await loadFrequencies(q), year, heute);
}
