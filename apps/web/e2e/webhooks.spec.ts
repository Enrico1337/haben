import { createHmac } from "node:crypto";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { axeVerstoesse } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

/*
 * Webhooks in Einstellungen → KI-Assistenten und API (#3186): in der Karte anlegen, das Secret einmal sehen, ein
 * signiertes Testereignis an einen Empfänger hier im Test schicken, pausieren und löschen; ein Webhook, den ein Token
 * über die API anlegt, steht mit dem Namen des Tokens da. Welche Aktion welches Ereignis meldet, Wiederholungen und
 * Protokoll prüfen webhooks.test.ts und ereignisstellen.test.ts gegen Postgres.
 */

test.use({ storageState: SESSION });
test.describe.configure({ mode: "serial" });

const empfangen: { headers: IncomingHttpHeaders; body: string }[] = [];
let server: Server;
let adresse = "";

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const teile: Buffer[] = [];
    req.on("data", (teil: Buffer) => teile.push(teil));
    req.on("end", () => {
      empfangen.push({ headers: req.headers, body: Buffer.concat(teile).toString("utf8") });
      res.end("ok");
    });
  });
  await new Promise<void>((fertig) => server.listen(0, "127.0.0.1", fertig));
  adresse = `http://127.0.0.1:${(server.address() as AddressInfo).port}/haben`;
});

test.afterAll(async () => {
  await new Promise((fertig) => server.close(fertig));
});

test("Webhook anlegen, signiert testen, pausieren und löschen", async ({ page }) => {
  await gehe(page, "/einstellungen?bereich=ki");
  const zugang = page.getByLabel("Zugang für KI-Assistenten und API einschalten");
  if (!(await zugang.isChecked())) await zugang.click();
  await expect(zugang).toBeChecked();
  const karte = page.getByRole("region", { name: "Webhooks" });
  const form = karte.getByRole("form", { name: "Neuer Webhook" });

  // Ohne Ereignis legt die Karte nichts an
  await form.getByLabel("Adresse").fill(adresse);
  await form.getByRole("button", { name: "Webhook anlegen" }).click();
  await expect(karte.getByText("Mindestens ein Ereignis wählen.")).toBeVisible();

  await form.getByLabel("Wofür (optional)").fill("E2E-Empfänger");
  await form.getByRole("checkbox", { name: /rechnung\.bezahlt/ }).check();
  await form.getByRole("button", { name: "Webhook anlegen" }).click();
  const secret = await karte.getByLabel(/Secret für/).inputValue();
  expect(secret).toMatch(/^whsec_/);
  const zeile = karte.locator(".history-row", { hasText: "E2E-Empfänger" });
  await expect(zeile.getByText("Aktiv")).toBeVisible();
  await expect(zeile.getByText("Ereignisse: Rechnung vollständig bezahlt")).toBeVisible();
  await expect(zeile.getByText(/In den Einstellungen angelegt/)).toBeVisible();
  expect(await axeVerstoesse(page)).toEqual([]);

  // Das Testereignis kommt signiert an; geprüft wie in docs/api.md beschrieben
  await zeile.getByRole("button", { name: "Test senden" }).click();
  await expect(karte.getByText("Zugestellt (HTTP 200).")).toBeVisible();
  const [test] = empfangen;
  const { "webhook-id": id, "webhook-timestamp": zeit, "webhook-signature": signatur } = test!.headers;
  const schluessel = Buffer.from(secret.slice("whsec_".length), "base64");
  expect(signatur).toBe(`v1,${createHmac("sha256", schluessel).update(`${id}.${zeit}.${test!.body}`).digest("base64")}`);
  expect(JSON.parse(test!.body)).toMatchObject({ type: "webhook.test" });

  // Nach dem Neuladen ist das Secret weg
  await page.reload();
  await expect(karte.getByLabel(/Secret für/)).toHaveCount(0);

  await zeile.getByRole("button", { name: "Pausieren" }).click();
  await expect(zeile.getByText("Pausiert")).toBeVisible();
  await zeile.getByRole("button", { name: "Fortsetzen" }).click();
  await expect(zeile.getByText("Aktiv")).toBeVisible();

  await zeile.getByRole("button", { name: "Löschen" }).click();
  const dialog = page.getByRole("dialog", { name: "Webhook löschen?" });
  await dialog.getByRole("button", { name: "Löschen" }).click();
  await expect(karte.getByText("Webhook gelöscht.")).toBeVisible();
  await expect(zeile).toHaveCount(0);
});

test("Ein über die API angelegter Webhook steht mit dem Namen seines Tokens da", async ({ page }) => {
  await gehe(page, "/einstellungen?bereich=ki");
  const tokenForm = page.getByRole("form", { name: "Neues Token" });
  const rechte = tokenForm.getByRole("group", { name: "Rechte" });
  await tokenForm.getByLabel("Name").fill("n8n-E2E");
  await rechte.getByRole("group", { name: "KI-Assistent (MCP)" }).getByRole("button", { name: "Aus" }).click();
  await rechte.getByRole("group", { name: "Kontakte" }).getByRole("button", { name: "Lesen" }).click();
  await rechte.getByText("Weitere Rechte").click();
  await rechte.getByRole("checkbox", { name: /webhooks:verwalten/ }).check();
  await tokenForm.getByRole("button", { name: "Token anlegen" }).click();
  const auth = { Authorization: `Bearer ${await page.getByLabel(/Token für „n8n-E2E“/).inputValue()}` };

  // Ohne Leserecht für Rechnungen kein Abo auf Rechnungen
  const abgelehnt = await page.request.post("/api/v1/webhooks", { headers: auth, data: { url: adresse, events: ["rechnung.bezahlt"] } });
  expect(abgelehnt.status()).toBe(403);
  const angelegt = await page.request.post("/api/v1/webhooks", {
    headers: auth,
    data: { url: adresse, events: ["kontakt.angelegt"], description: "n8n: neue Kunden" },
  });
  expect(angelegt.status()).toBe(201);
  const { id } = (await angelegt.json()) as { id: string };

  await page.reload();
  const zeile = page.getByRole("region", { name: "Webhooks" }).locator(".history-row", { hasText: "n8n: neue Kunden" });
  await expect(zeile.getByText(/Angelegt über das API-Token „n8n-E2E“/)).toBeVisible();

  // Aufräumen über die API, wie es ein Trigger beim Deaktivieren tut
  expect((await page.request.delete(`/api/v1/webhooks/${id}`, { headers: auth })).status()).toBe(204);
  await page.reload();
  await expect(zeile).toHaveCount(0);
});
