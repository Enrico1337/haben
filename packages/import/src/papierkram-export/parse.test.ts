import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { dunningAmountOf, mapAngebot, mapLieferschein, mapMahnung } from "./auftraege.ts";
import { mapPapierkramArticle, mapPapierkramArticles } from "./artikel.ts";
import { mapPapierkramBankTransactions } from "./bank.ts";
import {
  readAngeboteCsv,
  readBankverbindungenCsv,
  readBelegeCsv,
  readKontakteCsv,
  readKontoumsaetzeCsv,
  readLieferscheineCsv,
  readMahnungenCsv,
  readRechnungenCsv,
  readWarenCsv,
  readZahlungseingaengeCsv,
  readZeiteintraegeCsv,
} from "./csv.ts";
import { PapierkramExportError } from "./errors.ts";
import { matchDeliveryNotePdf, matchDunningPdf, matchExpensePdf, matchInvoicePdf, matchOfferPdf } from "./pdfs.ts";
import { papierkramCategoryKind } from "./kategorie.ts";
import { mergePapierkramContacts } from "./kontakte.ts";
import type { WarenCsvRow } from "./csv-extra.ts";
import { papierkramExportSummary, papierkramExportYear, readPapierkramExport } from "./source.ts";
import { mapPapierkramTimes, minutesOfHhMm } from "./zeiten.ts";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "../../test-fixtures/papierkram-export");
const fixture = (name: string) => readFileSync(join(fixtureDir, name));

const BELEG_KOPF =
  "Belegnummer;Gegenstand;Lieferant;Datum;Zahlungsfrist;Zahlung am;Status;Netto;USt.;Brutto;Privatanteil;Herkunftsort;Kategorien;Projekte;Projektkunden;Projektkunden-Nr;Zusatz;Notizen";
const OHNE_ZAHLUNGEN = strToU8("Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag\n");

function sampleZip(extra: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync({
    "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
    "CSVs/Rechnungen.csv": fixture("Rechnungen.csv"),
    "CSVs/Belege.csv": fixture("Belege.csv"),
    "CSVs/Zahlungseingaenge.csv": fixture("Zahlungseingaenge.csv"),
    "CSVs/Bankverbindungen.csv": fixture("Bankverbindungen.csv"),
    "CSVs/Kontoumsaetze.csv": fixture("Kontoumsaetze.csv"),
    "CSVs/Zeiteintraege.csv": fixture("Zeiteintraege.csv"),
    "CSVs/Waren_oder_Dienstleistungen.csv": fixture("Waren_oder_Dienstleistungen.csv"),
    "CSVs/Angebote.csv": fixture("Angebote.csv"),
    "CSVs/Lieferscheine.csv": fixture("Lieferscheine.csv"),
    "CSVs/Mahnungen.csv": fixture("Mahnungen.csv"),
    "Rechnungen/Rechnung_1001_Muster_Consulting_2026_01_05.pdf": strToU8("%PDF-1.4 invoice"),
    "Rechnungen/Rechnung_Entwurf_Beispiel_Bau_2026_01_02.pdf": strToU8("%PDF-1.4 draft"),
    "Belege/301_1.pdf": strToU8("%PDF-1.4 expense-1"),
    "Belege/302_1.pdf": strToU8("%PDF-1.4 expense-2"),
    "Belege/302_2.pdf": strToU8("%PDF-1.4 expense-anhang"),
    "Angebote/Angebot_A-1001_Muster_Consulting_2026-03-06.pdf": strToU8("%PDF-1.4 offer"),
    "Angebote/Angebot_A-1002_Beispiel_Bau_2026_03_10.pdf": strToU8("%PDF-1.4 offer-2"),
    "Lieferscheine/Lieferschein_LS-1001_Muster_Consulting_2026-03-10.pdf": strToU8("%PDF-1.4 delivery"),
    "Mahnungen/Mahnung_R-1002-M1_Beispiel_Bau_2026-07-17.pdf": strToU8("%PDF-1.4 dunning"),
    "SEPA-Lastschriftmandate/mandat.pdf": strToU8("%PDF-1.4 sepa"),
    ...extra,
  });
}

const WARE: WarenCsvRow = { name: "Beratung", number: "AN-1", detail: "", unit: "Stunde", net: "95,00", taxRate: "19", raw: {} };

