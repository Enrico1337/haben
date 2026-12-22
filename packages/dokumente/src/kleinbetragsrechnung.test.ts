import { describe, expect, it } from "vitest";
import { recipientLines } from "./anschrift.ts";
import { KLEINBETRAG } from "./beispielrechnungen-kleinbetrag.ts";
import { sampleBuyer } from "./samples.ts";
import { buildEInvoice } from "./xml.ts";

// Kleinbetragsrechnung ohne vollständige Anschrift (#3639): Auf dem Beleg steht nur, was am Kontakt steht, ohne Leerzeilen
// und ohne Ersatztext; in der E-Rechnung fehlen die leeren Felder, der Ländercode (BT-55) bleibt
describe("Kleinbetragsrechnung ohne Anschrift auf dem Beleg", () => {
  it("lässt im Empfängerblock nur leere Zeilen weg", () => {
    expect(recipientLines({ ...sampleBuyer, strasse: "" }, "DE")).toEqual([sampleBuyer.name, "20457 Hamburg"]);
    expect(recipientLines({ ...sampleBuyer, strasse: "", plz: "", ort: "" }, "DE")).toEqual([sampleBuyer.name]);
    expect(recipientLines({ ...sampleBuyer, strasse: " ", plz: "", ort: "Hamburg" }, "DE")).toEqual([sampleBuyer.name, "Hamburg"]);
    expect(recipientLines({ ...sampleBuyer, strasse: "", plz: "", ort: "", land: "AT" }, "DE")).toEqual([sampleBuyer.name, "ÖSTERREICH"]);
  });

  it("schreibt im XML vom Käufer nur Name und Ländercode", async () => {
    const { xml } = await buildEInvoice(KLEINBETRAG["kleinbetrag-ohne-anschrift-zugferd"]!);
    const kaeufer = xml.match(/<ram:BuyerTradeParty>[\s\S]*?<\/ram:BuyerTradeParty>/)?.[0] ?? "";
    expect(kaeufer).toContain(`<ram:Name>${sampleBuyer.name}</ram:Name>`);
    expect(kaeufer).toMatch(/<ram:PostalTradeAddress>\s*<ram:CountryID>DE<\/ram:CountryID>\s*<\/ram:PostalTradeAddress>/);
  });
});
