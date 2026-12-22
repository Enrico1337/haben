import { legacyAccountKindOf, type ExpenseCategory, type LegacyAccountKind } from "@haben/core";
import { sevAccountCategory, sevAccountNumbersOf, sevDatevNumbers, type SevAccountCategory, type SevAccountNumbers } from "@haben/import";
import { sql, type SQL } from "drizzle-orm";
import { db } from "../../db/index.ts";
import type { LegacyCategoryRow } from "../../db/schema.ts";

/*
 * Kategorie je Position eines Belegs aus sevDesk (#472), zur Laufzeit; die Archivkopie bleibt unverändert. Die Positionen
 * stehen in `raw.positions` in derselben Reihenfolge wie `categories` (mapSevVoucher). In Buchhaltungsversion 1.0 nennt eine
 * Position nur die ID ihres Kontos, die Nummern stehen im gespeicherten Kontostamm (sevdesk_accounting_types, abgerufen in
 * sevdesk-kontoart-abruf.ts). Der ist klein (ein Eintrag je Konto und Stand): Er wird einmal je Abfrage gelesen, nicht je
 * Beleg in SQL nachgeschlagen, damit Abgleich und Zeitraumabfrage keine weitere korrelierte Unterabfrage auf eine Tabelle
 * bekommen. In 2.0 steht das Konto mit seinen Nummern in der Position (`accountDatev`), es braucht keinen Kontostamm. Bringt
 * eine Position `accountingType` samt `skr03`/`skr04` mit (in 2.0 ohne `accountDatev`, belegt in belege-credit-debit.json),
 * zählen diese Nummern, wenn der Kontostamm zu dem Konto keine Antwort hat. Ohne jede Nummer bleibt die Position
 * „Sonstiges“.
 */

/** Positionen eines Belegs als Mengenfunktion für `from`; ohne Positionen leer */
export function sevdeskPositions(alias: string): SQL {
  return sql.raw(`jsonb_array_elements(case when jsonb_typeof(${alias}.raw->'positions') = 'array' then ${alias}.raw->'positions' else '[]'::jsonb end)`);
}

/**
 * Konto einer Position aus Buchhaltungsversion 1.0 (jsonb), die ID im Kontostamm. Mit `accountDatev` (2.0) zählt jenes, wie
 * in mapSevVoucher, und das hier null.
 */
export function sevdeskPositionAccount(position: string): SQL<string | null> {
  return sql.raw(`case when coalesce(${position}->'accountDatev'->>'id', '') = '' then ${position}->'accountingType'->>'id' end`) as SQL<string | null>;
}

/**
 * Konto einer Position: nur die ID im Kontostamm, oder das Konto mit den Nummern aus der Position. `stamm`: aus
 * `accountingType`, eine Antwort im Kontostamm geht vor; sonst `accountDatev` (2.0).
 */
export type SevdeskPositionAccount = string | ({ id: string; stamm: boolean } & SevAccountNumbers);

/** Konto je Position eines Belegs aus sevDesk, in der Reihenfolge der Positionen; andere Quellen null */
export function sevdeskPositionAccounts(alias: string): SQL<(SevdeskPositionAccount | null)[] | null> {
  const field = (ref: string, name: string) => `p.value->'${ref}'->>'${name}'`;
  const filled = (value: string) => `coalesce(${value}, '') <> ''`;
  const type = (name: string) => field("accountingType", name);
  return sql<(SevdeskPositionAccount | null)[] | null>`(case when ${sql.raw(alias)}.source = 'sevdesk' then
    (select coalesce(jsonb_agg(${sql.raw(`case when ${filled(field("accountDatev", "id"))}
        then jsonb_build_object('id', ${field("accountDatev", "id")}, 'stamm', false, 'skr03', ${field("accountDatev", "number03")}, 'skr04', ${field("accountDatev", "number")})
        when ${filled(type("id"))} and (${filled(type("skr03"))} or ${filled(type("skr04"))})
        then jsonb_build_object('id', ${type("id")}, 'stamm', true, 'skr03', ${type("skr03")}, 'skr04', ${type("skr04")})
        else to_jsonb(${type("id")}) end`)} order by p.ordinality), '[]'::jsonb)
      from ${sevdeskPositions(alias)} with ordinality p) end)`;
}

