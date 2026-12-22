import { betragFeld, kopfAktion, nachweisWaehlen, satzFeld as dauerSatz, satzFest, satzWaehlen, summen } from "./dauerbeleg.ts";
import { kategorieName, waehleKategorie } from "./kategorie.ts";
import AxeBuilder from "@axe-core/playwright";
import { type Browser, chromium, expect, type Locator, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { day } from "./daten.ts";
import { type Durchlauf, databaseUrlFuer } from "./durchlaeufe.ts";
import {
  bestaetigen,
  durchlaufSeite,
  lieferantWaehlen,
  neuenLieferantenOeffnen,
  weitereAngabenOeffnen,
  ohneAxeVerstoesse,
  trefferliste,
  belegLoeschen,
} from "./einrichtung.ts";
import { footerAction, optionList } from "./pick-option.ts";
import { abzugEinspielen } from "./abzug.ts";
import { receiptJpeg } from "./belegbild.ts";
import { gehe, serverAufrufe, warteAufHydrierung, warteAufSeite } from "./warten.ts";
import { pickTaxRate } from "./pick-tax-rate.ts";
import {
  aufBrutto,
  aufNetto,
  blattFertig,
  bruttoFeld,
  gesamtLautBeleg,
  kategorieFeld,
  nettoEintragen,
  nettoFeld,
  positionBlatt,
  positionHinzufuegen,
  positionKnopf,
  positionOeffnen,
  positionsKarte,
  satzFeld,
  steuerLautBeleg,
  summenWert,
  umsatzsteuerWaehlen,
} from "./beleg-positionen.ts";

/**
 * Abschnitt von belege-steuern (#1742) mit eigenem Server und eigener Datenbank, parallel zu den anderen Abschnitten:
 * Beträge und Positionen eines Belegs: § 13b, Brutto und Netto, mehrere Positionen, Ansicht an Laptop, Handy und
 * Tablet, Lieferanten. Beginnt mit dem Abzug nach Einrichtung und Steuerdaten in belege-steuern.spec.ts (e2e/abzug.ts).
 */

const DURCHLAUF = "belege-steuern-positionen" satisfies Durchlauf;

test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser, await abzugEinspielen("belege-steuern", DURCHLAUF)));
});

test.afterAll(async () => {
  await page.context().close();
});

const go = (path: string) => gehe(page, path);

/** Bild unter Belege ablegen und den neuen Beleg öffnen */
async function neuerBeleg(browser: Browser, dateiname: string, lieferant: string): Promise<void> {
  await go("/belege");
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: dateiname, mimeType: "image/jpeg", buffer: await receiptJpeg(browser, lieferant) }]);
  await expect(page.getByText(`${dateiname}: abgelegt.`)).toBeVisible();
  await page.getByRole("link", { name: dateiname }).first().click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
}

async function speichernUndNeuLaden(): Promise<void> {
  const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
  await page.locator(".page-head").getByRole("button", { name: "Speichern" }).click();
  const antwort = await gespeichert;
  expect(antwort.ok()).toBe(true);
  expect(await antwort.finished()).toBeNull();
  await page.reload();
  await warteAufHydrierung(page);
}

