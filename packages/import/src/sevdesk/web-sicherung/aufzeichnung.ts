import { RETRY_STATUSES } from "../../retry.ts";
import { antwortAlsResponse, auftragNachPdf, OHNE_INHALT, type SevWebAntwort, sevWebSchluessel } from "./format.ts";
import { pruefeSevdeskAnfrage, SevdeskAnfrageAbgelehnt } from "./pruefung.ts";

/*
 * Transport des Sicherungsskripts (#3629): ein fetch für den SevdeskClient, der mit der Anmeldung der Seite fragt und
 * jede Antwort unter ihrem Schlüssel im Speicher ablegt. Steht ein Schlüssel schon im Speicher, antwortet er von dort,
 * ohne Netz: Nach einem Neuladen der Seite läuft das Skript bis zur abgebrochenen Stelle aus dem Speicher und fragt
 * nichts doppelt, auch keinen zweiten DATEV-Auftrag.
 */

export interface SevWebSpeicher {
  lesen(schluessel: string): Promise<SevWebAntwort | undefined>;
  schreiben(schluessel: string, antwort: SevWebAntwort): Promise<void>;
}

export interface AufzeichnungsZustand {
  /** sevDesk hat mit 401 geantwortet: Die Sitzung ist abgelaufen, bis zum Neuladen geht nichts mehr hinaus */
  abgelaufen: boolean;
  /** Eine Anfrage hat die Prüfung nicht bestanden (Fehler im Skript, nie gesendet) */
  abgelehnt: string | null;
  ausNetz: number;
  ausSpeicher: number;
}

/** Fortschritt eines Exportauftrags ändert sich bei jeder Abfrage; er kommt nie aus dem Speicher und nie hinein */
const FLUECHTIG = /^GET \/Progress\/getProgress\?/;

export function aufzeichnenderFetch(options: {
  fetch: typeof fetch;
  speicher: SevWebSpeicher;
  /** Seite, auf der das Skript läuft, etwa https://my.sevdesk.de */
  origin: string;
  /** Basisadresse des Clients, `${origin}/api/v1` */
  baseUrl: string;
}): { fetch: typeof fetch; zustand: AufzeichnungsZustand } {
  const zustand: AufzeichnungsZustand = { abgelaufen: false, abgelehnt: null, ausNetz: 0, ausSpeicher: 0 };
  const nachPdf = auftragNachPdf();
  const abgelaufen = () => new Response(JSON.stringify({ status: 401, message: "Sitzung abgelaufen" }), { status: 401 });
  const pruefen = (method: string, url: URL) => {
    try {
      return pruefeSevdeskAnfrage(method, url, options.origin);
    } catch (error) {
      if (error instanceof SevdeskAnfrageAbgelehnt) zustand.abgelehnt = error.message;
      throw error;
    }
  };
  const aufzeichnend = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = (init.method ?? "GET").toUpperCase();
    const { mitAnmeldung } = pruefen(method, url);
    if (zustand.abgelaufen) return abgelaufen();
    // Der Dateispeicher des DATEV-Exports: durchreichen, nicht in die Sicherung
    if (!mitAnmeldung) return options.fetch(url, { method, signal: init.signal, redirect: init.redirect, credentials: "omit" });
    const schluessel = nachPdf(sevWebSchluessel(method, url, options.baseUrl));
    const fluechtig = FLUECHTIG.test(schluessel);
    const gespeichert = fluechtig ? undefined : await options.speicher.lesen(schluessel);
    if (gespeichert) {
      zustand.ausSpeicher += 1;
      return antwortAlsResponse(gespeichert);
    }
    // Ohne den Header Authorization des Clients: mit ihm antwortet sevDesk trotz Anmeldung 401 (am Konto geprüft, 20.12.2026)
    const accept = new Headers(init.headers).get("accept") ?? "application/json";
    const res = await options.fetch(url, { method, headers: { Accept: accept }, credentials: "same-origin", signal: init.signal, redirect: init.redirect });
    zustand.ausNetz += 1;
    if (res.status === 401) {
      zustand.abgelaufen = true;
      return abgelaufen();
    }
    // Wiederholbar (der Client wartet und fragt erneut) oder Fehler bei sevDesk: nicht festhalten, ein neuer Lauf fragt neu
    if (RETRY_STATUSES.has(res.status) || res.status >= 500) return res;
    const body = OHNE_INHALT.has(res.status) ? new Uint8Array() : new Uint8Array(await res.arrayBuffer());
    const antwort: SevWebAntwort = {
      status: res.status,
      contentType: inhaltsart(res.headers.get("content-type"), body),
      contentDisposition: res.headers.get("content-disposition"),
      body,
    };
    if (!fluechtig) await options.speicher.schreiben(schluessel, antwort);
    return antwortAlsResponse(antwort);
  };
  return { fetch: aufzeichnend as typeof fetch, zustand };
}

/**
 * getPdf antwortet in der Web-Sitzung auf Accept „application/json, application/pdf, *\/*“ mit Content-Type
 * application/pdf, der Inhalt ist aber die JSON-Hülle mit dem PDF in base64 (am Konto gesehen, 21.12.2026). Der Client
 * nähme ihn sonst als PDF; mit application/json packt er die Datei aus wie mit API-Token.
 */
function inhaltsart(contentType: string | null, body: Uint8Array): string | null {
  if (contentType?.includes("json") || body[0] !== 0x7b) return contentType;
  try {
    const inhalt: unknown = JSON.parse(new TextDecoder().decode(body));
    return typeof inhalt === "object" && inhalt !== null && "objects" in inhalt ? "application/json" : contentType;
  } catch {
    return contentType;
  }
}

/** Speicher im Arbeitsspeicher, für Tests und für Haben selbst */
export function speicherImArbeitsspeicher(antworten = new Map<string, SevWebAntwort>()): SevWebSpeicher & { antworten: Map<string, SevWebAntwort> } {
  return {
    antworten,
    lesen: async (schluessel) => antworten.get(schluessel),
    schreiben: async (schluessel, antwort) => {
      antworten.set(schluessel, antwort);
    },
  };
}
