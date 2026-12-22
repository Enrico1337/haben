import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { VorsteuerAnteil, steuerSpalte } from "../../../components/VorsteuerAnteil.tsx";
import type { DocumentFields, DocumentRows } from "./-beleg-felder.ts";
import { positionenAusDetail } from "./-beleg-laden.ts";
import { neuerAnteil } from "./-beleg-privatanteil.ts";
import { type DocumentFigures, documentFieldErrors, documentFigures, documentInput, NUR_BEIM_BUCHEN } from "./-beleg-pruefung.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

// Ein gesetztes, dann ausgeblendetes Häkchen „Teilleistungen je Monat“ schickt das Formular als „nein“ (sonst lehnt das
// Schema des Servers das Speichern ab)
describe("documentInput: Teilleistungen je Monat (#2182)", () => {
  const felder = (reverseCharge: string | null, serviceFrom: string, serviceTo: string) =>
    ({
      ...{ supplierName: "Beispiel Cloud Ltd.", supplierUstId: "", supplierContactId: null, invoiceNumber: "A-1", note: "" },
      ...{ documentDate: "2026-04-05", dueDate: "", serviceFrom, serviceTo },
      ...{ payment: "bank", vorsteuerAnteil: "", erstattetBezahltes: false, reverseCharge, teilleistungen13b: true },
      ...{ exchangeRate: "", exchangeRateGeladen: null, exchangeRateDate: "", assetMethod: "linear" },
    }) as unknown as DocumentFields;
  const zahlen = { parsed: [], foreign: false, gross: 30_000, currencyCode: "EUR", category: "software", rest: null } as unknown as DocumentFigures;
  const zeilen = { positionen: [], steuerLautBeleg: {}, zusatzSaetze: [], verworfeneSaetze: [], vorsteuerAnteile: {}, gesamt: "" } as unknown as DocumentRows;

  it("gilt nur, wo das Häkchen zu sehen ist", () => {
    expect(documentInput(felder("eu", "2026-01-01", "2026-03-31"), zeilen, zahlen).teilleistungen13b).toBe(true);
    expect(documentInput(felder("drittland", "2026-01-01", "2026-03-31"), zeilen, zahlen).teilleistungen13b).toBe(false);
    expect(documentInput(felder("eu", "2026-01-15", "2026-02-10"), zeilen, zahlen).teilleistungen13b).toBe(false);
  });

  it("gilt nicht in Fremdwährung und nicht an einer Gutschrift", () => {
    const usd = { ...zahlen, foreign: true, currencyCode: "USD" } as DocumentFigures;
    const gutschrift = { ...zahlen, gross: -30_000 } as DocumentFigures;
    expect(documentInput(felder("eu", "2026-01-01", "2026-03-31"), zeilen, usd).teilleistungen13b).toBe(false);
    expect(documentInput(felder("eu", "2026-01-01", "2026-03-31"), zeilen, gutschrift).teilleistungen13b).toBe(false);
  });

  it("zeigt am Häkchen, wenn der Zeitraum nicht aus ganzen Monaten besteht", () => {
    expect(documentFieldErrors(felder("eu", "2026-01-15", "2026-04-14"), zeilen, zahlen).teilleistungen13b).toBeNull();
    expect(documentFieldErrors(felder("eu", "2026-01-15", "2026-03-31"), zeilen, zahlen).teilleistungen13b).toMatch(/am 14\.03\.2026 oder am 14\.04\.2026/);
  });
});

