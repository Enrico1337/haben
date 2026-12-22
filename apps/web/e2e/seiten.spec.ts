import { expect, type Page, test } from "@playwright/test";
import { day, fakeEigeneSeite, firstLink, SESSION, YEAR } from "./daten.ts";
import { bilder, gehe, warteAufHydrierung } from "./warten.ts";

/**
 * Lädt jede Seite (Desktop und Handy) mit den Daten aus dem Grundbestand: Jede Seite muss laden, eine Überschrift
 * haben und darf auf dem Handy nicht breiter sein als der Bildschirm. Eine neue Seite gehört in ROUTES.
 * Bilder für README und Doku macht zz-doku-screenshots.spec.ts.
 */

test.use({ storageState: SESSION });

async function routes(page: Page): Promise<[string, string | null][]> {
  const details = {
    rechnung: await firstLink(page, "/rechnungen", /^\/rechnungen\/[0-9a-f-]{36}$/),
    beleg: await firstLink(page, "/belege", /^\/belege\/[0-9a-f-]{36}$/),
    kontakt: await firstLink(page, "/kontakte", /^\/kontakte\/[0-9a-f-]{36}$/),
    eigeneSeite: await firstLink(page, "/einstellungen?bereich=seiten", /^\/seiten\/[0-9a-f-]{36}$/),
    mitarbeiter: await firstLink(page, "/lohn", /^\/lohn\/mitarbeiter\/[0-9a-f-]{36}$/),
    dauerbeleg: await firstLink(page, "/dauerbelege", /^\/dauerbelege\/[0-9a-f-]{36}$/),
  };
  const month = Number(day(-12).slice(5, 7));
  return [
    ["uebersicht", "/"],
    ["rechnungen", "/rechnungen"],
    ["rechnung-neu", "/rechnungen/neu"],
    ["angebote", "/angebote"],
    ["auftragsbestaetigungen", "/auftragsbestaetigungen"],
    ["auftragsbestaetigung-neu", "/auftragsbestaetigungen/neu"],
    ["lieferscheine", "/lieferscheine"],
    ["rechnung", details.rechnung],
    ["mahnwesen", "/rechnungen/mahnwesen"],
    ["wiederkehrend", "/rechnungen/wiederkehrend"],
    ["lastschriften", "/lastschriften"],
    ["artikel", "/artikel"],
    ["leistungen", "/leistungen"],
    ["textbausteine", "/textbausteine"],
    ["belege", "/belege"],
    ["beleg", details.beleg],
    ["dauerbelege", "/dauerbelege"],
    ["dauerbeleg-neu", "/dauerbelege/neu"],
    ["dauerbeleg", details.dauerbeleg],
    ["ueberweisungen", "/ueberweisungen"],
    ["pauschalen", "/pauschalen"],
    ["kasse", "/kasse"],
    ["darlehen", "/darlehen"],
    ["bank", "/bank"],
    ["bank-verbinden", "/bank/verbinden/stripe"],
    ["bank-verbindungen-weiterleitung", "/bank/verbindungen"],
    ["anlagen", "/anlagen"],
    ["anlage-neu", "/anlagen/neu"],
    ["fahrzeug-neu", "/anlagen/fahrzeuge/neu"],
    ["csv-import", "/csv-import?art=kontakte"],
    ["buchungen", `/buchungen?jahr=${YEAR}&monat=${month}`],
    ["buchung-erfassen", "/buchungen/neu"],
    ["jahresabschluss", `/abschluss/${YEAR - 1}`],
    ["ausschuettungen", "/ausschuettungen"],
    ["lohnsteuerbescheinigung", `/lohn/bescheinigung/${YEAR}`],
    ["lohn", "/lohn"],
    ["mitarbeiter-neu", "/lohn/mitarbeiter/neu"],
    ["lohnsteuer-anmeldung", `/lohn/anmeldung/${YEAR}`],
    ["mitarbeiter", details.mitarbeiter],
    ["sv-meldeportal", "/sv-meldeportal"],
    ["konten", `/konten?jahr=${YEAR}`],
    ["kontenblatt", `/konten/1200?jahr=${YEAR}`],
    ["umsatzsteuer", "/umsatzsteuer"],
    ["zusammenfassende-meldung", `/umsatzsteuer/zm/${YEAR + 1}-Q1`],
    ["jahreserklaerung", `/jahreserklaerung/${YEAR - 1}`],
    ["finanzamt", "/finanzamt"],
    ["fristen", "/fristen"],
    ["auswertungen", "/auswertungen"],
    ["bwa", `/auswertungen/bwa?jahr=${YEAR}&zeitraum=jahr`],
    ["liquiditaet", "/auswertungen/liquiditaet?horizont=12m"],
    ["kunden", `/auswertungen/kunden?jahr=${YEAR}`],
    ["kontakte", "/kontakte"],
    ["kontakt", details.kontakt],
    ["archiv", "/archiv"],
    ["archiv-auftraege", "/archiv?ansicht=auftraege"],
    ["archiv-auftrag", "/archiv/auftrag/723bf34b-f8ab-48f0-b391-656af4b72a96"],
    ["einstellungen", "/einstellungen"],
    ["gewinnermittlung", "/einstellungen/gewinnermittlung"],
    ["umzug", "/einstellungen/umzug"],
    ["einstellungen-bereiche", "/einstellungen?bereich=bereiche"],
    ["einrichtung", "/einrichtung"],
    ["einstellungen-gestaltung", "/einstellungen?bereich=gestaltung"],
    ["einstellungen-elster", "/einstellungen?bereich=elster"],
    ["einstellungen-email", "/einstellungen?bereich=email"],
    ["einstellungen-bank", "/einstellungen?bereich=bank"],
    ["einstellungen-ki", "/einstellungen?bereich=ki"],
    ["einstellungen-export", "/einstellungen?bereich=export"],
    ["einstellungen-betrieb", "/einstellungen?bereich=betrieb"],
    ["verfahrensdokumentation", "/einstellungen/verfahrensdokumentation"],
    ["einstellungen-konten", "/einstellungen?bereich=konten"],
    ["einstellungen-seiten", "/einstellungen?bereich=seiten"],
    ["einstellungen-sicherheit", "/einstellungen?bereich=sicherheit"],
    ["steuerberatung", "/steuerberatung"],
    ["passwort-neu", "/passwort-neu/ungueltig"],
    ["sso-erneuern", "/sso/erneuern?v=123e4567-e89b-42d3-a456-426614174000"],
    ["eigene-seite", details.eigeneSeite],
  ];
}

