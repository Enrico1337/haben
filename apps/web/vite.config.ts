import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { build, defineConfig, type Plugin } from "vite";
import { redact } from "@tanstack/redact/vite";

// Version der ausgelieferten App, angezeigt unten in der Navigation
const VERSION = (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string }).version;

/**
 * Dateien aus public/, /sw.js und /sevdesk-sicherung.js haben keinen Hash im Namen (Icons, Skripte für die Importe): Nach
 * einem Update fragt der Browser mit dem ETag nach, statt bis zu Stunden eine alte Fassung aus seinem oder dem Cache
 * eines CDN zu nehmen. Je Datei eine Regel, damit sie sich nicht mit `/assets/**` (immutable, von Nitro) oder den
 * Seiten überschneidet; die bekommen ihren Cache-Control in src/start.ts.
 */
const PUBLIC_DIR = fileURLToPath(new URL("public/", import.meta.url));
const publicRouteRules = Object.fromEntries(
  [
    ...readdirSync(PUBLIC_DIR, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => `/${relative(PUBLIC_DIR, join(entry.parentPath, entry.name)).replaceAll("\\", "/")}`),
    "/sw.js",
    "/sevdesk-sicherung.js",
  ].map((pfad) => [pfad, { headers: { "cache-control": "no-cache" } }]),
);

const SW_EINSTIEG = fileURLToPath(new URL("src/share-worker.ts", import.meta.url));
const SEVDESK_EINSTIEG = fileURLToPath(new URL("../../packages/import/src/sevdesk/web-sicherung/skript.ts", import.meta.url));

/** Bündelt einen Einstieg zu einem klassischen Skript (IIFE) unter festem Namen */
async function skriptBauen(einstieg: string, name: string, minify: boolean, banner = ""): Promise<string> {
  const ergebnis = await build({
    configFile: false,
    root: fileURLToPath(new URL(".", import.meta.url)),
    publicDir: false,
    logLevel: "warn",
    build: { write: false, minify, rolldownOptions: { input: einstieg, output: { format: "iife", entryFileNames: name, banner } } },
  });
  const ausgaben = (Array.isArray(ergebnis) ? ergebnis : [ergebnis]) as { output: { type: string; fileName: string; code?: string }[] }[];
  const skript = ausgaben.flatMap((ausgabe) => ausgabe.output).find((datei) => datei.type === "chunk" && datei.fileName === name);
  if (!skript?.code) throw new Error(`${name} nicht gebaut`);
  return skript.code;
}

/**
 * Kopf des Sicherungsskripts für sevDesk; „Skript ansehen“ zeigt ihn zuerst. Das Bündel bleibt unverkleinert, damit es
 * lesbar ist (docs/sevdesk.md, „Ohne REST-API“).
 */
const SEVDESK_KOPF = `/*
 * Sicherung aus sevDesk für den Umzug nach Haben, ohne REST-API (Tarife ohne Buchhaltung Pro).
 *
 * Ausführen: In my.sevdesk.de anmelden, die Entwicklerwerkzeuge öffnen (F12), in der Konsole dieses Skript einfügen und
 * mit Enter starten. Es fragt mit deiner Anmeldung dieselben Adressen ab wie der Abruf mit API-Token und lädt die
 * Antworten als ZIP-Dateien herunter (je höchstens etwa 50 MB), danach je Jahr den DATEV-Export. Lade die ZIP-Teile in
 * Haben unter Einstellungen › Import › sevDesk hoch, die DATEV-Exporte im Schritt „DATEV-Export übernehmen“.
 *
 * Das Skript liest nur. Jede Anfrage prüft pruefeSevdeskAnfrage (unten, aus pruefung.ts), bevor sie hinausgeht: nur GET
 * unter /api/v1; einziger POST ist der DATEV-Exportauftrag mit enshrineDocuments=false (nichts wird festgeschrieben);
 * Pfade mit BookingJob sind gesperrt. Es öffnet keine Seite, auch nicht „Mein Steuerberater“.
 *
 * Läuft die Anmeldung ab (nach etwa einer Stunde), hält es an: Seite neu laden und das Skript erneut einfügen. Es setzt
 * fort, ohne etwas doppelt abzurufen; die Antworten liegen bis dahin im Speicher des Browsers für my.sevdesk.de.
 *
 * Gebündelt aus packages/import/src/sevdesk/web-sicherung/ samt dem sevDesk-Client von Haben (AGPL-3.0).
 */`;

