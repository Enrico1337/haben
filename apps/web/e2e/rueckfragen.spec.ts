import { expect, type Locator, test, type Page } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { currentDay, day, USER } from "./daten.ts";
import { wegWaehlen } from "./bank-panel.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import {
  bestaetigen,
  fragenUeberspringen,
  dkb,
  durchlaufSeite,
  faktenZeigen,
  kontaktAnlegen,
  rechnungFestschreiben,
  SETUP_CODE,
  zahlungsdienstleisterKonto,
  zahlungsdienstleisterKontoSchritt,
  umzugSchritt,
} from "./einrichtung.ts";
import { gehe, warteAufSeite } from "./warten.ts";

/**
 * Rückfragen vor Aktionen, die früher mit einem Klick auslösten (#404), in eigener, leerer Datenbank (Projekt
 * „rueckfragen“, e2e/durchlaeufe.ts). Eine GmbH, weil es die Steuerrückstellungen nur dort gibt. Jeder Test bricht
 * einmal ab, sieht, dass nichts passiert ist, und bestätigt dann.
 */

test.describe.configure({ mode: "serial" });

const VORJAHR = new Date().getFullYear() - 1;
const KUNDE = { name: "Hanse Logistik GmbH", street: "Kajen 4", zip: "20459", city: "Hamburg" };
const KUNDE_AUSWAHL = "Hanse Logistik GmbH · Hamburg";

let page: Page;
let pageErrors: string[] = [];
const sql = testClient(databaseUrlFuer("rueckfragen"), { max: 1, onnotice: () => {} });

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
});

test.afterAll(async () => {
  await sql.end();
  expect(pageErrors).toEqual([]);
  await page.context().close();
});

const go = (path: string) => gehe(page, path);
const rueckfrage = (titel: string) => page.getByRole("dialog", { name: titel, exact: true });

async function abbrechen(titel: string) {
  await rueckfrage(titel).getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(rueckfrage(titel)).toHaveCount(0);
}

