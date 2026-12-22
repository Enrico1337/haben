import { expect, type Page, test } from "@playwright/test";
import type postgres from "postgres";
import { testClient } from "../src/server/test-db-client.ts";
import { receiptJpeg } from "./belegbild.ts";
import { BASE, expectClosed, ISSUER, providerLogin, startSso } from "./sso-helfer.ts";
import { abgearbeitet, gehe, warteAufHydrierung, warteAufSeite } from "./warten.ts";
import { bezeichnungFeld } from "./positionen.ts";

const status = (page: Page) => page.getByTestId("sso-erneuern-status");
const writes = (page: Page) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname.startsWith("/_serverFn/")) requests.push(request.url());
  });
  return requests;
};

async function providerControl(page: Page, data: { auto?: boolean; hold?: boolean; failNext?: boolean; unreachable?: boolean }) {
  const response = await page.request.post(`${ISSUER}/__test/control`, { data });
  expect(response.ok()).toBe(true);
}

async function providerSession(page: Page, email: string, groups: string[]) {
  const response = await page.request.post(`${ISSUER}/__test/session`, { data: { email, groups } });
  expect(response.ok()).toBe(true);
}

async function releaseProvider(page: Page) {
  const response = await page.request.post(`${ISSUER}/__test/release`);
  expect(response.ok()).toBe(true);
}

async function expectHeld(page: Page, count = 1) {
  await expect
    .poll(async () => {
      const response = await page.request.get(`${ISSUER}/__test/state`);
      const state: unknown = await response.json();
      if (!state || typeof state !== "object" || !("held" in state) || typeof state.held !== "number") throw new Error("Ungültiger Anbieterzustand");
      return state.held;
    })
    .toBe(count);
}

let sql: postgres.Sql;
let identities = 0;
let email: string;

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000);
  sql = testClient(process.env.E2E_DATABASE_URL!, { max: 1, onnotice: () => {} });
  email = `sso-formular-${++identities}@example.de`;
  const reset = await page.request.post(`${ISSUER}/__test/reset`);
  expect(reset.ok()).toBe(true);
  await page.goto("/login", { timeout: 120_000 });
  await warteAufHydrierung(page);
  await startSso(page, "Mit Test-SSO anmelden");
  await providerLogin(page, email, "haben-inhaber");
  await page.waitForURL(`${BASE}/`);
  // Die interaktive Erstanmeldung hat eine Anbieter-Sitzung hinterlassen; nur dieser Testlauf nutzt sie automatisch.
  await providerControl(page, { auto: true });
});

test.afterEach(async ({ page }) => {
  try {
    await page.request.post(`${ISSUER}/__test/reset`);
  } finally {
    await sql.end();
  }
});

test.afterAll(async ({ request }) => {
  // Auch nach einem abgebrochenen Test darf kein Hold/Auto-Login in das Firmenportal-Projekt hineinwirken.
  await request.post(`${ISSUER}/__test/reset`);
});

async function expireSession() {
  await sql`update session set sso_expires_at = now() - interval '1 second' where user_id = (select id from "user" where email = ${email})`;
}

async function auditSeq() {
  const [row] = await sql`select coalesce(max(seq), 0)::int as seq from audit_log`;
  return row!.seq;
}

