import { createServer, type Server } from "node:http";
import { expect, type Page, test } from "@playwright/test";
import type postgres from "postgres";
import { testClient } from "../src/server/test-db-client.ts";
import { AMAZON_PORT, databaseUrlFuer } from "./durchlaeufe.ts";
import { durchlaufSeite, einrichten } from "./einrichtung.ts";
import { abgearbeitet, aufgeklappt, gehe, warteAufHydrierung } from "./warten.ts";

/**
 * Amazon Datenabruf (#1947) in eigener, leerer Datenbank (Projekt „amazon-abruf“): Zugang unter Verbindungen prüfen und
 * speichern, Abruf im Abschnitt, an der Zeile unter Verbindungen und an der Karte auf der Bank, Dateiimport mit und ohne
 * Zugang, Unterzeile je Weg, Dubletten, Zugang entfernen. Die nachgebaute SP-API kennt nur das Refresh-Token unten; ihre
 * Berichte legt der Test selbst an. Werte erfunden.
 */

test.describe.configure({ mode: "serial" });

const CLIENT_ID = "amzn1.application-oa2-client.e2eAB12";
const SECRET = "e2e-amazon-geheimnis";
const TOKEN = "Atzr|e2e-refresh-token";

let page: Page;
let pageErrors: string[] = [];
let amazon: Server;
/** Hält die Report-Dateien zurück, bis der Test sie freigibt, damit Fortschritt und gesperrter Knopf sichtbar sind */
let tor: Promise<void> = Promise.resolve();
let freigeben: (() => void) | null = null;
/** Verweigert die Liste der Reports wie Amazon ohne Rolle (403), erst nach dem Tor, damit der Lauf sichtbar läuft (#2209) */
let listeVerweigern = false;
/** Wie oft die Attrappe eine Report-Datei oder eine verweigerte Liste beantwortet hat: zeigt, dass ein Lauf am Ende ist */
let beantwortet = 0;

const HEADER =
  "settlement-id\tsettlement-start-date\tsettlement-end-date\tdeposit-date\ttotal-amount\tcurrency\ttransaction-type\torder-id\tmerchant-order-id\tadjustment-id\tshipment-id\tmarketplace-name\tamount-type\tamount-description\tamount\tfulfillment-id\tposted-date\tposted-date-time\torder-item-code\tmerchant-order-item-id\tmerchant-adjustment-item-id\tsku\tquantity-purchased\tpromotion-id";
const zeile = (settlementId: string, werte: Record<number, string>) => {
  const c: string[] = Array(24).fill("");
  c[0] = settlementId;
  for (const [i, v] of Object.entries(werte)) c[Number(i)] = v;
  return c.join("\t");
};
/** Kleiner Settlement Report: eine Bestellung, Erlös 119,00, Gebühr 14,27, Auszahlung 104,73 */
const bericht = (settlementId: string, order: string, marketplace = "Amazon.de") =>
  [
    HEADER,
    zeile(settlementId, { 1: "01.11.2026 21:09:34 UTC", 2: "15.11.2026 21:09:34 UTC", 3: "17.11.2026 21:09:34 UTC", 4: "104,73", 5: "EUR" }),
    zeile(settlementId, { 6: "Order", 7: order, 8: order, 11: marketplace, 12: "ItemPrice", 13: "Principal", 14: "119,00", 16: "03.11.2026" }),
    zeile(settlementId, { 6: "Order", 7: order, 8: order, 11: marketplace, 12: "ItemFees", 13: "Commission", 14: "-14,27", 16: "03.11.2026" }),
  ].join("\n");
const REPORT = bericht("10000000077", "302-1");

/** Die Berichte, die die Attrappe ausliefert; ein Test legt vor einem Abruf einen neuen an */
const berichte: { reportId: string; text: string }[] = [{ reportId: "R-E2E", text: REPORT }];

