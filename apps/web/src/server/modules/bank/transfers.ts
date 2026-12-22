// Geldtransit zwischen eigenen Konten und Auszahlungen der Zahlungsdienstleister
import { gbrPartnerForPosting, gbrPartnerNumberSchema } from "../stammdaten/index.ts";
import { insertAllocation } from "./settlement-store.ts";
import { reassignmentSource } from "./allocation-reassignment.ts";
import { BankError } from "./bank-error.ts";
import {
  amazonAusgleichMarktplatz,
  providerMatcher,
  type ProviderMatcher,
  directPosting,
  directBookingText,
  findTransferCounterpart,
  freieGegenbuchungFehler,
  type PaymentProvider,
  payoutKey,
  aufKontoAngeboten,
  privatKontoPosting,
} from "@haben/core";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { openBooks, post } from "../buchhaltung/index.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { bankDuplicateProposalEligibleSql, bankNotPrivateMarkedSql, bankOpenAmountSql as openAmountSql } from "../../db/bank-open.ts";
import { onLedger, PRIVAT_NICHT_BUCHBAR } from "./allocation.ts";
import { lockTransactions } from "./payment-booking.ts";

/**
 * Ganz offene Gegenbuchung eines Geldtransits auf einem der anderen Konten (± 5 Tage, gleicher Betrag), deren Gegenkonto
 * das Ausgangskonto ist (sourceIban) bzw. die vom Dienstleister kommt (fromProvider)
 */
export async function transferCounterpart(
  tx: { id: string; bookingDate: string; amount: number },
  sourceIban: string | null,
  accountIds: string[],
  fromProvider: ProviderMatcher | null,
  strictProvider = false,
) {
  if (accountIds.length === 0) return null;
  const rows = await db
    .select({
      id: schema.bankTransactions.id,
      bookingDate: schema.bankTransactions.bookingDate,
      amount: schema.bankTransactions.amount,
      counterpartyName: schema.bankTransactions.counterpartyName,
      counterpartyIban: schema.bankTransactions.counterpartyIban,
      purpose: schema.bankTransactions.purpose,
      open: openAmountSql.mapWith(Number),
      kontoZweck: schema.bankAccounts.purpose,
    })
    .from(schema.bankTransactions)
    .innerJoin(schema.bankAccounts, eq(schema.bankTransactions.bankAccountId, schema.bankAccounts.id))
    .where(
      and(
        inArray(schema.bankTransactions.bankAccountId, accountIds),
        eq(schema.bankTransactions.amount, -tx.amount),
        sql`${schema.bankTransactions.bookingDate} between ${tx.bookingDate}::date - 5 and ${tx.bookingDate}::date + 5`,
        bankDuplicateProposalEligibleSql,
      ),
    );
  const match = findTransferCounterpart(tx, sourceIban, rows, fromProvider, strictProvider);
  return match
    ? {
        id: match.id,
        bookingDate: match.bookingDate,
        amount: match.amount,
        counterpartyName: match.counterpartyName,
        ...(match.kontoZweck === "privat" && { privat: true }),
      }
    : null;
}

export type TransferCounterpart = { id: string; bookingDate: string; amount: number; counterpartyName: string; payoutIds?: string[]; privat?: boolean };

/** Teile von Auszahlungen (Referenz „payout-…|“) in den Konten der Dienstleister, ± 10 Tage um den Eingang */
export async function payoutCandidates(accountIds: string[], bookingDate: string) {
  return db
    .select({
      id: schema.bankTransactions.id,
      bookingDate: schema.bankTransactions.bookingDate,
      amount: schema.bankTransactions.amount,
      counterpartyName: schema.bankTransactions.counterpartyName,
      bankReference: schema.bankTransactions.bankReference,
      // Die Zeile bleibt Teil der Gruppe. Mit einem Verdacht ist die ganze Auszahlung kein Vorschlag.
      open: sql<number>`case when ${bankDuplicateProposalEligibleSql} then ${openAmountSql} else 0 end`.mapWith(Number),
    })
    .from(schema.bankTransactions)
    .where(
      and(
        inArray(schema.bankTransactions.bankAccountId, accountIds),
        sql`${schema.bankTransactions.bankReference} like 'payout-%|%'`,
        sql`${schema.bankTransactions.bookingDate} between ${bookingDate}::date - 10 and ${bookingDate}::date + 10`,
      ),
    );
}

