import { outgoingTaxIssues, TAX_TREATMENTS } from "@haben/core";
import { expect, type Locator, type Page, test } from "@playwright/test";
import type postgres from "postgres";
import { testClient } from "../src/server/test-db-client.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import { editorAbschnittOeffnen } from "./editor-abschnitte.ts";
import { axeVerstoesse, durchlaufSeite, einrichten, enterFreeText, kundeWaehlen, landWaehlen } from "./einrichtung.ts";
import { HANDY } from "./kopfzeile.ts";
import { pickOption } from "./pick-option.ts";
import { bezeichnungFeld } from "./positionen.ts";
import { gehe, warteAufHydrierung } from "./warten.ts";

/** Ein Handy mit Touch und ohne Maus: `hover: none` wie auf echten Geräten */
const MOBILE_CONTEXT = { viewport: HANDY, isMobile: true, hasTouch: true };

/**
 * Auswahl- und Tastaturtests der Umsatzsteuer-Auswahl aus steuerbefreiung.spec.ts getrennt,
 * damit beide Durchläufe deutlich unter der 240-s-Grenze (e2e/dauern.ts) bleiben.
 */
test.describe.configure({ mode: "serial" });
const databaseUrl = databaseUrlFuer("steuerbefreiung-auswahl");
const sql = testClient(databaseUrl, { max: 1, onnotice: () => {} });
const editors = [{ kind: "Rechnung", route: "/rechnungen/neu", table: "invoices" }] as const;
type Editor = (typeof editors)[number];
const token = crypto.randomUUID().slice(0, 8);
const customer = `Steuerbefreiung ${token}`;
let page: Page;
let pageErrors: string[] = [];

