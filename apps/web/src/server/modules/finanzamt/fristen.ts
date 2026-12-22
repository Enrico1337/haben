import { faltZeile, fristUeberfaellig, periodKey, textWert, type Bundesland, type VatPeriod } from "@haben/core";
import { and, eq, inArray } from "drizzle-orm";
import { kleinunternehmerHistory, loadCompany } from "../stammdaten/index.ts";
import { db, schema } from "../../db/index.ts";
import { gbrGewstPflicht } from "../jahreserklaerung/index.ts";
import { openAppealDeadlines } from "./postfach.ts";
import { loadActiveCertificate } from "../elster/index.ts";
import { zugangsFristen } from "./fristen-zugaenge.ts";
import { ersterBuchungsmonat, loadDauerfrist, loadFrequencies } from "../umsatzsteuer/index.ts";
import {
  type Kontext,
  erklaerungFristen,
  kapestFristen,
  lohnFristen,
  sondervorauszahlungFristen,
  ustvaFristen,
  vorauszahlungFristen,
  zmFristen,
} from "./fristen-arten.ts";

export type FristArt = "ustva" | "zm" | "kapest" | "lsta" | "lstb" | "erklaerung" | "vorauszahlung" | "einspruch" | "zertifikat" | "sv" | "zugang";

export interface Frist {
  /** stabil je Dokument (Bereitstellung), nicht je Steuerfall; dient auch als UID im Kalender */
  id: string;
  art: FristArt;
  /** JJJJ-MM-TT */
  datum: string;
  titel: string;
  detail: string;
  /** erledigt/offen, wo Haben es weiß; hinweis bei Zahlungen, die Haben nicht nachverfolgt */
  status: "offen" | "erledigt" | "hinweis";
  /** Seite in Haben, auf der sich die Frist erledigen lässt */
  link: string;
}

const TAG = 86_400_000;
const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * TAG).toISOString().slice(0, 10);

/**
 * Alle Fristen der letzten 60 Tage bis in einem Jahr, dazu alles Offene aus der Vergangenheit, ab dem ersten
 * Buchungsmonat. Erledigt ist eine Voranmeldung, Erklärung oder E-Bilanz, sobald sie echt übermittelt oder außerhalb von
 * Haben abgegeben und hier vermerkt ist.
 */
export async function listFristen(today: string): Promise<Frist[]> {
  const [company, certificate, appeals, start, sentReturns, sentAnnual, ebilanzVermerkt] = await Promise.all([
    loadCompany(),
    loadActiveCertificate(),
    openAppealDeadlines(today),
    ersterBuchungsmonat(today),
    db.select({ year: schema.vatReturns.year, month: schema.vatReturns.month }).from(schema.vatReturns).where(eq(schema.vatReturns.status, "sent")),
    db
      .select({ form: schema.annualSubmissions.form, year: schema.annualSubmissions.year })
      .from(schema.annualSubmissions)
      .where(and(inArray(schema.annualSubmissions.kind, ["send", "vermerk"]), eq(schema.annualSubmissions.ok, true))),
    // Die E-Bilanz, außerhalb von Haben übermittelt, steht als Vermerk zum Jahresabschluss da (#2174)
    db.select({ year: schema.abschlussVermerke.year }).from(schema.abschlussVermerke).where(eq(schema.abschlussVermerke.art, "ebilanz")),
  ]);
  const bis = shift(today, 365);
  // Erledigtes der letzten 60 Tage zur Übersicht, Offenes ohne Grenze
  const seit = shift(today, -60);
  const c: Kontext = {
    today,
    bis,
    start,
    bundesland: company.bundesland as Bundesland | null,
    company,
    relevant: (datum: string, offen: boolean) => (datum >= seit || offen) && datum <= bis,
    kleinunternehmerAm: await kleinunternehmerHistory(),
  };
  const [frequencies, dauerfrist] = await Promise.all([loadFrequencies(), loadDauerfrist()]);
  const fristen: Frist[] = [
    ...ustvaFristen(c, sentReturns, frequencies, dauerfrist),
    ...sondervorauszahlungFristen(c, frequencies, dauerfrist),
    ...(await zmFristen(c)),
    ...(await jahresfristen(c, [...sentAnnual, ...ebilanzVermerkt.map(({ year }) => ({ form: "ebilanz", year }))])),
    ...vorauszahlungFristen(c),
    ...(await kapestFristen(c)),
    ...(await lohnFristen(c)),
  ];

  for (const appeal of appeals) {
    fristen.push({
      id: `einspruch-${appeal.bereitstellungId}`,
      art: "einspruch",
      datum: appeal.frist!.fristende,
      titel: `Einspruchsfrist: ${appeal.dateibezeichnung || appeal.filename}`,
      detail: `Bescheid${appeal.veranlagungszeitraum ? ` für ${appeal.veranlagungszeitraum}` : ""}, bekannt gegeben am ${appeal.frist!.bekanntgabe}`,
      status: "offen",
      link: "/finanzamt",
    });
  }

  if (certificate?.validUntil && certificate.validUntil <= bis) {
    fristen.push({
      id: `zertifikat-${certificate.id}`,
      art: "zertifikat",
      datum: certificate.validUntil,
      titel: "ELSTER-Zertifikat läuft ab",
      detail: `${certificate.filename}; in Mein ELSTER verlängern und neu hochladen`,
      status: "offen",
      link: "/einstellungen?bereich=elster",
    });
  }

  fristen.push(...(await zugangsFristen(bis)));
  return fristen.sort((a, b) => a.datum.localeCompare(b.datum) || a.titel.localeCompare(b.titel));
}

