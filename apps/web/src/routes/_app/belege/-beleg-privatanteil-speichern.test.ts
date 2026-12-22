import { formatDecimal, type SelfAssessedTax } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import { documentInputSchema } from "../../../server/modules/belege/beleg-schema.ts";
import { betraegeDerEingabe, positionenDerEingabe } from "../../../server/modules/belege/beleg-eingabe.ts";
import type { DocumentFields, DocumentRows } from "./-beleg-felder.ts";
import { aenderePositionen, type Basis, ohneNullProzent, type PositionState, positionenFuerSpeichern, wechsleBasis } from "./-beleg-positionen.ts";
import { abweichendeSteuer, positionenAusDetail } from "./-beleg-laden.ts";
import { neuerAnteil } from "./-beleg-privatanteil.ts";
import { documentFieldErrors, documentFigures, documentInput } from "./-beleg-pruefung.ts";
import { betrieblichJeSatz, privatanteilDerVorschau } from "./-beleg-summen.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";

// beleg-eingabe.ts rechnet ohne Datenbank, holt aber über positionen.ts den Client; ohne DATABASE_URL (Testteil der CI)
// schlüge schon der Import fehl
vi.mock("../../../server/db/index.ts", () => ({ db: {}, schema: {} }));

// Privatanteil „davon privat“ über Speichern und Neuöffnen (#1975, Befunde aus dem Review von #2467)

const felder = (currency = "EUR") =>
  ({
    ...{ supplierName: "Funknetz Mobil GmbH", supplierUstId: "", supplierContactId: null, invoiceNumber: "MF-0815", note: "" },
    ...{ documentDate: "2026-11-04", dueDate: "", serviceFrom: "", serviceTo: "", currency, reverseCharge: null },
    ...{ payment: "bank", vorsteuerAnteil: "", erstattetBezahltes: false, teilleistungen13b: false, confirmedRate: null },
    ...{ exchangeRate: currency === "EUR" ? "" : "1,0812", exchangeRateGeladen: null, exchangeRateDate: "", assetMethod: "linear" },
  }) as unknown as DocumentFields;
const data = {
  document: { vorsteuerAbzug: true },
  amounts: [],
  privatanteilAmBeleg: false,
  kleinunternehmer: false,
  ohneVorsteuerabzug: false,
} as unknown as Detail;
const zeilen = (positionen: unknown[], steuerLautBeleg: Record<number, string> = {}) =>
  ({ positionen, steuerLautBeleg, zusatzSaetze: [], verworfeneSaetze: [], vorsteuerAnteile: {}, gesamt: "", basis: "brutto" }) as unknown as DocumentRows;
const gespeichert = (category: string, taxRate: number, net: number, tax: number, parentId: number | null = null) => ({
  category,
  ownAccountId: null,
  description: "",
  taxRate,
  net,
  tax,
  originalNet: null,
  parentId,
});

/** Eine Position brutto mit Privatanteil eingeben und so speichern wie saveDocument */
function speichern(brutto: string, prozent: string | null) {
  const [leer] = positionenAusDetail([gespeichert("telefon", 1900, 0, 0)], [], false, "brutto");
  const [position] = aenderePositionen([leer!], leer!.key, { betrag: brutto }, "brutto");
  const positionen = prozent === null ? [position!] : [position!, neuerAnteil(position!.key, 999, prozent, 1900)];
  const z = zeilen(positionen);
  const input = documentInput(felder(), z, documentFigures(felder(), z, data, false));
  const eingabe = { ...input, currency: "EUR" } as never;
  const amounts = betraegeDerEingabe(eingabe);
  return { gespeichert: positionenDerEingabe(eingabe, amounts).map((p) => ({ ...p, originalNet: null })), amounts };
}