async function actor(work: (tx: postgres.TransactionSql) => Promise<void>) {
  await sql.begin(async (tx) => {
    await tx`select set_config('haben.actor', 'e2e-steuerbefreiung-auswahl', true)`;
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

async function steuerOeffnen(_editor: Editor, seite: Page = page) {
  await editorAbschnittOeffnen(seite, "Steuer und Währung");
}

async function newDraft(editor: Editor) {
  await gehe(page, editor.route);
  await steuerOeffnen(editor);
  await kundeWaehlen(page, `${customer} · Wien`);
  await enterFreeText(bezeichnungFeld(page, 1), `Testleistung ${token}`);
  await page.getByLabel("Menge Position 1", { exact: true }).fill("1");
  await page.getByLabel(/Einzelpreis (?:netto |brutto )?Position 1/).fill("123,45");
  await expect(page.getByLabel("Umsatzsteuer", { exact: true })).toHaveText(TAX_TREATMENTS.kleinunternehmer.kurz);
  await expect(page.getByLabel("Umsatzsteuer", { exact: true })).toBeEnabled();
}

async function saveAndReopen(editor: Editor) {
  const save = page.getByRole("button", { name: "Speichern", exact: true });
  await expect(save).toBeEnabled();
  await save.click();
  await page.waitForURL(/\/[0-9a-f-]{36}$/);
  const id = new URL(page.url()).pathname.split("/").at(-1)!;
  await page.reload();
  await warteAufHydrierung(page);
  await steuerOeffnen(editor);
  return id;
}

const literal = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

/**
 * Abstand in px zwischen der Mitte des Symbols vor dem Grund und der Mitte der Großbuchstaben in der ersten Zeile des
 * Grunds: Grundlinie minus halbe Versalhöhe, gemessen mit einem leeren Element der Höhe 1cap auf der Grundlinie.
 */
async function iconOffset(row: Locator): Promise<number> {
  return row.locator(".option-list-reason").evaluate((reason) => {
    const symbol = reason.querySelector("svg")!.getBoundingClientRect();
    const text = reason.lastElementChild!;
    const marker = document.createElement("span");
    marker.style.cssText = "display: inline-block; width: 0; height: 1cap; vertical-align: baseline";
    text.prepend(marker);
    const cap = marker.getBoundingClientRect();
    marker.remove();
    return Math.abs(symbol.top + symbol.height / 2 - (cap.bottom - cap.height / 2));
  });
}

test("Auswahl Umsatzsteuer: Gruppen, ein Satz je Behandlung, Ausgeschlossenes gesperrt mit Grund, alter Wert schon geschlossen als Fehler, Tastatur und axe", async () => {
  await newDraft(editors[0]);
  // Ein alter Entwurf mit einer Behandlung, die zur Kleinunternehmerregelung nicht mehr passt
  const id = await saveAndReopen(editors[0]);
  await actor(async (tx) => {
    await tx`update invoices set tax_treatment = 'ig_lieferung', tax_details = null where id = ${id}`;
  });
  await page.reload();
  await warteAufHydrierung(page);
  await steuerOeffnen(editors[0]);
  const igLabel = TAX_TREATMENTS.ig_lieferung.label;
  const field = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  const kuLabel = TAX_TREATMENTS.kleinunternehmer.label;
  const active = async () => page.locator(`[id="${await field.getAttribute("aria-activedescendant")}"]`);
  const reason = outgoingTaxIssues("ig_lieferung", null, true, "DE")[0]!;
  await expect(field).toHaveAttribute("aria-haspopup", "listbox");
  // Schon geschlossen ist das Feld ungültig, der Fehler steht direkt darunter, im Wortlaut des Grunds in der Liste
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(literal(reason));
  await field.click();
  const optionList = page.getByRole("listbox", { name: "Umsatzsteuer Einträge", exact: true });
  for (const group of ["Inland", "EU", "Außerhalb der EU"]) await expect(optionList.getByRole("group", { name: group, exact: true })).toBeVisible();
  await expect(optionList.getByRole("option", { name: kuLabel, exact: true })).toHaveAccessibleDescription(
    "Die Rechnung weist keine Umsatzsteuer aus, weil du die Kleinunternehmerregelung nutzt.",
  );
  // Was die Firmeneinstellung ausschließt, steht gesperrt mit Grund da, damit man es findet und weiß, warum
  for (const excluded of ["regulaer", "bauleistung_13b", "ausfuhr"] as const) {
    const option = optionList.getByRole("option", { name: TAX_TREATMENTS[excluded].label, exact: true });
    await expect(option).toHaveAttribute("aria-disabled", "true");
    await expect(option).toHaveAccessibleDescription(literal(`Hinweis: ${outgoingTaxIssues(excluded, null, true, "DE")[0]}`));
  }
  const oldOption = optionList.getByRole("option", { name: igLabel, exact: true });
  await expect(oldOption).toHaveAttribute("aria-selected", "true");
  await expect(oldOption).toHaveAttribute("aria-disabled", "true");
  // Der Grund wird als Hinweis vorgelesen, abgesetzt von der Beschreibung
  await expect(oldOption).toHaveAccessibleDescription(
    `Ware an ein Unternehmen mit USt\u2011IdNr. in einem anderen EU-Land, steuerfrei mit Nachweis der Lieferung. Hinweis: ${reason}`,
  );
  // Der Grund steht grau wie die Beschreibung, nicht in Warnfarbe
  const row = optionList.locator(".combobox-option.disabled").filter({ hasText: igLabel });
  await expect(row).toHaveCount(1);
  const colorOf = (selector: string) => row.locator(selector).evaluate((el) => getComputedStyle(el).color);
  expect(await colorOf(".option-list-reason")).toBe(await colorOf(".option-list-description"));
  expect(await iconOffset(row)).toBeLessThanOrEqual(1);
  // Schmal bricht der Grund zweizeilig um; das Symbol bleibt an der ersten Zeile. Schmal ist das Feld, nicht das Fenster:
  // Bis 640px wäre die Liste ein Blatt in voller Breite (auswahl-blatt.spec.ts). Neu geöffnet, denn die Liste legt sich
  // beim Öffnen an das Feld (#2222)
  const singleLine = (await row.locator(".option-list-reason").boundingBox())!.height;
  const reopenAt = async (width: string) => {
    await field.press("Escape");
    await field.evaluate((button, w) => {
      (button.parentElement as HTMLElement).style.width = w;
    }, width);
    await field.click();
    await expect(optionList).toBeVisible();
  };
  await reopenAt("240px");
  await expect.poll(async () => (await row.locator(".option-list-reason").boundingBox())!.height).toBeGreaterThan(1.5 * singleLine);
  expect(await iconOffset(row)).toBeLessThanOrEqual(1);
  await reopenAt("");
  expect(await axeVerstoesse(page)).toEqual([]);

  // Buchstaben springen zum Eintrag, kein Tastenkürzel der Seite greift („/“ öffnet sonst die Schnellsuche)
  await field.press("/");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(optionList).toBeVisible();

  // Ein gesperrter Eintrag lässt sich ansehen, aber nicht wählen
  await oldOption.click({ force: true });
  await expect(optionList).toBeVisible();
  await expect(field).toHaveText(TAX_TREATMENTS.ig_lieferung.kurz);

  // Esc schließt ohne Übernahme, der Fokus bleibt am Knopf
  await field.press("End");
  await expect(await active()).toHaveAccessibleName(TAX_TREATMENTS.ausfuhr.label);
  await field.press("Escape");
  await expect(optionList).toHaveCount(0);
  await expect(field).toHaveText(TAX_TREATMENTS.ig_lieferung.kurz);
  await expect(field).toBeFocused();

  // Buchstaben öffnen beim passenden Eintrag, Enter übernimmt
  await field.press("s");
  await field.press("t");
  await expect(await active()).toHaveAccessibleName(TAX_TREATMENTS.steuerfrei.label);
  await field.press("Enter");
  await expect(field).toHaveText(TAX_TREATMENTS.steuerfrei.kurz);
  await expect(page.getByLabel("Befreiungsvorschrift", { exact: true })).toBeVisible();
  // Danach ist das Feld gültig; der alte Wert bleibt gesperrt in der Liste
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await field.click();
  await expect(optionList.getByRole("option", { name: igLabel, exact: true })).toHaveAttribute("aria-disabled", "true");
  await field.press("Escape");
  await pickOption(field, kuLabel);

  // Am unteren Rand des Fensters öffnet die Liste nach oben und bleibt ganz im Bild
  await field.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().bottom - window.innerHeight + 24));
  await field.click();
  const listBox = (await optionList.boundingBox())!;
  const buttonBox = (await field.boundingBox())!;
  expect(listBox.y + listBox.height).toBeLessThanOrEqual(buttonBox.y);
  expect(listBox.y).toBeGreaterThanOrEqual(0);
  // Rollt die Seite bei offener Liste, bis unter dem Feld Platz ist, klappt sie nach unten und bleibt im Bild
  await field.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 120));
  await expect.poll(async () => (await optionList.boundingBox())!.y).toBeGreaterThan((await field.boundingBox())!.y);
  const below = (await optionList.boundingBox())!;
  expect(below.y + below.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await field.press("Escape");
  await actor(async (tx) => {
    await tx`update invoices set tax_treatment = 'kleinunternehmer' where id = ${id}`;
  });
});

