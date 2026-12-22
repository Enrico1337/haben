import { strFromU8, unzipSync } from "fflate";
import { type BrowserContext, expect, type Locator, test, type Page } from "@playwright/test";
import { firmenServer, PRODUKTNAME } from "./firmen-server.ts";
import { ANONYMOUS } from "./daten.ts";
import { ANDERE_FIRMEN, BETREIBER } from "./durchlaeufe.ts";
import { axeVerstoesse, durchlaufSeite, einrichten } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

/**
 * Firma wechseln (#504) in eigener, leerer Datenbank (Projekt „firmen“, e2e/durchlaeufe.ts). Der Server hat
 * HABEN_FIRMEN mit sich selbst als „Studio Nord“ und zwei anderen Instanzen (playwright.config.ts). Der Inhaber
 * klappt in der Navigation die Zeile „Firma wechseln“ auf und wechselt über einen Link; die eigene Firma steht nicht
 * in der Liste, die Steuerberatung hat die Zeile nicht. Der Name unter „Haben“ kommt aus den Firmendaten
 * (firmenname.spec.ts, dort auch: ohne HABEN_FIRMEN keine Zeile), nicht aus HABEN_FIRMEN.
 * Dieser Durchlauf ist auch der einer gehosteten Instanz: Er hat HABEN_BETREIBER_* (#949), Name und Links stehen in
 * Navigation und Anmeldeseite. Ohne die Variablen steht nichts davon da (nav-einfahrbar.spec.ts, anmelden.spec.ts).
 */

test.describe.configure({ mode: "serial" });

const KANZLEI = { name: "Kanzlei Muster", email: "kanzlei@example.com", password: "kanzlei-passwort-e2e" };
const DESKTOP = { width: 1440, height: 900 };

let page: Page;
let kanzlei: Awaited<ReturnType<BrowserContext["storageState"]>>;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
});

test.afterAll(async () => {
  expect(pageErrors).toEqual([]);
  await page.context().close();
});

const FIRMA = "Mustermann IT · Max Mustermann";
const [SUED, LANG] = ANDERE_FIRMEN as [(typeof ANDERE_FIRMEN)[number], (typeof ANDERE_FIRMEN)[number]];

const nav = (seite = page) => seite.getByRole("navigation", { name: "Hauptnavigation" });
const knopf = (seite = page) => nav(seite).getByRole("button", { name: "Firma wechseln" });
const auswahl = (seite = page) => nav(seite).getByRole("group", { name: "Firma wechseln" });