// Formular mit Positionen (#1975): Die Kontierung steht in den Positionen, je Satz geht nur die Steuer laut Beleg mit
describe("Belegformular mit Positionen (#1975)", () => {
  const felder = {
    ...{ supplierName: "Funknetz Mobil GmbH", supplierUstId: "", supplierContactId: null, invoiceNumber: "MF-0815", note: "" },
    ...{ documentDate: "2026-11-04", dueDate: "", serviceFrom: "", serviceTo: "", currency: "EUR", reverseCharge: null },
    ...{ payment: "bank", vorsteuerAnteil: "", erstattetBezahltes: false, teilleistungen13b: false, confirmedRate: null },
    ...{ exchangeRate: "", exchangeRateGeladen: null, exchangeRateDate: "", assetMethod: "linear" },
  } as unknown as DocumentFields;
  const data = { document: { vorsteuerAbzug: true }, privatanteilAmBeleg: false, kleinunternehmer: false, ohneVorsteuerabzug: false } as unknown as Detail;
  const positionen = positionenAusDetail(
    [
      { category: "telefon", ownAccountId: null, description: "Tarif Business M", taxRate: 1900, net: 2_940, tax: 559, originalNet: null },
      { category: null, ownAccountId: null, description: "Datenoption 10 GB", taxRate: 1900, net: 832, tax: 158, originalNet: null },
    ],
    [],
    false,
    "brutto",
  );
  const zeilen = (gesamt: string, steuer: Record<number, string> = {}) =>
    ({ positionen, steuerLautBeleg: steuer, zusatzSaetze: [], verworfeneSaetze: [], vorsteuerAnteile: {}, gesamt }) as unknown as DocumentRows;

  it("schickt Positionen, Gesamt laut Beleg und keine Kategorie am Beleg", () => {
    const z = zeilen("45,90");
    const input = documentInput(felder, z, documentFigures(felder, z, data, false));
    expect(input).toMatchObject({ statedGross: 4_590 });
    for (const feld of ["category", "ownAccountId", "privateShare", "splits"]) expect(input).not.toHaveProperty(feld);
    expect(input.positions.map((p) => [p.category, p.net])).toEqual([
      ["telefon", 2_940],
      [null, 832],
    ]);
    expect(input.amounts).toEqual([{ taxRate: 1900, net: 3_772, tax: 717, vorsteuerAnteil: null }]);
  });

  it("Steuer laut Beleg geht je Satz mit und zählt im Rest", () => {
    const z = zeilen("45,91", { 1900: "7,18" });
    const zahlen = documentFigures(felder, z, data, false);
    expect(documentInput(felder, z, zahlen).amounts[0]).toMatchObject({ tax: 718 });
    expect(zahlen.rest).toBe(4_591 - 3_772 - 718);
  });

  it("Entnahmen je Satz für die Vorsteuervorschau; Prozentsatz nur am festgeschriebenen Altbestand (#1975)", () => {
    const mitAnteil = [positionen[0]!, neuerAnteil(positionen[0]!.key, 999, "40", 1900), positionen[1]!];
    const z = { ...zeilen("45,90"), positionen: mitAnteil } as DocumentRows;
    const zahlen = documentFigures(felder, z, data, false);
    expect(zahlen.entnahmen).toEqual(new Map([[1900, { net: 1_176, tax: 224 }]]));
    expect(zahlen.privateShareAmBeleg).toBe(0);
    const alt = { ...data, amounts: [], privatanteilAmBeleg: true, document: { vorsteuerAbzug: true, privateShare: 25 } } as unknown as Detail;
    expect(documentFigures(felder, zeilen(""), alt, true).privateShareAmBeleg).toBe(25);
    // Ein ungültiger Anteil: keine Entnahmen, die Vorschau wartet (#1221)
    const ungueltig = { ...z, positionen: [positionen[0]!, neuerAnteil(positionen[0]!.key, 998, "150", 1900)] } as DocumentRows;
    expect(documentFigures(felder, ungueltig, data, false).entnahmen).toBeNull();
  });

  it("ein eingegebener Privatanteil unter einer leeren Position hält das Speichern an, statt still zu verschwinden (Codex #2467)", () => {
    const leer = { ...positionen[1]!, key: 777, category: "" as const, description: "", betrag: "", net: 0 };
    const anteil = { ...neuerAnteil(777, 778, "", 1900), privatBetrag: "15,00" };
    const z = { ...zeilen("45,90"), positionen: [...positionen, leer, anteil] } as DocumentRows;
    const fehler = documentFieldErrors(felder, z, documentFigures(felder, z, data, false));
    expect(fehler["position-privat-betrag-778"]).toBe("Trag zuerst den Betrag der Position darüber ein.");
    expect(NUR_BEIM_BUCHEN(z.positionen)).not.toContain("position-privat-betrag-778");
    // Ein Prozentsatz aus „Position hinzufügen“ unter einer leeren Position hält nichts an
    const nurProzent = { ...z, positionen: [...positionen, leer, neuerAnteil(777, 778, "40", 1900)] } as DocumentRows;
    expect(documentFieldErrors(felder, nurProzent, documentFigures(felder, nurProzent, data, false))["position-privat-betrag-778"]).toBeNull();
  });

  it("eingegebene Flächen unter einer leeren Position halten das Speichern an, statt still zu verschwinden (Codex #2796)", () => {
    const leer = { ...positionen[1]!, key: 777, category: "miete" as const, description: "", betrag: "", net: 0 };
    const flaeche = { ...neuerAnteil(777, 778, "", 1900), flaeche: { business: "14,77", total: "80,42" } };
    const z = { ...zeilen("45,90"), positionen: [...positionen, leer, flaeche] } as DocumentRows;
    const fehler = documentFieldErrors(felder, z, documentFigures(felder, z, data, false));
    expect(fehler["position-privat-778"]).toBe("Trag zuerst den Betrag der Position darüber ein.");
    expect(NUR_BEIM_BUCHEN(z.positionen)).not.toContain("position-privat-778");
    // Leer aus dem Menü gewählt hält nichts an
    const unberuehrt = { ...z, positionen: [...positionen, leer, { ...flaeche, flaeche: { business: "", total: "" } }] } as DocumentRows;
    expect(documentFieldErrors(felder, unberuehrt, documentFigures(felder, unberuehrt, data, false))["position-privat-778"]).toBeNull();
  });

  it("Kategorie und Rest halten nur das Buchen an", () => {
    const z = zeilen("45,90");
    const fehler = documentFieldErrors(felder, z, documentFigures(felder, z, data, false));
    expect(fehler[`position-kategorie-${positionen[1]!.key}`]).toBe("Wähle die Kategorie.");
    expect(fehler.rest).toMatch(/1,01\s€ sind noch nicht verteilt/);
    const offen = Object.entries(fehler).filter(([key, text]) => text && !NUR_BEIM_BUCHEN(positionen).includes(key));
    expect(offen).toEqual([]);
  });

  it("Review #2463: Bei einer Gutschrift fehlt ein negativer Rest, ein positiver ist zu viel verteilt (Fehler vor dem Buchen)", () => {
    const gutschrift = positionenAusDetail(
      [{ category: "telefon", ownAccountId: null, description: "Gutschrift Tarif", taxRate: 1900, net: -5_000, tax: -950, originalNet: null }],
      [],
      false,
      "brutto",
    );
    const rest = (gesamt: string) => {
      const z = {
        positionen: gutschrift,
        steuerLautBeleg: {},
        zusatzSaetze: [],
        verworfeneSaetze: [],
        vorsteuerAnteile: {},
        gesamt,
      } as unknown as DocumentRows;
      return documentFieldErrors(felder, z, documentFigures(felder, z, data, false)).rest;
    };
    expect(rest("-119,00")).toMatch(/59,50\s€ sind noch nicht verteilt/);
    expect(rest("-50,00")).toMatch(/9,50\s€ zu viel verteilt/);
  });

  it("ohne Gesamt laut Beleg kein Abgleich, ein unlesbares hält an", () => {
    expect(documentFigures(felder, zeilen(""), data, false).rest).toBeNull();
    const z = zeilen("45,9x");
    expect(documentFieldErrors(felder, z, documentFigures(felder, z, data, false)).gesamt).not.toBeNull();
  });

  it("eine Steuer laut Beleg zu einem Satz ohne Position hält nichts an, ihr Feld ist weg (Review #2463)", () => {
    const z = zeilen("45,90", { 700: "1,2x" });
    const zahlen = documentFigures(felder, z, data, false);
    expect(zahlen.saetze).not.toBeNull();
    expect(documentFieldErrors(felder, z, zahlen)["steuer-700"]).toBeUndefined();
    expect(documentInput(felder, z, zahlen).amounts.map((a) => a.taxRate)).toEqual([1900]);
  });

  it("eine Zeile ohne Position mit Betrag hält an: gelesen nur das Buchen, getippt auch das Speichern (#1975)", () => {
    const z = { ...zeilen("45,90", { 700: "7,33" }), zusatzSaetze: [700] } as DocumentRows;
    const fehler = documentFieldErrors(felder, z, documentFigures(felder, z, data, false));
    expect(fehler["steuer-ohne-position-700"]).toMatch(/hat keine Position/);
    expect(NUR_BEIM_BUCHEN(z.positionen, [700])).toContain("steuer-ohne-position-700");
    expect(NUR_BEIM_BUCHEN(z.positionen)).not.toContain("steuer-ohne-position-700");
  });

  it("ein verworfener gelesener Satz geht beim Speichern mit, außer eine Position hat ihn wieder (#1975)", () => {
    const verworfen = (saetze: number[]) => ({ ...zeilen("45,90"), verworfeneSaetze: saetze }) as DocumentRows;
    expect(documentInput(felder, verworfen([700]), documentFigures(felder, verworfen([700]), data, false)).lautBelegVerworfen).toEqual([700]);
    expect(documentInput(felder, verworfen([1900]), documentFigures(felder, verworfen([1900]), data, false)).lautBelegVerworfen).toEqual([]);
  });

  it("eine geleerte Zeile ohne Position geht beim Speichern als verworfen mit, sonst käme die gelesene Steuer wieder (Review #2718)", () => {
    const geleert = { ...zeilen("45,90", { 700: " " }), zusatzSaetze: [700] } as DocumentRows;
    expect(documentInput(felder, geleert, documentFigures(felder, geleert, data, false)).lautBelegVerworfen).toEqual([700]);
    const gefuellt = { ...zeilen("45,90", { 700: "7,33" }), zusatzSaetze: [700] } as DocumentRows;
    expect(documentInput(felder, gefuellt, documentFigures(felder, gefuellt, data, false)).lautBelegVerworfen).toEqual([]);
  });

  it("festgeschrieben gilt die gebuchte Steuer je Satz, nicht die neu gerechnete (Review #2463)", () => {
    const gebucht = { ...data, document: { ...data.document, currency: "EUR" }, amounts: [{ taxRate: 1900, net: 3_772, tax: 716 }] } as unknown as Detail;
    const [satz] = documentFigures(felder, zeilen(""), gebucht, true).saetze!;
    expect(satz).toMatchObject({ tax: 716, berechnet: 716 });
  });
});

