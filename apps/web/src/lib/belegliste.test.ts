import { describe, expect, it } from "vitest";
import { formatEuro } from "@haben/core";
import {
  alsVorlageAnlegenMoeglich,
  betragText,
  BELEG_SUCHE_HOECHSTENS,
  belegZustand,
  belegeImZeitraum,
  belegZahlungAuskunft,
  beleglisteSchema,
  documentStatusText,
  filterBelege,
  istVorlagegrundlage,
  offeneBelegeImZeitraum,
  standardFilter,
  sortiere,
  sucheBelege,
} from "./belegliste.ts";

const documents = [
  { id: "a", status: "neu" as const },
  { id: "b", status: "gebucht" as const },
  { id: "c", status: "gebucht" as const, cancelledOn: "2026-01-02" },
  { id: "d", status: "wartend" as const },
];

describe("filterBelege", () => {
  it("zeigt ohne Filter alle Belege", () => {
    expect(filterBelege(documents, undefined)).toEqual(documents);
  });

  it("zeigt mit „alle“ ebenfalls alle Belege", () => {
    expect(filterBelege(documents, "alle")).toEqual(documents);
  });

  it("„Zu prüfen“ zeigt nur ungebuchte Belege", () => {
    expect(filterBelege(documents, "pruefen").map((d) => d.id)).toEqual(["a"]);
  });

  it("„Gebucht“ zeigt auch stornierte Belege, die im Code gebucht bleiben, und die auf den Kurs wartenden", () => {
    expect(filterBelege(documents, "gebucht").map((d) => d.id)).toEqual(["b", "c", "d"]);
  });

  it("liefert bei keinem Treffer eine leere Liste", () => {
    expect(filterBelege([documents[0]!], "gebucht")).toEqual([]);
  });

  it("„Kein Beleg“ zeigt nur ungebuchte, die laut KI keiner sind; „Zu prüfen“ behält sie (#2353)", () => {
    const mitBeilage = [
      { id: "rechnung", status: "neu" as const, keinBeleg: false },
      { id: "agb", status: "neu" as const, keinBeleg: true },
      { id: "doch-gebucht", status: "gebucht" as const, keinBeleg: true },
    ];
    expect(filterBelege(mitBeilage, "kein-beleg").map((d) => d.id)).toEqual(["agb"]);
    expect(filterBelege(mitBeilage, "pruefen").map((d) => d.id)).toEqual(["rechnung", "agb"]);
  });
});

describe("documentStatusText bei „kein Beleg“ (#2353)", () => {
  it("nennt einen fertig ausgelesenen, ungebuchten Beleg „Kein Beleg?“", () => {
    expect(documentStatusText({ status: "neu", extractionStatus: "fertig", keinBeleg: true })).toBe("Kein Beleg?");
    expect(documentStatusText({ status: "neu", extractionStatus: "fertig" })).toBe("Zu prüfen");
  });

  it("lässt Gebuchtes, Wartendes und Fehlgeschlagenes, wie es ist", () => {
    expect(documentStatusText({ status: "gebucht", extractionStatus: "fertig", keinBeleg: true })).toBe("Gebucht");
    expect(documentStatusText({ status: "neu", extractionStatus: "wartet", keinBeleg: true })).toBe("Wartet auf Auslesung");
    expect(documentStatusText({ status: "neu", extractionStatus: "fehler", keinBeleg: true })).toBe("Prüfen");
  });
});

