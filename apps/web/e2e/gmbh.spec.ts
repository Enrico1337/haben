import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { abzugSichern } from "./abzug.ts";
import { currentYear } from "./daten.ts";
import { bestaetigen, durchlaufSeite, faktenZeigen, fragenUeberspringen, umzugSchritt } from "./einrichtung.ts";
import { ericSenden, offenePunkte } from "./elster-senden.ts";
import { kontensuchePruefen } from "./kontensuche.ts";
import { gehe, warteAufSeite } from "./warten.ts";
/**
 * Eine GmbH in eigener, leerer Datenbank (Projekt „gmbh“ in playwright.config.ts, eigener Server): einrichten mit
 * Rechtsform und SKR04 und den Abzug sichern, mit dem gmbh-lohn.spec.ts beginnt (e2e/abzug.ts). Danach was nur eine
 * Kapitalgesellschaft hat: manuelle Buchungen, Eröffnung, Jahresabschluss mit Hinterlegung, Körperschaft- und
 * Gewerbesteuer, Ausschüttungen und Archiv aus DATEV; mit diesem Stand („buchhaltung“) beginnen gmbh-geschaeftsbrief.spec.ts
 * und gmbh-abschluss.spec.ts. Läuft neben ablauf in der ersten Phase, die Abschnitte starten erst danach. Der Durchlauf
 * in app.spec.ts ist ein Einzelunternehmen.
 */

test.describe.configure({ mode: "serial" });

const SETUP_CODE = "e2e-einrichtungscode";
const USER = { name: "Erika Gesellschafter", email: "erika@example.com", password: "ein-sehr-langes-gmbh-passwort" };

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  // Eigener Kontext, dessen Sitzung abzugSichern für die Abschnitte sichert
  ({ page, pageErrors } = await durchlaufSeite(browser));
});

test.afterAll(async () => {
  expect(pageErrors).toEqual([]);
  await page.context().close();
});

const go = (path: string) => gehe(page, path);

test("Einrichtung als GmbH mit SKR04", async () => {
  await go("/");
  await page.getByLabel("Einrichtungscode").fill(SETUP_CODE);
  await page.getByLabel("Name").fill(USER.name);
  await page.getByLabel("E-Mail").fill(USER.email);
  await page.getByLabel(/Passwort/).fill(USER.password);
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  await page.getByRole("link", { name: "Später" }).click();
  await fragenUeberspringen(page);

  // Noch ohne Firmendaten: der Hinweis vor dem Festschreiben steht einmal da, mit einem Link direkt in die Firmendaten (#1254)
  await go("/rechnungen/neu");
  const vorFestschreiben = page.locator(".banner", { hasText: "Vor dem Festschreiben" });
  await expect(vorFestschreiben).toContainText("Firmendaten: Firmenname fehlt");
  expect((await vorFestschreiben.textContent())?.match(/Vor dem Festschreiben/g)).toHaveLength(1);
  await expect(vorFestschreiben.getByRole("link", { name: "Firmendaten ergänzen" })).toHaveAttribute("href", "/einstellungen?bereich=firma");
  // Die Jahreserklärung führt mit „Zu den Firmendaten“ direkt ins erste leere Feld, auch weiter unten ins Bild
  await go("/jahreserklaerung");
  const { knopf, punkte } = offenePunkte(page, "Umsatzsteuererklärung");
  await knopf.click();
  await punkte.getByRole("link", { name: "Zu den Firmendaten" }).first().click();
  const firma = page.getByRole("form", { name: "Firmendaten" });
  await expect(firma.getByLabel("Name", { exact: true })).toBeFocused();
  await go("/einstellungen?bereich=firma&feld=steuernummer");
  await expect(firma.getByLabel(/^Steuernummer/)).toBeFocused();
  await expect(firma.getByLabel(/^Steuernummer/)).toBeInViewport();
  await go("/einstellungen");

  // Leere Felder, die ELSTER braucht, sagen es am Feld, ohne Rot; ein eigener Hinweis des Felds bleibt dahinter
  await expect(firma.getByLabel("Name", { exact: true })).toHaveAccessibleDescription("Nötig für ELSTER");
  await expect(firma.getByLabel(/^Steuernummer/)).toHaveAccessibleDescription("Nötig für ELSTER. Wie auf dem Bescheid oder 13-stellig wie in ELSTER");
  await expect(firma.getByLabel("Name", { exact: true })).not.toHaveAttribute("aria-invalid");
  // Ein Hinweis nennt, was ELSTER fehlt; jeder Feldname springt ins Feld, bei der Anschrift ins erste leere
  const luecken = firma.locator(".banner", { hasText: "Für ELSTER fehlen noch" });
  await expect(luecken).toContainText("Firmenname, Anschrift, Bundesland");
  await luecken.getByRole("button", { name: "Steuernummer" }).click();
  await expect(firma.getByLabel(/^Steuernummer/)).toBeFocused();
  await luecken.getByRole("button", { name: "Anschrift" }).click();
  await expect(firma.getByRole("region", { name: "Anschrift", exact: true }).getByLabel("Straße und Hausnummer")).toBeFocused();
  await firma.getByLabel("Name", { exact: true }).fill("Nordlicht Software GmbH");
  await expect(firma.getByLabel("Name", { exact: true })).toHaveAccessibleDescription("");
  await firma.getByLabel("E-Mail", { exact: true }).fill("rechnung@nordlicht.example");
  await firma.getByRole("region", { name: "Anschrift", exact: true }).getByLabel("Straße und Hausnummer").fill("Hafenallee 3");
  await firma.getByRole("region", { name: "Anschrift", exact: true }).getByLabel("PLZ").fill("28217");
  await firma.getByRole("region", { name: "Anschrift", exact: true }).getByLabel("Ort").fill("Bremen");
  await firma.getByLabel("Bundesland").selectOption("HB");
  // Bremen druckt Leerzeichen statt Schrägstrichen; Finanzamt und Bundesland kommen aus der Nummer
  await firma.getByLabel(/^Steuernummer/).fill("60/145/12347");
  await expect(firma.getByLabel(/^Steuernummer/)).toHaveValue("60 145 12347");
  await expect(firma.getByLabel(/^Steuernummer/)).toHaveAccessibleDescription("Wie auf dem Bescheid oder 13-stellig wie in ELSTER");
  await expect(firma.getByLabel("Finanzamt", { exact: true })).toHaveValue("Finanzamt Bremen");
  // Das Bundesland legt jetzt die Steuernummer fest; der Sprung geht deshalb in die Steuernummer statt ins Leere
  await luecken.getByRole("button", { name: "Bundesland" }).click();
  await expect(firma.getByLabel(/^Steuernummer/)).toBeFocused();
  await expect(firma.getByLabel("Finanzamt", { exact: true })).toBeDisabled();
  await firma.getByLabel("IBAN").fill("DE89370400440532013000");
  await firma.getByLabel("Rechtsform").selectOption("gmbh");
  // Wer zur GmbH wechselt, hat noch keine Pflichtangaben (§ 35a GmbHG): Das Handelsregister steht dann offen (#1253)
  await expect(firma.getByLabel("Registergericht")).toBeVisible();
  await firma.getByLabel(/^Kontenrahmen/).selectOption("SKR04");
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();

  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await expect(nav.getByRole("link", { name: "Pauschalen" })).toHaveCount(0);
  await go(`/jahreserklaerung/${currentYear() - 1}`);
  await expect(page.getByRole("region", { name: "Umsatzsteuererklärung", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Anlage EÜR/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Einkommensteuererklärung/ })).toHaveCount(0);
});

