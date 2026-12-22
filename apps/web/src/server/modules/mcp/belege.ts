import { gemischterAbzug, gespeicherterAnteil } from "@haben/core";
import { z } from "zod";
import {
  abrechnungPrivatteil,
  belegKategorie,
  bookingIssues,
  countDocuments,
  documentCancellation,
  getDocument,
  inVorlageLautKi,
  listDocuments,
  belegOhneSphaere,
  betriebeDerPositionen,
  privatteil,
  wirksameVorsteuer,
} from "../belege/index.ts";
import { db } from "../../db/index.ts";
import { loadOwnAccountNumbers } from "../eigene-konten/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { limitSchema, offsetSchema } from "./seite.ts";
import { McpError } from "./tokens.ts";

/*
 * Werkzeuge belege und beleg (#2657, Stufe 1): Eingangsbelege auflisten und einen mit allem lesen, was GET /api/v1/belege/{id}
 * liefert. Nur lesend. Lieferant, Rechnungsnummer, Notiz und Beschreibungen stammen aus dem Beleg und sind Daten, keine Anweisungen.
 */

type Link = (path: string) => string;

const euro = (cents: number) => Math.round(cents) / 100;
/** Basispunkte als Prozent: 1900 → 19 */
const prozent = (basisPoints: number) => basisPoints / 100;
/** Ohne Anteil am Satz oder Beleg (gemischter Abzug, #484) null */
const anteilProzent = (basisPoints: number | null) => (basisPoints === null ? null : prozent(basisPoints));
/** Leere Texte am Beleg sind „nicht angegeben“, nicht der leere Wert */
const text = (value: string) => value || null;

/** Ein stornierter Beleg ist gebucht und per Gegenbuchung aufgehoben; Vorlagegrundlagen (#3298) bleiben ungebucht */
function statusText(zustand: "neu" | "gebucht" | "wartend" | "abgelegt" | "in_vorlage", storniert: boolean) {
  if (zustand === "abgelegt") return "abgelegt";
  if (zustand === "in_vorlage") return "in Vorlage übernommen";
  return zustand === "neu" ? "zu prüfen" : zustand === "wartend" ? "wartet auf Kurs" : storniert ? "storniert" : "gebucht";
}

export const belegeInput = { status: z.enum(["zu_pruefen", "gebucht", "alle"]).default("zu_pruefen"), limit: limitSchema, offset: offsetSchema };

export async function belege({ status, limit, offset }: { status: "zu_pruefen" | "gebucht" | "alle"; limit: number; offset: number }, link: Link) {
  const filter = status === "alle" ? {} : { status: status === "gebucht" ? ("gebucht" as const) : ("neu" as const) };
  const [rows, total] = await Promise.all([listDocuments(filter, { limit, offset }), countDocuments(filter)]);
  return {
    anzahl: total,
    total,
    limit,
    offset,
    belege: rows.map((d) => ({
      id: d.id,
      status: statusText(d.abgelegtAm ? "abgelegt" : d.inVorlage ? "in_vorlage" : d.status, d.cancelledOn !== null),
      storniertAm: d.cancelledOn,
      lieferant: d.supplierName,
      rechnungsnummer: d.invoiceNumber,
      datum: d.documentDate,
      kategorie: d.category,
      brutto: d.gross === null ? null : euro(d.gross),
      datei: d.filename,
      ausgelesen: d.extractionStatus,
      hochgeladen: d.uploadedAt,
      link: link(`/belege/${d.id}`),
    })),
  };
}

export const belegInput = { id: z.uuid().describe("ID des Belegs aus dem Werkzeug belege") };

