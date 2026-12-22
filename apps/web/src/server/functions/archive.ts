import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  accountTotals,
  archiveUploads,
  ARCHIVE_KINDS,
  datevAbschluss,
  listArchiveFiles,
  listDatevBookings,
  MAX_ARCHIVE_SIZE,
  type ArchiveKind,
  attachOrderPdf,
  listOrderDocuments,
  orderKindCounts,
  orderArchiveOverview,
  orderDocumentDetail,
  externalImportOverview,
} from "../modules/archiv/index.ts";
import { cancelImport, connectionStatus, listLegacyVouchers, reconciliation, removeApiKey, saveApiKey, startImport } from "../modules/archiv/index.ts";
import { decideAccountingType, openItemsOverview, takeOverAll, takeOverLegacyItem } from "../modules/archiv/index.ts";
import {
  accountableImportStatus,
  AccountableError,
  analyseAccountableUpload,
  cancelAccountableImport as cancelAccountable,
  latestAccountableImport,
  MAX_ACCOUNTABLE_SIZE as MAX_ACCOUNTABLE,
  startAccountableImport as startAccountable,
} from "../modules/archiv/index.ts";
import {
  cancelSevdeskImport as cancelSevdesk,
  latestSevdeskImport,
  removeSevdeskKey,
  saveSevdeskKey,
  sevdeskConnectionStatus,
  startSevdeskImport as startSevdesk,
} from "../modules/archiv/index.ts";
import {
  FASTBILL_PLANS,
  fastbillConnectionStatus,
  fastbillDatevYears,
  fastbillReceiptsOverview,
  fastbillUsage,
  latestFastbillImport,
} from "../modules/archiv/index.ts";
import { latestMocoImport, latestPapierkramExportImport, mocoConnectionStatus, papierkramMigration } from "../modules/archiv/index.ts";
import { bbSummary, latestBuchhaltungsbutlerImport, MAX_BB_EXPORT_SIZE, previewBbExport, startBuchhaltungsbutlerImport } from "../modules/archiv/index.ts";
import { latestSevdeskExportImport, openingBalanceOverview } from "../modules/archiv/index.ts";
import { latestWisoImport, MAX_WISO_CSV_SIZE, previewWisoCsv, startWisoImport, wisoSummary } from "../modules/archiv/index.ts";
import { authMiddleware } from "../middleware.ts";
import { archivQuoteWork } from "../modules/archiv/index.ts";
import { UserError } from "../errors.ts";
import { type FormDatei, formDateien, readOneByOne } from "../teil-upload.ts";
import { detailId, yearSchema } from "./schemas.ts";

/** Stichtag der Übernahme offener Posten; geprüft wird er im Modul (takeoverCutoffIssue) */
const stichtagSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Umzug: Verbindungen, letzte Abrufe, Abgleich je Jahr und archivierte Dateien */
export const getMigration = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ stichtag: stichtagSchema.optional() }))
  .handler(async ({ data }) => {
    const [
      connection,
      check,
      files,
      { items: openItems, cutoff, cutoffError },
      sevdeskConnection,
      sevdeskImport,
      accountableImport,
      orderArchive,
      externalImports,
      bbImport,
      wisoImport,
      fastbillConnection,
      fastbillCallsUsed,
      fastbillImport,
      fastbillReceipts,
      fastbillDatev,
      sevdeskExportImport,
      openingBalances,
      mocoConnection,
      mocoImport,
      papierkramExportImport,
      papierkram,
    ] = await Promise.all([
      connectionStatus(),
      reconciliation(),
      listArchiveFiles(),
      openItemsOverview(data.stichtag),
      sevdeskConnectionStatus(),
      latestSevdeskImport(),
      latestAccountableImport(),
      orderArchiveOverview(),
      externalImportOverview(),
      latestBuchhaltungsbutlerImport(),
      latestWisoImport(),
      fastbillConnectionStatus(),
      fastbillUsage(),
      latestFastbillImport(),
      fastbillReceiptsOverview(),
      fastbillDatevYears(),
      latestSevdeskExportImport(),
      openingBalanceOverview(data.stichtag),
      mocoConnectionStatus(),
      latestMocoImport(),
      latestPapierkramExportImport(),
      papierkramMigration(),
    ]);
    return {
      connection,
      sevdeskConnection,
      sevdeskImport,
      sevdeskExportImport,
      fastbillConnection,
      fastbillUsage: fastbillCallsUsed,
      fastbillImport,
      fastbillPlans: FASTBILL_PLANS.map((p) => ({ ...p })),
      fastbillReceipts,
      /** Jahre ohne Buchungsstapel für das Skript public/fastbill-datev.js */
      fastbillDatevYears: fastbillDatev,
      mocoConnection,
      mocoImport,
      ...papierkram,
      bbImport,
      wisoImport,
      accountableImport,
      papierkramExportImport,
      openItems,
      cutoff,
      cutoffError,
      ...openingBalances,
      ...check,
      orderArchive,
      externalImports,
      files: files.map(({ meta, ...file }) => ({
        ...file,
        bookings: typeof meta?.bookings === "number" ? meta.bookings : null,
        dateFrom: typeof meta?.dateFrom === "string" ? meta.dateFrom : null,
        dateTo: typeof meta?.dateTo === "string" ? meta.dateTo : null,
      })),
      kinds: Object.entries(ARCHIVE_KINDS).map(([value, label]) => ({ value: value as ArchiveKind, label })),
    };
  });

