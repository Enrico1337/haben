import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { darf, siehtSeite, steuerberatungSieht } from "../lib/rollen.ts";

/*
 * Rechte der Rolle Steuerberatung (Roadmap Platz 10, Stufe 1). Diese Tests lesen alle Server Functions und API-Routen aus
 * dem Quelltext: Eine neue Funktion ist ohne Zutun nur für den Inhaber (`authMiddleware`); was die Steuerberatung lesen darf,
 * steht hier in einer Liste, die bei jeder Erweiterung bewusst angepasst wird.
 */

const server = fileURLToPath(new URL(".", import.meta.url));
const routesApi = fileURLToPath(new URL("../routes/api", import.meta.url));

/** Lesende Server Functions, die auch die Steuerberatung aufrufen darf. Nur GET, nur Lesen, keine Geheimnisse. */
const STEUERBERATUNG_LIEST = [
  "bwa.ts:getBwa",
  "bwa.ts:getBwaKonten",
  "bwa.ts:getBwaWarum",
  "bwa.ts:getBwaZeile",
  "documents.ts:getDocumentDetail",
  "documents.ts:getDocuments",
  "documents.ts:getDocumentSettlements",
  "documents.ts:getDocumentTextHits",
  "beleg-standardfilter.ts:getBelegStandardfilter",
  "belegseiten.ts:getBelegFundstellen",
  "belegseiten.ts:getBelegSeiten",
  "belegseiten.ts:getBelegSeitentext",
  "belegseiten.ts:sucheImBeleg",
  "eigene-konten.ts:getOwnAccounts",
  "export.ts:getExportYears",
  "invoices.ts:getInvoiceDetail",
  "invoices.ts:getInvoiceSettlements",
  "invoices.ts:getInvoiceTextHits",
  "invoices.ts:getInvoices",
  "journal.ts:getJournal",
  "kostenstellen.ts:getCostCenters",
  "kostenstellen.ts:getBetriebe",
  "ledger.ts:getKontenblatt",
  "ledger.ts:getSaldenliste",
  "liquiditaet.ts:getLiquiditaet",
  "reports.ts:getReports",
  "reports.ts:getKostenstellenBericht",
  "reports.ts:getSphaerenBericht",
  "reports.ts:getBetriebeBericht",
  "reports.ts:getBetriebeUmsatzsteuer",
  "reports.ts:getBetriebeUstZahlungen",
  "reports.ts:getBetriebeUstStandardzeitraum",
  "reports.ts:getKundenBericht",
  "search.ts:searchCommandPalette",
  "search.ts:getRecentPaletteItems",
  "zugang.ts:getSteuerberatungStart",
];

/** Ohne Anmeldung: Zustand für Anmelde- und Einrichtungsseite, Prüfung eines Einladungslinks oder Links für ein neues Passwort, ob es die OAuth-Zustimmung gibt. Alle lesen nur. */
const OEFFENTLICH = ["oauth.ts:getOAuthAvailable", "setup.ts:getAuthState", "zugang.ts:checkInvitation", "zugang.ts:checkPasswordLink"];

/**
 * API-Routen mit Sitzung, die auch die Steuerberatung abrufen darf (nur GET, Dateien und Exporte). Ihr Handler steht in
 * `lesend` (lese-route.ts): Für die Steuerberatung laufen er und sein Body im Nur-Lesen-Rahmen.
 */
const STEUERBERATUNG_LAEDT = [
  "auswertungen/$jahr.ts",
  "auswertungen/bwa.$format.ts",
  "beleg/$id.ts",
  "belegseite/$id.$nr.ts",
  "datev/$jahr.ts",
  "export/$jahr.ts",
  "jahreserklaerung/arbeitszimmer.$jahr.ts",
  "kennzeichen.ts",
  "konten/$jahr.ts",
  "mahnung/$id.ts",
  "rechnung/$id.$datei.ts",
  "rechnungsanhang/$id.ts",
  "vorschaubild/$art.$id.ts",
];

// Das Webmanifest bleibt auch für bereits installierte Apps unter /manifest.webmanifest erreichbar.
const MANIFEST = "../manifest[.]webmanifest.ts";
const MARKENDATEIEN = ["betreiber.$datei.ts", MANIFEST];

/** Ohne Sitzung: eigene Anmeldung, API-/OAuth-Token (auch als Passwort im Adressbuch), geheimer Link, Healthcheck, signierter eBay-Empfang oder öffentliche Marke. */
const OHNE_SITZUNG = [
  ...MARKENDATEIEN,
  "auth/$.ts",
  "carddav/$.ts",
  "eingang/ebay-kontoloeschung.ts",
  "fristen/kalender.ts",
  "health.ts",
  "mcp.ts",
  "metrics.ts",
  "oauth/register.ts",
  "oauth/token.ts",
  "v1/$.ts",
];

