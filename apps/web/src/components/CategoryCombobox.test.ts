import { EXPENSE_CATEGORY_KEYS, kategorieMitKonto } from "@haben/core";
import { describe, expect, it } from "vitest";
import { searchOptions } from "../lib/combobox.ts";
import { kategorieSuchfelder } from "./CategoryCombobox.tsx";
import { gruppeVon, kategorieRang } from "./KategorieGruppen.ts";

/* Suche in der Kategorieauswahl mit der Nummer des Kontos hinter der Bezeichnung (#1438) */

const eintraege = (kr: "SKR03" | "SKR04") =>
  [...EXPENSE_CATEGORY_KEYS].sort((a, b) => kategorieRang(a) - kategorieRang(b)).map((value) => ({ value, label: kategorieMitKonto(kr, value) }));
const suche = (kr: "SKR03" | "SKR04", text: string) =>
  searchOptions(eintraege(kr), text, (e) => kategorieSuchfelder(e.label, gruppeVon(e.value), e.value)).hits.map((e) => e.value);

describe("Suche nach Nummer, Bezeichnung und Gruppe", () => {
  it("findet nach der Nummer, in SKR04 und SKR03 je die richtige", () => {
    expect(suche("SKR04", "6805")).toEqual(["telefon"]);
    expect(suche("SKR03", "4920")).toEqual(["telefon"]);
    expect(suche("SKR03", "6805")).toEqual([]);
  });

  it("findet nach der Bezeichnung, auch mitten im Wort und ohne Groß- und Kleinschreibung", () => {
    expect(suche("SKR04", "Telefon")).toEqual(["telefon"]);
    expect(suche("SKR04", "tanken")).toEqual(["kfzBetrieb"]);
  });

  it("findet die angezeigte Zeile „Bezeichnung (Nummer)“ und nach Gruppe", () => {
    expect(suche("SKR04", "Telefon (6805)")).toEqual(["telefon"]);
    expect(suche("SKR04", "Fahrzeug")).toContain("kfzBetrieb");
  });

  it("stellt einen genauen Namen vor Treffer über den Namen der Gruppe, damit Enter die richtige wählt", () => {
    // „Werbung und Bewirtung“ ist die Gruppe von Werbung, Bewirtung und Geschenken
    expect(suche("SKR04", "Bewirtung")[0]).toBe("bewirtung");
    expect(suche("SKR03", "Bewirtung")[0]).toBe("bewirtung");
    expect(suche("SKR04", "Beiträge")[0]).toBe("beitraege");
    expect(suche("SKR04", "Fremdleistung")[0]).toBe("fremdleistung");
  });

  it("findet über ein Stichwort, das nicht im Namen steht, nach den Treffern im Namen (#2918)", () => {
    expect(suche("SKR04", "Karton")).toEqual(["verpackung"]);
    // #3374: Eingangsfracht heißt bei vielen „Fracht“ oder „Versand“, nicht „Bezugsnebenkosten“
    expect(suche("SKR04", "Eingangsfracht")).toEqual(["bezugsnebenkosten"]);
    expect(suche("SKR03", "3800")).toEqual(["bezugsnebenkosten"]);
    // #3601: „Einfuhrzoll“ steht nicht im Namen „Zölle und Einfuhrabgaben“ und findet doch die Kategorie; „Zoll“ trifft zuerst sie, dann die Gruppe „Anlagegut und Zoll“
    expect(suche("SKR04", "Einfuhrzoll")).toEqual(["zoelle"]);
    expect(suche("SKR04", "Zoll")[0]).toBe("zoelle");
    expect(suche("SKR03", "3850")).toEqual(["zoelle"]);
    expect(suche("SKR03", "karton")).toEqual(["verpackung"]);
    expect(kategorieSuchfelder("Verpackungsmaterial (6710)", "Waren und Fremdleistungen", "verpackung")).toEqual([
      "Verpackungsmaterial (6710)",
      "Waren und Fremdleistungen",
      "Karton",
    ]);
  });

  it("findet Entsorgung über Müll, Abfall und Container (#3301)", () => {
    expect(suche("SKR03", "Müll")).toEqual(["entsorgung"]);
    expect(suche("SKR04", "abfall")).toEqual(["entsorgung"]);
    expect(suche("SKR04", "Container")).toEqual(["entsorgung"]);
    expect(suche("SKR03", "4969")).toEqual(["entsorgung"]);
  });

  it("sucht in der Bezeichnung mit Nummer und in der Gruppe, ein Label ohne Nummer bleibt, wie es ist", () => {
    expect(kategorieSuchfelder("Erlöse", "Einnahmen")).toEqual(["Erlöse", "Einnahmen"]);
    expect(kategorieSuchfelder("Telefon (6805)", "Büro und IT")).toEqual(["Telefon (6805)", "Büro und IT"]);
  });
});
