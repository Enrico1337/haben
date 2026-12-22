import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Betragszeile } from "../lib/betragszeile.ts";
import { dauerbelegPlatzhalter } from "../lib/dauerbeleg.ts";
import type { PlaceholderGroup } from "../lib/placeholders.ts";
import { flaecheMenuePunkt } from "./DauerbelegFlaeche.tsx";
import { BeschreibungFeld, DauerbelegPositionen, positionenStep, satzAuswahl } from "./DauerbelegPositionen.tsx";
import type { PlaceholderControlProps } from "./PlaceholderField.tsx";

// Die Kontaktauswahl des Formulars zieht die Server Functions und damit die Umgebungsprüfung nach; hier wird nichts davon
// gebraucht, die Beträge stehen ohne Kontakte da
vi.mock("../server/functions/contacts.ts", () => ({ getContactDetail: vi.fn(), saveContact: vi.fn() }));
vi.mock("../server/functions/bankverbindungen.ts", () => ({ getBankverbindungAuswahl: vi.fn() }));

/*
 * Positionen im Dauerbeleg (#2816, #2812, #355): Jede Position trägt ihre eigene Kategorie, die Vorlage selbst hat keine.
 * An einer Miete steht der Privatanteil nach Fläche als Unterzeile mit denselben Feldern wie am Beleg, die Entnahme folgt
 * dem Satz.
 */

const MIETE = "aaaaaaaa-1111-4111-8111-111111111111";
const ENTNAHME = "bbbbbbbb-2222-4222-8222-222222222222";

const zeile = (patch: Partial<Betragszeile>): Betragszeile => ({
  key: 1,
  taxRate: 1900,
  net: "1.000,00",
  tax: "190,00",
  gross: "1.190,00",
  taxTouched: false,
  basis: "net",
  category: "miete",
  ...patch,
});

const render = (amounts: Betragszeile[], parsed: { net: number; tax: number }[], platzhalter: PlaceholderGroup[] = []) =>
  renderToStaticMarkup(
    createElement(DauerbelegPositionen, {
      error: () => undefined,
      categories: [
        { value: "miete", label: "Miete" },
        { value: "telefon", label: "Telefon" },
        { value: "internet", label: "Internet" },
      ],
      amounts,
      platzhalter,
      parsed,
      nachweis: "ausweis" as const,
      sums: { net: 100_000, tax: 19_000, gross: 119_000 },
      updateAmount: () => {},
      removeAmount: () => {},
      addRate: () => {},
      addFlaeche: () => {},
    }),
  );

