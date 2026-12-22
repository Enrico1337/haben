import { expect, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { textPdf } from "../src/server/modules/belege/test-text-pdf.ts";
import { currentDay, day } from "./daten.ts";
import { type Durchlauf, databaseUrlFuer } from "./durchlaeufe.ts";
import { bestaetigen, durchlaufSeite, editorMenue, kundeWaehlen, rechnungFestschreiben, ohneAxeVerstoesse } from "./einrichtung.ts";
import {
  editorAbschnittDetails,
  editorAbschnittKopf,
  editorAbschnittOeffnen,
  editorAbschnittOffen,
  editorAbschnittZuklappen,
  gesamtrabattEintragen,
  gesamtrabattFeld,
} from "./editor-abschnitte.ts";
import { abzugEinspielen } from "./abzug.ts";
import { pickAndClear, pickOption } from "./pick-option.ts";
import { kleinbetragOhneAnschriftPruefen } from "./kleinbetrag.ts";
import { manuelleSondergebietePruefen, sondergebietePruefen, sondergebietsLeistungsortPruefen } from "./sondergebiete.ts";
import { bezeichnungFeld } from "./positionen.ts";
import { gehe, warteAufSeite } from "./warten.ts";

/**
 * Abschnitt von rechnungen (#1742) mit eigenem Server und eigener Datenbank, parallel zu den anderen Abschnitten:
 * umsatzsteuerliche Sondergebiete, PDF-Vorschau, die Abschnitte im Rechnungs- und Angebotseditor, Auftragsbestätigungen.
 * Beginnt mit dem Abzug nach der Einrichtung mit drei Kunden und einer festgeschriebenen Rechnung in rechnungen.spec.ts
 * (e2e/abzug.ts).
 */

const DURCHLAUF = "rechnungen-editor" satisfies Durchlauf;

test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser, await abzugEinspielen("rechnungen", DURCHLAUF)));
});

test.afterAll(async () => {
  await page.context().close();
});

const go = (path: string) => gehe(page, path);
const attachmentPdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

test("Sondergebiete: Hinweis ohne stille Änderung in Kontakt, Rechnung und Angebot (#1046)", async () => {
  await sondergebietePruefen(page);
});

test("Sondergebiete: tatsächlichen Leistungsort in Rechnung, Angebot und Serie selbst bestätigen (#1046)", async () => {
  await sondergebietsLeistungsortPruefen(page);
});

test("Sondergebiete: Anschrift und Leistungsort ohne erkannte PLZ ausdrücklich bestätigen (#2392)", async () => {
  await manuelleSondergebietePruefen(page);
});

test("Kleinbetragsrechnung: ohne Straße des Kunden ein Hinweis statt der Meldung, und sie lässt sich festschreiben (#3639)", async () => {
  await kleinbetragOhneAnschriftPruefen(page);
});

