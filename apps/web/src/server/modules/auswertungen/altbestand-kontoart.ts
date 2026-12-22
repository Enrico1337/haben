import { RANGES, SEV_ACCOUNTING_SYSTEMS } from "@haben/import";
import { sql, type SQL } from "drizzle-orm";

const ranges = (list: [number, number][]) => `array[${list.map(([from, to]) => `int4range(${from}, ${to}, '[]')`).join(", ")}]`;

/**
 * Art einer Kontonummer wie datevAccountKind mit vierstelligen Sachkonten: 'erloes', 'aufwand', sonst 'sonstig' (auch
 * Steuerkonten, längere Nummern und Text); ohne Nummer null. `value` ist ein SQL-Ausdruck vom Typ text.
 */
export function accountingTypeNumberKind(kontenrahmen: keyof typeof RANGES, value: string): string {
  const { erloese, aufwand } = RANGES[kontenrahmen];
  return `(case when coalesce(${value}, '') = '' then null
    when ${value} !~ '^[0-9]{1,4}$' then 'sonstig'
    when (${value})::int <@ any(${ranges(erloese)}) then 'erloes'
    when (${value})::int <@ any(${ranges(aufwand)}) then 'aufwand'
    else 'sonstig' end)`;
}

/**
 * Nummer einer gespeicherten Antwort nach SKR03 bzw. SKR04 wie sevAccountNumbersOf in @haben/import: `skr03`/`skr04`; fehlen
 * beide (eigenes Konto), `accountingSystemNumber.number` im Kontenrahmen aus `accountingSystem` (1 SKR03, 2 SKR04, #3629).
 */
function answerNumber(raw: string, field: "skr03" | "skr04"): string {
  const chart = field === "skr03" ? "SKR03" : "SKR04";
  const system = Object.keys(SEV_ACCOUNTING_SYSTEMS).find((id) => SEV_ACCOUNTING_SYSTEMS[id] === chart);
  return `(case when coalesce(${raw}->>'skr03', '') = '' and coalesce(${raw}->>'skr04', '') = ''
      and ${raw}->'accountingSystemNumber'->'accountingSystem'->>'id' = '${system}'
    then trim(${raw}->'accountingSystemNumber'->>'number') else ${raw}->>'${field}' end)`;
}

/**
 * Art einer gespeicherten Antwort von GET /AccountingType; ohne Nummer null, die Antwort zählt dann nicht (etwa ein Abruf vor
 * embed=accountingSystemNumber neben einem späteren)
 */
function answerKind(raw: string): string {
  return `(select case when k.k03 is null and k.k04 is null then null
      when coalesce(k.k03, k.k04) = coalesce(k.k04, k.k03) and coalesce(k.k03, k.k04) in ('erloes', 'aufwand') then coalesce(k.k03, k.k04)
      else 'unklar' end
    from (select ${accountingTypeNumberKind("SKR03", answerNumber(raw, "skr03"))} as k03, ${accountingTypeNumberKind("SKR04", answerNumber(raw, "skr04"))} as k04) k)`;
}

function isAccountingTypeNote(alias: string): string {
  return `(${alias}.source = 'sevdesk' and ${alias}.lexoffice_id like 'creditnote/%' and upper(coalesce(${alias}.raw->>'bookingCategory', '')) = 'ACCOUNTING_TYPE')`;
}

/**
 * Art aller Antworten zum Konto der Gutschrift, ohne Antwort null; ein späterer Abruf kann einen neuen Stand anhängen. Eine
 * Antwort ohne Nummer zählt nicht; haben alle keine, unklar.
 */
function stammKind(alias: string): string {
  return `(select case when count(*) = 0 then null when count(distinct sat_kind.kind) = 1 then min(sat_kind.kind) else 'unklar' end as kind
    from (select ${answerKind("sat.raw")} as kind from sevdesk_accounting_types sat
      where sat.accounting_type_id = ${alias}.raw->'accountingType'->>'id') sat_kind)`;
}

/** Jüngste Entscheidung von Hand, sonst null */
function manualKind(alias: string): string {
  return `(select d.kind from sevdesk_accounting_type_decisions d where d.voucher_id = ${alias}.id order by d.created_at desc, d.id desc limit 1)`;
}

/**
 * Erkannter Kontostamm geht vor, ein Widerspruch zur Entscheidung von Hand bleibt unklar; ohne erkannten Kontostamm die
 * Entscheidung. Beide stehen in `from`, nicht in der Spaltenliste einer Unterabfrage: Die zöge Postgres hoch und setzte für
 * jedes `stamm` und `hand` im `case` die ganze Unterabfrage neu ein. Mit den sieben Einsätzen je Beleg im Abgleich trieb
 * das die Kostenschätzung über die Schwellen des JIT; das Übersetzen kostete Sekunden.
 */
function noteKind(alias: string): string {
  return `(select case when s.kind in ('erloes', 'aufwand') then case when h.kind is null or h.kind = s.kind then s.kind else 'unklar' end
      else coalesce(h.kind, 'unklar') end
    from ${stammKind(alias)} s left join ${manualKind(alias)} h on true)`;
}

/** Gutschrift auf Buchungskonto mit Aufwandskonto: Ausgabe-Gutschrift wie Honorar (expenseCreditNote) */
export function accountingTypeExpense(alias: string): string {
  return `(${isAccountingTypeNote(alias)} and ${noteKind(alias)} = 'aufwand')`;
}

export function accountingTypeUnclear(alias: string): SQL<boolean> {
  return sql.raw(`coalesce(${isAccountingTypeNote(alias)} and ${noteKind(alias)} = 'unklar', false)`) as SQL<boolean>;
}

export type AccountingKind = "erloes" | "aufwand";

/** Kontostamm (null ohne Antwort) und Entscheidung von Hand einer Gutschrift auf ein Buchungskonto */
export type AccountingTypeKinds = { stamm: AccountingKind | "unklar" | null; hand: AccountingKind | null };

/** Beide Quellen der Kontoart, nur für Gutschriften auf ein Buchungskonto, sonst null */
export function accountingTypeKinds(alias: string): SQL<AccountingTypeKinds | null> {
  return sql.raw(
    `case when ${isAccountingTypeNote(alias)} then json_build_object('stamm', ${stammKind(alias)}, 'hand', ${manualKind(alias)}) end`,
  ) as SQL<AccountingTypeKinds | null>;
}
