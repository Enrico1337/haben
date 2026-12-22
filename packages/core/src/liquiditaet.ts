import { addDays } from "./holidays.ts";
import { formatEuro, type BasisPoints, type Cents } from "./money.ts";
import { addMonthsAnchored } from "./recurring.ts";

/*
 * Liquiditätsvorschau (#1381): Aus dem Kontostand und einer Liste datierter Posten (Zahlungen, die kommen werden) entsteht
 * der Verlauf je Tag und je Woche oder Monat mit dem Tiefpunkt. Ohne Datenbank: Woher ein Posten kommt (offene Rechnung,
 * Dauerbeleg, Umsatzsteuer, Vorauszahlung), entscheiden die Adapter im Server-Modul `liquiditaet`; Planposten und Szenarien
 * sind später nur weitere Posten.
 */

/**
 * Wie sicher ein Posten ist: **fest** = Betrag und Termin stehen (abgegebene Voranmeldung oder Umsatzsteuererklärung,
 * Verbindlichkeit mit Fälligkeit oder Skontofrist), **erwartet** = der Betrag kommt aus Rechnung, Voranmeldung, Vorlage oder
 * letzter Zahlung, ob und wann er fließt, ist offen (offene Rechnung, Entwurf einer Abschlagsrechnung, Erstattung aus
 * Voranmeldung oder Erklärung, Dauerbeleg, wiederkehrende Rechnung, fortgeschriebene Vorauszahlung oder Darlehensrate,
 * Körperschaftsteuer nach dem Bescheid), **geschätzt** = der Betrag ist gerechnet (laufende Umsatzsteuer,
 * Sondervorauszahlung ohne Anmeldung, überfällige Forderung, Abschlag aus einem Zahlungsplan ohne Rechnung, Nachzahlung
 * vor Abgabe oder Bescheid).
 */
export const SICHERHEITEN = { fest: "fest", erwartet: "erwartet", geschaetzt: "geschätzt" } as const;
export type Sicherheit = keyof typeof SICHERHEITEN;

/** Woher ein Posten kommt; die Seite verlinkt danach auf die Quelle */
export const LIQUIDITAET_QUELLEN = {
  rechnung: "Rechnung",
  beleg: "Beleg",
  dauerbeleg: "Dauerbeleg",
  wiederkehrend: "Wiederkehrende Rechnung",
  voranmeldung: "Voranmeldung",
  umsatzsteuer: "Umsatzsteuer",
  sondervorauszahlung: "Sondervorauszahlung",
  vorauszahlung: "Vorauszahlung",
  darlehen: "Darlehen",
  lohn: "Lohn",
  lohnsteuer: "Lohnsteuer",
  sozialversicherung: "Sozialversicherung",
  abschlag: "Abschlag",
  nachzahlung: "Nachzahlung",
} as const;
export type LiquiditaetsQuelle = keyof typeof LIQUIDITAET_QUELLEN;

const monatSuche = (id: string) => `?jahr=${id.slice(0, 4)}&monat=${Number(id.slice(5, 7))}`;

/**
 * Pfad der Seite zur Quelle eines Postens, für den Link je Posten im MCP-Werkzeug `liquiditaet`; die Seite prüft damit,
 * ob die Rolle das Ziel öffnen kann, und verlinkt dieselben Ziele (`quelleZiel` in `LiquiditaetVerlauf.tsx`). Eine leere ID bei Lohn, Lohnsteuer und Sozialversicherung steht für das, was aus
 * früheren Zeiträumen offen ist: dann die Seite ohne Zeitraum.
 */
const QUELLE_PFAD: Record<LiquiditaetsQuelle, (id: string) => string> = {
  rechnung: (id) => `/rechnungen/${id}`,
  beleg: (id) => `/belege/${id}`,
  dauerbeleg: (id) => `/dauerbelege/${id}`,
  wiederkehrend: (id) => `/rechnungen/wiederkehrend/${id}`,
  voranmeldung: (id) => `/umsatzsteuer/${id}`,
  umsatzsteuer: (id) => `/umsatzsteuer/${id}`,
  sondervorauszahlung: () => "/umsatzsteuer",
  // Fortgeschrieben aus der letzten Zahlung im Bankabgleich
  vorauszahlung: (id) => `/bank?umsatz=${id}&konto=alle&filter=alle`,
  // Die Rate kennt Haben nur aus dem Bankabgleich; die Seite der Darlehen zeigt Bestand und Konto
  darlehen: () => "/darlehen",
  lohn: (id) => `/lohn${id ? monatSuche(id) : ""}`,
  lohnsteuer: (id) => `/lohn/anmeldung${id ? `/${id}` : ""}`,
  sozialversicherung: (id) => `/sv-meldeportal${id ? monatSuche(id) : ""}`,
  // Das Angebot mit der Karte „Zahlungsplan“: Status je Zeile und, wenn es ihn gibt, der Entwurf der Abschlagsrechnung
  abschlag: (id) => `/angebote/${id}`,
  // „ust-2025“ in die Jahreserklärung, „kst-2025“ und „gewst-2025“ in den Abschluss mit der Steuerberechnung
  nachzahlung: (id) => (id.startsWith("ust-") ? `/jahreserklaerung/${id.slice(4)}` : `/abschluss/${id.slice(id.indexOf("-") + 1)}`),
};