test("PDF-Vorschau: ohne PDF-Anzeige im Browser eine Karte statt des leeren Rahmens, „PDF öffnen“ auch am Desktop (#2113)", async ({ browser }) => {
  // Die festgeschriebene Rechnung bringt der Abzug mit; dazu ein festgeschriebenes Angebot und ein Beleg als PDF, der in der
  // Seitenansicht steht (#2155)
  await go("/angebote/neu");
  await kundeWaehlen(page, "Rheinpixel GmbH · Köln");
  await bezeichnungFeld(page, 1).fill("Angebot für die PDF-Vorschau");
  await page.getByLabel("Menge Position 1").fill("1");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("100,00");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.waitForURL(/angebote\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await page.getByRole("button", { name: "Festschreiben" }).click();
  await bestaetigen(page, "Festschreiben");
  await expect(page.getByRole("region", { name: /Antwort des Kunden/ })).toContainText("Offen", { timeout: 30_000 });
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "vorschau-beleg.pdf", mimeType: "application/pdf", buffer: Buffer.from(textPdf(["Vorschau"])) }]);
  await expect(page.getByText("vorschau-beleg.pdf: abgelegt.")).toBeVisible();
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  const seiten: [string, string][] = [];
  try {
    const [rechnung] = await sql`select id from invoices where status = 'final' and kind = 'rechnung' order by number limit 1`;
    const [angebot] = await sql`select id from quotes where status = 'final' order by number limit 1`;
    const [beleg] = await sql`select id from documents where filename = 'vorschau-beleg.pdf'`;
    seiten.push(
      [`/rechnungen/${rechnung!.id}`, `/api/rechnung/${rechnung!.id}/pdf`],
      [`/angebote/${angebot!.id}`, `/api/angebot/${angebot!.id}`],
      [`/belege/${beleg!.id}`, `/api/beleg/${beleg!.id}`],
    );
  } finally {
    await sql.end();
  }
  for (const anzeige of [false, true]) {
    const context = await browser.newContext({ storageState: await page.context().storageState(), viewport: { width: 1280, height: 900 } });
    // Wie Chrome mit „PDFs herunterladen“ bzw. ein Browser mit eingebauter Anzeige (HTML, „PDF viewing support“)
    await context.addInitScript((wert) => Object.defineProperty(Navigator.prototype, "pdfViewerEnabled", { get: () => wert, configurable: true }), anzeige);
    const seite = await context.newPage();
    // Ohne Anzeige lädt die Seite das PDF gar nicht erst, sonst lädt der Browser es womöglich herunter
    const geladen: string[] = [];
    seite.on("request", (anfrage) => {
      if (/\/api\/(rechnung|angebot|beleg)\//.test(anfrage.url())) geladen.push(new URL(anfrage.url()).pathname);
    });
    for (const [url, pdf] of seiten) {
      const beleg = url.startsWith("/belege/");
      await gehe(seite, url);
      // Der Beleg zeigt seine Seiten selbst, mit und ohne PDF-Anzeige des Browsers gleich; ohne prüft ihn seitenansicht.spec.ts.
      // Hier nur, dass er dafür nichts unter /api/ lädt (siehe `geladen` unten)
      if (beleg && !anzeige) {
        await expect(seite.getByRole("region", { name: "Beleg" }).getByRole("img", { name: "Seite 1" })).toBeVisible();
        continue;
      }
      // „Öffnen“ steht beim Beleg in seiner Leiste
      const vorschau = beleg ? seite.getByRole("region", { name: "Beleg" }) : seite.getByRole("region", { name: "PDF" });
      const oeffnen = beleg ? vorschau.getByRole("link", { name: "Öffnen" }) : vorschau.getByRole("link", { name: "PDF öffnen" });
      await expect(oeffnen, url).toBeVisible();
      await expect(oeffnen).toHaveAttribute("href", pdf);
      await expect(oeffnen).toHaveAttribute("target", "_blank");
      // Herunterladen steht in beiden Fällen nur im Seitenkopf, bei Rechnung und Angebot als „PDF herunterladen“, beim Beleg als „Original herunterladen“
      await expect(vorschau.getByRole("link", { name: /herunterladen/ })).toHaveCount(0);
      // Beim Beleg im Menü `⋯` des Kopfs (#1975)
      if (beleg) await seite.locator(".page-head").getByRole("button", { name: "Weitere Aktionen" }).click();
      await expect(seite.locator(".page-head").locator(`a[href="${pdf}?download"]`)).toBeVisible();
      if (beleg) await seite.keyboard.press("Escape");
      if (beleg) {
        await expect(seite.locator("iframe")).toHaveCount(0);
        await expect(vorschau.getByRole("img", { name: "Seite 1" })).toBeVisible();
      } else if (anzeige) {
        await expect(vorschau.locator("iframe")).toHaveAttribute("src", `${pdf}#view=Fit`);
      } else {
        await expect(vorschau.locator("iframe")).toHaveCount(0);
        await expect(vorschau).toContainText("Dein Browser zeigt das PDF hier nicht an.");
      }
      if (beleg) {
        // Die Leertaste lädt den Link im Menü wie Enter, das Menü schließt (#1975)
        await seite.locator(".page-head").getByRole("button", { name: "Weitere Aktionen" }).press("Enter");
        await expect(seite.getByRole("menuitem", { name: "Original herunterladen" })).toBeFocused();
        const download = seite.waitForEvent("download");
        await seite.keyboard.press(" ");
        await download;
        await expect(seite.getByRole("menu")).toHaveCount(0);
      }
    }
    if (!anzeige) expect(geladen).toEqual([]);
    await context.close();
  }
});

test("Vorschaufenster eines Stornos: keine Karte „Zahlungen“ mit dem Weg in den Bankabgleich, wie auf seiner Seite (#2253)", async () => {
  await rechnungFestschreiben(page, {
    customer: "Nordwerk Software GmbH · Hamburg",
    date: currentDay(),
    lines: [["Beratung für das Vorschaufenster", "1", "100,00"]],
    gross: "119,00",
  });
  await page.getByRole("button", { name: "Stornieren", exact: true }).click();
  await bestaetigen(page, "Stornieren");
  const titel = page.getByRole("heading", { level: 1, name: /^Stornorechnung/ });
  await expect(titel).toBeVisible();
  const nummer = (await titel.textContent())!.trim().split(" ")[1]!;
  await expect(page.getByRole("region", { name: "Zahlungen" })).toHaveCount(0);

  await go("/rechnungen");
  await page.getByRole("button", { name: `Vorschau von Nordwerk Software GmbH, ${nummer}` }).click();
  const fenster = page.getByRole("dialog");
  // Erst wenn der Steuersatz da ist, sind die Angaben geladen
  await expect(fenster.getByRole("region", { name: "Rechnungsdaten" })).toContainText("19 %");
  await expect(fenster.getByRole("region", { name: "Zahlungen" })).toHaveCount(0);
  await page.keyboard.press("Escape");
});

