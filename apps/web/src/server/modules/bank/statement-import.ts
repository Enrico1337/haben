// Kontoauszüge importieren und speichern: Saldenfolge, Dubletten, Importprotokoll

import { protokolliereAmazonUebernahme } from "./amazon-protokoll.ts";
import { vortragEinordnen } from "./amazon-vortrag.ts";
import { BankError } from "./bank-error.ts";
import { paypalDateiabgleich, paypalVerdachtSpeichern, paypalDateizeilen } from "./paypal-dateiabgleich.ts";
import {
  checkBalanceContinuity,
  parseStatement,
  StatementParseError,
  withDedupHashes,
  type BankCsvMapping,
  type ParsedStatement,
  type ParsedTransaction,
} from "@haben/import";
import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { exchangeRateLookup } from "../stammdaten/index.ts";
import { importAccount } from "./import-konto.ts";
import { zuordnenNachImport } from "./auto-zuordnung.ts";
import { recordDuplicateCandidates } from "./duplicate-scan.ts";
import { vortagspaare, vortagsverdacht } from "./fints-vortag.ts";
import { lockImportObservations, recordImportObservations } from "./import-observations.ts";
import { schema, type Tx } from "../../db/index.ts";
import { echterImport } from "../../db/bank-open.ts";
import { sha256Of } from "../../storage.ts";
import { quellenHinweis } from "./quellen.ts";
import { normalizeIban } from "./accounts.ts";
import { dateiVorAbruf, stichtagAmKonto, type AbrufAusgelassen, type DateiStichtagModus } from "./datei-stichtag.ts";
import { abrufNachStilllegungAblehnen, dateiBisStilllegung, type StilllegungAusgelassen } from "./datei-stilllegung.ts";
import { dateiNachVonHand, letzterEintragVonHand, type VonHandAusgelassen } from "./datei-von-hand.ts";
import { futureDateHint } from "./import-hinweis.ts";
import { today } from "../../today.ts";

/** Eine CSV, die keiner bekannten Bank gehört; die Seite bietet dann die Spaltenzuordnung an (#1275) */
export class UnbekannteCsvError extends BankError {}

export interface ImportResult {
  accountId: string;
  accountName: string;
  added: number;
  skipped: number;
  /** Zeitraum des Auszugs, für den Bezug im Abrufprotokoll (#2874) */
  periodFrom: string | null;
  periodTo: string | null;
  abrufAusgelassen?: AbrufAusgelassen;
  /** Umsätze der Datei bis zum letzten von Hand eingetragenen Tag (#1867), nicht übernommen */
  vonHandAusgelassen?: VonHandAusgelassen;
  /** Umsätze der Datei nach dem letzten Tag eines stillgelegten Kontos (#2899), nicht übernommen */
  stilllegungAusgelassen?: StilllegungAusgelassen;
  warnings: string[];
  gap: string | null;
  /** Meldung, wenn im Zeitraum schon Umsätze aus einem anderen Dateiformat liegen (#632) */
  quelle: string | null;
}

/**
 * Importiert eine Kontoauszugsdatei. Bereits vorhandene Umsätze (gleicher Hash) werden übersprungen,
 * eine Lücke zum vorigen Import wird gemeldet.
 */
export async function importStatement(
  actor: string,
  file: { bytes: Uint8Array; filename: string },
  accountId: string | null,
  stichtagModus: DateiStichtagModus = "ueberspringen",
): Promise<ImportResult> {
  let statement;
  try {
    statement = parseStatement(file.bytes, file.filename, { rateFor: await exchangeRateLookup() });
  } catch (error) {
    if (error instanceof StatementParseError) throw new BankError(`${file.filename}: ${error.message}`);
    throw error;
  }
  const hinweis = futureDateHint(statement.transactions, today());
  if (hinweis) statement = { ...statement, warnings: [...statement.warnings, hinweis] };
  const ergebnis = await withActor(actor, (tx) =>
    storeStatement(tx, statement, { filename: file.filename, sha256: sha256Of(file.bytes) }, accountId, stichtagModus),
  );
  if (ergebnis.added > 0) await zuordnenNachImport();
  return ergebnis;
}

