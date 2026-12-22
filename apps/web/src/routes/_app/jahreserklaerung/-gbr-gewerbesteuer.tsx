import { formatEuro, formatHundredths, HOECHSTER_HEBESATZ, mindestHebesatz, parseEuro, parseWholePercent } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useState } from "react";
import { Field } from "../../../components/Field.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { ScrollTable } from "../../../components/ScrollTable.tsx";
import type { Data } from "../../../components/jahreserklaerung/typen.ts";
import { useAction } from "../../../lib/use-action.ts";
import { useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { GbrGewstAbgabe } from "./-gbr-gewst-abgabe.tsx";
import { saveBase64File } from "../../../lib/download.ts";
import { getGbrGewstCsv, saveGbrGewerbesteuerFn } from "../../../server/functions/gbr.ts";

type Daten = NonNullable<Data["gbrGewerbesteuer"]>;
type Steuer = NonNullable<Daten["steuer"]>;

/**
 * § 9 Nr. 1 Satz 1 GewStG: ab dem Erhebungszeitraum 2025 die als Betriebsausgabe erfasste Grundsteuer (§ 36 Abs. 4b GewStG,
 * Fassung durch Art. 9 des Gesetzes vom 2. Dezember 2024, BGBl. 2024 I Nr. 387). Für frühere Jahre nennt der Hinweis nur,
 * dass eine andere Kürzung galt; ihr Wortlaut ist hier nicht nachgeschlagen.
 */
export const kuerzungenHinweis = (year: number) =>
  year >= 2025
    ? "Summe; für eigenen Grundbesitz im Betriebsvermögen die als Betriebsausgabe gebuchte Grundsteuer."
    : "Summe; für eigenen Grundbesitz galt vor 2025 eine andere Kürzung (§ 9 Nr. 1 GewStG in der bis 2024 geltenden Fassung).";

const euroInput = (cents: number | undefined) => (cents === undefined ? "" : formatEuro(cents).replace(/\s*€$/, ""));
const betrag = (text: string) => (text.trim() === "" ? 0 : (parseEuro(text) ?? 0));

/** Höchster Betrag, den der Server annimmt (gbr-gewerbesteuer.ts): 1 Mrd. € */
const HOECHSTER_BETRAG = 100_000_000_000;

/** Ein Betrag in Euro, leer ist 0 */
function euroFehler(text: string): string | null {
  if (text.trim() === "") return null;
  const cents = parseEuro(text);
  if (cents === null || cents < 0) return "Betrag in Euro, nicht negativ, etwa 1.200,00.";
  return cents > HOECHSTER_BETRAG ? "Betrag zu groß." : null;
}

/** Prüfung der Felder mit denselben Grenzen wie der Server; leer ist bei den Beträgen 0 */
export function gewstFehler(year: number, felder: { hebesatz: string; verlustvortrag: string; kuerzungen: string; gewstBescheid?: string }) {
  const hebesatz = parseWholePercent(felder.hebesatz);
  return {
    hebesatz:
      hebesatz === null
        ? "Hebesatz in ganzen Prozent eintragen, etwa 400."
        : hebesatz < mindestHebesatz(year)
          ? `Der Hebesatz beträgt ${year} mindestens ${mindestHebesatz(year)} %.`
          : hebesatz > HOECHSTER_HEBESATZ
            ? `Hebesatz bitte prüfen: höchstens ${HOECHSTER_HEBESATZ} %.`
            : null,
    verlustvortrag: euroFehler(felder.verlustvortrag),
    kuerzungen: euroFehler(felder.kuerzungen),
    gewstBescheid: euroFehler(felder.gewstBescheid ?? ""),
  };
}

/** Kopf der Spalte Gewerbesteuer bei den Anteilen: laut Bescheid oder, ohne Eintrag, laut eigener Rechnung (§ 35 Abs. 2 Satz 1 EStG) */
export function gewstSpalte(laut: "bescheid" | "rechnung"): string {
  return laut === "bescheid" ? "Gewerbesteuer laut Bescheid" : "Gewerbesteuer laut Rechnung von Haben, kein Bescheid eingetragen";
}

/**
 * Gewerbesteuer der gewerblichen GbR (#2542): Angaben, Werteblatt und Anteile am Messbetrag nach § 35 EStG. Mit dem
 * Sonderbetrieb (#2541); als Sondervergütung erfasste Zahlungen an Gesellschafter nimmt die Hinzurechnung heraus (docs/gbr-gewerbesteuer.md).
 */
export function GbrGewerbesteuer({ data, daten }: { data: Data; daten: Daten }) {
  const { year } = data;
  const { eingabe, ungespeichert } = useAngaben(year, daten);
  const downloaden = useServerFn(getGbrGewstCsv);
  const { busy, notice, run } = useAction();
  return (
    <section className="card jump-target" id="gewerbesteuer" aria-labelledby="gbr-gewst-heading" style={{ gap: 12 }}>
      <h2 id="gbr-gewst-heading" style={{ margin: 0 }}>
        Gewerbesteuer {year}
      </h2>
      <p className="small muted" style={{ margin: 0, maxWidth: 760 }}>
        Gewinn laut Anlage EÜR und Sonderergebnis der Gesellschafter, Hinzurechnung nach § 8 Nr. 1 GewStG aus den Ausgaben der EÜR und den Zinsen im
        Sonderbetrieb, Kürzungen und Gewerbeverlust wie eingetragen, Freibetrag 24.500 € für Personengesellschaften. Zinsen und Miete, die die GbR einem
        Gesellschafter zahlt, zählen nicht dazu, wenn du sie im Sonderbetrieb als Sondervergütung erfasst hast.
      </p>
      {eingabe}
      {daten.steuer && <Werteblatt vorschlag={!daten.gespeichert} year={year} s={daten.steuer} hebesatz={daten.angaben?.hebesatz} />}
      {daten.steuer && (
        <div className="actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void run(async () => saveBase64File(await downloaden({ data: year }), "text/csv;charset=utf-8"))}
          >
            Gewerbesteuer als CSV herunterladen
          </button>
          <NoticeBanner notice={notice} />
        </div>
      )}
      {daten.abweichung && (
        <p role="status">
          Das Werteblatt weicht vom Stand bei der Abgabe ab. Prüfe, ob du die Erklärung berichtigen musst. Das Jahresarchiv enthält den damaligen Stand.
        </p>
      )}
      <GbrGewstAbgabe data={data} daten={daten} ungespeichert={ungespeichert} />
      {daten.steuer && daten.tatsaechlich && daten.anteile.length > 0 && <Messanteile anteile={daten.anteile} laut={daten.tatsaechlich.laut} />}
      {daten.steuer && daten.anteile.length === 0 && (
        <p className="small" style={{ margin: 0 }}>
          Ohne Verteilungsschlüssel für {year} rechnet Haben keine Anteile am Steuermessbetrag; sie richten sich nach dem Schlüssel (§ 35 Abs. 2 Satz 2 EStG).
        </p>
      )}
    </section>
  );
}

function useAngaben(year: number, daten: Daten) {
  const router = useRouter();
  const save = useServerFn(saveGbrGewerbesteuerFn);
  const { busy, notice, run } = useAction();
  const [hebesatz, setHebesatz] = useState(daten.angaben ? String(daten.angaben.hebesatz) : "");
  const [verlustvortrag, setVerlustvortrag] = useState(euroInput(daten.angaben?.verlustvortrag || undefined));
  const [kuerzungen, setKuerzungen] = useState(euroInput(daten.angaben?.kuerzungen || undefined));
  const [gewstBescheid, setGewstBescheid] = useState(euroInput(daten.angaben?.gewstBescheid ?? undefined));
  const { form, error, check } = useSubmitCheck(gewstFehler(year, { hebesatz, verlustvortrag, kuerzungen, gewstBescheid }), { feldregeln: true });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!check()) return;
    const angaben = {
      hebesatz: parseWholePercent(hebesatz) ?? 0,
      verlustvortrag: betrag(verlustvortrag),
      kuerzungen: betrag(kuerzungen),
      gewstBescheid: gewstBescheid.trim() === "" ? null : betrag(gewstBescheid),
    };
    void run(async () => {
      await save({ data: { year, angaben } });
      await router.invalidate();
    }, "Angaben gespeichert.");
  }

  // Der Versand muss sich auf die Zahlen beziehen, die im Formular stehen. Auch ungültige Eingaben
  // dürfen nicht unbemerkt auf den zuletzt gespeicherten Wert zurückfallen.
  const ungespeichert =
    busy ||
    Boolean(
      daten.angaben &&
        (parseWholePercent(hebesatz) !== daten.angaben.hebesatz ||
          (verlustvortrag.trim() ? parseEuro(verlustvortrag) : 0) !== daten.angaben.verlustvortrag ||
          (kuerzungen.trim() ? parseEuro(kuerzungen) : 0) !== daten.angaben.kuerzungen ||
          (gewstBescheid.trim() ? (parseEuro(gewstBescheid) ?? -1) : null) !== daten.angaben.gewstBescheid),
    );
  const eingabe = (
    <form ref={form} className="stack" noValidate onSubmit={submit} aria-label="Angaben zur Gewerbesteuer" style={{ maxWidth: 520, gap: 12 }}>
      {daten.angaben && !daten.gespeichert && (
        <p className="small muted" style={{ margin: 0 }}>
          Vorschlag aus {year - 1}; damit rechnet die Seite, bis du Angaben für {year} speicherst.
        </p>
      )}
      <Field label="Hebesatz der Gemeinde (%)" hint={`In ganzen Prozent, ${year} mindestens ${mindestHebesatz(year)} %.`} error={error("hebesatz")}>
        {(control) => <input {...control} inputMode="numeric" value={hebesatz} onChange={(e) => setHebesatz(e.target.value)} required />}
      </Field>
      <Field label={<>Gewerbeverlust zum 31.12.{year - 1}</>} hint="Laut Bescheid über den vortragsfähigen Gewerbeverlust." error={error("verlustvortrag")}>
        {(control) => <input {...control} inputMode="decimal" value={verlustvortrag} onChange={(e) => setVerlustvortrag(e.target.value)} placeholder="0,00" />}
      </Field>
      <Field label="Kürzungen nach § 9 GewStG" hint={kuerzungenHinweis(year)} error={error("kuerzungen")}>
        {(control) => <input {...control} inputMode="decimal" value={kuerzungen} onChange={(e) => setKuerzungen(e.target.value)} placeholder="0,00" />}
      </Field>
      <Field
        label="Tatsächlich zu zahlende Gewerbesteuer laut Bescheid"
        hint="Aus dem Gewerbesteuerbescheid der Gemeinde. Leer, solange keiner da ist: Dann verteilt Haben die eigene Rechnung."
        error={error("gewstBescheid")}
      >
        {(control) => <input {...control} inputMode="decimal" value={gewstBescheid} onChange={(e) => setGewstBescheid(e.target.value)} />}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          Angaben speichern
        </button>
      </div>
      <NoticeBanner notice={notice} />
    </form>
  );
  return { eingabe, ungespeichert };
}

