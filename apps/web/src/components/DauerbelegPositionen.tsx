import { flaecheMoeglich, formatEuro, PRIVATENTNAHME } from "@haben/core";
import type { CSSProperties } from "react";
import type { Betragszeile } from "../lib/betragszeile.ts";
import { dauerbelegUnterzeile, satzVergeben } from "../lib/dauerbeleg.ts";
import { entnahmenAusFlaeche, flaechenzeilenDerVorlage, flaecheAendern } from "../lib/flaeche.ts";
import { useWidthStep } from "../lib/use-width-step.ts";
import { CategoryCombobox } from "./CategoryCombobox.tsx";
import type { SteuerNachweis } from "./DauerbelegDokument.tsx";
import { DauerbelegFlaeche, flaecheMenuePunkt } from "./DauerbelegFlaeche.tsx";
import { type Fehler, RATES, type Rate } from "./DauerbelegTeile.tsx";
import { Field } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import { LineActions, LineHeader } from "./LineHeader.tsx";
import { asCombobox, PlaceholderField } from "./PlaceholderField.tsx";
import type { PlaceholderGroup } from "../lib/placeholders.ts";
import { Select } from "./Select.tsx";
import { TotalsTable } from "./TotalsTable.tsx";

/*
 * Karte „Positionen“ des Dauerbelegs (#355, DESIGN.md, Positionen eines Belegs): je Position eine Linie mit Nummer, ⋯ und
 * Mülleimer (LineHeader), darunter Beschreibung, Kategorie, Steuersatz und Beträge, jedes Feld mit seinem Namen darüber. Eine
 * Fläche steht als Unterzeile unter ihrer Position (#2812). „Position hinzufügen“ unter einer Linie, darunter die Summe je
 * Beleg.
 */

/**
 * Ab dieser Breite der Liste stehen Kategorie, Satz und Beträge in einer Reihe: Satz 96 px, drei Beträge zu 120 px und die
 * Abstände lassen der Kategorie dann noch gut 200 px. Schmaler steht die Kategorie über den übrigen Feldern.
 */
export const positionenStep = (px: number) => (px >= 720 ? "breit" : "schmal");

export function DauerbelegPositionen(props: {
  error: Fehler;
  categories: { value: string; label: string }[];
  amounts: Betragszeile[];
  /** Platzhalter für die Beschreibung der Positionen (dauerbelegPlatzhalter) */
  platzhalter: readonly PlaceholderGroup[];
  /** Netto und Steuer je Zeile in Cent, wie eingegeben: daraus folgt die Entnahme an einer Fläche */
  parsed: readonly { net: number; tax: number }[];
  nachweis: SteuerNachweis;
  sums: { net: number; tax: number; gross: number };
  updateAmount: (key: number, patch: Partial<Omit<Betragszeile, "key">>) => void;
  removeAmount: (key: number) => void;
  /** Eine Position mit Kategorie und freiem Satz der letzten (#2816, #2274) */
  addRate: () => void;
  addFlaeche: (key: number) => void;
}) {
  const { amounts, nachweis, sums, addRate } = props;
  // Eine Entnahme mit Fläche steht als Unterzeile unter ihrer Position (#2812), nicht als eigene Position
  const sichtbar = amounts.filter((a) => !dauerbelegUnterzeile(a));
  // Breite der Liste statt Size-Container (#2611): breit stehen Kategorie, Satz und Beträge in einer Reihe
  const liste = useWidthStep(positionenStep);
  return (
    <section className="card positionen-karte" aria-labelledby="dauerbeleg-positionen">
      <h2 id="dauerbeleg-positionen">Positionen</h2>
      <div className="positionen dauerbeleg-positionen" ref={liste.ref} data-breite={liste.step}>
        {sichtbar.map((a, nr) => (
          <Position key={a.key} {...props} a={a} nummer={nr + 1} letzte={nr === sichtbar.length - 1} einzige={sichtbar.length === 1} />
        ))}
        <div className="actions positionen-aktionen">
          <button
            type="button"
            className="btn"
            onClick={(event) => {
              const liste = event.currentTarget.closest(".dauerbeleg-positionen");
              addRate();
              // Der Fokus geht in die neue Position, als Erstes in ihre Kategorie
              requestAnimationFrame(() => [...(liste?.querySelectorAll<HTMLElement>(".position-row .dauerbeleg-kategorie input") ?? [])].at(-1)?.focus());
            }}
          >
            <Icon name="plus" size={16} />
            Position hinzufügen
          </button>
        </div>
      </div>
      <TotalsTable
        className="dauerbeleg-summen"
        caption="Summe je Beleg"
        rows={[{ label: "Netto", amount: formatEuro(sums.net) }, ...(nachweis !== "keine" ? [{ label: "Umsatzsteuer", amount: formatEuro(sums.tax) }] : [])]}
        total={{ label: "Gesamt je Beleg", amount: formatEuro(sums.gross) }}
      />
    </section>
  );
}

