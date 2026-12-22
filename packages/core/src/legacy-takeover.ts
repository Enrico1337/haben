import { datumDeutsch } from "./period.ts";
import { addDays } from "./holidays.ts";
import type { Cents } from "./money.ts";
import type { Rechtsform } from "./rechtsform.ts";
import { gewinnermittlungImJahr, type Gewinnermittlungsbeginn } from "./gewinnermittlung.ts";
import { MONTHS } from "./period.ts";
import { WIRTSCHAFTSJAHR_KALENDERJAHR, wirtschaftsjahr, wirtschaftsjahrBis, wirtschaftsjahrZu, type WirtschaftsjahrEinstellung } from "./wirtschaftsjahr.ts";

/*
 * Übernahme offener Posten aus Lexoffice oder sevDesk zum Stichtag: dem letzten Tag der alten Buchhaltung. Gebucht wird
 * am Tag danach, dem ersten Tag in Haben. Offen ist, was am Stichtag offen war; was danach bezahlt wurde, kommt als Zahlung
 * in Haben an und braucht dort den offenen Posten.
 */

/** Zahlungsarten in Lexoffice, die Geld bewegen; Skonto, Mahnkosten, Kursdifferenz und Forderungsausfall zählen nicht als Entgelt */
export const LEGACY_PAYMENT_TYPES: ReadonlySet<string> = new Set([
  "payment",
  "partPaymentFinancialTransaction",
  "partPaymentCashBox",
  "manualPayment",
  "partPaymentCreditNote",
]);

/**
 * Was den offenen Betrag mindert, ohne Geld zu bewegen. Nach dem Stichtag gehören Skonto und Forderungsausfall in die
 * Bücher von Haben: Die Steuer wird für den Zeitraum berichtigt, in dem das Entgelt sich mindert bzw. uneinbringlich wird
 * (§ 17 Abs. 1 Satz 8, Abs. 2 Nr. 1 UStG); am Stichtag war der Betrag offen.
 */
const SETTLING_TYPES: ReadonlySet<string> = new Set(["cashDiscount", "paymentDifference", "irrecoverableReceivable"]);

/**
 * Minderungen des Entgelts ohne Geldfluss: Skonto und eine sonstige Differenz aus sevDesk (Korrektur „O“, #3629). Die Steuer
 * mindert sich anteilig im Monat der Minderung (§ 17 Abs. 1 UStG).
 */
export const LEGACY_DISCOUNT_TYPES: ReadonlySet<string> = new Set(["cashDiscount", "paymentDifference"]);

/**
 * Was eine Zahlung über oder unter dem Betrag erklärt, ohne das Entgelt zu ändern: Mahngebühr (kein Entgelt, UStAE 1.3
 * Abs. 6) und Kursdifferenz (§ 16 Abs. 6 UStG). Mit Vorzeichen relativ zur Zahlung: negativ, wenn mehr gezahlt wurde.
 */
export const LEGACY_PAYMENT_ADJUSTMENTS: ReadonlySet<string> = new Set(["dunningFee", "exchangeRateDifference"]);

/**
 * Erledigter Betrag ohne Vorzeichen: Zahlungen in ihrer Richtung, Korrekturen mit ihrem Vorzeichen relativ dazu. `mixed`:
 * Zahlung und Rückbuchung in einem Beleg; dann erklären die Einzelzahlungen den Stand nicht sicher.
 */
export function legacySettlement(items: readonly { type: string; amount: Cents }[]): { mixed: boolean; settled: Cents } {
  const money = items.filter((i) => LEGACY_PAYMENT_TYPES.has(i.type) && i.amount !== 0);
  const signs = new Set(money.map((i) => Math.sign(i.amount)));
  const total = money.reduce((s, i) => s + i.amount, 0);
  const direction = Math.sign(total) || Math.sign(items.find((i) => i.amount !== 0)?.amount ?? 1);
  return { mixed: signs.size > 1, settled: items.reduce((s, i) => s + i.amount * direction, 0) + 0 };
}

/** Status ohne Zahlungsdaten, die „offen“ heißen */
const OPEN_STATUS: ReadonlySet<string> = new Set(["open", "overdue", "sepadebit"]);

export interface LegacyOpenVoucher {
  gross: Cents;
  status: string;
  payment: { openAmount: Cents; items: { type: string; date: string; amount: Cents }[] } | null;
}

export interface LegacyOpenAt {
  /** Offen am Stichtag, ohne Vorzeichen */
  open: Cents;
  /** Davon nach dem Stichtag bezahlt: Diese Zahlungen kommen in Haben an */
  paidAfter: Cents;
  /** Warum sich der Stand am Stichtag nicht sicher bestimmen lässt */
  issue: string | null;
}

/**
 * Offener Betrag am Stichtag: heute offen plus alles, was nach dem Stichtag ausgeglichen wurde. Zahlungen am Stichtag
 * selbst zählen noch zur alten Buchhaltung. Ohne Zahlungsdaten zählt der Status wie bisher (offen = der ganze Betrag).
 */
