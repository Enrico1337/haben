import { expect, type Locator, type Page, test } from "@playwright/test";
import { abzugEinspielen } from "./abzug.ts";
import { YEAR } from "./daten.ts";
import type { Durchlauf } from "./durchlaeufe.ts";
import { axeVerstoesse, bestaetigen, durchlaufSeite, kontrasteInThemes, ohneAxeVerstoesse } from "./einrichtung.ts";
import { optionList, pickOption, pickOptionByKeyboard } from "./pick-option.ts";
import { gehe } from "./warten.ts";

/**
 * Abschnitt von belege-steuern (#1742), abgespalten aus belege-steuern-anlagen, damit beide deutlich unter 240 s
 * bleiben (e2e/dauern.ts): Abgang als Entnahme, Privatnutzung (Pkw & Fahrrad), Leasing, BWA-Abschreibungen.
 */

const DURCHLAUF = "belege-steuern-anlagen-nutzung" satisfies Durchlauf;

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

test("Anlage: Abgang als Entnahme ins Privatvermögen mit Entnahmewert und Vorsteuer beim Kauf (#1970)", async () => {
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  await form.getByLabel("Bezeichnung").fill("Kamera Entnahme");
  await pickOption(form.getByRole("combobox", { name: "Art", exact: true }), "Sonstige Betriebs- und Geschäftsausstattung");
  await form.getByLabel("Anschaffungsdatum").fill(`${YEAR - 2}-01-10`);
  await form.getByLabel("Anschaffungskosten netto (€)").fill("2.400,00");
  await form.getByLabel("Nutzungsdauer in Jahren").fill("4");
  await form.getByLabel("Erster Tag in Haben").fill(`${YEAR}-01-01`);
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("1.200,00");
  // Die Art des Abgangs gibt es erst mit Abgangsdatum; vorgewählt ist der Verkauf wie bisher
  const entnahme = form.getByRole("radio", { name: "Entnahme ins Privatvermögen" });
  await expect(entnahme).toHaveCount(0);
  await form.getByRole("textbox", { name: /^Abgang/ }).fill(`${YEAR}-10-15`);
  await expect(form.getByRole("radio", { name: "Verkauf oder Verschrottung" })).toBeChecked();
  await entnahme.check();
  // Ohne Entnahmewert: Fehler am Feld, der Fokus steht dort
  const wert = form.getByLabel("Entnahmewert netto (€)");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await expect(wert).toBeFocused();
  await expect(wert).toHaveAccessibleDescription(/Trag den Entnahmewert netto ein/);
  await wert.fill("800,00");
  const vorsteuer = form.getByRole("checkbox", { name: "Beim Kauf Vorsteuer gezogen" });
  await expect(vorsteuer).not.toBeChecked();
  await expect(vorsteuer).toHaveAccessibleDescription(/Umsatzsteuer an, 19\s%/);
  await vorsteuer.check();
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);

  const angaben = page.getByRole("region", { name: "Angaben" });
  await expect(angaben.getByRole("radio", { name: "Entnahme ins Privatvermögen" })).toBeChecked();
  await expect(angaben.getByLabel("Entnahmewert netto (€)")).toHaveValue("800,00");
  await expect(angaben.getByRole("checkbox", { name: "Beim Kauf Vorsteuer gezogen" })).toBeChecked();
  // Zurück zum Verkauf: die Entnahme fällt weg
  await angaben.getByRole("radio", { name: "Verkauf oder Verschrottung" }).check();
  await expect(angaben.getByLabel("Entnahmewert netto (€)")).toHaveCount(0);
  await angaben.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert." })).toBeVisible();
  // Das Formular baut sich nach dem Speichern aus den gespeicherten Werten neu auf
  await expect(angaben.getByRole("radio", { name: "Verkauf oder Verschrottung" })).toBeChecked();
  await angaben.getByRole("radio", { name: "Entnahme ins Privatvermögen" }).check();
  await expect(angaben.getByLabel("Entnahmewert netto (€)")).toHaveValue("");
  // Die Anlage gehört nur diesem Test
  await page.locator(".page-head").getByRole("button", { name: "Löschen", exact: true }).click();
  await bestaetigen(page, "Anlage löschen");
  await expect(page).toHaveURL(/\/anlagen(?:\?.*)?$/);
});

