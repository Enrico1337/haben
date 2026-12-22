import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import anlagen from "../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/asset-mit-kontoart.json" with { type: "json" };
import { USER } from "./daten.ts";
import { SEVDESK_PORT } from "./durchlaeufe.ts";
import { bestaetigen, durchlaufSeite, einrichten, faktenZeigen, kontoVerbinden, umzugSchritt } from "./einrichtung.ts";
import { gehe } from "./warten.ts";
import { pickOption } from "./pick-option.ts";

/*
 * Anlagen aus sevDesk (#472) in eigener, leerer Datenbank (Projekt „sevdesk-anlagen“, e2e/durchlaeufe.ts): Token speichern,
 * Vorschlag zum 01.01. abrufen, fehlende Art wählen, übernehmen. Die nachgebaute API liefert die anonymisierten Testdaten,
 * mit erfundenen Bezeichnungen statt „<anon>“.
 */

const NAMEN = ["Motorrad", "Tacker", "Regalsystem Lager", "Anhänger", "Laserdrucker"];

/*
 * Anfangsbestand (#472): ein Bankkonto in sevDesk mit derselben IBAN wie in Haben, zwei Umsätze über 1.500 €, aber einem
 * Kontostand der Bank von 2.000 €: sevDesk kennt frühe Umsätze nicht, der Stand ist unsicher.
 */
const IBAN = "DE45120300001234567890";
const KONTO = {
  id: "601",
  objectName: "CheckAccount",
  name: "Geschäftskonto",
  type: "online",
  bankServer: "FINAPI",
  currency: "EUR",
  iban: IBAN,
  balance: "2000",
};
const umsatz = (id: string, tag: string, betrag: string) => ({
  id,
  objectName: "CheckAccountTransaction",
  valueDate: `${tag}T00:00:00+02:00`,
  entryDate: `${tag}T00:00:00+02:00`,
  amount: betrag,
  checkAccount: { id: KONTO.id, objectName: "CheckAccount" },
  status: "400",
  paymtPurpose: "Testumsatz",
});
const UMSAETZE = [umsatz("7001", "2025-06-02", "2000"), umsatz("7002", "2025-07-01", "-500")];
// Der zweite Test baut auf dem ersten auf (Konto, Token)
test.describe.configure({ mode: "serial" });

let sevdesk: Server;
test.beforeAll(async () => {
  sevdesk = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const first = (url.searchParams.get("offset") ?? "0") === "0";
    const body =
      request.method !== "GET"
        ? null
        : path === "/Tools/bookkeepingSystemVersion"
          ? { objects: { version: "1.0" } }
          : path === "/Asset"
            ? { objects: first ? anlagen.objects.map((a, i) => ({ ...a, name: NAMEN[i] })) : [] }
            : path === "/CheckAccount"
              ? { objects: first ? [KONTO] : [] }
              : path === "/CheckAccountTransaction"
                ? { objects: first ? UMSAETZE : [] }
                : path === `/CheckAccount/${KONTO.id}/getBalanceAtDate`
                  ? { objects: "1500" }
                  : // Alle übrigen Listen und Positionen des Abrufs sind leer
                    /^\/[A-Za-z]+$/.test(path) || /\/getPositions$/.test(path)
                    ? { objects: [] }
                    : null;
    response.writeHead(body ? 200 : 404, { "content-type": "application/json" });
    response.end(JSON.stringify(body ?? { error: { message: "nicht nachgebaut" } }));
  });
  await new Promise<void>((resolve) => sevdesk.listen(SEVDESK_PORT, "127.0.0.1", resolve));
});
test.afterAll(() => new Promise<void>((resolve) => sevdesk.close(() => resolve())));

