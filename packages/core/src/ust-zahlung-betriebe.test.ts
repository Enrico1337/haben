import { describe, expect, it } from "vitest";
import { ustZahlungAnteile, ustZeilenJeBetrieb, vorjahresAnteil, type UstZahlungEreignis } from "./ust-zahlung-betriebe.ts";

/*
 * Zahlungen ans Finanzamt je Betrieb (#484, Stufe 2b). A und B sind Betriebe, R ist der Rückfall-Betrieb; Beträge in Cent,
 * die erwarteten Werte stehen im Plan von Hand gerechnet (Formel „Ziel minus schon Zugeordnet“).
 */

const euro = (e: number) => Math.round(e * 100);
const ziel = (a: number, b: number) =>
  new Map([
    ["A", euro(a)],
    ["B", euro(b)],
  ]);
let zaehler = 0;
/** Ein Ereignis mit steigender Zeit; `z` ist die Zahlung ans Finanzamt (positiv) bzw. die Erstattung (negativ) */
const ereignis = (z: number, soll: number, zl: Map<string, number>, aufhebt: string | null = null, id = `e${++zaehler}`): UstZahlungEreignis => ({
  id,
  createdAt: `2026-02-01T10:00:${String(zaehler).padStart(2, "0")}Z`,
  aufhebt,
  z: euro(z),
  soll: euro(soll),
  ziel: zl,
});
/** Das Ereignis mit den Anteilen, wie sie eine abgegebene Anlage EÜR festhält (Betrieb zu Euro) */
const fest = (e: UstZahlungEreignis, anteile: Record<string, number>): UstZahlungEreignis => ({
  ...e,
  fest: new Map(Object.entries(anteile).map(([b, euroBetrag]) => [b, euro(euroBetrag)])),
});
const anteil = (m: Map<string, Map<string, number>>, id: string) => Object.fromEntries([...m.get(id)!].map(([b, c]) => [b, c / 100]));
const zeile = (m: Map<string, { gezahlt: number; erstattet: number }>, b: string) => ({
  gezahlt: m.get(b)!.gezahlt / 100,
  erstattet: m.get(b)!.erstattet / 100,
});

