import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BEREICH_GRUPPEN } from "../lib/bereiche.ts";
import type { Antworten, Stand } from "../lib/einrichtung.ts";
import type { SettingsLocks } from "../server/modules/auswertungen/index.ts";

vi.mock("@tanstack/react-router", () => ({ Link: () => null }));
import { BereichFragen, Frage, type UnternehmenProps, UnternehmenFragen } from "./EinrichtungFragen.tsx";

/*
 * Antworten der Einrichtung zu Steuerberatung und Meldungen (#3248). Die Komponenten ohne Hooks werden aufgerufen und ihr
 * Baum durchsucht; so lassen sich die onChange der Fragen ohne DOM auslösen.
 */

type FrageProps = Parameters<typeof Frage>[0];

/** Alle Elemente im Baum; Komponenten ohne Hooks (alles außer Frage und Field) werden dabei aufgelöst */
function elemente(knoten: ReactNode): ReactElement[] {
  if (Array.isArray(knoten)) return knoten.flatMap(elemente);
  if (!isValidElement(knoten)) return [];
  const props = knoten.props as { children?: ReactNode };
  const eigene = typeof knoten.type === "function" && knoten.type !== Frage && knoten.type.name !== "Field";
  if (eigene) return [knoten, ...elemente((knoten.type as (p: unknown) => ReactNode)(knoten.props))];
  return [knoten, ...elemente(typeof props.children === "function" ? null : props.children)];
}

const fragen = (knoten: ReactNode) =>
  elemente(knoten)
    .filter((e) => e.type === Frage)
    .map((e) => e.props as FrageProps);
const frage = (knoten: ReactNode, text: string) => fragen(knoten).find((f) => f.frage === text);

const antworten: Antworten = {
  selbstaendig: "freiberufler",
  kleinunternehmer: false,
  versteuerung: "ist",
  voranmeldung: "monatlich",
  ohneVorsteuerabzug: false,
  kontenrahmen: null,
  bereiche: { kasse: false },
};

function aufbau(steuerberatung: boolean | null, bereiche: Antworten["bereiche"] = antworten.bereiche) {
  const setzen = vi.fn();
  const props: UnternehmenProps = {
    antworten: { ...antworten, bereiche },
    setzen,
    stand: { kontenrahmen: "SKR03", regelbesteuerungAb: null } as Stand,
    locks: {} as SettingsLocks,
    steuerberatung,
    setSteuerberatung: vi.fn(),
  };
  return { baum: UnternehmenFragen(props), setzen };
}

const STEUERBERATUNG = "Arbeitest du mit einer Steuerberatung?";
const MELDUNGEN = "Wer gibt die Meldungen ab?";
const bereicheGesetzt = (setzen: ReturnType<typeof vi.fn>) => setzen.mock.calls.filter(([key]) => key === "bereiche").map(([, wert]) => wert);

describe("Einrichtung: wer gibt die Meldungen ab (#3248)", () => {
  it("fragt nur mit Steuerberatung, mit denselben Antworten wie unter Einstellungen › ELSTER", () => {
    expect(frage(aufbau(null).baum, MELDUNGEN)).toBeUndefined();
    expect(frage(aufbau(false).baum, MELDUNGEN)).toBeUndefined();
    const f = frage(aufbau(true).baum, MELDUNGEN);
    expect(f?.optionen.map((o) => o.label)).toEqual(["Ich gebe die Meldungen selbst über Haben ab", "Meldungen gibt die Steuerberatung ab"]);
  });

  it("steht direkt nach der Frage zur Steuerberatung", () => {
    const texte = fragen(aufbau(true).baum).map((f) => f.frage);
    expect(texte.indexOf(MELDUNGEN)).toBe(texte.indexOf(STEUERBERATUNG) + 1);
  });

  it("zeigt die gespeicherte Auswahl", () => {
    expect(frage(aufbau(true, { elsterhinweise: false }).baum, MELDUNGEN)?.wert).toBe(false);
    expect(frage(aufbau(true, {}).baum, MELDUNGEN)?.wert).toBeNull();
  });

  it("übernimmt die Auswahl „Meldungen gibt die Steuerberatung ab“ in die Antworten", () => {
    const { baum, setzen } = aufbau(true);
    frage(baum, MELDUNGEN)?.onChange(false);
    expect(bereicheGesetzt(setzen)).toEqual([{ kasse: false, elsterhinweise: false }]);
  });

  it("nimmt die Auswahl bei Steuerberatung „Nein“ zurück", () => {
    const { baum, setzen } = aufbau(true, { kasse: false, elsterhinweise: false });
    frage(baum, STEUERBERATUNG)?.onChange(false);
    expect(bereicheGesetzt(setzen)).toEqual([{ kasse: false, elsterhinweise: true }]);
  });

  it("nimmt die Auswahl auch bei „Weiß ich nicht“ zurück, sonst blieben die Hinweise unsichtbar aus", () => {
    const { baum, setzen } = aufbau(true, { kasse: false, elsterhinweise: false });
    frage(baum, STEUERBERATUNG)?.onChange(null);
    expect(bereicheGesetzt(setzen)).toEqual([{ kasse: false, elsterhinweise: true }]);
  });

  it("lässt die Auswahl bei Steuerberatung „Ja“ stehen", () => {
    const { baum, setzen } = aufbau(null, { elsterhinweise: false });
    frage(baum, STEUERBERATUNG)?.onChange(true);
    expect(bereicheGesetzt(setzen)).toEqual([]);
  });

  it("fragt im Schritt der Bereiche nicht ein zweites Mal", () => {
    const html = renderToStaticMarkup(
      createElement(BereichFragen, { gruppen: BEREICH_GRUPPEN, bereiche: {}, setzen: vi.fn(), rechtsform: "einzelunternehmen" }),
    );
    expect(html).not.toContain(MELDUNGEN);
    expect(html).toContain("Nimmst du Bargeld ein?");
  });
});
