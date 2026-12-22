import { join } from "node:path";
import { type ArbeitszimmerAufstellung, type AufstellungKostenzeile, formatHundredths, TRENNSATZ, zeitraumText } from "@haben/core";
import { formatDate } from "./format.ts";
import { compileWith, getCompiler, PACKAGE_DIR } from "./typst-compiler.ts";

/*
 * Jahresaufstellung des häuslichen Arbeitszimmers als PDF/A-3b (#2934, #3538). Die Zahlen und Texte kommen fertig aus
 * `arbeitszimmerAufstellung` in @haben/core; hier wird nur formatiert, templates/arbeitszimmer-aufstellung.typ setzt. Die
 * Vorlage rechnet nichts: Jede Summe auf dem Blatt ist die Summe, die die reine Funktion geliefert hat.
 */

/** Die Anschrift des Betriebs aus den Firmendaten (`company.strasse`, `company.plz`, `company.ort`), Leerteile entfallen */
export interface AufstellungFirma {
  name: string;
  strasse: string;
  plz: string;
  ort: string;
}

const MILLIMETER_ZEICHEN = "m²";

/** Quadratmeter mit zwei Nachkommastellen: 14.77 → „14,77“; die Kernfunktion liefert Meter, keine Tausendstel */
const qm = (meter: number) => formatHundredths(Math.round(meter * 100));

/** Anschriftzeile: „Beispielweg 12, 12345 Musterstadt“; fehlende Teile fallen weg, alle leer ergibt leer */
function anschriftText(firma: AufstellungFirma): string {
  const strasse = firma.strasse.trim();
  const ort = [firma.plz.trim(), firma.ort.trim()].filter((t) => t !== "").join(" ");
  return [strasse, ort].filter((t) => t !== "").join(", ");
}

/** Beschriftete Kopfzeile (#3621): leerer Wert lässt die ganze Zeile entfallen, auch die Beschriftung */
const kopfZeile = (label: string, wert: string): string => (wert === "" ? "" : `${label}: ${wert}`);

/** Eine Fläche in Worten: „Arbeitszimmer 15,00 m² / Wohnung 75,00 m²“ */
const flaecheWorte = (flaeche: NonNullable<AufstellungKostenzeile["flaeche"]>): string =>
  `Arbeitszimmer ${qm(flaeche.arbeitszimmer)} ${MILLIMETER_ZEICHEN} / Wohnung ${qm(flaeche.wohnung)} ${MILLIMETER_ZEICHEN}`;

/** Flächenangaben im Band: je Fläche eine Zeile mit Anteil und Zeitraum, dazu Zeilen ohne Fläche */
function flaechenZeilen(a: ArbeitszimmerAufstellung): string[] {
  const zeilen = a.flaechen.map((f) => {
    const basis = `${flaecheWorte(f.flaeche)} · Flächenanteil ${formatHundredths(f.flaeche.prozent)} %`;
    return a.flaechen.length > 1 ? `${basis} · ${zeitraumText({ von: f.von, bis: f.bis })}` : basis;
  });
  if (a.zeilenOhneFlaeche > 0) zeilen.push(`${a.zeilenOhneFlaeche} ${a.zeilenOhneFlaeche === 1 ? "Buchung" : "Buchungen"} ohne Fläche`);
  return zeilen;
}

/** Zahl mit Einzahl und Mehrzahl: „1 Quelldokument“, „2 Quelldokumente“ */
const anzahl = (n: number, eins: string, viele: string): string => `${n} ${n === 1 ? eins : viele}`;

/**
 * Kopfzeile (#3576): Zeitraum und drei Zahlen statt der alten Zeilenzahl — Quelldokumente, Buchungsvorgänge,
 * Buchungspositionen. Ohne Zeilen bleibt sie leer; ein Jahr nur mit Pauschale hat keine.
 */
function kopfzeileText(a: ArbeitszimmerAufstellung): string {
  if (a.kopf.buchungspositionen === 0) return "";
  return [
    a.kopf.zeitraum ?? "",
    anzahl(a.kopf.quelldokumente, "Quelldokument", "Quelldokumente"),
    anzahl(a.kopf.buchungsvorgaenge, "Buchungsvorgang", "Buchungsvorgänge"),
    anzahl(a.kopf.buchungspositionen, "Buchungsposition", "Buchungspositionen"),
  ]
    .filter((t) => t !== "")
    .join(" · ");
}

/**
 * USt-Hinweis unter der Jahresübersicht (#3538, #3574, #3581, #3624): „USt betr.“ ist die Umsatzsteuer auf den
 * betrieblichen Anteil. Ob sie abziehbar ist, richtet sich nach § 15 UStG; weder die Buchung noch das Blatt entscheidet
 * darüber. Die Kontrollsumme der gebuchten Vorsteuerzeilen samt Klammer zum Mischbeleg ist mit #3624 entfallen; an
 * ihrer Stelle steht die Zeile zu E6003101 (siehe `e6003101ZeileText`). Die Spalte gibt es nur mit Zeilen, ein Jahr nur
 * mit Pauschale hat keinen Hinweis dazu (N1).
 */
