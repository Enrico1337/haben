import type { BELEG_PLATZHALTER } from "@haben/core";
import { anredeVon, gruppierteIban } from "@haben/core";
import { type Buyer, type InvoiceDocument, invoiceKindTitle, type NumberedConfirmationDocument, type QuoteDocument, texts } from "@haben/dokumente";
import type { Company } from "../stammdaten/index.ts";

/*
 * Platzhalter in Einleitung und Hinweis von Rechnung und Angebot (#1334), auch aus Textbausteinen: Im Entwurf stehen sie
 * als Text, aufgelöst werden sie in der Vorschau und beim Festschreiben. Danach stehen in Rechnung, PDF und XML die
 * Werte, nicht mehr die Platzhalter. Dieselben Platzhalter gelten im eigenen Satz unter der Summe aus den Firmendaten
 * (#1211); der steht nur im PDF. Die Namen sind die der E-Mail-Vorlagen; neu sind {leistungszeitraum}, {iban} und
 * {bic}. Unbekannte Platzhalter bleiben stehen (fillTemplate), damit ein Tippfehler auffällt.
 */

/** Ersetzt {name} durch den Wert; unbekannte Platzhalter bleiben stehen. Auch für die E-Mail-Vorlagen (invoice-mail.ts) */
export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}

type Werte = Record<keyof typeof BELEG_PLATZHALTER, string>;

/** Namen aus dem Beleg, auch für den Versand. {anrede} gehört nicht dazu: Sie gilt nur im Text des Belegs (gemeinsameWerte). */
export function kundenNamen(buyer: Buyer | null) {
  return { kunde: buyer?.name ?? "", ansprechpartner: buyer?.ansprechpartner?.name ?? "" };
}

function gemeinsameWerte(doc: InvoiceDocument | NumberedConfirmationDocument, t: ReturnType<typeof texts>) {
  const { serviceFrom: von, serviceTo: bis } = doc;
  const leistungszeitraum = von && bis && von !== bis ? `${t.date(von)} – ${t.date(bis)}` : von || bis ? t.date((von ?? bis)!) : "";
  return {
    // Im Entwurfs-PDF gibt es noch keine Nummer: „ENTWURF“ wie die Markierung auf dem Blatt
    nummer: doc.number || t.draft.mark,
    datum: t.date(doc.issueDate),
    leistungszeitraum,
    ...kundenNamen(doc.buyer),
    anrede: anredeVon(doc.buyer?.ansprechpartner),
    firma: doc.seller.name,
    iban: doc.seller.iban ? gruppierteIban(doc.seller.iban) : "",
    bic: doc.seller.bic ?? "",
  };
}

/** Werte einer Rechnung; der Betrag in der Währung der Rechnung wie in der E-Mail ({betrag}) */
export function rechnungsWerte(doc: InvoiceDocument): Werte {
  const t = texts(doc.language, doc.currency);
  return {
    ...gemeinsameWerte(doc, t),
    ...(doc.factoring ? { iban: gruppierteIban(doc.factoring.iban), bic: "" } : {}),
    art: invoiceKindTitle(t, doc),
    betrag: t.money(doc.totals.gross),
    faellig: doc.dueDate ? t.date(doc.dueDate) : "",
    gueltig: "",
  };
}

export function angebotsWerte(doc: QuoteDocument): Werte {
  // Betrag in der Währung des Angebots wie im PDF (#2063)
  const t = texts(doc.language, doc.currency);
  return { ...gemeinsameWerte(doc, t), art: t.titles.angebot, betrag: t.money(doc.totals.gross), faellig: "", gueltig: t.date(doc.validUntil) };
}

/** Einleitung und Hinweis mit aufgelösten Platzhaltern; alles andere bleibt, wie es ist */
export function mitPlatzhaltern<D extends InvoiceDocument | NumberedConfirmationDocument>(doc: D, werte: Werte): D {
  return {
    ...doc,
    ...(doc.intro ? { intro: fillTemplate(doc.intro, werte) } : {}),
    ...(doc.note ? { note: fillTemplate(doc.note, werte) } : {}),
  };
}

