import { betragFeld, kopfAktion, nachweisWaehlen, satzFeld as dauerSatz, satzWaehlen } from "./dauerbeleg.ts";
import { kategorieName, waehleKategorie } from "./kategorie.ts";
import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Locator, type Page, type Route, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { day, YEAR } from "./daten.ts";
import { type Durchlauf, databaseUrlFuer } from "./durchlaeufe.ts";
import {
  bestaetigen,
  durchlaufSeite,
  weitereAngabenOeffnen,
  ohneAxeVerstoesse,
  trefferliste,
  ueberSchnellsuche,
  belegLoeschen,
  belegMenue,
} from "./einrichtung.ts";
import { optionList } from "./pick-option.ts";
import { LAPTOP, sichtbar } from "./kopfzeile.ts";
import { abzugEinspielen } from "./abzug.ts";
import { receiptJpeg } from "./belegbild.ts";
import { gehe, mitServerAufrufen, warteAufHydrierung, warteAufSeite } from "./warten.ts";
import { eingabeNachAktion, fokusNachFehlschlag, gesperrtBisNeuGeladen, kurzNacheinanderSpeichern } from "./felder-sperre.ts";
import { pickTaxRate } from "./pick-tax-rate.ts";
import {
  aufBrutto,
  bezahlungWaehlen,
  blattFertig,
  bruttoFeld,
  kategorieFeld,
  nettoEintragen,
  nettoFeld,
  positionBlatt,
  positionHinzufuegen,
  positionOeffnen,
  positionsKarte,
  satzFeld,
  steuerLautBeleg,
  summenWert,
  umsatzsteuerFeld,
  umsatzsteuerWaehlen,
} from "./beleg-positionen.ts";

/**
 * Abschnitt von belege-steuern (#1742) mit eigenem Server und eigener Datenbank, parallel zu den anderen Abschnitten:
 * Belege erfassen und prüfen: Fehler beim Speichern, Beleg wechseln, Kategorie per Suche, Privatanteil, Dauerbelege,
 * die Abschnitte unter den Positionen und das Verlassen eines Belegs mit Änderungen. Beginnt mit dem Abzug nach
 * Einrichtung und Steuerdaten in belege-steuern.spec.ts (e2e/abzug.ts).
 */

const DURCHLAUF = "belege-steuern-belege" satisfies Durchlauf;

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

test("Beleg prüfen: Ein Fehler beim Speichern rollt unter den stehenden Kopf in den Blick (#356)", async ({ browser }) => {
  const vorher = page.viewportSize();
  await page.setViewportSize(LAPTOP);
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "meldung.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Funknetz Mobil GmbH") }]);
  await expect(page.getByText("meldung.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /meldung\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  await page.getByLabel("Lieferant", { exact: true }).fill("Funknetz Mobil GmbH");
  await page.getByLabel("Rechnungsnummer").fill("MF-0816");
  await page.getByLabel("Belegdatum").fill(day(-9));
  await waehleKategorie(page.getByLabel("Kategorie"), "telefon");
  await nettoEintragen(page, "38,57");
  // Unten auf der Seite: Gespeichert wird im stehenden Kopf, die Meldung steht über dem Formular (#1975)
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(200);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const abbrechen = (route: Route) => (route.request().method() === "POST" ? route.abort() : route.continue());
  await page.route(/_serverFn/, abbrechen);
  await page.locator(".page-head").getByRole("button", { name: "Speichern" }).click();
  await sichtbar(page.locator("#beleg-form .banner-danger"));
  await page.unroute(/_serverFn/, abbrechen);
  // Der Beleg gehört nur diesem Test: die folgenden zählen die offenen Belege
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
  if (vorher) await page.setViewportSize(vorher);
});

