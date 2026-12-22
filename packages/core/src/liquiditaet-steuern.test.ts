import { describe, expect, it } from "vitest";
import type { DauerfristSetting } from "./dauerfrist.ts";
import type { LiquiditaetsPosten } from "./liquiditaet.ts";
import {
  offeneUstZeitraeume,
  sondervorauszahlungsPosten,
  umsatzsteuerPosten,
  vorauszahlungsPosten,
  vorauszahlungsTermineZwischen,
} from "./liquiditaet-steuern.ts";
import type { VatFrequencySetting } from "./voranmeldungszeitraum.ts";

const HEUTE = "2026-11-20";
const MONATLICH: VatFrequencySetting[] = [{ year: 2026, fromMonth: 1, frequency: "monatlich" }];
const QUARTAL: VatFrequencySetting[] = [{ year: 2026, fromMonth: 1, frequency: "vierteljaehrlich" }];
const DAUERFRIST: DauerfristSetting[] = [{ year: 2026, active: true, sondervorauszahlung: 110_000 }];

describe("Termine der Vorauszahlungen", () => {
  it("Einkommen- und Körperschaftsteuer mit Soli und Kirchensteuer am 10. des letzten Quartalsmonats, über den Jahreswechsel", () => {
    expect(vorauszahlungsTermineZwischen("est", HEUTE, "2027-11-19", "BW")).toEqual(["2026-12-10", "2027-03-10", "2027-06-10", "2027-09-10"]);
    expect(vorauszahlungsTermineZwischen("kst", HEUTE, "2027-03-10", "BW")).toEqual(["2026-12-10", "2027-03-10"]);
    expect(vorauszahlungsTermineZwischen("soli", HEUTE, "2026-12-31", "BW")).toEqual(["2026-12-10"]);
    expect(vorauszahlungsTermineZwischen("gewst", HEUTE, "2027-05-19", "BW")).toEqual(["2027-02-15", "2027-05-18"]);
  });
});

describe("Vorauszahlungen fortschreiben", () => {
  const basis = {
    art: "est" as const,
    betrag: 120_000,
    heute: HEUTE,
    bis: "2027-05-19",
    bundesland: "BW" as const,
    text: "Einkommensteuer",
    quelleId: "z1",
    privat: true,
    bankdatenAb: "2026-01-02",
  };

  it("die letzte Zahlung am nächsten Termin und danach, als erwartet und privat", () => {
    const liste = vorauszahlungsPosten({ ...basis, letzteZahlung: "2026-09-10" });
    expect(liste.map((p) => p.datum)).toEqual(["2026-12-10", "2027-03-10"]);
    expect(liste[0]).toMatchObject({ betrag: 120_000, richtung: "aus", privat: true, quelle: { art: "vorauszahlung", id: "z1" } });
  });

  it("eine Zahlung kurz vor dem Termin deckt ihn ab", () => {
    const liste = vorauszahlungsPosten({ ...basis, letzteZahlung: "2026-12-01" });
    expect(liste.map((p) => p.datum)).toEqual(["2027-03-10"]);
  });

  it("ein nicht gezahlter Termin nach der letzten Zahlung bleibt stehen, wenn er nach dem Beginn der Bankdaten liegt", () => {
    const liste = vorauszahlungsPosten({ ...basis, letzteZahlung: "2026-06-10" });
    expect(liste.map((p) => [p.datum, p.sicherheit])).toEqual([
      ["2026-09-10", "erwartet"],
      ["2026-12-10", "erwartet"],
      ["2027-03-10", "erwartet"],
    ]);
    // Vor dem ersten Bankumsatz lässt sich „nicht gezahlt“ nicht erkennen; ohne Bankumsätze gar nicht
    expect(vorauszahlungsPosten({ ...basis, letzteZahlung: "2026-06-10", bankdatenAb: "2026-09-10" }).map((p) => p.datum)).toEqual([
      "2026-12-10",
      "2027-03-10",
    ]);
    expect(vorauszahlungsPosten({ ...basis, letzteZahlung: "2026-06-10", bankdatenAb: null }).map((p) => p.datum)).toEqual(["2026-12-10", "2027-03-10"]);
  });

  it("Werktagsregel: der 10.09.2028 ist ein Sonntag, überfällig erst nach Montag, dem 11.", () => {
    const termin = { ...basis, letzteZahlung: "2028-06-09", bis: "2028-10-31" };
    expect(vorauszahlungsPosten({ ...termin, heute: "2028-09-11" }).map((p) => p.datum)).toEqual(["2028-09-11"]);
    expect(vorauszahlungsPosten({ ...termin, heute: "2028-09-12" }).map((p) => p.datum)).toEqual(["2028-09-11"]);
  });

  it("ohne Betrag nichts", () => {
    expect(vorauszahlungsPosten({ ...basis, betrag: 0, letzteZahlung: "2026-09-10" })).toEqual([]);
  });
});

