import { expect, type Locator, type Page, test } from "@playwright/test";
import { direktBuchen, wegWaehlen } from "./bank-panel.ts";
import { databaseUrlFuer, portFuer } from "./durchlaeufe.ts";
import { einrichten } from "./einrichtung.ts";
import { gehe } from "./warten.ts";
import { pickOption } from "./pick-option.ts";
import { testClient } from "../src/server/test-db-client.ts";

/**
 * Umsätze von Hand (#1867): Auf einem Bankkonto ohne Abruf einen Umsatz eintragen, die Fundstelle nachtragen und ihn
 * stornieren. Vor dem letzten importierten Tag lehnt Haben den Eintrag ab: Ein Konto bekommt Umsätze aus einer Quelle.
 * Danach „Zahlung von Hand eintragen“ an Rechnung und Beleg: vorbelegt, eingetragen und gleich zugeordnet, zuletzt dasselbe
 * auf einem Zahlungsdienstleister ohne Abruf (#2914).
 */

const DURCHLAUF = "bank-von-hand";

type Posten = { rechnung: string; nummer: string; beleg: string };

/**
 * Ein importierter Umsatz vom 02.10.2026, von Hand geht es danach weiter; dazu Rechnung und Beleg, beide offen, und ein Konto
 * „Anderer Zahlungsdienstleister“ ohne Abruf und ohne Quelle (#2914)
 */
async function kontoAnlegen(): Promise<{ kontoId: string; dienstleisterId: string; posten: Posten }> {
  const url = databaseUrlFuer(DURCHLAUF);
  if (!new URL(url).pathname.endsWith("bank_von_hand_e2e")) throw new Error("Eigene E2E-Datenbank fehlt.");
  Object.assign(process.env, {
    DATABASE_URL: url,
    BETTER_AUTH_URL: `http://localhost:${portFuer(DURCHLAUF)}`,
    BETTER_AUTH_SECRET: "e2e-geheimnis-mindestens-zweiunddreissig-zeichen",
    HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    DOCUMENTS_DIR: `${process.env.E2E_DOCUMENTS_DIR ?? "test-results/e2e-belege"}-${DURCHLAUF}`,
  });
  const { closeDatabase } = await import("../src/server/db/index.ts");
  try {
    const bank = await import("../src/server/modules/bank/index.ts");
    const kopf = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
    const zeile = ["02.10.26", "02.10.26", "Gebucht", "Erika Beispiel", "Mustermann IT", "Rechnung 2026-041", "Eingang", "", "238,00", "", "", ""];
    const bytes = new TextEncoder().encode(`﻿${kopf}${zeile.map((c) => `"${c}"`).join(";")}\n`);
    const { accountId } = await bank.importStatement("system:bank-von-hand-e2e", { bytes, filename: "auszug-oktober.csv" }, null);
    const dienstleister = await bank.createProviderAccount("system:bank-von-hand-e2e", { name: "Broker Provisionen", provider: "sonstige" });
    return { kontoId: accountId, dienstleisterId: dienstleister.id, posten: await postenAnlegen() };
  } finally {
    await closeDatabase();
  }
}

/** Eine offene Rechnung über 238,00 € und ein gebuchter Beleg über 119,00 € „Über das Geschäftskonto“, angelegt wie im Modul */
async function postenAnlegen(): Promise<Posten> {
  const actor = "system:bank-von-hand-e2e";
  const contacts = await import("../src/server/modules/stammdaten/contacts.ts");
  const invoices = await import("../src/server/modules/rechnungen/index.ts");
  const documents = await import("../src/server/modules/belege/documents.ts");
  const { kleinunternehmerStand } = await import("../src/server/modules/auswertungen/test-umsatz-stand.ts");
  const kunde = await contacts.createContact(actor, {
    kundennummer: "",
    name: "Nordwerk Software GmbH",
    strasse: "Hafenstraße 5",
    plz: "20457",
    ort: "Hamburg",
    land: "DE",
    email: "buchhaltung@nordwerk.example",
    ustId: "",
    iban: "",
    leitwegId: "",
    defaultFormat: null,
  });
  const entwurf = await invoices.createDraft(actor, {
    contactId: kunde.id,
    issueDate: "2026-10-01",
    serviceFrom: null,
    serviceTo: null,
    paymentTermDays: 14,
    format: "zugferd",
    note: "",
    lines: [{ description: "Wartung September", quantity: 1000, unit: "Psch.", unitPrice: 20_000, taxRate: 1900 }],
  });
  const rechnung = await invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand);
  const { id: beleg } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 7]), filename: "lizenz.jpg" });
  await documents.updateDocument(actor, beleg, {
    supplierName: "Codewerk Lizenzen GmbH",
    supplierUstId: "",
    invoiceNumber: "L-4711",
    documentDate: "2026-10-03",
    dueDate: null,
    payment: "bank",
    note: "",
    amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
    positions: [{ category: "software", taxRate: 1900, net: 10_000 }],
  });
  await documents.bookDocument(actor, beleg);
  return { rechnung: rechnung.id, nummer: rechnung.number ?? "", beleg };
}

