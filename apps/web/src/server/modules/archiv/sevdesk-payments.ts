import {
  mapSevCorrections,
  mapSevPaymentLogs,
  mapSevStatusPayments,
  sevHistoryItems,
  SevdeskApiError,
  type SevCheckAccountTransactionLog,
  type SevdeskClient,
  type SevHistoryItem,
} from "@haben/import";
import { eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { schema } from "../../db/index.ts";
import { ohneJit } from "../../db/ohne-jit.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { progressMessage } from "./umzug-gemeinsam.ts";
import { effectiveAmount, effectiveDirection, effectivePayment, paymentHistoryIssue } from "../auswertungen/index.ts";

/*
 * Einzelzahlungen aus sevDesk (#343): CheckAccountTransactionLog ordnet einen Bankumsatz mit Betrag einem Beleg zu,
 * bei geteilten Umsätzen je Beleg einzeln. Dazu der Statusverlauf (Zahlungen ohne Bankumsatz) und die Korrekturen
 * (Skonto, Sonstiges, Mahngebühr, Kursschwankung) aus #3629. Nur lesend; die Archivkopie bleibt unverändert. Neue
 * Zuordnungen kommen als eigene Zeilen hinzu, so werden auch früher übernommene, verdichtete Belege repariert. Ob die
 * Zahlungen den Zahlungsstand ergeben, prüft paymentHistoryIssue; sonst bleibt die Sperre.
 */

const LABELS: Record<SevHistoryItem["kind"], string> = {
  payment: "ohne Bankumsatz",
  O: "Korrektur: Sonstiges",
  CB: "Korrektur: Skonto",
  OF: "Korrektur: Mahngebühr",
  CF: "Korrektur: Kursschwankung",
};

export async function importSevdeskPayments(
  actor: string,
  importId: string,
  client: SevdeskClient,
  progress: LexofficeImportProgress,
  signal: AbortSignal,
): Promise<void> {
  // Ausdrücke über alle sevDesk-Belege: mit JIT dauerte schon das Kompilieren Sekunden (ohne-jit.ts)
  const vouchers = await ohneJit((tx) =>
    tx
      .select({
        id: schema.lexofficeVouchers.id,
        lexofficeId: schema.lexofficeVouchers.lexofficeId,
        source: schema.lexofficeVouchers.source,
        // Richtung des Geldes zur Laufzeit: Frühere Abrufe haben Belege mit creditDebit C als Einnahme gespeichert (#472)
        direction: effectiveDirection("lexoffice_vouchers"),
        effectiveGross: effectiveAmount("lexoffice_vouchers", "gross"),
        gross: schema.lexofficeVouchers.gross,
        status: schema.lexofficeVouchers.status,
        createdAt: schema.lexofficeVouchers.createdAt,
        payment: effectivePayment("lexoffice_vouchers"),
      })
      .from(schema.lexofficeVouchers)
      .where(eq(schema.lexofficeVouchers.source, "sevdesk")),
  );
  // Alle Logs kosten viele Seiten; nur abrufen, wenn noch eine Zahlungshistorie offen ist. Auch Stornopaare: Sie gelten nur
  // als storniert, solange keine Zahlung zu ihnen bekannt ist. Auch offene Belege: Ihre späteren Zahlungen liegen dann mit
  // ihrem Eintragsdatum vor; effectivePayment zählt sie erst, wenn ein neuerer Stand des Belegs sie erklärt (#2645)
  const pending = new Map(
    vouchers
      .filter((v) => v.payment?.history === "storno" || paymentHistoryIssue(v) || (v.payment && v.payment.status !== "balanced"))
      .map((v) => [v.lexofficeId, v]),
  );
  if (pending.size === 0) return;
  try {
    const logs: SevCheckAccountTransactionLog[] = [];
    for await (const log of client.checkAccountTransactionLogs()) logs.push(log);
    const accounts = new Map<string, string | null>();
    for await (const account of client.checkAccounts()) accounts.set(String(account.id), account.name ?? null);
    const [corrections, invoiceLogs, voucherLogs, creditNoteLogs] = await Promise.all([
      optional(client.accountingCorrections()),
      optional(client.statusLogs("Invoice")),
      optional(client.statusLogs("Voucher")),
      optional(client.statusLogs("CreditNote")),
    ]);
    const raw = new Map(logs.map((l) => [String(l.id), l]));
    const bank = mapSevPaymentLogs(logs);
    // Aufhebungen nach dem Abruf einer Archivkopie gelten für sie nicht
    const status = mapSevStatusPayments({ invoice: invoiceLogs, voucher: voucherLogs, creditNote: creditNoteLogs }, (key) => {
      const createdAt = pending.get(key)?.createdAt;
      return createdAt ? new Date(createdAt).toISOString() : null;
    });
    const correctionsByVoucher = mapSevCorrections(corrections);
    const rows = [...pending].flatMap(([key, v]) => {
      const items = bank.get(key) ?? [];
      const base = { voucherId: v.id, importId, source: "sevdesk" as const };
      const extra = sevHistoryItems({
        income: v.direction === "einnahme",
        gross: v.effectiveGross,
        bank: items,
        status: status.get(key) ?? [],
        corrections: correctionsByVoucher.get(key) ?? [],
      });
      return [
        ...items.map((i) => ({
          ...base,
          externalId: i.sourceId,
          transactionId: i.transactionId,
          accountId: i.accountId,
          accountName: i.accountId ? (accounts.get(i.accountId) ?? null) : null,
          date: i.date,
          amount: i.amount,
          raw: raw.get(i.sourceId) as Record<string, unknown>,
        })),
        ...extra.map((i) => ({
          ...base,
          externalId: i.sourceId,
          transactionId: null,
          accountId: null,
          accountName: LABELS[i.kind],
          date: i.date,
          amount: i.amount,
          raw: i.raw,
        })),
      ];
    });
    if (rows.length === 0) return;
    await withActor(actor, (tx) =>
      tx
        .insert(schema.legacyVoucherPayments)
        .values(rows)
        .onConflictDoNothing({ target: [schema.legacyVoucherPayments.source, schema.legacyVoucherPayments.externalId] }),
    );
  } catch (error) {
    if (signal.aborted || (error instanceof SevdeskApiError && (error.status === 401 || error.status === 403))) throw error;
    // Ohne den Endpunkt bleibt die Sperre wie bisher bestehen; das ist kein Fehler des Abrufs
    if (error instanceof SevdeskApiError && error.status === 404) return;
    progress.failed.push({ lexofficeId: "payments", number: "Einzelzahlungen", message: `Einzelzahlungen nicht abgerufen: ${progressMessage(error)}` });
  }
}

/** Korrekturen und Statusverläufe stehen nicht in der OpenAPI; ohne sie (404) bleibt es bei den Bankzuordnungen */
async function optional<T>(items: AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = [];
  try {
    for await (const item of items) out.push(item);
  } catch (error) {
    if (error instanceof SevdeskApiError && error.status === 404) return [];
    throw error;
  }
  return out;
}
