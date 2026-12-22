import { gueltigesZahlungsziel } from "../lib/invoice.ts";
import { DauerbelegKostenstellen } from "./DauerbelegKostenstellen.tsx";
import type { KostenstellenWahlwert } from "./KostenstelleWahl.tsx";
import { amountError, dauerbelegSummen, KLEINBETRAG_GRENZE, KLEINBETRAG_HINWEIS, parseEuro, type Rechtsform, recurrenceParts } from "@haben/core";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { savedAsChoice, type ContactChoice } from "./ContactCombobox.tsx";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { DauerbelegVorschau } from "./DauerbelegVorschau.tsx";
import { NewContactDialog } from "./NewContactDialog.tsx";
import { bruttoLesbar, kleinbetraegeAus, type Betragszeile } from "../lib/betragszeile.ts";
import { type DauerbelegValues, dauerbelegPlatzhalter, flaechenBetraege, formularBetraege, naechsteTermine, satzSchonDarueber } from "../lib/dauerbeleg.ts";
import { flaecheZeileFehler } from "../lib/flaeche.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { DAUERBELEG_ABSCHNITT_ID, DAUERBELEG_FELDER, DauerbelegAbschnitte } from "./DauerbelegAbschnitte.tsx";
import type { SteuerNachweis } from "./DauerbelegDokument.tsx";
import { DauerbelegPositionen } from "./DauerbelegPositionen.tsx";
import { DauerbelegDaten, type DauerbelegState, DauerbelegTermine } from "./DauerbelegTeile.tsx";
import { betragAus, useBetraege } from "./use-dauerbeleg-betraege.ts";
import { type Aktion, useAbschnitte } from "./use-abschnitte.ts";
import { type SichtcheckTreffer, useSichtcheckSpeichern } from "./use-sichtcheck-speichern.ts";

/** ID des Formulars: Speichern steht im Seitenkopf und in der Leiste am Handy (`form`) */
export const DAUERBELEG_FORM_ID = "dauerbeleg-form";

/** Länge des Lieferantennamens wie auf dem Server (`supplierName` in `server/modules/belege/dauerbelege.ts`) */
const LIEFERANT_MAX = 200;

/** Rückfrage vor dem Sperren (#3386): „Abbrechen“ speichert nicht, „Trotzdem speichern“ legt den Dauerbeleg an */
export function SichtcheckRueckfrage({
  treffer,
  onSpeichern,
  onAbbrechen,
}: {
  treffer: readonly SichtcheckTreffer[];
  onSpeichern: () => void;
  onAbbrechen: () => void;
}) {
  return (
    <ConfirmDialog
      open
      title="Dieser Beleg wird Vorlagegrundlage und danach gesperrt — jetzt sichten/korrigieren?"
      confirmLabel="Trotzdem speichern"
      onConfirm={onSpeichern}
      onClose={onAbbrechen}
    >
      <p>
        Betroffen: {treffer.map((t) => t.name).join(", ")}. Nach dem Speichern gilt der Beleg als „In Vorlage übernommen“ und lässt sich weder buchen noch
        löschen. Brich ab, sichte oder korrigiere ihn und speichere den Dauerbeleg danach erneut.
      </p>
    </ConfirmDialog>
  );
}

/**
 * Formular für einen Dauerbeleg wie die Serie (DESIGN.md, Beleg-Editoren): Vorlagedaten, Termine, Positionen, das Seltene
 * eingeklappt; daneben der nächste Beleg und `seite`. Beim Anlegen ist der Vertrag Pflicht, beim Ändern ersetzt eine neue
 * Datei ihn nur für künftige Belege.
 */
