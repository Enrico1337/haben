import { XMLParser, XMLValidator } from "fast-xml-parser";
import { UserError } from "../../errors.ts";

/*
 * XML für WebDAV (RFC 4918), so weit das Adressbuch es braucht: Anfragen von PROPFIND und REPORT lesen, Multistatus
 * schreiben. Das Parsen übernimmt fast-xml-parser mit abgeschalteter Entitäten-Auflösung und begrenzter Tiefe; hier liegen
 * nur das Ablehnen von DTDs, die Namensraum-Auflösung auf Präfix-Ebene, die fünf Standard-Entitäten und das Schreiben von
 * Multistatus.
 */

export const DAV = "DAV:";
export const CARDDAV = "urn:ietf:params:xml:ns:carddav";
export const CALENDARSERVER = "http://calendarserver.org/ns/";

/** Kürzel im Multistatus; ein unbekannter Namensraum bekommt x0, x1, … */
const PRAEFIXE: Record<string, string> = { [DAV]: "D", [CARDDAV]: "C", [CALENDARSERVER]: "CS" };

export interface XmlElement {
  ns: string;
  name: string;
  children: XmlElement[];
  text: string;
}

export class DavXmlFehler extends UserError {}

const ENTITAETEN: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Zeichen, die XML 1.0 erlaubt (Abschnitt 2.2, Char) */
const erlaubt = (code: number) =>
  code === 0x9 ||
  code === 0xa ||
  code === 0xd ||
  (code >= 0x20 && code <= 0xd7ff) ||
  (code >= 0xe000 && code <= 0xfffd) ||
  (code >= 0x10000 && code <= 0x10ffff);

const NICHT_XML = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

/** Text ohne die Zeichen, die XML nicht erlaubt: Eines davon in einem Kontakt machte die ganze Antwort ungültig */
export const nurXmlZeichen = (text: string) => text.replace(NICHT_XML, "");

function entitaeten(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z_][a-zA-Z0-9._-]*);/g, (ganz, name: string) => {
    if (name.startsWith("#")) {
      const code = name.startsWith("#x") ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
      if (!erlaubt(code)) throw new DavXmlFehler(`Ungültiges Zeichen ${ganz}`);
      return String.fromCodePoint(code);
    }
    if (!Object.hasOwn(ENTITAETEN, name)) throw new DavXmlFehler(`Unbekannte Entität ${ganz}`);
    return ENTITAETEN[name]!;
  });
}

// Namen nur aus ASCII: Mehr brauchen DAV-Eigenschaften nicht, und so steht jeder Name unverändert im Multistatus
const QNAME = /^[A-Za-z_][A-Za-z0-9_.-]*(?::[A-Za-z_][A-Za-z0-9_.-]*)?$/;
const DTD = /<!(?:DOCTYPE|ENTITY|ELEMENT|ATTLIST|NOTATION)\b/i;
const kurz = (text: string) => text.slice(0, 40);

/** Ein multiget von 1 MB nennt rund 12.000 Karten mit je zwei Tags; mehr weist der Leser vor dem Parsen ab */
const MAX_TAGS = 50_000;
/** Echte WebDAV-Anfragen sind unter 10 Ebenen tief; die Grenze schützt vor Stack-Überlauf */
const MAX_TIEFE = 64;

type Knoten = Record<string, unknown>;

/** Verketteter Namensraum-Scope: O(1) je Deklaration ohne Kopie, Suche höchstens MAX_TIEFE Schritte */
interface Scope {
  eigen: ReadonlyMap<string, string>;
  eltern?: Scope;
}

function sucheNamensraum(scope: Scope | undefined, praefix: string): string | undefined {
  if (!scope) return undefined;
  return scope.eigen.has(praefix) ? scope.eigen.get(praefix) : sucheNamensraum(scope.eltern, praefix);
}

const xmlParser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  processEntities: false,
  htmlEntities: false,
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  commentPropName: "#comment",
  cdataPropName: "#cdata",
  maxNestedTags: MAX_TIEFE,
});

const knotenName = (knoten: Knoten) => Object.keys(knoten).find((schluessel) => schluessel !== ":@");

