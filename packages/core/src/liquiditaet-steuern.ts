import { dauerfristActive, sondervorauszahlungTermin, type DauerfristSetting } from "./dauerfrist.ts";
import { gewerbesteuertermine, vorauszahlungstermine } from "./fristen.ts";
import { addDays } from "./holidays.ts";
import { postenAus, type LiquiditaetsPosten } from "./liquiditaet.ts";
import type { Cents } from "./money.ts";
import { dueDate, monthOfDate, monthsBetween, periodKey, periodLabel, periodRange, type VatPeriod } from "./period.ts";
import type { Steuerart } from "./steuerzahlung.ts";
import type { Bundesland } from "./steuernummer.ts";
import { filingPeriodOfMonth, frequencyAt, type VatFrequencySetting } from "./voranmeldungszeitraum.ts";

/*
 * Steuern in der Liquiditätsvorschau (#1381): Termine der Vorauszahlungen, die Umsatzsteuer noch nicht abgegebener
 * Voranmeldungszeiträume und die Sondervorauszahlung. Fällt ein Termin auf ein Wochenende oder einen Feiertag, gilt der
 * nächste Werktag (§ 108 Abs. 3 AO), wie bei den übrigen Fristen (fristen.ts).
 *
 * Überfällige Termine (Entscheidung in #1627): Ein Termin vor heute, der nicht gezahlt ist, bleibt stehen; `imHorizont`
 * rückt ihn auf heute und kennzeichnet ihn. „Nicht gezahlt“ erkennt Haben nur an den Bankumsätzen. Vor dem ersten Umsatz
 * der Konten im Bestand (`bankdatenAb`) fehlt die Zahlung womöglich nur, weil die Auszüge später beginnen, etwa im ersten
 * Jahr mit Haben; ein Termin zählt deshalb nur, wenn er danach liegt, ohne Bankumsätze nie.
 */

/** Ein Termin vor heute zählt als überfällig nur nach dem ersten Bankumsatz der Konten im Bestand */
export const nachBankdatenBeginn = (termin: string, bankdatenAb: string | null): boolean => bankdatenAb !== null && termin > bankdatenAb;

/** Steuerarten mit Vorauszahlungen */
export type VorauszahlungsArt = Extract<Steuerart, "est" | "soli" | "kist" | "kst" | "gewst">;
export const VORAUSZAHLUNGS_ARTEN: readonly VorauszahlungsArt[] = ["est", "soli", "kist", "kst", "gewst"];

/**
 * Termine einer Steuerart zwischen `von` und `bis` (beide einschließlich). Einkommensteuer am 10. März, Juni, September
 * und Dezember (§ 37 Abs. 1 EStG), Solidaritätszuschlag und Kirchensteuer als Zuschlag mit ihr (§ 51a Abs. 1 EStG, § 1
 * Abs. 2 SolZG); Körperschaftsteuer an denselben Tagen (§ 31 Abs. 1 KStG verweist auf das EStG); Gewerbesteuer nach
 * `gewerbesteuertermine`.
 */
export function vorauszahlungsTermineZwischen(art: VorauszahlungsArt, von: string, bis: string, bundesland: Bundesland | null): string[] {
  return jahreZwischen(von, bis)
    .flatMap((year) => (art === "gewst" ? gewerbesteuertermine(year, bundesland) : vorauszahlungstermine(year, bundesland)))
    .filter((t) => t >= von && t <= bis);
}

/** Die Jahre von `von` bis `bis` (Daten JJJJ-MM-TT), beide einschließlich; leer, wenn `bis` davor liegt */
function jahreZwischen(von: string, bis: string): number[] {
  const erstes = Number(von.slice(0, 4));
  return Array.from({ length: Number(bis.slice(0, 4)) - erstes + 1 }, (_, i) => erstes + i);
}

/**
 * Abstand, ab dem ein Termin nach der letzten Zahlung als noch offen gilt. Die Termine liegen drei Monate auseinander; eine
 * Zahlung bis zu 30 Tage vor ihrem Termin deckt ihn noch ab, eine spätere Zahlung steht ohnehin nach ihm.
 */
const DECKT_TERMIN_TAGE = 30;

