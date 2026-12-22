import { ASSET_ACCOUNT_NAMES, ASSET_ACCOUNTS } from "./afa.ts";
import { kostenartOf } from "./bwa-kostenart.ts";
import { DARLEHEN_KONTEN } from "./darlehen.ts";
import { EBILANZ_KONTEN, ebilanzPosition } from "./ebilanz.ts";
import { bereichPosten } from "./hgb.ts";
import { GEWST_HINZURECHNUNG_STANDARDKONTEN, hinzurechnungArt, hinzurechnungText } from "./gewerbesteuer.ts";
import { KAPG_STEUER_KONTEN } from "./koerperschaft.ts";
import { LOHN_KONTEN } from "./lohn-buchung.ts";
import { KONTENAENDERUNGEN } from "./kontenaenderungen.ts";
import { ledgerManagedAccounts, SACHENTNAHME_KONTEN } from "./manual.ts";
import { PAUSCHALE_KONTEN } from "./pauschalen.ts";
import { ACCOUNT_NAMES, ACCOUNTS, EXPENSE_CATEGORIES, kategorienMit, type ExpenseCategory, type Kontenrahmen } from "./posting.ts";
import { PRIVATE_USE_ACCOUNT_NAMES, PRIVATE_USE_ACCOUNTS } from "./private-use.ts";
import { STEUER_KONTEN } from "./steuerzahlung.ts";
import { VORTRAG_ACCOUNTS } from "./vortrag.ts";

/*
 * Eigene Sachkonten (#270, Stufe 1): ein Aufwandskonto mit eigener Nummer und eigenem Namen. Für Steuer, EÜR und E-Bilanz
 * zählt es wie seine Elternkategorie; die Auswertungen nach Kontonummer lösen es vorher auf deren Konto auf. Nummer und
 * Elternkategorie prüft dieselbe Regel beim Anlegen, im Server und in der Oberfläche.
 */

/**
 * Aufwandsklasse des Kontenrahmens: SKR03 4000 bis 4999 (betriebliche Aufwendungen), SKR04 6000 bis 6999. Im SKR04 liegen dort neben den sonstigen
 * betrieblichen Aufwendungen auch Personalaufwand (6000 bis 6171) und Abschreibungen (6200 bis 6291, hgb.ts BEREICHE); welcher Bereich gilt,
 * entscheidet die Elternkategorie (ownAccountProblem).
 */
const CLASS_PREFIX: Record<Kontenrahmen, string> = { SKR03: "4", SKR04: "6" };
const CLASS_RANGE: Record<Kontenrahmen, string> = { SKR03: "4000 bis 4999", SKR04: "6000 bis 6999" };

/** Elternkategorien, die ein eigenes Konto im Kontenrahmen haben darf: Aufwand mit Konto in der Aufwandsklasse */
export function ownAccountParents(kontenrahmen: Kontenrahmen): ExpenseCategory[] {
  return kategorienMit("eigenesKonto").filter((kategorie) => EXPENSE_CATEGORIES[kategorie][kontenrahmen].startsWith(CLASS_PREFIX[kontenrahmen]));
}

/** Alle vierstelligen Nummern in Schlüsseln und Werten; unter einem Schlüssel SKR03 oder SKR04 nur für diesen Rahmen */
function collect(value: unknown, into: Record<Kontenrahmen, Set<string>>, only?: Kontenrahmen): void {
  const add = (nummer: string) => {
    if (!/^\d{4}$/.test(nummer)) return;
    for (const kr of only ? [only] : (["SKR03", "SKR04"] as const)) into[kr].add(nummer);
  };
  if (typeof value === "string") {
    add(value);
    return;
  }
  if (value === null || typeof value !== "object") return;
  for (const [key, inner] of Object.entries(value)) {
    add(key);
    collect(inner, into, key === "SKR03" || key === "SKR04" ? key : only);
  }
}

