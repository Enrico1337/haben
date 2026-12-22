import { type EbTransaction, enableBankingStatement } from "@haben/import";
import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { erwarteOffen, wegWaehlen } from "./bank-panel.ts";
import { databaseUrlFuer, portFuer } from "./durchlaeufe.ts";
import { einrichten, searchCombobox } from "./einrichtung.ts";
import { gehe, warteAufSeite } from "./warten.ts";

const DURCHLAUF = "bank-dubletten";
const URSPRUENGLICH = "TEST K UNDENREFERENZ X0";
const KANDIDAT = "TEST KUNDENREFERENZ X";

/** Zwei gebuchte Umsätze ohne Referenz aus getrennten Abrufen wie im Bericht #865. */
async function seedBankTransactions() {
  const url = databaseUrlFuer(DURCHLAUF);
  if (!new URL(url).pathname.endsWith("bank_dubletten_e2e")) throw new Error("Eigene E2E-Datenbank fehlt.");
  Object.assign(process.env, {
    DATABASE_URL: url,
    BETTER_AUTH_URL: `http://localhost:${portFuer(DURCHLAUF)}`,
    BETTER_AUTH_SECRET: "e2e-geheimnis-mindestens-zweiunddreissig-zeichen",
    HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  });

  const { closeDatabase } = await import("../src/server/db/index.ts");
  try {
    const { withActor } = await import("../src/server/db/actor.ts");
    const { storeBatch } = await import("../src/server/modules/bank/import-batch.ts");
    const { abrufNachVertrag } = await import("../src/server/modules/bank/vertrag-abruf.ts");
    const window = { dateFrom: "2026-10-01", dateTo: "2026-10-31" };
    const account = { uid: "musterkonto", account_id: { iban: "DE89370400440532013000" }, name: "Musterkonto" };
    let accountId: string | null = null;

    for (const [index, purpose] of [URSPRUENGLICH, KANDIDAT].entries()) {
      const transactions: EbTransaction[] = [
        {
          transaction_amount: { amount: "42.80", currency: "EUR" },
          credit_debit_indicator: "DBIT",
          status: "BOOK",
          booking_date: "2026-10-05",
          creditor: { name: "Musterfirma" },
          remittance_information: [purpose],
        },
      ];
      const fetchId = `e2e-bank-dubletten-${index}`;
      const { input } = abrufNachVertrag({
        identificationHash: account.uid,
        transactions,
        balances: [],
        ...window,
        now: new Date("2026-10-31T12:00:00Z"),
        fetchId,
        statement: enableBankingStatement({ account, transactions, balances: [], ...window }),
        source: { filename: fetchId, sha256: createHash("sha256").update(fetchId).digest("hex") },
      });
      const result = await withActor("system:bankabruf-e2e", (tx) => storeBatch(tx, input, accountId));
      accountId = result.accountId;
    }
    return { accountId, paypalId: await seedPayPalDatei() };
  } finally {
    await closeDatabase();
  }
}

/** Altbestand aus einem PayPal-Export ohne die Spalte „Auswirkung auf Guthaben“ (#2025). */
async function seedPayPalDatei() {
  const bank = await import("../src/server/modules/bank/index.ts");
  const actor = "e2e-dubletten";
  const konto = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
  const bytes = new TextEncoder().encode(
    [
      "Date,Name,Type,Status,Currency,Gross,Fee,Net,Transaction ID",
      "2026-10-06,Musterfirma,General Authorization,Completed,EUR,-42.00,0.00,-42.00,MEMO-42",
      "2026-10-06,Musterfirma,Express Checkout Payment,Completed,EUR,-42.00,0.00,-42.00,ZAHLUNG-42",
    ].join("\n"),
  );
  await bank.importStatement(actor, { bytes, filename: "paypal-alt.csv" }, konto.id);
  return konto.id;
}

