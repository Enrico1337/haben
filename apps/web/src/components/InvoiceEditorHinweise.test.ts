import { leistungsdatum } from "@haben/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ADVANCE_DOCS,
  FINALIZE_DIALOG_TEXT,
  FINALIZE_HINT,
  FORMAT_HINT,
  ForeignCurrencyHint,
  FOREIGN_CURRENCY_DOCS,
  KLEINBETRAG_ANSCHRIFT_HINT,
  kleinbetragOhneAnschrift,
  ServiceHint,
  serviceHintIds,
  serviceHintState,
  serviceHintText,
  vorFestschreibenText,
} from "./InvoiceEditorHinweise.tsx";

describe("Hinweise im Rechnungseditor (#1253)", () => {
  it("Leistungszeitraum: der Hinweis nennt das Datum, das gerade gilt, statt der Regel (#355)", () => {
    const leer = { issueDate: "2026-12-11", serviceFrom: "", serviceTo: "" };
    const html = renderToStaticMarkup(createElement(ServiceHint, { state: "normal", dates: leer }));
    expect(html).toContain(`id="${serviceHintIds("rechnung").von}"`);
    expect(html).toContain("Leer gilt das Rechnungsdatum (11.12.2026).");
    // advanceProcedure: Erst ein eingetragener Tag macht eine frühere Zahlung zur Vorauszahlung; das Wort führt in die Doku
    expect(html).toContain(
      `Erst mit Leistungstag erkennt Haben eine <a href="${ADVANCE_DOCS}" target="_blank" rel="noopener noreferrer">Vorauszahlung<span class="visually-hidden"> (öffnet in neuem Tab)</span></a>.`,
    );
    expect(serviceHintText("normal", { ...leer, serviceFrom: "2026-12-18" }).von).toBe(
      "Leistungsdatum 18.12.2026. Zahlungen vor dem 18.12.2026 gelten als Vorauszahlung.",
    );
    // Bei einem Zeitraum zählt sein Ende, wie in advanceProcedure (`performanceDate`)
    expect(serviceHintText("normal", { ...leer, serviceFrom: "2026-12-18", serviceTo: "2027-08-19" }).von).toBe(
      "Leistungszeitraum 18.12.2026 bis 19.08.2027. Zahlungen vor dem 19.08.2027 gelten als Vorauszahlung.",
    );
    expect(serviceHintText("rechnung", { ...leer, serviceTo: "2027-01-31" }).von).toBe("Leistungsdatum 31.01.2027.");
    // Ohne gültiges Rechnungsdatum nur die Regel
    expect(serviceHintText("rechnung", { ...leer, issueDate: "" }).von).toBe("Leer gilt das Rechnungsdatum.");
    expect(leistungsdatum({ belegdatum: "2026-11-19" })).toBe("2026-11-19");
    // Im Angebot gibt es kein Rechnungsdatum, und ohne Angabe steht keine Zeile im PDF
    expect(renderToStaticMarkup(createElement(ServiceHint, { state: "angebot", dates: leer }))).not.toContain("Rechnungsdatum");
  });

  it("Fremdwährung: kurz, drei Sätze, Währung und Kurs, die Folgen und ein Link in die Doku", () => {
    const html = renderToStaticMarkup(createElement(ForeignCurrencyHint, { currencyCode: "USD", rateInfo: "Kurs 1,0812 (09/2026)" }));
    expect(html).toContain('id="invoice-currency-hint"');
    expect(html).toContain("<strong>Kurs 1,0812 (09/2026). </strong>");
    expect(html).toContain("Beträge in USD, die Umsatzsteuer zusätzlich in Euro.");
    // Server (`resolveExchangeRate` in `stammdaten/exchange-rates.ts`): Ein leerer Kurs ist der Umsatzsteuer-Umrechnungskurs des Leistungsmonats nur, sobald er
    // veröffentlicht ist; sonst bleibt der Entwurf ohne Kurs und lässt sich nicht festschreiben
    expect(html).toContain("Gebucht wird in Euro; leerer Kurs = Umsatzsteuer-Umrechnungskurs des Leistungsmonats, sobald veröffentlicht.");
    expect(html).toContain("Kein GiroCode, keine Mahnung; Abschläge nur ohne deutsche Steuer oder als Teilleistung.");
    expect(html).toContain(`href="${FOREIGN_CURRENCY_DOCS}"`);
    expect(html).toContain('>Rechnungen in Fremdwährung<span class="visually-hidden"> (öffnet in neuem Tab)</span></a>');
    // Ohne den Link und die Kursangabe höchstens drei Viertel des früheren Texts (334 Zeichen); Einzelheiten stehen in der Doku
    const nurText = renderToStaticMarkup(createElement(ForeignCurrencyHint, { currencyCode: "USD", rateInfo: null }))
      .replace(/<a .*<\/a>/, "")
      .replace(/<[^>]+>/g, "")
      .trim();
    expect(nurText.length).toBeLessThanOrEqual(250);
    expect(renderToStaticMarkup(createElement(ForeignCurrencyHint, { currencyCode: "", rateInfo: null }))).toContain("Beträge in der Fremdwährung");
  });

  it("Format und Festschreiben: Entscheidungshilfe und Folge am Knopf", () => {
    expect(FORMAT_HINT).toMatch(/^ZUGFeRD passt für die meisten Kunden\. XRechnung nur, wenn der Kunde sie verlangt.*Leitweg-ID/);
    expect(FINALIZE_HINT).toBe("Danach nicht mehr änderbar, Haben vergibt die Nummer");
  });
});