/** Die Helfer für die Abschnitte der Editoren (e2e/editor-abschnitte.ts) an dieser Seite */
const abschnittKopf = (name: string) => editorAbschnittDetails(page, name);
const abschnittOffen = (name: string, offen: boolean) => editorAbschnittOffen(page, name, offen);
const zuklappen = (name: string) => editorAbschnittZuklappen(page, name);

/** Die eingeklappten Abschnitte unter den Positionen (#355) */
const RECHNUNG_ABSCHNITTE = ["Zahlung", "Steuer und Währung", "Bestellung und Lieferung", "Rechnungsart, E-Rechnung und Sprache"];
const ANGEBOT_ABSCHNITTE = ["Steuer und Währung", "Bestellung und Lieferung", "Sprache"];

async function einePositionAusfuellen() {
  await kundeWaehlen(page);
  await bezeichnungFeld(page, 1).fill("Beratung Editorabschnitte");
  await page.getByLabel("Menge Position 1").fill("1");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("100,00");
}

async function entwurfLoeschen() {
  await editorMenue(page, "Entwurf löschen");
  await bestaetigen(page, "Entwurf löschen");
  await expect(page).toHaveURL(/\/(rechnungen|angebote)(?:\?.*)?$/);
}

test("Rechnungseditor: was eine Vorgabe hat, steht eingeklappt unter den Positionen, die Überschriften nennen das Gesetzte (#2457, #355)", async () => {
  await go("/rechnungen/neu");
  // Alle Abschnitte starten zu; die Überschrift nennt die Vorgaben, Teile mit Komma getrennt
  for (const name of RECHNUNG_ABSCHNITTE) await abschnittOffen(name, false);
  await expect(editorAbschnittKopf(page, "Zahlung")).toContainText(/Überweisung, \d+ Tage, fällig \d{2}\.\d{2}\.\d{4}/);
  await expect(editorAbschnittKopf(page, "Steuer und Währung")).toContainText("Inland: Regulär (19 %, 7 % oder 0 %)");
  await expect(editorAbschnittKopf(page, "Rechnungsart, E-Rechnung und Sprache")).toContainText("Rechnung, ZUGFeRD, Deutsch");
  await expect(editorAbschnittKopf(page, "Bestellung und Lieferung").locator(".form-section-kurz")).toHaveCount(0);
  // Oben steht, was jeder Beleg braucht, auch der Leistungszeitraum; Netto oder Brutto im Kopf der Positionen
  await expect(page.getByRole("combobox", { name: "Kunde", exact: true })).toBeVisible();
  for (const feld of ["Rechnungsdatum", "Leistung von", "Leistung bis"]) {
    await expect(page.getByLabel(feld, { exact: true }), feld).toBeVisible();
  }
  await expect(page.getByRole("group", { name: "Preise der Positionen" })).toBeVisible();
  // Zu steht, was eine Vorgabe hat oder die wenigsten brauchen
  for (const feld of [
    "Zahlungsziel in Tagen",
    "Zahlungsart",
    "Umsatzsteuer",
    "Währung",
    "Bestellnummer (optional)",
    "Eigene Auftragsnummer (optional)",
    "Lieferscheinnummer (optional)",
    "Rechnungsart",
    "E-Rechnungsformat",
    "Sprache",
  ]) {
    await expect(page.getByLabel(feld, { exact: true }), feld).toBeHidden();
  }

  // Erst Kunde und Position: Die Wahl des Kunden setzt Sprache und Zahlungsziel aus dem Kontakt
  await einePositionAusfuellen();
  // Gesetztes steht in der Überschrift, auch zugeklappt
  await editorAbschnittOeffnen(page, "Bestellung und Lieferung");
  await page.getByLabel("Bestellnummer (optional)", { exact: true }).fill("4500-2457");
  await expect(editorAbschnittKopf(page, "Bestellung und Lieferung")).toContainText("Bestellnr. 4500-2457");
  await zuklappen("Bestellung und Lieferung");
  await expect(editorAbschnittKopf(page, "Bestellung und Lieferung")).toContainText("Bestellnr. 4500-2457");
  await editorAbschnittOeffnen(page, "Zahlung");
  await page.getByLabel("Zahlungsziel in Tagen", { exact: true }).fill("30");
  await expect(editorAbschnittKopf(page, "Zahlung").locator(".form-section-kurz")).toHaveText(/^Überweisung, 30 Tage, fällig \d{2}\.\d{2}\.\d{4}$/);
  await zuklappen("Zahlung");
  await editorAbschnittOeffnen(page, "Rechnungsart, E-Rechnung und Sprache");
  await pickOption(page.getByLabel("Sprache", { exact: true }), "Englisch");
  await expect(editorAbschnittKopf(page, "Rechnungsart, E-Rechnung und Sprache")).toContainText("Rechnung, ZUGFeRD, Englisch");
  await zuklappen("Rechnungsart, E-Rechnung und Sprache");

  // Zugeklappt Gesetztes geht beim Speichern mit; danach stehen die Abschnitte wieder zu, die Überschrift nennt es
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await go(page.url());
  for (const name of RECHNUNG_ABSCHNITTE) await abschnittOffen(name, false);
  await expect(editorAbschnittKopf(page, "Bestellung und Lieferung")).toContainText("Bestellnr. 4500-2457");
  await expect(editorAbschnittKopf(page, "Zahlung")).toContainText("Überweisung, 30 Tage");
  await expect(editorAbschnittKopf(page, "Rechnungsart, E-Rechnung und Sprache")).toContainText("Rechnung, ZUGFeRD, Englisch");
  await expect((await editorAbschnittOeffnen(page, "Bestellung und Lieferung")).getByLabel("Bestellnummer (optional)", { exact: true })).toHaveValue(
    "4500-2457",
  );
  await expect((await editorAbschnittOeffnen(page, "Zahlung")).getByLabel("Zahlungsziel in Tagen", { exact: true })).toHaveValue("30");
  await entwurfLoeschen();
});