test("Inhaber klappt die Zeile auf und sieht nur die anderen Firmen", async () => {
  await einrichten(page);
  await gehe(page, "/");
  await expect(nav().getByRole("link", { name: `Haben ${FIRMA}` })).toBeVisible();
  await expect(knopf()).toHaveAttribute("aria-expanded", "false");
  await expect(auswahl()).toHaveCount(0);
  // Das Gebäude steht vor dem Text, der Text bündig mit „Übersicht“ und den Menüpunkten (#1006)
  const links = (ort: ReturnType<typeof nav>) => ort.evaluate((el) => Math.round(el.getBoundingClientRect().left));
  expect(await links(knopf().locator(".firma-wechsler-text"))).toBe(await links(nav().getByRole("link", { name: "Übersicht" }).locator(".nav-collapse-label")));
  // Die Schnellsuche liegt vor dem rollenden Menü, „Firma wechseln“ ist dessen erster Tab-Stopp.
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  await expect(nav().getByRole("button", { name: "Suche", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(knopf()).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(knopf()).toHaveAttribute("aria-expanded", "true");
  // Beim Aufklappen dreht sich nur der Pfeil, nicht das Gebäude davor
  await expect(knopf().locator("svg").first()).toHaveCSS("transform", "none");
  await expect(knopf().locator("svg").last()).not.toHaveCSS("transform", "none");
  expect(await auswahl().getAttribute("id")).toBe(await knopf().getAttribute("aria-controls"));
  await expect(auswahl().getByRole("link")).toHaveText([SUED.name, LANG.name]);
  await expect(auswahl().getByRole("link", { name: SUED.name })).toHaveAttribute("href", SUED.url);
  await expect(auswahl().getByRole("link", { name: SUED.name })).not.toHaveAttribute("target");
  // Die eigene Firma steht schon unter „Haben“: weder ihr Name aus HABEN_FIRMEN noch der aus den Firmendaten in der Liste
  await expect(nav().getByText("Studio Nord")).toHaveCount(0);
  await expect(auswahl().getByText(FIRMA)).toHaveCount(0);
  // Bei wenigen Firmen kein Suchfeld, der Fokus steht auf der ersten Firma
  await expect(auswahl().getByRole("searchbox")).toHaveCount(0);
  await expect(auswahl().getByRole("link", { name: SUED.name })).toBeFocused();
});

test("geöffnet ohne Verstöße gegen WCAG, hell und dunkel", async () => {
  for (const modus of ["hell", "dunkel"]) {
    await page.evaluate((m) => localStorage.setItem("haben-modus", m), modus);
    await gehe(page, "/");
    await knopf().click();
    await expect(auswahl().getByRole("link")).toHaveCount(2);
    expect(await axeVerstoesse(page), modus).toEqual([]);
  }
  await page.evaluate(() => localStorage.removeItem("haben-modus"));
});

test("schließt mit Klick, Escape, Tab aus der Liste und Klick daneben", async () => {
  await gehe(page, "/");
  await knopf().click();
  await expect(auswahl()).toBeVisible();
  await knopf().click();
  await expect(auswahl()).toHaveCount(0);
  await expect(knopf()).toHaveAttribute("aria-expanded", "false");

  await knopf().click();
  await page.keyboard.press("Escape");
  await expect(auswahl()).toHaveCount(0);
  await expect(knopf()).toBeFocused();

  // Zurück auf die Zeile bleibt die Liste offen, hinter der letzten Firma schließt sie
  await page.keyboard.press("Enter");
  await expect(auswahl().getByRole("link", { name: SUED.name })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(knopf()).toBeFocused();
  await expect(auswahl()).toBeVisible();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  await expect(nav().getByRole("link", { name: "Übersicht" })).toBeFocused();
  await expect(auswahl()).toHaveCount(0);

  await knopf().click();
  await page.getByRole("heading", { level: 1 }).click();
  await expect(auswahl()).toHaveCount(0);
});

// Review: Die Liste klappt im Fluss auf und schiebt die Menüpunkte nach unten. Schließt sie schon beim Drücken der
// Maustaste, rutschen die Menüpunkte unter dem Zeiger weg, bevor die Taste losgelassen ist, und der Klick geht verloren
test("ein Klick auf einen Menüpunkt unter der offenen Liste führt dorthin und schließt sie", async ({ browser }) => {
  await gehe(page, "/");
  await expect(page).toHaveTitle("Übersicht · Haben");
  await knopf().click();
  await expect(auswahl()).toBeVisible();
  await nav().getByRole("link", { name: "Belege", exact: true }).click();
  await expect(page).toHaveURL(/\/belege\?status=(pruefen|alle)$/);
  await expect(page).toHaveTitle("Belege · Haben");
  await expect(auswahl()).toHaveCount(0);

  // Am Handy im Menü ebenso, mit dem Finger
  const context = await browser.newContext({ storageState: await page.context().storageState(), viewport: { width: 375, height: 812 }, hasTouch: true });
  const handy = await context.newPage();
  await gehe(handy, "/");
  await nav(handy).getByRole("button", { name: "Menü" }).tap();
  await knopf(handy).tap();
  await expect(auswahl(handy)).toBeVisible();
  await nav(handy).getByRole("link", { name: "Belege", exact: true }).tap();
  await expect(handy).toHaveURL(/\/belege(\?.*)?$/);
  await context.close();
});

test("ein Klick auf eine Firma führt im selben Tab zu ihrer Adresse", async () => {
  // Die andere Instanz gibt es im Test nicht
  await page.route(`${SUED.url}/**`, (route) => route.fulfill({ contentType: "text/html", body: "<title>Werkstatt Süd</title>" }));
  await gehe(page, "/");
  await knopf().click();
  await auswahl().getByRole("link", { name: SUED.name }).click();
  await expect(page).toHaveURL(`${SUED.url}/`);
  expect(page.context().pages()).toHaveLength(1);
  await page.unroute(`${SUED.url}/**`);
});

// HABEN_FIRMEN erlaubt Namen bis 60 Zeichen; ein langes zusammengesetztes Wort darf die Navigation nicht sprengen
test("ein langer Firmenname bricht um, ohne waagrechtes Scrollen", async () => {
  for (const viewport of [DESKTOP, { width: 320, height: 720 }]) {
    await page.setViewportSize(viewport);
    await gehe(page, "/");
    if (viewport.width < 861) await nav().getByRole("button", { name: "Menü" }).click();
    await knopf().click();
    await expect(auswahl().getByRole("link", { name: LANG.name })).toBeVisible();
    const ueberlauf = await auswahl()
      .getByRole("link", { name: LANG.name })
      .evaluate((link) => {
        const navigation = document.querySelector<HTMLElement>("nav.nav")!;
        const liste = link.closest("ul")!;
        return {
          seite: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          nav: navigation.scrollWidth - navigation.clientWidth,
          liste: liste.scrollWidth - liste.clientWidth,
          link: link.scrollWidth - link.clientWidth,
        };
      });
    expect(ueberlauf, `${viewport.width}px`).toEqual({ seite: 0, nav: 0, liste: 0, link: 0 });
  }
  await page.setViewportSize(DESKTOP);
});

test("am Handy im Menü: Escape schließt erst die Liste, dann das Menü", async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gehe(page, "/");
  await expect(nav().getByText(FIRMA)).toBeVisible();
  const menue = nav().getByRole("button", { name: "Menü" });
  await expect(knopf()).toBeHidden();
  await menue.click();
  await knopf().click();
  const link = auswahl().getByRole("link", { name: SUED.name });
  await expect(link).toBeVisible();
  // Tippflächen von 44px wie die übrigen Zeilen des Menüs
  for (const zeile of [knopf(), link]) expect((await zeile.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await axeVerstoesse(page)).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  await page.keyboard.press("Escape");
  await expect(auswahl()).toHaveCount(0);
  await expect(menue).toHaveAttribute("aria-expanded", "true");
  await expect(knopf()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menue).toHaveAttribute("aria-expanded", "false");
  await expect(menue).toBeFocused();
  await page.setViewportSize(DESKTOP);
});

test("Steuerberatung sieht den Namen der Firma, aber keine Zeile zum Wechseln", async ({ browser }) => {
  await gehe(page, "/einstellungen?bereich=sicherheit");
  await page.getByLabel("Bezeichnung").fill(KANZLEI.name);
  await page.getByRole("button", { name: "Einladungslink erzeugen" }).click();
  const feld = page.getByRole("textbox", { name: /Einladungslink für/ });
  await expect(feld).toHaveValue(/\/einladung\//);
  const url = await feld.inputValue();

  const context = await browser.newContext(ANONYMOUS);
  const stb = await context.newPage();
  await gehe(stb, url);
  await stb.getByLabel("Name").fill(KANZLEI.name);
  await stb.getByLabel("E-Mail").fill(KANZLEI.email);
  await stb.getByLabel("Passwort").fill(KANZLEI.password);
  await stb.getByRole("button", { name: "Zugang anlegen" }).click();
  await stb.getByRole("link", { name: "Später" }).click();
  await stb.waitForURL(/\/steuerberatung$/);
  await expect(nav(stb).getByText(FIRMA)).toBeVisible();
  await expect(knopf(stb)).toHaveCount(0);
  await expect(stb.getByText("Firma wechseln")).toHaveCount(0);
  await expect(stb.getByText(SUED.name)).toHaveCount(0);
  kanzlei = await context.storageState();
  await context.close();
});

// Review Runde 2: Der Seitenkopf klebt am Handy bei --nav-height (60px) unter der Navigation; mit dem Firmennamen unter
// „Haben“ darf die Leiste nicht höher werden, sonst verdeckt sie beim Scrollen den Kopf. Auch ein langer Name auf 320px
test("am Handy bleibt die Leiste mit dem Firmennamen so hoch wie --nav-height", async () => {
  const hoehen: Record<string, number> = {};
  let variable = 0;
  for (const [breite, name] of [
    [375, FIRMA],
    [320, "Garten- und Landschaftsbau Müller und Söhne GmbH & Co. KG"],
  ] as const) {
    await page.setViewportSize({ width: breite, height: 812 });
    await gehe(page, "/");
    await nav()
      .locator(".brand-firma")
      .evaluate((el, text) => {
        el.textContent = text;
      }, name);
    const gemessen = await page.evaluate(() => ({
      leiste: Math.round(document.querySelector<HTMLElement>("nav.nav")!.getBoundingClientRect().height),
      variable: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-height")),
    }));
    hoehen[`${breite}px`] = gemessen.leiste;
    variable = gemessen.variable;
  }
  await page.setViewportSize(DESKTOP);
  expect(variable).toBe(60);
  expect(hoehen).toEqual({ "375px": 60, "320px": 60 });
});

// Betreiber-Angaben (#949): „Betrieben von …“ und die drei Links, Quellcode (AGPL) bleibt daneben
const BETREIBER_LINKS = [
  ["Support", BETREIBER.support],
  ["Impressum", BETREIBER.impressum],
  ["Datenschutz", BETREIBER.datenschutz],
] as const;

async function betreiberPruefen(ort: Locator): Promise<void> {
  // Navigation und Leiste stehen beide im DOM (NavVarianten), sichtbar ist nur eine
  await expect(ort.getByText(`Betrieben von ${BETREIBER.name}`).locator("visible=true")).toHaveCount(1);
  for (const [text, url] of BETREIBER_LINKS) {
    // Der Hinweis für Screenreader gehört zum Namen des Links, wie bei „Dokumentation“ und den eigenen Seiten
    const link = ort.getByRole("link", { name: `${text} (öffnet in neuem Tab)` });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", url);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /(?=.*\bnoopener\b)(?=.*\bnoreferrer\b)/);
  }
}

const quellcodeBleibt = (ort: Locator) =>
  expect(ort.getByRole("link", { name: "Quellcode (AGPL)" })).toHaveAttribute("href", "https://github.com/Speicherstadt/haben");

// axe hell und dunkel auf derselben Seite mit den Angaben prüft „geöffnet ohne Verstöße gegen WCAG“
test("Betreiber: Name und Links stehen unten in der Navigation, Quellcode (AGPL) bleibt", async () => {
  await gehe(page, "/");
  await betreiberPruefen(nav());
  await quellcodeBleibt(nav());
});

test("Betreiber: in der eingeklappten Leiste stehen sie im Menü „Konto & Darstellung“ und laufen nicht über", async () => {
  await gehe(page, "/");
  await nav().getByRole("button", { name: "Seitenleiste einklappen" }).click();
  const konto = nav().getByRole("button", { name: /Konto & Darstellung/ });
  await konto.click();
  await betreiberPruefen(nav());
  await quellcodeBleibt(nav());
  const flyout = nav().locator(".nav-flyout:not([hidden])");
  const [flaeche, fenster] = await Promise.all([flyout.boundingBox(), page.viewportSize()]);
  expect(flaeche!.y).toBeGreaterThanOrEqual(0);
  expect(flaeche!.y + flaeche!.height).toBeLessThanOrEqual(fenster!.height);
  expect(await flyout.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape");
  await nav().getByRole("button", { name: "Seitenleiste ausklappen" }).click();
});

// axe und waagrechtes Scrollen am Handy mit offenem Menü prüft „am Handy im Menü: Escape schließt erst die Liste, dann das Menü“
test("Betreiber: am Handy im Menü mit Tippflächen von 44px", async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gehe(page, "/");
  await nav().getByRole("button", { name: "Menü" }).click();
  await betreiberPruefen(nav());
  await quellcodeBleibt(nav());
  for (const [text] of BETREIBER_LINKS) {
    const link = nav().getByRole("link", { name: new RegExp(`^${text}`) });
    await link.scrollIntoViewIfNeeded();
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await nav().getByRole("button", { name: "Menü" }).click();
  await page.setViewportSize(DESKTOP);
});

test("Betreiber: die Anmeldeseite zeigt Name und Links, hell und dunkel, am Handy ohne waagrechtes Scrollen", async ({ browser }) => {
  const context = await browser.newContext({ ...ANONYMOUS, viewport: DESKTOP });
  const login = await context.newPage();
  try {
    for (const [modus, viewport] of [
      ["hell", DESKTOP],
      ["dunkel", DESKTOP],
      ["dunkel", { width: 375, height: 812 }],
    ] as const) {
      await login.setViewportSize(viewport);
      await login.addInitScript((m) => localStorage.setItem("haben-modus", m), modus);
      await gehe(login, "/login");
      await betreiberPruefen(login.getByRole("main"));
      // Sichtbar bleiben auch hier nur die Angaben aus den Variablen; der Quellcode-Link steht auf der Anmeldeseite nicht (eigene Entscheidung)
      await expect(login.getByRole("link", { name: "Quellcode (AGPL)" })).toHaveCount(0);
      expect(await axeVerstoesse(login), `${modus} ${viewport.width}`).toEqual([]);
      expect(await login.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    }
  } finally {
    await context.close();
  }
});

/*
 * Ab 20 anderen Firmen hat die Liste ein Suchfeld. HABEN_FIRMEN liest der Server beim Start, deshalb ein zweiter auf
 * derselben Datenbank mit 20 anderen Firmen; die Sitzung des Inhabers gilt auch dort (gleiches Geheimnis, Cookies
 * hängen nicht am Port). Wie beenden.spec.ts nur gegen den gebauten Server (E2E_SERVER_COMMAND).
 */
test.describe("mit 20 anderen Firmen", () => {
  const adresse = firmenServer();

  test("zeigt die Marke der Instanz schon bei der Anmeldung und behält sie beim Seitenwechsel", async ({ browser }) => {
    const anonym = await browser.newContext(ANONYMOUS);
    try {
      const login = await anonym.newPage();
      const antwort = await login.goto(`${adresse}/login`);
      const html = await antwort!.text();
      expect(html).toContain(`<title>Anmelden · ${PRODUKTNAME}</title>`);
      expect(html).not.toMatch(/(?:portal|hilfe|archiv)[.]example/);
      await expect(login).toHaveTitle(`Anmelden · ${PRODUKTNAME}`);
      await expect(login.locator(".brand img:visible")).toHaveAttribute("src", /logo-on-light.svg\?v=/);
      await login.emulateMedia({ colorScheme: "dark" });
      await expect(login.locator(".brand img:visible")).toHaveAttribute("src", /logo-on-dark.svg\?v=/);
      await expect(login.locator('link[rel="icon"]')).toHaveAttribute("href", /symbol.svg\?v=/);
      const manifest = await anonym.request.get(`${adresse}/manifest.webmanifest`);
      expect(await manifest.json()).toMatchObject({ short_name: PRODUKTNAME });
      expect(await manifest.text()).not.toMatch(/(?:portal|hilfe|archiv)[.]example/);
      expect((await anonym.request.get(`${adresse}/api/betreiber/betreiber.toml`)).status()).toBe(404);
    } finally {
      await anonym.close();
    }
    await gehe(page, `${adresse}/`);
    await expect(nav().locator(".nav-schriftzug")).toHaveAttribute("src", /logo-on-dark.svg\?v=/);
    await expect(nav().locator(".brand-firma")).toHaveText(FIRMA);
    await nav().getByRole("link", { name: "Belege", exact: true }).click();
    await expect(page).toHaveTitle(`Belege · ${PRODUKTNAME}`);
    await nav().getByRole("button", { name: "Seitenleiste einklappen" }).click();
    await expect(nav().locator(".produkt-symbol")).toBeVisible();
    await nav().locator(".brand").hover();
    const hinweis = nav().locator(".brand-text");
    await expect(hinweis).toHaveCSS("position", "fixed");
    expect(await hinweis.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await hinweis.locator(".produktname").evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
    await nav().getByRole("button", { name: "Seitenleiste ausklappen" }).click();
    for (const width of [375, 390, 860]) {
      await page.setViewportSize({ width, height: 812 });
      await expect(nav().locator(".produkt-symbol")).toBeVisible();
      await expect(nav().locator(".nav-schriftzug")).toBeVisible();
      await expect(nav().locator(".produktname")).toBeHidden();
      await expect(nav().locator(".brand")).toHaveAccessibleName(`${PRODUKTNAME} ${FIRMA}`);
      expect(
        await nav()
          .locator(".brand")
          .evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
    await page.setViewportSize(DESKTOP);
  });

  test("setzt die Darstellung schon vor der Hydrierung am Handy und lässt den Modus wählbar", async ({ browser }) => {
    const anonym = await browser.newContext({ ...ANONYMOUS, viewport: { width: 375, height: 812 } });
    try {
      const login = await anonym.newPage();
      await login.route("**/*.js", (route) => route.abort());
      for (const colorScheme of ["light", "dark"] as const) {
        await login.emulateMedia({ colorScheme });
        await login.goto(`${adresse}/login`);
        await expect(login.locator("html")).toHaveAttribute("data-theme", "graphit");
        await expect(login.locator("html")).toHaveAttribute("data-mode", colorScheme);
        const farben = await login.evaluate(() => {
          const stil = getComputedStyle(document.documentElement);
          return ["--link", "--accent", "--accent-fg"].map((name) => stil.getPropertyValue(name).trim());
        });
        expect(farben).toEqual(colorScheme === "light" ? ["#006666", "#0b6e99", "#ffffff"] : ["#80eeee", "#5cc8f2", "#0c0d10"]);
      }
    } finally {
      await anonym.close();
    }

    await gehe(page, `${adresse}/`);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#14324a");
    const feld = nav().getByRole("combobox", { name: "Darstellung" });
    // Auch beim Öffnen per Taste muss der Modus aktiv sein, wenn die Farbspalte fehlt.
    await feld.press("End");
    const modus = page.getByRole("listbox", { name: "Modus" });
    await expect(feld).toHaveAttribute("aria-controls", (await modus.getAttribute("id"))!);
    await expect(modus.getByRole("option", { name: "Dunkel" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");
    await feld.press("Escape");
    await expect(feld).toHaveText("System");
    await feld.click();
    await expect(page.getByRole("listbox", { name: "Farbe" })).toHaveCount(0);
    await feld.press("ArrowLeft");
    await page.getByRole("option", { name: "Dunkel" }).click();
    await feld.press("Escape");
    await page.reload();
    await expect(feld).toHaveText("Dunkel");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "graphit");
    await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");
    expect(await axeVerstoesse(page)).toEqual([]);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("button", { name: "Menü" }).click();
    await feld.click();
    const blatt = page.getByRole("dialog", { name: "Darstellung wählen" });
    await expect(blatt.getByRole("radio")).toHaveCount(3);
    await blatt.getByText("System", { exact: true }).click();
    await blatt.getByRole("button", { name: "Fertig" }).click();
    await expect(feld).toHaveText("System");
    await page.setViewportSize(DESKTOP);
  });

  test("Links des Betreibers stehen vor den eigenen Seiten und sind in den Einstellungen gesperrt (#3242)", async () => {
    await gehe(page, `${adresse}/einstellungen?bereich=seiten`);
    await expect(page.getByText("Vom Betreiber vorgegeben")).toHaveCount(3);
    const zeile = page.locator(".history-row").filter({ hasText: "Hilfeseite" });
    await expect(zeile.getByRole("button")).toHaveCount(0);
    await expect(nav().getByRole("link", { name: /Zum Kundenportal|Übersicht/ })).toHaveText(["Zum Kundenportal", "Übersicht"]);
    await expect(nav().getByRole("link", { name: "Hilfeseite" })).toHaveAttribute("target", "_blank");
    const form = page.getByRole("form", { name: "Neue eigene Seite" });
    await form.getByLabel("Name im Menü").fill("Ablage");
    await form.getByLabel("Adresse").fill("https://ablage.example/");
    await form.getByLabel("Öffnen").click();
    await page.getByRole("option", { name: "Im selben Tab" }).click();
    await form.getByRole("button", { name: "Seite hinzufügen" }).click();
    await expect(nav().getByRole("link", { name: /Hilfeseite|Archiv der Kanzlei|Ablage/ })).toHaveText([
      "Hilfeseite (öffnet in neuem Tab)",
      "Archiv der Kanzlei",
      "Ablage",
    ]);
  });

  test("Link mit mode trägt die aktuelle Wahl, auch nach einem Wechsel; ohne mode bleibt die Adresse (#3394)", async () => {
    const fehler: string[] = [];
    const melden = (meldung: { type(): string; text(): string }) => meldung.type() === "error" && fehler.push(meldung.text());
    page.on("console", melden);
    try {
      // Das Server-HTML kennt die Wahl nicht und trägt die nackte Adresse
      const html = await (await page.request.get(`${adresse}/`)).text();
      expect(html).toContain('href="https://portal.example/"');
      // Kein Link nach außen trägt im Server-HTML einen Modus; „modus“ allein steht auch im Skript im <head>
      expect(html).not.toMatch(/href="https:\/\/[^"]*[?&]modus=/);

      await gehe(page, `${adresse}/`);
      const portal = nav().getByRole("link", { name: "Zum Kundenportal" });
      // Der Test davor stellt die Darstellung zurück auf „System“
      await expect(portal).toHaveAttribute("href", "https://portal.example/?modus=system");
      await expect(nav().getByRole("link", { name: "Hilfeseite" })).toHaveAttribute("href", "https://hilfe.example/");
      await expect(nav().getByRole("link", { name: "Archiv der Kanzlei" })).not.toHaveAttribute("href", /modus=/);

      const feld = nav().getByRole("combobox", { name: "Darstellung" });
      await feld.click();
      await feld.press("ArrowLeft");
      await page.getByRole("option", { name: "Dunkel" }).click();
      await feld.press("Escape");
      await expect(portal).toHaveAttribute("href", "https://portal.example/?modus=dunkel");

      await page.route("https://portal.example/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Kundenportal</h1>" }));
      await nav().getByRole("button", { name: "Suche", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Befehlspalette" });
      await dialog.getByRole("combobox").fill("Zum Kundenportal");
      await dialog.getByRole("option", { name: /Zum Kundenportal/ }).click();
      await expect(page).toHaveURL("https://portal.example/?modus=dunkel");
      expect(fehler.filter((text) => /hydrat|#418|#423|#425/i.test(text))).toEqual([]);
    } finally {
      page.off("console", melden);
      await page.unroute("https://portal.example/**");
      // Zurück auf „System“ für die folgenden Tests
      await gehe(page, `${adresse}/`);
      await page.evaluate(() => localStorage.setItem("haben-modus", "system"));
    }
  });

  test("Betreiberlinks für denselben oder einen neuen Tab haben beim direkten Aufruf keine Rahmenseite (#3242)", async () => {
    for (const id of ["betreiber-1", "betreiber-2"]) {
      const antwort = await page.request.get(`${adresse}/seiten/${id}`);
      expect(antwort.status(), id).toBe(404);
    }
  });

  test("beim Instanzwechsel geht nur die eigene Seite mit (#3242)", async () => {
    const antwort = await page.request.get(`${adresse}/api/einstellungen/export`);
    expect(antwort.ok()).toBe(true);
    const zip = unzipSync(new Uint8Array(await antwort.body()));
    const einstellungen = JSON.parse(strFromU8(zip["einstellungen.json"]!));
    expect(einstellungen.customPages).toEqual([{ name: "Ablage", url: "https://ablage.example/", position: "after", openMode: "same_tab" }]);
    expect(JSON.stringify(einstellungen)).not.toContain("archiv.example");
  });

  test("auch die Steuerberatung findet Betreiberlinks und öffnet den Rahmen, eigene Seiten bleiben privat (#3242)", async ({ browser }) => {
    const stb = await browser.newPage({ storageState: kanzlei });
    try {
      await stb.route("https://archiv.example/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Archiv</h1>" }));
      await gehe(stb, `${adresse}/steuerberatung`);
      // mode = true (#3394): Auch die Steuerberatung gibt einen gültigen Modus mit; welcher, hängt von ihrem Browser ab
      await expect(nav(stb).getByRole("link", { name: "Zum Kundenportal" })).toHaveAttribute(
        "href",
        /^https:\/\/portal\.example\/\?modus=(system|hell|dunkel)$/,
      );
      // Ein Rücklink auf die Startseite landet mit dem Modus auf der Seite der Steuerberatung (#3394)
      const weiter = await stb.request.get(`${adresse}/?modus=dunkel`, { maxRedirects: 0 });
      expect(weiter.headers().location).toMatch(/\/steuerberatung\?modus=dunkel$/);
      await expect(nav(stb).getByRole("link", { name: "Ablage" })).toHaveCount(0);
      await nav(stb).getByRole("button", { name: "Suche", exact: true }).click();
      const dialog = stb.getByRole("dialog", { name: "Befehlspalette" });
      await dialog.getByRole("combobox").fill("Archiv der Kanzlei");
      await dialog.getByRole("option", { name: /Archiv der Kanzlei/ }).click();
      const rahmen = stb.locator('iframe[src="https://archiv.example/"]');
      await expect(rahmen).toHaveAttribute("referrerpolicy", "no-referrer");
      await expect(rahmen).toHaveAttribute("sandbox", /allow-scripts/);
      await expect(rahmen).not.toHaveAttribute("sandbox", /allow-top-navigation/);
      await expect(stb.getByRole("link", { name: "Eigene Seiten" })).toHaveCount(0);
    } finally {
      await stb.close();
    }
  });

  test("grenzt die Liste über das Suchfeld ein", async () => {
    await gehe(page, `${adresse}/`);
    await knopf().click();
    const suche = auswahl().getByRole("searchbox", { name: "Firma suchen" });
    await expect(suche).toBeFocused();
    await expect(auswahl().getByRole("link")).toHaveCount(20);
    expect(await axeVerstoesse(page)).toEqual([]);

    await page.keyboard.type("WERK");
    await expect(auswahl().getByRole("link")).toHaveText([SUED.name]);
    await suche.fill("Filiale 1");
    // Filiale 1 und 10 bis 19
    await expect(auswahl().getByRole("link")).toHaveCount(11);
    await suche.fill("gibt es nicht");
    await expect(auswahl().getByRole("link")).toHaveCount(0);
    await expect(auswahl().getByRole("status")).toHaveText("Keine Firma gefunden.");

    // Escape schließt die Liste, beim nächsten Öffnen ist die Suche leer
    await page.keyboard.press("Escape");
    await expect(knopf()).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(suche).toHaveValue("");
    await expect(auswahl().getByRole("link")).toHaveCount(20);
    // Die Liste rollt in sich, die Navigation wird nicht breiter
    const gemessen = await auswahl()
      .getByRole("list")
      .evaluate((liste) => ({ rollt: liste.scrollHeight > liste.clientHeight, breiter: liste.scrollWidth - liste.clientWidth }));
    expect(gemessen).toEqual({ rollt: true, breiter: 0 });
  });

  test("begrenzt im eingeklappten Flyout die Liste auf sechseinhalb Zeilen und leert die Suche beim Wiederöffnen", async () => {
    await gehe(page, `${adresse}/`);
    await nav().getByRole("button", { name: "Seitenleiste einklappen" }).click();
    await knopf().click();

    const gruppe = auswahl();
    const suche = gruppe.getByRole("searchbox", { name: "Firma suchen" });
    await expect(suche).toBeFocused();
    await expect(gruppe.getByRole("link")).toHaveCount(20);
    // Eingeklappt ist der Firmenname unter „Haben“ verborgen; der Kopf des Flyouts nennt die eigene Firma (#504)
    expect(await gruppe.locator(".nav-flyout-title").evaluate((kopf) => getComputedStyle(kopf, "::after").content)).toBe(JSON.stringify(FIRMA));

    const gemessen = await gruppe.getByRole("list").evaluate((liste) => ({
      maxHeight: getComputedStyle(liste).maxHeight,
      rollt: liste.scrollHeight > liste.clientHeight,
    }));
    expect(gemessen).toEqual({ maxHeight: "234px", rollt: true });

    await suche.fill("WERK");
    await expect(gruppe.getByRole("link")).toHaveText([SUED.name]);

    await page.keyboard.press("Escape");
    await expect(knopf()).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(suche).toHaveValue("");
    await expect(gruppe.getByRole("link")).toHaveCount(20);

    await page.keyboard.press("Escape");
    await nav().getByRole("button", { name: "Seitenleiste ausklappen" }).click();
  });
});