export function Werteblatt({ year, s, hebesatz, vorschlag = false }: { year: number; s: Steuer; hebesatz: number | undefined; vorschlag?: boolean }) {
  const row = (label: string, cents: number, strong = false) => (
    <tr key={label}>
      <th scope="row" style={strong ? { fontWeight: 600 } : undefined}>
        {label}
      </th>
      <td className="num" style={strong ? { fontWeight: 600 } : undefined}>
        {formatEuro(cents)}
      </td>
    </tr>
  );
  return (
    <>
      <ScrollTable className="report-table">
        <tbody>
          {row("Gewinn laut Anlage EÜR", s.gewinn)}
          {s.sonderergebnis !== 0 && row("+ Sonderergebnis der Gesellschafter (Sonderbetrieb)", s.sonderergebnis)}
          {s.hinzurechnungen.map((z) =>
            row(
              `${z.text}: ${formatEuro(z.brutto)}${z.ohneSonderverguetungen ? ` (ohne ${formatEuro(z.ohneSonderverguetungen)} Sondervergütung)` : ""}, davon`,
              z.betrag,
            ),
          )}
          {s.hinzurechnungen.length > 0 && row("+ Hinzurechnung nach § 8 Nr. 1 GewStG: ein Viertel der Summe über 200.000 €", s.hinzurechnung)}
          {s.kuerzungen > 0 && row("− Kürzungen (§ 9 GewStG)", -s.kuerzungen)}
          {s.verlustabzug > 0 && row("− Gewerbeverlust (§ 10a GewStG)", -s.verlustabzug)}
          {row("− Freibetrag (§ 11 Abs. 1 Satz 3 Nr. 1 GewStG)", -s.freibetrag)}
          {row("Gewerbeertrag nach Freibetrag, auf volle 100 € abgerundet", s.gewerbeertrag, true)}
          {row("Steuermessbetrag 3,5 %", s.messbetrag)}
          {row(`Gewerbesteuer (Hebesatz ${hebesatz ?? ""} %)`, s.gewst, true)}
          {row(`Gewerbeverlust zum 31.12.${year}`, s.verlustvortrag)}
        </tbody>
      </ScrollTable>
      <p className="small" style={{ margin: 0 }}>
        {erklaerungText(year, s, vorschlag)}
      </p>
    </>
  );
}

