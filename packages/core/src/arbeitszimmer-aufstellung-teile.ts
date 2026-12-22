import { type Cents, formatHundredths } from "./money.ts";

/*
 * Typen, Texte und Belegverzeichnis der Jahresaufstellung des häuslichen Arbeitszimmers (#2934, #3538). Das Blatt selbst
 * baut `arbeitszimmerAufstellung` in arbeitszimmer-aufstellung.ts; öffentlich wird alles über dessen Exporte.
 */
/**
 * Fläche einer Kostenzeile: Arbeitszimmer und ganze Wohnung in Quadratmetern (gespeichert in Tausendsteln, hier in qm),
 * `prozent` ist der betriebliche Anteil in Hundertsteln Prozent (1837 = 18,37 %, aufgerundet wie `flaechenSatz`).
 */
export interface AufstellungFlaeche {
  arbeitszimmer: number;
  wohnung: number;
  prozent: number;
}

/** Ein Eintrag im Belegverzeichnis: Kennung, Referenz und Kurztext, wie sie auf Seite 1 stehen */
export interface AufstellungBeleg {
  id: string;
  referenz: string;
  kurztext: string;
}

/** Die Rohangaben eines Belegs, aus denen der Kern Kennung, Referenz und Kurztext bildet (Blocker 4, #3538) */
export interface AufstellungBelegQuelle {
  /** stabiler Schlüssel: `documents.id` oder `journal:<entryId>` für eine Buchung ohne Beleg */
  id: string;
  /**
   * Schlüssel des Quelldokuments (#3576, #3579): Alle Belege derselben Quelldatei tragen denselben Schlüssel
   * `sha256:<sha256>` aus `documents.sha256` und damit eine Kennung — unabhängig von Rolle, Periode, Kostenart und
   * Rechnungsnummer. Eine Buchung ohne Beleg trägt ihren eigenen Schlüssel.
   */
  quelldokument: string;
  rechnungsnummer: string | null;
  dateiname: string | null;
  belegdatum: string | null;
  lieferant: string | null;
  vorlagenname: string | null;
  beschreibung: string | null;
  dokumentId: string | null;
}

/**
 * Eine Zeile auf dem Blatt: Belegkennung und Referenz aus dem Verzeichnis, das wirksame Zahlungsdatum (null im Block „Ohne
 * Zahlung“), die Spalten Betr. netto / USt betr. / Betr. brutto / Privat brutto und daneben `betrieblich` als Betrag der
 * Zeile; ihre Summe steht ohne EÜR-Figur für E6003101 ein, und die Zeile E6003101 unter der Jahresübersicht trägt die
 * Figur aus der Anlage EÜR (#3624).
 */
export interface AufstellungKostenzeile {
  belegId: string;
  bezeichnung: string;
  referenz: string;
  /** wirksames Zahlungsdatum (YYYY-MM-DD, § 11 Abs. 2 EStG); null im Block „Ohne Zahlung“ */
  datum: string | null;
  netto: Cents;
  /** Umsatzsteuer auf den betrieblichen Anteil; nicht der abziehbare Teil (§ 15 Abs. 4 UStG) */
  steuer: Cents;
  /** Betr. brutto: netto + steuer; bei einer Zeile ohne Position aus der Buchung (ohnePosition) 0 */
  brutto: Cents;
  /** Betrag der Zeile; ihre Summe ist der Rückfall für `e6003101`, wenn keine EÜR-Figur vorliegt; negativ bei einem Storno */
  betrieblich: Cents;
  /** Anteil, der als Entnahme gebucht ist; Privat brutto */
  privat: Cents;
  konto: string;
  /** Kennzahl der Anlage EÜR, heute immer E6003101 */
  zeile: string;
  flaeche: AufstellungFlaeche | null;
}

