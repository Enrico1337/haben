import { createHash } from "node:crypto";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { zipSync } from "fflate";
import { TEIL_GROESSE } from "../src/lib/teil-upload-transfer.ts";
import { textPdf } from "../src/server/modules/belege/test-text-pdf.ts";
import { testClient } from "../src/server/test-db-client.ts";
import { USER } from "./daten.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import { bestaetigen, durchlaufSeite, einrichten } from "./einrichtung.ts";
import { proxyMitGrenze } from "./proxy-grenze.ts";
import { gehe, warteAufHydrierung } from "./warten.ts";
import { pickOption } from "./pick-option.ts";

/** Umzug aus BuchhaltungsButler mit Testlauf, Import und PDF im Archiv, in eigener, leerer Datenbank (Projekt „bb-import“, e2e/durchlaeufe.ts) */
const BB_HEADERS = [
  "Datum",
  "Buchungstext",
  "Betrag",
  "Währung",
  "Sollkonto",
  "Habenkonto",
  "Steuerschlüssel",
  "Buchungsnummer",
  "Rechnungsnummern",
  "Gegenpartei",
  "Umsatzsteuer",
  "Zugewiesene Beträge",
  "Beleglinks",
  "Festschreibung",
  "Kommentar",
  "Leistungsdatum",
];
const DATEV_HEADERS = [
  "Umsatz (ohne Soll/Haben-Kz)",
  "Soll/Haben-Kennzeichen",
  "WKZ Umsatz",
  "Konto",
  "Gegenkonto (ohne BU-Schlüssel)",
  "BU-Schlüssel",
  "Belegdatum",
  "Belegfeld 1",
  "Buchungstext",
  ...Array.from({ length: 16 }, (_, i) => `Beleginfo - ${i % 2 === 0 ? "Art" : "Inhalt"} ${Math.floor(i / 2) + 1}`),
];

function csv(rows: string[][]): Buffer {
  return Buffer.from(rows.map((row) => row.map((field) => `"${field}"`).join(";")).join("\r\n"));
}

function exportFiles() {
  const meta = Array.from({ length: 30 }, () => "");
  Object.assign(meta, {
    0: "EXTF",
    1: "700",
    2: "21",
    3: "Buchungsstapel",
    4: "12",
    12: "20230101",
    13: "4",
    14: "20230101",
    15: "20231231",
    21: "EUR",
    26: "03",
  });
  const info = [
    "Buchungsnummer",
    "127",
    "URL",
    "https://bb.example/202300327.pdf",
    "Gegenpartei",
    "Muster GmbH",
    "Rechnungsnummer",
    "202300327",
    "Betrag",
    "67,79",
    "Umsatzsteuer",
    "19",
    "Rechnungsdatum",
    "02.01.2023",
  ];
  return [
    {
      name: "EXTF_Buchungsstapel.csv",
      mimeType: "text/csv",
      buffer: csv([meta, DATEV_HEADERS, ["67,79", "H", "EUR", "1203", "4964", "9", "0401", "202300327", "Muster GmbH", ...info]]),
    },
    {
      name: "BB_Buchungsstapel.csv",
      mimeType: "text/csv",
      buffer: csv([
        BB_HEADERS,
        [
          "04.01.2023",
          "Muster GmbH",
          "67,79",
          "EUR",
          "4964",
          "1203",
          "9",
          "127",
          "202300327",
          "Muster GmbH",
          "19",
          "67,79",
          "https://bb.example/202300327.pdf",
          "1",
          "",
          "02.01.2023",
        ],
      ]),
    },
    {
      name: "Belege.zip",
      mimeType: "application/zip",
      buffer: Buffer.from(zipSync({ "Belege/127.pdf": textPdf(["BuchhaltungsButler Testbeleg"]) })),
    },
  ];
}

/** Verbindung zur Datenbank des Durchlaufs, für Prüfungen und Vorbereitung neben der Oberfläche */
const durchlaufDatenbank = () => testClient(databaseUrlFuer("bb-import"), { max: 1, onnotice: () => {} });

// Der Upload hinter dem Proxy meldet sich mit dem Konto aus dem ersten Test an
test.describe.configure({ mode: "serial" });
// Teilen-Ziel und statische Routen brauchen den Service Worker, den playwright.config.ts sonst blockiert
test.use({ serviceWorkers: "allow" });