/** Die Tabellen der Konten, auf die Haben heute bucht */
const BEBUCHT = [
  ACCOUNTS,
  EXPENSE_CATEGORIES,
  ASSET_ACCOUNTS,
  PRIVATE_USE_ACCOUNTS,
  PAUSCHALE_KONTEN,
  LOHN_KONTEN,
  STEUER_KONTEN,
  DARLEHEN_KONTEN,
  KAPG_STEUER_KONTEN,
  GEWST_HINZURECHNUNG_STANDARDKONTEN,
  SACHENTNAHME_KONTEN,
  VORTRAG_ACCOUNTS,
];

function nummernAus(quellen: readonly unknown[]): Record<Kontenrahmen, Set<string>> {
  const into: Record<Kontenrahmen, Set<string>> = { SKR03: new Set(), SKR04: new Set() };
  for (const quelle of quellen) collect(quelle, into);
  return into;
}

const BEBUCHT_KONTONUMMERN: Record<Kontenrahmen, ReadonlySet<string>> = nummernAus(BEBUCHT);

/**
 * Nummern, auf die Haben heute selbst bucht, ohne frühere Konten und ohne Konten, die nur einen Namen oder eine Position
 * tragen. Eine frühere Nummer (kontenaenderungen.ts) darf hier nicht wieder auftauchen: Die Auswertungen läsen sonst alte
 * Buchungen als das neue Konto.
 */
export function heuteBebuchteKonten(kontenrahmen: Kontenrahmen): ReadonlySet<string> {
  return BEBUCHT_KONTONUMMERN[kontenrahmen];
}

const reservedCache: Partial<Record<Kontenrahmen, ReadonlySet<string>>> = {};
const festCache: Partial<Record<Kontenrahmen, ReadonlySet<string>>> = {};

/**
 * Die Quellen der gesperrten Nummern, die nur eine Zuordnung tragen: Standardkonten der Gewerbesteuer-Hinzurechnung und
 * E-Bilanz-Position. Ein Kontenname gehört nicht dazu: Haben zeigte ihn statt des Namens eines eigenen Kontos (accountName im
 * Journal). Die Unterkonten der Hinzurechnung sperrt nur eine Elternkategorie aus einer anderen Gruppe (ownAccountNumberReserved).
 */
const NUR_ZUORDNUNG: readonly unknown[] = [GEWST_HINZURECHNUNG_STANDARDKONTEN, EBILANZ_KONTEN];

/**
 * Gesperrte Nummern, auf die Haben selbst bucht, früher gebucht hat (kontenaenderungen.ts), die einen Namen tragen oder die
 * das Hauptbuch führt (Bank, Kasse, Forderungen, Verbindlichkeiten, Steuer, Anlagen); anders als NUR_ZUORDNUNG nie frei
 */
function festBelegteKonten(kontenrahmen: Kontenrahmen): ReadonlySet<string> {
  const cached = festCache[kontenrahmen];
  if (cached) return cached;
  const bebucht = BEBUCHT.filter((quelle) => quelle !== GEWST_HINZURECHNUNG_STANDARDKONTEN);
  const into = nummernAus([...bebucht, KONTENAENDERUNGEN, ACCOUNT_NAMES, ASSET_ACCOUNT_NAMES, PRIVATE_USE_ACCOUNT_NAMES]);
  for (const nummer of ledgerManagedAccounts(kontenrahmen).keys()) if (/^\d{4}$/.test(nummer)) into[kontenrahmen].add(nummer);
  festCache[kontenrahmen] = into[kontenrahmen];
  return into[kontenrahmen];
}

/**
 * Ob eine gesperrte Nummer als eigenes Konto unter der Elternkategorie frei ist (#2363): Haben kennt sie nur für Hinzurechnung
 * und E-Bilanz, und sie zählt wie das Konto der Elternkategorie, also in derselben Gruppe der Hinzurechnung, auf
 * derselben Position der E-Bilanz und mit derselben Kostenart der BWA. Dann ändert die Auflösung auf das Konto der Kategorie
 * (resolveOwnAccount) nichts an Steuer, E-Bilanz und BWA, und die Steuerberatung liest die Nummer im DATEV-Export so, wie Haben
 * sie zählt. Etwa SKR03 4810 „Mietleasing bewegliche Wirtschaftsgüter für technische Anlagen und Maschinen“ unter der Kategorie
 * auf 4965; nicht 4810 unter „Kfz: Leasing“, das in der BWA bei den Fahrzeugkosten steht.
 */