test("Beleg wechseln: J/K, Pfeiltasten und Wischen springen zum Nachbarn, ungespeicherte Änderungen fragen erst nach", async ({ browser }) => {
  await go("/belege");
  // Verschiedene Bilder, sonst legt Haben den zweiten Beleg nicht doppelt ab
  for (const [name, titel] of [
    ["wechsel-1.jpg", "Funknetz Mobil GmbH"],
    ["wechsel-2.jpg", "Bürobedarf Nord GmbH"],
  ] as const) {
    await page.locator("input[type=file][multiple]").setInputFiles([{ name, mimeType: "image/jpeg", buffer: await receiptJpeg(browser, titel) }]);
    await expect(page.getByText(`${name}: abgelegt.`)).toBeVisible();
  }
  // Ohne Belegdatum steht der zuletzt hochgeladene oben in der Liste
  await page
    .getByRole("link", { name: /wechsel-2\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const datei = page.locator(".page-head .eyebrow");
  const position = page.getByRole("group", { name: "Zwischen Belegen wechseln" }).locator(".small");
  const ueberschrift = page.locator(".page-head h1");
  await expect(datei).toContainText("wechsel-2.jpg");
  await expect(position).toHaveText(/^1 von /);
  for (const [taste, ziel] of [
    ["j", "wechsel-1.jpg"],
    ["k", "wechsel-2.jpg"],
    ["ArrowRight", "wechsel-1.jpg"],
    ["ArrowLeft", "wechsel-2.jpg"],
  ] as const) {
    await ueberschrift.click();
    await page.keyboard.press(taste);
    await expect(datei).toContainText(ziel);
  }
  await expect(position).toHaveText(/^1 von /);

  // Am Handy: nach links wischen zum nächsten, nach rechts zum vorigen Beleg
  const wischen = (dx: number) =>
    ueberschrift.evaluate((el, dx) => {
      const punkt = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 200 });
      el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [punkt(200)] }));
      el.dispatchEvent(new TouchEvent("touchend", { bubbles: true, changedTouches: [punkt(200 + dx)] }));
    }, dx);
  await wischen(-120);
  await expect(datei).toContainText("wechsel-1.jpg");
  await expect(position).toHaveText(/^2 von /);
  await wischen(120);
  await expect(datei).toContainText("wechsel-2.jpg");

  // Im Eingabefeld bleibt „j“ ein Buchstabe; danach fragt der Wechsel erst nach (Abbrechen: „Beleg wechseln mit Änderungen“)
  const nummer = page.getByLabel("Rechnungsnummer");
  await nummer.press("j");
  await expect(nummer).toHaveValue("j");
  await expect(datei).toContainText("wechsel-2.jpg");
  // Esc führt zur Liste, erst nach der Rückfrage
  await ueberschrift.click();
  await page.keyboard.press("Escape");
  await bestaetigen(page, "Ohne Speichern wechseln");
  await page.waitForURL(/\/belege(\?.*)?$/);

  // Die Belege gehören nur diesem Test: die folgenden zählen die offenen Belege. Nach dem Löschen geht es zum nächsten offenen
  await page
    .getByRole("link", { name: /wechsel-2\.jpg/ })
    .first()
    .click();
  for (const ziel of ["wechsel-2.jpg", "wechsel-1.jpg"]) {
    await expect(datei).toContainText(ziel);
    await belegLoeschen(page);
  }
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Beleg prüfen: Kategorie per Suche wählen, auch ohne Umlaute, mit Tastatur und ohne Treffer", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "kategoriesuche.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Funknetz Mobil GmbH") }]);
  await expect(page.getByText("kategoriesuche.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /kategoriesuche\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const kategorie = page.getByLabel("Kategorie");
  // Ein Klick zeigt die ganze Liste, Tippen grenzt sie ein; „burobedarf“ findet auch „Bürobedarf“
  await kategorie.click();
  await expect(trefferliste(page).getByRole("option")).not.toHaveCount(1);
  await kategorie.fill("burobedarf");
  // Der Treffer nennt neben dem Namen die Gruppe (#1253)
  await expect(trefferliste(page).getByRole("option")).toHaveText([/^Bürobedarf \([0-9]{4}\)\s*Büro und IT$/]);
  await kategorie.press("Enter");
  await expect(kategorie).toHaveValue(kategorieName("buero"));
  // Pfeiltasten bewegen durch die Treffer, Enter übernimmt den markierten (der erste ist vorgewählt)
  await kategorie.fill("kfz");
  await kategorie.press("ArrowDown");
  await kategorie.press("Enter");
  await expect(kategorie).toHaveValue(kategorieName("kfzReparatur"));
  // Escape schließt die Liste; wer dann weitergeht, behält die bisherige Kategorie
  await kategorie.fill("hosting");
  await expect(trefferliste(page)).toBeVisible();
  await kategorie.press("Escape");
  await expect(trefferliste(page)).toBeHidden();
  await page.keyboard.press("Tab");
  await expect(kategorie).toHaveValue(kategorieName("kfzReparatur"));
  // Tab übernimmt den ersten Treffer, wie bei Kontakt und Artikel
  await kategorie.fill("telefon");
  await kategorie.press("Tab");
  await expect(kategorie).toHaveValue(kategorieName("telefon"));
  // Stichwörter, die nicht im Namen stehen („Karton“, „Eingangsfracht“, „Einfuhrzoll“, „Müll“), prüft CategoryCombobox.test.ts
  // Mehrere Wörter in beliebiger Reihenfolge, gewählt per Klick
  await kategorie.fill("leasing kfz");
  await trefferliste(page).getByRole("option", { name: "Kfz: Leasing" }).click();
  await expect(kategorie).toHaveValue(kategorieName("kfzLeasing"));
  // Ohne Treffer sagt die Liste es; wer die Eingabe stehen lässt, behält die bisherige Kategorie
  await kategorie.fill("xyz");
  await expect(page.getByText("Keine Treffer")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(kategorie).toHaveValue(kategorieName("kfzLeasing"));
  // Ein geleertes Feld nimmt die Kategorie weg
  await kategorie.fill("");
  await page.keyboard.press("Tab");
  await expect(kategorie).toHaveValue("");
  // Der Beleg gehört nur diesem Test: die folgenden zählen die offenen Belege
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Beleg prüfen: Die Wahl der Kategorie schlägt die Privatanteil-Vorgabe vor, „Position hinzufügen“ übernimmt sie (#2274)", async ({ browser }) => {
  const vorgabe = async (anteil: string) => {
    await go("/einstellungen");
    const firma = page.getByRole("form", { name: "Firmendaten" });
    // Der Abschnitt ist nach dem Laden zu (#1253)
    await firma.getByRole("heading", { name: "Privatanteile", exact: true }).click();
    await firma.getByLabel("Privatanteil Telefon in %").fill(anteil);
    await mitServerAufrufen(page, () => firma.getByRole("button", { name: "Speichern" }).click());
    await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();
  };
  await vorgabe("20");
  try {
    await go("/belege");
    await page
      .locator("input[type=file][multiple]")
      .setInputFiles([{ name: "privatanteil.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Funknetz Mobil GmbH") }]);
    await expect(page.getByText("privatanteil.jpg: abgelegt.")).toBeVisible();
    await page
      .getByRole("link", { name: /privatanteil\.jpg/ })
      .first()
      .click();
    await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
    await page.locator("#beleg-form").waitFor();
    const karte = positionsKarte(page);
    const kategorie = kategorieFeld(page);
    const vorschlag = karte.getByRole("group", { name: /^Vorschlag Privatanteil/ });
    const privat = karte.getByLabel("Prozent privat Position 1", { exact: true });
    // Bürobedarf hat keine Vorgabe, Telefon eine: Haben schlägt sie vor, eingetragen ist sie damit noch nicht
    await waehleKategorie(kategorie, "buero");
    await expect(vorschlag).toHaveCount(0);
    await waehleKategorie(kategorie, "telefon");
    await expect(vorschlag).toContainText("Telefon nutzt man oft auch privat, laut Firmendaten zu 20 %.");
    await expect(privat).toHaveCount(0);
    // „Nur betrieblich“ blendet den Vorschlag für diese Position aus; dieselbe Kategorie noch einmal bringt ihn nicht zurück
    await vorschlag.getByRole("button", { name: "Nur betrieblich", exact: true }).click();
    await expect(vorschlag).toHaveCount(0);
    await expect(bruttoFeld(page)).toBeFocused();
    await waehleKategorie(kategorie, "telefon");
    await expect(vorschlag).toHaveCount(0);
    // Eine andere Kategorie und zurück schlägt wieder vor; angenommen steht „davon privat“ mit 20 % unter der Position
    await waehleKategorie(kategorie, "buero");
    await waehleKategorie(kategorie, "telefon");
    await vorschlag.getByRole("button", { name: "Privatanteil 20 %", exact: true }).click();
    await expect(privat).toHaveValue("20");
    await expect(privat).toBeFocused();
    await bruttoFeld(page).fill("34,99");
    // 20 % von 34,99 € sind 7,00 € (6,998 kaufmännisch gerundet)
    const privatBetrag = karte.getByLabel("Privat brutto Position 1 in Euro", { exact: true });
    await expect(privatBetrag).toHaveValue("7,00");
    // Die Namen über den Feldern sind ein <label> wie bei Kategorie und Betrag: Ein Klick darauf setzt den Fokus ins Feld
    await karte.locator("label", { hasText: /^Privat brutto$/ }).click();
    await expect(privatBetrag).toBeFocused();
    await karte.locator("label", { hasText: /^Prozent$/ }).click();
    await expect(privat).toBeFocused();
    // Abspalten geht nur einmal: Im Menü ist der Punkt gesperrt und sagt warum
    await karte.getByRole("button", { name: "Mehr zu Position 1", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: /^Privatanteil abspalten/ })).toBeDisabled();
    await expect(page.getByRole("menuitem", { name: /^Privatanteil abspalten/ })).toContainText("Steht schon als Zeile darunter");
    await page.keyboard.press("Escape");
    // „Position hinzufügen“ übernimmt Kategorie und Privatanteil der vorigen Position (Wunsch aus #2275)
    await positionHinzufuegen(page);
    await expect(kategorieFeld(page, 2)).toHaveValue(kategorieName("telefon"));
    await expect(karte.getByLabel("Prozent privat Position 2", { exact: true })).toHaveValue("20");
    // Das Kreuz entfernt nur den Privatanteil; der Fokus geht auf das Menü der Position, dort lässt er sich wieder abspalten
    await karte.getByRole("button", { name: "Privatanteil Position 1 entfernen", exact: true }).click();
    await expect(privat).toHaveCount(0);
    await expect(karte.getByRole("button", { name: "Mehr zu Position 1", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Privatanteil abspalten", exact: true }).click();
    await expect(privat).toHaveValue("20");
    // Leer sagt das Feld darunter, was hineingehört; mehr als zwei Nachkommastellen meldet es beim Verlassen, nicht erst beim
    // Speichern, und die Eingabe bleibt stehen (#2623)
    const feldHinweis = karte.getByText("Der private Anteil mit höchstens zwei Nachkommastellen, etwa 81,63.");
    await expect(feldHinweis).toHaveCount(0);
    await privat.fill("");
    await expect(feldHinweis).toBeVisible();
    // Am Handy braucht das Feld eine Tastatur mit Komma
    await expect(privat).toHaveAttribute("inputmode", "decimal");
    await expect(privat).toHaveAccessibleDescription("Der private Anteil mit höchstens zwei Nachkommastellen, etwa 81,63.");
    await privat.fill("81,6339");
    await privat.press("Tab");
    await expect(privat).toHaveAttribute("aria-invalid", "true");
    await expect(privat).toHaveAccessibleDescription("Höchstens zwei Nachkommastellen. Betrieblich 18,37 %, privat 81,63 %.");
    await expect(privat).toHaveValue("81,6339");
    await expect(feldHinweis).toHaveCount(0);
    // Die Meldung beim Verlassen wird angesagt, nicht erst beim Zurückkehren ins Feld
    await expect(karte.getByRole("alert")).toHaveText("Höchstens zwei Nachkommastellen. Betrieblich 18,37 %, privat 81,63 %.");
    // Auch mit der Meldung am Feld barrierefrei (#2623); die axe-Läufe weiter unten sehen nur den gültigen Stand
    const mitMeldung = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
    expect(mitMeldung.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    // Beim Korrigieren sagt der Screenreader nichts mitten ins Tippen, erst das nächste Verlassen wieder
    await privat.fill("81,6339x");
    await expect(karte.getByText("Trag den Privatanteil als Wert von 0,01 bis 99,99 ein.")).toBeVisible();
    await expect(karte.getByRole("alert")).toHaveCount(0);
    await privat.press("Tab");
    await expect(karte.getByRole("alert")).toHaveText("Trag den Privatanteil als Wert von 0,01 bis 99,99 ein.");
    await privat.fill("20");
    await expect(privat).not.toHaveAttribute("aria-invalid", "true");
    // Nach einem gültigen Verlassen meldet das Feld eine neue Eingabe wieder erst beim nächsten Verlassen
    await privat.press("Tab");
    await privat.fill("81,6339");
    await expect(privat).not.toHaveAttribute("aria-invalid", "true");
    await privat.press("Tab");
    await expect(privat).toHaveAttribute("aria-invalid", "true");
    await privat.fill("20");
    // Statt des Prozentsatzes der Betrag (Entwurf R3): Er gilt, wie er eingegeben ist, das Prozentfeld zeigt, was er ergibt
    await karte.getByRole("button", { name: "Position 2 entfernen", exact: true }).click();
    await privatBetrag.fill("14,00");
    await expect(privat).toHaveValue("40");
    await privatBetrag.fill("15,00");
    await expect(privat).toHaveValue("42,87");
    await expect(karte.getByText("Gilt als Betrag, kein ganzer Prozentsatz. Ein Prozentsatz rechnet ihn neu.")).toBeVisible();
    // Über dem Brutto der Position: Speichern meldet es am Feld
    await privatBetrag.fill("40,00");
    await page.getByRole("button", { name: "Speichern" }).click();
    await expect(privatBetrag).toHaveAttribute("aria-invalid", "true");
    await expect(privatBetrag).toHaveAccessibleDescription(/unter 34,99\s€ brutto/);
    await privatBetrag.fill("15,00");
    const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Speichern" }).click();
    expect((await gespeichert).ok()).toBe(true);
    await page.reload();
    await warteAufHydrierung(page);
    await expect(privatBetrag).toHaveValue("15,00");
    await expect(privat).toHaveValue("42,87");
    // Barrierefrei mit der geladenen Privatanteil-Zeile und ihrem Hinweis „Gilt als Betrag“: hell und dunkel, am Desktop und am Handy (#2623)
    const breiteVorher = page.viewportSize();
    // Breite und Modus kommen auch nach einem Verstoß zurück: Sonst hängt das Aufräumen unten am Handy in den
    // Firmendaten fest, und statt des Verstoßes meldet der Test nur die Zeitgrenze
    try {
      for (const modus of ["hell", "dunkel"] as const) {
        if (breiteVorher) await page.setViewportSize(breiteVorher);
        await page.evaluate((m) => localStorage.setItem("haben-modus", m), modus);
        await page.reload();
        await warteAufHydrierung(page);
        await expect(privat).toHaveValue("42,87");
        await expect(karte.getByText("Gilt als Betrag, kein ganzer Prozentsatz. Ein Prozentsatz rechnet ihn neu.")).toBeVisible();
        for (const width of [1280, 375]) {
          await page.setViewportSize({ width, height: 900 });
          // Am Handy steht die Zeile im Blatt der Position (#1975)
          const handy = width < 640;
          if (handy) {
            await positionOeffnen(page, 1);
            await expect(positionBlatt(page).getByText("Gilt als Betrag, kein ganzer Prozentsatz. Ein Prozentsatz rechnet ihn neu.")).toBeVisible();
          }
          // Nur die Positionskarte bzw. das Blatt: Ein Verstoß irgendwo sonst auf der Belegseite soll diesen Test nicht mit
          // derselben Meldung fallen lassen
          const { violations } = await new AxeBuilder({ page })
            .include(handy ? ".position-blatt" : ".positionen-karte")
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
            .analyze();
          expect(
            violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
            `Privatanteil-Zeile, ${modus}, ${width} px`,
          ).toEqual([]);
          // Dieselbe Zeile mit der Meldung am Prozentfeld: Ihre Farbe (`--danger-ink`) muss in beiden Modi und Breiten genug Kontrast haben
          const bereich = handy ? positionBlatt(page) : karte;
          const feld = bereich.getByLabel("Prozent privat Position 1", { exact: true });
          await feld.fill("81,6339");
          await feld.press("Tab");
          await expect(feld).toHaveAttribute("aria-invalid", "true");
          await expect(bereich.getByRole("alert")).toHaveText("Höchstens zwei Nachkommastellen. Betrieblich 18,37 %, privat 81,63 %.");
          const mitMeldungAxe = await new AxeBuilder({ page })
            .include(handy ? ".position-blatt" : ".positionen-karte")
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
            .analyze();
          expect(
            mitMeldungAxe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
            `Privatanteil-Zeile mit Meldung am Prozentfeld, ${modus}, ${width} px`,
          ).toEqual([]);
          // Die ungespeicherte Eingabe verwirft das Neuladen (auch das Blatt geht damit zu): Der nächste Durchlauf startet vom
          // gespeicherten Stand, 15,00 € und 42,87 %
          await page.reload();
          await warteAufHydrierung(page);
          // Am Handy liegt das Feld im Blatt; die Karte zeigt es erst wieder nach dem Öffnen im nächsten Durchlauf
          if (!handy) await expect(privat).toHaveValue("42,87");
        }
      }
    } finally {
      if (breiteVorher) await page.setViewportSize(breiteVorher);
      await page.evaluate(() => localStorage.setItem("haben-modus", "hell"));
      await page.reload();
      await warteAufHydrierung(page);
    }
    // Der Beleg gehört nur diesem Test: die folgenden zählen die offenen Belege
    await belegLoeschen(page);
    await page.waitForURL(/\/belege(\?.*)?$/);
  } finally {
    // Die folgenden Tests rechnen ohne Vorgabe
    await vorgabe("");
  }
});

test("Beleg prüfen: Privatanteil nach Fläche über ⋯ nur bei Räumen, gespeichert und wieder geöffnet (#2721)", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "flaeche.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Hausverwaltung Muster") }]);
  await expect(page.getByText("flaeche.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /flaeche\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const karte = positionsKarte(page);
  const menue = karte.getByRole("button", { name: "Mehr zu Position 1", exact: true });
  const nachFlaeche = page.getByRole("menuitem", { name: /^Privatanteil nach Fläche/ });
  // Die Fläche gibt es nur bei Räumen, Miete und Arbeitszimmer: Beim Telefon steht sie nicht im Menü (DESIGN.md, Sonderfälle auf Abruf)
  await waehleKategorie(kategorieFeld(page), "telefon");
  await menue.click();
  await expect(page.getByRole("menuitem", { name: /^Privatanteil abspalten/ })).toBeVisible();
  await expect(nachFlaeche).toHaveCount(0);
  await page.keyboard.press("Escape");
  await waehleKategorie(kategorieFeld(page), "miete");
  await bruttoFeld(page).fill("1.150,00");
  await menue.click();
  await nachFlaeche.click();
  const betrieblich = karte.getByLabel("Betriebliche Fläche Position 1 in Quadratmetern", { exact: true });
  const ganze = karte.getByLabel("Ganze Fläche Position 1 in Quadratmetern", { exact: true });
  await expect(betrieblich).toBeFocused();
  await expect(betrieblich).toHaveAttribute("inputmode", "decimal");
  await betrieblich.fill("14,77");
  await ganze.fill("80,42");
  // Betrieblich aufgerundet, privat der Rest, die Entnahme nach B2 vom Brutto
  const rechnung = karte.getByText("= 18,3661 % betrieblich, aufgerundet auf 18,37 %, privat 81,63 %", { exact: true });
  await expect(rechnung).toBeVisible();
  const entnahmeFeld = karte.getByLabel("Privat brutto Position 1 in Euro", { exact: true });
  await expect(entnahmeFeld).toHaveValue("938,75");
  await expect(entnahmeFeld).toHaveAttribute("readonly", "");
  // Nur eine Zeile je Position: beide Punkte gesperrt mit Grund
  await menue.click();
  await expect(nachFlaeche).toBeDisabled();
  await expect(nachFlaeche).toContainText("Steht schon als Zeile darunter");
  await expect(page.getByRole("menuitem", { name: /^Privatanteil abspalten/ })).toBeDisabled();
  await page.keyboard.press("Escape");
  // Was nicht geht, meldet die Zeile beim Verlassen
  await ganze.fill("14,77");
  await expect(karte.getByRole("alert")).toHaveCount(0);
  await ganze.press("Tab");
  await expect(karte.getByRole("alert")).toHaveText("Die betriebliche Fläche muss kleiner sein als die ganze. Ist alles betrieblich, entferne die Zeile.");
  await expect(ganze).toHaveAttribute("aria-invalid", "true");
  await ganze.fill("80,42");
  await expect(karte.getByRole("alert")).toHaveCount(0);
  const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Speichern" }).click();
  expect((await gespeichert).ok()).toBe(true);
  // Wieder geöffnet steht die Zeile nach Fläche da, nicht „als Betrag“ (#2623)
  await page.reload();
  await warteAufHydrierung(page);
  await expect(betrieblich).toHaveValue("14,77");
  await expect(ganze).toHaveValue("80,42");
  await expect(rechnung).toBeVisible();
  await expect(karte.getByText("Gilt als Betrag", { exact: false })).toHaveCount(0);
  // Die Zeile nach Fläche ohne Verstöße gegen WCAG 2.2 AA
  const { violations } = await new AxeBuilder({ page })
    .include(".position-flaeche")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  // Mit 320 px läuft nichts über: die Felder bleiben in der grauen Fläche, das Kreuz steht darunter neben der Entnahme
  // (WCAG 1.4.10, #355). So schmal ist die Position ein Knopf, die Zeile steht im Blatt (#2846)
  const breiteVorher = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 720 });
  await positionOeffnen(page, 1);
  const blatt = positionBlatt(page);
  const entfernen = blatt.getByRole("button", { name: "Privatanteil nach Fläche Position 1 entfernen", exact: true });
  await expect(entfernen).toBeVisible();
  const flaecheBox = await blatt.locator(".flaeche-block").boundingBox();
  const kreuzBox = await entfernen.boundingBox();
  const ganzeBox = await blatt.getByLabel("Ganze Fläche Position 1 in Quadratmetern", { exact: true }).boundingBox();
  expect(flaecheBox && kreuzBox && ganzeBox).toBeTruthy();
  if (flaecheBox && kreuzBox && ganzeBox) {
    expect(ganzeBox.x + ganzeBox.width).toBeLessThanOrEqual(flaecheBox.x + flaecheBox.width);
    expect(kreuzBox.y).toBeGreaterThanOrEqual(flaecheBox.y + flaecheBox.height);
    expect(kreuzBox.x + kreuzBox.width).toBeLessThanOrEqual(flaecheBox.x + flaecheBox.width + 0.5);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await blattFertig(page);
  if (breiteVorher) await page.setViewportSize(breiteVorher);
  // Das Kreuz entfernt die Zeile; wer einen anderen Betrag will, spaltet neu ab
  await karte.getByRole("button", { name: "Privatanteil nach Fläche Position 1 entfernen", exact: true }).click();
  await expect(betrieblich).toHaveCount(0);
  // Der Beleg gehört nur diesem Test: die folgenden zählen die offenen Belege
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Beleg prüfen: Ein geleertes Kategoriefeld gilt sofort als leer, auch wenn Enter vor dem Verlassen speichert", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "kategorieleer.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Funknetz Mobil GmbH") }]);
  await expect(page.getByText("kategorieleer.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /kategorieleer\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const kategorie = page.getByLabel("Kategorie");
  const speichern = page.getByRole("button", { name: "Speichern", exact: true });
  await waehleKategorie(kategorie, "telefon");
  // Feld leeren und ohne es zu verlassen speichern: das erste Enter schließt die Liste, das zweite schickt das Formular ab
  await kategorie.fill("");
  await kategorie.press("Enter");
  await kategorie.press("Enter");
  await expect(speichern).toBeDisabled();
  await page.reload();
  await warteAufHydrierung(page);
  // Gespeichert ist, was im Feld stand: keine Kategorie, nicht die alte
  await expect(page.getByLabel("Kategorie")).toHaveValue("");
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Beleg prüfen: Nach dem Leeren mit den Pfeilen dieselbe Kategorie markiert, übernimmt Enter sie", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "kategoriepfeil.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Funknetz Mobil GmbH") }]);
  await expect(page.getByText("kategoriepfeil.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /kategoriepfeil\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const kategorie = page.getByLabel("Kategorie");
  await waehleKategorie(kategorie, "telefon");
  await kategorie.fill("");
  // Das leere Feld zeigt alle Kategorien und markiert keine: so lange abwärts, bis Telefon markiert ist
  const telefon = trefferliste(page)
    .getByRole("option")
    .filter({ has: page.getByText(kategorieName("telefon"), { exact: true }) });
  const telefonId = await telefon.getAttribute("id");
  for (let schritt = 0; schritt < 60 && (await kategorie.getAttribute("aria-activedescendant")) !== telefonId; schritt++) {
    await kategorie.press("ArrowDown");
  }
  await expect(kategorie).toHaveAttribute("aria-activedescendant", telefonId!);
  await kategorie.press("Enter");
  await expect(kategorie).toHaveValue(kategorieName("telefon"));
  // Der Beleg gehört nur diesem Test: die folgenden zählen die offenen Belege
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Dauerbeleg: Position hinzufügen übernimmt die Kategorie der letzten und ihren ersten freien Steuersatz (#2952, #355)", async () => {
  await go("/dauerbelege/neu");
  await page.getByLabel("Bezeichnung").fill("Mietvertrag Steuersätze");
  await page.getByLabel("Lieferant", { exact: true }).fill("Hafen Immobilien GmbH");
  const kategorie = page.getByRole("combobox", { name: "Kategorie Position 1" });
  await waehleKategorie(kategorie, "miete");
  await nachweisWaehlen(page, "Gesondert ausgewiesen");
  await betragFeld(page, "Netto", 1).fill("100,00");
  await page.locator("input[type=file]").setInputFiles({ name: "miete.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });
  await page.getByRole("button", { name: "Dauerbeleg anlegen" }).click();
  await page.waitForURL(/\/dauerbelege\/[0-9a-f-]{36}$/);

  await page.getByRole("button", { name: "Position hinzufügen", exact: true }).click();
  // Der Fokus geht in die neue Position (WCAG 2.4.3), sie trägt die Kategorie der letzten
  await expect(page.getByRole("combobox", { name: "Kategorie Position 2" })).toBeFocused();
  await expect(page.getByRole("combobox", { name: "Kategorie Position 2" })).toHaveValue(/^Miete/);
  // Miete trägt 19 % schon an Position 1: Die neue bekommt den ersten freien Satz und bietet 19 % nicht an
  const zweiterSatz = dauerSatz(page, 2);
  await expect(zweiterSatz).toHaveText("7 %");
  await zweiterSatz.click();
  await expect((await optionList(zweiterSatz)).getByRole("option", { name: "19 %", exact: true })).toHaveCount(0);
  await zweiterSatz.press("Escape");
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 2" }), "internet");
  await satzWaehlen(page, 2, "19 %");
  // Entfernen gibt den Fokus an den nächsten Knopf davor (DESIGN.md, Positionen): aus der Mitte an den Mülleimer davor,
  // an der letzten übrigen an ihr ⋯, das jede Position hat (#355)
  await page.getByRole("button", { name: "Position hinzufügen", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Kategorie Position 3" })).toBeFocused();
  await page.getByRole("button", { name: "Position 2 entfernen", exact: true }).click();
  await expect(page.getByRole("button", { name: "Position 1 entfernen", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Position 2 entfernen", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mehr zu Position 1", exact: true })).toBeFocused();
  // Nach dem × der Fläche steht der Fokus wieder auf ⋯ der Position, dort kommt sie wieder hinzu
  await page.getByRole("button", { name: "Mehr zu Position 1", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Privatanteil nach Fläche/ }).click();
  await page.getByRole("button", { name: "Privatanteil nach Fläche Position 1 entfernen", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mehr zu Position 1", exact: true })).toBeFocused();
});

test("Dauerbeleg: Miete und Arbeitszimmer je mit Privatanteil nach Fläche ohne Steuerausweis zu 0 % (#355)", async () => {
  await go("/dauerbelege/neu");
  await page.getByLabel("Bezeichnung").fill("Wohnung mit Büro");
  await page.getByLabel("Lieferant", { exact: true }).fill("Hafen Immobilien GmbH");
  await page.getByLabel("Erster Beleg am").fill(day(30));
  await page
    .locator("input[type=file]")
    .setInputFiles([{ name: "mietvertrag-wohnung.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% Wohnung\n%%EOF\n") }]);
  // Ohne Steuerausweis stehen beide Positionen und ihre Entnahmen zu 0 %; je Position eine Entnahme ist kein doppelter Satz
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 1" }), "miete");
  await betragFeld(page, "Betrag", 1).fill("1.000,00");
  await page.getByRole("button", { name: "Position hinzufügen", exact: true }).click();
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 2" }), "arbeitszimmer");
  await betragFeld(page, "Betrag", 2).fill("200,00");
  for (const nummer of [1, 2]) {
    await page.getByRole("button", { name: `Mehr zu Position ${nummer}`, exact: true }).click();
    await page.getByRole("menuitem", { name: /^Privatanteil nach Fläche/ }).click();
    await page.getByLabel(`Betriebliche Fläche Position ${nummer} in Quadratmetern`, { exact: true }).fill("14,77");
    await page.getByLabel(`Ganze Fläche Position ${nummer} in Quadratmetern`, { exact: true }).fill("80,42");
  }
  await page.getByRole("button", { name: "Dauerbeleg anlegen" }).click();
  await page.waitForURL(/\/dauerbelege\/[0-9a-f-]{36}$/);
  // Wieder geöffnet: beide Flächen da, die Entnahme je Position aus der Fläche
  await expect(page.getByLabel("Ganze Fläche Position 2 in Quadratmetern", { exact: true })).toHaveValue("80,42");
  await expect(page.getByLabel("Privat Position 1 in Euro", { exact: true })).toHaveValue("816,30");
  await expect(page.getByLabel("Privat Position 2 in Euro", { exact: true })).toHaveValue("163,26");
  await kopfAktion(page, "Vorlage löschen");
  await bestaetigen(page, "Vorlage löschen");
  await page.waitForURL(/\/dauerbelege$/);
});

test("Dauerbeleg: Fläche unter „Nicht ausgewiesen“ bleibt nach dem Wechsel zurück zum Steuerausweis an der Miete (#355)", async () => {
  await go("/dauerbelege/neu");
  await page.getByLabel("Bezeichnung").fill("Wohnung Wechsel Ausweis");
  await page.getByLabel("Lieferant", { exact: true }).fill("Hafen Immobilien GmbH");
  await page.getByLabel("Erster Beleg am").fill(day(30));
  await page
    .locator("input[type=file]")
    .setInputFiles([{ name: "mietvertrag-wechsel.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% Wechsel\n%%EOF\n") }]);
  // Steuerfreie Miete zu 0 % und Internet zu 19 %, wie im Review (Thomas)
  await nachweisWaehlen(page, "Gesondert ausgewiesen");
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 1" }), "miete");
  await satzWaehlen(page, 1, "0 %");
  await betragFeld(page, "Netto", 1).fill("1.000,00");
  await page.getByRole("button", { name: "Position hinzufügen", exact: true }).click();
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 2" }), "internet");
  await satzWaehlen(page, 2, "19 %");
  await betragFeld(page, "Netto", 2).fill("100,00");
  // Unter „Nicht ausgewiesen“ die Fläche an der Miete, dann zurück: Die Entnahme folgt dem Satz der Miete
  await nachweisWaehlen(page, "Nicht ausgewiesen");
  await page.getByRole("button", { name: "Mehr zu Position 1", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Privatanteil nach Fläche/ }).click();
  await page.getByLabel("Betriebliche Fläche Position 1 in Quadratmetern", { exact: true }).fill("40");
  await page.getByLabel("Ganze Fläche Position 1 in Quadratmetern", { exact: true }).fill("80");
  await nachweisWaehlen(page, "Gesondert ausgewiesen");
  await expect(dauerSatz(page, 1)).toHaveText("0 %");
  await page.getByRole("button", { name: "Dauerbeleg anlegen" }).click();
  await page.waitForURL(/\/dauerbelege\/[0-9a-f-]{36}$/);
  // Wieder geöffnet: Fläche und Entnahme stehen noch an der Miete
  await expect(page.getByLabel("Ganze Fläche Position 1 in Quadratmetern", { exact: true })).toHaveValue("80");
  await expect(page.getByLabel("Privat netto Position 1 in Euro", { exact: true })).toHaveValue("500,00");
  await expect(dauerSatz(page, 1)).toHaveText("0 %");
  await kopfAktion(page, "Vorlage löschen");
  await bestaetigen(page, "Vorlage löschen");
  await page.waitForURL(/\/dauerbelege$/);
});

test("Dauerbeleg: Ein geleertes Kategoriefeld der Position verlangt beim Anlegen per Enter wieder eine Kategorie", async () => {
  await go("/dauerbelege/neu");
  // Alles andere ist ausgefüllt: Nur die Kategorie hält das Anlegen auf
  await page.getByLabel("Bezeichnung").fill("Lagerraum Kategorie leer");
  await page.getByLabel("Lieferant", { exact: true }).fill("Hafen Immobilien GmbH");
  await page.getByLabel("Erster Beleg am").fill(day(30));
  await page
    .locator("input[type=file]")
    .setInputFiles([{ name: "lagervertrag.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% Lagervertrag\n%%EOF\n") }]);
  await betragFeld(page, "Betrag", 1).fill("80,00");
  const vorlageKategorie = page.getByRole("combobox", { name: "Kategorie Position 1" });
  await waehleKategorie(vorlageKategorie, "miete");
  await vorlageKategorie.fill("");
  await vorlageKategorie.press("Enter");
  await vorlageKategorie.press("Enter");
  await expect(vorlageKategorie).toHaveAccessibleDescription("Wähle die Kategorie.");
  await expect(page).toHaveURL(/\/dauerbelege\/neu$/);
});

test("Dauerbeleg: Eingaben direkt nach dem Speichern und nach Pausieren bleiben erhalten (#1793)", async () => {
  await go("/dauerbelege/neu");
  const bezeichnung = page.getByLabel("Bezeichnung");
  await bezeichnung.fill("Lagerraum Sperre");
  await page.getByLabel("Lieferant", { exact: true }).fill("Hafen Immobilien GmbH");
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 1" }), "miete");
  await page.getByLabel("Erster Beleg am").fill(day(30));
  await page
    .locator("input[type=file]")
    .setInputFiles([{ name: "lagervertrag.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% Lagervertrag\n%%EOF\n") }]);
  await betragFeld(page, "Betrag", 1).fill("80,00");
  await page.getByRole("button", { name: "Dauerbeleg anlegen" }).click();
  await page.waitForURL(/\/dauerbelege\/[0-9a-f-]{36}$/);
  // Das Formular der neuen Seite, nicht mehr das von „neu“
  await expect(page.getByRole("heading", { name: "Lagerraum Sperre", level: 1 })).toBeVisible();

  await bezeichnung.fill("Lagerraum gespeichert");
  await eingabeNachAktion(page, {
    aktion: page.getByRole("button", { name: "Speichern", exact: true }),
    feld: bezeichnung,
    text: "Gleich danach getippt",
    neuGeladen: page.getByRole("heading", { name: "Lagerraum gespeichert", level: 1 }),
  });
  // Pausieren baut das Formular ebenso neu auf. Die Eingabe davor ist ungespeichert, deshalb erst die Rückfrage (#1805)
  await kopfAktion(page, "Pausieren");
  await eingabeNachAktion(page, {
    aktion: page.getByRole("dialog").getByRole("button", { name: "Trotzdem pausieren", exact: true }),
    feld: bezeichnung,
    text: "Nach dem Pausieren getippt",
    neuGeladen: page.getByText(/Pausiert: Bis zum Fortsetzen/),
  });
});

test("Dauerbeleg: Kurz nacheinander gespeichert, baut sich das Formular jedes Mal neu auf (#1804)", async () => {
  // Der Dauerbeleg aus dem Test davor
  await kurzNacheinanderSpeichern({
    feld: page.getByLabel("Bezeichnung"),
    speichern: page.getByRole("button", { name: "Speichern", exact: true }),
    texte: ["Lagerraum eins", "Lagerraum zwei", "Lagerraum drei"],
  });
});

test("Dauerbeleg: Speichern schlägt fehl, der Fokus steht danach wieder im Feld (#1793)", async () => {
  // Der Dauerbeleg aus den Tests davor
  await fokusNachFehlschlag(page, page.getByLabel("Bezeichnung"));
  // Der Dauerbeleg gehört nur diesen drei Tests
  await kopfAktion(page, "Vorlage löschen");
  await bestaetigen(page, "Vorlage löschen");
  await expect(page).toHaveURL(/\/dauerbelege(?:\?.*)?$/);
});

test("Dauerbeleg: Pausieren und Fortsetzen fragen bei ungespeicherten Änderungen nach, Beenden immer (#1805, #355)", async () => {
  await go("/dauerbelege/neu");
  const bezeichnung = page.getByLabel("Bezeichnung");
  await bezeichnung.fill("Lagerraum Rückfrage");
  await page.getByLabel("Lieferant", { exact: true }).fill("Hafen Immobilien GmbH");
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 1" }), "miete");
  await page.getByLabel("Erster Beleg am").fill(day(30));
  await page
    .locator("input[type=file]")
    .setInputFiles([{ name: "lagervertrag.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% Lagervertrag Rückfrage\n%%EOF\n") }]);
  await nachweisWaehlen(page, "Gesondert ausgewiesen");
  await betragFeld(page, "Netto", 1).fill("80,00");
  await page.getByRole("button", { name: "Dauerbeleg anlegen" }).click();
  await page.waitForURL(/\/dauerbelege\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Lagerraum Rückfrage", level: 1 })).toBeVisible();
  const dialog = page.getByRole("dialog");
  const aktiv = page.getByText(/^Aktiv: Haben legt/);
  const pausiert = page.getByText(/^Pausiert: Bis zum Fortsetzen/);
  const brutto = betragFeld(page, "Brutto", 1);
  const steuer = betragFeld(page, "Umsatzsteuer", 1);
  // Nur eine aktive Vorlage nennt den nächsten Beleg: Pausiert oder beendet entsteht an dem Tag keiner
  const naechster = page.getByRole("heading", { name: "Nächster Beleg" });
  await expect(naechster).toBeVisible();

  // Ohne Änderungen wie bisher: kein Dialog, auch nicht nach Zurücktippen. Danach gilt das Brutto als zuletzt eingegeben
  // und die Steuer als von Hand geändert; gespeichert würde trotzdem dasselbe
  await brutto.fill("95,21");
  await brutto.fill("95,20");
  await kopfAktion(page, "Pausieren");
  await expect(pausiert).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(naechster).toHaveCount(0);
  await steuer.fill("15,21");
  await steuer.fill("15,20");
  await kopfAktion(page, "Fortsetzen");
  await expect(aktiv).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(naechster).toBeVisible();

  // Mit Änderung: Abbrechen lässt Status und Eingabe stehen
  await bezeichnung.fill("Lagerraum ungespeichert");
  await kopfAktion(page, "Pausieren");
  await expect(page.getByRole("dialog", { name: "Lagerraum Rückfrage pausieren?" })).toContainText(
    "Das Formular hat ungespeicherte Änderungen. Beim Pausieren gehen sie verloren.",
  );
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(bezeichnung).toHaveValue("Lagerraum ungespeichert");
  await expect(aktiv).toBeVisible();
  // Bestätigt: pausiert, die Änderung ist verworfen
  await kopfAktion(page, "Pausieren");
  await bestaetigen(page, "Trotzdem pausieren");
  await expect(pausiert).toBeVisible();
  await expect(bezeichnung).toHaveValue("Lagerraum Rückfrage");

  // Fortsetzen ebenso
  await bezeichnung.fill("Lagerraum ungespeichert");
  await kopfAktion(page, "Fortsetzen");
  await expect(page.getByRole("dialog", { name: "Lagerraum Rückfrage fortsetzen?" })).toContainText("Beim Fortsetzen gehen sie verloren.");
  await bestaetigen(page, "Trotzdem fortsetzen");
  await expect(aktiv).toBeVisible();
  await expect(bezeichnung).toHaveValue("Lagerraum Rückfrage");

  // Beenden stoppt die Vorlage (#3111) und fragt deshalb immer nach, neutral wie Pausieren (#355); mit Änderung nennt
  // dieselbe Rückfrage den Verlust
  const beendenFrage = page.getByRole("dialog", { name: "Lagerraum Rückfrage beenden?" });
  await kopfAktion(page, "Beenden");
  await expect(beendenFrage).toContainText("Beenden: Es entstehen keine Belege mehr");
  await expect(beendenFrage).not.toContainText("ungespeicherte Änderungen");
  await expect(beendenFrage.getByRole("button", { name: "Beenden", exact: true })).not.toHaveClass(/btn-destructive/);
  await beendenFrage.getByRole("button", { name: "Abbrechen" }).click();
  await expect(aktiv).toBeVisible();
  await bezeichnung.fill("Lagerraum ungespeichert");
  await kopfAktion(page, "Beenden");
  await expect(beendenFrage).toContainText("Das Formular hat ungespeicherte Änderungen. Beim Beenden gehen sie verloren.");
  await bestaetigen(page, "Beenden");
  await expect(page.getByText(/^Beendet: Es entstehen keine Belege mehr/)).toBeVisible();
  await expect(page.locator(".page-head").getByText("Beendet", { exact: true })).toBeVisible();
  // Beendet: kein großes Formular, kein nächster Beleg; der Block bietet Ende und Datei an, das Menü Fortsetzen (#3111)
  await expect(bezeichnung).toHaveCount(0);
  await expect(naechster).toHaveCount(0);
  const endeFeld = page.getByLabel("Endet nach dem (optional)");
  await expect(endeFeld).toBeVisible();
  await expect(page.getByRole("button", { name: "Speichern", exact: true })).toBeVisible();

  // Ungültig getipptes Datum: der Block hält das Absenden auf (ref={pruefung.form}), setzt den Fokus aufs Feld und zeigt
  // die Meldung des Felds, statt still das gespeicherte Ende zu schicken
  await endeFeld.fill("31.02.2027");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(endeFeld).toBeFocused();
  await expect(page.getByText("Den 31.02.2027 gibt es nicht, der Februar 2027 hat 28 Tage.")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert." })).toHaveCount(0);
  await endeFeld.fill("");

  // Mit ungespeicherter Änderung im Block fragt Fortsetzen nach (#1805); Abbrechen lässt die beendete Vorlage stehen
  await endeFeld.fill(day(60));
  await kopfAktion(page, "Fortsetzen");
  await expect(page.getByRole("dialog", { name: "Lagerraum Rückfrage fortsetzen?" })).toContainText("Beim Fortsetzen gehen sie verloren.");
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".page-head").getByText("Beendet", { exact: true })).toBeVisible();

  // Fortsetzen → wieder aktiv, erster Termin ab heute, kein Block mehr; danach ändern und speichern
  await kopfAktion(page, "Fortsetzen");
  await bestaetigen(page, "Trotzdem fortsetzen");
  await expect(aktiv).toBeVisible();
  await expect(naechster).toBeVisible();
  // Der Block ist weg, das große Formular ist wieder da (es trägt das Feld „Endet nach dem“ ebenfalls)
  await expect(page.getByRole("heading", { name: "Ende verschieben" })).toHaveCount(0);
  await expect(page.locator("#dauerbeleg-form")).toBeVisible();
  await bezeichnung.fill("Lagerraum wieder da");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Lagerraum wieder da", level: 1 })).toBeVisible();

  // Löschen fragt ohne Formular wie bisher; der Dauerbeleg gehört nur diesem Test
  await kopfAktion(page, "Vorlage löschen");
  await bestaetigen(page, "Vorlage löschen");
  await expect(page).toHaveURL(/\/dauerbelege(?:\?.*)?$/);
});

test("Dauerbeleg: Wechsel ohne Neuladen zu einem mit gleichem Zeitstempel zeigt dessen Angaben, die Meldung des vorigen geht (#1839)", async () => {
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  const termin = day(30);
  const betrag = (net: number) => JSON.stringify([{ taxRate: 1900, net, tax: Math.round(net * 0.19), category: "miete" }]);
  const bezeichnung = page.getByLabel("Bezeichnung");
  const lieferant = page.getByLabel("Lieferant", { exact: true });
  const gespeichert = page.getByRole("status").filter({ hasText: "Gespeichert." });
  try {
    // Zwei pausierte Vorlagen ohne Datei in einer Anweisung, also mit demselben updated_at
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e', true)`;
      await tx`insert into recurring_documents (name, status, supplier_name, amounts, recurrence, anchor_day, start_date, next_date)
        values ('Stellplatz Wechsel Nord', 'pausiert', 'Parkhaus Nord GmbH', ${betrag(5000)}::jsonb, 'P1M', ${Number(termin.slice(8))}, ${termin}, ${termin}),
          ('Stellplatz Wechsel Süd', 'pausiert', 'Parkhaus Süd GmbH', ${betrag(7000)}::jsonb, 'P1M', ${Number(termin.slice(8))}, ${termin}, ${termin})`;
    });
    await go("/dauerbelege");
    await ueberSchnellsuche(page, "Stellplatz Wechsel Nord", /Stellplatz Wechsel Nord/);
    await expect(page.getByRole("heading", { level: 1, name: "Stellplatz Wechsel Nord" })).toBeVisible();
    await expect(lieferant).toHaveValue("Parkhaus Nord GmbH");
    await ueberSchnellsuche(page, "Stellplatz Wechsel Süd", /Stellplatz Wechsel Süd/);
    await expect(page.getByRole("heading", { level: 1, name: "Stellplatz Wechsel Süd" })).toBeVisible();
    await expect(bezeichnung).toHaveValue("Stellplatz Wechsel Süd");
    await expect(lieferant).toHaveValue("Parkhaus Süd GmbH");
    // Ohne Steuerausweis (tax_shown ab Werk aus) heißt das Feld „Betrag“
    await expect(betragFeld(page, "Betrag", 1)).toHaveValue("70,00");

    // Gespeichert, dann zurück: Die Meldung gehört zur anderen Vorlage
    await page.getByRole("button", { name: "Speichern", exact: true }).click();
    await expect(gespeichert).toBeVisible();
    await ueberSchnellsuche(page, "Stellplatz Wechsel Nord", /Stellplatz Wechsel Nord/);
    await expect(bezeichnung).toHaveValue("Stellplatz Wechsel Nord");
    await expect(gespeichert).toHaveCount(0);
  } finally {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e', true)`;
      await tx`delete from recurring_documents where name like 'Stellplatz Wechsel %'`;
    });
    await sql.end();
  }
});

test("Beleg mit § 13b: Steuer selbst berechnet, gezahlt wird netto", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "cloud.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Cloud EMEA Ltd") }]);
  await expect(page.getByText("cloud.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /cloud\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const steuer13b = () => summenWert(page, /von dir geschuldet/);
  // USt-IdNr. liegt in „Steuer und Währung“, die Überschrift zeigt sie auch zugeklappt
  await weitereAngabenOeffnen(page);
  await page.getByLabel(/^USt-IdNr\. des Lieferanten/).fill("IE6388047V");
  await expect(page.locator("details:has(> summary > #steuer-und-waehrung) > summary")).toContainText("USt-IdNr. IE6388047V");
  await nettoEintragen(page, "100");
  await expect(steuerLautBeleg(page, "19")).toBeEditable();
  await steuerLautBeleg(page, "19").fill("0");
  await expect(page.getByText(/meist Reverse Charge \(§ 13b\)/)).toBeVisible();
  await umsatzsteuerWaehlen(page, "eu");
  // Die Steuer rechnet Haben aus dem Netto, ein Feld „laut Beleg“ gibt es dafür nicht; gezahlt wird netto (#1975)
  await expect(steuer13b()).toHaveText(/^19,00\s€$/);
  await expect(steuerLautBeleg(page, "19")).toHaveCount(0);
  await expect(positionsKarte(page).getByRole("group", { name: "Beträge der Positionen" })).toHaveCount(0);
  // Die Kennzahlen stehen unter „Details“, der Hinweis am Feld nennt sie nicht
  await expect(page.getByText(/Kz 46/)).toBeHidden();
  await page.getByText("Details zur Voranmeldung", { exact: true }).click();
  await expect(page.getByText(/Netto in Kz 46, Steuer in Kz 47, Vorsteuer in Kz 67/)).toBeVisible();
  await expect(page.getByText("Zu zahlen (netto)")).toBeVisible();
  await nettoEintragen(page, "200");
  await expect(steuer13b()).toHaveText(/^38,00\s€$/);
  await pickTaxRate(satzFeld(page), "7");
  await expect(steuer13b()).toHaveText(/^14,00\s€$/);
  await umsatzsteuerWaehlen(page, "drittland");
  await expect(steuerLautBeleg(page, "7")).toHaveCount(0);
  const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  expect((await gespeichert).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Speichern", exact: true })).toBeDisabled();
  // Altbestand: Die bisherige Maske erlaubte, selbst geschuldete Steuer manuell auf 0 zu setzen. Erst wenn die Seite
  // nach dem Speichern nichts mehr schreibt, und neu geladen erst, wenn die 0 gelesen wird: Sonst lädt das Formular
  // noch die alte Steuer und gilt nicht als ungespeichert (Wackler in der CI, #2305)
  await warteAufSeite(page);
  const id = page.url().split("/").pop()!;
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await sql`update document_amounts set tax = 0 where document_id = ${id}`;
    await expect.poll(async () => (await sql`select tax from document_amounts where document_id = ${id}`).map((r) => r.tax)).toEqual([0]);
  } finally {
    await sql.end();
  }
  await page.reload();
  await warteAufHydrierung(page);
  await expect(steuer13b()).toHaveText(/^14,00\s€$/);
  // Die Korrektur ist ungespeichert, damit auch „Buchen“ sie zuerst persistiert.
  await expect(page.getByRole("button", { name: "Speichern", exact: true })).toBeEnabled();
  const korrigiert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  expect((await korrigiert).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Speichern", exact: true })).toBeDisabled();
  await page.reload();
  await warteAufHydrierung(page);
  await expect(steuer13b()).toHaveText(/^14,00\s€$/);
  // Auch gespeicherte Positionen müssen bei einer Änderung weiter automatisch rechnen.
  await nettoEintragen(page, "300");
  await expect(steuer13b()).toHaveText(/^21,00\s€$/);
  // Zurück zum normalen Beleg: Die Steuer laut Beleg lässt sich wieder eintragen und bleibt bei einem anderen Netto stehen
  await umsatzsteuerWaehlen(page, "");
  await expect(steuerLautBeleg(page, "7")).toBeEditable();
  await steuerLautBeleg(page, "7").fill("20,99");
  await nettoEintragen(page, "400");
  await expect(steuerLautBeleg(page, "7")).toHaveValue("20,99");
  // Nicht buchen: der Beleg würde die folgenden Auswertungen verändern
  await belegMenue(page, "Löschen");
  // Esc bricht nur die Rückfrage ab und bleibt beim Beleg
  const url = page.url();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".page-head").getByRole("button", { name: "Weitere Aktionen" })).toBeVisible();
  expect(page.url()).toBe(url);
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Beleg mit Bruttobetrag: Netto und Steuer vorgerechnet, Satzwechsel behält das Brutto (#917)", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "tankstelle.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Tankstelle Nord") }]);
  await expect(page.getByText("tankstelle.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /tankstelle\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  await bruttoFeld(page).fill("119,00");
  await expect(summenWert(page, /^Netto 19/)).toHaveText(/^100,00\s€$/);
  await expect(summenWert(page, /^USt 19/)).toHaveText(/^19,00\s€$/);
  // Anderer Satz: das Brutto bleibt, Netto und Steuer ändern sich
  await pickTaxRate(satzFeld(page), "7");
  await expect(bruttoFeld(page)).toHaveValue("119,00");
  await expect(summenWert(page, /^Netto 7/)).toHaveText(/^111,21\s€$/);
  await expect(summenWert(page, /^USt 7/)).toHaveText(/^7,79\s€$/);
  // Steuer laut Rechnung von Hand: das Gesamt folgt
  await steuerLautBeleg(page, "7").fill("7,78");
  await expect(summenWert(page, /^Gesamt/)).toHaveText(/^118,99\s€$/);
  // Bei § 13b zahlt man netto: Die Beträge stehen netto, umschalten lässt sich nicht
  await umsatzsteuerWaehlen(page, "eu");
  await expect(bruttoFeld(page)).toHaveCount(0);
  await expect(nettoFeld(page)).toHaveValue("111,21");
  await umsatzsteuerWaehlen(page, "");
  // Wieder brutto: aus dem Netto und der Steuer des Satzes, 111,21 € und 7,78 €
  await aufBrutto(page);
  await expect(bruttoFeld(page)).toHaveValue("118,99");
  // 0 % gibt es bei § 13b nicht: Haben stellt die Position auf 19 % und beim Abwählen wieder auf 0 %
  await pickTaxRate(satzFeld(page), "0");
  await umsatzsteuerWaehlen(page, "eu");
  await expect(satzFeld(page)).toHaveValue(/^19\s%$/);
  await umsatzsteuerWaehlen(page, "");
  await expect(satzFeld(page)).toHaveValue(/^0\s%$/);
  await expect(summenWert(page, /^Gesamt/)).toHaveText(/^118,99\s€$/);
  // Direkt aus Brutto an und ab: 11,93 € bleiben 11,93 €, obwohl 19 % auf 10,03 € netto 1,91 € statt 1,90 € ergeben
  await aufBrutto(page);
  await pickTaxRate(satzFeld(page), "19");
  await bruttoFeld(page).fill("11,93");
  await umsatzsteuerWaehlen(page, "eu");
  await expect(summenWert(page, /von dir geschuldet/)).toHaveText(/^1,91\s€$/);
  await umsatzsteuerWaehlen(page, "");
  await expect(nettoFeld(page)).toHaveValue("10,03");
  await expect(summenWert(page, /^Gesamt/)).toHaveText(/^11,93\s€$/);
  // Nicht buchen: die folgenden Tests zählen die Belege und Auswertungen
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Beleg prüfen: Seltenes ist eingeklappt, zeigt Gesetztes in der Überschrift und klappt bei einem Fehler auf (#1253)", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "weitere.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Schreibwaren Lindenhof e. K.") }]);
  await expect(page.getByText("weitere.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /weitere\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const bereich = page.locator("details:has(> summary > #steuer-und-waehrung)");
  const ueberschrift = bereich.locator(":scope > summary");

  // Zu: die Felder sind nicht zu sehen, die Überschrift nennt die Währung
  await expect(bereich).toHaveJSProperty("open", false);
  await expect(ueberschrift).toHaveText("Steuer und WährungEUR");
  await expect(page.getByLabel(/^USt-IdNr\. des Lieferanten/)).toBeHidden();
  // Fälligkeit und Leistung stehen in den Belegdaten (#1975)
  await expect(page.getByLabel("Fällig am")).toBeVisible();

  // Was gesetzt ist, steht auch zugeklappt in der Überschrift
  await weitereAngabenOeffnen(page);
  await page.getByLabel(/^USt-IdNr\. des Lieferanten/).fill("DE123456789");
  await ueberschrift.click();
  await expect(bereich).toHaveJSProperty("open", false);
  await expect(ueberschrift).toContainText("USt-IdNr. DE123456789");

  // Die Notiz hat ihren eigenen Abschnitt (#355): zu, zugeklappt mit ihrer ersten Zeile im Titel
  const notiz = page.locator("details:has(> summary > #beleg-notiz)");
  await expect(notiz).toHaveJSProperty("open", false);
  await notiz.locator(":scope > summary").click();
  await page.getByRole("textbox", { name: "Notiz", exact: true }).fill("Für das Projekt Lindenhof\nzweite Zeile");
  await notiz.locator(":scope > summary").click();
  await expect(notiz).toHaveJSProperty("open", false);
  await expect(notiz.locator(":scope > summary")).toHaveText("NotizFür das Projekt Lindenhof");

  // Pflicht: Der Erwerb braucht die USt-IdNr. des Lieferanten aus der EU, das Feld liegt dann offen
  await umsatzsteuerWaehlen(page, "ig_erwerb");
  await expect(bereich).toHaveJSProperty("open", true);
  await expect(page.getByLabel(/^USt-IdNr\. des Lieferanten/)).toBeVisible();
  await umsatzsteuerWaehlen(page, "");

  // Fehler: Ein zugeklappter Bereich verschluckt ihn nicht, „Buchen“ klappt auf und setzt den Fokus aufs Feld
  await page.getByLabel("Währung", { exact: true }).fill("EU");
  await ueberschrift.click();
  await expect(bereich).toHaveJSProperty("open", false);
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(bereich).toHaveJSProperty("open", true);
  await expect(page.getByLabel("Währung", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Währung", { exact: true })).toHaveAccessibleDescription(/drei Buchstaben/);

  // Barrierefrei mit aufgeklapptem Bereich, Fehlermeldung und den Details zur Umsatzsteuer, am Desktop und am Handy
  await umsatzsteuerWaehlen(page, "eu");
  await page.getByText("Details zur Voranmeldung", { exact: true }).click();
  const vorher = page.viewportSize();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    // Ganz unten wie in ohneAxeVerstoesse: Was je nach Lage halb unter Seitenkopf oder Aktionsleiste liegt, meldet axe sonst
    // als zu kleines Ziel
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      `Beleg mit „Steuer und Währung“ bei ${width} px`,
    ).toEqual([]);
  }
  if (vorher) await page.setViewportSize(vorher);

  // Der Beleg gehört nur diesem Test: die folgenden zählen die offenen Belege. Gibt es noch einen offenen, geht es dort weiter
  const belegUrl = page.url();
  await belegLoeschen(page);
  await expect(page).not.toHaveURL(belegUrl);
});

test("Beleg prüfen: Kategorien stehen in Gruppen, ein Beispiel hilft bei der Wahl (#1253)", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "gruppen.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Kopierladen Stadtmitte GmbH") }]);
  await expect(page.getByText("gruppen.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /gruppen\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const kategorie = page.getByLabel("Kategorie");
  await kategorie.click();
  // Alle Kategorien eines Belegs, in Gruppen geordnet; jeder Eintrag nennt seine Gruppe. Miete und Leasing von Geräten
  // stehen neben der Miete für Geschäftsräume (#2363). Dazu im Einzelunternehmen „Privatentnahme“ für eine ganz private
  // Position, als letzte Gruppe. Nicht abziehbare Geschenke stehen neben den abziehbaren (#2474)
  const liste = kategorie.locator("xpath=..").getByRole("option");
  // Seit #2391 mit dem häuslichen Arbeitszimmer eine Kategorie mehr, seit #2474 zusätzlich
  // „Geschenke über 50 EUR (nicht abziehbar)“, seit #2918 Verpackungsmaterial und Ausgangsfrachten, seit #3301 Entsorgung, seit #3374 Bezugsnebenkosten, seit #3601 Zölle und Einfuhrabgaben
  await expect(liste).toHaveCount(45);
  await expect(liste.filter({ hasText: "Waren und Fremdleistungen" })).toHaveText([
    /Wareneinkauf/,
    /Bezugsnebenkosten/,
    /Zölle und Einfuhrabgaben/,
    /Fremdleistungen \(/,
    /Verpackungsmaterial/,
    /Ausgangsfrachten/,
  ]);
  await expect(liste.last()).toContainText(/^Privatentnahme \([0-9]{4}\)Privat$/);
  await expect(liste.filter({ hasText: "Fahrzeug" })).toHaveCount(6);
  await expect(liste.filter({ hasText: "Räume und Ausstattung" })).toHaveText([
    /Miete für Geschäftsräume/,
    /Arbeitszimmer/,
    /Miete für Geräte/,
    /Leasing für Geräte/,
    /Reparatur/,
  ]);
  await expect(liste.filter({ hasText: "Geschenke an Geschäftspartner" })).toHaveText([/bis 50 €.*Werbung und Bewirtung/, /über 50 €.*Werbung und Bewirtung/]);
  await expect(liste.first()).toContainText("Büro und IT");
  await expect(page.getByText("Z. B. Hosting oder Software unter „Büro und IT“")).toBeVisible();
  await kategorie.press("Escape");
  await waehleKategorie(kategorie, "kfzBetrieb");
  await expect(kategorie).toHaveValue(kategorieName("kfzBetrieb"));
  await expect(page.getByText("Z. B. Hosting oder Software unter „Büro und IT“")).toBeHidden();
  // Die Suche findet auch nach der Nummer des Kontos (#1438)
  await kategorie.fill("Telefon");
  const nummer = ((await liste.filter({ hasText: "Telefon" }).first().textContent()) ?? "").match(/\(([0-9]{4})\)/)?.[1] ?? "";
  await kategorie.fill(nummer);
  await expect(liste).toHaveCount(1);
  await expect(liste).toContainText("Telefon");
  await kategorie.press("Escape");
  // Der Beleg gehört nur diesem Test: die folgenden zählen die offenen Belege. Gibt es noch einen offenen, geht es dort weiter
  const belegUrl = page.url();
  await belegLoeschen(page);
  await expect(page).not.toHaveURL(belegUrl);
});

test("Beleg prüfen: Der Hinweis „Vor dem Buchen“ bleibt bei Änderungen stehen (#1253)", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "hinweis.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Druckhaus Elbe GmbH") }]);
  await expect(page.getByText("hinweis.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /hinweis\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const hinweis = page.locator("#beleg-form .banner").filter({ hasText: "Vor dem Buchen:" });
  await expect(hinweis).toContainText("Lieferant fehlt");
  await expect(hinweis).not.toContainText("Stand der letzten Speicherung");
  // Eine Änderung nimmt den Hinweis nicht weg; er sagt, dass er den letzten gespeicherten Stand meint
  await page.getByLabel("Rechnungsnummer").fill("DE-2026-17");
  await expect(hinweis).toContainText("Lieferant fehlt");
  await expect(hinweis).toContainText("Stand der letzten Speicherung.");
  // Nach dem Speichern gilt er wieder für den Beleg, wie er jetzt ist
  await page.getByLabel("Lieferant", { exact: true }).fill("Druckhaus Elbe GmbH");
  const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  expect((await gespeichert).ok()).toBe(true);
  await expect(hinweis).not.toContainText("Lieferant fehlt");
  await expect(hinweis).not.toContainText("Stand der letzten Speicherung");
  // Der Beleg gehört nur diesem Test: die folgenden zählen die offenen Belege. Gibt es noch einen offenen, geht es dort weiter
  const belegUrl = page.url();
  await belegLoeschen(page);
  await expect(page).not.toHaveURL(belegUrl);
});

test("Beleg prüfen: Ein Leistungsende vor dem Beginn setzt den Fokus aufs Feld in den Belegdaten (#1253)", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "zeitraum-fehler.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Schreibwaren Rosengasse e. K.") }]);
  await expect(page.getByText("zeitraum-fehler.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /zeitraum-fehler\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  // Der Leistungszeitraum endet vor seinem Beginn: Speichern setzt den Fokus aufs Feld, „Steuer und Währung“ bleibt zu
  await page.getByLabel("Leistung von").fill(day(-5));
  await page.getByLabel("Leistung bis").fill(day(-20));
  await page.getByLabel("Rechnungsnummer").fill("RG-4711");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByLabel("Leistung bis")).toBeFocused();
  await expect(page.getByLabel("Leistung bis")).toHaveAccessibleDescription(/Ende der Leistung liegt vor dem Beginn/);

  // Der Beleg gehört nur diesem Test: die folgenden zählen die offenen Belege. Gibt es noch einen offenen, geht es dort weiter
  const belegUrl = page.url();
  await belegLoeschen(page);
  await expect(page).not.toHaveURL(belegUrl);
});