describe("Papierkram-Export CSV", () => {
  it("liest Kontakte mit Land und Nummer", () => {
    const contacts = readKontakteCsv(fixture("Kontakte.csv"));
    expect(contacts[0]).toMatchObject({
      name: "Muster Consulting",
      art: "kunde",
      kundennummer: "10001",
      lieferantennummer: "",
      land: "DE",
      email: "info@muster-consulting.example",
    });
  });

  it("erkennt Entwürfe und Datumsformate in Rechnungen", () => {
    const rows = readRechnungenCsv(fixture("Rechnungen.csv"));
    expect(rows[0]).toMatchObject({ number: "Entwurf", draft: true, date: "2026-01-02", status: "Entwurf" });
    expect(rows[1]).toMatchObject({ number: "1001", draft: false, date: "2026-01-05", paidDate: "2026-01-07", gross: 4165 });
  });

  it("liest negative Belegbeträge und englische Status", () => {
    const rows = readBelegeCsv(fixture("Belege.csv"));
    expect(rows[0]).toMatchObject({ number: "301", status: "paid", gross: -789, provenance: "eu", date: "2026-01-01", paidDate: "2026-01-02" });
    expect(rows[1]).toMatchObject({ number: "302", privateShare: "80", gross: -4994 });
  });

  it("liest Bankverbindungen und Kontoumsätze mit Konto-Lookup", () => {
    const accounts = readBankverbindungenCsv(fixture("Bankverbindungen.csv"));
    expect(accounts).toHaveLength(2);
    expect(accounts[0]).toMatchObject({ id: "11", name: "Musterbank Geschäft", iban: "DE89370400440532013000" });
    const { rows, skippedWithoutDate } = readKontoumsaetzeCsv(fixture("Kontoumsaetze.csv"));
    expect(skippedWithoutDate).toBe(0);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ accountId: "14", amount: -1407, date: "2023-09-08", instref: "PK-REF-1" });
    const mapped = mapPapierkramBankTransactions(rows, accounts);
    expect(mapped).toHaveLength(3);
    expect(mapped.find((t) => t.externalId === "PK-REF-1")).toMatchObject({
      accountId: "14",
      accountName: "Kartenzahlung Kasse",
      accountKind: "offline",
      amount: -1407,
    });
    expect(mapped.find((t) => t.accountId === "11" && t.amount === 12_000)?.accountIban).toBe("DE89370400440532013000");
  });

  it("legt gleiche Kontoumsätze einzeln an und nummeriert die Kennung stabil (#3026)", () => {
    const csv = strToU8(
      [
        "Status;Zahlungswert;Zahlungswährung;Bankverbindung-ID;Buchungsdatum;Instref;Verwendungszweck",
        "cleared;10,00;EUR;2;01.03.2026;;Büro",
        "cleared;10,00;EUR;2;01.03.2026;;Büro",
        "cleared;10,00;EUR;2;01.03.2026;;Büro",
        "cleared;5,00;EUR;2;02.03.2026;;Büro",
      ].join("\n"),
    );
    const { rows } = readKontoumsaetzeCsv(csv);
    const mapped = mapPapierkramBankTransactions(rows, []);
    expect(mapped).toHaveLength(4);
    const ids = mapped.map((t) => t.externalId);
    expect(new Set(ids).size).toBe(4);
    expect(ids[1]).toBe(`${ids[0]}-2`);
    expect(ids[2]).toBe(`${ids[0]}-3`);
    expect(mapPapierkramBankTransactions(rows, []).map((t) => t.externalId)).toEqual(ids);
  });

  it("ordnet Bankverbindungen ohne ID-Spalte den Kennungen der Umsätze zu, nur mit Namen (#3026)", () => {
    const accounts = readBankverbindungenCsv(strToU8(["Name;IBAN", "Geschäft;DE89370400440532013000", "Kasse;", "Rücklage;"].join("\n")));
    const csv = strToU8(
      [
        "Status;Zahlungswert;Zahlungswährung;Bankverbindung-ID;Buchungsdatum;Instref;Verwendungszweck",
        "cleared;10,00;EUR;7;01.03.2026;A;Büro",
        "cleared;5,00;EUR;1;02.03.2026;B;Büro",
        "cleared;3,00;EUR;4;03.03.2026;C;Büro",
      ].join("\n"),
    );
    const { rows } = readKontoumsaetzeCsv(csv);
    const mapped = mapPapierkramBankTransactions(rows, accounts);
    expect(mapped.find((t) => t.accountId === "1")).toMatchObject({ accountName: "Geschäft", accountIban: null });
    expect(mapped.find((t) => t.accountId === "4")).toMatchObject({ accountName: "Kasse" });
    expect(mapped.find((t) => t.accountId === "7")).toMatchObject({ accountName: "Rücklage" });

    const zuWenigeKonten = readBankverbindungenCsv(strToU8(["Name;IBAN", "Geschäft;DE89370400440532013000", "Kasse;"].join("\n")));
    const ohneZuordnung = mapPapierkramBankTransactions(rows, zuWenigeKonten);
    expect(ohneZuordnung.find((t) => t.accountId === "1")).toMatchObject({ accountName: "Konto 1", accountIban: null });
  });

  it("bestimmt das Geschäftsjahr aus den Belegdaten, auch bei Ordner CSV/ (#3026)", () => {
    const rechnungen = strToU8(
      [
        "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen",
        "R-0001;;Muster Consulting;Deutschland;;10001;15.11.2025;29.11.2025;Unbezahlt;Rechnung;840,34;159,66;1.000,00;0,00;0,00;;;;",
      ].join("\n"),
    );
    const preview = readPapierkramExport(
      zipSync({
        "CSV/Kontakte.csv": fixture("Kontakte.csv"),
        "CSV/Rechnungen.csv": rechnungen,
        "CSV/Belege.csv": strToU8(BELEG_KOPF),
        "CSV/Zahlungseingänge.csv": OHNE_ZAHLUNGEN,
      }),
    );
    expect(papierkramExportYear(preview)).toBe(2025);
  });

  it("nimmt bei mehreren Belegjahren das häufigste (#3026)", () => {
    const kopf =
      "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen";
    const zeile = (nummer: string, datum: string) =>
      `${nummer};;Muster Consulting;Deutschland;;10001;${datum};${datum};Unbezahlt;Rechnung;840,34;159,66;1.000,00;0,00;0,00;;;;`;
    const preview = readPapierkramExport(
      zipSync({
        "CSV/Kontakte.csv": fixture("Kontakte.csv"),
        "CSV/Rechnungen.csv": strToU8([kopf, zeile("R-1", "15.11.2024"), zeile("R-2", "15.11.2025"), zeile("R-3", "20.11.2025")].join("\n")),
        "CSV/Belege.csv": strToU8(BELEG_KOPF),
        "CSV/Zahlungseingänge.csv": OHNE_ZAHLUNGEN,
      }),
    );
    expect(papierkramExportYear(preview)).toBe(2025);
  });

  it("nimmt ohne Belege das Jahr der übrigen datierten Zeilen (#3026)", () => {
    const kopf =
      "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen";
    const preview = readPapierkramExport(
      zipSync({
        "CSV/Kontakte.csv": fixture("Kontakte.csv"),
        "CSV/Rechnungen.csv": strToU8(kopf),
        "CSV/Belege.csv": strToU8(BELEG_KOPF),
        "CSV/Zahlungseingänge.csv": strToU8("Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag\nZahlung;10001;R-1;;2024-03-20;10,00\n"),
      }),
    );
    expect(papierkramExportYear(preview)).toBe(2024);
  });

  it("nimmt ohne Buchungsdatum die Valuta und lässt Zeilen ohne beides aus (#3231)", () => {
    const csv = strToU8(
      [
        "Status;Zahlungswert;Zahlungswährung;Bankverbindung-ID;Buchungsdatum;Valuta",
        "partially_cleared;123,45;EUR;2;;",
        "cleared;10,00;EUR;2;;01.03.2026",
        "cleared;5,00;EUR;2;02.03.2026;",
      ].join("\n"),
    );
    const { rows, skippedWithoutDate } = readKontoumsaetzeCsv(csv);
    expect(skippedWithoutDate).toBe(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ accountId: "2", amount: 1000, date: "2026-03-01" });
    expect(rows[1]).toMatchObject({ accountId: "2", amount: 500, date: "2026-03-02" });
  });

  it("meldet die Zahl der Kontoumsätze ohne Datum im Testlauf (#3231)", () => {
    const umsaetze = strToU8(
      [
        "Status;Zahlungswert;Zahlungswährung;Bankverbindung-ID;Buchungsdatum;Valuta",
        "cleared;10,00;EUR;2;01.03.2026;",
        "cleared;5,00;EUR;2;02.03.2026;",
        "cleared;3,00;EUR;2;;",
      ].join("\n"),
    );
    const preview = readPapierkramExport(sampleZip({ "CSVs/Kontoumsaetze.csv": umsaetze }));
    expect(preview.bankTransactions).toHaveLength(2);
    expect(preview.warnings).toContain("1 Kontoumsatz/Kontoumsätze ohne Datum ausgelassen.");
  });

  it("liest Zahlungseingänge mit ISO-Datum und Belegbezug", () => {
    const rows = readZahlungseingaengeCsv(fixture("Zahlungseingaenge.csv"));
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ invoiceNumber: "1001", date: "2026-01-07", amount: 4165 }),
        expect.objectContaining({ invoiceNumber: "1002", date: "2026-04-29", amount: 296_310 }),
        expect.objectContaining({ expenseNumber: "304", date: "2026-02-11", amount: -20_728 }),
        expect.objectContaining({ expenseNumber: "304", date: "2026-03-12", amount: -20_728 }),
      ]),
    );
    expect(rows).toHaveLength(4);
  });

  it("liest Zeiteinträge und mappt Dauer sowie nicht abrechenbar", () => {
    expect(minutesOfHhMm("1:30")).toBe(90);
    expect(minutesOfHhMm("0:00")).toBe(0);
    const rows = readZeiteintraegeCsv(fixture("Zeiteintraege.csv"));
    expect(rows).toHaveLength(2);
    const { times: mapped, numbered } = mapPapierkramTimes(rows);
    expect(numbered).toBe(0);
    expect(mapped[0]).toMatchObject({
      ok: true,
      time: {
        customerId: "Muster Consulting",
        workedOn: "2026-01-05",
        minutes: 90,
        nonBillable: false,
        billableMinutes: null,
        project: "Website Relaunch",
        hourlyRateCents: 9500,
      },
    });
    expect(mapped[1]).toMatchObject({
      ok: true,
      time: { minutes: 60, nonBillable: true, billableMinutes: null },
    });
    expect(mapped[0]?.ok && mapped[0].time.timeId).toHaveLength(64);
    const again = mapPapierkramTimes(rows).times;
    expect(again[0]?.ok && again[0].time.timeId).toBe(mapped[0]?.ok && mapped[0].time.timeId);
  });

  it("nummeriert Zeiteinträge mit gleicher Kennung in einer Datei laufend durch (#3231)", () => {
    const [first] = readZeiteintraegeCsv(fixture("Zeiteintraege.csv"));
    const rows = [
      { ...first!, task: "Konzeption", service: "Beratung" },
      { ...first!, task: "Umsetzung", service: "Entwicklung" },
      { ...first!, task: "Abnahme", service: "Beratung" },
    ];
    const { times, numbered } = mapPapierkramTimes(rows);
    expect(numbered).toBe(2);
    expect(times.map((t) => (t.ok ? t.time.timeId : null))).toEqual([
      expect.stringMatching(/^[a-f0-9]{64}$/),
      expect.stringMatching(/^[a-f0-9]{64}-2$/),
      expect.stringMatching(/^[a-f0-9]{64}-3$/),
    ]);
    const base = times[0]!.ok ? times[0]!.time.timeId : "";
    expect(times[1]!.ok && times[1]!.time.timeId.startsWith(`${base}-`)).toBe(true);
  });

  it("liest Waren und mappt Einheit sowie Steuersatz", () => {
    const rows = readWarenCsv(fixture("Waren_oder_Dienstleistungen.csv"));
    const mapped = mapPapierkramArticles(rows);
    expect(mapped[0]).toEqual({
      ok: true,
      article: {
        number: "AN-00001",
        description: "Beratung",
        detail: "Stundensatz Beratung",
        unit: "Std.",
        unitPrice: 9500,
        taxRate: 1900,
        priceIncludesTax: false,
        note: "",
      },
    });
    expect(mapped[1]).toMatchObject({
      ok: true,
      article: { number: "AN-00002", unit: "Stk.", unitPrice: 22_000, taxRate: 0 },
    });
  });

  it.each([
    ["0.19", 1900],
    ["0,19", 1900],
    ["0.07", 700],
    ["0.0", 0],
    ["0", 0],
    ["19", 1900],
    ["19.0", 1900],
  ])("liest USt.-Satz „%s“ als %i Basispunkte (Papierkram exportiert teils den Anteil, #3025)", (taxRate, expected) => {
    const result = mapPapierkramArticle({ ...WARE, taxRate });
    expect(result).toMatchObject({ ok: true, article: { taxRate: expected } });
  });

  it("lehnt einen Anteil ohne Satz 0/7/19 mit Grund ab", () => {
    const result = mapPapierkramArticle({ ...WARE, taxRate: "0.16" });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toContain("0.16");
    expect(!result.ok && result.reason).toMatch(/19 %, 7 % und 0 %/);
  });

  it("nennt abgelehnte Artikel mit Bezeichnung und Grund in den Warnungen", () => {
    const csv =
      "Name;Artikelnummer;Beschreibung;Typ;Netto-Preis;Brutto-Preis;Einheitbezeichnung Einzel;Einheitbezeichnung Mehrfach;USt.-Satz\n" +
      "Beratung;AN-1;;Dienstleistung;95,00;;Stunde;Stunden;0.19\n" +
      "Sonderfall;AN-2;;Ware;10,00;;1;Stück;0.16\n";
    const preview = readPapierkramExport(sampleZip({ "CSVs/Waren_oder_Dienstleistungen.csv": strToU8(csv) }));
    expect(preview.articles.map((a) => a.ok)).toEqual([true, false]);
    expect(preview.warnings).toContain("Artikel „AN-2 · Sonderfall“ nicht übernehmbar: Steuersatz: „0.16“; möglich sind 19 %, 7 % und 0 %");
    expect(preview.warnings.some((w) => w.includes("AN-1"))).toBe(false);
  });

  it("liest Angebote, Lieferscheine und Mahnungen inkl. Punkt-Betrag und gemischter Daten", () => {
    const angebote = readAngeboteCsv(fixture("Angebote.csv"));
    expect(mapAngebot(angebote[0]!, [])).toMatchObject({
      kind: "AN",
      number: "A-1001",
      externalId: "papierkram-export/offer/A-1001",
      status: "Angenommen",
      net: 10_000,
      tax: 1900,
      gross: 11_900,
    });
    const lieferscheine = readLieferscheineCsv(fixture("Lieferscheine.csv"));
    expect(mapLieferschein(lieferscheine[0]!, [])).toMatchObject({
      kind: "LI",
      number: "LS-1001",
      date: "2026-03-10",
      net: null,
      gross: null,
    });
    expect(dunningAmountOf("258.4")).toBe(25_840);
    const mahnungen = readMahnungenCsv(fixture("Mahnungen.csv"));
    expect(mapMahnung(mahnungen[0]!, [])).toMatchObject({
      number: "R-1002-M1",
      externalId: "papierkram-export/dunning/R-1002-M1",
      level: 1,
      date: "2026-07-17",
      dueDate: "2026-08-16",
      sentDate: "2026-07-17",
      invoiceExternalId: "papierkram-export/invoice/1002",
      total: 25_840,
    });
  });
});

