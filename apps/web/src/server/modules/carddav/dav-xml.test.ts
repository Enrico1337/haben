import { describe, expect, it } from "vitest";
import { DavXmlFehler, leseXml, multistatus } from "./dav-xml.ts";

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

  it("gibt auch Namensräumen wie „constructor“ ein eigenes Präfix, damit die Antwort gültiges XML bleibt", () => {
    const antwort = multistatus([{ href: "/", gefunden: [], fehlend: ["{constructor}a", "{toString}b"] }]);
    expect(antwort).toContain('xmlns:x0="constructor"');
    expect(() => leseXml(antwort)).not.toThrow();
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
    ["eine unbekannte Entität mit Unterstrich", "<a>&_foo;</a>"],
    ["einen leeren Namensraum am Präfix", '<p:a xmlns:p=""/>'],
    ["zwei Wurzeln", "<a/><b/>"],
  ])("lehnt %s ab", (_, body) => {
    expect(() => leseXml(body)).toThrow(DavXmlFehler);
  });

  it("löst Zeichenreferenzen auch mit führenden Nullen auf", () => {
    expect(leseXml("<a>&#x00000041;&#00000066;</a>")?.text).toBe("AB");
  });

  // Ein Token reicht für eine Anfrage; ein Leser mit quadratischer Laufzeit hielte damit den ganzen Server an
  it.each([
    ["lauter „<“", "<".repeat(200_000)],
    ["ein Tag ohne Ende", `<a${" ".repeat(200_000)}x`],
    ["ein Attribut ohne „=“", `<a ${"b".repeat(200_000)}>`],
    ["lauter offene Kommentare", "<!--".repeat(50_000)],
    ["lauter offene CDATA", "<a><![CDATA[".repeat(20_000)],
  ])("liest %s in linearer Zeit", (_, body) => {
    const start = performance.now();
    expect(() => leseXml(body)).toThrow(DavXmlFehler);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("kopiert bei vielen Namensräumen und vielen Kindern mit xmlns nicht quadratisch", () => {
    const wurzelNs = Array.from({ length: 5_000 }, (_, i) => `xmlns:n${i}="x"`).join(" ");
    const kinder = `<b xmlns:k="y"/>`.repeat(5_000);
    const start = performance.now();
    expect(leseXml(`<a ${wurzelNs}>${kinder}</a>`)?.children).toHaveLength(5_000);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("lehnt zu tief verschachtelte Elemente in linearer Zeit ab", () => {
    const tiefe = 25_000;
    const start = performance.now();
    expect(() => leseXml(`${"<a>".repeat(tiefe)}${"</a>".repeat(tiefe)}`)).toThrow(DavXmlFehler);
    expect(performance.now() - start).toBeLessThan(500);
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
