import { UserError } from "../../errors.ts";

/*
 * XML für WebDAV (RFC 4918), so weit das Adressbuch es braucht: Anfragen von PROPFIND und REPORT lesen, Multistatus
 * schreiben. Ein eigener kleiner Leser statt einer Bibliothek: Gebraucht werden nur Elementnamen mit Namensraum und Text,
 * keine DTD und keine Entitäten außer den fünf vordefinierten und Zeichenreferenzen. Der Leser geht den Body einmal von
 * vorn nach hinten durch und prüft jedes Tag mit einem verankerten Muster; so bleibt die Zeit linear in der Länge des
 * Bodys, auch bei absichtlich kaputtem XML.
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
  return text.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{1,8});/g, (ganz, name: string) => {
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
const NAME = "[A-Za-z_][A-Za-z0-9_.-]*";
const QNAME = `${NAME}(?::${NAME})?`;
const START = new RegExp(`^<(${QNAME})`);
const ENDE = new RegExp(`^</(${QNAME})\\s*>$`);
const ATTRIBUT = new RegExp(`\\s+(${QNAME})\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "gy");
const SCHLUSS = /^\s*(\/?)>$/;
const kurz = (text: string) => text.slice(0, 40);

/** Kein Tag einer DAV-Anfrage ist so lang, auch nicht die Wurzel mit allen Namensräumen */
const MAX_TAG_LAENGE = 10_000;
/** Ein multiget von 1 MB nennt rund 12.000 Karten mit je zwei Tags; jedes Tag kostet ein Objekt, mehr weist der Leser vorher ab */
const MAX_TAGS = 50_000;

interface Offen {
  element: XmlElement;
  qname: string;
  /** Präfixe, die dieses Element deklariert; beim Schließen fallen ihre Bindungen weg */
  deklariert: string[];
}

interface Leser {
  body: string;
  /** Offene Elemente von außen nach innen; ganz unten das Dokument selbst, dessen einziges Kind die Wurzel wird */
  offen: Offen[];
  /** Je Präfix die Namensräume von außen nach innen, der innerste gilt; "" ist der Standard-Namensraum */
  bindungen: Map<string, string[]>;
  /** Sucht die Zeichen, an denen ein Tag endet oder ein Wert in Anführungszeichen beginnt */
  grenzen: RegExp;
}

function oeffne(leser: Leser, roh: string): { neu: Offen; leer: boolean } {
  const qname = START.exec(roh)?.[1];
  if (!qname) throw new DavXmlFehler("Ungültiger Elementname");
  const rest = roh.slice(qname.length + 1);
  const attribute = [...rest.matchAll(ATTRIBUT)];
  const schluss = SCHLUSS.exec(rest.slice(attribute.reduce((summe, treffer) => summe + treffer[0].length, 0)));
  if (!schluss) throw new DavXmlFehler(`Ungültiges Tag <${kurz(qname)}>`);
  const deklariert = attribute.flatMap(([, attribut = "", doppelt, einfach]): [string, string][] => {
    const praefix = attribut === "xmlns" ? "" : attribut.startsWith("xmlns:") ? attribut.slice(6) : null;
    return praefix === null ? [] : [[praefix, entitaeten(doppelt ?? einfach ?? "")]];
  });
  for (const [praefix, uri] of deklariert) {
    const stapel = leser.bindungen.get(praefix);
    if (stapel) stapel.push(uri);
    else leser.bindungen.set(praefix, [uri]);
  }
  const doppelpunkt = qname.indexOf(":");
  const praefix = doppelpunkt < 0 ? "" : qname.slice(0, doppelpunkt);
  const ns = leser.bindungen.get(praefix)?.at(-1);
  if (ns === undefined && praefix) throw new DavXmlFehler(`Namensraum ${kurz(praefix)} nicht deklariert`);
  const element = { ns: ns ?? "", name: qname.slice(doppelpunkt + 1), children: [], text: "" };
  return { neu: { element, qname, deklariert: deklariert.map(([p]) => p) }, leer: schluss[1] === "/" };
}

