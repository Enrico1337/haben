import { type Cents, isValidIban } from "@haben/core";
import { StatementParseError } from "./errors.ts";
import type { ParsedStatement, ParsedTransaction } from "./types.ts";
import { minMaxDate, normalizeIban } from "./text.ts";

export function requireAmount(value: Cents | null, raw: string, where: string): Cents {
  if (value === null) throw new StatementParseError(`Ungültiger Betrag „${raw}“ (${where}).`);
  return value;
}

/**
 * Kontostand aus dem Dateikopf: gilt als Endsaldo, wenn er nicht vor der letzten Buchung liegt
 * und nicht nach dem Ende des Zeitraums; der Anfangssaldo ergibt sich dann aus den Umsätzen.
 * `counted` nennt die Umsätze, die zum Saldo zählen, falls es nicht alle des Auszugs sind.
 */
export function applyStatedBalance(
  statement: ParsedStatement,
  stated: { date: string; amount: Cents } | undefined,
  counted: ParsedTransaction[] = statement.transactions,
): void {
  if (!stated) return;
  statement.statedBalance = stated;
  const lastBooking = minMaxDate(counted.map((t) => t.bookingDate)).to;
  const afterPeriod = statement.periodTo !== undefined && stated.date > statement.periodTo;
  if ((lastBooking !== undefined && stated.date < lastBooking) || afterPeriod) {
    statement.warnings.push(`Der Kontostand vom ${stated.date} passt nicht zum Zeitraum der Umsätze; Salden werden nicht übernommen.`);
    return;
  }
  const sum = counted.reduce((acc, t) => acc + t.amount, 0);
  statement.closingBalance = stated.amount;
  statement.openingBalance = stated.amount - sum;
  // Ohne Zeitraum (neues DKB-Format) gilt der Endsaldo am Stichtag, nicht am letzten Buchungstag
  statement.periodTo ??= stated.date;
}

/** Zeitraum aus den Buchungstagen ergänzen, Währung prüfen. */
export function finish(statement: ParsedStatement): ParsedStatement {
  const { from, to } = minMaxDate(statement.transactions.map((t) => t.bookingDate));
  statement.periodFrom ??= from;
  statement.periodTo ??= to;
  const foreign = new Set([statement.currency, ...statement.transactions.map((t) => t.currency)].filter((c) => c !== "EUR"));
  if (foreign.size > 0) {
    statement.warnings.push(`Fremdwährung in der Datei: ${[...foreign].join(", ")}. Haben bucht nur in Euro.`);
  }
  return statement;
}

/** Die eine eigene IBAN einer Datei; nennt sie Umsätze mehrerer Konten, lehnt Haben sie ab. */
export function accountIbanOf(ibans: (string | undefined)[]): string | undefined {
  const distinct = new Set(ibans.filter((iban): iban is string => iban !== undefined));
  if (distinct.size > 1) throw new StatementParseError("Die CSV-Datei enthält Umsätze mehrerer Konten. Bitte je Konto eine Datei hochladen.");
  return [...distinct][0];
}

export function pendingWarning(count: number): string[] {
  if (count === 0) return [];
  return [count === 1 ? "1 vorgemerkter Umsatz wurde übersprungen." : `${count} vorgemerkte Umsätze wurden übersprungen.`];
}

export function optional(value: string): string | undefined {
  return value === "" ? undefined : value;
}

/** Platzhalter der Banken für fehlende Referenzen ignorieren. */
export function optionalReference(value: string | undefined): string | undefined {
  const ref = (value ?? "").trim();
  return ref === "" || /^(NOTPROVIDED|NONREF)$/i.test(ref) ? undefined : ref;
}

export type Tx = Omit<ParsedTransaction, "index">;

export function indexed(list: Tx[]): ParsedTransaction[] {
  return list.map((t, index) => ({ ...t, index }));
}

/** Gegen-IBAN nur mit gültiger Prüfziffer und nie die eigene (Umbuchung auf ein eigenes Konto); Platzhalter ergeben keine IBAN. */
export function counterpartyIbanOf(value: string, own?: string): string | undefined {
  const iban = normalizeIban(value);
  return iban && iban !== own && isValidIban(iban) ? iban : undefined;
}

/** Umsatz mit dem Kontostand nach der Buchung, wie ihn die Datei je Zeile nennt (ING „Saldo“, Volksbank „Saldo nach Buchung“) */
export interface BalanceRow {
  tx: Tx;
  balance: Cents | null;
}

/** Salden, wenn der Kontostand je Zeile lückenlos aufgeht; älteste Buchung zuerst, Richtung aus den Buchungstagen. */
export function balancesOf(rows: BalanceRow[]): { opening: Cents; closing: Cents } | undefined {
  if (rows.length === 0 || rows.some((r) => r.balance === null)) return undefined;
  const first = rows[0]!.tx.bookingDate;
  const last = rows[rows.length - 1]!.tx.bookingDate;
  const reversed = [...rows].reverse();
  // Bei „Datum absteigend“ steht die neueste Buchung oben; nur an einem einzigen Tag sind beide Richtungen möglich.
  // Sonst ginge etwa Lastschrift und Rückgabe auch falsch herum auf (x, −x).
  const orders = first < last ? [rows] : first > last ? [reversed] : [rows, reversed];
  const found = orders
    .filter((o) => o.every((r, i) => i === 0 || o[i - 1]!.balance! + r.tx.amount === r.balance))
    .map((o) => ({ opening: o[0]!.balance! - o[0]!.tx.amount, closing: o[o.length - 1]!.balance! }));
  if (found.length === 0) return undefined;
  if (found.some((f) => f.opening !== found[0]!.opening || f.closing !== found[0]!.closing)) return undefined;
  return found[0];
}
