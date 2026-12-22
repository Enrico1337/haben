import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** Maße und Stellschrauben für Betreiber (#3241, #3395); ihre Vorgaben prüft stellschrauben.test.ts */
const STELLSCHRAUBEN = [
  "--control-h",
  "--ground-image",
  "--card-shadow",
  "--card-border",
  "--surface-blur",
  "--focus",
  "--link-decoration",
  "--link-decoration-color",
];

it("hält die zugesagten Variablen in der Installationsanleitung und styles.css gleich", () => {
  const doku = readFileSync(new URL("../../../../docs/installation-instanzen.md", import.meta.url), "utf8");
  const tabelle = doku.split("| Einsatz | Zusammengehörige Variablen |")[1]!.split("\n\n")[0]!;
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const farben =
    /^--(ink|muted|ground|surface|line(?:-soft|-strong)?$|hover|control-border|nav-control-border|accent|link|brand|nav-ink|warn|info|danger|extracted|finding)(-|$)/;
  const variablen = Array.from(css.matchAll(/(--[\w-]+)\s*:/g), (m) => m[1]!).filter(
    (name) => farben.test(name) || name === "--nav" || name === "--nav-active",
  );
  // Nur die Radien auf :root sind Vorgaben. Einzelne Bauteile leiten daraus eigene Maße ab.
  const radien = Array.from(css.matchAll(/:root\s*\{([^{}]*)\}/g), (block) => Array.from(block[1]!.matchAll(/(--[\w-]+-radius)\s*:/g), (m) => m[1]!)).flat();
  // Bis #3280 ist nur der Radius des Blatts verfügbar. Sobald weitere Radien dazukommen, gilt die ganze Gruppe.
  const rollen = radien.some((name) => name !== "--sheet-radius");
  const stand = rollen ? tabelle : tabelle.split("| Weitere Rundungen ab ")[0]!;
  const zugesagt = Array.from(stand.matchAll(/`(--[\w-]+)`/g), (m) => m[1]!);
  expect(zugesagt.sort()).toEqual([...new Set([...variablen, ...radien, ...STELLSCHRAUBEN])].sort());
  // Jede Stellschraube liest styles.css auch, sonst bliebe sie in betreiber.css wirkungslos
  expect(STELLSCHRAUBEN.filter((name) => !css.includes(`var(${name}`))).toEqual([]);
});