/** Sätze, die eine Position anbietet: je Kategorie einmal, eine Position in einer anderen darf denselben tragen (#2816) */
export function satzAuswahl(amounts: readonly Betragszeile[], i: number) {
  const a = amounts[i]!;
  return RATES.filter((r) => r === a.taxRate || !a.category || !satzVergeben(amounts, r, a.category, i)).map((r) => ({
    value: String(r),
    label: `${r / 100} %`,
  }));
}

/** Beschreibung der Position: optional, bis 200 Zeichen, Platzhalter setzt Haben mit dem Termin ein (#3612) */
export function BeschreibungFeld(
  props: Pick<Parameters<typeof DauerbelegPositionen>[0], "error" | "platzhalter" | "updateAmount"> & { a: Betragszeile; nummer: number },
) {
  const { error, platzhalter, updateAmount, a, nummer } = props;
  return (
    <PlaceholderField
      label="Beschreibung"
      className="dauerbeleg-beschreibung"
      placeholders={platzhalter}
      value={a.description ?? ""}
      error={error(`beschreibung-${a.key}`)}
      compact
    >
      {(control) => (
        <input
          {...asCombobox(control)}
          name={`beschreibung-${a.key}`}
          autoComplete="off"
          aria-label={`Beschreibung Position ${nummer}`}
          value={a.description ?? ""}
          maxLength={200}
          onChange={(e) => updateAmount(a.key, { description: e.target.value })}
        />
      )}
    </PlaceholderField>
  );
}