/** Eine Zeile, wie der Server sie liefert; Kennung und Referenz des Belegs stammen aus der Quelle */
export interface AufstellungZeile {
  /** Schlüssel der Belegquelle (`AufstellungBelegQuelle.id`) */
  beleg: string;
  bezeichnung: string;
  datum: string | null;
  netto: Cents;
  steuer: Cents;
  brutto: Cents;
  betrieblich: Cents;
  privat: Cents;
  konto: string;
  zeile: string;
  flaeche: AufstellungFlaeche | null;
}

export interface AufstellungSummen {
  netto: Cents;
  steuer: Cents;
  brutto: Cents;
  privat: Cents;
  gesamt: Cents;
}

export interface AufstellungMonat {
  monat: number;
  name: string;
  zeilen: AufstellungKostenzeile[];
  summe: AufstellungSummen;
}

export interface AufstellungHalbjahr {
  titel: string;
  monate: AufstellungMonat[];
  summe: AufstellungSummen;
}

/** Die gebuchte Jahrespauschale des Jahres nach Storno; `null`, wenn keine gebucht ist */
export interface AufstellungPauschale {
  betrag: Cents;
  monate: number[];
}

export interface AufstellungEingabe {
  jahr: number;
  /** wirksame Zeilen (Zahlungsdatum, § 11 Abs. 2 EStG); dürfen fremde Jahre tragen (Wachposten) */
  kosten: readonly AufstellungZeile[];
  /** Zeilen mit `datum === null`: Beleg ohne Zahlung, zählen in keine Summe */
  ohneZahlung: readonly AufstellungZeile[];
  /** alle Belegquellen zu den Zeilen; fehlt eine, gilt ein leerer Ersatz (Referenz aus dem Datum) */
  belege: readonly AufstellungBelegQuelle[];
  pauschale: AufstellungPauschale | null;
  /** gebuchte Vorsteuerzeilen derselben Buchungen (Blocker 3) */
  vorsteuerAbziehbar: Cents;
  /**
   * Gibt es im Jahr Buchungen auf E6003201 (Miete/Pacht für Geschäftsräume)? Nur dann steht der Hinweis dazu auf dem
   * Blatt (#3591); der Server liest es aus der Figur `miete` der Anlage EÜR, ohne neues Feld.
   */
  geschaeftsraummiete?: boolean;
  /**
   * Betrag, den die Anlage EÜR in E6003101 führt, einschließlich einer gebuchten Jahrespauschale (#3624): ab 2024
   * `figures.arbeitszimmer`, für 2023 die Fassung aus `euerFigurenFuerXml` mit der verbleibenden Tagespauschale.
   * Fehlt er, gilt die Summe von `betrieblich` der Zeilen des Jahres.
   */
  euerArbeitszimmer?: Cents;
  /** Betrag der gebuchten Jahrespauschale laut EÜR (`EuerYear.jahrespauschale`), in `euerArbeitszimmer` enthalten */
  euerJahrespauschale?: Cents;
}

