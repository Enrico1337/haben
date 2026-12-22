import { filePickerPruefen } from "./dateiauswahl.ts";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";
import { alleFristenZeigen, bestaetigen, faktenZeigen, ueberSchnellsuche } from "./einrichtung.ts";
import { currentDay } from "./daten.ts";
import { anzahlungsbilanzPruefen } from "./anzahlung-bilanz.ts";
import { ericSenden } from "./elster-senden.ts";
import { gehe, warteAufSeite } from "./warten.ts";
import { pickOption } from "./pick-option.ts";
import { abzugEinspielen } from "./abzug.ts";
import { wegWaehlen } from "./bank-panel.ts";
import type { Durchlauf } from "./durchlaeufe.ts";
import { durchlaufSeite } from "./einrichtung.ts";

/**
 * Abschnitt von gmbh (#1742) mit eigenem Server und eigener Datenbank, parallel zu gmbh-geschaeftsbrief und gmbh-abschluss: Sphären, Lohn des
 * Gesellschafter-Geschäftsführers, Lohnsteuerbescheinigung, Minijob mit SV-Meldeportal, Stammdaten der Mitarbeiter und
 * die Anzahlungsbilanz. Beginnt mit dem Abzug nach der Einrichtung als GmbH mit SKR04 in gmbh.spec.ts (e2e/abzug.ts).
 */

const DURCHLAUF = "gmbh-lohn" satisfies Durchlauf;

test.describe.configure({ mode: "serial" });

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser, await abzugEinspielen("gmbh", DURCHLAUF)));
});

test.afterAll(async () => {
  await page.context().close();
});

const go = (path: string) => gehe(page, path);