function Position(props: Parameters<typeof DauerbelegPositionen>[0] & { a: Betragszeile; nummer: number; letzte: boolean; einzige: boolean }) {
  const { error, categories, amounts, platzhalter, parsed, nachweis, updateAmount, removeAmount, addFlaeche, a, nummer, letzte, einzige } = props;
  const taxShown = nachweis === "ausweis";
  // Ohne Steuerausweis: der Satz fest 0 % (eine ältere Vorlage behält ihren, ohneSteuerausweisBeimLaden), das einzige Feld
  // ist der Betrag (#355)
  const ohneSteuer = nachweis === "keine";
  // Kleinbetragsrechnung: nur der Endbetrag je Satz, Haben teilt ihn auf (§ 35 Abs. 1 UStDV)
  const nurBrutto = nachweis === "kleinbetrag";
  const eigene = a.category ?? "";
  const anteile = amounts.filter((x) => dauerbelegUnterzeile(x) && a.zeilenKey !== undefined && x.parentKey === a.zeilenKey);
  /** Die Entnahmen aus den Flächen, je Steuersatz und privatem Anteil eine Rundungsgruppe (#3035): was beim Speichern entsteht */
  const entnahmen = entnahmenAusFlaeche(flaechenzeilenDerVorlage(amounts, parsed));
  // Eine Entnahme unter der Position, auch eine nach Prozent aus #1975: Sie wird zur Zeile nach Fläche, nicht verdoppelt
  const entnahmeDa = amounts.some((x) => a.zeilenKey !== undefined && x.category === PRIVATENTNAHME && x.parentKey === a.zeilenKey);
  // Der Fehler zur Summe steht am letzten Betragsfeld, das man sieht
  const summe = letzte ? error("summe") : undefined;
  const betrag = (name: string, feld: "net" | "tax" | "gross", fehler: string | undefined) => (
    <Field label={name} error={fehler}>
      {(control) => (
        <span className="feld-waehrung" data-waehrung="€">
          <input
            {...control}
            aria-label={`${name} Position ${nummer} in Euro`}
            inputMode="decimal"
            className="num"
            value={a[feld]}
            onChange={(e) => updateAmount(a.key, feld === "tax" ? { tax: e.target.value, taxTouched: true } : { [feld]: e.target.value })}
          />
        </span>
      )}
    </Field>
  );
  return (
    // Wie viele Beträge die Position zeigt: Die Zeile nach Fläche nimmt dasselbe Raster, damit die Entnahme unter dem ersten steht
    <div className="position-row" style={{ "--betraege": taxShown ? 3 : 1 } as CSSProperties}>
      <LineHeader
        griff={null}
        nummer={String(nummer)}
        pos
        aktionen={
          <LineActions
            art="Position"
            nummer={String(nummer)}
            menue={[
              flaecheMenuePunkt({ moeglich: flaecheMoeglich(eigene), flaeche: anteile.length > 0, entnahme: entnahmeDa, hinzufuegen: () => addFlaeche(a.key) }),
            ]}
            entfernen={einzige ? null : () => removeAmount(a.key)}
          />
        }
      />
      <div className="dauerbeleg-felder">
        <Field label="Kategorie" error={error(`kategorie-${a.key}`)} className="dauerbeleg-kategorie">
          {(control) => (
            <CategoryCombobox
              {...control}
              label={`Kategorie Position ${nummer}`}
              categories={categories}
              value={eigene}
              onChoose={(category) => updateAmount(a.key, { category: category === "" ? null : category })}
            />
          )}
        </Field>
        <BeschreibungFeld error={error} platzhalter={platzhalter} updateAmount={updateAmount} a={a} nummer={nummer} />
        <Field label="Steuersatz" error={error(`satz-${a.key}`)} className={ohneSteuer ? "feld-lesen" : undefined}>
          {(control) =>
            ohneSteuer ? (
              <input {...control} className="num" aria-label={`Steuersatz Position ${nummer}`} value={`${a.taxRate / 100} %`} readOnly />
            ) : (
              <Select
                {...control}
                label={`Steuersatz Position ${nummer}`}
                value={String(a.taxRate)}
                options={satzAuswahl(amounts, amounts.indexOf(a))}
                onChange={(satz) => updateAmount(a.key, { taxRate: Number(satz) as Rate })}
              />
            )
          }
        </Field>
        {!nurBrutto && betrag(ohneSteuer ? "Betrag" : "Netto", "net", error(`netto-${a.key}`) ?? summe)}
        {taxShown && betrag("Umsatzsteuer", "tax", error(`steuer-${a.key}`))}
        {(taxShown || nurBrutto) && betrag("Brutto", "gross", error(`brutto-${a.key}`) ?? (nurBrutto ? summe : undefined))}
      </div>
      {anteile.map((anteil) => (
        <DauerbelegFlaeche
          key={anteil.key}
          id={`dauerbeleg-flaeche-${anteil.key}`}
          flaeche={anteil.flaeche!}
          nummer={nummer}
          kategorie={eigene}
          entnahme={entnahmen[amounts.indexOf(anteil)] ?? null}
          basis={nurBrutto ? "brutto" : ohneSteuer ? null : "netto"}
          fehler={error(`flaeche-${anteil.key}`)}
          entfernen={() => removeAmount(anteil.key)}
          onAendern={(teil) => updateAmount(anteil.key, { flaeche: flaecheAendern({ ...anteil.flaeche!, ...teil }).flaeche })}
        />
      ))}
    </div>
  );
}