async function amazonAttrappe(): Promise<Server> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const json = (status: number, value: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(value));
      };
      if (url.pathname === "/auth/o2/token") {
        if (new URLSearchParams(body).get("refresh_token") !== TOKEN)
          return json(400, { error: "invalid_grant", error_description: "The request has an invalid grant parameter" });
        return json(200, { access_token: "Atza|e2e", expires_in: 3600 });
      }
      if (request.headers["x-amz-access-token"] !== "Atza|e2e" && url.pathname.startsWith("/reports/"))
        return json(403, { errors: [{ code: "Unauthorized" }] });
      if (url.pathname === "/reports/2021-06-30/reports") {
        if (listeVerweigern) {
          void tor.then(() => {
            json(403, { errors: [{ code: "Unauthorized", message: "Access to requested resource is denied." }] });
            beantwortet++;
          });
          return;
        }
        return json(200, {
          reports: berichte.map((b, i) => ({
            reportId: b.reportId,
            reportDocumentId: `DOC-${b.reportId}`,
            createdTime: `2026-11-${String(10 + i).padStart(2, "0")}T21:00:00+00:00`,
            processingStatus: "DONE",
          })),
        });
      }
      const dokument = /^\/reports\/2021-06-30\/documents\/DOC-(.+)$/.exec(url.pathname);
      if (dokument) return json(200, { url: `http://127.0.0.1:${AMAZON_PORT}/s3/${dokument[1]}` });
      const datei = /^\/s3\/(.+)$/.exec(url.pathname);
      if (datei) {
        const b = berichte.find((x) => x.reportId === datei[1]);
        void tor.then(() => {
          response.writeHead(b ? 200 : 404, { "content-type": "text/plain; charset=UTF-8" });
          response.end(b?.text ?? "");
          beantwortet++;
        });
        return;
      }
      json(404, {});
    });
  });
  await new Promise<void>((resolve) => server.listen(AMAZON_PORT, "127.0.0.1", resolve));
  return server;
}

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
  amazon = await amazonAttrappe();
});

