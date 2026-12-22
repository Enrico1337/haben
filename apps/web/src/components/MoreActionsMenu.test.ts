import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type ActionMenuItem, MenuPunkte, MoreActionsMenu } from "./MoreActionsMenu.tsx";

const punkte = (items: ActionMenuItem[]) => renderToStaticMarkup(createElement(MenuPunkte, { items, schliessen: () => {} }));
const knopf = (props: Partial<Parameters<typeof MoreActionsMenu>[0]>) => renderToStaticMarkup(createElement(MoreActionsMenu, { items: [], ...props }));

describe("MoreActionsMenu", () => {
  it("Filter im Menü sagen, ob sie gelten; Aktionen bleiben einfache Punkte", () => {
    const html = punkte([
      { key: "a", label: "Offen", checked: true, radio: true },
      { key: "b", label: "Alle", checked: false, radio: true },
      { key: "c", label: "Zugänge", checked: true },
      { key: "d", label: "Aufteilen" },
    ]);
    expect(html.match(/role="[a-z]+"( aria-checked="[a-z]+")?/g)).toEqual([
      'role="menuitemradio" aria-checked="true"',
      'role="menuitemradio" aria-checked="false"',
      'role="menuitemcheckbox" aria-checked="true"',
      'role="menuitem"',
    ]);
  });

  it("nennt den Auslöser nach seinem Text, mit `label` davor und ohne beides „Weitere Aktionen“", () => {
    expect(knopf({ text: "Konto verbinden" })).not.toContain("aria-label");
    expect(knopf({ text: "Offen · 9", label: "Filter" })).toContain('aria-label="Filter: Offen · 9"');
    expect(knopf({ label: "Aktionen für Girokonto" })).toContain('aria-label="Aktionen für Girokonto"');
    expect(knopf({})).toContain('aria-label="Weitere Aktionen"');
  });
});