test("Auswahl Umsatzsteuer: Pfeile über Gruppen mit Umlauf, Bild, Pos1, Leertaste, Alt+Pfeil hoch und Tab", async () => {
  await newDraft(editors[0]);
  const field = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  const active = async () => page.locator(`[id="${await field.getAttribute("aria-activedescendant")}"]`);
  const expectActive = async (treatment: keyof typeof TAX_TREATMENTS) => expect(await active()).toHaveAccessibleName(TAX_TREATMENTS[treatment].label);
  // Als Kleinunternehmer: Inland (kleinunternehmer, nicht_steuerbar, steuerfrei, gesperrt regulaer, bauleistung_13b und steuerfrei_vorsteuer),
  // EU (reverse_charge, eu_sonstige, gesperrt ig_lieferung), außerhalb (drittland, gesperrt ausfuhr)
  await field.focus();
  await field.press("ArrowDown");
  await expectActive("kleinunternehmer");
  await field.press("ArrowDown");
  await expectActive("nicht_steuerbar");
  await field.press("ArrowDown");
  await expectActive("steuerfrei");
  await field.press("End");
  await expectActive("ausfuhr");
  await field.press("ArrowDown");
  await expectActive("kleinunternehmer");
  await field.press("ArrowUp");
  await expectActive("ausfuhr");
  await field.press("PageUp");
  await expectActive("kleinunternehmer");
  await field.press("PageDown");
  await expectActive("ausfuhr");
  await field.press("Home");
  await expectActive("kleinunternehmer");
  await field.press("ArrowDown");
  await field.press("ArrowDown");
  await field.press(" ");
  await expect(field).toHaveText(TAX_TREATMENTS.steuerfrei.kurz);
  await expect(field).toHaveAttribute("aria-expanded", "false");

  await field.press("ArrowUp");
  await expectActive("steuerfrei");
  await field.press("ArrowUp");
  await expectActive("nicht_steuerbar");
  await field.press("ArrowUp");
  await field.press("Alt+ArrowUp");
  await expect(field).toHaveText(TAX_TREATMENTS.kleinunternehmer.kurz);
  await expect(field).toHaveAttribute("aria-expanded", "false");

  // Über gesperrte Einträge und die Gruppengrenze hinweg
  await field.press("Enter");
  for (const treatment of ["nicht_steuerbar", "steuerfrei", "regulaer", "bauleistung_13b", "steuerfrei_vorsteuer", "reverse_charge"] as const) {
    await field.press("ArrowDown");
    await expectActive(treatment);
  }
  await field.press("Tab");
  await expect(field).toHaveText(TAX_TREATMENTS.reverse_charge.kurz);
  await expect(field).not.toBeFocused();
  // Die Leertaste wählt beim Drücken; auch das Loslassen ist abgefangen, sonst löste ein Browser noch einen Klick aus
  expect(await field.evaluate((el) => el.dispatchEvent(new KeyboardEvent("keyup", { key: " ", bubbles: true, cancelable: true })))).toBe(false);
  await pickOption(field, TAX_TREATMENTS.kleinunternehmer.label);
});

