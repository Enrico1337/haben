import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { footerAction, pickOption } from "./pick-option.ts";
import { bestaetigen, fristenOeffnen, umzugSchritt } from "./einrichtung.ts";
import { editorAbschnittOeffnen } from "./editor-abschnitte.ts";
import { ANONYMOUS, chunks, currentYear, fakeEigeneSeite, firstLink, SESSION, USER } from "./daten.ts";
import { warteAufHydrierung } from "./warten.ts";

/**
 * Barrierefreiheit und Tastaturbedienung, mit den Daten und der Sitzung aus dem Grundbestand (Projekt „mit-daten“ in
 * playwright.config.ts). axe-core prüft jede Seite gegen WCAG 2.2 AA und die Best Practices von axe, nur im
 * Standard-Theme Wald, die Farbkontraste auch dunkel; die übrigen Farben prüft src/lib/theme-kontrast.test.ts an den Tokens. Die Tastaturtests melden sich ohne Maus an, springen mit dem
 * Sprunglink zum Inhalt und tabben durch die Seiten: Jedes Element mit Fokus muss einen sichtbaren Rahmen haben.
 * Jede Seite ist ein eigener Test, damit sie sich auf die Worker verteilen; geschrieben wird nichts.
 */

test.use({ storageState: SESSION });
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
/** Das Standard-Theme hell und dunkel (withTheme) */
const THEMES = ["wald", "wald:dunkel"];

const YEAR = currentYear();

const PAGES = [
  "/",
  "/rechnungen",
  "/rechnungen/neu",
  "/rechnungen/mahnwesen",
  "/rechnungen/wiederkehrend",
  "/rechnungen/wiederkehrend/neu",
  "/angebote",
  "/angebote/neu",
  "/auftragsbestaetigungen",
  "/auftragsbestaetigungen/neu",
  "/lieferscheine",
  "/artikel",
  "/leistungen",
  "/kontakte",
  "/kontakte/neu",
  "/belege",
  "/dauerbelege",
  "/dauerbelege/neu",
  "/ueberweisungen",
  "/lastschriften",
  "/pauschalen",
  "/anlagen",
  "/anlagen/neu",
  "/anlagen/fahrzeuge/neu",
  "/csv-import?art=anlagen",
  "/bank",
  // Geführte Einrichtung eines Zahlungsdienstleisters (#1951), Schritt 1
  "/bank/verbinden/stripe",
  "/bank/verbindungen",
  "/kasse",
  "/darlehen",
  "/umsatzsteuer",
  // Quartal, das nicht zum eingestellten Zeitraum passt: mit Hinweis und gesperrtem Senden
  `/umsatzsteuer/${YEAR}-Q1`,
  // Zusammenfassende Meldung, hier leer; mit der Leistung ins EU-Ausland und der Testübermittlung prüft sie belege-steuern-erklaerungen.spec.ts
  `/umsatzsteuer/zm/${YEAR + 1}-Q1`,
  `/jahreserklaerung/${YEAR}`,
  "/finanzamt",
  "/fristen",
  "/auswertungen",
  "/auswertungen/bwa?zeitraum=jahr&zeile=erloese",
  "/auswertungen/liquiditaet?horizont=12m",
  `/auswertungen/kunden?jahr=${YEAR}`,
  "/auswertungen/bwa?zeitraum=jahr&leer=1",
  "/buchungen",
  "/buchungen/neu",
  `/abschluss/${YEAR - 1}`,
  "/ausschuettungen",
  `/lohn/bescheinigung/${YEAR}`,
  "/lohn",
  "/lohn/mitarbeiter/neu",
  "/sv-meldeportal",
  // Lohnsteuer-Anmeldung für das Kalenderjahr: passt meist nicht zum Anmeldungszeitraum, mit Hinweis
  `/lohn/anmeldung/${YEAR}`,
  `/konten?jahr=${YEAR}`,
  `/konten/1200?jahr=${YEAR}`,
  "/einstellungen?bereich=import",
  "/einstellungen/umzug",
  // Altbelege aus der Web-Sicherung im Grundbestand, mit den Filtern Richtung und „Ohne Datei“
  "/archiv?ansicht=belege",
  "/archiv?ansicht=auftraege",
  "/archiv/auftrag/723bf34b-f8ab-48f0-b391-656af4b72a96",
  "/archiv?ansicht=belege&richtung=ausgabe&ohneDatei=true",
  "/textbausteine",
  "/einstellungen",
  "/einstellungen/gewinnermittlung",
  "/einstellungen?bereich=bereiche",
  "/einrichtung",
  "/einstellungen?bereich=rechnungen",
  "/einstellungen?bereich=gestaltung",
  "/einstellungen?bereich=elster",
  "/einstellungen?bereich=email",
  "/einstellungen?bereich=bank",
  "/einstellungen?bereich=ki",
  "/einstellungen?bereich=export",
  "/einstellungen?bereich=betrieb",
  "/einstellungen/verfahrensdokumentation",
  "/einstellungen?bereich=konten",
  "/einstellungen?bereich=seiten",
  "/einstellungen?bereich=sicherheit",
  "/einstellungen?bereich=persoenlich",
  "/einstellungen?bereich=waehrung",
  // So sieht die Steuerberatung Haben; ihre eigene Sicht und die Einladung prüft steuerberatung.spec.ts
  "/steuerberatung",
  // Link für ein neues Passwort, hier ungültig; das Formular prüft passwort.spec.ts (#2300)
  "/passwort-neu/ungueltig",
  "/sso/erneuern?v=123e4567-e89b-42d3-a456-426614174000",
];

/**
 * Repräsentative Seiten für Pull Requests und schnelle Läufe: zusammen decken sie jede Art von Liste, Formular,
 * Auswertung, Einstellung, Kontrollkästchen, Auswahlliste und Status ab. Alle Seiten aus PAGES laufen im Nacht- und
 * Release-Workflow (ci-voll.yml, E2E_VOLL=1); seiten.spec.ts lädt weiterhin jede Seite auf Desktop und Handy.
 */
const KERNSEITEN = [
  "/",
  "/rechnungen",
  "/rechnungen/neu",
  "/kontakte/neu",
  "/belege",
  "/dauerbelege/neu",
  "/pauschalen",
  "/anlagen/neu",
  "/bank",
  "/einstellungen?bereich=bank",
  "/kasse",
  `/umsatzsteuer/${YEAR}-Q1`,
  `/jahreserklaerung/${YEAR}`,
  "/finanzamt",
  "/fristen",
  "/auswertungen/bwa?zeitraum=jahr&zeile=erloese",
  "/auswertungen/liquiditaet?horizont=12m",
  "/buchungen",
  "/lohn",
  `/konten/1200?jahr=${YEAR}`,
  "/archiv",
  "/einstellungen?bereich=import",
  "/einstellungen",
  "/einstellungen?bereich=elster",
  "/einstellungen?bereich=email",
  "/einstellungen?bereich=export",
  "/einstellungen?bereich=betrieb",
  "/steuerberatung",
];

const A11Y_PAGES = process.env.E2E_VOLL === "1" ? PAGES : KERNSEITEN;

/** Für den dunklen Modus: Seiten, auf denen zusammen jede Art von Link, Knopf, Hinweis und Tabelle vorkommt */
const THEME_PAGES = [
  "/",
  "/rechnungen",
  "/rechnungen/neu",
  "/bank",
  "/einstellungen?bereich=bank",
  "/buchungen",
  `/konten/1200?jahr=${YEAR}`,
  "/fristen",
  "/auswertungen",
  "/auswertungen/bwa?zeitraum=jahr",
  "/auswertungen/liquiditaet",
  `/jahreserklaerung/${YEAR}`,
  "/archiv",
  "/einstellungen?bereich=import",
  "/einstellungen?bereich=elster",
  "/einstellungen?bereich=export",
  "/einstellungen?bereich=betrieb",
];

/** Anmelden nur mit der Tastatur: Tab, Enter und Tippen */
async function signInByKeyboard(p: Page) {
  await p.goto("/login");
  await warteAufHydrierung(p);
  await tabTo(p, "Passwort verwenden");
  await p.keyboard.press("Enter");
  // Das E-Mail-Feld hat den Fokus, sobald der Knopf verschwunden ist
  await expect(p.getByLabel("E-Mail")).toBeFocused();
  await p.keyboard.type(USER.email);
  await p.keyboard.press("Tab");
  await expect(p.getByLabel("Passwort")).toBeFocused();
  await p.keyboard.type(USER.password);
  await p.keyboard.press("Enter");
  await p.waitForURL((url) => !url.pathname.startsWith("/login"));
}

