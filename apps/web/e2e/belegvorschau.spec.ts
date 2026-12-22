import { expect, type Page, test } from "@playwright/test";
import { THEMES } from "../src/lib/theme.ts";
import { textPdf } from "../src/server/modules/belege/test-text-pdf.ts";
import { SESSION } from "./daten.ts";
import { axeVerstoesse, belegMenue, bestaetigen } from "./einrichtung.ts";
import { HANDY, LAPTOP } from "./kopfzeile.ts";
import { bilder, gehe, warteAufHydrierung } from "./warten.ts";

/** Vorschaubild je Zeile in Beleg- und Rechnungsliste und das Fenster dazu (#2253) */

test.use({ storageState: SESSION, viewport: LAPTOP });
test.describe.configure({ mode: "serial" });

const DATEIEN = ["listenfenster-eins.pdf", "listenfenster-zwei.pdf"] as const;
const knopf = (page: Page, datei: string) => page.getByRole("button", { name: `Vorschau von ${datei}, ${datei}` });

/** Löscht den geöffneten Beleg; danach steht die Liste da oder der nächste Beleg zum Prüfen */
async function loeschen(page: Page) {
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  const beleg = page.url();
  await belegMenue(page, "Löschen");
  await bestaetigen(page, "Beleg löschen");
  await page.waitForURL((url) => url.href !== beleg);
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: SESSION });
  await gehe(page, "/belege");
  // Nacheinander, damit die Reihenfolge der Liste feststeht: zuletzt hochgeladen oben
  for (const name of DATEIEN) {
    await page.locator("input[type=file][multiple]").setInputFiles([{ name, mimeType: "application/pdf", buffer: Buffer.from(textPdf([name])) }]);
    await expect(page.getByText(`${name}: abgelegt.`)).toBeVisible();
  }
  await page.close();
});

test.afterAll(async ({ browser }) => {
  // Andere Tests zählen die Belege
  const page = await browser.newPage({ storageState: SESSION });
  for (const name of DATEIEN) {
    await gehe(page, "/belege");
    await page.getByRole("link", { name: new RegExp(name) }).click();
    await loeschen(page);
  }
  await page.close();
});

