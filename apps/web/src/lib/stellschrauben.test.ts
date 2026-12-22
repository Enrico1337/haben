import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { THEMES } from "./theme.ts";

/**
 * Stellschrauben für Betreiber (#3241, #3395): Hintergrund, Schatten und Rand der Karten, Glas schwebender Flächen, Fokus
 * und Strich unter Links. Jede ist optional, ihre Vorgabe ist der Wert von vorher, sodass sich ohne `betreiber.css` nichts
 * ändert (docs/installation-instanzen.md › Farben und Rundungen). Ob die Werte im Browser greifen, prüft
 * e2e/design-variablen.spec.ts.
 */

const ohneKommentare = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]+/gm, "");
const css = ohneKommentare(readFileSync(new URL("../styles.css", import.meta.url), "utf8"));
const ebene = ohneKommentare(
  [...readFileSync(new URL("../styles.css", import.meta.url), "utf8").matchAll(/^@layer tokens \{(\n[\s\S]*?\n)\}/gm)].map((m) => m[1]).join(""),
);

/** Die Deklarationen des ersten Blocks mit genau diesem Selektor am Zeilenanfang */
function block(selektor: string, quelle = css): Record<string, string> {
  const start = quelle.indexOf(`\n${selektor} {`);
  if (start < 0) throw new Error(`${selektor} fehlt`);
  const offen = quelle.indexOf("{", start) + 1;
  const text = quelle.slice(offen, quelle.indexOf("}", offen));
  return Object.fromEntries([...text.matchAll(/([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

/** Alle Stylesheets der App, ohne Kommentare: styles.css und die Ordner, in denen CSS liegt (nicht rekursiv über src) */
function stylesheets(): [string, string][] {
  const ordner = new URL("../", import.meta.url);
  const dateien = [
    "styles.css",
    ...["styles", "components"].flatMap((unter) =>
      readdirSync(new URL(`${unter}/`, ordner))
        .filter((datei) => datei.endsWith(".css"))
        .map((datei) => `${unter}/${datei}`),
    ),
  ];
  return dateien.map((datei) => [datei, ohneKommentare(readFileSync(new URL(datei, ordner), "utf8"))]);
}

/** Innerste Regeln eines Stylesheets als Selektor und Deklarationen, auch in @media */
const regeln = (text: string) => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selektor: m[1]!.trim(), deklarationen: m[2]! }));

describe("Stellschrauben für Betreiber", () => {
  it("haben in @layer tokens die Vorgaben von vorher", () => {
    const vorgaben = block(":root", ebene);
    expect(vorgaben["--ground-image"]).toBe("none");
    expect(vorgaben["--card-shadow"]).toBe("var(--shadow-xs)");
    expect(vorgaben["--surface-blur"]).toBe("none");
    expect(vorgaben["--focus"]).toBe("var(--accent)");
    // Links im Inhalt unterstreicht schon der Browser, in der Farbe der Schrift; der Rand der Karten ist die Linie von vorher
    expect(vorgaben["--link-decoration"]).toBe("underline");
    expect(vorgaben["--link-decoration-color"]).toBe("currentColor");
    expect(vorgaben["--card-border"]).toBe("1px solid var(--line)");
    // Nur unter :root, damit --focus, --card-shadow und --card-border jedem Modus und jedem Theme folgen
    for (const selektor of THEMES.flatMap(({ id }) => [`[data-theme="${id}"]`, `[data-theme="${id}"][data-mode="dark"]`]).concat('[data-mode="dark"]'))
      for (const name of ["--ground-image", "--card-shadow", "--surface-blur", "--focus", "--link-decoration", "--link-decoration-color", "--card-border"])
        expect(ebene.includes(`\n${selektor} {`) ? block(selektor, ebene)[name] : undefined, `${name} in ${selektor}`).toBeUndefined();
  });

  // Als Ebenen der Kurzschrift, damit ein Betreiber Lage, Größe und `fixed` je Ebene mitgeben kann; die Farbe bleibt --ground
  it("legen ein Bild über die Farbe des Grunds", () => {
    expect(block("body").background).toBe("var(--ground-image) var(--ground)");
  });

  // Klebende Leisten verdecken den Grund beim Rollen; in reiner Farbe stünden sie als Streifen über dem Bild. Mit `fixed`
  // liegt das Bild in ihnen genau wie im body
  it("zeigen das Bild auch in den klebenden Leisten", () => {
    const hintergrund = (text: string, selektor: string) =>
      regeln(text)
        .filter((regel) => regel.selektor === selektor)
        .flatMap((regel) => [...regel.deklarationen.matchAll(/(?:^|[;\s])background:\s*([^;]+);/g)].map((m) => m[1]!.trim()));
    const leisten = [...hintergrund(css, ".page-head"), ...hintergrund(css, ".action-bar")];
    expect(leisten).toEqual(Array(2).fill("var(--ground-image) var(--ground)"));
  });

  // Glas nur über der Seite: Eine Karte mit backdrop-filter wäre ein eigener Stapelkontext, die nächste Karte verdeckte
  // dann Menüs, die über ihren Rand ragen (Monatsauswahl, Split-Menü, Erklärung)
  it("geben Karten den Schatten, schwebenden Flächen das Glas", () => {
    expect(block(".card")["box-shadow"]).toBe("var(--card-shadow)");
    // Eine angesprungene Karte endet im Schatten der Karten: Die
    // Animation läuft mit forwards, ihr letzter Schritt bliebe sonst stehen. Den kleinen Schatten direkt trägt nur .btn
    const klein = stylesheets().flatMap(([datei, text]) =>
      regeln(text)
        .filter((regel) => /box-shadow:\s*var\(--shadow-xs\)/.test(regel.deklarationen))
        .map((regel) => `${datei}: ${regel.selektor}`),
    );
    expect(klein).toEqual(["styles.css: .btn"]);
    expect(css).toMatch(/@keyframes hervorheben \{[^@]*100% \{[^}]*box-shadow: var\(--card-shadow\)/);
    const glas = regeln(css).filter((regel) => regel.deklarationen.includes("backdrop-filter"));
    expect(glas.map((regel) => regel.deklarationen.trim())).toEqual(["backdrop-filter: var(--surface-blur);"]);
    // Das Positionsblatt hält Menüs mit position: fixed (MoreActionsMenu schwebend über LineHeader). Mit backdrop-filter
    // würde es deren Containing Block: Das Menü rutschte um die Lage des Blatts und würde abgeschnitten
    expect(glas[0]!.selektor).toBe(
      ":is(.combobox-popup, .split-menu, .month-picker-popup, .erklaerung-text, .format-bar, .hilfe-tipp-blase, .chart-tooltip, .option-sheet, .design-sheet, .confirm-dialog, .form-dialog, .muster-dialog, .cmd-dialog)",
    );
  });

  // WebKit zeichnet die Auswahl nicht mehr selbst, sobald eine Regel für ::selection greift, auch mit revert oder einem
  // leeren var(): Die Auswahl wäre ab Werk unsichtbar. Eine eigene Farbe setzt ein Betreiber mit ::selection in betreiber.css
  it("lassen die Textauswahl dem Browser", () => {
    expect(
      stylesheets()
        .filter(([, text]) => text.includes("::selection"))
        .map(([datei]) => datei),
    ).toEqual([]);
  });

  it("zeigen Fokusring und aktiven Reiter in --focus", () => {
    expect(block(":focus-visible").outline).toBe("2px solid var(--focus)");
    expect(block(".tab.active")["border-bottom-color"]).toBe("var(--focus)");
    // Die Schritte des Umzugs sind eine Leiste wie .tab, ihr aktueller Schritt trägt dieselbe Farbe
    const archiv = ohneKommentare(readFileSync(new URL("../styles/archiv.css", import.meta.url), "utf8"));
    expect(block('.umzug-schritt[aria-current="step"]', archiv)["border-bottom-color"]).toBe("var(--focus)");
    expect(block(".option-list-keyboard .combobox-option.active").outline).toBe("2px solid var(--focus)");
    const mitAkzent = stylesheets().flatMap(([datei, text]) =>
      regeln(text)
        .filter((regel) => /:focus/.test(regel.selektor) && regel.deklarationen.includes("var(--accent)"))
        .map((regel) => `${datei}: ${regel.selektor}`),
    );
    expect(mitAkzent).toEqual([]);
    expect(css).toMatch(/--pdf-viewer-focus: var\(--focus\);/);
  });

  // Mit Spezifität 0, damit jede Klasse mit eigenem text-decoration gewinnt (Navigation, Knöpfe, Zeilen, Kacheln). Nur
  // :any-link: Ein Anker ohne href unterstreicht der Browser nicht, und so bleibt es ab Werk
  it("unterstreichen Links im Inhalt mit Spezifität 0", () => {
    expect(block(":where(a:any-link)")).toEqual({
      "text-decoration-line": "var(--link-decoration)",
      "text-decoration-color": "var(--link-decoration-color)",
    });
    expect(block("a").color).toBe("var(--link)");
    // Knöpfe im Linkstil stehen neben Links (etwa im Banner) und tragen denselben Strich
    const knopf = block(".link-button");
    expect(knopf["text-decoration-line"]).toBe("var(--link-decoration)");
    expect(knopf["text-decoration-color"]).toBe("var(--link-decoration-color)");
    expect(knopf["text-decoration"]).toBeUndefined();
    const mitStrich = stylesheets().flatMap(([datei, text]) =>
      regeln(text)
        .filter((regel) => regel.deklarationen.includes("var(--link-decoration"))
        .map((regel) => `${datei}: ${regel.selektor}`),
    );
    expect(mitStrich).toEqual(["styles.css: :where(a:any-link)", "styles.css: .link-button"]);
    // In Hinweis-Bannern haben Links dieselbe Farbe wie der Text (color: inherit); ohne Strich oder mit fremder
    // Strichfarbe gingen Handlungslinks im Text unter (WCAG 1.4.1)
    const bannerLink = block(".banner a:not(.btn), .banner .link-button");
    expect(bannerLink["text-decoration-line"]).toBe("underline");
    expect(bannerLink["text-decoration-color"]).toBe("currentColor");
  });

  // Nur Karten und Kontokarten; Trenner, Tabellenlinien, Dialoge und Gruppen behalten --line
  it("geben Karten und Kontokacheln den Rand aus --card-border", () => {
    const bank = ohneKommentare(readFileSync(new URL("../styles/bank.css", import.meta.url), "utf8"));
    expect(block(".card").border).toBe("var(--card-border)");
    expect(block(".konto-kachel", bank).border).toBe("var(--card-border)");
    const mitRand = stylesheets().flatMap(([datei, text]) =>
      regeln(text)
        .filter((regel) => regel.deklarationen.includes("var(--card-border)"))
        .map((regel) => `${datei}: ${regel.selektor}`),
    );
    expect(mitRand).toEqual(["styles.css: .card", "styles/bank.css: .konto-kachel"]);
    // Eine angesprungene Karte blendet in ihren eigenen Rand aus; eine feste Farbe im letzten Schritt bliebe mit forwards
    // stehen und wiche vom Rand des Betreibers ab
    const ende = css.match(/@keyframes hervorheben \{[^@]*?100% \{([^}]*)\}/)?.[1];
    expect(ende).toBeDefined();
    expect(ende).not.toMatch(/border-color/);
  });
});
