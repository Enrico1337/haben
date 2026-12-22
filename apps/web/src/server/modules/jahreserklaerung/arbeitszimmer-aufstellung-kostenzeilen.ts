import {
  istOffenerPostenKonto,
  kalenderjahrZeitraum,
  zahlungsAnteil,
  type AufstellungBelegQuelle,
  type AufstellungKostenzeile,
  type AufstellungZeile,
  type EuerJournalZeile,
  type Kontenrahmen,
} from "@haben/core";
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { euerAusJournal, offenerPosten, zwischenkontoAlsVorsteuer } from "../auswertungen/index.ts";
import { type Beleg, belege } from "./arbeitszimmer-belege.ts";
import { dokumentBuchungen, type Dokumentbuchung, ereignisZeilen, KENNZAHL, KONTEN, type Journalzeile } from "./arbeitszimmer-aufstellung-abfragen.ts";
import {
  anzeigeFuerTeil,
  anzeigeVoll,
  betraegeDerZeile,
  bezeichnungAus,
  istVorsteuerzeile,
  quelleFuerDokument,
  quelleOhneDokument,
  type Anzeige,
  type Zuordnung,
} from "./arbeitszimmer-aufstellung-zeilen.ts";

/*
 * Die Arbeitszimmer-Zeilen eines Jahres aus dem Journal (#3538): Ereignisse aus dem EÜR-Lauf (Zahlungsdatum, § 11 Abs. 2
 * EStG), Anteile der Teilzahlungen, Vorsteuer aus den gebuchten Vorsteuerzeilen und Belege ohne Zahlung. Der Lauf sammelt
 * in drei Schritten — Ziel-Belege, direkt gebuchte Zeilen, Belege ohne Zahlung — in denselben Sammler.
 */

/** Ein Ereignis aus dem EÜR-Lauf: eine Zahlung, ein Zahlungsstorno, eine Verrechnung oder eine direkt gebuchte Zeile */
export interface Ereignis {
  /** Buchungs-ID oder bei einer Verrechnung die ID der Verrechnungszeile (`document_settlements.id`) */
  id: string;
  date: string;
  sourceType: string;
  sourceId: string;
  kontenrahmen: Kontenrahmen;
  documentId: string | null;
  /** Ankunftsreihenfolge im EÜR-Lauf, bricht Gleichstand am selben Tag */
  reihenfolge: number;
}

export interface KostenzeilenErgebnis {
  kosten: AufstellungZeile[];
  ohneZahlung: AufstellungZeile[];
  quellen: AufstellungBelegQuelle[];
  offen: AufstellungZeile[];
  ohnePosition: AufstellungZeile[];
  vorsteuerAbziehbar: number;
}

/** Die Ergebnisse des Laufs und die Belege, die die drei Schritte nachschlagen */
interface Sammler {
  kostenInJahr: AufstellungZeile[];
  ohneZahlungListe: AufstellungZeile[];
  offen: AufstellungZeile[];
  ohnePosition: AufstellungZeile[];
  quellen: Map<string, AufstellungBelegQuelle>;
  vorsteuerBetraege: number[];
}

/** Die aus dem Journal gelesenen Beziehungen, die die Schritte gemeinsam brauchen */
interface Bestand {
  ereignisse: readonly Ereignis[];
  zeilenVonEreignis: ReadonlyMap<string, Journalzeile[]>;
  buchungenVonDoc: ReadonlyMap<string, Dokumentbuchung[]>;
  belegMetadaten: ReadonlyMap<string, Beleg>;
  verrechnungBetrag: ReadonlyMap<string, number>;
}

interface ZeilenAngaben {
  beleg: string;
  bezeichnung: string;
  datum: string | null;
  anzeige: Anzeige;
  betrieblich: number;
  konto: string;
  flaeche: AufstellungKostenzeile["flaeche"];
  zuordnung: Zuordnung | null;
}

