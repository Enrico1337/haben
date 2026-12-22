import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { formatDateTime } from "../../lib/format.ts";
import { useAction } from "../../lib/use-action.ts";
import { NoticeBanner } from "../NoticeBanner.tsx";
import { FilePicker } from "../FilePicker.tsx";
import {
  cancelAccountableImport,
  getAccountableStatus,
  importAccountableExport,
  startLexofficeImport,
  startSevdeskImport,
} from "../../server/functions/archive.ts";
import { startFastbillImport } from "../../server/functions/fastbill.ts";
import { startMocoImport } from "../../server/functions/moco.ts";
import { startPapierkramImport } from "../../server/functions/papierkram.ts";
import { getImportStatus } from "../../server/functions/umzug-status.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { Icon } from "../Icon.tsx";
import { SevdeskFileFacts } from "./Dateistand.tsx";
import { ImportWaitNotice } from "./FastbillTeile.tsx";
import { Field } from "../Field.tsx";

import { ausgelassenText } from "./ausgelassen-text.ts";
import { fehlerPunkte, PunkteListe } from "./PunkteListe.tsx";
import { type ConnectedSource, type ImportRow, SOURCES } from "./migration-quellen.ts";
import { nachPruefung } from "../../lib/felder-pruefen.ts";

/* Abruf aus einer Quelle mit Fortschritt und Abbruch (Migration.tsx) */

const PHASES = { kontakte: "Kontakte", liste: "Belegliste", belege: "Belege und Dateien", fertig: "Fertig" } as const;

