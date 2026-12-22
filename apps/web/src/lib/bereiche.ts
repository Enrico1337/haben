import { isKapitalgesellschaft, type Rechtsform } from "@haben/core";
import { NAV_GROUPS, navLinkSichtbar } from "./navigation.ts";

/*
 * Einstellungen › Bereiche (#266). Ausblenden nimmt nur Menüpunkte aus Navigation und Schnellsuche und die Knöpfe, die
 * dorthin führen; Daten, Buchungen, Auswertungen, API und direkte Links bleiben. Gespeichert wird je Menüpunkt sein Pfad
 * (`/kasse`) und je Funktion ohne Menüpunkt ihr Name (`mahnwesen`). Menüpunkte mit `fest` (lib/navigation.ts) lassen sich
 * nicht ausblenden: Ohne sie geht keine Buchhaltung.
 */

/** Funktionen ohne eigenen Menüpunkt: Knöpfe, Reiter und Hinweise */
export const FUNKTIONEN = [
  { id: "rechnungserstellung", label: "Rechnungen schreiben", wirkung: "Knöpfe, um eine Rechnung zu schreiben, abzurechnen oder zu kopieren" },
  { id: "mahnwesen", label: "Mahnwesen", wirkung: "Reiter und Knöpfe zum Mahnen" },
  // Meldungen gibt die Steuerberatung ab (#3248), auch unter Einstellungen › ELSTER und in der Einrichtung
  {
    id: "elsterhinweise",
    label: "ELSTER-Hinweise in der Übersicht",
    wirkung: "Hinweis zu ERiC, Aufgabe und Zeile zum ELSTER-Zertifikat. Aus, wenn die Steuerberatung die Meldungen abgibt.",
  },
] as const;

export type FunktionId = (typeof FUNKTIONEN)[number]["id"];

/** „Wer gibt die Meldungen ab?“ (#3248), gleich lautend in der Einrichtung und unter Einstellungen › ELSTER */
export const MELDUNGEN_FRAGE = "Wer gibt die Meldungen ab?";
export const MELDUNGEN_HINWEIS =
  "Gibt die Steuerberatung Voranmeldung, Zusammenfassende Meldung und Erklärungen ab, blendet die Übersicht die Hinweise zu ERiC und zum ELSTER-Zertifikat aus. Die Seiten zu den Steuern bleiben mit ihren Fristen.";
/** `value` ist die Sichtbarkeit der ELSTER-Hinweise */
export const MELDUNGEN_OPTIONEN = [
  { value: true, label: "Ich gebe die Meldungen selbst über Haben ab" },
  { value: false, label: "Meldungen gibt die Steuerberatung ab" },
] as const;

const wirkungVon = (id: FunktionId) => FUNKTIONEN.find((f) => f.id === id)!.wirkung;

/**
 * Was ein Menüpunkt außer sich selbst ausblendet; steht unter Einstellungen › Bereiche und in docs/einrichtung.md
 * („Bereiche ausblenden“). Ein Knopf, der `useBereichAktiv` mit einem Pfad fragt, gehört hierher.
 */
export const MENUEPUNKT_WIRKUNG: Readonly<Record<string, string>> = {
  "/auftragsbestaetigungen": "Blendet auch die Knöpfe am Angebot aus",
  "/lieferscheine": "Blendet auch Knopf und leere Karte an Angebot, Auftragsbestätigung und Rechnung aus",
  "/artikel": "Blendet auch die Rabatte am Kontakt aus",
  "/leistungen": "Blendet auch den Knopf am Kontakt aus",
  "/textbausteine": "Blendet auch den Link in den Firmendaten aus",
  "/dauerbelege": "Blendet auch „Als Vorlage anlegen“ am Beleg aus",
  "/kasse": "Blendet auch die Barzahlung an der Rechnung aus",
};

/** Alles, was sich ausblenden lässt: die Funktionen und jeder Menüpunkt ohne `fest` */
export const AUSBLENDBAR = [...FUNKTIONEN.map((f) => f.id), ...NAV_GROUPS.flatMap((g) => g.links.filter((l) => !l.fest).map((l) => l.to))] as [
  string,
  ...string[],
];

/** Abschnitte der Fragen im Assistenten, in dieser Reihenfolge */
export const BEREICH_GRUPPEN = ["Verkauf", "Ausgaben und Geld", "Personal"] as const;

export type BereichGruppe = (typeof BEREICH_GRUPPEN)[number];

