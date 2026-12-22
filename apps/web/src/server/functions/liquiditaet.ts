import { HORIZONT_KEYS, inCents, MINDESTBESTAND_MAX } from "@haben/core";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { liquiditaetsvorschau, mindestbestandWarnung } from "../modules/liquiditaet/index.ts";
import { setLiquiditaetLohn, setLiquiditaetZahlungsverhalten, setMindestbestand } from "../modules/stammdaten/index.ts";
import { authMiddleware, readMiddleware } from "../middleware.ts";
import { today } from "../today.ts";

/**
 * Liquiditätsvorschau für die Seite „Auswertungen › Liquidität“ (#1381); `ueberfaellige: false` lässt überfällige Forderungen
 * weg, `skonto: true` nimmt Verbindlichkeiten zum Skonto-Termin (#2538)
 */
export const getLiquiditaet = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.object({ horizont: z.enum(HORIZONT_KEYS), ueberfaellige: z.boolean(), skonto: z.boolean() }))
  .handler(({ data }) => liquiditaetsvorschau(today(), data.horizont, { ueberfaellige: data.ueberfaellige, skonto: data.skonto }));

/**
 * Für „Zu erledigen“ in der Übersicht: erster Tag der nächsten 13 Wochen unter dem Mindestbestand, sonst null. Ein Fehler
 * der Vorschau steht im Log und lässt die Übersicht stehen; die Liquiditätsvorschau selbst zeigt ihn.
 */
export const getMindestbestandWarnung = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(() =>
    mindestbestandWarnung(today()).catch((error: unknown) => {
      console.error("Mindestbestand: Vorschau nicht berechnet", error);
      return null;
    }),
  );

/** Mindestbestand in Cent; null = keine Warnung */
export const saveMindestbestand = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ mindestbestand: inCents(z.number().int().min(0).max(MINDESTBESTAND_MAX)).nullable() }))
  .handler(({ data, context }) => setMindestbestand(context.user.email, data.mindestbestand));

/** Lohn in der Liquiditätsvorschau: null = automatisch, true bzw. false ausdrücklich */
export const saveLiquiditaetLohn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ lohn: z.boolean().nullable() }))
  .handler(({ data, context }) => setLiquiditaetLohn(context.user.email, data.lohn));

/** Zahlungsverhalten einrechnen: Forderungen zu dem Tag, an dem der Kunde erfahrungsgemäß zahlt (#2759) */
export const saveLiquiditaetZahlungsverhalten = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ zahlungsverhalten: z.boolean() }))
  .handler(({ data, context }) => setLiquiditaetZahlungsverhalten(context.user.email, data.zahlungsverhalten));
