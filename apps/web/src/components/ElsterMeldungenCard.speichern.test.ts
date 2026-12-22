import type { ReactElement, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  ausgeblendet: [] as string[],
  ok: true,
  selbst: [] as unknown[],
  refs: [] as { current: unknown }[],
  ref: 0,
  save: vi.fn(async (_: unknown) => ({ ok: true })),
}));
/*
 * Hooks ohne Renderer (#3248, aus dem Review): useState liefert den zuletzt gesetzten Wert und merkt sich jeden Aufruf des
 * Setters, useRef bleibt je Aufrufstelle über die Aufrufe der Komponente erhalten, useEffect läuft nicht (der Stand kommt aus
 * dem Kontext)
 */
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return {
    ...react,
    useId: () => "id",
    useEffect: () => undefined,
    useState: <T>(start: T) => [state.selbst.length > 0 ? state.selbst.at(-1) : start, (wert: T) => state.selbst.push(wert)],
    useRef: <T>(start: T) => {
      const stelle = state.ref++;
      state.refs[stelle] ??= { current: start };
      return state.refs[stelle];
    },
  };
});
vi.mock("../server/functions/einrichtung.ts", () => ({ saveBereicheSetting: (args: unknown) => state.save(args) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  useRouteContext: () => ({ ausgeblendet: state.ausgeblendet }),
  useRouter: () => ({ invalidate: async () => undefined }),
}));
vi.mock("../lib/use-action.ts", () => ({
  useAction: () => ({
    busy: false,
    notice: null,
    run: async (fn: () => Promise<void>) => {
      await fn();
      return state.ok;
    },
  }),
}));
import { ElsterMeldungenCard } from "./ElsterMeldungenCard.tsx";

/** Alle Elemente des Baums, ohne eigene Komponenten aufzurufen */
function elemente(knoten: ReactNode): ReactElement[] {
  if (Array.isArray(knoten)) return knoten.flatMap(elemente);
  if (!knoten || typeof knoten !== "object" || !("props" in knoten)) return [];
  const el = knoten as ReactElement<{ children?: ReactNode }>;
  return [el, ...elemente(el.props.children)];
}

/** Klickt das Optionsfeld der Antwort mit diesem Text */
async function waehle(label: string) {
  state.ref = 0;
  const baum = ElsterMeldungenCard();
  const feld = elemente(baum).find((e) => e.type === "label" && ([] as unknown[]).concat((e.props as { children: unknown }).children).includes(label));
  const input = elemente((feld!.props as { children: ReactNode }).children).find((e) => e.type === "input")!;
  (input.props as { onChange: () => void }).onChange();
  await new Promise((r) => setTimeout(r, 0));
}

describe("Einstellungen › ELSTER speichert die Auswahl (#3248)", () => {
  beforeEach(() => {
    state.save.mockClear();
    state.selbst = [];
    state.refs = [];
    state.ok = true;
  });

  it("„selbst“ nimmt nur elsterhinweise aus den ausgeblendeten heraus, die übrigen Bereiche bleiben", async () => {
    state.ausgeblendet = ["/kasse", "elsterhinweise", "mahnwesen"];
    await waehle("Ich gebe die Meldungen selbst über Haben ab");
    expect(state.save).toHaveBeenCalledWith({ data: { ausgeblendet: ["/kasse", "mahnwesen"] } });
  });

  it("„Steuerberatung“ ergänzt elsterhinweise zu den übrigen Bereichen", async () => {
    state.ausgeblendet = ["/kasse", "mahnwesen"];
    await waehle("Meldungen gibt die Steuerberatung ab");
    expect(state.save).toHaveBeenCalledWith({ data: { ausgeblendet: ["/kasse", "elsterhinweise", "mahnwesen"] } });
  });

  it("schlägt das Speichern fehl, gilt wieder der gespeicherte Stand", async () => {
    state.ausgeblendet = ["/kasse"];
    state.ok = false;
    await waehle("Meldungen gibt die Steuerberatung ab");
    // erst die Auswahl des Klicks (Steuerberatung = false), dann zurück auf den gespeicherten Stand (selbst = true)
    expect(state.selbst).toEqual([false, true]);
  });

  it("speichert einen Klick während des Speicherns danach, statt ihn zu verwerfen; die letzte Wahl gilt", async () => {
    state.ausgeblendet = ["/kasse"];
    const erstes: { fertig?: (wert: { ok: boolean }) => void } = {};
    state.save.mockImplementationOnce(() => new Promise((resolve) => (erstes.fertig = resolve)));
    await waehle("Meldungen gibt die Steuerberatung ab");
    await waehle("Ich gebe die Meldungen selbst über Haben ab");
    expect(state.save).toHaveBeenCalledTimes(1);
    erstes.fertig?.({ ok: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(state.save.mock.calls.map(([args]) => args)).toEqual([
      { data: { ausgeblendet: ["/kasse", "elsterhinweise"] } },
      { data: { ausgeblendet: ["/kasse"] } },
    ]);
    expect(state.selbst).toEqual([false, true]);
  });

  it("doppelt elsterhinweise nicht, wenn während des Speicherns von „selbst“ zurück auf „Steuerberatung“ geklickt wird", async () => {
    state.ausgeblendet = ["/kasse", "elsterhinweise"];
    const erstes: { fertig?: (wert: { ok: boolean }) => void } = {};
    state.save.mockImplementationOnce(() => new Promise((resolve) => (erstes.fertig = resolve)));
    await waehle("Ich gebe die Meldungen selbst über Haben ab");
    await waehle("Meldungen gibt die Steuerberatung ab");
    erstes.fertig?.({ ok: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(state.save.mock.calls.map(([args]) => args)).toEqual([
      { data: { ausgeblendet: ["/kasse"] } },
      { data: { ausgeblendet: ["/kasse", "elsterhinweise"] } },
    ]);
  });
});