export function ImportCard({
  source,
  connected,
  initial,
  onRunning,
  sicherung = false,
}: {
  source: ConnectedSource | "accountable";
  connected: boolean;
  initial: ImportRow | null;
  /** Stand einer Übernahme aus der Sicherung der Web-Oberfläche: kein eigener Start, neu startet ein Upload darüber */
  sicherung?: boolean;
  /** Meldet, ob gerade ein Abruf läuft, etwa damit die offenen Zeiten so lange warten */
  onRunning?: (running: boolean) => void;
}) {
  const router = useRouter();
  const config = SOURCES[source];
  const startLexoffice = useServerFn(startLexofficeImport);
  const startSevdesk = useServerFn(startSevdeskImport);
  const startFastbill = useServerFn(startFastbillImport);
  const startMoco = useServerFn(startMocoImport);
  const startPapierkram = useServerFn(startPapierkramImport);
  const importAccountable = useServerFn(importAccountableExport);
  const cancelAccountable = useServerFn(cancelAccountableImport);
  const pollStatus = useServerFn(getImportStatus);
  const pollAccountable = useServerFn(getAccountableStatus);
  const [run, setRun] = useState<ImportRow | null>(initial);
  const fileInput = useRef<HTMLInputElement>(null);
  const action = useAction();
  const running = run?.status === "laeuft";
  // Die Frage gehört zu genau diesem Lauf: Endet er, darf sie beim nächsten nicht von selbst wiederkommen
  const [cancellingRun, setCancellingRun] = useState<string | null>(null);
  useEffect(() => onRunning?.(running), [onRunning, running]);

  /** Der laufende Abruf je Quelle; Accountable hat eine eigene Statusabfrage (jeder Upload ist ein eigener Lauf) */
  const poll = (id = run?.id) => (source === "accountable" ? pollAccountable({ data: id ? { id } : {} }) : pollStatus({ data: { source } }));

  useEffect(() => {
    if (!running) return;
    let stopped = false;
    const timer = setInterval(async () => {
      const next = await (source === "accountable" ? pollAccountable({ data: { id: run?.id } }) : pollStatus({ data: { source } })).catch(() => null);
      if (stopped || !next) return;
      setRun(next);
      if (next.status !== "laeuft") void router.invalidate();
    }, 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [running, pollAccountable, pollStatus, router, source, run?.id]);

  /** Nur für Quellen mit API; Accountable startet mit dem Upload (onUpload) */
  const onStart = (api: ConnectedSource, belegeAbJahr?: number) =>
    action.run(async () => {
      const start = { lexoffice: startLexoffice, sevdesk: startSevdesk, fastbill: startFastbill, moco: startMoco };
      const started = api === "papierkram" ? await startPapierkram({ data: { belegeAbJahr } }) : await start[api]();
      const next = await poll(started.id);
      setRun(next);
      if (next && next.status !== "laeuft") await router.invalidate();
    });

  /** Accountable hat keine API: Der Export wird hier hochgeladen, danach läuft der Abruf wie bei den anderen */
  const onUpload = (event: FormEvent) => {
    event.preventDefault();
    const chosen = [...(fileInput.current?.files ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    if (chosen.length === 0) return;
    void action.run(async () => {
      for (const [index, file] of chosen.entries()) {
        if (chosen.length > 1) action.setNotice({ tone: "info", text: `Datei ${index + 1} von ${chosen.length}: ${file.name}` });
        const form = new FormData();
        form.append("files", file);
        const { id } = await importAccountable({ data: form });
        const next = await poll(id);
        setRun(next);
        if (next && next.status !== "laeuft") await router.invalidate();
      }
      if (fileInput.current) fileInput.current.value = "";
    });
  };

  const progress = run?.progress;
  const done = run?.status === "fertig" && (progress?.failed.length ?? 0) === 0;
  const accountable = source === "accountable";
  return (
    <section className={`card stack${done ? " step-done" : ""}`} aria-labelledby="import-heading">
      <ImportKopf sicherung={sicherung} done={done} accountable={accountable} hilfe={config.importHelp} />
      {accountable && !running && (
        <form noValidate className="stack" onSubmit={nachPruefung(onUpload)} style={{ gap: 12 }}>
          <Field label="Exportdatei (ZIP)">{(control) => <FilePicker {...control} inputRef={fileInput} multiple accept=".zip,application/zip" />}</Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={action.busy}>
              {action.busy ? "Übernehme …" : "Hochladen und übernehmen"}
            </button>
          </div>
        </form>
      )}
      {progress && run && <ImportProgress run={run} progress={progress} source={source} running={running} />}
      <NoticeBanner notice={action.notice} />
      <ConfirmDialog
        open={running && cancellingRun === run?.id}
        title="Abruf abbrechen?"
        confirmLabel="Abruf abbrechen"
        danger
        onConfirm={() => run && void action.run(() => (source === "accountable" ? cancelAccountable : SOURCES[source].cancel)({ data: { id: run.id } }))}
        onClose={() => setCancellingRun(null)}
      >
        <p>
          {accountable
            ? "Du kannst den Export jederzeit neu hochladen. Schon Übernommenes bleibt und wird übersprungen."
            : "Du kannst den Abruf jederzeit neu starten. Schon Übernommenes bleibt und wird übersprungen; Kontakte und Belegliste liest Haben dabei noch einmal."}
        </p>
      </ConfirmDialog>
      {running ? (
        <div className="actions">
          <button type="button" className="btn" disabled={action.busy} onClick={() => setCancellingRun(run?.id ?? null)}>
            Abbrechen
          </button>
        </div>
      ) : sicherung ? null : source === "papierkram" ? (
        <PapierkramStartForm run={run} disabled={!connected || action.busy} start={(jahr) => void onStart("papierkram", jahr)} />
      ) : (
        source !== "accountable" && (
          <div className="actions">
            <button type="button" className="btn btn-primary" onClick={() => onStart(source)} disabled={!connected || action.busy}>
              {run ? "Erneut abrufen" : "Alles abrufen"}
            </button>
          </div>
        )
      )}
    </section>
  );
}

function PapierkramStartForm({ run, disabled, start }: { run: ImportRow | null; disabled: boolean; start: (jahr?: number) => void }) {
  const [jahr, setJahr] = useState(() => run?.progress?.papierkramAbruf?.belegeAbJahr?.toString() ?? "");
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!disabled) start(jahr ? Number(jahr) : undefined);
  };
  return (
    <form noValidate className="stack" onSubmit={nachPruefung(onSubmit)}>
      <Field label="Belege ab Jahr (optional)" hint="Ab 1. Januar dieses Jahres. Gilt nur für Rechnungen und Ausgabenbelege.">
        {(control) => (
          <input
            {...control}
            type="number"
            min={1000}
            max={9999}
            value={jahr}
            onChange={(event) => setJahr(event.target.value)}
            disabled={disabled}
            style={{ maxWidth: "8rem" }}
          />
        )}
      </Field>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={disabled}>
          {run ? "Erneut abrufen" : "Abruf starten"}
        </button>
      </div>
    </form>
  );
}

/** Stand des Abrufs: Phase, Zahlen, Hinweise je Quelle und offene Punkte */
function ImportProgress({
  run,
  progress,
  source,
  running,
}: {
  run: ImportRow;
  progress: NonNullable<ImportRow["progress"]>;
  source: ConnectedSource | "accountable";
  running: boolean;
}) {
  const accountable = source === "accountable";
  return (
    <div className="stack" style={{ gap: 12 }} aria-live="polite">
      <div className="small">
        {run.status === "laeuft" ? `Läuft: ${PHASES[progress.phase]}` : null}
        {run.status === "fertig" ? `Fertig am ${formatDateTime(run.finishedAt ?? run.updatedAt)}` : null}
        {run.status === "fehler" ? "Abgebrochen mit Fehler" : null}
        {run.status === "abgebrochen" ? "Abgebrochen" : null}
      </div>
      <div className="progress-facts">
        {!accountable && (
          <>
            <div>
              <span className="small muted">Kontakte neu</span>
              <strong>{progress.contacts}</strong>
            </div>
            <div>
              <span className="small muted">verknüpft</span>
              <strong>{progress.contactsLinked}</strong>
            </div>
          </>
        )}
        <div>
          <span className="small muted">{source === "sevdesk" ? "Dokumente gefunden" : "Belege gefunden"}</span>
          <strong>{progress.listed}</strong>
        </div>
        <div>
          <span className="small muted">übernommen</span>
          <strong>
            {progress.imported + progress.skipped}
            {progress.listed ? ` / ${progress.listed}` : ""}
          </strong>
        </div>
        <div>
          <span className="small muted">Dateien</span>
          <strong>{progress.files}</strong>
        </div>
        {source === "sevdesk" && progress.sevdeskFiles && <SevdeskFileFacts files={progress.sevdeskFiles} />}
        {source === "papierkram" && !run.error && progress.papierkramAbruf?.remainingQuota !== undefined && (
          <div>
            <span className="small muted">API-Restkontingent zu Beginn</span>
            <strong>{progress.papierkramAbruf.remainingQuota}</strong>
          </div>
        )}
        {progress.papierkramEstimates && (
          <div>
            <span className="small muted">Angebote im Archiv</span>
            <strong>{progress.papierkramEstimates.imported + progress.papierkramEstimates.known}</strong>
          </div>
        )}
        {progress.papierkramBank && (
          <div>
            <span className="small muted">Bankumsätze im Archiv</span>
            <strong>{progress.papierkramBank.imported + progress.papierkramBank.known}</strong>
          </div>
        )}
        {(progress.recurring ?? 0) > 0 && (
          <div>
            <span className="small muted">Dauerbelege angehalten</span>
            <strong>{progress.recurring}</strong>
          </div>
        )}
        {/* Schon übernommene Belege, deren fehlende Datei eine spätere Sicherung mitbrachte (#1504, #1624) */}
        {(progress.nachgeladen ?? 0) > 0 && (
          <div>
            <span className="small muted">Belege nachgeladen</span>
            <strong>{progress.nachgeladen}</strong>
          </div>
        )}
      </div>
      {running && <ImportWaitNotice waitingUntil={progress.waitingUntil} fastbill={source === "fastbill"} updatedAt={run.updatedAt} />}
      {source === "sevdesk" && (
        <div className="banner">
          <p style={{ margin: 0 }}>
            <strong>Kontaktrollen prüfen:</strong> Neue Partner, Interessenten und Kontakte ohne eindeutige sevDesk-Kategorie werden zunächst als Kunden
            angelegt. Bestehende Kontakte erhalten nur zusätzliche eindeutige Rollen; ein früher fälschlich als Kunde importierter Lieferant bleibt deshalb auch
            Kunde. Entferne diese Rolle bei Bedarf unter Kontakte. Vorhandene Nummern bleiben unverändert.
          </p>
        </div>
      )}
      {source === "sevdesk" && progress.sevdeskRecurring && progress.sevdeskRecurring.imported + progress.sevdeskRecurring.known > 0 && (
        <p className="small" style={{ margin: 0 }}>
          {progress.sevdeskRecurring.imported + progress.sevdeskRecurring.known} Vorlagen für{" "}
          <Link to="/rechnungen/wiederkehrend">wiederkehrende Rechnungen</Link> pausiert übernommen; prüfe und aktiviere sie dort.
          {progress.sevdeskRecurring.placeholders.length > 0 && (
            <>
              {" "}
              Platzhalter von sevDesk stehen als Text darin: <span className="mono">{progress.sevdeskRecurring.placeholders.join(" ")}</span>
            </>
          )}
        </p>
      )}
      {source === "moco" && (progress.mocoRecurring?.imported ?? 0) > 0 && (
        <p className="small" style={{ margin: 0 }}>
          {progress.mocoRecurring?.imported} Vorlagen aus wiederkehrenden Zusatzleistungen für{" "}
          <Link to="/rechnungen/wiederkehrend">wiederkehrende Rechnungen</Link> pausiert übernommen; prüfe und aktiviere sie dort.
        </p>
      )}
      {source === "sevdesk" && (progress.vatReports ?? 0) > 0 && (
        <p className="small" style={{ margin: 0 }}>
          {progress.vatReports} übermittelte Voranmeldungen archiviert, zu finden unter{" "}
          <Link to="/archiv" search={{ ansicht: "voranmeldungen" }}>
            Voranmeldungen
          </Link>
          .
        </p>
      )}
      {run.error && (
        <div className="banner banner-danger" role="alert">
          {run.error}
        </div>
      )}
      <OmittedVouchers progress={progress} />
      <PunkteListe titel={`${progress.failed.length} offene Punkte beim Abruf`} noun="Punkte" punkte={fehlerPunkte(progress.failed)} />
    </div>
  );
}

function OmittedVouchers({ progress }: { progress: NonNullable<ImportRow["progress"]> }) {
  const text = ausgelassenText(progress);
  return text ? (
    <p className="small muted" style={{ margin: 0 }}>
      {text}
    </p>
  ) : null;
}

/** Kopf der Karte: als Schritt mit Nummer und Hilfe, aus einer Sicherung nur der Stand */
function ImportKopf({ sicherung, done, accountable, hilfe }: { sicherung: boolean; done: boolean; accountable: boolean; hilfe: ReactNode }) {
  if (sicherung)
    return (
      <h2 id="import-heading" style={{ margin: 0 }}>
        Stand der Übernahme
      </h2>
    );
  return (
    <>
      <div className="step-head">
        <span className="step-num">{done ? <Icon name="check" /> : "2"}</span>
        <h2 id="import-heading" style={{ margin: 0 }}>
          {accountable ? "Accountable-Export übernehmen" : "Kontakte, Rechnungen und Belege abrufen"}
        </h2>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {hilfe}
      </p>
    </>
  );
}
