import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Stand } from "../../lib/einrichtung.ts";

const state = vi.hoisted(() => ({ stand: null as unknown }));
vi.mock("../../server/functions/einrichtung.ts", () => ({ getEinrichtung: vi.fn(), saveEinrichtung: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ invalidate: async () => undefined }),
  createFileRoute: () => (options: unknown) => ({
    options,
    useLoaderData: () => ({
      stand: state.stand,
      locks: { kontenrahmen: null, versteuerung: null, kleinunternehmer: null, rechtsform: null, ohneVorsteuerabzug: null },
    }),
  }),
  Link: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));
import { Route } from "./einrichtung.tsx";

const stand: Stand = {
  rechtsform: "einzelunternehmen",
  einkunftsart: "selbstaendig",
  kleinunternehmer: false,
  regelbesteuerungAb: null,
  versteuerung: "ist",
  ohneVorsteuerabzug: false,
  kontenrahmen: "SKR03",
  voranmeldung: "monatlich",
  eingerichtet: true,
  firmendatenGespeichert: true,
  einrichtungOffen: [],
  ausgeblendet: [],
  hatMitarbeiter: false,
};

const render = () => renderToStaticMarkup(createElement(Route.options.component as ComponentType));
const gewaehlt = (html: string, frage: string) => {
  const feld = html.slice(html.indexOf(`<legend>${frage}</legend>`));
  return feld.slice(0, feld.indexOf("</fieldset>")).match(/<input type="radio"[^>]*checked=""[^>]*\/>([^<]+)<\/label>/)?.[1];
};

// Aus dem Review (tdd-review): die Vorbelegung der Steuerberatung hängt nicht nur am Kontenrahmen
describe("Einrichtung mit „Meldungen gibt die Steuerberatung ab“ (#3248)", () => {
  it("belegt mit SKR03 die Steuerberatung mit „Ja“ vor und zeigt die gespeicherte Auswahl", () => {
    state.stand = { ...stand, ausgeblendet: ["elsterhinweise"] };
    const html = render();
    expect(gewaehlt(html, "Arbeitest du mit einer Steuerberatung?")).toBe("Ja");
    expect(gewaehlt(html, "Wer gibt die Meldungen ab?")).toBe("Meldungen gibt die Steuerberatung ab");
  });

  it("belegt auch beim ersten Mal vor, wenn die Auswahl schon unter Einstellungen › ELSTER gesetzt ist", () => {
    state.stand = { ...stand, eingerichtet: false, firmendatenGespeichert: false, ausgeblendet: ["elsterhinweise"] };
    const html = render();
    expect(gewaehlt(html, "Arbeitest du mit einer Steuerberatung?")).toBe("Ja");
    expect(gewaehlt(html, "Wer gibt die Meldungen ab?")).toBe("Meldungen gibt die Steuerberatung ab");
  });

  it("ohne Auswahl und mit SKR03 bleibt die Steuerberatung offen", () => {
    state.stand = stand;
    const html = render();
    expect(gewaehlt(html, "Arbeitest du mit einer Steuerberatung?")).toBe("Weiß ich nicht");
    expect(html).not.toContain("Wer gibt die Meldungen ab?");
  });
});
