import { filePickerPruefen } from "./dateiauswahl.ts";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdir, rm, utimes, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { MONTHS } from "@haben/core";
import { expect, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { currentYear, YEAR } from "./daten.ts";
import { appDatabaseUrlFuer, type Durchlauf, databaseUrlFuer, ENABLE_BANKING_PORT } from "./durchlaeufe.ts";
import {
  alleFristenZeigen,
  axeVerstoesse,
  bankVerbinden,
  bestaetigen,
  faktenZeigen,
  kontoVerbinden,
  durchlaufSeite,
  kontrasteInThemes,
  neuenLieferantenOeffnen,
  ohneAxeVerstoesse,
  randImDialog,
  searchCombobox,
  trefferliste,
} from "./einrichtung.ts";
import { LAPTOP } from "./kopfzeile.ts";
import { pickOption } from "./pick-option.ts";
import { abzugEinspielen } from "./abzug.ts";
import { andererWeg, offenePunkte, vermerkDialog, vermerkKarte } from "./elster-senden.ts";
import { aufgeklappt, gehe, warteAufHydrierung } from "./warten.ts";

/**
 * Abschnitt von belege-steuern (#1742) mit eigenem Server und eigener Datenbank, parallel zu den anderen Abschnitten:
 * Finanzamt, Einstellungen ohne eigene Daten (Cache-Header, Änderungsprotokoll, Versionen,
 * Postfach, Kontoabruf), Fristen, Pauschalen, Monatsauswahl und Jahreserklärung. Beginnt mit dem Abzug nach Einrichtung
 * und Steuerdaten in belege-steuern.spec.ts (e2e/abzug.ts).
 */

const DURCHLAUF = "belege-steuern-einstellungen" satisfies Durchlauf;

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

/**
 * Nachgebaute Enable-Banking-API mit drei Banken; der Server des Durchlaufs fragt sie über ENABLE_BANKING_API_URL
 * (playwright.config.ts). N26 bietet Privat- und Geschäftskonto an, damit die Kontoart erscheint.
 */
async function enableBankingAttrappe(): Promise<Server> {
  const aspsps = [
    { name: "N26", country: "DE", psu_types: ["personal", "business"], maximum_consent_validity: 180 * 86_400 },
    { name: "Fyrst", country: "DE", psu_types: ["business"], maximum_consent_validity: 90 * 86_400 },
    { name: "DKB", country: "DE", psu_types: ["personal"], maximum_consent_validity: 180 * 86_400 },
  ];
  const server = createServer((request, response) => {
    const found = new URL(request.url ?? "/", "http://localhost").pathname === "/aspsps";
    response.writeHead(found ? 200 : 404, { "content-type": "application/json" });
    response.end(JSON.stringify(found ? { aspsps } : { message: "nicht nachgebaut" }));
  });
  await new Promise<void>((resolve) => server.listen(ENABLE_BANKING_PORT, "127.0.0.1", resolve));
  return server;
}

test("Seiten nur von derselben Origin einbettbar", async () => {
  // Clickjacking-Schutz kommt von der App selbst, damit der Proxy SAMEORIGIN statt DENY setzen kann
  const html = await page.request.get("/rechnungen");
  expect(html.headers()["content-type"]).toContain("text/html");
  expect(html.headers()["content-security-policy"]).toBe("frame-ancestors 'self'");
  expect(html.headers()["x-frame-options"]).toBeUndefined();
});

test("Cache-Header: Seiten und Server-Funktionen nie in geteilte Caches, Dateien aus public/ neu validieren", async () => {
  const html = await page.request.get("/rechnungen");
  expect(html.headers()["cache-control"]).toBe("private, no-store");
  const serverFn = page.waitForResponse((r) => new URL(r.url()).pathname.startsWith("/_serverFn/") && r.request().method() === "GET");
  await go("/rechnungen");
  await page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Belege", exact: true }).click();
  expect((await serverFn).headers()["cache-control"]).toBe("private, no-store");
  // Nur der gebaute Server: Im Entwicklungsserver liefert Vite public/ und die Assets aus, ohne die routeRules von Nitro
  if (!process.env.E2E_SERVER_COMMAND) return;
  for (const datei of ["/sw.js", "/manifest.webmanifest", "/favicon.svg", "/icon-192.png", "/fastbill-belege.js"]) {
    expect((await page.request.get(datei)).headers()["cache-control"], datei).toBe("no-cache");
  }
  const skript = new URL(
    await page
      .locator('script[src^="/assets/"], link[href^="/assets/"]')
      .first()
      .evaluate((e) => (e as HTMLScriptElement).src || (e as HTMLLinkElement).href),
  );
  expect((await page.request.get(skript.pathname)).headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
});

// Prüfwert-Mails vor #2116 verlinken ?bereich=export; von dort führt ein Link in den neuen Bereich
test("Export führt zu Prüfung und Betrieb, wo Änderungsprotokoll und Backup stehen (#2116)", async () => {
  await go("/einstellungen?bereich=export");
  await expect(page.getByRole("region", { name: "Änderungsprotokoll prüfen" })).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: "Prüfung und Betrieb", exact: true }).click();
  await expect(page).toHaveURL(/\/einstellungen\?bereich=betrieb$/);
  await expect(page.getByRole("region", { name: "Änderungsprotokoll prüfen" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Backup", exact: true })).toBeVisible();
});

// Bei geringer Höhe rollt die Liste der Bereiche am Desktop; per Link geöffnet, steht der aktive Eintrag trotzdem im Bild
test("Die Liste der Bereiche rollt zum per Link geöffneten Bereich (#2116)", async () => {
  const vorher = page.viewportSize();
  try {
    // Ohne Animation: Mit „smooth“ stand der Eintrag oft schon ganz im Bild, während die Liste noch rollte, und der Klick
    // danach traf eine Liste in Bewegung (unter Last in der CI rot)
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 600 });
    await go("/einstellungen?bereich=betrieb");
    const liste = page.getByRole("navigation", { name: "Bereiche der Einstellungen" });
    expect(await liste.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect(liste.getByRole("link", { name: /^Prüfung und Betrieb/ })).toHaveAttribute("aria-current", "page");
    await expect(liste.getByRole("link", { name: /^Prüfung und Betrieb/ })).toBeInViewport({ ratio: 1 });
    // Ein Eintrag, der schon zu sehen ist, verschiebt die Liste nicht
    await liste.getByRole("link", { name: /^Export/ }).click();
    await expect(page).toHaveURL(/bereich=export$/);
    await expect(liste.getByRole("link", { name: /^Prüfung und Betrieb/ })).toBeInViewport({ ratio: 1 });
  } finally {
    await page.emulateMedia({ reducedMotion: null });
    if (vorher) await page.setViewportSize(vorher);
  }
});

test("Änderungsprotokoll: Kette prüfen, Prüfwert vergleichen", async () => {
  await go("/einstellungen?bereich=betrieb");
  const card = page.getByRole("region", { name: "Änderungsprotokoll prüfen" });
  const pruefwert = (await card.locator("code").textContent())!;
  expect(pruefwert).toMatch(/^Nr\. \d+ · [0-9a-f]{64}$/);
  await card.getByRole("button", { name: "Kette prüfen" }).click();
  await expect(card.getByRole("status")).toContainText("Kette, Siegel und Sperren sind unverändert");
  const field = card.getByLabel("Prüfwert aus Mail oder Jahresarchiv");
  await field.fill(pruefwert);
  await card.getByRole("button", { name: "Vergleichen" }).click();
  await expect(card.getByRole("status")).toContainText("stimmt und die Kette ist bis dorthin lückenlos");
  await field.fill(pruefwert.slice(0, -1) + (pruefwert.endsWith("0") ? "1" : "0"));
  await card.getByRole("button", { name: "Vergleichen" }).click();
  await expect(card.getByRole("alert")).toContainText("stimmt nicht");
});

test("Version: installierte Version ohne Fehlermeldung, Update-Anleitung verlinkt (#1239)", async () => {
  await go("/einstellungen?bereich=betrieb");
  const card = page.getByRole("region", { name: "Version", exact: true });
  await expect(card).toBeVisible();
  await expect(card).toContainText(/Installiert: v\d+\.\d+\.\d+/);
  await expect(card.getByRole("alert")).toHaveCount(0);
  // Die Karte enthält seit #2116 auch die eingesetzten Versionen mit „Versionshinweise (vX.Y.Z)“ je Zeile
  const installiert = card.locator("p", { hasText: "Installiert:" });
  await expect(installiert.getByRole("link", { name: "Versionshinweise" })).toHaveAttribute(
    "href",
    /^https:\/\/github\.com\/Speicherstadt\/haben\/releases\/tag\/v\d+\.\d+\.\d+/,
  );
  await card.getByText("So aktualisierst du").click();
  await expect(card.getByRole("link", { name: "Docker Compose und Podman Quadlets" })).toHaveAttribute(
    "href",
    "https://haben.app/installation-backup.html#updates",
  );
});

test("Eingesetzte Versionen: Verlauf und Versionshinweise anzeigen (#841)", async () => {
  await go("/einstellungen?bereich=betrieb");
  const card = page.getByRole("region", { name: "Eingesetzte Versionen" });
  await expect(card).toBeVisible();
  const rows = card.locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(/v\d+\.\d+\.\d+/);
  await expect(rows.first().getByRole("link", { name: /Versionshinweise/ })).toHaveAttribute(
    "href",
    /^https:\/\/github\.com\/Speicherstadt\/haben\/releases\/tag\/v\d+\.\d+\.\d+/,
  );
});

test("Datenbankzugriff: tatsächliche Verbindungsrollen anzeigen, weitergehende Rechte als Warnhinweis (#619, #2116)", async () => {
  await go("/einstellungen?bereich=betrieb");
  const card = page.getByRole("region", { name: "Datenbankzugriff", exact: true });
  await expect(card).toBeVisible();
  const sql = testClient(appDatabaseUrlFuer("belege-steuern"), { max: 1 });
  try {
    const [connection] = await sql<{ role: string; login_role: string }[]>`select current_user as role, session_user as login_role`;
    await expect(card.locator("dt")).toHaveText(["Aktuelle Rolle", "Anmelderolle"]);
    await expect(card.locator("dd")).toHaveText([connection!.role, connection!.login_role]);
    // Mit E2E_APP_DATABASE_URL (so in der CI) meldet sich der Server mit eingeschränkten Rechten an, sonst als Eigentümer
    const hinweis = card.getByRole("status");
    if (process.env.E2E_APP_DATABASE_URL) {
      await expect(card).toContainText("Appbetrieb mit eingeschränkten Rechten");
      await expect(hinweis).toHaveCount(0);
    } else {
      await expect(hinweis).toContainText("Verbindung mit weitergehenden Rechten");
      await expect(hinweis.locator('[data-icon="alert"]')).toHaveCount(1);
      await expect(hinweis.getByRole("link", { name: "Anleitung" })).toHaveAttribute(
        "href",
        "https://haben.app/installation-konfiguration.html#getrennte-datenbankrollen",
      );
    }
    await expect(card.locator("input, textarea, select, button")).toHaveCount(0);
  } finally {
    await sql.end();
  }
});

test("Änderungsprotokoll: Kontenkollisionen getrennt von Manipulation melden (#787)", async () => {
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    // Bestand, dessen Nummern erst eine spätere Haben-Version reserviert hat; auch archivierte Konten wirken weiter.
    await sql`insert into own_accounts (kontenrahmen, account, name, parent_category, archived_at, created_by)
      values ('SKR03', '4920', 'Eigene Software 03', 'software', null, 'test-user'),
        ('SKR04', '6805', 'Eigene Software 04', 'software', now(), 'test-user'),
        ('SKR03', '4571', 'Leasing Transporter', 'kfzBetrieb', null, 'test-user')`;
    await go("/einstellungen?bereich=betrieb");
    const card = page.getByRole("region", { name: "Änderungsprotokoll prüfen" });
    await card.getByRole("button", { name: "Kette prüfen" }).click();
    await expect(card.getByRole("status")).toContainText("3 Kontenkollisionen");
    await expect(card.getByRole("status")).toHaveClass(/banner-info/);
    await expect(card.getByRole("alert")).toHaveCount(0);
    const collisions = card.getByRole("region", { name: "Kontenkollisionen" });
    await expect(collisions).toContainText("SKR03 · 4920 · Eigene Software 03");
    await expect(collisions).toContainText("SKR04 · 6805 · Eigene Software 04");
    // Unterkonto von „Mietleasing Kfz“ unter einer Kategorie außerhalb der Gruppe (#1348)
    await expect(collisions).toContainText("SKR03 · 4571 · Leasing Transporter");
    await expect(collisions).toContainText(
      "Elternkategorie Kfz: Laden, Tanken, Wartung (4530); die Gewerbesteuer rechnet die Nummer hinzu: Miete, Pacht und Leasing beweglicher Wirtschaftsgüter (§ 8 Nr. 1 d)",
    );
    await expect(collisions).toContainText("Archivieren allein löst die Kollision nicht");
  } finally {
    await sql`delete from own_accounts where created_by = 'test-user' and name in ('Eigene Software 03', 'Eigene Software 04', 'Leasing Transporter')`;
    await sql.end();
  }
});

test("Änderungsprotokoll: Dateien prüfen meldet eine fehlende Belegdatei (#857)", async () => {
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  const sha256 = "e2e0".repeat(16);
  const card = page.getByRole("region", { name: "Änderungsprotokoll prüfen" });
  try {
    // Ein Beleg, dessen Datei im Speicher fehlt, etwa weil jemand sie im Dateisystem gelöscht hat
    await sql`insert into documents (sha256, filename, mime_type, size) values (${sha256}, 'verschwunden.pdf', 'application/pdf', 1)`;
    await go("/einstellungen?bereich=betrieb");
    await card.getByRole("button", { name: "Dateien prüfen" }).click();
    await expect(card.getByRole("alert")).toContainText("Kette, Siegel und Sperren sind unverändert, aber 1 Datei fehlt oder ist verändert");
    await expect(card.getByRole("listitem").filter({ hasText: "verschwunden.pdf" })).toHaveText("Beleg verschwunden.pdf: fehlt");
  } finally {
    await sql`delete from documents where sha256 = ${sha256}`;
    await sql.end();
  }
  // „Kette prüfen“ liest die Dateien nicht erneut, sondern zeigt den gespeicherten Lauf
  await go("/einstellungen?bereich=betrieb");
  await card.getByRole("button", { name: "Kette prüfen" }).click();
  await expect(card.getByRole("alert")).toContainText("1 Datei fehlt oder ist verändert");
  await card.getByRole("button", { name: "Dateien prüfen" }).click();
  await expect(card.getByRole("status")).toContainText("Kette, Siegel und Sperren sind unverändert:");
  await expect(card).toContainText("alle vorhanden und unverändert");
});

test("Änderungsprotokoll: Kette prüfen zeigt verwaiste Dateien aus der letzten Vollprüfung (#2834)", async () => {
  const card = page.getByRole("region", { name: "Änderungsprotokoll prüfen" });
  const bytes = Buffer.alloc(4096, 42);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const ordner = join(`${process.env.E2E_DOCUMENTS_DIR ?? "test-results/e2e-belege"}-${DURCHLAUF}`, hash.slice(0, 2));
  const pfad = join(ordner, hash);
  await mkdir(ordner, { recursive: true });
  await writeFile(pfad, bytes, { flag: "wx" });
  try {
    const alt = new Date(Date.now() - 2 * 86_400_000);
    await utimes(pfad, alt, alt);
    await go("/einstellungen?bereich=betrieb");
    await card.getByRole("button", { name: "Dateien prüfen" }).click();
    await expect(card).toContainText("Dazu kommt 1 verwaiste Datei (4 KB)");
  } finally {
    await rm(pfad);
  }
  await go("/einstellungen?bereich=betrieb");
  await card.getByRole("button", { name: "Kette prüfen" }).click();
  await expect(card).toContainText("Dazu kommt 1 verwaiste Datei (4 KB)");
  await expect(card.getByRole("status")).toContainText("1 verwaiste Datei (4 KB)");
  await expect(card.getByRole("status")).toContainText("haben dateien-aufraeumen");
  await expect(card.getByRole("alert")).toHaveCount(0);
});

test("Belege per E-Mail: Postfach einrichten, Fehler beim Abruf sichtbar", async () => {
  await go("/einstellungen?bereich=email");
  const card = page.getByRole("form", { name: "Belege per E-Mail" });
  // Port 1 auf dem eigenen Rechner: kein IMAP-Server, der Abruf scheitert sofort
  await card.getByLabel("IMAP-Server").fill("127.0.0.1");
  await card.getByLabel("Port", { exact: true }).fill("1");
  await card.getByLabel("Verschlüsselung").selectOption("starttls");
  await card.getByLabel("Benutzername").fill("belege@mustermann.example");
  await card.getByLabel("Passwort").fill("geheim");
  await card.getByLabel("Ordner für Eingangsrechnungen").fill("Belege");
  await card.getByLabel("Freigegebene Absender").fill("rechnung@funknetz.example, @lieferant.example");
  await card.getByLabel("Ordner für Ausgangsrechnungen").fill("Ausgang");
  await card.getByRole("button", { name: "Speichern" }).click();
  await expect(card.getByRole("status")).toHaveText("Postfach gespeichert.");
  await card.getByRole("button", { name: "Jetzt abrufen" }).click();
  await expect(card.getByRole("alert")).toContainText("Abruf fehlgeschlagen");
  // Freigegebene Absender und Ausgangsordner sind gespeichert
  await go("/einstellungen?bereich=email");
  await expect(card.getByLabel("Freigegebene Absender")).toHaveValue("rechnung@funknetz.example\n@lieferant.example");
  await expect(card.getByLabel("Ordner für Ausgangsrechnungen")).toHaveValue("Ausgang");

  await go("/belege");
  await expect(page.getByText(/Belege per E-Mail: Anhänge an belege@mustermann\.example \(Ordner Belege\)/)).toBeVisible();
  await expect(page.getByText("Belege per E-Mail: Server nicht erreichbar.")).toBeVisible();
});

test("Belege per E-Mail: Microsoft 365 braucht zuerst den Versand über Microsoft 365", async () => {
  await go("/einstellungen?bereich=email");
  const card = page.getByRole("form", { name: "Belege per E-Mail" });
  await card.getByLabel("Zugang", { exact: true }).selectOption("graph");
  // Statt Server und Passwort nur die Adresse des Postfachs
  await expect(card.getByLabel("IMAP-Server")).toHaveCount(0);
  await expect(card.getByRole("status")).toContainText("Richte zuerst unter E-Mail-Versand den Versand über Microsoft 365 ein.");
  await card.getByLabel("Postfach", { exact: true }).fill("rechnungen@mustermann.example");
  await card.getByRole("button", { name: "Speichern" }).click();
  // Der Fehler des letzten Abrufs aus dem Test davor steht ebenfalls als Meldung in der Karte
  await expect(card.getByRole("alert").filter({ hasText: "Für Microsoft 365 nutzt Haben den Zugang aus dem E-Mail-Versand." })).toBeVisible();
  // Zurück zu IMAP: die Felder für Server und Passwort sind wieder da
  await card.getByLabel("Zugang", { exact: true }).selectOption("imap");
  await expect(card.getByLabel("IMAP-Server")).toBeVisible();
});

test("Kontoabruf: Enable Banking in den Einstellungen, ein falscher Schlüssel wird abgelehnt", async () => {
  await go("/bank");
  // Ohne Zugang zu Enable Banking steht der Weg im Dialog ausgegraut, mit Grund und Link zu den Einstellungen (#1951)
  await kontoVerbinden(page, "Bank hinzufügen");
  const wie = page.getByRole("dialog", { name: "Wie verbinden?" });
  const enableBanking = wie.getByRole("radio", { name: "Online-Banking über Enable Banking (PSD2)" });
  await expect(enableBanking).toBeDisabled();
  await expect(enableBanking).toHaveAccessibleDescription(/Braucht einen Zugang zu Enable Banking; einrichten unter Einstellungen › Bank\.$/);
  // Vorgewählt ist der erste Weg, der geht
  await expect(wie.getByRole("radio", { name: "Kontoauszüge als Datei (CSV/CAMT)" })).toBeChecked();
  expect(await axeVerstoesse(page), "Dialog „Wie verbinden?“").toEqual([]);
  // Der Link im Grund führt zur Einrichtung
  await wie.getByRole("link", { name: "Einstellungen › Bank" }).click();

  await expect(wie).not.toBeVisible();
  const card = page.getByRole("form", { name: "Automatischer Kontoabruf" });
  await expect(card.getByLabel("Application ID")).toBeVisible();
  await expect(card).toHaveAttribute("data-hervorgehoben", "");
  // Nach dem Verblassen funktioniert derselbe Weg erneut, auch wenn die Karte wieder eingeklappt wurde
  await expect(page).toHaveURL(/\/einstellungen\?bereich=bank$/);
  await card.getByRole("button", { name: "Automatischer Kontoabruf", exact: true }).click();
  await expect(card.getByLabel("Application ID")).not.toBeVisible();
  await kontoVerbinden(page, "Bank hinzufügen");
  await wie.getByRole("link", { name: "Einstellungen › Bank" }).click();
  await expect(wie).not.toBeVisible();
  await expect(card.getByLabel("Application ID")).toBeVisible();
  await expect(card).toHaveAttribute("data-hervorgehoben", "");
  await expect(page).toHaveURL(/\/einstellungen\?bereich=bank$/);
  // Die Redirect URL steht in der Erklärung hinter dem Fragezeichen
  await card.getByRole("button", { name: "Was ist der automatische Kontoabruf?" }).click();
  await expect(card.getByText("/api/bank/callback")).toBeVisible();
  // Die Application ID kommt aus dem Dateinamen der .pem
  await card
    .getByLabel("Privater Schlüssel (.pem)")
    .setInputFiles({ name: "0b7c3f1e-1234-4abc-9def-0123456789ab.pem", mimeType: "application/x-pem-file", buffer: Buffer.from("kein Schlüssel") });
  await expect(card.getByLabel("Application ID")).toHaveValue("0b7c3f1e-1234-4abc-9def-0123456789ab");
  await card.getByRole("button", { name: "Prüfen und speichern" }).click();
  await expect(card.getByRole("alert")).toContainText("keine gültige .pem-Datei");
});

test("Bank verbinden: die markierte Bank ist gewählt, auch als einziger Treffer der Suche (#555)", async () => {
  const api = await enableBankingAttrappe();
  try {
    await go("/einstellungen?bereich=bank");
    const card = page.getByRole("form", { name: "Automatischer Kontoabruf" });
    await card.getByRole("button", { name: "Automatischer Kontoabruf", exact: true }).click();
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    await card.getByLabel("Privater Schlüssel (.pem)").setInputFiles({
      name: "0b7c3f1e-1234-4abc-9def-0123456789ab.pem",
      mimeType: "application/x-pem-file",
      buffer: Buffer.from(privateKey.export({ type: "pkcs8", format: "pem" })),
    });
    await card.getByRole("button", { name: "Prüfen und speichern" }).click();
    await expect(card.getByText("Zugang geprüft und verschlüsselt gespeichert")).toBeVisible();

    await go("/bank");
    await bankVerbinden(page, "Online-Banking über Enable Banking (PSD2)");
    const banken = page.getByRole("listbox");
    const weiter = page.getByRole("button", { name: "Weiter zur Bank" });
    // Markiert und gewählt ist dasselbe: zu Beginn die erste Bank der Liste
    await expect(banken.getByRole("option")).toHaveText(["DKB", "Fyrst", "N26"]);
    await expect(banken).toHaveValue("DKB");
    await expect(page.getByText("Du wirst zu DKB weitergeleitet")).toBeVisible();
    await expect(weiter).toBeEnabled();

    // Bleibt nach der Suche nur eine Bank, ist sie markiert und auch gewählt; vorher blieb der Knopf grau (#555)
    await page.getByLabel("Bank suchen").fill("N26");
    await expect(banken.getByRole("option")).toHaveText(["N26"]);
    await banken.getByRole("option", { name: "N26" }).click();
    await expect(weiter).toBeEnabled();
    await expect(page.getByText("Du wirst zu N26 weitergeleitet")).toBeVisible();
    const kontoart = page.getByRole("group", { name: "Kontoart" });
    await expect(kontoart).toBeVisible();
    // Optionsfelder als label.checkbox: die ganze Zeile ist die Klickfläche, mindestens 44px hoch (#2111)
    for (const zeile of await kontoart.locator("label").all()) {
      await expect(zeile).toHaveClass(/\bcheckbox\b/);
      expect((await zeile.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    // Ohne Klick: der einzige Treffer ist gewählt und bleibt es, wenn die Suche wieder alle zeigt
    await page.getByLabel("Bank suchen").fill("fyrst");
    await expect(banken.getByRole("option")).toHaveText(["Fyrst"]);
    await expect(page.getByText("Du wirst zu Fyrst weitergeleitet")).toBeVisible();
    await expect(weiter).toBeEnabled();
    await page.getByLabel("Bank suchen").fill("");
    await expect(banken.getByRole("option")).toHaveCount(3);
    await expect(banken).toHaveValue("Fyrst");
    await expect(page.getByText("Du wirst zu Fyrst weitergeleitet")).toBeVisible();

    // Abrufbeginn in der Zukunft: Mit noValidate prüft der Browser max nicht mehr, der Fehler steht am Feld (Review #970)
    const ab = page.getByLabel("Umsätze abrufen ab");
    await ab.fill(new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10));
    await weiter.click();
    await expect(ab).toBeFocused();
    await expect(ab).toHaveAttribute("aria-invalid", "true");
    await ab.fill("");

    // Kein Treffer: nichts gewählt; der Knopf bleibt bedienbar und sagt am Feld, warum es nicht weitergeht (DESIGN.md, Gesperrte Knöpfe)
    await page.getByLabel("Bank suchen").fill("Sparkasse");
    await expect(banken.getByRole("option")).toHaveCount(0);
    await weiter.click();
    await expect(banken).toBeFocused();
    await expect(banken).toHaveAccessibleDescription("Keine Bank passt zu „Sparkasse“. Ändere die Suche.");
    await page.getByRole("button", { name: "Abbrechen" }).click();

    // Zugang wieder entfernen, damit die folgenden Tests die Bankseite wie zuvor sehen
    await go("/einstellungen?bereich=bank");
    await card.getByRole("button", { name: "Automatischer Kontoabruf", exact: true }).click();
    await card.getByRole("button", { name: "Entfernen" }).click();
    await bestaetigen(page, "Entfernen");
    await expect(card.getByLabel("Privater Schlüssel (.pem)")).toBeVisible();
  } finally {
    await new Promise((resolve) => api.close(resolve));
  }
});

// Dass die Wahl das Neuladen übersteht, prüft e2e/theme-picker.spec.ts
test("Farbe und Modus wechseln, Version unten in der Navigation", async () => {
  await go("/");
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  // Die eingeklappte Leiste steht verborgen daneben im DOM, mit eigenem Feld „Darstellung“
  const themeField = nav.getByRole("combobox", { name: "Darstellung" }).filter({ visible: true });
  /** Farbe und Modus aus den beiden Spalten der Liste wählen (e2e/theme-picker.spec.ts prüft die Liste selbst) */
  const pickTheme = async (color: string, mode: string) => {
    await themeField.click();
    await expect(themeField).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("listbox", { name: "Farbe" }).getByRole("option", { name: color }).click();
    await page.getByRole("listbox", { name: "Modus" }).getByRole("option", { name: mode }).click();
    await page.keyboard.press("Escape");
    await expect(themeField).toHaveText(`${color} · ${mode}`);
  };
  await expect(nav.getByRole("link", { name: /^Haben \d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/ })).toBeVisible();
  const html = page.locator("html");
  await pickTheme("Pflaume", "Dunkel");
  await expect(html).toHaveAttribute("data-theme", "pflaume");
  await expect(html).toHaveAttribute("data-mode", "dark");
  // Die Browserleiste am Handy nimmt die Farbe der Navigation, auch nach einem Seitenwechsel
  const themeColor = page.locator('meta[name="theme-color"]');
  const navFarbe = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--nav").trim());
  expect(await navFarbe()).not.toBe("#16211c");
  await expect(themeColor).toHaveAttribute("content", await navFarbe());
  await nav.getByRole("link", { name: "Rechnungen", exact: true }).filter({ visible: true }).click();
  await page.waitForURL(/\/rechnungen$/);
  await expect(themeColor).toHaveAttribute("content", await navFarbe());
  // Nach dem Seitenwechsel legt die App den Fokus auf den Inhalt; käme das nach dem Öffnen, schlösse es die Liste
  await expect(page.locator("#inhalt")).toBeFocused();
  await pickTheme("Wald", "Hell");
  await expect(html).toHaveAttribute("data-theme", "wald");
  await expect(html).toHaveAttribute("data-mode", "light");
  await expect(themeColor).toHaveAttribute("content", "#16211c");
});

test("Fristen und Kalender-Abo", async () => {
  await go("/fristen");
  await expect(page.getByRole("heading", { name: "Fristen", level: 1 })).toBeVisible();
  // Gleiche Termine stehen in „Später“ als Serie in einer Zeile und klappen darunter auf
  const spaeter = page.getByRole("rowgroup", { name: /^Später/ });
  const serie = spaeter.getByRole("button", { name: /^UStVA .+ bis .+ \d+ Termine$/ });
  await expect(serie).toHaveAttribute("aria-expanded", "false");
  await expect(spaeter.getByRole("link", { name: /^UStVA/ })).toHaveCount(0);
  await serie.click();
  await expect(serie).toHaveAttribute("aria-expanded", "true");
  expect(await spaeter.getByRole("link", { name: /^UStVA/ }).count()).toBeGreaterThanOrEqual(3);
  await page.getByRole("button", { name: "Welche Fristen hier stehen" }).click();
  await expect(page.getByText("Umsatzsteuer-Voranmeldungen (UStVA)")).toBeVisible();
  await page.keyboard.press("Escape");
  const einrichten = page.getByRole("button", { name: "Kalender-Abo einrichten" });
  const verwalten = page.getByRole("button", { name: "Kalender-Abo", exact: true });
  const abo = page.getByRole("dialog", { name: "Erinnerungen im Kalender" });
  await einrichten.click();
  await expect(abo.getByLabel("Abo-Link")).toBeFocused();
  expect(await axeVerstoesse(page), "Kalender-Abo mit neuem Link").toEqual([]);
  const url = await abo.getByLabel("Abo-Link").inputValue();
  expect(url).toMatch(/\/api\/fristen\/kalender\?token=[\w-]{32}$/);
  const ics = await page.request.get(url);
  expect(ics.status()).toBe(200);
  expect(await ics.text()).toContain("BEGIN:VCALENDAR");
  expect((await page.request.get(url.replace(/token=.*/, "token=falsch"))).status()).toBe(404);

  // Neuer Link: Der alte stirbt erst nach der Rückfrage
  await go("/fristen");
  await verwalten.click();
  expect(await axeVerstoesse(page), "Kalender-Abo verwalten").toEqual([]);
  await abo.getByRole("button", { name: "Neuen Link erzeugen" }).click();
  const neuerLink = page.getByRole("dialog", { name: "Neuen Abo-Link erzeugen?" });
  await expect(neuerLink).toContainText("sofort ungültig");
  await neuerLink.getByRole("button", { name: "Abbrechen", exact: true }).click();
  expect((await page.request.get(url)).status()).toBe(200);
  await abo.getByRole("button", { name: "Neuen Link erzeugen" }).click();
  // Nicht über `bestaetigen`: Die Rückfrage steht über dem Dialog des Abos, der einen Knopf gleichen Namens hat
  await neuerLink.getByRole("button", { name: "Neuen Link erzeugen" }).click();
  await expect(abo.getByLabel("Abo-Link")).not.toHaveValue(url);
  const zweiterLink = await abo.getByLabel("Abo-Link").inputValue();
  expect((await page.request.get(url)).status()).toBe(404);

  // Beenden ebenso
  await go("/fristen");
  await verwalten.click();
  await abo.getByRole("button", { name: "Abo beenden" }).click();
  const beenden = page.getByRole("dialog", { name: "Kalender-Abo beenden?" });
  await expect(beenden).toContainText("nicht mehr");
  await beenden.getByRole("button", { name: "Abbrechen", exact: true }).click();
  expect((await page.request.get(zweiterLink)).status()).toBe(200);
  await abo.getByRole("button", { name: "Abo beenden" }).click();
  await beenden.getByRole("button", { name: "Abo beenden" }).click();
  await expect(einrichten).toBeVisible();
  // Rückfrage und Dialog sind zu; der Fokus steht am Knopf im Seitenkopf statt auf der Seite
  await expect(einrichten).toBeFocused();
  await expect(page.getByText("Kalender-Abo beendet.")).toBeVisible();
  expect((await page.request.get(zweiterLink)).status()).toBe(404);
});

test("Keine Einkommensteuer-Vorauszahlungen: das Kästchen nimmt nur deren Hinweise aus den Fristen (#1240)", async () => {
  /** Alle Fristen aufklappen und die Titel der Einkommensteuer-Vorauszahlungen und Voranmeldungen zählen */
  const zaehlen = async () => {
    await go("/fristen");
    await alleFristenZeigen(page);
    return {
      vorauszahlungen: await page.getByRole("link", { name: /^Einkommensteuer-Vorauszahlung \d\/\d{4}$/ }).count(),
      voranmeldungen: await page.getByRole("link", { name: /^UStVA/ }).count(),
    };
  };
  const vorher = await zaehlen();
  expect(vorher.vorauszahlungen).toBeGreaterThan(0);
  expect(vorher.voranmeldungen).toBeGreaterThan(0);

  await go("/einstellungen?bereich=persoenlich");
  const taxpayer = page.getByRole("form", { name: "Persönliche Angaben" });
  const kaestchen = taxpayer.getByRole("checkbox", { name: "Keine Einkommensteuer-Vorauszahlungen festgesetzt" });
  await expect(kaestchen).not.toBeChecked();
  await expect(kaestchen).toHaveAccessibleDescription(/nur eine Erinnerung/);
  await kaestchen.check();
  await taxpayer.getByRole("button", { name: "Speichern" }).click();
  await expect(taxpayer.getByRole("status")).toBeVisible();

  await go("/einstellungen?bereich=persoenlich");
  await expect(kaestchen).toBeChecked();
  expect(await zaehlen()).toEqual({ vorauszahlungen: 0, voranmeldungen: vorher.voranmeldungen });

  // Abgewählt sind die Hinweise wieder da, für die folgenden Tests wie vorher
  await go("/einstellungen?bereich=persoenlich");
  await kaestchen.uncheck();
  await taxpayer.getByRole("button", { name: "Speichern" }).click();
  await expect(taxpayer.getByRole("status")).toBeVisible();
  expect(await zaehlen()).toEqual(vorher);
});

test("Pauschalen: Homeoffice, Fahrt, Verpflegung und Storno", async () => {
  await go("/pauschalen");
  await expect(page.getByRole("heading", { name: /^Pauschalen \d{4}$/, level: 1 })).toBeVisible();
  const neu = page.getByRole("region", { name: "Pauschale eintragen" });

  const homeoffice = neu.getByRole("form", { name: "Homeoffice-Pauschale" });
  await homeoffice.getByLabel("Tage im Homeoffice", { exact: true }).fill("12");
  await homeoffice.getByRole("button", { name: "72,00\u00a0€ buchen" }).click();
  await expect(neu.getByRole("status")).toHaveText("Homeoffice-Pauschale über 72,00\u00a0€ gebucht.");

  await pickOption(neu.getByRole("combobox", { name: "Art der Pauschale" }), "Fahrt");
  const fahrt = neu.getByRole("form", { name: "Fahrt mit dem Privatfahrzeug" });
  await fahrt.getByLabel("Anlass und Ziel", { exact: true }).fill("Workshop Nordwerk, Karlsruhe");
  await fahrt.getByLabel("Kilometer einfach", { exact: true }).fill("42,5");
  await fahrt.getByRole("button", { name: "25,50\u00a0€ buchen" }).click();
  await expect(neu.getByRole("status")).toHaveText("Fahrt über 25,50\u00a0€ gebucht.");

  await pickOption(neu.getByRole("combobox", { name: "Art der Pauschale" }), "Verpflegung");
  const verpflegung = neu.getByRole("form", { name: "Verpflegungsmehraufwand" });
  await verpflegung.getByLabel("Anlass und Ort", { exact: true }).fill("Kundenprojekt, München");
  await verpflegung.getByRole("combobox", { name: /^Reisetag/ }).selectOption("ganztag");
  await expect(verpflegung.getByRole("checkbox")).toHaveCount(0);
  await verpflegung.getByRole("button", { name: "28,00\u00a0€ buchen" }).click();
  await expect(neu.getByRole("status")).toHaveText("Verpflegungsmehraufwand über 28,00\u00a0€ gebucht.");

  const liste = page.getByRole("region", { name: /^Eingetragen in/ });
  await expect(liste.getByRole("row")).toHaveCount(4);
  const zeile = liste.getByRole("row").filter({ hasText: "Karlsruhe" });
  await zeile.getByRole("button", { name: "Stornieren" }).click();
  // Ein Storno nennt dasselbe wie das, was es zurücknimmt (DESIGN.md, Rückfragen): Anlass, Strecke und Fahrzeug wie in der Liste
  await faktenZeigen(page, "Datum", "Anlass und Ziel", "Angaben", "Betrag");
  await expect(page.getByRole("dialog")).toContainText("Workshop Nordwerk, Karlsruhe");
  await expect(page.getByRole("dialog")).toContainText("85 km (hin und zurück) · Auto");
  await expect(page.getByRole("dialog").locator("dd").first()).toHaveText(/^\d{2}\.\d{2}\.\d{4}$/);
  await bestaetigen(page, "Stornieren");
  await expect(zeile.getByText("Storniert", { exact: true })).toBeVisible();
  await expect(page.getByText("100,00\u00a0€", { exact: true })).toBeVisible();
});

// #676: Sätze aus dem BMF-Schreiben 2026 (5. Dezember 2025), deshalb fest im Jahr 2026 und nicht im laufenden
test("Pauschalen: Verpflegung im Ausland mit dem Satz des Ortes aus dem BMF-Schreiben", async () => {
  await go("/pauschalen?jahr=2025");
  const alt = page.getByRole("region", { name: "Pauschale eintragen" });
  await pickOption(alt.getByRole("combobox", { name: "Art der Pauschale" }), "Verpflegung");
  const altesFormular = alt.getByRole("form", { name: "Verpflegungsmehraufwand" });
  await searchCombobox(altesFormular.getByRole("combobox", { name: "Land", exact: true }), "Albanien");
  await trefferliste(page)
    .getByRole("option", { name: /^Albanien/ })
    .click();
  await expect(altesFormular.getByRole("button", { name: "18,00\u00a0€ buchen" })).toBeVisible();
  // Die Liste gehört zum gewählten Jahr. Ein Datum aus 2026 dürfte nicht mit der Vorschau für 2025 gebucht werden.
  await altesFormular.getByLabel("Datum", { exact: true }).fill("2026-01-01");
  await altesFormular.getByLabel("Anlass und Ort", { exact: true }).fill("Jahresgrenze");
  await altesFormular.getByRole("button", { name: /buchen$/ }).click();
  await expect(altesFormular.getByLabel("Datum", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(altesFormular.getByText("Wähle einen Tag vom 01.01.2025 bis 31.12.2025.")).toBeVisible();

  await go("/pauschalen?jahr=2026");
  const neu = page.getByRole("region", { name: "Pauschale eintragen" });
  await pickOption(neu.getByRole("combobox", { name: "Art der Pauschale" }), "Verpflegung");
  const verpflegung = neu.getByRole("form", { name: "Verpflegungsmehraufwand" });
  await verpflegung.getByLabel("Anlass und Ort", { exact: true }).fill("Workshop Alpenblick, Bern");
  await verpflegung.getByRole("combobox", { name: /^Reisetag/ }).selectOption("ganztag");
  // Ohne Wahl gilt das Inland; keine Mahlzeitenkürzung für Einzelunternehmen (BMF 23.12.2014, Rn. 12).
  await expect(verpflegung.getByRole("button", { name: "28,00\u00a0€ buchen" })).toBeVisible();
  const land = verpflegung.getByRole("combobox", { name: "Land", exact: true });
  await searchCombobox(land, "bern");
  await trefferliste(page)
    .getByRole("option", { name: /^Schweiz – Bern/ })
    .click();
  await expect(land).toHaveValue("Schweiz – Bern");
  await expect(land).toHaveAccessibleDescription(/^82,00\u00a0€ voller Tag, 55,00\u00a0€ An- und Abreisetag/);
  await verpflegung.getByRole("button", { name: "82,00\u00a0€ buchen" }).click();
  await expect(neu.getByRole("status")).toHaveText("Verpflegungsmehraufwand über 82,00\u00a0€ gebucht.");

  const zeile = page
    .getByRole("region", { name: /^Eingetragen in/ })
    .getByRole("row")
    .filter({ hasText: "Workshop Alpenblick" });
  await expect(zeile).toContainText("Voller Tag (24 Stunden unterwegs) · Schweiz – Bern");
  await zeile.getByRole("button", { name: "Stornieren" }).click();
  await bestaetigen(page, "Stornieren");
  await expect(zeile.getByText("Storniert", { exact: true })).toBeVisible();
});

test("Pauschalen: fehlende Angaben stehen nach dem Druck auf Buchen am Feld, gebucht wird nichts", async () => {
  await go("/pauschalen");
  const neu = page.getByRole("region", { name: "Pauschale eintragen" });
  const liste = page.getByRole("region", { name: /^Eingetragen in/ });
  const zeilen = await liste.getByRole("row").count();

  // Vor dem ersten Druck kein Fehler, auch wenn das Feld leer ist
  const homeoffice = neu.getByRole("form", { name: "Homeoffice-Pauschale" });
  const tage = homeoffice.getByLabel("Tage im Homeoffice", { exact: true });
  await expect(tage).not.toHaveAttribute("aria-invalid");
  await homeoffice.getByRole("button", { name: "Buchen" }).click();
  await expect(tage).toBeFocused();
  await expect(tage).toHaveAccessibleDescription("Trag die Tage ein.");
  await tage.fill("0");
  await expect(tage).toHaveAccessibleDescription("Mindestens ein Tag.");

  // Mehrere Fehler: alle am Feld, der Fokus im ersten
  await pickOption(neu.getByRole("combobox", { name: "Art der Pauschale" }), "Fahrt");
  const fahrt = neu.getByRole("form", { name: "Fahrt mit dem Privatfahrzeug" });
  await fahrt.getByLabel("Datum", { exact: true }).fill(`${YEAR - 1}-12-31`);
  await fahrt.getByRole("button", { name: "Buchen" }).click();
  await expect(fahrt.getByLabel("Datum", { exact: true })).toBeFocused();
  await expect(fahrt.getByLabel("Datum", { exact: true })).toHaveAccessibleDescription(/^Wähle einen Tag vom 01\.01\.\d{4} bis/);
  await expect(fahrt.getByLabel("Anlass und Ziel", { exact: true })).toHaveAccessibleDescription("Trag Anlass und Ziel ein.");
  await expect(fahrt.getByLabel("Kilometer einfach", { exact: true })).toHaveAccessibleDescription("Trag die Kilometer ein.");
  // Der Knopf nennt den Betrag, den der Server bucht: 12,34 km zählen wie dort als 12,3 km, hin und zurück 24,6 km × 0,30 € (#2359)
  await fahrt.getByLabel("Kilometer einfach", { exact: true }).fill("12,34");
  await expect(fahrt.getByRole("button", { name: "7,38 € buchen" })).toBeVisible();

  // Auch Verpflegung prüft fehlende Angaben am Feld, ohne eine Buchung anzulegen.
  await pickOption(neu.getByRole("combobox", { name: "Art der Pauschale" }), "Verpflegung");
  const verpflegung = neu.getByRole("form", { name: "Verpflegungsmehraufwand" });
  await verpflegung.getByRole("button", { name: /buchen$/ }).click();
  await expect(verpflegung.getByLabel("Anlass und Ort", { exact: true })).toBeFocused();
  await expect(verpflegung.getByLabel("Anlass und Ort", { exact: true })).toHaveAccessibleDescription("Trag Anlass und Ort ein.");

  await expect(neu.getByRole("status")).toHaveCount(0);
  await expect(liste.getByRole("row")).toHaveCount(zeilen);
});

test("Pauschalen: Fahrt übernimmt beim Wechsel des Jahres das Vorgabedatum des neuen Jahres", async () => {
  await go("/pauschalen");
  const neu = page.getByRole("region", { name: "Pauschale eintragen" });
  await pickOption(neu.getByRole("combobox", { name: "Art der Pauschale" }), "Fahrt");
  const fahrt = neu.getByRole("form", { name: "Fahrt mit dem Privatfahrzeug" });
  await page
    .getByRole("navigation", { name: "Jahr wählen" })
    .getByLabel("Jahr", { exact: true })
    .selectOption(String(YEAR - 1));
  await expect(page.getByRole("heading", { name: `Pauschalen ${YEAR - 1}`, level: 1 })).toBeVisible();
  await expect(fahrt.getByLabel("Datum", { exact: true })).toHaveValue(`31.12.${YEAR - 1}`);
});

test("Pauschalen: Entfernungspauschale für Wege zur Betriebsstätte und Storno (#895)", async () => {
  await go("/pauschalen");
  const neu = page.getByRole("region", { name: "Pauschale eintragen" });
  await pickOption(neu.getByRole("combobox", { name: "Art der Pauschale" }), "Wege zur Betriebsstätte");
  const wege = neu.getByRole("form", { name: "Wege zwischen Wohnung und Betriebsstätte" });
  await wege.getByLabel("Tage an der Betriebsstätte", { exact: true }).fill("15");
  // Mit Komma wie bei „Fahrt“: 12,5 km zählen als 12 volle Kilometer, nicht als 125
  await wege.getByLabel("Kilometer einfach", { exact: true }).fill("12,5");
  // Ohne Betriebsstätte bleibt „Buchen“ bedienbar; der Druck schreibt den Fehler ans Feld und setzt den Fokus dorthin (DESIGN.md, Gesperrte Knöpfe)
  const betriebsstaette = wege.getByLabel("Betriebsstätte", { exact: true });
  await wege.getByRole("button", { name: "68,40 € buchen" }).click();
  await expect(betriebsstaette).toBeFocused();
  await expect(betriebsstaette).toHaveAttribute("aria-invalid", "true");
  await expect(betriebsstaette).toHaveAccessibleDescription("Trag die Betriebsstätte ein.");
  await betriebsstaette.fill("Praxis Musterstadt");
  await expect(betriebsstaette).not.toHaveAttribute("aria-invalid");
  // ab 2026 0,38 € je Kilometer: 15 Tage × 12 km
  await wege.getByRole("button", { name: "68,40 € buchen" }).click();
  await expect(neu.getByRole("status")).toHaveText("Entfernungspauschale über 68,40 € gebucht.");

  const liste = page.getByRole("region", { name: /^Eingetragen in/ });
  const zeile = liste.getByRole("row").filter({ hasText: "Praxis Musterstadt" });
  await expect(zeile).toHaveCount(1);
  await zeile.getByRole("button", { name: "Stornieren" }).click();
  // Der Monat mit Jahr, dazu Betriebsstätte, Tage und Kilometer wie bei der Buchung
  await faktenZeigen(page, "Monat", "Betriebsstätte", "Angaben", "Betrag");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Praxis Musterstadt");
  await expect(dialog).toContainText("15 Tage × 12 km einfache Entfernung");
  await expect(dialog.locator("dd").first()).toHaveText(/^[A-ZÄÖÜ][a-zä]+ \d{4}$/);
  await bestaetigen(page, "Stornieren");
  await expect(zeile.getByText("Storniert", { exact: true })).toBeVisible();
});

// #2391: Die Jahrespauschale ermäßigt sich je vollem Monat ohne Mittelpunkt; welche das sind, steht erst am Jahresende
// fest. Vor dem 31.12. des Jahres steht deshalb statt des Formulars der Grund. 2100 liegt immer davor; dass 2025 das
// Formular zeigt, prüft der Test der Monats-Kästchen.
test("Pauschalen: Jahrespauschale Arbeitszimmer erst ab dem 31.12. des Jahres", async () => {
  await go("/pauschalen?jahr=2100");
  const spaet = page.getByRole("region", { name: "Pauschale eintragen" });
  await pickOption(spaet.getByRole("combobox", { name: "Art der Pauschale" }), "Arbeitszimmer (Jahr)");
  await expect(
    spaet.getByText(
      "Die Jahrespauschale 2100 kannst du ab dem 31.12.2100 buchen. Erst dann steht fest, in welchen Monaten das Arbeitszimmer der Mittelpunkt deiner Arbeit war.",
    ),
  ).toBeVisible();
  await expect(spaet.getByRole("form", { name: "Jahrespauschale Arbeitszimmer" })).toHaveCount(0);
});

// #3000: Der Feldname hing per `htmlFor` am ersten Kästchen, es hieß „Monate mit Mittelpunkt Januar“, und die Gruppe hatte
// keinen Namen. Jetzt benennt die Gruppe sich selbst (FieldGroup), jedes Kästchen heißt nur wie sein Monat, und der Fehler
// steht an der Gruppe; der Fokus geht aufs erste Kästchen, weil das fieldset selbst keinen nimmt.
test("Pauschalen: Monats-Kästchen der Jahrespauschale tragen ihren eigenen Namen (#3000)", async () => {
  await go("/pauschalen?jahr=2025");
  const neu = page.getByRole("region", { name: "Pauschale eintragen" });
  await pickOption(neu.getByRole("combobox", { name: "Art der Pauschale" }), "Arbeitszimmer (Jahr)");
  const formular = neu.getByRole("form", { name: "Jahrespauschale Arbeitszimmer" });

  const monate = formular.getByRole("group", { name: "Monate mit Mittelpunkt", exact: true });
  await expect(monate).toBeVisible();
  for (const name of MONTHS) await expect(monate.getByRole("checkbox", { name, exact: true })).toBeVisible();

  await formular.getByRole("button", { name: "Buchen" }).click();
  await expect(monate).toHaveAccessibleDescription("Wähl mindestens einen Monat mit Mittelpunkt.");
  const januar = monate.getByRole("checkbox", { name: "Januar", exact: true });
  await expect(januar).toBeFocused();
  // Der Fokus kommt hier vom Mausklick auf „Buchen“, da greift `:focus-visible` der Feldregel nicht; das Kästchen trägt
  // seinen Ring über `.monats-haken input:focus` (styles.css, DESIGN.md › Felder). Ohne die Regel steht `outlineStyle: none`.
  const ring = await januar.evaluate((el) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--accent)";
    el.parentElement?.append(probe);
    const akzent = getComputedStyle(probe).color;
    probe.remove();
    const stil = getComputedStyle(el);
    return { art: stil.outlineStyle, breite: stil.outlineWidth, abstand: stil.outlineOffset, farbe: stil.outlineColor, akzent };
  });
  expect(ring, "Ring am fokussierten Kästchen").toMatchObject({ art: "solid", breite: "2px", abstand: "-1px" });
  // Das Kästchen ist ein natives Kontrollkästchen: es malt mit `accent-color`, der Ring liegt als Kontur darüber
  expect(ring.farbe, "Ring in der Akzentfarbe").toBe(ring.akzent);
  // Der Ring gehört ums Kästchen, nicht um das Feld: `min-height: var(--control-h)` an `.field input` machte daraus einen
  // 13 × 40 px hohen Kasten, und die Kontur zog sich um ihn. Gemessen wird deshalb die Kastengröße selbst (#3059)
  const kasten = await januar.boundingBox();
  expect(kasten, "Kästchen ist messbar").not.toBeNull();
  expect({ breite: Math.round(kasten?.width ?? 0), hoehe: Math.round(kasten?.height ?? 0) }, "Größe des Kästchens in px").toEqual({ breite: 13, hoehe: 13 });
  // Die Klickfläche trägt die Zeile: `.monats-haken-feld` steht auf `min-height: var(--control-h)` (40px, auf Touchgeräten
  // 44px), damit ein Monat wie ein Eingabefeld zu treffen ist. Ohne die Zeile misst sie nur die 19px der Schrift (#3059)
  for (const feld of await monate.locator("label").all()) {
    await expect(feld).toHaveClass(/\bmonats-haken-feld\b/);
    expect((await feld.boundingBox())?.height ?? 0, "Höhe der Klickzeile in px").toBeGreaterThanOrEqual(40);
  }
});

// FieldGroup zeigt wie Field, was eine Regel an einer Eingabe darin meldet. „Was“ im Dialog der eingebauten Layouts hat immer
// eine Wahl; ohne sie und mit `required` steht die Gruppe für jede Pflichtgruppe von Optionsfeldern ohne Vorbelegung.
test("Eine Gruppe von Optionsfeldern meldet required an der Gruppe, der Fokus geht aufs Optionsfeld", async () => {
  await go("/einstellungen?bereich=gestaltung");
  await page.getByRole("region", { name: "Layouts", exact: true }).getByRole("button", { name: "Eingebautes Layout herunterladen" }).click();
  const dialog = page.getByRole("dialog", { name: "Eingebautes Layout herunterladen" });
  const was = dialog.getByRole("group", { name: "Was", exact: true });
  await was.getByRole("radio").evaluateAll((radios) => {
    for (const radio of radios as HTMLInputElement[]) {
      radio.checked = false;
      radio.required = true;
    }
  });
  await dialog.getByRole("button", { name: "Herunterladen" }).click();
  await expect(was).toHaveAccessibleDescription("Was fehlt.");
  await expect(was).toHaveAttribute("aria-invalid", "true");
  const erstes = was.getByRole("radio").first();
  await expect(erstes).toBeFocused();
  await expect(erstes).not.toHaveAttribute("aria-invalid");

  await was.getByRole("radio", { name: "Alle eingebauten Layouts" }).check();
  await expect(was).not.toHaveAttribute("aria-invalid");
  await expect(was).toHaveAccessibleDescription("");
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toHaveCount(0);
});

// Aus dem Review von #3103: Beim Absenden meldet `ungueltigeFelder` jede gültige Eingabe mit FELD_GUELTIG. Eine gültige neben
// den ungültigen Optionsfeldern derselben Gruppe darf deren Meldung nicht wegnehmen. Die zweite Eingabe gibt es in der App
// heute in keiner Gruppe, der Test baut sie dazu.
test("Eine gültige Eingabe neben ungültigen Optionsfeldern lässt die Meldung der Gruppe stehen", async () => {
  await go("/einstellungen?bereich=gestaltung");
  await page.getByRole("region", { name: "Layouts", exact: true }).getByRole("button", { name: "Eingebautes Layout herunterladen" }).click();
  const dialog = page.getByRole("dialog", { name: "Eingebautes Layout herunterladen" });
  const was = dialog.getByRole("group", { name: "Was", exact: true });
  await was.evaluate((fieldset) => {
    for (const radio of fieldset.querySelectorAll<HTMLInputElement>("input[type=radio]")) {
      radio.checked = false;
      radio.required = true;
    }
    const weitere = document.createElement("input");
    weitere.required = true;
    weitere.value = "ausgefüllt";
    weitere.setAttribute("aria-label", "Weitere Angabe");
    fieldset.querySelector("label.checkbox:last-of-type")?.after(weitere);
  });
  await dialog.getByRole("button", { name: "Herunterladen" }).click();
  await expect(was).toHaveAccessibleDescription("Was fehlt.");
  await expect(was).toHaveAttribute("aria-invalid", "true");
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toHaveCount(0);
});

test("Pauschalen: jede Art ohne axe-Verstöße, hell und dunkel, am Desktop und am Handy", async () => {
  // barrierefreiheit.spec.ts prüft /pauschalen nur mit der ersten Art; die übrigen Formulare erscheinen erst nach der Wahl
  const vorher = page.viewportSize();
  for (const modus of ["hell", "dunkel"]) {
    for (const viewport of [LAPTOP, { width: 320, height: 720 }]) {
      await page.setViewportSize(viewport);
      await page.evaluate((m) => localStorage.setItem("haben-modus", m), modus);
      await go("/pauschalen");
      const neu = page.getByRole("region", { name: "Pauschale eintragen" });
      for (const [art, formular] of [
        ["Homeoffice", "Homeoffice-Pauschale"],
        ["Fahrt", "Fahrt mit dem Privatfahrzeug"],
        ["Verpflegung", "Verpflegungsmehraufwand"],
        ["Wege zur Betriebsstätte", "Wege zwischen Wohnung und Betriebsstätte"],
      ] as const) {
        await pickOption(neu.getByRole("combobox", { name: "Art der Pauschale" }), art);
        await expect(neu.getByRole("form", { name: formular })).toBeVisible();
        const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
        expect(
          violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
          `${art}, ${modus}, ${viewport.width} px`,
        ).toEqual([]);
      }
    }
  }
  await page.evaluate(() => localStorage.setItem("haben-modus", "hell"));
  if (vorher) await page.setViewportSize(vorher);
});

test("Pauschalen: Homeoffice-Monat über die Monatsauswahl wählen (#928)", async () => {
  await go("/pauschalen");
  const homeoffice = page.getByRole("region", { name: "Pauschale eintragen" }).getByRole("form", { name: "Homeoffice-Pauschale" });
  const monat = homeoffice.getByLabel("Monat", { exact: true });
  await monat.click();
  const dialog = page.getByRole("dialog", { name: "Monat wählen" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Vorheriges Jahr" })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Nächstes Jahr" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(monat).toBeFocused();
  await monat.click();
  await dialog.getByRole("button", { name: `Januar ${YEAR}` }).click();
  await expect(dialog).toBeHidden();
  await expect(monat).toContainText(`Januar ${YEAR}`);
});

test("Monatsauswahl: Tab aus dem offenen Raster schließt es, statt das nächste Feld zu verdecken (#928)", async () => {
  await go("/pauschalen");
  const homeoffice = page.getByRole("region", { name: "Pauschale eintragen" }).getByRole("form", { name: "Homeoffice-Pauschale" });
  const monat = homeoffice.getByLabel("Monat", { exact: true });
  const tage = homeoffice.getByLabel("Tage im Homeoffice", { exact: true });
  await monat.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Monat wählen" });
  await expect(dialog).toBeVisible();
  // Durch Jahreswechsel und Monate bis ins nächste Feld
  for (let i = 0; i < 20 && !(await tage.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(tage).toBeFocused();
  await expect(dialog).toBeHidden();
});

test("Monatsauswahl: offenes Raster ohne axe-Verstöße, hell und dunkel, am Desktop und am Handy (#928)", async () => {
  const vorher = page.viewportSize();
  for (const modus of ["hell", "dunkel"]) {
    for (const viewport of [LAPTOP, { width: 320, height: 720 }]) {
      await page.setViewportSize(viewport);
      await page.evaluate((m) => localStorage.setItem("haben-modus", m), modus);
      await go("/pauschalen");
      const homeoffice = page.getByRole("region", { name: "Pauschale eintragen" }).getByRole("form", { name: "Homeoffice-Pauschale" });
      await homeoffice.getByLabel("Monat", { exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Monat wählen" });
      await expect(dialog).toBeVisible();
      const box = await dialog.boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= viewport.width, `${modus}, ${viewport.width} px im Bild`).toBe(true);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
      expect(
        violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
        `${modus}, ${viewport.width} px`,
      ).toEqual([]);
      await page.keyboard.press("Escape");
    }
  }
  await page.evaluate(() => localStorage.setItem("haben-modus", "hell"));
  if (vorher) await page.setViewportSize(vorher);
});

test("Jahreserklärung: Summen stehen offen, die Einzelzeilen in der Zeile zum Aufklappen, auch per Tastatur (#1253, #355)", async () => {
  await go(`/jahreserklaerung/${YEAR - 1}`);
  const ust = page.getByRole("region", { name: "Umsatzsteuererklärung", exact: true });
  const euer = page.getByRole("region", { name: "Anlage EÜR", exact: true });
  // Der Kopf des Abschnitts nennt die Summe, aufgeklappt stehen darin ihre Zeilen
  const umsatzsteuer = ust.locator("summary", { has: page.locator("#ust-zeilen") });
  await expect(umsatzsteuer).toContainText(/^(Umsatzsteuer|Überschuss).*€/);
  await expect(ust.getByRole("row", { name: /^Abschlusszahlung|^Erstattung/ })).toBeVisible();
  await expect(euer.locator("summary").filter({ hasText: "Betriebseinnahmen" })).toContainText("€");
  await expect(euer.getByRole("row", { name: /^Gewinn|^Verlust/ })).toBeVisible();
  // Zugeklappt: die Zeilen sind nicht zu sehen, der Knopf zum Aufklappen schon
  await expect(ust.getByRole("row", { name: /^Umsätze zu 19 %/ })).toBeHidden();
  await expect(euer.getByRole("row", { name: /^Entnahmen einschließlich/ })).toBeHidden();
  // Mit der Tastatur: Fokus auf die Summe, Enter klappt auf
  await umsatzsteuer.focus();
  await page.keyboard.press("Enter");
  await expect(ust.getByRole("row", { name: /^Umsätze zu 19 %/ })).toBeVisible();
  await expect(ust.getByRole("row", { name: /^Abziehbare Vorsteuer aus Rechnungen/ })).toBeVisible();
  await euer.locator("summary").filter({ hasText: "Entnahmen und Einlagen" }).click();
  await expect(euer.getByRole("row", { name: /^Entnahmen einschließlich/ })).toBeVisible();
});

test("Jahreserklärung: Berichtigung nach § 15a eintragen, sie ändert die Umsatzsteuer, und wieder entfernen (#3144)", async () => {
  const jahr = YEAR - 1;
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await go(`/jahreserklaerung/${jahr}`);
    const ust = page.getByRole("region", { name: "Umsatzsteuererklärung", exact: true });
    const steuer = ust.locator("summary", { has: page.locator("#ust-zeilen") });
    // Umsatzsteuer in Cent; der Überschuss steht ohne Vorzeichen
    const steuerCent = async () => {
      const text = (await steuer.textContent()) ?? "";
      const [, euro = "", cent = ""] = text.match(/([\d.]+),(\d{2})/) ?? [];
      return (text.startsWith("Überschuss") ? -1 : 1) * Number(`${euro}${cent}`.replaceAll(".", ""));
    };
    const vorher = await steuerCent();
    const details = ust.locator("details", { has: page.locator("summary", { hasText: "Berichtigung nach § 15a" }) });
    const block = details.locator("summary");
    await expect(block).toContainText("Keine");
    await block.click();
    await aufgeklappt(details);
    // axe sieht den Block erst aufgeklappt (barrierefreiheit.spec.ts prüft nur den geladenen Zustand)
    expect(await axeVerstoesse(page)).toEqual([]);
    const formular = ust.getByRole("form", { name: "Berichtigung nach § 15a" });
    const speichern = formular.getByRole("button", { name: "Berichtigung speichern" });

    // Leer: Meldungen am ersten Betrag, am Grund und an der Notiz, der Fokus auf dem ersten Betrag
    await speichern.click();
    await expect(formular.getByLabel("Nachträglich abziehbar, Grundstücke und Gebäude")).toBeFocused();
    await expect(formular.getByText("Trag mindestens einen Betrag ein, bei der Art, für die die Steuerberatung gerechnet hat.")).toBeVisible();
    await expect(formular.getByText("Wähle mindestens einen Grund.")).toBeVisible();
    // Pflichtfelder sagen es vor der Eingabe (DESIGN.md: required bleibt an den Feldern, Mindestlänge im Hinweis)
    await expect(formular.getByLabel("Notiz")).toHaveAttribute("required", "");
    await expect(formular.getByLabel("Notiz")).toHaveAccessibleDescription(/Mindestens 10 Zeichen/);
    expect(await axeVerstoesse(page)).toEqual([]);
    await formular.getByLabel("Zurückzuzahlen, Grundstücke und Gebäude").fill("22.250,00");
    await formular.getByLabel("Nachträglich abziehbar, Andere Wirtschaftsgüter und sonstige Leistungen").fill("1.200,00");
    await formular.getByLabel("Veräußerung").check();
    await formular.getByLabel("Andere Nutzungsänderung").check();
    await formular.getByLabel("Notiz").fill("Berechnung der Steuerberatung vom März");
    // „Andere Nutzungsänderung“ verlangt die Begründung, die an ELSTER geht
    await speichern.click();
    const begruendung = formular.getByLabel("Begründung für das Finanzamt");
    await expect(begruendung).toBeFocused();
    await begruendung.fill("Teilweise steuerfreie Vermietung ab Juli");
    await speichern.click();
    await expect(page.getByText("Berichtigung gespeichert.")).toBeVisible();

    // Zurückzuzahlen erhöht die Umsatzsteuer, nachträglich abziehbar mindert sie; beides steht in den Zeilen
    await expect.poll(steuerCent).toBe(vorher + 22_250_00 - 1_200_00);
    await expect(block).toContainText(/1\.200,00\s€ abziehbar, 22\.250,00\s€ zurückzuzahlen/);
    await steuer.click();
    await expect(ust.getByRole("row", { name: /^Zurückzuzahlende Vorsteuer \(§.15a UStG\)/ })).toContainText("22.250,00");
    await expect(ust.getByRole("row", { name: /^Nachträglich abziehbare Vorsteuer \(§.15a UStG\)/ })).toContainText("1.200,00");

    // Nach dem Neuladen steht der Block wieder zu, die Eingabe ist geblieben
    await page.reload();
    await warteAufHydrierung(page);
    await block.click();
    await aufgeklappt(details);
    await expect(formular.getByLabel("Zurückzuzahlen, Grundstücke und Gebäude")).toHaveValue("22.250,00");
    await expect(formular.getByLabel("Veräußerung")).toBeChecked();
    await expect(begruendung).toHaveValue("Teilweise steuerfreie Vermietung ab Juli");

    await formular.getByRole("button", { name: "Entfernen" }).click();
    const dialog = page.getByRole("dialog", { name: "Berichtigung nach § 15a entfernen?" });
    await expect(dialog).toContainText("22.250,00");
    await dialog.getByRole("button", { name: "Entfernen" }).click();
    await expect(page.getByText("Berichtigung entfernt.")).toBeVisible();
    await expect(block).toContainText("Keine");
    // Der Knopf „Entfernen“ ist weg; der Fokus geht auf „Berichtigung speichern“, nicht auf die Seite
    await expect(speichern).toBeFocused();
    await expect.poll(steuerCent).toBe(vorher);
    await expect(formular.getByLabel("Zurückzuzahlen, Grundstücke und Gebäude")).toHaveValue("");
    await expect(formular.getByRole("button", { name: "Entfernen" })).toHaveCount(0);
  } finally {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e-test', true)`;
      await tx`delete from input_tax_adjustments where year = ${jahr}`;
    });
    await sql.end();
  }
});

test("Jahreserklärung: der Name der Schalter zum Aufklappen enthält kein Pfeilzeichen (#1253)", async () => {
  await go(`/jahreserklaerung/${YEAR - 1}`);
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send("Accessibility.getFullAXTree");
  const namen = nodes.filter((n) => n.role?.value === "DisclosureTriangle").map((n) => String(n.name?.value));
  expect(namen.some((n) => n.includes("Betriebseinnahmen"))).toBe(true);
  expect(namen.filter((n) => n.includes("›"))).toEqual([]);
});

test("Jahreserklärung: je Erklärung eine Karte in der Reihenfolge der Abgabe, mit Ergebnis und Stand (#1253, #3383)", async () => {
  await go(`/jahreserklaerung/${YEAR - 1}`);
  await expect(page.locator(".tax-return").getByRole("heading", { level: 2 })).toHaveText(["Umsatzsteuer", "Anlage EÜR", "Einkommensteuer"]);
  await expect(page.locator(".tax-return-result")).toHaveText([/^(Abschlusszahlung|Erstattung): .*€$/, /^(Gewinn|Verlust): .*€$/, /^(Gewinn|Verlust): .*€$/]);
});

test("Jahreserklärung: der Status zeigt seine offenen Punkte beim Überfahren, ein Klick hält sie offen (#3383)", async () => {
  await go(`/jahreserklaerung/${YEAR - 1}`);
  const { knopf, punkte } = offenePunkte(page, "Für die Einkommensteuer");
  await expect(punkte).toBeHidden();
  await knopf.hover();
  await expect(punkte).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(punkte).toBeHidden();

  await knopf.click();
  await page.mouse.move(0, 0);
  await expect(knopf).toHaveAttribute("aria-expanded", "true");
  await expect(punkte).toContainText("alles andere trägst du in Mein ELSTER ein");
  // axe sieht das Popover erst offen (barrierefreiheit.spec.ts prüft nur den geladenen Zustand)
  expect(await axeVerstoesse(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(punkte).toBeHidden();
  await knopf.press("Enter");
  await expect(punkte).toBeVisible();
  // Klick daneben schließt
  await page.getByRole("heading", { level: 1 }).click();
  await expect(punkte).toBeHidden();
});

test("Abgabe vermerken bei niedrigem Fenster: Tab hält jedes Feld über der Knopfzeile, der Dialog selbst scrollt nicht (WCAG 2.4.11)", async () => {
  const jahr = YEAR - 1;
  for (const [breite, hoehe] of [
    [1280, 420],
    [375, 600],
  ] as const) {
    await page.setViewportSize({ width: breite, height: hoehe });
    await go(`/jahreserklaerung/${jahr}`);
    const dialog = await vermerkDialog(page, "euer", jahr);
    // Das Datumsfeld hat drei Tab-Stopps (Tag, Monat, Jahr); der Lauf beginnt beim Ticket
    await dialog.getByLabel("Transferticket", { exact: true }).focus();
    for (const name of ["Betrag", "Begründung", "Übermittlungsprotokoll (PDF, optional)"]) {
      await page.keyboard.press("Tab");
      const lage = await dialog.evaluate((d) => {
        const aktiv = document.activeElement as HTMLInputElement;
        // Der FilePicker versteckt sein <input type="file">; zu sehen ist der Knopf daneben
        const sichtbar = (aktiv.closest(".file-picker") ?? aktiv).getBoundingClientRect();
        return {
          label: aktiv.labels?.[0]?.textContent ?? aktiv.tagName,
          unten: sichtbar.bottom,
          knopfzeile: d.querySelector(":scope > form > .actions:last-child")!.getBoundingClientRect().top,
          dialogScroll: d.scrollTop,
        };
      });
      const wo = `${breite}×${hoehe}, ${name}`;
      expect(lage.label, wo).toBe(name);
      expect(lage.unten, `${wo}: hinter der Knopfzeile`).toBeLessThanOrEqual(lage.knopfzeile + 0.5);
      expect(lage.dialogScroll, `${wo}: der Dialog selbst scrollt`).toBe(0);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
  // Wie playwright.config.ts (chromium), damit die folgenden Tests im selben Fenster laufen
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("Formular-Dialog bei niedrigem Fenster: Beim Öffnen bleibt das erste Feld oben sichtbar, das Formular scrollt nicht (#880)", async () => {
  const jahr = YEAR - 1;
  await page.setViewportSize({ width: 1280, height: 420 });
  const pruefen = async (dialog: ReturnType<Page["getByRole"]>, erstesFeld: string) => {
    await expect(dialog).toBeVisible();
    // Chrome macht das scrollende Formular selbst fokussierbar, showModal() fokussiert dann das Formular, kein Feld.
    // Zwei Frames abwarten, damit ein Scrollen danach schon passiert ist
    const lage = await dialog.evaluate(async (d, feld) => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const form = d.querySelector(":scope > form") as HTMLElement;
      const label = [...d.querySelectorAll("label")].find((l) => l.textContent?.startsWith(feld))!;
      return {
        scrollTop: form.scrollTop,
        feldOben: label.getBoundingClientRect().top,
        formOben: form.getBoundingClientRect().top,
        scrollbar: form.scrollHeight > form.clientHeight,
        fokusAufFeld: label.control !== null && label.control === document.activeElement,
      };
    }, erstesFeld);
    expect(lage.scrollbar, `${erstesFeld}: das Formular muss scrollen, sonst prüft der Test nichts`).toBe(true);
    expect(lage.scrollTop, `${erstesFeld}: das Formular ist beim Öffnen schon gescrollt`).toBe(0);
    expect(lage.feldOben, `${erstesFeld}: liegt über dem oberen Rand`).toBeGreaterThanOrEqual(lage.formOben);
    // Der Fokus steht auf dem ersten Feld, nicht auf dem Formular als Scrollbereich
    expect(lage.fokusAufFeld, `${erstesFeld}: hat beim Öffnen den Fokus`).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  };
  await go(`/jahreserklaerung/${jahr}`);
  await pruefen(await vermerkDialog(page, "euer", jahr), "Tag der Abgabe");
  await go("/dauerbelege/neu");
  await neuenLieferantenOeffnen(page);
  await pruefen(page.getByRole("dialog", { name: "Neuen Lieferanten anlegen" }), "Name oder Firma");
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("Jahreserklärung: Abgabetag im Erklärungsjahr meldet das Feld, nicht erst der Server (Review #975)", async () => {
  const jahr = YEAR - 1;
  await go(`/jahreserklaerung/${jahr}`);
  const dialog = await vermerkDialog(page, "euer", jahr);
  // Alles stimmt bis auf den Tag: Er liegt im Erklärungsjahr, der Server nimmt erst ab dem 1. Januar des Folgejahres an (vermerk.ts)
  await dialog.getByLabel("Tag der Abgabe", { exact: true }).fill(`${jahr}-06-30`);
  await dialog.getByLabel("Transferticket", { exact: true }).fill("et9f3k2m7q1x");
  await dialog.getByLabel("Begründung", { exact: true }).fill("Anlage EÜR extern mit WISO abgegeben.");
  const haken = dialog.getByLabel("Abweichung geprüft und bewusst übernommen");
  if (await haken.count()) await haken.check();
  await dialog.getByRole("button", { name: "Vermerken", exact: true }).click();
  await expect(dialog.getByLabel("Tag der Abgabe", { exact: true })).toBeFocused();
  await expect(dialog.getByLabel("Tag der Abgabe", { exact: true })).toHaveAccessibleDescription(new RegExp(`01\\.01\\.${jahr + 1}`));
  await page.keyboard.press("Escape");
});

test("Jahreserklärung: im laufenden Jahr gibt es keinen Abgabetag: Neben dem Titel steht ab wann, Kopieren und Vermerken sind gesperrt (Review #975, Runde 2)", async () => {
  // Das Kalenderjahr, nicht YEAR: das rechnet in den ersten Wochen des Jahres im Vorjahr (daten.ts)
  const jahr = currentYear();
  await go(`/jahreserklaerung/${jahr}`);
  const abJahresende = `Läuft noch Abgabe ab 01.01.${jahr + 1}`;
  await expect(page.locator(".page-head")).toContainText(`Abgabe ab 01.01.${jahr + 1}`);
  for (const name of ["Umsatzsteuererklärung", "Anlage EÜR", "Für die Einkommensteuer"]) {
    const kopieren = page.getByRole("region", { name, exact: true }).getByRole("button", { name: "Für ELSTER kopieren" });
    await expect(kopieren).toBeDisabled();
    await expect(kopieren).toHaveAccessibleDescription(abJahresende);
  }
  const vermerken = await andererWeg(page, "euer", "Abgabe außerhalb von Haben vermerken");
  await expect(vermerken).toBeDisabled();
  await expect(vermerken).toContainText("Erst nach Ablauf des Jahres");
});

test("Jahreserklärung: Warnungen sperren „Für ELSTER kopieren“, der Status zählt sie und führt per Tastatur zur Behebung", async () => {
  await go(`/jahreserklaerung/${YEAR - 1}`);
  const { knopf, punkte } = offenePunkte(page, "Für die Einkommensteuer");
  await expect(knopf).toHaveAccessibleName(/^\d+ Warnung(en)? \(Offene Punkte: Für die Einkommensteuer\)$/);
  const anzahl = Number.parseInt((await knopf.textContent()) ?? "", 10);
  const kopieren = page.locator("#est").getByRole("button", { name: "Für ELSTER kopieren" });
  await expect(kopieren).toBeDisabled();
  await expect(kopieren).toHaveAccessibleDescription(anzahl === 1 ? "Gesperrt wegen einer Warnung." : `Gesperrt wegen ${anzahl} Warnungen.`);
  await knopf.focus();
  await page.keyboard.press("Enter");
  await expect(punkte.getByRole("status").filter({ hasText: "Warnung:" })).toHaveCount(anzahl);
  // Der nächste Tab-Stopp nach dem Status ist der Link, der die erste Warnung behebt
  await page.keyboard.press("Tab");
  await expect(punkte.getByRole("link").first()).toBeFocused();
  // Esc schließt und legt den Fokus zurück auf den Status
  await page.keyboard.press("Escape");
  await expect(punkte).toBeHidden();
  await expect(knopf).toBeFocused();
});

test("Jahreserklärung ohne eingerichtetes Senden: ein Knopf je Erklärung, Senden über ERiC im Dialog dahinter (#2114)", async () => {
  await go(`/jahreserklaerung/${YEAR - 1}`);
  for (const art of ["ust", "euer", "est"]) {
    const abgabe = page.locator(`#${art} .tax-return-submission`);
    await expect(abgabe.getByRole("button", { name: "Für ELSTER kopieren" }), art).toHaveCount(1);
    await expect(abgabe.getByLabel("Zertifikats-PIN").filter({ visible: true }), art).toHaveCount(0);
    await expect(abgabe.getByRole("button", { name: "Nur prüfen" }).filter({ visible: true }), art).toHaveCount(0);
  }
  // Die Einkommensteuererklärung sendet und vermerkt Haben nicht (#2739): kein Menü
  await expect(page.locator("#est").getByRole("button", { name: "Andere Wege der Abgabe" })).toHaveCount(0);
  // Im Dialog steht das simulierte Senden wie bisher da
  await (await andererWeg(page, "ust", "Über ERiC senden")).click();
  const dialog = page.getByRole("dialog", { name: "Umsatzsteuererklärung über ERiC senden" });
  await expect(dialog.getByRole("link", { name: "ERiC einrichten" })).toHaveAttribute("href", "/einstellungen?bereich=elster");
  await expect(dialog.getByLabel("Zertifikats-PIN")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Nur prüfen" })).toBeVisible();
  expect(await axeVerstoesse(page)).toEqual([]);
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toBeHidden();
});

test("Jahreserklärung: Abgabe außerhalb von Haben vermerken, mit Protokoll und ohne zweiten Vermerk", async () => {
  const jahr = YEAR - 1;
  await go(`/jahreserklaerung/${jahr}`);
  const ust = page.getByRole("region", { name: "Umsatzsteuererklärung", exact: true });
  // Die Karte traegt Formular und Jahr im Namen, weil sie auf der Seite zweimal vorkommt (USt und EÜR)
  const karte = vermerkKarte(page, "ust", jahr);
  const dialog = await vermerkDialog(page, "ust", jahr);
  await randImDialog(dialog, [dialog.getByLabel("Transferticket", { exact: true }), dialog.getByRole("button", { name: "Vermerken", exact: true })]);
  // Leer abgeschickt: Fehler am Transferticket, der Fokus dort, der Dialog bleibt offen (DESIGN.md, Gesperrte Knöpfe)
  await dialog.getByRole("button", { name: "Vermerken", exact: true }).click();
  await expect(dialog.getByLabel("Transferticket", { exact: true })).toBeFocused();
  await expect(dialog.getByLabel("Transferticket", { exact: true })).toHaveAccessibleDescription(/Trag das Transferticket aus dem Übermittlungsprotokoll ein/);
  await expect(dialog.getByLabel("Begründung", { exact: true })).toHaveAccessibleDescription(/Trag eine Begründung mit mindestens 10 Zeichen ein\./);
  // Der Abgabetag liegt im Folgejahr: eine Jahreserklärung kann nicht vor dem Jahresende abgegeben werden
  await dialog.getByLabel("Tag der Abgabe", { exact: true }).fill(`${jahr + 1}-01-02`);
  await dialog.getByLabel("Transferticket", { exact: true }).fill("et9f3k2m7q1x");
  await dialog.getByLabel("Betrag", { exact: true }).fill("0,00");
  await dialog.getByLabel("Begründung", { exact: true }).fill("Umsatzsteuererklärung extern mit WISO abgegeben.");
  const protokollFeld = dialog.locator(".field", { has: page.getByText("Übermittlungsprotokoll (PDF, optional)", { exact: true }) });
  const protokollDialog = await filePickerPruefen(page, protokollFeld, "Übermittlungsprotokoll");
  await protokollDialog.setFiles({
    name: "Uebermittlungsprotokoll.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n% Übermittlungsprotokoll\n%%EOF\n"),
  });
  // Weicht der Betrag vom gerechneten Wert ab, verlangt der Dialog eine ausdrueckliche Bestaetigung
  const haken = dialog.getByLabel("Abweichung geprüft und bewusst übernommen");
  if (await haken.count()) await haken.check();
  await dialog.getByRole("button", { name: "Vermerken", exact: true }).click();

  // Danach gilt die Erklärung als abgegeben: der Status nennt den Tag, das Ergebnis den Betrag, der Vermerk Weg und Ticket (#871)
  const status = ust.locator(".tax-return-head");
  await expect(status).toContainText(`Abgegeben am 02.01.${jahr + 1}`);
  await expect(karte).toContainText("Außerhalb von Haben");
  await expect(karte).toContainText("et9f3k2m7q1x");
  // Kein zweiter Vermerk und nichts mehr zum Kopieren oder Übermitteln (#1080)
  await expect(ust.locator(".tax-return-submission").getByRole("button")).toHaveCount(0);
  // Begründung und Protokoll stehen offen darunter, nichts zum Aufklappen (#355)
  await expect(karte.getByText("Umsatzsteuererklärung extern mit WISO abgegeben.")).toBeVisible();
  await expect(karte.locator("details, summary")).toHaveCount(0);
  const protokollLink = karte.getByRole("link", { name: /Übermittlungsprotokoll/ });
  await expect(protokollLink).toBeVisible();
  const protokoll = await page.request.get((await protokollLink.getAttribute("href"))!);
  expect(protokoll.headers()["content-type"]).toContain("application/pdf");

  // Auch nach dem Neuladen bleibt der Vermerk stehen
  await go(`/jahreserklaerung/${jahr}`);
  await expect(status).toContainText(`Abgegeben am 02.01.${jahr + 1}`);
});

test("Jahreserklärung: Nach dem Vermerk mit abweichendem Betrag steht der Hinweis auf die Abweichung da (#2114)", async () => {
  const jahr = YEAR - 2;
  await go(`/jahreserklaerung/${jahr}`);
  const karte = vermerkKarte(page, "ust", jahr);
  const dialog = await vermerkDialog(page, "ust", jahr);
  await dialog.getByLabel("Tag der Abgabe", { exact: true }).fill(`${jahr + 1}-03-02`);
  await dialog.getByLabel("Transferticket", { exact: true }).fill("et9f3k2m7q2y");
  // Ein Betrag, den Haben nicht gerechnet hat: Der Dialog verlangt die Bestätigung, der Server meldet die Abweichung
  await dialog.getByLabel("Betrag", { exact: true }).fill("987.654,32");
  await dialog.getByLabel("Abweichung geprüft und bewusst übernommen").check();
  await dialog.getByLabel("Begründung", { exact: true }).fill("Umsatzsteuererklärung extern mit WISO abgegeben.");
  await dialog.getByRole("button", { name: "Vermerken", exact: true }).click();
  await expect(page.locator("#ust .tax-return-result")).toContainText("987.654,32");
  await expect(karte).toContainText("Haben rechnet");
  await expect(karte.getByRole("status").filter({ hasText: "weicht vom gerechneten Wert" })).toBeVisible();
});

test("Zeilenwerte aus dem Übermittlungsprotokoll ersetzen Habens Rechnung (#997)", async () => {
  await go(`/jahreserklaerung/${YEAR - 1}`);

  // Der Durchlauf hat die Anlage EÜR weiter oben schon vermerkt; ohne Vermerk gäbe es keine Erklärung, zu
  // der Zeilen gehören können. Falls nicht, hier anlegen.
  if (!(await vermerkKarte(page, "euer", YEAR - 1).isVisible())) {
    const dialog = await vermerkDialog(page, "euer", YEAR - 1);
    await dialog.getByLabel("Transferticket").fill("ABC123456789");
    await dialog.getByLabel("Begründung").fill("Anlage EÜR außerhalb von Haben mit WISO abgegeben.");
    // Der Betrag bleibt der aus den Buchungen gerechnete, damit keine Abweichung bestätigt werden muss
    await dialog.getByRole("button", { name: "Vermerken" }).click();
  }

  // Die Maske der Anlage EÜR, nicht die der Umsatzsteuer: nur dort steht die Gewinnzeile
  const erfassen = page
    .locator("details", { hasText: "Zeilenwerte aus dem Übermittlungsprotokoll" })
    .filter({ has: page.getByLabel("Steuerpflichtiger Gewinn / Verlust (gewinn)") })
    .last();
  await expect(erfassen).toBeVisible({ timeout: 15_000 });
  await erfassen.locator("summary").first().click();
  // Der Knopf zum Speichern steht unten im Block, im Teil, den das Aufgleiten zuletzt freigibt (#3001)
  await aufgeklappt(erfassen);
  await erfassen.getByLabel("Steuerpflichtiger Gewinn / Verlust (gewinn)").fill("1.234,56");
  // Ein nicht lesbarer Wert: Meldung am Feld, Fokus dort, nichts gespeichert, die Eingaben bleiben (#1270)
  const ausgaben = erfassen.getByLabel("Summe der Betriebsausgaben (ausgaben)");
  await ausgaben.fill("12€50");
  await erfassen.getByRole("button", { name: "Zeilenwerte speichern" }).click();
  await expect(erfassen.getByText("Trag den Betrag der Zeile ein, etwa 1.234,56, oder lass das Feld leer.")).toBeVisible();
  await expect(ausgaben).toBeFocused();
  await expect(erfassen.getByLabel("Steuerpflichtiger Gewinn / Verlust (gewinn)")).toHaveValue("1.234,56");
  await expect(page.getByText("Diese Zahlen stammen aus dem Übermittlungsprotokoll", { exact: false })).toHaveCount(0);
  await ausgaben.fill("");
  await erfassen.getByRole("button", { name: "Zeilenwerte speichern" }).click();

  // Die erklärten Werte ersetzen Habens Rechnung und nennen ihre Herkunft
  await expect(page.getByText("Diese Zahlen stammen aus dem Übermittlungsprotokoll", { exact: false })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#euer").getByRole("row", { name: /^Steuerpflichtiger Gewinn/ })).toContainText("1.234,56\u00a0€");
  // Das Protokoll nennt einen anderen Gewinn als der Vermerk: ein Hinweis, auch wenn die Erklärung schon abgegeben ist
  const { knopf, punkte } = offenePunkte(page, "Anlage EÜR");
  await knopf.click();
  await expect(punkte).toContainText("1.234,56\u00a0€, der Vermerk nennt");
  await page.keyboard.press("Escape");

  // Habens Rechnung bleibt stehen, und die Maske nimmt die noch fehlenden Zeilen auf (Review zu #997).
  // Vorher verschwand beides, sobald eine Zeile gespeichert war.
  await expect(page.getByText("Habens Rechnung aus den Buchungen", { exact: false }).first()).toBeVisible();
  const nachtragen = page.locator("details", { hasText: "Zeilenwerte aus dem Übermittlungsprotokoll" }).filter({ hasText: "Zeilen offen" }).first();
  await expect(nachtragen).toBeVisible();
  await nachtragen.locator("summary").first().click();
  await expect(nachtragen.getByLabel("Vereinnahmte Umsatzsteuer sowie Umsatzsteuer auf unentgeltliche Wertabgaben (vereinnahmteUst)")).toBeVisible();
});

// #484: Das Feld KOST1 erscheint erst, wenn es KOST1-Kostenstellen gibt; die Kostenstelle steht an der Aufwandszeile
test("Pauschalen: KOST1 am Homeoffice in Liste und Journal", async () => {
  await go("/pauschalen?jahr=2024");
  await expect(page.getByRole("region", { name: "Pauschale eintragen" }).getByLabel("Kostenstelle", { exact: true })).toHaveCount(0);
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e-pauschale-kost', true)`;
      await tx`insert into cost_centers (dimension, code, name, created_by) values ('kost1', 'BETRIEB_A', 'Betrieb A', 'e2e-pauschale-kost')`;
    });
    await go("/pauschalen?jahr=2024");
    const neu = page.getByRole("region", { name: "Pauschale eintragen" });
    await pickOption(neu.getByLabel("Kostenstelle", { exact: true }), "BETRIEB_A Betrieb A");
    const homeoffice = neu.getByRole("form", { name: "Homeoffice-Pauschale" });
    await homeoffice.getByLabel("Tage im Homeoffice", { exact: true }).fill("6");
    await homeoffice.getByRole("button", { name: "36,00\u00a0€ buchen" }).click();
    await expect(neu.getByRole("status")).toHaveText("Homeoffice-Pauschale über 36,00\u00a0€ gebucht.");

    const liste = page.getByRole("region", { name: /^Eingetragen in/ });
    await expect(liste.getByRole("columnheader", { name: "KOST1" })).toBeVisible();
    await expect(liste.getByRole("row").filter({ hasText: "Homeoffice" })).toContainText("BETRIEB_A");
    const zeilen =
      await sql`select l.kost1 from journal_lines l join pauschalen p on p.journal_entry_id = l.entry_id where p.date between '2024-01-01' and '2024-12-31' order by l.debit desc`;
    expect(zeilen.map((z) => z.kost1)).toEqual(["BETRIEB_A", null]);
  } finally {
    await sql.end();
  }
});

test("Seiten mit den Daten dieses Abschnitts ohne axe-Verstöße", async () => {
  await ohneAxeVerstoesse(page, ["/pauschalen", "/finanzamt", "/fristen", "/einstellungen?bereich=elster"]);
  // Mit hinterlegtem Zertifikat; barrierefreiheit.spec.ts sieht die Seite ohne
  await kontrasteInThemes(page, ["/einstellungen?bereich=elster"]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});
