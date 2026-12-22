import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { buildEInvoice } from "@haben/dokumente";
import type postgres from "postgres";
import { testClient } from "../src/server/test-db-client.ts";
import { sampleDocument } from "../../../packages/dokumente/src/samples.ts";
import { day } from "./daten.ts";
import { axeVerstoesse, CUSTOMERS, durchlaufSeite, einrichten, INVOICES, kontaktAnlegen, kundeWaehlen, rechnungFestschreiben } from "./einrichtung.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import { datei, formularOeffnen, fremdesPdf } from "./fremdrechnung-formular.ts";
import { pickOption } from "./pick-option.ts";
import { textPdf } from "../src/server/modules/belege/test-text-pdf.ts";
import { gehe, serverAufrufe } from "./warten.ts";

/**
 * Eigener Durchlauf zu #660: Ausgangsrechnungen, die ein anderes Programm geschrieben hat, als PDF hochladen und
 * übernehmen. Fremde Nummer und Original bleiben, die Rechnung ist festgeschrieben und gebucht. Geprüft wird, was
 * der Nutzer sieht: PDF ohne E-Rechnung von Hand ausfüllen, Kunden im Formular neu anlegen, eine schon vorhandene
 * Nummer ablehnen und die Angaben aus einer E-Rechnung (ZUGFeRD aus Haben selbst) vorbelegen. Buchung, Zahlung und
 * die Steuerfälle (SKR03/SKR04 × Ist/Soll) prüft fremdrechnung.test.ts. Dazu die Karte „Zu übernehmen“: PDFs, die der
 * Abruf aus dem Ordner für Ausgangsrechnungen geholt oder ein Fremdsystem über die REST-API eingeliefert hat (inbox.test.ts,
 * fremdrechnungen.test.ts), prüfen, verwerfen und übernehmen, eindeutige gesammelt nach einer Rückfrage (#2628).
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
});

test.afterAll(async () => {
  await page.context().close();
});

const KUNDE = `${CUSTOMERS[0]!.name} · ${CUSTOMERS[0]!.city}`;

async function angabenEintragen(nummer: string): Promise<void> {
  await page.getByLabel("Rechnungsnummer").fill(nummer);
  await page.getByLabel("Rechnungsdatum").fill(day(-20));
  await page.getByLabel("Fällig am").fill(day(-6));
  await page.getByLabel("Netto 1 (€)").fill("4.000,00");
  await page.getByLabel("Steuer 1 (€)").fill("760,00");
}

test("Einrichtung mit einem Kunden", async () => {
  await einrichten(page);
  await kontaktAnlegen(page, CUSTOMERS[0]!);
});

test("PDF ohne E-Rechnung: Angaben von Hand eintragen, übernehmen, die Rechnung ist festgeschrieben", async () => {
  await formularOeffnen(page);
  await datei(page, "FS-1001.pdf", await fremdesPdf(page, "FS-1001"));
  await expect(page.getByRole("status").filter({ hasText: "keine E-Rechnung" })).toBeVisible();
  expect(await axeVerstoesse(page)).toEqual([]);

  // Ohne Kunden geht es nicht weiter: Der Browser hält das Formular an und setzt den Fokus auf das Feld
  await angabenEintragen("FS-1001");
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await expect(page.getByRole("combobox", { name: "Kunde", exact: true })).toBeFocused();
  await expect(page).toHaveURL(/\/rechnungen$/);

  await kundeWaehlen(page, KUNDE);
  // Für den Bankabgleich (#2554): gebucht wird damit nichts, die Rechnung trägt die Angaben
  await page.getByLabel("Bestellnummer").fill("PO-77812");
  await page.getByLabel("Verwendungszweck").fill("Kd 4711 Best FS-1001");
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Rechnung FS-1001" })).toBeVisible();
  const sql = testClient(databaseUrlFuer("fremdrechnung"), { max: 1, onnotice: () => {} });
  try {
    const [zeile] = await sql`select buyer_order_reference, payment_reference from invoices where number = 'FS-1001'`;
    expect(zeile).toEqual({ buyer_order_reference: "PO-77812", payment_reference: "Kd 4711 Best FS-1001" });
  } finally {
    await sql.end();
  }
  await expect(page.getByText("4.760,00 €").first()).toBeVisible();

  // Die Rechnung steht unter der fremden Nummer in der Liste und läuft als offener Posten weiter
  await gehe(page, "/rechnungen");
  await expect(page.locator("a.table-row").filter({ hasText: /FS-1001/ })).toBeVisible();
});

test("Fehlt der Kunde, legt man ihn im Formular an und er ist gleich gewählt", async () => {
  await formularOeffnen(page);
  await datei(page, "FS-1002.pdf", await fremdesPdf(page, "FS-1002"));
  await angabenEintragen("FS-1002");
  await page.getByRole("button", { name: "Neuen Kunden anlegen" }).click();
  const dialog = page.getByRole("dialog", { name: "Neuen Kunden anlegen" });
  await dialog.getByLabel("Name oder Firma").fill("Schreinerei Huber");
  await dialog.getByLabel("Ort").fill("München");
  await dialog.getByRole("button", { name: "Kunden anlegen" }).click();
  await expect(dialog).toBeHidden();
  // Das Formular hinter dem Dialog ist unberührt und hat den neuen Kunden
  await expect(page.getByRole("combobox", { name: "Kunde", exact: true })).toHaveValue(/Schreinerei Huber/);
  await expect(page.getByLabel("Rechnungsnummer")).toHaveValue("FS-1002");
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Rechnung FS-1002" })).toBeVisible();
});

test("Den gewählten Kunden über den Stift bearbeiten übernimmt die Rechnung nicht mit, das Feld zeigt den geänderten Kunden", async () => {
  await formularOeffnen(page);
  await datei(page, "FS-1003.pdf", await fremdesPdf(page, "FS-1003"));
  await angabenEintragen("FS-1003");
  await kundeWaehlen(page, KUNDE);
  // Der Dialog steht im Formular der Übernahme; sein Absenden darf nur den Kontakt speichern
  const pencil = page.getByRole("button", { name: `${CUSTOMERS[0]!.name} bearbeiten` });
  const dialog = page.getByRole("dialog", { name: "Kontakt bearbeiten" });
  const customer = page.getByRole("combobox", { name: "Kunde", exact: true });
  await pencil.click();
  await dialog.getByLabel("Ort").fill("Altona");
  const calls = serverAufrufe(page);
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog).toBeHidden();
  await calls.fertig();
  await expect(page).toHaveURL(/\/rechnungen$/);
  await expect(page.getByLabel("Rechnungsnummer")).toHaveValue("FS-1003");
  // Das Formular hält seine Kunden selbst; der geänderte Ort steht trotzdem im Feld
  await expect(customer).toHaveValue(`${CUSTOMERS[0]!.name} · Altona`);
  // Zurück auf den Ort der Einrichtung, die folgenden Tests rechnen mit ihm
  await pencil.click();
  await dialog.getByLabel("Ort").fill(CUSTOMERS[0]!.city);
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog).toBeHidden();
  await expect(customer).toHaveValue(KUNDE);
  await gehe(page, "/rechnungen");
  await expect(page.getByRole("link", { name: /FS-1003/ })).toHaveCount(0);
});

test("E-Rechnung im PDF: Nummer, Datum, Betrag und Kunde kommen aus der Datei", async () => {
  // Eine eigene Rechnung hat ein ZUGFeRD-PDF; hochgeladen als „fremde“ ist sie die Vorlage für die Vorbelegung
  await rechnungFestschreiben(page, INVOICES[0]!);
  const nummer = ((await page.getByRole("heading", { level: 1 }).textContent()) ?? "").replace(/^Rechnung\s+/, "").trim();
  // Herunterladen steht im Seitenkopf, die PDF-Vorschau bietet nur „PDF öffnen“ (#2113)
  const href = await page.locator(".page-head").getByRole("link", { name: "PDF herunterladen" }).getAttribute("href");
  const antwort = await page.request.get(href ?? "");
  expect(antwort.ok()).toBe(true);
  const pdf = await antwort.body();

  await formularOeffnen(page);
  await datei(page, "eigene-zugferd.pdf", pdf);
  await expect(page.getByLabel("Rechnungsnummer")).toHaveValue(nummer);
  await expect(page.getByLabel("Rechnungsdatum")).toHaveValue(INVOICES[0]!.date.split("-").reverse().join("."));
  await expect(page.getByLabel("Steuer 1 (€)")).not.toHaveValue("");
  await expect(page.getByRole("combobox", { name: "Kunde", exact: true })).toHaveValue(KUNDE);
  await expect(page.getByRole("form", { name: "Angaben zur Rechnung" }).getByRole("status")).toHaveCount(0);
  // Verwendungszweck aus der Datei (BT-83, #2554): Haben schreibt in die eigene E-Rechnung die Rechnungsnummer
  await expect(page.getByLabel("Verwendungszweck")).toHaveValue(nummer);

  // Es ist die eigene Rechnung: die Nummer gibt es schon, es entsteht keine zweite Rechnung
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await expect(page.getByRole("alert")).toContainText("gibt es in Haben schon");
  await expect(page).toHaveURL(/\/rechnungen$/);
});

test("Fremde Nummer im eigenen Format: die nächste eigene Rechnung bekommt eine höhere Nummer (#2569)", async () => {
  // Die eigene Rechnung aus dem Test davor trägt das Format ab Werk, {JJJJ}-{NNN}
  const jahr = INVOICES[0]!.date.slice(0, 4);
  await formularOeffnen(page);
  await datei(page, `${jahr}-050.pdf`, await fremdesPdf(page, `${jahr}-050`));
  await angabenEintragen(`${jahr}-050`);
  await page.getByLabel("Rechnungsdatum").fill(INVOICES[0]!.date);
  await page.getByLabel("Fällig am").fill(INVOICES[0]!.date);
  await kundeWaehlen(page, KUNDE);
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: `Rechnung ${jahr}-050` })).toBeVisible();

  await rechnungFestschreiben(page, INVOICES[0]!);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Rechnung ${jahr}-051`);
});

test("Steuerbehandlung: nur, was die Übernahme annimmt; die Befreiungsvorschrift ist nur bei „steuerfrei“ Pflicht", async () => {
  await formularOeffnen(page);
  await datei(page, "FS-1003.pdf", await fremdesPdf(page, "FS-1003"));
  const behandlung = page.getByLabel("Steuerbehandlung");
  const vorschrift = page.getByLabel("Befreiungsvorschrift");
  // Nicht angeboten: Kleinunternehmer ohne eingeschaltete Einstellung
  await expect(behandlung.locator("option[value=kleinunternehmer]")).toHaveCount(0);
  await expect(behandlung.locator("option[value=steuerfrei]")).toHaveCount(1);
  await expect(vorschrift).toHaveCount(0);
  // Regulär zwei Sätze; beim Wechsel ohne deutsche Umsatzsteuer rechnet Haben die Nettobeträge zusammen (#1880)
  await page.getByLabel("Netto 1 (€)").fill("1.000,00");
  await page.getByLabel("Steuer 1 (€)").fill("190,00");
  await page.getByRole("button", { name: "Weiteren Steuersatz" }).click();
  await page.getByLabel("Steuersatz 2").selectOption("700");
  await page.getByLabel("Netto 2 (€)").fill("500,00");
  await page.getByLabel("Steuer 2 (€)").fill("35,00");
  await behandlung.selectOption("steuerfrei");
  await expect(vorschrift).toHaveJSProperty("required", true);
  // Die Vorschrift steht im Hinweis unter der Auswahl, nicht im Namen
  await expect(behandlung).toHaveAccessibleDescription(/Steuerbefreiung nach § 4 UStG/);
  // Ohne deutsche Umsatzsteuer gilt 0 %: nur der Nettobetrag, zusammengefasst aus den Zeilen (#1880)
  await expect(page.getByLabel("Steuersatz 1")).toHaveCount(0);
  await expect(page.getByLabel("Steuer 1 (€)")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Weiteren Steuersatz" })).toHaveCount(0);
  await expect(page.getByLabel("Netto (€)")).toHaveValue("1.500,00");
  await behandlung.selectOption("ig_lieferung");
  await expect(behandlung).toHaveAccessibleDescription(/§ 4 Nr\. 1 Buchst\. b, § 6a UStG/);
  await expect(page.getByLabel("Netto (€)")).toHaveValue("1.500,00");
  // Zurück auf regulär: eine Zeile zu 0 % ohne Steuer, wie im Rechnungseditor
  await behandlung.selectOption("regulaer");
  await expect(page.getByLabel("Steuersatz 1")).toHaveValue("0");
  await expect(page.getByLabel("Netto 1 (€)")).toHaveValue("1.500,00");
  await expect(page.getByLabel("Steuer 1 (€)")).toHaveValue("0,00");
  await expect(page.getByLabel("Steuersatz 2")).toHaveCount(0);
});

test("Auslandsleistung: Leistungsort wie im Rechnungseditor, bei der sonstigen EU-Leistung Pflicht, nie aus der Kundenanschrift vorbelegt (#1392)", async () => {
  await formularOeffnen(page);
  await datei(page, "FS-1005.pdf", await fremdesPdf(page, "FS-1005"));
  const behandlung = page.getByLabel("Steuerbehandlung");
  const land = page.getByLabel("Land des tatsächlichen Leistungsorts");
  // Die Auswahl, nicht ihre offene Liste („… Einträge“)
  const auslandsSteuer = page.getByRole("combobox", { name: "Ausländische Umsatzsteuer", exact: true });
  await expect(land).toHaveCount(0);
  await behandlung.selectOption("drittland");
  await expect(land).toHaveValue("");
  await expect(land).toHaveJSProperty("required", false);
  await expect(page.getByText("Gesamtumsatz: Leistungsort ungeklärt.")).toBeVisible();
  await land.fill("ch");
  await expect(land).toHaveValue("CH");
  await pickOption(auslandsSteuer, "Geprüft");
  await expect(page.getByText("Gesamtumsatz: Leistungsort ungeklärt.")).toHaveCount(0);
  // Eine andere Behandlung verlangt eine neue Bestätigung
  await behandlung.selectOption("eu_sonstige");
  await expect(land).toHaveValue("");
  await expect(land).toHaveJSProperty("required", true);
  // Eine Auswahl wie die übrigen Felder der Steuer (#355): Pflicht über aria-required
  await expect(auslandsSteuer).toHaveAttribute("aria-required", "true");
  await behandlung.selectOption("regulaer");
  await expect(land).toHaveCount(0);
});

test("Verkauf aus dem Anlagevermögen wie im Rechnungseditor: gespeichert und auf dem Verkaufskonto gebucht (#2873)", async () => {
  await formularOeffnen(page);
  await datei(page, "FS-1006.pdf", await fremdesPdf(page, "FS-1006"));
  const feld = page.getByLabel("Verkauf aus dem Anlagevermögen", { exact: true });
  await expect(feld).toHaveText("Nein");
  await expect(feld).toHaveAccessibleDescription(/in der EÜR in Zeile 19 und nicht im Gesamtumsatz\./);
  // Wie im Rechnungseditor: „nicht steuerbar“ setzt das Kennzeichen zurück, das die Übernahme sonst ablehnt
  await pickOption(feld, "Ja");
  await page.getByLabel("Steuerbehandlung").selectOption("nicht_steuerbar");
  await expect(feld).toHaveText("Nein");
  await page.getByLabel("Steuerbehandlung").selectOption("regulaer");
  await page.getByLabel("Steuersatz 1").selectOption("1900");
  await angabenEintragen("FS-1006");
  await kundeWaehlen(page, KUNDE);
  await pickOption(feld, "Ja");
  expect(await axeVerstoesse(page)).toEqual([]);
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Rechnung FS-1006" })).toBeVisible();
  const sql = testClient(databaseUrlFuer("fremdrechnung"), { max: 1, onnotice: () => {} });
  try {
    const [rechnung] = await sql`select id, tax_details from invoices where number = 'FS-1006'`;
    expect(rechnung!.tax_details.assetDisposal).toBe(true);
    const konten = await sql`select l.account from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_type = 'invoice' and e.source_id = ${rechnung!.id} and l.credit > 0 and l.account like '8%'`;
    // SKR03: „Erlöse aus Verkäufen Sachanlagevermögen 19 % USt (bei Buchgewinn)“ statt 8400; SKR04 prüft fremdrechnung.test.ts
    expect(konten.map((k) => k.account)).toEqual(["8820"]);
  } finally {
    await sql.end();
  }
});

test("Ein negativer Betrag wird schon im Formular abgefangen", async () => {
  await formularOeffnen(page);
  await datei(page, "FS-1004.pdf", await fremdesPdf(page, "FS-1004"));
  await angabenEintragen("FS-1004");
  await page.getByLabel("Netto 1 (€)").fill("-100,00");
  await kundeWaehlen(page, KUNDE);
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await expect(page.getByRole("alert")).toContainText("Trag Netto und Steuer als Betrag ab 0 ein, etwa 1.000,00.");
  await expect(page).toHaveURL(/\/rechnungen$/);
});

test("Storno aus dem Fremdsystem: E-Rechnung mit Bezug (BT-25) auf eine übernommene Rechnung (#1900)", async () => {
  // Rechnung und Storno als ZUGFeRD aus einem anderen Programm; das Storno nennt die Rechnung als vorausgegangene
  const leistung = { issueDate: day(-20), dueDate: day(-6), serviceFrom: day(-20), serviceTo: day(-20) };
  const rechnung = { ...sampleDocument({ number: "SHOP-R1" }), ...leistung };
  const storno = {
    ...sampleDocument({ kind: "storno", number: "SHOP-S1" }),
    ...leistung,
    issueDate: day(-5),
    corrects: { number: "SHOP-R1", issueDate: day(-20) },
  };
  const rechnungPdf = Buffer.from((await buildEInvoice(rechnung)).pdf);
  const stornoPdf = Buffer.from((await buildEInvoice(storno)).pdf);

  await formularOeffnen(page);
  await datei(page, "SHOP-R1.pdf", rechnungPdf);
  await kundeWaehlen(page, KUNDE);
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);

  await formularOeffnen(page);
  await page.locator("input[type=file]").setInputFiles({ name: "SHOP-S1.pdf", mimeType: "application/pdf", buffer: stornoPdf });
  const form = page.getByRole("form", { name: "Storno aus dem Fremdsystem" });
  await expect(form.getByRole("status").filter({ hasText: "Die Datei storniert" })).toContainText("Die Datei storniert die Rechnung SHOP-R1");
  await expect(form).toContainText("SHOP-S1");
  // Kein Rechnungsformular mit negativen Beträgen
  await expect(page.getByRole("form", { name: "Angaben zur Rechnung" })).toHaveCount(0);
  expect(await axeVerstoesse(page), "Storno aus dem Fremdsystem").toEqual([]);
  await form.getByRole("button", { name: "Storno übernehmen" }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Stornorechnung\s+SHOP-S1/);
});

test("Korrektur aus dem Fremdsystem: Teilgutschrift zu einer übernommenen Rechnung, steht danach unter Korrekturen (#3108)", async () => {
  // Der Shop schreibt eine Gutschrift über die Reisekosten mit Bezug auf die Rechnung (BT-25); Buchung und Grenzen prüft
  // fremdkorrektur-uebernommen.test.ts
  const leistung = { issueDate: day(-20), dueDate: day(-6), serviceFrom: day(-20), serviceTo: day(-20) };
  const rechnung = { ...sampleDocument({ number: "SHOP-R3" }), ...leistung };
  const reisekosten = [{ description: "Reisekosten Hamburg", quantity: 1000, unit: "Psch.", unitPrice: 18990, taxRate: 1900 as const }];
  const gutschrift = {
    ...sampleDocument({ kind: "korrektur", number: "SHOP-G3", lines: reisekosten }),
    ...leistung,
    issueDate: day(-4),
    corrects: { number: "SHOP-R3", issueDate: day(-20) },
  };
  await formularOeffnen(page);
  await datei(page, "SHOP-R3.pdf", Buffer.from((await buildEInvoice(rechnung)).pdf));
  await kundeWaehlen(page, KUNDE);
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  const rechnungUrl = page.url();

  await formularOeffnen(page);
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "SHOP-G3.pdf", mimeType: "application/pdf", buffer: Buffer.from((await buildEInvoice(gutschrift)).pdf) });
  const form = page.getByRole("form", { name: "Korrektur aus dem Fremdsystem" });
  await expect(form.getByRole("status").filter({ hasText: "Die Datei korrigiert" })).toContainText("Die Datei korrigiert die Rechnung SHOP-R3");
  // Bezug, Beträge je Satz und der Stand der Rechnung danach (17.409,58 € − 225,98 €)
  await expect(form).toContainText("SHOP-G3");
  await expect(form.getByText("Netto 19 %")).toBeVisible();
  await expect(form).toContainText("-189,90");
  await expect(form).toContainText("17.183,60");
  await expect(page.getByRole("form", { name: "Storno aus dem Fremdsystem" })).toHaveCount(0);
  expect(await axeVerstoesse(page), "Korrektur aus dem Fremdsystem").toEqual([]);
  await form.getByRole("button", { name: "Korrektur übernehmen" }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Rechnungskorrektur\s+SHOP-G3/);

  await gehe(page, new URL(rechnungUrl).pathname);
  await expect(page.getByRole("region", { name: "Korrekturen" })).toContainText("SHOP-G3");
});

test("Storno oder Korrektur zu einer Rechnung vor dem Start: unbezahlt ins Archiv, bezahlt gebucht (#2911)", async () => {
  // Die Rechnung steht in den alten Büchern, lange vor der ersten Buchung in Haben; die Korrektur kommt danach
  const alt = `${Number(day(0).slice(0, 4)) - 2}-12-15`;
  const korrektur = (nummer: string, rechnung: string) => ({
    ...sampleDocument({
      kind: "storno",
      number: nummer,
      lines: [{ description: "Widerruf Bestellung", quantity: 1000, unit: "Stk.", unitPrice: 25_13, taxRate: 1900 }],
    }),
    issueDate: day(-1),
    dueDate: day(-1),
    serviceFrom: alt,
    serviceTo: alt,
    corrects: { number: rechnung, issueDate: alt },
  });
  const hochladen = async (nummer: string, rechnung: string, { problem = false } = {}) => {
    await formularOeffnen(page);
    await page
      .locator("input[type=file]")
      .setInputFiles({ name: `${nummer}.pdf`, mimeType: "application/pdf", buffer: Buffer.from((await buildEInvoice(korrektur(nummer, rechnung))).pdf) });
    const form = page.getByRole("form", { name: "Storno oder Korrektur vor dem Start" });
    if (!problem) await expect(form.getByText(`Die Datei mindert die Rechnung ${rechnung}`)).toBeVisible();
    else await expect(form).toBeVisible();
    await expect(page.getByRole("form", { name: "Angaben zur Rechnung" })).toHaveCount(0);
    return form;
  };

  const offen = await hochladen("SHOP-K1", "SHOP-ALT-1");
  expect(await axeVerstoesse(page), "Storno oder Korrektur vor dem Start").toEqual([]);
  // Ohne Antwort auf die Frage nach der Zahlung geht nichts: Der Fehler steht an der Frage, der Fokus springt hin
  await offen.getByRole("button", { name: "Weiter" }).click();
  const frage = offen.getByRole("group", { name: "War die Rechnung SHOP-ALT-1 im alten Programm bezahlt?" });
  await expect(frage).toHaveAttribute("aria-invalid", "true");
  await expect(frage).toContainText("Bitte angeben, ob die Rechnung SHOP-ALT-1 im alten Programm bezahlt war.");
  await expect(offen.getByRole("radio", { name: "Ja, bezahlt" })).toBeFocused();
  await offen.getByRole("radio", { name: "Nein, noch offen" }).check();
  await expect(frage).not.toHaveAttribute("aria-invalid", "true");
  // Ist-Versteuerung: nichts von Hand in die Voranmeldung
  await expect(offen.getByText("Werte von Hand ändern")).toHaveCount(0);
  await offen.getByRole("button", { name: "Im Archiv ablegen" }).click();
  const abgelegt = page.getByRole("status").filter({ hasText: "Das Original liegt im Archiv" });
  await expect(abgelegt).toContainText("Gebucht ist nichts.");
  await expect(abgelegt).toBeFocused();
  await expect(abgelegt.getByRole("link", { name: "Im Archiv öffnen" })).toBeVisible();
  await expect(page.locator("input[type=file]")).toHaveCount(0);

  const bezahlt = await hochladen("SHOP-K2", "SHOP-ALT-2");
  await bezahlt.getByRole("radio", { name: "Ja, bezahlt" }).check();
  await kundeWaehlen(page, KUNDE);
  await bezahlt.getByRole("button", { name: "Storno oder Korrektur übernehmen" }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Rechnungskorrektur\s+SHOP-K2/);

  // Dieselbe Datei noch einmal: Haben nennt den Grund als Fehler und bietet nichts zum Übernehmen an
  const doppelt = await hochladen("SHOP-K2", "SHOP-ALT-2", { problem: true });
  await expect(doppelt.getByRole("alert")).toContainText("Die Nummer SHOP-K2 gibt es in Haben schon.");
  await expect(doppelt.getByRole("radio")).toHaveCount(0);
  await expect(doppelt.getByRole("button", { name: "Weiter" })).toHaveCount(0);
});

test("Keine Seitenfehler im ganzen Durchlauf", () => {
  expect(pageErrors).toEqual([]);
});

/** Ein PDF so ablegen, wie es der Abruf aus dem Ausgangsordner des Postfachs tut: Datei unter ihrem Hash und eine Zeile als wartend */
async function imPostfachAblegen(sql: postgres.Sql, nummer: string, vorhanden?: Buffer): Promise<void> {
  const pdf = vorhanden ?? (await fremdesPdf(page, nummer));
  const sha256 = createHash("sha256").update(pdf).digest("hex");
  const verzeichnis = join(`${process.env.E2E_DOCUMENTS_DIR ?? "test-results/e2e-belege"}-fremdrechnung`, sha256.slice(0, 2));
  await mkdir(verzeichnis, { recursive: true });
  await writeFile(join(verzeichnis, sha256), pdf);
  await sql`
    insert into inbox_outgoing (sha256, filename, mime_type, size, sender, subject, received_at)
    values (${sha256}, ${`Rechnung-${nummer}.pdf`}, 'application/pdf', ${pdf.byteLength}, 'Webshop <rechnung@shop.example>', ${`Rechnung ${nummer}`}, now())`;
}

