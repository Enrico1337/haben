import { expect, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { YEAR } from "./daten.ts";
import { eigeneSeitenPruefen } from "./eigene-seiten.ts";
import { databaseUrlFuer, type Durchlauf } from "./durchlaeufe.ts";
import { webBackupZip } from "./grundbestand/umzug.ts";
import { durchlaufSeite, umzugSchritt } from "./einrichtung.ts";
import { gehe, warteAufHydrierung } from "./warten.ts";
import { pickOption } from "./pick-option.ts";
import { abzugEinspielen } from "./abzug.ts";
import { ketteUnveraendert } from "./kette.ts";

/**
 * Abschnitt von ablauf mit eigenem Server und eigener Datenbank, parallel zu den anderen Abschnitten: DATEV-Export, Umzug ohne Public API,
 * Auftragsarchiv und eigene Seiten.
 * Beginnt mit dem Abzug am Ende von app.spec.ts, nach der Prüfung der Buchungen (e2e/abzug.ts).
 */

const DURCHLAUF = "ablauf-umzug" satisfies Durchlauf;

test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser, await abzugEinspielen("ablauf", DURCHLAUF)));
});

test.afterAll(async () => {
  await page.context().close();
});

const go = (path: string) => gehe(page, path);

test("DATEV-Export: Nummern speichern, Buchungsstapel herunterladen", async () => {
  await go("/einstellungen?bereich=export");
  const card = page.getByRole("form", { name: "DATEV-Export" });
  await card.getByLabel("Beraternummer").fill("29098");
  await card.getByLabel("Mandantennummer").fill("55003");
  await card.getByRole("button", { name: "Speichern" }).click();
  await expect(card.getByRole("status")).toHaveText("Gespeichert.");
  const link = card.getByRole("link", { name: "Buchungsstapel herunterladen" });
  const response = await page.request.get((await link.getAttribute("href"))!);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-disposition"]).toMatch(/EXTF_Buchungsstapel_\d{4}\.csv/);
  const body = new TextDecoder("latin1").decode(await response.body());
  expect(body.startsWith('"EXTF";700;21;"Buchungsstapel";13;')).toBe(true);
  expect(body).toContain(";29098;55003;");
  // Keine Nummern, die im Belegfeld 1 zusammenfallen: kein Hinweis
  expect(response.headers()["x-haben-hinweis"]).toBeUndefined();

  // Zeitraum Monat und Quartal (#960)
  await card.getByLabel("Zeitraum").selectOption("03");
  const maerzRes = await page.request.get((await link.getAttribute("href"))!);
  expect(maerzRes.status()).toBe(200);
  expect(maerzRes.headers()["content-disposition"]).toMatch(/EXTF_Buchungsstapel_\d{4}-03\.csv/);
  await card.getByLabel("Zeitraum").selectOption("Q1");
  const q1Res = await page.request.get((await link.getAttribute("href"))!);
  expect(q1Res.status()).toBe(200);
  expect(q1Res.headers()["content-disposition"]).toMatch(/EXTF_Buchungsstapel_\d{4}-Q1\.csv/);
  const badPeriodRes = await page.request.get("/api/datev/2026?zeitraum=ungueltig");
  expect(badPeriodRes.status()).toBe(400);
  await card.getByLabel("Zeitraum").selectOption("");

  // Mit Hinweis (#675; welche Nummern zusammenfallen, prüft datev-belegfeld.test.ts): Die Datei kommt, die Karte nennt die Nummern
  const hinweis = "„RE.2026.001“ und „RE-2026-001“ stehen im Belegfeld 1 als „RE-2026-001“; DATEV kann ihre offenen Posten verwechseln.";
  await page.route("**/api/datev/*", async (route) => {
    const original = await route.fetch();
    await route.fulfill({ response: original, headers: { ...original.headers(), "x-haben-hinweis": encodeURIComponent(hinweis) } });
  });
  const download = page.waitForEvent("download");
  await link.click();
  expect((await download).suggestedFilename()).toMatch(/^EXTF_Buchungsstapel_\d{4}\.csv$/);
  await expect(card.getByRole("status")).toHaveText(hinweis);
  await page.unroute("**/api/datev/*");
});