describe("Vorlagegrundlagen (#3298)", () => {
  const belege = [
    { id: "offen", status: "neu" as const, abgelegtAm: null, inVorlage: false },
    { id: "vorlage", status: "neu" as const, abgelegtAm: null, inVorlage: true },
    { id: "abgelegt", status: "neu" as const, abgelegtAm: "2026-12-16T10:00:00.000Z", inVorlage: false },
    { id: "beides", status: "neu" as const, abgelegtAm: "2026-12-16T10:00:00.000Z", inVorlage: true },
    { id: "gebucht", status: "gebucht" as const, abgelegtAm: null, inVorlage: false },
    { id: "wartend", status: "wartend" as const, abgelegtAm: null, inVorlage: false },
  ];

  it("belegZustand: abgelegt geht vor in_vorlage, Gebucht und Wartend bleiben unberührt", () => {
    expect(belegZustand(belege[0]!)).toBe("neu");
    expect(belegZustand(belege[1]!)).toBe("in_vorlage");
    expect(belegZustand(belege[2]!)).toBe("abgelegt");
    expect(belegZustand(belege[3]!)).toBe("abgelegt");
    expect(belegZustand(belege[4]!)).toBe("gebucht");
    expect(belegZustand(belege[5]!)).toBe("wartend");
    expect(istVorlagegrundlage("in_vorlage")).toBe(true);
    expect(istVorlagegrundlage("abgelegt")).toBe(true);
    expect(istVorlagegrundlage("neu")).toBe(false);
  });

  it("documentStatusText nennt die zwei Zustände, abgelegt zuerst", () => {
    expect(documentStatusText({ status: "neu", extractionStatus: "fertig", inVorlage: true })).toBe("In Vorlage übernommen");
    // Mietvertrag: laut KI kein Beleg, aber an einem Dauerbeleg -> der Zustandstext ist die Übernahme
    expect(documentStatusText({ status: "neu", extractionStatus: "fertig", keinBeleg: true, inVorlage: true })).toBe("In Vorlage übernommen");
    expect(documentStatusText({ status: "neu", extractionStatus: "fertig", abgelegtAm: "2026-12-16" })).toBe("Abgelegt");
    expect(documentStatusText({ status: "neu", extractionStatus: "fertig", abgelegtAm: "2026-12-16", inVorlage: true })).toBe("Abgelegt");
    expect(documentStatusText({ status: "neu", extractionStatus: "fertig" })).toBe("Zu prüfen");
  });

  it("filterBelege: Zu prüfen ohne Vorlagegrundlagen, Gebucht nur gebucht|wartend", () => {
    expect(filterBelege(belege, "pruefen").map((d) => d.id)).toEqual(["offen"]);
    expect(filterBelege(belege, "in-vorlage").map((d) => d.id)).toEqual(["vorlage"]);
    expect(filterBelege(belege, "abgelegt").map((d) => d.id)).toEqual(["abgelegt", "beides"]);
    expect(filterBelege(belege, "gebucht").map((d) => d.id)).toEqual(["gebucht", "wartend"]);
  });

  it("Kein Beleg zählt nicht, was abgelegt oder in Vorlage ist", () => {
    const mitBeilage = [
      { id: "agb", status: "neu" as const, keinBeleg: true },
      { id: "agb-vorlage", status: "neu" as const, keinBeleg: true, inVorlage: true },
      { id: "agb-abgelegt", status: "neu" as const, keinBeleg: true, abgelegtAm: "2026-12-16" },
    ];
    expect(filterBelege(mitBeilage, "kein-beleg").map((d) => d.id)).toEqual(["agb"]);
    expect(filterBelege(mitBeilage, "pruefen").map((d) => d.id)).toEqual(["agb"]);
  });
});

describe("belegeImZeitraum (#2330)", () => {
  const belege = [
    { id: "datum", documentDate: "2026-03-31", uploadedAt: "2026-05-02T10:00:00Z" },
    { id: "ohne-datum", documentDate: null, uploadedAt: "2026-03-31T22:30:00Z" },
    { id: "april", documentDate: "2026-04-01", uploadedAt: new Date("2026-04-02T08:00:00Z") },
  ];
  const ids = (von?: string, bis?: string) => belegeImZeitraum(belege, { von, bis }).map((b) => b.id);

  it("nimmt das Belegdatum, ohne Belegdatum den Tag des Hochladens in Deutschland", () => {
    // 31.03. 22:30 UTC ist in Deutschland schon der 1. April
    expect(ids("2026-01-01", "2026-03-31")).toEqual(["datum"]);
    expect(ids("2026-04-01", "2026-04-30")).toEqual(["ohne-datum", "april"]);
  });

  it("ohne Zeitraum alle, eine Grenze allein begrenzt nur auf einer Seite", () => {
    expect(ids()).toEqual(["datum", "ohne-datum", "april"]);
    expect(ids(undefined, "2026-03-31")).toEqual(["datum"]);
  });
});

