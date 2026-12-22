import { formatEuro } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useState } from "react";
import { Accordion } from "../../../components/Accordion.tsx";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { Field } from "../../../components/Field.tsx";
import { EinklappAbschnitt } from "../../../components/firma/EinklappAbschnitt.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { ScrollTable } from "../../../components/ScrollTable.tsx";
import type { Data } from "../../../components/jahreserklaerung/typen.ts";
import { saveBase64File } from "../../../lib/download.ts";
import { formatDate } from "../../../lib/format.ts";
import { useAction } from "../../../lib/use-action.ts";
import { getGbrReportCsv, saveGbrPartnerFn, saveGbrSharesFn } from "../../../server/functions/gbr.ts";
import { nachPruefung } from "../../../lib/felder-pruefen.ts";
import { Sonderbetrieb } from "./-gbr-sonderbetrieb.tsx";

type Report = NonNullable<Data["gbr"]>;

/**
 * Hinweis ohne Verteilungsschlüssel. Gleiche Teile schreibt nur ein noch ausstehender Vermerk der Anlage EÜR fest, und nur
 * mit mindestens zwei Gesellschaftern (gleicheTeileFestschreiben, #639); sonst stünde hier etwas, das nicht passiert.
 */
export function schluesselHinweis(report: Report, vermerkt: boolean): string | null {
  if (report.gewichtSumme > 0) return null;
  const hinweis = "Erfasse mindestens zwei Gesellschafter und ihren Verteilungsschlüssel für dieses Jahr.";
  return !vermerkt && report.rows.length >= 2 ? `${hinweis} Ohne eigenen Schlüssel schreibt der Vermerk der Anlage EÜR gleiche Teile fest.` : hinweis;
}

export function GbrSection({ report, vermerkt }: { report: Report; vermerkt: boolean }) {
  const hinweis = schluesselHinweis(report, vermerkt);
  const downloaden = useServerFn(getGbrReportCsv);
  const { run, notice, busy } = useAction();
  return (
    <section className="card jump-target" id="feststellung" aria-labelledby="feststellung-heading">
      <div className="actions" style={{ justifyContent: "space-between" }}>
        <h2 id="feststellung-heading" style={{ margin: 0 }}>
          Feststellung {report.year}
        </h2>
        {report.gewichtSumme > 0 && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                saveBase64File(await downloaden({ data: report.year }), "text/csv;charset=utf-8");
              })
            }
          >
            CSV herunterladen
          </button>
        )}
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Übertrage den Gewinn der GbR und die Anteile in die Feststellungserklärung (ESt 1 B) in Mein ELSTER. Die <a href="#euer">Anlage EÜR</a> reichst du dort
        für die GbR ein.
      </p>
      <p style={{ margin: 0 }}>
        Ergebnis laut Anlage EÜR <strong className="num">{formatEuro(report.gewinn)}</strong>
      </p>
      {report.abgegeben && <Abgegeben filedOn={report.abgegeben.filedOn} abweichungen={report.abweichungen} />}
      {hinweis && (
        <p className="small muted" style={{ margin: 0 }}>
          {hinweis}
        </p>
      )}
      <Anteile report={report} />
      <NoticeBanner notice={notice} />
      <Accordion inKarte>
        <PartnerForm partner={report.rows} />
        {report.rows.length >= 2 && <SharesForm key={report.year} report={report} />}
        <Sonderbetrieb key={report.year} report={report} />
      </Accordion>
    </section>
  );
}

const mitSonderbetrieb = (row: Report["rows"][number]) => row.sonderbetrieb.verguetungen + row.sonderbetrieb.einnahmen + row.sonderbetrieb.ausgaben > 0;

/**
 * Anteile, Sonderbetrieb, Einlagen und Entnahmen je Gesellschafter mit Anteil, Sonderbetrieb oder Bewegung, dazu die
 * Bewegungen ohne Gesellschafter. Die Spalten zum Sonderbetrieb und die Summenzeile nur, wenn es im Jahr welchen gibt (#2541).
 */
