/**
 * Dauerbelege: wiederkehrende Ausgaben (Miete, Versicherung, Leasing, Abos) einmal als Vorlage erfasst; Haben legt daraus
 * im Intervall Eingangsbelege an. Termine wie bei wiederkehrenden Rechnungen (recurring.ts): Ankertag, der 31. wird in
 * kürzeren Monaten zum Monatsende und springt danach zurück, verpasste Termine werden nachgeholt.
 */
import { verweisIssues } from "./beleg-positionen.ts";
import { EXPENSE_CATEGORIES, hatEigenschaft, PRIVATENTNAHME, type ExpenseCategory } from "./kontenplan.ts";
import { KLEINBETRAG_GRENZE } from "./kleinbetragsrechnung.ts";
import { flaecheIssues, type Allocation } from "./privatanteil-flaeche.ts";
import { taxIncluded, type BasisPoints, type Cents } from "./money.ts";
import { type Recurrence, recurrenceParts } from "./recurrence.ts";
import { fillPlaceholders, recurrenceDueDates, nextRecurrenceDate } from "./recurring.ts";

/**
 * aktiv = legt Belege an, pausiert = vorübergehend nicht, beendet = gestoppt (Enddatum erreicht oder von Hand). Eine
 * beendete Vorlage lässt sich fortsetzen und dabei neu starten; ihr Ende und ihre Datei bleiben änderbar (#3111).
 */
export const DAUERBELEG_STATUS = {
  aktiv: "aktiv",
  pausiert: "pausiert",
  beendet: "beendet",
} as const;

export type DauerbelegStatus = keyof typeof DAUERBELEG_STATUS;

export const DAUERBELEG_STATUS_KEYS = Object.keys(DAUERBELEG_STATUS) as [DauerbelegStatus, ...DauerbelegStatus[]];

export interface DauerbelegTermine {
  nextDate: string;
  /** Dauer nach ISO 8601 wie bei wiederkehrenden Rechnungen (recurrence.ts, #1691) */
  recurrence: Recurrence;
  anchorDay: number;
  endDate: string | null;
}

/**
 * Eine Zeile der Vorlage (#1975): eine Position des erzeugten Belegs mit eigener Kategorie wie am Beleg; eine Kategorie der
 * ganzen Vorlage gibt es nicht mehr (#355). Den Privatanteil trägt eine eigene Zeile mit der Kategorie `privatentnahme`.
 */
export interface DauerbelegBetrag {
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  /** Kategorie der Position */
  category: ExpenseCategory;
  /** Freie Beschreibung der Position, wie am Beleg (#1975) */
  description?: string;
  kost1Id?: string | null;
  kost2Id?: string | null;
  /** Stabiler Schlüssel der Zeile (UUID), auf den ein Privatanteil verweist; bleibt, wenn sich Zeilen verschieben */
  key?: string;
  /** Nur an einer Entnahme: Schlüssel der Zeile, zu der sie gehört (wie `document_splits.parent_id` am Beleg) */
  parentKey?: string | null;
  /**
   * Nur an einer Entnahme: wie ihr Betrag entstand (#2812), gleiche Form wie `document_splits.allocation` (#2796). Der Lauf
   * gibt sie an die Position des Belegs weiter; fehlt sie, ist der Privatanteil wie bisher ein Betrag ohne Herkunft.
   */
  allocation?: Allocation | null;
}

/** Eine Position der Vorlage, wie der erzeugte Beleg sie als Zeile bekommt (#1975) */
export interface DauerbelegPosition extends Pick<DauerbelegBetrag, "kost1Id" | "kost2Id"> {
  category: ExpenseCategory;
  description: string;
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  /** Nur an einem Privatanteil: Platz (ab 1) seiner Position in derselben Liste (schreibePositionen, verweisIssues) */
  parentId?: number;
  /** Nur an einem Privatanteil: die Fläche, aus der ihr Betrag entstand (#2812) */
  allocation?: Allocation | null;
}

const mitBetrag = (a: { net: Cents; tax: Cents }) => a.net !== 0 || a.tax !== 0;

