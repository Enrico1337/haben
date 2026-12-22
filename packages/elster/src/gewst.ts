import type { Cents } from "@haben/core";
import { checkEnvelope, envelope, render, vorsatz, type Envelope, type XmlNode } from "./erklaerung.ts";
import { ElsterEingabeError, wholeEuros } from "./xml.ts";

/**
 * Gewerbesteuererklärung (E20, Unterfallart 20) einer GbR, GmbH oder UG mit Hauptvordruck GewSt 1 A: ein Unternehmen mit
 * einer einzigen Betriebsstätte, ohne Organschaft, ohne Beteiligungen an Personengesellschaften und als einzige Kürzung ab 2025 die Grundsteuer.
 * Feldkennungen, Kontexte und Reihenfolge aus der Jahresdokumentation E20 und dem Schema E20 für 2024 und 2025
 * (ERiC 45.2.6.0, Dokumentation/Datenarten/ElsterErklaerung/GewSt).
 */

/** Jahre, deren Schema Haben kennt und mit ERiC geprüft hat */
export const GEWST_JAHRE = [2024, 2025] as const;

/** Schlüssel RECHTSFORM_GEWERBESTEUER_V2: 270 GbR, 271 eingetragene GbR, 350 GmbH, 370 UG (haftungsbeschränkt) */
const RECHTSFORM = { gbr: "270", egbr: "271", gmbh: "350", ug: "370" } as const;

export interface GewStXmlInput extends Omit<Envelope, "datenArt"> {
  rechtsform: keyof typeof RECHTSFORM;
  /** Gegenstand des Unternehmens (Zeile 4) */
  gegenstand: string;
  /** Einzige Betriebsstätte (Zeilen 31, 32) */
  betriebsstaette: { plz: string; ort: string };
  /** Gewinn aus Gewerbebetrieb (Zeile 39), negativ bei Verlust */
  gewinn: Cents;
  /**
   * § 8 Nr. 1 GewStG in voller Höhe; den Hinzurechnungsbetrag ermittelt das Finanzamt (Zeilen 50 bis 56). Renten und
   * dauernde Lasten (Buchst. b) stehen in Zeile 51, Anteile typisch stiller Gesellschafter (Buchst. c) mit Vorzeichen in
   * Zeile 52. Elektrofahrzeuge und Fahrräder nach Buchst. d Satz 2 stehen in Zeile 54, übrige bewegliche Wirtschaftsgüter in Zeile 53.
   */
  hinzurechnungen: { zinsen: Cents; renten: Cents; stilleGesellschafter: Cents; beweglich: Cents; elektro: Cents; unbeweglich: Cents; rechte: Cents };
  /** Darin enthaltene Vergütungen nach § 50a Abs. 1 Nr. 3 EStG an beschränkt Steuerpflichtige (Zeile 57); nur mit Rechten */
  rechteBeschraenktStpfl: Cents;
  /** Als Betriebsausgabe erfasste Grundsteuer (ab 2025, Zeile 87) */
  grundsteuer?: Cents;
  /** Zum Schluss des Vorjahres festgestellter vortragsfähiger Gewerbeverlust (Zeile 148) */
  verlustvortrag: Cents;
}

/** Ganze Euro, leer bei 0 (das Feld entfällt dann) */
const euro = (cents: Cents): string | undefined => (Math.trunc(cents / 100) === 0 ? undefined : wholeEuros(cents));

// GewSt 1 A, Allgemeines: Grundsteuer und Verlustvortrag mindern den Gewerbeertrag. Bei Centbeträgen aufrunden.
const abzug = (cents: Cents): string | undefined => (cents ? String(Math.ceil(cents / 100)) : undefined);

export function buildGewStXml(input: GewStXmlInput): string {
  const envelopeInput: Envelope = { ...input, datenArt: "GewSt" };
  checkEnvelope(envelopeInput);
  if (!(GEWST_JAHRE as readonly number[]).includes(input.year)) {
    throw new ElsterEingabeError(`Die Gewerbesteuererklärung sendet Haben für ${GEWST_JAHRE.join(" und ")}, nicht für ${input.year}.`);
  }
  if (!input.gegenstand.trim()) throw new ElsterEingabeError("Der Gegenstand des Unternehmens fehlt.");
  if (input.grundsteuer && input.year < 2025) throw new ElsterEingabeError("Die Kürzung um die Grundsteuer gibt es erst ab 2025.");
  const h = input.hinzurechnungen;
  // GewSt 1 A, Allgemeines: zugunsten des Steuerpflichtigen auf ganze Euro runden. Bei Zeile 52 senkt der kleinere Wert die Bemessungsgrundlage.
  // https://www.elster.de/eportal/helpGlobal?themaGlobal=help_gewst_ufa_20_2025
  const stilleGesellschafterEuro = Math.floor(h.stilleGesellschafter / 100);
  const gewst: XmlNode = [
    "GewSt1A",
    [
      [
        "Allgemein",
        [
          ["E4000101", input.absender.name],
          ["E4000201", input.gegenstand.trim()],
        ],
      ],
      ["Rechtsform", [["E4000501", RECHTSFORM[input.rechtsform]]]],
      [
        "Ang_Gew_Betr",
        [
          [
            "Betr_St",
            [
              // Betriebsstätten nicht in mehreren Gemeinden, nicht über mehrere erstreckt, nicht verlegt
              ["E4001506", "2"],
              ["E4001507", "2"],
              ["E4001102", "2"],
              ["E4001110", input.betriebsstaette.plz],
              ["E4001111", input.betriebsstaette.ort],
            ],
          ],
        ],
      ],
      // Der Gewinn steht auch bei 0 in der Erklärung
      ["Gewinn", [["E4001703", String(Math.floor(input.gewinn / 100))]]],
      [
        "Hinz",
        [
          [
            "P_8_Nr_1_Wj1",
            [
              ["E4003202", euro(h.zinsen)],
              ["E4003302", euro(h.renten)],
              ["E4003407", stilleGesellschafterEuro === 0 ? undefined : String(stilleGesellschafterEuro)],
              ["E4003502", euro(h.beweglich)],
              ["E4004402", euro(h.elektro)],
              ["E4003602", euro(h.unbeweglich)],
              ["E4003703", euro(h.rechte)],
              // ERiC verlangt beide Zeilen zusammen
              ["E4004103", euro(h.rechte) ? wholeEuros(input.rechteBeschraenktStpfl) : undefined],
            ],
          ],
        ],
      ],
      input.grundsteuer ? ["Kuerz", [["Ehw", [["E4008701", abzug(input.grundsteuer)]]]]] : null,
      ["VJ1_EZ", [["E4014801", abzug(input.verlustvortrag)]]],
    ],
  ];
  const e20 = [
    `<E20 xmlns="http://finkonsens.de/elster/elstererklaerung/gewst/e20/v${input.year}" version="${input.year}">`,
    ...render(gewst, "  "),
    ...render(vorsatz("20", envelopeInput), "  "),
    "</E20>",
  ];
  return envelope(envelopeInput, e20);
}
