import { describe, expect, it } from "vitest";
import { aenderePositionen, ohneNullProzent, positionenFuerSpeichern, wechsleBasis } from "./-beleg-positionen.ts";
import { neuePositionenWieVorige } from "./-beleg-positionen-vorige.ts";
import { positionenAusDetail } from "./-beleg-laden.ts";
import { entnahme, neuerAnteil, privatBetragFehler, prozentAnzeige } from "./-beleg-privatanteil.ts";

// Privatanteil als Betrag (Entwurf R3): Befunde aus TDD-Review und Codex zu #2467

const telefon = { category: "telefon", ownAccountId: null, description: "Tarif", taxRate: 1900, net: 2_940, tax: 559, originalNet: null };
// 20,34 € brutto zu 19 %: 17,09 € + 3,25 €
const kleinerTarif = { ...telefon, net: 1_709, tax: 325 };

describe("der Betrag, den ein Prozentsatz zeigt, bucht wie der Prozentsatz", () => {
  it("brutto: 30 % von 20,34 € zeigt 6,10 €; 6,10 € eingegeben bleibt 30 % und verschiebt keinen Cent", () => {
    const [position] = positionenAusDetail([kleinerTarif], [], false, "brutto");
    const prozent = [position!, neuerAnteil(position!.key, 501, "30")];
    const b2 = entnahme(prozent[0]!, prozent[1]!, "brutto")!;
    expect(b2).toEqual({ net: 512, tax: 98 });
    // Dasselbe Brutto ins Feld der Entnahme getippt
    const betrag = aenderePositionen(prozent, 501, { privatBetrag: "6,10" }, "brutto");
    expect(entnahme(betrag[0]!, betrag[1]!, "brutto")).toEqual(b2);
    expect(prozentAnzeige(betrag[0]!, betrag[1]!, "brutto")).toEqual({ text: "30", ganz: true });
  });

  it("netto: 30 % von 17,09 € zeigt 5,12 €; 5,12 € eingegeben bleibt 30 %", () => {
    const [position] = positionenAusDetail([kleinerTarif], [], false, "netto");
    const prozent = [position!, neuerAnteil(position!.key, 502, "30")];
    const b2 = entnahme(prozent[0]!, prozent[1]!, "netto")!;
    expect(b2).toEqual({ net: 512, tax: 98 });
    const betrag = aenderePositionen(prozent, 502, { privatBetrag: "5,12" }, "netto");
    expect(entnahme(betrag[0]!, betrag[1]!, "netto")).toEqual(b2);
  });
});

describe("das Prozentfeld bearbeiten verlässt den Betrag immer", () => {
  it("Feld leeren bei geöffnetem Betrag (Prozent leer gespeichert): danach gilt das Prozentfeld", () => {
    const geladen = positionenAusDetail(
      [
        { ...telefon, net: 1_680, tax: 319 },
        { ...telefon, category: "privatentnahme", description: "", net: 1_260, tax: 240, parentId: 1 },
      ],
      [],
      false,
      "brutto",
    );
    expect(prozentAnzeige(geladen[0]!, geladen[1]!, "brutto").text).toBe("42,87");
    // Strg+A, Entf im Prozentfeld, das „42,87“ zeigt: onChange mit ""
    const geleert = aenderePositionen(geladen, geladen[1]!.key, { prozent: "" }, "brutto");
    expect(geleert[1]!.privatBetrag).toBeNull();
    expect(prozentAnzeige(geleert[0]!, geleert[1]!, "brutto").text).toBe("");
  });

  it("Vorgabe 40 %, dann 15,00 € als Betrag, dann 40 eingefügt: es gilt wieder 40 %", () => {
    const [position] = positionenAusDetail([telefon], [], false, "brutto");
    // „Privatanteil abspalten“ legt die Unterzeile mit der Vorgabe aus den Firmendaten an
    const start = [position!, neuerAnteil(position!.key, 503, "40")];
    const betrag = aenderePositionen(start, 503, { privatBetrag: "15,00" }, "brutto");
    expect(prozentAnzeige(betrag[0]!, betrag[1]!, "brutto").text).toBe("42,87");
    const eingefuegt = aenderePositionen(betrag, 503, { prozent: "40" }, "brutto");
    expect(entnahme(eingefuegt[0]!, eingefuegt[1]!, "brutto")).toEqual({ net: 1_176, tax: 224 });
  });

  it("die nächste Position übernimmt nicht den überschriebenen Prozentsatz", () => {
    const [position] = positionenAusDetail([telefon], [], false, "brutto");
    const start = [position!, neuerAnteil(position!.key, 504, "40")];
    const betrag = aenderePositionen(start, 504, { privatBetrag: "15,00" }, "brutto");
    // Die Zeile zeigt 15,00 € und 42,87 %; gespeichert würde 15,00 €
    expect(positionenFuerSpeichern(betrag, "brutto")[1]).toMatchObject({ net: 1_260, tax: 240 });
    const neu = neuePositionenWieVorige(betrag, 1900);
    expect(neu.find((p) => p.parentKey !== null)?.prozent).not.toBe("40");
  });
});

