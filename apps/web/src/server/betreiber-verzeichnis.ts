import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { z } from "zod";
import { de } from "zod/locales";
import { checkPageUrl, seitenFelder } from "../lib/seiten-url.ts";
import type { EigeneSeiteNav } from "../lib/navigation.ts";
import { THEMES, type ModeId, type ThemeId } from "../lib/theme.ts";

// Bun ist die Laufzeit des Servers. Die App hat nur die Typen von Node.
declare const Bun: { TOML: { parse(text: string): unknown }; XML: { parse(text: string): unknown } };

const link = z
  .strictObject({
    ...seitenFelder,
    position: z.enum(["before", "after"], { error: "before oder after erwartet" }).default("after"),
    open: z.enum(["same-tab", "new-tab", "frame"], { error: "same-tab, new-tab oder frame erwartet" }).default("new-tab"),
    // Hängt den gewählten Modus als ?modus= an die Adresse (#3394). Nicht im Rahmen: Die eingebettete Seite lädt einmal und
    // bekäme einen späteren Wechsel in Haben nicht mit; dafür müsste der Rahmen bei jedem Wechsel neu laden
    mode: z.boolean({ error: "true oder false erwartet" }).default(false),
  })
  .refine((eintrag) => !eintrag.mode || eintrag.open !== "frame", { path: ["mode"], message: "nur mit open = same-tab oder new-tab" });

// betreiber.toml ist englisch. Die Oberfläche speichert die Modi im Browser unter ihren deutschen Kennungen.
const MODUS = { light: "hell", dark: "dunkel", system: "system" } as const satisfies Record<string, ModeId>;
const hexFarbe = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Hex-Farbe wie #0a0a0c erwartet");

const konfiguration = z.strictObject({
  links: z.array(link).default([]),
  appearance: z
    .strictObject({
      theme: z.enum(THEMES.map((t) => t.id)).optional(),
      mode: z.enum(["light", "dark", "system"]).optional(),
      theme_color: hexFarbe.optional(),
      background_color: hexFarbe.optional(),
    })
    .optional(),
  brand: z.strictObject({ name: z.string().trim().min(1).max(80).optional() }).optional(),
});

function leseToml(datei: Buffer, habenUrl?: string) {
  const daten = Bun.TOML.parse(new TextDecoder("utf-8", { fatal: true }).decode(datei));
  const result = konfiguration.safeParse(daten, { error: de().localeError });
  if (result.success) {
    const links = result.data.links.map(({ name, url, position, open, mode }, index): EigeneSeiteNav => {
      if (!habenUrl) throw new Error("BETTER_AUTH_URL fehlt für die Prüfung der Links.");
      const geprueft = checkPageUrl(url, habenUrl);
      if (!geprueft.ok) throw new Error(`links[${index + 1}].url: ${geprueft.message}`);
      // Die Serverfunktionen für eigene Seiten nehmen nur UUIDs entgegen.
      return {
        id: `betreiber-${index + 1}`,
        name,
        url: geprueft.url,
        position,
        openMode: open === "frame" ? "frame" : open === "same-tab" ? "same_tab" : "new_tab",
        ...(mode ? { passesMode: true as const } : {}),
      };
    });
    return { ...result.data, links };
  }
  throw new Error(
    result.error.issues
      .map((fehler) => {
        const feld = fehler.path
          .map((teil) => (typeof teil === "number" ? `[${teil + 1}]` : teil))
          .join(".")
          .replace(".[", "[");
        if (fehler.code === "unrecognized_keys") return `${fehler.keys.map((key) => [feld, key].filter(Boolean).join(".")).join(", ")}: unbekanntes Feld`;
        return `${feld}: ${fehler.message}`;
      })
      .join(", "),
  );
}

const SVG = "image/svg+xml";
const TYPEN = {
  "logo-on-light.svg": SVG,
  "logo-on-dark.svg": SVG,
  "symbol.svg": SVG,
  "icon-512.png": "image/png",
  "icon-maskable-512.png": "image/png",
  "font.woff2": "font/woff2",
  "betreiber.css": "text/css",
} as const;
type Name = keyof typeof TYPEN;

