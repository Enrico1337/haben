import { mapSevStoredDocument, SevdeskApiError, sevFolderPaths, type SevdeskClient, type SevDocumentFolder, type SevStoredFile } from "@haben/import";
import { kalenderjahr } from "@haben/core";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { sha256Of, storeFile } from "../../storage.ts";
import { today } from "../../today.ts";
import { MAX_ARCHIVE_SIZE, mimeTypeOf } from "./archive-store.ts";
import { latestList } from "./sevdesk-zusatzdaten.ts";
import { progressMessage } from "./umzug-gemeinsam.ts";

/*
 * Dateiablage aus sevDesk (#3629): Dateien an Kontakten und ohne Bezug als „Sonstiges“ ins Archiv, im Kalenderjahr ihres
 * Hochladens.
 * Ordner, Kontakt und Kennung in sevDesk stehen in der Notiz und unter `meta.sevdeskDocument`. Nicht noch einmal abgelegt:
 * das PDF einer Rechnung, Gutschrift oder eines Auftrags, den Haben schon mit Datei übernommen hat (`baseObject`), die Datei eines
 * Belegs und eine Datei, die schon im Archiv liegt. `contentHash` ist der SHA-256 des Inhalts (am echten Konto belegt): Ein
 * erneuter Abruf lädt nur Dateien, deren Prüfsumme Haben noch nicht kennt, ohne sie die, deren Kennung noch nicht im Archiv
 * steht. Jede Datei scheitert für sich.
 */

type StoredMeta = { id: string; contentHash: string | null };

function fatal(error: unknown, signal: AbortSignal): boolean {
  return (
    signal.aborted ||
    (error instanceof Error && error.name === "AbortError") ||
    (error instanceof SevdeskApiError && (error.status === 401 || error.status === 403))
  );
}

const key = (id: string, contentHash: string | null) => `${id}\u0000${contentHash ?? ""}`;

/** Kennung und Prüfsumme der schon abgelegten Dateien aus der Dateiablage, dazu jede Prüfsumme, die das Archiv schon hat */
async function archivedDocuments(files: readonly SevStoredFile[]): Promise<{ keys: Set<string>; hashes: Set<string> }> {
  const rows = await db
    .select({ meta: sql<StoredMeta>`${schema.archiveFiles.meta} -> 'sevdeskDocument'` })
    .from(schema.archiveFiles)
    .where(sql`${schema.archiveFiles.meta} ? 'sevdeskDocument'`);
  const hashes = [...new Set(files.flatMap((f) => (f.contentHash ? [f.contentHash] : [])))];
  const known = hashes.length
    ? await db.select({ sha256: schema.archiveFiles.sha256 }).from(schema.archiveFiles).where(inArray(schema.archiveFiles.sha256, hashes))
    : [];
  return { keys: new Set(rows.map((r) => key(String(r.meta.id), r.meta.contentHash ?? null))), hashes: new Set(known.map((k) => k.sha256)) };
}

/**
 * Was Haben schon mit Beleg oder Auftrag aus sevDesk hat: Kennungen der Belege und Aufträge mit mindestens einer Datei (ohne
 * Datei holt der Abruf die Kopie aus der Ablage), Kennungen der Dateien von Belegen und die Prüfsummen aller dieser Dateien
 */
async function withVoucher(files: readonly SevStoredFile[]) {
  const voucherKeys = files.flatMap((f) => (f.baseObject && !f.baseObject.startsWith("order/") ? [f.baseObject] : []));
  const orderIds = files.flatMap((f) => (f.baseObject?.startsWith("order/") ? [f.baseObject.slice("order/".length)] : []));
  const v = schema.lexofficeVouchers;
  const vf = schema.lexofficeVoucherFiles;
  const vouchers = voucherKeys.length
    ? await db
        .selectDistinct({ id: v.lexofficeId })
        .from(v)
        .innerJoin(vf, eq(vf.voucherId, v.id))
        .where(and(eq(v.source, "sevdesk"), inArray(v.lexofficeId, voucherKeys)))
    : [];
  const o = schema.legacyOrderDocuments;
  const of = schema.legacyOrderFiles;
  const orders = await db.select({ id: o.externalId, sha256: of.sha256 }).from(o).innerJoin(of, eq(of.orderId, o.id)).where(eq(o.source, "sevdesk"));
  const voucherFiles = await db
    .select({ fileId: vf.lexofficeFileId, sha256: vf.sha256 })
    .from(vf)
    .innerJoin(v, eq(v.id, vf.voucherId))
    .where(eq(v.source, "sevdesk"));
  const wanted = new Set(orderIds);
  return {
    objects: new Set([...vouchers.map((r) => r.id), ...orders.filter((r) => wanted.has(r.id)).map((r) => `order/${r.id}`)]),
    fileIds: new Set(voucherFiles.flatMap((f) => (f.fileId ? [f.fileId] : []))),
    hashes: new Set([...voucherFiles.map((f) => f.sha256), ...orders.map((r) => r.sha256)]),
  };
}