function wieKontoDerKategorie(kontenrahmen: Kontenrahmen, account: string, parentCategory: ExpenseCategory): boolean {
  if (festBelegteKonten(kontenrahmen).has(account) || !Object.hasOwn(EXPENSE_CATEGORIES, parentCategory)) return false;
  const konto = EXPENSE_CATEGORIES[parentCategory][kontenrahmen];
  const art = hinzurechnungArt(kontenrahmen, account);
  return (
    art !== undefined &&
    art === hinzurechnungArt(kontenrahmen, konto) &&
    ebilanzPosition(kontenrahmen, account, 1) === ebilanzPosition(kontenrahmen, konto, 1) &&
    kostenartOf(kontenrahmen, account) === kostenartOf(kontenrahmen, konto)
  );
}

/**
 * Nummern, die Haben für eigene Zwecke belegt: die Konten der Kategorien, der Buchungen (Bank, Erlöse, Steuer, Lohn, Privat,
 * Gesellschafter, Darlehen, Pauschalen, Anlagen, Körperschaftsteuer), frühere Konten (kontenaenderungen.ts) und alle Konten
 * mit Namen oder E-Bilanz-Zuordnung. Ein eigenes Konto darf keine davon nehmen, sonst deutete es bestehende Buchungen um;
 * Ausnahme sind Nummern, die wie das Konto der Elternkategorie zählen (ownAccountNumberReserved).
 */
export function reservedAccountNumbers(kontenrahmen: Kontenrahmen): ReadonlySet<string> {
  reservedCache[kontenrahmen] ??= new Set([...festBelegteKonten(kontenrahmen), ...nummernAus(NUR_ZUORDNUNG)[kontenrahmen]]);
  return reservedCache[kontenrahmen];
}

/**
 * Ob die Nummer für ein eigenes Konto unter der Elternkategorie gesperrt ist: gesperrt (reservedAccountNumbers) und nicht wie
 * das Konto der Elternkategorie (wieKontoDerKategorie); ohne Elternkategorie (null) zählt jede gesperrte Nummer. Ein Unterkonto
 * der Hinzurechnung ist gesperrt, wenn die Elternkategorie nicht zu seiner Gruppe zählt (#1348).
 */
export function ownAccountNumberReserved(kontenrahmen: Kontenrahmen, account: string, parentCategory: ExpenseCategory | null): boolean {
  if (!reservedAccountNumbers(kontenrahmen).has(account)) return ownAccountHinzurechnungKonflikt(kontenrahmen, account, parentCategory) !== null;
  return parentCategory === null || !wieKontoDerKategorie(kontenrahmen, account, parentCategory);
}

export interface OwnAccountInput {
  kontenrahmen: Kontenrahmen;
  account: string;
  name: string;
  parentCategory: ExpenseCategory;
}

export const OWN_ACCOUNT_NAME_MAX = 80;

/** Warum ein eigenes Konto so nicht angelegt werden kann; null, wenn es geht. Ob das Journal die Nummer schon kennt, prüft der Server. */
export function ownAccountProblem(input: OwnAccountInput): string | null {
  return ownAccountNumberProblem(input) ?? ownAccountNameProblem(input.name);
}

/**
 * Der Teil von ownAccountProblem, der am Feld der Nummer steht: Form, Kontenklasse, schon belegt, passende Elternkategorie.
 * Ohne Elternkategorie (null) nur, was nicht von ihr abhängt.
 */