/**
 * Überfällige Fristen für „Zu erledigen“ auf der Übersicht (#2103), wie auf der Seite Fristen (`fristUeberfaellig`), ohne
 * die, für die die Übersicht eine eigene Aufgabe hat: die Voranmeldung des Zeitraums `zeitraum`, Einsprüche (Bescheid
 * prüfen) und das Zertifikat
 */
export async function ueberfaelligeFristen(today: string, zeitraum: VatPeriod): Promise<Frist[]> {
  return (await listFristen(today)).filter(
    (f) =>
      (fristUeberfaellig(f, today) || (f.art === "zugang" && f.datum <= shift(today, 30))) &&
      f.id !== `ustva-${periodKey(zeitraum)}` &&
      f.art !== "einspruch" &&
      f.art !== "zertifikat",
  );
}

/**
 * Offene Fristen als iCalendar: ganztägige Termine mit Erinnerung drei Tage vorher und am Morgen des Tages.
 * Erledigtes fehlt, damit der Kalender nur zeigt, was noch zu tun ist.
 */
export function fristenToIcs(fristen: Frist[], baseUrl: string, now = new Date()): string {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Haben//Fristen//DE",
    "CALSCALE:GREGORIAN",
    "X-WR-CALNAME:Haben Steuerfristen",
    "X-PUBLISHED-TTL:PT6H",
  ];
  for (const frist of fristen.filter((f) => f.status !== "erledigt")) {
    const day = frist.datum.replace(/-/g, "");
    const next = shift(frist.datum, 1).replace(/-/g, "");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${frist.id}@haben`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day}`,
      `DTEND;VALUE=DATE:${next}`,
      `SUMMARY:${textWert(frist.titel)}`,
      `DESCRIPTION:${textWert(frist.detail)}`,
      `URL:${baseUrl}${frist.link}`,
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${textWert(frist.titel)}`,
      "TRIGGER:-P3D",
      "END:VALARM",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${textWert(frist.titel)}`,
      "TRIGGER:PT8H",
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(faltZeile).join("\r\n")}\r\n`;
}

/** Ohne bestätigte Angaben an die Prüfung erinnern. Schon vermerkte Abgaben bleiben in jedem Fall erledigt. */
async function jahresfristen(c: Kontext, gesendet: { form: string; year: number }[]) {
  const fristen = erklaerungFristen(c, gesendet);
  if (c.company.rechtsform !== "gbr" || c.company.einkunftsart !== "gewerbe") return fristen;
  const ergebnis: Frist[] = [];
  for (const frist of fristen) {
    if (!frist.id.startsWith("gewst-") || frist.status === "erledigt") {
      ergebnis.push(frist);
      continue;
    }
    const pflicht = await gbrGewstPflicht(Number(frist.id.slice("gewst-".length)));
    if (pflicht === null) ergebnis.push({ ...frist, titel: `${frist.titel} prüfen`, detail: "Angaben zur Gewerbesteuer noch nicht gespeichert" });
    if (pflicht) ergebnis.push(frist);
  }
  return ergebnis;
}
