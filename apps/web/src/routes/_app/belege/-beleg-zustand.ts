import { parseEuro, type BasisPoints, type SelfAssessedTax } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, type FormEvent } from "react";
import { flushSync } from "react-dom";
import type { ContactChoice } from "../../../components/ContactCombobox.tsx";
import { vorsteuerAnteilWeichtAb } from "../../../components/VorsteuerAnteil.tsx";
import { isEuVatId } from "../../../components/WeitereAngaben.tsx";
import { fehlerFelder } from "../../../lib/format.ts";
import { useAction } from "../../../lib/use-action.ts";
import { useFokusNachSperre } from "../../../lib/use-fokus-nach-sperre.ts";
import { useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { saveDocument } from "../../../server/functions/documents.ts";
import { abschnittVon, type DocumentFields, type DocumentRows, useDocumentFields, useDocumentRows } from "./-beleg-felder.ts";
import { documentFieldErrors, documentFigures, documentInput, NUR_BEIM_BUCHEN, saetzeOhnePosition } from "./-beleg-pruefung.ts";
import { aenderePositionen, type Basis, beruehrteSaetze, ohneNullProzent, type PositionState, wiederNullProzent } from "./-beleg-positionen.ts";
import { basisWechseln, ohneSaetze, saetzeDerEntfernten } from "./-beleg-steuer-gehalten.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

/** Zustand, Prüfung und Speichern des Belegformulars; Buchen, Löschen und die Knöpfe stehen in DocumentForm */
export function useDocumentForm({ data, inhaber, onDirtyChange }: { data: Detail; inhaber: boolean; onDirtyChange: (dirty: boolean) => void }) {
  const { document: doc, issues } = data;
  const router = useRouter();
  const save = useServerFn(saveDocument);
  const locked = doc.status === "gebucht";
  // Die Steuerberatung sieht den Beleg wie einen gebuchten: alle Felder gesperrt, keine Knöpfe
  const readOnly = locked || !inhaber;
  // Wartet der Beleg auf die KI-Auslesung (#1735), füllen sich die Felder wie beim Auslesen gleich von selbst
  const running = doc.extractionStatus === "laeuft" || doc.extractionStatus === "wartet";
  const fields = useDocumentFields(
    doc,
    issues,
    data.amounts.map((a) => a.taxRate),
    vorsteuerAnteilWeichtAb(data.ohneVorsteuerabzug, [doc.vorsteuerAnteil, ...data.amounts.map((a) => a.vorsteuerAnteil)]),
  );
  // Alte Entwürfe können noch manuell eingegebene Steuer § 13b enthalten; festgeschriebene Beträge bleiben unverändert
  const calculateInitialTax = !readOnly && !running && Boolean(doc.reverseCharge);
  const rowState = useDocumentRows(data, calculateInitialTax);
  const { dirty, setDirty } = rowState;
  const { busy, notice, run } = useAction();
  // Gesperrt auch, solange gespeichert, gebucht oder neu ausgelesen wird: Danach baut die Seite das Formular mit dem neuen
  // `updatedAt` im `key` neu auf, und was man bis dahin tippt, ginge verloren (#1824). Nach einem Fehler steht der Fokus
  // wieder im Feld
  const fieldsDisabled = readOnly || running || busy;
  useFokusNachSperre(busy);

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const figures = documentFigures(fields, rowState, data, locked);
  const nurBeimBuchen = NUR_BEIM_BUCHEN(rowState.positionen, gelesenUnveraendert(data, rowState, Boolean(fields.reverseCharge)));
  const { form, error, pruefen, mitFeldfehlern } = useFieldCheck(documentFieldErrors(fields, rowState, figures, data.today), fields.aufklappen);
  const actions = documentActions(fields, rowState, data.suppliers);

  async function persist() {
    await save({ data: { id: doc.id, document: documentInput(fields, rowState, figures) } });
    setDirty(false);
  }

  const onSave = (event: FormEvent) => {
    event.preventDefault();
    // Ein Entwurf speichert auch ohne Kategorie und mit Rest; erst das Buchen hält dafür an
    if (!pruefen(nurBeimBuchen)) return;
    void run(() =>
      mitFeldfehlern(async () => {
        await persist();
        await router.invalidate({ sync: true });
      }),
    );
  };

  return {
    locked,
    readOnly,
    running,
    fieldsDisabled,
    ...fields,
    ...rowState,
    busy,
    notice,
    run,
    ...figures,
    form,
    error,
    pruefen,
    mitFeldfehlern,
    ...actions,
    persist,
    onSave,
  };
}

export type DocumentFormState = ReturnType<typeof useDocumentForm>;

/** Sätze ohne Position, in denen noch die gelesene Steuer steht: Sie bleiben mit der Auslesung, Speichern geht */
function gelesenUnveraendert(data: Detail, rowState: DocumentRows, reverseCharge: boolean): BasisPoints[] {
  return saetzeOhnePosition(rowState, reverseCharge).filter((satz) => {
    const gelesen = data.lautBeleg?.steuer[satz];
    return gelesen !== undefined && parseEuro(rowState.steuerLautBeleg[satz] ?? "") === gelesen;
  });
}

/** Prüfung vor dem Absenden; ein Fehler in einem Abschnitt unter den Positionen klappt ihn auf (abschnittVon) */
function useFieldCheck(fehler: Record<string, string | null>, aufklappen: (felder: readonly (string | undefined)[]) => void) {
  const { form, error, check } = useSubmitCheck(fehler);
  // Fehler in einem zugeklappten Abschnitt klappen ihn auf, bevor der Fokus das Feld sucht: Zugeklappt fände er es nicht,
  // und die Meldung bliebe unsichtbar
  const pruefen = (ohne: readonly string[] = []) => {
    const felder = Object.entries(fehler)
      .filter(([feld, text]) => text && !ohne.includes(feld))
      .map(([feld]) => feld);
    if (felder.some((feld) => abschnittVon(feld) !== null)) flushSync(() => aufklappen(felder));
    return check(ohne);
  };
  // Ebenso, wenn der Server beim Speichern oder Buchen einen Fehler an einem Feld darin meldet
  const mitFeldfehlern = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      aufklappen(fehlerFelder(error));
      throw error;
    }
  };
  return { form, error, pruefen, mitFeldfehlern };
}