/** Namen der übernommenen Kontakte je Kennung in sevDesk */
async function contactNames(files: readonly SevStoredFile[]): Promise<Map<string, string>> {
  const ids = [...new Set(files.flatMap((f) => (f.contactId ? [f.contactId] : [])))];
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ sevdeskId: schema.contacts.sevdeskId, name: schema.contacts.name })
    .from(schema.contacts)
    .where(and(isNotNull(schema.contacts.sevdeskId), inArray(schema.contacts.sevdeskId, ids)));
  return new Map(rows.map((r) => [r.sevdeskId!, r.name]));
}

function noteOf(file: SevStoredFile, contact: string | undefined): string {
  const parts = ["sevDesk-Dateiablage"];
  if (file.folder) parts.push(`Ordner „${file.folder}“`);
  if (file.contactId) parts.push(`Kontakt ${contact ?? `sevDesk ${file.contactId}`}`);
  if (file.description) parts.push(file.description);
  return parts.join(", ");
}

export async function importSevdeskFileStore(
  actor: string,
  importId: string,
  client: SevdeskClient,
  progress: LexofficeImportProgress,
  signal: AbortSignal,
): Promise<void> {
  const raw = [];
  try {
    for await (const doc of client.archiveList("Document")) raw.push(doc);
  } catch (error) {
    if (fatal(error, signal)) throw error;
    if (error instanceof SevdeskApiError && error.status === 404) return;
    progress.failed.push({ lexofficeId: "document", number: "Dateiablage", message: `Dateiablage nicht abgerufen: ${progressMessage(error)}` });
    return;
  }
  // Die Ordner holt der Schritt davor (sevdesk-zusatzdaten.ts); fehlen sie, steht die Nummer des Ordners in der Notiz
  const paths = sevFolderPaths(await latestList<SevDocumentFolder>("DocumentFolder"));
  const files = raw.map((doc) => mapSevStoredDocument(doc, paths));
  const stats = { imported: 0, known: 0, withVoucher: 0 };
  progress.sevdeskFileStore = stats;
  const archived = await archivedDocuments(files);
  const taken = await withVoucher(files);
  const names = await contactNames(files);
  for (const file of files) {
    const hash = file.contentHash;
    if ((file.baseObject && taken.objects.has(file.baseObject)) || taken.fileIds.has(file.documentId) || (hash && taken.hashes.has(hash))) {
      stats.withVoucher += 1;
      continue;
    }
    if (archived.keys.has(key(file.documentId, file.contentHash)) || (hash && archived.hashes.has(hash))) {
      stats.known += 1;
      continue;
    }
    try {
      const result = await storeDocument(actor, importId, client, file, names.get(file.contactId ?? ""), taken.hashes);
      stats[result] += 1;
    } catch (error) {
      if (fatal(error, signal)) throw error;
      progress.failed.push({ lexofficeId: `document/${file.documentId}`, number: file.filename, message: `Datei der Dateiablage: ${progressMessage(error)}` });
    }
  }
}

async function storeDocument(
  actor: string,
  importId: string,
  client: SevdeskClient,
  file: SevStoredFile,
  contact: string | undefined,
  voucherHashes: ReadonlySet<string>,
): Promise<"imported" | "known" | "withVoucher"> {
  const loaded = await client.document(file.documentId);
  if (!loaded) throw new Error("sevDesk gibt die Datei nicht heraus.");
  if (loaded.bytes.byteLength === 0) throw new Error("Die Datei ist leer.");
  if (loaded.bytes.byteLength > MAX_ARCHIVE_SIZE) throw new Error(`größer als ${MAX_ARCHIVE_SIZE / 1024 / 1024} MB.`);
  const sha256 = sha256Of(loaded.bytes);
  if (voucherHashes.has(sha256)) return "withVoucher";
  // Das Archiv ist nach Kalenderjahren geordnet (jahr.ts), wie die Uploads unter Sonstiges
  const year = kalenderjahr(file.date ?? today());
  return withActor(actor, async (tx) => {
    const [same] = await tx.select({ id: schema.archiveFiles.id }).from(schema.archiveFiles).where(eq(schema.archiveFiles.sha256, sha256));
    if (same) return "known";
    if ((await storeFile(loaded.bytes, tx)) !== sha256) throw new Error("Die Datei hat sich beim Speichern verändert.");
    const inserted = await tx
      .insert(schema.archiveFiles)
      .values({
        kind: "sonstiges",
        year,
        filename: file.filename.slice(0, 200),
        sha256,
        mimeType: mimeTypeOf(loaded.bytes, file.filename),
        size: loaded.bytes.byteLength,
        note: noteOf(file, contact).slice(0, 500),
        meta: {
          sevdeskDocument: {
            id: file.documentId,
            contentHash: file.contentHash,
            folder: file.folder,
            folderId: file.folderId,
            contactId: file.contactId,
            baseObject: file.baseObject,
            date: file.date,
            importId,
          },
        },
      })
      .onConflictDoNothing({ target: schema.archiveFiles.sha256 })
      .returning({ id: schema.archiveFiles.id });
    return inserted.length ? "imported" : "known";
  });
}