export interface ArbeitszimmerAufstellung {
  kopf: {
    jahr: number;
    titel: string;
    /** Zeilen des Jahres auf den Halbjahren, je Buchungszeile eine (ein Beleg mit zwei Zahlungen zählt zwei); „Ohne Zahlung“ zählt nicht */
    zeilen: number;
    von: string | null;
    bis: string | null;
    zeitraum: string | null;
    /** eindeutige Quelldokumente auf dem Blatt (#3576, #3579): je Quelldatei einer, ohne Datei je Beleg einer */
    quelldokumente: number;
    /** Buchungsvorgänge: eindeutige Belege der Zeilen (je Dauerbeleg-Ausprägung einer, je gewöhnlichem Beleg einer) */
    buchungsvorgaenge: number;
    /** Buchungspositionen: alle Zeilen auf dem Blatt, „Ohne Zahlung“ und „Außerhalb des Jahres“ mitgezählt */
    buchungspositionen: number;
  };
  zusammenfassung: AufstellungSummen & { vorsteuerAbziehbar: Cents };
  konten: string[];
  flaechen: { flaeche: AufstellungFlaeche; von: number; bis: number }[];
  zeilenOhneFlaeche: number;
  /** immer zwei: Januar bis Juni und Juli bis Dezember; leere Halbjahre tragen `monate: []` und Summen 0 */
  halbjahre: AufstellungHalbjahr[];
  ausserhalb: { titel: string; zeilen: AufstellungKostenzeile[] } | null;
  ohneZahlung: AufstellungKostenzeile[];
  jahresuebersicht: { buchung: string; summe: AufstellungSummen }[];
  belege: AufstellungBeleg[];
  /**
   * Betrag der Zeile E6003101 der Anlage EÜR (#3624): `euerArbeitszimmer` ohne die darin enthaltene Jahrespauschale;
   * ohne EÜR-Figur die Summe von `betrieblich`. Ab 2024 die tatsächlichen Aufwendungen, für 2023 dazu die verbleibende
   * Tagespauschale (dort kein eigenes Feld); bei einer Ratenzahlung über die Jahresgrenze den Cent, den die Anlage EÜR
   * rechnet.
   */
  e6003101: Cents;
  pauschale: (AufstellungPauschale & { satz: string }) | null;
  hinweise: string[];
}

export const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/** Satz aus § 4 Abs. 5 Satz 1 Nr. 6b Sätze 3 und 4 EStG; er nennt den Betrag, nicht den gebuchten */
export const PAUSCHALE_SATZ =
  "Die Jahrespauschale beträgt 1.260 € im Jahr und ermäßigt sich um 105 € für jeden vollen Kalendermonat, in dem das Arbeitszimmer nicht der Mittelpunkt der gesamten betrieblichen Tätigkeit war (§ 4 Abs. 5 Satz 1 Nr. 6b Sätze 3 und 4 EStG).";

/**
 * Der Trenn-Satz für den gesperrten Fehlerfall (#3523, #3573): Pauschale und tatsächliche Kosten sind zugleich gebucht.
 * Sonst steht er nicht auf dem Blatt — die Jahrespauschale wird erst gezeigt, wenn sie gebucht ist, und dann trägt sie
 * der Pauschale-Block. Er steht vor den Blöcken, nicht als Summe darunter.
 */
export const TRENNSATZ =
  "Jahrespauschale und tatsächliche Kosten stehen anstelle voneinander (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 3 EStG), das Wahlrecht gilt für das Jahr (BMF v. 15.8.2023, Rn. 1). In die Zeile E6003101 gehört nur eines von beidem; gebucht sind hier beide Wege zugleich, die Jahrespauschale steht als eigener Block daneben und wird nicht zu den tatsächlichen Kosten addiert.";

export const NULLSUMME: AufstellungSummen = { netto: 0, steuer: 0, brutto: 0, privat: 0, gesamt: 0 };

/** Zeitraum in Worten: „Januar bis Juni“, bei einem Monat nur „Mai“ */
export function zeitraumText({ von, bis }: { von: number; bis: number }): string {
  return von === bis ? MONATE[von - 1]! : `${MONATE[von - 1]} bis ${MONATE[bis - 1]}`;
}

/** Datum in Worten: 2026-01-10 → 10.01.2026 */
const tagText = (iso: string): string => iso.split("-").reverse().join(".");

/** Fläche in Worten: „16,00 von 48,00 qm“; die Zeile trägt Meter, keine Tausendstel */
export const flaecheWorte = (flaeche: AufstellungFlaeche): string =>
  `${formatHundredths(Math.round(flaeche.arbeitszimmer * 100))} von ${formatHundredths(Math.round(flaeche.wohnung * 100))} qm`;

/** Belegkennung aus dem Index: 0 → A, 25 → Z, 26 → AA, 27 → AB (Basis 26 ohne Ziffern) */
export function belegKennung(index: number): string {
  const rest = Math.floor(index / 26) - 1;
  return (rest >= 0 ? belegKennung(rest) : "") + String.fromCharCode(65 + (index % 26));
}

