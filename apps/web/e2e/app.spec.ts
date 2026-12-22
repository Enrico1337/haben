import { vorschauBilderMerken, vorschauSvg } from "./vorschau-svg.ts";
import { waehleKategorie } from "./kategorie.ts";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type Route, test } from "@playwright/test";
import { erwarteErklaerung } from "./bank-panel.ts";
import { readFileSync } from "node:fs";
import { testClient } from "../src/server/test-db-client.ts";
import { currentDay, day, YEAR } from "./daten.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import {
  bestaetigen,
  faktenZeigen,
  CUSTOMERS,
  dkb,
  durchlaufSeite,
  editorMenue,
  einrichten,
  INVOICES,
  kontaktAnlegen,
  kontoVerbinden,
  kundeWaehlen,
  rechnungFestschreiben,
  lieferantWaehlen,
} from "./einrichtung.ts";
import { receiptJpeg } from "./belegbild.ts";
import { nettoEintragen } from "./beleg-positionen.ts";
import { pickOptionByKeyboard } from "./pick-option.ts";
import { bezeichnungFeld } from "./positionen.ts";
import { gehe, mitServerAufrufen, warteAufSeite } from "./warten.ts";
import { abzugSichern } from "./abzug.ts";

/**
 * Ein Durchlauf wie im echten Betrieb, in einer leeren Datenbank und mit eigenem Server (Durchlauf „ablauf“): Konto
 * einrichten, Kunden anlegen, Rechnungen schreiben, einen Beleg buchen, den Kontoauszug importieren und zuordnen. Danach
 * müssen Buchungen und Konten stimmen. Dieselben Daten legt e2e/grundbestand für das Projekt „mit-daten“ über die
 * Server-Module an; ändert sich hier oder in einem Abschnitt, was „mit-daten“ vorfindet, dort mitziehen. Was diese Daten nicht braucht, spielen
 * rechnungen.spec.ts und belege-steuern.spec.ts mit eigenem Server daneben durch. Was danach kommt, beginnt mit dem Abzug
 * am Ende und läuft in den Abschnitten ablauf-*.spec.ts parallel.
 */

const DURCHLAUF = "ablauf";

test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
  await vorschauBilderMerken(page);
});

test.afterAll(async () => {
  await page.context().close();
});

const go = (path: string) => gehe(page, path);

test("Einrichtung: Konto, Firmendaten und Rechnungsnummer", async () => {
  await einrichten(page);
  const firma = page.getByRole("form", { name: "Firmendaten" });

  // Kontoinhaber bleibt gespeichert und lässt sich wieder leeren (dann gilt der Firmenname)
  await firma.getByLabel("Kontoinhaber").fill("Max Mustermann");
  // Die Meldung steht noch vom ersten Speichern da; erst wenn die Anfrage durch ist, neu laden
  await mitServerAufrufen(page, () => firma.getByRole("button", { name: "Speichern" }).click());
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();
  await page.reload();
  await expect(firma.getByLabel("Kontoinhaber")).toHaveValue("Max Mustermann");
  await firma.getByLabel("Kontoinhaber").fill("");
  await mitServerAufrufen(page, () => firma.getByRole("button", { name: "Speichern" }).click());
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();

  // Rechtsform (#213): Eine GmbH hat keine EÜR, keine Privatanteile und keine Pauschalen; vor der ersten Buchung frei wählbar
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await expect(nav.getByRole("link", { name: "Pauschalen" })).toBeVisible();
  await firma.getByLabel("Rechtsform").selectOption("gmbh");
  await expect(firma.getByLabel("Einkunftsart", { exact: true })).toHaveCount(0);
  await expect(firma.getByLabel("Privatanteil Telefon in %")).toHaveCount(0);
  // Nur GmbH und UG wählen den Beginn des Wirtschaftsjahres (#2881); das Jahr der Bücher heißt dann „2025/26“
  await expect(firma.getByLabel("Beginn des Wirtschaftsjahres")).toHaveValue("1");
  await firma.getByLabel("Beginn des Wirtschaftsjahres").selectOption({ label: "Oktober (01.10. bis 30.09.)" });
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(nav.getByRole("link", { name: "Pauschalen" })).toHaveCount(0);
  await go("/konten");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/\d{4}\/\d{2}$/);
  await go("/kasse");
  await expect(page.getByRole("combobox", { name: "Art" })).toHaveText("Vom Gesellschafter");
  await go("/einstellungen");
  await firma.getByLabel("Rechtsform").selectOption("einzelunternehmen");
  await expect(firma.getByLabel("Einkunftsart", { exact: true })).toBeVisible();
  // Zurück im Einzelunternehmen: kein Wirtschaftsjahr zu wählen, gespeichert wird wieder das Kalenderjahr
  await expect(firma.getByLabel("Beginn des Wirtschaftsjahres")).toHaveCount(0);
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(nav.getByRole("link", { name: "Pauschalen" })).toBeVisible();
  await go("/konten");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/\d{4}$/);

  await go("/einstellungen?bereich=gestaltung");
  const logo = page.getByRole("region", { name: "Logo und Blatt" });
  await logo.getByLabel("Logodatei").setInputFiles("public/icon-192.png");
  await expect(logo.getByRole("status")).toContainText("Logo gespeichert.");
  await expect(logo.getByRole("img", { name: "Aktuelles Logo" })).toBeVisible();

  await go("/einstellungen?bereich=rechnungen");
  const format = page.getByRole("form", { name: "Nummernformat" });
  const rechnungen = format.getByRole("group", { name: "Rechnungen" });
  await rechnungen.getByLabel("Format").fill("RE-{NNN}");
  await expect(format.getByText(/braucht das Jahr/)).toBeVisible();
  await expect(format.getByRole("button", { name: "Format speichern" })).toBeDisabled();
  // Läuft der Zähler weiter, ist das Jahr frei; das Beispiel zeigt den Jahreswechsel (#328)
  await rechnungen.getByLabel("Zähler", { exact: true }).selectOption({ label: "läuft weiter" });
  await expect(format).toContainText("Beispiel: RE-412, RE-413");
  await rechnungen.getByLabel("Zähler", { exact: true }).selectOption({ label: "beginnt jedes Jahr neu" });
  await rechnungen.getByLabel("Format").fill("RE-{JJJJ}-{MM}-{NNNN}");
  await expect(format).toContainText(/Beispiel: RE-\d{4}-\d{2}-0001, RE-\d{4}-\d{2}-0002/);
  await format.getByRole("button", { name: "Format speichern" }).click();
  await expect(format.getByRole("status")).toContainText("Nummernformat gespeichert.");
  await expect(page.getByRole("form", { name: /^Rechnungsnummern/ })).toContainText(/Nächste Nummer: RE-\d{4}-\d{2}-0001/);
  await expect(page.getByRole("form", { name: /^Angebotsnummern/ })).toContainText(/Nächste Nummer: AN-\d{4}-001/);
  // Die folgenden Tests rechnen mit den Nummern ab Werk
  await format.getByRole("button", { name: "Auf Standard zurücksetzen" }).click();
  await expect(rechnungen.getByLabel("Format")).toHaveValue("{JJJJ}-{NNN}");
  await expect(rechnungen.getByLabel("Zähler", { exact: true })).toHaveValue("jaehrlich");

  await go("/einstellungen?bereich=gestaltung");
  const akzent = page.getByRole("form", { name: "Akzentfarbe" });
  await akzent.getByLabel("Hex-Wert").fill("#F5D90A");
  await expect(akzent.getByRole("status")).toContainText("schwer zu lesen");
  await akzent.getByLabel("Hex-Wert").fill("#1d4ed8");
  await akzent.getByRole("button", { name: "Übernehmen" }).click();
  await expect(akzent.getByRole("status")).toContainText("Akzentfarbe gespeichert.");
  await expect(akzent.getByLabel("Hex-Wert")).toHaveValue("#1D4ED8");
  // Das Zeichen in der Navigation hängt nicht an der Beleggestaltung (#504): das „H“ bleibt in der Farbe des Themes
  const marke = nav.locator(".brand-mark");
  await expect(marke).toHaveCSS("background-color", "rgb(63, 162, 132)");
  // Das „H“ des Themes hebt sich ohnehin ab und hat keine Innenkante
  await expect(marke).toHaveCSS("box-shadow", "none");
  // Die Vorschau im Editor übernimmt Akzentfarbe und Grautöne (#222): Text #191F27 statt des grünlichen #16211C
  await go("/rechnungen/neu");
  const vorschau = page.getByLabel("Vorschau der Rechnung");
  const blatt = () => vorschauSvg(vorschau.locator(".sheet-page img").first());
  await expect.poll(blatt).toContain('fill="#191f27"');
  await go("/einstellungen?bereich=gestaltung");
  await akzent.getByRole("button", { name: "Auf Standard zurücksetzen" }).click();
  await expect(akzent.getByLabel("Hex-Wert")).toHaveValue("#1F6F5C");

  // Eigenes Zeichen der Firma (#504): „H“ in eigener Farbe, Schrift nach dem höheren Kontrast
  await go("/einstellungen");
  const zeichen = page.getByRole("form", { name: "Zeichen in der Navigation" });
  const zeichenSpeichern = async () => {
    await zeichen.getByRole("button", { name: "Übernehmen" }).click();
    await expect(zeichen.getByRole("status")).toContainText("Zeichen gespeichert.");
  };
  await zeichen.getByLabel("„H“ in eigener Farbe").check();
  await zeichen.getByLabel("Hex-Wert").fill("#b5462f");
  await zeichenSpeichern();
  await expect(marke).toHaveCSS("background-color", "rgb(181, 70, 47)");
  await expect(marke).toHaveCSS("color", "rgb(255, 255, 255)");
  // #B5462F hebt sich in allen Themes mit 3 : 1 ab: keine Kante. Eine dunkle Farbe bekommt eine helle Innenkante
  await expect(marke).toHaveCSS("box-shadow", "none");
  await zeichen.getByLabel("Hex-Wert").fill("#24323a");
  await zeichenSpeichern();
  await expect(marke).toHaveCSS("background-color", "rgb(36, 50, 58)");
  await expect(marke).toHaveCSS("box-shadow", /inset/);
  // Zurück zu #B5462F, das die folgenden Schritte als eigene Farbe erwarten
  await zeichen.getByLabel("Hex-Wert").fill("#b5462f");
  await zeichenSpeichern();
  await expect(marke).toHaveCSS("box-shadow", "none");
  // Das Logo der Belege nur auf ausdrückliche Wahl; statt des „H“ steht dann das Bild, auf Weiß
  await zeichen.getByLabel("Logo aus der Beleggestaltung").check();
  await zeichenSpeichern();
  const logoZeichen = nav.locator("img.brand-logo");
  await expect(logoZeichen).toBeVisible();
  await expect.poll(() => logoZeichen.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await expect(marke).toHaveCount(0);
  // Fest 40 × 40 wie das „H“, und das Bild kommt aus dem Cache: Die Adresse ändert sich mit dem Logo (?v=…)
  expect(await logoZeichen.boundingBox()).toMatchObject({ width: 40, height: 40 });
  const kennzeichen = await page.request.get((await logoZeichen.getAttribute("src"))!);
  expect(kennzeichen.status()).toBe(200);
  expect(kennzeichen.headers()["cache-control"]).toBe("private, max-age=31536000, immutable");
  // Das Bild hat kein alt: Der Name des Links bleibt „Haben“ und der Firmenname (#599), ohne Text aus dem Logo
  await expect(nav.getByRole("link", { name: "Haben Mustermann IT · Max Mustermann", exact: true })).toBeVisible();
  // Wechselt das Logo im Gestaltungs-Panel des Editors, zieht die Navigation sofort nach, ohne Neuladen und ohne
  // Seitenwechsel: ein neues Logo hat eine neue Adresse, ohne Logo gilt wieder die eigene Farbe
  const logoVorher = await logoZeichen.getAttribute("src");
  await go("/rechnungen/neu");
  const gestaltungKnopf = page.getByRole("button", { name: "Gestaltung" }).first();
  if (!(await gestaltungKnopf.isVisible())) await page.locator(".main > .page-head").getByRole("button", { name: "Vorschau", exact: true }).click();
  await gestaltungKnopf.click();
  const vorschauDialog = page.getByRole("dialog", { name: "Vorschau" });
  const gestaltung = vorschauDialog.getByRole("complementary", { name: "Gestaltung" });
  await gestaltung.getByLabel("Logodatei").setInputFiles("public/icon-512.png");
  await expect(gestaltung.getByRole("status")).toContainText("Logo gespeichert");
  await expect(logoZeichen).toHaveAttribute("src", /\/api\/kennzeichen\?v=/);
  await expect(logoZeichen).not.toHaveAttribute("src", logoVorher!);
  await gestaltung.getByRole("button", { name: "Entfernen" }).click();
  await page.getByRole("dialog", { name: "Logo entfernen?" }).getByRole("button", { name: "Entfernen" }).click();
  await expect(logoZeichen).toHaveCount(0);
  await expect(marke).toHaveCSS("background-color", "rgb(181, 70, 47)");
  // Das Logo aus der Einrichtung wieder herstellen; die Tests im Projekt „mit-daten“ rechnen damit
  await gestaltung.getByLabel("Logodatei").setInputFiles("public/icon-192.png");
  await expect(logoZeichen).toHaveAttribute("src", logoVorher!);
  await vorschauDialog.getByRole("button", { name: "Schließen" }).click();
  await go("/einstellungen");
  // Zurück zum „H“ des Themes; die eigene Farbe bleibt für später gespeichert, die übrigen Tests rechnen mit dem Standard
  await zeichen.getByLabel("„H“ in der Farbe des Themes").check();
  await zeichenSpeichern();
  await expect(marke).toHaveCSS("background-color", "rgb(63, 162, 132)");
  await expect(logoZeichen).toHaveCount(0);
});

