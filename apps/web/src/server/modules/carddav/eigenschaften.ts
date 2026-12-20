import { BASIS, type Adressbuch, type Karte } from "./adressbuch.ts";
import { CALENDARSERVER, CARDDAV, clark, DAV, escapeXml, ist, kind, type Antwort, type XmlElement } from "./dav-xml.ts";

/*
 * Eigenschaften (WebDAV-Properties) von Wurzel, Adressbuch und Karte, wie Adressbuch-Apps sie beim Einrichten und
 * Abgleichen abfragen. Was hier fehlt, beantwortet der Multistatus mit 404 für genau diese Eigenschaft.
 */

/** Ein Sync-Token muss eine URI sein (RFC 6578, Abschnitt 3.2); hinten steht der Stand des Adressbuchs */
export const SYNC_PREFIX = "https://haben.app/ns/sync/";

export const syncToken = (buch: Adressbuch) => `${SYNC_PREFIX}${buch.stand}`;

const href = (pfad: string) => `<D:href>${escapeXml(pfad)}</D:href>`;

/** Nur lesen: ein leerer privilege-set ließe manche Apps gar nicht zugreifen */
const NUR_LESEN = "<D:privilege><D:read/></D:privilege>";

const gemeinsam = (): [string, string][] => [
  [clark(DAV, "current-user-principal"), href(BASIS)],
  [clark(DAV, "current-user-privilege-set"), NUR_LESEN],
];

/** /api/carddav/: Principal des Token-Inhabers und zugleich Heimat des einen Adressbuchs */
export function wurzelEigenschaften(): Map<string, string> {
  return new Map([
    ...gemeinsam(),
    [clark(DAV, "resourcetype"), "<D:collection/><D:principal/>"],
    [clark(DAV, "displayname"), "Haben"],
    [clark(DAV, "principal-URL"), href(BASIS)],
    [clark(DAV, "principal-collection-set"), href(BASIS)],
    [clark(CARDDAV, "addressbook-home-set"), href(BASIS)],
  ]);
}

export function buchEigenschaften(buch: Adressbuch): Map<string, string> {
  return new Map([
    ...gemeinsam(),
    [clark(DAV, "resourcetype"), "<D:collection/><C:addressbook/>"],
    [clark(DAV, "displayname"), "Haben"],
    [clark(DAV, "owner"), href(BASIS)],
    [clark(CARDDAV, "addressbook-description"), "Kontakte und Ansprechpartner aus Haben, nur zum Lesen"],
    [clark(CARDDAV, "supported-address-data"), '<C:address-data-type content-type="text/vcard" version="3.0"/>'],
    [
      clark(DAV, "supported-report-set"),
      "<D:supported-report><D:report><C:addressbook-multiget/></D:report></D:supported-report>" +
        "<D:supported-report><D:report><D:sync-collection/></D:report></D:supported-report>",
    ],
    [clark(DAV, "sync-token"), escapeXml(syncToken(buch))],
    // CTag aus der Erweiterung von Apples Calendar Server (caldav-ctag-02 auf calendarserver.org); iOS und macOS fragen
    // es auch bei Adressbüchern, um zu sehen, ob sich etwas geändert hat
    [clark(CALENDARSERVER, "getctag"), escapeXml(buch.stand)],
  ]);
}

/** Die Karte selbst (address-data) nur im REPORT, wie RFC 6352 es vorsieht; PROPFIND liefert ETags zum Vergleichen */
export function kartenEigenschaften(karte: Karte, mitKarte: boolean): Map<string, string> {
  return new Map([
    ...gemeinsam(),
    [clark(DAV, "resourcetype"), ""],
    [clark(DAV, "getetag"), escapeXml(karte.etag)],
    [clark(DAV, "getcontenttype"), "text/vcard; charset=utf-8"],
    [clark(DAV, "getcontentlength"), String(Buffer.byteLength(karte.vcard, "utf8"))],
    ...(mitKarte ? [[clark(CARDDAV, "address-data"), escapeXml(karte.vcard)] as [string, string]] : []),
  ]);
}

export type Wahl = { art: "alle" } | { art: "namen" } | { art: "auswahl"; namen: string[] };

/** Mehr fragt keine Adressbuch-App an; ein längeres prop vervielfachte nur die Antwort, einmal je Karte */
export const MAX_EIGENSCHAFTEN = 100;
/**
 * Dasselbe für die Länge: Unbekannte Namen wiederholt die Antwort je Karte als 404. Ein iPhone mit iOS 27 fragte im Test höchstens
 * 19 Namen mit zusammen knapp 600 Zeichen an (Clark-Schreibweise, {Namensraum}Name).
 */
export const MAX_NAMENSZEICHEN = 5_000;

/** Gehört nicht in allprop (RFC 6578, Abschnitt 4); nur wer es nennt, bekommt es */
const NICHT_IN_ALLPROP = new Set([clark(DAV, "sync-token")]);

/** Was ein PROPFIND verlangt; ein leerer Body heißt allprop (RFC 4918, 9.1). Null, wenn der Body kein propfind ist. */
export function angefragt(anfrage: XmlElement | null): Wahl | null {
  if (!anfrage) return { art: "alle" };
  if (!ist(anfrage, DAV, "propfind")) return null;
  const prop = kind(anfrage, DAV, "prop");
  if (prop) return { art: "auswahl", namen: [...new Set(prop.children.map((eigenschaft) => clark(eigenschaft.ns, eigenschaft.name)))] };
  if (kind(anfrage, DAV, "propname")) return { art: "namen" };
  return kind(anfrage, DAV, "allprop") ? { art: "alle" } : null;
}

export function antwort(pfad: string, eigenschaften: Map<string, string>, wahl: Wahl): Antwort {
  if (wahl.art === "alle") {
    const gefunden = [...eigenschaften].filter(([name]) => !NICHT_IN_ALLPROP.has(name)).map(([name, inhalt]) => ({ name, inhalt }));
    return { href: pfad, gefunden, fehlend: [] };
  }
  if (wahl.art === "namen") return { href: pfad, gefunden: [...eigenschaften.keys()].map((name) => ({ name, inhalt: "" })), fehlend: [] };
  return {
    href: pfad,
    gefunden: wahl.namen.filter((name) => eigenschaften.has(name)).map((name) => ({ name, inhalt: eigenschaften.get(name)! })),
    fehlend: wahl.namen.filter((name) => !eigenschaften.has(name)),
  };
}
