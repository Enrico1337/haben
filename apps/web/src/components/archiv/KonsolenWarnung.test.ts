import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/* Jeder Kasten, der ein Skript in die Browser-Konsole eines Anbieters einfügen lässt, trägt die Warnung (#2107) */

vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: async () => {} }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("../../server/functions/web-sicherung.ts", () => ({ uploadLexwareBackup: vi.fn(), uploadSevdeskBackup: vi.fn() }));
vi.mock("../../server/functions/umzug-status.ts", () => ({ getImportStatus: vi.fn() }));
vi.mock("../../server/functions/fastbill.ts", () => ({
  getFastbillReceiptScriptList: vi.fn(),
  markFastbillReceiptsMissing: vi.fn(),
  uploadFastbillReceipts: vi.fn(),
}));

const { KONSOLEN_WARNUNG } = await import("./KonsolenWarnung.tsx");
const { WebBackup } = await import("./WebBackup.tsx");
const { FastbillReceipts } = await import("./FastbillReceipts.tsx");
const { FastbillDatev } = await import("./FastbillDatev.tsx");

type Receipts = Parameters<typeof FastbillReceipts>[0]["receipts"];
const wartet = [{ expenseId: "8101", status: "wartet", number: "L-881", date: "2024-02-15", supplier: "Software Beispiel", gross: 595 }] as unknown as Receipts;

/** Die Warnung als Hinweis (role="note") mit genau diesem Satz */
const warnungIn = (html: string) => new RegExp(`<div class="banner banner-warn" role="note">.*?<span>${KONSOLEN_WARNUNG}</span></div>`).test(html);

describe("Warnung vor fremdem Code in der Konsole", () => {
  it("steht im Kasten für die Sicherung aus Lexware Office", () => {
    expect(warnungIn(renderToStaticMarkup(createElement(WebBackup)))).toBe(true);
  });

  it("steht im Kasten für die Sicherung aus sevDesk (#3629)", () => {
    expect(warnungIn(renderToStaticMarkup(createElement(WebBackup, { quelle: "sevdesk" })))).toBe(true);
  });

  it("steht im Kasten für die Belege aus FastBill, solange Einträge warten", () => {
    expect(warnungIn(renderToStaticMarkup(createElement(FastbillReceipts, { receipts: wartet, running: false })))).toBe(true);
  });

  it("entfällt im Kasten für FastBill mit der Anleitung, wenn kein Eintrag mehr wartet", () => {
    const fertig = [{ ...wartet[0], status: "ohne_beleg" }] as Receipts;
    expect(renderToStaticMarkup(createElement(FastbillReceipts, { receipts: fertig, running: false }))).not.toContain(KONSOLEN_WARNUNG);
  });

  it("steht beim Skript für die DATEV-Buchungsstapel aus FastBill, solange Jahre fehlen (#2027)", () => {
    expect(warnungIn(renderToStaticMarkup(createElement(FastbillDatev, { years: [2023, 2024] })))).toBe(true);
  });

  it("entfällt mit dem ganzen Teil, wenn für jedes Jahr ein Buchungsstapel liegt", () => {
    expect(renderToStaticMarkup(createElement(FastbillDatev, { years: [] }))).toBe("");
  });
});