test("Umzug ohne Public API: Skript abrufen, Sicherung hochladen und übernehmen", async () => {
  await go("/einstellungen?bereich=import");
  await page.getByRole("link", { name: "Import starten" }).click();
  // Ohne Antwort auf die Frage nach der Public API zeigt der Umzug noch keinen Weg
  const card = page.getByRole("region", { name: "Ohne Public API: Sicherung aus der Web-Oberfläche" });
  await expect(card).toHaveCount(0);
  await page.getByRole("radio", { name: "Nein oder weiß ich nicht" }).check();
  await umzugSchritt(page, "Sicherung aus der Web-Oberfläche");
  await expect(card.getByRole("button", { name: "Skript kopieren" })).toBeVisible();
  const script = await page.request.get((await card.getByRole("link", { name: "Skript ansehen" }).getAttribute("href"))!);
  expect(script.status()).toBe(200);
  expect(await script.text()).toContain('const FORMAT = "haben-lexware-web"');

  await card
    .getByLabel("Teile der Sicherung")
    .setInputFiles({ name: "lexware-sicherung-teil-01.zip", mimeType: "application/zip", buffer: Buffer.from(webBackupZip()) });
  await card.getByRole("button", { name: "Hochladen und übernehmen" }).click();
  await expect(card.getByRole("status")).toContainText("Der Teil ist übernommen", { timeout: 60_000 });
  const step2 = page.getByRole("region", { name: "Stand der Übernahme" });
  await expect(step2).toContainText("Fertig am");
  // Die überfällige Ausgabe steht als offener Posten bereit
  await umzugSchritt(page, "Offene Posten übernehmen");
  const offen = page.getByRole("region", { name: "Offene Posten übernehmen" });
  await expect(offen).toContainText("2025-4711");
  // Stichtag: letzter Tag der alten Buchhaltung; im Einzelunternehmen wählbar, gebucht wird am Tag danach.
  // Der Vorschlag hängt vom letzten übernommenen Beleg ab: Kommt das Neuladen nach dem Abruf erst nach dem Tippen an,
  // baut es das Formular mit neuem Vorschlag neu auf, und der getippte Stichtag ist weg.
  await expect(async () => {
    if ((await offen.getByText(`Stichtag 30.12.${YEAR - 1}`).count()) === 0) {
      await offen.getByLabel("Stichtag (letzter Tag der alten Buchhaltung)").fill(`${YEAR - 1}-12-30`, { timeout: 2_000 });
      await offen.getByRole("button", { name: "Stichtag ändern" }).click({ timeout: 2_000 });
    }
    await expect(offen).toContainText(`Stichtag 30.12.${YEAR - 1}`, { timeout: 5_000 });
  }).toPass();
  await expect(offen).toContainText(`Gebucht wird zum 31.12.${YEAR - 1}`);
  await expect(offen).toContainText("2025-4711");
  // Nach der ersten Übernahme steht der Stichtag fest: kein „Stichtag ändern“ mehr, der Grund steht im Text
  await offen
    .getByRole("row", { name: /2025-4711/ })
    .getByRole("button", { name: "Übernehmen" })
    .click();
  await expect(offen.getByRole("row", { name: /2025-4711/ }).getByRole("link", { name: "übernommen" })).toBeVisible();
  await expect(offen.getByRole("button", { name: "Stichtag ändern" })).toHaveCount(0);
  await expect(offen.getByLabel("Stichtag (letzter Tag der alten Buchhaltung)")).toHaveCount(0);
  await expect(offen).toContainText(`Stichtag 30.12.${YEAR - 1}`);
  await expect(offen).toContainText(`Die ersten offenen Posten sind zum 31.12.${YEAR - 1} übernommen`);
  // Die Privateinlage ist weder Einnahme noch Ausgabe; der Abgleich weist sie getrennt aus statt sie wegzulassen
  await umzugSchritt(page, "Abgleich je Jahr");
  await expect(page.getByRole("table", { name: "Weder Einnahme noch Ausgabe 2026" })).toContainText("Privat und Geldtransit");
});

