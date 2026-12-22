import {
  aufKontoAngeboten,
  directBookingLabel,
  direktMitKostenstelle,
  eindeutigeGegenbuchung,
  ganzOffen,
  kategorieAnzeige,
  mitGebuehrPartnern,
  type AccountPurpose,
  type DirectSuggestion,
  type Suggestion,
  sphaerenAktiv,
  suggestDirectBooking,
  suggestLohnsteuer,
  suggestMatches,
  zahlungsReferenz,
} from "@haben/core";
import { paypalKundenzahlungsart } from "@haben/import";
import { db } from "../../db/index.ts";
import { listCostCenters } from "../kostenstellen/index.ts";
import { lstaZahlbetraege } from "../lohn/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { ownAccounts } from "./accounts.ts";
import { reassignmentSourcesForTransactions } from "./allocation-reassignment.ts";
import type { AllocationInput, SplitInput } from "./allocation.ts";
import { learnedDirectSuggestions } from "./learned-suggestions.ts";
import { openItems } from "./offene-posten.ts";
import { gebuehrPartnerLaden, listTransactions, UMSATZ_LISTENLIMIT, type UmsatzSuche } from "./transaction-list.ts";
import { offeneUebertragsKandidaten } from "./uebertrag-kandidaten.ts";
import { nachStatusSortieren, type UmsatzSortierung } from "./umsatzliste.ts";

type Umsatz = Awaited<ReturnType<typeof listTransactions>>[number];

type Konto = { id: string; purpose: AccountPurpose; provider?: string | null; defaultKost1Id?: string | null };

/** Buchungsarten, die sich ohne weitere Angaben bestätigen lassen; Geldtransit braucht die Gegenbuchung, Aufladung eine Kategorie, Steuerzahlungen den Zeitraum der Anmeldung */
const EINFACHE_ARTEN = ["privat", "spende", "gebuehren", "mahnerloes", "mahngebuehrGezahlt", "verzugszinsGezahlt", "zinsertrag"] as const;

// Der Importvertrag speichert „Zahlung“, Exporte nennen auch Verkauf/Bestellung oder ihren Zahlungstyp.
// Unbekannte Typen bleiben in der Detailansicht, auch wenn der Betrag zu einem offenen Posten passt.
const DIENSTLEISTER_KUNDENZAHLUNG = /^(charge|sale|verkauf|order|bestellung)$|(?:zahlung|payment)$/iu;
const DIENSTLEISTER_KEINE_KUNDENZAHLUNG =
  /gebühr|fee|erstattung|rückzahlung|rückbelastung|rückbuchung|refund|reversal|chargeback|korrektur|adjustment|auszahlung|abbuchung|payout|bankgutschrift|einzahlung|topup|massenzahlung|rabatt|cashback|bonus/iu;

// Etsy-Zeilen der Art „Zahlung“/„Payment“ sind keine Verkäufe (Karteneinzug, Ausgleich oder unbekannte Art; #1313).
const ETSY_GUTHABENBEWEGUNG = /^(zahlung|payment)(?: · |$)/iu;
const ETSY_ALTE_GUTHABENBEWEGUNG = /^(zahlung|payment) · (kartenzahlung|gebühr für rückerstattung)\b/iu;

/** Was „Bestätigen“ bucht (#1440): genau der Vorschlag, den die Liste zeigt; null, wenn er sich nicht ohne Rückfrage buchen lässt */
export type Bestaetigung =
  | { input: AllocationInput; text: string }
  | { split: SplitInput; text: string }
  /** Geldtransit zwischen zwei eigenen Konten: beide Umsätze, die Gegenbuchung ist eindeutig (#2856) */
  | { transfer: { transactionId: string; counterpartId: string }; text: string };

type Kost1 = { id: string; code: string; name: string };

/** Offene KOST1 mit Sphäre und die Vorgabe des Kontos; ohne eingeschaltete Sphären fehlt die Angabe */
export type SphaerenVorgabe = { stellen: ReadonlyMap<string, Kost1>; standardKost1Id: string | null };