type PositionRef = { id?: unknown; number?: string | number | null; number03?: string | number | null; skr03?: unknown; skr04?: unknown } | null;

/** Wie sevdeskPositionAccounts, aus der gespeicherten Antwort eines einzelnen Belegs */
export function sevdeskPositionAccountsOf(raw: unknown): (SevdeskPositionAccount | null)[] | null {
  const positions = (raw as { positions?: unknown } | null)?.positions;
  if (!Array.isArray(positions)) return null;
  const text = (value: unknown) => (value == null || value === "" ? null : String(value));
  return positions.map((p: { accountDatev?: PositionRef; accountingType?: PositionRef } | null): SevdeskPositionAccount | null => {
    const datev = text(p?.accountDatev?.id);
    if (datev) return { id: datev, stamm: false, ...sevDatevNumbers(p!.accountDatev!) };
    const type = p?.accountingType;
    const id = text(type?.id);
    const [skr03, skr04] = [text(type?.skr03), text(type?.skr04)];
    return id && (skr03 || skr04) ? { id, stamm: true, skr03, skr04 } : id;
  });
}

/**
 * Konto je Kategorie: in der Reihenfolge der Positionen. Eine Kategorie mehr als Positionen ist das Trinkgeld (mapSevVoucher,
 * 0 % auf dem Konto der Hauptposition); es bekommt das Konto der Position mit derselben Kennung. Sonst, wenn die Positionen
 * nicht zu den Kategorien passen, null.
 */
function accountsOfCategories(categories: readonly unknown[], accounts: (SevdeskPositionAccount | null)[] | null): (SevdeskPositionAccount | null)[] | null {
  if (!accounts) return null;
  if (accounts.length === categories.length) return accounts;
  if (categories.length !== accounts.length + 1) return null;
  const idOf = (c: unknown) => (c as { categoryId?: unknown } | null)?.categoryId;
  const tip = categories.at(-1) as { categoryId?: unknown; rate?: unknown; tax?: unknown } | null;
  if (tip?.rate !== 0 || tip.tax !== 0) return null;
  const main = categories.findIndex((c, i) => i < accounts.length && idOf(c) === tip.categoryId);
  return main < 0 ? null : [...accounts, accounts[main]!];
}

/** Kennung eines Kontos für Hinweise */
const accountId = (account: SevdeskPositionAccount) => (typeof account === "string" ? account : account.id);

/** Wert eines Kontos aus dem Kontostamm, sonst aus den Nummern der Position; undefined = ohne Nummer und ohne Antwort */
function resolve<T>(account: SevdeskPositionAccount, stamm: Map<string, T | null>, fromNumbers: (numbers: SevAccountNumbers[]) => T | null) {
  if (typeof account === "string") return stamm.get(account);
  if (account.stamm && stamm.has(account.id)) return stamm.get(account.id);
  return fromNumbers([account]);
}

export type SevdeskAccountCategories = Map<string, SevAccountCategory | null>;

/**
 * Alle gespeicherten Antworten des Kontostamms je Konto, als Nummern nach SKR03 und SKR04; ein eigenes Konto mit der
 * Nummer aus `accountingSystemNumber` (sevAccountNumbersOf). Die Archivkopie bleibt unverändert.
 */