test("Aufgeklappte Abschnitte im Editor: unter den Positionen je eine Zeile über die Karte, auch Zahlungsplan und Anhänge (#2457, #355)", async () => {
  // Die Anhänge gibt es erst am gespeicherten Entwurf
  await go("/angebote/neu");
  const vorher = page.viewportSize()!;
  // Messwerte in px: Abstand zwischen der Unterkante der Überschriftenzeile und dem ersten Element des Inhalts, die Auskunft von
  // der Überschrift, die Breite der Zeile gegen die der Karte
  const messen = (name: string) =>
    abschnittKopf(name).evaluate((details) => {
      const links = (element: Element) => element.getBoundingClientRect().left;
      const mitte = (element: Element) => (element.getBoundingClientRect().top + element.getBoundingClientRect().bottom) / 2;
      const zeile = details.querySelector(":scope > summary")!;
      const karte = details.closest(".card")!;
      const ueberschrift = zeile.querySelector(":scope > :is(h2, h3)")!;
      const auskunft = zeile.querySelector(":scope > .form-section-kurz");
      const erstes = details.querySelector(".form-section-inhalt")!.firstElementChild!;
      return {
        abstand: erstes.getBoundingClientRect().top - zeile.getBoundingClientRect().bottom,
        auskunft: auskunft ? links(auskunft) + parseFloat(getComputedStyle(auskunft).paddingLeft) - links(ueberschrift) : null,
        auskunftVersatz: auskunft ? mitte(auskunft) - mitte(ueberschrift) : null,
        zeileBreite: zeile.getBoundingClientRect().width,
        karteInnen: karte.clientWidth,
      };
    });
  const pruefen = async (namen: string[]) => {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 375, height: 800 },
    ]) {
      await page.setViewportSize(viewport);
      const spalten = new Set<number>();
      for (const name of namen) {
        await editorAbschnittOeffnen(page, name);
        const wo = `${name} bei ${viewport.width} px`;
        const m = await messen(name);
        expect(m.abstand, `${wo}: Inhalt unter der Zeile`).toBeGreaterThanOrEqual(0);
        // In der Karte unter den Positionen ist jeder Abschnitt eine Zeile über die ganze Karte, Zahlungsplan und Anhänge auch (#355);
        // breit steht die Auskunft in derselben Zeile hinter dem Titel fester Breite, bei allen Abschnitten an derselben Stelle (DESIGN.md)
        expect(Math.abs(m.zeileBreite - m.karteInnen), `${wo}: Zeile über die ganze Karte`).toBeLessThanOrEqual(1);
        if (viewport.width === 1440 && m.auskunft !== null) {
          expect(Math.abs(m.auskunftVersatz!), `${wo}: Auskunft in der Zeile des Titels`).toBeLessThanOrEqual(2);
          expect(m.auskunft, `${wo}: Auskunft hinter dem Titel`).toBeGreaterThanOrEqual(184);
          spalten.add(Math.round(m.auskunft));
        }
      }
      expect(spalten.size, `Auskunft bei ${viewport.width} px in einer Spalte`).toBeLessThanOrEqual(1);
    }
  };
  try {
    const plan = await editorAbschnittOeffnen(page, "Zahlungsplan");
    await pickAndClear(plan.getByLabel("Vorlage übernehmen", { exact: true }), "30/40/30");
    await pruefen([...ANGEBOT_ABSCHNITTE, "Zahlungsplan"]);
    await page.setViewportSize(vorher);
    await einePositionAusfuellen();
    await page.getByRole("button", { name: "Speichern", exact: true }).click();
    await page.waitForURL(/angebote\/[0-9a-f-]{36}$/);
    await warteAufSeite(page);
    await pruefen([...ANGEBOT_ABSCHNITTE, "Zahlungsplan", "Anhänge"]);
    await page.setViewportSize(vorher);
    await entwurfLoeschen();
    // Die Rechnung hat dazu „Zahlung“ und „Rechnungsart, E-Rechnung und Sprache“
    await go("/rechnungen/neu");
    await pruefen(RECHNUNG_ABSCHNITTE);
  } finally {
    await page.setViewportSize(vorher);
  }
});

