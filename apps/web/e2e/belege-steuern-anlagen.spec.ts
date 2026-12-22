import { waehleKategorie } from "./kategorie.ts";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { YEAR } from "./daten.ts";
import { type Durchlauf, databaseUrlFuer } from "./durchlaeufe.ts";
import { bestaetigen, durchlaufSeite, ohneAxeVerstoesse, axeVerstoesse, belegLoeschen } from "./einrichtung.ts";
import { abzugEinspielen } from "./abzug.ts";
import { receiptJpeg } from "./belegbild.ts";
import { eingabeNachAktion, fokusNachFehlschlag, kurzNacheinanderSpeichern } from "./felder-sperre.ts";
import { pickOption } from "./pick-option.ts";
import { aufgeklappt, gehe, mitServerAufrufen, warteAufHydrierung, warteAufSeite } from "./warten.ts";

/**
 * Abschnitt von belege-steuern (#1742) mit eigenem Server und eigener Datenbank, parallel zu den anderen Abschnitten:
 * IAB, Anlagen mit Sonder-AfA, Abgang und Privatnutzung, geleaste Fahrzeuge und die Abschreibungen in der BWA. Beginnt
 * mit dem Abzug nach Einrichtung und Steuerdaten in belege-steuern.spec.ts (e2e/abzug.ts).
 */

const DURCHLAUF = "belege-steuern-anlagen" satisfies Durchlauf;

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

test("IAB erfassen, einer Anlage zuordnen und wieder freigeben (#1913)", async () => {
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await sql`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('IAB-Testmaschine', 'sonstiges', 'linear', '0490', ${`${YEAR}-01-01`}, 3000000, 120)`;
  } finally {
    await sql.end();
  }
  await go("/anlagen");
  const iab = page.getByRole("region", { name: "Investitionsabzugsbeträge" });
  const hilfe = iab.getByRole("button", { name: "Was ist ein Investitionsabzugsbetrag?" });
  await hilfe.focus();
  await expect(iab.getByRole("tooltip")).toBeVisible();
  await expect(hilfe).toHaveAccessibleDescription(/bis zu 50 %/);
  await hilfe.hover();
  await page.mouse.move(0, 0);
  await expect(hilfe).toBeFocused();
  await expect(iab.getByRole("tooltip")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(iab.getByRole("tooltip")).toBeHidden();
  await iab.locator("summary").first().focus();
  await hilfe.focus();
  await iab.getByRole("tooltip").hover();
  await page.keyboard.press("Tab");
  await expect(hilfe).not.toBeFocused();
  await expect(iab.getByRole("tooltip")).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(iab.getByRole("tooltip")).toBeHidden();
  await iab.locator("summary").first().focus();
  await hilfe.hover();
  await expect(iab.getByRole("tooltip")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(iab.getByRole("tooltip")).toBeHidden();
  await iab.getByRole("heading", { name: "IAB erfassen" }).click();
  // Der Knopf zum Speichern steht unten im Block, im Teil, den das Aufgleiten zuletzt freigibt (#3001)
  await aufgeklappt(iab.locator("details", { has: page.getByRole("heading", { name: "IAB erfassen" }) }));
  await iab.getByRole("button", { name: "IAB speichern" }).click();
  await expect(iab.getByLabel("Abzugsbetrag in Euro", { exact: true })).toBeFocused();
  await expect(iab.getByLabel("Abzugsbetrag in Euro", { exact: true })).toHaveAccessibleDescription("Trag den Betrag ein, etwa 1.234,56.");
  await iab.getByRole("radio", { name: "Bereits erklärter Altbestand" }).check();
  await iab.getByLabel("Abzugsjahr").fill(String(YEAR - 1));
  // Leer abgeschickt: Die Meldung steht am Feld, der Fokus dort
  await iab.getByRole("button", { name: "IAB speichern" }).click();
  await expect(iab.getByLabel("Offener Altbestand in Euro")).toBeFocused();
  await expect(iab.getByLabel("Offener Altbestand in Euro")).toHaveAccessibleDescription("Trag den Betrag ein, etwa 1.234,56.");
  await iab.getByLabel("Offener Altbestand in Euro").fill("20.000,00");
  await iab.getByRole("button", { name: "IAB speichern" }).click();
  await expect(iab.getByText("20.000,00 € · bis")).toBeVisible();

  await iab.getByRole("heading", { name: "IAB einer Anlage zuordnen" }).click();
  await aufgeklappt(iab.locator("details", { has: page.getByRole("heading", { name: "IAB einer Anlage zuordnen" }) }));
  await iab.getByRole("button", { name: "IAB zuordnen" }).click();
  await expect(iab.getByLabel("Investitionsabzugsbetrag", { exact: true })).toBeFocused();
  await expect(iab.getByLabel("Investitionsabzugsbetrag", { exact: true })).toHaveAccessibleDescription("Wähle den Investitionsabzugsbetrag.");
  await pickOption(iab.getByLabel("Investitionsabzugsbetrag", { exact: true }), `${YEAR - 1} · offen 20.000,00\u00a0€`);
  await pickOption(iab.getByLabel("Anlage", { exact: true }), "IAB-Testmaschine");
  await iab.getByLabel("Hinzurechnung in Euro").fill("15.000,00");
  await iab.getByLabel("Herabsetzung in Euro").fill("15.000,00");
  // Ohne Haken meldet sich das Kästchen selbst
  const nutzung = iab.getByRole("checkbox", { name: "Voraussetzungen für das Wirtschaftsgut erfüllt" });
  await iab.getByRole("button", { name: "IAB zuordnen" }).click();
  await expect(nutzung).toBeFocused();
  await expect(nutzung).toHaveAccessibleDescription(/^Bestätige die Voraussetzungen für das Wirtschaftsgut\./);
  await nutzung.check();
  await expect(nutzung).not.toHaveAttribute("aria-invalid");
  // Eine ausdrückliche Null ist wie das leere optionale Feld: zuordnen, ohne die AfA-Basis zu mindern.
  await iab.getByLabel("Herabsetzung in Euro").fill("0,00");
  await iab.getByRole("button", { name: "IAB zuordnen" }).click();
  await expect(iab.getByText("5.000,00 € · bis")).toBeVisible();
  const zuordnungen = iab.getByRole("table", { name: "Zugeordnete Anlagen" });
  await expect(zuordnungen.getByRole("cell", { name: "0,00 €", exact: true })).toBeVisible();
  await iab.getByRole("button", { name: "Zuordnung zurücknehmen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Zuordnung zurücknehmen" }).click();
  await expect(iab.getByText("20.000,00 € · bis")).toBeVisible();
  await pickOption(iab.getByLabel("Investitionsabzugsbetrag", { exact: true }), `${YEAR - 1} · offen 20.000,00\u00a0€`);
  await pickOption(iab.getByLabel("Anlage", { exact: true }), "IAB-Testmaschine");
  await iab.getByLabel("Hinzurechnung in Euro").fill("15.000,00");
  await iab.getByLabel("Herabsetzung in Euro").fill("15.000,00");
  await nutzung.check();
  await iab.getByRole("button", { name: "IAB zuordnen" }).click();
  await expect(iab.getByText("5.000,00 € · bis")).toBeVisible();
  await expect(page.getByRole("region", { name: "Anlagen", exact: true }).getByText("IAB-Testmaschine")).toBeVisible();

  await iab.getByRole("button", { name: "Zuordnung zurücknehmen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Zuordnung zurücknehmen" }).click();
  await expect(iab.getByText("20.000,00 € · bis")).toBeVisible();
  await iab.getByRole("button", { name: "Rest zurücknehmen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Rest zurücknehmen" }).click();
  await expect(iab.getByText("zurückgenommen 20.000,00 €")).toBeVisible();
  const aufraeumen = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await aufraeumen`delete from assets where name = 'IAB-Testmaschine'`;
  } finally {
    await aufraeumen.end();
  }
});

