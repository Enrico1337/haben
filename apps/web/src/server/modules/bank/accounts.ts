// Bankkonten und Konten der Zahlungsdienstleister: anlegen, ändern, auflisten

import { BankError } from "./bank-error.ts";
import { AMAZON_MARKETPLACES, gruppiereGebuehren, isValidIban, type OwnAccount, PAYMENT_PROVIDER_KEYS } from "@haben/core";
import { and, asc, desc, eq, isNull, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { bankOpenAmountSql as openAmountSql, echterImport } from "../../db/bank-open.ts";
import { today } from "../../today.ts";
import { anfangsbestandEintragen, anfangsbestandMoeglich, anfangsbestandSchema, saldoAngaben } from "./dienstleister-saldo.ts";
import { nichtPrivat, zaehlePrivat } from "./privat-kennzeichnung.ts";
import { bankLedgerIndexSchema, freierLedgerIndex, geldkontoAendern, geldkontoFest, neuesSachkontoPruefen } from "./sachkonto.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { loadCostCenterCodes } from "../kostenstellen/index.ts";

export const normalizeIban = (iban: string) => iban.replace(/\s/g, "").toUpperCase();

const purposeSchema = z.enum(["geschaeft", "steuer", "ruecklage", "privat"]);

export const accountSchema = z.object({
  name: z.string().trim().min(1, "Name fehlt").max(100),
  purpose: purposeSchema.default("geschaeft"),
  iban: z
    .string()
    .transform(normalizeIban)
    // Wie das Zahlungskonto (bankverbindungSchema): Form und Prüfziffer nach ISO 13616. Nur der Dialog läuft über dieses
    // Schema; Import und Abruf legen Konten über accountForIban an, dort bleibt die Prüfung beim Import der Datei.
    .refine(isValidIban, "IBAN ist ungültig (Prüfziffer oder Länge)"),
  /** Eigenes Bank-Sachkonto (#1853); ohne Angabe die Bank 1200 bzw. 1800 */
  bankLedgerIndex: bankLedgerIndexSchema.default(null),
});

export async function listAccounts() {
  const accounts = await db.select().from(schema.bankAccounts).where(isNull(schema.bankAccounts.excludedAt)).orderBy(asc(schema.bankAccounts.name));
  return Promise.all(
    accounts.map(async (account) => {
      const [last] = await db
        .select({
          periodTo: schema.bankImports.periodTo,
          closingBalance: schema.bankImports.closingBalance,
          createdAt: schema.bankImports.createdAt,
          format: schema.bankImports.format,
        })
        .from(schema.bankImports)
        .where(and(eq(schema.bankImports.bankAccountId, account.id), echterImport))
        .orderBy(desc(schema.bankImports.periodTo), desc(schema.bankImports.createdAt))
        .limit(1);
      const offeneUmsaetze = and(eq(schema.bankTransactions.bankAccountId, account.id), sql`${openAmountSql} <> 0`, nichtPrivat());
      // Beim Dienstleister stehen Zahlung und Gebühr derselben Bewegung in der Liste in einer Zeile und zählen einmal
      const dienstleister = account.purpose === "zahlungsdienstleister";
      const openCount = dienstleister
        ? gruppiereGebuehren(await zeilen(offeneUmsaetze)).length
        : ((await db.select({ n: sql<number>`count(*)::int` }).from(schema.bankTransactions).where(offeneUmsaetze))[0]?.n ?? 0);
      // Umsätze, die auf einem privaten Konto nicht buchbar sind, zählen nicht als offen, sondern stehen daneben (#1088)
      const privateCount = await zaehlePrivat(account.id);
      // Ob das Konto schon Umsätze hat: der Marktplatz eines Amazon-Kontos lässt sich nur solange ändern
      const [gesamt] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.bankTransactions)
        .where(eq(schema.bankTransactions.bankAccountId, account.id));
      return {
        ...account,
        lastImport: last ?? null,
        openCount,
        privateCount,
        hasTransactions: (gesamt?.n ?? 0) > 0,
        /** Sachkonto fest (#1853): ein Umsatz ist zugeordnet oder es gibt einen Anfangsbestand */
        geldkontoFest: await geldkontoFest(db, account.id),
        /**
         * Zeilen der Liste ohne Filter, für den Zähler der Filterleiste: Eine Gebühr in der Zeile ihrer Zahlung zählt nicht.
         * Gruppiert über alle Umsätze, wie die Liste „Alle“: Eine Dublette mit derselben Referenz trennt Zahlung und Gebühr
         */
        transactionCount: dienstleister ? gruppiereGebuehren(await zeilen(eq(schema.bankTransactions.bankAccountId, account.id))).length : (gesamt?.n ?? 0),
        /** Alle Umsätze ohne Zusammenfassen von Zahlung und Gebühr: der Zähler an der Grenze der Liste, wie der Satz darunter (#1974) */
        transactionTotal: gesamt?.n ?? 0,
        /** Saldo ohne Kontostand der Bank: Anfangsbestand plus Umsätze danach (#2503, #2735) */
        ...(await saldoAngaben(account)),
        staleOpenCount: dienstleister ? await ueberfaelligeUmsaetze(account.id) : 0,
      };
    }),
  );
}