/** Tab drücken, bis das Element mit diesem Namen den Fokus hat */
async function tabTo(p: Page, name: string, max = 80) {
  for (let i = 0; i < max; i++) {
    await p.keyboard.press("Tab");
    const label = await p.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      // biome-ignore lint/performance/useDomNodeTextContent: gemeint ist der sichtbare Text
      return (el?.getAttribute("aria-label") ?? el?.innerText ?? "").trim();
    });
    if (label === name || label.endsWith(`\n${name}`)) return;
  }
  throw new Error(`„${name}“ ist mit Tab nicht erreichbar`);
}

/** Klappt die einklappbaren Abschnitte der Firmendaten auf (#1253); Felder in zugeklappten Abschnitten sind nicht sichtbar */
async function firmaAufklappen(page: Page) {
  for (const abschnitt of await page.locator("form[aria-labelledby=company-heading] details").all()) {
    if (!(await abschnitt.evaluate((d) => (d as HTMLDetailsElement).open))) await abschnitt.locator("summary").click();
    await expect(abschnitt).toHaveAttribute("open", "");
  }
}

async function open(p: Page, path: string) {
  const response = await p.goto(path);
  expect(response?.status(), `${path} lädt`).toBeLessThan(400);
  await warteAufHydrierung(p);
  await expect(p.getByRole("heading", { level: 1 }).first()).toBeVisible();
}

/** axe-Verstöße als lesbare Liste, damit der Fehler im Testbericht sagt, was wo kaputt ist */
async function axe(p: Page, rules?: string[]) {
  const builder = new AxeBuilder({ page: p }).withTags(WCAG);
  if (rules) builder.withRules(rules);
  const { violations } = await builder.analyze();
  return violations.flatMap((v) =>
    v.nodes.map((n) => `${v.id} (${v.impact}): ${v.help} → ${n.target.join(" ")} ${n.failureSummary?.split("\n").slice(1).join(" ") ?? ""}`.trim()),
  );
}

/** Farbe und Modus vor dem ersten Laden setzen; das Skript im Kopf der Seite liest sie aus localStorage */
async function withTheme(p: Page, theme: string) {
  await p.addInitScript((t) => {
    const [farbe, modus = "hell"] = t.split(":");
    localStorage.setItem("haben-theme", farbe!);
    localStorage.setItem("haben-modus", modus);
  }, theme);
}

test("Anmeldeseite ohne Verstöße", async ({ browser }) => {
  const anonymous = await browser.newContext(ANONYMOUS);
  const p = await anonymous.newPage();
  await open(p, "/login");
  expect(await axe(p), "/login").toEqual([]);
  await p.getByRole("button", { name: "Passwort verwenden" }).click();
  expect(await axe(p), "/login mit Passwort").toEqual([]);
  await anonymous.close();
});

test("Anmelden nur mit der Tastatur", async ({ browser }) => {
  const anonymous = await browser.newContext(ANONYMOUS);
  await signInByKeyboard(await anonymous.newPage());
  await anonymous.close();
});

/** Seiten je Test: mehrere Seiten in einem Browser-Kontext laden die Skripte nur einmal */
const GROUP = 6;

// Prüft auf derselben geladenen Seite axe (WCAG 2.2 AA), Felder aus `Field` und Kontrollkästchen-Hinweise in einem Durchgang
for (const group of chunks(A11Y_PAGES, GROUP)) {
  test(`Ohne axe-Verstöße (WCAG 2.2 AA), Felder und Kontrollkästchen: ${group.join(", ")}`, async ({ page }) => {
    await withTheme(page, "wald");
    for (const path of group) {
      await open(page, path);
      // axe prüft Zugeklapptes nicht: Zeitraum und Dauerfristverlängerung der Voranmeldung stehen unter „Fristen und Zeitraum ändern“
      if (/^\/umsatzsteuer\/\d{4}-/.test(path)) await fristenOeffnen(page);
      expect.soft(await axe(page), path).toEqual([]);
      expect.soft(await fieldsOffComponent(page), `${path}: Alle Felder stammen aus der gemeinsamen Komponente`).toEqual([]);
      expect.soft(await checkboxHintProblems(page), `${path}: Kontrollkästchen-Hinweis`).toEqual([]);
    }
  });
}

for (const theme of THEMES.filter((t) => t !== "wald")) {
  test(`Farbkontraste im Theme ${theme}`, async ({ page }) => {
    test.setTimeout(300_000);
    await withTheme(page, theme);
    for (const path of THEME_PAGES) {
      await open(page, path);
      expect.soft(await axe(page, ["color-contrast", "link-in-text-block"]), `${theme} ${path}`).toEqual([]);
    }
  });
}

// Die Adresse der eigenen Seite aus dem Grundbestand steht erst zur Laufzeit fest; axe prüft auch den Inhalt im Rahmen
/** Seiten mit mehrzeiligen Feldern, Auswahlen und Eingaben; in dunklen Themes malt der Browser Felder ohne eigene Farbe grau */
const FIELD_PAGES = ["/rechnungen/neu", "/dauerbelege/neu", "/anlagen/neu", "/finanzamt", "/einstellungen", "/einstellungen?bereich=email"];

/** Sichtbare Felder, deren Hintergrund nicht ihre Theme-Fläche ist: offen `--surface`, gesperrt `--ground` */
function fieldsOffSurface(p: Page) {
  return p.evaluate(() => {
    const farbe = (token: string) => {
      const probe = document.createElement("div");
      probe.style.backgroundColor = `var(${token})`;
      document.body.append(probe);
      const wert = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return wert;
    };
    const [surface, ground] = [farbe("--surface"), farbe("--ground")];
    return (
      [...document.querySelectorAll<HTMLElement>("main input, main select, main textarea")]
        .filter((el) => !["checkbox", "radio", "hidden", "file", "range", "color"].includes((el as HTMLInputElement).type))
        .filter((el) => el.getClientRects().length > 0 && !el.closest(".search-box"))
        // Gesperrte Felder liegen auf dem Grund der Seite, offene auf der Fläche der Karte (DESIGN.md › Felder, #2117)
        .filter((el) => getComputedStyle(el).backgroundColor !== (el.matches(":disabled") ? ground : surface))
        .map(
          (el) =>
            `${el.tagName.toLowerCase()} ${el.getAttribute("aria-label") ?? el.getAttribute("name") ?? (el as HTMLInputElement).labels?.[0]?.textContent?.trim().slice(0, 40) ?? el.id}: ${getComputedStyle(el).backgroundColor}`,
        )
    );
  });
}

for (const theme of THEMES.filter((t) => t.endsWith(":dunkel"))) {
  test(`Eingabefelder auf der Theme-Fläche im Theme ${theme}`, async ({ page }) => {
    await withTheme(page, theme);
    for (const path of FIELD_PAGES) {
      await open(page, path);
      await page.evaluate(() => {
        for (const d of document.querySelectorAll("details")) d.open = true;
      });
      expect.soft(await fieldsOffSurface(page), `${path}: Felder ohne Theme-Fläche`).toEqual([]);
    }
  });

  // Die Kennzahlen der Voranmeldung sind erst nach „Werte von Hand ändern“ Eingabefelder (Review #364)
  test(`Kennzahlen der Voranmeldung auf der Theme-Fläche im Theme ${theme}`, async ({ page }) => {
    await withTheme(page, theme);
    let path = "";
    for (const candidate of [`/umsatzsteuer/${YEAR}-Q1`, `/umsatzsteuer/${YEAR}-03`, `/umsatzsteuer/${YEAR - 1}-03`, `/umsatzsteuer/${YEAR + 1}-03`]) {
      await open(page, candidate);
      if (await page.getByRole("button", { name: /^Werte von Hand ändern/ }).count()) {
        path = candidate;
        break;
      }
    }
    expect(path, "Voranmeldung zum Ändern von Hand").not.toBe("");
    await page.getByRole("button", { name: /^Werte von Hand ändern/ }).click();
    await expect(page.locator(".kz-row input").first()).toBeVisible();
    expect(await fieldsOffSurface(page), `${path}: Felder ohne Theme-Fläche`).toEqual([]);
  });
}

