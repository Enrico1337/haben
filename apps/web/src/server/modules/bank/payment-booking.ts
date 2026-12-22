// Umsatz sperren und Zahlungen auf Rechnung oder Beleg prüfen und buchen

import { BankError } from "./bank-error.ts";
import {
  documentOpen,
  documentPaymentPosting,
  formatEuro,
  invoiceOpen,
  invoicePaymentPosting,
  advancePaymentDateProblem,
  type DirektKategorie,
  type PostingLine,
  type Steuerart,
  type SteuerPosten,
  type DarlehenTeil,
  type Kontenrahmen,
  type TaxShare,
} from "@haben/core";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { openBooks } from "../buchhaltung/index.ts";
import { schema, type Tx } from "../../db/index.ts";
import { bankOpenAmountSql as openAmountSql } from "../../db/bank-open.ts";
import {
  invoicePaymentPostingMode,
  invoiceTotalsById,
  lockInvoice,
  lockInvoices,
  paperCancellationIds,
  paymentProcedure,
  zeilenZurRechnung,
} from "../rechnungen/index.ts";
import { setContactIbanIfEmpty } from "../stammdaten/index.ts";
import { belegTotals } from "../umsatzsteuer/index.ts";
import { vorsteuerAusgleich } from "./vorsteuer-ausgleich.ts";
import { invoiceTaxSharesWithKost1, settledOn } from "./settled-amounts.ts";

/** Ein stornierter Beleg (#237) ist erledigt: keine Zahlung, kein Skonto, keine Kursdifferenz mehr */
export async function assertNotCancelled(tx: Tx, documentId: string): Promise<void> {
  const [cancelled] = await tx
    .select({ id: schema.documentCancellations.id })
    .from(schema.documentCancellations)
    .where(eq(schema.documentCancellations.documentId, documentId));
  if (cancelled) throw new BankError("Der Beleg ist storniert.");
}

/**
 * Sperrt Umsätze gemeinsam und nach ID, wie Abrufe, Verrechnung und Dublettenprüfung. Vor dem ersten Schreiben aufrufen:
 * Ab da hält die Transaktion das Änderungsprotokoll, und ein später gesperrter Umsatz ergäbe einen Deadlock mit einem
 * Abruf, der ihn hält und auf das Protokoll wartet. Nach dem Warten sehen Unterabfragen erst in der nächsten
 * Anweisung den neuen Stand (PostgreSQL 19, § 13.2.1 Read Committed).
 */
export async function lockTransactions(tx: Tx, ids: readonly string[]): Promise<void> {
  const t = schema.bankTransactions;
  await tx
    .select({ id: t.id })
    .from(t)
    .where(inArray(t.id, [...ids]))
    .orderBy(asc(t.id))
    .for("update");
}

type PaymentTarget = {
  kind: string;
  invoiceId?: string | null;
  documentId?: string | null;
  counterpartyIban?: string | null;
  vatReturnId?: string | null;
  loanId?: string | null;
  overpaymentId?: string | null;
};

type TargetTable = typeof schema.documents | typeof schema.vatReturns | typeof schema.loans | typeof schema.allocations;

async function lockTargetRows(tx: Tx, table: TargetTable, ids: string[]): Promise<void> {
  if (ids.length) await tx.select({ id: table.id }).from(table).where(inArray(table.id, ids)).orderBy(asc(table.id)).for("update");
}

/**
 * Nach den Umsätzen, vor dem ersten Schreiben: Auch die letzte Teilzahlung darf mit gesperrtem Protokoll
 * auf kein neues Ziel mehr warten. Die Sperrfolge hängt nicht von der Reihenfolge der Buchungen ab.
 */