export function DauerbelegForm({
  initial,
  stammdaten: { suppliers, categories, kostenstellen, kleinunternehmer, rechtsform },
  vorlage: { isNew, withoutFile = false, vertrag = null, datei = null, laeuft = true },
  busy,
  run,
  erfolg,
  seite,
  onSubmit,
  onDirtyChange,
  sichtcheck,
}: {
  initial: DauerbelegValues;
  stammdaten: {
    suppliers: ContactChoice[];
    categories: { value: string; label: string }[];
    kostenstellen: readonly KostenstellenWahlwert[];
    kleinunternehmer: boolean;
    rechtsform: Rechtsform;
  };
  vorlage: {
    isNew: boolean;
    /** Übernommene Vorlage ohne Datei: Die Datei ist vor dem Fortsetzen nötig */
    withoutFile?: boolean;
    /** Die hinterlegte Datei einer gespeicherten Vorlage, am Feld verlinkt */
    vertrag?: { href: string; name: string; groesse: string } | null;
    /** Die Datei eines Belegs (#3298): Sie steht fest und wird nicht hochgeladen; die Vorlage hängt danach an derselben Datei */
    datei?: { href: string; name: string; groesse: string } | null;
    /**
     * Ob die Vorlage aktiv ist. Pausiert oder beendet entsteht am nächsten Termin kein Beleg, Fortsetzen macht beim ersten
     * Termin ab heute weiter: Die Karte „Nächster Beleg“ fehlt dann, statt einen Termin zu nennen, an dem nichts entsteht
     */
    laeuft?: boolean;
  };
  busy: boolean;
  run: Aktion;
  /** Meldung nach dem Speichern */
  erfolg?: string;
  /** In der Spalte neben dem Formular, unter dem nächsten Beleg: angelegte Belege, Herkunft aus sevDesk */
  seite?: ReactNode;
  onSubmit: (values: DauerbelegValues, file: File | null) => Promise<unknown>;
  /** Meldet ungespeicherte Änderungen an die Seite; nach dem Neuaufbau mit dem gespeicherten Stand wieder false */
  onDirtyChange?: (dirty: boolean) => void;
  /** Sichtcheck vor dem Speichern (#3386): offene Originale, die neu gesperrt würden; ohne Treffer wird nicht gefragt */
  sichtcheck?: (file: File | null) => Promise<SichtcheckTreffer[]>;
}) {
  const [v, setV] = useState<DauerbelegState>(() => dauerbelegState(initial));
  const set = (patch: Partial<DauerbelegState>) => setV((prev) => ({ ...prev, ...patch }));
  /** Getippter Name, wenn der Dialog für einen neuen Lieferanten offen ist; null = geschlossen */
  const [newSupplierName, setNewSupplierName] = useState<string | null>(null);
  const { nachweis, amounts, chooseNachweis, updateAmount, updateKostenstelle, removeAmount, addRate, addFlaeche } = useBetraege(initial);
  const fileRef = useRef<HTMLInputElement>(null);
  // Ob eine Datei gewählt ist, für die Prüfung beim Speichern; die Datei selbst liest submit aus fileRef
  const [hasFile, setHasFile] = useState(false);
  // Ein ungültig getipptes Datum lässt den letzten gültigen Termin stehen; seine Werte gehören dann nicht ins Menü
  const [terminUngueltig, setTerminUngueltig] = useState(false);
  // Ein vertipptes Ende lässt das vorige in `v` stehen: Die folgenden Termine richteten sich sonst nach einem Ende, das nicht mehr gilt
  const [endeUngueltig, setEndeUngueltig] = useState(false);
  // Ein vertippter Vertragsbeginn ebenso: Der Hinweis zum Termin richtete sich sonst nach einem Wert, der so nicht getippt ist
  const [startUngueltig, setStartUngueltig] = useState(false);
  const platzhalter = dauerbelegPlatzhalter(terminUngueltig ? "" : v.nextDate);
  const pickSupplier = (supplier: ContactChoice | null) =>
    set(supplier ? { supplierContactId: supplier.id, supplierName: supplier.name, supplierUstId: supplier.ustId } : { supplierContactId: null });

  const klein = nachweis === "kleinbetrag" ? kleinbetraegeAus(amounts) : [];
  const parsed = amounts.map((a, i) => betragAus(a, nachweis, klein[i]));
  // Eine Fläche an der Entnahme teilt ihren Betrag (#2812): die Entnahme folgt dem Satz, die Position behält den Rest
  const sums = dauerbelegSummen(flaechenBetraege(parsed, amounts).betraege);
  const ungueltig = parsed.some((a, i) => amounts[i]!.flaeche === undefined && !a.valid);
  const fehler = dauerbelegErrors(v, amounts, nachweis, ungueltig, sums.gross, isNew && !hasFile && !datei);
  const { form, error, check } = useSubmitCheck(fehler);
  const abschnitte = useAbschnitte({ ids: DAUERBELEG_ABSCHNITT_ID, felder: DAUERBELEG_FELDER, formId: DAUERBELEG_FORM_ID, busy, runAction: run });
  // Rückfrage vor dem Sperren (#3386): offene Originale, die mit dem Speichern neu „In Vorlage übernommen“ würden
  const { rueckfrage, speichern, bestaetigen, abbrechen } = useSichtcheckSpeichern({ sichtcheck, run: abschnitte.run, onSubmit, erfolg });
  // Nach einem Fehler beim Speichern steht der Fokus wieder im gesperrten Feld
  useFokusNachSperre(busy);
  // Ob die Steuer von Hand kam und welcher Betrag zuletzt eingegeben wurde, speichert Haben nicht: Zurückgetippt ist nichts offen
  const betraege = amounts.map(({ key: _key, taxTouched: _taxTouched, basis: _basis, ...a }) => a);
  useAenderungenMelden({ v, nachweis, betraege }, hasFile, onDirtyChange);

  function submit(event: FormEvent) {
    event.preventDefault();
    abschnitte.vorPruefung(fehler);
    if (!check()) return;
    void speichern(formularWerte(v, amounts, parsed, nachweis), fileRef.current?.files?.[0] ?? null);
  }

  return (
    <div className="editor-grid serie-grid">
      <form ref={form} id={DAUERBELEG_FORM_ID} className="stack" onSubmit={submit} aria-label="Dauerbeleg" noValidate>
        {/* Gesperrt, solange gespeichert oder pausiert wird: Danach baut die Seite das Formular mit dem neuen `updatedAt` im
            `key` neu auf, und was man bis dahin tippt, ginge verloren (#1793) */}
        <fieldset className="stack fieldset-plain" disabled={busy}>
          <DauerbelegDaten
            v={v}
            set={set}
            error={error}
            suppliers={suppliers}
            rechtsform={rechtsform}
            pickSupplier={pickSupplier}
            onCreateSupplier={setNewSupplierName}
            platzhalter={platzhalter}
            dokument={{ isNew, withoutFile, datei, fileRef, setHasFile, nachweis, chooseNachweis, kleinunternehmer, aktuell: vertrag }}
          />
          <DauerbelegTermine
            v={v}
            set={set}
            error={error}
            isNew={isNew}
            onTerminUngueltig={setTerminUngueltig}
            onEndeUngueltig={setEndeUngueltig}
            onStartUngueltig={setStartUngueltig}
            startUngueltig={startUngueltig}
          />
          <DauerbelegPositionen
            error={error}
            categories={categories}
            amounts={amounts}
            platzhalter={platzhalter}
            parsed={parsed}
            nachweis={nachweis}
            sums={sums}
            updateAmount={updateAmount}
            removeAmount={removeAmount}
            addRate={addRate}
            addFlaeche={addFlaeche}
          />
          <DauerbelegAbschnitte v={v} set={set} error={error} platzhalter={platzhalter} abschnitt={abschnitte.abschnitt}>
            <DauerbelegKostenstellen kostenstellen={kostenstellen} amounts={amounts} updateKostenstelle={updateKostenstelle} />
          </DauerbelegAbschnitte>
        </fieldset>
      </form>
      <div className="stack">
        {laeuft && <DauerbelegVorschau v={v} gross={sums.gross} termine={terminUngueltig || endeUngueltig ? [] : naechsteTermine(v, 3)} />}
        {seite}
      </div>
      <NewContactDialog
        rolle="lieferant"
        name={newSupplierName}
        prefill={{ name: v.supplierName, ...(v.supplierUstId ? { ustId: v.supplierUstId } : {}) }}
        onSaved={(saved) => pickSupplier(savedAsChoice(saved))}
        onPickExisting={(id) => pickSupplier(suppliers.find((c) => c.id === id) ?? null)}
        onClose={() => setNewSupplierName(null)}
      />
      {rueckfrage && <SichtcheckRueckfrage treffer={rueckfrage.treffer} onSpeichern={bestaetigen} onAbbrechen={abbrechen} />}
    </div>
  );
}