/**
 * Referenz eines Belegs (Blocker 4, #3538, #3600): aussagekräftigste verfügbare Dokumentreferenz zuerst — der
 * vollständige Dateiname (`documents.filename`, getrimmt, nicht leer), sonst die Rechnungsnummer (#3485), sonst „Beleg
 * vom {Belegdatum}“. Das Datum kommt aus `documents.documentDate`; fehlt es, aus dem wirksamen Datum der ersten Zeile;
 * fehlt auch das, steht „Beleg ohne Datum“.
 */
export function belegReferenz(quelle: AufstellungBelegQuelle, erstesDatum: string | null): string {
  const datei = (quelle.dateiname ?? "").trim();
  if (datei !== "") return datei;
  const nummer = (quelle.rechnungsnummer ?? "").trim();
  if (nummer !== "") return nummer;
  const datum = (quelle.belegdatum ?? "").trim() !== "" ? quelle.belegdatum : erstesDatum;
  return datum ? `Beleg vom ${tagText(datum)}` : "Beleg ohne Datum";
}

/**
 * Kurztext eines Belegs: „Lieferant · Vorlage/Bezeichnung“, leere Teile entfallen; ohne beide Teile ein Strich. Bei einem
 * Dauerbeleg steht der Vorlagenname, sonst die erste nicht-leere Positionsbeschreibung.
 */
export function belegKurztext(quelle: AufstellungBelegQuelle): string {
  const lieferant = (quelle.lieferant ?? "").trim();
  const zweiter = (quelle.vorlagenname ?? "").trim() || (quelle.beschreibung ?? "").trim();
  const teile = [lieferant, zweiter].filter((t) => t !== "");
  return teile.length === 0 ? "–" : teile.join(" · ");
}

/**
 * Die Rolle eines Belegs im Belegverzeichnis (#3590), aus den vorhandenen Angaben gelesen: Der Vorlagenname nennt
 * Vorauszahlung, Abschlag oder Miete, sonst ist es eine Vorlage; der Buchungstext eines Abrechnungsbelegs beginnt mit
 * „Gutschrift“ oder „Nachzahlung“, sonst ist es ein gewöhnlicher Beleg.
 */
function rolleVon(quelle: AufstellungBelegQuelle): { art: string; text: string } | null {
  const vorlage = (quelle.vorlagenname ?? "").trim();
  if (vorlage !== "") {
    const klein = vorlage.toLowerCase();
    if (klein.includes("vorauszahlung") || klein.includes("vorzahlung")) return { art: "vorauszahlung", text: vorlage };
    if (klein.includes("abschlag")) return { art: "abschlag", text: vorlage };
    if (klein.includes("miete")) return { art: "miete", text: vorlage };
    return { art: "vorlage", text: vorlage };
  }
  const text = (quelle.beschreibung ?? "").trim();
  if (text === "") return null;
  const klein = text.toLowerCase();
  if (klein.startsWith("gutschrift")) return { art: "gutschrift", text };
  if (klein.startsWith("nachzahlung")) return { art: "nachzahlung", text };
  return { art: "beleg", text };
}

/** Texte einer Rolle: Ein gemeinsamer Wortanfang steht einmal vorn („Abschlag Wasser 2025/26 und 2026/27“) */
function rollenTexte(texte: readonly string[]): string {
  if (texte.length === 1) return texte[0]!;
  const woerter = texte.map((t) => t.split(/\s+/));
  const erste = woerter[0]!;
  // Gemeinsamer Wortanfang: Das erste Wort, das fehlt oder abweicht, beendet ihn — ohne Zählschleife.
  const abweichend = erste.findIndex((_wort, i) => !woerter.every((w) => w.length > i && w[i] === erste[i]));
  const gleich = abweichend === -1 ? erste.length : abweichend;
  if (gleich === 0 || !woerter.every((w) => w.length > gleich)) return texte.join(" und ");
  const anfang = erste.slice(0, gleich).join(" ");
  return `${anfang} ${woerter.map((w) => w.slice(gleich).join(" ")).join(" und ")}`;
}