async function accountAnswers(): Promise<{ id: string; answers: SevAccountNumbers[] }[]> {
  const rows = await db.execute<{ id: string; answers: Parameters<typeof sevAccountNumbersOf>[0][] }>(sql`
    select accounting_type_id as id,
      jsonb_agg(jsonb_build_object('skr03', raw->'skr03', 'skr04', raw->'skr04', 'accountingSystemNumber', raw->'accountingSystemNumber')) as answers
    from sevdesk_accounting_types group by accounting_type_id`);
  return rows.map((r) => ({ id: r.id, answers: r.answers.map(sevAccountNumbersOf) }));
}

/** Kategorie je Konto aus allen gespeicherten Antworten; ein Konto ohne Antwort fehlt in der Map */
export async function loadSevdeskAccountCategories(): Promise<SevdeskAccountCategories> {
  return new Map((await accountAnswers()).map((r) => [r.id, sevAccountCategory(r.answers)]));
}

export type SevdeskAccountKinds = Map<string, LegacyAccountKind | null>;

/**
 * Kontoart je Konto (Privates, Darlehen, Umsatzsteuer an das Finanzamt, …) aus allen gespeicherten Antworten: Daran erkennt
 * der Abgleich im Einzelunternehmen, was weder Einnahme noch Ausgabe ist, denn sevDesk setzt das Kennzeichen `privat` nie.
 */
export async function loadSevdeskAccountKinds(): Promise<SevdeskAccountKinds> {
  return new Map((await accountAnswers()).map((r) => [r.id, legacyAccountKindOf(r.answers)]));
}

/** Kontoart je Position eines Belegs; null bei anderen Quellen und wenn die Positionen nicht zu den Kategorien passen */
export function sevdeskAccountKinds(
  categories: readonly unknown[],
  accounts: (SevdeskPositionAccount | null)[] | null,
  kinds: SevdeskAccountKinds,
): (LegacyAccountKind | null)[] | null {
  const aligned = accountsOfCategories(categories, accounts);
  if (!aligned) return null;
  return aligned.map((account) => {
    if (!account) return null;
    return resolve(account, kinds, legacyAccountKindOf) ?? null;
  });
}

export const unknownAccountName = (account: string) => `Sonstiges (Buchungskonto ${account} nicht erkannt)`;

/**
 * Kategorien eines Belegs mit dem Namen aus dem Kontostamm: Kategorie von Haben, Name des DATEV-Kontos oder „Erlöse“.
 * Ein Konto ohne Antwort oder ohne erkannte Nummer bleibt „Sonstiges“ und sagt es. Positionen ohne Konto und Belege, deren
 * Positionen nicht zu den Kategorien passen, bleiben wie gespeichert.
 */
export function sevdeskCategories(
  categories: LegacyCategoryRow[],
  accounts: (SevdeskPositionAccount | null)[] | null,
  known: SevdeskAccountCategories,
): LegacyCategoryRow[] {
  const aligned = accountsOfCategories(categories, accounts);
  if (!aligned) return categories;
  return categories.map((c, i) => {
    const account = aligned[i];
    if (!account) return c;
    return { ...c, name: resolve(account, known, sevAccountCategory)?.name ?? unknownAccountName(accountId(account)) };
  });
}

/**
 * Ausgabenkategorie für einen übernommenen Beleg (eine Kategorie je Beleg): die der Position mit dem größten Nettobetrag,
 * wenn ihr Konto eine Ausgabenkategorie ergibt; sonst null, dann gilt die bisherige Zuordnung („Sonstiges“).
 */
export function sevdeskExpenseCategory(
  categories: LegacyCategoryRow[],
  accounts: (SevdeskPositionAccount | null)[] | null,
  known: SevdeskAccountCategories,
): ExpenseCategory | null {
  const aligned = accountsOfCategories(categories, accounts);
  if (!aligned || categories.length === 0) return null;
  const largest = categories.reduce((best, c, i) => (Math.abs(c.net) > Math.abs(categories[best]!.net) ? i : best), 0);
  const account = aligned[largest];
  const category = account ? resolve(account, known, sevAccountCategory) : null;
  return category?.art === "ausgabe" ? category.kategorie : null;
}
