import type { Cents } from "@haben/core";
import { kalenderjahr } from "@haben/core";
import { entpackBudget, unzipBegrenzt } from "../entpack-grenze.ts";
import { mapPapierkramArticles } from "./artikel.ts";
import { mapAngebot, mapLieferschein, mapMahnung } from "./auftraege.ts";
import { bankAccountsInUse, mapPapierkramBankTransactions } from "./bank.ts";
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
  type ExpenseCsvRow,
  type InvoiceCsvRow,
} from "./csv.ts";
import { PapierkramExportError } from "./errors.ts";
import { papierkramCategoryKind } from "./kategorie.ts";
import { mergePapierkramContacts } from "./kontakte.ts";
import { mapExpense, mapInvoice, paymentsForExpense, paymentsForInvoice } from "./map.ts";
import { indexPdfs, isSepaPath, type PapierkramPdfIndex } from "./pdfs.ts";
import type { ImportedTimeResult } from "../zeiten.ts";
import type {
  PapierkramExportArticleResult,
  PapierkramExportDunning,
  PapierkramExportOrder,
  PapierkramExportPaymentRow,
  PapierkramExportPreview,
  PapierkramExportVoucher,
} from "./types.ts";
import { mapPapierkramTimes } from "./zeiten.ts";

const base = (path: string) => path.split(/[\\/]/).pop() ?? path;

function findCsv(files: Record<string, Uint8Array>, names: string[]): { path: string; bytes: Uint8Array } | null {
  const wanted = names.map((n) => n.toLowerCase());
  for (const [path, bytes] of Object.entries(files)) {
    if (path.endsWith("/") || path.endsWith("\\") || isSepaPath(path)) continue;
    const name = base(path).toLowerCase();
    if (wanted.includes(name)) return { path, bytes };
  }
  return null;
}

function unzipPapierkramExport(archive: Uint8Array): Record<string, Uint8Array> {
  if (archive.byteLength === 0) throw new PapierkramExportError("Die Datei ist leer.");
  try {
    return unzipBegrenzt(archive, entpackBudget(archive.length));
  } catch (error) {
    throw new PapierkramExportError(error instanceof Error ? error.message : "ZIP lässt sich nicht entpacken.");
  }
}

function requirePflichtCsv(files: Record<string, Uint8Array>) {
  const kontakte = findCsv(files, ["Kontakte.csv"]);
  const rechnungen = findCsv(files, ["Rechnungen.csv"]);
  const belege = findCsv(files, ["Belege.csv"]);
  const zahlungen = findCsv(files, ["Zahlungseingänge.csv", "Zahlungseingaenge.csv"]);
  const missing = [!kontakte && "Kontakte.csv", !rechnungen && "Rechnungen.csv", !belege && "Belege.csv", !zahlungen && "Zahlungseingänge.csv"].filter(Boolean);
  if (missing.length > 0) {
    throw new PapierkramExportError(`Kein Papierkram-Jahres-Export: es fehlen ${missing.join(", ")}.`);
  }
  return { kontakte: kontakte!, rechnungen: rechnungen!, belege: belege!, zahlungen: zahlungen! };
}

function ordersAndDunningsOf(files: Record<string, Uint8Array>, pdfs: PapierkramPdfIndex, warnings: string[]) {
  const angeboteCsv = findCsv(files, ["Angebote.csv"]);
  const lieferscheineCsv = findCsv(files, ["Lieferscheine.csv"]);
  const mahnungenCsv = findCsv(files, ["Mahnungen.csv"]);
  const orders: PapierkramExportOrder[] = [
    ...(angeboteCsv
      ? readAngeboteCsv(angeboteCsv.bytes).map((row) => {
          if (!row.number) {
            warnings.push("Angebot ohne Nummer übersprungen.");
            return null;
          }
          return mapAngebot(row, pdfs.offers.get(row.number) ?? []);
        })
      : []),
    ...(lieferscheineCsv
      ? readLieferscheineCsv(lieferscheineCsv.bytes).map((row) => {
          if (!row.number) {
            warnings.push("Lieferschein ohne Nummer übersprungen.");
            return null;
          }
          return mapLieferschein(row, pdfs.deliveryNotes.get(row.number) ?? []);
        })
      : []),
  ].filter((o): o is PapierkramExportOrder => o !== null);

  const dunnings: PapierkramExportDunning[] = (mahnungenCsv ? readMahnungenCsv(mahnungenCsv.bytes) : [])
    .map((row) => {
      if (!row.number) {
        warnings.push("Mahnung ohne Nummer übersprungen.");
        return null;
      }
      return mapMahnung(row, pdfs.dunnings.get(row.number) ?? []);
    })
    .filter((d): d is PapierkramExportDunning => d !== null);

  return { orders, dunnings };
}

