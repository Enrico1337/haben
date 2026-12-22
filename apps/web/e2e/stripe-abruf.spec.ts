import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { expect, type Page, test } from "@playwright/test";
import type postgres from "postgres";
import { testClient } from "../src/server/test-db-client.ts";
import { databaseUrlFuer, STRIPE_PORT } from "./durchlaeufe.ts";
import { axeVerstoesse, durchlaufSeite, einrichten, kontoVerbinden } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

/**
 * Stripe (#1280, #1729) in eigener, leerer Datenbank (Projekt „stripe-abruf“, e2e/durchlaeufe.ts), verbunden über die
 * geführte Einrichtung (#1951): Anbieter wählen, Schlüssel des Testmodus abgelehnt, Live-Schlüssel geprüft, ohne zu
 * speichern, Verbindung gespeichert und Balance Transactions im ersten Abruf ins Konto des Zahlungsdienstleisters; ein schon
 * verbundenes Konto beim Prüfen erkannt; Verbindung auf der Bankseite abgerufen und entfernt. Nur der Server dieses Durchlaufs fragt die nachgebaute API unten
 * (STRIPE_API_URL in playwright.config.ts): eine Zahlung mit Gebühr und eine Auszahlung.
 */

test.describe.configure({ mode: "serial" });

const KONTO = "acct_1E2eBeispiel";
const SCHLUESSEL = ["rk", "live", "e2eBeispielSchluessel4711"].join("_"); // zusammengesetzt, damit GitHubs Geheimnis-Scanner ihn nicht für echt hält

let page: Page;
let pageErrors: string[] = [];
let stripe: Server;
/** Was Haben an die nachgebaute API geschickt hat: Methode, Pfad mit Abfrage und der Schlüssel aus dem Kopf */
const anfragen: { pfad: string; schluessel: string }[] = [];

function bewegungen() {
  const jetzt = Math.floor(Date.now() / 1000) - 60;
  return [
    {
      id: "txn_e2eZahlung",
      object: "balance_transaction",
      amount: 11900,
      created: jetzt,
      currency: "eur",
      description: "Rechnung 2026-101",
      fee: 400,
      net: 11500,
      reporting_category: "charge",
      source: {
        id: "ch_e2eZahlung",
        object: "charge",
        billing_details: { name: "Studio Süd", email: null },
        description: "Rechnung 2026-101",
        metadata: { invoice_id: "1042", invoice_number: "RE-2026-0117" },
      },
      status: "available",
      type: "charge",
    },
    {
      id: "txn_e2eAuszahlung",
      object: "balance_transaction",
      amount: -5000,
      created: jetzt,
      currency: "eur",
      description: "STRIPE PAYOUT",
      fee: 0,
      net: -5000,
      reporting_category: "payout",
      source: { id: "po_e2eAuszahlung", object: "payout" },
      status: "pending",
      type: "payout",
    },
  ];
}

/** Nachgebaute Stripe-API: Konto zum Schlüssel und eine Seite Balance Transactions */
async function stripeAttrappe(): Promise<Server> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    anfragen.push({ pfad: `${request.method} ${url.pathname}${url.search}`, schluessel: request.headers.authorization ?? "" });
    const json = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (request.headers.authorization !== `Bearer ${SCHLUESSEL}`)
      return json(401, { error: { message: "Invalid API Key provided", type: "invalid_request_error" } });
    if (url.pathname === "/v1/account") return json(200, { id: KONTO, object: "account" });
    // Der Schlüssel darf Zahlungen nicht auflisten: Mit gewählten Metadaten sagt das schon die Prüfung
    if (url.pathname === "/v1/charges") return json(403, { error: { message: "The provided key does not have the required permissions" } });
    if (url.pathname === "/v1/balance_transactions") return json(200, { object: "list", data: bewegungen(), has_more: false });
    json(404, { error: { message: "nicht nachgebaut" } });
  });
  await new Promise<void>((resolve) => server.listen(STRIPE_PORT, "127.0.0.1", resolve));
  return server;
}

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
  stripe = await stripeAttrappe();
});

