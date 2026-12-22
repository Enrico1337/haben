import { createHash } from "node:crypto";
import { SchriftFehler, schriftInfo } from "@haben/dokumente";
import type { RenderFont } from "@haben/dokumente";
import { asc, count, eq, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { rendererFor } from "./layout-pakete.ts";
import { fehlendeSchriften } from "./layout-pruefung.ts";

/*
 * Eigene Schriften für eigene Layouts (#1376): OTF oder TTF je Schnitt, für die ganze Instanz. Eine Vorlage nennt sie über
 * die Familie (`#set text(font: "…")`). Typst bettet sie in jedes PDF ein; ob die Lizenz das erlaubt, bestätigt beim
 * Hochladen, wer hochlädt. Verbietet die Datei jedes Einbetten (fsType), lehnt Haben sie ab, denn Typst setzt mit ihr kein
 * PDF/A; schränkt sie es nur ein, merkt Haben sich das und zeigt es an.
 */

export class SchriftError extends UserError {}

export const MAX_FONT_BYTES = 5 * 1024 * 1024;
export const MAX_FONTS = 20;
/** Alle zusammen: Der Render-Prozess hält jede Datei als Base64 im Speicher (fontsForRender) */
export const MAX_FONTS_TOTAL_BYTES = 50 * 1024 * 1024;

export interface CustomFont {
  id: string;
  family: string;
  style: string;
  filename: string;
  embeddingRestricted: boolean;
  createdAt: Date;
}

let fontCache: { key: string; fonts: RenderFont[] } = { key: "", fonts: [] };

/**
 * Eigene Schriften (#1376) für den Render-Prozess. Die Dateien liest Haben nur neu, wenn sich die Liste der SHA-256
 * geändert hat; die Vorschau setzt bei jedem Tippen neu
 */
export async function fontsForRender(q: Db | Tx = db): Promise<RenderFont[]> {
  const rows = await q.select({ sha256: schema.customFonts.sha256 }).from(schema.customFonts).orderBy(asc(schema.customFonts.sha256));
  const key = rows.map((row) => row.sha256).join(",");
  if (key !== fontCache.key) {
    const files = await q.select({ sha256: schema.customFonts.sha256, font: schema.customFonts.font }).from(schema.customFonts);
    fontCache = { key, fonts: files.map(({ sha256, font }) => ({ sha256, base64: Buffer.from(font).toString("base64") })) };
  }
  return fontCache.fonts;
}

export function listFonts(): Promise<CustomFont[]> {
  const f = schema.customFonts;
  return db
    .select({ id: f.id, family: f.family, style: f.style, filename: f.filename, embeddingRestricted: f.embeddingRestricted, createdAt: f.createdAt })
    .from(f)
    .orderBy(asc(f.family), asc(f.style), asc(f.filename));
}

export interface FontUpload {
  filename: string;
  data: Uint8Array;
}

export async function saveFont(actor: string, upload: FontUpload & { licenseConfirmed: boolean }): Promise<CustomFont> {
  if (!upload.licenseConfirmed) throw new SchriftError("Bestätige, dass die Lizenz der Schrift das Einbetten in PDF-Dokumente erlaubt.");
  return withActor(actor, (tx) => putFont(tx, upload));
}

/** saveFont in der Transaktion des Aufrufers, etwa beim Übernehmen der Einstellungen einer anderen Instanz */
export async function putFont(tx: Tx, { filename, data }: FontUpload): Promise<CustomFont> {
  if (data.length === 0) throw new SchriftError("Die Datei ist leer.");
  if (data.length > MAX_FONT_BYTES) throw new SchriftError("Eine Schrift darf höchstens 5 MB groß sein.");
  let info;
  try {
    info = schriftInfo(data);
  } catch (error) {
    if (error instanceof SchriftFehler) throw new SchriftError(error.message);
    throw error;
  }
  const sha256 = createHash("sha256").update(data).digest("hex");
  const [doppelt] = await tx.select({ id: schema.customFonts.id }).from(schema.customFonts).where(eq(schema.customFonts.sha256, sha256));
  if (doppelt) throw new SchriftError(`Diese Datei ist schon hochgeladen (${info.family} ${info.style}).`);
  // Zwei Uploads zugleich sähen sonst dieselbe Summe und kämen zusammen über die Grenzen
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('haben.eigene-schriften'))`);
  const [{ anzahl, bytes }] = (await tx
    .select({ anzahl: count(), bytes: sql<number>`coalesce(sum(octet_length(${schema.customFonts.font})), 0)::int` })
    .from(schema.customFonts)) as [{ anzahl: number; bytes: number }];
  if (anzahl >= MAX_FONTS) throw new SchriftError(`Es gehen höchstens ${MAX_FONTS} Schriftdateien. Lösche eine, die kein Layout mehr braucht.`);
  if (bytes + data.length > MAX_FONTS_TOTAL_BYTES)
    throw new SchriftError("Alle Schriften zusammen dürfen höchstens 50 MB groß sein. Lösche eine, die kein Layout mehr braucht.");
  const [row] = await tx
    .insert(schema.customFonts)
    .values({ ...info, filename: filename.slice(0, 200), font: Buffer.from(data), sha256 })
    .returning({ id: schema.customFonts.id, createdAt: schema.customFonts.createdAt });
  return { id: row!.id, ...info, filename: filename.slice(0, 200), createdAt: row!.createdAt };
}

export async function removeFont(actor: string, id: string): Promise<void> {
  await withActor(actor, (tx) => tx.delete(schema.customFonts).where(eq(schema.customFonts.id, id)));
}

/** Alle eigenen Schriften auf einmal, etwa um einen Satz Schnitte durch einen anderen zu ersetzen */
export async function removeAllFonts(actor: string): Promise<void> {
  await withActor(actor, (tx) => tx.delete(schema.customFonts));
}

/**
 * Eigene Layouts, die eine Familie ohne diese Dateien nicht mehr fänden (ids, oder "alle"): Haben setzt jedes probeweise
 * ohne sie. Bleibt ein anderer Schnitt derselben Familie, findet Typst die Familie weiter und nimmt den nächsten Schnitt.
 */
export async function layoutsNeedingFonts(ids: readonly string[] | "alle"): Promise<string[]> {
  const fonts = await db.select({ id: schema.customFonts.id, family: schema.customFonts.family, sha256: schema.customFonts.sha256 }).from(schema.customFonts);
  const weg = fonts.filter((font) => ids === "alle" || ids.includes(font.id));
  if (weg.length === 0) return [];
  const shas = new Set(weg.map((font) => font.sha256));
  const familien = new Set(weg.map((font) => font.family.toLowerCase()));
  const ohne = (await fontsForRender()).filter((f) => !shas.has(f.sha256));
  const layouts = await db.select().from(schema.belegLayouts).orderBy(asc(schema.belegLayouts.name));
  const betroffen: string[] = [];
  for (const layout of layouts) {
    // Ein Layout, das schon so nicht setzt, meldet die Vorschau; hier zählt nur die Schrift
    const fehlt = await fehlendeSchriften(layout, await rendererFor(layout), ohne).catch((): string[] => []);
    if (fehlt.some((family) => familien.has(family))) betroffen.push(layout.name);
  }
  return betroffen;
}
