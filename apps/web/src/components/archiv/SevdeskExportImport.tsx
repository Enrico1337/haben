import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent } from "react";
import { formatDateTime } from "../../lib/format.ts";
import { useAction } from "../../lib/use-action.ts";
import type { getMigration } from "../../server/functions/archive.ts";
import {
  cancelSevdeskExportImport,
  fetchSevdeskDatevExport,
  getSevdeskExportStatus,
  startSevdeskExportImport,
  uploadSevdeskExport,
} from "../../server/functions/sevdesk-export.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { Field } from "../Field.tsx";
import { FilePicker } from "../FilePicker.tsx";
import { NoticeBanner } from "../NoticeBanner.tsx";
import { nachPruefung } from "../../lib/felder-pruefen.ts";
import { fehlerPunkte, PunkteListe } from "./PunkteListe.tsx";

type MigrationData = Awaited<ReturnType<typeof getMigration>>;
type Run = NonNullable<MigrationData["sevdeskExportImport"]>;
type Analysis = Awaited<ReturnType<typeof uploadSevdeskExport>>;

const STACK_STATE = { neu: "wird übernommen", vorhanden: "liegt schon im Archiv", zeitraum: "Zeitraum schon belegt" } as const;

/**
 * DATEV-Export von sevDesk (#1105): Export-ZIP hochladen oder mit API-Token über die API holen (#472), Vorschau prüfen,
 * übernehmen. Beide Wege enden in derselben Prüfung.
 */
export function SevdeskExportImport({ initial, api }: { initial: Run | null; api: boolean }) {
  const router = useRouter();
  const upload = useServerFn(uploadSevdeskExport);
  const fetchApi = useServerFn(fetchSevdeskDatevExport);
  const start = useServerFn(startSevdeskExportImport);
  const cancel = useServerFn(cancelSevdeskExportImport);
  const poll = useServerFn(getSevdeskExportStatus);
  const check = useAction();
  const action = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [run, setRun] = useState<Run | null>(initial);
  const [confirming, setConfirming] = useState(false);
  const running = run?.status === "laeuft";

  useEffect(() => {
    if (!running) return;
    let stopped = false;
    const timer = setInterval(async () => {
      const next = await poll({ data: { id: run?.id } }).catch(() => null);
      if (stopped || !next) return;
      setRun(next);
      if (next.status !== "laeuft") void router.invalidate();
    }, 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [running, poll, router, run?.id]);

  function onCheck(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    const data = new FormData();
    data.append("files", file);
    void check.run(async () => setAnalysis(await upload({ data })));
  }

  const onFetch = (year: number) => void check.run(async () => setAnalysis(await fetchApi({ data: { year } })));

  const onStart = () =>
    action.run(async () => {
      setConfirming(false);
      const { id } = await start({ data: { pruefsumme: analysis?.pruefsumme } });
      const next = await poll({ data: { id } });
      setAnalysis(null);
      setRun(next);
      if (next && next.status !== "laeuft") await router.invalidate();
    });

  return (
    <section className="card stack" aria-labelledby="sevdesk-export-heading">
      <h2 id="sevdesk-export-heading" style={{ margin: 0 }}>
        DATEV-Export übernehmen
      </h2>
      <p className="small muted" style={{ margin: 0 }}>
        Haben übernimmt den Export <strong>Buchungsdaten & Belegbilder</strong> aus sevDesk (Steuern › Mein Steuerberater), je Geschäftsjahr eine ZIP-Datei.
        Daraus werden der Buchungsstapel und, ohne API-Token, die Belege mit ihren Belegbildern im Archiv. Positionen, Zahlungen und offene Posten enthält der
        Export nicht. Ohne API-Token lädt das Skript der Sicherung aus der Web-Oberfläche die Exporte je Jahr herunter ({"sevdesk-datev-<Jahr>.zip"}).
      </p>
      {!running && <ApiAbruf api={api} busy={check.busy || action.busy} onFetch={onFetch} />}
      {!running && (
        <form noValidate className="stack" onSubmit={nachPruefung(onCheck)} style={{ gap: 12 }}>
          <Field label="Oder Export-ZIP hochladen" hint="Die Prüfung legt noch nichts an.">
            {(control) => (
              <FilePicker
                {...control}
                accept=".zip,application/zip"
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                  setAnalysis(null);
                }}
              />
            )}
          </Field>
          <div className="actions">
            <button type="submit" className="btn" disabled={!file || check.busy || action.busy}>
              {check.busy ? "Prüfe …" : "Hochladen und prüfen"}
            </button>
          </div>
        </form>
      )}
      <NoticeBanner notice={check.notice} />
      {analysis && !running && (
        <>
          <Facts analysis={analysis} />
          <div className="actions">
            <button type="button" className="btn btn-primary" onClick={() => setConfirming(true)} disabled={action.busy}>
              Übernehmen
            </button>
          </div>
        </>
      )}
      {run && <RunState run={run} onCancel={() => void action.run(() => cancel({ data: { id: run.id } }))} busy={action.busy} />}
      <NoticeBanner notice={action.notice} />
      <ConfirmDialog
        open={confirming}
        title="Export unveränderlich übernehmen?"
        confirmLabel="Übernehmen"
        facts={
          analysis
            ? [
                { label: "Jahr", value: analysis.years.join(", ") || "–" },
                { label: "Belege", value: String(analysis.nurStapel ? 0 : analysis.vouchers - analysis.inApiYears) },
                { label: "Belegbilder im Export", value: String(analysis.withFile) },
                ...(analysis.ergaenzteApiDateien ? [{ label: "Bilder an vorhandene API-Belege", value: String(analysis.ergaenzteApiDateien) }] : []),
              ]
            : []
        }
        onConfirm={() => void onStart()}
        onClose={() => setConfirming(false)}
      >
        <p>ZIP-Datei, Buchungsstapel, Belege und Belegbilder liegen danach unveränderlich im Archiv. Was schon da ist, überspringt Haben.</p>
      </ConfirmDialog>
    </section>
  );
}