test("Rechnungseditor: Leistungszeitraum steht oben, auch als Pflicht bei einer Teilleistung, und klappt nichts auf (#2457, #355)", async () => {
  await go("/rechnungen/neu");
  const von = page.getByLabel("Leistung von", { exact: true });
  const bis = page.getByLabel("Leistung bis", { exact: true });
  await expect(von).toBeVisible();
  await expect(bis).toBeVisible();
  await expect(von).not.toHaveAttribute("required");

  // Abschlagsrechnung mit Teilleistung: „Leistung von“ wird Pflicht und steht schon oben
  await editorAbschnittOeffnen(page, "Rechnungsart, E-Rechnung und Sprache");
  await pickOption(page.getByLabel("Rechnungsart", { exact: true }), "Abschlagsrechnung");
  await expect(editorAbschnittKopf(page, "Rechnungsart, E-Rechnung und Sprache")).toContainText("Abschlagsrechnung, ZUGFeRD, Deutsch");
  await page.getByRole("checkbox", { name: "Teilleistung bereits erbracht" }).check();
  await expect(von).toHaveAttribute("required");
  // Die Wahl der Nutzerin gilt: Zugeklappt bleibt zu, die Leistung bleibt sichtbar
  await zuklappen("Rechnungsart, E-Rechnung und Sprache");
  await expect(von).toBeVisible();
  await expect(editorAbschnittKopf(page, "Rechnungsart, E-Rechnung und Sprache")).toContainText("Abschlagsrechnung");

  await editorAbschnittOeffnen(page, "Rechnungsart, E-Rechnung und Sprache");
  await pickOption(page.getByLabel("Rechnungsart", { exact: true }), "Rechnung");
  await expect(von).not.toHaveAttribute("required");
  await zuklappen("Rechnungsart, E-Rechnung und Sprache");
  await von.fill(day(-5));
  await bis.fill(day(-2));
  await einePositionAusfuellen();
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await go(page.url());
  // Ein gespeicherter Leistungszeitraum steht oben; kein Abschnitt klappt deswegen auf
  await expect(von).toBeVisible();
  await expect(von).toHaveValue(day(-5).split("-").reverse().join("."));
  await expect(bis).toHaveValue(day(-2).split("-").reverse().join("."));
  for (const name of RECHNUNG_ABSCHNITTE) await abschnittOffen(name, false);
  await entwurfLoeschen();
});

test("Rechnungseditor: Kunde und Datum stehen nebeneinander, im schmalen Fenster untereinander (#355, #2991)", async () => {
  const vorher = page.viewportSize()!;
  const kopf = page.getByRole("region", { name: "Rechnungsdaten", exact: true });
  const raster = kopf.locator(".editor-kopf-grid");
  const kunde = kopf.getByRole("combobox", { name: "Kunde", exact: true });
  const datum = kopf.getByLabel("Rechnungsdatum", { exact: true });
  // Abstand der Oberkanten: 0 in einer Reihe, sonst steht das Datum unter dem Kunden
  const versatz = async () => Math.round((await datum.boundingBox())!.y - (await kunde.boundingBox())!.y);
  try {
    // Auch mit angehefteter Vorschau ist die Karte über 520 px breit (vorschauAnheften in daten.ts)
    await go("/rechnungen/neu");
    await expect(raster).toHaveAttribute("data-breite", "breit");
    await expect.poll(versatz).toBe(0);
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(raster).toHaveAttribute("data-breite", "schmal");
    await expect.poll(versatz).toBeGreaterThan(0);
  } finally {
    await page.setViewportSize(vorher);
  }
});

test("Rechnungseditor: Kunde und Datum stehen schon vor der Hydrierung richtig, am Handy untereinander (#2991)", async ({ browser }) => {
  // Ohne JavaScript zeigt die Seite das HTML vom Server, also den Stand vor der ersten Messung der Kopfkarte
  const storageState = await page.context().storageState();
  for (const [width, nebeneinander] of [
    [375, false],
    [1440, true],
  ] as const) {
    const context = await browser.newContext({ storageState, javaScriptEnabled: false, viewport: { width, height: 800 } });
    try {
      const seite = await context.newPage();
      await seite.goto("/rechnungen/neu");
      const kopf = seite.getByRole("region", { name: "Rechnungsdaten", exact: true });
      const kunde = kopf.getByRole("combobox", { name: "Kunde", exact: true });
      const datum = kopf.getByLabel("Rechnungsdatum", { exact: true });
      await expect(kunde).toBeVisible();
      const versatz = Math.round((await datum.boundingBox())!.y - (await kunde.boundingBox())!.y);
      expect(versatz === 0, `${width} px, Versatz ${versatz}`).toBe(nebeneinander);
    } finally {
      await context.close();
    }
  }
});

