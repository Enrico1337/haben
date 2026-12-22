import { type DocumentListStatus, formatEuro, germanDay, inCentRange, kategorieMitKonto, parseEuroSearchRange, type Kontenrahmen } from "@haben/core";
import { z } from "zod";
import { formatDayMonth } from "./format.ts";
import { imZeitraum, type ListenZeitraum, zeitraumFelder } from "./listen-zeitraum.ts";
import { suchform, suchformNadel } from "./volltext.ts";

/*
 * Filter, Suche und Sortierung der Belegliste. Der Server wendet sie an und schickt höchstens die Grenze an Zeilen (#2118);
 * die Seite sucht mit denselben Funktionen im Browser, solange alle Treffer geladen sind.
 */

/**
 * Filter der Belegliste in der Adresse. Ohne Angabe wählt die Seite „Zu prüfen“, solange Belege warten, sonst „Alle“
 * (#2872); „Alle“ steht deshalb ausdrücklich als `alle` in der Adresse. „Gebucht“ zählt auch stornierte Belege, die im Code „gebucht“
 * bleiben. „Kein Beleg“ sind die ungebuchten, die laut KI gar kein Beleg sind (#2353); sie zählen auch zu „Zu prüfen“.
 * „In Vorlage“ und „Abgelegt“ sind die Vorlagegrundlagen (#3298): abgeleitet bzw. gespeichert, beide ungebucht.
 * „Offen im Zeitraum“ ist der Filter aus dem BWA-Hinweis (#3400): ungebucht, Datum im Zeitraum oder ohne Datum.
 */
export type BelegFilter = "alle" | "pruefen" | "kein-beleg" | "gebucht" | "in-vorlage" | "abgelegt" | "unvollstaendig";
export const BELEG_FILTER = ["alle", "pruefen", "kein-beleg", "gebucht", "in-vorlage", "abgelegt", "unvollstaendig"] as const satisfies readonly BelegFilter[];

/** Spaltenköpfe, nach denen die Liste sortiert (#1112) */
export const BELEG_SPALTEN = ["datum", "lieferant", "kategorie", "brutto", "status"] as const;
export type BelegSpalte = (typeof BELEG_SPALTEN)[number];
export const RICHTUNGEN = ["auf", "ab"] as const;

/** So lang darf die Suche sein, wie das Suchfeld sie annimmt */
export const BELEG_SUCHE_HOECHSTENS = 200;

/** Was die Adresse der Belegliste wählt, für die Server-Funktion; eine längere Suche (etwa von Hand in der Adresse) wird gekürzt, statt die Seite scheitern zu lassen */
export const beleglisteSchema = z.object({
  status: z.enum(BELEG_FILTER).optional(),
  suche: z
    .string()
    .transform((suche) => suche.slice(0, BELEG_SUCHE_HOECHSTENS))
    .optional(),
  sort: z.enum(BELEG_SPALTEN).optional(),
  dir: z.enum(RICHTUNGEN).optional(),
  /** Zeitraum nach Belegdatum (#2330), beide Tage eingeschlossen */
  ...zeitraumFelder,
});
export type BelegAuswahl = z.output<typeof beleglisteSchema>;

export type ExtractionStatus = "keine" | "wartet" | "laeuft" | "fertig" | "fehler";
/**
 * Zahlungsstand eines gebuchten, nicht stornierten Belegs über das Geschäftskonto in der Belegliste (#2187), wie die
 * Rechnungsliste: `bezahlt` aus Sicht des Belegs (die Abbuchung −119,00 bezahlt 119,00), `am` letzte Zahlung, Ausbuchung
 * oder Verrechnung. Bar und privat Bezahltes hat keinen Stand, es ist mit dem Buchen bezahlt.
 */
export interface BelegZahlung {
  stand: DocumentListStatus;
  bezahlt: number;
  brutto: number;
  am: string | null;
  faellig: string | null;
}

