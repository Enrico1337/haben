import type { SevdeskClient } from "@haben/import";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { importSevdeskFileStore } from "./sevdesk-dateiablage.ts";
import { importSevdeskDunnings } from "./sevdesk-mahnungen.ts";
import { importSevdeskTaxSets } from "./sevdesk-steuerarten.ts";
import { importSevdeskVatReports } from "./sevdesk-voranmeldungen.ts";
import { importSevdeskExtras } from "./sevdesk-zusatzdaten.ts";

/**
 * Was aus sevDesk nur ins Archiv kommt, ohne Buchungs- oder Steuerwirkung (#472): Mahnungen, übermittelte Voranmeldungen,
 * Steuerarten, Tags, eigene Kontaktfelder und Verlauf (#2377, #2378), weitere Kontaktfelder, Zeiten, Textvorlagen und die
 * Dateiablage (#3629); die Dateiablage nach den Ordnern
 */
export async function importSevdeskArchiveOnly(
  actor: string,
  importId: string,
  client: SevdeskClient,
  progress: LexofficeImportProgress,
  signal: AbortSignal,
): Promise<void> {
  await importSevdeskDunnings(actor, importId, client, progress, signal);
  await importSevdeskVatReports(actor, importId, client, progress, signal);
  await importSevdeskTaxSets(actor, importId, client, progress, signal);
  await importSevdeskExtras(actor, importId, client, progress, signal);
  await importSevdeskFileStore(actor, importId, client, progress, signal);
}
