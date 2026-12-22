import { formatEuro } from "./money.ts";
import {
  belegReferenz,
  jahrVon,
  MONATE,
  monatVon,
  PAUSCHALE_SATZ,
  summenVon,
  TRENNSATZ,
  verzeichnis,
  zeitraumText,
  type AufstellungBeleg,
  type AufstellungEingabe,
  type AufstellungFlaeche,
  type AufstellungHalbjahr,
  type AufstellungKostenzeile,
  type AufstellungMonat,
  type AufstellungPauschale,
  type AufstellungSummen,
  type AufstellungZeile,
  type ArbeitszimmerAufstellung,
} from "./arbeitszimmer-aufstellung-teile.ts";

/*
 * Jahresaufstellung des häuslichen Arbeitszimmers (#2934, #3538, docs/pauschalen.md): ein Blatt für den Steuerberater, das
 * zeigt, wie sich die Aufwendungen zusammensetzen. Es rechnet nichts nach — die Beträge kommen je Buchungszeile aus dem
 * Journal, die Fläche aus `document_splits.allocation` der Entnahme (docs/adr/positionen-allocation.md). Pauschale und
 * tatsächliche Kosten stehen „anstelle“ voneinander (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 3 EStG), das Wahlrecht gilt fürs Jahr
 * (BMF v. 15.8.2023, BStBl I S. 1551, Rn. 1). Deshalb zwei getrennte Wege und keine Gesamtsumme über beide Wege: Diese
 * Rückgabe addiert sie nicht, und die Vorlage setzt nur, was hier steht.
 *
 * Das Blatt hat drei Teile (#3538): Seite 1 mit Kopf, betriebenem Anteil, Abzugsmethode, Jahresübersicht nach Kostenart,
 * Belegverzeichnis und Umfang; danach je ein Halbjahr (Januar bis Juni, Juli bis Dezember) mit Monatssummen. Die Spalten je
 * Zeile sind Betr. netto, USt betr., Betr. brutto, Privat brutto und Gesamt; `betrieblich` bleibt der Betrag der Zeile,
 * dessen Summe die tatsächlichen Aufwendungen ergibt und ohne EÜR-Figur den Wert von `e6003101` bildet. `e6003101`
 * trägt die Zeile E6003101 der Anlage EÜR (ohne Jahrespauschale) für die Zeile unter der Jahresübersicht: ab 2024 die
 * tatsächlichen Aufwendungen, für 2023 samt der verbleibenden Tagespauschale, die dort mitgezählt wird; bei einer
 * Ratenzahlung über die Jahresgrenze kann sie um einen Cent von der Summe `betrieblich` abweichen (#3624). Bezugsbasis
 * der Zeilen ist das wirksame Zahlungsdatum
 * (§ 11 Abs. 2 EStG); Belege ohne Zahlung stehen ohne Datum im Block „Ohne Zahlung“ und zählen in keine Summe.
 */

export type {
  AufstellungBeleg,
  AufstellungBelegQuelle,
  AufstellungEingabe,
  AufstellungFlaeche,
  AufstellungHalbjahr,
  AufstellungKostenzeile,
  AufstellungMonat,
  AufstellungPauschale,
  AufstellungSummen,
  AufstellungZeile,
  ArbeitszimmerAufstellung,
} from "./arbeitszimmer-aufstellung-teile.ts";
export { belegKennung, belegKurztext, belegReferenz, flaecheWorte, TRENNSATZ, zeitraumText } from "./arbeitszimmer-aufstellung-teile.ts";

/** Monate eines Halbjahres mit ihren Zeilen und Summen; Monate ohne Zeile fehlen, das leere Halbjahr bleibt leer */
function halbjahr(vonMonat: number, bisMonat: number, zeilen: readonly AufstellungKostenzeile[]): AufstellungHalbjahr {
  const titel = zeitraumText({ von: vonMonat, bis: bisMonat });
  const monate: AufstellungMonat[] = [];
  for (const m of Array.from({ length: bisMonat - vonMonat + 1 }, (_, i) => vonMonat + i)) {
    const desMonats = zeilen.filter((z) => z.datum !== null && monatVon(z.datum) === m);
    if (desMonats.length === 0) continue;
    monate.push({ monat: m, name: MONATE[m - 1]!, zeilen: desMonats, summe: summenVon(desMonats) });
  }
  return { titel, monate, summe: summenVon(monate.flatMap((x) => x.zeilen)) };
}

