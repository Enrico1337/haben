import { expect, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { currentDay, day } from "./daten.ts";
import { type Durchlauf, databaseUrlFuer } from "./durchlaeufe.ts";
import { bestaetigen, durchlaufSeite, editorMenue, kundeWaehlen, rechnungFestschreiben, ueberSchnellsuche, ohneAxeVerstoesse } from "./einrichtung.ts";
import { gesamtrabattEintragen, gesamtrabattFeld } from "./editor-abschnitte.ts";
import { abzugEinspielen } from "./abzug.ts";
import { pickOption } from "./pick-option.ts";
import { eingabeNachAktion, fokusNachFehlschlag, kurzNacheinanderSpeichern } from "./felder-sperre.ts";
import { bezeichnungFeld } from "./positionen.ts";
import { gehe, warteAufHydrierung, warteAufSeite } from "./warten.ts";

/**
 * Abschnitt von rechnungen (#1742) mit eigenem Server und eigener Datenbank, parallel zu den anderen Abschnitten:
 * Speichern und Festschreiben im Editor, Kopieren, wiederkehrende Rechnungen, Artikel-API, Storno mit Ersatz.
 * Beginnt mit dem Abzug nach der Einrichtung mit drei Kunden und einer festgeschriebenen Rechnung in rechnungen.spec.ts
 * (e2e/abzug.ts).
 */

const DURCHLAUF = "rechnungen-speichern" satisfies Durchlauf;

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

test("Festschreiben direkt nach „Speichern“: erst nach dem Neuladen, der Dialog bleibt offen", async () => {
  await go("/rechnungen/neu");
  await kundeWaehlen(page);
  await bezeichnungFeld(page, 1).fill("Gleich festschreiben");
  await page.getByLabel("Menge Position 1").fill("1");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("100,00");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.waitForURL(/\/rechnungen\/[0-9a-f-]{36}$/);
  // Neu laden, damit sicher der gespeicherte Entwurf im Editor steht und nicht mehr das Formular von „/rechnungen/neu“
  await page.reload();
  await warteAufHydrierung(page);
  const id = new URL(page.url()).pathname.split("/").pop()!;

  // Nach dem Speichern lädt die Seite den Entwurf neu und baut den Editor mit dem neuen Stand neu auf. Kommt die Antwort
  // spät (langsamer Server, CI), darf „Festschreiben“ bis dahin nicht gehen: sonst verwirft der Neuaufbau den offenen Dialog
  let neuGeladen = false;
  const ladeEntwurf = (url: URL) => url.pathname.startsWith("/_serverFn/") && decodeURIComponent(url.search).includes(id);
  await page.route(ladeEntwurf, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await new Promise((fertig) => setTimeout(fertig, 1500));
    const antwort = await route.fetch();
    neuGeladen = true;
    await route.fulfill({ response: antwort });
  });
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("120,00");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.locator(".main > .page-head").getByRole("button", { name: "Festschreiben" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Festschreiben", exact: true })).toBeVisible();
  expect(neuGeladen).toBe(true);
  await page.unroute(ladeEntwurf);

  // Nicht festschreiben: die Nummern der übrigen Tests bleiben, wie sie sind
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await editorMenue(page, "Entwurf löschen");
  await bestaetigen(page, "Entwurf löschen");
  await expect(page).toHaveURL(/\/rechnungen(?:\?.*)?$/);
});

test("Position zu 0,00 €: bleibt nach dem Neuladen mit 0,00 stehen, mit Hinweis, und sperrt das Festschreiben nicht (#2430)", async () => {
  await go("/rechnungen/neu");
  await kundeWaehlen(page);
  await bezeichnungFeld(page, 1).fill("Wartung Feuerlöscher");
  await page.getByLabel("Menge Position 1").fill("1");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("50,00");
  await page.getByRole("button", { name: "Position hinzufügen", exact: true }).click();
  await bezeichnungFeld(page, 2).fill("Anfahrt");
  await page.getByLabel("Menge Position 2").fill("1");
  const preis = page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 2/);
  await preis.fill("0,00");
  const hinweis = "Position zu 0,00 €: So steht sie auf dem Beleg. Fehlt der Preis, trag ihn ein.";
  await expect(preis).toHaveAccessibleDescription(hinweis);
  await expect(page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/)).not.toHaveAccessibleDescription(hinweis);
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.waitForURL(/\/rechnungen\/[0-9a-f-]{36}$/);

  // Neu geladen steht der gespeicherte Preis da; bisher war das Feld leer, die Position unvollständig
  await page.reload();
  await warteAufHydrierung(page);
  await expect(bezeichnungFeld(page, 2)).toHaveValue("Anfahrt");
  await expect(preis).toHaveValue("0,00");
  await expect(preis).not.toHaveAttribute("aria-invalid", "true");
  await expect(preis).toHaveAccessibleDescription(hinweis);
  await expect(page.locator(".banner", { hasText: "Vor dem Festschreiben" })).toHaveCount(0);
  await page.locator(".main > .page-head").getByRole("button", { name: "Festschreiben" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Festschreiben", exact: true })).toBeVisible();

  // Nicht festschreiben: die Nummern der übrigen Tests bleiben, wie sie sind
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await editorMenue(page, "Entwurf löschen");
  await bestaetigen(page, "Entwurf löschen");
  await expect(page).toHaveURL(/\/rechnungen(?:\?.*)?$/);
});

/**
 * Nach „Speichern“ baut die Seite den Editor mit dem gespeicherten Stand neu auf: beim ersten Speichern auf der
 * Adresse des neuen Entwurfs, danach mit dem neuen `updatedAt` im `key`. Was man bis dahin tippt, ginge verloren (#1148):
 * Beim ersten Speichern steht bis dahin die Ladeansicht statt des Editors (Seitenwechsel, `routes/_app.tsx`), beim weiteren
 * sind die Felder gesperrt. Die Eingabe landet erst im neu aufgebauten Editor. Das Neuladen ist verzögert, damit die Lücke
 * sicher entsteht.
 */
async function eingabeNachDemSpeichern(bereich: "rechnungen" | "angebote") {
  await go(`/${bereich}/neu`);
  await kundeWaehlen(page);
  const beschreibung = bezeichnungFeld(page, 1);
  await beschreibung.fill("Erster Stand");
  await page.getByLabel("Menge Position 1").fill("1");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("100,00");

  // Die Adresse des Entwurfs steht vor dem Speichern noch nicht fest: alle Abfragen verzögern, nicht nur die des Entwurfs
  const abfrage = (url: URL) => url.pathname.startsWith("/_serverFn/");
  await page.route(abfrage, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await new Promise((fertig) => setTimeout(fertig, 1500));
    await route.fulfill({ response: await route.fetch() });
  });
  const speichern = page.getByRole("button", { name: "Speichern", exact: true });

  // Erstes Speichern: Wechsel von „neu“ auf den Entwurf, dazwischen die Ladeansicht ohne Editor
  await speichern.click();
  await expect(page.locator("#inhalt").getByRole("status")).toContainText("Seite wird geladen");
  await beschreibung.fill("Gleich danach getippt");
  await expect(page).toHaveURL(new RegExp(`/${bereich}/[0-9a-f-]{36}$`));
  await expect(beschreibung).toHaveValue("Gleich danach getippt");

  // Weiteres Speichern: Neuaufbau mit dem neuen Stand
  await speichern.click();
  await expect(beschreibung).toBeDisabled();
  await beschreibung.fill("Beim zweiten Speichern getippt");
  await expect(page.getByText("Entwurf gespeichert.")).toBeVisible();
  await expect(beschreibung).toHaveValue("Beim zweiten Speichern getippt");
  await page.unroute(abfrage);

  // Nicht festschreiben: die Nummern der übrigen Tests bleiben, wie sie sind
  await editorMenue(page, "Entwurf löschen");
  await bestaetigen(page, "Entwurf löschen");
  await expect(page).toHaveURL(new RegExp(`/${bereich}(?:\\?.*)?$`));
}

test("Neue Rechnung: Eingaben direkt nach dem Speichern bleiben erhalten (#1148)", async () => {
  await eingabeNachDemSpeichern("rechnungen");
});

test("Neues Angebot: Eingaben direkt nach dem Speichern bleiben erhalten (#1148)", async () => {
  await eingabeNachDemSpeichern("angebote");
});

/** Kurz nacheinander gespeichert, baut sich der Editor jedes Mal mit dem gespeicherten Stand neu auf (#1804) */
async function kurzNacheinanderImEntwurf(bereich: "rechnungen" | "angebote") {
  await go(`/${bereich}/neu`);
  await kundeWaehlen(page);
  const beschreibung = bezeichnungFeld(page, 1);
  await beschreibung.fill("Erster Stand");
  await page.getByLabel("Menge Position 1").fill("1");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("100,00");
  const speichern = page.getByRole("button", { name: "Speichern", exact: true });
  await speichern.click();
  // Ein gespeicherter Entwurf steht unter seiner Id als Adresse
  await expect(page).toHaveURL(new RegExp(`/${bereich}/[0-9a-f-]{36}$`));

  await kurzNacheinanderSpeichern({ feld: beschreibung, speichern, texte: ["Stand eins", "Stand zwei", "Stand drei"] });

  // Nicht festschreiben: die Nummern der übrigen Tests bleiben, wie sie sind
  await editorMenue(page, "Entwurf löschen");
  await bestaetigen(page, "Entwurf löschen");
  await expect(page).toHaveURL(new RegExp(`/${bereich}(?:\\?.*)?$`));
}

test("Rechnungsentwurf: Kurz nacheinander gespeichert, baut sich der Editor jedes Mal neu auf (#1804)", async () => {
  await kurzNacheinanderImEntwurf("rechnungen");
});

test("Angebotsentwurf: Kurz nacheinander gespeichert, baut sich der Editor jedes Mal neu auf (#1804)", async () => {
  await kurzNacheinanderImEntwurf("angebote");
});

/**
 * Zwei Entwürfe für zwei neue Kunden; am zweiten bleibt „Entwurf gespeichert.“ nach dem Speichern stehen, nach dem Wechsel
 * ohne Neuladen über die Schnellsuche zum ersten nicht mehr (#1843). Danach beide Entwürfe wieder gelöscht.
 */
async function meldungBeimWechsel(bereich: "rechnungen" | "angebote") {
  const art = bereich === "rechnungen" ? "Rechnungsentwurf" : "Angebotsentwurf";
  const kunden = [`Meldekunde ${art} Ost · Rostock`, `Meldekunde ${art} West · Aachen`] as const;
  const name = (kunde: string) => kunde.split(" · ")[0]!;
  // Der Entwurf, nicht der Kontakt mit demselben Namen
  const treffer = (kunde: string) => new RegExp(`${art}\\s*${name(kunde)}`);
  const speichern = page.getByRole("button", { name: "Speichern", exact: true });
  const gespeichert = page.getByRole("status").filter({ hasText: "Entwurf gespeichert." });
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e', true)`;
      await tx`insert into contacts (name, ort, land, is_customer, is_supplier)
        values (${name(kunden[0])}, 'Rostock', 'DE', true, false), (${name(kunden[1])}, 'Aachen', 'DE', true, false)`;
    });
    for (const kunde of kunden) {
      await go(`/${bereich}/neu`);
      await kundeWaehlen(page, kunde);
      await bezeichnungFeld(page, 1).fill("Beratung");
      await page.getByLabel("Menge Position 1").fill("1");
      await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("100,00");
      await speichern.click();
      // Ein gespeicherter Entwurf steht unter seiner Id als Adresse
      await expect(page).toHaveURL(new RegExp(`/${bereich}/[0-9a-f-]{36}$`));
    }
    // Derselbe Entwurf geändert und gespeichert: Die Meldung bleibt, auch über den Neuaufbau des Editors
    await bezeichnungFeld(page, 1).fill("Beratung, zweiter Stand");
    await speichern.click();
    await expect(gespeichert).toBeVisible();

    await ueberSchnellsuche(page, name(kunden[0]), treffer(kunden[0]));
    await expect(page.getByRole("combobox", { name: "Kunde", exact: true })).toHaveValue(kunden[0]);
    await expect(gespeichert).toHaveCount(0);

    // Nicht festschreiben: die Nummern der übrigen Tests bleiben, wie sie sind
    await editorMenue(page, "Entwurf löschen");
    await bestaetigen(page, "Entwurf löschen");
    await expect(page).toHaveURL(new RegExp(`/${bereich}(?:\\?.*)?$`));
    await ueberSchnellsuche(page, name(kunden[1]), treffer(kunden[1]));
    await editorMenue(page, "Entwurf löschen");
    await bestaetigen(page, "Entwurf löschen");
    await expect(page).toHaveURL(new RegExp(`/${bereich}(?:\\?.*)?$`));
  } finally {
    // Nicht in den Zahlen der folgenden Tests
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e', true)`;
      await tx`update contacts set archived_at = now() where name in ${sql([name(kunden[0]), name(kunden[1])])}`;
    });
    await sql.end();
  }
}

