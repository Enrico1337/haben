import { describe, expect, it } from "vitest";
import { abschlagPosten, type AbschlagEntwurf, type AbschlagPlan, type AbschlagRegeln, type AbschlagZeile } from "./liquiditaet-abschlaege.ts";

// Freitag, 20.11.2026
const HEUTE = "2026-11-20";

const regeln = (rest: Partial<AbschlagRegeln> = {}): AbschlagRegeln => ({
  heute: HEUTE,
  zahlungsziel: 14,
  bundesland: null,
  versteuerung: () => "ist",
  kleinunternehmer: () => false,
  erwartung: () => null,
  ...rest,
});

const zeile = (label: string, prozent: number, rest: Partial<AbschlagZeile> = {}): AbschlagZeile => ({
  label,
  share: { kind: "prozent", value: prozent * 100 },
  status: "offen",
  // 10.000 € netto, 19 %: je Prozent 119 €
  gross: prozent * 11_900,
  tax: prozent * 1_900,
  entwurf: null,
  ...rest,
});

const rest = (): AbschlagZeile => ({ label: "Schlussrechnung", share: { kind: "rest" }, status: "offen", gross: 357_000, tax: 57_000, entwurf: null });

const entwurf = (rest: Partial<AbschlagEntwurf> = {}): AbschlagEntwurf => ({
  gross: 476_000,
  tax: 76_000,
  dueDate: "2026-12-01",
  paymentTermDays: 10,
  teilleistung: false,
  serviceTo: null,
  lastschrift: false,
  ...rest,
});

const plan = (zeilen: AbschlagZeile[], rest: Partial<AbschlagPlan> = {}): AbschlagPlan => ({
  id: "angebot-1",
  nummer: "AN-2026-004",
  kunde: "Muster GmbH",
  angenommenAm: "2026-11-10",
  leistungBis: "2027-01-29",
  zeilen,
  ...rest,
});

const PLAN_30_40_30 = [zeile("Anzahlung", 30), zeile("Abschlag", 40), rest()];

