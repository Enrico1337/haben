import {
  type Auslandsort,
  fahrtKilometergeld,
  formatEuro,
  homeofficeSatz,
  jahrespauschaleArbeitszimmer,
  jahrespauschaleNochNicht,
  MONTHS,
  REISETAG_LABEL,
  verpflegungBetrag,
  verpflegungSaetze,
  type Reisetag,
  kalenderjahrZeitraum,
} from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { createContext, useContext, useState, type FormEvent } from "react";
import { searchOptions } from "../../lib/combobox.ts";
import { errorMessage } from "../../lib/format.ts";
import { land } from "../../lib/land.ts";
import type { Notice } from "../../lib/use-action.ts";
import { datumFehler, monatFehler, useSubmitCheck } from "../../lib/use-submit-check.ts";
import { createPauschaleFn, type getPauschalen } from "../../server/functions/pauschalen.ts";
import { Combobox } from "../../components/Combobox.tsx";
import { EntfernungForm } from "../../components/EntfernungForm.tsx";
import { Field } from "../../components/Field.tsx";
import { FieldGroup } from "../../components/FieldGroup.tsx";
import { MonthPicker } from "../../components/MonthPicker.tsx";
import { DatumFeld } from "../../components/DatumFeld.tsx";

export type Data = Awaited<ReturnType<typeof getPauschalen>>;

export const parseKm = (value: string) => Number(value.replace(/\./g, "").replace(",", "."));

/** KOST1 der Seite für die Pauschale, die das Formular bucht (#484); leer: ohne Kostenstelle */
export const Kost1Kontext = createContext("");