test("Rechnungsentwurf: Beim Wechsel ohne Neuladen bleibt die Meldung des vorigen Entwurfs nicht stehen (#1843)", async () => {
  await meldungBeimWechsel("rechnungen");
});

test("Angebotsentwurf: Beim Wechsel ohne Neuladen bleibt die Meldung des vorigen Entwurfs nicht stehen (#1843)", async () => {
  await meldungBeimWechsel("angebote");
});

test("Speichern schlägt fehl: der Fokus steht danach wieder im Feld, aus dem gespeichert wurde (#1148)", async () => {
  await go("/rechnungen/neu");
  await kundeWaehlen(page);
  const beschreibung = bezeichnungFeld(page, 1);
  await beschreibung.fill("Beratung");
  await page.getByLabel("Menge Position 1").fill("1");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("100,00");
  // Nur die Anfrage zum Speichern scheitert, die Vorschau nicht
  const speichern = (url: URL) => url.pathname.startsWith("/_serverFn/");
  await page.route(speichern, (route) =>
    route.request().method() === "POST" && route.request().postData()?.includes('"draft"') ? route.abort() : route.fallback(),
  );
  // Enter im Feld speichert; während der Anfrage ist das Feld gesperrt und verliert den Fokus
  await beschreibung.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: /fetch|Netzwerk|network/i })).toBeVisible();
  await expect(beschreibung).toBeEnabled();
  await expect(beschreibung).toBeFocused();
  await expect(page).toHaveURL(/\/rechnungen\/neu/);
  await page.unroute(speichern);
});