test("Zu übernehmen: eine wartende Ausgangsrechnung verwerfen, eine übernehmen, die dritte bleibt", async () => {
  const sql = testClient(databaseUrlFuer("fremdrechnung"), { max: 1, onnotice: () => {} });
  try {
    for (const nummer of ["PG-1", "PG-2", "PG-3"]) await imPostfachAblegen(sql, nummer);
    await gehe(page, "/rechnungen");
    const karte = page.getByRole("region", { name: "Zu übernehmen" });
    await expect(karte.getByText("3 offen")).toBeVisible();
    await expect(karte.getByText("Webshop").first()).toBeVisible();
    expect(await axeVerstoesse(page)).toEqual([]);

    // Verwerfen fragt nach, die Datei verschwindet aus der Liste
    await karte.getByRole("button", { name: "Weitere Aktionen zu PG-1" }).click();
    await page.getByRole("menuitem", { name: "Verwerfen" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Verwerfen" }).click();
    await expect(karte.getByText("2 offen")).toBeVisible();
    await expect(karte.getByText("PG-1", { exact: true })).toHaveCount(0);

    // Übernehmen öffnet das Formular mit dem PDF aus dem Postfach; gebucht wird erst nach der Bestätigung
    await karte.getByRole("button", { name: "Übernehmen PG-2" }).click();
    await expect(page.getByRole("form", { name: "Angaben zur Rechnung" })).toBeVisible();
    await expect(page.getByText("Per E-Mail von Webshop:")).toContainText("Rechnung-PG-2.pdf");
    await angabenEintragen("PG-2");
    await kundeWaehlen(page, KUNDE);
    await page.getByRole("button", { name: "Übernehmen" }).click();
    await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: "Rechnung PG-2" })).toBeVisible();

    // Zurück in der Liste wartet nur noch PG-3; die beiden anderen stehen mit ihrem Ergebnis in der Tabelle
    await gehe(page, "/rechnungen");
    await expect(karte.getByText("1 offen")).toBeVisible();
    await expect(karte.getByText("PG-3", { exact: true })).toBeVisible();
    const zeilen = await sql`select filename, status, invoice_id is not null as rechnung from inbox_outgoing order by filename`;
    expect(zeilen.map((z) => ({ ...z }))).toEqual([
      { filename: "Rechnung-PG-1.pdf", status: "verworfen", rechnung: false },
      { filename: "Rechnung-PG-2.pdf", status: "uebernommen", rechnung: true },
      { filename: "Rechnung-PG-3.pdf", status: "offen", rechnung: false },
    ]);
  } finally {
    await sql.end();
  }
});

