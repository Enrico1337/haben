import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { VORLAGE_HINWEIS } from "../../../lib/belegliste.ts";
import { ablegenGrundText, AbschlagLautSchreiben, abschlagKlammer, OhnePositionen, VorlageHinweise, VorlagePositionen } from "./-beleg-vorlagegrundlage.tsx";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, params }: { children: unknown; params?: { id?: string } }) => createElement("a", { "data-dauerbeleg": params?.id }, children as never),
}));

const zwolfAbschlaege = Array.from({ length: 12 }, (_, i) => ({ beschreibung: `Abschlag ${i + 1}`, satz: 1900, netto: 10168 }));

type HinweisDaten = Parameters<typeof VorlageHinweise>[0]["data"];

/** Ausschnitt der Belegseite, den die Hinweise lesen: Zustand, Vorlagen und die beiden gespeicherten Spalten */
function hinweisDaten(zustand: HinweisDaten["zustand"], recurringDocumentId: string | null, vorlagen: { id: string; name: string }[]): HinweisDaten {
  return {
    zustand,
    vorlagen,
    document: { recurringDocumentId, abgelegtGrund: "kein_buchungsbeleg", abgelegtAm: null },
  } as unknown as HinweisDaten;
}

const hinweise = (data: HinweisDaten) =>
  renderToStaticMarkup(
    createElement(VorlageHinweise, {
      data,
      inhaber: true,
      busy: false,
      onRueckgaengig: () => {},
    }),
  );

