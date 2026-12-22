import { randomBytes } from "node:crypto";
import { EnableBankingApiError, enableBankingStatement } from "@haben/import";
import { and, eq, gt } from "drizzle-orm";
import { zuordnenNachImport } from "./auto-zuordnung.ts";
import { BankError } from "./bank-error.ts";
import { storeStatement, type ImportResult } from "./statement-import.ts";
import { storeBatch } from "./import-batch.ts";
import { recordRefusedBatch } from "./import-konflikt.ts";
import { kontenOhneAbruf } from "./konto-stilllegen.ts";
import { fremdwaehrung, neuAngelegt, nichtMehrAbgerufen } from "./konto-uebernahme.ts";
import { freigegebeneKonten, type Gespeichert, kontenSpeichern, kontenZurWahl, offeneWahlErsetzen, wahlPruefen } from "./eb-kontenwahl.ts";
import { kontokennung } from "./kontokennung.ts";
import { ABGELAUFEN, abgelaufen, abrufstandSchreiben } from "./eb-abrufstand.ts";
import { DAY, syncStart } from "./abruf-beginn.ts";
import { abrufNachVertrag } from "./vertrag-abruf.ts";
import { apiMessage, client, enableBankingConfigured, envCredentials, listBanks, loadSettingsRow } from "./eb-zugang.ts";
import { zustimmungenBeenden } from "./eb-verbindungen.ts";
import { encrypt } from "../../crypto.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import type { BankConnectionAccount } from "../../db/schema.ts";
import { env } from "../../env.ts";
import { sha256Of } from "../../storage.ts";
import { today as todayInGermany } from "../../today.ts";
import type { AbrufAusloeser } from "../abrufprotokoll/index.ts";
import { protokolliereBankSync } from "./bank-sync-protokoll.ts";

/** Urheber im Protokoll für den nächtlichen Abruf */
export const BANK_SYNC_ACTOR = "system:bankabruf";

/** Der automatische Abruf läuft höchstens so oft (PSD2 erlaubt ohne Nutzer etwa vier Abrufe am Tag) */
export const AUTO_SYNC_INTERVAL_MS = 20 * 60 * 60 * 1000;
/** So lange gilt die Rückleitung der Bank nach dem Start der Verbindung */
const STATE_MAX_AGE_MS = 60 * 60 * 1000;

/** Für die Einstellungen: woher der Zugang kommt, ohne den Schlüssel */
export async function enableBankingSettingsSummary() {
  const row = await loadSettingsRow();
  let fromEnv: string | null;
  try {
    fromEnv = envCredentials()?.applicationId ?? null;
  } catch {
    // Schlüsseldatei nicht lesbar: gilt als nicht eingerichtet
    fromEnv = null;
  }
  return {
    source: row ? ("einstellungen" as const) : fromEnv ? ("umgebung" as const) : null,
    applicationId: row?.applicationId ?? fromEnv,
    updatedAt: row?.updatedAt ?? null,
    callbackUrl: callbackUrl(),
  };
}

/** Rückleitung nach der Freigabe bei der Bank; muss in der Enable-Banking-Anwendung eingetragen sein */
export function callbackUrl(): string {
  return `${env().BETTER_AUTH_URL.replace(/\/+$/, "")}/api/bank/callback`;
}

/**
 * Startet die Verbindung: Enable Banking liefert die Adresse der Bank, dort meldet sich der Nutzer an
 * und gibt die Konten frei. Danach leitet die Bank auf /api/bank/callback zurück.
 */