/**
 * Vorauszahlungen einer Steuerart bis zum Ende des Horizonts, je Termin derselbe Betrag: die letzte zugeordnete Zahlung
 * fortgeschrieben (#1381), bis Haben die Bescheidbeträge kennt. Termine bis 30 Tage nach der letzten Zahlung gelten als
 * bezahlt; spätere vor heute sind überfällig, wenn sie nach dem Beginn der Bankdaten liegen.
 */
export function vorauszahlungsPosten(input: {
  art: VorauszahlungsArt;
  /** Je Termin, positiv */
  betrag: Cents;
  /** Tag der letzten Zahlung, die fortgeschrieben wird */
  letzteZahlung: string;
  heute: string;
  bis: string;
  bundesland: Bundesland | null;
  text: string;
  /** ID der Zahlung im Bankabgleich, für den Link */
  quelleId: string;
  privat: boolean;
  /** Tag des ersten Bankumsatzes der Konten im Bestand; null ohne Umsätze */
  bankdatenAb: string | null;
}): LiquiditaetsPosten[] {
  if (input.betrag <= 0) return [];
  // Daten als Text: der spätere von beiden (Math.max kennt keine Texte)
  const ab = [addDays(input.letzteZahlung, DECKT_TERMIN_TAGE + 1), input.bankdatenAb ?? input.heute].sort()[1]!;
  const termine = vorauszahlungsTermineZwischen(input.art, ab, input.bis, input.bundesland);
  return termine
    .filter((datum) => datum >= input.heute || nachBankdatenBeginn(datum, input.bankdatenAb))
    .map((datum) => ({
      datum,
      betrag: input.betrag,
      richtung: "aus",
      text: input.text,
      quelle: { art: "vorauszahlung", id: input.quelleId },
      sicherheit: "erwartet",
      ...(input.privat ? { privat: true } : {}),
    }));
}

/** Ein noch nicht abgegebener Voranmeldungszeitraum mit Fälligkeit */
export interface UstZeitraum {
  zeitraum: VatPeriod;
  /** Erster Tag und erster Tag danach (ausschließlich) */
  von: string;
  bis: string;
  faellig: string;
}

/**
 * Voranmeldungszeiträume, deren Fälligkeit bis zum Ende des Horizonts liegt und die noch nicht abgegeben sind, ab dem
 * Monat `ab`. Fälligkeit nach `dueDate`, mit Dauerfristverlängerung einen Monat später (§ 46 UStDV); ohne Voranmeldung
 * (Kleinunternehmer, befreit) gibt es keinen Zeitraum.
 */
export function offeneUstZeitraeume(input: {
  ab: VatPeriod;
  bis: string;
  frequencies: readonly VatFrequencySetting[];
  dauerfrist: readonly DauerfristSetting[];
  abgegeben: readonly VatPeriod[];
  bundesland: Bundesland | null;
}): UstZeitraum[] {
  const erledigt = new Set(input.abgegeben.map(periodKey));
  const zeitraeume = new Map<string, UstZeitraum>();
  // Ein Zeitraum ist frühestens einen Monat nach seinem Ende fällig: Monate bis zum Ende des Horizonts genügen
  for (const { year, month } of monthsBetween(input.ab, monthOfDate(input.bis))) {
    const zeitraum = filingPeriodOfMonth({ year, month }, frequencyAt(input.frequencies, { year, month }));
    const key = zeitraum && periodKey(zeitraum);
    if (zeitraum && key && !erledigt.has(key) && !zeitraeume.has(key)) {
      const faellig = dueDate(zeitraum, input.bundesland, dauerfristActive(input.dauerfrist, zeitraum.year));
      const { start, end } = periodRange(zeitraum);
      if (faellig <= input.bis) zeitraeume.set(key, { zeitraum, von: start, bis: end, faellig });
    }
  }
  return [...zeitraeume.values()];
}

/**
 * Geschätzte Zahllast (Ausgang) bzw. Erstattung (Eingang) je Zeitraum: was für den Zeitraum gebucht ist (`gebucht`, Kz 83
 * wie in der Voranmeldung, mit dem Abzug der Sondervorauszahlung) plus die Steuer jedes erwarteten Postens, die im Zeitraum entsteht
 * (`steuer.datum`). So steigt die Zahllast nicht linear, sondern mit den Zahlungen, die die Vorschau schon kennt (#1381).
 */
