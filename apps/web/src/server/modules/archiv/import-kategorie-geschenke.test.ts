import { describe, expect, it } from "vitest";
import type { AccountableVoucher } from "@haben/import";
import type { LegacyCategoryRow } from "../../db/schema.ts";
import { categoryFor } from "./accountable-mapping.ts";
import { categoryFor as lexofficeKategorie } from "./legacy-kategorie.ts";

const voucher = (account: string, text: string): AccountableVoucher => ({ account, text, category: null }) as unknown as AccountableVoucher;

describe("Kategorie aus dem Stapel von Accountable: Geschenke (#2474)", () => {
  // Accountable exportiert SKR03 oder SKR04 (docs/accountable.md); 6620 ist in SKR03 frei
  it.each(["4635", "6620"])("Konto %s sind nicht abziehbare Geschenke", (konto) => {
    expect(categoryFor(voucher(konto, "Präsentkorb"))).toBe("geschenkeNichtAbziehbar");
  });

  it.each([
    ["Geschenke über 50 €", "geschenkeNichtAbziehbar"],
    ["Geschenke nicht abzugsfähig", "geschenkeNichtAbziehbar"],
    ["Geschenke an Kunden", "geschenke"],
  ])("unbekanntes Konto, Text „%s“: %s", (text, kategorie) => {
    expect(categoryFor(voucher("9999", text))).toBe(kategorie);
  });

  // Kosten der Warenabgabe (#2918): SKR03 4710/4730, SKR04 6710/6740, auch ohne Kategorie aus dem Stapel
  it.each([
    ["4710", "verpackung"],
    ["4730", "ausgangsfrachten"],
    ["6710", "verpackung"],
    ["6740", "ausgangsfrachten"],
  ])("Konto %s ist die Kategorie %s", (konto, kategorie) => {
    expect(categoryFor(voucher(konto, "Versand"))).toBe(kategorie);
  });

  // Bezugsnebenkosten (#3374): SKR03 3800, SKR04 5800
  it.each(["3800", "5800"])("Konto %s ist die Kategorie bezugsnebenkosten", (konto) => {
    expect(categoryFor(voucher(konto, "Fracht"))).toBe("bezugsnebenkosten");
  });

  // Zölle und Einfuhrabgaben (#3601): SKR03 3850, SKR04 5840
  it.each(["3850", "5840"])("Konto %s ist die Kategorie zoelle", (konto) => {
    expect(categoryFor(voucher(konto, "Zoll"))).toBe("zoelle");
  });

  // Entsorgung (#3301): SKR03 4969, SKR04 6859
  it.each(["4969", "6859"])("Konto %s ist die Kategorie entsorgung", (konto) => {
    expect(categoryFor(voucher(konto, "Containerdienst"))).toBe("entsorgung");
  });
});

describe("Kategorie aus den Kategorien von Lexoffice: Geschenke (#2474)", () => {
  it.each([
    ["Geschenke über 50 €", "geschenkeNichtAbziehbar"],
    ["Geschenke nicht abzugsfähig", "geschenkeNichtAbziehbar"],
    ["Geschenke an Geschäftspartner", "geschenke"],
  ])("„%s“: %s", (name, kategorie) => {
    expect(lexofficeKategorie([{ name } as unknown as LegacyCategoryRow])).toBe(kategorie);
  });
});