test("Kennzahlen am Handy: Bei ungerader Zahl füllt die letzte Karte die Zeile", async () => {
  // Zwei Spalten am Handy (DESIGN.md, Karten): Die fünfte Karte der Pauschalen und die dritte der Kasse standen allein in halber Breite
  const vorher = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  // Seit #2391 hat /pauschalen fünf Arten und die Summe, also sechs Karten und eine gerade Zahl: Dort bleibt die
  // letzte Karte in halber Breite. Bei ungerader Zahl füllt sie die Zeile.
  for (const [pfad, anzahl, voll] of [
    ["/pauschalen", 6, false],
    ["/kasse", 3, true],
  ] as const) {
    await go(pfad);
    const raster = page.locator(".grid-3, .grid-4, .grid-5").first();
    await expect(raster.locator(":scope > .card")).toHaveCount(anzahl);
    const breiten = await raster.evaluate((r) => ({
      raster: r.getBoundingClientRect().width,
      erste: (r.firstElementChild as HTMLElement).getBoundingClientRect().width,
      letzte: (r.lastElementChild as HTMLElement).getBoundingClientRect().width,
    }));
    expect(breiten.erste, `${pfad}: zwei Spalten`).toBeLessThan(breiten.raster / 2);
    if (voll) expect(breiten.letzte, `${pfad}: letzte Karte über die ganze Breite`).toBeCloseTo(breiten.raster, 0);
    else expect(breiten.letzte, `${pfad}: letzte Karte in halber Breite`).toBeLessThan(breiten.raster / 2);
  }
  if (vorher) await page.setViewportSize(vorher);
});

