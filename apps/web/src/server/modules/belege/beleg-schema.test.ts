import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://haben:***@localhost:5432/haben_unit";
  process.env.BETTER_AUTH_SECRET ??= "x".repeat(32);
  process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
  process.env.HABEN_ENCRYPTION_KEY ??= Buffer.alloc(32, 1).toString("base64");
});

import { documentInputSchema, gueltigesBezahltAm } from "./beleg-schema.ts";

// „Bezahlt am“ (#3625): gilt nur bei privat bezahlt und nie vor dem Belegdatum; sonst fällt es auf das Belegdatum zurück
describe("gueltigesBezahltAm (#3625)", () => {
  afterEach(() => vi.useRealTimers());

  it("behält einen gültigen Tag bei privat bezahlt", () => {
    expect(gueltigesBezahltAm("privat", "2027-01-04", "2026-12-28")).toBe("2027-01-04");
    expect(gueltigesBezahltAm("privat", "2026-12-28", "2026-12-28")).toBe("2026-12-28");
  });

  it("verwirft ihn vor dem Belegdatum, bei anderer Zahlungsart und ohne Datum", () => {
    expect(gueltigesBezahltAm("privat", "2026-12-27", "2026-12-28")).toBeNull();
    expect(gueltigesBezahltAm("bank", "2027-01-04", "2026-12-28")).toBeNull();
    expect(gueltigesBezahltAm("kasse", "2027-01-04", "2026-12-28")).toBeNull();
    expect(gueltigesBezahltAm("privat", null, "2026-12-28")).toBeNull();
    expect(gueltigesBezahltAm("privat", "2027-01-04", null)).toBeNull();
  });

  it("lehnt einen Tag in der Zukunft schon im Schema ab, heute und früher gehen", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-21T12:00:00Z") });
    const eingabe = (paidAt: string | null) => ({
      supplierName: "Beispiel Cloud Ltd.",
      supplierUstId: "",
      invoiceNumber: "A-1",
      documentDate: "2026-12-20",
      dueDate: null,
      payment: "privat" as const,
      paidAt,
      note: "",
      amounts: [{ taxRate: 1900 as const, net: 10_000, tax: 1_900 }],
    });
    expect(documentInputSchema.parse(eingabe(null)).paidAt).toBeNull();
    expect(documentInputSchema.parse(eingabe("2026-12-20")).paidAt).toBe("2026-12-20");
    expect(documentInputSchema.parse(eingabe("2026-12-21")).paidAt).toBe("2026-12-21");
    expect(() => documentInputSchema.parse(eingabe("2026-12-22"))).toThrow(/nicht in der Zukunft/);
  });
});
