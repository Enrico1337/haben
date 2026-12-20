import { faltZeile, textWert, type KommunikationEintrag } from "@haben/core";
import { nurXmlZeichen } from "./dav-xml.ts";

/*
 * Karten des Adressbuchs als vCard 3.0 (RFC 2426): Diese Version muss jede Adressbuch-App per CardDAV lesen können
 * (RFC 6352, Abschnitt 5.1). Ohne Zeitstempel, damit dieselben Daten dieselbe Karte und damit dasselbe ETag ergeben.
 */

export interface KontaktFuerKarte {
  id: string;
  name: string;
  kundennummer: string | null;
  adresszusatz: string;
  strasse: string;
  plz: string;
  ort: string;
  land: string;
  kommunikation: KommunikationEintrag[];
}

export interface PersonFuerKarte {
  id: string;
  name: string;
  email: string;
  telefon: string;
  funktion: string;
  /** Name des Kontakts, zu dem die Person gehört */
  firma: string;
}

/** Zweck einer Telefonnummer (KOMMUNIKATION_ZWECKE.telefon) als TYPE der vCard; so zeigt das Handy „Arbeit“, „Mobil“ usw. */
const TELEFON_TYPEN: Record<string, string> = { arbeit: "WORK,VOICE", mobil: "CELL,VOICE", privat: "HOME,VOICE", fax: "WORK,FAX" };

const laender = new Intl.DisplayNames(["de"], { type: "region" });

/** Ländername statt Code, wie ihn Adressbuch-Apps in der Anschrift zeigen */
const landName = (code: string) => (/^[A-Z]{2}$/.test(code) ? (laender.of(code) ?? code) : code);

/** Telefonnummern und Webseiten sind keine Textwerte (RFC 2426, 3.3.1 und 3.6.8): nichts maskieren, nur auf eine Zeile bringen */
const einzeilig = (value: string) => value.replace(/[\r\n]+/g, " ").trim();

const ohneDoppelte = (values: string[]) => [...new Set(values.map((value) => value.trim()).filter(Boolean))];

function karte(zeilen: (string | null)[]): string {
  const alle = ["BEGIN:VCARD", "VERSION:3.0", ...zeilen.filter((zeile): zeile is string => zeile !== null), "END:VCARD"];
  // Steuerzeichen aus Importen fallen weg, damit dieselbe Karte per GET und im XML von REPORT gleich lautet
  return `${alle.map((zeile) => faltZeile(nurXmlZeichen(zeile))).join("\r\n")}\r\n`;
}

function kontaktwegZeilen(kommunikation: KommunikationEintrag[]): string[] {
  const telefone = kommunikation.filter((eintrag) => eintrag.art === "telefon" && eintrag.wert.trim());
  const emails = ohneDoppelte(kommunikation.filter((eintrag) => eintrag.art === "email").map((eintrag) => eintrag.wert));
  const webseiten = ohneDoppelte(kommunikation.filter((eintrag) => eintrag.art === "webseite").map((eintrag) => eintrag.wert));
  return [
    ...telefone.map((eintrag) => `TEL;TYPE=${TELEFON_TYPEN[eintrag.zweck] ?? "VOICE"}:${einzeilig(eintrag.wert)}`),
    ...emails.map((adresse) => `EMAIL;TYPE=INTERNET,WORK:${textWert(adresse)}`),
    ...webseiten.map((adresse) => `URL:${einzeilig(adresse)}`),
  ];
}

function anschrift(kontakt: KontaktFuerKarte): string | null {
  if (![kontakt.adresszusatz, kontakt.strasse, kontakt.plz, kontakt.ort].some((teil) => teil.trim())) return null;
  // Postfach; Zusatz; Straße; Ort; Region; PLZ; Land
  const teile = ["", kontakt.adresszusatz, kontakt.strasse, kontakt.ort, "", kontakt.plz, landName(kontakt.land)];
  return `ADR;TYPE=WORK:${teile.map((teil) => textWert(teil.trim())).join(";")}`;
}

/**
 * Karte eines Kontakts. Haben führt den Namen in einem Feld, ohne Vor- und Nachname; als Firma (ORG mit
 * X-ABShowAs:COMPANY) zeigt das Handy ihn so, wie er in Haben steht. X-ABShowAs ist keine RFC, sondern die Kennzeichnung,
 * die die Kontakte-App von iOS und macOS selbst in exportierte Karten von Firmen schreibt.
 */
export function kontaktKarte(kontakt: KontaktFuerKarte): string {
  const name = textWert(kontakt.name.trim());
  return karte([
    `UID:${kontakt.id}`,
    `FN:${name}`,
    "N:;;;;",
    `ORG:${name}`,
    "X-ABShowAs:COMPANY",
    ...kontaktwegZeilen(kontakt.kommunikation),
    anschrift(kontakt),
    kontakt.kundennummer?.trim() ? `NOTE:${textWert(`Kundennummer ${kontakt.kundennummer.trim()}`)}` : null,
  ]);
}

/**
 * Nach- und Vorname aus dem einen Namensfeld von Haben: „Muster, Erika“ am Komma, sonst am letzten Leerzeichen, damit das
 * Handy nach dem Nachnamen sortiert. Ein Zusatz wie „von“ bleibt so beim Vornamen, einsortiert wird unter dem Hauptnamen
 * („Muster, Max von“). Angezeigt wird weiter der Name aus FN, so wie er in Haben steht.
 */
function namensTeile(name: string): { nachname: string; vorname: string } {
  const komma = name.indexOf(",");
  if (komma > 0) return { nachname: name.slice(0, komma).trim(), vorname: name.slice(komma + 1).trim() };
  const woerter = name.trim().split(/\s+/);
  const nachname = woerter.pop() ?? "";
  return { nachname, vorname: woerter.join(" ") };
}

/** Karte eines Ansprechpartners: die Person mit der Firma als ORG, damit ein Anruf Name und Firma zeigt */
export function personKarte(person: PersonFuerKarte): string {
  const name = textWert(person.name.trim());
  const { nachname, vorname } = namensTeile(person.name);
  return karte([
    `UID:${person.id}`,
    `FN:${name}`,
    // Nachname; Vorname; weitere Vornamen; Präfix; Suffix (RFC 2426, 3.1.2)
    `N:${textWert(nachname)};${textWert(vorname)};;;`,
    `ORG:${textWert(person.firma.trim())}`,
    person.funktion.trim() ? `TITLE:${textWert(person.funktion.trim())}` : null,
    person.telefon.trim() ? `TEL;TYPE=WORK,VOICE:${einzeilig(person.telefon)}` : null,
    person.email.trim() ? `EMAIL;TYPE=INTERNET,WORK:${textWert(person.email.trim())}` : null,
  ]);
}