describe("offeneBelegeImZeitraum (#3400)", () => {
  const belege = [
    { id: "neu-im-monat", status: "neu" as const, documentDate: "2026-04-15", uploadedAt: "2026-04-15", abgelegtAm: null, inVorlage: false },
    { id: "neu-ohne-datum", status: "neu" as const, documentDate: null, uploadedAt: "2026-05-02", abgelegtAm: null, inVorlage: false },
    { id: "wartend-im-monat", status: "wartend" as const, documentDate: "2026-04-20", uploadedAt: "2026-04-20", abgelegtAm: null, inVorlage: false },
    { id: "gebucht-im-monat", status: "gebucht" as const, documentDate: "2026-04-10", uploadedAt: "2026-04-10", abgelegtAm: null, inVorlage: false },
    { id: "ausserhalb", status: "neu" as const, documentDate: "2026-05-01", uploadedAt: "2026-05-01", abgelegtAm: null, inVorlage: false },
    { id: "abgelegt", status: "neu" as const, documentDate: "2026-04-10", uploadedAt: "2026-04-10", abgelegtAm: "2026-04-11", inVorlage: false },
    { id: "in-vorlage", status: "neu" as const, documentDate: null, uploadedAt: "2026-04-10", abgelegtAm: null, inVorlage: true },
  ];

  it("zählt wie die BWA: ungebucht, Datum im Zeitraum oder ohne Datum, ohne Vorlagegrundlagen", () => {
    expect(offeneBelegeImZeitraum(belege, { von: "2026-04-01", bis: "2026-04-30" }).map((b) => b.id)).toEqual([
      "neu-im-monat",
      "neu-ohne-datum",
      "wartend-im-monat",
    ]);
  });
});

