import { kalenderjahrZeitraum } from "@haben/core";
import { and, between, count, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema } from "../../db/index.ts";

/*
 * Alle Lieferscheine für die Liste unter Verkauf (#2927), dazu Storno und Ersatz festgeschriebener Lieferscheine (#2711),
 * die auch die Listen in delivery-notes-read.ts brauchen.
 */

const drafts = schema.deliveryNoteDrafts;
const finals = schema.deliveryNotes;
const confirmations = schema.orderConfirmations;
const invoices = schema.invoices;
/** Der Lieferschein, den ein Korrekturentwurf ersetzt */
const predecessors = alias(finals, "predecessor");

/**
 * Storno und Ersatz dieser festgeschriebenen Lieferscheine: Datum des Stornos, Nummer des Lieferscheins, der sie ersetzt.
 * In eigenen Abfragen, weil Drizzle in einer Unterabfrage die äußere id nicht qualifiziert.
 */
export async function cancellationsAndReplacements(ids: string[]) {
  const [cancellationRows, replacementRows] = await Promise.all([
    ids.length
      ? db
          .select({ deliveryNoteId: schema.deliveryNoteCancellations.deliveryNoteId, date: schema.deliveryNoteCancellations.date })
          .from(schema.deliveryNoteCancellations)
          .where(inArray(schema.deliveryNoteCancellations.deliveryNoteId, ids))
      : [],
    ids.length ? db.select({ id: finals.id, replacesId: finals.replacesId, number: finals.number }).from(finals).where(inArray(finals.replacesId, ids)) : [],
  ]);
  const cancelledOn = new Map(cancellationRows.map((row) => [row.deliveryNoteId, row.date]));
  const replacementOf = new Map(replacementRows.map((row) => [row.replacesId!, { id: row.id, number: row.number }]));
  return { cancelled: (id: string) => cancelledOn.get(id) ?? null, replacedBy: (id: string) => replacementOf.get(id) ?? null };
}

/** Ein Teil von einem der Felder, ohne Platzhalter wie bei LIKE */
export const containsAny = (fields: SQL[], term: string) => or(...fields.map((field) => sql`strpos(lower(${field}), lower(${term})) > 0`));

/**
 * Seite aller Lieferscheine (#2927): Entwürfe zuerst, neueste vorn, dann die festgeschriebenen absteigend nach Nummer, wie
 * an der Auftragsbestätigung. Die Suche nimmt einen Teil von Nummer, Kunde oder Nummer der Auftragsbestätigung, beim
 * Korrekturentwurf auch der Nummer, die er ersetzt („Korrektur zu …“). Ein freier Lieferschein (#390) hat keine Bestätigung,
 * der aus der Rechnung nennt stattdessen sie.
 */