test("BuchhaltungsButler: Testlauf, Import und PDF im Archiv", async ({ browser }) => {
  const { page, pageErrors } = await durchlaufSeite(browser);
  await einrichten(page);
  await gehe(page, "/einstellungen?bereich=import");
  await pickOption(page.getByRole("combobox", { name: "Bisherige Buchhaltung" }), "BuchhaltungsButler");
  await page.getByRole("link", { name: "Import starten" }).click();
  const card = page.getByRole("region", { name: "BuchhaltungsButler-Exporte prüfen und importieren" });
  await card.getByLabel("BuchhaltungsButler-Exporte").setInputFiles(exportFiles());
  // Dateiauswahl von Haben statt des Dateifelds des Browsers (#927)
  await expect(card.getByText("3 Dateien", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Testlauf starten" }).click();
  await expect(card.getByText(/Testlauf ohne Fehler/)).toBeVisible({ timeout: 30_000 });
  await expect(card.locator(".progress-facts")).toContainText("2023");
  await card.getByRole("button", { name: "Diese Daten importieren" }).click();
  await bestaetigen(page, "Import starten");
  await expect(card.getByText(/Import abgeschlossen: 1 Belege und 1 PDFs aus 1 Buchungen/)).toBeVisible({ timeout: 60_000 });

  await gehe(page, "/archiv");
  await page.getByRole("link", { name: /202300327/ }).click();
  await expect(page.getByRole("heading", { name: "202300327" })).toBeVisible();
  const seitenansicht = page.getByRole("region", { name: "Seitenansicht" });
  const seitenbild = seitenansicht.getByRole("img", { name: "Seite 1" });
  await expect.poll(() => seitenbild.evaluate((bild: HTMLImageElement) => bild.naturalWidth)).toBeGreaterThan(0);
  await expect(seitenansicht.getByText("Testbeleg", { exact: true })).toBeVisible();

  // Eine zweite Datei am selben Beleg: Die angezeigte wählt man mit Optionsfeldern, nicht mit Chips (#2112). Die XML liegt
  // nicht im Speicher, es geht nur um die Wahl
  const sql = durchlaufDatenbank();
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e', true)`;
      await tx`insert into lexoffice_voucher_files (voucher_id, role, filename, mime_type, sha256, size)
        select voucher_id, 'xml', '127.xml', 'application/xml', encode(sha256('e2e-2112'::bytea), 'hex'), 10 from lexoffice_voucher_files where filename = '127.pdf'`;
    });
  } finally {
    await sql.end();
  }
  await page.reload();
  await warteAufHydrierung(page);
  const datei = page.getByRole("group", { name: "Angezeigte Datei" });
  await expect(datei.getByRole("radio", { name: "127.pdf", exact: true })).toBeChecked();
  await datei.getByRole("radio", { name: "E-Rechnung (XML)", exact: true }).check();
  await expect(page.getByTitle("Datei 127.xml")).toBeVisible();
  await expect(seitenansicht).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test("Archiv: 100 MB hinter einem Proxy mit Grenze 100 MB, keine Anfrage über der Teilgröße (#1301)", async ({ browser }, testInfo) => {
  test.setTimeout(180_000);
  const grenze = 100 * 1000 * 1000;
  const { stand, proxy, schliessen } = await proxyMitGrenze(grenze);
  const context = await browser.newContext({ proxy });
  try {
    const page = await context.newPage();
    await gehe(page, "/login");
    await page.getByRole("button", { name: "Passwort verwenden" }).click();
    await page.getByLabel("E-Mail").fill(USER.email);
    await page.getByLabel("Passwort").fill(USER.password);
    await page.getByRole("button", { name: "Mit Passwort anmelden" }).click();
    await page.waitForURL((url) => url.pathname !== "/login");

    // Genau die Höchstgrenze des Archivs (MAX_ARCHIVE_SIZE); in einer Anfrage käme sie samt Formular nicht durch
    const datei = testInfo.outputPath("grosses-archiv.bin");
    const bytes = Buffer.alloc(100 * 1024 * 1024);
    for (let i = 0; i < bytes.length; i += 4096) bytes.writeUInt32LE(i, i);
    writeFileSync(datei, bytes);

    // DOCUMENTS_DIR des Durchlaufs (playwright.config.ts); er bleibt zwischen lokalen Läufen stehen
    const teile = fileURLToPath(new URL("../test-results/e2e-belege-bb-import/teil-uploads", import.meta.url));
    const ablage = () => (existsSync(teile) ? readdirSync(teile) : []);
    const vorher = ablage();
    await gehe(page, "/archiv?ansicht=dateien");
    await page.getByRole("combobox", { name: "Art" }).selectOption("sonstiges");
    await page.getByRole("textbox", { name: "Geschäftsjahr" }).fill("2023");
    await page.getByLabel("Dateien für das Archiv").setInputFiles(datei);
    await page.getByRole("button", { name: "Ins Archiv legen" }).click();
    await expect(page.getByText("grosses-archiv.bin: archiviert.")).toBeVisible({ timeout: 150_000 });

    // Im Archiv liegt die ganze Datei, nicht der Verweis auf den Upload
    const sql = durchlaufDatenbank();
    try {
      expect(await sql`select size, sha256 from archive_files where filename = 'grosses-archiv.bin'`).toEqual([
        { size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") },
      ]);
    } finally {
      await sql.end();
    }

    // Navigation wie aus dem Teilen-Menü der installierten App, ohne JavaScript-Handler der Seite: zusammen über 100 MB
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    await page.evaluate(() => {
      const form = document.createElement("form");
      form.method = "POST";
      form.enctype = "multipart/form-data";
      form.action = "/api/belege/teilen";
      const input = document.createElement("input");
      input.type = "file";
      input.name = "files";
      input.multiple = true;
      const dateien = new DataTransfer();
      for (let i = 0; i < 6; i++) {
        const bild = new Uint8Array(18 * 1024 * 1024);
        bild.set([0xff, 0xd8, 0xff, 0xe0, i]);
        dateien.items.add(new File([bild], `geteilt-${i}.jpg`, { type: "image/jpeg" }));
      }
      input.files = dateien.files;
      form.append(input);
      document.body.append(form);
      form.submit();
    });
    await page.waitForURL(/\/belege(\?.*)?$/);
    const belege = durchlaufDatenbank();
    try {
      const gespeichert = await belege`select filename, size from documents where filename like 'geteilt-%.jpg' order by filename`;
      expect(gespeichert).toEqual(Array.from({ length: 6 }, (_, i) => ({ filename: `geteilt-${i}.jpg`, size: 18 * 1024 * 1024 })));
    } finally {
      await belege.end();
    }
    expect(stand.groesste).toBeGreaterThan(0);
    expect(stand.groesste).toBeLessThanOrEqual(TEIL_GROESSE + 64 * 1024);
    // Nach dem Upload liegt nichts Neues in der Ablage der Teile
    expect(ablage().filter((name) => !vorher.includes(name))).toEqual([]);
  } finally {
    await context.close();
    await schliessen();
  }
});

test("Teilen-Ziel: Formular einer fremden Seite legt über den Service Worker keine Belege an", async ({ browser }) => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await gehe(page, "/login");
    await page.getByRole("button", { name: "Passwort verwenden" }).click();
    await page.getByLabel("E-Mail").fill(USER.email);
    await page.getByLabel("Passwort").fill(USER.password);
    await page.getByRole("button", { name: "Mit Passwort anmelden" }).click();
    await page.waitForURL((url) => url.pathname !== "/login");
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);

    // Eine fremde Seite (anderer Host, also andere Site) schickt beim Laden ein Formular an das Teilen-Ziel
    const ziel = new URL("/api/belege/teilen", page.url()).href;
    const fremd = new URL("/angriff", page.url().replace("localhost", "127.0.0.1")).href;
    await context.route(fremd, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><form method="post" enctype="multipart/form-data" action="${ziel}"><input type="file" name="files"></form>
<script>
const dateien = new DataTransfer();
dateien.items.add(new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], "untergeschoben.jpg", { type: "image/jpeg" }));
document.querySelector("input").files = dateien.files;
document.querySelector("form").submit();
</script>`,
      }),
    );
    await page.goto(fremd);
    // Ohne Service Worker lehnt der Server ab (Sec-Fetch-Site: cross-site); der Worker darf das Formular nicht als eigenes weiterschicken
    await page.waitForURL((url) => url.origin === new URL(ziel).origin);
    const sql = durchlaufDatenbank();
    try {
      expect(await sql`select filename from documents where filename = 'untergeschoben.jpg'`).toEqual([]);
    } finally {
      await sql.end();
    }
    await expect(page.locator("body")).toHaveText("Fremde Herkunft");
  } finally {
    await context.close();
  }
});

test("Service Worker: Seiten gehen an ihm vorbei direkt ins Netz, nur das Teilen-Ziel weckt ihn", async ({ browser }) => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await gehe(page, "/login");
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    await page.reload();
    // Statische Routen (Service Workers, „addRoutes(rules)“); ohne sie liefe jede Navigation durch den fetch-Handler
    const quelle = await page.evaluate(() => {
      const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming & { workerMatchedRouterSource?: string };
      return navigation.workerMatchedRouterSource;
    });
    expect(quelle).toBe("network");
  } finally {
    await context.close();
  }
});