test.afterAll(async () => {
  await page.context().close();
  await new Promise((resolve) => stripe?.close(resolve));
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

const zugang = () => page.getByRole("form", { name: "Zugang" });
const geprueft = () => page.getByRole("status", { name: "Zugang geprüft" });
const abrufBereich = () => page.getByRole("region", { name: "Automatischer Abruf" });
/** Zeile von Shop DE auf der Seite Verbindungen (#1951) */
const zeile = (name = "Shop DE") => page.getByRole("region", { name: "Zahlungsdienstleister", exact: true }).getByRole("row").filter({ hasText: name });

async function mitDatenbank<T>(arbeit: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = testClient(databaseUrlFuer("stripe-abruf"), { max: 1, onnotice: () => {} });
  try {
    return await arbeit(sql);
  } finally {
    await sql.end();
  }
}

test("Einrichtung", async () => {
  await einrichten(page);
});

test("„Konto verbinden › Zahlungsdienstleister hinzufügen“: jeder Anbieter wählbar, mit seinem Weg (#2008)", async () => {
  await gehe(page, "/bank");
  await kontoVerbinden(page, "Zahlungsdienstleister hinzufügen");
  const dialog = page.getByRole("dialog", { name: "Zahlungsdienstleister hinzufügen" });
  const wahl = dialog.getByRole("combobox", { name: "Anbieter" });
  // Ein Klick öffnet die Liste; jeder Anbieter steht darin, mit seinem Weg als Beschreibung unter dem Namen
  await wahl.click();
  const zeilen = dialog.getByRole("option");
  await expect(zeilen).toHaveCount(10);
  for (const zeile of await zeilen.all()) await expect(zeile).toBeEnabled();
  await expect(dialog.getByRole("option", { name: "Stripe" })).toHaveAccessibleDescription(
    "Abruf mit API-Schlüssel oder Saldenverlauf (CSV) als Datei · noch nicht verbunden",
  );
  await expect(dialog.getByRole("option", { name: "Etsy Payments" })).toHaveAccessibleDescription(
    "Abruf über Etsy unter Verbindungen oder Monatsabrechnung (CSV) als Datei · noch kein Konto",
  );
  await expect(dialog.getByRole("option", { name: "Amazon" })).toHaveAccessibleDescription(
    "Settlement Report (Flatfile V2) als Datei oder Abruf über die SP-API · noch kein Konto",
  );
  await expect(dialog.getByRole("option", { name: "SumUp" })).toHaveAccessibleDescription("nur Konto, Umsätze per Hand · noch kein Konto");
  expect(await axeVerstoesse(page), "Dialog „Zahlungsdienstleister hinzufügen“").toEqual([]);
  // Suchen übernimmt den Treffer und führt direkt zur Einrichtung
  await wahl.fill("Stripe");
  await wahl.press("Enter");

  await page.waitForURL(/\/bank\/verbinden\/stripe$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Stripe verbinden");
  const schritte = page.getByRole("list", { name: "Schritte" }).getByRole("listitem");
  await expect(schritte).toHaveText(["1 · Weg", "2 · Zugang", "3 · Name und Zeitraum", "4 · Erster Abruf"]);
  const weg = page.getByRole("form", { name: "Weg" });
  await expect(weg.getByRole("radio", { name: "Über die API (empfohlen)" })).toBeChecked();
  // Mit Exportdatei werden es Konto, Datei und Ergebnis; zurück zur API
  await weg.getByRole("radio", { name: "Mit Exportdatei" }).check();
  await weg.getByRole("button", { name: "Weiter" }).click();
  await expect(schritte).toHaveText(["1 · Weg", "2 · Konto", "3 · Datei", "4 · Ergebnis"]);
  await page.getByRole("form", { name: "Konto" }).getByRole("button", { name: "Zurück" }).click();
  await weg.getByRole("radio", { name: "Über die API (empfohlen)" }).check();
  await weg.getByRole("button", { name: "Weiter" }).click();
  await expect(schritte).toHaveText(["1 · Weg", "2 · Zugang", "3 · Name und Zeitraum", "4 · Erster Abruf"]);
  await expect(schritte.nth(1)).toHaveAttribute("aria-current", "step");
  expect(await axeVerstoesse(page), "Einrichtung, Schritt Zugang").toEqual([]);
});

test("Ein Schlüssel des Testmodus wird beim Prüfen abgelehnt, ohne Stripe zu fragen", async () => {
  await zugang().getByLabel("API-Schlüssel").fill(["rk", "test", "e2eBeispielSchluessel4711"].join("_"));
  await zugang().getByRole("button", { name: "Zugang prüfen" }).click();
  // Die Meldung steht am Feld, das sie betrifft, und das Feld bekommt den Fokus (DESIGN.md, Felder)
  const feld = zugang().getByLabel("API-Schlüssel");
  await expect(feld).toHaveAttribute("aria-invalid", "true");
  await expect(feld).toHaveAccessibleDescription(/Haben ruft nur Live-Umsätze ab; bitte einen Live-Schlüssel mit Leserechten eintragen\./);
  await expect(feld).toBeFocused();
  await expect(zugang().locator(".banner")).toHaveCount(0);
  await expect(zugang().getByRole("button", { name: "Weiter" })).toHaveCount(0);
  expect(anfragen).toEqual([]);
});

test("Mit Enter im Feld abgeschickt, bleibt der Fokus dort: Der Fehler am Feld wird vorgelesen und verschwindet bei der nächsten Eingabe", async () => {
  const feld = zugang().getByLabel("API-Schlüssel");
  await feld.fill(["rk", "test", "e2eAndererSchluessel0815"].join("_"));
  await expect(feld).not.toHaveAttribute("aria-invalid");
  await feld.press("Enter");
  await expect(feld).toHaveAttribute("aria-invalid", "true");
  await expect(feld).toBeFocused();
  // Der Fokus wandert nicht ins Feld, der Screenreader liest den Fehler also nur über role="alert" (DESIGN.md, Field: announceError)
  await expect(zugang().getByRole("alert")).toHaveText("Haben ruft nur Live-Umsätze ab; bitte einen Live-Schlüssel mit Leserechten eintragen.");
  await feld.press("Backspace");
  await expect(feld).not.toHaveAttribute("aria-invalid");
  await expect(zugang().getByRole("alert")).toHaveCount(0);
  expect(anfragen).toEqual([]);
});

test("Zugang prüfen nennt das Konto bei Stripe und speichert nichts; Name und Zeitraum; der erste Abruf läuft im letzten Schritt", async () => {
  await zugang().getByLabel("API-Schlüssel").fill(SCHLUESSEL);
  // Die Eingabe nimmt die Meldung der letzten Prüfung weg
  await expect(zugang().getByRole("alert")).toHaveCount(0);
  await zugang().getByLabel("Metadaten im Verwendungszweck").fill(" invoice_number,, invoice_id, invoice_number");
  await zugang().getByRole("button", { name: "Zugang prüfen" }).click();
  await expect(geprueft()).toContainText(`Stripe-Konto ${KONTO} (Schlüssel …4711).`);
  await expect(geprueft()).toContainText("OK");
  await expect(geprueft()).toContainText("Der Schlüssel darf Zahlungen nicht lesen");
  expect(anfragen.map((a) => a.pfad)).toEqual(["GET /v1/account", "GET /v1/charges?limit=1"]);
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from psp_connections`)).toEqual([{ n: 0 }]);
  await zugang().getByRole("button", { name: "Weiter" }).click();

  const einstellungen = page.getByRole("form", { name: "Name und Zeitraum" });
  await expect(page.getByRole("listitem").filter({ hasText: "3 · Name und Zeitraum" })).toHaveAttribute("aria-current", "step");
  await expect(einstellungen.getByLabel("Name")).toHaveValue("Stripe");
  // Ohne Namen: Fehler am Feld, der Fokus steht im Feld (DESIGN.md, Gesperrte Knöpfe)
  await einstellungen.getByLabel("Name").fill("");
  await einstellungen.getByRole("button", { name: "Speichern und abrufen" }).click();
  await expect(einstellungen.getByText("Gib der Verbindung einen Namen.")).toBeVisible();
  await expect(einstellungen.getByLabel("Name")).toBeFocused();
  await einstellungen.getByLabel("Name").fill("Shop DE");
  // Kein Konto des Anbieters: Haben sagt, welches entsteht
  await expect(einstellungen).toContainText("Haben legt das Konto „Shop DE“ der Art Zahlungsdienstleister an.");
  expect(await axeVerstoesse(page), "Einrichtung, Schritt Name und Zeitraum").toEqual([]);
  await einstellungen.getByRole("button", { name: "Speichern und abrufen" }).click();

  const ergebnis = page.getByRole("region", { name: "Erster Abruf" });
  await expect(ergebnis.getByText("Fertig", { exact: true })).toBeVisible();
  await expect(ergebnis).toContainText("2 Bewegungen beim Anbieter, 3 neue Umsätze im Konto „Shop DE“.");
  expect(await axeVerstoesse(page), "Einrichtung, Schritt Erster Abruf").toEqual([]);

  const abruf = anfragen.find((a) => a.pfad.startsWith("GET /v1/balance_transactions"));
  expect(abruf?.pfad).toContain("expand%5B%5D=data.source");
  expect(abruf?.schluessel).toBe(`Bearer ${SCHLUESSEL}`);
  await mitDatenbank(async (sql) => {
    const [zeile] =
      await sql`select provider, name, account_id, key_hint, position('e2eBeispiel' in encode(ciphertext, 'escape')) as klartext from psp_connections`;
    expect(zeile).toEqual({ provider: "stripe", name: "Shop DE", account_id: KONTO, key_hint: "4711", klartext: 0 });
    const umsaetze = await sql`select bank_reference, amount, counterparty_name from bank_transactions order by bank_reference`;
    expect(umsaetze.map((u) => [u.bank_reference, Number(u.amount)])).toEqual([
      ["txn_e2eAuszahlung", -5000],
      ["txn_e2eZahlung", 11900],
      ["txn_e2eZahlung-gebuehr", -400],
    ]);
    expect(umsaetze.find((u) => u.bank_reference === "txn_e2eZahlung")?.counterparty_name).toBe("Studio Süd");
    expect(await sql`select purpose from bank_transactions where bank_reference = 'txn_e2eZahlung'`).toEqual([{ purpose: "RE-2026-0117 1042" }]);
  });

  // „Zum Konto“: die Bankseite mit der Karte des neuen Kontos gewählt; Weg und Stand stehen im Seitenkopf, ohne Karte
  // der Verbindung dazwischen (#1951). Ohne Anfangsbestand steht dort auch, seit wann der Saldo zählt (#2503)
  await ergebnis.getByRole("link", { name: "Zum Konto" }).click();
  const karte = page.getByRole("navigation", { name: "Konten" }).getByRole("link", { name: /^Shop DE/ });
  await expect(karte).toHaveAttribute("aria-current", "page");
  const kopf = page.locator(".page-head");
  await expect(kopf).toContainText(/Summe seit \d\d\.\d\d\..* · Stripe · heute/);
  await expect(kopf.getByRole("button", { name: "Jetzt abrufen" })).toBeEnabled();
  await expect(page.getByText(`Stripe: verbunden mit ${KONTO}`)).toHaveCount(0);
  await expect(page.getByText("Studio Süd").first()).toBeVisible();
});

test("Ein schon verbundenes Konto erkennt die Prüfung, mit dem Namen der Verbindung", async () => {
  await kontoVerbinden(page, "Zahlungsdienstleister hinzufügen");
  const dialog = page.getByRole("dialog", { name: "Zahlungsdienstleister hinzufügen" });
  const wahl = dialog.getByRole("combobox", { name: "Anbieter" });
  await wahl.fill("Stripe");
  await expect(dialog.getByRole("option", { name: "Stripe" })).toHaveAccessibleDescription(
    "Abruf mit API-Schlüssel oder Saldenverlauf (CSV) als Datei · verbunden: „Shop DE“",
  );
  await wahl.press("Enter");
  // Der erste Schritt fragt nach dem Weg; vorgewählt ist der Abruf über die API (#2008)
  await page.getByRole("form", { name: "Weg" }).getByRole("button", { name: "Weiter" }).click();
  await zugang().getByLabel("API-Schlüssel").fill(SCHLUESSEL);
  await zugang().getByRole("button", { name: "Zugang prüfen" }).click();
  await expect(geprueft()).toContainText("Schon verbunden");
  await expect(geprueft()).toContainText("Dieses Stripe-Konto ist schon als „Shop DE“ verbunden.");
  await expect(zugang().getByRole("button", { name: "Weiter" })).toHaveCount(0);
  await geprueft().getByRole("link", { name: "Zur Verbindung" }).click();
  await expect(page.getByRole("navigation", { name: "Konten" }).getByRole("link", { name: /^Shop DE/ })).toHaveAttribute("aria-current", "page");
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from psp_connections`)).toEqual([{ n: 1 }]);
});

test("Jetzt abrufen im Seitenkopf legt nichts doppelt an (#1951)", async () => {
  const abrufen = page.locator(".page-head").getByRole("button", { name: "Jetzt abrufen" });
  await abrufen.click();
  await expect(abrufBereich().getByText("Shop DE: Abruf durchgelaufen.")).toBeVisible();
  await page.getByRole("button", { name: "Aktionen für Shop DE" }).click();
  const menue = page.getByRole("menu", { name: "Aktionen für Shop DE" });
  await expect(menue.getByRole("menuitem")).toHaveText(["Name und Zweck …", "Verbindung bearbeiten", "Alle Verbindungen"]);
  // Das Menü liegt über den Kacheln: auch sein letzter Punkt ist erreichbar
  const letzter = menue.getByRole("menuitem", { name: "Alle Verbindungen" });
  await expect(letzter).toBeInViewport({ ratio: 1 });
  expect(
    await letzter.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("[role=menuitem]") === el;
    }),
  ).toBe(true);
  expect(await axeVerstoesse(page), "Menü des Kontos").toEqual([]);
  await page.keyboard.press("Escape");
  await abrufen.click();
  await expect(abrufBereich().getByText("Shop DE: Abruf durchgelaufen.")).toBeVisible();
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from bank_transactions`)).toEqual([{ n: 3 }]);
});

test("Ein fehlgeschlagener Abruf: Hinweis unter der Leiste mit „Zugang ändern“, auf der Seite Verbindungen oben mit Status (#1951)", async () => {
  await mitDatenbank((sql) => sql`update psp_connections set last_error = 'Stripe lehnt den Schlüssel ab.'`);
  await gehe(page, "/bank");
  await page
    .getByRole("navigation", { name: "Konten" })
    .getByRole("link", { name: /^Shop DE/ })
    .click();
  const hinweis = page.locator(".konto-hinweis");
  await expect(hinweis).toHaveText(/Shop DE: Der letzte Abruf ist fehlgeschlagen: Stripe lehnt den Schlüssel ab\./);
  // Der Knopf steht rechts neben dem Text (DESIGN.md, Hinweis mit Aktion)
  const text = await hinweis.locator("span").first().boundingBox();
  const knopf = await hinweis.getByRole("button", { name: "Zugang ändern" }).boundingBox();
  expect(knopf && text && knopf.x > text.x + text.width - 1).toBe(true);
  await hinweis.getByRole("button", { name: "Zugang ändern" }).click();
  const dialog = page.getByRole("dialog", { name: "Shop DE bearbeiten" });
  await expect(dialog).toContainText(`Stripe: verbunden mit ${KONTO} (Schlüssel …4711).`);
  await expect(dialog.getByLabel("API-Schlüssel (leer lassen zum Behalten)")).toHaveValue("");
  // Stand, Felder und Knöpfe stehen mit dem Innenabstand des Dialogs, nicht an seinem Rand
  const [rahmen, stand, feld] = await Promise.all([
    dialog.boundingBox(),
    dialog.getByText(/^Stripe: verbunden mit/).boundingBox(),
    dialog.getByLabel("Name", { exact: true }).boundingBox(),
  ]);
  expect(stand!.x - rahmen!.x).toBeGreaterThanOrEqual(16);
  expect(feld!.x - rahmen!.x).toBeGreaterThanOrEqual(16);
  await dialog.getByRole("button", { name: "Abbrechen" }).click();

  await gehe(page, "/einstellungen?bereich=bank");
  await expect(page.getByRole("heading", { name: "Verbindungen", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 }).filter({ hasText: /^(Banken|Zahlungsdienstleister)$/ })).toHaveText(["Zahlungsdienstleister"]);
  await expect(zeile().getByText("Fehlgeschlagen", { exact: true })).toBeVisible();
  // Knöpfe am Ende der Zeile, `⋯` zuletzt (DESIGN.md, Tabellen)
  await expect(zeile().getByRole("cell").last().getByRole("button")).toHaveText(["Zugang ändern", "", ""]);
  await expect(zeile().getByRole("cell").last().getByRole("button").last()).toHaveAccessibleName("Weitere Aktionen für Shop DE");
  expect(await axeVerstoesse(page), "Seite Verbindungen").toEqual([]);
  await mitDatenbank((sql) => sql`update psp_connections set last_error = null`);
});

test("Verbindungen: Jetzt abrufen an der Zeile, Bearbeiten im Dialog zeigt den Schlüssel nicht und meldet fehlende Rechte für neue Metadaten", async () => {
  await gehe(page, "/einstellungen?bereich=bank");
  await expect(zeile().locator(".verbindung-kennung")).toHaveText(`Stripe · API · ${KONTO}`);
  await zeile().getByRole("button", { name: "Shop DE jetzt abrufen" }).click();
  await expect(abrufBereich().getByText("Shop DE: Abruf durchgelaufen.")).toBeVisible();
  await expect(zeile().getByText("Aktiv", { exact: true })).toBeVisible();
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from bank_transactions`)).toEqual([{ n: 3 }]);
  await zeile().getByRole("button", { name: "Weitere Aktionen für Shop DE" }).click();
  await page.getByRole("menuitem", { name: "Bearbeiten …" }).click();
  const dialog = page.getByRole("dialog", { name: "Shop DE bearbeiten" });
  await expect(dialog.getByLabel("API-Schlüssel (leer lassen zum Behalten)")).toHaveValue("");
  // Das Feld zeigt die gespeicherten Schlüssel: bereinigt, ohne Doppelte
  await expect(dialog.getByLabel("Metadaten im Verwendungszweck")).toHaveValue("invoice_number, invoice_id");
  // Andere Schlüssel ohne neuen Zugang: Stripe prüft mit dem gespeicherten, die Meldung nennt das fehlende Recht (#1915)
  await dialog.getByLabel("Metadaten im Verwendungszweck").fill("invoice_id");
  anfragen.length = 0;
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(abrufBereich().getByRole("status")).toContainText("Verbindung gespeichert. Der Schlüssel darf Zahlungen nicht lesen");
  expect(anfragen.map((a) => a.pfad)).toEqual(["GET /v1/account", "GET /v1/charges?limit=1"]);
});