/**
 * § 25 Abs. 1 GewStDV: Nr. 1 misst den Gewerbeertrag vor Gewerbeverlust und Freibetrag, nicht die Zeile darüber; Nr. 6 der
 * festgestellte Gewerbeverlust zum Ende des Vorjahres. Ohne beides bleibt Nr. 7 (das Finanzamt verlangt die Erklärung).
 */
export function erklaerungText(year: number, s: Pick<Steuer, "ertragVorVerlust" | "erklaerungsgruende">, vorschlag = false): string {
  const vorher = `Gewerbeertrag vor Gewerbeverlust und Freibetrag ${formatEuro(s.ertragVorVerlust)}`;
  if (vorschlag) {
    return `${vorher} laut Vorschlag. Prüfe den Gewerbeverlust zum 31.12.${year - 1} im Feststellungsbescheid und speichere die Angaben. Bei einem Gewerbeertrag über 24.500 € oder einem festgestellten Verlustvortrag ist die Erklärung Pflicht (§ 25 Abs. 1 Nr. 1 und 6 GewStDV).`;
  }
  const teile = [
    s.erklaerungsgruende.includes("gewerbeertrag") ? `${vorher}, mehr als 24.500 € (§ 25 Abs. 1 Nr. 1 GewStDV)` : null,
    s.erklaerungsgruende.includes("fehlbetrag") ? `Gewerbeverlust zum 31.12.${year - 1} festgestellt (§ 25 Abs. 1 Nr. 6 GewStDV)` : null,
  ].filter((t) => t !== null);
  if (teile.length > 0) return `Die Gewerbesteuererklärung ist abzugeben: ${teile.join("; ")}.`;
  return `${vorher}, nicht mehr als 24.500 €, und kein Gewerbeverlust zum 31.12.${year - 1}: Die Erklärung ist nur nötig, wenn das Finanzamt sie verlangt (§ 25 Abs. 1 Nr. 7 GewStDV). Für einen Verlust in ${year} gibst du sie ab, damit das Finanzamt ihn feststellt (§ 10a Satz 6 GewStG).`;
}

