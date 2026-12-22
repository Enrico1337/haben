import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({ Link: () => null, useRouterState: () => undefined }));
vi.mock("../../components/AmazonAbruf.tsx", () => ({ amazonMenuePunkt: () => ({ key: "amazon", label: "Amazon Datenabruf" }) }));
import type { Kontokarte } from "../../lib/kontenkarten.ts";
import type { KontoAbruf } from "./-bank-abruf.tsx";
import { KontoAktionen, kartenAktionen } from "./-bank-kartenleiste.tsx";

describe("Review #3666: „Umsätze importieren“ der Schnellsuche am Amazon-Konto", () => {
  it("findet sein Ziel für den Fokus (docs/suche.md, docs/barrierefreiheit.md), auch wenn der Datenabruf der Knopf ist", () => {
    const karte = {
      id: "amazon",
      name: "Amazon.de",
      gruppe: "zahlungsdienstleister",
      saldo: 10_00,
      saldoSeit: null,
      offen: 1,
      quelle: "Amazon · heute 06:00",
      aktualisiert: "06:00",
      vorbehalt: null,
      status: null,
      zugang: { art: "store", verbindungId: "amazon" },
      fehler: null,
    } as Kontokarte;
    const abruf = { abrufbar: () => ({ geht: true, grund: null }), laeuft: () => false } as unknown as KontoAbruf;
    const punkte = kartenAktionen(karte, {
      abruf,
      dateiFuer: () => {},
      nameUndZweck: () => {},
      vonHand: { konten: new Set(), eintragen: () => {} },
      zuVerbindungen: () => {},
      zuStore: () => {},
      hatVerbindungen: false,
      amazon: { konten: new Set(["amazon"]), starten: () => {}, laeuft: false },
    });
    expect(punkte.map((p) => p.label)).toContain("Datei importieren");
    // bank.tsx: useNeuAusAdresse(() => document.getElementById("bank-datei-import")?.focus())
    expect(renderToStaticMarkup(createElement(KontoAktionen, { karte, abruf, punkte }))).toContain('id="bank-datei-import"');
  });
});
