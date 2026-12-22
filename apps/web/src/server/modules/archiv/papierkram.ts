import { createPapierkramClient, PapierkramApiError, papierkramDomain } from "@haben/import";
import { eq } from "drizzle-orm";
import { decrypt, encrypt } from "../../crypto.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { isUniqueViolation, UserError } from "../../errors.ts";
import { importPapierkramEstimates } from "./papierkram-angebote.ts";
import { importPapierkramBank } from "./papierkram-bank.ts";
import { savePapierkramContact, savePapierkramPerson } from "./papierkram-kontakte.ts";
import { importPapierkramVouchers } from "./papierkram-belege.ts";
import { progressMessage } from "./umzug-gemeinsam.ts";
import { finish, importControllersFor, latestImportFor, refreshImportRuns } from "./umzug-lauf.ts";

const SOURCE = "papierkram" as const;
const running = importControllersFor(SOURCE);
const connection = schema.papierkramConnection;

export const latestPapierkramImport = () => latestImportFor(SOURCE);

export async function papierkramMigration() {
  const [papierkramConnection, papierkramImport] = await Promise.all([papierkramConnectionStatus(), latestPapierkramImport()]);
  return { papierkramConnection, papierkramImport };
}

export async function papierkramConnectionStatus() {
  const [stored] = await db.select({ domain: connection.domain, createdAt: connection.createdAt }).from(connection).where(eq(connection.id, 1));
  return stored ?? null;
}

function errorMessage(error: unknown): string {
  return error instanceof PapierkramApiError ? error.message : progressMessage(error);
}

export async function savePapierkramKey(actor: string, input: { domain: string; apiKey: string }, fetch?: typeof globalThis.fetch) {
  const domain = papierkramDomain(input.domain);
  if (!domain) throw new UserError("Gib die Subdomain deines Papierkram-Kontos ein.", { felder: ["domain"] });
  const apiKey = input.apiKey.trim();
  if (!apiKey || apiKey.length > 1024 || !/^[!-~]+$/.test(apiKey))
    throw new UserError("Der Papierkram-API-Schlüssel fehlt oder enthält ungültige Zeichen.", { felder: ["apiKey"] });

  try {
    await createPapierkramClient({ domain, apiKey, fetch }).info();
  } catch (error) {
    throw new UserError(`Der Papierkram-Zugang konnte nicht geprüft werden. ${errorMessage(error)}`);
  }

  const ciphertext = encrypt(Buffer.from(apiKey, "utf8"));
  await withActor(actor, async (tx) => {
    await tx
      .insert(connection)
      .values({ domain, ciphertext })
      .onConflictDoUpdate({ target: connection.id, set: { domain, ciphertext, createdAt: new Date() } });
  });
  return { domain };
}

export async function removePapierkramKey(actor: string): Promise<void> {
  await withActor(actor, (tx) => tx.delete(connection).where(eq(connection.id, 1)));
}

export async function startPapierkramImport(
  actor: string,
  options: { wait?: boolean; fetch?: typeof globalThis.fetch; belegeAbJahr?: number } = {},
): Promise<string> {
  const [stored] = await db.select().from(connection).where(eq(connection.id, 1));
  if (!stored) throw new UserError("Hinterlege zuerst deinen Papierkram-Zugang.");

  const abruf: NonNullable<LexofficeImportProgress["papierkramAbruf"]> = { belegeAbJahr: options.belegeAbJahr };
  const progress: LexofficeImportProgress = {
    phase: "kontakte",
    contacts: 0,
    contactsLinked: 0,
    listed: 0,
    imported: 0,
    skipped: 0,
    files: 0,
    failed: [],
    papierkramAbruf: abruf,
  };
  const controller = new AbortController();
  const client = createPapierkramClient({
    domain: stored.domain,
    apiKey: decrypt(stored.ciphertext).toString("utf8"),
    signal: controller.signal,
    fetch: options.fetch,
    belegeAbJahr: options.belegeAbJahr,
    async onRemainingQuota(quota) {
      abruf.remainingQuota = quota;
      await saveProgress(actor, id, progress);
    },
  });
  await refreshImportRuns();
  const [run] = await withActor(actor, (tx) =>
    tx.insert(schema.lexofficeImports).values({ source: SOURCE, progress }).returning({ id: schema.lexofficeImports.id }),
  ).catch((error: unknown) => {
    if (isUniqueViolation(error, "lexoffice_imports_one_running")) throw new UserError("Ein Abruf läuft bereits.");
    throw error;
  });
  const id = run!.id;
  running.set(id, controller);

  const job = runPapierkramImport(actor, id, stored.domain, client, progress, controller.signal)
    .then(() => finish(id, progress, "fertig", null))
    .catch((error: unknown) => {
      if (controller.signal.aborted) return finish(id, progress, "abgebrochen", "Abgebrochen.");
      const quotaError = error instanceof PapierkramApiError && error.status === 429 ? error : undefined;
      if (quotaError) abruf.remainingQuota = quotaError.remainingQuota;
      const message = errorMessage(error);
      const remaining = quotaError?.remainingQuota;
      return finish(id, progress, "fehler", remaining === undefined ? message : `${message} API-Restkontingent: ${remaining}.`);
    })
    .catch((error: unknown) => console.error("Papierkram-Abruf: Abschluss nicht gespeichert", error))
    .finally(() => running.delete(id));

  if (options.wait) await job;
  return id;
}

export function cancelPapierkramImport(id: string): boolean {
  const controller = running.get(id);
  if (!controller) return false;
  controller.abort();
  return true;
}

async function saveProgress(actor: string, id: string, progress: LexofficeImportProgress) {
  await withActor(actor, (tx) => tx.update(schema.lexofficeImports).set({ progress, updatedAt: new Date() }).where(eq(schema.lexofficeImports.id, id)));
}

async function runPapierkramImport(
  actor: string,
  id: string,
  domain: string,
  client: ReturnType<typeof createPapierkramClient>,
  progress: LexofficeImportProgress,
  signal: AbortSignal,
): Promise<void> {
  // let: Der Abruf speichert seinen Fortschritt höchstens einmal pro Sekunde und merkt den letzten Schreibzeitpunkt.
  let lastSave = 0;
  const save = async (force = false) => {
    if (!force && Date.now() - lastSave < 1000) return;
    await saveProgress(actor, id, progress);
    lastSave = Date.now();
  };
  for await (const raw of client.list("companies")) {
    signal.throwIfAborted();
    const contactId = await savePapierkramContact(actor, domain, raw, progress).catch((error: unknown) => {
      if (!(error instanceof UserError)) throw error;
      progress.failed.push({ lexofficeId: `${domain}/contact/${raw.id}`, number: "", message: error.message });
      return null;
    });
    if (contactId) {
      for await (const person of client.people(raw.id)) {
        signal.throwIfAborted();
        await savePapierkramPerson(actor, contactId, person).catch((error: unknown) => {
          if (!(error instanceof UserError)) throw error;
          progress.failed.push({ lexofficeId: `${domain}/contact/${raw.id}/person/${person.id}`, number: "", message: error.message });
        });
      }
    }
    await save();
  }
  signal.throwIfAborted();
  progress.phase = "belege";
  await save(true);
  await importPapierkramVouchers(actor, id, domain, client, progress, signal, save);
  await importPapierkramEstimates(actor, id, domain, client, progress, signal, save);
  await importPapierkramBank(actor, id, domain, client, progress, signal, save);
  signal.throwIfAborted();
}