test.afterAll(async () => {
  await page.context().close();
  await new Promise((resolve) => amazon?.close(resolve));
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

/** Der eingeklappte Abschnitt „Amazon-Abrechnungen“ in Stores und Marktplätze (EinklappAbschnitt, id „amazon“) */
const karte = () => page.locator('section[aria-labelledby="amazon"]');
/** Knopf im Abschnitt; heißt während des Laufs „Amazon Datenabruf läuft …“ */
const knopf = () => karte().getByRole("button", { name: /^Amazon Datenabruf( läuft …)?$/ });
/** Zeile eines Kontos unter Verbindungen */
const reihe = (name: string) => page.getByRole("row").filter({ hasText: name });
/** Bereich „Automatischer Abruf“ oben auf Verbindungen und Bank: dort steht der Fortschritt */
const abrufbereich = () => page.getByRole("region", { name: "Automatischer Abruf" });
/** Klappt den Abschnitt auf; nach dem Speichern bleibt er offen, weil ihn die Seite hält */
async function karteOeffnen() {
  const details = karte().locator("details");
  if (!(await details.evaluate((element: HTMLDetailsElement) => element.open))) await karte().locator("summary").click();
  await aufgeklappt(details);
}
/** Import am Amazon-Konto in der Bank-Übersicht: Dialog mit Anleitung, Datei wählen */
async function dateiAnDerZeile(name: string, dateiname: string, inhalt: string) {
  await gehe(page, "/bank");
  await page.getByRole("navigation", { name: "Konten" }).getByRole("link").filter({ hasText: name }).click();
  // Mit Zugang ist der Datenabruf der Knopf im Seitenkopf, die Datei steht dann im Menü daneben
  const kopf = page.locator(".page-head");
  await expect(kopf.getByRole("button", { name: `Aktionen für ${name}` })).toBeVisible();
  const knopf = kopf.getByRole("button", { name: "Datei importieren", exact: true });
  if (await knopf.isVisible()) await knopf.click();
  else {
    await kopf.getByRole("button", { name: `Aktionen für ${name}` }).click();
    await page.getByRole("menuitem", { name: "Datei importieren", exact: true }).click();
  }
  const dialog = page.getByRole("dialog", { name: `Datei importieren: ${name}` });
  await expect(dialog).toContainText("Settlement Report (Flatfile V2)");
  await dialog
    .getByLabel(`Settlement Report (Flatfile V2) für ${name}`)
    .setInputFiles({ name: dateiname, mimeType: "text/plain", buffer: Buffer.from(inhalt, "utf8") });
}

async function mitDatenbank<T>(arbeit: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = testClient(databaseUrlFuer("amazon-abruf"), { max: 1, onnotice: () => {} });
  try {
    return await arbeit(sql);
  } finally {
    await sql.end();
  }
}

test("Einrichtung", async () => {
  await einrichten(page);
});

test("Ohne Zugang: Unterzeile „Amazon · Datei“, kein Menüpunkt für den SP-API-Abruf", async () => {
  await mitDatenbank(
    (sql) =>
      sql`insert into bank_accounts (name, purpose, provider, ledger_index, marketplace) values ('Amazon.de', 'zahlungsdienstleister', 'amazon', 1, 'Amazon.de')`,
  );
  await gehe(page, "/einstellungen?bereich=bank");
  await expect(reihe("Amazon.de").locator(".verbindung-kennung")).toHaveText("Amazon · Datei");
  await expect(reihe("Amazon.de").getByRole("button", { name: /importieren/ })).toHaveCount(0);
  await reihe("Amazon.de").getByRole("button", { name: "Weitere Aktionen für Amazon.de" }).click();
  await expect(page.getByRole("menuitem", { name: "Datei importieren …" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: /Amazon Datenabruf/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("Falsches Refresh-Token: Amazon lehnt ab, nichts wird gespeichert", async () => {
  await gehe(page, "/einstellungen?bereich=bank");
  await expect(karte()).toHaveCount(0);
  await gehe(page, "/einstellungen?bereich=bank#amazon");
  await expect(karte()).toContainText("nicht verbunden");
  await karteOeffnen();
  await karte().getByLabel("Client-ID", { exact: true }).fill(CLIENT_ID);
  await karte().getByLabel("Client-Secret", { exact: true }).fill(SECRET);
  await karte().getByLabel("Refresh-Token", { exact: true }).fill("Atzr|falsch");
  await karte().getByRole("button", { name: "Speichern" }).click();
  const meldung = karte().getByText(/Amazon nimmt den Zugang nicht an/);
  await expect(meldung).toBeVisible();
  await expect(meldung).not.toContainText(SECRET);
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from amazon_sp_connections`)).toEqual([{ n: 0 }]);
});

test("Zugang speichern: geprüft, verschlüsselt, nur die letzten Zeichen sichtbar, Unterzeile „Amazon · API“", async () => {
  await karteOeffnen();
  await karte().getByLabel("Client-ID", { exact: true }).fill(CLIENT_ID);
  await karte().getByLabel("Client-Secret", { exact: true }).fill(SECRET);
  await karte().getByLabel("Refresh-Token", { exact: true }).fill(TOKEN);
  await karte().getByRole("button", { name: "Speichern" }).click();
  await expect(karte().getByText("Zugang geprüft und gespeichert.")).toBeVisible();
  await expect(karte()).toContainText("verbunden (Client-ID …AB12)");
  const [zeile_] = await mitDatenbank((sql) => sql`select position(${SECRET} in encode(ciphertext, 'escape')) as secret from amazon_sp_connections`);
  expect(zeile_).toEqual({ secret: 0 });
  await gehe(page, "/einstellungen?bereich=bank");
  await expect(reihe("Amazon.de").locator(".verbindung-kennung")).toHaveText("Amazon · API");
});

test("Ohne Amazon-Konto kein Knopf; mit Konto holt der Abruf die Abrechnung, gesperrt solange er läuft", async () => {
  await mitDatenbank((sql) => sql`delete from bank_accounts where provider = 'amazon'`);
  await gehe(page, "/einstellungen?bereich=bank");
  await karteOeffnen();
  await expect(page.getByText(/Lege je Marktplatz ein Amazon-Konto an/)).toBeVisible();
  await expect(knopf()).toHaveCount(0);
  await mitDatenbank(
    (sql) =>
      sql`insert into bank_accounts (name, purpose, provider, ledger_index, marketplace) values ('Amazon.de', 'zahlungsdienstleister', 'amazon', 1, 'Amazon.de')`,
  );
  await gehe(page, "/einstellungen?bereich=bank");
  await karteOeffnen();
  tor = new Promise<void>((resolve) => (freigeben = resolve));
  try {
    await knopf().click();
    await expect(karte().getByRole("button", { name: "Amazon Datenabruf läuft …" })).toBeDisabled();
    await expect(karte().getByRole("button", { name: "Abbrechen" })).toBeVisible();
    await expect(karte().getByText(/Report 1 von 1/)).toBeVisible();
    // Erst nach dem Laden aufklappen: ein Klick vor der Hydrierung klappt den Abschnitt auf, die Hydrierung wieder zu
    await page.reload();
    await warteAufHydrierung(page);
    // Nach dem Neuladen ist der Abschnitt zu und unbekannt, wo gestartet wurde: Fortschritt, Abbrechen und Meldungen oben (#2042)
    await expect(abrufbereich().getByText(/Report 1 von 1/)).toBeVisible();
    await expect(abrufbereich().getByRole("button", { name: "Abbrechen" })).toBeVisible();
    await karteOeffnen();
    await expect(karte().getByRole("button", { name: "Amazon Datenabruf läuft …" })).toBeDisabled();
    await expect(page.getByText(/Report 1 von 1/)).toHaveCount(1);
    freigeben?.();
    const meldung = abrufbereich().getByText("Amazon.de: 1 Abrechnung, 3 neue Umsätze");
    await expect(meldung).toBeVisible();
    // Ein Abruf, eine Anzeige: die Meldung steht genau einmal auf der Seite (#2042)
    await expect(page.getByText("Amazon.de: 1 Abrechnung, 3 neue Umsätze")).toHaveCount(1);
    await abrufbereich().getByRole("button", { name: "Meldungen schließen" }).click();
    await expect(meldung).toHaveCount(0);
  } finally {
    freigeben?.();
  }
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from bank_transactions`)).toEqual([{ n: 3 }]);

  await knopf().click();
  await expect(karte().getByText("Keine neuen Abrechnungen bei Amazon (1 schon abgerufen).")).toBeVisible();
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from bank_transactions`)).toEqual([{ n: 3 }]);
});

test("Dateiimport in der Bank-Übersicht mit Zugang: landet im Konto, eine abgerufene Abrechnung kommt nicht doppelt", async () => {
  await gehe(page, "/einstellungen?bereich=bank");
  // Neue Abrechnung per Datei in das Amazon-Konto ihres Marktplatzes, die Ausnahme in `gebunden` macht das möglich
  await dateiAnDerZeile("Amazon.de", "settlement-88.txt", bericht("10000000088", "302-2"));
  await expect(abrufbereich().getByText(/settlement-88\.txt: 3 neue Umsätze für Amazon\.de/)).toBeVisible();
  // Dieselbe Abrechnung noch einmal: keine Dubletten
  await dateiAnDerZeile("Amazon.de", "settlement-88.txt", bericht("10000000088", "302-2"));
  await expect(abrufbereich().getByText(/settlement-88\.txt: 0 neue Umsätze für Amazon\.de, 3 schon vorhanden/)).toBeVisible();
  // Die schon abgerufene Abrechnung aus dem Test davor: ebenfalls 0 neue Umsätze
  await dateiAnDerZeile("Amazon.de", "settlement-77.txt", REPORT);
  await expect(abrufbereich().getByText(/settlement-77\.txt: 0 neue Umsätze für Amazon\.de, 3 schon vorhanden/)).toBeVisible();
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from bank_transactions`)).toEqual([{ n: 6 }]);
});

test("Abruf über die Zeile unter Verbindungen: Menüpunkt gesperrt, Fortschritt im Bereich „Automatischer Abruf“", async () => {
  berichte.push({ reportId: "R-ZEILE", text: bericht("10000000099", "302-3") });
  await gehe(page, "/einstellungen?bereich=bank");
  tor = new Promise<void>((resolve) => (freigeben = resolve));
  try {
    await reihe("Amazon.de").getByRole("button", { name: "Weitere Aktionen für Amazon.de" }).click();
    await page.getByRole("menuitem", { name: "Amazon Datenabruf" }).click();
    // Der Punkt nennt den laufenden Abruf und ist gesperrt
    await reihe("Amazon.de").getByRole("button", { name: "Weitere Aktionen für Amazon.de" }).click();
    const punkt = page.getByRole("menuitem", { name: "Amazon Datenabruf läuft …" });
    await expect(punkt).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(abrufbereich().getByText(/Report 1 von 1/)).toBeVisible();
    freigeben?.();
    await expect(abrufbereich().getByText("Amazon.de: 1 Abrechnung, 3 neue Umsätze")).toBeVisible();
    await expect(page.getByText("Amazon.de: 1 Abrechnung, 3 neue Umsätze")).toHaveCount(1);
  } finally {
    freigeben?.();
  }
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from bank_transactions`)).toEqual([{ n: 9 }]);
});

test("Abruf über die Karte auf der Bankseite; an einer anderen Karte steht der Punkt nicht", async () => {
  await mitDatenbank(
    (sql) => sql`insert into bank_accounts (name, purpose, provider, ledger_index) values ('PayPal Test', 'zahlungsdienstleister', 'paypal', 3)`,
  );
  berichte.push({ reportId: "R-KARTE", text: bericht("10000000100", "302-4") });
  await gehe(page, "/bank");
  tor = new Promise<void>((resolve) => (freigeben = resolve));
  try {
    await page.locator(".page-head").getByRole("button", { name: "Amazon Datenabruf" }).click();
    await expect(abrufbereich().getByText(/Report 1 von 1/)).toBeVisible();
    // Am Start an der Karte fehlt der Abschnitt: Abbrechen steht neben der Statuszeile oben auf der Seite
    await expect(abrufbereich().getByRole("button", { name: "Abbrechen" })).toBeVisible();
    freigeben?.();
    await expect(abrufbereich().getByText("Amazon.de: 1 Abrechnung, 3 neue Umsätze")).toBeVisible();
  } finally {
    freigeben?.();
  }
  // Ein Anbieter ohne Amazon-Bezug bekommt den Punkt nicht
  await page.getByRole("navigation", { name: "Konten" }).getByRole("link").filter({ hasText: "PayPal Test" }).click();
  await expect(page.locator(".page-head").getByRole("button", { name: "Amazon Datenabruf" })).toHaveCount(0);
  await page.getByRole("button", { name: "Aktionen für PayPal Test" }).click();
  await expect(page.getByRole("menuitem", { name: /Amazon Datenabruf/ })).toHaveCount(0);
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from bank_transactions`)).toEqual([{ n: 12 }]);
});

test("Ein Dateiimport auf Bank ersetzt offene Amazon-Meldungen; das Nachfragen alle 5 s holt sie nicht zurück (#2209)", async () => {
  // Die Meldungen des Abrufs an der Karte hat niemand geschlossen: Bank zeigt sie beim Öffnen
  await gehe(page, "/bank");
  const amazonMeldung = page.getByText("Amazon.de: 1 Abrechnung, 3 neue Umsätze");
  await expect(amazonMeldung).toBeVisible();
  await page.getByLabel("Kontoauszugsdateien").setInputFiles({ name: "amazon-settlement.txt", mimeType: "text/plain", buffer: Buffer.from(REPORT, "utf8") });
  // Keine Nachfrage nach dem Konto: der Marktplatz der Datei wählt das Amazon-Konto (#1947)
  const importMeldung = page.getByText(/amazon-settlement\.txt: 0 neue Umsätze für Amazon\.de/);
  await expect(importMeldung).toBeVisible();
  await expect(page.getByLabel("Konto", { exact: true })).toHaveCount(0);
  // Die nächste Abfrage des Stands abwarten, dann sofort prüfen
  await page.waitForResponse(
    async (r) => new URL(r.url()).pathname.startsWith("/_serverFn/") && r.request().method() === "GET" && (await r.text()).includes("gestartet"),
    { timeout: 10_000 },
  );
  await abgearbeitet(page);
  await expect(importMeldung).toBeVisible();
  await expect(amazonMeldung).toHaveCount(0);
});

/**
 * Startet den Abruf an der Zeile unter Verbindungen, verlässt die Seite und lässt den Lauf auf einer Seite ohne Abruf
 * enden. `antworten`: so viele Antworten der Attrappe hinter dem Tor braucht der Lauf bis zum Ende (eine verweigerte
 * Liste fragt der Client nach neuer Anmeldung ein zweites Mal)
 */
async function abrufEndetOhneSeite(antworten = 1) {
  await gehe(page, "/einstellungen?bereich=bank");
  tor = new Promise<void>((resolve) => (freigeben = resolve));
  try {
    await reihe("Amazon.de").getByRole("button", { name: "Weitere Aktionen für Amazon.de" }).click();
    await page.getByRole("menuitem", { name: "Amazon Datenabruf" }).click();
    await expect(abrufbereich().getByRole("button", { name: "Abbrechen" })).toBeVisible();
    // Einstellungen fragen den Stand des Abrufs nicht ab: niemand sieht das Ende mit
    await gehe(page, "/einstellungen");
    const vorher = beantwortet;
    freigeben?.();
    await expect.poll(() => beantwortet).toBeGreaterThanOrEqual(vorher + antworten);
  } finally {
    freigeben?.();
  }
}

/** „Meldungen schließen“ und warten, bis der Server sie vergessen hat: Das Schließen dort wartet die Seite nicht ab */
async function schliessenAufServer() {
  const geschlossen = page.waitForResponse((r) => new URL(r.url()).pathname.startsWith("/_serverFn/") && r.request().method() === "POST", {
    timeout: 10_000,
  });
  await abrufbereich().getByRole("button", { name: "Meldungen schließen" }).click();
  await geschlossen;
}

test("Ein Abruf endet, während Verbindungen nicht offen ist: beim nächsten Öffnen stehen seine Meldungen oben, einmal (#2209)", async () => {
  berichte.push({ reportId: "R-WEG", text: bericht("10000000101", "302-5") });
  await abrufEndetOhneSeite();
  await expect.poll(() => mitDatenbank((sql) => sql`select count(*)::int as n from bank_transactions`)).toEqual([{ n: 15 }]);
  await gehe(page, "/einstellungen?bereich=bank");
  const text = "Amazon.de: 1 Abrechnung, 3 neue Umsätze";
  await expect(abrufbereich().getByText(text)).toBeVisible();
  await expect(page.getByText(text)).toHaveCount(1);
  // Jede Seite zeigt sie, bis jemand sie schließt; auf Bank stehen sie bei den Meldungen des Dateiimports
  await gehe(page, "/bank");
  await expect(abrufbereich().getByText(text)).toBeVisible();
  // Auf Bank geschlossen kommen die Meldungen nicht wieder, auch nicht auf Verbindungen oder nach dem Neuladen
  await schliessenAufServer();
  await expect(page.getByText(text)).toHaveCount(0);
  await page.reload();
  await warteAufHydrierung(page);
  await expect(page.getByText(text)).toHaveCount(0);
  await gehe(page, "/einstellungen?bereich=bank");
  await expect(page.getByText(text)).toHaveCount(0);
});

test("Ein Abruf, der mit Fehler endet, zeigt den Fehler auch nach dem Neuladen; ein neuer Start löst ihn ab (#2209)", async () => {
  listeVerweigern = true;
  try {
    await abrufEndetOhneSeite(2);
  } finally {
    listeVerweigern = false;
  }
  await gehe(page, "/einstellungen?bereich=bank");
  const fehler = abrufbereich().getByText(/Amazon verweigert den Zugriff auf die Settlement Reports/);
  await expect(fehler).toBeVisible();
  await page.reload();
  await warteAufHydrierung(page);
  await expect(fehler).toBeVisible();
  // Ein neuer Start ersetzt die alten Meldungen; danach kommen sie auch nach dem Neuladen nicht wieder
  await reihe("Amazon.de").getByRole("button", { name: "Weitere Aktionen für Amazon.de" }).click();
  await page.getByRole("menuitem", { name: "Amazon Datenabruf" }).click();
  await expect(abrufbereich().getByText(/Keine neuen Abrechnungen bei Amazon/)).toBeVisible();
  await expect(fehler).toHaveCount(0);
  await schliessenAufServer();
  await page.reload();
  await warteAufHydrierung(page);
  await expect(fehler).toHaveCount(0);
  await expect(page.getByText(/Keine neuen Abrechnungen bei Amazon/)).toHaveCount(0);
});

test("Zugang entfernen: Knopf und Menüpunkt verschwinden, Unterzeile „Amazon · Datei“, Umsätze bleiben", async () => {
  await gehe(page, "/einstellungen?bereich=bank");
  await karteOeffnen();
  await karte().getByRole("button", { name: "Zugang entfernen" }).click();
  await page.getByRole("dialog", { name: "Amazon-Zugang entfernen?" }).getByRole("button", { name: "Entfernen" }).click();
  await expect(karte()).toHaveCount(0);
  await expect(knopf()).toHaveCount(0);
  await expect(reihe("Amazon.de").locator(".verbindung-kennung")).toHaveText("Amazon · Datei");
  await reihe("Amazon.de").getByRole("button", { name: "Weitere Aktionen für Amazon.de" }).click();
  await expect(page.getByRole("menuitem", { name: /Amazon Datenabruf/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  expect(await mitDatenbank((sql) => sql`select count(*)::int as n from bank_transactions`)).toEqual([{ n: 15 }]);
});

test("Einrichtung über die SP-API: legt das Konto an und führt zu Verbindungen › Amazon-Abrechnungen", async () => {
  await gehe(page, "/bank/verbinden/amazon");
  const weg = page.getByRole("form", { name: "Weg" });
  await weg.getByRole("radio", { name: "Über die SP-API" }).check();
  await weg.getByRole("button", { name: "Weiter" }).click();
  await expect(page.getByText("Schritt 2 von 2")).toBeVisible();
  const konto = page.getByRole("form", { name: "Konto" });
  await konto.getByLabel("Marktplatz", { exact: true }).selectOption("Amazon.it");
  await konto.getByRole("button", { name: /^(Weiter|Konto anlegen)$/ }).click();
  await expect(page).toHaveURL(/\/einstellungen\?bereich=bank#amazon$/);
  expect(await mitDatenbank((sql) => sql`select name from bank_accounts where provider = 'amazon' and marketplace = 'Amazon.it'`)).toEqual([
    { name: "Amazon.it" },
  ]);
});

test("Einrichtung mit Exportdatei bei eingerichtetem Zugang: das vorhandene Amazon-Konto steht zur Wahl", async () => {
  // Ein Amazon-Konto für Amazon.de und ein eingerichteter Zugang; die Seite prüft nur, dass er da ist
  await mitDatenbank(async (sql) => {
    await sql`insert into bank_accounts (name, purpose, provider, ledger_index, marketplace)
      select 'Amazon.de', 'zahlungsdienstleister', 'amazon', (select coalesce(max(ledger_index), 0) + 1 from bank_accounts), 'Amazon.de' where not exists (select 1 from bank_accounts where marketplace = 'Amazon.de')`;
    await sql`insert into amazon_sp_connections (key_hint, ciphertext) values ('AB12', '\\x00'::bytea) on conflict do nothing`;
  });
  await gehe(page, "/bank/verbinden/amazon");
  const weg = page.getByRole("form", { name: "Weg" });
  await weg.getByRole("radio", { name: "Mit Exportdatei" }).check();
  await weg.getByRole("button", { name: "Weiter" }).click();
  const konto = page.getByRole("form", { name: "Konto" });
  await expect(konto.getByLabel("Konto in Haben")).toBeVisible();
  await expect(konto.getByLabel("Konto in Haben").locator("option", { hasText: "Amazon.de (Amazon.de)" })).toHaveCount(1);
});