describe("Privatanteil über Speichern und Neuöffnen (#1975)", () => {
  it("5,10 € brutto mit 40 % privat: keine Steuer laut Beleg, die niemand eingetippt hat", () => {
    const { gespeichert: positionen, amounts } = speichern("5,10", "40");
    expect(positionen.map((p) => [p.category, p.net, p.tax])).toEqual([
      ["telefon", 257, 49],
      ["privatentnahme", 172, 32],
    ]);
    expect(abweichendeSteuer(positionen, amounts, false, false)).toEqual([]);
    // Neu geöffnet und auf 10,00 € geändert, folgt die Steuer dem neuen Betrag
    const geladen = positionenAusDetail(positionen, amounts, false, "brutto");
    const steuer = Object.fromEntries(abweichendeSteuer(positionen, amounts, false, false).map((a) => [a.taxRate, formatDecimal(a.tax)]));
    const geaendert = zeilen(aenderePositionen(geladen, geladen[0]!.key, { betrag: "10,00" }, "brutto"), steuer);
    expect(documentInput(felder(), geaendert, documentFigures(felder(), geaendert, data, false)).amounts).toMatchObject([
      { taxRate: 1900, net: 840, tax: 160 },
    ]);
  });

  it("Fremdwährung: 5,01 USD brutto mit 40 % privat kommt mit 40 zurück", () => {
    const usd = { ...data, document: { vorsteuerAbzug: true, currency: "USD" } } as unknown as Detail;
    const [leer] = positionenAusDetail([{ ...gespeichert("telefon", 1900, 0, 0), originalNet: 0 }], [], true, "brutto");
    const [position] = aenderePositionen([leer!], leer!.key, { betrag: "5,01" }, "brutto");
    const z = zeilen([position!, neuerAnteil(position!.key, 999, "40", 1900)]);
    const input = documentInput(felder("USD"), z, documentFigures(felder("USD"), z, usd, false));
    const amounts = betraegeDerEingabe({ ...input, currency: "USD" } as never);
    const positionen = input.positions.map((p) => ({ ...p, originalNet: p.net, net: 0, tax: 0 }));
    const geladen = positionenAusDetail(positionen, amounts as never, true, "brutto");
    expect(geladen.map((p) => [p.category, p.betrag, p.prozent])).toEqual([
      ["telefon", "5,01", ""],
      ["privatentnahme", "", "40"],
    ]);
  });

  it("eine Entnahme ohne Verweis, deren Satz keine Position hat, geht beim Speichern nicht verloren", () => {
    const positionen = [
      { ...gespeichert("buero", 1900, 6_000, 1_140), description: "Papier" },
      gespeichert("privatentnahme", 1900, 4_000, 760),
      gespeichert("privatentnahme", 700, 400, 28),
    ];
    const geladen = positionenAusDetail(positionen, [], false, "brutto");
    expect(positionenFuerSpeichern(geladen, "brutto").map((x) => [x.category, x.taxRate, x.net])).toEqual([
      ["buero", 1900, 6_000],
      ["privatentnahme", 1900, 4_000],
      ["privatentnahme", 700, 400],
    ]);
    expect(positionenAusDetail([gespeichert("privatentnahme", 1900, 10_000, 1_900)], [], false, "brutto").map((x) => x.betrag)).toEqual(["119,00"]);
  });
});