test("Anlage: ein Satz über dem Höchstsatz ist ein Fehler am Satz, der Fokus geht zum ersten Fehler (Review #971)", async () => {
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  await form.getByLabel("Bezeichnung").fill("Fräse");
  await pickOption(form.getByRole("combobox", { name: "Art", exact: true }), "Sonstige Betriebs- und Geschäftsausstattung");
  await form.getByLabel("Anschaffungsdatum").fill("2024-04-10");
  await form.getByLabel("Anschaffungskosten netto (€)").fill("50.000,00");
  await pickOption(form.getByRole("combobox", { name: "Abschreibung", exact: true }), "Degressiv mit Wechsel zur linearen (§ 7 Abs. 2 EStG)");
  // Bei degressiv gibt es keinen Hinweis unter der Auswahl, also zeigt auch aria-describedby nicht darauf
  await expect(form.getByRole("combobox", { name: "Abschreibung", exact: true })).not.toHaveAttribute("aria-describedby", /method-hint/);
  await form.getByLabel("Nutzungsdauer in Jahren").fill("10");
  await form.getByLabel("Abschreibungssatz in % (degressiv)").fill("30");
  await form.getByLabel("Erster Tag in Haben").fill("2026-01-01");
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  // Erstes Feld mit Fehler ist der Satz, und er sagt warum; der Restbuchwert darunter trägt seinen eigenen Fehler
  await expect(form.getByLabel("Abschreibungssatz in % (degressiv)")).toBeFocused();
  await expect(form.getByLabel("Abschreibungssatz in % (degressiv)")).toHaveAccessibleDescription(/Höchstens 20 %/);
  await expect(form.getByLabel("Restbuchwert zum Vortag (€)")).toHaveAccessibleDescription(/Trag den Restbuchwert ein/);
});

test("Anlage übernehmen: degressive AfA mit Höchstsatz, Restbuchwert geprüft, Wechsel zur linearen", async () => {
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  // Leer abgeschickt: die Fehler stehen an den Feldern, der Fokus in der Bezeichnung (DESIGN.md, Gesperrte Knöpfe)
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await expect(form.getByLabel("Bezeichnung")).toBeFocused();
  await expect(form.getByLabel("Bezeichnung")).toHaveAccessibleDescription("Trag eine Bezeichnung ein.");
  await expect(form.getByLabel("Anschaffungskosten netto (€)")).toHaveAccessibleDescription("Trag die Anschaffungskosten netto ein, etwa 1.200,00.");
  await form.getByLabel("Bezeichnung").fill("Drehbank degressiv");
  await pickOption(form.getByRole("combobox", { name: "Art", exact: true }), "Sonstige Betriebs- und Geschäftsausstattung");
  await form.getByLabel("Anschaffungsdatum").fill("2024-04-10");
  await form.getByLabel("Anschaffungskosten netto (€)").fill("50.000,00");
  await pickOption(form.getByRole("combobox", { name: "Abschreibung", exact: true }), "Degressiv mit Wechsel zur linearen (§ 7 Abs. 2 EStG)");
  await form.getByLabel("Nutzungsdauer in Jahren").fill("10");
  // Wachstumschancengesetz: April bis Dezember 2024 höchstens das Doppelte des linearen Satzes und 20 %
  await expect(form.getByText("Höchstens 20 %; leer lassen für den Höchstsatz.")).toBeVisible();
  await form.getByLabel("Erster Tag in Haben").fill("2026-01-01");
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("30.000,00");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await expect(page.getByRole("alert")).toContainText("Restbuchwert passt nicht zur degressiven AfA (rechnerisch 34.000,00 €)");
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("34.000,00");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);
  const plan = page.getByRole("region", { name: "Abschreibungsplan", exact: true });
  await expect(plan).toContainText("Degressiv mit Wechsel zur linearen (§ 7 Abs. 2 EStG), 10 Jahre, 20 %");
  await expect(plan.locator(".table-row", { hasText: /^2026/ })).toContainText("6.800,00");

  // Wechsel zur linearen AfA ab 2027: 27.200 € über die Restnutzungsdauer von 87 Monaten
  const angaben = page.getByRole("region", { name: "Angaben" });
  await angaben.getByLabel("Linear ab Jahr (optional)").fill("2027");
  await angaben.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert." })).toBeVisible();
  await expect(plan).toContainText("linear ab 2027");
  await expect(plan.locator(".table-row", { hasText: /^2027/ })).toContainText("3.751,72");
  await expect(angaben.getByLabel("Erinnerungswert 1 € bis zum Abgang stehen lassen")).not.toBeChecked();

  const sonderAfA = angaben.getByRole("button", { name: "Sonder-AfA speichern" });
  await expect(sonderAfA).toHaveCount(1);
  const betrag = angaben.getByRole("textbox", { name: "2026 (€)", exact: true });
  await betrag.fill("5000");
  const bestaetigung = angaben.getByRole("checkbox", { name: /maßgebliche Vorjahresgewinn/ });
  await sonderAfA.click();
  await expect(bestaetigung).toBeFocused();
  await expect(bestaetigung).toHaveAccessibleDescription("Bestätige die Voraussetzungen für die Sonder-AfA.");
  await bestaetigung.check();
  await sonderAfA.click();
  await expect(page.getByRole("status").filter({ hasText: "Sonder-AfA gespeichert." })).toBeVisible();
  await expect(plan.locator(".table-row", { hasText: /^2026/ })).toContainText("5.000,00 Sonder-AfA");
  await page.reload();
  await expect(betrag).toHaveValue("5.000,00");
  await expect(plan.locator(".table-row", { hasText: /^2026/ })).toContainText("5.000,00 Sonder-AfA");
  await betrag.fill("0");
  await sonderAfA.click();
  await expect(betrag).toHaveValue("0,00");
  await expect(plan.locator(".table-row", { hasText: /^2026/ })).not.toContainText("Sonder-AfA");
});