describe("Papierkram-Export PDF-Namen", () => {
  it("ordnet Beleg- und Rechnungs-PDFs zu", () => {
    expect(matchExpensePdf("301_1.pdf")).toEqual({ number: "301", index: 1 });
    expect(matchExpensePdf("302_2.pdf")).toEqual({ number: "302", index: 2 });
    expect(matchInvoicePdf("Rechnung_1001_Muster_Consulting_2026_01_05.pdf")).toEqual({ number: "1001" });
    expect(matchInvoicePdf("Rechnung_Entwurf_Beispiel_Bau_2026_01_02.pdf")).toBeNull();
  });

  it("nimmt Rechnungsnummern mit Bindestrich und Datum mit - oder _", () => {
    expect(matchInvoicePdf("Rechnung_R-01861_Max_Mustermann_2026-03-10.pdf")).toEqual({ number: "R-01861" });
    expect(matchInvoicePdf("Rechnung_R-01863-2_Muster_GmbH_Service_und_Entwicklung_2026-06-02.pdf")).toEqual({
      number: "R-01863-2",
    });
    expect(matchInvoicePdf("Rechnung_R-01863-S_Muster_GmbH_Service_und_Entwicklung_2026-06-02.pdf")).toEqual({
      number: "R-01863-S",
    });
    expect(matchInvoicePdf("Rechnung_R-01862_Beispiel_Werkzeug_GmbH_2026_03_16.pdf")).toEqual({ number: "R-01862" });
  });

  it("ordnet Angebots-, Lieferschein- und Mahnungs-PDFs zu", () => {
    expect(matchOfferPdf("Angebot_A-01861-2_Beispiel_Shop_2026-03-06.pdf")).toEqual({ number: "A-01861-2" });
    expect(matchDeliveryNotePdf("Lieferschein_LS-01861_Max_Mustermann_2026-03-10.pdf")).toEqual({ number: "LS-01861" });
    expect(matchDunningPdf("Mahnung_R-01865-M1_Beispiel_Werkzeug_Inc._2026-07-17.pdf")).toEqual({ number: "R-01865-M1" });
  });
});

