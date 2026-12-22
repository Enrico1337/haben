import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { buildUstvaXml, TEST_HERSTELLER_ID } from "./xml.ts";

/**
 * Reihenfolge der Ereignisse am Kindprozess, die ein echter Prozess nicht verlässlich herstellt: Endet der Worker, bevor er die
 * Anfrage liest, meldet `send` den geschlossenen Kanal mal vor, mal nach `close` (unter Bun 1.5 auf Linux meist vorher).
 */
/** killMs: so lange braucht der Worker nach SIGKILL bis exit */
type Ablauf = { sendFehler?: Error; exitCode: number | null; ohneClose?: boolean; killMs?: number };

let ablauf: Ablauf;

vi.mock("node:child_process", () => ({
  spawn: () => {
    const child = Object.assign(new EventEmitter(), {
      stderr: new PassThrough(),
      exited: false,
      exitCode: null as number | null,
      signalCode: null as NodeJS.Signals | null,
      beenden(code: number | null, signal: NodeJS.Signals | null) {
        child.exited = true;
        child.exitCode = code;
        child.signalCode = signal;
        child.emit("exit", code, signal);
        // close erst, wenn auch stderr zu ist; hält ein Nachkomme es offen, kommt close nie
        if (!ablauf.ohneClose) setTimeout(() => child.emit("close", code, signal), 5);
      },
      kill(signal: NodeJS.Signals) {
        // Ein schon beendeter Prozess bekommt kein Signal mehr; close kam oder kommt mit seinem Exit-Code
        if (child.exited) return false;
        setTimeout(() => child.beenden(null, signal), ablauf.killMs ?? 5);
        return true;
      },
      send(_message: unknown, callback: (error: Error | null) => void) {
        setTimeout(() => callback(ablauf.sendFehler ?? null), 0);
        const { exitCode } = ablauf;
        if (exitCode !== null) {
          child.exited = true;
          setTimeout(() => child.beenden(exitCode, null), 20);
        }
        return true;
      },
    });
    return child;
  },
}));

const { EricProcessClient } = await import("./process-client.ts");

const xml = () =>
  buildUstvaXml({
    period: { year: 2026, month: 2 },
    steuernummer13: "9198011310010",
    figures: { kz81: 100_000, kz86: 0, kz66: 0, kz83: 19_000 },
    datenlieferant: { name: "A", strasse: "B", plz: "1", ort: "C" },
    herstellerId: TEST_HERSTELLER_ID,
    produktVersion: "0.1.0",
    test: true,
  });

const client = (timeoutMs = 2000) => new EricProcessClient({ ericHome: "/opt/eric", workerPath: "/x/worker.ts", timeoutMs });

describe("EricProcessClient, Anfrage über den IPC-Kanal scheitert", () => {
  beforeEach(() => {
    ablauf = { exitCode: null };
  });

  it("meldet den Exit-Code des Workers, auch wenn der geschlossene Kanal vor dem Ende des Prozesses gemeldet wird", async () => {
    ablauf = { sendFehler: new Error("Channel closed"), exitCode: 127 };
    const result = await client().validate(xml());
    expect(result.ok).toBe(false);
    expect(result.message).toBe("ERiC-Prozess abgestürzt (Exit-Code 127)");
  });

  it("meldet den Exit-Code nach einem Sendefehler auch, wenn close ausbleibt, statt bis zur Zeitüberschreitung zu warten", async () => {
    ablauf = { sendFehler: new Error("Channel closed"), exitCode: 127, ohneClose: true };
    const start = performance.now();
    const result = await client().validate(xml());
    expect(result.message).toBe("ERiC-Prozess abgestürzt (Exit-Code 127)");
    // Rückfall nach rund 1 s, nicht erst die Frist von 2 s
    expect(performance.now() - start).toBeLessThan(1800);
  });

  it("meldet den Sendefehler statt einer Zeitüberschreitung, wenn die Frist abläuft, nachdem der Worker schon beendet ist", async () => {
    ablauf = { sendFehler: new Error("Channel closed"), exitCode: null, ohneClose: true };
    const result = await client(100).validate(xml());
    expect(result.message).toBe("Anfrage an ERiC-Prozess fehlgeschlagen: Channel closed");
  });

  it("meldet den Sendefehler statt einer Zeitüberschreitung, wenn die Frist vor dem Ende des beendeten Workers abläuft", async () => {
    ablauf = { sendFehler: new Error("Channel closed"), exitCode: null, killMs: 300 };
    const result = await client(100).validate(xml());
    expect(result.message).toBe("Anfrage an ERiC-Prozess fehlgeschlagen: Channel closed");
  });

  it("startet nach einer Zeitüberschreitung keinen Rückfall mehr, der den Prozess eine Sekunde länger offen hält", async () => {
    const timer = vi.spyOn(globalThis, "setTimeout");
    onTestFinished(() => timer.mockRestore());
    const result = await client(50).validate(xml());
    expect(result.message).toBe("ERiC-Prozess nach 0 s abgebrochen (Zeitüberschreitung).");
    // exit des getöteten Workers kommt nach 5 ms
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(timer.mock.calls.filter(([, ms]) => ms === 1000)).toHaveLength(0);
  });

  it("meldet den Fehler beim Senden, wenn der Worker noch lief und deshalb beendet wurde", async () => {
    ablauf = { sendFehler: new Error("Channel closed"), exitCode: null };
    const result = await client().validate(xml());
    expect(result.ok).toBe(false);
    expect(result.message).toBe("Anfrage an ERiC-Prozess fehlgeschlagen: Channel closed");
  });
});