// Gegenprobe aus dem Review #2463: Bei § 13b bucht Haben die gerechnete Steuer, auch wenn noch eine Steuer laut Beleg im
// Formular steht; in Fremdwährung rechnet sie der Server
describe("§ 13b: die Steuer rechnet Haben", () => {
  const felder = (currency: string) =>
    ({
      ...{ supplierName: "Cloud Ltd.", supplierUstId: "", supplierContactId: null, invoiceNumber: "A-1", note: "" },
      ...{ documentDate: "2026-11-04", dueDate: "", serviceFrom: "", serviceTo: "", currency, reverseCharge: "drittland" },
      ...{ payment: "bank", vorsteuerAnteil: "", erstattetBezahltes: false, teilleistungen13b: false, confirmedRate: null },
      ...{ exchangeRate: currency === "EUR" ? "" : "1,1", exchangeRateGeladen: null, exchangeRateDate: "", assetMethod: "linear" },
    }) as unknown as DocumentFields;
  const data = { document: { vorsteuerAbzug: true }, privatanteilAmBeleg: false, kleinunternehmer: false, ohneVorsteuerabzug: false } as unknown as Detail;
  const zeilen = (fremd: boolean) =>
    ({
      positionen: positionenAusDetail(
        [{ category: "software", ownAccountId: null, description: "Lizenz", taxRate: 1900, net: 12_345, tax: 0, originalNet: 12_345 }],
        [],
        fremd,
        "netto",
      ),
      steuerLautBeleg: { 1900: "5,00" },
      zusatzSaetze: [],
      verworfeneSaetze: [],
      vorsteuerAnteile: {},
      gesamt: "",
      basis: "netto",
    }) as unknown as DocumentRows;

  it("Euro: gerechnete Steuer statt der stehen gebliebenen laut Beleg", () => {
    const f = felder("EUR");
    const z = zeilen(false);
    expect(documentInput(f, z, documentFigures(f, z, data, false)).amounts[0]).toMatchObject({ net: 12_345, tax: 2_346 });
  });

  it("Fremdwährung: keine Steuer laut Beleg, der Server rechnet sie", () => {
    const f = felder("USD");
    const z = zeilen(true);
    expect(documentInput(f, z, documentFigures(f, z, data, false)).amounts[0]).toMatchObject({ originalNet: 12_345, originalTax: null });
  });
});

