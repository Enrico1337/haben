import { expect, type Page } from "@playwright/test";
import { bestaetigen, kundeWaehlen } from "./einrichtung.ts";
import { hinweisErscheint, hinweisPlatz, leerOhneAbstand } from "./hinweis-ansage.ts";
import { bezeichnungFeld } from "./positionen.ts";
import { gehe, warteAufSeite } from "./warten.ts";

/**
 * Kleinbetragsrechnung ohne Straße des Kunden (#3639, § 33 UStDV): Der Editor sagt unter dem Kunden, dass die Anschrift nicht
 * nötig ist, solange der Gesamtbetrag 250 € nicht übersteigt, und die Rechnung lässt sich festschreiben.
 */
export async function kleinbetragOhneAnschriftPruefen(page: Page) {
  const name = `Bücherstube ${crypto.randomUUID().slice(0, 8)}`;
  await gehe(page, "/kontakte/neu");
  await page.getByLabel("Name oder Firma").fill(name);
  await page.getByLabel("PLZ", { exact: true }).fill("20457");
  await page.getByLabel("Ort", { exact: true }).fill("Hamburg");
  await page.getByRole("button", { name: "Kontakt anlegen", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Versionen" })).toBeVisible();

  await gehe(page, "/rechnungen/neu");
  await bezeichnungFeld(page, 1).fill("Fachbuch");
  await page.getByLabel("Menge Position 1", { exact: true }).fill("1");
  const preis = page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/);
  await preis.fill("16,80");
  // Hinweis am Feld „Kunde“: steht leer bereit und erscheint im selben Knoten, damit der Screenreader ihn ansagt
  const kunde = page.getByRole("combobox", { name: "Kunde", exact: true });
  const platz = hinweisPlatz(kunde);
  await leerOhneAbstand(platz);
  const text = /^Die Anschrift des Kunden ist nicht nötig: Bis 250 € genügt eine Kleinbetragsrechnung \(§ 33 UStDV\)\.$/;
  await hinweisErscheint(platz, () => kundeWaehlen(page, `${name} · Hamburg`), text, [kunde]);

  // Über 250 € gilt die Ausnahme nicht: Der Hinweis geht, beim Festschreiben meldet Haben die Anschrift
  await preis.fill("300,00");
  await expect(platz).toHaveText("");
  await preis.fill("16,80");
  await expect(platz).toHaveText(text);

  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await expect(page.getByText(/Anschrift des Kunden unvollständig/)).toHaveCount(0);
  await expect(platz).toHaveText(text);
  await page.getByRole("button", { name: "Festschreiben" }).click();
  await bestaetigen(page, "Festschreiben");
  await expect(page.getByText(/Festgeschrieben/).first()).toBeVisible({ timeout: 30_000 });
}