test("Beleg prüfen: Ein Fehler des Servers zu einem Feld in „Steuer und Währung“ klappt den Bereich auf (#1253)", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "erwerb-server.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Papeterie Bordeaux SARL") }]);
  await expect(page.getByText("erwerb-server.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /erwerb-server\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const bereich = page.locator("details:has(> summary > #steuer-und-waehrung)");
  const ustId = page.getByLabel(/^USt-IdNr\. des Lieferanten/);
  // Gespeicherter Erwerb, dem nur eine gültige USt-IdNr. fehlt: „FR1234“ hat nach dem Länderkennzeichen zu wenig Zeichen
  await page.getByLabel("Lieferant", { exact: true }).fill("Papeterie Bordeaux SARL");
  await page.getByLabel("Belegdatum").fill(day(-5));
  await waehleKategorie(page.getByLabel("Kategorie"), "buero");
  await nettoEintragen(page, "100,00");
  await weitereAngabenOeffnen(page);
  await ustId.fill("FR1234");
  await umsatzsteuerWaehlen(page, "ig_erwerb");
  const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  expect((await gespeichert).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Speichern", exact: true })).toBeDisabled();

  // Der Hinweis „Vor dem Buchen“ nennt die USt-IdNr.: Das Feld liegt offen
  await expect(page.locator("#beleg-form .banner").filter({ hasText: "Vor dem Buchen:" })).toContainText("FR1234");
  await expect(bereich).toHaveJSProperty("open", true);
  await expect(ustId).toBeVisible();

  // Zugeklappt lehnt der Server das Buchen ab: Seine Meldung klappt den Bereich wieder auf
  await bereich.locator(":scope > summary").click();
  await expect(bereich).toHaveJSProperty("open", false);
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await bestaetigen(page, "Buchen");
  await expect(page.locator("#beleg-form").getByText(/Noch nicht bereit: .*FR1234/)).toBeVisible();
  await expect(bereich).toHaveJSProperty("open", true);
  await expect(ustId).toBeVisible();

  // Der Beleg gehört nur diesem Test: die folgenden zählen die offenen Belege. Gibt es noch einen offenen, geht es dort weiter
  const belegUrl = page.url();
  await belegLoeschen(page);
  await expect(page).not.toHaveURL(belegUrl);
});

/**
 * Im Browser: wartet, bis jedes schon angestoßene toggle-Ereignis eines `<details>` gemeldet ist. Der Browser reiht es als
 * Aufgabe der Quelle „DOM manipulation“ ein (HTML-Standard, „queue a details toggle event task“); das einer Sonde, die erst
 * danach aufklappt, kommt aus derselben Quelle und damit nach allen früheren
 */
async function toggleAbwarten(): Promise<void> {
  const sonde = document.createElement("details");
  document.body.append(sonde);
  await new Promise((resolve) => {
    sonde.addEventListener("toggle", resolve, { once: true });
    sonde.open = true;
  });
  sonde.remove();
}

test("Beleg prüfen: Zuklappen und Wahl im selben Bild lassen „Steuer und Währung“ offen (#1253)", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "gleichzeitig.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Papeterie Nantes SARL") }]);
  await expect(page.getByText("gleichzeitig.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /gleichzeitig\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const bereich = page.locator("details:has(> summary > #steuer-und-waehrung)");
  await weitereAngabenOeffnen(page);
  await page.getByLabel(/^USt-IdNr\. des Lieferanten/).fill("FR1234");
  // Das Ereignis des Aufklappens ist durch: der Zustand der Seite ist „offen“
  await page.evaluate(toggleAbwarten);
  // Der Browser meldet das Zuklappen erst mit einem späteren toggle-Ereignis: Wer im selben Bild den Erwerb wählt, braucht
  // das Feld offen. Jedes toggle-Ereignis des Bereichs hält fest, ob er danach offen ist. Die Liste der Umsatzsteuer ist
  // vorher offen, damit Zuklappen und Wahl im selben Bild geschehen
  await umsatzsteuerFeld(page).click();
  await page.evaluate(() => {
    const details = document.querySelector<HTMLDetailsElement>("details:has(> summary > #steuer-und-waehrung)")!;
    const offen: boolean[] = [];
    (window as unknown as { toggleOffen: boolean[] }).toggleOffen = offen;
    details.addEventListener("toggle", () => offen.push(details.open));
    const erwerb = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) => el.textContent?.startsWith("§ 1a, Erwerb aus der EU"))!;
    details.querySelector("summary")!.click();
    erwerb.click();
  });
  await page.evaluate(toggleAbwarten);
  // Kein Ereignis hat ihn zugeklappt, und er steht offen
  expect(await page.evaluate(() => (window as unknown as { toggleOffen: boolean[] }).toggleOffen)).not.toContain(false);
  await expect(bereich).toHaveJSProperty("open", true);
  // Mit der Tastatur: Enter klappt zu, Leertaste auf
  await bereich.locator(":scope > summary").focus();
  await page.keyboard.press("Enter");
  await expect(bereich).toHaveJSProperty("open", false);
  await page.keyboard.press("Space");
  await expect(bereich).toHaveJSProperty("open", true);

  // Der Beleg gehört nur diesem Test: die folgenden zählen die offenen Belege. Gibt es noch einen offenen, geht es dort weiter
  const belegUrl = page.url();
  await belegLoeschen(page);
  await expect(page).not.toHaveURL(belegUrl);
});