export const quellePfad = (quelle: LiquiditaetsPosten["quelle"]): string => QUELLE_PFAD[quelle.art](quelle.id);

export interface LiquiditaetsPosten {
  /** Tag, an dem das Geld fließt (JJJJ-MM-TT) */
  datum: string;
  /** Immer positiv; die Richtung sagt, ob es kommt oder geht */
  betrag: Cents;
  richtung: "ein" | "aus";
  /** Was es ist, etwa „RE-2026-0012 · Muster GmbH“ */
  text: string;
  /** Art der Quelle und ihre ID (bei Voranmeldung und Umsatzsteuer der Zeitraum, etwa „2026-Q3“) */
  quelle: { art: LiquiditaetsQuelle; id: string };
  sicherheit: Sicherheit;
  /** Geht über das Geschäftskonto, ist aber privat, etwa die Einkommensteuer im Einzelunternehmen (§ 12 Nr. 3 EStG) */
  privat?: boolean;
  /** Der eigentliche Termin lag vor heute; der Posten steht deshalb heute bzw. am nächsten Werktag */
  ueberfaellig?: boolean;
  /** Bei überfälligen Posten der eigentliche Termin, für die Anzeige „fällig …“ */
  faellig?: string;
  /**
   * Umsatzsteuer (positiv) bzw. Vorsteuer (negativ), die der Posten in einem noch nicht abgegebenen Voranmeldungszeitraum
   * auslöst, mit dem Tag, an dem sie entsteht (Ist: Zahlungseingang, Soll: Ende der Leistung; Vorsteuer: Belegdatum). Daraus
   * schätzt `umsatzsteuerPosten` die Zahllast.
   */
  steuer?: { betrag: Cents; datum: string };
  /** Der Termin kommt aus dem Zahlungsverhalten des Kunden (#2759): die Fälligkeit und die Tage, die er im Schnitt später zahlt */
  zahlungsverhalten?: { faellig: string; tage: number };
  /** Verbindlichkeit zum Skonto-Termin (Schalter `skonto`): die Fälligkeit, der Satz und der Abzug, um den `betrag` gekürzt ist */
  skonto?: { faellig: string; prozent: BasisPoints; abzug: Cents };
}

/** Vorzeichenbehafteter Betrag: Eingang positiv, Ausgang negativ */
export const wirkung = (p: Pick<LiquiditaetsPosten, "betrag" | "richtung">): Cents => (p.richtung === "ein" ? p.betrag : -p.betrag);

/** Posten aus einem vorzeichenbehafteten Betrag; 0 ergibt keinen */
export function postenAus(betrag: Cents, rest: Omit<LiquiditaetsPosten, "betrag" | "richtung">): LiquiditaetsPosten[] {
  if (betrag === 0) return [];
  return [{ ...rest, betrag: Math.abs(betrag), richtung: betrag > 0 ? "ein" : "aus" }];
}

/** Horizonte der Vorschau: zwei je Woche, zwei je Monat */
export const HORIZONTE = {
  "4w": { label: "4 Wochen", raster: "woche", wochen: 4 },
  "13w": { label: "13 Wochen", raster: "woche", wochen: 13 },
  "6m": { label: "6 Monate", raster: "monat", monate: 6 },
  "12m": { label: "12 Monate", raster: "monat", monate: 12 },
} as const;
export type Horizont = keyof typeof HORIZONTE;
export const HORIZONT_KEYS = Object.keys(HORIZONTE) as [Horizont, ...Horizont[]];
/** Horizont der Seite ohne Auswahl; darin prüfen Übersicht und Fristen-Mail den Mindestbestand, damit ihr Link denselben Tag zeigt */
export const STANDARD_HORIZONT: Horizont = "13w";

