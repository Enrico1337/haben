/*
 * Was das Sicherungsskript an sevDesk schicken darf (#3629). Jede Anfrage des Skripts läuft durch pruefeSevdeskAnfrage,
 * bevor sie das Netz erreicht; was nicht passt, bricht ab, statt gesendet zu werden.
 *
 * - Nur lesen: GET unter /api/v1 von my.sevdesk.de.
 * - Einziger POST: der DATEV-Exportauftrag, mit enshrineDocuments=false (nichts wird festgeschrieben). sevDesk nimmt
 *   den Auftrag nur als POST an (test-fixtures/sevdesk/buchhaltung-1.0/datev-exportauftrag.json).
 * - Nie Buchungsaufträge: Die Seite „Mein Steuerberater“ löst beim Laden BookingJob/Factory/bookAllFailedBookingJobs
 *   aus. Das Skript lädt keine Seite, und Pfade mit BookingJob lehnt es ab, auch als GET.
 * - Der fertige DATEV-Export liegt im Dateispeicher von sevDesk bei AWS S3; nur dorthin darf ein GET außerhalb von
 *   my.sevdesk.de gehen, ohne Cookies.
 */

export const DATEV_AUFTRAG_PFAD = "/api/v1/Export/createDatevCsvZipExportJob";

/** Dateispeicher von sevDesk für Exporte, wie in datev-download.ts */
const S3_HOST = /^[a-z0-9.-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/;

const GESPERRT = /BookingJob|bookAll|enshrine|\/Steuerberater/i;

export class SevdeskAnfrageAbgelehnt extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SevdeskAnfrageAbgelehnt";
  }
}

/** Darf eine Anfrage hinaus? `origin` ist die Seite, auf der das Skript läuft. Liefert, ob Cookies mitgehen dürfen. */
export function pruefeSevdeskAnfrage(method: string, url: URL, origin: string): { mitAnmeldung: boolean } {
  const m = method.toUpperCase();
  if (url.protocol === "https:" && S3_HOST.test(url.hostname)) {
    if (m !== "GET") throw new SevdeskAnfrageAbgelehnt(`${m} an den Dateispeicher ist nicht erlaubt.`);
    return { mitAnmeldung: false };
  }
  if (url.origin !== origin || !url.pathname.startsWith("/api/v1/")) throw new SevdeskAnfrageAbgelehnt(`Adresse außerhalb der API: ${url.href}`);
  // Auch kodiert gesperrt (etwa %4A für J); lässt sich der Pfad nicht dekodieren, ist er nicht vom Client
  const pfad = (() => {
    try {
      return decodeURIComponent(url.pathname);
    } catch {
      throw new SevdeskAnfrageAbgelehnt(`Pfad nicht lesbar: ${url.pathname}`);
    }
  })();
  if (GESPERRT.test(pfad)) throw new SevdeskAnfrageAbgelehnt(`Gesperrter Pfad: ${url.pathname}`);
  if (m === "GET") return { mitAnmeldung: true };
  if (m === "POST" && url.pathname === DATEV_AUFTRAG_PFAD && url.searchParams.getAll("enshrineDocuments").join() === "false") return { mitAnmeldung: true };
  throw new SevdeskAnfrageAbgelehnt(`${m} ${url.pathname} ist nicht erlaubt: Das Skript liest nur.`);
}

/**
 * Darf der Browser den DATEV-Export über den Link selbst laden, nachdem fetch gescheitert ist? Nur, wenn fetch am Netz
 * scheiterte (TypeError: der Dateispeicher erlaubt kein fetch von dieser Seite) und der Link auf den Dateispeicher zeigt.
 * Lehnt die Prüfung in downloadDatevExport den Link ab (Host, http, Größe), lädt das Skript ihn nie.
 */
export function datevLinkImBrowser(error: unknown, link: string): boolean {
  if (!(error instanceof TypeError)) return false;
  try {
    const url = new URL(link);
    return url.protocol === "https:" && S3_HOST.test(url.hostname);
  } catch {
    return false;
  }
}