test("Review #2463: Entfernen gibt die festgehaltene Steuer frei, leere Zeile, Gutschrift und Vorsteueranteil (#1975)", async ({ browser }) => {
  await neuerBeleg(browser, "review-2463.jpg", "Bürohaus Nord GmbH");
  const karte = positionsKarte(page);
  const rest = karte.locator("#beleg-rest");
  // Zwei Positionen zu 7 %, brutto 119,00 € und 107,00 €, dahinter eine leere: 14,79 € Steuer (226,00 − 211,21)
  await bruttoFeld(page).fill("119,00");
  await pickTaxRate(satzFeld(page), "7");
  await positionHinzufuegen(page);
  await bruttoFeld(page, 2).fill("107,00");
  await positionHinzufuegen(page);
  await expect(summenWert(page, /^USt 7/)).toHaveText(/^14,79\s€$/);
  // Netto: Die Steuer bleibt beim Umschalten stehen, die leere Zeile bleibt leer und zählt nicht
  await aufNetto(page);
  await expect(nettoFeld(page, 2)).toHaveValue("100,00");
  await expect(nettoFeld(page, 3)).toHaveValue("");
  // Festgehalten: Netto gerechnet wären es 14,78 €; ein Cent Rundung bekommt keinen Zusatz „gerechnet …“ (#3512)
  await expect(summenWert(page, /^USt 7/)).toHaveText(/^14,79\s€$/);
  // Die leere Zeile entfernt: Kein Betrag ändert sich, die Steuer bleibt festgehalten
  await karte.getByRole("button", { name: "Position 3 entfernen" }).click();
  await expect(summenWert(page, /^USt 7/)).toHaveText(/^14,79\s€$/);
  // Die erste entfernt: Die festgehaltene Steuer folgt wieder dem Netto, 7 % von 100,00 €
  await karte.getByRole("button", { name: "Position 1 entfernen" }).click();
  await expect(summenWert(page, /^USt 7/)).toHaveText(/^7,00\s€$/);
  // Gespeichert und neu geladen: eine Position mit 7,00 € Steuer, die leere Zeile ist nicht gespeichert
  const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Speichern" }).click();
  expect((await gespeichert).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Speichern" })).toBeDisabled();
  await page.reload();
  await warteAufHydrierung(page);
  await expect(karte.getByRole("button", { name: /^Position \d+ entfernen$/ })).toHaveCount(0);
  await expect(summenWert(page, /^USt 7/)).toHaveText(/^7,00\s€$/);

  // Gutschrift: −119,00 € laut Beleg, −59,50 € erfasst; es fehlen noch −59,50 €, der Rest kommt mit Minus
  await aufBrutto(page);
  await bruttoFeld(page).fill("-59,50");
  await gesamtLautBeleg(page).fill("-119,00");
  await expect(rest).toContainText(/59,50\s€ nicht verteilt/);
  await rest.getByRole("button", { name: "Rest als Position" }).click();
  await expect(bruttoFeld(page, 2)).toHaveValue("-59,50");
  await expect(rest).toContainText("Stimmt mit dem Beleg");

  // Ein ungültiger Vorsteueranteil im zugeklappten Bereich: Speichern klappt „Steuer und Währung“ auf, der Fokus steht im Feld
  const bereich = page.locator("details:has(> summary > #steuer-und-waehrung)");
  await weitereAngabenOeffnen(page);
  await page.getByLabel("Abziehbare Vorsteuer in %").fill("101");
  await bereich.locator(":scope > summary").click();
  await expect(bereich).toHaveJSProperty("open", false);
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(bereich).toHaveJSProperty("open", true);
  await expect(page.getByLabel("Abziehbare Vorsteuer in %")).toBeFocused();

  // Nicht buchen: Die folgenden Tests zählen die Belege und Auswertungen
  const belegUrl = page.url();
  await belegLoeschen(page);
  await expect(page).not.toHaveURL(belegUrl);
});

test("Beleg gespeichert und neu geöffnet: Steuer folgt Netto und Satz, ein Brutto bleibt (#1099)", async ({ browser }) => {
  await neuerBeleg(browser, "buerobedarf.jpg", "Bürobedarf Süd");
  const steuer = (satz: string) => summenWert(page, new RegExp(`^USt ${satz}\\s%`));
  // Aus dem Netto gespeichert: nach dem Öffnen folgt die Steuer einem neuen Netto und einem anderen Satz
  await nettoEintragen(page, "100,00");
  await expect(steuer("19")).toHaveText(/^19,00\s€$/);
  await speichernUndNeuLaden();
  await nettoEintragen(page, "200,00");
  await expect(steuer("19")).toHaveText(/^38,00\s€$/);
  await pickTaxRate(satzFeld(page), "7");
  await expect(steuer("7")).toHaveText(/^14,00\s€$/);
  // Aus dem Brutto gespeichert: ein anderer Satz behält das Brutto wie direkt nach der Eingabe
  await pickTaxRate(satzFeld(page), "19");
  await aufBrutto(page);
  await bruttoFeld(page).fill("45,00");
  await expect(steuer("19")).toHaveText(/^7,18\s€$/);
  await speichernUndNeuLaden();
  await pickTaxRate(satzFeld(page), "7");
  await expect(bruttoFeld(page)).toHaveValue("45,00");
  await expect(summenWert(page, /^Netto 7/)).toHaveText(/^42,06\s€$/);
  await expect(steuer("7")).toHaveText(/^2,94\s€$/);
  // Steuer laut Rechnung von Hand: bleibt nach dem Öffnen stehen
  await pickTaxRate(satzFeld(page), "19");
  await nettoEintragen(page, "100,00");
  await steuerLautBeleg(page, "19").fill("18,99");
  await expect(steuer("19")).toHaveText(/^18,99\s€$/);
  await speichernUndNeuLaden();
  await nettoEintragen(page, "200,00");
  await expect(steuerLautBeleg(page, "19")).toHaveValue("18,99");
  // Mehr als Rundung: Die Summe nennt die gerechnete Steuer (#3512)
  await expect(steuer("19")).toHaveText(/^18,99\s€\s*gerechnet 38,00\s€$/);
  // Nicht buchen: die folgenden Tests zählen die Belege und Auswertungen
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Minus-Position neben einem Privatanteil: Beträge und Anteil bleiben beim Speichern und Umschalten (#3608)", async ({ browser }) => {
  await neuerBeleg(browser, "abzug-3608.jpg", "Funknetz Mobil GmbH");
  const karte = positionsKarte(page);
  const prozent = karte.getByLabel("Prozent privat Position 1", { exact: true });
  await bruttoFeld(page).fill("59,99");
  await karte.getByRole("button", { name: "Mehr zu Position 1", exact: true }).click();
  await page.getByRole("menuitem", { name: "Privatanteil abspalten", exact: true }).click();
  await prozent.fill("70");
  // Die neue Position übernimmt den Privatanteil; der Abzug soll keinen haben
  await positionHinzufuegen(page);
  await karte.getByRole("button", { name: "Privatanteil Position 2 entfernen", exact: true }).click();
  await bruttoFeld(page, 2).fill("-30,00");
  await speichernUndNeuLaden();
  await expect(bruttoFeld(page)).toHaveValue("59,99");
  await expect(prozent).toHaveValue("70");
  await expect(bruttoFeld(page, 2)).toHaveValue("-30,00");
  await expect(summenWert(page, /^USt 19/)).toHaveText(/^4,79\s€$/);

  await aufNetto(page);
  await expect(nettoFeld(page)).toHaveValue("50,41");
  await expect(prozent).toHaveValue("70");
  await aufBrutto(page);
  await expect(bruttoFeld(page)).toHaveValue("59,99");
  await expect(prozent).toHaveValue("70");

  await karte.getByRole("button", { name: "Position 2 entfernen", exact: true }).click();
  await speichernUndNeuLaden();
  await expect(bruttoFeld(page)).toHaveValue("59,99");
  await expect(prozent).toHaveValue("70");
  await expect(summenWert(page, /^USt 19/)).toHaveText(/^9,58\s€$/);
  // Nicht buchen: die folgenden Tests zählen die Belege und Auswertungen
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Beleg am Laptop: Beträge und Summen der Positionen sind neben der Vorschau ganz zu lesen (#917)", async ({ browser }) => {
  // 1280 px: Formular und Vorschau stehen ab 1201 px nebeneinander, die Zeile hat mit Brutto drei Betragsfelder
  const context = await browser.newContext({ storageState: await page.context().storageState(), viewport: { width: 1280, height: 800 } });
  const laptop = await context.newPage();
  await gehe(laptop, "/belege");
  await laptop
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "laptop-betraege.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Bürohaus Nord GmbH") }]);
  await expect(laptop.getByText("laptop-betraege.jpg: abgelegt.")).toBeVisible();
  await laptop
    .getByRole("link", { name: /laptop-betraege\.jpg/ })
    .first()
    .click();
  await laptop.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(laptop);
  await bruttoFeld(laptop).fill("14.691,26");
  await expect(summenWert(laptop, /^Netto 19/)).toHaveText(/^12\.345,60\s€$/);
  // Kein Feld der Positionen und keine Summe ist abgeschnitten, ausgeklappt und eingeklappt
  const abgeschnitten = () =>
    positionsKarte(laptop)
      .locator("input, .summen-tabelle td")
      .evaluateAll((felder) =>
        (felder as HTMLElement[])
          .filter((f) => f.scrollWidth > f.clientWidth + 1)
          .map((f) => `${(f as HTMLInputElement).value ?? f.textContent}: ${f.scrollWidth} > ${f.clientWidth}`),
      );
  expect(await abgeschnitten(), "Positionen und Summen").toEqual([]);
  // „davon privat“ neben der Vorschau: Prozentfeld und Entnahme halten 8 px Abstand wie die übrigen Felder der Zeile, die
  // Entnahme steht in der Spalte des Betrags darüber
  await positionsKarte(laptop).getByRole("button", { name: "Mehr zu Position 1", exact: true }).click();
  await laptop.getByRole("menuitem", { name: "Privatanteil abspalten", exact: true }).click();
  const abstandAnteil = () =>
    laptop
      .locator(".position-anteil")
      .first()
      .evaluate((zeile) => {
        const box = (el: Element, sel: string) => el.querySelector(sel)!.getBoundingClientRect();
        const entnahme = box(zeile, ".anteil-betrag input");
        const betrag = box(zeile.closest(".sortable-block")!, ".position-row[data-position] .position-betrag input");
        return {
          abstand: Math.round(entnahme.left - box(zeile, ".prozent-feld").right),
          flucht: Math.round(entnahme.left - betrag.left) + Math.round(entnahme.right - betrag.right),
        };
      });
  expect(await abstandAnteil(), "Prozent und Entnahme").toEqual({ abstand: 8, flucht: 0 });
  await laptop.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("button", { name: "Seitenleiste einklappen" }).click();
  expect(await abgeschnitten(), "Positionen und Summen eingeklappt").toEqual([]);
  expect(await abstandAnteil(), "Prozent und Entnahme eingeklappt").toEqual({ abstand: 8, flucht: 0 });
  // 1120 px: eingeklappt der Beleg (300 px) links neben dem Formular, ausgeklappt reicht der Platz nicht: Der Beleg
  // öffnet über „Vorschau“ als Überblendung (#1975)
  await laptop.setViewportSize({ width: 1120, height: 800 });
  const beleg = laptop.locator(".preview-layout-file > .preview-pane");
  const formular = laptop.locator(".preview-layout-file > .stack");
  await expect.poll(async () => (await formular.boundingBox())!.x).toBeGreaterThan((await beleg.boundingBox())!.x + 280);
  await laptop.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("button", { name: "Seitenleiste ausklappen" }).click();
  await expect(beleg).toHaveCount(0);
  await expect(laptop.locator(".page-head").getByRole("button", { name: "Vorschau", exact: true })).toBeVisible();
  // Das Formular hat die volle Breite, nichts liegt über ihm
  await bruttoFeld(laptop).click({ timeout: 5_000 });
  // Eingeklappt ausgeblendet und per Tastatur wieder angeheftet: „Vorschau“ verschwindet aus dem Kopf, der Fokus geht in
  // die Spalte statt auf <body>
  const nav = laptop.getByRole("navigation", { name: "Hauptnavigation" });
  await nav.getByRole("button", { name: "Seitenleiste einklappen" }).click();
  const spalte = laptop.getByRole("region", { name: "Beleg" });
  await spalte.getByRole("button", { name: "Ausblenden" }).click();
  await laptop.locator(".page-head").getByRole("button", { name: "Weitere Vorschau-Optionen" }).press("ArrowDown");
  await laptop.getByRole("menuitem", { name: /Neben Formular anheften/ }).press("Enter");
  await expect(spalte.getByRole("button", { name: "Vergrößern" })).toBeFocused();
  // Unter 861 px stehen die Aktionen in der Leiste und heißen kürzer; der Fokus geht trotzdem mit (WCAG 2.4.3)
  const buchenKopf = laptop.locator(".page-head").getByRole("button", { name: "Buchen", exact: true });
  await buchenKopf.focus();
  await laptop.setViewportSize({ width: 800, height: 800 });
  await expect(laptop.locator(".action-bar").getByRole("button", { name: "Buchen", exact: true })).toBeFocused();
  await laptop.setViewportSize({ width: 1120, height: 800 });
  await expect(buchenKopf).toBeFocused();
  await belegLoeschen(laptop);
  await laptop.waitForURL(/\/belege(\?.*)?$/);
  await context.close();
});