/**
 * Speichert einen Kontoauszug, egal ob aus einer Datei oder vom automatischen Abruf. Ohne `accountId`
 * wird das Konto über die IBAN gefunden oder angelegt.
 */
export async function storeStatement(
  tx: Tx,
  eingang: ParsedStatement,
  source: { filename: string; sha256: string; csvMapping?: BankCsvMapping; amazonReportId?: string },
  accountId: string | null,
  stichtagModus?: DateiStichtagModus,
): Promise<ImportResult> {
  const account = await lockStatementAccount(tx, eingang, source.filename, accountId);
  const original = await vortragEinordnen(tx, account.id, eingang);
  const stichtag = stichtagModus === "ueberspringen" ? await stichtagAmKonto(tx, account.id) : null;
  const teil = stichtag ? dateiVorAbruf(original, stichtag) : null;
  const vorAbruf = teil?.statement ?? original;
  // Jede Quelle (Datei, Abruf, Amazon, Store-Bericht) beginnt nach dem letzten Umsatz von Hand (#2914). Die Auszahlung eines
  // Stores ist keine Quelle: Haben legt sie selbst zu einem Bankeingang an, auch wenn danach schon von Hand eingetragen ist.
  const letzterEintrag = eingang.format === "store-payout" ? null : await letzterEintragVonHand(tx, account.id);
  const handTeil = letzterEintrag ? dateiNachVonHand(vorAbruf, letzterEintrag) : null;
  const nachHand = handTeil?.statement ?? vorAbruf;
  const stillTeil = account.closedOn ? dateiBisStilllegung(nachHand, account.closedOn) : null;
  const statement = stillTeil?.statement ?? nachHand;
  // Nur gesetzte Hinweise, damit das Ergebnis ohne Kürzung keine leeren Felder trägt
  const ausgelassen = Object.fromEntries(
    Object.entries({
      abrufAusgelassen: teil?.abrufAusgelassen,
      vonHandAusgelassen: handTeil?.vonHandAusgelassen,
      stilllegungAusgelassen: stillTeil?.stilllegungAusgelassen,
    }).filter(([, wert]) => wert),
  ) as Pick<ImportResult, "abrufAusgelassen" | "vonHandAusgelassen" | "stilllegungAusgelassen">;
  // Eine Amazon-Abrechnung ohne neue Zeilen bekommt trotzdem ihren Import und ihr Protokoll, sonst lädt der Abruf sie immer wieder
  if ((teil || handTeil || stillTeil) && !statement.transactions.length && statement.format !== "amazon-settlement") {
    return {
      accountId: account.id,
      accountName: account.name,
      added: 0,
      skipped: 0,
      periodFrom: statement.periodFrom ?? null,
      periodTo: statement.periodTo ?? null,
      warnings: statement.warnings,
      gap: null,
      quelle: null,
      ...ausgelassen,
    };
  }
  const continuity = await statementContinuity(tx, account.id, statement);
  const transactions = withDedupHashes(statement.transactions);
  const known = await knownHashes(
    tx,
    account.id,
    transactions.map((t) => t.dedupHash),
  );
  const paypal = statement.format === "paypal-csv" ? await paypalDateiabgleich(tx, account.id, transactions, "datei") : new Map();
  const planned =
    statement.format === "paypal-csv"
      ? await paypalDateizeilen(tx, account.id, transactions, known, paypal)
      : { fresh: transactions.filter((row) => !known.has(row.dedupHash)), observedIds: [], paypalMatches: new Map<string, string[]>() };
  const { fresh } = planned;
  const vortag = statement.format === "fints" ? await vortagspaare(tx, account.id, transactions, fresh) : [];
  const fromEnableBanking = statement.format === "enablebanking";
  const scanDays = fromEnableBanking ? [...new Set(fresh.map((row) => row.bookingDate))] : [];
  const observed = await lockImportObservations(tx, account.id, scanDays, {
    ids: planned.observedIds,
    hashes: fromEnableBanking ? transactions.filter((row) => known.has(row.dedupHash)) : [],
    alsoLock: [...planned.paypalMatches.values()].flat(),
  });
  const { importId, transactionIds } = await insertStatement(tx, account.id, statement, source, fresh, transactions.length - fresh.length);
  for (const [hash, originals] of planned.paypalMatches) {
    const id = transactionIds.get(hash);
    if (id) await paypalVerdachtSpeichern(tx, id, originals);
  }
  await vortagsverdacht(tx, vortag, transactionIds);
  await recordImportObservations(tx, importId, observed);
  // Protokoll der Amazon-Abrechnungen (#1947): jede übernommene Abrechnung, aus Datei oder Abruf
  if (statement.format === "amazon-settlement") {
    await protokolliereAmazonUebernahme(tx, statement, { accountId: account.id, importId, reportId: source.amazonReportId ?? null });
  }
  // Ohne Quellenbindung ist auch eine innerhalb des Abrufs eindeutige Referenz kein Beleg über mehrere Abrufe.
  await recordDuplicateCandidates(tx, account.id, scanDays, new Set(transactionIds.values()), new Set());
  const result = await statementResult(tx, account, statement, continuity, fresh.length, transactions);
  return { ...result, ...ausgelassen };
}