describe("Offene Voranmeldungszeiträume", () => {
  const basis = { bis: "2027-02-18", abgegeben: [], bundesland: "BW" as const, dauerfrist: [] };

  it("monatlich ohne Dauerfrist: der 10. des Folgemonats, verschoben auf den Werktag", () => {
    const liste = offeneUstZeitraeume({ ...basis, ab: { year: 2026, month: 10 }, frequencies: MONATLICH, abgegeben: [{ year: 2026, month: 10 }] });
    // 10.01.2027 ist ein Sonntag
    expect(liste.map((z) => [z.zeitraum.month, z.faellig, z.von, z.bis])).toEqual([
      [11, "2026-12-10", "2026-11-01", "2026-12-01"],
      [12, "2027-01-11", "2026-12-01", "2027-01-01"],
      [1, "2027-02-10", "2027-01-01", "2027-02-01"],
    ]);
  });

  it("monatlich mit Dauerfrist einen Monat später", () => {
    const liste = offeneUstZeitraeume({ ...basis, ab: { year: 2026, month: 11 }, frequencies: MONATLICH, dauerfrist: DAUERFRIST });
    expect(liste.map((z) => [z.zeitraum.month, z.faellig])).toEqual([
      [11, "2027-01-11"],
      [12, "2027-02-10"],
    ]);
  });

  it("vierteljährlich, mit und ohne Dauerfrist", () => {
    const ohne = offeneUstZeitraeume({ ...basis, ab: { year: 2026, month: 10 }, frequencies: QUARTAL });
    expect(ohne.map((z) => [z.zeitraum.month, z.faellig, z.von, z.bis])).toEqual([[44, "2027-01-11", "2026-10-01", "2027-01-01"]]);
    const mit = offeneUstZeitraeume({
      ...basis,
      ab: { year: 2026, month: 10 },
      frequencies: QUARTAL,
      dauerfrist: [{ year: 2026, active: true, sondervorauszahlung: null }],
    });
    expect(mit.map((z) => z.faellig)).toEqual(["2027-02-10"]);
  });

  it("ohne Voranmeldung kein Zeitraum", () => {
    expect(offeneUstZeitraeume({ ...basis, ab: { year: 2026, month: 10 }, frequencies: [{ year: 2026, fromMonth: 1, frequency: "keine" }] })).toEqual([]);
  });
});

