/*
 * OpenAPI-Beschreibung von /api/v1, wie eine Instanz sie unter /api/v1/openapi.json liefert (#3572).
 * Aufruf: bun apps/web/src/server/modules/api/openapi-datei.ts <datei>. Der Release-Workflow hängt die Datei als haben-openapi-X.Y.Z.json an das GitHub-Release,
 * damit Anbindungen jede Version ohne eigene Instanz vergleichen können.
 */
import { writeFileSync } from "node:fs";

const datei = process.argv[2];
if (!datei) throw new Error("Aufruf: bun apps/web/src/server/modules/api/openapi-datei.ts <datei>");

// Der Import prüft die Pflichtvariablen der Umgebung; die Beschreibung braucht keine davon. Leer gilt wie fehlend.
process.env.DATABASE_URL ||= "postgres://openapi@localhost/openapi";
process.env.BETTER_AUTH_SECRET ||= "platzhalter-nur-fuer-die-openapi-beschreibung";
process.env.BETTER_AUTH_URL ||= "http://localhost";
process.env.HABEN_ENCRYPTION_KEY ||= Buffer.alloc(32).toString("base64");

const { openApiDocument } = await import("./openapi.ts");
writeFileSync(datei, `${JSON.stringify(openApiDocument(), null, 2)}\n`);
