import {
  abziehbareNebenleistungen,
  ACCOUNT_NAMES,
  ACCOUNTS,
  ASSET_ACCOUNT_NAMES,
  ASSET_ACCOUNTS,
  DARLEHEN_KONTEN,
  EXPENSE_CATEGORIES,
  hatEigenschaft,
  KAPG_STEUER_KONTEN,
  nichtAbziehbareNebenleistungen,
  STEUER_KONTEN,
  STEUER_KONTO_NAMEN,
  type ExpenseCategory,
} from "@haben/core";
import { RANGES, type Kontenrahmen } from "../datev.ts";

/*
 * Kategorie einer Beleg-Position aus sevDesk (#472). In Buchhaltungsversion 1.0 nennt die Position nur die ID ihres
 * Buchungskontos, dessen Nummern stehen im Kontostamm (GET /AccountingType/{id}): skr03 nach SKR03, skr04 nach SKR04. In 2.0
 * steht das Konto ganz in der Position (`accountDatev`): number03 nach SKR03, number nach SKR04 (sevDatevNumbers). Beides
 * unabhängig vom Kontenrahmen in Haben. Eingeordnet wird nach der Nummer, nicht nach dem Namen, den man in sevDesk frei vergeben kann. Nummern und Namen
 * nach DATEV-Kontenrahmen 2026 (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175):
 *
 * - Aufwandskonto einer Ausgabenkategorie von Haben (EXPENSE_CATEGORIES, genau die Nummer): diese Kategorie. Weitere
 *   Standardkonten von sevDesk ohne eigene Kategorie (STANDARD_AUFWAND): die Kategorie mit derselben Zeile der Anlage EÜR
 *   oder „Sonstiger Aufwand“ unter dem Namen des DATEV-Kontos.
 * - Anlagekonto (afa.ts): „anlage“ mit dem Namen des Kontos, keine Ausgabe einer Kategorie, das Anlagegut braucht das
 *   Anlagenverzeichnis. Die Einfuhrumsatzsteuer bleibt außen vor, sie braucht den Bescheid.
 * - Neutrale Konten (NEUTRAL_NAMES): Name des DATEV-Kontos und Kontoart. legacyNeutralKind ordnet den Namen bei GmbH und UG
 *   ein wie den einer Kategorie aus Lexoffice; die Kontoart trägt dieselben Werte wie LegacyAccountKind in @haben/core.
 * - Nebenleistungen zu Steuern (steuerzahlung.ts): abziehbare (Zinsen und Verspätungszuschläge zur Umsatzsteuer) sind
 *   „Sonstiger Aufwand“ unter dem Namen des DATEV-Kontos; nicht abziehbare (§ 4 Abs. 5b, § 12 Nr. 3 EStG, § 10 Nr. 2 KStG)
 *   sind neutral mit der Kontoart der Ertragsteuern, wie die Gewerbesteuer.
 * - Erlöskonto nach den Kontenbereichen des DATEV-Imports (RANGES): „Erlöse“.
 *
 * Stehen beide Nummern da, müssen sie dasselbe ergeben; eine nicht erkannte Nummer zählt als eigenes Ergebnis. Mehrere
 * Antworten zum selben Konto (spätere Abrufe) müssen ebenso übereinstimmen. Sonst, ohne Antwort und ohne Nummer: null, die
 * Position bleibt „Sonstiges“ wie vor #472.
 */

/** Art eines neutralen Kontos für den Abgleich je Jahr; dieselben Werte wie LegacyAccountKind in @haben/core */
export type SevAccountKind = "privat" | "geldtransit" | "darlehen" | "kapital" | "gesellschafter" | "ertragsteuern" | "umsatzsteuer" | "sondervorauszahlung";

export type SevAccountCategory =
  | { art: "ausgabe"; kategorie: ExpenseCategory; name: string }
  | { art: "neutral"; name: string; kontoart: SevAccountKind }
  | { art: "anlage"; name: string }
  | { art: "erloes"; name: string };

/** Felder des Kontostamms, die zählen */
export type SevAccountNumbers = { skr03?: string | null; skr04?: string | null };

/**
 * Kontenrahmen je `accountingSystem` in sevDesk (GET /AccountingSystem): 1 SKR03, 2 SKR04; die übrigen (SKRAT, SKRCH,
 * Frankreich, …) kennt Haben nicht.
 */
export const SEV_ACCOUNTING_SYSTEMS: Record<string, Kontenrahmen> = { "1": "SKR03", "2": "SKR04" };

