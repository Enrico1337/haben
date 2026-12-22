import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  afaBuchenStand,
  assetInputSchema,
  assetUpdateSchema,
  bookDepreciation,
  canBookYear,
  createAsset,
  deleteAsset,
  getAsset,
  listAssets,
  listLeasedVehicles,
  iabBestand,
  iabBetriebAendern,
  iabBetriebe,
  iabErfassen,
  iabErfassungSchema,
  iabRestZuruecknehmen,
  iabZuordnen,
  iabZuordnungSchema,
  iabZuordnungen,
  iabZuordnungZuruecknehmen,
  updateAsset,
} from "../modules/buchhaltung/index.ts";
import { loadCompany } from "../modules/stammdaten/index.ts";
import { authMiddleware } from "../middleware.ts";
import { today } from "../today.ts";
import { detailId, yearSchema } from "./schemas.ts";

export const getAssets = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(yearSchema)
  .handler(async ({ data: year }) => {
    const [assets, vehicles] = await Promise.all([listAssets(year), listLeasedVehicles(year)]);
    // Zahl und Summe für die Rückfrage, dieselben wie am Fehler der Anlage EÜR (#2884); Fahrzeuge (#3085) im selben Lauf
    const afa = await afaBuchenStand(year, today(), undefined, { anlagen: assets, fahrzeuge: vehicles });
    const { wirtschaftsjahrBeginn } = await loadCompany();
    return { year, assets, vehicles, canBook: canBookYear(year, today(), wirtschaftsjahrBeginn), afa };
  });

export const getAssetDetail = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(detailId)
  .handler(async ({ data }) => {
    const result = await getAsset(data);
    if (!result) throw notFound();
    return result;
  });

export const createAssetFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(assetInputSchema)
  .handler(async ({ data, context }) => {
    const asset = await createAsset(context.user.id, data);
    return { id: asset.id };
  });

export const updateAssetFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), asset: assetUpdateSchema }))
  .handler(async ({ data, context }) => {
    await updateAsset(context.user.id, data.id, data.asset);
    return { ok: true };
  });

export const deleteAssetFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    await deleteAsset(context.user.id, data);
    return { ok: true };
  });

export const bookDepreciationFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(yearSchema)
  .handler(async ({ data, context }) => bookDepreciation(context.user.id, data, today()));

export const getIabFn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => {
    const [bestand, zuordnungen, betriebe] = await Promise.all([iabBestand(), iabZuordnungen(), iabBetriebe()]);
    return { bestand, zuordnungen, betriebe };
  });

export const saveIabFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ eingabe: iabErfassungSchema, entwurfId: z.uuid().optional() }))
  .handler(async ({ data, context }) => iabErfassen(context.user.id, data.eingabe, data.entwurfId));

export const assignIabFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ assetId: z.uuid(), zuordnung: iabZuordnungSchema }))
  .handler(async ({ data, context }) => iabZuordnen(context.user.id, data.assetId, data.zuordnung));

export const changeIabBetriebFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ iabId: z.uuid(), betriebId: z.uuid() }))
  .handler(async ({ data, context }) => iabBetriebAendern(context.user.id, data.iabId, data.betriebId));

export const undoIabFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ assetId: z.uuid(), iabId: z.uuid() }))
  .handler(async ({ data, context }) => iabZuordnungZuruecknehmen(context.user.id, data.assetId, data.iabId));

export const correctIabFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => iabRestZuruecknehmen(context.user.id, data));