test("Zu übernehmen: ein Storno übernehmen erledigt den Eintrag", async () => {
  const leistung = { issueDate: day(-20), dueDate: day(-6), serviceFrom: day(-20), serviceTo: day(-20) };
  const rechnung = { ...sampleDocument({ number: "SHOP-R2" }), ...leistung };
  const storno = {
    ...sampleDocument({ kind: "storno", number: "SHOP-S2" }),
    ...leistung,
    issueDate: day(-5),
    corrects: { number: "SHOP-R2", issueDate: day(-20) },
  };
  await gehe(page, "/rechnungen");
  await formularOeffnen(page);
  await datei(page, "SHOP-R2.pdf", Buffer.from((await buildEInvoice(rechnung)).pdf));
  await kundeWaehlen(page, KUNDE);
  // Die Liste „Zu übernehmen“ hat eigene Knöpfe „Übernehmen …“
  await page.getByRole("button", { name: "Übernehmen", exact: true }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);

  const sql = testClient(databaseUrlFuer("fremdrechnung"), { max: 1, onnotice: () => {} });
  try {
    await imPostfachAblegen(sql, "SHOP-S2", Buffer.from((await buildEInvoice(storno)).pdf));
    await gehe(page, "/rechnungen");
    await page.getByRole("region", { name: "Zu übernehmen" }).getByRole("button", { name: "Übernehmen SHOP-S2" }).click();
    const form = page.getByRole("form", { name: "Storno aus dem Fremdsystem" });
    await form.getByRole("button", { name: "Storno übernehmen" }).click();
    await expect
      .poll(async () => (await sql`select status, invoice_id is not null as rechnung from inbox_outgoing where filename = 'Rechnung-SHOP-S2.pdf'`)[0])
      .toEqual({ status: "uebernommen", rechnung: true });
    expect(pageErrors).toEqual([]);
  } finally {
    await sql.end();
  }
});