/** Linie über dem unteren Abschnitt und die Abstände darum: vom Inhalt des oberen bis zur Linie, von der Linie bis zur Überschrift */
async function trennung(oben: Locator, unten: Locator) {
  const inhalt = await oben.evaluate((el) => el.lastElementChild!.getBoundingClientRect().bottom);
  const { linie, y } = await unten.evaluate((el) => ({ linie: getComputedStyle(el).borderTop, y: el.getBoundingClientRect().top }));
  const titel = (await unten.getByRole("heading", { level: 3 }).boundingBox())!.y;
  return { linie, darueber: Math.round(y - inhalt), darunter: Math.round(titel - y) };
}

// Die Sonder-AfA steht als eigener Abschnitt über dem Anlagenformular: benannte Region, bündig mit dessen Abschnitten und
// durch dieselbe Linie von „Anlage“ getrennt. Ohne Sonder-AfA (GWG) beginnt die Karte ohne Linie (#3160).
test("Anlage: Sonder-AfA als Abschnitt bündig über dem Anlagenformular, mit Linie zur Anlage und ohne axe-Verstöße (#3160)", async () => {
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  const fenster = page.viewportSize();
  try {
    const [linear] = await sql<{ id: string }[]>`insert into assets
      (name, kind, method, account, acquisition_date, cost, useful_life_months, opening_date, opening_book_value)
      values ('Fräse Abschnitt', 'sonstiges', 'linear', '0490', '2025-03-01', 1200000, 120, '2026-01-01', 1110000) returning id`;
    const [gwg] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, opening_date, opening_book_value)
      values ('Stuhl Abschnitt', 'sonstiges', 'gwg', '0480', '2025-03-01', 50000, '2026-01-01', 0) returning id`;
    const angaben = page.getByRole("region", { name: "Angaben", exact: true });
    // Der Abschnitt um eine Überschrift, gefunden über sie, damit er auch ohne Namen (vor #3160) messbar ist
    const teil = (name: string) => angaben.getByRole("heading", { name, level: 3, exact: true }).locator("..");
    const obenLinie = (name: string) => teil(name).evaluate((el) => getComputedStyle(el).borderTopWidth);

    for (const groesse of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(groesse);
      await go(`/anlagen/${linear!.id}`);
      await expect(angaben.getByRole("heading", { level: 3 })).toHaveText(["Sonder-AfA nach § 7g EStG", "Anlage", "Abschreibung", "Abgang", "Notiz"]);
      const region = angaben.getByRole("region", { name: "Sonder-AfA nach § 7g EStG", exact: true });
      await expect.soft(region.getByRole("button", { name: "Sonder-AfA speichern" }), `${groesse.width}px: Region`).toBeVisible();
      const links = await Promise.all((await angaben.getByRole("heading", { level: 3 }).all()).map(async (h) => (await h.boundingBox())!.x));
      expect.soft(links, `${groesse.width}px: x der Überschriften`).toEqual(links.map(() => links[1]));
      // Wie zwischen Anlage und Abschreibung; die Sonder-AfA ist der erste Abschnitt, über ihr keine Linie
      const zwischen = await trennung(teil("Sonder-AfA nach § 7g EStG"), teil("Anlage"));
      expect.soft(zwischen, `${groesse.width}px: Linie zwischen Sonder-AfA und Anlage`).toEqual(await trennung(teil("Anlage"), teil("Abschreibung")));
      expect.soft(await obenLinie("Sonder-AfA nach § 7g EStG"), `${groesse.width}px: Linie über der Sonder-AfA`).toBe("0px");
    }

    await page.setViewportSize(fenster!);
    await go(`/anlagen/${gwg!.id}`);
    await expect(angaben.getByRole("heading", { level: 3 })).toHaveText(["Anlage", "Abschreibung", "Abgang", "Notiz"]);
    expect(await obenLinie("Anlage"), "ohne Sonder-AfA keine Linie über der Anlage").toBe("0px");

    await ohneAxeVerstoesse(page, [`/anlagen/${linear!.id}`]);
  } finally {
    await sql`delete from assets where name in ('Fräse Abschnitt', 'Stuhl Abschnitt')`;
    await sql.end();
    if (fenster) await page.setViewportSize(fenster);
  }
});

test("Anlage übernehmen: der erste Tag in Haben ist ein Monatserster, der 31.12. fragt nach dem 01.01. (#2714)", async () => {
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e-anlagen-kost', true)`;
      await tx`insert into cost_centers (dimension, code, name, created_by)
        values ('kost2', 'ANLAGE', 'Werkstatt', 'e2e-anlagen-kost')`;
    });
  } finally {
    await sql.end();
  }
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  await form.getByLabel("Bezeichnung").fill("Drehbank Stichtag");
  await pickOption(form.getByRole("combobox", { name: "Art", exact: true }), "Sonstige Betriebs- und Geschäftsausstattung");
  await form.getByLabel("Anschaffungsdatum").fill("2025-10-01");
  await form.getByLabel("Anschaffungskosten netto (€)").fill("1.200,00");
  await form.getByLabel("Nutzungsdauer in Jahren").fill("5");
  const tag = form.getByLabel("Erster Tag in Haben");
  await tag.fill("2025-12-31");
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("1.140,00");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  // Der Restbuchwert zum 31.12. gehört zum 01.01.; sonst zählte der Dezember doppelt
  await expect(tag).toBeFocused();
  await expect(tag).toHaveAccessibleDescription(/Der 31\.12\.2025 ist der letzte Tag des Jahres: Nimm den 01\.01\.2026/);
  await tag.fill("2026-01-01");
  const zweiteKostenstelle = form.getByRole("combobox", { name: "Kostenstelle (KOST2)", exact: true });
  await zweiteKostenstelle.click();
  await page.getByRole("option", { name: "ANLAGE Werkstatt", exact: true }).click();
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);
  await expect(zweiteKostenstelle).toHaveText("ANLAGE Werkstatt");
  const plan = page.getByRole("region", { name: "Abschreibungsplan", exact: true });
  await expect(plan.locator(".table-row", { hasText: /^2025/ })).toHaveCount(0);
  await expect(plan.locator(".table-row", { hasText: /^2026/ })).toContainText("240,00");

  const archivieren = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await archivieren.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e-anlagen-kost', true)`;
      await tx`update cost_centers set archived_at = now() where dimension = 'kost2' and code = 'ANLAGE'`;
    });
  } finally {
    await archivieren.end();
  }
  await gehe(page, new URL(page.url()).pathname);
  await zweiteKostenstelle.press("Space");
  await expect(page.getByRole("option", { name: /ANLAGE Werkstatt/ })).toBeDisabled();
  await zweiteKostenstelle.press("Home");
  await zweiteKostenstelle.press("Enter");
  await expect(zweiteKostenstelle).toHaveText("Ohne Kostenstelle");
  await expect(zweiteKostenstelle).toBeFocused();
});

