import { readFile } from "node:fs/promises";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { bezahlungWaehlen, nettoEintragen } from "./beleg-positionen.ts";
import { currentDay, currentYear } from "./daten.ts";
import { wegWaehlen } from "./bank-panel.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import { ericSenden } from "./elster-senden.ts";
import { einrichten } from "./einrichtung.ts";
import { waehleKategorie } from "./kategorie.ts";
import { aufgeklappt, gehe, warteAufSeite } from "./warten.ts";

test("GbR einrichten, Schlüssel speichern und eine Einlage in der Feststellung ausweisen", async ({ page }) => {
  await einrichten(page);
  const firma = page.getByRole("form", { name: "Firmendaten" });
  await firma.getByLabel("Name", { exact: true }).fill("Testgesellschaft GbR");
  await firma.getByLabel("Rechtsform").selectOption("gbr");
  await firma.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();

  const year = currentYear();
  await gehe(page, `/jahreserklaerung/${year}`);
  await expect(page.getByRole("heading", { name: "Anlage EÜR", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Einkommensteuererklärung/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Anlage EÜR übermitteln/ })).toHaveCount(0);
  // Gleiche Teile kündigt die Seite erst ab zwei Gesellschaftern an; mit weniger schreibt der Vermerk sie nicht fest (#639)
  const gleicheTeile = page.getByText(/Vermerk der Anlage EÜR gleiche Teile fest/);
  await expect(page.getByText(/Erfasse mindestens zwei Gesellschafter/)).toBeVisible();
  await expect(gleicheTeile).toHaveCount(0);
  // Ohne Gesellschafter steht ihr Abschnitt offen: Ohne sie gibt es keine Feststellung (#355)
  const partner = page.getByRole("form", { name: "Gesellschafter speichern" });
  await expect(partner).toBeVisible();
  for (const [number, name] of [
    ["1", "Testperson A"],
    ["2", "Testperson B"],
  ] as const) {
    await partner.getByLabel("Beteiligtennummer").fill(number);
    await partner.getByLabel("Name").fill(name);
    await partner.getByRole("button", { name: "Gesellschafter speichern" }).click();
    await expect(partner.getByText("Gesellschafter gespeichert.")).toBeVisible();
  }
  // Erst wenn die Seite beide Gesellschafter kennt (das Feld des Schlüssels trägt ihren Namen), ist Nummer 2 vergeben;
  // die Meldung „gespeichert“ steht vom ersten Speichern noch da
  const schluesselFeld = (name: string) => page.getByLabel(`Verhältniszahl für 2 · ${name}`, { exact: true });
  await expect(schluesselFeld("Testperson B")).toHaveCount(1);
  await expect(gleicheTeile).toBeVisible();
  // Eine vergebene Nummer fragt vor dem Umbenennen nach, auch mit Enter (#639)
  await partner.getByLabel("Beteiligtennummer").fill("2");
  await partner.getByLabel("Name").fill("Testperson C");
  await partner.getByLabel("Name").press("Enter");
  const rueckfrage = page.getByRole("dialog", { name: "Gesellschafter 2 umbenennen?" });
  await expect(rueckfrage).toContainText("Testperson B");
  await rueckfrage.getByRole("button", { name: "Abbrechen" }).click();
  await expect(rueckfrage).toHaveCount(0);
  await expect(partner.getByLabel("Name")).toHaveValue("Testperson C");
  await expect(schluesselFeld("Testperson B")).toHaveCount(1);
  for (const [bisher, neu] of [
    ["Testperson B", "Testperson C"],
    ["Testperson C", "Testperson B"],
  ] as const) {
    await partner.getByLabel("Beteiligtennummer").fill("2");
    await partner.getByLabel("Name").fill(neu);
    await partner.getByRole("button", { name: "Gesellschafter speichern" }).click();
    await expect(rueckfrage).toContainText(bisher);
    await rueckfrage.getByRole("button", { name: "Umbenennen" }).click();
    await expect(schluesselFeld(neu)).toHaveCount(1);
  }
  // Ohne Schlüssel steht auch sein Abschnitt offen
  await expect(page.getByRole("form", { name: "Verteilungsschlüssel speichern" })).toBeVisible();
  await page.getByLabel(/Verhältniszahl für 1/).fill("1");
  await page.getByLabel(/Verhältniszahl für 2/).fill("2");
  await page.getByRole("button", { name: "Verteilung speichern" }).click();
  await expect(page.getByRole("row", { name: /Testperson A.*1\/3/ })).toBeVisible();
  await expect(gleicheTeile).toHaveCount(0);

  await gehe(page, "/kasse");
  const kasse = page.getByRole("form", { name: "Kassenbuchung eintragen" });
  await kasse.getByLabel("Gesellschafter").selectOption("2");
  await kasse.getByLabel("Betrag (€)").fill("50,00");
  await kasse.getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(page.getByText(/Einlage über 50,00/)).toBeVisible();

  await gehe(page, `/jahreserklaerung/${year}`);
  const feststellung = page.locator("#feststellung");
  await expect(feststellung.getByRole("row", { name: /Testperson B/ })).toContainText("50,00");
  const wait = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSV herunterladen" }).click();
  const download = await wait;
  expect(download.suggestedFilename()).toBe(`Feststellung-${year}.csv`);
  expect(await readFile((await download.path())!, "utf8")).toContain(`${year};2;Testperson B;2;3;0,00;50,00;0,00;0,00;0,00;0,00;0,00`);

  // Sonderbetrieb (#2541): eine Sondervergütung kommt in der Feststellung zum Anteil, nicht in die Anlage EÜR
  // Anfangs zu wie Gesellschafter und Schlüssel, sobald beide stehen (#355); erst nach dem Aufgleiten klicken (#3010)
  await feststellung.locator("summary", { hasText: `Sonderbetrieb ${year}` }).click();
  await aufgeklappt(feststellung.locator("details:has(> summary > #gbr-sonderbetrieb)"));
  // Sondervergütung ist in der GbR Betriebsausgabe; als Entnahme gebucht wird sie hier nicht erfasst
  await expect(page.getByText(/Ist die Zahlung als Entnahme oder Gewinnvorab gebucht, erfasse sie hier nicht/)).toBeVisible();
  const sonder = page.getByRole("form", { name: "Posten im Sonderbetrieb erfassen" });
  await sonder.getByLabel("Gesellschafter").selectOption("1");
  // Keine Vorauswahl: Eine Sondervergütung braucht ihre Unterart nach den Zeilen 8 bis 10 der Anlage SE
  await expect(sonder.getByLabel("Art")).toContainText("Art wählen");
  await sonder.getByLabel("Datum").fill(`${year}-03-01`);
  await sonder.getByLabel("Text").fill("Büromiete");
  await sonder.getByLabel("Betrag").fill("zwölf");
  await sonder.getByRole("button", { name: "Posten speichern" }).click();
  await expect(sonder.getByLabel("Art")).toBeFocused();
  await expect(sonder.getByLabel("Art")).toHaveAccessibleDescription(/Wähle die Art, bei einer Sondervergütung auch, wofür sie gezahlt wird\./);
  await sonder.getByLabel("Art").click();
  await page.getByRole("option", { name: /^Sondervergütung: Miete für Räume und Grundstücke/ }).click();
  await sonder.getByRole("button", { name: "Posten speichern" }).click();
  await expect(sonder.getByLabel("Betrag")).toBeFocused();
  await expect(sonder.getByLabel("Betrag")).toHaveAccessibleDescription(/Trag einen Betrag über 0 ein, etwa 1\.200,00\./);
  await sonder.getByLabel("Betrag").fill("1.200,00");
  await sonder.getByRole("button", { name: "Posten speichern" }).click();
  await expect(sonder.getByText("Posten gespeichert.")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Gewinnanteil gesamt" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Testperson A.*1\/3.*1\.200,00.*1\.200,00/ })).toBeVisible();
  // Summenzeile: Gewinn 0 €, Sonderergebnis 1.200 €, zusammen 1.200 €; Einlage 50 € von Testperson B
  await expect(page.getByRole("row", { name: /^Summe –/ })).toHaveText(/Summe–0,00\s€1\.200,00\s€1\.200,00\s€50,00\s€0,00\s€/);
  await expect(page.getByRole("row", { name: /Sondervergütung: Miete für Räume und Grundstücke Büromiete/ })).toContainText("1.200,00");
  // #2541: Vorabgewinn als Grenze, Zinsen als eigene Wahl der Sonderbetriebsausgabe
  await expect(page.getByText(/Eine als Entnahme ausgezahlte Tätigkeitsvergütung kann Vorabgewinn sein/)).toBeVisible();
  await sonder.getByLabel("Gesellschafter").selectOption("2");
  await sonder.getByLabel("Art").click();
  await page.getByRole("option", { name: /^Sonderbetriebsausgabe: Zinsen/ }).click();
  await sonder.getByLabel("Datum").fill(`${year}-04-30`);
  await sonder.getByLabel("Text").fill("Darlehen zur Einlage");
  await sonder.getByLabel("Betrag").fill("300,00");
  await sonder.getByRole("button", { name: "Posten speichern" }).click();
  await expect(page.getByRole("row", { name: /Darlehen zur Einlage/ })).toContainText("Sonderbetriebsausgabe: Zinsen");
  // Zinsen zählen wie jede Sonderbetriebsausgabe: Sonderergebnis 1.200 € − 300 €
  await expect(page.getByRole("row", { name: /^Summe –/ })).toHaveText(/Summe–0,00\s€900,00\s€900,00\s€/);
  await page
    .getByRole("row", { name: /Darlehen zur Einlage/ })
    .getByRole("button", { name: "Löschen" })
    .click();
  await page.getByRole("dialog", { name: "Posten löschen?" }).getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByRole("row", { name: /Darlehen zur Einlage/ })).toHaveCount(0);

  await page
    .getByRole("row", { name: /Büromiete/ })
    .getByRole("button", { name: "Löschen" })
    .click();
  const loeschen = page.getByRole("dialog", { name: "Posten löschen?" });
  await loeschen.getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByRole("row", { name: /Büromiete/ })).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: "Gewinnanteil gesamt" })).toHaveCount(0);

  // Gewerbesteuer (#2542): nur mit Einkunftsart Gewerbebetrieb
  await expect(page.getByRole("heading", { name: `Gewerbesteuer ${year}` })).toHaveCount(0);
  await gehe(page, "/einstellungen");
  await firma.getByLabel("Art des Betriebs").fill("Softwareentwicklung");
  await firma.getByLabel("Einkunftsart").selectOption("gewerbe");
  await firma.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();

  // Vorjahr ohne Verteilungsschlüssel: Steuer gerechnet, keine Anteile am Messbetrag
  await gehe(page, `/jahreserklaerung/${year - 1}`);
  const angaben = page.getByRole("form", { name: "Angaben zur Gewerbesteuer" });
  await angaben.getByLabel("Hebesatz der Gemeinde (%)").fill("150");
  await angaben.getByRole("button", { name: "Angaben speichern" }).click();
  await expect(angaben.getByText(`Der Hebesatz beträgt ${year - 1} mindestens 200 %.`)).toBeVisible();
  await angaben.getByLabel("Hebesatz der Gemeinde (%)").fill("400");
  await angaben.getByRole("button", { name: "Angaben speichern" }).click();
  await expect(angaben.getByText("Angaben gespeichert.")).toBeVisible();
  const vorjahr = page.getByRole("region", { name: `Gewerbesteuer ${year - 1}` });
  await expect(vorjahr.getByRole("row", { name: /Gewerbesteuer \(Hebesatz 400 %\)/ })).toContainText("0,00");
  await expect(vorjahr.getByText(/nicht mehr als 24\.500 €, und kein Gewerbeverlust/)).toBeVisible();
  await expect(vorjahr.getByText(`Ohne Verteilungsschlüssel für ${year - 1} rechnet Haben keine Anteile am Steuermessbetrag`, { exact: false })).toBeVisible();

  // Jahr mit Schlüssel 1:2: Vorschlag aus dem Vorjahr, Anteile je Gesellschafter
  await gehe(page, `/jahreserklaerung/${year}`);
  const gewst = page.getByRole("region", { name: `Gewerbesteuer ${year}` });
  await expect(gewst.getByText(`Vorschlag aus ${year - 1}`, { exact: false })).toBeVisible();
  await expect(gewst.getByLabel("Hebesatz der Gemeinde (%)")).toHaveValue("400");
  await expect(gewst.getByRole("row", { name: /Testperson A/ })).toHaveText(/^1Testperson A33,33\s%0,00\s€0,00\s€$/);

  // Erlös 59.500 € brutto, Ist-Versteuerung: die Umsatzsteuer ist Betriebseinnahme, Gewinn 59.500 €; nach Freibetrag
  // 35.000 €, Messbetrag 1.225,00 €, Steuer 4.900,00 €; 1 : 2 mit Restcent nach dem größten Rest
  await erloesBuchen(page);
  await gehe(page, `/jahreserklaerung/${year}`);
  const zeile = (name: RegExp) => gewst.getByRole("row", { name });
  await expect(zeile(/^Gewinn laut Anlage EÜR/)).toHaveText(/^Gewinn laut Anlage EÜR59\.500,00\s€$/);
  await expect(zeile(/^− Freibetrag/)).toHaveText(/GewStG\)\W24\.500,00\s€$/);
  await expect(zeile(/^Gewerbeertrag nach Freibetrag/)).toHaveText(/35\.000,00\s€$/);
  await expect(zeile(/^Steuermessbetrag/)).toHaveText(/^Steuermessbetrag 3,5 %1\.225,00\s€$/);
  await expect(zeile(/^Gewerbesteuer \(Hebesatz 400 %\)/)).toHaveText(/^Gewerbesteuer \(Hebesatz 400 %\)4\.900,00\s€$/);
  await expect(gewst.getByText(/Gewerbeertrag vor Gewerbeverlust und Freibetrag 59\.500,00\s€ laut Vorschlag\. Prüfe den Gewerbeverlust/)).toBeVisible();
  await expect(zeile(/Testperson A/)).toHaveText(/^1Testperson A33,33\s%408,33\s€1\.633,33\s€$/);
  await expect(zeile(/Testperson B/)).toHaveText(/^2Testperson B66,67\s%816,67\s€3\.266,67\s€$/);
  await expect(gewst.getByRole("columnheader", { name: "Gewerbesteuer laut Rechnung von Haben, kein Bescheid eingetragen" })).toBeVisible();

  // § 35 Abs. 2 Satz 1 EStG: tatsächlich zu zahlende Gewerbesteuer laut Bescheid, Anteile daraus, Werteblatt bleibt
  await gewst.getByLabel("Tatsächlich zu zahlende Gewerbesteuer laut Bescheid").fill("5.000,00");
  await gewst.getByRole("button", { name: "Angaben speichern" }).click();
  await expect(gewst.getByText("Angaben gespeichert.")).toBeVisible();
  await expect(gewst.getByText(/Gewerbeertrag vor Gewerbeverlust und Freibetrag 59\.500,00\s€, mehr als 24\.500 €/)).toBeVisible();
  await expect(gewst.getByRole("columnheader", { name: "Gewerbesteuer laut Bescheid" })).toBeVisible();
  await expect(zeile(/Testperson A/)).toHaveText(/^1Testperson A33,33\s%408,33\s€1\.666,67\s€$/);
  await expect(zeile(/Testperson B/)).toHaveText(/^2Testperson B66,67\s%816,67\s€3\.333,33\s€$/);
  await expect(zeile(/^Gewerbesteuer \(Hebesatz 400 %\)/)).toHaveText(/4\.900,00\s€$/);

  const csvWarten = page.waitForEvent("download");
  await gewst.getByRole("button", { name: "Gewerbesteuer als CSV herunterladen" }).click();
  const gewstCsv = await csvWarten;
  expect(gewstCsv.suggestedFilename()).toBe(`Gewerbesteuer-${year}.csv`);
  expect(await readFile((await gewstCsv.path())!, "utf8")).toContain(`${year};Gewerbesteuer;4900,00;`);

  const feststellungWarten = page.waitForEvent("download");
  await feststellung.getByRole("button", { name: "CSV herunterladen" }).click();
  const feststellungCsv = await feststellungWarten;
  expect(feststellungCsv.suggestedFilename()).toBe(`Feststellung-${year}.csv`);
  expect(await readFile((await feststellungCsv.path())!, "utf8")).toContain(";1225,00;33,33;408,33;5000,00;1666,67;Bescheid");

  // Privat bezahlter Beleg (#2540): „Buchen“ erst mit Gesellschafter, die Einlage steht dann bei ihm
  await gehe(page, "/belege");
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
  await page.locator("input[type=file][multiple]").setInputFiles([{ name: "gbr-privat.jpg", mimeType: "image/jpeg", buffer: jpeg }]);
  await expect(page.getByText("gbr-privat.jpg: abgelegt.")).toBeVisible();
  await gehe(
    page,
    (await page
      .getByRole("link", { name: /gbr-privat\.jpg/ })
      .first()
      .getAttribute("href"))!,
  );
  await page.getByLabel("Lieferant", { exact: true }).fill("Bürobedarf Muster");
  await page.getByLabel("Belegdatum").fill(currentDay());
  await waehleKategorie(page.getByLabel("Kategorie"), "buero");
  await nettoEintragen(page, "100,00");
  await bezahlungWaehlen(page, "privat");
  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  const belegDialog = page.getByRole("dialog", { name: "Beleg buchen?" });
  const belegBuchen = belegDialog.getByRole("button", { name: "Buchen", exact: true });
  await expect(belegBuchen).toBeDisabled();
  await expect(belegDialog.getByText("Gebucht wird, sobald du den Gesellschafter gewählt hast.")).toBeVisible();
  await belegDialog.getByLabel("Gesellschafter").selectOption("2");
  await belegBuchen.click();
  await expect(belegDialog).toHaveCount(0);
  await gehe(page, `/jahreserklaerung/${year}`);
  await expect(feststellung.getByRole("row", { name: /Testperson B/ })).toContainText("169,00");

  // Verweis auf einen Beleg der GbR am Posten (#2541): nur Belege, die schon in Haben sind; danach wieder gelöscht
  await feststellung.locator("summary", { hasText: `Sonderbetrieb ${year}` }).click();
  await aufgeklappt(feststellung.locator("details:has(> summary > #gbr-sonderbetrieb)"));
  const mitBelegForm = page.getByRole("form", { name: "Posten im Sonderbetrieb erfassen" });
  await mitBelegForm.getByLabel("Gesellschafter").selectOption("2");
  await mitBelegForm.getByLabel("Art").click();
  await page.getByRole("option", { name: /^Sondervergütung: Tätigkeit/ }).click();
  await mitBelegForm.getByLabel("Datum").fill(currentDay());
  await mitBelegForm.getByLabel("Betrag").fill("50,00");
  await mitBelegForm.getByLabel("Text").fill("Einkauf für die GbR");
  await mitBelegForm.getByLabel("Beleg der GbR (freiwillig)").fill("Bürobedarf");
  await page.getByRole("option", { name: /Bürobedarf Muster/ }).click();
  // Eine abgebrochene Suche im Blatt lässt die Auswahl samt Beleg-ID bestehen.
  await page.setViewportSize({ width: 390, height: 812 });
  const belegfeld = mitBelegForm.getByLabel("Beleg der GbR (freiwillig)");
  await belegfeld.click();
  const suche = page.getByRole("dialog").getByRole("combobox");
  await suche.fill("Andere Rechnung");
  await suche.press("Escape");
  await expect(belegfeld).toHaveValue(/Bürobedarf Muster/);
  await page.setViewportSize({ width: 1440, height: 900 });
  await mitBelegForm.getByRole("button", { name: "Posten speichern" }).click();
  const mitBeleg = page.getByRole("row", { name: /Einkauf für die GbR/ });
  await expect(mitBeleg.getByRole("link", { name: /Bürobedarf Muster/ })).toBeVisible();
  await mitBeleg.getByRole("button", { name: "Löschen" }).click();
  await page.getByRole("dialog", { name: "Posten löschen?" }).getByRole("button", { name: "Löschen" }).click();
  await expect(mitBeleg).toHaveCount(0);

  // Manuelle Buchung auf ein Privatkonto fragt nach dem Gesellschafter (#2540); sie zählt bei ihm als Entnahme
  await gehe(page, "/buchungen/neu");
  const buchung = page.getByRole("form", { name: "Manuelle Buchung" });
  await buchung.getByLabel("Buchungstext").fill("Entnahme Testperson A");
  await buchung.getByLabel("Konto Zeile 1").fill("1800");
  await buchung.getByLabel("Soll Zeile 1").fill("119,00");
  await buchung.getByLabel("Steuerschlüssel Zeile 2").selectOption("USt19");
  await buchung.getByLabel("Haben Zeile 2").fill("119,00");
  await buchung.getByRole("button", { name: "Buchen" }).click();
  const gesellschafter = buchung.getByLabel("Gesellschafter");
  await expect(gesellschafter).toBeFocused();
  await expect(gesellschafter).toHaveAccessibleDescription(/Wähle den Gesellschafter der Einlage oder Entnahme\./);
  await gesellschafter.selectOption("1");
  await buchung.getByRole("button", { name: "Buchen" }).click();
  await expect(page).toHaveURL(/\/buchungen\?/);

  await gehe(page, `/jahreserklaerung/${year}`);
  await expect(feststellung.getByRole("row", { name: /Testperson A/ })).toContainText("119,00");
  const kapital = page.locator("#kapitalkonten");
  await expect(kapital.getByRole("heading", { name: `Kapital- und Privatkonten ${year}` })).toBeVisible();
  const zeileA = kapital.getByRole("row", { name: /Testperson A/ });
  await expect(zeileA).toContainText("119,00");
  await kapital.locator("summary", { hasText: `Anfangsstand am 1. Januar ${year}` }).click();
  await aufgeklappt(kapital.locator("details:has(> summary > #gbr-anfangsstand)"));
  const anfang = kapital.getByRole("form", { name: "Anfangsstand speichern" });
  await anfang.getByLabel("1 · Testperson A").fill("zehn");
  await anfang.getByRole("button", { name: "Anfangsstand speichern" }).click();
  await expect(anfang.getByLabel("1 · Testperson A")).toHaveAccessibleDescription(/Betrag in Euro/);
  await anfang.getByLabel("1 · Testperson A").fill("1.000,00");
  await anfang.getByRole("button", { name: "Anfangsstand speichern" }).click();
  await expect(anfang.getByText("Anfangsstand gespeichert.")).toBeVisible();
  await expect(zeileA).toContainText("1.000,00");

  // Nachträgliche Zuordnung (#2540): eine Entnahme ohne Gesellschafter, wie aus einem Import, ordnet man auf der Seite zu
  await entnahmeOhneGesellschafter();
  await gehe(page, `/jahreserklaerung/${year}`);
  await expect(feststellung.getByRole("row", { name: "Ohne Zuordnung" })).toContainText("23,80");
  const zuordnung = page.getByRole("form", { name: /^Zuordnen: .*Entnahme aus dem Import/ });
  const zuordnen = zuordnung.getByRole("button", { name: "Zuordnen" });
  // Ohne Wahl meldet das Feld den Fehler und bekommt den Fokus (DESIGN.md, Gesperrte Knöpfe)
  await zuordnen.click();
  const wahl = zuordnung.getByLabel("Gesellschafter");
  await expect(wahl).toBeFocused();
  await expect(wahl).toHaveAccessibleDescription(/Wähle den Gesellschafter der Einlage oder Entnahme\./);
  await wahl.selectOption("2");
  await zuordnen.click();
  const abschnitt = page.locator("#zuordnung");
  await expect(abschnitt.getByText("Zugeordnet.")).toBeVisible();
  await expect(abschnitt.getByRole("list", { name: "Protokoll der Zuordnung" })).toContainText("Testperson B statt ohne Gesellschafter");
  await expect(zuordnung.getByRole("button", { name: "Zuordnung ändern" })).toBeVisible();
  await expect(feststellung.getByRole("row", { name: /Testperson B/ })).toContainText("23,80");
  // Ohne offene Bewegung fällt die Zeile „Ohne Zuordnung“ weg
  await expect(feststellung.getByRole("row", { name: "Ohne Zuordnung" })).toHaveCount(0);

  await test.step("Bankabgleich auf dem Privatkonto fragt bei jeder Buchungsart nach dem Gesellschafter (#2771)", () => privatkontoBuchen(page, feststellung));
  await test.step("Gewerbesteuer der GbR mit ELSTER prüfen (#2731)", () => gewstPruefen(page));
});