test("Beide Listen zeigen das geladene Vorschaubild am Laptop und Handy in jeder Farbe hell und dunkel", async ({ page }) => {
  for (const pfad of ["/belege", "/rechnungen"]) {
    await gehe(page, pfad);
    const bild = pfad === "/belege" ? knopf(page, DATEIEN[1]).locator("img") : page.locator('img[src^="/api/vorschaubild/rechnung/"]').first();
    await bild.scrollIntoViewIfNeeded();
    await expect.poll(() => bild.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([113, 160]);
    for (const viewport of [LAPTOP, HANDY]) {
      await page.setViewportSize(viewport);
      for (const { id } of THEMES) {
        for (const mode of ["light", "dark"]) {
          await page.evaluate(({ id, mode }) => Object.assign(document.documentElement.dataset, { theme: id, mode }), { id, mode });
          await expect(bild, `${pfad} ${viewport.width}px ${id} ${mode}`).toBeVisible();
        }
      }
    }
  }
});

test("Belege: erste Seite in der Zeile, Fenster mit nächstem Beleg, Fokus zurück", async ({ page }) => {
  // Parallele Tests laden weitere Belege hoch. Für „Nächster Beleg“ zählen hier nur diese beiden Dateien.
  await gehe(page, "/belege?status=pruefen&suche=listenfenster");
  await expect(page.getByRole("region", { name: "Belegliste" }).locator("a.table-row")).toHaveCount(DATEIEN.length);
  const [alt, neu] = DATEIEN.slice() as [string, string];
  const oeffner = knopf(page, neu);

  await oeffner.click();
  const fenster = page.getByRole("dialog", { name: neu });
  // Der Beleg steht in der Seitenansicht (#2155); „Öffnen“ führt im eigenen Tab zum Original
  await expect(fenster.getByRole("link", { name: "Öffnen" })).toHaveAttribute("target", "_blank");
  await expect(fenster.getByRole("img", { name: "Seite 1" })).toBeVisible();
  await expect(fenster.getByRole("region", { name: "Belegdaten" })).toContainText(neu);
  expect(await axeVerstoesse(page)).toEqual([]);

  await fenster.getByRole("button", { name: "Nächster Beleg" }).click();
  await expect(page.getByRole("dialog", { name: alt }).getByRole("region", { name: "Belegdaten" })).toContainText(alt);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(oeffner).toBeFocused();

  // Der Rest der Zeile öffnet wie bisher den Beleg
  await page.getByRole("link", { name: new RegExp(neu) }).click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
});

test("Belege: „Nächster Beleg“ folgt der Suche und endet beim letzten Treffer", async ({ page }) => {
  const [alt] = DATEIEN;
  await gehe(page, "/belege");
  await page.getByRole("searchbox", { name: "Belege durchsuchen" }).fill(alt);
  await expect(page.getByRole("region", { name: "Belegliste" }).locator("a.table-row")).toHaveCount(1);
  await knopf(page, alt).click();
  await expect(page.getByRole("dialog", { name: alt }).getByRole("button", { name: "Nächster Beleg" })).toBeDisabled();
});

test("Belege: Ein unlesbares PDF zeigt auch nach dem Neuladen das Symbol statt eines kaputten Bildes", async ({ page }) => {
  const name = "vorschau-kaputt.pdf";
  await gehe(page, "/belege");
  await page.locator("input[type=file][multiple]").setInputFiles([{ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 kaputt") }]);
  await expect(page.getByText(`${name}: abgelegt.`)).toBeVisible();
  // Beim neuen Aufruf scheitert das Bild, bevor die Seite hydriert ist
  await page.reload();
  await warteAufHydrierung(page);
  await expect(knopf(page, name).locator("svg")).toBeVisible();
  await expect(knopf(page, name).locator("img")).toHaveCount(0);
  await page.getByRole("link", { name: new RegExp(name) }).click();
  await loeschen(page);
});

test("Belege: Gleich nach Esc wieder geöffnet, bleibt das Fenster offen", async ({ page }) => {
  const [, neu] = DATEIEN;
  await gehe(page, "/belege");
  await knopf(page, neu).click();
  await expect(page.getByRole("dialog", { name: neu })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(knopf(page, neu)).toBeFocused();
  // Der Fokus steht schon wieder auf dem Bild, während das Blatt noch hinausfährt
  await page.keyboard.press("Enter");
  // Erst wenn keine Fahrt mehr läuft, steht fest, ob das Blatt geblieben ist
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  await bilder(page);
  await expect(page.getByRole("dialog", { name: neu })).toBeVisible();
});

test("Belege: Fällt der gezeigte Beleg aus der Liste, kommt das Fenster nicht von selbst zurück", async ({ page }) => {
  const [alt, neu] = DATEIEN;
  await gehe(page, `/belege?suche=${neu}`);
  await page.getByRole("navigation").getByRole("link", { name: "Belege", exact: true }).first().click();
  await knopf(page, alt).click();
  await expect(page.getByRole("dialog", { name: alt })).toBeVisible();

  // Zurück: Die Suche der vorigen Adresse zeigt den Beleg nicht
  await page.goBack();
  await expect(knopf(page, alt)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goForward();
  await expect(knopf(page, alt)).toBeVisible();
  await bilder(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Belege: Vorschaubilder lädt die Liste erst, wenn ihre Zeile in Sicht kommt", async ({ page }) => {
  const [alt, neu] = DATEIEN;
  // Zeilen weit auseinander, wie in einer langen Liste
  await page.addInitScript(() => {
    const abstand = new CSSStyleSheet();
    abstand.replaceSync(".doc-wrap { margin-bottom: 5000px !important; }");
    document.adoptedStyleSheets = [abstand];
  });
  const angefordert: string[] = [];
  page.on("request", (r) => {
    if (/\/api\/(vorschaubild\/beleg|beleg)\//.test(r.url())) angefordert.push(r.url());
  });
  await gehe(page, "/belege");
  await expect(knopf(page, neu)).toBeVisible();
  expect(angefordert).toHaveLength(1);
  await knopf(page, alt).scrollIntoViewIfNeeded();
  await expect.poll(() => angefordert.length).toBe(2);
});

test("Neben dem Vorschaubild bleiben Lieferant und Kunde bei schmaler Arbeitsfläche lesbar", async ({ page }) => {
  const listen = [
    { pfad: "/belege", zelle: "a.table-row.document-cols > :nth-child(2)" },
    { pfad: "/rechnungen", zelle: "a.table-row.invoice-cols > :nth-child(2)" },
  ];
  const schmal: string[] = [];
  // Knapp über der Handyansicht und mit Seitenleiste knapp über dem Tablet (styles.css: 760px, 1024px)
  for (const width of [761, 1100]) {
    await page.setViewportSize({ width, height: 800 });
    for (const { pfad, zelle } of listen) {
      await gehe(page, pfad);
      const breite = await page
        .locator(zelle)
        .first()
        .evaluate((e) => e.getBoundingClientRect().width);
      if (breite < 100) schmal.push(`${pfad} bei ${width}px: ${Math.round(breite)}px`);
    }
  }
  expect(schmal).toEqual([]);
});

test("Rechnungen: Fenster mit Rechnungsdaten, am Handy bedienbar", async ({ page }) => {
  await page.setViewportSize(HANDY);
  await gehe(page, "/rechnungen");
  const liste = page.getByRole("region", { name: "Rechnungsliste" });
  await liste
    .getByRole("button", { name: /^Vorschau von / })
    .first()
    .click();
  await expect(page.getByRole("dialog").getByRole("region", { name: "Rechnungsdaten" })).toContainText("%");
  expect(await axeVerstoesse(page)).toEqual([]);
  await page.getByRole("dialog").getByRole("button", { name: "Schließen" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