/**
 * Die Positionen, die der Beleg zu einem Termin bekommt (#1975): die Zeilen der Vorlage mit Betrag, wie bisher der Lauf.
 * Eine Zeile ohne Betrag bleibt nur, wenn eine Entnahme mit Betrag auf sie verweist (`parentKey`), wie sie die Aufteilung
 * nach Prozent bei einem Privatanteil von 100 % ergab. Ohne jeden Betrag bleiben alle Zeilen, damit der Beleg seine
 * Kategorie behält.
 */
export function dauerbelegPositionen(vorlage: { amounts: readonly DauerbelegBetrag[] }): DauerbelegPosition[] {
  const mitVerweis = new Set(vorlage.amounts.filter((a) => a.parentKey && mitBetrag(a)).map((a) => a.parentKey));
  const zeilen = vorlage.amounts.some(mitBetrag)
    ? vorlage.amounts.filter((a) => mitBetrag(a) || (a.key !== undefined && mitVerweis.has(a.key)))
    : vorlage.amounts;
  return alsPositionen(zeilen);
}

/**
 * Alle Zeilen als Positionen, auch die ohne Betrag (#2812): Was der Lauf nicht mitnimmt, wird trotzdem geprüft — sonst
 * hinge eine Fläche an einer Zeile, die gespeichert wird, aber auf keinem Beleg steht.
 */
export function alleDauerbelegPositionen(vorlage: { amounts: readonly DauerbelegBetrag[] }): DauerbelegPosition[] {
  return alsPositionen(vorlage.amounts);
}

function alsPositionen(zeilen: readonly DauerbelegBetrag[]): DauerbelegPosition[] {
  const platz = new Map(zeilen.flatMap((a, i) => (a.key ? [[a.key, i + 1] as const] : [])));
  return zeilen.map((a) => {
    const parentId = a.parentKey ? platz.get(a.parentKey) : undefined;
    return {
      category: a.category,
      description: a.description ?? "",
      taxRate: a.taxRate,
      net: a.net,
      tax: a.tax,
      // Die Felder 37 und 38 des DATEV-Buchungsstapels führen KOST1 und KOST2 getrennt.
      // https://developer.datev.de/de/file-formats/details/datev-format/format-description/booking-batch
      ...(a.kost1Id == null ? {} : { kost1Id: a.kost1Id }),
      ...(a.kost2Id == null ? {} : { kost2Id: a.kost2Id }),
      ...(parentId === undefined ? {} : { parentId }),
      ...(a.allocation ? { allocation: a.allocation } : {}),
    };
  });
}

/**
 * Was gegen die Verweise der Privatanteile einer Vorlage spricht (#1975): Schlüssel je Zeile höchstens einmal, ein
 * Verweis auf eine vorhandene Zeile, sonst dieselben Regeln wie am Beleg (verweisIssues): nur an einer Entnahme, auf
 * eine Zeile, die selbst keine Entnahme ist, mit demselben Satz, höchstens ein Anteil je Zeile.
 */
function verweisProbleme(amounts: readonly DauerbelegBetrag[]): string[] {
  const keys = amounts.flatMap((a) => (a.key ? [a.key] : []));
  if (new Set(keys).size !== keys.length) return ["Jede Position der Vorlage braucht einen eigenen Schlüssel."];
  const platz = new Map(amounts.flatMap((a, i) => (a.key ? [[a.key, i + 1] as const] : [])));
  // Ein Verweis auf keine Zeile wird Platz 0: verweisIssues nennt ihn wie einen Verweis ins Leere am Beleg
  const positionen = amounts.map((a) => ({ category: a.category, taxRate: a.taxRate, parentId: a.parentKey ? (platz.get(a.parentKey) ?? 0) : null }));
  return verweisIssues(positionen).map((issue) => issue.replace("dieses Belegs", "dieser Vorlage"));
}

/**
 * Periode eines Termins: bei Monaten der Monatserste. Je Vorlage und Periode entsteht höchstens ein Beleg (eindeutiger
 * Index), auch wenn der nächste Termin von Hand auf einen anderen Tag im selben Monat verschoben wird. Bei Wochen liegen
 * mehrere Termine in einem Monat; dort ist die Periode der Termin selbst.
 */
