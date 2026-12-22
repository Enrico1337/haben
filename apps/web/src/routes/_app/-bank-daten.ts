import {
  AUFLADUNG,
  UEBERZAHLUNG,
  type DirectBooking,
  ueberzahlungLabel,
  type OffeneKorrektur,
  zahlungMitKorrektur,
  type ZahlungMitKorrektur,
} from "@haben/core";
import { aufladungWahl, type KategorieWahl } from "../../components/KategorieFelder.tsx";
import { grenzeText, zaehlerText } from "../../components/ListenFilter.tsx";
import { formatDate } from "../../lib/format.ts";
import { type ListenZeitraum, zeitraumGesetzt } from "../../lib/listen-zeitraum.ts";
import type { getBankOverview } from "../../server/functions/bank.ts";
import { today as todayInGermany } from "../../server/today.ts";
import type { AufzuhebendeZuordnung } from "../../components/ZuordnungAufheben.tsx";

export type Data = Awaited<ReturnType<typeof getBankOverview>>;

export type Detail = NonNullable<Data["detail"]>;

export type Allocation = Detail["allocations"][number];

export const KIND_LABEL = {
  invoice: "Rechnung",
  document: "Beleg",
  privat: "Privat",
  spende: "Spende",
  geldtransit: "Geldtransit",
  ustVorauszahlung: "Umsatzsteuer",
  sondervorauszahlung: "Sondervorauszahlung",
  gebuehren: "Bankgebühren",
  mahnerloes: "Mahngebühren und Zinsen",
  mahngebuehrGezahlt: "Mahngebühren an Lieferanten",
  verzugszinsGezahlt: "Verzugszinsen an Lieferanten",
  kursdifferenz: "Kursdifferenz",
  kapest: "Kapitalertragsteuer",
  lohn: "Lohn/Gehalt",
  lohnsteuer: "Lohnsteuer",
  sozialversicherung: "SV-Beiträge",
  steuer: "Steuer",
  zinsertrag: "Zinserträge",
  darlehen: "Darlehen",
  kategorie: "Direkt",
  aufladung: AUFLADUNG.text,
  ueberzahlung: UEBERZAHLUNG.kurz,
} as const;

/**
 * Hinweis zu „Direkt buchen“ (früher „Ohne Rechnung buchen“, #312): Unterlagen sind nicht nur Rechnungen, sondern auch
 * Steuerbescheide, Kreditverträge oder Abrechnungen; den Zahlungsnachweis bildet der Bankumsatz selbst.
 */
export const DIRECT_HINT = "Bankumsatz einer Buchungsart zuordnen, ohne einen separaten Beleg anzulegen.";

/** Wie die Zuordnung in der Liste und in der Rückfrage heißt */
export function zuordnungText(a: Allocation, gesellschaft: boolean): string {
  return [
    a.kind === "privat" && gesellschaft ? "Gesellschafter" : a.kind === "ueberzahlung" ? ueberzahlungLabel(a.overpaymentId) : KIND_LABEL[a.kind],
    a.invoiceNumber ? ` ${a.invoiceNumber}` : "",
    a.documentSupplier ? ` ${a.documentSupplier}${a.documentNumber ? ` (${a.documentNumber})` : ""}` : "",
    a.vatReturnLabel ? ` ${a.vatReturnLabel}` : "",
    a.steuerLabel ? `: ${a.steuerLabel}` : "",
    a.darlehenLabel ? `: ${a.darlehenLabel}` : "",
    a.ueberzahlungVom ? ` vom ${formatDate(a.ueberzahlungVom)}` : "",
    a.kategorieLabel ? `: ${a.kategorieLabel}` : "",
    a.gbrPartner ? ` · ${a.gbrPartner}` : "",
  ].join("");
}