describe("Netto und Fremdwährung", () => {
  const gespeichert15 = [
    { ...telefon, net: 1_680, tax: 319 },
    { ...telefon, category: "privatentnahme", description: "", net: 1_260, tax: 240, parentId: 1 },
  ];

  it("50 % von 20,24 USD brutto bleiben beim Neuöffnen 10,12 USD", () => {
    const [position, privat] = positionenAusDetail(
      [
        { ...telefon, originalNet: 851 },
        { ...telefon, originalNet: 850, category: "privatentnahme", parentId: 1 },
      ],
      [{ taxRate: 1900, net: 1701, tax: 323, originalNet: 1701, originalTax: 323 }],
      true,
      "brutto",
    );
    expect(privat!.prozent).toBe("50");
    expect(entnahme(position!, privat!, "brutto")).toEqual({ net: 850, tax: 162 });
  });

  it("netto geöffnet steht das Netto der Entnahme im Feld (12,60 statt 15,00)", () => {
    const geladen = positionenAusDetail(gespeichert15, [], false, "netto");
    expect(geladen[1]).toMatchObject({ prozent: "", privatBetrag: "12,60" });
  });

  it("in Fremdwährung rechnet das Prozentfeld nur mit dem Netto (42,86 statt 42,87)", () => {
    const [position] = positionenAusDetail([telefon], [], false, "brutto");
    const anteil = { ...neuerAnteil(position!.key, 505, ""), privatBetrag: "15,00", fest: { net: 1_260, tax: 240 } };
    expect(prozentAnzeige(position!, anteil, "brutto", true)).toEqual({ text: "42,86", ganz: false });
  });
});

describe("§ 13b nach eingegebenem Betrag", () => {
  it("0 % → Reverse Charge (wie chooseReverseCharge): die Entnahme bekommt ihre Steuer zu 19 % wie beim Prozentsatz", () => {
    const [position] = positionenAusDetail([{ ...telefon, taxRate: 0, net: 10_000, tax: 0 }], [], false, "brutto");
    const anteil = { ...neuerAnteil(position!.key, 506, "", 0) };
    const betrag = aenderePositionen([position!, anteil], 506, { privatBetrag: "40,00" }, "brutto");
    const prozent = aenderePositionen([position!, anteil], 506, { prozent: "40" }, "brutto");
    // Wie chooseReverseCharge in -beleg-zustand.ts
    const umstellen = (liste: typeof betrag) => ohneNullProzent(wechsleBasis(liste, "netto"));
    const mitProzent = umstellen(prozent);
    const mitBetrag = umstellen(betrag);
    expect(entnahme(mitProzent[0]!, mitProzent[1]!, "netto")).toEqual({ net: 4_000, tax: 760 });
    expect(entnahme(mitBetrag[0]!, mitBetrag[1]!, "netto")).toEqual({ net: 4_000, tax: 760 });
  });
});