test("Kopieren mit Fehler im Entwurf: der Fokus steht auf dem Feld mit Fehler, nicht auf dem Knopf (#1148)", async () => {
  await go("/rechnungen/neu");
  await kundeWaehlen(page);
  await bezeichnungFeld(page, 1).fill("Beratung");
  await page.getByLabel("Menge Position 1").fill("1");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("100,00");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page).toHaveURL(/\/rechnungen\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);
  await gesamtrabattEintragen(page, "2000");
  const rabatt = gesamtrabattFeld(page);
  // Kopieren prüft vorher die Angaben; während die Aktion läuft, sind die Felder gesperrt und nehmen keinen Fokus an
  await editorMenue(page, "Kopieren");
  await expect(page.getByText("Der Gesamtrabatt ist höher als die Summe der Positionen")).toBeVisible();
  await expect(rabatt).toBeFocused();
  await editorMenue(page, "Entwurf löschen");
  await bestaetigen(page, "Entwurf löschen");
  await expect(page).toHaveURL(/\/rechnungen(?:\?.*)?$/);
});

test("Wiederkehrende Rechnung: Eingaben direkt nach dem Speichern bleiben erhalten (#1793)", async () => {
  await go("/rechnungen/wiederkehrend/neu");
  const bezeichnung = page.getByLabel("Name der Vorlage", { exact: true });
  await bezeichnung.fill("Wartung Sperre");
  await kundeWaehlen(page);
  await bezeichnungFeld(page, 1).fill("Wartung");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("100,00");
  await page.getByRole("button", { name: "Vorlage anlegen" }).click();
  await page.waitForURL(/\/rechnungen\/wiederkehrend\/[0-9a-f-]{36}$/);
  // Das Formular der neuen Seite, nicht mehr das von „neu“
  await expect(page.getByRole("heading", { name: "Wartung Sperre", level: 1 })).toBeVisible();

  await bezeichnung.fill("Wartung gespeichert");
  await eingabeNachAktion(page, {
    aktion: page.getByRole("button", { name: "Speichern", exact: true }),
    feld: bezeichnung,
    text: "Gleich danach getippt",
    neuGeladen: page.getByRole("heading", { name: "Wartung gespeichert", level: 1 }),
  });
});