describe("sucheBelege", () => {
  const belege = [
    { id: "n", supplierName: "Nordlicht GmbH", invoiceNumber: "NL-1", filename: "a.jpg", gross: 11_900, status: "neu" as const },
    { id: "c", supplierName: "Codewerk", invoiceNumber: null, filename: "Rechnung-7.pdf", gross: 5_000, status: "gebucht" as const },
  ];

  it("findet nach Lieferant, Belegnummer und Dateiname ohne auf Groß- und Kleinschreibung zu achten", () => {
    expect(sucheBelege(belege, "nordlicht")).toEqual([belege[0]]);
    expect(sucheBelege(belege, "NL-1")).toEqual([belege[0]]);
    expect(sucheBelege(belege, "rechnung-7")).toEqual([belege[1]]);
  });

  it("findet nach dem Betrag", () => {
    expect(sucheBelege(belege, "119,00")).toEqual([belege[0]]);
  });

  it("lässt ein leeres Suchfeld alles zeigen", () => {
    expect(sucheBelege(belege, "  ")).toEqual(belege);
  });

  it("sucht nur unter dem gewählten Filter", () => {
    expect(sucheBelege(filterBelege(belege, "pruefen"), "Codewerk")).toEqual([]);
  });

  it("nimmt die Belege dazu, die der Server über Positionsbeschreibung oder Notiz gefunden hat", () => {
    expect(sucheBelege(belege, "Objekt Nord", new Set(["c"]))).toEqual([belege[1]]);
    expect(sucheBelege(filterBelege(belege, "pruefen"), "Objekt Nord", new Set(["c"]))).toEqual([]);
  });

  it("findet Lieferant, Nummer und Dateiname auch ohne Punkt, Bindestrich, Leerzeichen oder Akzent (#3360)", () => {
    const punkt = { id: "p", supplierName: "X.Y.Z. Energie GmbH", invoiceNumber: "X-1", filename: "x.pdf", gross: 8_000, status: "neu" as const };
    const strasse = { id: "s", supplierName: "Straße & Söhne", invoiceNumber: null, filename: "s.jpg", gross: 4_000, status: "neu" as const };
    const alle = [punkt, strasse, ...belege];
    expect(sucheBelege(alle, "XYZ")).toEqual([punkt]);
    expect(sucheBelege(alle, "X.Y.Z.")).toEqual([punkt]);
    expect(sucheBelege(alle, "x y z")).toEqual([punkt]);
    expect(sucheBelege(alle, "Strasse sohne")).toEqual([strasse]);
    expect(sucheBelege(belege, "NL1")).toEqual([belege[0]]);
  });

  it("trifft mit reiner Satzzeichen-Eingabe nichts direkt und fällt nicht auf den Punkt zurück (#3447)", () => {
    const punkt = { id: "p", supplierName: "X.Y.Z. Energie GmbH", invoiceNumber: "X-1", filename: "x.pdf", gross: 8_000, status: "neu" as const };
    expect(sucheBelege([punkt], ".")).toEqual([]);
    // Der Text-Rückfall des Servers bleibt: passt ein Texttreffer, zeigt ihn die Liste
    expect(sucheBelege([punkt], ".", new Set(["p"]))).toEqual([punkt]);
  });

  it("nimmt Texttreffer nur, wenn Lieferant, Nummer, Dateiname oder Betrag nichts treffen (#3360)", () => {
    // Dateiname „Rechnung-7.pdf“ trifft direkt: der Beleg aus nachText bleibt draußen (sonst „fluten“ häufige PDF-Wörter die Liste)
    expect(sucheBelege(belege, "rechnung", new Set(["n"]))).toEqual([belege[1]]);
    // Ohne direkten Treffer kommen die Texttreffer durch
    expect(sucheBelege(belege, "objekt nord", new Set(["c"]))).toEqual([belege[1]]);
  });
});

describe("sortiere", () => {
  const zeile = (id: string, gross: number, documentDate: string | null, supplierName = "") => ({
    id,
    gross,
    documentDate,
    supplierName,
    filename: `${id}.pdf`,
    category: null,
    splitCount: 0,
    status: "neu" as const,
    extractionStatus: "fertig" as const,
    cancelledOn: null,
  });
  // In der Reihenfolge des Servers: zuletzt hochgeladen zuerst
  const rows = [zeile("a", 500, "2026-03-01", "Zeta"), zeile("b", 900, null, "Äpfel"), zeile("c", 500, "2026-01-15", "Beta")];

  it("lässt ohne Spalte die Reihenfolge des Servers", () => {
    expect(sortiere(rows, undefined, "ab", "SKR03")).toBe(rows);
  });

  it("sortiert nach Brutto und lässt Gleichstände in der Reihenfolge des Servers", () => {
    expect(sortiere(rows, "brutto", "auf", "SKR03").map((r) => r.id)).toEqual(["a", "c", "b"]);
    expect(sortiere(rows, "brutto", "ab", "SKR03").map((r) => r.id)).toEqual(["b", "a", "c"]);
  });

  it("stellt Belege ohne Datum absteigend ans Ende und sortiert Lieferanten nach deutscher Schreibweise", () => {
    expect(sortiere(rows, "datum", "ab", "SKR03").map((r) => r.id)).toEqual(["a", "c", "b"]);
    expect(sortiere(rows, "lieferant", "auf", "SKR03").map((r) => r.id)).toEqual(["b", "c", "a"]);
  });
});

