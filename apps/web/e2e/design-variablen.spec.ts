import { expect, type Locator, type Page, test } from "@playwright/test";
import { THEMES, type ThemeId } from "../src/lib/theme.ts";
import { testStylesheet } from "./test-stylesheet.ts";
import { gehe } from "./warten.ts";

/**
 * Die Design-Variablen stehen in einer Ebene (`@layer tokens` in styles.css, DESIGN.md › Farben und Themes): Eine danach
 * geladene Datei ohne Ebene gewinnt in jeder Farbe, ohne deren Selektoren nachzubauen (#3278). Die Anmeldeseite lädt
 * styles.css auch ohne Daten.
 */
const EIGENE = {
  light: { "--accent": "#010203", "--ground": "#fefdfc" },
  dark: { "--accent": "#fcfdfe", "--ground": "#030201" },
} as const;
const regel = (selektor: string, werte: Record<string, string>) =>
  `${selektor} { ${Object.entries(werte)
    .map(([name, wert]) => `${name}: ${wert};`)
    .join(" ")} }`;

/** Die Anmeldeseite in Farbe und Modus; gibt das Wurzelelement zurück */
async function seiteIn(page: Page, theme: ThemeId, mode: "light" | "dark"): Promise<Locator> {
  await gehe(page, "/login");
  const html = page.locator("html");
  await html.evaluate((el, wahl) => Object.assign(el.dataset, wahl), { theme, mode });
  return html;
}

for (const { id, label } of THEMES)
  for (const mode of ["light", "dark"] as const) {
    const modus = mode === "dark" ? "dunkel" : "hell";

    test(`${label} ${modus}: color-scheme folgt dem Modus, eigenes CSS ohne Ebene setzt --accent und --ground`, async ({ page }) => {
      const html = await seiteIn(page, id, mode);
      // Stünde `color-scheme: light` neben der Ebene, zeichnete der Browser Datumswähler und Listen auch im dunklen Modus hell
      await expect(html).toHaveCSS("color-scheme", mode);
      const werte = () =>
        html.evaluate((el, namen) => Object.fromEntries(namen.map((name) => [name, getComputedStyle(el).getPropertyValue(name)])), Object.keys(EIGENE[mode]));
      const abWerk = await werte();
      for (const [name, wert] of Object.entries(EIGENE[mode])) expect(abWerk[name], `${name} ab Werk`).not.toBe(wert);

      await testStylesheet(page, `${regel(":root", EIGENE.light)}\n${regel('[data-mode="dark"]', EIGENE.dark)}`);

      expect(await werte()).toEqual(EIGENE[mode]);
    });
  }

/**
 * Stellschrauben für Betreiber (#3241, #3395): Ab Werk zeichnet die Anmeldung wie vor ihnen, mit eigenem CSS greifen sie.
 * Die Vorgaben in styles.css prüft src/lib/stellschrauben.test.ts.
 */
const STELLSCHRAUBEN = {
  "--ground-image": "linear-gradient(rgb(1, 2, 3), rgb(4, 5, 6)) fixed",
  "--card-shadow": "rgb(7, 8, 9) 0px 2px 4px 0px",
  "--surface-blur": "blur(6px)",
  "--focus": "rgb(10, 11, 12)",
  "--link-decoration": "none",
  "--link-decoration-color": "rgb(13, 14, 15)",
  "--card-border": "none",
} as const;