async function erloesBuchen(page: Page, datum?: string) {
  await gehe(page, "/buchungen/neu");
  const erloes = page.getByRole("form", { name: "Manuelle Buchung" });
  if (datum) await erloes.getByLabel("Datum", { exact: true }).fill(datum);
  await erloes.getByLabel("Buchungstext").fill("Erlös Testkunde");
  await erloes.getByLabel("Konto Zeile 1").fill("1800");
  await erloes.getByLabel("Soll Zeile 1").fill("59.500,00");
  await erloes.getByLabel("Konto Zeile 2").fill("8400");
  await erloes.getByLabel("Steuerschlüssel Zeile 2").selectOption("USt19");
  await erloes.getByLabel("Haben Zeile 2").fill("59.500,00");
  // Gegenkonto Privat: In der GbR gehört der Gesellschafter dazu (#2540)
  await erloes.getByRole("button", { name: "Buchen" }).click();
  await erloes.getByLabel("Gesellschafter").selectOption("2");
  await erloes.getByRole("button", { name: "Buchen" }).click();
  await page.waitForURL(/\/buchungen\?/);
}

async function gewstPruefen(page: Page) {
  // Festes Formularjahr mit veröffentlichtem GewSt-Schema. Die Probe benutzt nur den simulierten Client.
  await erloesBuchen(page, "2025-03-03");
  await gehe(page, "/jahreserklaerung/2025");
  const abschnitt = page.getByRole("region", { name: "Gewerbesteuer 2025" });
  await abschnitt.getByLabel("Hebesatz der Gemeinde (%)").fill("400");
  await abschnitt.getByRole("button", { name: "Angaben speichern" }).click();
  await expect(abschnitt.getByText("Angaben gespeichert.")).toBeVisible();
  const formular = await ericSenden(abschnitt, "Gewerbesteuererklärung übermitteln");
  await expect(formular.getByText(/Prüfen und Senden laufen nur simuliert/)).toBeVisible();
  const pruefen = formular.getByRole("button", { name: "Nur prüfen" });
  await pruefen.click();
  const form = formular.getByLabel("Rechtsform für die Gewerbesteuer");
  await expect(form).toBeFocused();
  await form.click();
  await page.getByRole("option", { name: "GbR", exact: true }).click();
  await formular.getByRole("checkbox", { name: /Wir haben eine einzige.*Zeile 54.*Hybridfahrzeugen/ }).check();
  await pruefen.click();
  await expect(formular.getByText("Prüfung simuliert. ERiC ist nicht eingerichtet.")).toBeVisible();
  await form.click();
  await page.getByRole("option", { name: "Eingetragene GbR (eGbR)", exact: true }).click();
  await expect(formular.getByText("Prüfung simuliert. ERiC ist nicht eingerichtet.")).toHaveCount(0, { timeout: 2_000 });
  await abschnitt.getByLabel("Kürzungen nach § 9 GewStG").fill("100,00");
  await expect(pruefen).toHaveCount(0, { timeout: 3000 });
  await expect(abschnitt.getByText(/Speichere die Änderungen vor der Abgabe/)).toBeVisible();
  await abschnitt.getByRole("button", { name: "Angaben speichern" }).click();
  const erneut = await ericSenden(abschnitt, "Gewerbesteuererklärung übermitteln");
  await expect(erneut.getByRole("checkbox", { name: /Kürzung von 100,00/ })).not.toBeChecked();
}

