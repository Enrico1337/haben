import type { InvoiceLineInput } from "@haben/core";
import { describe, expect, it } from "vitest";
import { validateForFormat } from "./validate.ts";
import { sampleBuyer, sampleDocument, sampleSeller } from "./samples.ts";

describe("validateForFormat", () => {
  it("prüft eine Drittlandleistung am ausdrücklich bestätigten tatsächlichen Ort statt am Berliner Kundensitz", () => {
    const doc = sampleDocument({ taxTreatment: "drittland" });
    const actual = { foreignPlace: { country: "DE", postalCode: "27498", noForeignVat: true } };
    expect(
      validateForFormat({ ...doc, ...actual, buyer: { ...doc.buyer, land: "DE", plz: "10115" }, lines: doc.lines.map((line) => ({ ...line, taxRate: 0 })) }),
    ).toEqual([]);
  });

  it("rechnungsbegründende Unterlagen (#1279): Kennung, eindeutiger Dateiname (BR-DE-22), nicht leer", () => {
    const content = new TextEncoder().encode("%PDF-1.4\n");
    const unterlage = { id: "Anlage 1", filename: "nachweis.pdf", mimeCode: "application/pdf" as const, content };
    expect(validateForFormat({ ...sampleDocument(), supportingDocuments: [unterlage] })).toEqual([]);
    expect(
      validateForFormat({
        ...sampleDocument(),
        supportingDocuments: [unterlage, { ...unterlage, id: " " }, { ...unterlage, id: "Anlage 3", filename: "leer.pdf", content: new Uint8Array(0) }],
      }),
    ).toEqual([
      "Kennung einer rechnungsbegründenden Unterlage fehlt (BR-52)",
      "Dateiname „nachweis.pdf“ steht zweimal in der E-Rechnung (BR-DE-22)",
      "Unterlage „leer.pdf“ ist leer",
    ]);
  });

  it("akzeptiert vollständige Rechnungen in allen Formaten", () => {
    for (const format of ["zugferd", "xrechnung-cii", "xrechnung-ubl"] as const) {
      expect(validateForFormat(sampleDocument({ format }))).toEqual([]);
    }
  });

  it("verlangt Telefon und Kundenadresse nur für XRechnung", () => {
    const doc = sampleDocument();
    doc.seller = { ...sampleSeller, telefon: undefined };
    doc.buyer = { ...doc.buyer, email: undefined };
    expect(validateForFormat(doc)).toEqual([]);
    expect(validateForFormat({ ...doc, format: "xrechnung-ubl" })).toEqual([
      "Telefonnummer fehlt (für XRechnung Pflicht)",
      "E-Mail-Adresse oder Leitweg-ID des Kunden fehlt (für XRechnung Pflicht)",
    ]);
  });

  it("meldet fehlende Steuernummer, IBAN und Rechnungsbezug", () => {
    const doc = sampleDocument();
    doc.seller = { ...sampleSeller, steuernummer: undefined, ustId: " ", iban: undefined };
    expect(validateForFormat(doc)).toEqual(["Steuernummer oder USt-IdNr. fehlt", "IBAN fehlt"]);
    expect(validateForFormat({ ...sampleDocument({ kind: "storno" }), corrects: undefined })).toEqual(["Bezug zur ursprünglichen Rechnung fehlt"]);
  });

  // Codelisten nach EN 16931 (ISO 3166-1 mit 1A für Kosovo und XI für Nordirland, ISO 4217); bis #734 lehnte
  // @e-invoice-eu/core unbekannte Codes beim Erzeugen ab
  it("meldet Länder- und Währungscodes, die EN 16931 nicht kennt", () => {
    const doc = sampleDocument();
    expect(validateForFormat({ ...doc, buyer: { ...doc.buyer, land: "XX" } })).toEqual(["Ländercode des Kunden „XX“ unbekannt"]);
    expect(validateForFormat({ ...doc, buyer: { ...doc.buyer, land: "XK" } })).toEqual(["Ländercode des Kunden „XK“ unbekannt"]);
    expect(validateForFormat({ ...doc, seller: { ...sampleSeller, land: "D" } })).toEqual(["Ländercode des Rechnungsstellers „D“ unbekannt"]);
    expect(validateForFormat({ ...doc, currency: "ABC" })).toEqual(["Währung „ABC“ unbekannt"]);
    expect(validateForFormat({ ...doc, buyer: { ...doc.buyer, land: "1A" }, currency: "CHF" })).toEqual([]);
    expect(validateForFormat({ ...doc, buyer: { ...doc.buyer, land: "XI" } })).toEqual([]);
  });
});

