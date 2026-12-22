import { kategorieName, waehleKategorie } from "./kategorie.ts";
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { protokollEintragen } from "../src/server/db/test-protokoll.ts";
import { day, YEAR } from "./daten.ts";
import { direktBuchen, erwarteErklaerung, erwarteOffen, wegWaehlen } from "./bank-panel.ts";
import { type Durchlauf, databaseUrlFuer } from "./durchlaeufe.ts";
import {
  bestaetigen,
  kontoVerbinden,
  dkb,
  durchlaufSeite,
  lieferantWaehlen,
  neuenLieferantenOeffnen,
  ohneAxeVerstoesse,
  axeVerstoesse,
  zahlungsdienstleisterKonto,
} from "./einrichtung.ts";
import { abzugEinspielen } from "./abzug.ts";
import { receiptJpeg } from "./belegbild.ts";
import { pickTaxRate } from "./pick-tax-rate.ts";
import { pruefeDateiZumAbrufstichtag } from "./bank-datei-abruf.ts";
import { bezahlungFeld, bezahlungWaehlen, kategorieFeld, nettoEintragen, positionsKarte } from "./beleg-positionen.ts";
import { gehe, mitServerAufrufen, warteAufHydrierung, warteAufSeite } from "./warten.ts";

/**
 * Abschnitt von belege-steuern (#1742) mit eigenem Server und eigener Datenbank, parallel zu den anderen Abschnitten:
 * Bankabgleich mit Aufteilung und Steuerzahlung, Darlehen, Direktbuchungen, gelernte Vorschläge, IBAN aus der
 * E-Rechnung, Sammelrechnung eines Zahlungsdienstleisters und unbekannte Bank-CSV. Beginnt mit dem Abzug nach
 * Einrichtung und Steuerdaten in belege-steuern.spec.ts (e2e/abzug.ts).
 */

const DURCHLAUF = "belege-steuern-bank" satisfies Durchlauf;

test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser, await abzugEinspielen("belege-steuern", DURCHLAUF)));
});

test.afterAll(async () => {
  await page.context().close();
});

const go = (path: string) => gehe(page, path);

test("Aufteilen mit zu viel verteilt: der Fehler am Betrag sagt, wie viel zu viel ist (Review #970)", async () => {
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    [
      dkb(day(0)),
      dkb(day(0)),
      "Gebucht",
      "Max Mustermann",
      "Kasse Überschuss",
      "Zahlung Ueberschuss",
      "Ausgang",
      "DE91750500000000123456",
      "-43,00",
      "",
      "",
      "",
    ]
      .map((v) => `"${v}"`)
      .join(";") +
    "\n";
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "ueberschuss.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/1 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  await page
    .getByRole("link", { name: /Kasse Überschuss/ })
    .first()
    .click();
  await warteAufSeite(page);
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await wegWaehlen(panel, "Aufteilen");
  const form = panel.getByRole("form", { name: "Umsatz aufteilen" });
  const rows = form.locator(".split-row");
  // Aufgeteilt wird in mindestens zwei Teile: „Entfernen“ fehlt an beiden und erscheint mit dem dritten (#2199)
  const teilEntfernen = form.getByRole("button", { name: /^Teil \d+ entfernen$/ });
  await expect(rows).toHaveCount(2);
  await expect(teilEntfernen).toHaveCount(0);
  await form.getByRole("button", { name: "Teil hinzufügen" }).click();
  await expect(teilEntfernen).toHaveCount(3);
  await form.getByRole("button", { name: "Teil 3 entfernen" }).click();
  await expect(rows).toHaveCount(2);
  await expect(teilEntfernen).toHaveCount(0);
  // Bei 20 Teilen fehlt „Teil hinzufügen“, an seiner Stelle steht die Grenze; nach dem Entfernen eines Teils ist er wieder da (#2233)
  const teil = form.getByRole("button", { name: "Teil hinzufügen" });
  const grund = form.getByText("Höchstens 20 Teile.");
  await expect(grund).toHaveCount(0);
  for (let n = 2; n < 20; n++) await teil.click();
  await expect(rows).toHaveCount(20);
  await expect(teil).toHaveCount(0);
  await expect(grund).toBeVisible();
  await form.getByRole("button", { name: "Teil 20 entfernen" }).click();
  await expect(teil).toBeVisible();
  await expect(grund).toHaveCount(0);
  for (let n = 19; n > 2; n--) await form.getByRole("button", { name: `Teil ${n} entfernen` }).click();
  await expect(rows).toHaveCount(2);
  await rows.nth(0).locator("select").first().selectOption("privat");
  await rows.nth(0).getByLabel("Betrag").fill("-40,00");
  await rows.nth(1).locator("select").first().selectOption("privat");
  // Zusammen -46,00 € bei einem Umsatz von -43,00 €: 3,00 € zu viel verteilt
  await rows.nth(1).getByLabel("Betrag").fill("-6,00");
  await form.getByRole("button", { name: "Aufteilen und buchen" }).click();
  await expect(rows.nth(1).getByLabel("Betrag")).toBeFocused();
  await expect(rows.nth(1).getByLabel("Betrag")).toHaveAccessibleDescription("Zusammen sind 3,00 € zu viel verteilt.");
  // Richtig verteilt und gebucht, damit kein offener Umsatz für die folgenden Tests stehen bleibt
  await rows.nth(1).getByLabel("Betrag").fill("-3,00");
  await form.getByRole("button", { name: "Aufteilen und buchen" }).click();
  await expect(panel.getByText("Zugeordnet")).toBeVisible();
});

test("Steuerzahlung im Bankabgleich: Gewerbesteuerbescheid auf Steuer und Verspätungszuschlag aufteilen, in der EÜR nur nachrichtlich", async () => {
  const bezugsjahr = String(YEAR - 2);
  const csv =
    "﻿" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    [
      dkb(day(0)),
      dkb(day(0)),
      "Gebucht",
      "Max Mustermann",
      "Stadtkasse Regensburg",
      `GewSt ${bezugsjahr} Bescheid`,
      "Ausgang",
      "DE91750500000000123456",
      "-543,00",
      "",
      "",
      "",
    ]
      .map((v) => `"${v}"`)
      .join(";") +
    "\n";
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "gewerbesteuer.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/1 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  await page
    .getByRole("link", { name: /Stadtkasse Regensburg/ })
    .first()
    .click();
  await warteAufSeite(page);
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await expect(panel.getByRole("heading", { name: "Stadtkasse Regensburg" })).toBeVisible();

  // „Buchen“ bleibt bedienbar; ohne Bezugsjahr steht der Fehler am Feld, der Fokus dort, gebucht wird nichts (DESIGN.md, Gesperrte Knöpfe)
  await wegWaehlen(panel, "Direkt buchen");
  await panel.getByLabel("Buchen als").selectOption("steuer");
  await panel.getByLabel("Bezugsjahr").fill("");
  await panel.getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(panel.getByLabel("Bezugsjahr")).toBeFocused();
  await expect(panel.getByLabel("Bezugsjahr")).toHaveAccessibleDescription("Trag das Bezugsjahr vierstellig ein, etwa 2025.");
  await expect(panel.getByText("Zugeordnet")).toHaveCount(0);

  // Eine Zahlung, zwei Teile: die Steuer für ein Vorjahr und der Verspätungszuschlag, beide zur Gewerbesteuer
  await wegWaehlen(panel, "Aufteilen");
  const form = panel.getByRole("form", { name: "Umsatz aufteilen" });
  const rows = form.locator(".split-row");
  for (const [index, posten, betrag] of [
    [0, "steuer", "-500,00"],
    [1, "verspaetung", "-43,00"],
  ] as const) {
    const row = rows.nth(index);
    // Ziel des Teils: die erste Auswahl der Zeile („Teil 1“, „Teil 2“)
    await row.locator("select").first().selectOption("steuer");
    await row.getByLabel("Steuerart").selectOption("gewst");
    await row.getByLabel("Bezugsjahr").fill(bezugsjahr);
    await row.getByLabel("Teil der Zahlung").selectOption(posten);
    await row.getByLabel("Betrag").fill(betrag);
  }
  await expect(form.getByText("Keine Betriebsausgabe, auch nicht Zinsen und Zuschläge darauf (§ 4 Abs. 5b EStG)").first()).toBeVisible();

  // Ergeben die Teile nicht den Umsatz, steht der fehlende Rest am Betrag des letzten Teils
  await rows.nth(1).getByLabel("Betrag").fill("-40,00");
  await form.getByRole("button", { name: "Aufteilen und buchen" }).click();
  await expect(rows.nth(1).getByLabel("Betrag")).toBeFocused();
  await expect(rows.nth(1).getByLabel("Betrag")).toHaveAccessibleDescription("Zusammen fehlen noch -3,00 €.");
  await rows.nth(1).getByLabel("Betrag").fill("-43,00");
  await expect(rows.nth(1).getByLabel("Betrag")).not.toHaveAttribute("aria-invalid");
  await mitServerAufrufen(page, () => form.getByRole("button", { name: "Aufteilen und buchen" }).click());
  await expect(panel.getByText(`Steuer: Gewerbesteuer ${bezugsjahr} · Zahlung`)).toBeVisible();
  await expect(panel.getByText(`Steuer: Gewerbesteuer ${bezugsjahr} · Verspätungszuschlag (§ 152 AO) oder Zwangsgeld (§ 329 AO)`)).toBeVisible();

  // Keine Betriebsausgabe: die EÜR nennt die Gewerbesteuer nur nachrichtlich
  await go("/auswertungen");
  const nachrichtlich = page.getByRole("row", { name: /Nachrichtlich: Gewerbesteuer/ });
  await expect(nachrichtlich).toContainText("543,00");
});