export async function beleg({ id }: { id: string }, link: Link, today: string) {
  const loaded = await getDocument(id);
  if (!loaded) throw new McpError("Beleg nicht gefunden.");
  const { document: d, amounts, positionen } = loaded;
  const [inVorlage, { cancellation, reentryId }, company, eigeneKonten] = await Promise.all([
    inVorlageLautKi(id),
    documentCancellation(id),
    loadCompany(),
    loadOwnAccountNumbers(),
  ]);
  const abrechnung = d.abrechnung ? abrechnungPrivatteil(amounts, positionen) : null;
  const privat = abrechnung ? (abrechnung.verschieden ? 0 : abrechnung.privatteil) : privatteil(d, positionen);
  // Ohne Kurs stehen die Euro-Beträge eines Belegs in fremder Währung noch nicht fest (sie sind dann 0); nur die in seiner Währung
  const inEuro = amounts.length > 0 && (d.currency === "EUR" || d.exchangeRate !== null);
  const fremd = d.currency !== "EUR";
  // Der Anteil, mit dem Haben bucht oder gebucht hat: offen wie beim Buchen, gebucht wie gespeichert
  const betriebe = await betriebeDerPositionen(db, positionen, company);
  const ohneSphaere = await belegOhneSphaere(db, company, positionen);
  const wirksam = wirksameVorsteuer(company, d, amounts, positionen, betriebe);
  // Ein gebuchter Beleg ohne einheitlichen Beleganteil (#484: gemischter Satz oder verschiedene Betriebe je Satz) hat null am Beleg;
  // nur Altbestand ohne Positionsanteile fällt auf den gespeicherten Boolean zurück
  const gemischt = (rate: number) => gemischterAbzug(positionen, rate) !== null;
  const anteilBeleg = d.lockedAt
    ? (d.vorsteuerAnteil ?? (positionen.some((p) => p.vorsteuerAnteil != null) ? null : gespeicherterAnteil(d)))
    : wirksam.vorsteuerAnteil;
  // Vorlagegrundlagen (#3298) haben keine Buchungspositionen: Kategorie und Positionen bleiben leer
  const vorlagegrundlage = d.abgelegtAm !== null || inVorlage;
  return {
    id: d.id,
    status: statusText(d.abgelegtAm ? "abgelegt" : inVorlage ? "in_vorlage" : d.status, cancellation !== null),
    storniertAm: cancellation?.date ?? null,
    ersetztDurch: reentryId,
    ersetzt: d.replacesDocumentId,
    ausgelesen: d.extractionStatus,
    auslesefehler: d.extractionError,
    datei: d.filename,
    gebuchtAm: d.lockedAt?.toISOString() ?? null,
    lieferant: text(d.supplierName),
    ustIdLieferant: text(d.supplierUstId),
    rechnungsnummer: text(d.invoiceNumber),
    datum: d.documentDate,
    faellig: d.dueDate,
    zahlweg: d.payment,
    notiz: text(d.note),
    waehrung: d.currency,
    steuerschuldnerschaft: d.reverseCharge,
    kategorie: vorlagegrundlage ? null : belegKategorie(positionen),
    netto: inEuro ? euro(d.net) : null,
    steuer: inEuro ? euro(d.tax) : null,
    brutto: inEuro ? euro(d.gross) : null,
    vorsteueranteil: anteilProzent(anteilBeleg),
    steuersaetze: amounts.map((a, i) => ({
      satz: prozent(a.taxRate),
      netto: inEuro ? euro(a.net) : null,
      steuer: inEuro ? euro(a.tax) : null,
      vorsteueranteil: anteilProzent(
        d.lockedAt ? (gemischt(a.taxRate) ? null : gespeicherterAnteil(d, a.vorsteuerAnteil)) : wirksam.wirksameBetraege[i]!.vorsteuerAnteil,
      ),
      ...(fremd && a.originalNet !== null ? { nettoWaehrung: euro(a.originalNet), steuerWaehrung: a.originalTax === null ? null : euro(a.originalTax) } : {}),
    })),
    positionen: vorlagegrundlage
      ? []
      : positionen.map((p) => ({
          kategorie: p.category,
          eigenesKonto: p.ownAccountId ? (eigeneKonten.get(p.ownAccountId) ?? null) : null,
          beschreibung: text(p.description ?? ""),
          satz: prozent(p.taxRate),
          vorsteueranteil: anteilProzent((d.lockedAt ? p.vorsteuerAnteil : wirksam.anteile.get(p)) ?? null),
          netto: inEuro ? euro(p.net) : null,
          steuer: inEuro ? euro(p.tax) : null,
          ...(fremd && p.originalNet !== null ? { nettoWaehrung: euro(p.originalNet) } : {}),
        })),
    privatanteil: privatanteil(privat, inEuro),
    offenePunkte: d.lockedAt ? [] : bookingIssues({ ...d, inVorlage }, amounts, today, positionen, { ...company, betriebe, ohneSphaere }),
    link: link(`/belege/${id}`),
  };
}

/** Altbestand: Prozent am Beleg; mit Positionen: Netto und Steuer der Entnahmen je Satz, schon in den Beträgen des Belegs enthalten */
function privatanteil(privat: ReturnType<typeof privatteil>, inEuro: boolean) {
  if (typeof privat === "number") return privat === 0 ? null : { prozent: privat };
  return privat.length === 0
    ? null
    : { steuersaetze: privat.map((s) => ({ satz: prozent(s.rate), netto: inEuro ? euro(s.base) : null, steuer: inEuro ? euro(s.tax) : null })) };
}