/**
 * Jeder Zustand des Editors, in dem „Leistung von“ und „Leistung bis“ stehen, und ob jedes der beiden Felder leer bleiben darf. Gegen den
 * Server gelesen: Nur eine Abschlagsrechnung mit erbrachter Teilleistung verlangt „Leistung von“ (`finalizeIssues` in `invoice-finalize.ts`, „Leistungsdatum
 * der erbrachten Teilleistung fehlt“), „Leistung bis“ ist nie Pflicht. Die Schlussrechnung nimmt ohne Angabe ihr Rechnungsdatum (`leistungsdatum`),
 * ebenso Storno und Korrektur, die das Leistungsdatum des Originals übernehmen (`stornoOf` in `invoice-cancellation.ts`, auch für die Korrektur); das Angebot speichert
 * `null` (`quote-draft-schema.ts`, `serviceFrom` nullable) und zeigt dann keine Zeile. Nur an einer normalen Rechnung (kein Abschlag, EUR, regulär) löst ein eingetragener Tag das
 * Vorauszahlungsverfahren aus (`advanceProcedure` in `advance-procedure.ts`): Nur dort nennt der Hinweis die Steuerfolge der Zahlung vor der Leistung.
 */
const EUR = { currency: "EUR", taxTreatment: "regulaer" };
const ZUSTAENDE = [
  { name: "Rechnung (EUR, regulär)", editor: { kind: "rechnung", variant: null, advanceType: "anzahlung", ...EUR }, zustand: "normal", vonLeerErlaubt: true },
  {
    name: "Rechnung in USD",
    editor: { kind: "rechnung", variant: null, advanceType: "anzahlung", currency: "USD", taxTreatment: "regulaer" },
    zustand: "rechnung",
    vonLeerErlaubt: true,
  },
  {
    name: "Rechnung mit Reverse Charge",
    editor: { kind: "rechnung", variant: null, advanceType: "anzahlung", currency: "EUR", taxTreatment: "reverse_charge" },
    zustand: "rechnung",
    vonLeerErlaubt: true,
  },
  { name: "Storno", editor: { kind: "storno", variant: null, advanceType: "anzahlung", ...EUR }, zustand: "rechnung", vonLeerErlaubt: true },
  { name: "Korrektur", editor: { kind: "korrektur", variant: null, advanceType: "anzahlung", ...EUR }, zustand: "rechnung", vonLeerErlaubt: true },
  {
    name: "Abschlag als Anzahlung",
    editor: { kind: "rechnung", variant: "abschlag", advanceType: "anzahlung", ...EUR },
    zustand: "rechnung",
    vonLeerErlaubt: true,
  },
  {
    name: "Abschlag mit erbrachter Teilleistung",
    editor: { kind: "rechnung", variant: "abschlag", advanceType: "teilleistung", ...EUR },
    zustand: "teilleistung",
    vonLeerErlaubt: false,
  },
  { name: "Schlussrechnung", editor: { kind: "rechnung", variant: "schluss", advanceType: "anzahlung", ...EUR }, zustand: "rechnung", vonLeerErlaubt: true },
  { name: "Angebot", editor: { kind: "angebot", variant: null, advanceType: "anzahlung", ...EUR }, zustand: "angebot", vonLeerErlaubt: true },
] as const;