/** Eine Zeile des Jahres als Druckzeile mit Kennung und Referenz aus dem Belegverzeichnis; ohne Quelle gilt ein leerer Ersatz */
function alsKostenzeile(vonQuelle: ReadonlyMap<string, AufstellungBeleg>, z: AufstellungZeile): AufstellungKostenzeile {
  const beleg = vonQuelle.get(z.beleg);
  return {
    belegId: beleg?.id ?? "A",
    bezeichnung: z.bezeichnung,
    referenz:
      beleg?.referenz ??
      belegReferenz(
        {
          id: z.beleg,
          quelldokument: z.beleg,
          rechnungsnummer: null,
          dateiname: null,
          belegdatum: null,
          lieferant: null,
          vorlagenname: null,
          beschreibung: null,
          dokumentId: null,
        },
        z.datum,
      ),
    datum: z.datum,
    netto: z.netto,
    steuer: z.steuer,
    brutto: z.brutto,
    betrieblich: z.betrieblich,
    privat: z.privat,
    konto: z.konto,
    zeile: z.zeile,
    flaeche: z.flaeche,
  };
}

/** Flächen der Zeilen des Jahres, sortiert nach dem ersten Monat wie früher die Abschnitte */
function flaechenAus(zeilen: readonly AufstellungKostenzeile[]): { flaeche: AufstellungFlaeche; von: number; bis: number }[] {
  const jeFlaeche = new Map<string, { flaeche: AufstellungFlaeche; von: number; bis: number }>();
  for (const z of zeilen) {
    if (z.flaeche === null) continue;
    const key = `${z.flaeche.arbeitszimmer}|${z.flaeche.wohnung}`;
    const monat = z.datum ? monatVon(z.datum) : 0;
    const vorhanden = jeFlaeche.get(key);
    if (vorhanden) {
      if (monat >= 1) {
        vorhanden.von = Math.min(vorhanden.von, monat);
        vorhanden.bis = Math.max(vorhanden.bis, monat);
      }
    } else {
      jeFlaeche.set(key, { flaeche: z.flaeche, von: Math.max(monat, 1), bis: monat >= 1 ? monat : 12 });
    }
  }
  return [...jeFlaeche.entries()].sort(([ka, a], [kb, b]) => a.von - b.von || a.bis - b.bis || ka.localeCompare(kb)).map(([, wert]) => wert);
}

/**
 * Sachliche Rangfolge der Kostenarten in der Jahresübersicht (#3622): Miete, Betriebskosten/Heizung, Gutschrift
 * Betriebskosten und Heizung (dann Nachzahlung Betriebskosten und Heizung; alte Bezeichnungen mit „Nebenkosten“ fallen
 * in denselben Rang), Strom (Abschlag, Nachzahlung, Gutschrift), Wasser (Frischwasser, Gutschrift Frischwasser, Abwasser,
 * Gutschrift Abwasser), danach die übrigen alphabetisch. Innerhalb eines Rangs sortiert die Bezeichnung.
 */
function rangDerKostenart(buchung: string): number {
  const text = buchung.toLowerCase();
  const gutschrift = text.includes("gutschrift");
  const nachzahlung = text.includes("nachzahlung");
  if (text.includes("strom")) {
    if (gutschrift) return 43;
    if (nachzahlung) return 42;
    return text.includes("abschlag") ? 40 : 41;
  }
  if (text.includes("wasser")) {
    const abwasser = text.includes("abwasser");
    if (gutschrift) return abwasser ? 53 : 51;
    return abwasser ? 52 : 50;
  }
  if (text.includes("miete")) return 10;
  if (text.includes("betriebskosten") || text.includes("heizung") || text.includes("nebenkosten")) {
    if (gutschrift) return 30;
    if (nachzahlung) return 31;
    return 20;
  }
  return 90;
}