const ZAHLUNG_TEXT = { bezahlt: "Bezahlt", teilbezahlt: "Teilbezahlt", offen: "Offen" } as const satisfies Record<DocumentListStatus, string>;

/** Auskunft unter dem Zahlungsstand, wie bei der Rechnung (invoiceStatusDetail) */
export function belegZahlungAuskunft(z: BelegZahlung): string | null {
  if (z.stand === "bezahlt") return z.am ? `am ${formatDayMonth(z.am)}` : null;
  if (z.stand === "teilbezahlt") return `${formatEuro(z.bezahlt)} von ${formatEuro(z.brutto)}`;
  return z.faellig ? `fällig ${formatDayMonth(z.faellig)}` : null;
}

/** Monat eines Kurses (JJJJ-MM) als MM/JJ, etwa 03/26 */
export const kursMonatKurz = (monat: string) => `${monat.slice(5, 7)}/${monat.slice(2, 4)}`;

/** Hinweis am Status „Wartend“: worauf der Beleg wartet */
export function wartendHinweis(kursMonat: string | null): string {
  return `Wird gebucht, sobald der Fremdwährungsumrechnungskurs${kursMonat ? ` für ${kursMonatKurz(kursMonat)}` : ""} bekannt ist.`;
}

/** Wirksamer Zustand eines Belegs (#3298): `abgelegt` gespeichert, `in_vorlage` abgeleitet; `abgelegt` geht vor */
export type BelegZustand = "neu" | "wartend" | "gebucht" | "abgelegt" | "in_vorlage";

/** Der eine wirksame Zustand aus Status, Ablage und der abgeleiteten Übernahme in eine Vorlage; `abgelegt` geht vor (#3298) */
export function belegZustand(doc: { status: "neu" | "gebucht" | "wartend"; abgelegtAm?: string | Date | null; inVorlage?: boolean | null }): BelegZustand {
  if (doc.status !== "neu") return doc.status;
  if (doc.abgelegtAm) return "abgelegt";
  if (doc.inVorlage) return "in_vorlage";
  return "neu";
}

/** Vorlagegrundlage: in eine Vorlage übernommen oder als kein Buchungsbeleg abgelegt (#3298); nie buchbar */
export const istVorlagegrundlage = (zustand: BelegZustand) => zustand === "abgelegt" || zustand === "in_vorlage";

/**
 * Text der Betragsspalte in Belegliste und Listenfenster (#3398): „Abschlag“ nur an einer Vorlagegrundlage mit
 * angekündigtem Abschlag; ein Vertrag zeigt „Vertrag“. Abgelegt bleibt „–“, sonst der Bruttobetrag (#3482).
 */
export function betragText(doc: {
  gross: number;
  status: "neu" | "gebucht" | "wartend";
  abgelegtAm?: string | Date | null;
  inVorlage?: boolean | null;
  angekuendigterAbschlag?: boolean | null;
}): string {
  const zustand = belegZustand(doc);
  if (zustand === "in_vorlage") return doc.angekuendigterAbschlag ? "Abschlag" : "Vertrag";
  if (zustand === "abgelegt") return "–";
  return doc.gross ? formatEuro(doc.gross) : "–";
}

/** Hinweis am Beleg: Vorlagegrundlagen werden über den Dauerbeleg gebucht, nie selbst (#3298) */
export const VORLAGE_HINWEIS = "Vorlagegrundlage — wird über den Dauerbeleg gebucht.";

/** Meldung der Buchungsreife für eine Vorlagegrundlage (#3298, Entscheidung 4) */
export const VORLAGE_BUCHEN_TEXT = "Dieser Beleg ist eine Vorlagegrundlage und wird nicht gebucht.";

/** Meldung am gesperrten Menüpunkt und im Server: eine Vorlagegrundlage wird nicht neu ausgelesen (#3386) */
export const VORLAGE_NEU_AUSLESEN_TEXT = "Eine Vorlagegrundlage wird nicht neu ausgelesen.";