describe("Papierkram-Export ZIP", () => {
  it("liest den Jahres-Export und überspringt Entwürfe sowie SEPA", () => {
    const preview = readPapierkramExport(sampleZip());
    const summary = papierkramExportSummary(preview);
    expect(summary).toMatchObject({
      contacts: 4,
      invoices: 3,
      expenses: 4,
      bankTransactions: 3,
      bankAccounts: 2,
      times: 2,
      articles: 2,
      offers: 2,
      deliveryNotes: 1,
      dunnings: 1,
      draftsSkipped: 1,
      withFile: 7,
      withoutFile: 4,
      invoiceGross: 304_640,
      expenseGross: 69_766,
      paymentsGross: 259_019,
    });
    expect(preview.warnings.some((w) => /Zeiteinträge: Im CSV/.test(w))).toBe(true);
    const invoice = preview.vouchers.find((v) => v.voucher.number === "1001")!;
    expect(invoice.voucher).toMatchObject({ number: "1001", direction: "einnahme", gross: 4165 });
    expect(invoice.payment).toMatchObject({ status: "balanced", openAmount: 0, items: [{ amount: 4165, date: "2026-01-07" }] });
    expect(invoice.files.map((f) => f.filename)).toEqual(["Rechnung_1001_Muster_Consulting_2026_01_05.pdf"]);
    const expense = preview.vouchers.find((v) => v.voucher.number === "302")!;
    expect(expense.voucher.gross).toBe(4994);
    expect(expense.voucher.direction).toBe("ausgabe");
    expect(expense.files).toHaveLength(2);
    expect(expense.raw).toMatchObject({ privatanteil: "80" });
    const partial = preview.vouchers.find((v) => v.voucher.number === "304")!;
    expect(partial.payment).toMatchObject({ status: "partlyPaid", items: [{ amount: -20_728 }, { amount: -20_728 }] });
    expect(preview.orders.find((o) => o.number === "A-1001")?.files).toHaveLength(1);
    expect(preview.dunnings[0]).toMatchObject({ number: "R-1002-M1", total: 25_840 });
    expect(preview.warnings.some((w) => /SEPA|mandat/i.test(w))).toBe(false);
    expect(preview.warnings.some((w) => /Angebot_/i.test(w))).toBe(false);
  });

  it("meldet nummerierte Zeiteinträge mit gleicher Kennung im Testlauf (#3231)", () => {
    const original = readFileSync(join(fixtureDir, "Zeiteintraege.csv"), "utf8").trimEnd().split(/\r?\n/);
    const [head, first] = original;
    const doppelt = first!.split(";");
    doppelt[9] = "Umsetzung";
    doppelt[10] = "Entwicklung";
    const zeiten = strToU8(`${head}\n${first}\n${doppelt.join(";")}\n`);
    const preview = readPapierkramExport(sampleZip({ "CSVs/Zeiteintraege.csv": zeiten }));
    const ok = preview.times.flatMap((t) => (t.ok ? [t.time.timeId] : []));
    expect(ok).toHaveLength(2);
    expect(new Set(ok).size).toBe(2);
    expect(preview.warnings).toContain("1 Zeiteintrag mit gleicher Kennung bekommt eine laufende Nummer.");
  });

  it("warnt bei fehlendem PDF und lehnt ZIP ohne CSVs ab", () => {
    const withoutPdf = readPapierkramExport(
      zipSync({
        "Kontakte.csv": fixture("Kontakte.csv"),
        "Rechnungen.csv": fixture("Rechnungen.csv"),
        "Belege.csv": fixture("Belege.csv"),
        "Zahlungseingaenge.csv": fixture("Zahlungseingaenge.csv"),
      }),
    );
    expect(withoutPdf.withoutFile).toBe(7);
    expect(withoutPdf.warnings.some((w) => /ohne zugeordnetes PDF/.test(w))).toBe(true);
    expect(() => readPapierkramExport(zipSync({ "andere.csv": strToU8("a;b") }))).toThrow(PapierkramExportError);
  });

  it("lehnt getarnte Nicht-PDFs ab und bereinigt Backslash-Pfade im ZIP", () => {
    const preview = readPapierkramExport(
      zipSync({
        "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
        "CSVs/Rechnungen.csv": fixture("Rechnungen.csv"),
        "CSVs/Belege.csv": fixture("Belege.csv"),
        "CSVs/Zahlungseingaenge.csv": fixture("Zahlungseingaenge.csv"),
        "Rechnungen/Rechnung_1001_Muster_Consulting_2026_01_05.pdf": strToU8("<html><script>alert(1)</script></html>"),
        "..\\..\\Belege\\301_1.pdf": strToU8("%PDF-1.4 ok"),
      }),
    );
    const inv = preview.vouchers.find((v) => v.voucher.number === "1001")!;
    expect(inv.files).toEqual([]);
    expect(preview.warnings.some((w) => /kein gültiges PDF/i.test(w))).toBe(true);
    const exp = preview.vouchers.find((v) => v.voucher.number === "301")!;
    expect(exp.files.map((f) => f.filename)).toEqual(["301_1.pdf"]);
  });

  it("unterscheidet bezahlt, teilbezahlt und unbezahlt bei Rechnungen ohne Zahlungszeilen", () => {
    const rechnungen = strToU8(
      [
        "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen",
        "2001;;Muster Consulting;Deutschland;;10001;05.01.2026;19.01.2026;Teilbezahlt;Rechnung;100,00;19,00;119,00;0,00;50,00;;;;",
        "2002;;Muster Consulting;Deutschland;;10001;05.01.2026;19.01.2026;Unbezahlt;Rechnung;100,00;19,00;119,00;0,00;0,00;;;;",
        "2003;;Muster Consulting;Deutschland;;10001;05.01.2026;19.01.2026;Nicht bezahlt;Rechnung;100,00;19,00;119,00;0,00;0,00;;;;",
      ].join("\n"),
    );
    const preview = readPapierkramExport(
      zipSync({
        "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
        "CSVs/Rechnungen.csv": rechnungen,
        "CSVs/Belege.csv": fixture("Belege.csv"),
        "CSVs/Zahlungseingaenge.csv": OHNE_ZAHLUNGEN,
      }),
    );
    const teil = preview.vouchers.find((v) => v.voucher.number === "2001")!;
    expect(teil.voucher.status).not.toBe("paid");
    expect(teil.payment).toMatchObject({ status: "partlyPaid", openAmount: 6900 });
    const unbezahlt = preview.vouchers.find((v) => v.voucher.number === "2002")!;
    expect(unbezahlt.voucher.status).not.toBe("paid");
    expect(unbezahlt.payment).toMatchObject({ status: "open", openAmount: 11_900 });
    const nichtBezahlt = preview.vouchers.find((v) => v.voucher.number === "2003")!;
    expect(nichtBezahlt.voucher.status).not.toBe("paid");
    expect(nichtBezahlt.payment).toMatchObject({ status: "open", openAmount: 11_900 });
  });

  it("übernimmt negative Kategoriebeträge bei Eingangs-Gutschriften", () => {
    const belege = strToU8(
      [BELEG_KOPF, "399;Gutschrift;Elektromarkt;10.02.2026;24.02.2026;;unpaid;100,00;19,00;119,00;0;domestic;Software/EDV;;;;;"].join("\n"),
    );
    const preview = readPapierkramExport(
      zipSync({
        "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
        "CSVs/Rechnungen.csv": fixture("Rechnungen.csv"),
        "CSVs/Belege.csv": belege,
        "CSVs/Zahlungseingaenge.csv": OHNE_ZAHLUNGEN,
      }),
    );
    const gutschrift = preview.vouchers.find((v) => v.voucher.number === "399")!;
    expect(gutschrift.voucher.type).toBe("purchasecreditnote");
    expect(gutschrift.voucher.net).toBe(-10_000);
    expect(gutschrift.voucher.tax).toBe(-1900);
    expect(gutschrift.voucher.categories).toEqual([{ categoryId: "Software/EDV", net: -10_000, tax: -1900, rate: 1900 }]);
  });

  it("rastet den Steuersatz aus Netto und USt. auf 19, 7, 16 und 5 % ein, wenn genau einer passt (#3021)", () => {
    const beleg = (nr: string, datum: string, netto: string, ust: string, brutto: string) =>
      `${nr};Einkauf;Elektromarkt;${datum};${datum};;unpaid;${netto};${ust};${brutto};0;domestic;Software/EDV;;;;;`;
    const belege = strToU8(
      [
        BELEG_KOPF,
        // 1,12 ÷ 5,88 = 19,05 %
        beleg("401", "10.02.2026", "-5,88", "-1,12", "-7,00"),
        // 0,98 ÷ 14,02 = 6,99 %
        beleg("402", "10.02.2026", "-14,02", "-0,98", "-15,00"),
        // 0,69 ÷ 4,31 = 16,01 %, zweites Halbjahr 2020
        beleg("403", "10.08.2020", "-4,31", "-0,69", "-5,00"),
        // 0,48 ÷ 9,52 = 5,04 %, zweites Halbjahr 2020
        beleg("404", "10.08.2020", "-9,52", "-0,48", "-10,00"),
        // 0,05 auf 0,30 passt auf einen Cent zu 16 und zu 19 %: mehrdeutig, der errechnete Satz bleibt
        beleg("405", "10.02.2026", "-0,30", "-0,05", "-0,35"),
        // 0,04 auf 0,25 sind genau 16 % und passen auch zu 19 %: bleibt 16 %
        beleg("411", "10.08.2020", "-0,25", "-0,04", "-0,29"),
        // 0,04 auf 0,60 passt zu 7 und zu 5 %: mehrdeutig
        beleg("412", "10.02.2026", "-0,60", "-0,04", "-0,64"),
        // ohne USt. 0 %, auch wenn 7 % von 0,05 auf einen Cent zu 0,00 passten
        beleg("413", "10.02.2026", "-0,05", "0,00", "-0,05"),
        // Gutschrift eines Lieferanten: positive Beträge im CSV
        beleg("406", "10.02.2026", "5,88", "1,12", "7,00"),
        // 100,00 zu 19 % und 100,00 zu 7 % in einem Beleg: kein Satz passt, der errechnete bleibt
        beleg("407", "10.02.2026", "-200,00", "-26,00", "-226,00"),
        // 0,25 auf 0,50 passt zu keinem Satz: auch ein Kleinstbetrag bleibt dann beim errechneten
        beleg("408", "10.02.2026", "-0,50", "-0,25", "-0,75"),
        // Grenze ein Cent: 19,01 auf 100,00 ist noch 19 %, 19,02 nicht mehr
        beleg("409", "10.02.2026", "-100,00", "-19,01", "-119,01"),
        beleg("410", "10.02.2026", "-100,00", "-19,02", "-119,02"),
      ].join("\n"),
    );
    const rechnungen = strToU8(
      [
        "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen",
        "2101;;Muster Consulting;Deutschland;;10001;05.01.2026;19.01.2026;Unbezahlt;Rechnung;5,88;1,12;7,00;0,00;0,00;;;;",
        "2102;;Muster Consulting;Deutschland;;10001;05.01.2026;19.01.2026;Unbezahlt;Rechnung;-5,88;-1,12;-7,00;0,00;0,00;;;;",
        // Netto und USt. mit verschiedenen Vorzeichen: kein Satz, 0 %
        "2103;;Muster Consulting;Deutschland;;10001;05.01.2026;19.01.2026;Unbezahlt;Rechnung;5,88;-1,12;4,76;0,00;0,00;;;;",
      ].join("\n"),
    );
    const preview = readPapierkramExport(
      zipSync({
        "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
        "CSVs/Rechnungen.csv": rechnungen,
        "CSVs/Belege.csv": belege,
        "CSVs/Zahlungseingaenge.csv": OHNE_ZAHLUNGEN,
      }),
    );
    const satz = (nummer: string) => preview.vouchers.find((v) => v.voucher.number === nummer)!.voucher.taxes.map((t) => t.rate);
    expect(satz("401")).toEqual([1900]);
    expect(satz("402")).toEqual([700]);
    expect(satz("403")).toEqual([1600]);
    expect(satz("404")).toEqual([500]);
    expect(satz("405")).toEqual([1667]);
    expect(satz("411")).toEqual([1600]);
    expect(satz("412")).toEqual([667]);
    expect(satz("413")).toEqual([0]);
    expect(satz("406")).toEqual([1900]);
    expect(satz("407")).toEqual([1300]);
    expect(satz("408")).toEqual([5000]);
    expect(satz("409")).toEqual([1900]);
    expect(satz("410")).toEqual([1902]);
    expect(satz("2101")).toEqual([1900]);
    expect(satz("2102")).toEqual([1900]);
    expect(satz("2103")).toEqual([0]);
    const beleg401 = preview.vouchers.find((v) => v.voucher.number === "401")!.voucher;
    expect(beleg401.taxes).toEqual([{ rate: 1900, net: 588, tax: 112 }]);
    expect(beleg401.categories).toEqual([{ categoryId: "Software/EDV", net: 588, tax: 112, rate: 1900 }]);
  });

  it("setzt stornierte und gelöschte Dokumente auf cancelled und behält ihre Zahlungszeilen (#3020)", () => {
    const beleg = (nummer: string, status: string) =>
      `${nummer};Einkauf;Elektromarkt;10.12.2025;24.12.2025;;${status};-84,03;-15,97;-100,00;0;domestic;Software/EDV;;;;;`;
    const belege = strToU8([BELEG_KOPF, beleg("B-0001", "canceled"), beleg("B-0002", "deleted"), beleg("B-0003", "deleted")].join("\n"));
    const rechnungen = strToU8(
      [
        "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen",
        "2201;;Muster Consulting;Deutschland;;10001;10.12.2025;24.12.2025;Storniert;Rechnung;100,00;19,00;119,00;0,00;0,00;;;;",
        // Nur was der Belegstatus als storniert kennt, wird cancelled: Rechnungen tragen im Export deutsche Status
        "2202;;Muster Consulting;Deutschland;;10001;10.12.2025;24.12.2025;deleted;Rechnung;100,00;19,00;119,00;0,00;0,00;;;;",
      ].join("\n"),
    );
    const zahlungen = strToU8(
      [
        "Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag",
        "Zahlung zu B-0001;;;B-0001;2025-12-12;-100,00",
        "Zahlung zu B-0001 (storniert);;;B-0001;2026-01-13;100,00",
        "Zahlung zu B-0002;;;B-0002;2025-12-12;-100,00",
        "Zahlung zu 2201;10001;2201;;2026-01-12;119,00",
        "Zahlung zu 2201 (storniert);10001;2201;;2026-01-13;-119,00",
        "Zahlung zu 2202;10001;2202;;2025-12-12;119,00",
        "Zahlung zu 2202 (storniert);10001;2202;;2026-01-13;-119,00",
      ].join("\n"),
    );
    const preview = readPapierkramExport(
      zipSync({
        "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
        "CSVs/Rechnungen.csv": rechnungen,
        "CSVs/Belege.csv": belege,
        "CSVs/Zahlungseingaenge.csv": zahlungen,
      }),
    );
    const dokument = (nummer: string) => preview.vouchers.find((v) => v.voucher.number === nummer)!;
    const zeilen = (nummer: string) => dokument(nummer).payment.items.map((i) => [i.date, i.amount]);
    for (const nummer of ["B-0001", "B-0002", "B-0003", "2201"]) {
      expect(dokument(nummer).voucher.status).toBe("voided");
      expect(dokument(nummer).payment).toMatchObject({ status: "cancelled", openAmount: 0, paidDate: null });
    }
    expect(dokument("2202").voucher.status).toBe("unknown");
    expect(dokument("2202").payment).toMatchObject({ status: "open", openAmount: 11_900 });
    expect(zeilen("B-0001")).toEqual([
      ["2025-12-12", -10_000],
      ["2026-01-13", 10_000],
    ]);
    expect(zeilen("B-0002")).toEqual([["2025-12-12", -10_000]]);
    expect(zeilen("B-0003")).toEqual([]);
    expect(zeilen("2201")).toEqual([
      ["2026-01-12", 11_900],
      ["2026-01-13", -11_900],
    ]);
  });

  it("legt gleichnamige Kontakte nur zusammen, wenn sich ihre Nummern nicht widersprechen (#3024)", () => {
    const preview = readPapierkramExport(
      sampleZip({
        "CSVs/Kontakte.csv": strToU8(
          [
            "Name;Kontaktart;Kunden-/Lieferantennr.;Straße (Post);E-Mail",
            "Doppel GmbH;Lieferant;L-0007;Lagerweg 2;",
            "Zwilling Beratung;Kunde;K-0020;Nordstraße 1;",
            "doppel gmbh ;Kunde;K-0012;;rechnung@doppel.example",
            "Zwilling Beratung;Kunde;K-0021;Südstraße 9;",
            "Einzeln KG;Kunde;K-0030;;",
          ].join("\n"),
        ),
      }),
    );
    expect(preview.contacts.map((c) => [c.name, c.art, c.kundennummer, c.lieferantennummer])).toEqual([
      ["Doppel GmbH", "beide", "K-0012", "L-0007"],
      ["Zwilling Beratung", "kunde", "K-0020", ""],
      ["Zwilling Beratung", "kunde", "K-0021", ""],
      ["Einzeln KG", "kunde", "K-0030", ""],
    ]);
    // Die zusammengelegte Zeile ergänzt, was der ersten fehlt, und überschreibt nichts
    expect(preview.contacts[0]).toMatchObject({ strasse: "Lagerweg 2", email: "rechnung@doppel.example" });
    expect(preview.contacts[2]).toMatchObject({ strasse: "Südstraße 9" });
    expect(papierkramExportSummary(preview).contacts).toBe(4);
    expect(preview.warnings).toContain(
      "Kontakte.csv: 2 Namen stehen mehrfach darin. Zu einem Kontakt zusammengelegt: Doppel GmbH. Getrennt angelegt, weil Nummer, USt-IdNr. oder IBAN verschieden sind: Zwilling Beratung.",
    );
  });

  it("warnt nicht, wenn jeder Name in Kontakte.csv einmal vorkommt", () => {
    expect(readPapierkramExport(sampleZip()).warnings.filter((w) => w.startsWith("Kontakte.csv"))).toEqual([]);
  });
});