// Review #2463: Eine Entnahme ohne Verweis (Altbestand vor parent_id, KI-Auslesung) ist eine eigene Position, zählt für die
// Kategorie des Belegs aber nicht mit, wie beim Server (belegKategorie, einzigeKontierung ohne Entnahmen)
describe("Kategorie des Belegs neben einer Entnahme ohne Verweis (Review #2463)", () => {
  const felder = {
    ...{ supplierName: "Technik GmbH", supplierUstId: "", supplierContactId: null, invoiceNumber: "R-1", note: "" },
    ...{ documentDate: "2026-11-04", dueDate: "", serviceFrom: "", serviceTo: "", currency: "EUR", reverseCharge: null },
    ...{ payment: "bank", vorsteuerAnteil: "", erstattetBezahltes: false, teilleistungen13b: false, confirmedRate: null },
    ...{ exchangeRate: "", exchangeRateGeladen: null, exchangeRateDate: "", assetMethod: "linear", assetName: "Laptop", assetKind: "computer" },
    ...{ assetYears: "3" },
  } as unknown as DocumentFields;
  const data = { document: { vorsteuerAbzug: true }, privatanteilAmBeleg: false, kleinunternehmer: false, ohneVorsteuerabzug: false } as unknown as Detail;

  it("Anlage mit Privatanteil aus der Zeit vor dem Verweis bleibt eine Anlage", () => {
    const positionen = positionenAusDetail(
      [
        { category: "anlage", ownAccountId: null, description: "Laptop", taxRate: 1900, net: 140_000, tax: 26_600, originalNet: null },
        { category: "privatentnahme", ownAccountId: null, description: "Privatanteil", taxRate: 1900, net: 60_000, tax: 11_400, originalNet: null },
      ],
      [],
      false,
      "brutto",
    );
    const z = {
      positionen,
      steuerLautBeleg: {},
      zusatzSaetze: [],
      verworfeneSaetze: [],
      vorsteuerAnteile: {},
      gesamt: "",
      basis: "brutto",
    } as unknown as DocumentRows;
    const zahlen = documentFigures(felder, z, data, false);
    expect(zahlen.category).toBe("anlage");
    expect(documentInput(felder, z, zahlen).asset).not.toBeNull();
  });
});

