import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { SETTINGS_AREAS } from "../src/lib/settings-areas.ts";
import { SESSION } from "./daten.ts";
import { gehe, warteAufHydrierung, warteAufSeite } from "./warten.ts";

/**
 * Befehlspalette (#617): Strg+K und Knopf in der Navigation öffnen sie auf jeder Seite,
 * Seiten erscheinen sofort, Kontakte/Rechnungen/Angebote/Belege ab zwei Zeichen mit Link
 * zur gefilterten Liste (?suche=...), andere offene Dialoge werden nicht überlagert.
 */

test.use({ storageState: SESSION });

test("Knopf in der Navigation und Strg+K öffnen die Befehlspalette und navigieren zu Seiten", async ({ page }) => {
  await gehe(page, "/");

  await page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("button", { name: "Suche", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Befehlspalette" });
  await expect(dialog).toBeVisible();

  const input = dialog.getByRole("combobox");
  await expect(input).toBeFocused();
  await input.fill("Dauerbe");
  // In der Gruppe „Seiten“: Unter „Aktionen“ steht „Neuer Dauerbeleg“ mit der Seite „Dauerbelege“ (#1052)
  const seite = dialog.getByRole("group", { name: "Seiten" }).getByRole("option", { name: /Dauerbelege/ });
  await expect(seite).toBeVisible();
  // Unter der Seite stehen ihre Gruppe und deren Satz (#1253)
  await expect(seite).toContainText("Ausgaben: Was du ausgibst, belegst und überweist");
  await page.keyboard.press("Enter");

  await expect(dialog).toBeHidden();
  await page.waitForURL(/\/dauerbelege$/);
  await expect(page.getByRole("heading", { level: 1, name: "Dauerbelege" })).toBeVisible();
});

// #1386: Mit dem zweiten Kürzel `/` war der Inhalt des Suchknopfs breiter als der Knopf, das letzte Kürzel ragte über den Rand.
// Nur dunkel: dort hat die Navigation rechts eine 1-px-Kante (styles.css, `.nav` im dunklen Modus), der Knopf ist also
// 1 px schmaler als im hellen Modus. Passt es dunkel, passt es hell erst recht.
test("Suchknopf in der Navigation: alle Kürzel liegen im Feld (dunkel)", async ({ page }) => {
  // Die App folgt dem Gerät nur im Modus „system“; „dunkel“ muss also gesetzt werden, emulateMedia allein genügt nicht
  await page.addInitScript(() => localStorage.setItem("haben-modus", "dunkel"));
  await gehe(page, "/");
  await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");
  const knopf = page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("button", { name: "Suche", exact: true });
  await expect(knopf).toBeVisible();
  const gemessen = await knopf.evaluate((el) => {
    // Rechter Rand des Inhalts: der Knopf ohne seinen Innenabstand
    const rand = el.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(el).paddingRight);
    const kuerzel = [...el.querySelectorAll("kbd")].map((k) => k.getBoundingClientRect().right);
    return { anzahl: kuerzel.length, ragtHinaus: kuerzel.some((rechts) => rechts > rand + 0.5), abgeschnitten: el.scrollWidth > el.clientWidth };
  });
  expect(gemessen.anzahl).toBeGreaterThan(2);
  expect(gemessen).toMatchObject({ ragtHinaus: false, abgeschnitten: false });
});

test("findet eine Rechnung über ihre Nummer und öffnet „Alle in Rechnungen anzeigen“ mit Suchfilter", async ({ page }) => {
  await gehe(page, "/rechnungen");
  const ersteZeile = page.locator("section[aria-label='Rechnungsliste'] a.table-row").first();
  const nummer = (await ersteZeile.locator(".mono").textContent())?.trim() ?? "";
  expect(nummer).toMatch(/\d/);
  const statusDetail = (await ersteZeile.locator(".status-detail").textContent())?.trim();
  expect(statusDetail).toBeTruthy();

  await gehe(page, "/belege");
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Befehlspalette" });
  const input = dialog.getByRole("combobox");
  await input.fill(nummer);

  const rechnungTreffer = dialog.getByRole("group", { name: "Rechnungen" }).getByRole("option", { name: new RegExp(nummer) });
  await expect(rechnungTreffer.locator(".status-detail")).toHaveText(statusDetail ?? "");
  const alle = dialog.getByRole("link", { name: "Alle anzeigen: Rechnungen" });
  await expect(alle).toBeVisible();

  await alle.click();
  await expect(dialog).toBeHidden();
  await page.waitForURL(new RegExp(`/rechnungen\\?suche=${encodeURIComponent(nummer)}`));
  await expect(page.getByLabel("Rechnungen durchsuchen")).toHaveValue(nummer);
  await expect(page.locator("section[aria-label='Rechnungsliste'] a.table-row")).toHaveCount(1);

  // Derselbe Suchbegriff über die Palette direkt öffnet die Detailseite der Rechnung
  await page.keyboard.press("Control+k");
  await expect(dialog).toBeVisible();
  await input.fill(nummer);
  await expect(rechnungTreffer).toBeVisible();
  await rechnungTreffer.click();
  await page.waitForURL(/\/rechnungen\/[0-9a-f-]+$/);
  // Den Verlauf schreibt die Seite erst, wenn die Navigation aufgelöst ist; davor fände die Palette ihn leer
  await warteAufSeite(page);
  await page.keyboard.press("Control+k");
  await expect(dialog.getByRole("group", { name: "Zuletzt angesehen" }).getByRole("option", { name: new RegExp(nummer) })).toBeVisible();
});

// #2075: „Workshop-Unterlagen“ steht nur in einer Position der Rechnung an Alpenblick (INVOICES in einrichtung.ts)
test("findet eine Rechnung über den Text einer Position, zeigt die Stelle und dieselben Treffer in der Liste", async ({ page }) => {
  await gehe(page, "/rechnungen");
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Befehlspalette" });
  // Klein geschrieben und nur der Anfang des Worts
  await dialog.getByRole("combobox").fill("workshop-unterl");
  const treffer = dialog
    .getByRole("group", { name: "Rechnungen" })
    .getByRole("option", { name: /Alpenblick Media AG/ })
    .first();
  await expect(treffer).toContainText("Position: Workshop-Unterlagen");

  await dialog.getByRole("link", { name: "Alle anzeigen: Rechnungen" }).click();
  await page.waitForURL(/\/rechnungen\?suche=workshop-unterl/);
  const zeilen = page.locator("section[aria-label='Rechnungsliste'] a.table-row");
  await expect(zeilen.first()).toContainText("Alpenblick Media AG");
  await expect(zeilen.filter({ hasText: "Rheinpixel" })).toHaveCount(0);

  // Im Suchfeld der Liste tippen sucht ebenso in den Positionen
  await page.getByLabel("Rechnungen durchsuchen").fill("Wartung und Supp");
  await expect(page).toHaveURL((url) => url.searchParams.get("suche") === "Wartung und Supp");
  await page.reload();
  await expect(page.getByLabel("Rechnungen durchsuchen")).toHaveValue("Wartung und Supp");
  await expect(zeilen.first()).toContainText("Rheinpixel GmbH");
  await expect(zeilen.filter({ hasText: "Alpenblick" })).toHaveCount(0);
});

test("öffnet nicht über einem anderen bereits offenen Dialog", async ({ page }) => {
  await gehe(page, "/rechnungen/neu");
  await page.getByRole("combobox", { name: "Kunde", exact: true }).click();
  await page.getByRole("group", { name: "Aktionen", exact: true }).getByRole("button", { name: "Neuen Kunden anlegen" }).click();
  const kontaktDialog = page.getByRole("dialog", { name: "Neuen Kunden anlegen" });
  await expect(kontaktDialog).toBeVisible();

  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Befehlspalette" })).toBeHidden();
  await expect(kontaktDialog).toBeVisible();
});

test("Schnellsuche ist am Handy neben dem geschlossenen Menü erreichbar", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gehe(page, "/");
  const menu = page.getByRole("button", { name: "Menü" });
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  const search = page.getByRole("button", { name: "Suche", exact: true });
  const searchBox = await search.boundingBox();
  const menuBox = await menu.boundingBox();
  expect(searchBox!.x + searchBox!.width).toBeLessThan(menuBox!.x);
  await search.click();
  const dialog = page.getByRole("dialog", { name: "Befehlspalette" });
  await expect(dialog.getByRole("combobox")).toBeFocused();
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toBeHidden();
  await expect(search).toBeFocused();
});