export const saveLexofficeKey = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ apiKey: z.string().trim().min(1, "Schlüssel fehlt").max(200) }))
  .handler(async ({ data, context }) => saveApiKey(context.user.id, data.apiKey));

export const removeLexofficeKey = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await removeApiKey(context.user.id);
    return { ok: true };
  });

export const startLexofficeImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => ({ id: await startImport(context.user.id) }));

export const cancelLexofficeImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => ({ cancelled: cancelImport(data.id) }));

export const saveSevdeskToken = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ apiKey: z.string().trim().min(1, "Token fehlt").max(200) }))
  .handler(async ({ data, context }) => saveSevdeskKey(context.user.id, data.apiKey));

export const removeSevdeskToken = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await removeSevdeskKey(context.user.id);
    return { ok: true };
  });

export const startSevdeskImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => ({ id: await startSevdesk(context.user.id) }));

export const cancelSevdeskImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => ({ cancelled: cancelSevdesk(data.id) }));

function bbFiles(input: unknown): { files: FormDatei[] } {
  if (!(input instanceof FormData)) throw new UserError("FormData erwartet");
  const files = formDateien(input, "files");
  if (files.length === 0) throw new UserError("Keine Datei ausgewählt.");
  if (files.length > 3) throw new UserError("Höchstens datenexport.zip, BB_Buchungsstapel.csv und EXTF_Buchungsstapel.csv auswählen.");
  if (files.some((f) => f.size > MAX_BB_EXPORT_SIZE)) throw new UserError("Eine Datei ist größer als 500 MB.");
  return { files };
}

export const previewBuchhaltungsbutlerImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(bbFiles)
  .handler(async ({ data }) => bbSummary(await previewBbExport(await readOneByOne(data.files))));

export const importBuchhaltungsbutler = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(bbFiles)
  .handler(async ({ data, context }) => startBuchhaltungsbutlerImport(context.user.id, await readOneByOne(data.files)));

function wisoFile(input: unknown): { file: File } {
  if (!(input instanceof FormData)) throw new UserError("FormData erwartet");
  const file = input.get("file");
  if (!(file instanceof File) || file.size === 0) throw new UserError("Keine Datei ausgewählt.");
  if (file.size > MAX_WISO_CSV_SIZE) throw new UserError("Die Datei ist größer als 100 MB.");
  return { file };
}

export const previewWisoImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(wisoFile)
  .handler(async ({ data }) => wisoSummary(await previewWisoCsv(new Uint8Array(await data.file.arrayBuffer()))));

export const importWiso = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(wisoFile)
  .handler(async ({ data, context }) => startWisoImport(context.user.id, new Uint8Array(await data.file.arrayBuffer()), data.file.name));

/*
 * Accountable hat keine API: Der Export (ZIP je Geschäftsjahr) wird hochgeladen, geprüft und im selben Aufruf übernommen.
 * Der Server hebt keinen Upload auf; was der Lauf übernimmt, steht in der Anfrage.
 */

/** Ein Export je Aufruf; mehrere Jahre lädt die Oberfläche nacheinander hoch, jedes Jahr ist ein eigener Lauf. */
export const importAccountableExport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new UserError("FormData erwartet");
    const files = formDateien(data, "files");
    if (files.length === 0) throw new UserError("Keine Datei ausgewählt.");
    if (files.length > 1) throw new UserError("Bitte je Aufruf einen Export (ein Geschäftsjahr) hochladen.");
    if (files[0]!.size > MAX_ACCOUNTABLE) throw new UserError("Der Export ist größer als 100 MB.");
    return { file: files[0]! };
  })
  .handler(async ({ data, context }) => {
    const upload = analyseAccountableUpload(new Uint8Array(await data.file.arrayBuffer()), data.file.name);
    return { id: await startAccountable(context.user.id, upload) };
  });