/** DATEV-Export eines Jahres über die API holen (#472); ohne API-Token gesperrt, mit Hinweis auf Schritt 1 */
function ApiAbruf({ api, busy, onFetch }: { api: boolean; busy: boolean; onFetch: (year: number) => void }) {
  // Kein Buchungsjahr: Vorgabe für das Abrufjahr beim externen Dienst (Vorjahr)
  const [year, setYear] = useState(String(new Date().getFullYear() - 1));
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    onFetch(Number(year));
  }
  return (
    <form noValidate className="stack export-api" onSubmit={nachPruefung(onSubmit)} style={{ gap: 12 }}>
      <Field
        label="Geschäftsjahr"
        hint={
          api
            ? "Haben gibt den Export in sevDesk in Auftrag, ohne Belegbilder und ohne festzuschreiben, und prüft ihn wie einen Upload."
            : "Über die API erst mit dem API-Token aus Schritt 1."
        }
      >
        {(control) => (
          <input
            {...control}
            inputMode="numeric"
            pattern="[0-9]{4}"
            required
            value={year}
            // Kein Buchungsjahr: Eingabemaske, die höchstens vier Ziffern behält
            onChange={(event) => setYear(event.target.value.replace(/\D/g, "").slice(0, 4))}
            disabled={!api}
          />
        )}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={!api || year.length !== 4 || busy}>
          {busy ? "Hole …" : "Aus sevDesk holen und prüfen"}
        </button>
      </div>
    </form>
  );
}