export function ownAccountNumberProblem({
  kontenrahmen,
  account,
  parentCategory,
}: {
  kontenrahmen: Kontenrahmen;
  account: string;
  parentCategory: ExpenseCategory | null;
}): string | null {
  if (!/^\d{4}$/.test(account)) return "Die Kontonummer hat genau vier Ziffern.";
  if (!account.startsWith(CLASS_PREFIX[kontenrahmen])) return `Im ${kontenrahmen} liegen Aufwandskonten von ${CLASS_RANGE[kontenrahmen]}.`;
  if (ownAccountNumberReserved(kontenrahmen, account, parentCategory)) {
    const konflikt = ownAccountHinzurechnungKonflikt(kontenrahmen, account, parentCategory);
    if (!konflikt) return `Das Konto ${account} ist in Haben schon belegt.`;
    return `Das Konto ${account} zählt im DATEV-Kontenrahmen zur Hinzurechnung bei der Gewerbesteuer (${konflikt.gruppe}), die Elternkategorie ${konflikt.kategorie} nicht dorthin. Wähle eine Elternkategorie aus derselben Gruppe oder eine andere Nummer.`;
  }
  if (parentCategory === null) return null;
  if (!ownAccountParents(kontenrahmen).includes(parentCategory)) return "Diese Elternkategorie kann kein eigenes Konto haben.";
  // Die Steuerberatung bekommt im DATEV-Stapel die eigene Nummer und legt sie nach dem Kontenrahmen aus: Liegt sie in einem
  // anderen Bereich als das Konto der Kategorie, zählt das Konto dort als andere Art Aufwand als in Haben (#270)
  const eigen = bereichPosten(kontenrahmen, account);
  const kategorie = bereichPosten(kontenrahmen, EXPENSE_CATEGORIES[parentCategory][kontenrahmen]);
  if (eigen === null || kategorie === null || eigen[0] !== kategorie[0] || eigen[1] !== kategorie[1]) {
    return `Die Nummer muss im Bereich von ${EXPENSE_CATEGORIES[parentCategory][kontenrahmen]} (${EXPENSE_CATEGORIES[parentCategory].label}) liegen, sonst legt die Steuerberatung das Konto im DATEV-Export als andere Art Aufwand aus.`;
  }
  return null;
}

/**
 * Ob eine Nummer aus der Gewerbesteuer-Hinzurechnung unter einer Elternkategorie liegt, die nicht zur selben Gruppe zählt: Die
 * Steuerberatung rechnete das Konto nach dem Kontenrahmen hinzu, Haben nach der Kategorie nicht oder in einer anderen Gruppe
 * (#1348). Liefert die Gruppe der Nummer und die Kategorie für die Meldung; null, wenn das nicht zutrifft oder die Nummer aus
 * einem anderen Grund fest belegt ist.
 */
export function ownAccountHinzurechnungKonflikt(
  kontenrahmen: Kontenrahmen,
  account: string,
  parentCategory: ExpenseCategory | null,
): { gruppe: string; kategorie: string } | null {
  if (parentCategory === null || !Object.hasOwn(EXPENSE_CATEGORIES, parentCategory) || festBelegteKonten(kontenrahmen).has(account)) return null;
  const art = hinzurechnungArt(kontenrahmen, account);
  const kategorie = EXPENSE_CATEGORIES[parentCategory];
  if (art === undefined || art === hinzurechnungArt(kontenrahmen, kategorie[kontenrahmen])) return null;
  return { gruppe: hinzurechnungText(kontenrahmen, art), kategorie: `${kategorie.label} (${kategorie[kontenrahmen]})` };
}

/** Der Name eines eigenen Kontos: nicht leer, höchstens OWN_ACCOUNT_NAME_MAX Zeichen */
export function ownAccountNameProblem(name: string): string | null {
  // Zeichen wie die Datenbank zählt (length), nicht UTF-16-Einheiten
  const nameLength = Array.from(name.trim()).length;
  return nameLength === 0 || nameLength > OWN_ACCOUNT_NAME_MAX ? `Der Name fehlt oder ist länger als ${OWN_ACCOUNT_NAME_MAX} Zeichen.` : null;
}

/** Das Konto, mit dem Steuer, EÜR und E-Bilanz rechnen: bei einem eigenen Konto das seiner Elternkategorie, sonst unverändert */
export function resolveOwnAccount(kontenrahmen: Kontenrahmen, account: string, eigene: ReadonlyMap<string, ExpenseCategory>): string {
  const parent = eigene.get(account);
  // Eine Elternkategorie, die es nicht mehr gibt, lässt das Konto, wie es ist, statt jede Auswertung abbrechen zu lassen
  return parent && parent in EXPENSE_CATEGORIES ? EXPENSE_CATEGORIES[parent][kontenrahmen] : account;
}
