import type { Cents } from "./money.ts";

/*
 * Lebenszyklen von Rechnung, Angebot und Voranmeldung und die Regel „offener Betrag“ als reine Funktionen (#81).
 * Die Datenbank liefert nur Fakten (Status, Summen, Zahlungen, ob storniert), entschieden wird hier. So rechnen
 * Rechnungsliste, Bankabgleich, offene Posten und die Sperre der Firmendaten garantiert gleich.
 */

// Rechnungen --------------------------------------------------------------------------------------------------

export type InvoiceStatus = "draft" | "final";
export type InvoiceKind = "rechnung" | "storno" | "korrektur";

export type InvoiceListStatus = "entwurf" | "offen" | "teilbezahlt" | "bezahlt" | "ausgebucht" | "ueberfaellig" | "storniert" | "storno" | "korrektur";

export interface InvoiceFacts {
  status: InvoiceStatus;
  kind: InvoiceKind;
  /** Brutto; Storno und Korrektur negativ */
  gross: Cents;
  /** Summe der Zuordnungen auf diese Rechnung, Vorzeichen wie auf dem Konto */
  paid: Cents;
  /** Es gibt ein festgeschriebenes Storno zu dieser Rechnung */
  cancelled: boolean;
  /** Nur beim Storno: was auf die stornierte Rechnung gezahlt wurde */
  paidOnOriginal?: Cents;
  /** Davon als Forderungsausfall ausgebucht (in paid enthalten) */
  writtenOffLoss?: Cents;
}

/**
 * Offen bei einer Stornorechnung: Rechnung und Storno heben sich auf, übrig bleibt, was auf die Rechnung
 * schon gezahlt und noch nicht erstattet wurde (negativ, also eine Auszahlung).
 */
export function stornoOpen(paidOnOriginal: Cents, paidOnStorno: Cents): Cents {
  return 0 - paidOnOriginal - paidOnStorno;
}

/**
 * Offener Betrag einer Rechnung, Vorzeichen wie die Rechnung: positiv = der Kunde schuldet noch, negativ = zu erstatten
 * (Korrektur, Storno einer bezahlten Rechnung). Entwürfe und stornierte Rechnungen sind nie offen.
 */
export function invoiceOpen(i: InvoiceFacts): Cents {
  if (i.status !== "final" || i.cancelled) return 0;
  if (i.kind === "storno") return stornoOpen(i.paidOnOriginal ?? 0, i.paid);
  return i.gross - i.paid;
}

/** Status für die Rechnungsliste */
export function invoiceListStatus(i: InvoiceFacts & { dueDate: string }, today: string): InvoiceListStatus {
  if (i.status === "draft") return "entwurf";
  if (i.kind === "storno") return "storno";
  if (i.cancelled) return "storniert";
  if (i.kind === "korrektur") return "korrektur";
  const open = invoiceOpen(i);
  if (open === 0) return (i.writtenOffLoss ?? 0) !== 0 ? "ausgebucht" : "bezahlt";
  // Überzahlt: nichts mehr offen, also weder überfällig noch zu mahnen
  if (open < 0) return "bezahlt";
  if (i.dueDate < today) return "ueberfaellig";
  if (i.paid !== 0) return "teilbezahlt";
  return "offen";
}

/** Was gegen das Ändern oder Löschen spricht; null = Entwurf, frei */
export function invoiceEditProblem(i: Pick<InvoiceFacts, "status">): string | null {
  return i.status === "draft" ? null : "Die Rechnung ist festgeschrieben und kann nicht mehr geändert werden.";
}

/** Was gegen Storno oder Korrektur einer Rechnung spricht; null = in Ordnung */
export function cancellationProblem(
  original: Pick<InvoiceFacts, "status" | "kind"> & { number: string | null },
  facts: { cancelled: boolean; deductedIn: string | null },
  kinds: readonly InvoiceFacts["kind"][] = ["rechnung"],
): string | null {
  if (original.status !== "final" || !kinds.includes(original.kind)) return "Nur festgeschriebene Rechnungen können storniert oder korrigiert werden";
  if (facts.cancelled) return `Die Rechnung ${original.number} ist bereits storniert`;
  if (facts.deductedIn) return `Die Abschlagsrechnung ist in Schlussrechnung ${facts.deductedIn} abgezogen. Storniere zuerst die Schlussrechnung`;
  return null;
}

// Belege -------------------------------------------------------------------------------------------------------

/**
 * Offener Betrag eines über die Bank zu zahlenden Belegs, Vorzeichen wie auf dem Konto: Eine Ausgabe ist negativ,
 * eine Gutschrift positiv. `paid` ist die Summe der Zuordnungen (Ausgang negativ).
 */
export function documentOpen(gross: Cents, paid: Cents): Cents {
  return 0 - gross - paid;
}

export type DocumentListStatus = "bezahlt" | "teilbezahlt" | "offen";

/**
 * Zahlungsstand eines gebuchten Belegs über das Geschäftskonto in der Belegliste (#2187), mit derselben Regel wie der
 * Bankabgleich: `paid` wie bei documentOpen, also Zuordnungen, Ausbuchungen und Verrechnungen mit dem Vorzeichen des Kontos
 */
export function documentListStatus(gross: Cents, paid: Cents): DocumentListStatus {
  if (documentOpen(gross, paid) === 0) return "bezahlt";
  return paid === 0 ? "offen" : "teilbezahlt";
}

// Angebote -----------------------------------------------------------------------------------------------------