/** Leere Liste, die genannten PDFs warten, und das Formular des ersten ist ausgefüllt, aber noch nicht abgeschickt */
async function postfachFormular(sql: postgres.Sql, seite: Page, nummern: string[], knopf: string): Promise<void> {
  await sql`delete from inbox_outgoing`;
  for (const nummer of nummern) await imPostfachAblegen(sql, nummer);
  await gehe(seite, "/rechnungen");
  await seite.getByRole("region", { name: "Zu übernehmen" }).getByRole("button", { name: knopf }).click();
  await expect(seite.getByRole("form", { name: "Angaben zur Rechnung" })).toBeVisible();
}

async function ausfuellen(seite: Page, nummer: string): Promise<void> {
  await seite.getByLabel("Rechnungsnummer").fill(nummer);
  await seite.getByLabel("Rechnungsdatum").fill(day(-20));
  await seite.getByLabel("Fällig am").fill(day(-6));
  await seite.getByLabel("Netto 1 (€)").fill("100,00");
  await seite.getByLabel("Steuer 1 (€)").fill("19,00");
  await kundeWaehlen(seite, KUNDE);
}

const absenden = (seite: Page) => seite.getByRole("button", { name: "Übernehmen", exact: true }).click();

const mitDatenbank = async (run: (sql: postgres.Sql) => Promise<void>) => {
  const sql = testClient(databaseUrlFuer("fremdrechnung"), { max: 2, onnotice: () => {} });
  try {
    await run(sql);
  } finally {
    await sql.end();
  }
};

