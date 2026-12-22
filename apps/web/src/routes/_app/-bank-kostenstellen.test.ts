import { describe, expect, it } from "vitest";
import { gelernteKostenwahl, sichtbareKostenwahl } from "./-bank-kostenstellen.tsx";

const stelle = (id: string, archivedAt: Date | null = null) => ({ id, code: id, name: id, dimension: "kost1" as const, archivedAt });
const stellen = [stelle("a"), stelle("b"), stelle("alt", new Date("2026-01-01"))];
const vorgabe = { kost1Id: "b", kost2Id: null };

describe("Gelernte KOST1 im Bankabgleich (#3325)", () => {
  it.each([
    ["geht der Vorgabe des Kontos vor", ["a"], "a"],
    ["entfällt, wenn sie wechselte", ["a", "b"], "b"],
    ["entfällt, wenn sie archiviert ist", ["alt"], "b"],
    ["fehlt ohne frühere Buchung", undefined, "b"],
  ])("%s", (_, ids, erwartet) => {
    expect(sichtbareKostenwahl(gelernteKostenwahl(ids, stellen), vorgabe)).toEqual({ kost1Id: erwartet, kost2Id: null });
  });
});
