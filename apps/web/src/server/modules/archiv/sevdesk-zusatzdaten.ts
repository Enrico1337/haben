import {
  mapSevFeed,
  mapSevTextTemplate,
  mapSevTimeTracking,
  SEV_FEED_NOTE,
  sevContactArchiveFields,
  sevContactFieldValues,
  SevdeskApiError,
  sevTagNamesByObject,
  type SevContactCustomField,
  type SevContactCustomFieldSetting,
  type SevContact,
  type SevContactFieldValue,
  type SevContactTimeTracking,
  type SevdeskClient,
  type SevTag,
  type SevTagRelation,
  type SevTextTemplate,
  type SevTextTemplateRow,
  type SevTimeEntry,
} from "@haben/import";
import { asc, desc, eq, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import type { LexofficeImportProgress, SevdeskListEndpoint } from "../../db/schema.ts";
import { progressMessage } from "./umzug-gemeinsam.ts";

/*
 * Tags, eigene Kontaktfelder und Verlauf aus sevDesk ins Archiv (#2377, #2378), dazu weitere Kontaktfelder, Ordner der
 * Dateiablage, Zeiten und Textvorlagen (#3629). Haben hat dafür noch keine eigene Funktion;
 * die Antworten bleiben unverändert, damit ein späteres Feature sie über die Kennung in sevDesk nachziehen kann. Ohne
 * Buchungs- oder Steuerwirkung. Jeder Teil scheitert für sich: Ein Fehler steht im Fortschritt, der Umzug läuft weiter;
 * kennt sevDesk einen Endpunkt nicht (404), fehlt der Teil still wie bei den Bankumsätzen.
 */

/** Je Einfügen höchstens so viele Zeilen; Postgres erlaubt 65535 Parameter je Anweisung */
const BATCH = 500;

const LABELS: Record<SevdeskListEndpoint | "Feed", string> = {
  Tag: "Tags",
  TagRelation: "Zuordnungen der Tags",
  ContactCustomField: "Eigene Kontaktfelder",
  ContactCustomFieldSetting: "Namen der eigenen Kontaktfelder",
  Contact: "Weitere Kontaktfelder",
  DocumentFolder: "Ordner der Dateiablage",
  ContactTimeTracking: "Zeiten",
  TextTemplate: "Textvorlagen",
  Feed: "Verlauf",
};

function isFatal(error: unknown, signal: AbortSignal): boolean {
  if (error instanceof SevdeskApiError && (error.status === 401 || error.status === 403)) return true;
  return signal.aborted || (error instanceof Error && error.name === "AbortError");
}

/**
 * Ein Teil des Schritts: Abruf und Speichern. Ein Fehler, auch beim Speichern, steht im Fortschritt, und die übrigen Teile
 * laufen weiter; 404 endet still; 401, 403 und Abbruch beenden den Umzug wie in den anderen Schritten.
 */
async function part(endpoint: SevdeskListEndpoint | "Feed", progress: LexofficeImportProgress, signal: AbortSignal, run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    if (isFatal(error, signal)) throw error;
    if (error instanceof SevdeskApiError && error.status === 404) return;
    progress.failed.push({
      lexofficeId: endpoint.toLowerCase(),
      number: LABELS[endpoint],
      message: `${LABELS[endpoint]} nicht abgerufen: ${progressMessage(error)}`,
    });
  }
}

async function fetchAll<T>(items: () => AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of items()) out.push(item);
  return out;
}

export async function importSevdeskExtras(
  actor: string,
  importId: string,
  client: SevdeskClient,
  progress: LexofficeImportProgress,
  signal: AbortSignal,
): Promise<void> {
  const lists: [SevdeskListEndpoint, () => AsyncGenerator<object>][] = [
    ["Tag", () => client.tags()],
    ["TagRelation", () => client.tagRelations()],
    ["ContactCustomField", () => client.contactCustomFields()],
    ["ContactCustomFieldSetting", () => client.contactCustomFieldSettings()],
    // Kontakte noch einmal ganz: Behörde, Zahlungsziel, Rabatt, Bankverbindung und Mandatsreferenz hat Haben nur hier (#3629)
    ["Contact", () => client.contacts()],
    ["DocumentFolder", () => client.archiveList("DocumentFolder")],
    ["ContactTimeTracking", () => client.archiveList("ContactTimeTracking")],
    ["TextTemplate", () => client.archiveList("TextTemplate")],
  ];
  for (const [endpoint, items] of lists) {
    await part(endpoint, progress, signal, async () => {
      const raw = (await fetchAll(items)) as Record<string, unknown>[];
      // Ein unveränderter Stand kommt nicht noch einmal an: die Tabelle und das Audit-Log wachsen nur mit Änderungen
      await withActor(actor, async (tx) => {
        const [same] = await tx.execute<{ same: boolean }>(sql`
          select raw = ${JSON.stringify(raw)}::jsonb as same from sevdesk_list_snapshots where endpoint = ${endpoint}
          order by created_at desc, id desc limit 1`);
        if (same?.same) return;
        await tx
          .insert(schema.sevdeskListSnapshots)
          .values({ importId, endpoint, raw })
          .onConflictDoNothing({ target: [schema.sevdeskListSnapshots.importId, schema.sevdeskListSnapshots.endpoint] });
      });
      progress.sevdeskLists = { ...progress.sevdeskLists, [endpoint]: raw.length };
    });
  }
  await part("Feed", progress, signal, () => importFeed(actor, importId, client, progress));
}

