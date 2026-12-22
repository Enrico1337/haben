import { and, eq, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import { decrypt } from "../../crypto.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { env } from "../../env.ts";
import { currentTokenOwners } from "../../token-responsibility.ts";
import { EREIGNIS_ARTEN, WEBHOOK_EREIGNISSE, type WebhookEreignis } from "./arten.ts";
import { signatur } from "./signatur.ts";
import { hostOf, zielAufloesen } from "./ziel.ts";

/*
 * Zusteller der Webhooks: holt fällige Zustellungen aus der Outbox, sendet sie signiert und plant Fehlschläge neu ein.
 * Läuft in eigenem Takt neben dem stündlichen Scheduler, damit ein langsamer Empfänger keine Buchhaltungsjobs aufhält.
 * Mehrere App-Container auf einer Datenbank teilen sich die Arbeit: Wer eine Zeile übernimmt, setzt claimed_until.
 */

export const WEBHOOK_ACTOR = "system:webhooks";

/** Abstände der Wiederholungen nach der Spezifikation von Standard Webhooks, in Sekunden; danach gibt Haben auf (gut 31 h) */
export const WIEDERHOLUNGEN = [5, 300, 1_800, 7_200, 18_000, 36_000, 50_400] as const;

export const TIMEOUT_MS = 15_000;
const JE_LAUF = 50;
/** So lange gehört eine übernommene Zeile einem Zusteller; länger als ein Lauf mit JE_LAUF Zeitüberschreitungen nie */
const UEBERNAHME_SEKUNDEN = 60 + (JE_LAUF * TIMEOUT_MS) / 1000;
const TAKT_MS = 15_000;
/** Erledigte Zustellungen bleiben so lange im Protokoll */
const AUFBEWAHREN_TAGE = 30;

export type Ergebnis = { ok: true; httpStatus: number } | { ok: false; httpStatus: number | null; error: string; detail?: string; aufgeben?: boolean };

/** Grund mit Ursache, für den Inhaber und das Protokoll */
export const mitDetail = (ergebnis: { error: string; detail?: string }) => (ergebnis.detail ? `${ergebnis.error} (${ergebnis.detail})` : ergebnis.error);

/** Adresse dieser Haben-Instanz ohne Schrägstrich am Ende */
export const habenUrl = () => env().BETTER_AUTH_URL.replace(/\/$/, "");

/** Nutzlast nach Standard Webhooks: Art, Zeitpunkt und das Objekt nur mit Kennung und Adresse in der REST-API */
export function nutzlast(type: WebhookEreignis, objectId: string, occurredAt: Date): string {
  const url = `${habenUrl()}/api/v1/${WEBHOOK_EREIGNISSE[type].pfad}/${objectId}`;
  return JSON.stringify({ type, timestamp: occurredAt.toISOString(), data: { id: objectId, url } });
}

/** Fehlschlag ohne Antwort: Frist abgelaufen oder keine Verbindung (auch: Name löst nicht auf) */
function nichtGesendet(fehler: unknown): Ergebnis {
  if (fehler instanceof Error && fehler.name === "TimeoutError")
    return { ok: false, httpStatus: null, error: "Zeitüberschreitung", detail: `keine Antwort nach ${TIMEOUT_MS / 1000} Sekunden` };
  const ursache = fehler instanceof Error && fehler.cause instanceof Error ? fehler.cause.message : fehler instanceof Error ? fehler.message : String(fehler);
  return { ok: false, httpStatus: null, error: "Nicht erreichbar", detail: ursache.slice(0, 200) };
}

/**
 * Sendet an die geprüfte Adresse des Hosts (ziel.ts), mit dem Namen im Host-Header und bei HTTPS für das Zertifikat. Der
 * Grund eines Fehlschlags ist grob (`error`), für die REST-API; `detail` nennt die Ursache nur dem Inhaber und im Protokoll.
 */
export async function senden(url: string, secret: string, eventId: string, body: string): Promise<Ergebnis> {
  const ziel = new URL(url);
  const host = hostOf(ziel);
  // Eine Frist für Auflösung und alle Adressen: Sonst läuft die Übernahme (UEBERNAHME_SEKUNDEN) ab, und ein zweiter Zusteller sendet doppelt
  const frist = AbortSignal.timeout(TIMEOUT_MS);
  const abgelaufen = new Promise<never>((_, reject) => frist.addEventListener("abort", () => reject(frist.reason), { once: true }));
  const aufgeloest = await Promise.race([zielAufloesen(host), abgelaufen]).catch((error: unknown) => ({ fehler: error }));
  if ("fehler" in aufgeloest) return nichtGesendet(aufgeloest.fehler);
  if ("gesperrt" in aufgeloest)
    return { ok: false, httpStatus: null, error: "Gesperrte Adresse", detail: `${aufgeloest.gesperrt} ist Link-Local oder unbestimmt` };
  const zeitstempel = Math.floor(Date.now() / 1000);
  // let: Adressen der Reihe nach wie die Auflösung, etwa ::1 vor 127.0.0.1; die nächste nur, wenn keine Verbindung zustande kam
  let response: unknown = new Error("Der Name löst auf keine Adresse auf");
  for (const adresse of aufgeloest.adressen) {
    const an = new URL(url);
    an.hostname = adresse.includes(":") ? `[${adresse}]` : adresse;
    response = await fetch(an, {
      method: "POST",
      body,
      redirect: "manual",
      signal: frist,
      headers: {
        host: ziel.host,
        "content-type": "application/json",
        "user-agent": "Haben-Webhooks",
        "webhook-id": eventId,
        "webhook-timestamp": String(zeitstempel),
        "webhook-signature": signatur(secret, eventId, zeitstempel, body),
      },
      // Option von Bun: das Zertifikat gilt für den Namen, nicht für die Adresse
      ...(host === adresse ? {} : { tls: { serverName: host } }),
    } as RequestInit).catch((error: unknown) => error);
    if (response instanceof Response || (response instanceof Error && response.name === "TimeoutError")) break;
  }
  if (!(response instanceof Response)) return nichtGesendet(response);
  // Die Antwort zählt nur mit ihrem Status; ihr Inhalt kann Geheimnisse oder Daten des Empfängers enthalten
  await response.body?.cancel().catch(() => {});
  if (response.status >= 200 && response.status < 300) return { ok: true, httpStatus: response.status };
  if (response.status >= 300 && response.status < 400)
    return {
      ok: false,
      httpStatus: response.status,
      error: `Weiterleitung (HTTP ${response.status}); Haben folgt ihr nicht, bitte die Zieladresse direkt eintragen`,
    };
  if (response.status === 410) return { ok: false, httpStatus: 410, error: "HTTP 410: Empfänger nimmt nichts mehr an", aufgeben: true };
  return { ok: false, httpStatus: response.status, error: `HTTP ${response.status}` };
}

/**
 * Wann ein Webhook Zustellungen bekommt; geprüft beim Vormerken, beim Übernehmen und vor jedem Senden, denn zwischen
 * Vormerken und Senden kann der Zugang für die API ausgehen, das Token ungültig werden oder der Webhook pausieren (auch
 * durch 410 im selben Lauf). Ein über die API angelegter Webhook gilt nur, solange die API sein Token annimmt: dieselben
 * Bedingungen wie authenticateMcp in mcp/tokens.ts, auch der aktuelle Verantwortliche.
 */
export async function zustellbar(q: Pick<Tx, "select">) {
  const inhaber = [...(await currentTokenOwners(q))];
  return sql`webhooks.enabled and webhooks.haben_url = ${habenUrl()}
  and exists (select 1 from company c where c.id = 1 and c.mcp_enabled)
  and (webhooks.token_id is null or exists (
    select 1 from mcp_tokens t where t.id = webhooks.token_id and t.revoked_at is null and t.disabled_at is null
      and t.expires_at > now() and (t.access_expires_at is null or t.access_expires_at > now())
      and t.responsible_id = any(${sql.param(inhaber)}::text[])))`;
}

type Faellig = { id: string; webhookId: string; eventId: string; type: string; objectId: string; occurredAt: Date; attempts: number };

/**
 * Übernimmt fällige Zustellungen aktiver Webhooks außer `belegt`; SKIP LOCKED und claimed_until halten andere Zusteller
 * fern. Nur Arten, die diese Version kennt: Bei einem Update mit mehreren Containern kann ein neuerer schon neue melden.
 */
async function uebernehmen(bedingung: SQL, belegt: string[]): Promise<Faellig[]> {
  const rows = await db.execute<{
    id: string;
    webhook_id: string;
    event_id: string;
    type: string;
    object_id: string;
    occurred_at: string;
    attempts: number;
  }>(sql`
    update webhook_deliveries d set claimed_until = now() + make_interval(secs => ${UEBERNAHME_SEKUNDEN})
    where d.id in (
      select d2.id from webhook_deliveries d2 join webhooks on webhooks.id = d2.webhook_id
      where d2.status = 'offen' and ${bedingung} and d2.next_attempt_at <= now() and (d2.claimed_until is null or d2.claimed_until < now())
        and d2.type = any(${sql.param(EREIGNIS_ARTEN)}::text[]) and d2.webhook_id <> all(${sql.param(belegt)}::uuid[])
      order by d2.occurred_at
      limit ${JE_LAUF}
      for update of d2 skip locked
    )
    returning d.id, d.webhook_id, d.event_id, d.type, d.object_id, d.occurred_at, d.attempts`);
  return rows.map((r) => ({
    id: r.id,
    webhookId: r.webhook_id,
    eventId: r.event_id,
    type: r.type,
    objectId: r.object_id,
    occurredAt: new Date(r.occurred_at),
    attempts: r.attempts,
  }));
}

async function ergebnisSpeichern(zeile: Faellig, ergebnis: Ergebnis): Promise<void> {
  const d = schema.webhookDeliveries;
  const versuche = zeile.attempts + 1;
  const jetzt = new Date();
  const naechster = WIEDERHOLUNGEN[versuche - 1];
  await withActor(WEBHOOK_ACTOR, async (tx) => {
    if (ergebnis.ok) {
      await tx
        .update(d)
        .set({ status: "zugestellt", attempts: versuche, httpStatus: ergebnis.httpStatus, error: null, deliveredAt: jetzt, claimedUntil: null })
        .where(eq(d.id, zeile.id));
      return;
    }
    const aufgeben = ergebnis.aufgeben || naechster === undefined;
    // 410 Gone: Der Empfänger will nichts mehr; Haben pausiert den Webhook (Spezifikation, „Delivery success and failure“).
    // Hash-Kette, Webhook, dann Zustellung: dieselbe Reihenfolge wie deleteWebhook, sonst verklemmen sich beide
    if (ergebnis.aufgeben) {
      await tx.execute(sql`select haben_lock_audit_chain()`);
      await tx.update(schema.webhooks).set({ enabled: false, updatedAt: jetzt }).where(eq(schema.webhooks.id, zeile.webhookId));
    }
    await tx
      .update(d)
      .set({
        status: aufgeben ? "aufgegeben" : "offen",
        attempts: versuche,
        httpStatus: ergebnis.httpStatus,
        error: mitDetail(ergebnis).slice(0, 500),
        nextAttemptAt: aufgeben ? jetzt : new Date(jetzt.getTime() + naechster * 1000),
        claimedUntil: null,
      })
      .where(eq(d.id, zeile.id));
  });
}

async function webhookLaden(id: string, bedingung: SQL) {
  const [webhook] = await db
    .select({ url: schema.webhooks.url, ciphertext: schema.webhooks.ciphertext })
    .from(schema.webhooks)
    .where(and(eq(schema.webhooks.id, id), bedingung));
  return webhook ? { url: webhook.url, secret: decrypt(webhook.ciphertext).toString("utf8") } : null;
}

export interface ZustellErgebnis {
  zugestellt: number;
  fehler: number;
}

async function zustellenAn(zeilen: Faellig[], ergebnis: ZustellErgebnis): Promise<void> {
  for (const zeile of zeilen) {
    // Vor jedem Senden neu geprüft, auch der Verantwortliche des Tokens: Er kann mitten im Lauf seine Rolle verlieren
    const webhook = await webhookLaden(zeile.webhookId, await zustellbar(db));
    // Inzwischen nicht mehr zustellbar: Die Zeile bleibt offen für später; ist der Webhook gelöscht, ist sie es auch
    if (!webhook) {
      await db.update(schema.webhookDeliveries).set({ claimedUntil: null }).where(eq(schema.webhookDeliveries.id, zeile.id));
      continue;
    }
    const gesendet = await senden(webhook.url, webhook.secret, zeile.eventId, nutzlast(zeile.type as WebhookEreignis, zeile.objectId, zeile.occurredAt));
    await ergebnisSpeichern(zeile, gesendet);
    if (gesendet.ok) ergebnis.zugestellt++;
    else ergebnis.fehler++;
  }
}

// const mit veränderlichem Inhalt: Zustand des Prozesses, wie der Timer darunter
/** Webhooks, an die dieser Prozess gerade sendet; ein weiterer Lauf lässt sie aus, damit ihre Reihenfolge hält */
const belegt = new Set<string>();
// let: Übernahmen laufen nacheinander, sonst übernähmen zwei Läufe Zeilen desselben Webhooks, bevor er als belegt gilt
let uebernahme: Promise<unknown> = Promise.resolve();

/**
 * Stellt fällige Zustellungen zu: je Webhook der Reihe nach, die Webhooks nebeneinander. Läuft schon ein Lauf, nimmt
 * dieser die übrigen Webhooks; ein langsamer Empfänger hält so weder die anderen im selben Lauf auf noch neue Ereignisse.
 */
export async function zustellen(): Promise<ZustellErgebnis> {
  const naechste = uebernahme.then(async () => {
    // RETURNING liefert in beliebiger Reihenfolge; ein Empfänger bekommt seine Ereignisse in der Reihenfolge, in der sie geschahen
    const faellig = (await uebernehmen(await zustellbar(db), [...belegt])).sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    const jeWebhook = new Map<string, Faellig[]>();
    for (const zeile of faellig) jeWebhook.set(zeile.webhookId, [...(jeWebhook.get(zeile.webhookId) ?? []), zeile]);
    for (const id of jeWebhook.keys()) belegt.add(id);
    return jeWebhook;
  });
  uebernahme = naechste.catch(() => {});
  const ergebnis: ZustellErgebnis = { zugestellt: 0, fehler: 0 };
  const gruppen = [...(await naechste)].map(async ([id, zeilen]) => {
    try {
      await zustellenAn(zeilen, ergebnis);
    } finally {
      belegt.delete(id);
    }
  });
  // Ein Fehler bei einem Webhook bricht die anderen nicht ab; gemeldet wird er, wenn alle fertig sind
  const fehler = (await Promise.allSettled(gruppen)).find((g) => g.status === "rejected");
  if (fehler) throw fehler.reason;
  return ergebnis;
}

// let: Timer des Prozesses; gesetzt, solange ein Lauf angestoßen ist
let anstoss: ReturnType<typeof setTimeout> | null = null;
// let: Tests stellen selbst zu; ein Lauf aus dem Timer käme ihnen sonst zuvor
let anstossAn = true;

export function setAnstossenForTests(an: boolean): void {
  anstossAn = an;
}

/** Nach einer Aktion bald zustellen; mehrere Ereignisse kurz hintereinander teilen sich einen Lauf */
export function anstossen(): void {
  if (anstoss || !anstossAn) return;
  anstoss = setTimeout(() => {
    anstoss = null;
    void zustellen().catch((error: unknown) => console.error("Webhooks", error));
  }, 300);
  anstoss.unref?.();
}

/**
 * Zustellungen nach AUFBEWAHREN_TAGE löschen. Eine offene ist dann nicht mehr in Wiederholung (die enden nach gut 31 h),
 * sondern liegt meist bei einem pausierten Webhook, einem widerrufenen Token oder ausgeschaltetem Zugang
 */
export async function aufraeumen(): Promise<number> {
  const d = schema.webhookDeliveries;
  const grenze = new Date(Date.now() - AUFBEWAHREN_TAGE * 86_400_000);
  // Eine gerade übernommene Zeile bleibt, bis ihr Zusteller das Ergebnis gespeichert hat
  const frei = or(isNull(d.claimedUntil), lt(d.claimedUntil, sql`now()`));
  const geloescht = await db
    .delete(d)
    .where(and(lt(d.occurredAt, grenze), frei))
    .returning({ id: d.id });
  return geloescht.length;
}

/**
 * Startet den Takt des Zustellers; mehrfaches Starten richtet nur einen Timer ein. `abgleich` läuft vor jedem Lauf und
 * meldet Ereignisse, die sich aus keiner einzelnen Aktion ergeben (rechnung.bezahlt, rechnung.zahlung, beleg.bezahlt); er liegt in einem Modul darüber.
 */
export function zustellerStarten(abgleich?: () => Promise<unknown>): void {
  const state = globalThis as { __habenWebhooks?: boolean };
  if (state.__habenWebhooks) return;
  state.__habenWebhooks = true;
  const takt = async () => {
    // Ein Fehler im Abgleich hält die übrigen Zustellungen nicht auf
    await abgleich?.().catch((error: unknown) => console.error("Webhooks: Abgleich", error));
    await zustellen();
  };
  // let: Ein langsamer Takt (erster Abgleich, langsame Datenbank) lässt die nächsten aus, statt dass sie sich stapeln
  let laeuft = false;
  setInterval(() => {
    if (laeuft) return;
    laeuft = true;
    void takt()
      .catch((error: unknown) => console.error("Webhooks", error))
      .finally(() => {
        laeuft = false;
      });
  }, TAKT_MS).unref();
}