export function Anteile({ report }: { report: Report }) {
  const rows = report.rows.filter((row) => row.gewicht !== null || mitSonderbetrieb(row) || row.einlagen !== 0 || row.entnahmen !== 0);
  const sonder = report.sonderposten.length > 0;
  const { einlagen, entnahmen } = report.ohneZuordnung;
  if (rows.length === 0 && einlagen === 0 && entnahmen === 0) return null;
  return (
    <ScrollTable className="report-table">
      <thead>
        <tr>
          <th scope="col">Nr.</th>
          <th scope="col">Gesellschafter</th>
          <th scope="col" className="num">
            Anteil
          </th>
          <th scope="col" className="num">
            Gewinnanteil
          </th>
          {sonder && (
            <>
              <th scope="col" className="num">
                Sonderergebnis
              </th>
              <th scope="col" className="num">
                Gewinnanteil gesamt
              </th>
            </>
          )}
          <th scope="col" className="num">
            Einlagen
          </th>
          <th scope="col" className="num">
            Entnahmen
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.number}>
            <td>{p.number}</td>
            <th scope="row">{p.name}</th>
            <td className="num">{p.gewicht === null ? "–" : `${p.gewicht}/${report.gewichtSumme}`}</td>
            <td className="num">{p.gewinnanteil === null ? "–" : formatEuro(p.gewinnanteil)}</td>
            {sonder && (
              <>
                <td className="num">{formatEuro(p.sonderbetrieb.ergebnis)}</td>
                <td className="num">{p.gewinnGesamt === null ? "–" : <strong>{formatEuro(p.gewinnGesamt)}</strong>}</td>
              </>
            )}
            <td className="num">{formatEuro(p.einlagen)}</td>
            <td className="num">{formatEuro(p.entnahmen)}</td>
          </tr>
        ))}
        {(einlagen !== 0 || entnahmen !== 0) && (
          <tr>
            <td>–</td>
            <th scope="row">Ohne Zuordnung</th>
            <td className="num">–</td>
            <td className="num">–</td>
            {sonder && (
              <>
                <td className="num">–</td>
                <td className="num">–</td>
              </>
            )}
            <td className="num">{formatEuro(einlagen)}</td>
            <td className="num">{formatEuro(entnahmen)}</td>
          </tr>
        )}
        {sonder && <Summe report={report} />}
      </tbody>
    </ScrollTable>
  );
}

/**
 * Summenzeile mit Sonderbetrieb: Gewinn der GbR, alle Sonderergebnisse, beides zusammen (docs/gbr-sonderbetrieb.md). Ohne
 * Schlüssel kein Anteil, also „–“.
 */
function Summe({ report }: { report: Report }) {
  const mitSchluessel = report.gewichtSumme > 0;
  const summe = (key: "einlagen" | "entnahmen") => report.rows.reduce((s, row) => s + row[key], report.ohneZuordnung[key]);
  return (
    <tr style={{ fontWeight: 600 }}>
      <td />
      <th scope="row">Summe</th>
      <td className="num">–</td>
      <td className="num">{mitSchluessel ? formatEuro(report.gewinn) : "–"}</td>
      <td className="num">{formatEuro(report.sonderergebnis)}</td>
      <td className="num">{mitSchluessel ? formatEuro(report.gewinn + report.sonderergebnis) : "–"}</td>
      <td className="num">{formatEuro(summe("einlagen"))}</td>
      <td className="num">{formatEuro(summe("entnahmen"))}</td>
    </tr>
  );
}