/** Kontoauszug im DKB-Format mit den Zeilen [Gegenpartei, Zweck, Betrag] */
function auszug(zeilen: [string, string, string][]): string {
  const kopf =
    `"Girokonto";"DE89 3704 0044 0532 0130 00"\n""\n"Kontostand vom ${dkb(day(0))}:";"20.000,00 €"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
  const tag = dkb(day(-2));
  return `﻿${kopf}${zeilen
    .map(([partei, zweck, betrag]) =>
      [
        tag,
        tag,
        "Gebucht",
        ...(betrag.startsWith("-") ? ["Nordlicht Software GmbH", partei] : [partei, "Nordlicht Software GmbH"]),
        zweck,
        betrag.startsWith("-") ? "Ausgang" : "Eingang",
        "DE02120300000000202051",
        betrag,
        "",
        "",
        "",
      ]
        .map((v) => `"${v}"`)
        .join(";"),
    )
    .join("\n")}\n`;
}

test("Einrichtung als GmbH, eine Rechnung im Vorjahr und zwei im laufenden", async () => {
  await go("/");
  await page.getByLabel("Einrichtungscode").fill(SETUP_CODE);
  await page.getByLabel("Name").fill(USER.name);
  await page.getByLabel("E-Mail").fill(USER.email);
  await page.getByLabel(/Passwort/).fill(USER.password);
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  await page.getByRole("link", { name: "Später" }).click();
  await fragenUeberspringen(page);
  const firma = page.getByRole("form", { name: "Firmendaten" });
  await firma.getByLabel("Name", { exact: true }).fill("Nordlicht Software GmbH");
  await firma.getByLabel("E-Mail", { exact: true }).fill("rechnung@nordlicht.example");
  await firma.getByRole("region", { name: "Anschrift", exact: true }).getByLabel("Straße und Hausnummer").fill("Hafenallee 3");
  await firma.getByRole("region", { name: "Anschrift", exact: true }).getByLabel("PLZ").fill("28217");
  await firma.getByRole("region", { name: "Anschrift", exact: true }).getByLabel("Ort").fill("Bremen");
  await firma.getByLabel("Bundesland").selectOption("HB");
  await firma.getByLabel(/^Steuernummer/).fill("60/145/12347");
  await firma.getByLabel("IBAN").fill("DE89370400440532013000");
  await firma.getByLabel("Rechtsform").selectOption("gmbh");
  await firma.getByLabel(/^Kontenrahmen/).selectOption("SKR04");
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();

  await kontaktAnlegen(page, KUNDE);
  await rechnungFestschreiben(page, { customer: KUNDE_AUSWAHL, date: `${VORJAHR}-06-15`, lines: [["Projekt", "1", "100.000,00"]], gross: "119.000,00" });
  await rechnungFestschreiben(page, { customer: KUNDE_AUSWAHL, date: day(-20), lines: [["Wartung", "1", "1.000,00"]], gross: "1.190,00" });
  await rechnungFestschreiben(page, { customer: KUNDE_AUSWAHL, date: day(-18), lines: [["Ausfall", "1", "500,00"]], gross: "595,00" });
});

test("Rückstellungen buchen fragt mit Stichtag und Beträgen nach", async () => {
  await go(`/abschluss/${VORJAHR}`);
  const steuern = page.getByRole("form", { name: "Angaben zur Körperschaft- und Gewerbesteuer" });
  await steuern.getByLabel("Hebesatz der Gemeinde (%)").fill("400");
  await steuern.getByRole("button", { name: "Angaben speichern" }).click();
  await expect(page.getByText("Angaben gespeichert.")).toBeVisible();

  const knopf = page.getByRole("button", { name: `Rückstellungen zum 31.12.${VORJAHR} buchen` });
  await knopf.click();
  const titel = `Steuerrückstellungen ${VORJAHR} buchen?`;
  await faktenZeigen(page, "Stichtag", "Körperschaftsteuer und Soli", "Gewerbesteuer");
  await expect(rueckfrage(titel)).toContainText(`31.12.${VORJAHR}`);
  await expect(rueckfrage(titel)).toContainText("Gegenbuchung");
  await abbrechen(titel);
  await expect(knopf).toBeVisible();

  await knopf.click();
  await bestaetigen(page, "Rückstellungen buchen");
  await expect(page.getByText(`Steuerrückstellungen zum 31.12.${VORJAHR} gebucht.`)).toBeVisible();
  await expect(knopf).toHaveCount(0);
});

test("Bankabgleich: Zuordnung und Aufteilung aufheben fragen nach", async () => {
  await go("/bank");
  await page.locator('input[type=file][aria-label="Kontoauszugsdateien"]').setInputFiles([
    {
      name: "rueckfragen.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        auszug([
          ["Hanse Logistik GmbH", "Wartung", "1.190,00"],
          ["Stadtkasse Bremen", "Gewerbesteuer", "-543,00"],
        ]),
      ),
    },
  ]);
  await expect(page.getByText(/2 neue Umsätze/)).toBeVisible({ timeout: 30_000 });

  await go("/bank");
  await page
    .getByRole("link", { name: /Hanse Logistik GmbH/ })
    .first()
    .click();
  await warteAufSeite(page);
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  // Nach dem Zuordnen springt der Abgleich zum nächsten offenen Umsatz, also zurück zu diesem
  const ersterUmsatz = page.url();
  await panel
    .getByRole("button", { name: /^Zuordnen/ })
    .first()
    .click();
  await expect(panel.getByRole("heading", { name: "Stadtkasse Bremen" })).toBeVisible();
  await go(ersterUmsatz);
  const aufheben = panel.getByRole("button", { name: "Aufheben", exact: true });
  await expect(aufheben).toBeVisible();
  await aufheben.click();
  await faktenZeigen(page, "Zuordnung", "Betrag");
  await expect(rueckfrage("Zuordnung aufheben?")).toContainText("Rechnung");
  await expect(rueckfrage("Zuordnung aufheben?")).toContainText("1.190,00");
  await expect(rueckfrage("Zuordnung aufheben?")).toContainText("Gegenbuchung");
  await expect(rueckfrage("Zuordnung aufheben?")).toContainText("Skonto");
  await abbrechen("Zuordnung aufheben?");
  await expect(panel.getByText("aufgehoben")).toHaveCount(0);
  await aufheben.click();
  await bestaetigen(page, "Zuordnung aufheben");
  await expect(panel.getByText("aufgehoben", { exact: true })).toBeVisible();

  await go("/bank");
  await page
    .getByRole("link", { name: /Stadtkasse Bremen/ })
    .first()
    .click();
  await warteAufSeite(page);
  await wegWaehlen(panel, "Aufteilen");
  const form = panel.getByRole("form", { name: "Umsatz aufteilen" });
  const rows = form.locator(".split-row");
  for (const [index, posten, betrag] of [
    [0, "steuer", "-500,00"],
    [1, "verspaetung", "-43,00"],
  ] as const) {
    const row = rows.nth(index);
    await row.locator("select").first().selectOption("steuer");
    await row.getByLabel("Steuerart").selectOption("gewst");
    await row.getByLabel("Bezugsjahr").fill(String(VORJAHR));
    await row.getByLabel("Teil der Zahlung").selectOption(posten);
    await row.getByLabel("Betrag").fill(betrag);
  }
  await form.getByRole("button", { name: "Aufteilen und buchen" }).click();
  const aufteilung = panel.getByRole("button", { name: "Aufteilung aufheben" });
  await expect(aufteilung).toBeVisible();
  await aufteilung.click();
  await faktenZeigen(page, "Zuordnung", "Betrag");
  // Die Summe aller Teile, nicht nur der erste
  await expect(rueckfrage("Aufteilung aufheben?")).toContainText("543,00");
  await expect(rueckfrage("Aufteilung aufheben?")).toContainText("alle Teile");
  await expect(rueckfrage("Aufteilung aufheben?")).not.toContainText("Skonto");
  await abbrechen("Aufteilung aufheben?");
  await expect(panel.getByText("aufgehoben")).toHaveCount(0);
  await aufteilung.click();
  await bestaetigen(page, "Aufteilung aufheben");
  await expect(panel.getByText("aufgehoben · Teil einer Aufteilung").first()).toBeVisible();
});

test("Bankabgleich: gegenläufige Umsätze verrechnen ohne Buchung, Aufheben fragt nach (#457)", async () => {
  await go("/bank");
  await page.locator('input[type=file][aria-label="Kontoauszugsdateien"]').setInputFiles([
    {
      name: "kartenpruefung.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        auszug([
          ["PAYPAL *EBAY DE", "Kartenpruefung", "-1,00"],
          ["PAYPAL *EBAY DE", "Rueckbuchung Kartenpruefung", "1,00"],
        ]),
      ),
    },
  ]);
  await expect(page.getByText(/2 neue Umsätze/)).toBeVisible({ timeout: 30_000 });

  await go("/bank");
  await page.getByRole("link", { name: /Rueckbuchung Kartenpruefung/ }).click();
  await warteAufSeite(page);
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await wegWaehlen(panel, "Mit Gegenumsatz verrechnen");
  const form = panel.getByRole("form", { name: "Mit Gegenumsatz verrechnen" });
  await expect(form.getByLabel("Gegenumsatz")).toContainText("−1,00 €");
  // Die Hauptaktion steht zuletzt (#394)
  await expect(form.locator(".actions > .btn")).toHaveText(["Abbrechen", "Verrechnen"]);
  // Ohne Notiz verrechnet der Knopf nicht, sondern sagt am Feld, was fehlt (DESIGN.md, Gesperrte Knöpfe)
  await form.getByRole("button", { name: "Verrechnen" }).click();
  await expect(form.getByLabel("Notiz")).toBeFocused();
  await expect(form.getByLabel("Notiz")).toHaveAccessibleDescription(/^Trag eine Notiz ein, .* Steht mit der Verrechnung im Änderungsprotokoll\.$/);
  await form.getByLabel("Notiz").fill("PayPal-Autorisierung mit automatischer Rückbuchung");
  await form.getByRole("button", { name: "Verrechnen" }).click();
  await expect(panel.getByText("ohne Buchung · PayPal-Autorisierung mit automatischer Rückbuchung")).toBeVisible();
  // Beide Umsätze erledigt, keine Buchung
  await expect(page.getByRole("link", { name: /Kartenpruefung/ })).toHaveCount(0);
  await go("/bank?filter=zugeordnet");
  await expect(page.getByRole("link", { name: /Kartenpruefung/ }).filter({ hasText: "Verrechnet" })).toHaveCount(2);
  expect(await sql`select count(*)::int as n from journal_entries e where e.description like '%PAYPAL%'`).toEqual([{ n: 0 }]);

  await page.getByRole("link", { name: /Rueckbuchung Kartenpruefung/ }).click();
  await warteAufSeite(page);
  const aufheben = panel.getByRole("button", { name: "Aufheben", exact: true });
  await aufheben.click();
  await faktenZeigen(page, "Gegenumsatz", "Notiz");
  await expect(rueckfrage("Verrechnung aufheben?")).toContainText("−1,00 €");
  await expect(rueckfrage("Verrechnung aufheben?")).toContainText("gebucht wird nichts");
  await abbrechen("Verrechnung aufheben?");
  await expect(panel.getByText(/^aufgehoben · /)).toHaveCount(0);
  await aufheben.click();
  await bestaetigen(page, "Verrechnung aufheben");
  await expect(panel.getByText("aufgehoben · PayPal-Autorisierung mit automatischer Rückbuchung")).toBeVisible();
  await go("/bank?filter=offen");
  await expect(page.getByRole("link", { name: /Kartenpruefung/ })).toHaveCount(2);
});

test("Ausbuchung aufheben fragt mit Art und Betrag nach", async () => {
  await go("/rechnungen");
  await page
    .getByRole("link", { name: /595,00/ })
    .first()
    .click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  // Selten gebraucht: zugeklappt, der offene Betrag steht in der Überschrift (#2113)
  const abschnitt = page.getByRole("region", { name: "Rest ausbuchen" });
  await expect(abschnitt).toContainText("Offen: 595,00");
  const betrag = abschnitt.getByLabel("Betrag");
  await expect(betrag).toBeHidden();
  await abschnitt.getByRole("heading", { name: "Rest ausbuchen" }).click();
  // Nicht lesbarer Betrag: Meldung am Feld, Fokus dort, nichts ausgebucht (#1270)
  await betrag.fill("12€50");
  await abschnitt.getByRole("button", { name: "Ausbuchen" }).click();
  await expect(abschnitt.getByText("Trag einen Betrag über 0 bis zum offenen Rest ein, etwa 595,00.")).toBeVisible();
  await expect(betrag).toBeFocused();
  await expect(page.getByRole("region", { name: "Ausbuchungen" })).toHaveCount(0);
  await betrag.fill("595,00");
  await abschnitt.getByRole("button", { name: "Ausbuchen" }).click();
  // Ganz ausgebucht: Das Formular entfällt, die Ausbuchung steht mit „Aufheben“ in ihrer Karte
  const karte = page.getByRole("region", { name: "Ausbuchungen" });
  const aufheben = karte.getByRole("button", { name: "Aufheben", exact: true });
  await expect(aufheben).toBeVisible();
  await expect(karte.getByRole("status")).toHaveText("Ausgebucht.");
  await expect(abschnitt).toHaveCount(0);

  await aufheben.click();
  await faktenZeigen(page, "Art", "Betrag");
  await expect(rueckfrage("Ausbuchung aufheben?")).toContainText("595,00");
  await expect(rueckfrage("Ausbuchung aufheben?")).toContainText("Gegenbuchung");
  await abbrechen("Ausbuchung aufheben?");
  await expect(karte.getByText("aufgehoben")).toHaveCount(0);

  await aufheben.click();
  await bestaetigen(page, "Ausbuchung aufheben");
  await expect(karte.getByText("aufgehoben")).toBeVisible();
  // Wieder offen: das Formular steht wieder da, zugeklappt und ohne die Meldung vom Ausbuchen
  await expect(abschnitt).toContainText("Offen: 595,00");
  await expect(betrag).toBeHidden();
  await abschnitt.getByRole("heading", { name: "Rest ausbuchen" }).click();
  await expect(betrag).toBeVisible();
  await expect(page.getByText("Ausgebucht.")).toHaveCount(0);
});

test("Bankabgleich: ein fremdes Konto ausschließen fragt nach, blendet es aus und lässt sich wieder aufnehmen (#462)", async () => {
  const FREMD = "DE12 1203 0000 1234 5678 90";
  const EIGEN = "DE89 3704 0044 0532 0130 00";
  const datei = (name: string, zeilen: [string, string, string][]) => ({
    name,
    mimeType: "text/csv",
    buffer: Buffer.from(auszug(zeilen).replace(EIGEN, FREMD)),
  });
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([datei("zweitfirma.csv", [["Kunde der Zweitfirma", "Rechnung 2026-17", "250,00"]])]);
  await expect(page.getByText(/zweitfirma.csv: 1 neue/)).toBeVisible({ timeout: 30_000 });

  // Ausgeschlossen wird an der Zeile des Kontos auf der Seite Verbindungen (#1951)
  await go("/einstellungen?bereich=bank");
  const konten = page.getByRole("region", { name: "Banken", exact: true }).locator("tbody tr");
  await expect(konten).toHaveCount(2);
  const ausschliessen = async (iban: string) => {
    const kurz = `${iban.slice(0, 4)} …${iban.replace(/\s/g, "").slice(-4)}`;
    const zeile = konten.filter({ hasText: kurz });
    await zeile.getByRole("button", { name: /^Weitere Aktionen für / }).click();
    await page.getByRole("menuitem", { name: "Gehört nicht zu dieser Firma …" }).click();
  };

  // Das Konto mit zugeordneten Umsätzen gehört zur Firma: statt der Rückfrage steht der Grund da
  await ausschliessen(EIGEN);
  await expect(page.getByText(/ist schon zugeordnet|ist schon verrechnet/).first()).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Das fremde Konto: abbrechen ändert nichts, bestätigen blendet es aus
  await ausschliessen(FREMD);
  await expect(page.getByRole("dialog", { name: /^Konto „.+“ ausschließen\?$/ })).toContainText("Gelöscht wird nichts");
  await page.getByRole("dialog").getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(konten).toHaveCount(2);

  await ausschliessen(FREMD);
  await bestaetigen(page, "Konto ausschließen");
  await expect(konten).toHaveCount(1);
  const liste = page.getByRole("region", { name: "Ausgeschlossene Konten" });
  await expect(liste).toContainText(FREMD);
  await expect(liste).toContainText("1 Umsatz");
  await go("/bank?filter=alle");
  await expect(page.getByText("Rechnung 2026-17")).toHaveCount(0);

  // Ein Import in das ausgeschlossene Konto wird abgelehnt
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([datei("zweitfirma-2.csv", [["Kunde der Zweitfirma", "Rechnung 2026-18", "80,00"]])]);
  await expect(page.getByText(/ausgeschlossen/).first()).toBeVisible({ timeout: 30_000 });

  // Wieder aufnehmen: das Konto und sein Umsatz sind da
  await go("/einstellungen?bereich=bank");
  await expect(konten).toHaveCount(1);
  await liste.getByRole("button", { name: /wieder aufnehmen/ }).click();
  await expect(konten).toHaveCount(2);
  await expect(page.getByRole("region", { name: "Ausgeschlossene Konten" })).toHaveCount(0);
  await go("/bank?konto=alle&filter=alle");
  await expect(page.getByText("Rechnung 2026-17").first()).toBeVisible();
});

test("Einstellungen › Bank: ein aufgelöstes Konto stilllegen und wieder aufnehmen; mit offenem Umsatz geht es nicht (#2899)", async () => {
  const OFFEN = "DE12 1203 0000 1234 5678 90";
  // Ein Konto ohne Umsätze, wie nach dem letzten zugeordneten Umsatz: nichts mehr offen
  await sql.begin(async (tx) => {
    await tx`select set_config('haben.actor', 'e2e', true)`;
    await tx`insert into bank_accounts (name, iban) values ('Zweitkonto alt', 'DE02120300000000202051')`;
  });
  await go("/einstellungen?bereich=bank");
  const konten = page.getByRole("region", { name: "Banken", exact: true }).locator("tbody tr");
  await expect(konten).toHaveCount(3);
  const stilllegen = async (text: string) => {
    await konten
      .filter({ hasText: text })
      .getByRole("button", { name: /^Weitere Aktionen für / })
      .click();
    await page.getByRole("menuitem", { name: "Konto stilllegen …" }).click();
  };
  const dialog = page.getByRole("dialog", { name: "Konto stilllegen", exact: true });

  // Das Konto aus dem Test davor hat einen offenen Umsatz: statt des Dialogs steht der Grund da
  await stilllegen(`${OFFEN.slice(0, 4)} …${OFFEN.replace(/\s/g, "").slice(-4)}`);
  await expect(page.getByText("1 Umsatz dieses Kontos ist noch offen.", { exact: false })).toBeVisible();
  await expect(dialog).toHaveCount(0);

  // Abbrechen ändert nichts, bestätigen nimmt das Konto aus den laufenden
  await stilllegen("Zweitkonto alt");
  await expect(dialog).toContainText("Gelöscht wird nichts");
  await dialog.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(konten).toHaveCount(3);
  await stilllegen("Zweitkonto alt");
  await dialog.getByRole("button", { name: "Konto stilllegen", exact: true }).click();
  await expect(konten).toHaveCount(2);
  const liste = page.getByRole("region", { name: "Stillgelegte Konten" });
  await liste.getByRole("button", { name: "Stillgelegte Konten", exact: true }).click();
  await expect(liste).toContainText("Zweitkonto alt");
  await expect(liste).toContainText("stillgelegt seit");

  // Auf der Bankseite bleibt es als Karte wählbar, ohne Status
  await go("/bank");
  await expect(page.getByRole("link", { name: /Zweitkonto alt/ }).first()).toContainText("Stillgelegt seit");

  await go("/einstellungen?bereich=bank");
  await liste.getByRole("button", { name: "Stillgelegte Konten", exact: true }).click();
  await liste.getByRole("button", { name: "Zweitkonto alt wieder aufnehmen" }).click();
  await expect(konten).toHaveCount(3);
  await expect(liste).toHaveCount(0);
  // Die Tests danach zählen die Konten: das leere Konto wieder entfernen
  await sql.begin(async (tx) => {
    await tx`select set_config('haben.actor', 'e2e', true)`;
    await tx`delete from bank_accounts where iban = 'DE02120300000000202051'`;
  });
});

test("Schnellsuche: „Alle anzeigen“ bei Bankumsätzen öffnet die Umsätze aller Konten (#617)", async () => {
  await go("/");
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Befehlspalette" });
  await dialog.getByRole("combobox").fill("Kunde der Zweitfirma");
  await expect(dialog.getByRole("group", { name: "Bankumsätze" }).getByRole("option", { name: /Kunde der Zweitfirma/ })).toBeVisible();
  await dialog.getByRole("link", { name: "Alle anzeigen: Bankumsätze" }).click();
  await page.waitForURL(/\/bank\?.*konto=alle/);
  await warteAufSeite(page);

  const reiter = page.getByRole("navigation", { name: "Konten" }).getByRole("link", { name: /Alle Konten/ });
  await expect(reiter).toHaveAttribute("aria-current", "page");
  await expect(page.getByLabel("Umsätze durchsuchen")).toHaveValue("Kunde der Zweitfirma");
  const zeilen = page.getByRole("region", { name: "Umsätze" }).getByRole("link", { name: /Kunde der Zweitfirma/ });
  await expect(zeilen.first()).toBeVisible();
  // Ohne Suchbegriff stehen die Umsätze beider Konten in einer Liste
  await page.getByLabel("Umsätze durchsuchen").fill("");
  await page.waitForURL((url) => !url.searchParams.has("suche"));
  const umsaetze = page.getByRole("region", { name: "Umsätze" });
  await expect(umsaetze.getByText(/Rechnung 2026-17/).first()).toBeVisible();
  await expect(umsaetze.getByText(/Gewerbesteuer/).first()).toBeVisible();
});

test("ELSTER-Zertifikat entfernen fragt nach", async () => {
  await go("/einstellungen?bereich=elster");
  const zertifikat = page.getByRole("form", { name: "ELSTER-Zertifikat" });
  await zertifikat
    .getByLabel("Zertifikatsdatei")
    .setInputFiles({ name: "test.pfx", mimeType: "application/x-pkcs12", buffer: Buffer.from("kein echtes Zertifikat") });
  await zertifikat.getByRole("button", { name: "Hochladen" }).click();
  const entfernen = zertifikat.getByRole("button", { name: "Entfernen" });
  await expect(entfernen).toBeVisible();

  await entfernen.click();
  await expect(rueckfrage("Zertifikat test.pfx entfernen?")).toContainText(".pfx-Datei");
  await abbrechen("Zertifikat test.pfx entfernen?");
  await expect(entfernen).toBeVisible();

  await entfernen.click();
  await bestaetigen(page, "Zertifikat entfernen");
  await expect(page.getByText("Zertifikat entfernt.")).toBeVisible();
  await expect(entfernen).toHaveCount(0);
});

test("MCP-Token widerrufen fragt nach", async () => {
  await go("/einstellungen?bereich=ki");
  await page.getByRole("checkbox", { name: "Zugang für KI-Assistenten und API einschalten" }).click();
  const tokens = page.getByRole("region", { name: "API-Tokens" });
  await tokens.getByLabel("Name", { exact: true }).fill("Claude am Laptop");
  await tokens.getByRole("button", { name: "Token anlegen" }).click();
  const widerrufen = tokens.getByRole("button", { name: "Widerrufen" });
  await expect(widerrufen).toBeVisible();

  await widerrufen.click();
  await expect(rueckfrage("Token „Claude am Laptop“ widerrufen?")).toContainText("neues Token");
  await abbrechen("Token „Claude am Laptop“ widerrufen?");
  await expect(tokens.getByText("Aktiv", { exact: true })).toBeVisible();

  await widerrufen.click();
  await bestaetigen(page, "Widerrufen");
  await expect(tokens.getByText("Widerrufen", { exact: true })).toBeVisible();
  await expect(widerrufen).toHaveCount(0);
});

test("Passkey entfernen fragt nach", async () => {
  const [konto] = await sql<{ id: string }[]>`select id from "user" limit 1`;
  await sql`insert into passkey (id, name, public_key, user_id, credential_id, counter, device_type, backed_up, created_at)
    values ('e2e-passkey', 'Laptop', 'kein-schluessel', ${konto!.id}, 'e2e-credential', 0, 'singleDevice', false, now())`;
  await go("/einstellungen?bereich=sicherheit");
  const karte = page.getByRole("region", { name: "Passkeys" });
  const entfernen = karte.getByRole("button", { name: "Entfernen" });
  await expect(entfernen).toBeVisible();

  await entfernen.click();
  await expect(rueckfrage("Passkey „Laptop“ entfernen?")).toContainText("Passwort");
  await abbrechen("Passkey „Laptop“ entfernen?");
  await expect(karte.getByText("Laptop")).toBeVisible();

  await entfernen.click();
  await bestaetigen(page, "Entfernen");
  await expect(page.getByText("Passkey entfernt.")).toBeVisible();
  await expect(karte.getByText("Laptop")).toHaveCount(0);
});

/** Fokus auf das letzte Bedienelement vor der Knopfzeile der Karte: von dort führt Tab auf den ersten Knopf der Zeile */
async function fokusVorKnopfzeile(karte: Locator) {
  await karte.evaluate((form) => {
    const zeile = form.querySelector(".actions:has(> .btn-primary)")!;
    const vorher = [...form.querySelectorAll<HTMLElement>("input, select, textarea, button, summary, a[href]")].filter(
      (el) => el.checkVisibility() && zeile.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING,
    );
    vorher.at(-1)!.focus();
  });
}

/** Tab aus dem letzten Feld, dann Enter: Das darf einen gespeicherten Zugang nicht ohne Rückfrage löschen (#394, #404) */
async function tabUndEnterBehaeltZugang(karte: Locator, knopfNurMitZugang: string) {
  await fokusVorKnopfzeile(karte);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  // Die Meldung steht erst da, wenn der Server fertig ist; ein neuer Seitenaufruf zeigt dann, was wirklich gespeichert ist
  await expect(karte.getByRole("status").or(page.getByRole("dialog"))).toBeVisible();
  await page.keyboard.press("Escape");
  await go("/einstellungen?bereich=email");
  await expect(karte.getByRole("button", { name: knopfNurMitZugang })).toBeVisible();
}

test("Belege per E-Mail: Tab aus dem letzten Feld und Enter entfernt das Postfach nicht (#394)", async () => {
  await go("/einstellungen?bereich=email");
  const karte = page.getByRole("form", { name: "Belege per E-Mail" });
  await karte.getByLabel("IMAP-Server").fill("127.0.0.1");
  await karte.getByLabel("Benutzername", { exact: true }).fill("max");
  await karte.getByLabel("Passwort", { exact: true }).fill("geheim");
  await karte.getByRole("button", { name: "Speichern" }).click();
  await expect(karte.getByRole("status")).toHaveText("Postfach gespeichert.");
  await go("/einstellungen?bereich=email");
  await tabUndEnterBehaeltZugang(page.getByRole("form", { name: "Belege per E-Mail" }), "Jetzt abrufen");
});

test("Belege per E-Mail: Umstellen auf „Löschen“ fragt vor dem Speichern nach (#1419)", async () => {
  await go("/einstellungen?bereich=email");
  const karte = page.getByRole("form", { name: "Belege per E-Mail" });
  await karte.getByLabel("IMAP-Server").fill("127.0.0.1");
  await karte.getByLabel("Benutzername", { exact: true }).fill("max");
  await karte.getByLabel("Passwort", { exact: true }).fill("geheim");
  await karte.getByLabel("Mail im Postfach").selectOption("delete");
  await karte.getByRole("button", { name: "Speichern" }).click();
  await expect(rueckfrage("Abgerufene Mails löschen?")).toContainText("Mailtext und Original sind danach weg");
  await abbrechen("Abgerufene Mails löschen?");
  await expect(karte.getByRole("status")).toHaveCount(0);
  await karte.getByRole("button", { name: "Speichern" }).click();
  await bestaetigen(page, "Löschen aktivieren");
  await expect(karte.getByRole("status")).toHaveText("Postfach gespeichert.");
  await go("/einstellungen?bereich=email");
  await expect(karte.getByLabel("Mail im Postfach")).toHaveValue("delete");
  // Schon auf „Löschen“ gestellt: weiteres Speichern fragt nicht erneut
  await karte.getByLabel("Passwort", { exact: true }).fill("geheim");
  await karte.getByRole("button", { name: "Speichern" }).click();
  await expect(karte.getByRole("status")).toHaveText("Postfach gespeichert.");
});

test("E-Mail-Versand: Tab aus dem letzten Feld und Enter entfernt den Zugang nicht (#394)", async () => {
  await go("/einstellungen?bereich=email");
  const karte = page.getByRole("form", { name: "E-Mail-Versand" });
  await karte.getByLabel("SMTP-Server", { exact: true }).fill("127.0.0.1");
  await karte.getByLabel("Port", { exact: true }).fill("1");
  await karte.getByLabel("Benutzername", { exact: true }).fill("max");
  await karte.getByLabel("Passwort", { exact: true }).fill("geheim");
  await karte.getByLabel("Absender", { exact: true }).fill("rechnung@nordlicht.example");
  await karte.getByLabel("Erinnerungen an", { exact: true }).fill("max@nordlicht.example");
  await karte.getByRole("button", { name: "Speichern" }).click();
  await expect(karte.getByRole("status")).toHaveText("E-Mail-Zugang gespeichert.");
  await go("/einstellungen?bereich=email");
  await tabUndEnterBehaeltZugang(page.getByRole("form", { name: "E-Mail-Versand" }), "Test-Mail senden");
});

test("Postfach und E-Mail-Zugang entfernen fragen nach (#394, #404)", async () => {
  await go("/einstellungen?bereich=email");
  for (const [form, knopf, titel, meldung] of [
    ["Belege per E-Mail", "Jetzt abrufen", "Postfach entfernen?", "Postfach entfernt."],
    ["E-Mail-Versand", "Test-Mail senden", "E-Mail-Zugang entfernen?", "E-Mail-Zugang entfernt."],
  ] as const) {
    const karte = page.getByRole("form", { name: form });
    const entfernen = karte.getByRole("button", { name: "Entfernen", exact: true });
    await entfernen.click();
    await abbrechen(titel);
    await expect(karte.getByRole("button", { name: knopf })).toBeVisible();
    await entfernen.click();
    await bestaetigen(page, "Entfernen");
    await expect(karte.getByRole("status")).toHaveText(meldung);
    await expect(karte.getByRole("button", { name: knopf })).toHaveCount(0);
  }
});

test("Logo und Briefpapier entfernen fragen nach", async () => {
  await go("/einstellungen?bereich=gestaltung");
  const logo = page.getByRole("region", { name: "Logo und Blatt" });
  await logo.getByLabel("Logodatei").setInputFiles("public/icon-192.png");
  const bild = logo.getByRole("img", { name: "Aktuelles Logo" });
  await expect(bild).toBeVisible();
  const entfernen = logo.getByRole("button", { name: "Entfernen" });

  await entfernen.click();
  await expect(rueckfrage("Logo entfernen?")).toContainText("festgeschriebene Belege behalten");
  await abbrechen("Logo entfernen?");
  await page.reload();
  await expect(bild).toBeVisible();

  await entfernen.click();
  await bestaetigen(page, "Entfernen");
  await expect(logo.getByText("Logo entfernt.")).toBeVisible();
  await expect(logo.getByText("Noch kein Logo.")).toBeVisible();

  const briefpapier = page.getByRole("region", { name: "Briefpapier" });
  await briefpapier.getByLabel("Datei für das Briefpapier").setInputFiles("public/icon-192.png");
  await expect(briefpapier.getByRole("img", { name: "Aktuelles Briefpapier" })).toBeVisible();
  await briefpapier.getByRole("button", { name: "Entfernen" }).click();
  await expect(rueckfrage("Briefpapier entfernen?")).toContainText("Fußzeile");
  await abbrechen("Briefpapier entfernen?");
  await expect(briefpapier.getByRole("img", { name: "Aktuelles Briefpapier" })).toBeVisible();
  await briefpapier.getByRole("button", { name: "Entfernen" }).click();
  await bestaetigen(page, "Entfernen");
  await expect(briefpapier.getByText("Noch kein Briefpapier.")).toBeVisible();
});

test("Lohn: Entwurf löschen fragt mit Person und Beträgen nach", async () => {
  const [jahr, monat] = currentDay().split("-").map(Number) as [number, number];
  const mm = String(monat).padStart(2, "0");
  const monatsname = new Date(jahr, monat - 1, 1).toLocaleString("de-DE", { month: "long" });
  await go("/lohn/mitarbeiter/neu");
  const form = page.getByRole("form", { name: "Stammdaten des Mitarbeiters" });
  await form.getByLabel("Vorname").fill("Erika");
  await form.getByLabel("Nachname").fill("Gesellschafter");
  await form.getByLabel("Straße und Hausnummer").fill("Lindenweg 1");
  await form.getByLabel("PLZ").fill("28195");
  await form.getByLabel("Ort", { exact: true }).fill("Bremen");
  await form.getByLabel("Geburtsdatum").fill("1980-04-12");
  await form.getByLabel("IBAN für die Auszahlung").fill("DE89 3704 0044 0532 0130 00");
  await form.getByLabel("Monatsgehalt brutto in Euro").fill("6.000,00");
  await form.getByLabel("Eintritt", { exact: true }).fill("2024-01-01");
  await form.getByLabel("Statusfeststellung (§ 7a SGB IV)").selectOption("versicherungsfrei");
  await form.getByLabel("Steuer-ID").fill("86095742719");
  await form.getByRole("button", { name: "Mitarbeiter anlegen" }).click();
  await page.waitForURL(/\/lohn$/);

  await go(`/lohn?jahr=${jahr}&monat=${monat}`);
  const abrechnen = page.getByRole("form", { name: `${monatsname} ${jahr} abrechnen` });
  await abrechnen.getByLabel("Zahltag").fill(`${jahr}-${mm}-28`);
  await abrechnen.getByRole("button", { name: "Monat abrechnen" }).click();
  await expect(page.getByText("Ein Entwurf angelegt.")).toBeVisible();
  const erika = page.getByRole("region", { name: "Erika Gesellschafter" });
  const loeschen = erika.getByRole("button", { name: "Entwurf löschen" });
  const titel = `Entwurf mit Zahltag 28.${mm}.${jahr} löschen?`;

  await loeschen.click();
  await faktenZeigen(page, "Person", "Brutto", "Auszahlung");
  await expect(rueckfrage(titel)).toContainText("Erika Gesellschafter");
  await expect(rueckfrage(titel)).toContainText("nichts gebucht");
  await abbrechen(titel);
  await page.reload();
  await expect(loeschen).toBeVisible();

  await loeschen.click();
  await bestaetigen(page, "Entwurf löschen");
  await expect(loeschen).toHaveCount(0);
  await expect(erika.getByRole("region", { name: /Abrechnung/ })).toHaveCount(0);
});

test("Umzug: laufenden Abruf abbrechen und Verbindung entfernen fragen nach", async () => {
  await sql`insert into lexoffice_connection (ciphertext, organization_name) values (${Buffer.from([0])}, 'Testfirma')`;
  const [lauf] = await sql<{ id: string }[]>`insert into lexoffice_imports (source, status, progress)
    values ('lexoffice', 'laeuft', '{"phase":"belege","contacts":0,"contactsLinked":0,"listed":10,"imported":3,"skipped":0,"files":0,"failed":[]}'::jsonb)
    returning id`;
  await go("/einstellungen?bereich=import");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Kontakte, Rechnungen und Belege abrufen");

  const abbruch = page.getByRole("button", { name: "Abbrechen", exact: true });
  await abbruch.click();
  await expect(rueckfrage("Abruf abbrechen?")).toContainText("neu starten");
  await expect(rueckfrage("Abruf abbrechen?")).toContainText("übersprungen");
  let abgebrochen = false;
  page.on("request", (anfrage) => {
    if (anfrage.method() === "POST" && anfrage.url().includes("_serverFn") && anfrage.postData()?.includes(lauf!.id)) abgebrochen = true;
  });
  await abbrechen("Abruf abbrechen?");
  expect(abgebrochen).toBe(false);

  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  const anfrage = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("_serverFn") && (r.postData() ?? "").includes(lauf!.id));
  await bestaetigen(page, "Abruf abbrechen");
  await anfrage;
  await sql`update lexoffice_imports set status = 'abgebrochen', finished_at = now() where id = ${lauf!.id}`;

  await go("/einstellungen?bereich=import");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Verbindung zu Lexware Office");
  const entfernen = page.getByRole("button", { name: "Schlüssel entfernen" });
  await entfernen.click();
  await expect(rueckfrage("API-Schlüssel entfernen?")).toContainText("bleiben erhalten");
  await abbrechen("API-Schlüssel entfernen?");
  await expect(entfernen).toBeVisible();

  await entfernen.click();
  await rueckfrage("API-Schlüssel entfernen?").getByRole("button", { name: "Schlüssel entfernen", exact: true }).click();
  await expect(page.getByLabel("API-Schlüssel", { exact: true })).toBeVisible();
  await expect(entfernen).toHaveCount(0);
});

test("Umzug: Die Frage eines inzwischen beendeten Abrufs kommt beim nächsten Abruf nicht von selbst wieder", async () => {
  await sql`insert into lexoffice_connection (ciphertext, organization_name) values (${Buffer.from([0])}, 'Testfirma')`;
  const fortschritt = '{"phase":"belege","contacts":0,"contactsLinked":0,"listed":10,"imported":3,"skipped":0,"files":0,"failed":[]}';
  const [lauf] = await sql<{ id: string }[]>`insert into lexoffice_imports (source, status, progress)
    values ('lexoffice', 'laeuft', ${fortschritt}::jsonb) returning id`;
  await go("/einstellungen?bereich=import");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Kontakte, Rechnungen und Belege abrufen");

  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(rueckfrage("Abruf abbrechen?")).toBeVisible();

  // Der Lauf endet, während die Frage offen steht: Die Frage verschwindet, ohne dass jemand sie beantwortet hat
  const statusAntwort = page.waitForResponse((r) => r.url().includes("_serverFn") && r.request().method() === "GET", { timeout: 10_000 });
  await sql`update lexoffice_imports set status = 'fertig', finished_at = now() where id = ${lauf!.id}`;
  const antwort = await statusAntwort;
  await expect(rueckfrage("Abruf abbrechen?")).toHaveCount(0, { timeout: 10_000 });

  // Später ein neuer Abruf. Der Start-Aufruf bräuchte einen echten Schlüssel; hier legt er nur den Lauf an wie der Server
  const serverFn = (url: URL) => url.pathname.includes("_serverFn");
  await page.route(serverFn, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await sql`insert into lexoffice_imports (source, status, progress) values ('lexoffice', 'laeuft', ${fortschritt}::jsonb)`;
    return route.continue({ url: antwort.url(), method: "GET" });
  });
  await page.getByRole("button", { name: "Erneut abrufen" }).click();
  await expect(page.getByText("Läuft: Belege und Dateien")).toBeVisible({ timeout: 10_000 });

  await expect(rueckfrage("Abruf abbrechen?")).toHaveCount(0);
  // Die Route nur für diesen Test aufheben: sonst fängt sie die Server-Aufrufe der nachfolgenden Tests ab
  await page.unroute(serverFn);
});

test("Bank: ein zweites Konto für denselben Marktplatz fragt vorher nach (#1779)", async () => {
  await go("/bank");
  const konten = page.getByRole("navigation", { name: "Konten" }).getByRole("link");
  const zweites = konten.filter({ hasText: "Amazon DE 2" });

  await zahlungsdienstleisterKonto(page, { anbieter: "Amazon", name: "Amazon DE", marktplatz: "Amazon.de" });

  // Zweites Konto für denselben Marktplatz: erst fragen; Abbrechen legt nichts an
  const konto = await zahlungsdienstleisterKontoSchritt(page, "Amazon");
  await konto.getByLabel("Konto in Haben").selectOption("");
  await konto.getByLabel("Marktplatz").selectOption("Amazon.de");
  await konto.getByLabel("Name", { exact: true }).fill("Amazon DE 2");
  await konto.getByRole("button", { name: "Weiter" }).click();
  const titel = "Noch ein Konto für Amazon.de anlegen?";
  await expect(rueckfrage(titel)).toContainText("gibt es schon ein Konto");
  await abbrechen(titel);
  await expect(konto).toBeVisible();

  // Erneut abschicken, jetzt bestätigen: das zweite Konto entsteht mit dem nächsten Schritt
  await konto.getByRole("button", { name: "Weiter" }).click();
  await expect(rueckfrage(titel)).toBeVisible();
  await bestaetigen(page, "Konto trotzdem anlegen");
  await page.getByRole("button", { name: "Nur Konto anlegen, Datei später" }).click();
  await page.getByRole("link", { name: "Zum Konto" }).click();
  await expect(zweites).toHaveCount(1);
});

test("Bank: Konten als Kacheln in einer Zeile, im schmalen Fenster seitlich rollbar (#1951)", async () => {
  await go("/bank?konto=alle");
  const leiste = page.getByRole("navigation", { name: "Konten" });
  const kacheln = leiste.getByRole("link");
  const alle = leiste.getByRole("link", { name: /^Alle Konten/ });
  await expect(alle).toHaveAttribute("aria-current", "page");
  // Jedes Konto hat einen Saldo, also steht dort die Summe; keines braucht etwas, also kein Status
  await expect(alle).toContainText("40.000,00 €");
  await expect(alle).not.toContainText("Prüfen");
  // Banken vor Zahlungsdienstleistern; leise die Zeit des letzten Imports
  await expect(kacheln).toHaveCount(5);
  await expect(kacheln.nth(1)).toContainText(/aktualisiert \d\d:\d\d/);
  await expect(kacheln.nth(2)).not.toContainText("Amazon");
  await expect(kacheln.nth(3)).toContainText("Amazon");
  const amazon2 = kacheln.filter({ hasText: "Amazon DE 2" });
  await expect(amazon2).toHaveText("Amazon DE 20,00 €");
  // Die erste Kachel steht bündig mit dem Titel der Seite
  const [titel, erste] = await Promise.all([page.locator(".page-head h1").boundingBox(), alle.boundingBox()]);
  expect(Math.abs((erste?.x ?? 0) - (titel?.x ?? 0))).toBeLessThanOrEqual(1);

  const groesse = page.viewportSize()!;
  try {
    // Eine Kachel ist ein Link: sie wählt das Konto, „Alle Konten“ ist dann nicht mehr gewählt. Auch solange die Daten des
    // neuen Kontos noch laden, ist genau eine gewählt (die Adresse ist schon weiter, die Daten noch nicht)
    await page.route("**/_serverFn/**", async (route) => {
      await new Promise((r) => setTimeout(r, 1_500));
      await route.continue();
    });
    await amazon2.click();
    await page.waitForURL((u) => u.searchParams.get("konto") !== "alle");
    expect(await leiste.locator('[aria-current="page"]').count()).toBe(1);
    // Erst weiter, wenn die zurückgehaltenen Anfragen durch sind; sonst liefe ihr continue() in den nächsten Test
    await page.unrouteAll({ behavior: "wait" });
    await expect(amazon2).toHaveAttribute("aria-current", "page");
    await expect(alle).not.toHaveAttribute("aria-current", "page");
    // Woher der Stand kommt, steht zum gewählten Konto im Seitenkopf
    await expect(page.locator(".page-head")).toContainText("Noch kein Import");

    // Schmal: dieselben Kacheln in einer Zeile, die Leiste rollt statt der Seite, und die gewählte ist im Blick
    await page.setViewportSize({ width: 375, height: 812 });
    await go(page.url());
    await expect(kacheln).toHaveCount(5);
    await expect(amazon2).toBeInViewport({ ratio: 1 });
    const oben = await kacheln.evaluateAll((links) => links.map((a) => Math.round(a.getBoundingClientRect().top)));
    expect(new Set(oben).size).toBe(1);
    expect(await leiste.evaluate((nav) => nav.scrollWidth > nav.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  } finally {
    await page.setViewportSize(groesse);
  }
});

test("Bank: Beim Laden mit einem Konto, dessen Kachel ganz zu sehen ist, rollt die Leiste sie nicht aus dem Blick (Review #1951)", async () => {
  // Viele Konten, damit die Leiste weit rollen kann; ihre Namen sortieren hinter die bisherigen
  await sql.begin(async (tx) => {
    await tx`select set_config('haben.actor', 'e2e', true)`;
    for (let i = 1; i <= 14; i++) {
      const nummer = String(i).padStart(2, "0");
      await tx`insert into bank_accounts (name, iban) values (${`Zusatzkonto ${nummer}`}, ${`DE990000000000000000${nummer}`})`;
    }
  });
  await go("/bank?konto=alle");
  const leiste = page.getByRole("navigation", { name: "Konten" });
  // Die letzte Kachel, die ohne Rollen ganz in der Leiste steht
  const href = await leiste.evaluate((nav) => {
    const rahmen = nav.getBoundingClientRect();
    const ganz = [...nav.querySelectorAll("a")].filter((a) => {
      const r = a.getBoundingClientRect();
      return r.left >= rahmen.left && r.right <= rahmen.right;
    });
    return ganz.at(-1)?.getAttribute("href") ?? null;
  });
  expect(href).not.toBeNull();
  await go(href!);
  const gewaehlt = leiste.locator("[aria-current='page']");
  await expect(gewaehlt).toHaveAttribute("href", href!);
  await expect(gewaehlt).toBeInViewport({ ratio: 1 });
});

test("Navigation: die Verbindungen stehen unter Einstellungen › Bank, alte Links führen dorthin (#2910)", async () => {
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  const bank = nav.getByRole("link", { name: "Bank", exact: true });
  await expect(nav.getByRole("link", { name: "Verbindungen", exact: true })).toHaveCount(0);
  await go("/bank/verbindungen");
  await expect(page).toHaveURL(/\/einstellungen\?bereich=bank$/);
  await expect(page.getByRole("heading", { name: "Verbindungen", exact: true })).toBeVisible();
  // Die geführte Einrichtung zählt zur Bank
  await go("/bank/verbinden/stripe");
  await expect(bank).toHaveAttribute("aria-current", "page");
});

test("Abgeschlossenes Jahr mit gebuchter Steuerrückstellung: Angaben gesperrt, ohne Knopf, ein Satz nennt den Grund (#2119)", async () => {
  // Zuletzt, weil danach nichts mehr ins Vorjahr gebucht werden kann; die Rückstellung kommt aus dem Test oben
  await go(`/abschluss/${VORJAHR}`);
  await page.getByRole("button", { name: `${VORJAHR} abschließen` }).click();
  await page
    .getByRole("dialog")
    .getByRole("checkbox", { name: /nicht mehr änderbar/ })
    .check();
  await bestaetigen(page, `${VORJAHR} abschließen`);
  await expect(page.getByText(`Das Jahr ${VORJAHR} ist abgeschlossen.`)).toBeVisible();

  const steuern = page.getByRole("form", { name: "Angaben zur Körperschaft- und Gewerbesteuer" });
  const grund = `${VORJAHR} ist abgeschlossen und eine Steuerrückstellung für das Jahr gebucht; die Angaben lassen sich nicht mehr ändern.`;
  await expect(steuern.getByText(grund)).toBeVisible();
  await expect(steuern.getByRole("button", { name: "Angaben speichern" })).toHaveCount(0);
  await expect(steuern.getByRole("group")).toHaveAccessibleDescription(grund);
  await expect(steuern.getByLabel("Hebesatz der Gemeinde (%)")).toBeDisabled();
  await expect(steuern.getByLabel(/^Verlustvortrag Körperschaftsteuer/)).toBeDisabled();
});