export const cancelAccountableImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => ({ cancelled: cancelAccountable(data.id) }));

/** Der laufende oder letzte Lauf; ohne id der letzte, sonst der, den die Oberfläche beobachtet. */
export const getAccountableStatus = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid().optional() }))
  .handler(async ({ data }) => {
    if (!data.id) return latestAccountableImport();
    const run = await accountableImportStatus(data.id);
    if (!run) throw new AccountableError("Den Lauf gibt es nicht.");
    return run;
  });

const kindSchema = z.enum(Object.keys(ARCHIVE_KINDS) as [ArchiveKind, ...ArchiveKind[]]);

export const uploadArchiveFiles = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new UserError("FormData erwartet");
    const files = formDateien(data, "files");
    if (files.length === 0) throw new UserError("Keine Datei ausgewählt.");
    if (files.length > 50) throw new UserError("Höchstens 50 Dateien auf einmal.");
    if (files.some((f) => f.size > MAX_ARCHIVE_SIZE)) throw new UserError("Eine Datei ist größer als 100 MB.");
    const year = String(data.get("year") ?? "");
    return {
      files,
      kind: kindSchema.parse(data.get("kind")),
      year: year ? yearSchema.parse(Number(year)) : null,
      note: z
        .string()
        .max(500)
        .parse(data.get("note") ?? ""),
    };
  })
  .handler(async ({ data, context }) => {
    return archiveUploads(context.user.id, data.files, { kind: data.kind, year: data.year, note: data.note });
  });

export const getLegacyVouchers = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      year: yearSchema,
      direction: z.enum(["alle", "einnahme", "ausgabe"]).default("alle"),
      search: z.string().max(100).default(""),
      ohneDatei: z.boolean().default(false),
    }),
  )
  .handler(async ({ data }) => listLegacyVouchers(data));

export const decideLegacyAccountingType = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), kind: z.enum(["erloes", "aufwand"]) }))
  .handler(async ({ data, context }) => decideAccountingType(context.user.id, data.id, data.kind));

export const getDatevBookings = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      year: yearSchema,
      search: z.string().max(100).default(""),
      unmatched: z.boolean().default(false),
      /** Eigene Gruppe „Aufladung ohne Bezug“ (#1356) */
      aufladung: z.boolean().default(false),
      page: z.number().int().min(0).default(0),
    }),
  )
  .handler(async ({ data }) => {
    const [bookings, totals, abschluss] = await Promise.all([listDatevBookings(data), accountTotals(data.year), datevAbschluss(data.year)]);
    return { ...bookings, totals, abschluss };
  });

export const takeOverOpenItem = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), stichtag: stichtagSchema }))
  .handler(async ({ data, context }) => takeOverLegacyItem(context.user.id, data.id, data.stichtag));

export const takeOverAllOpenItems = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ stichtag: stichtagSchema }))
  .handler(async ({ data, context }) => takeOverAll(context.user.id, data.stichtag));

export const getOrderDocuments = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ year: yearSchema, search: z.string().max(100).default(""), kind: z.enum(["AN", "AB", "LI"]).optional() }))
  .handler(async ({ data }) => {
    const [rows, arten] = await Promise.all([listOrderDocuments(data), orderKindCounts(data.year)]);
    return { rows, arten };
  });

export const getOrderDocument = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(({ id }: { id: string }) => ({ id: detailId(id) }))
  .handler(async ({ data }) => {
    const detail = await orderDocumentDetail(data.id);
    if (!detail) throw notFound();
    return { ...detail, quoteWork: detail.document.kind === "AN" ? await archivQuoteWork(data.id) : null };
  });

export const uploadOrderPdf = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!(input instanceof FormData)) throw new UserError("FormData erwartet.");
    const file = input.get("file");
    if (!(file instanceof File) || file.size > 20 * 1024 * 1024) throw new UserError("Bitte ein PDF mit höchstens 20 MB auswählen.");
    return { id: z.uuid().parse(input.get("id")), file };
  })
  .handler(async ({ data, context }) =>
    attachOrderPdf(context.user.id, data.id, {
      filename: data.file.name,
      bytes: new Uint8Array(await data.file.arrayBuffer()),
    }),
  );