/** Die Feststellung liegt am Vermerk der Anlage EÜR (#639); was seitdem anders ist, steht hier, gesperrt wird nichts */
function Abgegeben({ filedOn, abweichungen }: { filedOn: string; abweichungen: string[] }) {
  const vermerk = `Vermerk der Anlage EÜR vom ${formatDate(filedOn)}`;
  if (abweichungen.length === 0)
    return (
      <p className="small muted" style={{ margin: 0 }}>
        Festgehalten mit dem {vermerk}.
      </p>
    );
  return (
    <div className="banner banner-warn" role="status">
      <div className="stack" style={{ gap: 4 }}>
        <p style={{ margin: 0 }}>Seit dem {vermerk} anders als abgegeben. Stimmt der neue Stand, berichtige die Feststellungserklärung beim Finanzamt.</p>
        <ul className="banner-list">
          {abweichungen.map((zeile) => (
            <li key={zeile}>{zeile}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

type Eingabe = { form: HTMLFormElement; number: number; name: string };

function PartnerForm({ partner }: { partner: Report["rows"] }) {
  const router = useRouter();
  const save = useServerFn(saveGbrPartnerFn);
  const { run, notice, busy, setNotice } = useAction();
  // Eine vergebene Nummer mit anderem Namen fragt erst nach, damit Enter keinen vorhandenen Gesellschafter ersetzt (#639)
  const [rueckfrage, setRueckfrage] = useState<(Eingabe & { bisher: string }) | null>(null);
  // Offen, solange weniger als zwei erfasst sind: Erst ab zwei gibt es eine Feststellung und einen Verteilungsschlüssel
  const [offen, setOffen] = useState(partner.length < 2);
  function speichern({ form, number, name }: Eingabe, umbenennen = false) {
    void run(async () => {
      await save({ data: { number, name, umbenennen } });
      form.reset();
      await router.invalidate();
      setNotice({ tone: "ok", text: "Gesellschafter gespeichert." });
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const eingabe = { form: event.currentTarget, number: Number(values.get("number")), name: String(values.get("name") ?? "").trim() };
    const bisher = partner.find((p) => p.number === eingabe.number)?.name;
    if (bisher !== undefined && bisher !== eingabe.name) setRueckfrage({ ...eingabe, bisher });
    else speichern(eingabe);
  }
  return (
    <EinklappAbschnitt
      id="gbr-gesellschafter"
      titel="Gesellschafter"
      kurz={partner.length === 0 ? "noch keiner erfasst" : `${partner.length} erfasst`}
      offen={offen}
      onOffen={setOffen}
    >
      <form className="stack" noValidate aria-label="Gesellschafter speichern" onSubmit={nachPruefung(submit)}>
        <div className="form-grid">
          <Field
            label="Beteiligtennummer"
            hint="Nimm dieselbe Nummer wie in der Feststellungserklärung. Unter einer vergebenen Nummer berichtigst du den Namen."
          >
            {(control) => <input {...control} type="number" name="number" min={1} max={9999} required />}
          </Field>
          <Field label="Name">{(control) => <input {...control} name="name" maxLength={200} required />}</Field>
        </div>
        <button type="submit" className="btn" disabled={busy}>
          Gesellschafter speichern
        </button>
        <NoticeBanner notice={notice} />
      </form>
      <ConfirmDialog
        open={rueckfrage !== null}
        title={`Gesellschafter ${rueckfrage?.number} umbenennen?`}
        confirmLabel="Umbenennen"
        facts={
          rueckfrage
            ? [
                { label: "Bisher", value: rueckfrage.bisher },
                { label: "Neu", value: rueckfrage.name, strong: true },
              ]
            : []
        }
        onConfirm={() => rueckfrage && speichern(rueckfrage, true)}
        onClose={() => setRueckfrage(null)}
      >
        <p>
          Die Nummer {rueckfrage?.number} gehört schon {rueckfrage?.bisher}. Umbenennen ersetzt den Namen in allen Jahren. Für einen neuen Gesellschafter nimm
          eine freie Nummer.
        </p>
      </ConfirmDialog>
    </EinklappAbschnitt>
  );
}

function SharesForm({ report }: { report: Report }) {
  const router = useRouter();
  const save = useServerFn(saveGbrSharesFn);
  const { run, notice, busy, setNotice } = useAction();
  // Offen, solange der Schlüssel fehlt: Ohne ihn gibt es keine Anteile
  const [offen, setOffen] = useState(report.gewichtSumme === 0);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const shares = report.rows.flatMap((p) => {
      const value = values.get(`weight-${p.number}`);
      return value ? [{ partnerNumber: p.number, weight: Number(value) }] : [];
    });
    void run(async () => {
      await save({ data: { year: report.year, shares } });
      await router.invalidate();
      setNotice({ tone: "ok", text: "Verteilungsschlüssel gespeichert." });
    });
  }
  return (
    <EinklappAbschnitt id="gbr-schluessel" titel={`Verteilungsschlüssel ${report.year}`} kurz={schluesselKurz(report.rows)} offen={offen} onOffen={setOffen}>
      <form className="stack" noValidate aria-label="Verteilungsschlüssel speichern" onSubmit={nachPruefung(submit)}>
        <p className="small muted" style={{ margin: 0 }}>
          Gib ganze Verhältniszahlen an, etwa 1 und 1 für gleiche Anteile oder 60 und 40 für 60 zu 40. Lass das Feld frei, wenn jemand in diesem Jahr
          unbeteiligt war.
        </p>
        <div className="form-grid">
          {report.rows.map((p) => (
            <Field key={p.number} label={`Verhältniszahl für ${p.number} · ${p.name}`}>
              {(control) => <input {...control} type="number" name={`weight-${p.number}`} min={0} max={1_000_000} step={1} defaultValue={p.gewicht ?? ""} />}
            </Field>
          ))}
        </div>
        <button type="submit" className="btn" disabled={busy}>
          Verteilung speichern
        </button>
        <NoticeBanner notice={notice} />
      </form>
    </EinklappAbschnitt>
  );
}

/** Der gespeicherte Schlüssel für die Zeile des Abschnitts, in der Folge der Nummern: „1 : 1“, ohne Gewicht „fehlt“ */
export function schluesselKurz(rows: Report["rows"]): string {
  const gewichte = rows.filter((p) => (p.gewicht ?? 0) > 0).map((p) => String(p.gewicht));
  return gewichte.length === 0 ? "fehlt" : gewichte.join(" : ");
}
