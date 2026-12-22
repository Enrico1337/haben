import { AssetError, assetIssues, depreciationSchedule, leistungsdatum, nutztHandelsplan, wirtschaftsjahrZu } from "@haben/core";
import { eq } from "drizzle-orm";
import type { z } from "zod";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { type CostCenterAssignment, loadCostCenterCodes } from "../kostenstellen/index.ts";
import type { Company } from "../stammdaten/index.ts";
import { sameWithdrawal } from "./asset-entnahme.ts";
import { elektroIssues } from "./asset-methoden.ts";
import { privateUseIssues } from "./asset-privatnutzung.ts";
import { assetOpeningIssue } from "./asset-opening.ts";
import { scheduleInput } from "./asset-plan.ts";
import type { assetUpdateSchema } from "./asset-schema.ts";
import { type Asset, AssetUserError, issuesMessage } from "./assets.ts";
import { pruefeBetriebDerZuordnungen } from "./iab.ts";

/* Prüfungen beim Ändern einer Anlage (updateAsset in assets.ts) */

/** Für Preisgrenze und Batterieabschlag zählt die Lieferung (§ 9a EStDV). Die Anlage selbst behält den Buchungstag des Belegs (#2139). */
export async function privateUseAcquisitionDate(tx: Db | Tx, asset: Asset): Promise<string> {
  if (!asset.documentId || asset.kind !== "kfz") {
    return asset.acquisitionDate;
  }
  const [doc] = await tx
    .select({ leistungVon: schema.documents.serviceFrom, leistungBis: schema.documents.serviceTo })
    .from(schema.documents)
    .where(eq(schema.documents.id, asset.documentId));
  return leistungsdatum({ belegdatum: asset.acquisitionDate, ...doc });
}

export async function validateUpdatedAsset(
  tx: Tx,
  next: Asset,
  { rechtsform, wirtschaftsjahrBeginn: beginnMonat }: Pick<Company, "rechtsform" | "wirtschaftsjahrBeginn">,
  booked: boolean,
  iab: number | undefined,
) {
  const handelsplan = nutztHandelsplan(rechtsform);
  if (next.specialDepreciation.length > 0) {
    try {
      const taxSchedule = depreciationSchedule({ ...scheduleInput(next, { beginnMonat, herabsetzung: iab }), specialDepreciation: next.specialDepreciation });
      if (next.openingDate && !handelsplan && (taxSchedule[0]?.opening ?? 0) !== next.openingBookValue) {
        throw new AssetUserError("Der übernommene Buchwert muss zum steuerlichen Plan einschließlich der bisherigen Sonder-AfA passen.");
      }
    } catch (error) {
      if (error instanceof AssetError) throw new AssetUserError(error.message);
      throw error;
    }
  }
  const bookInput = {
    ...scheduleInput(next, { beginnMonat, herabsetzung: handelsplan ? 0 : iab }),
    specialDepreciation: handelsplan ? undefined : next.specialDepreciation,
  };
  // Gesperrte Altdaten dürfen eine Änderung der Bezeichnung oder des Abgangs nicht verhindern.
  const openingIssue = assetOpeningIssue(next.openingDate, next.acquisitionDate, !booked);
  const useIssues = booked ? [] : privateUseIssues(next, await privateUseAcquisitionDate(tx, next));
  const issues = [...(openingIssue ? [openingIssue] : []), ...assetIssues(bookInput), ...elektroIssues(next, rechtsform), ...useIssues];
  if (issues.length > 0) throw new AssetUserError(issuesMessage(issues));
}

export async function updatedCostCenters(tx: Tx, asset: Asset, input: CostCenterAssignment, booked: boolean): Promise<CostCenterAssignment> {
  const { kost1Id = asset.kost1Id, kost2Id = asset.kost2Id } = input;
  if (kost1Id === asset.kost1Id && kost2Id === asset.kost2Id) return {};
  if (booked) throw new AssetUserError("Für die Anlage ist schon gebucht; die Kostenstelle lässt sich nicht mehr ändern.");
  const zuordnung = { kost1Id, kost2Id };
  await loadCostCenterCodes(tx, zuordnung, { previous: asset });
  await pruefeBetriebDerZuordnungen(tx, asset.id, kost1Id);
  return zuordnung;
}

/**
 * Abgang mit Datum und Entnahme: nur in ein Jahr, für das noch keine AfA gebucht ist (der Trigger haben_reject_booked_asset
 * prüft dasselbe). Ohne Abgangsdatum fällt die Entnahme weg.
 */
export function applyDisposal(next: Asset, input: z.infer<typeof assetUpdateSchema>, lastBooked: number | null, beginnMonat: number): void {
  const date = input.disposalDate !== undefined ? input.disposalDate : next.disposalDate;
  const withdrawal = date === null ? null : input.disposalWithdrawal !== undefined ? input.disposalWithdrawal : next.disposalWithdrawal;
  const changed = date !== next.disposalDate || !sameWithdrawal(withdrawal, next.disposalWithdrawal);
  if (changed && lastBooked !== null) {
    const changedYear = Math.min(...[date, next.disposalDate].filter((d): d is string => d !== null).map((d) => wirtschaftsjahrZu(d, { beginnMonat }).jahr));
    if (changedYear <= lastBooked) throw new AssetUserError(`Für ${lastBooked} ist die AfA schon gebucht; der Abgang kann nur in einem späteren Jahr liegen.`);
  }
  next.disposalDate = date;
  next.disposalWithdrawal = withdrawal;
}