interface ServerFn {
  id: string;
  method: string;
  middleware: string[];
}

function serverFunctions(): ServerFn[] {
  const dir = join(server, "functions");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .flatMap((file) => {
      const code = readFileSync(join(dir, file), "utf8");
      const found = [...code.matchAll(/export const (\w+) = createServerFn\(\{ method: "(\w+)" \}\)([\s\S]*?)\.handler\(/g)].map(([, name, method, chain]) => ({
        id: `${file}:${name}`,
        method: method!,
        middleware: [...(chain!.match(/\.middleware\(\[([^\]]*)\]\)/)?.[1] ?? "").matchAll(/\w+/g)].map(([m]) => m),
      }));
      // Jede Server Function muss erkannt werden, sonst prüfte der Test sie nicht
      expect(found.length, file).toBe(code.match(/createServerFn\(/g)?.length ?? 0);
      return found;
    });
}

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

function apiRoutes(): { id: string; code: string }[] {
  return [...walk(routesApi), join(routesApi, MANIFEST)].map((path) => ({
    id: relative(routesApi, path).replaceAll("\\", "/"),
    code: readFileSync(path, "utf8"),
  }));
}

describe("Rechte der Rollen", () => {
  it("der Inhaber darf alles, die Steuerberatung nur lesen, eine unbekannte Rolle nichts", () => {
    expect(darf("inhaber", "inhaber")).toBe(true);
    expect(darf("inhaber", "lesen")).toBe(true);
    expect(darf("steuerberatung", "lesen")).toBe(true);
    expect(darf("steuerberatung", "inhaber")).toBe(false);
    expect(darf("admin", "lesen")).toBe(false);
    expect(darf("", "lesen")).toBe(false);
  });

  it("die Steuerberatung sieht nur ihre Seiten, keine zum Anlegen oder Einstellen", () => {
    for (const path of [
      "/steuerberatung",
      "/seiten/betreiber-1",
      "/auswertungen",
      "/auswertungen/bwa",
      "/auswertungen/liquiditaet",
      "/buchungen",
      "/konten",
      "/konten/1400",
      "/belege",
      "/rechnungen/",
      "/belege/0b8f6a52-6d3e-4d43-9a43-3b0c5d1e2f10",
    ]) {
      expect(steuerberatungSieht(path), path).toBe(true);
    }
    for (const path of [
      "/",
      "/einstellungen",
      "/buchungen/neu",
      "/rechnungen/neu",
      "/rechnungen/wiederkehrend",
      "/bank",
      "/umsatzsteuer",
      "/lohn",
      "/darlehen",
      "/konten/abc",
      "/seiten/0b8f6a52-6d3e-4d43-9a43-3b0c5d1e2f10",
    ]) {
      expect(steuerberatungSieht(path), path).toBe(false);
    }
  });

  it("ein Link auf eine Seite, die die Rolle nicht öffnen kann, entfällt (Kontakt in „Warum?“ der BWA)", () => {
    const kontakt = "/kontakte/0b8f6a52-6d3e-4d43-9a43-3b0c5d1e2f10";
    expect(siehtSeite("inhaber", kontakt)).toBe(true);
    expect(siehtSeite("steuerberatung", kontakt)).toBe(false);
    expect(siehtSeite("steuerberatung", "/belege/0b8f6a52-6d3e-4d43-9a43-3b0c5d1e2f10")).toBe(true);
  });
});

describe("Server Functions", () => {
  const fns = serverFunctions();

  it("findet alle Server Functions", () => {
    expect(fns.length).toBeGreaterThan(200);
  });

  it("jede Server Function mit Daten prüft Sitzung und Rolle über genau eine Middleware", () => {
    const ohne = fns.filter((fn) => fn.middleware.length === 0).map((fn) => fn.id);
    expect(ohne.sort()).toEqual([...OEFFENTLICH].sort());
    for (const fn of fns.filter((f) => f.middleware.length > 0)) {
      expect(fn.middleware, fn.id).toHaveLength(1);
      expect(["authMiddleware", "readMiddleware"], fn.id).toContain(fn.middleware[0]);
    }
  });

  it("jede schreibende Server Function (POST) ist nur für den Inhaber", () => {
    const post = fns.filter((fn) => fn.method !== "GET");
    expect(post.length).toBeGreaterThan(100);
    for (const fn of post) expect(fn.middleware, fn.id).toEqual(["authMiddleware"]);
  });

  it("die Steuerberatung erreicht nur die geprüften lesenden Funktionen", () => {
    const lesend = fns.filter((fn) => fn.middleware.includes("readMiddleware"));
    expect(lesend.map((fn) => fn.id).sort()).toEqual([...STEUERBERATUNG_LIEST].sort());
    for (const fn of lesend) expect(fn.method, fn.id).toBe("GET");
    for (const id of OEFFENTLICH) expect(fns.find((fn) => fn.id === id)?.method, id).toBe("GET");
  });
});

describe("API-Routen", () => {
  const routes = apiRoutes();

  it("die öffentlichen Markendateien und das Manifest bieten nur GET an", () => {
    for (const id of MARKENDATEIEN) {
      const code = routes.find((route) => route.id === id)?.code ?? "";
      expect(
        [...code.matchAll(/\b([A-Z]+)\s*:/g)].map(([, methode]) => methode),
        id,
      ).toEqual(["GET"]);
    }
  });

  it("keine Route liest die Sitzung an der Rollenprüfung vorbei", () => {
    for (const route of routes) expect(route.code, route.id).not.toMatch(/getSession|auth\(\)\.api/);
  });

  it("jede Route für die Steuerberatung läuft über `lesend`, keine prüft „lesen“ selbst oder setzt den Rahmen selbst", () => {
    for (const route of routes) {
      // Mit requireUser(…, "lesen") oder darf(…, "lesen") liefe der Handler ohne Nur-Lesen-Rahmen
      expect(route.code, route.id).not.toMatch(/requireUser\([^)]*"lesen"\)|darf\([^)]*"lesen"\)|pruefeZugriff|runReadOnly/);
    }
    for (const id of STEUERBERATUNG_LAEDT) {
      const code = routes.find((route) => route.id === id)?.code ?? "";
      expect(code, id).toMatch(/^\s+GET: lesend(?:<[^>]*>)?\(async /m);
    }
  });

  it("jede Route mit Sitzung sagt, welchen Zugriff sie braucht; die Steuerberatung lädt nur die geprüften", () => {
    const mitSitzung = routes.filter((route) => !OHNE_SITZUNG.includes(route.id));
    const lesen: string[] = [];
    for (const route of mitSitzung) {
      const zugriffe = [...route.code.matchAll(/requireUser\(request, "(\w+)"\)|darf\(user\.role, "(\w+)"\)|\blesend(?:<[^>]*>)?\(/g)].map(
        ([, a, b]) => a ?? b ?? "lesen",
      );
      expect(zugriffe.length, route.id).toBeGreaterThan(0);
      if (zugriffe.every((z) => z === "lesen")) lesen.push(route.id);
      else expect(zugriffe, route.id).toEqual(zugriffe.map(() => "inhaber"));
    }
    expect(lesen.sort()).toEqual([...STEUERBERATUNG_LAEDT].sort());
  });

  it("Routen, die die Steuerberatung lädt, antworten nur auf GET", () => {
    for (const id of STEUERBERATUNG_LAEDT) {
      const code = routes.find((route) => route.id === id)?.code ?? "";
      expect(
        [...code.matchAll(/^\s+(\w+): (?:lesend(?:<[^>]*>)?\()?async/gm)].map(([, m]) => m),
        id,
      ).toEqual(["GET"]);
    }
  });
});

describe("Wo Server-Code steht", () => {
  const src = fileURLToPath(new URL("..", import.meta.url));
  const files = walk(src)
    .filter((path) => !/\.test\.tsx?$/.test(path) && !path.endsWith("routeTree.gen.ts"))
    .map((path) => ({ id: relative(src, path).replaceAll("\\", "/"), code: readFileSync(path, "utf8") }));

  // Nur dort lesen die Tests oben jede Server Function und jede Route; anderswo fiele eine ohne Rollenprüfung nicht auf
  it("Server Functions stehen nur direkt in server/functions", () => {
    const elsewhere = files.filter((f) => f.code.includes("createServerFn") && !/^server\/functions\/[^/]+\.ts$/.test(f.id)).map((f) => f.id);
    expect(elsewhere).toEqual([]);
  });

  // Ausnahme: OAuth-Metadaten (RFC 8414, RFC 9728) müssen unter /.well-known liegen; öffentlich, ohne Sitzung und ohne Daten
  it("HTTP-Handler stehen nur in den geprüften Routen oder unter .well-known", () => {
    const geprueft = new Set(apiRoutes().map(({ id }) => relative(src, join(routesApi, id)).replaceAll("\\", "/")));
    const elsewhere = files.filter((f) => /\bhandlers\s*:/.test(f.code) && !geprueft.has(f.id) && !f.id.startsWith("routes/[.]well-known/")).map((f) => f.id);
    expect(elsewhere).toEqual([]);
  });

  it("jeder Handler einer Route mit Sitzung prüft den Zugriff selbst", () => {
    for (const route of apiRoutes().filter((r) => !OHNE_SITZUNG.includes(r.id))) {
      const handlers = route.code.match(/^\s+(GET|POST|PUT|PATCH|DELETE): /gm)?.length ?? 0;
      const checks = route.code.match(/requireUser\(request, "\w+"\)|darf\(user\.role, "\w+"\)|\blesend(?:<[^>]*>)?\(/g)?.length ?? 0;
      expect(checks, route.id).toBe(handlers);
    }
  });
});
