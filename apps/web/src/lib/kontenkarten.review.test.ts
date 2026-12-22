import { describe, expect, it } from "vitest";
import { type KontoEingabe, kontenkarten } from "./kontenkarten.ts";

const jetzt = new Date("2026-11-26T11:00:00Z");
const giro: KontoEingabe = {
  id: "giro",
  name: "Girokonto",
  purpose: "geschaeft",
  openCount: 0,
  providerBalance: null,
  providerBalanceSince: null,
  lastImport: { format: "camt053", createdAt: "2026-11-26T05:00:00Z", closingBalance: 1_000_00 },
};
// PayPal ohne Anfangsbestand: −300,00 € ist nur die Summe der importierten Umsätze, kein Kontostand
const paypal: KontoEingabe = {
  id: "paypal",
  name: "PayPal",
  purpose: "zahlungsdienstleister",
  openCount: 0,
  providerBalance: -300_00,
  providerBalanceSince: "2026-03-01",
  lastImport: { format: "paypal-api", createdAt: "2026-10-01T05:00:00Z", closingBalance: null },
};
const summe = (...accounts: KontoEingabe[]) => kontenkarten({ accounts, zugaenge: [], konflikte: [], jetzt }).alle.saldo;

describe("Review #3666: Summe an „Alle Konten“", () => {
  it("rechnet die Teilsumme eines stillgelegten Dienstleisters nicht als Kontostand mit", () => {
    expect(summe(giro, paypal)).toBeNull();
    // Null (nicht jedes Konto hat einen vollständigen Saldo) oder 1.000,00 € (ohne das stillgelegte), nie 700,00 €
    expect([null, 1_000_00]).toContain(summe(giro, { ...paypal, closedOn: "2026-10-31" }));
  });
});
