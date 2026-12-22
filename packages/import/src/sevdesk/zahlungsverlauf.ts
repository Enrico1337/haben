import { z } from "zod";
import type { Cents } from "@haben/core";
import { lexDate, lexToCents } from "../lexoffice/map.ts";
import { refId, sevNumber, type SevPaymentItem } from "./map.ts";
import { id, ref, str } from "./types.ts";

/*
 * Zahlungsverlauf je Beleg aus den Statusverläufen und Korrekturen von sevDesk (#3629). Beide Endpunkte stehen nicht in der
 * OpenAPI; Aufbau belegt an einem echten Konto (Buchhaltungsversion 1.0, test-fixtures/sevdesk/buchhaltung-1.0).
 */

const numeric = z.union([z.string(), z.number()]).nullish();

/**
 * GET /InvoiceLog, /VoucherLog, /CreditNoteLog: ein Statuswechsel eines Belegs. Mit Betrag ist es eine Zahlung in Euro,
 * positiv in Richtung des Belegs, negativ eine Rückzahlung. Rechnung und Gutschrift schreiben `ammountPayed`, der Beleg
 * `amountPayed`.
 */
export const sevStatusLogSchema = z.looseObject({
  id,
  objectName: str,
  create: str,
  invoice: ref,
  voucher: ref,
  creditNote: ref,
  fromStatus: numeric,
  toStatus: numeric,
  ammountPayed: numeric,
  amountPayed: numeric,
  bookingDate: str,
});
export type SevStatusLog = z.infer<typeof sevStatusLogSchema>;

/**
 * GET /AccountingCorrection: der Grund einer Differenz zwischen Zahlung und Beleg, Betrag ohne Vorzeichen (`ammount`).
 * Arten aus dem Code der Web-App (payService.getTranslationOfPaymentDiffReason): O Sonstiges, CB Skonto, MTC Kosten des
 * Geldverkehrs, N Teilzahlung, OF Mahngebühr, CF Kursschwankung, „-“ Teil einer Sammelbuchung.
 */
export const sevAccountingCorrectionSchema = z.looseObject({
  id,
  objectName: str,
  create: str,
  object: ref,
  accountingType: ref,
  ammount: numeric,
  correctionType: str,
  enshrined: numeric,
});
export type SevAccountingCorrection = z.infer<typeof sevAccountingCorrectionSchema>;

/** Zahlung aus dem Statusverlauf: Betrag positiv in Richtung des Belegs (Rechnung: Eingang, Beleg einer Ausgabe: Ausgang) */
export interface SevStatusPayment {
  sourceId: string;
  date: string;
  amount: Cents;
  create: string | null;
  raw: Record<string, unknown>;
}

export const SEV_CORRECTION_TYPES = ["O", "CB", "MTC", "N", "OF", "CF", "-"] as const;
export type SevCorrectionType = (typeof SEV_CORRECTION_TYPES)[number];

export interface SevCorrection {
  sourceId: string;
  type: SevCorrectionType;
  /** Betrag ohne Vorzeichen in Cent */
  amount: Cents;
  create: string | null;
  raw: Record<string, unknown>;
}

/** Korrekturen mit Wirkung auf den Zahlungsstand; MTC bucht sevDesk als eigenen Gebührenbeleg, N und „-“ wirken nicht */
export type SevSettlingCorrection = "O" | "CB" | "OF" | "CF";
const SETTLING: ReadonlySet<string> = new Set<SevSettlingCorrection>(["O", "CB", "OF", "CF"]);

const PAID_PARTLY = 750;
const OBJECTS: Record<string, string> = { Invoice: "invoice", CreditNote: "creditnote", Voucher: "voucher" };

function append<T>(map: Map<string, T[]>, key: string, item: T) {
  map.set(key, [...(map.get(key) ?? []), item]);
}

const chronological = (a: { create?: string | null; id: string | number }, b: { create?: string | null; id: string | number }) =>
  (a.create ?? "").localeCompare(b.create ?? "") || Number(a.id) - Number(b.id) || String(a.id).localeCompare(String(b.id));

/**
 * Einzelzahlungen je Beleg ("invoice/1") aus den Statusverläufen, in der Reihenfolge ihres Eintrags. Fällt der Status von
 * „teilweise bezahlt“ oder „bezahlt“ auf „offen“ oder „Entwurf“ zurück, hat jemand die Zuordnung aufgehoben: Die Zahlungen
 * davor gelten nicht mehr (am Konto belegt: `1000 → 200` ohne Betrag, danach die neue Zahlung). Einträge über 0 € sind
 * keine Zahlung. `archivedAt` nennt je Beleg den Abruf seiner Archivkopie: Eine Aufhebung danach gilt für sie nicht, sonst
 * fehlte der Kopie die Zahlung, die ihren Stand erklärt.
 */
export function mapSevStatusPayments(
  logs: { invoice: SevStatusLog[]; voucher: SevStatusLog[]; creditNote: SevStatusLog[] },
  archivedAt: (key: string) => string | null = () => null,
): Map<string, SevStatusPayment[]> {
  const byObject = new Map<string, { kind: string; log: SevStatusLog }[]>();
  const add = (kind: string, field: "invoice" | "voucher" | "creditNote", list: SevStatusLog[]) => {
    for (const log of list) {
      const objectId = refId(log[field]);
      if (objectId) append(byObject, `${kind}/${objectId}`, { kind, log });
    }
  };
  add("invoice", "invoice", logs.invoice);
  add("voucher", "voucher", logs.voucher);
  add("creditnote", "creditNote", logs.creditNote);

  const out = new Map<string, SevStatusPayment[]>();
  for (const [key, entries] of byObject) {
    const until = archivedAt(key);
    const payments = entries
      .sort((a, b) => chronological(a.log, b.log))
      .reduce<SevStatusPayment[]>((kept, { kind, log }) => {
        const reset = sevNumber(log.fromStatus) >= PAID_PARTLY && sevNumber(log.toStatus) < PAID_PARTLY && !after(log.create, until);
        const payment = statusPayment(kind, log);
        return [...(reset ? [] : kept), ...(payment ? [payment] : [])];
      }, []);
    if (payments.length > 0) out.set(key, payments);
  }
  return out;
}

