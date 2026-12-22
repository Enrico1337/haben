import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { EricConfig, EricRawResult, EricRequest } from "./eric.ts";
import type { WorkerRequest, WorkerResponse } from "./protocol.ts";
import { failure, type ElsterClient, type ElsterResult, type PostfachOptions, type PostfachResult, type SendOptions } from "./types.ts";
import { datenartVersionFromXml, testmerkerMismatch } from "./xml.ts";

export const DEFAULT_TIMEOUT_MS = 120_000;
export const DEFAULT_WORKER_PATH = fileURLToPath(new URL("./worker.ts", import.meta.url));
/**
 * So lange wartet der Client nach dem Ende des Workers auf close, das auch stderr abschließt. Hält ein Nachkomme des
 * Worker-Befehls stderr offen, käme close nie, und der Aufruf hinge bis zur Zeitüberschreitung.
 */
const CLOSE_NACH_EXIT_MS = 1000;

export interface EricProcessClientOptions extends EricConfig {
  timeoutMs?: number;
  /** Austauschbar für Tests */
  workerPath?: string;
  /**
   * Befehl, der den Worker startet (worker.ts kommt als letztes Argument dazu); ohne Angabe dieselbe Laufzeit wie
   * die App. ERiC gibt es nur für Linux x86_64: Auf anderen Rechnern startet ein solcher Befehl den Worker als
   * x86_64-Prozess, etwa emuliert mit QEMU (ERIC_WORKER_COMMAND, siehe docs/installation-anbindungen.md).
   */
  workerCommand?: readonly string[] | undefined;
}

/**
 * Startet den Worker mit derselben Laufzeit wie die App (Bun führt worker.ts direkt aus) oder mit workerCommand,
 * über sh ohne Core-Dump: Der Dump eines abgestürzten Bun-Prozesses ist mehrere GB groß (reservierter Speicher).
 * Wo ein Dienst ihn annimmt (apport, systemd-coredump), käme die Meldung des Absturzes erst nach Sekunden bis
 * Minuten, und auf dem Host landeten GB pro Absturz von ERiC. exec behält den IPC-Kanal (NODE_CHANNEL_FD).
 *
 * Bun liest beim Start die `.env` im Arbeitsverzeichnis und holte so zurück, was workerEnvironment herausnimmt (in der
 * Entwicklung liegt dort `apps/web/.env` mit Schlüsseln und DATABASE_URL). Deshalb `--no-env-file` beim eigenen Start
 * und als Arbeitsverzeichnis das des Workers statt dem der App, auch bei einem Worker-Befehl.
 */
function spawnWorker(workerPath: string, command: readonly string[] = [process.execPath, "--no-env-file"]) {
  return spawn("/bin/sh", ["-c", 'ulimit -c 0 && exec "$@"', "sh", ...command, workerPath], {
    stdio: ["ignore", "ignore", "pipe", "ipc"],
    serialization: "json",
    env: workerEnvironment(),
    cwd: dirname(workerPath),
  });
}

/** Variablen der App, die der Worker nicht braucht, weil er seine Konfiguration über den IPC-Kanal bekommt. */
const WORKER_BLOCKED_ENV = new Set(["HABEN_SETUP_CODE", "HABEN_SETUP_CODE_FILE", "ENABLE_BANKING_KEY", "ENABLE_BANKING_KEY_FILE"]);
/** DATABASE_URL auch mit Vorsilbe: MIGRATION_DATABASE_URL (Eigentümer), TEST_DATABASE_URL, E2E_DATABASE_URL */
const WORKER_BLOCKED_ENV_PATTERN = /DATABASE_URL|SECRET|PASSWORD|PASSWD|TOKEN|API_KEY|ENCRYPTION_KEY|PRIVATE_KEY/i;

/**
 * Die Umgebung des Workers: die der App ohne Schlüssel, Zugangsdaten und Datenbankadresse. ERiC ist Software eines
 * Dritten; ein Fehler darin soll nicht an `BETTER_AUTH_SECRET`, `HABEN_ENCRYPTION_KEY` oder `DATABASE_URL` kommen.
 * Alles andere (PATH, Sprache, ERIC_*, Variablen eines Worker-Befehls wie QEMU) bleibt unverändert.
 */