test("Auswahl Umsatzsteuer: Fokusring am aktiven Eintrag nur per Tastatur, mit der Maus nur die Tönung", async () => {
  await newDraft(editors[0]);
  const field = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  const optionList = page.getByRole("listbox", { name: "Umsatzsteuer Einträge", exact: true });
  const ring = async () =>
    page.locator(`[id="${await field.getAttribute("aria-activedescendant")}"]`).evaluate((el) => {
      const row = getComputedStyle(el.closest(".combobox-option")!);
      return `${row.outlineStyle} ${row.outlineWidth} ${row.outlineOffset} ${row.boxShadow}`;
    });
  await field.focus();
  await field.press("ArrowDown");
  await field.press("ArrowDown");
  // Wie :focus-visible, nach innen versetzt; kein Balken an einer Seite
  expect(await ring()).toBe("solid 2px -2px none");
  const row = optionList.locator(".combobox-option").filter({ hasText: TAX_TREATMENTS.reverse_charge.label });
  await row.hover();
  await expect(row).toHaveClass(/\bactive\b/);
  expect(await ring()).toMatch(/^none \S+ \S+ none$/);
  await field.press("ArrowDown");
  expect(await ring()).toBe("solid 2px -2px none");
  await field.press("Escape");
  // Mit der Maus geöffnet: kein Ring
  await field.click();
  expect(await ring()).toMatch(/^none \S+ \S+ none$/);
  await field.press("Escape");
});