export function legacyOpenAt(voucher: LegacyOpenVoucher, cutoff: string): LegacyOpenAt {
  const gross = Math.abs(voucher.gross);
  if (!voucher.payment) return { open: OPEN_STATUS.has(voucher.status) ? gross : 0, paidAfter: 0, issue: null };
  const openNow = Math.abs(voucher.payment.openAmount);
  const later = voucher.payment.items.filter((i) => !i.date || i.date > cutoff);
  // Richtung aus der Gesamtsumme (oder vor Stichtag bei Ausgleich auf 0): unabhängig von der Sortierung am selben Tag
  const total = voucher.payment.items.reduce((s, i) => s + i.amount, 0);
  const beforeSum = voucher.payment.items.filter((i) => i.date && i.date <= cutoff).reduce((s, i) => s + i.amount, 0);
  const sign = (total !== 0 ? total : beforeSum) < 0 ? -1 : 1;
  const sum = (items: typeof later) => items.reduce((s, i) => s + sign * i.amount, 0);
  // Mahngebühr und Kursschwankung gehören zur Zahlung: angekommen ist nur der Anteil auf die Forderung
  const paidAfter = Math.max(0, sum(later.filter((i) => LEGACY_PAYMENT_TYPES.has(i.type) || LEGACY_PAYMENT_ADJUSTMENTS.has(i.type))));
  const rawOpen = openNow + sum(later);
  const open = Math.max(0, rawOpen);
  const unknown = later.find((i) => i.date && !LEGACY_PAYMENT_TYPES.has(i.type) && !SETTLING_TYPES.has(i.type) && !LEGACY_PAYMENT_ADJUSTMENTS.has(i.type));
  const issue = later.some((i) => !i.date)
    ? "Zahlung ohne Datum"
    : unknown
      ? `nach dem Stichtag ausgeglichen mit „${unknown.type}“`
      : rawOpen < 0 || rawOpen > gross
        ? "Zahlungen passen nicht zum Betrag"
        : null;
  return { open, paidAfter, issue };
}

export interface TakeoverCutoffInput extends Gewinnermittlungsbeginn {
  /** Erste Eröffnung im Journal, die nicht storniert ist: Dort beginnen die Bücher in Haben */
  openingDate: string | null;
  /** Letztes Jahr im archivierten DATEV-Stapel (Wirtschaftsjahr) */
  stapelYear: number | null;
  /** Letztes Belegdatum in Lexoffice bzw. sevDesk */
  lastVoucherDate: string | null;
  /** Buchungstag der ersten Übernahme eines offenen Postens gegen den Saldenvortrag, ohne Stornos */
  firstTakeoverDate: string | null;
  today: string;
  /** Vom Nutzer gewählt; gilt nur, wenn nichts den Stichtag festlegt, und ist vorher mit takeoverCutoffIssue geprüft */
  requested?: string | null;
  /** Wirtschaftsjahr der Firma (#2880); ohne Angabe das Kalenderjahr */
  einstellung?: WirtschaftsjahrEinstellung;
}

export interface TakeoverCutoff {
  /** Letzter Tag der alten Buchhaltung */
  date: string;
  /** Erster Tag in Haben: Datum der Buchung gegen den Saldenvortrag */
  bookingDate: string;
  /** Warum der Stichtag feststeht; null = wählbar */
  fixed: string | null;
}

/** Letzter Tag des Wirtschaftsjahres `year` */
const yearEnd = (year: number, e: WirtschaftsjahrEinstellung) => wirtschaftsjahr(year, e)!.bis;
/** Das Wirtschaftsjahr, zu dem ein Tag gehört */
const jahrVon = (date: string, e: WirtschaftsjahrEinstellung) => wirtschaftsjahrZu(date, e).jahr;

function at(date: string, fixed: string | null): TakeoverCutoff {
  return { date, bookingDate: addDays(date, 1), fixed };
}

/**
 * Im Einzelunternehmen legt die erste Übernahme den Stichtag fest (der Tag vor ihrer Buchung): Alle offenen Posten
 * müssen zum selben Tag kommen. Sonst zählte ein späterer Stichtag einen Posten als bezahlt, dessen Zahlung nach dem
 * ersten Tag in Haben liegt und dort ankommt; er bliebe in Haben ohne offenen Posten. GmbH und UG legen ihn über die
 * Eröffnung bzw. den DATEV-Stapel fest.
 */
function cutoffOfFirstTakeover(input: TakeoverCutoffInput): TakeoverCutoff | null {
  const e = input.einstellung ?? WIRTSCHAFTSJAHR_KALENDERJAHR;
  if (!input.firstTakeoverDate || gewinnermittlungImJahr(input, jahrVon(input.firstTakeoverDate, e)) === "bilanz") return null;
  return at(
    addDays(input.firstTakeoverDate, -1),
    `Die ersten offenen Posten sind zum ${datumDeutsch(input.firstTakeoverDate)} übernommen; alle weiteren kommen zum selben Stichtag, sonst bliebe ein dazwischen bezahlter Posten in Haben offen.`,
  );
}