/**
 * Belege mit positivem Betrag, deren Kategorie keine Einnahme nennt, bleiben Gutschrift eines Lieferanten (#3023). Der
 * Testlauf nennt die Kategorien: Ist eine davon ein Erlös, zählt der Beleg in Haben auf der falschen Seite. Die Erstattung
 * der Gewerbesteuer ist als Gutschrift richtig und fehlt hier.
 */
function supplierCreditWarning(rows: ExpenseCsvRow[], vouchers: PapierkramExportVoucher[]): string | null {
  const credits = new Set(vouchers.filter((v) => v.kind === "expense" && v.voucher.type === "purchasecreditnote").map((v) => v.voucher.number));
  const unclear = rows.filter((row) => credits.has(row.number) && papierkramCategoryKind(row.categories) !== "ertragsteuern");
  if (unclear.length === 0) return null;
  const names = [...new Set(unclear.map((row) => row.categories.trim() || "ohne Kategorie"))];
  const shown = names.slice(0, 5).join("; ");
  const more = names.length > 5 ? ` und ${names.length - 5} weitere` : "";
  return `${unclear.length} Beleg(e) mit positivem Betrag als Gutschrift eines Lieferanten übernommen, weil die Kategorie keine Einnahme nennt: ${shown}${more}.`;
}

function vouchersOf(
  invoiceRows: InvoiceCsvRow[],
  expenseRows: ExpenseCsvRow[],
  paymentRows: PapierkramExportPaymentRow[],
  pdfs: PapierkramPdfIndex,
  warnings: string[],
): { vouchers: PapierkramExportVoucher[]; draftsSkipped: number } {
  const draftsSkipped = invoiceRows.filter((row) => row.draft).length;
  const vouchers = [
    ...invoiceRows
      .filter((row) => !row.draft)
      .map((row) => {
        if (!row.number) {
          warnings.push("Rechnung ohne Nummer übersprungen.");
          return null;
        }
        return mapInvoice(row, paymentsForInvoice(paymentRows, row.number), pdfs.invoices.get(row.number) ?? []);
      }),
    ...expenseRows.map((row) => {
      if (!row.number) {
        warnings.push("Beleg ohne Nummer übersprungen.");
        return null;
      }
      return mapExpense(row, paymentsForExpense(paymentRows, row.number), pdfs.expenses.get(row.number) ?? []);
    }),
  ].filter((v): v is PapierkramExportVoucher => v !== null);
  const credits = supplierCreditWarning(expenseRows, vouchers);
  if (credits) warnings.push(credits);
  return { vouchers, draftsSkipped };
}

