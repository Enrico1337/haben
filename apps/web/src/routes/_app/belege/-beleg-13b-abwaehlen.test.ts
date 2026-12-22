import type { SelfAssessedTax } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import type { DocumentFields, DocumentRows } from "./-beleg-felder.ts";
import {
  aenderePosition,
  aenderePositionen,
  type Basis,
  neuePosition,
  nextPositionKey,
  type PositionState,
  saetzeDerPositionen,
  type SteuerLautBeleg,
} from "./-beleg-positionen.ts";
import { entnahme, neuerAnteil } from "./-beleg-privatanteil.ts";
import { documentActions } from "./-beleg-zustand.ts";

// Die Server-Funktion liest beim Import die Umgebung; die Aktionen der Maske rufen sie nicht auf
vi.mock("../../../server/functions/documents.ts", () => ({ saveDocument: vi.fn() }));

// § 13b und Erwerb kennen keine 0 %: Haben stellt solche Positionen auf 19 % und beim Abwählen wieder auf 0 %. Sonst stünde zu
// Beträgen ohne Steuer eine Vorsteuer da, die der Beleg nicht ausweist. Die Steuer, die Haben beim Umschalten brutto ↔ netto
// für 19 % festhielt, passt danach wieder zu ihren Beträgen

/** Position mit Bruttobetrag und Satz */
const brutto = (betrag: string, taxRate: number) => aenderePosition({ ...neuePosition([], taxRate), category: "buero" }, { betrag }, "brutto");

/** 20,06 € netto zu 19 %: brutto 3,80 € Steuer, aus dem Netto gerechnet 3,81 €; beim Umschalten hält Haben 3,80 € fest */
const zweiZuNeunzehn = () => [brutto("11,93", 1900), brutto("11,93", 1900)];

/** Die Aktionen der Maske auf einem Stand ohne React; die Setter schreiben ihn wie useState fort */
function maske(positionen: PositionState[], eingetragen: SteuerLautBeleg = {}) {
  const stand = { positionen, basis: "brutto" as Basis, steuerLautBeleg: eingetragen, reverseCharge: null as SelfAssessedTax | null };
  const steuerGehalten = { current: new Set<number>() };
  const setter =
    <K extends keyof typeof stand>(feld: K) =>
    (wert: (typeof stand)[K] | ((vorher: (typeof stand)[K]) => (typeof stand)[K])) => {
      stand[feld] = typeof wert === "function" ? wert(stand[feld]) : wert;
    };
  const aktionen = () =>
    documentActions(
      { supplierUstId: "ATU12345678", setReverseCharge: setter("reverseCharge"), setSteuerOffen: () => {} } as unknown as DocumentFields,
      {
        ...stand,
        steuerGehalten,
        setPositionen: setter("positionen"),
        setBasis: setter("basis"),
        setSteuerLautBeleg: setter("steuerLautBeleg"),
        setDirty: () => {},
      } as unknown as DocumentRows,
      [],
    );
  return {
    stand,
    umschalten: (basis: Basis) => aktionen().chooseBasis(basis),
    betrag: (platz: number, betrag: string) => aktionen().updatePosition(stand.positionen[platz]!.key, { betrag }),
    satz: (platz: number, taxRate: number) => aktionen().updatePosition(stand.positionen[platz]!.key, { taxRate }),
    kategorie: (platz: number, category: PositionState["category"]) => aktionen().updatePosition(stand.positionen[platz]!.key, { category }),
    entfernen: (platz: number) => {
      const { key } = stand.positionen[platz]!;
      aktionen().removePositionen((p) => p.key === key);
    },
    hinzufuegen: (betrag: string) => {
      stand.positionen = [...stand.positionen, neuePosition(stand.positionen, 1900, betrag)];
    },
    waehlen: (value: SelfAssessedTax | null) => aktionen().chooseReverseCharge(value),
    summen: () => saetzeDerPositionen(stand.positionen, stand.steuerLautBeleg, stand.basis),
  };
}

