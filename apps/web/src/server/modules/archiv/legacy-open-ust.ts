import { DIRECT_BOOKINGS, isLegacyVatPayment, type LegacyAccountKind } from "@haben/core";
import type { schema } from "../../db/index.ts";
import { papierkramExportAccountKinds } from "./papierkram-kategorie.ts";
import { loadSevdeskAccountKinds, sevdeskAccountKinds, sevdeskPositionAccountsOf } from "./sevdesk-kategorie.ts";

type LegacyVoucher = typeof schema.lexofficeVouchers.$inferSelect;
type AccountKinds = (LegacyAccountKind | null)[] | null;

/**
 * Zahllast an das Finanzamt (#269): als Beleg zählte die Zahlung in der EÜR als Ausgabe ihrer Kategorie. Im Bankabgleich
 * als „Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“ zugeordnet, bucht sie auf die Vorauszahlungen (SKR03 1780, SKR04 3820) und steht in
 * der EÜR unter der gezahlten Umsatzsteuer, wie die Zahllast für Dezember nach dem Jahreswechsel. Aus sevDesk erkannt am
 * Buchungskonto je Position; die Sondervorauszahlung bucht der Bankabgleich auf ihr eigenes Konto (SKR03 1781, SKR04 3830).
 */
export function vatPaymentBlocker(voucher: LegacyVoucher, accountKinds: AccountKinds): string | null {
  if (!isLegacyVatPayment({ ...voucher, categories: voucher.categories.map((c) => c.name), accountKinds })) return null;
  const zweck =
    accountKinds && accountKinds.length > 0 && accountKinds.every((k) => k === "sondervorauszahlung")
      ? DIRECT_BOOKINGS.sondervorauszahlung
      : DIRECT_BOOKINGS.ustVorauszahlung;
  return `Umsatzsteuer an das Finanzamt – kein Beleg in Haben; die Zahlung im Bankabgleich als „${zweck}“ zuordnen`;
}

/** Kontoart je Position für Belege aus sevDesk und der Export-ZIP von Papierkram; der Kontostamm wird nur gelesen, wenn sevDesk dabei ist */
export async function accountKindsLookup(vouchers: readonly LegacyVoucher[]): Promise<(v: LegacyVoucher) => AccountKinds> {
  if (!vouchers.some((v) => v.source === "sevdesk")) return papierkramExportAccountKinds;
  const kinds = await loadSevdeskAccountKinds();
  return (v) => (v.source === "sevdesk" ? sevdeskAccountKinds(v.categories, sevdeskPositionAccountsOf(v.raw), kinds) : papierkramExportAccountKinds(v));
}
