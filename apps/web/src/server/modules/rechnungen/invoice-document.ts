import {
  customerNumberProblem,
  describeExchangeRate,
  discountFromColumns,
  effectiveCustomerNumber,
  einvoiceAdressen,
  kontaktwege,
  legalInfo,
  UNITS,
  usesCustomerNumber,
  type InvoiceTotals,
} from "@haben/core";
import { land } from "../../../lib/land.ts";
import type { Buyer, DirectDebit, InvoiceDocument, InvoiceFormat, Seller } from "@haben/dokumente";
import { eq } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { loadBankverbindung, type Company, type Contact } from "../stammdaten/index.ts";
import type { Invoice, InvoiceLine } from "./invoices.ts";
import { paidPaymentOf } from "./lastschrift.ts";
import { documentReferences } from "./order-references.ts";
import { documentDeliveryAddress } from "./delivery-address.ts";

/* Beleg einer Rechnung für PDF und XML: Titel, Verkäufer, Käufer samt Kundennummer, Positionen und Rabatte */

/** Titel je Rechnung, auch für Buchungstext und E-Mail */
export function invoiceTitle(invoice: Pick<Invoice, "kind" | "variant">): string {
  if (invoice.kind === "rechnung" && invoice.variant) return { abschlag: "Abschlagsrechnung", schluss: "Schlussrechnung" }[invoice.variant];
  return { rechnung: "Rechnung", storno: "Stornorechnung", korrektur: "Rechnungskorrektur" }[invoice.kind];
}

/** Zahlungskonto des Belegs statt des Standards aus den Firmendaten (#1887), nur die Felder des Kontos */
type SellerBank = Pick<Company, "iban" | "bic" | "bank" | "kontoinhaber">;

/**
 * Absenderanschrift der Belege (#923): die abweichende Postanschrift, wenn eine Straße eingetragen ist, sonst die
 * Firmenanschrift. Der Adresszusatz gilt in beiden Fällen.
 */
function postanschrift(company: Company): Pick<Seller, "adresszusatz" | "strasse" | "plz" | "ort"> {
  const eigene = company.postanschriftStrasse !== "";
  return {
    ...(company.postanschriftAdresszusatz ? { adresszusatz: company.postanschriftAdresszusatz } : {}),
    strasse: eigene ? company.postanschriftStrasse : company.strasse,
    plz: eigene ? company.postanschriftPlz : company.plz,
    ort: eigene ? company.postanschriftOrt : company.ort,
  };
}

/**
 * Verkäufer aus den Firmendaten; mit `bank` das gewählte weitere Zahlungskonto statt des Standards (#1887).
 * Ausstellerland (BT-40): EN 16931 BR-09 und BR-CL-14, Pflichtfeld und Ländercode nach ISO 3166-1.
 * https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/v2026-08-31
 */
export function sellerFrom(company: Company, bank: SellerBank | null = null): Seller {
  const { iban, bic, kontoinhaber, bank: bankName } = bank ?? company;
  return {
    name: company.name,
    ...postanschrift(company),
    land: land.inland,
    email: company.email,
    ...(company.telefon ? { telefon: company.telefon } : {}),
    ...(company.steuernummer ? { steuernummer: company.steuernummer } : {}),
    ...(company.ustId ? { ustId: company.ustId } : {}),
    ...(company.weeeNummer ? { weeeNummer: company.weeeNummer } : {}),
    ...(iban ? { iban } : {}),
    ...(bic ? { bic } : {}),
    ...(bankName ? { bank: bankName } : {}),
    ...(kontoinhaber ? { kontoinhaber } : {}),
    ...sellerLegalInfo(company),
  };
}

/**
 * Verkäufer eines Entwurfs mit dessen Zahlungskonto (#1887). Eine Lastschrift zieht Haben immer auf das Konto aus den
 * Firmendaten ein (Gläubigerkonto der SEPA-Datei); dann steht auch auf dem Beleg der Standard.
 */
