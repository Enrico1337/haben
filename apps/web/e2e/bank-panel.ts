import { expect, type Locator, type Page } from "@playwright/test";

/* Bedienung der Bankseite: Filtermenü über der Liste und die Wege am Hauptknopf im Panel „Zuordnung“ */

/** Knopf des Filtermenüs; sein Name nennt, was gilt, und die Zahl der Treffer („Filter: Offen · 3“) */
export const filterKnopf = (page: Page) => page.getByRole("button", { name: /^Filter: / });

/** Einen Filter an- oder abwählen */
export async function filtern(page: Page, name: string | RegExp) {
  await filterKnopf(page).click();
  await page.getByRole("menu", { name: "Filter" }).getByText(name, { exact: true }).click();
}

/** Zahl aller offenen Umsätze: steht unabhängig vom gewählten Filter am Punkt „Offen“ */
export async function erwarteOffen(page: Page, anzahl: number) {
  await expect(async () => {
    await filterKnopf(page).click();
    const punkt = page.getByRole("menuitemradio", { name: /^Offen · / });
    const text = await punkt.textContent({ timeout: 1_000 });
    await page.keyboard.press("Escape");
    expect(text).toBe(`Offen · ${anzahl}`);
  }).toPass();
}

/** Einen Weg am Pfeil des Hauptknopfs wählen, etwa „Aufteilen“ */
export async function wegWaehlen(panel: Locator, name: string) {
  await panel.getByRole("button", { name: "Weitere Möglichkeiten", exact: true }).click();
  await panel.getByRole("menuitem", { name, exact: true }).click();
}

/** „Direkt buchen“, wenn das Formular dazu nicht schon offen steht */
export async function direktBuchen(panel: Locator) {
  const hauptknopf = panel.getByRole("button", { name: "Weitere Möglichkeiten", exact: true });
  await expect(hauptknopf).toBeVisible();
  if (!(await panel.getByLabel("Buchen als").isVisible())) await wegWaehlen(panel, "Direkt buchen");
}

/** Text hinter dem Fragezeichen am Vorschlag prüfen; danach ist er wieder zu, sonst liegt er über den Knöpfen */
export async function erwarteErklaerung(panel: Locator, ...texte: (string | RegExp)[]) {
  await panel.getByRole("button", { name: "Erklärung zu Vorschlag" }).click();
  const text = panel.getByRole("tooltip");
  await expect(text).toBeVisible();
  for (const t of texte) await expect(text).toContainText(t);
  await panel.page().keyboard.press("Escape");
  await expect(text).toBeHidden();
}