/** Jahresübersicht nach Kostenart: Gruppierung nach Bezeichnung, sachlich sortiert (#3622) */
function uebersichtAus(zeilen: readonly AufstellungKostenzeile[]): { buchung: string; summe: AufstellungSummen }[] {
  const uebersicht = new Map<string, AufstellungKostenzeile[]>();
  for (const z of zeilen) {
    const liste = uebersicht.get(z.bezeichnung) ?? [];
    liste.push(z);
    uebersicht.set(z.bezeichnung, liste);
  }
  return [...uebersicht.entries()]
    .map(([buchung, desBelegs]) => ({ buchung, summe: summenVon(desBelegs) }))
    .sort((a, b) => rangDerKostenart(a.buchung) - rangDerKostenart(b.buchung) || a.buchung.localeCompare(b.buchung, "de"));
}

/**
 * #3523, #3573 Abzugsmethode: Ein Kasten, der tatsächliche Kosten und Jahrespauschale nebeneinander behauptet, steht nicht
 * mehr über den Blöcken — die Pauschale wird erst gezeigt, wenn sie gebucht ist, und dann trägt der Pauschale-Block sie.
 * Vor 2023 trägt der Hinweis unten den Grund. Sind beide gebucht (gesperrter Fehlerfall), steht hier der Trenn-Satz.
 */
function abzugsmethodeHinweis(jahr: number, gebuchtePauschale: AufstellungPauschale | null, hatKosten: boolean): string | null {
  if (gebuchtePauschale && hatKosten) return TRENNSATZ;
  if (jahr < 2023) return null;
  if (gebuchtePauschale) {
    return `Gewählte Abzugsmethode für ${jahr}: Jahrespauschale nach § 4 Abs. 5 Satz 1 Nr. 6b EStG; tatsächliche Aufwendungen werden nicht angesetzt.`;
  }
  if (hatKosten) {
    return `Gewählte Abzugsmethode für ${jahr}: Tatsächliche Aufwendungen gemäß § 4 Abs. 5 Satz 1 Nr. 6b EStG. Die Jahrespauschale wird nicht in Anspruch genommen.`;
  }
  return null;
}

/** Hinweis auf Zeilen mit Zahlungsdatum außerhalb des Jahres, sonst null */
function ausserhalbHinweis(jahr: number, ausserhalb: readonly AufstellungKostenzeile[]): string | null {
  if (ausserhalb.length === 0) return null;
  const jahre = [...new Set(ausserhalb.map((z) => jahrVon(z.datum!)))].sort((a, b) => a - b);
  return (
    `Aufwendungen mit Zahlungsdatum in ${jahre.join(", ")} stehen in einem eigenen Block: Sie liegen außerhalb des Jahres ${jahr} und gehören nicht in dessen Halbjahre. ` +
    "In die Zeile E6003101 gehören nur Aufwendungen des Jahres; Zahlungsdatum und Jahr prüfen."
  );
}

/**
 * Hinweis auf Belege ohne Zahlung mit Kennung, Referenz und Betrag, sonst null. Je Beleg einmal; das Datum der Belegbuchung
 * steht bewusst nicht dabei (die Belege haben kein Zahlungsdatum, und die Belegbuchung ist keine Zahlung nach § 11 Abs. 2 EStG).
 */
function ohneZahlungHinweis(zeilen: readonly AufstellungKostenzeile[]): string | null {
  if (zeilen.length === 0) return null;
  const jeBeleg = new Map<string, { referenz: string; betrag: number }>();
  for (const z of zeilen) {
    const vorhanden = jeBeleg.get(z.belegId);
    if (vorhanden) vorhanden.betrag += z.betrieblich;
    else jeBeleg.set(z.belegId, { referenz: z.referenz, betrag: z.betrieblich });
  }
  const teile = [...jeBeleg.entries()].map(([id, w]) => `${id} (${w.referenz}) über ${formatEuro(Math.abs(w.betrag))}`);
  return `Ohne Zahlung gebucht: ${teile.join(", ")}. Diese Belege stehen ohne Datum im Block „Ohne Zahlung“ und zählen in keine Summe dieses Blattes: Nach § 11 Abs. 2 EStG zählen Aufwendungen erst mit der Zahlung.`;
}