/**
 * Klassische Scrollleiste (Windows, Linux, macOS mit „Rollbalken immer anzeigen“, #1152): Playwright blendet Scrollleisten
 * sonst aus. Ein eigener Browser, weil sich das je Test nicht umstellen lässt (wie in vorschau.spec.ts); mit den
 * launchOptions der Konfiguration, damit PLAYWRIGHT_CHROMIUM_EXECUTABLE auch hier gilt.
 */
async function mitScrollleiste(baseURL: string | undefined, viewport: { width: number; height: number }) {
  const browser = await chromium.launch({ ...test.info().project.use.launchOptions, ignoreDefaultArgs: ["--hide-scrollbars"] });
  const context = await browser.newContext({ baseURL, viewport, storageState: await page.context().storageState() });
  const seite = await context.newPage();
  return {
    seite,
    breite: (width: number, height = viewport.height) => seite.setViewportSize({ width, height }),
    /** Spalten von .editor-grid: 1 untereinander, 2 nebeneinander */
    spalten: () => seite.locator(".editor-grid").evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length),
    scrollleiste: () => seite.evaluate(() => window.innerWidth - document.documentElement.clientWidth),
    einklappen: async (zu: "einklappen" | "ausklappen") => {
      await seite
        .getByRole("navigation", { name: "Hauptnavigation" })
        .getByRole("button", { name: `Seitenleiste ${zu}` })
        .click();
      if (zu === "einklappen") await expect(seite.locator("html")).toHaveAttribute("data-nav", "collapsed");
      else await expect(seite.locator("html")).not.toHaveAttribute("data-nav", "collapsed");
    },
    schliessen: () => browser.close(),
  };
}

test("Klassische Scrollleiste: Dauerbeleg hat ab 1600 px die Seitenspalte, eingeklappt ab 1440 px, auch wenn die Seite scrollt (#1152, #355)", async ({
  baseURL,
}) => {
  await go("/dauerbelege/neu");
  await page.getByLabel("Bezeichnung").fill("Lagerraum Scrollleiste");
  await page.getByLabel("Lieferant", { exact: true }).fill("Hafen Immobilien GmbH");
  await page.getByLabel("Erster Beleg am").fill(day(30));
  await page
    .locator("input[type=file]")
    .setInputFiles([{ name: "lagervertrag.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% Lagervertrag\n%%EOF\n") }]);
  await betragFeld(page, "Betrag", 1).fill("80,00");
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 1" }), "miete");
  await page.getByRole("button", { name: "Dauerbeleg anlegen" }).click();
  await page.waitForURL(/\/dauerbelege\/[0-9a-f-]{36}$/);

  const { seite, breite, spalten, scrollleiste, einklappen, schliessen } = await mitScrollleiste(baseURL, { width: 1200, height: 800 });
  await gehe(seite, new URL(page.url()).pathname);
  // Die Seite scrollt in beiden Anordnungen; die Scrollleiste nimmt ihr Platz weg, die Grenze bleibt dieselbe wie ohne sie.
  // Wie bei der Serie (serie-grid) erst ab 1600 px, damit die Positionen daneben in einer Reihe bleiben (DESIGN.md)
  expect(await spalten()).toBe(1);
  expect(await scrollleiste()).toBeGreaterThan(0);
  await breite(1599);
  await expect.poll(spalten).toBe(1);
  await breite(1600);
  await expect.poll(spalten).toBe(2);
  expect(await scrollleiste()).toBeGreaterThan(0);
  await einklappen("einklappen");
  await breite(1439);
  await expect.poll(spalten).toBe(1);
  await breite(1440);
  await expect.poll(spalten).toBe(2);
  expect(await scrollleiste()).toBeGreaterThan(0);
  await einklappen("ausklappen");
  await expect.poll(spalten).toBe(1);
  await schliessen();

  await kopfAktion(page, "Vorlage löschen");
  await bestaetigen(page, "Vorlage löschen");
  await page.waitForURL(/\/dauerbelege$/);
});

test("Klassische Scrollleiste: Beleg prüfen heftet den Beleg an, sobald Formular und Beleg Platz haben, nichts ragt über die Seite (#1152, #1975)", async ({
  browser,
  baseURL,
}) => {
  const { seite, breite, scrollleiste, einklappen, schliessen } = await mitScrollleiste(baseURL, { width: 1160, height: 800 });
  /** Spalten neben dem Beleg: 1 ohne angehefteten Beleg, 2 angeheftet. Die genaue Grenze prüft vorschau.test.ts; die
   *  Scrollleiste nimmt dem Formular Platz und schiebt sie um ihre Breite */
  const spalten = () => seite.locator(".preview-layout-file").evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length);
  await gehe(seite, "/belege");
  await seite
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "scrollleiste.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Bürohaus Nord GmbH") }]);
  await expect(seite.getByText("scrollleiste.jpg: abgelegt.")).toBeVisible();
  await seite
    .getByRole("link", { name: /scrollleiste\.jpg/ })
    .first()
    .click();
  await seite.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(seite);
  const main = seite.locator(".main");
  /** Nichts ragt unten aus .main heraus: Sonst scrollen Seitenkopf und Leiste mit der Seite weg */
  const ueberstand = () => main.evaluate((m) => m.scrollHeight - m.clientHeight);

  // Ohne Platz zum Anheften scrollt die Seite mit Scrollleiste; breiter steht der Beleg links daneben
  expect(await spalten()).toBe(1);
  expect(await scrollleiste()).toBeGreaterThan(0);
  await breite(1210);
  await expect.poll(spalten).toBe(2);
  expect(await ueberstand()).toBeLessThanOrEqual(0);
  await einklappen("einklappen");
  await breite(980);
  await expect.poll(spalten).toBe(1);
  await breite(1040);
  await expect.poll(spalten).toBe(2);
  expect(await ueberstand()).toBeLessThanOrEqual(0);

  // Niedriges Fenster: Die Seite scrollt; .main wächst mit, Kopf und Leiste bleiben stehen
  const niedrig = async (width: number) => {
    await breite(width, 560);
    await expect.poll(spalten).toBe(2);
    expect(await scrollleiste()).toBeGreaterThan(0);
    expect(await ueberstand()).toBeLessThanOrEqual(0);
    await seite.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await seite.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(seite.locator(".main > .page-head")).toBeInViewport({ ratio: 1 });
    // Die Leiste bleibt stehen; die Seite ist bruchteilig hoch (etwa 1670,5 px), der Browser rundet die Scrollhöhe auf,
    // und die Leiste rückt um diesen Rest unter einem Pixel mit
    expect((await seite.getByRole("navigation", { name: "Hauptnavigation" }).boundingBox())!.y).toBeGreaterThan(-1);
    await seite.evaluate(() => window.scrollTo(0, 0));
  };
  await niedrig(1040);
  await einklappen("ausklappen");
  await niedrig(1210);

  await belegLoeschen(seite);
  await seite.waitForURL(/\/belege(\?.*)?$/);
  await schliessen();
});

