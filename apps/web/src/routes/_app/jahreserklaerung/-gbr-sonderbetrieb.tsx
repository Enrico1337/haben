import {
  amountError,
  ANLAGE_SE_ZEILE,
  kalenderjahrZeitraum,
  formatEuro,
  parseEuro,
  SONDERBETRIEB_ARTEN,
  SONDERBETRIEB_UNTERARTEN,
  type SonderbetriebArt,
  type SonderbetriebUnterart,
  VERGUETUNG_UNTERARTEN,
} from "@haben/core";
import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { DatumFeld } from "../../../components/DatumFeld.tsx";
import { Select } from "../../../components/Select.tsx";
import { Field } from "../../../components/Field.tsx";
import { EinklappAbschnitt } from "../../../components/firma/EinklappAbschnitt.tsx";
import { GbrPartnerSelect } from "../../../components/GbrPartnerSelect.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { ScrollTable } from "../../../components/ScrollTable.tsx";
import type { Data } from "../../../components/jahreserklaerung/typen.ts";
import { formatDate } from "../../../lib/format.ts";
import { useAction } from "../../../lib/use-action.ts";
import { datumFehler, useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { deleteGbrSpecialItemFn, saveGbrSpecialItemFn } from "../../../server/functions/gbr.ts";
import { BelegVerweis, type BelegWahl, belegText } from "./-gbr-sonderbetrieb-beleg.tsx";
import { SonderbetriebHinweis } from "./-gbr-sonderbetrieb-hinweis.tsx";

type Report = NonNullable<Data["gbr"]>;
type Posten = Report["sonderposten"][number];

/** Art eines Postens wie auf der Seite, mit Unterart: „Sondervergütung: Tätigkeit“, „Sonderbetriebsausgabe: Zinsen“ */
export function artText(p: Pick<Posten, "kind" | "subkind">): string {
  return p.subkind ? `${SONDERBETRIEB_ARTEN[p.kind]}: ${SONDERBETRIEB_UNTERARTEN[p.subkind]}` : SONDERBETRIEB_ARTEN[p.kind];
}

/**
 * Auswahl im Formular als „Art:Unterart“: je Unterart der Sondervergütung eine Wahl mit ihrer Zeile der Anlage SE 2025, dann
 * Einnahme, Ausgabe und Zinsen als Ausgabe mit Unterart. Ohne Vorauswahl, damit niemand eine Sondervergütung ungewollt
 * als Tätigkeit speichert.
 */
export const artWahl = (year: number) => [
  ...VERGUETUNG_UNTERARTEN.map((u) => ({
    value: `verguetung:${u}`,
    label: artText({ kind: "verguetung", subkind: u }) + (year === 2025 ? ` (Anlage SE Zeile ${ANLAGE_SE_ZEILE[u]})` : ""),
  })),
  { value: "einnahme", label: SONDERBETRIEB_ARTEN.einnahme },
  { value: "ausgabe", label: SONDERBETRIEB_ARTEN.ausgabe },
  { value: "ausgabe:zinsen", label: artText({ kind: "ausgabe", subkind: "zinsen" }) },
];

/** Art und Unterart zur Wahl im Formular */
export function artAusWahl(wahl: string): { kind: SonderbetriebArt; subkind: SonderbetriebUnterart | null } {
  const [kind, subkind] = wahl.split(":");
  return { kind: kind as SonderbetriebArt, subkind: (subkind as SonderbetriebUnterart | undefined) ?? null };
}

/** Sonderbetrieb je Gesellschafter (#2541): Sondervergütungen, Sonderbetriebseinnahmen und -ausgaben, nicht im Journal */
export function Sonderbetrieb({ report }: { report: Report }) {
  const namen = new Map(report.rows.map((p) => [p.number, p.name]));
  // Zu, bis man ihn braucht: Sonderbetrieb hat nicht jede GbR, und zu tun ist darin nichts (DESIGN.md, Aufklappen)
  const [offen, setOffen] = useState(false);
  const anzahl = report.sonderposten.length;
  return (
    <EinklappAbschnitt
      id="gbr-sonderbetrieb"
      titel={`Sonderbetrieb ${report.year}`}
      kurz={anzahl === 0 ? "keine Posten" : anzahl === 1 ? "1 Posten" : `${anzahl} Posten`}
      offen={offen}
      onOffen={setOffen}
    >
      <div className="stack">
        <SonderbetriebHinweis />
        {anzahl > 0 && <PostenTabelle posten={report.sonderposten} namen={namen} />}
        {report.rows.length > 0 && <PostenForm year={report.year} partners={report.rows} offen={offen} />}
      </div>
    </EinklappAbschnitt>
  );
}

function PostenTabelle({ posten, namen }: { posten: readonly Posten[]; namen: ReadonlyMap<number, string> }) {
  const router = useRouter();
  const loeschen = useServerFn(deleteGbrSpecialItemFn);
  const { run, notice, busy } = useAction();
  const [frage, setFrage] = useState<Posten | null>(null);
  return (
    <>
      <ScrollTable className="report-table">
        <thead>
          <tr>
            <th scope="col">Datum</th>
            <th scope="col">Gesellschafter</th>
            <th scope="col">Art</th>
            <th scope="col">Text</th>
            <th scope="col">Beleg</th>
            <th scope="col" className="num">
              Betrag
            </th>
            <th scope="col">
              <span className="visually-hidden">Aktion</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {posten.map((p) => (
            <tr key={p.id}>
              <td>{formatDate(p.date)}</td>
              <td>
                {p.partnerNumber} · {namen.get(p.partnerNumber)}
              </td>
              <td>{artText(p)}</td>
              <th scope="row">{p.text}</th>
              <td>
                {p.documentId && p.beleg ? (
                  <Link to="/belege/$id" params={{ id: p.documentId }}>
                    {belegText(p.beleg)}
                  </Link>
                ) : (
                  "–"
                )}
              </td>
              <td className="num">{formatEuro(p.amount)}</td>
              <td>
                <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => setFrage(p)}>
                  Löschen
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </ScrollTable>
      <NoticeBanner notice={notice} />
      <ConfirmDialog
        open={frage !== null}
        title="Posten löschen?"
        confirmLabel="Löschen"
        danger
        facts={frage ? [{ label: artText(frage), value: `${frage.text}, ${formatEuro(frage.amount)}`, strong: true }] : []}
        onConfirm={() =>
          frage &&
          void run(async () => {
            await loeschen({ data: { id: frage.id } });
            await router.invalidate({ sync: true });
          })
        }
        onClose={() => setFrage(null)}
      >
        <p>Das Änderungsprotokoll behält den Posten.</p>
      </ConfirmDialog>
    </>
  );
}

/** Fehler je Feld des Formulars, geprüft beim Absenden (DESIGN.md, Gesperrte Knöpfe); der Server prüft dasselbe noch einmal */
export function postenFehler(posten: { partner: number | undefined; wahl: string; date: string; betrag: string; text: string }, year: number) {
  const amount = parseEuro(posten.betrag);
  const { von, bis } = kalenderjahrZeitraum(year);
  return {
    partner: posten.partner === undefined ? "Wähle den Gesellschafter." : null,
    kind: posten.wahl === "" ? "Wähle die Art, bei einer Sondervergütung auch, wofür sie gezahlt wird." : null,
    date: datumFehler(posten.date, von, bis),
    amount: amount === null || amount <= 0 ? amountError("einen Betrag über 0", 120_000) : amount > 100_000_000_000 ? "Betrag zu groß." : null,
    text: posten.text.trim() === "" ? "Trag einen Text ein, etwa Büromiete." : null,
  };
}

function PostenForm({ year, partners, offen }: { year: number; partners: Report["rows"]; offen: boolean }) {
  const router = useRouter();
  const save = useServerFn(saveGbrSpecialItemFn);
  const { run, notice, busy, setNotice } = useAction();
  const [partner, setPartner] = useState<number | undefined>(undefined);
  const [wahl, setWahl] = useState("");
  const [date, setDate] = useState("");
  const [betrag, setBetrag] = useState("");
  const [text, setText] = useState("");
  const [beleg, setBeleg] = useState<BelegWahl | null>(null);
  const jahr = kalenderjahrZeitraum(year);
  const { form, error, check } = useSubmitCheck(postenFehler({ partner, wahl, date, betrag, text }, year), { feldregeln: true });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = parseEuro(betrag);
    if (!check() || partner === undefined || amount === null) return;
    void run(async () => {
      await save({ data: { year, posten: { partnerNumber: partner, date, ...artAusWahl(wahl), amount, text, documentId: beleg?.id ?? null } } });
      setPartner(undefined);
      setWahl("");
      setDate("");
      setBetrag("");
      setText("");
      setBeleg(null);
      await router.invalidate({ sync: true });
      setNotice({ tone: "ok", text: "Posten gespeichert." });
    });
  }
  return (
    <form ref={form} className="stack" aria-label="Posten im Sonderbetrieb erfassen" onSubmit={submit} noValidate>
      <div className="form-grid">
        <GbrPartnerSelect partners={partners} value={partner} onChange={setPartner} error={error("partner")} />
        <Field label="Art" error={error("kind")}>
          {(control) => <Select {...control} name="kind" required value={wahl || null} onChange={setWahl} options={artWahl(year)} placeholder="Art wählen" />}
        </Field>
        <Field label="Datum" error={error("date")}>
          {(control) => <DatumFeld {...control} name="date" min={jahr.von} max={jahr.bis} required value={date} onChange={setDate} />}
        </Field>
        <Field label="Betrag" error={error("amount")}>
          {(control) => <input {...control} name="amount" inputMode="decimal" required value={betrag} onChange={(e) => setBetrag(e.target.value)} />}
        </Field>
        <Field label="Text" error={error("text")}>
          {(control) => <input {...control} name="text" maxLength={200} required value={text} onChange={(e) => setText(e.target.value)} />}
        </Field>
        <BelegVerweis year={year} offen={offen} value={beleg} onChange={setBeleg} />
      </div>
      <button type="submit" className="btn" disabled={busy}>
        Posten speichern
      </button>
      <NoticeBanner notice={notice} />
    </form>
  );
}
