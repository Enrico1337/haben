import { describe, expect, it } from "vitest";
import {
  arbeitszimmerAufstellung,
  belegKennung,
  belegKurztext,
  belegReferenz,
  type AufstellungBelegQuelle,
  type AufstellungKostenzeile,
  type AufstellungPauschale,
  type AufstellungZeile,
  zeitraumText,
} from "./arbeitszimmer-aufstellung.ts";

/*
 * Jahresaufstellung des häuslichen Arbeitszimmers (#2934, #3538): Bezugsbasis ist das wirksame Zahlungsdatum (§ 11 Abs. 2
 * EStG), die Zeilen stehen in zwei Halbjahren mit Monatssummen, Belege tragen Kennungen A..Z, AA… und ein Verzeichnis mit
 * Referenz und Kurztext. Pauschale und tatsächliche Kosten stehen „anstelle“ voneinander (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 3
 * EStG) und werden nie addiert. Alle Beträge, Flächen und Belege sind erfunden und rund.
 */

const flaeche = (business: number, total: number, prozent: number) => ({ arbeitszimmer: business, wohnung: total, prozent });

/** Das Zimmer vor dem Umzug: 16 von 48 qm, 33,34 % betrieblich */
const zimmerVorn = flaeche(16, 48, 3_334);
/** Das Zimmer nach dem Umzug: 20 von 48 qm, 41,67 % betrieblich (aufgerundet) */
const zimmerHinten = flaeche(20, 48, 4_167);

function quelle(over: Partial<AufstellungBelegQuelle> = {}): AufstellungBelegQuelle {
  const id = over.id ?? "beleg-1";
  return {
    id,
    quelldokument: over.quelldokument ?? id,
    rechnungsnummer: over.rechnungsnummer ?? "MB-1",
    // #3600: Der Dateiname geht der Rechnungsnummer vor; wo ein Fall die Nummer als Referenz prüft, bleibt er leer
    dateiname: null,
    belegdatum: "2026-02-01",
    lieferant: "Hausverwaltung Muster",
    vorlagenname: null,
    beschreibung: "Miete Arbeitszimmer",
    dokumentId: over.id ?? "beleg-1",
    ...over,
  };
}

function zeile(over: Partial<AufstellungZeile> = {}): AufstellungZeile {
  return {
    beleg: "beleg-1",
    bezeichnung: "Miete Arbeitszimmer",
    datum: "2026-02-10",
    netto: 33_340,
    steuer: 6_335,
    brutto: 39_675,
    betrieblich: 33_340,
    privat: 66_660,
    konto: "4288",
    zeile: "E6003101",
    flaeche: zimmerVorn,
    ...over,
  };
}

const pauschale630: AufstellungPauschale = { betrag: 63_000, monate: [1, 2, 3, 4, 5, 6, 9, 10, 11, 12] };

const bauen = (
  kosten: AufstellungZeile[],
  optional: {
    ohneZahlung?: AufstellungZeile[];
    belege?: AufstellungBelegQuelle[];
    pauschale?: AufstellungPauschale | null;
    jahr?: number;
    vorsteuer?: number;
    geschaeftsraummiete?: boolean;
  } = {},
) =>
  arbeitszimmerAufstellung({
    jahr: optional.jahr ?? 2026,
    kosten,
    ohneZahlung: optional.ohneZahlung ?? [],
    belege: optional.belege ?? [quelle({ id: "beleg-1" }), ...kosten.flatMap((k) => (k.beleg === "beleg-1" ? [] : [quelle({ id: k.beleg })]))],
    pauschale: optional.pauschale === undefined ? null : optional.pauschale,
    vorsteuerAbziehbar: optional.vorsteuer ?? 0,
    geschaeftsraummiete: optional.geschaeftsraummiete ?? false,
  });

const zeilenAus = (a: ReturnType<typeof arbeitszimmerAufstellung>): AufstellungKostenzeile[] => a.halbjahre.flatMap((h) => h.monate.flatMap((m) => m.zeilen));