test("Abrufprotokoll: jeder Lauf steht aufklappbar unter der Tabelle (#2874)", async () => {
  await gehe(page, "/einstellungen?bereich=bank");
  const abschnitt = page.locator("details", { has: page.getByRole("heading", { name: "Abrufprotokoll" }) });
  // Nur die Kopfzeile des Abschnitts; die Zeilen der Läufe sind Knöpfe mit aria-expanded
  if ((await abschnitt.getAttribute("open")) === null) await abschnitt.locator("summary").click();
  expect(await axeVerstoesse(page), "Abrufprotokoll, Zeilen zugeklappt").toEqual([]);
  // Der erste Abruf in der Einrichtung legt 3 Umsätze an; die späteren Läufe finden nichts Neues
  const lauf = abschnitt.locator(".abrufprotokoll-zeile").filter({ hasText: "3 neue Transaktionen" }).first();
  await expect(lauf).toContainText("Stripe");
  await expect(lauf).toContainText("Von Hand");
  await expect(lauf).toContainText("OK");
  const knopf = lauf.getByRole("button");
  // Zugeklappt ist der Bezug versteckt; erst der Klick klappt ihn auf (nicht nur Text im Dokument, den fände auch toContainText)
  await expect(knopf).toHaveAttribute("aria-expanded", "false");
  await expect(lauf.getByRole("link", { name: "Umsätze ansehen" })).toHaveCount(0);
  await knopf.click();
  await expect(knopf).toHaveAttribute("aria-expanded", "true");
  await expect(lauf.getByRole("link", { name: "Umsätze ansehen" })).toBeVisible();
  expect(await axeVerstoesse(page), "Abrufprotokoll geöffnet").toEqual([]);
});