const filled = (value: string | null | undefined) => (value ?? "").trim() !== "";

/**
 * Nummern einer gespeicherten Antwort von GET /AccountingType/{id}?embed=accountingSystemNumber: `skr03` und `skr04`, wie
 * sevDesk sie nennt. Eigene Konten aus sevDesk (Kategorien, die man selbst anlegt) haben beide nicht, nur
 * `accountingSystemNumber` mit `number` (ohne führende Null) und `accountingSystem`, dem Kontenrahmen des sevDesk-Kontos
 * (#3629, test-fixtures/sevdesk/buchhaltung-1.0/accounting-type-eigene.json). Dann zählt diese Nummer in diesem
 * Kontenrahmen; ohne erkannten Kontenrahmen keine Nummer.
 */
export function sevAccountNumbersOf(raw: { skr03?: unknown; skr04?: unknown; accountingSystemNumber?: unknown }): SevAccountNumbers {
  const text = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : null);
  const [skr03, skr04] = [text(raw.skr03), text(raw.skr04)];
  if (filled(skr03) || filled(skr04)) return { skr03, skr04 };
  const own = raw.accountingSystemNumber as { number?: unknown; accountingSystem?: { id?: unknown } | null } | null | undefined;
  const number = text(own?.number)?.trim() ?? "";
  const chart = SEV_ACCOUNTING_SYSTEMS[text(own?.accountingSystem?.id) ?? ""];
  if (number === "" || !chart) return { skr03: null, skr04: null };
  return chart === "SKR03" ? { skr03: number, skr04: null } : { skr03: null, skr04: number };
}

/** Nummern eines Buchungskontos aus Buchhaltungsversion 2.0 (`accountDatev`) wie im Kontostamm von 1.0 */
export function sevDatevNumbers(account: { number?: string | number | null; number03?: string | number | null }): SevAccountNumbers {
  const text = (value: string | number | null | undefined) => (value == null ? null : String(value));
  return { skr03: text(account.number03), skr04: text(account.number) };
}

/** Neutrale Konten: Name des DATEV-Kontos und Kontoart */
const NEUTRAL_NAMES = {
  gesellschafter: ["Verbindlichkeiten gegenüber Gesellschaftern", "gesellschafter"],
  kapital: ["Gezeichnetes Kapital", "kapital"],
  darlehen: ["Darlehen", "darlehen"],
  kst: ["Körperschaftsteuer", "ertragsteuern"],
  soli: ["Solidaritätszuschlag", "ertragsteuern"],
  gewst: ["Gewerbesteuer", "ertragsteuern"],
  entnahme: ["Privatentnahmen", "privat"],
  einlage: ["Privateinlagen", "privat"],
  privatsteuern: ["Privatsteuern", "privat"],
  spenden: ["Zuwendungen, Spenden", "privat"],
  sonderausgabenBeschraenkt: ["Sonderausgaben beschränkt", "privat"],
  sonderausgabenUnbeschraenkt: ["Sonderausgaben unbeschränkt", "privat"],
  belastungen: ["Außergewöhnliche Belastungen", "privat"],
  geldtransit: ["Geldtransit", "geldtransit"],
  ustVorauszahlung: ["Umsatzsteuer-Vorauszahlungen", "umsatzsteuer"],
  ustVorjahr: ["Umsatzsteuerverbindlichkeiten Vorjahr", "umsatzsteuer"],
  ustFruehereJahre: ["Umsatzsteuerverbindlichkeiten frühere Jahre", "umsatzsteuer"],
  // Eigene Art: der Bankabgleich bucht die Sondervorauszahlung auf ihr eigenes Konto, nicht auf die Vorauszahlungen
  sondervorauszahlung: ["Umsatzsteuer-Vorauszahlungen 1/11", "sondervorauszahlung"],
} as const satisfies Record<string, readonly [string, SevAccountKind]>;

type NeutralKey = keyof typeof NEUTRAL_NAMES;

/** Neutrale Konten, die Haben selbst nicht bebucht */
const OWN = {
  SKR03: {
    kapital: "0800",
    privatsteuern: "1810",
    darlehenForderung: ["1550", "1551", "1555"],
    sonderausgabenBeschraenkt: "1820",
    sonderausgabenUnbeschraenkt: "1830",
    belastungen: "1850",
  },
  SKR04: {
    kapital: "2900",
    privatsteuern: "2150",
    darlehenForderung: ["1360", "1361", "1365"],
    sonderausgabenBeschraenkt: "2200",
    sonderausgabenUnbeschraenkt: "2230",
    belastungen: "2280",
  },
} as const satisfies Record<Kontenrahmen, Record<string, string | readonly string[]>>;