describe("Vorsteuervorschau mit Privatanteil (#1975, #1221)", () => {
  const [telefon] = positionenAusDetail([{ ...gespeichert("telefon", 1900, 2_940, 559), description: "Tarif" }], [], false, "brutto");

  it("eine Entnahme ohne Verweis zählt nicht als betrieblich", () => {
    // Altbestand: 17,64 € + 3,35 € betrieblich, 11,76 € + 2,24 € Entnahme, keine ganze Prozentzahl erkennbar
    const geladen = positionenAusDetail([gespeichert("telefon", 1900, 1_764, 336), gespeichert("privatentnahme", 1900, 1_176, 223)], [], false, "brutto");
    const zahlen = documentFigures(felder(), zeilen(geladen), data, false);
    expect(betrieblichJeSatz(zahlen)).toEqual([{ net: 1_764, tax: 336 }]);
  });

  it("ein ungültiger Prozentsatz und ein Anteil an einer Anlage lassen keine Vorschau zu, Speichern hält an", () => {
    const z = zeilen([telefon!, neuerAnteil(telefon!.key, 999, "150", 1900)]);
    const zahlen = documentFigures(felder(), z, data, false);
    expect(privatanteilDerVorschau(zahlen)).toBeNull();
    expect(documentFieldErrors(felder(), z, zahlen)["position-privat-999"]).toMatch(/0,01 bis 99,99/);
    const anlage = zeilen([{ ...telefon!, category: "anlage" }, neuerAnteil(telefon!.key, 998, "40", 1900)]);
    expect(privatanteilDerVorschau(documentFigures(felder(), anlage, data, false))).toBeNull();
  });

  it("Fremdwährung: die Euro-Beträge ohne die Entnahme, nach dem Netto laut Beleg geteilt", () => {
    const f = {
      parsed: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
      foreign: true,
      euroRows: [{ taxRate: 1900, net: 9_249, tax: 1_757 }],
      entnahmen: new Map([[1900, { net: 4_000, tax: 760 }]]),
    } as never;
    // 40 % von 92,49 € sind 37,00 €, von 17,57 € Steuer 7,03 €
    expect(betrieblichJeSatz(f)).toEqual([{ net: 5_549, tax: 1_054 }]);
  });

  it("festgeschriebener Altbestand rechnet mit dem Prozentsatz am Beleg", () => {
    expect(privatanteilDerVorschau({ entnahmen: new Map(), vorsteuerBeleg: { prozentAmBeleg: true }, privateShareAmBeleg: 25 } as never)).toBe(25);
    expect(privatanteilDerVorschau({ entnahmen: new Map(), vorsteuerBeleg: { prozentAmBeleg: false }, privateShareAmBeleg: 0 } as never)).toBe(0);
  });

  it("Review #2467: ganz privater Beleg mit abweichender Steuer laut Beleg zeigt 0,00 € Vorsteuer statt ±0,01 €", () => {
    const geladen = positionenAusDetail([gespeichert("privatentnahme", 1900, 10_000, 1_900)], [], false, "brutto");
    // Neu eingegebene Privatentnahme (ohne eigene gespeicherte tax) mit Steuer laut Beleg 18,99 € oder 19,01 €
    const neu = [{ ...geladen[0]!, tax: null }];
    const weniger = documentFigures(felder(), { ...zeilen(neu), steuerLautBeleg: { 1900: "18,99" } }, data, false);
    expect(betrieblichJeSatz(weniger)).toEqual([{ net: 0, tax: 0 }]);
    const mehr = documentFigures(felder(), { ...zeilen(neu), steuerLautBeleg: { 1900: "19,01" } }, data, false);
    expect(betrieblichJeSatz(mehr)).toEqual([{ net: 0, tax: 0 }]);
  });

  it("Review #2467: Entwurf mit 0,00-€-Position und „davon privat“ bleibt beim Speichern und Neuöffnen seine Kategorie", () => {
    const [pos] = positionenAusDetail([{ ...gespeichert("telefon", 1900, 0, 0), description: "Handy" }], [], false, "brutto");
    const entwurf = [pos!, neuerAnteil(pos!.key, 997, "40", 1900)];
    const gespeichertZeilen = positionenFuerSpeichern(entwurf, "brutto");
    // Keine leere 0/0-Privatentnahme erzeugen
    expect(gespeichertZeilen).toHaveLength(1);
    const geladen = positionenAusDetail(
      gespeichertZeilen.map((p) => ({
        category: p.category,
        ownAccountId: p.ownAccountId,
        kost1Id: p.kost1Id,
        kost2Id: p.kost2Id,
        description: p.description,
        taxRate: p.taxRate,
        net: p.net,
        tax: p.tax ?? 0,
        originalNet: null,
        parentId: p.parentId,
      })),
      [],
      false,
      "brutto",
    );
    expect(geladen[0]!.category).toBe("telefon");
    expect(geladen[0]!.description).toBe("Handy");
    // Auch ein Altbestand mit 0/0-Entnahme mit Verweis wird nicht zu einer Privatentnahme
    const altNull = positionenAusDetail(
      [
        { ...gespeichert("telefon", 1900, 0, 0), description: "Handy" },
        { ...gespeichert("privatentnahme", 1900, 0, 0), parentId: 1 },
      ],
      [],
      false,
      "brutto",
    );
    expect(altNull[0]!.category).toBe("telefon");
  });
});