/** Die früher immer gewählte KOST1, ohne frühere die Vorgabe des Kontos; null, wenn sie wechselte oder keine Sphäre hat */
function kost1MitSphaere({ kost1Ids = [] }: DirectSuggestion, { stellen, standardKost1Id }: SphaerenVorgabe): Kost1 | null {
  if (kost1Ids.length > 1) return null;
  return stellen.get(kost1Ids[0] ?? standardKost1Id ?? "") ?? null;
}

export function bestaetigungFuer(
  row: Pick<Umsatz, "id" | "open" | "amount" | "type" | "bankReference" | "purpose">,
  match: Suggestion | undefined,
  direkt: DirectSuggestion | null,
  gelernt: DirectSuggestion | undefined,
  rechtsform: Parameters<typeof directBookingLabel>[1],
  kontenrahmen: Parameters<typeof kategorieAnzeige>[1],
  konto: Pick<Konto, "purpose" | "provider">,
  sphaeren?: SphaerenVorgabe,
): Bestaetigung | null {
  if (rechtsform === "gbr" && konto.purpose === "privat") return null;
  const transactionId = row.id;
  const amount = row.open;
  if (match) {
    // Nur der volle Betrag ohne Skonto oder Kursdifferenz; alles andere entscheidet der Mensch in der Detailansicht.
    // Zahlungseingänge beim Zahlungsdienstleister nur bei voller Übereinstimmung. Eine separate Gebühr bleibt offen.
    if (match.amount !== amount || match.skonto || match.exchangeDifference) return null;
    if (konto.purpose === "zahlungsdienstleister" && amount > 0) {
      const art = row.type ?? "";
      // Neben dem exakten Betrag muss noch ein Merkmal des Vorschlags passen, etwa die Bestellnummer.
      // Gebühren, Geldtransit und Rückbuchungen bleiben auch bei passender Referenz in der Detailansicht.
      if (
        match.item.open !== amount ||
        !ganzOffen(row) ||
        match.reasons.length < 2 ||
        !(paypalKundenzahlungsart(art) ?? DIENSTLEISTER_KUNDENZAHLUNG.test(art)) ||
        DIENSTLEISTER_KEINE_KUNDENZAHLUNG.test(art) ||
        (konto.provider === "etsy" ? ETSY_GUTHABENBEWEGUNG : ETSY_ALTE_GUTHABENBEWEGUNG).test(row.purpose) ||
        zahlungsReferenz(row.bankReference)
      )
        return null;
    }
    // „Rechnung minus Korrektur“ (#1398): wie „Mit Korrektur … aufteilen“, die Rechnung voll und jede Korrektur negativ
    if (match.item.type === "invoice" && match.corrections) {
      const parts = [match.item, ...match.corrections].map((p) => ({ kind: "invoice" as const, invoiceId: p.id, amount: p.open }));
      const nummern = match.corrections.map((k) => k.number).join(", ");
      return {
        split: { transactionId, parts },
        text: `Rechnung ${match.item.number} mit ${match.corrections.length === 1 ? "Korrektur" : "Korrekturen"} ${nummern}`,
      };
    }
    if (match.item.type === "invoice")
      return { input: { kind: "invoice", transactionId, invoiceId: match.item.id, amount }, text: `Rechnung ${match.item.number}` };
    if (match.item.type === "document")
      return { input: { kind: "document", transactionId, documentId: match.item.id, amount }, text: `Beleg ${match.item.number}` };
    return null;
  }
  // Wie in der Detailansicht: eine Regel der Kontozwecke gilt vor dem Gelernten (transaction-detail.ts); ist sie nicht bestätigbar, bleibt es beim Einzelbuchen
  const art = direkt ?? gelernt;
  if (!art || art.requiresCounterpart) return null;
  // Mit Sphären (#3325) nur mit eindeutiger KOST1, und die Zeile nennt sie: bestätigt wird genau das, was dasteht
  const kost1 = sphaeren && direktMitKostenstelle(art.kind) ? kost1MitSphaere(art, sphaeren) : undefined;
  if (kost1 === null) return null;
  const kost1Id = kost1 && { kost1Id: kost1.id };
  const zusatz = kost1 ? ` · KOST1 ${kost1.code} ${kost1.name}` : "";
  if (art.kind === "kategorie") {
    // Das gelernte eigene Aufwandskonto (#270) ging sonst unterwegs verloren: Die Buchung braucht die ID, nicht die Angabe
    if (!art.kategorie) return null;
    const { kategorie, steuersatz, ownAccount } = art.kategorie;
    return {
      input: { kind: "kategorie", transactionId, amount, kategorie: { kategorie, steuersatz, ownAccountId: ownAccount?.id }, ...kost1Id },
      // Mit dem eigenen Aufwandskonto (#270) zeigt die Zeile dessen Nummer und Namen, nicht die Kategorie:
      // bestätigt wird genau das, was dasteht
      text: kategorieAnzeige(art.kategorie, kontenrahmen) + zusatz,
    };
  }
  const kind = EINFACHE_ARTEN.find((k) => k === art.kind);
  if (!kind || (kind === "privat" && rechtsform === "gbr")) return null;
  return { input: { kind, transactionId, amount, ...kost1Id }, text: directBookingLabel(kind, rechtsform) + zusatz };
}