/** Konto finden, Saldenfolge zum vorigen Import prüfen und das Konto sperren, damit parallele Importe nichts doppelt anlegen */
export async function prepareStatement(tx: Tx, statement: ParsedStatement, filename: string, accountId: string | null) {
  const account = await lockStatementAccount(tx, statement, filename, accountId);
  abrufNachStilllegungAblehnen(statement, account);
  return { account, continuity: await statementContinuity(tx, account.id, statement) };
}

async function lockStatementAccount(tx: Tx, statement: ParsedStatement, filename: string, accountId: string | null) {
  const account = await importAccount(tx, statement, filename, accountId);
  const [locked] = await tx
    .select({ excludedAt: schema.bankAccounts.excludedAt, closedOn: schema.bankAccounts.closedOn })
    .from(schema.bankAccounts)
    .where(eq(schema.bankAccounts.id, account.id))
    .for("update");
  if (!locked || locked.excludedAt) throw new BankError("Das Konto ist ausgeschlossen oder nicht mehr vorhanden.");
  // Der letzte Tag aus der gesperrten Zeile: Ein Stilllegen, das gerade durchging, gilt schon
  return { ...account, closedOn: locked.closedOn };
}

async function statementContinuity(tx: Tx, accountId: string, statement: ParsedStatement) {
  // Voriger Import ist der, der zuletzt endet, unter denen, die spätestens mit der neuen Datei beginnen. Reicht er
  // in den neuen Zeitraum hinein, steht sein Endsaldo mitten darin, und checkBalanceContinuity meldet die
  // Überschneidung statt einer Lücke. Ein später beginnender Import sagt über den Anfangssaldo nichts. Ein leerer
  // Auszug mit Kontostand hat keinen Anfang, aber ein Ende; er beginnt und endet mit seinem Enddatum.
  const nextStart = statement.periodFrom ?? statement.periodTo;
  const [previous] = await tx
    .select({ closingBalance: schema.bankImports.closingBalance, periodTo: schema.bankImports.periodTo })
    .from(schema.bankImports)
    .where(
      and(
        eq(schema.bankImports.bankAccountId, accountId),
        echterImport,
        nextStart ? lte(sql`coalesce(${schema.bankImports.periodFrom}, ${schema.bankImports.periodTo})`, nextStart) : sql`true`,
      ),
    )
    .orderBy(desc(schema.bankImports.periodTo), desc(schema.bankImports.createdAt))
    .limit(1);
  return checkBalanceContinuity(previous ? { closingBalance: previous.closingBalance ?? undefined, periodTo: previous.periodTo ?? undefined } : null, {
    openingBalance: statement.openingBalance,
    periodFrom: statement.periodFrom,
    periodTo: statement.periodTo,
  });
}

