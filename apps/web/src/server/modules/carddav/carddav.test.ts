import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { leseXml } from "./dav-xml.ts";

describe.skipIf(!testDatabaseUrl)("Adressbuch per CardDAV (Postgres)", () => {
  let carddav: typeof import("./index.ts");
  let adressbuch: typeof import("./adressbuch.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const CONTACT_DEFAULTS = {
    kundennummer: "",
    adresszusatz: "",
    strasse: "",
    plz: "",
    ort: "",
    land: "DE",
    email: "",
    telefon: "",
    ustId: "",
    iban: "",
    leitwegId: "",
    defaultFormat: null,
    language: "de",
  } as const;

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    carddav = await import("./index.ts");
    adressbuch = await import("./adressbuch.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    stammdaten = await import("../stammdaten/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    adressbuch.vergissAdressbuchFuerTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, contact_persons, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY')`;
  });

  type Scope = import("../mcp/index.ts").TokenScope;

  async function token(scopes: Scope[] = ["adressbuch:lesen"], days: 30 | 90 | 365 = 30, now = new Date()) {
    await mcp.setMcpEnabled(actor, true);
    return (await mcp.createMcpToken({ name: "iPhone", days, scopes }, now, actor)).token;
  }

  const basic = (password: string, user = "haben") => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

  async function dav(
    password: string | null,
    method: string,
    path: string,
    body?: string,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; headers: Headers; text: string }> {
    const response = await carddav.handleCardDavRequest(
      new Request(`http://localhost:3000${path}`, {
        method,
        headers: { ...(password ? { Authorization: basic(password) } : {}), ...(body ? { "Content-Type": "application/xml" } : {}), ...headers },
        body,
      }),
    );
    return { status: response.status, headers: response.headers, text: await response.text() };
  }

  const hrefs = (xml: string) => [...xml.matchAll(/<D:href>([^<]*)<\/D:href>/g)].map((m) => m[1]);
  const responses = (xml: string) => xml.split("<D:response>").slice(1);

  async function beispielDaten() {
    const kunde = await stammdaten.createContact(actor, {
      ...CONTACT_DEFAULTS,
      name: "Beispiel KG",
      strasse: "Musterweg 5",
      plz: "10115",
      ort: "Berlin",
      kommunikation: [
        { art: "telefon", zweck: "arbeit", wert: "030 23125 100" },
        { art: "email", zweck: "allgemein", wert: "info@beispiel.example" },
      ],
    });
    const archiviert = await stammdaten.createContact(actor, { ...CONTACT_DEFAULTS, name: "Alt GmbH" });
    await stammdaten.setContactArchived(actor, archiviert.id, true);
    const sammel = await stammdaten.createContact(actor, { ...CONTACT_DEFAULTS, name: "Webshop-Kunden", isSammelkontakt: true });
    const erika = await stammdaten.createContactPerson(actor, kunde.id, { name: "Erika Muster", telefon: "030 23125 123", funktion: "Einkauf" });
    const ehemalig = await stammdaten.createContactPerson(actor, kunde.id, { name: "Max Ehemalig" });
    await stammdaten.setContactPersonActive(actor, ehemalig, false);
    const beiAlt = await stammdaten.createContactPerson(actor, archiviert.id, { name: "Paul Alt" });
    return { kunde, archiviert, sammel, erika, ehemalig, beiAlt };
  }

  const card = (id: string) => `/api/carddav/kontakte/${id}.vcf`;

  describe("Anmeldung", () => {
    it("fordert ohne Anmeldung Basic an und beantwortet OPTIONS ohne", async () => {
      const ohne = await dav(null, "PROPFIND", "/api/carddav/");
      expect(ohne.status).toBe(401);
      expect(ohne.headers.get("www-authenticate")).toBe('Basic realm="Haben", charset="UTF-8"');
      const options = await dav(null, "OPTIONS", "/api/carddav/");
      expect(options.status).toBe(200);
      expect(options.headers.get("dav")).toBe("1, 3, addressbook");
    });

    it("nimmt das Token als Passwort bei beliebigem Benutzernamen", async () => {
      const t = await token();
      for (const user of ["haben", "", "jemand@example.com"]) {
        const response = await carddav.handleCardDavRequest(
          new Request("http://localhost:3000/api/carddav/", { method: "PROPFIND", headers: { Authorization: basic(t, user), Depth: "0" } }),
        );
        expect(response.status, user).toBe(207);
      }
    });

    it("lehnt falsches, widerrufenes und abgelaufenes Token sowie einen ausgeschalteten Zugang ab", async () => {
      const t = await token();
      expect((await dav(`hb_${"x".repeat(43)}`, "PROPFIND", "/api/carddav/")).status).toBe(401);
      expect((await dav("kein-token", "PROPFIND", "/api/carddav/")).status).toBe(401);

      const alt = await token(["adressbuch:lesen"], 30, new Date(Date.now() - 31 * 86_400_000));
      expect((await dav(alt, "PROPFIND", "/api/carddav/")).status).toBe(401);

      const widerrufen = await mcp.createMcpToken({ name: "Altes iPhone", days: 30, scopes: ["adressbuch:lesen"] }, new Date(), actor);
      await mcp.revokeMcpToken(actor, widerrufen.id);
      expect((await dav(widerrufen.token, "PROPFIND", "/api/carddav/")).status).toBe(401);

      await mcp.setMcpEnabled(actor, false);
      expect((await dav(t, "PROPFIND", "/api/carddav/")).status).toBe(401);
    });

    it("nimmt kein Bearer-Token und kein OAuth-Access-Token an", async () => {
      const t = await token();
      expect((await dav(null, "PROPFIND", "/api/carddav/", undefined, { Authorization: `Bearer ${t}` })).status).toBe(401);
      expect((await dav(`hba_${"x".repeat(43)}`, "PROPFIND", "/api/carddav/")).status).toBe(401);
    });

    it("verlangt das Recht adressbuch:lesen", async () => {
      const t = await token(["kontakte:lesen", "haben:lesen"]);
      const response = await dav(t, "PROPFIND", "/api/carddav/");
      expect(response.status).toBe(403);
      expect(response.text).toContain("adressbuch:lesen");
    });

    it("das Adressbuch-Recht öffnet weder REST-API noch MCP-Werkzeuge", async () => {
      expect(mcp.hasScope(["adressbuch:lesen"], "kontakte:lesen")).toBe(false);
      expect(mcp.hasScope(["adressbuch:lesen"], "haben:lesen")).toBe(false);
    });

    it("bremst mit 429, wenn das eigene Fenster des Adressbuchs voll ist, und lässt das von MCP und API frei", async () => {
      const t = await token(["adressbuch:lesen", "kontakte:lesen"]);
      const [row] = await sql<{ id: string }[]>`select id from mcp_tokens`;
      // Das Fenster des Adressbuchs füllen (Schlüssel wie im Handler); MCP und REST zählen unter der Token-ID
      mcpServer.rateLimited(`carddav:${row!.id}`, Date.now(), 600, 600);
      const response = await dav(t, "PROPFIND", "/api/carddav/", undefined, { Depth: "0" });
      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("60");
      expect(mcpServer.rateLimited(row!.id)).toBe(false);
    });

    it("lässt im Fenster des Adressbuchs 300 Anfragen je Minute zu, mehr als die 120 von MCP und API", async () => {
      const t = await token();
      const [row] = await sql<{ id: string }[]>`select id from mcp_tokens`;
      mcpServer.rateLimited(`carddav:${row!.id}`, Date.now(), 299, 300);
      expect((await dav(t, "PROPFIND", "/api/carddav/", undefined, { Depth: "0" })).status).toBe(207);
      expect((await dav(t, "PROPFIND", "/api/carddav/", undefined, { Depth: "0" })).status).toBe(429);
    });

    it("lehnt zu große Anfragen mit 413 ab, auch ohne Content-Length", async () => {
      const t = await token();
      const gross = new TextEncoder().encode(`<a>${" ".repeat(1_100_000)}</a>`);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(gross);
          controller.close();
        },
      });
      const request = new Request("http://localhost:3000/api/carddav/", {
        method: "PROPFIND",
        headers: { Authorization: basic(t) },
        body,
        duplex: "half",
      } as RequestInit & { duplex: "half" });
      expect(request.headers.get("content-length")).toBeNull();
      expect((await carddav.handleCardDavRequest(request)).status).toBe(413);
    });

    it("prüft Pfade in linearer Zeit, damit ein multiget die ganze Instanz nicht blockiert", async () => {
      const t = await token();
      const lang = `/api/carddav/kontakte${"/".repeat(100_000)}x`;
      const einzeln = performance.now();
      const multiget = (hrefs: string[]) =>
        dav(
          t,
          "REPORT",
          "/api/carddav/kontakte/",
          `<C:addressbook-multiget xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav"><D:prop><D:getetag/></D:prop>${hrefs.map((href) => `<D:href>${href}</D:href>`).join("")}</C:addressbook-multiget>`,
        );
      const einer = await multiget([lang]);
      expect(einer.status).toBe(207);
      expect(einer.text).toContain("<D:status>HTTP/1.1 404 Not Found</D:status>");
      expect((await dav(t, "PROPFIND", lang, undefined, { Depth: "0" })).status).toBe(404);
      expect(performance.now() - einzeln).toBeLessThan(1_000);

      // Knapp 1 MB aus hrefs mit 512 Zeichen: aus lauter „/“ nicht wesentlich langsamer als aus Buchstaben
      const hrefs = (zeichen: string) => Array.from({ length: 1_850 }, () => `/api/carddav/kontakte${zeichen.repeat(490)}x`);
      const dauer = async (zeichen: string) => {
        const start = performance.now();
        expect((await multiget(hrefs(zeichen))).status).toBe(207);
        return performance.now() - start;
      };
      await dauer("z");
      const gewoehnlich = await dauer("z");
      const schraegstriche = await dauer("/");
      expect(schraegstriche).toBeLessThan(Math.max(3 * gewoehnlich, 100));

      // Eine ganze Adresse prüft die Grenze, bevor sie geparst wird: Ein Host aus vielen Labels mit Umlaut braucht beim
      // Parsen quadratische Zeit
      const adresse = performance.now();
      const host = await multiget([`http://${"ä.".repeat(330_000)}a/x`]);
      expect(host.status).toBe(207);
      expect(host.text).toContain("<D:status>HTTP/1.1 404 Not Found</D:status>");
      expect(performance.now() - adresse).toBeLessThan(1_000);
    });

    it("protokolliert nur fehlgeschlagene Aufrufe in mcp_calls, damit Abgleiche MCP und REST nicht verdrängen", async () => {
      const t = await token();
      const ok = await dav(t, "PROPFIND", "/api/carddav/", undefined, { Depth: "0" });
      expect(ok.status).toBe(207);
      expect(await sql<{ tool: string }[]>`select tool from mcp_calls`).toEqual([]);
      const [row] = await sql<{ last_used_at: Date | null }[]>`select last_used_at from mcp_tokens`;
      expect(row?.last_used_at).not.toBeNull();

      const fehler = await dav(t, "PUT", "/api/carddav/kontakte/00000000-0000-0000-0000-000000000001.vcf", "BEGIN:VCARD\r\nEND:VCARD\r\n");
      expect(fehler.status).toBe(403);
      const calls = await sql<{ tool: string; ok: boolean }[]>`select tool, ok from mcp_calls`;
      expect(calls).toEqual([{ tool: "CardDAV PUT", ok: false }]);
    });
  });

  describe("Einrichten wie iOS", () => {
    it("leitet /.well-known/carddav auf die Wurzel", () => {
      const response = carddav.handleWellKnown();
      expect(response.status).toBe(301);
      expect(response.headers.get("location")).toBe("/api/carddav/");
    });

    it("findet über Principal und Heimat das Adressbuch", async () => {
      const t = await token();
      const principal = await dav(
        t,
        "PROPFIND",
        "/api/carddav",
        `<?xml version="1.0"?><A:propfind xmlns:A="DAV:"><A:prop><A:current-user-principal/><A:principal-URL/><A:resourcetype/><A:quota-available-bytes/></A:prop></A:propfind>`,
        { Depth: "0" },
      );
      expect(principal.status).toBe(207);
      expect(principal.headers.get("content-type")).toBe("application/xml; charset=utf-8");
      expect(principal.text).toContain("<D:current-user-principal><D:href>/api/carddav/</D:href></D:current-user-principal>");
      expect(principal.text).toContain("<D:resourcetype><D:collection/><D:principal/></D:resourcetype>");
      expect(principal.text).toContain("<D:quota-available-bytes/></D:prop><D:status>HTTP/1.1 404 Not Found</D:status>");

      const heimat = await dav(
        t,
        "PROPFIND",
        "/api/carddav/",
        `<propfind xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav"><prop><C:addressbook-home-set/></prop></propfind>`,
        { Depth: "0" },
      );
      expect(heimat.text).toContain("<C:addressbook-home-set><D:href>/api/carddav/</D:href></C:addressbook-home-set>");

      const buecher = await dav(
        t,
        "PROPFIND",
        "/api/carddav/",
        `<propfind xmlns="DAV:" xmlns:CS="http://calendarserver.org/ns/"><prop><resourcetype/><displayname/><CS:getctag/><current-user-privilege-set/><supported-report-set/></prop></propfind>`,
        { Depth: "1" },
      );
      expect(hrefs(buecher.text)).toEqual(["/api/carddav/", "/api/carddav/kontakte/"]);
      const buch = responses(buecher.text)[1]!;
      expect(buch).toContain("<D:resourcetype><D:collection/><C:addressbook/></D:resourcetype>");
      expect(buch).toContain("<D:current-user-privilege-set><D:privilege><D:read/></D:privilege></D:current-user-privilege-set>");
      expect(buch).toContain("<C:addressbook-multiget/>");
      expect(buch).toContain("<D:sync-collection/>");
      expect(buch).toMatch(/<CS:getctag>[A-Za-z0-9_-]+<\/CS:getctag>/);
    });

    it("listet mit Tiefe 1 aktive Kontakte und Personen, ohne archivierte, deaktivierte und Sammelkontakte", async () => {
      const t = await token();
      const daten = await beispielDaten();
      const liste = await dav(t, "PROPFIND", "/api/carddav/kontakte/", `<propfind xmlns="DAV:"><prop><getetag/></prop></propfind>`, { Depth: "1" });
      expect(liste.status).toBe(207);
      expect(new Set(hrefs(liste.text))).toEqual(new Set(["/api/carddav/kontakte/", card(daten.kunde.id), card(daten.erika)]));
      expect(liste.text).toMatch(/<D:getetag>&quot;[A-Za-z0-9_-]+&quot;<\/D:getetag>/);
    });

    it("liefert mit Tiefe 0 nur das Ziel, mit 1 eine Ebene darunter und ohne Tiefe (unendlich) alles darunter", async () => {
      const t = await token();
      const { kunde, erika } = await beispielDaten();
      const body = `<propfind xmlns="DAV:"><prop><getetag/></prop></propfind>`;
      expect(hrefs((await dav(t, "PROPFIND", "/api/carddav/kontakte/", body, { Depth: "0" })).text)).toEqual(["/api/carddav/kontakte/"]);
      expect(hrefs((await dav(t, "PROPFIND", "/api/carddav/", body, { Depth: "0" })).text)).toEqual(["/api/carddav/"]);
      expect(hrefs((await dav(t, "PROPFIND", "/api/carddav/", body, { Depth: "1" })).text)).toEqual(["/api/carddav/", "/api/carddav/kontakte/"]);
      const unendlich = await dav(t, "PROPFIND", "/api/carddav/", body);
      expect(new Set(hrefs(unendlich.text))).toEqual(new Set(["/api/carddav/", "/api/carddav/kontakte/", card(kunde.id), card(erika)]));
    });

    it("liefert ohne Body (allprop) alles außer der Karte selbst", async () => {
      const t = await token();
      const { kunde } = await beispielDaten();
      const response = await dav(t, "PROPFIND", card(kunde.id), undefined, { Depth: "0" });
      expect(response.text).toContain("<D:getcontenttype>text/vcard; charset=utf-8</D:getcontenttype>");
      expect(response.text).not.toContain("address-data");
      // Das Sync-Token gehört nicht in allprop (RFC 6578, Abschnitt 4), nur wer es nennt, bekommt es
      const buch = await dav(t, "PROPFIND", "/api/carddav/kontakte/", undefined, { Depth: "0" });
      expect(buch.text).toContain("<D:displayname>Haben</D:displayname>");
      expect(buch.text).not.toContain("sync-token");
    });
  });

  describe("Karten lesen", () => {
    it("liefert eine Karte per GET mit ETag und beantwortet If-None-Match mit 304", async () => {
      const t = await token();
      const { kunde, archiviert } = await beispielDaten();
      const response = await dav(t, "GET", card(kunde.id));
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("text/vcard; charset=utf-8");
      expect(response.text).toContain("FN:Beispiel KG\r\n");
      expect(response.text).toContain("TEL;TYPE=WORK,VOICE:030 23125 100\r\n");
      const etag = response.headers.get("etag")!;
      expect(etag).toMatch(/^"[A-Za-z0-9_-]+"$/);
      expect((await dav(t, "GET", card(kunde.id), undefined, { "If-None-Match": etag })).status).toBe(304);
      expect((await dav(t, "HEAD", card(kunde.id))).text).toBe("");
      expect((await dav(t, "GET", card(archiviert.id))).status).toBe(404);
      expect((await dav(t, "GET", "/api/carddav/kontakte/nicht-da.vcf")).status).toBe(404);
    });

    it("maskiert &, < und > der Karte im XML", async () => {
      const t = await token();
      const kontakt = await stammdaten.createContact(actor, { ...CONTACT_DEFAULTS, name: "Müller & Söhne <Bau>" });
      const response = await dav(
        t,
        "REPORT",
        "/api/carddav/kontakte/",
        `<C:addressbook-multiget xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav"><D:prop><C:address-data/></D:prop><D:href>${card(kontakt.id)}</D:href></C:addressbook-multiget>`,
      );
      expect(response.text).toContain("FN:Müller &amp; Söhne &lt;Bau&gt;\r\n");
      expect(() => leseXml(response.text)).not.toThrow();
    });

    it("liefert per multiget die angefragten Karten und 404 für entfernte", async () => {
      const t = await token();
      const { kunde, erika, ehemalig } = await beispielDaten();
      const response = await dav(
        t,
        "REPORT",
        "/api/carddav/kontakte/",
        `<C:addressbook-multiget xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">
          <D:prop><D:getetag/><C:address-data/></D:prop>
          <D:href>${card(kunde.id)}</D:href>
          <D:href>http://localhost:3000${card(erika)}</D:href>
          <D:href>${card(ehemalig)}</D:href>
        </C:addressbook-multiget>`,
        { Depth: "1" },
      );
      expect(response.status).toBe(207);
      const [k, e, weg] = responses(response.text);
      expect(k).toContain("FN:Beispiel KG");
      expect(e).toContain(`<D:href>${card(erika)}</D:href>`);
      expect(e).toContain("ORG:Beispiel KG");
      expect(e).toContain("TITLE:Einkauf");
      expect(weg).toContain("<D:status>HTTP/1.1 404 Not Found</D:status>");
    });

    it("nennt jede Karte und jede Eigenschaft nur einmal, auch wenn die App sie doppelt schickt", async () => {
      const t = await token();
      const { kunde } = await beispielDaten();
      const response = await dav(
        t,
        "REPORT",
        "/api/carddav/kontakte/",
        `<C:addressbook-multiget xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">
          <D:prop><D:getetag/><D:getetag/><C:address-data/></D:prop>
          <D:href>${card(kunde.id)}</D:href>
          <D:href>http://localhost:3000${card(kunde.id)}</D:href>
          <D:href>${card(kunde.id)}</D:href>
        </C:addressbook-multiget>`,
        { Depth: "1" },
      );
      expect(response.status).toBe(207);
      const [karte, ...weitere] = responses(response.text);
      expect(weitere).toEqual([]);
      expect(karte!.split("<D:getetag>").length - 1).toBe(1);
      expect(karte!.split("BEGIN:VCARD").length - 1).toBe(1);
    });

    it("lehnt mehr als 100 Eigenschaften je Anfrage mit 400 ab", async () => {
      const t = await token();
      const { kunde } = await beispielDaten();
      const eigenschaften = (anzahl: number) => Array.from({ length: anzahl }, (_, i) => `<X:e${i}/>`).join("");
      const propfind = (anzahl: number) =>
        dav(
          t,
          "PROPFIND",
          "/api/carddav/kontakte/",
          `<D:propfind xmlns:D="DAV:" xmlns:X="urn:example:x"><D:prop>${eigenschaften(anzahl)}</D:prop></D:propfind>`,
          {
            Depth: "0",
          },
        );
      expect((await propfind(100)).status).toBe(207);
      const zuViele = await propfind(101);
      expect(zuViele.status).toBe(400);
      expect(zuViele.text).toBe("Höchstens 100 Eigenschaften mit zusammen 5000 Zeichen je Anfrage.");
      const multiget = await dav(
        t,
        "REPORT",
        "/api/carddav/kontakte/",
        `<C:addressbook-multiget xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav" xmlns:X="urn:example:x">
          <D:prop>${eigenschaften(101)}</D:prop><D:href>${card(kunde.id)}</D:href>
        </C:addressbook-multiget>`,
        { Depth: "1" },
      );
      expect(multiget.status).toBe(400);
    });

    it("lehnt Namen von Eigenschaften mit zusammen mehr als 5.000 Zeichen ab, weil jede Karte sie wiederholt", async () => {
      const t = await token();
      await beispielDaten();
      // Je Name 509 Zeichen in Clark-Schreibweise ({urn:x}e0xxx…): neun gehen, zehn sind zu viel
      const propfind = (anzahl: number) =>
        dav(
          t,
          "PROPFIND",
          "/api/carddav/kontakte/",
          `<D:propfind xmlns:D="DAV:" xmlns:X="urn:x"><D:prop>${Array.from({ length: anzahl }, (_, i) => `<X:e${i}${"x".repeat(500)}/>`).join("")}</D:prop></D:propfind>`,
          { Depth: "1" },
        );
      expect((await propfind(9)).status).toBe(207);
      const zuLang = await propfind(10);
      expect(zuLang.status).toBe(400);
      expect(zuLang.text).toBe("Höchstens 100 Eigenschaften mit zusammen 5000 Zeichen je Anfrage.");
    });
  });

  describe("Abgleich", () => {
    const sync = (token: string) =>
      `<D:sync-collection xmlns:D="DAV:"><D:sync-token>${token}</D:sync-token><D:sync-level>1</D:sync-level><D:prop><D:getetag/></D:prop></D:sync-collection>`;
    const tokenAus = (xml: string) => /<D:sync-token>([^<]*)<\/D:sync-token>/.exec(xml)?.[1] ?? "";

    it("baut das Adressbuch für Anfragen kurz hintereinander einmal, nach zehn Sekunden und nach zurückgestellter Uhr neu", async () => {
      await beispielDaten();
      const jetzt = Date.now();
      const erstes = adressbuch.ladeAdressbuch(jetzt);
      expect(adressbuch.ladeAdressbuch(jetzt + 5_000)).toBe(erstes);
      await erstes;
      const neu = await stammdaten.createContact(actor, { ...CONTACT_DEFAULTS, name: "Neu KG" });
      expect((await adressbuch.ladeAdressbuch(jetzt + 9_999)).karten.has(card(neu.id))).toBe(false);
      const neuGebaut = adressbuch.ladeAdressbuch(jetzt + 10_000);
      expect((await neuGebaut).karten.has(card(neu.id))).toBe(true);
      // Stellt jemand die Uhr zurück, gilt das Gebaute nicht weiter
      const zurueck = adressbuch.ladeAdressbuch(jetzt);
      expect(zurueck).not.toBe(neuGebaut);
      await zurueck;
    });

    it("liefert beim ersten Abgleich alle Karten, danach nichts, nach einer Änderung alles samt 404 für Entferntes", async () => {
      const t = await token();
      const { kunde, erika, ehemalig, archiviert, sammel, beiAlt } = await beispielDaten();
      const erst = await dav(t, "REPORT", "/api/carddav/kontakte/", sync(""));
      expect(erst.status).toBe(207);
      expect(new Set(hrefs(erst.text))).toEqual(new Set([card(kunde.id), card(erika)]));
      const stand = tokenAus(erst.text);
      expect(stand).toMatch(/^https:\/\/haben\.app\/ns\/sync\/[A-Za-z0-9_-]+$/);

      const gleich = await dav(t, "REPORT", "/api/carddav/kontakte/", sync(stand));
      expect(hrefs(gleich.text)).toEqual([]);
      expect(tokenAus(gleich.text)).toBe(stand);

      // Eine Änderung nur am Ansprechpartner berührt den Kontakt nicht, ändert aber Karte und Stand
      await stammdaten.updateContactPerson(actor, erika, { name: "Erika Muster", telefon: "030 23125 124", funktion: "Einkauf" });
      adressbuch.vergissAdressbuchFuerTests();
      const danach = await dav(t, "REPORT", "/api/carddav/kontakte/", sync(stand));
      expect(tokenAus(danach.text)).not.toBe(stand);
      const gefunden = responses(danach.text);
      expect(gefunden.filter((r) => r.includes("200 OK")).map((r) => hrefs(r)[0])).toEqual(expect.arrayContaining([card(kunde.id), card(erika)]));
      const entfernt = gefunden.filter((r) => !r.includes("<D:propstat>")).map((r) => hrefs(r)[0]);
      expect(new Set(entfernt)).toEqual(new Set([card(ehemalig), card(archiviert.id), card(sammel.id), card(beiAlt)]));
    });

    it("weist ein fremdes Sync-Token mit valid-sync-token ab", async () => {
      const t = await token();
      const response = await dav(t, "REPORT", "/api/carddav/kontakte/", sync("http://example.com/sync/1"));
      expect(response.status).toBe(403);
      expect(response.text).toContain("<D:valid-sync-token/>");
    });

    it("lehnt unbekannte REPORTs und REPORTs auf der Wurzel ab", async () => {
      const t = await token();
      const unbekannt = await dav(t, "REPORT", "/api/carddav/kontakte/", `<C:addressbook-query xmlns:C="urn:ietf:params:xml:ns:carddav"/>`);
      expect(unbekannt.status).toBe(403);
      expect(unbekannt.text).toContain("<D:supported-report/>");
      expect((await dav(t, "REPORT", "/api/carddav/", sync(""))).status).toBe(403);
    });
  });

  describe("Nur lesen", () => {
    it.each(["PUT", "DELETE", "PROPPATCH", "MKCOL", "MOVE", "COPY", "POST"])("%s bekommt 403", async (method) => {
      const t = await token();
      const { kunde } = await beispielDaten();
      const response = await dav(t, method, card(kunde.id), method === "PUT" ? "BEGIN:VCARD\r\nEND:VCARD\r\n" : undefined);
      expect(response.status).toBe(403);
      expect(response.text).toContain("nur lesen");
      const [row] = await sql<{ name: string }[]>`select name from contacts where id = ${kunde.id}`;
      expect(row?.name).toBe("Beispiel KG");
    });

    it("antwortet auf kaputtes XML mit 400 und auf unbekannte Pfade mit 404", async () => {
      const t = await token();
      expect((await dav(t, "PROPFIND", "/api/carddav/", "<propfind xmlns='DAV:'><prop>")).status).toBe(400);
      expect((await dav(t, "PROPFIND", "/api/carddav/", '<!DOCTYPE x [<!ENTITY a "b">]><x/>')).status).toBe(400);
      expect((await dav(t, "PROPFIND", "/api/carddav/andere/")).status).toBe(404);
    });
  });

  describe("Abgleich wie DAVx⁵ und Thunderbird", () => {
    it("bedient DAVx⁵-Erkennung und addressbook-multiget mit vollen https-Adressen", async () => {
      const t = await token();
      const { kunde, erika } = await beispielDaten();
      const buch = await dav(
        t,
        "PROPFIND",
        "/api/carddav/kontakte/",
        `<?xml version="1.0" encoding="UTF-8"?>
        <propfind xmlns="DAV:" xmlns:CARD="urn:ietf:params:xml:ns:carddav" xmlns:CS="http://calendarserver.org/ns/">
          <prop>
            <resourcetype/><displayname/><CS:getctag/><sync-token/><CARD:supported-address-data/><current-user-privilege-set/>
          </prop>
        </propfind>`,
        { Depth: "0" },
      );
      expect(buch.status).toBe(207);
      expect(buch.text).toContain("<C:addressbook/>");
      expect(buch.text).toContain("<CS:getctag>");
      expect(buch.text).toContain('version="3.0"');

      const multiget = await dav(
        t,
        "REPORT",
        "/api/carddav/kontakte/",
        `<CARD:addressbook-multiget xmlns="DAV:" xmlns:CARD="urn:ietf:params:xml:ns:carddav">
          <prop><getetag/><CARD:address-data/></prop>
          <href>https://haben.example.de${card(kunde.id)}</href>
          <href>https://haben.example.de${card(erika)}</href>
        </CARD:addressbook-multiget>`,
        { Depth: "1" },
      );
      expect(multiget.status).toBe(207);
      expect(multiget.text).toContain("FN:Beispiel KG");
      expect(multiget.text).toContain("FN:Erika Muster");
    });

    it("bedient Thunderbird-Abruf auf /api/carddav/kontakte/ mit Präfixen card und d", async () => {
      const t = await token();
      const { kunde } = await beispielDaten();
      const liste = await dav(
        t,
        "PROPFIND",
        "/api/carddav/kontakte/",
        `<d:propfind xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav"><d:prop><d:getetag/><d:getcontenttype/></d:prop></d:propfind>`,
        { Depth: "1" },
      );
      expect(liste.status).toBe(207);
      expect(liste.text).toContain(card(kunde.id));
      expect(liste.text).toContain("<D:getcontenttype>text/vcard; charset=utf-8</D:getcontenttype>");
    });
  });
});
