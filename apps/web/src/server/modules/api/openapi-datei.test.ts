import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("../../../../../..", import.meta.url));

test("das Release bekommt die OpenAPI-Beschreibung ohne Umgebung einer Instanz (bun apps/web/src/server/modules/api/openapi-datei.ts)", () => {
  const ordner = mkdtempSync(join(tmpdir(), "openapi-"));
  const datei = join(ordner, "openapi.json");
  try {
    // Wie im Release-Job: ohne Datenbank, ohne Schlüssel; eine leere Variable gilt wie eine fehlende
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, DATABASE_URL: "" };
    const result = spawnSync("bun", ["apps/web/src/server/modules/api/openapi-datei.ts", datei], { cwd: root, env, encoding: "utf8", timeout: 60_000 });
    expect(result.status, result.stderr).toBe(0);
    const doc = JSON.parse(readFileSync(datei, "utf8"));
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.paths["/kontakte"].get).toBeDefined();
    expect(doc.components.schemas.WebhookCreate.properties.events.items.enum).toContain("rechnung.bezahlt");
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
});