test("Dauerbeleg mit Bruttobetrag: Netto und Umsatzsteuer vorgerechnet, ohne ausgewiesene Steuer kein Brutto (#1059, #1100, #355)", async () => {
  await go("/dauerbelege/neu");
  // Ohne ausgewiesene Steuer ist der Betrag zugleich das Brutto; ein eigenes Feld gibt es dann nicht, der Satz steht fest auf 0 %
  await expect(betragFeld(page, "Brutto", 1)).toHaveCount(0);
  await expect(satzFest(page, 1)).toHaveValue("0 %");
  await expect(dauerSatz(page, 1)).toHaveCount(0);
  // Der Steuerausweis setzt den Satz auf 19 % (#1100)
  await nachweisWaehlen(page, "Gesondert ausgewiesen");
  await expect(dauerSatz(page, 1)).toHaveText("19 %");
  await betragFeld(page, "Brutto", 1).fill("119,00");
  await expect(betragFeld(page, "Netto", 1)).toHaveValue("100,00");
  await expect(betragFeld(page, "Umsatzsteuer", 1)).toHaveValue("19,00");
  await expect(summen(page)).toContainText(/Gesamt je Beleg\s*119,00\s€/);
  // Anderer Satz: das Brutto bleibt, Netto und Steuer ändern sich
  await satzWaehlen(page, 1, "7 %");
  await expect(betragFeld(page, "Netto", 1)).toHaveValue("111,21");
  await expect(betragFeld(page, "Umsatzsteuer", 1)).toHaveValue("7,79");
  await expect(betragFeld(page, "Brutto", 1)).toHaveValue("119,00");
  // Steuer laut Vertrag von Hand: das Brutto folgt
  await betragFeld(page, "Umsatzsteuer", 1).fill("7,78");
  await expect(betragFeld(page, "Brutto", 1)).toHaveValue("118,99");
  // Ein vertipptes Brutto sperrt das Anlegen wie ein vertipptes Netto
  await betragFeld(page, "Brutto", 1).fill("119,005");
  await page.getByRole("button", { name: "Dauerbeleg anlegen" }).click();
  await expect(betragFeld(page, "Brutto", 1)).toHaveAccessibleDescription("Trag den Betrag ein, etwa 850,00.");
  await expect(page).toHaveURL(/\/dauerbelege\/neu$/);
  // Ohne Ausweis nach einem Brutto: Grundlage ist wieder das Netto, es bleibt als Betrag stehen; der Satz geht auf 0 %
  await betragFeld(page, "Brutto", 1).fill("119,00");
  await nachweisWaehlen(page, "Nicht ausgewiesen");
  await expect(betragFeld(page, "Betrag", 1)).toHaveValue("111,21");
  await expect(satzFest(page, 1)).toHaveValue("0 %");
  // Ausweis weg und wieder an ändert nichts, was man nicht angefasst hat: 7 % und das eingegebene Brutto bleiben (#1100)
  await nachweisWaehlen(page, "Gesondert ausgewiesen");
  await expect(dauerSatz(page, 1)).toHaveText("7 %");
  await expect(betragFeld(page, "Umsatzsteuer", 1)).toHaveValue("7,79");
  await expect(betragFeld(page, "Brutto", 1)).toHaveValue("119,00");
  // Brutto zu 19 % und ein unter „Nicht ausgewiesen“ geänderter Betrag hin und zurück: dauerbeleg.test.ts (steuerausweisZurueck)
  // 0 % bleibt mit Ausweis wählbar
  await satzWaehlen(page, 1, "0 %");
  await expect(betragFeld(page, "Umsatzsteuer", 1)).toHaveValue("0,00");
  await nachweisWaehlen(page, "Nicht ausgewiesen");
  await expect(satzFest(page, 1)).toHaveValue("0 %");
});

test("Dauerbeleg als Kleinbetragsrechnung: nur Endbetrag je Satz, höchstens 250 € je Termin, ein anderer Satz behält ihn (#1101)", async () => {
  await go("/dauerbelege/neu");
  await page.getByLabel("Bezeichnung").fill("Fachzeitschrift Abo");
  await page.getByLabel("Lieferant", { exact: true }).fill("Fachverlag GmbH");
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 1" }), "software");
  await page.getByLabel("Erster Beleg am").fill(day(30));
  await page
    .locator("input[type=file]")
    .setInputFiles([{ name: "abo.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% Fachzeitschrift Abo\n%%EOF\n") }]);
  // Ohne Steuer eingetippt: Beim Wechsel bleibt der Betrag der Endbetrag; wie beim Steuerausweis springt 0 % auf 19 %
  await betragFeld(page, "Betrag", 1).fill("11,90");
  await nachweisWaehlen(page, "Kleinbetragsrechnung");
  const brutto = betragFeld(page, "Brutto", 1);
  const summe = summen(page);
  await expect(dauerSatz(page, 1)).toHaveText("19 %");
  await expect(betragFeld(page, "Netto", 1)).toHaveCount(0);
  await expect(betragFeld(page, "Umsatzsteuer", 1)).toHaveCount(0);
  await expect(brutto).toHaveValue("11,90");
  // Netto und Steuer rechnet Haben aus dem Endbetrag (§ 35 Abs. 1 UStDV)
  await expect(summe).toContainText(/Netto\s*10,00\s€\s*Umsatzsteuer\s*1,90\s€\s*Gesamt je Beleg\s*11,90\s€/);
  // Auch auf dem Rückweg ist ein unter „Nicht ausgewiesen“ geänderter Betrag der Endbetrag (#355, Review Thomas)
  await nachweisWaehlen(page, "Nicht ausgewiesen");
  await betragFeld(page, "Betrag", 1).fill("59,50");
  await nachweisWaehlen(page, "Kleinbetragsrechnung");
  await expect(brutto).toHaveValue("59,50");
  await expect(summe).toContainText(/Netto\s*50,00\s€\s*Umsatzsteuer\s*9,50\s€\s*Gesamt je Beleg\s*59,50\s€/);
  // Über 250 € je Termin keine Kleinbetragsrechnung (§ 33 UStDV): die Meldung steht am Endbetrag
  await brutto.fill("250,01");
  await page.getByRole("button", { name: "Dauerbeleg anlegen" }).click();
  await expect(brutto).toHaveAccessibleDescription(/nur bis 250 € brutto je Termin \(§ 33 UStDV\)/);
  await expect(page).toHaveURL(/\/dauerbelege\/neu$/);
  await brutto.fill("11,90");
  await page.getByRole("button", { name: "Dauerbeleg anlegen" }).click();
  await page.waitForURL(/\/dauerbelege\/[0-9a-f-]{36}$/);
  // Gespeichert sind 10,00 € + 1,90 €, das folgt auch aus dem Netto; ein anderer Satz teilt trotzdem den Endbetrag neu auf
  await expect(brutto).toHaveValue("11,90");
  await satzWaehlen(page, 1, "7 %");
  await expect(brutto).toHaveValue("11,90");
  await expect(summe).toContainText(/Netto\s*11,12\s€\s*Umsatzsteuer\s*0,78\s€\s*Gesamt je Beleg\s*11,90\s€/);
  await kopfAktion(page, "Vorlage löschen");
  await bestaetigen(page, "Vorlage löschen");
  await expect(page).toHaveURL(/\/dauerbelege(?:\?.*)?$/);
});