async function createInvoiceDraft(page: Page) {
  await gehe(page, "/rechnungen/neu");
  await bezeichnungFeld(page, 1).fill("Ausgangsentwurf");
  await page.getByLabel("Menge Position 1").fill("1");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("10");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.waitForURL(/\/rechnungen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
}

async function openTokenForm(page: Page) {
  await gehe(page, "/einstellungen?bereich=ki");
  const enabled = page.getByLabel("Zugang für KI-Assistenten und API einschalten");
  if (!(await enabled.isChecked())) await enabled.click();
  await expect(enabled).toBeChecked();
  return page.getByRole("region", { name: "API-Tokens", exact: true });
}

async function prepareToken(page: Page) {
  const card = await openTokenForm(page);
  const marker = `SSO-TOKEN-${identities}`;
  await card.getByLabel("Name", { exact: true }).fill(marker);
  await card.getByRole("group", { name: "Kontakte" }).getByRole("button", { name: "Lesen" }).click();
  return { card, marker };
}

test("Beleg: gehaltene Anbieter-Autorisierung schreibt nichts, Freigabe wiederholt genau einmal ohne Interaktion", async ({ page, browser }) => {
  const marker = `SSO-BELEG-${identities}`;
  // Ein neuer Beleg ist kaum höher als das Fenster, und der Klick auf den angehefteten Knopf scrollt ein Stück zurück:
  // Bei 720 px stünde die Seite danach schon ganz oben, und der Test könnte nicht sehen, ob sie ihre Stelle hält
  await page.setViewportSize({ width: 1280, height: 480 });
  await gehe(page, "/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: `${marker}.jpg`, mimeType: "image/jpeg", buffer: await receiptJpeg(browser, marker) }]);
  await expect(page.getByText(`${marker}.jpg: abgelegt.`)).toBeVisible();
  await page.getByRole("link", { name: new RegExp(`${marker}\\.jpg`) }).click();
  await page.waitForURL(/\/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  const duplicateCheck = page.waitForResponse(
    (response) => response.ok() && response.request().method() === "POST" && new URL(response.url()).pathname.startsWith("/_serverFn/"),
  );
  await page.getByLabel("Lieferant", { exact: true }).fill("SSO Testlieferant");
  await page.getByLabel("Rechnungsnummer").fill(marker);
  await duplicateCheck;
  const url = page.url();
  const saveButton = page.locator(".page-head").getByRole("button", { name: "Speichern" });
  await page.evaluate(() => {
    (window as Window & { ssoE2eMarker?: string }).ssoE2eMarker = "Hauptfenster bleibt erhalten";
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await saveButton.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => window.scrollY);
  expect(scroll).toBeGreaterThan(0);
  await expireSession();
  await providerControl(page, { hold: true });
  const beforeAudit = await auditSeq();
  const attempts = writes(page);
  let authentications = 0;
  const popupPromise = page.waitForEvent("popup");
  await saveButton.click();
  const popup = await popupPromise;
  popup.on("request", (request) => {
    if (new URL(request.url()).pathname === "/authenticate") authentications += 1;
  });
  await expectHeld(page);
  await expect(status(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Anmeldefenster erneut öffnen" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Abbrechen", exact: true })).toBeVisible();
  expect(page.url()).toBe(url);
  await expect(page.getByLabel("Rechnungsnummer")).toHaveValue(marker);
  expect(
    await page.evaluate(() => {
      const w = window as Window & { ssoE2eMarker?: string };
      return w.ssoE2eMarker;
    }),
  ).toBe("Hauptfenster bleibt erhalten");
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await auditSeq()).toBe(beforeAudit);
  expect(await sql`select id from documents where invoice_number = ${marker}`).toHaveLength(0);
  expect(attempts).toHaveLength(1);

  const saved = page.waitForResponse(
    (response) => response.ok() && response.request().method() === "POST" && new URL(response.url()).pathname.startsWith("/_serverFn/"),
  );
  await releaseProvider(page);
  await saved;
  await expect(status(page)).not.toBeVisible();
  expect(page.url()).toBe(url);
  expect(authentications).toBe(0);
  expect(attempts).toHaveLength(2);
  await expect.poll(async () => (await sql`select id from documents where invoice_number = ${marker}`).length).toBe(1);
  expect(await sql`select id from audit_log where table_name = 'documents' and new_value->>'invoice_number' = ${marker}`).toHaveLength(1);
});

test("Rechnungsentwurf: bestehende Anbieter-Anmeldung erneuert ohne Interaktion und navigiert nicht", async ({ page }) => {
  await createInvoiceDraft(page);
  const marker = `SSO-RECHNUNG-${identities}`;
  const description = bezeichnungFeld(page, 1);
  await description.fill(marker);
  const url = page.url();
  await expireSession();
  await providerControl(page, { hold: true });
  const beforeAudit = await auditSeq();
  const attempts = writes(page);
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  const popup = await popupPromise;
  await expectHeld(page);
  expect(page.url()).toBe(url);
  expect(await auditSeq()).toBe(beforeAudit);
  await releaseProvider(page);
  await expectClosed(popup);
  await expect(status(page)).not.toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Entwurf gespeichert." })).toBeVisible();
  expect(page.url()).toBe(url);
  await expect(description).toHaveValue(marker);
  expect(attempts).toHaveLength(2);
  expect(await sql`select id from invoice_lines where description = ${marker}`).toHaveLength(1);
  expect(await sql`select id from audit_log where table_name = 'invoice_lines' and new_value->>'description' = ${marker}`).toHaveLength(1);
});

test("Token: bestehende Anbieter-Anmeldung erneuert ohne Interaktion und legt genau ein Token an", async ({ page }) => {
  const { card, marker } = await prepareToken(page);
  const url = page.url();
  await expireSession();
  await providerControl(page, { hold: true });
  const beforeAudit = await auditSeq();
  const attempts = writes(page);
  const popupPromise = page.waitForEvent("popup");
  await card.getByRole("button", { name: "Token anlegen", exact: true }).click();
  const popup = await popupPromise;
  await expectHeld(page);
  expect(attempts).toHaveLength(1);
  expect(await auditSeq()).toBe(beforeAudit);
  expect(await sql`select id from mcp_tokens where name = ${marker}`).toHaveLength(0);
  await expect(card.getByLabel("Name", { exact: true })).toHaveValue(marker);
  await releaseProvider(page);
  await expectClosed(popup);
  await expect(card.getByLabel(`Token für „${marker}“ (wird nur jetzt angezeigt)`)).toBeVisible();
  expect(page.url()).toBe(url);
  expect(attempts).toHaveLength(2);
  const [token] = await sql`select id from mcp_tokens where name = ${marker}`;
  expect(token).toBeDefined();
  expect(await sql`select id from token_events where token_id = ${token!.id}`).toHaveLength(1);
});

test("Token: nicht erreichbarer Anbieter erhält das Formular und wiederholt nicht", async ({ page }) => {
  const { card, marker } = await prepareToken(page);
  await expireSession();
  await providerControl(page, { unreachable: true });
  const attempts = writes(page);
  const popupPromise = page.waitForEvent("popup");
  await card.getByRole("button", { name: "Token anlegen", exact: true }).click();
  const popup = await popupPromise;
  await expect(status(page).getByRole("button", { name: "Abbrechen", exact: true })).toBeVisible();
  expect(attempts).toHaveLength(1);
  expect(await sql`select id from mcp_tokens where name = ${marker}`).toHaveLength(0);
  await expect(card.getByLabel("Name", { exact: true })).toHaveValue(marker);
  await status(page).getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expectClosed(popup);
  await abgearbeitet(page);
  await expect(status(page).getByRole("button", { name: "Anmeldung erneuern", exact: true })).toBeVisible();
  expect(attempts).toHaveLength(1);
  expect(await sql`select id from mcp_tokens where name = ${marker}`).toHaveLength(0);
  await expect(card.getByLabel("Name", { exact: true })).toHaveValue(marker);
  expect(page.context().pages()).toHaveLength(1);
});

test("Token: Abbrechen über den Haben-Status verwirft nur die Wiederholung und erhält das Formular", async ({ page }) => {
  const { card, marker } = await prepareToken(page);
  await expireSession();
  await providerControl(page, { hold: true });
  const beforeAudit = await auditSeq();
  const attempts = writes(page);
  const popupPromise = page.waitForEvent("popup");
  await card.getByRole("button", { name: "Token anlegen", exact: true }).click();
  const popup = await popupPromise;
  await expectHeld(page);
  await status(page).getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expectClosed(popup);
  await releaseProvider(page);
  await abgearbeitet(page);
  expect(attempts).toHaveLength(1);
  expect(await auditSeq()).toBe(beforeAudit);
  expect(await sql`select id from mcp_tokens where name = ${marker}`).toHaveLength(0);
  await expect(card.getByLabel("Name", { exact: true })).toHaveValue(marker);
});

test("Token: blockiertes Popup erneuert erst auf ausdrücklichen Klick und sendet erst die Originalaktion erneut", async ({ page }) => {
  const { card, marker } = await prepareToken(page);
  await expireSession();
  await page.evaluate(() => {
    const w = window as Window & { originalOpen?: typeof window.open };
    w.originalOpen = window.open;
    window.open = () => null;
  });
  const attempts = writes(page);
  await card.getByRole("button", { name: "Token anlegen", exact: true }).click();
  await expect(status(page).getByRole("button", { name: "Anmeldung erneuern", exact: true })).toBeVisible();
  await abgearbeitet(page);
  expect(attempts).toHaveLength(1);
  expect(await sql`select id from mcp_tokens where name = ${marker}`).toHaveLength(0);
  await page.evaluate(() => {
    const w = window as Window & { originalOpen?: typeof window.open };
    window.open = w.originalOpen!;
  });
  const popupPromise = page.waitForEvent("popup");
  await status(page).getByRole("button", { name: "Anmeldung erneuern", exact: true }).click();
  const renewedPopup = await popupPromise;
  await expectClosed(renewedPopup);
  await expect(status(page)).toContainText("Anmeldung erneuert. Führe den Vorgang jetzt erneut aus.");
  expect(attempts).toHaveLength(1);
  expect(await sql`select id from mcp_tokens where name = ${marker}`).toHaveLength(0);
  await status(page).getByRole("button", { name: "Hinweis schließen", exact: true }).click();
  await card.getByRole("button", { name: "Token anlegen", exact: true }).click();
  await expect(card.getByLabel(`Token für „${marker}“ (wird nur jetzt angezeigt)`)).toBeVisible();
  expect(attempts).toHaveLength(2);
  const [token] = await sql`select id from mcp_tokens where name = ${marker}`;
  expect(token).toBeDefined();
  expect(await sql`select id from token_events where token_id = ${token!.id}`).toHaveLength(1);
});

test("Token: Anbieterstart schlägt fehl; nur erneuern, ausdrücklich erneut absenden", async ({ page }) => {
  const { card, marker } = await prepareToken(page);
  await expireSession();
  await providerControl(page, { failNext: true });
  const attempts = writes(page);
  const popupPromise = page.waitForEvent("popup");
  await card.getByRole("button", { name: "Token anlegen", exact: true }).click();
  const failedPopup = await popupPromise;
  await expectClosed(failedPopup);
  await expect(status(page).getByRole("button", { name: "Anmeldung erneuern", exact: true })).toBeVisible();
  expect(attempts).toHaveLength(1);
  expect(await sql`select id from mcp_tokens where name = ${marker}`).toHaveLength(0);
  const popupPromiseRetry = page.waitForEvent("popup");
  await status(page).getByRole("button", { name: "Anmeldung erneuern", exact: true }).click();
  const renewedPopup = await popupPromiseRetry;
  await expectClosed(renewedPopup);
  await expect(status(page)).toContainText("Anmeldung erneuert. Führe den Vorgang jetzt erneut aus.");
  expect(attempts).toHaveLength(1);
  await status(page).getByRole("button", { name: "Hinweis schließen", exact: true }).click();
  await card.getByRole("button", { name: "Token anlegen", exact: true }).click();
  await expect(card.getByLabel(`Token für „${marker}“ (wird nur jetzt angezeigt)`)).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(await sql`select id from mcp_tokens where name = ${marker}`).toHaveLength(1);
});

for (const scenario of [
  { name: "anderes Konto", email: "sso-formular-fremd@example.de", groups: ["haben-inhaber"] },
  { name: "andere Rolle", email: "", groups: ["haben-steuerberatung"] },
])
  test(`Token: ${scenario.name} löst keine automatische Wiederholung aus`, async ({ page }) => {
    const { card, marker } = await prepareToken(page);
    await expireSession();
    await providerSession(page, scenario.email || email, scenario.groups);
    const attempts = writes(page);
    const popupPromise = page.waitForEvent("popup");
    await card.getByRole("button", { name: "Token anlegen", exact: true }).click();
    await popupPromise;
    await expect(status(page)).toBeVisible();
    await expect(status(page).getByRole("button", { name: "Anmeldung erneuern", exact: true })).toHaveCount(0);
    await abgearbeitet(page);
    expect(attempts).toHaveLength(1);
    expect(await sql`select id from mcp_tokens where name = ${marker}`).toHaveLength(0);
  });

test("Token: Gruppenverweigerung erlaubt ausdrückliche Erneuerung und ausdrückliches erneutes Absenden", async ({ page }) => {
  const { card, marker } = await prepareToken(page);
  await expireSession();
  await providerSession(page, email, ["familie"]);
  const attempts = writes(page);
  const popupPromise = page.waitForEvent("popup");
  await card.getByRole("button", { name: "Token anlegen", exact: true }).click();
  await popupPromise;
  await expect(status(page).getByRole("button", { name: "Anmeldung erneuern", exact: true })).toBeVisible();
  await abgearbeitet(page);
  expect(attempts).toHaveLength(1);
  expect(await sql`select id from mcp_tokens where name = ${marker}`).toHaveLength(0);
  await providerSession(page, email, ["haben-inhaber"]);
  const retryPromise = page.waitForEvent("popup");
  await status(page).getByRole("button", { name: "Anmeldung erneuern", exact: true }).click();
  const renewedPopup = await retryPromise;
  await expectClosed(renewedPopup);
  await expect(status(page)).toContainText("Anmeldung erneuert. Führe den Vorgang jetzt erneut aus.");
  expect(attempts).toHaveLength(1);
  await status(page).getByRole("button", { name: "Hinweis schließen", exact: true }).click();
  await card.getByRole("button", { name: "Token anlegen", exact: true }).click();
  await expect(card.getByLabel(`Token für „${marker}“ (wird nur jetzt angezeigt)`)).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(await sql`select id from mcp_tokens where name = ${marker}`).toHaveLength(1);
});

test("Rechnungsentwurf: echte Schreibantwort als allgemeine 401 wird nicht wiederholt und bleibt genau eine DB-Wirkung", async ({ page }) => {
  await createInvoiceDraft(page);
  const marker = `SSO-GENERIC-${identities}`;
  const description = bezeichnungFeld(page, 1);
  await description.fill(marker);
  const url = page.url();
  const attempts = writes(page);
  let intercepted = 0;
  await page.route("**/_serverFn/**", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    intercepted += 1;
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    // Kein x-haben-sso-vorab: Der Fach-Handler hat bereits geschrieben; der Client darf dies nicht wiederholen.
    await route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"unauthorized"}' });
  });
  const rejected = page.waitForResponse((response) => response.status() === 401 && response.request().method() === "POST");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await rejected;
  await abgearbeitet(page);
  expect(intercepted).toBe(1);
  expect(attempts).toHaveLength(1);
  expect(page.context().pages()).toHaveLength(1);
  await expect(status(page)).toHaveCount(0);
  expect(page.url()).toBe(url);
  await expect(description).toHaveValue(marker);
  expect(await sql`select id from invoice_lines where description = ${marker}`).toHaveLength(1);
  expect(await sql`select id from audit_log where table_name = 'invoice_lines' and new_value->>'description' = ${marker}`).toHaveLength(1);
});