describe("beleglisteSchema", () => {
  it("kürzt eine zu lange Suche aus der Adresse still, statt die Seite scheitern zu lassen", () => {
    const lang = `${"a".repeat(BELEG_SUCHE_HOECHSTENS)}überzählig`;
    expect(beleglisteSchema.parse({ suche: lang })).toEqual({ suche: "a".repeat(BELEG_SUCHE_HOECHSTENS) });
    expect(beleglisteSchema.parse({ suche: "Telekom", status: "pruefen" })).toEqual({ suche: "Telekom", status: "pruefen" });
  });

  it("lehnt unbekannte Filter und Spalten weiter ab", () => {
    expect(beleglisteSchema.safeParse({ sort: "betrag" }).success).toBe(false);
    expect(beleglisteSchema.parse({ von: "2026-01-01", bis: "2026-03-31" })).toEqual({ von: "2026-01-01", bis: "2026-03-31" });
    expect(beleglisteSchema.safeParse({ von: "1.1.2026" }).success).toBe(false);
  });
});

describe("Zahlungsstand gebuchter Belege über das Geschäftskonto (#2187)", () => {
  it("das Wort zeigt den Zahlungsstand; Storno und Ungebuchtes bleiben, wie sie sind", () => {
    const gebucht = { status: "gebucht" as const, extractionStatus: "fertig" as const };
    expect(documentStatusText({ ...gebucht, zahlung: { stand: "bezahlt" } })).toBe("Bezahlt");
    expect(documentStatusText({ ...gebucht, zahlung: { stand: "teilbezahlt" } })).toBe("Teilbezahlt");
    expect(documentStatusText({ ...gebucht, zahlung: { stand: "offen" } })).toBe("Offen");
    expect(documentStatusText({ ...gebucht, zahlung: null })).toBe("Gebucht");
    expect(documentStatusText({ ...gebucht, cancelled: true, zahlung: { stand: "offen" } })).toBe("Storniert");
    expect(documentStatusText({ status: "neu", extractionStatus: "fertig", zahlung: { stand: "offen" } })).toBe("Zu prüfen");
  });

  it("Auskunft: am Tag der letzten Zahlung, Betrag von Brutto, fällig am", () => {
    const z = { bezahlt: 10_000, brutto: 23_800, am: "2026-11-24", faellig: "2026-12-12" };
    expect(belegZahlungAuskunft({ ...z, stand: "bezahlt" })).toBe("am 24.11.");
    expect(belegZahlungAuskunft({ ...z, stand: "teilbezahlt" })).toBe(`${formatEuro(10_000)} von ${formatEuro(23_800)}`);
    expect(belegZahlungAuskunft({ ...z, stand: "offen" })).toBe("fällig 12.12.");
    expect(belegZahlungAuskunft({ ...z, stand: "offen", faellig: null })).toBeNull();
  });

  it("nach Status sortiert die Liste nach dem angezeigten Wort, auch dem Zahlungsstand", () => {
    const zeile = (id: string, zahlung: { stand: "bezahlt" | "teilbezahlt" | "offen" } | null, cancelledOn: string | null = null) => ({
      id,
      status: "gebucht" as const,
      extractionStatus: "fertig" as const,
      cancelledOn,
      zahlung,
      supplierName: id,
      filename: id,
      category: null,
      splitCount: 0,
      gross: 100,
      documentDate: null,
    });
    const rows = [
      zeile("t", { stand: "teilbezahlt" }),
      zeile("o", { stand: "offen" }),
      zeile("g", null),
      zeile("s", null, "2026-01-02"),
      zeile("b", { stand: "bezahlt" }),
    ];
    expect(sortiere(rows, "status", "auf", "SKR03").map((r) => r.id)).toEqual(["b", "g", "o", "s", "t"]);
  });
});

describe("standardFilter", () => {
  it("öffnet mit „Zu prüfen“, solange Belege warten (#2872)", () => {
    expect(standardFilter(3)).toBe("pruefen");
  });

  it("öffnet mit „Alle“, wenn keiner wartet", () => {
    expect(standardFilter(0)).toBe("alle");
  });
});

