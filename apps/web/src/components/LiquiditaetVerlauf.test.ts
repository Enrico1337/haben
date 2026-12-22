import { liquiditaetsVorschau } from "@haben/core";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LiquiditaetVerlauf, zahlungsverhaltenText } from "./LiquiditaetVerlauf.tsx";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => createElement("a", { href: to }, children),
  linkOptions: <T>(options: T) => options,
}));

// Eine Darlehensrate (#1381) im aufgeklappten Zeitraum: Der Inhaber springt zu den Darlehen, die Steuerberatung sieht den Text
const vorschau = liquiditaetsVorschau({
  heute: "2026-11-20",
  horizont: "4w",
  start: 5000_00,
  posten: [
    {
      datum: "2026-11-30",
      betrag: 1000_00,
      richtung: "aus",
      text: "Hausbank, Rate wie zuletzt gezahlt",
      quelle: { art: "darlehen", id: "d1" },
      sicherheit: "erwartet",
    },
  ],
});
const zeile = (rolle: string) => renderToStaticMarkup(createElement(LiquiditaetVerlauf, { vorschau, offen: "2026-11-30", rolle }));

describe("Liquiditätsvorschau: Darlehensrate im Zeitraum", () => {
  it("verlinkt für den Inhaber auf die Darlehen", () => {
    expect(zeile("inhaber")).toContain('Darlehen</span> <a href="/darlehen">Hausbank, Rate wie zuletzt gezahlt</a>');
  });

  it("zeigt der Steuerberatung, die die Darlehen nicht öffnen kann, nur den Text", () => {
    const html = zeile("steuerberatung");
    expect(html).toContain("Darlehen</span> Hausbank, Rate wie zuletzt gezahlt");
    expect(html).not.toContain('href="/darlehen"');
  });
});

describe("Zahlungsverhalten in der Liquiditätsliste", () => {
  const mitZahlungsverhalten = liquiditaetsVorschau({
    heute: "2026-02-16",
    horizont: "4w",
    start: 5000_00,
    posten: [
      {
        datum: "2026-03-11",
        betrag: 1190_00,
        richtung: "ein",
        text: "RE-2026-011 · Nordwerk Software GmbH",
        quelle: { art: "rechnung", id: "r1" },
        sicherheit: "erwartet",
        zahlungsverhalten: { faellig: "2026-02-27", tage: 12 },
      },
    ],
  });

  it("nennt Fälligkeit und erwarteten Tag in der Zeile", () => {
    const html = renderToStaticMarkup(createElement(LiquiditaetVerlauf, { vorschau: mitZahlungsverhalten, offen: "2026-03-09", rolle: "inhaber" }));
    expect(html).toContain("fällig 27.02.2026, Kunde zahlt im Schnitt 12 Tage später");
  });

  it("formuliert Tage später und früher", () => {
    expect(zahlungsverhaltenText(1)).toBe("1 Tag später");
    expect(zahlungsverhaltenText(-3)).toBe("3 Tage früher");
  });
});

// Abschlag aus dem Zahlungsplan, Verbindlichkeit zum Skonto-Termin und Nachzahlung (#2538)
describe("Abschlag, Skonto und Nachzahlung in der Liquiditätsliste", () => {
  const vorschau2538 = liquiditaetsVorschau({
    heute: "2026-09-16",
    horizont: "4w",
    start: 5000_00,
    posten: [
      {
        datum: "2026-09-22",
        betrag: 211_32,
        richtung: "aus",
        text: "RE-2026/0815 · Netzwerk Hosting GmbH",
        quelle: { art: "beleg", id: "b1" },
        sicherheit: "fest",
        skonto: { faellig: "2026-09-29", prozent: 200, abzug: 4_31 },
      },
      {
        datum: "2026-09-23",
        betrag: 1400_00,
        richtung: "aus",
        text: "Umsatzsteuer 2025, Abschlusszahlung laut Jahreserklärung",
        quelle: { art: "nachzahlung", id: "ust-2025" },
        sicherheit: "fest",
      },
      {
        datum: "2026-09-24",
        betrag: 2000_00,
        richtung: "aus",
        text: "Gewerbesteuer 2025, Nachzahlung laut Steuerberechnung",
        quelle: { art: "nachzahlung", id: "gewst-2025" },
        sicherheit: "geschaetzt",
      },
      {
        datum: "2026-09-25",
        betrag: 3570_00,
        richtung: "ein",
        text: "1. Anzahlung 30 % · AN-2026-004 · Muster GmbH",
        quelle: { art: "abschlag", id: "a1" },
        sicherheit: "geschaetzt",
      },
    ],
  });
  const html = (rolle: string) => renderToStaticMarkup(createElement(LiquiditaetVerlauf, { vorschau: vorschau2538, offen: "2026-09-21", rolle }));

  it("nennt beim Skonto-Termin Fälligkeit, Satz und Abzug", () => {
    expect(html("inhaber")).toContain("fällig 29.09.2026, 2\u00a0% Skonto (-4,31\u00a0€)");
  });

  it("verlinkt den Abschlag für den Inhaber auf das Angebot, die Steuerberatung sieht den Text", () => {
    expect(html("inhaber")).toContain('Abschlag</span> <a href="/angebote/$id">1. Anzahlung 30 % · AN-2026-004 · Muster GmbH</a>');
    const steuerberatung = html("steuerberatung");
    expect(steuerberatung).toContain("Abschlag</span> 1. Anzahlung 30 % · AN-2026-004 · Muster GmbH");
    expect(steuerberatung).not.toContain("/angebote/");
  });

  it("verlinkt die Nachzahlung der Umsatzsteuer in die Jahreserklärung, die der Gewerbesteuer in den Abschluss", () => {
    expect(html("inhaber")).toContain('<a href="/jahreserklaerung/$jahr">Umsatzsteuer 2025, Abschlusszahlung laut Jahreserklärung</a>');
    expect(html("inhaber")).toContain('<a href="/abschluss/$jahr">Gewerbesteuer 2025, Nachzahlung laut Steuerberechnung</a>');
  });
});
