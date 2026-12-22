import type postgres from "postgres";
import { leeren } from "../../test-db.ts";

/*
 * Gemeinsame Schritte der Postgres-Tests zu § 13b mit Leistung nach dem Belegmonat (#2181): Firma, Beleg einer
 * EU-Leistung, Zahlung über einen echten Bankumsatz, Kennzahlen und Erläuterung je Monat und der Stand der Parkkonten.
 * Erfundener Fall: Cloud-Dienst aus dem EU-Ausland, 1.000,00 € netto zu 19 %. Die Module werden erst beim Aufruf
 * geladen, nach setupTestDb.
 */

export interface Firma13b {
  kontenrahmen?: "SKR03" | "SKR04";
  versteuerung?: "ist" | "soll";
  kleinunternehmer?: boolean;
}

export interface Beleg13b {
  datum: string;
  rc?: "eu" | "drittland";
  von?: string | null;
  bis?: string | null;
  netto?: number;
  payment?: "bank" | "kasse" | "privat";
  /** „Bezahlt am“ bei privat bezahlt (#3625) */
  paidAt?: string;
  privatanteil?: number;
  vorsteuerAnteil?: number | null;
  /** Fremdwährung: Netto in der Währung des Belegs, umgerechnet mit dem Kurs */
  fremd?: { currency: string; exchangeRate: string };
  /** Häkchen „Teilleistungen je Monat“ (#2182) */
  teilleistungen?: boolean;
  /** Aufteilung auf mehrere Kategorien zu 19 % statt „software“; Netto ist dann die Summe */
  aufteilung?: { category: "software" | "edv" | "werbung"; net: number }[];
  /** Nur speichern, nicht buchen */
  entwurf?: boolean;
}

/** Software zu 19 %; ein Privatanteil ist eine Entnahme mit dem privaten Teil des Nettos (die Steuer rechnet Haben selbst) */
function softwareMitPrivatanteil(netto: number, prozent: number) {
  const privat = Math.round((netto * prozent) / 100);
  const software = { category: "software" as const, taxRate: 1900 as const, net: netto - privat };
  return privat === 0 ? [software] : [software, { category: "privatentnahme" as const, taxRate: 1900 as const, net: privat, parentId: 1 }];
}

