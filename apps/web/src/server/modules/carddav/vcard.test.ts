import { describe, expect, it } from "vitest";
import { faltZeile, textWert } from "../../textzeilen.ts";
import { DavXmlFehler, leseXml, multistatus } from "./dav-xml.ts";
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
      "N:Erika Muster;;;;",
      "ORG:Beispiel KG",
      "TITLE:Einkauf",
      "TEL;TYPE=WORK,VOICE:030 23125 123",
      "EMAIL;TYPE=INTERNET,WORK:erika@beispiel.example",
      "END:VCARD",
      "",
    ]);
  });

  it("bringt eine Telefonnummer mit Zeilenumbruch auf eine Zeile", () => {
    expect(personKarte({ id: "x", name: "A", email: "", telefon: "030 1\n234", funktion: "", firma: "B" })).toContain("TEL;TYPE=WORK,VOICE:030 1 234\r\n");
  });
});

describe("Textwerte und Zeilen (iCalendar und vCard)", () => {
  it("maskiert Backslash, Semikolon, Komma und Zeilenumbruch", () => {
    expect(textWert("a\\b;c,d\r\ne\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf");
  });

  it("faltet nach 75 Oktetten und teilt kein Zeichen", () => {
    const zeile = `NOTE:${"ä".repeat(60)}`;
    const teile = faltZeile(zeile).split("\r\n ");
    expect(teile.length).toBeGreaterThan(1);
    expect(Buffer.byteLength(teile[0]!, "utf8")).toBeLessThanOrEqual(75);
    for (const teil of teile.slice(1)) expect(Buffer.byteLength(teil, "utf8")).toBeLessThanOrEqual(74);
    expect(teile.join("")).toBe(zeile);
  });

  it("lässt kurze Zeilen, wie sie sind", () => {
    expect(faltZeile("FN:Beispiel KG")).toBe("FN:Beispiel KG");
  });
});

describe("XML von WebDAV", () => {
  it("liest Elemente mit Präfix und Standard-Namensraum", () => {
    const wurzel = leseXml(`<?xml version="1.0" encoding="UTF-8"?>
      <A:propfind xmlns:A="DAV:" xmlns="urn:ietf:params:xml:ns:carddav"><!-- Kommentar --><A:prop><A:getetag/><address-data /></A:prop></A:propfind>`);
    expect(wurzel).toMatchObject({ ns: "DAV:", name: "propfind" });
    expect(wurzel?.children[0]?.children.map((e) => `${e.ns} ${e.name}`)).toEqual(["DAV: getetag", "urn:ietf:params:xml:ns:carddav address-data"]);
  });

  it("löst Entitäten und CDATA im Text auf", () => {
    const wurzel = leseXml('<d:href xmlns:d="DAV:">/a&amp;b&#x2F;<![CDATA[<c>]]></d:href>');
    expect(wurzel?.text).toBe("/a&b/<c>");
  });

  it("gibt null bei leerem Body", () => {
    expect(leseXml("  \n")).toBeNull();
  });

  it.each([
    ["eine DTD", '<!DOCTYPE x [<!ENTITY a "b">]><x/>'],
    ["ein falsches Ende", "<a><b></a></b>"],
    ["ein offenes Element", "<a><b/>"],
    ["einen unbekannten Präfix", "<x:a/>"],
    ["eine unbekannte Entität", "<a>&foo;</a>"],
    ["zwei Wurzeln", "<a/><b/>"],
  ])("lehnt %s ab", (_, body) => {
    expect(() => leseXml(body)).toThrow(DavXmlFehler);
  });

  it("schreibt Multistatus mit 200 und 404 je Eigenschaft und maskiert Werte", () => {
    const xml = multistatus(
      [
        {
          href: "/api/carddav/kontakte/a.vcf",
          gefunden: [{ name: "{DAV:}getetag", inhalt: "&quot;abc&quot;" }],
          fehlend: ["{http://example.com/ns}eigen", "{}leer"],
        },
        { href: "/api/carddav/kontakte/b&c.vcf", gefunden: [], fehlend: [], status: "404 Not Found" },
      ],
      "https://haben.app/ns/sync/x",
    );
    expect(xml).toContain('xmlns:x0="http://example.com/ns"');
    expect(xml).toContain("<D:propstat><D:prop><D:getetag>&quot;abc&quot;</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat>");
    expect(xml).toContain('<D:propstat><D:prop><x0:eigen/><leer xmlns=""/></D:prop><D:status>HTTP/1.1 404 Not Found</D:status></D:propstat>');
    expect(xml).toContain("<D:href>/api/carddav/kontakte/b&amp;c.vcf</D:href><D:status>HTTP/1.1 404 Not Found</D:status>");
    expect(xml).toContain("<D:sync-token>https://haben.app/ns/sync/x</D:sync-token>");
    expect(leseXml(xml)).toMatchObject({ ns: "DAV:", name: "multistatus" });
  });
});