function appendPreviewWarnings(
  warnings: string[],
  vouchers: PapierkramExportVoucher[],
  orders: PapierkramExportOrder[],
  dunnings: PapierkramExportDunning[],
  paymentRows: PapierkramExportPaymentRow[],
  times: ImportedTimeResult[],
  articles: PapierkramExportArticleResult[],
): { withFile: number; withoutFile: number } {
  const withFile =
    vouchers.filter((v) => v.files.length > 0).length + orders.filter((o) => o.files.length > 0).length + dunnings.filter((d) => d.files.length > 0).length;
  const withoutFile = vouchers.length + orders.length + dunnings.length - withFile;
  if (withoutFile > 0) warnings.push(`${withoutFile} Beleg(e)/Dokument(e) ohne zugeordnetes PDF.`);
  const orphanPayments = paymentRows.filter((row) => {
    if (row.invoiceNumber) return !vouchers.some((v) => v.kind === "invoice" && v.voucher.number === row.invoiceNumber);
    if (row.expenseNumber) return !vouchers.some((v) => v.kind === "expense" && v.voucher.number === row.expenseNumber);
    return true;
  });
  if (orphanPayments.length > 0) {
    warnings.push(`${orphanPayments.length} Zahlungszeile(n) ohne passenden Beleg oder Rechnung.`);
  }
  if (times.some((t) => t.ok)) {
    warnings.push("Zeiteinträge: Im CSV ist nicht erkennbar, ob eine Zeit schon abgerechnet war; solche Einträge können als offen unter Leistungen landen.");
  }
  const failedTimes = times.filter((t) => !t.ok).length;
  if (failedTimes > 0) warnings.push(`${failedTimes} Zeiteintrag/Zeiteinträge nicht übernehmbar (Dauer oder Datum).`);
  for (const article of articles) {
    if (!article.ok) warnings.push(`Artikel „${article.label}“ nicht übernehmbar: ${article.reason}`);
  }
  return { withFile, withoutFile };
}

/**
 * Liest einen Papierkram-Jahres-Export (ZIP mit CSVs und PDFs).
 * Erkennung: Kontakte.csv, Rechnungen.csv, Belege.csv und Zahlungseingänge.csv irgendwo im ZIP.
 */
export function readPapierkramExport(archive: Uint8Array): PapierkramExportPreview {
  const files = unzipPapierkramExport(archive);
  const pflicht = requirePflichtCsv(files);
  const kontakte = mergePapierkramContacts(readKontakteCsv(pflicht.kontakte.bytes).filter((c) => c.name));
  const contacts = kontakte.contacts;
  const invoiceRows = readRechnungenCsv(pflicht.rechnungen.bytes);
  const expenseRows = readBelegeCsv(pflicht.belege.bytes);
  const paymentRows = readZahlungseingaengeCsv(pflicht.zahlungen.bytes);
  const bankCsv = findCsv(files, ["Bankverbindungen.csv"]);
  const umsatzCsv = findCsv(files, ["Kontoumsätze.csv", "Kontoumsaetze.csv"]);
  const bankAccounts = bankCsv ? readBankverbindungenCsv(bankCsv.bytes) : [];
  const umsaetze = umsatzCsv ? readKontoumsaetzeCsv(umsatzCsv.bytes) : { rows: [], skippedWithoutDate: 0 };
  const bankTransactions = mapPapierkramBankTransactions(umsaetze.rows, bankAccounts);
  const zeitCsv = findCsv(files, ["Zeiteinträge.csv", "Zeiteintraege.csv"]);
  const warenCsv = findCsv(files, ["Waren_oder_Dienstleistungen.csv"]);
  const zeitImport = zeitCsv ? mapPapierkramTimes(readZeiteintraegeCsv(zeitCsv.bytes)) : { times: [], numbered: 0 };
  const times = zeitImport.times;
  const articles = warenCsv ? mapPapierkramArticles(readWarenCsv(warenCsv.bytes)) : [];
  const pdfs = indexPdfs(files);
  const warnings = [...kontakte.warnings, ...pdfs.warnings];
  if (umsaetze.skippedWithoutDate > 0) {
    warnings.push(`${umsaetze.skippedWithoutDate} Kontoumsatz/Kontoumsätze ohne Datum ausgelassen.`);
  }
  if (zeitImport.numbered > 0) {
    warnings.push(
      zeitImport.numbered === 1
        ? "1 Zeiteintrag mit gleicher Kennung bekommt eine laufende Nummer."
        : `${zeitImport.numbered} Zeiteinträge mit gleicher Kennung bekommen eine laufende Nummer.`,
    );
  }
  const { orders, dunnings } = ordersAndDunningsOf(files, pdfs, warnings);
  const { vouchers, draftsSkipped } = vouchersOf(invoiceRows, expenseRows, paymentRows, pdfs, warnings);
  const { withFile, withoutFile } = appendPreviewWarnings(warnings, vouchers, orders, dunnings, paymentRows, times, articles);
  const invoiceGross: Cents = vouchers.filter((v) => v.kind === "invoice").reduce((sum, v) => sum + v.voucher.gross, 0);
  const expenseGross: Cents = vouchers.filter((v) => v.kind === "expense").reduce((sum, v) => sum + Math.abs(v.voucher.gross), 0);
  const paymentsGross: Cents = paymentRows.reduce((sum, row) => sum + row.amount, 0);
  return {
    contacts,
    vouchers,
    paymentRows,
    bankAccounts,
    bankTransactions,
    times,
    articles,
    orders,
    dunnings,
    draftsSkipped,
    withFile,
    withoutFile,
    invoiceGross,
    expenseGross,
    paymentsGross,
    warnings,
  };
}