// Verlassen des Belegs (#2763): Die Tests legen eigene Belege an und räumen sie auf, die folgenden zählen offene Belege
const verlassenFrage = () => page.getByRole("dialog", { name: "Ohne Speichern verlassen?" });
const wechselFrage = () => page.getByRole("dialog", { name: "Ohne Speichern wechseln?" });
const navigationsLink = (name: string) => page.getByRole("link", { name, exact: true }).first();

/** Legt je Name einen Beleg ab (verschiedene Bilder, sonst gilt der zweite als doppelt) und gibt die Adressen in dieser Reihenfolge zurück */
async function belegeAblegen(browser: Browser, namen: string[]): Promise<string[]> {
  await go("/belege");
  for (const name of namen) {
    await page.locator("input[type=file][multiple]").setInputFiles([{ name, mimeType: "image/jpeg", buffer: await receiptJpeg(browser, `Verlassen ${name}`) }]);
    await expect(page.getByText(`${name}: abgelegt.`)).toBeVisible();
  }
  const adressen: string[] = [];
  for (const name of namen) {
    const href = await page
      .getByRole("link", { name: new RegExp(name.replace(".", "\\.")) })
      .first()
      .getAttribute("href");
    adressen.push(href!);
  }
  return adressen;
}

/** Den Beleg öffnen, bis hydriert, und die Rechnungsnummer ändern: ab hier hat das Formular ungespeicherte Änderungen */
async function belegAendern(adresse: string, nummer: string) {
  await go(adresse);
  await page.locator("#beleg-form").waitFor();
  await page.getByLabel("Rechnungsnummer").fill(nummer);
}