export async function draftSeller(q: Db | Tx, company: Company, draft: { bankverbindungId: string | null; paymentMethod?: string }): Promise<Seller> {
  const bank = draft.paymentMethod === "lastschrift" ? null : await loadBankverbindung(q, draft.bankverbindungId);
  return sellerFrom(company, bank);
}

/** GmbH und UG: Pflichtangaben für Geschäftsbriefe (§ 35a Abs. 1 GmbHG) aus den Firmendaten */
function sellerLegalInfo(company: Company): Pick<Seller, "legalInfo"> {
  const info = legalInfo(company);
  return info ? { legalInfo: info } : {};
}

/**
 * Absender eines festgeschriebenen Belegs in einem neuen Brief (Mahnung, Auftragsbestätigung, Lieferschein): Name,
 * Anschrift, Pflichtangaben und WEEE-Reg.-Nr. von heute. Ausstellerland, Bankverbindung und Steuernummer bleiben wie auf
 * dem Beleg.
 */
export function withCurrentSeller(seller: Seller, company: Company): Seller {
  // Der Zusatz vom Festschreiben gehört zur alten Anschrift und fällt mit ihr weg (#923)
  const { legalInfo: _snapshot, adresszusatz: _damals, weeeNummer: _weee, ...rest } = seller;
  // Die Bankverbindung der Rechnung lautet auf den damaligen Kontoinhaber: ohne eigenen Eintrag auf den damaligen Firmennamen
  const kontoinhaber = rest.iban ? { kontoinhaber: rest.kontoinhaber?.trim() || rest.name } : {};
  return {
    ...rest,
    name: company.name,
    ...postanschrift(company),
    ...kontoinhaber,
    ...sellerLegalInfo(company),
    ...(company.weeeNummer ? { weeeNummer: company.weeeNummer } : {}),
  };
}

/**
 * Käufer eines festgeschriebenen Belegs in einem neuen Brief: Name und Anschrift des Kontakts von heute, samt Adresszusatz
 * (#914), Ansprechpartner und Kundennummer bleiben wie auf dem Beleg. Fehlt der Kontakt, gilt der Käufer des Belegs.
 */
export async function withCurrentBuyer(q: Db | Tx, buyer: Buyer, contactId: string | null): Promise<Buyer> {
  const [contact] = contactId ? await q.select().from(schema.contacts).where(eq(schema.contacts.id, contactId)) : [];
  if (!contact) return buyer;
  const { name, adresszusatz, strasse, plz, ort, land, vatTerritory } = contact;
  // Der Zusatz vom Festschreiben gehört zur alten Anschrift und fällt mit ihr weg
  const { adresszusatz: _damals, vatTerritory: _gebietDamals, ...ohneZusatz } = buyer;
  return { ...ohneZusatz, name, ...(adresszusatz ? { adresszusatz } : {}), strasse, plz, ort, land, ...(vatTerritory ? { vatTerritory } : {}) };
}

/** Käufer eines Belegs aus dem Kontakt; mit Ansprechpartner (Stand der Person beim Festschreiben, #424) */
export function buyerFrom(contact: Contact, ansprechpartner?: Buyer["ansprechpartner"]): Buyer {
  const adressen = einvoiceAdressen(kontaktwege(contact));
  return {
    name: contact.name,
    ...(contact.adresszusatz ? { adresszusatz: contact.adresszusatz } : {}),
    strasse: contact.strasse,
    plz: contact.plz,
    ort: contact.ort,
    land: contact.land,
    ...(contact.vatTerritory ? { vatTerritory: contact.vatTerritory } : {}),
    // BT-49 (E-Rechnungs-Postfach oder erste Adresse) und BT-58 (Buchhaltung oder Allgemein); der Versand nimmt alle aus dem Kontakt
    ...(adressen.bt49 ? { email: adressen.bt49 } : {}),
    ...(adressen.bt58 ? { kontaktEmail: adressen.bt58 } : {}),
    ...(contact.ustId ? { ustId: contact.ustId } : {}),
    ...(contact.leitwegId ? { leitwegId: contact.leitwegId } : {}),
    ...(contact.kundennummer ? { kundennummer: contact.kundennummer } : {}),
    ...(contact.unsereLieferantennummer ? { unsereLieferantennummer: contact.unsereLieferantennummer } : {}),
    ...(ansprechpartner ? { ansprechpartner } : {}),
  };
}

