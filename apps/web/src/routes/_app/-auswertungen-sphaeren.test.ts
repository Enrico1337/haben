import { sphaerenGruppe } from "@haben/core";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SphaerenAnsicht } from "./-auswertungen-sphaeren.tsx";

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => async () => {},
  Link: ({ children, to, search, hash }: { children: ReactNode; to: string; search: Record<string, string>; hash?: string }) =>
    createElement("a", { href: `${to}?${new URLSearchParams(search)}${hash ? `#${hash}` : ""}` }, children),
}));

function ansicht(ertrag: number, aufwand: number, monat?: number) {
  const gruppe = sphaerenGruppe("9", new Map([["9", "sammelposten"]] as const));
  const sammelposten = { gruppe, name: "Sammelposten", ertrag, aufwand, ergebnis: ertrag - aufwand };
  return renderToStaticMarkup(
    createElement(SphaerenAnsicht, {
      jahr: 2025,
      wj: { beginnMonat: 7 },
      monat,
      seite: 1,
      data: {
        gruppen: [{ gruppe: "ohneSphaere", name: "KOST1 ohne Sphäre", ertrag: 0, aufwand: 50_00, ergebnis: -50_00 }, sammelposten],
        gesamt: { ertrag, aufwand: aufwand + 50_00, ergebnis: sammelposten.ergebnis - 50_00 },
        buchungen: [],
        weitere: false,
      },
    }),
  ).replaceAll("\u00a0", " ");
}

describe("Sammelposten im Sphärenbericht (#3649)", () => {
  it("verlinkt bei 200 € Verwaltungskosten auf KOST1 9 die Buchungen des gewählten Wirtschaftsjahrs (#497)", () => {
    const html = ansicht(0, 200_00);
    expect(html).toContain("Der Saldo des Sammelpostens beträgt -200,00 €.");
    expect(html).toContain('href="/auswertungen?jahr=2025&amp;sphaeren=ja&amp;gruppe=sammelposten#kost1-einzelbuchungen"');
  });

  it("zeigt auch einen positiven Restsaldo mit dem genauen Betrag", () => {
    expect(ansicht(200_01, 200_00)).toContain("Der Saldo des Sammelpostens beträgt 0,01 €.");
  });

  it("bleibt bei ausgeglichenem Sammelposten trotz anderer Buchungen ohne Hinweis", () => {
    expect(ansicht(200_00, 200_00)).not.toContain('role="note"');
  });

  it("zeigt den Jahreshinweis auch im letzten Einzelmonat nicht", () => {
    expect(ansicht(0, 200_00, 6)).not.toContain('role="note"');
  });
});