describe("Hinweis zu „Leistung von“ und „Leistung bis“ in jedem Zustand des Editors (#1253)", () => {
  it.each(ZUSTAENDE)("$name", ({ editor, zustand, vonLeerErlaubt }) => {
    const state = serviceHintState(editor);
    expect(state).toBe(zustand);
    const { von, bis } = serviceHintText(state, { issueDate: "2026-12-11", serviceFrom: "", serviceTo: "" });
    // „Leistung von“: was für leer gilt genau dann, wenn leer bleiben darf, sonst Pflicht
    expect(/^Leer\b/.test(von)).toBe(vonLeerErlaubt);
    expect(von.includes("Pflicht")).toBe(!vonLeerErlaubt);
    // „Leistung bis“ ist nie Pflicht, und was für leer gilt, steht dort wie bei „von“
    expect(bis).not.toContain("Pflicht");
    if (vonLeerErlaubt) expect(bis).toBe(von);
    // „Rechnungsdatum“ gibt es nur auf der Rechnung, nicht im Angebot und nicht im Hinweis zum Ende der Teilleistung
    const aufRechnung = zustand === "rechnung" || zustand === "normal";
    expect(von.includes("Rechnungsdatum")).toBe(aufRechnung);
    expect(bis.includes("Rechnungsdatum")).toBe(aufRechnung);
    // Die Vorauszahlung nennt der Hinweis nur dort, wo ein eingetragener Tag das Vorauszahlungsverfahren auslöst; ihre Steuerfolge
    // (im Voranmeldungszeitraum der Zahlung) steht in der Doku hinter dem Link, ohne Soll und Ist zu unterscheiden
    expect(von.includes("Vorauszahlung")).toBe(zustand === "normal");
    expect(bis.includes("Vorauszahlung")).toBe(zustand === "normal");
    expect(`${von} ${bis}`).not.toMatch(/Soll|Ist-/);
    // Ein eigener Hinweis je Feld nur, wenn die Texte sich unterscheiden
    const ids = serviceHintIds(state);
    expect(ids.von === ids.bis).toBe(von === bis);
  });
});

describe("Rückfrage beim Festschreiben einer Rechnung (#1253)", () => {
  it("Der Satz sagt nur, was in jedem Fall gilt: Nummer, PDF und XML, aber keine Buchung", () => {
    // Eine Anzahlungsanforderung bucht bei GmbH und UG nichts (`advanceInvoicePosting` in `advance-invoice.ts`, #750).
    // Nummer, PDF und XML entstehen immer. Mit „gebucht“ stimmte der Satz also nicht für die Anzahlung bei GmbH und UG.
    expect(FINALIZE_DIALOG_TEXT).not.toMatch(/buch/i);
    expect(FINALIZE_DIALOG_TEXT).toContain("Nummer");
    expect(FINALIZE_DIALOG_TEXT).toContain("PDF und XML");
  });
});