/**
 * Skripte unter festem Namen, ohne Hash: der Service Worker /sw.js (installierte Apps registrieren ihn dort, der Browser
 * erkennt ein Update am geänderten Inhalt) und das Sicherungsskript /sevdesk-sicherung.js, das denselben sevDesk-Client
 * bündelt wie der Abruf mit Token. Im Build liegen sie neben den Dateien aus public/, im Entwicklungsserver werden sie je
 * Abruf gebaut.
 */
function festeSkripte(): Plugin {
  const skripte = [
    { pfad: "/sw.js", bauen: (minify: boolean) => skriptBauen(SW_EINSTIEG, "sw.js", minify) },
    { pfad: "/sevdesk-sicherung.js", bauen: () => skriptBauen(SEVDESK_EINSTIEG, "sevdesk-sicherung.js", false, SEVDESK_KOPF) },
  ];
  return {
    name: "haben:feste-skripte",
    configureServer(server) {
      for (const { pfad, bauen } of skripte)
        server.middlewares.use(pfad, (_req, res, next) => {
          bauen(false).then((code) => {
            res.setHeader("content-type", "text/javascript; charset=utf-8");
            res.setHeader("cache-control", "no-cache");
            res.end(code);
          }, next);
        });
    },
    async generateBundle() {
      if (this.environment.name !== "client") return;
      for (const { pfad, bauen } of skripte) this.emitFile({ type: "asset", fileName: pfad.slice(1), source: await bauen(true) });
    },
  };
}

const NATIVE = ["@myriaddreamin/typst-ts-node-compiler"];

/** Native Typst-Bindung in keiner Umgebung vorbündeln, sondern zur Laufzeit laden. */
function keepNativeExternal(): Plugin {
  return {
    name: "haben:keep-native-external",
    configEnvironment(_name, config) {
      config.optimizeDeps = { ...config.optimizeDeps, exclude: [...(config.optimizeDeps?.exclude ?? []), ...NATIVE, "@haben/dokumente"] };
      config.resolve = { ...config.resolve, external: NATIVE };
    },
  };
}

export default defineConfig(({ command }) => ({
  server: { port: 3000 },
  // Abhängigkeiten des Servers mitbündeln, damit redact() auch deren React-Imports umleitet (README von TanStack Redact).
  // Nur beim Bauen: Der Dev-Server führt mitgebündelte CommonJS-Pakete wie tslib im Modul-Runner nicht aus
  ...(command === "build" ? { ssr: { noExternal: true } } : {}),
  define: { __HABEN_VERSION__: JSON.stringify(VERSION) },
  plugins: [
    keepNativeExternal(),
    festeSkripte(),
    tanstackStart(),
    // die native Bindung löst der Server zur Laufzeit aus apps/web/node_modules auf
    // compressPublicAssets: .br/.gz neben den Assets, auch ohne komprimierenden Proxy davor;
    // preset node-server: Der Server läuft unter Bun über node:http. Nicht das Preset bun (Bun.serve), das Nitro
    // unter Bun sonst selbst wählt: Bun.serve trennt jede Antwort, die länger als idleTimeout (10 s) braucht,
    // und Nitro reicht dafür keine Einstellung durch (e2e/langsame-anfrage.spec.ts)
    nitro({
      preset: "node-server",
      // Nitro ruft die close-Hooks nacheinander in der Reihenfolge der Plugins. belegseiten und datenbank vor setup-code:
      // Die App-Sperre wird erst frei, wenn keine Abfrage der App mehr läuft (plugins/close-order.test.ts)
      plugins: [
        "./src/server/plugins/log.ts",
        "./src/server/plugins/scheduler.ts",
        "./src/server/plugins/belegseiten.ts",
        "./src/server/plugins/datenbank.ts",
        "./src/server/plugins/setup-code.ts",
        "./src/server/plugins/trigger-integrity.ts",
        "./src/server/plugins/layouts.ts",
        "./src/server/plugins/robots.ts",
      ],
      // Vor jeder Route: Anfragen warten, bis die App die Sperre der laufenden App hält (#3433)
      handlers: [{ route: "/**", middleware: true, handler: "./src/server/app-lock-middleware.ts" }],
      compressPublicAssets: { gzip: true, brotli: true },
      routeRules: publicRouteRules,
    }),
    viteReact(),
    // TanStack Redact statt React im Browser und beim SSR: gleiche API, etwa halb so großes Start-Bundle.
    // Rendert synchron, ohne Time-Slicing; Haben nutzt weder useTransition noch useDeferredValue
    redact(),
  ],
}));
