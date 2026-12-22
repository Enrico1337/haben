import { DEFAULT_OPTIONS } from "@haben/core";
import { execFileSync, spawnSync } from "node:child_process";
import { extractFacturXXml } from "@speicherstadt/einvoice/zugferd";
import { describe, expect, it } from "vitest";
import { toEInvoiceData } from "./daten.ts";
import { pdfData, renderInvoicePdf } from "./pdf.ts";
import { girocodeSvg } from "./qr.ts";
import { sampleDocument } from "./samples.ts";
import { validateForFormat } from "./validate.ts";
import { buildEInvoice } from "./xml.ts";

const factoring = {
  name: "Factor & Partner GmbH",
  iban: "DE02 1203 0000 0000 2020 51",
  accountHolder: "Factor Service GmbH",
  notice: "Die Forderung wurde abgetreten. Bitte zahlen Sie nur an den Zahlungsempfänger.",
};
const invoice = {
  ...sampleDocument(),
  factoring,
  note: "Vielen Dank.",
  paymentText: "Bitte zahlen Sie auf das Konto des Verkäufers.",
};

describe("Offenes Factoring", () => {
  it("ersetzt im Zahlungsteil und GiroCode das Verkäuferkonto, behält den Verkäufer aber als Absender", () => {
    const data = pdfData(invoice);
    expect(data.author).toBe(invoice.seller.name);
    expect(data.payment).toContain(factoring.name);
    expect(data.payment).toContain(factoring.accountHolder);
    expect(data.payment).toContain(factoring.iban);
    expect(data.note).toContain(factoring.notice);
    expect(data.payment).not.toContain(invoice.paymentText);
    expect(data.footer.flat().join(" ")).not.toContain("IBAN");
    expect(data.footer.flat().join(" ")).not.toContain(invoice.seller.bic);
    expect(data.qr).toBe(
      girocodeSvg({
        name: factoring.accountHolder,
        iban: factoring.iban,
        amount: invoice.totals.gross,
        text: `Rechnung ${invoice.number}`,
      }),
    );
  });

  it("führt den Zahlungsempfänger getrennt vom Kontoinhaber und kombiniert den Abtretungsvermerk mit dem Belegtext", () => {
    const data = toEInvoiceData(invoice);
    expect(data["cac:PayeeParty"]?.["cac:PartyName"]["cbc:Name"]).toBe(factoring.name);
    expect(data["cac:PaymentMeans"]?.[0]?.["cac:PayeeFinancialAccount"]).toEqual({
      "cbc:ID": factoring.iban.replaceAll(" ", ""),
      "cbc:Name": factoring.accountHolder,
    });
    expect(data["cbc:Note"]).toEqual([`${factoring.notice}\n${invoice.note}`]);
  });

  it("lässt die Firmenbankdaten auch bei Platzhaltern in einer eigenen Fußzeile weg", () => {
    const doc = { ...invoice, options: { ...DEFAULT_OPTIONS, footerColumns: ["{firma}\nIBAN {iban}\nBIC {bic}"] } };
    expect(pdfData(doc).footer.flat()).toEqual([invoice.seller.name]);
  });

  it.each(["xrechnung-ubl", "xrechnung-cii", "zugferd"] as const)("liefert Empfänger, Konto und Abtretungsvermerk in %s", async (format) => {
    const doc = { ...invoice, format };
    const { xml, pdf } = await buildEInvoice(doc);
    expect(xml).toContain("Factor &amp; Partner GmbH");
    expect(xml).toContain(factoring.accountHolder);
    expect(xml).toContain(factoring.notice);
    expect(xml).toContain(factoring.iban.replaceAll(" ", ""));
    expect(xml).not.toContain(invoice.seller.iban);
    expect(xml).not.toContain(invoice.seller.bic);
    // BT-46 gehört zur Käuferpartei, unabhängig von der Referenz BT-10 und dem Zahlungsempfänger BG-10.
    if (format === "xrechnung-ubl") {
      const buyer = xml.split("<cac:AccountingCustomerParty>")[1]?.split("</cac:AccountingCustomerParty>")[0];
      expect(buyer).toMatch(/<cac:PartyIdentification>\s*<cbc:ID>K-1007<\/cbc:ID>/);
    } else {
      const buyer = xml.split("<ram:BuyerTradeParty>")[1]?.split("</ram:BuyerTradeParty>")[0];
      expect(buyer).toMatch(/^\s*<ram:ID>K-1007<\/ram:ID>/);
    }
    if (format === "zugferd") expect(await extractFacturXXml(pdf)).toBe(xml);
  });

  it("verwendet ohne Kontoinhaber den Zahlungsempfänger und setzt keine Verkäufer-IBAN voraus", async () => {
    const doc = { ...invoice, factoring: { ...factoring, accountHolder: undefined }, seller: { ...invoice.seller, iban: undefined } };
    const { xml } = await buildEInvoice(doc);
    expect(xml).toContain("<ram:AccountName>Factor &amp; Partner GmbH</ram:AccountName>");
  });

  it.skipIf(spawnSync("pdftotext", ["-v"]).status !== 0)("druckt auch einen langen Abtretungsvermerk vollständig", () => {
    const notice = ["Abtretungsbeginn", ...Array.from({ length: 75 }, (_, n) => `Zahlungsanweisung ${n}`), "Abtretungsende"].join("\n");
    const pdf = renderInvoicePdf({ ...invoice, factoring: { ...factoring, notice } });
    const allText = execFileSync("pdftotext", ["-", "-"], { input: pdf, encoding: "utf8" });
    expect(allText).toContain("Abtretungsbeginn");
    expect(allText).toContain("Abtretungsende");
  });

  it("meldet den Rechnungssteller als abweichenden Zahlungsempfänger vor der Ausgabe (BR-17)", () => {
    const doc = { ...invoice, factoring: { ...factoring, name: ` ${invoice.seller.name} ` } };
    expect(validateForFormat(doc)).toContain("Der abweichende Zahlungsempfänger muss sich vom Rechnungssteller unterscheiden");
  });

  it("meldet gespeichertes Factoring bei einer vollständig verrechneten Schlussrechnung", () => {
    const doc = { ...invoice, variant: "schluss" as const, totals: { net: 0, tax: 0, gross: 0, taxes: [] } };
    expect(validateForFormat(doc)).toContain("Ein abweichender Zahlungsempfänger setzt einen positiven Zahlbetrag voraus");
  });

  it("ignoriert Factoring bei einer bereits bezahlten Rechnung", () => {
    const doc = { ...invoice, paidPayment: { paidOn: invoice.issueDate, paidVia: "bar" } };
    const data = toEInvoiceData(doc);
    expect(data["cac:PayeeParty"]).toBeUndefined();
    expect(data["cbc:Note"]).toEqual([invoice.note]);
    expect(pdfData(doc).qr).toBeNull();
    expect(pdfData(doc).note).toBe(invoice.note);
  });
});