for (const [device, viewport] of [
  ["Desktop", { width: 1440, height: 900 }],
  ["Handy", { width: 320, height: 720 }],
] as const) {
  test(`Eigene Seite ohne axe-Verstöße (${device})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await withTheme(page, "wald");
    await fakeEigeneSeite(page);
    const path = await firstLink(page, "/einstellungen?bereich=seiten", /^\/seiten\/[0-9a-f-]{36}$/);
    expect(path, "Der Grundbestand hat eine eigene Seite angelegt").not.toBeNull();
    await open(page, path!);
    await expect(page.frameLocator("iframe").getByRole("heading", { name: "Offene Bestellungen" })).toBeVisible();
    expect(await axe(page), path!).toEqual([]);
  });
}

// Stammdaten des Minijobbers aus dem Grundbestand; die Adresse steht erst zur Laufzeit fest
test("Stammdaten eines Mitarbeiters ohne axe-Verstöße", async ({ page }) => {
  await withTheme(page, "wald");
  const path = await firstLink(page, "/lohn", /^\/lohn\/mitarbeiter\/[0-9a-f-]{36}$/);
  expect(path, "Der Grundbestand hat einen Mitarbeiter angelegt").not.toBeNull();
  await open(page, path!);
  expect(await axe(page), path!).toEqual([]);
});

// Dauerbeleg aus dem Grundbestand mit angelegtem Beleg
test("Dauerbeleg ohne axe-Verstöße", async ({ page }) => {
  await withTheme(page, "wald");
  const path = await firstLink(page, "/dauerbelege", /^\/dauerbelege\/[0-9a-f-]{36}$/);
  expect(path, "Der Grundbestand hat einen Dauerbeleg angelegt").not.toBeNull();
  await open(page, path!);
  expect(await axe(page), path!).toEqual([]);
});

// Privatnutzung eines Fahrzeugs außerhalb von GmbH und UG als eigener Abschnitt (#3146); angehakt, gespeichert wird nicht
test("Anlagenformular: Privatnutzung mit Überschrift, Umsatzsteuerhinweis und Monatsvorschau ohne axe-Verstöße (#3192)", async ({ page }) => {
  await withTheme(page, "wald");
  await open(page, "/anlagen/neu");
  const angaben = page.getByRole("region", { name: "Angaben" });
  const art = angaben.getByRole("combobox", { name: "Art", exact: true });
  await expect(art).toHaveText("Fahrzeug");
  await expect(angaben.getByRole("heading", { level: 3 })).toHaveText(["Anlage", "Abschreibung", "Abgang", "Privatnutzung", "Notiz"]);
  const privat = angaben.getByRole("region", { name: "Privatnutzung" });
  await privat.getByRole("checkbox", { name: "Auch privat genutzt", exact: true }).check();
  await expect(privat.getByLabel("Bruttolistenpreis (€)")).toBeVisible();
  expect(await axe(page), "/anlagen/neu mit Privatnutzung").toEqual([]);
  const ust = privat.getByRole("checkbox", { name: "Umsatzsteuer auf die Privatnutzung", exact: true });
  const hinweis = "Ohne Vorsteuerabzug beim Kauf oder als Kleinunternehmer fällt keine Umsatzsteuer an.";
  await expect.soft(ust).toHaveAccessibleDescription(hinweis);
  await angaben.getByLabel("Anschaffungsdatum").fill("2025-01-01");
  await privat.getByLabel("Bruttolistenpreis (€)").fill("40000");
  await ust.focus();
  expect.soft(await checkboxHintProblems(page), "Privatnutzung mit Listenpreis").toEqual([]);
  await expect(ust).toHaveAccessibleDescription(hinweis);
  await expect(privat).toContainText("Je Monat 100,00 € Entnahme, Umsatzsteuer 60,80 € auf 320,00 €");
  expect(await axe(page), "/anlagen/neu mit Privatnutzung und Listenpreis").toEqual([]);
  await ust.uncheck();
  await expect(privat).toContainText("Je Monat 100,00 € Entnahme. Gebucht wird mit der AfA zum Jahresende.");
  // Nur bei Fahrzeugen und Sonstigen Transportmitteln (Fahrrad, #530), nicht bei Büroausstattung
  await pickOption(art, "Büromöbel und Büroeinrichtung");
  await expect(angaben.getByRole("heading", { level: 3 })).toHaveText(["Anlage", "Abschreibung", "Abgang", "Notiz"]);
});

test.describe("Handy", () => {
  test.use({ viewport: { width: 320, height: 720 } });

  test("Offenes Menü ohne Verstöße, Escape schließt das Menü", async ({ page }) => {
    await withTheme(page, "wald");
    await open(page, "/");
    const menu = page.getByRole("button", { name: "Menü" });
    await tabTo(page, "Menü");
    await page.keyboard.press("Enter");
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    expect(await axe(page), "Handy, Menü offen").toEqual([]);
    // Mit Tab ins Menü, Escape schließt es und der Fokus steht wieder auf dem Menüknopf
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Übersicht" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toBeFocused();
  });

  test("Archiv: Der gewählte Reiter steht im Bild, auch per Link geöffnet", async ({ page }) => {
    // Die fünf Reiter brechen um; ein hinterer gewählter stünde sonst rechts außerhalb (#2112)
    // „dateien“ prüft der Test darunter: kein Reiter außerhalb
    for (const ansicht of ["buchungen", "belege"]) {
      await open(page, ansicht === "belege" ? "/archiv" : `/archiv?ansicht=${ansicht}`);
      const gewaehlt = page.getByRole("navigation", { name: "Bereich wählen" }).locator('[aria-current="page"]');
      // Seitlich ganz im Bild; senkrecht schneidet die Leiste den Unterstrich um 1px (margin-bottom: -1px)
      await expect(async () => {
        const box = await gewaehlt.boundingBox();
        expect(box, ansicht).not.toBeNull();
        expect(box!.x, ansicht).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width, ansicht).toBeLessThanOrEqual(320);
      }).toPass();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });

  test("Reiter brechen um statt seitlich zu rollen: Archiv, CSV-Import und Rechnungen zeigen alle Reiter (#2112)", async ({ page }) => {
    for (const path of ["/archiv?ansicht=dateien", "/csv-import?art=anlagen", "/rechnungen"]) {
      await open(page, path);
      const leiste = page.locator("nav.tabs");
      const { rollt, ausserhalb } = await leiste.evaluate((nav) => ({
        rollt: nav.scrollWidth - nav.clientWidth,
        ausserhalb: [...nav.children]
          .filter((reiter) => {
            const { left, right } = reiter.getBoundingClientRect();
            return left < 0 || right > window.innerWidth;
          })
          .map((reiter) => reiter.textContent),
      }));
      expect(rollt, `${path}: Leiste rollt seitlich`).toBeLessThanOrEqual(0);
      expect(ausserhalb, path).toEqual([]);
    }
  });

  test.describe("mit Touch", () => {
    test.use({ hasTouch: true, isMobile: true });

    // Prüft auf derselben geladenen Seite axe bei 320 px (WCAG 1.4.10) und 44px-Touch-Ziele bei 390 px (DESIGN.md, #2111)
    for (const group of chunks(A11Y_PAGES, GROUP)) {
      test(`Ohne axe-Verstöße und 44px-Touch-Ziele: ${group.join(", ")}`, async ({ page }) => {
        await withTheme(page, "wald");
        for (const path of group) {
          await page.setViewportSize({ width: 320, height: 720 });
          await open(page, path);
          expect.soft(await axe(page), `Handy ${path}`).toEqual([]);
          await page.setViewportSize({ width: 390, height: 844 });
          expect.soft(await smallTouchCheckboxes(page), `${path}: Kästchen und Optionsfelder 44px hoch`).toEqual([]);
        }
      });
    }

    test("Zeitraumwahl bei 320 px: Monat, Zeitraum und Jahr stehen ganz in der Auswahl, die Pfeile bleiben 44 px breit (#2112)", async ({ page }) => {
      const jahr = currentYear();
      // September ist der längste Monatsname, „Ganzes Jahr“ der längste Zeitraum in Konten, Kontenblatt und BWA
      for (const path of [
        `/buchungen?jahr=${jahr}&monat=9`,
        `/lohn?jahr=${jahr}&monat=9`,
        `/konten?jahr=${jahr}&zeitraum=m9`,
        `/auswertungen/bwa?jahr=${jahr}&zeitraum=m9`,
        `/konten?jahr=${jahr}&zeitraum=jahr`,
        `/konten/1200?jahr=${jahr}&zeitraum=jahr`,
        `/auswertungen/bwa?jahr=${jahr}&zeitraum=jahr`,
      ]) {
        await open(page, path);
        await page.evaluate(() => document.fonts.ready);
        const wahl = page.locator(".page-head .zeitraum-wahl");
        // Breite des gewählten Texts gegen den Platz zwischen den Innenabständen (rechts liegt der Pfeil der Auswahl)
        const zuKnapp = await wahl.locator("select").evaluateAll((felder) =>
          (felder as HTMLSelectElement[]).flatMap((feld) => {
            const stil = getComputedStyle(feld);
            const kontext = document.createElement("canvas").getContext("2d")!;
            kontext.font = stil.font;
            const text = feld.options[feld.selectedIndex]!.text;
            const breite = Math.ceil(kontext.measureText(text).width);
            const platz = feld.clientWidth - parseFloat(stil.paddingLeft) - parseFloat(stil.paddingRight);
            return breite > platz ? [`${text}: ${breite} px Text, ${platz} px Platz`] : [];
          }),
        );
        expect(zuKnapp, path).toEqual([]);
        for (const pfeil of await wahl.getByRole("link").all()) expect((await pfeil.boundingBox())?.width, path).toBeGreaterThanOrEqual(44);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320);
      }
    });

    test("Zeitraumwahl bei 320 px: Das Jahr weicht auch neben einem langen freien Zeitraum im Kontenblatt nicht (#2112)", async ({ page }) => {
      const jahr = currentYear();
      // Von–bis aus der BWA ist die längste Option; ohne Pfeile bleibt ihr Platz, das gesperrte Jahr muss trotzdem ganz stehen
      await open(page, `/konten/1200?von=${jahr}-03-01&bis=${jahr}-05-15`);
      await page.evaluate(() => document.fonts.ready);
      const feld = page.locator(".page-head .zeitraum-wahl").getByRole("combobox", { name: "Jahr", exact: true });
      await expect(feld).toBeDisabled();
      const { breite, platz } = await feld.evaluate((element) => {
        const auswahl = element as HTMLSelectElement;
        const stil = getComputedStyle(auswahl);
        const kontext = document.createElement("canvas").getContext("2d")!;
        kontext.font = stil.font;
        return {
          breite: Math.ceil(kontext.measureText(auswahl.options[auswahl.selectedIndex]!.text).width),
          platz: auswahl.clientWidth - parseFloat(stil.paddingLeft) - parseFloat(stil.paddingRight),
        };
      });
      expect(platz, `${jahr}: ${breite} px Text`).toBeGreaterThanOrEqual(breite);
    });

    // Der Hinweis stand in Klammern im Label, zählte zum Namen und brach den Text um, das Kästchen stand mittig daneben (#3162)
    test("Anlagenformular bei 320 px: „Auch privat genutzt“ mit dem Hinweis zur Listenpreismethode darunter, das Kästchen bündig mit dem Text", async ({
      page,
    }) => {
      await withTheme(page, "wald");
      await open(page, "/anlagen/neu");
      const angaben = page.getByRole("region", { name: "Angaben" });
      const kasten = page.getByRole("checkbox", { name: "Auch privat genutzt", exact: true });
      await expect(kasten).toHaveAccessibleDescription(
        "Jeden Monat zählt ein Teil des Bruttolistenpreises als Entnahme (Listenpreismethode, ohne Fahrtenbuch).",
      );
      await kasten.check();
      await expect(angaben.getByLabel("Bruttolistenpreis (€)")).toBeVisible();
      // Erste Zeile des Texts im Label; der Hinweis rückt auf ihre linke Kante ein (.checkbox-hinted)
      const lage = await angaben.locator(".checkbox-hinted", { has: kasten }).evaluate((block) => {
        const label = block.querySelector("label.checkbox")!;
        const text = [...label.childNodes].find((knoten) => knoten.nodeType === Node.TEXT_NODE && knoten.textContent?.trim())!;
        const bereich = document.createRange();
        bereich.selectNodeContents(text);
        const zeile = bereich.getClientRects()[0]!;
        const box = label.querySelector("input")!.getBoundingClientRect();
        const hinweis = block.querySelector<HTMLElement>(".field-hint")!;
        return {
          versatz: box.top - zeile.top,
          einzug: hinweis.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(hinweis).paddingLeft) - zeile.left,
        };
      });
      // Oberkante des Kästchens auf der Höhe der ersten Textzeile; mittig neben zwei Zeilen läge es rund 9px tiefer
      expect(Math.abs(lage.versatz), "Kästchen oben bündig mit dem Text").toBeLessThanOrEqual(4);
      expect(Math.abs(lage.einzug), "Hinweis fluchtet mit dem Text").toBeLessThanOrEqual(1);
      expect(await axe(page), "/anlagen/neu, Privatnutzung angehakt").toEqual([]);
    });
  });
});

// Über 520 px reicht die Breite für die fünf Reiter des Archivs noch nicht überall: bis gut 760 px ohne und bis gut 1050 px mit
// Seitenleiste. Ohne Nachrücken (#2112) muss die Leiste auch dort alle zeigen
for (const breite of [600, 1024]) {
  test(`Archiv bei ${breite} px: Die Reiter rollen nicht seitlich, der gewählte steht im Bild (#2112)`, async ({ page }) => {
    await page.setViewportSize({ width: breite, height: 800 });
    for (const ansicht of ["dateien", "buchungen"]) {
      await open(page, `/archiv?ansicht=${ansicht}`);
      const leiste = page.getByRole("navigation", { name: "Bereich wählen" });
      const { rollt, gewaehlt } = await leiste.evaluate((nav) => {
        const rahmen = nav.getBoundingClientRect();
        const { left, right } = nav.querySelector('[aria-current="page"]')!.getBoundingClientRect();
        return { rollt: nav.scrollWidth - nav.clientWidth, gewaehlt: left >= rahmen.left && right <= rahmen.right };
      });
      expect(rollt, `${ansicht}: Leiste rollt seitlich`).toBeLessThanOrEqual(0);
      expect(gewaehlt, `${ansicht}: gewählter Reiter im Bild`).toBe(true);
    }
  });
}