test("Auswahl Umsatzsteuer: Nach dem Öffnen per Klick ist der gewählte Eintrag ungetönt, ab der ersten Taste getönt mit Ring", async () => {
  await newDraft(editors[0]);
  const field = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  const optionList = page.getByRole("listbox", { name: "Umsatzsteuer Einträge", exact: true });
  const look = async (row?: Locator) =>
    (row ?? page.locator(`[id="${await field.getAttribute("aria-activedescendant")}"]`)).evaluate((el) => {
      const style = getComputedStyle(el.closest(".combobox-option")!);
      return { background: style.backgroundColor, outline: style.outlineStyle };
    });
  const untinted = "rgba(0, 0, 0, 0)";
  // Per Klick geöffnet steht die Liste beim gewählten Eintrag: Haken und Fettdruck zeigen ihn, keine Tönung wie in der Combobox
  await field.click();
  await expect(optionList).toBeVisible();
  const selectedRow = optionList.locator(".combobox-option.selected");
  await expect(selectedRow).toHaveClass(/\bactive\b/);
  expect(await look(selectedRow)).toEqual({ background: untinted, outline: "none" });
  // Die erste Taste tönt den aktiven Eintrag und gibt ihm den Fokusring
  await field.press("ArrowDown");
  const keyboard = await look();
  expect(keyboard.background).not.toBe(untinted);
  expect(keyboard.outline).toBe("solid");
  // Bewegt sich danach die Maus neben den Zeilen, endet der Ring, die Tönung bleibt: Enter übernähme die Zeile
  const box = (await field.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await page.mouse.move(box.x + 30, box.y + box.height / 2);
  expect((await look()).background).not.toBe(untinted);
  // Die Fläche beim Überfahren bleibt, und der überfahrene Eintrag bleibt getönt, wenn die Maus die Liste verlässt:
  // Enter und Tab übernähmen ihn
  const hovered = optionList.locator(".combobox-option").filter({ hasText: TAX_TREATMENTS.steuerfrei.label });
  await hovered.hover();
  expect((await look(hovered)).background).not.toBe(untinted);
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await expect(hovered).toHaveClass(/\bactive\b/);
  expect((await look(hovered)).background).not.toBe(untinted);
  await field.press("Escape");
  // Per Tastatur geöffnet: getönt wie bisher
  await field.press("ArrowDown");
  await expect(optionList).toBeVisible();
  expect((await look()).background).not.toBe(untinted);
  await field.press("Escape");
});

test("Combobox Kunde: Fokusring am aktiven Treffer nur per Tastatur, nicht nach dem Öffnen per Klick", async () => {
  await newDraft(editors[0]);
  const field = page.getByRole("combobox", { name: "Kunde", exact: true });
  const ring = async () =>
    page
      .locator(`[id="${await field.getAttribute("aria-activedescendant")}"]`)
      .evaluate((el) => getComputedStyle(el.closest(".combobox-option")!).outlineStyle);
  // Mit gewähltem Kunden öffnet ein Klick die Liste beim Kunden: aktiv, aber nur getönt
  await field.click();
  await expect(field).toHaveAttribute("aria-expanded", "true");
  await expect(field).toHaveAttribute("aria-activedescendant", /.+/);
  expect(await ring()).toBe("none");
  // Noch ohne Taste ist der aktive Treffer der gewählte Kunde (fett) und ungetönt: Getönt ist nur, was die Maus überfährt
  const backgroundOf = (id: string) => page.locator(`[id="${id}"]`).evaluate((el) => getComputedStyle(el.closest(".combobox-option")!).backgroundColor);
  // Zeilen der Liste samt der Aktion in der Fußzeile („Neuen Kunden anlegen“): Mit einem Kunden ist sie die zweite Zeile
  const rows = page.locator(".combobox-popup .combobox-option");
  expect(await rows.count()).toBeGreaterThan(1);
  const selected = (await field.getAttribute("aria-activedescendant"))!;
  const neighborId = (await rows.evaluateAll((total, active) => total.map((row) => row.id).filter((id) => id !== active), selected))[0]!;
  await page.locator(`[id="${neighborId}"]`).hover();
  expect(await backgroundOf(selected)).toBe("rgba(0, 0, 0, 0)");
  expect(await backgroundOf(neighborId)).not.toBe("rgba(0, 0, 0, 0)");
  await field.press("ArrowDown");
  expect(await ring()).toBe("solid");
  // Überfährt die Maus einen anderen Treffer, bleibt der aktive bei der Tastatur (#359) und behält den Ring: Er zeigt, was
  // Enter übernimmt, die überfahrene Zeile ist nur getönt
  const activeId = await field.getAttribute("aria-activedescendant");
  const otherId = (await rows.evaluateAll((total, active) => total.map((row) => row.id).filter((id) => id !== active), activeId))[0];
  await page.locator(`[id="${otherId}"]`).hover();
  await expect(field).toHaveAttribute("aria-activedescendant", activeId!);
  expect(await ring()).toBe("solid");
  expect(await page.locator(`[id="${otherId}"]`).evaluate((el) => getComputedStyle(el.closest(".combobox-option")!).outlineStyle)).toBe("none");
  await field.press("Escape");
  // Nach dem Tippen ist der erste Treffer aktiv; ein Klick in den Text, um sich zu korrigieren, lässt ihn markiert
  await field.click();
  await field.press("End");
  await page.keyboard.type("x");
  await page.keyboard.press("Backspace");
  expect(await ring()).toBe("solid");
  await field.click({ position: { x: 20, y: 10 } });
  expect(await ring()).toBe("solid");
  await field.press("Escape");
  // Tab verlässt das Feld und übernimmt nie eine Zeile, über der nur die Maus stand: Der Kunde bleibt
  const customer = await field.inputValue();
  await page.getByRole("heading", { level: 1 }).click();
  await field.click();
  const strangerId = (
    await rows.evaluateAll((total, active) => total.map((row) => row.id).filter((id) => id !== active), await field.getAttribute("aria-activedescendant"))
  )[0];
  await page.locator(`[id="${strangerId}"]`).hover();
  await field.press("Tab");
  await expect(field).toHaveValue(customer);
});

test("Auswahl Umsatzsteuer: Rollt die Liste per Tastatur unter dem ruhenden Zeiger, bleiben aktiver Eintrag und Fokusring bei der Tastatur (Safari)", async () => {
  await newDraft(editors[0]);
  const field = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  const optionList = page.getByRole("listbox", { name: "Umsatzsteuer Einträge", exact: true });
  const active = async () => page.locator(`[id="${await field.getAttribute("aria-activedescendant")}"]`);
  const ring = async () => (await active()).evaluate((el) => getComputedStyle(el.closest(".combobox-option")!).outlineStyle);
  await field.click();
  const row = optionList.locator(".combobox-option").filter({ hasText: TAX_TREATMENTS.steuerfrei.label });
  await row.hover();
  await expect(row).toHaveClass(/\bactive\b/);
  const rect = (await row.boundingBox())!;
  const pointer = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  await field.press("ArrowDown");
  await field.press("ArrowDown");
  await expect(await active()).toHaveAccessibleName(TAX_TREATMENTS.bauleistung_13b.label);
  // Safari (WebKit) meldet nach dem Rollen der Liste ein mousemove an der Stelle des ruhenden Zeigers, ohne dass sich
  // die Maus bewegt hat; hier nachgestellt, weil die CI nur Chromium hat
  await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)!.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true })),
    pointer,
  );
  expect(await ring()).toBe("solid");
  await expect(await active()).toHaveAccessibleName(TAX_TREATMENTS.bauleistung_13b.label);
  await field.press("Escape");
});

