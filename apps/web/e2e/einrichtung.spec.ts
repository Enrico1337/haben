import { createHash } from "node:crypto";
import { expect, type Locator, type Page, type Route, test } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { testClient } from "../src/server/test-db-client.ts";
import { USER } from "./daten.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import { durchlaufSeite, SETUP_CODE } from "./einrichtung.ts";
import { abgearbeitet, gehe } from "./warten.ts";

/**
 * Eigener Durchlauf zu #266: Fragen zur Einrichtung nach dem ersten Konto, ausgeblendete Bereiche in Navigation und
 * Einstellungen, direkte Links und erneutes Durchgehen mit Rückfrage. Braucht eine leere Datenbank, weil die Fragen
 * nur bei der Ersteinrichtung von selbst kommen.
 */
test.describe.configure({ mode: "serial" });
let page: Page;
let pageErrors: string[] = [];

const menue = () => page.locator("#hauptmenue .nav-variante-voll");
const frage = (name: string | RegExp) => page.getByRole("group", { name });
const antworten = (gruppe: Locator, antwort: string | RegExp) => gruppe.getByRole("radio", { name: antwort }).check();

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
  await page.setViewportSize({ width: 1440, height: 1000 });
});

test.afterAll(() => {
  expect(pageErrors).toEqual([]);
});

test("Ersteinrichtung leer abgeschickt: Fehler an jedem Feld statt der Blase des Browsers, Fokus auf dem ersten (#2105)", async () => {
  await gehe(page, "/");
  // Die Grenze steht vorher als Hinweis am Passwort, nicht im Feldnamen
  await expect(page.getByLabel("Passwort", { exact: true })).toHaveAccessibleDescription("Mindestens 12 Zeichen");
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page.getByLabel("Einrichtungscode")).toBeFocused();
  // Vorgelesen wird der Fehler vor dem Hinweis, wie er zu sehen ist (#3147)
  for (const [feld, fehler] of [
    ["Einrichtungscode", /^Gib den Einrichtungscode ein\. Den Code hat, wer Haben installiert hat\./],
    ["Name", /^Gib deinen Namen ein\.$/],
    ["E-Mail", /^Gib deine E-Mail-Adresse ein\.$/],
    ["Passwort", /^Gib ein Passwort ein\. Mindestens 12 Zeichen$/],
  ] as const) {
    await expect(page.getByLabel(feld, { exact: true }), feld).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel(feld, { exact: true }), feld).toHaveAccessibleDescription(fehler);
  }
  // Ein zu kurzes Passwort und eine Adresse ohne @ meldet die Seite selbst; was stimmt, verliert den Fehler
  await page.getByLabel("Einrichtungscode").fill("irgendein-code");
  await page.getByLabel("Name").fill(USER.name);
  await page.getByLabel("E-Mail").fill("max.mustermann");
  await page.getByLabel("Passwort").fill("zu-kurz");
  await expect(page.getByLabel("Name")).not.toHaveAttribute("aria-invalid");
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page.getByLabel("E-Mail")).toBeFocused();
  await expect(page.getByLabel("E-Mail")).toHaveAccessibleDescription(/gültige E-Mail-Adresse/);
  await expect(page.getByLabel("Passwort")).toHaveAccessibleDescription(/^Das Passwort braucht mindestens 12 Zeichen\. Mindestens 12 Zeichen$/);
  await expect(page).toHaveURL(/\/setup$/);
});

