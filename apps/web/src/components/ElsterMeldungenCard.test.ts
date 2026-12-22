import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ ausgeblendet: [] as string[], busy: false }));
vi.mock("../server/functions/einrichtung.ts", () => ({ saveBereicheSetting: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  useRouteContext: () => ({ ausgeblendet: state.ausgeblendet }),
  useRouter: () => ({ invalidate: vi.fn() }),
}));
vi.mock("../lib/use-action.ts", () => ({
  useAction: () => ({ busy: state.busy, notice: null, setNotice: vi.fn(), run: vi.fn(async () => true) }),
}));
import { ElsterMeldungenCard } from "./ElsterMeldungenCard.tsx";

const render = () => renderToStaticMarkup(createElement(ElsterMeldungenCard));
/** Die Antwort, deren Optionsfeld gewählt ist */
const gewaehlt = (html: string) => html.match(/<label class="checkbox"><input type="radio"[^>]*checked=""[^>]*\/>([^<]+)<\/label>/)?.[1];

describe("Einstellungen › ELSTER: wer gibt die Meldungen ab (#3248)", () => {
  beforeEach(() => {
    state.ausgeblendet = [];
    state.busy = false;
  });

  it("fragt mit denselben Worten wie die Einrichtung", () => {
    const html = render();
    expect(html).toContain("Wer gibt die Meldungen ab?");
    expect(html).toContain("Ich gebe die Meldungen selbst über Haben ab");
    expect(html).toContain("Meldungen gibt die Steuerberatung ab");
    expect(html).toContain("Schon anders abgegeben?");
  });

  it("zeigt die gespeicherte Auswahl: ohne ausgeblendete Hinweise „selbst“, sonst die Steuerberatung", () => {
    expect(gewaehlt(render())).toBe("Ich gebe die Meldungen selbst über Haben ab");
    state.ausgeblendet = ["/kasse", "elsterhinweise"];
    expect(gewaehlt(render())).toBe("Meldungen gibt die Steuerberatung ab");
  });

  it("sperrt die Auswahl beim Speichern nicht, damit sie den Fokus behält (wie BereicheCard)", () => {
    state.busy = true;
    expect(render()).not.toMatch(/<(fieldset|input)[^>]*\sdisabled/);
  });
});