/**
 * Kurztext eines Quelldokuments (#3590): Bei einer Rolle bleibt es wie bisher (`belegKurztext` der ersten Quelle). Hat
 * die Quelldatei mehrere Rollen — etwa Vorlage (Vorauszahlungen, Abschläge) und Abrechnung (Gutschrift, Nachzahlung) —
 * nennt der Text die erste Rolle und alle weiteren mit „einschließlich“, samt der Perioden der zugehörigen Belege.
 */
function kurztextQuelldokument(quellen: readonly AufstellungBelegQuelle[], erste: AufstellungBelegQuelle): string {
  const rollen = new Map<string, string[]>();
  for (const q of quellen) {
    const rolle = rolleVon(q);
    if (!rolle) continue;
    const texte = rollen.get(rolle.art) ?? [];
    if (!texte.includes(rolle.text)) texte.push(rolle.text);
    rollen.set(rolle.art, texte);
  }
  if (rollen.size <= 1) return belegKurztext(erste);
  const gruppen = [...rollen.values()].map((texte) => rollenTexte(texte));
  const zweiter = `${gruppen[0]} einschließlich ${gruppen.slice(1).join(" sowie ")}`;
  const lieferant = (erste.lieferant ?? "").trim();
  const teile = [lieferant, zweiter].filter((t) => t !== "");
  return teile.length === 0 ? "–" : teile.join(" · ");
}

export const jahrVon = (datum: string): number => Number(datum.slice(0, 4));

/** Monat eines Zahlungsdatums, 1 bis 12; ein unlesbares Datum zählt als 0 (kein Zeitraum) */
export const monatVon = (datum: string): number => {
  const monat = Number(datum.slice(5, 7));
  return Number.isInteger(monat) && monat >= 1 && monat <= 12 ? monat : 0;
};

export const summenVon = (zeilen: readonly AufstellungKostenzeile[]): AufstellungSummen =>
  zeilen.reduce<AufstellungSummen>(
    (summe, z) => ({
      netto: summe.netto + z.netto,
      steuer: summe.steuer + z.steuer,
      brutto: summe.brutto + z.brutto,
      privat: summe.privat + z.privat,
      gesamt: summe.gesamt + z.brutto + z.privat,
    }),
    { ...NULLSUMME },
  );

/**
 * Verzeichnis und Reihenfolge der Belege (Blocker 4.1, #3576, #3579): Ein Eintrag je **Quelldokument**, nicht je Ausprägung.
 * Alle Quellen mit demselben Schlüssel (derselben Quelldatei, `sha256`) bekommen eine Kennung, unabhängig von Rolle, Periode,
 * Kostenart und Rechnungsnummer; eine Buchung ohne Beleg und eine Zeile ohne Quelle steht für sich. Die Reihenfolge folgt dem
 * ersten Auftreten auf dem Blatt, also dem wirksamen Datum der ersten Zeile aufsteigend, innerhalb desselben Tages der
 * Zeilenreihenfolge (Journal); Einträge ohne Datum folgen danach, sortiert nach Referenz. Jedes Quelldokument mit mindestens
 * einer Zeile hat eine Kennung, auch im Block „Ohne Zahlung“. Referenz eines zusammengelegten Eintrags ist die
 * aussagekräftigste verfügbare Dokumentreferenz (#3600): der erste Dateiname der Quelldatei in Reihenfolge des Auftretens,
 * sonst die erste Rechnungsnummer, sonst die Referenz der ersten Zeile (Beleg vom Datum); der Kurztext nennt die Rollen
 * aller Belege der Quelldatei (#3590).
 */
function referenzQuelle(auspraegungen: readonly AufstellungBelegQuelle[], erste: AufstellungBelegQuelle): AufstellungBelegQuelle {
  return auspraegungen.find((q) => (q.dateiname ?? "").trim() !== "") ?? auspraegungen.find((q) => (q.rechnungsnummer ?? "").trim() !== "") ?? erste;
}