test("Zu übernehmen: lässt sich der Eintrag nicht als übernommen markieren, entsteht auch keine Rechnung", async () => {
  await mitDatenbank(async (sql) => {
    await postfachFormular(sql, page, ["AB-1"], "Übernehmen AB-1");
    await ausfuellen(page, "AB-1");
    // Abbruch zwischen Buchen und Markieren: das Markieren scheitert in der Datenbank
    await sql`alter table inbox_outgoing add constraint test_markieren check (status <> 'uebernommen')`;
    try {
      await absenden(page);
      await expect(page.getByRole("alert")).toBeVisible();
      const [rechnungen] = await sql`select count(*)::int as n from invoices where number = 'AB-1'`;
      expect(rechnungen!.n).toBe(0);
    } finally {
      await sql`alter table inbox_outgoing drop constraint test_markieren`;
    }
  });
});

test("Zu übernehmen: zwei Fenster übernehmen dieselbe Datei gleichzeitig, es entsteht nur eine Rechnung", async () => {
  await mitDatenbank(async (sql) => {
    await postfachFormular(sql, page, ["GL-1"], "Übernehmen GL-1");
    const zweite = await page.context().newPage();
    try {
      await gehe(zweite, "/rechnungen");
      await zweite.getByRole("region", { name: "Zu übernehmen" }).getByRole("button", { name: "Übernehmen GL-1" }).click();
      await ausfuellen(page, "GL-1a");
      await ausfuellen(zweite, "GL-1b");
      // Beide Anfragen kommen an der Prüfung vorbei und warten dann an der Sperre
      await sql.begin(async (tx) => {
        await tx`lock table invoices in exclusive mode`;
        await absenden(page);
        await absenden(zweite);
        await expect
          .poll(async () => (await sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)[0]!.n)
          .toBeGreaterThanOrEqual(2);
      });
      const fertig = async (seite: Page) => /rechnungen\/[0-9a-f-]{36}$/.test(seite.url()) || (await seite.getByRole("alert").count()) > 0;
      await expect.poll(async () => (await fertig(page)) && (await fertig(zweite))).toBe(true);
      const rechnungen = await sql`select number from invoices where number in ('GL-1a', 'GL-1b')`;
      expect(rechnungen).toHaveLength(1);
    } finally {
      await zweite.close();
    }
  });
});

