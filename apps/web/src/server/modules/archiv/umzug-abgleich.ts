import { datevBookingCounts } from "./datev-abgleich.ts";
import type { Versteuerung } from "@haben/core";
import { eq } from "drizzle-orm";
import { loadCompany } from "../stammdaten/index.ts";
import { loadSevdeskAccountCategories, loadSevdeskAccountKinds, sevdeskAccountKinds, sevdeskCategories } from "./sevdesk-kategorie.ts";
import { db, schema } from "../../db/index.ts";
import type { LegacySource } from "../../db/schema.ts";
import { fastbillPartlyCanceledByYear } from "./fastbill-abgleich.ts";
import { fastbillWaitingByYear } from "./fastbill-belege.ts";
import { mocoOverpaidByYear } from "./moco-abgleich.ts";
import { papierkramBankSums } from "./papierkram-bank.ts";
import { papierkramExportAccountKinds } from "./papierkram-kategorie.ts";
import { abgleichJahr } from "./umzug-abgleich-jahr.ts";
import { legacyTaxSetFields } from "./sevdesk-steuerarten.ts";
import { latestImportFor } from "./umzug-lauf.ts";
import { versteuerungAbweichung, versteuerungHinweis } from "./sevdesk-versteuerung.ts";
import { neutralKindOf } from "./umzug-umsatzsteuer.ts";
import { reconciliationVoucherRows, reconciliationDatevRows, reconciliationSourceFiles, reconciliationVatTaxations } from "./umzug-abgleich-daten.ts";
import { kalenderjahr } from "@haben/core";

/** Belege nur als Archiv: Summen und Steuer kommen aus ihrem DATEV-Buchungsstapel. */
const ARCHIVE_ONLY_SOURCES = new Set<LegacySource>(["buchhaltungsbutler", "sevdesk-export"]);

export type ReconciliationCheck = { ok: boolean; label: string; detail: string };