describe("Umsatzsteuer aus den Posten", () => {
  const zeitraum = { zeitraum: { year: 2026, month: 11 }, von: "2026-11-01", bis: "2026-12-01", faellig: "2026-12-10" };
  const p = (datum: string, steuer: number): LiquiditaetsPosten => ({
    datum,
    betrag: 1,
    richtung: "ein",
    text: "",
    quelle: { art: "rechnung", id: datum },
    sicherheit: "erwartet",
    steuer: { betrag: steuer, datum },
  });

  it("gebucht plus die Steuer der erwarteten Posten im Zeitraum, als geschätzter Ausgang am Fälligkeitstag", () => {
    // Ist: Steuer am erwarteten Zahlungseingang 25.11. zählt, die vom 01.12. gehört in den Dezember
    const liste = umsatzsteuerPosten([{ ...zeitraum, gebucht: 50_000 }], [p("2026-11-25", 19_000), p("2026-12-01", 38_000), { ...p("2026-11-28", -4_000) }]);
    expect(liste).toEqual([
      {
        datum: "2026-12-10",
        betrag: 65_000,
        richtung: "aus",
        text: "Umsatzsteuer November 2026",
        quelle: { art: "umsatzsteuer", id: "2026-11" },
        sicherheit: "geschaetzt",
      },
    ]);
  });

  it("Steuer aus einem schon abgegebenen Zeitraum geht mit dem nächsten offenen ab, nach dem letzten fehlt sie (Nachtrag)", () => {
    // Offen sind September und November; Oktober ist abgegeben
    const september = { zeitraum: { year: 2026, month: 9 }, von: "2026-09-01", bis: "2026-10-01", faellig: "2026-10-12", gebucht: 0 };
    const liste = umsatzsteuerPosten([september, { ...zeitraum, gebucht: 0 }], [p("2026-08-31", 1_000), p("2026-10-31", 20_000), p("2026-12-01", 300_000)]);
    expect(liste.map((u) => [u.quelle.id, u.betrag])).toEqual([
      ["2026-09", 1_000],
      ["2026-11", 20_000],
    ]);
  });

  it("ein Überschuss der Vorsteuer kommt als Erstattung, null ergibt keinen Posten", () => {
    expect(umsatzsteuerPosten([{ ...zeitraum, gebucht: -10_000 }], [])[0]).toMatchObject({ betrag: 10_000, richtung: "ein" });
    expect(umsatzsteuerPosten([{ ...zeitraum, gebucht: 0 }], [p("2026-12-05", 1_000)])).toEqual([]);
  });
});