// Vorsteuervorschau im Entwurf mit mehreren Betrieben (#484): dieselbe Auflösung je Position wie beim Buchen
describe("Vorsteuervorschau mit Betrieben (#484)", () => {
  const felder = {
    ...{ supplierName: "Beispiel Telekom GmbH", supplierUstId: "", supplierContactId: null, invoiceNumber: "T-1", note: "" },
    ...{ documentDate: "2026-09-15", dueDate: "", serviceFrom: "", serviceTo: "", currency: "EUR", reverseCharge: null },
    ...{ payment: "bank", vorsteuerAnteil: "", erstattetBezahltes: false, teilleistungen13b: false, confirmedRate: null },
    ...{ exchangeRate: "", exchangeRateGeladen: null, exchangeRateDate: "", assetMethod: "linear" },
  } as unknown as DocumentFields;
  // Photovoltaik als Rückfall mit Abzug (erbt die Firma), Lehrtätigkeit nach § 4 UStG ohne Abzug
  const data = {
    document: { vorsteuerAbzug: true },
    privatanteilAmBeleg: false,
    kleinunternehmer: false,
    ohneVorsteuerabzug: false,
    kostenstellen: [
      { id: "k-pv", betriebId: "b-pv" },
      { id: "k-lehre", betriebId: "b-lehre" },
    ],
    betriebe: [
      { id: "b-pv", isFallback: true, ohneVorsteuerabzug: null },
      { id: "b-lehre", isFallback: false, ohneVorsteuerabzug: true },
    ],
  } as unknown as Detail;
  const telefon = (kost1Id: string) => ({
    category: "telefon",
    ownAccountId: null,
    kost1Id,
    description: "",
    taxRate: 1900 as const,
    net: 4_000,
    tax: 760,
    originalNet: null,
  });
  const vorschau = (kosten: string[], daten = data) => {
    const z = {
      positionen: positionenAusDetail(kosten.map(telefon), [], false, "netto"),
      steuerLautBeleg: {},
      zusatzSaetze: [],
      verworfeneSaetze: [],
      vorsteuerAnteile: {},
      gesamt: "",
    } as unknown as DocumentRows;
    const zahlen = documentFigures(felder, z, daten, false);
    const rows = zahlen.parsed.map((p, i) => ({ key: i, taxRate: p.taxRate, net: p.net, tax: p.tax, vorsteuerAnteil: "" }));
    const props = { rows, beleg: zahlen.vorsteuerBeleg, privateShare: 0, asset: false, onChange() {}, onRateChange() {} };
    return { html: renderToStaticMarkup(createElement(VorsteuerAnteil, props)), spalte: steuerSpalte(null, zahlen.vorsteuerBeleg, rows) };
  };

  it("Telefonbeleg je zur Hälfte in Photovoltaik und Lehrtätigkeit zeigt die halbe Vorsteuer wie „So wird gebucht“", () => {
    const { html, spalte } = vorschau(["k-pv", "k-lehre"]);
    expect(html).toMatch(/Abziehbare Vorsteuer <strong class="amount">7,60\s€/);
    expect(html).toMatch(/Nicht abziehbare Steuer <span class="amount">7,60\s€/);
    expect(html).toContain("Leer gilt je Position die Vorgabe ihres Betriebs.");
    expect(spalte).toBe("Vorsteuer");
  });

  it("ein Beleg nur in der Lehrtätigkeit zeigt keine Vorsteuer und heißt Umsatzsteuer", () => {
    const { html, spalte } = vorschau(["k-lehre"]);
    expect(html).toMatch(/Abziehbare Vorsteuer <strong class="amount">0,00\s€/);
    expect(html).toMatch(/Nicht abziehbare Steuer <span class="amount">7,60\s€/);
    expect(html).toContain("Leer gilt die Vorgabe des Betriebs von 0 %.");
    expect(spalte).toBe("Umsatzsteuer");
  });

  it("Firma ohne Abzug, Betrieb ausdrücklich mit: der Betrieb entscheidet, auch bei mehreren Betrieben mit Abzug", () => {
    const arzt = {
      ...data,
      ohneVorsteuerabzug: true,
      betriebe: [
        { id: "b-pv", isFallback: true, ohneVorsteuerabzug: false },
        { id: "b-lehre", isFallback: false, ohneVorsteuerabzug: false },
      ],
    } as unknown as Detail;
    expect(vorschau(["k-pv"], arzt).html).toMatch(/Abziehbare Vorsteuer <strong class="amount">7,60\s€/);
    expect(vorschau(["k-pv", "k-lehre"], arzt).html).toMatch(/Abziehbare Vorsteuer <strong class="amount">15,20\s€/);
  });
});

