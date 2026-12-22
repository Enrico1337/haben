import { type BasisPoints, type Cents, formatEuro, taxOf } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { EinklappAbschnitt } from "../../../components/firma/EinklappAbschnitt.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { ABLEGEN_GRUND, ablegenRuecknehmbar, alsRechnungUebernommen, GUTSCHRIFT_GRUND, VORLAGE_HINWEIS } from "../../../lib/belegliste.ts";
import { formatDate } from "../../../lib/format.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

/*
 * Vorlagegrundlagen auf der Belegseite (#3298): „Vorlage: …“ mit Verweis auf den Dauerbeleg, „Abgelegt …“ mit Grund,
 * Datum und „Rückgängig“, und statt der Positionsliste der Abschlag laut Schreiben. Die Positionen bleiben gespeichert
 * (Entscheidung 10, Runde 4); bei „In Vorlage übernommen“ lassen sie sich eingeklappt unter „Belegangaben korrigieren“
 * für die Anzeige ändern (#3386), gebucht wird weiterhin nicht.
 */

/** Freitext aus `abgelegt_grund` lesbar: fester Wert oder „kein_buchungsbeleg: Freitext“ */
export function ablegenGrundText(grund: string | null): string {
  if (!grund || grund === ABLEGEN_GRUND || alsRechnungUebernommen(grund)) return "";
  if (grund.startsWith(`${ABLEGEN_GRUND}: `)) return grund.slice(ABLEGEN_GRUND.length + 2);
  return grund;
}

/** Verweise auf die Dauerbelege zur selben Datei; ohne Treffer „Dauerbeleg“ */
function VorlageListe({ vorlagen }: { vorlagen: Detail["vorlagen"] }) {
  if (vorlagen.length === 0) return <>Dauerbeleg</>;
  return (
    <>
      {vorlagen.map((v, i) => (
        <span key={v.id}>
          {i > 0 && ", "}
          <Link to="/dauerbelege/$id" params={{ id: v.id }}>
            {v.name}
          </Link>
        </span>
      ))}
    </>
  );
}

/** Banner „Vorlage: …“, als eigene Komponente, weil es bei Vorlagegrundlage und echten Belegen erscheint */
function VorlageBanner({ vorlagen, hinweis }: { vorlagen: Detail["vorlagen"]; hinweis: boolean }) {
  return (
    <div className="banner banner-info" role="status">
      <Icon name="info" />
      <span>
        Vorlage: <VorlageListe vorlagen={vorlagen} />
        {hinweis && <>. {VORLAGE_HINWEIS}</>}
      </span>
    </div>
  );
}

/** Was mit einem abgelegten Beleg ist, mit Weg zur Rechnung aus derselben Datei; nach deren Storno darf er wieder gebucht werden (#3543) */
function AbgelegtText({ data, rueckgaengig }: { data: Detail; rueckgaengig: boolean }) {
  return (
    <>
      {data.rechnungStorniert
        ? `Die Rechnung ist inzwischen storniert.${rueckgaengig ? " Ist der Beleg doch eine Ausgabe, mach das Ablegen rückgängig." : ""}`
        : data.rechnungId
          ? "Der Beleg bleibt als Original erhalten; gebucht ist die übernommene Ausgangsrechnung."
          : "Der Beleg bleibt im Archiv und als Anlage erhalten."}
      {data.rechnungId && (
        <>
          {" "}
          <Link to="/rechnungen/$id" params={{ id: data.rechnungId }}>
            Zur Rechnung
          </Link>
        </>
      )}
    </>
  );
}