/** Dubletten-Hashes, die das Konto schon hat */
export async function knownHashes(tx: Tx, accountId: string, hashes: string[]): Promise<Set<string>> {
  if (hashes.length === 0) return new Set();
  const rows = await tx
    .select({ hash: schema.bankTransactions.dedupHash })
    .from(schema.bankTransactions)
    .where(and(eq(schema.bankTransactions.bankAccountId, accountId), inArray(schema.bankTransactions.dedupHash, hashes)));
  return new Set(rows.map((r) => r.hash));
}

/** Importprotokoll und neue Umsätze schreiben; liefert die Kennung des Imports und je Dubletten-Hash den neuen Umsatz */
export async function insertStatement(
  tx: Tx,
  accountId: string,
  statement: ParsedStatement,
  source: { filename: string; sha256: string; csvMapping?: BankCsvMapping },
  fresh: (ParsedTransaction & { dedupHash: string })[],
  skipped: number,
): Promise<{ importId: string; transactionIds: Map<string, string> }> {
  const [imported] = await tx
    .insert(schema.bankImports)
    .values({
      bankAccountId: accountId,
      filename: source.filename.slice(0, 200),
      sha256: source.sha256,
      format: statement.format,
      periodFrom: statement.periodFrom ?? null,
      periodTo: statement.periodTo ?? null,
      openingBalance: statement.openingBalance ?? null,
      closingBalance: statement.closingBalance ?? null,
      added: fresh.length,
      skipped,
      warnings: statement.warnings,
      csvMapping: source.csvMapping ?? null,
    })
    .returning();
  const transactionIds = new Map<string, string>();
  if (fresh.length > 0) {
    const rows = await tx
      .insert(schema.bankTransactions)
      .values(
        fresh.map((t) => ({
          bankAccountId: accountId,
          importId: imported!.id,
          bookingDate: t.bookingDate,
          valueDate: t.valueDate ?? null,
          amount: t.amount,
          currency: t.currency,
          counterpartyName: t.counterpartyName,
          counterpartyIban: t.counterpartyIban ? normalizeIban(t.counterpartyIban) : null,
          purpose: t.purpose,
          type: t.type ?? null,
          bankReference: t.bankReference ?? null,
          endToEndId: t.endToEndId ?? null,
          dedupHash: t.dedupHash,
        })),
      )
      .returning({ id: schema.bankTransactions.id, hash: schema.bankTransactions.dedupHash });
    for (const r of rows) transactionIds.set(r.hash, r.id);
  }
  return { importId: imported!.id, transactionIds };
}

/** Ergebnis eines gespeicherten Auszugs für die Oberfläche */
export async function statementResult(
  tx: Tx,
  account: { id: string; name: string },
  statement: ParsedStatement,
  continuity: { ok: boolean; message?: string; hinweis?: string },
  added: number,
  transactions: (ParsedTransaction & { dedupHash: string })[],
): Promise<ImportResult> {
  return {
    accountId: account.id,
    accountName: account.name,
    added,
    skipped: transactions.length - added,
    periodFrom: statement.periodFrom ?? null,
    periodTo: statement.periodTo ?? null,
    warnings: [...statement.warnings, ...(continuity.hinweis ? [continuity.hinweis] : [])],
    gap: continuity.ok ? null : (continuity.message ?? "Lücke zum vorigen Import"),
    quelle: await quellenHinweis(tx, account.id, statement.format, added, statement.periodFrom, statement.periodTo, transactions),
  };
}