export type FreieGegenbuchung = {
  id: string;
  bookingDate: string;
  amount: number;
  counterpartyName: string;
  purpose: string;
  kontoName: string;
  privat?: boolean;
};

/**
 * Umsätze auf anderen eigenen Konten, die die Person selbst als Gegenbuchung eines Geldtransits wählen kann (#2094): gleicher
 * Betrag mit umgekehrtem Vorzeichen, höchstens fünf Tage, beide ganz offen und ein Zahlungsdienstleister auf einer Seite
 * (`freieGegenbuchungFehler`). Die zeitlich nächsten zuerst. Leer, wenn der Umsatz selbst nicht ganz offen ist.
 */
export async function freieGegenbuchungen(transactionId: string): Promise<FreieGegenbuchung[]> {
  const [self] = await db
    .select({
      bankAccountId: schema.bankTransactions.bankAccountId,
      bookingDate: schema.bankTransactions.bookingDate,
      amount: schema.bankTransactions.amount,
      open: openAmountSql.mapWith(Number),
      provider: schema.bankAccounts.provider,
    })
    .from(schema.bankTransactions)
    .innerJoin(schema.bankAccounts, eq(schema.bankTransactions.bankAccountId, schema.bankAccounts.id))
    .where(and(eq(schema.bankTransactions.id, transactionId), isNull(schema.bankAccounts.excludedAt), bankNotPrivateMarkedSql));
  if (!self || self.open !== self.amount) return [];
  const rows = await db
    .select({
      id: schema.bankTransactions.id,
      bankAccountId: schema.bankTransactions.bankAccountId,
      bookingDate: schema.bankTransactions.bookingDate,
      amount: schema.bankTransactions.amount,
      counterpartyName: schema.bankTransactions.counterpartyName,
      purpose: schema.bankTransactions.purpose,
      open: openAmountSql.mapWith(Number),
      provider: schema.bankAccounts.provider,
      kontoName: schema.bankAccounts.name,
      kontoZweck: schema.bankAccounts.purpose,
    })
    .from(schema.bankTransactions)
    .innerJoin(schema.bankAccounts, eq(schema.bankTransactions.bankAccountId, schema.bankAccounts.id))
    .where(
      and(
        sql`${schema.bankTransactions.bankAccountId} <> ${self.bankAccountId}`,
        eq(schema.bankTransactions.amount, -self.amount),
        isNull(schema.bankAccounts.excludedAt),
        bankNotPrivateMarkedSql,
        sql`${schema.bankTransactions.bookingDate} between ${self.bookingDate}::date - 5 and ${self.bookingDate}::date + 5`,
        bankDuplicateProposalEligibleSql,
      ),
    );
  const dayDistance = (date: string) => Math.abs(Date.parse(date) - Date.parse(self.bookingDate));
  return rows
    .filter((row) => freieGegenbuchungFehler(freieSeite(self), freieSeite(row)) === null)
    .sort((a, b) => dayDistance(a.bookingDate) - dayDistance(b.bookingDate) || a.id.localeCompare(b.id))
    .slice(0, 20)
    .map((row) => ({
      id: row.id,
      bookingDate: row.bookingDate,
      amount: row.amount,
      counterpartyName: row.counterpartyName,
      purpose: row.purpose,
      kontoName: row.kontoName,
      ...(row.kontoZweck === "privat" && { privat: true }),
    }));
}

const freieSeite = (row: { bankAccountId: string; bookingDate: string; amount: number; open: number; provider: string | null }) => ({
  bankAccountId: row.bankAccountId,
  bookingDate: row.bookingDate,
  amount: row.amount,
  open: row.open,
  dienstleister: !!row.provider,
});

export const transferSchema = z.object({
  transactionId: z.uuid(),
  counterpartId: z.uuid(),
  partnerNumber: gbrPartnerNumberSchema.optional(),
  /** Weitere Teile derselben Auszahlung im Konto des Dienstleisters (Shopify Payments: ein Teil je Transaktion) */
  payoutIds: z.array(z.uuid()).max(1000).optional(),
  /**
   * Die Person hat die Gegenbuchung selbst gewählt (#2094): Die Prüfung der Gegenpartei entfällt, nötig ist ein
   * Zahlungsdienstleister auf einer Seite. Betrag, fünf Tage und „ganz offen“ gelten weiter.
   */
  freeChoice: z.boolean().optional(),
});