export function dauerbelegPeriode(termin: string, recurrence: Recurrence): string {
  return recurrenceParts(recurrence).weeks === null ? `${termin.slice(0, 7)}-01` : termin;
}

/**
 * Platzhalter in Vertragsnummer, Notiz und Beschreibung der Positionen (#2855), dieselben wie bei wiederkehrenden Rechnungen
 * (RECURRING_PLACEHOLDERS). Bezug ist der Termin, wie das Rechnungsdatum einer wiederkehrenden Rechnung ohne
 * Leistungszeitraum: Ob ein Abo den Monat davor oder danach abdeckt, weiß die Vorlage nicht.
 */
export function dauerbelegText(text: string, termin: string): string {
  return fillPlaceholders(text, { from: termin, to: termin });
}

/** Alle fälligen Termine bis einschließlich heute, höchstens bis zum Enddatum; verpasste werden nachgeholt */
export function faelligeTermine(vorlage: DauerbelegTermine, heute: string): string[] {
  return recurrenceDueDates(vorlage.nextDate, vorlage.recurrence, vorlage.anchorDay, heute, vorlage.endDate);
}

/** Termin nach dem angegebenen: Monate am Ankertag, Wochen plus 7, 14 oder 28 Tage */
export function folgeTermin(termin: string, vorlage: Pick<DauerbelegTermine, "recurrence" | "anchorDay">): string {
  return nextRecurrenceDate(termin, vorlage.recurrence, vorlage.anchorDay);
}

/** Die nächsten Termine für die Vorschau, höchstens bis zum Enddatum */
export function vorschauTermine(vorlage: DauerbelegTermine, anzahl: number): string[] {
  const termine: string[] = [];
  let termin = vorlage.nextDate;
  while (termine.length < anzahl && (!vorlage.endDate || termin <= vorlage.endDate)) {
    termine.push(termin);
    termin = folgeTermin(termin, vorlage);
  }
  return termine;
}

/**
 * Erster Termin am oder nach dem Stichtag. Beim Fortsetzen nach einer Pause: Termine, die in die Pause fielen, legt
 * Haben nicht an (etwa mietfreie Monate); wer sie doch will, setzt den nächsten Termin zurück.
 */
export function terminAbStichtag(vorlage: Pick<DauerbelegTermine, "nextDate" | "recurrence" | "anchorDay">, stichtag: string): string {
  let termin = vorlage.nextDate;
  for (let i = 0; termin < stichtag && i < 1200; i++) termin = folgeTermin(termin, vorlage);
  return termin;
}