test("Wiederkehrende Rechnung: Kurz nacheinander gespeichert, baut sich das Formular jedes Mal neu auf (#1804)", async () => {
  // Die Vorlage aus dem Test davor
  await kurzNacheinanderSpeichern({
    feld: page.getByLabel("Name der Vorlage", { exact: true }),
    speichern: page.getByRole("button", { name: "Speichern", exact: true }),
    texte: ["Wartung eins", "Wartung zwei", "Wartung drei"],
  });
});

test("Wiederkehrende Rechnung: Speichern schlägt fehl, der Fokus steht danach wieder im Feld (#1793)", async () => {
  // Die Vorlage aus den Tests davor
  await fokusNachFehlschlag(page, page.getByLabel("Name der Vorlage", { exact: true }));
  // Die Vorlage gehört nur diesen drei Tests; Löschen steht im Menü ⋯ des Kopfs (#355)
  await editorMenue(page, "Vorlage löschen");
  await bestaetigen(page, "Vorlage löschen");
  await expect(page).toHaveURL(/\/rechnungen\/wiederkehrend(?:\?.*)?$/);
});

test("Wiederkehrende Rechnung: Leistungszeitraum bis zum Rechnungsmonat, die Vorschau nennt das abgelaufene Quartal (#2516)", async () => {
  await go("/rechnungen/wiederkehrend/neu");
  await page.getByLabel("Nächste Rechnung am").fill("2026-12-31");
  await pickOption(page.getByLabel("Intervall", { exact: true }), "vierteljährlich");
  const zeitraum = page.getByLabel("Leistungszeitraum", { exact: true });
  await pickOption(zeitraum, "Bis zum Rechnungsmonat");
  await bezeichnungFeld(page, 1).fill("Wartung {quartal} {jahr}");
  const vorschau = page.getByRole("region", { name: "Vorschau" });
  await expect(vorschau).toContainText("Am 31.12.2026, Leistungszeitraum 01.10.2026 – 31.12.2026");
  await expect(vorschau.getByRole("listitem").first()).toHaveText("Wartung Q4 2026");
  // Bei Wochen heißt derselbe Modus nach dem Rechnungsdatum und endet an ihm
  await pickOption(page.getByLabel("Intervall", { exact: true }), "alle 2 Wochen");
  await expect(zeitraum).toHaveText("Bis zum Rechnungsdatum");
  await expect(vorschau).toContainText("Am 31.12.2026, Leistungszeitraum 18.12.2026 – 31.12.2026");
});