test("Anlage übernehmen: Elektroauto von 2018 mit Batterieabschlag, BMF-Beispiel 1 (#3132)", async () => {
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  await form.getByLabel("Bezeichnung").fill("Renault Zoe");
  await pickOption(form.getByRole("combobox", { name: "Art", exact: true }), "Fahrzeug");
  await form.getByLabel("Anschaffungsdatum").fill("2018-03-15");
  await form.getByLabel("Anschaffungskosten netto (€)").fill("30.000,00");
  await form.getByLabel("Nutzungsdauer in Jahren").fill("10");
  await form.getByLabel("Erster Tag in Haben").fill(`${YEAR}-01-01`);
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("6.500,00");
  await form.getByRole("checkbox", { name: /Auch privat genutzt/ }).check();
  await form.getByLabel("Bruttolistenpreis (€)").fill("45.000,00");
  const antrieb = form.getByRole("combobox", { name: "Antrieb", exact: true });
  // Vor 2019 gibt es für den Hybrid kein 0,5 %: kein Hinweis auf die Bedingung am Satz, aber die Batteriefelder
  await pickOption(antrieb, "Plug-in-Hybrid");
  await expect(form.getByLabel("Batteriekapazität (kWh)")).toBeVisible();
  await expect(form.getByText(/^0,5\s%\snur bei/)).toHaveCount(0);
  await pickOption(antrieb, "Elektro");
  const satz = form.getByRole("combobox", { name: "Satz je Monat", exact: true });
  await expect(satz).toHaveText("1 % (Vorschlag)");
  const kapazitaet = form.getByLabel("Batteriekapazität (kWh)");
  const erstzulassung = form.getByLabel("Jahr der Erstzulassung");
  await expect(erstzulassung).toHaveValue("2018");
  // Der gerechnete Satz wird beim Tippen angesagt und nennt auch, dass kein Abschlag eingetragen ist
  const vorschau = form.locator('[aria-live="polite"]').filter({ hasText: "Je Monat" });
  await expect(vorschau).toHaveText(/^Je Monat 450,00\s€ Entnahme \(ohne Batterieabschlag\)/);
  await kapazitaet.fill("25,4");
  // 45.000 € − 25,4 kWh × 250 € = 38.650 €, abgerundet 38.600 €; die Umsatzsteuer bleibt beim vollen Listenpreis
  await expect(vorschau).toHaveText(
    /^Je Monat 386,00\s€ Entnahme \(Listenpreis abzüglich 6\.350,00\s€ für die Batterie\), Umsatzsteuer 68,40\s€ auf 360,00\s€ \(1\s%\sdes vollen Listenpreises abzüglich 20\s%\)\.$/,
  );
  expect(await axeVerstoesse(page)).toEqual([]);
  // Bei 0,5 % gibt es keinen Abschlag, das Feld verschwindet, und der Hinweis am Satz sagt es (#3145)
  await pickOption(satz, "0,5 %");
  await expect(kapazitaet).toHaveCount(0);
  await expect(satz).toHaveAccessibleDescription(
    /^Für ein Elektroauto, angeschafft 2018, gilt 1\s%: 0,5\s% und 0,25\s% gibt es erst für Anschaffungen ab 2019, den Batterieabschlag nur mit 1\s%\.$/,
  );
  await pickOption(satz, "1 % (Vorschlag)");
  await expect(kapazitaet).toHaveValue("25,4");
  await expect(satz).toHaveAccessibleDescription("");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);
  await page.reload();
  await warteAufHydrierung(page);
  const angaben = page.getByRole("region", { name: "Angaben" });
  await expect(angaben.getByLabel("Batteriekapazität (kWh)")).toHaveValue("25,4");
  await expect(angaben.getByLabel("Jahr der Erstzulassung")).toHaveValue("2018");
  await expect(angaben.getByText(/^Je Monat 386,00\s€ Entnahme/)).toBeVisible();
  // Berichtigt auf 2019, bekommt das Elektroauto einen Bruchteil: Die Batteriefelder fallen weg, der Hinweis am Satz sagt es (#3145)
  await angaben.getByLabel("Anschaffungsdatum").fill("2019-03-15");
  await expect(angaben.getByLabel("Batteriekapazität (kWh)")).toHaveCount(0);
  await expect(angaben.getByRole("combobox", { name: "Satz je Monat", exact: true })).toHaveAccessibleDescription(
    /^Für ein Elektroauto bis 60\.000\s€ Listenpreis gilt 0,25\s%; 1\s% und den Batterieabschlag gibt es nur für Anschaffungen vor 2019\.$/,
  );
  expect(await axeVerstoesse(page)).toEqual([]);
  // Die Anlage gehört nur diesem Test; ihre Privatnutzung zählte sonst in Voranmeldung und EÜR späterer Tests
  await page.locator(".page-head").getByRole("button", { name: "Löschen", exact: true }).click();
  await bestaetigen(page, "Anlage löschen");
  await expect(page).toHaveURL(/\/anlagen(?:\?.*)?$/);
});