describe("Positionen: Kategorie und Fläche je Position (#2816, #2812)", () => {
  it("eine Position kommt auch dazu, wenn ihre Kategorie jeden Satz schon trägt: Sie kann eine andere bekommen", () => {
    const amounts = ([1900, 700, 0] as const).map((taxRate, i) => zeile({ key: i + 1, taxRate }));
    const html = render(
      amounts,
      amounts.map(() => ({ net: 100, tax: 0 })),
    );
    expect(html).toContain("Position hinzufügen");
  });

  it("jede Position zeigt ihre eigene Kategorie, eine neue ohne Kategorie ein leeres Feld", () => {
    const html = render(
      [zeile({ category: null }), zeile({ key: 2, taxRate: 700, net: "10,00", tax: "0,70", gross: "10,70", category: "telefon" })],
      [
        { net: 100_000, tax: 19_000 },
        { net: 1_000, tax: 70 },
      ],
    );
    expect(html).toContain('aria-label="Kategorie Position 1"');
    expect(html).toContain('aria-label="Kategorie Position 2"');
    expect(html).not.toContain('value="Miete"');
    expect(html).toContain('value="Telefon"');
  });

  it("jede Position zeigt ihr Beschreibungsfeld mit ihrem Wert und höchstens 200 Zeichen (#3612)", () => {
    const html = render(
      [
        zeile({ key: 1, taxRate: 700, net: "30,00", tax: "2,10", gross: "32,10", description: "Frischwasser" }),
        zeile({ key: 2, taxRate: 0, net: "10,00", tax: "0,00", gross: "10,00", description: "Abwasser" }),
      ],
      [
        { net: 3_000, tax: 210 },
        { net: 1_000, tax: 0 },
      ],
    );
    expect(html).toMatch(/aria-label="Beschreibung Position 1"[^>]*value="Frischwasser"/);
    expect(html).toMatch(/aria-label="Beschreibung Position 2"[^>]*value="Abwasser"/);
    expect(html).toMatch(/aria-label="Beschreibung Position 1"[^>]*maxlength="200"/);
    expect(html).toContain('name="beschreibung-1"');
  });

  it("eine leere Beschreibung bleibt ein leeres Feld", () => {
    const html = render([zeile({ key: 1, description: "" })], [{ net: 100_000, tax: 19_000 }]);
    expect(html).toMatch(/aria-label="Beschreibung Position 1"[^>]*value=""/);
  });

  it("die Fläche steht als Unterzeile an der Miete, mit Rechnung und Entnahme nach dem Satz", () => {
    const html = render(
      [
        zeile({ category: "miete", zeilenKey: MIETE }),
        zeile({
          key: 2,
          net: "",
          tax: "",
          gross: "",
          category: "privatentnahme",
          zeilenKey: ENTNAHME,
          parentKey: MIETE,
          flaeche: { business: "14,77", total: "80,42" },
        }),
      ],
      [
        { net: 100_000, tax: 19_000 },
        { net: 0, tax: 0 },
      ],
    );
    expect(html).toContain("davon privat nach Fläche");
    expect(html).toContain('aria-label="Betriebliche Fläche Position 1 in Quadratmetern"');
    expect(html).toContain('aria-label="Ganze Fläche Position 1 in Quadratmetern"');
    expect(html).toContain("aufgerundet auf 18,37 %");
    // 81,63 % privat aus 1.000,00 €: 816,30 € Entnahme netto, als Feld nur zum Lesen wie am Beleg (#355)
    expect(html).toMatch(/aria-label="Privat netto Position 1 in Euro" value="816,30"[^>]*readonly=""/);
    expect(html).toContain('aria-label="Privatanteil nach Fläche Position 1 entfernen"');
  });

  it("die Fläche bietet nur eine Position an, die es als Fläche gibt; ⋯ steht trotzdem an jeder (#355)", () => {
    const telefon = render([zeile({ category: "telefon", zeilenKey: MIETE })], [{ net: 100_000, tax: 19_000 }]);
    expect(telefon).toContain('aria-label="Mehr zu Position 1"');
    const punkt = (moeglich: boolean) => flaecheMenuePunkt({ moeglich, flaeche: false, entnahme: false, hinzufuegen: () => {} });
    expect(punkt(false)).toMatchObject({ disabled: true, hinweis: "Nur bei Miete und Arbeitszimmer" });
    expect(punkt(true)).toMatchObject({ disabled: false, hinweis: undefined });
  });

  it("bietet den Privatanteil nach Fläche auch dann an, wenn schon eine Entnahme darunter steht (#2812)", () => {
    // Privatanteil nach Prozent aus #1975: Der Menüpunkt macht ihn zur Zeile nach Fläche, statt eine zweite anzulegen
    const prozent = render(
      [
        zeile({ key: 1, category: "miete", zeilenKey: MIETE }),
        zeile({ key: 2, net: "250,00", tax: "47,50", gross: "297,50", category: "privatentnahme", zeilenKey: ENTNAHME, parentKey: MIETE }),
      ],
      [
        { net: 100_000, tax: 19_000 },
        { net: 25_000, tax: 4_750 },
      ],
    );
    expect(prozent).toContain('aria-label="Mehr zu Position 1"');
    // Steht die Fläche schon, bleibt der Punkt stehen und ist gesperrt: So sieht man, dass die Zeile schon da ist
    const mitFlaeche = render(
      [
        zeile({ key: 1, category: "miete", zeilenKey: MIETE }),
        zeile({
          key: 2,
          net: "",
          tax: "",
          gross: "",
          category: "privatentnahme",
          zeilenKey: ENTNAHME,
          parentKey: MIETE,
          flaeche: { business: "14,77", total: "80,42" },
        }),
      ],
      [
        { net: 100_000, tax: 19_000 },
        { net: 0, tax: 0 },
      ],
    );
    expect(mitFlaeche).toContain('aria-label="Mehr zu Position 1"');
  });

  it("zwei Positionen in verschiedenen Kategorien tragen beide 19 % (#2816)", () => {
    // Telefon 30,00 € und Internet 10,00 €, beide zu 19 %: Der Server nimmt das an (jeKategorie), also muss das Formular
    // den Satz an der zweiten Zeile anbieten. Die Zeile entsteht mit „+ Steuersatz“ zunächst mit einem freien Satz (7 %);
    // ihre Kategorie steht danach auf Internet.
    const html = render(
      [
        zeile({ key: 1, category: "telefon", zeilenKey: MIETE }),
        zeile({ key: 2, taxRate: 700, net: "10,00", tax: "0,70", gross: "10,70", category: "internet", zeilenKey: ENTNAHME }),
      ],
      [
        { net: 3_000, tax: 570 },
        { net: 1_000, tax: 70 },
      ],
    );
    expect(html).toContain('aria-label="Steuersatz Position 2"');
    // Beide Zeilen bieten 19 % an: Telefon als eigenen Satz, Internet, weil es dort noch keinen gibt
    const amounts = [
      zeile({ key: 1, category: "telefon", zeilenKey: MIETE }),
      zeile({ key: 2, taxRate: 700, net: "10,00", tax: "0,70", gross: "10,70", category: "internet", zeilenKey: ENTNAHME }),
    ];
    expect(satzAuswahl(amounts, 0).map((o) => o.value)).toEqual(["1900", "700", "0"]);
    expect(satzAuswahl(amounts, 1).map((o) => o.value)).toEqual(["1900", "700", "0"]);
    // Derselbe Satz zweimal in derselben Kategorie bleibt gesperrt: Eine zweite Telefonzeile bekäme 19 % nicht
    const zweiTelefon = [amounts[0]!, { ...amounts[1]!, category: "telefon" }];
    expect(satzAuswahl(zweiTelefon, 1).map((o) => o.value)).toEqual(["700", "0"]);
  });
});