export async function lockPaymentTargets(tx: Tx, targets: readonly PaymentTarget[]): Promise<void> {
  const ids = (key: "documentId" | "invoiceId" | "vatReturnId" | "loanId" | "overpaymentId") => targets.flatMap((t) => (t[key] ? [t[key]] : []));
  await lockTargetRows(tx, schema.documents, ids("documentId"));
  await lockInvoices(tx, ids("invoiceId"));
  // invoiceBooking ergänzt am Kontakt eine fehlende IBAN. Ob sie fehlt, kann sich bis zum UPDATE ändern.
  // Deshalb bei Umsätzen mit IBAN die Kontakte der Rechnungen in fester Reihenfolge vor dem Protokoll sperren.
  const mitIban = targets.flatMap((t) => (t.kind === "invoice" && t.invoiceId && t.counterpartyIban ? [t.invoiceId] : []));
  if (mitIban.length) {
    const i = schema.invoices;
    const c = schema.contacts;
    const contacts = tx.select({ id: i.contactId }).from(i).where(inArray(i.id, mitIban));
    await tx.select({ id: c.id }).from(c).where(inArray(c.id, contacts)).orderBy(asc(c.id)).for("no key update");
  }
  await lockTargetRows(tx, schema.vatReturns, ids("vatReturnId"));
  await lockTargetRows(tx, schema.loans, ids("loanId"));
  await lockTargetRows(tx, schema.allocations, ids("overpaymentId"));
}

/**
 * Sperrt den Umsatz für die Dauer der Zuordnung: Zwei gleichzeitige Zuordnungen sähen sonst denselben offenen Teil. Erst
 * sperren, dann lesen: Ändert jemand gleichzeitig das Sachkonto des Kontos (#1853), wartet die Sperre auf diese Änderung
 * (Trigger bank_accounts_geldkonto_fest), und erst die zweite Abfrage sieht das Konto, auf das jetzt gebucht wird.
 */
export async function lockTransaction(tx: Tx, id: string) {
  await lockTransactions(tx, [id]);
  const vorgabe1 = alias(schema.costCenters, "vorgabe_kost1");
  const vorgabe2 = alias(schema.costCenters, "vorgabe_kost2");
  const [bank] = await tx
    .select({
      id: schema.bankTransactions.id,
      amount: schema.bankTransactions.amount,
      bookingDate: schema.bankTransactions.bookingDate,
      counterpartyName: schema.bankTransactions.counterpartyName,
      counterpartyIban: schema.bankTransactions.counterpartyIban,
      ledgerIndex: schema.bankAccounts.ledgerIndex,
      bankLedgerIndex: schema.bankAccounts.bankLedgerIndex,
      purpose: schema.bankAccounts.purpose,
      standardKost1Id: vorgabe1.id,
      standardKost1: vorgabe1.code,
      standardKost2: vorgabe2.code,
      open: openAmountSql.mapWith(Number),
    })
    .from(schema.bankTransactions)
    .innerJoin(schema.bankAccounts, eq(schema.bankAccounts.id, schema.bankTransactions.bankAccountId))
    .leftJoin(vorgabe1, and(eq(vorgabe1.id, schema.bankAccounts.defaultKost1Id), eq(vorgabe1.dimension, "kost1"), isNull(vorgabe1.archivedAt)))
    .leftJoin(vorgabe2, and(eq(vorgabe2.id, schema.bankAccounts.defaultKost2Id), eq(vorgabe2.dimension, "kost2"), isNull(vorgabe2.archivedAt)))
    .where(eq(schema.bankTransactions.id, id));
  if (!bank) throw new BankError("Umsatz nicht gefunden.");
  return bank;
}

export type LockedTransaction = Awaited<ReturnType<typeof lockTransaction>>;

type GesperrteRechnung = NonNullable<Awaited<ReturnType<typeof lockInvoice>>>;

/** Zeilen und Steueranteile einer Zahlung auf eine Rechnung (bei Rücklastschrift negativ), wie Bank und Lastschrift sie buchen */
async function zahlungAufRechnung(tx: Tx, invoice: GesperrteRechnung, kontenrahmen: Kontenrahmen, amount: number) {
  const totals = (await invoiceTotalsById([invoice.id], tx)).get(invoice.id)!;
  const { shares: taxShares, kost1 } = await invoiceTaxSharesWithKost1(tx, invoice.id, totals, amount);
  const mode = await invoicePaymentPostingMode(invoice, tx);
  return {
    lines: await zeilenZurRechnung(tx, invoice, invoicePaymentPosting(totals, amount, kontenrahmen, mode, taxShares, invoice.taxTreatment, kost1)),
    taxShares,
  };
}

