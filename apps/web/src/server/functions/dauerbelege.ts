import { notFound } from "@tanstack/react-router";
import { kategorieMitKonto, kategorienMit, type Kontenrahmen } from "@haben/core";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { UserError } from "../errors.ts";
import { authMiddleware } from "../middleware.ts";
import {
  beendetAendern,
  bookAndAllocateDauerbeleg,
  bookAndAllocateSchema,
  createDauerbeleg,
  createDauerbelegAusBeleg,
  DAUERBELEG_AKTIONEN,
  dauerbelegInputSchema,
  deleteDauerbeleg,
  getDauerbeleg,
  listDauerbelege,
  MAX_DOCUMENT_SIZE,
  offeneOriginaleZurSha,
  runDueDauerbelege,
  setDauerbelegStatus,
  shaAusBeleg,
  updateDauerbeleg,
  vorlageAusBeleg,
} from "../modules/belege/index.ts";
import { kostenstellenZurWahl } from "../modules/kostenstellen/index.ts";
import { listContactChoices, loadCompany } from "../modules/stammdaten/index.ts";
import { sha256Of } from "../storage.ts";
import { today } from "../today.ts";
import { detailId } from "./schemas.ts";

/** Kategorien zur Auswahl, die Bezeichnung mit der Nummer des Kontos im Kontenrahmen der Firma (#1438) */
const categoryOptions = (kontenrahmen: Kontenrahmen) =>
  kategorienMit("dauerbeleg").map((value): { value: string; label: string } => ({ value, label: kategorieMitKonto(kontenrahmen, value) }));

async function formContext() {
  const [company, suppliers, kostenstellen] = await Promise.all([loadCompany(), listContactChoices("lieferant"), kostenstellenZurWahl()]);
  return {
    suppliers,
    kostenstellen,
    categories: categoryOptions(company.kontenrahmen),
    kleinunternehmer: company.kleinunternehmer,
    today: today(),
  };
}

export const getDauerbelegList = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => ({ items: await listDauerbelege(), categories: categoryOptions((await loadCompany()).kontenrahmen), today: today() }));

/**
 * Angaben fürs Formular; mit `beleg` die Vorbelegung aus einem Beleg (#3298), ungültige oder unpassende id → keine.
 * Kein Längenrand: Vorlagegrundlage ist nur eine UUID (`vorlageAusBeleg`), alles andere ergibt das leere Formular
 */
export const getDauerbelegForm = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ beleg: z.string().nullable().optional() }).optional())
  .handler(async ({ data }) => ({
    ...(await formContext()),
    vorlage: data?.beleg ? await vorlageAusBeleg(data.beleg, today()) : null,
  }));

export const getDauerbelegDetail = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(detailId)
  .handler(async ({ data }) => {
    const result = await getDauerbeleg(data);
    if (!result) throw notFound();
    return { ...result, ...(await formContext()) };
  });

/**
 * FormData: „vorlage“ als JSON, „id“ beim Ändern, „datei“ mit Vertrag oder Dauerrechnung (beim Anlegen Pflicht) und
 * „beleg“ für eine Vorlage aus einem Beleg (#3298): Dann wird die Datei des Belegs aus dem Speicher geladen, kein Upload
 */
export const saveDauerbeleg = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new UserError("FormData erwartet");
    const id = data.get("id") ? z.uuid().parse(data.get("id")) : null;
    let raw: unknown;
    try {
      raw = JSON.parse(String(data.get("vorlage") ?? ""));
    } catch {
      throw new UserError("Angaben fehlen.");
    }
    const vorlage = dauerbelegInputSchema.parse(raw);
    const file = data.get("datei");
    const datei = file instanceof File && file.size > 0 ? file : null;
    const rohBeleg = data.get("beleg");
    const beleg = typeof rohBeleg === "string" && z.uuid().safeParse(rohBeleg).success ? rohBeleg : null;
    if (!id && !datei && !beleg) throw new UserError("Vertrag oder Dauerrechnung fehlt. Ohne Dokument kein Beleg.");
    if (datei && datei.size > MAX_DOCUMENT_SIZE) throw new UserError(`${datei.name}: größer als 20 MB.`);
    return { id, vorlage, datei, beleg };
  })
  .handler(async ({ data, context }) => {
    const file = data.datei ? { bytes: new Uint8Array(await data.datei.arrayBuffer()), filename: data.datei.name } : null;
    const saved = data.id
      ? await updateDauerbeleg(context.user.id, data.id, data.vorlage, file)
      : data.beleg
        ? await createDauerbelegAusBeleg(context.user.id, data.beleg, data.vorlage)
        : await createDauerbeleg(context.user.id, data.vorlage, file!);
    return { id: saved.id };
  });

