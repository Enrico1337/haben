import { createCipheriv, randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { zipSync } from "fflate";
import { testClient } from "../src/server/test-db-client.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import { bestaetigen, durchlaufSeite, einrichten, umzugSchritt } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

/**
 * Umzug aus FastBill: verbundener Zugang, Ausgaben und Einnahmen, deren Beleg FastBill nur im Browser herausgibt, Skript kopieren, ZIP
 * hochladen und den Rest ohne Beleg freigeben, Buchungsstapel per Skript (#2027), dazu der Weg zu den Artikeln, in eigener, leerer Datenbank (Projekt „fastbill-import“, e2e/durchlaeufe.ts).
 * Den Abruf über die API prüfen die Postgres-Tests in modules/archiv; hier stellt die Datenbank seinen Stand nach, damit kein
 * Test eine Adresse von FastBill aufruft.
 */
const URL_8101 = "https://my.fastbill.com/download/beleg-8101";
const URL_8102 = "https://my.fastbill.com/download/beleg-8102";
const PDF = Buffer.from("%PDF-1.4\n% Beleg Software\n%%EOF\n");

/** Wie apps/web/src/server/crypto.ts (AES-256-GCM, IV | Tag | Chiffrat) mit dem Schlüssel aus playwright.config.ts */
function verschluesseln(text: string): Buffer {
  const key = Buffer.from(process.env.HABEN_ENCRYPTION_KEY ?? Buffer.alloc(32, 7).toString("base64"), "base64");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

async function abrufNachstellen() {
  const sql = testClient(databaseUrlFuer("fastbill-import"), { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e', true)`;
      await tx`insert into fastbill_connection (id, email, ciphertext, calls_per_hour)
        values (1, 'inhaber@example.de', ${verschluesseln("0123456789abcdef0123456789abcdef")}, 500)`;
      await tx`insert into lexoffice_imports (source, status, progress, finished_at) values ('fastbill', 'fertig',
        '{"phase":"fertig","contacts":0,"contactsLinked":0,"listed":2,"imported":0,"skipped":0,"files":0,"failed":[],"fastbillWaiting":2}', now())`;
      await tx`insert into fastbill_receipts (expense_id, status, number, date, supplier, gross, document_url) values
        ('8101', 'wartet', 'L-881', '2024-02-15', 'Software Beispiel', 595, ${URL_8101}),
        ('einnahme-8102', 'wartet', 'GS-2024-4', '2024-03-01', 'Plattform Beispiel GmbH', 1190, ${URL_8102})`;
    });
  } finally {
    await sql.end();
  }
}

test("FastBill: wartende Belege von Ausgaben und Einnahmen per Skript nachreichen oder ohne Beleg freigeben (#1938)", async ({ browser }) => {
  const { page, pageErrors } = await durchlaufSeite(browser);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await einrichten(page);
  await abrufNachstellen();
  await gehe(page, "/einstellungen?bereich=import");

  await expect(page.getByRole("combobox", { name: "Bisherige Buchhaltung" })).toContainText("FastBill");
  await page.getByRole("link", { name: "Import starten" }).click();
  await expect(page.getByText("Verbunden mit inhaber@example.de")).toBeVisible();
  await expect(page.getByText(/Tarif Pro, 500 Anfragen pro Stunde/)).toBeVisible();
  // Solange Ausgaben oder Einnahmen auf ihren Beleg warten, ist das Jahr nicht vollständig
  await umzugSchritt(page, "Abgleich je Jahr");
  const jahr = page.getByRole("region", { name: "Geschäftsjahr 2024" });
  await expect(jahr).toContainText("Kein Beleg aus FastBill wartet auf seine Datei");
  await expect(jahr).toContainText("2 Belege aus FastBill warten");

  await umzugSchritt(page, "Kontakte, Rechnungen und Belege abrufen");
  const kasten = page.getByRole("region", { name: "Belege, die FastBill nur im Browser herausgibt" });
  await expect(kasten.locator(".progress-facts")).toContainText("warten auf Beleg2");
  // Die Liste steht offen (#355) und nennt, ob ein Eintrag Ausgabe oder Einnahme ist
  await expect(kasten.getByRole("heading", { name: "2 Einträge ohne Beleg" })).toBeVisible();
  await expect(kasten.getByText(/Ausgabe · 15\.02\.2024 · L-881 · Software Beispiel/)).toBeVisible();
  await expect(kasten.getByText(/Einnahme · 01\.03\.2024 · GS-2024-4 · Plattform Beispiel GmbH/)).toBeVisible();
  // Das Skript bekommt die Download-Adressen der wartenden Einträge eingesetzt; die Einnahme mit eigener Kennung
  await kasten.getByRole("button", { name: "Skript kopieren" }).click();
  await expect(kasten.getByRole("button", { name: "Kopiert" })).toBeVisible();
  const skript = await page.evaluate(() => navigator.clipboard.readText());
  expect(skript).toContain(
    JSON.stringify([
      { id: "8101", url: URL_8101 },
      { id: "einnahme-8102", url: URL_8102 },
    ]),
  );
  expect(skript).toContain('location.hostname !== "my.fastbill.com"');

  // ZIP aus dem Skript: der Beleg zu 8101, dazu einer zu einem Eintrag, der nicht wartet
  const manifest = Buffer.from(JSON.stringify({ format: "haben-fastbill-belege", version: 1 }));
  const zip = Buffer.from(zipSync({ "manifest.json": manifest, "belege/8101.pdf": PDF, "belege/9999.pdf": PDF }));
  await kasten.getByLabel("Belege aus dem Skript (ZIP)").setInputFiles({ name: "haben-fastbill-belege-1.zip", mimeType: "application/zip", buffer: zip });
  await kasten.getByRole("button", { name: "Hochladen" }).click();
  await expect(kasten.getByText(/1 Belege zugeordnet\..*1 gehörten zu keinem wartenden Eintrag\./)).toBeVisible();
  await expect(kasten.locator(".progress-facts")).toContainText("Beleg bereit1");

  await kasten.getByRole("button", { name: "Rest ohne Beleg übernehmen" }).click();
  await bestaetigen(page, "Ohne Beleg übernehmen");
  await expect(kasten.locator(".progress-facts")).toContainText("ohne Beleg1");
  await expect(kasten.getByRole("button", { name: "Skript kopieren" })).toHaveCount(0);
  // Wartet kein Eintrag mehr, muss der Kasten weiter sagen, dass erst „Erneut abrufen“ sie ins Archiv bringt
  await expect(kasten.getByRole("status")).toContainText("2 Einträge kommen beim nächsten Abruf ins Archiv: Starte in Schritt 2 „Erneut abrufen“.");

  // Buchungsstapel per Skript (#2027): Für 2024 hat Haben Daten aus FastBill, aber noch keinen Stapel
  // Eingeklappt, die fehlenden Jahre in der Überschrift
  await umzugSchritt(page, "Exporte ablegen");
  const datev = page.getByRole("region", { name: "Buchungsstapel per Skript holen" });
  await expect(datev).toContainText("fehlen: 2024");
  await expect(datev.getByRole("button", { name: "Skript kopieren" })).toBeHidden();
  await datev.getByText("Buchungsstapel per Skript holen").click();
  // Jedes fehlende Jahr ist angehakt; ohne Jahr gibt es kein Skript
  const jahr2024 = datev.getByRole("group", { name: "Jahre fürs Skript" }).getByRole("checkbox", { name: "2024" });
  await expect(jahr2024).toBeChecked();
  await jahr2024.uncheck();
  await datev.getByRole("button", { name: "Skript kopieren" }).click();
  await expect(datev.getByText("Hake mindestens ein Jahr an.")).toBeVisible();
  await jahr2024.check();
  await datev.getByRole("button", { name: "Skript kopieren" }).click();
  await expect(datev.getByRole("button", { name: "Kopiert" })).toBeVisible();
  const datevSkript = await page.evaluate(() => navigator.clipboard.readText());
  expect(datevSkript).toContain("})([2024]);");
  const stapel = Buffer.from(
    [
      '"EXTF";700;21;"Buchungsstapel";13;;;"FB";"";"";1001;12345;20240101;4;20240101;20241231;"FastBill";"";1;0;0;"EUR";;"";;;"";;;"";',
      "Umsatz;Soll-/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basisumsatz;WKZ Basisumsatz;Konto;Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum;Belegfeld 1;Belegfeld 2;Skonto;Buchungstext",
      '5,95;"S";"EUR";;;;4980;1200;;1502;"L-881";;;"Software Beispiel"',
    ].join("\r\n"),
  );
  const datevManifest = Buffer.from(
    JSON.stringify({
      format: "haben-fastbill-datev",
      version: 1,
      createdAt: "2026-11-30T10:00:00.000Z",
      jahre: [
        { jahr: 2023, buchungen: 0 },
        { jahr: 2024, datei: "EXTF_2024.csv", buchungen: 1 },
      ],
    }),
  );
  const datevZip = Buffer.from(zipSync({ "manifest.json": datevManifest, "EXTF_2024.csv": stapel }));
  // Die ZIP geht durch den normalen Upload in Schritt 4, der sie am Manifest erkennt
  await page.getByLabel("Dateien für das Archiv").setInputFiles({ name: "fastbill-datev.zip", mimeType: "application/zip", buffer: datevZip });
  await page.getByRole("button", { name: "Ins Archiv legen" }).click();
  await expect(page.getByText("EXTF_2024.csv: archiviert, 1 Buchung übernommen.")).toBeVisible();
  await expect(page.getByText("fastbill-datev.zip: ohne Buchungen in FastBill: 2023.")).toBeVisible();
  // Liegt für jedes Jahr ein Stapel, entfällt der Abschnitt
  await expect(datev).toHaveCount(0);

  // Artikel kommen über den CSV-Import; „Aus FastBill holen“ ruft FastBill auf und bleibt deshalb ungeklickt
  await umzugSchritt(page, "Kontakte, Rechnungen und Belege abrufen");
  await page.getByRole("region", { name: "Artikel", exact: true }).getByRole("link", { name: "Artikel aus FastBill übernehmen" }).click();
  await expect(page).toHaveURL(/\/csv-import\?art=artikel&quelle=fastbill$/);
  await expect(page.getByRole("button", { name: "Aus FastBill holen" })).toBeVisible();
  // Ohne den Weg aus dem Umzug bleibt der CSV-Import für Artikel wie bisher
  await page.getByRole("navigation", { name: "Was importieren" }).getByRole("link", { name: "Artikel" }).click();
  await expect(page).toHaveURL(/\/csv-import\?art=artikel$/);
  await expect(page.getByRole("button", { name: "Aus FastBill holen" })).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
