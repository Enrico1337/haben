import { describe, expect, it } from "vitest";
import { kontaktKarte, personKarte, type KontaktFuerKarte } from "./vcard.ts";

const kontakt: KontaktFuerKarte = {
  id: "0b6f8f2e-5d6c-4c39-9a51-7f3b2f0a1c11",
  name: "Beispiel KG",
  kundennummer: "K-0042",
  adresszusatz: "",
  strasse: "Musterweg 5",
  plz: "10115",
  ort: "Berlin",
  land: "DE",
  kommunikation: [
    { art: "telefon", zweck: "arbeit", wert: "030 23125 100" },
    { art: "telefon", zweck: "mobil", wert: "0151 23125 199" },
    { art: "telefon", zweck: "fax", wert: "030 23125 109" },
    { art: "email", zweck: "allgemein", wert: "info@beispiel.example" },
    { art: "email", zweck: "buchhaltung", wert: "info@beispiel.example" },
    { art: "webseite", zweck: "allgemein", wert: "https://beispiel.example" },
  ],
};

const zeilen = (karte: string) => karte.split("\r\n");

describe("vCard 3.0 der Kontakte", () => {
  it("zeigt den Kontakt als Firma mit Nummern nach Zweck, Anschrift und Kundennummer", () => {
    const karte = kontaktKarte(kontakt);
    expect(karte.endsWith("END:VCARD\r\n")).toBe(true);
    expect(zeilen(karte)).toEqual([
      "BEGIN:VCARD",
      "VERSION:3.0",
      `UID:${kontakt.id}`,
      "FN:Beispiel KG",
      "N:;;;;",
      "ORG:Beispiel KG",
      "X-ABShowAs:COMPANY",
      "TEL;TYPE=WORK,VOICE:030 23125 100",
      "TEL;TYPE=CELL,VOICE:0151 23125 199",
      "TEL;TYPE=WORK,FAX:030 23125 109",
      "EMAIL;TYPE=INTERNET,WORK:info@beispiel.example",
      "URL:https://beispiel.example",
      "ADR;TYPE=WORK:;;Musterweg 5;Berlin;;10115;Deutschland",
      "NOTE:Kundennummer K-0042",
      "END:VCARD",
      "",
    ]);
  });

  it("lässt Anschrift und Kundennummer weg, wenn sie fehlen, und maskiert Sonderzeichen im Namen", () => {
    const karte = kontaktKarte({ ...kontakt, name: "Muster, Schulz; Partner", kundennummer: null, strasse: "", plz: "", ort: "", kommunikation: [] });
    expect(karte).toContain("FN:Muster\\, Schulz\\; Partner\r\n");
    expect(karte).not.toContain("ADR");
    expect(karte).not.toContain("NOTE");
    expect(karte).not.toContain("TEL");
  });

  it("nennt ein Land außerhalb Deutschlands beim Namen", () => {
    expect(kontaktKarte({ ...kontakt, land: "AT" })).toContain(";Österreich\r\n");
  });

  it("macht aus einem Ansprechpartner eine eigene Karte mit Firma und Funktion", () => {
    const karte = personKarte({
      id: "5a1d3f8e-2b4c-4d6e-8f0a-1b2c3d4e5f60",
      name: "Erika Muster",
      email: "erika@beispiel.example",
      telefon: "030 23125 123",
      funktion: "Einkauf",
      firma: "Beispiel KG",
    });
    expect(zeilen(karte)).toEqual([
      "BEGIN:VCARD",
      "VERSION:3.0",
      "UID:5a1d3f8e-2b4c-4d6e-8f0a-1b2c3d4e5f60",
      "FN:Erika Muster",
      "N:Muster;Erika;;;",
      "ORG:Beispiel KG",
      "TITLE:Einkauf",
      "TEL;TYPE=WORK,VOICE:030 23125 123",
      "EMAIL;TYPE=INTERNET,WORK:erika@beispiel.example",
      "END:VCARD",
      "",
    ]);
  });

  it("teilt den Namen eines Ansprechpartners in Nach- und Vorname, damit das Handy nach dem Nachnamen sortiert", () => {
    const person = { id: "x", email: "", telefon: "", funktion: "", firma: "Beispiel KG" };
    const nameZeilen = (name: string) => zeilen(personKarte({ ...person, name })).filter((zeile) => /^(FN|N):/.test(zeile));
    expect(nameZeilen("Max von Muster")).toEqual(["FN:Max von Muster", "N:Muster;Max von;;;"]);
    expect(nameZeilen("  Erika   Muster ")).toEqual(["FN:Erika   Muster", "N:Muster;Erika;;;"]);
    expect(nameZeilen("Muster, Erika")).toEqual(["FN:Muster\\, Erika", "N:Muster;Erika;;;"]);
    expect(nameZeilen("Erika")).toEqual(["FN:Erika", "N:Erika;;;;"]);
    expect(nameZeilen("Anna Muster; Erika Muster")).toEqual(["FN:Anna Muster\\; Erika Muster", "N:Muster;Anna Muster\\; Erika;;;"]);
  });

  it("lässt Steuerzeichen weg, die XML und vCard nicht erlauben", () => {
    const karte = kontaktKarte({ ...kontakt, name: "Beispiel\u000BKG\u0007", strasse: "Muster\u001Fweg 5\uFFFE" });
    expect(karte).toContain("FN:BeispielKG\r\n");
    expect(karte).toContain(";Musterweg 5;");
    for (const zeichen of ["\u000B", "\u0007", "\u001F", "\uFFFE"]) expect(karte).not.toContain(zeichen);
  });

  it("bringt eine Telefonnummer mit Zeilenumbruch auf eine Zeile", () => {
    expect(personKarte({ id: "x", name: "A", email: "", telefon: "030 1\n234", funktion: "", firma: "B" })).toContain("TEL;TYPE=WORK,VOICE:030 1 234\r\n");
  });
});