test("/ öffnet die Schnellsuche, außer der Fokus steht in einem Eingabefeld", async ({ page }) => {
  await gehe(page, "/rechnungen");
  const dialog = page.getByRole("dialog", { name: "Befehlspalette" });
  const listSearch = page.getByLabel("Rechnungen durchsuchen");
  await listSearch.focus();
  await page.keyboard.press("/");
  await expect(dialog).toBeHidden();

  await page.locator("main").click();
  await page.keyboard.press("/");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("Aktionen öffnen nur ein Formular: Route „neu“, Formular der Liste, Fokus auf den Knopf (#1052)", async ({ page }) => {
  // Keine Aktion öffnet den Dateidialog; das darf nur ein Klick auf den Knopf
  let dateidialog = false;
  page.on("filechooser", () => {
    dateidialog = true;
  });
  const dialog = page.getByRole("dialog", { name: "Befehlspalette" });
  async function suche(eingabe: string) {
    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("combobox").fill(eingabe);
    return dialog.getByRole("group", { name: "Aktionen" });
  }

  // Per Tastatur: Ohne passende Seite ist die Aktion der erste Treffer, Enter öffnet die Route „neu“
  await gehe(page, "/");
  await expect((await suche("kontakt anlegen")).getByRole("option")).toHaveText([/Neuer Kontakt/]);
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/kontakte\/neu$/);
  await expect(page.getByRole("heading", { level: 1, name: "Neuer Kontakt" })).toBeVisible();

  // Fokus auf den Knopf, `neu` verschwindet aus der Adresse
  await (await suche("beleg hochladen")).getByRole("option", { name: /Beleg hochladen/ }).click();
  await page.waitForURL((url) => url.pathname === "/belege" && !url.searchParams.has("neu"));
  await expect(page.getByRole("button", { name: "Dateien auswählen" })).toBeFocused();

  await (await suche("umsätze importieren")).getByRole("option", { name: /Umsätze importieren/ }).click();
  await page.waitForURL((url) => url.pathname === "/bank" && !url.searchParams.has("neu"));
  await expect(page.locator(".page-head").getByRole("button", { name: "Datei importieren" })).toBeFocused();

  // Schon auf der Seite: Die Aktion öffnet das Formular trotzdem und nimmt `neu` danach aus der Adresse
  await gehe(page, "/artikel");
  await (await suche("neuer artikel")).getByRole("option", { name: /Neuer Artikel/ }).click();
  const neuerArtikel = page.getByRole("form", { name: "Neuer Artikel" });
  await expect(neuerArtikel).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]neu=/);
  await page.reload();
  await warteAufHydrierung(page);
  await expect(neuerArtikel).toHaveCount(0);

  // Dieselbe Funktion wie „Neu …“ auf den Seiten Textbausteine und Zeiteinträge
  await (await suche("neuer textbaustein")).getByRole("option", { name: /Neuer Textbaustein/ }).click();
  await expect(page.getByRole("form", { name: "Neuer Textbaustein" })).toBeVisible();
  await expect(page).toHaveURL(/\/textbausteine$/);

  // Ein offenes Formular bleibt stehen, wie dann auch der Knopf „Neuer Eintrag“ fehlt; gespeichert wird nichts
  await gehe(page, "/leistungen");
  await page.locator(".page-head").getByRole("button", { name: "Abrechnen", exact: true }).click();
  const abrechnen = page.getByRole("form", { name: "Leistungen abrechnen" });
  await expect(abrechnen).toBeVisible();
  await (await suche("zeiteintrag erfassen")).getByRole("option", { name: /Neuer Zeiteintrag/ }).click();
  await expect(page).toHaveURL(/\/leistungen$/);
  await expect(abrechnen).toBeVisible();
  await expect(page.getByRole("form", { name: "Neuer Eintrag" })).toHaveCount(0);
  await page.reload();
  await warteAufHydrierung(page);
  await (await suche("zeiteintrag erfassen")).getByRole("option", { name: /Neuer Zeiteintrag/ }).click();
  await expect(page.getByRole("form", { name: "Neuer Eintrag" })).toBeVisible();

  expect(dateidialog).toBe(false);
});

