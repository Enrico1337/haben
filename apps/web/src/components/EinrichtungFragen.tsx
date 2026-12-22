import { Link } from "@tanstack/react-router";
import { useId } from "react";
import type { Rechtsform } from "@haben/core";
import { BEREICHE, type BereichGruppe, type BereichId, bereichGefragt, MELDUNGEN_FRAGE, MELDUNGEN_HINWEIS, MELDUNGEN_OPTIONEN } from "../lib/bereiche.ts";
import { type Antworten, mitBereich, rechtsformVon, SELBSTAENDIG, type Selbstaendig, type Stand } from "../lib/einrichtung.ts";
import type { SettingsLocks } from "../server/modules/auswertungen/index.ts";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";

/*
 * Die Fragen zur Einrichtung (#266), je Schritt eine Komponente; Schritt 1 endet mit der Frage nach dem Umzug. Jede Frage hat
 * „weiß ich nicht“ (die Umzugsfrage „Später entscheiden“); das lässt die Firmendaten, wie sie sind. Was gerade gesperrt ist
 * (Buchungen im Jahr, Rechtsform fest), steht als Hinweis an der Frage.
 */

type Option<T> = { value: T; label: string; disabled?: boolean };

/** Eine Frage als Gruppe von Optionsfeldern; null ist „weiß ich nicht“. `kurz`: kurze Antworten nebeneinander, am Handy umbrechend */
export function Frage<T extends string | boolean>({
  frage,
  hinweis,
  optionen,
  wert,
  onChange,
  unbekannt = "Weiß ich nicht",
  kurz = false,
}: {
  frage: string;
  hinweis?: string | null;
  optionen: readonly Option<T>[];
  wert: T | null;
  onChange: (wert: T | null) => void;
  unbekannt?: string;
  kurz?: boolean;
}) {
  const id = useId();
  const alle: Option<T | null>[] = [...optionen, { value: null, label: unbekannt }];
  return (
    <fieldset className={kurz ? "choice-group frage frage-kurz" : "choice-group frage"} aria-describedby={hinweis ? `${id}-hinweis` : undefined}>
      <legend>{frage}</legend>
      {hinweis && (
        <p id={`${id}-hinweis`} className="field-hint">
          {hinweis}
        </p>
      )}
      {alle.map((option) => (
        <label key={String(option.value)} className="checkbox">
          <input type="radio" name={id} checked={wert === option.value} disabled={option.disabled} onChange={() => onChange(option.value)} />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

const JA_NEIN = [
  { value: true, label: "Ja" },
  { value: false, label: "Nein" },
] as const;

type Setzen = <K extends keyof Antworten>(key: K, wert: Antworten[K]) => void;

export interface UnternehmenProps {
  antworten: Antworten;
  setzen: Setzen;
  stand: Stand;
  locks: SettingsLocks;
  steuerberatung: boolean | null;
  setSteuerberatung: (wert: boolean | null) => void;
}

/** Regelbesteuerung ab (#2772) für alle, die erst nach dem Wechsel einrichten; ein gespeicherter Tag lässt sich nur verschieben */
function RegelbesteuerungAbFrage({ antworten, setzen, stand }: Pick<UnternehmenProps, "antworten" | "setzen" | "stand">) {
  return (
    <Field
      label="Warst du vorher Kleinunternehmer? Regelbesteuerung ab"
      hint="Leer, wenn du nie Kleinunternehmer warst. Bis zum Vortag zählt Haben dich als Kleinunternehmer, etwa bei Voranmeldung und EÜR."
    >
      {(control) => (
        <DatumFeld
          {...control}
          value={antworten.regelbesteuerungAb ?? ""}
          onChange={(wert) => setzen("regelbesteuerungAb", wert || null)}
          required={stand.regelbesteuerungAb !== null}
        />
      )}
    </Field>
  );
}

/** Versteuerung und Voranmeldung, nur ohne Kleinunternehmer */
function UmsatzsteuerFragen({ antworten, setzen, stand, locks }: Pick<UnternehmenProps, "antworten" | "setzen" | "stand" | "locks">) {
  return (
    <>
      <Frage
        frage="Wann zahlst du die Umsatzsteuer?"
        hinweis={
          locks.versteuerung ??
          "Ist: wenn das Geld da ist, auf Antrag (§ 20 UStG). Soll: mit der Rechnung. Was gilt, steht im Schreiben des Finanzamts zur steuerlichen Erfassung."
        }
        optionen={[
          { value: "ist", label: "Ist-Versteuerung, nach Zahlungseingang", disabled: Boolean(locks.versteuerung) && stand.versteuerung !== "ist" },
          { value: "soll", label: "Soll-Versteuerung, nach Rechnung", disabled: Boolean(locks.versteuerung) && stand.versteuerung !== "soll" },
        ]}
        wert={antworten.versteuerung}
        onChange={(wert) => setzen("versteuerung", wert)}
      />
      <Frage
        frage="Wie oft gibst du die Voranmeldung ab?"
        hinweis="Das legt das Finanzamt fest (§ 18 Abs. 2 UStG). Gilt ab Januar dieses Jahres; ein Wechsel im Jahr geht auf der Seite der Voranmeldung."
        optionen={[
          { value: "monatlich", label: "Monatlich" },
          { value: "vierteljaehrlich", label: "Vierteljährlich" },
        ]}
        wert={antworten.voranmeldung}
        onChange={(wert) => setzen("voranmeldung", wert)}
      />
    </>
  );
}

/**
 * Steuerberatung, ihr Kontenrahmen und wer die Meldungen abgibt (#3248). Ohne Steuerberatung („Nein“ oder „Weiß ich
 * nicht“) fehlt die Frage nach den Meldungen; die Auswahl wird zurückgenommen, sonst blieben die ELSTER-Hinweise
 * unsichtbar ausgeblendet
 */
function SteuerberatungFragen({ antworten, setzen, stand, locks, steuerberatung, setSteuerberatung }: UnternehmenProps) {
  return (
    <>
      <Frage
        frage="Arbeitest du mit einer Steuerberatung?"
        hinweis="Dann zählt ihr Kontenrahmen. Den Buchungsstapel für DATEV gibt es unter Einstellungen › Export."
        optionen={JA_NEIN}
        wert={steuerberatung}
        onChange={(wert) => {
          setSteuerberatung(wert);
          setzen("kontenrahmen", wert ? (antworten.kontenrahmen ?? stand.kontenrahmen) : null);
          if (wert !== true) setzen("bereiche", mitBereich(antworten.bereiche, "elsterhinweise", true));
        }}
      />
      {steuerberatung && (
        <>
          <Field label="Kontenrahmen der Steuerberatung" hint={locks.kontenrahmen ?? "Ohne Angabe SKR03."}>
            {(control) => (
              <select
                {...control}
                value={antworten.kontenrahmen ?? stand.kontenrahmen}
                disabled={Boolean(locks.kontenrahmen)}
                onChange={(e) => setzen("kontenrahmen", e.target.value === "SKR04" ? "SKR04" : "SKR03")}
              >
                <option value="SKR03">SKR03</option>
                <option value="SKR04">SKR04</option>
              </select>
            )}
          </Field>
          <Frage
            frage={MELDUNGEN_FRAGE}
            hinweis={MELDUNGEN_HINWEIS}
            optionen={MELDUNGEN_OPTIONEN}
            wert={antworten.bereiche.elsterhinweise ?? null}
            onChange={(wert) => setzen("bereiche", mitBereich(antworten.bereiche, "elsterhinweise", wert))}
          />
        </>
      )}
    </>
  );
}

/** Schritt 1: Art des Unternehmens und Umsatzsteuer; schreibt die vorhandenen Felder der Firmendaten */
export function UnternehmenFragen({ antworten, setzen, stand, locks, steuerberatung, setSteuerberatung }: UnternehmenProps) {
  // Gesperrt: nur Antworten, die die Rechtsform ändern; Freiberufler und Gewerbe ändern nur die Einkunftsart
  const arten = (Object.keys(SELBSTAENDIG) as Selbstaendig[]).map((art) => ({
    value: art,
    label: art === "freiberufler" ? "Freiberuflich, z. B. Entwicklung, Beratung, Design" : art === "gewerbe" ? "Mit Gewerbeanmeldung" : SELBSTAENDIG[art],
    disabled: Boolean(locks.rechtsform) && rechtsformVon(art) !== stand.rechtsform,
  }));
  const kleinGesperrt = Boolean(locks.kleinunternehmer) && !stand.kleinunternehmer;
  return (
    <>
      <Frage
        frage="Wie bist du selbständig?"
        hinweis={locks.rechtsform ?? "Bestimmt Gewinnermittlung und Jahreserklärungen. Bei einer GbR wird der Gewinn für die Gesellschafter festgestellt."}
        optionen={arten}
        wert={antworten.selbstaendig}
        onChange={(wert) => setzen("selbstaendig", wert)}
      />
      <Frage
        frage="Bist du Kleinunternehmer?"
        hinweis={
          kleinGesperrt
            ? locks.kleinunternehmer
            : "Dann schreibst du Rechnungen ohne Umsatzsteuer und gibst keine Voranmeldung ab. Das geht, wenn dein Umsatz im Vorjahr höchstens 25.000 € war und im laufenden Jahr 100.000 € nicht übersteigt (§ 19 UStG)."
        }
        optionen={[
          { value: true, label: "Ja", disabled: kleinGesperrt },
          { value: false, label: "Nein" },
        ]}
        wert={antworten.kleinunternehmer}
        onChange={(wert) => setzen("kleinunternehmer", wert)}
      />
      {antworten.kleinunternehmer === false && <RegelbesteuerungAbFrage antworten={antworten} setzen={setzen} stand={stand} />}
      {antworten.kleinunternehmer !== true && <UmsatzsteuerFragen antworten={antworten} setzen={setzen} stand={stand} locks={locks} />}
      <Frage
        frage="Hast du nur steuerfreie Umsätze ohne Vorsteuerabzug, etwa Heilbehandlung oder Unterricht?"
        hinweis="Dann bucht Haben Belege ohne Vorsteuer, am einzelnen Beleg änderbar (§ 4 Nr. 14 und 21 UStG)."
        optionen={JA_NEIN}
        wert={antworten.ohneVorsteuerabzug}
        onChange={(wert) => setzen("ohneVorsteuerabzug", wert)}
      />
      <SteuerberatungFragen
        antworten={antworten}
        setzen={setzen}
        stand={stand}
        locks={locks}
        steuerberatung={steuerberatung}
        setSteuerberatung={setSteuerberatung}
      />
    </>
  );
}

/** Ende von Schritt 1: neu oder Umzug. Speichert nichts, zeigt nur den Weg zum Umzug */
export function StartFrage({
  wechsel,
  setWechsel,
  euer,
}: {
  wechsel: boolean | null;
  setWechsel: (wert: boolean | null) => void;
  /** Einzelunternehmen und GbR ermitteln den Gewinn mit EÜR (#639) */
  euer: boolean;
}) {
  return (
    <>
      <Frage
        frage="Fängst du neu an oder wechselst du von einem anderen Programm?"
        optionen={[
          { value: false, label: "Ich fange neu an" },
          { value: true, label: "Ich wechsle von einem anderen Programm" },
        ]}
        hinweis="Haben speichert diese Antwort nicht. Den Umzug startest du jederzeit unter Einstellungen › Import."
        wert={wechsel}
        onChange={setWechsel}
        unbekannt="Später entscheiden"
      />
      {wechsel && (
        <div className="stack einrichtung-umzug">
          <p>
            Rechnungen, Belege, Kontakte und Buchungen aus Lexware Office, sevDesk, BuchhaltungsButler, Accountable oder WISO übernimmst du unter{" "}
            <Link to="/einstellungen" search={{ bereich: "import" }}>
              Einstellungen › Import
            </Link>
            . Haben beginnt dann mit dem Tag, ab dem du hier buchst.
          </p>
          {euer && (
            <p className="small muted">
              Einen Kontostand zum Start buchst du mit EÜR nicht: Die EÜR zählt nur Einnahmen und Ausgaben (§ 4 Abs. 3 EStG). Die Bank beginnt mit den Umsätzen
              ab dem Start.
            </p>
          )}
        </div>
      )}
    </>
  );
}

/**
 * Schritte nach „Dein Unternehmen“: die Fragen der Bereiche in `gruppen`, bei mehreren je ein Abschnitt mit Überschrift.
 * „Nein“ blendet die Menüpunkte aus, „Ja“ zeigt sie, „weiß ich noch nicht“ lässt sie, wie sie sind. Gibt es die Menüpunkte
 * bei der Rechtsform aus Schritt 1 nicht, fehlt die Frage (`bereichGefragt`), etwa die Pauschalen in der GmbH.
 */
export function BereichFragen({
  gruppen,
  bereiche,
  setzen,
  rechtsform,
}: {
  gruppen: readonly BereichGruppe[];
  bereiche: Antworten["bereiche"];
  setzen: (id: BereichId, wert: boolean | null) => void;
  rechtsform: Rechtsform;
}) {
  const id = useId();
  const fragen = (gruppe: BereichGruppe) =>
    BEREICHE.filter((bereich) => bereich.gruppe === gruppe && bereichGefragt(bereich, rechtsform)).map((bereich) => (
      <Frage
        key={bereich.id}
        frage={bereich.frage}
        hinweis={bereich.wirkung}
        optionen={JA_NEIN}
        wert={bereiche[bereich.id] ?? null}
        onChange={(wert) => setzen(bereich.id, wert)}
        unbekannt="Weiß ich noch nicht"
        kurz
      />
    ));
  if (gruppen.length === 1) {
    return (
      <section className="form-section einrichtung-fragen" aria-labelledby="einrichtung-schritt">
        {fragen(gruppen[0]!)}
      </section>
    );
  }
  return gruppen.map((gruppe, i) => (
    <section key={gruppe} className="form-section einrichtung-fragen" aria-labelledby={`${id}-${i}`}>
      <h3 id={`${id}-${i}`}>{gruppe}</h3>
      {fragen(gruppe)}
    </section>
  ));
}
