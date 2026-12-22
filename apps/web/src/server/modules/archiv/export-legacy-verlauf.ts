import { SEV_FEED_NOTE, sevFeedTypeLabel } from "@haben/import";
import { and, asc, between, eq, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { csv } from "./csv.ts";
import type { ArchiveFile } from "./export-zip.ts";
import { groupBy } from "./group-by.ts";
import { yearEnd, yearStart } from "./jahr.ts";
import { legacyContactFields } from "./sevdesk-zusatzdaten.ts";

/*
 * Verlauf, Notizen und eigene Kontaktfelder aus sevDesk im Jahresarchiv (#2378). Der Verlauf zählt nach dem Tag des Eintrags;
 * die Kontaktfelder sind wie stammdaten/ der Stand beim Export und stehen in jedem Jahr. Die Tags stehen als Spalte in
 * lexoffice/belege.csv und sevdesk/auftraege.csv (export-legacy.ts).
 */

const encoder = new TextEncoder();

const OBJECT_LABELS: Record<string, string> = {
  Contact: "Kontakt",
  Voucher: "Beleg",
  Invoice: "Rechnung",
  CreditNote: "Gutschrift",
  Order: "Auftrag",
  Document: "Dokument",
  Part: "Artikel",
};

const VOUCHER_KINDS: Record<string, string> = { Invoice: "invoice", CreditNote: "creditnote", Voucher: "voucher" };

/** Je Abfrage höchstens so viele Kennungen; Postgres erlaubt 65535 Parameter je Anweisung */
const CHUNK = 1000;

/** Fragt für viele Kennungen in Blöcken, ohne Doppelte */
async function inChunks<T>(ids: string[], query: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const unique = [...new Set(ids)];
  const out: T[] = [];
  for (let i = 0; i < unique.length; i += CHUNK) out.push(...(await query(unique.slice(i, i + CHUNK))));
  return out;
}

type Entry = typeof schema.legacyFeedEntries.$inferSelect;

/** Name des Kontakts bzw. Nummer des Belegs oder Auftrags je Objekt in sevDesk, soweit übernommen */
async function references(entries: Entry[]): Promise<Map<string, string>> {
  const ids = (name: string) => entries.filter((e) => e.objectName === name).map((e) => e.objectId);
  const result = new Map<string, string>();
  for (const c of await contactsBySevdeskId(ids("Contact"))) result.set(`Contact/${c.sevdeskId}`, c.name);
  const voucherIds = Object.entries(VOUCHER_KINDS).flatMap(([name, kind]) => ids(name).map((id) => `${kind}/${id}`));
  const vouchers = await inChunks(voucherIds, (chunk) =>
    db
      .select({ lexofficeId: schema.lexofficeVouchers.lexofficeId, number: schema.lexofficeVouchers.number })
      .from(schema.lexofficeVouchers)
      .where(and(eq(schema.lexofficeVouchers.source, "sevdesk"), inArray(schema.lexofficeVouchers.lexofficeId, chunk))),
  );
  for (const v of vouchers) {
    const [kind, id] = v.lexofficeId.split("/");
    const name = Object.keys(VOUCHER_KINDS).find((k) => VOUCHER_KINDS[k] === kind);
    if (name && v.number) result.set(`${name}/${id}`, v.number);
  }
  const orders = await inChunks(ids("Order"), (chunk) =>
    db
      .select({ externalId: schema.legacyOrderDocuments.externalId, number: schema.legacyOrderDocuments.number })
      .from(schema.legacyOrderDocuments)
      .where(and(eq(schema.legacyOrderDocuments.source, "sevdesk"), inArray(schema.legacyOrderDocuments.externalId, chunk))),
  );
  for (const o of orders) if (o.number) result.set(`Order/${o.externalId}`, o.number);
  return result;
}

export function contactsBySevdeskId(ids: string[]) {
  return inChunks(ids, (chunk) =>
    db
      .select({ id: schema.contacts.id, sevdeskId: schema.contacts.sevdeskId, name: schema.contacts.name, kundennummer: schema.contacts.kundennummer })
      .from(schema.contacts)
      .where(inArray(schema.contacts.sevdeskId, chunk)),
  );
}

const createOf = (e: Entry) => (typeof e.raw.create === "string" ? e.raw.create : "");

/** Zeitpunkt aus sevDesk („…+01:00“) in UTC wie die übrigen Zeitpunkte im Archiv; Unlesbares unverändert */
const utc = (value: string) => {
  const time = Date.parse(value);
  return Number.isNaN(time) ? value : new Date(time).toISOString();
};

export async function* sevdeskHistoryFiles(year: number): AsyncGenerator<ArchiveFile> {
  const entries = await db
    .select()
    .from(schema.legacyFeedEntries)
    .where(and(isNotNull(schema.legacyFeedEntries.date), between(schema.legacyFeedEntries.date, yearStart(year), yearEnd(year))))
    .orderBy(asc(schema.legacyFeedEntries.date), asc(schema.legacyFeedEntries.externalId), asc(schema.legacyFeedEntries.createdAt));
  if (entries.length) {
    const refs = await references(entries);
    yield {
      path: "sevdesk/verlauf.csv",
      content: csv(
        ["Datum", "Erstellt", "Stand", "Art", "Typ in sevDesk", "Objekt", "Objekt-ID", "Bezug", "Text", "Eintrag-ID"],
        entries.map((e) => [
          e.date,
          utc(createOf(e)),
          utc(e.sourceUpdated),
          sevFeedTypeLabel(e.typeId),
          e.typeId,
          OBJECT_LABELS[e.objectName] ?? e.objectName,
          e.objectId,
          refs.get(`${e.objectName}/${e.objectId}`) ?? "",
          e.text ?? "",
          e.externalId,
        ]),
      ),
      compress: true,
    };
    const notes = contactNotes(entries, refs);
    if (notes) yield { path: "sevdesk/kontaktnotizen.txt", content: encoder.encode(notes), compress: true };
  }
  const fields = await legacyContactFields();
  if (fields.length) {
    const contacts = await contactsBySevdeskId(fields.map((f) => f.contactId));
    const bySevdesk = new Map(contacts.map((c) => [c.sevdeskId, c]));
    yield {
      path: "sevdesk/kontaktfelder.csv",
      content: csv(
        ["Kontakt", "Kundennummer", "Feld", "Wert", "sevDesk-Kontakt-ID", "Kontakt-ID"],
        fields.map((f) => {
          const contact = bySevdesk.get(f.contactId);
          return [contact?.name ?? "", contact?.kundennummer ?? "", f.name, f.value, f.contactId, contact?.id ?? ""];
        }),
      ),
      compress: true,
    };
  }
}

/** Notizen an Kontakten als Text, je Kontakt; von einer bearbeiteten Notiz die jüngste Fassung, die früheren in verlauf.csv */
function contactNotes(entries: Entry[], refs: Map<string, string>): string | null {
  const latest = new Map<string, Entry>();
  for (const e of entries) {
    if (e.objectName !== "Contact" || e.typeId !== SEV_FEED_NOTE) continue;
    const known = latest.get(e.externalId);
    if (!known || Date.parse(e.sourceUpdated) > Date.parse(known.sourceUpdated)) latest.set(e.externalId, e);
  }
  if (latest.size === 0) return null;
  const blocks = [...groupBy([...latest.values()], (e) => e.objectId)].map(([contactId, notes]) => {
    const head = `${refs.get(`Contact/${contactId}`) ?? "Kontakt ohne Gegenstück in Haben"} (sevDesk-Kontakt ${contactId})`;
    const lines = notes
      .sort((a, b) => createOf(a).localeCompare(createOf(b)))
      .map((n) => `${createOf(n)}${n.sourceUpdated !== createOf(n) ? `, geändert ${n.sourceUpdated}` : ""}\n${n.text ?? ""}`);
    return `${head}\n${"=".repeat(head.length)}\n\n${lines.join("\n\n")}\n`;
  });
  return `Notizen an Kontakten aus sevDesk (Reiter „Verlauf“), Zeiten wie in sevDesk.\n\n${blocks.join("\n")}`;
}