/**
 * Rücklastschrift (#445): Die Bank holt den eingezogenen Betrag zurück. Gebucht wie eine negative Zahlung auf die
 * Rechnung (Forderung wieder offen, bei Ist-Versteuerung die Umsatzsteuer zurück auf noch nicht fällig), höchstens bis
 * zum bezahlten Betrag; mit Bezug auf die Lastschrift, damit sie neu eingezogen werden kann.
 */
export async function returnBooking(
  tx: Tx,
  company: Awaited<ReturnType<typeof openBooks>>,
  bank: LockedTransaction,
  part: { invoiceId: string; directDebitItemId: string; amount: number },
) {
  const invoice = await lockInvoice(tx, part.invoiceId);
  if (invoice?.status !== "final" || invoice.kind !== "rechnung") throw new BankError("Rechnung nicht zuordenbar.");

  const paid = await settledOn(tx, "invoice_id", invoice.id);
  if (part.amount >= 0 || -part.amount > paid) throw new BankError(`Rechnung ${invoice.number} ist nur über ${formatEuro(paid)} bezahlt.`);
  const { lines, taxShares } = await zahlungAufRechnung(tx, invoice, company.kontenrahmen, part.amount);
  return {
    lines,
    description: `Rücklastschrift ${invoice.number} · ${bank.counterpartyName}`,
    target: { invoiceId: invoice.id, taxShares, taxSharesInvoiceId: invoice.id, directDebitItemId: part.directDebitItemId },
  };
}

/** Ziel einer Zuordnung: Rechnung, Beleg oder der Bezug einer Buchung ohne Beleg */
export type Zuordnungsziel = {
  invoiceId?: string;
  documentId?: string;
  taxShares?: TaxShare[];
  taxSharesInvoiceId?: string;
  vatReturnId?: string;
  taxType?: Steuerart;
  taxYear?: number;
  taxItem?: SteuerPosten;
  loanId?: string;
  loanPart?: DarlehenTeil;
  category?: DirektKategorie;
  taxRate?: number;
  /** Eigenes Aufwandskonto der Ausgabe (#270); leer heißt Konto der Kategorie */
  ownAccountId?: string | null;
  directDebitItemId?: string;
  /** Rückzahlung einer Überzahlung (#2333) */
  overpaymentId?: string;
} & Pick<typeof schema.allocations.$inferInsert, "serviceDate" | "taxExemption">;

/**
 * Wie eine Zahlung gebucht wird, wenn keine Person sie bestätigt: Die Zuordnung ohne Klick (auto-zuordnung.ts) ändert
 * keine Stammdaten, sonst hinterlegte jeder, der Nummer und Betrag einer Rechnung kennt, seine IBAN am Kontakt.
 */
export interface Buchungsoptionen {
  ibanAmKontakt?: boolean;
}

/**
 * Zahlung auf eine Rechnung (auch Erstattung auf ein Storno): prüft den offenen Betrag und liefert die Zeilen. Mit
 * `ibanAmKontakt` (Standard) merkt sie sich die IBAN des Zahlers am Kontakt der Rechnung, wenn dort keine steht.
 */
