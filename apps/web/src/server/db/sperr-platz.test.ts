import { describe, expect, it } from "vitest";
import { mitSperrPlatz } from "./sperr-platz.ts";

describe("mitSperrPlatz (#3589)", () => {
  it("lässt höchstens vier zugleich laufen, die übrigen in der Reihenfolge der Aufrufe, auch nach einem Fehler", async () => {
    const gestartet: number[] = [];
    let laufend = 0;
    let hoechstens = 0;
    const ergebnisse = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) =>
        mitSperrPlatz(async () => {
          gestartet.push(i);
          laufend++;
          hoechstens = Math.max(hoechstens, laufend);
          await new Promise((r) => setTimeout(r, 5));
          laufend--;
          if (i < 5) throw new Error(`Fehler ${i}`);
          return i;
        }),
      ),
    );
    expect(hoechstens).toBe(4);
    expect(gestartet).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(ergebnisse.map((e) => (e.status === "fulfilled" ? e.value : e.reason.message))).toEqual([
      ...["Fehler 0", "Fehler 1", "Fehler 2", "Fehler 3", "Fehler 4"],
      ...[5, 6, 7, 8, 9, 10, 11],
    ]);
  });
});