/** Bei einer Aufteilung hebt der Server alle Teile auf, also nennt die Rückfrage auch alle */
export function zuAufhebendeZuordnung(
  a: Allocation,
  allocations: Allocation[],
  gesellschaft: boolean,
  tag: string,
  gemeldeteMonate: readonly string[],
): AufzuhebendeZuordnung {
  const teile = a.splitId ? allocations.filter((other) => other.splitId === a.splitId && !other.reversed) : [a];
  const heute = todayInGermany();
  const wirksam = teile.reduce((latest, teil) => (teil.date && teil.date > latest ? teil.date : latest), tag);
  const vorgemerkt = wirksam > heute;
  return {
    id: a.id,
    bezeichnung: a.splitId ? `Aufteilung in ${teile.length} Teile` : zuordnungText(a, gesellschaft),
    betrag: teile.reduce((summe, teil) => summe + teil.amount, 0),
    aufteilung: a.splitId !== null,
    mitBeleg: teile.some((teil) => teil.kind === "invoice" || teil.kind === "document"),
    // Maßgeblich ist der späteste Wirktag der Teile; für vorgemerkte Umsätze in der Zukunft gilt heute (#782).
    tag: vorgemerkt ? heute : wirksam,
    gemeldet: gemeldeteMonate.includes(wirksam.slice(0, 7)),
  };
}

/** „Direkt buchen“: Buchungsarten ohne Beleg, Kategorie mit Steuersatz, Steuerzahlung mit Steuerart, Bezugsjahr und Teil, Darlehen */
export type DirectChoice = DirectBooking | "kategorie" | "aufladung" | "steuer" | "darlehen" | "ueberzahlung";

/**
 * Nutzlast einer Direktbuchung auf eine Kategorie: Die Aufladung trägt dieselben Felder, aber nie einen Steuersatz
 * (#1356). Dialog und Buchung lesen beide `aufladungWahl`, damit Anzeige und Buchung nicht auseinanderlaufen.
 */
export function direktKategorie(kind: "kategorie" | "aufladung", transactionId: string, amount: number, kategorie: KategorieWahl) {
  return kind === "aufladung"
    ? { kind: "aufladung" as const, transactionId, amount, kategorie: aufladungWahl(kategorie) }
    : { kind: "kategorie" as const, transactionId, amount, kategorie };
}

export const KATEGORIE_OPTION = { value: "kategorie", label: "Einnahme oder Ausgabe (Kategorie, Steuersatz)" } as const;
export const STEUER_OPTION = { value: "steuer", label: "Steuerzahlung oder Erstattung (Finanzamt, Gemeinde)" } as const;

/**
 * Hinweis unter „Buchen als“ bei der Umsatzsteuer-Voranmeldung (#3029): Die Option gilt für Zahlung und Erstattung, aber ohne
 * Bezug auf eine abgegebene Voranmeldung; Umsatzsteuer aus Jahreserklärung oder Bescheid gehört unter „Steuerzahlung“.
 */
export const UST_VORANMELDUNG_HINT = `Eine abgegebene Voranmeldung ordnest du als offenen Posten zu. Umsatzsteuer aus Jahreserklärung oder Bescheid, auch eine Erstattung, buchst du als „${STEUER_OPTION.label}“.`;

export const DARLEHEN_OPTION = { value: "darlehen", label: "Darlehen: Auszahlung, Tilgung, Zinsen oder Gebühren" } as const;

/** Offener Posten in Auswahl und Treffer: Rechnung, Beleg oder Zahllast bzw. Erstattung einer Voranmeldung */
export function itemLabel(item: { type: "invoice" | "document" | "ustva"; number: string; partyName: string }): string {
  if (item.type === "invoice") return `Rechnung ${item.number}`;
  if (item.type === "ustva") return `Voranmeldung ${item.number}`;
  return `Beleg ${item.partyName} ${item.number}`;
}

/** Ziel einer Zuordnung aus „Typ:ID“ der Auswahl */
export function itemTarget(type: string | undefined, id: string, amount: number) {
  if (type === "invoice") return { kind: "invoice" as const, invoiceId: id, amount };
  if (type === "ustva") return { kind: "ustva" as const, vatReturnId: id, amount };
  return { kind: "document" as const, documentId: id, amount };
}