/*
 * Einstellungen (#2459): Die häufigen Bereiche stehen oben, die seltenen unter „Erweitert“; jeder Bereich bleibt in der Liste
 * und über die Schnellsuche erreichbar, auch der Tageskurs, der nach Fremdwährung gewandert ist.
 */
const BEREICHE = (gruppe: "haeufig" | "erweitert") => SETTINGS_AREAS.filter((a) => a.gruppe === gruppe).map((a) => a.label);

test("Einstellungen: Liste der Bereiche mit „Erweitert“ als eigener Gruppe, in der Reihenfolge der Anzeige (#2459)", async ({ page }) => {
  await gehe(page, "/einstellungen");
  const nav = page.getByRole("navigation", { name: "Bereiche der Einstellungen" });
  const lists = nav.getByRole("list");
  await expect(lists).toHaveCount(2);
  await expect(lists.nth(0).getByRole("link").locator(".settings-nav-label")).toHaveText(BEREICHE("haeufig"));
  // Die Überschrift benennt die zweite Liste und steht vor ihr
  await expect(nav.getByRole("heading", { name: "Erweitert", level: 2 })).toBeVisible();
  await expect(nav.getByRole("list", { name: "Erweitert" }).getByRole("link").locator(".settings-nav-label")).toHaveText(BEREICHE("erweitert"));
  const reihenfolge = await nav.evaluate((el) => [...el.querySelectorAll("h2, a")].map((n) => n.tagName));
  expect(reihenfolge.indexOf("H2"), "Überschrift steht zwischen den beiden Gruppen").toBe(BEREICHE("haeufig").length);
  // Jeder Bereich der Liste öffnet seinen Bereich (?bereich=…), die Adressen bleiben
  for (const { id, label } of SETTINGS_AREAS) {
    await expect(nav.getByRole("link", { name: new RegExp(`^${label}`) }), label).toHaveAttribute("href", new RegExp(`bereich=${id}$`));
  }
});

