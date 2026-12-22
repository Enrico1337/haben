import type { LegacyAccountKind } from "@haben/core";
import { papierkramCategoryAccountKind } from "@haben/import";
import type { LegacyCategoryRow, LegacySource } from "../../db/schema.ts";

/**
 * Kontoart je Kategorie eines Belegs aus der Export-ZIP von Papierkram (#3023), zur Laufzeit wie bei sevDesk
 * (sevdesk-kategorie.ts): Die Archivkopie bleibt unverändert, und auch früher importierte Belege werden so eingeordnet.
 * Der Export nennt nur den Namen der Kategorie; er steht in `categoryId`, `name` ist dort leer. Ein Beleg mit Umsatzsteuer
 * ist Leistungsaustausch und bleibt Einnahme bzw. Ausgabe, im Abgleich wie bei der Übernahme. Andere Quellen null.
 */
export function papierkramExportAccountKinds(voucher: {
  source: LegacySource;
  categories: readonly LegacyCategoryRow[];
  tax: number | string;
}): (LegacyAccountKind | null)[] | null {
  if (voucher.source !== "papierkram-export" || voucher.categories.length === 0 || Number(voucher.tax) !== 0) return null;
  return voucher.categories.map((category) => papierkramCategoryAccountKind(category.name || category.categoryId));
}