/** § 35 Abs. 2 EStG: Anteil am Messbetrag je Gesellschafter; die Ermäßigung selbst rechnet seine Einkommensteuer */
function Messanteile({ anteile, laut }: { anteile: Daten["anteile"]; laut: "bescheid" | "rechnung" }) {
  return (
    <>
      <h3 style={{ margin: 0 }}>Anteile am Steuermessbetrag und an der Gewerbesteuer (§ 35 EStG)</h3>
      <ScrollTable className="report-table">
        <thead>
          <tr>
            <th scope="col">Nr.</th>
            <th scope="col">Gesellschafter</th>
            <th scope="col" className="num">
              Anteil
            </th>
            <th scope="col" className="num">
              Messbetrag
            </th>
            <th scope="col" className="num">
              {gewstSpalte(laut)}
            </th>
          </tr>
        </thead>
        <tbody>
          {anteile.map((a) => (
            <tr key={a.number}>
              <td>{a.number}</td>
              <th scope="row">{a.name}</th>
              <td className="num">{formatHundredths(a.prozent)} %</td>
              <td className="num">{formatEuro(a.messbetrag)}</td>
              <td className="num">{formatEuro(a.gewst)}</td>
            </tr>
          ))}
        </tbody>
      </ScrollTable>
      <p className="small muted" style={{ margin: 0 }}>
        Nach dem Verteilungsschlüssel des Jahres; Vorabgewinne zählen dabei nicht (§ 35 Abs. 2 Satz 2 EStG). Den Anteil als Prozentsatz mit zwei
        Nachkommastellen (Satz 4) trägst du in die Feststellungserklärung ein. Daneben stehen die Beträge in Euro; festgestellt wird auch die tatsächlich zu
        zahlende Gewerbesteuer (Satz 1), hier verteilt nach demselben Schlüssel. Die Ermäßigung der Einkommensteuer rechnet Haben nicht.
      </p>
    </>
  );
}
