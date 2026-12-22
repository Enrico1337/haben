/*
 * Sicherung aus der Web-Oberfläche von sevDesk (#3629): Das Skript im angemeldeten my.sevdesk.de ruft über den gebündelten
 * SevdeskClient dieselben Adressen auf wie der Abruf mit API-Token und legt jede Antwort unter ihrem Schlüssel ab
 * (Methode, Pfad unter /api/v1, Abfrage). Haben spielt die Antworten über einen eigenen fetch in denselben Client ein.
 *
 * Inhalt jedes ZIP-Teils:
 *   manifest.json        Format, Version, Kennung der Sicherung, Teil und Zahl der Teile, Zeitpunkt und Tag der Sicherung
 *   anfragen.json        je Antwort Schlüssel, Status, Inhaltstyp, Content-Disposition und die Datei mit dem Inhalt
 *   antworten/<n>        der Inhalt der Antwort, unverändert
 */

export const SEV_WEB_FORMAT = "haben-sevdesk-web";
export const SEV_WEB_VERSION = 1;
/** So viele Teile nimmt Haben auf einmal an (Upload, functions/web-sicherung.ts); das Skript teilt nie in mehr */
export const SEV_WEB_TEILE_HOECHSTENS = 20;

/** Eine Antwort von sevDesk, wie sie in der Sicherung steht */
export interface SevWebAntwort {
  status: number;
  contentType: string | null;
  contentDisposition: string | null;
  body: Uint8Array;
}

export interface SevWebManifest {
  format: typeof SEV_WEB_FORMAT;
  version: number;
  /** Kennung des Laufs; alle Teile einer Sicherung tragen dieselbe */
  sicherung: string;
  teil: number;
  teile: number;
  /** Beginn des Laufs (ISO) */
  erstellt: string;
  /** Tag der Sicherung (Europe/Berlin): der Kontostand je Zahlungskonto gilt für ihn */
  stichtag: string;
  origin: string;
  anfragen: number;
}

export interface SevWebEintrag {
  schluessel: string;
  status: number;
  contentType: string | null;
  contentDisposition: string | null;
  datei: string;
}

/**
 * Schlüssel einer Anfrage: Methode, Pfad unter der Basisadresse und die Abfrage nach Namen sortiert. Sortiert, damit eine
 * Sicherung aus einem älteren Skript auch dann passt, wenn der Client die Parameter später in anderer Reihenfolge setzt.
 * Eine Adresse außerhalb der Basis (etwa der Dateispeicher des DATEV-Exports) behält ihre volle Form.
 */
export function sevWebSchluessel(method: string, url: string | URL, baseUrl: string): string {
  const u = new URL(String(url));
  const base = new URL(baseUrl.replace(/\/+$/, ""));
  const params = [...u.searchParams].sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : x > y ? 1 : 0) : a < b ? -1 : 1));
  const query = new URLSearchParams(params).toString();
  const intern = u.origin === base.origin && (u.pathname === base.pathname || u.pathname.startsWith(`${base.pathname}/`));
  const pfad = intern ? u.pathname.slice(base.pathname.length) : `${u.origin}${u.pathname}`;
  return `${method.toUpperCase()} ${pfad}${query ? `?${query}` : ""}`;
}

/** Status ohne Inhalt: Ein Response mit Inhalt würfe hier */
export const OHNE_INHALT = new Set([101, 204, 205, 304]);

export function antwortAlsResponse(a: SevWebAntwort): Response {
  const headers = new Headers();
  if (a.contentType) headers.set("content-type", a.contentType);
  if (a.contentDisposition) headers.set("content-disposition", a.contentDisposition);
  return new Response(OHNE_INHALT.has(a.status) ? null : (a.body as Uint8Array<ArrayBuffer>), { status: a.status, headers });
}

/**
 * Schlüssel des Auftrags nach seinem PDF: createOrderPdfImporter fragt den Auftrag vor und nach GET /Order/{id}/getPdf ab,
 * um eine Änderung durch den Abruf zu erkennen. Unter demselben Schlüssel bekäme die Wiedergabe beide Male den Stand von
 * vorher. Aufzeichnung und Wiedergabe führen deshalb je Lauf mit, welche PDFs schon angefragt sind.
 */
export function auftragNachPdf(): (schluessel: string) => string {
  const mitPdf = new Set<string>();
  return (schluessel) => {
    const pdf = /^GET \/Order\/([^/?]+)\/getPdf(\?|$)/.exec(schluessel);
    if (pdf) mitPdf.add(pdf[1]!);
    const auftrag = /^GET \/Order\/([^/?]+)$/.exec(schluessel);
    return auftrag && mitPdf.has(auftrag[1]!) ? `${schluessel} nach PDF` : schluessel;
  };
}