test("Sprunglink führt zum Inhalt, Seitenwechsel per Tastatur setzt den Fokus auf den Inhalt", async ({ page }) => {
  await open(page, "/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Zum Inhalt springen" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  // Der nächste Tab landet im Inhalt, nicht wieder in der Navigation
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest("main")))).toBe(true);

  await open(page, "/");
  await tabTo(page, "Rechnungen");
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/rechnungen$/);
  await expect(page.getByRole("main")).toBeFocused();
  await expect(page.getByRole("heading", { name: "Rechnungen", level: 1 })).toBeVisible();
});

const FOCUS_PAGES = [
  "/",
  "/rechnungen",
  "/rechnungen/neu",
  "/belege",
  "/bank",
  "/kasse",
  "/kontakte",
  "/auswertungen",
  "/fristen",
  "/einstellungen",
  "/einstellungen?bereich=export",
  "/einstellungen?bereich=betrieb",
];

for (const group of chunks(FOCUS_PAGES, GROUP)) {
  test(`Jedes Element mit Tastaturfokus hat einen sichtbaren Rahmen: ${group.join(", ")}`, async ({ page }) => {
    for (const path of group) await visibleFocus(page, path);
  });
}

async function visibleFocus(page: Page, path: string) {
  await open(page, path);
  const seen = new Set<string>();
  for (let i = 0; i < 120; i++) {
    await page.keyboard.press("Tab");
    const focus = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const id = el.outerHTML.slice(0, 120);
      // Versteckte Dateiauswahl: den Rahmen trägt der sichtbare Knopf daneben
      const shown = el.classList.contains("visually-hidden") && el.nextElementSibling ? (el.nextElementSibling as HTMLElement) : el;
      const style = getComputedStyle(shown);
      const ring = style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2;
      // Das Suchfeld zeigt den Fokus am umgebenden Kasten
      const box = el.closest(".search-box");
      const boxRing = box ? getComputedStyle(box).outlineStyle !== "none" : false;
      // SVG-Elemente (Monate im Diagramm) markieren den Fokus selbst
      const svg = el instanceof SVGElement && getComputedStyle(el.querySelector(".hit") ?? el).strokeWidth !== "0px";
      return { id, visible: ring || boxRing || svg };
    });
    if (!focus || seen.has(focus.id)) break;
    seen.add(focus.id);
    expect.soft(focus.visible, `${path}: sichtbarer Fokus auf ${focus.id}`).toBe(true);
  }
  expect(seen.size, `${path}: mit Tab erreichbare Elemente`).toBeGreaterThan(5);
}

test("Seitenwechsel über einen Link im Inhalt setzt den Fokus auf den Inhalt", async ({ page }) => {
  // Von der Übersicht auf eine andere Seite: der Link verschwindet mit der Übersicht, der Fokus darf nicht verloren gehen
  await open(page, "/");
  await page.getByRole("main").getByRole("link", { name: "Neue Rechnung" }).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/rechnungen\/neu$/);
  await expect(page.getByRole("button", { name: "Speichern", exact: true })).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
});