/** Die Hinweise des Blattes in fester Reihenfolge: Abzugsmethode, dann die immer geltenden Sätze, dann die Fälle des Jahres */
function hinweiseSammeln(
  jahr: number,
  pauschale: AufstellungPauschale | null,
  gebuchtePauschale: AufstellungPauschale | null,
  hatKosten: boolean,
  ohneZahlung: readonly AufstellungKostenzeile[],
  ausserhalb: readonly AufstellungKostenzeile[],
  geschaeftsraummiete: boolean,
): string[] {
  const hinweise: string[] = [];
  const methode = abzugsmethodeHinweis(jahr, gebuchtePauschale, hatKosten);
  if (methode) hinweise.push(methode);
  // #3591: nur wenn es im Jahr tatsächlich Buchungen auf E6003201 gibt; sonst sagt der Satz nichts aus
  if (geschaeftsraummiete)
    hinweise.push(
      "Ein Anteil, der als Miete für Geschäftsräume gebucht ist, steht in der Zeile E6003201 und deshalb nicht auf diesem Blatt: Hier stehen nur Aufwendungen der Kategorie Häusliches Arbeitszimmer.",
    );
  // Der Satz, der die fehlende Handeingabe ersetzte (#3000), ist mit #3583 entfallen: Er erklärte das Datenmodell statt der Aufstellung
  // Die Jahrespauschale gibt es erst ab 2023; ohne den Satz sucht man in einem älteren Jahr vergeblich nach ihr
  if (jahr < 2023 && pauschale === null)
    hinweise.push(`Die Jahrespauschale gibt es erst ab 2023. Für ${jahr} zeigt das Blatt deshalb nur die tatsächlichen Aufwendungen.`);
  const ausHinweis = ausserhalbHinweis(jahr, ausserhalb);
  if (ausHinweis) hinweise.push(ausHinweis);
  // Eine Pauschale über 0,00 € ist keine: Sie stünde als Zeile über null Euro mit dem vollen Gesetzestext auf dem Blatt.
  if (pauschale !== null && gebuchtePauschale === null)
    hinweise.push(
      `Für ${jahr} ist keine Jahrespauschale über 0,00 € gebucht: Ohne Betrag steht sie nicht auf diesem Blatt, und in die Zeile E6003101 gehören die tatsächlichen Kosten.`,
    );
  if (!hatKosten)
    hinweise.push(
      "Für das Arbeitszimmer sind in diesem Jahr keine Aufwendungen gebucht. Steht der Anteil noch in der Zeile der Miete, gehört er nicht hierher.",
    );
  const ohneHinweis = ohneZahlungHinweis(ohneZahlung);
  if (ohneHinweis) hinweise.push(ohneHinweis);
  return hinweise;
}

/**
 * Die Aufstellung eines Jahres (#3538): Kopf, Zusammenfassung, Konten, Flächen, zwei Halbjahre mit Monatssummen,
 * Jahresübersicht nach Kostenart, Belegverzeichnis, Pauschale und Hinweise. Die globale Summe ist `zusammenfassung` über die
 * Zeilen des Jahres; die Pauschale wird nicht dazu addiert.
 */