/** Vier Teile, damit sich alle Seiten gleichmäßig auf die 4 Worker verteilen; jede Route wird einmal geladen (Desktop → Handy) */
const TEILE_COUNT = 4;
const DESKTOP = { width: 1440, height: 900 };
const MOBIL = { width: 390, height: 844 };

for (let teil = 0; teil < TEILE_COUNT; teil++) {
  test(`Alle Seiten laden (Desktop und Handy, Teil ${teil + 1})`, async ({ page }) => {
    await fakeEigeneSeite(page);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const all = await routes(page);
    const slice = Math.ceil(all.length / TEILE_COUNT);
    const start = teil * slice;
    const ende = start + slice;
    for (const [index, [, path]] of all.entries()) {
      if (!path || index < start || index >= ende) continue;
      await page.setViewportSize(DESKTOP);
      const response = await page.goto(path);
      expect(response?.status(), `${path} lädt`).toBeLessThan(400);
      // Erst nach der Hydrierung läuft der Client-Code; sonst entgingen späte Fehler im Browser (pageerror)
      await warteAufHydrierung(page);
      await expect(page.getByRole("heading", { level: 1 }).first(), `${path} hat eine Überschrift (Desktop)`).toBeVisible();
      // Kein waagrechtes Scrollen der ganzen Seite und keine abgeschnittenen Kopf-Aktionen auf dem Handy (#1790)
      await page.setViewportSize(MOBIL);
      // Die Überschrift ist schon sichtbar, bevor der ResizeObserver die Positionsliste auf Handybreite umstellt.
      await bilder(page);
      await expect(page.getByRole("heading", { level: 1 }).first(), `${path} hat eine Überschrift (Handy)`).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect.soft(overflow, `${path} ist nicht breiter als das Handy`).toBeLessThanOrEqual(1);
      const kopfUeberlauf = await page.evaluate(() => {
        const act = document.querySelector(".page-head .actions");
        if (!act || getComputedStyle(act).display === "none") return 0;
        return act.scrollWidth - act.clientWidth;
      });
      expect.soft(kopfUeberlauf, `${path}: Aktionen im Seitenkopf ragen nicht aus dem Bild`).toBeLessThanOrEqual(1);
    }
    if (teil === TEILE_COUNT - 1) {
      // Menü auf dem Handy: aufklappen, Seite wählen, schließt wieder
      await page.setViewportSize(MOBIL);
      await page.goto("/");
      await warteAufHydrierung(page);
      await page.getByRole("button", { name: "Menü" }).click();
      await expect(page.getByRole("link", { name: "Konten" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Dokumentation" })).toHaveAttribute("href", "https://haben.app/");
      await page.getByRole("link", { name: "Konten" }).click();
      await page.waitForURL(/\/konten/);
      await expect(page.getByRole("link", { name: "Einstellungen" })).toBeHidden();
    }
    expect(errors, `Fehler im Browser (Teil ${teil + 1})`).toEqual([]);
  });
}

/** Gültige UUID, zu der es nichts gibt */
const UNBEKANNT = "00000000-0000-4000-8000-000000000000";

test("Unbekannter Datensatz oder kaputte Adresse: 404 mit deutscher Seite im Layout", async ({ page }) => {
  const detailseiten = [
    "/belege",
    "/rechnungen",
    "/kontakte",
    "/angebote",
    "/anlagen",
    "/dauerbelege",
    "/rechnungen/wiederkehrend",
    "/archiv/beleg",
    "/archiv/auftrag",
    "/lohn/mitarbeiter",
    "/seiten",
  ];
  const weitere = [
    `/auftragsbestaetigungen/${UNBEKANNT}`,
    "/auftragsbestaetigungen/kaputt",
    `/lieferscheine/${UNBEKANNT}`,
    "/lieferscheine/kaputt",
    "/rechnungen/mahnwesen/kaputt",
    "/abschluss/1999",
  ];
  for (const path of [...detailseiten.flatMap((seite) => [`${seite}/${UNBEKANNT}`, `${seite}/kaputt`]), ...weitere]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "Seite nicht gefunden" }), path).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Hauptnavigation" }), path).toBeVisible();
    // Im Layout ohne die Karte der Anmeldung
    await expect(page.locator(".auth-card"), path).toHaveCount(0);
  }
  await page.getByRole("link", { name: "Zur Übersicht" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("Unbekannte Adresse außerhalb des Layouts: 404 in der Karte der Anmeldung, mit Weg zur Übersicht (#2105)", async ({ page }) => {
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(viewport);
    const response = await page.goto("/gibt-es-nicht");
    expect(response?.status()).toBe(404);
    const karte = page.locator(".auth-card");
    await expect(karte.getByRole("heading", { level: 1, name: "Seite nicht gefunden" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Hauptnavigation" })).toHaveCount(0);
    // Die Karte steht mit Abstand zum Fenster, nicht oben links an der Kante
    const box = await karte.boundingBox();
    expect(box?.x, `${viewport.width} px`).toBeGreaterThanOrEqual(16);
    expect(box?.y, `${viewport.width} px`).toBeGreaterThanOrEqual(16);
  }
  await page.getByRole("link", { name: "Zur Übersicht" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("Mahnung zu einer unbekannten Rechnung: 404 wie bei den anderen Detailseiten", async ({ page }) => {
  const response = await page.goto(`/rechnungen/mahnwesen/${UNBEKANNT}`);
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Seite nicht gefunden" })).toBeVisible();
});

test("Ungültiger Wert in der Adresse: deutsche Fehlerseite statt englischer Meldung", async ({ page }) => {
  for (const path of ["/auswertungen?jahr=1999", "/buchungen?jahr=1999&monat=1"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: "Seite konnte nicht geladen werden" }), path).toBeVisible();
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
  }
});

test("Jahreswechsler der Auswertungen: jedes Jahr höchstens einmal, Vor- und Folgejahr per Pfeil", async ({ page }) => {
  // Das Vorjahr von heute: Das laufende Jahr steht immer in der Liste und ist zugleich das Folgejahr
  const jahr = new Date().getFullYear() - 1;
  await page.goto(`/auswertungen?jahr=${jahr}`);
  const nav = page.getByRole("navigation", { name: "Jahr wählen" });
  await expect(nav.getByLabel("Jahr", { exact: true })).toHaveValue(String(jahr));
  const texte = await nav.getByLabel("Jahr", { exact: true }).locator("option").allInnerTexts();
  const jahre = texte.flatMap((t) => t.match(/\d{4}/g) ?? []);
  expect(jahre.length, texte.join(" · ")).toBeGreaterThan(0);
  expect(new Set(jahre).size, texte.join(" · ")).toBe(jahre.length);
  await expect(nav.getByRole("link", { name: `Vorjahr ${jahr - 1}` })).toHaveAttribute("href", `/auswertungen?jahr=${jahr - 1}`);
  await expect(nav.getByRole("link", { name: `Folgejahr ${jahr + 1}` })).toHaveAttribute("href", `/auswertungen?jahr=${jahr + 1}`);
});

test("Jahr im Seitenkopf: Auswahl und Pfeile wechseln das Jahr, Neu laden und Zurück behalten es (#2112)", async ({ page }) => {
  const kopf = page.locator(".page-head");
  const auswahl = kopf.getByRole("navigation", { name: "Zeitraum wählen" }).getByLabel("Jahr", { exact: true });
  await gehe(page, "/kasse");
  await expect(auswahl).toHaveValue(String(YEAR));
  await auswahl.selectOption(String(YEAR - 1));
  await expect(kopf.getByRole("heading", { level: 1 })).toHaveText(`Kassenbuch ${YEAR - 1}`);
  await expect(page).toHaveURL(new RegExp(`jahr=${YEAR - 1}(&|$)`));
  await page.reload();
  await expect(auswahl).toHaveValue(String(YEAR - 1));
  // Der Pfeil geht über die Auswahl hinaus, das gezeigte Jahr kommt in die Liste
  await kopf.getByRole("link", { name: `Vorjahr ${YEAR - 2}` }).click();
  await kopf.getByRole("link", { name: `Vorjahr ${YEAR - 3}` }).click();
  await expect(auswahl).toHaveValue(String(YEAR - 3));
  await page.goBack();
  await expect(kopf.getByRole("heading", { level: 1 })).toHaveText(`Kassenbuch ${YEAR - 2}`);
  await expect(auswahl).toHaveValue(String(YEAR - 2));
});

test("Monat im Journal: Monat und Jahr zur Auswahl, Filter bleiben stehen (#2112)", async ({ page }) => {
  const kopf = page.locator(".page-head");
  const wahl = kopf.getByRole("navigation", { name: "Monat wählen" });
  await gehe(page, `/buchungen?jahr=${YEAR}&monat=3&herkunft=invoice`);
  await expect(wahl.getByLabel("Monat", { exact: true })).toHaveValue("3");
  await wahl.getByLabel("Monat", { exact: true }).selectOption("7");
  await expect(kopf.getByRole("heading", { level: 1 })).toHaveText(`Buchungen Juli ${YEAR}`);
  await wahl.getByLabel("Jahr", { exact: true }).selectOption(String(YEAR - 1));
  await expect(kopf.getByRole("heading", { level: 1 })).toHaveText(`Buchungen Juli ${YEAR - 1}`);
  await expect(page).toHaveURL(/herkunft=invoice/);
  await wahl.getByRole("link", { name: `Folgemonat August ${YEAR - 1}` }).click();
  await expect(wahl.getByLabel("Monat", { exact: true })).toHaveValue("8");
  await page.goBack();
  await expect(wahl.getByLabel("Monat", { exact: true })).toHaveValue("7");
});

test("Monat im Journal am schmalen Handy (320 px): Monat und Jahr stehen ganz in der Auswahl (#2112)", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  // September ist der längste Monatsname
  await gehe(page, `/buchungen?jahr=${YEAR}&monat=9`);
  const auswahl = page.locator(".page-head").getByRole("navigation", { name: "Monat wählen" }).locator("select");
  await expect(auswahl).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  // Breite des gewählten Texts gegen den Platz zwischen den Innenabständen (rechts liegt der Pfeil der Auswahl)
  const zuKnapp = await auswahl.evaluateAll((felder) =>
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
  expect(zuKnapp).toEqual([]);
});

test("Konten: Die Pfeile blättern um den gewählten Zeitraum, auch über den Jahreswechsel (#2112)", async ({ page }) => {
  const kopf = page.locator(".page-head");
  const wahl = kopf.getByRole("navigation", { name: "Zeitraum wählen" });
  await gehe(page, `/konten?jahr=${YEAR}&zeitraum=m1`);
  await wahl.getByRole("link", { name: `Vormonat Dezember ${YEAR - 1}` }).click();
  await expect(kopf.getByRole("heading", { level: 1 })).toHaveText(`Konten ${YEAR - 1}`);
  await expect(wahl.getByLabel("Zeitraum", { exact: true })).toHaveValue("m12");
  await wahl.getByLabel("Zeitraum", { exact: true }).selectOption("q4");
  await wahl.getByRole("link", { name: `Folgequartal 1. Quartal ${YEAR}` }).click();
  await expect(wahl.getByLabel("Zeitraum", { exact: true })).toHaveValue("q1");
  await expect(wahl.getByLabel("Jahr", { exact: true })).toHaveValue(String(YEAR));
  await wahl.getByLabel("Zeitraum", { exact: true }).selectOption("jahr");
  await expect(wahl.getByRole("link", { name: `Vorjahr ${YEAR - 1}` })).toHaveAttribute("href", `/konten?jahr=${YEAR - 1}&zeitraum=jahr`);
});

test("Jahreserklärung: Auswahl und Pfeil wechseln das Jahr, der Pfeil behält über den Neuaufbau der Seite den Fokus (#2112)", async ({ page }) => {
  const kopf = page.locator(".page-head");
  const wahl = kopf.getByRole("navigation", { name: "Jahr wählen" });
  await gehe(page, `/jahreserklaerung/${YEAR - 1}`);
  await wahl.getByRole("link", { name: `Vorjahr ${YEAR - 2}` }).focus();
  await page.keyboard.press("Enter");
  await expect(kopf.getByRole("heading", { level: 1 })).toHaveText(`Steuerjahr ${YEAR - 2}`);
  await expect(wahl.getByRole("link", { name: `Vorjahr ${YEAR - 3}` })).toBeFocused();
  await wahl.getByLabel("Jahr", { exact: true }).selectOption(String(YEAR - 1));
  await expect(kopf.getByRole("heading", { level: 1 })).toHaveText(`Steuerjahr ${YEAR - 1}`);
  await expect(page).toHaveURL(new RegExp(`/jahreserklaerung/${YEAR - 1}$`));

  // Ohne Wechsel merkt sich die Seite nichts: Auswahl öffnen und schließen, Pfeil in neuem Tab, dann über das Menü
  // weg und zurück, und der Fokus steht nicht auf Auswahl oder Pfeil
  const menue = page.getByRole("navigation", { name: "Hauptnavigation" });
  await wahl.getByLabel("Jahr", { exact: true }).click();
  await page.keyboard.press("Escape");
  const neuerTab = page.context().waitForEvent("page");
  await wahl.getByRole("link", { name: `Vorjahr ${YEAR - 2}` }).click({ modifiers: ["ControlOrMeta"] });
  await (await neuerTab).close();
  await menue.getByRole("link", { name: "Konten" }).click();
  await expect(page).toHaveURL(/\/konten/);
  await menue.getByRole("link", { name: "Jahreserklärung" }).click();
  await expect(kopf.getByRole("heading", { level: 1 })).toHaveText(/^Steuerjahr/);
  await expect(wahl.getByLabel("Jahr", { exact: true })).not.toBeFocused();
  await expect(wahl.getByRole("link", { name: /^Vorjahr/ })).not.toBeFocused();
});

test("Archiv, Kontenblatt, Lohnsteuer-Anmeldung: Pfeile behalten die Filter und blättern um den gezeigten Zeitraum (#2112)", async ({ page }) => {
  // Archiv: Das Jahr gilt für die Ansicht, die Filter bleiben, die Seite der Liste beginnt von vorn
  await gehe(page, `/archiv?ansicht=buchungen&jahr=${YEAR - 1}&ohneBeleg=true&seite=1`);
  const archiv = page.getByRole("navigation", { name: "Jahr wählen" });
  await expect(archiv.getByRole("link", { name: `Vorjahr ${YEAR - 2}` })).toHaveAttribute("href", `/archiv?ansicht=buchungen&jahr=${YEAR - 2}&ohneBeleg=true`);
  await expect(archiv.getByLabel("Jahr", { exact: true })).toHaveValue(String(YEAR - 1));

  // Kontenblatt: Zeitraum und Jahr wie in der Saldenliste
  await gehe(page, `/konten/1200?jahr=${YEAR}&zeitraum=q1`);
  const blatt = page.locator(".page-head").getByRole("navigation", { name: "Zeitraum wählen" });
  await expect(blatt.getByRole("link", { name: `Vorquartal 4. Quartal ${YEAR - 1}` })).toHaveAttribute("href", `/konten/1200?jahr=${YEAR - 1}&zeitraum=q4`);
  await blatt.getByLabel("Jahr", { exact: true }).selectOption(String(YEAR - 1));
  await expect(page).toHaveURL(new RegExp(`jahr=${YEAR - 1}&zeitraum=q1`));

  // Lohnsteuer-Anmeldung: Das Kalenderjahr blättert um ein Jahr
  await gehe(page, `/lohn/anmeldung/${YEAR}`);
  await expect(page.locator(".page-head").getByRole("link", { name: `Vorjahr ${YEAR - 1}` })).toHaveAttribute("href", `/lohn/anmeldung/${YEAR - 1}`);
});

test("Kontenblatt mit freiem Zeitraum aus der BWA: ohne Pfeile, das Jahr gesperrt; ein anderer Zeitraum blättert wieder (#2112)", async ({ page }) => {
  await gehe(page, `/konten/1200?von=${YEAR}-03-01&bis=${YEAR}-05-15`);
  const blatt = page.locator(".page-head").getByRole("navigation", { name: "Zeitraum wählen" });
  await expect(blatt.getByLabel("Zeitraum", { exact: true })).toHaveValue("frei");
  await expect(blatt.getByRole("link")).toHaveCount(0);
  await expect(blatt.getByLabel("Jahr", { exact: true })).toBeDisabled();

  await blatt.getByLabel("Zeitraum", { exact: true }).selectOption("q2");
  await expect(page).toHaveURL(new RegExp(`/konten/1200\\?jahr=${YEAR}&zeitraum=q2$`));
  await expect(blatt.getByRole("link", { name: `Folgequartal 3. Quartal ${YEAR}` })).toBeVisible();
  await expect(blatt.getByLabel("Jahr", { exact: true })).toBeEnabled();
});

test("Jahres- und Monatswechsel enden an den Grenzen der gültigen Jahre", async ({ page }) => {
  await page.goto("/auswertungen?jahr=2000");
  await expect(page.getByRole("link", { name: "Folgejahr 2001" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Vorjahr 1999" })).toHaveCount(0);
  await page.goto("/auswertungen?jahr=2100");
  await expect(page.getByRole("link", { name: "Vorjahr 2099" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Folgejahr 2101" })).toHaveCount(0);
  await page.goto("/buchungen?jahr=2000&monat=1");
  await expect(page.getByRole("link", { name: /1999/ })).toHaveCount(0);
  await page.goto("/buchungen?jahr=2100&monat=12");
  await expect(page.getByRole("link", { name: /2101/ })).toHaveCount(0);
});

test("Tablet (768 px, 861 px) und schmales Handy (320 px): kein Überlauf und keine Überlappung", async ({ page }) => {
  const month = Number(day(-12).slice(5, 7));
  const tabletSeiten = [
    "/rechnungen",
    "/belege",
    "/dauerbelege",
    `/buchungen?jahr=${YEAR}&monat=${month}`,
    "/buchungen/neu",
    `/konten/1200?jahr=${YEAR}`,
    `/auswertungen/bwa?jahr=${YEAR}&zeitraum=jahr`,
    "/auswertungen/liquiditaet?horizont=12m",
    "/einstellungen?bereich=rechnungen",
  ];
  for (const viewport of [
    { width: 768, height: 1024 },
    { width: 861, height: 1100 },
  ]) {
    await page.setViewportSize(viewport);
    for (const pfad of tabletSeiten) {
      await page.goto(pfad);
      await warteAufHydrierung(page);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect.soft(overflow, `${pfad} bei ${viewport.width}px ohne Seitenüberlauf`).toBeLessThanOrEqual(1);
    }
  }
  // Zahlungsplan-Vorlagen in Einstellungen › Rechnungen: Auswahl „%/€ netto“ überlappt kein Nachbarfeld
  await page.setViewportSize({ width: 861, height: 1100 });
  await page.goto("/einstellungen?bereich=rechnungen");
  await warteAufHydrierung(page);
  const planUeberlappungen = await page.evaluate(() => {
    const treffer: string[] = [];
    for (const row of document.querySelectorAll(".plan-row")) {
      const felder = [...row.querySelectorAll<HTMLElement>("input, select")].filter((el) => el.getBoundingClientRect().width > 0);
      for (let i = 0; i < felder.length; i++) {
        const a = felder[i]!.getBoundingClientRect();
        for (let j = i + 1; j < felder.length; j++) {
          const b = felder[j]!.getBoundingClientRect();
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3) {
            treffer.push(`${felder[i]!.tagName} überlappt ${felder[j]!.tagName}`);
          }
        }
      }
    }
    return treffer;
  });
  expect(planUeberlappungen, "Zahlungsplan-Vorlagen bei 861px ohne Überlappung").toEqual([]);

  // Schmales Handy (320 px, WCAG 1.4.10): lange Code-URLs laufen nicht aus dem Bild, versteckte Spaltenköpfe breiter
  // Tabellen (Archiv › Offene Posten) nicht aus ihrem Rollbereich, Kurzwerte der Jahreserklärung nicht aus ihrem Block
  await page.setViewportSize({ width: 320, height: 640 });
  for (const pfad of ["/einstellungen?bereich=bank", "/archiv", `/jahreserklaerung/${YEAR - 1}`]) {
    await page.goto(pfad);
    await warteAufHydrierung(page);
    const overflow320 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect.soft(overflow320, `${pfad} bei 320px ohne Seitenüberlauf`).toBeLessThanOrEqual(1);
  }
});

test("Kontosuche auf /buchungen/neu wird bei Tablet-Breite nicht abgeschnitten", async ({ page }) => {
  await page.setViewportSize({ width: 861, height: 1100 });
  await page.goto("/buchungen/neu");
  await warteAufHydrierung(page);
  const input = page.locator(".account-combobox input[role='combobox']").first();
  await input.click();
  const popup = page.locator(".account-combobox .combobox-popup").first();
  await expect(popup).toBeVisible();
  const clip = await page.evaluate(() => {
    const p = document.querySelector<HTMLElement>(".account-combobox .combobox-popup");
    const t = p?.closest("table");
    if (!p || !t) return null;
    const pRect = p.getBoundingClientRect();
    const tRect = t.getBoundingClientRect();
    const cs = getComputedStyle(t);
    return {
      overflowY: cs.overflowY,
      popupBottom: Math.round(pRect.bottom),
      tableBottom: Math.round(tRect.bottom),
      clippedPx: cs.overflowY !== "visible" ? Math.round(pRect.bottom - tRect.bottom) : 0,
    };
  });
  expect(clip?.clippedPx ?? 0, `Combobox-Liste abgeschnitten: ${JSON.stringify(clip)}`).toBeLessThanOrEqual(0);
});

test("Spalten in /rechnungen, /belege, /dauerbelege bei 861 px ohne Überlappung", async ({ page }) => {
  await page.setViewportSize({ width: 861, height: 1100 });
  for (const pfad of ["/rechnungen", "/belege", "/dauerbelege"]) {
    await page.goto(pfad);
    await warteAufHydrierung(page);
    const fehler = await page.evaluate(() => {
      const out: string[] = [];
      for (const row of document.querySelectorAll<HTMLElement>(".table-row")) {
        const zellen = [...row.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el.getBoundingClientRect().width > 0);
        for (const z of zellen) {
          if (z.scrollWidth > z.clientWidth + 2 && getComputedStyle(z).overflowX === "visible") {
            out.push(`Zelle läuft über (${z.scrollWidth} > ${z.clientWidth}): "${z.textContent?.trim().slice(0, 30)}"`);
          }
        }
      }
      return out;
    });
    expect(fehler, `${pfad} bei 861px ohne überlaufende Spaltenzellen`).toEqual([]);
  }
});

/* #2465: Lange Rechnungsnummern in „Letzte Rechnungen“ auf der Übersicht. Die Nummern werden nur im Browser eingesetzt
   (nichts gespeichert): eine mit 16 Zeichen ohne Trennstelle und eine mit 36 Zeichen (MAX_DOCUMENT_NUMBER_LENGTH) */
test("Übersicht: Lange Rechnungsnummern in „Letzte Rechnungen“ überdecken den Kunden nicht (#2465)", async ({ page }) => {
  // breit: Bis 1100 px steht die Karte allein in der Zeile (.grid-main); bei 1440 px kann „Letzte Voranmeldungen“ daneben stehen
  for (const [viewport, breit] of [
    [{ width: 1440, height: 900 }, false],
    [{ width: 1100, height: 900 }, true],
    [{ width: 861, height: 1100 }, true],
    [{ width: 375, height: 812 }, false],
  ] as const) {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await warteAufHydrierung(page);
    const zeilen = page.locator("section.card", { has: page.getByRole("heading", { name: "Letzte Rechnungen", exact: true }) }).locator(".table-row");
    expect(await zeilen.count(), "mindestens zwei Rechnungen auf der Übersicht").toBeGreaterThanOrEqual(2);
    const befund = await zeilen.evaluateAll((rows: HTMLElement[]) => {
      rows[0]!.children[0]!.textContent = "RE_202612_000006";
      rows[1]!.children[0]!.textContent = "RE2026120000000000000000000000000007";
      const probleme: string[] = [];
      for (const row of rows) {
        const zellen = [...row.children] as HTMLElement[];
        for (const z of zellen)
          if (z.scrollWidth > z.clientWidth + 1 && getComputedStyle(z).overflowX === "visible")
            probleme.push(`läuft über (${z.scrollWidth} > ${z.clientWidth}): ${z.textContent?.trim().slice(0, 40)}`);
        const boxen = zellen.map((z) => z.getBoundingClientRect());
        for (let i = 0; i < boxen.length; i++)
          for (let j = i + 1; j < boxen.length; j++) {
            const [a, b] = [boxen[i]!, boxen[j]!];
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)
              probleme.push(`${zellen[i]!.textContent?.trim().slice(0, 40)} überdeckt ${zellen[j]!.textContent?.trim().slice(0, 40)}`);
          }
      }
      const zeilenDerNummer = (row: HTMLElement) => {
        const range = document.createRange();
        range.selectNodeContents(row.children[0]!);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      };
      return {
        probleme,
        kurzeNummerZeilen: zeilenDerNummer(rows[0]!),
        kundeLinks: new Set(rows.map((row) => Math.round(row.children[1]!.getBoundingClientRect().left))).size,
      };
    });
    expect(befund.probleme, `${viewport.width} px: keine Zelle läuft über oder überdeckt eine andere`).toEqual([]);
    // Die Spalte richtet sich nach der Nummer: Bei voller Breite passen 16 Zeichen in eine Zeile; der Kunde steht bündig
    if (breit) expect(befund.kurzeNummerZeilen, `${viewport.width} px: RE_202612_000006 in einer Zeile`).toBe(1);
    if (viewport.width > 720) expect(befund.kundeLinks, `${viewport.width} px: Kunde in allen Zeilen an derselben Stelle`).toBe(1);
  }
});

/* #2465: In der Rechnungsliste (feste Nummernspalte, wie Angebote) bricht eine lange Nummer ohne Trennstelle um, statt in die
   nächste Spalte zu laufen. Die Nummer wird nur im Browser eingesetzt. Das Mahnwesen prüft app.spec.ts: Im Grundbestand ist
   keine Rechnung mehr überfällig */
test("Rechnungsliste: Eine Nummer mit 36 Zeichen bricht in ihrer Spalte um (#2465)", async ({ page }) => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/rechnungen");
    await warteAufHydrierung(page);
    const nummer = page.locator(".table-row:not(.head) > .mono").first();
    await expect(nummer, "eine Zeile mit Nummer").toBeVisible();
    const ueberlauf = await nummer.evaluate((zelle: HTMLElement) => {
      zelle.textContent = "RE2026120000000000000000000000000007";
      return zelle.scrollWidth - zelle.clientWidth;
    });
    expect(ueberlauf, `/rechnungen bei ${viewport.width} px: Die Nummer läuft nicht aus ihrer Spalte`).toBeLessThanOrEqual(1);
  }
});

/* #2465: Ab 1101 px steht „Letzte Rechnungen“ neben „Letzte Voranmeldungen“ (2fr von .grid-main, Seitenleiste offen); bei
   1101 px ist die Liste schmaler als am Handy (267 gegen 301 px). Eine Nummer mit 16 Zeichen darf nicht in einzelne Zeichen zerfallen */
test("Übersicht: Neben „Letzte Voranmeldungen“ bleibt eine Rechnungsnummer lesbar (#2465)", async ({ page }) => {
  for (const width of [1101, 1200, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await warteAufHydrierung(page);
    await expect(page.getByRole("heading", { name: "Letzte Voranmeldungen", exact: true }), "Karte daneben (Regelbesteuerung)").toBeVisible();
    const zeilen = page.locator("section.card", { has: page.getByRole("heading", { name: "Letzte Rechnungen", exact: true }) }).locator(".table-row");
    expect(await zeilen.count(), "mindestens zwei Rechnungen auf der Übersicht").toBeGreaterThanOrEqual(2);
    const befund = await zeilen.evaluateAll((rows: HTMLElement[]) => {
      rows[0]!.children[0]!.textContent = "RE_202612_000006";
      rows[1]!.children[0]!.textContent = "RE2026120000000000000000000000000007";
      const range = document.createRange();
      range.selectNodeContents(rows[0]!.children[0]!);
      return {
        zeilen: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size,
        breite: Math.round(rows[0]!.children[0]!.getBoundingClientRect().width),
      };
    });
    expect(befund.zeilen, `${width} px: RE_202612_000006 in höchstens zwei Zeilen (Spalte ${befund.breite} px)`).toBeLessThanOrEqual(2);
  }
});

/* #2465: In der zweizeiligen Ansicht (Handy, neben „Letzte Voranmeldungen“) steht der Status rechts unter dem Betrag. Eine lange
   Auskunft endet dort mit „…“, statt Nummer und Kunde zusammenzudrücken. Nummer, Wort und Auskunft (wie in InvoiceStatus) werden
   nur im Browser gesetzt */
test("Übersicht: Eine lange Auskunft im Status drückt Nummer und Kunde nicht zusammen (#2465)", async ({ page }) => {
  for (const viewport of [
    { width: 375, height: 812 },
    { width: 1101, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await warteAufHydrierung(page);
    const zeilen = page.locator("section.card", { has: page.getByRole("heading", { name: "Letzte Rechnungen", exact: true }) }).locator(".table-row");
    expect(await zeilen.count(), "mindestens zwei Rechnungen auf der Übersicht").toBeGreaterThanOrEqual(2);
    const probleme = await zeilen.evaluateAll((rows: HTMLElement[]) => {
      const faelle = [
        ["status status-neutral", "Ausgebucht", "als Forderungsausfall"],
        ["status status-warn status-urgent", "Überfällig", "seit 40 Tagen, 1.234,56 € offen"],
      ] as const;
      return faelle.flatMap(([klasse, wort, auskunft], i) => {
        const row = rows[i]!;
        row.children[0]!.textContent = "RE_202612_000006";
        const status = row.querySelector<HTMLElement>(".status")!;
        status.className = klasse;
        status.querySelector(".status-text")!.textContent = wort;
        let detail = status.querySelector(".status-detail");
        if (!detail) {
          detail = document.createElement("span");
          detail.className = "status-detail";
          status.append(detail);
        }
        detail.textContent = auskunft;
        const range = document.createRange();
        range.selectNodeContents(row.children[0]!);
        const zeilenDerNummer = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        const kunde = row.children[1]!.getBoundingClientRect();
        const box = status.getBoundingClientRect();
        const out: string[] = [];
        if (zeilenDerNummer > 2) out.push(`${wort}: RE_202612_000006 in ${zeilenDerNummer} Zeilen`);
        if (kunde.width < 79) out.push(`${wort}: Kunde nur ${Math.round(kunde.width)} px breit`);
        if (box.left < kunde.right - 1 && box.top < kunde.bottom - 1 && kunde.top < box.bottom - 1) out.push(`${wort}: Status überdeckt den Kunden`);
        return out;
      });
    });
    expect(probleme, `${viewport.width} px: Nummer in höchstens zwei Zeilen, Kunde mindestens 5rem, nichts überdeckt`).toEqual([]);
  }
});

/* #2465: Die Nummernspalte in „Letzte Rechnungen“ ist so breit wie die längste Nummer (der Kunde bekommt den Rest),
   höchstens 40 % der Liste. Die Nummern werden nur im Browser eingesetzt */
test("Übersicht: Die Spalte der Rechnungsnummer ist so breit wie die längste Nummer, höchstens 40 % (#2465)", async ({ page }) => {
  const zeilen = page.locator("section.card", { has: page.getByRole("heading", { name: "Letzte Rechnungen", exact: true }) }).locator(".table-row");
  const breiten = (nummern: string[]) =>
    zeilen.evaluateAll((rows: HTMLElement[], nummern: string[]) => {
      rows.forEach((row, i) => {
        row.children[0]!.textContent = nummern[i % nummern.length]!;
      });
      const text = (zelle: Element) => {
        const range = document.createRange();
        range.selectNodeContents(zelle);
        return Math.max(...[...range.getClientRects()].map((r) => r.width));
      };
      return {
        spalte: rows[0]!.children[0]!.getBoundingClientRect().width,
        laengste: Math.max(...rows.map((row) => text(row.children[0]!))),
        liste: rows[0]!.parentElement!.getBoundingClientRect().width,
      };
    }, nummern);

  // Volle Kartenbreite, nur kurze Nummern: Die Spalte ist so breit wie die Nummer, nicht breiter
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto("/");
  await warteAufHydrierung(page);
  const kurz = await breiten(["RE-2026-0001", "RE-2026-0002"]);
  expect(Math.abs(kurz.spalte - kurz.laengste), `Spalte ${kurz.spalte} px, längste Nummer ${kurz.laengste} px`).toBeLessThanOrEqual(2);

  // Vierspaltig neben der Seitenleiste (Liste ab 420 px): Eine Nummer mit 36 Zeichen nimmt höchstens 40 % der Liste
  await page.setViewportSize({ width: 861, height: 1100 });
  await page.goto("/");
  await warteAufHydrierung(page);
  const lang = await breiten(["RE2026120000000000000000000000000007"]);
  expect(lang.spalte, `Spalte ${lang.spalte} px von ${lang.liste} px`).toBeLessThanOrEqual(lang.liste * 0.4 + 1);
});

test("Beleg am Handy: Blättern in einer Zeile, Position mittig, nichts ragt aus dem Bild", async ({ page }) => {
  const beleg = await firstLink(page, "/belege", /^\/belege\/[0-9a-f-]{36}$/);
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(beleg!);
    const blaettern = page.getByRole("group", { name: "Zwischen Belegen wechseln" });
    await expect(blaettern.getByRole("button", { name: /Nächster/ })).toBeVisible();
    const [vor, position, weiter] = await Promise.all([
      blaettern.getByRole("button", { name: /Vorheriger/ }).boundingBox(),
      blaettern.getByText(/^\d+ von \d+$/).boundingBox(),
      blaettern.getByRole("button", { name: /Nächster/ }).boundingBox(),
    ]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `Beleg bei ${width}px ohne Seitenüberlauf`).toBeLessThanOrEqual(1);
    // Bis an den Seitenrand (`--main-pad-x`, am Handy 8 px), nicht darüber
    const rand = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--main-pad-x")));
    expect(weiter!.x + weiter!.width, `„Nächster“ bei ${width}px im Bild`).toBeLessThanOrEqual(width - rand + 1);
    // Eine Zeile: Zurück, Position und Weiter auf einer Höhe; die Position steht in der Mitte der Seite
    expect(Math.abs(vor!.y - weiter!.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(position!.x + position!.width / 2 - width / 2), `Position bei ${width}px mittig`).toBeLessThanOrEqual(2);
  }
});