function Facts({ analysis }: { analysis: Analysis }) {
  const facts: [string, number | string][] = [
    ["Jahr", analysis.years.join(", ") || "–"],
    ["Buchungen", analysis.bookings],
    ["Belege", analysis.vouchers],
    ["mit Belegbild", analysis.withFile],
    ["ohne Belegbild im Export", analysis.withoutImage],
    ["Datei fehlt im Export", analysis.missingFile],
  ];
  return (
    <div className="stack" style={{ gap: 12 }} aria-live="polite">
      <div className="progress-facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <span className="small muted">{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <ul className="small" style={{ margin: 0, paddingLeft: 20 }}>
        <li>ZIP-Datei: {analysis.zipArchived ? "liegt schon im Archiv" : "wird abgelegt"}</li>
        {analysis.stacks.map((s) => (
          <li key={s.name}>
            {s.name}: {STACK_STATE[s.state]}
            {s.other ? ` (${s.other})` : ""}
          </li>
        ))}
        {analysis.nurStapel && <li>Über die API geholt, ohne Belegbilder: Belege legt Haben hier nicht an, die kommen aus Schritt 2.</li>}
        {!analysis.nurStapel && analysis.inApiYears > 0 && (
          <li>
            {analysis.inApiYears} Belege in {analysis.apiYears.join(", ")} werden nicht neu angelegt. Für diese Jahre gibt es bereits API-Belege.
          </li>
        )}
        {(analysis.ergaenzteApiDateien ?? 0) > 0 && (
          <li>
            {analysis.ergaenzteApiDateien === 1
              ? "Ein Belegbild aus dem DATEV-Export wird an einen vorhandenen API-Beleg angehängt."
              : `${analysis.ergaenzteApiDateien} Belegbilder aus dem DATEV-Export werden an vorhandene API-Belege angehängt.`}
          </li>
        )}
        {analysis.otherAccounts > 0 && (
          <li>{analysis.otherAccounts} Belege auf Konten wie Darlehen, Privat, Steuern oder Zinsen; sie zählen nicht als Einnahme oder Ausgabe.</li>
        )}
      </ul>
      <ExportHinweise analysis={analysis} />
    </div>
  );
}

function ExportHinweise({ analysis }: { analysis: Analysis }) {
  if (analysis.hintCount === 0) return null;
  return (
    // Vor dem Übernehmen zu lesen: offen, lange Listen gekürzt (DESIGN.md, Aufklappen)
    <PunkteListe
      gesamt={analysis.hintCount}
      titel={`${analysis.hintCount} Hinweise zum DATEV-Export`}
      noun="Hinweise"
      punkte={analysis.hints.map((hint) => ({ key: hint, text: hint }))}
    />
  );
}

function RunState({ run, onCancel, busy }: { run: Run; onCancel: () => void; busy: boolean }) {
  const p = run.progress;
  return (
    <div className="stack" style={{ gap: 12 }} aria-live="polite">
      <div className="small">
        {run.status === "laeuft" ? `Läuft: ${p.imported + p.skipped} von ${p.listed} Belegen` : null}
        {run.status === "fertig"
          ? `Übernommen am ${formatDateTime(run.finishedAt ?? run.updatedAt)}: ${p.imported} neu, ${p.skipped} übersprungen, ${p.files} Belegbilder`
          : null}
        {run.status === "fehler" ? "Abgebrochen mit Fehler" : null}
        {run.status === "abgebrochen" ? "Abgebrochen" : null}
      </div>
      {run.sevdeskExport?.note && (
        <p className="small muted" style={{ margin: 0 }}>
          {run.sevdeskExport.note}
        </p>
      )}
      {run.status === "fertig" && (run.sevdeskExport?.ergaenzteApiDateien ?? 0) > 0 && (
        <p className="small muted" style={{ margin: 0 }}>
          {run.sevdeskExport?.ergaenzteApiDateien === 1
            ? "Ein Belegbild aus dem DATEV-Export wurde an einen vorhandenen API-Beleg angehängt."
            : `${run.sevdeskExport?.ergaenzteApiDateien} Belegbilder aus dem DATEV-Export wurden an vorhandene API-Belege angehängt.`}
        </p>
      )}
      {run.status === "fertig" && run.sevdeskExport && <ExportHinweise analysis={run.sevdeskExport} />}
      {run.error && (
        <div className="banner banner-danger" role="alert">
          {run.error}
        </div>
      )}
      <PunkteListe titel={`${p.failed.length} Belege nicht übernommen`} noun="Belege" punkte={fehlerPunkte(p.failed)} />
      {run.status === "laeuft" && (
        <div className="actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            Abbrechen
          </button>
        </div>
      )}
    </div>
  );
}