test("Beleg als Anlagegut: Wechsel von Fahrzeug zu Sonstige Transportmittel lässt die sechs Jahre für Pkw nicht stehen (#312)", async ({ browser }) => {
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "anhaenger.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Anhänger Center") }]);
  await expect(page.getByText("anhaenger.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /anhaenger\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await waehleKategorie(page.getByLabel("Kategorie"), "anlage");
  await page.getByRole("combobox", { name: "Art", exact: true }).selectOption({ label: "Fahrzeug" });
  await expect(page.getByLabel("Nutzungsdauer in Jahren")).toHaveValue("6");
  await page.getByRole("combobox", { name: "Art", exact: true }).selectOption({ label: "Sonstige Transportmittel (z. B. Anhänger, Lastenrad, Boot)" });
  await expect(page.getByLabel("Nutzungsdauer in Jahren")).toHaveValue("");
  // Nicht buchen: der Beleg würde die folgenden Auswertungen verändern
  await belegLoeschen(page);
  await page.waitForURL(/\/belege(\?.*)?$/);
});

test("Anlage anlegen: Erinnerungswert angehakt, dann zu Computer gewechselt, wird ohne Erinnerungswert gespeichert", async () => {
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  await form.getByLabel("Bezeichnung").fill("Notebook mit Haken");
  await pickOption(form.getByRole("combobox", { name: "Art", exact: true }), "Sonstige Betriebs- und Geschäftsausstattung");
  await form.getByLabel("Nutzungsdauer in Jahren").fill("5");
  await form.getByLabel("Erinnerungswert 1 € bis zum Abgang stehen lassen").check();
  // Computer: Nutzungsdauer ein Jahr, ohne Erinnerungswert; das ausgeblendete Häkchen darf nicht mitgehen
  await pickOption(form.getByRole("combobox", { name: "Art", exact: true }), "Computer, Hardware und Software");
  await expect(form.getByLabel("Erinnerungswert 1 € bis zum Abgang stehen lassen")).toHaveCount(0);
  await form.getByLabel("Anschaffungsdatum").fill("2025-03-01");
  await form.getByLabel("Anschaffungskosten netto (€)").fill("1.500,00");
  await form.getByLabel("Erster Tag in Haben").fill("2026-01-01");
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("0,00");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("region", { name: "Abschreibungsplan", exact: true })).not.toContainText("Erinnerungswert");
});