/** Ungespeichert ist, was vom Stand beim Aufbau abweicht, und eine gewählte Datei; zurückgetippt ist nichts mehr offen */
function useAenderungenMelden(stand: unknown, hasFile: boolean, onDirtyChange?: (dirty: boolean) => void) {
  const jetzt = JSON.stringify(stand);
  const [anfang] = useState(jetzt);
  const dirty = hasFile || jetzt !== anfang;
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
}

/** Was das Formular beim Speichern schickt: Eingaben getrimmt und die Zeilen als Positionen (#1975, #2812, #3274); exportiert für den Test */
export function formularWerte(
  v: DauerbelegState,
  amounts: readonly Betragszeile[],
  parsed: ReturnType<typeof betragAus>[],
  nachweis: SteuerNachweis,
): DauerbelegValues {
  const { anchorDayManuell: _manuell, anchorDay, ...rest } = v;
  const wochen = recurrenceParts(v.recurrence).weeks !== null;
  return {
    ...rest,
    name: v.name.trim(),
    supplierName: v.supplierName.trim(),
    supplierUstId: v.supplierUstId.trim(),
    reference: v.reference.trim(),
    // Jede Zeile trägt ihre Kategorie und ist damit eine Position (#1975, #355); die Prüfung oben verlangt sie. Eine
    // Fläche teilt ihre Position und schreibt die Entnahme als eigene Zeile (#2812).
    amounts: formularBetraege(parsed, amounts),
    taxShown: nachweis === "ausweis",
    kleinbetrag: nachweis === "kleinbetrag",
    // Wochen kennen keinen Ankertag: Dort gilt wie bisher der Tag des Termins (#3390)
    anchorDay: wochen ? Number(v.nextDate.slice(8, 10)) : Number(anchorDay),
    startDate: v.startDate || null,
    endDate: v.endDate || null,
    dueDays: Number(v.dueDays),
  };
}