test("Verbindung entfernen löscht den Schlüssel, die Umsätze bleiben", async () => {
  await zeile().getByRole("button", { name: "Weitere Aktionen für Shop DE" }).click();
  await page.getByRole("menuitem", { name: "Verbindung entfernen" }).click();
  const dialog = page.getByRole("dialog", { name: "Verbindung Shop DE entfernen?" });
  await dialog.getByRole("button", { name: "Entfernen" }).click();
  await expect(abrufBereich().getByText("Verbindung entfernt. Übernommene Umsätze bleiben im Konto stehen.")).toBeVisible();
  // Das Konto bleibt, ohne Verbindung und ohne Abruf
  await expect(zeile().getByRole("button", { name: "Shop DE jetzt abrufen" })).toHaveCount(0);
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from psp_connections`)).toEqual([{ n: 0 }]);
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from bank_transactions`)).toEqual([{ n: 3 }]);
  // Die Verbindung bleibt als Konto direkt unter Einstellungen › Bank erreichbar, ohne alten Verweis
  await gehe(page, "/einstellungen?bereich=bank");
  await expect(page.getByRole("heading", { name: "Verbindungen", exact: true })).toBeVisible();
  await expect(zeile().getByRole("button", { name: "Shop DE", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Zahlungsdienstleister und Stores", exact: true })).toHaveCount(0);
});

// Zahlungsdienstleister mit Exportdatei oder nur als Konto, über dieselbe Einrichtung (#2008)

const settlement = () => readFileSync(new URL("../../../packages/import/test-fixtures/amazon-settlement.txt", import.meta.url));

test("Amazon mit Datei: Konto mit Marktplatz, Anleitung, Import, Ergebnis und zum Konto", async () => {
  await gehe(page, "/bank");
  await kontoVerbinden(page, "Zahlungsdienstleister hinzufügen");
  const dialog = page.getByRole("dialog", { name: "Zahlungsdienstleister hinzufügen" });
  const wahl = dialog.getByRole("combobox", { name: "Anbieter" });
  await wahl.fill("Amazon");
  await wahl.press("Enter");
  await page.waitForURL(/\/bank\/verbinden\/amazon$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Amazon verbinden");
  // Amazon fragt nach dem Weg (#1947): „Mit Exportdatei“ ist vorgewählt, darunter Konto, Datei und Ergebnis
  const schritte = page.getByRole("list", { name: "Schritte" }).getByRole("listitem");
  await expect(schritte).toHaveText(["1 · Weg", "2 · Konto", "3 · Datei", "4 · Ergebnis"]);
  const weg = page.getByRole("form", { name: "Weg" });
  await expect(weg.getByRole("radio", { name: "Mit Exportdatei" })).toBeChecked();
  await weg.getByRole("button", { name: "Weiter" }).click();
  const konto = page.getByRole("form", { name: "Konto" });
  // Ohne Marktplatz geht es nicht weiter
  await konto.getByRole("button", { name: "Weiter" }).click();
  await expect(konto.getByRole("alert")).toHaveText("Wähle den Marktplatz.");
  await konto.getByLabel("Marktplatz").selectOption("Amazon.de");
  await expect(konto.getByLabel("Name", { exact: true })).toHaveValue("Amazon.de");
  expect(await axeVerstoesse(page), "Einrichtung mit Datei, Schritt Konto").toEqual([]);
  await konto.getByRole("button", { name: "Weiter" }).click();

  const datei = page.getByRole("region", { name: "Settlement Report (Flatfile V2) importieren" });
  await expect(datei.getByRole("listitem").first()).toContainText("Berichte › Zahlungen");
  await expect(datei.getByRole("link", { name: "Amazon Seller Central" })).toHaveAttribute("href", "https://sellercentral.amazon.de");
  expect(await axeVerstoesse(page), "Einrichtung mit Datei, Schritt Datei").toEqual([]);
  // Das Konto entsteht erst mit der Datei
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from bank_accounts where provider = 'amazon'`)).toEqual([{ n: 0 }]);
  await datei
    .getByLabel("Settlement Report (Flatfile V2) für Amazon.de")
    .setInputFiles([{ name: "settlement.txt", mimeType: "text/plain", buffer: settlement() }]);

  const ergebnis = page.getByRole("region", { name: "Ergebnis" });
  await expect(ergebnis.getByText("Konto „Amazon.de“ angelegt.")).toBeVisible({ timeout: 30_000 });
  await expect(ergebnis.getByText(/settlement\.txt: \d+ neue Umsätze für Amazon\.de/)).toBeVisible();
  await expect(schritte.nth(3)).toHaveAttribute("aria-current", "step");
  expect(await axeVerstoesse(page), "Einrichtung mit Datei, Ergebnis").toEqual([]);
  await ergebnis.getByRole("link", { name: "Zum Konto" }).click();
  await expect(page.getByRole("navigation", { name: "Konten" }).getByRole("link", { name: /^Amazon\.de/ })).toHaveAttribute("aria-current", "page");
});

test("Datei importieren in der Bank-Übersicht: Format vom Konto, Anleitung eingeklappt, nichts doppelt", async () => {
  await gehe(page, "/einstellungen?bereich=bank");
  // Unterzeile je Weg gleich gebaut: Anbieter · Weg · Kennung
  await expect(zeile("Amazon.de").locator(".verbindung-kennung")).toHaveText("Amazon · Datei");
  await gehe(page, "/bank");
  await page
    .getByRole("navigation", { name: "Konten" })
    .getByRole("link", { name: /^Amazon\.de/ })
    .click();
  await page.locator(".page-head").getByRole("button", { name: "Datei importieren", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Datei importieren: Amazon.de" });
  await expect(dialog).toContainText("Settlement Report (Flatfile V2)");
  await expect(dialog.getByRole("link", { name: "Amazon Seller Central" })).toBeHidden();
  await dialog.getByText("So bekommst du die Datei").click();
  await expect(dialog.getByRole("link", { name: "Amazon Seller Central" })).toBeVisible();
  expect(await axeVerstoesse(page), "Dialog Datei importieren").toEqual([]);
  await dialog
    .getByLabel("Settlement Report (Flatfile V2) für Amazon.de")
    .setInputFiles([{ name: "settlement.txt", mimeType: "text/plain", buffer: settlement() }]);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/settlement\.txt: 0 neue Umsätze für Amazon\.de, \d+ schon vorhanden/)).toBeVisible({ timeout: 30_000 });
  // Shop DE hat keine Verbindung mehr, ist aber an die Quelle des früheren Abrufs gebunden (#306): keine Datei hinein (#1988)
  await gehe(page, "/einstellungen?bereich=bank");
  await expect(zeile().getByRole("button", { name: "Datei für Shop DE importieren" })).toHaveCount(0);
  await zeile().getByRole("button", { name: "Weitere Aktionen für Shop DE" }).click();
  await expect(page.getByRole("menuitem", { name: "Name und Zweck …" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Datei importieren …" })).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("SumUp: nur das Konto, mit Hinweis; Google Play legt das Konto an und führt zu seinem Abschnitt", async () => {
  await gehe(page, "/bank");
  await kontoVerbinden(page, "Zahlungsdienstleister hinzufügen");
  let dialog = page.getByRole("dialog", { name: "Zahlungsdienstleister hinzufügen" });
  let wahl = dialog.getByRole("combobox", { name: "Anbieter" });
  await wahl.fill("SumUp");
  await wahl.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("SumUp hinzufügen");
  await expect(page.getByRole("list", { name: "Schritte" }).getByRole("listitem")).toHaveText(["1 · Konto"]);
  const konto = page.getByRole("form", { name: "Konto" });
  await expect(konto).toContainText("Für SumUp liest Haben keine Datei und ruft nichts ab.");
  await konto.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page.getByRole("navigation", { name: "Konten" }).getByRole("link", { name: /^SumUp/ })).toHaveAttribute("aria-current", "page");

  await kontoVerbinden(page, "Zahlungsdienstleister hinzufügen");
  dialog = page.getByRole("dialog", { name: "Zahlungsdienstleister hinzufügen" });
  wahl = dialog.getByRole("combobox", { name: "Anbieter" });
  await wahl.fill("Google Play");
  await wahl.press("Enter");
  // Der Store-Abruf schreibt in ein Konto: erst das Konto, dann der Zugang unter Verbindungen
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Google Play verbinden");
  const store = page.getByRole("form", { name: "Konto" });
  await expect(store).toContainText("über den Zugang unter Einstellungen › Bank");
  await store.getByRole("button", { name: "Konto anlegen" }).click();
  await page.waitForURL(/\/einstellungen\?bereich=bank#stores$/);
  expect(await mitDatenbank((sql) => sql`select name from bank_accounts where provider = 'googleplay'`)).toEqual([{ name: "Google Play" }]);
  await expect(page.locator("details").filter({ hasText: "Google Play und App Store" })).toHaveAttribute("open", "");
});

test("Konto ohne Abruf anlegen: nur Bankkonten, der Link führt zu den Zahlungsdienstleistern", async () => {
  await gehe(page, "/bank");
  await kontoVerbinden(page, "Konto ohne Abruf anlegen");
  const form = page.getByRole("form", { name: "Konto hinzufügen" });
  await expect(form.getByLabel("Art")).toHaveCount(0);
  await expect(form.getByLabel("IBAN")).toBeVisible();
  // Eine IBAN mit falscher Prüfziffer meldet der Dialog am Feld — nicht erst der Server hinter dem offenen Dialog,
  // wo die Meldung niemand sieht (DESIGN.md, Gesperrte Knöpfe: Ein Druck prüft die Angaben)
  await form.getByLabel("Name", { exact: true }).fill("Probebank");
  await form.getByLabel("IBAN", { exact: true }).fill("DE00370400440532013000");
  await expect(form.getByLabel("IBAN", { exact: true })).toHaveValue("DE00 3704 0044 0532 0130 00");
  await form.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(form.getByText("Die IBAN stimmt nicht (Prüfziffer oder Länge).")).toBeVisible();
  await expect(form.getByLabel("IBAN", { exact: true })).toBeFocused();
  await form.getByRole("button", { name: "Zahlungsdienstleister hinzufügen" }).click();
  await expect(page.getByRole("dialog", { name: "Zahlungsdienstleister hinzufügen" })).toBeVisible();
  await expect(form).toHaveCount(0);
});