test("Anlage: Fahrrad unter „Sonstige Transportmittel“ privat genutzt, nur Umsatzsteuer, keine Entnahme (#530)", async () => {
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  await form.getByLabel("Bezeichnung").fill("E-Bike Pendelrad");
  const art = form.getByRole("combobox", { name: "Art", exact: true });
  await pickOption(art, "Sonstige Transportmittel (z. B. Anhänger, Lastenrad, Boot)");
  const fahrrad = form.getByRole("checkbox", { name: "Fahrrad oder E-Bike, auch privat genutzt" });
  await fahrrad.check();
  await form.getByLabel("Unverbindliche Preisempfehlung (€)").fill("4.080,00");
  // 1 % von 4.080 € abzüglich 20 % = 32 € netto, darauf 19 %
  const hinweis = form.getByText(/^Keine Entnahme für die Einkommensteuer/);
  await expect(hinweis).toContainText(/Umsatzsteuer 6,08\s€ auf 32,00\s€/);
  const abschlag = form.getByRole("checkbox", { name: /Abschlag für Kosten ohne Vorsteuer/ });
  await abschlag.uncheck();
  await expect(hinweis).toContainText(/Umsatzsteuer 7,60\s€ auf 40,00\s€/);
  await abschlag.check();
  // Beim Pkw stehen Antrieb und Satz, beim Fahrrad nicht; unter einer anderen Art gibt es das Häkchen nicht, und ein
  // Wechsel der Art nimmt es zurück
  await expect(form.getByLabel("Antrieb")).toHaveCount(0);
  await pickOption(art, "Sonstige Betriebs- und Geschäftsausstattung");
  await expect(fahrrad).toHaveCount(0);
  await pickOption(art, "Sonstige Transportmittel (z. B. Anhänger, Lastenrad, Boot)");
  await expect(fahrrad).not.toBeChecked();
  await fahrrad.check();
  await expect(form.getByLabel("Unverbindliche Preisempfehlung (€)")).toHaveValue("4.080,00");
  // Erst nach dem Wechsel der Art: Er leert die Nutzungsdauer (#312)
  await form.getByLabel("Anschaffungsdatum").fill(`${YEAR - 1}-05-15`);
  await form.getByLabel("Anschaffungskosten netto (€)").fill("3.428,57");
  await form.getByLabel("Nutzungsdauer in Jahren").fill("7");
  await form.getByLabel("Erster Tag in Haben").fill(`${YEAR}-01-01`);
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("3.102,04");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);

  // Das Formular baut sich aus den gespeicherten Werten neu auf
  const angaben = page.getByRole("region", { name: "Angaben" });
  await expect(angaben.getByRole("checkbox", { name: "Fahrrad oder E-Bike, auch privat genutzt" })).toBeChecked();
  await expect(angaben.getByLabel("Unverbindliche Preisempfehlung (€)")).toHaveValue("4.080,00");
  await expect(angaben.getByRole("checkbox", { name: "Umsatzsteuer auf die Privatnutzung" })).toBeChecked();
  await expect(angaben.getByRole("checkbox", { name: /Abschlag für Kosten ohne Vorsteuer/ })).toBeChecked();

  // In der Liste steht die Umsatzsteuer statt einer Entnahme
  await go("/anlagen");
  const zeile = page.getByRole("link").filter({ hasText: "E-Bike Pendelrad" });
  await expect(zeile).toContainText(/Privatnutzung, Umsatzsteuer \d/);
  // Die Anlage gehört nur diesem Test
  await zeile.click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);
  await page.locator(".page-head").getByRole("button", { name: "Löschen", exact: true }).click();
  await bestaetigen(page, "Anlage löschen");
  await expect(page).toHaveURL(/\/anlagen(?:\?.*)?$/);
});