/**
 * Geldtransit zwischen zwei eigenen Konten: beide Umsätze (gleicher Betrag, umgekehrtes Vorzeichen) in einem
 * Schritt über das Geldtransitkonto buchen. Auf dem Geldtransitkonto heben sich beide Seiten auf.
 */
export async function allocateTransfer(actor: string, input: z.infer<typeof transferSchema>): Promise<void> {
  await withActor(actor, (tx) => allocateTransferIn(tx, input));
}

type TransferSeite = Parameters<typeof freieSeite>[0] & {
  provider: PaymentProvider | null;
  marketplace: string | null;
  counterpartyName: string;
  counterpartyIban: string | null;
  text: string;
  accountIban: string | null;
};

/**
 * Passen die beiden Seiten zueinander? Mit freier Wahl (#2094) prüft nur `freieGegenbuchungFehler`; bei einem Ausgleich
 * zwischen zwei Amazon-Marktplätzen (#3659) verweisen beide Seiten auf den jeweiligen Gegenmarktplatz; sonst muss bei einem
 * Zahlungsdienstleister die Bankseite ihn nennen, zwischen Bankkonten das Gegenkonto das andere Konto.
 */
function gegenseitePruefen(first: TransferSeite, second: TransferSeite, umsaetze: number, freeChoice: boolean) {
  if (freeChoice) {
    // Teile einer Auszahlung kommen nur aus dem Vorschlag; die freie Wahl verbindet genau zwei Umsätze
    if (umsaetze !== 2) throw new BankError("Die freie Wahl verbindet genau zwei Umsätze, keine Teile einer Auszahlung.");
    const fehler = freieGegenbuchungFehler(freieSeite(first), freieSeite(second));
    if (fehler) throw new BankError(fehler);
    return;
  }
  if (first.provider === "amazon" && second.provider === "amazon") {
    const zeigtAuf = (a: TransferSeite, b: TransferSeite) =>
      b.marketplace !== null && amazonAusgleichMarktplatz(a.text)?.toLowerCase() === b.marketplace.toLowerCase();
    if (!zeigtAuf(first, second) || !zeigtAuf(second, first)) {
      throw new BankError("Die beiden Amazon-Umsätze verweisen nicht auf den jeweils anderen Marktplatz.");
    }
    return;
  }
  const provider = [first, second].find((r) => r.provider);
  if (provider) {
    // Zahlungsdienstleister ohne IBAN: die Bankseite muss ihn nennen (Auszahlung von PayPal), als Gegenpartei oder,
    // beim App Store, im Verwendungszweck
    const bankSide = provider === first ? second : first;
    if (bankSide.provider || !providerMatcher(provider)?.({ counterpartyName: bankSide.counterpartyName, purpose: bankSide.text })) {
      throw new BankError("Auf dem Bankkonto ist nicht der Zahlungsdienstleister die Gegenpartei.");
    }
    return;
  }
  // Nennt eine Seite ein Gegenkonto, muss es das andere eigene Konto sein, und mindestens eine muss es nennen;
  // sonst ist es eine fremde Zahlung über denselben Betrag (Erstattung, Kunde)
  const pointsTo = (a: TransferSeite, b: TransferSeite) => a.counterpartyIban === b.accountIban;
  const named = [first, second].filter((r) => r.counterpartyIban);
  if (named.length === 0 || (first.counterpartyIban && !pointsTo(first, second)) || (second.counterpartyIban && !pointsTo(second, first))) {
    throw new BankError("Die beiden Umsätze nennen nicht das jeweils andere Konto als Gegenkonto.");
  }
}