describe("Papierkram-Export: Kontakte gleichen Namens (#3024)", () => {
  const KOPF = "Name;Kontaktart;Kunden-/Lieferantennr.;Straße (Post);PLZ (Post);Stadt (Post);Land (Post);E-Mail;UStID;IBAN;Telefon;Notiz";
  const lies = (...zeilen: string[]) => mergePapierkramContacts(readKontakteCsv(strToU8([KOPF, ...zeilen].join("\n"))));
  const kurz = (ergebnis: ReturnType<typeof lies>) => ergebnis.contacts.map((c) => [c.name, c.art, c.kundennummer, c.lieferantennummer]);

  it("liest die Nummer je Rolle: Kunde und Lieferant in beiden, ohne Kontaktart als Kundennummer", () => {
    const rows = readKontakteCsv(strToU8([KOPF, "Beides OHG;Kunde, Lieferant;77", "Offen e. K.;;X-1", "Nur Lieferant;Lieferant;L-3"].join("\n")));
    expect(rows.map((c) => [c.art, c.kundennummer, c.lieferantennummer])).toEqual([
      ["beide", "77", "77"],
      ["unbekannt", "X-1", ""],
      ["lieferant", "", "L-3"],
    ]);
  });

  it("nimmt die Anschrift samt Land als Ganzes aus der ersten Zeile, die eine hat", () => {
    const ohne = lies("Alpenholz GmbH;Lieferant;L-0007", "Alpenholz GmbH;Kunde;K-0012;Bergweg 3;6020;Innsbruck;Österreich");
    expect(ohne.contacts).toHaveLength(1);
    expect(ohne.contacts[0]).toMatchObject({ strasse: "Bergweg 3", plz: "6020", ort: "Innsbruck", land: "AT" });
    const beide = lies("Hafenkontor;Lieferant;L-1;Nordstraße 1;;Hamburg;Deutschland", "Hafenkontor;Kunde;K-1;Südstraße 9;80331;München;Deutschland");
    expect(beide.contacts[0]).toMatchObject({ strasse: "Nordstraße 1", plz: "", ort: "Hamburg", land: "DE" });
  });

  it("ergänzt leere Felder aus der späteren Zeile und überschreibt keins", () => {
    const [kontakt] = lies(
      "Doppel GmbH;Lieferant;L-0007;;;;;einkauf@doppel.example;;",
      "Doppel GmbH;Kunde;K-0012;;;;;rechnung@doppel.example;DE123456789;",
    ).contacts;
    expect(kontakt).toMatchObject({ email: "einkauf@doppel.example", ustId: "DE123456789" });
  });

  it("legt nicht zusammen, wenn sich USt-IdNr. oder IBAN widersprechen", () => {
    expect(kurz(lies("Namensvetter;Lieferant;L-1;;;;;;DE123456789;", "Namensvetter;Kunde;K-1;;;;;;NL123456789B01;"))).toEqual([
      ["Namensvetter", "lieferant", "", "L-1"],
      ["Namensvetter", "kunde", "K-1", ""],
    ]);
    expect(lies("Namensvetter;Lieferant;L-1;;;;;;;DE02120300000000202051", "Namensvetter;Kunde;K-1;;;;;;;DE02500105170137075030").contacts).toHaveLength(2);
  });

  it("lässt alle Zeilen eines Namens getrennt, sobald sich zwei widersprechen, in jeder Reihenfolge", () => {
    const getrennt = [
      ["Trio AG", "kunde", "K-1", ""],
      ["Trio AG", "kunde", "K-2", ""],
      ["Trio AG", "lieferant", "", "L-1"],
    ];
    expect(kurz(lies("Trio AG;Kunde;K-1", "Trio AG;Kunde;K-2", "Trio AG;Lieferant;L-1"))).toEqual(getrennt);
    expect(kurz(lies("Trio AG;Lieferant;L-1", "Trio AG;Kunde;K-2", "Trio AG;Kunde;K-1")).sort()).toEqual([...getrennt].sort());
    expect(kurz(lies("Zwilling Beratung;Lieferant;L-0020", "Zwilling Beratung;Lieferant;L-0021"))).toEqual([
      ["Zwilling Beratung", "lieferant", "", "L-0020"],
      ["Zwilling Beratung", "lieferant", "", "L-0021"],
    ]);
  });

  it("legt zwei Zeilen derselben Rolle zusammen, wenn nur eine eine Nummer hat", () => {
    const ergebnis = lies("Zwilling Beratung;Kunde;;Nordstraße 1", "Zwilling Beratung;Kunde;K-0020");
    expect(kurz(ergebnis)).toEqual([["Zwilling Beratung", "kunde", "K-0020", ""]]);
    expect(ergebnis.warnings).toEqual(["Kontakte.csv: 1 Namen stehen mehrfach darin. Zu einem Kontakt zusammengelegt: Zwilling Beratung."]);
  });

  it("nennt in der Warnung höchstens fünf Namen je Art", () => {
    const zeilen = ["A", "B", "C", "D", "E", "F", "G"].flatMap((n) => [`${n} GmbH;Kunde;K-${n}1`, `${n} GmbH;Kunde;K-${n}2`]);
    expect(lies(...zeilen).warnings).toEqual([
      "Kontakte.csv: 7 Namen stehen mehrfach darin. Getrennt angelegt, weil Nummer, USt-IdNr. oder IBAN verschieden sind: A GmbH, B GmbH, C GmbH, D GmbH, E GmbH und 2 weitere.",
    ]);
  });

  it("leitet die Rollen des zusammengelegten Kontakts aus allen Zeilen ab", () => {
    expect(kurz(lies("X;Kunde, Lieferant;77", "X;Kunde;77"))).toEqual([["X", "beide", "77", "77"]]);
    expect(kurz(lies("X;Kunde, Lieferant;77", "X;Kunde;78"))).toHaveLength(2);
    expect(kurz(lies("X;Kunde;77", "X;Lieferant;77"))).toEqual([["X", "beide", "77", "77"]]);
    expect(kurz(lies("X;;", "X;;N1"))).toEqual([["X", "unbekannt", "N1", ""]]);
    expect(kurz(lies("X;;", "X;Kunde;N1"))).toEqual([["X", "kunde", "N1", ""]]);
    expect(kurz(lies("X;;N1", "X;Lieferant;L1"))).toEqual([["X", "beide", "N1", "L1"]]);
    expect(kurz(lies("X;Lieferant;", "X;Lieferant;L1"))).toEqual([["X", "lieferant", "", "L1"]]);
  });

  it("ergänzt Telefon, IBAN und Notiz aus der ersten Zeile, die sie hat", () => {
    const [kontakt] = lies(
      "Doppel GmbH;Lieferant;L-7;;;;;;;;;",
      "Doppel GmbH;Kunde;K-12;;;;;;;DE02120300000000202051;+49 40 555 01;zweite Notiz",
      "Doppel GmbH;Kunde;;;;;;;;DE02120300000000202051;+49 40 555 02;dritte Notiz",
    ).contacts;
    expect(kontakt).toMatchObject({ iban: "DE02120300000000202051", telefon: "+49 40 555 01", notiz: "zweite Notiz" });
  });

  it("zählt eine Zeile nur mit PLZ und Ort als Anschrift", () => {
    const [kontakt] = lies("Hafenkontor;Lieferant;L-1;;20457;Hamburg;Deutschland", "Hafenkontor;Kunde;K-1;Bergweg 3;6020;Innsbruck;Österreich").contacts;
    expect(kontakt).toMatchObject({ strasse: "", plz: "20457", ort: "Hamburg", land: "DE" });
  });

  it("setzt eine Stornorechnung wie ihr storniertes Original auf voided und cancelled (#3022)", () => {
    const kopf =
      "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen";
    const zeile = (nummer: string, status: string, typ: string, netto: string, ust: string, brutto: string) =>
      `${nummer};;Muster Consulting;Deutschland;;10001;10.12.2025;24.12.2025;${status};${typ};${netto};${ust};${brutto};0,00;0,00;;;;`;
    const preview = (rechnungen: string[], zahlungen: string[] = []) =>
      readPapierkramExport(
        zipSync({
          "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
          "CSVs/Rechnungen.csv": strToU8([kopf, ...rechnungen].join("\n")),
          "CSVs/Belege.csv": fixture("Belege.csv"),
          "CSVs/Zahlungseingaenge.csv": strToU8(["Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag", ...zahlungen].join("\n")),
        }),
      );
    const dokument = (p: ReturnType<typeof preview>, nummer: string) => p.vouchers.find((v) => v.voucher.number === nummer)!;

    // Die Nummer der Stornorechnung folgt keinem belegten Muster; erkannt wird sie am Typ, in beliebiger Schreibweise
    const storno = preview(
      [
        zeile("R-0001", "Bezahlt", "Rechnung", "1.000,00", "190,00", "1.190,00"),
        zeile("R-0002", "Storniert", "Rechnung", "500,00", "95,00", "595,00"),
        zeile("S-77", "Bezahlt", "Stornorechnung", "-500,00", "-95,00", "-595,00"),
        zeile("S-78", "Bezahlt", "STORNORECHNUNG", "-100,00", "-19,00", "-119,00"),
      ],
      ["Zahlung zu R-0001;10001;R-0001;;2026-01-12;1190,00", "Zahlung zu S-77;10001;S-77;;2026-01-12;-595,00"],
    );
    expect(dokument(storno, "R-0001").voucher.status).toBe("paid");
    expect(dokument(storno, "R-0001").payment).toMatchObject({ status: "balanced", openAmount: 0 });
    for (const nummer of ["R-0002", "S-77", "S-78"]) {
      expect(dokument(storno, nummer).voucher.status).toBe("voided");
      expect(dokument(storno, nummer).payment).toMatchObject({ status: "cancelled", openAmount: 0, paidDate: null });
    }
    expect(dokument(storno, "S-77").voucher.type).toBe("creditnote");
    expect(dokument(storno, "S-77").voucher.net).toBe(-50_000);
    expect(dokument(storno, "S-77").payment.items).toHaveLength(1);

    // Eine gewöhnliche Gutschrift mit negativem Betrag bleibt gültig und zählt weiter
    const gutschrift = preview([zeile("G-1", "Bezahlt", "Gutschrift", "-100,00", "-19,00", "-119,00")]);
    expect(dokument(gutschrift, "G-1").voucher.status).toBe("paid");
    expect(dokument(gutschrift, "G-1").voucher.type).toBe("creditnote");
    expect(dokument(gutschrift, "G-1").payment).toMatchObject({ status: "balanced", openAmount: 0 });
  });
});