/** Hinweise über dem Formular: Kette zur Vorlage oder Ablage mit Rückgängig-Knopf */
export function VorlageHinweise({ data, inhaber, busy, onRueckgaengig }: { data: Detail; inhaber: boolean; busy: boolean; onRueckgaengig: () => void }) {
  const doc = data.document;
  if (data.zustand === "in_vorlage") {
    return <VorlageBanner vorlagen={data.vorlagen} hinweis />;
  }
  const verweis = doc.recurringDocumentId === null && data.vorlagen.length > 0 ? <VorlageBanner vorlagen={data.vorlagen} hinweis={false} /> : null;
  if (data.zustand === "abgelegt") {
    const uebernommen = alsRechnungUebernommen(doc.abgelegtGrund);
    const titel = uebernommen
      ? `Als ${doc.abgelegtGrund === GUTSCHRIFT_GRUND ? "Gutschrift" : "Ausgangsrechnung"} übernommen`
      : "Abgelegt als kein Buchungsbeleg";
    const angaben = [ablegenGrundText(doc.abgelegtGrund), doc.abgelegtAm ? `am ${formatDate(doc.abgelegtAm)}` : ""].filter(Boolean).join(", ");
    const rueckgaengig = inhaber && ablegenRuecknehmbar(data);
    return (
      <>
        <div className={`banner${data.rechnungId && !data.rechnungStorniert ? " banner-ok" : ""}${rueckgaengig ? " banner-aktion" : ""}`} role="status">
          <Icon name="info" />
          <span>
            {titel}
            {angaben ? ` (${angaben})` : ""}. <AbgelegtText data={data} rueckgaengig={rueckgaengig} />
          </span>
          {rueckgaengig && (
            <button type="button" className="btn btn-sm" disabled={busy} onClick={onRueckgaengig}>
              Rückgängig
            </button>
          )}
        </div>
        {verweis}
      </>
    );
  }
  return verweis;
}

/*
 * Was statt der Positionsliste einer Vorlagegrundlage steht (#3298): bei „In Vorlage übernommen“ der Abschlag laut
 * Schreiben, bei „Abgelegt“ nur der Hinweis, dass der Beleg nicht gebucht wird. Ablegen trifft jedes offene Original,
 * auch ohne Abschlag und ohne Dauerbeleg; „Abschlag laut Schreiben“ und „gebucht wird über den Dauerbeleg“ gelten dort
 * nicht.
 */
export function OhnePositionen({ doc }: { doc: Detail["document"] }) {
  const uebernommen = alsRechnungUebernommen(doc.abgelegtGrund);
  return (
    <section className="card stack" aria-label={uebernommen ? "Übernommen" : "Abgelegt"}>
      <p className="small muted" style={{ margin: 0 }}>
        {uebernommen ? "Keine Buchungspositionen: Der Beleg ist als Ausgangsrechnung übernommen." : "Keine Buchungspositionen: Der Beleg wird nicht gebucht."}
      </p>
    </section>
  );
}

/**
 * „Belegangaben korrigieren“ (#3386): Positionen einer Vorlagegrundlage bleiben für die Anzeige änderbar, eingeklappt
 * im Kasten mit dem Abschlag laut Schreiben — ohne Betrag heißt derselbe Kasten „Vorlagegrundlage“. Bei einem
 * Abschlag wird weiterhin über den Dauerbeleg gebucht; einer „Kein Beleg?“-Vorlagegrundlage (`keinBeleg`) nehmen
 * Beträge das Flag „keinBeleg“ (beleg-speichern.ts:98-99, :114-119), sodass sie danach normal gilt, solange die KI
 * keine künftige Forderung und keinen Abschlag gemeldet hat. Das sagt der Hinweis dazu.
 */
export function BelegangabenKorrigieren({ children, keinBeleg = false }: { children: ReactNode; keinBeleg?: boolean }) {
  const [offen, setOffen] = useState(false);
  return (
    <EinklappAbschnitt id="belegangaben-korrigieren" titel="Belegangaben korrigieren" offen={offen} onOffen={setOffen} ebene={2}>
      <p className="small muted" style={{ margin: 0 }}>
        {keinBeleg
          ? "Gilt nur für die Anzeige des Belegs; der Dauerbeleg bleibt unberührt. Mit Beträgen gespeichert fällt der Hinweis „Laut KI kein Beleg“ weg, und der Beleg gilt danach als normal, solange die KI keine künftige Forderung und keinen Abschlag gemeldet hat."
          : "Gilt nur für die Anzeige des Belegs — gebucht wird über den Dauerbeleg."}
      </p>
      {children}
    </EinklappAbschnitt>
  );
}