/** Schritte des Assistenten nach „Dein Unternehmen“: je ein Thema, keiner mit nur einer Frage */
export const BEREICH_SCHRITTE: readonly { titel: string; gruppen: readonly BereichGruppe[] }[] = [
  { titel: "Verkauf", gruppen: ["Verkauf"] },
  { titel: "Ausgaben, Geld und Personal", gruppen: ["Ausgaben und Geld", "Personal"] },
];

/**
 * Fragen der Einrichtung, je eine für mehrere Menüpunkte oder eine Funktion. Vor den einzelnen Menüpunkten
 * stand statt der Pfade die `id` der Frage in der Datenbank und in Exporten des Instanzwechsels; `ausblendungLesen`
 * übersetzt sie mit `ausblenden`. Deshalb die `id` nie umbenennen und `ausblenden` einer alten Frage nicht ändern; ein
 * weiterer Menüpunkt bekommt eine neue Frage. Ob der Assistent fragt, folgt dem Menü (`bereichGefragt`).
 */
export const BEREICHE = [
  {
    id: "rechnungserstellung",
    gruppe: "Verkauf",
    frage: "Schreibst du deine Rechnungen mit Haben?",
    wirkung: wirkungVon("rechnungserstellung"),
    ausblenden: ["rechnungserstellung"],
  },
  { id: "mahnwesen", gruppe: "Verkauf", frage: "Mahnst du mit Haben?", wirkung: wirkungVon("mahnwesen"), ausblenden: ["mahnwesen"] },
  {
    id: "angebote",
    gruppe: "Verkauf",
    frage: "Schreibst du Angebote?",
    wirkung: "Im Menü: Angebote, Auftragsbestätigungen, Lieferscheine",
    ausblenden: ["/angebote", "/auftragsbestaetigungen", "/lieferscheine"],
  },
  { id: "lastschriften", gruppe: "Verkauf", frage: "Ziehst du Geld per Lastschrift ein?", wirkung: "Im Menü: Lastschriften", ausblenden: ["/lastschriften"] },
  { id: "artikel", gruppe: "Verkauf", frage: "Nutzt du einen Artikelkatalog?", wirkung: "Im Menü: Artikel", ausblenden: ["/artikel"] },
  { id: "zeiteintraege", gruppe: "Verkauf", frage: "Erfasst du Zeiten für deine Kunden?", wirkung: "Im Menü: Zeiteinträge", ausblenden: ["/leistungen"] },
  { id: "textbausteine", gruppe: "Verkauf", frage: "Nutzt du Textbausteine?", wirkung: "Im Menü: Textbausteine", ausblenden: ["/textbausteine"] },
  {
    id: "dauerbelege",
    gruppe: "Ausgaben und Geld",
    frage: "Hast du feste Ausgaben wie Miete, Versicherung oder Abos?",
    wirkung: "Im Menü: Dauerbelege",
    ausblenden: ["/dauerbelege"],
  },
  {
    id: "ueberweisungen",
    gruppe: "Ausgaben und Geld",
    frage: "Bezahlst du Eingangsrechnungen mit einer SEPA-Datei aus Haben?",
    wirkung: "Im Menü: Überweisungen",
    ausblenden: ["/ueberweisungen"],
  },
  {
    id: "pauschalen",
    gruppe: "Ausgaben und Geld",
    frage: "Setzt du Pauschalen an, etwa für Homeoffice, Fahrten oder Verpflegung?",
    wirkung: "Im Menü: Pauschalen",
    ausblenden: ["/pauschalen"],
  },
  {
    id: "anlagen",
    gruppe: "Ausgaben und Geld",
    frage: "Hast du Anlagegüter oder Darlehen?",
    wirkung: "Im Menü: Anlagen, Darlehen",
    ausblenden: ["/anlagen", "/darlehen"],
  },
  { id: "kasse", gruppe: "Ausgaben und Geld", frage: "Nimmst du Bargeld ein?", wirkung: "Im Menü: Kasse", ausblenden: ["/kasse"] },
  {
    id: "personal",
    gruppe: "Personal",
    frage: "Hast du Angestellte oder Minijobber?",
    wirkung: "Im Menü: Lohn, SV-Meldeportal",
    ausblenden: ["/lohn", "/sv-meldeportal"],
  },
  // Diese Frage folgt auf die Steuerberatung im ersten Schritt.
  { id: "elsterhinweise", gruppe: null, frage: MELDUNGEN_FRAGE, wirkung: wirkungVon("elsterhinweise"), ausblenden: ["elsterhinweise"] },
] as const satisfies readonly {
  id: string;
  gruppe: BereichGruppe | null;
  frage: string;
  wirkung: string;
  ausblenden: readonly string[];
}[];

