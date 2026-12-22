import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { FORM01 } from "@haben/core";
import { bestaetigen, durchlaufSeite } from "./einrichtung.ts";
import { currentDay, currentYear } from "./daten.ts";
import { offenePunkte, vermerkDialog, vermerkKarte } from "./elster-senden.ts";
import { amHandy, perTastaturBisSpalte } from "./handy-tabelle.ts";
import { gehe, warteAufSeite } from "./warten.ts";
import { optionList, pickOption } from "./pick-option.ts";
import { abzugEinspielen } from "./abzug.ts";
import { wegWaehlen } from "./bank-panel.ts";
import type { Durchlauf } from "./durchlaeufe.ts";
/**
 * Abschnitt von gmbh mit eigenem Server und eigener Datenbank, parallel zu gmbh-geschaeftsbrief: Restlaufzeiten, Tabellen am Handy, Fahrzeug der GmbH,
 * Anzeige nach Rechtsform, Jahreserklärung, BWA und Vermerke zum abgeschlossenen Vorjahr.
 * Beginnt mit dem Abzug „buchhaltung“ am Ende von gmbh.spec.ts, nach Jahresabschluss, Hinterlegung und Archiv (e2e/abzug.ts).
 */

const DURCHLAUF = "gmbh-abschluss" satisfies Durchlauf;

test.describe.configure({ mode: "serial" });

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser, await abzugEinspielen("gmbh", DURCHLAUF, "buchhaltung")));
});

test.afterAll(async () => {
  await page.context().close();
});

const go = (path: string) => gehe(page, path);

