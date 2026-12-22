import { betragFeld, kopfAktion, nachweisWaehlen, summen } from "./dauerbeleg.ts";
import { waehleKategorie } from "./kategorie.ts";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { textPdf } from "../src/server/modules/belege/test-text-pdf.ts";
import { testClient } from "../src/server/test-db-client.ts";
import { currentYear, day } from "./daten.ts";
import { databaseUrlFuer, portFuer, type Durchlauf } from "./durchlaeufe.ts";
import { dkb, durchlaufSeite } from "./einrichtung.ts";
import { gehe, mitServerAufrufen, warteAufSeite } from "./warten.ts";
import { abzugEinspielen } from "./abzug.ts";
import { ketteUnveraendert } from "./kette.ts";

/**
 * Abschnitt von ablauf mit eigenem Server und eigener Datenbank, parallel zu den anderen Abschnitten: Lohn mit Minijob, Dauerbeleg
 * für die Miete im Bankabgleich und die Umsatzsteuer an das Finanzamt.
 * Beginnt mit dem Abzug am Ende von app.spec.ts, nach der Prüfung der Buchungen (e2e/abzug.ts).
 */

const DURCHLAUF = "ablauf-dauerbeleg" satisfies Durchlauf;

test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser, await abzugEinspielen("ablauf", DURCHLAUF)));
});

test.afterAll(async () => {
  await page.context().close();
});

const go = (path: string) => gehe(page, path);

test("Lohn: Minijob anlegen und den laufenden Monat abrechnen", async ({ browser }) => {
  // Ohne Mitarbeiter kein SV-Meldeportal im Menü; die Seite selbst bleibt erreichbar und verweist auf Lohn
  const personal = page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("group", { name: "Personal" });
  await go("/sv-meldeportal");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("SV-Meldeportal");
  await expect(personal.getByRole("link")).toHaveText(["Lohn"]);
  // Den Hinweis ohne Mitarbeiter sieht barrierefreiheit.spec.ts nicht mehr. AxeBuilder braucht einen eigenen Kontext, mit derselben Sitzung
  const context = await browser.newContext({ storageState: await page.context().storageState() });
  const axePage = await context.newPage();
  await gehe(axePage, new URL("/sv-meldeportal", page.url()).toString());
  await expect(axePage.getByRole("heading", { level: 1 })).toHaveText("SV-Meldeportal");
  const { violations } = await new AxeBuilder({ page: axePage }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
    "/sv-meldeportal ohne Mitarbeiter",
  ).toEqual([]);
  await context.close();
  await page.getByRole("main").getByRole("link", { name: "Lohn", exact: true }).click();
  await page.waitForURL(/\/lohn$/);
  await warteAufSeite(page);
  await page.getByRole("link", { name: "Mitarbeiter anlegen" }).click();
  await page.waitForURL("**/lohn/mitarbeiter/neu");
  await warteAufSeite(page);
  const form = page.getByRole("form", { name: "Stammdaten des Mitarbeiters" });
  await form.getByLabel("Vorname").fill("Jonas");
  await form.getByLabel("Nachname").fill("Aushilfe");
  await form.getByLabel("Straße und Hausnummer").fill("Am Markt 2");
  await form.getByLabel("PLZ").fill("93047");
  await form.getByLabel("Ort", { exact: true }).fill("Regensburg");
  await form.getByLabel("Geburtsdatum").fill("2001-03-15");
  await form.getByLabel("Art der Beschäftigung").selectOption("minijob");
  const gehalt = form.getByLabel("Monatsgehalt brutto in Euro");
  await gehalt.fill("3.000 Euro");
  await form.getByLabel("Eintritt", { exact: true }).fill(`${currentYear()}-01-01`);
  await form.getByLabel("Steuer-ID").fill("47291830467");
  await form.getByLabel("Versicherungsnummer").fill("65150301A123");
  await form.getByLabel("Personengruppe").fill("109");
  await form.getByLabel("Beitragsgruppenschlüssel").fill("6100");
  // Ein nicht lesbarer Betrag: Meldung an genau diesem Feld, Fokus dort, nichts angelegt (#1277)
  await form.getByRole("button", { name: "Mitarbeiter anlegen" }).click();
  await expect(form.getByText("Trag den Betrag ein, etwa 1.234,56.")).toBeVisible();
  await expect(gehalt).toBeFocused();
  await expect(gehalt).toHaveAttribute("aria-invalid", "true");
  await expect(page).toHaveURL(/\/lohn\/mitarbeiter\/neu$/);
  await gehalt.fill("520,00");
  await form.getByRole("button", { name: "Mitarbeiter anlegen" }).click();
  await page.waitForURL(/\/lohn$/);
  await expect(page.getByRole("link", { name: "Jonas Aushilfe", exact: true })).toBeVisible();
  await expect(personal.getByRole("link")).toHaveText(["Lohn", "SV-Meldeportal"]);

  // Minijob mit Pauschsteuer: keine Lohnsteuer, der Beschäftigte trägt 3,6 % zur Rentenversicherung (520 € → 18,72 €)
  await page.getByRole("button", { name: "Monat abrechnen" }).click();
  await expect(page.getByText("Ein Entwurf angelegt.")).toBeVisible();
  const abrechnung = page.getByRole("region", { name: /^1\. Abrechnung Stufe B/ });
  await expect(abrechnung.getByRole("row", { name: /Sozialversicherung \(Anteil Beschäftigte\)/ })).toContainText("-18,72");
  await expect(abrechnung.getByRole("row", { name: "Auszahlung" })).toContainText("501,28");
});

