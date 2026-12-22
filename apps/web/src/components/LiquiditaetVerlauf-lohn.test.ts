import { liquiditaetsVorschau } from "@haben/core";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LiquiditaetVerlauf } from "./LiquiditaetVerlauf.tsx";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, search }: { children: ReactNode; to: string; search?: Record<string, number> }) =>
    createElement("a", { href: search ? `${to}?${new URLSearchParams(Object.entries(search).map(([k, v]) => [k, String(v)]))}` : to }, children),
  linkOptions: <T>(options: T) => options,
}));

// Löhne (#1381) im aufgeklappten Zeitraum: der Inhaber springt in den Monat der Abrechnungen, die Steuerberatung sieht den Text
const vorschau = liquiditaetsVorschau({
  heute: "2026-11-20",
  horizont: "4w",
  start: 5000_00,
  posten: [
    { datum: "2026-11-30", betrag: 1000_00, richtung: "aus", text: "Löhne November 2026", quelle: { art: "lohn", id: "2026-11" }, sicherheit: "fest" },
    { datum: "2026-11-20", betrag: 300_00, richtung: "aus", text: "Löhne aus früheren Zeiträumen", quelle: { art: "lohn", id: "" }, sicherheit: "fest" },
  ],
});
const zeilen = (offen: string, rolle: string) => renderToStaticMarkup(createElement(LiquiditaetVerlauf, { vorschau, offen, rolle }));

describe("Liquiditätsvorschau: Löhne im Zeitraum", () => {
  it("verlinkt für den Inhaber auf den Monat der Abrechnungen, ohne Monat auf den Lohn", () => {
    expect(zeilen("2026-11-30", "inhaber")).toContain('Lohn</span> <a href="/lohn?jahr=2026&amp;monat=11">Löhne November 2026</a>');
    expect(zeilen("2026-11-20", "inhaber")).toContain('Lohn</span> <a href="/lohn">Löhne aus früheren Zeiträumen</a>');
  });

  it("zeigt der Steuerberatung, die den Lohn nicht öffnen kann, nur den Text", () => {
    const html = zeilen("2026-11-30", "steuerberatung");
    expect(html).toContain("Lohn</span> Löhne November 2026");
    expect(html).not.toContain('href="/lohn');
  });
});

// Gegenprobe (Nachtrag): Die fortgeschriebene Vorauszahlung verlinkt auf ihre letzte Zahlung im Bankabgleich
describe("Liquiditätsvorschau: Vorauszahlung im Zeitraum", () => {
  it("verlinkt auf den Bankumsatz der letzten Zahlung über alle Konten", () => {
    const mitVorauszahlung = liquiditaetsVorschau({
      heute: "2026-11-20",
      horizont: "4w",
      start: 5000_00,
      posten: [
        {
          datum: "2026-11-20",
          betrag: 800_00,
          richtung: "aus",
          text: "Einkommensteuer Q4",
          quelle: { art: "vorauszahlung", id: "u-42" },
          sicherheit: "erwartet",
        },
      ],
    });
    const html = renderToStaticMarkup(createElement(LiquiditaetVerlauf, { vorschau: mitVorauszahlung, offen: "2026-11-20", rolle: "inhaber" }));
    expect(html).toContain('<a href="/bank?umsatz=u-42&amp;konto=alle&amp;filter=alle">Einkommensteuer Q4</a>');
  });
});
