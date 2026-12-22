import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { testClient } from "../src/server/test-db-client.ts";
import { spawn } from "node:child_process";
import { serverEnvironment } from "./server-env.ts";
import { abgearbeitet, gehe, warteAufHydrierung, warteAufSeite } from "./warten.ts";
import { BASE, providerLogin, startSso } from "./sso-helfer.ts";

/*
 * SSO-Modus im Browser (playwright.sso-only.config.ts): Ersteinrichtung nur durch die Inhaber-Gruppe, automatische
 * Anlage der Steuerberatung, reine Zugangsübersicht, alte Direktlinks, Gruppenentzug und erneute Prüfung nach Ablauf.
 */

async function capture(page: Page, view: string) {
  const output = process.env.SSO_ONLY_SCREENSHOT_DIR;
  if (!output) return;
  await mkdir(output, { recursive: true });
  const original = page.viewportSize();
  // Wie die Auswahl unten in der Navigation: Modus im Browser speichern, Seite neu laden (nur GET-Seiten)
  for (const [scheme, modus] of [
    ["light", "hell"],
    ["dark", "dunkel"],
  ] as const) {
    await page.evaluate((m) => localStorage.setItem("haben-modus", m), modus);
    await page.reload();
    await warteAufHydrierung(page);
    for (const [size, viewport] of [
      ["desktop", { width: 1280, height: 900 }],
      ["handy", { width: 375, height: 812 }],
    ] as const) {
      await page.setViewportSize(viewport);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${output}/${view}-${scheme}-${size}.png`, fullPage: true, animations: "disabled" });
    }
  }
  await page.evaluate(() => localStorage.setItem("haben-modus", "hell"));
  if (original) await page.setViewportSize(original);
}

/**
 * Kalte Kompilierung des Dev-Servers (langsames Dateisystem im Container) blendet sonst Vites Fehlerhinweis ein. Die
 * Seiten einmal vorab laden; der eigentliche Durchlauf sieht danach nur noch fertige Module.
 */
async function warmUp(page: Page) {
  for (const path of ["/setup", "/login", "/einladung/vorwaermen", "/einstellungen", "/steuerberatung"]) {
    await page.goto(path, { timeout: 120_000 });
    await warteAufHydrierung(page);
  }
}

async function noAxeViolations(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

test("SSO-Modus: Einrichtung, automatische Anlage, Zugänge, Gruppenentzug und erneute Prüfung", async ({ page, browser }) => {
  const sql = testClient(process.env.E2E_DATABASE_URL!);
  const kanzlei = await browser.newContext();
  const guest = await kanzlei.newPage();
  test.setTimeout(300_000);
  try {
    await warmUp(page);
    // Neue Instanz: Einrichtung nur über SSO, ohne Code, Passwort oder Passkey
    await gehe(page, "/login");
    await expect(page).toHaveURL(/\/setup$/);
    await expect(page.getByRole("button", { name: "Mit Test-SSO einrichten" })).toBeVisible();
    await expect(page.getByLabel(/Einrichtungscode|Passwort|E-Mail/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Passkey|Passwort/ })).toHaveCount(0);
    await noAxeViolations(page);
    await capture(page, "sso-setup");

    // Die Steuerberatung kann die Instanz nicht erstmals einrichten
    await gehe(guest, `${BASE}/setup`);
    await startSso(guest, "Mit Test-SSO einrichten");
    await providerLogin(guest, "kanzlei@example.de", "haben-steuerberatung");
    await guest.waitForURL(/\/setup\?sso=nicht-eingerichtet/);
    await expect(guest.getByRole("alert")).toContainText("noch nicht eingerichtet");
    await noAxeViolations(guest);
    await capture(guest, "sso-setup-abgewiesen");

    // Der Inhaber richtet ein
    await startSso(page, "Mit Test-SSO einrichten");
    await providerLogin(page, "inhaberin@example.de", "familie, haben-inhaber");
    await page.waitForURL(`${BASE}/`);

    // Danach entsteht die Steuerberatung ohne Einladung bei der ersten Anmeldung
    await gehe(guest, `${BASE}/login`);
    await expect(guest.getByRole("button", { name: /Passkey|Passwort/ })).toHaveCount(0);
    await expect(guest.getByLabel(/Passwort|E-Mail/)).toHaveCount(0);
    await noAxeViolations(guest);
    await capture(guest, "sso-login");
    await startSso(guest, "Mit Test-SSO anmelden");
    await providerLogin(guest, "kanzlei@example.de", "haben-steuerberatung");
    await guest.waitForURL(`${BASE}/steuerberatung`);
    await warteAufSeite(guest);
    await expect(guest.getByRole("region", { name: "Passkeys" })).toHaveCount(0);
    await expect(guest.getByRole("link", { name: /Sicherheit/ })).toHaveCount(0);
    await noAxeViolations(guest);
    await capture(guest, "sso-steuerberatung");

    // Zugänge: nur ansehen, alte Sicherheitslinks führen dorthin
    await gehe(page, "/einstellungen?bereich=sicherheit");
    await expect(page).toHaveURL(/bereich=zugaenge/);
    const navigation = page.getByRole("navigation", { name: "Bereiche der Einstellungen" });
    await expect(navigation.getByRole("link", { name: /^Sicherheit/ })).toHaveCount(0);
    await expect(navigation.getByRole("link", { name: /^Zugänge/ })).toBeVisible();
    const zugaenge = page.getByRole("region", { name: "Zugänge" });
    await expect(zugaenge).toContainText("kanzlei@example.de");
    await expect(zugaenge).toContainText("inhaberin@example.de");
    await expect(zugaenge).toContainText("in Test-SSO über die Gruppen");
    await expect(page.getByRole("button", { name: /Sperren|Freigeben|Entfernen|Einladungslink/ })).toHaveCount(0);
    await expect(page.getByLabel("Bezeichnung")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Passkeys" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Passwort ändern" })).toHaveCount(0);
    await noAxeViolations(page);
    await capture(page, "sso-zugaenge");

    // Alte Einladungslinks verraten nichts
    const anonym = await browser.newContext();
    const fremd = await anonym.newPage();
    await gehe(fremd, `${BASE}/einladung/alter-link-ohne-bedeutung`);
    await expect(fremd.getByRole("heading", { name: "Einladungen nicht verfügbar" })).toBeVisible();
    await expect(fremd.getByLabel(/Passwort|Name/)).toHaveCount(0);
    await noAxeViolations(fremd);
    await capture(fremd, "sso-einladung");

    // Gruppenentzug: die nächste Anmeldung (anderes Gerät) wird abgewiesen, die laufende Sitzung endet mit
    await gehe(fremd, `${BASE}/login`);
    await startSso(fremd, "Mit Test-SSO anmelden");
    await providerLogin(fremd, "kanzlei@example.de", "familie");
    await fremd.waitForURL(/\/login\?sso=gruppe/);
    await expect(fremd.getByRole("alert")).toContainText("in Test-SSO keiner Haben-Gruppe");
    await noAxeViolations(fremd);
    await capture(fremd, "sso-gruppe-entzogen");
    await anonym.close();
    const [sessions] = await sql`select count(*)::int as n from session s join "user" u on u.id = s.user_id where u.email = 'kanzlei@example.de'`;
    expect(sessions!.n).toBe(0);
    // Die beendete Sitzung führt nicht mehr in die App, sondern zur erneuten Prüfung beim Anbieter (#2048)
    // Landet beim Anbieter, nicht in Haben: kein Warten auf die Hydrierung
    await guest.goto(`${BASE}/steuerberatung`);
    await expect(guest.getByRole("heading", { name: "Testanbieter" })).toBeVisible();
    await expect(guest).not.toHaveURL(new RegExp(`^${BASE}/`));
    await page.reload();
    await warteAufHydrierung(page);
    await expect(page.getByRole("region", { name: "Zugänge" })).toContainText("Kein Zugang");

    // Abgelaufene Berechtigung (#2048): Die Anmeldung startet von selbst und kehrt auf dieselbe Seite zurück
    const ablaufen = () =>
      sql`update session set sso_expires_at = now() - interval '1 second' where user_id = (select id from "user" where email = 'inhaberin@example.de')`;
    const anmeldungen: string[] = [];
    const mitzaehlen = (anfrage: { url: () => string }) => {
      if (new URL(anfrage.url()).pathname.startsWith("/api/auth/sign-in")) anmeldungen.push(anfrage.url());
    };
    page.on("request", mitzaehlen);
    await ablaufen();
    await page.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.201" });
    // Leitet zum Anbieter weiter; providerLogin wartet auf dessen Formular
    await page.goto("/einstellungen?bereich=zugaenge");
    await providerLogin(page, "inhaberin@example.de", "haben-inhaber");
    await page.waitForURL(`${BASE}/einstellungen?bereich=zugaenge`);
    expect(anmeldungen).toHaveLength(1);

    // Gilt die neue Sitzung gleich wieder nicht, keine Schleife: innerhalb einer Minute bleibt es bei der Anmeldeseite.
    // Nach gehe ist sie hydriert; eine Schleife hätte die Anmeldung beim Anbieter dann schon gestartet.
    await ablaufen();
    await gehe(page, "/einstellungen?bereich=zugaenge");
    await abgearbeitet(page);
    page.off("request", mitzaehlen);
    expect(anmeldungen).toHaveLength(1);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("button", { name: "Mit Test-SSO anmelden" })).toBeVisible();
    await startSso(page, "Mit Test-SSO anmelden");
    await providerLogin(page, "inhaberin@example.de", "haben-inhaber");
    await page.waitForURL(`${BASE}/einstellungen?bereich=zugaenge`);

    // Nach Ablauf bleibt eine Navigation, die nur die Suche ändert, ohne Anfrage auf der Seite; der nächste Seitenwechsel
    // startet die Anmeldung von selbst und kehrt auf die neue Seite zurück (#2250). Ein eigener Tab: Die Sperre gegen eine
    // Schleife (einmal je Minute) gilt je Tab, und der Tab oben hat die Anmeldung eben erst gestartet
    const tab = await page.context().newPage();
    await gehe(tab, "/einstellungen?bereich=zugaenge");
    await abgearbeitet(tab);
    const anfragen: string[] = [];
    tab.on("request", (anfrage) => {
      const pfad = new URL(anfrage.url()).pathname;
      if (pfad.startsWith("/_serverFn/") || pfad.startsWith("/api/auth/")) anfragen.push(pfad);
    });
    await ablaufen();
    await tab.getByRole("navigation", { name: "Bereiche der Einstellungen" }).getByRole("link", { name: "Persönliche Angaben" }).click();
    await expect(tab).toHaveURL(/bereich=persoenlich/);
    await abgearbeitet(tab);
    expect(anfragen).toEqual([]);
    await tab.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.202" });
    await tab.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Übersicht", exact: true }).click();
    await providerLogin(tab, "inhaberin@example.de", "haben-inhaber");
    await tab.waitForURL(`${BASE}/`);
    await tab.close();

    expect(await sql`select id from account where provider_id <> 'oidc'`).toHaveLength(0);
    expect(await sql`select id from passkey`).toHaveLength(0);
    expect(await sql`select id from account where access_token is not null or refresh_token is not null or id_token is not null`).toHaveLength(0);
  } finally {
    await kanzlei.close();
    await sql.end();
  }
});

test("SSO: API/MCP und Kalender nach Herabstufung übernehmen und reaktivieren", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await gehe(page, `${BASE}/login`);
  await startSso(page, "Mit Test-SSO anmelden");
  await providerLogin(page, "token-a@example.de", "haben-inhaber");
  await page.waitForURL(`${BASE}/`);
  await gehe(page, `${BASE}/einstellungen?bereich=ki`);
  const enabled = page.getByLabel("Zugang für KI-Assistenten und API einschalten");
  if (!(await enabled.isChecked())) await enabled.click();
  await expect(enabled).toBeChecked();
  const card = page.getByRole("region", { name: "API-Tokens", exact: true });
  await card.getByLabel("Name", { exact: true }).fill("Automation");
  await card.getByRole("group", { name: "Kontakte" }).getByRole("button", { name: "Lesen" }).click();
  await card.getByRole("button", { name: "Token anlegen", exact: true }).click();
  const secret = await card.getByLabel("Token für „Automation“ (wird nur jetzt angezeigt)").inputValue();
  await page.reload();
  await warteAufHydrierung(page);
  await capture(page, "tokens-aktiv-nachher");
  await gehe(page, `${BASE}/fristen`);
  await page.getByRole("button", { name: "Kalender-Abo einrichten", exact: true }).click();
  const calendarUrl = await page.getByLabel("Abo-Link").inputValue();
  await page.reload();
  await warteAufHydrierung(page);

  const other = await browser.newContext();
  const owner = await other.newPage();
  try {
    await gehe(owner, `${BASE}/login`);
    await startSso(owner, "Mit Test-SSO anmelden");
    await providerLogin(owner, "token-b@example.de", "haben-inhaber");
    await owner.waitForURL(`${BASE}/`);
    // Andere geprüfte Anmeldung derselben Identität: neue Rolle entzieht die alte Sitzung und deaktiviert Tokens.
    const changed = await browser.newContext();
    try {
      const login = await changed.newPage();
      await gehe(login, `${BASE}/login`);
      await startSso(login, "Mit Test-SSO anmelden");
      await providerLogin(login, "token-a@example.de", "haben-steuerberatung");
      await login.waitForURL(`${BASE}/steuerberatung`);
    } finally {
      await changed.close();
    }
    const access = () =>
      owner.evaluate(
        async ({ token, url }) => {
          const headers = { authorization: `Bearer ${token}` };
          return [
            (await fetch("/api/v1/kontakte", { headers })).status,
            (
              await fetch("/api/mcp", {
                method: "POST",
                headers: { ...headers, "content-type": "application/json", accept: "application/json, text/event-stream" },
                body: JSON.stringify({
                  jsonrpc: "2.0",
                  id: 1,
                  method: "initialize",
                  params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "E2E", version: "1" } },
                }),
              })
            ).status,
            (await fetch(url)).status,
          ];
        },
        { token: secret, url: calendarUrl },
      );
    expect(await access()).toEqual([401, 401, 404]);
    await gehe(owner, `${BASE}/einstellungen?bereich=ki`);
    await expect(owner.getByText("Inhaberrolle entzogen", { exact: false })).toBeVisible();
    await noAxeViolations(owner);
    await capture(owner, "tokens-deaktiviert-nachher");
    await owner.getByRole("button", { name: "Übernehmen und reaktivieren", exact: true }).click();
    await owner.getByRole("dialog").getByRole("button", { name: "Übernehmen und reaktivieren", exact: true }).click();
    await expect(owner.getByText("Verantwortlich: token-b", { exact: true })).toBeVisible();
    await capture(owner, "tokens-uebernommen-nachher");
    await gehe(owner, `${BASE}/fristen`);
    await expect(owner.getByRole("status")).toContainText("Kalender-Abo deaktiviert");
    await expect(owner.getByRole("button", { name: "Abo beenden", exact: true })).toBeVisible();
    await noAxeViolations(owner);
    await capture(owner, "kalender-deaktiviert-nachher");
    await owner.getByRole("button", { name: "Übernehmen und reaktivieren", exact: true }).click();
    await owner.getByRole("dialog").getByRole("button", { name: "Übernehmen und reaktivieren", exact: true }).click();
    await expect(owner.getByText("Kalender-Abo übernommen und reaktiviert.")).toBeVisible();
    await expect(owner.getByRole("button", { name: "Kalender-Abo", exact: true })).toBeVisible();
    await capture(owner, "kalender-uebernommen-nachher");
    expect(await access()).toEqual([200, 200, 200]);
  } finally {
    await other.close();
  }
});

test("Produktionsserver beendet sich bei fehlgeschlagener Datenbank-Startprüfung", async () => {
  test.skip(!process.env.E2E_SERVER_COMMAND, "Nur gegen den Produktionsbuild");
  const child = spawn("bun", [".output/server/index.mjs"], {
    env: serverEnvironment({
      ...process.env,
      DATABASE_URL: "postgres://test@127.0.0.1:1/startup_failure",
      BETTER_AUTH_URL: BASE,
      BETTER_AUTH_SECRET: "x".repeat(32),
      HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      OIDC_ONLY: "false",
      PORT: "3298",
    }),
    stdio: "ignore",
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const code = await Promise.race([
      new Promise<number | null>((resolve) => child.once("exit", resolve)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Server beendet sich nicht")), 15_000);
      }),
    ]);
    expect(code).not.toBe(0);
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) child.kill("SIGTERM");
  }
});