/** Verlauf aller Objekte; je Eintrag und Stand eine Zeile, ein weiterer Abruf ergänzt nur neue Fassungen */
async function importFeed(actor: string, importId: string, client: SevdeskClient, progress: LexofficeImportProgress) {
  const raw = await fetchAll(() => client.feed());
  const rows = raw.flatMap((entry) => {
    const mapped = mapSevFeed(entry);
    return mapped
      ? [
          {
            importId,
            source: "sevdesk" as const,
            externalId: mapped.externalId,
            sourceUpdated: mapped.sourceUpdated,
            objectName: mapped.objectName,
            objectId: mapped.objectId,
            typeId: mapped.typeId,
            date: mapped.date,
            text: mapped.text,
            raw: entry as Record<string, unknown>,
          },
        ]
      : [];
  });
  let imported = 0;
  await withActor(actor, async (tx) => {
    for (let i = 0; i < rows.length; i += BATCH) {
      const inserted = await tx
        .insert(schema.legacyFeedEntries)
        .values(rows.slice(i, i + BATCH))
        .onConflictDoNothing({ target: [schema.legacyFeedEntries.source, schema.legacyFeedEntries.externalId, schema.legacyFeedEntries.sourceUpdated] })
        .returning({ id: schema.legacyFeedEntries.id });
      imported += inserted.length;
    }
  });
  progress.sevdeskFeed = { imported, known: rows.length - imported, notes: rows.filter((r) => r.typeId === SEV_FEED_NOTE).length };
}

/**
 * Jüngster gespeicherter Stand einer Liste, je Liste für sich: Scheitert in einem späteren Abruf nur /Tag, bleiben die
 * Namen des früheren Abrufs gültig. Leer, wenn nie abgerufen.
 */
export async function latestList<T>(endpoint: SevdeskListEndpoint): Promise<T[]> {
  const [row] = await db
    .select({ raw: schema.sevdeskListSnapshots.raw })
    .from(schema.sevdeskListSnapshots)
    .where(eq(schema.sevdeskListSnapshots.endpoint, endpoint))
    .orderBy(desc(schema.sevdeskListSnapshots.createdAt), desc(schema.sevdeskListSnapshots.id))
    .limit(1);
  return (row?.raw ?? []) as T[];
}

/** Tag-Namen je Objekt in sevDesk („Voucher/123“) */
export async function legacyTagsByObject(): Promise<Map<string, string[]>> {
  const relations = await latestList<SevTagRelation>("TagRelation");
  if (relations.length === 0) return new Map();
  return sevTagNamesByObject(await latestList<SevTag>("Tag"), relations);
}

/** Tag-Namen eines Objekts in sevDesk, ohne die ganze Liste zu laden (Belegansicht) */
export async function legacyTagsOf(objectName: string, objectId: string): Promise<string[]> {
  const relations = await db.execute<{ raw: SevTagRelation }>(sql`
    select r as raw from (
      select raw from sevdesk_list_snapshots where endpoint = 'TagRelation' order by created_at desc, id desc limit 1
    ) s, jsonb_array_elements(s.raw) r
    where r->'object'->>'objectName' = ${objectName} and r->'object'->>'id' = ${objectId}`);
  if (relations.length === 0) return [];
  return (
    sevTagNamesByObject(
      await latestList<SevTag>("Tag"),
      relations.map((r) => r.raw),
    ).get(`${objectName}/${objectId}`) ?? []
  );
}

/**
 * Werte der Kontaktfelder mit dem Feldnamen: erst die Felder von sevDesk, die Haben nur archiviert (Käuferreferenz,
 * Behörde, Zahlungsziel, Rabatt, Skonto, Bankverbindung, Mandatsreferenz, #3629), dann die eigenen
 */
export async function legacyContactFields(): Promise<SevContactFieldValue[]> {
  const standard = (await latestList<SevContact>("Contact")).flatMap((c) =>
    sevContactArchiveFields(c).map((f) => ({ contactId: String(c.id), name: f.name, value: f.value })),
  );
  const fields = await latestList<SevContactCustomField>("ContactCustomField");
  if (fields.length === 0) return standard;
  return [...standard, ...sevContactFieldValues(fields, await latestList<SevContactCustomFieldSetting>("ContactCustomFieldSetting"))];
}

/**
 * Zeiten aus allen Abrufen (#3629), je Eintrag die Fassung des jüngsten Abrufs, der ihn nennt: Eine in sevDesk später
 * gelöschte Zeit bleibt im Export. Nach Tag und Kennung.
 */
export async function legacyTimeEntries(): Promise<SevTimeEntry[]> {
  const snapshots = await db
    .select({ raw: schema.sevdeskListSnapshots.raw })
    .from(schema.sevdeskListSnapshots)
    .where(eq(schema.sevdeskListSnapshots.endpoint, "ContactTimeTracking"))
    .orderBy(asc(schema.sevdeskListSnapshots.createdAt), asc(schema.sevdeskListSnapshots.id));
  const byId = new Map((snapshots.flatMap((s) => s.raw) as SevContactTimeTracking[]).map((t) => [String(t.id), t]));
  return [...byId.values()]
    .map(mapSevTimeTracking)
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.externalId.localeCompare(b.externalId, "de", { numeric: true }));
}

/** Textvorlagen des jüngsten Abrufs (#3629) */
export async function legacyTextTemplates(): Promise<SevTextTemplateRow[]> {
  return (await latestList<SevTextTemplate>("TextTemplate")).map(mapSevTextTemplate);
}
