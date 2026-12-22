/* Lauf des Sicherungsskripts (#3629): wann es einen unfertigen Lauf fortsetzt */

/** Ein unfertiger Lauf gilt so lange; danach beginnt das Skript neu (Antworten wären veraltet) */
export const SEV_WEB_LAUF_GILT_MS = 24 * 60 * 60 * 1000;

export interface SevWebLauf {
  id: string;
  erstellt: string;
  stichtag: string;
  /** Kennung des sevDesk-Kontos (GET /SevClient), in dem der Lauf begann */
  konto: string;
  /** Teile schon heruntergeladen */
  teile: boolean;
  /** Jahre mit Belegen, für die DATEV-Exporte; gesetzt nach den Teilen */
  jahre: number[];
  /** Jahre, deren DATEV-Export schon heruntergeladen ist */
  datev: number[];
  fertig?: boolean;
}

/**
 * Fortsetzen nur im selben sevDesk-Konto: Nach einem Wechsel des Kontos kämen gespeicherte Antworten aus dem alten und
 * neue aus dem neuen Konto in eine Sicherung, und offene DATEV-Exporte liefen im falschen Konto.
 */
export function laufFortsetzen(alt: Partial<SevWebLauf> | undefined, konto: string, jetzt: number): alt is SevWebLauf {
  if (!alt || alt.fertig || alt.konto !== konto || typeof alt.erstellt !== "string") return false;
  return jetzt - Date.parse(alt.erstellt) < SEV_WEB_LAUF_GILT_MS;
}

/** Kennung des Kontos aus der Antwort von GET /SevClient; null, wenn sie fehlt */
export function sevWebKonto(antwort: unknown): string | null {
  const objects = (antwort as { objects?: unknown } | null)?.objects;
  const erstes = (Array.isArray(objects) ? objects[0] : objects) as { id?: unknown } | undefined;
  return erstes?.id == null || String(erstes.id) === "" ? null : String(erstes.id);
}