export type QuoteStatus = "draft" | "final";
export type QuoteDecision = "angenommen" | "abgelehnt";
export type QuoteListStatus = "entwurf" | "offen" | "abgelaufen" | "angenommen" | "abgelehnt" | "abgerechnet" | "ersetzt";

export interface QuoteFacts {
  status: QuoteStatus;
  decision: QuoteDecision | null;
  /** Rechnung, die aus dem Angebot entstanden ist */
  invoiceId: string | null;
  validUntil: string;
  /** Nummer der festgeschriebenen Revision, die diese Fassung ersetzt (#1570); null = jüngste Fassung */
  replacedBy: string | null;
}

export function quoteStatus(q: QuoteFacts, today: string): QuoteListStatus {
  if (q.status === "draft") return "entwurf";
  if (q.invoiceId) return "abgerechnet";
  if (q.replacedBy) return "ersetzt";
  if (q.decision) return q.decision;
  return q.validUntil < today ? "abgelaufen" : "offen";
}

export function quoteEditProblem(q: Pick<QuoteFacts, "status">): string | null {
  return q.status === "draft" ? null : "Das Angebot ist festgeschrieben und kann nicht mehr geändert werden.";
}

function replacedProblem(q: Pick<QuoteFacts, "replacedBy">): string | null {
  return q.replacedBy ? `Das Angebot ist ersetzt durch ${q.replacedBy}; nur die jüngste Revision gilt.` : null;
}

/** Antwort des Kunden festhalten oder zurücknehmen: nur festgeschrieben, nicht ersetzt und solange keine Rechnung daraus entstanden ist */
export function quoteDecisionProblem(q: Pick<QuoteFacts, "status" | "invoiceId" | "replacedBy">): string | null {
  if (q.status !== "final") return "Das Angebot ist noch ein Entwurf.";
  if (q.invoiceId) return "Aus dem Angebot ist bereits eine Rechnung entstanden.";
  return replacedProblem(q);
}

/** Rechnung aus dem Angebot: festgeschrieben, noch nicht abgerechnet, nicht abgelehnt, nicht ersetzt */
export function quoteInvoiceProblem(q: Pick<QuoteFacts, "status" | "invoiceId" | "decision" | "replacedBy">): string | null {
  if (q.status !== "final") return "Nur festgeschriebene Angebote lassen sich abrechnen.";
  if (q.invoiceId) return "Aus dem Angebot ist bereits eine Rechnung entstanden.";
  if (q.decision === "abgelehnt") return "Das Angebot ist als abgelehnt markiert.";
  return replacedProblem(q);
}

/** Belege, die auf eine Fassung zeigen: Rechnungen (auch Abschläge, ohne stornierte) und Auftragsbestätigungen */
export type QuoteFollowUps = { invoice: boolean; orderConfirmation: boolean };

/**
 * Neue Revision (#1570): aus einer festgeschriebenen Fassung, auch abgelaufen oder abgelehnt. Nach Annahme oder Abrechnung
 * nicht mehr, weil Auftrag und Folgebelege auf genau diese Fassung zeigen; das gilt auch, wenn die Annahme nach einem
 * Abschlag oder einer Auftragsbestätigung zurückgenommen wurde.
 */
export function quoteRevisionProblem(q: Pick<QuoteFacts, "status" | "invoiceId" | "decision" | "replacedBy">, followUps: QuoteFollowUps): string | null {
  if (q.status !== "final") return "Das Angebot ist noch ein Entwurf; ändere es direkt.";
  if (q.invoiceId || followUps.invoice) return "Zum Angebot gibt es schon eine Rechnung; eine neue Revision ist nicht mehr möglich.";
  if (followUps.orderConfirmation) return "Zum Angebot gibt es schon eine Auftragsbestätigung; eine neue Revision ist nicht mehr möglich.";
  if (q.decision === "angenommen") return "Das Angebot ist angenommen; eine neue Revision ist nicht mehr möglich.";
  return q.replacedBy ? `Das Angebot ist schon ersetzt durch ${q.replacedBy}; die neue Revision geht von dort aus.` : null;
}

const revisionSuffix = (revision: number | null) => (revision && revision > 1 ? ` Rev. ${revision}` : "");

/** Nummer einer Revision, wie sie gedruckt wird: die erste ohne Zusatz, danach „AN-2026-004 Rev. 2“ (#1570) */
export function quoteRevisionNumber(base: string, revision: number | null): string {
  return base + revisionSuffix(revision);
}

/** Nummer der ersten Fassung aus der Nummer einer Revision */
export function quoteBaseNumber(number: string, revision: number | null): string {
  return number.slice(0, number.length - revisionSuffix(revision).length);
}

/** Festgeschriebene, nicht stornierte Abschläge eines Angebots: Gibt es sie, rechnet nur noch die Schlussrechnung ab */
export function finalAbschlaege<T extends { variant: string | null; status: string; cancelled: boolean }>(billing: T[]): T[] {
  return billing.filter((b) => b.variant === "abschlag" && b.status === "final" && !b.cancelled);
}

// Voranmeldungen -----------------------------------------------------------------------------------------------

export type VatReturnStatus = "draft" | "sent";

/** Prüfen oder Senden: nur ein Entwurf */
export function vatReturnSendProblem(v: { status: VatReturnStatus }): string | null {
  return v.status === "draft" ? null : "Diese Anmeldung ist bereits gesendet.";
}

/** Berichtigen: nur eine gesendete Anmeldung */
export function vatReturnCorrectionProblem(latestSent: { status: VatReturnStatus } | null | undefined): string | null {
  return latestSent?.status === "sent" ? null : "Es gibt keine gesendete Anmeldung, die berichtigt werden könnte.";
}