/** Die zwei Positionen zu 19 % mit festgehaltener Steuer und 100,00 € zu 0 %, wie auf dem Beleg */
const WIE_AUF_DEM_BELEG = [
  { taxRate: 1900, net: 2_006, tax: 380, berechnet: 381 },
  { taxRate: 0, net: 10_000, tax: 0, berechnet: 0 },
];

describe.each<SelfAssessedTax>(["eu", "drittland", "bau", "ig_erwerb"])("„%s“ an und wieder ab", (art) => {
  it("eine Position zu 0 % steht unter § 13b zu 19 % und danach wieder zu 0 %, die festgehaltene Steuer stimmt", () => {
    const f = maske([...zweiZuNeunzehn(), brutto("100,00", 0)]);
    f.umschalten("netto");
    const vorher = f.stand.positionen;
    expect(f.stand.steuerLautBeleg).toEqual({ 1900: "3,80" });
    f.waehlen(art);
    expect(f.summen()).toMatchObject([{ taxRate: 1900, net: 12_006, berechnet: 2_281 }]);
    f.waehlen(null);
    expect(f.stand.positionen).toEqual(vorher);
    expect(f.summen()).toEqual(WIE_AUF_DEM_BELEG);
  });

  it("direkt aus der Ansicht Brutto bleibt die Steuer auf den Cent, wie nach dem Umschalten auf Netto", () => {
    const f = maske([...zweiZuNeunzehn(), brutto("100,00", 0)]);
    f.waehlen(art);
    expect(f.stand.basis).toBe("netto");
    expect(f.summen()).toMatchObject([{ taxRate: 1900, net: 12_006, berechnet: 2_281 }]);
    f.waehlen(null);
    expect(f.summen()).toEqual(WIE_AUF_DEM_BELEG);
  });

  it("ohne Position zu 0 % ändert sich kein Betrag, die festgehaltene Steuer bleibt", () => {
    const f = maske(zweiZuNeunzehn());
    f.umschalten("netto");
    f.waehlen(art);
    f.waehlen(null);
    expect(f.summen()).toEqual([{ taxRate: 1900, net: 2_006, tax: 380, berechnet: 381 }]);
    // Weiter von Haben festgehalten: Ändert sich danach ein Betrag, folgt die Steuer wieder
    f.betrag(0, "100,00");
    expect(f.summen()).toEqual([{ taxRate: 1900, net: 11_003, tax: 2_091, berechnet: 2_091 }]);
  });

  it("eine von Hand eingetragene Steuer laut Beleg bleibt, auch neben einer Position zu 0 %", () => {
    const f = maske([...zweiZuNeunzehn(), brutto("100,00", 0)], { 1900: "3,79" });
    f.umschalten("netto");
    f.waehlen(art);
    f.waehlen(null);
    expect(f.stand.steuerLautBeleg).toEqual({ 1900: "3,79" });
    expect(f.summen()).toEqual([
      { taxRate: 1900, net: 2_006, tax: 379, berechnet: 381 },
      { taxRate: 0, net: 10_000, tax: 0, berechnet: 0 },
    ]);
  });
});

