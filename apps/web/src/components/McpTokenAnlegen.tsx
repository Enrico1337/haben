import { useId, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import type { TokenScope } from "../server/modules/mcp/index.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { Accordion } from "./Accordion.tsx";
import { Field } from "./Field.tsx";
import { EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import {
  bereichStufe,
  ERWEITERTE_RECHTE,
  erweiterteKurzstatus,
  FESTSCHREIBEN_SCOPE,
  GUELTIGKEIT_OPTIONEN,
  MCP_BEREICH,
  MCP_SCOPE,
  rechteZaehlerText,
  REST_BEREICHE,
  setzeBereichStufe,
  setzeScope,
  type RestBereich,
} from "./mcp-token-rechte.ts";
import { Segmented } from "./Segmented.tsx";
import { Select } from "./Select.tsx";
import "./mcp-token-anlegen.css";

export interface NeuesTokenEingabe {
  name: string;
  days: 30 | 90 | 365;
  scopes: TokenScope[];
  finalizeSource: string | null;
  /** Auch Entwürfe ohne „Bereits bezahlt“ festschreiben (#3558); ab Werk aus */
  finalizeUnpaid: boolean;
}

/**
 * Neues Token: Name, Gültigkeit und nach Bereichen geordnete Rechte (#3585). Das Recht zum Festschreiben gilt nur für eine
 * Quelle, aus der schon Rechnungen kommen (#1918); ohne solche Rechnungen lässt es sich nicht wählen. Unbezahlte Entwürfe schreibt das Token nur
 * mit dem Haken darunter fest (#3558).
 */
export function TokenAnlegen({ quellen, busy, onCreate }: { quellen: string[]; busy: boolean; onCreate: (eingabe: NeuesTokenEingabe) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [days, setDays] = useState<"30" | "90" | "365">("90");
  const [selected, setSelected] = useState<Set<TokenScope>>(() => new Set([MCP_SCOPE]));
  const [finalizeSource, setFinalizeSource] = useState("");
  const [finalizeUnpaid, setFinalizeUnpaid] = useState(false);
  const [erweitertOffen, setErweitertOffen] = useState(false);

  const hatFestschreiben = selected.has(FESTSCHREIBEN_SCOPE);
  const {
    form,
    error: fieldError,
    check,
  } = useSubmitCheck({
    name: name.trim() === "" ? "Name fehlt." : null,
    scopes: selected.size === 0 ? "Bitte mindestens ein Recht wählen." : null,
    finalizeSource: hatFestschreiben && !finalizeSource ? "Bitte die Quelle wählen, deren Entwürfe das Token festschreiben darf." : null,
  });

  useFokusNachSperre(busy);
  const scopesErrorId = useId();
  const scopesError = fieldError("scopes");

  function onBereichChange(bereich: RestBereich, stufe: "aus" | TokenScope) {
    if (bereichStufe(selected, bereich) === stufe) return;
    setSelected((aktuell) => setzeBereichStufe(aktuell, bereich, stufe));
  }

  function onScopeToggle(scope: TokenScope, aktiv: boolean) {
    setSelected((aktuell) => setzeScope(aktuell, scope, aktiv));
    if (scope === FESTSCHREIBEN_SCOPE && !aktiv) {
      setFinalizeSource("");
      setFinalizeUnpaid(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (hatFestschreiben && !finalizeSource && !erweitertOffen) {
      flushSync(() => setErweitertOffen(true));
    }
    if (!check()) return;
    const ok = await onCreate({
      name: name.trim(),
      days: Number(days) as 30 | 90 | 365,
      scopes: [...selected],
      finalizeSource: hatFestschreiben ? finalizeSource : null,
      finalizeUnpaid: hatFestschreiben && finalizeUnpaid,
    });
    if (!ok) return;
    setName("");
    setDays("90");
    setSelected(new Set([MCP_SCOPE]));
    setFinalizeSource("");
    setFinalizeUnpaid(false);
    setErweitertOffen(false);
  }

  return (
    <form ref={form} noValidate onSubmit={onSubmit} aria-label="Neues Token">
      <fieldset className="form-grid fieldset-plain" disabled={busy}>
        <TokenBasisFelder name={name} nameError={fieldError("name")} days={days} busy={busy} onNameChange={setName} onDaysChange={setDays} />
        <fieldset
          className="token-rechte fieldset-plain"
          aria-invalid={scopesError ? true : undefined}
          aria-describedby={scopesError ? scopesErrorId : undefined}
        >
          <legend className="small token-rechte-legende">Rechte</legend>
          <McpBereichZeile selected={selected} busy={busy} onChange={onBereichChange} />
          <RestApiMatrix selected={selected} busy={busy} onChange={onBereichChange} />
          <ErweiterteRechteAbschnitt
            selected={selected}
            quellen={quellen}
            finalizeSource={finalizeSource}
            finalizeSourceError={fieldError("finalizeSource")}
            finalizeUnpaid={finalizeUnpaid}
            offen={erweitertOffen}
            busy={busy}
            onOffen={setErweitertOffen}
            onToggle={onScopeToggle}
            onFinalizeSourceChange={setFinalizeSource}
            onFinalizeUnpaidChange={setFinalizeUnpaid}
          />
        </fieldset>
        <div className="token-fuss">
          {scopesError && (
            <p id={scopesErrorId} className="field-error" role="alert">
              {scopesError}
            </p>
          )}
          <p className="small muted token-zaehler">{rechteZaehlerText(selected.size)}</p>
          <div className="actions">
            <button type="submit" className="btn" disabled={busy}>
              Token anlegen
            </button>
          </div>
        </div>
      </fieldset>
    </form>
  );
}

function TokenBasisFelder({
  name,
  nameError,
  days,
  busy,
  onNameChange,
  onDaysChange,
}: {
  name: string;
  nameError: string | undefined;
  days: "30" | "90" | "365";
  busy: boolean;
  onNameChange: (wert: string) => void;
  onDaysChange: (wert: "30" | "90" | "365") => void;
}) {
  return (
    <>
      <Field label="Name" error={nameError}>
        {(control) => (
          <input
            {...control}
            name="name"
            value={name}
            onChange={(e) => onNameChange(e.currentTarget.value)}
            required
            maxLength={80}
            placeholder="Claude Code am Laptop"
          />
        )}
      </Field>
      <Field label="Gültig">
        {(control) => (
          <Select
            {...control}
            name="days"
            value={days}
            onChange={(wert) => onDaysChange(wert as "30" | "90" | "365")}
            options={GUELTIGKEIT_OPTIONEN}
            disabled={busy}
          />
        )}
      </Field>
    </>
  );
}

function McpBereichZeile({
  selected,
  busy,
  onChange,
}: {
  selected: ReadonlySet<TokenScope>;
  busy: boolean;
  onChange: (bereich: RestBereich, stufe: "aus" | TokenScope) => void;
}) {
  return (
    <div className="token-rechte-gruppe">
      <h3 className="token-rechte-kopf">KI-Assistent (MCP)</h3>
      <div className="token-matrix">
        <div className="token-matrix-zeile" data-stufen={MCP_BEREICH.stufen.length}>
          <div className="token-matrix-text">
            <span className="token-matrix-bereich">{MCP_BEREICH.label}</span>
            <span className="small muted">Für Claude Code, Claude Desktop oder lokale Modelle – bucht nicht und sendet nichts an ELSTER.</span>
          </div>
          <Segmented
            label="KI-Assistent (MCP)"
            options={[...MCP_BEREICH.stufen]}
            value={bereichStufe(selected, MCP_BEREICH)}
            onChange={(stufe) => onChange(MCP_BEREICH, stufe)}
            disabled={busy}
          />
        </div>
      </div>
    </div>
  );
}

function RestApiMatrix({
  selected,
  busy,
  onChange,
}: {
  selected: ReadonlySet<TokenScope>;
  busy: boolean;
  onChange: (bereich: RestBereich, stufe: "aus" | TokenScope) => void;
}) {
  return (
    <div className="token-rechte-gruppe">
      <h3 className="token-rechte-kopf">REST-API</h3>
      <p className="small muted token-rechte-hinweis">Schreibrechte schließen das Leserecht ihres Bereichs automatisch mit ein.</p>
      <div className="token-matrix">
        {REST_BEREICHE.map((bereich) => (
          <div key={bereich.id} className="token-matrix-zeile" data-stufen={bereich.stufen.length}>
            <span className="token-matrix-bereich">{bereich.label}</span>
            <Segmented
              label={bereich.label}
              options={[...bereich.stufen]}
              value={bereichStufe(selected, bereich)}
              onChange={(stufe) => onChange(bereich, stufe)}
              disabled={busy}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function ErweiterteRechteAbschnitt({
  selected,
  quellen,
  finalizeSource,
  finalizeSourceError,
  finalizeUnpaid,
  offen,
  busy,
  onOffen,
  onToggle,
  onFinalizeSourceChange,
  onFinalizeUnpaidChange,
}: {
  selected: ReadonlySet<TokenScope>;
  quellen: string[];
  finalizeSource: string;
  finalizeSourceError: string | undefined;
  finalizeUnpaid: boolean;
  offen: boolean;
  busy: boolean;
  onOffen: (offen: boolean) => void;
  onToggle: (scope: TokenScope, aktiv: boolean) => void;
  onFinalizeSourceChange: (quelle: string) => void;
  onFinalizeUnpaidChange: (aktiv: boolean) => void;
}) {
  const basisId = useId();
  return (
    <Accordion inKarte>
      <EinklappAbschnitt id="mcp-erweiterte-rechte" titel="Weitere Rechte" kurz={erweiterteKurzstatus(selected)} offen={offen} onOffen={onOffen}>
        <div className="token-erweitert-liste">
          {ERWEITERTE_RECHTE.map((recht) => {
            const istFestschreiben = recht.scope === FESTSCHREIBEN_SCOPE;
            const gesperrt = busy || (istFestschreiben && quellen.length === 0);
            const aktiv = selected.has(recht.scope);
            const hintId = `${basisId}-${recht.scope}`;
            return (
              <div key={recht.scope} className="checkbox-hinted" data-gesperrt={gesperrt && !busy ? "" : undefined}>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={aktiv}
                    disabled={gesperrt}
                    aria-describedby={hintId}
                    onChange={(e) => onToggle(recht.scope, e.currentTarget.checked)}
                  />
                  <span>
                    {recht.label} <span className="mono small muted">{recht.scope}</span>
                  </span>
                </label>
                <span className="field-hint" id={hintId}>
                  {recht.hint}
                  {istFestschreiben && quellen.length === 0 && " Erst wählbar, wenn ein Dienst Entwürfe mit externer Referenz angelegt hat."}
                </span>
                {istFestschreiben && aktiv && (
                  <FestschreibenQuelle
                    quellen={quellen}
                    finalizeSource={finalizeSource}
                    finalizeSourceError={finalizeSourceError}
                    finalizeUnpaid={finalizeUnpaid}
                    busy={busy}
                    onFinalizeSourceChange={onFinalizeSourceChange}
                    onFinalizeUnpaidChange={onFinalizeUnpaidChange}
                  />
                )}
              </div>
            );
          })}
        </div>
      </EinklappAbschnitt>
    </Accordion>
  );
}

/** Zum Recht rechnungen:festschreiben: die Quelle und ob auch unbezahlte Entwürfe */
function FestschreibenQuelle({
  quellen,
  finalizeSource,
  finalizeSourceError,
  finalizeUnpaid,
  busy,
  onFinalizeSourceChange,
  onFinalizeUnpaidChange,
}: {
  quellen: string[];
  finalizeSource: string;
  finalizeSourceError: string | undefined;
  finalizeUnpaid: boolean;
  busy: boolean;
  onFinalizeSourceChange: (quelle: string) => void;
  onFinalizeUnpaidChange: (aktiv: boolean) => void;
}) {
  const hinweisId = useId();
  return (
    <div className="token-festschreiben-quelle">
      <Field
        label="Quelle zum Festschreiben"
        hint="Das Token schreibt nur Entwürfe dieser Quelle (externalSource) fest, keine anderen."
        error={finalizeSourceError}
      >
        {(control) => (
          <Select
            {...control}
            name="finalizeSource"
            value={finalizeSource || null}
            onChange={onFinalizeSourceChange}
            options={quellen.map((quelle) => ({ value: quelle, label: quelle }))}
            placeholder="Quelle wählen"
            required
            disabled={busy}
          />
        )}
      </Field>
      <div className="checkbox-hinted">
        <label className="checkbox">
          <input
            type="checkbox"
            name="finalizeUnpaid"
            checked={finalizeUnpaid}
            disabled={busy}
            aria-describedby={hinweisId}
            onChange={(e) => onFinalizeUnpaidChange(e.currentTarget.checked)}
          />
          Auch unbezahlte Entwürfe festschreiben
        </label>
        <span className="field-hint" id={hinweisId}>
          Sonst nur „Bereits bezahlt“. Mit dem Haken entstehen offene Rechnungen mit Überweisung oder Lastschrift ohne Klick in Haben.
        </span>
      </div>
    </div>
  );
}