test("Beleg verlassen: Navigation, Zurück und Schnellsuche fragen mit Änderungen nach, ohne nicht, nach dem Speichern nicht mehr (#2763)", async ({
  browser,
}) => {
  // Am Desktop: Am Handy stünde die Navigation hinter „Menü“
  await page.setViewportSize({ width: 1440, height: 900 });
  const [adresse] = await belegeAblegen(browser, ["verlassen-nav.jpg"]);

  // Ohne Änderungen: kein Dialog
  await go(adresse!);
  await page.locator("#beleg-form").waitFor();
  await navigationsLink("Kontakte").click();
  await page.waitForURL(/\/kontakte$/);
  await expect(verlassenFrage()).toHaveCount(0);

  // Mit Änderungen über die Navigation: Abbrechen bleibt, die Eingabe steht noch; Bestätigen verlässt
  await belegAendern(adresse!, "VER-1");
  await navigationsLink("Kontakte").click();
  await expect(verlassenFrage()).toBeVisible();
  await expect(verlassenFrage()).toContainText("ungespeicherte Änderungen");
  await expect(wechselFrage()).toHaveCount(0);
  await verlassenFrage().getByRole("button", { name: "Abbrechen" }).click();
  await expect(verlassenFrage()).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`${adresse}$`));
  await expect(page.getByLabel("Rechnungsnummer")).toHaveValue("VER-1");
  await navigationsLink("Kontakte").click();
  await bestaetigen(page, "Ohne Speichern verlassen");
  await page.waitForURL(/\/kontakte$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Zurück im Browser: ein Schritt im Verlauf, von der Liste zum Beleg und wieder zurück
  await go("/belege");
  await page.locator(`a[href="${adresse}"]`).click();
  await page.waitForURL(new RegExp(`${adresse}$`));
  await page.locator("#beleg-form").waitFor();
  await warteAufSeite(page);
  await page.getByLabel("Rechnungsnummer").fill("VER-2");
  await page.goBack();
  await expect(verlassenFrage()).toBeVisible();
  await verlassenFrage().getByRole("button", { name: "Abbrechen" }).click();
  await expect(page).toHaveURL(new RegExp(`${adresse}$`));
  await expect(page.getByLabel("Rechnungsnummer")).toHaveValue("VER-2");

  // Schnellsuche: eine Rückfrage, Bestätigen führt zum Ziel
  await ueberSchnellsuche(page, "Kontakte", /^Kontakte/);
  await expect(verlassenFrage()).toHaveCount(1);
  await bestaetigen(page, "Ohne Speichern verlassen");
  await page.waitForURL(/\/kontakte$/);

  // Gespeichert: keine Rückfrage, eine weitere Änderung fragt wieder
  await belegAendern(adresse!, "VER-3");
  const kopf = page.locator(".page-head");
  await kopf.getByRole("button", { name: "Speichern" }).click();
  await expect(kopf.getByRole("button", { name: "Speichern" })).toBeDisabled();
  await warteAufSeite(page);
  await navigationsLink("Kontakte").click();
  await page.waitForURL(/\/kontakte$/);
  await expect(verlassenFrage()).toHaveCount(0);
  await belegAendern(adresse!, "VER-4");
  await navigationsLink("Kontakte").click();
  await expect(verlassenFrage()).toBeVisible();
  await verlassenFrage().getByRole("button", { name: "Abbrechen" }).click();

  // Der Beleg gehört nur diesem Test: die folgenden zählen die offenen Belege. Gibt es noch einen offenen, geht es dort weiter
  const belegUrl = page.url();
  await belegLoeschen(page);
  await expect(page).not.toHaveURL(belegUrl);
  await expect(verlassenFrage()).toHaveCount(0);
});