function ustHinweisText(a: ArbeitszimmerAufstellung): string {
  if (a.kopf.zeilen === 0) return "";
  return "Die Spalte „USt betr.“ zeigt die Umsatzsteuer auf den betrieblichen Anteil. Ob sie abziehbar ist, richtet sich nach § 15 UStG.";
}

/**
 * Die Zeile unter der Jahresübersicht (#3624): der Betrag, den die Anlage EÜR in Kennzahl E6003101 führt
 * (`ArbeitszimmerAufstellung.e6003101`, ohne die Jahrespauschale): ab 2024 die tatsächlichen Aufwendungen, für 2023 samt
 * der verbleibenden Tagespauschale, die dort kein eigenes Feld hatte. Sie kann bei einer Ratenzahlung
 * über die Jahresgrenze um einen Cent von der Summe `betrieblich` der Zeilen abweichen; der Abgleich-Hinweis nennt
 * beide. Ist zusätzlich die Jahrespauschale gebucht (gesperrter Fehlerfall), trägt die Zeile nur die tatsächlichen
 * Aufwendungen und sagt das mit „ohne Jahrespauschale“; die Pauschale steht in ihrem eigenen Block. Ohne Vorsteuerabzug
 * ist der Betrag brutto (§ 9b Abs. 1 EStG). Ein Jahr ohne datierte Zeilen hat keine Jahresübersicht und damit auch
 * diese Zeile nicht.
 */
function e6003101ZeileText(a: ArbeitszimmerAufstellung): string {
  if (a.kopf.zeilen === 0) return "";
  const ohnePauschale = a.pauschale ? " (ohne Jahrespauschale)" : "";
  return `In Anlage EÜR, Kennzahl E6003101, berücksichtigte tatsächliche Aufwendungen${ohnePauschale}: ${formatHundredths(a.e6003101)} €`;
}

/** Eine Zeile der Tabellen mit fertig formatierten Beträgen */
function tabellenZeile(z: AufstellungKostenzeile) {
  return {
    datum: z.datum ? formatDate(z.datum) : "–",
    id: z.belegId,
    buchung: z.bezeichnung,
    netto: formatHundredths(z.netto),
    steuer: formatHundredths(z.steuer),
    brutto: formatHundredths(z.brutto),
    privat: formatHundredths(z.privat),
    gesamt: formatHundredths(z.brutto + z.privat),
  };
}

/** Summenzeile mit fertig formatierten Beträgen */
function summenZeile(s: { netto: number; steuer: number; brutto: number; privat: number; gesamt: number }) {
  return {
    netto: formatHundredths(s.netto),
    steuer: formatHundredths(s.steuer),
    brutto: formatHundredths(s.brutto),
    privat: formatHundredths(s.privat),
    gesamt: formatHundredths(s.gesamt),
  };
}