/** „Umsatz eintragen …“ im Menü des gewählten Kontos */
async function umsatzEintragen(page: Page, konto: string) {
  await page.getByRole("button", { name: `Aktionen für ${konto}` }).click();
  await page.getByRole("menuitem", { name: "Umsatz eintragen …" }).click();
}

/** Zeile mit einer Angabe zum gewählten Umsatz */
const angabe = (zuordnung: Locator, name: string) => zuordnung.locator(".fact-row", { has: zuordnung.page().getByText(name, { exact: true }) });

test("Umsatz von Hand eintragen, Fundstelle nachtragen und stornieren", async ({ page }) => {
  await einrichten(page);
  const { kontoId, dienstleisterId, posten } = await kontoAnlegen();
  await gehe(page, `/bank?konto=${kontoId}`);
  const umsaetze = page.getByRole("region", { name: "Umsätze", exact: true });
  const dialog = page.getByRole("dialog", { name: /Umsatz eintragen/ });
  const formular = (datum: string) => async () => {
    await dialog.getByLabel("Buchungstag").fill(datum);
    await dialog.getByLabel("Betrag in €").fill("49,90");
    await dialog.getByLabel("Gegenpartei", { exact: true }).fill("Büromarkt Nord");
    await dialog.getByLabel("Verwendungszweck").fill("Druckerpapier");
    await dialog.getByRole("button", { name: "Eintragen" }).click();
  };

  // Leer abgeschickt: Die Meldung steht am Feld, der Fokus dort, keine Blase des Browsers (reportValidity zeigte sie
  // auch mit noValidate, HTML Standard „report validity“)
  await umsatzEintragen(page, "Girokonto");
  await page.evaluate(() => {
    const original = HTMLFormElement.prototype.reportValidity;
    const fenster = window as unknown as { blasen: number };
    fenster.blasen = 0;
    HTMLFormElement.prototype.reportValidity = function (this: HTMLFormElement) {
      const gueltig = original.call(this);
      if (!gueltig) fenster.blasen++;
      return gueltig;
    };
  });
  await dialog.getByRole("button", { name: "Eintragen" }).click();
  const buchungstag = dialog.getByLabel("Buchungstag");
  await expect(buchungstag).toBeFocused();
  await expect(buchungstag).toHaveAccessibleDescription(/Buchungstag fehlt\./);
  expect(await page.evaluate(() => (window as unknown as { blasen: number }).blasen)).toBe(0);

  // Am oder vor dem letzten importierten Tag nicht
  await formular("2026-10-02")();
  await expect(dialog.getByRole("alert")).toContainText(/Für .+ sind Umsätze bis 02\.10\.2026 importiert\./);

  await formular("2026-10-05")();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/[?&]umsatz=[0-9a-f-]{36}/);
  const zuordnung = page.getByRole("complementary", { name: "Zuordnung" });
  await expect(zuordnung).toContainText("Büromarkt Nord");
  await expect(angabe(zuordnung, "Von Hand")).toContainText(/eingetragen \d\d\.\d\d\.\d{4}/);
  await expect(angabe(zuordnung, "Fundstelle")).toHaveCount(0);
  const zeile = umsaetze.locator(".tx-row", { hasText: "Büromarkt Nord" });
  await expect(zeile).toContainText("−49,90 €");
  await expect(zeile).toContainText("von Hand · Druckerpapier");

  await wegWaehlen(zuordnung, "Fundstelle eintragen");
  await zuordnung.getByLabel("Fundstelle auf dem Kontoauszug").fill("Auszug 10/2026, Position 3");
  await zuordnung.getByRole("button", { name: "Fundstelle speichern" }).click();
  await expect(angabe(zuordnung, "Fundstelle")).toContainText("Auszug 10/2026, Position 3");

  await wegWaehlen(zuordnung, "Umsatz stornieren");
  const rueckfrage = page.getByRole("dialog", { name: "Umsatz stornieren?" });
  await expect(rueckfrage).toContainText("05.10.2026");
  await expect(rueckfrage).toContainText("Büromarkt Nord");
  await rueckfrage.getByRole("button", { name: "Stornieren" }).click();
  await expect(angabe(zuordnung, "Von Hand")).toContainText("storniert");
  await zuordnung.getByRole("button", { name: "Weitere Möglichkeiten" }).click();
  await expect(zuordnung.getByRole("menuitem")).toHaveText(["Fundstelle ändern"]);
  await page.keyboard.press("Escape");
  // Das Storno bleibt: keine Aufhebung der Verrechnung
  await expect(zuordnung).toContainText("Verrechnet");
  await expect(zuordnung.getByRole("button", { name: "Aufheben" })).toHaveCount(0);

  await gehe(page, `/bank?konto=${kontoId}&filter=alle`);
  const gegenzeile = umsaetze.locator(".tx-row", { hasText: "Storno: Druckerpapier" });
  await expect(gegenzeile).toContainText("+49,90 €");
  await gegenzeile.click();
  await expect(angabe(zuordnung, "Von Hand")).toContainText("Storno");
  await expect(zuordnung.getByRole("button", { name: "Weitere Möglichkeiten" })).toHaveCount(0);

  await test.step("Zahlung von Hand an der Rechnung: vorbelegt, eingetragen und zugeordnet", async () => {
    await gehe(page, `/rechnungen/${posten.rechnung}`);
    const zahlungen = page.getByRole("region", { name: "Zahlungen" });
    await zahlungen.getByRole("link", { name: "Zahlung von Hand eintragen" }).click();
    const zahlung = page.getByRole("dialog", { name: `Zahlung von Hand eintragen: Rechnung ${posten.nummer}` });
    await expect(zahlung.getByLabel("Betrag in €")).toHaveValue("238,00");
    await expect(zahlung.getByLabel("Gegenpartei", { exact: true })).toHaveValue("Nordwerk Software GmbH");
    await expect(zahlung.getByLabel("Verwendungszweck")).toHaveValue(posten.nummer);
    await expect(zahlung).toContainText("Eingang (Geld kommt an)");
    await zahlung.getByLabel("Fundstelle auf dem Kontoauszug").fill("Auszug 12/2026, Blatt 1, Position 2");
    await zahlung.getByRole("button", { name: "Eintragen und zuordnen" }).click();
    await expect(zahlung).toBeHidden();
    await expect(page).not.toHaveURL(/[?&]rechnung=/);
    await expect(angabe(zuordnung, "Fundstelle")).toContainText("Auszug 12/2026, Blatt 1, Position 2");
    await expect(zuordnung).toContainText(`Rechnung ${posten.nummer}`);

    await gehe(page, `/rechnungen/${posten.rechnung}`);
    await expect(zahlungen.getByRole("link", { name: /^Bank$/ })).toBeVisible();
    await expect(zahlungen.getByRole("link", { name: "Zahlung von Hand eintragen" })).toHaveCount(0);

    // Am Beleg ein Teilbetrag: Der Rest bleibt offen und ist beim nächsten Mal vorbelegt
    await gehe(page, `/belege/${posten.beleg}`);
    await zahlungen.getByRole("link", { name: "Zahlung von Hand eintragen" }).click();
    const belegZahlung = page.getByRole("dialog", { name: "Zahlung von Hand eintragen: Beleg L-4711" });
    await expect(belegZahlung).toContainText("Ausgang (Geld geht ab)");
    await expect(belegZahlung.getByLabel("Betrag in €")).toHaveValue("119,00");
    await belegZahlung.getByLabel("Betrag in €").fill("100,00");
    await belegZahlung.getByRole("button", { name: "Eintragen und zuordnen" }).click();
    await expect(belegZahlung).toBeHidden();
    await gehe(page, `/belege/${posten.beleg}`);
    await zahlungen.getByRole("link", { name: "Zahlung von Hand eintragen" }).click();
    await expect(page.getByRole("dialog", { name: "Zahlung von Hand eintragen: Beleg L-4711" }).getByLabel("Betrag in €")).toHaveValue("19,00");
  });

  await test.step("Anfangsbestand (#2735): ohne Salden im Auszug rechnet Haben den Saldo aus ihm und den Umsätzen", () =>
    anfangsbestandEintragen(page, kontoId));

  await test.step("Zahlungsdienstleister ohne Abruf (#2914): eintragen mit Fundstelle beim Anbieter", async () =>
    dienstleisterEintragen(page, dienstleisterId));
  await test.step("Kostenstellen des Kontos im Bankabgleich je Teil ändern (#2521)", () => kostenstellenBuchen(page, kontoId));
});