test("Beleg mit mehreren Positionen: hinzufügen und entfernen, Summen gegen den Beleg, Kategorie erst zum Buchen (#271, #1975)", async ({ browser }) => {
  // Beispiel aus #271, je 19 %: 100 € Handelsware, 50 € Software, 20 € Bürobedarf = 170 € netto, 32,30 € Steuer, 202,30 € gesamt
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "buerohaus.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Bürohaus Nord GmbH") }]);
  await expect(page.getByText("buerohaus.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /buerohaus\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  await page.getByLabel("Lieferant", { exact: true }).fill("Bürohaus Nord GmbH");
  await page.getByLabel("Belegdatum").fill(day(-5));
  const karte = positionsKarte(page);
  const rest = karte.locator("#beleg-rest");
  await gesamtLautBeleg(page).fill("202,30");
  await waehleKategorie(kategorieFeld(page, 1), "wareneinkauf");
  await nettoEintragen(page, "100,00");
  // Eine Position braucht der Beleg: „Entfernen“ fehlt an ihr und erscheint mit der zweiten
  const entfernen = karte.getByRole("button", { name: /^Position \d+ entfernen$/ });
  await expect(entfernen).toHaveCount(0);
  await positionHinzufuegen(page);
  await expect(entfernen).toHaveCount(2);
  // Die neue Position übernimmt die Kategorie der vorigen
  await expect(kategorieFeld(page, 2)).toHaveValue(kategorieName("wareneinkauf"));
  await waehleKategorie(kategorieFeld(page, 2), "software");
  await nettoEintragen(page, "50,00", 2);
  await expect(rest).toContainText(/23,80\s€ nicht verteilt/);
  // Eine Position ohne Kategorie speichert, aber bucht nicht: Buchen springt an das Feld und sagt, was fehlt
  await positionHinzufuegen(page);
  await kategorieFeld(page, 3).fill("");
  await kategorieFeld(page, 3).press("Enter");
  await nettoEintragen(page, "20,00", 3);
  await expect(rest).toContainText("Stimmt mit dem Beleg");
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(kategorieFeld(page, 3)).toBeFocused();
  await expect(kategorieFeld(page, 3)).toHaveAccessibleDescription("Wähle die Kategorie.");
  await expect(page.getByRole("dialog", { name: "Beleg buchen?" })).toHaveCount(0);
  await waehleKategorie(kategorieFeld(page, 3), "buero");
  await expect(summenWert(page, /^USt 19/)).toHaveText(/^32,30\s€$/);

  // Eine vierte Position: zu viel verteilt; wieder entfernt
  await positionHinzufuegen(page);
  await nettoEintragen(page, "5,00", 4);
  await expect(rest).toContainText(/5,95\s€ zu viel verteilt/);
  await karte.getByRole("button", { name: "Position 4 entfernen" }).click();
  await expect(entfernen).toHaveCount(3);

  // Gespeichert und neu geladen: die Positionen bleiben, nichts fehlt mehr vor dem Buchen
  // Erst neu laden, wenn der Server das Speichern beantwortet hat: „Speichern“ ist schon während der Anfrage gesperrt
  const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Speichern" }).click();
  expect((await gespeichert).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Speichern" })).toBeDisabled();
  await page.reload();
  await warteAufHydrierung(page);
  await expect(entfernen).toHaveCount(3);
  await expect(bruttoFeld(page, 3)).toHaveValue("23,80");
  await expect(kategorieFeld(page, 3)).toHaveValue(kategorieName("buero"));
  await expect(gesamtLautBeleg(page)).toHaveValue("202,30");
  await expect(rest).toContainText("Stimmt mit dem Beleg");
  await expect(page.getByText(/Vor dem Buchen/)).toHaveCount(0);

  // Barrierefrei mit mehreren Positionen, am Desktop und am Handy
  const context = await browser.newContext({ storageState: await page.context().storageState() });
  const axePage = await context.newPage();
  for (const width of [1440, 390]) {
    await axePage.setViewportSize({ width, height: 900 });
    await gehe(axePage, page.url());
    await expect(axePage.locator(".positionen-karte")).toBeVisible();
    const { violations } = await new AxeBuilder({ page: axePage })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      `Beleg mit mehreren Positionen bei ${width} px`,
    ).toEqual([]);
  }
  await context.close();
  // Nicht buchen: der Beleg würde die folgenden Auswertungen verändern; Buchung, EÜR, UStVA und DATEV prüfen die
  // Integrationstests in server/modules/belege/positionen.test.ts
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Satz laut Beleg falsch ausgelesen: Netto vorbelegt, Satz ändern oder Zeile entfernen, „So wird gebucht“ (#1975)", async ({ browser }) => {
  // Telefonrechnung aus dem Entwurf: die KI las 7 % mit 7,33 € Steuer, die Positionen haben 19 %
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "funknetz.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Funknetz Mobil GmbH") }]);
  await expect(page.getByText("funknetz.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /funknetz\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop()!;
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await sql`update documents set extracted_by = 'ki', extraction = ${sql.json({ lautBeleg: { gesamt: 4_590, steuer: { 700: 733 }, zeilen: true } })} where id = ${id}`;
  } finally {
    await sql.end();
  }
  await page.reload();
  await warteAufHydrierung(page);
  const karte = positionsKarte(page);
  // Die Auslesung las Zeilen: die Positionen stehen netto, wie die meisten Rechnungen sie ausweisen
  await expect(karte.getByRole("button", { name: "Netto", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Lieferant", { exact: true }).fill("Funknetz Mobil GmbH");
  await page.getByLabel("Belegdatum").fill(day(-5));
  await waehleKategorie(kategorieFeld(page, 1), "telefon");
  await nettoEintragen(page, "38,57");
  await gesamtLautBeleg(page).fill("45,90");

  // Der gelesene Satz steht als eigene Zeile mit seiner Steuer; solange sie einen Betrag trägt, hält Buchen an
  const satz = karte.getByRole("combobox", { name: /^Steuersatz laut Beleg, Zeile 7\s%$/ });
  await expect(satz).toHaveText(/^7\s%$/);
  await expect(steuerLautBeleg(page, "7")).toHaveValue("7,33");
  await expect(karte.locator(".banner").getByText(/^7\s% hat keine Position$/)).toBeVisible();
  // Der Live-Bereich sagt dasselbe wie der Hinweis, nicht „Stimmt mit dem Beleg“
  await expect(karte.locator(".beleg-summen > [role=status]")).toHaveText(/^7\s% hat keine Position$/);
  const axe = async () => {
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  };
  await axe();
  // Auch bei 320 px Breite (docs/barrierefreiheit.md) stehen die Summen mit der Zeile ohne Position ganz in der Karte
  const breite = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  const innerhalb = async (inhalt: Locator, rahmen: Locator) => {
    const [i, r] = [await inhalt.boundingBox(), await rahmen.boundingBox()];
    expect(i!.x).toBeGreaterThanOrEqual(r!.x);
    expect(i!.x + i!.width).toBeLessThanOrEqual(r!.x + r!.width + 0.5);
  };
  await innerhalb(karte.locator(".summen-tabelle"), karte);
  await page.setViewportSize(breite);
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(steuerLautBeleg(page, "7")).toBeFocused();
  await expect(page.getByRole("dialog", { name: "Beleg buchen?" })).toHaveCount(0);

  // Satz auf 19 % geändert: Die Steuer zieht in die Zeile der Positionen, die Zeile ohne Position ist weg
  // Nicht über pickOption: Die Zeile mit der Auswahl ist danach weg
  await satz.click();
  await (await optionList(satz)).getByRole("option", { name: /^19\s%$/ }).click();
  await expect(steuerLautBeleg(page, "19")).toHaveValue("7,33");
  await expect(steuerLautBeleg(page, "7")).toHaveCount(0);
  await expect(karte.getByText(/hat keine Position/)).toHaveCount(0);
  await expect(karte.locator("#beleg-rest")).toContainText("Stimmt mit dem Beleg");

  // „Steuersatz vom Beleg“ legt eine leere Zeile an, der Fokus steht auf ihrer Auswahl; der Mülleimer nimmt sie wieder weg
  const neu = karte.getByRole("button", { name: "Steuersatz vom Beleg" });
  await neu.click();
  const angelegt = karte.getByRole("combobox", { name: /^Steuersatz laut Beleg, Zeile 7\s%$/ });
  await expect(angelegt).toBeFocused();
  await expect(steuerLautBeleg(page, "7")).toHaveValue("");
  await karte.getByRole("button", { name: /^Steuersatz 7\s% laut Beleg entfernen$/ }).click();
  await expect(angelegt).toHaveCount(0);
  await expect(neu).toBeFocused();

  // „So wird gebucht“: die Zeilen aus dem Stand des Formulars, ohne zu speichern
  const buchung = page.getByRole("region", { name: "So wird gebucht" });
  await buchung.locator("summary").click();
  await expect(buchung.getByRole("row")).toHaveText([
    /Konto\s*Bezeichnung\s*Soll\s*Haben/,
    /^4920\s*Telefon\s*38,57\s€$/,
    /^1576\s*Vorsteuer 19\s%\s*7,33\s€$/,
    /^1600\s*Verbindlichkeiten aus Lieferungen und Leistungen\s*45,90\s€$/,
    /^Summe\s*45,90\s€\s*45,90\s€$/,
  ]);
  await expect(buchung.getByRole("status")).toHaveText(/^SKR0[34], 3 Zeilen$/);
  await axe();
  // Am Handy scrollt die Tabelle in der Karte, statt die Seite zu verbreitern
  await page.setViewportSize({ width: 320, height: 800 });
  await innerhalb(buchung.locator(".buchungszeilen"), buchung);
  await page.setViewportSize(breite);
  // Eine Änderung rechnet neu
  await nettoEintragen(page, "40,00");
  await expect(buchung.getByRole("row").nth(1)).toHaveText(/^4920\s*Telefon\s*40,00\s€$/);
  await nettoEintragen(page, "38,57");
  await expect(buchung.getByRole("row").nth(1)).toHaveText(/^4920\s*Telefon\s*38,57\s€$/);
  // Zugeklappt fragt die Vorschau nicht mehr: Die nächste Anfrage ist das Speichern
  await buchung.locator("summary").click();
  await expect(buchung.locator("details")).not.toHaveAttribute("open");

  // Gespeichert und neu geladen: Der korrigierte Satz kommt nicht wieder, die Steuer steht bei 19 %
  const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Speichern" }).click();
  expect((await gespeichert).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Speichern" })).toBeDisabled();
  await page.reload();
  await warteAufHydrierung(page);
  await expect(steuerLautBeleg(page, "19")).toHaveValue("7,33");
  await expect(steuerLautBeleg(page, "7")).toHaveCount(0);
  // Offen gespeichert bleibt „So wird gebucht“ offen und zeigt den gespeicherten Stand
  await buchung.locator("summary").click();
  await nettoEintragen(page, "40,00");
  await expect(buchung.getByRole("row").nth(1)).toHaveText(/^4920\s*Telefon\s*40,00\s€$/);
  // Nach dem Speichern setzt das Formular mit den neuen Werten neu auf (#1824): erst danach zählt, ob der Abschnitt offen ist
  await buchung.locator("details").evaluate((d) => d.setAttribute("data-vor-dem-speichern", ""));
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("button", { name: "Speichern" })).toBeDisabled();
  await expect(buchung.locator("details[data-vor-dem-speichern]")).toHaveCount(0);
  await expect(buchung.locator("details")).toHaveAttribute("open");
  await expect(buchung.getByRole("row").nth(1)).toHaveText(/^4920\s*Telefon\s*40,00\s€$/);
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Review: Satz an der Position korrigiert, nach Speichern und Neuladen dieselben Zeilen ohne Position (#1975)", async ({ browser }) => {
  // Wie nach der KI-Auslesung: Position und Beträge zu 7 % mit 2,70 € gelesener Steuer; der Beleg weist 19 % aus
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "funknetz-position.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Funknetz Mobil GmbH Position") }]);
  await expect(page.getByText("funknetz-position.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /funknetz-position\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop()!;
  await page.getByLabel("Lieferant", { exact: true }).fill("Funknetz Mobil GmbH");
  await page.getByLabel("Belegdatum").fill(day(-5));
  await waehleKategorie(kategorieFeld(page, 1), "telefon");
  await pickTaxRate(satzFeld(page), "7");
  await nettoEintragen(page, "38,57");
  const speichern = async () => {
    const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Speichern" }).click();
    expect((await gespeichert).ok()).toBe(true);
    await expect(page.getByRole("button", { name: "Speichern" })).toBeDisabled();
  };
  await speichern();
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await sql`update documents set extracted_by = 'ki', extraction = ${sql.json({ lautBeleg: { gesamt: 4_127, steuer: { 700: 270 }, zeilen: false } })} where id = ${id}`;
  } finally {
    await sql.end();
  }
  await page.reload();
  await warteAufHydrierung(page);
  const karte = positionsKarte(page);
  await expect(steuerLautBeleg(page, "7")).toHaveValue("2,70");

  // Der Satz der Position wird auf 19 % korrigiert: so viele Zeilen ohne Position wie danach im Formular stehen
  await pickTaxRate(satzFeld(page), "19");
  await expect(steuerLautBeleg(page, "19")).toBeVisible();
  const ohnePosition = await karte
    .locator(".banner")
    .getByText(/hat keine Position$/)
    .count();

  // Gespeichert und neu geladen: dasselbe Formular, Buchen hält nicht an einem Satz an, der vorher nicht da war
  await speichern();
  await page.reload();
  await warteAufHydrierung(page);
  await expect(steuerLautBeleg(page, "19")).toBeVisible();
  await expect(karte.locator(".banner").getByText(/hat keine Position$/)).toHaveCount(ohnePosition);
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Beleg mit § 13b und zwei Kategorien: Steuer aus dem Netto, Erwerb nur mit einer Kategorie (#508, #1975)", async ({ browser }) => {
  // Erfundene Sammelrechnung (#508): 200 € Gebühren und 50 € Werbung zu 19 % nach § 13b, 47,50 € Steuer
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "gebuehren.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Beispiel Payments Ltd.") }]);
  await expect(page.getByText("gebuehren.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /gebuehren\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  await page.getByLabel("Lieferant", { exact: true }).fill("Beispiel Payments Ltd.");
  await page.getByLabel("Belegdatum").fill(day(-5));
  await waehleKategorie(kategorieFeld(page, 1), "geldverkehr");
  await nettoEintragen(page, "250,00");

  // Erwerb bucht nur eine Kategorie: Das steht am Knopf
  await umsatzsteuerWaehlen(page, "ig_erwerb");
  await expect(page.getByText("Mit innergemeinschaftlichem Erwerb bucht Haben alle Positionen auf eine Kategorie. Mehrere gehen noch nicht.")).toBeVisible();

  await umsatzsteuerWaehlen(page, "eu");
  const steuer13b = summenWert(page, /von dir geschuldet/);
  await expect(steuer13b).toHaveText(/^47,50\s€$/);
  await nettoEintragen(page, "200,00");
  await positionHinzufuegen(page);
  await expect(kategorieFeld(page, 2)).toHaveValue(kategorieName("geldverkehr"));
  await waehleKategorie(kategorieFeld(page, 2), "werbung");
  await nettoEintragen(page, "50,00", 2);
  await expect(steuer13b).toHaveText(/^47,50\s€$/);
  await expect(summenWert(page, /^Zu zahlen/)).toHaveText(/^250,00\s€$/);

  const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Speichern" }).click();
  expect((await gespeichert).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Speichern" })).toBeDisabled();
  await page.reload();
  await warteAufHydrierung(page);
  await expect(kategorieFeld(page, 2)).toHaveValue(kategorieName("werbung"));
  await expect(page.getByText(/Vor dem Buchen/)).toHaveCount(0);
  await expect(page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true })).toBeEnabled();
  // Nicht buchen: Buchung, Voranmeldung, EÜR und DATEV prüfen die Integrationstests in server/modules/belege/splits-13b.test.ts
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Beleg am Handy: Beträge sind auch mit 16 px Schrift ganz zu lesen", async ({ browser }) => {
  const context = await browser.newContext({
    storageState: await page.context().storageState(),
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const handy = await context.newPage();
  await gehe(handy, "/belege");
  await handy
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "handy-betraege.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Bürohaus Nord GmbH") }]);
  await expect(handy.getByText("handy-betraege.jpg: abgelegt.")).toBeVisible();
  await handy
    .getByRole("link", { name: /handy-betraege\.jpg/ })
    .first()
    .click();
  await handy.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(handy);

  /** Felder, deren Inhalt breiter ist als das Feld: Beim Betrag wären die letzten Ziffern nicht zu sehen */
  const abgeschnitten = (selektor: string) =>
    handy
      .locator(selektor)
      .evaluateAll((felder) =>
        (felder as HTMLInputElement[]).filter((f) => f.scrollWidth > f.clientWidth + 1).map((f) => `${f.value}: ${f.scrollWidth} > ${f.clientWidth}`),
      );

  // Am Handy stehen die Felder einer Position im Blatt, das ihr Knopf öffnet; die Summen bleiben in der Karte
  const blatt = ".position-blatt input[inputmode='decimal']";
  const summen = ".beleg-summen input[inputmode='decimal']";
  await positionOeffnen(handy, 1);
  await waehleKategorie(kategorieFeld(handy, 1), "wareneinkauf");
  await bruttoFeld(handy).fill("1.234,56");
  expect.soft(await abgeschnitten(blatt), "Betrag im Blatt").toEqual([]);
  await blattFertig(handy);
  await steuerLautBeleg(handy, "19").fill("197,11");
  await gesamtLautBeleg(handy).fill("12.345,67");
  expect.soft(await abgeschnitten(summen), "Summen").toEqual([]);
  // „Position hinzufügen“ öffnet gleich das Blatt der neuen Position
  await positionHinzufuegen(handy);
  await expect(positionBlatt(handy)).toHaveAccessibleName("Position 2");
  await bruttoFeld(handy, 2).fill("10.000,00");
  expect.soft(await abgeschnitten(blatt), "Betrag der zweiten Position im Blatt").toEqual([]);
  // Auch auf dem kleinsten Handy (320 px, Touch-Knöpfe): Betrag und Satz stehen dann untereinander
  await handy.setViewportSize({ width: 320, height: 844 });
  expect.soft(await abgeschnitten(blatt), "Betrag im Blatt bei 320 px").toEqual([]);
  await blattFertig(handy);
  expect.soft(await abgeschnitten(summen), "Summen bei 320 px").toEqual([]);
  // Die Knöpfe der Positionen zeigen die Beträge ganz
  const knoepfe = await handy
    .locator(".position-knopf .knopf-betrag")
    .evaluateAll((spans) => spans.filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent));
  expect.soft(knoepfe, "Beträge in den Knöpfen bei 320 px").toEqual([]);
  await expect(positionKnopf(handy, 2)).toContainText("10.000,00");

  // Nicht buchen: Die folgenden Tests zählen die Belege und Auswertungen
  await belegLoeschen(handy);
  await handy.waitForURL(/\/belege(\?.*)?$/);
  await context.close();
});

