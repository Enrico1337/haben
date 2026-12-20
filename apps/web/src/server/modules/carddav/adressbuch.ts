import { createHash } from "node:crypto";
import { kontaktwege } from "@haben/core";
import { listAllContactPersons, listContacts } from "../stammdaten/index.ts";
import { kontaktKarte, personKarte } from "./vcard.ts";

/*
 * Das Adressbuch aus der Datenbank, höchstens zehn Sekunden alt (ladeAdressbuch): eine Karte je aktivem Kontakt (ohne Sammelkontakte) und je aktivem
 * Ansprechpartner eines solchen Kontakts. Haben löscht weder Kontakte noch Ansprechpartner, es archiviert und deaktiviert
 * nur (Trigger contacts_no_delete in drizzle/0003 und contact_persons_no_delete in drizzle/0207); so kennt das
 * Adressbuch jede Karte, die ein Handy noch haben kann, und meldet sie beim Abgleich als entfernt.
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

/**
 * Kontakte und Ansprechpartner kommen aus zwei Abfragen, die gleichzeitig laufen, ohne gemeinsamen Schnappschuss. Legt
 * jemand genau dazwischen einen Kontakt samt Ansprechpartner an, meldet ein Abgleich den neuen Ansprechpartner einmal als
 * entfernt; der nächste bringt ihn zurück, weil sich mit dem Stand auch das Sync-Token ändert. Bewusst so gelassen.
 */
async function baueAdressbuch(): Promise<Adressbuch> {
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

/**
 * Ein Abgleich besteht aus vielen kleinen Anfragen, DAVx⁵ etwa holt je zehn Karten pro multiget. Damit nicht jede das
 * ganze Adressbuch neu baut, gilt ein gebautes zehn Sekunden; gleichzeitige Anfragen warten auf denselben Bau. Eine
 * Änderung in Haben kommt so höchstens zehn Sekunden später an. Verpasst wird nichts: Sync-Token und CTag sind ein Hash
 * über den Inhalt, nicht über die Zeit.
 */
const GUELTIG_MS = 10_000;
const gebaut = new Map<"adressbuch", { seit: number; buch: Promise<Adressbuch> }>();

export function ladeAdressbuch(now = Date.now()): Promise<Adressbuch> {
  const vorhanden = gebaut.get("adressbuch");
  const alter = vorhanden ? now - vorhanden.seit : Number.POSITIVE_INFINITY;
  // Eine zurückgestellte Uhr macht das Alter negativ; dann gilt das Gebaute nicht mehr
  if (vorhanden && alter >= 0 && alter < GUELTIG_MS) return vorhanden.buch;
  const buch = baueAdressbuch();
  const eintrag = { seit: now, buch };
  gebaut.set("adressbuch", eintrag);
  // Ein gescheiterter Bau bleibt nicht liegen, die nächste Anfrage versucht es neu
  buch.catch(() => {
    if (gebaut.get("adressbuch") === eintrag) gebaut.delete("adressbuch");
  });
  return buch;
}

export function vergissAdressbuchFuerTests() {
  gebaut.clear();
}