/** Hinweis je Umsatz; Vorschläge für direkte Buchungen hängen am Konto des Umsatzes, auch in „Alle Konten“ */
export async function mitHinweisen(
  umsatze: Umsatz[],
  items: Awaited<ReturnType<typeof openItems>>,
  own: Awaited<ReturnType<typeof ownAccounts>>,
  konten: readonly Konto[],
) {
  const lohnsteuer = await lstaZahlbetraege();
  const learned = await learnedDirectSuggestions(umsatze.filter((row) => !row.duplicatePending && row.open !== 0 && row.open === row.amount));
  const company = await loadCompany();
  const { rechtsform, kontenrahmen } = company;
  const mitSphaere = sphaerenAktiv(company) ? new Map((await listCostCenters()).filter((k) => k.sphaere && !k.archivedAt).map((k) => [k.id, k])) : null;
  const zahlungsdienstleister = new Set(konten.filter((konto) => konto.purpose === "zahlungsdienstleister").map((konto) => konto.id));
  const uebertraege = new Set<string>();
  const mitVorschlaegen = umsatze.map((row) => {
    if (row.duplicateConfirmed) return { ...row, suggestion: null, bestaetigung: null, hint: "bestaetigteDublette" as const };
    if (row.duplicatePending) return { ...row, suggestion: null, bestaetigung: null, hint: "dublette" as const };
    if (row.neutralized) return { ...row, suggestion: null, bestaetigung: null, hint: "verrechnet" as const };
    // Gekennzeichnete Umsätze auf privaten Konten sind erledigt, ohne gebucht zu sein (#1088): nicht „Offen"
    if (row.privat) return { ...row, suggestion: null, bestaetigung: null, hint: "privat" as const };
    if (row.open === 0) return { ...row, suggestion: null, bestaetigung: null, hint: "zugeordnet" as const };
    const current = own.find((account) => account.id === row.bankAccountId);
    const konto = konten.find((k) => k.id === row.bankAccountId);
    const purpose = konto?.purpose ?? "geschaeft";
    // Wie die Detailansicht mit dem Konto des Umsatzes: Es zählt für Rechnungen auf diese IBAN (#1887)
    const [match] = suggestMatches({ ...row, amount: row.open, kontoIban: current?.iban ?? null }, items, 1);
    // PayPal auf dem Bankkonto braucht die Gegenbuchung, die erst die Detailansicht sucht.
    let direct = !match && row.open === row.amount && current ? suggestDirectBooking(row, current, own) : null;
    // Wie die Detailansicht: Lastschrift des Finanzamts über den Betrag einer Lohnsteuer-Anmeldung, vor dem Gelernten
    if (!match && !direct && row.open === row.amount) direct = suggestLohnsteuer(row, lohnsteuer);
    // Gelernte Buchungsarten müssen auf diesem Konto zulässig sein (#873).
    const previous = learned.get(row.id);
    const hasSuggestion = !!match || (direct !== null && !direct.requiresCounterpart) || (previous !== undefined && aufKontoAngeboten(previous.kind, purpose));
    const gelerntErlaubt = previous !== undefined && aufKontoAngeboten(previous.kind, purpose) ? previous : undefined;
    // Geldtransit zwischen zwei Bankkonten: bestätigbar, wenn die Gegenbuchung eindeutig ist (uebertraegeErgaenzen)
    if (direct?.kind === "geldtransit" && !direct.requiresCounterpart && !konto?.provider && aufKontoAngeboten("geldtransit", purpose)) uebertraege.add(row.id);
    const sphaeren = mitSphaere ? { stellen: mitSphaere, standardKost1Id: konto?.defaultKost1Id ?? null } : undefined;
    const bestaetigung = hasSuggestion
      ? bestaetigungFuer(row, match, direct, gelerntErlaubt, rechtsform, kontenrahmen, { purpose, provider: konto?.provider }, sphaeren)
      : null;
    return {
      ...row,
      bestaetigung,
      suggestion: match ? { type: match.item.type, number: match.item.number, partyName: match.item.partyName } : null,
      hint: hasSuggestion
        ? ("vorschlag" as const)
        : row.open !== row.amount
          ? ("teilweise" as const)
          : row.amount < 0
            ? ("belegFehlt" as const)
            : ("offen" as const),
    };
  });
  await uebertraegeErgaenzen(mitVorschlaegen, uebertraege, own);
  const kandidaten = mitVorschlaegen.filter((row) => {
    const vorschlag = row.bestaetigung;
    if (!vorschlag || !("input" in vorschlag) || row.open <= 0 || !zahlungsdienstleister.has(row.bankAccountId)) return false;
    return vorschlag.input.kind === "invoice" || vorschlag.input.kind === "document";
  });
  if (kandidaten.length === 0) return mitVorschlaegen;

  // Die Wiederzuordnung verlangt bei mehreren Aufhebungen oder einem zu kleinen Rest eine Wahl in der Detailansicht.
  const reste = new Map<string, number>();
  const quellen = await reassignmentSourcesForTransactions(
    db,
    kandidaten.map((row) => row.id),
  );
  for (const quelle of quellen) {
    if (quelle.remaining > 0) reste.set(quelle.transactionId, reste.has(quelle.transactionId) ? 0 : quelle.remaining);
  }
  for (const row of kandidaten) {
    const rest = reste.get(row.id);
    if (rest !== undefined && rest < row.open) row.bestaetigung = null;
  }
  return mitVorschlaegen;
}