test("Archiv: Nur der gewählte Bereich und die gewählten Filter tragen aria-current", async ({ page }) => {
  // TanStack Router setzt aria-current="page" selbst, sobald die Suchparameter eines Links nur teilweise passen;
  // „Alle“ und „Umzug“ setzen ihren Parameter auf undefined und galten deshalb immer als aktiv
  await open(page, "/archiv?ansicht=belege&richtung=ausgabe&ohneDatei=true");
  const current = (scope: ReturnType<Page["getByRole"]>) =>
    scope.getByRole("link").evaluateAll((links) => links.filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.textContent));
  expect(await current(page.getByRole("navigation", { name: "Bereich wählen" }))).toEqual(["Belege"]);
  expect(await current(page.getByRole("group", { name: "Richtung" }))).toEqual(["Ausgaben", "Ohne Datei"]);

  await open(page, "/archiv?ansicht=belege");
  expect(await current(page.getByRole("group", { name: "Richtung" }))).toEqual(["Alle"]);
});

test("Feld aus der gemeinsamen Komponente: Nur der Name klickt, der Hinweis gehört zur Beschreibung", async ({ page }) => {
  await open(page, "/kontakte/neu");
  const feld = page.getByRole("textbox", { name: "Straße und Hausnummer", exact: true });
  const flaeche = await feld.boundingBox();
  if (!flaeche) throw new Error("Feld ohne Fläche");

  // Auf Höhe des Feldnamens am rechten Rand des Felds: dort steht nichts mehr
  await page.mouse.click(flaeche.x + flaeche.width - 8, flaeche.y - 14);
  await expect(feld).not.toBeFocused();
  await page.getByText("Straße und Hausnummer", { exact: true }).click();
  await expect(feld).toBeFocused();

  const adresszusatz = page.getByRole("textbox", { name: "Adresszusatz", exact: true });
  await expect(adresszusatz).toHaveAccessibleDescription(/Abteilung, c\/o, Gebäude/);
});

/**
 * Felder, die nicht über `Field` gebaut sind: ein umschließendes `label.field`, oder ein Feldname, dessen `for` ins Leere zeigt.
 * Die `legend.field-label` einer `FieldGroup` hat kein `for`: Sie benennt das `fieldset.field` selbst.
 */
function fieldsOffComponent(p: Page) {
  return p.evaluate(() => {
    const where = (el: Element) => `${el.tagName.toLowerCase()}.${el.className} „${(el.textContent ?? "").trim().slice(0, 40)}“`;
    const wrapping = [...document.querySelectorAll("label.field")].map((el) => `umschließendes ${where(el)}`);
    const dangling = [...document.querySelectorAll(".field")].flatMap((field) => {
      const name = field.querySelector(":scope > .field-label");
      if (!name || (name.tagName === "LEGEND" && field.tagName === "FIELDSET")) return [];
      const id = name.getAttribute("for");
      const target = id ? document.getElementById(id) : null;
      const labels = target && "labels" in target ? [...((target as HTMLInputElement).labels ?? [])] : [];
      return labels.includes(name as HTMLLabelElement) ? [] : [`Feldname ohne Feld: ${where(name)} (for=${id})`];
    });
    return [...wrapping, ...dangling];
  });
}

/** Verweise (`aria-describedby`, `aria-labelledby`, `list`), deren Ziel im Dokument fehlt, als lesbare Liste */
function danglingReferences(p: Page) {
  return p.evaluate(() =>
    ["aria-describedby", "aria-labelledby", "list"].flatMap((name) =>
      [...document.querySelectorAll(`[${name}]`)].flatMap((el) =>
        (el.getAttribute(name) ?? "")
          .split(/\s+/)
          .filter((id) => id && !document.getElementById(id))
          .map((id) => `${el.tagName.toLowerCase()} ${name}→${id}`),
      ),
    ),
  );
}

test("Felder mit zustandsabhängigem Hinweis verweisen auf vorhandene Ziele: Zahlungsart Lastschrift", async ({ page }) => {
  await open(page, "/rechnungen/wiederkehrend/neu");
  // Die Zahlungsart steht eingeklappt unter „Zahlung“ (#355)
  await editorAbschnittOeffnen(page, "Zahlung");
  const zahlungsart = page.getByLabel("Zahlungsart", { exact: true });
  for (const art of ["Überweisung", "SEPA-Lastschrift"]) {
    await pickOption(zahlungsart, art);
    expect(await danglingReferences(page), art).toEqual([]);
  }
  await expect(zahlungsart).toHaveAccessibleDescription(/Jede Rechnung nimmt das jüngste Mandat/);
});

/**
 * Kontrollkästchen und Optionsfelder mit Hinweis: Er steht nie im umschließenden `<label>` (sonst zählt er zum Namen) und
 * folgt dem Label als `.field-hint` (bei einem Fehler nach der `.field-error`), auf den die Eingabe per `aria-describedby`
 * zeigt (DESIGN.md, Felder). Ein Absatz oder `span` an dieser Stelle ohne diese Verknüpfung gilt als Hinweis, der es nicht ist.
 */
function checkboxHintProblems(p: Page) {
  return p.evaluate(() => {
    const where = (el: Element) =>
      `${el.tagName.toLowerCase()}[name=${el.getAttribute("name")}] „${(el.parentElement?.textContent ?? "").trim().slice(0, 40)}“`;
    return [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"], input[type="radio"]')].flatMap((input) => {
      const labels = [...(input.labels ?? [])];
      const ids = (input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
      const inLabel = ids.filter((id) => labels.some((label) => label.contains(document.getElementById(id))));
      const hint = labels.some((label) => label.querySelector(".field-hint"));
      if (inLabel.length || hint) return [`${where(input)} trägt den Hinweis im Label (${inLabel.join(", ") || ".field-hint"})`];
      return labels.flatMap((label) => {
        const first = label.nextElementSibling;
        const next = first?.classList.contains("field-error") ? first.nextElementSibling : first;
        if (!next || !["P", "SPAN"].includes(next.tagName) || next.classList.contains("banner") || !(next.textContent ?? "").trim()) return [];
        const linked = next.id !== "" && ids.includes(next.id);
        const text = (next.textContent ?? "").trim().slice(0, 40);
        if (!next.classList.contains("field-hint") || !linked) {
          return [`${where(input)}: Hinweis „${text}“ neben dem Label ist ${linked ? "kein .field-hint" : "nicht per aria-describedby verknüpft"}`];
        }
        // Einzug und Zeilenhöhe kommen aus .checkbox-hinted (styles.css)
        return label.parentElement?.classList.contains("checkbox-hinted") ? [] : [`${where(input)}: Hinweis „${text}“ steht nicht in .checkbox-hinted`];
      });
    });
  });
}

/** Jedes Kontrollkästchen und Optionsfeld mit Beschriftung ist auf Touchgeräten 44px hoch (DESIGN.md, #2111); `.row-check` hat kein Label */
function smallTouchCheckboxes(p: Page) {
  return p.evaluate(() =>
    [...document.querySelectorAll("label")]
      .filter((l) => l.querySelector("input[type=checkbox], input[type=radio]") && l.getClientRects().length > 0)
      .map((l) => ({ hoehe: l.getBoundingClientRect().height, text: (l.textContent ?? "").trim().slice(0, 40) }))
      .filter(({ hoehe }) => hoehe < 44)
      .map(({ hoehe, text }) => `„${text}“ ${Math.round(hoehe)}px`),
  );
}

/** Der Schalter steht seit #2459 unter Einstellungen › Fremdwährung; umgeschaltet wird er nur in basiszinssatz.spec.ts, hier wird er gelesen */
const TAGESKURS = "Tageskurs statt USt-Umrechnungskurs (vom Finanzamt gestattet)";

test.describe("Kontrollkästchen mit Hinweis am Handy", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  // Auf Touchgeräten sind Felder und Zeilen mit Kästchen 44px hoch (DESIGN.md); der Hinweis darunter nimmt davon nichts weg
  test("Die Zeile mit dem Kästchen ist mindestens 44px hoch", async ({ page }) => {
    // Am Handy zeigt /einstellungen nur die Liste der Bereiche
    await open(page, "/einstellungen?bereich=firma");
    await firmaAufklappen(page);
    for (const name of ["Kleinunternehmer nach § 19 UStG", "Basiszinssatz automatisch abrufen"]) {
      const zeile = page.locator("label.checkbox", { has: page.getByRole("checkbox", { name, exact: true }) });
      const box = await zeile.boundingBox();
      expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
    }
    await open(page, "/einstellungen?bereich=waehrung");
    const tageskurs = page.locator("label.checkbox", { has: page.getByRole("checkbox", { name: TAGESKURS, exact: true }) });
    expect((await tageskurs.boundingBox())?.height ?? 0, TAGESKURS).toBeGreaterThanOrEqual(44);
  });
});

