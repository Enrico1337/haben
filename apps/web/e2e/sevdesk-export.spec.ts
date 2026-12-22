import { expect, test } from "@playwright/test";
import { beleglinkZip20, fileNamesOf, fixture, innerZip, unmaskedStack10, zip } from "../../../packages/import/src/sevdesk/export/testzip.ts";
import { textPdf } from "../src/server/modules/belege/test-text-pdf.ts";
import { databaseUrlFuer, portFuer } from "./durchlaeufe.ts";
import { USER } from "./daten.ts";
import { durchlaufSeite, einrichten, umzugSchritt } from "./einrichtung.ts";
import { gehe } from "./warten.ts";
import { pickOption } from "./pick-option.ts";
import { sevdeskSicherungTeile } from "./sevdesk-sicherung.ts";

/**
 * Umzug aus sevDesk ohne API (#1105): Export-ZIP hochladen, Vorschau, übernehmen, Abgleich je Jahr (#1106), Beleg mit
 * Belegbild im Archiv. Eigene, leere Datenbank (Projekt „sevdesk-export“, e2e/durchlaeufe.ts); die ZIP entsteht aus den Testdaten in
 * packages/import/test-fixtures/sevdesk, Version 1.0, Jahr 2024.
 */
function exportZip(): Buffer {
  const zeitraum = "20240101_20241231";
  const ausgang = fixture("buchhaltung-1.0/document-rechnungsausgang.xml");
  const belege = Object.fromEntries(fileNamesOf(ausgang).map((name) => [name, textPdf([`sevDesk Testbeleg\n${name}`])]));
  return Buffer.from(
    zip({
      [`EXTF_Buchungsstapel_${zeitraum}.csv`]: unmaskedStack10(),
      [`EXTF_GP_Stamm_${zeitraum}.csv`]: fixture("buchhaltung-1.0/extf-gp-stamm.csv"),
      [`DATEV_Rechnungsausgang_${zeitraum}.zip`]: zip({ "document.xml": ausgang, ...belege }),
      [`DATEV_Rechnungseingang_${zeitraum}.zip`]: innerZip(fixture("buchhaltung-1.0/document-rechnungseingang.xml")),
    }),
  );
}

async function vorhandenenApiBelegAnlegen() {
  const lauf = "sevdesk-export";
  const url = databaseUrlFuer(lauf);
  if (!new URL(url).pathname.endsWith("sevdesk_export_e2e")) throw new Error("Eigene E2E-Datenbank fehlt.");
  Object.assign(process.env, {
    DATABASE_URL: url,
    BETTER_AUTH_URL: `http://localhost:${portFuer(lauf)}`,
    BETTER_AUTH_SECRET: "e2e-geheimnis-mindestens-zweiunddreissig-zeichen",
    HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  });
  const { closeDatabase, schema } = await import("../src/server/db/index.ts");
  const { withActor } = await import("../src/server/db/actor.ts");
  const { storeLegacyVoucher } = await import("../src/server/modules/archiv/index.ts");
  try {
    return await withActor("system:sevdesk-export-e2e", async (tx) => {
      const [run] = await tx
        .insert(schema.lexofficeImports)
        .values({
          source: "sevdesk",
          status: "fertig",
          progress: { phase: "fertig", contacts: 0, contactsLinked: 0, listed: 1, imported: 1, skipped: 0, files: 0, failed: [] },
        })
        .returning();
      const row = await storeLegacyVoucher(
        tx,
        {
          source: "sevdesk",
          importId: run!.id,
          lexofficeId: "invoice/1107",
          type: "invoice",
          direction: "einnahme",
          number: "XX-1111111122",
          date: "2026-01-01",
          status: "paid",
          contactName: "Beispielkunde GmbH",
          net: 8403,
          tax: 1597,
          gross: 10000,
          taxes: [],
          categories: [],
          raw: {},
        },
        [],
      );
      return row!.id;
    });
  } finally {
    await closeDatabase();
  }
}

function einBild2026(): Buffer {
  const first = Buffer.from(fixture("buchhaltung-2.0/extf-buchungsstapel-beleglink.csv")).toString("latin1").split("\n").slice(0, 3).join("\n");
  return Buffer.from(
    zip({
      "EXTF_Buchungsstapel_2026.csv": Buffer.from(first, "latin1"),
      "DATEV_Rechnungsausgang_2026.zip": innerZip(fixture("buchhaltung-2.0/document-rechnungsausgang-beleglink.xml")),
    }),
  );
}

test.describe.configure({ mode: "serial" });