function cdataText(wert: unknown): string {
  return Array.isArray(wert) ? wert.map((teil) => String((teil as Knoten)["#text"] ?? "")).join("") : "";
}

function knotenZuElement(knoten: Knoten, scope?: Scope): XmlElement {
  const qname = knotenName(knoten);
  if (!qname || !QNAME.test(qname)) throw new DavXmlFehler(`Ungültiger Elementname ${kurz(qname ?? "")}`);
  const attribute = (knoten[":@"] ?? {}) as Record<string, unknown>;
  const deklariert = Object.entries(attribute).flatMap(([attribut, wert]): [string, string][] => {
    const praefix = attribut === "xmlns" ? "" : attribut.startsWith("xmlns:") ? attribut.slice(6) : null;
    if (praefix === null) return [];
    const uri = entitaeten(String(wert ?? ""));
    if (praefix && !uri) throw new DavXmlFehler(`Leerer Namensraum für Präfix ${kurz(praefix)}`);
    return [[praefix, uri]];
  });
  const naechsterScope: Scope | undefined = deklariert.length > 0 ? { eigen: new Map(deklariert), eltern: scope } : scope;
  const doppelpunkt = qname.indexOf(":");
  const praefix = doppelpunkt < 0 ? "" : qname.slice(0, doppelpunkt);
  const ns = sucheNamensraum(naechsterScope, praefix);
  if (ns === undefined && praefix) throw new DavXmlFehler(`Namensraum ${kurz(praefix)} nicht deklariert`);

  const rohKinder = Array.isArray(knoten[qname]) ? (knoten[qname] as Knoten[]) : [];
  const textTeile: string[] = [];
  const children: XmlElement[] = [];
  for (const kindKnoten of rohKinder) {
    const name = knotenName(kindKnoten);
    if (!name || name === "#comment" || name.startsWith("?")) continue;
    if (name === "#text") textTeile.push(entitaeten(String(kindKnoten["#text"] ?? "")));
    else if (name === "#cdata") textTeile.push(cdataText(kindKnoten["#cdata"]));
    else children.push(knotenZuElement(kindKnoten, naechsterScope));
  }
  return { ns: ns ?? "", name: qname.slice(doppelpunkt + 1), children, text: textTeile.join("") };
}

/** Wurzelelement einer Anfrage; null bei leerem Body. Wirft DavXmlFehler, wenn der Body kein wohlgeformtes XML ist. */
export function leseXml(body: string): XmlElement | null {
  if (!body.trim()) return null;
  if (body.split("<").length - 1 > MAX_TAGS) throw new DavXmlFehler("Zu viele Elemente");
  if (DTD.test(body)) throw new DavXmlFehler("DTD und Deklarationen sind nicht erlaubt");
  const pruefung = XMLValidator.validate(body, { allowBooleanAttributes: false });
  if (pruefung !== true) throw new DavXmlFehler(pruefung.err.msg.slice(0, 200));
  const geparst = (() => {
    try {
      return xmlParser.parse(body) as Knoten[];
    } catch (error) {
      throw new DavXmlFehler(error instanceof Error ? error.message.slice(0, 200) : "Ungültiges XML");
    }
  })();
  const wurzeln: Knoten[] = [];
  for (const knoten of geparst) {
    const name = knotenName(knoten);
    if (!name || name === "#comment" || name.startsWith("?")) continue;
    if (name === "#text") {
      if (String(knoten["#text"] ?? "").trim()) throw new DavXmlFehler("Text außerhalb des Wurzelelements");
      continue;
    }
    if (name === "#cdata") throw new DavXmlFehler("Text außerhalb des Wurzelelements");
    wurzeln.push(knoten);
  }
  if (wurzeln.length !== 1) throw new DavXmlFehler(wurzeln.length === 0 ? "XML unvollständig" : "Mehr als ein Wurzelelement");
  return knotenZuElement(wurzeln[0]!);
}

export const ist = (element: XmlElement | undefined, ns: string, name: string) => element?.ns === ns && element.name === name;

export const kind = (element: XmlElement, ns: string, name: string) => element.children.find((child) => ist(child, ns, name));

/** Eigenschaft in Clark-Schreibweise, etwa {DAV:}getetag */
export const clark = (ns: string, name: string) => `{${ns}}${name}`;