/** Umsätze für die Zähler eines Dienstleisters, gruppierbar nach Zahlung und Gebühr */
const zeilen = (where: SQL | undefined) =>
  db
    .select({
      id: schema.bankTransactions.id,
      bankAccountId: schema.bankTransactions.bankAccountId,
      bankReference: schema.bankTransactions.bankReference,
      amount: schema.bankTransactions.amount,
      open: openAmountSql.mapWith(Number),
    })
    .from(schema.bankTransactions)
    .where(where);

/** Beim Dienstleister bleibt nach zwei Wochen nichts offen, was zugeordnet werden kann; sonst fehlt eine Zuordnung */
async function ueberfaelligeUmsaetze(bankAccountId: string): Promise<number> {
  const [stale] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.bankTransactions)
    .where(
      and(
        eq(schema.bankTransactions.bankAccountId, bankAccountId),
        sql`${openAmountSql} <> 0`,
        sql`${schema.bankTransactions.bookingDate} < ${today()}::date - 14`,
      ),
    );
  return stale?.n ?? 0;
}

export async function createAccount(actor: string, input: z.input<typeof accountSchema>) {
  const data = accountSchema.parse(input);
  return withActor(actor, async (tx) => {
    const [existing] = await tx.select().from(schema.bankAccounts).where(eq(schema.bankAccounts.iban, data.iban));
    if (existing?.excludedAt)
      throw new BankError(`Das Konto ${existing.name} mit dieser IBAN ist ausgeschlossen. Bitte erst unter „Ausgeschlossene Konten“ wieder aufnehmen.`);
    if (existing) throw new BankError("Ein Konto mit dieser IBAN gibt es schon.");
    await neuesSachkontoPruefen(tx, data.purpose, data.bankLedgerIndex, (await loadCompany(tx)).kontenrahmen);
    const [created] = await tx.insert(schema.bankAccounts).values(data).returning();
    return created!;
  });
}

/** Zweck nur bei Bankkonten; ein Zahlungsdienstleister bleibt einer. Der Marktplatz lässt sich nur ändern, solange das Konto leer ist (§ Marktplatzprüfung). */
export const accountSettingsSchema = z.object({
  id: z.uuid(),
  name: accountSchema.shape.name,
  purpose: purposeSchema.optional(),
  marketplace: z.string().trim().min(1).max(40).optional(),
  /** Geldkonto (#1853): undefined lässt es; null die Bank bzw. beim Zahlungsdienstleister das Verrechnungskonto */
  bankLedgerIndex: bankLedgerIndexSchema.optional(),
  /** Stand am Ende des Stichtags, Grundlage des Saldos, wo kein Auszug ihn nennt (#2503, #2735) */
  anfangsbestand: anfangsbestandSchema.optional(),
  defaultKost1Id: z.uuid().nullish(),
  defaultKost2Id: z.uuid().nullish(),
  /** Eindeutige Zahlungseingänge ohne Klick zuordnen (auto-zuordnung.ts); undefined lässt die Einstellung */
  autoAllocationEnabled: z.boolean().optional(),
});