/** Letzter Tag des Horizonts, einschließlich: 4 Wochen ab Freitag, dem 20., enden am Donnerstag, dem 17. des Folgemonats */
export function horizontEnde(heute: string, horizont: Horizont): string {
  const h = HORIZONTE[horizont];
  if ("wochen" in h) return addDays(heute, h.wochen * 7 - 1);
  return addDays(addMonthsAnchored(heute, h.monate, Number(heute.slice(8, 10))), -1);
}

const wochentag = (datum: string) => new Date(`${datum}T00:00:00Z`).getUTCDay();

/** Letzter Tag des Zeitraums, in dem `datum` liegt: Sonntag der Woche (ISO 8601, Montag bis Sonntag) bzw. Monatsende */
function zeitraumEnde(datum: string, raster: "woche" | "monat"): string {
  if (raster === "woche") return addDays(datum, (7 - wochentag(datum)) % 7);
  return addDays(addMonthsAnchored(`${datum.slice(0, 7)}-01`, 1, 1), -1);
}

/** Zeiträume der Tabelle: erste Woche bzw. erster Monat ab heute, der letzte bis zum Ende des Horizonts, beide angeschnitten */
export function vorschauZeitraeume(heute: string, horizont: Horizont): { von: string; bis: string }[] {
  const ende = horizontEnde(heute, horizont);
  const raster = HORIZONTE[horizont].raster;
  const zeitraeume: { von: string; bis: string }[] = [];
  for (let von = heute; von <= ende; ) {
    const bis = zeitraumEnde(von, raster);
    zeitraeume.push({ von, bis: [bis, ende].sort()[0]! });
    von = addDays(bis, 1);
  }
  return zeitraeume;
}

export interface Stand {
  datum: string;
  /** Kontostand am Ende des Tages */
  stand: Cents;
}

export interface ZeitraumStand {
  von: string;
  bis: string;
  anfang: Cents;
  eingaenge: Cents;
  /** Positiv */
  ausgaenge: Cents;
  ende: Cents;
  /** Niedrigster Tagesendstand im Zeitraum */
  tiefpunkt: Stand;
  posten: LiquiditaetsPosten[];
}

export interface Vorschau {
  heute: string;
  bis: string;
  horizont: Horizont;
  /** Kontostand zu Beginn, vor den heute fälligen Posten */
  start: Cents;
  /** Tagesendstand an jedem Tag mit Posten, für die Kurve */
  verlauf: Stand[];
  zeitraeume: ZeitraumStand[];
  /** Niedrigster Tagesendstand im Horizont; ohne Posten der Stand heute */
  tiefpunkt: Stand;
  eingaenge: Cents;
  ausgaenge: Cents;
  ende: Cents;
}

/**
 * Posten vor heute rücken auf heute, wie eine überfällige Verbindlichkeit, die noch zu zahlen ist, und behalten ihren
 * Termin in `faellig`; Posten nach dem Ende des Horizonts fallen weg. Sortiert nach Tag, am selben Tag Eingänge zuerst,
 * dann nach Text.
 */
export function imHorizont(posten: readonly LiquiditaetsPosten[], heute: string, bis: string): LiquiditaetsPosten[] {
  return posten
    .filter((p) => p.datum <= bis)
    .map((p) => (p.datum < heute ? { ...p, datum: heute, ueberfaellig: true, faellig: p.datum } : p))
    .sort((a, b) => a.datum.localeCompare(b.datum) || b.richtung.localeCompare(a.richtung) || a.text.localeCompare(b.text));
}

/** Tagesendstände: Start plus alle Posten bis einschließlich des Tages, je Tag mit Posten ein Stand */
function tagesstaende(start: Cents, posten: readonly LiquiditaetsPosten[]): Stand[] {
  const staende = laufendeStaende(start, posten);
  // Der Stand eines Tages ist der nach seinem letzten Posten
  return posten.flatMap((p, i) => (posten[i + 1]?.datum === p.datum ? [] : [{ datum: p.datum, stand: staende[i]! }]));
}

/** Stand nach jedem Posten, in ihrer Reihenfolge (linear, ohne Spread im Akkumulator) */
function laufendeStaende(start: Cents, posten: readonly LiquiditaetsPosten[]): Cents[] {
  const staende: Cents[] = [];
  for (const p of posten) staende.push((staende.at(-1) ?? start) + wirkung(p));
  return staende;
}

/** Niedrigster Stand; bei Gleichstand der frühere Tag */
const tiefster = (staende: readonly Stand[], ohne: Stand): Stand => staende.reduce((min, s) => (s.stand < min.stand ? s : min), ohne);