export function escapeXml(text: string): string {
  return nurXmlZeichen(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Eigenschaft für eine Antwort: Name in Clark-Schreibweise und fertiges XML des Inhalts (leer = leeres Element) */
export interface Eigenschaft {
  name: string;
  inhalt: string;
}

export interface Antwort {
  href: string;
  gefunden: Eigenschaft[];
  /** Angefragt, aber hier nicht vorhanden: kommt als 404 zurück, wie RFC 4918 es für unbekannte Eigenschaften verlangt */
  fehlend: string[];
  /** Statt der Eigenschaften nur ein Status, etwa 404 für eine entfernte Karte */
  status?: string;
}

function teileClark(eigenschaft: string): { ns: string; name: string } {
  // Von hinten: Der Name enthält nie „}“, ein Namensraum aus der Anfrage schon
  const ende = eigenschaft.lastIndexOf("}");
  return { ns: eigenschaft.slice(1, ende), name: eigenschaft.slice(ende + 1) };
}

function elementXml(eigenschaft: string, inhalt: string, praefixe: Map<string, string>): string {
  const { ns, name } = teileClark(eigenschaft);
  // Ein Präfix lässt sich nicht an den leeren Namensraum binden; solche Eigenschaften stehen ohne Präfix mit xmlns=""
  const [offen, zu] = ns === "" ? [`${name} xmlns=""`, name] : [`${praefixe.get(ns)}:${name}`, `${praefixe.get(ns)}:${name}`];
  return inhalt ? `<${offen}>${inhalt}</${zu}>` : `<${offen}/>`;
}

const propstat = (eigenschaften: string[], status: string) =>
  `<D:propstat><D:prop>${eigenschaften.join("")}</D:prop><D:status>HTTP/1.1 ${status}</D:status></D:propstat>`;

/** Antwort 207 Multistatus; Namensräume angefragter fremder Eigenschaften werden an der Wurzel deklariert */
export function multistatus(antworten: Antwort[], syncToken?: string): string {
  const fremde = [...new Set(antworten.flatMap((antwort) => [...antwort.gefunden.map((e) => e.name), ...antwort.fehlend].map((e) => teileClark(e).ns)))].filter(
    // Object.hasOwn: Ein angefragter Namensraum wie „constructor“ ist kein eigener Schlüssel von PRAEFIXE
    (ns) => ns !== "" && !Object.hasOwn(PRAEFIXE, ns),
  );
  const praefixe = new Map([...Object.entries(PRAEFIXE), ...fremde.map((ns, index): [string, string] => [ns, `x${index}`])]);
  const deklarationen = [...praefixe].map(([ns, praefix]) => ` xmlns:${praefix}="${escapeXml(ns)}"`).join("");
  const responses = antworten.map((antwort) => {
    const inhalt = antwort.status
      ? `<D:status>HTTP/1.1 ${antwort.status}</D:status>`
      : [
          antwort.gefunden.length > 0
            ? propstat(
                antwort.gefunden.map((e) => elementXml(e.name, e.inhalt, praefixe)),
                "200 OK",
              )
            : "",
          antwort.fehlend.length > 0
            ? propstat(
                antwort.fehlend.map((e) => elementXml(e, "", praefixe)),
                "404 Not Found",
              )
            : "",
        ].join("");
    return `<D:response><D:href>${escapeXml(antwort.href)}</D:href>${inhalt}</D:response>`;
  });
  const token = syncToken === undefined ? "" : `<D:sync-token>${escapeXml(syncToken)}</D:sync-token>`;
  return `<?xml version="1.0" encoding="utf-8"?>\n<D:multistatus${deklarationen}>${responses.join("")}${token}</D:multistatus>`;
}

/** Fehler nach RFC 4918, Abschnitt 16, etwa <D:valid-sync-token/> */
export function fehlerXml(ns: string, name: string): string {
  const praefix = PRAEFIXE[ns] ?? "D";
  return `<?xml version="1.0" encoding="utf-8"?>\n<D:error xmlns:D="DAV:" xmlns:C="${CARDDAV}"><${praefix}:${name}/></D:error>`;
}
