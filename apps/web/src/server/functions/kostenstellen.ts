import { EINKUNFTSART_KEYS, SPHAEREN_AUSWAHL } from "@haben/core";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware, readMiddleware } from "../middleware.ts";
import {
  COST_CENTER_DIMENSIONS,
  createBetrieb,
  createCostCenter,
  kostenstellenZurWahl,
  listBetriebe,
  renameCostCenter,
  setBetriebe,
  setCostCenterArchived,
  updateBetrieb,
} from "../modules/kostenstellen/index.ts";

export const getCostCenters = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .handler(() => kostenstellenZurWahl());

export const createCostCenterFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      dimension: z.enum(COST_CENTER_DIMENSIONS),
      code: z.string(),
      name: z.string(),
      sphaere: z.enum(SPHAEREN_AUSWAHL).nullable().default(null),
      betriebId: z.uuid().nullable().default(null),
    }),
  )
  .handler(async ({ data, context }) => ({ id: await createCostCenter(context.user.id, data) }));

export const renameCostCenterFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), name: z.string() }))
  .handler(async ({ data, context }) => {
    await renameCostCenter(context.user.id, data.id, data.name);
    return { ok: true };
  });

export const archiveCostCenterFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), archived: z.boolean() }))
  .handler(async ({ data, context }) => {
    await setCostCenterArchived(context.user.id, data.id, data.archived);
    return { ok: true };
  });

export const getBetriebe = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .handler(() => listBetriebe());

/** Mehrere Betriebe eines Einzelunternehmers (#484), Einstellungen › Kostenstellen; nicht Teil der Firmendaten */
export const saveBetriebe = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ mehrereBetriebe: z.boolean() }))
  .handler(async ({ data, context }) => {
    await setBetriebe(context.user.id, data.mehrereBetriebe);
    return { ok: true };
  });

const betriebEingabe = { name: z.string(), einkunftsart: z.enum(EINKUNFTSART_KEYS), ohneVorsteuerabzug: z.boolean().nullable() };

export const createBetriebFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object(betriebEingabe))
  .handler(async ({ data, context }) => ({ id: await createBetrieb(context.user.id, data) }));

export const updateBetriebFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), ...betriebEingabe }))
  .handler(async ({ data: { id, ...eingabe }, context }) => {
    await updateBetrieb(context.user.id, id, eingabe);
    return { ok: true };
  });