describe("Abschläge aus dem Zahlungsplan", () => {
  it("schätzt die erste offene Zeile zur Annahme plus Zahlungsziel, frühestens ab heute, die weitere zum Ende der Leistung; der Rest zählt nicht", () => {
    const { posten, hinweis } = abschlagPosten(plan(PLAN_30_40_30), regeln());
    expect(hinweis).toBeNull();
    expect(posten).toEqual([
      {
        // Annahme am 10.11. liegt vor heute: 20.11. + 14 Tage
        datum: "2026-12-04",
        betrag: 357_000,
        richtung: "ein",
        text: "1. Anzahlung 30\u00a0% · AN-2026-004 · Muster GmbH",
        quelle: { art: "abschlag", id: "angebot-1" },
        sicherheit: "geschaetzt",
        steuer: { betrag: 57_000, datum: "2026-12-04" },
      },
      {
        // Ende der Leistung 29.01.2027 + 14 Tage
        datum: "2027-02-12",
        betrag: 476_000,
        richtung: "ein",
        text: "2. Abschlag 40\u00a0% · AN-2026-004 · Muster GmbH",
        quelle: { art: "abschlag", id: "angebot-1" },
        sicherheit: "geschaetzt",
        steuer: { betrag: 76_000, datum: "2027-02-12" },
      },
    ]);
  });

  it("nimmt die Annahme von heute und rückt einen Termin am Wochenende auf den nächsten Werktag", () => {
    const { posten } = abschlagPosten(plan(PLAN_30_40_30, { angenommenAm: HEUTE, leistungBis: "2026-12-19" }), regeln({ zahlungsziel: 19 }));
    // 20.11. + 19 = 09.12.; 19.12. + 19 = 07.01.2027
    expect(posten.map((p) => p.datum)).toEqual(["2026-12-09", "2027-01-07"]);
    // 19.12. + 14 = 02.01.2027, ein Samstag → Montag, 04.01.
    expect(abschlagPosten(plan(PLAN_30_40_30, { leistungBis: "2026-12-19" }), regeln()).posten[1]!.datum).toBe("2027-01-04");
  });

  it("nimmt für eine weitere Zeile heute statt eines vergangenen Endes der Leistung", () => {
    const { posten } = abschlagPosten(plan(PLAN_30_40_30, { leistungBis: "2026-10-31" }), regeln());
    expect(posten.map((p) => p.datum)).toEqual(["2026-12-04", "2026-12-04"]);
  });

  it("lässt festgeschriebene und bezahlte Zeilen weg und erwartet einen Entwurf zu seiner Fälligkeit", () => {
    const zeilen = [
      zeile("Anzahlung", 30, { status: "bezahlt" }),
      zeile("Abschlag", 20, { status: "festgeschrieben" }),
      zeile("Abschlag", 40, { status: "entwurf", entwurf: entwurf() }),
      zeile("Abschlag", 5),
      rest(),
    ];
    const { posten } = abschlagPosten(plan(zeilen), regeln());
    expect(posten.map((p) => [p.text.slice(0, 3), p.datum, p.betrag, p.sicherheit])).toEqual([
      ["3. ", "2026-12-01", 476_000, "erwartet"],
      // Nicht die erste Zeile des Plans: Ende der Leistung plus Zahlungsziel, auch wenn die Zeilen davor abgerechnet sind
      ["4. ", "2027-02-12", 59_500, "geschaetzt"],
    ]);
  });

  it("nimmt Betrag und Steuer aus dem Entwurf, wenn er vom Plan abweicht", () => {
    // Im Entwurf von Hand gekürzt: 4.000 € statt 4.760 € brutto
    const zeilen = [zeile("Anzahlung", 40, { status: "entwurf", entwurf: entwurf({ gross: 400_000, tax: 63_866 }) }), rest()];
    const { posten } = abschlagPosten(plan(zeilen), regeln());
    expect(posten.map((p) => [p.betrag, p.steuer?.betrag])).toEqual([[400_000, 63_866]]);
  });

  it("rechnet einen Entwurf mit Fälligkeit vor heute ab heute mit seinem Zahlungsziel", () => {
    const zeilen = [zeile("Anzahlung", 30, { status: "entwurf", entwurf: entwurf({ dueDate: "2026-11-02" }) }), rest()];
    // 20.11. + 10 Tage = 30.11. (Montag)
    expect(abschlagPosten(plan(zeilen), regeln()).posten[0]).toMatchObject({ datum: "2026-11-30", sicherheit: "erwartet" });
  });

  it("lässt einen Entwurf, der heute fällig ist, bei heute (TDD-Review)", () => {
    const zeilen = [zeile("Anzahlung", 30, { status: "entwurf", entwurf: entwurf({ dueDate: HEUTE }) }), rest()];
    // Nicht heute + 10 Tage Zahlungsziel: Die Fälligkeit liegt nicht vor heute
    expect(abschlagPosten(plan(zeilen), regeln()).posten[0]).toMatchObject({ datum: HEUTE, sicherheit: "erwartet" });
  });

  it("lässt eine Zeile ohne Betrag weg, etwa einen Entwurf über 0 € (TDD-Review)", () => {
    const zeilen = [zeile("Anzahlung", 30, { status: "entwurf", entwurf: entwurf({ gross: 0, tax: 0 }) }), zeile("Abschlag", 40), rest()];
    expect(abschlagPosten(plan(zeilen), regeln()).posten.map((p) => p.text.slice(0, 2))).toEqual(["2."]);
  });

  it("nennt Abschläge ohne Leistungszeitraum im Hinweis statt sie zu schätzen; die erste Zeile bleibt", () => {
    const zeilen = [zeile("Anzahlung", 20), zeile("Abschlag", 20), zeile("Abschlag", 20), rest()];
    const { posten, hinweis } = abschlagPosten(plan(zeilen, { leistungBis: null }), regeln());
    expect(posten.map((p) => p.text.slice(0, 2))).toEqual(["1."]);
    expect(hinweis).toBe("Angebot AN-2026-004: 2 Abschläge aus dem Zahlungsplan fehlen in der Vorschau, weil das Angebot keinen Leistungszeitraum nennt.");
    expect(abschlagPosten(plan([zeile("Anzahlung", 20), zeile("Abschlag", 20), rest()], { leistungBis: null }), regeln()).hinweis).toBe(
      "Angebot AN-2026-004: Ein Abschlag aus dem Zahlungsplan fehlt in der Vorschau, weil das Angebot keinen Leistungszeitraum nennt.",
    );
  });

  it("nennt einen festen Betrag ohne Prozent im Text", () => {
    const zeilen = [{ ...zeile("Anzahlung", 0), share: { kind: "betrag" as const, value: 100_000 }, gross: 119_000, tax: 19_000 }, rest()];
    expect(abschlagPosten(plan(zeilen), regeln()).posten[0]).toMatchObject({ text: "1. Anzahlung · AN-2026-004 · Muster GmbH", betrag: 119_000 });
  });

  describe("Umsatzsteuer", () => {
    const zeilen = [
      zeile("Anzahlung", 30, { status: "entwurf", entwurf: entwurf({ teilleistung: true, serviceTo: "2026-11-30" }) }),
      zeile("Abschlag", 40),
      rest(),
    ];

    it("zählt bei Ist am Zahltag; bei Soll am Ende der Leistung, wenn erst danach gezahlt wird", () => {
      const ist = abschlagPosten(plan(zeilen), regeln()).posten;
      const soll = abschlagPosten(plan(zeilen), regeln({ versteuerung: () => "soll" })).posten;
      expect(ist.map((p) => p.steuer)).toEqual([
        { betrag: 76_000, datum: "2026-12-01" },
        { betrag: 76_000, datum: "2027-02-12" },
      ]);
      // Teilleistung bis 30.11. (Buchst. a Satz 2); die weitere Zeile ist erst nach dem Ende der Leistung am 29.01.2027
      // fällig, keine Anzahlung: Die Steuer entsteht im Monat der Leistung (Buchst. a Satz 1), nicht am Zahltag
      expect(soll.map((p) => p.steuer)).toEqual([
        { betrag: 76_000, datum: "2026-11-30" },
        { betrag: 76_000, datum: "2027-01-29" },
      ]);
    });

    it("zählt bei Soll am Zahltag, solange er vor dem Ende der Leistung liegt (Anzahlung, Buchst. a Satz 4)", () => {
      const vorher = [zeile("Anzahlung", 30, { status: "entwurf", entwurf: entwurf({ teilleistung: true, serviceTo: "2026-12-20" }) }), rest()];
      expect(abschlagPosten(plan(vorher), regeln({ versteuerung: () => "soll" })).posten[0]!.steuer).toEqual({ betrag: 76_000, datum: "2026-12-01" });
    });

    it("nimmt bei Soll für einen Entwurf ohne Teilleistung sein Ende der Leistung, wenn er erst danach fällig ist", () => {
      const danach = [zeile("Anzahlung", 30, { status: "entwurf", entwurf: entwurf({ serviceTo: "2026-11-25" }) }), rest()];
      expect(abschlagPosten(plan(danach), regeln({ versteuerung: () => "soll" })).posten[0]!.steuer).toEqual({ betrag: 76_000, datum: "2026-11-25" });
      expect(abschlagPosten(plan(danach), regeln()).posten[0]!.steuer).toEqual({ betrag: 76_000, datum: "2026-12-01" });
    });

    it("nimmt bei einer Teilleistung ohne Ende der Leistung den Zahltag", () => {
      const ohneEnde = [zeile("Anzahlung", 30, { status: "entwurf", entwurf: entwurf({ teilleistung: true }) }), rest()];
      expect(abschlagPosten(plan(ohneEnde), regeln({ versteuerung: () => "soll" })).posten[0]!.steuer).toEqual({ betrag: 76_000, datum: "2026-12-01" });
    });

    it("hat als Kleinunternehmer keine", () => {
      const { posten } = abschlagPosten(plan(PLAN_30_40_30), regeln({ kleinunternehmer: () => true }));
      expect(posten).toHaveLength(2);
      expect(posten.every((p) => p.steuer === undefined)).toBe(true);
    });
  });

  describe("Zahlungsverhalten (#2759)", () => {
    const spaeter = (faellig: string) => ({ datum: `${faellig.slice(0, 8)}28`, zahlungsverhalten: { faellig, tage: 9 } });

    it("schiebt Entwurf und geschätzte Zeile auf den Tag, an dem der Kunde erfahrungsgemäß zahlt, samt Steuer", () => {
      const zeilen = [zeile("Anzahlung", 30, { status: "entwurf", entwurf: entwurf() }), zeile("Abschlag", 40), zeile("Abschlag", 10), rest()];
      const { posten } = abschlagPosten(plan(zeilen, { leistungBis: "2026-12-01" }), regeln({ erwartung: spaeter }));
      expect(posten.map((p) => [p.datum, p.zahlungsverhalten, p.steuer?.datum])).toEqual([
        ["2026-12-28", { faellig: "2026-12-01", tage: 9 }, "2026-12-28"],
        // Die Zeilen nach dem Entwurf: Ende der Leistung plus Zahlungsziel
        ["2026-12-28", { faellig: "2026-12-15", tage: 9 }, "2026-12-28"],
        ["2026-12-28", { faellig: "2026-12-15", tage: 9 }, "2026-12-28"],
      ]);
    });

    it("lässt einen Entwurf mit Lastschrift bei seiner Fälligkeit", () => {
      const zeilen = [zeile("Anzahlung", 30, { status: "entwurf", entwurf: entwurf({ lastschrift: true }) }), rest()];
      const [p] = abschlagPosten(plan(zeilen), regeln({ erwartung: spaeter })).posten;
      expect(p).toMatchObject({ datum: "2026-12-01" });
      expect(p!.zahlungsverhalten).toBeUndefined();
    });
  });
});