/** Gegenrechnung: Eingang 25,00 und Ausgang 4,50 ergeben ohne Anfangsbestand 20,50 auf der Karte des Dienstleisters */
async function dienstleisterEintragen(page: Page, kontoId: string) {
  await gehe(page, `/bank?konto=${kontoId}`);
  const umsaetze = page.getByRole("region", { name: "Umsätze", exact: true });
  const dialog = page.getByRole("dialog", { name: "Umsatz eintragen: Broker Provisionen" });
  for (const [richtung, betrag, zweck] of [
    ["Eingang (Geld kommt an)", "25,00", "Provision Oktober"],
    ["Ausgang (Geld geht ab)", "4,50", "Kontogebühr Oktober"],
  ] as const) {
    await umsatzEintragen(page, "Broker Provisionen");
    await expect(dialog).toContainText("Die Kontoübersicht oder Abrechnung des Anbieters bleibt der Beleg");
    await dialog.getByLabel(richtung).check();
    await dialog.getByLabel("Buchungstag").fill("2026-10-06");
    await dialog.getByLabel("Betrag in €").fill(betrag);
    await dialog.getByLabel("Gegenpartei", { exact: true }).fill("Beispiel Broker AG");
    await dialog.getByLabel("Verwendungszweck").fill(zweck);
    await dialog.getByLabel("Fundstelle in der Kontoübersicht des Anbieters").fill("Abrechnung 10/2026, Zeile 2");
    await dialog.getByRole("button", { name: "Eintragen" }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(umsaetze.locator(".tx-row", { hasText: "Provision Oktober" })).toContainText("von Hand · Provision Oktober");
  const zuordnung = page.getByRole("complementary", { name: "Zuordnung" });
  // Der zweite Umsatz ist erst mit der Antwort des Servers gewählt: Bis dahin steht die Zuordnung noch auf dem ersten, der
  // dieselbe Fundstelle trägt, und „Fundstelle ändern“ öffnet dessen Formular, das beim Wechsel auf den neuen verschwindet
  await expect(zuordnung).toContainText("Kontogebühr Oktober");
  await expect(angabe(zuordnung, "Fundstelle")).toContainText("Abrechnung 10/2026, Zeile 2");
  await wegWaehlen(zuordnung, "Fundstelle ändern");
  await expect(zuordnung.getByLabel("Fundstelle in der Kontoübersicht des Anbieters")).toHaveValue("Abrechnung 10/2026, Zeile 2");
  await expect(page.getByRole("navigation", { name: "Konten" }).getByRole("link", { name: /^Broker Provisionen/ })).toContainText("20,50");
}

async function kostenstellenBuchen(page: Page, kontoId: string) {
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e-bank-kost', true)`;
      await tx`insert into cost_centers (dimension, code, name, created_by)
        values ('kost1', 'PROJEKT', 'Projekt Nord', 'e2e-bank-kost'),
          ('kost2', 'NORD', 'Standort Nord', 'e2e-bank-kost'),
          ('kost1', 'NEU', 'Neue Kontovorgabe', 'e2e-bank-kost')`;
    });
    await gehe(page, `/bank?konto=${kontoId}&filter=alle`);
    await page.getByRole("button", { name: "Aktionen für Girokonto" }).click();
    await page.getByRole("menuitem", { name: "Name und Zweck …" }).click();
    const dialog = page.getByRole("dialog", { name: "Name und Zweck" });
    await expect(dialog.getByRole("combobox", { name: "KOST1 für Direktbuchungen" })).toHaveAttribute("aria-haspopup", "listbox");
    await pickOption(dialog.getByLabel("KOST1 für Direktbuchungen", { exact: true }), "PROJEKT Projekt Nord");
    await pickOption(dialog.getByLabel("KOST2 für Direktbuchungen", { exact: true }), "NORD Standort Nord");
    await dialog.getByRole("button", { name: "Speichern" }).click();
    await expect(dialog).toBeHidden();

    await page
      .getByRole("link", { name: /Erika Beispiel/ })
      .first()
      .click();
    const panel = page.getByRole("complementary", { name: "Zuordnung" });
    await direktBuchen(panel);
    await panel.getByLabel("Buchen als").selectOption("kategorie");
    await expect(panel.getByLabel("KOST1", { exact: true })).toHaveText("PROJEKT Projekt Nord");
    await expect(panel.getByLabel("KOST2", { exact: true })).toHaveText("NORD Standort Nord");
    await wegWaehlen(panel, "Aufteilen");
    // Der Pfeil weicht dem Formular: Der Fokus geht mit, sonst buchte das nächste Enter
    await expect(panel.locator(":focus")).toHaveCount(1);
    const teile = panel.locator(".split-row");
    for (const [index, betrag] of ["119,00", "119,00"].entries()) {
      const teil = teile.nth(index);
      await teil.getByLabel(`Teil ${index + 1}`, { exact: true }).selectOption("kategorie");
      await teil.getByLabel("Betrag", { exact: true }).fill(betrag);
      await expect(teil.getByLabel("KOST1", { exact: true })).toHaveText("PROJEKT Projekt Nord");
    }
    await pickOption(teile.nth(1).getByLabel("KOST2", { exact: true }), "Ohne Kostenstelle");
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e-bank-kost-zweiter-tab', true)`;
      await tx`update bank_accounts set default_kost1_id = (select id from cost_centers where code = 'NEU') where id = ${kontoId}`;
    });
    await panel.getByRole("button", { name: "Aufteilen und buchen" }).click();
    await expect(panel.getByRole("button", { name: "Aufteilen und buchen" })).toBeHidden();
    const zuordnungen = await sql`select kost1, kost2 from journal_lines where kost1 = 'PROJEKT' order by kost2 nulls last`;
    // Je Teil die Erlöszeile mit KOST1 und KOST2 der Wahl, dazu die Umsatzsteuerzeile mit der KOST1 des Erlöses, ohne KOST2 (#484)
    expect(zuordnungen).toEqual([
      { kost1: "PROJEKT", kost2: "NORD" },
      { kost1: "PROJEKT", kost2: null },
      { kost1: "PROJEKT", kost2: null },
      { kost1: "PROJEKT", kost2: null },
    ]);

    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e-bank-kost', true)`;
      await tx`update cost_centers set archived_at = now() where dimension = 'kost2' and code = 'NORD'`;
    });
    await gehe(page, `/bank?konto=${kontoId}&filter=alle`);
    await page.getByRole("button", { name: "Aktionen für Girokonto" }).click();
    await page.getByRole("menuitem", { name: "Name und Zweck …" }).click();
    const archiviert = dialog.getByRole("combobox", { name: "KOST2 für Direktbuchungen", exact: true });
    await expect(archiviert).toHaveText("NORD Standort Nord (archiviert)");
    await pickOption(archiviert, "Ohne Kostenstelle");
    await expect(archiviert).toBeFocused();
    await dialog.getByRole("button", { name: "Speichern" }).click();
    await expect(dialog).toBeHidden();
    expect(await sql`select default_kost2_id from bank_accounts where id = ${kontoId}`).toEqual([{ default_kost2_id: null }]);
  } finally {
    await sql.end();
  }
}

