import { erwarteOffen } from "./bank-panel.ts";
import { expect, type Page, test } from "@playwright/test";
import { day } from "./daten.ts";
import {
  axeVerstoesse,
  CUSTOMERS,
  durchlaufSeite,
  einrichten,
  INVOICES,
  kontaktAnlegen,
  rechnungFestschreiben,
  zahlungsdienstleisterKonto,
} from "./einrichtung.ts";
import { gehe, warteAufSeite } from "./warten.ts";

/**
 * Eigener Durchlauf zu #1417: Zahlung und Gebühr eines Zahlungsdienstleisters stehen in der Bankliste in einer Zeile und
 * lassen sich in einem Schritt zuordnen. Geprüft wird, was der Nutzer sieht und klickt; die Buchungen (SKR03/SKR04,
 * Ist/Soll, Gebühr an Beleg, Rücknahme) prüft bank/zahlung-gebuehr.test.ts.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];
let rechnungPfad = "";

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
});

test.afterAll(async () => {
  await page.context().close();
});

// Rheinpixel GmbH, 1.725,50 € brutto; Stripe behält 30,00 € ein
const RECHNUNG = INVOICES[2]!;
const zeilen = () => page.locator(".tx-row");
const panel = () => page.getByRole("complementary", { name: "Zuordnung" });

async function stripeImport(csv: string) {
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "stripe.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  const nachfrage = page.getByRole("form", { name: "Konto für stripe.csv" });
  await expect(page.getByText("stripe.csv: Export eines Zahlungsdienstleisters. Wähle das Konto des Dienstleisters.")).toBeVisible({ timeout: 30_000 });
  await expect(nachfrage.getByLabel("Konto")).toHaveValue(/.+/);
  await expect(nachfrage.getByLabel("Konto").locator("option:checked")).toHaveText("Stripe");
  await nachfrage.getByRole("button", { name: "Importieren" }).click();
  await expect(page.getByText(/4 neue Umsätze für Stripe/)).toBeVisible({ timeout: 30_000 });
}

test("Einrichtung mit einer festgeschriebenen Rechnung und einem Stripe-Konto mit zwei Zahlungen", async () => {
  await einrichten(page);
  await kontaktAnlegen(page, CUSTOMERS[2]!);
  await rechnungFestschreiben(page, RECHNUNG);
  rechnungPfad = new URL(page.url()).pathname;

  await gehe(page, "/bank");
  await zahlungsdienstleisterKonto(page, { anbieter: "Stripe", name: "Stripe" });

  const csv = [
    "balance_transaction_id,created_utc,available_on_utc,currency,gross,fee,net,reporting_category,description,customer_name",
    `txn_e2e_a,${day(-5)} 09:00:00,${day(2)} 00:00:00,eur,1725.50,30.00,1695.50,charge,,Rheinpixel GmbH`,
    `txn_e2e_b,${day(-4)} 10:30:00,${day(3)} 00:00:00,eur,40.00,1.45,38.55,charge,Spende,`,
  ].join("\n");
  await stripeImport(csv);
});

test("Zahlung und Gebühr stehen in einer Zeile, die Gebühr unter dem Betrag", async () => {
  await gehe(page, "/bank?filter=offen");
  // Vier Umsätze (zwei Zahlungen, zwei Gebühren), zwei Zeilen, und der Filter zählt Zeilen
  await expect(zeilen()).toHaveCount(2);
  await erwarteOffen(page, 2);
  const rheinpixel = zeilen().filter({ hasText: "Rheinpixel GmbH" });
  await expect(rheinpixel).toContainText("+1.725,50 €");
  await expect(rheinpixel).toContainText("Gebühr −30,00 €");
  await expect(zeilen().filter({ hasText: "Spende" })).toContainText("Gebühr −1,45 €");
  await expect(zeilen().filter({ hasText: "Gebühr · txn_" })).toHaveCount(0);
});

test("Zahlung ohne passenden Posten bietet die Gebühr nicht zum Mitbuchen an", async () => {
  await zeilen().filter({ hasText: "Spende" }).click();
  await warteAufSeite(page);
  await expect(panel()).toBeVisible();
  await expect(panel().getByRole("checkbox", { name: /Gebühr .* mitbuchen/ })).toHaveCount(0);
  await expect(panel().getByRole("button", { name: "Zuordnen und Gebühr buchen" })).toHaveCount(0);
});

test("Zuordnen und Gebühr buchen: beide Umsätze sind erledigt, danach stehen sie einzeln da und lassen sich einzeln aufheben", async () => {
  await zeilen().filter({ hasText: "Rheinpixel GmbH" }).click();
  await warteAufSeite(page);
  const mitbuchen = panel().getByRole("checkbox", { name: "Gebühr 30,00 € mitbuchen" });
  // Standard: aus. Die Gebühr eines Dienstleisters aus dem Ausland fällt meist unter § 13b, ihr Beleg gibt es erst später
  await expect(mitbuchen).not.toBeChecked();
  await expect(panel().getByRole("button", { name: "Zuordnen", exact: true })).toBeVisible();
  await expect(panel().getByLabel("Steuer der Gebühr")).toHaveCount(0);
  await expect(panel()).toContainText("Ohne Häkchen bleibt die Gebühr offen");
  await mitbuchen.check();
  await expect(panel()).toContainText("wird Aufwand");
  // Ohne Beleg wird die Gebühr ohne Steuer gebucht; für Vorsteuer oder § 13b gibt es die Auswahl darunter
  await expect(panel().getByLabel("Steuer der Gebühr")).toHaveValue("");
  expect(await axeVerstoesse(page)).toEqual([]);

  await panel().getByRole("button", { name: "Zuordnen und Gebühr buchen" }).click();
  // Beide Umsätze sind erledigt: am Filter bleibt die Zeile der Spende mit ihrer Gebühr offen
  await erwarteOffen(page, 1);

  await gehe(page, "/bank?filter=zugeordnet");
  // Beide Hälften sind zugeordnet und deshalb einzeln zu sehen, jede mit ihrer Zuordnung
  const zahlung = zeilen().filter({ hasText: "Rheinpixel GmbH" });
  const gebuehr = zeilen().filter({ hasText: "Gebühr · txn_e2e_a" });
  await expect(zahlung).toContainText("Zugeordnet");
  await expect(gebuehr).toContainText("Zugeordnet");
  await expect(gebuehr).toContainText("−30,00 €");

  await gebuehr.click();
  await warteAufSeite(page);
  await panel().getByRole("button", { name: "Aufheben", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Zuordnung aufheben" }).click();
  await erwarteOffen(page, 2);

  // Die Gebühr ist wieder offen; die Zahlung bleibt zugeordnet
  await gehe(page, "/bank?filter=offen");
  await expect(zeilen().filter({ hasText: "Gebühr · txn_e2e_a" })).toContainText("Beleg fehlt");
  await expect(zeilen().filter({ hasText: "Rheinpixel GmbH" })).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test("Von der Rechnung über „Bank“ unter Zahlungen zum Umsatz, dort steht die Buchung (#1855)", async () => {
  await gehe(page, rechnungPfad);
  const zahlungen = page.locator("section[aria-labelledby=payments-heading]");
  await zahlungen.getByRole("link", { name: "Bank", exact: true }).click();
  await page.waitForURL(/\/bank\?.*umsatz=/);
  await warteAufSeite(page);
  await expect(panel()).toContainText("Rheinpixel GmbH");
  await expect(
    panel()
      .getByRole("link", { name: /^Buchung vom / })
      .first(),
  ).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("Exakte Stripe-Zahlungen gemeinsam bestätigen und Gebühren offen lassen (#1847)", async () => {
  for (const [anzahl, brutto] of [
    ["1", "119,00"],
    ["2", "238,00"],
  ] as const) {
    await rechnungFestschreiben(page, { ...RECHNUNG, lines: [["Beratung", anzahl, "100,00"]], gross: brutto });
  }
  await gehe(page, "/bank");
  await stripeImport(
    [
      "balance_transaction_id,created_utc,available_on_utc,currency,gross,fee,net,reporting_category,description,customer_name",
      `txn_sammel_a,${day(-3)} 09:00:00,${day(2)} 00:00:00,eur,119.00,2.50,116.50,charge,Testzahlung eins,Rheinpixel GmbH`,
      `txn_sammel_b,${day(-2)} 10:30:00,${day(3)} 00:00:00,eur,238.00,3.50,234.50,charge,Testzahlung zwei,Rheinpixel GmbH`,
    ].join("\n"),
  );
  await gehe(page, "/bank?filter=offen");
  for (const zweck of ["Testzahlung eins", "Testzahlung zwei"]) {
    const zahlung = page.locator(".tx-wrap").filter({ hasText: zweck });
    await expect(zahlung).toContainText("Vorschlag: Rechnung");
    await zahlung.getByRole("checkbox", { name: /markieren/ }).check();
  }
  await page.getByRole("button", { name: "2 bestätigen", exact: true }).click();
  await expect(page.getByText("2 Umsätze bestätigt und gebucht.")).toBeVisible();
  for (const [id, betrag] of [
    ["txn_sammel_a", "−2,50 €"],
    ["txn_sammel_b", "−3,50 €"],
  ] as const) {
    const gebuehr = zeilen().filter({ hasText: `Gebühr · ${id}` });
    await expect(gebuehr).toContainText(betrag);
    await expect(gebuehr).toContainText("Beleg fehlt");
  }
  await expect(zeilen().filter({ hasText: /Testzahlung (eins|zwei)/ })).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