describe("Belegseite einer Vorlagegrundlage (#3298)", () => {
  it("macht aus dem gespeicherten Grund den lesbaren Text", () => {
    expect(ablegenGrundText("kein_buchungsbeleg")).toBe("");
    expect(ablegenGrundText("kein_buchungsbeleg: Abschlagsplan")).toBe("Abschlagsplan");
    expect(ablegenGrundText(null)).toBe("");
  });

  it("zeigt Betrag, Laufzeit und gleiche Abschlagzeilen als Klammer", () => {
    const markup = renderToStaticMarkup(
      createElement(AbschlagLautSchreiben, {
        doc: { gross: 145200, serviceFrom: "2026-01-01", serviceTo: "2026-12-31" } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"],
        zeilen: zwolfAbschlaege,
      }),
    );
    expect(markup).toContain("Abschlag laut Schreiben");
    expect(markup).toMatch(/1\.452,00\s€/);
    expect(markup).toMatch(/\(12 × 121,00\s€\)/);
    expect(markup).toContain("Laufzeit: 01.01.2026–31.12.2026");
    expect(markup).toContain("Keine Buchungspositionen");
  });

  it("zeigt beim Mietvertrag ohne Betrag kein „Abschlag laut Schreiben“", () => {
    const markup = renderToStaticMarkup(
      createElement(AbschlagLautSchreiben, {
        doc: { gross: 0, serviceFrom: null, serviceTo: null } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"],
        zeilen: [],
      }),
    );
    expect(markup).not.toContain("Abschlag laut Schreiben");
    expect(markup).not.toMatch(/0,00\s€/);
    expect(markup).toContain("Vorlagegrundlage");
    expect(markup).toContain("Keine Buchungspositionen");
  });

  it("setzt keine Klammer bei einem einzelnen Abschlag (E.ON-Vertragsbestätigung)", () => {
    const markup = renderToStaticMarkup(
      createElement(AbschlagLautSchreiben, {
        doc: { gross: 7700, serviceFrom: null, serviceTo: null } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"],
        zeilen: [{ beschreibung: "Abschlag Strom pro Monat", satz: 1900, netto: 6471 }],
      }),
    );
    expect(markup).toMatch(/77,00\s€/);
    expect(markup).not.toContain("×");
  });

  it("setzt keine Klammer, wenn die Zeilen verschieden sind oder nicht zum Betrag passen", () => {
    expect(abschlagKlammer({ gross: 145200 }, zwolfAbschlaege)).toMatch(/^\(12 × 121,00\s€\)$/);
    expect(abschlagKlammer({ gross: 145200 }, [...zwolfAbschlaege, { satz: 1900, netto: 5000 }])).toBeNull();
    expect(abschlagKlammer({ gross: 145201 }, zwolfAbschlaege)).toBeNull();
    expect(abschlagKlammer({ gross: 7700 }, [{ satz: 1900, netto: 6471 }])).toBeNull();
    expect(abschlagKlammer({ gross: 0 }, [])).toBeNull();
    // Negative Raten tragen keine Klammer: das ist kein Abschlag, sondern eine Gutschrift (#3386)
    expect(
      abschlagKlammer(
        { gross: -145200 },
        zwolfAbschlaege.map((z) => ({ ...z, netto: -z.netto })),
      ),
    ).toBeNull();
  });

  it("setzt die Klammer für zwölf gespeicherte Positionen ohne Beschreibung (#3386)", () => {
    // So kommen die Zeilen aus document_splits: Beschreibung leer, Netto und Satz je Rate; 12 × 119,00 € = 1.428,00 €
    const gespeichert = Array.from({ length: 12 }, () => ({ beschreibung: "", satz: 1900, netto: 10000 }));
    expect(abschlagKlammer({ gross: 142800 }, gespeichert)).toMatch(/^\(12 × 119,00\s€\)$/);
    expect(abschlagKlammer({ gross: 11900 }, gespeichert.slice(0, 1))).toBeNull();
  });

  it("zeigt beim Abgelegten den Abschlag-Kasten nicht, denn abgelegt wird jedes offene Original", () => {
    const abgelegt = renderToStaticMarkup(createElement(OhnePositionen, { doc: { abgelegtGrund: "kein_buchungsbeleg" } as never }));
    expect(abgelegt).not.toContain("Abgelegt als kein Buchungsbeleg");
    expect(abgelegt).toContain("Keine Buchungspositionen: Der Beleg wird nicht gebucht.");
    expect(abgelegt).not.toContain("Abschlag laut Schreiben");
    expect(abgelegt).not.toContain("gebucht wird über den Dauerbeleg");
    expect(abgelegt).not.toContain("1.452,00");
  });

  it("zeigt bei In Vorlage übernommen den Abschlag und die Positionen eingeklappt unter „Belegangaben korrigieren“", () => {
    const hundertAbschlaege = Array.from({ length: 12 }, (_, i) => ({ beschreibung: `Abschlag ${i + 1}`, satz: 1900, netto: 8403 }));
    const doc = { gross: 120000, serviceFrom: "2026-01-01", serviceTo: "2026-12-31" } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"];
    const positionen = createElement("p", { "data-positionen": "editierbar" }, "Positionen");
    const übernommen = renderToStaticMarkup(createElement(VorlagePositionen, { zustand: "in_vorlage", doc, zeilen: hundertAbschlaege }, positionen));
    expect(übernommen).toContain("Abschlag laut Schreiben");
    expect(übernommen).toMatch(/1\.200,00\s€/);
    expect(übernommen).toMatch(/\(12 × 100,00\s€\)/);
    expect(übernommen).toContain("Belegangaben korrigieren");
    expect(übernommen).toContain("Gilt nur für die Anzeige des Belegs — gebucht wird über den Dauerbeleg.");
    expect(übernommen).toContain('data-positionen="editierbar"');
    // Eingeklappt: kein offenes details
    expect(übernommen).not.toContain("<details open");
    // Beim Abgelegten bleiben Positionen und Korrektur-Hinweis weg
    const abgelegt = renderToStaticMarkup(createElement(VorlagePositionen, { zustand: "abgelegt", doc, zeilen: hundertAbschlaege }, positionen));
    expect(abgelegt).toContain("Keine Buchungspositionen: Der Beleg wird nicht gebucht.");
    expect(abgelegt).not.toContain("Abschlag laut Schreiben");
    expect(abgelegt).not.toContain("Belegangaben korrigieren");
    expect(abgelegt).not.toContain("Gilt nur für die Anzeige des Belegs");
    expect(abgelegt).not.toContain('data-positionen="editierbar"');
  });

  it("sagt bei einer „Kein Beleg?“-Vorlagegrundlage, dass Speichern mit Beträgen den Beleg normal macht (#3386)", () => {
    const doc = { gross: 120000, serviceFrom: "2026-01-01", serviceTo: "2026-12-31" } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"];
    const positionen = createElement("p", { "data-positionen": "editierbar" }, "Positionen");
    const markup = renderToStaticMarkup(createElement(VorlagePositionen, { zustand: "in_vorlage", doc, zeilen: [], keinBeleg: true }, positionen));
    expect(markup).toContain("Belegangaben korrigieren");
    expect(markup).toContain("Mit Beträgen gespeichert fällt der Hinweis „Laut KI kein Beleg“ weg");
    expect(markup).toContain("solange die KI keine künftige Forderung und keinen Abschlag gemeldet hat");
    expect(markup).toContain("Mit Beträgen gespeichert wird er ein normaler Beleg, solange die KI keine künftige Forderung und keinen Abschlag gemeldet hat");
    expect(markup).not.toContain("gebucht wird über den Dauerbeleg");
    // Gegenprobe: beim Abschlag bleibt der Hinweis auf den Dauerbeleg, und der negative Betrag verliert ihn nicht
    const abschlag = renderToStaticMarkup(createElement(VorlagePositionen, { zustand: "in_vorlage", doc, zeilen: [] }, positionen));
    expect(abschlag).toContain("Gilt nur für die Anzeige des Belegs — gebucht wird über den Dauerbeleg.");
    const minus = { gross: -1200, serviceFrom: null, serviceTo: null } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"];
    const negativ = renderToStaticMarkup(createElement(VorlagePositionen, { zustand: "in_vorlage", doc: minus, zeilen: [], keinBeleg: true }, positionen));
    expect(negativ).toContain("Negativer Betrag — Gutschrift oder Lesefehler.");
    expect(negativ).not.toContain("gebucht wird über den Dauerbeleg");
  });

  it("zeigt bei In Vorlage übernommen auch ohne gelesenen Betrag „Belegangaben korrigieren“ (#3386)", () => {
    const doc = { gross: 0, serviceFrom: null, serviceTo: null } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"];
    const positionen = createElement("p", { "data-positionen": "editierbar" }, "Positionen");
    const übernommen = renderToStaticMarkup(createElement(VorlagePositionen, { zustand: "in_vorlage", doc, zeilen: [] }, positionen));
    expect(übernommen).toContain("Vorlagegrundlage");
    expect(übernommen).not.toContain("Abschlag laut Schreiben");
    expect(übernommen).not.toMatch(/0,00\s€/);
    expect(übernommen).toContain("Belegangaben korrigieren");
    expect(übernommen).toContain('data-positionen="editierbar"');
  });

  it("zeigt bei In Vorlage übernommen ohne Betrag, aber gespeicherten Positionen Karte, Hinweis und Positionen zugleich (#3386)", () => {
    const doc = { gross: 0, serviceFrom: null, serviceTo: null } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"];
    const positionen = createElement("p", { "data-positionen": "editierbar" }, "Positionen");
    const gespeichert = Array.from({ length: 12 }, (_, i) => ({ beschreibung: `Abschlag ${i + 1}`, satz: 1900, netto: 10000 }));
    const übernommen = renderToStaticMarkup(createElement(VorlagePositionen, { zustand: "in_vorlage", doc, zeilen: gespeichert }, positionen));
    // Ohne Betrag trägt der Kasten den Namen der Karte, die Klammer fällt weg; Hinweis und Positionen stehen daneben
    expect(übernommen).toContain('aria-label="Vorlagegrundlage"');
    expect(übernommen).not.toContain("Abschlag laut Schreiben");
    expect(übernommen).not.toContain("×");
    expect(übernommen).toContain("Keine Buchungspositionen: Der Beleg wird nicht gebucht, gebucht wird über den Dauerbeleg.");
    expect(übernommen).toContain("Belegangaben korrigieren");
    expect(übernommen).toContain('data-positionen="editierbar"');
    expect(übernommen).not.toContain("<details open");
  });

  it("zeigt einen negativen gelesenen Betrag neutral als „Betrag laut Schreiben“ mit Gutschrift-Hinweis (#3386)", () => {
    const doc = { gross: -1200, serviceFrom: null, serviceTo: null } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"];
    const markup = renderToStaticMarkup(createElement(AbschlagLautSchreiben, { doc, zeilen: [] }));
    // Ein negativer Betrag ist kein Abschlag; der Kasten heißt neutral wie die Karte, der Betrag bleibt sichtbar
    expect(markup).toContain('aria-label="Vorlagegrundlage"');
    expect(markup).toContain("Betrag laut Schreiben");
    expect(markup).toMatch(/-12,00\s€/);
    expect(markup).toContain("Negativer Betrag — Gutschrift oder Lesefehler; gebucht wird über den Dauerbeleg.");
    expect(markup).not.toContain("Abschlag laut Schreiben");
    expect(markup).not.toContain("×");
    // Gegenprobe: ein positiver Betrag trägt weiter den Abschlag und die Klammer gleicher Raten
    const positiv = { gross: 142800, serviceFrom: null, serviceTo: null } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"];
    const positivMarkup = renderToStaticMarkup(
      createElement(AbschlagLautSchreiben, { doc: positiv, zeilen: Array.from({ length: 12 }, () => ({ beschreibung: "", satz: 1900, netto: 10000 })) }),
    );
    expect(positivMarkup).toContain('aria-label="Abschlag laut Schreiben"');
    expect(positivMarkup).toMatch(/\(12 × 119,00\s€\)/);
    expect(positivMarkup).not.toContain("Negativer Betrag");
  });

  it("nennt „Abgelegt als kein Buchungsbeleg“ auf der Seite nur einmal", () => {
    const doc = { gross: 145200, serviceFrom: null, serviceTo: null, abgelegtGrund: "kein_buchungsbeleg", abgelegtAm: "2026-12-16T10:00:00Z" };
    const markup = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(VorlageHinweise, {
          data: { zustand: "abgelegt", document: doc } as unknown as Parameters<typeof VorlageHinweise>[0]["data"],
          inhaber: true,
          busy: false,
          onRueckgaengig: () => {},
        }),
        createElement(OhnePositionen, { doc: doc as never }),
      ),
    );
    expect(markup.match(/Abgelegt als kein Buchungsbeleg/g)?.length).toBe(1);
    expect(markup).toContain("Keine Buchungspositionen: Der Beleg wird nicht gebucht.");
  });

  it.each([
    ["gutschrift", "Als Gutschrift übernommen"],
    ["ausgangsrechnung", "Als Ausgangsrechnung übernommen"],
    ["kein_buchungsbeleg", "Abgelegt als kein Buchungsbeleg"],
  ])("verweist beim Grund %s auf die Rechnung und gibt den Beleg erst nach deren Storno frei (#3543)", (abgelegtGrund, titel) => {
    const daten = (rechnungStorniert: boolean) =>
      ({
        zustand: "abgelegt",
        vorlagen: [],
        rechnungId: "rechnung-1",
        rechnungStorniert,
        document: { recurringDocumentId: null, abgelegtGrund, abgelegtAm: "2026-12-16T10:00:00Z" },
      }) as unknown as HinweisDaten;
    const gilt = hinweise(daten(false));
    expect(gilt).toContain(`${titel} (am 16.12.2026).`);
    expect(gilt).toContain("gebucht ist die übernommene Ausgangsrechnung");
    expect(gilt).toContain(">Zur Rechnung</a>");
    expect(gilt).not.toContain("Rückgängig");

    const storniert = hinweise(daten(true));
    expect(storniert).toContain("Die Rechnung ist inzwischen storniert.");
    expect(storniert).toContain(">Zur Rechnung</a>");
    // Der Knopf steht rechts neben dem Text, nicht darunter (DESIGN.md, Hinweis mit Aktion)
    expect(storniert).toMatch(/banner-aktion.*<\/span><button[^>]*>Rückgängig<\/button><\/div>/);
    // Die Steuerberatung hat keinen Knopf und liest deshalb auch nicht davon
    const nurLesen = renderToStaticMarkup(createElement(VorlageHinweise, { data: daten(true), inhaber: false, busy: false, onRueckgaengig: () => {} }));
    expect(nurLesen).toContain("Die Rechnung ist inzwischen storniert.");
    expect(nurLesen).not.toMatch(/rückgängig/i);
  });

  it.each(["gutschrift", "ausgangsrechnung"])("nennt beim Grund %s die Übernahme statt der Positionen (#3543)", (abgelegtGrund) => {
    expect(renderToStaticMarkup(createElement(OhnePositionen, { doc: { abgelegtGrund } as never }))).toContain(
      "Der Beleg ist als Ausgangsrechnung übernommen.",
    );
  });

  it("zeigt den Vorlage-Verweis auch bei einer echten Rechnung und bei Abgelegt, ohne Vorlagegrundlagen-Hinweis", () => {
    const vorlagen = [{ id: "vorlage-1", name: "Wasservertrag" }];
    for (const zustand of ["neu", "gebucht"] as const) {
      const markup = hinweise(hinweisDaten(zustand, null, vorlagen));
      expect(markup).toContain("Vorlage:");
      expect(markup).toContain("Wasservertrag");
      expect(markup).toContain('data-dauerbeleg="vorlage-1"');
      expect(markup).not.toContain(VORLAGE_HINWEIS);
    }
    const abgelegt = hinweise(hinweisDaten("abgelegt", null, vorlagen));
    expect(abgelegt).toContain("Abgelegt als kein Buchungsbeleg");
    expect(abgelegt).toContain("Vorlage:");
    expect(abgelegt).not.toContain(VORLAGE_HINWEIS);
  });

  it("zeigt keinen Vorlage-Verweis am Dauerbeleg selbst oder ohne Vorlage", () => {
    expect(hinweise(hinweisDaten("neu", "vorlage-1", [{ id: "vorlage-1", name: "Wasservertrag" }]))).toBe("");
    expect(hinweise(hinweisDaten("gebucht", null, []))).toBe("");
  });

  it("nennt bei In Vorlage übernommen weiter den Vorlagegrundlagen-Hinweis", () => {
    const markup = hinweise(hinweisDaten("in_vorlage", null, [{ id: "vorlage-1", name: "Wasservertrag" }]));
    expect(markup).toContain("Vorlage:");
    expect(markup).toContain("Wasservertrag");
    expect(markup).toContain(VORLAGE_HINWEIS);
  });
});