/** Sendet die Eingabe, lädt neu und meldet das Ergebnis */
export function useSubmit(onNotice: (n: Notice) => void) {
  const router = useRouter();
  const kost1Id = useContext(Kost1Kontext);
  const create = useServerFn(createPauschaleFn);
  const [busy, setBusy] = useState(false);
  async function submit(input: Parameters<typeof create>[0]["data"], form: HTMLFormElement, label: string) {
    setBusy(true);
    onNotice(null);
    try {
      const result = await create({ data: { ...input, kost1Id: kost1Id || null } });
      await router.invalidate();
      form.reset();
      onNotice({ tone: "ok", text: `${label} über ${formatEuro(result.amount)} gebucht.` });
      return true;
    } catch (error) {
      onNotice({ tone: "danger", text: errorMessage(error) });
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, submit };
}

/** Heute im laufenden Jahr, sonst der letzte Tag des gewählten Jahres */
// biome-ignore lint/complexity/useMathMinMax: ISO-Daten sind Zeichenketten, Math.min passt nicht
export const defaultDate = (data: Data) => (kalenderjahrZeitraum(data.year).bis < data.today ? kalenderjahrZeitraum(data.year).bis : data.today);

export function HomeofficeForm({ data, onNotice }: { data: Data; onNotice: (n: Notice) => void }) {
  const { busy, submit } = useSubmit(onNotice);
  const satz = homeofficeSatz(data.year);
  const [month, setMonth] = useState(defaultDate(data).slice(0, 7));
  const [tage, setTage] = useState("");
  const n = Number(tage) || 0;
  const rest = data.homeoffice.maxTage - data.homeoffice.tage;
  const { form, error, check } = useSubmitCheck({
    month: monatFehler(month, `${data.year}-01`, defaultDate(data).slice(0, 7)),
    tage: tage === "" ? "Trag die Tage ein." : n === 0 ? "Mindestens ein Tag." : null,
  });

  if (!satz) {
    return (
      <p className="muted" style={{ margin: 0 }}>
        Die Homeoffice-Pauschale gibt es erst ab 2020.
      </p>
    );
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    const element = event.currentTarget;
    const description = String(new FormData(element).get("description") ?? "").trim();
    void submit({ art: "homeoffice", month, tage: n, description }, element, "Homeoffice-Pauschale").then((ok) => ok && setTage(""));
  }

  return (
    <form ref={form} className="stack" style={{ gap: 12 }} onSubmit={onSubmit} aria-label="Homeoffice-Pauschale" noValidate>
      <p className="small muted" style={{ margin: 0 }}>
        {formatEuro(satz.proTag)} für jeden Tag, an dem du überwiegend zu Hause gearbeitet hast, höchstens {satz.maxTage} Tage im Jahr ({rest} übrig). Hast du
        ein häusliches Arbeitszimmer, das den Mittelpunkt deiner Arbeit bildet, setzt du stattdessen die Kosten oder die Jahrespauschale von 1.260 € an, nicht
        beides. Trag die Tage am besten jeden Monat ein.
      </p>
      <div className="form-grid">
        <Field label="Monat" error={error("month")}>
          {(control) => <MonthPicker {...control} value={month} min={`${data.year}-01`} max={defaultDate(data).slice(0, 7)} onChange={setMonth} />}
        </Field>
        <Field label="Tage im Homeoffice" error={error("tage")}>
          {(control) => <input {...control} value={tage} onChange={(e) => setTage(e.target.value.replace(/\D/g, ""))} inputMode="numeric" required />}
        </Field>
        <Field label="Notiz (optional)">{(control) => <input {...control} name="description" maxLength={300} />}</Field>
      </div>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {n > 0 ? `${formatEuro(n * satz.proTag)} buchen` : "Buchen"}
        </button>
      </div>
    </form>
  );
}

/**
 * Jahrespauschale für das häusliche Arbeitszimmer (§ 4 Abs. 5 Satz 1 Nr. 6b EStG): einmal je Jahr, 1.260 €, um 105 € je
 * vollem Kalendermonat ohne Mittelpunkt gekürzt. Kein Tag, kein Monat: die Pauschale gilt für das Jahr und wird einmal
 * gebucht; die Zahl der gewählten Monate bestimmt den Betrag.
 */
export function ArbeitszimmerForm({ data, onNotice }: { data: Data; onNotice: (n: Notice) => void }) {
  const { busy, submit } = useSubmit(onNotice);
  const jahr = data.year;
  // Die Monate selbst, nicht nur ihre Anzahl: Der Ausschluss der Tagespauschale gilt nur für sie (Nr. 6c Satz 3)
  const [monate, setMonate] = useState<number[]>([]);
  const n = monate.length;
  const betrag = jahrespauschaleArbeitszimmer(jahr, monate);
  const { form, error, check } = useSubmitCheck({
    monate: n === 0 ? "Wähl mindestens einen Monat mit Mittelpunkt." : null,
  });
  const umschalten = (monat: number) => setMonate((alt) => (alt.includes(monat) ? alt.filter((m) => m !== monat) : [...alt, monat].sort((a, b) => a - b)));

  if (jahr < 2023) {
    return (
      <p className="muted" style={{ margin: 0 }}>
        Die Jahrespauschale für das Arbeitszimmer gibt es erst ab 2023.
      </p>
    );
  }
  const zuFrueh = jahrespauschaleNochNicht(jahr, data.today);
  if (zuFrueh) {
    return (
      <p className="muted" style={{ margin: 0 }}>
        {zuFrueh}
      </p>
    );
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    const element = event.currentTarget;
    const description = String(new FormData(element).get("description") ?? "").trim();
    void submit({ art: "arbeitszimmer", jahr, monate, description }, element, "Jahrespauschale Arbeitszimmer");
  }

  return (
    <form ref={form} className="stack" style={{ gap: 12 }} onSubmit={onSubmit} aria-label="Jahrespauschale Arbeitszimmer" noValidate>
      <p className="small muted" style={{ margin: 0 }}>
        1.260 € im Jahr für ein häusliches Arbeitszimmer, das den Mittelpunkt deiner gesamten betrieblichen Tätigkeit bildet. Für jeden vollen Kalendermonat
        ohne Mittelpunkt sind es 105 € weniger; bei 11 Monaten also 1.155 €. Einmal je Jahr, nicht je Monat. Wer die tatsächlichen Kosten ansetzt, nimmt diese
        Pauschale nicht.
      </p>
      <div className="form-grid">
        <FieldGroup label="Monate mit Mittelpunkt" error={error("monate")}>
          <div className="monats-haken">
            {MONTHS.map((name, i) => (
              <label key={name} className="monats-haken-feld">
                <input type="checkbox" checked={monate.includes(i + 1)} onChange={() => umschalten(i + 1)} />
                <span>{name}</span>
              </label>
            ))}
          </div>
        </FieldGroup>
        <Field label="Notiz (optional)">{(control) => <input {...control} name="description" maxLength={300} />}</Field>
      </div>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {betrag > 0 ? `${formatEuro(betrag)} buchen` : "Buchen"}
        </button>
      </div>
    </form>
  );
}

export function FahrtForm({ data, onNotice }: { data: Data; onNotice: (n: Notice) => void }) {
  const { busy, submit } = useSubmit(onNotice);
  const [date, setDate] = useState(defaultDate(data));
  const [anlass, setAnlass] = useState("");
  const [km, setKm] = useState("");
  const fahrzeuge = land.kilometergeld.fahrzeuge;
  const [fahrzeug, setFahrzeug] = useState(fahrzeuge[0]?.id ?? "");
  const [hinUndZurueck, setHinUndZurueck] = useState(true);
  const strecke = parseKm(km);
  // Dieselbe Rechnung wie am Server (fahrtKilometergeld), damit der Knopf den gebuchten Betrag nennt
  const betrag = fahrtKilometergeld(land.kilometergeld, { datum: date, km: strecke, fahrzeug, hinUndZurueck })?.betrag ?? 0;
  const { form, error, check } = useSubmitCheck({
    date: datumFehler(date, kalenderjahrZeitraum(data.year).von, data.today),
    anlass: anlass.trim() === "" ? "Trag Anlass und Ziel ein." : null,
    km: km === "" ? "Trag die Kilometer ein." : strecke > 0 ? null : "Trag mehr als 0 Kilometer ein.",
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    void submit({ art: "fahrt", date, description: anlass.trim(), km: strecke, fahrzeug, hinUndZurueck }, event.currentTarget, "Fahrt").then((ok) => {
      if (!ok) return;
      setDate(defaultDate(data));
      setAnlass("");
      setKm("");
    });
  }

  return (
    <form ref={form} className="stack" style={{ gap: 12 }} onSubmit={onSubmit} aria-label="Fahrt mit dem Privatfahrzeug" noValidate>
      <p className="small muted" style={{ margin: 0 }}>
        {land.kilometergeld.hinweis}
      </p>
      <div className="form-grid">
        <Field label="Datum" error={error("date")}>
          {(control) => (
            <DatumFeld {...control} value={date} onChange={(wert) => setDate(wert)} min={kalenderjahrZeitraum(data.year).von} max={data.today} required />
          )}
        </Field>
        <Field label="Anlass und Ziel" error={error("anlass")}>
          {(control) => (
            <input
              {...control}
              value={anlass}
              onChange={(e) => setAnlass(e.target.value)}
              placeholder="Workshop bei Kunde, Karlsruhe"
              maxLength={300}
              required
            />
          )}
        </Field>
        <Field label="Kilometer einfach" error={error("km")}>
          {(control) => <input {...control} value={km} onChange={(e) => setKm(e.target.value.replace(/[^\d,.]/g, ""))} inputMode="decimal" required />}
        </Field>
        <Field label="Fahrzeug">
          {(control) => (
            <select {...control} value={fahrzeug} onChange={(e) => setFahrzeug(e.target.value)}>
              {fahrzeuge.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <label className="checkbox">
        <input type="checkbox" checked={hinUndZurueck} onChange={(e) => setHinUndZurueck(e.target.checked)} />
        Hin und zurück (Kilometer doppelt)
      </label>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {betrag > 0 ? `${formatEuro(betrag)} buchen` : "Buchen"}
        </button>
      </div>
    </form>
  );
}

/** Wege zur Betriebsstätte: das Formular steht in `EntfernungForm`, hier hängt es an Senden und Meldung der Seite */
export function EntfernungTab({ data, onNotice }: { data: Data; onNotice: (n: Notice) => void }) {
  const { busy, submit } = useSubmit(onNotice);
  return (
    <EntfernungForm
      year={data.year}
      monat={defaultDate(data).slice(0, 7)}
      busy={busy}
      onSubmit={(input, form) => submit({ art: "entfernung", ...input }, form, "Entfernungspauschale")}
    />
  );
}

export function VerpflegungForm({ data, onNotice }: { data: Data; onNotice: (n: Notice) => void }) {
  const { busy, submit } = useSubmit(onNotice);
  const [date, setDate] = useState(defaultDate(data));
  const [anlass, setAnlass] = useState("");
  const [tag, setTag] = useState<Reisetag>("eintaegig");
  // Land oder Ort aus dem BMF-Schreiben des Jahres, leer im Inland; bleibt nach dem Buchen für den nächsten Reisetag stehen
  const [ausland, setAusland] = useState("");
  const [suche, setSuche] = useState<string | null>(null);
  const inland = verpflegungSaetze(data.year);
  const orte: Auslandsort[] = [{ name: "", ...inland }, ...data.auslandsorte];
  const ort = orte.find((o) => o.name === ausland) ?? orte[0]!;
  const betrag = verpflegungBetrag(ort, tag);
  const { form, error, check } = useSubmitCheck({
    date: datumFehler(date, kalenderjahrZeitraum(data.year).von, defaultDate(data)),
    anlass: anlass.trim() === "" ? "Trag Anlass und Ort ein." : null,
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    void submit({ art: "verpflegung", date, description: anlass.trim(), tag, ausland: ort.name }, event.currentTarget, "Verpflegungsmehraufwand").then((ok) => {
      if (!ok) return;
      setAnlass("");
    });
  }

  return (
    <form ref={form} className="stack" style={{ gap: 12 }} onSubmit={onSubmit} aria-label="Verpflegungsmehraufwand" noValidate>
      <p className="small muted" style={{ margin: 0 }}>
        Je Reisetag im Inland {formatEuro(inland.klein)} (mehr als 8 Stunden unterwegs, An- und Abreisetag) oder {formatEuro(inland.gross)} (voller Tag), im
        Ausland die Sätze des Landes aus dem BMF-Schreiben. Gestellte Mahlzeiten kürzen die Pauschale im Einzelunternehmen nicht. Am selben Ort gibt es die
        Pauschale nur in den ersten drei Monaten. Eine Zeile je Reisetag. Übernachtungen buchst du mit der Rechnung als Beleg; eine Pauschale dafür gibt es nur
        bei Erstattung durch einen Arbeitgeber.
      </p>
      <div className="form-grid">
        <Field label="Datum" error={error("date")}>
          {(control) => (
            <DatumFeld
              {...control}
              value={date}
              onChange={(wert) => setDate(wert)}
              min={kalenderjahrZeitraum(data.year).von}
              max={defaultDate(data)}
              required
            />
          )}
        </Field>
        <Field label="Anlass und Ort" error={error("anlass")}>
          {(control) => (
            <input {...control} value={anlass} onChange={(e) => setAnlass(e.target.value)} placeholder="Kundenprojekt, München" maxLength={300} required />
          )}
        </Field>
        <Field label="Land" hint={ortHinweis(ort, data.auslandsorte.length > 0, data.year)}>
          {(control) => (
            <Combobox
              {...control}
              commitOnTab
              value={suche ?? ortName(ort)}
              onInput={setSuche}
              search={() => searchOptions(orte, suche ?? "", (o) => [ortName(o)])}
              describe={(o) => ({
                key: o.name || "inland",
                label: ortName(o),
                meta: `${formatEuro(o.gross)} voller Tag · ${formatEuro(o.klein)} An- und Abreisetag`,
                selected: o === ort,
              })}
              onPick={(o) => {
                setSuche(null);
                setAusland(o.name);
              }}
              placeholder="Land oder Stadt suchen"
              onBlur={() => setSuche(null)}
            />
          )}
        </Field>
        <Field label="Reisetag">
          {(control) => (
            <select {...control} value={tag} onChange={(e) => setTag(e.target.value as Reisetag)}>
              {(Object.keys(REISETAG_LABEL) as Reisetag[]).map((t) => (
                <option key={t} value={t}>
                  {REISETAG_LABEL[t]}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {betrag > 0 ? `${formatEuro(betrag)} buchen` : "Buchen"}
        </button>
      </div>
    </form>
  );
}

const ortName = (o: Auslandsort) => o.name || "Deutschland (Inland)";

/** Sätze des gewählten Orts, im Inland welcher Ort im Ausland zählt (BMF-Schreiben zu den Auslandsreisen) */
function ortHinweis(ort: Auslandsort, kenntAusland: boolean, jahr: number): string {
  if (ort.name) return `${formatEuro(ort.gross)} voller Tag, ${formatEuro(ort.klein)} An- und Abreisetag oder mehr als 8 Stunden (BMF-Schreiben für ${jahr}).`;
  if (!kenntAusland) return `Auslandssätze für ${jahr} kennt Haben nicht.`;
  return "Im Ausland zählt der Ort, den du vor 24 Uhr Ortszeit erreichst, am Rückreisetag und bei eintägigen Reisen der letzte Ort, an dem du gearbeitet hast. Für im BMF-Schreiben nicht erfasste Länder gilt Luxemburg, für Übersee- und Außengebiete das Mutterland. Ausdrücklich zugeordnete Staaten stehen in der Auswahl.";
}
