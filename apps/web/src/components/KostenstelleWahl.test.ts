import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KostenstelleWahl, kostenstellenEintraege } from "./KostenstelleWahl.tsx";

const stelle = (id: string, extra: object = {}) => ({ id, dimension: "kost1" as const, code: id, name: `Bereich ${id}`, archivedAt: null, ...extra });

describe("Auswahl der Kostenstelle", () => {
  it("nennt die Sphäre als zweite Zeile, das geschlossene Feld bleibt beim Namen (#3325)", () => {
    const stellen = [stelle("1", { sphaerenText: "Ideeller Bereich" }), stelle("A", { sphaerenText: "Ohne Sphäre" })];
    expect(kostenstellenEintraege(stellen, "", "kost1")).toEqual([
      { value: "", label: "Ohne Kostenstelle" },
      { value: "1", label: "1 Bereich 1", description: "Ideeller Bereich" },
      { value: "A", label: "A Bereich A", description: "Ohne Sphäre" },
    ]);
    const html = renderToStaticMarkup(createElement(KostenstelleWahl, { kostenstellen: stellen, value: "1", onChange: () => {} }));
    expect(html).toContain("1 Bereich 1");
    expect(html).not.toContain("Ideeller Bereich");
  });

  it("lässt die zweite Zeile ohne Sphären weg", () => {
    expect(kostenstellenEintraege([stelle("A")], "", "kost1")[1]).toEqual({ value: "A", label: "A Bereich A" });
  });

  it("zeigt eine archivierte nur, solange sie gewählt ist, und ohne Kostenstellen kein Feld", () => {
    const html = (value: string) =>
      renderToStaticMarkup(createElement(KostenstelleWahl, { kostenstellen: [stelle("A", { archivedAt: "2026-01-01" })], value, onChange: () => {} }));
    expect(html("A")).toContain("A Bereich A (archiviert)");
    expect(html("")).toBe("");
  });
});