test("Angebotseditor: Abschnitte und Zahlungsplan stehen zu, der Gesamtrabatt in den Summen, die Überschrift nennt das Gesetzte (#2457, #355)", async () => {
  await go("/angebote/neu");
  for (const name of [...ANGEBOT_ABSCHNITTE, "Zahlungsplan"]) await abschnittOffen(name, false);
  await expect(editorAbschnittKopf(page, "Sprache")).toContainText("Deutsch");
  await expect(editorAbschnittKopf(page, "Steuer und Währung")).toContainText("Inland: Regulär (19 %, 7 % oder 0 %)");
  // Ein Angebot hat weder E-Rechnungsformat noch Rechnungsart; EUR als Vorgabe steht nicht in der Überschrift
  for (const name of ANGEBOT_ABSCHNITTE) await expect(editorAbschnittKopf(page, name)).not.toContainText(/EUR|ZUGFeRD|Rechnung/);
  await expect(page.getByRole("region", { name: "Rechnungsart, E-Rechnung und Sprache" })).toHaveCount(0);
  // Der Gesamtrabatt ist erst ein Knopf unter den Positionen
  await expect(gesamtrabattFeld(page)).toHaveCount(0);
  const rabattKnopf = page.getByRole("button", { name: "Gesamtrabatt hinzufügen", exact: true });
  await expect(rabattKnopf).toBeVisible();
  // Anhänge gibt es erst am gespeicherten Entwurf
  await expect(page.getByRole("region", { name: "Anhänge" })).toHaveCount(0);

  await einePositionAusfuellen();
  // „Gesamtrabatt hinzufügen“ legt die Zeile in den Summen an und setzt den Fokus hinein; der Knopf verschwindet
  await rabattKnopf.click();
  await expect(gesamtrabattFeld(page)).toBeFocused();
  await expect(rabattKnopf).toHaveCount(0);
  await gesamtrabattFeld(page).fill("5 %");
  const summe = page.locator("table.summen-tabelle.editor-summe");
  await expect(summe.getByRole("row", { name: "Summe netto" })).toContainText("95,00 €");
  const plan = await editorAbschnittOeffnen(page, "Zahlungsplan");
  await pickAndClear(plan.getByLabel("Vorlage übernehmen", { exact: true }), "30/40/30");
  await expect(plan.locator(":scope > details > summary")).toContainText("3 Teile");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.waitForURL(/angebote\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);

  // Ein gespeicherter Plan steht offen, der gespeicherte Rabatt in den Summen; was nur Vorgaben hat, bleibt zu
  await abschnittOffen("Zahlungsplan", true);
  await expect(gesamtrabattFeld(page)).toHaveValue("5 %");
  for (const name of ANGEBOT_ABSCHNITTE) await abschnittOffen(name, false);
  await abschnittOffen("Anhänge", false);
  await expect(abschnittKopf("Anhänge").locator(":scope > summary")).not.toContainText("Datei");
  await editorAbschnittOeffnen(page, "Anhänge");
  await page.getByLabel("PDF-Anhänge auswählen").setInputFiles([
    { name: "agb.pdf", mimeType: "application/pdf", buffer: attachmentPdf("AGB") },
    { name: "leistung.pdf", mimeType: "application/pdf", buffer: attachmentPdf("Leistung") },
  ]);
  await expect(abschnittKopf("Anhänge").locator(":scope > summary")).toContainText("2 Dateien");

  // Der Mülleimer entfernt den Gesamtrabatt, der Knopf steht wieder da
  await page.getByRole("button", { name: "Gesamtrabatt entfernen", exact: true }).click();
  await expect(gesamtrabattFeld(page)).toHaveCount(0);
  await expect(rabattKnopf).toBeVisible();
  await expect(summe.getByRole("row", { name: "Summe netto" })).toContainText("100,00 €");
  await entwurfLoeschen();
});