/** Die Automatik gibt es nur am Bankkonto: Ein Privatkonto bucht keine Rechnungen, ein Zahlungsdienstleister hat eigene Regeln */
function automatik(account: typeof schema.bankAccounts.$inferSelect, purpose: string, gewuenscht: boolean | undefined): boolean {
  const moeglich = purpose !== "privat" && purpose !== "zahlungsdienstleister";
  if (gewuenscht && !moeglich)
    throw new BankError("Eingänge automatisch zuordnen geht nur an einem Bankkonto, nicht am Privatkonto oder Zahlungsdienstleister.");
  return moeglich && (gewuenscht ?? account.autoAllocationEnabled);
}

async function kontokostenstellen(
  tx: Tx,
  account: typeof schema.bankAccounts.$inferSelect,
  { defaultKost1Id, defaultKost2Id }: z.infer<typeof accountSettingsSchema>,
) {
  if (defaultKost1Id === undefined && defaultKost2Id === undefined) return {};
  const previous = { kost1Id: account.defaultKost1Id, kost2Id: account.defaultKost2Id };
  await loadCostCenterCodes(tx, { kost1Id: defaultKost1Id, kost2Id: defaultKost2Id }, { previous });
  return { defaultKost1Id, defaultKost2Id };
}

/**
 * Name, Zweck und Sachkonto eines Kontos ändern. Name und Zweck sind nur Anzeige bzw. Vorschlag: Umsätze hängen an der ID,
 * der Import findet das Konto über die IBAN. Das Sachkonto (#1853) und den Marktplatz eines Amazon-Kontos nimmt nur ein
 * Konto an, das noch nichts gebucht bzw. keine Umsätze hat — danach bleiben sie fest, damit die Buchungen eines Kontos auf
 * einem Sachkonto stehen und kein Report in das falsche Konto läuft. Ein Konto ohne Salden im Auszug bekommt hier seinen Anfangsbestand.
 */
export async function updateAccount(actor: string, input: z.infer<typeof accountSettingsSchema>) {
  await withActor(actor, async (tx) => {
    const [account] = await tx.select().from(schema.bankAccounts).where(eq(schema.bankAccounts.id, input.id)).for("update");
    if (!account) throw new BankError("Konto nicht gefunden.");
    // Ein Zahlungsdienstleister bleibt einer (eigenes Verrechnungskonto, keine IBAN); dort ändert sich nur der Name
    const purpose = account.purpose === "zahlungsdienstleister" ? account.purpose : (input.purpose ?? account.purpose);
    let marketplace = account.marketplace;
    // Nur eine echte Änderung prüfen: das Formular sendet den Marktplatz auch unverändert mit, das Umbenennen bleibt möglich
    if (account.provider === "amazon" && input.marketplace !== undefined && input.marketplace !== account.marketplace) {
      if (!AMAZON_MARKETPLACES.includes(input.marketplace)) throw new BankError("Unbekannter Marktplatz.");
      const [belegt] = await tx
        .select({ id: schema.bankTransactions.id })
        .from(schema.bankTransactions)
        .where(eq(schema.bankTransactions.bankAccountId, input.id))
        .limit(1);
      if (belegt) throw new BankError("Der Marktplatz lässt sich nur ändern, solange das Konto keine Umsätze hat.");
      marketplace = input.marketplace;
    }
    // Ausgeschlossene Konten stehen in keiner Liste; ihr Stand zählt nirgends
    if (input.anfangsbestand && account.excludedAt) throw new BankError("Ein ausgeschlossenes Konto bekommt keinen Anfangsbestand.");
    if (input.anfangsbestand && !(await anfangsbestandMoeglich(tx, { id: account.id, purpose }))) {
      throw new BankError("Einen Anfangsbestand gibt es nur ohne Kontoauszug mit Salden und nicht beim Privatkonto.");
    }
    const geldkonto = await geldkontoAendern(tx, account, purpose, input.bankLedgerIndex, (await loadCompany(tx)).kontenrahmen);
    const kostenstellen = await kontokostenstellen(tx, account, input);
    await tx
      .update(schema.bankAccounts)
      .set({
        name: input.name,
        purpose,
        marketplace,
        autoAllocationEnabled: automatik(account, purpose, input.autoAllocationEnabled),
        ...geldkonto,
        ...kostenstellen,
      })
      .where(eq(schema.bankAccounts.id, input.id));
    // Nach dem Sachkonto: Ein Anfangsbestand macht es fest (geldkontoFest), in einem Speichern gilt beides
    if (input.anfangsbestand) await anfangsbestandEintragen(tx, actor, input.id, input.anfangsbestand);
  });
}

