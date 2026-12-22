import { describe, expect, it } from "vitest";
import { bankSachkonto, bankSachkontoIndex, bankSachkonten, geldkonto, istBankSachkonto } from "./bank-sachkonto.ts";
import { ebilanzPosition } from "./ebilanz.ts";
import { kontoImKontenrahmen } from "./kontenrahmen-wechsel.ts";
import { kontenkennzahlen } from "./ledger.ts";
import { ledgerManagedAccounts, manualPostingIssues } from "./manual.ts";

/*
 * Eigenes Sachkonto je Bankkonto (#1853): SKR03 1201–1288, SKR04 1801–1888 neben der Bank 1200 bzw. 1800, gespeichert als
 * Abstand zur Bank. 1289 und 1889 sind im DATEV-Kontenrahmen 2026 (Art.-Nr. 11174/11175, S. 6) mit „R“ gekennzeichnet:
 * erst bebuchbar, wenn ihnen eine andere Funktion zugeteilt ist (Legende S. 36).
 */

const line = (account: string, debit: number, credit: number) => ({ account, debit, credit });

describe("Bank-Sachkonto", () => {
  it.each([
    ["SKR03", null, "1200"],
    ["SKR03", 1, "1201"],
    ["SKR03", 88, "1288"],
    ["SKR04", null, "1800"],
    ["SKR04", 1, "1801"],
    ["SKR04", 88, "1888"],
  ] as const)("%s, Abstand %s: %s", (kr, index, konto) => {
    expect(bankSachkonto(kr, index)).toBe(konto);
    expect(bankSachkontoIndex(kr, konto)).toBe(index ?? 0);
  });

  it.each([0, 89, 90, 1.5, -1])("Abstand %s gibt es nicht", (index) => {
    expect(() => bankSachkonto("SKR03", index)).toThrow(RangeError);
  });

  it.each([
    ["SKR03", "1288", true],
    // Reserviert (DATEV „R“)
    ["SKR03", "1289", false],
    ["SKR03", "1290", false],
    ["SKR03", "1199", false],
    ["SKR03", "1800", false],
    ["SKR04", "1888", true],
    ["SKR04", "1889", false],
    ["SKR04", "1890", false],
    // SKR04 1200 sind Forderungen, SKR03 1800 Privatentnahmen
    ["SKR04", "1200", false],
    ["SKR04", "12001", false],
  ] as const)("%s: %s ist Bank-Sachkonto: %s", (kr, konto, ja) => {
    expect(istBankSachkonto(kr, konto)).toBe(ja);
  });

  it("alle Konten eines Rahmens, die Bank zuerst", () => {
    const konten = bankSachkonten("SKR04");
    expect(konten).toHaveLength(89);
    expect(konten[0]).toBe("1800");
    expect(konten.at(-1)).toBe("1888");
  });

  it.each([
    ["SKR03", { ledgerIndex: null, bankLedgerIndex: null }, "1200"],
    ["SKR03", { ledgerIndex: null, bankLedgerIndex: 2 }, "1202"],
    ["SKR04", { ledgerIndex: 1, bankLedgerIndex: null }, "1461"],
    ["SKR04", { ledgerIndex: null, bankLedgerIndex: 1 }, "1801"],
  ] as const)("%s: Geldkonto von %o ist %s", (kr, konto, erwartet) => {
    expect(geldkonto(kr, konto)).toBe(erwartet);
  });
});

describe("Bank-Sachkonten in den Regeln der Buchhaltung", () => {
  it.each([
    ["SKR03", "1201", "1288"],
    ["SKR04", "1801", "1888"],
  ] as const)("%s: %s und %s führt das Nebenbuch Bank; in der Eröffnung erlaubt, als Umbuchung nicht", (kr, erstes, letztes) => {
    expect(ledgerManagedAccounts(kr).get(erstes)).toBe("Bank");
    expect(ledgerManagedAccounts(kr).get(letztes)).toBe("Bank");
    const eroeffnung = [line(erstes, 100, 0), line("9000", 0, 100)];
    expect(manualPostingIssues(eroeffnung, kr, "gmbh", "eroeffnung")).toEqual([]);
    expect(manualPostingIssues(eroeffnung, kr, "gmbh", "umbuchung").join()).toContain(`Konto ${erstes} führt das Nebenbuch Bank`);
  });

  it.each([
    ["SKR03", "1201"],
    ["SKR04", "1888"],
  ] as const)("%s: Umbuchung auf %s im Einzelunternehmen nennt den Bank-Anfangsbestand wie bei der Bank", (kr, konto) => {
    // Gegenkonto ohne Saldenvortrag (9000 löste den Hinweis schon allein aus): SKR03 1590 bzw. SKR04 1370 Durchlaufende Posten
    const issues = manualPostingIssues([line(konto, 100, 0), line(kr === "SKR03" ? "1590" : "1370", 0, 100)], kr, "einzelunternehmen", "umbuchung");
    expect(issues.join()).toContain("Mit EÜR braucht der Bank-Anfangsbestand keine Buchung");
  });

  it.each([
    ["SKR03", "1201", 5_000, "bs.ass.currAss.cashEquiv.bank"],
    ["SKR03", "1288", -5_000, "bs.eqLiab.liab.bank.other"],
    ["SKR04", "1801", 5_000, "bs.ass.currAss.cashEquiv.bank"],
    ["SKR04", "1888", -5_000, "bs.eqLiab.liab.bank.other"],
  ] as const)("%s: E-Bilanz zeigt %s mit Saldo %s als %s", (kr, konto, saldo, position) => {
    expect(ebilanzPosition(kr, konto, saldo)).toBe(position);
  });

  it.each([
    ["1201", "1801"],
    ["1288", "1888"],
    ["1361", "1461"],
    ["1369", "1469"],
  ])("Wechsel des Kontenrahmens: SKR03 %s ↔ SKR04 %s", (skr03, skr04) => {
    expect(kontoImKontenrahmen("SKR03", "SKR04", skr03)).toBe(skr04);
    expect(kontoImKontenrahmen("SKR04", "SKR03", skr04)).toBe(skr03);
  });

  it("Kennzahl Bank zählt alle Bank-Sachkonten", () => {
    const row = (account: string, soll: number, haben: number) => ({
      kontenrahmen: "SKR03" as const,
      account,
      name: "",
      eroeffnung: 0,
      vortrag: 0,
      soll,
      haben,
      sollJahr: soll,
      habenJahr: haben,
      saldo: soll - haben,
    });
    expect(kontenkennzahlen([row("1200", 10_000, 0), row("1201", 2_500, 500), row("1290", 1_000, 0)], 0).bank).toBe(12_000);
  });
});