describe("Jahresaufstellung Arbeitszimmer (#3538)", () => {
  it("legt die Zeilen in zwei Halbjahre mit Monatsgruppen und Monatssummen", () => {
    const a = bauen(
      [
        zeile({ datum: "2026-07-10", netto: 10_000, steuer: 1_900, brutto: 11_900, betrieblich: 10_000, privat: 0 }),
        zeile({ datum: "2026-02-10" }),
        zeile({ datum: "2026-02-20", beleg: "beleg-2", netto: 20_000, steuer: 3_800, brutto: 23_800, betrieblich: 20_000, privat: 0 }),
        zeile({ datum: "2026-12-01", beleg: "beleg-3", netto: 5_000, steuer: 950, brutto: 5_950, betrieblich: 5_000, privat: 0 }),
      ],
      { belege: [quelle({ id: "beleg-1" }), quelle({ id: "beleg-2" }), quelle({ id: "beleg-3" })] },
    );
    expect(a.halbjahre.map((h) => h.titel)).toEqual(["Januar bis Juni", "Juli bis Dezember"]);
    expect(a.halbjahre[0]!.monate.map((m) => m.name)).toEqual(["Februar"]);
    expect(a.halbjahre[0]!.monate[0]!.zeilen).toHaveLength(2);
    expect(a.halbjahre[0]!.summe).toEqual({ netto: 53_340, steuer: 10_135, brutto: 63_475, privat: 66_660, gesamt: 130_135 });
    expect(a.halbjahre[1]!.monate.map((m) => [m.name, m.zeilen.length])).toEqual([
      ["Juli", 1],
      ["Dezember", 1],
    ]);
    // Monatssumme der Juli-Zeile
    expect(a.halbjahre[1]!.monate[0]!.summe).toEqual({ netto: 10_000, steuer: 1_900, brutto: 11_900, privat: 0, gesamt: 11_900 });
    // Kopf zählt die Zeilen des Jahres und nennt erste und letzte Zahlung
    expect(a.kopf.zeilen).toBe(4);
    expect(a.kopf.von).toBe("2026-02-10");
    expect(a.kopf.bis).toBe("2026-12-01");
    expect(a.kopf.zeitraum).toBe("Februar bis Dezember 2026");
  });

  it("ein leeres Halbjahr bleibt mit leerer Monatsliste und Summe 0 stehen", () => {
    const a = bauen([zeile({ datum: "2026-03-10" })]);
    expect(a.halbjahre[0]!.monate).toHaveLength(1);
    expect(a.halbjahre[1]!.monate).toEqual([]);
    expect(a.halbjahre[1]!.summe).toEqual({ netto: 0, steuer: 0, brutto: 0, privat: 0, gesamt: 0 });
  });

  it("summiert die Jahresübersicht nach Bezeichnung und sortiert sachlich statt nach erstem Vorkommen (#3622)", () => {
    const a = bauen([
      zeile({ bezeichnung: "Strom", datum: "2026-01-15", netto: 1_000, steuer: 190, brutto: 1_190, betrieblich: 1_000, privat: 0 }),
      zeile({ bezeichnung: "Miete", datum: "2026-02-10" }),
      zeile({ bezeichnung: "Strom", datum: "2026-04-15", beleg: "beleg-2", netto: 2_000, steuer: 380, brutto: 2_380, betrieblich: 2_000, privat: 0 }),
    ]);
    expect(a.jahresuebersicht.map((j) => j.buchung)).toEqual(["Miete", "Strom"]);
    expect(a.jahresuebersicht.find((j) => j.buchung === "Strom")!.summe).toEqual({ netto: 3_000, steuer: 570, brutto: 3_570, privat: 0, gesamt: 3_570 });
  });

  it("ordnet die Jahresübersicht nach fester Rangfolge, unabhängig von der Buchungsreihenfolge (#3622)", () => {
    const arten = [
      "Schornsteinfeger",
      "Gutschrift Abwasser",
      "Gutschrift Frischwasser",
      "Abwasser",
      "Frischwasser",
      "Gutschrift Strom",
      "Nachzahlung Strom",
      "Abschlag Strom",
      "Nachzahlung Betriebskosten und Heizung",
      "Gutschrift Betriebskosten und Heizung",
      "Gutschrift Nebenkosten",
      "Vorauszahlungen Betriebskosten und Heizung",
      "Miete Arbeitszimmer",
      "Winterdienst",
      "Grundsteuer",
    ];
    const kosten = arten.map((bezeichnung, i) =>
      zeile({
        beleg: `beleg-${i + 1}`,
        bezeichnung,
        datum: `2026-${String((i % 12) + 1).padStart(2, "0")}-10`,
        betrieblich: 1_000,
        netto: 1_000,
        steuer: 190,
        brutto: 1_190,
        privat: 0,
      }),
    );
    const erwartet = [
      "Miete Arbeitszimmer",
      "Vorauszahlungen Betriebskosten und Heizung",
      "Gutschrift Betriebskosten und Heizung",
      "Gutschrift Nebenkosten",
      "Nachzahlung Betriebskosten und Heizung",
      "Abschlag Strom",
      "Nachzahlung Strom",
      "Gutschrift Strom",
      "Frischwasser",
      "Gutschrift Frischwasser",
      "Abwasser",
      "Gutschrift Abwasser",
      "Grundsteuer",
      "Schornsteinfeger",
      "Winterdienst",
    ];
    expect(bauen(kosten).jahresuebersicht.map((j) => j.buchung)).toEqual(erwartet);
    // Dieselben Arten in umgekehrter Buchungsreihenfolge ergeben dieselbe Reihenfolge
    const rueckwaerts = [...kosten].reverse().map((z, i) => ({
      ...z,
      beleg: `beleg-${i + 1}`,
      datum: `2026-${String((i % 12) + 1).padStart(2, "0")}-10`,
    }));
    expect(bauen(rueckwaerts).jahresuebersicht.map((j) => j.buchung)).toEqual(erwartet);
  });

  it("sortiert Strom-Bezeichnungen ohne „Abschlag“ vor Nachzahlung Strom und Gutschrift Strom (#3622)", () => {
    const kosten = ["Gutschrift Strom", "Nachzahlung Strom", "Vorauszahlung Strom", "Strom", "Abschlag Strom"].map((bezeichnung, i) =>
      zeile({
        beleg: `beleg-${i + 1}`,
        bezeichnung,
        datum: `2026-0${i + 1}-10`,
        betrieblich: 1_000,
        netto: 1_000,
        steuer: 190,
        brutto: 1_190,
        privat: 0,
      }),
    );
    expect(bauen(kosten).jahresuebersicht.map((j) => j.buchung)).toEqual([
      "Abschlag Strom",
      "Strom",
      "Vorauszahlung Strom",
      "Nachzahlung Strom",
      "Gutschrift Strom",
    ]);
  });

  it("hält Belege ohne Zahlung getrennt und zählt sie in keine Summe", () => {
    const a = bauen([zeile({ datum: "2026-02-10" })], {
      ohneZahlung: [zeile({ datum: null, beleg: "beleg-offen", betrieblich: 12_000, netto: 10_000, steuer: 1_900, brutto: 11_900, privat: 0 })],
      belege: [quelle({ id: "beleg-1" }), quelle({ id: "beleg-offen", rechnungsnummer: "OFFEN-1" })],
    });
    expect(a.ohneZahlung).toHaveLength(1);
    expect(a.ohneZahlung[0]!.datum).toBeNull();
    expect(a.ohneZahlung[0]!.belegId).toBe("B");
    expect(a.zusammenfassung.netto).toBe(33_340);
    expect(a.kopf.zeilen).toBe(1);
    expect(a.belege.map((b) => [b.id, b.referenz])).toEqual([
      ["A", "MB-1"],
      ["B", "OFFEN-1"],
    ]);
    expect(a.hinweise.some((h) => h.includes("Ohne Zahlung gebucht: B (OFFEN-1) über 120,00"))).toBe(true);
    expect(a.hinweise.some((h) => h.includes("zählen in keine Summe"))).toBe(true);
  });

  it("führt ein Jahr nur mit Belegen ohne Zahlung als Blatt mit 0 Buchungen und ohne Zeitraum", () => {
    const a = bauen([], {
      ohneZahlung: [zeile({ datum: null, betrieblich: 9_500, netto: 8_000, steuer: 1_520, brutto: 9_520, privat: 0 })],
      belege: [quelle({ id: "beleg-1" })],
    });
    expect(a.kopf.zeilen).toBe(0);
    expect(a.kopf.zeitraum).toBeNull();
    expect(a.zusammenfassung).toEqual({ netto: 0, steuer: 0, brutto: 0, privat: 0, gesamt: 0, vorsteuerAbziehbar: 0 });
    expect(a.ohneZahlung).toHaveLength(1);
    // Kein „keine Aufwendungen“-Satz: Die Belege sind gebucht, nur noch nicht gezahlt
    expect(a.hinweise.some((h) => h.includes("keine Aufwendungen"))).toBe(false);
  });

  it("hält eine Zeile mit fremdem Zahlungsjahr aus den Halbjahren heraus und nennt sie im Wachposten", () => {
    const a = bauen([
      zeile({ datum: "2026-03-31", netto: 10_000, steuer: 1_900, brutto: 11_900, betrieblich: 10_000, privat: 20_000 }),
      zeile({ beleg: "beleg-2", datum: "2027-01-05", betrieblich: 5_000, privat: 10_000 }),
    ]);
    expect(zeilenAus(a).map((z) => z.datum)).toEqual(["2026-03-31"]);
    expect(a.ausserhalb?.titel).toBe("Außerhalb des Jahres 2026");
    expect(a.ausserhalb?.zeilen.map((z) => z.datum)).toEqual(["2027-01-05"]);
    const hinweis = a.hinweise.find((h) => h.includes("außerhalb des Jahres"));
    expect(hinweis).toContain("2027");
    expect(hinweis).toContain("Zahlungsdatum");
    expect(hinweis).toContain("E6003101");
    // Jahresübersicht und Zusammenfassung tragen die fremde Zeile nicht
    expect(a.jahresuebersicht).toHaveLength(1);
    expect(a.jahresuebersicht[0]!.summe.gesamt).toBe(31_900);
    expect(a.zusammenfassung.gesamt).toBe(31_900);
  });

  it("bildet Konten, Flächen und Zeilen ohne Fläche aus den Zeilen des Jahres", () => {
    const a = bauen([
      zeile({ datum: "2026-02-10", flaeche: zimmerVorn, konto: "4288" }),
      zeile({ datum: "2026-09-10", beleg: "beleg-2", flaeche: zimmerHinten, konto: "6348" }),
      zeile({ datum: "2026-10-10", beleg: "beleg-3", flaeche: null, konto: "4288" }),
    ]);
    expect(a.konten).toEqual(["4288", "6348"]);
    expect(a.flaechen).toEqual([
      { flaeche: zimmerVorn, von: 2, bis: 2 },
      { flaeche: zimmerHinten, von: 9, bis: 9 },
    ]);
    expect(a.zeilenOhneFlaeche).toBe(1);
  });

  it("händigt Kennungen A..Z und danach AA aus, sortiert nach erstem Datum und dem Verzeichnis", () => {
    expect([0, 1, 25, 26, 27, 51, 52].map(belegKennung)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA"]);
    const kosten = Array.from({ length: 27 }, (_, i) =>
      zeile({
        beleg: `b${i}`,
        datum: `2026-01-${String(i + 1).padStart(2, "0")}`,
        bezeichnung: `Zeile ${i}`,
      }),
    );
    const belege = kosten.map((k) => quelle({ id: k.beleg, rechnungsnummer: `R-${k.beleg}` }));
    const a = bauen(kosten, { belege });
    expect(a.belege.map((b) => b.id)).toEqual([...Array(26)].map((_, i) => String.fromCharCode(65 + i)).concat("AA"));
    expect(a.belege[26]!.referenz).toBe("R-b26");
    // Reihenfolge: erstes Datum aufsteigend, auch wenn die Eingabe unsortiert kommt
    const b = bauen([zeile({ beleg: "spaet", datum: "2026-05-01" }), zeile({ beleg: "frueh", datum: "2026-01-01" })], {
      belege: [quelle({ id: "spaet", rechnungsnummer: "R-S" }), quelle({ id: "frueh", rechnungsnummer: "R-F" })],
    });
    expect(b.belege.map((x) => x.referenz)).toEqual(["R-F", "R-S"]);
    expect(zeilenAus(b).map((z) => z.referenz)).toEqual(["R-F", "R-S"]);
  });

  it("sortiert Belege am selben Tag in Zeilenreihenfolge des Journals und Belege ohne Datum nach Referenz", () => {
    const a = bauen(
      [zeile({ beleg: "zweit", datum: "2026-03-01" }), zeile({ beleg: "erst", datum: "2026-03-01" }), zeile({ beleg: "ohne-b", datum: "2026-03-01" })],
      {
        ohneZahlung: [zeile({ beleg: "undatiert-b", datum: null }), zeile({ beleg: "undatiert-a", datum: null })],
        belege: [
          quelle({ id: "zweit", rechnungsnummer: "R-Z", dokumentId: "zweit" }),
          quelle({ id: "erst", rechnungsnummer: "R-E", dokumentId: "erst" }),
          quelle({ id: "ohne-b", rechnungsnummer: "R-O", dokumentId: "ohne-b" }),
          quelle({ id: "undatiert-b", rechnungsnummer: "R-UB", dokumentId: "undatiert-b" }),
          quelle({ id: "undatiert-a", rechnungsnummer: "R-UA", dokumentId: "undatiert-a" }),
        ],
      },
    );
    expect(a.belege.map((b) => b.referenz)).toEqual(["R-Z", "R-E", "R-O", "R-UA", "R-UB"]);
  });

  it("bildet die Referenz aus Dateiname, Rechnungsnummer, Belegdatum und Zahlungsdatum und den Kurztext aus Lieferant und Vorlage", () => {
    const basis = quelle({ id: "q" });
    // #3600: der vollständige Dateiname geht vor — auch neben einer vorhandenen Rechnungsnummer
    expect(belegReferenz({ ...basis, rechnungsnummer: "R-7", dateiname: " 2026-01-10 Stadtwerke Muster Stromrechnung RE-7.pdf " }, null)).toBe(
      "2026-01-10 Stadtwerke Muster Stromrechnung RE-7.pdf",
    );
    expect(belegReferenz({ ...basis, rechnungsnummer: "  R-7  " }, null)).toBe("R-7");
    expect(belegReferenz({ ...basis, rechnungsnummer: "   ", dateiname: "miete.pdf" }, null)).toBe("miete.pdf");
    expect(belegReferenz({ ...basis, rechnungsnummer: "", dateiname: null, belegdatum: "2026-01-10" }, null)).toBe("Beleg vom 10.01.2026");
    expect(belegReferenz({ ...basis, rechnungsnummer: "", dateiname: null, belegdatum: null }, "2026-02-05")).toBe("Beleg vom 05.02.2026");
    expect(belegReferenz({ ...basis, rechnungsnummer: "", dateiname: null, belegdatum: null }, null)).toBe("Beleg ohne Datum");

    expect(belegKurztext({ ...basis, lieferant: "Vermieter", vorlagenname: "Miete monatlich", beschreibung: "Abschlag" })).toBe("Vermieter · Miete monatlich");
    expect(belegKurztext({ ...basis, lieferant: "Vermieter", vorlagenname: null, beschreibung: "Abschlag" })).toBe("Vermieter · Abschlag");
    expect(belegKurztext({ ...basis, lieferant: "Vermieter", vorlagenname: null, beschreibung: "" })).toBe("Vermieter");
    expect(belegKurztext({ ...basis, lieferant: " ", vorlagenname: null, beschreibung: "" })).toBe("–");
  });

  it("nennt die Abzugsmethode je Fall, streicht den alten Kasten und addiert die Pauschale nie zu den tatsächlichen Kosten", () => {
    const nurKosten = bauen([zeile({ datum: "2026-02-10" })]);
    // #3573: Über den Blöcken steht kein Kasten mehr; der Abzugsmethoden-Satz ist der erste Hinweis und sagt nicht „getrennt“
    expect(nurKosten.hinweise[0]).toBe(
      "Gewählte Abzugsmethode für 2026: Tatsächliche Aufwendungen gemäß § 4 Abs. 5 Satz 1 Nr. 6b EStG. Die Jahrespauschale wird nicht in Anspruch genommen.",
    );
    expect(nurKosten.hinweise.join(" ")).not.toContain("zeigt beide getrennt");
    expect(nurKosten.hinweise.join(" ")).not.toContain("nur eines von beidem");
    // Keine Gesamtsumme über beide Wege: die Zusammenfassung zählt nur die Zeilen, der Pauschalenblock steht daneben
    expect(nurKosten.pauschale).toBeNull();
    expect(nurKosten.zusammenfassung.gesamt).toBe(39_675 + 66_660);

    const nurPauschale = bauen([], { pauschale: pauschale630 });
    expect(nurPauschale.pauschale).toMatchObject({ betrag: 63_000, monate: [1, 2, 3, 4, 5, 6, 9, 10, 11, 12] });
    expect(nurPauschale.pauschale?.satz).toContain("1.260");
    expect(nurPauschale.hinweise[0]).toBe(
      "Gewählte Abzugsmethode für 2026: Jahrespauschale nach § 4 Abs. 5 Satz 1 Nr. 6b EStG; tatsächliche Aufwendungen werden nicht angesetzt.",
    );
    expect(nurPauschale.zusammenfassung.gesamt).toBe(0);
    expect(nurPauschale.jahresuebersicht).toEqual([]);
    expect(nurPauschale.kopf.zeitraum).toBeNull();
    expect(nurPauschale.hinweise.join(" ")).toContain("keine Aufwendungen");

    // Sind Pauschale und tatsächliche Kosten zugleich gebucht (gesperrter Fehlerfall), trägt der Trenn-Satz die Einordnung
    const beide = bauen([zeile({ datum: "2026-02-10" })], { pauschale: pauschale630 });
    expect(beide.hinweise[0]).toContain("stehen anstelle voneinander");
    expect(beide.hinweise[0]).toContain("nur eines von beidem");
    expect(beide.hinweise[0]).toContain("gebucht sind hier beide Wege zugleich");
    expect(beide.hinweise[0]).not.toContain("zeigt beide getrennt");
    expect(beide.hinweise.some((h) => h.startsWith("Gewählte Abzugsmethode"))).toBe(false);

    // Vor 2023 trägt der Hinweis den Grund, die Abzugsmethode schreibt nicht „wird nicht in Anspruch genommen“
    const alt = bauen([zeile({ datum: "2022-02-10" })], { jahr: 2022 });
    expect(alt.pauschale).toBeNull();
    expect(alt.hinweise.join(" ")).toContain("Die Jahrespauschale gibt es erst ab 2023");
    expect(alt.hinweise.some((h) => h.startsWith("Gewählte Abzugsmethode"))).toBe(false);
    expect(alt.hinweise.join(" ")).not.toContain("wird nicht in Anspruch genommen");
    expect(alt.hinweise.join(" ")).not.toContain("zeigt beide getrennt");
  });

  it("gibt jedem Quelldokument eine Kennung und führt alle Belege derselben Quelldatei darauf (#3576, #3579)", () => {
    const monate = ["2026-01-10", "2026-02-10", "2026-03-10"];
    const kosten = [
      // Drei Monate aus derselben Vorlage: drei Belege, eine Quelldatei
      ...monate.map((datum, i) => zeile({ beleg: `miete-${i + 1}`, datum, bezeichnung: "Miete Arbeitszimmer" })),
      // Ein gewöhnlicher Beleg mit zwei Positionen: zwei Zeilen, eine Kennung
      zeile({ beleg: "strom-1", datum: "2026-02-20", bezeichnung: "Wasser/Abwasser" }),
      zeile({ beleg: "strom-1", datum: "2026-02-20", bezeichnung: "Abschlag Strom" }),
      // Ein zweiter gewöhnlicher Beleg bekommt seine eigene Kennung, auch wenn er dieselbe Bezeichnung trägt
      zeile({ beleg: "strom-2", datum: "2026-04-20", bezeichnung: "Abschlag Strom" }),
    ];
    const belege = [
      ...monate.map((belegdatum, i) =>
        quelle({
          id: `miete-${i + 1}`,
          quelldokument: "sha256:dauer-1",
          rechnungsnummer: null,
          dateiname: "mietvertrag.pdf",
          vorlagenname: "Miete Arbeitszimmer",
          belegdatum,
        }),
      ),
      quelle({ id: "strom-1", rechnungsnummer: "SW-1", belegdatum: "2026-02-20", beschreibung: "Abschlag Strom" }),
      quelle({ id: "strom-2", rechnungsnummer: "SW-2", belegdatum: "2026-04-20", beschreibung: "Abschlag Strom" }),
    ];
    const a = bauen(kosten, { belege });
    // Das Verzeichnis hat einen Eintrag je Quelldokument, keinen zweiten für die Monatsausprägungen derselben Quelldatei
    expect(a.belege.map((b) => [b.id, b.referenz])).toEqual([
      ["A", "mietvertrag.pdf"],
      ["B", "SW-1"],
      ["C", "SW-2"],
    ]);
    expect(zeilenAus(a).map((z) => [z.datum, z.belegId])).toEqual([
      ["2026-01-10", "A"],
      ["2026-02-10", "A"],
      ["2026-02-20", "B"],
      ["2026-02-20", "B"],
      ["2026-03-10", "A"],
      ["2026-04-20", "C"],
    ]);
    // Kopfzahlen: 3 Quelldokumente, 5 Buchungsvorgänge (drei Monatsausprägungen und zwei gewöhnliche Belege) und 6 Buchungspositionen
    expect(a.kopf.quelldokumente).toBe(3);
    expect(a.kopf.buchungsvorgaenge).toBe(5);
    expect(a.kopf.buchungspositionen).toBe(6);
    expect(a.kopf.zeilen).toBe(6);
  });

  it("vergibt eine Kennung je Quelldatei, auch bei verschiedener Rolle, Periode und Rechnungsnummer (#3579)", () => {
    const kosten = [
      // Dieselbe Datei dreimal: Vorlage/Vorauszahlung, Abrechnung mit Rechnungsnummer, weitere Abschlagsperiode
      zeile({ beleg: "vorlage-1", datum: "2026-01-10", bezeichnung: "Vorauszahlungen Betriebskosten" }),
      zeile({ beleg: "abrechnung-1", datum: "2026-02-10", bezeichnung: "Nachzahlung Betriebskosten und Heizung" }),
      zeile({ beleg: "periode-2", datum: "2026-03-10", bezeichnung: "Abschlag Wasser" }),
      // Eine andere Datei bleibt eine eigene Kennung
      zeile({ beleg: "strom-1", datum: "2026-04-10", bezeichnung: "Abschlag Strom" }),
    ];
    const belege = [
      quelle({ id: "vorlage-1", quelldokument: "sha256:aa11", rechnungsnummer: "", vorlagenname: "Betriebskosten", belegdatum: "2026-01-10" }),
      quelle({ id: "abrechnung-1", quelldokument: "sha256:aa11", rechnungsnummer: "RE-2025-7", belegdatum: "2026-02-10" }),
      quelle({ id: "periode-2", quelldokument: "sha256:aa11", rechnungsnummer: "RE-2025-8", dateiname: "wasser.pdf", belegdatum: "2026-03-10" }),
      quelle({ id: "strom-1", quelldokument: "sha256:bb22", rechnungsnummer: "ST-1", dateiname: "strom.pdf", belegdatum: "2026-04-10" }),
    ];
    const a = bauen(kosten, { belege });
    expect(a.belege.map((b) => b.id)).toEqual(["A", "B"]);
    // Der zusammengelegte Eintrag bevorzugt die aussagekräftigste Referenz (#3600): periode-2 trägt den vollständigen
    // Dateinamen wasser.pdf, also steht er da — nicht die erste Rechnungsnummer RE-2025-7 der Datei
    expect(a.belege.map((b) => [b.id, b.referenz])).toEqual([
      ["A", "wasser.pdf"],
      ["B", "strom.pdf"],
    ]);
    expect(zeilenAus(a).map((z) => [z.datum, z.belegId])).toEqual([
      ["2026-01-10", "A"],
      ["2026-02-10", "A"],
      ["2026-03-10", "A"],
      ["2026-04-10", "B"],
    ]);
    // Drei Belege derselben Datei sind drei Buchungsvorgänge, aber ein Quelldokument
    expect([a.kopf.quelldokumente, a.kopf.buchungsvorgaenge, a.kopf.buchungspositionen]).toEqual([2, 4, 4]);
  });

  it("bevorzugt als Referenz den vollständigen Dateinamen und fällt ohne ihn auf die Rechnungsnummer zurück (#3600)", () => {
    // Zwei Quelldokumente, je zwei Belege derselben Datei: Die erste Datei trägt einen Dateinamen, die zweite nicht
    const kosten = [
      zeile({ beleg: "mit-datei-1", datum: "2026-01-10" }),
      zeile({ beleg: "mit-datei-2", datum: "2026-02-10" }),
      zeile({ beleg: "ohne-datei-1", datum: "2026-03-10" }),
      zeile({ beleg: "ohne-datei-2", datum: "2026-04-10" }),
    ];
    const belege = [
      quelle({ id: "mit-datei-1", quelldokument: "sha256:aa33", rechnungsnummer: "RE-2026-1", dateiname: "2026-01-10 Abschlag Muster Strom.pdf" }),
      quelle({ id: "mit-datei-2", quelldokument: "sha256:aa33", rechnungsnummer: "RE-2026-2", dateiname: null }),
      quelle({ id: "ohne-datei-1", quelldokument: "sha256:bb44", rechnungsnummer: "RE-2026-3", dateiname: null }),
      quelle({ id: "ohne-datei-2", quelldokument: "sha256:bb44", rechnungsnummer: "RE-2026-4", dateiname: null }),
    ];
    const a = bauen(kosten, { belege });
    expect(a.belege.map((b) => [b.id, b.referenz])).toEqual([
      ["A", "2026-01-10 Abschlag Muster Strom.pdf"],
      ["B", "RE-2026-3"],
    ]);
    // Einzelbelege folgen derselben Regel: mit Dateiname der Dateiname, ohne ihn die Rechnungsnummer
    const einzeln = bauen([zeile({ beleg: "einzeln-1", datum: "2026-01-10" }), zeile({ beleg: "einzeln-2", datum: "2026-02-10" })], {
      belege: [
        quelle({ id: "einzeln-1", rechnungsnummer: "RE-2026-5", dateiname: "2026-01-10 Rechnung Muster.pdf" }),
        quelle({ id: "einzeln-2", rechnungsnummer: "RE-2026-6", dateiname: null }),
      ],
    });
    expect(einzeln.belege.map((b) => [b.id, b.referenz])).toEqual([
      ["A", "2026-01-10 Rechnung Muster.pdf"],
      ["B", "RE-2026-6"],
    ]);
  });

  it("zeigt eine Pauschale über 0,00 € nicht als Block, sondern nennt sie im Hinweis", () => {
    const a = bauen([], { pauschale: { betrag: 0, monate: [] } });
    expect(a.pauschale).toBeNull();
    expect(JSON.stringify(a)).not.toContain("1.260");
    expect(a.hinweise.some((h) => h.includes("keine Jahrespauschale"))).toBe(true);
    const storniert = bauen([], { pauschale: { betrag: 0, monate: [1, 2, 3] } });
    expect(storniert.pauschale).toBeNull();
    expect(storniert.hinweise.some((h) => h.includes("keine Jahrespauschale"))).toBe(true);
  });

  it("trägt die Vorsteuer und den Namen des Blattes, ohne etwas zu empfehlen", () => {
    const a = bauen([zeile({ datum: "2026-02-10" })], { vorsteuer: 17_100 });
    expect(a.zusammenfassung.vorsteuerAbziehbar).toBe(17_100);
    expect(a.kopf.titel).toBe("Jahresaufstellung Arbeitszimmer 2026");
    // #3591: Der Hinweis zur Geschäftsraummiete steht nur auf dem Blatt, wenn es Buchungen in E6003201 gibt
    expect(a.hinweise.join(" ")).not.toContain("E6003201");
    const mitMiete = bauen([zeile({ datum: "2026-02-10" })], { geschaeftsraummiete: true });
    expect(mitMiete.hinweise.join(" ")).toContain("E6003201");
    expect(mitMiete.hinweise.join(" ")).toContain("Ein Anteil, der als Miete für Geschäftsräume gebucht ist");
    // #3583: Der Mittelpunkt-Absatz entfällt; das Blatt erklärt nicht mehr sein Datenmodell
    expect(a.hinweise.join(" ")).not.toContain("Mittelpunkt");
    expect(a.hinweise.join(" ")).not.toContain("führt dieses Blatt bei tatsächlichen Kosten nicht");
    expect(JSON.stringify(a)).not.toMatch(/empfehl|günstiger|lohnt/i);
  });

  it("nennt im Kurztext eines Quelldokuments alle seine Rollen und Perioden, bei einer Rolle wie bisher (#3590)", () => {
    const belege = [
      // Betriebskosten-Datei: Vorlage (Vorauszahlungen) und Abrechnung (Gutschrift)
      quelle({
        id: "voraus-1",
        quelldokument: "sha256:betrieb",
        rechnungsnummer: "",
        vorlagenname: "Vorauszahlungen Betriebskosten und Heizung",
        beschreibung: "",
        belegdatum: "2026-01-10",
      }),
      quelle({
        id: "abrechnung-1",
        quelldokument: "sha256:betrieb",
        rechnungsnummer: "BK-1",
        vorlagenname: null,
        beschreibung: "Gutschrift Betriebskosten und Heizung",
        belegdatum: "2026-02-10",
      }),
      // Wasser-Datei: zwei Abschlagsperioden und Gutschrift
      quelle({
        id: "wasser-1",
        quelldokument: "sha256:wasser",
        rechnungsnummer: "",
        vorlagenname: "Stadtwerke Muster Abschlag Wasser 2025/26",
        beschreibung: "",
        belegdatum: "2026-01-18",
      }),
      quelle({
        id: "wasser-2",
        quelldokument: "sha256:wasser",
        rechnungsnummer: "",
        vorlagenname: "Stadtwerke Muster Abschlag Wasser 2026/27",
        beschreibung: "",
        belegdatum: "2026-02-18",
      }),
      quelle({
        id: "wasser-gutschrift",
        quelldokument: "sha256:wasser",
        rechnungsnummer: "W-1",
        vorlagenname: null,
        beschreibung: "Gutschrift Frischwasser",
        belegdatum: "2026-03-18",
      }),
      // Nur Abschläge (eine Rolle, eine Periode): Der Kurztext bleibt wie bisher
      quelle({
        id: "nur-abschlag",
        quelldokument: "sha256:abschlag",
        rechnungsnummer: "ST-1",
        vorlagenname: "Versorger Muster Abschlag Strom",
        beschreibung: "",
        belegdatum: "2026-04-16",
      }),
      // Nur Abschläge (eine Rolle, zwei Perioden): ebenfalls wie bisher, die erste Quelle
      quelle({
        id: "nur-abschlag-2a",
        quelldokument: "sha256:abschlag2",
        rechnungsnummer: "ST-2",
        vorlagenname: "Abschlag Wasser 2025/26",
        beschreibung: "",
        belegdatum: "2026-05-05",
      }),
      quelle({
        id: "nur-abschlag-2b",
        quelldokument: "sha256:abschlag2",
        rechnungsnummer: "ST-3",
        vorlagenname: "Abschlag Wasser 2026/27",
        beschreibung: "",
        belegdatum: "2026-06-05",
      }),
    ];
    const kosten = [
      zeile({ beleg: "voraus-1", datum: "2026-01-10", bezeichnung: "Vorauszahlungen Betriebskosten" }),
      zeile({ beleg: "abrechnung-1", datum: "2026-02-10", bezeichnung: "Gutschrift Betriebskosten und Heizung" }),
      zeile({ beleg: "wasser-1", datum: "2026-01-18", bezeichnung: "Abschlag Wasser" }),
      zeile({ beleg: "wasser-2", datum: "2026-02-18", bezeichnung: "Abschlag Wasser" }),
      zeile({ beleg: "wasser-gutschrift", datum: "2026-03-18", bezeichnung: "Gutschrift Frischwasser" }),
      zeile({ beleg: "nur-abschlag", datum: "2026-04-16", bezeichnung: "Versorger Muster Abschlag Strom" }),
      zeile({ beleg: "nur-abschlag-2a", datum: "2026-05-05", bezeichnung: "Abschlag Wasser" }),
      zeile({ beleg: "nur-abschlag-2b", datum: "2026-06-05", bezeichnung: "Abschlag Wasser" }),
    ];
    const a = bauen(kosten, { belege });
    expect(a.belege.map((b) => b.kurztext)).toEqual([
      "Hausverwaltung Muster · Vorauszahlungen Betriebskosten und Heizung einschließlich Gutschrift Betriebskosten und Heizung",
      "Hausverwaltung Muster · Stadtwerke Muster Abschlag Wasser 2025/26 und 2026/27 einschließlich Gutschrift Frischwasser",
      "Hausverwaltung Muster · Versorger Muster Abschlag Strom",
      "Hausverwaltung Muster · Abschlag Wasser 2025/26",
    ]);
  });

  it("nennt eine Nachzahlung als eigene Rolle und reiht sie ab der dritten mit „sowie“ ein (#3590)", () => {
    const belege = [
      quelle({
        id: "abschlag-1",
        quelldokument: "sha256:betrieb",
        rechnungsnummer: "",
        vorlagenname: "Vorauszahlungen Betriebskosten",
        beschreibung: "",
        belegdatum: "2026-01-10",
      }),
      quelle({
        id: "hausmeister-1",
        quelldokument: "sha256:betrieb",
        rechnungsnummer: "",
        vorlagenname: null,
        beschreibung: "Hausmeister",
        belegdatum: "2026-02-10",
      }),
      quelle({
        id: "nachzahlung-1",
        quelldokument: "sha256:betrieb",
        rechnungsnummer: "BK-2",
        vorlagenname: null,
        beschreibung: "Nachzahlung Betriebskosten",
        belegdatum: "2026-03-10",
      }),
    ];
    const kosten = [
      zeile({ beleg: "abschlag-1", datum: "2026-01-10", bezeichnung: "Vorauszahlungen Betriebskosten" }),
      zeile({ beleg: "hausmeister-1", datum: "2026-02-10", bezeichnung: "Hausmeister" }),
      zeile({ beleg: "nachzahlung-1", datum: "2026-03-10", bezeichnung: "Nachzahlung Betriebskosten" }),
    ];
    const a = bauen(kosten, { belege });
    expect(a.belege.map((b) => b.kurztext)).toEqual([
      "Hausverwaltung Muster · Vorauszahlungen Betriebskosten einschließlich Hausmeister sowie Nachzahlung Betriebskosten",
    ]);
  });

  it("hält ein Quelldokument mit bezahltem und unbezahltem Beleg an seinem ersten Zahlungsdatum im Verzeichnis", () => {
    // Dauerbeleg derselben Quelldatei: Januar bezahlt, Dezember noch ohne Zahlung; ein späterer Beleg (Februar) folgt dahinter.
    const belege = [
      quelle({ id: "miete-jan", quelldokument: "sha256:miete", rechnungsnummer: "M-01", belegdatum: "2026-01-01" }),
      quelle({ id: "miete-dez", quelldokument: "sha256:miete", rechnungsnummer: "M-12", belegdatum: "2026-12-01" }),
      quelle({ id: "strom-feb", quelldokument: "sha256:strom", rechnungsnummer: "S-02", belegdatum: "2026-02-01" }),
    ];
    const a = bauen(
      [zeile({ beleg: "miete-jan", datum: "2026-01-10", bezeichnung: "Miete" }), zeile({ beleg: "strom-feb", datum: "2026-02-10", bezeichnung: "Strom" })],
      {
        ohneZahlung: [zeile({ beleg: "miete-dez", datum: null, bezeichnung: "Miete" })],
        belege,
      },
    );
    expect(a.belege.map((b) => [b.id, b.referenz])).toEqual([
      ["A", "M-01"],
      ["B", "S-02"],
    ]);
    expect(a.ohneZahlung[0]!.belegId).toBe("A");
  });

  it("nennt einen Zeitraum in Worten", () => {
    expect(zeitraumText({ von: 9, bis: 12 })).toBe("September bis Dezember");
    expect(zeitraumText({ von: 5, bis: 5 })).toBe("Mai");
  });
});
