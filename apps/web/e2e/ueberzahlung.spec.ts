import { expect, test } from "@playwright/test";
import { wegWaehlen } from "./bank-panel.ts";
import { databaseUrlFuer, portFuer } from "./durchlaeufe.ts";
import { einrichten } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

/**
 * Überzahlung eines Kunden (#2333): Der Kunde überweist auf eine Rechnung über 100,00 € insgesamt 120,00 €. Der Rest
 * geht als Überzahlung auf das Verrechnungskonto (durchlaufende Posten), die Rückzahlung von 20,00 € wird genau dieser Überzahlung zugeordnet.
 */

const DURCHLAUF = "ueberzahlung";
const ACTOR = "system:ueberzahlung-e2e";

const KOPF = `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;

/** Kontoauszug im Format der DKB */
function auszug(iban: string, zeilen: string[][], filename: string) {
  const csv = zeilen.map((z) => `${z.map((c) => `"${c}"`).join(";")}\n`).join("");
  return { bytes: new TextEncoder().encode(`\uFEFF"Girokonto";"${iban}"\n""\n${KOPF}${csv}`), filename };
}

/**
 * Zwei offene Rechnungen über je 100,00 € an Nordwerk. Auf dem Geschäftskonto der Eingang über 120,00 € auf die erste und
 * die Rückzahlung, auf einem privaten Konto ein Eingang über 120,00 € auf die zweite
 */
async function datenAnlegen(): Promise<{ kontoId: string; nummer: string; privatKontoId: string; privatNummer: string }> {
  const url = databaseUrlFuer(DURCHLAUF);
  if (!new URL(url).pathname.endsWith("ueberzahlung_e2e")) throw new Error("Eigene E2E-Datenbank fehlt.");
  Object.assign(process.env, {
    DATABASE_URL: url,
    BETTER_AUTH_URL: `http://localhost:${portFuer(DURCHLAUF)}`,
    BETTER_AUTH_SECRET: "e2e-geheimnis-mindestens-zweiunddreissig-zeichen",
    HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    DOCUMENTS_DIR: `${process.env.E2E_DOCUMENTS_DIR ?? "test-results/e2e-belege"}-${DURCHLAUF}`,
  });
  const { closeDatabase } = await import("../src/server/db/index.ts");
  try {
    const contacts = await import("../src/server/modules/stammdaten/contacts.ts");
    const invoices = await import("../src/server/modules/rechnungen/index.ts");
    const bank = await import("../src/server/modules/bank/index.ts");
    const { kleinunternehmerStand } = await import("../src/server/modules/auswertungen/test-umsatz-stand.ts");
    const kunde = await contacts.createContact(ACTOR, {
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
    // 84,03 € netto und 15,97 € Umsatzsteuer: 100,00 € brutto
    const rechnung = async (issueDate: string, description: string) => {
      const entwurf = await invoices.createDraft(ACTOR, {
        contactId: kunde.id,
        issueDate,
        serviceFrom: null,
        serviceTo: null,
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        lines: [{ description, quantity: 1000, unit: "Psch.", unitPrice: 8_403, taxRate: 1900 }],
      });
      return (await invoices.finalizeInvoice(ACTOR, entwurf.id, kleinunternehmerStand)).number ?? "";
    };
    const nummer = await rechnung("2026-10-01", "Wartung September");
    const privatNummer = await rechnung("2026-10-02", "Wartung Oktober");
    const geschaeft = auszug(
      "DE12 1203 0000 1234 5678 90",
      [
        ["05.10.26", "05.10.26", "Gebucht", "Nordwerk Software GmbH", "Mustermann IT", `Rechnung ${nummer}`, "Eingang", "", "120,00", "", "", ""],
        [
          "09.10.26",
          "09.10.26",
          "Gebucht",
          "Mustermann IT",
          "Nordwerk Software GmbH",
          `Rückzahlung zu viel gezahlt ${nummer}`,
          "Ausgang",
          "",
          "-20,00",
          "",
          "",
          "",
        ],
      ],
      "auszug-oktober.csv",
    );
    const { accountId } = await bank.importStatement(ACTOR, geschaeft, null);
    // Auf ein privates Konto zahlt kein Kunde: dort gibt es keine Überzahlung (PRIVAT_NICHT_ANGEBOTEN)
    const privat = await bank.createAccount(ACTOR, { name: "Privatkonto", iban: "DE02120300000000202051", purpose: "privat" });
    const privatZeile = [
      "12.10.26",
      "12.10.26",
      "Gebucht",
      "Nordwerk Software GmbH",
      "Max Mustermann",
      `Rechnung ${privatNummer}`,
      "Eingang",
      "",
      "120,00",
      "",
      "",
      "",
    ];
    await bank.importStatement(ACTOR, auszug("DE02 1203 0000 0000 2020 51", [privatZeile], "auszug-privat.csv"), null);
    return { kontoId: accountId, nummer, privatKontoId: privat.id, privatNummer };
  } finally {
    await closeDatabase();
  }
}

test("Rest einer Zahlung als Überzahlung zuordnen und die Rückzahlung genau dieser Überzahlung", async ({ page }) => {
  await einrichten(page);
  const { kontoId, nummer, privatKontoId, privatNummer } = await datenAnlegen();
  const umsaetze = page.getByRole("region", { name: "Umsätze", exact: true });
  const zuordnung = page.getByRole("complementary", { name: "Zuordnung" });

  await test.step("Eingang über 120,00 €: Rechnung voll, Rest als Überzahlung", async () => {
    await gehe(page, `/bank?konto=${kontoId}`);
    await umsaetze.locator(".tx-row", { hasText: "+120,00" }).click();
    const knopf = zuordnung.getByRole("button", { name: "Voll zuordnen, Rest 20,00 € als Überzahlung" });
    // Erst weiter, wenn rechts der gewählte Umsatz steht; sonst gehört das Menü noch zum vorigen
    await expect(zuordnung).toContainText("+120,00");
    await wegWaehlen(zuordnung, "Rest ausbuchen");
    await knopf.click();
    await expect(zuordnung).toContainText(`Rechnung ${nummer}`);
    await expect(zuordnung).toContainText("Überzahlung");
    await expect(zuordnung.getByRole("button", { name: "Voll zuordnen, Rest 20,00 € als Überzahlung" })).toHaveCount(0);
  });

  await test.step("Ausgang über 20,00 €: Rückzahlung der Überzahlung vom 05.10.2026", async () => {
    await gehe(page, `/bank?konto=${kontoId}`);
    await umsaetze.locator(".tx-row", { hasText: "−20,00" }).click();
    await expect(zuordnung).toContainText("−20,00");
    await wegWaehlen(zuordnung, "Direkt buchen");
    await zuordnung.getByLabel("Buchen als").selectOption({ label: "Rückzahlung einer Überzahlung" });
    await expect(zuordnung.getByLabel("Überzahlung", { exact: true })).toContainText("Nordwerk Software GmbH · 05.10.2026 · offen 20,00 €");
    await zuordnung.getByRole("button", { name: "Buchen", exact: true }).click();
    await expect(zuordnung).toContainText("Rückzahlung Überzahlung vom 05.10.2026");
  });

  await test.step("Danach ist keine Überzahlung mehr offen", async () => {
    await gehe(page, `/bank?konto=${kontoId}&filter=offen`);
    await expect(umsaetze.locator(".tx-row")).toHaveCount(0);
  });

  await test.step("Auf einem privaten Konto kein Knopf „Rest als Überzahlung“", async () => {
    await gehe(page, `/bank?konto=${privatKontoId}`);
    await umsaetze.locator(".tx-row", { hasText: "+120,00" }).click();
    await expect(zuordnung).toContainText(privatNummer);
    await zuordnung.getByRole("button", { name: "Weitere Möglichkeiten" }).click();
    await expect(zuordnung.getByRole("menuitem", { name: "Aufteilen" })).toBeVisible();
    await expect(zuordnung.getByRole("menuitem", { name: "Rest ausbuchen" })).toHaveCount(0);
  });
});