describe("Sondervorauszahlung", () => {
  const basis = {
    heute: HEUTE,
    bis: "2027-05-19",
    frequencies: MONATLICH,
    gezahlt: new Set<number>(),
    bundesland: "BW" as const,
    bankdatenAb: "2026-06-01" as string | null,
    foundedOn: null as string | null,
  };

  it("am 10. Februar, geschätzt aus dem Vorjahr, solange für das Jahr keine angemeldet ist", () => {
    expect(sondervorauszahlungsPosten({ ...basis, dauerfrist: DAUERFRIST })).toEqual([
      {
        datum: "2027-02-10",
        betrag: 110_000,
        richtung: "aus",
        text: "Sondervorauszahlung 2027",
        quelle: { art: "sondervorauszahlung", id: "2027" },
        sicherheit: "geschaetzt",
      },
    ]);
  });

  it("angemeldet fest; gezahlt, vierteljährlich oder ohne Dauerfrist keine", () => {
    const angemeldet = [...DAUERFRIST, { year: 2027, active: true, sondervorauszahlung: 130_000 }];
    expect(sondervorauszahlungsPosten({ ...basis, dauerfrist: angemeldet })[0]).toMatchObject({ betrag: 130_000, sicherheit: "fest" });
    expect(sondervorauszahlungsPosten({ ...basis, dauerfrist: angemeldet, gezahlt: new Set([2027]) })).toEqual([]);
    expect(sondervorauszahlungsPosten({ ...basis, dauerfrist: DAUERFRIST, frequencies: QUARTAL })).toEqual([]);
    expect(sondervorauszahlungsPosten({ ...basis, dauerfrist: [...DAUERFRIST, { year: 2027, active: false, sondervorauszahlung: null }] })).toEqual([]);
  });

  it("ohne angemeldeten Betrag und ohne Vorjahr keine Schätzung; das Jahr danach steht trotzdem", () => {
    const dauerfrist = [
      { year: 2026, active: true, sondervorauszahlung: null },
      { year: 2027, active: true, sondervorauszahlung: 130_000 },
    ];
    expect(sondervorauszahlungsPosten({ ...basis, dauerfrist, foundedOn: "2026-11-02" })).toMatchObject([
      { datum: "2027-02-10", betrag: 130_000, sicherheit: "fest", text: "Sondervorauszahlung 2027" },
    ]);
  });

  it("Gründung im November: zum Termin der Voranmeldung für November, nicht zum 10. Februar davor (#2648)", () => {
    expect(sondervorauszahlungsPosten({ ...basis, dauerfrist: DAUERFRIST, foundedOn: "2026-11-02" })).toMatchObject([
      { datum: "2026-12-10", betrag: 110_000, sicherheit: "fest", text: "Sondervorauszahlung 2026" },
      { datum: "2027-02-10", betrag: 110_000, sicherheit: "geschaetzt", text: "Sondervorauszahlung 2027" },
    ]);
  });

  it("vierteljährlich, ab April monatlich: am Termin der Voranmeldung für April (#2648)", () => {
    const abApril: VatFrequencySetting[] = [...QUARTAL, { year: 2027, fromMonth: 4, frequency: "monatlich" }];
    expect(sondervorauszahlungsPosten({ ...basis, bis: "2027-06-30", dauerfrist: DAUERFRIST, frequencies: abApril })).toMatchObject([
      { datum: "2027-05-10", betrag: 110_000, sicherheit: "geschaetzt", text: "Sondervorauszahlung 2027" },
    ]);
  });

  describe("überfällig", () => {
    const angemeldet = [...DAUERFRIST, { year: 2027, active: true, sondervorauszahlung: 130_000 }];
    const nachTermin = { ...basis, heute: "2027-02-15", dauerfrist: angemeldet };

    it("angemeldet und noch nicht gezahlt bleibt sie nach dem 10. Februar stehen, fest; der Kern rückt sie auf heute", () => {
      expect(sondervorauszahlungsPosten(nachTermin)).toMatchObject([
        { datum: "2027-02-10", betrag: 130_000, sicherheit: "fest", text: "Sondervorauszahlung 2027" },
      ]);
      expect(sondervorauszahlungsPosten({ ...nachTermin, gezahlt: new Set([2027]) })).toEqual([]);
    });

    it("nur nach dem Beginn der Bankdaten, ohne Bankumsätze nie, nicht angemeldet nie", () => {
      expect(sondervorauszahlungsPosten({ ...nachTermin, bankdatenAb: "2027-02-10" })).toEqual([]);
      expect(sondervorauszahlungsPosten({ ...nachTermin, bankdatenAb: "2027-02-09" })).toHaveLength(1);
      expect(sondervorauszahlungsPosten({ ...nachTermin, bankdatenAb: null })).toEqual([]);
      // Nur aus dem Vorjahr geschätzt: Ob für 2027 eine Dauerfrist besteht, ist nach dem Termin offen
      expect(sondervorauszahlungsPosten({ ...nachTermin, dauerfrist: DAUERFRIST })).toEqual([]);
    });

    it("Werktagsregel: der 10.02.2029 ist ein Samstag, Termin Montag, der 12.", () => {
      const j2029 = { ...basis, bis: "2029-03-31", dauerfrist: [{ year: 2029, active: true, sondervorauszahlung: 90_000 }] };
      expect(sondervorauszahlungsPosten({ ...j2029, heute: "2029-02-11" }).map((p) => p.datum)).toEqual(["2029-02-12"]);
      expect(sondervorauszahlungsPosten({ ...j2029, heute: "2029-02-13" }).map((p) => p.datum)).toEqual(["2029-02-12"]);
    });
  });
});