test("Auswahl Umsatzsteuer: Klick auf den Feldnamen fokussiert nur, die Fläche daneben tut nichts (DESIGN.md, Field)", async () => {
  await newDraft(editors[0]);
  const field = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  const fieldName = page.locator(".field-label", { hasText: /^Umsatzsteuer$/ });
  await page.getByRole("heading", { level: 1 }).click();
  // Der Feldname fokussiert wie jedes Label; die Liste öffnet erst ein Klick aufs Feld selbst
  await fieldName.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("aria-expanded", "false");
  // Die leere Fläche rechts vom Feldnamen gehört nicht zum Feld
  await page.getByRole("heading", { level: 1 }).click();
  await field.scrollIntoViewIfNeeded();
  const box = (await field.boundingBox())!;
  const name = (await fieldName.boundingBox())!;
  const point = { x: box.x + box.width - 20, y: name.y + name.height / 2 };
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, point)).toBe("field");
  await page.mouse.click(point.x, point.y);
  await expect(field).not.toBeFocused();
  await expect(field).toHaveAttribute("aria-expanded", "false");
  // Ist der Knopf gesperrt, etwa während des Speicherns, zählt der Klick aufs Label nicht: Danach öffnet der erste Klick
  await field.evaluate((button: HTMLButtonElement) => (button.disabled = true));
  // Playwright hält das Label eines gesperrten Felds selbst für gesperrt; der Browser liefert den Klick trotzdem
  await fieldName.click({ force: true });
  await field.evaluate((button: HTMLButtonElement) => (button.disabled = false));
  await field.click();
  await expect(field).toHaveAttribute("aria-expanded", "true");
  await field.press("Escape");
});