test("Anlage: Sonder-AfA lässt beim Fahrzeug die Privatnutzung und eine angefangene Notiz stehen (#3191)", async () => {
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  await form.getByLabel("Bezeichnung").fill("Lieferwagen mit Privatnutzung");
  await form.getByLabel("Anschaffungsdatum").fill("2025-01-01");
  await form.getByLabel("Anschaffungskosten netto (€)").fill("36.000,00");
  await form.getByLabel("Erster Tag in Haben").fill("2026-01-01");
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("30.000,00");
  const privat = form.getByRole("checkbox", { name: "Auch privat genutzt", exact: true });
  await privat.check();
  await form.getByLabel("Bruttolistenpreis (€)").fill("40000");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);
  await expect(privat).toBeChecked();
  const notiz = form.getByRole("textbox", { name: "Notiz" });
  await notiz.fill("Entwurf zum Lieferwagen");
  await form.getByLabel("2026 (€)", { exact: true }).fill("100");
  await form.getByRole("checkbox", { name: /maßgebliche Vorjahresgewinn/ }).check();
  await form.getByRole("button", { name: "Sonder-AfA speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sonder-AfA gespeichert." })).toBeVisible();
  expect.soft(await notiz.inputValue()).toBe("Entwurf zum Lieferwagen");
  expect.soft(await privat.isChecked()).toBe(true);
  await page.reload();
  await expect(form.getByLabel("2026 (€)", { exact: true })).toHaveValue("100,00");
  expect.soft(await privat.isChecked()).toBe(true);
  await page.locator(".page-head").getByRole("button", { name: "Löschen", exact: true }).click();
  await bestaetigen(page, "Anlage löschen");
  await expect(page).toHaveURL(/\/anlagen(?:\?.*)?$/);
});

test("Anlage: Eingaben direkt nach dem Speichern bleiben erhalten (#1793)", async () => {
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  const bezeichnung = form.getByLabel("Bezeichnung");
  await bezeichnung.fill("Werkbank Sperre");
  await pickOption(form.getByRole("combobox", { name: "Art", exact: true }), "Sonstige Betriebs- und Geschäftsausstattung");
  await form.getByLabel("Nutzungsdauer in Jahren").fill("10");
  await form.getByLabel("Anschaffungsdatum").fill("2025-03-01");
  await form.getByLabel("Anschaffungskosten netto (€)").fill("2.400,00");
  await form.getByLabel("Erster Tag in Haben").fill("2026-01-01");
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("2.200,00");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);
  // Das Formular der neuen Seite, nicht mehr das von „neu“
  await expect(page.getByRole("heading", { name: "Werkbank Sperre", level: 1 })).toBeVisible();

  await bezeichnung.fill("Werkbank gespeichert");
  await eingabeNachAktion(page, {
    aktion: form.getByRole("button", { name: "Speichern", exact: true }),
    feld: bezeichnung,
    text: "Gleich danach getippt",
    neuGeladen: page.getByRole("heading", { name: "Werkbank gespeichert", level: 1 }),
  });
});

test("Anlage: Kurz nacheinander gespeichert, baut sich das Formular jedes Mal neu auf (#1804)", async () => {
  // Die Anlage aus dem Test davor
  const form = page.getByRole("region", { name: "Angaben" });
  await kurzNacheinanderSpeichern({
    feld: form.getByLabel("Bezeichnung"),
    speichern: form.getByRole("button", { name: "Speichern", exact: true }),
    texte: ["Werkbank eins", "Werkbank zwei", "Werkbank drei"],
  });
});

