import { authenticateBasicToken, hasScope, rateLimited, recordMcpCall } from "../mcp/index.ts";
import { withLogComponent } from "../../log-kontext.ts";
import { BASIS, BUCH, kartenHref, ladeAdressbuch, type Adressbuch, type Karte } from "./adressbuch.ts";
import { DavXmlFehler, fehlerXml, kind, leseXml, multistatus, CARDDAV, DAV, type Antwort, type XmlElement } from "./dav-xml.ts";
import { angefragt, antwort, buchEigenschaften, kartenEigenschaften, SYNC_PREFIX, syncToken, wurzelEigenschaften, type Wahl } from "./eigenschaften.ts";

/*
 * Adressbuch per CardDAV, nur zum Lesen (#3554, RFC 6352 mit RFC 4918, RFC 6578 und RFC 6764). Eine Adressbuch-App
 * meldet sich mit einem API-Token als Passwort an, das das Recht adressbuch:lesen hat. Drei Pfade:
 * /api/carddav/ ist Principal und Heimat zugleich, /api/carddav/kontakte/ das eine Adressbuch, darin je Karte <id>.vcf.
 */

const NUR_LESEN = "Das Adressbuch aus Haben lässt sich nur lesen. Kontakte änderst du in Haben.";
const ERLAUBT = "OPTIONS, GET, HEAD, PROPFIND, REPORT";
/** Ein multiget mit allen Karten großer Adressbücher bleibt weit darunter */
const MAX_BODY = 2_000_000;
const DAV_HEADER = { DAV: "1, 3, addressbook" };

type Ziel = { art: "wurzel"; href: string } | { art: "buch"; href: string } | { art: "karte"; href: string };

/** Pfad einer Anfrage oder eines hrefs im multiget; null, wenn es dort nichts gibt */
function zielVon(pfad: string): Ziel | null {
  const decoded = (() => {
    try {
      return decodeURIComponent(pfad);
    } catch {
      return null;
    }
  })();
  if (decoded === null || !decoded.startsWith(BASIS.slice(0, -1))) return null;
  const rest = decoded.slice(BASIS.length - 1).replace(/^\/+|\/+$/g, "");
  if (rest === "") return { art: "wurzel", href: BASIS };
  if (rest === "kontakte") return { art: "buch", href: BUCH };
  const karte = /^kontakte\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.vcf$/i.exec(rest);
  return karte ? { art: "karte", href: kartenHref(karte[1]!.toLowerCase()) } : null;
}

const text = (status: number, body: string, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { ...DAV_HEADER, "Content-Type": "text/plain; charset=utf-8", ...headers } });