/** Was eine Vorlagegrundlage statt der Positionen zeigt (#3298, #3386): abgelegt nur den Hinweis, in Vorlage den Abschlag und die Positionen darunter; `keinBeleg` sagt, dass die Sperre am Hinweis „Laut KI kein Beleg“ hängt */
export function VorlagePositionen({
  zustand,
  doc,
  zeilen,
  keinBeleg = false,
  children,
}: {
  zustand: "abgelegt" | "in_vorlage";
  doc: Detail["document"];
  zeilen: Detail["abschlag"];
  keinBeleg?: boolean;
  children?: ReactNode;
}) {
  if (zustand === "abgelegt") return <OhnePositionen doc={doc} />;
  return (
    <>
      <AbschlagLautSchreiben doc={doc} zeilen={zeilen} keinBeleg={keinBeleg} />
      <BelegangabenKorrigieren keinBeleg={keinBeleg}>{children}</BelegangabenKorrigieren>
    </>
  );
}

/** Brutto einer Belegzeile aus Netto und Steuersatz in Basispunkten */
function zeilenBrutto(z: { netto: Cents; satz: BasisPoints }): Cents {
  return z.netto + taxOf(z.netto, z.satz);
}

/**
 * Klammerzusatz hinter dem Betrag: Nennt die Auslesung denselben Abschlag mehrfach, stehen statt einer Liste gleicher
 * Zeilen nur Anzahl und Betrag, etwa `(12 × 121,00 €)` für zwölf Monatsabschläge (#3298). Die Summe muss zum Betrag
 * laut Schreiben passen; sonst bleibt die Klammer weg.
 */
export function abschlagKlammer(doc: { gross: Cents }, zeilen: { netto: Cents; satz: BasisPoints }[]): string | null {
  const erste = zeilen[0];
  if (zeilen.length < 2 || !erste) return null;
  const brutto = zeilenBrutto(erste);
  if (brutto <= 0 || zeilen.some((z) => zeilenBrutto(z) !== brutto)) return null;
  if (brutto * zeilen.length !== doc.gross) return null;
  return `(${zeilen.length} × ${formatEuro(brutto)})`;
}

/**
 * Statt der Positionsliste einer Vorlagegrundlage: Betrag, Laufzeit und Abschlag laut Schreiben aus der KI-Auslesung
 * (#3298). Die gespeicherten Splits bleiben unsichtbar. `keinBeleg` (#3386): bei „Laut KI kein Beleg“ wird der Beleg
 * mit Beträgen gespeichert normal statt gebucht, deshalb trägt der Hinweis dort nicht „gebucht wird über den Dauerbeleg“.
 */
export function AbschlagLautSchreiben({ doc, zeilen, keinBeleg = false }: { doc: Detail["document"]; zeilen: Detail["abschlag"]; keinBeleg?: boolean }) {
  const laufzeit =
    doc.serviceFrom || doc.serviceTo
      ? [doc.serviceFrom ? formatDate(doc.serviceFrom) : "", doc.serviceTo ? formatDate(doc.serviceTo) : ""].filter(Boolean).join("–")
      : "";
  const klammer = abschlagKlammer(doc, zeilen);
  const hatBetrag = Math.abs(doc.gross) > 0;
  const negativ = doc.gross < 0;
  return (
    <section className="card stack" aria-label={hatBetrag && !negativ ? "Abschlag laut Schreiben" : "Vorlagegrundlage"}>
      <p className="small muted" style={{ margin: 0 }}>
        Vorlagegrundlage
      </p>
      {hatBetrag && (
        <p style={{ margin: 0 }}>
          {negativ ? "Betrag laut Schreiben" : "Abschlag laut Schreiben"}: <strong>{formatEuro(doc.gross)}</strong>
          {klammer && <span> {klammer}</span>}
          {laufzeit && <span> · Laufzeit: {laufzeit}</span>}
        </p>
      )}
      {negativ && (
        <p className="small muted" style={{ margin: 0 }}>
          {keinBeleg ? "Negativer Betrag — Gutschrift oder Lesefehler." : "Negativer Betrag — Gutschrift oder Lesefehler; gebucht wird über den Dauerbeleg."}
        </p>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        {keinBeleg
          ? "Keine Buchungspositionen: Der Beleg wird nicht gebucht. Mit Beträgen gespeichert wird er ein normaler Beleg, solange die KI keine künftige Forderung und keinen Abschlag gemeldet hat; der Dauerbeleg bleibt unberührt."
          : "Keine Buchungspositionen: Der Beleg wird nicht gebucht, gebucht wird über den Dauerbeleg."}
      </p>
    </section>
  );
}