/** Änderungen am Formular, die mehrere Felder betreffen oder es als geändert markieren */
export function documentActions(fields: DocumentFields, rowState: DocumentRows, suppliers: Detail["suppliers"]) {
  const { supplierUstId, supplierContactId, setSupplierContactId, setSupplierName, setSteuerOffen } = fields;
  const { basis, setBasis, setPositionen, setDirty } = rowState;

  function touch<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value);
      setDirty(true);
    };
  }

  function chooseReverseCharge(value: SelfAssessedTax | null) {
    touch(fields.setReverseCharge)(value);
    // Der Erwerb braucht die USt-IdNr. des Lieferanten aus der EU: dann liegt das Feld offen
    if (value === "ig_erwerb" && !isEuVatId(supplierUstId)) setSteuerOffen(true);
    // Die Steuer steht nicht auf der Rechnung; Haben rechnet sie aus dem Netto, 0 % gibt es bei § 13b und beim Erwerb
    // nicht. Gezahlt wird das Netto: Die Beträge stehen netto, umgeschaltet wie von Hand, sonst fehlte nach dem Abwählen
    // die festgehaltene Steuer
    if (value) {
      chooseBasis("netto");
      setPositionen(ohneNullProzent);
    } else {
      setPositionen(wiederNullProzent);
    }
  }

  /** Brutto ↔ netto: Das Netto bleibt; wo sich die Steuer eines Satzes um Cents änderte, hält Haben sie fest */
  function chooseBasis(next: Basis) {
    if (next === basis) return;
    const { positionen, halten } = basisWechseln(rowState.positionen, rowState.steuerLautBeleg, basis, next);
    const saetze = Object.keys(halten).map(Number);
    if (saetze.length > 0) rowState.setSteuerLautBeleg((prev) => ({ ...prev, ...halten }));
    for (const satz of saetze) rowState.steuerGehalten.current.add(satz);
    setPositionen(positionen);
    setBasis(next);
  }

  /** Eine festgehaltene Steuer folgt wieder den Beträgen, sobald sich einer ihres Satzes ändert oder wegfällt */
  function steuerFreigeben(saetze: readonly BasisPoints[]) {
    const frei = saetze.filter((satz) => rowState.steuerGehalten.current.delete(satz));
    if (frei.length > 0) rowState.setSteuerLautBeleg((prev) => ohneSaetze(prev, frei));
  }

  function updatePosition(key: number, patch: Partial<Omit<PositionState, "key">>) {
    setPositionen((prev) => aenderePositionen(prev, key, patch, basis, rowState.steuerLautBeleg));
    steuerFreigeben(
      beruehrteSaetze(
        rowState.positionen.find((p) => p.key === key),
        patch,
      ),
    );
    setDirty(true);
  }

  /** Entfernt die Positionen, auf die `weg` zutrifft (mit Privatanteil); ihre Sätze rechnen wieder */
  function removePositionen(weg: (p: PositionState) => boolean) {
    setPositionen((prev) => prev.filter((p) => !weg(p)));
    steuerFreigeben(saetzeDerEntfernten(rowState.positionen.filter(weg)));
    setDirty(true);
  }

  /** Gewählter Kontakt: Name und USt-IdNr. übernehmen; „frei eingetragen“ lässt die Felder stehen */
  function pickSupplier(supplier: ContactChoice | null) {
    setSupplierContactId(supplier?.id ?? null);
    if (!supplier) return;
    setSupplierName(supplier.name);
    fields.setSupplierUstId(supplier.ustId);
  }

  /** Wer den Namen von Hand ändert, meint einen anderen Lieferanten: die Verknüpfung fällt weg */
  function typeSupplierName(name: string) {
    setSupplierName(name);
    if (supplierContactId && suppliers.find((s) => s.id === supplierContactId)?.name !== name) setSupplierContactId(null);
  }

  return { touch, chooseReverseCharge, chooseBasis, updatePosition, removePositionen, pickSupplier, typeSupplierName };
}