export function documentFor(
  invoice: Invoice,
  lines: InvoiceLine[],
  totals: InvoiceTotals,
  euroTotals: InvoiceTotals,
  seller: Seller,
  buyer: Buyer,
  number: string,
  corrects: { number: string; issueDate: string } | null,
  deducted: NonNullable<InvoiceDocument["deducted"]> = [],
  directDebit?: DirectDebit,
  /** Codes eigener Einheiten (#748) aus loadUnitCodes; feste Einheiten brauchen keinen */
  unitCodes: Readonly<Record<string, string>> = {},
): InvoiceDocument {
  const paidPayment = paidPaymentOf(invoice);
  return {
    kind: invoice.kind,
    format: invoice.format as InvoiceFormat,
    number,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    paymentTermDays: invoice.paymentTermDays,
    ...(paidPayment ? { paidPayment } : {}),
    ...(invoice.kind === "rechnung" && invoice.skonto.length > 0 ? { skonto: invoice.skonto } : {}),
    ...(invoice.serviceFrom ? { serviceFrom: invoice.serviceFrom } : {}),
    ...(invoice.serviceTo ? { serviceTo: invoice.serviceTo } : {}),
    currency: invoice.currency,
    // Fremdwährung: die Umsatzsteuer zusätzlich in Euro (§ 14 Abs. 4 Nr. 8 UStG), mit Kurs und Herkunft
    ...(invoice.currency !== "EUR" && invoice.exchangeRate
      ? {
          euroTax: {
            tax: euroTotals.tax,
            taxes: euroTotals.taxes.map((t) => ({ rate: t.rate, tax: t.tax })),
            rate: describeExchangeRate(invoice.currency, invoice.exchangeRate, invoice.exchangeRateSource, invoice.exchangeRateDate),
          },
        }
      : {}),
    seller,
    buyer,
    ...(invoice.factoring ? { factoring: invoice.factoring } : {}),
    lines: lines.map((line) => ({
      position: line.position,
      description: line.description,
      ...(line.detail ? { detail: line.detail } : {}),
      ...(line.itemNumber ? { itemNumber: line.itemNumber } : {}),
      quantity: line.quantity,
      unit: line.unit,
      ...(!Object.hasOwn(UNITS, line.unit) && unitCodes[line.unit] ? { unitCode: unitCodes[line.unit] } : {}),
      unitPrice: line.unitPrice,
      taxRate: line.taxRate,
      net: line.net,
      ...lineDiscountOf(line),
      ...(line.deductionOf ? { deductionOf: line.deductionOf } : {}),
      ...(line.arbeitskosten ? { arbeitskosten: true } : {}),
      ...lineLayoutOf(line),
    })),
    totals,
    ...invoiceDiscountOf(invoice),
    ...(corrects ? { corrects } : {}),
    ...(invoice.intro ? { intro: invoice.intro } : {}),
    ...(invoice.note ? { note: invoice.note } : {}),
    ...(invoice.propertyRetention ? { propertyRetention: true } : {}),
    ...(invoice.groupedNumbering ? { groupedNumbering: true } : {}),
    ...documentReferences(invoice),
    ...documentDeliveryAddress(invoice),
    // Die Standardbehandlung fehlt im Dokument (fehlt = regulär, InvoiceDocument.taxTreatment)
    ...(invoice.taxTreatment !== "regulaer" ? { taxTreatment: invoice.taxTreatment } : {}),
    ...(invoice.taxDetails?.foreignPlace ? { foreignPlace: invoice.taxDetails.foreignPlace } : {}),
    ...(invoice.exemptionReason ? { exemptionReason: invoice.exemptionReason } : {}),
    ...(invoice.priceMode === "brutto" ? { priceMode: invoice.priceMode } : {}),
    language: invoice.language,
    ...(invoice.kind === "rechnung" && invoice.variant ? { variant: invoice.variant } : {}),
    ...(deducted.length > 0 ? { deducted } : {}),
    ...(directDebit ? { directDebit } : {}),
  };
}

