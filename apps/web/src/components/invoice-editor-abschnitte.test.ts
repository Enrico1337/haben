import { describe, expect, it } from "vitest";
import { abschnitteFuerFelder, anhaengeKurz, bezugKurz, dokumentKurz, planKurz, steuerKurz, zahlungKurz } from "./invoice-editor-abschnitte.ts";

const zahlung = { rechnung: true, zahlungsart: "ueberweisung", tage: 14, faellig: "2026-12-25", skonto: false } as const;
const steuer = { behandlung: "Inland: Regulär (19 %, 7 % oder 0 %)", waehrung: "EUR", kurs: "", grundstueck: false, arbeitskosten: false };
const bezug = { buyerOrderReference: "", sellerOrderReference: "", despatchAdviceReference: "", delivery: false };

describe("Eingeklappte Abschnitte im Rechnungs- und Angebotseditor: Überschrift", () => {
  it("nennt bei der Zahlung Weg, Ziel, Fälligkeit und Skonto, mit Komma getrennt", () => {
    expect(zahlungKurz(zahlung)).toBe("Überweisung, 14 Tage, fällig 25.12.2026");
    expect(zahlungKurz({ ...zahlung, zahlungsart: "lastschrift", skonto: true })).toBe("SEPA-Lastschrift, 14 Tage, fällig 25.12.2026, Skonto");
    // Ohne gültiges Rechnungsdatum gibt es keine Fälligkeit
    expect(zahlungKurz({ ...zahlung, faellig: null })).toBe("Überweisung, 14 Tage");
  });

  it("nennt einen Tag in der Einzahl und ein leeres oder ungültiges Zahlungsziel gar nicht: Am Feld steht der Fehler", () => {
    expect(zahlungKurz({ ...zahlung, tage: 1, faellig: "2026-12-14" })).toBe("Überweisung, 1 Tag, fällig 14.12.2026");
    expect(zahlungKurz({ ...zahlung, tage: "", faellig: null })).toBe("Überweisung");
    expect(zahlungKurz({ ...zahlung, tage: "abc", faellig: null })).toBe("Überweisung");
    expect(zahlungKurz({ ...zahlung, tage: " 30 ", faellig: null })).toBe("Überweisung, 30 Tage");
  });

  it("nennt bei bereits bezahlter Rechnung nur das, beim Angebot nichts", () => {
    expect(zahlungKurz({ ...zahlung, zahlungsart: "bereits_bezahlt", skonto: true })).toBe("Bereits bezahlt");
    expect(zahlungKurz({ ...zahlung, rechnung: false })).toBe("");
  });

  it("nennt die Steuer, eine fremde Währung mit lesbarem Kurs und die Schalter", () => {
    expect(steuerKurz(steuer)).toBe("Inland: Regulär (19 %, 7 % oder 0 %)");
    expect(steuerKurz({ ...steuer, waehrung: "usd", kurs: " 1,0812 " })).toBe("Inland: Regulär (19 %, 7 % oder 0 %), USD (Kurs 1,0812)");
    // Ein Kurs, den der Editor nicht liest, steht nicht in der Überschrift: Am Feld steht der Fehler
    expect(steuerKurz({ ...steuer, waehrung: "USD", kurs: "abc" })).toBe("Inland: Regulär (19 %, 7 % oder 0 %), USD");
    // Euro ist die Vorgabe und steht nicht da, auch wenn im Feld noch ein Kurs stünde; Storno und Korrektur haben keine eigene Währung
    expect(steuerKurz({ ...steuer, kurs: "1,08" })).toBe("Inland: Regulär (19 %, 7 % oder 0 %)");
    expect(steuerKurz({ ...steuer, waehrung: null })).toBe("Inland: Regulär (19 %, 7 % oder 0 %)");
    // Angebot in Fremdwährung: Währung ohne Kurs
    expect(steuerKurz({ ...steuer, waehrung: "CHF", kurs: "" })).toBe("Inland: Regulär (19 %, 7 % oder 0 %), CHF");
    expect(steuerKurz({ ...steuer, grundstueck: true, arbeitskosten: true })).toBe(
      "Inland: Regulär (19 %, 7 % oder 0 %), Leistung am Grundstück, Arbeitskosten ausgewiesen",
    );
  });

  it("nennt Bestellnummer, Auftragsnummer, Lieferschein und Lieferanschrift, wenn gesetzt, ohne Leerzeichen", () => {
    expect(bezugKurz(bezug)).toBe("");
    expect(bezugKurz({ buyerOrderReference: " 4500012345 ", sellerOrderReference: "AN-2026-001", despatchAdviceReference: "LS-9", delivery: true })).toBe(
      "Bestellnr. 4500012345, Auftragsnr. AN-2026-001, Lieferschein LS-9, Lieferanschrift",
    );
    expect(bezugKurz({ ...bezug, buyerOrderReference: "   " })).toBe("");
  });

  it("nennt Rechnungsart, E-Rechnungsformat, Anhänge im XML und Sprache; beim Angebot nur die Sprache", () => {
    expect(dokumentKurz({ art: "Rechnung", format: "zugferd", anhaengeImXml: false, language: "de" })).toBe("Rechnung, ZUGFeRD, Deutsch");
    expect(dokumentKurz({ art: "Abschlagsrechnung", format: "xrechnung-ubl", anhaengeImXml: true, language: "en" })).toBe(
      "Abschlagsrechnung, XRechnung (UBL), Anhänge in der E-Rechnung, Englisch",
    );
    expect(dokumentKurz({ art: null, format: null, anhaengeImXml: false, language: "de" })).toBe("Deutsch");
  });
});

