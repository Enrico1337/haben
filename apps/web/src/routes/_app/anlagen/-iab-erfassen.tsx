import { amountError, formatDecimal, formatEuro, parseEuro } from "@haben/core";
import { type ChangeEvent, type FormEvent, useId, useState } from "react";
import { Field } from "../../../components/Field.tsx";
import { Optionsfelder } from "../../../components/Optionsfelder.tsx";
import { Select } from "../../../components/Select.tsx";
import { useSubmitCheck } from "../../../lib/use-submit-check.ts";
import type { Betriebe, Position } from "./-iab.tsx";

type Art = "neu" | "altbestand";
export type IabErfassung =
  | { art: "altbestand"; jahr: number; betrag: number; betriebId?: string }
  | { art: "neu"; jahr: number; betrag: number; kosten: number; gewinn: number | null; bestandVollstaendig: boolean; betriebId?: string };

const ARTEN = [
  { value: "neu", label: "Neuer Abzug" },
  { value: "altbestand", label: "Bereits erklärter Altbestand" },
] as const satisfies readonly { value: Art; label: string }[];

/** Höchstbetrag eines Abzugs nach § 7g EStG, wie im Schema des Servers */
const IAB_HOECHSTBETRAG = 20_000_000;

/**
 * Fehler eines Betragsfelds in Euro: leer nur, wenn es optional ist; `max` in Cent mit dem Satz, der die Grenze nennt.
 * Beträge sind mindestens `min` Cent (standardmäßig 1), außer `auchNegativ` (Gewinn, der auch ein Verlust sein kann).
 */
export function euroFehler(
  text: string,
  { pflicht, min = 1, max, auchNegativ = false }: { pflicht: boolean; min?: number; max?: [number, string]; auchNegativ?: boolean },
) {
  if (text.trim() === "") return pflicht ? amountError() : null;
  const wert = parseEuro(text);
  if (wert === null) return amountError("den Betrag", undefined, { optional: !pflicht });
  if (!auchNegativ && wert < min) return amountError(min === 0 ? "einen Betrag ab 0" : "einen Betrag über 0", undefined, { optional: !pflicht });
  return max && wert > max[0] ? max[1] : null;
}

