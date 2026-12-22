/**
 * Grenze für Vorgänge, die unter einer Sperre auf weiteren Verbindungen arbeiten, etwa der Versand je Rechnung unter
 * `underSendLock` (modules/elster). Deren Transaktion belegt eine Verbindung, solange die Arbeit läuft, und die Arbeit braucht
 * weitere aus demselben Pool (10, index.ts). Hielten so viele Sperren den Pool, wie er Verbindungen hat, warteten alle
 * aufeinander; darum warten weitere Aufrufe hier, ohne Verbindung.
 *
 * Bewusst je Kopie des Moduls und nicht über globalThis: Im Build hat jede Kopie von index.ts ihren eigenen Pool.
 */
const plaetze = { frei: 4, wartend: [] as (() => void)[] };

/** Führt `work` aus, sobald ein Platz frei ist, in der Reihenfolge der Aufrufe; der Platz wird auch nach einem Fehler frei */
export async function mitSperrPlatz<T>(work: () => Promise<T>): Promise<T> {
  if (plaetze.frei > 0) plaetze.frei--;
  else await new Promise<void>((resolve) => plaetze.wartend.push(resolve));
  try {
    return await work();
  } finally {
    // Der Platz geht direkt an den nächsten Wartenden
    const naechster = plaetze.wartend.shift();
    if (naechster) naechster();
    else plaetze.frei++;
  }
}