export function umsatzsteuerPosten(zeitraeume: readonly (UstZeitraum & { gebucht: Cents })[], posten: readonly LiquiditaetsPosten[]): LiquiditaetsPosten[] {
  // Steuer, die in einem schon abgegebenen Zeitraum entstanden ist (bei Soll ein Abschlag nach dem Ende der Leistung), fehlt
  // in dessen Voranmeldung und geht mit dem nächsten offenen Zeitraum ab; nach dem letzten liegt sie hinter dem Horizont
  const offen = [...zeitraeume].sort((a, b) => (a.von < b.von ? -1 : 1));
  const zeitraumVon = (datum: string) => offen.find((z) => datum >= z.von && datum < z.bis) ?? offen.find((z) => z.von > datum);
  return zeitraeume.flatMap((z) => {
    const erwartet = posten.reduce((s, p) => (p.steuer && zeitraumVon(p.steuer.datum) === z ? s + p.steuer.betrag : s), 0);
    // Zahllast geht ab, Erstattung kommt: das Vorzeichen der Steuer umgekehrt
    return postenAus(-(z.gebucht + erwartet), {
      datum: z.faellig,
      text: `Umsatzsteuer ${periodLabel(z.zeitraum)}`,
      quelle: { art: "umsatzsteuer", id: periodKey(z.zeitraum) },
      sicherheit: "geschaetzt",
    });
  });
}

/**
 * Sondervorauszahlung bei Dauerfristverlängerung und monatlicher Abgabe: anzumelden und zu zahlen zum Termin der ersten
 * monatlichen Voranmeldung (`sondervorauszahlungTermin`, meist der 10. Februar). Der für das Jahr angemeldete Betrag ist
 * fest; fehlt er noch, schätzt Haben den des letzten Jahres davor. Angerechnet wird sie in der letzten Voranmeldung des Jahres (Kz 39), deren Fälligkeit nach dem längsten
 * Horizont liegt; für ein Jahr mit angemeldetem Betrag steckt der Abzug schon in `gebucht`. Nach dem Termin bleibt nur
 * eine angemeldete, nicht gezahlte stehen (überfällig, siehe oben); eine geschätzte nicht, denn ob für das Jahr eine
 * Dauerfrist besteht, sagt erst die Anmeldung.
 */
export function sondervorauszahlungsPosten(input: {
  heute: string;
  bis: string;
  frequencies: readonly VatFrequencySetting[];
  dauerfrist: readonly DauerfristSetting[];
  /** Jahre, für die die Sondervorauszahlung schon gezahlt ist */
  gezahlt: ReadonlySet<number>;
  bundesland: Bundesland | null;
  /** Tag des ersten Bankumsatzes der Konten im Bestand; null ohne Umsätze */
  bankdatenAb: string | null;
  /** Gründungsdatum der Firmendaten für `sondervorauszahlungTermin`; null ohne */
  foundedOn: string | null;
}): LiquiditaetsPosten[] {
  const posten: LiquiditaetsPosten[] = [];
  for (const year of jahreZwischen(input.heute, input.bis)) {
    const termin = sondervorauszahlungTermin(input.frequencies, year, input.bundesland, input.foundedOn)?.datum;
    if (!termin || termin > input.bis || input.gezahlt.has(year) || !dauerfristActive(input.dauerfrist, year)) continue;
    const eigene = input.dauerfrist.find((s) => s.year === year && s.sondervorauszahlung !== null);
    if (termin < input.heute && !(eigene && nachBankdatenBeginn(termin, input.bankdatenAb))) continue;
    const vorjahr = input.dauerfrist.filter((s) => s.year < year && s.active && s.sondervorauszahlung !== null).sort((a, b) => b.year - a.year)[0];
    const betrag = eigene?.sondervorauszahlung ?? vorjahr?.sondervorauszahlung ?? 0;
    if (betrag <= 0) continue;
    posten.push({
      datum: termin,
      betrag,
      richtung: "aus",
      text: `Sondervorauszahlung ${year}`,
      quelle: { art: "sondervorauszahlung", id: String(year) },
      sicherheit: eigene ? "fest" : "geschaetzt",
    });
  }
  return posten;
}
