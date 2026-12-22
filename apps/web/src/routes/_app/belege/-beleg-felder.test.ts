import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { useDocumentFields } from "./-beleg-felder.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

// „Bezahlt am“ (#3625): vorbelegt mit dem Belegdatum, ein unverändertes oder leeres Feld folgt einem geänderten Belegdatum
const document = { activeElement: null, addEventListener: () => {}, removeEventListener: () => {} };
vi.stubGlobal("document", document);
vi.stubGlobal("window", { event: undefined, document, addEventListener: () => {}, removeEventListener: () => {} });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const container = {
  nodeType: 1,
  nodeName: "DIV",
  tagName: "DIV",
  namespaceURI: "http://www.w3.org/1999/xhtml",
  addEventListener: () => {},
  removeEventListener: () => {},
  ownerDocument: { addEventListener: () => {}, removeEventListener: () => {} },
} as unknown as HTMLElement;

function beleg(overrides: Record<string, unknown> = {}) {
  return {
    supplierName: "Beispiel Cloud Ltd.",
    supplierUstId: "",
    supplierContactId: null,
    invoiceNumber: "A-1",
    documentDate: "2026-12-28",
    dueDate: null,
    serviceFrom: null,
    serviceTo: null,
    payment: "privat",
    paidAt: null,
    asset: null,
    note: "",
    vorsteuerAnteil: null,
    erstattetBezahltes: false,
    averageTaxRateApplies: false,
    reverseCharge: null,
    teilleistungen13b: false,
    currency: "EUR",
    exchangeRate: null,
    exchangeRateSource: null,
    exchangeRateDate: null,
    ...overrides,
  } as unknown as Detail["document"];
}

let felder: ReturnType<typeof useDocumentFields>;
function Probe({ doc }: { doc: Detail["document"] }) {
  felder = useDocumentFields(doc, [], []);
  return null;
}

describe("Belegformular: „Bezahlt am“ vorbelegt und dem Belegdatum folgend (#3625)", () => {
  it("belegt das Feld mit dem Belegdatum vor und zieht es mit einem geänderten Belegdatum mit", async () => {
    const root = createRoot(container);
    await act(async () => root.render(createElement(Probe, { doc: beleg() })));
    expect(felder.paidAt).toBe("2026-12-28");
    act(() => felder.setDocumentDate("2027-01-05"));
    expect(felder.paidAt).toBe("2027-01-05");
    await act(async () => root.unmount());
  });

  it("füllt ein leeres Feld, sobald ein Belegdatum kommt", async () => {
    const root = createRoot(container);
    await act(async () => root.render(createElement(Probe, { doc: beleg({ documentDate: null }) })));
    expect(felder.paidAt).toBe("");
    act(() => felder.setDocumentDate("2027-01-05"));
    expect(felder.paidAt).toBe("2027-01-05");
    await act(async () => root.unmount());
  });

  it("lässt ein eigenes „Bezahlt am“ stehen, wenn sich das Belegdatum ändert", async () => {
    const root = createRoot(container);
    await act(async () => root.render(createElement(Probe, { doc: beleg({ paidAt: "2027-01-04" }) })));
    expect(felder.paidAt).toBe("2027-01-04");
    act(() => felder.setDocumentDate("2027-01-05"));
    expect(felder.paidAt).toBe("2027-01-04");
    await act(async () => root.unmount());
  });
});