// Bun.XML behält Präfixe als Teil des Namens. Sie gelten ab dem deklarierenden Element auch für seine Kinder.
// https://www.w3.org/TR/xml-names/#nsc-NSDeclared
function pruefePraefixe(name: string, wert: unknown, eltern: ReadonlySet<string>) {
  if (Array.isArray(wert)) {
    for (const kind of wert) pruefePraefixe(name, kind, eltern);
    return;
  }
  const eintraege = wert && typeof wert === "object" ? Object.entries(wert) : [];
  const hier = new Set(eltern);
  for (const [attribut, uri] of eintraege) {
    if (attribut.startsWith("@xmlns:") && uri) hier.add(attribut.slice(7));
  }
  function pruefe(n: string) {
    const praefix = /^@?([^:]+):/.exec(n)?.[1];
    if (praefix && !hier.has(praefix)) throw new Error(`Namensraum für ${praefix} fehlt`);
  }
  pruefe(name);
  for (const [schluessel, kind] of eintraege) {
    if (schluessel.startsWith("@")) pruefe(schluessel);
    else pruefePraefixe(schluessel, kind, hier);
  }
}

function pruefeFormat(typ: string, daten: Buffer) {
  switch (typ) {
    case SVG: {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(daten);
      try {
        // SVG 2 § 5.1.2 https://www.w3.org/TR/SVG2/struct.html#Namespace
        const xml = Bun.XML.parse(text) as Record<string, unknown>;
        const wurzel = Object.keys(xml)[0] ?? "";
        const svg = /^(?:([^:]+):)?svg$/.exec(wurzel);
        const attribut = svg?.[1] ? `@xmlns:${svg[1]}` : "@xmlns";
        const bild = z.object({ [attribut]: z.literal("http://www.w3.org/2000/svg") });
        if (!svg || !bild.safeParse(xml[wurzel]).success) throw new Error("Wurzelelement svg mit SVG-Namensraum fehlt");
        pruefePraefixe(wurzel, xml[wurzel], new Set(["xml", "xmlns"]));
      } catch (error) {
        throw new Error(`SVG erwartet: ${error instanceof Error ? error.message : String(error)}`);
      }
      break;
    }
    // IHDR und IEND nach https://www.w3.org/TR/png-3/#11Critical-chunks
    case "image/png":
      if (
        daten.length < 45 ||
        daten.toString("hex", 0, 16) !== "89504e470d0a1a0a0000000d49484452" ||
        daten.readUInt32BE(16) !== 512 ||
        daten.readUInt32BE(20) !== 512 ||
        daten.subarray(-8, -4).toString("ascii") !== "IEND"
      )
        throw new Error("PNG mit 512 × 512 Pixeln erwartet");
      break;
    // Dateikopf nach https://www.w3.org/TR/WOFF2/#woff20Header
    case "font/woff2":
      if (daten.length < 48 || daten.toString("ascii", 0, 4) !== "wOF2" || daten.readUInt32BE(8) !== daten.length || !daten.readUInt16BE(12))
        throw new Error("WOFF2 erwartet");
  }
}