describe("Zurück auf 0 % beim Abwählen von § 13b", () => {
  /** § 13b gewählt, mit festgehaltenen 3,80 € zu 19 % und einer Position, die Haben von 0 % auf 19 % gestellt hat */
  const mit13b = () => {
    const f = maske([...zweiZuNeunzehn(), brutto("100,00", 0)]);
    f.umschalten("netto");
    f.waehlen("eu");
    return f;
  };

  it("auch nach dem Wechsel von § 13b auf Erwerb", () => {
    const f = mit13b();
    f.waehlen("ig_erwerb");
    f.waehlen(null);
    expect(f.summen()).toEqual(WIE_AUF_DEM_BELEG);
  });

  it("auch beim zweiten Mal", () => {
    const f = mit13b();
    f.waehlen(null);
    f.waehlen("eu");
    f.waehlen(null);
    expect(f.summen()).toEqual(WIE_AUF_DEM_BELEG);
  });

  it.each([700, 1900])("nicht, wenn man den Satz dazwischen von Hand wählt (%i)", (satz) => {
    const f = mit13b();
    f.satz(2, 700);
    if (satz !== 700) f.satz(2, satz);
    f.waehlen(null);
    expect(f.stand.positionen[2]!.taxRate).toBe(satz);
  });

  it("unter § 13b auf 7 % gestellt: die festgehaltene Steuer zu 19 % bleibt", () => {
    const f = mit13b();
    f.satz(2, 700);
    f.waehlen(null);
    expect(f.summen()).toEqual([WIE_AUF_DEM_BELEG[0], { taxRate: 700, net: 10_000, tax: 700, berechnet: 700 }]);
  });

  it("unter § 13b ganz privat gestellt: die festgehaltene Steuer zu 19 % bleibt", () => {
    const f = mit13b();
    f.kategorie(2, "privatentnahme");
    f.waehlen(null);
    expect(f.summen()).toEqual(WIE_AUF_DEM_BELEG);
  });

  it("ein unter § 13b geänderter Betrag bleibt; die festgehaltene Steuer zu 19 % gehört nicht zu ihm", () => {
    const f = mit13b();
    f.betrag(2, "50,00");
    f.waehlen(null);
    expect(f.summen()).toEqual([WIE_AUF_DEM_BELEG[0], { taxRate: 0, net: 5_000, tax: 0, berechnet: 0 }]);
  });

  it("die festgehaltene Steuer bleibt auch, wenn die Position zu 0 % unter § 13b wegfällt", () => {
    const f = mit13b();
    f.entfernen(2);
    f.waehlen(null);
    expect(f.summen()).toEqual([WIE_AUF_DEM_BELEG[0]]);
  });

  it("ändert sich unter § 13b ein Betrag, der schon vorher zu 19 % stand, rechnet Haben die Steuer wieder", () => {
    const f = mit13b();
    f.betrag(0, "100,00");
    f.waehlen(null);
    expect(f.summen()).toEqual([
      { taxRate: 1900, net: 11_003, tax: 2_091, berechnet: 2_091 },
      { taxRate: 0, net: 10_000, tax: 0, berechnet: 0 },
    ]);
  });

  it("eine unter § 13b hinzugefügte Position stand nie zu 0 % und behält ihren Satz", () => {
    const f = mit13b();
    f.hinzufuegen("10,00");
    f.waehlen(null);
    expect(f.stand.positionen.map((p) => p.taxRate)).toEqual([1900, 1900, 0, 1900]);
  });

  it.each([
    { zeile: "leere Zeile", position: () => neuePosition([], 0) },
    { zeile: "Zeile nur mit Beschreibung", position: () => ({ ...neuePosition([], 0), description: "Versand" }) },
    { zeile: "Zeile über 0,00 €", position: () => ({ ...brutto("0,00", 0), description: "Versand" }) },
    { zeile: "Gutschrift", position: () => brutto("-10,00", 0) },
  ])("eine $zeile zu 0 % kommt unverändert zurück", ({ position }) => {
    const f = maske([...zweiZuNeunzehn(), position()]);
    f.umschalten("netto");
    const vorher = { positionen: f.stand.positionen, summen: f.summen() };
    f.waehlen("eu");
    f.waehlen(null);
    expect(f.stand.positionen).toEqual(vorher.positionen);
    expect(f.summen()).toEqual(vorher.summen);
  });

  it.each([
    { eingabe: "Prozentsatz", patch: { prozent: "40" } },
    { eingabe: "Betrag", patch: { privatBetrag: "40,00" } },
  ])("ein Privatanteil als $eingabe geht mit seiner Position mit", ({ patch }) => {
    const telefon = brutto("100,00", 0);
    const anteil = neuerAnteil(telefon.key, nextPositionKey(), "", 0);
    const f = maske(aenderePositionen([telefon, anteil], anteil.key, patch, "brutto"));
    f.umschalten("netto");
    f.waehlen("eu");
    expect(entnahme(f.stand.positionen[0]!, f.stand.positionen[1]!, "netto")).toEqual({ net: 4_000, tax: 760 });
    f.waehlen(null);
    expect(f.stand.positionen.map((p) => p.taxRate)).toEqual([0, 0]);
    expect(entnahme(f.stand.positionen[0]!, f.stand.positionen[1]!, "netto")).toEqual({ net: 4_000, tax: 0 });
  });
});