/** Neutrale Konten je Kontenrahmen: Nummer → Art */
const NEUTRAL: Record<Kontenrahmen, Map<string, NeutralKey>> = { SKR03: neutralAccounts("SKR03"), SKR04: neutralAccounts("SKR04") };

function neutralAccounts(kr: Kontenrahmen): Map<string, NeutralKey> {
  const out = new Map<string, NeutralKey>();
  const own = OWN[kr];
  const a = ACCOUNTS[kr];
  // Verbindlichkeiten gegenüber Gesellschaftern samt Restlaufzeiten, wie in ACCOUNT_NAMES
  for (const [account, name] of Object.entries(ACCOUNT_NAMES[kr])) if (name.startsWith(NEUTRAL_NAMES.gesellschafter[0])) out.set(account, "gesellschafter");
  out.set(own.kapital, "kapital");
  out.set(a.privatentnahmen, "entnahme");
  out.set(a.privateinlagen, "einlage");
  out.set(own.privatsteuern, "privatsteuern");
  out.set(a.spenden, "spenden");
  out.set(own.sonderausgabenBeschraenkt, "sonderausgabenBeschraenkt");
  out.set(own.sonderausgabenUnbeschraenkt, "sonderausgabenUnbeschraenkt");
  out.set(own.belastungen, "belastungen");
  out.set(a.geldtransit, "geldtransit");
  out.set(a.ustVorauszahlung, "ustVorauszahlung");
  out.set(a.sondervorauszahlung, "sondervorauszahlung");
  out.set(STEUER_KONTEN[kr].ustVorjahr, "ustVorjahr");
  out.set(STEUER_KONTEN[kr].ustFruehereJahre, "ustFruehereJahre");
  // Aufgenommene Darlehen (Verbindlichkeiten, wie in darlehen.ts) und gewährte (Forderungen): beides Finanzierung
  const darlehen = DARLEHEN_KONTEN[kr];
  for (const account of [...Object.values(darlehen.bank), ...Object.values(darlehen.sonstige), ...own.darlehenForderung]) out.set(account, "darlehen");
  const steuer = KAPG_STEUER_KONTEN[kr];
  for (const account of [...steuer.kst, ...steuer.kstVorjahre]) out.set(account, "kst");
  for (const account of [...steuer.soli, ...steuer.soliWeitere]) out.set(account, "soli");
  for (const account of [...steuer.gewst, ...steuer.gewstVorjahre]) out.set(account, "gewst");
  return out;
}

type StandardAufwand = { SKR03: string; SKR04: string } & ({ kategorie: ExpenseCategory } | { name: string });

/**
 * Aufwandskonten, die sevDesk als Standardkonto anbietet und für die Haben keine eigene Ausgabenkategorie hat (Echtlauf
 * #472). Mit Kategorie: die mit derselben Zeile der Anlage EÜR (Abschluss- und Prüfungskosten wie Buchführung, Roh-,
 * Hilfs- und Betriebsstoffe wie Waren, Garagenmiete wie die übrigen Kfz-Kosten, Werkzeuge und Kleingeräte wie
 * Betriebsbedarf). Ohne: „Sonstiger Aufwand“ unter dem Namen des DATEV-Kontos. SKR03 2309 / SKR04 6969 („Sonstige
 * Aufwendungen unregelmäßig“) fehlt: DATEV führt es seit 2026 als freies Konto, die Nummer sagt nichts mehr.
 */
const STANDARD_AUFWAND: Record<string, StandardAufwand> = {
  abschluss: { SKR03: "4957", SKR04: "6827", kategorie: "buchfuehrung" },
  werkzeuge: { SKR03: "4985", SKR04: "6845", kategorie: "betriebsbedarf" },
  rohstoffe: { SKR03: "3000", SKR04: "5100", kategorie: "wareneinkauf" },
  garage: { SKR03: "4550", SKR04: "6550", kategorie: "kfzSonstige" },
  // Der nicht abziehbare Teil einer Bewirtung: Haben führt die ganze Bewirtung in einer Kategorie und teilt sie in der EÜR
  bewirtungNichtAbziehbar: { SKR03: "4654", SKR04: "6644", kategorie: "bewirtung" },
  zinsenKurz: { SKR03: "2110", SKR04: "7310", name: "Zinsaufwendungen für kurzfristige Verbindlichkeiten" },
  zinsenLang: { SKR03: "2120", SKR04: "7320", name: "Zinsaufwendungen für langfristige Verbindlichkeiten" },
  minijobLohn: { SKR03: "4195", SKR04: "6035", name: "Löhne für Minijobs" },
  minijobPauschal: { SKR03: "4194", SKR04: "6036", name: "Pauschale Steuer für Minijobber" },
  abgaben: { SKR03: "4390", SKR04: "6430", name: "Sonstige Abgaben" },
};