test("Auswahl Umsatzsteuer: Steht das Feld unten und der gewählte Eintrag weit unten in der Liste, rollt nur die Liste, nicht die Seite", async () => {
  await newDraft(editors[0]);
  const field = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  const popup = page.locator(".select .combobox-popup");
  await pickOption(field, TAX_TREATMENTS.drittland.label);
  try {
    await field.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().bottom - window.innerHeight + 24));
    const scrollY = await page.evaluate(() => window.scrollY);
    await field.click();
    await expect(popup).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    // Die Liste öffnet nach oben, der gewählte Eintrag steht sichtbar darin
    const list = (await popup.boundingBox())!;
    expect(list.y + list.height).toBeLessThanOrEqual((await field.boundingBox())!.y);
    const active = page.locator(`[id="${await field.getAttribute("aria-activedescendant")}"]`);
    await expect(active).toHaveAccessibleName(TAX_TREATMENTS.drittland.label);
    await expect(active).toBeInViewport();
    await field.press("Escape");
  } finally {
    await pickOption(field, TAX_TREATMENTS.kleinunternehmer.label);
  }
});

test("Auswahl Umsatzsteuer: Ändert sich die Fensterhöhe bei offener Liste, gilt ihre neue Höchsthöhe", async () => {
  await newDraft(editors[0]);
  const field = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  const popup = page.locator(".select .combobox-popup");
  try {
    await field.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 80));
    await field.click();
    await expect(popup).toBeVisible();
    // Etwa ein Handy, das man dreht: höchstens 70dvh (styles.css), nicht die Grenze vom Öffnen
    await page.setViewportSize({ width: 1440, height: 560 });
    await expect.poll(async () => (await popup.boundingBox())!.height).toBeLessThanOrEqual(0.7 * 560 + 1);
    await field.press("Escape");
  } finally {
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
});

test("Auswahl Umsatzsteuer: Am Handy bleibt keine getippte Zeile markiert, nur die aktive", async ({ browser }) => {
  // Touch ohne Maus: Der Browser meldet hover: none, hält :hover aber an der zuletzt getippten Stelle fest. Das erzwungene
  // :hover steht für diesen Rest; markieren darf dann nur die aktive Zeile
  const mobile = await browser.newContext({ ...MOBILE_CONTEXT, storageState: await page.context().storageState() });
  try {
    const mobilePage = await mobile.newPage();
    await gehe(mobilePage, new URL(editors[0].route, page.url()).href);
    await steuerOeffnen(editors[0], mobilePage);
    const field = mobilePage.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
    await field.click();
    const row = mobilePage
      .getByRole("listbox", { name: "Umsatzsteuer Einträge", exact: true })
      .locator(".combobox-option")
      .filter({ hasText: TAX_TREATMENTS.eu_sonstige.label });
    await expect(row).not.toHaveClass(/\bactive\b/);
    const id = await row.getByRole("option").getAttribute("id");
    const cdp = await mobile.newCDPSession(mobilePage);
    const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
    await cdp.send("CSS.enable");
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: `.combobox-option:has([id="${id}"])` });
    await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["hover"] });
    expect(await row.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    await field.press("Escape");
  } finally {
    await mobile.close();
  }
});