test("Rechnungseditor: ein Fehler im zugeklappten Abschnitt klappt ihn auf und setzt den Fokus, im Browser und vom Server (#2457, #355)", async () => {
  const speichern = page.getByRole("button", { name: "Speichern", exact: true });
  await go("/rechnungen/neu");
  await einePositionAusfuellen();

  // Prüfung im Browser: Die Lieferanschrift „Abweichende Lieferanschrift“ ist unvollständig
  await editorAbschnittOeffnen(page, "Bestellung und Lieferung");
  await page.getByLabel("Abweichende Lieferanschrift", { exact: true }).check();
  await zuklappen("Bestellung und Lieferung");
  await speichern.click();
  await abschnittOffen("Bestellung und Lieferung", true);
  await expect(page.getByLabel("Empfänger", { exact: true })).toBeFocused();
  await expect(page).toHaveURL(/\/rechnungen\/neu$/);
  await page.getByLabel("Wie Rechnungsanschrift", { exact: true }).check();
  await zuklappen("Bestellung und Lieferung");

  // Ebenso das Zahlungsziel außerhalb von 0 bis 120 Tagen
  await editorAbschnittOeffnen(page, "Zahlung");
  const zahlungsziel = page.getByLabel("Zahlungsziel in Tagen", { exact: true });
  await zahlungsziel.fill("121");
  await zuklappen("Zahlung");
  await speichern.click();
  await abschnittOffen("Zahlung", true);
  await expect(zahlungsziel).toBeFocused();
  await expect(page).toHaveURL(/\/rechnungen\/neu$/);
  await zahlungsziel.fill("14");
  await zuklappen("Zahlung");

  // Fehler vom Server: Der Browser prüft die Währung nicht, das Schema des Servers lehnt „US“ ab
  await editorAbschnittOeffnen(page, "Steuer und Währung");
  const waehrung = page.getByLabel("Währung", { exact: true });
  await waehrung.fill("US");
  await zuklappen("Steuer und Währung");
  await speichern.click();
  await expect(page.getByText(/Währung als dreistelliger Code/).first()).toBeVisible();
  await abschnittOffen("Steuer und Währung", true);
  await expect(waehrung).toBeFocused();
  await expect(page).toHaveURL(/\/rechnungen\/neu$/);
  await waehrung.fill("EUR");
  await zuklappen("Steuer und Währung");

  // Leistung bis vor Leistung von lehnt erst der Server ab; die Felder stehen oben, kein Abschnitt klappt dafür auf
  await page.getByLabel("Leistung von", { exact: true }).fill(day(-2));
  await page.getByLabel("Leistung bis", { exact: true }).fill(day(-9));
  await speichern.click();
  await expect(page.getByText("Leistungszeitraum endet vor seinem Beginn").first()).toBeVisible();
  await expect(page.getByLabel("Leistung bis", { exact: true })).toBeFocused();
  for (const name of RECHNUNG_ABSCHNITTE) await abschnittOffen(name, false);
  await expect(page).toHaveURL(/\/rechnungen\/neu$/);
});

test("Angebotseditor: ein Fehler im Gesamtrabatt, im Zahlungsplan oder in einem zugeklappten Abschnitt setzt den Fokus dorthin (#2457, #355)", async () => {
  const speichern = page.getByRole("button", { name: "Speichern", exact: true });
  await go("/angebote/neu");
  await einePositionAusfuellen();

  // Der Gesamtrabatt steht in den Summen und lässt sich nicht zuklappen: Der Fokus springt vom Knopf zurück ins Feld
  await gesamtrabattEintragen(page, "2000");
  await page.getByLabel("Menge Position 1").focus();
  await speichern.click();
  await expect(page.getByText("Der Gesamtrabatt ist höher als die Summe der Positionen")).toBeVisible();
  await expect(gesamtrabattFeld(page)).toBeFocused();
  await gesamtrabattFeld(page).fill("");

  const plan = await editorAbschnittOeffnen(page, "Zahlungsplan");
  await pickAndClear(plan.getByLabel("Vorlage übernehmen", { exact: true }), "30/40/30");
  await plan.getByLabel("Anteil Zahlung 1 in Prozent").fill("");
  await zuklappen("Zahlungsplan");
  await speichern.click();
  await abschnittOffen("Zahlungsplan", true);
  await expect(plan.getByText("Je Zeile einen Anteil angeben")).toBeVisible();
  await plan.getByLabel("Anteil Zahlung 1 in Prozent").fill("30");

  // Die Lieferanschrift steht im Angebot ebenso eingeklappt
  await editorAbschnittOeffnen(page, "Bestellung und Lieferung");
  await page.getByLabel("Abweichende Lieferanschrift", { exact: true }).check();
  await zuklappen("Bestellung und Lieferung");
  await speichern.click();
  await abschnittOffen("Bestellung und Lieferung", true);
  await expect(page.getByLabel("Empfänger", { exact: true })).toBeFocused();
  await page.getByLabel("Wie Rechnungsanschrift", { exact: true }).check();

  // Leistung bis vor Leistung von meldet der Server; die Felder stehen oben, kein Abschnitt klappt dafür auf
  await zuklappen("Bestellung und Lieferung");
  await page.getByLabel("Leistung von", { exact: true }).fill(day(-2));
  await page.getByLabel("Leistung bis", { exact: true }).fill(day(-9));
  await speichern.click();
  await expect(page.getByText("Leistungszeitraum endet vor seinem Beginn").first()).toBeVisible();
  await expect(page.getByLabel("Leistung bis", { exact: true })).toBeFocused();
  for (const name of ANGEBOT_ABSCHNITTE) await abschnittOffen(name, false);
  await expect(page).toHaveURL(/\/angebote\/neu$/);
});

