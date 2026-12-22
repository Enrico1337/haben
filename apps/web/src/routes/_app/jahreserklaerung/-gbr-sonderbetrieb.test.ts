import { describe, expect, it, vi } from "vitest";
import { unterartPasst } from "@haben/core";
import { artWahl, artAusWahl, artText, postenFehler } from "./-gbr-sonderbetrieb.tsx";

// Der Abschnitt holt Server-Funktionen; hier zählen nur Art und Wahl
vi.mock("../../../server/functions/gbr.ts", () => ({ deleteGbrSpecialItemFn: vi.fn(), saveGbrSpecialItemFn: vi.fn(), getGbrBelegeFn: vi.fn() }));

/*
 * #2541: Eine Sondervergütung hat eine Pflicht-Unterart nach den Zeilen 8 bis 10 der Anlage SE; Zinsen sind eine
 * Sonderbetriebsausgabe mit Unterart. Im Formular ist jede Unterart eine eigene Wahl.
 */
describe("Arten im Sonderbetrieb", () => {
  it("bietet jede Unterart der Sondervergütung mit ihrer Zeile der Anlage SE, dann Einnahme, Ausgabe und Zinsen", () => {
    expect(artWahl(2023).some((a) => a.label.includes("Zeile"))).toBe(false);
    expect(artWahl(2025).map((a) => a.label)).toEqual([
      "Sondervergütung: Tätigkeit (Anlage SE Zeile 8)",
      "Sondervergütung: Darlehen (Anlage SE Zeile 9)",
      "Sondervergütung: Miete für Räume und Grundstücke (Anlage SE Zeile 10)",
      "Sondervergütung: Miete für Geräte und Fahrzeuge (Anlage SE Zeile 10)",
      "Sondervergütung: Lizenzen und andere Rechte (Anlage SE Zeile 10)",
      "Sonderbetriebseinnahme",
      "Sonderbetriebsausgabe",
      "Sonderbetriebsausgabe: Zinsen",
    ]);
    expect(artAusWahl("ausgabe:zinsen")).toEqual({ kind: "ausgabe", subkind: "zinsen" });
    expect(artAusWahl("ausgabe")).toEqual({ kind: "ausgabe", subkind: null });
    expect(artAusWahl("einnahme")).toEqual({ kind: "einnahme", subkind: null });
    expect(artAusWahl("verguetung:darlehen")).toEqual({ kind: "verguetung", subkind: "darlehen" });
    // Jede Wahl ergibt eine Kombination, die der Server annimmt
    for (const { value } of artWahl(2025)) expect(unterartPasst(artAusWahl(value).kind, artAusWahl(value).subkind)).toBe(true);
  });

  it("nennt die Unterart in Tabelle und Rückfrage", () => {
    expect(artText({ kind: "ausgabe", subkind: "zinsen" })).toBe("Sonderbetriebsausgabe: Zinsen");
    expect(artText({ kind: "ausgabe", subkind: null })).toBe("Sonderbetriebsausgabe");
    expect(artText({ kind: "verguetung", subkind: "unbeweglich" })).toBe("Sondervergütung: Miete für Räume und Grundstücke");
  });

  // Geprüft beim Absenden statt über den Browser (DESIGN.md, Gesperrte Knöpfe): je Feld ein Satz, der sagt, was zu tun ist
  it("meldet je Feld, was fehlt, und nimmt nur ein Datum im Jahr der Feststellung", () => {
    const gut = { partner: 1, wahl: "verguetung:unbeweglich", date: "2025-03-01", betrag: "1.200,00", text: "Büromiete" };
    expect(postenFehler(gut, 2025)).toEqual({ partner: null, kind: null, date: null, amount: null, text: null });
    expect(postenFehler({ partner: undefined, wahl: "", date: "", betrag: "", text: "  " }, 2025)).toEqual({
      partner: "Wähle den Gesellschafter.",
      kind: "Wähle die Art, bei einer Sondervergütung auch, wofür sie gezahlt wird.",
      date: "Wähle das Datum.",
      amount: "Trag einen Betrag über 0 ein, etwa 1.200,00.",
      text: "Trag einen Text ein, etwa Büromiete.",
    });
    expect(postenFehler({ ...gut, date: "2026-01-01" }, 2025).date).toBe("Wähle einen Tag vom 01.01.2025 bis 31.12.2025.");
    expect(postenFehler({ ...gut, date: "2024-12-31" }, 2025).date).toBe("Wähle einen Tag vom 01.01.2025 bis 31.12.2025.");
    expect(postenFehler({ ...gut, betrag: "1.000.000.000,01" }, 2025).amount).toBe("Betrag zu groß.");
    for (const betrag of ["zwölf", "0,00", "-5,00"]) expect(postenFehler({ ...gut, betrag }, 2025).amount).toBe("Trag einen Betrag über 0 ein, etwa 1.200,00.");
  });
});
