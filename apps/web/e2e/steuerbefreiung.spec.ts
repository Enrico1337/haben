import { formatDecimal, formatEuro, parseEuro, TAX_TREATMENTS } from "@haben/core";
import { expect, type Page, test } from "@playwright/test";
import type postgres from "postgres";
import { testClient } from "../src/server/test-db-client.ts";
import { day, YEAR } from "./daten.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import { bestaetigen, durchlaufSeite, einrichten, enterFreeText, kundeWaehlen, landWaehlen } from "./einrichtung.ts";
import { HANDY, sichtbar } from "./kopfzeile.ts";
import { pickOption, pickOptionByKeyboard } from "./pick-option.ts";
import { editorAbschnittOeffnen } from "./editor-abschnitte.ts";
import { bezeichnungFeld } from "./positionen.ts";
import { gehe, warteAufHydrierung, warteAufSeite } from "./warten.ts";

/** Name der Befreiungsvorschrift in der Auswahl, nach ihrem Schlüssel */
const BEFREIUNG = { "14a": "Heilbehandlung", "21": "Unterricht und Bildung" } as const;

/**
 * Eigener Durchlauf zu #433: frische KU-Firma ohne bestehende Buchungen einrichten, getrennt von der
 * übrigen Firmeneinrichtung. Die Editorprüfungen belassen Entwürfe; der Gesamtumsatz nutzt echte festgeschriebene und
 * bar bezahlte Rechnungen. SQL ergänzt die unterstützte direkte KU-Bareinnahme und historische Fremddaten;
 * Audit-Akteur, GoBD-Sperren und Siegel bleiben aktiv. Der lokale Einserverlauf kann die Datenbank-URL gezielt vorgeben.
 */
test.describe.configure({ mode: "serial" });
const databaseUrl = process.env.STEUERBEFREIUNG_DATABASE_URL ?? databaseUrlFuer("steuerbefreiung");
const sql = testClient(databaseUrl, { max: 1, onnotice: () => {} });
const editors = [
  { kind: "Rechnung", route: "/rechnungen/neu", table: "invoices" },
  { kind: "Angebot", route: "/angebote/neu", table: "quotes" },
  { kind: "Serie", route: "/rechnungen/wiederkehrend/neu", table: "recurring_invoices" },
] as const;
type Editor = (typeof editors)[number];
const token = crypto.randomUUID().slice(0, 8);
const customer = `Steuerbefreiung ${token}`;
let page: Page;
let pageErrors: string[] = [];

async function actor(work: (tx: postgres.TransactionSql) => Promise<void>) {
  await sql.begin(async (tx) => {
    await tx`select set_config('haben.actor', 'e2e-steuerbefreiung', true)`;
    await work(tx);
  });
}