async function reconciliationData() {
  const company = await loadCompany();
  const versteuerung: Versteuerung = company.versteuerung;

  // Die geschätzten Kosten wachsen mit dem Quadrat der Belege; mit JIT dauerte schon das Kompilieren Sekunden (ohne-jit.ts)
  const voucherRows = await reconciliationVoucherRows();
  // Archiviert, aber weder Einnahme noch Ausgabe: im Einzelunternehmen Privates und Geldtransit, in GmbH und UG
  // Gesellschafter, Kapital, Darlehen und Steuern vom Einkommen; aus sevDesk nach der Kontoart je Position auch die
  // Umsatzsteuer an das Finanzamt. Sie stehen je Jahr getrennt (neutral)
  const [known, kinds] = await Promise.all([loadSevdeskAccountCategories(), loadSevdeskAccountKinds()]);
  const classified = voucherRows.map((v) => {
    const categories = sevdeskCategories(v.categories, v.positionAccounts, known);
    const accountKinds = sevdeskAccountKinds(v.categories, v.positionAccounts, kinds) ?? papierkramExportAccountKinds(v);
    return {
      ...v,
      categories,
      neutral: neutralKindOf({ ...v, categories, accountKinds }, company.rechtsform) ?? (v.bbNeutral ? ("geldtransit" as const) : null),
    };
  });
  // BuchhaltungsButler-Belege nur als Archiv (Suche, PDF): Einnahme, Ausgabe oder neutral ließe sich aus den Konten nur
  // schätzen. Summen und Steuer kommen für diese Jahre aus dem DATEV-Buchungsstapel desselben Exports. Ebenso die Belege aus
  // der Export-ZIP von sevDesk: Darlehen, Privates, Steuern und Zinsen stehen dort als Beleg ohne Kategorie (#1105).
  // Storniertes Original einer Berichtigung (voided) zählt nicht doppelt. Es bleibt in `classified`: Dateistand und
  // letzte Rechnungsnummer gelten weiterhin dafür; die Belegliste zeigt es ohnehin (#2705).
  const figures = classified.filter((v) => !ARCHIVE_ONLY_SOURCES.has(v.source) && v.status !== "voided");
  // Papierkram liefert auch Belege ohne verlässliche Steueraufteilung zur Archivierung.
  const businessRows = figures.filter((v) => !v.neutral && (v.source !== "papierkram" || v.taxes.length > 0 || v.gross === 0));
  // Eine einmal vergebene Rechnungsnummer bleibt vergeben, auch wenn der Beleg storniert wurde; anders als `figures`
  // nehmen die Nummernzeilen das stornierte Original daher weiter mit (#2705).
  const numberRows = classified.filter((v) => !ARCHIVE_ONLY_SOURCES.has(v.source) && !v.neutral);
  const bookingRows = await datevBookingCounts(company.kontenrahmen);
  const files = await db.select({ kind: schema.archiveFiles.kind, year: schema.archiveFiles.year }).from(schema.archiveFiles);
  // Protokolle der aus sevDesk übernommenen Voranmeldungen zählen wie abgelegte ELSTER-Protokolle (#472)
  const vatProtocols = await db
    .select({ year: schema.legacyVatReports.year })
    .from(schema.legacyVatReportFiles)
    .innerJoin(schema.legacyVatReports, eq(schema.legacyVatReportFiles.vatReportId, schema.legacyVatReports.id));
  const lastImport = await latestImportFor("lexoffice");
  // Eigene Steuerarten aus sevDesk: Kennzahlen aus dem jüngsten Abruf, auch für früher abgerufene Belege
  const taxSets = await legacyTaxSetFields();
  // Für Jahre ohne Belege per API (Umzug nur über DATEV): Summen aus dem Buchungsstapel
  const datevRows = await reconciliationDatevRows();

  const { bbFileIds, sevExportFileIds } = await reconciliationSourceFiles();
  // Versteuerung laut den übermittelten Voranmeldungen aus sevDesk: Warnung, wenn sie von Haben abweicht (#472)
  const versteuerungAbweichend = versteuerungAbweichung(await reconciliationVatTaxations(), versteuerung);

  // Ausgaben aus FastBill, die noch auf ihren Beleg warten, liegen nicht in lexoffice_vouchers: sonst sähe ein Jahr vollständig aus
  const fastbillWaiting = await fastbillWaitingByYear();
  const fastbillPartlyCanceled = await fastbillPartlyCanceledByYear();
  const mocoOverpaid = await mocoOverpaidByYear();
  const papierkramBank = await papierkramBankSums();
  const years = new Set<number>(fastbillWaiting.keys());
  // Kalenderjahr: Jahre im fremden System
  for (const v of voucherRows) years.add(kalenderjahr(v.date));
  for (const year of bookingRows.keys()) years.add(year);
  // Ein Papierkram-Jahr kann auch nur Bankumsätze enthalten.
  for (const r of papierkramBank) years.add(r.year);
  for (const f of files) if (f.year) years.add(f.year);
  // Jahre mit aus sevDesk übernommenen Voranmeldungen, auch ohne Belege und ohne Protokoll (#472)
  for (const r of await db.selectDistinct({ year: schema.legacyVatReports.year }).from(schema.legacyVatReports)) years.add(r.year);

  return {
    company,
    kontenrahmen: company.kontenrahmen,
    versteuerung,
    voucherRows,
    classified,
    figures,
    businessRows,
    numberRows,
    bookingRows,
    files,
    vatProtocols,
    lastImport,
    taxSets,
    datevRows,
    bbFileIds,
    sevExportFileIds,
    fastbillWaiting,
    fastbillPartlyCanceled,
    mocoOverpaid,
    papierkramBank,
    versteuerungAbweichend,
    years,
  };
}

export type ReconciliationData = Awaited<ReturnType<typeof reconciliationData>>;

/** Abgleich je Geschäftsjahr: Was liegt vor, was fehlt noch vor der Kündigung? */
export async function reconciliation() {
  const data = await reconciliationData();
  const years = [...data.years].sort((a, b) => b - a).map((year) => abgleichJahr(year, data));
  return {
    versteuerung: data.versteuerung,
    versteuerungHinweis: data.versteuerungAbweichend ? versteuerungHinweis(data.versteuerungAbweichend) : null,
    rechtsform: data.company.rechtsform,
    years,
    lastImport: data.lastImport,
  };
}