function dauerbelegState({ amounts: _amounts, taxShown: _taxShown, kleinbetrag: _kleinbetrag, ...values }: DauerbelegValues): DauerbelegState {
  return {
    ...values,
    startDate: values.startDate ?? "",
    endDate: values.endDate ?? "",
    dueDays: String(values.dueDays),
    anchorDay: String(values.anchorDay),
    anchorDayManuell: false,
  };
}

/** Fehler je Feld für die Prüfung beim Speichern; null, wo alles stimmt */
export function dauerbelegErrors(
  v: DauerbelegState,
  amounts: Betragszeile[],
  nachweis: SteuerNachweis,
  ungueltig: boolean,
  gross: number,
  fileMissing: boolean,
): Record<string, string | null> {
  const BETRAG = amountError("den Betrag", 85_000);
  const taxShown = nachweis === "ausweis";
  const nurBrutto = nachweis === "kleinbetrag";
  const kein = (text: string) => parseEuro(text) === null || parseEuro(text)! < 0;
  // Eine Fläche hängt an der Kategorie ihrer Position (#2875): Der Hinweis steht an der sichtbaren Position, nicht erst nach
  // dem Speichern an der ausgeblendeten Entnahme
  const kategorieVon = (zeile: Betragszeile) => amounts.find((z) => z.zeilenKey === zeile.parentKey)?.category ?? "";
  return {
    ...Object.fromEntries(
      amounts.flatMap((a, i) => [
        // Eine Entnahme mit Fläche trägt ihre Beträge aus der Fläche (#2812), sie hat keine eigenen Betragsfelder
        ...(a.flaeche
          ? [[`flaeche-${a.key}`, flaecheZeileFehler(kategorieVon(a), a.flaeche)]]
          : [
              [`kategorie-${a.key}`, a.category ? null : "Wähle die Kategorie."],
              [`netto-${a.key}`, !nurBrutto && kein(a.net) ? BETRAG : null],
              [`steuer-${a.key}`, taxShown && kein(a.tax) ? BETRAG : null],
              // Ein vertipptes Brutto lässt die vorigen Beträge stehen; gespeichert würde dann etwas anderes als eingegeben
              [`brutto-${a.key}`, (taxShown && !bruttoLesbar(a)) || (nurBrutto && kein(a.gross)) ? BETRAG : null],
            ]),
        [
          `satz-${a.key}`,
          !satzSchonDarueber(amounts, i)
            ? null
            : taxShown || nurBrutto
              ? "Diesen Satz gibt es schon in einer Zeile darüber."
              : "Ohne Steuerausweis steht jede Kategorie nur einmal. Fasse die Beträge in einer Position zusammen.",
        ],
      ]),
    ),
    summe: ungueltig ? null : gross <= 0 ? "Der Betrag je Beleg muss über 0 liegen." : nurBrutto && gross > KLEINBETRAG_GRENZE ? KLEINBETRAG_HINWEIS : null,
    name: v.name.trim() === "" ? "Trag eine Bezeichnung ein, etwa Büromiete Hafenstraße." : null,
    supplier:
      v.supplierName.trim() === ""
        ? "Trag den Lieferanten ein."
        : v.supplierName.trim().length > LIEFERANT_MAX
          ? `Der Name hat höchstens ${LIEFERANT_MAX} Zeichen.`
          : null,
    nextDate: v.nextDate ? null : "Wähle den Tag des ersten Belegs.",
    // Wochen haben keinen Ankertag: Das Feld ist ausgeblendet und sperrt das Speichern nicht (#3390)
    anchorDay: recurrenceParts(v.recurrence).weeks !== null || ankerTagGueltig(v.anchorDay) ? null : ANKERTAG_FEHLER,
    // Der Vertragsbeginn liegt nach dem Ende: Paar-Regel wie auf dem Server (`dauerbelegProbleme`, #3274)
    startDate: v.startDate && v.endDate && v.startDate > v.endDate ? "Der Vertragsbeginn liegt nach dem Ende." : null,
    endDate: v.endDate && v.endDate < v.nextDate ? "Wähle einen Tag ab dem ersten Beleg." : null,
    due: gueltigesZahlungsziel(v.dueDays) ? null : "Trag ganze Tage von 0 bis 120 ein.",
    file: fileMissing ? "Wähle den Vertrag oder die Dauerrechnung." : null,
  };
}

/** Ankertag: ganze Zahl von 1 bis 31 (#3390) */
const ANKERTAG_FEHLER = "Trag einen Tag von 1 bis 31 ein.";

function ankerTagGueltig(text: string): boolean {
  const tag = Number(text);
  return text.trim() !== "" && Number.isInteger(tag) && tag >= 1 && tag <= 31;
}