describe("Positionen: Linie, Knöpfe und Summen (#355)", () => {
  it("jede Position steht unter einer Linie mit Nummer und Mülleimer, die einzige ohne Mülleimer", () => {
    const zwei = render(
      [zeile({ key: 1, zeilenKey: MIETE }), zeile({ key: 2, taxRate: 700, zeilenKey: ENTNAHME })],
      [
        { net: 100_000, tax: 19_000 },
        { net: 100_000, tax: 7_000 },
      ],
    );
    expect(zwei).toContain('class="line-header"');
    expect(zwei).toContain('aria-label="Position 1 entfernen"');
    expect(zwei).toContain('aria-label="Position 2 entfernen"');
    const eine = render([zeile({ key: 1, zeilenKey: MIETE })], [{ net: 100_000, tax: 19_000 }]);
    expect(eine).not.toContain("entfernen");
    expect(eine).toContain("Position hinzufügen");
  });

  it("die Summe je Beleg steht als Tabelle, ohne Steuerausweis ohne Umsatzsteuer", () => {
    const html = render([zeile({ key: 1, zeilenKey: MIETE })], [{ net: 100_000, tax: 19_000 }]);
    expect(html).toContain('class="summen-tabelle dauerbeleg-summen"');
    expect(html).toContain("Gesamt je Beleg");
    expect(html).toContain("1.190,00\u00a0€");
  });
});

describe("Positionen: eine Reihe erst, wenn die Kategorie lesbar bleibt (#355)", () => {
  it("stellt die Kategorie unter 720 px über die übrigen Felder", () => {
    // Bei 520 px blieben neben Satz, drei Beträgen und den Abständen nur 32 px für die Kategorie
    expect(positionenStep(520)).toBe("schmal");
    expect(positionenStep(719)).toBe("schmal");
    expect(positionenStep(720)).toBe("breit");
  });
});

/** Alle Elemente des Baums, den BeschreibungFeld zurückgibt, ohne ihn zu rendern */
function elemente(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as ReactElement<{ children?: ReactNode }>;
  return [el as ReactElement<Record<string, unknown>>, ...[el.props.children].flat(Infinity).flatMap((kind) => elemente(kind as ReactNode))];
}

const platzhalterControl: PlaceholderControlProps = {
  id: "beschreibung-3",
  "aria-describedby": undefined,
  "aria-invalid": undefined,
  "aria-autocomplete": "list",
  "aria-controls": undefined,
  "aria-activedescendant": undefined,
};

describe("Positionen: Beschreibung der Position ist verdrahtet (#3612)", () => {
  it("schreibt eine Eingabe in amounts[].description der Position", () => {
    const updateAmount = vi.fn();
    const baum = BeschreibungFeld({
      error: () => undefined,
      platzhalter: [],
      updateAmount,
      a: zeile({ key: 3, description: "" }),
      nummer: 2,
    });
    const feld = elemente(baum).find((el) => el.props.label === "Beschreibung");
    expect(feld).toBeTruthy();
    const eingabe = (
      feld!.props.children as (control: PlaceholderControlProps) => ReactElement<{
        name: string;
        maxLength: number;
        onChange: (event: { target: { value: string } }) => void;
      }>
    )(platzhalterControl);
    expect(eingabe.props.name).toBe("beschreibung-3");
    expect(eingabe.props.maxLength).toBe(200);
    eingabe.props.onChange({ target: { value: "Frischwasser" } });
    expect(updateAmount).toHaveBeenCalledTimes(1);
    expect(updateAmount).toHaveBeenCalledWith(3, { description: "Frischwasser" });
  });

  it("bietet im Beschreibungsfeld die Platzhalter des Termins an und warnt nicht vor {monat}", () => {
    const platzhalter = dauerbelegPlatzhalter("2026-10-20");
    const html = render(
      [zeile({ key: 3, taxRate: 700, net: "20,00", tax: "1,40", gross: "21,40", description: "Frischwasser {monat}" })],
      [{ net: 2_000, tax: 140 }],
      platzhalter,
    );
    expect(html).toContain('aria-label="Platzhalter für Beschreibung"');
    // Die Vorlage behält den Platzhalter; Haben setzt ihn erst am erzeugten Termin-Beleg ein
    expect(html).toMatch(/aria-label="Beschreibung Position 1"[^>]*value="Frischwasser \{monat\}"/);
    expect(html).not.toContain("kennt Haben hier nicht");
    const baum = BeschreibungFeld({ error: () => undefined, platzhalter, updateAmount: () => {}, a: zeile({ key: 3 }), nummer: 1 });
    const feld = elemente(baum).find((el) => el.props.label === "Beschreibung")!;
    const groups = feld.props.placeholders as PlaceholderGroup[];
    expect(groups.flatMap((g) => g.items.map((i) => i.key))).toEqual(["monat", "jahr", "quartal", "zeitraum"]);
  });
});