test("Verbindungen: leer starten und nur den gewählten Dienst einrichten", async () => {
  await go("/bank");
  await expect(page.getByRole("button", { name: "Datei importieren", exact: true })).toHaveCount(0);
  await go("/einstellungen?bereich=bank");
  await expect(page.getByText("Noch keine Verbindungen.", { exact: false })).toBeVisible();
  await expect(page.getByRole("region", { name: "Banken", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Zahlungsdienstleister", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Stores und Marktplätze" })).toHaveCount(0);
  const sync = page.getByRole("button", { name: "Alle abrufen", exact: true });
  await expect(sync).toHaveText("");
  await expect(sync).toHaveAttribute("title", "Alle abrufen");

  await kontoVerbinden(page, "Zahlungsdienstleister hinzufügen");
  const anbieter = page.getByRole("dialog", { name: "Zahlungsdienstleister hinzufügen" }).getByRole("combobox", { name: "Anbieter" });
  await anbieter.click();
  for (const name of ["Google Play", "App Store", "Etsy Payments", "Amazon"]) {
    await expect(page.getByRole("option", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("option", { name: "Vivid Business", exact: true })).toHaveCount(0);
  await anbieter.fill("Etsy");
  await anbieter.press("Enter");
  await page.getByRole("radio", { name: "Unter Verbindungen", exact: true }).check();
  await page.getByRole("button", { name: "Weiter", exact: true }).click();
  await expect(page.getByRole("region", { name: "Etsy Payments", exact: true }).getByLabel("App-Schlüssel (keystring)")).toBeVisible();
  await expect(page.getByRole("region", { name: "Amazon-Abrechnungen" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Vivid Business" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Google Play und App Store" })).toHaveCount(0);
  // Eine Wahl ohne gespeicherten Zugang legt noch keine Verbindung an.
  await go("/einstellungen?bereich=bank");
  await expect(page.getByRole("region", { name: "Stores und Marktplätze" })).toHaveCount(0);
  await kontoVerbinden(page, "Bank hinzufügen");
  await expect(page.getByRole("dialog", { name: "Wie verbinden?" })).toBeVisible();
  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
});

test("Review 2908: Hover-Hilfe lässt sich ohne Fokuswechsel mit Escape schließen", async () => {
  await go("/einstellungen?bereich=bank");
  const sync = page.getByRole("button", { name: "Alle abrufen", exact: true });
  const hilfe = page.getByRole("button", { name: "Was ist der automatische Kontoabruf?" });
  await sync.focus();
  await hilfe.hover();
  await expect(hilfe).toHaveAttribute("aria-expanded", "true");
  await expect(sync).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(hilfe).toHaveAttribute("aria-expanded", "false");
  await expect(sync).toBeFocused();
});

test("Bank-Anfangsbestand im Einzelunternehmen", async () => {
  await go("/buchungen/neu");
  const form = page.getByRole("form", { name: "Manuelle Buchung" });
  await expect(form).toContainText("Der Bank-Anfangsbestand braucht keine Buchung.");
  await expect(form.getByRole("link", { name: "Bank", exact: true })).toHaveAttribute("href", "/bank");
});

test("Manuelle Buchung: bei 20 Zeilen steht die Grenze statt „Zeile hinzufügen“ (#2233)", async () => {
  await go("/buchungen/neu");
  const form = page.getByRole("form", { name: "Manuelle Buchung" });
  const zeile = form.getByRole("button", { name: "Zeile hinzufügen" });
  const grund = form.getByText("Höchstens 20 Zeilen je Buchung.");
  await expect(grund).toHaveCount(0);
  for (let n = 2; n < 20; n++) await zeile.click();
  await expect(form.getByRole("button", { name: /^Zeile \d+ entfernen$/ })).toHaveCount(20);
  await expect(zeile).toHaveCount(0);
  await expect(grund).toBeVisible();
  await form.getByRole("button", { name: "Zeile 20 entfernen" }).click();
  await expect(zeile).toBeVisible();
  await expect(grund).toHaveCount(0);
});

test("Kunden anlegen", async () => {
  for (const c of CUSTOMERS) await kontaktAnlegen(page, c);
  await go("/kontakte");
  for (const c of CUSTOMERS) await expect(page.getByText(c.name).first()).toBeVisible();
  // Die Suche filtert die Liste, ohne neu zu laden
  const liste = page.getByRole("region", { name: "Kontaktliste" });
  // Zeilen sind Links auf den Kontakt; die Spaltenköpfe sind seit #1112 ebenfalls Links, deshalb der Pfad
  const zeilen = liste.locator('a[href^="/kontakte/"]');
  await page.getByPlaceholder(/^Suchen:/).fill("hamburg");
  await expect(zeilen).toHaveCount(1);
  await expect(liste).toContainText("Nordwerk Software GmbH");
  // Auch nach der Telefonnummer (#322), die unter der E-Mail steht
  await page.getByPlaceholder(/^Suchen:/).fill("123456-0");
  await expect(zeilen).toHaveCount(1);
  await expect(liste).toContainText("+49 40 123456-0");
  await page.getByPlaceholder(/^Suchen:/).fill("gibt es nicht");
  await expect(liste).toContainText("Kein Kontakt passt");
});

test("Zähler je Kunde: Einstellung mit Pflichtformat, Karte am Kontakt (#1426)", async () => {
  await go("/einstellungen?bereich=rechnungen");
  const format = page.getByRole("form", { name: "Nummernformat" });
  const rechnungen = format.getByRole("group", { name: "Rechnungen" });
  await rechnungen.getByLabel("Eigener Zähler je Kunde").check();
  await expect(format.getByText(/braucht die Kundennummer/)).toBeVisible();
  await expect(format.getByRole("button", { name: "Format speichern" })).toBeDisabled();
  await rechnungen.getByLabel("Format").fill("RE-{JJJJ}-{KUNDENNR}-{NNN}");
  await format.getByRole("button", { name: "Format speichern" }).click();
  await expect(format.getByRole("status")).toContainText("Nummernformat gespeichert.");

  // Die Karte des Kundenkreises steht auf der Seite des Kontakts — nur mit Kundennummer und nur für die Art mit Schalter
  await go("/kontakte");
  await page.getByRole("link", { name: "Nordwerk Software GmbH" }).first().click();
  await expect(page.getByRole("form", { name: /Nummern dieses Kunden/ })).toHaveCount(0);
  await page.getByLabel("Kundennummer").fill("NW-1");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("form", { name: /^Rechnungsnummern dieses Kunden/ })).toBeVisible();
  await expect(page.getByRole("form", { name: /^Angebotsnummern dieses Kunden/ })).toHaveCount(0);

  // Zurück auf den Stand, mit dem die folgenden Tests rechnen
  await page.getByLabel("Kundennummer").fill("");
  await page.getByRole("button", { name: "Speichern" }).click();
  await go("/einstellungen?bereich=rechnungen");
  await format.getByRole("button", { name: "Auf Standard zurücksetzen" }).click();
  await expect(rechnungen.getByLabel("Format")).toHaveValue("{JJJJ}-{NNN}");
  await expect(rechnungen.getByLabel("Eigener Zähler je Kunde")).not.toBeChecked();
});

test("Auftragsbestätigungen und Lieferscheine: Format ohne Jahr, Zähler läuft weiter, nächste Nummer (#3610)", async () => {
  await go("/einstellungen?bereich=rechnungen");
  const format = page.getByRole("form", { name: "Nummernformat" });
  const bestaetigungen = format.getByRole("group", { name: "Auftragsbestätigungen" });
  const lieferscheine = format.getByRole("group", { name: "Lieferscheine" });
  // Kein Zähler je Kunde für diese beiden
  await expect(bestaetigungen.getByLabel("Eigener Zähler je Kunde")).toHaveCount(0);
  await bestaetigungen.getByLabel("Format").fill("AB{NNNN}");
  await expect(format.getByText(/braucht das Jahr/)).toBeVisible();
  await bestaetigungen.getByLabel("Zähler", { exact: true }).selectOption({ label: "läuft weiter" });
  await expect(bestaetigungen).toContainText("Beispiel: AB0412, AB0413");
  await lieferscheine.getByLabel("Format").fill("LS{NNNN}");
  await lieferscheine.getByLabel("Zähler", { exact: true }).selectOption({ label: "läuft weiter" });
  await format.getByRole("button", { name: "Format speichern" }).click();
  await expect(format.getByRole("status")).toContainText("Nummernformat gespeichert.");

  for (const [name, next, expected] of [
    [/^Nummern der Auftragsbestätigungen/, "647", "AB0647"],
    [/^Lieferscheinnummern/, "369", "LS0369"],
  ] as const) {
    const kreis = page.getByRole("form", { name });
    await expect(kreis.getByRole("heading")).toContainText("(Zähler läuft weiter)");
    await kreis.getByLabel("Nächste laufende Nummer").fill(next);
    await kreis.getByRole("button", { name: "Übernehmen" }).click();
    await expect(kreis.getByRole("status")).toContainText("Nummernkreis gespeichert.");
    await expect(kreis).toContainText(`Nächste Nummer: ${expected}`);
  }

  // Die folgenden Tests rechnen mit den Nummern ab Werk; die Jahreskreise hat der durchlaufende Zähler nicht berührt
  await format.getByRole("button", { name: "Auf Standard zurücksetzen" }).click();
  await expect(bestaetigungen.getByLabel("Format")).toHaveValue("AB-{JJJJ}-{NNN}");
  await expect(page.getByRole("form", { name: /^Nummern der Auftragsbestätigungen/ })).toContainText(/Nächste Nummer: AB-\d{4}-\d{3}/);
});

test("Lastschriftmandat am Kunden: Gläubiger-ID, Mandat mit PDF anlegen und widerrufen (#445)", async ({ browser }) => {
  await go("/einstellungen");
  const firma = page.getByRole("form", { name: "Firmendaten" });
  await firma.getByLabel("Gläubiger-ID").fill("DE97ZZZ09999999999");
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Die Prüfziffer der Gläubiger-ID stimmt nicht.")).toBeVisible();
  // Test-ID der Bundesbank mit richtiger Prüfziffer
  await firma.getByLabel("Gläubiger-ID").fill("DE98 ZZZ0 9999 9999 99");
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();

  await go("/kontakte");
  await page
    .getByRole("region", { name: "Kontaktliste" })
    .getByRole("link", { name: /Rheinpixel GmbH/ })
    .click();
  await warteAufSeite(page);
  const karte = page.getByRole("region", { name: "SEPA-Lastschriftmandate" });
  await expect(karte).toContainText("Noch kein Mandat.");
  await karte.getByRole("button", { name: "Mandat anlegen" }).click();
  const form = karte.getByRole("form", { name: "Neues Mandat" });
  await form.getByLabel("Mandatsreferenz").fill("RP-2026-01");
  await form.getByLabel("Unterschrieben am").fill(day(-20));
  await form.getByLabel("IBAN").fill("DE02 1203 0000 0000 2020 51");
  // Das offene Formular prüft axe hier, am Desktop und am Handy (WCAG 2.2 AA wie barrierefreiheit.spec.ts)
  const context = await browser.newContext({ storageState: await page.context().storageState() });
  const axePage = await context.newPage();
  for (const width of [1440, 320]) {
    await axePage.setViewportSize({ width, height: 900 });
    await gehe(axePage, page.url());
    await axePage.getByRole("button", { name: "Mandat anlegen" }).click();
    const { violations } = await new AxeBuilder({ page: axePage })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      `Mandatsformular bei ${width} px`,
    ).toEqual([]);
  }
  await context.close();
  await form.getByRole("button", { name: "Mandat speichern" }).click();
  await expect(page.getByText("Mandat angelegt.")).toBeVisible();
  await expect(karte).toContainText("RP-2026-01");
  await expect(karte).toContainText("DE02120300000000202051");
  await expect(karte).toContainText(/Gültig bis/);
  await expect(karte).toContainText("Noch kein PDF");

  await karte
    .getByLabel("PDF hinterlegen: RP-2026-01")
    .setInputFiles({ name: "mandat.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nMandat\n%%EOF") });
  await expect(page.getByText("PDF hinterlegt.")).toBeVisible();
  await expect(karte.getByRole("link", { name: "Mandat als PDF" })).toBeVisible();

  await karte.getByRole("button", { name: "Widerrufen" }).click();
  await faktenZeigen(page, "Mandatsreferenz", "Ab");
  await bestaetigen(page, "Widerrufen");
  await expect(page.getByText("Mandat widerrufen.")).toBeVisible();
  await expect(karte).toContainText(/Widerrufen ab/);
  await expect(karte.getByRole("button", { name: "Widerrufen" })).toHaveCount(0);
});