// Eine geöffnete Entnahme trägt ihre gespeicherte Steuer mit, solange Satz und Netto bleiben (docs/adr/privatanteil-rundung.md).
// Bliebe sie nach einem anderen Satz stehen, ginge der Unterschied an den Betrieb, als Vorsteuer auf den privaten Teil
describe("Anderer Satz an einer geöffneten Privatentnahme", () => {
  /** 100,00 € Telefon und 40,00 € ganz privat, gespeichert zu einem Satz und wieder geöffnet */
  const geoeffnet = (taxRate: number, basis: Basis) => {
    const steuer = (net: number) => (net * taxRate) / 10_000;
    const positionen = [gespeichert("telefon", taxRate, 10_000, steuer(10_000)), gespeichert("privatentnahme", taxRate, 4_000, steuer(4_000))];
    return positionenAusDetail(positionen, [], false, basis);
  };
  /** Netto und Steuer je Position, wie saveDocument sie speichert */
  const gespeicherteBetraege = (positionen: PositionState[], basis: Basis, reverseCharge: SelfAssessedTax | null = null) => {
    const f = { ...felder(), reverseCharge };
    const z = { ...zeilen(positionen), basis };
    const input = documentInputSchema.parse(documentInput(f, z, documentFigures(f, z, data, false)));
    return positionenDerEingabe(input, betraegeDerEingabe(input)).map((p) => [p.category, p.taxRate, p.net, p.tax]);
  };

  it("in der Ansicht Netto von 19 % auf 7 %: Entnahme 2,80 €, Betrieb 7,00 €", () => {
    const offen = geoeffnet(1900, "netto");
    const neu = offen.reduce((liste, p) => aenderePositionen(liste, p.key, { taxRate: 700 }, "netto"), offen);
    expect(gespeicherteBetraege(neu, "netto")).toEqual([
      ["telefon", 700, 10_000, 700],
      ["privatentnahme", 700, 4_000, 280],
    ]);
  });

  it.each<SelfAssessedTax>(["eu", "ig_erwerb"])("%s stellt 0 auf 19 Prozent: Entnahme 7,60 €, Betrieb 19,00 €", (art) => {
    const neu = ohneNullProzent(wechsleBasis(geoeffnet(0, "brutto"), "netto"));
    expect(gespeicherteBetraege(neu, "netto", art)).toEqual([
      ["telefon", 1900, 10_000, 1_900],
      ["privatentnahme", 1900, 4_000, 760],
    ]);
  });

  // Etwa ausländische Umsatzsteuer: Das Feld „laut Beleg“ gibt es auch zu 0 %, brutto geöffnet stehen dann 120,00 € im Feld
  it("0 % mit 20,00 € Steuer laut Beleg: das Netto bleibt bei § 13b 100,00 €", () => {
    const offen = positionenAusDetail([gespeichert("fremdleistung", 0, 10_000, 2_000)], [], false, "brutto");
    expect(offen[0]!.betrag).toBe("120,00");
    expect(wechsleBasis(ohneNullProzent(offen), "netto")).toMatchObject([{ taxRate: 1900, net: 10_000, betrag: "100,00" }]);
  });

  it("bleibt der Satz, bleibt auch die gespeicherte Steuer mit ihrem Rundungscent", () => {
    const [entnahme] = positionenAusDetail([gespeichert("privatentnahme", 1900, 1_260, 240)], [], false, "netto");
    const [neu] = aenderePositionen([entnahme!], entnahme!.key, { description: "Telefon", taxRate: 1900 }, "netto");
    expect(neu!.tax).toBe(240);
  });
});

describe("Vorsteuer bei weniger als 10 % betrieblicher Nutzung (#2078)", () => {
  it.each([
    ["hardware", "90", []],
    ["hardware", "90,01", [1900]],
    ["wareneinkauf", "95", [1900]],
    ["telefon", "95", []],
    ["internet", "95", []],
  ] as const)("prüft bei %s den Anteil %s vor und nach dem Speichern", (kategorie, prozent, erwartet) => {
    const [position] = positionenAusDetail([gespeichert(kategorie, 1900, 10_000, 1_900)], [], false, "brutto");
    const z = zeilen([position!, neuerAnteil(position!.key, 999, prozent, 1900)]);
    const zahlen = documentFigures(felder(), z, data, false);
    expect(zahlen.vorsteuerBeleg.saetzeOhneAbzug).toEqual(erwartet);
    const input = documentInputSchema.parse(documentInput(felder(), z, zahlen));
    const neu = positionenDerEingabe(input, betraegeDerEingabe(input));
    const geladen = zeilen(positionenAusDetail(neu, [], false, "brutto"));
    expect(documentFigures(felder(), geladen, data, false).vorsteuerBeleg.saetzeOhneAbzug).toEqual(erwartet);
  });

  it("prüft den eingegebenen Betrag und übernimmt den Ausschluss nicht beim Wechsel zu Telefon", () => {
    const [p] = positionenAusDetail([gespeichert("hardware", 1900, 10_000, 1_900)], [], false, "brutto");
    const mitBetrag = aenderePositionen([p!, neuerAnteil(p!.key, 999, "", 1900)], 999, { privatBetrag: "113,05" }, "brutto");
    expect(documentFigures(felder(), zeilen(mitBetrag), data, false).vorsteuerBeleg.saetzeOhneAbzug).toEqual([1900]);
    const telefon = aenderePositionen(mitBetrag, p!.key, { category: "telefon" }, "brutto");
    expect(documentFigures(felder(), zeilen(telefon), data, false).vorsteuerBeleg.saetzeOhneAbzug).toEqual([]);
  });
});

