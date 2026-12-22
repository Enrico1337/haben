import { liquiditaetsVorschau } from "@haben/core";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LiquiditaetVerlauf } from "./LiquiditaetVerlauf.tsx";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, params, search }: { children: ReactNode; to: string; params?: Record<string, string>; search?: Record<string, number> }) => {
    const pfad = Object.entries(params ?? {}).reduce((p, [k, v]) => p.replace(`$${k}`, v), to);
    const query = search ? `?${new URLSearchParams(Object.entries(search).map(([k, v]) => [k, String(v)]))}` : "";
    return createElement("a", { href: `${pfad}${query}` }, children);
  },
  linkOptions: <T>(options: T) => options,
}));

// Lohnsteuer und Beiträge (#1381): der Inhaber springt in die Anmeldung bzw. den Monat im SV-Meldeportal, die Steuerberatung sieht den Text
const vorschau = liquiditaetsVorschau({
  heute: "2026-12-20",
  horizont: "4w",
  start: 5000_00,
  posten: [
    {
      datum: "2026-12-20",
      betrag: 50_00,
      richtung: "aus",
      text: "Lohnsteuer aus früheren Zeiträumen",
      quelle: { art: "lohnsteuer", id: "" },
      sicherheit: "fest",
    },
    {
      datum: "2026-12-20",
      betrag: 70_00,
      richtung: "aus",
      text: "Beiträge aus früheren Zeiträumen",
      quelle: { art: "sozialversicherung", id: "" },
      sicherheit: "fest",
    },
    {
      datum: "2026-12-28",
      betrag: 1600_00,
      richtung: "aus",
      text: "Sozialversicherung Dezember 2026 an TK",
      quelle: { art: "sozialversicherung", id: "2026-12" },
      sicherheit: "erwartet",
    },
    {
      datum: "2027-01-11",
      betrag: 900_00,
      richtung: "aus",
      text: "Lohnsteuer 4. Quartal 2026",
      quelle: { art: "lohnsteuer", id: "2026-Q4" },
      sicherheit: "erwartet",
    },
  ],
});
const zeilen = (offen: string, rolle: string) => renderToStaticMarkup(createElement(LiquiditaetVerlauf, { vorschau, offen, rolle }));
const woche = (datum: string) => vorschau.zeitraeume.find((z) => z.von <= datum && datum <= z.bis)!.von;

describe("Liquiditätsvorschau: Lohnsteuer und Beiträge im Zeitraum", () => {
  it("verlinkt für den Inhaber auf den Anmeldungszeitraum und den Monat im SV-Meldeportal, ohne Zeitraum auf die Übersicht", () => {
    expect(zeilen(woche("2027-01-11"), "inhaber")).toContain('Lohnsteuer</span> <a href="/lohn/anmeldung/2026-Q4">Lohnsteuer 4. Quartal 2026</a>');
    expect(zeilen(woche("2026-12-28"), "inhaber")).toContain(
      'Sozialversicherung</span> <a href="/sv-meldeportal?jahr=2026&amp;monat=12">Sozialversicherung Dezember 2026 an TK</a>',
    );
    const heute = zeilen(woche("2026-12-20"), "inhaber");
    expect(heute).toContain('<a href="/lohn/anmeldung">Lohnsteuer aus früheren Zeiträumen</a>');
    expect(heute).toContain('<a href="/sv-meldeportal">Beiträge aus früheren Zeiträumen</a>');
  });

  it("zeigt der Steuerberatung, die Lohn und SV-Meldeportal nicht öffnen kann, nur den Text", () => {
    const html = [zeilen(woche("2027-01-11"), "steuerberatung"), zeilen(woche("2026-12-28"), "steuerberatung")].join("");
    expect(html).toContain("Lohnsteuer</span> Lohnsteuer 4. Quartal 2026");
    expect(html).toContain("Sozialversicherung</span> Sozialversicherung Dezember 2026 an TK");
    expect(html).not.toMatch(/href="\/(lohn|sv-meldeportal)/);
  });
});
