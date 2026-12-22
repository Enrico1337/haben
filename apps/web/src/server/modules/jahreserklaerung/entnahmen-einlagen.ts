import {
  ACCOUNTS,
  ASSET_ACCOUNTS,
  STEUER_KONTEN,
  betriebDerPrivatzeile,
  euerZuordnung,
  istEuerSteueranteil,
  type EuerBetriebeZuordnung,
  type Kontenrahmen,
} from "@haben/core";
import { and, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { loadCompany, wirtschaftsjahrDerFirma } from "../stammdaten/index.ts";

/** Buchungszeilen auf Privatkonten im Wirtschaftsjahr der Bücher (#2880) */
function aufPrivatkonten(wj: { von: string; bis: string }) {
  return and(
    gte(schema.journalEntries.date, wj.von),
    lte(schema.journalEntries.date, wj.bis),
    or(
      ...(["SKR03", "SKR04"] as const).map((kr) =>
        and(
          eq(schema.journalEntries.kontenrahmen, kr),
          inArray(schema.journalLines.account, [
            ACCOUNTS[kr].privatentnahmen,
            ACCOUNTS[kr].spenden,
            STEUER_KONTEN[kr].privatsteuern,
            ACCOUNTS[kr].privateinlagen,
          ]),
        ),
      ),
    ),
  );
}

/** Entnahmen und Einlagen laut Journal (Privatkonten), je Buchung in deren Kontenrahmen, damit ein Wechsel das Vorjahr nicht verfälscht */
export async function privateMovements(year: number) {
  const wj = wirtschaftsjahrDerFirma(await loadCompany(), year);
  const rows = await db
    .select({
      kontenrahmen: schema.journalEntries.kontenrahmen,
      account: schema.journalLines.account,
      saldo: sql<string>`coalesce(sum(${schema.journalLines.debit} - ${schema.journalLines.credit}), 0)`,
    })
    .from(schema.journalLines)
    .innerJoin(schema.journalEntries, eq(schema.journalEntries.id, schema.journalLines.entryId))
    .where(aufPrivatkonten(wj))
    .groupBy(schema.journalEntries.kontenrahmen, schema.journalLines.account);
  return privatbewegungen(rows);
}

/**
 * Entnahmen und Einlagen je Betrieb (#484, Plan 3.5, betriebDerPrivatzeile): die KOST1 der Privatzeile, ohne sie der eine Betrieb der
 * übrigen Zeilen derselben Buchung, sonst der Rückfall-Betrieb. Der Rest wie bei privateMovements, je Betrieb gerechnet.
 */
export async function privateMovementsJeBetrieb(year: number, zuordnung: EuerBetriebeZuordnung, q: Db | Tx = db) {
  const wj = wirtschaftsjahrDerFirma(await loadCompany(q), year);
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const zeilen = await q
    .select({
      entryId: e.id,
      sourceType: e.sourceType,
      sourceId: e.sourceId,
      kontenrahmen: e.kontenrahmen,
      account: l.account,
      saldo: sql<string>`${l.debit} - ${l.credit}`,
      kost1: l.kost1,
    })
    .from(l)
    .innerJoin(e, eq(e.id, l.entryId))
    .where(aufPrivatkonten(wj));
  const kost1JeBuchung = new Map<string, (string | null)[]>();
  const buchungen = [...new Set(zeilen.map((z) => z.entryId))];
  // PostgreSQL nimmt höchstens 65 535 Parameter je Abfrage
  for (const block of Array.from({ length: Math.ceil(buchungen.length / 5000) }, (_, i) => buchungen.slice(i * 5000, (i + 1) * 5000))) {
    for (const r of await q
      .select({ entryId: l.entryId, sourceType: e.sourceType, kontenrahmen: e.kontenrahmen, account: l.account, taxCode: l.taxCode, kost1: l.kost1 })
      .from(l)
      .innerJoin(e, eq(e.id, l.entryId))
      .where(inArray(l.entryId, block))) {
      // Übrige Zeilen sind die mit Wirkung auf die EÜR und die auf Anlagekonten (privat bezahlte Anlage als Beleg), ohne Steueranteile
      // (sie folgen ihren Nettozeilen); ohne KOST1 gehören sie zum Rückfall-Betrieb.
      // Die Konten der Tages-, Verpflegungs- und Entfernungspauschale haben nur mit der Herkunft der Pauschale eine Zeile.
      const uebrig =
        euerZuordnung(r.kontenrahmen, r.account, r.sourceType === "pauschale" ? "pauschale" : "sonst") !== null || istAnlagekonto(r.kontenrahmen, r.account);
      if (!uebrig || istEuerSteueranteil(r.kontenrahmen, r, "sonst")) continue;
      kost1JeBuchung.set(r.entryId, [...(kost1JeBuchung.get(r.entryId) ?? []), r.kost1]);
    }
  }
  const jeBetrieb = new Map<string, Salden>();
  for (const z of zeilen) {
    const betrieb = betriebDerPrivatzeile({ kost1: z.kost1, andereKost1: kost1JeBuchung.get(z.entryId) ?? [] }, z, zuordnung);
    jeBetrieb.set(betrieb, [...(jeBetrieb.get(betrieb) ?? []), z]);
  }
  return new Map([...jeBetrieb].map(([betrieb, salden]) => [betrieb, privatbewegungen(salden)]));
}

/** Konten, auf die Haben die Anschaffung einer Anlage bucht (assetAccount) */
function istAnlagekonto(kr: Kontenrahmen, account: string) {
  const a = ASSET_ACCOUNTS[kr];
  return [...Object.values(a.anlage), a.gwg, a.sammelposten].includes(account as never);
}

type Salden = { kontenrahmen: Kontenrahmen; account: string; saldo: string | number }[];

/** Entnahmen und Einlagen aus den Salden der Privatkonten je Rahmen und Konto */
function privatbewegungen(rows: Salden) {
  const saldo = (konto: (kr: Kontenrahmen) => string) => rows.filter((r) => r.account === konto(r.kontenrahmen)).reduce((sum, r) => sum + Number(r.saldo), 0);
  // Private Steuern vom Geschäftskonto (Privatsteuern, steuerzahlung.ts) sind Entnahmen, ihre Erstattungen mindern sie.
  // Übersteigen die Erstattungen die Zahlungen, ist der Rest eine Einlage: Die Anlage EÜR kennt keine negativen Entnahmen.
  const privatsteuern = saldo((kr) => STEUER_KONTEN[kr].privatsteuern);
  // Private Spenden (Zuwendungen, Spenden) sind Entnahmen wie jede andere
  const entnahmen = saldo((kr) => ACCOUNTS[kr].privatentnahmen) + saldo((kr) => ACCOUNTS[kr].spenden) + Math.max(0, privatsteuern);
  const einlagen = -saldo((kr) => ACCOUNTS[kr].privateinlagen) + Math.max(0, -privatsteuern);
  // Ebenso, wenn Stornos von Buchungen aus dem Vorjahr überwiegen: Der Rest zählt auf der anderen Seite. Sind beide Seiten
  // negativ, verrechnen sie sich dabei
  const einlagenMitRest = einlagen + Math.max(0, -entnahmen);
  return {
    entnahmen: Math.max(0, entnahmen) + Math.max(0, -einlagenMitRest),
    einlagen: Math.max(0, einlagenMitRest),
  };
}
