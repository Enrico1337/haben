import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { UserError } from "../errors.ts";
import { MAX_DOCUMENT_SIZE } from "../grenzen.ts";
import { authMiddleware } from "../middleware.ts";
import {
  cancelPapierkramImport as cancelPapierkram,
  attachPapierkramOriginal,
  MAX_PAPIERKRAM_EXPORT_SIZE,
  pkSummary,
  previewPapierkramExport,
  removePapierkramKey,
  savePapierkramKey,
  startPapierkramImport as startPapierkram,
  startPapierkramExportImport,
} from "../modules/archiv/index.ts";

/* Umzug aus Papierkram: Zugang und Abruf. Status und Übersicht liefern getMigration in archive.ts und getImportStatus in umzug-status.ts. */

export const savePapierkramLogin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      domain: z.string().trim().min(1, "Subdomain fehlt").max(200),
      apiKey: z.string().trim().min(1, "API-Schlüssel fehlt").max(1024),
    }),
  )
  .handler(async ({ data, context }) => savePapierkramKey(context.user.id, data));

export const removePapierkramLogin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await removePapierkramKey(context.user.id);
    return { ok: true };
  });

export const startPapierkramImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ belegeAbJahr: z.number().int().min(1000).max(9999).optional() }).optional())
  .handler(async ({ data, context }) => ({ id: await startPapierkram(context.user.id, data) }));

export const cancelPapierkramImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => ({ cancelled: cancelPapierkram(data.id) }));

export const uploadPapierkramOriginal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!(input instanceof FormData)) throw new UserError("FormData erwartet.");
    const upload = input.get("file");
    const file = upload instanceof File && upload.size > 0 ? upload : null;
    if (file && file.size > MAX_DOCUMENT_SIZE) throw new UserError("Die Originaldatei ist größer als 20 MB.");
    return { id: z.uuid().parse(input.get("id")), file, confirmed: input.get("confirmed") === "on" };
  })
  .handler(async ({ data, context }) => {
    const file = data.file ? { filename: data.file.name, bytes: new Uint8Array(await data.file.arrayBuffer()) } : null;
    return attachPapierkramOriginal(context.user.id, data.id, file, data.confirmed);
  });

/* Umzug aus Papierkram über den Jahres-ZIP-Export (Testlauf und Import). Status liefert getMigration in archive.ts. */

function papierkramExportFile(input: unknown): { file: File } {
  if (!(input instanceof FormData)) throw new UserError("FormData erwartet");
  const file = input.get("file");
  if (!(file instanceof File) || file.size === 0) throw new UserError("Keine Datei ausgewählt.");
  if (file.size > MAX_PAPIERKRAM_EXPORT_SIZE) throw new UserError("Die Datei ist größer als 100 MB.");
  return { file };
}

export const previewPapierkramExportImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(papierkramExportFile)
  .handler(async ({ data }) => pkSummary(previewPapierkramExport(new Uint8Array(await data.file.arrayBuffer()))));

export const importPapierkramExport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(papierkramExportFile)
  .handler(async ({ data, context }) => startPapierkramExportImport(context.user.id, new Uint8Array(await data.file.arrayBuffer()), data.file.name));
