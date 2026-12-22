import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DocumentFields, DocumentRows } from "./-beleg-felder.ts";
import { abweichendeSteuer, positionenAusDetail } from "./-beleg-laden.ts";
import { saetzeDerPositionen } from "./-beleg-positionen.ts";
import { documentFieldErrors, documentFigures } from "./-beleg-pruefung.ts";
import { SteuerSatzHinweis, steuerHinweiseAmBeleg } from "./-beleg-steuer-satz.tsx";
import { BelegSummen } from "./-beleg-summen.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/*
 * Hinweis am Beleg, wenn die ausgewiesene Steuer nicht zu Netto × Satz passt (#2790, Beispiel A aus #2485, Beträge
 * erfunden). Geprüft wird der Weg vom gespeicherten Beleg in den Eingabestand des Formulars, so wie ihn die Seite öffnet:
 * Beträge je Satz, Positionen, Steuer laut Beleg.
 */

type Satz = { taxRate: 1900 | 700 | 0; net: number; tax: number };
/** Fall 1: Gutschrift als eigene Zeile zu 0 % — so ist es richtig */
const fall1 = {
  amounts: [
    { taxRate: 1900, net: 5_139, tax: 976, vorsteuerAnteil: null, originalNet: null, originalTax: null },
    { taxRate: 0, net: -24_000, tax: 0, vorsteuerAnteil: null, originalNet: null, originalTax: null },
  ] as never,
  positionen: [
    { category: "telefon", ownAccountId: null, description: "Grundpreise", taxRate: 1900, net: 5_139, tax: 976, originalNet: null },
    { category: "telefon", ownAccountId: null, description: "Gutschriften", taxRate: 0, net: -24_000, tax: 0, originalNet: null },
  ] as never,
};

/** Fall 2: die Gutschrift steckt im Satz der Hauptleistung, die Steuer laut Rechnung liegt vor */
const fall2 = {
  amounts: [{ taxRate: 1900, net: -18_861, tax: 976, vorsteuerAnteil: null, originalNet: null, originalTax: null }] as never,
  positionen: [{ category: "telefon", ownAccountId: null, description: "", taxRate: 1900, net: -18_861, tax: 976, originalNet: null }] as never,
};

/** Fall 3: wie Fall 2, aber die Steuer aus dem Netto gerechnet */
const fall3 = {
  amounts: [{ taxRate: 1900, net: -18_861, tax: -3_584, vorsteuerAnteil: null, originalNet: null, originalTax: null }] as never,
  positionen: [{ category: "telefon", ownAccountId: null, description: "", taxRate: 1900, net: -18_861, tax: -3_584, originalNet: null }] as never,
};

const felder = {
  supplierName: "Funknetz Mobil GmbH",
  supplierUstId: "",
  supplierContactId: null,
  invoiceNumber: "MF-0815",
  note: "",
  documentDate: "2026-11-04",
  dueDate: "",
  serviceFrom: "",
  serviceTo: "",
  currency: "EUR",
  reverseCharge: null,
  payment: "bank",
  vorsteuerAnteil: "",
  erstattetBezahltes: false,
  teilleistungen13b: false,
  confirmedRate: null,
  exchangeRate: "",
  exchangeRateGeladen: null,
  exchangeRateDate: "",
  assetMethod: "linear",
} as unknown as DocumentFields;

/** Der Beleg, wie ihn die Seite öffnet: Auslesung mit Positionen, Gesamt laut Beleg −178,85 € */
function beleg(betrag: { amounts: Detail["amounts"]; positionen: Detail["positionen"] }, gesamt: string | null) {
  return {
    amounts: betrag.amounts,
    positionen: betrag.positionen,
    document: { vorsteuerAbzug: true, currency: "EUR", reverseCharge: null, extractedBy: "ki", status: "offen", statedGross: -17_885 },
    privatanteilAmBeleg: false,
    kleinunternehmer: false,
    ohneVorsteuerabzug: false,
    lautBeleg: { steuer: {}, zeilen: true },
    gesamt,
  } as unknown as Detail;
}

/**
 * Eingabestand wie useDocumentRows ihn baut: Positionen aus dem Beleg, die Steuer je Satz laut Beleg, wo sie von der
 * gerechneten abweicht (abweichendeSteuer), dazu die Beträge je Satz aus den Positionen.
 */