export async function startConnection(
  actor: string,
  input: { aspspName: string; country: string; psuType: "personal" | "business"; fetchFrom?: string | null },
): Promise<{ url: string }> {
  if (input.fetchFrom && input.fetchFrom > todayInGermany()) throw new BankError("Der Abruf kann nicht in der Zukunft beginnen.");
  const bank = (await listBanks(input.country)).find((b) => b.name === input.aspspName);
  if (!bank) throw new BankError("Diese Bank bietet Enable Banking nicht an.");
  const psuType = bank.psuTypes.includes(input.psuType) ? input.psuType : (bank.psuTypes[0] as "personal" | "business");
  const validUntil = new Date(Date.now() + bank.maxConsentDays * DAY);
  const state = randomBytes(24).toString("base64url");
  let url: string;
  try {
    ({ url } = await (await client()).startAuthorization({
      aspsp: { name: bank.name, country: bank.country },
      validUntil,
      redirectUrl: callbackUrl(),
      state,
      psuType,
    }));
  } catch (error) {
    throw new BankError(`Die Verbindung konnte nicht gestartet werden: ${apiMessage(error)}`);
  }
  await withActor(actor, async (tx) => {
    // Abgebrochene Versuche aufräumen
    await tx.delete(schema.bankConnections).where(eq(schema.bankConnections.status, "wartet"));
    await tx
      .insert(schema.bankConnections)
      .values({ aspspName: bank.name, aspspCountry: bank.country, psuType, state, validUntil, fetchFrom: input.fetchFrom ?? null });
  });
  return { url };
}

/**
 * Rückleitung der Bank: Sitzung anlegen und die freigegebenen Konten merken. Mit mehr als einem wählbaren Konto wartet
 * die Zustimmung auf die Wahl (Status „wahl“, #2168), sonst übernimmt Haben das eine Konto und ruft gleich ab. Eine neue
 * Zustimmung für ein schon verbundenes Konto löst die alte ab und übernimmt deren Abrufstand.
 */
export async function completeConnection(
  actor: string,
  input: { state: string; code?: string; error?: string; errorDescription?: string },
): Promise<{ connectionId: string; ok: boolean; wahl: boolean; message: string }> {
  // state atomar verbrauchen: ein zweiter Aufruf mit demselben Wert findet nichts mehr
  const [connection] = await withActor(actor, (tx) =>
    tx
      .update(schema.bankConnections)
      .set({ state: null })
      .where(
        and(
          eq(schema.bankConnections.state, input.state),
          eq(schema.bankConnections.status, "wartet"),
          gt(schema.bankConnections.createdAt, new Date(Date.now() - STATE_MAX_AGE_MS)),
        ),
      )
      .returning(),
  );
  if (!connection) throw new BankError("Unbekannte, abgelaufene oder schon verwendete Freigabe. Bitte erneut verbinden.");
  const fehlgeschlagen = async (message: string) => {
    await withActor(actor, (tx) =>
      tx.update(schema.bankConnections).set({ status: "fehler", lastError: message }).where(eq(schema.bankConnections.id, connection.id)),
    );
    return { connectionId: connection.id, ok: false, wahl: false, message };
  };

  if (!input.code) return fehlgeschlagen(input.errorDescription || input.error || "Die Bank hat die Freigabe nicht erteilt.");

  let session;
  try {
    session = await (await client()).createSession(input.code);
  } catch (error) {
    return fehlgeschlagen(`Die Bank hat die Freigabe nicht bestätigt: ${apiMessage(error)}`);
  }

  const { konten, fremd, ohneIban } = freigegebeneKonten(session.accounts);
  const foreignNote = fremdwaehrung(fremd);
  const hinweise = [ohneIban > 0 ? `${ohneIban} Konten ohne IBAN (z. B. Kreditkarten) werden nicht abgerufen.` : null, foreignNote];
  const sitzung = {
    ciphertext: encrypt(Buffer.from(session.session_id, "utf8")),
    validUntil: session.access?.valid_until ? new Date(session.access.valid_until) : connection.validUntil,
  };
  if (konten.length === 0) {
    const message = foreignNote ? `Die Bank hat kein Euro-Konto freigegeben. ${foreignNote}` : "Die Bank hat kein Konto mit IBAN freigegeben.";
    await withActor(actor, (tx) =>
      tx
        .update(schema.bankConnections)
        .set({ ...sitzung, status: "fehler", lastError: message })
        .where(eq(schema.bankConnections.id, connection.id)),
    );
    return { connectionId: connection.id, ok: false, wahl: false, message };
  }

  const wahl = await kontenZurWahl(db, { ...connection, status: "wahl", releasedAccounts: konten });
  const waehlbar = wahl.filter((k) => !k.gesperrt);
  // Kein wählbares Konto: Die Zustimmung bringt nichts, auch bei Enable Banking nicht stehen lassen
  if (waehlbar.length === 0) {
    await zustimmungenBeenden([session.session_id]);
    throw new BankError(wahl[0]!.gesperrt!);
  }
  const ergebnis = await withActor(actor, async (tx) => {
    const ersetzt = await offeneWahlErsetzen(tx, connection);
    const [zeile] = await tx
      .update(schema.bankConnections)
      .set({ ...sitzung, status: "wahl", releasedAccounts: konten, lastError: null })
      .where(eq(schema.bankConnections.id, connection.id))
      .returning();
    return { ersetzt, gespeichert: waehlbar.length === 1 ? await kontenSpeichern(tx, zeile!, [waehlbar[0]!.uid]) : null };
  });
  await zustimmungenBeenden([...ergebnis.ersetzt, ...(ergebnis.gespeichert?.beenden ?? [])]);
  if (!ergebnis.gespeichert) return { connectionId: connection.id, ok: true, wahl: true, message: hinweise.filter(Boolean).join(" ") };
  const gesperrt = wahl.flatMap((k) => (k.gesperrt ? [k.gesperrt] : []));
  return verbunden(actor, connection, ergebnis.gespeichert, [...hinweise, ...gesperrt]);
}