describe("Überschriften der eigenen Abschnitte", () => {
  it("zählt die Teile des Zahlungsplans", () => {
    expect(planKurz(0)).toBe("");
    expect(planKurz(1)).toBe("1 Teil");
    expect(planKurz(3)).toBe("3 Teile");
  });

  it("zählt die Anhänge", () => {
    expect(anhaengeKurz(0)).toBe("");
    expect(anhaengeKurz(1)).toBe("1 Datei");
    expect(anhaengeKurz(2)).toBe("2 Dateien");
  });
});

describe("Fehlerfeld → Abschnitt", () => {
  it("ordnet die Felder der Prüfung im Browser und die Pfade der Prüfung am Server dem Abschnitt zu", () => {
    const erwartet = {
      zahlung: [
        "term",
        "paymentTermDays",
        "paymentMethod",
        "paidVia",
        "paidOn",
        "mandateId",
        "bankverbindungId",
        "skonto",
        "factoring",
        "factoringName",
        "factoringIban",
        "factoringNotice",
      ],
      steuer: ["tax", "taxTreatment", "exemption", "exemptionReason", "currency", "exchangeRate", "exchangeRateDate", "propertyRetention"],
      bezug: [
        "buyerOrderReference",
        "sellerOrderReference",
        "despatchAdviceReference",
        "deliveryAddress",
        "deliveryName",
        "deliveryOrt",
        "deliveryGespeichert",
      ],
      dokument: ["variant", "advanceType", "format", "attachmentsInEInvoice", "language"],
      plan: ["plan", "paymentPlan", "paymentPlanInConfirmation"],
      rabatt: ["discount"],
    } as const;
    for (const [abschnitt, felder] of Object.entries(erwartet)) {
      for (const feld of felder) expect(abschnitteFuerFelder([feld]), feld).toEqual([{ abschnitt, feld }]);
    }
  });

  it("lässt Felder offener Bereiche und unbekannte Felder aus", () => {
    // Kopf und Positionen stehen immer offen
    expect(abschnitteFuerFelder(["issueDate", "contact", "serviceFrom", "serviceTo", "validUntil", "kind", "pos-3-menge", "unbekannt"])).toEqual([]);
    expect(abschnitteFuerFelder([])).toEqual([]);
  });

  it("öffnet den Gesamtrabatt bei jedem `discount`, auch neben einer Positionsmeldung: lieber zu viel öffnen als einen Fehler verbergen", () => {
    // Der Server nennt die Pfadteile flach: `lines.0.discount` ergibt lines, 0, discount, genau wie ein Gesamtrabatt neben einer Position
    expect(abschnitteFuerFelder(["lines", "0", "discount"])).toEqual([{ abschnitt: "rabatt", feld: "discount" }]);
    expect(abschnitteFuerFelder(["lines", "discount"])).toEqual([{ abschnitt: "rabatt", feld: "discount" }]);
    expect(abschnitteFuerFelder(["discount"])).toHaveLength(1);
  });

  it("nennt je Abschnitt das erste Feld, in der Reihenfolge der Meldung", () => {
    expect(abschnitteFuerFelder(["discount", "exchangeRate", "currency", "paymentPlan"])).toEqual([
      { abschnitt: "rabatt", feld: "discount" },
      { abschnitt: "steuer", feld: "exchangeRate" },
      { abschnitt: "plan", feld: "paymentPlan" },
    ]);
  });
});