test.describe("Touch-Ziele und Dialoge am Handy", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  /** Rollt mit dem Mausrad über dem sichtbaren Teil des Elements weit nach unten, mehr als es selbst rollen kann */
  async function rollen(page: Page, ziel: Locator) {
    const box = (await ziel.boundingBox())!;
    const oben = Math.max(box.y, 0);
    const unten = Math.min(box.y + box.height, page.viewportSize()!.height);
    await page.mouse.move(box.x + box.width / 2, (oben + unten) / 2);
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 800);
    // Chromium rollt erst in späteren Frames (navigation-rollen.spec.ts)
    await page.evaluate(() => new Promise((fertig) => setTimeout(fertig, 500)));
  }

  /** Gegenprobe ohne Dialog: Dasselbe Rollen bewegt die Seite, sonst bewiese 0 danach nichts; dann zurück nach oben */
  async function rollenGeht(page: Page) {
    await rollen(page, page.locator("main"));
    await expect.poll(() => page.evaluate(() => window.scrollY), { message: "Rollen bewegt die Seite ohne Dialog" }).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  }

  // Am Ende der Liste gibt der Inhalt eines Dialogs das Rollen nicht an die Seite dahinter weiter (overscroll-behavior, #2111)
  test("Kontaktdialog: Rollen bis ans Ende bewegt die Seite dahinter nicht", async ({ page }) => {
    await open(page, "/rechnungen/neu");
    await rollenGeht(page);
    await page.getByRole("combobox", { name: "Kunde", exact: true }).click();
    await footerAction(page, "Neuen Kunden anlegen").click();
    const dialog = page.getByRole("dialog", { name: "Neuen Kunden anlegen" });
    await expect(dialog).toBeVisible();
    const formular = dialog.locator("form");
    await rollen(page, formular);
    await expect.poll(() => formular.evaluate((f) => f.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("Schnellsuche: Rollen über der Liste bewegt die Seite dahinter nicht", async ({ page }) => {
    await open(page, "/rechnungen/neu");
    await rollenGeht(page);
    await page.getByRole("button", { name: "Suche", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Befehlspalette" });
    await expect(dialog).toBeVisible();
    await rollen(page, dialog.locator(".cmd-list"));
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});

test("Kontrollkästchen mit Hinweis am Desktop: Name, Beschreibung, Flucht des Hinweises und Höhe der Zeile", async ({ page }) => {
  await open(page, "/einstellungen");
  await firmaAufklappen(page);
  const faelle = [
    { name: "Kleinunternehmer nach § 19 UStG", hinweis: /^Rechnungen ohne Umsatzsteuer, keine Voranmeldung/ },
    { name: "Basiszinssatz automatisch abrufen", hinweis: /^Haben fragt die Bundesbank nur nach dem 1\. Januar/ },
    { name: TAGESKURS },
  ];
  for (const { name, hinweis } of faelle) {
    // Der Tageskurs steht seit #2459 unter Fremdwährung
    if (name === TAGESKURS) await open(page, "/einstellungen?bereich=waehrung");
    const kasten = page.getByRole("checkbox", { name, exact: true });
    if (hinweis) {
      await expect(kasten, name).toHaveCount(1);
      await expect(kasten, name).toHaveAccessibleDescription(hinweis);
      // Der Name enthält den Hinweis nicht, die Beschreibung nicht den Namen: Nichts wird doppelt vorgelesen
      await expect(kasten, name).not.toHaveAccessibleDescription(new RegExp(name.slice(0, 12)));
    }
    // Linke Textkante: Beschriftung = Rand des span; Hinweis = Rand der Box plus ihr Innenabstand links
    const versatz = await page.locator(".checkbox-hinted", { has: kasten }).evaluate((el) => {
      const text = el.querySelector("label.checkbox > span")!.getBoundingClientRect().left;
      const hinweis = el.querySelector<HTMLElement>(".field-hint")!;
      return hinweis.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(hinweis).paddingLeft) - text;
    });
    expect(Math.abs(versatz), name).toBeLessThanOrEqual(1);
    // 44px gelten nur auf Touchgeräten (pointer: coarse); am Desktop bliebe sonst eine Leerzeile zwischen Text und Hinweis
    const zeile = page.locator("label.checkbox", { has: kasten });
    expect((await zeile.boundingBox())?.height ?? 99, name).toBeLessThan(44);
  }
});

test("Weniger Bewegung: Abschnitte klappen ohne Übergang auf und zu (DESIGN.md, Felder)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "/angebote/neu");
  const details = page.getByRole("region", { name: "Zahlungsplan", exact: true }).locator(":scope > details");
  // Der Inhalt gleitet über ::details-content; die allgemeine Regel für weniger Bewegung trifft nur Elemente, ::before und ::after
  const dauer = () => details.evaluate((element) => getComputedStyle(element, "::details-content").transitionDuration);
  expect(await dauer(), "zu").toMatch(/^0s(, 0s)*$/);
  await details.locator(":scope > summary").click();
  await expect(details).toHaveJSProperty("open", true);
  expect(await dauer(), "offen").toMatch(/^0s(, 0s)*$/);
});

test("Rechnungsart: Der Hinweis erscheint nur bei Abschlags- und Schlussrechnung, nicht bei der normalen Rechnung", async ({ page }) => {
  await open(page, "/rechnungen/neu");
  await editorAbschnittOeffnen(page, "Rechnungsart, E-Rechnung und Sprache");
  // Eine Auswahl wie die übrigen Felder des Editors (#355), kein natives select mehr
  const art = page.getByLabel("Rechnungsart", { exact: true });
  await expect(art).toHaveText("Rechnung");
  await expect(art).toHaveAccessibleDescription("");
  await pickOption(art, "Abschlagsrechnung");
  await expect(art).toHaveAccessibleDescription("Anzahlung vor Leistung oder Rechnung über eine bereits erbrachte Teilleistung.");
  const teilleistung = page.getByRole("checkbox", { name: "Teilleistung bereits erbracht", exact: true });
  await expect(teilleistung).not.toBeChecked();
  await expect(teilleistung).toHaveAccessibleDescription(
    "Umsatzsteuer entsteht bei Zahlungseingang; bei Soll-Versteuerung spätestens mit der Schlussleistung.",
  );
  // Der Hinweis wechselt mit dem Kästchen im selben Knoten, einer Live-Region (#3156)
  const folge = page.locator("#invoice-advance-hint");
  await expect(folge).toHaveAttribute("aria-live", "polite");
  await folge.evaluate((el) => el.setAttribute("data-e2e-vorher", ""));
  await teilleistung.check();
  await expect(teilleistung).toHaveAccessibleDescription("Bei Soll-Versteuerung entsteht die Umsatzsteuer mit der Teilleistung.");
  await expect(folge).toHaveAttribute("data-e2e-vorher", "");
  await pickOption(art, "Schlussrechnung");
  await expect(teilleistung).toBeHidden();
  await expect(art).toHaveAccessibleDescription(/^Über die gesamte Leistung/);
  await pickOption(art, "Rechnung");
  await expect(art).toHaveAccessibleDescription("");
});

/** Eingeklappte Abschnitte aufklappen, etwa „Google Play und App Store“ auf der Seite Verbindungen (#1951); ein offener fällt aus der Auswahl */
async function alleAufklappen(page: Page) {
  const zu = page.locator("details:not([open]) > summary");
  while ((await zu.count()) > 0) await zu.first().click();
  // Karten, die eingeklappt beginnen (EinklappKarte.tsx), etwa Enable Banking und FinTS
  const karten = page.locator('.einklapp-karte-knopf[aria-expanded="false"]');
  while ((await karten.count()) > 0) await karten.first().click();
}

/** Label in Name (WCAG 2.5.3): Der zugängliche Name jedes Dateiwählers enthält den sichtbaren Feldnamen */
async function nameEnthaeltFeldname(page: Page, stelle: string) {
  const pickers = page.locator(".file-picker");
  expect(await pickers.count(), `${stelle} hat einen Dateiwähler`).toBeGreaterThan(0);
  for (let i = 0; i < (await pickers.count()); i++) {
    const feld = pickers.nth(i).locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' field ')][1]");
    const sichtbar = ((await feld.locator(".field-label").first().textContent()) ?? "").trim();
    const maskiert = sichtbar.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    await expect(pickers.nth(i).locator("input[type=file]"), `${stelle} Nr. ${i + 1}: „${sichtbar}“`).toHaveAccessibleName(new RegExp(maskiert, "i"));
  }
}

/** Seiten mit dem Dateiwähler `FilePicker`; der Knopf daneben ist nur ein `span`, der Klick muss den Dialog selbst öffnen */
const FILE_PICKER_PAGES = [
  "/dauerbelege/neu",
  "/csv-import?art=kontakte",
  // Kontoabruf und Store-Berichte stehen gemeinsam unter Einstellungen › Bank
  "/einstellungen?bereich=bank",
  "/einstellungen?bereich=elster",
  "/archiv/auftrag/723bf34b-f8ab-48f0-b391-656af4b72a96",
];

test("Dateiwähler: Ein Klick auf „Datei wählen“ öffnet an jeder Stelle den Dialog und der Feldname benennt das Feld", async ({ page }) => {
  for (const path of FILE_PICKER_PAGES) {
    await open(page, path);
    await alleAufklappen(page);
    const pickers = page.locator(".file-picker");
    expect(await pickers.count(), `${path} hat einen Dateiwähler`).toBeGreaterThan(0);
    for (let i = 0; i < (await pickers.count()); i++) {
      const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 5_000 }), pickers.nth(i).locator(".btn").click()]);
      expect(chooser, `${path} Nr. ${i + 1}`).toBeTruthy();
    }
    await nameEnthaeltFeldname(page, path);
  }
  // Die Dateiwähler des Umzugs stehen auf seiner eigenen Seite, die Exporte im Schritt „Exporte ablegen“
  await open(page, "/einstellungen/umzug");
  await umzugSchritt(page, "Exporte ablegen");

  const imUmzug = page.getByRole("main").locator(".file-picker");
  expect(await imUmzug.count(), "Umzug hat einen Dateiwähler").toBeGreaterThan(0);
  for (let i = 0; i < (await imUmzug.count()); i++) {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 5_000 }), imUmzug.nth(i).locator(".btn").click()]);
    expect(chooser, `Umzug Nr. ${i + 1}`).toBeTruthy();
  }
});

