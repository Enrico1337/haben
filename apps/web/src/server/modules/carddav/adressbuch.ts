import { createHash } from "node:crypto";
import { kontaktwege } from "@haben/core";
import { listAllContactPersons, listContacts } from "../stammdaten/index.ts";
import { kontaktKarte, personKarte } from "./vcard.ts";

/*
 * Das Adressbuch, je Anfrage frisch aus der Datenbank: eine Karte je aktivem Kontakt (ohne Sammelkontakte) und je aktivem
 * Ansprechpartner eines solchen Kontakts. Haben löscht weder Kontakte noch Ansprechpartner, es archiviert und deaktiviert
 * nur; so kennt das Adressbuch jede Karte, die ein Handy noch haben kann, und meldet sie beim Abgleich als entfernt.
 */

export const BASIS = "/api/carddav/";
export const BUCH = `${BASIS}kontakte/`;

export interface Karte {
  href: string;
  /** Mit Anführungszeichen, wie im Header ETag */
  etag: string;
  vcard: string;
}

export interface Adressbuch {
  karten: Map<string, Karte>;
  /** hrefs von archivierten Kontakten, Sammelkontakten und deaktivierten Ansprechpartnern */
  entfernt: string[];
  /** Hash über alle hrefs und ETags: CTag und Kern des Sync-Tokens */
  stand: string;
}

const hash = (text: string) => createHash("sha256").update(text).digest("base64url").slice(0, 27);

export const kartenHref = (id: string) => `${BUCH}${id}.vcf`;

function karte(id: string, vcard: string): Karte {
  return { href: kartenHref(id), etag: `"${hash(vcard)}"`, vcard };
}

export async function ladeAdressbuch(): Promise<Adressbuch> {
  const [kontakte, personen] = await Promise.all([listContacts(true), listAllContactPersons()]);
  const aktiv = new Map(kontakte.filter((kontakt) => !kontakt.archivedAt && !kontakt.isSammelkontakt).map((kontakt) => [kontakt.id, kontakt]));
  const kontaktKarten = [...aktiv.values()].map((kontakt) => karte(kontakt.id, kontaktKarte({ ...kontakt, kommunikation: kontaktwege(kontakt) })));
  const personKarten = personen.flatMap((person) => {
    const firma = aktiv.get(person.contactId);
    return firma && !person.deactivatedAt ? [karte(person.id, personKarte({ ...person, firma: firma.name }))] : [];
  });
  const karten = new Map([...kontaktKarten, ...personKarten].map((eintrag) => [eintrag.href, eintrag]));
  const entfernt = [...kontakte.map((kontakt) => kartenHref(kontakt.id)), ...personen.map((person) => kartenHref(person.id))].filter(
    (href) => !karten.has(href),
  );
  const stand = hash(
    [...karten.values()]
      .map((eintrag) => `${eintrag.href} ${eintrag.etag}`)
      .sort()
      .join("\n"),
  );
  return { karten, entfernt, stand };
}
