import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Die Seiten eines Belegs lädt erst der Browser
vi.mock("../../server/functions/belegseiten.ts", () => ({ getBelegSeiten: vi.fn(), getBelegSeitentext: vi.fn() }));
// Link als <a> mit Ziel in href; die Rolle kommt aus dem Kontext der App (wie in -bank-zuordnung-teile.tsx)
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, params, search }: { children: ReactNode; to: string; params?: { id: string }; search?: Record<string, string> }) =>
    createElement("a", { href: `${to.replace("$id", params?.id ?? "")}${search ? `?${new URLSearchParams(search)}` : ""}` }, children),
  getRouteApi: () => ({ useRouteContext: () => ({ user: { role: "inhaber" } }) }),
}));
import type { Allocation } from "./-bank-daten.ts";
import { BesterTreffer, ZuordnungenListe } from "./-bank-zuordnung-teile.tsx";

const zuordnung = (z: Partial<Allocation>) =>
  ({
    id: "a",
    kind: "document",
    amount: -5_950,
    reversed: false,
    splitId: "s1",
    reassignsId: null,
    date: null,
    invoiceId: null,
    invoiceNumber: null,
    documentId: null,
    documentSupplier: null,
    documentNumber: null,
    vatReturnLabel: null,
    steuerLabel: null,
    darlehenLabel: null,
    kategorieLabel: null,
    buchungen: [],
    ...z,
  }) as Allocation;

const liste = (allocations: Allocation[]) =>
  renderToStaticMarkup(createElement(ZuordnungenListe, { allocations, gesellschaft: false, busy: false, onBeleg: () => {}, onAufheben: () => {} }));

describe("„Zugeordnet“ im Bankabgleich verlinkt Rechnung oder Beleg (#2187)", () => {
  it("Aufteilung: der Teil auf den Beleg ist ein Link dorthin, der Teil Privat bleibt Text", () => {
    const html = liste([
      zuordnung({ id: "a1", documentId: "b1", documentSupplier: "Werkzeug Kontor KG", documentNumber: "WK-88213" }),
      zuordnung({ id: "a2", kind: "privat", amount: -9_050 }),
    ]);
    expect(html).toContain('<a href="/belege/b1">Beleg Werkzeug Kontor KG (WK-88213)</a>');
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain(">Privat<");
  });

  it("zeigt externe Belege nach der Aufhebung weiter, hochladen geht nur an der aktiven Direktbuchung", () => {
    const direkt = zuordnung({ kind: "kategorie", category: "steuerfrei", files: [{ id: "pdf", allocationId: "a", filename: "Abrechnung.pdf" }] });
    expect(liste([direkt])).toContain("Beleg hochladen");
    const aufgehoben = liste([{ ...direkt, reversed: true }]);
    expect(aufgehoben).toContain('href="/api/bankbeleg/pdf"');
    expect(aufgehoben).toContain('target="_blank" rel="noopener noreferrer"');
    expect(aufgehoben).toContain('Abrechnung.pdf<span class="visually-hidden"> (öffnet in neuem Tab)</span>');
    expect(aufgehoben).not.toContain("Beleg hochladen");
  });

  it("Rechnung, auch aufgehoben: Link auf die Rechnung, durchgestrichen", () => {
    const html = liste([zuordnung({ kind: "invoice", splitId: null, reversed: true, invoiceId: "r1", invoiceNumber: "RE-2026-0001" })]);
    expect(html).toContain('<a href="/rechnungen/r1">Rechnung RE-2026-0001</a>');
    expect(html).toContain("line-through");
  });

  it("Vorschau: Symbolknopf mit dem Text der Zuordnung, nur mit Rechnung oder Beleg (#2187)", () => {
    const html = liste([
      zuordnung({ id: "a1", documentId: "b1", documentSupplier: "Werkzeug Kontor KG", documentNumber: "WK-88213" }),
      zuordnung({ id: "a2", kind: "privat", amount: -9_050 }),
    ]);
    expect(html).toContain('aria-label="Vorschau: Beleg Werkzeug Kontor KG (WK-88213)"');
    expect(html.match(/aria-label="Vorschau/g)).toHaveLength(1);
    expect(html).toContain('aria-haspopup="dialog"');
  });
});

describe("Bester Treffer: Voranmeldung (#3029)", () => {
  it("sagt, wie gebucht wird, mit dem Namen der Option aus „Buchen als“", () => {
    const best = {
      item: { type: "ustva", number: "UStVA-2026-09", partyName: "Finanzamt", open: -190_00, date: "2026-10-10", dueDate: null },
      reasons: ["Betrag stimmt exakt"],
    } as unknown as Parameters<typeof BesterTreffer>[0]["best"];
    const html = renderToStaticMarkup(createElement(BesterTreffer, { gegenpartei: null, best }));
    expect(html).toContain(
      "Bucht wie „Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“ auf die Umsatzsteuer-Vorauszahlungen, mit Bezug auf die Voranmeldung.",
    );
  });
});