/** Kurzfassung für die Oberfläche und die Gegenprobe */
export function papierkramExportSummary(preview: PapierkramExportPreview) {
  return {
    contacts: preview.contacts.length,
    invoices: preview.vouchers.filter((v) => v.kind === "invoice").length,
    expenses: preview.vouchers.filter((v) => v.kind === "expense").length,
    paymentRows: preview.paymentRows.length,
    bankTransactions: preview.bankTransactions.length,
    bankAccounts: Math.max(preview.bankAccounts.length, bankAccountsInUse(preview.bankTransactions)),
    times: preview.times.filter((t) => t.ok).length,
    timesFailed: preview.times.filter((t) => !t.ok).length,
    articles: preview.articles.filter((a) => a.ok).length,
    articlesFailed: preview.articles.filter((a) => !a.ok).length,
    offers: preview.orders.filter((o) => o.kind === "AN").length,
    deliveryNotes: preview.orders.filter((o) => o.kind === "LI").length,
    dunnings: preview.dunnings.length,
    draftsSkipped: preview.draftsSkipped,
    withFile: preview.withFile,
    withoutFile: preview.withoutFile,
    invoiceGross: preview.invoiceGross,
    expenseGross: preview.expenseGross,
    paymentsGross: preview.paymentsGross,
    warnings: preview.warnings,
  };
}

/**
 * Das Geschäftsjahr eines Papierkram-Jahres-Exports aus seinen Inhalten (#3026): zuerst die häufigste Jahreszahl der
 * Belegdaten, ohne Belege die der übrigen datierten Zeilen. So landet ein ZIP für 2025 auch dann unter 2025, wenn der
 * Dateiname nur das Exportdatum nennt.
 */
export function papierkramExportYear(preview: PapierkramExportPreview): number | null {
  const yearOf = (date: string | null | undefined) => (date && /^\d{4}-\d{2}-\d{2}/.test(date) ? kalenderjahr(date) : null);
  const frequent = (years: (number | null)[]) => {
    const counts = new Map<number, number>();
    for (const year of years) if (year !== null) counts.set(year, (counts.get(year) ?? 0) + 1);
    const best = [...counts.entries()].reduce<[number, number] | null>((top, entry) => (top === null || entry[1] > top[1] ? entry : top), null);
    return best?.[0] ?? null;
  };
  const voucherYears = preview.vouchers.map((v) => yearOf(v.voucher.date));
  const fromVouchers = frequent(voucherYears);
  if (fromVouchers !== null) return fromVouchers;
  const otherYears: (number | null)[] = [
    ...preview.paymentRows.map((p) => yearOf(p.date)),
    ...preview.bankTransactions.map((t) => yearOf(t.date)),
    ...preview.orders.map((o) => yearOf(o.date)),
    ...preview.dunnings.map((d) => yearOf(d.date)),
    ...preview.times.map((t) => (t.ok ? yearOf(t.time.workedOn) : null)),
  ];
  return frequent(otherYears);
}
