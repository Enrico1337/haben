import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface Regel {
  matchPackageNames?: string[];
  groupName?: string;
  automerge?: boolean;
}

interface Manager {
  managerFilePatterns: string[];
  matchStrings: string[];
}

const konfiguration = () =>
  Bun.JSON5.parse(readFileSync(new URL("../../.github/renovate.json5", import.meta.url), "utf8")) as { packageRules: Regel[]; customManagers: Manager[] };
const regeln = (): Regel[] => konfiguration().packageRules;

describe("Renovate", () => {
  it("gibt jeder Regel ohne Merge von selbst einen eigenen groupName", () => {
    // Die gemeinsame Einstellung (firsttris/workflows, renovate/default.json5) legt alle Minor- und Patch-Updates in die
    // Gruppe „dependencies (minor and patch)“, die sich bei grüner CI selbst merged. Ohne eigenen groupName bleibt ein
    // Paket in dieser Gruppe; Renovate merged eine Gruppe nur, wenn alle ihre Updates automerge haben
    // (generateBranchConfig: upgrades.every(automerge)). Dann wartete das ganze Monats-Update auf eine Person.
    const ohneGruppe = regeln()
      .filter((r) => r.automerge === false && r.matchPackageNames && !r.groupName)
      .map((r) => r.matchPackageNames!.join(", "));
    expect(ohneGruppe).toEqual([]);
  });

  it("findet die feste Version des Caddy im Instanzen-Werkzeug (#3206)", () => {
    const datei = "deploy/instanzen/version.ts";
    const manager = konfiguration().customManagers.find((m) => m.managerFilePatterns.some((p) => new RegExp(p.slice(1, -1)).test(datei)));
    const text = readFileSync(new URL(`../../${datei}`, import.meta.url), "utf8");
    const treffer = (manager?.matchStrings ?? []).flatMap((m) => [...text.matchAll(new RegExp(m, "g"))].map((t) => t.groups?.currentValue));
    // Ohne Import: scripts/ prüft der Typecheck ohne die Bun-Typen von deploy/
    expect(treffer).toEqual([/CADDY_IMAGE = "caddy:([^"]+)"/.exec(text)?.[1]]);
  });
});