/** Liegt der Zeitpunkt nach `until`? Ohne einen der beiden: nein */
function after(timestamp: string | null | undefined, until: string | null): boolean {
  if (!timestamp || !until) return false;
  return Date.parse(timestamp) > Date.parse(until);
}

function statusPayment(kind: string, log: SevStatusLog): SevStatusPayment | null {
  const raw = log.ammountPayed ?? log.amountPayed;
  const amount = raw == null || raw === "" ? 0 : lexToCents(sevNumber(raw));
  const date = lexDate(log.bookingDate);
  if (amount === 0 || !date) return null;
  return { sourceId: `${kind}log/${log.id}`, date, amount, create: log.create ?? null, raw: log as Record<string, unknown> };
}

/** Korrekturen je Beleg ("voucher/1"); unbekannte Arten fallen weg */
export function mapSevCorrections(corrections: SevAccountingCorrection[]): Map<string, SevCorrection[]> {
  const out = new Map<string, SevCorrection[]>();
  for (const c of [...corrections].sort(chronological)) {
    const kind = OBJECTS[c.object?.objectName ?? ""];
    const objectId = refId(c.object);
    const type = SEV_CORRECTION_TYPES.find((t) => t === c.correctionType?.trim());
    if (!kind || !objectId || !type) continue;
    append(out, `${kind}/${objectId}`, {
      sourceId: `correction/${c.id}`,
      type,
      amount: Math.abs(lexToCents(sevNumber(c.ammount))),
      create: c.create ?? null,
      raw: c as Record<string, unknown>,
    });
  }
  return out;
}

/** Was zu den Bankzuordnungen eines Belegs dazukommt: Zahlungen ohne Bankumsatz und Korrekturen, Beträge mit Vorzeichen der Zahlungsrichtung */
export interface SevHistoryItem {
  sourceId: string;
  kind: "payment" | SevSettlingCorrection;
  date: string;
  amount: Cents;
  raw: Record<string, unknown>;
}

const day = (timestamp: string | null) => lexDate(timestamp);

/**
 * Ergänzt die Bankzuordnungen (CheckAccountTransactionLog) eines Belegs um den Statusverlauf und die Korrekturen.
 *
 * - Eine Zahlung im Statusverlauf mit Tag und Betrag einer Bankzuordnung ist dieselbe Zahlung und zählt einmal (am Konto
 *   hatte jede der 1.118 Zuordnungen ihren Eintrag im Statusverlauf). Jede Zuordnung erklärt höchstens einen Eintrag.
 * - Eine Korrektur gilt am Tag der letzten Zahlung, die bis zu ihr eingetragen war: Die Web-App zeigt sie an der letzten
 *   Zahlung. Ohne solche Zahlung am Tag ihres Eintrags.
 * - Ihr Vorzeichen: so, dass Zahlungen und Korrektur den Beleg ausgleichen; passt das nicht, mindert Skonto (CB) und
 *   Sonstiges (O) wie eine Zahlung, eine Mahngebühr (OF) und eine Kursschwankung (CF) gegen die Zahlung. Ob alles aufgeht,
 *   prüft erst die Auswertung (paymentHistoryIssue).
 */
export function sevHistoryItems(input: {
  /** Einnahme (Rechnung, Gutschrift an Kunden, Beleg mit creditDebit D) */
  income: boolean;
  gross: Cents;
  bank: SevPaymentItem[];
  status: SevStatusPayment[];
  corrections: SevCorrection[];
}): SevHistoryItem[] {
  // Geldfluss einer Zahlung: Eingang bei Einnahmen, Ausgang bei Ausgaben; eine Gutschrift dreht die Richtung
  const flow = (input.income ? 1 : -1) * (input.gross < 0 ? -1 : 1);
  const unused = [...input.bank];
  const added: (SevHistoryItem & { create: string | null })[] = [];
  for (const p of input.status) {
    const match = unused.findIndex((b) => b.date === p.date && b.amount === p.amount * flow);
    if (match >= 0) {
      unused.splice(match, 1);
      continue;
    }
    added.push({ sourceId: p.sourceId, kind: "payment", date: p.date, amount: p.amount * flow, raw: p.raw, create: p.create });
  }
  const money = [...input.bank.map((b) => ({ date: b.date, amount: b.amount, create: b.create ?? null })), ...added];
  const corrections = input.corrections.flatMap((c): SevHistoryItem[] => {
    if (!SETTLING.has(c.type) || c.amount === 0) return [];
    const created = day(c.create);
    const before = money.filter((m) => !created || !m.create || (day(m.create) ?? "") <= created);
    const date =
      before
        .map((m) => m.date)
        .sort()
        .at(-1) ?? created;
    if (!date) return [];
    const settled = before.reduce((s, m) => s + m.amount * flow, 0);
    const rest = Math.abs(input.gross) - settled;
    const direction = Math.abs(rest) === c.amount ? Math.sign(rest) : c.type === "OF" || c.type === "CF" ? -1 : 1;
    return [{ sourceId: c.sourceId, kind: c.type as SevSettlingCorrection, date, amount: direction * c.amount * flow, raw: c.raw }];
  });
  return [...added.map(({ create: _create, ...item }) => item), ...corrections];
}