/**
 * „Konten wählen“ (#2168): nach der Rückleitung der Bank oder später an einer aktiven Zustimmung, ohne neue Anmeldung bei
 * der Bank, aus den Konten, die sie beim Verbinden freigegeben hat. Danach ruft Haben gleich ab.
 */
export async function chooseConnectionAccounts(actor: string, id: string, uids: string[]): Promise<{ ok: boolean; message: string }> {
  const { connection, gespeichert } = await withActor(actor, async (tx) => {
    // Zeile vor jeder Änderung sperren: sonst drohen Deadlock mit audit_log und veralteter Abrufstand bei gleichzeitigem Abruf oder Trennen
    const [connection] = await tx.select().from(schema.bankConnections).where(eq(schema.bankConnections.id, id)).for("update");
    if (!connection) throw new BankError("Verbindung nicht gefunden.");
    wahlPruefen(connection);
    const gesperrt = (await kontenZurWahl(tx, connection)).find((k) => k.gesperrt && uids.includes(k.uid));
    if (gesperrt) throw new BankError(gesperrt.gesperrt!);
    return { connection, gespeichert: await kontenSpeichern(tx, connection, uids) };
  });
  await zustimmungenBeenden(gespeichert.beenden);
  return verbunden(actor, connection, gespeichert, []);
}

/** Erster Abruf nach der Wahl, mit den Hinweisen zu den Konten */
async function verbunden(actor: string, connection: { id: string; aspspName: string }, gespeichert: Gespeichert, hinweise: (string | null)[]) {
  const sync = await syncConnection(actor, connection.id);
  const note = [neuAngelegt(gespeichert.neu), nichtMehrAbgerufen(gespeichert.nichtMehr), ...hinweise].map((n) => (n ? ` ${n}` : "")).join("");
  return {
    connectionId: connection.id,
    ok: sync.error === null,
    wahl: false,
    message: (sync.error ?? `${connection.aspspName} verbunden, ${sync.added} neue Umsätze.`) + note,
  };
}

/** Hinweis, wenn die Bank keine Kennung des Kontos nennt: dann gilt der Weg ohne Importvertrag */
export const OHNE_KONTOKENNUNG = "Die Bank nennt keine Kennung des Kontos (identification_hash): gespeichert wie bisher, ohne Importvertrag (#306).";

export interface SyncResult {
  added: number;
  /** Je Konto mit den Hinweisen aus dem Importvertrag (#306), die nicht im Importprotokoll stehen */
  accounts: (ImportResult & { iban: string; vertragHinweise: string[]; complete?: boolean })[];
  error: string | null;
  /** Nur ein Teil scheiterte (Konflikt eines Kontos), der Abruf selbst lief: das Protokoll sagt teilweise (#2874) */
  konflikt?: boolean;
}