/** Eine Quelle einmal in die Sammlung; alle Zeilen desselben Belegs teilen sie */
function quelleSetzen(sammler: Sammler, quelle: AufstellungBelegQuelle): void {
  if (!sammler.quellen.has(quelle.id)) sammler.quellen.set(quelle.id, quelle);
}

/** Eine Zeile der Aufstellung; Hinweise für mehrdeutige oder positionslose Zeilen hängen an ihrem Beleg */
function zeileBauen(sammler: Sammler, args: ZeilenAngaben): AufstellungZeile {
  const zeile: AufstellungZeile = {
    beleg: args.beleg,
    bezeichnung: args.bezeichnung,
    datum: args.datum,
    netto: args.anzeige.netto,
    steuer: args.anzeige.steuer,
    brutto: args.anzeige.brutto,
    betrieblich: args.betrieblich,
    privat: args.anzeige.privat,
    konto: args.konto,
    zeile: KENNZAHL,
    flaeche: args.flaeche,
  };
  if (args.zuordnung?.offen) sammler.offen.push(zeile);
  if (args.zuordnung?.ohnePosition) sammler.ohnePosition.push(zeile);
  return zeile;
}

/** 1. Ziel-Belege (offener Posten): je Zahlungsereignis und Arbeitszimmer-Journalzeile eine Zeile am Ereignistag */
function zielBelege(sammler: Sammler, bestand: Bestand, zielIds: ReadonlySet<string>, hatEreignis: Set<string>): void {
  const { ereignisse, zeilenVonEreignis, buchungenVonDoc, belegMetadaten, verrechnungBetrag } = bestand;
  for (const docId of zielIds) {
    const docEreignisse = ereignisse.filter((ev) => ev.documentId === docId).sort((a, b) => a.date.localeCompare(b.date) || a.reihenfolge - b.reihenfolge);
    const buchungen = buchungenVonDoc.get(docId) ?? [];
    if (buchungen.length === 0) continue;
    const alleZeilen = buchungen.flatMap((b) => b.zeilen);
    if (!alleZeilen.some((z) => KONTEN.includes(z.account))) continue;
    const kr = buchungen[0]!.kontenrahmen;
    const gesamt = alleZeilen.filter((z) => offenerPosten(kr, z)).reduce((summe, z) => summe + z.debit - z.credit, 0);
    // Storniert: Der Beleg zählt nicht (weder Zeilen noch „Ohne Zahlung“; euer-journal-wirkung.ts:324)
    if (gesamt === 0) continue;
    const beleg = belegMetadaten.get(docId);
    const quelle = quelleFuerDokument(docId, beleg);
    // Verteilzeilen ohne offene Posten, Zwischenkonto 1548→Vorsteuer; die Zeilen tragen ihre Buchungs-ID weiter (Spread)
    const verteilzeilen = zwischenkontoAlsVorsteuer(kr, alleZeilen) as unknown as Journalzeile[];
    const azJeBuchung = new Map<string, number>();
    for (const z of alleZeilen) if (KONTEN.includes(z.account)) azJeBuchung.set(z.entryId, (azJeBuchung.get(z.entryId) ?? 0) + 1);
    // Kumulierter Anteil je AZ-Journalzeile (Index in `verteilzeilen`). Jedes Jahresblatt beginnt bei 0 und rundet je Jahr
    // für sich; die Blätter zusammen können darum um einen Cent vom Beleg abweichen (zahlung.test.ts Fall 9).
    const kumuliert = new Map<number, number>();
    const ausgeglichenVon = (ev: Ereignis): number =>
      ev.sourceType === "verrechnung"
        ? // Verrechnung (euer-journal-wirkung.ts:190, 63–75): gespeichert beim Beleg negativ, ausgeglichen ist -betrag
          -(verrechnungBetrag.get(ev.id) ?? 0)
        : (zeilenVonEreignis.get(ev.id) ?? [])
            .filter((z) => istOffenerPostenKonto(ev.kontenrahmen, z.account))
            .reduce((summe, z) => summe + z.debit - z.credit, 0);
    const betraegeEreignisse = docEreignisse.map((ev) => -ausgeglichenVon(ev));
    const bisherVon = (index: number) => betraegeEreignisse.slice(0, index).reduce((summe, betrag) => summe + betrag, 0);

    for (const [index, ev] of docEreignisse.entries()) {
      const betrag = betraegeEreignisse[index]!;
      if (betrag === 0) continue;
      const bisher = bisherVon(index);
      const anteilZeilen = zahlungsAnteil(kr, verteilzeilen as EuerJournalZeile[], gesamt, betrag, bisher);
      // Vorsteuer aus den gebuchten Vorsteuerzeilen der Belegbuchung, anteilig zum Ereignis (Blocker 3.2)
      for (const [i, vz] of verteilzeilen.entries()) {
        if (!istVorsteuerzeile(kr, vz)) continue;
        const anteil = anteilZeilen[i]!;
        sammler.vorsteuerBetraege.push(anteil.debit - anteil.credit);
      }
      for (const [i, line] of verteilzeilen.entries()) {
        if (!KONTEN.includes(line.account)) continue;
        const anteil = anteilZeilen[i]!;
        const share = anteil.debit - anteil.credit;
        const bisherZeile = kumuliert.get(i) ?? 0;
        const danachZeile = bisherZeile + share;
        kumuliert.set(i, danachZeile);
        if (share === 0) continue;
        const linie = line.debit - line.credit;
        const allein = (azJeBuchung.get(line.entryId) ?? 0) === 1;
        const zuordnung = beleg ? betraegeDerZeile(beleg, { taxCode: line.taxCode, kost1: line.kost1, kost2: line.kost2, betrieblich: linie }, allein) : null;
        const anzeige = anzeigeFuerTeil(zuordnung, linie, bisherZeile, danachZeile, share);
        quelleSetzen(sammler, quelle);
        sammler.kostenInJahr.push(
          zeileBauen(sammler, {
            beleg: docId,
            bezeichnung: bezeichnungAus(zuordnung, beleg),
            datum: ev.date,
            anzeige,
            betrieblich: share,
            konto: line.account,
            flaeche: beleg?.flaeche ?? null,
            zuordnung,
          }),
        );
      }
      hatEreignis.add(docId);
    }
  }
}

