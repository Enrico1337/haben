import { istSteuerkonto, type Kontenrahmen } from "@haben/core";
import { splitEntry } from "@haben/import";
import type { Posting } from "./ledger.ts";

/**
 * Die Zeilen, wie DATEV sie bekommt: Zeilen auf Steuerkonten ohne KOST1 und KOST2 (#484). Steuerzeilen tragen die KOST1
 * ihrer Erlös- oder Aufwandszeile; nach dem Beschluss zu #484 (Punkt 2, "DATEV-Export bytegleich":
 * https://github.com/Speicherstadt/haben/issues/484#issuecomment-7814525032) geht die KOST an Steuerkonten nicht in den
 * Export. Außerdem würde `splitEntry` Zeilen mit verschiedenen KOST1 nicht mehr paaren (Direktbuchung mit Gebühr, § 13b).
 *
 * Eine Steuerzeile, die nur wegen der KOST1 auf mehrere Zeilen verteilt ist, geht wieder als eine Zeile je Konto (Saldo aus Soll und Haben)
 * hinaus. Solche Zeilen tragen den Index ihres Satzes als `euerGruppierung`; auf Steuerkonten gab es sie vorher nicht. Sonst
 * entstünden aus ihr mehrere Buchungssätze, und der Stapel wäre nicht mehr der, der ohne die KOST1 an der Steuer entstanden
 * wäre.
 */
export function datevZeilen<
  T extends { account: string; debit: number; credit: number; kost1?: string | null; kost2?: string | null; euerGruppierung?: number | null },
>(kontenrahmen: Kontenrahmen, zeilen: readonly T[]): T[] {
  const ergebnis: T[] = [];
  const zusammengefasst = new Map<string, number>();
  for (const zeile of zeilen) {
    const geteilt = zeile.euerGruppierung != null;
    if (!istSteuerkonto(kontenrahmen, zeile.account) || (!geteilt && !zeile.kost1 && !zeile.kost2)) {
      ergebnis.push(zeile);
      continue;
    }
    const ohneKost = { ...zeile, kost1: null, kost2: null };
    const schluessel = `${zeile.account}|${zeile.euerGruppierung}`;
    const vorhanden = geteilt ? zusammengefasst.get(schluessel) : undefined;
    if (vorhanden === undefined) {
      if (geteilt) zusammengefasst.set(schluessel, ergebnis.length);
      ergebnis.push(ohneKost);
    } else {
      // Teile eines Satzes können gegenläufig sein (negative Position): Saldo bilden, nicht je Seite zusammenfassen.
      const erste = ergebnis[vorhanden]!;
      const saldo = erste.debit - erste.credit + zeile.debit - zeile.credit;
      ergebnis[vorhanden] = { ...erste, debit: Math.max(saldo, 0), credit: Math.max(-saldo, 0) };
    }
  }
  return ergebnis;
}

/**
 * DATEV führt pro Buchungssatz je ein Feld für KOST1 und KOST2 (37/38).
 * https://developer.datev.de/de/file-formats/details/datev-format/format-description/booking-batch
 * Gibt den Grund zurück, wenn sich die Buchung mit diesen Kostenstellen nicht exportieren lässt.
 */
export function datevKostenstellenProblem(firma: { kontenrahmen: Kontenrahmen }, buchung: Pick<Posting, "date" | "description" | "lines">): string | null {
  const lines = datevZeilen(firma.kontenrahmen, buchung.lines);
  if (!lines.some((zeile) => zeile.kost1 || zeile.kost2)) return null;
  try {
    splitEntry({ ...buchung, lines, voucher: "", locked: false }, firma.kontenrahmen);
    return null;
  } catch (error) {
    // Zeilen auf beiden Seiten, etwa eine Position mit Minus: Die Meldung aus dem Export nennt nur den DATEV-Satz (#3325)
    if (error instanceof Error && error.message.includes("Verschiedene KOST"))
      return `${error.message} Gib den Positionen mit Plus und Minus dieselbe Kostenstelle oder erfasse sie in getrennten Belegen.`;
    return error instanceof Error ? error.message : "Die Aufteilung mit Kostenstellen lässt sich nicht nach DATEV exportieren.";
  }
}
