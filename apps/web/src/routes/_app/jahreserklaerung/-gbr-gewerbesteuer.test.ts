import { describe, expect, it, vi } from "vitest";

vi.mock("../../../server/functions/gbr.ts", () => ({ saveGbrGewerbesteuerFn: vi.fn(), getGbrGewstCsv: vi.fn() }));
vi.mock("../../../server/functions/annual.ts", () => ({ fileAnnualElsewhere: vi.fn() }));
vi.mock("../../../server/functions/eric.ts", () => ({ getElsterAuftrag: vi.fn() }));

import { erklaerungText, gewstFehler, gewstSpalte, kuerzungenHinweis } from "./-gbr-gewerbesteuer.tsx";

/* Texte und Prüfungen der Gewerbesteuer der gewerblichen GbR (#2542) */

describe("Gewerbesteuer der GbR: Erklärungspflicht", () => {
  it("nennt den Gewerbeertrag vor Gewerbeverlust und Freibetrag, nicht die Zeile nach dem Freibetrag", () => {
    expect(erklaerungText(2025, { ertragVorVerlust: 4_000_000, erklaerungsgruende: ["gewerbeertrag"] })).toBe(
      "Die Gewerbesteuererklärung ist abzugeben: Gewerbeertrag vor Gewerbeverlust und Freibetrag 40.000,00 €, mehr als 24.500 € (§ 25 Abs. 1 Nr. 1 GewStDV).",
    );
  });

  it("mit festgestelltem Gewerbeverlust des Vorjahres auch unter 24.500 €", () => {
    expect(erklaerungText(2025, { ertragVorVerlust: 2_000_000, erklaerungsgruende: ["fehlbetrag"] })).toBe(
      "Die Gewerbesteuererklärung ist abzugeben: Gewerbeverlust zum 31.12.2024 festgestellt (§ 25 Abs. 1 Nr. 6 GewStDV).",
    );
  });

  it("ein Vorschlag aus dem Vorjahr belegt keinen festgestellten Fehlbetrag", () => {
    const hinweis = erklaerungText(2026, { ertragVorVerlust: 0, erklaerungsgruende: ["fehlbetrag"] }, true);
    expect(hinweis).toContain("laut Vorschlag");
    expect(hinweis).toContain("Feststellungsbescheid");
    expect(hinweis).not.toContain("31.12.2025 festgestellt");
  });

  it("ohne Grund nur auf Verlangen des Finanzamts, bei einem Verlust zur Feststellung", () => {
    expect(erklaerungText(2025, { ertragVorVerlust: -500_000, erklaerungsgruende: [] })).toContain(
      "Gewerbeertrag vor Gewerbeverlust und Freibetrag -5.000,00 €, nicht mehr als 24.500 €, und kein Gewerbeverlust zum 31.12.2024",
    );
  });
});

describe("Gewerbesteuer der GbR: Eingaben", () => {
  it("Hebesatz genau am Mindesthebesatz ist gültig", () => {
    const felder = { verlustvortrag: "", kuerzungen: "" };
    expect(gewstFehler(2025, { ...felder, hebesatz: "200" }).hebesatz).toBeNull();
    expect(gewstFehler(2027, { ...felder, hebesatz: "280" }).hebesatz).toBeNull();
  });

  const gueltig = { hebesatz: "400", verlustvortrag: "", kuerzungen: "" };

  it("dieselben Grenzen wie der Server: Hebesatz höchstens 1.500 %, Beträge höchstens 1 Mrd. €", () => {
    expect(gewstFehler(2025, gueltig)).toEqual({ hebesatz: null, verlustvortrag: null, kuerzungen: null, gewstBescheid: null });
    expect(gewstFehler(2025, { ...gueltig, hebesatz: "1500" }).hebesatz).toBeNull();
    expect(gewstFehler(2025, { ...gueltig, hebesatz: "1501" }).hebesatz).toBe("Hebesatz bitte prüfen: höchstens 1500 %.");
    expect(gewstFehler(2025, { ...gueltig, hebesatz: "199" }).hebesatz).toBe("Der Hebesatz beträgt 2025 mindestens 200 %.");
    expect(gewstFehler(2027, { ...gueltig, hebesatz: "279" }).hebesatz).toBe("Der Hebesatz beträgt 2027 mindestens 280 %.");
    expect(gewstFehler(2025, { ...gueltig, verlustvortrag: "1.000.000.000,00" }).verlustvortrag).toBeNull();
    expect(gewstFehler(2025, { ...gueltig, kuerzungen: "1.000.000.000,01" }).kuerzungen).toBe("Betrag zu groß.");
    expect(gewstFehler(2025, { ...gueltig, kuerzungen: "-1,00" }).kuerzungen).toBe("Betrag in Euro, nicht negativ, etwa 1.200,00.");
  });

  it("Hinweis zu den Kürzungen nach § 9 Nr. 1 GewStG je Jahr", () => {
    expect(kuerzungenHinweis(2025)).toContain("als Betriebsausgabe gebuchte Grundsteuer");
    expect(kuerzungenHinweis(2024)).toContain("vor 2025 eine andere Kürzung (§ 9 Nr. 1 GewStG in der bis 2024 geltenden Fassung)");
    expect(kuerzungenHinweis(2024)).not.toContain("Grundsteuer");
  });
});

// #2542, § 35 Abs. 2 Satz 1 EStG: tatsächlich zu zahlende Gewerbesteuer laut Bescheid
describe("Gewerbesteuer der GbR: tatsächlich zu zahlen", () => {
  it("prüft den Betrag laut Bescheid wie die anderen Beträge, leer heißt ohne Bescheid", () => {
    const felder = { hebesatz: "400", verlustvortrag: "", kuerzungen: "" };
    expect(gewstFehler(2025, { ...felder, gewstBescheid: "" }).gewstBescheid).toBeNull();
    expect(gewstFehler(2025, { ...felder, gewstBescheid: "4.760,00" }).gewstBescheid).toBeNull();
    expect(gewstFehler(2025, { ...felder, gewstBescheid: "-1" }).gewstBescheid).toBe("Betrag in Euro, nicht negativ, etwa 1.200,00.");
  });

  it("beschriftet die Spalte nach der Herkunft des Betrags", () => {
    expect(gewstSpalte("bescheid")).toBe("Gewerbesteuer laut Bescheid");
    expect(gewstSpalte("rechnung")).toBe("Gewerbesteuer laut Rechnung von Haben, kein Bescheid eingetragen");
  });
});
