import { eq } from "drizzle-orm";
import type { ArchivSeitenquelle, SeitenAngaben } from "../../../lib/belegseiten.ts";
import { darf, type Rolle } from "../../../lib/rollen.ts";
import { db, schema } from "../../db/index.ts";
import { loadFile } from "../../storage.ts";
import { pdfDienst } from "./pdf-dienst.ts";
import type { Vorschaubild } from "./vorschaubild.ts";

export { schliesseBelegseiten } from "./pdf-dienst.ts";
export type { Seitentext } from "./belegseiten-merker.ts";

/* Die Seiten aus Ablage und Archiv: Datei-ID → Prüfsumme → belegseiten-merker.ts. */

export const vorschaubild: Vorschaubild = (schluessel, laden) => pdfDienst().bild(schluessel, laden);

function seiten(nutzer: string) {
  return pdfDienst().fuerNutzer(nutzer);
}

/** Erste Seite eines gespeicherten PDF in lesbarer Größe, etwa einer Rechnung im Panel der Bankseite; null: nicht lesbar */
export const ersteSeite = (nutzer: string, schluessel: string, laden: () => Promise<Buffer>) => seiten(nutzer).bild(schluessel, laden, 1, 1000);

type ArchivSeitenzugriff = { quelle: ArchivSeitenquelle; rolle: Rolle };

const archivDateien = { altbeleg: schema.lexofficeVoucherFiles, auftrag: schema.legacyOrderFiles };

/** Archivdateien gehen wie beim Original-Download nur an den Inhaber. Jede Quelle sucht nur in ihrer Tabelle. */
async function pdfBeleg(id: string, archiv?: ArchivSeitenzugriff): Promise<string | null> {
  if (archiv && !darf(archiv.rolle, "inhaber")) return null;
  const tabelle = archiv ? archivDateien[archiv.quelle] : schema.documents;
  const [doc] = await db.select({ sha256: tabelle.sha256, mimeType: tabelle.mimeType }).from(tabelle).where(eq(tabelle.id, id));
  return doc?.mimeType === "application/pdf" ? doc.sha256 : null;
}

/** Null: kein Beleg mit dieser ID oder kein PDF */
export async function belegSeitenAngaben(nutzer: string, id: string, archiv?: ArchivSeitenzugriff): Promise<SeitenAngaben | null> {
  const sha256 = await pdfBeleg(id, archiv);
  return sha256 ? seiten(nutzer).angaben(sha256, () => loadFile(sha256)) : null;
}

export async function belegSeitenbild(nutzer: string, id: string, seite: number, breite: number, archiv?: ArchivSeitenzugriff) {
  const sha256 = await pdfBeleg(id, archiv);
  return sha256 ? seiten(nutzer).bild(sha256, () => loadFile(sha256), seite, breite) : null;
}

export async function belegSeitentext(nutzer: string, id: string, seite: number, archiv?: ArchivSeitenzugriff) {
  const sha256 = await pdfBeleg(id, archiv);
  return sha256 ? seiten(nutzer).text(sha256, () => loadFile(sha256), seite) : null;
}

/** Wo ein Text im PDF steht, für die Suche in der Vorschau; null: kein Beleg mit dieser ID, kein PDF oder nicht lesbar */
export async function belegSuche(nutzer: string, id: string, text: string, archiv?: ArchivSeitenzugriff) {
  const sha256 = await pdfBeleg(id, archiv);
  return sha256 ? seiten(nutzer).suche(sha256, () => loadFile(sha256), text) : null;
}