test("Artikel-API: Token, Anlegen, Suchen und Ändern im Katalog (#297)", async ({ request }) => {
  await go("/einstellungen?bereich=ki");
  const access = page.getByLabel("Zugang für KI-Assistenten und API einschalten");
  if (!(await access.isChecked())) {
    await access.click();
    await expect(access).toBeChecked();
  }
  const tokens = page.getByRole("region", { name: "API-Tokens" });
  const form = tokens.getByRole("form", { name: "Neues Token" });
  const scopes = form.getByRole("group", { name: "Rechte" });
  async function tokenHeaders(name: string, scope: "artikel:lesen" | "artikel:schreiben") {
    await form.getByLabel("Name").fill(name);
    await scopes.getByRole("group", { name: "KI-Assistent (MCP)" }).getByRole("button", { name: "Aus" }).click();
    const stufe = scope === "artikel:lesen" ? "Lesen" : "Schreiben";
    await scopes.getByRole("group", { name: "Artikel" }).getByRole("button", { name: stufe }).click();
    await form.getByRole("button", { name: "Token anlegen" }).click();
    const token = await tokens.getByLabel(new RegExp(`Token für „${name}“`)).inputValue();
    expect(token).toMatch(/^hb_/);
    // Beim Neuladen der Tokenliste wird das Formular ersetzt.
    await expect(tokens.locator(".history-row", { hasText: name })).toBeVisible();
    return { Authorization: `Bearer ${token}` };
  }
  const reader = await tokenHeaders("Artikel lesen E2E", "artikel:lesen");
  const writer = await tokenHeaders("Artikel schreiben E2E", "artikel:schreiben");

  const path = "/api/v1/artikel";
  const article = {
    number: "KAT-E2E-297",
    description: "Netzwerksprechstunde",
    detail: "Fernwartung nach Termin",
    unit: "Std.",
    unitPrice: 6500,
    taxRate: 1900,
    priceIncludesTax: true,
    note: "Preis je Stunde",
  };
  // Rechte, ungültige Daten, Seiten und 404 prüft api.test.ts; hier der Weg über die Oberfläche und HTTP
  const created = await request.post(path, { headers: writer, data: article });
  expect(created.status()).toBe(201);
  const result = (await created.json()) as { id: string };
  expect(result).toMatchObject({ ...article, id: expect.any(String), archived: false });
  const resource = `${path}/${result.id}`;
  expect(created.headers().location).toBe(resource);

  const byNumber = await request.get(path, { headers: reader, params: { q: article.number.toLowerCase(), limit: 1 } });
  expect(byNumber.status()).toBe(200);
  expect(await byNumber.json()).toMatchObject({ data: [result], total: 1, limit: 1, offset: 0 });
  const single = await request.get(resource, { headers: reader });
  expect(single.status()).toBe(200);
  expect(await single.json()).toEqual(result);

  const changes = { unitPrice: 7550, description: "Netzwerksprechstunde am Nachmittag" };
  const updated = await request.patch(resource, { headers: writer, data: changes });
  expect(updated.status()).toBe(200);
  expect(await updated.json()).toMatchObject({ ...article, ...changes, id: result.id, archived: false });

  await go("/artikel");
  const list = page.getByRole("region", { name: "Artikelliste" });
  const row = list.locator(".article-cols").filter({ hasText: changes.description });
  await expect(row).toContainText("75,50\u00a0€ brutto je Std.");
  await row.getByRole("button", { name: "Archivieren", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Artikel archiviert." })).toBeVisible();
  const active = await request.get(path, { headers: writer, params: { q: changes.description } });
  expect(await active.json()).toMatchObject({ data: [], total: 0 });
  const archived = await request.get(path, { headers: writer, params: { q: changes.description, archived: true } });
  expect(await archived.json()).toMatchObject({ data: [{ id: result.id, archived: true }], total: 1 });
});

test("Lieferschein aus der Rechnung: ein Lieferdatum in einem anderen Monat ist ein Hinweis, keine Sperre (#390)", async () => {
  await rechnungFestschreiben(page, {
    customer: "Rheinpixel GmbH · Köln",
    date: day(-4),
    lines: [["Netzteil mit Lieferung", "1", "80,00"]],
    gross: "95,20",
  });
  await page.getByRole("region", { name: "Lieferscheine" }).getByRole("button", { name: "Lieferschein anlegen" }).click();
  await page.waitForURL(/lieferscheine\/[0-9a-f-]{36}$/);
  const lieferdatum = page.getByLabel("Lieferdatum", { exact: true });
  const rechnungstag = day(-4).split("-").reverse().join(".");
  // Ohne Leistungszeitraum nennt die Rechnung ihr Datum, der Entwurf übernimmt es
  await expect(lieferdatum).toHaveValue(rechnungstag);
  await expect(page.getByText(/Prüfe, welches Datum stimmt/)).toHaveCount(0);
  await lieferdatum.fill(day(40).split("-").reverse().join("."));
  await lieferdatum.press("Tab");
  await expect(lieferdatum).toHaveAccessibleDescription(new RegExp(`anderen Monat als die Leistung auf Rechnung .* \\(${rechnungstag}\\)`));
  await page.getByRole("button", { name: "Festschreiben" }).click();
  await expect(page.getByRole("dialog")).toContainText("Prüfe, welches Datum stimmt.");
  await bestaetigen(page, "Festschreiben");
  await expect(page.getByRole("heading", { level: 1, name: /^Lieferschein LS-/ })).toBeVisible({ timeout: 30_000 });
});

test("Kopieren: festgeschriebene Rechnung und daraus wieder der Entwurf als neuer Entwurf mit denselben Positionen, das Original bleibt", async () => {
  await rechnungFestschreiben(page, {
    customer: "Rheinpixel GmbH · Köln",
    date: day(-4),
    lines: [["Monatliche Betreuung Server", "3", "80,00"]],
    gross: "285,60",
  });
  const originalUrl = page.url();
  await page.getByRole("button", { name: "Kopieren", exact: true }).click();
  await page.waitForURL((url) => /\/rechnungen\/[0-9a-f-]{36}$/.test(url.pathname) && url.toString() !== originalUrl);
  await expect(bezeichnungFeld(page, 1)).toHaveValue("Monatliche Betreuung Server");
  await expect(page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/)).toHaveValue("80,00");
  await expect(page.getByLabel("Rechnungsdatum")).not.toHaveValue(day(-4).split("-").reverse().join("."));

  // Aus dem gerade kopierten Entwurf entsteht mit „Kopieren“ wieder ein neuer Entwurf (#1465); Ungespeichertes wird vorher
  // gespeichert, die Kopie und der Entwurf selbst zeigen also die geänderte Position
  const draftUrl = page.url();
  await bezeichnungFeld(page, 1).fill("Betreuung Server, Dezember");
  await editorMenue(page, "Kopieren");
  await page.waitForURL((url) => /\/rechnungen\/[0-9a-f-]{36}$/.test(url.pathname) && url.toString() !== draftUrl);
  await expect(bezeichnungFeld(page, 1)).toHaveValue("Betreuung Server, Dezember");
  await expect(page.getByRole("button", { name: "Festschreiben", exact: true }).first()).toBeVisible();
  await page.goto(draftUrl);
  await expect(bezeichnungFeld(page, 1)).toHaveValue("Betreuung Server, Dezember");

  await page.goto(originalUrl);
  await expect(page.getByRole("button", { name: "Kopieren", exact: true })).toBeVisible();
  await expect(page.getByText(/Festgeschrieben/).first()).toBeVisible();
});

test("Angebotsentwurf kopieren: die Kopie hat Positionen und Ungespeichertes, der Entwurf bleibt als Vorlage (#1881)", async () => {
  await go("/angebote/neu");
  // Kopieren prüft vorher die Angaben wie beim Rechnungsentwurf, auch den Kunden
  await kundeWaehlen(page);
  await bezeichnungFeld(page, 1).fill("Wartungspaket");
  await page.getByLabel("Menge Position 1").fill("40");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("12,50");
  // Ein noch nie gespeichertes Angebot hat nichts zum Kopieren
  await page.getByRole("button", { name: "Weitere Aktionen", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Kopieren", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.waitForURL(/angebote\/[0-9a-f-]{36}$/);
  await warteAufSeite(page);

  const vorlage = page.url();
  await bezeichnungFeld(page, 1).fill("Wartungspaket für 50 Geräte");
  await editorMenue(page, "Kopieren");
  await page.waitForURL((url) => /\/angebote\/[0-9a-f-]{36}$/.test(url.pathname) && url.href !== vorlage);
  await expect(bezeichnungFeld(page, 1)).toHaveValue("Wartungspaket für 50 Geräte");
  await expect(page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/)).toHaveValue("12,50");
  await expect(page.getByRole("button", { name: "Festschreiben", exact: true }).first()).toBeVisible();
  await page.goto(vorlage);
  await expect(bezeichnungFeld(page, 1)).toHaveValue("Wartungspaket für 50 Geräte");
});

test("Kontaktseite: Zeiteinträge des Kunden erfassen und ansehen, Rechnung mit diesem Kunden schreiben (#1557)", async () => {
  await go("/kontakte");
  const kontakt = (await page.getByRole("link", { name: "Nordwerk Software GmbH" }).first().getAttribute("href"))!;
  await go(kontakt);
  // Im Seitenkopf: die Navigation hat ebenfalls einen Link „Zeiteinträge“
  const kopf = page.locator(".main > .page-head");
  // Ohne offene Einträge: nur „Zeiteinträge“, als Einstieg zum Erfassen
  await kopf.getByRole("link", { name: "Zeiteinträge", exact: true }).click();
  await page.waitForURL(/\/leistungen\?kunde=[0-9a-f-]{36}$/);
  await page.locator(".page-head").getByRole("button", { name: "Neuer Eintrag" }).click();
  const neu = page.getByRole("form", { name: "Neuer Eintrag" });
  await expect(neu.getByLabel("Kunde").locator("option:checked")).toHaveText("Nordwerk Software GmbH");
  await neu.getByLabel("Dauer", { exact: true }).fill("1:30");
  await neu.getByLabel(/Stundensatz/).fill("95");
  await neu.getByLabel(/Tätigkeit/).fill("Workshop Kontaktseite");
  await neu.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByText("Eintrag angelegt.")).toBeVisible();

  // Mit offenen Einträgen nennt der Link die Dauer und führt zum Stand „offen“
  await go(kontakt);
  await kopf.getByRole("link", { name: "Zeiteinträge · 1:30 offen" }).click();
  await page.waitForURL(/\/leistungen\?kunde=[0-9a-f-]{36}&stand=offen$/);
  const liste = page.getByRole("region", { name: "Leistungsliste" });
  await expect(liste).toContainText("Workshop Kontaktseite");

  // Rechnung schreiben: der Entwurf hat den Kunden schon gewählt
  await go(kontakt);
  await kopf.getByRole("link", { name: "Rechnung schreiben" }).click();
  await page.waitForURL(/\/rechnungen\/neu\?kunde=[0-9a-f-]{36}$/);
  await expect(page.getByRole("combobox", { name: "Kunde", exact: true })).toHaveValue(/^Nordwerk Software GmbH/);

  // Aufräumen: der Eintrag gehört nur zu diesem Test
  await go("/leistungen");
  await liste
    .locator(".table-row")
    .filter({ hasText: "Workshop Kontaktseite" })
    .getByRole("button", { name: /löschen/ })
    .click();
  await page.getByRole("dialog", { name: "Eintrag löschen?" }).getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByText("Eintrag gelöscht.")).toBeVisible();
});