const xml = (status: number, body: string) =>
  new Response(body, { status, headers: { ...DAV_HEADER, "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "private, no-store" } });

const unbekannt = () => text(404, "Hier gibt es nichts.");

async function leseAnfrage(request: Request): Promise<XmlElement | null | Response> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return text(413, "Anfrage zu groß.");
  const body = await request.text();
  if (body.length > MAX_BODY) return text(413, "Anfrage zu groß.");
  try {
    return leseXml(body);
  } catch (error) {
    if (error instanceof DavXmlFehler) return text(400, `Kein gültiges XML: ${error.message}`);
    throw error;
  }
}

function eigenschaftenVon(ziel: Ziel, buch: Adressbuch): Map<string, string> | null {
  if (ziel.art === "wurzel") return wurzelEigenschaften();
  if (ziel.art === "buch") return buchEigenschaften(buch);
  const karte = buch.karten.get(ziel.href);
  return karte ? kartenEigenschaften(karte, false) : null;
}

async function propfind(request: Request, ziel: Ziel): Promise<Response> {
  const anfrage = await leseAnfrage(request);
  if (anfrage instanceof Response) return anfrage;
  const wahl = angefragt(anfrage);
  if (!wahl) return text(400, "Erwartet wird <D:propfind>.");
  const buch = await ladeAdressbuch();
  const eigene = eigenschaftenVon(ziel, buch);
  if (!eigene) return unbekannt();
  // Tiefe 0 nur das Ziel, sonst eine Ebene darunter; eine unendliche Tiefe gibt es ohne Unterordner nicht
  const tiefe0 = request.headers.get("depth")?.trim() === "0";
  const darunter: [string, Map<string, string>][] = tiefe0
    ? []
    : ziel.art === "wurzel"
      ? [[BUCH, buchEigenschaften(buch)]]
      : ziel.art === "buch"
        ? [...buch.karten.values()].map((karte): [string, Map<string, string>] => [karte.href, kartenEigenschaften(karte, false)])
        : [];
  return xml(207, multistatus([antwort(ziel.href, eigene, wahl), ...darunter.map(([href, eigenschaften]) => antwort(href, eigenschaften, wahl))]));
}

function wahlAusReport(report: XmlElement): Wahl {
  return (
    angefragt({
      ns: DAV,
      name: "propfind",
      text: "",
      children: report.children.filter((child) => child.ns === DAV && ["prop", "allprop", "propname"].includes(child.name)),
    }) ?? { art: "alle" }
  );
}

const kartenAntwort = (karte: Karte, wahl: Wahl) => antwort(karte.href, kartenEigenschaften(karte, true), wahl);

/** Pfad eines hrefs, auch wenn die App die ganze Adresse schickt */
function hrefPfad(href: string): string {
  const roh = href.trim();
  try {
    return /^https?:\/\//i.test(roh) ? new URL(roh).pathname : roh;
  } catch {
    return roh;
  }
}

function multiget(report: XmlElement, buch: Adressbuch): Response {
  const wahl = wahlAusReport(report);
  const antworten = report.children
    .filter((child) => child.ns === DAV && child.name === "href")
    .map((href): Antwort => {
      const ziel = zielVon(hrefPfad(href.text));
      const karte = ziel?.art === "karte" ? buch.karten.get(ziel.href) : undefined;
      return karte ? kartenAntwort(karte, wahl) : { href: href.text.trim(), gefunden: [], fehlend: [], status: "404 Not Found" };
    });
  return xml(207, multistatus(antworten));
}

/**
 * Abgleich nach RFC 6578. Haben führt keinen Verlauf: Bei leerem Token kommen alle Karten, beim aktuellen keine, bei
 * einem älteren alle Karten und dazu jede archivierte oder deaktivierte als 404. Die App vergleicht die ETags und holt nur
 * geänderte Karten. Ein fremdes Token bekommt 403 mit valid-sync-token, dann gleicht die App von vorn ab.
 */
function syncCollection(report: XmlElement, buch: Adressbuch): Response {
  const wahl = wahlAusReport(report);
  const token = (kind(report, DAV, "sync-token")?.text ?? "").trim();
  const aktuell = syncToken(buch);
  if (token && !token.startsWith(SYNC_PREFIX)) return xml(403, fehlerXml(DAV, "valid-sync-token"));
  if (token === aktuell) return xml(207, multistatus([], aktuell));
  const karten = [...buch.karten.values()].map((karte) => kartenAntwort(karte, wahl));
  const entfernt = token ? buch.entfernt.map((href): Antwort => ({ href, gefunden: [], fehlend: [], status: "404 Not Found" })) : [];
  return xml(207, multistatus([...karten, ...entfernt], aktuell));
}

async function report(request: Request, ziel: Ziel): Promise<Response> {
  const anfrage = await leseAnfrage(request);
  if (anfrage instanceof Response) return anfrage;
  if (!anfrage) return text(400, "Erwartet wird ein REPORT im Body.");
  const multigetAnfrage = anfrage.ns === CARDDAV && anfrage.name === "addressbook-multiget";
  const syncAnfrage = anfrage.ns === DAV && anfrage.name === "sync-collection";
  if (ziel.art !== "buch" || !(multigetAnfrage || syncAnfrage)) return xml(403, fehlerXml(DAV, "supported-report"));
  const buch = await ladeAdressbuch();
  return multigetAnfrage ? multiget(anfrage, buch) : syncCollection(anfrage, buch);
}

async function get(request: Request, ziel: Ziel, head: boolean): Promise<Response> {
  if (ziel.art !== "karte") return text(200, head ? "" : "Adressbuch aus Haben per CardDAV, nur zum Lesen.");
  const karte = (await ladeAdressbuch()).karten.get(ziel.href);
  if (!karte) return unbekannt();
  const headers = { ...DAV_HEADER, ETag: karte.etag, "Content-Type": "text/vcard; charset=utf-8", "Cache-Control": "private, no-cache" };
  const bekannt = (request.headers.get("if-none-match") ?? "").split(",").map((etag) => etag.trim());
  if (bekannt.includes(karte.etag) || bekannt.includes("*")) return new Response(null, { status: 304, headers });
  return new Response(head ? null : karte.vcard, { status: 200, headers });
}

async function beantworte(request: Request, methode: string, ziel: Ziel): Promise<Response> {
  if (methode === "PROPFIND") return propfind(request, ziel);
  if (methode === "REPORT") return report(request, ziel);
  return get(request, ziel, methode === "HEAD");
}

async function verarbeite(request: Request): Promise<Response> {
  const methode = request.method.toUpperCase();
  // Ohne Anmeldung: Apps fragen so, was der Server kann, bevor sie Zugangsdaten schicken
  if (methode === "OPTIONS") return text(200, "", { Allow: ERLAUBT });
  const access = await authenticateBasicToken(request);
  if (!access) {
    return text(401, "Anmeldung mit einem API-Token aus Haben als Passwort nötig (Einstellungen › KI-Assistenten und API).", {
      "WWW-Authenticate": 'Basic realm="Haben", charset="UTF-8"',
    });
  }
  if (!hasScope(access.scopes, "adressbuch:lesen")) return text(403, "Dem Token fehlt das Recht adressbuch:lesen.");
  if (rateLimited(access.tokenId)) return text(429, "Zu viele Anfragen, bitte kurz warten.", { "Retry-After": "60" });

  const started = performance.now();
  const ziel = zielVon(new URL(request.url).pathname);
  const response = !ziel
    ? unbekannt()
    : ["PROPFIND", "REPORT", "GET", "HEAD"].includes(methode)
      ? await beantworte(request, methode, ziel)
      : ["PUT", "DELETE", "PROPPATCH", "MKCOL", "COPY", "MOVE", "POST", "PATCH", "LOCK", "UNLOCK", "ACL"].includes(methode)
        ? text(403, NUR_LESEN)
        : text(405, `${methode} ist hier nicht erlaubt.`, { Allow: ERLAUBT });
  await recordMcpCall(access, `CardDAV ${methode}`, response.status < 400, performance.now() - started).catch((error: unknown) => console.error(error));
  return response;
}

/** Eine Anfrage an /api/carddav/… */
export function handleCardDavRequest(request: Request): Promise<Response> {
  return withLogComponent("carddav", () => verarbeite(request));
}

/** /.well-known/carddav (RFC 6764): Adressbuch-Apps finden so das Adressbuch, wenn nur der Server angegeben ist */
export const handleWellKnown = () => new Response(null, { status: 301, headers: { Location: BASIS } });