test("Rechnungen schreiben und festschreiben", async () => {
  for (const invoice of INVOICES) await rechnungFestschreiben(page, invoice);
});

test("Entwurf als PDF: speichert vorher, lädt herunter und vergibt keine Nummer (#342)", async () => {
  await go("/rechnungen/neu");
  const heading = await page.getByRole("heading", { level: 1 }).textContent();
  // Der Entwurf trägt seinen Status neben dem Titel wie die festgeschriebene Rechnung (DESIGN.md, Seitenkopf)
  await expect(page.locator(".main > .page-head .title-with-status .status-draft")).toHaveText("Entwurf");
  // Ohne Kunden gibt es noch kein Dokument: der Knopf sagt es am Feld Kunde (DESIGN.md, Gesperrte Knöpfe)
  await editorMenue(page, "Speichern und PDF herunterladen");
  await expect(page.getByRole("combobox", { name: "Kunde", exact: true })).toBeFocused();
  await expect(page).toHaveURL(/\/rechnungen\/neu$/);
  await kundeWaehlen(page, "Rheinpixel GmbH · Köln");
  await bezeichnungFeld(page, 1).fill("Konzept zur Prüfung");
  await page.getByLabel("Menge Position 1").fill("2");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("300");

  let download = page.waitForEvent("download");
  await editorMenue(page, "Speichern und PDF herunterladen");
  let file = await download;
  expect(file.suggestedFilename()).toMatch(/^Rechnung-Entwurf-\d{4}-\d{2}-\d{2}\.pdf$/);
  expect(
    readFileSync(await file.path())
      .subarray(0, 5)
      .toString(),
  ).toBe("%PDF-");
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);

  // Gespeichert: der Knopf lädt direkt; nach einer Änderung speichert er wieder zuerst
  await page.getByRole("button", { name: "Weitere Aktionen", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Entwurf als PDF herunterladen", exact: true })).toBeEnabled();
  await page.keyboard.press("Escape");
  await page.getByLabel("Menge Position 1").fill("3");
  download = page.waitForEvent("download");
  await editorMenue(page, "Speichern und PDF herunterladen");
  file = await download;
  expect(file.suggestedFilename()).toMatch(/^Rechnung-Entwurf-/);
  await expect(page.getByText("Entwurf gespeichert, das PDF ist heruntergeladen.")).toBeVisible();
  // Weiter ein Entwurf mit derselben vorläufigen Nummer: der Download hat keine verbraucht
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading!);
  await expect(page.getByRole("button", { name: "Festschreiben" })).toBeVisible();

  await editorMenue(page, "Entwurf löschen");
  await bestaetigen(page, "Entwurf löschen");
  await page.waitForURL(/\/rechnungen$/);
});

