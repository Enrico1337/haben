import { formatEuro, type ListenAnlage } from "@haben/core";

/**
 * Warum eine Anlage im Jahr offen ist, null wenn nichts zu buchen ist. Ohne AfA bleibt die Privatnutzung, beim Fahrrad
 * nach der AfA nur die Umsatzsteuer (#530), oder die Entnahme beim Abgang.
 */
export function offenGrund(anlage: ListenAnlage): string | null {
  if (!anlage.pending) return null;
  const y = anlage.year;
  if (y && (y.depreciation || y.specialDepreciation || y.disposal)) return "AfA nicht gebucht";
  const p = anlage.privateUseYear;
  return p && (p.withdrawal || p.vat) ? "Privatnutzung nicht gebucht" : "Entnahme nicht gebucht";
}

/** Privatnutzung des Jahres hinter der Art; beim Fahrrad gibt es keine Entnahme, nur Umsatzsteuer (#530) */
export function privatnutzungText(anlage: ListenAnlage): string {
  const jahr = anlage.privateUseYear;
  if (!jahr || jahr.months.length === 0) return "";
  return anlage.privateUse?.vehicle === "fahrrad"
    ? ` · Privatnutzung, Umsatzsteuer ${formatEuro(jahr.vat)}`
    : ` · Privatnutzung ${formatEuro(jahr.withdrawal)}`;
}
