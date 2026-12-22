import {
  DEFAULT_CUSTOMER_NUMBER_FORMAT,
  DEFAULT_DELIVERY_NOTE_NUMBER_FORMAT,
  DEFAULT_INVOICE_NUMBER_FORMAT,
  DEFAULT_ORDER_CONFIRMATION_NUMBER_FORMAT,
  DEFAULT_QUOTE_NUMBER_FORMAT,
  formatDocumentNumber,
  MAX_NUMBER_FORMAT_LENGTH,
  numberFormatError,
  kalenderjahrZeitraum,
  kalenderjahr,
} from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { useAction } from "../lib/use-action.ts";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { saveNumberFormatSettings } from "../server/functions/company.ts";
import { Field } from "./Field.tsx";
import { nachPruefung } from "../lib/felder-pruefen.ts";

interface Circle {
  format: string;
  running: boolean;
  /** Fehlt bei Auftragsbestätigungen und Lieferscheinen: dort gibt es keinen Zähler je Kunde (#3610) */
  perCustomer?: boolean;
}

function circleProblem(c: Circle) {
  return numberFormatError(c.format.trim(), { requireYear: !c.running, allowCustomer: true, requireCustomer: c.perCustomer ?? false });
}

/** Zwei Beispiele, beim durchlaufenden Zähler über den Jahreswechsel, sonst aus diesem Monat; {KUNDENNR} wird zur Beispiel-Kundennummer */
function examples(format: string, running: boolean, date: string): [string, string] {
  const kdnr = formatDocumentNumber(DEFAULT_CUSTOMER_NUMBER_FORMAT, date, 1);
  if (!running) return [formatDocumentNumber(format, date, 1, kdnr), formatDocumentNumber(format, date, 2, kdnr)];
  const year = kalenderjahr(date);
  return [formatDocumentNumber(format, kalenderjahrZeitraum(year).bis, 412, kdnr), formatDocumentNumber(format, `${year + 1}-01-02`, 413, kdnr)];
}

/** Format und Zähler eines Nummernkreises, mit Beispiel oder Fehler darunter */
function CircleFields({ label, name, value, onChange, date }: { label: string; name: string; value: Circle; onChange: (value: Circle) => void; date: string }) {
  const problem = circleProblem(value);
  const [first, second] = problem ? ["", ""] : examples(value.format.trim(), value.running, date);
  return (
    <fieldset className="field-group" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="small">{label}</legend>
      <Field
        label="Format"
        error={problem}
        hint={
          problem ? undefined : (
            <>
              Beispiel: <span className="mono">{first}</span>, <span className="mono">{second}</span>
            </>
          )
        }
      >
        {(control) => (
          <input
            {...control}
            name={`${name}-format`}
            className="mono"
            value={value.format}
            onChange={(e) => onChange({ ...value, format: e.target.value })}
            maxLength={MAX_NUMBER_FORMAT_LENGTH}
            required
          />
        )}
      </Field>
      <Field label="Zähler">
        {(control) => (
          <select
            {...control}
            name={`${name}-running`}
            value={value.running ? "weiter" : "jaehrlich"}
            onChange={(e) => onChange({ ...value, running: e.target.value === "weiter" })}
          >
            <option value="jaehrlich">beginnt jedes Jahr neu</option>
            <option value="weiter">läuft weiter</option>
          </select>
        )}
      </Field>
      {value.perCustomer !== undefined && (
        <div className="checkbox-hinted">
          <label className="checkbox">
            <input
              type="checkbox"
              name={`${name}-perCustomer`}
              checked={value.perCustomer}
              onChange={(e) => onChange({ ...value, perCustomer: e.target.checked })}
              aria-describedby={`${name}-perCustomer-hint`}
            />
            <span>Eigener Zähler je Kunde</span>
          </label>
          <span id={`${name}-perCustomer-hint`} className="field-hint">
            Jeder Kunde zählt für sich; das Format braucht dann {"{KUNDENNR}"}.
          </span>
        </div>
      )}
    </fieldset>
  );
}

const DEFAULTS = {
  invoice: { format: DEFAULT_INVOICE_NUMBER_FORMAT, running: false, perCustomer: false },
  quote: { format: DEFAULT_QUOTE_NUMBER_FORMAT, running: false, perCustomer: false },
  orderConfirmation: { format: DEFAULT_ORDER_CONFIRMATION_NUMBER_FORMAT, running: false },
  deliveryNote: { format: DEFAULT_DELIVERY_NOTE_NUMBER_FORMAT, running: false },
};

type Circles = Record<keyof typeof DEFAULTS, Circle>;