test("sevDesk ohne API: Export prüfen, übernehmen und Beleg mit Belegbild im Archiv", async ({ browser }) => {
  const { page, pageErrors } = await durchlaufSeite(browser);
  await einrichten(page);
  await gehe(page, "/einstellungen?bereich=import");
  await pickOption(page.getByRole("combobox", { name: "Bisherige Buchhaltung" }), "sevDesk");
  await page.getByRole("link", { name: "Import starten" }).click();
  // Ohne Token und ohne übernommenen Export fragt der Umzug zuerst; „Nein“ führt über die Sicherung zum DATEV-Export
  await page.getByRole("radio", { name: "Nein", exact: true }).check();
  await expect(page.getByRole("navigation", { name: "Schritte des Umzugs" }).getByRole("button", { name: "Verbindung zu sevDesk" })).toHaveCount(0);
  // Davor die Sicherung aus der Web-Oberfläche: das Skript bündelt den Client und prüft jede Anfrage (#3629)
  await umzugSchritt(page, "Sicherung aus der Web-Oberfläche");
  const sicherung = page.getByRole("region", { name: "Ohne API-Token: Sicherung aus der Web-Oberfläche" });
  await expect(sicherung.getByRole("button", { name: "Skript kopieren" })).toBeVisible();
  await expect(sicherung.getByRole("note")).toContainText("nie Code, den dir jemand schickt");
  const skript = await page.request.get((await sicherung.getByRole("link", { name: "Skript ansehen" }).getAttribute("href"))!);
  expect(skript.status()).toBe(200);
  const code = await skript.text();
  expect(code).toContain("pruefeSevdeskAnfrage");
  expect(code).toContain('enshrineDocuments: "false"');
  await umzugSchritt(page, "DATEV-Export übernehmen");
  const card = page.getByRole("region", { name: "DATEV-Export übernehmen" });

  // Eine fremde ZIP wird mit Grund abgelehnt
  await card
    .getByLabel("Export-ZIP")
    .setInputFiles({ name: "fremd.zip", mimeType: "application/zip", buffer: Buffer.from(zip({ "a.txt": new Uint8Array([1]) })) });
  await card.getByRole("button", { name: "Hochladen und prüfen" }).click();
  await expect(card.getByText(/Buchungsstapel.*fehlt/)).toBeVisible();
  await expect(card.getByRole("button", { name: "Übernehmen", exact: true })).toHaveCount(0);

  const { bytes } = beleglinkZip20();
  await card.getByLabel("Export-ZIP").setInputFiles({ name: "Beleglinks-2026.zip", mimeType: "application/zip", buffer: Buffer.from(bytes) });
  await card.getByRole("button", { name: "Hochladen und prüfen" }).click();
  const facts = card.locator(".progress-facts > div");
  await expect(facts.filter({ has: page.getByText("ohne Belegbild im Export", { exact: true }) }).locator("strong")).toHaveText("1");
  await expect(facts.filter({ has: page.getByText("Datei fehlt im Export", { exact: true }) }).locator("strong")).toHaveText("1");

  await card.getByLabel("Export-ZIP").setInputFiles({
    name: "BITTE-ENTPACKEN_Buchungsstapel_und_Belegbilder_1_1_20240101_bis_20241231.zip",
    mimeType: "application/zip",
    buffer: exportZip(),
  });
  await card.getByRole("button", { name: "Hochladen und prüfen" }).click();
  await expect(card.locator(".progress-facts")).toContainText("2024");
  await expect(card.getByText("ZIP-Datei: wird abgelegt")).toBeVisible();
  await card.getByRole("button", { name: "Übernehmen", exact: true }).click();
  await page.getByRole("dialog", { name: "Export unveränderlich übernehmen?" }).getByRole("button", { name: "Übernehmen", exact: true }).click();
  await expect(card.getByText(/Übernommen am .*: 4 neu, 0 übersprungen, 4 Belegbilder/)).toBeVisible({ timeout: 60_000 });

  // Abgleich je Jahr mit den Belegen aus dem Export (#1106)
  await gehe(page, "/einstellungen?bereich=import");
  await pickOption(page.getByRole("combobox", { name: "Bisherige Buchhaltung" }), "sevDesk");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Abgleich je Jahr");
  const jahr = page.getByRole("region", { name: "Geschäftsjahr 2024" });
  await expect(jahr.getByRole("listitem").filter({ hasText: "Belege aus dem sevDesk-Export übernommen" })).toContainText("4 Belege, 4 mit Datei");
  await expect(jahr.getByRole("listitem").filter({ hasText: "Jeder Beleg hat eine Datei" })).toContainText("alle mit Datei");
  await expect(jahr.getByText("Belege und Rechnungen per API abgerufen")).toHaveCount(0);

  await gehe(page, "/archiv");
  await page.getByRole("link", { name: /XX-1111-11-1111/ }).click();
  await expect(page.getByRole("heading", { name: "XX-1111-11-1111" })).toBeVisible();
  const seitenansicht = page.getByRole("region", { name: "Seitenansicht" });
  const seitenbild = seitenansicht.getByRole("img", { name: "Seite 1" });
  await expect.poll(() => seitenbild.evaluate((bild: HTMLImageElement) => bild.naturalWidth)).toBeGreaterThan(0);
  await expect(seitenansicht.getByText("Testbeleg", { exact: true })).toBeVisible();
  const dateiname = "2024-01-15_Rechnung_XX-1111-11-1111_00000000000000000000000000000000.pdf";
  await expect(seitenansicht.getByText(dateiname, { exact: true })).toBeVisible();
  const download = page.locator(".page-head").getByRole("link", { name: `${dateiname} herunterladen`, exact: true });
  await expect(download).toBeVisible();
  // Auch auf einem schmalen Handy passt der lange Dateiname in den Downloadlink.
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 812 });
  await expect.poll(() => download.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.setViewportSize(desktop);
  const apiBeleg = await vorhandenenApiBelegAnlegen();
  await gehe(page, `/archiv/beleg/${apiBeleg}`);
  await expect(page.getByRole("link", { name: /herunterladen/ })).toHaveCount(0);

  await gehe(page, "/einstellungen?bereich=import");
  await pickOption(page.getByRole("combobox", { name: "Bisherige Buchhaltung" }), "sevDesk");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "DATEV-Export übernehmen");
  await card.getByLabel("Export-ZIP").setInputFiles({ name: "DATEV-Belegbild-2026.zip", mimeType: "application/zip", buffer: einBild2026() });
  await card.getByRole("button", { name: "Hochladen und prüfen" }).click();
  await expect(card.getByText("Ein Belegbild aus dem DATEV-Export wird an einen vorhandenen API-Beleg angehängt.")).toBeVisible();
  await card.getByRole("button", { name: "Übernehmen", exact: true }).click();
  await page.getByRole("dialog", { name: "Export unveränderlich übernehmen?" }).getByRole("button", { name: "Übernehmen", exact: true }).click();
  await expect(card.getByText("Ein Belegbild aus dem DATEV-Export wurde an einen vorhandenen API-Beleg angehängt.")).toBeVisible({ timeout: 60_000 });
  await gehe(page, `/archiv/beleg/${apiBeleg}`);
  await expect(page.getByText("Belegbild aus dem DATEV-Export von sevDesk.", { exact: true })).toBeVisible();
  // Den Download bietet der Seitenkopf; kann die Belegansicht das PDF nicht zeigen, nennt ihre Meldung dieselbe Datei
  const link = page.locator(".page-head").getByRole("link", { name: /herunterladen/ });
  const datei = await page.request.get((await link.getAttribute("href"))!);
  expect(datei.ok()).toBe(true);
  expect((await datei.body()).subarray(0, 5).toString()).toBe("%PDF-");
  expect(pageErrors).toEqual([]);
});

