import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

/*
 * Die Regel steht in kein-void-vor-abfrage.grit und läuft mit `bun run lint` (biome.jsonc, plugins). Hier wird sie an
 * kleinen Beispielen geprüft: Biome liest die Datei im Repo, weil es Plugins nur dort mit der Konfiguration lädt.
 */

const root = fileURLToPath(new URL("../..", import.meta.url));
const probe = fileURLToPath(new URL(`zz-probe-${process.pid}.ts`, import.meta.url));

afterAll(() => rmSync(probe, { force: true }));

/** Meldungen der Regel für diese Anweisung: Zahl der Fehler im Ergebnis von `biome lint` */
function findings(statement: string): number {
  writeFileSync(
    probe,
    `declare const db: any;\ndeclare const tx: any;\ndeclare const andere: any;\ndeclare const t: any;\nexport async function probe() {\n  ${statement}\n}\n`,
  );
  const result = spawnSync("bun", ["--bun", "biome", "lint", "--only=plugin", probe], { cwd: root, encoding: "utf8", timeout: 60_000 });
  return Number(/Found (\d+) error/.exec(`${result.stdout}${result.stderr}`)?.[1] ?? 0);
}

describe("Kein void vor einer Abfrage", () => {
  it.each([
    ["void db.update(t).set({ a: 1 }).where(t.id);", "update"],
    ["void tx.insert(t).values({ a: 1 });", "in einer Transaktion"],
    ["void db\n    .delete(t)\n    .where(t.id);", "über mehrere Zeilen"],
    ['void db.execute("select 1");', "rohes SQL"],
    ["return () => void db.update(t).set({ a: 1 });", "in einem Rückruf"],
    ["void db.update(t).set({ a: tx.select().then(String) });", ".then(…) nur in einem Argument"],
  ])("meldet %s (%s)", (statement) => {
    expect(findings(statement)).toBe(1);
  });

  it.each([
    ["await db.update(t).set({ a: 1 });", "mit await"],
    ["void db.update(t).set({ a: 1 }).catch(console.error);", ".catch(…) schickt sie ab"],
    ["void db.select().from(t).then(String, console.error);", ".then(…) schickt sie ab"],
    ["void db.update(t).set({ a: 1 }).execute();", ".execute() startet sofort"],
    ["void db.transaction(async () => {}, { accessMode: 'read only' });", "transaction startet sofort"],
    ["void andere.update(t);", "anderes Objekt"],
  ])("lässt %s zu (%s)", (statement) => {
    expect(findings(statement)).toBe(0);
  });
});