/** Geldtransit in der Transaktion des Aufrufers (etwa nach dem Anlegen der Auszahlung eines App-Stores) */
export async function allocateTransferIn(tx: Tx, input: z.infer<typeof transferSchema>): Promise<void> {
  {
    const company = await openBooks(tx);
    const ids = [...new Set([input.transactionId, input.counterpartId, ...(input.payoutIds ?? [])])];
    // Nur die Umsätze sperren, nicht über den Join auch ihre Konten: Ein Abruf sperrt das Konto vor den Umsätzen
    await lockTransactions(tx, ids);
    const rows = await tx
      .select({
        id: schema.bankTransactions.id,
        bankAccountId: schema.bankTransactions.bankAccountId,
        amount: schema.bankTransactions.amount,
        bookingDate: schema.bankTransactions.bookingDate,
        counterpartyName: schema.bankTransactions.counterpartyName,
        counterpartyIban: schema.bankTransactions.counterpartyIban,
        text: schema.bankTransactions.purpose,
        bankReference: schema.bankTransactions.bankReference,
        accountIban: schema.bankAccounts.iban,
        provider: schema.bankAccounts.provider,
        marketplace: schema.bankAccounts.marketplace,
        ledgerIndex: schema.bankAccounts.ledgerIndex,
        bankLedgerIndex: schema.bankAccounts.bankLedgerIndex,
        purpose: schema.bankAccounts.purpose,
        excludedAt: schema.bankAccounts.excludedAt,
        open: openAmountSql.mapWith(Number),
      })
      .from(schema.bankTransactions)
      .innerJoin(schema.bankAccounts, eq(schema.bankAccounts.id, schema.bankTransactions.bankAccountId))
      .where(inArray(schema.bankTransactions.id, ids))
      .orderBy(asc(schema.bankTransactions.id));
    if (rows.length !== ids.length) throw new BankError("Umsatz nicht gefunden.");
    if (rows.some((r) => r.excludedAt)) throw new BankError("Ein Umsatz liegt auf einem ausgeschlossenen Konto.");
    if (rows.some((r) => r.open !== r.amount)) throw new BankError("Beide Umsätze müssen noch ganz offen sein.");
    // Zwei Seiten: der gewählte Umsatz und die Gegenbuchung; mehrere Umsätze nur als Teile einer Auszahlung
    const sides = [...new Set(rows.map((r) => r.bankAccountId))].map((account) => rows.filter((r) => r.bankAccountId === account));
    if (sides.length !== 2) throw new BankError("Ein Geldtransit verbindet zwei verschiedene Konten.");
    if (rows.reduce((s, r) => s + r.amount, 0) !== 0) throw new BankError("Die beiden Umsätze haben nicht denselben Betrag mit umgekehrtem Vorzeichen.");
    const parts = sides.find((side) => side.length > 1);
    if (parts) {
      const key = payoutKey(parts[0]!.bankReference);
      if (!parts[0]!.provider || !key || parts.some((p) => payoutKey(p.bankReference) !== key) || sides.some((side) => side !== parts && side.length > 1)) {
        throw new BankError("Mehrere Umsätze lassen sich nur als Teile derselben Auszahlung eines Zahlungsdienstleisters verbinden.");
      }
    }
    const [first, second] = sides.map((side) => side[0]!);
    if (!first || !second) throw new BankError("Umsatz nicht gefunden.");
    // Auf einem privaten Konto steht an der Stelle der Bank die Privatentnahme (§ 4 Abs. 1 Satz 2 EStG, #2461): Das gilt
    // für die Auszahlung eines Zahlungsdienstleisters, die den Eingang dort ausgleicht. Ein Übertrag zwischen Geschäfts-
    // und Privatkonto bleibt abgelehnt, dort bucht Haben „Privat“ auf dem Geschäftskonto (#873).
    const privateSide = [first, second].find((r) => !aufKontoAngeboten("geldtransit", r.purpose));
    if (privateSide && !(privateSide === first ? second : first).provider) throw new BankError(PRIVAT_NICHT_BUCHBAR);
    gegenseitePruefen(first, second, rows.length, input.freeChoice ?? false);
    const partner = await gbrPartnerForPosting(tx, company.rechtsform === "gbr" && !!privateSide, input.partnerNumber);
    for (const bank of rows) {
      const source = await reassignmentSource(tx, bank.id, bank.amount);
      const [allocation] = await insertAllocation(tx, {
        transactionId: bank.id,
        kind: "geldtransit",
        amount: bank.amount,
        date: source?.date,
        reassignsId: source?.id,
      });
      const lines = directPosting("geldtransit", bank.amount, company.kontenrahmen, company.rechtsform);
      await post(tx, company, {
        date: source?.date ?? bank.bookingDate,
        description: directBookingText("geldtransit", company.rechtsform, bank.counterpartyName),
        sourceType: "allocation",
        sourceId: allocation!.id,
        gbrPartnerNumber: bank.purpose === "privat" ? partner : null,
        // Auf dem privaten Konto bucht die Gegenzeile gegen Entnahme bzw. Einlage statt gegen die Bank (#2461)
        lines: onLedger(
          bank.purpose === "privat" ? privatKontoPosting(lines, bank.amount, company.kontenrahmen, company.rechtsform) : lines,
          company.kontenrahmen,
          bank,
        ),
      });
    }
  }
}
