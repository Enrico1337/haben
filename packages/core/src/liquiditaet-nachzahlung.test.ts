import { describe, expect, it } from "vitest";
import { quellePfad } from "./liquiditaet.ts";
import { nachzahlungPosten, type NachzahlungJahr, type NachzahlungRegeln } from "./liquiditaet-nachzahlung.ts";

const regeln = (rest: Partial<NachzahlungRegeln> = {}): NachzahlungRegeln => ({ heute: "2026-11-20", bundesland: null, bankdatenAb: "2026-01-02", ...rest });
const jahr = (rest: Partial<NachzahlungJahr> = {}): NachzahlungJahr => ({
  art: "ust",
  jahr: 2025,
  steuer: 150_000,
  gezahlt: 0,
  abgabe: null,
  bescheid: null,
  ...rest,
});
const kurz = (j: NachzahlungJahr, r = regeln()) => nachzahlungPosten(j, r).map((p) => [p.datum, p.richtung, p.betrag, p.sicherheit]);

describe("Nachzahlung in der Liquiditätsvorschau: Umsatzsteuer", () => {
  it("ist nach der Abgabe einen Monat nach Eingang fällig, fest; ohne Zahlung bleibt der Termin überfällig stehen", () => {
    expect(nachzahlungPosten(jahr({ abgabe: "2026-11-02" }), regeln())).toEqual([
      {
        datum: "2026-12-02",
        betrag: 150_000,
        richtung: "aus",
        text: "Umsatzsteuer 2025, Abschlusszahlung laut Jahreserklärung",
        quelle: { art: "nachzahlung", id: "ust-2025" },
        sicherheit: "fest",
      },
    ]);
    // Eingang 04.05., fällig 04.06.: vorbei, aber nach dem ersten Bankumsatz
    expect(kurz(jahr({ abgabe: "2026-05-04" }))).toEqual([["2026-06-04", "aus", 150_000, "fest"]]);
  });

  it("lässt einen vergangenen Termin weg, solange die Bankumsätze erst danach beginnen oder fehlen", () => {
    expect(kurz(jahr({ abgabe: "2026-05-04" }), regeln({ bankdatenAb: "2026-07-01" }))).toEqual([]);
    expect(kurz(jahr({ abgabe: "2026-05-04" }), regeln({ bankdatenAb: null }))).toEqual([]);
  });

  it("zieht Gezahltes ab und erwartet eine Erstattung als Eingang", () => {
    expect(kurz(jahr({ abgabe: "2026-11-02", gezahlt: 100_000 }))).toEqual([["2026-12-02", "aus", 50_000, "fest"]]);
    expect(kurz(jahr({ abgabe: "2026-11-02", gezahlt: 150_000 }))).toEqual([]);
    const erstattung = nachzahlungPosten(jahr({ abgabe: "2026-11-02", steuer: -40_000 }), regeln());
    expect(erstattung.map((p) => [p.datum, p.richtung, p.betrag, p.sicherheit, p.text])).toEqual([
      ["2026-12-02", "ein", 40_000, "erwartet", "Umsatzsteuer 2025, Erstattung laut Jahreserklärung"],
    ]);
  });

  it("schätzt vor der Abgabe: einen Monat nach heute, frühestens zur Abgabefrist, am nächsten Werktag", () => {
    // Frist 31.07.2026 vorbei: 20.12. ist ein Sonntag
    expect(kurz(jahr())).toEqual([["2026-12-21", "aus", 150_000, "geschaetzt"]]);
    expect(kurz(jahr(), regeln({ heute: "2026-03-10" }))).toEqual([["2026-07-31", "aus", 150_000, "geschaetzt"]]);
  });
});

describe("Nachzahlung in der Liquiditätsvorschau: Körperschaft- und Gewerbesteuer", () => {
  it("ist mit dem Körperschaftsteuerbescheid einen Monat nach Bekanntgabe fällig, erwartet", () => {
    // Bescheid vom 28.10.2026: bekannt gegeben am vierten Tag, Sonntag 01.11. → Montag 02.11.; fällig 02.12.
    expect(nachzahlungPosten(jahr({ art: "kst", steuer: 800_000, gezahlt: 600_000, bescheid: "2026-10-28", abgabe: "2026-06-15" }), regeln())).toEqual([
      {
        datum: "2026-12-02",
        betrag: 200_000,
        richtung: "aus",
        text: "Körperschaftsteuer und Soli 2025, Nachzahlung laut Steuerberechnung",
        quelle: { art: "nachzahlung", id: "kst-2025" },
        sicherheit: "erwartet",
      },
    ]);
  });

  it("schätzt ohne Bescheid: drei Monate nach der Abgabe, frühestens einen Monat nach heute; vor der Abgabe drei Monate nach heute", () => {
    expect(kurz(jahr({ art: "kst", abgabe: "2026-09-01" }))).toEqual([["2026-12-21", "aus", 150_000, "geschaetzt"]]);
    expect(kurz(jahr({ art: "kst", abgabe: "2026-10-01" }))).toEqual([["2027-01-04", "aus", 150_000, "geschaetzt"]]);
    // 20.02.2027 ist ein Samstag
    expect(kurz(jahr({ art: "kst" }))).toEqual([["2027-02-22", "aus", 150_000, "geschaetzt"]]);
    expect(kurz(jahr({ art: "kst" }), regeln({ heute: "2026-02-10" }))).toEqual([["2026-07-31", "aus", 150_000, "geschaetzt"]]);
  });

  it("nimmt für die Gewerbesteuer den Körperschaftsteuerbescheid nicht, eine Erstattung kommt als Eingang", () => {
    const gewst = nachzahlungPosten(jahr({ art: "gewst", steuer: 100_000, gezahlt: 130_000, bescheid: "2026-10-28", abgabe: "2026-09-01" }), regeln());
    expect(gewst.map((p) => [p.datum, p.richtung, p.betrag, p.sicherheit, p.text])).toEqual([
      ["2026-12-21", "ein", 30_000, "geschaetzt", "Gewerbesteuer 2025, Erstattung laut Steuerberechnung"],
    ]);
  });

  it("verlinkt die Umsatzsteuer in die Jahreserklärung, Körperschaft- und Gewerbesteuer in den Abschluss", () => {
    expect(quellePfad({ art: "nachzahlung", id: "ust-2025" })).toBe("/jahreserklaerung/2025");
    expect(quellePfad({ art: "nachzahlung", id: "kst-2024" })).toBe("/abschluss/2024");
    expect(quellePfad({ art: "nachzahlung", id: "gewst-2025" })).toBe("/abschluss/2025");
  });
});
