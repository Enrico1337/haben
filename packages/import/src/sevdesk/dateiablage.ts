import { refId } from "./map.ts";
import type { SevDocumentFolder, SevStoredDocument } from "./types-zusatzdaten.ts";

/*
 * Dateiablage aus sevDesk (#3629): Dateien an Kontakten und ohne Bezug, die Haben als „Sonstiges“ ins Archiv legt. Am echten
 * Konto (Version 1.0) lagen fast alle Dateien an Kontakten als Kopie des PDFs einer Rechnung oder eines Auftrags
 * (`baseObject`); die übernimmt Haben schon mit dem Beleg. Dateien von Belegen (Voucher) liefert GET /Document nicht.
 */

/** Objekte, deren Datei Haben schon mit dem Beleg oder Auftrag übernimmt: Kennung im Archiv je objectName */
const ARCHIVED_WITH_VOUCHER: Record<string, string> = { Invoice: "invoice", CreditNote: "creditnote", Voucher: "voucher" };

export interface SevStoredFile {
  documentId: string;
  /** SHA-256 des Inhalts in Kleinbuchstaben (am echten Konto belegt); fehlt bei den PDFs von Rechnungen und Aufträgen */
  contentHash: string | null;
  /** Dateiname mit Endung */
  filename: string;
  /** Pfad des Ordners, etwa „Kunden / Muster GmbH“; leer ohne Ordner */
  folder: string;
  folderId: string | null;
  /** Kontakt in sevDesk, an dem die Datei hängt */
  contactId: string | null;
  /**
   * Was sevDesk mit der Datei ablegt: Rechnung, Gutschrift oder Beleg als Kennung im Archiv („invoice/123“), ein Auftrag als
   * „order/123“; sonst null
   */
  baseObject: string | null;
  /** Kalendertag von `create`, wie sevDesk ihn in deutscher Zeit schreibt */
  date: string | null;
  description: string | null;
}

/** Pfad je Ordner aus den Namen bis zur obersten Ebene; ein Kreis in `parent` endet am ersten bekannten Ordner */
export function sevFolderPaths(folders: readonly SevDocumentFolder[]): Map<string, string> {
  const byId = new Map(folders.map((f) => [String(f.id), f]));
  const names = (folder: SevDocumentFolder | undefined, seen: ReadonlySet<string>): string[] => {
    if (!folder || seen.has(String(folder.id))) return [];
    const parent = refId(folder.parent);
    const above = parent ? names(byId.get(parent), new Set([...seen, String(folder.id)])) : [];
    return [...above, folder.name?.trim() || `Ordner ${folder.id}`];
  };
  return new Map(folders.map((f) => [String(f.id), names(f, new Set()).join(" / ")]));
}

/** Name mit Endung: sevDesk führt die Endung getrennt; ein Name, der sie schon trägt, bleibt */
function filenameOf(raw: SevStoredDocument): string {
  const base = raw.filename?.trim() || `Datei ${raw.id}`;
  const extension = raw.extension?.trim().replace(/^\./, "");
  if (!extension || base.toLowerCase().endsWith(`.${extension.toLowerCase()}`)) return base;
  return `${base}.${extension}`;
}

function baseObjectKey(raw: SevStoredDocument): string | null {
  const id = refId(raw.baseObject);
  const name = raw.baseObject?.objectName;
  if (!id || !name) return null;
  if (name === "Order") return `order/${id}`;
  const kind = ARCHIVED_WITH_VOUCHER[name];
  return kind ? `${kind}/${id}` : null;
}

export function mapSevStoredDocument(raw: SevStoredDocument, folderPaths: ReadonlyMap<string, string>): SevStoredFile {
  const folderId = refId(raw.folder);
  return {
    documentId: String(raw.id),
    contentHash: raw.contentHash?.trim().toLowerCase() || null,
    filename: filenameOf(raw),
    folder: folderId ? (folderPaths.get(folderId) ?? `Ordner ${folderId}`) : "",
    folderId,
    contactId: raw.object?.objectName === "Contact" ? refId(raw.object) : null,
    baseObject: baseObjectKey(raw),
    date: /^\d{4}-\d{2}-\d{2}/.exec(raw.create ?? "")?.[0] ?? null,
    description: raw.description?.trim() || null,
  };
}