export function faelle13b(sql: postgres.Sql, actor: string) {
  let lauf = 0;

  async function firma(optionen: Firma13b = {}) {
    await leeren(sql)`truncate document_cancellations, document_settlements, vat_returns, vat_return_submissions, year_closings,
      write_offs, allocations, cash_entries, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      document_amounts, document_splits, documents, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban,
        versteuerung, kontenrahmen, rechtsform, kleinunternehmer, payment_term_days, journal_ab)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${optionen.versteuerung ?? "soll"}, ${optionen.kontenrahmen ?? "SKR03"},
              'einzelunternehmen', ${optionen.kleinunternehmer ?? false}, 14, 2026)`;
  }

  /** Gebuchter Beleg; ohne Angabe EU-Leistung im Dezember 2026, über die Bank */
  async function beleg(input: Beleg13b): Promise<string> {
    const documents = await import("../belege/index.ts");
    lauf++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 97, lauf % 251, Math.floor(lauf / 251)]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `rc-vorher-${lauf}.jpg` });
    const netto = input.aufteilung ? input.aufteilung.reduce((summe, z) => summe + z.net, 0) : (input.netto ?? 100_000);
    await documents.updateDocument(actor, id, {
      supplierName: input.rc === "drittland" ? "Example Hosting Inc." : "Beispiel Cloud Ltd.",
      supplierUstId: "",
      invoiceNumber: `RCV-${lauf}`,
      documentDate: input.datum,
      dueDate: null,
      serviceFrom: input.von === undefined ? "2026-12-01" : input.von,
      serviceTo: input.bis === undefined ? "2026-12-31" : input.bis,
      positions: input.aufteilung?.map((z) => ({ ...z, taxRate: 1900 as const })) ?? softwareMitPrivatanteil(netto, input.privatanteil ?? 0),
      teilleistungen13b: input.teilleistungen ?? false,
      payment: input.payment ?? "bank",
      paidAt: input.paidAt ?? null,
      note: "",
      reverseCharge: input.rc ?? "eu",
      vorsteuerAnteil: input.vorsteuerAnteil ?? null,
      currency: input.fremd?.currency ?? "EUR",
      exchangeRate: input.fremd?.exchangeRate ?? null,
      // Die Steuer nach § 13b rechnet Haben beim Speichern selbst aus Netto und Satz
      amounts: [input.fremd ? { taxRate: 1900, net: 0, tax: 0, originalNet: netto, originalTax: 0 } : { taxRate: 1900, net: netto, tax: 0 }],
    });
    if (!input.entwurf) await documents.bookDocument(actor, id);
    return id;
  }

  /** Echter Bankumsatz (Cent, negativ = Ausgang); gibt die Umsatz-Id zurück */
  async function bankumsatz(betrag: number, datum: string): Promise<string> {
    const bank = await import("../bank/index.ts");
    const euro = (Math.abs(betrag) / 100).toFixed(2).replace(".", ",");
    const [jahr, monat, tag] = datum.split("-");
    const d = `${tag}.${monat}.${jahr!.slice(2)}`;
    const csv =
      `"Girokonto";"DE89 3704 0044 0532 0130 00"\n\n` +
      `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
      `"${d}";"${d}";"Gebucht";"Testfirma";"Beispiel Cloud Ltd.";"Rechnung ${++lauf}";"${betrag < 0 ? "Ausgang" : "Eingang"}";"IE29AIBK93115212345678";"${betrag < 0 ? "-" : ""}${euro}";"";"";""\n`;
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: `zahlung-${lauf}.csv` }, null);
    const [umsatz] = await sql`select id from bank_transactions order by created_at desc limit 1`;
    return umsatz!.id as string;
  }

  /** Bankumsatz und Zuordnung auf den Beleg; gibt die Zuordnung zurück */
  async function zahlung(documentId: string, betrag: number, datum: string): Promise<string> {
    const bank = await import("../bank/index.ts");
    const umsatz = await bankumsatz(betrag, datum);
    await bank.allocate(actor, { kind: "document", transactionId: umsatz, documentId, amount: betrag });
    const [zuordnung] = await sql`select id from allocations where transaction_id = ${umsatz} and reverses_id is null`;
    return zuordnung!.id as string;
  }

  /** Kennzahlen nach § 13b eines Monats aus der Voranmeldung */
  async function monat(year: number, month: number) {
    const figures = await import("../umsatzsteuer/index.ts");
    const f = await figures.computeVatFigures({ year, month });
    return { kz46: f.kz46, kz47: f.kz47, kz84: f.kz84, kz85: f.kz85, kz67: f.kz67 };
  }

  /** Die Erläuterung unter Kz 46/47 und 67: Tag, Bemessungsgrundlage, Steuer und abziehbarer Teil */
  async function erlaeuterung(year: number, month: number) {
    const figures = await import("../umsatzsteuer/index.ts");
    const f = await figures.computeVatFigures({ year, month });
    return f.reverseCharge.map((r) => ({ date: r.date, base: r.base, tax: r.tax, deductible: r.deductible }));
  }

  /**
   * Was auf den Parkkonten steht: Umsatzsteuer „in Folgeperiode fällig“ und Vorsteuer § 13b auf dem Zwischenkonto; ohne
   * Stichtag über alle Buchungen, auch die schon zum Ausführungstag geschriebene Freigabe
   */
  async function parkstand(stichtag = "9999-12-31") {
    const [row] = await sql`select
        coalesce(sum(case when l.account in ('1725', '3865') then l.credit - l.debit end), 0)::bigint as ust,
        coalesce(sum(case when l.account in ('1548', '1434') and l.tax_code = 'VSt13b' then l.debit - l.credit end), 0)::bigint as vorsteuer
      from journal_lines l join journal_entries e on e.id = l.entry_id
     where e.date <= ${stichtag}`;
    return { ust: Number(row!.ust), vorsteuer: Number(row!.vorsteuer) };
  }

  const buchungstag = async (id: string) =>
    (await sql`select date::text as date from journal_entries where source_type = 'document' and source_id = ${id} and reverses_id is null`)[0]?.date as string;

  return { firma, beleg, bankumsatz, zahlung, monat, erlaeuterung, parkstand, buchungstag };
}

/** Kennzahlen eines Monats ohne § 13b */
export const leer13b = { kz46: 0, kz47: 0, kz84: 0, kz85: 0, kz67: 0 };
