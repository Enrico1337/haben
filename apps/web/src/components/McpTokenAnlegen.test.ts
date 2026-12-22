import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";

vi.mock("../server/db/index.ts", async () => ({ db: {}, schema: await import("../server/db/schema.ts") }));

import { TOKEN_SCOPES, type TokenScope } from "../server/modules/mcp/index.ts";
import {
  alleAbgebildetenScopes,
  bereichStufe,
  erweiterteKurzstatus,
  kurzLabelFuerScope,
  MCP_BEREICH,
  rechteZaehlerText,
  REST_BEREICHE,
  setzeBereichStufe,
  setzeScope,
} from "./mcp-token-rechte.ts";
import { TokenAnlegen } from "./McpTokenAnlegen.tsx";

describe("McpTokenAnlegen: Rechte nach Bereichen (#3585)", () => {
  test("jeder Scope aus TOKEN_SCOPES ist genau einmal in der Oberfläche abgebildet", () => {
    const abgebildet = alleAbgebildetenScopes();
    const eindeutig = new Set(abgebildet);

    const fehlend = TOKEN_SCOPES.filter((scope) => !eindeutig.has(scope));
    const doppelt = abgebildet.filter((scope, index) => abgebildet.indexOf(scope) !== index);
    const unbekannt = abgebildet.filter((scope) => !TOKEN_SCOPES.includes(scope));

    expect(fehlend).toEqual([]);
    expect(doppelt).toEqual([]);
    expect(unbekannt).toEqual([]);
    expect(abgebildet).toHaveLength(TOKEN_SCOPES.length);
  });

  test("Matrix-Mapping schaltet MCP und REST-Stufen je Bereich ohne doppelte Lese-/Schreibrechte", () => {
    const kontakte = REST_BEREICHE.find((bereich) => bereich.id === "kontakte")!;
    const belege = REST_BEREICHE.find((bereich) => bereich.id === "belege")!;

    const standard = new Set<TokenScope>(["haben:lesen"]);
    expect(bereichStufe(standard, MCP_BEREICH)).toBe("haben:lesen");
    expect(bereichStufe(standard, kontakte)).toBe("aus");

    const ohneMcp = setzeBereichStufe(standard, MCP_BEREICH, "aus");
    expect(bereichStufe(ohneMcp, MCP_BEREICH)).toBe("aus");
    expect(ohneMcp.size).toBe(0);

    const lesen = setzeBereichStufe(standard, kontakte, "kontakte:lesen");
    expect(bereichStufe(lesen, kontakte)).toBe("kontakte:lesen");
    expect([...lesen]).toEqual(["haben:lesen", "kontakte:lesen"]);

    const schreiben = setzeBereichStufe(lesen, kontakte, "kontakte:schreiben");
    expect(bereichStufe(schreiben, kontakte)).toBe("kontakte:schreiben");
    expect(schreiben.has("kontakte:lesen")).toBe(false);
    expect(schreiben.has("kontakte:schreiben")).toBe(true);

    const mitBelegen = setzeBereichStufe(schreiben, belege, "belege:anlegen");
    const ohneKontakte = setzeBereichStufe(mitBelegen, kontakte, "aus");
    expect(bereichStufe(ohneKontakte, kontakte)).toBe("aus");
    expect(bereichStufe(ohneKontakte, belege)).toBe("belege:anlegen");
  });

  test("Kurzstatus im Abschnitt „Weitere Rechte“ nennt Inhalte bzw. aktive Rechte", () => {
    expect(erweiterteKurzstatus(new Set())).toBe("Festschreiben, Fremdrechnungen, Vorlagen, Bank-Import, Webhooks, Adressbuch");
    expect(erweiterteKurzstatus(new Set(["haben:lesen", "kontakte:lesen"]))).toBe(
      "Festschreiben, Fremdrechnungen, Vorlagen, Bank-Import, Webhooks, Adressbuch",
    );
    expect(erweiterteKurzstatus(new Set(["rechnungen:festschreiben"]))).toBe("1 aktiv: Festschreiben");
    expect(erweiterteKurzstatus(new Set(["rechnungen:festschreiben", "webhooks:verwalten"]))).toBe("2 aktiv: Festschreiben, Webhooks");
  });

  test("setzeScope, Zählertext und kompakte Anzeige für TokenZeile", () => {
    const mit = setzeScope(new Set(["haben:lesen"]), "webhooks:verwalten", true);
    expect(mit.has("webhooks:verwalten")).toBe(true);
    const ohne = setzeScope(mit, "haben:lesen", false);
    expect(ohne.has("haben:lesen")).toBe(false);

    expect(rechteZaehlerText(0)).toBe("0 Rechte gewählt");
    expect(rechteZaehlerText(1)).toBe("1 Recht gewählt");
    expect(rechteZaehlerText(3)).toBe("3 Rechte gewählt");

    for (const scope of TOKEN_SCOPES) {
      const label = kurzLabelFuerScope(scope);
      expect(label).not.toMatch(/^API:/);
      expect(label).not.toBe(scope);
    }
    expect(kurzLabelFuerScope("unbekannt:scope")).toBe("unbekannt:scope");
  });

  test("rendert ohne natives <select> und ohne Vorlage, mit MCP-Segmented, REST-API und Weitere Rechte", () => {
    const html = renderToStaticMarkup(createElement(TokenAnlegen, { quellen: ["testshop"], busy: false, onCreate: async () => true }));
    expect(html).not.toContain("<select");
    expect(html).not.toContain('name="vorlage"');
    expect(html).toContain("KI-Assistent (MCP)");
    expect(html).toContain("REST-API");
    expect(html).toContain("Weitere Rechte");
    expect(html).toContain("Festschreiben, Fremdrechnungen, Vorlagen, Bank-Import, Webhooks, Adressbuch");
    expect(html).toContain("1 Recht gewählt");
    expect(html).toContain("Token anlegen");
  });

  test("sperrt rechnungen:festschreiben ohne externe Quellen und gibt es mit Quellen frei", () => {
    const ohneQuellen = renderToStaticMarkup(createElement(TokenAnlegen, { quellen: [], busy: false, onCreate: async () => true }));
    expect(ohneQuellen).toMatch(
      /<div class="checkbox-hinted" data-gesperrt=""><label class="checkbox"><input type="checkbox" disabled=""[^>]*\/><span>Entwürfe festschreiben/,
    );
    expect(ohneQuellen).toContain("Erst wählbar, wenn ein Dienst Entwürfe mit externer Referenz angelegt hat.");

    const mitQuellen = renderToStaticMarkup(createElement(TokenAnlegen, { quellen: ["testshop"], busy: false, onCreate: async () => true }));
    expect(mitQuellen).toMatch(/<div class="checkbox-hinted"><label class="checkbox"><input type="checkbox"[^>]*\/><span>Entwürfe festschreiben/);
    expect(mitQuellen).not.toMatch(/<input type="checkbox" disabled=""[^>]*\/><span>Entwürfe festschreiben/);
    expect(mitQuellen).not.toContain("Erst wählbar, wenn ein Dienst Entwürfe mit externer Referenz angelegt hat.");
  });
});