test("Abzug für gmbh-lohn sichern", async () => {
  await abzugSichern("gmbh", page.context());
});

// Name des Kontos aus der Einrichtung oben
const GESELLSCHAFTERIN = "Erika Gesellschafter";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

async function axe() {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${v.help} → ${n.target.join(" ")}`));
}

test("Manuelle Buchung: Konten nach Namen suchen, auswählen und leeren", async () => {
  await go("/buchungen/neu");
  await kontensuchePruefen(page);
});

test("Manuelle Buchung: Fehler einer Zeile am Feld, was die ganze Buchung betrifft erst danach unter der Tabelle (#1277)", async () => {
  await go("/buchungen/neu");
  const form = page.getByRole("form", { name: "Manuelle Buchung" });
  await form.getByLabel("Buchungstext").fill("Einlage des Gesellschafters");
  await form.getByLabel("Konto Zeile 1").fill("12");
  await form.getByLabel("Soll Zeile 1").fill("100,00");
  await form.getByLabel("Konto Zeile 2").fill("2900");
  await form.getByLabel("Haben Zeile 2").fill("zehn");
  // Vor dem ersten „Buchen“ sagt die Liste schon, was fehlt
  const liste = form.getByRole("status", { name: "Noch nicht buchbar" });
  await expect(liste).toContainText("Zeile 1: Konto hat vier Ziffern");
  await form.getByRole("button", { name: "Buchen" }).click();
  await expect(form.getByLabel("Konto Zeile 1")).toBeFocused();
  await expect(form.getByLabel("Konto Zeile 1")).toHaveAccessibleDescription("Konto hat vier Ziffern.");
  await expect(form.getByLabel("Haben Zeile 2")).toHaveAccessibleDescription("Trag den Betrag im Haben ein, etwa 100,00, oder lass das Feld leer.");
  await expect(form.getByLabel("Soll Zeile 1")).not.toHaveAttribute("aria-invalid");
  // „Soll und Haben sind nicht gleich“ wäre hier nur eine Folge des Betrags
  await expect(liste).toHaveCount(0);

  await form.getByLabel("Konto Zeile 1").fill("3510");
  await form.getByLabel("Haben Zeile 2").fill("50,00");
  await expect(form.getByLabel("Haben Zeile 2")).not.toHaveAttribute("aria-invalid");
  await form.getByRole("button", { name: "Buchen" }).click();
  await expect(form.getByLabel("Konto Zeile 1")).toBeFocused();
  await expect(form.getByLabel("Konto Zeile 1")).toHaveAccessibleDescription("Soll und Haben sind nicht gleich.");
  await expect(liste).toHaveText("Soll und Haben sind nicht gleich.");
  await expect(page).toHaveURL(/\/buchungen\/neu$/);
});

test("Manuelle Buchung: Nach einem gescheiterten Buchen nennt das Formular einen neuen Fehler einer Zeile (Review #1950)", async () => {
  await go("/buchungen/neu");
  const form = page.getByRole("form", { name: "Manuelle Buchung" });
  await form.getByLabel("Buchungstext").fill("Einlage, Verbindung bricht ab");
  await form.getByLabel("Konto Zeile 1").fill("3510");
  await form.getByLabel("Soll Zeile 1").fill("100,00");
  await form.getByLabel("Konto Zeile 2").fill("2900");
  await form.getByLabel("Haben Zeile 2").fill("100,00");
  // Die Prüfung im Formular geht durch, der Server antwortet nicht
  const abbrechen = (route: Route) => (route.request().method() === "POST" ? route.abort() : route.continue());
  await page.route(/_serverFn/, abbrechen);
  await form.getByRole("button", { name: "Buchen" }).click();
  await expect(form.locator(".banner-danger")).toBeVisible();
  await page.unroute(/_serverFn/, abbrechen);
  await expect(page).toHaveURL(/\/buchungen\/neu$/);
  // Ein Tippfehler danach: Vor dem ersten „Buchen“ stand er in der Liste; jetzt muss er irgendwo stehen
  await form.getByLabel("Konto Zeile 1").fill("12");
  await expect(form.getByText(/Konto hat vier Ziffern/)).toBeVisible();
});

test("Eröffnung nicht am 1. Januar: der Fehler steht am Datum und der Fokus dort (Review #971)", async () => {
  await go("/buchungen/neu");
  const form = page.getByRole("form", { name: "Manuelle Buchung" });
  await expect(form).not.toContainText("Der Bank-Anfangsbestand braucht keine Buchung.");
  await form.getByLabel("Eröffnungsbuchung").check();
  await form.getByLabel("Datum").fill(`${currentYear() - 1}-06-30`);
  await form.getByLabel("Buchungstext").fill("Eröffnung am falschen Tag");
  await form.getByLabel("Konto Zeile 1").fill("1800");
  await form.getByLabel("Soll Zeile 1").fill("100,00");
  await form.getByLabel("Konto Zeile 2").fill("9000");
  await form.getByLabel("Haben Zeile 2").fill("100,00");
  await form.getByRole("button", { name: "Buchen" }).click();
  await expect(form.getByLabel("Datum")).toBeFocused();
  await expect(form.getByLabel("Datum")).toHaveAccessibleDescription(/1\. Januar/);
});

test("Eröffnung nach geleertem Datum: „Wähle das Datum.“ steht am Feld, nicht als Meldung des Servers (Review #1608)", async () => {
  await go("/buchungen/neu");
  const form = page.getByRole("form", { name: "Manuelle Buchung" });
  await form.getByLabel("Datum").fill("");
  await form.getByLabel("Eröffnungsbuchung").check();
  await form.getByLabel("Buchungstext").fill("Eröffnung ohne Datum");
  await form.getByLabel("Konto Zeile 1").fill("1800");
  await form.getByLabel("Soll Zeile 1").fill("100,00");
  await form.getByLabel("Konto Zeile 2").fill("9000");
  await form.getByLabel("Haben Zeile 2").fill("100,00");
  await form.getByRole("button", { name: "Buchen" }).click();
  await expect(form.getByLabel("Datum")).toBeFocused();
  await expect(form.getByLabel("Datum")).toHaveAccessibleDescription(/Wähle das Datum/);
});

test("Manuelle Buchung: Stammkapital erfassen, prüfen, stornieren", async () => {
  await go("/buchungen");
  await page.locator(".page-head").getByRole("link", { name: "Buchung erfassen" }).click();
  await page.waitForURL("**/buchungen/neu");
  await warteAufSeite(page);
  expect(await axe(), "/buchungen/neu").toEqual([]);

  // Auch direkt aufgerufen (ohne die Buchungsliste davor) sind die Zeilen eine gestaltete Tabelle mit echten Eingabefeldern
  await go("/buchungen/neu");
  const zeilen = page.getByRole("table", { name: "Buchungszeilen" });
  await expect(zeilen.getByRole("columnheader", { name: "Konto" })).toHaveCSS("text-align", "left");
  await expect(zeilen.getByLabel("Konto Zeile 1")).toHaveCSS("border-radius", "8px");
  await expect(zeilen.getByLabel("Soll Zeile 1")).toHaveCSS("text-align", "right");

  const form = page.getByRole("form", { name: "Manuelle Buchung" });
  await form.getByLabel("Buchungstext").fill("Stammkapital, eingezahlt vom Gesellschafter");
  // Die Bank führt der Bankabgleich; das Formular sagt es, bevor gebucht wird
  await form.getByLabel("Konto Zeile 1").fill("1800");
  await form.getByLabel("Soll Zeile 1").fill("25.000,00");
  await expect(form.getByRole("status", { name: "Noch nicht buchbar" })).toContainText("Konto 1800 führt das Nebenbuch Bank");
  // „Buchen“ bucht nicht, sondern setzt den Fokus in die erste Zeile, die auf die Liste zeigt (DESIGN.md, Gesperrte Knöpfe)
  await form.getByRole("button", { name: "Buchen" }).click();
  await expect(form.getByLabel("Konto Zeile 1")).toBeFocused();
  await expect(form.getByLabel("Konto Zeile 1")).toHaveAccessibleDescription(/Konto 1800 führt das Nebenbuch Bank/);

  await form.getByLabel("Konto Zeile 1").fill("3510");
  await expect(form).toContainText("Verbindlichkeiten gegenüber Gesellschaftern");
  await form.getByLabel("Konto Zeile 2").fill("2900");
  await form.getByLabel("Haben Zeile 2").fill("20.000,00");
  await expect(form).toContainText("Differenz 5.000,00");
  await form.getByRole("button", { name: "Zeile hinzufügen" }).click();
  await form.getByLabel("Konto Zeile 3").fill("2900");
  await form.getByLabel("Haben Zeile 3").fill("5.000,00");
  await form.getByRole("button", { name: "Zeile 3 entfernen" }).click();
  await form.getByLabel("Haben Zeile 2").fill("25.000,00");
  await form.getByRole("button", { name: "Buchen" }).click();

  await page.waitForURL(/\/buchungen\?/);
  const journal = page.getByRole("region", { name: "Buchungen" });
  const row = journal.getByRole("row").filter({ hasText: "Stammkapital, eingezahlt vom Gesellschafter", hasNotText: "Storno:" });
  await expect(row).toContainText("Manuell");
  await expect(row).toContainText("3510");
  await expect(row).toContainText("2900");
  await expect(row).toContainText("25.000,00");
  expect(await axe(), "/buchungen").toEqual([]);

  await row.getByRole("button", { name: "Buchungszeilen anzeigen" }).click();
  const storno = journal.getByRole("button", { name: "Stammkapital, eingezahlt vom Gesellschafter stornieren" });
  await storno.click();
  await faktenZeigen(page, "Datum", "Betrag");
  await bestaetigen(page, "Stornieren");
  await expect(page.getByText("Storniert: Stammkapital, eingezahlt vom Gesellschafter")).toBeVisible();
  await expect(journal.getByRole("row").filter({ hasText: "Storno: Stammkapital" })).toContainText("Gegenbuchung");
  await expect(row).toContainText("storniert");
});

test("Eröffnungsbuchung: Bestände zum 1. Januar, in der Saldenliste als Eröffnung", async () => {
  const year = currentYear();
  await go("/buchungen/neu");
  const form = page.getByRole("form", { name: "Manuelle Buchung" });
  await form.getByLabel("Eröffnungsbuchung").check();
  await expect(form.getByLabel("Datum")).toHaveValue(`01.01.${year}`);
  await form.getByLabel("Buchungstext").fill("Eröffnungsbilanz");
  // In der Eröffnung sind Bank und 9000 erlaubt, Erfolgskonten nicht
  await form.getByLabel("Konto Zeile 1").fill("6300");
  await form.getByLabel("Soll Zeile 1").fill("100,00");
  await expect(form.getByRole("status", { name: "Noch nicht buchbar" })).toContainText("Erfolgskonto");
  await form.getByLabel("Konto Zeile 1").fill("1800");
  await form.getByLabel("Soll Zeile 1").fill("40.000,00");
  await form.getByLabel("Konto Zeile 2").fill("9000");
  await form.getByLabel("Haben Zeile 2").fill("40.000,00");
  await form.getByRole("button", { name: "Buchen" }).click();
  await page.waitForURL(/\/buchungen\?/);
  await expect(page.getByRole("region", { name: "Buchungen" }).getByRole("row").filter({ hasText: "Eröffnungsbilanz" })).toContainText("Eröffnung");

  await go(`/konten?jahr=${year}`);
  const liste = page.getByRole("region", { name: "Saldenliste" });
  await expect(liste.getByRole("columnheader", { name: "Eröffnung" })).toBeVisible();
  await expect(liste.getByRole("row").filter({ hasText: "1800" }).first()).toContainText("40.000,00");
  await expect(page.getByText("Eröffnung = Saldenvortrag aus den Vorjahren")).toBeVisible();
  expect(await axe(), "/konten").toEqual([]);
});

test("Jahresabschluss: Bilanz und GuV der Kleinst-GmbH, Vorjahr abschließen", async () => {
  const year = currentYear();
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await go("/");
  await nav.getByRole("link", { name: "Jahresabschluss" }).click();
  await page.waitForURL(`**/abschluss/${year - 1}`);
  await warteAufSeite(page);

  await go(`/abschluss/${year}`);
  await expect(page.getByRole("note")).toContainText("Entwurf für die Steuerberatung");
  await expect(page.getByRole("region", { name: "Offene Punkte" })).toContainText(`Das Jahr ${year} ist noch nicht vorbei.`);
  // Der Ablauf oben steht bei den offenen Punkten; der nächste Schritt springt zu ihnen (#2115)
  const ablauf = page.getByRole("region", { name: "Ablauf des Jahresabschlusses" });
  await expect(ablauf.getByRole("listitem")).toHaveText(["1Offene Punkte klären", "2Steuern", "3Abschließen", "4E-Bilanz senden", "5Hinterlegen"]);
  await expect(ablauf.locator('[aria-current="step"]')).toHaveText("1Offene Punkte klären");
  await expect(ablauf.getByRole("link", { name: /offenen? Punkte? klären/i })).toHaveAttribute("href", "#issues-heading");
  await expect(ablauf.getByRole("link", { name: "Ausschüttung buchen" })).toHaveCount(0);
  const aktiva = page.getByRole("region", { name: `Aktiva zum 31.12.${year}` });
  await expect(aktiva.getByRole("row", { name: /B\. Umlaufvermögen/ })).toContainText("40.000,00");
  await aktiva.getByRole("button", { name: /B\. Umlaufvermögen/ }).click();
  await expect(aktiva.getByRole("link", { name: "1800" })).toBeVisible();
  await expect(page.getByRole("region", { name: `Passiva zum 31.12.${year}` })).toContainText("Summe Passiva");
  await expect(page.getByRole("region", { name: /Gewinn- und Verlustrechnung/ })).toContainText("1. Umsatzerlöse");
  await expect(page.getByRole("button", { name: `${year} abschließen` })).toBeDisabled();

  // Körperschaft- und Gewerbesteuer: Hebesatz speichern, dann rechnet die Seite
  const steuern = page.getByRole("form", { name: "Angaben zur Körperschaft- und Gewerbesteuer" });
  // Ungültiges meldet sich am eigenen Feld, der Fokus geht aufs erste, gespeichert wird nichts (#1277)
  const hebesatz = steuern.getByLabel("Hebesatz der Gemeinde (%)");
  const vortragKst = steuern.getByLabel(/^Verlustvortrag Körperschaftsteuer/);
  await hebesatz.fill("400,5");
  await vortragKst.fill("zehntausend");
  await steuern.getByRole("button", { name: "Angaben speichern" }).click();
  await expect(hebesatz).toBeFocused();
  await expect(hebesatz).toHaveAccessibleDescription(
    /^Trag den Hebesatz der Gemeinde in ganzen Prozent ein, etwa 400\. In ganzen Prozent, \d{4} mindestens \d+ %\.$/,
  );
  await expect(vortragKst).toHaveAccessibleDescription("Trag den Betrag ein, etwa 10.000,00, oder lass das Feld leer.");
  await expect(page.getByText("Angaben gespeichert.")).toHaveCount(0);
  await hebesatz.fill("400");
  await vortragKst.fill("");
  await steuern.getByRole("button", { name: "Angaben speichern" }).click();
  await expect(page.getByText("Angaben gespeichert.")).toBeVisible();
  const rechnung = page.getByRole("region", { name: `Körperschaft- und Gewerbesteuer ${year}` });
  await expect(rechnung.getByRole("row", { name: /Zu versteuerndes Einkommen/ })).toContainText("0,00");
  await expect(rechnung.getByRole("row", { name: /Gewerbesteuer \(Hebesatz 400 %\)/ })).toBeVisible();
  expect(await axe(), `/abschluss/${year}`).toEqual([]);

  // Das Vorjahr ist leer und vorbei: abschließen mit Rückfrage
  await go(`/abschluss/${year - 1}`);
  const close = page.getByRole("button", { name: `${year - 1} abschließen` });
  await close.click();
  // Der Knopf wird erst mit dem Häkchen frei (#404)
  const rueckfrage = page.getByRole("dialog");
  await expect(rueckfrage.getByRole("button", { name: `${year - 1} abschließen`, exact: true })).toBeDisabled();
  await rueckfrage.getByRole("checkbox", { name: /nicht mehr änderbar/ }).check();
  await bestaetigen(page, `${year - 1} abschließen`);
  await expect(page.getByText(`Das Jahr ${year - 1} ist abgeschlossen.`)).toBeVisible();
  await expect(page.getByRole("region", { name: "Jahr abschließen" })).toContainText("Die Buchungen sind seitdem unverändert.");

  // E-Bilanz des abgeschlossenen Jahres: prüfen (ERiC simuliert), im Verlauf
  const ebilanz = page.getByRole("region", { name: `E-Bilanz ${year - 1}` });
  await expect(ebilanz).toContainText("HGB-Taxonomie 6.9");
  await (await ericSenden(page, "E-Bilanz übermitteln")).getByRole("button", { name: "Nur prüfen" }).click();
  await expect(page.getByText("ERiC hat die Daten geprüft, keine Fehler.")).toBeVisible();
  await expect(page.getByRole("group", { name: "Verlauf der E-Bilanz" })).toContainText("Prüfung");
  expect(await axe(), `/abschluss/${year - 1}`).toEqual([]);

  // Wirtschaftsjahre ab 2027 gehen in der Taxonomie 6.10 (BMF-Schreiben vom 8. Juni 2026), mit Kontennachweis
  await go(`/abschluss/${year + 1}`);
  await expect(page.getByRole("region", { name: `E-Bilanz ${year + 1}` })).toContainText(`HGB-Taxonomie ${year + 1 >= 2027 ? "6.10" : "6.9"}`);
  await expect(page.getByRole("region", { name: `E-Bilanz ${year + 1}` })).toContainText("Kontennachweis");
});

test("Hinterlegung: Registerangaben in den Firmendaten, Bilanz des Vorjahres als PDF", async () => {
  const year = currentYear();
  const regionName = (y: number) => `Hinterlegung beim Unternehmensregister ${y}`;

  // Das laufende Jahr ist nicht vorbei; ein altes, nicht abgeschlossenes Jahr zeigt Hinweis und abgelaufene Frist
  await go(`/abschluss/${year}`);
  await expect(page.getByRole("region", { name: regionName(year) })).toHaveCount(0);
  await go(`/abschluss/${year - 2}`);
  const alt = page.getByRole("region", { name: regionName(year - 2) });
  await expect(alt).toContainText(`Das Jahr ${year - 2} ist noch nicht abgeschlossen.`);
  await expect(alt).toContainText(`Die Frist ist am 31.12.${year - 1} abgelaufen`);

  // Ohne Registergericht und Registernummer gibt es keine Datei
  await go(`/abschluss/${year - 1}`);
  const region = page.getByRole("region", { name: regionName(year - 1) });
  await expect(region.getByText(`Frist: bis 31.12.${year}`)).toBeVisible();
  await expect(region.getByRole("button", { name: "Bilanz als PDF herunterladen" })).toBeVisible();
  // Was hinterlegt wird und was es kostet, steht zugeklappt (#2115); das Register wandelt ein PDF gegen Entgelt um, die
  // Seite nennt Kosten und den Weg übers Webformular
  const kosten = region.getByText(/1,75 Cent je sichtbarem Zeichen/);
  await expect(kosten).toBeHidden();
  await region.getByRole("heading", { name: "Was hinterlegt wird und was es kostet" }).click();
  await expect(kosten).toBeVisible();
  await expect(region).toContainText("1,75 Cent je sichtbarem Zeichen");
  await expect(region).toContainText("Webformular");
  // Gebühren nach dem JVKostG fallen auf jedem Weg an, das Entgelt kommt hinzu (D051, Abschnitte 1 und 2)
  await expect(region).toContainText("Das Register berechnet eine Gebühr und für ein PDF ein Entgelt");
  await expect(region).not.toContainText("Kostenlos");
  await expect(region).toContainText("Das Registergericht fehlt in den Firmendaten.");
  // Am Handy zeigt /einstellungen ohne ?bereich nur die Liste der Bereiche; der Link führt direkt in die Firma
  await expect(region.getByRole("link", { name: "Einstellungen › Firmendaten" })).toHaveAttribute("href", "/einstellungen?bereich=firma#company-register");
  await expect(region.getByRole("button", { name: "Bilanz als PDF herunterladen" })).toBeDisabled();

  await go("/einstellungen");
  const firma = page.getByRole("form", { name: "Firmendaten" });
  await expect(firma.getByRole("textbox", { name: /^Sitz/ })).toHaveAttribute("placeholder", "Bremen");
  await firma.getByLabel("Registergericht").fill("Amtsgericht Bremen");
  await firma.getByLabel("Registernummer").fill("HRB 12345 HB");
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();
  expect(await axe(), "/einstellungen").toEqual([]);

  await go(`/abschluss/${year - 1}`);
  await expect(region).not.toContainText("fehlt in den Firmendaten");
  await expect(region).toContainText("Ohne Vorjahresspalte");
  const form = region.getByRole("form", { name: "Bilanz zur Hinterlegung" });
  await form.getByLabel("Tag der Feststellung").fill(`${year}-01-01`);
  const haftung = form.getByRole("group", { name: /Haftungsverhältnisse/ });
  await expect(haftung.getByLabel("Keine")).toBeChecked();
  await haftung.getByLabel("Ja, folgende").check();
  await haftung.getByLabel(/Angaben, wie sie unter der Bilanz/).fill("Bürgschaft für die Muster KG über 5.000,00 EUR.");
  await expect(form.getByRole("group", { name: /Vorschüsse und Kredite/ }).getByLabel("Keine")).toBeChecked();
  expect(await axe(), `/abschluss/${year - 1} Hinterlegung`).toEqual([]);

  const [download] = await Promise.all([page.waitForEvent("download"), form.getByRole("button", { name: "Bilanz als PDF herunterladen" }).click()]);
  expect(download.suggestedFilename()).toBe(`Bilanz-${year - 1}-Hinterlegung.pdf`);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  expect(Buffer.concat(chunks).subarray(0, 5).toString("latin1")).toBe("%PDF-");
});

test("Jahreserklärung der GmbH: Körperschaft- und Gewerbesteuer, Anteilseigner erfassen", async () => {
  const year = currentYear() - 1;
  await go(`/jahreserklaerung/${year}`);
  await expect(page.getByRole("region", { name: "Gewerbesteuererklärung", exact: true })).toBeVisible();
  const { knopf, punkte } = offenePunkte(page, "Körperschaftsteuererklärung");
  await knopf.click();
  await expect(punkte).toContainText("Die Anteilseigner fehlen.");
  // Der Link führt zu den Angaben auf derselben Seite und schließt das Popover
  await punkte.getByRole("link", { name: "Zu den Angaben" }).click();
  await expect(punkte).toBeHidden();
  await expect(page.locator("#kapg-angaben")).toBeInViewport();

  const form = page.getByRole("form", { name: "Angaben zur Körperschaft- und Gewerbesteuererklärung" });
  await form.getByRole("button", { name: "Anteilseigner hinzufügen" }).click();
  // Leere Pflichtfelder meldet Haben am Feld statt mit der Blase des Browsers, der Fokus geht aufs erste (#1277)
  await form.getByRole("button", { name: "Angaben speichern" }).click();
  const name = form.getByLabel("Name Anteilseigner 1");
  await expect(name).toHaveAccessibleDescription("Trag den Namen ein.");
  await expect(name).toBeFocused();
  await name.fill(GESELLSCHAFTERIN);
  await form.getByLabel("Straße und Hausnummer Anteilseigner 1").fill("Hafenallee 3");
  await form.getByLabel("PLZ und Ort Anteilseigner 1").fill("28217 Bremen");
  const nummer = form.getByLabel("Identifikationsnummer oder Steuernummer Anteilseigner 1");
  await nummer.fill("86095742719");
  const beteiligung = form.getByLabel("Beteiligung in Euro Anteilseigner 1");
  await beteiligung.fill("25.000,00");
  // Mehr als zwei Nachkommastellen rundet Haben nicht still (#1222): Meldung am Feld, der Hinweis dort nennt die Grenze,
  // Fokus im Feld, nichts gespeichert (#1277)
  const anteil = form.getByLabel("Anteil in Prozent Anteilseigner 1");
  await anteil.fill("33,333");
  await form.getByRole("button", { name: "Angaben speichern" }).click();
  await expect(anteil).toHaveAccessibleDescription(
    /^Trag den Anteil in Prozent ein, etwa 50 oder 33,33\.\s+Über 0 bis 100 %, höchstens zwei Nachkommastellen$/,
  );
  await expect(anteil).toBeFocused();
  await expect(page.getByText("Angaben gespeichert.")).toHaveCount(0);
  // Hinweis und Fehler unter dem Anteil verschieben die Zeile nicht, die Eingaben stehen auf einer Höhe (DESIGN.md, Felder)
  const oben = async (feld: Locator) => Math.round((await feld.boundingBox())?.y ?? 0);
  expect([await oben(nummer), await oben(beteiligung)]).toEqual([await oben(anteil), await oben(anteil)]);
  await expect(page.getByRole("region", { name: /^Körperschaftsteuererklärung/ }).first()).toContainText("Die Anteilseigner fehlen.");
  await anteil.fill("100");
  await form.getByRole("button", { name: "Angaben speichern" }).click();
  await expect(page.getByText("Angaben gespeichert.")).toBeVisible();
  await expect(page.getByRole("region", { name: /^Körperschaftsteuererklärung/ }).first()).not.toContainText("Die Anteilseigner fehlen.");
  expect(await axe(), `/jahreserklaerung/${year}`).toEqual([]);
});

test("Ausschüttungen: Steuerabzug berechnen, ohne Gewinnvortrag nicht buchbar", async () => {
  const year = currentYear();
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await go("/");
  await nav.getByRole("link", { name: "Ausschüttungen" }).click();
  await page.waitForURL("**/ausschuettungen");
  await warteAufSeite(page);
  await expect(page.getByRole("heading", { name: `Ausschüttungen ${year}` })).toBeVisible();
  await expect(page.getByText(`Noch keine Ausschüttung, die in ${year} bei den Gesellschaftern ankommt`)).toBeVisible();

  const form = page.getByRole("form", { name: "Neue Ausschüttung" });
  // Beim Tippen meldet das Datumsfeld schon Zwischenstände wie 0002-01-02; das Geschäftsjahr folgt dem fertigen Datum
  await form.getByLabel("Datum des Beschlusses").fill("0002-01-02");
  await form.getByLabel("Datum des Beschlusses").fill(`${year}-01-02`);
  // Vorbelegt mit dem Vorjahr; steht in der Steuerbescheinigung als Zeitraum (Muster II)
  await expect(form.getByLabel("Geschäftsjahr, dessen Gewinn ausgeschüttet wird")).toHaveValue(String(year - 1));
  // Ein nicht lesbarer Betrag: Meldung an genau diesem Feld, Fokus dort, keine Berechnung (#1277)
  const brutto = form.getByLabel("Ausschüttung brutto");
  await brutto.fill("12€50");
  await form.getByRole("button", { name: "Steuerabzug berechnen" }).click();
  await expect(form.getByText("Trag einen Betrag über 0 ein, etwa 30.000,00.")).toBeVisible();
  await expect(brutto).toBeFocused();
  await expect(page.getByRole("region", { name: "Berechnung der Ausschüttung" })).toHaveCount(0);
  await brutto.fill("1.000,00");
  // Auszahlungstag vor dem Beschluss: am Feld statt eines gesperrten „Beschluss buchen“ nach der Berechnung
  const auszahlung = form.getByLabel("Auszahlungstag laut Beschluss (optional)");
  await auszahlung.fill(`${year}-01-01`);
  await form.getByRole("button", { name: "Steuerabzug berechnen" }).click();
  await expect(form.getByText("Wähle einen Tag ab dem Beschluss.")).toBeVisible();
  await expect(auszahlung).toBeFocused();
  await expect(page.getByRole("region", { name: "Berechnung der Ausschüttung" })).toHaveCount(0);
  await auszahlung.fill("");
  await form.getByRole("button", { name: "Steuerabzug berechnen" }).click();
  // Anteilseigner aus den Angaben des Vorjahres; 25 % Kapitalertragsteuer, 5,5 % Soli
  const rechnung = page.getByRole("region", { name: "Berechnung der Ausschüttung" });
  await expect(rechnung.getByRole("row", { name: /^Summe/ })).toContainText("250,00");
  await expect(rechnung.getByRole("row", { name: /^Summe/ })).toContainText("13,75");
  await expect(rechnung).toContainText("mehr lässt sich nicht ausschütten");
  await expect(rechnung.getByRole("button", { name: "Beschluss buchen" })).toBeDisabled();
  expect(await axe(), "/ausschuettungen").toEqual([]);
});

test("Ausschüttung mit Gewinnvortrag buchen, Steuerbescheinigung des Gesellschafters herunterladen", async () => {
  const heute = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const year = Number(heute.slice(0, 4));
  // Gewinnvortrag aus der bisherigen Buchhaltung, damit es etwas auszuschütten gibt
  await go("/buchungen/neu");
  const buchung = page.getByRole("form", { name: "Manuelle Buchung" });
  await buchung.getByLabel("Eröffnungsbuchung").check();
  await buchung.getByLabel("Buchungstext").fill("Gewinnvortrag aus dem Vorjahr");
  await buchung.getByLabel("Konto Zeile 1").fill("9000");
  await buchung.getByLabel("Soll Zeile 1").fill("1.000,00");
  await buchung.getByLabel("Konto Zeile 2").fill("2970");
  await buchung.getByLabel("Haben Zeile 2").fill("1.000,00");
  await buchung.getByRole("button", { name: "Buchen" }).click();
  await page.waitForURL(/\/buchungen\?/);

  await go(`/ausschuettungen?jahr=${year}`);
  const form = page.getByRole("form", { name: "Neue Ausschüttung" });
  await form.getByLabel("Datum des Beschlusses").fill(heute);
  await form.getByLabel("Auszahlungstag laut Beschluss (optional)").fill(heute);
  await form.getByLabel("Ausschüttung brutto").fill("1.000,00");
  await form.getByRole("button", { name: "Steuerabzug berechnen" }).click();
  await page.getByRole("button", { name: "Beschluss buchen" }).click();
  await expect(page.getByText("Ausschüttung gebucht.")).toBeVisible();

  const [y, m, d] = heute.split("-");
  const karte = page.getByRole("region", { name: `Beschluss vom ${d}.${m}.${y}` });
  const bescheinigungen = karte.getByRole("region", { name: "Steuerbescheinigungen" });
  await expect(bescheinigungen).toContainText("Gib jedem Gesellschafter seine Bescheinigung");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    bescheinigungen.getByRole("link", { name: `Steuerbescheinigung ${GESELLSCHAFTERIN} (PDF)` }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`Steuerbescheinigung-${heute}-Erika-Gesellschafter.pdf`);
  const pdf = await readFile((await download.path())!);
  expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(await axe(), "/ausschuettungen mit Ausschüttung").toEqual([]);

  // Am Handy steht „Anmelden“ rechts an der Kante des Kartenkopfs am Ende, die Frist davor (DESIGN.md › Status › Anordnung)
  const vorher = page.viewportSize();
  await page.setViewportSize({ width: 375, height: 812 });
  const kopf = karte.locator(":scope > div").first();
  const status = kopf.locator(".status");
  await expect(status.locator(".status-detail")).toBeVisible();
  const rand = await kopf.evaluate((e) => e.getBoundingClientRect().right);
  const lage = await status.evaluate((e, rechts) => {
    const wort = e.querySelector(".status-label")!.getBoundingClientRect();
    const auskunft = e.querySelector(".status-detail")!.getBoundingClientRect();
    return { wortZuerst: wort.left < auskunft.left, abstand: rechts - wort.right };
  }, rand);
  if (vorher) await page.setViewportSize(vorher);
  expect(lage.wortZuerst).toBe(false);
  expect(Math.abs(lage.abstand)).toBeLessThanOrEqual(8);
});

test("Archiv: Abschluss eines alten Jahres aus dem DATEV-Stapel", async () => {
  const year = currentYear() - 3;
  // Stapel wie aus Lexware Office (SKR04): Eröffnung über 9000, eine Ausgangsrechnung mit Steuerautomatik
  const header = `"EXTF";700;21;"Buchungsstapel";13;${year + 1}0102120000000;;"LO";"";"";1001;12345;${year}0101;4;${year}0101;${year}1231;"Lexware Export";"";1;0;0;"EUR";;"";;;"04";;;"";""`;
  const columns =
    "Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basis-Umsatz;WKZ Basis-Umsatz;Konto;Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum;Belegfeld 1;Belegfeld 2;Skonto;Buchungstext";
  const csv = [
    header,
    columns,
    `25000,00;"S";"EUR";;;;1800;9000;"";0101;"";"";;"Eröffnung Bank"`,
    `25000,00;"S";"EUR";;;;9000;2900;"";0101;"";"";;"Eröffnung Stammkapital"`,
    `1190,00;"S";"EUR";;;;1800;4400;"";1503;"RE-1";"";;"Rechnung RE-1"`,
  ].join("\r\n");

  await go("/einstellungen?bereich=import");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Exporte ablegen");
  await page.getByLabel("Dateien für das Archiv").setInputFiles({ name: `EXTF_Buchungsstapel_${year}.csv`, mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Ins Archiv legen" }).click();
  await expect(page.getByText(`EXTF_Buchungsstapel_${year}.csv: archiviert, 3 Buchungen übernommen.`)).toBeVisible();

  await go(`/archiv?ansicht=buchungen&jahr=${year}`);
  const aufladung = page.getByRole("search", { name: "DATEV-Buchungen filtern" }).getByRole("link", { name: "Aufladung ohne Bezug" });
  await expect(aufladung).toHaveCount(0);
  await go(`/archiv?ansicht=buchungen&jahr=${year}&aufladung=true`);
  await expect(aufladung).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Filter zurücksetzen" }).click();
  const abschluss = page.getByRole("region", { name: `Abschluss aus dem DATEV-Stapel ${year}` });
  await expect(abschluss).toContainText("Eröffnungsbuchungen im Stapel");
  await expect(abschluss).toContainText("Hebesatz");
  const aktiva = page.getByRole("region", { name: `Aktiva zum 31.12.${year}` });
  await expect(aktiva.getByRole("row", { name: "Summe Aktiva" })).toContainText("26.190,00");
  await expect(page.getByRole("region", { name: `Passiva zum 31.12.${year}` }).getByRole("row", { name: "Summe Passiva" })).toContainText("26.190,00");
  await expect(page.getByRole("region", { name: /Gewinn- und Verlustrechnung/ }).getByRole("row", { name: /Umsatzerlöse/ })).toContainText("1.000,00");
  expect(await axe(), "/archiv?ansicht=buchungen").toEqual([]);
});

test("Archiv: ein Jahr aus der Kanzlei in einem Upload, auch wenn sich die Stapel überschneiden; ganz oder gar nicht (#2593)", async () => {
  const year = currentYear() - 4;
  const columns =
    "Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basis-Umsatz;WKZ Basis-Umsatz;Konto;Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum;Belegfeld 1;Belegfeld 2;Skonto;Buchungstext";
  // Stapel wie aus DATEV (SKR04), je Monat einer aus dem Vorsystem und einer für den Lohn
  const stapel = (name: string, herkunft: string, ...zeilen: string[]) => ({
    name,
    mimeType: "text/csv",
    buffer: Buffer.from(
      [
        `"DTVF";700;21;"Buchungsstapel";13;${year + 1}0110100000000;;"${herkunft}";"";"";1001;12345;${year}0101;4;${year}0101;${year}1231;"Kanzlei";"";1;0;0;"EUR";;"";;;"04";;;"";""`,
        columns,
        ...zeilen,
      ].join("\r\n"),
    ),
  });
  const januar = stapel("DTVF_SV_01.csv", "SV", `119,00;"S";"EUR";;;;1800;4400;"";1501;"RE-K1";"";;"Rechnung RE-K1"`);
  const lohn = stapel("DTVF_LO_01.csv", "LO", `1000,00;"S";"EUR";;;;6020;1800;"";3101;"";"";;"Lohn 01"`);
  // Mit einem im Februar nachgebuchten Beleg vom 20.01.: Der Zeitraum überdeckt den Lohn des Januars
  const februar = stapel(
    "DTVF_SV_02.csv",
    "SV",
    `238,00;"S";"EUR";;;;1800;4400;"";1002;"RE-K2";"";;"Rechnung RE-K2"`,
    `59,50;"S";"EUR";;;;6815;1800;"9";2001;"ER-K1";"";;"Bürobedarf"`,
  );
  const maerz = stapel("DTVF_SV_03.csv", "SV", `476,00;"S";"EUR";;;;1800;4400;"";0503;"RE-K3";"";;"Rechnung RE-K3"`);
  const hochladen = async (...dateien: ReturnType<typeof stapel>[]) => {
    await page.getByLabel("Dateien für das Archiv").setInputFiles(dateien);
    await page.getByRole("button", { name: "Ins Archiv legen" }).click();
  };

  await go("/einstellungen?bereich=import");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Exporte ablegen");
  await hochladen(februar, januar, lohn);
  await expect(page.getByText("DTVF_SV_02.csv: archiviert, 2 Buchungen übernommen.")).toBeVisible();
  await expect(page.getByText("DTVF_SV_01.csv: archiviert, 1 Buchung übernommen.")).toBeVisible();
  await expect(page.getByText("DTVF_LO_01.csv: archiviert, 1 Buchung übernommen.")).toBeVisible();

  // Eine schon archivierte Datei hält den ganzen Upload auf: Der März bleibt draußen
  await hochladen(maerz, { ...januar, name: "DTVF_SV_01_kopie.csv" });
  await expect(page.getByText("DTVF_SV_01_kopie.csv: liegt schon im Archiv (als DTVF_SV_01.csv).")).toBeVisible();
  await expect(page.getByText("Keine Datei übernommen: Haben übernimmt einen Upload nur ganz, und 1 von 2 Dateien wurde abgelehnt.")).toBeVisible();
  await hochladen(maerz);
  await expect(page.getByText("DTVF_SV_03.csv: archiviert, 1 Buchung übernommen.")).toBeVisible();
});

test("Eröffnung aus der Schlussbilanz des DATEV-Stapels: prüfen, bestätigen, Kasse und Forderungen stehen drin", async () => {
  const year = currentYear();
  const schluss = year - 1;
  // Stapel des Vorjahres (SKR04): Eröffnung über 9000 mit Bank, Kasse und Stammkapital, eine Rechnung an einen Debitor
  const header = `"EXTF";700;21;"Buchungsstapel";13;${year}0102120000000;;"LO";"";"";1001;12345;${schluss}0101;4;${schluss}0101;${schluss}1231;"Lexware Export";"";1;0;0;"EUR";;"";;;"04";;;"";""`;
  const columns =
    "Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basis-Umsatz;WKZ Basis-Umsatz;Konto;Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum;Belegfeld 1;Belegfeld 2;Skonto;Buchungstext";
  const csv = [
    header,
    columns,
    `25000,00;"S";"EUR";;;;1800;9000;"";0101;"";"";;"Eröffnung Bank"`,
    `25000,00;"S";"EUR";;;;9000;2900;"";0101;"";"";;"Eröffnung Stammkapital"`,
    `300,00;"S";"EUR";;;;1600;9000;"";0101;"";"";;"Eröffnung Kasse"`,
    `300,00;"S";"EUR";;;;9000;3510;"";0101;"";"";;"Eröffnung Gesellschafter"`,
    `1190,00;"S";"EUR";;;;10000;4400;"";1503;"RE-7";"";;"Rechnung RE-7"`,
  ].join("\r\n");
  await go("/einstellungen?bereich=import");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Exporte ablegen");
  await page.getByLabel("Dateien für das Archiv").setInputFiles({ name: `EXTF_Buchungsstapel_${schluss}.csv`, mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Ins Archiv legen" }).click();
  await expect(page.getByText(`EXTF_Buchungsstapel_${schluss}.csv: archiviert, 5 Buchungen übernommen.`)).toBeVisible();

  // Die Eröffnung von Hand aus dem Test oben steht noch: Der Vorschlag sagt es, statt doppelt zu eröffnen
  await go("/buchungen/neu");
  await page.getByRole("form", { name: "Manuelle Buchung" }).getByLabel("Eröffnungsbuchung").check();
  const vorschlag = page.getByRole("region", { name: `Eröffnung aus dem DATEV-Stapel ${schluss}` });
  await expect(vorschlag.getByRole("status", { name: "Eröffnung aus dem Stapel nicht buchbar" })).toContainText("zuerst stornieren");
  await expect(vorschlag.getByRole("button", { name: "Eröffnung buchen" })).toHaveCount(0);

  await go(`/buchungen?jahr=${year}&monat=1`);
  const journal = page.getByRole("region", { name: "Buchungen" });
  // Alle Eröffnungen von Hand stornieren: die Eröffnungsbilanz und den Gewinnvortrag aus dem Ausschüttungs-Test
  for (const text of ["Eröffnungsbilanz", "Gewinnvortrag aus dem Vorjahr"]) {
    await journal.getByRole("row").filter({ hasText: text, hasNotText: "Storno:" }).getByRole("button", { name: "Buchungszeilen anzeigen" }).click();
    const storno = journal.getByRole("button", { name: `${text} stornieren` });
    await storno.click();
    await bestaetigen(page, "Stornieren");
    await expect(page.getByText(`Storniert: ${text}`)).toBeVisible();
  }

  await go("/buchungen/neu");
  await page.getByRole("form", { name: "Manuelle Buchung" }).getByLabel("Eröffnungsbuchung").check();
  await expect(vorschlag).toContainText("Bilanzsumme 26.490,00");
  const zeilen = vorschlag.getByRole("table", { name: `Zeilen der Eröffnung zum 1.1.${year}` });
  await expect(zeilen.getByRole("row").filter({ hasText: "1600" })).toContainText("300,00");
  await expect(zeilen.getByRole("row").filter({ hasText: "1200" })).toContainText("1.190,00");
  await expect(zeilen.getByRole("row").filter({ hasText: "3806" })).toContainText("190,00");
  await expect(zeilen.getByRole("row").filter({ hasText: "2970" })).toContainText("1.000,00");
  await expect(zeilen.getByRole("row", { name: /Summe/ })).toContainText("26.490,00");
  expect(await axe(), "/buchungen/neu mit Vorschlag").toEqual([]);
  const buchen = vorschlag.getByRole("button", { name: "Eröffnung buchen" });
  await buchen.click();
  await bestaetigen(page, "Buchen");

  await page.waitForURL(/\/buchungen\?/);
  await expect(
    page
      .getByRole("region", { name: "Buchungen" })
      .getByRole("row")
      .filter({ hasText: `Eröffnung aus der Schlussbilanz ${schluss}` }),
  ).toContainText("Eröffnung");
  await go(`/konten?jahr=${year}`);
  const liste = page.getByRole("region", { name: "Saldenliste" });
  await expect(liste.getByRole("row").filter({ hasText: "1200" }).first()).toContainText("1.190,00");
  await expect(liste.getByRole("row").filter({ hasText: /^9000/ })).toHaveCount(0);
  await go(`/kasse?jahr=${year}`);
  await expect(page.getByText(/300,00\s€ → 300,00\s€/)).toBeVisible();
});

test("Die Rechtsform ist nach der ersten Buchung fest", async () => {
  await go("/einstellungen");
  await expect(page.getByRole("form", { name: "Firmendaten" }).getByLabel("Rechtsform")).toBeDisabled();
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});

test("Abzug für gmbh-geschaeftsbrief und gmbh-abschluss sichern", async () => {
  await abzugSichern("gmbh", page.context(), "buchhaltung");
});