test.beforeAll(async ({ browser }) => {
  expect(new URL(databaseUrl).pathname).toMatch(/e2e$/);
  ({ page, pageErrors } = await durchlaufSeite(browser));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await einrichten(page, true);
  await gehe(page, "/kontakte/neu");
  await page.getByLabel("Name oder Firma").fill(customer);
  await page.getByLabel("Straße und Hausnummer").fill("Beispielweg 7");
  await page.getByLabel("PLZ", { exact: true }).fill("1010");
  await page.getByLabel("Ort", { exact: true }).fill("Wien");
  await landWaehlen(page, "AT");
  await page.getByRole("button", { name: "Kontakt anlegen", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Versionen" })).toBeVisible();
});

test.afterAll(async () => {
  try {
    expect(pageErrors).toEqual([]);
  } finally {
    await sql.end();
    await page?.context().close();
  }
});

const saveButton = (editor: Editor, existing = false) =>
  page.getByRole("button", {
    name: editor.kind === "Serie" ? (existing ? "Speichern" : "Vorlage anlegen") : "Speichern",
    exact: true,
  });

/** Ungültige Steuerangaben werden beim Speichern oder Festschreiben am Feld erklärt, ohne Schreibzugriff oder Rückfrage. */
async function taxActionRejected(editor: Editor, existing = false, finalize = false) {
  const url = page.url();
  const before = await sql`select to_jsonb(t) as record from ${sql(editor.table)} t order by id`;
  const action = finalize ? page.getByRole("button", { name: "Festschreiben", exact: true }) : saveButton(editor, existing);
  await expect(action).toBeEnabled();
  await action.click();
  const treatment = page.getByLabel("Umsatzsteuer", { exact: true });
  await expect(treatment).toBeFocused();
  await expect(treatment).toHaveAttribute("aria-invalid", "true");
  await expect(treatment).toHaveAccessibleDescription(/bitte/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(page.url()).toBe(url);
  const after = await sql`select to_jsonb(t) as record from ${sql(editor.table)} t order by id`;
  expect(after).toEqual(before);
}

/**
 * Die Steuerangaben stehen in einem eingeklappten Abschnitt (#355): in Rechnung und Angebot „Steuer und Währung“, in der
 * Serie „Steuer“. Nach jedem Laden ist der Abschnitt wieder zu.
 */
async function steuerOeffnen(editor: Editor, seite: Page = page) {
  await editorAbschnittOeffnen(seite, editor.kind === "Serie" ? "Steuer" : "Steuer und Währung");
}

async function newDraft(editor: Editor) {
  await gehe(page, editor.route);
  await steuerOeffnen(editor);
  await kundeWaehlen(page, `${customer} · Wien`);
  if (editor.kind === "Serie") {
    await page.getByLabel("Name der Vorlage", { exact: true }).fill(`Steuerprobe ${token}`);
    await page.getByLabel("Nächste Rechnung am").fill(day(10));
  }
  await enterFreeText(bezeichnungFeld(page, 1), `Testleistung ${token}`);
  await page.getByLabel("Menge Position 1", { exact: true }).fill("1");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("123,45");
  await expect(page.getByLabel("Umsatzsteuer", { exact: true })).toHaveText(TAX_TREATMENTS.kleinunternehmer.kurz);
  await expect(page.getByLabel("Umsatzsteuer", { exact: true })).toBeEnabled();
}

async function saveAndReopen(editor: Editor) {
  await expect(saveButton(editor)).toBeEnabled();
  await saveButton(editor).click();
  await page.waitForURL(/\/[0-9a-f-]{36}$/);
  const id = new URL(page.url()).pathname.split("/").at(-1)!;
  await page.reload();
  await warteAufHydrierung(page);
  await steuerOeffnen(editor);
  return id;
}

async function preview(editor: Editor, note: string) {
  const sheet = page.getByLabel(editor.kind === "Serie" ? "Vorschau" : editor.kind === "Angebot" ? "Vorschau des Angebots" : "Vorschau der Rechnung", {
    exact: true,
  });
  if (editor.kind !== "Serie" && !(await sheet.isVisible())) await page.getByRole("button", { name: "Vorschau", exact: true }).click();
  await expect(sheet).toContainText(note, { timeout: 30_000 });
  if (editor.kind !== "Serie") await expect(sheet.getByRole("img").first()).toBeVisible();
}

// Nr. 21 mit Speichern, Neuladen und Vorschau je Editor prüft der Handy-Test unten
for (const editor of editors) {
  test(`${editor.kind}: KU-Befreiung 14a speichern, erneut öffnen und Vorschau`, async () => {
    const note = "§ 4 Nr. 14 Buchst. a UStG";
    await newDraft(editor);
    await pickOption(page.getByLabel("Umsatzsteuer", { exact: true }), TAX_TREATMENTS.steuerfrei.label);
    await expect(page.getByLabel("Umsatzsteuer", { exact: true })).toHaveAccessibleDescription(
      /§ 4 UStG.*Die Kleinunternehmerregelung lässt eine eigene Befreiung/,
    );
    await taxActionRejected(editor);
    await pickOption(page.getByLabel("Befreiungsvorschrift", { exact: true }), BEFREIUNG["14a"]);
    await expect(page.getByLabel("Hinweis zur Steuerbefreiung", { exact: true })).toHaveValue(`Steuerfreie Leistung nach ${note}.`);
    await saveAndReopen(editor);
    await expect(page.getByLabel("Umsatzsteuer", { exact: true })).toHaveText(TAX_TREATMENTS.steuerfrei.kurz);
    await expect(page.getByLabel("Befreiungsvorschrift", { exact: true })).toContainText(BEFREIUNG["14a"]);
    await expect(page.getByLabel("Hinweis zur Steuerbefreiung", { exact: true })).toHaveAttribute("readonly", "");
    await preview(editor, note);
  });
}

/** Text als RegExp, die ihn wörtlich irgendwo in der Beschreibung findet */
test("Alte Befreiungstexte bleiben in Rechnung, Angebot und Serie ausdrücklich ungeklärt", async () => {
  for (const editor of editors) {
    await test.step(editor.kind, async () => {
      await newDraft(editor);
      const id = await saveAndReopen(editor);
      await actor(async (tx) => {
        await tx`update ${tx(editor.table)} set tax_treatment = 'steuerfrei', tax_details = null,
          exemption_reason = 'Alter Freitext: § 4 Nr. 14a UStG' where id = ${id}`;
      });
      await page.reload();
      await warteAufHydrierung(page);
      await steuerOeffnen(editor);
      await expect(page.getByLabel("Befreiungsvorschrift", { exact: true })).toContainText("Nicht zugeordnet");
      await expect(page.getByLabel("Hinweis zur Steuerbefreiung", { exact: true })).toHaveValue("Alter Freitext: § 4 Nr. 14a UStG");
      await expect(page.getByText("Gesamtumsatz: Vorschrift ungeklärt. Ein bisheriger Befreiungstext wird nicht automatisch zugeordnet.")).toBeVisible();
      // Ein unveränderter Entwurf bietet nichts zu speichern; Festschreiben muss die alte Zuordnung trotzdem prüfen.
      if (editor.kind !== "Serie") await expect(saveButton(editor, true)).toBeDisabled();
      await taxActionRejected(editor, true, editor.kind !== "Serie");
      const [stored] = await sql`select tax_details from ${sql(editor.table)} where id = ${id}`;
      expect(stored!.tax_details).toBeNull();
    });
  }
});

test("EU-Ausland verlangt Leistungsort und ausdrückliche Bestätigung ohne ausländische Umsatzsteuer", async () => {
  for (const editor of editors) {
    await test.step(editor.kind, async () => {
      await newDraft(editor);
      // Die österreichische Anschrift hat die Steuerbehandlung nicht selbst auf Ausland gesetzt.
      await pickOption(page.getByLabel("Umsatzsteuer", { exact: true }), TAX_TREATMENTS.eu_sonstige.label);
      await taxActionRejected(editor);
      await page.getByLabel("Land des tatsächlichen Leistungsorts").fill("AT");
      await expect(page.getByLabel("Ausländische Umsatzsteuer", { exact: true })).toContainText("Noch nicht bestätigt");
      await taxActionRejected(editor);
      await pickOption(page.getByLabel("Ausländische Umsatzsteuer", { exact: true }), "Geprüft");
      await saveAndReopen(editor);
      await expect(page.getByLabel("Umsatzsteuer", { exact: true })).toHaveText(TAX_TREATMENTS.eu_sonstige.kurz);
      await expect(page.getByLabel("Land des tatsächlichen Leistungsorts")).toHaveValue("AT");
      await expect(page.getByLabel("Ausländische Umsatzsteuer", { exact: true })).toContainText("Geprüft");
      await preview(editor, "Im Inland nicht steuerbare sonstige Leistung");
      await page.getByLabel("Land des tatsächlichen Leistungsorts").fill("FR");
      await expect(page.getByLabel("Ausländische Umsatzsteuer", { exact: true })).toContainText("Noch nicht bestätigt");
      await taxActionRejected(editor, true);
    });
  }
});

test("Handy: neue Steuerfelder per Tastatur, Speichern und Vorschau ohne horizontalen Überlauf", async () => {
  await page.setViewportSize(HANDY);
  try {
    for (const editor of editors) {
      await test.step(editor.kind, async () => {
        await newDraft(editor);
        await pickOptionByKeyboard(page.getByLabel("Umsatzsteuer", { exact: true }), TAX_TREATMENTS.steuerfrei.label);
        await page.keyboard.press("Tab");
        const provision = page.getByLabel("Befreiungsvorschrift", { exact: true });
        await expect(provision).toBeFocused();
        await pickOptionByKeyboard(provision, "Unterricht und Bildung");
        await sichtbar(provision);
        await saveAndReopen(editor);
        await expect(page.getByLabel("Befreiungsvorschrift", { exact: true })).toContainText("Unterricht und Bildung");
        await preview(editor, "§ 4 Nr. 21 UStG");
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        if (editor.kind !== "Serie") await page.keyboard.press("Escape");
      });
    }
  } finally {
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
});

test("Verkauf aus dem Anlagevermögen: sichtbar bei den Steuerangaben, gespeichert und auf dem Verkaufskonto gebucht (#2022)", async () => {
  const { kontenrahmen } = (await sql`select kontenrahmen from company`)[0]!;
  for (const editor of editors) {
    await test.step(editor.kind, async () => {
      await newDraft(editor);
      // Nicht mehr im eingeklappten Bereich „Angaben zum Gesamtumsatz“: ohne Aufklappen zu sehen
      const feld = page.getByLabel("Verkauf aus dem Anlagevermögen", { exact: true });
      await expect(feld).toBeVisible();
      await expect(feld).toHaveText("Nein");
      await expect(feld).toHaveAccessibleDescription(/in der EÜR in Zeile 19 und nicht im Gesamtumsatz\. Den Abgang trägst du zusätzlich an der Anlage ein\./);
      await pickOption(feld, "Ja");
      const id = await saveAndReopen(editor);
      await expect(page.getByLabel("Verkauf aus dem Anlagevermögen", { exact: true })).toContainText("Ja");
      const [stored] = await sql`select tax_details from ${sql(editor.table)} where id = ${id}`;
      expect(stored!.tax_details.assetDisposal).toBe(true);
      if (editor.kind !== "Rechnung") return;
      await page.getByRole("button", { name: "Festschreiben", exact: true }).click();
      await bestaetigen(page, "Festschreiben");
      await expect(page.getByText(/Festgeschrieben/).first()).toBeVisible();
      const konten = await sql`select l.account from journal_lines l join journal_entries e on e.id = l.entry_id
        where e.source_type = 'invoice' and e.source_id = ${id} and l.credit > 0`;
      // Kleinunternehmer: „Erlöse aus Verkäufen Sachanlagevermögen (bei Buchgewinn)“ ohne USt
      expect(konten.map((k) => k.account)).toEqual([kontenrahmen === "SKR04" ? "4849" : "8829"]);
    });
  }
});

test("Gesamtumsatz: bekannte Einnahme, eigene Befreiungen und unbekannter historischer Teil bleiben getrennt", async () => {
  await gehe(page, `/auswertungen?jahr=${YEAR}`);
  const card = page.getByRole("region", { name: "Gesamtumsatz nach § 19 UStG" });
  const before = parseEuro((await card.locator(".kpi-value").textContent())!.replace(/\s*€$/, ""))!;
  expect(before).not.toBeNull();
  const exemptInvoices: string[] = [];
  for (const [amount, label, provision] of [
    [7000, "Heilbehandlung", "14a"],
    [9000, "Unterricht", "21"],
    [11000, "EU-Leistung", null],
  ] as const) {
    await newDraft(editors[0]);
    await page.getByLabel("Rechnungsdatum", { exact: true }).fill(day(0));
    await bezeichnungFeld(page, 1).fill(`${label} ${token}`);
    await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill(formatDecimal(amount));
    await pickOption(page.getByLabel("Umsatzsteuer", { exact: true }), TAX_TREATMENTS[provision ? "steuerfrei" : "eu_sonstige"].label);
    if (provision) await pickOption(page.getByLabel("Befreiungsvorschrift", { exact: true }), BEFREIUNG[provision]);
    else {
      await page.getByLabel("Land des tatsächlichen Leistungsorts").fill("AT");
      await pickOption(page.getByLabel("Ausländische Umsatzsteuer", { exact: true }), "Geprüft");
    }
    const id = await saveAndReopen(editors[0]);
    await page.getByRole("button", { name: "Festschreiben", exact: true }).click();
    await bestaetigen(page, "Festschreiben");
    await expect(page.getByText(/Festgeschrieben/).first()).toBeVisible();
    await page.getByRole("region", { name: "Zahlungen" }).getByRole("link", { name: "Barzahlung in der Kasse erfassen" }).click();
    await page.waitForURL(/\/kasse\?rechnung=/);
    await warteAufSeite(page);
    const cash = page.getByRole("form", { name: "Kassenbuchung eintragen" });
    await cash.getByLabel("Datum", { exact: true }).fill(day(0));
    await expect(cash.getByLabel("Betrag (€)")).toHaveValue(formatDecimal(amount));
    await cash.getByRole("button", { name: "Buchen", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "gebucht: Bareinnahme Rechnung" })).toContainText(formatEuro(amount));
    exemptInvoices.push(id);
  }
  await actor(async (tx) => {
    const [last] = await tx`select coalesce(max(number), 0) as number from cash_entries`;
    await tx`insert into cash_entries (number, date, amount, text, kind, tax_treatment, tax_rate)
      values (${Number(last!.number) + 1}, ${day(0)}, 12345, ${`Gezählte KU-Einnahme ${token}`}, 'einnahme', 'kleinunternehmer', 0)`;
    const [run] = await tx`insert into lexoffice_imports (status, progress) values ('fertig', '{}') returning id`;
    await tx`insert into lexoffice_vouchers
      (lexoffice_id, import_id, source, type, direction, number, date, status, net, tax, gross, taxes, categories, payment, raw)
      values (${crypto.randomUUID()}, ${run!.id}, 'import', 'invoice', 'einnahme', ${`Ungeklärter Altbeleg ${token}`}, ${day(0)},
        'paid', 20000, 0, 20000, '[{"rate":0,"net":20000,"tax":0}]', '[]', null, '{"taxType":"vatfree"}')`;
  });
  await gehe(page, `/auswertungen?jahr=${YEAR}`);
  await expect(card.getByText("Bekannter Teilbetrag", { exact: true })).toBeVisible();
  await expect(card.locator(".kpi-value")).toHaveText(formatEuro(before + 12345));
  await expect(card.locator(".banner-warn")).toContainText("ungeklärt");
  // Mit Ungeklärtem steht die Berechnungsgrundlage offen, auf „Ungeklärt“ gefiltert (#355)
  await expect(card.locator("summary", { hasText: "Berechnungsgrundlage" })).toContainText(/\d+ ungeklärt/);
  await expect(card.getByLabel("Einordnung", { exact: true })).toBeVisible();
  const unknown = card.getByRole("row").filter({ hasText: `Ungeklärter Altbeleg ${token}` });
  await expect(unknown.getByRole("cell").nth(1)).toHaveText("Ungeklärt");
  await expect(unknown.getByRole("cell").nth(2)).toHaveText("Ungeklärt");
  await card.getByLabel("Einordnung", { exact: true }).selectOption("all");
  await expect(card.getByRole("row").filter({ hasText: `Gezählte KU-Einnahme ${token}` })).toContainText("Einbezogen");
  for (const id of exemptInvoices) {
    await expect(card.getByRole("row").filter({ has: page.locator(`a[href="/rechnungen/${id}"]`) })).toContainText("Ausgenommen");
  }
  // Tablet mit ausgeklappter Seitenleiste: die aufgeklappte Tabelle rollt in der Karte, statt die Seite zu verbreitern
  for (const viewport of [{ width: 861, height: 1100 }, HANDY]) {
    await page.setViewportSize(viewport);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `§ 19 aufgeklappt bei ${viewport.width}px ohne Seitenüberlauf`).toBeLessThanOrEqual(1);
  }
});
