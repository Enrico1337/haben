import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionMenuItem } from "../../components/MoreActionsMenu.tsx";

const { adresse, navigate, menue } = vi.hoisted(() => ({
  adresse: { wert: {} as Record<string, unknown> },
  navigate: vi.fn(),
  menue: { text: "", label: "", items: [] as ActionMenuItem[] },
}));
vi.mock("@tanstack/react-router", () => ({ getRouteApi: () => ({ useSearch: () => adresse.wert }), useNavigate: () => navigate }));
vi.mock("../../components/MoreActionsMenu.tsx", () => ({
  MoreActionsMenu: (props: typeof menue) => {
    Object.assign(menue, props);
    return null;
  },
}));
vi.mock("../../components/ListenFilter.tsx", async (original) => ({
  ...(await original<typeof import("../../components/ListenFilter.tsx")>()),
  useTextInAdresse: (wert: string) => [wert, () => {}],
}));
import type { Data } from "./-bank-daten.ts";
import { UmsatzFilter } from "./-bank-filter.tsx";

const konto = { id: "k", openCount: 9, hasTransactions: true, transactionCount: 12, transactionTotal: 700 };
const zeige = (search: Record<string, unknown>, zeilen: number, mehr: Partial<Data> = {}) => {
  adresse.wert = search;
  const data = { allAccounts: false, accountId: "k", accounts: [konto], transactions: [], grenze: null, ...mehr } as unknown as Data;
  return renderToStaticMarkup(createElement(UmsatzFilter, { data, zeilen }));
};
const punkt = (label: RegExp) => menue.items.find((i) => label.test(i.label))!;
/** Die Adresse, zu der ein Klick auf den Punkt führt */
const nachKlick = (label: RegExp) => {
  punkt(label).onSelect!();
  return navigate.mock.lastCall![0].search(adresse.wert);
};

describe("Filter der Umsätze in einem Menü (#2589)", () => {
  beforeEach(() => navigate.mockReset());

  it("nennt am Knopf, was gilt, mit der Zahl der Treffer; ohne Wahl gilt „Offen“", () => {
    zeige({}, 9);
    expect([menue.label, menue.text]).toEqual(["Filter", "Offen · 9"]);
    zeige({ filter: "alle", bewegung: "abgang", dublette: true }, 2);
    expect(menue.text).toBe("Alle, Abgänge, Duplikatsverdacht · 2");
  });

  it("nennt an der Grenze der Liste alle Treffer, nicht nur die gezeigten", () => {
    zeige({ filter: "alle" }, 500, { grenze: { treffer: 700 } } as unknown as Partial<Data>);
    expect(menue.text).toBe("Alle · 700");
  });

  it("wählt vom Stand genau einen, Richtung und Verdacht kommen dazu und gehen wieder weg", () => {
    zeige({ filter: "zugeordnet", bewegung: "zugang", umsatz: "u" }, 3);
    expect(menue.items.filter((i) => i.radio).map((i) => [i.label, i.checked])).toEqual([
      ["Offen · 9", false],
      ["Zugeordnet", true],
      ["Mit Vorschlag", false],
      ["Alle", false],
    ]);
    expect(nachKlick(/^Alle$/)).toMatchObject({ filter: "alle", bewegung: "zugang", umsatz: undefined });
    expect(nachKlick(/Abgänge/)).toMatchObject({ filter: "zugeordnet", bewegung: "abgang", umsatz: undefined });
    expect(nachKlick(/Zugänge/)).toMatchObject({ bewegung: undefined });
    expect(nachKlick(/Duplikatsverdacht/)).toMatchObject({ dublette: true, bewegung: "zugang" });
  });

  it("sagt den Zähler dem Screenreader und fehlt ohne Umsätze", () => {
    expect(zeige({}, 9)).toContain("9 von 12 Umsätzen");
    expect(zeige({}, 0, { accounts: [{ ...konto, hasTransactions: false }] } as unknown as Partial<Data>)).toBe("");
  });
});