/**
 * Geldtransit mit eindeutiger Gegenbuchung ist ein Vorschlag, den die Liste bestätigen lässt (#2856): beide Seiten, wie
 * „Beide Seiten als Geldtransit buchen“ der Detailansicht. Auszahlungen von Zahlungsdienstleistern und Privatkonten
 * bleiben dort, ebenso jeder Umsatz mit keiner oder mehreren passenden Gegenbuchungen.
 */
async function uebertraegeErgaenzen(
  zeilen: { id: string; amount: number; bookingDate: string; hint: string; bestaetigung: Bestaetigung | null; suggestion: unknown }[],
  ids: ReadonlySet<string>,
  own: Awaited<ReturnType<typeof ownAccounts>>,
) {
  const anwaerter = zeilen.filter((zeile) => ids.has(zeile.id));
  if (anwaerter.length === 0) return;
  const tage = anwaerter.map((zeile) => zeile.bookingDate).sort();
  const vorrat = await offeneUebertragsKandidaten(
    [...new Set(anwaerter.map((z) => z.amount))].flatMap((betrag) => [betrag, -betrag]),
    tage[0]!,
    tage.at(-1)!,
  );
  const konto = (id: string) => own.find((a) => a.id === id);
  for (const zeile of anwaerter) {
    const selbst = vorrat.find((kandidat) => kandidat.id === zeile.id);
    const gegen = selbst && eindeutigeGegenbuchung(selbst, (id) => konto(id)?.iban, vorrat);
    const gegenkonto = gegen && konto(gegen.bankAccountId);
    // Nur zwischen Bankkonten: ein Zahlungsdienstleister oder Privatkonto auf der Gegenseite bleibt in der Detailansicht
    if (!gegen || !gegenkonto || gegenkonto.provider || !aufKontoAngeboten("geldtransit", gegenkonto.purpose)) continue;
    zeile.bestaetigung = { transfer: { transactionId: zeile.id, counterpartId: gegen.id }, text: `Geldtransit mit ${gegenkonto.name}` };
    zeile.hint = "vorschlag";
  }
}