test("Zu übernehmen: wer eine Reihe abbricht, sieht die schon übernommene Rechnung in der Liste", async () => {
  await mitDatenbank(async (sql) => {
    await postfachFormular(sql, page, ["RH-1", "RH-2"], "Alle übernehmen");
    await ausfuellen(page, "RH-1");
    await absenden(page);
    await expect(page.getByText("Per E-Mail von Webshop:")).toContainText("Rechnung-RH-2.pdf");
    await page.getByRole("button", { name: "Abbrechen" }).click();
    await expect(page.getByRole("region", { name: "Zu übernehmen" }).getByText("1 offen")).toBeVisible();
    await expect(page.locator("a.table-row").filter({ hasText: /RH-1/ })).toBeVisible();
  });
});

test("Zu übernehmen: wartet die nächste Datei der Reihe nicht mehr, steht die Meldung da und das erledigte Formular ist zu", async () => {
  await mitDatenbank(async (sql) => {
    await postfachFormular(sql, page, ["RW-1", "RW-2", "RW-3"], "Alle übernehmen");
    await ausfuellen(page, "RW-1");
    // In einem anderen Fenster verworfen
    await sql`update inbox_outgoing set status = 'verworfen' where filename = 'Rechnung-RW-2.pdf'`;
    await absenden(page);
    await expect(page.getByRole("region", { name: "Zu übernehmen" })).toContainText("wartet nicht mehr");
    await expect(page.getByRole("form", { name: "Angaben zur Rechnung" })).toHaveCount(0);
  });
});