export async function listAllDeliveryNotes(query: { search?: string; limit: number; offset: number }) {
  const term = query.search?.trim();
  // Ohne Bestätigung (#390): der eingetippte Empfänger oder der Kontakt; leer, solange keiner gewählt ist
  const draftCustomer = sql<string>`coalesce(${confirmations.document} #>> '{buyer,name}', ${drafts.recipient} ->> 'name', ${schema.contacts.name}, '')`;
  const finalCustomer = sql<string>`${finals.document} #>> '{buyer,name}'`;
  const finalReference = sql<string>`${finals.document} #>> '{reference,number}'`;
  // Der Bezug im Dokument ist die Bestätigung oder, beim Lieferschein aus der Rechnung, die Rechnung
  const finalConfirmation = sql<string | null>`case when ${finals.orderConfirmationId} is not null then ${finalReference} end`;
  const finalInvoice = sql<string | null>`case when ${finals.invoiceId} is not null then ${finalReference} end`;
  const draftWhere = term ? containsAny([draftCustomer, sql`${confirmations.number}`, sql`${invoices.number}`, sql`${predecessors.number}`], term) : undefined;
  const finalWhere = term ? containsAny([sql`${finals.number}`, finalCustomer, finalReference], term) : undefined;
  const [[draftCount], [finalCount]] = await Promise.all([
    db
      .select({ n: count() })
      .from(drafts)
      .leftJoin(confirmations, eq(confirmations.id, drafts.orderConfirmationId))
      .leftJoin(schema.contacts, eq(schema.contacts.id, drafts.contactId))
      .leftJoin(invoices, eq(invoices.id, drafts.invoiceId))
      .leftJoin(predecessors, eq(predecessors.id, drafts.replacesId))
      .where(draftWhere),
    db.select({ n: count() }).from(finals).where(finalWhere),
  ]);
  const draftTotal = draftCount!.n;
  // Entwürfe füllen die Seite zuerst, der Rest kommt aus den festgeschriebenen
  const open = await db
    .select({
      id: drafts.id,
      issueDate: drafts.issueDate,
      deliveryDate: drafts.deliveryDate,
      customer: draftCustomer,
      confirmationId: drafts.orderConfirmationId,
      confirmationNumber: confirmations.number,
      invoiceId: drafts.invoiceId,
      invoiceNumber: invoices.number,
      /** Nur beim Korrekturentwurf: der Lieferschein, den er beim Festschreiben ersetzt */
      replacesNumber: predecessors.number,
    })
    .from(drafts)
    .leftJoin(confirmations, eq(confirmations.id, drafts.orderConfirmationId))
    .leftJoin(schema.contacts, eq(schema.contacts.id, drafts.contactId))
    .leftJoin(invoices, eq(invoices.id, drafts.invoiceId))
    .leftJoin(predecessors, eq(predecessors.id, drafts.replacesId))
    .where(draftWhere)
    .orderBy(desc(drafts.createdAt), desc(drafts.id))
    .limit(query.limit)
    .offset(query.offset);
  const rest = query.limit - open.length;
  const done =
    rest > 0
      ? await db
          .select({
            id: finals.id,
            number: finals.number,
            issueDate: finals.issueDate,
            deliveryDate: sql<string>`${finals.document} ->> 'deliveryDate'`,
            customer: finalCustomer,
            confirmationId: finals.orderConfirmationId,
            confirmationNumber: finalConfirmation,
            invoiceId: finals.invoiceId,
            invoiceNumber: finalInvoice,
            replacesId: finals.replacesId,
          })
          .from(finals)
          .where(finalWhere)
          .orderBy(desc(finals.issueDate), desc(finals.createdAt))
          .limit(rest)
          .offset(Math.max(0, query.offset - draftTotal))
      : [];
  const { cancelled, replacedBy } = await cancellationsAndReplacements(done.map((n) => n.id));
  const data = [
    ...open.map((d) => ({ ...d, number: null, status: "draft" as const, cancelled: null, replacedBy: null })),
    ...done.map(({ replacesId: _, ...n }) => ({
      ...n,
      status: "final" as const,
      cancelled: cancelled(n.id),
      replacedBy: replacedBy(n.id)?.number ?? null,
      replacesNumber: null,
    })),
  ];
  return { data, total: draftTotal + finalCount!.n, limit: query.limit, offset: query.offset };
}

/** Alle Lieferscheine ohne Suche: Die Liste entscheidet damit zwischen Leerzustand und „Kein Treffer“ */
export async function deliveryNoteCount() {
  const [[open], [done]] = await Promise.all([db.select({ n: count() }).from(drafts), db.select({ n: count() }).from(finals)]);
  return open!.n + done!.n;
}

/** Festgeschriebene Lieferscheine, neueste zuerst; wahlweise ein Jahr und ein Teil von Nummer, Kunde oder Nummer der Bestätigung bzw. Rechnung (MCP) */
export async function listFinalDeliveryNotes(filter: { year?: number; search?: string }) {
  const customer = sql<string>`${finals.document} #>> '{buyer,name}'`;
  const reference = sql<string | null>`${finals.document} #>> '{reference,number}'`;
  const term = filter.search?.trim();
  const rows = await db
    .select({
      id: finals.id,
      number: finals.number,
      issueDate: finals.issueDate,
      deliveryDate: sql<string>`${finals.document} ->> 'deliveryDate'`,
      customer,
      confirmationNumber: sql<string | null>`case when ${finals.orderConfirmationId} is not null then ${reference} end`,
      invoiceNumber: sql<string | null>`case when ${finals.invoiceId} is not null then ${reference} end`,
    })
    .from(finals)
    .where(
      and(
        filter.year ? between(finals.issueDate, kalenderjahrZeitraum(filter.year).von, kalenderjahrZeitraum(filter.year).bis) : undefined,
        term ? containsAny([sql`${finals.number}`, customer, reference], term) : undefined,
      ),
    )
    .orderBy(desc(finals.issueDate), desc(finals.createdAt));
  const { cancelled, replacedBy } = await cancellationsAndReplacements(rows.map((row) => row.id));
  return rows.map((row) => ({ ...row, cancelled: cancelled(row.id), replacedBy: replacedBy(row.id)?.number ?? null }));
}