export const providerAccountSchema = z
  .object({
    name: z.string().trim().min(1, "Name fehlt").max(100),
    provider: z.enum(PAYMENT_PROVIDER_KEYS),
    marketplace: z.string().trim().max(40).optional(),
    /** Bank-Sachkonto statt Verrechnungskonto (#1852 in #1853); ohne Angabe das Verrechnungskonto */
    bankLedgerIndex: bankLedgerIndexSchema.default(null),
  })
  .superRefine((value, ctx) => {
    if (value.provider === "amazon") {
      if (!value.marketplace) ctx.addIssue({ code: "custom", path: ["marketplace"], message: "Bitte den Marktplatz wählen." });
      else if (!AMAZON_MARKETPLACES.includes(value.marketplace)) ctx.addIssue({ code: "custom", path: ["marketplace"], message: "Unbekannter Marktplatz." });
    } else if (value.marketplace) {
      ctx.addIssue({ code: "custom", path: ["marketplace"], message: "Ein Marktplatz gehört nur zu Amazon." });
    }
  });

export async function createProviderAccount(actor: string, input: z.input<typeof providerAccountSchema>) {
  const data = providerAccountSchema.parse(input);
  return withActor(actor, (tx) => providerKontoAnlegen(tx, data));
}

/** Legt das Konto in einer laufenden Transaktion an, etwa zusammen mit der Verbindung des Abrufs (zahlungsdienstleister/, #1729) */
export async function providerKontoAnlegen(tx: Tx, data: z.input<typeof providerAccountSchema>) {
  const bankLedgerIndex = data.bankLedgerIndex ?? null;
  await neuesSachkontoPruefen(tx, "zahlungsdienstleister", bankLedgerIndex, (await loadCompany(tx)).kontenrahmen);
  const ledgerIndex = bankLedgerIndex === null ? await freierLedgerIndex(tx) : null;
  const [created] = await tx
    .insert(schema.bankAccounts)
    .values({
      name: data.name,
      iban: null,
      purpose: "zahlungsdienstleister",
      provider: data.provider,
      marketplace: data.provider === "amazon" ? (data.marketplace ?? null) : null,
      ledgerIndex,
      bankLedgerIndex,
    })
    .returning();
  return created!;
}

/** Konto zur IBAN; fehlt es, wird es angelegt */
export async function accountForIban(tx: Tx, iban: string, name?: string) {
  const normalized = normalizeIban(iban);
  const [existing] = await tx.select().from(schema.bankAccounts).where(eq(schema.bankAccounts.iban, normalized));
  if (existing) return existing;
  const [created] = await tx
    .insert(schema.bankAccounts)
    .values({ iban: normalized, name: name || `Konto …${normalized.slice(-4)}` })
    .returning();
  return created!;
}

/** Alle eigenen Konten mit Zweck, für Vorschläge ohne Rechnung */
export async function ownAccounts(): Promise<OwnAccount[]> {
  return db
    .select({
      id: schema.bankAccounts.id,
      name: schema.bankAccounts.name,
      iban: schema.bankAccounts.iban,
      purpose: schema.bankAccounts.purpose,
      provider: schema.bankAccounts.provider,
      marketplace: schema.bankAccounts.marketplace,
    })
    .from(schema.bankAccounts)
    .where(isNull(schema.bankAccounts.excludedAt));
}
