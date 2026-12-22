/** Grenzen der Dauer je E2E-Projekt in der CI, geprüft von e2e/dauer-reporter.ts; warum und was bei Überschreitung zu tun ist: docs/entwicklung.md, Ende-zu-Ende-Tests */

/** Grenze in Sekunden für jedes Projekt ohne eigenen Eintrag: 5 Minuten Budget des Teils abzüglich Serverstart */
export const DAUER_GRENZE = 240;

/**
 * Projekte, die heute schon länger brauchen: höchster Wert aus zehn CI-Läufen im Dezember 2026 plus 15 % Streuung der
 * Runner, bei schon geteilten der höchste Wert seit der Teilung. Ein Eintrag wird nur kleiner oder fällt weg.
 */
export const DAUER_AUSNAHMEN: Readonly<Record<string, number>> = {
  "mit-daten-2": 420,
  "mit-daten-3": 410,
  "rechnungen-kontakte": 360,
  "rechnungen-angebote": 350,
  "belege-steuern-erklaerungen": 340,
  "belege-steuern-einstellungen": 330,
  "rechnungen-artikel": 320,
  "belege-steuern-belege": 300,
  "mit-daten": 280,
};

/** Ein Test, wie der Reporter ihn sieht: Projekt, Beginn und Dauer in Millisekunden */
export interface TestZeit {
  projekt: string;
  beginn: number;
  dauer: number;
}

export interface ProjektDauer {
  projekt: string;
  /** Vom Beginn des ersten bis zum Ende des letzten Tests, in Sekunden */
  sekunden: number;
  grenze: number;
}

export function grenzeFuer(projekt: string): number {
  return DAUER_AUSNAHMEN[projekt] ?? DAUER_GRENZE;
}

/** Dauer je Projekt vom ersten Beginn bis zum letzten Ende, längste zuerst */
export function dauernJeProjekt(tests: readonly TestZeit[]): ProjektDauer[] {
  const spannen = new Map<string, { von: number; bis: number }>();
  for (const { projekt, beginn, dauer } of tests) {
    const spanne = spannen.get(projekt);
    const ende = beginn + dauer;
    if (!spanne) spannen.set(projekt, { von: beginn, bis: ende });
    else spannen.set(projekt, { von: Math.min(spanne.von, beginn), bis: Math.max(spanne.bis, ende) });
  }
  return [...spannen]
    .map(([projekt, { von, bis }]) => ({ projekt, sekunden: Math.round((bis - von) / 1000), grenze: grenzeFuer(projekt) }))
    .sort((a, b) => b.sekunden - a.sekunden || a.projekt.localeCompare(b.projekt));
}

/** Die Zusammenfassung für den Job: alle Projekte mit Dauer und Grenze, die zu langen mit ❌ */
export function zusammenfassung(dauern: readonly ProjektDauer[]): string {
  const zeilen = dauern.map(({ projekt, sekunden, grenze }) => `| ${sekunden > grenze ? "❌ " : ""}${projekt} | ${sekunden} s | ${grenze} s |`);
  return ["| Projekt | Dauer | Grenze |", "| --- | ---: | ---: |", ...zeilen].join("\n");
}