/** 2. Direkt gebuchte Zeilen (kein offener Posten): eine Zeile je Arbeitszimmer-Journalzeile am Buchungstag, volle Beträge */
function direktBuchungen(sammler: Sammler, bestand: Bestand, direktAlsDokument: Set<string>): void {
  const { ereignisse, zeilenVonEreignis, belegMetadaten } = bestand;
  for (const ev of ereignisse) {
    if (ev.documentId !== null) continue;
    const lines = zeilenVonEreignis.get(ev.id) ?? [];
    const azLines = lines.filter((z) => KONTEN.includes(z.account));
    if (azLines.length === 0) continue;
    const belegKey = ev.sourceType === "document" ? ev.sourceId : `journal:${ev.id}`;
    const beleg = ev.sourceType === "document" ? belegMetadaten.get(ev.sourceId) : undefined;
    if (ev.sourceType === "document") {
      quelleSetzen(sammler, quelleFuerDokument(ev.sourceId, beleg));
      direktAlsDokument.add(ev.sourceId);
    } else {
      quelleSetzen(sammler, quelleOhneDokument(belegKey));
    }
    const kr = ev.kontenrahmen;
    // Vorsteuerzeilen derselben Buchung (Datum der Buchung)
    for (const z of lines) if (istVorsteuerzeile(kr, z)) sammler.vorsteuerBetraege.push(z.debit - z.credit);
    const allein = azLines.length === 1;
    for (const line of azLines) {
      const betrieblich = line.debit - line.credit;
      const zuordnung = beleg ? betraegeDerZeile(beleg, { taxCode: line.taxCode, kost1: line.kost1, kost2: line.kost2, betrieblich }, allein) : null;
      const anzeige = anzeigeVoll(zuordnung, betrieblich);
      sammler.kostenInJahr.push(
        zeileBauen(sammler, {
          beleg: belegKey,
          bezeichnung: bezeichnungAus(zuordnung, beleg),
          datum: ev.date,
          anzeige,
          betrieblich,
          konto: line.account,
          flaeche: beleg?.flaeche ?? null,
          zuordnung,
        }),
      );
    }
  }
}

