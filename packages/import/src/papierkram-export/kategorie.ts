import type { LegacyAccountKind } from "@haben/core";

/*
 * Einordnung eines Belegs aus Belege.csv nach der Spalte „Kategorien“ (#3023). Papierkram führt dort neben den Ausgaben
 * auch Erlöse ohne Rechnung (Provisionen, Zinserträge), Zahlungen und Erstattungen des Finanzamts, Privates und
 * Umbuchungen; der Export nennt dazu nur den Namen der Kategorie, keine Kontonummer. Die Namen sind die der
 * Standardkategorien von Papierkram, belegt in den Exporten aus #3023; eigene Kategorien kann man dort frei benennen.
 * Deshalb gilt eine Einordnung nur, wenn der Name sie eindeutig nennt, und alles andere bleibt Ausgabe wie bisher.
 */

/** Erlös, oder die Kontoart wie bei sevDesk (legacy-kontoart.ts): weder Einnahme noch Ausgabe; null = Ausgabe */
export type PapierkramCategoryKind = "erloes" | LegacyAccountKind;

/** Kosten, auch wenn der Name Zinsen, ein Darlehen oder Privates nennt; Vorsteuer ist keine Zahlung an das Finanzamt */
const KOSTEN = /aufwand|aufwend|kosten|gebühr|gebuehr|schmälerung|schmaelerung|vorsteuer|lohn|gehalt/i;

/**
 * Umsatzsteuer an das Finanzamt wie in legacy-kontoart.ts: Vorauszahlung samt Guthaben, Erstattung, Nachzahlung und
 * Vorjahre. Nicht die Einfuhrumsatzsteuer, die Steuer nach § 13b UStG, Erlöse mit oder ohne Umsatzsteuer und steuerliche
 * Nebenleistungen (Säumniszuschläge, Zinsen): Sie bleiben Ausgabe bzw. Erlös (legacy-einordnung.ts, SIDE_PAYMENT).
 */
const UMSATZSTEUER =
  /^(?!.*(einfuhr|13b|säumnis|saeumnis|verspätung|verspaetung|zuschlag|zins|erlös|erloes))(?=.*umsatzsteuer).*(vorauszahlung|erstattung|nachzahlung|guthaben|zahllast|frühere|fruehere|vorjahr)/i;

/** „Ertrag“ nicht als Teil von „Vertrag“ oder „Übertrag“, und nicht die Steuern vom Einkommen und Ertrag */
const ERLOES = /^(?!.*(ertrags?steuer|steuern? vom)).*(erlös|erloes|einnahme|(?<![vb])ertr(a|ä|ae)g)/i;

const KINDS: [RegExp, PapierkramCategoryKind][] = [
  // Im Einzelunternehmen zählt die Gewerbesteuer im Abgleich als Ausgabe der alten Bücher, obwohl sie keine Betriebsausgabe
  // ist (§ 4 Abs. 5b EStG, legacy-einordnung.ts); für GmbH und UG ist sie Steuer vom Einkommen
  [/gewerbesteuer|körperschaftsteuer|koerperschaftsteuer/i, "ertragsteuern"],
  [/sondervorauszahlung/i, "sondervorauszahlung"],
  [UMSATZSTEUER, "umsatzsteuer"],
  // Zinsabschlag- und Kapitalertragsteuer werden auf die Einkommensteuer angerechnet (§ 36 Abs. 2 Nr. 2 EStG, § 12 Nr. 3 EStG)
  [/privat|einkommensteuer|kirchensteuer|zinsabschlag|kapitalertragsteuer/i, "privat"],
  [/geldtransit/i, "geldtransit"],
  [/^(?!.*zins).*(darlehen|tilgung)/i, "darlehen"],
  [ERLOES, "erloes"],
];

function kindOf(category: string): PapierkramCategoryKind | null {
  if (KOSTEN.test(category)) return null;
  return KINDS.find(([pattern]) => pattern.test(category))?.[1] ?? null;
}

/**
 * Art der Spalte „Kategorien“ eines Belegs. Mehrere Kategorien stehen dort mit Komma getrennt, ohne Betrag je Kategorie:
 * Eine Art gilt nur, wenn jede sie ergibt. Ein Komma im Namen einer Kategorie („Zeitschriften, Bücher“) ändert daran nichts.
 */
export function papierkramCategoryKind(categories: string): PapierkramCategoryKind | null {
  const arten = categories
    .split(",")
    .map((category) => category.trim())
    .filter((category) => category !== "")
    .map(kindOf);
  const first = arten[0] ?? null;
  return arten.every((art) => art === first) ? first : null;
}

/** Kontoart für die Einordnung zur Laufzeit (legacyNeutralKind); ein Erlös ist Einnahme, keine Kontoart */
export function papierkramCategoryAccountKind(categories: string): LegacyAccountKind | null {
  const art = papierkramCategoryKind(categories);
  return art === "erloes" ? null : art;
}