test("Auftragsarchiv: suchen, Original-PDF nachreichen und unverändert herunterladen", async ({ browser }) => {
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  const id = "723bf34b-f8ab-48f0-b391-656af4b72a96";
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e', true)`;
      const [run] = await tx`insert into lexoffice_imports (source, status, progress)
        values ('sevdesk', 'fertig', '{"phase":"fertig","contacts":0,"contactsLinked":0,"listed":1,"imported":1,"skipped":0,"files":0,"failed":[]}') returning id`;
      await tx`insert into legacy_order_documents (id, external_id, import_id, kind, number, date, status, contact_name, currency, net, tax, gross, raw)
        values (${id}, 'e2e-order-1', ${run!.id}, 'AN', 'AN-ARCHIV-1', ${`${YEAR}-06-01`}, '300', 'Archivkunde GmbH', 'EUR', 10000, 1900, 11900,
        '{"order":{},"positions":[{"id":"1","name":"Archivleistung","quantity":"2","price":"50"}],"relatedObjects":[]}')`;
      await tx`insert into legacy_order_pdf_attempts (order_id, bookkeeping_version, "before", "after", error)
        values (${id}, '1.0', '{"status":"300"}', '{"status":"300"}', 'Original-PDF war beim Abruf nicht verfügbar.')`;
    });
  } finally {
    await sql.end();
  }
  await go(`/archiv?ansicht=auftraege&jahr=${YEAR}`);
  await page.getByLabel("Nummer oder Kontakt").fill("AN-ARCHIV-1");
  await expect(page).toHaveURL(/suche=AN-ARCHIV-1/);
  await page.getByRole("link", { name: "AN-ARCHIV-1", exact: true }).click();
  await expect(page.getByRole("heading", { name: "AN-ARCHIV-1" })).toBeVisible();
  await expect(page.getByText("Archivleistung")).toBeVisible();
  await expect(page.getByText("Abgelehnt", { exact: true })).toBeVisible();
  const attempts = page.getByRole("region", { name: "PDF-Abrufprotokoll" });
  // Je Versuch eine Zeile, der Rohzustand im Dialog (#355)
  await expect(attempts).toContainText("Buchhaltungsversion 1.0");
  await attempts.getByRole("button", { name: /^PDF-Abruf vom / }).click();
  const versuch = page.getByRole("dialog", { name: /^PDF-Abruf vom / });
  await expect(versuch.locator("pre")).toContainText('"status": "300"');
  await versuch.getByRole("button", { name: "Schließen" }).click();
  await expect(versuch).toBeHidden();
  const preview = await browser.newPage();
  await preview.setContent("<h1>Beispielangebot AN-ARCHIV-1</h1><p>Archivkunde GmbH</p><p>Archivleistung: 2 Stück, 100,00 EUR netto, 119,00 EUR brutto</p>");
  const pdf = await preview.pdf({ format: "A4" });
  await preview.close();
  await page.getByLabel("Original-PDF ergänzen").setInputFiles({ name: "Originalangebot.pdf", mimeType: "application/pdf", buffer: pdf });
  await page.getByRole("button", { name: "PDF anhängen" }).click();
  const download = page.getByRole("link", { name: "PDF herunterladen" });
  await expect(download).toBeVisible();
  const response = await page.request.get((await download.getAttribute("href"))!);
  expect(response.status()).toBe(200);
  expect(await response.body()).toEqual(pdf);
  await expect(page.getByText(/Manuell nachgereicht/)).toBeVisible();
  await go(`/archiv?ansicht=auftraege&jahr=${YEAR}`);
  await expect(page.getByRole("row").filter({ hasText: "AN-ARCHIV-1" })).toContainText("1 vorhanden");
});

test("Eigene Seiten: im Menü einhängen, im Rahmen anzeigen, ändern und entfernen", async () => {
  await eigeneSeitenPruefen(page);
});

test("Papierkram: Startjahr und Restkontingent nach einem abgebrochenen Abruf anzeigen", async () => {
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e', true)`;
      // Den Papierkram-Abruf prüfen die Integrationstests. Hier zeigt der Umzug nur den gespeicherten Stand.
      await tx`insert into papierkram_connection (domain, ciphertext) values ('musterfirma', decode('00', 'hex'))`;
      await tx`insert into lexoffice_imports (source, status, progress, error, finished_at)
        values ('papierkram', 'fehler', '{"phase":"belege","contacts":0,"contactsLinked":0,"listed":0,"imported":0,"skipped":0,"files":0,"failed":[],"papierkramAbruf":{"belegeAbJahr":2025,"remainingQuota":0}}',
        'Das Papierkram-API-Kontingent ist erschöpft. API-Restkontingent: 0.', now())`;
    });
  } finally {
    await sql.end();
  }

  await go("/einstellungen?bereich=import");
  await pickOption(page.getByRole("combobox", { name: "Bisherige Buchhaltung" }), "Papierkram (API)");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Kontakte, Rechnungen und Belege abrufen");
  const abruf = page.getByRole("region", { name: "Kontakte, Rechnungen und Belege abrufen" });
  const startjahr = abruf.getByLabel("Belege ab Jahr (optional)");
  await expect(startjahr).toHaveValue("2025");
  await expect(abruf.getByRole("alert")).toContainText("API-Restkontingent: 0");
  await expect(abruf.getByRole("button", { name: "Erneut abrufen" })).toBeEnabled();

  await startjahr.fill("2026");
  await expect(startjahr).toHaveValue("2026");
  // Neu laden bleibt im Schritt (Adresse); das getippte Jahr ist nicht gespeichert
  await page.reload();
  await warteAufHydrierung(page);
  await expect(page).toHaveURL(/quelle=papierkram&schritt=abruf/);
  await expect(startjahr).toHaveValue("2025");
});

// Auf main prüfte ablauf die Kette erst nach diesen Tests
test("Kette prüfen: Kette, Siegel und Sperren nach den Tests dieses Abschnitts unverändert", async () => {
  await ketteUnveraendert(page);
});

test("Keine Fehler im Browser", () => {
  expect(pageErrors).toEqual([]);
});
