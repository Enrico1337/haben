import { describe, expect, it } from "vitest";
import { readme } from "./export-readme.ts";

// #2377, #2378, #3629: Die README des Jahresarchivs nennt Tags, Verlauf, Notizen, Kontaktfelder, Zeiten, Textvorlagen und Dateiablage aus sevDesk
describe("README des Jahresarchivs", () => {
  it("nennt den Ordner sevdesk/ mit Verlauf, Kontaktnotizen, Kontaktfeldern, Zeiten und Textvorlagen, die Spalte Tags und die Dateiablage", () => {
    const text = readme(2025, new Date("2026-01-15T10:00:00Z"), undefined);
    for (const name of [
      "sevdesk/",
      "verlauf.csv",
      "kontaktnotizen.txt",
      "kontaktfelder.csv",
      "zeiten.csv",
      "textvorlagen.csv",
      "Dateiablage aus sevDesk",
      "Spalte Tags",
    ])
      expect(text).toContain(name);
  });
});