test("Auswahl Umsatzsteuer: Ein rollender Bereich schneidet die Liste nicht ab, sie steht ganz im Fenster (#2222)", async () => {
  await newDraft(editors[0]);
  const field = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  const popup = page.locator(".select .combobox-popup");
  // Wie die Spalte Gestaltung der Vorschau: ein Bereich, der selbst rollt und kürzer ist als das Fenster
  const area = await field.evaluate((el) => {
    const stack = el.closest(".stack")!.parentElement!;
    Object.assign(stack.style, { maxHeight: "360px", overflowY: "auto" });
    stack.scrollIntoView({ block: "center" });
    stack.scrollTop += el.getBoundingClientRect().top - stack.getBoundingClientRect().top - 40;
    return { top: stack.getBoundingClientRect().top, bottom: stack.getBoundingClientRect().bottom };
  });
  await field.click();
  await expect(popup).toBeVisible();
  const position = (await popup.boundingBox())!;
  const fenster = await page.evaluate(() => window.innerHeight);
  // In der obersten Ebene: über den Rand des Bereichs hinaus, aber ganz im Fenster und an beiden Kanten wirklich die Liste
  expect(position.y < area.top || position.y + position.height > area.bottom + 1).toBe(true);
  expect(position.y).toBeGreaterThanOrEqual(0);
  expect(position.y + position.height).toBeLessThanOrEqual(fenster);
  for (const y of [position.y + 3, position.y + position.height - 3]) {
    expect(await popup.evaluate((el, [px, py]) => el.contains(document.elementFromPoint(px!, py!)), [position.x + position.width / 2, y])).toBe(true);
  }
  await field.press("Escape");
});

test("Auswahl Umsatzsteuer: axe bei offener Liste auch dunkel und am Handy", async () => {
  const cases = [
    { mode: "dunkel", size: { width: 1440, height: 1000 } },
    { mode: "hell", size: HANDY },
    { mode: "dunkel", size: HANDY },
  ] as const;
  try {
    for (const { mode, size } of cases) {
      await test.step(`${mode}, ${size.width}px`, async () => {
        await page.setViewportSize(size);
        await page.evaluate((m) => localStorage.setItem("haben-modus", m), mode);
        await newDraft(editors[0]);
        await expect(page.locator("html")).toHaveAttribute("data-mode", mode === "dunkel" ? "dark" : "light");
        const field = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
        await field.click();
        await expect(page.getByRole("listbox", { name: "Umsatzsteuer Einträge", exact: true })).toBeVisible();
        expect(await axeVerstoesse(page)).toEqual([]);
        await field.press("Escape");
      });
    }
  } finally {
    await page.evaluate(() => localStorage.setItem("haben-modus", "hell"));
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
});

test("Auswahl Umsatzsteuer: Klick daneben schließt die Liste, auch wenn der Klick den Knopf nicht fokussiert (Safari)", async () => {
  await newDraft(editors[0]);
  const field = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  // Safari am Mac und auf dem iPhone fokussieren Knöpfe beim Klick nicht (DocumentPreview.tsx); so ein Klick, ohne Fokus
  await field.dispatchEvent("click");
  await expect(field).toHaveAttribute("aria-expanded", "true");
  // Die Auswahl holt sich den Fokus selbst, damit Tasten und Blur sie erreichen
  await expect(field).toBeFocused();
  // Tipp daneben auf etwas, das keinen Fokus nimmt: iOS meldet dann kein blur, nur pointerdown
  await page.getByRole("heading", { level: 1 }).dispatchEvent("pointerdown");
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("listbox", { name: "Umsatzsteuer Einträge", exact: true })).toHaveCount(0);
  // Klick daneben auf die Überschrift der Seite, wie bei <select>
  await field.dispatchEvent("click");
  await page.getByRole("heading", { level: 1 }).click();
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("listbox", { name: "Umsatzsteuer Einträge", exact: true })).toHaveCount(0);
});

test("Auswahl Umsatzsteuer: denselben Eintrag noch einmal wählen behält die Befreiungsvorschrift", async () => {
  await newDraft(editors[0]);
  const field = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  await pickOption(field, TAX_TREATMENTS.steuerfrei.label);
  const provisionField = page.getByLabel("Befreiungsvorschrift", { exact: true });
  await pickOption(provisionField, "Unterricht und Bildung");
  // Wie bei <select> ist das keine Änderung: Vorschrift und Hinweis bleiben, per Maus und per Enter
  await pickOption(field, TAX_TREATMENTS.steuerfrei.label);
  await expect(provisionField).toContainText("Unterricht und Bildung");
  await field.press("Enter");
  await field.press("Enter");
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await expect(provisionField).toContainText("Unterricht und Bildung");
  await pickOption(field, TAX_TREATMENTS.kleinunternehmer.label);
});