test("Dublettenverdacht vergleichen, entscheiden und zurücknehmen", async ({ page }) => {
  await einrichten(page);
  const { accountId, paypalId } = await seedBankTransactions();
  await gehe(page, `/bank?konto=${accountId}&filter=alle`);

  const umsaetze = page.getByRole("region", { name: "Umsätze", exact: true });
  const kandidat = umsaetze.getByRole("link").filter({ hasText: KANDIDAT });
  await expect(kandidat).toContainText("Mögliche Dublette");
  await kandidat.click();
  await expect(page).toHaveURL(/[?&]umsatz=[0-9a-f-]{36}/);
  const auswahl = page.url();

  const pruefung = page.getByRole("region", { name: "Dublettenprüfung" });
  const heading = (name: string) => pruefung.getByRole("heading", { name, exact: true });
  const button = (name: string) => pruefung.getByRole("button", { name, exact: true });

  await expect(pruefung.getByText(URSPRUENGLICH, { exact: true })).toBeVisible();
  await expect(pruefung.getByText(KANDIDAT, { exact: true })).toBeVisible();
  await erwarteOffen(page, 2);

  await button("Keine Dublette").click();
  await expect(heading("Keine Dublette")).toBeVisible();
  await page.reload();
  await expect(heading("Keine Dublette")).toBeVisible();
  await erwarteOffen(page, 2);

  await button("Entscheidung zurücknehmen").click();
  await expect(heading("Mögliche Dublette")).toBeVisible();

  await button("Ist eine Dublette").click();
  await expect(heading("Bestätigte Dublette")).toBeVisible();
  await expect(kandidat.getByText("Dublette", { exact: true })).toBeVisible();
  await erwarteOffen(page, 1);
  await expect(page).toHaveURL(auswahl);

  await button("Entscheidung zurücknehmen").click();
  await expect(heading("Mögliche Dublette")).toBeVisible();
  await erwarteOffen(page, 2);
  await expect(page).toHaveURL(auswahl);

  const vorher = page.viewportSize();
  try {
    for (const [geraet, viewport] of [
      ["Desktop", { width: 1280, height: 900 }],
      ["Handy", { width: 375, height: 812 }],
    ] as const) {
      await test.step(`Manuelle Auswahl auf ${geraet}: prüfen und ohne Speichern abbrechen`, async () => {
        await page.setViewportSize(viewport);
        await gehe(page, `/bank?konto=${paypalId}&filter=alle`);
        await umsaetze.getByRole("link").filter({ hasText: "General Authorization" }).click();
        await expect(page).toHaveURL(/[?&]umsatz=[0-9a-f-]{36}/);
        const manuelleAuswahl = page.url();
        await gehe(page, manuelleAuswahl);
        const einstieg = page.getByRole("menuitem", { name: "Als Dublette markieren", exact: true });
        const wege = page.getByRole("button", { name: "Weitere Möglichkeiten", exact: true });
        await wege.focus();
        await wege.press("Enter");
        await einstieg.focus();
        await einstieg.press("Enter");

        const suche = page.getByRole("combobox", { name: "Originalumsatz", exact: true });
        const auswahlPruefen = page.getByRole("button", { name: "Auswahl prüfen", exact: true });
        await expect(auswahlPruefen).toBeEnabled();
        await auswahlPruefen.click();
        await expect(suche).toBeFocused();
        await expect(suche).toHaveAttribute("aria-invalid", "true");
        await expect(page.getByText("Wähle den Originalumsatz aus der Liste.", { exact: true })).toBeVisible();
        await searchCombobox(suche, "ZAHLUNG-42");
        const original = page.getByRole("listbox").getByRole("option");
        await expect(original).toHaveCount(1);
        await expect(original).toContainText("Express Checkout Payment");
        if (geraet === "Handy") {
          await expect(page.locator("dialog.option-sheet[open]")).toBeVisible();
          await original.click();
          await expect(page.locator("dialog.option-sheet[open]")).toHaveCount(0);
        } else {
          await suche.press("ArrowDown");
          await suche.press("Enter");
        }
        await erwarteOffen(page, 2);
        await auswahlPruefen.click();
        const bestaetigung = page.getByRole("dialog", { name: "Umsatz als Dublette markieren?", exact: true });
        await expect(bestaetigung).toContainText("General Authorization");
        await expect(bestaetigung).toContainText("Express Checkout Payment");
        const abbrechen = bestaetigung.getByRole("button", { name: "Abbrechen", exact: true });
        await expect(abbrechen).toBeFocused();
        if (geraet === "Handy") await abbrechen.click();
        else await page.keyboard.press("Escape");
        await expect(bestaetigung).toHaveCount(0);

        await page.reload();
        await wege.click();
        await expect(einstieg).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(pruefung).toHaveCount(0);
        await erwarteOffen(page, 2);
        await expect(page).toHaveURL(manuelleAuswahl);
      });
    }
  } finally {
    if (vorher) await page.setViewportSize(vorher);
  }

  await test.step("Dateidublette ohne automatischen Verdacht auswählen und zurücknehmen", async () => {
    await gehe(page, `/bank?konto=${paypalId}&filter=alle`);
    const memo = umsaetze.getByRole("link").filter({ hasText: "General Authorization" });
    await memo.click();
    await expect(page).toHaveURL(/[?&]umsatz=[0-9a-f-]{36}/);
    await warteAufSeite(page);
    await expect(page.getByRole("complementary", { name: "Zuordnung" })).toContainText("General Authorization");
    await erwarteOffen(page, 2);
    await wegWaehlen(page.getByRole("complementary", { name: "Zuordnung" }), "Als Dublette markieren");
    const suche = page.getByRole("combobox", { name: "Originalumsatz" });
    await page.getByRole("button", { name: "Auswahl prüfen" }).click();
    await expect(suche).toBeFocused();
    await expect(page.getByText("Wähle den Originalumsatz aus der Liste.")).toBeVisible();
    await suche.fill("Express");
    await page.getByRole("option", { name: /Express Checkout Payment/ }).click();
    await erwarteOffen(page, 2);
    await page.getByRole("button", { name: "Auswahl prüfen" }).click();
    await page.getByRole("dialog", { name: "Umsatz als Dublette markieren?" }).getByRole("button", { name: "Als Dublette markieren" }).click();
    await expect(heading("Bestätigte Dublette")).toBeVisible();
    await erwarteOffen(page, 1);
    await button("Entscheidung zurücknehmen").click();
    await expect(pruefung).toHaveCount(0);
    await erwarteOffen(page, 2);
  });
});