type UmsatzAuswahlFilter = Parameters<typeof listTransactions>[1] | "vorschlag";

/**
 * Umsätze eines Kontos oder, in „Alle Konten“, mehrerer, mit Hinweis und Filter wie in der Liste der Bankseite. An der
 * Grenze kommen hinten die Partner von Zahlung und Gebühr hinzu, die dahinter liegen (#2248); die Liste hat dann mehr
 * als 500 Umsätze.
 */
export async function umsatzauswahl(konten: readonly Konto[], filter: UmsatzAuswahlFilter, search: UmsatzSuche, sortierung: UmsatzSortierung) {
  const ids = konten.map((konto) => konto.id);
  const dienstleister = konten.filter((konto) => konto.purpose === "zahlungsdienstleister").map((konto) => konto.id);
  const proposalsOnly = filter === "vorschlag";
  const sqlFilter = proposalsOnly ? "offen" : filter;
  let rows = await listTransactions(ids, sqlFilter, search, sortierung, proposalsOnly ? 0 : undefined);
  if (!proposalsOnly) rows = mitGebuehrPartnern(rows, await gebuehrPartnerLaden(dienstleister, sqlFilter, search, sortierung, rows), new Set(dienstleister));
  const [items, own] = rows.some((row) => row.open !== 0) ? await Promise.all([openItems(), ownAccounts()]) : [[], []];
  const withHints = await mitHinweisen(rows, items, own, konten);
  if (!proposalsOnly) return sortierung.feld === "status" ? nachStatusSortieren(withHints, sortierung.richtung) : withHints;

  // Der Hinweis wird erst aus den offenen Posten und den Buchungen berechnet. Die Grenze gilt daher für Treffer.
  const matches = withHints.filter((row) => row.hint === "vorschlag");
  for (let offset = UMSATZ_LISTENLIMIT; rows.length === UMSATZ_LISTENLIMIT && matches.length < UMSATZ_LISTENLIMIT; offset += UMSATZ_LISTENLIMIT) {
    rows = await listTransactions(ids, sqlFilter, search, sortierung, offset);
    const annotated = await mitHinweisen(rows, items, own, konten);
    matches.push(...annotated.filter((row) => row.hint === "vorschlag"));
  }
  // Der Partner eines Treffers zählt nur mit eigenem Vorschlag, wie jeder Umsatz dieses Filters
  const treffer = matches.slice(0, UMSATZ_LISTENLIMIT);
  const partner = await gebuehrPartnerLaden(dienstleister, sqlFilter, search, sortierung, treffer);
  if (partner.length === 0) return treffer;
  const mitVorschlag = (await mitHinweisen(partner, items, own, konten)).filter((row) => row.hint === "vorschlag");
  return mitGebuehrPartnern(treffer, mitVorschlag, new Set(dienstleister));
}