test("Anlage: Speichern lässt die Eingaben im jeweils anderen Formular stehen (#3191)", async () => {
  const form = page.getByRole("region", { name: "Angaben" });
  const betrag = form.getByLabel("2026 (€)", { exact: true });
  const bestaetigung = form.getByRole("checkbox", { name: /maßgebliche Vorjahresgewinn/ });
  const notiz = form.getByRole("textbox", { name: "Notiz" });
  const name = form.getByLabel("Bezeichnung");
  const speichern = form.getByRole("button", { name: "Speichern", exact: true });
  const sonderAfA = form.getByRole("button", { name: "Sonder-AfA speichern" });

  await betrag.fill("100");
  await bestaetigung.check();
  // Eine Korrektur des Tages ändert keines der fünf Jahre der Sonder-AfA.
  await form.getByLabel("Anschaffungsdatum").fill("2025-03-02");
  await name.fill("Werkbank vier  ");
  await speichern.click();
  await expect(name).toHaveValue("Werkbank vier");
  expect.soft(await betrag.inputValue()).toBe("100");
  expect.soft(await bestaetigung.isChecked()).toBe(true);

  await notiz.fill("Noch nicht gespeichert");
  // Auch eine andere Schreibweise desselben Betrags soll nach dem Speichern wieder formatiert sein.
  for (const wert of ["100", "120", "120"]) {
    await betrag.fill(wert);
    await bestaetigung.check();
    await sonderAfA.click();
    await expect(betrag).toHaveValue(`${wert},00`);
    await expect(bestaetigung).not.toBeChecked();
    expect.soft(await notiz.inputValue()).toBe("Noch nicht gespeichert");
    await expect(sonderAfA).toBeFocused();
  }
  await mitServerAufrufen(page, () => speichern.click());
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert." })).toBeVisible();
  await name.fill("Werkbank vier  ");
  await speichern.click();
  await expect(name).toHaveValue("Werkbank vier");
  await page.reload();
  await expect(notiz).toHaveValue("Noch nicht gespeichert");
  await expect(betrag).toHaveValue("120,00");
});

test("Anlage: Nach dem Speichern der Sonder-AfA erscheint die in einem anderen Tab gespeicherte Notiz (#3191)", async () => {
  const tab = await page.context().newPage();
  await gehe(tab, page.url());
  await tab.getByRole("textbox", { name: "Notiz" }).fill("Im zweiten Tab ergänzt");
  await tab.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(tab.getByRole("status").filter({ hasText: "Gespeichert." })).toBeVisible();
  await tab.close();

  await page.getByRole("checkbox", { name: /maßgebliche Vorjahresgewinn/ }).check();
  await page.getByRole("button", { name: "Sonder-AfA speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sonder-AfA gespeichert." })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Notiz" })).toHaveValue("Im zweiten Tab ergänzt");
});

test("Anlage: Nach einem Wechsel des Anschaffungsjahres gilt die Bestätigung der Sonder-AfA nicht mehr (#3191)", async () => {
  const form = page.getByRole("region", { name: "Angaben" });
  const betrag = form.getByLabel("2026 (€)", { exact: true });
  const bestaetigung = form.getByRole("checkbox", { name: /maßgebliche Vorjahresgewinn/ });
  await expect(betrag).toHaveValue("120,00");
  await betrag.fill("150");
  await bestaetigung.check();
  // Ein Jahr früher angeschafft. Das ändert die fünf Jahre und die Voraussetzungen der Sonder-AfA.
  await form.getByLabel("Anschaffungsdatum").fill("2024-03-02");
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("1.960,00");
  await form.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(form.getByLabel("2024 (€)", { exact: true })).toBeVisible();
  expect.soft(await betrag.inputValue()).toBe("120,00");
  expect.soft(await bestaetigung.isChecked()).toBe(false);
});

test("Anlage: Speichern schlägt fehl, der Fokus steht danach wieder im Feld (#1793)", async () => {
  // Die Anlage aus den Tests davor
  await fokusNachFehlschlag(page, page.getByRole("region", { name: "Angaben" }).getByLabel("Bezeichnung"));
  const betrag = page.getByLabel("2026 (€)", { exact: true });
  const bestaetigung = page.getByRole("checkbox", { name: /maßgebliche Vorjahresgewinn/ });
  await betrag.fill("80");
  await bestaetigung.check();
  await fokusNachFehlschlag(page, betrag);
  await expect(betrag).toHaveValue("80");
  await expect(bestaetigung).toBeChecked();
  // Die folgenden Tests rechnen ohne diese Anlage
  await page.locator(".page-head").getByRole("button", { name: "Löschen", exact: true }).click();
  await bestaetigen(page, "Anlage löschen");
  await expect(page).toHaveURL(/\/anlagen(?:\?.*)?$/);
});

test("Seiten mit den Daten dieses Abschnitts ohne axe-Verstöße", async () => {
  await ohneAxeVerstoesse(page, ["/anlagen"]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});
