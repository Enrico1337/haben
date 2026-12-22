import { scheduleInput } from "./asset-plan.ts";
import { UserError } from "../../errors.ts";
import {
  germanDay,
  wirtschaftsjahr,
  wirtschaftsjahrZu,
  assetAccount,
  assetIssues,
  depreciationSchedule,
  privateUseMonth,
  privateUseMonths,
  type Cents,
  type PrivateUse,
  type ScheduleYear,
  iabAbgangZuFrueh,
  nutztHandelsplan,
} from "@haben/core";
import { asc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { loadCompany, type Company } from "../stammdaten/index.ts";
import { kleinunternehmerInYear, kleinunternehmerLastUseMonth, type KleinunternehmerInMonth } from "./asset-kleinunternehmer.ts";
import { loadCostCenterCodes } from "../kostenstellen/index.ts";
import { iabHerabsetzungen } from "./iab.ts";
import { withActor } from "../../db/actor.ts";
// Für Aufrufer, die das Buchen hier suchen (Tests); gebucht wird in assets-buchen.ts
export { bookDepreciation } from "./assets-buchen.ts";
import { elektroIssues, methodValues, switchToLinearProblem } from "./asset-methoden.ts";
import { assetOpeningIssue } from "./asset-opening.ts";
import { privateUseIssues, privateUseProblem, samePrivateUse } from "./asset-privatnutzung.ts";
import { documentInputVat, withdrawalForYear, withdrawalProblem } from "./asset-entnahme.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";

import type { AssetInput, assetUpdateSchema } from "./asset-schema.ts";
import { applyDisposal, privateUseAcquisitionDate, updatedCostCenters, validateUpdatedAsset } from "./asset-aenderung.ts";
export { assetInputSchema, assetUpdateSchema, type AssetInput } from "./asset-schema.ts";

export type Asset = typeof schema.assets.$inferSelect;

export class AssetUserError extends UserError {}

export const issuesMessage = (issues: readonly string[]) => `${issues.map((issue) => issue.replace(/\.$/, "")).join(", ")}.`;

/**
 * Plan bis mindestens untilYear: Mit Erinnerungswert hat jedes Jahr bis dahin seine Zeile mit 1 € Buchwert. Jahre sind
 * Wirtschaftsjahre mit Beginn `beginnMonat` (#2880).
 */
export function scheduleOf(
  asset: Asset,
  untilYear: number,
  { beginnMonat, tax = false, herabsetzung = 0 }: { beginnMonat: number; tax?: boolean; herabsetzung?: number | undefined },
): ScheduleYear[] {
  try {
    return depreciationSchedule(
      { ...scheduleInput(asset, { beginnMonat, herabsetzung: tax ? herabsetzung : 0 }), specialDepreciation: tax ? asset.specialDepreciation : undefined },
      untilYear,
    );
  } catch {
    return [];
  }
}

/**
 * Privatnutzung eines Jahres: Monate, Entnahme und Umsatzsteuer je Monat; in Monaten als Kleinunternehmer ohne
 * Umsatzsteuer (§ 19 UStG). privateUse.vat steht seit dem Anlegen fest, ein späterer Wechsel gilt trotzdem. Auch für
 * gemietete und geleaste Fahrzeuge (vehicleUseForYear, #3085).
 */
export function privateUseForYear(
  asset: Pick<Asset, "privateUse" | "acquisitionDate" | "openingDate" | "disposalDate">,
  year: number,
  kleinunternehmer: KleinunternehmerInMonth = () => false,
) {
  if (!asset.privateUse) return null;
  const months = privateUseMonths(asset, year);
  const regular = privateUseMonth(asset.privateUse);
  const withoutVat = privateUseMonth({ ...asset.privateUse, vat: false });
  const byMonth = months.map((m) => (kleinunternehmer(m) ? withoutVat : regular));
  return {
    months,
    byMonth,
    withdrawal: byMonth.reduce((sum, m) => sum + m.withdrawal, 0),
    vatBase: byMonth.reduce((sum, m) => sum + m.vatBase, 0),
    vat: byMonth.reduce((sum, m) => sum + m.vat, 0),
  };
}

/**
 * Gebuchte Privatnutzung eines Jahres je Anlage (Entnahme und Umsatzsteuer aus asset_depreciations). Sie bleibt, wie sie
 * gebucht ist, auch wenn Haben heute anders rechnet, etwa die Rundung bei 0,5 % und 0,25 % vor #3123.
 */
export async function bookedPrivateUse(year: number, q: Db | Tx = db): Promise<Map<string, { withdrawal: Cents; vat: Cents }>> {
  const rows = await q
    .select({
      assetId: schema.assetDepreciations.assetId,
      withdrawal: schema.assetDepreciations.privateUse,
      vat: schema.assetDepreciations.privateUseVat,
    })
    .from(schema.assetDepreciations)
    .where(eq(schema.assetDepreciations.year, year));
  return new Map(rows.map(({ assetId, ...use }) => [assetId, use]));
}

/** Privatnutzung des Jahres, im gebuchten Jahr mit Entnahme und Umsatzsteuer wie gebucht; byMonth und vatBase bleiben neu gerechnet */
export function privateUseAsBooked(use: ReturnType<typeof privateUseForYear>, booked: { withdrawal: Cents; vat: Cents } | undefined) {
  return use && booked ? { ...use, withdrawal: booked.withdrawal, vat: booked.vat } : use;
}

/**
 * Was im Jahr zu buchen ist: AfA laut Plan, Privatnutzung und Entnahme der Anlage. Beim Fahrrad ist die Entnahme 0, die
 * Umsatzsteuer darauf aber auch in einem Jahr ohne AfA zu buchen (#530).
 */
export function yearPlan(
  asset: Asset,
  year: number,
  beginnMonat: number,
  kleinunternehmer: KleinunternehmerInMonth = () => false,
  tax = false,
  herabsetzung = 0,
) {
  const minderung = tax && wirtschaftsjahrZu(asset.acquisitionDate, { beginnMonat }).jahr === year ? herabsetzung : 0;
  const row = scheduleOf(asset, year, { beginnMonat, tax, herabsetzung }).find((r) => r.year === year) ?? null;
  const privateUse = privateUseForYear(asset, year, kleinunternehmer);
  const withdrawal = withdrawalForYear(asset, year, kleinunternehmer);
  const hasWork =
    minderung > 0 ||
    Boolean(
      (row && (row.depreciation !== 0 || (row.specialDepreciation ?? 0) !== 0 || row.disposal !== 0)) ||
        (privateUse && (privateUse.withdrawal !== 0 || privateUse.vat !== 0)) ||
        (withdrawal && withdrawal.value !== 0),
    );
  return { row, privateUse, withdrawal, hasWork, minderung };
}

export async function bookedYears(ids: string[], q: Db | Tx = db): Promise<Map<string, number[]>> {
  if (ids.length === 0) return new Map();
  const rows = await q
    .select({
      assetId: schema.assetDepreciations.assetId,
      year: schema.assetDepreciations.year,
    })
    .from(schema.assetDepreciations)
    .where(inArray(schema.assetDepreciations.assetId, ids));
  const map = new Map<string, number[]>();
  for (const row of rows) map.set(row.assetId, [...(map.get(row.assetId) ?? []), row.year]);
  return map;
}

/** Anlagenverzeichnis zum Jahr: Plan des Jahres und ob die AfA schon gebucht ist */
export async function listAssets(year: number, q: Db | Tx = db, ansatz: "standard" | "steuerlich" = "standard") {
  // Zuletzt die ID: feste Reihenfolge bei gleichem Datum und Namen, sonst springen Seiten der REST-API (#3467)
  const assets = await q.select().from(schema.assets).orderBy(asc(schema.assets.acquisitionDate), asc(schema.assets.name), asc(schema.assets.id));
  const booked = await bookedYears(
    assets.map((a) => a.id),
    q,
  );
  const kleinunternehmer = await kleinunternehmerInYear(year, q);
  const gebucht = await bookedPrivateUse(year, q);
  const company = await loadCompany(q);
  const beginnMonat = company.wirtschaftsjahrBeginn;
  const tax = ansatz === "steuerlich" || !nutztHandelsplan(company.rechtsform);
  const minderungen = tax
    ? await iabHerabsetzungen(
        assets.map((asset) => asset.id),
        q,
      )
    : new Map<string, number>();
  return assets.map((asset) => {
    const minderung = minderungen.get(asset.id) ?? 0;
    const schedule = scheduleOf(asset, year, { beginnMonat, tax, herabsetzung: minderung });
    const row = schedule.find((r) => r.year === year) ?? null;
    const first = schedule[0]?.year ?? wirtschaftsjahrZu(asset.acquisitionDate, { beginnMonat }).jahr;
    // Nach dem Plan: Buchwert 0 bzw. vor Beginn kein Eintrag; zur Anzeige den Stand am Jahresende
    const closing = row?.closing ?? (year < first ? null : 0);
    const years = booked.get(asset.id) ?? [];
    const plan = yearPlan(asset, year, beginnMonat, kleinunternehmer, tax, minderung);
    return {
      ...asset,
      steuerlicheAnschaffungskosten: asset.cost - minderung,
      schedule,
      year: row,
      privateUseYear: privateUseAsBooked(plan.privateUse, gebucht.get(asset.id)),
      pending: plan.hasWork && !years.includes(year),
      closing,
      bookedYears: years.sort((a, b) => a - b),
      editable: years.length === 0 && asset.openingEntryId === null,
    };
  });
}

export async function getAsset(id: string) {
  const [asset] = await db.select().from(schema.assets).where(eq(schema.assets.id, id));
  if (!asset) return null;
  const booked = (await bookedYears([id])).get(id) ?? [];
  const company = await loadCompany();
  const beginnMonat = company.wirtschaftsjahrBeginn;
  return {
    asset,
    schedule: scheduleOf(asset, wirtschaftsjahrZu(germanDay(), { beginnMonat }).jahr, {
      beginnMonat,
      tax: !nutztHandelsplan(company.rechtsform),
      herabsetzung: (await iabHerabsetzungen([id])).get(id),
    }),
    bookedYears: booked.sort((a, b) => a - b),
    privateUseDate: asset.documentId && asset.kind === "kfz" ? await privateUseAcquisitionDate(db, asset) : null,
    documentInputVat: asset.documentId ? await documentInputVat(asset.documentId) : null,
    kleinunternehmer: asset.privateUse ? await kleinunternehmerLastUseMonth(asset.disposalDate) : false,
  };
}

/** Die Anlage, die beim Buchen aus dem Beleg entstanden ist (document_id ist eindeutig), sonst null */
export async function assetIdOfDocument(documentId: string): Promise<string | null> {
  const [row] = await db.select({ id: schema.assets.id }).from(schema.assets).where(eq(schema.assets.documentId, documentId));
  return row?.id ?? null;
}

/** Übernimmt eine Anlage mit Restbuchwert zum Vortag des ersten Tages in Haben. */
export async function createAsset(actor: string, input: AssetInput): Promise<Asset> {
  return withActor(actor, (tx) => insertAsset(tx, input));
}

/** Übernimmt eine Anlage in der laufenden Transaktion; auch für den CSV-Import, der alle Zeilen in einer Transaktion anlegt */
export async function insertAsset(tx: Tx, input: AssetInput): Promise<Asset> {
  // Anlagekonto und Umsatzsteuer auf die Privatnutzung nach den Firmendaten in derselben Transaktion
  const company = await loadCompany(tx);
  await loadCostCenterCodes(tx, input);
  const values = {
    ...input,
    ...methodValues(input.method, input),
    privateUse: privateUseValue(input.kind, input.privateUse ?? null, company),
    disposalWithdrawal: input.disposalWithdrawal ?? null,
    account: assetAccount(input.kind, input.method, company.kontenrahmen),
  };
  const withdrawal = withdrawalProblem({ disposalDate: input.disposalDate, disposalWithdrawal: values.disposalWithdrawal }, company.rechtsform);
  if (withdrawal) throw new AssetUserError(withdrawal);
  const openingIssue = assetOpeningIssue(values.openingDate, values.acquisitionDate);
  if (openingIssue) throw new AssetUserError(openingIssue);
  const plan = scheduleInput({ ...values, openingEntryId: null } as Asset, { beginnMonat: company.wirtschaftsjahrBeginn });
  const issues = [...assetIssues(plan), ...elektroIssues(values, company.rechtsform), ...privateUseIssues(values)];
  if (issues.length > 0) throw new AssetUserError(issuesMessage(issues));
  const [created] = await tx.insert(schema.assets).values(values).returning();
  return created!;
}

/**
 * Ändert eine Anlage. Ist schon etwas gebucht, gehen nur Bezeichnung, Notiz, der Abgang und bei degressiver AfA der
 * Wechsel zur linearen, beide nur in ein Jahr, für das noch keine AfA gebucht ist.
 */
export async function updateAsset(actor: string, id: string, input: z.infer<typeof assetUpdateSchema>): Promise<Asset> {
  return withActor(actor, async (tx) => {
    const [asset] = await tx.select().from(schema.assets).where(eq(schema.assets.id, id)).for("update");
    if (!asset) throw new AssetUserError("Anlage nicht gefunden.");
    const company = await loadCompany(tx);
    const years = (await bookedYears([id], tx)).get(id) ?? [];
    const booked = years.length > 0 || asset.openingEntryId !== null;
    const lastBooked = years.length ? Math.max(...years) : null;

    const next: Asset = {
      ...asset,
      ...(await updatedCostCenters(tx, asset, input, booked)),
      name: input.name,
      note: input.note ?? asset.note,
    };
    applyDisposal(next, input, lastBooked, company.wirtschaftsjahrBeginn);
    const withdrawal = withdrawalProblem(next, company.rechtsform);
    if (withdrawal) throw new AssetUserError(withdrawal);

    if (!booked) {
      // Grundlagen: bei Belegen stehen Art, Methode, Datum und Kosten durch die Belegbuchung fest
      const fromDocument = asset.documentId !== null;
      if (input.usefulLifeMonths !== undefined) next.usefulLifeMonths = input.usefulLifeMonths;
      if (!fromDocument) {
        for (const key of ["kind", "method", "acquisitionDate", "cost", "openingDate", "openingBookValue"] as const) {
          if (input[key] !== undefined) (next as Record<string, unknown>)[key] = input[key];
        }
        next.account = assetAccount(next.kind, next.method, company.kontenrahmen);
      } else if (input.method !== undefined && input.method !== asset.method) {
        const same = assetAccount(asset.kind, input.method, company.kontenrahmen) === asset.account;
        if (!same) throw new AssetUserError("GWG und Sammelposten werden schon bei der Belegbuchung festgelegt.");
        next.method = input.method;
      }
      for (const key of ["degressiveRate", "linearFromYear", "memoValue"] as const) {
        if (input[key] !== undefined) (next as Record<string, unknown>)[key] = input[key];
      }
      Object.assign(next, methodValues(next.method, next));
      if (input.privateUse !== undefined || next.kind !== asset.kind) {
        const value = input.privateUse === undefined ? asset.privateUse : input.privateUse;
        next.privateUse = privateUseValue(next.kind, value, company);
      }
    } else {
      if (input.privateUse !== undefined && !samePrivateUse(input.privateUse, asset.privateUse)) {
        throw new AssetUserError("Für die Anlage ist schon gebucht; die Privatnutzung lässt sich nicht mehr ändern.");
      }
      if (input.linearFromYear !== undefined && input.linearFromYear !== asset.linearFromYear) {
        const problem = switchToLinearProblem(asset, input.linearFromYear, lastBooked);
        if (problem) throw new AssetUserError(problem);
        next.linearFromYear = input.linearFromYear;
      }
    }

    if (input.specialDepreciation !== undefined) {
      const amounts = [...input.specialDepreciation].sort((a, b) => a.year - b.year);
      const locked = (entries: typeof amounts) => entries.filter(({ year }) => lastBooked !== null && year <= lastBooked);
      if (JSON.stringify(locked(amounts)) !== JSON.stringify(locked(asset.specialDepreciation))) {
        throw new AssetUserError("Sonder-AfA für bereits gebuchte Jahre lässt sich nicht mehr ändern.");
      }
      next.specialDepreciation = amounts;
    }
    const iab = (await iabHerabsetzungen([id], tx)).get(id);
    if (iab !== undefined && iabAbgangZuFrueh(next.acquisitionDate, next.disposalDate, company.wirtschaftsjahrBeginn)) {
      throw new AssetUserError("Nimm vor einem Abgang innerhalb der Nutzungsfrist zuerst die IAB-Zuordnung zurück.");
    }
    if (iab !== undefined && (next.cost !== asset.cost || next.acquisitionDate !== asset.acquisitionDate || next.openingDate !== asset.openingDate)) {
      throw new AssetUserError("Anschaffungskosten, Anschaffungsdatum und Eröffnungswert sind durch die IAB-Zuordnung gebunden.");
    }
    await validateUpdatedAsset(tx, next, company, booked, iab);
    const { id: _id, createdAt: _createdAt, ...values } = next;
    const [updated] = await tx
      .update(schema.assets)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(schema.assets.id, id))
      .returning();
    return updated!;
  });
}