function stand(betrag: Detail, gesamt: string, gehalten: Set<number> = new Set()) {
  const positionen = positionenAusDetail(betrag.positionen, betrag.amounts, false, "netto");
  const steuerLautBeleg = Object.fromEntries(
    abweichendeSteuer(betrag.positionen, betrag.amounts, false, true).map((a) => [a.taxRate, (a.tax / 100).toFixed(2).replace(".", ",")]),
  );
  const rows = {
    positionen,
    steuerLautBeleg,
    steuerGehalten: { current: gehalten },
    zusatzSaetze: [],
    verworfeneSaetze: [],
    vorsteuerAnteile: {},
    gesamt,
    basis: "netto",
  } as unknown as DocumentRows;
  const figures = documentFigures(felder, rows, betrag, false);
  return { rows, figures, hinweise: steuerHinweiseAmBeleg(figures as unknown as { parsed: Satz[] }, false) };
}

describe("Hinweis am Beleg: Steuer gegen Netto × Satz (#2790)", () => {
  it("Fall 1 bleibt still: 19 % mit 9,76 € und 0 % mit −240,00 €", () => {
    const { figures, hinweise } = stand(beleg(fall1, "-178,85"), "-178,85");
    expect(figures.rest).toBe(0);
    expect(hinweise).toEqual([]);
  });

  it("Fall 2 meldet am Beleg: 9,76 € statt 35,84 € auf −188,61 € zu 19 %", () => {
    const { rows, figures, hinweise } = stand(beleg(fall2, "-178,85"), "-178,85");
    // Die Steuer laut Rechnung steht im Eingabestand und weicht von der gerechneten ab
    expect(rows.steuerLautBeleg).toEqual({ 1900: "9,76" });
    expect(saetzeDerPositionen(rows.positionen, rows.steuerLautBeleg, "netto")).toEqual([{ taxRate: 1900, net: -18_861, tax: 976, berechnet: -3_584 }]);
    expect(hinweise).toHaveLength(1);
    expect((hinweise[0] ?? "").replace(/\u00a0/g, " ")).toContain("19 %");
    expect(hinweise[0]).toContain("9,76");
    expect(hinweise[0]).toContain("35,84");
    // Die Summe stimmt bei Fall 2: der Rest zum Gesamt laut Beleg ist 0
    expect(figures.rest).toBe(0);
  });

  it("eine von Haben festgehaltene Steuer gilt nicht als belegt", () => {
    // Beim Basiswechsel legt Haben die eigene Steuer in steuerLautBeleg ab; der Satz steht dann in steuerGehalten. Sie ist
    // gerechnet, nicht ausgewiesen, und darf keinen Hinweis auslösen.
    const { rows, hinweise } = stand(beleg(fall2, "-178,85"), "-178,85", new Set([1900]));
    expect(rows.steuerLautBeleg).toEqual({ 1900: "9,76" });
    expect(hinweise).toEqual([]);
  });

  it("Fall 3 bleibt in der Zeile still, der Rest zum Gesamt laut Beleg meldet 45,60 €", () => {
    const { figures, hinweise } = stand(beleg(fall3, "-178,85"), "-178,85");
    expect(hinweise).toEqual([]);
    expect(figures.rest).toBe(4_560);
    expect(documentFieldErrors(felder, stand(beleg(fall3, "-178,85"), "-178,85").rows, figures).rest).toContain("45,60");
  });

  it("zählt die Positionen eines Satzes für die Toleranz: vier Zeilen mit je eigener Rundung bleiben still", () => {
    // Vier Positionen zu 10,50 € mit je 2,00 € Steuer (1,995 € gerundet): ausgewiesen 8,00 €, aus 42,00 € netto 7,98 €.
    // 2 Cent liegen in der Toleranz von vier Positionen (3 Cent), nicht in der einer einzelnen (1 Cent)
    const position = { category: "buero", ownAccountId: null, description: "Papier", taxRate: 1900, net: 1_050, tax: 200, originalNet: null };
    const vierZeilen = {
      amounts: [{ taxRate: 1900, net: 4_200, tax: 800, vorsteuerAnteil: null, originalNet: null, originalTax: null }] as never,
      positionen: [position, position, position, position] as never,
    };
    const { rows, hinweise } = stand(beleg(vierZeilen, "50,00"), "50,00");
    expect(rows.steuerLautBeleg).toEqual({ 1900: "8,00" });
    expect(hinweise).toEqual([]);
  });

  it("ein gebuchter Beleg bekommt keinen Hinweis", () => {
    const { figures } = stand(beleg(fall2, "-178,85"), "-178,85");
    expect(steuerHinweiseAmBeleg(figures as unknown as { parsed: Satz[] }, true)).toEqual([]);
  });

  it("nennt bei einem Beleg in Fremdwährung deren Code statt €", () => {
    const { rows } = stand(beleg(fall2, "-178,85"), "-178,85");
    const figures = documentFigures({ ...felder, currency: "USD" }, rows, beleg(fall2, "-178,85"), false);
    const [hinweis = ""] = steuerHinweiseAmBeleg(figures as unknown as { parsed: Satz[]; foreign: boolean; currencyCode: string }, false);
    expect(hinweis.replace(/\u00a0/g, " ")).toContain("9,76 USD");
    expect(hinweis).not.toContain("€");
  });

  it("das Banner zeigt den Hinweis, ohne Hinweis rendert es nichts", () => {
    const html = renderToStaticMarkup(createElement(SteuerSatzHinweis, { hinweise: ["Steuersatz 19 %: Steuer 9,76 €"] }));
    expect(html).toContain("Steuersatz 19 %");
    expect(renderToStaticMarkup(createElement(SteuerSatzHinweis, { hinweise: [] }))).toBe("");
  });
});