/**
 * Gegenrechnung: Import +238,00, von Hand −49,90 und das Storno +49,90, die Zahlung der Rechnung +238,00 und des Belegs
 * −100,00 sind 376,00; mit 1.000,00 am Tag vor dem ersten Umsatz steht 1.376,00 auf der Karte.
 */
async function anfangsbestandEintragen(page: Page, kontoId: string) {
  await gehe(page, `/bank?konto=${kontoId}`);
  const karte = page.getByRole("navigation", { name: "Konten" }).getByRole("link", { name: /^Girokonto/ });
  await expect(karte).not.toContainText("€");
  await page.getByRole("button", { name: "Aktionen für Girokonto" }).click();
  await page.getByRole("menuitem", { name: "Name und Zweck …" }).click();
  const dialog = page.getByRole("dialog", { name: "Name und Zweck" });
  await expect(dialog.getByLabel("Stichtag")).toHaveValue("01.10.2026");
  await expect(dialog.getByLabel("Anfangsbestand")).toHaveAccessibleDescription(/Trag den Stand nicht zusätzlich als Umsatz ein/);
  // Ein Privatkonto zeigt keinen Stand
  await dialog.getByLabel("Zweck", { exact: true }).selectOption("privat");
  await expect(dialog.getByLabel("Anfangsbestand")).toHaveCount(0);
  await dialog.getByLabel("Zweck", { exact: true }).selectOption("geschaeft");
  await dialog.getByLabel("Anfangsbestand").fill("1.000,00");
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog).toBeHidden();
  await expect(karte).toContainText("1.376,00");
  // Die Übersicht zeigt denselben Stand
  await gehe(page, "/");
  await expect(page.locator(".card", { hasText: "Kontostand Girokonto" })).toContainText("1.376,00 €");
  await expect(page.locator(".card", { hasText: "Kontostand Girokonto" })).toContainText("Anfangsbestand plus Umsätze");
}