export function verzeichnis(
  quellen: readonly AufstellungBelegQuelle[],
  zeilen: readonly { quelle: string; datum: string | null; index: number }[],
): { belege: AufstellungBeleg[]; vonQuelle: Map<string, AufstellungBeleg> } {
  const quelleVon = new Map<string, AufstellungBelegQuelle>();
  for (const q of quellen) quelleVon.set(q.id, q);
  const schluessel = (id: string): string => quelleVon.get(id)?.quelldokument ?? id;
  const auspraegungen = new Map<string, AufstellungBelegQuelle[]>();
  for (const z of zeilen) {
    const q = quelleVon.get(z.quelle);
    if (!q) continue;
    const key = schluessel(z.quelle);
    const liste = auspraegungen.get(key) ?? [];
    if (!liste.some((x) => x.id === q.id)) liste.push(q);
    auspraegungen.set(key, liste);
  }
  const erste = new Map<string, { quelleId: string; datum: string | null; reihenfolge: number }>();
  for (const z of zeilen) {
    const key = schluessel(z.quelle);
    if (erste.has(key)) continue;
    erste.set(key, { quelleId: z.quelle, datum: z.datum, reihenfolge: z.index });
  }
  const eintraege = [...erste.entries()].map(([key, wert]) => {
    const quelle =
      quelleVon.get(wert.quelleId) ??
      ({
        id: wert.quelleId,
        quelldokument: key,
        rechnungsnummer: null,
        dateiname: null,
        belegdatum: null,
        lieferant: null,
        vorlagenname: null,
        beschreibung: null,
        dokumentId: null,
      } as AufstellungBelegQuelle);
    const referenz = belegReferenz(referenzQuelle(auspraegungen.get(key) ?? [], quelle), wert.datum);
    const kurztext = kurztextQuelldokument(auspraegungen.get(key) ?? [quelle], quelle);
    const dokumentId = quelle.dokumentId ?? "";
    return { key, quelleId: wert.quelleId, wert, referenz, kurztext, dokumentId };
  });
  eintraege.sort((a, b) => {
    const aDatiert = a.wert.datum !== null;
    const bDatiert = b.wert.datum !== null;
    if (aDatiert && bDatiert) {
      const tag = a.wert.datum!.localeCompare(b.wert.datum!);
      if (tag !== 0) return tag;
      // Innerhalb desselben Tages die Zeilenreihenfolge des Journals (die Eingabe kommt in dieser Reihenfolge)
      if (a.wert.reihenfolge !== b.wert.reihenfolge) return a.wert.reihenfolge - b.wert.reihenfolge;
      return a.dokumentId.localeCompare(b.dokumentId);
    }
    if (aDatiert !== bDatiert) return aDatiert ? -1 : 1;
    // Belege ohne Datum: nach Referenz, dann documents.id
    const ref = a.referenz.localeCompare(b.referenz);
    if (ref !== 0) return ref;
    return a.dokumentId.localeCompare(b.dokumentId);
  });
  const belege: AufstellungBeleg[] = [];
  const vonQuelle = new Map<string, AufstellungBeleg>();
  eintraege.forEach((e, i) => {
    const beleg: AufstellungBeleg = { id: belegKennung(i), referenz: e.referenz, kurztext: e.kurztext };
    belege.push(beleg);
    vonQuelle.set(e.key, beleg);
    vonQuelle.set(e.quelleId, beleg);
  });
  // Jede Ausprägung eines Dauerbelegs trägt die Kennung ihres Quelldokuments, auch wenn eine andere seine erste Zeile stellt
  for (const q of quellen) {
    const beleg = vonQuelle.get(schluessel(q.id));
    if (beleg) vonQuelle.set(q.id, beleg);
  }
  return { belege, vonQuelle };
}