/** `anzahl` gleiche Positionen; `betrag` steht im Feld, `net` ist ihr Netto */
const gleiche = (anzahl: number, taxRate: 1900 | 700, betrag: string, net: number) =>
  Array.from({ length: anzahl }, (_, i) => ({ key: taxRate + i, category: "miete", description: "Abschlag", taxRate, betrag, net, parentKey: null }));

/** Zwölf Abschläge zu 100,68 €: je Position 19,13 € Steuer (19,1292 gerundet), zusammen 229,56 €; aus 1.208,16 € netto 229,55 € */
const zwoelfAbschlaege = gleiche(12, 1900, "100,68", 10_068);

/** Die Summen, wie die Maske sie zeigt: Text der Tabelle je Zeile, dazu ob der Hinweis über dem Formular steht */
function summen(
  positionen: ReturnType<typeof gleiche>,
  steuerLautBeleg: Record<number, string>,
  {
    basis = "netto",
    reverseCharge = null,
    gebucht,
    gehalten = [],
  }: { basis?: "netto" | "brutto"; reverseCharge?: "eu" | null; gebucht?: Detail["amounts"]; gehalten?: number[] } = {},
) {
  const locked = gebucht !== undefined;
  const steuerGehalten = { current: new Set(gehalten) };
  const saetze = { steuerLautBeleg, steuerGehalten, zusatzSaetze: [], verworfeneSaetze: [], vorsteuerAnteile: {} };
  const zeilen = { positionen, ...saetze, gesamt: "", basis } as unknown as DocumentRows;
  const angaben = { ...felder, reverseCharge } as DocumentFields;
  const data = { ...beleg(fall1, null), amounts: gebucht ?? [], lautBeleg: null, issues: [] } as unknown as Detail;
  const figures = documentFigures(angaben, zeilen, data, locked);
  const f = { ...angaben, ...zeilen, ...figures, locked, readOnly: locked, error: () => undefined } as unknown as DocumentFormState;
  const html = renderToStaticMarkup(createElement(BelegSummen, { f, data })).replace(/\u00a0/g, " ");
  const zelle = (satz: string) =>
    new RegExp(`USt ${satz} %.*?</th><td class="num">(.*?)</td>`)
      .exec(html)?.[1]
      ?.replace(/<[^>]+>/g, " ")
      .trim();
  return { zelle, platzhalter: [...html.matchAll(/placeholder="([\d.,]+)"/g)].map((m) => m[1]), hinweis: steuerHinweiseAmBeleg(figures, locked).length > 0 };
}

