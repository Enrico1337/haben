import { ACCOUNTS, periodKey } from "@haben/core";
import { expect, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { receiptJpeg } from "./belegbild.ts";
import { gesamtLautBeleg, nettoEintragen, positionHinzufuegen, positionsKarte } from "./beleg-positionen.ts";
import { currentDay, currentYear } from "./daten.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import { axeVerstoesse, durchlaufSeite, einrichten, kontrasteInThemes, weitereAngabenOeffnen } from "./einrichtung.ts";
import { waehleKategorie } from "./kategorie.ts";
import { pickOption } from "./pick-option.ts";
import { aufgeklappt, gehe, warteAufSeite } from "./warten.ts";

/*
 * Mehrere Betriebe eines Einzelunternehmers (#484, Stufe 1) in eigener Firma und Datenbank (Durchlauf „betriebe“): einschalten,
 * zweiten Betrieb und KOST1 mit Betrieb anlegen, den Bericht je Betrieb mit Buchungen aus der Datenbank (KOST1 an Rechnungen
 * und Bankbuchungen gibt es noch nicht), die Umsatzsteuer je Betrieb (#484, 2a-3) mit Buchungen mit Steuer aus der Datenbank, ausschalten.
 */
test("Betriebe einschalten, KOST1 zuordnen, Bericht je Betrieb lesen und wieder ausschalten (#484)", async ({ browser }) => {
  test.setTimeout(180_000);
  const { page, pageErrors } = await durchlaufSeite(browser);
  await einrichten(page);
  await gehe(page, "/einstellungen?bereich=konten");
  const betriebe = page.getByRole("region", { name: "Betriebe", exact: true });
  const kosten = page.getByRole("region", { name: "Kostenstellen", exact: true });
  const neueKost = kosten.getByRole("form", { name: "Neue Kostenstelle" });
  await expect(betriebe.getByRole("form", { name: "Neuer Betrieb" })).toHaveCount(0);
  await expect(neueKost.getByRole("combobox", { name: "Betrieb" })).toHaveCount(0);

  await betriebe.getByRole("checkbox", { name: "Mehrere Betriebe erfassen" }).check();
  await expect(betriebe.getByText("Mehrere Betriebe eingeschaltet.")).toBeVisible();
  // Der erste Betrieb entsteht aus den Firmendaten und ist der Fallback für Zeilen ohne KOST1
  await expect(betriebe.getByText("Für Buchungen ohne KOST1")).toHaveCount(1);

  const neuerBetrieb = betriebe.getByRole("form", { name: "Neuer Betrieb" });
  await expect(neuerBetrieb).toContainText("klärst du mit der Steuerberatung");
  await neuerBetrieb.getByLabel("Name des Betriebs").fill("Lehrtätigkeit");
  await neuerBetrieb.getByRole("button", { name: "Betrieb anlegen" }).click();
  await expect(neuerBetrieb.getByText("Wähle die Einkunftsart.")).toBeVisible();
  await pickOption(neuerBetrieb.getByRole("combobox", { name: "Einkunftsart" }), "Selbständige Arbeit");
  await neuerBetrieb.getByRole("button", { name: "Betrieb anlegen" }).click();
  await expect(betriebe.getByText("Betrieb „Lehrtätigkeit“ angelegt.")).toBeVisible();
  await expect(betriebe.getByRole("group", { name: "Betriebe der Firma" })).toContainText("Selbständige Arbeit");

  // Ein Betrieb ohne Einkunftsart (Firmendaten ohne sie beim Einschalten): Bearbeiten wählt keine vor und verlangt eine Wahl
  const db = testClient(databaseUrlFuer("betriebe"), { max: 1 });
  try {
    await db.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e', true)`;
      await tx`update betriebe set einkunftsart = null where is_fallback`;
    });
  } finally {
    await db.end();
  }
  await gehe(page, "/einstellungen?bereich=konten");
  await expect(betriebe.getByText("Einkunftsart nicht angegeben")).toHaveCount(1);
  await betriebe.getByRole("button", { name: "Betrieb Hauptbetrieb bearbeiten" }).click();
  const einkunftsartFeld = betriebe.getByRole("combobox", { name: "Einkunftsart von Hauptbetrieb" });
  await expect(einkunftsartFeld).toContainText("Bitte wählen");
  await betriebe.getByRole("button", { name: "Speichern" }).click();
  await expect(betriebe.getByText("Wähle die Einkunftsart.")).toBeVisible();
  await expect(betriebe.getByText("Betrieb geändert.")).toHaveCount(0);
  await pickOption(einkunftsartFeld, "Gewerbebetrieb");
  await betriebe.getByRole("button", { name: "Speichern" }).click();
  await expect(betriebe.getByText("Betrieb geändert.")).toBeVisible();
  await expect(betriebe.getByText("Einkunftsart nicht angegeben")).toHaveCount(0);
  // Nach dem Speichern kehrt der Fokus zu „Bearbeiten“ zurück, ebenso nach „Abbrechen“
  const bearbeiten = betriebe.getByRole("button", { name: "Betrieb Hauptbetrieb bearbeiten" });
  await expect(bearbeiten).toBeFocused();
  await bearbeiten.click();
  await betriebe.getByRole("button", { name: "Abbrechen" }).click();
  await expect(bearbeiten).toBeFocused();

  // Ein doppelter Name steht am Feld, das den Fokus bekommt
  await neuerBetrieb.getByLabel("Name des Betriebs").fill("lehrtätigkeit");
  await pickOption(neuerBetrieb.getByRole("combobox", { name: "Einkunftsart" }), "Selbständige Arbeit");
  await neuerBetrieb.getByRole("button", { name: "Betrieb anlegen" }).click();
  await expect(neuerBetrieb.getByText("gibt es schon.")).toBeVisible();
  await expect(neuerBetrieb.getByLabel("Name des Betriebs")).toHaveAttribute("aria-invalid", "true");
  await expect(neuerBetrieb.getByLabel("Name des Betriebs")).toBeFocused();
  // Nichts angelegt: keine Erfolgsmeldung, Name und Einkunftsart bleiben zum Korrigieren stehen
  await expect(betriebe.getByText(/angelegt\./)).toHaveCount(0);
  await expect(neuerBetrieb.getByLabel("Name des Betriebs")).toHaveValue("lehrtätigkeit");
  await expect(neuerBetrieb.getByRole("combobox", { name: "Einkunftsart" })).toContainText("Selbständige Arbeit");
  await neuerBetrieb.getByLabel("Name des Betriebs").fill("");

  // Ebenso beim Bearbeiten: Der doppelte Name steht am Feld, das Formular bleibt offen, „Betrieb geändert.“ erscheint nicht
  await bearbeiten.click();
  const nameVonHauptbetrieb = betriebe.getByLabel("Name von Hauptbetrieb");
  await nameVonHauptbetrieb.fill("Lehrtätigkeit");
  await betriebe.getByRole("button", { name: "Speichern" }).click();
  await expect(betriebe.getByText("Einen Betrieb „Lehrtätigkeit“ gibt es schon.")).toBeVisible();
  await expect(nameVonHauptbetrieb).toHaveAttribute("aria-invalid", "true");
  await expect(nameVonHauptbetrieb).toBeFocused();
  await expect(betriebe.getByText("Betrieb geändert.")).toHaveCount(0);
  await betriebe.getByRole("button", { name: "Abbrechen" }).click();
  await expect(bearbeiten).toBeFocused();
  await expect(betriebe.getByRole("group", { name: "Betriebe der Firma" })).toContainText("Hauptbetrieb");

  // Die Liste bleibt in der Reihenfolge der Anlage: Ein umbenannter Betrieb wandert nicht, der Fokus bleibt auf seinem „Bearbeiten“
  await neuerBetrieb.getByLabel("Name des Betriebs").fill("Zzz Beratung");
  await pickOption(neuerBetrieb.getByRole("combobox", { name: "Einkunftsart" }), "Gewerbebetrieb");
  await neuerBetrieb.getByRole("button", { name: "Betrieb anlegen" }).click();
  await expect(betriebe.getByText("Betrieb „Zzz Beratung“ angelegt.")).toBeVisible();
  await betriebe.getByRole("button", { name: "Betrieb Zzz Beratung bearbeiten" }).click();
  await betriebe.getByLabel("Name von Zzz Beratung").fill("Aaa Beratung");
  await betriebe.getByRole("button", { name: "Speichern" }).click();
  await expect(betriebe.getByText("Betrieb geändert.")).toBeVisible();
  await expect(betriebe.getByRole("button", { name: "Betrieb Aaa Beratung bearbeiten" })).toBeFocused();
  const namen = await betriebe
    .getByRole("group", { name: "Betriebe der Firma" })
    .getByRole("button")
    .evaluateAll((knoepfe) => knoepfe.map((k) => k.getAttribute("aria-label")));
  expect(namen).toEqual(["Betrieb Hauptbetrieb bearbeiten", "Betrieb Lehrtätigkeit bearbeiten", "Betrieb Aaa Beratung bearbeiten"]);

  // Eine KOST1 braucht den gewählten Betrieb, vorgewählt ist keiner; KOST2 hat keinen
  const betriebFeld = neueKost.getByRole("combobox", { name: "Betrieb" });
  await expect(betriebFeld).toBeVisible();
  await expect(betriebFeld).toContainText("Bitte wählen");
  await neueKost.getByLabel("Kennung").fill("PV1");
  await neueKost.getByLabel("Name", { exact: true }).fill("PV-Anlage 1");
  await neueKost.getByRole("button", { name: "Kostenstelle anlegen" }).click();
  await expect(neueKost.getByText("Wähle den Betrieb.")).toBeVisible();
  await expect(kosten.getByText("KOST1 · PV1")).toHaveCount(0);
  await pickOption(betriebFeld, "Hauptbetrieb");
  await neueKost.getByRole("button", { name: "Kostenstelle anlegen" }).click();
  await expect(kosten.getByText("KOST1 · PV1")).toBeVisible();
  await expect(betriebFeld).toContainText("Bitte wählen");
  await expect(kosten.getByText("Betrieb: Hauptbetrieb")).toBeVisible();
  await pickOption(betriebFeld, "Lehrtätigkeit");
  await neueKost.getByLabel("Kennung").fill("LEHRE");
  await neueKost.getByLabel("Name", { exact: true }).fill("Dozentur");
  await neueKost.getByRole("button", { name: "Kostenstelle anlegen" }).click();
  await expect(kosten.getByText("KOST1 · LEHRE")).toBeVisible();
  await pickOption(neueKost.getByRole("combobox", { name: "DATEV-Feld" }), "KOST2");
  await expect(betriebFeld).toHaveCount(0);
  expect(await axeVerstoesse(page)).toEqual([]);

  // Vorsteuer je Betrieb (#484, Stufe 2a-4): Die Lehrtätigkeit zieht keine Vorsteuer, ein Telefonbeleg in beiden
  // Betrieben bucht deshalb nur die Hälfte der Steuer als Vorsteuer; der Rest bleibt Aufwand der Lehrtätigkeit.
  await betriebe.getByRole("button", { name: "Betrieb Lehrtätigkeit bearbeiten", exact: true }).click();
  await pickOption(betriebe.getByRole("combobox", { name: "Vorsteuerabzug von Lehrtätigkeit", exact: true }), "Ohne");
  await betriebe.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(betriebe).toContainText("Ohne Vorsteuerabzug");

  await gehe(page, "/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "telefon-betriebe.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Funknetz Mobil GmbH") }]);
  await expect(page.getByText("telefon-betriebe.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /telefon-betriebe\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await page.getByLabel("Lieferant", { exact: true }).fill("Funknetz Mobil GmbH");
  await page.getByLabel("Belegdatum").fill(currentDay());
  const karte = positionsKarte(page);
  await waehleKategorie(karte.getByLabel("Kategorie Position 1", { exact: true }), "telefon");
  const kost = (n: number) => page.getByRole("combobox", { name: `Kostenstelle Position ${n}`, exact: true });
  await pickOption(kost(1), "PV1 PV-Anlage 1");
  await nettoEintragen(page, "40,00");
  await positionHinzufuegen(page);
  await pickOption(kost(2), "LEHRE Dozentur");
  await nettoEintragen(page, "40,00", 2);
  await gesamtLautBeleg(page).fill("95,20");
  const buchung = page.getByRole("region", { name: "So wird gebucht" });
  await buchung.locator("summary").click();
  await expect(buchung).toContainText("7,60 €");
  await expect(buchung).toContainText("47,60 €");
  // Die Vorsteuervorschau unter „Steuer und Währung“ rechnet im Entwurf wie das Buchen: je Betrieb, nicht nach den Firmendaten
  await weitereAngabenOeffnen(page);
  await expect(page.getByRole("status", { name: "Vorsteuervorschau" })).toContainText("Abziehbare Vorsteuer 7,60");
  await page.locator(".page-head").getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Funknetz Mobil GmbH", level: 1 })).toBeVisible();

  // Ein abweichender Anteil am Beleg würde die Teilung je Betrieb überlagern: Der Beleg bleibt mit Hinweis Entwurf.
  await weitereAngabenOeffnen(page);
  const anteil = page.getByLabel("Abziehbare Vorsteuer in %", { exact: true });
  await anteil.fill("50");
  await page.locator(".page-head").getByRole("button", { name: "Speichern", exact: true }).click();
  // Der Hinweis steht sichtbar unter „So wird gebucht“ und zusätzlich in dessen unsichtbarer Ansage (role=status)
  await expect(
    buchung.getByRole("paragraph").filter({ hasText: "Einen abweichenden Vorsteueranteil gibt es nur, wenn alle Positionen zum selben Betrieb gehören" }),
  ).toBeVisible();

  // Buchungen mit KOST1 gibt es in Stufe 1 nur aus Belegpositionen; der Test legt sie in der Datenbank an
  const sql = testClient(databaseUrlFuer("betriebe"), { max: 1 });
  try {
    const [firma] = await sql<{ kontenrahmen: "SKR03" | "SKR04" }[]>`select kontenrahmen from company`;
    const kontenrahmen = firma!.kontenrahmen;
    const konten = kontenrahmen === "SKR03" ? { erloes: "8400", aufwand: "4930", bank: "1200" } : { erloes: "4400", aufwand: "6815", bank: "1800" };
    const datum = `${currentYear()}-02-10`;
    // Eine Buchung entsteht mit ihren Zeilen in einer Transaktion und wird dort festgeschrieben
    const buchen = (text: string, konto: string, betrag: number, kost?: string) =>
      sql.begin(async (tx) => {
        const [e] = await tx<{ id: string }[]>`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
          values (${datum}, ${text}, 'manuell', gen_random_uuid(), ${kontenrahmen}) returning id`;
        const ertrag = konto === konten.erloes;
        await tx`insert into journal_lines (entry_id, account, debit, credit, kost1) values
          (${e!.id}, ${konten.bank}, ${ertrag ? betrag : 0}, ${ertrag ? 0 : betrag}, null),
          (${e!.id}, ${konto}, ${ertrag ? 0 : betrag}, ${ertrag ? betrag : 0}, ${kost ?? null})`;
        await tx`update journal_entries set locked_at = now() where id = ${e!.id}`;
      });
    await buchen("Einspeisung", konten.erloes, 50_000, "PV1");
    await buchen("Honorar", konten.erloes, 20_000, "LEHRE");
    await buchen("Kontoführung", konten.aufwand, 1_500);
  } finally {
    await sql.end();
  }

  await gehe(page, "/auswertungen");
  await page.getByRole("link", { name: "Betriebe", exact: true }).click();
  const tabelle = page.getByRole("region", { name: "Ertrag und Aufwand je Betrieb" });
  await expect(tabelle.getByRole("row", { name: /Hauptbetrieb.*500,00 €/ })).toBeVisible();
  await expect(tabelle.getByRole("row", { name: /Lehrtätigkeit.*200,00 €/ })).toBeVisible();
  await expect(tabelle.getByRole("row", { name: /Ohne KOST1.*Gehört zu.*15,00 €/ })).toBeVisible();
  await expect(tabelle.getByRole("row", { name: /Gesamtergebnis.*700,00 €.*15,00 €.*685,00 €/ })).toBeVisible();
  await tabelle.getByRole("link", { name: "Lehrtätigkeit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Buchungen · Lehrtätigkeit" })).toBeVisible();
  await expect(page.getByRole("table").last()).toContainText("Honorar");
  expect(await axeVerstoesse(page)).toEqual([]);
  const adresse = page.url();

  // Umsatzsteuer je Betrieb: Buchungen mit Steuer, je Gruppe Umsatzsteuer, Vorsteuer und Zahllast (Einnahmen Februar: 100 € und 40 € netto, Material 50 €)
  const sqlSteuer = testClient(databaseUrlFuer("betriebe"), { max: 1 });
  const februar = periodKey({ year: currentYear(), month: 2 });
  try {
    const [firma] = await sqlSteuer<{ kontenrahmen: "SKR03" | "SKR04" }[]>`select kontenrahmen from company`;
    const kr = firma!.kontenrahmen;
    const konten = kr === "SKR03" ? { erloes: "8400", aufwand: "4930", bank: "1200" } : { erloes: "4400", aufwand: "6815", bank: "1800" };
    const buchenSteuer = (text: string, zeilen: { konto: string; soll: number; haben: number; code: string | null; kost: string | null }[]) =>
      sqlSteuer.begin(async (tx) => {
        const [e] = await tx<{ id: string }[]>`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
          values (${`${currentYear()}-02-12`}, ${text}, 'manuell', gen_random_uuid(), ${kr}) returning id`;
        for (const z of zeilen)
          await tx`insert into journal_lines (entry_id, account, debit, credit, tax_code, kost1) values (${e!.id}, ${z.konto}, ${z.soll}, ${z.haben}, ${z.code}, ${z.kost})`;
        await tx`update journal_entries set locked_at = now() where id = ${e!.id}`;
      });
    const erloes = (text: string, netto: number, kost: string) =>
      buchenSteuer(text, [
        { konto: konten.bank, soll: Math.round(netto * 1.19), haben: 0, code: null, kost: null },
        { konto: konten.erloes, soll: 0, haben: netto, code: "USt19", kost },
        { konto: ACCOUNTS[kr].ust[1900], soll: 0, haben: Math.round(netto * 0.19), code: "USt19", kost },
      ]);
    await erloes("Einspeisung mit Steuer", 10_000, "PV1");
    await erloes("Honorar mit Steuer", 4_000, "LEHRE");
    // Eine Zahlung ans Finanzamt ohne Bezug auf eine Voranmeldung: Sie gehört im Jahr ganz dem Betrieb für Buchungen ohne KOST1 (#484, 2b)
    const [konto] = await sqlSteuer<{ id: string }[]>`insert into bank_accounts (name, iban) values ('Geschäftskonto', 'DE89370400440532013000') returning id`;
    const [abruf] = await sqlSteuer<
      { id: string }[]
    >`insert into bank_imports (bank_account_id, filename, sha256, format, period_from, period_to, added, skipped)
      values (${konto!.id}, 'ust.csv', ${"e".repeat(64)}, 'csv', ${`${currentYear()}-02-01`}, ${`${currentYear()}-02-28`}, 1, 0) returning id`;
    const [umsatz] = await sqlSteuer<
      { id: string }[]
    >`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, purpose, dedup_hash)
      values (${konto!.id}, ${abruf!.id}, ${`${currentYear()}-02-20`}, -5000, 'Finanzamt', 'Umsatzsteuer', 'e2e-ust') returning id`;
    await sqlSteuer.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e', true)`;
      const [zuordnung] = await tx<
        { id: string }[]
      >`insert into allocations (transaction_id, kind, amount) values (${umsatz!.id}, 'ustVorauszahlung', -5000) returning id`;
      const [e] = await tx<{ id: string }[]>`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
        values (${`${currentYear()}-02-20`}, 'Umsatzsteuer an das Finanzamt', 'allocation', ${zuordnung!.id}, ${kr}) returning id`;
      await tx`insert into journal_lines (entry_id, account, debit, credit) values (${e!.id}, ${ACCOUNTS[kr].ustVorauszahlung}, 5000, 0), (${e!.id}, ${konten.bank}, 0, 5000)`;
      await tx`update journal_entries set locked_at = now() where id = ${e!.id}`;
    });
    await buchenSteuer("Material", [
      { konto: konten.aufwand, soll: 5_000, haben: 0, code: "VSt19", kost: null },
      { konto: ACCOUNTS[kr].vorsteuer[1900], soll: 950, haben: 0, code: "VSt19", kost: null },
      { konto: konten.bank, soll: 0, haben: 5_950, code: null, kost: null },
    ]);
  } finally {
    await sqlSteuer.end();
  }

  await gehe(page, "/auswertungen");
  await page.getByRole("link", { name: "Betriebe", exact: true }).click();
  const schalter = page.getByRole("group", { name: "Ansicht der Betriebe" });
  await expect(schalter.getByRole("link", { name: "Ergebnis" })).toHaveAttribute("aria-current", "page");
  await expect(schalter.getByRole("link", { name: "Umsatzsteuer" })).not.toHaveAttribute("aria-current", "page");
  await schalter.getByRole("link", { name: "Umsatzsteuer" }).click();
  await expect(schalter.getByRole("link", { name: "Umsatzsteuer" })).toHaveAttribute("aria-current", "page");
  await expect(schalter.getByRole("link", { name: "Ergebnis" })).not.toHaveAttribute("aria-current", "page");
  // Der Fokus bleibt über den Wechsel auf dem gewählten Link, mit Klick und mit der Tastatur, in beide Richtungen
  await expect(page.getByRole("region", { name: /^Umsatzsteuer je Betrieb/ })).toBeVisible();
  await expect(schalter.getByRole("link", { name: "Umsatzsteuer" })).toBeFocused();
  await schalter.getByRole("link", { name: "Ergebnis" }).focus();
  await page.keyboard.press("Enter");
  await expect(schalter.getByRole("link", { name: "Ergebnis" })).toHaveAttribute("aria-current", "page");
  await expect(schalter.getByRole("link", { name: "Ergebnis" })).toBeFocused();
  await schalter.getByRole("link", { name: "Umsatzsteuer" }).click();
  await expect(page.getByRole("region", { name: /^Umsatzsteuer je Betrieb/ })).toBeVisible();
  await expect(schalter.getByRole("link", { name: "Umsatzsteuer" })).toBeFocused();
  await page.getByLabel("Zeitraum", { exact: true }).selectOption("2");
  const ust = page.getByRole("region", { name: /^Umsatzsteuer je Betrieb · Februar/ });
  await expect(ust.getByRole("row", { name: /Hauptbetrieb.*19,00 €.*0,00 €.*19,00 €/ })).toBeVisible();
  await expect(ust.getByRole("row", { name: /Lehrtätigkeit.*7,60 €.*0,00 €.*7,60 €/ })).toBeVisible();
  await expect(ust.getByRole("row", { name: /Ohne KOST1.*Gehört zu.*0,00 €.*9,50 €.*-9,50 €/ })).toBeVisible();
  await expect(ust.getByRole("row", { name: /Gesamt.*26,60 €.*9,50 €.*17,10 €/ })).toBeVisible();
  await expect(ust.getByRole("row", { name: /Zahllast laut Voranmeldung \(Kz 83\).*17,10 €/ })).toBeVisible();
  // Die Erklärung steht an der Kartenüberschrift
  await ust.getByRole("button", { name: "Wie die Umsatzsteuer je Betrieb entsteht" }).focus();
  await expect(ust.getByRole("tooltip")).toContainText(/Umsatzsteuer nach (Zahlungseingang \(Ist\)|Leistungstag, ohne Angabe nach Rechnungsdatum \(Soll\))/);
  // Die Kennzahlen einer Gruppe stehen in einem Dialog: mit der Tastatur öffnen, Escape schließt und gibt den Fokus zurück
  const kennzahlen = ust.getByRole("button", { name: /Kennzahl von Hauptbetrieb/ });
  await expect(kennzahlen).toHaveAttribute("aria-haspopup", "dialog");
  await kennzahlen.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: /^Kennzahlen von Hauptbetrieb · Februar/ });
  await expect(dialog).toBeVisible();
  const kz = dialog.getByRole("table", { name: /^Kennzahlen von Hauptbetrieb/ });
  await expect(kz.getByRole("rowheader", { name: "Steuerpflichtige Umsätze 19 %" })).toBeVisible();
  await expect(kz.getByRole("row", { name: /Steuerpflichtige Umsätze 19 %.*100,00 €.*19,00 €/ })).toBeVisible();
  expect(await axeVerstoesse(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(kennzahlen).toBeFocused();
  // Der Name einer Gruppe führt zu ihren Buchungen im Februar
  await ust.getByRole("link", { name: "Lehrtätigkeit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Buchungen · Lehrtätigkeit" })).toBeVisible();
  await page.goBack();
  await expect(ust).toBeVisible();
  expect(await axeVerstoesse(page)).toEqual([]);
  for (const breite of [375, 320]) {
    await page.setViewportSize({ width: breite, height: 812 });
    await expect(ust.getByRole("row", { name: /Lehrtätigkeit.*7,60 €/ })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
      `${breite} px: kein seitliches Scrollen`,
    ).toBe(true);
    await ust.getByRole("button", { name: /Kennzahl von Hauptbetrieb/ }).click();
    await expect(page.getByRole("dialog", { name: /^Kennzahlen von Hauptbetrieb/ })).toBeVisible();
    expect(await axeVerstoesse(page)).toEqual([]);
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  // Das Quartal rechnet wie die Voranmeldung: der Februar liegt im 1. Quartal
  await page.getByLabel("Zeitraum", { exact: true }).selectOption("41");
  await expect(page.getByRole("region", { name: /^Umsatzsteuer je Betrieb · 1\. Quartal/ }).getByRole("row", { name: /Gesamt.*17,10 €/ })).toBeVisible();
  // Die Pfeile blättern um ein Quartal
  await page.getByRole("link", { name: /^Folgequartal/ }).click();
  await expect(page.getByRole("region", { name: /^Umsatzsteuer je Betrieb · 2\. Quartal/ })).toBeVisible();
  // Jahr: Zahlungen ans Finanzamt je Betrieb mit den Zeilen der Anlage EÜR (#484, 2b); ohne Bezug auf eine Voranmeldung trägt sie der Betrieb für Buchungen ohne KOST1
  await page.getByLabel("Zeitraum", { exact: true }).selectOption("19");
  const jahr = page.getByRole("region", { name: new RegExp(`^Umsatzsteuer je Betrieb · ${currentYear()}`) });
  await expect(jahr.getByRole("columnheader", { name: `An das Finanzamt gezahlt (Zeile ${currentYear() >= 2026 ? 59 : 58})` })).toBeVisible();
  await expect(jahr.getByRole("columnheader", { name: "Erstattet (Zeile 18)" })).toBeVisible();
  await expect(jahr.getByRole("row", { name: /Hauptbetrieb.*9,50 €.*50,00 €.*0,00 €/ })).toBeVisible();
  await expect(jahr.getByRole("row", { name: /Lehrtätigkeit.*7,60 €.*0,00 €.*0,00 €/ })).toBeVisible();
  await expect(jahr.getByRole("row", { name: /Saldo der gemeinsamen Anlage EÜR.*50,00 €/ })).toBeVisible();
  await expect(page.getByText("Die Aufteilung ist eine Vorgabe von Haben")).toBeVisible();
  const zahlungen = jahr.getByRole("button", { name: /Zahlung von Hauptbetrieb/ });
  await zahlungen.click();
  const zahlungenDialog = page.getByRole("dialog", { name: new RegExp(`^Zahlungen ans Finanzamt von Hauptbetrieb · ${currentYear()}`) });
  await expect(zahlungenDialog.getByRole("row", { name: /Ohne Bezug auf eine Voranmeldung.*50,00 €.*50,00 €/ })).toBeVisible();
  expect(await axeVerstoesse(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(zahlungenDialog).toBeHidden();
  await kontrasteInThemes(page, [page.url().replace(/^https?:\/\/[^/]+/, "")]);
  // Von der Voranmeldung führt ein Link in dieselbe Ansicht; ohne Betriebe gibt es ihn nicht (unten)
  await gehe(page, `/umsatzsteuer/${februar}`);
  await page.getByRole("link", { name: "Je Betrieb aufschlüsseln" }).click();
  await expect(page.getByRole("region", { name: /^Umsatzsteuer je Betrieb · Februar/ }).getByRole("row", { name: /Gesamt.*17,10 €/ })).toBeVisible();
  const adresseUst = page.url();

  // IAB je Betrieb (#484, 3-3): 150.000 € in zwei Betrieben gehen, ein dritter Abzug im selben Betrieb überschreitet dessen Grenze
  await gehe(page, "/anlagen");
  const iab = page.getByRole("region", { name: "Investitionsabzugsbeträge" });
  await iab.getByRole("heading", { name: "IAB erfassen" }).click();
  await aufgeklappt(iab.locator("details", { has: page.getByRole("heading", { name: "IAB erfassen" }) }));
  const abzugErfassen = async (betrieb: string, betrag: string, kosten: string) => {
    await pickOption(iab.getByRole("combobox", { name: "Betrieb", exact: true }), betrieb);
    await iab.getByLabel("Abzugsbetrag in Euro", { exact: true }).fill(betrag);
    await iab.getByLabel("Voraussichtliche Kosten in Euro").fill(kosten);
    await iab.getByLabel("Steuerlicher Gewinn des Betriebs vor IAB in Euro").fill("50.000,00");
    await iab.getByRole("checkbox", { name: "Offene IAB sind vollständig erfasst" }).check();
    await iab.getByRole("button", { name: "IAB speichern" }).click();
  };
  await abzugErfassen("Hauptbetrieb", "150.000,00", "300.000,00");
  await expect(iab.getByText("IAB gespeichert.")).toBeVisible();
  await abzugErfassen("Lehrtätigkeit", "150.000,00", "300.000,00");
  await expect(iab.getByRole("table", { name: "Abzüge" }).getByRole("row")).toHaveCount(3);
  await abzugErfassen("Lehrtätigkeit", "100.000,00", "200.000,00");
  await expect(iab.getByText(/Bestandsgrenze/)).toBeVisible();
  await expect(iab.getByRole("table", { name: "Abzüge" }).getByRole("row")).toHaveCount(3);
  await iab.getByRole("heading", { name: "IAB einer Anlage zuordnen" }).click();
  await expect(iab.getByText(/Rz\. 45/)).toBeVisible();
  expect(await axeVerstoesse(page)).toEqual([]);

  // Ausschalten blendet nur aus: Zuordnungen bleiben, ein gespeicherter Berichtslink führt zur Übersicht
  await gehe(page, "/einstellungen?bereich=konten");
  await betriebe.getByRole("checkbox", { name: "Mehrere Betriebe erfassen" }).uncheck();
  await expect(betriebe.getByText("Mehrere Betriebe ausgeschaltet.")).toBeVisible();
  await expect(neueKost.getByRole("combobox", { name: "Betrieb" })).toHaveCount(0);
  await gehe(page, adresse);
  await expect(page.getByRole("heading", { name: /^Auswertungen / })).toBeVisible();
  await expect(page.getByRole("link", { name: "Betriebe", exact: true })).toHaveCount(0);
  await gehe(page, adresseUst);
  await expect(page.getByRole("heading", { name: /^Auswertungen / })).toBeVisible();
  await gehe(page, `/umsatzsteuer/${februar}`);
  await expect(page.getByRole("heading", { level: 1, name: /^Februar/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Je Betrieb aufschlüsseln" })).toHaveCount(0);
  expect(pageErrors).toEqual([]);
  await page.close();
});