/** Index hinter dem „>“ des Tags, das bei `stelle` beginnt; ein Wert in Anführungszeichen darf „>“ enthalten */
function tagEnde(leser: Leser, stelle: number): number {
  // let: Stelle der Suche; sie springt hinter jeden Wert in Anführungszeichen, bis das „>“ kommt
  let suche = stelle + 1;
  for (;;) {
    leser.grenzen.lastIndex = suche;
    const treffer = leser.grenzen.exec(leser.body);
    if (!treffer || treffer[0] === "<") throw new DavXmlFehler("Tag ohne Ende");
    if (treffer[0] === ">") return treffer.index + 1;
    suche = bisHinter(leser, treffer[0], treffer.index + 1, "Wert");
  }
}

/** Index hinter `ende` ab `von`; wirft, wenn es fehlt */
function bisHinter(leser: Leser, ende: string, von: number, was: string): number {
  const stelle = leser.body.indexOf(ende, von);
  if (stelle < 0) throw new DavXmlFehler(`${was} ohne Ende`);
  return stelle + ende.length;
}

function leseTag(leser: Leser, stelle: number): number {
  const { offen } = leser;
  const aktuell = offen[offen.length - 1]!;
  const ende = tagEnde(leser, stelle);
  if (ende - stelle > MAX_TAG_LAENGE) throw new DavXmlFehler("Tag zu lang");
  const roh = leser.body.slice(stelle, ende);
  if (roh.startsWith("</")) {
    const qname = ENDE.exec(roh)?.[1];
    if (offen.length === 1 || aktuell.qname !== qname) throw new DavXmlFehler(`Unerwartetes Ende ${kurz(qname ?? "")}`);
    for (const praefix of aktuell.deklariert) leser.bindungen.get(praefix)?.pop();
    offen.pop();
  } else {
    if (offen.length === 1 && aktuell.element.children.length > 0) throw new DavXmlFehler("Mehr als ein Wurzelelement");
    const { neu, leer } = oeffne(leser, roh);
    aktuell.element.children.push(neu.element);
    if (leer) for (const praefix of neu.deklariert) leser.bindungen.get(praefix)?.pop();
    else offen.push(neu);
  }
  return ende;
}

/** Liest ab `stelle` ein Stück (Text, Kommentar, CDATA, Tag), hängt es an und gibt die Stelle dahinter zurück */
function schritt(leser: Leser, stelle: number): number {
  const { body, offen } = leser;
  const aktuell = offen[offen.length - 1]!;
  const imDokument = offen.length === 1;
  if (body[stelle] !== "<") {
    const naechstes = body.indexOf("<", stelle);
    const ende = naechstes < 0 ? body.length : naechstes;
    const text = body.slice(stelle, ende);
    if (imDokument && text.trim()) throw new DavXmlFehler("Text außerhalb des Wurzelelements");
    if (!imDokument) aktuell.element.text += entitaeten(text);
    return ende;
  }
  if (body.startsWith("<!--", stelle)) return bisHinter(leser, "-->", stelle + 4, "Kommentar");
  if (body.startsWith("<?", stelle)) return bisHinter(leser, "?>", stelle + 2, "Verarbeitungsanweisung");
  if (body.startsWith("<![CDATA[", stelle)) {
    const ende = bisHinter(leser, "]]>", stelle + 9, "CDATA");
    if (imDokument) throw new DavXmlFehler("Text außerhalb des Wurzelelements");
    aktuell.element.text += body.slice(stelle + 9, ende - 3);
    return ende;
  }
  if (body.startsWith("<!", stelle)) throw new DavXmlFehler("DTD und Deklarationen sind nicht erlaubt");
  return leseTag(leser, stelle);
}

/** Wurzelelement einer Anfrage; null bei leerem Body. Wirft DavXmlFehler, wenn der Body kein wohlgeformtes XML ist. */
export function leseXml(body: string): XmlElement | null {
  if (!body.trim()) return null;
  if (body.split("<").length - 1 > MAX_TAGS) throw new DavXmlFehler("Zu viele Elemente");
  const dokument: Offen = { element: { ns: "", name: "", children: [], text: "" }, qname: "", deklariert: [] };
  const leser: Leser = { body, offen: [dokument], bindungen: new Map(), grenzen: /[<>"']/g };
  // let: Stelle des Lesers; jeder Schritt geht nach vorn, nie zurück
  let stelle = 0;
  while (stelle < body.length) stelle = schritt(leser, stelle);
  const wurzel = dokument.element.children[0];
  if (leser.offen.length > 1 || !wurzel) throw new DavXmlFehler("XML unvollständig");
  return wurzel;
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