/**
 * Sichtcheck vor dem Sperren (#3386): offene Originale, die durch einen Dauerbeleg mit dieser Datei NEU „In Vorlage
 * übernommen“ würden. Die Datei kommt als Upload oder über die Kennung eines Belegs („Dauerbeleg aus Beleg anlegen“);
 * gespeichert wird nichts.
 */
export const pruefeVorlagegrundlagen = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new UserError("FormData erwartet");
    const file = data.get("datei");
    const datei = file instanceof File && file.size > 0 ? file : null;
    const rohBeleg = data.get("beleg");
    const beleg = typeof rohBeleg === "string" && z.uuid().safeParse(rohBeleg).success ? rohBeleg : null;
    if (!datei && !beleg) throw new UserError("Datei oder Beleg fehlt.");
    if (datei && datei.size > MAX_DOCUMENT_SIZE) throw new UserError(`${datei.name}: größer als 20 MB.`);
    return { datei, beleg };
  })
  .handler(async ({ data }) => {
    const sha256 = data.datei ? sha256Of(new Uint8Array(await data.datei.arrayBuffer())) : data.beleg ? await shaAusBeleg(data.beleg) : null;
    return { treffer: sha256 ? await offeneOriginaleZurSha(sha256) : [] };
  });

export const changeDauerbelegStatus = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), aktion: z.enum(DAUERBELEG_AKTIONEN) }))
  .handler(async ({ data, context }) => {
    await setDauerbelegStatus(context.user.id, data.id, data.aktion, today());
    return { ok: true };
  });

/** Beendete Vorlage: Ende verschieben und/oder Datei hochladen, bevor sie fortgesetzt wird (#3111) */
export const changeBeendetenDauerbeleg = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new UserError("FormData erwartet");
    const id = z.uuid().parse(data.get("id"));
    // „ende“ trägt der Block immer; ein leerer Wert heißt unbefristet. Die Ende-Regeln prüft der Server nur, wenn das Ende neu ist
    const ende = data.get("ende");
    const endDate = ende === null ? undefined : ende === "" ? null : z.iso.date().parse(String(ende));
    const file = data.get("datei");
    const datei = file instanceof File && file.size > 0 ? file : null;
    if (!datei && endDate === undefined) throw new UserError("Verschiebe das Ende oder lade eine Datei hoch.");
    if (datei && datei.size > MAX_DOCUMENT_SIZE) throw new UserError(`${datei.name}: größer als 20 MB.`);
    return { id, endDate, datei };
  })
  .handler(async ({ data, context }) => {
    const file = data.datei ? { bytes: new Uint8Array(await data.datei.arrayBuffer()), filename: data.datei.name } : null;
    await beendetAendern(context.user.id, data.id, { endDate: data.endDate, file });
    return { ok: true };
  });

export const removeDauerbeleg = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    await deleteDauerbeleg(context.user.id, data);
    return { ok: true };
  });

/** Fällige Termine sofort anlegen, statt auf den stündlichen Lauf zu warten */
export const runDauerbelegeNow = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(() => runDueDauerbelege(today()));

/** Bankabgleich: Beleg aus einem Dauerbeleg buchen und dem Umsatz zuordnen */
export const bookAndAllocateDauerbelegFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(bookAndAllocateSchema)
  .handler(async ({ data, context }) => {
    await bookAndAllocateDauerbeleg(context.user.id, data);
    return { ok: true };
  });
