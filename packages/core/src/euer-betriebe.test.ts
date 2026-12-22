import { describe, expect, it } from "vitest";
import { betriebDerPrivatzeile, euerTeilZuordnen, nachAnteilen, type EuerBetriebeZuordnung } from "./euer-betriebe.ts";

/*
 * Zuordnung der EÜR-Beträge zu den Betrieben (#484, Stufe 3, Regeln 3.5 des Plans). BER ist der Rückfall-Betrieb, PV und LEHRE sind weitere
 * Betriebe, ALT ist eine KOST1 ohne Betrieb (Altbestand). Beträge in Cent.
 */

const zuordnung = (gewerbebetrieb: string | null = null): EuerBetriebeZuordnung => ({
  rueckfall: "BER",
  betriebJeKennung: new Map([
    ["K-BER", "BER"],
    ["K-PV", "PV"],
    ["K-LEHRE", "LEHRE"],
  ]),
  betriebJeAnlage: new Map([["anlage-pv", "PV"]]),
  gewerbebetrieb,
});
const ohneAnteile = new Map<string, number>();
const quelle = (sourceType = "document", sourceId = "q1") => ({ sourceType, sourceId });
const teil = (key: Parameters<typeof euerTeilZuordnen>[0]["key"], betrag: number, kost1: string | null) => ({ key, betrag, kost1 });

describe("euerTeilZuordnen", () => {
  it("KOST1 eines Betriebs: Betrieb der Kostenstelle, zugeordnet", () => {
    expect(euerTeilZuordnen(teil("ausgabe:software", 1_000, "K-PV"), quelle(), zuordnung(), ohneAnteile)).toEqual([
      { betrieb: "PV", betrag: 1_000, zugeordnet: true },
    ]);
    expect(euerTeilZuordnen(teil("ausgabe:software", 1_000, "K-BER"), quelle(), zuordnung(), ohneAnteile)).toEqual([
      { betrieb: "BER", betrag: 1_000, zugeordnet: true },
    ]);
  });

  it("ohne KOST1: Rückfall-Betrieb, ohne Zuordnung", () => {
    expect(euerTeilZuordnen(teil("personal", 5_000, null), quelle("lohn"), zuordnung(), ohneAnteile)).toEqual([
      { betrieb: "BER", betrag: 5_000, zugeordnet: false },
    ]);
  });

  it("KOST1 ohne Betrieb (Altbestand): Rückfall-Betrieb, ohne Zuordnung", () => {
    expect(euerTeilZuordnen(teil("ausgabe:software", 700, "ALT"), quelle(), zuordnung(), ohneAnteile)).toEqual([
      { betrieb: "BER", betrag: 700, zugeordnet: false },
    ]);
  });

  it("Buchung einer Anlage: Betrieb der Anlage, auch ohne KOST1 an der Zeile (Privatnutzung, Entnahme)", () => {
    const anlage = quelle("asset", "anlage-pv");
    expect(euerTeilZuordnen(teil("privateKfz", 2_500, null), anlage, zuordnung(), ohneAnteile)).toEqual([{ betrieb: "PV", betrag: 2_500, zugeordnet: true }]);
    expect(euerTeilZuordnen(teil("afa", 6_000, "K-PV"), anlage, zuordnung(), ohneAnteile)).toEqual([{ betrieb: "PV", betrag: 6_000, zugeordnet: true }]);
  });

  it("Buchung einer Anlage ohne Betrieb: Rückfall-Betrieb, ohne Zuordnung; ebenso gemietete und geleaste Fahrzeuge", () => {
    expect(euerTeilZuordnen(teil("afa", 800, null), quelle("asset", "anlage-ohne"), zuordnung(), ohneAnteile)).toEqual([
      { betrieb: "BER", betrag: 800, zugeordnet: false },
    ]);
    expect(euerTeilZuordnen(teil("privateKfz", 900, "K-PV"), quelle("fahrzeug", "f1"), zuordnung(), ohneAnteile)).toEqual([
      { betrieb: "BER", betrag: 900, zugeordnet: false },
    ]);
  });

  it("Gewerbesteuer: bei genau einem Gewerbebetrieb dort, sonst im Rückfall-Betrieb", () => {
    expect(euerTeilZuordnen(teil("gewerbesteuerNichtAbziehbar", 30_000, null), quelle("allocation"), zuordnung("PV"), ohneAnteile)).toEqual([
      { betrieb: "PV", betrag: 30_000, zugeordnet: true },
    ]);
    expect(euerTeilZuordnen(teil("gewerbesteuerNichtAbziehbar", 30_000, null), quelle("allocation"), zuordnung(null), ohneAnteile)).toEqual([
      { betrieb: "BER", betrag: 30_000, zugeordnet: false },
    ]);
  });

  it("Zinsen und Zuschläge zur Umsatzsteuer: nach den Anteilen an der gezahlten Umsatzsteuer, cent-genau, Rundungsrest beim Rückfall-Betrieb", () => {
    const anteile = new Map([
      ["BER", 19_000],
      ["PV", 57_000],
    ]);
    const teile = euerTeilZuordnen(teil("steuerNebenleistungen", 1_001, null), quelle("allocation"), zuordnung(), anteile);
    expect(teile).toEqual([
      { betrieb: "PV", betrag: 751, zugeordnet: true },
      { betrieb: "BER", betrag: 250, zugeordnet: true },
    ]);
    expect(teile.reduce((s, t) => s + t.betrag, 0)).toBe(1_001);
  });

  it("Zinsen und Zuschläge ohne gezahlte Umsatzsteuer: Rückfall-Betrieb", () => {
    expect(euerTeilZuordnen(teil("steuerNebenleistungen", 1_001, null), quelle("allocation"), zuordnung(), new Map([["PV", -500]]))).toEqual([
      { betrieb: "BER", betrag: 1_001, zugeordnet: true },
    ]);
  });

  it("gezahlte und erstattete Umsatzsteuer kommen aus den Zahlungen je Betrieb, nicht aus dem Journal", () => {
    expect(euerTeilZuordnen(teil("gezahlteUst", 19_000, null), quelle("allocation"), zuordnung(), ohneAnteile)).toEqual([]);
    expect(euerTeilZuordnen(teil("erstatteteUst", 9_000, null), quelle("allocation"), zuordnung(), ohneAnteile)).toEqual([]);
  });
});