/** Fester Wert in `documents.abgelegt_grund`; ein Freitext des Nutzers wird mit „: “ angehängt (#3298) */
export const ABLEGEN_GRUND = "kein_buchungsbeleg";

/** `documents.abgelegt_grund`: als Gutschrift in eine Ausgangsrechnung übernommen (#2584) */
export const GUTSCHRIFT_GRUND = "gutschrift";

/** `documents.abgelegt_grund`: dieselbe Datei ist als eigene Ausgangsrechnung übernommen (#3543) */
export const AUSGANGSRECHNUNG_GRUND = "ausgangsrechnung";

/** Der Beleg ist abgelegt, weil seine Datei als Ausgangsrechnung übernommen ist: Gebucht ist die Rechnung, nicht der Beleg */
export function alsRechnungUebernommen(grund: string | null): boolean {
  return grund === GUTSCHRIFT_GRUND || grund === AUSGANGSRECHNUNG_GRUND;
}

/**
 * „Ablegen rückgängig“: Ist dieselbe Datei als Ausgangsrechnung gebucht, erst nach deren Storno; sonst wäre sie doppelt
 * buchbar (#3543). Es zählt die Rechnung, nicht der Grund: Auch ein vorher von Hand abgelegter Beleg bleibt dann abgelegt.
 */
export function ablegenRuecknehmbar(rechnung: { rechnungId: string | null; rechnungStorniert: boolean }): boolean {
  return rechnung.rechnungId === null || rechnung.rechnungStorniert;
}

/** Auskunft unter dem Status „Abgelegt“, kurz genug für die Spalte der Belegliste */
export function abgelegtAls(grund: string | null): string {
  if (grund === GUTSCHRIFT_GRUND) return "als Gutschrift";
  if (grund === AUSGANGSRECHNUNG_GRUND) return "als Ausgangsrechnung";
  return "kein Buchungsbeleg";
}

/**
 * „Als Vorlage anlegen“ (#3298): nur ein offenes Original mit dem Hinweis „angekündigter Abschlag“ oder „Laut KI kein
 * Beleg“ (etwa ein Vertrag), das an keiner Vorlage hängt — wer abgelegt oder in eine Vorlage übernommen ist, ist kein
 * offenes Original mehr.
 */
export function alsVorlageAnlegenMoeglich(
  doc: { status: "neu" | "gebucht" | "wartend"; recurringDocumentId: string | null; abgelegtAm?: string | Date | null },
  hinweise: { angekuendigterAbschlag: boolean; keinBeleg?: boolean },
  vorlagen: readonly unknown[] = [],
): boolean {
  return (
    doc.status === "neu" &&
    doc.recurringDocumentId === null &&
    !doc.abgelegtAm &&
    (hinweise.angekuendigterAbschlag || hinweise.keinBeleg === true) &&
    vorlagen.length === 0
  );
}

type Zustand = {
  status: "neu" | "gebucht" | "wartend";
  extractionStatus: ExtractionStatus;
  cancelled?: boolean;
  zahlung?: Pick<BelegZahlung, "stand"> | null;
  /** Laut KI gar kein Beleg (#2353) */
  keinBeleg?: boolean;
  /** Gespeicherter Zustand „Abgelegt“ (#3298); geht vor `inVorlage` */
  abgelegtAm?: string | Date | null;
  /** Abgeleiteter Zustand „In Vorlage übernommen“ (#3298) */
  inVorlage?: boolean | null;
};