test("Dauerbeleg: Miete mit Vertrag anlegen, Beleg zu prüfen, im Bankabgleich buchen und zuordnen", async () => {
  const termin = day(-4);
  await go("/dauerbelege");
  await page.locator(".page-head").getByRole("link", { name: "Neuer Dauerbeleg" }).click();
  await page.waitForURL(/\/dauerbelege\/neu$/);
  await warteAufSeite(page);
  await page.getByLabel("Bezeichnung").fill("Büromiete Hafenstraße");
  await page.getByLabel("Lieferant", { exact: true }).fill("Hafen Immobilien GmbH");
  // Kategorie vor der Vertragsnummer: Die Liste der Lieferanten schließt mit dem nächsten Feld
  // Eigene Kategorie für Miete (#312): DATEV 4210 bzw. 6310
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 1" }), "miete");
  await page.getByLabel("Erster Beleg am").fill(termin);
  await page.getByLabel("Fällig Tage nach dem Termin").fill("3");
  // Die Seitenspalte nennt die folgenden Termine; ein vertipptes Ende lässt sie weg, statt nach dem vorigen Ende zu rechnen
  const danach = page.getByText(/^Danach am /);
  await expect(danach).toBeVisible();
  const ende = page.getByLabel("Endet nach dem (optional)");
  await ende.fill("31.02.2099");
  await ende.blur();
  await expect(danach).toBeHidden();
  await ende.fill("");
  await ende.blur();
  await expect(danach).toBeVisible();
  await page
    .locator("input[type=file]")
    .setInputFiles([{ name: "mietvertrag.pdf", mimeType: "application/pdf", buffer: Buffer.from(textPdf(["Mietvertrag Hafenstrasse 5"])) }]);
  // Ohne Steuerausweis gibt es keine Vorsteuer; der Vertrag weist sie hier aus (Option nach § 9 UStG)
  await expect(page.getByText(/Ohne Steuerausweis ziehst du keine Vorsteuer ab/)).toBeVisible();
  // Der Steuerausweis setzt den Satz auf 19 %; ohne ihn steht er fest auf 0 %
  await nachweisWaehlen(page, "Gesondert ausgewiesen");
  await expect(page.getByRole("combobox", { name: "Steuersatz Position 1", exact: true })).toHaveText("19 %");
  await betragFeld(page, "Netto", 1).fill("500,00");
  await expect(betragFeld(page, "Umsatzsteuer", 1)).toHaveValue("95,00");
  await expect(summen(page)).toContainText(/Gesamt je Beleg\s*595,00\s€/);
  // Die Vertragsnummer steht offen in den Vorlagedaten, sie ist bei der Miete der Normalfall (#355)
  await page.getByLabel("Vertrags- oder Kundennummer (optional)", { exact: true }).fill("MV-2026-17");
  await page.getByRole("button", { name: "Dauerbeleg anlegen" }).click();
  await page.waitForURL(/\/dauerbelege\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Büromiete Hafenstraße" })).toBeVisible();
  await expect(page.getByRole("link", { name: "mietvertrag.pdf" })).toBeVisible();

  // Der Termin liegt zurück: der Knopf öffnet die Rückfrage (#3094), Abbrechen legt nichts an, erst die Aktion startet den Lauf
  await go("/dauerbelege");
  await page.getByRole("button", { name: "1 fälligen Beleg jetzt anlegen" }).click();
  const rueckfrage = page.getByRole("dialog", { name: "1 fälligen Beleg jetzt anlegen?" });
  await expect(rueckfrage).toBeVisible();
  await expect(rueckfrage).toContainText("Betroffene Vorlagen");
  await expect(rueckfrage).toContainText("Erster Termin");
  await expect(rueckfrage).toContainText("Letzter Termin");
  await expect(rueckfrage).toContainText("„Abbrechen“ legt nichts an.");
  await rueckfrage.getByRole("button", { name: "Abbrechen" }).click();
  await expect(rueckfrage).toBeHidden();
  await expect(page.getByText("1 Beleg zum Prüfen angelegt.")).toBeHidden();
  await expect(page.getByRole("link", { name: /Büromiete Hafenstraße/ })).toContainText("0 Belege");
  await page.getByRole("button", { name: "1 fälligen Beleg jetzt anlegen" }).click();
  await page.getByRole("dialog", { name: "1 fälligen Beleg jetzt anlegen?" }).getByRole("button", { name: "Beleg anlegen" }).click();
  await expect(page.getByText("1 Beleg zum Prüfen angelegt.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Büromiete Hafenstraße/ })).toContainText("1 zu prüfen");
  await expect(page.getByRole("link", { name: /Büromiete Hafenstraße/ })).toContainText("Miete für Geschäftsräume");
  await go("/belege");
  await expect(page.getByRole("link", { name: /Hafen Immobilien GmbH/ })).toContainText("Dauerbeleg");
  await expect(page.getByRole("link", { name: /Hafen Immobilien GmbH/ })).toContainText("Zu prüfen");

  // Abbuchung der Miete: Haben schlägt den Beleg vor, ein Klick bucht und ordnet zu
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    [
      dkb(termin),
      dkb(termin),
      "Gebucht",
      "Max Mustermann",
      "Hafen Immobilien GmbH",
      "Miete MV-2026-17",
      "Ausgang",
      "DE02100100100006820101",
      "-595,00",
      "",
      "",
      "",
    ]
      .map((v) => `"${v}"`)
      .join(";") +
    "\n";
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "miete.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/1 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  await page
    .getByRole("link", { name: /Hafen Immobilien GmbH/ })
    .first()
    .click();
  await warteAufSeite(page);
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await expect(panel.getByRole("button", { name: "Erklärung zu Dauerbeleg" })).toBeVisible();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen und zuordnen" }).click());
  await expect(panel.getByRole("heading", { name: "Hafen Immobilien GmbH" })).toBeHidden();

  // Der Beleg ist gebucht, verweist auf den Dauerbeleg und hat den Vertrag als Datei
  await go("/belege");
  await page.getByRole("link", { name: /Hafen Immobilien GmbH/ }).click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Büromiete Hafenstraße" })).toBeVisible();

  // Pausieren und fortsetzen auf der Seite der Vorlage
  await page.getByRole("link", { name: "Büromiete Hafenstraße" }).click();
  await page.waitForURL(/\/dauerbelege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await kopfAktion(page, "Pausieren");
  await expect(page.getByText(/Pausiert: Bis zum Fortsetzen/)).toBeVisible();
  await kopfAktion(page, "Fortsetzen");
  await expect(page.getByText(/Aktiv: Haben legt zu jedem Termin/)).toBeVisible();
});

test("Umsatzsteuer an das Finanzamt ohne Beleg, für den Drilldown der BWA (#1635)", async () => {
  // Von außen über die Server-Module wie in dauerfrist-euer.spec.ts: Der Bankabgleich ist hier nicht das Thema
  Object.assign(process.env, {
    DATABASE_URL: databaseUrlFuer(DURCHLAUF),
    BETTER_AUTH_URL: `http://localhost:${portFuer(DURCHLAUF)}`,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? "e2e-geheimnis-mindestens-zweiunddreissig-zeichen",
    HABEN_ENCRYPTION_KEY: process.env.HABEN_ENCRYPTION_KEY ?? Buffer.alloc(32, 7).toString("base64"),
    DOCUMENTS_DIR: `${process.env.E2E_DOCUMENTS_DIR ?? "test-results/e2e-belege"}-${DURCHLAUF}`,
  });
  const bank = await import("../src/server/modules/bank/index.ts");
  const csv =
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    [
      dkb(day(-2)),
      dkb(day(-2)),
      "Gebucht",
      "Max Mustermann",
      "Finanzamt Regensburg",
      "USt-Vorauszahlung",
      "Ausgang",
      "DE76750000000075001007",
      // kleiner als die Miete (595,00 €): bank-sortierung.spec.ts erwartet die Miete als größten Ausgang
      "-234,00",
      "",
      "",
      "",
    ]
      .map((v) => `"${v}"`)
      .join(";") +
    "\n";
  await bank.importStatement("e2e-ablauf", { bytes: new TextEncoder().encode(csv), filename: "finanzamt.csv" }, null);
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  const [umsatz] = await sql<{ id: string }[]>`select id from bank_transactions where purpose = 'USt-Vorauszahlung'`;
  await sql.end();
  await bank.allocate("e2e-ablauf", { kind: "ustVorauszahlung", transactionId: umsatz!.id, amount: -234_00 });
  await (await import("../src/server/db/index.ts")).closeDatabase();
});

// Auf main prüfte ablauf die Kette erst nach diesen Tests
test("Kette prüfen: Kette, Siegel und Sperren nach den Tests dieses Abschnitts unverändert", async () => {
  await ketteUnveraendert(page);
});

test("Keine Fehler im Browser", () => {
  expect(pageErrors).toEqual([]);
});