async function axe() {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${v.help} → ${n.target.join(" ")}`));
}

// Heute als TT.MM.JJ für den Kontoauszug
const [heuteJahr, heuteMonat, heuteTag] = currentDay().split("-") as [string, string, string];
const zahlungTag = `${heuteTag}.${heuteMonat}.${heuteJahr.slice(2)}`;

test("Restlaufzeiten und Vermerke: Gesellschafter-Verrechnungskonto, vorschlagen und bestätigen", async () => {
  const year = currentYear();
  // Seit der Eröffnung aus dem DATEV-Stapel steht der Gesellschafter mit 300 € unter den Verbindlichkeiten
  await go(`/abschluss/${year}`);
  const passiva = page.getByRole("region", { name: `Passiva zum 31.12.${year}` });
  // § 42 Abs. 3 GmbHG: ohne Bestätigung schon da; Restlaufzeiten (§ 268 Abs. 5 HGB) erst nach der Bestätigung
  await expect(passiva.getByRole("row", { name: "davon gegenüber Gesellschaftern" })).toBeVisible();
  await expect(passiva).not.toContainText("davon mit einer Restlaufzeit");

  const rlz = page.getByRole("form", { name: `Restlaufzeiten ${year}` });
  await expect(rlz).toContainText("Noch nicht bestätigt.");
  await expect(rlz).toContainText("§ 271 Abs. 1 BGB");
  const feld = rlz.getByLabel(`Konto 3510 zum 31.12.${year}: davon Restlaufzeit von mehr als einem Jahr`);
  await expect(feld).toHaveValue("0,00");
  // Vorjahresspalte: der Stand der Eröffnung
  await expect(rlz.getByLabel(`Konto 3510 zum 31.12.${year - 1}: davon Restlaufzeit von mehr als einem Jahr`)).toHaveValue("0,00");
  expect(await axe(), `/abschluss/${year} Restlaufzeiten`).toEqual([]);

  // 100 € hat der Gesellschafter bis nach dem Folgejahr gestundet
  await feld.fill("100,00");
  await rlz.getByRole("button", { name: "Restlaufzeiten bestätigen" }).click();
  await expect(page.getByText("Restlaufzeiten bestätigt.")).toBeVisible();
  await expect(passiva.getByRole("row", { name: "davon mit einer Restlaufzeit von mehr als einem Jahr" })).toContainText("100,00");
  await expect(passiva.getByRole("row", { name: "davon mit einer Restlaufzeit bis zu einem Jahr" })).toBeVisible();
  await expect(rlz).toContainText("Zuletzt bestätigt am");
  expect(await axe(), `/abschluss/${year} Restlaufzeiten bestätigt`).toEqual([]);
});

// Breite Tabellen scrollen am Handy in einem Rahmen, der den Fokus annimmt (#2109); die Daten stammen aus den Tests davor
test("Am Handy: Tabellen der GmbH per Tastatur scrollbar und ohne axe-Verstöße", async () => {
  const year = currentYear();
  const archiv = `/archiv?ansicht=buchungen&jahr=${year - 3}`;
  await amHandy(page, async () => {
    await go(archiv);
    const karte = page.getByRole("region", { name: `DATEV-Buchungen ${year - 3}`, exact: true });
    await perTastaturBisSpalte(
      page,
      page.getByRole("search", { name: "DATEV-Buchungen filtern" }).getByRole("link", { name: "Nur ohne passenden Beleg" }),
      karte.getByRole("region", { name: `Buchungen des DATEV-Stapels ${year - 3}` }),
      "Haben",
    );
    for (const path of [archiv, `/abschluss/${year}`, `/abschluss/${year - 1}`, `/jahreserklaerung/${year}`]) {
      await go(path);
      expect.soft(await axe(), `Handy ${path}`).toEqual([]);
    }
  });
});

test("Fahrzeug der GmbH übernehmen: keine Staffel nach § 7 Abs. 2a EStG, linear mit Erinnerungswert", async () => {
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  await form.getByLabel("Bezeichnung").fill("E-Transporter");
  await pickOption(form.getByRole("combobox", { name: "Art", exact: true }), "Fahrzeug");
  await form.getByLabel("Anschaffungsdatum").fill("2025-08-01");
  await form.getByLabel("Anschaffungskosten netto (€)").fill("40.000,00");
  // Rein steuerliche Staffel; ohne Überleitung stünde sie auch in der Handelsbilanz (§ 253 Abs. 3 HGB, docs/anlagen.md)
  const methode = form.getByRole("combobox", { name: "Abschreibung", exact: true });
  await methode.click();
  const methoden = await optionList(methode);
  await expect(methoden.getByRole("option", { name: /^Elektrofahrzeug/ })).toHaveCount(0);
  await expect(methoden.getByRole("option", { name: /^Degressiv/ })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(methode).toHaveAttribute("aria-expanded", "false");
  await form.getByLabel("Nutzungsdauer in Jahren").fill("6");
  await form.getByLabel("Erinnerungswert 1 € bis zum Abgang stehen lassen").check();
  await form.getByLabel("Erster Tag in Haben").fill("2026-01-01");
  // 5 von 72 Monaten abgeschrieben
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("37.222,22");
  // Entnahme ins Privatvermögen gibt es nur im Einzelunternehmen (verdeckte Gewinnausschüttung, #1970)
  await form.getByRole("textbox", { name: /^Abgang/ }).fill("2031-07-31");
  await expect(form.getByRole("radio", { name: "Entnahme ins Privatvermögen" })).toHaveCount(0);
  await form.getByRole("textbox", { name: /^Abgang/ }).fill("");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  const plan = page.getByRole("region", { name: "Abschreibungsplan" });
  await expect(plan).toContainText("Linear über die Nutzungsdauer, 6 Jahre, Erinnerungswert 1 €");
  await expect(plan.locator(".table-row", { hasText: /^2026/ })).toContainText("6.666,67");
  // Letztes Jahr: Rest bis Juli 2031 abzüglich des Erinnerungswerts
  await expect(plan.locator(".table-row", { hasText: /^2031/ })).toContainText("3.887,89");
  expect(await axe(), "/anlagen/<id> Fahrzeug mit Erinnerungswert").toEqual([]);

  const sonderAfa = page.getByRole("button", { name: "Sonder-AfA speichern" });
  await page.getByLabel("2026 (€)", { exact: true }).fill("5.000,00");
  await page.getByRole("checkbox", { name: /maßgebliche Vorjahresgewinn/ }).check();
  await sonderAfa.click();
  const gespeichert = page.getByRole("status").filter({ hasText: "Sonder-AfA gespeichert." });
  await expect(gespeichert).toBeVisible();
  await expect(plan.locator(".table-row", { hasText: /^2026/ })).toContainText("6.666,67");
  await expect(plan.locator(".table-row", { hasText: /^2026/ })).not.toContainText("Sonder-AfA");
  await page.reload();
  await expect(page.getByLabel("2026 (€)", { exact: true })).toHaveValue("5.000,00");
  await page.getByLabel("2026 (€)", { exact: true }).fill("0,00");
  await sonderAfa.click();
  await expect(gespeichert).toBeVisible();
});

test("Anzeige nach Rechtsform: nichts, was es nur im Einzelunternehmen gibt", async () => {
  const jahr = currentYear();
  // Die Herabsetzung rechnet mit Einkommensteuer aus der EÜR; eine GmbH zahlt Körperschaftsteuer (§ 31 KStG)
  await go("/finanzamt");
  await expect(page.getByRole("radio", { name: "Freie Nachricht" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Vorauszahlungen herabsetzen" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Einkommensteuer-Vorauszahlungen/ })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Betreff" })).toBeVisible();
  expect(await axe(), "/finanzamt GmbH").toEqual([]);

  // Den Gewinn für die Einkommensteuer gibt es nur im Einzelunternehmen; Privatnutzung bucht eine GmbH nicht
  await go(`/jahreserklaerung/${jahr - 1}`);
  // Die drei Erklärungen der GmbH in ihrer Reihenfolge (#2115); Anlage EÜR und Einkommensteuer gibt es für sie nicht
  await expect(page.locator(".tax-return").getByRole("heading", { level: 2 })).toHaveText(["Umsatzsteuer", "Körperschaftsteuer", "Gewerbesteuer"]);
  await expect(page.locator("#kapg-angaben")).toBeVisible();
  await expect(page.locator("#verlauf")).toBeVisible();
  // Hinweis unter der Umsatzsteuer (UstTabelle), nur im Einzelunternehmen
  await expect(page.getByText(/Privatnutzung von Firmenwagen und Fahrrädern/)).toHaveCount(0);

  // Die Auswertung nach Zahlung ist keine EÜR; den Gewinn zeigt der Jahresabschluss
  await go(`/auswertungen?jahr=${jahr}`);
  await expect(page.getByRole("heading", { name: `Auswertungen ${jahr}` })).toBeVisible();
  await expect(page.getByRole("link", { name: "EÜR als CSV" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Einnahmen-Überschuss-Rechnung/ })).toHaveCount(0);
  await expect(page.getByRole("main").getByText(/EÜR/)).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("link", { name: "Jahresabschluss" })).toBeVisible();
  expect(await axe(), "/auswertungen GmbH").toEqual([]);

  // Pauschalen gibt es nur im Einzelunternehmen, also auch keine Herkunft „Pauschale“ im Journal
  await go("/buchungen");
  const herkunft = page.getByRole("search", { name: "Buchungen filtern" }).getByLabel("Herkunft").locator("option");
  await expect(herkunft.filter({ hasText: /^Pauschale/ })).toHaveCount(0);

  // Aus eigenem Geld bezahlt: bei der GmbH das Verrechnungskonto, keine Privateinlage
  await go("/dauerbelege/neu");
  const bezahlung = page.getByRole("combobox", { name: "Bezahlung", exact: true });
  await bezahlung.click();
  const bezahlungen = await optionList(bezahlung);
  await expect(bezahlungen.getByRole("option", { name: "Vom Gesellschafter ausgelegt (Verrechnungskonto)" })).toHaveCount(1);
  await expect(bezahlungen.getByRole("option", { name: /Privat/ })).toHaveCount(0);
  await bezahlung.press("Escape");

  await go("/kasse");
  await expect(page.getByText(/Einlagen,\s+Entnahmen/)).toHaveCount(0);

  // Anlage aus dem Test davor: die AfA steht vor dem Buchen in keiner EÜR, Privatnutzung gibt es nicht
  await go(`/anlagen?jahr=${jahr}`);
  await expect(page.getByText(/In der EÜR/)).toHaveCount(0);
  await expect(page.getByText(/und die Privatnutzung/)).toHaveCount(0);

  // Persönliche Angaben braucht ELSTER für Nachrichten und Postfach; die Vorauszahlungen zur Einkommensteuer nicht
  await go("/einstellungen?bereich=persoenlich");
  await expect(page.getByRole("heading", { name: "Persönliche Angaben" })).toBeVisible();
  await expect(page.getByRole("main").getByText(/Einkommensteuer/)).toHaveCount(0);
  expect(await axe(), "/einstellungen persönliche Angaben GmbH").toEqual([]);

  // Geld von der Gesellschafterin im Bankabgleich: zugeordnet als Gesellschafter, nicht als Privat
  const auszug =
    "﻿" +
    `"Girokonto";"DE89 3704 0044 0532 0130 00"\n""\n"Kontostand vom ${zahlungTag}:";"35.655,36 €"\n""\n` +
    `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
    `"${zahlungTag}";"${zahlungTag}";"Gebucht";"Gerda Einleger";"Nordlicht Software GmbH";"Darlehen Gesellschafterin";"Eingang";"DE02120300000000202051";"250,00";"";"";""\n`;
  await go("/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "gesellschafter.csv", mimeType: "text/csv", buffer: Buffer.from(auszug) }]);
  await expect(page.getByText(/1 neuer Umsatz|1 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  await go("/bank");
  await page
    .getByRole("link", { name: /Gerda Einleger/ })
    .first()
    .click();
  await warteAufSeite(page);
  await wegWaehlen(page.getByRole("complementary", { name: "Zuordnung" }), "Direkt buchen");
  await page.getByLabel("Buchen als").selectOption({ label: "Gesellschafter (Verrechnungskonto)" });
  await page.getByRole("button", { name: "Buchen", exact: true }).click();
  const zuordnung = page.getByRole("complementary", { name: "Zuordnung" });
  await expect(zuordnung.getByRole("button", { name: "Aufheben" })).toBeVisible();
  await expect(zuordnung.getByText("Gesellschafter", { exact: true })).toBeVisible();
  await expect(zuordnung.getByText("Privat", { exact: true })).toHaveCount(0);
});

test("Jahreserklärung: Körperschaft- und Gewerbesteuer nennen je selbst, was sie sperrt; dass das Jahr läuft, steht einmal am Titel", async () => {
  const jahr = currentYear();
  await go(`/jahreserklaerung/${jahr}`);
  await expect(page.locator(".page-head")).toContainText(`Abgabe ab 01.01.${jahr + 1}`);
  await expect(page.getByText(`Das Jahr ${jahr} ist noch nicht vorbei.`)).toHaveCount(0);
  for (const name of ["Körperschaftsteuererklärung", "Gewerbesteuererklärung"]) {
    const { knopf, punkte } = offenePunkte(page, name);
    await knopf.click();
    await expect(punkte).toContainText(`Echt senden lässt sich die Erklärung erst, wenn ${jahr} abgeschlossen ist.`);
    await expect(punkte).toContainText(`nicht für ${jahr}`);
    await page.keyboard.press("Escape");
  }
  expect(await axe(), `/jahreserklaerung/${jahr} GmbH`).toEqual([]);
});

test("BWA der GmbH nach DATEV-Form 01: Forderungsverlust neutral, Zeile bis zum Kontenblatt im Zeitraum (#1380)", async () => {
  const year = currentYear();
  // Manuelle Buchung heute: Forderungsverlust gegen das Gesellschafter-Verrechnungskonto
  await go("/buchungen/neu");
  const form = page.getByRole("form", { name: "Manuelle Buchung" });
  await form.getByLabel("Buchungstext").fill("Forderungsausfall Kunde Ostwind");
  await form.getByLabel("Konto Zeile 1").fill("6930");
  await form.getByLabel("Soll Zeile 1").fill("12,34");
  await form.getByLabel("Konto Zeile 2").fill("3510");
  await form.getByLabel("Haben Zeile 2").fill("12,34");
  await form.getByRole("button", { name: "Buchen" }).click();
  await page.waitForURL(/\/buchungen\?/);

  await go(`/auswertungen?jahr=${year}`);
  await page.getByRole("link", { name: "BWA", exact: true }).click();
  await expect(page).toHaveURL(/\/auswertungen\/bwa/);
  await page.getByLabel("Zeitraum", { exact: true }).selectOption("jahr");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`BWA ${year}`);
  await expect(page.getByRole("heading", { name: "Kurzfristige Erfolgsrechnung" })).toBeVisible();
  await expect(page.getByText("Eigene Auswertung von Haben nach dem Aufbau der DATEV-Form 01")).toBeVisible();
  const tabelle = page.getByRole("table", { name: `BWA ${year}` });
  await expect(tabelle.getByRole("rowheader", { name: "Betriebsergebnis" })).toBeVisible();
  await expect(tabelle.getByRole("rowheader", { name: "Vorläufiges Ergebnis" })).toBeVisible();
  await expect(tabelle.getByRole("rowheader", { name: "Gewinn laut EÜR" })).toHaveCount(0);

  // Anteil (#1635): Kostenarten in % der Gesamtkosten, Ergebnisse ohne; Kennzahlen in % der Gesamtleistung
  await expect(tabelle.locator("thead th").nth(2)).toHaveText("Anteil");
  const anteil = (zeile: string) =>
    tabelle
      .locator("tbody tr")
      .filter({ has: page.getByRole("rowheader", { name: zeile, exact: true }) })
      .locator("td")
      .nth(1);
  await expect(anteil("Gesamtkosten")).toHaveText("100,0\u00a0%");
  await expect(anteil("Vorläufiges Ergebnis")).toHaveText("–");
  const kennzahlen = page.getByRole("region", { name: "Kennzahlen" });
  await expect(kennzahlen.getByText("Rohertragsquote", { exact: true })).toBeVisible();
  await expect(kennzahlen.getByText("Vorläufiges Ergebnis in % der Gesamtleistung")).toBeVisible();

  // Leere Zeilen anzeigen: alle Zeilen der Form 01, Summen und Ergebnis stehen ohnehin
  const zeilen = tabelle.locator("tbody tr");
  await expect(zeilen).not.toHaveCount(FORM01.length);
  await page.getByRole("checkbox", { name: "Leere Zeilen anzeigen" }).check();
  await expect(page).toHaveURL(/[?&]leer=1/);
  await expect(zeilen).toHaveCount(FORM01.length);

  // Die Zeile öffnet ihre Konten; „Warum?“ gibt es nur in Form 43
  await tabelle.getByRole("link", { name: "Sonstiger neutraler Aufwand" }).click();
  const details = page.getByRole("region", { name: `Sonstiger neutraler Aufwand · ${year}` });
  await expect(details).toBeVisible();
  await expect(details.getByRole("region", { name: "Warum?" })).toHaveCount(0);
  const konto = details.getByRole("row").filter({ hasText: "6930" });
  await expect(konto).toContainText("12,34");
  const link = konto.getByRole("link", { name: "6930" });
  await expect(link).toHaveAttribute("href", new RegExp(`von=${year}-01-01.*bis=${year}-12-31`));
  expect(await axe(), "/auswertungen/bwa mit Konten").toEqual([]);

  await link.click();
  await expect(page).toHaveURL(new RegExp(`/konten/6930\\?.*von=${year}-01-01`));
  await expect(page.getByRole("heading", { level: 1 })).toContainText("6930");
  await expect(page.getByLabel("Zeitraum", { exact: true })).toHaveValue("frei");
  await expect(page.getByRole("table").filter({ hasText: "Forderungsausfall Kunde Ostwind" })).toBeVisible();

  // Am Handy füllt die Tabelle der Anlagen (E-Transporter, oben übernommen) die Karte wie die Konten darüber: Die Beträge
  // stehen untereinander (#1635)
  await amHandy(page, async () => {
    await go(`/auswertungen/bwa?jahr=${year}&zeitraum=jahr&vergleich=keiner&zeile=abschreibungen`);
    const abschreibungen = page.getByRole("region", { name: `Abschreibungen · ${year}` });
    const anlagen = abschreibungen.getByRole("table", { name: "Davon aus dem Anlagenverzeichnis" });
    await expect(anlagen.getByRole("link", { name: "E-Transporter" })).toBeVisible();
    const rechts = (tabelle: Locator) => tabelle.getByRole("columnheader", { name: "Betrag" }).evaluate((th) => Math.round(th.getBoundingClientRect().right));
    expect(await rechts(anlagen)).toBe(await rechts(abschreibungen.getByRole("table", { name: "Konten" })));
  });

  // Rollt die Tabelle in ihrer Karte, zeigt ein Schatten die Kante, hinter der es weitergeht (#1635, wie SheetScroll)
  const vorher = page.viewportSize();
  await page.setViewportSize({ width: 1100, height: 900 });
  await go(`/auswertungen/bwa?jahr=${year}&zeitraum=frei&von=${year - 1}-10-01&bis=${year}-03-31&vergleich=vorjahr`);
  const rahmen = page.getByRole("region", { name: `BWA 01.10.${year - 1}–31.03.${year}` });
  const rand = (seite: "start" | "ende") => rahmen.evaluate((el, s) => getComputedStyle(el).getPropertyValue(`--rand-${s}`).trim(), seite);
  await expect.poll(() => rand("ende")).toBe("1");
  expect(await rand("start")).toBe("0");
  await rahmen.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect.poll(() => rand("start")).toBe("1");
  expect(await rand("ende")).toBe("0");
  // Der Schatten nimmt axe den Kontrast nicht: Mit einem Hintergrundbild am Rahmen bliebe color-contrast für jeden Text der
  // Tabelle „unvollständig“, und barrierefreiheit.spec.ts und kontrasteInThemes sähen in Tabellen keinen Verstoß mehr
  const kontrast = await new AxeBuilder({ page }).withRules(["color-contrast"]).include(".table-scroll").analyze();
  const ohneHintergrund = kontrast.incomplete.flatMap((r) =>
    r.nodes
      .filter((n) => n.any.some((c) => ["bgImage", "bgGradient"].includes((c.data as { messageKey?: string } | null)?.messageKey ?? "")))
      .map((n) => n.target.join(" ")),
  );
  expect(ohneHintergrund).toEqual([]);
  expect(kontrast.passes.flatMap((r) => r.nodes).length).toBeGreaterThan(0);
  if (vorher) await page.setViewportSize(vorher);
});

test("Abgeschlossenes Jahr ohne Steuerrückstellung: Hebesatz und Verlustvorträge lassen sich nachtragen (#2119)", async () => {
  // Das Vorjahr ist leer und abgeschlossen, ohne Angaben; die Erklärung schickt deshalb zum Jahresabschluss
  const year = currentYear() - 1;
  await go(`/jahreserklaerung/${year}`);
  const { knopf, punkte } = offenePunkte(page, "Gewerbesteuererklärung");
  await knopf.click();
  const fehlen = punkte.getByText("Hebesatz und Verlustvorträge fehlen; sie stehen beim Jahresabschluss.");
  await expect(fehlen).toBeVisible();

  await go(`/abschluss/${year}`);
  // Im Ablauf ist „Steuern“ wieder dran, „Abschließen“ bleibt erledigt (#2115)
  const ablauf = page.getByRole("region", { name: "Ablauf des Jahresabschlusses" });
  await expect(ablauf.locator('[aria-current="step"]')).toHaveText("2Steuern");
  await expect(ablauf.getByRole("listitem").nth(2)).toHaveText("Abschließen (erledigt)");
  await expect(ablauf.getByRole("link", { name: "Hebesatz und Verlustvorträge speichern" })).toHaveAttribute("href", "#steuern-heading");
  // Nach dem Abschluss nennt der Satz die Ausschüttung, als Link, nicht als eigenen Schritt
  await expect(ablauf.getByRole("link", { name: "Ausschüttung buchen" })).toHaveAttribute("href", "/ausschuettungen");
  const steuern = page.getByRole("form", { name: "Angaben zur Körperschaft- und Gewerbesteuer" });
  await steuern.getByLabel("Hebesatz der Gemeinde (%)").fill("400");
  await steuern.getByRole("button", { name: "Angaben speichern" }).click();
  await expect(page.getByText("Angaben gespeichert.")).toBeVisible();
  await expect(ablauf.locator('[aria-current="step"]')).toHaveText("4E-Bilanz senden");
  // Die Frist der Hinterlegung steht schon bei der E-Bilanz, falls die Steuerberatung sie abgibt
  await expect(ablauf).toContainText(`hinterlegen bis 31.12.${year + 1}`);
  // Ohne Rückstellung gibt es keine Sperre: Die Angaben bleiben änderbar
  await expect(steuern.getByRole("button", { name: "Angaben speichern" })).toBeEnabled();

  await go(`/jahreserklaerung/${year}`);
  await expect(fehlen).toHaveCount(0);
});

test("Vermerke (#2174): E-Bilanz außerhalb übermittelt und Bilanz hinterlegt, zurücknehmbar; Körperschaftsteuer von der Steuerberatung", async () => {
  // Das Vorjahr ist abgeschlossen, Hebesatz gespeichert (Test davor), die E-Bilanz nur geprüft
  const year = currentYear() - 1;
  const heute = currentDay();
  const tag = heute.split("-").reverse().join(".");
  // Die Frist erledigt der Vermerk auch (fristen.test.ts); hier hat das Vorjahr keine Buchung und deshalb keine Fristen
  await go(`/abschluss/${year}`);
  const ablauf = page.getByRole("region", { name: "Ablauf des Jahresabschlusses" });
  await expect(ablauf.locator('[aria-current="step"]')).toHaveText("4E-Bilanz senden");
  await expect(page.locator('[aria-label="Über ERiC senden: E-Bilanz übermitteln"]')).toHaveCount(1);
  // Ohne eigene Hersteller-ID kann Haben nicht senden: „Schon anders übermittelt?“ steht offen
  const ebilanzVermerk = page.getByRole("region", { name: "Außerhalb von Haben übermittelt" });
  await ebilanzVermerk.getByRole("button", { name: "Übermittlung vermerken" }).click();
  const dialog = page.getByRole("dialog", { name: `E-Bilanz ${year} als übermittelt vermerken` });
  await expect(dialog.getByLabel("Tag der Übermittlung")).toHaveValue(heute.split("-").reverse().join("."));
  await dialog.getByLabel("Tag der Übermittlung").fill(`${year}-12-31`);
  await dialog.getByRole("button", { name: "Vermerken" }).click();
  // Der Fehler steht am Feld, nicht als Meldung des Servers
  await expect(dialog.getByLabel("Tag der Übermittlung")).toHaveAccessibleDescription(/Wähle einen Tag vom 01\.01\.\d{4}/);
  await dialog.getByLabel("Tag der Übermittlung").fill(heute);
  await dialog.getByLabel("Notiz (optional)").fill("Steuerberatung über DATEV");
  await dialog.getByRole("button", { name: "Vermerken" }).click();
  await expect(ebilanzVermerk).toContainText(`Übermittelt am ${tag}`);
  await expect(ebilanzVermerk).toContainText("Steuerberatung über DATEV");
  // Der Sendekasten fehlt; vorher stand er als „Über ERiC senden“ da (ohne ERiC zugeklappt)
  await expect(page.locator('form[aria-label="E-Bilanz übermitteln"], [aria-label="Über ERiC senden: E-Bilanz übermitteln"]')).toHaveCount(0);
  await expect(ablauf.locator('[aria-current="step"]')).toHaveText("5Hinterlegen");
  await expect(ablauf.getByRole("listitem").nth(3)).toHaveText("E-Bilanz senden (erledigt)");

  // Hinterlegt am: Schritt erledigt, der Tag steht statt der Frist
  const hinterlegung = page.getByRole("region", { name: `Hinterlegung beim Unternehmensregister ${year}` });
  await hinterlegung.getByRole("button", { name: "Hinterlegung vermerken" }).click();
  await page
    .getByRole("dialog", { name: `Bilanz ${year} als hinterlegt vermerken` })
    .getByRole("button", { name: "Vermerken" })
    .click();
  await expect(hinterlegung).toContainText(`Hinterlegt am ${tag}; die Frist bis 31.12.${year + 1} ist damit erledigt.`);
  await expect(ablauf.getByRole("listitem").nth(4)).toHaveText("Hinterlegen (erledigt)");
  await expect(ablauf).toContainText("Alle Schritte sind erledigt");
  expect(await axe(), `/abschluss/${year} mit Vermerken`).toEqual([]);

  // Zurücknehmen nach Rückfrage: erst die Hinterlegung, dann die E-Bilanz; der Ablauf geht jeweils einen Schritt zurück
  await go(`/abschluss/${year}`);
  await hinterlegung.getByRole("button", { name: "Vermerk zurücknehmen" }).click();
  await expect(page.getByRole("dialog")).toContainText("Der Schritt „Hinterlegen“ ist dann wieder offen");
  await bestaetigen(page, "Vermerk zurücknehmen");
  await expect(hinterlegung.getByRole("button", { name: "Hinterlegung vermerken" })).toBeVisible();
  await expect(ablauf.locator('[aria-current="step"]')).toHaveText("5Hinterlegen");
  await ebilanzVermerk.getByRole("button", { name: "Vermerk zurücknehmen" }).click();
  await bestaetigen(page, "Vermerk zurücknehmen");
  await expect(ablauf.locator('[aria-current="step"]')).toHaveText("4E-Bilanz senden");
  await expect(page.getByRole("button", { name: "Übermittlung vermerken" })).toBeVisible();

  // Körperschaftsteuer, von der Steuerberatung über DATEV abgegeben: ohne Betrag, danach steht sie als abgegeben da
  await go(`/jahreserklaerung/${year}`);
  const kstDialog = await vermerkDialog(page, "kst", year);
  await expect(kstDialog.getByLabel("Betrag")).toHaveCount(0);
  await kstDialog.getByLabel("Transferticket").fill("KST123456789");
  await kstDialog.getByLabel("Begründung").fill("Von der Steuerberatung über DATEV übermittelt.");
  await kstDialog.getByRole("button", { name: "Vermerken" }).click();
  await expect(page.locator("#kst .tax-return-head")).toContainText(`Abgegeben am ${tag}`);
  await expect(vermerkKarte(page, "kst", year)).toContainText("KST123456789");
  await expect(
    page.locator('form[aria-label="Körperschaftsteuererklärung übermitteln"], [aria-label="Über ERiC senden: Körperschaftsteuererklärung übermitteln"]'),
  ).toHaveCount(0);
  expect(await axe(), `/jahreserklaerung/${year} mit Vermerk`).toEqual([]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});
