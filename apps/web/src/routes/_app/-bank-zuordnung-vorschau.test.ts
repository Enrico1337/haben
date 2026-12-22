import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Die Seiten eines Belegs lädt erst der Browser
vi.mock("../../server/functions/belegseiten.ts", () => ({ getBelegSeiten: vi.fn(), getBelegSeitentext: vi.fn() }));
// Die Überblendung rendert als Portal erst im Browser; hier nur Titel, Unterzeile und Inhalt
vi.mock("../../components/PreviewDialog.tsx", () => ({
  PreviewDialog: ({ label, caption, children }: { label: string; caption: ReactNode; children: ReactNode }) =>
    createElement("div", { "data-label": label }, createElement("span", { className: "caption" }, caption), children),
}));
// „Öffnen“ kommt erst im Browser in die Leiste (`createToolbar`); hier steht es mit derselben Adresse hinter der Ansicht
vi.mock("../../components/Belegansicht.tsx", async (original) => {
  const echt = await original<typeof import("../../components/Belegansicht.tsx")>();
  const { createElement: element, Fragment } = await import("react");
  return {
    ...echt,
    Belegansicht: (props: Parameters<typeof echt.Belegansicht>[0]) =>
      element(Fragment, null, element(echt.Belegansicht, props), element(echt.Oeffnen, { oeffnen: props.oeffnen, eng: false })),
  };
});
import type { Allocation } from "./-bank-daten.ts";
import { vorschauZiel, ZuordnungVorschau } from "./-bank-zuordnung-vorschau.tsx";

const zuordnung = (z: Partial<Allocation>) =>
  ({
    id: "a1",
    kind: "invoice",
    amount: 11_900,
    reversed: false,
    splitId: null,
    invoiceId: null,
    invoiceNumber: null,
    documentId: null,
    documentMimeType: null,
    documentFilename: null,
    ...z,
  }) as Allocation;

const vorschau = (a: Allocation, titel: string) =>
  renderToStaticMarkup(createElement(ZuordnungVorschau, { offen: { ziel: vorschauZiel(a)!, titel, knopf: {} as HTMLButtonElement }, onClose: () => {} }));

describe("Vorschau unter „Zugeordnet“ zeigt das richtige Ziel (#2187, Review)", () => {
  it("Rechnung: das gespeicherte PDF der Rechnung, nicht ein Beleg", () => {
    const html = vorschau(zuordnung({ kind: "invoice", invoiceId: "r7", invoiceNumber: "RE-2026-0042" }), "Rechnung RE-2026-0042");
    expect(html).toContain("Gespeichertes PDF");
    expect(html).toContain('href="/api/rechnung/r7/pdf"');
    expect(html).not.toContain("/api/beleg/");
  });

  it("Rechnung geht vor, auch wenn die Zuordnung zugleich einen Beleg nennt", () => {
    const html = vorschau(zuordnung({ invoiceId: "r7", documentId: "b3", documentMimeType: "image/png", documentFilename: "x.png" }), "Rechnung RE-2026-0042");
    expect(html).toContain('href="/api/rechnung/r7/pdf"');
    expect(html).not.toContain("/api/beleg/b3");
  });

  it("Beleg: die Datei des Belegs mit Dateiname als Unterzeile", () => {
    const html = vorschau(
      zuordnung({ kind: "document", documentId: "b3", documentMimeType: "image/png", documentFilename: "quittung-7.png" }),
      "Beleg Werkzeug Kontor KG (WK-88213)",
    );
    expect(html).toContain('<span class="caption">quittung-7.png</span>');
    // Das Bild zeigt erst im Browser der Viewer; vom Server steht die Belegansicht da, „Öffnen“ zur Datei am Ende der Leiste
    expect(html).toContain('<div class="beleg-ansicht">');
    expect(html).toContain('href="/api/beleg/b3"');
  });
});