/**
 * Menüpunkte, nach denen der Assistent nicht fragt: Fast jede Buchhaltung braucht sie, eine Frage machte ihn nur länger.
 * Sie lassen sich unter Einstellungen › Bereiche ausblenden. Jeder ausblendbare Menüpunkt steht entweder hier oder in
 * einer Frage (bereiche.test.ts).
 */
export const NUR_IN_EINSTELLUNGEN = ["/kontakte", "/finanzamt", "/fristen", "/ausschuettungen", "/auswertungen", "/buchungen", "/konten", "/archiv"] as const;

export type BereichId = (typeof BEREICHE)[number]["id"];

const NAV_LINKS = new Map(NAV_GROUPS.flatMap((group) => group.links.map((link) => [link.to, link] as const)));

/**
 * Fragt der Assistent bei dieser Rechtsform nach dem Bereich? Wie die Navigation (navLinkSichtbar): nur, wenn es einen
 * seiner Menüpunkte gibt, etwa keine Pauschalen in GbR, GmbH und UG. Bilanz und Mitarbeiter zählen nicht, Lohn steht
 * auch ohne Mitarbeiter im Menü; eine Funktion ohne Menüpunkt gibt es immer.
 */
export function bereichGefragt(bereich: Pick<(typeof BEREICHE)[number], "ausblenden">, rechtsform: Rechtsform): boolean {
  const kontext = { gesellschaft: isKapitalgesellschaft(rechtsform), gbr: rechtsform === "gbr", bilanz: true, hatMitarbeiter: true };
  return bereich.ausblenden.some((schluessel) => {
    const link = NAV_LINKS.get(schluessel);
    return !link || navLinkSichtbar(link, kontext);
  });
}

/** Nur die Antworten auf gestellte Fragen: Eine Antwort von vor einem Wechsel der Rechtsform in Schritt 1 gilt nicht */
export function nurGefragteAntworten(bereiche: Partial<Record<BereichId, boolean>>, rechtsform: Rechtsform): Partial<Record<BereichId, boolean>> {
  return Object.fromEntries(
    BEREICHE.filter((bereich) => bereich.id in bereiche && bereichGefragt(bereich, rechtsform)).map((bereich) => [bereich.id, bereiche[bereich.id]]),
  );
}

export const BEREICH_IDS = BEREICHE.map((b) => b.id) as [BereichId, ...BereichId[]];

/**
 * Gespeicherte Auswahl, wie sie gilt: Namen alter Stände (eine Frage statt der Menüpunkte) werden zu ihren Menüpunkten,
 * Unbekanntes und feste Menüpunkte fallen weg; sortiert und ohne Doppelte
 */
export function ausblendungLesen(gespeichert: readonly unknown[]): string[] {
  const gueltig = new Set<string>(AUSBLENDBAR);
  const ergebnis = new Set<string>();
  for (const wert of gespeichert) {
    if (typeof wert !== "string") continue;
    const alt = BEREICHE.find((b) => b.id === wert);
    for (const schluessel of gueltig.has(wert) ? [wert] : (alt?.ausblenden ?? [])) ergebnis.add(schluessel);
  }
  return [...ergebnis].sort();
}

/** Antwort auf eine Frage nach dem, was ausgeblendet ist: alles aus „nein“, nichts aus „ja“, ein Teil offen (undefined) */
export function antwortNachAusblendung(id: BereichId, ausgeblendet: readonly string[]): boolean | undefined {
  const { ausblenden } = BEREICHE.find((b) => b.id === id)!;
  const aus = ausblenden.filter((s) => ausgeblendet.includes(s)).length;
  if (aus === ausblenden.length) return false;
  return aus === 0 ? true : undefined;
}

/**
 * Nach den Fragen: „Nein“ blendet alle Menüpunkte der Frage aus, „Ja“ zeigt sie, ohne Antwort bleibt jeder, wie er war;
 * so bleibt eine Auswahl einzelner Menüpunkte beim erneuten Durchgehen stehen
 */
export function ausblendungNachAntworten(ausgeblendet: readonly string[], antworten: Partial<Record<BereichId, boolean>>): string[] {
  const ergebnis = new Set(ausblendungLesen(ausgeblendet));
  for (const { id, ausblenden } of BEREICHE) {
    const antwort = antworten[id];
    if (antwort === undefined) continue;
    for (const schluessel of ausblenden) {
      if (antwort) ergebnis.delete(schluessel);
      else ergebnis.add(schluessel);
    }
  }
  return [...ergebnis].sort();
}