test("Dateiwähler: Accountable im Umzug, der zugängliche Name enthält den sichtbaren Feldnamen", async ({ page }) => {
  // Accountable hat einen eigenen Upload, den der Umzug erst nach der Wahl der Quelle zeigt
  await open(page, "/einstellungen?bereich=import");
  await pickOption(page.getByRole("combobox", { name: "Bisherige Buchhaltung" }), "Accountable");
  await page.getByRole("link", { name: "Import starten" }).click();
  // Der Upload dieser Quelle muss da sein; der andere Dateiwähler der Seite (Archiv) stünde sonst für ihn
  await expect(page.getByLabel("Exportdatei (ZIP)")).toBeAttached();
  await nameEnthaeltFeldname(page, "Einstellungen › Import (Accountable)");
});

test("Dateiwähler im Graph-Versand: Klick öffnet den Dialog, Hinweis gehört zum Eingabefeld", async ({ page }) => {
  await open(page, "/einstellungen?bereich=email");
  await page.getByLabel("Versandweg").selectOption("graph");
  for (const name of ["Zertifikat", "Privater Schlüssel"]) {
    const feld = page
      .locator(".field", { has: page.getByText(name, { exact: false }) })
      .locator(".file-picker")
      .first();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 5_000 }), feld.locator(".btn").click()]);
    expect(chooser, name).toBeTruthy();
  }
});

// Kennzahlentabelle der Voranmeldung am Handy (#376): Bezeichnung über die volle Breite, darunter Bemessung und
// Steuer nebeneinander; nichts läuft unter ein Feld, keine Zeile wird zehnmal so hoch wie am Desktop
test("Kennzahlen der Voranmeldung am Handy: Bezeichnung über die volle Breite, nichts unter einem Feld", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await withTheme(page, "wald:dunkel");
  let gefunden = false;
  for (const candidate of [`/umsatzsteuer/${YEAR}-Q1`, `/umsatzsteuer/${YEAR}-03`, `/umsatzsteuer/${YEAR - 1}-03`, `/umsatzsteuer/${YEAR + 1}-03`]) {
    await open(page, candidate);
    if (await page.getByRole("button", { name: /^Werte von Hand ändern/ }).count()) {
      gefunden = true;
      break;
    }
  }
  expect(gefunden, "Voranmeldung zum Ändern von Hand").toBe(true);
  await page.getByRole("button", { name: /^Werte von Hand ändern/ }).click();
  await expect(page.locator(".kz-row input").first()).toBeVisible();

  const probleme = await page.evaluate(() => {
    const tabelle = document.querySelector<HTMLElement>(".kz-table");
    if (!tabelle) return ["keine Kennzahlentabelle"];
    const breite = tabelle.getBoundingClientRect().width;
    const meldungen: string[] = [];
    const zeilen = [...tabelle.querySelectorAll<HTMLElement>(".kz-row:not(.head):not(.total)")];
    if (zeilen.length < 5) meldungen.push(`nur ${zeilen.length} Zeilen`);
    for (const zeile of zeilen) {
      const kz = zeile.querySelector(".kz-num")?.textContent?.trim();
      const label = zeile.querySelector<HTMLElement>(".kz-label");
      if (!label) continue;
      const lr = label.getBoundingClientRect();
      if (lr.width < breite * 0.7) meldungen.push(`Kz ${kz}: Bezeichnung nur ${Math.round(lr.width)} von ${Math.round(breite)} px breit`);
      if (label.scrollWidth > label.clientWidth + 1) meldungen.push(`Kz ${kz}: Bezeichnung abgeschnitten`);
      // Eine Zeile am Desktop ist 64 px hoch; höchstens das Dreifache
      if (zeile.getBoundingClientRect().height > 192) meldungen.push(`Kz ${kz}: ${Math.round(zeile.getBoundingClientRect().height)} px hoch`);
      for (const feld of zeile.querySelectorAll<HTMLElement>("input, output, .kz-amount")) {
        const fr = feld.getBoundingClientRect();
        if (fr.width === 0) continue;
        if (fr.top < lr.bottom - 1 && fr.bottom > lr.top + 1) meldungen.push(`Kz ${kz}: Feld überlappt die Bezeichnung`);
        if (fr.right > breite + tabelle.getBoundingClientRect().left + 1) meldungen.push(`Kz ${kz}: Feld ragt über den Rand`);
      }
    }
    return meldungen;
  });
  expect(probleme).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  // axe zählt bei der Zielgröße auch, was die feste Navigation an der aktuellen Scrollposition halb verdeckt; das hängt
  // davon ab, wohin der Klick die Seite gerollt hat, nicht vom Layout. Vom Seitenanfang aus prüft axe jedes Mal dasselbe
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await axe(page), "axe am Handy").toEqual([]);
});

