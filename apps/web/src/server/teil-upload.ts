import { createHash, randomUUID } from "node:crypto";
import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { TEIL_GROESSE, verweisId } from "../lib/teil-upload-transfer.ts";
import { clientError, reportInternalError, UserError } from "./errors.ts";
import { teilAblage, uploadWurzel as wurzel } from "./teil-upload-ablage.ts";

/*
 * Ablage der Uploads in Teilen (lib/teil-upload.ts): je Upload ein Ordner unter DOCUMENTS_DIR/teil-uploads mit meta.json
 * und den bisher angekommenen Bytes, mit STORAGE_ENCRYPTION_KEY verschlüsselt (teil-upload-ablage.ts). Fertige Uploads
 * entfernt die Middleware, sobald die Server Function durch ist; abgebrochene räumt der Scheduler nach TEIL_UPLOAD_FRIST weg.
 */

/** Halbe Uploads, an die so lange kein Teil mehr kam, räumt der Scheduler weg */
export const TEIL_UPLOAD_FRIST = 24 * 60 * 60 * 1000;

/** Größte Datei, die eine Server Function annimmt (BuchhaltungsButler-Export); die genaue Grenze prüft jede Funktion selbst */
const MAX_DATEI = 500 * 1024 * 1024;

const beginnSchema = z.object({
  name: z.string().min(1).max(255),
  type: z.string().max(255),
  size: z.number().int().min(0).max(MAX_DATEI, "Die Datei ist größer als 500 MB."),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const metaSchema = beginnSchema.extend({ userId: z.string() });
type Meta = z.infer<typeof metaSchema>;

/** Legt einen Upload an und gibt seine ID zurück; die Teile folgen mit `teilAnhaengen` */
export async function uploadBeginnen(userId: string, eingabe: unknown): Promise<string> {
  const datei = beginnSchema.safeParse(eingabe);
  if (!datei.success) throw new UserError(datei.error.issues[0]?.message ?? "Ungültige Angaben zur Datei.");
  const id = randomUUID();
  await teilAblage().anlegen(id, JSON.stringify({ ...datei.data, userId } satisfies Meta));
  return id;
}

type Upload = Meta & { id: string };

/** Der Upload des Kontos; einen fremden behandelt es wie einen unbekannten */
async function uploadLesen(userId: string, id: unknown): Promise<Upload> {
  const gueltig = z.uuid().safeParse(id);
  const meta = gueltig.success
    ? await teilAblage()
        .meta(gueltig.data)
        .then(
          (text) => metaSchema.parse(JSON.parse(text)),
          () => null,
        )
    : null;
  if (!meta || meta.userId !== userId || !gueltig.success) throw new UserError("Upload nicht gefunden oder abgelaufen. Bitte die Datei erneut hochladen.");
  return { ...meta, id: gueltig.data };
}

/** Teile, die gerade geschrieben werden: Zwei Teile desselben Uploads zugleich könnten sich sonst überschreiben */
const inArbeit = new Set<string>();

/**
 * Hängt einen Teil an. Er muss genau dort anschließen, wo der Upload steht, und zum mitgeschickten SHA-256 passen; so
 * fällt ein doppelt oder verfälscht angekommener Teil auf, statt die Datei unbemerkt zu verderben.
 */
export async function teilAnhaengen(userId: string, id: unknown, teil: { offset: number; bytes: Uint8Array; sha256: string | null }): Promise<void> {
  const upload = await uploadLesen(userId, id);
  if (inArbeit.has(upload.id)) throw new UserError("Für diesen Upload kommt gerade schon ein Teil an.");
  inArbeit.add(upload.id);
  try {
    const ablage = teilAblage();
    const bisher = await ablage.groesse(upload.id);
    if (teil.offset !== bisher) throw new UserError(`Der Teil schließt nicht an: Der Upload steht bei Byte ${bisher}.`);
    if (teil.bytes.byteLength === 0 || teil.bytes.byteLength > TEIL_GROESSE || bisher + teil.bytes.byteLength > upload.size)
      throw new UserError("Der Teil passt nicht zur angekündigten Größe der Datei.");
    if (createHash("sha256").update(teil.bytes).digest("hex") !== teil.sha256) throw new UserError("Der Teil kam verändert an (Prüfsumme passt nicht).");
    await ablage.anhaengen(upload.id, bisher, teil.bytes);
  } finally {
    inArbeit.delete(upload.id);
  }
}

/** Eine Datei aus dem Formular, wie `File` sie beschreibt; ihren Inhalt liest erst `arrayBuffer` */
export type FormDatei = Pick<File, "name" | "size" | "type" | "arrayBuffer">;

/** Anfang des Textes, der im Formular statt einer zurückgestellten Datei steht; was er meint, weiß nur `zurueckgestellt` */
const PLATZHALTER = "haben-zurueckgestellt-";

/** Je Formular die Dateien, die erst die Funktion liest, unter ihrem Platzhalter im Formular */
const zurueckgestellt = new WeakMap<FormData, Map<string, FormDatei>>();

/** Die fertige Datei, nach Größe und SHA-256 geprüft. Ohne Schlüssel liest sie von der Platte, mit liegt sie entschlüsselt im Speicher. */
async function fertigeDatei(upload: Upload): Promise<File> {
  const datei = await teilAblage().datei(upload.id);
  if (datei.size !== upload.size) throw new UserError(`${upload.name}: nicht vollständig angekommen. Bitte erneut hochladen.`);
  const hash = createHash("sha256");
  for await (const teil of datei.stream()) hash.update(teil);
  if (hash.digest("hex") !== upload.sha256) throw new UserError(`${upload.name}: Prüfsumme der Datei passt nicht. Bitte erneut hochladen.`);
  return new File([datei], upload.name, { type: upload.type });
}

/**
 * Prüft jeden Verweis auf einen Upload in `form`, einen nach dem anderen, und gibt die IDs zurück. Einen einzelnen
 * Verweis ersetzt es durch die geprüfte Datei, unter demselben Namen und in derselben Reihenfolge im Feld; nur Felder
 * mit einem Verweis schreibt es neu, weil jedes `delete` das ganze Formular durchläuft. Hat das Formular mehrere,
 * gleich in welchen Feldern, steht statt jeder ein Platzhalter: Mit STORAGE_ENCRYPTION_KEY lägen die Dateien sonst alle
 * zugleich entschlüsselt im Speicher. Die Funktion liest sie mit `formDateien` nacheinander.
 * Fehler gehen als Meldung für den Browser hinaus: Die Middleware läuft vor `authMiddleware`, die sonst übersetzt
 * (middleware.ts).
 */
export async function verweiseAufloesen(userId: string, form: FormData): Promise<string[]> {
  const verweise = [...form.entries()].filter(([, wert]) => verweisId(wert) !== null);
  // Wie im Browser, der mehrere Dateien alle als Verweis schickt (grosseDateienAuslagern)
  const zurueckstellen = verweise.length > 1;
  const felder = new Set(verweise.map(([name]) => name));
  const eintraege = [...form.entries()].filter(([name]) => felder.has(name));
  const ids: string[] = [];
  const neu: [string, FormDataEntryValue][] = [];
  const dateien = new Map<string, FormDatei>();
  try {
    for (const [name, wert] of eintraege) {
      const id = verweisId(wert);
      if (id === null) {
        neu.push([name, wert]);
        continue;
      }
      const upload = await uploadLesen(userId, id);
      const datei = await fertigeDatei(upload);
      ids.push(upload.id);
      if (!zurueckstellen) {
        neu.push([name, datei]);
        continue;
      }
      const text = PLATZHALTER + upload.id;
      // Jedes Lesen prüft und entschlüsselt neu, damit nichts davon am Formular hängen bleibt
      dateien.set(text, {
        name: upload.name,
        size: upload.size,
        type: upload.type,
        arrayBuffer: async () => (await fertigeDatei(upload)).arrayBuffer(),
      });
      neu.push([name, text]);
    }
  } catch (error) {
    throw clientError(error instanceof UserError ? error.message : reportInternalError("Upload in Teilen einsetzen", error));
  }
  for (const name of felder) form.delete(name);
  for (const [name, wert] of neu) form.append(name, wert);
  zurueckgestellt.set(form, dateien);
  return ids;
}

/**
 * Die Dateien des Feldes `feld`, statt `form.getAll(feld)` oder `form.get(feld)` mit einem Filter auf File: auch die,
 * die `verweiseAufloesen` zurückgestellt hat. Deren `arrayBuffer` prüft und entschlüsselt bei jedem Aufruf neu; liest
 * die Funktion sie nacheinander und behält sie nicht, liegt höchstens eine zugleich im Speicher. Text, den nicht
 * `verweiseAufloesen` für dieses Formular eingesetzt hat, übergeht sie.
 */
export function formDateien(form: FormData, feld: string): FormDatei[] {
  const dateien = zurueckgestellt.get(form);
  return form.getAll(feld).flatMap((wert) => {
    if (wert instanceof File) return [wert];
    const datei = dateien?.get(wert);
    return datei ? [datei] : [];
  });
}

export async function uploadsEntfernen(ids: string[]): Promise<void> {
  await Promise.all(ids.map((id) => rm(join(wurzel(), id), { recursive: true, force: true })));
}

/** Entfernt Uploads, an die seit TEIL_UPLOAD_FRIST kein Teil mehr kam; gibt ihre Zahl zurück */
export async function abgelaufeneUploadsEntfernen(jetzt = Date.now()): Promise<number> {
  const eintraege = await readdir(wurzel()).catch(() => []);
  const pfade = eintraege.map((name) => join(wurzel(), name));
  // Zuletzt geschrieben hat der letzte Teil; fehlt die Datei (Absturz beim Anlegen), zählt der Ordner
  const letzterTeil = teilAblage().zuletzt;
  const zuletzt = await Promise.all(pfade.map((pfad) => stat(join(pfad, letzterTeil)).catch(() => stat(pfad))));
  const abgelaufen = pfade.filter((_, i) => jetzt - zuletzt[i]!.mtimeMs >= TEIL_UPLOAD_FRIST);
  await Promise.all(abgelaufen.map((pfad) => rm(pfad, { recursive: true, force: true })));
  return abgelaufen.length;
}

/**
 * Die Bytes aller Dateien, eine nach der anderen gelesen: Das Format braucht sie zusammen, aber mit STORAGE_ENCRYPTION_KEY
 * läge sonst jede zusätzlich entschlüsselt im Speicher, bis alle gelesen sind (formDateien).
 */
export async function readOneByOne(files: FormDatei[]): Promise<{ name: string; bytes: Uint8Array }[]> {
  const parts: { name: string; bytes: Uint8Array }[] = [];
  for (const file of files) parts.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
  return parts;
}