/** Posten, dem ein Umsatz gerade zugeordnet würde: bester Treffer oder gewählte Rechnung, Beleg, Voranmeldung */
export type Posten = Detail["suggestions"][number]["item"] | Detail["candidates"][number];

export type RestArt = "skonto" | "forderungsausfall" | "skontoErhalten";

/** Offene Korrektur einer Rechnung, wie der Abgleich sie mitliefert */
export type Korrektur = OffeneKorrektur;

/**
 * Offene Korrekturen zur Rechnung, die den Rest einer Zahlung ausgleichen, auch mit Skonto auf den geminderten Betrag:
 * Der Kunde hat „Rechnung minus Korrektur“ gezahlt (zahlungMitKorrektur)
 */
export function passendeKorrektur(target: Posten | undefined, tx: Detail["transaction"]): ZahlungMitKorrektur | undefined {
  return target ? zahlungMitKorrektur({ amount: tx.open, bookingDate: tx.bookingDate }, target) : undefined;
}

/** „Korrektur 2026-004“ bzw. „Korrekturen 2026-004, 2026-005“ */
export function korrekturText(korrekturen: readonly Korrektur[]): string {
  return `${korrekturen.length === 1 ? "Korrektur" : "Korrekturen"} ${korrekturen.map((k) => k.number).join(", ")}`;
}

/**
 * Was nach der Zuordnung an einen Posten übrig bliebe und wie es sich ausbuchen lässt; `konto.ueberzahlung` ist falsch, wenn das
 * Konto keine Überzahlung anbietet (privates Konto, `aufKontoAngeboten`)
 */
export function restAngebot(target: Posten | undefined, tx: Detail["transaction"], konto: { ueberzahlung: boolean }) {
  // Gleichen offene Korrekturen den Rest aus, ist er weder Gebühr noch Skonto noch Forderungsausfall (#1398): Die
  // Korrektur hat das Entgelt schon gemindert (§ 17 Abs. 1 UStG); eine Ausbuchung minderte Erlös und Umsatzsteuer doppelt.
  // Bleibt nach den Korrekturen genau ein Skonto, ist nur dieses Skonto (auf den geminderten Betrag) auszubuchen.
  const korrektur = passendeKorrektur(target, tx);
  // Nur bei Zahlungseingängen: der Dienstleister behält eine Gebühr ein. Zahlst du selbst weniger, ist das Skonto, keine Gebühr.
  const feeRest = target && !korrektur && target.type !== "ustva" && tx.amount > 0 && target.open > tx.open ? tx.open - target.open : 0;
  // Zahlung unter dem offenen Betrag: Rest ausbuchen (Skonto, Forderungsausfall) statt als Teilzahlung stehen lassen
  const rest = target && Math.sign(target.open) === Math.sign(tx.open) && Math.abs(target.open) > Math.abs(tx.open) ? target.open - tx.open : 0;
  // Mit offener Korrektur, die den Rest nicht ausgleicht, auch kein Rest als Skonto oder Forderungsausfall: Ausbuchen lässt sich
  // nur der Stand nach der Korrektur, den ganzen Rest weist der Server ab (#2136)
  const restKinds: RestArt[] =
    rest === 0 || korrektur || (target?.type === "invoice" && (target.openCorrections?.length ?? 0) > 0)
      ? []
      : target?.type === "invoice" && tx.amount > 0
        ? ["skonto", "forderungsausfall"]
        : target?.type === "document" && tx.amount < 0
          ? ["skontoErhalten"]
          : [];
  // Rechnung oder Beleg in Fremdwährung: Abweichung der Zahlung vom umgerechneten Betrag als Kursdifferenz (Zahlung − offen)
  const exchangeDifference =
    !korrektur && target?.currency && target.currency !== "EUR" && Math.sign(target.open) === Math.sign(tx.open) && target.open !== tx.open
      ? tx.open - target.open
      : 0;
  // Eingang über dem offenen Betrag einer Rechnung in Euro ohne offene Korrektur: der Rest als Überzahlung des Kunden (#2333).
  // Eine offene Korrektur, die den Rest nicht ausgleicht, verrechnest du zuerst an der Rechnung
  const ueberzahlung =
    konto.ueberzahlung &&
    target?.type === "invoice" &&
    (target.openCorrections?.length ?? 0) === 0 &&
    exchangeDifference === 0 &&
    tx.amount > 0 &&
    target.open > 0 &&
    tx.open > target.open
      ? tx.open - target.open
      : 0;
  return { feeRest, rest, restKinds, exchangeDifference, korrektur, ueberzahlung };
}