test("Auftragsbestätigungen: lange Wörter in Kunde und externer Referenz brechen in ihrer Zelle um (#3002)", async ({ request }) => {
  await go("/einstellungen?bereich=ki");
  const access = page.getByLabel("Zugang für KI-Assistenten und API einschalten");
  if (!(await access.isChecked())) {
    await access.click();
    await expect(access).toBeChecked();
  }
  const tokens = page.getByRole("region", { name: "API-Tokens" });
  const form = tokens.getByRole("form", { name: "Neues Token" });
  const rechte = form.getByRole("group", { name: "Rechte" });
  await form.getByLabel("Name").fill("AB anlegen Review");
  await rechte.getByRole("group", { name: "KI-Assistent (MCP)" }).getByRole("button", { name: "Aus" }).click();
  await rechte.getByRole("group", { name: "Auftragsbestätigungen" }).getByRole("button", { name: "Festschreiben" }).click();
  await rechte.getByRole("group", { name: "Kontakte" }).getByRole("button", { name: "Schreiben" }).click();
  await form.getByRole("button", { name: "Token anlegen" }).click();
  const headers = { Authorization: `Bearer ${await tokens.getByLabel(/Token für „AB anlegen Review“/).inputValue()}` };
  // Ein Wort ohne Trennstelle, breiter als die Spalte Kunde bei 1025 px mit ausgeklappter Navigation
  const neu = await request.post("/api/v1/kontakte", { headers, data: { name: "Feinmechanikwerkstättengenossenschaft Nord" } });
  expect(neu.status(), await neu.text()).toBe(201);
  const kontakt = (await neu.json()) as { id: string };
  // Shopify Admin API: die ID einer Bestellung als GID, ohne Leerzeichen und ohne Bindestrich
  const referenz = "gid://shopify/Order/5432109876543";
  const antwort = await request.post("/api/v1/auftragsbestaetigungen", {
    headers,
    data: {
      externalSource: "shopify",
      externalId: referenz,
      contactId: kontakt.id,
      lines: [{ description: "Bausatz Alpha", quantity: 2000, unit: "Stk.", unitPrice: 2500, taxRate: 1900 }],
    },
  });
  expect(antwort.status(), await antwort.text()).toBe(201);
  try {
    // 1025: schmalste Breite ohne die zusammengerückten Spalten des Tablets, Navigation ausgeklappt
    for (const width of [1440, 1025, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await go("/auftragsbestaetigungen");
      const zelle = page.getByText(`shopify · ${referenz}`, { exact: true });
      await expect(zelle).toBeVisible();
      // Jede Zelle der Zeile hält ihren Text, statt in die nächste Spalte oder über die Karte zu laufen
      const zeile = page.getByRole("link").filter({ has: zelle });
      const zuBreit = await zeile.evaluate((e) => [...e.children].filter((c) => c.scrollWidth > c.clientWidth).map((c) => c.textContent));
      expect(zuBreit, `Breite ${width}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Seite rollt bei ${width}`).toBe(true);
    }
  } finally {
    await page.setViewportSize({ width: 1440, height: 900 });
  }
});

test("Ausgeblendete Lieferscheine nehmen die leere Karte am Angebot mit (#3002)", async () => {
  await go("/angebote/neu");
  await kundeWaehlen(page);
  await bezeichnungFeld(page, 1).fill("Review Bausatz");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("40");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.waitForURL(/angebote\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  const angebotUrl = new URL(page.url()).pathname;
  await page.getByRole("button", { name: "Festschreiben" }).click();
  await bestaetigen(page, "Festschreiben");
  await expect(page.getByRole("region", { name: /Antwort des Kunden/ })).toContainText("Offen", { timeout: 30_000 });
  await page.getByRole("button", { name: "Angenommen", exact: true }).click();
  await page.getByRole("link", { name: "Bestätigung festschreiben" }).click();
  await expect(page.getByText(/^Aus Angebot AN-/)).toBeVisible();
  await page.getByRole("button", { name: "Festschreiben" }).click();
  await bestaetigen(page, "Festschreiben");
  await page.waitForURL(/\/auftragsbestaetigungen(?:\?|$)/);
  await gehe(page, angebotUrl);
  const karte = page.getByRole("region", { name: "Lieferscheine" });
  await expect(karte).toContainText("Noch kein Lieferschein");

  await gehe(page, "/einstellungen?bereich=bereiche");
  const haken = page.getByRole("region", { name: "Bereiche im Menü" }).getByRole("checkbox", { name: "Lieferscheine", exact: true });
  await haken.uncheck();
  await expect(page.getByText("Lieferscheine ist ausgeblendet.")).toBeVisible();
  try {
    await gehe(page, angebotUrl);
    await expect(page.getByRole("region", { name: "Auftragsbestätigungen zu diesem Angebot" })).toBeVisible();
    await expect(karte).toHaveCount(0);
  } finally {
    await gehe(page, "/einstellungen?bereich=bereiche");
    await haken.check();
    await expect(page.getByText("Lieferscheine steht wieder im Menü.")).toBeVisible();
  }
});

test("Seiten mit den Daten dieses Abschnitts ohne axe-Verstöße", async () => {
  await ohneAxeVerstoesse(page, ["/angebote", "/auftragsbestaetigungen", "/rechnungen"]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});