test("Einstellungen: Jeder Bereich ist über die Schnellsuche als Seite zu finden, auch der Tageskurs unter Fremdwährung (#2459)", async ({ page }) => {
  await gehe(page, "/");
  const dialog = page.getByRole("dialog", { name: "Befehlspalette" });
  const suchen = async (text: string) => {
    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("combobox").fill(text);
    return dialog.getByRole("group", { name: "Seiten" }).getByRole("option");
  };
  for (const { id, label } of SETTINGS_AREAS) {
    const treffer = (await suchen(label))
      .filter({ has: page.locator(".cmd-option-title", { hasText: new RegExp(`^${label}$`) }) })
      .filter({ hasText: "Einstellungen" });
    await expect(treffer.first(), label).toBeVisible();
    await treffer.first().click();
    await expect(page).toHaveURL(new RegExp(`/einstellungen\\?bereich=${id}$`));
    await expect(dialog).toBeHidden();
  }
  await gehe(page, "/");
  const tageskurs = await suchen("Tageskurs");
  await expect(tageskurs).toHaveCount(1);
  await expect(tageskurs).toContainText("Fremdwährung");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/einstellungen\?bereich=waehrung$/);
  await expect(page.getByRole("checkbox", { name: /^Tageskurs statt/ })).toBeVisible();
});