/** Ein Zeitraum der Tabelle ab dem Stand `anfang`: seine Posten, Summen, Ende und Tiefpunkt */
function zeitraumStand(von: string, bis: string, anfang: Cents, posten: readonly LiquiditaetsPosten[], verlauf: readonly Stand[]): ZeitraumStand {
  const darin = posten.filter((p) => p.datum >= von && p.datum <= bis);
  const eingaenge = darin.filter((p) => p.richtung === "ein").reduce((s, p) => s + p.betrag, 0);
  const ausgaenge = darin.filter((p) => p.richtung === "aus").reduce((s, p) => s + p.betrag, 0);
  const ende = anfang + eingaenge - ausgaenge;
  const tiefpunkt = tiefster(
    verlauf.filter((s) => s.datum >= von && s.datum <= bis),
    { datum: von, stand: anfang },
  );
  return { von, bis, anfang, eingaenge, ausgaenge, ende, tiefpunkt, posten: darin };
}

/**
 * Vorschau über den Horizont: Verlauf je Tag, Zeiträume je Woche oder Monat und der Tiefpunkt. Der Stand eines Tages ist
 * der Start plus alles, was bis einschließlich dieses Tages fällig ist; die Vorschau für morgen ist also der Kontostand
 * plus/minus der heute und morgen fälligen Posten.
 */
export function liquiditaetsVorschau(input: { heute: string; horizont: Horizont; start: Cents; posten: readonly LiquiditaetsPosten[] }): Vorschau {
  const { heute, horizont, start } = input;
  const bis = horizontEnde(heute, horizont);
  const posten = imHorizont(input.posten, heute, bis);
  const verlauf = tagesstaende(start, posten);
  const zeitraeume: ZeitraumStand[] = [];
  // Jeder Zeitraum beginnt mit dem Stand am Ende des vorigen
  for (const { von, bis: zbis } of vorschauZeitraeume(heute, horizont))
    zeitraeume.push(zeitraumStand(von, zbis, zeitraeume.at(-1)?.ende ?? start, posten, verlauf));
  const eingaenge = zeitraeume.reduce((s, z) => s + z.eingaenge, 0);
  const ausgaenge = zeitraeume.reduce((s, z) => s + z.ausgaenge, 0);
  return {
    heute,
    bis,
    horizont,
    start,
    verlauf,
    zeitraeume,
    tiefpunkt: tiefster(verlauf, { datum: heute, stand: start }),
    eingaenge,
    ausgaenge,
    ende: start + eingaenge - ausgaenge,
  };
}

/** Höchster Mindestbestand, den Formular und Übernahme annehmen: 1 Mrd. € */
export const MINDESTBESTAND_MAX: Cents = 100_000_000_000;

/** Der erwartete Kontostand fällt unter den Mindestbestand: am Tag `datum` auf `stand`, es fehlen `fehlt` */
export interface Unterschreitung extends Stand {
  mindestbestand: Cents;
  /** Mindestbestand minus Stand, positiv */
  fehlt: Cents;
}

/**
 * Erster Tag im Horizont, an dem der Tagesendstand unter dem Mindestbestand liegt (#1381); null, wenn er nie darunter
 * fällt. Ohne Posten heute zählt der Stand zu Beginn als Stand von heute, liegt er schon darunter, ist es heute. Für
 * Übersicht, Fristen-Mail und Liquiditätsseite, unabhängig vom Horizont der Vorschau.
 */
export function unterschreitung(vorschau: Pick<Vorschau, "heute" | "start" | "verlauf">, mindestbestand: Cents): Unterschreitung | null {
  const heute = vorschau.verlauf[0]?.datum === vorschau.heute ? [] : [{ datum: vorschau.heute, stand: vorschau.start }];
  const tag = [...heute, ...vorschau.verlauf].find((s) => s.stand < mindestbestand);
  return tag ? { datum: tag.datum, stand: tag.stand, mindestbestand, fehlt: mindestbestand - tag.stand } : null;
}

const tagDe = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** Wortlaut der Warnung für Liquiditätsseite, Übersicht und Fristen-Mail (#1381): titel nennt den Tag, detail Stand und Fehlbetrag */
export function unterschreitungText(w: Unterschreitung): { titel: string; detail: string } {
  return {
    titel: `Kontostand unterschreitet Mindestbestand am ${tagDe(w.datum)}`,
    detail: `Erwartet ${formatEuro(w.stand)}, ${formatEuro(w.fehlt)} unter dem Mindestbestand von ${formatEuro(w.mindestbestand)}`,
  };
}