export function IabErfassungsformular({
  entwurf,
  jahr,
  betriebe,
  speichern,
  abbrechen,
  busy,
}: {
  entwurf: Position | null;
  /** Betriebe der Firma, nur wenn sie eingeschaltet sind (#484) */
  betriebe: Betriebe;
  jahr: number;
  speichern: (eingabe: IabErfassung, fertig: () => void) => void;
  abbrechen: () => void;
  busy: boolean;
}) {
  const ids = useId();
  const leer = () => ({
    jahr: String(entwurf?.jahr ?? jahr),
    betrag: entwurf ? formatDecimal(entwurf.betrag) : "",
    kosten: entwurf?.kosten == null ? "" : formatDecimal(entwurf.kosten),
    gewinn: entwurf?.gewinn == null ? "" : formatDecimal(entwurf.gewinn),
    bestand: entwurf?.bestandVollstaendig ?? false,
    betrieb: entwurf?.betriebId ?? betriebe?.find((b) => b.isFallback)?.id ?? "",
  });
  const [art, setArt] = useState<Art>("neu");
  const [werte, setWerte] = useState(leer);
  const setze = (feld: "jahr" | "betrag" | "kosten" | "gewinn") => (event: ChangeEvent<HTMLInputElement>) => setWerte({ ...werte, [feld]: event.target.value });
  const neu = art === "neu";
  const abzugsjahr = Number(werte.jahr);
  const kosten = parseEuro(werte.kosten);
  const haelfte = neu && kosten !== null && kosten > 0 ? Math.floor(kosten / 2) : IAB_HOECHSTBETRAG;
  const { form, error, check } = useSubmitCheck({
    jahr: /^\d{4}$/.test(werte.jahr) && abzugsjahr >= 2020 && abzugsjahr <= 2100 ? null : "Trag ein Jahr von 2020 bis 2100 ein.",
    betrag: euroFehler(werte.betrag, {
      pflicht: true,
      max:
        haelfte < IAB_HOECHSTBETRAG
          ? [haelfte, `Höchstens die Hälfte der voraussichtlichen Kosten, also ${formatEuro(haelfte)}.`]
          : [IAB_HOECHSTBETRAG, `Höchstens ${formatEuro(IAB_HOECHSTBETRAG)}.`],
    }),
    kosten: neu ? euroFehler(werte.kosten, { pflicht: true }) : null,
    gewinn: neu
      ? euroFehler(werte.gewinn, { pflicht: false, auchNegativ: true, max: [IAB_HOECHSTBETRAG, "Bei mehr als 200.000 € Gewinn ist kein Abzug möglich."] })
      : null,
  });

  function absenden(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    const basis = { jahr: abzugsjahr, betrag: parseEuro(werte.betrag) ?? 0, ...(betriebe && werte.betrieb ? { betriebId: werte.betrieb } : {}) };
    speichern(
      neu
        ? { ...basis, art, kosten: kosten ?? 0, gewinn: werte.gewinn.trim() ? parseEuro(werte.gewinn) : null, bestandVollstaendig: werte.bestand }
        : { ...basis, art },
      () => setWerte(leer()),
    );
  }

  return (
    <form ref={form} noValidate className="stack" onSubmit={absenden}>
      {!entwurf && <Optionsfelder label="Erfassung" options={ARTEN} value={art} onChange={setArt} />}
      <div className="form-row cols-2">
        <Field label="Abzugsjahr" error={error("jahr")}>
          {(control) => (
            <input {...control} type="number" value={werte.jahr} onChange={setze("jahr")} disabled={Boolean(entwurf)} min={2020} max={2100} required />
          )}
        </Field>
        <Field label={neu ? "Abzugsbetrag in Euro" : "Offener Altbestand in Euro"} error={error("betrag")}>
          {(control) => (
            // „Angaben ergänzen“ öffnet das Formular weiter unten: Der Fokus folgt ins erste Feld, das sich ändern lässt
            <input {...control} inputMode="decimal" value={werte.betrag} onChange={setze("betrag")} autoFocus={Boolean(entwurf)} required />
          )}
        </Field>
      </div>
      {betriebe && (
        <Field label="Betrieb" hint="Höchstbetrag und Gewinngrenze gelten je Betrieb (§ 7g Abs. 1 EStG).">
          {(control) => (
            <Select
              {...control}
              value={werte.betrieb}
              onChange={(betrieb) => setWerte({ ...werte, betrieb })}
              options={betriebe.map((b) => ({ value: b.id, label: b.name }))}
            />
          )}
        </Field>
      )}
      {neu && (
        <>
          <div className="form-row cols-2">
            <Field
              label="Voraussichtliche Kosten in Euro"
              hint="Anschaffungs- oder Herstellungskosten; der Abzug beträgt höchstens die Hälfte."
              error={error("kosten")}
            >
              {(control) => <input {...control} inputMode="decimal" value={werte.kosten} onChange={setze("kosten")} required />}
            </Field>
            <Field
              label={betriebe ? "Steuerlicher Gewinn des Betriebs vor IAB in Euro" : "Steuerlicher Gewinn vor IAB in Euro"}
              hint="Optional; über 200.000 € ist kein Abzug möglich."
              error={error("gewinn")}
            >
              {(control) => <input {...control} inputMode="decimal" value={werte.gewinn} onChange={setze("gewinn")} />}
            </Field>
          </div>
          <div className="checkbox-hinted">
            <label className="checkbox">
              <input
                type="checkbox"
                checked={werte.bestand}
                onChange={(event) => setWerte({ ...werte, bestand: event.target.checked })}
                aria-describedby={`${ids}-bestand`}
              />{" "}
              Offene IAB sind vollständig erfasst
            </label>
            <span id={`${ids}-bestand`} className="field-hint">
              Aus diesem Jahr und den drei Vorjahren. Ohne Haken kann Haben die Höchstgrenze nicht prüfen, und der Abzug bleibt „Zu prüfen“.
            </span>
          </div>
        </>
      )}
      <div className="actions">
        {entwurf && (
          <button type="button" className="btn" onClick={abbrechen}>
            Abbrechen
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          IAB speichern
        </button>
      </div>
    </form>
  );
}
