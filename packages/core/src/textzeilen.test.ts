import { describe, expect, it } from "vitest";
import { faltZeile, textWert } from "./textzeilen.ts";

describe("Textwerte und Zeilen (iCalendar und vCard)", () => {
  it("maskiert Backslash, Semikolon, Komma und Zeilenumbruch", () => {
    expect(textWert("a\\b;c,d\r\ne\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf");
  });

  it("faltet nach 75 Oktetten und teilt kein Zeichen", () => {
    const zeile = `NOTE:${"ä".repeat(60)}`;
    const teile = faltZeile(zeile).split("\r\n ");
    expect(teile.length).toBeGreaterThan(1);
    expect(Buffer.byteLength(teile[0]!, "utf8")).toBeLessThanOrEqual(75);
    for (const teil of teile.slice(1)) expect(Buffer.byteLength(teil, "utf8")).toBeLessThanOrEqual(74);
    expect(teile.join("")).toBe(zeile);
  });

  it("lässt kurze Zeilen, wie sie sind", () => {
    expect(faltZeile("FN:Beispiel KG")).toBe("FN:Beispiel KG");
  });
});
