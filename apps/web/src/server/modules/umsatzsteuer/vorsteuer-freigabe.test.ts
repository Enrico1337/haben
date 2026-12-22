import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://haben:***@localhost:5432/haben_unit";
  process.env.BETTER_AUTH_SECRET ??= "x".repeat(32);
  process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
  process.env.HABEN_ENCRYPTION_KEY ??= Buffer.alloc(32, 1).toString("base64");
});

import { privatBezahltAm } from "./vorsteuer-freigabe.ts";

// „Bezahlt am“ im Vorsteuer-Pfad (#3625): nur bei privat bezahlt mit Angabe; bar und privat ohne Angabe bleiben null,
// damit ihre Vorsteuer wie bisher am Tag der Ausführung frei wird und nicht am Belegdatum
describe("privatBezahltAm (#3625)", () => {
  it("gibt den Tag nur bei privat bezahlt mit „Bezahlt am“", () => {
    expect(privatBezahltAm({ payment: "privat", paidAt: "2026-12-05" })).toBe("2026-12-05");
    expect(privatBezahltAm({ payment: "privat", paidAt: null })).toBeNull();
    expect(privatBezahltAm({ payment: "privat" })).toBeNull();
  });

  it("gibt bei bar und über das Konto null, auch wenn ein Tag im Zustand steht", () => {
    expect(privatBezahltAm({ payment: "kasse", paidAt: "2026-12-05" })).toBeNull();
    expect(privatBezahltAm({ payment: "bank", paidAt: "2026-12-05" })).toBeNull();
  });
});