/** Das Wort des Status; die Belegliste sortiert nach demselben Text, den die Zelle zeigt */
export function documentStatusText({
  status,
  extractionStatus,
  cancelled = false,
  zahlung = null,
  keinBeleg = false,
  abgelegtAm = null,
  inVorlage = false,
}: Zustand): string {
  const zustand = belegZustand({ status, abgelegtAm, inVorlage });
  if (zustand === "gebucht") return cancelled ? "Storniert" : zahlung ? ZAHLUNG_TEXT[zahlung.stand] : "Gebucht";
  if (zustand === "wartend") return "Wartend";
  if (zustand === "abgelegt") return "Abgelegt";
  if (zustand === "in_vorlage") return "In Vorlage übernommen";
  if (extractionStatus === "laeuft") return "Wird ausgelesen";
  if (extractionStatus === "wartet") return "Wartet auf Auslesung";
  if (extractionStatus === "fehler") return "Prüfen";
  return keinBeleg ? "Kein Beleg?" : "Zu prüfen";
}

/**
 * „Zu prüfen“ sind alle Belege mit Status „neu“ ohne Vorlagegrundlagen, wie die Zahl im Seitenkopf; „Kein Beleg“ ein Teil
 * davon (#2353). „Gebucht“ zeigt ausdrücklich `gebucht` und `wartend`: Die auf den Kurs wartenden sind gebucht, nur der
 * Kurs fehlt noch. „In Vorlage“ und „Abgelegt“ sind die beiden Zustände der Vorlagegrundlagen (#3298).
 */
export function filterBelege<
  T extends { status: "neu" | "gebucht" | "wartend"; keinBeleg?: boolean; abgelegtAm?: string | Date | null; inVorlage?: boolean | null },
>(documents: T[], filter: BelegFilter | undefined): T[] {
  if (!filter || filter === "alle") return documents;
  if (filter === "in-vorlage") return documents.filter((doc) => belegZustand(doc) === "in_vorlage");
  if (filter === "abgelegt") return documents.filter((doc) => belegZustand(doc) === "abgelegt");
  if (filter === "kein-beleg") return documents.filter((doc) => belegZustand(doc) === "neu" && doc.keinBeleg === true);
  if (filter === "pruefen") return documents.filter((doc) => belegZustand(doc) === "neu");
  if (filter === "unvollstaendig") return documents.filter((doc) => doc.status !== "gebucht" && !doc.abgelegtAm && !doc.inVorlage);
  return documents.filter((doc) => {
    const zustand = belegZustand(doc);
    return zustand === "gebucht" || zustand === "wartend";
  });
}

/** Der Filter, mit dem die Liste ohne Angabe in der Adresse öffnet (#2872): „Zu prüfen“, solange Belege warten, sonst „Alle“ */
export const standardFilter = (offen: number): "pruefen" | "alle" => (offen > 0 ? "pruefen" : "alle");

/** Belege im Zeitraum (#2330) nach Belegdatum; ohne Belegdatum (noch nicht ausgelesen) zählt der Tag des Hochladens */
export function belegeImZeitraum<T extends { documentDate: string | null; uploadedAt: Date | string }>(documents: T[], zeitraum: ListenZeitraum): T[] {
  if (!zeitraum.von && !zeitraum.bis) return documents;
  return documents.filter((doc) => imZeitraum(doc.documentDate ?? germanDay(new Date(doc.uploadedAt)), zeitraum));
}

/**
 * Offene Belege im Zeitraum, genau wie die Vollständigkeitsprüfung sie zählt (#3400): ungebuchte ohne Vorlagegrundlage,
 * mit Belegdatum im Zeitraum oder ganz ohne Datum. Ohne Datum entscheidet hier nicht der Hochladetag, denn der Hinweis
 * der BWA zählt sie immer mit.
 */
export function offeneBelegeImZeitraum<
  T extends {
    status: "neu" | "gebucht" | "wartend";
    keinBeleg?: boolean;
    abgelegtAm?: string | Date | null;
    inVorlage?: boolean | null;
    documentDate: string | null;
  },
>(documents: T[], zeitraum: ListenZeitraum): T[] {
  return filterBelege(documents, "unvollstaendig").filter((doc) => doc.documentDate === null || imZeitraum(doc.documentDate, zeitraum));
}

