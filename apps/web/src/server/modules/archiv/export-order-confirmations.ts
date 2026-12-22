import { createHash } from "node:crypto";
import { kalenderjahrZeitraum } from "@haben/core";
import { asc, between, eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { csv, type CsvValue, money } from "./csv.ts";
import { safeName, uniquePath } from "./export-paths.ts";
import type { ArchiveFile } from "./export-zip.ts";
import { archivePdf } from "./export-erzeugte-pdf.ts";

export async function* orderConfirmationFiles(year: number, problems: string[]): AsyncGenerator<ArchiveFile> {
  const table = schema.orderConfirmations;
  const confirmations = await db
    .select({ id: table.id, number: table.number, issueDate: table.issueDate, document: table.document })
    .from(table)
    // Kalenderjahr des Belegdatums: Beim durchlaufenden Zähler ist der Kreis 0, nicht das Jahr (#3610)
    .where(between(table.issueDate, kalenderjahrZeitraum(year).von, kalenderjahrZeitraum(year).bis))
    .orderBy(asc(table.issueDate), asc(table.createdAt));
  if (!confirmations.length) return;

  const paths = new Set<string>();
  const rows: CsvValue[][] = [];
  const folder = "auftragsbestaetigungen";
  for (const { id, number, issueDate, document } of confirmations) {
    // Je Zeile geladen wie bei Rechnungen und Angeboten, damit nicht alle PDFs eines Jahres zugleich im Speicher liegen;
    // die Zeile gibt es, denn die Tabelle ist nur anhängbar, und ein PDF ist Pflicht (order_confirmations_has_pdf): Ohne
    // PDF bleibt nur eine Zeile, deren Datei im Dokumentenspeicher nicht lesbar ist
    const [file] = await db.select({ pdf: table.pdf, sha256: table.pdfSha256 }).from(table).where(eq(table.id, id));
    const pdf = await archivePdf(file, `Auftragsbestätigung ${number}`, problems);
    const path = pdf ? uniquePath(paths, `${folder}/${safeName(number, 60)}.pdf`) : "";
    if (pdf) yield { path, content: pdf, compress: false };
    const { buyer, quoteReference, totals, currency } = document;
    rows.push([
      number,
      issueDate,
      buyer.name,
      quoteReference?.number,
      money(totals.net),
      money(totals.tax),
      money(totals.gross),
      currency ?? "EUR",
      pdf ? createHash("sha256").update(pdf).digest("hex") : (file?.sha256 ?? null),
      path.slice(folder.length + 1),
      id,
    ]);
  }
  yield {
    path: `${folder}/${folder}.csv`,
    content: csv(["Nummer", "Datum", "Kunde", "Angebot", "Netto", "USt", "Brutto", "Währung", "SHA-256 PDF", "Datei PDF", "ID"], rows),
    compress: true,
  };
}
