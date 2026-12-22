import { zipSync } from "fflate";
import { SEV_WEB_FORMAT, SEV_WEB_TEILE_HOECHSTENS, SEV_WEB_VERSION, type SevWebAntwort, type SevWebEintrag, type SevWebManifest } from "./format.ts";

/* ZIP-Teile der Sicherung aus der Web-Oberfläche (#3629): einteilen nach Größe und je Teil bauen, ohne Kompression */

/** Größe eines Teils, wie bei Lexware: Haben nimmt bis 100 MB je Datei an */
export const SEV_WEB_TEIL_GRENZE = 50 * 1024 * 1024;

/** Teilt Schlüssel mit ihrer Größe der Reihe nach in Teile bis `grenze`; eine größere Antwort bekommt einen Teil für sich */
export function teileEinteilen(groessen: Iterable<[string, number]>, grenze = SEV_WEB_TEIL_GRENZE): string[][] {
  const teile: { schluessel: string[]; summe: number }[] = [];
  for (const [schluessel, groesse] of groessen) {
    const letzter = teile.at(-1);
    if (letzter && (letzter.schluessel.length === 0 || letzter.summe + groesse <= grenze)) {
      letzter.schluessel.push(schluessel);
      letzter.summe += groesse;
    } else teile.push({ schluessel: [schluessel], summe: groesse });
  }
  return teile.length ? teile.map((t) => t.schluessel) : [[]];
}

/** Größere Teile, falls 50 MB je Teil mehr als SEV_WEB_TEILE_HOECHSTENS ergäben; unter den 100 MB je Datei des Uploads */
const GRENZEN = [SEV_WEB_TEIL_GRENZE, 75 * 1024 * 1024, 95 * 1024 * 1024];

/** Einteilung, die Haben in einem Upload annimmt: höchstens SEV_WEB_TEILE_HOECHSTENS Teile, sonst ein Fehler vor dem Download */
export function teileFuerHaben(groessen: [string, number][]): string[][] {
  for (const grenze of GRENZEN) {
    const teile = teileEinteilen(groessen, grenze);
    if (teile.length <= SEV_WEB_TEILE_HOECHSTENS) return teile;
  }
  throw new Error(
    `Die Sicherung braucht mehr als ${SEV_WEB_TEILE_HOECHSTENS} Teile zu je ${GRENZEN.at(-1)! / 1024 / 1024} MB. So viel nimmt Haben in einem Upload nicht an; nimm den Weg über den API-Token oder die Exporte.`,
  );
}

/** Baut einen Teil: manifest.json, anfragen.json und je Antwort ihren Inhalt */
export function teilBauen(
  kopf: Omit<SevWebManifest, "format" | "version" | "teil" | "teile" | "anfragen">,
  teil: number,
  teile: number,
  antworten: [string, SevWebAntwort][],
): Uint8Array {
  const encoder = new TextEncoder();
  const dateien: Record<string, Uint8Array> = {};
  const eintraege: SevWebEintrag[] = antworten.map(([schluessel, a], n) => {
    const datei = `antworten/${n + 1}`;
    dateien[datei] = a.body;
    return { schluessel, status: a.status, contentType: a.contentType, contentDisposition: a.contentDisposition, datei };
  });
  const manifest: SevWebManifest = { format: SEV_WEB_FORMAT, version: SEV_WEB_VERSION, ...kopf, teil, teile, anfragen: eintraege.length };
  dateien["manifest.json"] = encoder.encode(JSON.stringify(manifest, null, 2));
  dateien["anfragen.json"] = encoder.encode(JSON.stringify(eintraege));
  return zipSync(dateien, { level: 0 });
}
