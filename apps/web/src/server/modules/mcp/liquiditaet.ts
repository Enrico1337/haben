import {
  HORIZONT_KEYS,
  HORIZONTE,
  LIQUIDITAET_QUELLEN,
  SICHERHEITEN,
  STANDARD_HORIZONT,
  quellePfad,
  unterschreitungText,
  type Horizont,
  type LiquiditaetsPosten,
  type Stand,
} from "@haben/core";
import { z } from "zod";
import { ALTER_KONTOSTAND_TAGE, berichtUnterschreitung, liquiditaetsvorschau, type Kontostand } from "../liquiditaet/index.ts";
import { limitSchema, offsetSchema, seite } from "./seite.ts";
import { euro } from "./werkzeug.ts";

/*
 * Werkzeug liquiditaet (#1381): die Liquiditätsvorschau der Seite Auswertungen › Liquidität mit denselben Schaltern, dazu
 * die Warnung vor dem Mindestbestand im gewählten Horizont wie der Hinweis der Seite. Je Konto nur Name, Stand und Tag des
 * Stands, keine IBAN; Lohn steht ohne Namen als Summe je Zahltag (core/liquiditaet-lohn.ts). Jeder Posten verlinkt seine
 * Quelle wie die Seite (`quellePfad`).
 */

export const liquiditaetInput = {
  horizont: z
    .enum(HORIZONT_KEYS)
    .default(STANDARD_HORIZONT)
    .describe(`Wie weit voraus: ${HORIZONT_KEYS.map((h) => `${h} = ${HORIZONTE[h].label}`).join(", ")} (Standard ${STANDARD_HORIZONT})`),
  ueberfaellige: z.boolean().default(true).describe("Überfällige Forderungen einrechnen (Standard true), wie der Schalter der Seite"),
  skonto: z
    .boolean()
    .default(false)
    .describe("Verbindlichkeiten zum Skonto-Termin, um das Skonto gekürzt (Standard false), wie der Schalter der Seite; Skonto nur aus E-Rechnungen"),
  limit: limitSchema,
  offset: offsetSchema,
};

const OHNE_KONTOSTAND = "Für kein Konto im Startwert ist ein Kontostand bekannt: Die Vorschau beginnt bei 0 € und warnt nicht vor dem Mindestbestand.";

const stand = (s: Stand) => ({ datum: s.datum, stand: euro(s.stand) });

/** Posten mit lesbarer Quelle, Link und Sicherheit; exportiert für den Test des Vermerks „privat“ */
export function postenAusgabe(p: LiquiditaetsPosten, link: (path: string) => string) {
  return {
    datum: p.datum,
    betrag: euro(p.betrag),
    richtung: p.richtung === "ein" ? "eingang" : "ausgang",
    text: p.text,
    quelle: { art: LIQUIDITAET_QUELLEN[p.quelle.art], id: p.quelle.id || null },
    sicherheit: SICHERHEITEN[p.sicherheit],
    ueberfaellig: p.ueberfaellig === true,
    ...(p.faellig ? { faellig: p.faellig } : {}),
    // Der Termin „datum“ ist der erwartete Zahltag; hier steht dazu die Fälligkeit und was der Kunde im Schnitt später zahlt (#2759)
    ...(p.zahlungsverhalten ? { zahlungsverhalten: { faelligkeit: p.zahlungsverhalten.faellig, tageNachFaelligkeit: p.zahlungsverhalten.tage } } : {}),
    // Zum Skonto-Termin: „betrag“ ist schon um den Abzug gekürzt
    ...(p.skonto ? { skonto: { faelligkeit: p.skonto.faellig, prozent: p.skonto.prozent / 100, abzug: euro(p.skonto.abzug) } } : {}),
    privat: p.privat === true,
    link: link(quellePfad(p.quelle)),
  };
}

/**
 * Warnung zum Konto, wie der Hinweis oben auf der Seite: ohne Stand fehlt es im Startwert (eine Rücklage in der Rücklage),
 * ein alter Stand macht ihn unsicher
 */
function kontoWarnung(k: Kontostand): string | null {
  if (k.stand === null) return `Kein Kontostand bekannt; das Konto fehlt ${k.zweck === "ruecklage" ? "in der Rücklage" : "im Startwert"}.`;
  if (k.alt && k.datum) return `Kontostand vom ${k.datum}, älter als ${ALTER_KONTOSTAND_TAGE} Tage.`;
  return null;
}

function konto(k: Kontostand) {
  const warnung = kontoWarnung(k);
  return {
    name: k.name,
    zweck: k.zweck,
    imStartwert: k.zweck !== "ruecklage",
    stand: k.stand === null ? null : euro(k.stand),
    datum: k.datum,
    offeneUmsaetze: k.offeneUmsaetze,
    ...(warnung ? { warnung } : {}),
  };
}

/** Pfad der Seite mit denselben Schaltern; Standardwerte bleiben aus der Adresse wie auf der Seite */
function pfad(horizont: Horizont, ueberfaellige: boolean, skonto: boolean): string {
  const suche = new URLSearchParams();
  if (horizont !== STANDARD_HORIZONT) suche.set("horizont", horizont);
  if (!ueberfaellige) suche.set("ueberfaellige", "false");
  if (skonto) suche.set("skonto", "true");
  const query = suche.toString();
  return `/auswertungen/liquiditaet${query ? `?${query}` : ""}`;
}

export async function liquiditaet(
  { horizont, ueberfaellige, skonto, limit, offset }: { horizont: Horizont; ueberfaellige: boolean; skonto: boolean; limit: number; offset: number },
  today: string,
  link: (path: string) => string,
) {
  const bericht = await liquiditaetsvorschau(today, horizont, { ueberfaellige, skonto });
  const { vorschau, konten, mindestbestand } = bericht;
  const w = berichtUnterschreitung(bericht);
  const { eintraege, ...blatt } = seite(
    vorschau.zeitraeume.flatMap((z) => z.posten),
    limit,
    offset,
  );
  return {
    heute: vorschau.heute,
    bis: vorschau.bis,
    horizont,
    ueberfaelligeForderungen: ueberfaellige,
    skonto,
    zusammenfassung: {
      start: euro(vorschau.start),
      ende: euro(vorschau.ende),
      tiefpunkt: stand(vorschau.tiefpunkt),
      eingaenge: euro(vorschau.eingaenge),
      ausgaenge: euro(vorschau.ausgaenge),
      ruecklage: euro(konten.ruecklage),
    },
    mindestbestand:
      mindestbestand === null
        ? null
        : {
            betrag: euro(mindestbestand),
            unterschritten: w
              ? { datum: w.datum, stand: euro(w.stand), fehlt: euro(w.fehlt), text: `${Object.values(unterschreitungText(w)).join(". ")}.` }
              : null,
          },
    hinweise: [...(konten.bekannt ? [] : [OHNE_KONTOSTAND]), ...bericht.hinweise],
    konten: konten.konten.map(konto),
    zeitraeume: vorschau.zeitraeume.map((z) => ({
      von: z.von,
      bis: z.bis,
      anfang: euro(z.anfang),
      eingaenge: euro(z.eingaenge),
      ausgaenge: euro(z.ausgaenge),
      ende: euro(z.ende),
      tiefpunkt: stand(z.tiefpunkt),
      anzahlPosten: z.posten.length,
    })),
    ...blatt,
    posten: eintraege.map((p) => postenAusgabe(p, link)),
    link: link(pfad(horizont, ueberfaellige, skonto)),
  };
}