// #2453: Übersicht der Tastenkürzel über `?` und über die Suche, mit den Kürzeln der Seite zuerst
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const axe = async (p: Page) =>
  (await new AxeBuilder({ page: p }).withTags(WCAG).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`);

test("? öffnet die Tastenkürzel außerhalb von Eingabefeldern, Esc schließt, der Fokus kehrt zurück (#2453)", async ({ page }) => {
  await gehe(page, "/rechnungen");
  const dialog = page.getByRole("dialog", { name: "Tastenkürzel" });
  const listSearch = page.getByLabel("Rechnungen durchsuchen");
  await listSearch.focus();
  await page.keyboard.press("?");
  await expect(listSearch).toHaveValue("?");
  await expect(dialog).toBeHidden();

  await gehe(page, "/bank");
  const suche = page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("button", { name: "Suche", exact: true });
  await suche.focus();
  await page.keyboard.press("?");
  await expect(dialog).toBeVisible();
  // Erst die Seite, dann das Globale; die Tasten stehen als Kästchen da. Ein Textfeld mit F, K, U hat die Bank nicht
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText(["Bankabgleich", "Global"]);
  await expect(dialog.getByRole("region", { name: "Bankabgleich" })).toContainText("nächster Umsatz");
  await expect(dialog.getByRole("region", { name: "Global" }).locator("kbd").filter({ hasText: "?" })).toHaveCount(1);
  // Ein zweiter Dialog öffnet nicht darüber
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Befehlspalette" })).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(suche).toBeFocused();
  // Nach dem Wechsel der Seite ohne Neuladen sind die Kürzel des Bankabgleichs abgemeldet
  await page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Kontakte", exact: true }).click();
  await expect(page).toHaveURL(/\/kontakte/);
  await suche.focus();
  await page.keyboard.press("?");
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText(["Global"]);
  await page.keyboard.press("Escape");
});

for (const [modus, handy] of [
  ["hell", false],
  ["dunkel", false],
  ["hell", true],
  ["dunkel", true],
] as const) {
  test(`Die Suche öffnet die Tastenkürzel, ohne Befund von axe (${modus}${handy ? ", Handy" : ""}) (#2453)`, async ({ page }) => {
    await page.addInitScript((m) => localStorage.setItem("haben-modus", m), modus);
    if (handy) await page.setViewportSize({ width: 375, height: 812 });
    await gehe(page, "/");
    const suche = page.getByRole("button", { name: "Suche", exact: true });
    await suche.click();
    const palette = page.getByRole("dialog", { name: "Befehlspalette" });
    await palette.getByRole("combobox").fill("tastenkürzel");
    await palette
      .getByRole("group", { name: "Aktionen" })
      .getByRole("option", { name: /Tastenkürzel anzeigen/ })
      .click();
    await expect(palette).toBeHidden();
    const dialog = page.getByRole("dialog", { name: "Tastenkürzel" });
    await expect(dialog).toBeVisible();
    // Auf der Übersicht gibt es keine eigenen Kürzel
    await expect(dialog.getByRole("heading", { level: 3 })).toHaveText(["Global"]);
    // Am Handy gibt es keine Seitenleiste, also auch ihr Kürzel nicht
    await expect(dialog.getByText("Seitenleiste ein- und ausklappen")).toHaveCount(handy ? 0 : 1);
    const breite = await dialog.evaluate((el) => ({
      rechts: el.getBoundingClientRect().right,
      fenster: window.innerWidth,
      scroll: el.scrollWidth > el.clientWidth,
    }));
    expect(breite.rechts).toBeLessThanOrEqual(breite.fenster);
    expect(breite.scroll).toBe(false);
    expect(await axe(page)).toEqual([]);
    await dialog.getByRole("button", { name: "Schließen" }).click();
    await expect(dialog).toBeHidden();
    await expect(suche).toBeFocused();
  });
}

test("Am Handy mit offenem Menü schließt Esc erst die Tastenkürzel, dann das Menü (#2453)", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gehe(page, "/");
  const menu = page.getByRole("button", { name: "Menü" });
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  // Ein Gerät mit Tastatur in einem schmalen Fenster: ? öffnet die Übersicht über dem Menü
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Tastenkürzel" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
});
