import { createCipheriv, randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import { durchlaufSeite, einrichten, umzugSchritt } from "./einrichtung.ts";
import { gehe } from "./warten.ts";
import { pickOption } from "./pick-option.ts";

/**
 * Umzug aus MOCO: Prüfungen im Formular der Verbindung, der verbundene Stand nach einem Abruf und der Kasten der offenen Zeiten, in eigener, leerer Datenbank
 * (Projekt „moco-import“, e2e/durchlaeufe.ts). Den Abruf über die API prüfen die Postgres-Tests in modules/archiv/moco.test.ts;
 * hier stellt die Datenbank seinen Stand nach, damit kein Test eine Adresse von MOCO aufruft.
 */

/** Wie apps/web/src/server/crypto.ts (AES-256-GCM, IV | Tag | Chiffrat) mit dem Schlüssel aus playwright.config.ts */
function verschluesseln(text: string): Buffer {
  const key = Buffer.from(process.env.HABEN_ENCRYPTION_KEY ?? Buffer.alloc(32, 7).toString("base64"), "base64");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

async function abrufNachstellen() {
  const sql = testClient(databaseUrlFuer("moco-import"), { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e', true)`;
      await tx`insert into moco_connection (id, domain, ciphertext) values (1, 'firma', ${verschluesseln("0123456789abcdef0123456789abcdef")})`;
      await tx`insert into lexoffice_imports (source, status, progress, finished_at) values ('moco', 'fertig',
        '{"phase":"fertig","contacts":3,"contactsLinked":0,"listed":6,"imported":6,"skipped":0,"files":6,"failed":[]}', now())`;
    });
  } finally {
    await sql.end();
  }
}

/** Stellt einen laufenden Abruf nach, ohne dass einer läuft */
async function abrufLaeuft() {
  const sql = testClient(databaseUrlFuer("moco-import"), { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e', true)`;
      await tx`update lexoffice_imports set status = 'laeuft', finished_at = null where source = 'moco'`;
    });
  } finally {
    await sql.end();
  }
}

test("MOCO: Subdomain und Schlüssel prüfen, danach verbunden mit dem Stand des letzten Abrufs", async ({ browser }) => {
  const { page, pageErrors } = await durchlaufSeite(browser);
  await einrichten(page);
  await gehe(page, "/einstellungen?bereich=import");

  await pickOption(page.getByRole("combobox", { name: "Bisherige Buchhaltung" }), "MOCO");
  await page.getByRole("link", { name: "Import starten" }).click();
  const verbindung = page.getByRole("region", { name: "Verbindung zu MOCO" });
  await verbindung.getByRole("button", { name: "Prüfen und speichern" }).click();
  await expect(verbindung.getByText("Trag die Subdomain deines MOCO-Kontos ein.")).toBeVisible();
  await expect(verbindung.getByText("Trag den API-Schlüssel ein.")).toBeVisible();

  // Ein zu kurzer Schlüssel scheitert schon in Haben, ohne Anfrage an MOCO
  await verbindung.getByLabel("Subdomain").fill("firma");
  await verbindung.getByLabel("API-Schlüssel").fill("zu-kurz");
  await verbindung.getByRole("button", { name: "Prüfen und speichern" }).click();
  await expect(verbindung.getByText("Der API-Schlüssel ist zu kurz.")).toBeVisible();

  await abrufNachstellen();
  await gehe(page, "/einstellungen?bereich=import");
  // Die zuletzt genutzte Quelle ist vorgewählt
  await expect(page.getByRole("combobox", { name: "Bisherige Buchhaltung" })).toContainText("MOCO");
  await page.getByRole("link", { name: "Import starten" }).click();
  await expect(page.getByText("Verbunden mit firma.mocoapp.com")).toBeVisible();
  await expect(page.getByRole("button", { name: "Zugang entfernen" })).toBeVisible();
  // Offene Zeiten erst mit Zugang; die Vorschau selbst ruft MOCO auf und steht in modules/archiv/moco-zeiten.test.ts
  await umzugSchritt(page, "Rechnungen, Angebote und Kontakte abrufen");
  const zeiten = page.getByRole("region", { name: "Offene Zeiten" });
  await expect(zeiten.getByRole("button", { name: "Vorschau holen" })).toBeEnabled();

  // Solange Belege abgerufen werden, sind die Zeiten gesperrt, mit Hinweis
  await abrufLaeuft();
  await gehe(page, "/einstellungen?bereich=import");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Rechnungen, Angebote und Kontakte abrufen");
  await expect(zeiten.getByRole("button", { name: "Vorschau holen" })).toBeDisabled();
  await expect(zeiten.getByText("Die Zeiten lassen sich holen, sobald der Abruf aus MOCO fertig ist.")).toBeVisible();
  expect(pageErrors).toEqual([]);
});