test("Mahnung als Entwurf prüfen, bevor sie erstellt wird (#342)", async () => {
  await go("/rechnungen/mahnwesen");
  const offen = await page.getByText("noch nicht gemahnt").count();
  expect(offen).toBeGreaterThan(0);
  // Knopf einer Zeile: klein und neutral, btn-primary bleibt der Hauptaktion (DESIGN.md, Reihenfolge der Knöpfe, #2108)
  await expect(page.getByRole("link", { name: "Zahlungserinnerung", exact: true }).first()).toHaveClass("btn btn-sm");
  await page.getByRole("link", { name: "Zahlungserinnerung", exact: true }).first().click();
  await page.waitForURL(/mahnwesen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  // Ohne Einleitung kein Entwurf: der Fehler steht am Feld, der Fokus dort (DESIGN.md, Gesperrte Knöpfe)
  const einleitung = page.getByLabel("Einleitung", { exact: true });
  const text = await einleitung.inputValue();
  await einleitung.fill("");
  await editorMenue(page, "Entwurf als PDF herunterladen");
  await expect(einleitung).toBeFocused();
  await expect(einleitung).toHaveAccessibleDescription(/^Trag eine Einleitung ein\./);
  await einleitung.fill(text);
  const download = page.waitForEvent("download");
  await editorMenue(page, "Entwurf als PDF herunterladen");
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Zahlungserinnerung-Entwurf-\d{4}-\d{2}-\d{2}\.pdf$/);
  expect(
    readFileSync(await file.path())
      .subarray(0, 5)
      .toString(),
  ).toBe("%PDF-");
  // Nichts gespeichert: jede Rechnung ist weiter „noch nicht gemahnt“
  await go("/rechnungen/mahnwesen");
  await expect(page.getByText("noch nicht gemahnt")).toHaveCount(offen);
});