test("Zu übernehmen: ein Fremdsystem liefert über die REST-API ein, die Angaben stehen im Formular, übernommen wird in Haben (#297)", async () => {
  await mitDatenbank(async (sql) => {
    await sql`delete from inbox_outgoing`;
    await gehe(page, "/einstellungen?bereich=ki");
    const zugang = page.getByLabel("Zugang für KI-Assistenten und API einschalten");
    if (!(await zugang.isChecked())) await zugang.click();
    await expect(zugang).toBeChecked();
    const form = page.getByRole("form", { name: "Neues Token" });
    const rechte = form.getByRole("group", { name: "Rechte" });
    await form.getByLabel("Name").fill("Webshop-Anbindung");
    await rechte.getByRole("group", { name: "KI-Assistent (MCP)" }).getByRole("button", { name: "Aus" }).click();
    await rechte.getByText("Weitere Rechte").click();
    await rechte.getByRole("checkbox", { name: /rechnungen:extern/ }).check();
    await form.getByRole("button", { name: "Token anlegen" }).click();
    const auth = { Authorization: `Bearer ${await page.getByLabel(/Token für „Webshop-Anbindung“/).inputValue()}` };

    const [kunde] = await sql`select id from contacts where name = ${CUSTOMERS[0]!.name}`;
    const angaben = {
      number: "API-1",
      issueDate: day(-20),
      dueDate: day(-6),
      contactId: kunde!.id,
      taxes: [{ rate: 1900, net: 10_000, tax: 1_900 }],
      assetDisposal: true,
    };
    const antwort = await page.request.post("/api/v1/rechnungen/extern", {
      headers: auth,
      multipart: {
        datei: { name: "Rechnung-API-1.pdf", mimeType: "application/pdf", buffer: await fremdesPdf(page, "API-1") },
        angaben: JSON.stringify(angaben),
      },
    });
    expect(antwort.status()).toBe(201);
    const eintrag = (await antwort.json()) as { id: string; status: string };
    expect(eintrag.status).toBe("offen");

    // Die API bucht nichts: Die Datei wartet mit dem Namen des Tokens als Quelle
    await gehe(page, "/rechnungen");
    const karte = page.getByRole("region", { name: "Zu übernehmen" });
    await expect(karte.getByText("REST-API · Webshop-Anbindung")).toBeVisible();
    await karte.getByRole("button", { name: "Übernehmen API-1" }).click();
    await expect(page.getByText("Über die REST-API (Webshop-Anbindung):")).toContainText("Rechnung-API-1.pdf");
    await expect(page.getByLabel("Rechnungsnummer")).toHaveValue("API-1");
    await expect(page.getByLabel("Netto 1 (€)")).toHaveValue("100,00");
    // #2873: Verkauf aus dem Anlagevermögen aus den Angaben
    await expect(page.getByLabel("Verkauf aus dem Anlagevermögen", { exact: true })).toHaveText("Ja");
    await absenden(page);
    await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: "Rechnung API-1" })).toBeVisible();

    const stand = (await (await page.request.get(`/api/v1/rechnungen/extern/${eintrag.id}`, { headers: auth })).json()) as {
      status: string;
      invoiceId: string;
    };
    expect(stand.status).toBe("uebernommen");
    expect(page.url()).toContain(stand.invoiceId);
  });
});