/** Ruft die Umsätze aller Konten einer Verbindung ab. Fehler stehen im Ergebnis und an der Verbindung. */
export async function syncConnection(actor: string, connectionId: string, today = todayInGermany(), ausloeser: AbrufAusloeser = "hand"): Promise<SyncResult> {
  const [connection] = await db.select().from(schema.bankConnections).where(eq(schema.bankConnections.id, connectionId));
  if (!connection) throw new BankError("Verbindung nicht gefunden.");
  const ergebnis = await protokolliereBankSync(actor, connection, connectionId, ausloeser, () =>
    syncConnectionMitVerbindung(actor, connection, connectionId, today),
  );
  if (ergebnis.added > 0) await zuordnenNachImport();
  return ergebnis;
}

async function syncConnectionMitVerbindung(
  actor: string,
  connection: typeof schema.bankConnections.$inferSelect,
  connectionId: string,
  today: string,
): Promise<SyncResult> {
  if (connection.status !== "aktiv" || !connection.ciphertext) throw new BankError("Die Verbindung ist nicht aktiv. Bitte die Zustimmung erneuern.");

  if (abgelaufen(connection.validUntil)) {
    await withActor(actor, (tx) =>
      tx.update(schema.bankConnections).set({ status: "abgelaufen", lastError: ABGELAUFEN }).where(eq(schema.bankConnections.id, connectionId)),
    );
    return { added: 0, accounts: [], error: ABGELAUFEN };
  }

  const api = await client();
  const result: SyncResult = { added: 0, accounts: [], error: null };
  const stand = new Map<string, Partial<BankConnectionAccount>>();
  const ohneAbruf = await kontenOhneAbruf();
  const konflikte: string[] = [];
  try {
    for (const account of connection.accounts) {
      if (ohneAbruf.has(account.bankAccountId)) continue;
      const { from, fallback } = await syncStart(account, today);
      let dateFrom = from;
      let transactions;
      try {
        transactions = await api.transactions(account.uid, dateFrom, today);
      } catch (error) {
        // Abgelehnt ist der Zeitraum nur bei 4xx; 401 und 403 (Zustimmung), 429 (zu viele Abrufe) und 5xx sind kein Urteil über
        // den Zeitraum: Der Abruf endet, und der nächste planmäßige Abruf versucht es wieder (runDueBankSyncs)
        const refused = error instanceof EnableBankingApiError && error.status >= 400 && error.status < 500 && ![401, 403, 429].includes(error.status);
        if (!refused) throw error;
        // Ohne Rückfall (Folgeabruf, etwa eines Kontos, das ein Konflikt anhält) nur dieses Konto anhalten
        if (!fallback) {
          konflikte.push(`${account.name}: Abruf fehlgeschlagen: ${apiMessage(error)}`);
          continue;
        }
        // Manche Banken geben ohne frische Anmeldung nur 90 Tage heraus
        dateFrom = fallback;
        transactions = await api.transactions(account.uid, dateFrom, today);
      }
      const balances = await api.balances(account.uid).catch(() => []);
      const statement = enableBankingStatement({
        account: { uid: account.uid, account_id: { iban: account.iban }, name: account.name },
        transactions,
        balances,
        dateFrom,
        dateTo: today,
      });
      const source = { filename: `Abruf ${connection.aspspName} ${today}`, sha256: sha256Of(Buffer.from(JSON.stringify(transactions), "utf8")) };
      // Quellenbindung (#306): Ältere Verbindungen haben den identification_hash noch nicht gespeichert
      let identificationHash: string | null;
      try {
        identificationHash = await kontokennung(account, () => api.accountDetails(account.uid));
      } catch (error) {
        if (!(error instanceof BankError)) throw error;
        konflikte.push(`${account.name}: ${error.message}`);
        continue;
      }
      if (identificationHash === null) {
        const stored = await withActor(actor, (tx) => storeStatement(tx, statement, source, account.bankAccountId));
        result.accounts.push({ ...stored, iban: account.iban, vertragHinweise: [OHNE_KONTOKENNUNG] });
        result.added += stored.added;
        stand.set(account.uid, { identificationHash: null, syncedTo: today });
        continue;
      }
      const { input, hinweise } = abrufNachVertrag({
        identificationHash,
        transactions,
        balances,
        statement,
        dateFrom,
        dateTo: today,
        now: new Date(),
        fetchId: randomBytes(8).toString("hex"),
        source,
        ...(account.fetchFrom ? { fetchFrom: account.fetchFrom } : {}),
      });
      try {
        const stored = await withActor(actor, (tx) => storeBatch(tx, input, account.bankAccountId));
        result.accounts.push({ ...stored, iban: account.iban, vertragHinweise: [...hinweise, ...(stored.reason ? [stored.reason] : [])] });
        result.added += stored.added;
        // Das nächste Fenster beginnt wie bisher sieben Tage vor heute. Der Stand der Quelle (import_batches) hält nur fest, was
        // vollständig ist: Steuerte er das Fenster, wüchse es mit jedem stornierten oder nie gebuchten Umsatz über die Tage hinaus,
        // die eine Bank ohne frische Anmeldung herausgibt
        stand.set(account.uid, { identificationHash, syncedTo: today });
      } catch (error) {
        // Ein Konflikt hält nur dieses Konto an; gespeichert ist von diesem Abruf nichts außer der Meldung im Importprotokoll
        if (!(error instanceof BankError)) throw error;
        await withActor(actor, (tx) => recordRefusedBatch(tx, account.bankAccountId, input, error));
        konflikte.push(`${account.name}: ${error.message}`);
        stand.set(account.uid, { identificationHash });
      }
    }
    await abrufstandSchreiben(actor, connectionId, stand, { lastSyncAt: new Date(), lastError: konflikte.length > 0 ? konflikte.join(" ") : null });
    if (konflikte.length > 0) {
      result.error = konflikte.join(" ");
      result.konflikt = true;
    }
  } catch (error) {
    const message = `Abruf fehlgeschlagen: ${apiMessage(error)}`;
    const expired = error instanceof EnableBankingApiError && (error.status === 401 || error.status === 403);
    await abrufstandSchreiben(actor, connectionId, stand, { lastError: message, ...(expired ? { status: "abgelaufen" as const } : {}) });
    result.error = expired ? `${message}. Die Zustimmung ist vermutlich abgelaufen oder widerrufen; bitte erneuern.` : message;
    // Ein harter Fehler wiegt schwerer als vorherige Konflikte einzelner Konten
    result.konflikt = false;
  }
  return result;
}