describe("Fremdwährung und Gutschrift: der eingegebene Betrag kommt beim Öffnen wieder (Codex #2467)", () => {
  // Gespeichert wird in Fremdwährung nur das Netto; die Steuer des Satzes verteilt Haben beim Öffnen nach Netto
  const usd = (vorzeichen: 1 | -1) => ({
    positionen: [
      { ...telefon, net: vorzeichen * 1_500, tax: vorzeichen * 285, originalNet: vorzeichen * 1_680 },
      { ...telefon, category: "privatentnahme", description: "", net: vorzeichen * 1_125, tax: vorzeichen * 214, originalNet: vorzeichen * 1_260, parentId: 1 },
    ],
    saetze: [{ taxRate: 1900, net: vorzeichen * 2_625, tax: vorzeichen * 499, originalNet: vorzeichen * 2_940, originalTax: vorzeichen * 559 }],
  });

  it("15,00 USD brutto öffnet als 15,00 USD, auch nach Brutto ↔ netto", () => {
    const { positionen, saetze } = usd(1);
    const geladen = positionenAusDetail(positionen, saetze, true, "brutto");
    expect(geladen[1]).toMatchObject({ privatBetrag: "15,00", fest: { net: 1_260, tax: null } });
    const netto = wechsleBasis(geladen, "netto");
    expect(netto[1]!.privatBetrag).toBe("12,60");
    expect(wechsleBasis(netto, "brutto")[1]!.privatBetrag).toBe("15,00");
  });

  it("die Gutschrift mit −15,00 USD öffnet als −15,00 USD", () => {
    const { positionen, saetze } = usd(-1);
    expect(positionenAusDetail(positionen, saetze, true, "brutto")[1]).toMatchObject({ privatBetrag: "-15,00", fest: { net: -1_260, tax: null } });
  });

  it("an einer Gutschrift gilt ein Betrag mit Minus; ohne Minus nennt der Fehler die Gutschrift", () => {
    const [position] = positionenAusDetail([{ ...telefon, net: -2_940, tax: -559 }], [], false, "brutto");
    const zeile = [position!, neuerAnteil(position!.key, 600, "")];
    const minus = aenderePositionen(zeile, 600, { privatBetrag: "-15,00" }, "brutto");
    expect(entnahme(minus[0]!, minus[1]!, "brutto")).toEqual({ net: -1_260, tax: -240 });
    const plus = aenderePositionen(zeile, 600, { privatBetrag: "15,00" }, "brutto");
    expect(privatBetragFehler(plus[0], plus[1]!, "brutto")).toMatch(/^Der Privatanteil liegt bei einer Gutschrift zwischen 0 und -34,99\s€ brutto\./);
  });

  it("Review #2467: Betrag unter einer 0,00-€-Position meldet den fehlenden Positionsbetrag statt einer Gutschrift", () => {
    const [position] = positionenAusDetail([{ ...telefon, net: 0, tax: 0 }], [], false, "brutto");
    const zeile = [position!, neuerAnteil(position!.key, 601, "", 1900)];
    const mitBetrag = aenderePositionen(zeile, 601, { privatBetrag: "15,00" }, "brutto");
    const fehler = privatBetragFehler(mitBetrag[0], mitBetrag[1]!, "brutto");
    expect(fehler).not.toBeNull();
    expect(fehler).not.toMatch(/Gutschrift/);
    expect(fehler).toMatch(/Betrag der Position/);
  });

  it("Review #2467: prozentAnzeige rundet exakte .xx5-Werte kaufmännisch (2,01 € von 200,00 € = 1,01 %)", () => {
    const [position] = positionenAusDetail([{ ...telefon, net: 16_807, tax: 3_193 }], [], false, "brutto");
    const zeile = [position!, neuerAnteil(position!.key, 602, "", 1900)];
    const mitBetrag = aenderePositionen(zeile, 602, { privatBetrag: "2,01" }, "brutto");
    expect(prozentAnzeige(mitBetrag[0]!, mitBetrag[1]!, "brutto")).toEqual({ text: "1,01", ganz: false });
  });
});