test("Befehlspalette: Strg+K, Tastatursteuerung, Fokus-Rückgabe und axe hell, dunkel und am Handy", async ({ page }) => {
  await withTheme(page, "wald");
  await open(page, "/");

  const uebersicht = page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Übersicht" });
  await uebersicht.focus();
  await page.keyboard.press("Control+k");

  const dialog = page.getByRole("dialog", { name: "Befehlspalette" });
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole("combobox");
  await expect(input).toBeFocused();

  await input.fill("Rheinpixel");
  const alle = dialog.getByRole("link", { name: "Alle anzeigen: Rechnungen" });
  await expect(alle).toBeVisible();

  const davor = await input.getAttribute("aria-activedescendant");
  await page.keyboard.press("ArrowDown");
  const danach = await input.getAttribute("aria-activedescendant");
  expect(danach).toBeTruthy();
  expect(danach).not.toBe(davor);

  await page.keyboard.press("ArrowUp");
  expect(await input.getAttribute("aria-activedescendant")).toBe(davor);

  await page.keyboard.press("End");
  const amEnde = await input.getAttribute("aria-activedescendant");
  expect(amEnde).toBeTruthy();
  expect(amEnde).not.toBe(davor);

  await page.keyboard.press("Home");
  expect(await input.getAttribute("aria-activedescendant")).toBe(davor);

  // Aktionen (#1052) mit derselben Trefferzeile wie Seiten und Daten
  await input.fill("neu");
  await expect(dialog.getByRole("group", { name: "Aktionen" }).getByRole("option")).toHaveCount(3);
  expect(await axe(page), "Befehlspalette mit Aktionen").toEqual([]);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(uebersicht).toBeFocused();

  for (const theme of THEMES) {
    await withTheme(page, theme);
    await open(page, "/");
    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();
    await input.fill("Rheinpixel");
    await expect(alle).toBeVisible();
    expect.soft(await axe(page), `Befehlspalette im Theme ${theme}`).toEqual([]);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await withTheme(page, "wald:dunkel");
  await open(page, "/");
  await page.keyboard.press("Control+k");
  await expect(dialog).toBeVisible();
  await input.fill("Rheinpixel");
  await expect(alle).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  expect(await axe(page), "Befehlspalette am Handy").toEqual([]);
  await input.fill("neu");
  await expect(dialog.getByRole("group", { name: "Aktionen" }).getByRole("option")).toHaveCount(3);
  expect(await axe(page), "Befehlspalette mit Aktionen am Handy").toEqual([]);
});

test("Befehlspalette: eigene Seite in neuem Tab nennt es dem Screenreader (#3141)", async ({ page }) => {
  await withTheme(page, "wald");
  await open(page, "/einstellungen?bereich=seiten");
  const form = page.getByRole("form", { name: "Neue eigene Seite" });
  await form.getByLabel("Name im Menü").fill("Palette-Test");
  await form.getByLabel("Adresse").fill("https://palette-test.example/");
  await form.getByLabel("Öffnen").click();
  await page.getByRole("option", { name: "In neuem Tab" }).click();
  await form.getByRole("button", { name: "Seite hinzufügen" }).click();
  await expect(page.getByText("Seite angelegt. Sie steht jetzt im Menü.")).toBeVisible();

  try {
    await open(page, "/");
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Befehlspalette" });
    await dialog.getByRole("combobox").fill("Palette-Test");
    const option = dialog.getByRole("option", { name: "Palette-Test (öffnet in neuem Tab)" });
    await expect(option).toBeVisible();
    await expect(option.locator(".cmd-option-icon svg")).toHaveAttribute("data-icon", "external");
  } finally {
    await open(page, "/einstellungen?bereich=seiten");
    await page.getByRole("button", { name: "Palette-Test entfernen" }).click();
    await bestaetigen(page, "Entfernen");
    await expect(page.getByText("Seite entfernt.")).toBeVisible();
  }
});

/* Review #1470: Die Aufklappköpfe der Jahreserklärung am Handy (seit #355 Zeilen eines Accordions in der Karte): Titel und Kurztext überlappen nicht und ragen nicht aus ihrer Box */
test("Jahreserklärung am Handy: Titel und Kurztext im Aufklappkopf überlappen nicht", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/jahreserklaerung/${YEAR}`);
  await warteAufHydrierung(page);
  const fehler = await page.evaluate(() =>
    [...document.querySelectorAll(".form-section-zu > details > summary")].flatMap((summary) => {
      const kinder = [...summary.children] as HTMLElement[];
      const probleme: string[] = [];
      for (const kind of kinder)
        if (kind.scrollWidth > kind.clientWidth + 1) probleme.push(`${kind.textContent}: Text ragt aus der Box (${kind.scrollWidth} > ${kind.clientWidth})`);
      const boxen = kinder.map((k) => k.getBoundingClientRect());
      for (let i = 0; i < boxen.length; i++)
        for (let j = i + 1; j < boxen.length; j++) {
          const a = boxen[i]!;
          const b = boxen[j]!;
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)
            probleme.push(`${kinder[i]!.textContent} überlappt ${kinder[j]!.textContent}`);
        }
      return probleme;
    }),
  );
  expect(fehler).toEqual([]);
});

test("Import: CSV-Auswahl und alte Umzugslinks führen zum passenden Einstieg", async ({ page }) => {
  // Frühere Adressen des Umzugs mit Stichtag: Archiv › Umzug und Einstellungen › Import
  for (const alt of ["/archiv?ansicht=umzug&stichtag=2025-12-30", "/einstellungen?bereich=import&stichtag=2025-12-30"]) {
    await open(page, alt);
    await expect(page).toHaveURL(/\/einstellungen\/umzug\?/);
    expect(Object.fromEntries(new URL(page.url()).searchParams), alt).toEqual({ stichtag: "2025-12-30", schritt: "offene-posten" });
    await expect(page.getByRole("region", { name: "Offene Posten übernehmen" })).toBeVisible();
  }
  await open(page, "/einstellungen?bereich=import");
  for (const [art, label] of [
    ["artikel", "Artikel"],
    ["anlagen", "Anlagen"],
    ["kontakte", "Kontakte"],
  ]) {
    await pickOption(page.getByRole("combobox", { name: "Was importieren?" }), label!);
    await expect(page.getByRole("link", { name: "CSV importieren", exact: true })).toHaveAttribute("href", `/csv-import?art=${art}`);
  }
});

test("Import: Die Listen öffnen ihren CSV-Import im Menü, auch bei schmalem Fenster", async ({ page }) => {
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    for (const [art, label] of [
      ["kontakte", "Kontakte"],
      ["artikel", "Artikel"],
      ["anlagen", "Anlagen"],
    ]) {
      await open(page, `/${art}`);
      const ausloeser = page.getByRole("button", { name: `Aktionen für ${label}` });
      await ausloeser.focus();
      await page.keyboard.press("ArrowDown");
      const importieren = page.getByRole("menuitem", { name: "CSV importieren", exact: true });
      await expect(importieren).toBeFocused();
      await expect(importieren).toHaveAttribute("href", `/csv-import?art=${art}`);
      const box = (await importieren.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(await axe(page), `${art}, Menü bei ${width}px`).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(ausloeser).toBeFocused();
      await ausloeser.click();
      await importieren.click();
      await expect(page).toHaveURL(new RegExp(`/csv-import\\?art=${art}$`));
      await expect(page.getByRole("navigation", { name: "Was importieren" }).getByRole("link", { name: label!, exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
    }
  }
});

test("Import: Umzug als eigene Seite, Schritt in der Adresse, API-Fragen führen Schritt für Schritt", async ({ page }) => {
  for (const [produkt, quelle] of [
    ["Lexware Office", "lexoffice"],
    ["sevDesk", "sevdesk"],
  ] as const) {
    await open(page, "/einstellungen?bereich=import");
    await pickOption(page.getByRole("combobox", { name: "Bisherige Buchhaltung" }), produkt);
    await page.getByRole("link", { name: "Import starten", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/einstellungen/umzug\\?quelle=${quelle}$`));
    await expect(page.getByRole("heading", { level: 1, name: `Umzug aus ${produkt}`, exact: true })).toBeVisible();
    // Kein Dialog mehr: Brotkrume zurück zu Einstellungen › Import
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Import", exact: true })).toHaveAttribute("href", "/einstellungen?bereich=import");
    const frage = page.getByRole("region", { name: `Zugang zu ${produkt}`, exact: true });
    for (const api of [true, false]) {
      await umzugSchritt(page, `Zugang zu ${produkt}`);
      await frage
        .getByRole("radio")
        .nth(api ? 0 : 1)
        .check();
      await expect(frage).toBeVisible();
      const titel = api ? `Verbindung zu ${produkt}` : "Sicherung aus der Web-Oberfläche";
      await page.getByRole("button", { name: `Weiter: ${titel}`, exact: true }).click();
      await expect(frage).toHaveCount(0);
      await expect(page.getByRole("group", { name: new RegExp(`Schritt .*: ${titel}`) })).toBeFocused();
      expect(await axe(page), `${produkt}, ${api ? "API" : "ohne API"}`).toEqual([]);
      await page.getByRole("button", { name: "Zurück", exact: true }).click();
      await expect(frage).toBeVisible();
    }
    // Neu laden bleibt im Schritt, Zurück im Browser geht zum vorigen
    await umzugSchritt(page, "Abgleich je Jahr");
    await expect(page).toHaveURL(/schritt=abgleich/);
    await page.reload();
    await expect(page.getByRole("region", { name: "Abgleich je Jahr" })).toBeVisible();
    await page.goBack();
    await expect(frage).toBeVisible();
  }
});

test("Import: Ein Schritt hinter der API-Frage aus der Adresse springt nicht beim Antworten (WCAG 3.2.2)", async ({ page }) => {
  // Die Antwort steht nur im Zustand der Seite: Nach Neu laden ist „Verbindung“ noch nicht freigeschaltet
  await open(page, "/einstellungen/umzug?quelle=lexoffice&schritt=verbindung");
  const frage = page.getByRole("region", { name: "Zugang zu Lexware Office", exact: true });
  await expect(frage).toBeVisible();
  await expect(page).toHaveURL(/schritt=zugang/);
  await frage.getByRole("radio").first().check();
  // Erst „Weiter“ führt zum nächsten Schritt, nicht schon die Wahl
  await expect(frage).toBeVisible();
  await page.getByRole("button", { name: "Weiter: Verbindung zu Lexware Office", exact: true }).click();
  await expect(page).toHaveURL(/schritt=verbindung/);
});
