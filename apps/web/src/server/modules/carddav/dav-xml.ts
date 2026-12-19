/*
 * XML für WebDAV (RFC 4918), so weit das Adressbuch es braucht: Anfragen von PROPFIND und REPORT lesen, Multistatus
 * schreiben. Ein eigener kleiner Leser statt einer Bibliothek: Gebraucht werden nur Elementnamen mit Namensraum und Text,
 * keine DTD und keine Entitäten außer den fünf vordefinierten und Zeichenreferenzen.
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

export class DavXmlFehler extends Error {}

const ENTITAETEN: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function entitaeten(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (ganz, name: string) => {
    if (name.startsWith("#")) {
      const code = name.startsWith("#x") ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
      if (code > 0x10ffff) throw new DavXmlFehler(`Ungültiges Zeichen ${ganz}`);
      return String.fromCodePoint(code);
    }
    const zeichen = ENTITAETEN[name];
    if (zeichen === undefined) throw new DavXmlFehler(`Unbekannte Entität ${ganz}`);
    return zeichen;
  });
}

interface Offen {
  element: XmlElement;
  qname: string;
  namensraeume: Map<string, string>;
}

function oeffne(tag: string, eltern: Offen | undefined): Offen {
  const [, qname = "", rest = ""] = /^<\s*([^\s/>]+)([\s\S]*?)\/?\s*>$/.exec(tag) ?? [];
  const namensraeume = new Map(eltern?.namensraeume ?? []);
  for (const [, attribut = "", , doppelt, einfach] of rest.matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    const wert = entitaeten(doppelt ?? einfach ?? "");
    if (attribut === "xmlns") namensraeume.set("", wert);
    else if (attribut.startsWith("xmlns:")) namensraeume.set(attribut.slice(6), wert);
  }
  const doppelpunkt = qname.indexOf(":");
  const praefix = doppelpunkt < 0 ? "" : qname.slice(0, doppelpunkt);
  const ns = namensraeume.get(praefix);
  if (ns === undefined && praefix) throw new DavXmlFehler(`Namensraum ${praefix} nicht deklariert`);
  return { element: { ns: ns ?? "", name: qname.slice(doppelpunkt + 1), children: [], text: "" }, qname, namensraeume };
}

/** Wurzelelement einer Anfrage; null bei leerem Body. Wirft DavXmlFehler, wenn der Body kein wohlgeformtes XML ist. */
export function leseXml(body: string): XmlElement | null {
  if (!body.trim()) return null;
  if (/<!DOCTYPE/i.test(body)) throw new DavXmlFehler("DTD nicht erlaubt");
  const offen: Offen[] = [];
  const wurzeln: XmlElement[] = [];
  const teile = body.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+/g);
  for (const [teil, cdata] of teile) {
    const aktuell = offen[offen.length - 1];
    if (teil.startsWith("<!--") || teil.startsWith("<?")) continue;
    if (cdata !== undefined) {
      if (aktuell) aktuell.element.text += cdata;
    } else if (teil.startsWith("</")) {
      const qname = teil.slice(2, -1).trim();
      if (!aktuell || aktuell.qname !== qname) throw new DavXmlFehler(`Unerwartetes Ende ${qname}`);
      offen.pop();
    } else if (teil.startsWith("<")) {
      const neu = oeffne(teil, aktuell);
      if (aktuell) aktuell.element.children.push(neu.element);
      else if (wurzeln.length > 0) throw new DavXmlFehler("Mehr als ein Wurzelelement");
      else wurzeln.push(neu.element);
      if (!teil.endsWith("/>")) offen.push(neu);
    } else if (aktuell) aktuell.element.text += entitaeten(teil);
    else if (teil.trim()) throw new DavXmlFehler("Text außerhalb des Wurzelelements");
  }
  if (offen.length > 0 || wurzeln.length === 0) throw new DavXmlFehler("XML unvollständig");
  return wurzeln[0]!;
}

export const ist = (element: XmlElement | undefined, ns: string, name: string) => element?.ns === ns && element.name === name;

export const kind = (element: XmlElement, ns: string, name: string) => element.children.find((child) => ist(child, ns, name));

/** Eigenschaft in Clark-Schreibweise, etwa {DAV:}getetag */
export const clark = (ns: string, name: string) => `{${ns}}${name}`;

export function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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
  const ende = eigenschaft.indexOf("}");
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
    (ns) => ns !== "" && !(ns in PRAEFIXE),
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
