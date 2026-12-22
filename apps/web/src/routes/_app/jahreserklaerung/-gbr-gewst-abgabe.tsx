import { formatEuro, parseEuro } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ElsterSubmit } from "../../../components/ElsterSubmit.tsx";
import { EricHinweis } from "../../../components/EricHinweis.tsx";
import { Select } from "../../../components/Select.tsx";
import { Field } from "../../../components/Field.tsx";
import { VermerkAbschnitt } from "../../../components/jahreserklaerung/AbgabeVermerken.tsx";
import type { Data } from "../../../components/jahreserklaerung/typen.ts";
import { elsterNotice } from "../../../lib/elster.ts";
import { useAction } from "../../../lib/use-action.ts";
import { useElsterAuftrag } from "../../../lib/use-elster-auftrag.ts";
import { useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { submitGbrGewstReturn } from "../../../server/functions/annual.ts";

type Daten = NonNullable<Data["gbrGewerbesteuer"]>;

export function GbrGewstAbgabe({ data, daten, ungespeichert }: { data: Data; daten: Daten; ungespeichert: boolean }) {
  const { year, history } = data;
  const abgegeben = history.find((h) => h.form === "gewst" && h.ok && (h.kind === "send" || h.kind === "vermerk"));
  if (abgegeben?.kind === "send")
    return (
      <p role="status">
        Die Gewerbesteuererklärung {year} ist übermittelt. Den Nachweis findest du im Jahresarchiv. Berichtigungen gibst du in Mein ELSTER ab.
      </p>
    );
  const vermerk = <VermerkAbschnitt art="gewst" year={year} berechnet={0} vermerkt={abgegeben ?? null} />;
  if (abgegeben) return vermerk;
  if (data.laufend || !daten.stand || !daten.steuer) return null;
  if (ungespeichert) return <p role="status">Speichere die Änderungen vor der Abgabe.</p>;
  const erlaubt = daten.jahre.some((j) => j === year) && (!daten.steuer.kuerzungen || year === 2025);
  const senden = erlaubt ? (
    <Senden key={daten.stand} data={data} stand={daten.stand} steuer={daten.steuer} />
  ) : (
    <p className="small">
      Gib die Erklärung in Mein ELSTER ab. Haben unterstützt für die GbR {daten.jahre.join(" und ")} ohne Kürzungen sowie 2025 mit Grundsteuer als einziger
      Kürzung.
    </p>
  );
  return (
    <>
      {data.herstellerIdConfigured && senden}
      {vermerk}
      {!data.herstellerIdConfigured && senden}
    </>
  );
}

function Senden({ data, stand, steuer }: { data: Data; stand: string; steuer: NonNullable<Daten["steuer"]> }) {
  const router = useRouter();
  const submit = useServerFn(submitGbrGewstReturn);
  const abwarten = useElsterAuftrag();
  const { busy, notice, setNotice, run } = useAction();
  const { check, zusatzfelder, form, bestaetigt, anteil } = useVersandfelder(steuer, busy, () => setNotice(null));
  const titel = "Gewerbesteuererklärung übermitteln";
  return (
    <ElsterSubmit
      setup={data}
      title={titel}
      ready
      busy={busy}
      notice={notice}
      pruefen={check}
      zusatzfelder={
        <>
          {data.mode === "simuliert" && <EricHinweis />}
          {zusatzfelder}
        </>
      }
      bestaetigung={{
        titel: `Gewerbesteuererklärung ${data.year} verbindlich senden?`,
        text: "Die Erklärung geht verbindlich an das Finanzamt.",
        fakten: [
          { label: "Steuerart", value: "Gewerbesteuer" },
          { label: "Rechtsform", value: form === "egbr" ? "eGbR" : "GbR" },
          { label: "Zeitraum", value: String(data.year) },
          { label: "Gewinn einschließlich Sonderbetrieb", value: formatEuro(steuer.gewinn + steuer.sonderergebnis) },
          { label: "Berechnete Gewerbesteuer", value: formatEuro(steuer.gewst) },
        ],
      }}
      footer="Vor dem Senden prüft ERiC die Erklärung. „Nur prüfen“ sendet nichts. Wenn die Voraussetzungen fehlen oder du weitere Anlagen wie die Anlage EMU brauchst, nutze Mein ELSTER."
      onSubmit={(kind, pin) =>
        run(async () => {
          if (!bestaetigt || (form !== "gbr" && form !== "egbr")) return;
          const result = await abwarten(
            submit({
              data: {
                year: data.year,
                kind,
                pin,
                angaben: {
                  stand,
                  rechtsform: form,
                  nurHauptvordruck: true,
                  nurGrundsteuer: steuer.kuerzungen > 0,
                  rechteBeschraenktStpfl: anteil,
                },
              },
            }),
          );
          if (data.mode === "simuliert" && result.ok && kind !== "send") {
            setNotice({
              tone: "info",
              text: kind === "validate" ? "Prüfung simuliert. ERiC ist nicht eingerichtet." : "Testübermittlung simuliert. Es wurde nichts gesendet.",
            });
          } else {
            setNotice(elsterNotice(kind, result, "Gewerbesteuererklärung übermittelt."));
          }
          await router.invalidate();
        })
      }
    />
  );
}

function useVersandfelder(steuer: NonNullable<Daten["steuer"]>, busy: boolean, meldungLoeschen: () => void) {
  const [form, setForm] = useState("");
  const [bestaetigt, setBestaetigt] = useState(false);
  const [rechte, setRechte] = useState("");
  const gesamt = steuer.hinzurechnungen.filter((z) => z.art === "rechte").reduce((summe, z) => summe + z.brutto, 0);
  const anteil = gesamt ? parseEuro(rechte) : null;
  const {
    form: bereich,
    check,
    error,
  } = useSubmitCheck({
    form: form ? null : "Wähle GbR oder eingetragene GbR.",
    rechte: gesamt && (anteil === null || anteil < 0 || anteil > gesamt) ? `Trag einen Betrag zwischen 0 und ${formatEuro(gesamt)} ein.` : null,
    bestaetigung: bestaetigt ? null : "Bestätige die Voraussetzungen oder gib die Erklärung in Mein ELSTER ab.",
  });
  const zusatzfelder = (
    <div className="stack" ref={bereich}>
      <Field label="Rechtsform für die Gewerbesteuer" error={error("form")}>
        {(control) => (
          <Select
            {...control}
            value={form || null}
            onChange={(v) => {
              setForm(v);
              meldungLoeschen();
            }}
            disabled={busy}
            placeholder="Rechtsform wählen"
            options={[
              { value: "gbr", label: "GbR" },
              { value: "egbr", label: "Eingetragene GbR (eGbR)" },
            ]}
          />
        )}
      </Field>
      {gesamt > 0 && (
        <Field
          label="Lizenzen nach § 50a EStG"
          hint={`An beschränkt Steuerpflichtige, enthalten in ${formatEuro(gesamt)}. Falls keine, 0 eintragen.`}
          error={error("rechte")}
        >
          {(control) => (
            <input
              {...control}
              inputMode="decimal"
              value={rechte}
              disabled={busy}
              onChange={(e) => {
                setRechte(e.target.value);
                meldungLoeschen();
              }}
            />
          )}
        </Field>
      )}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={bestaetigt}
          onChange={(e) => {
            setBestaetigt(e.target.checked);
            meldungLoeschen();
          }}
          disabled={busy}
          aria-invalid={error("bestaetigung") ? true : undefined}
          aria-describedby={error("bestaetigung") ? "gewst-bestaetigen" : undefined}
        />
        <span>
          Wir haben eine einzige, unveränderte Betriebsstätte an der Firmenanschrift. Wir sind an keiner anderen Personengesellschaft beteiligt und brauchen nur
          den Hauptvordruck GewSt 1 A. Die Hinzurechnungen sind vollständig. Wir haben keine Renten, dauernden Lasten oder Gewinnanteile stiller Gesellschafter
          anzusetzen. Zeile 54 für begünstigte Miete, Pacht oder Leasing von Elektrofahrzeugen, Hybridfahrzeugen und Fahrrädern bleibt leer.
          {steuer.kuerzungen > 0 && ` Die Kürzung von ${formatEuro(steuer.kuerzungen)} besteht ausschließlich aus als Betriebsausgabe erfasster Grundsteuer.`}
        </span>
      </label>
      {error("bestaetigung") && (
        <p id="gewst-bestaetigen" className="field-error">
          {error("bestaetigung")}
        </p>
      )}
    </div>
  );
  return { check, zusatzfelder, form, bestaetigt, anteil };
}