export async function invoiceBooking(
  tx: Tx,
  company: Awaited<ReturnType<typeof openBooks>>,
  bank: LockedTransaction,
  part: { invoiceId: string; amount: number },
  { ibanAmKontakt = true }: Buchungsoptionen = {},
): Promise<{ lines: PostingLine[]; description: string; target: Zuordnungsziel }> {
  const invoice = await lockInvoice(tx, part.invoiceId);
  if (invoice?.status !== "final") throw new BankError("Rechnung nicht zuordenbar.");
  const dateProblem = advancePaymentDateProblem(invoice, bank.bookingDate, part.amount, await paymentProcedure(invoice, tx));
  if (dateProblem) throw new BankError(dateProblem);

  const paidOn = (invoiceId: string) => settledOn(tx, "invoice_id", invoiceId);
  let open: number;
  if (invoice.kind === "storno") {
    if (!invoice.correctsId) throw new BankError("Rechnung nicht zuordenbar.");
    if ((await paperCancellationIds([invoice.id], tx)).has(invoice.id)) {
      throw new BankError("Die Leistung besteht weiter; eine Erstattung lässt sich diesem Storno nicht zuordnen.");
    }
    open = invoiceOpen({ ...invoice, paid: await paidOn(invoice.id), paidOnOriginal: await paidOn(invoice.correctsId), cancelled: false });
  } else {
    const [storno] = await tx
      .select({ id: schema.invoices.id })
      .from(schema.invoices)
      .where(and(eq(schema.invoices.correctsId, invoice.id), eq(schema.invoices.kind, "storno"), eq(schema.invoices.status, "final")));
    if (storno) throw new BankError(`Rechnung ${invoice.number} ist storniert; eine Erstattung gehört zur Stornorechnung.`);
    open = invoiceOpen({ ...invoice, paid: await paidOn(invoice.id), cancelled: false });
  }
  if (Math.sign(open) !== Math.sign(part.amount) || Math.abs(part.amount) > Math.abs(open)) {
    throw new BankError(`Rechnung ${invoice.number} ist nur noch über ${formatEuro(open)} offen.`);
  }
  const { lines, taxShares } = await zahlungAufRechnung(tx, invoice, company.kontenrahmen, part.amount);
  // IBAN des Kunden für künftige Vorschläge merken
  if (ibanAmKontakt && invoice.contactId && bank.counterpartyIban) await setContactIbanIfEmpty(tx, invoice.contactId, bank.counterpartyIban);
  return {
    lines,
    description: `Zahlung ${invoice.number} · ${bank.counterpartyName}`,
    target: { invoiceId: invoice.id, taxShares, taxSharesInvoiceId: invoice.id },
  };
}

/** Zahlung auf einen Beleg: prüft den offenen Betrag und liefert die Zeilen samt Umbuchung vom Zwischenkonto */
export async function documentBooking(
  tx: Tx,
  company: Awaited<ReturnType<typeof openBooks>>,
  part: { documentId: string; amount: number; sammel?: true },
  date: string,
): Promise<{ lines: PostingLine[]; description: string; target: Zuordnungsziel }> {
  // Sperre wie bei der Rechnung: Zwei gleichzeitige Zuordnungen könnten den Beleg sonst überzahlen
  const [doc] = await tx.select().from(schema.documents).where(eq(schema.documents.id, part.documentId)).for("update");
  if (doc?.status !== "gebucht") throw new BankError("Der Beleg muss erst gebucht sein.");
  if (doc.payment !== "bank") throw new BankError("Der Beleg ist als privat bezahlt gebucht.");
  await assertNotCancelled(tx, doc.id);
  const open = documentOpen(doc.gross, await settledOn(tx, "document_id", doc.id));
  if (!part.sammel && (Math.sign(open) !== Math.sign(part.amount) || Math.abs(part.amount) > Math.abs(open))) {
    throw new BankError(`Der Beleg ist nur noch über ${formatEuro(Math.abs(open))} offen.`);
  }
  const lines = documentPaymentPosting(part.amount, company.kontenrahmen);
  // Vorsteuer vom Zwischenkonto auf die Vorsteuer: die Zahlung einer Rechnung, deren Leistung beim Buchen noch nicht
  // ausgeführt war (#693), und die Erstattung einer Gutschrift „erstattet bereits Bezahltes“ (#786). Hat die Buchung
  // nichts auf dem Zwischenkonto, kommt nichts dazu (Altbestand, Kleinunternehmer, 0 %)
  lines.push(...(await vorsteuerAusgleich(tx, doc, await belegTotals(tx, doc), part.amount, company.kontenrahmen, date)));
  return { lines, description: `Zahlung Beleg ${doc.invoiceNumber || doc.filename} · ${doc.supplierName}`, target: { documentId: doc.id } };
}