test("Darlehen: anlegen, Auszahlung zuordnen, Rate in Tilgung und Zinsen aufteilen, Bestand sinkt um die Tilgung", async () => {
  await go("/darlehen");
  const neu = page.getByRole("form", { name: "Darlehen anlegen" });
  await neu.getByLabel("Name").fill("Hausbank Investitionskredit");
  // Nicht lesbare Restschuld: Meldung am Feld, Fokus dort, nichts angelegt (#1270)
  const restschuld = neu.getByLabel(/Restschuld bei Übernahme/);
  await restschuld.fill("12€50");
  await neu.getByRole("button", { name: "Darlehen anlegen" }).click();
  await expect(neu.getByText("Trag die Restschuld ein, etwa 25.000,00, oder lass das Feld leer.")).toBeVisible();
  await expect(restschuld).toBeFocused();
  await expect(page.getByRole("row", { name: /Hausbank Investitionskredit/ })).toHaveCount(0);
  // Restschuld ohne Stichtag: Meldung am Stichtag statt der Ablehnung durch den Server
  await restschuld.fill("25.000,00");
  await neu.getByRole("button", { name: "Darlehen anlegen" }).click();
  await expect(neu.getByText("Wähle den Stichtag der Restschuld.")).toBeVisible();
  await expect(neu.getByLabel("Stichtag der Restschuld")).toBeFocused();
  await restschuld.fill("");
  await neu.getByRole("button", { name: "Darlehen anlegen" }).click();
  await expect(page.getByRole("row", { name: /Hausbank Investitionskredit/ })).toContainText("0630");

  const csv =
    "﻿" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    [
      [dkb(day(-1)), "Hausbank Regensburg", "Max Mustermann", "Auszahlung Darlehen 4711", "Eingang", "10.000,00"],
      [dkb(day(0)), "Max Mustermann", "Hausbank Regensburg", "Rate Darlehen 4711", "Ausgang", "-1.000,00"],
    ]
      .map(([date, from, to, purpose, type, amount]) =>
        [date, date, "Gebucht", from, to, purpose, type, "DE27750500000000654321", amount, "", "", ""].map((v) => `"${v}"`).join(";"),
      )
      .join("\n") +
    "\n";
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "darlehen.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/2 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  const panel = page.getByRole("complementary", { name: "Zuordnung" });

  // Auszahlung: ohne Rechnung als Darlehen, erfolgsneutral
  await page
    .getByRole("link", { name: /Auszahlung Darlehen 4711/ })
    .first()
    .click();
  await warteAufSeite(page);
  // Erst weiter, wenn rechts der gewählte Umsatz steht; sonst gehört das Formular noch zum vorigen
  await expect(panel.getByText("Auszahlung Darlehen 4711")).toBeVisible();
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("darlehen");
  await expect(panel.getByLabel("Teil der Rate")).toHaveValue("auszahlung");
  await panel.getByRole("button", { name: "Buchen", exact: true }).click();
  // Erst gebucht, dann weiter: waitForLoadState wartet nicht auf die Buchung, ohne sie fehlt der Vorschau der Bestand (#2192).
  // Das Panel springt danach zum nächsten offenen Umsatz; offen bleibt nur die Rate
  await erwarteOffen(page, 1);

  // Liquiditätsvorschau (#1381): Bestand, aber noch keine Rate zugeordnet
  await go("/auswertungen/liquiditaet");
  await expect(page.getByRole("note").filter({ hasText: "Für das Darlehen „Hausbank Investitionskredit“ ist noch keine Rate zugeordnet" })).toBeVisible();
  await go("/bank");

  // Rate: 800 € Tilgung und 200 € Zinsen
  await page
    .getByRole("link", { name: /Rate Darlehen 4711/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Rate Darlehen 4711")).toBeVisible();
  await wegWaehlen(panel, "Aufteilen");
  const form = panel.getByRole("form", { name: "Umsatz aufteilen" });
  const rows = form.locator(".split-row");
  for (const [index, teil, betrag] of [
    [0, "tilgung", "-800,00"],
    [1, "zins", "-200,00"],
  ] as const) {
    const row = rows.nth(index);
    await row.locator("select").first().selectOption("darlehen");
    await row.getByLabel("Teil der Rate").selectOption(teil);
    await row.getByLabel("Betrag").fill(betrag);
  }
  await mitServerAufrufen(page, () => form.getByRole("button", { name: "Aufteilen und buchen" }).click());
  await expect(panel.getByText("Darlehen: Darlehen Hausbank Investitionskredit · Tilgung")).toBeVisible();
  await expect(panel.getByText("Darlehen: Darlehen Hausbank Investitionskredit · Zinsen")).toBeVisible();

  await go("/darlehen");
  await expect(page.getByRole("row", { name: /Hausbank Investitionskredit/ })).toContainText("9.200,00");

  // Die Liquiditätsvorschau schreibt die eine Rate monatlich fort, mit Link zu den Darlehen. Sie steht im nächsten Monat oder,
  // wenn der Termin auf ein Wochenende oder einen Feiertag fällt, im übernächsten (Rate am 31.12.2026, Termin 31.01.2027 ist
  // ein Sonntag, abgebucht am 01.02.): deshalb die ersten drei Zeiträume
  await go("/auswertungen/liquiditaet?horizont=12m");
  await expect(page.getByText(/noch keine Rate zugeordnet/)).toHaveCount(0);
  const tabelle = page.getByRole("table", { name: "Liquiditätsvorschau 12 Monate" });
  const rate = page.locator(".liq-posten").getByRole("link", { name: "Hausbank Investitionskredit, Rate wie zuletzt gezahlt, monatlich angenommen" });
  for (const umschalter of (await tabelle.locator("a[aria-expanded]").all()).slice(0, 3)) {
    await umschalter.click();
    if (await rate.isVisible()) break;
  }
  await expect(rate).toBeVisible();
  await rate.click();
  await expect(page).toHaveURL(/\/darlehen$/);
});

test("Beleg: Kategorie und Bezahlung aus früheren Belegen des Lieferanten, mit Begründung, übernehmen auf Klick (#295)", async ({ browser }) => {
  const beleg = async (n: number) => {
    await go("/belege");
    await page
      .locator("input[type=file][multiple]")
      .setInputFiles([{ name: `kiosk-${n}.jpg`, mimeType: "image/jpeg", buffer: await receiptJpeg(browser, `Kiosk am Markt ${n}`) }]);
    await expect(page.getByText(`kiosk-${n}.jpg: abgelegt.`)).toBeVisible();
    await page
      .getByRole("link", { name: new RegExp(`kiosk-${n}\\.jpg`) })
      .first()
      .click();
    await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
    await warteAufSeite(page);
    await page.getByLabel("Lieferant", { exact: true }).fill("Kiosk am Markt");
    await page.getByLabel("Rechnungsnummer").fill(`Q-${n}`);
    await page.getByLabel("Belegdatum").fill(day(-3));
    await nettoEintragen(page, "10,00");
  };
  // Zwei Belege als Telefon, privat bezahlt
  for (const n of [1, 2]) {
    await beleg(n);
    await waehleKategorie(page.getByLabel("Kategorie"), "telefon");
    await bezahlungWaehlen(page, "privat");
    await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
    await mitServerAufrufen(page, () => bestaetigen(page, "Buchen"));
    await expect(page.getByText(/Der Beleg ist festgeschrieben/)).toBeVisible();
  }
  // Der dritte: Hinweise mit Anzahl und Tag der letzten Buchung, gewählt wird erst mit „übernehmen“
  await beleg(3);
  await mitServerAufrufen(page, () => page.locator(".page-head").getByRole("button", { name: "Speichern" }).click());
  const heute = new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" });
  const kategorie = positionsKarte(page);
  await expect(kategorie).toContainText(new RegExp(`Bisher 2× als Telefon \\([0-9]{4}\\) gebucht, zuletzt am ${heute.replaceAll(".", "[.]")}`));
  const bezahlung = page.locator(".beleg-bezahlung");
  await expect(bezahlung).toContainText(`Bisher 2× privat bezahlt, zuletzt am ${heute}`);
  await expect(bezahlungFeld(page)).toHaveText("Über das Geschäftskonto");
  await bezahlung.getByRole("button", { name: "übernehmen" }).click();
  await expect(bezahlungFeld(page)).toHaveText("Privat bezahlt (Privateinlage)");
  await expect(bezahlung.getByRole("button", { name: "übernehmen" })).toBeHidden();
  await kategorie.getByRole("button", { name: "für Positionen ohne Kategorie übernehmen" }).click();
  await expect(kategorieFeld(page)).toHaveValue(kategorieName("telefon"));
  // Nichts ist gebucht, bis bestätigt wird
  await expect(page.getByText(/Der Beleg ist festgeschrieben/)).toBeHidden();
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await mitServerAufrufen(page, () => bestaetigen(page, "Buchen"));
  await expect(page.getByText(/Der Beleg ist festgeschrieben/)).toBeVisible();
});

test("Direkt buchen auf eine Kategorie: Zahlung eines Privatkunden mit 19 %, Ausgabe ohne Vorsteuer (#324)", async () => {
  const zeile = (name: string, zweck: string, betrag: string) =>
    [dkb(day(0)), dkb(day(0)), "Gebucht", betrag.startsWith("-") ? "Max Mustermann" : name, betrag.startsWith("-") ? name : "Max Mustermann", zweck]
      .concat([betrag.startsWith("-") ? "Ausgang" : "Eingang", "", betrag, "", "", ""])
      .map((v) => `"${v}"`)
      .join(";");
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `${zeile("Erika Beispiel", "Reparatur Notebook", "119,00")}\n${zeile("Kiosk am Markt", "Prepaid-Aufladung", "-35,70")}\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "direkt.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/2 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  const panel = page.getByRole("complementary", { name: "Zuordnung" });

  // Eingang: Erlöse mit 19 %, Netto und Steuer werden angezeigt
  await page
    .getByRole("link", { name: /Erika Beispiel/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByRole("heading", { name: "Erika Beispiel" })).toBeVisible();
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await expect(panel.getByRole("combobox", { name: "Kategorie", exact: true })).toHaveValue(kategorieName("erloese"));
  await expect(panel.getByRole("combobox", { name: "Steuersatz", exact: true })).toHaveValue("1900");
  await expect(panel.getByText("100,00 € netto, 19,00 € Umsatzsteuer")).toBeVisible();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());

  // Ausgang: Telefon, brutto ohne Vorsteuer; einen Steuersatz gibt es dort nicht
  await page
    .getByRole("link", { name: /Kiosk am Markt/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByRole("heading", { name: "Kiosk am Markt" })).toBeVisible();
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "telefon");
  await expect(panel.getByRole("combobox", { name: "Steuersatz", exact: true })).toBeHidden();
  await expect(panel.getByText(/ohne Vorsteuer/)).toBeVisible();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  await expect(panel.getByText(/Direkt: Telefon \([0-9]{4}\)/)).toBeVisible();

  // In der Voranmeldung des Monats als Direktbuchung unter Kz 81, verlinkt auf den Bankumsatz mit seiner Zuordnung
  await go(`/umsatzsteuer/${day(0).slice(0, 7)}`);
  await page
    .getByRole("button", { name: /Direktbuchung/ })
    .first()
    .click();
  await page.getByRole("link", { name: "Direkt gebucht · Erika Beispiel" }).click();
  await page.waitForURL(/\/bank\?/);
  await warteAufSeite(page);
  await expect(panel.getByText("Direkt: Erlöse 19 %")).toBeVisible();
});

test("Von der Zuordnung zur Buchung im Journal und über die Herkunft „Bank“ zurück zum Umsatz (#1855)", async () => {
  // Gewählt ist noch die Zahlung von Erika Beispiel aus dem Test davor
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await expect(panel.getByText("Direkt: Erlöse 19 %")).toBeVisible();
  await panel.getByRole("link", { name: /^Buchung vom / }).click();
  await page.waitForURL(/\/buchungen\?.*#buchung-/);
  const zeile = page.locator('tr[aria-current="true"]');
  await expect(zeile).toContainText("Erika Beispiel");
  await expect(zeile).toBeFocused();
  // Bisher führte die Herkunft nur auf die Seite Bank; jetzt öffnet sie genau diesen Umsatz
  await zeile.getByRole("link", { name: "Bank", exact: true }).click();
  await page.waitForURL(/\/bank\?.*umsatz=/);
  await warteAufSeite(page);
  await expect(panel.getByRole("heading", { name: "Erika Beispiel" })).toBeVisible();
  await expect(panel.getByText("Direkt: Erlöse 19 %")).toBeVisible();
});

test("Direkt buchen als nicht steuerbare Einnahme: ohne Steuersatz, auch nach Wechsel von Erlöse 19 % (#1131)", async () => {
  const zeile = (name: string, zweck: string, betrag: string) =>
    [dkb(day(0)), dkb(day(0)), "Gebucht", betrag.startsWith("-") ? "Max Mustermann" : name, betrag.startsWith("-") ? name : "Max Mustermann", zweck]
      .concat([betrag.startsWith("-") ? "Ausgang" : "Eingang", "", betrag, "", "", ""])
      .map((v) => `"${v}"`)
      .join(";");
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `${zeile("Versandlager GmbH", "Erstattung verlorene Ware", "12,50")}\n${zeile("Versandlager GmbH", "Rückforderung Erstattung", "-4,20")}\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "schadenersatz.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/2 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  const panel = page.getByRole("complementary", { name: "Zuordnung" });

  await page
    .getByRole("link", { name: /Erstattung verlorene Ware/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Erstattung verlorene Ware")).toBeVisible();
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  // Vorbelegt bleibt Erlöse 19 %; der Wechsel setzt den Satz zurück, ein Steuersatz-Feld gibt es dann nicht
  await expect(panel.getByRole("combobox", { name: "Kategorie", exact: true })).toHaveValue(kategorieName("erloese"));
  await expect(panel.getByRole("combobox", { name: "Steuersatz", exact: true })).toHaveValue("1900");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "nichtSteuerbar");
  await expect(panel.getByRole("combobox", { name: "Steuersatz", exact: true })).toBeHidden();
  await expect(panel.getByText("Gebucht als Einnahme ohne Umsatzsteuer, nicht in der Voranmeldung.", { exact: false })).toBeVisible();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());

  // Danach steht die Rückforderung im Panel: Ausgang, vorbelegt als Ausgabe; ebenfalls nicht steuerbar, mindert die Einnahme
  await expect(panel.getByText("Rückforderung Erstattung")).toBeVisible();
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "nichtSteuerbar");
  await expect(panel.getByRole("combobox", { name: "Steuersatz", exact: true })).toBeHidden();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  await expect(panel.getByText("Direkt: Nicht steuerbare Einnahme")).toBeVisible();
});

test("Steuerfreie Erlöse mit Befreiungsvorschrift und Leistungsdatum direkt buchen (#1216)", async () => {
  const zahlungstag = day(0);
  const leistungstag = day(-1);
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `"${dkb(zahlungstag)}";"${dkb(zahlungstag)}";"Gebucht";"Erika Beispiel";"Max Mustermann";"Heilbehandlung Praxis 1216";"Eingang";"";"150,00";"";"";""\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "heilbehandlung.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  const umsatz = page.getByRole("region", { name: "Umsätze", exact: true }).getByRole("link", { name: /Heilbehandlung Praxis 1216/ });
  await umsatz.click();
  await expect(page).toHaveURL(/[?&]umsatz=[0-9a-f-]{36}/);
  await gehe(page, page.url());

  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "steuerfrei");
  await expect(panel.getByRole("combobox", { name: "Steuersatz" })).toHaveCount(0);

  const befreien = panel.getByLabel("Befreiungsvorschrift (§ 4 Nr.)", { exact: true });
  const buchstabe = panel.getByLabel("Buchstabe (falls vorhanden)");
  const leistungsdatum = panel.getByLabel("Leistungsdatum", { exact: true });
  const buchen = panel.getByRole("button", { name: "Buchen", exact: true });
  await buchen.click();
  await expect(befreien).toBeFocused();
  await befreien.fill("8");
  await buchstabe.fill("a");
  await buchen.click();
  await expect(leistungsdatum).toBeFocused();
  await leistungsdatum.fill(leistungstag);
  await buchen.click();
  const hilfsumsatz = panel.getByLabel("Hilfsumsatz (§ 19 Abs. 2 UStG)", { exact: true });
  await expect(hilfsumsatz).toBeFocused();
  await expect(hilfsumsatz).toHaveAttribute("aria-invalid", "true");
  await hilfsumsatz.click();
  await panel.getByRole("option", { name: "Nein", exact: true }).click();
  await befreien.fill("14");
  const vorschlag = panel.getByRole("table", { name: "Buchungsvorschlag" });
  await expect(vorschlag.getByRole("row")).toHaveCount(2);
  await expect(vorschlag).toContainText(/8100|4100/);
  await expect(vorschlag).toContainText("150,00");
  const vollzahlung = panel.getByRole("checkbox", { name: "Mit diesem Betrag vollständig bezahlt" });
  await buchen.click();
  await expect(vollzahlung).toBeFocused();
  await vollzahlung.check();
  const betrag = panel.getByLabel("Betrag", { exact: true });
  await betrag.fill("75,00");
  await expect(vollzahlung).not.toBeChecked();
  await buchen.click();
  await expect(vollzahlung).toBeFocused();
  await betrag.fill("150,00");
  await vollzahlung.check();
  await buchen.click();
  await gehe(page, "/bank?filter=alle");
  await umsatz.click();
  await expect(panel.getByText(/Steuerfreie Erlöse \(§ 4 Nr\. 14 a\).*Leistung am/)).toBeVisible();
  const pdf = Buffer.from("%PDF-1.4\nAbrechnung\n%%EOF");
  await panel.locator('input[type=file][aria-label="Externer Beleg"]').setInputFiles({ name: "Abrechnung.pdf", mimeType: "application/pdf", buffer: pdf });
  const beleg = panel.getByRole("link", { name: "Abrechnung.pdf" });
  await expect(beleg).toBeVisible();
  const adresse = new URL((await beleg.getAttribute("href"))!, page.url()).href;
  expect((await fetch(adresse)).status).toBe(401); // ohne die Sitzung der Seite
  const antwort = await page.request.get(adresse);
  expect(antwort.headers()["content-type"]).toBe("application/pdf");
  expect(await antwort.body()).toEqual(pdf);
});

/** Beleg mit abweichender IBAN aus dem Test unten, für die Prüfung mit axe */
let ibanBeleg = "";

test("Abweichende IBAN der E-Rechnung: Warnung am Beleg, gesperrt unter Überweisungen bis zur Entscheidung (#410)", async () => {
  await go("/kontakte/neu");
  await page.getByLabel("Name oder Firma").fill("Netzwerk Hosting GmbH");
  await page.getByLabel("Kunde", { exact: true }).uncheck();
  await page.getByLabel("Lieferant", { exact: true }).check();
  await page.getByLabel("IBAN").fill("DE75 5121 0800 1245 1261 99");
  await page.getByRole("button", { name: "Kontakt anlegen" }).click();
  await expect(page.getByRole("heading", { name: "Versionen" })).toBeVisible();
  // Auftraggeberkonto für Überweisungen: das Girokonto aus dem Bankabgleich weiter oben

  // E-Rechnung mit IBAN DE02 1203 … (BT-84), anders als im Kontakt
  await go("/belege");
  const xml = readFileSync(new URL("../src/test-fixtures/erechnung/cii-prefixes.xml", import.meta.url));
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: "RE-2026-0815.xml", mimeType: "application/xml", buffer: xml }]);
  await expect(page.getByText("RE-2026-0815.xml: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /Netzwerk Hosting GmbH RE-2026\/0815/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  // Der Abgleich läuft, sobald der Kontakt am Beleg hängt
  await expect(page.getByRole("region", { name: "Bankverbindung prüfen" })).toHaveCount(0);
  await lieferantWaehlen(page, "Netzwerk Hosting GmbH");
  // Die E-Rechnung bringt zwei Zeilen mit, also je Zeile eine Kategorie (#1975); eine Kategorie am ganzen Beleg
  // gibt es dann nicht mehr
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 1", exact: true }), "software");
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 2", exact: true }), "software");
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await bestaetigen(page, "Buchen");
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  ibanBeleg = new URL(page.url()).pathname;
  const pruefen = page.getByRole("region", { name: "Bankverbindung prüfen" });
  await expect(pruefen).toContainText("DE75 5121 0800 1245 1261 99");
  await expect(pruefen).toContainText("DE02 1203 0000 0000 2020 51");
  // Zum Überweisen: ohne Entscheidung kein GiroCode, sondern der Grund (#1967)
  const ueberweisen = page.getByRole("region", { name: "Zum Überweisen" });
  await ueberweisen.locator("summary").click();
  await expect(ueberweisen).toContainText("Die E-Rechnung nennt eine andere IBAN als der Kontakt: am Beleg entscheiden, welche gilt.");
  await expect(ueberweisen.getByRole("img")).toHaveCount(0);
  // Entschieden wird am Beleg, nicht im Kontakt
  await expect(ueberweisen.getByRole("link", { name: "Zum Kontakt" })).toHaveCount(0);

  // Ohne Entscheidung nicht auswählbar, auch nicht über „Alle auswählen“
  await go("/ueberweisungen");
  const zeile = page.locator(".table-row").filter({ hasText: "Netzwerk Hosting GmbH" });
  await expect(zeile.getByRole("checkbox")).toBeDisabled();
  await expect(zeile).toContainText("am Beleg entscheiden");
  // „Alle auswählen“ nimmt nur wählbare Zeilen; ist keine andere offen, ist der Knopf selbst gesperrt
  const alle = page.getByRole("button", { name: "Alle auswählen" });
  if (await alle.isEnabled()) await alle.click();
  await expect(zeile.getByRole("checkbox")).not.toBeChecked();
  await zeile.getByRole("link", { name: /am Beleg entscheiden/ }).click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);

  // Am gebuchten Beleg entscheiden: die IBAN der E-Rechnung nur für diesen Beleg
  await pruefen.getByRole("button", { name: "IBAN der E-Rechnung nur für diesen Beleg" }).click();
  await expect(pruefen).toContainText("Es gilt die IBAN der E-Rechnung, nur für diesen Beleg. Entschieden von");
  // Danach der GiroCode an die entschiedene IBAN über den offenen Betrag, mit den Angaben zum Gegenlesen (#1967)
  await page.reload();
  // Erst nach dem Laden klicken: Ein Klick vor der Hydrierung klappt den Bereich nicht auf
  await warteAufHydrierung(page);
  await ueberweisen.locator("summary").click();
  await expect(ueberweisen.getByRole("img", { name: /^GiroCode: 215,63\s€ an Netzwerk Hosting GmbH$/ })).toBeVisible();
  await expect(ueberweisen).toContainText("DE02 1203 0000 0000 2020 51");
  await expect(ueberweisen).toContainText("RE-2026/0815");
  await go("/ueberweisungen");
  await expect(zeile.getByRole("checkbox")).toBeEnabled();
  await expect(zeile).toContainText("DE02 1203 0000 0000 2020 51");
  await expect(zeile).toContainText("Am Beleg entschieden: IBAN der E-Rechnung nur für diesen Beleg");
  // Der Kontakt bleibt, wie er war
  await go("/kontakte");
  await page
    .getByRole("link", { name: /Netzwerk Hosting GmbH/ })
    .first()
    .click();
  await expect(page.getByLabel("IBAN")).toHaveValue(/DE75\s?5121/);
});

test("Vorschlag aus früheren Direktbuchungen: Kategorie vorbelegt, mit Begründung, gebucht erst auf Klick (#295)", async () => {
  // „Kiosk am Markt“ ist aus dem Test davor einmal als Telefon gebucht; zwei weitere Aufladungen kommen dazu
  const zeile = (datum: string, zweck: string, betrag: string) =>
    [datum, datum, "Gebucht", "Max Mustermann", "Kiosk am Markt", zweck, "Ausgang", "", betrag, "", "", ""].map((v) => `"${v}"`).join(";");
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `${zeile(dkb(day(0)), "Prepaid-Aufladung Mai", "-15,00")}\n${zeile(dkb(day(1)), "Prepaid-Aufladung Juli", "-20,00")}\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "kiosk.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/2 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  const panel = page.getByRole("complementary", { name: "Zuordnung" });

  // Erst ein Telefon-Umsatz: noch kein Vorschlag (nur eine frühere Zuordnung), also von Hand
  await page
    .getByRole("link", { name: /Prepaid-Aufladung Mai/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Prepaid-Aufladung Mai")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Erklärung zu Vorschlag" })).toHaveCount(0);
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "telefon");
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());

  // Danach: zweimal so gebucht, die Liste zeigt „Vorschlag“, rechts Begründung und vorbelegte Felder
  await expect(page.getByRole("link", { name: /Prepaid-Aufladung Juli/ }).first()).toContainText("Vorschlag");
  await page
    .getByRole("link", { name: /Prepaid-Aufladung Juli/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Prepaid-Aufladung Juli")).toBeVisible();
  await expect(panel.getByLabel("Rechnung, Beleg oder Voranmeldung")).toBeVisible();
  await expect(panel.getByLabel("Buchen als")).toHaveCount(0);
  await wegWaehlen(panel, "Direkt buchen");
  await expect(panel.getByText(/Ausgabe: Telefon \([0-9]{4}\)/)).toBeVisible();
  await erwarteErklaerung(panel, `2 von 2 Umsätzen von dieser Gegenpartei so gebucht, zuletzt am ${day(0).split("-").reverse().join(".")}`);
  await expect(panel.getByLabel("Buchen als")).toHaveValue("kategorie");
  await expect(panel.getByRole("combobox", { name: "Kategorie", exact: true })).toHaveValue(kategorieName("telefon"));
  // Nichts ist gebucht, bis bestätigt wird
  await expect(panel.getByText(/Direkt: Telefon \([0-9]{4}\)/)).toBeHidden();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  // Danach springt die Auswahl zum nächsten offenen Umsatz; unter „Alle“ steht der gebuchte mit seiner Zuordnung
  await go("/bank?filter=alle");
  await page
    .getByRole("link", { name: /Prepaid-Aufladung Juli/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Prepaid-Aufladung Juli")).toBeVisible();
  await expect(panel.getByText(/Direkt: Telefon \([0-9]{4}\)/)).toBeVisible();
});

test("Gelernte Erlöse als Kleinunternehmer, § 19 inzwischen aufgegeben: das Formular zeigt, was gebucht wird (#295)", async () => {
  // Drei Zahlungen eines Privatkunden im Vormonat, als noch die Kleinunternehmerregelung galt
  const datum = day(-40);
  const zeile = (zweck: string, betrag: string) =>
    [dkb(datum), dkb(datum), "Gebucht", "Paula Privat", "Max Mustermann", zweck, "Eingang", "DE02100100100006820199", betrag, "", "", ""]
      .map((v) => `"${v}"`)
      .join(";");
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `${zeile("Fenster putzen 1", "100,00")}\n${zeile("Fenster putzen 2", "200,00")}\n${zeile("Fenster putzen 3", "300,00")}\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "paula.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/3 neue Umsätze/)).toBeVisible({ timeout: 30_000 });

  // Stand im Änderungsprotokoll: im Vormonat Kleinunternehmer, heute nicht mehr (Ausschalten geht jederzeit).
  // Zwei Zahlungen von damals als Erlöse ohne Steuer zugeordnet.
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await protokollEintragen(
      sql,
      [
        { at: `${datum}T12:00:00Z`, tableName: "company", rowId: "1", action: "UPDATE", newValue: { kleinunternehmer: true } },
        { at: new Date().toISOString(), tableName: "company", rowId: "1", action: "UPDATE", newValue: { kleinunternehmer: false } },
      ],
      "e2e",
    );
    for (const zweck of ["Fenster putzen 1", "Fenster putzen 2"]) {
      await sql`insert into allocations (transaction_id, kind, amount, category, tax_rate)
        select id, 'kategorie', amount, 'erloese', 0 from bank_transactions where purpose = ${zweck}`;
    }
  } finally {
    await sql.end();
  }

  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await go("/bank");
  await page
    .getByRole("link", { name: /Fenster putzen 3/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Fenster putzen 3")).toBeVisible();
  await wegWaehlen(panel, "Direkt buchen");
  // Vorgeschlagen und vorbelegt sind Erlöse ohne Steuer; das Formular darf nicht „19 %“ zeigen
  await expect(panel.getByText("Einnahme: Erlöse (Kleinunternehmer)")).toBeVisible();
  await expect(panel.getByLabel("Buchen als")).toHaveValue("kategorie");
  await expect(panel.getByRole("combobox", { name: "Steuersatz", exact: true })).not.toHaveValue("1900");
  await expect(panel.getByText("Als Kleinunternehmer ohne Umsatzsteuer (§ 19 UStG).")).toBeVisible();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  // Gebucht wie angezeigt: ohne Steuer, wie am Tag der Zahlung
  await go("/bank?filter=alle");
  await page
    .getByRole("link", { name: /Fenster putzen 3/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(panel.getByText("Fenster putzen 3")).toBeVisible();
  await expect(panel.getByText("Direkt: Erlöse (Kleinunternehmer)")).toBeVisible();
});

test("Neuer Lieferant aus der E-Rechnung: Anschrift vorbelegt, IBAN nur als Vorschlag zum Übernehmen (#329)", async () => {
  await go("/belege");
  // Eigene Rechnungsnummer, damit die Datei keine Dublette eines anderen Tests ist
  const xml = readFileSync(new URL("../src/test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8").replaceAll("RE-2026/0815", "RE-2026/0816");
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: "RE-2026-0816.xml", mimeType: "application/xml", buffer: Buffer.from(xml) }]);
  await expect(page.getByText("RE-2026-0816.xml: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /Netzwerk Hosting GmbH RE-2026\/0816/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await neuenLieferantenOeffnen(page);
  const dialog = page.getByRole("dialog", { name: "Neuen Lieferanten anlegen" });
  await expect(dialog.getByLabel("Name oder Firma")).toHaveValue("Netzwerk Hosting GmbH");
  await expect(dialog.getByLabel("Straße und Hausnummer")).not.toHaveValue("");
  await expect(dialog.getByLabel("PLZ")).not.toHaveValue("");
  await expect(dialog.getByLabel("Ort")).not.toHaveValue("");
  // Die IBAN steht nicht von selbst im Feld, nur als Vorschlag mit Herkunft und Prüfziffer
  const iban = dialog.getByLabel("IBAN");
  await expect(iban).toHaveValue("");
  await expect(dialog.getByText(/Vorschlag vom Beleg: DE02 1203 0000 0000 2020 51, aus der E-Rechnung \(BT-84\)\. Prüfziffer stimmt\./)).toBeVisible();
  await dialog.getByRole("button", { name: "IBAN übernehmen" }).click();
  await expect(iban).toHaveValue("DE02 1203 0000 0000 2020 51");
  await expect(iban).toBeFocused();
  // Rücktaste und Entf auf dem Leerzeichen einer Gruppe nähmen nur es weg, und die Umformung stellte es sofort
  // wieder her: Stattdessen fällt die Ziffer davor (Rücktaste) beziehungsweise dahinter (Entf). Getippt bleibt
  // die Schreibmarke hinter der neuen Ziffer, obwohl ein Leerzeichen in die Gruppe rückt.
  await iban.evaluate((el: HTMLInputElement) => el.setSelectionRange(5, 5));
  await iban.press("Backspace");
  await expect(iban).toHaveValue("DE01 2030 0000 0002 0205 1");
  await expect(iban).toHaveJSProperty("selectionStart", 3);
  await iban.evaluate((el: HTMLInputElement) => el.setSelectionRange(4, 4));
  await iban.press("Delete");
  await expect(iban).toHaveValue("DE01 0300 0000 0020 2051");
  await expect(iban).toHaveJSProperty("selectionStart", 5);
  await iban.evaluate((el: HTMLInputElement) => el.setSelectionRange(5, 5));
  await iban.press("5");
  await expect(iban).toHaveValue("DE01 5030 0000 0002 0205 1");
  await expect(iban).toHaveJSProperty("selectionStart", 6);
  // Wieder die vollständige IBAN, damit der Lieferant darunter wie geplant angelegt wird
  await iban.fill("DE02120300000000202051");
  await expect(iban).toHaveValue("DE02 1203 0000 0000 2020 51");
  await dialog.getByRole("button", { name: "Lieferanten anlegen" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Lieferant", { exact: true })).toHaveValue("Netzwerk Hosting GmbH");
});

test("IBAN aus der E-Rechnung ohne Kontakt-IBAN: gesperrt bis zur Bestätigung, auf Wunsch auch in den Kontakt (#410)", async () => {
  await go("/kontakte/neu");
  await page.getByLabel("Name oder Firma").fill("Hosting Süd GmbH");
  await page.getByLabel("Kunde", { exact: true }).uncheck();
  await page.getByLabel("Lieferant", { exact: true }).check();
  await page.getByRole("button", { name: "Kontakt anlegen" }).click();
  await expect(page.getByRole("heading", { name: "Versionen" })).toBeVisible();
  const kontaktUrl = page.url();

  await go("/belege");
  const xml = readFileSync(new URL("../src/test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8").replaceAll("RE-2026/0815", "RE-2026/0817");
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: "RE-2026-0817.xml", mimeType: "application/xml", buffer: Buffer.from(xml) }]);
  await expect(page.getByText("RE-2026-0817.xml: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /RE-2026\/0817/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await lieferantWaehlen(page, "Hosting Süd GmbH");
  // Die E-Rechnung bringt zwei Zeilen mit, je Zeile eine Kategorie (#1975)
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 1", exact: true }), "software");
  await waehleKategorie(page.getByRole("combobox", { name: "Kategorie Position 2", exact: true }), "software");
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await bestaetigen(page, "Buchen");
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  const belegUrl = page.url();
  const offen = page.getByRole("region", { name: "IBAN aus der E-Rechnung, noch nicht bestätigt" });
  await expect(offen).toContainText("DE02 1203 0000 0000 2020 51");

  // Bis zur Bestätigung gesperrt, auch für „Alle auswählen“
  await go("/ueberweisungen");
  const zeile = page.locator(".table-row").filter({ hasText: "RE-2026/0817" });
  await expect(zeile.getByRole("checkbox")).toBeDisabled();
  await expect(zeile).toContainText("noch nicht bestätigt");
  const alle = page.getByRole("button", { name: "Alle auswählen" });
  if (await alle.isEnabled()) await alle.click();
  await expect(zeile.getByRole("checkbox")).not.toBeChecked();

  // Übernehmen und zusätzlich in den Kontakt: danach gilt die IBAN des Kontakts, der Hinweis entfällt
  await go(new URL(belegUrl).pathname);
  await offen.getByLabel("Auch im Kontakt des Lieferanten eintragen").check();
  await offen.getByRole("button", { name: "Übernehmen" }).click();
  await expect(offen).toHaveCount(0);
  await go("/ueberweisungen");
  await expect(zeile.getByRole("checkbox")).toBeEnabled();
  await expect(zeile).toContainText("DE02 1203 0000 0000 2020 51");
  await go(new URL(kontaktUrl).pathname);
  await expect(page.getByLabel("IBAN")).toHaveValue(/DE02\s?1203/);
});

test("Sammelrechnung des Dienstleisters: an der Gebührenzeile als bester Treffer, ein Klick ordnet alle Gebühren und Gutschriften des Monats zu (#680)", async ({
  browser,
}) => {
  // Oktober vor dem Vorjahr: ohne Buchungen, damit die übrigen Auswertungen dieses Durchlaufs unverändert bleiben
  const year = YEAR - 2;
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "etsy-gebuehren.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Etsy Ireland UC") }]);
  await expect(page.getByText("etsy-gebuehren.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /etsy-gebuehren\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  const beleg = new URL(page.url()).pathname;
  await warteAufSeite(page);
  await page.getByLabel("Lieferant", { exact: true }).fill("Etsy Ireland UC");
  await page.getByLabel("Rechnungsnummer").fill(`ETSY-${year}-10`);
  await page.getByLabel("Belegdatum").fill(`${year}-10-31`);
  await waehleKategorie(page.getByLabel("Kategorie"), "geldverkehr");
  await pickTaxRate(page.getByRole("combobox", { name: /^Satz/ }), "0");
  // Gebühren minus Gutschriften unten: 7,44 + 9,89 + 8,19 + 93,77 − 1,50 − 1,22
  await nettoEintragen(page, "116,57");
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await bestaetigen(page, "Buchen");
  await expect(page.locator(".page-head").getByText("Gebucht", { exact: true })).toBeVisible();

  await go("/bank");
  await zahlungsdienstleisterKonto(page, { anbieter: "Etsy Payments", name: "Etsy Shop" });
  const csv = [
    `Date,Type,Title,Info,Currency,Amount,"Fees & Taxes",Net,"Tax Details"`,
    `"October 1, ${year}",Fee,"Einstellgebühr","",EUR,--,-€7.44,-€7.44,--`,
    `"October 2, ${year}",Fee,"Transaktionsgebühr","",EUR,--,-€9.89,-€9.89,--`,
    `"October 3, ${year}",Fee,"Zahlungsabwicklung","",EUR,--,-€8.19,-€8.19,--`,
    `"October 4, ${year}",Fee,"Werbung","",EUR,--,-€93.77,-€93.77,--`,
    `"October 5, ${year}",Fee,"Credit for transaction fee","",EUR,--,€1.50,€1.50,--`,
    `"October 6, ${year}",Fee,"Gutschrift für Einstellgebühr","",EUR,--,€1.22,€1.22,--`,
  ].join("\n");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "etsy.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  // Der Export nennt kein Konto: die Meldung fragt danach, vorgewählt ist das eben angelegte (#1951)
  const nachfrage = page.getByRole("form", { name: "Konto für etsy.csv" });
  await expect(nachfrage.getByLabel("Konto").locator("option:checked")).toHaveText("Etsy Shop", { timeout: 30_000 });
  await nachfrage.getByRole("button", { name: "Importieren" }).click();
  await expect(page.getByText(/6 neue Umsätze für Etsy Shop/)).toBeVisible({ timeout: 30_000 });

  await go("/bank?filter=alle&suche=Etsy");
  const gebuehren = page.locator(".tx-row", { hasText: "Etsy" });
  await expect(gebuehren).toHaveCount(6);
  await gebuehren.filter({ hasText: "7,44" }).click();
  await warteAufSeite(page);
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  // Die einzelne Gebühr passt nie auf die Rechnung; Gebühren und Gutschriften des Monats zusammen schon
  await expect(panel.getByText(`Beleg ETSY-${year}-10`, { exact: true })).toBeVisible();
  await erwarteErklaerung(panel, "Betrag stimmt exakt");
  await wegWaehlen(panel, "Rest oder Gebühren buchen");
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: `Alle offenen Gebühren aus 10.${year} diesem Beleg zuordnen` }).click());
  for (const zeile of await gebuehren.all()) await expect(zeile).toContainText("Zugeordnet");

  // Am Beleg steht jede der sechs Zahlungen einzeln, Gutschriften mit Minus; „Bank“ öffnet ihren Umsatz (#2187)
  await go(beleg);
  const zahlungen = page.getByRole("region", { name: "Zahlungen" });
  await expect(zahlungen.locator(".history-row")).toHaveCount(6);
  const werbung = zahlungen.locator(".history-row").filter({ hasText: "93,77" });
  await expect(werbung).toContainText(`Bank am 04.10.${year}`);
  await expect(zahlungen.locator(".history-row").filter({ hasText: "1,50" })).toContainText("-1,50 €");
  await werbung.getByRole("link", { name: "Bank", exact: true }).click();
  await page.waitForURL(/\/bank\?.*umsatz=/);
  await warteAufSeite(page);
  await expect(panel.getByText(/93,77/).first()).toBeVisible();
  await expect(panel.getByText("Beleg Etsy Ireland UC").first()).toBeVisible();
  // Vorschau des Belegs auf der Bankseite: Escape schließt sie, der Umsatz bleibt gewählt (#2187, Schritt 3)
  const vorschauKnopf = panel.getByRole("button", { name: `Vorschau: Beleg Etsy Ireland UC (ETSY-${year}-10)` });
  await vorschauKnopf.click();
  const vorschau = page.getByRole("dialog", { name: `Beleg Etsy Ireland UC (ETSY-${year}-10)` });
  await expect(vorschau.getByRole("img", { name: "Beleg etsy-gebuehren.jpg" })).toBeVisible();
  // Gleich wieder geöffnet, während sie noch hinausfährt: Enter direkt nach Escape öffnet sie wieder (Befund der Selbstprüfung)
  await page.keyboard.press("Escape");
  await expect(vorschauKnopf).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(vorschau).toHaveJSProperty("open", true);
  await expect(vorschau.getByRole("img", { name: "Beleg etsy-gebuehren.jpg" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(vorschau).toBeHidden();
  await expect(page).toHaveURL(/umsatz=/);
  await expect(panel.getByText(/93,77/).first()).toBeVisible();
  await expect(vorschauKnopf).toBeFocused();
  // Unter „Zugeordnet“ führt die Zuordnung zurück zum Beleg (#2187, Schritt 2)
  await panel.getByRole("link", { name: `Beleg Etsy Ireland UC (ETSY-${year}-10)` }).click();
  await page.waitForURL((url) => url.pathname === beleg);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Etsy Ireland UC");
  // In der Belegliste zeigt die Zeile den Zahlungsstand wie die Rechnungsliste (#2187)
  await go("/belege?status=alle");
  const zeile = page.locator("a.table-row.document-cols", { hasText: `ETSY-${year}-10` });
  await expect(zeile.locator(".status-label")).toHaveText("Bezahlt");
});

test("Datei zum Abrufstichtag: Ausnahme gilt nur für die gewählte Datei und das gewählte Konto (#1988)", async () => {
  await pruefeDateiZumAbrufstichtag(page, databaseUrlFuer(DURCHLAUF));
});

test("Unbekannte Bank-CSV: Spalten zuordnen, importieren, der nächste Export geht ohne Rückfrage durch (#1275)", async () => {
  let kontenListeVerzoegern = false;
  const wartendeKontenAntworten: Array<() => void> = [];
  await page.route("**/_serverFn/**", async (route) => {
    if (kontenListeVerzoegern && route.request().method() === "GET") {
      await new Promise<void>((resolve) => wartendeKontenAntworten.push(resolve));
    }
    await route.continue();
  });
  // Erfundene Bank mit Kopfblock, Soll und Haben in eigenen Spalten und dem Kontostand in der letzten Zeile
  const datei = readFileSync(new URL("../../../packages/import/test-fixtures/unbekannte-bank-soll-haben.csv", import.meta.url));
  await go("/bank");
  await kontoVerbinden(page, "Konto ohne Abruf anlegen");
  const neuesKonto = page.locator("form", { has: page.getByRole("button", { name: "Konto anlegen" }) });
  await neuesKonto.getByLabel("Name", { exact: true }).fill("Konto ohne Format");
  await neuesKonto.getByLabel("IBAN", { exact: true }).fill("DE75 5121 0800 1245 1261 99");
  await neuesKonto.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page.getByRole("navigation", { name: "Konten" }).locator('[aria-current="page"]')).toContainText("Konto ohne Format");
  // Der Import gehört zum neu angelegten Konto; die Datei nennt keine IBAN.
  const upload = page.locator('input[type=file][aria-label="Kontoauszugsdateien"]');
  await upload.setInputFiles([{ name: "umsaetze.csv", mimeType: "text/csv", buffer: datei }]);
  await expect(page.getByText("umsaetze.csv: Haben kennt diese Bank nicht. Ordne die Spalten einmal selbst zu.")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Spalten zuordnen" }).click();

  const dialog = page.getByRole("dialog", { name: "Spalten zuordnen" });
  // Die Vorschau steht oben; Spalten mit einem Wert aus der Datei, Kopfzeile und Zahlenformat eingeklappt
  await expect(dialog.getByRole("status")).toContainText("4 Umsätze, 1 Zeile mit Fehlern, die Haben nicht übernimmt");
  await expect(dialog.getByRole("listitem").filter({ hasText: "Kontostand" })).toContainText("Zeile 9: Buchungstag „Kontostand“ ist kein Datum");
  await expect(dialog.getByLabel("Soll (Ausgänge)")).toHaveValue("15");
  await expect(dialog.getByLabel("Soll (Ausgänge)").locator("option:checked")).toHaveText("Soll – -1.190,00");
  await expect(dialog.getByLabel("Haben (Eingänge)")).toHaveValue("16");
  await expect(dialog.getByLabel("Kopfzeile")).toBeHidden();
  await dialog.getByText("Weitere Spalten, Kopfzeile und Zahlenformat").click();
  // Die leere dritte Zeile zählt nicht mit: Index 2 ist Zeile 4
  await expect(dialog.getByLabel("Kopfzeile")).toHaveValue("2");
  expect(await axeVerstoesse(page)).toEqual([]);

  // Vorgewählt ist das eben angelegte, gewählte Konto (#1951); ohne Konto meldet das Feld den Fehler und bekommt den Fokus
  await expect(dialog.getByLabel("Konto", { exact: true }).locator("option:checked")).toHaveText("Konto ohne Format");
  await dialog.getByLabel("Konto", { exact: true }).selectOption("");
  await dialog.getByRole("button", { name: "4 Umsätze importieren" }).click();
  await expect(dialog.getByLabel("Konto", { exact: true })).toBeFocused();
  await expect(dialog.getByText("Wähle das Konto, zu dem die Datei gehört.")).toBeVisible();
  await dialog.getByLabel("Konto", { exact: true }).selectOption({ label: "Konto ohne Format" });
  // Betrag statt Soll und Haben: die Spalte „Betrag“ ist leer, die Vorschau sagt es
  await dialog.getByLabel("Soll (Ausgänge)").selectOption("");
  await expect(dialog.getByRole("alert")).toHaveText("Ordne den Betrag zu oder Soll und Haben.");
  await dialog.getByLabel("Soll (Ausgänge)").selectOption("15");
  await expect(dialog.getByRole("status")).toContainText("4 Umsätze");
  kontenListeVerzoegern = true;
  await dialog.getByRole("button", { name: "4 Umsätze importieren" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("umsaetze.csv: 4 neue Umsätze für Konto ohne Format. Spaltenzuordnung für Konto ohne Format gespeichert.")).toBeVisible();
  await expect(page.getByText(/Zeile 9 nicht übernommen: Buchungstag „Kontostand“ ist kein Datum/)).toBeVisible();

  // Beim Öffnen wartet die gespeicherte Zuordnung noch auf die verzögerte Antwort der Kontenliste.
  await expect.poll(() => wartendeKontenAntworten.length).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Zuordnung ändern" }).click();
  await expect(dialog.getByLabel("Konto", { exact: true })).toHaveValue(/.+/);
  // Erst mit gelesener Datei sagt ein fehlender Hinweis etwas
  await expect(dialog.getByRole("status")).toContainText("4 Umsätze");
  await expect(dialog.getByText("Zuordnung vom letzten Import in dieses Konto.")).toHaveCount(0);
  kontenListeVerzoegern = false;
  for (const antwortFreigeben of wartendeKontenAntworten) antwortFreigeben();
  await expect(dialog.getByText("Zuordnung vom letzten Import in dieses Konto.")).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toBeHidden();

  // Der nächste Export mit derselben Kopfzeile, über „Datei importieren“ des gewählten Kontos: ohne Dialog, ohne Dubletten.
  // Die Datei nennt keine IBAN; erst das Konto bringt die gespeicherte Zuordnung mit (#1951)
  const [auswahl] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.locator(".page-head").getByRole("button", { name: "Datei importieren" }).click(),
  ]);
  await auswahl.setFiles([{ name: "umsaetze-november.csv", mimeType: "text/csv", buffer: datei }]);
  await expect(page.getByText("umsaetze-november.csv: 0 neue Umsätze für Konto ohne Format, 4 schon vorhanden.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Spalten zuordnen" })).toHaveCount(0);

  // Zuordnung ändern: der Dialog beginnt mit der gespeicherten und warnt, wenn eine Änderung die Dubletten berührt
  await page.getByRole("button", { name: "Zuordnung ändern" }).click();
  await expect(dialog.getByText("Zuordnung vom letzten Import in dieses Konto.")).toBeVisible();
  await expect(dialog.getByLabel("Konto", { exact: true })).toHaveValue(/.+/);
  await dialog.getByLabel("Verwendungszweck").selectOption("");
  await expect(dialog.getByText(/Umsätze, die schon importiert sind, erkennt Haben dann nicht mehr als Dubletten/)).toBeVisible();
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toBeHidden();

  // Wechselt die Seite dahinter das Konto (Zurück im Browser), bleibt das Konto, mit dem der Dialog geöffnet wurde.
  // Die Leiste markiert das Ziel schon vor den Daten, deshalb warten die Schritte auf die Umsatzliste
  const konten = page.getByRole("navigation", { name: "Konten" });
  const umsatzOhneFormat = page.locator(".tx-row", { hasText: "Miete Büro Oktober" });
  await konten
    .getByRole("link")
    .filter({ hasNotText: /Konto ohne Format|Alle Konten/ })
    .first()
    .click();
  await expect(umsatzOhneFormat).toHaveCount(0);
  await konten.getByRole("link", { name: /^Konto ohne Format/ }).click();
  await expect(umsatzOhneFormat).toBeVisible();
  await page.getByRole("button", { name: "Zuordnung ändern" }).click();
  const kontoFeld = dialog.getByLabel("Konto", { exact: true });
  await expect(kontoFeld.locator("option:checked")).toHaveText("Konto ohne Format");
  await page.goBack();
  await expect(umsatzOhneFormat).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(kontoFeld.locator("option:checked")).toHaveText("Konto ohne Format");
  // Wer das Feld selbst leert, bekommt auch beim nächsten Wechsel kein Konto nachgewählt
  await kontoFeld.selectOption("");
  await page.goForward();
  await expect(umsatzOhneFormat).toHaveCount(1);
  await expect(kontoFeld).toHaveValue("");
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toBeHidden();

  await go("/bank?filter=alle");
  await page.getByRole("link", { name: /^Konto ohne Format/ }).click();
  await page.getByLabel("Umsätze durchsuchen").fill("Hafen Immobilien");
  // Die Umsatzliste schreibt das Minus typografisch (U+2212)
  await expect(page.locator(".tx-row", { hasText: "Miete Büro Oktober" })).toContainText("\u22121.190,00 €");
});

test("ING Business für DATEV: Zuordnung vorbelegt, Zweck aus den Feldern 1 bis 14 ohne Trenner (#2442)", async () => {
  const datei = readFileSync(new URL("../../../packages/import/test-fixtures/ing-business/datev.csv", import.meta.url));
  await go("/bank");
  await page.locator('input[type=file][aria-label="Kontoauszugsdateien"]').setInputFiles([{ name: "datev.csv", mimeType: "text/csv", buffer: datei }]);
  await page.getByRole("button", { name: "Spalten zuordnen" }).click({ timeout: 30_000 });
  const dialog = page.getByRole("dialog", { name: "Spalten zuordnen" });
  // Vorbelegt aus der Vorlage für diese Kopfzeile
  await expect(dialog.getByLabel("Betrag", { exact: true }).locator("option:checked")).toHaveText("Umsatz – -67,16");
  await expect(dialog.getByLabel("Name der Gegenseite", { exact: true })).toHaveValue("");
  await expect(dialog.getByLabel("Verwendungszweck", { exact: true }).locator("option:checked")).toHaveText(/^Verwendungszweck 1/);
  // Die Bank bricht nach fester Länge um („Wuerzb“ und „urg“); die Vorschau zeigt den Zweck am Stück
  await expect(dialog.getByRole("status")).toContainText("1 Umsatz.");
  await expect(dialog.getByRole("listitem").first()).toContainText("NR XXXX 4453 KAUFUMSATZ 27.11. Wuerzburg DEEUR 67,16 ARN74830726331314317112916");
  expect(await axeVerstoesse(page)).toEqual([]);

  await dialog.getByLabel("Konto", { exact: true }).selectOption({ label: "Konto ohne Format" });
  await dialog.getByRole("button", { name: "1 Umsatz importieren" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/^datev\.csv: 1 .* für Konto ohne Format\. Spaltenzuordnung für Konto ohne Format gespeichert\./)).toBeVisible();
});

test("Wiederzuordnung: je Teil die aufgehobene Zuordnung wählen (#1454)", async () => {
  const buchungstag = dkb(day(-18));
  const aufhebungen = [day(-8), day(-5)];
  const zweck = "Zahlung mit zwei aufgehobenen Teilzuordnungen";
  const csv = [
    '"Girokonto";"DE45 1203 0000 1234 5678 90"',
    '""',
    '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
    [buchungstag, buchungstag, "Gebucht", "Firma Musterkonto", "Mustermann IT", zweck, "Eingang", "", "238,00", "", "", ""]
      .map((wert) => `"${wert}"`)
      .join(";"),
  ].join("\n");
  await go("/bank");
  await page.getByLabel("Kontoauszugsdateien").setInputFiles({ name: "wiederzuordnung.csv", mimeType: "text/csv", buffer: Buffer.from(`\ufeff${csv}`) });
  await expect(page.getByText(/wiederzuordnung\.csv: 1 neue Umsätze/)).toBeVisible();
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    const umsaetze = await sql<{ id: string; bank_account_id: string }[]>`
      select id, bank_account_id from bank_transactions where purpose = ${zweck}`;
    expect(umsaetze).toHaveLength(1);
    const { id, bank_account_id } = umsaetze[0]!;
    await go(`/bank?${new URLSearchParams({ filter: "alle", konto: bank_account_id, umsatz: id, suche: zweck })}`);
    const panel = page.getByRole("complementary", { name: "Zuordnung" });
    for (const anzahl of [1, 2]) {
      await direktBuchen(panel);
      await panel.getByLabel("Buchen als").selectOption("zinsertrag");
      await panel.getByLabel("Betrag", { exact: true }).fill("119,00");
      await panel.getByRole("button", { name: "Buchen", exact: true }).click();
      await expect(panel.getByRole("button", { name: "Aufheben", exact: true })).toHaveCount(anzahl);
    }
    for (const [i, datum] of aufhebungen.entries()) {
      await panel.getByRole("button", { name: "Aufheben", exact: true }).first().click();
      const dialog = page.getByRole("dialog", { name: "Zuordnung aufheben?" });
      await dialog.getByLabel("Tag der Aufhebung").fill(datum);
      await dialog.getByRole("button", { name: "Zuordnung aufheben" }).click();
      await expect(panel.getByText("aufgehoben", { exact: true })).toHaveCount(i + 1);
    }

    await wegWaehlen(panel, "Aufteilen");
    const form = panel.getByRole("form", { name: "Umsatz aufteilen" });
    for (const teil of [1, 2]) {
      const zeile = form.locator(".split-row").nth(teil - 1);
      await zeile.getByLabel(`Teil ${teil}`, { exact: true }).selectOption("zinsertrag");
      await zeile.getByLabel("Betrag", { exact: true }).fill("119,00");
    }
    const bezuege = form.getByRole("combobox", { name: "Aufgehobene Zuordnung" });
    await expect(bezuege).toHaveCount(2);
    await form.getByRole("button", { name: "Aufteilen und buchen" }).click();
    await expect(bezuege.first()).toBeFocused();
    await expect(bezuege.first()).toHaveAccessibleDescription("Wähle die aufgehobene Zuordnung, zu der der Betrag gehört.");
    for (const [i, datum] of aufhebungen.entries()) {
      const aufgehobenAm = datum.split("-").reverse().join(".");
      const auswahl = bezuege.nth(i);
      const option = auswahl.getByRole("option", { name: new RegExp(aufgehobenAm.replaceAll(".", "\\.")) });
      await expect(option).toHaveText(`Zinserträge · ${aufgehobenAm} · 119,00 €`);
      await auswahl.selectOption((await option.getAttribute("value")) ?? "");
    }
    await form.getByRole("button", { name: "Aufteilen und buchen" }).click();
    await expect(panel.getByRole("button", { name: "Aufteilung aufheben", exact: true })).toBeVisible();
    const zeilen = await sql`select a.date::text as wirksam, r.date::text as aufhebung, j.date::text as journal
      from allocations a join allocations r on r.reverses_id = a.reassigns_id
      join journal_entries j on j.source_id = a.id and j.source_type = 'allocation'
      where a.transaction_id = ${id} order by a.date`;
    expect(zeilen).toEqual(aufhebungen.map((datum) => ({ wirksam: datum, aufhebung: datum, journal: datum })));
  } finally {
    await sql.end();
  }
});

test("Direkt buchen: Mahngebühren an Lieferanten (gezahlt) sind Aufwand ohne Vorsteuer (#610)", async () => {
  const buchungstag = dkb(day(-20));
  const zweck = "Mahngebühr zur Rechnung des Lieferanten";
  const csv = [
    '"Girokonto";"DE45 1203 0000 1234 5678 90"',
    '""',
    '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
    [buchungstag, buchungstag, "Gebucht", "Mustermann IT", "Codewerk Lizenzen GmbH", zweck, "Ausgang", "", "-3,00", "", "", ""]
      .map((wert) => `"${wert}"`)
      .join(";"),
  ].join("\n");
  await go("/bank");
  await page.getByLabel("Kontoauszugsdateien").setInputFiles({ name: "mahngebuehr-lieferant.csv", mimeType: "text/csv", buffer: Buffer.from(`\ufeff${csv}`) });
  await expect(page.getByText(/mahngebuehr-lieferant\.csv: 1 neue Umsätze/)).toBeVisible();
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    const [umsatz] = await sql<{ id: string; bank_account_id: string }[]>`select id, bank_account_id from bank_transactions where purpose = ${zweck}`;
    await go(`/bank?${new URLSearchParams({ filter: "alle", konto: umsatz!.bank_account_id, umsatz: umsatz!.id, suche: zweck })}`);
    const panel = page.getByRole("complementary", { name: "Zuordnung" });
    await direktBuchen(panel);
    await panel.getByLabel("Buchen als").selectOption("mahngebuehrGezahlt");
    await panel.getByRole("button", { name: "Buchen", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Aufheben", exact: true })).toHaveCount(1);
    const zeilen = await sql<{ debit: number; credit: number; beschreibung: string }[]>`
      select l.debit, l.credit, e.description as beschreibung from journal_lines l
      join journal_entries e on e.id = l.entry_id join allocations a on a.id = e.source_id
      where e.source_type = 'allocation' and a.transaction_id = ${umsatz!.id} and a.kind = 'mahngebuehrGezahlt' and l.account in ('4900', '6300')`;
    expect(zeilen).toEqual([{ debit: 300, credit: 0, beschreibung: "Codewerk Lizenzen GmbH · Mahngebühren (gezahlt)" }]);
  } finally {
    await sql.end();
  }
});

test("Direkt buchen auf ein eigenes Aufwandskonto: die Auswahl nennt Nummer und Name, gebucht wird darauf (#270)", async () => {
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    const { kontenrahmen } = (await sql<{ kontenrahmen: string }[]>`select kontenrahmen from company`)[0]!;
    // 4950 ist im SKR03 das Systemkonto für Rechts- und Beratungskosten; 4985 ist frei
    const nummer = kontenrahmen === "SKR03" ? "4985" : "6985";
    // Das Anlegen eigener Konten ist in belege-steuern-vorsteuer.spec.ts im Browser geprüft; hier zählt der Bankdialog
    await sql`delete from own_accounts where account = ${nummer}`;
    await sql`insert into own_accounts (kontenrahmen, account, name, parent_category, created_by)
      values (${kontenrahmen}, ${nummer}, 'Werkstattbedarf', 'telefon', 'e2e')`;

    const zeile = (empfaenger: string, zweck: string, betrag: string) =>
      [dkb(day(0)), dkb(day(0)), "Gebucht", empfaenger, empfaenger, zweck]
        .concat(["Ausgang", "", betrag, "", "", ""])
        .map((v) => `"${v}"`)
        .join(";");
    const csv =
      "\ufeff" +
      `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
      `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
      `${zeile("Werkzeug Weber", "Ersatzteil Werkstatt", "-12,40")}\n`;
    await go("/bank");
    await page
      .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
      .setInputFiles([{ name: "eigenes-konto.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
    // Im CI-Durchlauf steht die Liste auf einem anderen Konto als dem, in das der Import ging;
    // die Meldung nennt das Girokonto, also dort nachsehen.
    await page
      .getByRole("link", { name: /^Girokonto/ })
      .first()
      .click();
    await warteAufSeite(page);
    const umsatz = page.getByRole("link", { name: /Werkzeug Weber/ }).first();
    await expect(umsatz).toBeVisible({ timeout: 30_000 });
    await umsatz.click();
    await warteAufSeite(page);

    const panel = page.getByRole("complementary", { name: "Zuordnung" });
    await expect(panel.getByRole("heading", { name: "Werkzeug Weber" })).toBeVisible();
    await direktBuchen(panel);
    await panel.getByLabel("Buchen als").selectOption("kategorie");
    await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "telefon");
    // Leer heißt das Konto der Kategorie; gewählt trägt die Aufwandszeile die eigene Nummer
    await expect(panel.getByLabel("Eigenes Konto")).toHaveValue("");
    await panel.getByLabel("Eigenes Konto").selectOption({ label: `${nummer} Werkstattbedarf` });
    await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
    // Die Zuordnung nennt das gebuchte Konto, nicht nur die Kategorie
    await expect(panel.getByText(new RegExp(`Direkt: Werkstattbedarf \\(${nummer}\\)`))).toBeVisible();
  } finally {
    await sql.end();
  }
});

test("Eigenes Sachkonto je Bankkonto: anlegen auf 1201 bzw. 1801, die Zahlung steht im Kontenblatt, danach ist es fest (#1853)", async () => {
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  const { kontenrahmen } = (await sql<{ kontenrahmen: string }[]>`select kontenrahmen from company`.finally(() => sql.end()))[0]!;
  const sachkonto = kontenrahmen === "SKR03" ? "1201" : "1801";
  await go("/bank");
  await kontoVerbinden(page, "Konto ohne Abruf anlegen");
  const neuesKonto = page.locator("form", { has: page.getByRole("button", { name: "Konto anlegen" }) });
  await neuesKonto.getByLabel("Name", { exact: true }).fill("Rücklagenkonto");
  await neuesKonto.getByLabel("IBAN", { exact: true }).fill("DE02 1203 0000 0000 2020 51");
  await expect(neuesKonto.getByLabel("Sachkonto")).toHaveValue("");
  await neuesKonto.getByLabel("Sachkonto").selectOption({ label: `${sachkonto} Bank` });
  await neuesKonto.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page.getByRole("navigation", { name: "Konten" }).locator('[aria-current="page"]')).toContainText("Rücklagenkonto");

  const zeile = ["Buchungsdatum", "Wertstellung"]
    .map(() => dkb(day(0)))
    .concat(["Gebucht", "Max Mustermann", "Kontoführung Rücklage", "Kontoführung", "Ausgang", "", "-4,50", "", "", ""])
    .map((v) => `"${v}"`)
    .join(";");
  const csv =
    "\ufeff" +
    `"Girokonto";"DE02 1203 0000 0000 2020 51"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `${zeile}\n`;
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "ruecklage.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText("ruecklage.csv: 1 neue Umsätze für Rücklagenkonto")).toBeVisible({ timeout: 30_000 });
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await page
    .getByRole("link", { name: /Kontoführung Rücklage/ })
    .first()
    .click();
  await warteAufSeite(page);
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "telefon");
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  await expect(panel.getByText(/Direkt: Telefon \([0-9]{4}\)/)).toBeVisible();

  // Gebucht auf das Sachkonto des Kontos, nicht auf die Bank
  await go(`/konten/${sachkonto}`);
  await expect(page.getByRole("main")).toContainText("Kontoführung Rücklage");
  await expect(page.getByRole("main")).toContainText("4,50");

  // Nach der ersten Buchung ist das Sachkonto fest; Name und Zweck bleiben änderbar
  await go("/bank");
  await page
    .getByRole("navigation", { name: "Konten" })
    .getByRole("link", { name: /^Rücklagenkonto/ })
    .click();
  await page.getByRole("button", { name: "Aktionen für Rücklagenkonto" }).click();
  await page.getByRole("menuitem", { name: "Name und Zweck …" }).click();
  const dialog = page.getByRole("dialog", { name: "Name und Zweck" });
  await expect(dialog.getByLabel("Sachkonto")).toBeDisabled();
  await expect(dialog.getByLabel("Sachkonto").locator("option:checked")).toHaveText(`${sachkonto} Bank`);
  await expect(dialog.getByText(/^Fest, weil ein Umsatz des Kontos gebucht ist/)).toBeVisible();
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
});

// Bucht die AfA 2025 und damit die Privatnutzung des Fahrzeugs und des Lastenrads; deshalb nach allen Tests mit Anlagen und
// Auswertungen. Die übrigen Anlagen dieses Abschnitts beginnen 2026 oder später, gebucht werden also nur diese beiden.

test("Seiten mit den Daten dieses Abschnitts ohne axe-Verstöße", async () => {
  await ohneAxeVerstoesse(page, ["/darlehen", "/bank", "/ueberweisungen", ibanBeleg]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});

test("Direkt buchen als sonstiger betrieblicher Ertrag mit 7 % (#2347)", async () => {
  const csv =
    "\ufeff" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `"${dkb(day(0))}";"${dkb(day(0))}";"Gebucht";"Erika Beispiel";"Max Mustermann";"Schulung nebenbei 2347";"Eingang";"";"107,00";"";"";""\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "schulung.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/schulung\.csv: 1 neue Ums/)).toBeVisible({ timeout: 30_000 });
  // Die Seite steht nach den Abschnitten davor auf einem anderen Konto
  await page
    .getByRole("navigation", { name: "Konten" })
    .getByRole("link", { name: /^Girokonto/ })
    .click();
  const umsatz = page.getByRole("region", { name: "Umsätze", exact: true }).getByRole("link", { name: /Schulung nebenbei 2347/ });
  await umsatz.click();
  await expect(page).toHaveURL(/[?&]umsatz=[0-9a-f-]{36}/);
  await gehe(page, page.url());

  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await direktBuchen(panel);
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByRole("combobox", { name: "Kategorie", exact: true }), "sonstigeErtraege");
  await panel.getByRole("combobox", { name: "Steuersatz", exact: true }).selectOption("700");
  await expect(panel.getByText("Bank an Sonstige betriebliche Erträge und Umsatzsteuer", { exact: false })).toBeVisible();
  await mitServerAufrufen(page, () => panel.getByRole("button", { name: "Buchen", exact: true }).click());
  await expect(panel.getByText("Direkt: Sonstige betriebliche Erträge 7 %")).toBeVisible();
});
