import { createServerFn } from "@tanstack/react-start";
import { MAX_ARCHIVE_SIZE, startSevdeskWebImport, startWebImport } from "../modules/archiv/index.ts";
import { authMiddleware } from "../middleware.ts";
import { UserError } from "../errors.ts";
import { formDateien, readOneByOne } from "../teil-upload.ts";

/* Sicherungen aus der Web-Oberfläche hochladen: ZIP-Teile aus lexware-sicherung.js und sevdesk-sicherung.js */

function teile(data: unknown) {
  if (!(data instanceof FormData)) throw new UserError("FormData erwartet");
  const files = formDateien(data, "files");
  if (files.length === 0) throw new UserError("Keine Datei ausgewählt.");
  if (files.length > 20) throw new UserError("Höchstens 20 Teile auf einmal.");
  if (files.some((f) => f.size > MAX_ARCHIVE_SIZE)) throw new UserError("Ein Teil ist größer als 100 MB.");
  return { files };
}

/** Lexware Office: Teile dürfen einzeln oder zusammen kommen */
export const uploadLexwareBackup = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(teile)
  .handler(async ({ data, context }) => ({ id: await startWebImport(context.user.id, await readOneByOne(data.files)) }));

/** sevDesk: alle Teile einer Sicherung zusammen (#3629) */
export const uploadSevdeskBackup = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(teile)
  .handler(async ({ data, context }) => ({ id: await startSevdeskWebImport(context.user.id, await readOneByOne(data.files)) }));