export function arbeitszimmerAufstellung(eingabe: AufstellungEingabe): ArbeitszimmerAufstellung {
  const { jahr, pauschale } = eingabe;
  const alle = [...eingabe.kosten, ...eingabe.ohneZahlung];
  // Eine Zeile, deren wirksames Datum nicht im Jahr des Blattes liegt, gehört nicht in dessen Halbjahre, sondern in einen
  // eigenen Block; Belege ohne Zahlungsdatum tragen `datum === null`.
  const imJahrRoh = alle.filter((z) => z.datum !== null && jahrVon(z.datum) === jahr);
  const ausserhalbRoh = alle.filter((z) => z.datum !== null && jahrVon(z.datum) !== jahr);
  const ohneZahlungRoh = alle.filter((z) => z.datum === null);
  // Belegverzeichnis über alle Zeilen, die auf das Blatt kommen; datierte Zeilen nach Datum vor undatierten („Ohne Zahlung“)
  const sortiert = [...alle].sort((a, b) => {
    if (a.datum === null && b.datum === null) return 0;
    if (a.datum === null) return 1;
    if (b.datum === null) return -1;
    return a.datum.localeCompare(b.datum);
  });
  const { belege, vonQuelle } = verzeichnis(
    eingabe.belege,
    sortiert.map((z, index) => ({ quelle: z.beleg, datum: z.datum, index })),
  );
  const alsZeile = (z: AufstellungZeile) => alsKostenzeile(vonQuelle, z);
  const imJahr = imJahrRoh.map(alsZeile);
  const ausserhalb = ausserhalbRoh.map(alsZeile);
  const ohneZahlung = ohneZahlungRoh.map(alsZeile);
  // Formfehler nicht möglich: Die Reihenfolge imJahr folgt der Datumsreihenfolge der Eingabe (stabil sortiert)
  const sortiertNachDatum = (zeilen: readonly AufstellungKostenzeile[]): AufstellungKostenzeile[] =>
    [...zeilen].sort((a, b) => (a.datum ?? "").localeCompare(b.datum ?? ""));
  const imJahrSortiert = sortiertNachDatum(imJahr);
  const zusammenfassung = { ...summenVon(imJahrSortiert), vorsteuerAbziehbar: eingabe.vorsteuerAbziehbar };
  const daten = imJahrSortiert.map((z) => z.datum!).sort((a, b) => a.localeCompare(b));
  const von = daten[0] ?? null;
  const bis = daten[daten.length - 1] ?? null;
  const vonMonat = von ? monatVon(von) : 0;
  const bisMonat = bis ? monatVon(bis) : 0;
  const zeitraum = von && bis && vonMonat >= 1 && bisMonat >= 1 ? `${zeitraumText({ von: vonMonat, bis: bisMonat })} ${jahr}` : null;
  const konten = [...new Set(imJahrSortiert.map((z) => z.konto))].sort();
  const flaechen = flaechenAus(imJahrSortiert);
  const zeilenOhneFlaeche = imJahrSortiert.filter((z) => z.flaeche === null).length;
  const jahresuebersicht = uebersichtAus(imJahrSortiert);
  // #3624: Die Zeile unter der Jahresübersicht nennt die Zeile E6003101 der Anlage EÜR (ohne Jahrespauschale; der Server
  // reicht `euerFigurenFuerXml` durch, für 2023 samt verbleibender Tagespauschale); ohne EÜR-Figur die Summe `betrieblich`
  const tatsaechlichSumme = imJahrSortiert.reduce((summe, z) => summe + z.betrieblich, 0);
  const e6003101 = eingabe.euerArbeitszimmer === undefined ? tatsaechlichSumme : eingabe.euerArbeitszimmer - (eingabe.euerJahrespauschale ?? 0);
  const gebuchtePauschale = pauschale && pauschale.betrag > 0 ? pauschale : null;
  const hatKosten = imJahr.length + ohneZahlung.length > 0;
  const hinweise = hinweiseSammeln(jahr, pauschale, gebuchtePauschale, hatKosten, ohneZahlung, ausserhalb, eingabe.geschaeftsraummiete === true);
  const ausserhalbBlock = ausserhalb.length > 0 ? { titel: `Außerhalb des Jahres ${jahr}`, zeilen: sortiertNachDatum(ausserhalb) } : null;
  // #3576, #3579 Kopfzahlen: Quelldokumente aus dem Verzeichnis (je Quelldatei eines); Buchungsvorgänge sind die eindeutigen
  // Belege der Zeilen (je Monatsausprägung eines Dauerbelegs einer); Buchungspositionen sind alle Zeilen auf dem Blatt
  const buchungsvorgaenge = new Set(alle.map((z) => z.beleg)).size;
  return {
    kopf: {
      jahr,
      titel: `Jahresaufstellung Arbeitszimmer ${jahr}`,
      zeilen: imJahr.length,
      von,
      bis,
      zeitraum,
      quelldokumente: belege.length,
      buchungsvorgaenge,
      buchungspositionen: alle.length,
    },
    zusammenfassung,
    konten,
    flaechen,
    zeilenOhneFlaeche,
    halbjahre: [halbjahr(1, 6, imJahrSortiert), halbjahr(7, 12, imJahrSortiert)],
    ausserhalb: ausserhalbBlock,
    ohneZahlung,
    jahresuebersicht,
    belege,
    e6003101,
    pauschale: gebuchtePauschale ? { ...gebuchtePauschale, satz: PAUSCHALE_SATZ } : null,
    hinweise,
  };
}