describe("nachAnteilen", () => {
  it("negative Beträge teilen wie positive, nur positive Anteile zählen", () => {
    const anteile = new Map([
      ["PV", 3],
      ["LEHRE", 1],
      ["BER", -4],
    ]);
    expect([...nachAnteilen(-1_000, anteile, "BER")]).toEqual([
      ["PV", -750],
      ["LEHRE", -250],
      ["BER", 0],
    ]);
  });
});

describe("betriebDerPrivatzeile (Entnahmen und Einlagen)", () => {
  const z = zuordnung();
  it("KOST1 der Privatzeile gilt zuerst", () => {
    expect(betriebDerPrivatzeile({ kost1: "K-LEHRE", andereKost1: ["K-PV"] }, quelle(), z)).toBe("LEHRE");
  });
  it("ohne eigene KOST1: der eine Betrieb der übrigen Zeilen derselben Buchung", () => {
    expect(betriebDerPrivatzeile({ kost1: null, andereKost1: ["K-PV", "K-PV"] }, quelle(), z)).toBe("PV");
  });
  it("übrige Zeilen mit einem Betrieb und einer Zeile ohne KOST1: zwei Betriebe (ohne KOST1 ist der Rückfall-Betrieb), Rückfall-Betrieb", () => {
    expect(betriebDerPrivatzeile({ kost1: null, andereKost1: ["K-PV", null, "K-PV"] }, quelle(), z)).toBe("BER");
  });
  it("übrige Zeilen mit zwei Betrieben: Rückfall-Betrieb", () => {
    expect(betriebDerPrivatzeile({ kost1: null, andereKost1: ["K-PV", "K-LEHRE"] }, quelle(), z)).toBe("BER");
  });
  it("übrige Zeilen mit KOST1 ohne Betrieb und einem Betrieb: zwei Betriebe, Rückfall-Betrieb", () => {
    expect(betriebDerPrivatzeile({ kost1: null, andereKost1: ["K-PV", "ALT"] }, quelle(), z)).toBe("BER");
  });
  it("ohne KOST1 in der Buchung: Rückfall-Betrieb", () => {
    expect(betriebDerPrivatzeile({ kost1: null, andereKost1: [null] }, quelle(), z)).toBe("BER");
  });
  it("Buchung einer Anlage: Betrieb der Anlage", () => {
    expect(betriebDerPrivatzeile({ kost1: null, andereKost1: [] }, quelle("asset", "anlage-pv"), z)).toBe("PV");
  });
});