/** Druckfertige Texte für templates/arbeitszimmer-aufstellung.typ */
export function arbeitszimmerAufstellungPdfData(a: ArbeitszimmerAufstellung, firma: AufstellungFirma, stand: string) {
  const betrag = (cents: number) => formatHundredths(cents);
  const anschrift = anschriftText(firma);
  // #3621: Steuerpflichtiger und Anschrift des Betriebs stehen unter der Überschrift; die Anschrift nicht zusätzlich in der Kopfzeile
  const steuerpflichtiger = kopfZeile("Steuerpflichtiger", firma.name.trim());
  const anschriftDesBetriebs = kopfZeile("Anschrift des Betriebs", anschrift);
  const titel = "Häusliches Arbeitszimmer";
  const hatZeilen = a.kopf.zeilen > 0;
  // Abzugsmethode (#3523): eigener Satz, wenn vorhanden; sind beide Wege gebucht, trägt der Trenn-Satz die Einordnung
  const abzugsmethode = a.hinweise.find((h) => h.startsWith("Gewählte Abzugsmethode")) ?? "";
  const kontoZeile =
    a.konten.length === 1
      ? `Konto ${a.konten[0]} / Anlage EÜR E6003101`
      : a.konten.length > 1
        ? `Konten ${a.konten.join(", ")} / Anlage EÜR E6003101`
        : "Anlage EÜR E6003101";
  const objektzeile = kopfzeileText(a);
  const ustHinweis = ustHinweisText(a);

  const halbjahre = hatZeilen
    ? a.halbjahre.map((h) => ({
        titel: h.titel,
        leer: h.monate.length === 0,
        monate: h.monate.map((m) => ({
          name: m.name,
          zeilen: m.zeilen.map(tabellenZeile),
          summe: summenZeile(m.summe),
        })),
        summe: summenZeile(h.summe),
      }))
    : [];

  return {
    docTitle: `${a.kopf.titel} ${firma.name}`.trim(),
    kopfLinks: `${a.kopf.titel} / EÜR ${a.kopf.jahr}`,
    standText: `Stand ${formatDate(stand)}`,
    title: titel,
    steuerpflichtiger,
    anschriftDesBetriebs,
    objektzeile,
    firma: firma.name,
    // #3573: Der Trenn-Satz steht nur im gesperrten Fehlerfall über den Blöcken; die Jahrespauschale wird erst gezeigt,
    // wenn sie gebucht ist, und dann trägt der Pauschale-Block sie
    leitung: a.hinweise.includes(TRENNSATZ) ? TRENNSATZ : "",
    betrieblicherAnteil: hatZeilen
      ? {
          titel: "BETRIEBLICHER ANTEIL NETTO",
          betrag: betrag(a.zusammenfassung.netto),
          flaechen: flaechenZeilen(a),
        }
      : null,
    abzugsmethode,
    kontoZeile,
    jahresuebersicht: hatZeilen
      ? {
          titel: "Jahresübersicht nach Kostenart",
          zeilen: a.jahresuebersicht.map((j) => ({ kostenart: j.buchung, ...summenZeile(j.summe) })),
          summe: { kostenart: "Summe in Euro", ...summenZeile(a.zusammenfassung) },
        }
      : null,
    e6003101Zeile: e6003101ZeileText(a),
    ustHinweis,
    belegverzeichnis: {
      titel: "Belegverzeichnis",
      zeilen: a.belege.map((b) => ({ id: b.id, referenz: b.referenz, kurztext: b.kurztext })),
    },
    umfang: {
      titel: "Umfang der Aufstellung",
      // #3591: Den Block „Ohne Zahlung“ nennt der Umfang nur, wenn es Belege ohne Zahlung gibt; sonst fehlt er auf dem Blatt
      text:
        "Dieses Blatt weist die gebuchten Aufwendungen des häuslichen Arbeitszimmers aus. Maßgeblich ist das Zahlungsdatum nach § 11 Abs. 2 EStG, nicht das Buchungsdatum." +
        (a.ohneZahlung.length > 0 ? " Belege ohne Zahlung stehen ohne Datum im Block „Ohne Zahlung“ und zählen in keine Summe." : "") +
        " Aufwendungen für das häusliche Arbeitszimmer sind nach § 4 Abs. 7 EStG „einzeln und getrennt von den sonstigen Betriebsausgaben aufzuzeichnen“." +
        " Der Nachweis der räumlichen und persönlichen Voraussetzungen für den Betriebsausgabenabzug erfolgt gesondert.",
    },
    pauschale: a.pauschale
      ? {
          titel: "Jahrespauschale statt tatsächlicher Kosten",
          zeile: `Jahrespauschale ${a.kopf.jahr}, gebuchte Monate: ${a.pauschale.monate.join(", ")}`,
          monate: a.pauschale.monate.join(", "),
          betrag: betrag(a.pauschale.betrag),
          satz: a.pauschale.satz,
        }
      : null,
    halbjahre,
    leerHalbjahr: "Keine Buchungen in diesem Halbjahr.",
    ohneZahlung: {
      titel: "Ohne Zahlung",
      zeilen: a.ohneZahlung.map(tabellenZeile),
    },
    ausserhalb: a.ausserhalb ? { titel: a.ausserhalb.titel, zeilen: a.ausserhalb.zeilen.map(tabellenZeile) } : null,
    // Der Trenn-Satz und die Abzugsmethode stehen oben; alles andere steht gesammelt unter den Tabellen
    hinweise: a.hinweise.filter((h) => h !== abzugsmethode && h !== TRENNSATZ),
    hinweiseTitel: "Hinweise",
    fussnote: "Erstellt mit Haben auf Grundlage der erfassten Journalbuchungen.",
    fussLinks: [titel, firma.ort.trim(), String(a.kopf.jahr)].filter((t) => t !== "").join(" / "),
    erstellt: `Erstellt am ${formatDate(stand)}`,
  };
}

/** Die Aufstellung als PDF/A-3b; `stand` ist das Datum, das die Fußzeile und der Zeitstempel tragen */
export function buildArbeitszimmerAufstellungPdf(a: ArbeitszimmerAufstellung, firma: AufstellungFirma, stand: string): Uint8Array {
  return compileWith(
    getCompiler(),
    join(PACKAGE_DIR, "templates", "arbeitszimmer-aufstellung.typ"),
    arbeitszimmerAufstellungPdfData(a, firma, stand),
    stand,
    "Die Jahresaufstellung",
  );
}