/** Ergebnis einer Nummer als Schlüssel zum Vergleich; "?" = nicht erkannt, null = keine Nummer */
function numberKey(kr: Kontenrahmen, value: string | null | undefined): string | null {
  const account = (value ?? "").trim();
  if (account === "") return null;
  if (!/^[0-9]{1,4}$/.test(account)) return "?";
  const padded = account.padStart(4, "0");
  for (const [key, accounts] of Object.entries(EXPENSE_CATEGORIES) as [ExpenseCategory, (typeof EXPENSE_CATEGORIES)[ExpenseCategory]][]) {
    if (hatEigenschaft(key, "aufwand") && accounts[kr] === padded) return `ausgabe:${key}`;
  }
  for (const [key, entry] of Object.entries(STANDARD_AUFWAND)) {
    if (entry[kr] === padded) return "kategorie" in entry ? `ausgabe:${entry.kategorie}` : `aufwand:${key}`;
  }
  // Schlüssel nach der Art der Anlage, damit SKR03 und SKR04 dasselbe ergeben
  // Nebenleistungen zu Steuern: Schlüssel nach der Stelle in der Liste, die in SKR03 und SKR04 dieselbe Reihenfolge hat
  const abziehbar = abziehbareNebenleistungen(kr).indexOf(padded);
  if (abziehbar >= 0) return `nebenleistung:${abziehbareNebenleistungen("SKR03")[abziehbar]}`;
  const nichtAbziehbar = nichtAbziehbareNebenleistungen(kr).indexOf(padded);
  if (nichtAbziehbar >= 0) return `nebenleistungNicht:${nichtAbziehbareNebenleistungen("SKR03")[nichtAbziehbar]}`;
  const anlage = Object.entries(ASSET_ACCOUNTS[kr].anlage).find(([, konto]) => konto === padded);
  if (anlage) return `anlage:${ASSET_ACCOUNTS.SKR03.anlage[anlage[0] as keyof typeof ASSET_ACCOUNTS.SKR03.anlage]}`;
  const neutral = NEUTRAL[kr].get(padded);
  if (neutral) return `neutral:${neutral}`;
  const n = Number(padded);
  if (RANGES[kr].erloese.some(([from, to]) => n >= from && n <= to)) return "erloes";
  return "?";
}

function fromKey(key: string): SevAccountCategory | null {
  if (key === "erloes") return { art: "erloes", name: "Erlöse" };
  const [art, rest] = key.split(":") as [string, string];
  if (art === "ausgabe") return { art, kategorie: rest as ExpenseCategory, name: EXPENSE_CATEGORIES[rest as ExpenseCategory].label };
  if (art === "aufwand") return { art: "ausgabe", kategorie: "sonstiges", name: (STANDARD_AUFWAND[rest] as { name: string }).name };
  if (art === "anlage") return { art, name: ASSET_ACCOUNT_NAMES.SKR03[rest]! };
  if (art === "nebenleistung") return { art: "ausgabe", kategorie: "sonstiges", name: STEUER_KONTO_NAMEN.SKR03[rest]! };
  if (art === "nebenleistungNicht") return { art: "neutral", name: STEUER_KONTO_NAMEN.SKR03[rest]!, kontoart: "ertragsteuern" };
  if (art === "neutral") {
    const [name, kontoart] = NEUTRAL_NAMES[rest as NeutralKey];
    return { art, name, kontoart };
  }
  return null;
}

/**
 * Kategorie aus allen gespeicherten Antworten zu einem Konto; null = unklar, die Position bleibt „Sonstiges“. Eine Antwort
 * ohne Nummer zählt nicht, etwa ein Abruf vor `accountingSystemNumber` neben einem späteren mit.
 */
export function sevAccountCategory(answers: readonly SevAccountNumbers[]): SevAccountCategory | null {
  const keys = new Set<string>();
  for (const answer of answers) {
    for (const k of [numberKey("SKR03", answer.skr03), numberKey("SKR04", answer.skr04)]) if (k !== null) keys.add(k);
  }
  if (keys.size !== 1) return null;
  return fromKey([...keys][0]!);
}