/** Die Konten, deren Umsätze die Seite zeigt: alle („Alle Konten“) oder das gewählte */
export function gezeigteKonten(data: Pick<Data, "allAccounts" | "accounts" | "accountId">) {
  return data.allAccounts ? data.accounts : data.accounts.filter((a) => a.id === data.accountId);
}

/** Offene Umsätze der Konten, wie am Filter „Offen“, und ob es überhaupt Umsätze gibt (ein leerer Auszug bringt keine) */
export function bankStand(konten: readonly Pick<Data["accounts"][number], "openCount" | "hasTransactions">[]) {
  return { offen: konten.reduce((summe, konto) => summe + konto.openCount, 0), hatUmsaetze: konten.some((konto) => konto.hasTransactions) };
}

export const UMSATZ_WOERTER = ["Umsatz", "Umsätze", "Umsätzen"] as const;

/**
 * Satz unter der Liste an ihrer Grenze. Sind Partner von Zahlung und Gebühr nachgeladen (#2248), zeigt die Liste mehr als
 * die ersten 500 Umsätze in weniger Zeilen: dann ohne „die ersten“ und mit dem Grund für die Zahl.
 */
export function umsatzGrenzeText(gezeigt: number, grenze: NonNullable<Data["grenze"]>): string {
  if (!grenze.partner) return grenzeText(gezeigt, grenze.treffer, UMSATZ_WOERTER);
  const zahl = (n: number) => n.toLocaleString("de-DE");
  const anzahl = grenze.treffer === null ? `${zahl(gezeigt)} Umsätze` : `${zahl(gezeigt)} von ${zahl(grenze.treffer)} Umsätzen`;
  return `Angezeigt sind ${anzahl}; Zahlung und Gebühr stehen in einer Zeile. Suche und Filter finden auch die übrigen.`;
}

/**
 * Zähler der Filterleiste (#1974): Zeilen der Liste von allen Umsätzen der gezeigten Konten. An der Grenze der Liste
 * (`grenze` aus `listenGrenze`) zählt er wie der Satz darunter Umsätze, ohne Zahlung und Gebühr zusammenzufassen: alle
 * Treffer oder, im Filter „Vorschlag“ ohne bekannte Zahl, die geladenen
 */
export function umsatzZaehler(
  data: Pick<Data, "allAccounts" | "accounts" | "accountId" | "grenze"> & { transactions: readonly unknown[] },
  zeilen: number,
): string {
  const konten = gezeigteKonten(data);
  if (data.grenze)
    return zaehlerText(
      data.grenze.treffer ?? data.transactions.length,
      konten.reduce((summe, konto) => summe + konto.transactionTotal, 0),
      UMSATZ_WOERTER,
    );
  return zaehlerText(
    zeilen,
    konten.reduce((summe, konto) => summe + konto.transactionCount, 0),
    UMSATZ_WOERTER,
  );
}

/** Weitere Filter der Adresse neben dem Zeitraum (#2589): nur Zugänge oder Abgänge, nur Duplikatsverdacht */
export type WeitereFilter = ListenZeitraum & { bewegung?: string | undefined; dublette?: boolean | undefined };