/** Nächtlicher Abruf: alle aktiven Verbindungen, deren letzter Abruf lange genug her ist */
export async function runDueBankSyncs(now = new Date()): Promise<{ synced: number; added: number; errors: string[] }> {
  const summary = { synced: 0, added: 0, errors: [] as string[] };
  if (!(await enableBankingConfigured())) return summary;
  const connections = await db.select().from(schema.bankConnections).where(eq(schema.bankConnections.status, "aktiv"));
  for (const connection of connections) {
    if (connection.lastSyncAt && now.getTime() - connection.lastSyncAt.getTime() < AUTO_SYNC_INTERVAL_MS) continue;
    try {
      const result = await syncConnection(BANK_SYNC_ACTOR, connection.id, todayInGermany(now), "zeitplan");
      summary.synced++;
      summary.added += result.added;
      if (result.error) {
        summary.errors.push(`${connection.aspspName}: ${result.error}`);
        // Fehlschlag zählt als Abruf, damit der nächste Versuch erst am nächsten Tag kommt
        await withActor(BANK_SYNC_ACTOR, (tx) =>
          tx.update(schema.bankConnections).set({ lastSyncAt: now }).where(eq(schema.bankConnections.id, connection.id)),
        );
      }
    } catch (error) {
      summary.errors.push(`${connection.aspspName}: ${apiMessage(error)}`);
    }
  }
  return summary;
}