test("Zu übernehmen: „Alle eindeutigen übernehmen“ übernimmt nach der Rückfrage die eindeutigen, das PDF ohne E-Rechnung öffnet im Formular (#2628)", async () => {
  await mitDatenbank(async (sql) => {
    await sql`delete from inbox_outgoing`;
    // ZUGFeRD aus einem Shop an den Kunden aus der Einrichtung: 25,13 € netto, 19 % USt 4,77 €, brutto 29,90 €
    const kunde = CUSTOMERS[0]!;
    const kaeufer = { name: kunde.name, strasse: kunde.street, plz: kunde.zip, ort: kunde.city, land: "DE" };
    const bestellung = async (nummer: string) =>
      Buffer.from(
        (
          await buildEInvoice({
            ...sampleDocument({
              number: nummer,
              buyer: kaeufer,
              lines: [{ description: "Bestellung", quantity: 1000, unit: "Stk.", unitPrice: 2_513, taxRate: 1900 }],
            }),
            issueDate: day(-3),
            dueDate: day(11),
            serviceFrom: day(-3),
            serviceTo: day(-3),
          })
        ).pdf,
      );
    await imPostfachAblegen(sql, "EI-1", await bestellung("EI-1"));
    await imPostfachAblegen(sql, "EI-2", await bestellung("EI-2"));
    await imPostfachAblegen(sql, "EI-3");

    await gehe(page, "/rechnungen");
    const karte = page.getByRole("region", { name: "Zu übernehmen" });
    await karte.getByRole("button", { name: "Alle eindeutigen übernehmen" }).click();
    // Wie beim Festschreiben: Anzahl, Summe und je Rechnung Nummer, Kunde und Betrag; gebucht ist noch nichts
    const dialog = page.getByRole("dialog", { name: "2 Ausgangsrechnungen übernehmen?" });
    await expect(dialog).toContainText("59,80 €");
    await expect(dialog).toContainText(`EI-1 · ${kunde.name} · 19 % USt · 29,90 €`);
    await expect(dialog).toContainText("Eine weitere braucht das Formular");
    expect(await axeVerstoesse(page)).toEqual([]);
    expect(await sql`select count(*)::int as n from invoices where number like 'EI-%'`).toEqual([{ n: 0 }]);
    await dialog.getByRole("button", { name: "Übernehmen" }).click();

    // Danach öffnet nur das PDF ohne E-Rechnung im Formular
    await expect(page.getByRole("form", { name: "Angaben zur Rechnung" })).toBeVisible();
    await expect(page.getByText("Per E-Mail von Webshop:")).toContainText("Rechnung-EI-3.pdf");
    const rechnungen = await sql`select number, status, payment_reference from invoices where number like 'EI-%' order by number`;
    expect(rechnungen.map((r) => ({ ...r }))).toEqual([
      { number: "EI-1", status: "final", payment_reference: "EI-1" },
      { number: "EI-2", status: "final", payment_reference: "EI-2" },
    ]);
    await page.getByRole("button", { name: "Abbrechen" }).click();
    await expect(karte.getByRole("status")).toContainText("2 Ausgangsrechnungen übernommen. Im Formular:");
    await expect(karte.getByRole("status")).toContainText("EI-3: Das PDF enthält keine E-Rechnung.");
    await expect(karte.getByText("1 offen")).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});

test("Abgerufene Mails: eine abgelegte Ausgangsrechnung steht nicht als „Übersprungen“ da", async () => {
  await mitDatenbank(async (sql) => {
    // So protokolliert der Abruf eine Mail aus dem Ausgangsordner, deren PDF neu abgelegt wurde (inbox.ts, processMessage)
    await sql`insert into inbox_messages (message_id, sender, subject, direction) values ('ausgang: <ml-1@shop.example>', 'rechnung@shop.example', 'Rechnung ML-1', 'ausgang')`;
    await gehe(page, "/einstellungen?bereich=email");
    const zeile = page.getByRole("region", { name: "Abgerufene Mails" }).getByRole("listitem").filter({ hasText: "Rechnung ML-1" });
    await expect(zeile).toBeVisible();
    await expect(zeile).not.toContainText("Übersprungen");
  });
});

for (const { art, nummer, titel } of [
  { art: "eigene Rechnung", nummer: "FS-3543", titel: "Als Ausgangsrechnung übernommen" },
  { art: "Gutschrift", nummer: "GS-3543", titel: "Als Gutschrift übernommen" },
]) {
  test(`${art} als Beleg hochgeladen, dann als Ausgangsrechnung: Der Beleg ist erledigt und verweist auf die Rechnung (#3543)`, async () => {
    const pdf = await fremdesPdf(page, nummer);
    await gehe(page, "/belege");
    await page.locator("input[type=file][multiple]").setInputFiles([{ name: `${nummer}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(pdf) }]);
    await expect(page.getByText(`${nummer}.pdf: abgelegt.`)).toBeVisible();

    await formularOeffnen(page);
    await datei(page, `${nummer}.pdf`, pdf);
    if (art === "Gutschrift") {
      await page.getByLabel("Der Kunde hat diese Rechnung ausgestellt (Gutschrift)").check();
      await page.getByLabel("Nummer der Gutschrift").fill(nummer);
      await page.getByLabel("Gutschriftdatum").fill(day(-7));
      await page.getByLabel("Netto 1 (€)").fill("9,02");
      await page.getByLabel("Steuer 1 (€)").fill("1,71");
    } else {
      await angabenEintragen(nummer);
    }
    await kundeWaehlen(page, KUNDE);
    await page.getByRole("button", { name: "Übernehmen", exact: true }).click();
    await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);

    await gehe(page, "/belege");
    await page
      .getByRole("link", { name: new RegExp(`${nummer}\\.pdf`) })
      .first()
      .click();
    await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
    const hinweis = page.getByRole("status").filter({ hasText: titel });
    await expect(hinweis).toBeVisible();
    await expect(page.getByRole("button", { name: "Buchen", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Rückgängig" })).toHaveCount(0);
    expect(await axeVerstoesse(page)).toEqual([]);
    await hinweis.getByRole("link", { name: "Zur Rechnung" }).click();
    await expect(page.getByRole("heading", { name: `Rechnung ${nummer}` })).toBeVisible();
  });
}

test("Beleg-Gutschrift: erkannt, ohne zweiten Upload übernommen, Beleg abgelegt (#2584)", async () => {
  // Ohne KI-Auslesung erkennt Haben die Gutschrift am Titel und an der eigenen Steuernummer im Text
  const pdf = textPdf([
    [
      "\n\n\n\n\nPrintshop Nord GmbH | Hafenweg 3 | DE-20457 Hamburg",
      "Mustermann IT · Max Mustermann",
      "Musterstraße 12",
      "93047 Regensburg",
      "Provisionsgutschrift Nr. PG-2026-0815",
      "08/2026 Steuernummer: 198/113/10010",
      "Designpreis 9,02 EUR 1,71 EUR 10,73 EUR",
    ].join("\n"),
  ]);
  await gehe(page, "/belege");
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: "provisionsgutschrift.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf) }]);
  await expect(page.getByText("provisionsgutschrift.pdf: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /provisionsgutschrift\.pdf/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);

  const hinweis = page.getByRole("status").filter({ hasText: "Gutschrift deines Kunden an dich" });
  await expect(hinweis).toBeVisible();
  await hinweis.getByRole("button", { name: "Als Gutschrift übernehmen" }).click();
  const frage = page.getByRole("dialog", { name: "Als Gutschrift übernehmen?" });
  await frage.getByRole("button", { name: "Übernehmen" }).click();

  // Dieselbe Datei liegt jetzt unter „Zu übernehmen“; das Formular öffnet mit der Belegart Gutschrift
  await page.waitForURL(/rechnungen\?uebernehmen=/);
  await expect(page.getByRole("heading", { name: "Ausgangsrechnung hochladen" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Gutschrift", exact: true })).toBeVisible();
  await expect(page.getByLabel("Nummer der Gutschrift")).toBeEditable();
  // Ohne Auslesung trägt der Nutzer Nummer und Datum ein; die Fälligkeit darf leer bleiben
  await page.getByLabel("Nummer der Gutschrift").fill("PG-2026-0815");
  await page.getByLabel("Gutschriftdatum").fill(day(-7));
  await expect(page.getByLabel("Fällig am")).toHaveValue("");
  await kundeWaehlen(page, KUNDE);
  await page.getByLabel("Netto 1 (€)").fill("9,02");
  await page.getByLabel("Steuer 1 (€)").fill("1,71");
  await page.getByRole("button", { name: "Übernehmen", exact: true }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Rechnung PG-2026-0815" })).toBeVisible();

  // Der Beleg bleibt als Original, gilt aber als abgelegt; gebucht ist die Ausgangsrechnung
  await gehe(page, "/belege");
  await page
    .getByRole("link", { name: /provisionsgutschrift\.pdf/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Als Gutschrift übernommen").first()).toBeVisible();
  const sql = testClient(databaseUrlFuer("fremdrechnung"), { max: 1, onnotice: () => {} });
  try {
    expect(await sql`select number, due_date::text, note from invoices where number = 'PG-2026-0815'`).toEqual([
      { number: "PG-2026-0815", due_date: day(-7), note: expect.stringContaining("Gutschrift") },
    ]);
    expect(await sql`select abgelegt_grund from documents where filename = 'provisionsgutschrift.pdf'`).toEqual([{ abgelegt_grund: "gutschrift" }]);
  } finally {
    await sql.end();
  }
  expect(pageErrors).toEqual([]);
});