/** Die Nummerneinstellungen der Firma, wie sie gespeichert sind */
export interface SavedNumberFormats {
  invoiceNumberFormat: string;
  quoteNumberFormat: string;
  orderConfirmationNumberFormat: string;
  deliveryNoteNumberFormat: string;
  invoiceCounterRunning: boolean;
  quoteCounterRunning: boolean;
  orderConfirmationCounterRunning: boolean;
  deliveryNoteCounterRunning: boolean;
  invoiceCounterPerCustomer: boolean;
  quoteCounterPerCustomer: boolean;
}

/**
 * Aufbau der Nummern von Rechnungen, Angeboten, Auftragsbestätigungen und Lieferscheinen, etwa mit eigenem Präfix, ob
 * der Zähler jährlich neu beginnt und bei Rechnungen und Angeboten, ob jeder Kunde einen eigenen Zähler bekommt
 */
export function NumberFormatCard({ company: c, date }: { company: SavedNumberFormats; date: string }) {
  const router = useRouter();
  const save = useServerFn(saveNumberFormatSettings);
  const { busy, notice, run } = useAction();
  const saved: Circles = {
    invoice: { format: c.invoiceNumberFormat, running: c.invoiceCounterRunning, perCustomer: c.invoiceCounterPerCustomer },
    quote: { format: c.quoteNumberFormat, running: c.quoteCounterRunning, perCustomer: c.quoteCounterPerCustomer },
    orderConfirmation: { format: c.orderConfirmationNumberFormat, running: c.orderConfirmationCounterRunning },
    deliveryNote: { format: c.deliveryNoteNumberFormat, running: c.deliveryNoteCounterRunning },
  };
  const [circles, setCircles] = useState<Circles>(saved);
  const field = (key: keyof Circles) => ({ value: circles[key], onChange: (value: Circle) => setCircles((all) => ({ ...all, [key]: value })) });
  const valid = Object.values(circles).every((c) => !circleProblem(c));
  const isDefault = (Object.keys(DEFAULTS) as (keyof Circles)[]).every(
    (key) => saved[key].format === DEFAULTS[key].format && saved[key].running === DEFAULTS[key].running && (saved[key].perCustomer ?? false) === false,
  );

  const store = (next: Circles) =>
    run(async () => {
      await save({
        data: {
          invoice: next.invoice.format,
          quote: next.quote.format,
          invoiceRunning: next.invoice.running,
          quoteRunning: next.quote.running,
          invoicePerCustomer: next.invoice.perCustomer,
          quotePerCustomer: next.quote.perCustomer,
          orderConfirmation: next.orderConfirmation.format,
          orderConfirmationRunning: next.orderConfirmation.running,
          deliveryNote: next.deliveryNote.format,
          deliveryNoteRunning: next.deliveryNote.running,
        },
      });
      setCircles(Object.fromEntries(Object.entries(next).map(([key, c]) => [key, { ...c, format: c.format.trim() }])) as Circles);
      await router.invalidate();
    }, "Nummernformat gespeichert. Es gilt für alles, was ab jetzt festgeschrieben wird.");

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void store(circles);
  }

  return (
    <form noValidate className="card" onSubmit={nachPruefung(onSubmit)} aria-labelledby="number-format-heading">
      <h2 id="number-format-heading">Nummernformat</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Platzhalter: <span className="mono">{"{JJJJ}"}</span> Jahr, <span className="mono">{"{JJ}"}</span> Jahr zweistellig,{" "}
        <span className="mono">{"{MM}"}</span> Monat, beides aus dem Datum des Belegs, <span className="mono">{"{NNN}"}</span> laufende Nummer mit so vielen
        Stellen (ein bis sechs N), <span className="mono">{"{KUNDENNR}"}</span> Kundennummer des Kunden, nie direkt neben der laufenden Nummer. Beginnt der
        Zähler jedes Jahr neu, gehört das Jahr dazu; läuft er weiter, ist es frei. Außerdem Buchstaben, Ziffern, Bindestrich, Unterstrich und Punkt, z. B.{" "}
        <span className="mono">
          RE-{"{JJJJ}"}-{"{MM}"}-{"{NNNN}"}
        </span>
        . Schon vergebene Nummern bleiben, wie sie sind.
      </p>
      <div className="form-grid">
        <CircleFields label="Rechnungen" name="invoice" {...field("invoice")} date={date} />
        <CircleFields label="Angebote" name="quote" {...field("quote")} date={date} />
        <CircleFields label="Auftragsbestätigungen" name="orderConfirmation" {...field("orderConfirmation")} date={date} />
        <CircleFields label="Lieferscheine" name="deliveryNote" {...field("deliveryNote")} date={date} />
      </div>
      <div className="actions" style={{ flexWrap: "wrap" }}>
        <button type="submit" className="btn" disabled={busy || !valid}>
          Format speichern
        </button>
        {!isDefault && (
          <button type="button" className="btn" disabled={busy} onClick={() => void store(DEFAULTS)}>
            Auf Standard zurücksetzen
          </button>
        )}
      </div>
      <NoticeBanner notice={notice} />
    </form>
  );
}