describe("ustZahlungAnteile", () => {
  it("1: Kz 83 = 100, A +150 und B −50: Zahlung 100 ergibt A 150, B −50, R 0; Zeilen gezahlt und erstattet", () => {
    const e = [ereignis(100, 100, ziel(150, -50), null, "z")];
    const anteile = ustZahlungAnteile(e, "R");
    expect(anteil(anteile, "z")).toEqual({ A: 150, B: -50, R: 0 });
    const zeilen = ustZeilenJeBetrieb(e, anteile);
    expect(zeile(zeilen, "A")).toEqual({ gezahlt: 150, erstattet: 0 });
    expect(zeile(zeilen, "B")).toEqual({ gezahlt: 0, erstattet: 50 });
  });

  it("2: Teilzahlung 60 + 40 ergibt A 90/60, B −30/−20 und zusammen A 150, B −50", () => {
    const z = ziel(150, -50);
    const anteile = ustZahlungAnteile([ereignis(60, 100, z, null, "z1"), ereignis(40, 100, z, null, "z2")], "R");
    expect(anteil(anteile, "z1")).toEqual({ A: 90, B: -30, R: 0 });
    expect(anteil(anteile, "z2")).toEqual({ A: 60, B: -20, R: 0 });
  });

  it("3: Rundung: A 33,33, B 33,33, R 33,34; Zahlung 50 ergibt 16,67/16,67 und R 16,66", () => {
    const anteile = ustZahlungAnteile([ereignis(50, 100, ziel(33.33, 33.33), null, "z")], "R");
    expect(anteil(anteile, "z")).toEqual({ A: 16.67, B: 16.67, R: 16.66 });
  });

  it("3: die letzte Teilzahlung schließt je Betrieb genau, den Rundungscent trägt R", () => {
    const z = ziel(33.33, 33.33);
    const anteile = ustZahlungAnteile([ereignis(50, 100, z, null, "z1"), ereignis(50, 100, z, null, "z2")], "R");
    expect(anteil(anteile, "z2")).toEqual({ A: 16.66, B: 16.66, R: 16.68 });
  });

  it("4: Berichtigung nach oben: 100 ergibt A 69,23 / B 30,77, der Mehrbetrag 30 A 20,77 / B 9,23; zusammen A 90, B 40", () => {
    const z = ziel(90, 40);
    const anteile = ustZahlungAnteile([ereignis(100, 130, z, null, "z1"), ereignis(30, 130, z, null, "z2")], "R");
    expect(anteil(anteile, "z1")).toEqual({ A: 69.23, B: 30.77, R: 0 });
    expect(anteil(anteile, "z2")).toEqual({ A: 20.77, B: 9.23, R: 0 });
  });

  it("5: Berichtigung nach unten: Ziel A 50, B 20, soll 70, Zahlung 70 ergibt A 50, B 20", () => {
    const anteile = ustZahlungAnteile([ereignis(70, 70, ziel(50, 20), null, "z")], "R");
    expect(anteil(anteile, "z")).toEqual({ A: 50, B: 20, R: 0 });
  });

  it("6: Aufhebung steht in der Zeile gezahlt, die Neuzuordnung wieder 60/40", () => {
    const z = ziel(60, 40);
    const e = [ereignis(100, 100, z, null, "z1"), ereignis(-100, 100, z, "z1", "aufhebung"), ereignis(100, 100, z, null, "z2")];
    const anteile = ustZahlungAnteile(e, "R");
    expect(anteil(anteile, "aufhebung")).toEqual({ A: -60, B: -40, R: 0 });
    expect(anteil(anteile, "z2")).toEqual({ A: 60, B: 40, R: 0 });
    const zeilen = ustZeilenJeBetrieb(e, anteile);
    expect(zeile(zeilen, "A")).toEqual({ gezahlt: 60, erstattet: 0 });
    expect(zeile(zeilen, "B")).toEqual({ gezahlt: 40, erstattet: 0 });
    expect(zeile(ustZeilenJeBetrieb(e.slice(0, 2), anteile), "A")).toEqual({ gezahlt: 0, erstattet: 0 });
  });

  it("6: eine aufgehobene Erstattung mindert die Zeile erstattet", () => {
    const e = [ereignis(-80, -80, ziel(20, -100), null, "z1"), ereignis(80, -80, ziel(20, -100), "z1", "aufhebung")];
    const zeilen = ustZeilenJeBetrieb(e, ustZahlungAnteile(e, "R"));
    expect(zeile(zeilen, "B")).toEqual({ gezahlt: 0, erstattet: 0 });
  });

  it("7: Erstattung Kz 83 = −80 (A +20, B −100), Eingang 80: A gezahlt 20, B erstattet 100, Saldo −80", () => {
    const e = [ereignis(-80, -80, ziel(20, -100), null, "z")];
    const zeilen = ustZeilenJeBetrieb(e, ustZahlungAnteile(e, "R"));
    expect(zeile(zeilen, "A")).toEqual({ gezahlt: 20, erstattet: 0 });
    expect(zeile(zeilen, "B")).toEqual({ gezahlt: 0, erstattet: 100 });
    const saldo = [...zeilen.values()].reduce((s, v) => s + v.gezahlt - v.erstattet, 0);
    expect(saldo).toBe(euro(-80));
  });

  it("8: ohne Konto oder ohne offenen Rest geht alles an R", () => {
    const ohneKonto = ustZahlungAnteile([ereignis(100, 0, new Map(), null, "z")], "R");
    expect(anteil(ohneKonto, "z")).toEqual({ R: 100 });
    const z = ziel(60, 40);
    const zuviel = ustZahlungAnteile([ereignis(100, 100, z, null, "z1"), ereignis(50, 100, z, null, "z2")], "R");
    expect(anteil(zuviel, "z2")).toEqual({ A: 0, B: 0, R: 50 });
  });

  it("9: Sondervorauszahlung nach den Anteilen des Vorjahres, im Dezember mit denselben angerechnet", () => {
    const [vA, vB, v] = [euro(6600), euro(4400), euro(11000)];
    const sonder = (betrag: number) =>
      new Map([
        ["A", vorjahresAnteil(vA, v, euro(betrag))],
        ["B", vorjahresAnteil(vB, v, euro(betrag))],
      ]);
    const sv = ustZahlungAnteile([ereignis(1000, 1000, sonder(1000), null, "sv")], "R");
    expect(anteil(sv, "sv")).toEqual({ A: 600, B: 400, R: 0 });
    // Dezember: Z_A 500, Z_B 300, Kz 39 1.000, Kz 83 −200
    const dezember = ziel(500 - 600, 300 - 400);
    const dez = ustZahlungAnteile([ereignis(-200, -200, dezember, null, "dez")], "R");
    expect(anteil(dez, "dez")).toEqual({ A: -100, B: -100, R: 0 });
  });

  it("9: ohne Vorjahr ganz R; im Dezember A 500, B 300, R −1.000", () => {
    expect(vorjahresAnteil(euro(6600), 0, euro(1000))).toBe(0);
    expect(vorjahresAnteil(euro(6600), euro(-5), euro(1000))).toBe(0);
    const sv = ustZahlungAnteile([ereignis(1000, 1000, ziel(0, 0), null, "sv")], "R");
    expect(anteil(sv, "sv")).toEqual({ A: 0, B: 0, R: 1000 });
    const dez = ustZahlungAnteile([ereignis(-200, -200, ziel(500, 300), null, "dez")], "R");
    expect(anteil(dez, "dez")).toEqual({ A: 500, B: 300, R: -1000 });
  });

  it("10: Abschluss: Σ Z_A 1.200, aus den Vorauszahlungen 1.000, Abschlusszahlung 210 ergibt A 200, R 10", () => {
    const e = [ereignis(210, 210, ziel(1200 - 1000, 0), null, "abschluss")];
    expect(anteil(ustZahlungAnteile(e, "R"), "abschluss")).toEqual({ A: 200, B: 0, R: 10 });
  });

  it("10: Abschluss in Gegenrichtung: Erstattung 20 mit A −50, B +30", () => {
    const e = [ereignis(-20, -20, ziel(-50, 30), null, "abschluss")];
    expect(anteil(ustZahlungAnteile(e, "R"), "abschluss")).toEqual({ A: -50, B: 30, R: 0 });
  });

  it("11: dieselbe Reihenfolge nach (createdAt, id), auch bei vertauschter Eingabe", () => {
    const z = ziel(150, -50);
    const e = [ereignis(60, 100, z, null, "z1"), ereignis(40, 100, z, null, "z2")];
    const vorwaerts = ustZahlungAnteile(e, "R");
    const rueckwaerts = ustZahlungAnteile([...e].reverse(), "R");
    expect(rueckwaerts).toEqual(vorwaerts);
    // gleiche Zeit: die id entscheidet
    const gleich = [{ ...e[1]!, createdAt: e[0]!.createdAt }, e[0]!];
    expect(ustZahlungAnteile(gleich, "R")).toEqual(ustZahlungAnteile([...gleich].reverse(), "R"));
  });

  describe("feste Anteile einer abgegebenen Anlage EÜR (#484, Stufe 3)", () => {
    it("F1: feste Anteile ersetzen die Formel: A 20, B 30 statt A 150, B −50; R trägt den Rest", () => {
      const e = [fest(ereignis(100, 100, ziel(150, -50), null, "z"), { A: 20, B: 30 })];
      expect(anteil(ustZahlungAnteile(e, "R"), "z")).toEqual({ A: 20, B: 30, R: 50 });
    });

    it("F2: das nächste Ereignis desselben Kontos gleicht aus: nach 60 mit A 10, B 10 bekommen die letzten 40 den Rest von Ziel", () => {
      const z = ziel(150, -50);
      const e = [fest(ereignis(60, 100, z, null, "z1"), { A: 10, B: 10 }), ereignis(40, 100, z, null, "z2")];
      expect(anteil(ustZahlungAnteile(e, "R"), "z2")).toEqual({ A: 140, B: -60, R: -40 });
    });

    it("F3: der Abschluss gleicht aus, wenn kein weiteres Ereignis kommt: eigene Zahllast 200/100 minus fest zugeordnet 20/30", () => {
      const vorher = ustZahlungAnteile([fest(ereignis(50, 50, ziel(0, 0), null, "z"), { A: 20, B: 30 })], "R");
      const schon = (b: string) => vorher.get("z")!.get(b)!;
      const abschluss = [
        ereignis(
          250,
          250,
          new Map([
            ["A", euro(200) - schon("A")],
            ["B", euro(100) - schon("B")],
          ]),
          null,
          "abschluss",
        ),
      ];
      expect(anteil(ustZahlungAnteile(abschluss, "R"), "abschluss")).toEqual({ A: 180, B: 70, R: 0 });
    });

    it("F4: die Aufhebung negiert die festen Anteile des Originals", () => {
      const e = [fest(ereignis(100, 100, ziel(150, -50), null, "z1"), { A: 20, B: 30 }), ereignis(-100, 100, ziel(150, -50), "z1", "z2")];
      expect(anteil(ustZahlungAnteile(e, "R"), "z2")).toEqual({ A: -20, B: -30, R: -50 });
    });

    it("F5: weicht die Summe der festen Anteile von z ab, geht der Unterschied an R; ein Betrieb ohne festen Anteil bekommt 0", () => {
      const e = [fest(ereignis(100, 100, ziel(150, -50), null, "z"), { A: 80 })];
      expect(anteil(ustZahlungAnteile(e, "R"), "z")).toEqual({ A: 80, R: 20 });
      const zuviel = [fest(ereignis(100, 100, ziel(150, -50), null, "y"), { A: 80, B: 50 })];
      expect(anteil(ustZahlungAnteile(zuviel, "R"), "y")).toEqual({ A: 80, B: 50, R: -30 });
    });

    it("F6: die Zeile einer festen Aufhebung folgt ihrem eigenen Anteil, nicht dem heutigen Anteil des Originals", () => {
      // Das Original (nicht fest) würde A +150, B −50 teilen; die Aufhebung hält A −20, B −30 fest: B −30 hebt eine Zahlung auf, steht also in „gezahlt“
      const original = ereignis(100, 100, ziel(150, -50), null, "z1");
      const aufhebung = fest(ereignis(-100, 100, ziel(150, -50), "z1", "z2"), { A: -20, B: -30 });
      const anteile = ustZahlungAnteile([original, aufhebung], "R");
      const zeilen = ustZeilenJeBetrieb([aufhebung], anteile);
      expect(zeile(zeilen, "A")).toEqual({ gezahlt: -20, erstattet: 0 });
      expect(zeile(zeilen, "B")).toEqual({ gezahlt: -30, erstattet: 0 });
    });

    it("F7: feste Ereignisse eines Kontos zählen vor den nicht festen, auch bei früherem createdAt; die nicht feste gleicht aus", () => {
      const z = ziel(150, -50);
      const nichtFest = ereignis(40, 100, z, null, "z1");
      const feste = fest(ereignis(60, 100, z, null, "z2"), { A: 10, B: 10 });
      const anteile = ustZahlungAnteile([nichtFest, feste], "R");
      expect(anteil(anteile, "z2")).toEqual({ A: 10, B: 10, R: 40 });
      expect(anteil(anteile, "z1")).toEqual({ A: 140, B: -60, R: -40 });
      expect(ustZahlungAnteile([feste, nichtFest], "R")).toEqual(anteile);
    });

    it("F8: eine feste Aufhebung steht nach ihrem nicht festen Original; das Original rechnet ohne die Aufhebung", () => {
      const original = ereignis(100, 100, ziel(150, -50), null, "z1");
      const aufhebung = fest(ereignis(-100, 0, ziel(150, -50), "z1", "z2"), { A: -20, B: -30 });
      const anteile = ustZahlungAnteile([aufhebung, original], "R");
      expect(anteil(anteile, "z1")).toEqual({ A: 150, B: -50, R: 0 });
      expect(anteil(anteile, "z2")).toEqual({ A: -20, B: -30, R: -50 });
    });
  });
});