/** Was die Stellschrauben auf der Anmeldung steuern, dazu Akzent und kleiner Schatten als Vergleich ab Werk */
async function gezeichnet(page: Page) {
  await page.keyboard.press("Shift");
  await page.locator(".auth-card .btn-primary").first().focus();
  return page.evaluate(() => {
    const karte = getComputedStyle(document.querySelector(".auth-card")!);
    const knopf = getComputedStyle(document.activeElement!);
    const menue = document.createElement("div");
    menue.className = "split-menu";
    const vergleich = document.createElement("div");
    vergleich.style.color = "var(--accent)";
    vergleich.style.boxShadow = "var(--shadow-xs)";
    document.body.append(menue, vergleich);
    // Ein Link im Inhalt, einer der Navigation (setzt text-decoration selbst) und ein Anker ohne href
    const link = document.createElement("a");
    link.href = "#";
    link.textContent = "Link";
    const navLink = document.createElement("a");
    navLink.href = "#";
    navLink.className = "nav-link";
    const ohneHref = document.createElement("a");
    ohneHref.textContent = "Anker";
    // Ein Knopf im Linkstil trägt denselben Strich wie ein Link
    const linkKnopf = document.createElement("button");
    linkKnopf.className = "link-button";
    linkKnopf.textContent = "Knopf";
    document.querySelector(".auth-card")!.append(link, navLink, ohneHref, linkKnopf);
    const ab = getComputedStyle(vergleich);
    const imInhalt = getComputedStyle(link);
    const werte = {
      grund: `${getComputedStyle(document.body).backgroundImage} ${getComputedStyle(document.body).backgroundAttachment}`,
      schatten: karte.boxShadow,
      glas: getComputedStyle(menue).backdropFilter,
      karteGlas: karte.backdropFilter,
      fokus: knopf.outlineColor,
      akzent: ab.color,
      klein: ab.boxShadow,
      karteRand: karte.borderTopWidth,
      link: imInhalt.textDecorationLine,
      linkFarbe: imInhalt.textDecorationColor,
      linkSchrift: imInhalt.color,
      navLink: getComputedStyle(navLink).textDecorationLine,
      ohneHref: getComputedStyle(ohneHref).textDecorationLine,
      linkKnopf: getComputedStyle(linkKnopf).textDecorationLine,
      linkKnopfFarbe: getComputedStyle(linkKnopf).textDecorationColor,
      linkKnopfSchrift: getComputedStyle(linkKnopf).color,
    };
    for (const element of [menue, vergleich, link, navLink, ohneHref, linkKnopf]) element.remove();
    return werte;
  });
}

for (const mode of ["light", "dark"] as const)
  test(`${mode === "dark" ? "Dunkel" : "Hell"}: Stellschrauben ab Werk wie zuvor, mit eigenem CSS greifen sie`, async ({ page }) => {
    await seiteIn(page, "wald", mode);
    const abWerk = await gezeichnet(page);
    expect(abWerk).toMatchObject({
      grund: "none scroll",
      schatten: abWerk.klein,
      glas: "none",
      karteGlas: "none",
      fokus: abWerk.akzent,
      karteRand: "1px",
      // Wie der Browser: unterstrichen in der Farbe der Schrift, Navigation und Anker ohne href ohne Strich
      link: "underline",
      linkFarbe: abWerk.linkSchrift,
      navLink: "none",
      ohneHref: "none",
      linkKnopf: "underline",
      linkKnopfFarbe: abWerk.linkKnopfSchrift,
    });

    await testStylesheet(page, regel(":root", STELLSCHRAUBEN));

    expect(await gezeichnet(page)).toMatchObject({
      grund: STELLSCHRAUBEN["--ground-image"],
      schatten: STELLSCHRAUBEN["--card-shadow"],
      glas: STELLSCHRAUBEN["--surface-blur"],
      // Karten bleiben ohne Glas, sonst verdeckte die nächste Karte ihre Menüs (stellschrauben.test.ts)
      karteGlas: "none",
      fokus: STELLSCHRAUBEN["--focus"],
      karteRand: "0px",
      link: "none",
      linkFarbe: STELLSCHRAUBEN["--link-decoration-color"],
      navLink: "none",
      ohneHref: "none",
      linkKnopf: "none",
    });
  });

// Eigener Test statt eines zweiten Stylesheets im selben: Die gleiche Adresse käme sonst womöglich aus dem Cache
test("Nur die Farbe des Strichs gesetzt: Links bleiben unterstrichen, die Navigation ohne Strich", async ({ page }) => {
  await seiteIn(page, "wald", "light");
  await testStylesheet(page, regel(":root", { "--link-decoration-color": STELLSCHRAUBEN["--link-decoration-color"] }));

  expect(await gezeichnet(page)).toMatchObject({
    link: "underline",
    linkFarbe: STELLSCHRAUBEN["--link-decoration-color"],
    navLink: "none",
    ohneHref: "none",
    linkKnopf: "underline",
    linkKnopfFarbe: STELLSCHRAUBEN["--link-decoration-color"],
  });
});