/** Positionsrabatt einer gespeicherten Position, für PDF, XML und neue Entwürfe */
export function lineDiscountOf(line: { discountPercent: number | null; discountAmount: number | null }) {
  const discount = discountFromColumns(line.discountPercent, line.discountAmount);
  return discount ? { discount } : {};
}

/** Überschrift, Zwischensumme und ausgeblendeter Preis (#2084); ohne sie fehlen die Felder, PDF und XML bleiben wie bisher */
export function lineLayoutOf(line: { heading?: string; subtotalAfter?: boolean; hidePrice?: boolean }) {
  return {
    ...(line.heading?.trim() ? { heading: line.heading.trim() } : {}),
    ...(line.subtotalAfter ? { subtotalAfter: true } : {}),
    ...(line.hidePrice ? { hidePrice: true } : {}),
  };
}

/** Gesamtrabatt einer gespeicherten Rechnung oder eines Angebots */
export function invoiceDiscountOf(invoice: { discountPercent: number | null; discountAmount: number | null }) {
  const discount = discountFromColumns(invoice.discountPercent, invoice.discountAmount);
  return discount ? { discount } : {};
}

/**
 * Probleme beim Käufer vor dem Festschreiben: fehlt er, fehlt seine Kundennummer für {KUNDENNR} oder taugt sie nicht
 * als Teil der Nummer. Storno und Korrektur nehmen im gemeinsamen Kreis die Kundennummer des Originals, solange sie
 * taugt, sonst die heutige des Kontakts; im Kundenkreis immer die des Kontakts, sie gehört zum Kreis (#1426).
 */
export function buyerIssues(format: string, contact: Contact | null, corrects: { buyer: Buyer | null } | null = null, kundenkreis = false): string[] {
  const issues = contact ? [] : ["Kunde fehlt"];
  if (usesCustomerNumber(format) && (contact || corrects)) {
    const problem = customerNumberProblem(kundenkreis ? contact?.kundennummer : effectiveCustomerNumber(corrects?.buyer, contact));
    // ganze Sätze ohne Schlusspunkt in die Liste, „Noch nicht bereit: …“ setzt ihn selbst
    if (problem) issues.push(problem.replace(/\.$/, ""));
  }
  return issues;
}

/**
 * Käufer für das Festschreiben: bei Storno und Korrektur der festgeschriebene des Originals. {KUNDENNR} im gemeinsamen
 * Kreis nimmt die Kundennummer des Originals, solange sie taugt, sonst die heutige des Kontakts; im Kundenkreis gehört
 * die Nummer zum Kreis und trägt immer die heutige des Kontakts (#1426).
 */
export function numberedBuyer(original: Buyer | null, contact: Contact, ansprechpartner: Buyer["ansprechpartner"], format: string, kundenkreis = false): Buyer {
  const buyer = original ?? buyerFrom(contact, ansprechpartner);
  const kundennummer = usesCustomerNumber(format)
    ? kundenkreis
      ? (contact.kundennummer ?? undefined)
      : effectiveCustomerNumber(original, contact)
    : buyer.kundennummer;
  return kundennummer && kundennummer !== buyer.kundennummer ? { ...buyer, kundennummer } : buyer;
}