it("verhindert, dass 90,01 % bei 34,99 € als abziehbare 90 % gespeichert werden (#2078)", () => {
  const [p] = positionenAusDetail([gespeichert("hardware", 1900, 2_940, 559)], [], false, "brutto");
  const z = zeilen([p!, neuerAnteil(p!.key, 999, "90,01", 1900)]);
  const zahlen = documentFigures(felder(), z, data, false);
  expect(zahlen.vorsteuerBeleg.saetzeOhneAbzug).toEqual([1900]);
  expect(documentFieldErrors(felder(), z, zahlen)["position-privat-999"]).toMatch(/Rundung/);
});

it("meldet, wenn eine korrigierte Belegsteuer die 90-%-Grenze verschieben würde (#2078)", () => {
  const [p] = positionenAusDetail([gespeichert("hardware", 1900, 10_000, 1_900)], [], false, "brutto");
  const z = zeilen([p!, neuerAnteil(p!.key, 999, "90", 1900)], { 1900: "18,99" });
  const zahlen = documentFigures(felder(), z, data, false);
  expect(zahlen.vorsteuerBeleg.saetzeOhneAbzug).toEqual([]);
  expect(documentFieldErrors(felder(), z, zahlen)["position-privat-999"]).toMatch(/Rundung/);
});

it.each([
  // 165,09 € brutto × 95 % = 156,84 € privat. 26,36 € Steuer × 95 % = 25,04 €. Betrieblich bleiben 8,25 € ohne Vorsteuer.
  [15_000, 2_850, "95", 693, 132, [1900]],
  // 220,13 € brutto × 90 % = 198,12 € privat. 35,15 € Steuer × 90 % = 31,64 €. An der Grenze sind 3,51 € abziehbar.
  [20_000, 3_800, "90", 1_850, 351, []],
] as const)(
  "zeigt bei Hardware zu %i Cent netto in USD die betrieblichen Eurobeträge wie beim Buchen (#2078)",
  (net, tax, prozent, restNetto, restSteuer, aus) => {
    const f = felder("USD");
    const [p] = positionenAusDetail([{ ...gespeichert("hardware", 1900, net, tax), originalNet: net }], [], true, "brutto");
    const z = zeilen([p!, neuerAnteil(p!.key, 999, prozent, 1900)]);
    const zahlen = documentFigures(f, z, data, false);
    const input = documentInputSchema.parse(documentInput(f, z, zahlen));
    const euro = betraegeDerEingabe(input).map((a, i) => ({ ...a, ...zahlen.euroRows![i]! }));
    const [betrieb] = positionenDerEingabe(input, euro);
    expect(betrieb).toMatchObject({ net: restNetto, tax: restSteuer });
    expect(zahlen.vorsteuerBeleg.saetzeOhneAbzug).toEqual(aus);
    expect(betrieblichJeSatz(zahlen)).toEqual([{ net: restNetto, tax: restSteuer }]);
  },
);

it("prüft einen ungültigen Satzanteil nur, solange sein Feld nicht gesperrt ist (#2078)", () => {
  const [p] = positionenAusDetail([gespeichert("hardware", 1900, 10_000, 1_900)], [], false, "brutto");
  const z = { ...zeilen([p!, neuerAnteil(p!.key, 999, "95", 1900)]), vorsteuerAnteile: { 1900: "110" } };
  const f = felder();
  const zahlen = documentFigures(f, z, data, false);
  expect(zahlen.vorsteuerBeleg.saetzeOhneAbzug).toEqual([1900]);
  expect(documentFieldErrors(f, z, zahlen)["vorsteuer-1900"]).toBeFalsy();
  expect(zahlen.gross).toBe(11_900);
  expect(documentInputSchema.parse(documentInput(f, z, zahlen)).amounts[0]!.vorsteuerAnteil).toBeNull();

  const offen = { ...z, positionen: aenderePositionen(z.positionen, 999, { prozent: "90" }, "brutto") };
  const neu = documentFigures(f, offen, data, false);
  expect(neu.gross).toBeNull();
  expect(documentFieldErrors(f, offen, neu)["vorsteuer-1900"]).toMatch(/0 bis 100/);
});