/** Weicht die Liste vom Start der Seite ab (Filter „Offen“, keine Suche, kein Zeitraum, keine Richtung, kein Duplikatsverdacht)? Dann bietet die leere Liste „Filter zurücksetzen“ */
export function filterGesetzt(filter: string | undefined, suche: string | undefined, weitere: WeitereFilter = {}): boolean {
  return (filter ?? "offen") !== "offen" || Boolean(suche) || zeitraumGesetzt(weitere) || weitere.bewegung !== undefined || weitere.dublette === true;
}

/** Zähler über der Umsatzliste (#1253); die Zahl ist die am Filter „Offen“ */
export function offenText(anzahl: number): string {
  return `${anzahl} ${anzahl === 1 ? "Umsatz" : "Umsätze"} noch offen`;
}

/** Nächster offener Umsatz nach dem gewählten, am Ende der Liste wieder von vorn; als privat gekennzeichnete zählen wie im Filter „Offen“ nicht */
export function nextOpenAfter(
  transactions: readonly Pick<Data["transactions"][number], "id" | "open" | "privat">[],
  id: string | undefined,
): string | undefined {
  const index = transactions.findIndex((t) => t.id === id);
  const after = [...transactions.slice(index + 1), ...transactions.slice(0, Math.max(index, 0))];
  return after.find((t) => t.open !== 0 && !t.privat && t.id !== id)?.id;
}

/**
 * Wohin „Nächsten offenen“ führt: zum nächsten offenen Umsatz der Liste. Steht keiner in der Liste (Filter, Suche, Zeitraum,
 * Richtung, Duplikatsverdacht), zu allen offenen ohne Filter, wo der erste gewählt wird; null, wenn die Liste schon alle offenen
 * zeigt, der Knopf also nichts täte.
 */
export function naechstenOffenenZiel(naechsteId: string | undefined, filter: string | undefined, suche: string | undefined, weitere: WeitereFilter = {}) {
  if (naechsteId) return { umsatz: naechsteId };
  if (!filterGesetzt(filter, suche, weitere)) return null;
  return { filter: "offen" as const, suche: undefined, von: undefined, bis: undefined, bewegung: undefined, dublette: undefined, umsatz: undefined };
}

/** Zähler solange etwas offen ist; „Alles zugeordnet.“ mit nächsten Schritten nur, wenn es Umsätze gibt (sonst gibt es nichts zuzuordnen) */
export function fortschrittArt(offen: number, hatUmsaetze: boolean): "offen" | "fertig" | "keine" {
  return offen > 0 ? "offen" : hatUmsaetze ? "fertig" : "keine";
}

/** Links nach „Alles zugeordnet.“; Kleinunternehmer geben in der Regel keine Voranmeldung ab */
export function naechsteSchritte(kleinunternehmer: boolean): ("belege" | "voranmeldung")[] {
  return kleinunternehmer ? ["belege"] : ["belege", "voranmeldung"];
}

/** Text der leeren Liste; im Filter „Offen“ steht „Alles zugeordnet.“ schon im Fortschritt */
export function leereListeText(filter: string, anzahl: number, offen: number, hatUmsaetze: boolean): string | null {
  if (anzahl > 0 || (filter === "offen" && fortschrittArt(offen, hatUmsaetze) === "fertig")) return null;
  return filter === "vorschlag" ? "Keine Umsätze mit Vorschlag." : "Keine Umsätze.";
}

/**
 * Gibt es für Anbieter und Marktplatz schon ein Konto? Dann fragt die Seite vor dem Anlegen nach, statt ein zweites
 * anzulegen (zwei Verkäuferkonten am selben Marktplatz sind erlaubt, aber die Marktplatzprüfung sieht beide als passend
 * an, der Import muss also selbst wählen).
 */
export function hatMarktplatzKonto(
  accounts: { provider: string | null; marketplace: string | null }[],
  provider: string,
  marketplace: string | null | undefined,
): boolean {
  return !!marketplace && accounts.some((a) => a.provider === provider && a.marketplace === marketplace);
}
