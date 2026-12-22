import { beforeAll, describe, expect, it } from "vitest";

/** Alle Werte unter `key` irgendwo im Dokument */
function collect(value: unknown, key: string, found: unknown[] = []): unknown[] {
  if (Array.isArray(value)) for (const item of value) collect(item, key, found);
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === key) found.push(v);
      collect(v, key, found);
    }
  }
  return found;
}

describe("OpenAPI-Beschreibung der REST-API", () => {
  let doc: ReturnType<typeof import("./openapi.ts").openApiDocument>;
  let routes: typeof import("./routes.ts").API_ROUTES;

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: process.env.DATABASE_URL ?? "postgres://localhost/haben",
      BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? "x".repeat(32),
      BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? "https://haben.example.de",
      HABEN_ENCRYPTION_KEY: process.env.HABEN_ENCRYPTION_KEY ?? Buffer.alloc(32).toString("base64"),
    });
    doc = (await import("./openapi.ts")).openApiDocument();
    routes = (await import("./routes.ts")).API_ROUTES;
  });

  it("ist OpenAPI 3.1 mit Bearer-Token und einem Recht je Endpunkt", () => {
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.servers).toEqual([{ url: "/api/v1" }]);
    expect(doc.components.securitySchemes.token).toMatchObject({ type: "http", scheme: "bearer" });
    for (const route of routes) {
      const op = (doc.paths[route.path] as Record<string, { security: unknown; operationId: string }>)[route.method.toLowerCase()]!;
      expect(op.security, `${route.method} ${route.path}`).toEqual([{ token: [route.scope] }]);
    }
    const ids = collect(doc.paths, "operationId");
    expect(new Set(ids).size).toBe(routes.length);
  });

  it("jeder Verweis zeigt auf ein Schema in components, keines bringt einen eigenen Dialekt mit", () => {
    const refs = collect(doc, "$ref") as string[];
    expect(refs.length).toBeGreaterThan(10);
    for (const ref of refs) {
      expect(ref).toMatch(/^#\/components\/schemas\//);
      expect(doc.components.schemas, ref).toHaveProperty(ref.split("/").pop()!);
    }
    expect(collect(doc.components, "$schema")).toEqual([]);
    expect(collect(doc.components, "$id")).toEqual([]);
  });

  it("beschreibt Artikelabruf, Anlage und Teiländerung mit den passenden Rechten", () => {
    expect(doc.paths["/artikel"]).toMatchObject({
      get: {
        security: [{ token: ["artikel:lesen"] }],
        responses: { 200: { content: { "application/json": { schema: { $ref: "#/components/schemas/ArticleList" } } } } },
      },
      post: {
        security: [{ token: ["artikel:schreiben"] }],
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/ArticleCreate" } } } },
        responses: { 422: { description: "Die Einheit ist in Haben nicht bekannt" } },
      },
    });
    expect(doc.paths["/artikel/{id}"]).toMatchObject({
      get: { security: [{ token: ["artikel:lesen"] }] },
      patch: {
        security: [{ token: ["artikel:schreiben"] }],
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/ArticlePatch" } } } },
        responses: { 422: { description: "Die Einheit ist in Haben nicht bekannt oder der neue Einzelpreis liegt unter einem festen Kundenrabatt" } },
      },
    });
    expect(doc.components.schemas.ArticleCreate).toMatchObject({
      additionalProperties: false,
      required: ["description", "unit", "unitPrice", "taxRate"],
      // Bis 2^53 wie jede Cent-Spalte, nicht mehr 32 Bit (#2587)
      properties: { unitPrice: { type: "integer", maximum: Number.MAX_SAFE_INTEGER } },
    });
    expect(doc.components.schemas.ArticlePatch).toMatchObject({ additionalProperties: false });
    expect(doc.components.schemas.ArticlePatch).not.toHaveProperty("required");
  });

  it("beschreibt Ändern und Löschen wiederkehrender Vorlagen mit eigenem Recht und Konfliktantwort", () => {
    expect(doc.paths["/rechnungen/wiederkehrend/{id}"]).toMatchObject({
      patch: {
        security: [{ token: ["rechnungen:vorlagen-bearbeiten"] }],
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/RecurringInvoicePatch" } } } },
        responses: { 200: { description: expect.any(String) }, 409: { description: "Die Vorlage ist aktiv" } },
      },
      delete: {
        security: [{ token: ["rechnungen:vorlagen-bearbeiten"] }],
        responses: { 204: { description: "Gelöscht" }, 409: { description: "Eine aus der Vorlage erzeugte Rechnung oder ein Entwurf ist vorhanden" } },
      },
    });
    expect(doc.components.schemas.RecurringInvoicePatch).toMatchObject({ additionalProperties: false });
    expect(doc.components.schemas.RecurringInvoicePatch).not.toHaveProperty("required");
    expect(doc.components.schemas.RecurringInvoicePatch).not.toHaveProperty("properties.active");
  });

  it("beschreibt den REST-Import von Bankumsätzen mit eigenem Recht, Vertrag als Eingabe und den Fehlern (#306)", () => {
    expect(doc.paths["/bankimporte"]).toMatchObject({
      post: {
        security: [{ token: ["bank:importieren"] }],
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/BankImport" } } } },
        responses: {
          201: { content: { "application/json": { schema: { $ref: "#/components/schemas/BankImportResult" } } } },
          200: { content: { "application/json": { schema: { $ref: "#/components/schemas/BankImportResult" } } } },
        },
      },
    });
    expect(Object.keys((doc.paths["/bankimporte"] as { post: { responses: object } }).post.responses)).toEqual(
      expect.arrayContaining(["404", "409", "413", "422"]),
    );
    expect(doc.paths["/bankquellen"]).toMatchObject({ get: { security: [{ token: ["bank:importieren"] }] } });
    const lieferung = doc.components.schemas.BankImport as { required: string[]; properties: Record<string, unknown> };
    expect(lieferung.required).toEqual(
      expect.arrayContaining(["contractVersion", "provider", "externalAccountId", "idempotencyKey", "coverage", "part", "movements"]),
    );
  });

  it("beschreibt Angebote mit eigenen Rechten zum Lesen und für Entwürfe, mit der Art jeder Position", () => {
    expect(Object.keys(doc.paths["/angebote"]!)).toEqual(["get", "post"]);
    expect(Object.keys(doc.paths["/angebote/{id}"]!)).toEqual(["get", "patch", "delete"]);
    expect(doc.paths["/angebote"]).toMatchObject({
      get: {
        security: [{ token: ["angebote:lesen"] }],
        responses: { 200: { content: { "application/json": { schema: { $ref: "#/components/schemas/QuoteList" } } } } },
      },
      post: {
        security: [{ token: ["angebote:entwuerfe"] }],
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/QuoteDraftCreate" } } } },
        responses: {
          200: { content: { "application/json": { schema: { $ref: "#/components/schemas/Quote" } } } },
          201: { content: { "application/json": { schema: { $ref: "#/components/schemas/Quote" } } } },
        },
      },
    });
    expect(doc.paths["/angebote/{id}"]).toMatchObject({
      get: { responses: { 200: { content: { "application/json": { schema: { $ref: "#/components/schemas/Quote" } } } } } },
      patch: {
        security: [{ token: ["angebote:entwuerfe"] }],
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/QuoteDraftPatch" } } } },
        responses: { 409: { description: expect.stringMatching(/^Das Angebot ist festgeschrieben, oder Gesamtrabatt bzw\. Zahlungsplan/) } },
      },
      delete: { security: [{ token: ["angebote:entwuerfe"] }], responses: { 204: { description: "Gelöscht" } } },
    });
    const lines = (doc.components.schemas.Quote as { properties: { lines: unknown } }).properties.lines;
    expect(JSON.stringify(lines)).toContain('"alternative"');
    // Rabatte, Zahlungsplan und Ansprechpartner bleiben der Oberfläche vorbehalten
    const create = doc.components.schemas.QuoteDraftCreate as { additionalProperties: boolean; required: string[]; properties: Record<string, unknown> };
    expect(create).toMatchObject({ additionalProperties: false, required: ["lines"] });
    expect(create.properties).toHaveProperty("validUntil");
    for (const field of ["externalSource", "externalId"]) {
      expect(create.properties).toHaveProperty(field);
      expect((doc.components.schemas.QuoteDraftPatch as { properties: object }).properties).not.toHaveProperty(field);
    }
    for (const field of ["discount", "paymentPlan", "contactPersonId"]) expect(create.properties).not.toHaveProperty(field);
    expect(doc.components.schemas.QuoteDraftPatch).not.toHaveProperty("required");
    const line = doc.components.schemas.QuoteLineInput as { additionalProperties: boolean; properties: Record<string, unknown> };
    expect(line.additionalProperties).toBe(false);
    expect(JSON.stringify(line.properties.kind)).toContain('"alternative"');
    expect(line.properties).not.toHaveProperty("discount");
  });

  it("nennt für Angebotsentwürfe keine Vorgabe, die der Server nicht nimmt; ein Client, der sie mitschickt, überschriebe den Entwurf", () => {
    // Anlegen: Kopftext aus den Textbausteinen, Steuer aus den Firmendaten, Sprache des Kontakts, nicht "", regulaer, de
    const create = doc.components.schemas.QuoteDraftCreate as { properties: Record<string, object> };
    for (const field of ["intro", "taxTreatment", "language"]) expect(create.properties[field], field).not.toHaveProperty("default");
    // Ändern: ein ungenanntes Feld bleibt, wie es ist
    expect(collect(doc.components.schemas.QuoteDraftPatch, "default")).toEqual([]);
  });

  it("beschreibt Einheiten: Cent, Basispunkte, Tausendstel", () => {
    const line = doc.components.schemas.InvoiceLineInput as { properties: Record<string, { description?: string; type?: string }>; required: string[] };
    expect(line.properties.quantity!.description).toMatch(/Tausendsteln/);
    expect(line.properties.quantity!.type).toBe("integer");
    expect(line.properties.unitPrice!.description).toMatch(/Cent/);
    expect(line.properties.taxRate!.description).toMatch(/Basispunkten/);
    expect(line.required).toEqual(expect.arrayContaining(["description", "quantity", "unit", "unitPrice", "taxRate"]));
    // Seit den eigenen Einheiten (#748) ist die Einheit Text statt Aufzählung; die Beschreibung nennt, was geht
    expect(line.properties.unit!.description).toMatch(/Std\., Tag, Monat, Stk\., Psch\., km.*eigenen Einheit/);
    const invoice = doc.components.schemas.Invoice as { properties: Record<string, { description?: string }> };
    expect(invoice.properties.gross!.description).toMatch(/Cent/);
    expect(doc.info.description).toMatch(/Basispunkten/);
  });

  it("Eingaben sind streng: unbekannte Felder abgelehnt, die externe Referenz beschrieben", () => {
    const create = doc.components.schemas.InvoiceDraftCreate as { additionalProperties: boolean; required: string[]; properties: Record<string, unknown> };
    expect(create.additionalProperties).toBe(false);
    expect(create.required).toEqual(["lines"]);
    expect(create.properties).toHaveProperty("externalSource");
    expect(create.properties).not.toHaveProperty("variant");
    const patch = doc.components.schemas.InvoiceDraftPatch as { properties: Record<string, unknown> };
    expect(patch.properties).not.toHaveProperty("externalId");
    const position = doc.components.schemas.InvoiceLineInput as { additionalProperties: boolean; properties: Record<string, unknown> };
    expect(position.additionalProperties).toBe(false);
    expect(position.properties).not.toHaveProperty("kost1Id");
    expect(position.properties).not.toHaveProperty("kost2Id");
    const contact = doc.components.schemas.ContactCreate as { required: string[] };
    expect(contact.required).toEqual(["name"]);
  });

  it("nennt 409 mit existingId, wenn die externe Referenz eine stornierte Rechnung trifft (#1315)", () => {
    for (const path of ["/rechnungen", "/angebote/{id}/rechnung", "/auftragsbestaetigungen/{id}/rechnung"]) {
      const responses = (doc.paths[path] as { post: { responses: Record<string, { description: string }> } }).post.responses;
      expect(responses["200"]!.description, path).toMatch(/nicht stornierte Rechnung/);
      expect(responses["409"]!.description, path).toMatch(/Referenz ist storniert.*existingId/);
    }
  });

  it("beschreibt den Beleg-Upload als multipart/form-data mit genau einer Datei", () => {
    const post = (doc.paths["/belege"] as Record<string, { requestBody: { content: Record<string, { schema: { $ref: string } }> }; responses: object }>).post!;
    expect(Object.keys(post.requestBody.content)).toEqual(["multipart/form-data"]);
    expect(post.requestBody.content["multipart/form-data"]!.schema.$ref).toBe("#/components/schemas/DocumentUpload");
    expect(Object.keys(post.responses)).toEqual(expect.arrayContaining(["200", "201", "409", "413", "415"]));
    const upload = doc.components.schemas.DocumentUpload as {
      additionalProperties: boolean;
      required?: string[];
      properties: Record<string, { type?: string; contentMediaType?: string; description?: string }>;
    };
    expect(upload.additionalProperties).toBe(false);
    // Die Datei in datei oder file (Paperless-ngx, #104), genau eines davon
    expect(upload.required ?? []).toEqual([]);
    expect(upload.properties.datei).toMatchObject({ type: "string", contentMediaType: "application/octet-stream" });
    expect(upload.properties.datei!.description).toMatch(/20 MB/);
    expect(upload.properties.file).toMatchObject({ type: "string", contentMediaType: "application/octet-stream" });
    expect(upload.properties.file!.description).toMatch(/Paperless/);
    const encoding = (post.requestBody.content["multipart/form-data"] as unknown as { encoding: Record<string, unknown> }).encoding;
    expect(Object.keys(encoding).sort()).toEqual(["datei", "file"]);
    expect(upload.properties).toHaveProperty("externalSource");
    expect(upload.properties).not.toHaveProperty("supplierName");
    const get = (doc.paths["/belege/{id}"] as Record<string, { security: unknown }>).get!;
    expect(get.security).toEqual([{ token: ["belege:lesen"] }]);
    expect(post).toMatchObject({ security: [{ token: ["belege:anlegen"] }] });
    const status = (doc.components.schemas.Document as { properties: Record<string, { enum?: string[]; description?: string }> }).properties.status!;
    expect(status.enum).toEqual(["neu", "gebucht", "wartend"]);
    expect(status.description).toMatch(/Zu prüfen/);
  });

  it("beschreibt Anhänge am Rechnungsentwurf: nur PDF im Feld datei, Lesen und Ändern mit den Rechten der Rechnungen (#272)", () => {
    type Op = {
      security: unknown;
      requestBody?: { content: Record<string, { schema: { $ref: string }; encoding: Record<string, { contentType: string }> }> };
      responses: Record<string, { description: string }>;
    };
    const paths = doc.paths as Record<string, Record<string, Op>>;
    const collection = paths["/rechnungen/{id}/anhaenge"]!;
    expect(collection.get!.security).toEqual([{ token: ["rechnungen:lesen"] }]);
    const post = collection.post!;
    expect(post.security).toEqual([{ token: ["rechnungen:entwuerfe"] }]);
    const multipart = post.requestBody!.content["multipart/form-data"]!;
    expect(multipart.schema.$ref).toBe("#/components/schemas/InvoiceAttachmentUpload");
    expect(multipart.encoding).toEqual({ datei: { contentType: "application/pdf" } });
    expect(Object.keys(post.responses)).toEqual(expect.arrayContaining(["200", "201", "409", "413", "415", "422"]));
    expect(post.responses["415"]!.description).toMatch(/kein PDF/);
    expect(post.responses["415"]!.description).not.toMatch(/Bild/);
    const upload = doc.components.schemas.InvoiceAttachmentUpload as { additionalProperties: boolean; required?: string[]; properties: object };
    expect(upload.additionalProperties).toBe(false);
    expect(upload.required).toEqual(["datei"]);
    expect(Object.keys(upload.properties)).toEqual(["datei"]);
    const remove = paths["/rechnungen/{id}/anhaenge/{anhangId}"]!.delete!;
    expect(remove.security).toEqual([{ token: ["rechnungen:entwuerfe"] }]);
    expect(Object.keys(remove.responses)).toEqual(expect.arrayContaining(["204", "404", "409"]));
    // Der Beleg-Upload behält seine Formate
    const belege = paths["/belege"]!.post!.requestBody!.content["multipart/form-data"]!;
    expect(belege.encoding.datei!.contentType).toMatch(/image\/jpeg/);
  });

  it("beschreibt das PDF festgeschriebener Rechnungen und Angebote als Datei mit dem Lese-Recht (#2427)", () => {
    type Op = { security: unknown; responses: Record<string, { content?: Record<string, unknown> }> };
    const paths = doc.paths as Record<string, Record<string, Op>>;
    for (const [path, scope] of [
      ["/rechnungen/{id}/pdf", "rechnungen:lesen"],
      ["/angebote/{id}/pdf", "angebote:lesen"],
    ] as const) {
      const get = paths[path]!.get!;
      expect(get.security, path).toEqual([{ token: [scope] }]);
      expect(get.responses["200"]!.content, path).toEqual({ "application/pdf": {} });
      expect(Object.keys(get.responses), path).toEqual(expect.arrayContaining(["403", "404", "409"]));
    }
  });

  it("jede Vorlage im Pfad ist als Pfadparameter beschrieben, auch {anhangId}", () => {
    const paths = doc.paths as Record<string, Record<string, { parameters?: { name: string; in: string }[] }>>;
    for (const [path, operations] of Object.entries(paths)) {
      const expected = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => name);
      for (const [method, op] of Object.entries(operations)) {
        const declared = (op.parameters ?? []).filter((p) => p.in === "path").map((p) => p.name);
        expect(declared, `${method.toUpperCase()} ${path}`).toEqual(expected);
      }
    }
  });

  it("beschreibt Lastschriftmandate mit eigenen Rechten, Stichtag und Wiederholung (#2637)", () => {
    expect(doc.paths["/kontakte/{id}/mandate"]).toMatchObject({
      get: { security: [{ token: ["mandate:lesen"] }], tags: ["Lastschriftmandate"] },
      post: {
        security: [{ token: ["mandate:schreiben"] }],
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/MandateCreate" } } } },
        responses: {
          201: { content: { "application/json": { schema: { $ref: "#/components/schemas/MandateCreated" } } } },
          200: { content: { "application/json": { schema: { $ref: "#/components/schemas/MandateCreated" } } } },
          409: { description: expect.stringContaining("existingId") },
        },
      },
    });
    const list = (doc.paths["/kontakte/{id}/mandate"] as { get: { parameters: { name: string }[] } }).get;
    expect(list.parameters.map((p) => p.name)).toEqual(expect.arrayContaining(["id", "am", "limit", "offset"]));
    expect(doc.paths["/mandate/{id}"]).toMatchObject({ get: { security: [{ token: ["mandate:lesen"] }] } });
    expect(doc.paths["/mandate/{id}/widerruf"]).toMatchObject({
      post: {
        security: [{ token: ["mandate:schreiben"] }],
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/MandateRevocation" } } } },
        responses: { 200: { content: { "application/json": { schema: { $ref: "#/components/schemas/MandateRevoked" } } } } },
      },
    });
    expect(doc.components.schemas.MandateCreate).toMatchObject({
      additionalProperties: false,
      required: expect.arrayContaining(["reference", "signedOn", "scheme", "firstSequence", "debtorName", "debtorIban"]),
    });
    expect(doc.components.securitySchemes.token.description).toContain("mandate:schreiben");
  });

  it("Listen haben Query-Parameter mit Grenzen", () => {
    const list = (doc.paths["/rechnungen"] as { get: { parameters: { name: string; in: string; schema: Record<string, unknown> }[] } }).get;
    const names = list.parameters.map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(["status", "externalSource", "externalId", "limit", "offset"]));
    expect(list.parameters.find((p) => p.name === "limit")!.schema).toMatchObject({ type: "integer", minimum: 1, maximum: 500, default: 100 });
  });

  it("nennt Schadensersatz bei der Umsatzsteuer-Vorgabe des Kontakts nicht als erlaubten Wert (#2512)", () => {
    for (const name of ["ContactCreate", "ContactPatch"]) {
      const feld = JSON.stringify((doc.components.schemas[name] as { properties: Record<string, unknown> }).properties.taxTreatment);
      expect(feld, name).toContain("bauleistung_13b");
      expect(feld, name).not.toContain("nicht_steuerbar");
    }
  });

  it("Kontakte nennen ihre Rollen und lassen sich nach role filtern (#3507)", () => {
    const list = (doc.paths["/kontakte"] as { get: { parameters: { name: string; in: string; required?: boolean; schema: Record<string, unknown> }[] } }).get;
    const role = list.parameters.find((p) => p.name === "role")!;
    expect(role).toMatchObject({ in: "query", schema: { type: "string", enum: ["kunde", "lieferant"] } });
    expect(role.required).toBeFalsy();
    const contact = doc.components.schemas.Contact as { required: string[]; properties: Record<string, { type: string }> };
    expect(contact.properties.isCustomer!.type).toBe("boolean");
    expect(contact.properties.isSupplier!.type).toBe("boolean");
    expect(contact.required).toEqual(expect.arrayContaining(["isCustomer", "isSupplier"]));
  });
});