/** Ein Ausgang über 59,50 € auf einem privaten Konto, als Kategorie gebucht: Einlage von Testperson B (vorher 169,00 €) */
async function privatkontoBuchen(page: Page, feststellung: Locator) {
  const [jahr, monat, tag] = currentDay().split("-");
  const kopf = `"Girokonto";"DE02 1203 0000 0000 2020 51"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
  const datum = `${tag}.${monat}.${jahr!.slice(2)}`;
  const zeile = [datum, datum, "Gebucht", "Testperson B", "Papeterie Beispiel", "Druckerpapier", "Ausgang", "", "-59,50", "", "", ""];
  await gehe(page, "/bank");
  await page
    .locator('input[type=file][aria-label="Kontoauszugsdateien"]')
    .setInputFiles([{ name: "privat.csv", mimeType: "text/csv", buffer: Buffer.from(`\ufeff${kopf}${zeile.map((c) => `"${c}"`).join(";")}\n`) }]);
  await expect(page.getByText(/1 neue Umsätze/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Aktionen für Girokonto" }).click();
  await page.getByRole("menuitem", { name: "Name und Zweck …" }).click();
  const zweck = page.getByRole("dialog", { name: "Name und Zweck" });
  await zweck.getByLabel("Zweck", { exact: true }).selectOption("privat");
  await zweck.getByRole("button", { name: "Speichern" }).click();
  await expect(zweck).toBeHidden();

  await page
    .getByRole("link", { name: /Papeterie Beispiel/ })
    .first()
    .click();
  await warteAufSeite(page);
  const panel = page.getByRole("complementary", { name: "Zuordnung" });
  await wegWaehlen(panel, "Direkt buchen");
  await panel.getByLabel("Buchen als").selectOption("kategorie");
  await waehleKategorie(panel.getByLabel("Kategorie"), "buero");
  // Ohne Wahl meldet das Feld den Fehler und bekommt den Fokus (DESIGN.md, Gesperrte Knöpfe)
  await panel.getByRole("button", { name: "Buchen", exact: true }).click();
  const wahl = panel.getByLabel("Gesellschafter");
  await expect(wahl).toBeFocused();
  await expect(wahl).toHaveAccessibleDescription(/Wähle einen Gesellschafter\./);
  await wahl.selectOption("2");
  await panel.getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Buchen", exact: true })).toBeHidden();

  await gehe(page, `/jahreserklaerung/${currentYear()}`);
  await expect(feststellung.getByRole("row", { name: /Testperson B/ })).toContainText("228,50");
  await expect(feststellung.getByRole("row", { name: "Ohne Zuordnung" })).toHaveCount(0);
}

/**
 * Legt wie ein Import eine Entnahme ohne Gesellschafter an, direkt in der Datenbank des Durchlaufs (die Oberfläche verlangt
 * den Gesellschafter); wie in gesellschafterbeschluss.spec.ts gesperrt und damit versiegelt
 */
async function entnahmeOhneGesellschafter() {
  const sql = testClient(databaseUrlFuer("gbr"), { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e-gbr', true)`;
      const [buchung] = await tx`insert into journal_entries(date, description, source_type, source_id, kontenrahmen)
        values(${currentDay()}, 'Entnahme aus dem Import', 'import', gen_random_uuid(), 'SKR03') returning id`;
      await tx`insert into journal_lines(entry_id, account, debit, credit) values (${buchung!.id}, '1800', 2380, 0), (${buchung!.id}, '8400', 0, 2380)`;
      await tx`update journal_entries set locked_at = now() where id = ${buchung!.id}`;
    });
  } finally {
    await sql.end();
  }
}
