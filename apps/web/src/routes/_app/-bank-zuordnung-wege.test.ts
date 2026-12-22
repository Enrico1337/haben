import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./-bank-zuordnung-rest.tsx", () => ({ RestAktionen: () => null }));
vi.mock("./-bank-wiederzuordnung.tsx", () => ({ ReassignmentField: () => null }));
import { HauptAktion, useWege } from "./-bank-zuordnung-wege.tsx";
import type { Zuordnung } from "./-bank-zuordnung-zustand.ts";

type Stand = { mode?: string; best?: object | null; open?: number; gegenumsatz?: boolean; rest?: boolean };
const zuordnung = ({ mode = "other", best = null, open = -100_00, gegenumsatz = false, rest = false }: Stand) =>
  ({
    tx: { id: "t", amount: -100_00, open, purpose: "" },
    busy: false,
    run: vi.fn(),
    aufrufe: { sucheDublettenOriginaleFn: vi.fn() },
    wahl: { mode, best, setMode: vi.fn() },
    rest: { target: null, angebot: { restKinds: rest ? ["skonto"] : [] } },
    detail: { sammelrechnung: null, neutralization: { candidates: gegenumsatz ? [{ id: "g" }] : [] } },
  }) as unknown as Zuordnung;

let ergebnis: ReturnType<typeof useWege>;
function Probe({ stand, vorschlag }: { stand: Stand; vorschlag: boolean }) {
  ergebnis = useWege(zuordnung(stand), vorschlag, () => {});
  return null;
}
const wege = (stand: Stand, vorschlag = false) => {
  renderToStaticMarkup(createElement(Probe, { stand, vorschlag }));
  return { nurVorschlag: ergebnis.nurVorschlag, punkte: ergebnis.punkte.map((p) => p.label) };
};

describe("Wege am Hauptknopf", () => {
  it("bieten alles außer dem, was gerade gilt", () => {
    expect(wege({ mode: "best", best: {} }).punkte).toEqual(["Rechnung oder Beleg wählen", "Direkt buchen", "Aufteilen", "Als Dublette markieren"]);
    expect(wege({ mode: "direct", best: {} }).punkte).toEqual(["Zurück zum Vorschlag", "Rechnung oder Beleg wählen", "Aufteilen", "Als Dublette markieren"]);
    expect(wege({ mode: "other" }).punkte).toEqual(["Direkt buchen", "Aufteilen", "Als Dublette markieren"]);
  });

  it("nennen Ausbuchen und Verrechnen nur, wenn es etwas dafür gibt, und eine Dublette nur bei ganz offenem Umsatz", () => {
    expect(wege({ gegenumsatz: true, rest: true, open: -40_00 }).punkte).toEqual([
      "Direkt buchen",
      "Aufteilen",
      "Rest ausbuchen",
      "Mit Gegenumsatz verrechnen",
    ]);
  });

  it("lassen einen Vorschlag mit eigenem Knopf allein stehen, ohne Rest", () => {
    const allein = wege({ rest: true }, true);
    expect(allein.nurVorschlag).toBe(true);
    expect(allein.punkte).toContain("Rechnung oder Beleg wählen");
    expect(allein.punkte).not.toContain("Rest ausbuchen");
  });
});

describe("Hauptknopf mit Pfeil", () => {
  const punkte = [{ key: "a", label: "Aufteilen" }];
  const zeige = (props: { punkte: typeof punkte; children?: ReactNode }) => renderToStaticMarkup(createElement(HauptAktion, props));
  const knopf = createElement("button", { type: "button" }, "Zuordnen");

  it("trägt die übrigen Wege am Pfeil; ohne Wege bleibt der Knopf allein", () => {
    expect(zeige({ punkte, children: knopf })).toMatch(/split-btn.*Zuordnen.*aria-label="Weitere Möglichkeiten"/);
    expect(zeige({ punkte: [], children: knopf })).toBe('<button type="button">Zuordnen</button>');
  });

  it("ohne Hauptknopf ist „Weitere Möglichkeiten“ selbst der Knopf", () => {
    const html = zeige({ punkte });
    expect(html).toContain("Weitere Möglichkeiten");
    expect(html).not.toContain("split-btn");
  });
});
