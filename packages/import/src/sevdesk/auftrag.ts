import type { SevOrder } from "./types.ts";

/**
 * Buchhaltungsversionen, in denen GET /Order/{id}/getPdf?preventSendBy=true belegt nichts am Auftrag ändert: 1.0 und 2.0
 * (#472, in 2.0 an einem Entwurf: Status, Version, Versanddatum und Änderungszeit gleich). Jede andere sperrt den Abruf.
 */
export const SEV_AUFTRAG_PDF_VERSIONEN: ReadonlySet<string> = new Set(["1.0", "2.0"]);

/** Arten von Auftragsdokumenten, die der Umzug ins Archiv übernimmt: Angebot, Auftragsbestätigung, Lieferschein */
export const SEV_ORDER_TYPES = ["AN", "AB", "LI"] as const;

/** Auftragsdokument zum Übernehmen: bekannte Art, kein Entwurf in einem unbekannten Status */
export function isSevOrderImportable(order: SevOrder): order is SevOrder & { orderType: (typeof SEV_ORDER_TYPES)[number] } {
  return (SEV_ORDER_TYPES as readonly string[]).includes(order.orderType ?? "") && [100, 200, 300, 500, 750, 1000].includes(Number(order.status));
}