describe("alsVorlageAnlegenMoeglich (#3298)", () => {
  const offen = { status: "neu" as const, recurringDocumentId: null, abgelegtAm: null };
  const abschlag = { angekuendigterAbschlag: true };
  const keinBeleg = { angekuendigterAbschlag: false, keinBeleg: true };

  it("bietet die Aktion am offenen Original mit Hinweis auf einen angekündigten Abschlag an", () => {
    expect(alsVorlageAnlegenMoeglich(offen, abschlag)).toBe(true);
  });

  it("bietet sie auch am offenen Original mit „Laut KI kein Beleg“ an (Vertrag, Mietvertrag)", () => {
    expect(alsVorlageAnlegenMoeglich(offen, keinBeleg)).toBe(true);
  });

  it("bietet sie ohne Hinweis nicht an", () => {
    expect(alsVorlageAnlegenMoeglich(offen, { angekuendigterAbschlag: false })).toBe(false);
  });

  it("bietet sie nicht an, wenn eine Vorlage mit derselben Datei besteht", () => {
    expect(alsVorlageAnlegenMoeglich(offen, abschlag, [{ id: "vorlage-1", name: "Abschlag" }])).toBe(false);
    expect(alsVorlageAnlegenMoeglich(offen, keinBeleg, [{ id: "vorlage-1", name: "Miete" }])).toBe(false);
  });

  it("bietet sie bei abgelegten, gebuchten und Termin-Belegen nicht an", () => {
    expect(alsVorlageAnlegenMoeglich({ ...offen, abgelegtAm: "2026-12-16T10:00:00Z" }, abschlag)).toBe(false);
    expect(alsVorlageAnlegenMoeglich({ ...offen, status: "gebucht" }, abschlag)).toBe(false);
    expect(alsVorlageAnlegenMoeglich({ ...offen, status: "wartend" }, abschlag)).toBe(false);
    expect(alsVorlageAnlegenMoeglich({ ...offen, recurringDocumentId: "vorlage-1" }, abschlag)).toBe(false);
  });
});

describe("betragText der Betragsspalte (#3398)", () => {
  const vorlage = { status: "neu" as const, abgelegtAm: null, inVorlage: true };

  it("zeigt „Abschlag“ nur an einer Vorlage mit angekündigtem Abschlag", () => {
    expect(betragText({ ...vorlage, gross: 0, angekuendigterAbschlag: true })).toBe("Abschlag");
  });

  it("zeigt an einer Vorlagegrundlage ohne angekündigten Abschlag „Vertrag“ statt „Abschlag“", () => {
    expect(betragText({ ...vorlage, gross: 0, angekuendigterAbschlag: false })).toBe("Vertrag");
    // Ein alter Stand ohne das Feld gilt ebenfalls als kein angekündigter Abschlag
    expect(betragText({ ...vorlage, gross: 145200 })).toBe("Vertrag");
  });

  it("lässt „Abgelegt“ bei „–“, auch wenn der Beleg einen Betrag trägt und in Vorlage wäre", () => {
    expect(betragText({ status: "neu", abgelegtAm: "2026-12-16T10:00:00Z", gross: 145200, angekuendigterAbschlag: true })).toBe("–");
    expect(betragText({ status: "neu", abgelegtAm: "2026-12-16T10:00:00Z", inVorlage: true, gross: 0 })).toBe("–");
  });

  it("zeigt am gewöhnlichen Beleg den Bruttobetrag, ohne Betrag „–“", () => {
    expect(betragText({ status: "neu", gross: 11900 })).toBe(formatEuro(11900));
    expect(betragText({ status: "gebucht", gross: 0 })).toBe("–");
    expect(betragText({ status: "neu", gross: 0 })).toBe("–");
  });

  it("zeigt an einem gebuchten Beleg mit Abschlagshinweis weiter den Betrag", () => {
    expect(betragText({ status: "gebucht", gross: 11900, angekuendigterAbschlag: true })).toBe(formatEuro(11900));
  });
});