describe("Papierkram-Export: Belege nach Kategorie (#3023)", () => {
  const KOPF =
    "Belegnummer;Gegenstand;Lieferant;Datum;Zahlungsfrist;Zahlung am;Status;Netto;USt.;Brutto;Privatanteil;Herkunftsort;Kategorien;Projekte;Projektkunden;Projektkunden-Nr;Zusatz;Notizen";
  const beleg = (nr: string, netto: string, ust: string, brutto: string, kategorien: string) =>
    `${nr};Buchung;Beispiel GmbH;10.02.2026;;2026-02-10;paid;${netto};${ust};${brutto};0;domestic;${kategorien};;;;;`;
  const lies = (...zeilen: string[]) =>
    readPapierkramExport(
      zipSync({
        "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
        "CSVs/Rechnungen.csv": fixture("Rechnungen.csv"),
        "CSVs/Belege.csv": strToU8([KOPF, ...zeilen].join("\n")),
        "CSVs/Zahlungseingaenge.csv": strToU8("Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag\n"),
      }),
    );
  const kurz = (preview: ReturnType<typeof lies>, nr: string) => {
    const { voucher } = preview.vouchers.find((v) => v.voucher.number === nr)!;
    return [voucher.type, voucher.direction, voucher.net, voucher.tax, voucher.gross];
  };

  it("ordnet jede Kategorie ein: Erlös, weder Einnahme noch Ausgabe, sonst nichts", () => {
    expect(
      [
        "Provisionserlöse",
        "Zinsen und ähnliche Erträge",
        "Sonstige Einnahme (Erlöse)",
        "Erlöse 19% USt",
        "Umsatzsteuervorauszahlungen",
        "Umsatzsteuervorauszahlung Guthaben",
        "Umsatzsteuer Erstattung frühere Jahre",
        "Umsatzsteuer frühere Jahre",
        "Umsatzsteuer-Sondervorauszahlung",
        "Privatentnahmen allgemein",
        "Privateinlagen",
        "Zinsabschlagsteuer",
        "Einkommensteuer",
        "Geldtransit",
        "Darlehen",
        "Wareneingang",
        "Zinsaufwendungen für Darlehen",
        "Gewerbesteuer",
        "Gewerbesteuer Nachzahlung oder Erstattung",
        "Nicht abziehbare Vorsteuer",
        "Lohnsteuer",
        "Erlösschmälerungen",
        "",
      ].map(papierkramCategoryKind),
    ).toEqual([
      "erloes",
      "erloes",
      "erloes",
      "erloes",
      "umsatzsteuer",
      "umsatzsteuer",
      "umsatzsteuer",
      "umsatzsteuer",
      "sondervorauszahlung",
      "privat",
      "privat",
      "privat",
      "privat",
      "geldtransit",
      "darlehen",
      null,
      null,
      "ertragsteuern",
      "ertragsteuern",
      null,
      null,
      null,
      null,
    ]);
  });

  it("nimmt bei mehreren Kategorien nur eine Einordnung, die für alle gilt", () => {
    expect(papierkramCategoryKind("Provisionserlöse, Zinsen und ähnliche Erträge")).toBe("erloes");
    expect(papierkramCategoryKind("Zinsen und ähnliche Erträge, Umsatzsteuer Erstattung frühere Jahre")).toBeNull();
    expect(papierkramCategoryKind("Wareneingang, Provisionserlöse")).toBeNull();
    expect(papierkramCategoryKind("Zeitschriften, Bücher")).toBeNull();
  });

  it("macht einen Beleg mit positivem Betrag und Erlös-Kategorie zur Einnahme", () => {
    const preview = lies(beleg("B-1", "100,00", "19,00", "119,00", "Provisionserlöse"), beleg("B-2", "5,00", "0,00", "5,00", "Zinsen und ähnliche Erträge"));
    expect(kurz(preview, "B-1")).toEqual(["salesinvoice", "einnahme", 10_000, 1900, 11_900]);
    expect(kurz(preview, "B-2")).toEqual(["salesinvoice", "einnahme", 500, 0, 500]);
    const erloes = preview.vouchers.find((v) => v.voucher.number === "B-1")!;
    expect(erloes.voucher.taxes).toEqual([{ rate: 1900, net: 10_000, tax: 1900 }]);
    expect(erloes.voucher.categories).toEqual([{ categoryId: "Provisionserlöse", net: 10_000, tax: 1900, rate: 1900 }]);
    expect(preview.warnings.filter((w) => w.includes("positivem Betrag"))).toEqual([]);
  });

  it("lässt einen Beleg mit negativem Betrag Ausgabe, auch wenn die Kategorie nach Erlös klingt", () => {
    const preview = lies(beleg("B-1", "-100,00", "-19,00", "-119,00", "Provisionserlöse"), beleg("B-2", "-100,00", "-19,00", "-119,00", "Wartungsverträge"));
    expect(kurz(preview, "B-1")).toEqual(["purchaseinvoice", "ausgabe", 10_000, 1900, 11_900]);
    expect(kurz(preview, "B-2")).toEqual(["purchaseinvoice", "ausgabe", 10_000, 1900, 11_900]);
  });

  it("hält ein Teilwort nicht für einen Ertrag", () => {
    expect(
      ["Wartungsverträge", "Leasingvertrag Kfz", "Vertragsstrafen", "Übertrag", "Steuern vom Einkommen und Ertrag", "Ertragsteuern"].map(
        papierkramCategoryKind,
      ),
    ).toEqual([null, null, null, null, null, null]);
    expect(["Zinserträge", "Umsatzsteuerfreie Erlöse", "Erlöse 19% Umsatzsteuer", "Mieteinnahmen"].map(papierkramCategoryKind)).toEqual([
      "erloes",
      "erloes",
      "erloes",
      "erloes",
    ]);
  });

  it("nimmt als Umsatzsteuer an das Finanzamt nur Vorauszahlung, Erstattung und Vorjahre", () => {
    expect(
      [
        "Bezahlte Einfuhrumsatzsteuer",
        "Umsatzsteuer nach § 13b UStG",
        "Säumniszuschläge Umsatzsteuer",
        "Zinsen zur Umsatzsteuer",
        "Umsatzsteuer",
        "Umsatzsteuer Nachzahlung Vorjahr",
      ].map(papierkramCategoryKind),
    ).toEqual([null, null, null, null, null, "umsatzsteuer"]);
  });

  it("erkennt die Umsatzsteuer an das Finanzamt in jeder Wortfolge", () => {
    expect(
      [
        "Erstattung Umsatzsteuer",
        "Nachzahlung Umsatzsteuer",
        "Vorauszahlung Umsatzsteuer",
        "Umsatzsteuer-Zahllast",
        "Sondervorauszahlung",
        "Sondervorauszahlung Umsatzsteuer",
      ].map(papierkramCategoryKind),
    ).toEqual(["umsatzsteuer", "umsatzsteuer", "umsatzsteuer", "umsatzsteuer", "sondervorauszahlung", "sondervorauszahlung"]);
  });

  it("kürzt die Warnung auf fünf Kategorien", () => {
    const preview = lies(...["A", "B", "C", "D", "E", "F", "G"].map((k, i) => beleg(`B-${i}`, "10,00", "0,00", "10,00", `Posten ${k}`)));
    expect(preview.warnings).toContain(
      "7 Beleg(e) mit positivem Betrag als Gutschrift eines Lieferanten übernommen, weil die Kategorie keine Einnahme nennt: Posten A; Posten B; Posten C; Posten D; Posten E und 2 weitere.",
    );
  });

  it("lässt einen Beleg mit Umsatzsteuer trotz privater Kategorie Ausgabe bzw. Gutschrift", () => {
    const preview = lies(beleg("B-1", "100,00", "19,00", "119,00", "Privateinlagen"));
    expect(kurz(preview, "B-1")).toEqual(["purchasecreditnote", "ausgabe", -10_000, -1900, -11_900]);
  });

  it("führt Geld vom Finanzamt und Einlagen als Zufluss, Zahlungen und Entnahmen bleiben Abfluss", () => {
    const preview = lies(
      beleg("B-1", "300,00", "0,00", "300,00", "Umsatzsteuervorauszahlung Guthaben"),
      beleg("B-2", "-500,00", "0,00", "-500,00", "Umsatzsteuervorauszahlungen"),
      beleg("B-3", "1.000,00", "0,00", "1.000,00", "Privateinlagen"),
      beleg("B-4", "-9.000,00", "0,00", "-9.000,00", "Privatentnahmen allgemein"),
    );
    expect(kurz(preview, "B-1")).toEqual(["salesinvoice", "einnahme", 30_000, 0, 30_000]);
    expect(kurz(preview, "B-2")).toEqual(["purchaseinvoice", "ausgabe", 50_000, 0, 50_000]);
    expect(kurz(preview, "B-3")).toEqual(["salesinvoice", "einnahme", 100_000, 0, 100_000]);
    expect(kurz(preview, "B-4")).toEqual(["purchaseinvoice", "ausgabe", 900_000, 0, 900_000]);
  });

  it("lässt alles andere mit positivem Betrag Gutschrift eines Lieferanten und nennt die Kategorien im Testlauf", () => {
    const preview = lies(
      beleg("B-1", "21,00", "3,99", "24,99", "Wareneingang"),
      beleg("B-2", "182,00", "0,00", "182,00", "Gewerbesteuer Nachzahlung oder Erstattung"),
      beleg("B-3", "82,06", "0,00", "82,06", "Zinsen und ähnliche Erträge, Umsatzsteuer Erstattung frühere Jahre"),
      beleg("B-4", "10,00", "0,00", "10,00", ""),
      beleg("B-5", "-10,00", "0,00", "-10,00", "Wareneingang"),
    );
    expect(kurz(preview, "B-1")).toEqual(["purchasecreditnote", "ausgabe", -2100, -399, -2499]);
    expect(kurz(preview, "B-2")).toEqual(["purchasecreditnote", "ausgabe", -18_200, 0, -18_200]);
    expect(kurz(preview, "B-3")).toEqual(["purchasecreditnote", "ausgabe", -8206, 0, -8206]);
    expect(kurz(preview, "B-4")).toEqual(["purchasecreditnote", "ausgabe", -1000, 0, -1000]);
    expect(kurz(preview, "B-5")).toEqual(["purchaseinvoice", "ausgabe", 1000, 0, 1000]);
    expect(preview.warnings).toContain(
      "3 Beleg(e) mit positivem Betrag als Gutschrift eines Lieferanten übernommen, weil die Kategorie keine Einnahme nennt: Wareneingang; Zinsen und ähnliche Erträge, Umsatzsteuer Erstattung frühere Jahre; ohne Kategorie.",
    );
  });
});
