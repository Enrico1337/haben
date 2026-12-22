import { expect, type Locator, type Page, test } from "@playwright/test";
import type postgres from "postgres";
import { testClient } from "../src/server/test-db-client.ts";
import { BASE, expectClosed, ISSUER, providerLogin, startSso } from "./sso-helfer.ts";
import { abgearbeitet, gehe, warteAufHydrierung } from "./warten.ts";

const status = (page: Page) => page.getByTestId("sso-erneuern-status");
const writes = (page: Page) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname.startsWith("/_serverFn/")) requests.push(request.url());
  });
  return requests;
};

async function providerControl(page: Page, data: { auto?: boolean; hold?: boolean }) {
  const response = await page.request.post(`${ISSUER}/__test/control`, { data });
  expect(response.ok()).toBe(true);
}

async function releaseProvider(page: Page) {
  const response = await page.request.post(`${ISSUER}/__test/release`);
  expect(response.ok()).toBe(true);
}

async function expectHeld(page: Page) {
  await expect
    .poll(async () => {
      const response = await page.request.get(`${ISSUER}/__test/state`);
      const state: unknown = await response.json();
      if (!state || typeof state !== "object" || !("held" in state) || typeof state.held !== "number") throw new Error("Ungültiger Anbieterzustand");
      return state.held;
    })
    .toBe(1);
}

async function blockPopup(page: Page, blocked: boolean) {
  await page.evaluate((value) => {
    const w = window as Window & { originalOpen?: typeof window.open };
    if (value) {
      w.originalOpen = window.open;
      window.open = () => null;
    } else {
      window.open = w.originalOpen!;
    }
  }, blocked);
}

let sql: postgres.Sql;
let identities = 0;
let card: Locator;
let submit: Locator;
let marker: string;

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000);
  sql = testClient(process.env.E2E_DATABASE_URL!, { max: 1, onnotice: () => {} });
  const email = `sso-status-${++identities}@example.de`;
  const reset = await page.request.post(`${ISSUER}/__test/reset`);
  expect(reset.ok()).toBe(true);
  await page.goto("/login", { timeout: 120_000 });
  await warteAufHydrierung(page);
  await startSso(page, "Mit Test-SSO anmelden");
  await providerLogin(page, email, "haben-inhaber");
  await page.waitForURL(`${BASE}/`);
  await providerControl(page, { auto: true });
  await gehe(page, "/einstellungen?bereich=ki");
  const enabled = page.getByLabel("Zugang für KI-Assistenten und API einschalten");
  if (!(await enabled.isChecked())) await enabled.click();
  await expect(enabled).toBeChecked();
  card = page.getByRole("region", { name: "API-Tokens", exact: true });
  marker = `SSO-STATUS-${identities}`;
  await card.getByLabel("Name", { exact: true }).fill(marker);
  await card.getByRole("group", { name: "Kontakte" }).getByRole("button", { name: "Lesen" }).click();
  submit = card.getByRole("button", { name: "Token anlegen", exact: true });
  await sql`update session set sso_expires_at = now() - interval '1 second' where user_id = (select id from "user" where email = ${email})`;
});

test.afterEach(async ({ page }) => {
  try {
    await page.request.post(`${ISSUER}/__test/reset`);
  } finally {
    await sql.end();
  }
});

test.afterAll(async ({ request }) => {
  await request.post(`${ISSUER}/__test/reset`);
});

test("Token: Fehler bleibt sichtbar, Sperre schweigt nicht und Schließen fokussiert den Inhalt", async ({ page }) => {
  const attempts = writes(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await blockPopup(page, true);
  await submit.focus();
  await page.keyboard.press("Enter");
  await abgearbeitet(page);
  await expect(status(page)).toBeInViewport();
  await expect(page.locator("#inhalt")).toBeFocused();
  await expect(status(page).getByRole("button", { name: "Anmeldung erneuern", exact: true })).toBeVisible();
  expect(attempts).toHaveLength(1);
  await status(page).getByRole("button", { name: "Hinweis schließen", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).not.toBeVisible();
  await expect(page.locator("#inhalt")).toBeFocused();
  await submit.focus();
  await page.keyboard.press("Enter");
  await abgearbeitet(page);
  await expect(status(page)).toBeInViewport();
  await expect(page.locator("#inhalt")).toBeFocused();
  expect(attempts).toHaveLength(1);
  await blockPopup(page, false);
  const popupPromise = page.waitForEvent("popup");
  await status(page).getByRole("button", { name: "Anmeldung erneuern", exact: true }).click();
  await expectClosed(await popupPromise);
  await expect(status(page)).toContainText("Anmeldung erneuert. Führe den Vorgang jetzt erneut aus.");
  await expect(status(page)).toBeInViewport();
  await status(page).getByRole("button", { name: "Hinweis schließen", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#inhalt")).toBeFocused();
  await submit.click();
  await expect(card.getByLabel(`Token für „${marker}“ (wird nur jetzt angezeigt)`)).toBeVisible();
  expect(attempts).toHaveLength(2);
});

test("Token: automatischer Abschluss fokussiert nach dem Verschwinden des Status den Inhalt", async ({ page }) => {
  await providerControl(page, { hold: true });
  const popupPromise = page.waitForEvent("popup");
  await submit.focus();
  await page.keyboard.press("Enter");
  const popup = await popupPromise;
  await expectHeld(page);
  await status(page).getByRole("button", { name: "Anmeldefenster erneut öffnen", exact: true }).focus();
  await releaseProvider(page);
  await expectClosed(popup);
  await expect(status(page)).not.toBeVisible();
  await expect(page.locator("#inhalt")).toBeFocused();
  await expect(card.getByLabel(`Token für „${marker}“ (wird nur jetzt angezeigt)`)).toBeVisible();
});
