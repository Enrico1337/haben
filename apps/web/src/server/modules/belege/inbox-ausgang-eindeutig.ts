import { UserError } from "../../errors.ts";
import { adoptForeignInvoiceFile, eindeutigeFremdrechnung, UmsatzgrenzeError, type UmsatzStand } from "../rechnungen/index.ts";
import { outgoingFile } from "./inbox-ausgang.ts";
import { rechnungUebernommen } from "./rechnung-uebernommen.ts";

/*
 * „Alle eindeutigen übernehmen“ unter „Zu übernehmen“ (#2628): erst prüfen, welche wartenden Ausgangsrechnungen eindeutig sind
 * (für die Rückfrage mit Nummer, Kunde, Steuerbehandlung und Betrag, ohne Nummern, die es schon gibt oder die die Auswahl doppelt
 * enthält), dann nach der Bestätigung übernehmen. Beim Übernehmen wird jede Datei unmittelbar vorher noch einmal geprüft, auch
 * die Nummer, und das Buchen lehnt eine vergebene Nummer ohnehin ab. Jede Rechnung bucht in ihrer eigenen Transaktion, mit dem Eintrag als
 * erledigt; was dabei scheitert, bleibt mit Grund unter „Zu übernehmen“ und hält die übrigen nicht auf.
 */

/** Ergebnis je Eintrag: eindeutig mit dem, was die Rückfrage nennt, oder der Grund, warum die Datei ins Formular gehört */
export type EindeutigGeprueft =
  | { id: string; eindeutig: true; nummer: string; kunde: string; steuer: string; brutto: number }
  | { id: string; eindeutig: false; nummer: string | null; grund: string };

/** Ergebnis je Eintrag nach dem Übernehmen */
export type EindeutigUebernommen = { id: string; nummer: string; invoiceId: string } | { id: string; nummer: string | null; grund: string };

/** Die wartende Datei oder, wenn es den Eintrag nicht mehr gibt, der Grund */
async function wartendeDatei(id: string): Promise<{ datei: Awaited<ReturnType<typeof outgoingFile>> } | { grund: string }> {
  try {
    return { datei: await outgoingFile(id) };
  } catch (error) {
    if (error instanceof UserError) return { grund: error.message };
    throw error;
  }
}

async function pruefen(id: string) {
  const geladen = await wartendeDatei(id);
  if ("grund" in geladen) return { eindeutig: false as const, nummer: null, grund: geladen.grund };
  const { datei } = geladen;
  const file = { bytes: datei.bytes, filename: datei.row.filename, mimeType: datei.row.mimeType };
  return { file, ...(await eindeutigeFremdrechnung(file, datei.row.angaben)) };
}

/** Welche der wartenden Einträge eindeutig sind; bucht nichts */
export async function eindeutigePruefen(ids: readonly string[]): Promise<EindeutigGeprueft[]> {
  const ergebnis: EindeutigGeprueft[] = [];
  /** Nummern, die schon ein eindeutiger Eintrag dieser Auswahl trägt: Übernommen würde nur der erste */
  const nummern = new Set<string>();
  for (const id of ids) {
    const geprueft = await pruefen(id);
    if (!geprueft.eindeutig) {
      ergebnis.push({ id, eindeutig: false, nummer: geprueft.nummer, grund: geprueft.grund });
    } else if (nummern.has(geprueft.nummer)) {
      const grund = `Die Rechnungsnummer ${geprueft.nummer} tragen mehrere Rechnungen; die weiteren übernimmst du im Formular.`;
      ergebnis.push({ id, eindeutig: false, nummer: geprueft.nummer, grund });
    } else {
      nummern.add(geprueft.nummer);
      ergebnis.push({ id, eindeutig: true, nummer: geprueft.nummer, kunde: geprueft.kunde, steuer: geprueft.steuer, brutto: geprueft.brutto });
    }
  }
  return ergebnis;
}

/**
 * Übernimmt die eindeutigen Einträge nacheinander, wie es das Formular ohne Änderung täte; die Rückfrage zur
 * Kleinunternehmergrenze bestätigt nur der Mensch im Formular, also bleibt eine solche Rechnung stehen.
 */
export async function eindeutigeUebernehmen(actor: string, ids: readonly string[], umsatzStand: UmsatzStand): Promise<EindeutigUebernommen[]> {
  const ergebnis: EindeutigUebernommen[] = [];
  for (const id of ids) {
    const geprueft = await pruefen(id);
    if (!geprueft.eindeutig) {
      ergebnis.push({ id, nummer: geprueft.nummer, grund: geprueft.grund });
      continue;
    }
    try {
      const danach = rechnungUebernommen(actor, { postfach: id, art: geprueft.angaben.art });
      const { id: invoiceId } = await adoptForeignInvoiceFile(actor, geprueft.angaben, geprueft.file, umsatzStand, danach);
      ergebnis.push({ id, nummer: geprueft.nummer, invoiceId });
    } catch (error) {
      if (error instanceof UmsatzgrenzeError) {
        ergebnis.push({ id, nummer: geprueft.nummer, grund: "Haben fragt bei dieser Rechnung nach der Kleinunternehmergrenze; übernimm sie im Formular." });
      } else if (error instanceof UserError) {
        ergebnis.push({ id, nummer: geprueft.nummer, grund: error.message });
      } else {
        throw error;
      }
    }
  }
  return ergebnis;
}