/** 3. Belege ohne Zahlung: Belegbuchung im Jahr, offener Posten, kein Ereignis im Jahr */
function ohneZahlungBelege(
  sammler: Sammler,
  bestand: Bestand,
  jahresBelegIds: ReadonlySet<string>,
  hatEreignis: ReadonlySet<string>,
  direktAlsDokument: ReadonlySet<string>,
): void {
  const { buchungenVonDoc, belegMetadaten } = bestand;
  for (const docId of jahresBelegIds) {
    if (hatEreignis.has(docId) || direktAlsDokument.has(docId)) continue;
    const buchungen = buchungenVonDoc.get(docId) ?? [];
    if (buchungen.length === 0) continue;
    const alleZeilen = buchungen.flatMap((b) => b.zeilen);
    if (!alleZeilen.some((z) => KONTEN.includes(z.account))) continue;
    const kr = buchungen[0]!.kontenrahmen;
    const gesamt = alleZeilen.filter((z) => offenerPosten(kr, z)).reduce((summe, z) => summe + z.debit - z.credit, 0);
    if (gesamt === 0) continue;
    const beleg = belegMetadaten.get(docId);
    quelleSetzen(sammler, quelleFuerDokument(docId, beleg));
    const azJeBuchung = new Map<string, number>();
    for (const z of alleZeilen) if (KONTEN.includes(z.account)) azJeBuchung.set(z.entryId, (azJeBuchung.get(z.entryId) ?? 0) + 1);
    for (const line of alleZeilen.filter((z) => KONTEN.includes(z.account))) {
      const betrieblich = line.debit - line.credit;
      const allein = (azJeBuchung.get(line.entryId) ?? 0) === 1;
      const zuordnung = beleg ? betraegeDerZeile(beleg, { taxCode: line.taxCode, kost1: line.kost1, kost2: line.kost2, betrieblich }, allein) : null;
      const anzeige = anzeigeVoll(zuordnung, betrieblich);
      sammler.ohneZahlungListe.push(
        zeileBauen(sammler, {
          beleg: docId,
          bezeichnung: bezeichnungAus(zuordnung, beleg),
          datum: null,
          anzeige,
          betrieblich,
          konto: line.account,
          flaeche: beleg?.flaeche ?? null,
          zuordnung,
        }),
      );
    }
  }
}

/**
 * Die Zeilen der Aufstellung aus dem Journal (#3538): Ereignisse aus dem EÜR-Lauf, je Beleg die Anteile der Zahlungen nach
 * `zahlungsAnteil` mit `bisher`, die Vorsteuer aus den gebuchten Vorsteuerzeilen der Buchungen und die Belege ohne Zahlung.
 * Pauschalenbuchungen zählen nicht als Aufwand.
 */