test("Ersteinrichtung fragt Rechtsform und Bereiche, „weiß ich nicht“ erinnert auf der Übersicht", async () => {
  await gehe(page, "/");
  // Der Hinweis am Code sagt, wer ihn hat, und führt zur Anleitung
  await expect(page.getByText("Den Code hat, wer Haben installiert hat. Er steht beim Start im Log des Servers.")).toBeVisible();
  await expect(page.getByRole("link", { name: "So findest du ihn" })).toHaveAttribute("href", /\/einrichtung\.html#konto-anlegen$/);
  await expect(page.getByText("Nach dem Anlegen richtest du einen Passkey ein: Anmelden mit Fingerabdruck, Gesicht oder PIN deines Geräts.")).toBeVisible();
  await page.getByLabel("Einrichtungscode").fill(SETUP_CODE);
  await page.getByLabel("Name").fill(USER.name);
  await page.getByLabel("E-Mail").fill(USER.email);
  await page.getByLabel(/Passwort/).fill(USER.password);
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  await expect(page.getByText(/Mit einem Passkey meldest du dich künftig mit Fingerabdruck, Gesicht oder PIN deines Geräts an/)).toBeVisible();
  await page.getByRole("link", { name: "Später" }).click();
  await page.waitForURL("**/einrichtung");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Haben einrichten");
  await expect(page.getByText(/bei „Weiß ich nicht“ bleibt die bisherige Angabe, die Übersicht fragt später nach\.$/)).toBeVisible();

  await expect(page.getByText("Schritt 1 von 3")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Dein Unternehmen" })).toBeVisible();
  await antworten(frage("Wie bist du selbständig?"), "Mit Gewerbeanmeldung");
  // Kleinunternehmer bleibt bei „Weiß ich nicht“; Versteuerung und Voranmeldung fragt Haben dann trotzdem
  await expect(frage("Bist du Kleinunternehmer?").getByRole("radio", { name: "Weiß ich nicht" })).toBeChecked();
  await antworten(frage("Wie oft gibst du die Voranmeldung ab?"), "Vierteljährlich");
  await antworten(frage("Arbeitest du mit einer Steuerberatung?"), "Ja");
  await page.getByLabel("Kontenrahmen der Steuerberatung").selectOption("SKR04");
  // Neu oder Umzug steht am Ende von „Dein Unternehmen“; der Hinweis zum Kontostand gilt mit EÜR
  await antworten(frage(/neu an/), /wechsle/);
  await expect(page.getByRole("link", { name: "Einstellungen › Import" })).toBeVisible();
  await expect(page.getByText(/Einen Kontostand zum Start buchst du mit EÜR nicht/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Start in Haben" })).toHaveCount(0);
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(page.getByText("Schritt 2 von 3")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Verkauf" })).toBeFocused();
  await antworten(frage("Schreibst du Angebote?"), "Ja");
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(page.getByText("Schritt 3 von 3")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ausgaben, Geld und Personal" })).toBeFocused();

  // Zwei Themen in einem Schritt stehen in Abschnitten; Pauschalen fragt Haben nur im Einzelunternehmen, hier mit Gewerbe
  for (const abschnitt of ["Ausgaben und Geld", "Personal"]) {
    await expect(page.getByRole("form", { name: "Ausgaben, Geld und Personal" }).getByRole("region", { name: abschnitt })).toBeVisible();
  }
  await expect(frage(/Pauschalen/)).toBeVisible();
  await antworten(frage("Hast du Angestellte oder Minijobber?"), "Nein");
  await antworten(frage("Nimmst du Bargeld ein?"), "Nein");
  await antworten(frage("Hast du feste Ausgaben wie Miete, Versicherung oder Abos?"), "Nein");
  // Zurück behält die Antworten des Schritts
  await page.getByRole("button", { name: "Zurück" }).click();
  await expect(frage("Schreibst du Angebote?").getByRole("radio", { name: "Ja" })).toBeChecked();
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(frage("Nimmst du Bargeld ein?").getByRole("radio", { name: "Nein" })).toBeChecked();
  await page.getByRole("button", { name: "Fertig" }).click();
  await page.waitForURL((url) => url.pathname === "/");

  // Personal, Kasse und Dauerbelege fehlen in Navigation und Schnellsuche, alles andere ist da
  for (const fehlt of ["Lohn", "SV-Meldeportal", "Kasse", "Dauerbelege"]) await expect(menue().getByRole("link", { name: fehlt, exact: true })).toHaveCount(0);
  for (const da of [
    "Angebote",
    "Rechnungen",
    "Lastschriften",
    "Belege",
    "Überweisungen",
    "Pauschalen",
    "Anlagen",
    "Bank",
    "Darlehen",
    "Umsatzsteuer",
    "Jahreserklärung",
  ]) {
    await expect(menue().getByRole("link", { name: da, exact: true })).toBeVisible();
  }
  await expect(page.getByText("Kleinunternehmer klären")).toBeVisible();
  await expect(page.getByText("Rechtsform festlegen")).toHaveCount(0);
  await expect(page.getByText("Haben einrichten")).toHaveCount(0);

  // Die Antworten stehen in den Firmendaten
  await gehe(page, "/einstellungen?bereich=firma");
  const firma = page.getByRole("form", { name: "Firmendaten" });
  await expect(firma.getByLabel("Einkunftsart", { exact: true })).toHaveValue("gewerbe");
  await expect(firma.getByLabel("Kontenrahmen")).toHaveValue("SKR04");
  await expect(firma.getByLabel("Kleinunternehmer nach § 19 UStG")).not.toBeChecked();
});

test("Ausgeblendete Bereiche bleiben über direkte Links erreichbar", async () => {
  for (const [pfad, titel] of [
    ["/kasse", /Kassenbuch/],
    ["/lohn", /Lohn/],
  ] as const) {
    const antwort = await page.goto(pfad);
    expect(antwort?.status()).toBeLessThan(400);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(titel);
  }
});

test("Einstellungen › Bereiche schaltet sofort wieder ein, je Menüpunkt oder je Gruppe", async () => {
  await gehe(page, "/einstellungen?bereich=bereiche");
  const karte = page.getByRole("region", { name: "Bereiche im Menü" });
  // Dieselben Gruppen wie in der Navigation; feste Menüpunkte stehen gesperrt da
  for (const gruppe of ["Verkauf", "Ausgaben", "Geld", "Personal", "Steuern", "Buchhaltung"])
    await expect(karte.getByRole("group", { name: gruppe })).toBeVisible();
  const rechnungen = karte.getByRole("group", { name: "Verkauf" }).getByRole("checkbox", { name: "Rechnungen", exact: true });
  await expect(rechnungen).toBeChecked();
  await expect(rechnungen).toBeDisabled();
  await expect(rechnungen).toHaveAccessibleDescription("Immer im Menü");

  const kasse = karte.getByRole("checkbox", { name: "Kasse", exact: true });
  await expect(kasse).not.toBeChecked();
  await kasse.check();
  await expect(page.getByText("Kasse steht wieder im Menü.")).toBeVisible();
  await expect(menue().getByRole("link", { name: "Kasse", exact: true })).toBeVisible();

  // Personal ist mit „Nein“ ganz ausgeblendet; der Schalter der Gruppe holt alles zurück
  const personal = karte.getByRole("checkbox", { name: "Personal", exact: true });
  await expect(personal).not.toBeChecked();
  await personal.check();
  await expect(page.getByText("Personal steht wieder ganz im Menü.")).toBeVisible();
  await expect(menue().getByRole("link", { name: "Lohn", exact: true })).toBeVisible();
  await expect(karte.getByRole("checkbox", { name: "Lohn", exact: true })).toBeChecked();
});

test("Auftragsbestätigungen lassen sich ohne die Angebote ausblenden", async () => {
  await gehe(page, "/einstellungen?bereich=bereiche");
  const karte = page.getByRole("region", { name: "Bereiche im Menü" });
  const verkauf = karte.getByRole("checkbox", { name: "Verkauf", exact: true });
  const auftragsbestaetigungen = karte.getByRole("checkbox", { name: "Auftragsbestätigungen", exact: true });
  await expect(auftragsbestaetigungen).toHaveAccessibleDescription("Blendet auch die Knöpfe am Angebot aus");
  await auftragsbestaetigungen.uncheck();
  await expect(page.getByText("Auftragsbestätigungen ist ausgeblendet.")).toBeVisible();
  // Nur ein Teil der Gruppe ist ausgeblendet: Der Schalter der Gruppe steht halb
  expect(await verkauf.evaluate((el: HTMLInputElement) => el.indeterminate)).toBe(true);
  await expect(menue().getByRole("link", { name: "Auftragsbestätigungen", exact: true })).toHaveCount(0);
  await expect(menue().getByRole("link", { name: "Angebote", exact: true })).toBeVisible();

  // Die Fragen lassen die Auswahl stehen: Angebote bleibt offen, solange nur ein Teil ausgeblendet ist
  await page.getByRole("link", { name: "Fragen erneut durchgehen" }).click();
  await page.waitForURL("**/einrichtung");
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(frage("Schreibst du Angebote?").getByRole("radio", { name: "Weiß ich noch nicht" })).toBeChecked();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("button", { name: "Fertig" }).click();
  await expect(page).toHaveURL(/\/einstellungen\?bereich=bereiche$/);
  await expect(menue().getByRole("link", { name: "Auftragsbestätigungen", exact: true })).toHaveCount(0);

  await auftragsbestaetigungen.check();
  await expect(menue().getByRole("link", { name: "Auftragsbestätigungen", exact: true })).toBeVisible();
  expect(await verkauf.evaluate((el: HTMLInputElement) => el.indeterminate)).toBe(false);
  await expect(verkauf).toBeChecked();
});

test("Einstellungen › Bereiche schaltet die Archivsuche der Schnellsuche (#2116)", async () => {
  await gehe(page, "/einstellungen?bereich=bereiche");
  const archiv = page.getByRole("checkbox", { name: "Archiv durchsuchen" });
  await expect(archiv).toBeChecked();
  await archiv.uncheck();
  await expect(page.getByText("Archivsuche ausgeschaltet.")).toBeVisible();
  await archiv.check();
  await expect(page.getByText("Archivsuche eingeschaltet.")).toBeVisible();
});

test("Die fünf neuen Bereiche sind sichtbar und lassen sich ein- und ausblenden", async () => {
  await gehe(page, "/einstellungen?bereich=bereiche");
  // Rechnungen schreiben und Mahnwesen stehen in der Karte „Funktionen“, die übrigen bei den Menüpunkten
  const karte = page.getByRole("main");
  const seiten = [
    ["Artikel", "/artikel"],
    ["Zeiteinträge", "/leistungen"],
    ["Textbausteine", "/textbausteine"],
  ] as const;
  const bereiche = ["Rechnungen schreiben", "Mahnwesen", ...seiten.map(([name]) => name)];
  for (const name of bereiche) {
    const schalter = karte.getByRole("checkbox", { name, exact: true });
    await expect(schalter).toBeChecked();
    await schalter.uncheck();
    await expect(page.getByText(`${name} ist ausgeblendet.`)).toBeVisible();
  }

  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Befehlspalette" });
  await expect(palette).toBeVisible();
  for (const [name] of seiten) {
    await expect(menue().getByRole("link", { name, exact: true })).toHaveCount(0);
    await palette.getByRole("combobox").fill(name);
    await expect(palette.getByRole("option", { name: new RegExp(name) })).toHaveCount(0);
  }
  await page.keyboard.press("Escape");
  for (const [name, pfad] of seiten) {
    await gehe(page, pfad);
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  }
  await gehe(page, "/leistungen");
  await expect(page.getByRole("button", { name: "Abrechnen", exact: true })).toHaveCount(0);

  await gehe(page, "/rechnungen");
  const reiter = page.getByRole("navigation", { name: "Bereiche der Rechnungen" });
  await expect(reiter.getByRole("link", { name: "Wiederkehrend" })).toBeVisible();
  await expect(reiter.getByRole("link", { name: "Mahnwesen" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Neue Rechnung" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ausgangsrechnung hochladen" })).toBeVisible();

  await gehe(page, "/rechnungen/mahnwesen");
  await expect(page.getByRole("heading", { name: "Mahnwesen", level: 1 })).toBeVisible();

  await gehe(page, "/einstellungen?bereich=bereiche");
  for (const name of bereiche) {
    const schalter = karte.getByRole("checkbox", { name, exact: true });
    await expect(schalter).not.toBeChecked();
    await schalter.check();
  }
  // Gespeichert wird nacheinander; die Meldung des letzten Klicks kommt erst, wenn alles gespeichert ist
  await expect(page.getByText("Textbausteine steht wieder im Menü.")).toBeVisible();
  await gehe(page, "/rechnungen");
  await expect(page.getByRole("link", { name: "Neue Rechnung" })).toHaveCount(2);
  await expect(reiter.getByRole("link", { name: "Mahnwesen" })).toBeVisible();
});

/*
 * Schnell hintereinander gesetzte Haken (#2964): Die Tests halten „Bereiche speichern“ an, damit der Stand nach einem
 * Speichern erst ankommt, wenn der nächste Haken schon gesetzt ist.
 */
const funktion = (name: string) => page.getByRole("region", { name: "Funktionen" }).getByRole("checkbox", { name, exact: true });
const serverFunktion = (url: URL) => url.pathname.startsWith("/_serverFn/");
const halbeSekunde = () => new Promise((weiter) => setTimeout(weiter, 500));

/** Fängt „Bereiche speichern“ ab; `weiter` entscheidet je Anfrage (ab 1 gezählt), wann und wie sie weitergeht. Liefert die Rümpfe. */
async function speichernAnhalten(weiter: (nummer: number, route: Route) => Promise<void>): Promise<string[]> {
  const gespeichert: string[] = [];
  await page.route(serverFunktion, async (route) => {
    const anfrage = route.request().postData() ?? "";
    if (route.request().method() !== "POST" || !anfrage.includes("ausgeblendet")) return route.fallback();
    gespeichert.push(anfrage);
    await weiter(gespeichert.length, route);
  });
  return gespeichert;
}

/** Merkt sich ab jetzt bei jedem Bild, ob einer der Haken wieder gesetzt ist, auch nur für ein Bild */
async function ruecksprungMerken(haken: Locator): Promise<void> {
  await haken.evaluateAll((elemente: HTMLInputElement[]) => {
    const fenster = window as unknown as { zurueckgesprungen?: boolean };
    fenster.zurueckgesprungen = false;
    const nachsehen = () => {
      if (!elemente.every((element) => element.isConnected)) return;
      if (elemente.some((element) => element.checked)) fenster.zurueckgesprungen = true;
      requestAnimationFrame(nachsehen);
    };
    requestAnimationFrame(nachsehen);
  });
}
const zurueckgesprungen = () => page.evaluate(() => (window as unknown as { zurueckgesprungen?: boolean }).zurueckgesprungen);

/** Blendet ohne Verzögerung wieder ein und prüft nach dem Neuladen, dass es gespeichert ist; die folgenden Tests brauchen alles sichtbar */
async function wiederEinblenden(haken: Locator[], letzteMeldung: string): Promise<void> {
  for (const schalter of haken) await schalter.check();
  await expect(page.getByText(letzteMeldung)).toBeVisible();
  await gehe(page, "/einstellungen?bereich=bereiche");
  for (const schalter of haken) await expect(schalter).toBeChecked();
}

test("Schnell gesetzte Haken bleiben stehen und sind alle gespeichert, auch wenn der Stand nach dem ersten Speichern später kommt (#2964)", async () => {
  await gehe(page, "/einstellungen?bereich=bereiche");
  const mahnwesen = funktion("Mahnwesen");
  const schreiben = funktion("Rechnungen schreiben");
  const artikel = page.getByRole("region", { name: "Bereiche im Menü" }).getByRole("checkbox", { name: "Artikel", exact: true });
  for (const haken of [mahnwesen, schreiben, artikel]) await expect(haken).toBeChecked();

  // Das erste Speichern geht erst nach dem zweiten Klick hinaus, jedes weitere eine halbe Sekunde später: Der neu geladene
  // Stand mit nur dem ersten Bereich kommt so sicher an, während der zweite Haken noch auf sein Speichern wartet
  const freigabe = Promise.withResolvers<void>();
  const gespeichert = await speichernAnhalten(async (nummer, route) => {
    await (nummer === 1 ? freigabe.promise : halbeSekunde());
    await route.fallback();
  });
  await mahnwesen.uncheck();
  await schreiben.uncheck();
  await ruecksprungMerken(mahnwesen.or(schreiben));
  freigabe.resolve();
  // Der dritte Klick kommt, während das zweite Speichern wartet; ginge er vom Stand nach dem ersten aus, fehlte „Rechnungen schreiben“
  await expect.poll(() => gespeichert.length).toBe(2);
  await abgearbeitet(page);
  await artikel.uncheck();
  await expect(page.getByText("Artikel ist ausgeblendet.")).toBeVisible();
  expect(gespeichert).toHaveLength(3);
  const sprang = await zurueckgesprungen();
  await page.unroute(serverFunktion);

  // Erst der gespeicherte Stand, dann der Rücksprung: So zeigt ein Fehlschlag zuerst, ob ein Klick verloren ging
  await gehe(page, "/einstellungen?bereich=bereiche");
  for (const haken of [mahnwesen, schreiben, artikel]) await expect(haken).not.toBeChecked();
  expect(sprang).toBe(false);
  await wiederEinblenden([mahnwesen, schreiben, artikel], "Artikel steht wieder im Menü.");
});

test("Scheitert das zweite von zwei schnellen Speichern, gilt wieder der nach dem ersten geladene Stand (#2964)", async () => {
  await gehe(page, "/einstellungen?bereich=bereiche");
  const mahnwesen = funktion("Mahnwesen");
  const schreiben = funktion("Rechnungen schreiben");
  await expect(mahnwesen).toBeChecked();
  await expect(schreiben).toBeChecked();

  // Das erste Speichern geht erst nach dem zweiten Klick hinaus und klappt, das zweite bricht ab
  const freigabe = Promise.withResolvers<void>();
  const gespeichert = await speichernAnhalten(async (nummer, route) => {
    if (nummer > 1) return route.abort();
    await freigabe.promise;
    await route.fallback();
  });
  await mahnwesen.uncheck();
  await schreiben.uncheck();
  freigabe.resolve();
  await expect(page.getByRole("region", { name: "Funktionen" }).getByRole("alert")).toBeVisible();
  expect(gespeichert).toHaveLength(2);
  // Mahnwesen ist gespeichert und bleibt aus, nur der Haken mit dem gescheiterten Speichern springt zurück
  await expect(mahnwesen).not.toBeChecked();
  await expect(schreiben).toBeChecked();
  await page.unroute(serverFunktion);

  await gehe(page, "/einstellungen?bereich=bereiche");
  await expect(mahnwesen).not.toBeChecked();
  await expect(schreiben).toBeChecked();
  await wiederEinblenden([mahnwesen], "Mahnwesen ist wieder sichtbar.");
});

test("Scheitert das erste von zwei schnellen Speichern, springt kein Haken zurück und das zweite speichert beide (#2964)", async () => {
  await gehe(page, "/einstellungen?bereich=bereiche");
  const mahnwesen = funktion("Mahnwesen");
  const schreiben = funktion("Rechnungen schreiben");
  await expect(mahnwesen).toBeChecked();
  await expect(schreiben).toBeChecked();

  // Das erste Speichern bricht erst nach dem zweiten Klick ab, das zweite geht eine halbe Sekunde später durch
  const freigabe = Promise.withResolvers<void>();
  const gespeichert = await speichernAnhalten(async (nummer, route) => {
    if (nummer > 1) {
      await halbeSekunde();
      return route.fallback();
    }
    await freigabe.promise;
    await route.abort();
  });
  await mahnwesen.uncheck();
  await schreiben.uncheck();
  await ruecksprungMerken(mahnwesen.or(schreiben));
  freigabe.resolve();
  await expect(page.getByText("Rechnungen schreiben ist ausgeblendet.")).toBeVisible();
  expect(gespeichert).toHaveLength(2);
  expect(await zurueckgesprungen()).toBe(false);
  await page.unroute(serverFunktion);

  // Das zweite Speichern hat den ganzen Stand gespeichert, also auch Mahnwesen
  await gehe(page, "/einstellungen?bereich=bereiche");
  await expect(mahnwesen).not.toBeChecked();
  await expect(schreiben).not.toBeChecked();
  await wiederEinblenden([mahnwesen, schreiben], "Rechnungen schreiben ist wieder sichtbar.");
});

test("Lädt die Archivsuche daneben die Seite neu, während ein Haken auf sein Speichern wartet, bleibt er stehen (#2964)", async () => {
  await gehe(page, "/einstellungen?bereich=bereiche");
  const mahnwesen = funktion("Mahnwesen");
  const archiv = page.getByRole("checkbox", { name: "Archiv durchsuchen" });
  await expect(mahnwesen).toBeChecked();
  await expect(archiv).toBeChecked();

  // Das Speichern der Bereiche wartet, bis die Archivsuche gespeichert und die Seite mit dem alten Stand neu geladen ist
  const freigabe = Promise.withResolvers<void>();
  const gespeichert = await speichernAnhalten(async (_nummer, route) => {
    await freigabe.promise;
    await route.fallback();
  });
  await mahnwesen.uncheck();
  await ruecksprungMerken(mahnwesen);
  await archiv.uncheck();
  await expect(page.getByText("Archivsuche ausgeschaltet.")).toBeVisible();
  await abgearbeitet(page);
  freigabe.resolve();
  await expect(page.getByText("Mahnwesen ist ausgeblendet.")).toBeVisible();
  expect(gespeichert).toHaveLength(1);
  expect(await zurueckgesprungen()).toBe(false);
  await page.unroute(serverFunktion);

  await gehe(page, "/einstellungen?bereich=bereiche");
  await expect(mahnwesen).not.toBeChecked();
  await archiv.check();
  await expect(page.getByText("Archivsuche eingeschaltet.")).toBeVisible();
  await wiederEinblenden([mahnwesen], "Mahnwesen ist wieder sichtbar.");
  await expect(archiv).toBeChecked();
});

test("Fragen erneut durchgehen: vorausgefüllt, geänderte Rechtsform erst nach Rückfrage", async () => {
  await gehe(page, "/einstellungen?bereich=bereiche");
  await page.getByRole("link", { name: "Fragen erneut durchgehen" }).click();
  await page.waitForURL("**/einrichtung");
  await expect(frage("Wie bist du selbständig?").getByRole("radio", { name: "Mit Gewerbeanmeldung" })).toBeChecked();
  await expect(frage("Wie oft gibst du die Voranmeldung ab?").getByRole("radio", { name: "Vierteljährlich" })).toBeChecked();

  await antworten(frage("Wie bist du selbständig?"), "GmbH");
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(frage("Nimmst du Bargeld ein?").getByRole("radio", { name: "Ja" })).toBeChecked();
  // Eine GmbH hat keine Pauschalen, die Frage fehlt
  await expect(frage(/Pauschalen/)).toHaveCount(0);
  await page.getByRole("button", { name: "Fertig" }).click();
  const dialog = page.getByRole("dialog", { name: "Angaben zur Firma ändern?" });
  await expect(dialog).toContainText("Rechtsform");
  await expect(dialog).toContainText("GmbH (bisher Einzelunternehmen)");
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toHaveCount(0);

  // Abgebrochen: nichts geändert
  await gehe(page, "/einstellungen?bereich=firma");
  await expect(page.getByRole("form", { name: "Firmendaten" }).getByLabel("Rechtsform")).toHaveValue("einzelunternehmen");
});

test("„Weiß ich noch nicht“ nach „Ja“ oder „Nein“ speichert und lässt den Bereich im Menü (#1362)", async () => {
  await gehe(page, "/einstellungen?bereich=bereiche");
  await page.getByRole("link", { name: "Fragen erneut durchgehen" }).click();
  await page.waitForURL("**/einrichtung");
  await page.getByRole("button", { name: "Weiter" }).click();

  // Vorausgefüllt mit „Ja“; „Weiß ich noch nicht“ danach nimmt die Antwort zurück, statt sie leer mitzuschicken
  await expect(frage("Schreibst du Angebote?").getByRole("radio", { name: "Ja" })).toBeChecked();
  await antworten(frage("Schreibst du Angebote?"), "Weiß ich noch nicht");
  await antworten(frage("Ziehst du Geld per Lastschrift ein?"), "Nein");
  await page.getByRole("button", { name: "Weiter" }).click();
  await antworten(frage("Nimmst du Bargeld ein?"), "Nein");
  await antworten(frage("Nimmst du Bargeld ein?"), "Weiß ich noch nicht");
  await page.getByRole("button", { name: "Fertig" }).click();
  // Vor dem Fix: „Invalid input: expected boolean, received undefined“, die Seite bleibt stehen
  await expect(page).toHaveURL(/\/einstellungen\?bereich=bereiche$/);

  // Nur „Nein“ blendet aus; die beiden offenen Bereiche bleiben
  await expect(menue().getByRole("link", { name: "Lastschriften", exact: true })).toHaveCount(0);
  for (const da of ["Angebote", "Kasse"]) await expect(menue().getByRole("link", { name: da, exact: true })).toBeVisible();
  const karte = page.getByRole("region", { name: "Bereiche im Menü" });
  await expect(karte.getByRole("checkbox", { name: "Kasse", exact: true })).toBeChecked();
  await expect(karte.getByRole("checkbox", { name: "Lastschriften", exact: true })).not.toBeChecked();
  await karte.getByRole("checkbox", { name: "Lastschriften", exact: true }).check();
  await expect(menue().getByRole("link", { name: "Lastschriften", exact: true })).toBeVisible();
});

test("Meldungen gibt die Steuerberatung ab: Übersicht ohne ELSTER-Hinweise, dieselbe Auswahl in der Einrichtung (#3248)", async () => {
  const eric = page.getByText(/^Senden ist noch nicht eingerichtet/);
  const zeile = page.getByText(/^ELSTER-Zertifikat: /);
  await gehe(page, "/");
  await expect(eric).toBeVisible();
  await expect(zeile).toHaveText("ELSTER-Zertifikat: nicht hinterlegt");

  await gehe(page, "/einstellungen?bereich=elster");
  const karte = page.getByRole("region", { name: "Wer gibt die Meldungen ab?" });
  await expect(karte.getByRole("radio", { name: "Ich gebe die Meldungen selbst über Haben ab" })).toBeChecked();
  await karte.getByRole("radio", { name: "Meldungen gibt die Steuerberatung ab" }).check();
  await expect(karte.getByText("Die ELSTER-Hinweise sind in der Übersicht ausgeblendet.")).toBeVisible();
  await page.reload();
  await expect(karte.getByRole("radio", { name: "Meldungen gibt die Steuerberatung ab" })).toBeChecked();

  // Voranmeldung und Fristen bleiben, nur die Hinweise zu ERiC und Zertifikat fehlen
  await gehe(page, "/");
  await expect(page.getByRole("heading", { name: "Letzte Voranmeldungen" })).toBeVisible();
  await expect(eric).toHaveCount(0);
  await expect(page.getByText("ELSTER-Zertifikat hinterlegen")).toHaveCount(0);
  await expect(zeile).toHaveCount(0);

  // Dieselbe Auswahl steht unter Bereiche als Funktion und in der Einrichtung bei der Steuerberatung
  await gehe(page, "/einstellungen?bereich=bereiche");
  await expect(page.getByRole("checkbox", { name: "ELSTER-Hinweise in der Übersicht" })).not.toBeChecked();
  await page.getByRole("link", { name: "Fragen erneut durchgehen" }).click();
  await page.waitForURL("**/einrichtung");
  await expect(frage("Arbeitest du mit einer Steuerberatung?").getByRole("radio", { name: "Ja" })).toBeChecked();
  await expect(frage("Wer gibt die Meldungen ab?").getByRole("radio", { name: "Meldungen gibt die Steuerberatung ab" })).toBeChecked();
  // Ohne Steuerberatung fehlt die Frage, und die Auswahl wird zurückgenommen
  await antworten(frage("Arbeitest du mit einer Steuerberatung?"), "Nein");
  await expect(frage("Wer gibt die Meldungen ab?")).toHaveCount(0);
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(frage("Wer gibt die Meldungen ab?")).toHaveCount(0);
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(frage("Wer gibt die Meldungen ab?")).toHaveCount(0);
  await page.getByRole("button", { name: "Fertig" }).click();
  await expect(page).toHaveURL(/\/einstellungen\?bereich=bereiche$/);
  await expect(page.getByRole("checkbox", { name: "ELSTER-Hinweise in der Übersicht" })).toBeChecked();
  await gehe(page, "/");
  await expect(eric).toBeVisible();
  await expect(zeile).toHaveText("ELSTER-Zertifikat: nicht hinterlegt");
});

test("Regelbesteuerung ab: in den Firmendaten beim Ausschalten vorgeschlagen, in den Fragen verschiebbar (#2772)", async () => {
  const jahr = new Date().getFullYear();
  const firma = page.getByRole("form", { name: "Firmendaten" });
  const kleinunternehmer = firma.getByLabel("Kleinunternehmer nach § 19 UStG");
  const ab = firma.getByLabel("Regelbesteuerung ab");
  const speichern = async () => {
    await firma.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();
  };

  // Nie Kleinunternehmer gewesen: kein Feld. Noch ist nichts gebucht, Einschalten geht
  await gehe(page, "/einstellungen?bereich=firma");
  await expect(kleinunternehmer).not.toBeChecked();
  await expect(ab).toHaveCount(0);
  await kleinunternehmer.check();
  await speichern();

  // Ausschalten schlägt den 1. Januar vor; ein Tag in der Zukunft geht nicht
  await gehe(page, "/einstellungen?bereich=firma");
  await kleinunternehmer.uncheck();
  await expect(ab).toHaveValue(`01.01.${jahr}`);
  const zukunft = new Date(Date.now() + 2 * 86_400_000).toLocaleDateString("sv-SE");
  await ab.fill(zukunft);
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(ab).toHaveAttribute("aria-invalid", "true");
  await ab.fill(`${jahr}-01-01`);
  await speichern();

  // Gespeichert: der Tag steht da und lässt sich nicht leeren
  await gehe(page, "/einstellungen?bereich=firma");
  await expect(kleinunternehmer).not.toBeChecked();
  await expect(ab).toHaveValue(`01.01.${jahr}`);
  await expect(ab).toHaveAttribute("required", "");

  // Die Fragen zeigen ihn vorausgefüllt; verschoben fragt Haben vor dem Speichern nach
  await gehe(page, "/einstellungen?bereich=bereiche");
  await page.getByRole("link", { name: "Fragen erneut durchgehen" }).click();
  await page.waitForURL("**/einrichtung");
  await expect(frage("Bist du Kleinunternehmer?").getByRole("radio", { name: "Nein" })).toBeChecked();
  const vorher = page.getByLabel(/Warst du vorher Kleinunternehmer\? Regelbesteuerung ab/);
  await expect(vorher).toHaveValue(`01.01.${jahr}`);
  await vorher.fill(`${jahr - 1}-12-01`);
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("button", { name: "Fertig" }).click();
  const dialog = page.getByRole("dialog", { name: "Angaben zur Firma ändern?" });
  await expect(dialog).toContainText(`01.12.${jahr - 1} (bisher 01.01.${jahr})`);
  await dialog.getByRole("button", { name: "Ändern" }).click();
  await expect(page).toHaveURL(/\/einstellungen\?bereich=bereiche$/);

  await gehe(page, "/einstellungen?bereich=firma");
  await expect(ab).toHaveValue(`01.12.${jahr - 1}`);
});

test("Leere Belegliste: Satz mit Beispiel, Weg zum Postfach, kein Filter und keine doppelte Postfach-Zeile (#1253)", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await gehe(page, "/belege");
  const liste = page.getByRole("region", { name: "Belegliste" });
  await expect(liste).toContainText("Noch keine Belege. Lege den ersten oben ab");
  await expect(liste).toContainText("Stromrechnung");
  // Ob Haben ausliest, sagt die Ablagefläche darüber (ohne KI nur E-Rechnungen); die leere Liste verspricht es nicht
  await expect(liste).not.toContainText("liest die Angaben aus");
  await expect(page.getByRole("search", { name: "Belege filtern" })).toHaveCount(0);
  // Der Weg zum Postfach steht im Leerzustand, nicht noch einmal darüber
  await expect(page.getByText("Rechnungen per E-Mail?")).toHaveCount(0);
  // Der Hinweis steht unter dem Knopf, nicht daneben, wo er am Handy mitten im Satz umbräche
  const knopf = liste.getByRole("link", { name: "Postfach für Belege einrichten" });
  for (const breite of [1440, 375]) {
    await page.setViewportSize({ width: breite, height: 1000 });
    const k = (await knopf.boundingBox())!;
    const h = (await liste.getByText("Dann holt Haben Rechnungen").boundingBox())!;
    expect(h.y, `Hinweis unter dem Knopf bei ${breite} px`).toBeGreaterThanOrEqual(k.y + k.height);
  }
  await knopf.click();
  await expect(page).toHaveURL(/\/einstellungen\?bereich=email/);
});

test("Belegliste: hat der gewählte Chip keine Belege, setzt „Filter zurücksetzen“ ihn zurück, die Sortierung bleibt (#1974)", async () => {
  // Ein ungebuchter Beleg, also keiner unter „Gebucht“; danach ist die Liste wieder leer wie für die Tests danach
  const sql = testClient(databaseUrlFuer("einrichtung"), { max: 1, onnotice: () => {} });
  await sql`insert into documents (sha256, filename, mime_type, size, supplier_name) values ('chip-leer', 'chip-leer.pdf', 'application/pdf', 1, 'Chipwerk Leer')`;
  try {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await gehe(page, "/belege?status=gebucht&sort=lieferant&dir=auf");
    const liste = page.getByRole("region", { name: "Belegliste" });
    await expect(liste).toContainText("Noch kein Beleg gebucht.");
    await expect(page.getByRole("search", { name: "Belege filtern" }).getByRole("status")).toHaveText("0 von 1 Beleg");
    await liste.getByRole("link", { name: "Filter zurücksetzen" }).click();
    await expect(page).toHaveURL(/status=alle/);
    await expect(page).toHaveURL(/sort=lieferant&dir=auf/);
    await expect(liste.locator("a.table-row.document-cols")).toHaveText([/Chipwerk Leer/]);
  } finally {
    await sql`delete from documents where sha256 = 'chip-leer'`;
    await sql.end();
  }
});

// DESIGN.md, Seitenkopf: Leert ein Filter die Liste, steht kein Knopf zum Anlegen im Leerzustand. Mit „Archivierte zeigen“
// (archiv=true) zählen auch die archivierten Kontakte mit, die Liste ist also nur ohne jeden Kontakt leer.
test("Leere Kontaktliste: Satz und Knopf zum Anlegen, mit Archivfilter nur der Satz (#1253)", async () => {
  await gehe(page, "/kontakte");
  const liste = page.getByRole("region", { name: "Kontaktliste" });
  await expect(liste.getByText("Hier stehen deine Kunden und Lieferanten.")).toBeVisible();
  await expect(liste.getByRole("link", { name: "Neuer Kontakt" })).toBeVisible();
  await gehe(page, "/kontakte?archiv=true");
  await expect(liste.getByText("Keine Kontakte, auch keine archivierten.")).toBeVisible();
  await expect(liste.getByText("Hier stehen deine Kunden und Lieferanten.")).toHaveCount(0);
  await expect(liste.getByRole("link", { name: "Neuer Kontakt" })).toHaveCount(0);
});

// DESIGN.md, Seitenkopf: Hat der Kopf einen Knopf zum Anlegen, steht derselbe Knopf im Leerzustand noch einmal, mit einem Filter nicht.
// Bank kennt die Ausnahme, Pauschalen und Kasse haben keinen Knopf im Kopf.
const LEERZUSTAND = [
  { pfad: "/angebote", rolle: "link", name: "Neues Angebot" },
  { pfad: "/rechnungen", rolle: "link", name: "Neue Rechnung" },
  { pfad: "/rechnungen/wiederkehrend", rolle: "link", name: "Neue Vorlage" },
  { pfad: "/dauerbelege", rolle: "link", name: "Neuer Dauerbeleg" },
  { pfad: "/buchungen", rolle: "link", name: "Buchung erfassen" },
  { pfad: "/anlagen", rolle: "link", name: "Anlage übernehmen" },
  { pfad: "/artikel", rolle: "button", name: "Neuer Artikel", filter: "?archiv=true" },
  { pfad: "/textbausteine", rolle: "button", name: "Neuer Textbaustein", filter: "?archiv=true" },
  { pfad: "/leistungen", rolle: "button", name: "Neuer Eintrag", filter: "?von=2020-01-01" },
] as const;

for (const { pfad, rolle, name, ...rest } of LEERZUSTAND) {
  test(`Leere Liste ${pfad}: „${name}“ im Seitenkopf und noch einmal im Leerzustand, mit Filter nur im Kopf (#1253)`, async () => {
    const filter = "filter" in rest ? rest.filter : undefined;
    const knopf = page.getByRole(rolle, { name, exact: true });
    await gehe(page, pfad);
    await expect(page.locator(".page-head").getByRole(rolle, { name, exact: true })).toHaveCount(1);
    await expect(knopf).toHaveCount(2);
    if (!filter) return;
    if (filter.startsWith("?")) await gehe(page, pfad + filter);
    else await page.getByRole("button", { name: new RegExp(`^${filter}`) }).click();
    await expect(knopf).toHaveCount(1);
  });
}

test("Am Handy ohne waagrechtes Scrollen, hell und dunkel", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const modus of ["hell", "dunkel"]) {
    await page.evaluate((m) => localStorage.setItem("haben-modus", m), modus);
    for (const pfad of ["/einrichtung", "/einstellungen?bereich=bereiche"]) {
      await gehe(page, pfad);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${pfad} (${modus})`).toBe(0);
    }
  }
});

/** Einstellungsdatei, wie „Einstellungen exportieren“ sie schreibt: ZIP mit einem Kontakt und passender Prüfsumme (#488) */
function einstellungsdatei(): Buffer {
  const kontakt = {
    id: "0b6a1c1e-5d7e-4f0a-9a43-1f2d3c4b5a60",
    kundennummer: "K-0041",
    isCustomer: true,
    isSupplier: false,
    lieferantennummer: null,
    name: "Nordwerk Übernahme GmbH",
    strasse: "Hafenstraße 5",
    plz: "20457",
    ort: "Hamburg",
    land: "DE",
    email: "",
    telefon: "",
    ustId: "",
    iban: "",
    leitwegId: "",
    unsereLieferantennummer: "",
    defaultFormat: null,
    skonto: null,
    language: "de",
    lexofficeId: null,
    sevdeskId: null,
    fastbillId: null,
    debitorNr: null,
    kreditorNr: null,
    hourlyRateCents: null,
    archivedAt: null,
  };
  const inhalt = {
    format: "haben-einstellungen",
    version: 1,
    exportedAt: "2026-12-20T10:00:00.000Z",
    appVersion: null,
    company: null,
    einrichtung: null,
    letterheadProfiles: [],
    logo: null,
    background: null,
    layouts: [],
    units: [],
    articles: [],
    contacts: [kontakt],
    contactPersons: [],
    textBlocks: [],
    ownAccounts: [],
    mail: null,
    quoteDefaultAttachments: [],
    customPages: [],
    procedureDetails: null,
    vatFrequencies: [],
  };
  const sha256 = createHash("sha256").update(JSON.stringify(inhalt)).digest("hex");
  return Buffer.from(zipSync({ "einstellungen.json": strToU8(JSON.stringify({ ...inhalt, sha256 }, null, 2)) }));
}

test("Neue Instanz übernimmt die Einstellungsdatei einer anderen, danach gibt es die Karte nicht mehr (#488)", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await gehe(page, "/einstellungen?bereich=export");
  const karte = page.getByRole("region", { name: "Einstellungen übernehmen" });
  await expect(karte).toContainText("nur, solange hier noch keine Kontakte");
  await karte
    .getByLabel("Einstellungsdatei")
    .setInputFiles({ name: "Haben-Einstellungen-2026-12-20.zip", mimeType: "application/zip", buffer: einstellungsdatei() });

  const dialog = page.getByRole("dialog", { name: "Einstellungen übernehmen?" });
  await expect(dialog).toContainText("Haben-Einstellungen-2026-12-20.zip");
  await expect(dialog).toContainText("Kontakte");
  await dialog.getByRole("button", { name: "Übernehmen" }).click();
  await expect(karte).toContainText("Einstellungen übernommen, dazu 1 Kontakt, 0 Artikel, 0 Textbausteine, 0 eigene Layouts.");
  await expect(karte.getByRole("button", { name: "Datei übernehmen …" })).toHaveCount(0);

  await gehe(page, "/kontakte");
  await expect(page.getByRole("link", { name: /Nordwerk Übernahme GmbH/ })).toBeVisible();
  await gehe(page, "/einstellungen?bereich=export");
  await expect(page.getByRole("region", { name: "Einstellungen übernehmen" })).toHaveCount(0);
});