/** Festgeschriebene Auftragsbestätigung (#1572): Werte der bestätigten Auswahl und ihrer eigenen Nummer */
export function bestaetigungMitPlatzhaltern(doc: NumberedConfirmationDocument): NumberedConfirmationDocument {
  const t = texts(doc.language, doc.currency);
  return mitPlatzhaltern(doc, { ...gemeinsameWerte(doc, t), art: t.confirmation, betrag: t.money(doc.totals.gross), faellig: "", gueltig: "" });
}

/** Eigene Sätze unter der Summe aus den Firmendaten (#1211); leer = Vorgabe */
type Saetze = Pick<Company, "zahlungssatz" | "schlusssatzAngebot">;

/**
 * Eigener Satz mit eingesetzten Platzhaltern; nur auf Belegen in Deutsch, englische behalten den Satz aus i18n.ts. Leere
 * Werte hinterlassen keine doppelten Leerzeichen; bleibt nichts übrig, gilt die Vorgabe
 */
function satzUnterSumme(vorlage: string, doc: InvoiceDocument | QuoteDocument, werte: Werte): string | undefined {
  if (!vorlage || (doc.language ?? "de") !== "de") return undefined;
  // Das geschützte Leerzeichen vor „€“ (t.money) bleibt
  return (
    fillTemplate(vorlage, werte)
      .replace(/[^\S\u00a0]+/g, " ")
      .trim() || undefined
  );
}

/** Rechnung mit aufgelösten Platzhaltern in Einleitung, Hinweis und dem eigenen Zahlungssatz */
export function rechnungMitPlatzhaltern(doc: InvoiceDocument, saetze: Saetze): InvoiceDocument {
  const werte = rechnungsWerte(doc);
  // Ein eigener Zahlungssatz könnte das Firmenkonto als Ziel nennen; bei Abtretung gilt der Satz des Belegs.
  const paymentText = doc.factoring ? undefined : satzUnterSumme(saetze.zahlungssatz, doc, werte);
  return { ...mitPlatzhaltern(doc, werte), ...(paymentText ? { paymentText } : {}) };
}

/** Angebot mit aufgelösten Platzhaltern in Einleitung, Hinweis und dem eigenen Schlusssatz */
export function angebotMitPlatzhaltern(doc: QuoteDocument, saetze: Saetze): QuoteDocument {
  const werte = angebotsWerte(doc);
  const closingText = satzUnterSumme(saetze.schlusssatzAngebot, doc, werte);
  return { ...mitPlatzhaltern(doc, werte), ...(closingText ? { closingText } : {}) };
}

type Texte = { intro: string; note: string; introVorlage: string; noteVorlage: string };

/**
 * Was beim Festschreiben in den Beleg geht (#1334): in intro/note die Werte wie auf dem Blatt, in die Vorlage der Text
 * mit Platzhaltern, aber nur, wenn eingesetzt wurde; ohne Platzhalter bleibt sie leer
 */
export function textMitVorlage(entwurf: Pick<Texte, "intro" | "note">, blatt: { intro?: string; note?: string }): Texte {
  const intro = blatt.intro ?? "";
  const note = blatt.note ?? "";
  return { intro, note, introVorlage: intro === entwurf.intro ? "" : entwurf.intro, noteVorlage: note === entwurf.note ? "" : entwurf.note };
}

/** Einleitung und Hinweis mit Platzhaltern für Kopie, Rechnung aus Angebot und Auftragsbestätigung; ohne Vorlage der Text selbst */
export function mitVorlage(beleg: Texte): Pick<Texte, "intro" | "note"> {
  return { intro: beleg.introVorlage || beleg.intro, note: beleg.noteVorlage || beleg.note };
}