function lies<T>(ordner: string, name: string, lesen: (daten: Buffer) => T): T | undefined {
  try {
    const pfad = join(ordner, name);
    if (!lstatSync(pfad, { throwIfNoEntry: false })) return undefined;
    // ConfigMaps verlinken auf eine Version im selben Verzeichnis. Ein Verweis nach außen darf keine Datei veröffentlichen.
    const ziel = realpathSync(pfad);
    if (!ziel.startsWith(ordner + sep)) throw new Error("Verweis außerhalb des Betreiber-Verzeichnisses");
    const info = statSync(ziel);
    if (!info.isFile()) throw new Error("reguläre Datei erwartet");
    if (info.size > 1024 * 1024) throw new Error("größer als 1 MiB");
    return lesen(readFileSync(ziel));
  } catch (error) {
    throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

interface Datei {
  daten: Buffer;
  typ: string;
  adresse: string;
}

export interface Marke {
  theme?: ThemeId;
  modus?: ModeId;
  themeColor?: string;
  backgroundColor?: string;
  produktname?: string;
  hell?: string;
  dunkel?: string;
  symbol?: string;
  icon?: string;
  maskierbar?: string;
  css?: string;
}

function datei(name: Name, daten: Buffer): Datei {
  const hash = createHash("sha256").update(daten).digest("hex");
  return { daten, typ: TYPEN[name], adresse: `/api/betreiber/${name}?v=${hash}` };
}

export function ladeBetreiberVerzeichnis(pfad?: string, habenUrl?: string): { links: EigeneSeiteNav[]; marke: Marke; dateien: Map<string, Datei> } {
  const dateien = new Map<string, Datei>();
  if (!pfad) return { marke: {}, dateien, links: [] };
  const ordner = realpathSync(pfad);
  if (!statSync(ordner).isDirectory()) throw new Error(`HABEN_BETREIBER_DIR: ${pfad} ist kein Verzeichnis`);
  const config = lies(ordner, "betreiber.toml", (daten) => leseToml(daten, habenUrl));
  function laden(name: Name) {
    return lies(ordner, name, (daten) => {
      pruefeFormat(TYPEN[name], daten);
      const asset = datei(name, daten);
      dateien.set(name, asset);
      return asset.adresse;
    });
  }
  const schrift = laden("font.woff2");
  const stil = lies(ordner, "betreiber.css", (daten) => daten);
  // @import bleibt am Anfang, die Prüfsumme schließt die Schrift ein.
  const css = schrift
    ? Buffer.concat([
        stil ?? Buffer.alloc(0),
        Buffer.from(`
@font-face{font-family:Betreiberschrift;src:url("${schrift}") format("woff2");font-display:swap;font-weight:100 900}
:root{--sans:Betreiberschrift,"IBM Plex Sans",sans-serif}`),
      ])
    : stil;
  if (css) dateien.set("betreiber.css", datei("betreiber.css", css));
  const { theme_color, background_color } = config?.appearance ?? {};
  if ((theme_color || background_color) && !stil) {
    const felder = [theme_color ? "appearance.theme_color" : null, background_color ? "appearance.background_color" : null].filter(Boolean).join(" und ");
    throw new Error(`betreiber.toml: ${felder} erfordert betreiber.css`);
  }
  const marke: Marke = {
    theme: config?.appearance?.theme,
    modus: config?.appearance?.mode && MODUS[config.appearance.mode],
    themeColor: theme_color,
    backgroundColor: background_color,
    produktname: config?.brand?.name,
    hell: laden("logo-on-light.svg"),
    dunkel: laden("logo-on-dark.svg"),
    symbol: laden("symbol.svg"),
    icon: laden("icon-512.png"),
    maskierbar: laden("icon-maskable-512.png"),
    css: dateien.get("betreiber.css")?.adresse,
  };
  return { marke, dateien, links: config?.links ?? [] };
}

// Nitro-Plugins und SSR-Bundle haben je eine Kopie des Moduls. Beide brauchen genau den beim Start gelesenen Stand.
const KEY = Symbol.for("haben.betreiberVerzeichnis");
const state = globalThis as { [KEY]?: ReturnType<typeof ladeBetreiberVerzeichnis> };

export function betreiberVerzeichnis(pfad?: string, habenUrl?: string) {
  state[KEY] ??= ladeBetreiberVerzeichnis(pfad, habenUrl);
  return state[KEY];
}

export function betreiberDatei(request: Request, name: string, verzeichnis = betreiberVerzeichnis()) {
  const asset = verzeichnis.dateien.get(name);
  const url = new URL(request.url);
  if (!asset || url.pathname + url.search !== asset.adresse) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(asset.daten), {
    headers: {
      "Content-Type": asset.typ,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=31536000, immutable",
      ...(asset.typ === SVG ? { "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'" } : {}),
    },
  });
}