/**
 * Stichtag der Übernahme. Eine gebuchte Eröffnung legt ihn fest (der Tag davor), im Einzelunternehmen die erste
 * Übernahme eines offenen Postens, bei GmbH und UG der DATEV-Stapel: Dessen Eröffnung steht am ersten Tag nach dem
 * letzten Stapeljahr, und nur so enthält ihr Saldo genau die Posten, die am Stichtag offen waren. Sonst ist er der letzte
 * Tag des letzten Jahres der alten Buchhaltung; reicht die ins laufende Jahr, im Einzelunternehmen der Tag vor heute
 * (Umzug unter dem Jahr), bei GmbH und UG das Ende des Vorjahres, weil ihre Eröffnung immer am ersten Tag eines
 * Wirtschaftsjahres steht. Jahre sind Wirtschaftsjahre (#2880).
 */
export function takeoverCutoff(input: TakeoverCutoffInput): TakeoverCutoff {
  const e = input.einstellung ?? WIRTSCHAFTSJAHR_KALENDERJAHR;
  if (input.openingDate) return at(addDays(input.openingDate, -1), `Die Bücher in Haben beginnen mit der Eröffnung am ${datumDeutsch(input.openingDate)}.`);
  const takenOver = cutoffOfFirstTakeover(input);
  if (takenOver) return takenOver;
  const currentYear = jahrVon(input.today, e);
  const kapg = gewinnermittlungImJahr(input, input.stapelYear !== null ? input.stapelYear + 1 : currentYear) === "bilanz";
  if (kapg && input.stapelYear !== null) {
    const ende = yearEnd(input.stapelYear, e);
    return at(ende, `Die Eröffnung aus dem DATEV-Stapel ${input.stapelYear} steht am ${eroeffnungstag(addDays(ende, 1))}.`);
  }
  if (input.requested) return at(input.requested, null);
  const years = [input.stapelYear, input.lastVoucherDate ? jahrVon(input.lastVoucherDate, e) : null].filter((y) => y !== null);
  const lastYear = years.length > 0 ? Math.max(...years) : currentYear - 1;
  if (lastYear < currentYear) return at(yearEnd(lastYear, e), null);
  return at(kapg ? yearEnd(currentYear - 1, e) : addDays(input.today, -1), null);
}

/** „1.1.2027“ wie bisher für den 1. Januar, sonst das Datum */
const eroeffnungstag = (date: string) => (date.endsWith("-01-01") ? `1.1.${date.slice(0, 4)}` : datumDeutsch(date));

/** Prüft einen gewählten Stichtag; null = in Ordnung */
export function takeoverCutoffIssue(
  date: string,
  rechtsform: Rechtsform,
  today: string,
  firma: Gewinnermittlungsbeginn = { rechtsform },
  einstellung: WirtschaftsjahrEinstellung,
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || addDays(date, 0) !== date) return "Der Stichtag ist kein gültiges Datum.";
  if (date >= today) return "Der Stichtag liegt vor heute: Er ist der letzte Tag der alten Buchhaltung.";
  if (gewinnermittlungImJahr(firma, jahrVon(addDays(date, 1), einstellung)) === "bilanz" && !wirtschaftsjahrBis(date, einstellung)) {
    // Ende und Beginn des Wirtschaftsjahres, etwa „ein 31. Dezember … am 1. Januar“ oder „ein 30. September … am 1. Oktober“
    const ende = addDays(`2001-${String(einstellung.beginnMonat).padStart(2, "0")}-01`, -1);
    const monat = (m: number) => MONTHS[m - 1];
    return `Bei Bilanzierung ist der Stichtag ein ${Number(ende.slice(8, 10))}. ${monat(Number(ende.slice(5, 7)))}: Die Eröffnung in Haben steht immer am 1. ${monat(einstellung.beginnMonat)}.`;
  }
  return null;
}

/**
 * Prüft einen gewählten Stichtag gegen den, den die erste Übernahme festlegt; null = in Ordnung. Anders als bei der
 * Eröffnung, die einen gewählten Stichtag einfach übergeht, wird ein abweichender abgelehnt: Wer ihn wählt, erwartet die
 * Liste zu diesem Tag, und die Übernahme buchte doch zum alten.
 */
export function takeoverCutoffConflict(requested: string, input: TakeoverCutoffInput): string | null {
  if (input.openingDate) return null;
  const takenOver = cutoffOfFirstTakeover(input);
  if (!takenOver || takenOver.date === requested) return null;
  return `Der Stichtag steht seit der ersten Übernahme offener Posten fest auf dem ${datumDeutsch(takenOver.date)}.`;
}