export function workerEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !WORKER_BLOCKED_ENV.has(name) && !WORKER_BLOCKED_ENV_PATTERN.test(name)));
}

/** Führt jeden ERiC-Aufruf in einem eigenen, kurzlebigen Kindprozess aus. */
export class EricProcessClient implements ElsterClient {
  readonly #options: EricProcessClientOptions;

  constructor(options: EricProcessClientOptions) {
    this.#options = options;
  }

  async validate(xml: string): Promise<ElsterResult> {
    const datenartVersion = datenartVersionFromXml(xml);
    if (!datenartVersion) return failure("Datenart-Version im XML nicht gefunden.");
    return this.#inTempDir(async (dir) => (await this.#run({ op: "validate", xml, datenartVersion }, dir)).result);
  }

  async send(xml: string, certificate: Uint8Array, pin: string, options: SendOptions): Promise<ElsterResult> {
    const datenartVersion = datenartVersionFromXml(xml);
    if (!datenartVersion) return failure("Datenart-Version im XML nicht gefunden.");
    const mismatch = testmerkerMismatch(xml, options.test);
    if (mismatch) return failure(mismatch);

    return this.#withCertificate(certificate, async (dir, certificatePath) => {
      const pdfPath = options.print === false ? undefined : join(dir, "protokoll.pdf");
      const { result } = await this.#run({ op: "send", xml, datenartVersion, certificatePath, pin, ...(pdfPath ? { pdfPath } : {}) }, dir);
      const pdf = pdfPath ? await readFile(pdfPath).catch(() => undefined) : undefined;
      return pdf ? { ...result, pdf: new Uint8Array(pdf) } : result;
    });
  }

  async fetchPostfach(xml: string, certificate: Uint8Array, pin: string, options: PostfachOptions): Promise<PostfachResult> {
    const leer = { bereitstellungen: [], dateien: [] };
    const datenartVersion = datenartVersionFromXml(xml);
    if (datenartVersion !== "PostfachAnfrage_32") return { ...failure("Keine PostfachAnfrage (Version 32)."), ...leer };
    const mismatch = testmerkerMismatch(xml, options.test);
    if (mismatch) return { ...failure(mismatch), ...leer };

    return this.#withCertificate(certificate, async (dir, certificatePath) => {
      const { result, raw } = await this.#run({ op: "postfach", xml, datenartVersion, certificatePath, pin, herstellerId: options.herstellerId }, dir);
      const postfach = raw?.postfach;
      return {
        ...result,
        bereitstellungen: postfach?.bereitstellungen ?? [],
        dateien: (postfach?.dateien ?? []).map((datei) => ({
          referenzId: datei.referenzId,
          ...(datei.base64 !== undefined ? { inhalt: new Uint8Array(Buffer.from(datei.base64, "base64")) } : {}),
          ...(datei.fehler !== undefined ? { fehler: datei.fehler } : {}),
        })),
      };
    });
  }

  /** Eigenes Temp-Verzeichnis je Aufruf (mkdtemp: 0700) für Zertifikat, Protokoll und Logs; wird danach gelöscht. */
  async #inTempDir<T>(run: (dir: string) => Promise<T>): Promise<T> {
    const dir = await mkdtemp(join(tmpdir(), "haben-eric-"));
    try {
      return await run(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  async #withCertificate<T>(certificate: Uint8Array, run: (dir: string, certificatePath: string) => Promise<T>): Promise<T> {
    return this.#inTempDir(async (dir) => {
      const certificatePath = join(dir, "zertifikat.pfx");
      await writeFile(certificatePath, certificate, { mode: 0o600, flag: "wx" });
      return run(dir, certificatePath);
    });
  }

  /** tempDir: Logs von ERiC und Otto landen dort, wenn kein ERIC_LOG_DIR gesetzt ist */
  async #run(request: EricRequest, tempDir: string): Promise<{ result: ElsterResult; raw?: EricRawResult }> {
    const { timeoutMs = DEFAULT_TIMEOUT_MS, workerPath = DEFAULT_WORKER_PATH } = this.#options;
    const config: EricConfig = { ericHome: this.#options.ericHome, logDir: this.#options.logDir ?? tempDir };

    return new Promise<{ result: ElsterResult; raw?: EricRawResult }>((resolve) => {
      let response: WorkerResponse | undefined;
      let settled = false;
      let stderr = "";
      /**
       * Fehler aus child.send, gemeldet erst mit dem Ende des Workers; exit: schon beobachtetes Ende; rueckfall: Meldung,
       * falls close danach ausbleibt
       */
      const senden: {
        fehler?: Error;
        exit?: { code: number | null; signal: NodeJS.Signals | null };
        rueckfall?: ReturnType<typeof setTimeout>;
      } = {};

      const finish = (result: ElsterResult, raw?: EricRawResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(senden.rueckfall);
        resolve(raw ? { result, raw } : { result });
      };

      const child = spawnWorker(workerPath, this.#options.workerCommand);

      /** Beendet mit der Antwort des Workers, falls schon eine da ist */
      const finishWithResponse = (): boolean => {
        if (response?.type === "result") finish(toElsterResult(response.result), response.result);
        else if (response?.type === "error") finish(failure(response.message));
        return response !== undefined;
      };

      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        // Hängt der Prozess erst nach der Antwort (z. B. beim Beenden von ERiC), gilt die Antwort; ist er schon beendet
        // und wartet nur close auf stderr, gilt sein Ende; ist nur der Sendefehler bekannt, gilt der
        if (finishWithResponse()) return;
        if (senden.exit) finish(endeMeldung(senden.exit.code, senden.exit.signal, senden.fehler, stderr));
        else if (senden.fehler) finish(failure(`Anfrage an ERiC-Prozess fehlgeschlagen: ${senden.fehler.message}`));
        else finish(failure(`ERiC-Prozess nach ${Math.round(timeoutMs / 1000)} s abgebrochen (Zeitüberschreitung).`));
      }, timeoutMs);

      child.stderr?.setEncoding("utf8");
      child.stderr?.on("data", (chunk: string) => {
        stderr = (stderr + chunk).slice(-2000);
      });
      child.on("message", (message: WorkerResponse) => {
        response = message;
      });
      child.on("error", (error) => {
        child.kill("SIGKILL");
        finish(failure(`ERiC-Prozess konnte nicht gestartet werden: ${error.message}`));
      });
      const ende = (code: number | null, signal: NodeJS.Signals | null) => {
        if (!finishWithResponse()) finish(endeMeldung(code, signal, senden.fehler, stderr));
      };
      child.on("close", ende);
      child.on("exit", (code, signal) => {
        senden.exit = { code, signal };
        // Steht das Ergebnis schon fest (Antwort, Zeitüberschreitung), hielte der Timer den Prozess nur eine Sekunde offen
        if (settled) return;
        senden.rueckfall = setTimeout(() => ende(code, signal), CLOSE_NACH_EXIT_MS);
      });

      const message: WorkerRequest = { type: "request", config, request };
      // Den Fehler meldet erst das Ende des Workers: Der Kanal schließt auch, wenn der Worker gerade endet, und das kann vorher ankommen
      child.send(message, (error) => {
        if (!error) return;
        senden.fehler = error;
        child.kill("SIGKILL");
      });
    });
  }
}

/** Meldung, wenn der Worker ohne Antwort endet */
function endeMeldung(code: number | null, signal: NodeJS.Signals | null, sendefehler: Error | undefined, stderr: string): ElsterResult {
  // Nur wenn wir den Worker wegen des Sendefehlers beendet haben; ein Worker, der schon vorher endete (etwa ein fehlender
  // Worker-Befehl), schließt damit auch den Kanal, und sein Exit-Code sagt mehr
  if (sendefehler && signal === "SIGKILL") return failure(`Anfrage an ERiC-Prozess fehlgeschlagen: ${sendefehler.message}`);
  const grund = signal ? `Signal ${signal}` : `Exit-Code ${code}`;
  const detail = stderr.trim() ? `: ${stderr.trim().split("\n").slice(-3).join(" ")}` : "";
  return failure(`ERiC-Prozess abgestürzt (${grund})${detail}`);
}

function toElsterResult(raw: EricRawResult): ElsterResult {
  return {
    ok: raw.code === 0,
    code: raw.code,
    message: raw.message,
    responseXml: raw.responseXml,
    serverResponseXml: raw.serverResponseXml,
    ...(raw.transferTicket ? { transferTicket: raw.transferTicket } : {}),
  };
}