describe("Ein Feld leer, das andere gefüllt (#1253)", () => {
  it("Ein einzelner Tag gilt als Leistungsdatum, nur ohne beide gilt das Rechnungsdatum; der Hinweis nennt dann diesen Tag", () => {
    const belegdatum = "2026-11-19";
    expect(leistungsdatum({ belegdatum, leistungVon: "2026-11-01", leistungBis: null })).toBe("2026-11-01");
    expect(leistungsdatum({ belegdatum, leistungVon: null, leistungBis: "2026-11-30" })).toBe("2026-11-30");
    expect(leistungsdatum({ belegdatum, leistungVon: null, leistungBis: null })).toBe(belegdatum);
    for (const state of ["normal", "rechnung"] as const) {
      const { von, bis } = serviceHintText(state, { issueDate: belegdatum, serviceFrom: "", serviceTo: "2026-11-30" });
      expect(von).toMatch(/^Leistungsdatum 30\.11\.2026\./);
      expect(bis).toBe(von);
    }
  });
});

describe("Hinweis vor dem Festschreiben (#2108)", () => {
  it("nennt „Firmendaten:“ einmal vor allem, was dort fehlt", () => {
    expect(vorFestschreibenText(["Firmenname fehlt", "Anschrift unvollständig"], [])).toBe(
      "Vor dem Festschreiben: Firmendaten: Firmenname fehlt, Anschrift unvollständig.",
    );
  });

  it("trennt die übrigen Punkte mit Semikolon von den Firmendaten", () => {
    expect(vorFestschreibenText(["IBAN fehlt"], ["Kundennummer fehlt", "Kunde fehlt"])).toBe(
      "Vor dem Festschreiben: Firmendaten: IBAN fehlt; Kundennummer fehlt; Kunde fehlt.",
    );
    expect(vorFestschreibenText([], ["Kunde fehlt"])).toBe("Vor dem Festschreiben: Kunde fehlt.");
  });
});

// Kleinbetragsrechnung ohne vollständige Anschrift (#3639): Hinweis statt der Meldung „Anschrift des Kunden unvollständig“
describe("Hinweis zur Kleinbetragsrechnung", () => {
  const ohneStrasse = { strasse: "", plz: "20457", ort: "Hamburg" };
  const entwurf = {
    kind: "rechnung",
    variant: null,
    format: "zugferd",
    currency: "EUR",
    gross: 1_999,
    taxTreatment: "regulaer",
    contact: ohneStrasse,
  } as const;

  it("gilt bis 250 € bei unvollständiger Anschrift, auch für Kleinunternehmer", () => {
    expect(kleinbetragOhneAnschrift(entwurf)).toBe(true);
    expect(kleinbetragOhneAnschrift({ ...entwurf, taxTreatment: "kleinunternehmer", gross: 25_000 })).toBe(true);
  });

  it("fehlt bei vollständiger Anschrift, ohne Kunden, im Angebot und über 250 €", () => {
    expect(kleinbetragOhneAnschrift({ ...entwurf, contact: { ...ohneStrasse, strasse: "Hafenweg 3" } })).toBe(false);
    expect(kleinbetragOhneAnschrift({ ...entwurf, contact: null })).toBe(false);
    expect(kleinbetragOhneAnschrift({ ...entwurf, kind: "angebot" })).toBe(false);
    expect(kleinbetragOhneAnschrift({ ...entwurf, gross: 25_001 })).toBe(false);
    expect(kleinbetragOhneAnschrift({ ...entwurf, format: "xrechnung-cii" })).toBe(false);
  });

  it("nennt erst die Folge, dann den Paragrafen", () => {
    expect(KLEINBETRAG_ANSCHRIFT_HINT).toBe("Die Anschrift des Kunden ist nicht nötig: Bis 250 € genügt eine Kleinbetragsrechnung (§ 33 UStDV).");
  });
});
