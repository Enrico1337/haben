import { describe, expect, it } from "vitest";
import { previewInput } from "./invoice-editor-preview-input.ts";
import { deliveryValues } from "./DeliveryAddressFields.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

/** Der Teil des Editor-Stands, den previewInput liest; die Vorgaben sind eine Rechnung in Euro ohne Besonderheiten */
const editor = (over: Record<string, unknown> = {}) =>
  ({
    bankverbindungId: "b1",
    contactId: "c1",
    contactPersonId: "",
    corrects: undefined,
    correctionBasis: "",
    currencyCode: "EUR",
    deductionPreview: [],
    discount: { kind: "prozent" },
    discountIssue: false,
    dueDate: "2026-02-01",
    grossPrices: false,
    initial: { issueDate: "2026-01-01" },
    intro: "",
    issueDate: "2026-01-01",
    hasIssueDate: true,
    kind: "rechnung",
    language: "de",
    lastschrift: false,
    mandateId: "m1",
    nextNumber: "RE-1",
    note: "",
    paidPayment: null,
    paymentMethod: "ueberweisung",
    parsed: [],
    plan: { rows: [{ id: "p" }] },
    planIssue: false,
    propertyRetention: true,
    quote: false,
    references: { orderReference: "A" },
    delivery: deliveryValues(null),
    serviceFrom: "",
    serviceTo: "",
    skonto: { stufen: [] },
    special: false,
    taxDetails: {},
    taxNote: "Hinweis",
    taxTreatment: "standard",
    term: 14,
    termValid: true,
    validUntil: "2026-03-01",
    variant: "schluss",
    ...over,
  }) as unknown as InvoiceEditorModel;

describe("previewInput", () => {
  it("nimmt das Datum der Vorlage, solange keins eingetragen ist, und Zahlungsziel nur bei gültigem Wert", () => {
    expect(previewInput(editor({ issueDate: "", hasIssueDate: false })).issueDate).toBe("2026-01-01");
    expect(previewInput(editor({ issueDate: "2026-01-05" })).issueDate).toBe("2026-01-05");
    expect(previewInput(editor({ termValid: false })).paymentTermDays).toBe(0);
  });

  it("zeigt Fälligkeit und Skonto in der Blattvorschau nur bei einem gültigen Rechnungsdatum", () => {
    const stufen = [{ percent: 200, days: 5 }];
    const state = { issueDate: "2026-01-18", dueDate: "2026-02-01", skonto: { stufen } };
    expect(previewInput(editor({ ...state, hasIssueDate: false }))).toMatchObject({ dueDate: "", skonto: [] });
    expect(previewInput(editor({ ...state, hasIssueDate: true }))).toMatchObject({ dueDate: "2026-02-01", skonto: stufen });
  });

  it("Gültig-bis und Variante gehören nur zum Angebot bzw. zur Rechnung, der Eigentumsvorbehalt nicht zum Angebot", () => {
    const rechnung = previewInput(editor());
    expect([rechnung.validUntil, rechnung.variant, rechnung.propertyRetention]).toEqual([null, "schluss", true]);
    const angebot = previewInput(editor({ kind: "angebot", quote: true }));
    expect([angebot.validUntil, angebot.variant, angebot.propertyRetention]).toEqual(["2026-03-01", null, false]);
  });

  it("Lastschrift ersetzt die Bankverbindung durch das Mandat, ein Planfehler leert den Plan", () => {
    expect(previewInput(editor())).toMatchObject({ bankverbindungId: "b1", sepaMandateId: null, plan: [{ id: "p" }] });
    expect(previewInput(editor({ lastschrift: true, planIssue: true }))).toMatchObject({ bankverbindungId: null, sepaMandateId: "m1", plan: [] });
  });

  it("sendet einen abweichenden Zahlungsempfänger nur bei einer Rechnung per Überweisung", () => {
    const factoring = { name: "Muster Factoring", iban: "DE89370400440532013000", notice: "Forderung abgetreten." };
    expect(previewInput(editor({ factoring })).factoring).toEqual(factoring);
    expect(previewInput(editor({ factoring, paymentMethod: "lastschrift" })).factoring).toBeUndefined();
    expect(previewInput(editor({ factoring, paymentMethod: "bereits_bezahlt" })).factoring).toBeUndefined();
    expect(previewInput(editor({ factoring, kind: "korrektur" })).factoring).toBeUndefined();
    expect(previewInput(editor({ factoring, kind: "angebot", quote: true })).factoring).toBeUndefined();
  });

  it("Währung nur bei gültigem Code, Befreiungsgrund nur bei besonderer Steuerbehandlung, bezahlte Zahlung nur wenn vorhanden", () => {
    expect(previewInput(editor({ currencyCode: "USD" })).currency).toBe("USD");
    expect(previewInput(editor({ currencyCode: "usd" })).currency).toBe("EUR");
    expect(previewInput(editor({ special: true })).exemptionReason).toBe("Hinweis");
    expect(previewInput(editor()).exemptionReason).toBe("");
    expect("paidPayment" in previewInput(editor())).toBe(false);
    expect(previewInput(editor({ paidPayment: { amount: 1 } }))).toMatchObject({ paidPayment: { amount: 1 } });
  });

  it("nimmt die Lieferanschrift, wenn eine gespeicherte oder eine nur für diesen Beleg gewählt ist (#913)", () => {
    const lager = { name: "Lager Süd", adresszusatz: "", strasse: "Lagerweg 7", plz: "80331", ort: "München", land: "DE" };
    expect(previewInput(editor({ delivery: { ...lager, art: "abweichend" } })).deliveryAddress).toEqual(lager);
    expect(previewInput(editor({ delivery: { ...lager, art: "gespeichert" } })).deliveryAddress).toEqual(lager);
    expect(previewInput(editor({ delivery: { ...lager, art: "kunde" } })).deliveryAddress).toBeNull();
  });
});