test("sevDesk ohne API: Sicherung aus der Web-Oberfläche in allen Teilen hochladen und übernehmen", async ({ browser }) => {
  const { page, pageErrors } = await durchlaufSeite(browser);
  await gehe(page, "/login");
  if (page.url().includes("/login")) {
    await page.getByRole("button", { name: "Passwort verwenden" }).click();
    await page.getByLabel("E-Mail").fill(USER.email);
    await page.getByLabel("Passwort").fill(USER.password);
    await page.getByRole("button", { name: "Mit Passwort anmelden" }).click();
    await expect(page).not.toHaveURL(/\/login/);
  }
  await gehe(page, "/einstellungen/umzug?quelle=sevdesk&schritt=zugang");
  await page.getByRole("radio", { name: "Nein", exact: true }).check();
  await umzugSchritt(page, "Sicherung aus der Web-Oberfläche");
  const card = page.getByRole("region", { name: "Ohne API-Token: Sicherung aus der Web-Oberfläche" });
  const teile = await sevdeskSicherungTeile();
  expect(teile.length).toBeGreaterThan(1);
  await card.getByLabel("Teile der Sicherung").setInputFiles(teile.map((t) => ({ name: t.name, mimeType: "application/zip", buffer: Buffer.from(t.bytes) })));
  await card.getByRole("button", { name: "Hochladen und übernehmen" }).click();
  await expect(card.getByRole("status")).toContainText(`Alle ${teile.length} Teile sind übernommen`, { timeout: 60_000 });
  await expect(page.getByRole("region", { name: "Stand der Übernahme" })).toContainText("Fertig am");
  expect(pageErrors).toEqual([]);
});