/** Kleinunternehmer zahlen keine Umsatzsteuer auf die Privatnutzung */
function privateUseValue(kind: Asset["kind"], value: PrivateUse | null, company: Pick<Company, "kleinunternehmer" | "rechtsform">): PrivateUse | null {
  if (!value) return null;
  const problem = privateUseProblem(kind, value, company.rechtsform);
  if (problem) throw new AssetUserError(problem);
  return { ...value, vat: value.vat && !company.kleinunternehmer };
}

/** Nur übernommene Anlagen ohne Buchung lassen sich löschen */
export async function deleteAsset(actor: string, id: string): Promise<void> {
  await withActor(actor, async (tx) => {
    const [asset] = await tx.select().from(schema.assets).where(eq(schema.assets.id, id)).for("update");
    if (!asset) throw new AssetUserError("Anlage nicht gefunden.");
    if (asset.documentId) throw new AssetUserError("Die Anlage gehört zu einem gebuchten Beleg und bleibt im Verzeichnis.");
    const [booked] = await tx
      .select({ id: schema.assetDepreciations.id })
      .from(schema.assetDepreciations)
      .where(eq(schema.assetDepreciations.assetId, id))
      .limit(1);
    if (booked || asset.openingEntryId) throw new AssetUserError("Für die Anlage ist schon gebucht; sie kann nicht mehr gelöscht werden.");
    if ((await iabHerabsetzungen([id], tx)).has(id)) {
      throw new AssetUserError("Nimm zuerst die IAB-Zuordnung zurück.");
    }
    await tx.delete(schema.assets).where(eq(schema.assets.id, id));
  });
}

/** Ab wann sich die AfA eines Wirtschaftsjahres buchen lässt: ab dem Ersten seines letzten Monats (#2880) */
export function afaBuchbarAb(year: number, beginnMonat: number): string {
  return `${wirtschaftsjahr(year, { beginnMonat })!.bis.slice(0, 8)}01`;
}

/** Ob sich die AfA eines Wirtschaftsjahres heute buchen lässt: im letzten Monat oder danach */
export function canBookYear(year: number, today: string, beginnMonat: number): boolean {
  return today >= afaBuchbarAb(year, beginnMonat);
}