/**
 * Suchfeld über der Liste: Lieferant, Belegnummer, Dateiname oder Betrag (auch als Spanne); dazu die Belege aus
 * `nachText`, die der Server über Notiz, Positionsbeschreibung oder die Textebene des PDFs gefunden hat (#2075, #2160).
 *
 * Punkt, Bindestrich und Leerzeichen zählen im Namen nicht („EON“ findet „E.ON“, Vergleichsform `suchform`); bei Betrag und
 * Datum bleibt der Vergleich wörtlich. Treffen Lieferant, Nummer, Dateiname oder Betrag etwas, bleiben die Texttreffer außen
 * vor: Häufige Wörter wie „Energie“ fänden sonst über die PDF-Textebene fast jeden Beleg (#3360).
 */
export function sucheBelege<T extends { id: string; supplierName: string; invoiceNumber: string | null; filename: string; gross: number }>(
  documents: T[],
  query: string,
  nachText: ReadonlySet<string> = new Set(),
): T[] {
  const roh = query.trim().toLowerCase();
  if (!roh) return documents;
  const range = parseEuroSearchRange(query);
  const nad = suchformNadel(query);
  // Bei leerer Vergleichsform (etwa nur „.“) gibt es keine Direkttreffer; der Text-Rückfall unten bleibt (#3447)
  const needle = nad ?? (suchform(query) === "" ? "" : roh);
  const vergleich = nad !== null ? suchform : (text: string) => text.toLowerCase();
  const direkt = documents.filter(
    (doc) =>
      (needle !== "" && [doc.supplierName, doc.invoiceNumber, doc.filename].some((v) => v && vergleich(v).includes(needle))) ||
      (range !== null && inCentRange(range, doc.gross)),
  );
  return direkt.length > 0 ? direkt : documents.filter((doc) => nachText.has(doc.id));
}

/* Texte der Spalten Lieferant und Kategorie; die Sortierung nimmt dieselben, damit die Liste so sortiert ist, wie sie aussieht */
export const lieferantText = (doc: { supplierName: string; filename: string }) => doc.supplierName || doc.filename;
export const kategorieText = (doc: { category: string | null; splitCount: number }, kontenrahmen: Kontenrahmen) =>
  doc.category ? kategorieMitKonto(kontenrahmen, doc.category) : doc.splitCount > 0 ? `Aufgeteilt auf ${doc.splitCount} Zeilen` : "–";

const statusText = (doc: Zustand & { cancelledOn: string | null }) => documentStatusText({ ...doc, cancelled: doc.cancelledOn !== null });

type Sortierbar = Parameters<typeof lieferantText>[0] &
  Parameters<typeof kategorieText>[0] &
  Parameters<typeof statusText>[0] & { gross: number; documentDate: string | null };

/** Nach der gewählten Spalte; ohne Wahl bleibt die Reihenfolge der Eingabe: zuletzt hochgeladen zuerst (#1735) */
export function sortiere<T extends Sortierbar>(rows: T[], sort: BelegSpalte | undefined, dir: "auf" | "ab", kontenrahmen: Kontenrahmen): T[] {
  if (!sort) return rows;
  const richtung = dir === "auf" ? 1 : -1;
  return [...rows].sort((a, b) => {
    switch (sort) {
      case "lieferant":
        return richtung * lieferantText(a).localeCompare(lieferantText(b), "de");
      case "kategorie":
        return richtung * kategorieText(a, kontenrahmen).localeCompare(kategorieText(b, kontenrahmen), "de");
      case "brutto":
        return richtung * (a.gross - b.gross);
      case "status":
        return richtung * statusText(a).localeCompare(statusText(b), "de");
      default:
        return richtung * (a.documentDate ?? "").localeCompare(b.documentDate ?? "");
    }
  });
}