// „Bezahlt am“ (#3625): optional bei „Privat bezahlt“, vorbelegt mit dem Belegdatum, leer = Belegdatum; nie davor
describe("„Bezahlt am“ bei privat bezahlt (#3625)", () => {
  const felder = (payment: "bank" | "privat" | "kasse", documentDate: string, paidAt: string) =>
    ({
      ...{ supplierName: "Beispiel Cloud Ltd.", supplierUstId: "", supplierContactId: null, invoiceNumber: "A-1", note: "" },
      ...{ documentDate, dueDate: "", serviceFrom: "", serviceTo: "" },
      ...{ payment, paidAt, vorsteuerAnteil: "", erstattetBezahltes: false, reverseCharge: null, teilleistungen13b: false },
      ...{ exchangeRate: "", exchangeRateGeladen: null, exchangeRateDate: "", assetMethod: "linear" },
    }) as unknown as DocumentFields;
  const zahlen = { parsed: [], foreign: false, gross: 11_900, currencyCode: "EUR", category: "software", rest: null } as unknown as DocumentFigures;
  const zeilen = { positionen: [], steuerLautBeleg: {}, zusatzSaetze: [], verworfeneSaetze: [], vorsteuerAnteile: {}, gesamt: "" } as unknown as DocumentRows;
  const fehler = (payment: "bank" | "privat" | "kasse", documentDate: string, paidAt: string, today = "2027-01-05") =>
    documentFieldErrors(felder(payment, documentDate, paidAt), zeilen, zahlen, today).paidAt;

  it("schickt einen abweichenden Tag mit; leer oder das Belegdatum bleibt ohne Angabe", () => {
    expect(documentInput(felder("privat", "2026-12-28", "2027-01-04"), zeilen, zahlen).paidAt).toBe("2027-01-04");
    expect(documentInput(felder("privat", "2026-12-28", ""), zeilen, zahlen).paidAt).toBeNull();
    expect(documentInput(felder("privat", "2026-12-28", "2026-12-28"), zeilen, zahlen).paidAt).toBeNull();
    // Bei anderer Zahlungsart geht kein „Bezahlt am“ mit, auch wenn es noch im Zustand steht
    expect(documentInput(felder("bank", "2026-12-28", "2027-01-04"), zeilen, zahlen).paidAt).toBeNull();
  });

  it("hält vor dem Belegdatum und am Tag in der Zukunft an und verlangt ein Belegdatum", () => {
    expect(fehler("privat", "2026-12-28", "2026-12-27")).toBe("„Bezahlt am“ darf nicht vor dem Belegdatum liegen.");
    expect(fehler("privat", "", "2027-01-04")).toBe("Trag zuerst das Belegdatum ein.");
    expect(fehler("privat", "2026-12-28", "")).toBeNull();
    expect(fehler("privat", "2026-12-28", "2026-12-28")).toBeNull();
    expect(fehler("privat", "2026-12-28", "2027-01-04")).toBeNull();
    expect(fehler("privat", "2026-12-28", "2027-01-06")).toBe("„Bezahlt am“ darf nicht in der Zukunft liegen.");
    // Gleich dem Belegdatum geht nichts mit (documentInput): auch an einem Belegdatum in der Zukunft kein Fehler
    expect(fehler("privat", "2027-01-10", "2027-01-10")).toBeNull();
    expect(fehler("bank", "2026-12-28", "2026-12-27")).toBeNull();
  });
});