describe("Zusatz „gerechnet …“ unter der USt-Summe (#3512)", () => {
  it("zwölf gleiche Positionen: 1 Cent aus der Rundung je Position bekommt keinen Zusatz, der Platzhalter bleibt gerechnet", () => {
    const { zelle, platzhalter, hinweis } = summen(zwoelfAbschlaege, { 1900: "229,56" });
    expect(zelle("19")).toBe("229,56 €");
    expect(platzhalter).toContain("229,55");
    expect(hinweis).toBe(false);
  });

  it("die Grenze ist die des Hinweises: 7 Cent bei zwölf Positionen still, 8 Cent mit Zusatz", () => {
    expect(summen(zwoelfAbschlaege, { 1900: "229,62" })).toMatchObject({ hinweis: false });
    expect(summen(zwoelfAbschlaege, { 1900: "229,62" }).zelle("19")).toBe("229,62 €");
    expect(summen(zwoelfAbschlaege, { 1900: "229,63" })).toMatchObject({ hinweis: true });
    expect(summen(zwoelfAbschlaege, { 1900: "229,63" }).zelle("19")).toMatch(/^229,63 €\s+gerechnet 229,55 €$/);
  });

  it("mehrere Steuersätze: Jeder Satz zählt nur seine eigenen Positionen", () => {
    // 2 Cent sind bei zwölf Positionen Rundung, bei der einen zu 7 % nicht
    const { zelle } = summen([...zwoelfAbschlaege, ...gleiche(1, 700, "100,00", 10_000)], { 1900: "229,57", 700: "7,02" });
    expect(zelle("19")).toBe("229,57 €");
    expect(zelle("7")).toMatch(/^7,02 €\s+gerechnet 7,00 €$/);
  });

  it("brutto eingegeben zählt wie beim Hinweis die Steuer aus dem Netto, nicht die Summe der gerundeten Positionen", () => {
    // 24 × 1,15 € brutto: 0,97 € und 0,18 € je Position, zusammen 4,32 €; aus 23,28 € netto sind es 4,42 €, erlaubt sind 14 Cent
    const positionen = gleiche(24, 1900, "1,15", 97);
    const innerhalb = summen(positionen, { 1900: "4,56" }, { basis: "brutto" });
    expect(innerhalb).toMatchObject({ hinweis: false });
    expect(innerhalb.zelle("19")).toBe("4,56 €");
    const ausserhalb = summen(positionen, { 1900: "4,57" }, { basis: "brutto" });
    expect(ausserhalb).toMatchObject({ hinweis: true });
    expect(ausserhalb.zelle("19")).toMatch(/^4,57 €\s+gerechnet 4,32 €$/);
  });

  it("§ 13b: Die Steuer rechnet Haben, ein stehen gebliebener Betrag laut Beleg bringt keinen Zusatz", () => {
    expect(summen(zwoelfAbschlaege, { 1900: "300,00" }, { reverseCharge: "eu" }).zelle("19")).toBe("229,55 €");
  });

  it("eine von Haben festgehaltene Steuer: Rundung ohne Zusatz, weit neben dem Satz mit, auch wenn der Hinweis schweigt", () => {
    expect(summen(zwoelfAbschlaege, { 1900: "229,56" }, { gehalten: [1900] }).zelle("19")).toBe("229,56 €");
    // „laut Beleg“ geleert und auf Netto umgeschaltet: Haben hält die 9,76 € fest, aus −188,61 € netto wären es −35,84 €
    const daneben = summen(gleiche(1, 1900, "-188,61", -18_861), { 1900: "9,76" }, { gehalten: [1900] });
    expect(daneben).toMatchObject({ hinweis: false });
    expect(daneben.zelle("19")).toMatch(/^9,76 €\s+gerechnet -35,84 €$/);
  });

  it("gebucht gilt die gebuchte Steuer, auch weit neben dem Satz ohne Zusatz", () => {
    const gebucht = [{ taxRate: 1900, net: 120_816, tax: 30_000, vorsteuerAnteil: null, originalNet: null, originalTax: null }] as never;
    expect(summen(zwoelfAbschlaege, { 1900: "300,00" }, { gebucht }).zelle("19")).toBe("300,00 €");
  });
});
