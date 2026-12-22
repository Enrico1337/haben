import { unknownPlaceholders } from "@haben/core";
import { texts } from "@haben/dokumente/i18n";
import { describe, expect, it } from "vitest";
import { placeholderKeys } from "../lib/placeholders.ts";
import { BELEG_NAMEN, BESTAETIGUNG_PLATZHALTER, belegPlatzhalter, SERIE_NAMEN, SERIE_PLATZHALTER } from "./beleg-platzhalter-werte.ts";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

// Das Menü verspricht die Werte, die Vorschau und Festschreiben einsetzen (rechnungsWerte mit texts(language, currency))
const editor = (language: "de" | "en", kind: "rechnung" | "angebot" = "rechnung") =>
  ({
    kind,
    quote: kind === "angebot",
    variant: null,
    language,
    nextNumber: "RE-2026-0042",
    issueDate: "2026-11-02",
    dueDate: "2026-11-16",
    validUntil: "2026-12-02",
    serviceFrom: "2026-10-01",
    serviceTo: "2026-10-31",
    previewGross: 119_000,
    currencyCode: "EUR",
    contact: { name: "Musterhof Ltd" },
    contactPersons: [
      { id: "p1", name: "Mara Beispiel", anrede: "Sehr geehrte Frau Beispiel" },
      { id: "p2", name: "Frau Jonas Muster", anrede: "" },
    ],
    contactPersonId: "p1",
    bankverbindungen: [],
    bankverbindungId: "",
  }) as unknown as InvoiceEditorModel;

const werte = (e: InvoiceEditorModel) => Object.fromEntries(belegPlatzhalter(e, "Mustermann IT").flatMap((g) => g.items.map((i) => [i.key, i.value])));

describe("belegPlatzhalter", () => {
  it("setzt Art, Datum und Betrag einer englischen Rechnung wie auf dem Blatt", () => {
    const t = texts("en", "EUR");
    expect(werte(editor("en"))).toMatchObject({
      art: t.titles.rechnung,
      ansprechpartner: "Mara Beispiel",
      datum: t.date("2026-11-02"),
      faellig: t.date("2026-11-16"),
      betrag: t.money(119_000),
      leistungszeitraum: `${t.date("2026-10-01")} – ${t.date("2026-10-31")}`,
    });
  });

  it("zeigt eine deutsche Rechnung deutsch und ohne {gueltig}", () => {
    const w = werte(editor("de"));
    expect(w).toMatchObject({ art: "Rechnung", datum: "02.11.2026", betrag: texts("de").money(119_000) });
    expect(w).not.toHaveProperty("gueltig");
  });

  it("nennt beim Angebot die Gültigkeit statt der Fälligkeit", () => {
    const w = werte(editor("de", "angebot"));
    expect(w).toMatchObject({ art: "Angebot", gueltig: "02.12.2026" });
    expect(w).not.toHaveProperty("faellig");
  });

  it("setzt den Betrag in der Währung des Belegs", () => {
    const usd = (sprache: "de" | "en") => werte({ ...editor(sprache), currencyCode: "USD" } as InvoiceEditorModel).betrag;
    expect(usd("de")).toBe("1.190,00\u00a0USD");
    expect(usd("en")).toBe("USD\u00a01,190.00");
  });

  it("übersteht eine halb getippte Währung: Der Betrag bleibt ohne Wert, der Rest steht", () => {
    const w = werte({ ...editor("de"), currencyCode: "US" } as InvoiceEditorModel);
    expect(w).toMatchObject({ art: "Rechnung", datum: "02.11.2026" });
    expect(w.betrag).toBeUndefined();
  });

  // Persönliche Anrede (#3129): folgt der Auswahl im Entwurf, ohne Person oder Anrede „Guten Tag“, nie aus dem Namen
  it("setzt {anrede} nach der gewählten Person: mit Anrede, ohne Anrede, ohne Person", () => {
    const anrede = (contactPersonId: string) => werte({ ...editor("de"), contactPersonId } as InvoiceEditorModel).anrede;
    expect(anrede("p1")).toBe("Sehr geehrte Frau Beispiel");
    expect(anrede("p2")).toBe("Guten Tag");
    expect(anrede("")).toBe("Guten Tag");
    expect(werte(editor("de", "angebot")).anrede).toBe("Sehr geehrte Frau Beispiel");
  });

  it("lässt die IBAN ohne gewähltes Zahlungskonto weg", () => {
    expect(werte(editor("de")).iban).toBeUndefined();
  });

  it("zeigt bei einer abgetretenen Rechnung die IBAN des Zahlungsempfängers", () => {
    const rechnung: InvoiceEditorModel = {
      ...editor("de"),
      paymentMethod: "ueberweisung",
      factoring: { name: "Muster Factoring", iban: "DE89370400440532013000", notice: "Forderung abgetreten." },
    };
    expect(werte(rechnung).iban).toBe("DE89 3704 0044 0532 0130 00");
    expect(werte({ ...rechnung, paymentMethod: "lastschrift" }).iban).toBeUndefined();
  });

  it("zählt {gueltig} in der Rechnung nicht als unbekannt: Die Ersetzung setzt es leer ein, statt es stehen zu lassen", () => {
    expect(unknownPlaceholders("Gültig bis {gueltig}, fällig {faellig}, {foo}", BELEG_NAMEN)).toEqual(["foo"]);
  });
});

// Serie und Auftragsbestätigung (#355): angeboten wird, was dort einen Wert bekommt, still bleibt, was die Ersetzung leert
describe("Platzhalter der Serie und der Auftragsbestätigung", () => {
  it("bietet in der Auftragsbestätigung weder Fälligkeit noch Gültigkeit an: Beim Festschreiben bleiben beide leer", () => {
    const namen = placeholderKeys(BESTAETIGUNG_PLATZHALTER);
    expect(namen).toEqual(expect.arrayContaining(["nummer", "betrag", "kunde"]));
    expect(namen).not.toContain("faellig");
    expect(namen).not.toContain("gueltig");
    const eintraege = BESTAETIGUNG_PLATZHALTER.flatMap((gruppe) => gruppe.items);
    expect(eintraege.find((item) => item.key === "datum")?.label).toBe("Datum der Bestätigung");
    expect(eintraege.find((item) => item.key === "art")?.description).toBe("Auftragsbestätigung");
  });

  it("bietet in der Serie die Platzhalter der Rechnung und die des Zeitraums an", () => {
    const namen = placeholderKeys(SERIE_PLATZHALTER);
    expect(namen).toEqual(expect.arrayContaining(["nummer", "faellig", "monat", "jahr", "zeitraum"]));
    expect(namen).not.toContain("gueltig");
  });

  it("zählt in der Serie {gueltig} und die Zeitraum-Platzhalter nicht als unbekannt", () => {
    expect(unknownPlaceholders("Gültig bis {gueltig}, Wartung {monat} {jahr}, {foo}", SERIE_NAMEN)).toEqual(["foo"]);
  });

  it("kennt in der Auftragsbestätigung alle Namen des Belegs", () => {
    expect(BELEG_NAMEN).toEqual(expect.arrayContaining(["faellig", "gueltig"]));
  });
});