test("Stornierte Rechnung als Ersatz erneut ausstellen, Leistungszeitraum und Bezug bleiben erhalten (#1454)", async () => {
  await go("/rechnungen/neu");
  await kundeWaehlen(page, "Nordwerk Software GmbH · Hamburg");
  await page.getByLabel("Rechnungsdatum").fill(currentDay());
  // Der Leistungszeitraum steht oben in den Rechnungsdaten, nicht eingeklappt (#355)
  await page.getByLabel("Leistung von").fill(day(-24));
  await page.getByLabel("Leistung bis").fill(day(-23));
  await bezeichnungFeld(page, 1).fill("Beratung zur Website");
  await page.getByLabel("Menge Position 1").fill("1");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("100,00");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await page.waitForURL(/rechnungen\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Festschreiben", exact: true }).click();
  await bestaetigen(page, "Festschreiben");
  await expect(page.getByText(/Festgeschrieben/).first()).toBeVisible({ timeout: 30_000 });
  const original = new URL(page.url()).pathname;
  const originalTitel = (await page.getByRole("heading", { level: 1 }).textContent())?.trim() ?? "";
  const ersatzAktion = page.getByRole("button", { name: "Ersatzrechnung erstellen", exact: true });
  await expect(ersatzAktion).toHaveCount(0);
  await page.getByRole("button", { name: "Stornieren", exact: true }).click();
  await bestaetigen(page, "Stornieren");
  await expect(page.getByRole("heading", { level: 1, name: /^Stornorechnung/ })).toBeVisible();
  await go(original);
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(ersatzAktion).toBeInViewport({ ratio: 1 });
  if (viewport) await page.setViewportSize(viewport);

  // Eine normale Kopie bleibt eine neue Rechnung ohne alten Leistungszeitraum und ohne Austauschbezug.
  await page.getByRole("button", { name: "Kopieren", exact: true }).click();
  await page.waitForURL((url) => url.pathname !== original && /^\/rechnungen\/[0-9a-f-]{36}$/.test(url.pathname));
  await expect(page.getByLabel("Leistung von")).toHaveValue("");
  const originalLink = page.getByRole("link", { name: originalTitel, exact: true });
  await expect(originalLink).toHaveCount(0);
  await go(original);

  await ersatzAktion.click();
  await page.waitForURL((url) => url.pathname !== original && /^\/rechnungen\/[0-9a-f-]{36}$/.test(url.pathname));
  const ersatz = new URL(page.url()).pathname;
  await expect(originalLink).toHaveAttribute("href", original);
  await expect(page.getByLabel("Leistung von")).toHaveValue(day(-24).split("-").reverse().join("."));
  await expect(page.getByLabel("Leistung bis")).toHaveValue(day(-23).split("-").reverse().join("."));
  await bezeichnungFeld(page, 1).fill("Beratung zur Website, ergänzte Beschreibung");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByText("Entwurf gespeichert.", { exact: true })).toBeVisible();
  await expect(originalLink).toHaveAttribute("href", original);
  await page.getByRole("button", { name: "Festschreiben", exact: true }).click();
  await bestaetigen(page, "Festschreiben");
  await expect(page.getByText(/Festgeschrieben/).first()).toBeVisible({ timeout: 30_000 });
  await expect(originalLink).toHaveAttribute("href", original);
  const ersatzTitel = (await page.getByRole("heading", { level: 1 }).textContent())?.trim() ?? "";
  await go(original);
  await expect(page.getByRole("link", { name: ersatzTitel, exact: true })).toHaveAttribute("href", ersatz);
  await expect(ersatzAktion).toHaveCount(0);
});

test("Seiten mit den Daten dieses Abschnitts ohne axe-Verstöße", async () => {
  await ohneAxeVerstoesse(page, ["/angebote", "/rechnungen"]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});
