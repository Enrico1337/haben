import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { feststellungCsv, gewerbesteuerCsv } from "../modules/archiv/index.ts";
import {
  assignGbrPartner,
  deleteGbrSpecialItem,
  gbrAssignmentSchema,
  gbrBelegeFuerSonderbetrieb,
  gbrCapitalOpeningsSchema,
  gbrGewerbesteuerAngabenSchema,
  gbrSpecialItemSchema,
  saveGbrCapitalOpenings,
  saveGbrGewerbesteuerAngaben,
  saveGbrSpecialItem,
} from "../modules/jahreserklaerung/index.ts";
import { gbrPartnerSchema, gbrSharesSchema, saveGbrPartner, saveGbrShares } from "../modules/stammdaten/index.ts";
import { yearSchema } from "./schemas.ts";

export const saveGbrPartnerFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(gbrPartnerSchema)
  .handler(({ context, data }) => saveGbrPartner(context.user.id, data));

export const saveGbrSharesFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ year: yearSchema, shares: gbrSharesSchema }))
  .handler(({ context, data }) => saveGbrShares(context.user.id, data.year, data.shares));

export const saveGbrCapitalOpeningsFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ year: yearSchema, openings: gbrCapitalOpeningsSchema }))
  .handler(({ context, data }) => saveGbrCapitalOpenings(context.user.id, data.year, data.openings));

export const assignGbrPartnerFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(gbrAssignmentSchema)
  .handler(({ context, data }) => assignGbrPartner(context.user.id, data));

export const saveGbrGewerbesteuerFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ year: yearSchema, angaben: gbrGewerbesteuerAngabenSchema }))
  .handler(({ context, data }) => saveGbrGewerbesteuerAngaben(context.user.id, data.year, data.angaben));

export const getGbrGewstCsv = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(yearSchema)
  .handler(async ({ data: year }) => {
    const { filename, bytes } = await gewerbesteuerCsv(year);
    return { filename, base64: Buffer.from(bytes).toString("base64") };
  });

export const getGbrReportCsv = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(yearSchema)
  .handler(async ({ data: year }) => {
    const { filename, bytes } = await feststellungCsv(year);
    return { filename, base64: Buffer.from(bytes).toString("base64") };
  });

export const saveGbrSpecialItemFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ year: yearSchema, posten: gbrSpecialItemSchema }))
  .handler(({ context, data }) => saveGbrSpecialItem(context.user.id, data.year, data.posten));

export const deleteGbrSpecialItemFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(({ context, data }) => deleteGbrSpecialItem(context.user.id, data.id));

/** Belege der GbR im Jahr, zur Wahl des Verweises an einem Posten im Sonderbetrieb (#2541) */
export const getGbrBelegeFn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(yearSchema)
  .handler(({ data: year }) => gbrBelegeFuerSonderbetrieb(year));