test("Beleg wechseln mit Änderungen: eine Rückfrage „Ohne Speichern wechseln?“, nie zusätzlich „verlassen“ (#2763)", async ({ browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Ohne Belegdatum steht der zuletzt abgelegte oben in der Liste: Er hat einen Nächsten, aber keinen Vorigen
  const [erster, zweiter] = await belegeAblegen(browser, ["wechseln-a.jpg", "wechseln-b.jpg"]);
  const blaettern = page.getByRole("group", { name: "Zwischen Belegen wechseln" });
  const ueberschrift = page.locator(".page-head h1");
  await belegAendern(zweiter!, "WE-1");
  await expect(blaettern.locator(".small")).toHaveText(/^1 von /);
  const adresse = new URL(page.url()).pathname;

  // Knopf, Taste und Esc: jedes Mal nur die Rückfrage zum Wechseln, Abbrechen bleibt auf dem Beleg
  for (const aktion of [
    () => blaettern.getByRole("button", { name: "Nächster" }).click(),
    async () => {
      await ueberschrift.click();
      await page.keyboard.press("j");
    },
    async () => {
      await ueberschrift.click();
      await page.keyboard.press("Escape");
    },
  ]) {
    await aktion();
    await expect(wechselFrage()).toBeVisible();
    await expect(verlassenFrage()).toHaveCount(0);
    await wechselFrage().getByRole("button", { name: "Abbrechen" }).click();
    await expect(wechselFrage()).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${adresse}$`));
    await expect(page.getByLabel("Rechnungsnummer")).toHaveValue("WE-1");
  }

  // Bestätigen wechselt, ohne dass danach eine zweite Rückfrage aufgeht
  await ueberschrift.click();
  await page.keyboard.press("j");
  await bestaetigen(page, "Ohne Speichern wechseln");
  await page.waitForURL(new RegExp(`${erster}$`));
  await warteAufSeite(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Rechnungsnummer")).not.toHaveValue("WE-1");

  // Aufräumen: beide Belege löschen
  await belegLoeschen(page);
  await gehe(page, zweiter!);
  await belegLoeschen(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Beleg buchen und löschen mit Änderungen: „Buchen und weiter“, „Buchen“ und „Löschen“ verlassen ohne Rückfrage (#2763)", async ({ browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Der zuletzt abgelegte steht oben und hat einen nächsten offenen Beleg
  const [, oberster] = await belegeAblegen(browser, ["buchen-a.jpg", "buchen-b.jpg"]);
  const kopf = page.locator(".page-head");

  // Ungespeichert gebucht: „Buchen und weiter“ speichert, bucht und geht zum nächsten offenen Beleg
  await belegAendern(oberster!, "BU-1");
  await page.getByLabel("Lieferant", { exact: true }).fill("Verlassen Buchen GmbH");
  await page.getByLabel("Belegdatum").fill(day(-2));
  await waehleKategorie(page.getByLabel("Kategorie Position 1"), "buero");
  await nettoEintragen(page, "10,00");
  const gebucht = page.url();
  await kopf.getByRole("button", { name: "Buchen", exact: true }).click();
  await bestaetigen(page, "Buchen und weiter");
  await page.waitForURL((url) => url.toString() !== gebucht && /belege\/[0-9a-f-]{36}$/.test(url.pathname));
  await warteAufSeite(page);
  await expect(verlassenFrage()).toHaveCount(0);
  await expect(wechselFrage()).toHaveCount(0);

  // Gelöscht mit Änderungen: weiter zum nächsten Beleg oder zur Liste, ohne Rückfrage
  await page.getByLabel("Rechnungsnummer").fill("BU-2");
  const belegUrl = page.url();
  await belegLoeschen(page);
  await expect(page).not.toHaveURL(belegUrl);
  await expect(verlassenFrage()).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// Die vier Tests zu #1824 teilen sich einen Beleg und stehen am Ende: Der letzte bucht ihn, die Tests davor zählen offene Belege
test("Beleg prüfen: Eingaben direkt nach dem Speichern bleiben erhalten (#1824)", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "sperre.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Papierhaus Sperre GmbH") }]);
  await expect(page.getByText("sperre.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /sperre\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const nummer = page.getByLabel("Rechnungsnummer");
  await page.getByLabel("Lieferant", { exact: true }).fill("Papierhaus Sperre GmbH");
  await nummer.fill("PS-0001");
  await eingabeNachAktion(page, {
    aktion: page.locator(".page-head").getByRole("button", { name: "Speichern" }),
    feld: nummer,
    text: "Gleich danach getippt",
    // Vor dem ersten Speichern heißt die Seite „Neuer Beleg“
    neuGeladen: page.getByRole("heading", { name: "Papierhaus Sperre GmbH", level: 1 }),
  });
});

test("Beleg prüfen: Kurz nacheinander gespeichert, baut sich das Formular jedes Mal neu auf (#1824)", async () => {
  // Der Beleg aus dem Test davor
  await kurzNacheinanderSpeichern({
    feld: page.getByLabel("Rechnungsnummer"),
    speichern: page.locator(".page-head").getByRole("button", { name: "Speichern" }),
    texte: ["PS-eins", "PS-zwei", "PS-drei"],
  });
});

test("Beleg prüfen: Speichern schlägt fehl, der Fokus steht danach wieder im Feld (#1824)", async () => {
  // Der Beleg aus den Tests davor; Enter speichert nur mit Änderungen, sonst ist „Speichern“ gesperrt
  const nummer = page.getByLabel("Rechnungsnummer");
  await nummer.fill("PS-Fehler");
  await fokusNachFehlschlag(page, nummer);
});

test("Beleg prüfen: Nach dem Buchen werden die Felder bis zum Neuaufbau nicht frei (#1824)", async () => {
  // Der Beleg aus den Tests davor; auf ihm bleiben, damit die Seite ihn neu lädt statt zum nächsten zu wechseln
  await page.getByLabel("Belegdatum").fill(day(-2));
  await waehleKategorie(page.getByLabel("Kategorie"), "buero");
  await nettoEintragen(page, "42,00");
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await gesperrtBisNeuGeladen(page, {
    aktion: page.getByRole("dialog").getByRole("button", { name: "Buchen", exact: true }),
    feld: page.getByLabel("Rechnungsnummer"),
    neuGeladen: page.getByText(/Gebucht .*festgeschrieben/),
  });
});

test("EÜR: nicht abziehbare Bewirtung und Geschenke stehen nachrichtlich unter dem Ergebnis, Gewinn und Summen bleiben (#3114)", async ({ browser }) => {
  const euer = () => page.getByRole("table", { name: `Einnahmen-Überschuss-Rechnung ${YEAR}` });
  const nachrichtlichBewirtung = () => euer().getByRole("row", { name: /Nachrichtlich: Nicht abziehbare Bewirtungsaufwendungen \(30 %\)/ });
  const nachrichtlichGeschenke = () => euer().getByRole("row", { name: /Nachrichtlich: Nicht abziehbare Geschenke \(über 50 € je Empfänger und Jahr\)/ });
  const cents = async (zeile: Locator) => {
    const text = (await zeile.getByRole("cell").textContent()) ?? "";
    return Math.round(Number(text.replace(/[^\d,-]/g, "").replace(",", ".")) * 100);
  };
  const gewinn = () => euer().getByRole("row", { name: /^(Gewinn|Verlust) / });
  const summeAusgaben = () => euer().getByRole("row", { name: /^Summe Betriebsausgaben / });

  // Ohne solche Belege keine der Zeilen
  await go(`/auswertungen?jahr=${YEAR}`);
  await expect(euer()).toBeVisible();
  await expect(nachrichtlichBewirtung()).toHaveCount(0);
  await expect(nachrichtlichGeschenke()).toHaveCount(0);
  const gewinnVorher = await cents(gewinn());
  const ausgabenVorher = await cents(summeAusgaben());

  const buchen = async (datei: string, lieferant: string, nummer: string, kategorie: "bewirtung" | "geschenkeNichtAbziehbar", betrag: () => Promise<void>) => {
    await go("/belege");
    await page.locator("input[type=file][multiple]").setInputFiles([{ name: datei, mimeType: "image/jpeg", buffer: await receiptJpeg(browser, lieferant) }]);
    await expect(page.getByText(`${datei}: abgelegt.`)).toBeVisible();
    await page.getByRole("link", { name: datei }).first().click();
    await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
    await page.locator("#beleg-form").waitFor();
    await page.getByLabel("Lieferant", { exact: true }).fill(lieferant);
    await page.getByLabel("Rechnungsnummer").fill(nummer);
    await page.getByLabel("Belegdatum").fill(day(-4));
    await waehleKategorie(page.getByLabel("Kategorie"), kategorie);
    await betrag();
    await bezahlungWaehlen(page, "privat");
    await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
    await bestaetigen(page, "Buchen");
    await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  };
  // Bewirtung 200,00 € netto: 140,00 € sind abziehbar, 60,00 € erscheinen nachrichtlich
  await buchen("eur-bewirtung.jpg", "Restaurant Seeblick", "RS-3114", "bewirtung", () => nettoEintragen(page, "200,00"));
  // Präsentkorb 119,00 € brutto über der Freigrenze: nicht abziehbar, mit der Vorsteuer (§ 4 Abs. 5 Satz 1 Nr. 1 EStG)
  await buchen("eur-geschenk.jpg", "Feinkost Hafenstraße", "FH-3114", "geschenkeNichtAbziehbar", async () => {
    await aufBrutto(page);
    await bruttoFeld(page).fill("119,00");
  });

  await go(`/auswertungen?jahr=${YEAR}`);
  await expect(nachrichtlichBewirtung()).toContainText("60,00");
  await expect(nachrichtlichGeschenke()).toContainText("119,00");
  // Unter dem Ergebnis, in der Reihenfolge der CSV: Bewirtung, Geschenke (vor einer Gewerbesteuer)
  const zeilen = euer().locator("tbody").last().getByRole("row");
  await expect(zeilen.nth(0)).toHaveClass(/euer-result/);
  await expect(zeilen.nth(1)).toContainText("Bewirtungsaufwendungen");
  await expect(zeilen.nth(2)).toContainText("Geschenke");
  // Betriebsausgaben: 140,00 € abziehbare Bewirtung und 38,00 € Vorsteuer.
  expect(await cents(summeAusgaben())).toBe(ausgabenVorher + 17_800);
  expect(await cents(gewinn())).toBe(gewinnVorher - 17_800);
  // Ein Jahr ohne solche Belege zeigt sie nicht
  await go(`/auswertungen?jahr=${YEAR - 1}`);
  await expect(page.getByRole("table", { name: `Einnahmen-Überschuss-Rechnung ${YEAR - 1}` })).toBeVisible();
  await expect(page.getByRole("row", { name: /Nachrichtlich: Nicht abziehbare/ })).toHaveCount(0);
});

test("Seiten mit den Daten dieses Abschnitts ohne axe-Verstöße", async () => {
  await ohneAxeVerstoesse(page, ["/belege"]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});
