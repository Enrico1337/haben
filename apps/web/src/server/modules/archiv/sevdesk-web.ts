import { leseSevdeskSicherung, SevdeskClient, SevdeskWebSicherungError, type SevWebSicherung, wiedergabeFetch } from "@haben/import";
import { launchSevdeskImport } from "./sevdesk.ts";
import { SevdeskError } from "./sevdesk-zugang.ts";

/*
 * Umzug aus einer Sicherung aus der Web-Oberfläche von sevDesk (#3629, Skript /sevdesk-sicherung.js). Derselbe Lauf wie
 * mit API-Token: Der Client bekommt statt fetch mit Token die Antworten aus den hochgeladenen ZIP-Teilen. Haben meldet sich
 * nie selbst bei sevDesk an. Schon übernommene Belege überspringt der Lauf; eine spätere Sicherung holt Fehlendes nach.
 */

/** Basisadresse, unter der die Schlüssel der Sicherung stehen; sie verlässt Haben nie */
const BASIS = "https://my.sevdesk.de/api/v1";

function lesen(parts: { name: string; bytes: Uint8Array }[]): SevWebSicherung {
  try {
    return leseSevdeskSicherung(parts);
  } catch (error) {
    if (error instanceof SevdeskWebSicherungError) throw new SevdeskError(error.message);
    throw error;
  }
}

/** Alle Teile einer Sicherung zusammen; gibt die ID des Laufs zurück, den Fortschritt liefert latestSevdeskImport() */
export async function startSevdeskWebImport(actor: string, parts: { name: string; bytes: Uint8Array }[], options: { wait?: boolean } = {}): Promise<string> {
  const sicherung = lesen(parts);
  return launchSevdeskImport(
    actor,
    (signal) =>
      new SevdeskClient({ apiKey: "web-sicherung", baseUrl: BASIS, fetch: wiedergabeFetch(sicherung, BASIS).fetch, minIntervalMs: 0, maxRetries: 0, signal }),
    { ...options, web: { stichtag: sicherung.stichtag, erstellt: sicherung.erstellt } },
  );
}
