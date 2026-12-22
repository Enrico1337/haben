import { JOURNAL_KENNZAHLEN, leereJournalKennzahlen } from "@haben/core";
import { euerUstZeilen } from "@haben/elster";
import { describe, expect, it } from "vitest";
import { belegteZeilen, dialogZeilen, OHNE_BEZUG, REST, ZEILEN, zahlungsSpalten } from "./-auswertungen-betriebe-ust-zeilen.ts";

describe("Kennzahlen je Betrieb (#484)", () => {
  it("zeigt jede Kennzahl des Journals in einer Zeile, auch Kz 87", () => {
    const gezeigt = new Set(ZEILEN.flatMap((z) => [z.bemessung, z.steuer]));
    expect(JOURNAL_KENNZAHLEN.filter((f) => !gezeigt.has(f))).toEqual([]);
  });

  it("nennt Kz 87 nur, wenn die Gruppe Umsätze zu 0 % nach § 12 Abs. 3 UStG hat", () => {
    expect(belegteZeilen(leereJournalKennzahlen())).toEqual([]);
    expect(belegteZeilen({ ...leereJournalKennzahlen(), kz87: 10_000 }).map((z) => z.kz)).toEqual(["87"]);
  });
});

describe("Zahlungen ans Finanzamt je Betrieb, Jahresansicht (#484)", () => {
  it("nennt die Zeilen der Anlage EÜR des Vordrucks: Zeile 58 im Jahr 2025, Zeile 59 ab 2026", () => {
    expect(zahlungsSpalten(euerUstZeilen(2025))).toEqual({
      gezahlt: "An das Finanzamt gezahlt (Zeile 58)",
      gezahltKurz: "Gezahlt (Zeile 58)",
      erstattet: "Erstattet (Zeile 18)",
    });
    expect(zahlungsSpalten(euerUstZeilen(2026))).toEqual({
      gezahlt: "An das Finanzamt gezahlt (Zeile 59)",
      gezahltKurz: "Gezahlt (Zeile 59)",
      erstattet: "Erstattet (Zeile 18)",
    });
  });

  it("zeigt beim Rückfall-Betrieb die Buchungen ohne Zuordnung als eigene Zeile, sodass die Anteile des Dialogs seine Zeile ergeben", () => {
    const zahlungen = [{ id: "z1", datum: "2026-05-05", konto: null, betrag: 12_345, anteil: 12_345 }];
    const zeilen = dialogZeilen(zahlungen, 50_000);
    expect(zeilen.map((z) => [z.konto, z.betrag, z.anteil])).toEqual([
      [OHNE_BEZUG, 12_345, 12_345],
      [REST, null, 50_000],
    ]);
    expect(zeilen.reduce((s, z) => s + z.anteil, 0)).toBe(62_345);
  });

  it("zeigt ohne Buchungen ohne Zuordnung keine Zeile dafür, bei einem negativen Betrag (Erstattung) mit Vorzeichen", () => {
    const zahlungen = [{ id: "z1", datum: "2026-05-05", konto: "Mai 2026", betrag: 100, anteil: 100 }];
    expect(dialogZeilen(zahlungen, 0)).toHaveLength(1);
    expect(dialogZeilen([], -700).map((z) => z.anteil)).toEqual([-700]);
  });

  it("reicht bei einer Zahlung mit festen Anteilen die Kennzeichnung an die Zeile des Dialogs weiter", () => {
    const zahlungen = [{ id: "z1", datum: "2025-12-15", konto: "November 2025", betrag: 9_500, anteil: 19_000, eingefroren: true }];
    expect(dialogZeilen(zahlungen, 0).map((z) => z.eingefroren)).toEqual([true]);
  });
});