// § 33 UStDV (https://www.gesetze-im-internet.de/ustdv_1980/__33.html): bis 250 € brutto genügt eine Rechnung ohne Name und
// Anschrift des Leistungsempfängers; Haben verlangt den Namen weiter, er steht im Empfängerblock und in BT-44
describe("Kleinbetragsrechnung ohne vollständige Anschrift des Kunden (#3639)", () => {
  const ohneStrasse = { ...sampleBuyer, strasse: "" };
  /** 16,80 € netto + 19 % = 19,99 € brutto */
  const klein: InvoiceLineInput[] = [{ description: "Fachbuch", quantity: 1000, unit: "Stk.", unitPrice: 1680, taxRate: 1900 }];
  const brutto = (cents: number): InvoiceLineInput[] => [{ description: "Fachbuch", quantity: 1000, unit: "Stk.", unitPrice: cents, taxRate: 0 }];

  it("verlangt bei 19,99 € keine Straße, bei Regelbesteuerung", () => {
    const doc = sampleDocument({ buyer: ohneStrasse, lines: klein });
    expect(doc.totals.gross).toBe(1_999);
    expect(validateForFormat(doc)).toEqual([]);
  });

  // § 34a Satz 2 UStDV: „Die §§ 33 und 34 bleiben unberührt.“ (https://www.gesetze-im-internet.de/ustdv_1980/__34a.html)
  it("verlangt bei 19,99 € keine Straße, als Kleinunternehmer", () => {
    expect(validateForFormat(sampleDocument({ buyer: ohneStrasse, lines: brutto(1_999), taxTreatment: "kleinunternehmer" }))).toEqual([]);
  });

  it("verlangt auch PLZ und Ort nicht, den Namen weiter", () => {
    const ohneAnschrift = { ...sampleBuyer, strasse: "", plz: "", ort: "" };
    expect(validateForFormat(sampleDocument({ buyer: ohneAnschrift, lines: klein }))).toEqual([]);
    expect(validateForFormat(sampleDocument({ buyer: { ...ohneAnschrift, name: " " }, lines: klein }))).toEqual(["Name des Kunden fehlt"]);
  });

  it("schließt 250,00 € ein, 250,01 € nicht", () => {
    expect(validateForFormat(sampleDocument({ buyer: ohneStrasse, lines: brutto(25_000), taxTreatment: "kleinunternehmer" }))).toEqual([]);
    expect(validateForFormat(sampleDocument({ buyer: ohneStrasse, lines: brutto(25_001), taxTreatment: "kleinunternehmer" }))).toEqual([
      "Anschrift des Kunden unvollständig",
    ]);
  });

  it("gilt auch für das Storno einer Kleinbetragsrechnung", () => {
    expect(validateForFormat(sampleDocument({ kind: "storno", buyer: ohneStrasse, lines: klein }))).toEqual([]);
  });

  it("bleibt bei XRechnung bei der Meldung", () => {
    const doc = sampleDocument({ format: "xrechnung-cii", buyer: ohneStrasse, lines: klein });
    expect(validateForFormat({ ...doc, seller: sampleSeller })).toContain("Anschrift des Kunden unvollständig");
  });

  // Die Grenze ist ein Eurobetrag: In Fremdwährung gilt die Ausnahme nicht (kleinbetragsrechnung.ts)
  it("bleibt bei 19,99 USD bei der Meldung", () => {
    const doc = { ...sampleDocument({ buyer: ohneStrasse, lines: klein }), currency: "USD" };
    expect(validateForFormat(doc)).toContain("Anschrift des Kunden unvollständig");
  });

  // Leistung 1.000,00 € netto + 19 % = 1.190,00 €, abzüglich Abschlag 900,00 € netto + 19 % = 1.071,00 €: bleiben 119,00 €.
  // Der Gesamtbetrag der Leistung liegt über 250 €, deshalb nie bei einer Schlussrechnung (kleinbetragsrechnung.ts)
  it("bleibt bei einer Schlussrechnung über 119,00 € (Leistung 1.190,00 €) bei der Meldung", () => {
    const lines: InvoiceLineInput[] = [
      { description: "Leistung", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 1900 },
      { description: "Abzüglich Abschlagsrechnung 2026-030", quantity: 1000, unit: "Psch.", unitPrice: -90_000, taxRate: 1900 },
    ];
    const doc = { ...sampleDocument({ buyer: ohneStrasse, lines }), variant: "schluss" as const, deducted: [{ number: "2026-030", issueDate: "2026-09-15" }] };
    expect(doc.totals.gross).toBe(11_900);
    expect(validateForFormat(doc)).toContain("Anschrift des Kunden unvollständig");
  });

  // § 33 Satz 3 UStDV: nicht bei innergemeinschaftlicher Lieferung (§ 6a UStG) und Leistungen nach § 13b UStG
  it.each(["reverse_charge", "bauleistung_13b", "ig_lieferung"] as const)("bleibt bei %s bei der Meldung", (taxTreatment) => {
    const buyer = { ...ohneStrasse, ustId: "DE123456788" };
    expect(validateForFormat(sampleDocument({ buyer, lines: brutto(1_999), taxTreatment }))).toContain("Anschrift des Kunden unvollständig");
  });
});