test("Geleastes Fahrzeug: erfassen mit Satz nach dem Leasingbeginn, im Anlagenverzeichnis offen, in der BWA, nach dem Löschen weg (#3085)", async () => {
  const jahr = YEAR - 1;
  await go(`/anlagen?jahr=${jahr}`);
  const karte = page.getByRole("region", { name: "Gemietete und geleaste Fahrzeuge" });
  await karte.getByRole("link", { name: "Fahrzeug erfassen" }).click();
  await page.waitForURL(/\/anlagen\/fahrzeuge\/neu$/);
  const form = page.getByRole("region", { name: "Angaben" });
  // Ohne Angaben: Fehler an der Bezeichnung, der Fokus steht dort
  await form.getByRole("button", { name: "Fahrzeug erfassen" }).click();
  await expect(form.getByLabel("Bezeichnung")).toBeFocused();
  await expect(form.getByLabel("Bezeichnung")).toHaveAccessibleDescription(/Trag eine Bezeichnung ein/);
  await form.getByLabel("Bezeichnung").fill("Leasing E-Auto");
  await form.getByLabel("Bruttolistenpreis (€)").fill("80.000,00");
  // Der Vorschlag richtet sich nach dem Beginn des Leasings: 80.000 € liegen bis Juni 2025 über der Grenze, danach darunter
  const satz = form.getByRole("combobox", { name: "Satz je Monat" });
  await form.getByLabel("Leasing ab").fill("2025-06-30");
  await expect(satz).toHaveText("0,5 % (Vorschlag)");
  await form.getByLabel("Leasing ab").fill(`${jahr}-07-01`);
  await expect(satz).toHaveText("0,25 % (Vorschlag)");
  // Antrieb und Satz als Auswahl wie im Anlageformular (#3148): Der Vorschlag folgt dem Antrieb, die Erklärung je Satz
  // nennt den Beginn des Leasings statt der Anschaffung, ein gewählter Satz bleibt (Review #3143)
  const antrieb = form.getByRole("combobox", { name: "Antrieb", exact: true });
  await pickOption(antrieb, "Verbrenner");
  await expect(satz).toHaveText("1 % (Vorschlag)");
  await pickOption(antrieb, "Elektro");
  await expect(satz).toHaveText("0,25 % (Vorschlag)");
  await satz.click();
  const saetze = await optionList(satz);
  await expect(saetze.getByRole("option", { name: "0,25 % (Vorschlag)", exact: true })).toHaveAccessibleDescription(
    /^Leasing ab 2019: Elektroauto bis 100\.000\s€ Listenpreis$/,
  );
  await page.keyboard.press("Escape");
  await pickOptionByKeyboard(satz, "1 %");
  await expect(satz).toHaveText("1 %");
  await expect(form).toContainText("Je Monat 800,00 € Entnahme");
  await pickOption(satz, "0,25 % (Vorschlag)");
  await expect(form).toContainText("Je Monat 200,00 € Entnahme, Umsatzsteuer 121,60 € auf 640,00 €");
  // Der Listenpreis ist Pflicht wie Bezeichnung und Beginn; die Wahl der Umsatzsteuer erklärt der Hinweis, nicht ihr Name (Review #3143)
  await expect(form.getByLabel("Bruttolistenpreis (€)")).toHaveAttribute("required", "");
  await expect(form.getByRole("checkbox", { name: "Umsatzsteuer auf die Privatnutzung", exact: true })).toHaveAccessibleDescription(
    /voll ziehst; teilst du sie nach der Nutzung auf, aus/,
  );
  // „In Haben ab“ nur als Monatserster; leer rechnet Haben ab „Leasing ab“
  const inHaben = form.getByLabel("In Haben ab");
  await inHaben.fill(`${jahr}-08-15`);
  await form.getByRole("button", { name: "Fahrzeug erfassen" }).click();
  await expect(inHaben).toBeFocused();
  await expect(inHaben).toHaveAccessibleDescription(/ist ein Monatserster/);
  await inHaben.fill("");
  await form.getByRole("button", { name: "Fahrzeug erfassen" }).click();
  await page.waitForURL(/\/anlagen\/fahrzeuge\/[0-9a-f-]{36}$/);
  const fahrzeug = new URL(page.url()).pathname;
  await expect(page.getByRole("region", { name: "Gebuchte Jahre" })).toContainText("Noch kein Jahr gebucht");

  // Im Anlagenverzeichnis: sechs Monate offen, der Dialog zum Buchen nennt das Fahrzeug
  await go(`/anlagen?jahr=${jahr}`);
  const zeile = karte.getByRole("link", { name: /Leasing E-Auto/ });
  await expect(zeile).toHaveAttribute("href", fahrzeug);
  await expect(zeile).toContainText("6 Monate");
  await expect(zeile).toContainText("1.200,00 €");
  await expect(zeile).toContainText("729,60 €");
  await expect(zeile).toContainText("Offen");
  await page.getByRole("button", { name: new RegExp(`^(AfA und Privatnutzung|Privatnutzung) ${jahr} buchen$`) }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(`Die Privatnutzung ${jahr} von „Leasing E-Auto“ wird je Monat gebucht und festgeschrieben`);
  await dialog.getByRole("button", { name: "Abbrechen" }).click();

  // BWA vor dem Buchen: die Privatnutzung im Juli, im Drilldown und unter „Warum?“ mit Link zum Fahrzeug
  await go(`/auswertungen/bwa?jahr=${jahr}&zeitraum=m7&vergleich=vorjahr&zeile=sonstigeErloese`);
  const details = page.getByRole("region", { name: /^Sonstige Erlöse · / });
  const anteil = page.getByRole("link", { name: "Fahrzeug Leasing E-Auto · noch nicht gebucht" });
  await expect(details.getByRole("row").filter({ has: anteil })).toContainText("200,00");
  await expect(details.locator(anteil)).toHaveAttribute("href", fahrzeug);
  const warum = details.getByRole("region", { name: "Warum?" });
  await expect(warum.getByRole("link", { name: "Leasing E-Auto", exact: true })).toHaveAttribute("href", fahrzeug);
  await ohneAxeVerstoesse(page, [fahrzeug, "/anlagen/fahrzeuge/neu"]);

  // Ungebucht lässt es sich löschen; danach steht es nicht mehr in der Liste
  await go(fahrzeug);
  await page.locator(".page-head").getByRole("button", { name: "Löschen", exact: true }).click();
  await bestaetigen(page, "Fahrzeug löschen");
  await expect(page).toHaveURL(/\/anlagen(?:\?.*)?$/);
  await go(`/anlagen?jahr=${jahr}`);
  await expect(karte.getByRole("link", { name: /Leasing E-Auto/ })).toHaveCount(0);
});

test("Anlage: Satz der Privatnutzung als Auswahl, je Satz mit Erklärung, Vorschlag markiert, per Tastatur gewählt (#3148)", async () => {
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  await form.getByLabel("Bezeichnung").fill("Elektroauto Satz");
  await pickOption(form.getByRole("combobox", { name: "Art", exact: true }), "Fahrzeug");
  await form.getByLabel("Anschaffungsdatum").fill("2025-03-01");
  await form.getByLabel("Anschaffungskosten netto (€)").fill("48.000,00");
  await form.getByLabel("Erster Tag in Haben").fill(`${YEAR}-01-01`);
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("40.000,00");
  await form.getByRole("checkbox", { name: /^Auch privat genutzt/ }).check();
  await form.getByLabel("Bruttolistenpreis (€)").fill("58.990,00");
  const antrieb = form.getByRole("combobox", { name: "Antrieb", exact: true });
  const satz = form.getByRole("combobox", { name: "Satz je Monat", exact: true });
  // Vorbelegt ist Elektro; erst ein anderer Antrieb zeigt, dass die Wahl ankommt: der Vorschlag folgt ihm
  await pickOption(antrieb, "Verbrenner");
  await expect(satz).toHaveText("1 % (Vorschlag)");
  await pickOption(antrieb, "Elektro");
  // Elektroauto, vor Juli 2025 angeschafft, unter der Preisgrenze von 70.000 €: 0,25 % ist der Vorschlag, auch geschlossen erkennbar
  await expect(satz).toHaveText("0,25 % (Vorschlag)");
  await satz.click();
  const saetze = await optionList(satz);
  await expect(saetze.getByRole("option")).toHaveCount(3);
  await expect(saetze.getByRole("option", { name: "1 %", exact: true })).toHaveAccessibleDescription(
    "Verbrenner, Hybride ohne Begünstigung und jedes Auto, das vor 2019 angeschafft wurde",
  );
  await expect(saetze.getByRole("option", { name: "0,5 %", exact: true })).toHaveAccessibleDescription(
    /^Ab 2019 angeschafft: begünstigter Plug-in-Hybrid oder Elektroauto über 70\.000\s€ Listenpreis$/,
  );
  await expect(saetze.getByRole("option", { name: "0,25 % (Vorschlag)", exact: true })).toHaveAccessibleDescription(
    /^Ab 2019 angeschafft: Elektroauto bis 70\.000\s€ Listenpreis$/,
  );
  expect(await axeVerstoesse(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(satz).toHaveAttribute("aria-expanded", "false");
  await pickOptionByKeyboard(satz, "0,5 %");
  await expect(satz).toHaveText("0,5 %");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await expect(form.getByRole("alert")).toHaveText("Für dieses Elektroauto gilt ein Satz von 0,25 % je Monat.");
  // Nur beim Hybrid kann Haben die Begünstigung ohne CO₂-Ausstoß und Reichweite nicht prüfen (#3183).
  await pickOption(antrieb, "Plug-in-Hybrid");
  await expect(satz).toHaveText("0,5 % (Vorschlag)");
  await pickOptionByKeyboard(satz, "1 %");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);
  // Gespeichert ist der gewählte Satz, nicht der Vorschlag
  const angaben = page.getByRole("region", { name: "Angaben" });
  await expect(angaben.getByRole("combobox", { name: "Satz je Monat", exact: true })).toHaveText("1 %");
  await expect(angaben.getByRole("combobox", { name: "Antrieb", exact: true })).toHaveText("Plug-in-Hybrid");
  await expect(angaben.getByRole("combobox", { name: "Art", exact: true })).toHaveText("Fahrzeug");
  // Die Anlage gehört nur diesem Test
  await page.locator(".page-head").getByRole("button", { name: "Löschen", exact: true }).click();
  await bestaetigen(page, "Anlage löschen");
  await expect(page).toHaveURL(/\/anlagen(?:\?.*)?$/);
});

test("BWA: Abschreibungen anteilig aus dem Anlagenverzeichnis, mit Hinweis und Link zur Anlage, ohne axe-Verstöße (#1635)", async () => {
  // Zum 01.01. übernommen, 1.200 € auf 24 Restmonate: 50 € im Monat, im Vorjahr noch nichts
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  await form.getByLabel("Bezeichnung").fill("Kamera BWA");
  await pickOption(form.getByRole("combobox", { name: "Art", exact: true }), "Sonstige Betriebs- und Geschäftsausstattung");
  await form.getByLabel("Anschaffungsdatum").fill(`${YEAR - 2}-01-10`);
  await form.getByLabel("Anschaffungskosten netto (€)").fill("2.400,00");
  await form.getByLabel("Nutzungsdauer in Jahren").fill("4");
  await form.getByLabel("Erster Tag in Haben").fill(`${YEAR}-01-01`);
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("1.200,00");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);
  const anlage = new URL(page.url()).pathname;

  const bwa = `/auswertungen/bwa?jahr=${YEAR}&zeitraum=m3&vergleich=vorjahr&zeile=abschreibungen`;
  await go(bwa);
  const hinweis = page.getByRole("note").filter({ hasText: "Abschreibungen anteilig aus dem Anlagenverzeichnis; gebucht wird zum Jahresende." });
  await expect(hinweis).toBeVisible();
  await expect(hinweis.getByRole("link", { name: "Anlagenverzeichnis" })).toHaveAttribute("href", "/anlagen");
  // Drilldown: der Monatsanteil führt zur Anlage
  const details = page.getByRole("region", { name: /^Abschreibungen · / });
  const anteil = page.getByRole("link", { name: "Anlage Kamera BWA · anteilig" });
  await expect(details.getByRole("row").filter({ has: anteil })).toContainText("50,00");
  await expect(details.locator(anteil)).toHaveAttribute("href", anlage);
  // „Warum?“: je Anlage, im Vorjahr ohne Anteil
  const warum = details.getByRole("region", { name: "Warum?" });
  await expect(warum.getByRole("columnheader", { name: "Kontakt oder Anlage" })).toBeVisible();
  const zeile = warum.getByRole("row").filter({ has: page.getByRole("link", { name: "Kamera BWA", exact: true }) });
  await expect(zeile.getByRole("link")).toHaveAttribute("href", anlage);
  await expect(zeile).toContainText("neu");

  // Ohne Vergleich nur der Hinweis; Desktop und Handy, alle Themes
  const vorher = page.viewportSize();
  await ohneAxeVerstoesse(page, [bwa, `/auswertungen/bwa?jahr=${YEAR}&zeitraum=m3`]);
  await kontrasteInThemes(page, [bwa]);
  if (vorher) await page.setViewportSize(vorher);

  // Die Anlage gehört nur diesem Test
  await go(anlage);
  await page.locator(".page-head").getByRole("button", { name: "Löschen", exact: true }).click();
  await bestaetigen(page, "Anlage löschen");
  await expect(page).toHaveURL(/\/anlagen(?:\?.*)?$/);
});

test("Gebuchte Privatnutzung: Liste mit den festen Eingaben und den Beträgen je Monat statt gesperrter Felder, auch beim Fahrrad, Speichern ändert sie nicht (#3161, #530)", async () => {
  await go("/anlagen/neu");
  const form = page.getByRole("region", { name: "Angaben" });
  await form.getByLabel("Bezeichnung").fill("Firmenwagen Elektro");
  await expect(form.getByRole("combobox", { name: "Art", exact: true })).toHaveText("Fahrzeug");
  await form.getByLabel("Anschaffungsdatum").fill("2024-03-15");
  await form.getByLabel("Anschaffungskosten netto (€)").fill("40.000,00");
  await form.getByLabel("Erster Tag in Haben").fill("2025-01-01");
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("34.444,44");
  const neu = form.getByRole("region", { name: "Privatnutzung" });
  await neu.getByRole("checkbox", { name: /^Auch privat genutzt/ }).check();
  await neu.getByLabel("Bruttolistenpreis (€)").fill("58.800,00");
  await pickOption(neu.getByRole("combobox", { name: "Antrieb", exact: true }), "Elektro");
  await expect(neu.getByRole("combobox", { name: "Satz je Monat", exact: true })).toHaveText("0,25 % (Vorschlag)");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);
  const anlage = new URL(page.url()).pathname;
  // Ein Lastenrad über 10.000 €: Der breiteste Betrag neben dem längsten Namen der Liste
  await go("/anlagen/neu");
  await form.getByLabel("Bezeichnung").fill("Lastenrad");
  await pickOption(form.getByRole("combobox", { name: "Art", exact: true }), "Sonstige Transportmittel (z. B. Anhänger, Lastenrad, Boot)");
  await form.getByRole("checkbox", { name: "Fahrrad oder E-Bike, auch privat genutzt" }).check();
  await form.getByLabel("Unverbindliche Preisempfehlung (€)").fill("12.345,00");
  await form.getByLabel("Anschaffungsdatum").fill("2024-05-15");
  await form.getByLabel("Anschaffungskosten netto (€)").fill("10.000,00");
  await form.getByLabel("Nutzungsdauer in Jahren").fill("7");
  await form.getByLabel("Erster Tag in Haben").fill("2025-01-01");
  await form.getByLabel("Restbuchwert zum Vortag (€)").fill("9.047,62");
  await form.getByRole("button", { name: "Anlage übernehmen" }).click();
  await page.waitForURL(/\/anlagen\/[0-9a-f-]{36}$/);
  const rad = new URL(page.url()).pathname;

  await go("/anlagen?jahr=2025");
  await page.getByRole("button", { name: "AfA 2025 buchen" }).click();
  await bestaetigen(page, "AfA buchen");
  await expect(page.getByRole("status").filter({ hasText: "AfA 2025 für 2 Anlagen gebucht." })).toBeVisible();

  await go(anlage);
  const angaben = page.getByRole("region", { name: "Angaben" });
  const privat = angaben.getByRole("region", { name: "Privatnutzung" });
  await expect(privat.locator("dt")).toHaveText([
    "Bruttolistenpreis",
    "Antrieb",
    "Satz je Monat",
    "Entnahme je Monat",
    "Bemessung je Monat",
    "Umsatzsteuer je Monat",
  ]);
  await expect(privat.locator("dd")).toHaveText(["58.800,00 €", "Elektro", "0,25 %", "147,00 €", "470,40 €", "89,38 €"]);
  await expect(privat.locator("p")).toHaveText(
    "Lässt sich nicht mehr ändern, weil für die Anlage schon gebucht ist; gerechnet nach der Listenpreismethode (ohne Fahrtenbuch).",
  );
  await expect(privat.locator("input, select, textarea, button")).toHaveCount(0);
  await ohneUeberlaufBei320(privat);

  // Beim Fahrrad keine Entnahme; 12.300 € × 0,8 % = 98,40 € netto, darauf 19 %
  await go(rad);
  await expect(privat.locator("dt")).toHaveText([
    "Unverbindliche Preisempfehlung",
    "Abschlag für Kosten ohne Vorsteuer",
    "Entnahme je Monat",
    "Bemessung je Monat",
    "Umsatzsteuer je Monat",
  ]);
  await expect(privat.locator("dd")).toHaveText(["12.345,00 €", "20 %", "keine", "98,40 €", "18,70 €"]);
  await expect(privat.locator("p")).toHaveText("Lässt sich nicht mehr ändern, weil für die Anlage schon gebucht ist; gerechnet nach der 1-%-Regelung.");
  await expect(privat.locator("input, select, textarea, button")).toHaveCount(0);
  await ohneUeberlaufBei320(privat);
  await ohneAxeVerstoesse(page, [anlage, rad]);
  await kontrasteInThemes(page, [anlage, rad]);

  // Bezeichnung und Notiz bleiben änderbar; das Formular schickt die gebuchte Privatnutzung unverändert mit
  await go(anlage);
  await angaben.getByLabel("Bezeichnung").fill("Firmenwagen Elektro (R-AB 123)");
  await angaben.getByRole("textbox", { name: "Notiz" }).fill("Winterreifen gewechselt");
  await angaben.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Firmenwagen Elektro (R-AB 123)", level: 1 })).toBeVisible();
  await expect(privat.locator("dd")).toHaveText(["58.800,00 €", "Elektro", "0,25 %", "147,00 €", "470,40 €", "89,38 €"]);
});

/**
 * Bei 320 px bleibt jeder Wert einer Liste in seiner Spalte (`.amount` bricht nicht um) und die Liste in ihrem Abschnitt:
 * Wird die Spalte der Werte nie schmaler als ihr breitester Betrag, ragte sonst die ganze Liste heraus
 */
async function ohneUeberlaufBei320(liste: Locator) {
  const vorher = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 720 });
  expect(
    await liste
      .locator("dd")
      .evaluateAll((dds) => dds.filter((dd) => dd.scrollWidth > dd.clientWidth + 1).map((dd) => `${dd.textContent}: ${dd.scrollWidth} > ${dd.clientWidth}`)),
    "Werte, die bei 320 px aus ihrer Spalte ragen",
  ).toEqual([]);
  expect(await liste.locator("dl").evaluate((dl) => dl.scrollWidth - dl.clientWidth), "Liste ragt bei 320 px aus ihrem Abschnitt").toBeLessThanOrEqual(1);
  if (vorher) await page.setViewportSize(vorher);
}

test("Seiten mit den Daten dieses Abschnitts ohne axe-Verstöße", async () => {
  await ohneAxeVerstoesse(page, ["/anlagen"]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});