// Breit wird der Belegeditor kompakter; Kontrollkästchen schrumpfen dabei nur mit Maus, das Tablet quer behält 44px (#2111)
test("Beleg am Tablet quer: Kontrollkästchen bleiben 44px hoch, mit Maus 28px", async ({ browser }) => {
  const storageState = await page.context().storageState();
  const viewport = { width: 1366, height: 1024 };
  const tablet = await browser.newContext({ storageState, viewport, hasTouch: true });
  const maus = await browser.newContext({ storageState, viewport });
  const seite = await tablet.newPage();
  try {
    await gehe(seite, "/belege");
    await seite
      .locator("input[type=file][multiple]")
      .setInputFiles([{ name: "tablet-kaestchen.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Bürohaus Nord GmbH") }]);
    await expect(seite.getByText("tablet-kaestchen.jpg: abgelegt.")).toBeVisible();
    await seite
      .getByRole("link", { name: /tablet-kaestchen\.jpg/ })
      .first()
      .click();
    await seite.waitForURL(/belege\/[0-9a-f-]{36}$/);
    await warteAufSeite(seite);
    const hoehen = (p: Page) =>
      p
        .locator("#beleg-form label.checkbox")
        .evaluateAll((zeilen) => zeilen.filter((z) => z.getClientRects().length > 0).map((z) => z.getBoundingClientRect().height));

    expect(await seite.evaluate(() => matchMedia("(pointer: coarse)").matches), "Touch-Gerät").toBe(true);
    // Ein Kontrollkästchen am Beleg: „Erstattet bereits Bezahltes“ an einer Gutschrift über die Bank (das Häkchen
    // „Nach dem Buchen …“ gibt es nicht mehr, #1975)
    await bruttoFeld(seite).fill("-10,00");
    await expect(seite.locator("#beleg-form label.checkbox").first()).toBeVisible();
    const touch = await hoehen(seite);
    expect(touch.length).toBeGreaterThan(0);
    expect(Math.min(...touch)).toBeGreaterThanOrEqual(44);

    const mitMaus = await maus.newPage();
    await gehe(mitMaus, seite.url());
    await bruttoFeld(mitMaus).fill("-10,00");
    await expect(mitMaus.locator("#beleg-form label.checkbox").first()).toBeVisible();
    expect(Math.max(...(await hoehen(mitMaus)))).toBeLessThan(44);
  } finally {
    // Nicht buchen: Die folgenden Tests zählen die Belege und Auswertungen; auch nach einem Fehler weg damit
    if (/belege\/[0-9a-f-]{36}$/.test(seite.url())) {
      await belegLoeschen(seite);
      await seite.waitForURL(/\/belege(\?.*)?$/);
    }
    await tablet.close();
    await maus.close();
  }
});

