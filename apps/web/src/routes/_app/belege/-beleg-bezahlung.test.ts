import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Bezahlung } from "./-beleg-bezahlung.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

// „Bezahlt am“ (#3625): nur bei „Privat bezahlt (Privateinlage)“, vorbelegt mit dem Belegdatum; nicht bei anderen Zahlungsarten
describe("Bezahlung: „Bezahlt am“ nur bei privat bezahlt (#3625)", () => {
  function touch<T>(setter: (wert: T) => void) {
    return setter;
  }

  function markup({
    payment,
    paidAt = "2026-12-28",
    error = null as string | null,
  }: {
    payment: "bank" | "privat" | "kasse";
    paidAt?: string;
    error?: string | null;
  }) {
    const f = {
      payment,
      setPayment: () => {},
      paidAt,
      setPaidAt: () => {},
      documentDate: "2026-12-28",
      erstattetBezahltes: false,
      setErstattetBezahltes: () => {},
      gross: null,
      touch,
      error: (feld: string) => (feld === "paidAt" ? (error ?? undefined) : undefined),
      fieldsDisabled: false,
      readOnly: false,
    } as unknown as DocumentFormState;
    const data = { rechtsform: "einzelunternehmen", paymentHint: null, today: "2026-12-21" } as unknown as Detail;
    return renderToStaticMarkup(createElement(Bezahlung, { f, data }));
  }

  it("zeigt das Feld bei „Privat bezahlt“ mit dem Datum", () => {
    const html = markup({ payment: "privat", paidAt: "2027-01-04" });
    expect(html).toContain("Bezahlt am");
    expect(html).toContain("04.01.2027");
  });

  it("zeigt es nicht bei Geschäftskonto und Kasse", () => {
    expect(markup({ payment: "bank" })).not.toContain("Bezahlt am");
    expect(markup({ payment: "kasse" })).not.toContain("Bezahlt am");
  });

  it("zeigt den Fehler am Feld", () => {
    const html = markup({ payment: "privat", paidAt: "2026-12-27", error: "„Bezahlt am“ darf nicht vor dem Belegdatum liegen." });
    expect(html).toContain("darf nicht vor dem Belegdatum liegen.");
  });
});