export async function kostenzeilen(year: number, q: Db | Tx): Promise<KostenzeilenErgebnis> {
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const s = schema.documentSettlements;
  const zeitraum = kalenderjahrZeitraum(year);
  const naechstesJahr = kalenderjahrZeitraum(year + 1);

  // Verrechnungen des Jahres: ihr Betrag ersetzt die ausgeglichene Buchung (wirkungVerrechnung, euer-journal-wirkung.ts:190)
  const verrechnungen = await q
    .select({ id: s.id, betrag: s.amount })
    .from(s)
    .where(and(gte(s.date, zeitraum.von), lt(s.date, naechstesJahr.von)));
  const verrechnungBetrag = new Map(verrechnungen.map((v) => [v.id, v.betrag]));

  // Ereignisse aus dem EÜR-Lauf: Zahlungen, Verrechnungen und direkt gebuchte Zeilen mit Wirkung auf das Arbeitszimmer
  const ereignisse: Ereignis[] = [];
  await euerAusJournal(year, q, false, (b, wirkung) => {
    const az = wirkung.zeilen["ausgabe:arbeitszimmer"] ?? 0;
    if (b.documentId === null) {
      // Direkt gebuchte Zeile: sourceType document (privat bezahlt, Kasse) oder eine Buchung ohne Beleg (manuell, Import).
      // Die Pauschale steht auf demselben Konto, ist aber kein Aufwand; Ziel-Belege (~Belegbuchung auf Ziel) liefern eine
      // leere Wirkung und fallen hier ebenfalls weg (euer-journal-wirkung.ts:277–281).
      if (b.invoiceId !== null || b.sourceType === "verrechnung" || az === 0) return;
      if (b.sourceType !== "document" && b.sourceType !== "manuell" && b.sourceType !== "import" && b.sourceType !== "kasse") return;
    }
    ereignisse.push({
      id: b.id,
      date: b.date,
      sourceType: b.sourceType,
      sourceId: b.sourceId,
      kontenrahmen: b.kontenrahmen,
      documentId: b.documentId,
      reihenfolge: ereignisse.length,
    });
  });

  // Zeilen aller Ereignisbuchungen und aller Ziel-Belege
  const ereignisIds = [...new Set(ereignisse.filter((ev) => ev.sourceType !== "verrechnung").map((ev) => ev.id))];
  const zeilenVonEreignis = await ereignisZeilen(ereignisIds, q);

  // Kandidaten für Belege: Ziele der Ereignisse, direkt gebuchte Dokumente und Belegbuchungen des Jahres (für „ohne Zahlung“)
  const zielIds = new Set(ereignisse.flatMap((ev) => (ev.documentId === null ? [] : [ev.documentId])));
  const direktDokumentIds = new Set(ereignisse.filter((ev) => ev.documentId === null && ev.sourceType === "document").map((ev) => ev.sourceId));
  const jahresBelegIds = new Set(
    (
      await q
        .select({ sourceId: e.sourceId })
        .from(e)
        .innerJoin(l, eq(l.entryId, e.id))
        .where(and(eq(e.sourceType, "document"), gte(e.date, zeitraum.von), lt(e.date, naechstesJahr.von), inArray(l.account, KONTEN)))
    ).map((r) => r.sourceId),
  );
  const kandidaten = [...new Set([...zielIds, ...direktDokumentIds, ...jahresBelegIds])];
  const buchungenVonDoc = await dokumentBuchungen(kandidaten, q);
  const belegMetadaten = await belege(kandidaten, q);

  const sammler: Sammler = { kostenInJahr: [], ohneZahlungListe: [], offen: [], ohnePosition: [], quellen: new Map(), vorsteuerBetraege: [] };
  const bestand: Bestand = { ereignisse, zeilenVonEreignis, buchungenVonDoc, belegMetadaten, verrechnungBetrag };
  const hatEreignis = new Set<string>();
  const direktAlsDokument = new Set<string>();
  zielBelege(sammler, bestand, zielIds, hatEreignis);
  direktBuchungen(sammler, bestand, direktAlsDokument);
  ohneZahlungBelege(sammler, bestand, jahresBelegIds, hatEreignis, direktAlsDokument);

  return {
    kosten: sammler.kostenInJahr,
    ohneZahlung: sammler.ohneZahlungListe,
    quellen: [...sammler.quellen.values()],
    offen: sammler.offen,
    ohnePosition: sammler.ohnePosition,
    vorsteuerAbziehbar: sammler.vorsteuerBetraege.reduce((summe, betrag) => summe + betrag, 0),
  };
}