/** Fällig am: Termin plus Zahlungsziel in Tagen (0 = am Termin) */
export function dauerbelegFaellig(termin: string, tage: number): string {
  const date = new Date(`${termin}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + tage);
  return date.toISOString().slice(0, 10);
}

/** Was gegen die Vorlage spricht; leere Liste = in Ordnung */
export const EINFUHR_NICHT_AUFTEILEN = "Die Einfuhrumsatzsteuer lässt sich nicht mit anderen Kategorien aufteilen.";

/**
 * Die Regeln zum Ende (#3111): Ein Ende vor dem nächsten Termin fängt keinen Termin mehr ab, und der Vertragsbeginn darf
 * nicht nach dem Ende liegen. Für sich prüfbar, weil eine beendete Vorlage ihr Ende ändert, ohne die übrige Vorlage anzufassen.
 */
export function dauerbelegEndeProbleme(vorlage: { nextDate: string; startDate?: string | null; endDate: string | null }): string[] {
  const probleme: string[] = [];
  if (vorlage.endDate && vorlage.endDate < vorlage.nextDate) probleme.push("Das Ende liegt vor dem nächsten Termin.");
  if (vorlage.startDate && vorlage.endDate && vorlage.startDate > vorlage.endDate) probleme.push("Der Vertragsbeginn liegt nach dem Ende.");
  return probleme;
}

export function dauerbelegProbleme(vorlage: {
  nextDate: string;
  /** Vertragsbeginn (gilt ab), optional; steuert den Lauf nicht (#3274) */
  startDate?: string | null;
  endDate: string | null;
  amounts: DauerbelegBetrag[];
  /** Das hinterlegte Dokument weist die Umsatzsteuer gesondert aus (Dauerrechnung, Vertrag mit Steuerbetrag) */
  taxShown: boolean;
  /** Das Dokument nennt nur Endbetrag und Steuersatz, höchstens 250 € je Termin: Kleinbetragsrechnung (#1101) */
  kleinbetrag: boolean;
}): string[] {
  const probleme = dauerbelegEndeProbleme(vorlage);
  // Welche Kategorie kein Dauerbeleg sein kann, sagt der Steckbrief (kontenplan.ts); heute nur das Anlagegut
  if (vorlage.amounts.some((a) => a.category === "anlage")) probleme.push("Anlagegüter werden nicht als Dauerbeleg erfasst, sondern einzeln mit Abschreibung.");
  else if (
    vorlage.amounts.some((a) => a.category !== PRIVATENTNAHME && (!Object.hasOwn(EXPENSE_CATEGORIES, a.category) || !hatEigenschaft(a.category, "dauerbeleg")))
  )
    probleme.push("Eine Position der Vorlage hat eine Kategorie, die es als Dauerbeleg nicht gibt.");
  if (vorlage.amounts.length === 0 || vorlage.amounts.every((a) => a.net === 0 && a.tax === 0)) probleme.push("Beträge fehlen.");
  if (vorlage.amounts.some((a) => a.net < 0 || a.tax < 0)) probleme.push("Dauerbelege sind Ausgaben; Gutschriften erfasst du als einzelnen Beleg.");
  // Ein Satz steht je Kategorie einmal: neben der betrieblichen Zeile darf eine Entnahmezeile denselben Satz tragen (#1975).
  // Eine Entnahme mit Verweis zählt bei ihrer Position, nicht bei den Entnahmen: Miete und Arbeitszimmer dürfen je eine nach
  // Fläche zum selben Satz haben (#355); mehr als eine je Position meldet verweisProbleme
  const jeKategorie = vorlage.amounts.map((a) =>
    a.category === PRIVATENTNAHME && a.parentKey ? `${a.category}|${a.parentKey}` : `${a.category}|${a.taxRate}`,
  );
  if (new Set(jeKategorie).size !== jeKategorie.length) probleme.push("Jeder Steuersatz nur einmal je Kategorie.");
  // Wie am Beleg (buchungsreife): Der Bescheid des Zolls steht allein, sonst ließe sich kein Beleg aus der Vorlage buchen
  const betrieblich = vorlage.amounts.filter((a) => a.category !== PRIVATENTNAHME);
  if (betrieblich.some((a) => a.category === "einfuhrumsatzsteuer") && betrieblich.some((a) => a.category !== "einfuhrumsatzsteuer"))
    probleme.push(EINFUHR_NICHT_AUFTEILEN);
  if (vorlage.amounts.some((a) => a.category === PRIVATENTNAHME) && betrieblich.length === 0)
    probleme.push("Eine Entnahmezeile braucht mindestens eine betriebliche Position.");
  probleme.push(...verweisProbleme(vorlage.amounts));
  // Die Fläche gehört an die Entnahme und muss zu ihrer Ausgangsposition passen (#2812); dieselbe Prüfung wie am Beleg.
  // Geprüft wird jede Zeile, auch eine ohne Betrag: Der Lauf nimmt die zwar nicht mit, gespeichert würde sie trotzdem
  probleme.push(...flaecheIssues(alleDauerbelegPositionen(vorlage)));
  if (vorlage.kleinbetrag) {
    probleme.push(...kleinbetragProbleme(vorlage));
    return probleme;
  }
  // § 15 Abs. 1 Nr. 1 UStG: Vorsteuer nur aus einer Rechnung mit gesondert ausgewiesener Steuer (§ 14 Abs. 4 Nr. 8 UStG);
  // ein Vertrag gilt als Rechnung, wenn er die Angaben enthält (§ 14 Abs. 4 UStG mit § 31 Abs. 1 UStDV)
  if (!vorlage.taxShown && vorlage.amounts.some((a) => a.tax !== 0)) probleme.push(VORSTEUER_HINWEIS);
  return probleme;
}

export const KLEINBETRAG_HINWEIS =
  "Eine Kleinbetragsrechnung geht nur bis 250 € brutto je Termin (§ 33 UStDV). Darüber braucht es ein Dokument, das die Umsatzsteuer gesondert ausweist.";

export const KLEINBETRAG_AUFTEILUNG = "Bei einer Kleinbetragsrechnung teilt Haben den Endbetrag je Satz in Netto und Steuer auf (§ 35 Abs. 1 UStDV).";

/**
 * Kleinbetragsrechnung am Dauerbeleg (#1101): Der Vertrag nennt nur Endbetrag und Steuersatz. Mit den Zahlungsbelegen ist
 * er die Rechnung über die einzelne Teilleistung (§ 31 Abs. 1 UStDV, UStAE 14.5 Abs. 17); deren Gesamtbetrag ist der Betrag
 * je Termin und darf 250 € nicht übersteigen (§ 33 UStDV, UStAE 14.6 Abs. 1). Die Vorsteuer ist die Aufteilung des
 * Endbetrags je Satz (§ 35 Abs. 1 UStDV), kaufmännisch gerundet wie am Beleg (`taxIncluded`).
 */
function kleinbetragProbleme(vorlage: { taxShown: boolean; amounts: DauerbelegBetrag[] }): string[] {
  if (vorlage.taxShown) return ["Entweder weist das Dokument die Steuer aus, oder es ist eine Kleinbetragsrechnung."];
  const probleme: string[] = [];
  // Aufgeteilt wird der Endbetrag je Satz (§ 35 Abs. 1 UStDV): Eine umgestellte Entnahme teilt den Satz mit ihrer Zeile.
  // Je Zeile aufgeteilt geht ebenso, wie vor der Umstellung; die Abweichung ist höchstens ein Cent je Zeile. Ebenso je
  // Position mit ihrer Entnahme: So rundet das Formular, bevor es nach Fläche teilt (#355, Miete und Arbeitszimmer)
  const passt = (zeilen: readonly { net: Cents; tax: Cents }[], rate: BasisPoints) => {
    const summe = zeilen.reduce((s, a) => ({ net: s.net + a.net, tax: s.tax + a.tax }), { net: 0, tax: 0 });
    return summe.tax === taxIncluded(summe.net + summe.tax, rate);
  };
  const position = (a: DauerbelegBetrag, i: number) => (a.category === PRIVATENTNAHME && a.parentKey ? a.parentKey : (a.key ?? `#${i}`));
  const jePosition = (zeilen: readonly DauerbelegBetrag[]) => [...new Set(zeilen.map(position))].map((p) => zeilen.filter((a, i) => position(a, i) === p));
  const aufgeteilt = (zeilen: readonly DauerbelegBetrag[], rate: BasisPoints) =>
    passt(zeilen, rate) || zeilen.every((a) => passt([a], rate)) || jePosition(zeilen).every((gruppe) => passt(gruppe, rate));
  const saetze = new Set(vorlage.amounts.map((a) => a.taxRate));
  if (
    [...saetze].some(
      (rate) =>
        !aufgeteilt(
          vorlage.amounts.filter((a) => a.taxRate === rate),
          rate,
        ),
    )
  )
    probleme.push(KLEINBETRAG_AUFTEILUNG);
  if (dauerbelegSummen(vorlage.amounts).gross > KLEINBETRAG_GRENZE) probleme.push(KLEINBETRAG_HINWEIS);
  return probleme;
}

/** Hinweis, wenn das Dokument keine Umsatzsteuer ausweist */
export const VORSTEUER_HINWEIS =
  "Vorsteuer nur mit einem Dokument, das die Umsatzsteuer gesondert ausweist (Dauerrechnung oder Vertrag mit Steuerbetrag) oder als Kleinbetragsrechnung bis 250 € je Termin Endbetrag und Steuersatz nennt. Sonst den Betrag mit 0 % erfassen.";

/** Summen der Beträge: Netto, Steuer, Brutto */
export function dauerbelegSummen<Zeile extends { net: Cents; tax: Cents }>(amounts: readonly Zeile[]): { net: Cents; tax: Cents; gross: Cents } {
  const net = amounts.reduce((s, a) => s + a.net, 0);
  const tax = amounts.reduce((s, a) => s + a.tax, 0);
  return { net, tax, gross: net + tax };
}
