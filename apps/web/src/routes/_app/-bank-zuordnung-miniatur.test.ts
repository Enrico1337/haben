import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../server/functions/belegseiten.ts", () => ({ getBelegSeiten: vi.fn(), getBelegSeitentext: vi.fn() }));
import type { Allocation } from "./-bank-daten.ts";
import { DocumentThumbnail, linkedDocument } from "./-bank-zuordnung-miniatur.tsx";
import type { Zuordnung } from "./-bank-zuordnung-zustand.ts";

const posten = (type: string, id: string) => ({ type, id, number: `N-${id}`, partyName: "Funknetz AG" });
const zuordnung = (a: Partial<Allocation>) => ({ id: "a", reversed: false, invoiceId: null, documentId: null, ...a }) as Allocation;
const z = (target: unknown, allocations: Allocation[] = [], dauerbelege: unknown[] = []) =>
  ({ detail: { allocations, dauerbelege }, rest: { target } }) as unknown as Zuordnung;

describe("Beleg zum Umsatz im Panel", () => {
  it("ist der gewählte Posten; eine Voranmeldung hat keinen", () => {
    expect(linkedDocument(z(posten("invoice", "r")), false)).toEqual({ ziel: { art: "rechnung", id: "r" }, titel: "Rechnung N-r" });
    expect(linkedDocument(z(posten("document", "b")), false)?.titel).toBe("Beleg N-b");
    expect(linkedDocument(z(posten("ustva", "u")), false)).toBeNull();
  });

  it("steht ein Vorschlag allein da, der erste Dauerbeleg, der sich hier buchen lässt", () => {
    const dauerbelege = [
      { selfAssessed: true, item: posten("document", "eu") },
      { selfAssessed: false, item: posten("document", "miete") },
    ];
    expect(linkedDocument(z(posten("invoice", "r"), [], dauerbelege), true)?.titel).toBe("Beleg N-miete");
  });

  it("sonst der zuletzt zugeordnete, nie ein aufgehobener", () => {
    const allocations = [
      zuordnung({ invoiceId: "r1", invoiceNumber: "1" }),
      zuordnung({ invoiceId: "r2", invoiceNumber: "2" }),
      zuordnung({ invoiceId: "r3", reversed: true }),
    ];
    expect(linkedDocument(z(null, allocations), false)).toEqual({ ziel: { art: "rechnung", id: "r2" }, titel: "Rechnung 2" });
    expect(linkedDocument(z(null), false)).toBeNull();
  });

  it("zeigt die Rechnung lesbar groß, den Beleg als erste Seite, ohne Beleg nur das Symbol", () => {
    const bild = (preview: Parameters<typeof DocumentThumbnail>[0]["preview"]) => renderToStaticMarkup(createElement(DocumentThumbnail, { preview }));
    const rechnung = bild({ ziel: { art: "rechnung", id: "r" }, titel: "Rechnung 1" });
    expect(rechnung).toContain('src="/api/vorschaubild/rechnung/r?gross"');
    expect(rechnung).toContain('aria-label="Vorschau: Rechnung 1"');
    expect(bild({ ziel: { art: "beleg", id: "b", mimeType: "", filename: "" }, titel: "Beleg 1" })).toContain("/api/belegseite/b/1?breite=1000");
    expect(bild(null)).toContain("Kein Beleg gewählt");
    expect(bild(null)).not.toContain("<button");
  });
});