test("Lieferant im Kontaktverzeichnis und im Beleg auswählen", async ({ browser }) => {
  await go("/kontakte/neu");
  await page.getByLabel("Name oder Firma").fill("Hetzner Online GmbH");
  await page.getByLabel("Kunde", { exact: true }).uncheck();
  await page.getByLabel("Lieferant", { exact: true }).check();
  await page.getByLabel("USt-IdNr.").fill("DE812871812");
  await page.getByRole("button", { name: "Kontakt anlegen" }).click();
  await expect(page.getByRole("heading", { name: "Versionen" })).toBeVisible();

  // Filter in der Liste: Lieferanten zeigt ihn, Kunden nicht; im Rechnungseditor steht er nicht zur Auswahl
  await go("/kontakte?rolle=lieferant");
  await expect(page.getByRole("region", { name: "Kontaktliste" })).toContainText("Hetzner Online GmbH");
  await go("/kontakte?rolle=kunde");
  await expect(page.getByRole("region", { name: "Kontaktliste" })).not.toContainText("Hetzner Online GmbH");
  await go("/rechnungen/neu");
  // Nur Kunden in der Suche: Für den Lieferanten bleibt allein das Anlegen
  await page.getByRole("combobox", { name: "Kunde", exact: true }).fill("Hetzner");
  await expect(page.getByText("Kein Kunde passt.")).toBeVisible();
  await expect(trefferliste(page)).toBeHidden();
  await expect(footerAction(page, "„Hetzner“ als neuen Kunden anlegen")).toBeVisible();

  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "hetzner.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Hetzner Online GmbH") }]);
  await expect(page.getByText("hetzner.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /hetzner\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  await lieferantWaehlen(page, "Hetzner Online GmbH · DE812871812");
  // Ein Feld für Name und Kontakt (#1253): keine zweite Suche „Aus den Kontakten“, die gewählte Verknüpfung steht als Hinweis am Feld
  await expect(page.getByLabel("Lieferant", { exact: true })).toHaveValue("Hetzner Online GmbH");
  await expect(page.getByRole("combobox", { name: /Lieferant|Kontakten/ })).toHaveCount(1);
  await expect(page.getByLabel("Aus den Kontakten")).toHaveCount(0);
  await expect(page.getByLabel("Lieferant", { exact: true })).toHaveAccessibleDescription("Aus den Kontakten gewählt.");
  // Name und USt-IdNr. aus dem Kontakt: Die USt-IdNr. liegt in „Steuer und Währung“, deren Überschrift sie zugeklappt zeigt
  await expect(page.locator("details:has(> summary > #steuer-und-waehrung) > summary")).toContainText("USt-IdNr. DE812871812");
  await expect(page.getByLabel(/^USt-IdNr\. des Lieferanten/)).toHaveValue("DE812871812");

  // Lieferant direkt im Beleg anlegen (#330): Name und USt-IdNr. vom Beleg, Rolle Lieferant, Eingaben bleiben
  await page.getByLabel("Rechnungsnummer").fill("H-2026-77");
  const dialog = page.getByRole("dialog", { name: "Neuen Lieferanten anlegen" });
  await neuenLieferantenOeffnen(page);
  await expect(dialog.getByLabel("Name oder Firma")).toHaveValue("Hetzner Online GmbH");
  await expect(dialog.getByLabel("Lieferant", { exact: true })).toBeChecked();
  await expect(dialog.getByLabel("Kunde", { exact: true })).not.toBeChecked();
  // Gleiche USt-IdNr.: Haben bietet den vorhandenen Kontakt an, statt eine Dublette anzulegen
  await expect(dialog.getByRole("status")).toContainText("gibt es schon „Hetzner Online GmbH“");
  await dialog.getByRole("button", { name: "„Hetzner Online GmbH“ wählen" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByLabel("Lieferant", { exact: true })).toHaveValue("Hetzner Online GmbH");

  await neuenLieferantenOeffnen(page);
  await dialog.getByLabel("Name oder Firma").fill("Druckerei Süd GmbH");
  await dialog.getByLabel("USt-IdNr.").fill("");
  await expect(dialog.getByRole("status")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Lieferanten anlegen" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByLabel("Lieferant", { exact: true })).toHaveValue("Druckerei Süd GmbH");
  await expect(page.getByLabel("Lieferant", { exact: true })).toHaveAccessibleDescription("Aus den Kontakten gewählt.");
  await expect(page.getByLabel("Rechnungsnummer")).toHaveValue("H-2026-77");
  // Nicht buchen: Beleg löschen und die Lieferanten archivieren, damit die folgenden Tests unverändert rechnen
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
  for (const name of ["Hetzner Online GmbH", "Druckerei Süd GmbH"]) {
    await go("/kontakte?rolle=lieferant");
    await page.getByRole("link", { name: new RegExp(name) }).click();
    // Reiner Lieferant ohne gebuchten Beleg (#587): Abschnitt für Belege mit Hinweis, keiner für Rechnungen
    await expect(page.getByRole("region", { name: "Ausgaben und Belege", exact: true })).toContainText("Noch keine gebuchten Belege von diesem Kontakt.");
    await expect(page.getByRole("region", { name: "Umsatz und Rechnungen", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Archivieren" }).click();
    await expect(page.getByRole("button", { name: "Wiederherstellen" })).toBeVisible();
  }
});

test("Beleg prüfen: Lieferant im Dialog anlegen speichert den Beleg nicht mit (#1835)", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "kopierwerk.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Kopierwerk Nord GmbH") }]);
  await expect(page.getByText("kopierwerk.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /kopierwerk\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const id = page.url().split("/").pop()!;
  // Vollständig und gespeichert, danach eine Änderung: Ein Absenden des Belegs würde wirklich speichern
  await page.getByLabel("Lieferant", { exact: true }).fill("Kopierwerk Nord GmbH");
  await page.getByLabel("Rechnungsnummer").fill("KN-1");
  await page.getByLabel("Belegdatum").fill(day(-4));
  await waehleKategorie(page.getByLabel("Kategorie"), "telefon");
  await bruttoFeld(page).fill("119,00");
  const speichern = page.getByRole("button", { name: "Speichern", exact: true });
  await speichern.click();
  await expect(speichern).toBeDisabled();
  await page.getByLabel("Rechnungsnummer").fill("KN-2");
  await expect(speichern).toBeEnabled();

  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    const stand = async () => (await sql`select invoice_number, updated_at from documents where id = ${id}`)[0];
    const vorher = await stand();
    expect(vorher?.invoice_number).toBe("KN-1");
    const dialog = page.getByRole("dialog", { name: "Neuen Lieferanten anlegen" });
    await neuenLieferantenOeffnen(page);
    await expect(dialog.getByLabel("Name oder Firma")).toHaveValue("Kopierwerk Nord GmbH");
    const aufrufe = serverAufrufe(page);
    await dialog.getByRole("button", { name: "Lieferanten anlegen" }).click();
    await expect(dialog).toBeHidden();
    await aufrufe.fertig();
    // Der neue Kontakt steht im Feld, die Änderung bleibt ungespeichert: Das Absenden im Dialog erreicht das Belegformular nicht
    await expect(page.getByLabel("Lieferant", { exact: true })).toHaveAccessibleDescription("Aus den Kontakten gewählt.");
    await expect(page.getByLabel("Rechnungsnummer")).toHaveValue("KN-2");
    await expect(speichern).toBeEnabled();
    expect(await stand()).toEqual(vorher);
  } finally {
    await sql.end();
  }

  // Nicht buchen: Beleg löschen und den Lieferanten archivieren, damit die folgenden Tests unverändert rechnen
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
  await go("/kontakte?rolle=lieferant");
  await page.getByRole("link", { name: /Kopierwerk Nord GmbH/ }).click();
  await page.getByRole("button", { name: "Archivieren" }).click();
  await expect(page.getByRole("button", { name: "Wiederherstellen" })).toBeVisible();
});

test("Dauerbeleg: Lieferanten suchen und direkt anlegen, ohne die Eingaben zu verlieren", async () => {
  await go("/kontakte/neu");
  await page.getByLabel("Name oder Firma").fill("Suchfirma Nord GmbH");
  await page.getByLabel("Kunde", { exact: true }).uncheck();
  await page.getByLabel("Lieferant", { exact: true }).check();
  await page.getByLabel("Ort").fill("Kiel");
  await page.getByLabel("Lieferantennummer", { exact: true }).fill("L-4711");
  await page.getByRole("button", { name: "Kontakt anlegen" }).click();
  await expect(page.getByRole("heading", { name: "Versionen" })).toBeVisible();

  // Ein Kunde mit USt-IdNr.: Wer ihn als Lieferanten anlegen will, bekommt einen Hinweis, aber keine Wahl
  await go("/kontakte/neu");
  await page.getByLabel("Name oder Firma").fill("Kundenfirma Ost AG");
  await page.getByLabel("USt-IdNr.").fill("DE234567894");
  await page.getByRole("button", { name: "Kontakt anlegen" }).click();
  await expect(page.getByRole("heading", { name: "Versionen" })).toBeVisible();

  await go("/dauerbelege/neu");
  await page.getByLabel("Bezeichnung").fill("Wartung Server");
  // Ein Feld für Name und Kontakt wie am Beleg (#1253, #355)
  const kontakte = page.getByRole("combobox", { name: "Lieferant", exact: true });
  // Gesucht wird auch nach der Lieferantennummer; die Zeile zeigt Nummer und Ort
  await kontakte.fill("L-4711");
  // Ein Treffer; das Anlegen steht in der Fußzeile, nicht unter den Optionen
  await expect(trefferliste(page).getByRole("option")).toHaveCount(1);
  await expect(footerAction(page, "„L-4711“ als neuen Lieferanten anlegen")).toBeVisible();
  await expect(trefferliste(page).getByRole("option").first()).toContainText("Suchfirma Nord GmbH");
  await expect(trefferliste(page).getByRole("option").first()).toContainText("L-4711 · Kiel");
  await trefferliste(page).getByRole("option").first().click();
  await expect(kontakte).toHaveValue("Suchfirma Nord GmbH");
  await expect(kontakte).toHaveAccessibleDescription("Aus den Kontakten gewählt.");

  // Der getippte Name geht in den Dialog; nach dem Speichern ist der neue Lieferant gewählt
  await neuenLieferantenOeffnen(page, "Neufirma Süd");
  const dialog = page.getByRole("dialog", { name: "Neuen Lieferanten anlegen" });
  await expect(dialog.getByLabel("Name oder Firma")).toHaveValue("Neufirma Süd");
  await expect(dialog.getByLabel("Lieferant", { exact: true })).toBeChecked();
  await expect(dialog.getByLabel("Kunde", { exact: true })).not.toBeChecked();
  // Gleiche USt-IdNr. wie bei einem Kunden, auch mit Leerzeichen: Der Server findet ihn unter allen Kontakten. Er ist kein
  // Lieferant, also nur der Hinweis mit Link; ihn als Lieferanten zu wählen gäbe es nicht
  await dialog.getByLabel("USt-IdNr.").fill("de 234 567 894");
  await expect(dialog.getByRole("status")).toContainText("gibt es schon „Kundenfirma Ost AG“ (Kunde)");
  await expect(dialog.getByRole("link", { name: "„Kundenfirma Ost AG“ öffnen" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "„Kundenfirma Ost AG“ wählen" })).toHaveCount(0);
  await dialog.getByLabel("USt-IdNr.").fill("");
  await expect(dialog.getByRole("status")).toHaveCount(0);
  await dialog.getByLabel("Ort").fill("Köln");
  await dialog.getByRole("button", { name: "Lieferanten anlegen" }).click();
  await expect(dialog).toBeHidden();
  await expect(kontakte).toHaveValue("Neufirma Süd");
  await expect(kontakte).toHaveAccessibleDescription("Aus den Kontakten gewählt.");
  await expect(page.getByLabel("Bezeichnung")).toHaveValue("Wartung Server");
  // Der Dialog schickt das Formular nicht ab: Es steht noch auf der Seite „Neuer Dauerbeleg“
  await expect(page).toHaveURL(/\/dauerbelege\/neu$/);

  // Nicht speichern; die Lieferanten archivieren, damit die folgenden Tests unverändert rechnen
  for (const name of ["Suchfirma Nord GmbH", "Neufirma Süd", "Kundenfirma Ost AG"]) {
    await go("/kontakte");
    await page.getByRole("link", { name: new RegExp(name) }).click();
    await page.getByRole("button", { name: "Archivieren" }).click();
    await expect(page.getByRole("button", { name: "Wiederherstellen" })).toBeVisible();
  }
});

test("Seiten mit den Daten dieses Abschnitts ohne axe-Verstöße", async () => {
  await ohneAxeVerstoesse(page, ["/belege"]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});