test("Mahnung: Die Vorschau zeigt das Blatt, während das Formular sich ändert", async () => {
  await go("/rechnungen/mahnwesen");
  await page.getByRole("link", { name: "Zahlungserinnerung", exact: true }).first().click();
  await page.waitForURL(/mahnwesen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  // Angeheftet wie in jedem Durchlauf (vorschauAnheften): neben dem Formular, ohne Klick
  const blatt = page.getByLabel("Vorschau der Mahnung");
  await expect(blatt.getByRole("img", { name: "Seite 1 von 1" })).toBeVisible();
  await expect(blatt.locator('[data-teil="kopf"]')).toContainText("Zahlungserinnerung");

  await pickOptionByKeyboard(page.getByRole("combobox", { name: "Stufe" }), "1. Mahnung");
  await expect(page.getByRole("heading", { level: 1, name: "1. Mahnung" })).toBeVisible();
  await page.getByLabel("Mahngebühr (€)").fill("5,00");
  // Die Anrede steht im Feld und nur dort: Eine eigene ersetzt sie, Haben setzt keine davor (#355)
  const einleitung = page.getByRole("textbox", { name: "Einleitung", exact: true });
  await expect(einleitung).toHaveValue(/^Sehr geehrte Damen und Herren,\nleider/);
  await einleitung.fill("Guten Tag Frau Muster,\nbitte überweisen Sie den offenen Betrag.");
  await expect(blatt.locator('[data-teil="kopf"]')).toContainText(/Guten Tag Frau Muster,\s*bitte überweisen Sie den offenen Betrag\./);
  await expect(blatt.locator('[data-teil="kopf"]')).not.toContainText("Sehr geehrte");
  await expect(blatt.locator('[data-teil="summen"]')).toContainText(/Mahngebühr: 5,00\s€/);
});

// Hier statt in knopfreihenfolge.spec.ts: Nach „ablauf“ ist keine Rechnung mehr überfällig, die Mahnseite gibt es nur jetzt
test("Mahnung: Im Seitenkopf steht die Hauptaktion zuletzt, ⋯ mit dem Entwurf als PDF dahinter (DESIGN.md, Reihenfolge der Knöpfe)", async () => {
  await go("/rechnungen/mahnwesen");
  await page.getByRole("link", { name: "Zahlungserinnerung", exact: true }).first().click();
  await page.waitForURL(/mahnwesen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  const kopf = page.locator(".page-head .actions");
  const knoepfe = kopf.locator(":scope > .btn");
  await expect(knoepfe).toHaveText(["Zahlungserinnerung erstellen"]);
  await expect(knoepfe).toHaveClass(/btn-primary/);
  await expect(knoepfe).toHaveAccessibleDescription("Danach nicht mehr änderbar, Haben speichert das PDF");
  await expect(kopf).toHaveCSS("flex-direction", "row");
  await knoepfe.focus();
  await page.keyboard.press("Tab");
  const mehr = kopf.getByRole("button", { name: "Weitere Aktionen" });
  await expect(mehr).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveText(["Entwurf als PDF herunterladen"]);
  await page.keyboard.press("Escape");
  await expect(mehr).toBeFocused();
});

test("Mahnung: Die Pauschale steht über der Summe und zählt mit, ohne Basiszinssatz bleiben Zinsen gesperrt (#355)", async () => {
  await go("/rechnungen/mahnwesen");
  await page.getByRole("link", { name: "Zahlungserinnerung", exact: true }).first().click();
  await page.waitForURL(/mahnwesen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  const forderung = page.getByRole("region", { name: "Forderung" });
  const pauschale = forderung.getByRole("checkbox", { name: "Verzugspauschale 40 €" });
  await expect(forderung.getByText(/Gebühren und Zinsen sind keine Rechnung/)).toHaveCount(0);
  await expect(forderung.getByRole("combobox", { name: "Verzugszinsen" })).toBeDisabled();
  await expect(forderung.getByRole("link", { name: "Einstellungen" })).toHaveAttribute("href", /#company-dunning$/);
  // Erst alles, was dazukommt, dann die Summe
  const [feld, summe] = [await pauschale.boundingBox(), await forderung.getByRole("table").boundingBox()];
  expect(feld!.y + feld!.height).toBeLessThanOrEqual(summe!.y);
  await pauschale.press("Space");
  await expect(forderung.getByRole("row", { name: /^Verzugspauschale 40,00\s€$/ })).toBeVisible();
  await expect(forderung.getByText(/Gebühren und Zinsen sind keine Rechnung/)).toBeVisible();
});

// #2465: Eine Nummer mit 36 Zeichen bricht in der Spalte des Mahnwesens um. Hier statt in seiten.spec.ts: Nach „ablauf“
// ist keine Rechnung mehr überfällig. Die Nummer wird nur im Browser eingesetzt
test("Mahnwesen: Eine Nummer mit 36 Zeichen bricht in ihrer Spalte um (#2465)", async () => {
  const vorher = page.viewportSize();
  try {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      await go("/rechnungen/mahnwesen");
      const nummer = page.locator(".table-row:not(.head) > .mono").first();
      await expect(nummer, "eine überfällige Rechnung").toBeVisible();
      const ueberlauf = await nummer.evaluate((zelle: HTMLElement) => {
        (zelle.querySelector("a") ?? zelle).textContent = "RE2026120000000000000000000000000007";
        return zelle.scrollWidth - zelle.clientWidth;
      });
      expect(ueberlauf, `Mahnwesen bei ${viewport.width} px: Die Nummer läuft nicht aus ihrer Spalte`).toBeLessThanOrEqual(1);
    }
  } finally {
    if (vorher) await page.setViewportSize(vorher);
  }
});

test("Mahnung am Handy: Die Aktionen stehen in der Leiste unten, der Kopf zeigt nur den Titel (#355)", async () => {
  const vorher = page.viewportSize();
  await page.setViewportSize({ width: 375, height: 812 });
  try {
    await go("/rechnungen/mahnwesen");
    await page.getByRole("link", { name: "Zahlungserinnerung", exact: true }).first().click();
    await page.waitForURL(/mahnwesen\/[0-9a-f-]{36}$/);
    await warteAufSeite(page);
    await expect(page.locator(".main > .page-head > .actions")).toBeHidden();
    const leiste = page.locator(".main > .action-bar");
    await expect(leiste.getByRole("button")).toHaveText(["", "Vorschau", "Erstellen"]);
    await expect(leiste).toBeInViewport({ ratio: 1 });
    // Alle drei in einer Zeile, auch beim schmalsten Handy
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      const boxen = await leiste.getByRole("button").evaluateAll((alle) => alle.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
      expect(Math.max(...boxen.map((b) => b.top)) - Math.min(...boxen.map((b) => b.top)), `${width} px: eine Zeile`).toBeLessThanOrEqual(1);
      expect(Math.max(...boxen.map((b) => b.right)), `${width} px: nichts ragt hinaus`).toBeLessThanOrEqual(width);
    }
    await page.setViewportSize({ width: 375, height: 812 });

    // Die Auswahl öffnet am Handy als Blatt von unten
    await page.getByRole("combobox", { name: "Stufe" }).click();
    await page.getByRole("dialog", { name: "Stufe" }).getByRole("option", { name: "Letzte Mahnung" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Letzte Mahnung" })).toBeVisible();

    await leiste.getByRole("button", { name: "Vorschau" }).click();
    await expect(page.getByRole("dialog", { name: "Vorschau" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(leiste.getByRole("button", { name: "Vorschau" })).toBeFocused();

    // Prüft wie im Kopf: Der Fehler steht am Feld, der Fokus springt dorthin, erstellt wird nichts
    const einleitung = page.getByRole("textbox", { name: "Einleitung", exact: true });
    await einleitung.fill("");
    await leiste.getByRole("button", { name: "Erstellen" }).click();
    await expect(einleitung).toBeFocused();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(einleitung).toHaveAccessibleDescription(/^Trag eine Einleitung ein\./);

    // Wird das Fenster breiter, geht der Fokus auf den gleichen Knopf im Kopf, auch wenn er dort anders heißt
    await leiste.getByRole("button", { name: "Erstellen" }).focus();
    await page.setViewportSize({ width: 1280, height: 812 });
    await expect(page.locator(".page-head").getByRole("button", { name: "Letzte Mahnung erstellen" })).toBeFocused();
  } finally {
    if (vorher) await page.setViewportSize(vorher);
  }
});

test("Mahnung: Eine Gebühr über der Grenze steht am Feld und zählt weder in Forderung noch Vorschau", async () => {
  await go("/rechnungen/mahnwesen");
  await page.getByRole("link", { name: "Zahlungserinnerung", exact: true }).first().click();
  await page.waitForURL(/mahnwesen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  const blatt = page.getByLabel("Vorschau der Mahnung");
  await page.getByLabel("Mahngebühr (€)").fill("1.500,00");
  await page.getByRole("button", { name: "Zahlungserinnerung erstellen" }).click();
  await expect(page.getByLabel("Mahngebühr (€)")).toBeFocused();
  await expect(page.getByLabel("Mahngebühr (€)")).toHaveAccessibleDescription(/höchstens 1\.000,00\s€/);
  await expect(page.getByRole("region", { name: "Forderung" }).getByText("Mahngebühr", { exact: true })).toHaveCount(0);
  await expect(blatt.getByRole("img", { name: "Seite 1 von 1" })).toBeVisible();
  await expect(blatt.locator('[data-teil="summen"]')).not.toContainText("Mahngebühr");

  // Eine geleerte Frist steht ebenso am Feld, die Seite bleibt stehen und fragt nicht nach
  await page.getByLabel("Mahngebühr (€)").fill("");
  const frist = page.getByLabel("Neue Zahlungsfrist", { exact: true });
  await frist.fill("");
  await frist.press("Tab");
  await page.getByRole("button", { name: "Zahlungserinnerung erstellen" }).click();
  await expect(frist).toBeFocused();
  await expect(frist).toHaveAccessibleDescription(/^Wähle einen Tag nach dem /);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Mahnung: „5€00“ als Gebühr steht am Feld, statt still 500,00 € zu werden (#1242)", async () => {
  await go("/rechnungen/mahnwesen");
  await page.getByRole("link", { name: "Zahlungserinnerung", exact: true }).first().click();
  await page.waitForURL(/mahnwesen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await page.getByLabel("Mahngebühr (€)").fill("5€00");
  await page.getByRole("button", { name: "Zahlungserinnerung erstellen" }).click();
  await expect(page.getByLabel("Mahngebühr (€)")).toBeFocused();
  await expect(page.getByLabel("Mahngebühr (€)")).toHaveAccessibleDescription("Trag die Mahngebühr ein, etwa 5,00, oder lass das Feld leer.");
  await expect(page.getByRole("region", { name: "Forderung" }).getByText("Mahngebühr", { exact: true })).toHaveCount(0);
});

test("Mahnung: Das Zahnrad zeigt nur Schalter, die auf das Blatt wirken", async () => {
  await go("/rechnungen/mahnwesen");
  await page.getByRole("link", { name: "Zahlungserinnerung", exact: true }).first().click();
  await page.waitForURL(/mahnwesen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await page.getByRole("button", { name: "Gestaltung" }).first().click();
  const gestaltung = page.getByRole("complementary", { name: "Gestaltung" });
  for (const schalter of ["Falz- und Lochmarken", "GiroCode", "Kundennummer"]) await expect(gestaltung.getByRole("checkbox", { name: schalter })).toBeVisible();
  // mahnung.typ hat keine Positionen
  for (const schalter of ["Artikelnummer", "Spalte USt je Position"]) await expect(gestaltung.getByRole("checkbox", { name: schalter })).toHaveCount(0);
  await expect(gestaltung).not.toContainText("Spalte USt");
  await page.keyboard.press("Escape");
});

test("Mahnung: Einleitung und Schluss lassen sich mit den Knöpfen auszeichnen (#359)", async () => {
  await go("/rechnungen/mahnwesen");
  await page.getByRole("link", { name: "Zahlungserinnerung", exact: true }).first().click();
  await page.waitForURL(/mahnwesen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  const fett = page.getByRole("button", { name: "Fett", exact: true });
  const kursiv = page.getByRole("button", { name: "Kursiv", exact: true });
  const unterstrichen = page.getByRole("button", { name: "Unterstrichen", exact: true });

  const einleitung = page.getByRole("textbox", { name: "Einleitung", exact: true });
  await einleitung.fill("Bitte zahlen Sie sofort");
  await einleitung.focus();
  await expect(fett).toBeHidden();
  await einleitung.evaluate((feld: HTMLTextAreaElement) => feld.setSelectionRange(6, 12));
  await expect(fett).toBeVisible();
  await fett.click();
  await expect(einleitung).toHaveValue("Bitte *zahlen* Sie sofort");
  await einleitung.evaluate((feld: HTMLTextAreaElement) => feld.setSelectionRange(19, 25));
  await kursiv.click();
  await expect(einleitung).toHaveValue("Bitte *zahlen* Sie _sofort_");

  const schluss = page.getByRole("textbox", { name: "Schluss", exact: true });
  await schluss.fill("Mit Dank im Voraus");
  await schluss.focus();
  await schluss.evaluate((feld: HTMLTextAreaElement) => feld.setSelectionRange(4, 8));
  await expect(unterstrichen).toBeVisible();
  await unterstrichen.click();
  await expect(schluss).toHaveValue("Mit __Dank__ im Voraus");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(schluss).toHaveValue("Mit *__Dank__* im Voraus");

  // Die Auszeichnungen gehen mit in den Prüfausdruck, gespeichert wird nichts
  const download = page.waitForEvent("download");
  await editorMenue(page, "Entwurf als PDF herunterladen");
  const file = await download;
  expect(
    readFileSync(await file.path())
      .subarray(0, 5)
      .toString(),
  ).toBe("%PDF-");
});

test("Mahnung: Gewählte Zinsen und Pauschale stehen in der Forderung und im Blatt (#355)", async () => {
  const basiszins = async (satz: number | null) => {
    const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
    try {
      await sql`update company set dunning = jsonb_set(dunning, '{baseRate}', ${satz === null ? "null" : String(satz)}::text::jsonb)`;
    } finally {
      await sql.end();
    }
  };
  await basiszins(127);
  try {
    await go("/rechnungen/mahnwesen");
    await page.getByRole("link", { name: "Zahlungserinnerung", exact: true }).first().click();
    await page.waitForURL(/mahnwesen\/[0-9a-f-]{36}$/);
    await warteAufSeite(page);
    const forderung = page.getByRole("region", { name: "Forderung" });
    await pickOptionByKeyboard(forderung.getByRole("combobox", { name: "Verzugszinsen" }), "Geschäftskunde");
    await forderung.getByRole("checkbox", { name: "Verzugspauschale 40 €" }).check();
    // Basiszinssatz 1,27 % plus 9 Prozentpunkte (§ 288 Abs. 2 BGB), Pauschale nach Abs. 5
    await expect(forderung.getByRole("row", { name: /^Zinsen 10,27 % für/ })).toBeVisible();
    const summen = page.getByLabel("Vorschau der Mahnung").locator('[data-teil="summen"]');
    await expect(summen).toContainText(/Verzugszinsen 10,27\s%/);
    await expect(summen).toContainText(/Verzugspauschale .*40,00\s€/);

    // Ändert sich die Forderung bei offener Rückfrage, entsteht keine Mahnung: Haben fragt mit der neuen Summe erneut
    const seite = page.url();
    const schluss = page.getByRole("textbox", { name: "Schluss", exact: true });
    await schluss.fill("Eigener Schluss.");
    const erstellen = page.locator(".page-head").getByRole("button", { name: "Zahlungserinnerung erstellen" });
    const rueckfrage = page.getByRole("dialog", { name: "Zahlungserinnerung erstellen?" });
    await erstellen.click();
    const vorher = (await rueckfrage.locator("dd").last().textContent()) ?? "";
    await expect(rueckfrage).not.toContainText("haben sich inzwischen geändert");
    await basiszins(327);
    // Auch wenn der neue Stand langsam lädt, fragt Haben erst mit ihm, nie noch einmal mit dem alten Betrag
    const langsam = async (route: Route) => {
      if (route.request().method() === "GET") await new Promise((fertig) => setTimeout(fertig, 1000));
      await route.continue();
    };
    await page.route("**/_serverFn/**", langsam);
    await rueckfrage.getByRole("button", { name: "Zahlungserinnerung erstellen" }).click();
    // Bis dahin sind die Felder gesperrt: Eine Eingabe käme sonst an der Prüfung vorbei in die zweite Rückfrage
    const gebuehr = page.getByLabel("Mahngebühr (€)");
    await expect(gebuehr).toBeDisabled();
    await expect(page.getByLabel("Neue Zahlungsfrist", { exact: true })).toBeDisabled();
    await expect(rueckfrage).toContainText("Die Angaben haben sich inzwischen geändert");
    expect(await rueckfrage.locator("dd").last().textContent()).not.toBe(vorher);
    await page.unroute("**/_serverFn/**", langsam);
    await page.keyboard.press("Escape");
    await expect(rueckfrage).toHaveCount(0);
    await expect(erstellen).toBeFocused();
    expect(page.url()).toBe(seite);
    await expect(schluss).toHaveValue("Eigener Schluss.");
    await expect(forderung.getByRole("row", { name: /^Zinsen 12,27 % für/ })).toBeVisible();
    await expect(summen).toContainText(/Verzugszinsen 12,27\s%/);

    // Mit Enter aus einem Feld ebenso: Nach „Abbrechen“ liegt der Fokus wieder dort
    await basiszins(427);
    await gebuehr.press("Enter");
    await rueckfrage.getByRole("button", { name: "Zahlungserinnerung erstellen" }).click();
    await expect(rueckfrage).toContainText("Die Angaben haben sich inzwischen geändert");
    await page.keyboard.press("Escape");
    await expect(rueckfrage).toHaveCount(0);
    await expect(gebuehr).toBeFocused();

    // Wechselt beim Neuladen der Tag, kann die Frist verstrichen sein: Dann steht der Fehler am Feld statt einer zweiten Rückfrage
    const heute = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
    const spaeter = async (route: Route) => {
      if (route.request().method() !== "GET") return route.continue();
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replaceAll(heute, "2099-12-31") });
    };
    await basiszins(527);
    await page.route("**/_serverFn/**", spaeter);
    await erstellen.click();
    await rueckfrage.getByRole("button", { name: "Zahlungserinnerung erstellen" }).click();
    await expect(page.getByText("Wähle einen Tag nach dem 31.12.2099.")).toBeVisible();
    await expect(page.getByLabel("Neue Zahlungsfrist", { exact: true })).toBeFocused();
    await expect(rueckfrage).toHaveCount(0);
    await page.unroute("**/_serverFn/**", spaeter);
  } finally {
    await basiszins(null);
  }
});

test("Ausgeblendete Rechnungsbereiche lassen Korrekturen und den Mahnverlauf sichtbar", async () => {
  await go("/rechnungen/mahnwesen");
  await page.getByRole("link", { name: "Zahlungserinnerung", exact: true }).first().click();
  await page.waitForURL(/mahnwesen\/[0-9a-f-]{36}$/);
  const mahnseite = new URL(page.url()).pathname;
  await warteAufSeite(page);
  // Rückfrage mit dem, was bestätigt wird; Esc erstellt nichts und gibt den Fokus zurück (DESIGN.md, Rückfragen)
  const erstellen = page.locator(".page-head").getByRole("button", { name: "Zahlungserinnerung erstellen" });
  const rueckfrage = page.getByRole("dialog", { name: "Zahlungserinnerung erstellen?" });
  // Mit Gebühr, damit offener Betrag und Summe verschieden sind
  await page.getByLabel("Mahngebühr (€)").fill("5,00");
  const summe = (zeile: RegExp) => page.getByRole("region", { name: "Forderung" }).getByRole("row", { name: zeile }).getByRole("cell").textContent();
  const zuZahlen = (await summe(/^Zu zahlen/)) ?? "";
  expect(zuZahlen).not.toBe(await summe(/^Offener Rechnungsbetrag/));
  const frist = await page.getByLabel("Neue Zahlungsfrist").inputValue();
  const nummer = (await page.locator(".page-head .eyebrow").textContent())?.split("Rechnung ")[1] ?? "";
  await erstellen.click();
  await expect(rueckfrage.getByRole("button", { name: "Abbrechen" })).toBeFocused();
  await expect(rueckfrage.locator("dt")).toHaveText(["Rechnung", "Kunde", "Neue Zahlungsfrist", "Zu zahlen"]);
  await expect(rueckfrage.locator("dd")).toHaveText([nummer, /\S/, frist, zuZahlen]);
  await page.keyboard.press("Escape");
  await expect(rueckfrage).toHaveCount(0);
  await expect(erstellen).toBeFocused();
  expect(new URL(page.url()).pathname).toBe(mahnseite);
  await erstellen.click();
  await rueckfrage.getByRole("button", { name: "Zahlungserinnerung erstellen" }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  const rechnungsseite = new URL(page.url()).pathname;
  const mahnungen = page.getByRole("region", { name: "Mahnungen" });
  await expect(mahnungen.getByRole("button", { name: "per E-Mail" })).toBeVisible();

  const bereiche = "/einstellungen?bereich=bereiche";
  const schalter = (name: string) => page.getByRole("checkbox", { name, exact: true });
  const aendern = async (sichtbar: boolean) => {
    await go(bereiche);
    for (const name of ["Mahnwesen", "Rechnungen schreiben"]) await schalter(name).setChecked(sichtbar);
    // Gespeichert wird nacheinander; die Meldung des letzten Klicks kommt erst, wenn beides gespeichert ist
    await expect(page.getByText(`Rechnungen schreiben ist ${sichtbar ? "wieder sichtbar" : "ausgeblendet"}.`)).toBeVisible();
  };
  await aendern(false);
  try {
    await go(rechnungsseite);
    await expect(mahnungen.getByRole("link", { name: /^Zahlungserinnerung vom/ })).toBeVisible();
    await expect(mahnungen.getByRole("button", { name: "per E-Mail" })).toHaveCount(0);
    await expect(mahnungen.getByRole("link", { name: "Nächste Mahnstufe" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Kopieren", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Stornieren", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Rechnungskorrektur anlegen" })).toBeVisible();
    await go("/rechnungen/mahnwesen");
    await expect(page.getByRole("heading", { level: 1, name: "Mahnwesen" })).toBeVisible();
    await expect(page.locator('a[href^="/rechnungen/mahnwesen/"]')).toHaveCount(0);
    await go(mahnseite);
    await expect(page.getByRole("button", { name: /erstellen$/ })).toBeVisible();
  } finally {
    await aendern(true);
  }
});

/** IBAN des Lieferanten Funknetz Mobil GmbH, im Kontakt und im Kontoauszug */
const SUPPLIER_IBAN = "DE02100100100006820101";
/** EndToEndId der SEPA-Überweisung für den Mobilfunkbeleg; der Kontoauszug nennt sie als Kundenreferenz */
let endToEndId = "";

test("Beleg hochladen und buchen", async ({ browser }) => {
  // Lieferant mit IBAN, damit sich der Beleg als SEPA-Überweisung bezahlen lässt
  await go("/kontakte/neu");
  await page.getByLabel("Name oder Firma").fill("Funknetz Mobil GmbH");
  await page.getByLabel("Kunde", { exact: true }).uncheck();
  await page.getByLabel("Lieferant", { exact: true }).check();
  await page.getByLabel("IBAN").fill(SUPPLIER_IBAN);
  await page.getByRole("button", { name: "Kontakt anlegen" }).click();
  await expect(page.getByRole("heading", { name: "Versionen" })).toBeVisible();

  await go("/belege");
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: "mobilfunk.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser) }]);
  await expect(page.getByText("mobilfunk.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /mobilfunk\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await lieferantWaehlen(page, "Funknetz Mobil GmbH");
  await expect(page.getByLabel("Lieferant", { exact: true })).toHaveValue("Funknetz Mobil GmbH");
  await page.getByLabel("Rechnungsnummer").fill("MF-0815");
  await page.getByLabel("Belegdatum").fill(day(-9));
  await waehleKategorie(page.getByLabel("Kategorie"), "telefon");
  await nettoEintragen(page, "38,57");
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await faktenZeigen(page, "Betrag");
  await bestaetigen(page, "Buchen");
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  // Offen über das Geschäftskonto: der Inhaber kann ihn per GiroCode überweisen (#1967)
  await expect(page.getByRole("region", { name: "Zum Überweisen" }).locator("summary")).toContainText("45,90");

  // Bis zur Zahlung steht der Beleg in der Übersicht unter den offenen Verbindlichkeiten
  await go("/");
  const payables = page.getByRole("link", { name: /Offene Verbindlichkeiten/ });
  await expect(payables).toContainText("45,90");
  await expect(payables).toContainText("1 Beleg");
  await payables.click();
  await page.waitForURL(/\/auswertungen#payables$/);
  await expect(page.locator("#payables")).toBeInViewport();
});

test("Überweisung als SEPA-Datei: offenen Beleg wählen, Datei herunterladen, Vermerk am Beleg", async ({ browser }) => {
  await go("/ueberweisungen");
  // Ohne Bankkonto gibt es kein Auftraggeberkonto
  await expect(page.getByText(/braucht Haben das Konto, von dem sie abgeht/)).toBeVisible();
  await go("/bank");
  await kontoVerbinden(page, "Konto ohne Abruf anlegen");
  const accountForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Konto anlegen" }) });
  await accountForm.getByRole("textbox", { name: "Name" }).fill("Girokonto");
  await accountForm.getByRole("textbox", { name: "IBAN" }).fill("DE45 1203 0000 1234 5678 90");
  await accountForm.getByRole("button", { name: "Konto anlegen" }).click();
  // Das neue Konto ist gewählt: seine Kachel steht über der Liste (#1951)
  await expect(page.getByRole("navigation", { name: "Konten" }).getByRole("link", { name: /^Girokonto/ })).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".page-head").getByRole("button", { name: "Datei importieren", exact: true })).toBeVisible();

  await go("/einstellungen?bereich=bank");
  const giro = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Girokonto", exact: true }) });
  await expect(giro.getByRole("button", { name: /importieren/ })).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: "Saldo", exact: true })).toHaveCount(0);
  await giro.getByRole("button", { name: "Weitere Aktionen für Girokonto" }).click();
  await expect(page.getByRole("menuitem", { name: "Datei importieren …" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await go("/ueberweisungen");
  const form = page.getByRole("form", { name: "SEPA-Überweisung erzeugen" });
  // Einleitung in drei Schritten statt Dateiformat und Fachwort
  await expect(page.getByRole("list").filter({ hasText: "Online-Banking hochladen" }).getByRole("listitem")).toHaveCount(3);
  await expect(form.getByLabel("Konto, von dem das Geld abgeht")).toContainText("Girokonto · DE45 1203 0000 1234 5678 90");
  await expect(form).toContainText("DE02 1001 0010 0006 8201 01");
  // Später ist der Beleg bezahlt: Die Liste mit Auswahl prüft axe deshalb hier, am Desktop und am Handy (WCAG 2.2 AA wie
  // barrierefreiheit.spec.ts). AxeBuilder braucht einen eigenen Kontext, mit derselben Sitzung
  const context = await browser.newContext({ storageState: await page.context().storageState() });
  const axePage = await context.newPage();
  for (const width of [1440, 390]) {
    await axePage.setViewportSize({ width, height: 900 });
    await gehe(axePage, new URL("/ueberweisungen", page.url()).toString());
    await expect(axePage.getByRole("checkbox", { name: "Funknetz Mobil GmbH MF-0815 überweisen" })).toBeVisible();
    const { violations } = await new AxeBuilder({ page: axePage })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      `/ueberweisungen bei ${width} px`,
    ).toEqual([]);
  }
  await context.close();
  await form.getByRole("checkbox", { name: "Funknetz Mobil GmbH MF-0815 überweisen" }).check();
  await expect(form.getByText("1 ausgewählt · 45,90 €")).toBeVisible();
  const download = page.waitForEvent("download");
  await form.getByRole("button", { name: "SEPA-Datei erzeugen" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^HABEN-[0-9A-F]{16}\.xml$/);
  const xml = readFileSync(await file.path(), "utf8");
  expect(xml).toContain('<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09">');
  expect(xml.match(/<NbOfTxs>1<\/NbOfTxs>/g)).toHaveLength(2);
  expect(xml.match(/<CtrlSum>45\.90<\/CtrlSum>/g)).toHaveLength(2);
  expect(xml).toContain('<InstdAmt Ccy="EUR">45.90</InstdAmt>');
  expect(xml).toContain("<DbtrAcct><Id><IBAN>DE45120300001234567890</IBAN></Id></DbtrAcct>");
  expect(xml).toContain(`<CdtrAcct><Id><IBAN>${SUPPLIER_IBAN}</IBAN></Id></CdtrAcct>`);
  expect(xml).toContain("<Cdtr><Nm>Funknetz Mobil GmbH</Nm></Cdtr>");
  expect(xml).toContain("<Ustrd>MF-0815</Ustrd>");
  expect(xml).toContain(`<ReqdExctnDt><Dt>${currentDay()}</Dt></ReqdExctnDt>`);
  endToEndId = /<EndToEndId>(HABEN-[0-9A-F]{16})<\/EndToEndId>/.exec(xml)?.[1] ?? "";
  expect(endToEndId).not.toBe("");
  await expect(page.getByRole("status").filter({ hasText: "erzeugt: 1 Überweisung über 45,90 €" })).toBeVisible();

  // Die Datei bleibt zum erneuten Herunterladen; der Beleg ist weiter offen und trägt den Vermerk
  const files = page.getByRole("region", { name: "Erzeugte Dateien" });
  await expect(files).toContainText("Girokonto");
  const again = await page.request.get((await files.getByRole("link", { name: `${file.suggestedFilename()} herunterladen` }).getAttribute("href"))!);
  expect(await again.text()).toBe(xml);
  await expect(form).toContainText("Überweisung erzeugt am");
  await form.getByRole("link", { name: "Funknetz Mobil GmbH" }).click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  const erzeugt = page.getByRole("status").filter({ hasText: "Überweisung erzeugt am" });
  await expect(erzeugt).toContainText(endToEndId);
  // Auskunft, keine Warnung
  await expect(erzeugt).toHaveClass(/\bbanner-info\b/);
});

test("Kontoauszug importieren und zuordnen", async () => {
  const rows = [
    [day(-1), "Rheinpixel GmbH", "Max Mustermann", "Rechnung Wartung", "Eingang", "1.725,50"],
    // Die DKB nennt die EndToEndId der Überweisung als Kundenreferenz
    [day(-6), "Max Mustermann", "Funknetz Mobil GmbH", "Mobilfunk MF-0815", "Ausgang", "-45,90", endToEndId],
    [day(-8), "Alpenblick Media AG", "Max Mustermann", "Rechnung Beratung", "Eingang", "3.724,70"],
    [day(-25), "Nordwerk Software GmbH", "Max Mustermann", "Rechnung Softwareentwicklung", "Eingang", "10.852,80"],
  ];
  const csv =
    "﻿" +
    `"Girokonto";"DE45 1203 0000 1234 5678 90"\n""\n"Kontostand vom ${dkb(day(0))}:";"16.257,10 €"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    rows
      .map(([date, from, to, purpose, type, amount, reference = ""]) =>
        [dkb(date!), dkb(date!), "Gebucht", from, to, purpose, type, SUPPLIER_IBAN, amount, "", "", reference].map((v) => `"${v}"`).join(";"),
      )
      .join("\n") +
    "\n";
  await go("/bank");
  await page.locator('input[type=file][aria-label="Kontoauszugsdateien"]').setInputFiles([{ name: "dkb.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }]);
  await expect(page.getByText(/4 neue Umsätze/)).toBeVisible({ timeout: 30_000 });

  for (const party of ["Nordwerk Software GmbH", "Alpenblick Media AG", "Funknetz Mobil GmbH"]) {
    await go("/bank");
    await page
      .getByRole("link", { name: new RegExp(party) })
      .first()
      .click();
    await warteAufSeite(page);
    // Erst zuordnen, wenn rechts der angeklickte Umsatz steht
    await expect(page.getByRole("heading", { name: party })).toBeVisible();
    const panel = page.getByRole("complementary", { name: "Zuordnung" });
    // Die Abbuchung der Überweisung aus Haben erkennt der Abgleich an ihrer Referenz
    await erwarteErklaerung(panel, party === "Funknetz Mobil GmbH" ? `Überweisung aus Haben (${endToEndId})` : "Betrag stimmt exakt");
    await mitServerAufrufen(page, () => page.getByRole("button", { name: "Zuordnen", exact: true }).click());
    // Erst weiter, wenn die Zuordnung dieses Umsatzes gespeichert ist: danach springt die Auswahl zum nächsten offenen
    // Umsatz. Ein vorzeitiges Weiterklicken bricht die laufende Anfrage ab.
    await expect(panel.getByRole("heading", { name: party })).toBeHidden();
  }
});

test("Zuordnen-Panel: der Satz zur Rechnung nennt die Bedingung für „bezahlt“", async () => {
  await go("/bank");
  await page
    .getByRole("link", { name: /Rheinpixel GmbH/ })
    .first()
    .click();
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await expect(panel.getByRole("heading", { name: "Rheinpixel GmbH" })).toBeVisible();
  // Ein Teilbetrag im Feld: Der Satz verspricht „bezahlt“ nur, wenn die Zahlung den offenen Betrag deckt
  await panel.getByLabel("Betrag").fill("500,00");
  await erwarteErklaerung(panel, "Deckt die Zahlung den offenen Betrag, gilt die Rechnung als bezahlt (Bank an Forderungen)");
});

test("Buchungen und Konten stimmen mit den Vorgängen überein", async () => {
  await go(`/konten?jahr=${YEAR}&zeitraum=jahr`);
  const kpis = page.getByLabel("Kennzahlen");
  // Bank: 10.852,80 + 3.724,70 − 45,90 (Rheinpixel ist noch nicht zugeordnet)
  await expect(kpis.getByText("14.531,60 €")).toBeVisible();
  // Offene Forderung: Rheinpixel
  await expect(kpis.getByText("1.725,50 €")).toBeVisible();
  // Erlöse: 9.120 + 3.130 + 1.450 = 13.700 netto, Aufwand 38,57
  await expect(kpis.getByText("13.661,43 €")).toBeVisible();
  // Soll und Haben sind ausgeglichen
  const foot = page.locator("tfoot tr").first();
  const [soll, haben] = await foot.locator("td.num").allInnerTexts();
  expect(soll).toBe(haben);

  await page.getByRole("link", { name: "1200", exact: true }).click();
  await page.waitForURL(/\/konten\/1200/);
  await expect(page.getByRole("heading", { name: /1200/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /Saldoverlauf Konto 1200/ })).toBeVisible();
  await expect(page.getByText("14.531,60 €").first()).toBeVisible();

  // Journal: Filter nach Herkunft
  const month = Number(day(-12).slice(5, 7));
  await go(`/buchungen?jahr=${YEAR}&monat=${month}`);
  await expect(page.getByRole("table")).toBeVisible();
  const filter = page.getByRole("search", { name: "Buchungen filtern" });
  const zaehler = filter.getByRole("status");
  const alle = Number((await zaehler.textContent())?.match(/^(\d+) Buchungen$/)?.[1]);
  // Filterfelder ohne sichtbaren Feldnamen behalten ihren zugänglichen Namen, der Platzhalter nennt ihn sichtbar (#1974)
  await expect(filter.getByRole("searchbox", { name: "Buchungen durchsuchen", exact: true })).toBeVisible();
  await expect(filter.getByRole("textbox", { name: "Kontonummer", exact: true })).toHaveAttribute("placeholder", "Kontonummer");
  await expect(filter.getByRole("combobox", { name: "Herkunft", exact: true })).toBeVisible();
  // Herkunft ist eine Auswahl mit den Herkünften des Monats, nicht je Herkunft ein Chip (#1974)
  for (const option of await filter.getByLabel("Herkunft").locator("option").allInnerTexts()) expect(option).not.toMatch(/· 0$/);
  await filter.getByLabel("Herkunft").selectOption("invoice");
  await expect(page).toHaveURL(/herkunft=invoice/);
  await expect(zaehler).toHaveText(new RegExp(`^\\d+ von ${alle} Buchungen$`));
  for (const row of await page.locator("tbody tr:not(.lines-row)").all()) {
    if ((await row.locator("td").count()) > 1) await expect(row.locator(".journal-source")).toHaveText(/Rechnung|Gegenbuchung/);
  }
  // Filter in der Adresse: Neu laden behält Herkunft und Suche, „Filter zurücksetzen“ leert beide
  await filter.getByLabel("Buchungen durchsuchen").fill("keine solche buchung");
  await expect(page).toHaveURL(/suche=keine/);
  await page.reload();
  await expect(filter.getByLabel("Herkunft")).toHaveValue("invoice");
  await expect(filter.getByLabel("Buchungen durchsuchen")).toHaveValue("keine solche buchung");
  await expect(zaehler).toHaveText(`0 von ${alle} Buchungen`);
  await page.getByRole("link", { name: "Filter zurücksetzen" }).click();
  await expect(filter.getByLabel("Buchungen durchsuchen")).toHaveValue("");
  await expect(filter.getByLabel("Herkunft")).toHaveValue("");
  await expect(zaehler).toHaveText(`${alle} Buchungen`);
  // Die Pfeile zum Vor- und Folgemonat behalten Herkunft und Suche (DESIGN.md › Filter über Listen)
  await filter.getByLabel("Herkunft").selectOption("invoice");
  await filter.getByLabel("Buchungen durchsuchen").fill("miete");
  await expect(page).toHaveURL(/suche=(%22)?miete/);
  const vormonat = month === 1 ? { jahr: YEAR - 1, monat: 12 } : { jahr: YEAR, monat: month - 1 };
  const vormonatName = new Date(Date.UTC(vormonat.jahr, vormonat.monat - 1, 1)).toLocaleString("de-DE", { month: "long", timeZone: "UTC" });
  await page.getByRole("link", { name: `Vormonat ${vormonatName} ${vormonat.jahr}`, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`monat=${vormonat.monat}(&|$)`));
  await expect(page).toHaveURL(/herkunft=invoice/);
  await expect(page).toHaveURL(/suche=(%22)?miete/);
  // Von Hand geschrieben liest der Router „konto=1200“ als Zahl; die Seite nimmt sie als Kontonummer
  await go(`/buchungen?jahr=${YEAR}&monat=${month}&konto=1200`);
  await expect(filter.getByLabel("Kontonummer")).toHaveValue("1200");
  await expect(zaehler).toHaveText(new RegExp(`^\\d+ von ${alle} Buchungen$`));
  // Was die Felder annehmen, nimmt auch die Adresse an: Nach der Pause zeigt die Seite keine Fehlerseite (#2180)
  const ueberschrift = page.getByRole("heading", { level: 1, name: /^Buchungen / });
  await go(`/buchungen?jahr=${YEAR}&monat=${month}`);
  // Konten haben vier bis acht Ziffern; eine neunte nimmt das Feld nicht an
  await filter.getByLabel("Kontonummer").fill("123456789");
  await expect(page).toHaveURL(/konto=(%22)?12345678(%22)?(&|$)/);
  await expect(ueberschrift).toBeVisible();
  await expect(filter.getByLabel("Kontonummer")).toHaveValue("12345678");
  // Ein langer Suchtext, etwa eingefügt, auch nach dem Neuladen
  await go(`/buchungen?jahr=${YEAR}&monat=${month}`);
  const langeSuche = "kein solcher Buchungstext ".repeat(10).trim();
  await filter.getByLabel("Buchungen durchsuchen").fill(langeSuche);
  await expect(page).toHaveURL(/suche=kein/);
  await page.reload();
  await expect(ueberschrift).toBeVisible();
  await expect(filter.getByLabel("Buchungen durchsuchen")).toHaveValue(langeSuche);
  await expect(zaehler).toHaveText(`0 von ${alle} Buchungen`);
});

test("Nach der ersten Buchung bleibt nur der Statuswechsel Einzelunternehmen und e.K. möglich", async () => {
  await go("/einstellungen");
  const rechtsform = page.getByRole("form", { name: "Firmendaten" }).getByLabel("Rechtsform");
  await expect(rechtsform).toBeEnabled();
  await expect(rechtsform.locator('option[value="ek"]')).toBeEnabled();
  for (const form of ["gbr", "gmbh", "ug"]) await expect(rechtsform.locator(`option[value="${form}"]`)).toBeDisabled();
  await expect(rechtsform).toHaveAccessibleDescription(/Nur dieser Statuswechsel/);
});

test("Keine Fehler im Browser", () => {
  expect(pageErrors).toEqual([]);
});

test("Abzug für die Abschnitte sichern", async () => {
  await abzugSichern(DURCHLAUF, page.context());
});