test("sevDesk: Anlagen als Vorschlag abrufen, Art wählen und übernehmen", async ({ browser }) => {
  const { page, pageErrors } = await durchlaufSeite(browser);
  await einrichten(page);
  await gehe(page, "/einstellungen?bereich=import");
  await pickOption(page.getByRole("combobox", { name: "Bisherige Buchhaltung" }), "sevDesk");
  await page.getByRole("link", { name: "Import starten" }).click();
  // Ohne Token fragt der Umzug zuerst nach dem Zugang
  await page.getByRole("radio", { name: "Ja oder weiß ich nicht" }).check();
  await umzugSchritt(page, "Verbindung zu sevDesk");
  await page.getByLabel("API-Token").fill("0123456789abcdef0123456789abcdef");
  await page.getByRole("button", { name: "Prüfen und speichern" }).click();

  // Mit dem Schritt „Anlagen übernehmen“ sind die Exporte Schritt 5
  await umzugSchritt(page, "Abgleich je Jahr");
  await expect(page.getByText("sobald die ersten Daten aus Schritt 2 oder 5 da sind")).toBeVisible();

  await umzugSchritt(page, "Anlagen übernehmen");
  const karte = page.getByRole("region", { name: "Anlagen übernehmen" });
  const tabelle = karte.getByRole("table", { name: "Anlagen aus sevDesk" });
  // Ein anderer Stichtag verwirft den Vorschlag: die Restbuchwerte gälten sonst für ein anderes Jahr
  await karte.getByLabel("Erster Tag in Haben").fill("2026-01-01");
  await karte.getByRole("button", { name: "Anlagen abrufen" }).click();
  await expect(tabelle).toBeVisible();
  await karte.getByLabel("Erster Tag in Haben").fill("2027-01-01");
  await expect(tabelle).toHaveCount(0);
  await expect(karte.getByRole("button", { name: /Anlagen? übernehmen/ })).toHaveCount(0);

  await karte.getByLabel("Erster Tag in Haben").fill("2026-01-01");
  await karte.getByRole("button", { name: "Anlagen abrufen" }).click();
  const zeile = (name: string) => tabelle.getByRole("row").filter({ hasText: name });
  await expect(zeile("Motorrad")).toContainText("9.142,86 €");
  await expect(zeile("Motorrad")).toContainText("Konto 0320");
  await expect(zeile("Tacker")).toContainText("Nicht nötig");
  await expect(karte.getByLabel("Tacker übernehmen")).toHaveCount(0);
  await expect(karte.getByLabel("Laserdrucker übernehmen")).not.toBeChecked();

  // Ohne Art keine Übernahme
  await karte.getByLabel("Laserdrucker übernehmen").check();
  await karte.getByRole("button", { name: "4 Anlagen übernehmen" }).click();
  await expect(karte.getByRole("alert")).toHaveText("Laserdrucker (Nr. 1005): Art wählen.");

  await karte.getByLabel("Art von Laserdrucker").selectOption("edv");
  await karte.getByRole("button", { name: "4 Anlagen übernehmen" }).click();
  await expect(karte.getByRole("status")).toContainText("4 Anlagen übernommen.");
  for (const name of ["Motorrad", "Regalsystem Lager", "Anhänger", "Laserdrucker"]) await expect(zeile(name)).toContainText("Übernommen");
  await expect(karte.getByRole("button", { name: /Anlagen? übernehmen/ })).toHaveCount(0);

  await karte.getByRole("link", { name: "Zum Anlagenverzeichnis" }).click();
  await expect(page.getByText("Laserdrucker")).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("sevDesk: Anfangsbestand eines Bankkontos prüfen, festlegen und bestätigen", async ({ browser }) => {
  const { page, pageErrors } = await durchlaufSeite(browser);
  // Dieselbe Instanz wie der Test der Anlagen: Konto und Token stehen schon, also nur anmelden
  await gehe(page, "/login");
  await page.getByRole("button", { name: "Passwort verwenden" }).click();
  await page.getByLabel("E-Mail").fill(USER.email);
  await page.getByLabel("Passwort").fill(USER.password);
  await page.getByRole("button", { name: "Mit Passwort anmelden" }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await gehe(page, "/bank");
  await kontoVerbinden(page, "Konto ohne Abruf anlegen");
  const konto = page.locator("form").filter({ has: page.getByRole("button", { name: "Konto anlegen" }) });
  await konto.getByRole("textbox", { name: "Name" }).fill("Geschäftskonto");
  await konto.getByRole("textbox", { name: "IBAN" }).fill("DE45 1203 0000 1234 5678 90");
  await konto.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page.getByRole("navigation", { name: "Konten" }).getByRole("link", { name: /^Geschäftskonto/ })).toBeVisible();

  await gehe(page, "/einstellungen?bereich=import");
  await pickOption(page.getByRole("combobox", { name: "Bisherige Buchhaltung" }), "sevDesk");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Kontakte, Rechnungen und Belege abrufen");
  await page.getByRole("button", { name: /^(Alles abrufen|Erneut abrufen)$/ }).click();
  await expect(page.getByText(/^Fertig am /)).toBeVisible({ timeout: 60_000 });
  await gehe(page, "/einstellungen?bereich=import");
  await pickOption(page.getByRole("combobox", { name: "Bisherige Buchhaltung" }), "sevDesk");
  await page.getByRole("link", { name: "Import starten" }).click();

  await umzugSchritt(page, "Abgleich je Jahr");
  const karte = page.getByRole("region", { name: "Anfangsbestand der Bankkonten" });
  await expect(karte).toContainText("Geschäftskonto: 1.500,00 €, unsicher, bitte prüfen");
  await expect(karte).toContainText("Der Kontostand der Bank weicht von der Summe der Umsätze ab");
  await expect(karte).toContainText("In Haben gibt es für das Konto noch keinen Kontoauszug");

  // Ein überzogenes Konto: Minus muss sich eintragen lassen
  await karte.getByRole("button", { name: "Betrag festlegen: Geschäftskonto" }).click();
  const dialog = page.getByRole("dialog", { name: "Anfangsbestand von Geschäftskonto" });
  await dialog.getByLabel("Stand am Stichtag").fill("-50,00");
  await dialog.getByRole("button", { name: "Festlegen" }).click();
  await expect(karte).toContainText(/Geschäftskonto: 1\.500,00\s€, festgelegt auf [−-]50,00\s€/);

  // Bestätigen ersetzt das Festlegen; danach fehlt der Knopf, der Fokus steht auf der Zeile des Kontos
  await karte.getByRole("button", { name: "Bestätigen: Geschäftskonto" }).click();
  await faktenZeigen(page, "Stichtag", "Stand in sevDesk", "Stand in Haben");
  await bestaetigen(page, "Bestätigen");
  await expect(karte).toContainText(/Geschäftskonto: 1\.500,00\s€, bestätigt am/);
  await expect(karte.getByRole("button", { name: "Bestätigen: Geschäftskonto" })).toHaveCount(0);
  await expect(karte.locator("[id^='anfangsbestand-'][tabindex='-1']")).toBeFocused();
  expect(pageErrors).toEqual([]);
});
