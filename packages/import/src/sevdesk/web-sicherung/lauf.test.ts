import { describe, expect, it } from "vitest";
import { laufFortsetzen, SEV_WEB_LAUF_GILT_MS, sevWebKonto } from "./lauf.ts";

/* #3629: Fortsetzen nach dem Neuladen nur im selben sevDesk-Konto und innerhalb eines Tages */

const erstellt = "2026-12-21T08:00:00.000Z";
const lauf = { id: "l1", erstellt, stichtag: "2026-12-21", konto: "4711", teile: false, jahre: [], datev: [] };
const spaeter = Date.parse(erstellt) + 60 * 60 * 1000;

describe("laufFortsetzen", () => {
  it("setzt einen unfertigen Lauf desselben Kontos fort", () => {
    expect(laufFortsetzen(lauf, "4711", spaeter)).toBe(true);
  });

  it("beginnt neu nach einem Wechsel des Kontos", () => {
    expect(laufFortsetzen(lauf, "4712", spaeter)).toBe(false);
  });

  it("beginnt neu bei einem Lauf ohne Konto, einem fertigen oder einem älter als einen Tag", () => {
    const { konto: _, ...ohneKonto } = lauf;
    expect(laufFortsetzen(ohneKonto, "4711", spaeter)).toBe(false);
    expect(laufFortsetzen({ ...lauf, fertig: true }, "4711", spaeter)).toBe(false);
    expect(laufFortsetzen(lauf, "4711", Date.parse(erstellt) + SEV_WEB_LAUF_GILT_MS)).toBe(false);
    expect(laufFortsetzen(undefined, "4711", spaeter)).toBe(false);
  });
});

describe("sevWebKonto", () => {
  it("liest die Kennung aus GET /SevClient, als Liste oder Objekt", () => {
    expect(sevWebKonto({ objects: [{ id: "4711", objectName: "SevClient" }] })).toBe("4711");
    expect(sevWebKonto({ objects: { id: 4711 } })).toBe("4711");
    expect(sevWebKonto({ objects: [] })).toBeNull();
    expect(sevWebKonto(null)).toBeNull();
  });
});
