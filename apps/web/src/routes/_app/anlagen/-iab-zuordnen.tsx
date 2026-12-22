import { formatEuro, parseEuro, wirtschaftsjahrZu } from "@haben/core";
import { useRouteContext } from "@tanstack/react-router";
import { useId, useState, type FormEvent } from "react";
import { Field } from "../../../components/Field.tsx";
import { Select } from "../../../components/Select.tsx";
import { formatDate } from "../../../lib/format.ts";
import { useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { euroFehler } from "./-iab-erfassen.tsx";
import type { Anlage, Betriebe, Position } from "./-iab.tsx";

function betriebName(betriebe: NonNullable<Betriebe>, id: string | null): string | undefined {
  return betriebe.find((b) => (id ? b.id === id : b.isFallback))?.name;
}

export type Zuordnung = { assetId: string; zuordnung: { iabId: string; hinzurechnung: number; herabsetzung: number; nutzungBestaetigt: true } };

/**
 * Angeschafft in den drei Wirtschaftsjahren nach dem Abzugsjahr (§ 7g Abs. 3 Satz 1 EStG, #2880), ohne Anfangsbestand und
 * im Einzelunternehmen noch ohne gebuchte AfA
 */
function passtZurZuordnung(anlage: Anlage, jahr: number, kapitalgesellschaft: boolean, beginnMonat: number): boolean {
  const anschaffung = wirtschaftsjahrZu(anlage.acquisitionDate, { beginnMonat }).jahr;
  return anschaffung > jahr && anschaffung <= jahr + 3 && !anlage.openingDate && (kapitalgesellschaft || !anlage.bookedYears.length);
}

export function IabZuordnungsformular({
  verfuegbar,
  anlagen,
  betriebe,
  kapitalgesellschaft,
  speichern,
  busy,
}: {
  verfuegbar: Position[];
  betriebe: Betriebe;
  anlagen: Anlage[];
  kapitalgesellschaft: boolean;
  speichern: (eingabe: Zuordnung, fertig: () => void) => void;
  busy: boolean;
}) {
  const ids = useId();
  const { wirtschaftsjahrBeginn } = useRouteContext({ from: "/_app" });
  const [quelle, setQuelle] = useState<string | null>(null);
  const [anlage, setAnlage] = useState<string | null>(null);
  const [hinzurechnung, setHinzurechnung] = useState("");
  const [herabsetzung, setHerabsetzung] = useState("");
  const [nutzung, setNutzung] = useState(false);
  const position = verfuegbar.find((row) => row.id === quelle);
  const kandidaten = position ? anlagen.filter((a) => passtZurZuordnung(a, position.jahr, kapitalgesellschaft, wirtschaftsjahrBeginn)) : [];
  const hinzu = parseEuro(hinzurechnung);
  const { form, error, check } = useSubmitCheck({
    quelle: position ? null : "Wähle den Investitionsabzugsbetrag.",
    // Ohne Betrag ist die Anlage gesperrt und nimmt keinen Fokus; ihr Fehler käme erst nach dem des Betrags
    anlage: position && !anlage ? "Wähle die Anlage." : null,
    hinzurechnung: euroFehler(hinzurechnung, {
      pflicht: true,
      max: position ? [position.offen, `Höchstens der offene Betrag, also ${formatEuro(position.offen)}.`] : undefined,
    }),
    herabsetzung: euroFehler(herabsetzung, {
      pflicht: false,
      min: 0,
      max: hinzu !== null && hinzu > 0 ? [hinzu, `Höchstens die Hinzurechnung, also ${formatEuro(hinzu)}.`] : undefined,
    }),
    nutzung: nutzung ? null : "Bestätige die Voraussetzungen für das Wirtschaftsgut.",
  });
  const nutzungFehler = error("nutzung");

  function absenden(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check() || !quelle || !anlage) return;
    speichern(
      {
        assetId: anlage,
        zuordnung: { iabId: quelle, hinzurechnung: hinzu ?? 0, herabsetzung: parseEuro(herabsetzung) ?? 0, nutzungBestaetigt: true },
      },
      () => {
        setQuelle(null);
        setAnlage(null);
        setHinzurechnung("");
        setHerabsetzung("");
        setNutzung(false);
      },
    );
  }

  return (
    <form ref={form} noValidate className="stack" onSubmit={absenden}>
      <div className="form-row cols-2">
        <Field label="Investitionsabzugsbetrag" error={error("quelle")}>
          {(control) => (
            <Select
              {...control}
              required
              placeholder="Bitte wählen"
              value={quelle}
              onChange={(wert) => {
                setQuelle(wert);
                setAnlage(null);
              }}
              options={verfuegbar.map((row) => ({
                value: row.id,
                label: [row.jahr, betriebe && betriebName(betriebe, row.betriebId), `offen ${formatEuro(row.offen)}`].filter(Boolean).join(" · "),
              }))}
            />
          )}
        </Field>
        <Field
          label="Anlage"
          error={error("anlage")}
          hint={
            position && kandidaten.length === 0
              ? `Keine Anlage passt: Sie muss ${position.jahr + 1} bis ${position.jahr + 3} angeschafft sein${kapitalgesellschaft ? "" : " und darf noch keine gebuchte AfA haben"}.`
              : undefined
          }
          announceHint
        >
          {(control) => (
            <Select
              {...control}
              required
              disabled={!position}
              placeholder={position ? "Bitte wählen" : "Erst den Betrag wählen"}
              value={anlage}
              onChange={setAnlage}
              options={kandidaten.map((a) => ({ value: a.id, label: a.name, description: `angeschafft ${formatDate(a.acquisitionDate)}` }))}
            />
          )}
        </Field>
      </div>
      <div className="form-row cols-2">
        <Field label="Hinzurechnung in Euro" error={error("hinzurechnung")}>
          {(control) => <input {...control} inputMode="decimal" value={hinzurechnung} onChange={(event) => setHinzurechnung(event.target.value)} required />}
        </Field>
        <Field label="Herabsetzung in Euro" hint="Optional; mindert die Anschaffungskosten und damit die AfA." error={error("herabsetzung")}>
          {(control) => <input {...control} inputMode="decimal" value={herabsetzung} onChange={(event) => setHerabsetzung(event.target.value)} />}
        </Field>
      </div>
      <div className="checkbox-hinted">
        <label className="checkbox">
          <input
            type="checkbox"
            checked={nutzung}
            onChange={(event) => setNutzung(event.target.checked)}
            required
            aria-invalid={nutzungFehler ? true : undefined}
            aria-describedby={nutzungFehler ? `${ids}-nutzung-fehler ${ids}-nutzung` : `${ids}-nutzung`}
          />{" "}
          Voraussetzungen für das Wirtschaftsgut erfüllt
        </label>
        {nutzungFehler && (
          <span id={`${ids}-nutzung-fehler`} className="field-error">
            {nutzungFehler}
          </span>
        )}
        <span id={`${ids}-nutzung`} className="field-hint">
          Beweglich und abnutzbar, bis mindestens zum Ende des Folgejahres vermietet oder zu mindestens 90 % in einer inländischen Betriebsstätte dieses
          Betriebs genutzt.
          {betriebe &&
            " Und nicht zu mehr als 10 % in einem anderen deiner Betriebe (BMF vom 15.06.2022, Rz. 45; nicht bei Vermietung und nicht, wenn ein Unternehmen nur steuerlich in zwei Betriebe geteilt ist und Gewinngrenze und Höchstbetrag auch für beide zusammen eingehalten sind, Rz. 46 und 47)."}
        </span>
      </div>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          IAB zuordnen
        </button>
      </div>
    </form>
  );
}