async function axe() {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${v.help} → ${n.target.join(" ")}`));
}

test("Sphären an KOST1 erfassen, auswerten und wieder ausschalten (#497)", async () => {
  await go("/einstellungen?bereich=konten");
  const karte = page.getByRole("region", { name: "Kostenstellen", exact: true });
  const schalter = karte.getByRole("checkbox", { name: /Sphären erfassen/ });
  const neu = karte.getByRole("form", { name: "Neue Kostenstelle" });
  const auswahl = neu.getByRole("combobox", { name: "Sphäre" });
  await expect(auswahl).toHaveCount(0);
  await schalter.check();
  await expect(karte.getByText("Sphären eingeschaltet.")).toBeVisible();
  const feld = neu.getByRole("combobox", { name: "DATEV-Feld" });
  await pickOption(feld, "KOST2");
  await expect(auswahl).toHaveCount(0);
  await pickOption(feld, "KOST1");
  await pickOption(auswahl, "Ideeller Bereich");
  await neu.getByLabel("Kennung").fill("KULTUR");
  await neu.getByLabel("Name", { exact: true }).fill("Kulturverein");
  await neu.getByRole("button", { name: "Kostenstelle anlegen" }).click();
  await expect(karte.getByText("KOST1 · KULTUR")).toBeVisible();

  await pickOption(auswahl, "Sammelposten");
  await neu.getByLabel("Kennung").fill("9");
  await neu.getByLabel("Name", { exact: true }).fill("Gemeinsame Kosten");
  await neu.getByRole("button", { name: "Kostenstelle anlegen" }).click();
  await expect(karte.getByText("KOST1 · 9")).toBeVisible();

  // Die Auswahllisten nennen die Sphäre unter dem Namen (#3325), das geschlossene Feld nicht
  await go("/anlagen/neu");
  const kost1 = page.getByRole("combobox", { name: "Kostenstelle", exact: true });
  await kost1.click();
  const eintrag = page.getByRole("option", { name: "KULTUR Kulturverein", exact: true });
  await expect(eintrag).toHaveAccessibleDescription("Ideeller Bereich");
  await eintrag.click();
  await expect(kost1).toHaveText("KULTUR Kulturverein");

  await go("/auswertungen");
  await page.getByRole("link", { name: "Sphären", exact: true }).click();
  await page.getByRole("link", { name: "Ideeller Bereich", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Buchungen · Ideeller Bereich" })).toBeVisible();
  const adresse = page.url();

  await go("/einstellungen?bereich=konten");
  await karte.getByRole("button", { name: "Kostenstelle KOST1 KULTUR archivieren" }).click();
  await expect(karte.getByRole("button", { name: "Kostenstelle KOST1 KULTUR wieder aktivieren" })).toBeVisible();
  await schalter.uncheck();
  await expect(karte.getByText("Sphären ausgeschaltet.")).toBeVisible();
  await expect(karte.getByText("Ideeller Bereich", { exact: true })).toHaveCount(0);
  await go(adresse);
  await expect(page.getByRole("heading", { name: /^Auswertungen / })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sphären", exact: true })).toHaveCount(0);
});

/*
 * Lohn im laufenden Monat: Der Test „Jahresabschluss“ schließt das Vorjahr ab, und die Abrechnung bucht am Monatsende. Ein
 * fester Monat läge ab dem Folgejahr im abgeschlossenen Jahr, das Festschreiben schlüge fehl. Die Beträge hängen vom
 * Programmablaufplan des Jahres ab: BMF-Steuerrechner, 6.000 € in Klasse I ohne Renten- und Arbeitslosenversicherung,
 * KVZ 2,9 %, kinderlos, evangelisch.
 */
const LOHN_BMF: Record<number, { lohnsteuer: string; kirchensteuer: string; auszahlung: string; gesamt: string }> = {
  // gesamt: Kz 83 der Lohnsteuer-Anmeldung, Lohnsteuer und Kirchensteuer (kein Soli unter der Freigrenze)
  2026: { lohnsteuer: "1.289,33", kirchensteuer: "116,03", auszahlung: "4.594,64", gesamt: "1.405,36" },
};
const [lohnJahr, lohnMonat, lohnTag] = currentDay().split("-").map(Number) as [number, number, number];
const mm = String(lohnMonat).padStart(2, "0");
const lohnMonatsname = new Date(lohnJahr, lohnMonat - 1, 1).toLocaleString("de-DE", { month: "long" });
const lohnLetzter = new Date(lohnJahr, lohnMonat, 0).getDate();
const zahlungTag = `${String(lohnTag).padStart(2, "0")}.${mm}.${String(lohnJahr).slice(2)}`;
const lohnText = `Lohn ${lohnMonatsname} ${lohnJahr} · Erika Gesellschafter`;
const lohnSeite = `/lohn?jahr=${lohnJahr}&monat=${lohnMonat}`;
const buchungenSeite = `/buchungen?jahr=${lohnJahr}&monat=${lohnMonat}`;

test("Lohn: Gesellschafter-Geschäftsführer anlegen, im laufenden Monat abrechnen, festschreiben und buchen, PDF, Lohnkonto, Auszahlung und Storno", async () => {
  const bmf = LOHN_BMF[lohnJahr];
  test.skip(!bmf, `Beträge für ${lohnJahr} aus dem BMF-Steuerrechner in LOHN_BMF ergänzen`);
  await go(lohnSeite);
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await expect(nav.getByRole("group", { name: "Personal" }).getByRole("link", { name: "Lohn" })).toBeVisible();
  await expect(page.getByText(/Noch keine Mitarbeiter\. Den ersten legst du mit „Mitarbeiter anlegen“ an/)).toBeVisible();
  expect(await axe(), "/lohn ohne Mitarbeiter").toEqual([]);
  await page.getByRole("link", { name: "Mitarbeiter anlegen" }).click();
  await page.waitForURL("**/lohn/mitarbeiter/neu");
  await warteAufSeite(page);
  expect(await axe(), "/lohn/mitarbeiter/neu").toEqual([]);

  const form = page.getByRole("form", { name: "Stammdaten des Mitarbeiters" });
  await form.getByLabel("Vorname").fill("Erika");
  await form.getByLabel("Nachname").fill("Gesellschafter");
  await form.getByLabel("Straße und Hausnummer").fill("Lindenweg 1");
  await form.getByLabel("PLZ").fill("28195");
  await form.getByLabel("Ort", { exact: true }).fill("Bremen");
  await form.getByLabel("Geburtsdatum").fill("1980-04-12");
  await form.getByLabel("IBAN für die Auszahlung").fill("DE89 3704 0044 0532 0130 00");
  await expect(form.getByLabel("Art der Beschäftigung")).toHaveValue("ggf");
  await form.getByLabel("Monatsgehalt brutto in Euro").fill("6.000,00");
  await form.getByLabel("Eintritt", { exact: true }).fill("2024-01-01");
  await form.getByLabel("Statusfeststellung (§ 7a SGB IV)").selectOption("versicherungsfrei");
  await form.getByLabel("Steuer-ID").fill("86095742719");
  await form.getByLabel("Kirchensteuermerkmal").selectOption("ev");
  await form.getByLabel("Zusatzbeitrag der Kasse in Prozent").fill("2,90");
  await form.getByLabel(/Zuschlag für Kinderlose/).check();
  await form.getByRole("button", { name: "Mitarbeiter anlegen" }).click();
  await page.waitForURL(/\/lohn$/);

  await go(lohnSeite);
  const monat = page.getByRole("form", { name: `${lohnMonatsname} ${lohnJahr} abrechnen` });
  await monat.getByLabel("Zahltag").fill(`${lohnJahr}-${mm}-28`);
  await monat.getByRole("button", { name: "Monat abrechnen" }).click();
  await expect(page.getByText("Ein Entwurf angelegt.")).toBeVisible();

  const mitarbeiterin = page.getByRole("region", { name: "Erika Gesellschafter" });
  const abrechnung = mitarbeiterin.getByRole("region", { name: new RegExp(`^1\\. Abrechnung Stufe A, Zahltag 28\\.${mm}\\.${lohnJahr}`) });
  await expect(abrechnung.getByRole("row", { name: "Lohnsteuer" })).toContainText(`-${bmf!.lohnsteuer}`);
  await expect(abrechnung.getByRole("row", { name: "Kirchensteuer" })).toContainText(`-${bmf!.kirchensteuer}`);
  await expect(abrechnung.getByText("Entwurf", { exact: true })).toBeVisible();
  expect(await axe(), "/lohn mit Entwurf").toEqual([]);
  const entwurfPdf = await page.request.get((await abrechnung.getByRole("link", { name: "Entwurf ansehen (PDF)" }).getAttribute("href"))!);
  expect((await entwurfPdf.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");

  await abrechnung.getByRole("button", { name: "Festschreiben" }).click();
  await faktenZeigen(page, "Person", "Brutto", "Auszahlung");
  await bestaetigen(page, "Festschreiben");
  await expect(page.getByText("Abrechnung festgeschrieben.")).toBeVisible();
  await expect(abrechnung.getByText("Festgeschrieben und gebucht", { exact: true })).toBeVisible();
  const pdf = await page.request.get((await abrechnung.getByRole("link", { name: "Entgeltabrechnung (PDF)" }).getAttribute("href"))!);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");

  // Lohnkonto des Jahres (§ 41 EStG) als CSV und PDF
  const mitarbeiterLink = page.getByRole("link", { name: "Erika Gesellschafter", exact: true });
  const id = (await mitarbeiterLink.getAttribute("href"))!.split("/").pop();
  const csv = await (await page.request.get(`/api/lohn/lohnkonto/${id}/${lohnJahr}/csv`)).text();
  expect(csv).toContain(`Lohnkonto;${lohnJahr}`);
  expect(csv).toContain(`28.${mm}.${lohnJahr};${mm}/${lohnJahr};Abrechnung;StKl I, Kfb 0, ev;6000,00;6000,00;0,00;0,00;${bmf!.lohnsteuer.replace(".", "")}`);
  const konto = await page.request.get(`/api/lohn/lohnkonto/${id}/${lohnJahr}/pdf`);
  expect((await konto.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");

  // Lohnsteuer-Anmeldung des Monats: Kennzahlen aus der festgeschriebenen Abrechnung, Ausfüllliste ohne Hersteller-ID, prüfen
  await go(lohnSeite);
  await page.getByRole("link", { name: "Lohnsteuer-Anmeldung" }).click();
  await page.waitForURL(/\/lohn\/anmeldung\/\d{4}(-(\d{2}|Q[1-4]))?$/);
  await go(`/lohn/anmeldung/${lohnJahr}-${mm}`);
  const turnus = page.getByRole("region", { name: `Anmeldungszeitraum ${lohnJahr}` });
  await turnus.getByLabel(`Anmeldungszeitraum ${lohnJahr}`).selectOption("monatlich");
  await turnus.getByRole("button", { name: "Speichern" }).click();
  await expect(turnus.getByText("Anmeldungszeitraum gespeichert.")).toBeVisible();
  await expect(turnus.getByText("monatlich (festgelegt)")).toBeVisible();
  const kennzahlen = page.getByRole("table", { name: `Kennzahlen ${lohnMonatsname} ${lohnJahr}` });
  await expect(kennzahlen.getByRole("row", { name: /Summe der einzubehaltenden Lohnsteuer/ })).toContainText(bmf!.lohnsteuer);
  await expect(kennzahlen.getByRole("row", { name: /Evangelische Kirchensteuer/ })).toContainText(bmf!.kirchensteuer);
  await expect(kennzahlen.getByRole("row", { name: /Gesamtbetrag/ })).toContainText(bmf!.gesamt);
  await expect(kennzahlen.getByRole("row", { name: /Zahl der Arbeitnehmer/ })).toContainText("1");
  await expect(page.getByText(/Der Zeitraum endet erst am/)).toBeVisible();
  const liste = page.getByRole("table", { name: "Ausfüllliste für Mein ELSTER" });
  await expect(liste.getByRole("row", { name: /laufendes Jahr \(Kz 42\)/ })).toContainText(bmf!.lohnsteuer.replace(".", ""));
  await (await ericSenden(page, "Anmeldung an das Finanzamt")).getByRole("button", { name: "Nur prüfen" }).click();
  await expect(page.getByText("ERiC hat die Daten geprüft, keine Fehler.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Verlauf" }).locator(".verlauf-zeile", { hasText: "Prüfung" })).toContainText("OK");
  expect(await axe(), "/lohn/anmeldung").toEqual([]);
  await go("/fristen");
  await alleFristenZeigen(page);
  await expect(page.getByText(`Lohnsteuer-Anmeldung ${lohnMonatsname} ${lohnJahr}`, { exact: true }).first()).toBeVisible();

  // Buchung am Monatsende (SKR04): Geschäftsführergehalt an Verbindlichkeiten aus Lohn und Gehalt bzw. Lohn- und Kirchensteuer
  await go(buchungenSeite);
  const journal = page.getByRole("region", { name: "Buchungen" });
  const lohnzeile = journal.getByRole("row").filter({ hasText: lohnText });
  await expect(lohnzeile).toContainText(`${lohnLetzter}.${mm}.`);
  await expect(lohnzeile.getByRole("link", { name: "Lohn" })).toBeVisible();
  await expect(lohnzeile).toContainText("6024");
  await expect(lohnzeile).toContainText("3720");
  await expect(lohnzeile).toContainText("6.000,00");
  await lohnzeile.getByRole("button", { name: "Buchungszeilen anzeigen" }).click();
  await expect(journal.getByText("3730").first()).toBeVisible();
  expect(await axe(), "/buchungen mit Lohn").toEqual([]);

  // Auszahlung im Bankabgleich: Lohn/Gehalt an Mitarbeiter gleicht 3720 aus
  const auszug =
    "\ufeff" +
    `"Girokonto";"DE89 3704 0044 0532 0130 00"\n""\n"Kontostand vom ${zahlungTag}:";"35.405,36 €"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `"${zahlungTag}";"${zahlungTag}";"Gebucht";"Nordlicht Software GmbH";"Erika Gesellschafter";"Gehalt ${mm}/${lohnJahr}";"Ausgang";"DE89370400440532013000";"-${bmf!.auszahlung}";"";"";""\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "lohn.csv", mimeType: "text/csv", buffer: Buffer.from(auszug) }]);
  await expect(page.getByText(/1 neuer Umsatz|1 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  await go("/bank");
  await page
    .getByRole("link", { name: /Erika Gesellschafter/ })
    .first()
    .click();
  await warteAufSeite(page);
  await expect(page.getByRole("heading", { name: "Erika Gesellschafter" })).toBeVisible();
  await wegWaehlen(page.getByRole("complementary", { name: "Zuordnung" }), "Direkt buchen");
  await page.getByLabel("Buchen als").selectOption({ label: "Lohn/Gehalt an Mitarbeiter" });
  expect(await axe(), "/bank Lohnzahlung").toEqual([]);
  await page.getByRole("button", { name: "Buchen", exact: true }).click();
  // Der einzige Umsatz bleibt ausgewählt, jetzt zugeordnet
  await expect(page.getByRole("complementary", { name: "Zuordnung" }).getByRole("button", { name: "Aufheben" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Zuordnung" })).toContainText("Lohn/Gehalt");
  await go(`/konten/3720?jahr=${lohnJahr}&zeitraum=jahr`);
  await expect(page.getByRole("heading", { name: /3720/ })).toContainText("Verbindlichkeiten aus Lohn und Gehalt");
  await expect(page.getByText(lohnText)).toBeVisible();
  await expect(page.getByText(/Erika Gesellschafter · Lohn\/Gehalt/)).toBeVisible();

  // Storno: die Abrechnung bleibt, daneben ein neuer Entwurf für denselben Monat; die Buchung wird gegengebucht
  await go(lohnSeite);
  await abrechnung.getByRole("button", { name: "Stornieren" }).click();
  await page.getByRole("dialog").getByLabel("Grund des Stornos").fill("Gehalt rückwirkend geändert");
  await faktenZeigen(page, "Person", "Brutto", "Auszahlung");
  await bestaetigen(page, "Stornieren");
  await expect(mitarbeiterin.getByText(/^Storniert am/)).toBeVisible();
  await expect(mitarbeiterin.getByRole("region", { name: /Abrechnung Stufe A/ })).toHaveCount(2);
  await expect(mitarbeiterin.getByText("Grund des Stornos: Gehalt rückwirkend geändert")).toBeVisible();
  expect(await axe(), "/lohn nach Storno").toEqual([]);
  await go(buchungenSeite);
  const gegen = page
    .getByRole("region", { name: "Buchungen" })
    .getByRole("row")
    .filter({ hasText: new RegExp(`Storno vom .*: ${lohnText}`) });
  await expect(gegen).toContainText("Gegenbuchung");
  await expect(gegen).toContainText("6.000,00");
  await go(lohnSeite);

  await mitarbeiterLink.click();
  await page.waitForURL(/\/lohn\/mitarbeiter\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Erika Gesellschafter");
  expect(await axe(), "/lohn/mitarbeiter/<id>").toEqual([]);
});

/*
 * Lohnsteuerbescheinigung im laufenden Jahr: Ein Geschäftsführer, der nur im Vormonat beschäftigt war, hat ein
 * abgeschlossenes Lohnkonto (§ 41b Abs. 1 EStG); Erika aus dem Test davor hat nach dem Storno nur einen Entwurf. Ab 2026 übermittelt Haben
 * nicht über ERiC (LSTMitteilung), sondern vermerkt die Übermittlung im ELSTER-Portal. Im Januar liegt der Vormonat im
 * abgeschlossenen Vorjahr: dann übersprungen.
 */
test("Lohnsteuerbescheinigung: Austritt im Vormonat, Werte, Entwurf und Ausdruck, Übermittlung im ELSTER-Portal vermerken, Frist, Stornierung", async () => {
  const bmf = LOHN_BMF[lohnJahr];
  test.skip(!bmf || lohnMonat === 1, `Im Januar oder ohne Beträge für ${lohnJahr} in LOHN_BMF`);
  const vm = lohnMonat - 1;
  const vmm = String(vm).padStart(2, "0");
  const vmName = new Date(lohnJahr, vm - 1, 1).toLocaleString("de-DE", { month: "long" });
  const vmLetzter = String(new Date(lohnJahr, vm, 0).getDate()).padStart(2, "0");

  await go("/lohn/mitarbeiter/neu");
  const form = page.getByRole("form", { name: "Stammdaten des Mitarbeiters" });
  await form.getByLabel("Vorname").fill("Max");
  await form.getByLabel("Nachname").fill("Kurzzeit");
  await form.getByLabel("Straße und Hausnummer").fill("Am Deich 7");
  await form.getByLabel("PLZ").fill("28199");
  await form.getByLabel("Ort", { exact: true }).fill("Bremen");
  await form.getByLabel("Geburtsdatum").fill("1975-09-30");
  await form.getByLabel("IBAN für die Auszahlung").fill("DE89 3704 0044 0532 0130 00");
  await form.getByLabel("Monatsgehalt brutto in Euro").fill("6.000,00");
  await form.getByLabel("Eintritt", { exact: true }).fill(`${lohnJahr}-${vmm}-01`);
  await form.getByLabel("Austritt (optional)").fill(`${lohnJahr}-${vmm}-${vmLetzter}`);
  await form.getByLabel("Statusfeststellung (§ 7a SGB IV)").selectOption("versicherungsfrei");
  await form.getByLabel("Steuer-ID").fill("47291830467");
  await form.getByLabel("Kirchensteuermerkmal").selectOption("ev");
  await form.getByLabel("Zusatzbeitrag der Kasse in Prozent").fill("2,90");
  await form.getByLabel(/Zuschlag für Kinderlose/).check();
  await form.getByRole("button", { name: "Mitarbeiter anlegen" }).click();
  await page.waitForURL(/\/lohn$/);

  // Vormonat abrechnen: Max festschreiben, Erikas Entwurf wieder löschen
  await go(`/lohn?jahr=${lohnJahr}&monat=${vm}`);
  const monat = page.getByRole("form", { name: `${vmName} ${lohnJahr} abrechnen` });
  await monat.getByLabel("Zahltag").fill(`${lohnJahr}-${vmm}-28`);
  await monat.getByRole("button", { name: "Monat abrechnen" }).click();
  await expect(page.getByText("2 Entwürfe angelegt.")).toBeVisible();
  const max = page.getByRole("region", { name: "Max Kurzzeit" }).getByRole("region", { name: /^1\. Abrechnung Stufe A/ });
  await max.getByRole("button", { name: "Festschreiben" }).click();
  await bestaetigen(page, "Festschreiben");
  await expect(max.getByText("Festgeschrieben und gebucht", { exact: true })).toBeVisible();
  const erika = page.getByRole("region", { name: "Erika Gesellschafter" });
  await erika.getByRole("button", { name: "Entwurf löschen" }).click();
  await bestaetigen(page, "Entwurf löschen");
  await expect(erika.getByRole("button", { name: "Entwurf löschen" })).toHaveCount(0);

  await page.getByRole("link", { name: `Lohnsteuerbescheinigungen ${lohnJahr}` }).click();
  await page.waitForURL(`**/lohn/bescheinigung/${lohnJahr}`);
  await warteAufSeite(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Lohnsteuerbescheinigungen ${lohnJahr}`);
  await expect(page.getByText(/LSTMitteilung über ElsterKMV/)).toBeVisible();
  const karte = page.getByRole("region", { name: "Max Kurzzeit" });
  await expect(karte).toContainText("bereit zur Übermittlung");
  await expect(karte.getByRole("row", { name: /^1\. Bescheinigungszeitraum/ })).toContainText(`01.${vmm}.${lohnJahr} – ${vmLetzter}.${vmm}.${lohnJahr}`);
  await expect(karte.getByRole("row", { name: /^3\. Bruttoarbeitslohn/ })).toContainText("6.000,00");
  await expect(karte.getByRole("row", { name: /^4\. Lohnsteuer/ })).toContainText(bmf!.lohnsteuer);
  await expect(karte.getByRole("row", { name: /^6\. Kirchensteuer/ })).toContainText(bmf!.kirchensteuer);
  // Erika hat nach dem Storno nur einen Entwurf: noch nicht fertig
  await expect(page.getByRole("region", { name: "Erika Gesellschafter" })).toContainText(`Für ${lohnMonatsname} gibt es einen Entwurf`);
  expect(await axe(), `/lohn/bescheinigung/${lohnJahr}`).toEqual([]);

  // Den Namen des Finanzamts haben die Firmendaten aus der Steuernummer; ohne ihn gäbe es keinen Ausdruck (bescheinigung.test.ts)
  await expect(page.getByText(/Firmendaten: /)).toHaveCount(0);

  const entwurf = await page.request.get((await karte.getByRole("link", { name: /Ausdruck/ }).getAttribute("href"))!);
  expect(entwurf.headers()["content-disposition"]).toContain("Entwurf");
  expect((await entwurf.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");

  // Im ELSTER-Portal übermittelt: Tag und Transferticket vermerken
  const vermerk = karte.getByRole("form", { name: "Bescheinigung im ELSTER-Portal vermerken: Max Kurzzeit" });
  await vermerk.getByLabel("Transferticket").fill("et9f3k2m7q1x");
  await vermerk.getByRole("button", { name: "Übermittlung vermerken" }).click();
  await expect(karte.getByText("Nr. 2 · übermittelt")).toBeVisible();
  await expect(karte.getByRole("group", { name: "Verlauf Max Kurzzeit" })).toContainText("Transferticket et9f3k2m7q1x");
  const ausdruck = await page.request.get((await karte.getByRole("link", { name: /Ausdruck/ }).getAttribute("href"))!);
  expect(ausdruck.headers()["content-disposition"]).not.toContain("Entwurf");
  expect((await ausdruck.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(await axe(), `/lohn/bescheinigung/${lohnJahr} übermittelt`).toEqual([]);

  // Frist bis Ende Februar des Folgejahres, offen wegen Erikas Entwurf
  await go("/fristen");
  await alleFristenZeigen(page);
  await expect(page.getByText(`Lohnsteuerbescheinigungen ${lohnJahr}`)).toBeVisible();
  expect(await axe(), "/fristen mit Lohnsteuerbescheinigung").toEqual([]);

  // Stornierung im Portal vermerken: danach wieder bereit für eine neue Bescheinigung
  await go(`/lohn/bescheinigung/${lohnJahr}`);
  const storno = karte.getByRole("form", { name: "Stornierung im ELSTER-Portal vermerken: Max Kurzzeit" });
  await storno.getByLabel("Transferticket").fill("et9f3k2m7q2y");
  await storno.getByLabel("Grund").fill("Test der Stornierung");
  await storno.getByRole("button", { name: "Stornierung vermerken" }).click();
  await expect(karte.getByText("Nr. 2 · storniert")).toBeVisible();
  await expect(karte.getByRole("form", { name: "Bescheinigung im ELSTER-Portal vermerken: Max Kurzzeit" })).toBeVisible();
  expect(await axe(), `/lohn/bescheinigung/${lohnJahr} storniert`).toEqual([]);
});

/*
 * SV-Meldeportal im laufenden Monat (docs/lohn-plan.md, PR 6): Minijob ab dem Ersten anlegen, abrechnen und festschreiben;
 * die Ausfüllliste zeigt den Beitragsnachweis an die Minijob-Zentrale und die Anmeldung, der Vermerk mit Protokoll
 * erledigt die Frist. Läuft nach der Lohnsteuerbescheinigung, damit deren Personalnummern unverändert bleiben. Beträge: 520 € × 13 % KV-Pauschale = 67,60 €, × 2 % Pauschsteuer = 10,40 €.
 */
test("SV-Meldeportal: Minijob abrechnen, Beitragsnachweis und Anmeldung abtippen, Abgabe mit Protokoll vermerken", async () => {
  test.skip(!LOHN_BMF[lohnJahr], `Werte für ${lohnJahr} fehlen`);
  await go("/lohn/mitarbeiter/neu");
  const form = page.getByRole("form", { name: "Stammdaten des Mitarbeiters" });
  await form.getByLabel("Vorname").fill("Mia");
  await form.getByLabel("Nachname").fill("Aushilfe");
  await form.getByLabel("Straße und Hausnummer").fill("Deichstraße 7");
  await form.getByLabel("PLZ").fill("28195");
  await form.getByLabel("Ort", { exact: true }).fill("Bremen");
  await form.getByLabel("Geburtsdatum").fill("2001-09-03");
  await form.getByLabel("Art der Beschäftigung").selectOption("minijob");
  await form.getByLabel("Monatsgehalt brutto in Euro").fill("520,00");
  await form.getByLabel("Eintritt", { exact: true }).fill(`${lohnJahr}-${mm}-01`);
  await form.getByLabel("Steuer-ID").fill("47291830467");
  await form.getByLabel("Versicherungsnummer").fill("12030901A123");
  await form.getByLabel("Personengruppe").fill("109");
  await form.getByLabel("Beitragsgruppenschlüssel").fill("6100");
  await form.getByLabel("Tätigkeitsschlüssel").fill("512220000");
  await form.getByRole("button", { name: "Mitarbeiter anlegen" }).click();
  await page.waitForURL(/\/lohn$/);

  await go(lohnSeite);
  await page
    .getByRole("form", { name: `${lohnMonatsname} ${lohnJahr} abrechnen` })
    .getByRole("button", { name: "Monat abrechnen" })
    .click();
  await expect(page.getByText("Ein Entwurf angelegt.")).toBeVisible();
  const abrechnung = page.getByRole("region", { name: "Mia Aushilfe" }).getByRole("region", { name: /^1\. Abrechnung Stufe B/ });
  await abrechnung.getByRole("button", { name: "Festschreiben" }).click();
  await bestaetigen(page, "Festschreiben");
  await expect(abrechnung.getByText("Festgeschrieben und gebucht", { exact: true })).toBeVisible();

  await page
    .getByRole("navigation", { name: "Hauptnavigation" })
    .getByRole("group", { name: "Personal" })
    .getByRole("link", { name: "SV-Meldeportal" })
    .click();
  await page.waitForURL("**/sv-meldeportal");
  await warteAufSeite(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`SV-Meldeportal ${lohnMonatsname} ${lohnJahr}`);
  await expect(page.getByText("Haben übermittelt nicht an die Sozialversicherung.")).toBeVisible();
  await expect(page.getByText(/Erika Gesellschafter.*\(Gesellschafter-Geschäftsführer ohne Sozialversicherungspflicht\)/)).toBeVisible();
  expect(await axe(), "/sv-meldeportal").toEqual([]);

  const nachweis = page.getByRole("region", { name: `Beitragsnachweis ${lohnMonatsname} ${lohnJahr} · Minijob-Zentrale` });
  await expect(nachweis.getByText("Offen", { exact: true })).toBeVisible();
  await expect(nachweis.getByRole("row", { name: /Betriebsnummer der Einzugsstelle/ })).toContainText("98000006");
  await expect(nachweis.getByRole("row", { name: /Pauschalbeiträge zur Krankenversicherung/ })).toContainText("67,60");
  await expect(nachweis.getByRole("row", { name: /Einheitliche Pauschsteuer/ })).toContainText("10,40");
  await expect(nachweis.getByRole("row", { name: /Steuernummer des Arbeitgebers/ })).toContainText("60 145 12347");

  const anmeldung = page.getByRole("region", { name: `Anmeldung Mia Aushilfe (Beginn 01.${mm}.${lohnJahr})` });
  await expect(anmeldung.getByRole("row", { name: /Meldegrund/ })).toContainText("10");
  await expect(anmeldung.getByRole("row", { name: /Versicherungsnummer/ })).toContainText("12030901A123");
  await expect(anmeldung.getByRole("row", { name: /^Beitragsgruppe/ })).toContainText("6100");
  await expect(anmeldung.getByRole("row", { name: /Staatsangehörigkeit/ })).toContainText("kennt Haben nicht");

  // Abgabe vermerken, mit Protokoll aus dem Portal
  const vermerk = nachweis.getByRole("form", { name: /^Abgabe vermerken/ });
  const protokollFeld = vermerk.locator(".field", { has: page.getByText("Protokoll (PDF oder Bild, optional)", { exact: true }) });
  const protokollDialog = await filePickerPruefen(page, protokollFeld, "Protokoll zum Beitragsnachweis");
  await protokollDialog.setFiles({ name: "protokoll.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% Protokoll\n%%EOF\n") });
  await expect(protokollFeld.locator(".file-picker-name")).toHaveText("protokoll.pdf");
  await vermerk.getByRole("button", { name: "Im Portal abgegeben" }).click();
  await expect(nachweis.getByText("Vermerkt: im Portal abgegeben.")).toBeVisible();
  // Nach dem Vermerk ist das Feld wieder leer, auch in der Anzeige
  await expect(vermerk.locator(".file-picker-name")).toHaveText("Keine Datei gewählt");
  await expect(nachweis.getByText("Abgegeben", { exact: true })).toBeVisible();
  const protokoll = await page.request.get((await nachweis.getByRole("link", { name: "Protokoll protokoll.pdf" }).getAttribute("href"))!);
  expect((await protokoll.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(await axe(), "/sv-meldeportal mit Vermerk").toEqual([]);
  // Zurücknehmen fragt in einem Dialog nach dem Grund (#355, statt eines Formulars zum Aufklappen); Abbrechen lässt den Vermerk stehen
  await nachweis.getByRole("button", { name: "Vermerk zurücknehmen" }).click();
  const ruecknahme = page.getByRole("dialog", { name: /^Vermerk zurücknehmen: / });
  await expect(ruecknahme.getByLabel("Grund")).toBeFocused();
  await ruecknahme.getByRole("button", { name: "Abbrechen" }).click();
  await expect(ruecknahme).toBeHidden();
  await expect(nachweis.getByText("Abgegeben", { exact: true })).toBeVisible();

  // Fristen: die Anmeldung ist offen, der Beitragsnachweis erledigt
  await go("/fristen");
  await alleFristenZeigen(page);
  await expect(page.getByRole("row", { name: new RegExp(`Anmeldung Mia Aushilfe \\(Beginn 01\\.${mm}\\.${lohnJahr}\\)`) })).toBeVisible();
  // „Erledigt“ ist eine Zeile eines Accordions (#355), die Zahl steht als Auskunft dahinter
  await page.locator("summary", { hasText: "Erledigt" }).click();
  await expect(page.getByRole("row", { name: new RegExp(`Beitragsnachweis ${lohnMonatsname} ${lohnJahr} · Minijob-Zentrale`) })).toBeVisible();
});

test("Mitarbeiter: Beim Wechsel ohne Neuladen bleiben „Stammdaten gespeichert.“ und ein Fehler des vorigen nicht stehen (#1843)", async () => {
  // Erika und Mia aus den Tests davor
  test.skip(!LOHN_BMF[lohnJahr], `Werte für ${lohnJahr} fehlen`);
  const erika = page.getByRole("heading", { level: 1, name: "Erika Gesellschafter" });
  const speichern = page.getByRole("button", { name: "Speichern", exact: true });
  const gespeichert = page.getByRole("status").filter({ hasText: "Stammdaten gespeichert." });
  const fehler = page.getByRole("alert");
  await go("/lohn");
  await ueberSchnellsuche(page, "Erika Gesellschafter", /Erika Gesellschafter\s*Personalnr/);
  await expect(erika).toBeVisible();
  // Dieselbe Person gespeichert: Die Meldung bleibt
  await speichern.click();
  await expect(gespeichert).toBeVisible();

  // Bei der anderen scheitert das Speichern
  await ueberSchnellsuche(page, "Mia Aushilfe", /Mia Aushilfe\s*Personalnr/);
  await expect(page.getByRole("heading", { level: 1, name: "Mia Aushilfe" })).toBeVisible();
  await expect(gespeichert).toHaveCount(0);
  const abbrechen = (route: Route) => (route.request().method() === "POST" ? route.abort() : route.continue());
  await page.route(/_serverFn/, abbrechen);
  await speichern.click();
  await expect(fehler).toBeVisible();
  await page.unroute(/_serverFn/, abbrechen);

  // Zurück zu Erika: weder ihre Meldung von vorhin noch der Fehler bei Mia
  await ueberSchnellsuche(page, "Erika Gesellschafter", /Erika Gesellschafter\s*Personalnr/);
  await expect(erika).toBeVisible();
  await expect(fehler).toHaveCount(0);
  await expect(gespeichert).toHaveCount(0);
});
test("Anzahlungsbilanz: Anforderungen getrennt und verdiente Forderung nach Papierstorno sichtbar (#750)", async () => {
  test.setTimeout(120_000);
  await anzahlungsbilanzPruefen(page);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});
