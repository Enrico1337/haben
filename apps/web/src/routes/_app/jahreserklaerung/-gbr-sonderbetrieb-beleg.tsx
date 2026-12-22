import { formatEuro, type Cents } from "@haben/core";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Combobox } from "../../../components/Combobox.tsx";
import { Field } from "../../../components/Field.tsx";
import { searchOptions } from "../../../lib/combobox.ts";
import { formatDate } from "../../../lib/format.ts";
import { getGbrBelegeFn } from "../../../server/functions/gbr.ts";

/** Ein Beleg der GbR zur Wahl, wie getGbrBelegeFn ihn liefert */
export interface BelegWahl {
  id: string;
  documentDate: string | null;
  supplierName: string;
  invoiceNumber: string;
  gross: Cents;
}

/** Beleg in einer Zeile: Datum, Lieferant, Nummer und Betrag, soweit vorhanden */
export function belegText(b: Pick<BelegWahl, "documentDate" | "supplierName" | "invoiceNumber"> & { gross?: Cents }): string {
  return [
    b.documentDate ? formatDate(b.documentDate) : null,
    b.supplierName || "ohne Lieferant",
    b.invoiceNumber || null,
    b.gross === undefined ? null : formatEuro(b.gross),
  ]
    .filter((teil) => teil !== null)
    .join(" · ");
}

/**
 * Verweis auf einen Beleg der GbR an einem Posten im Sonderbetrieb (#2541), freiwillig: etwa die Mietrechnung des
 * Gesellschafters an die GbR zur Sondervergütung. Nur Belege, die schon in Haben sind; geladen erst, wenn der Abschnitt
 * offen steht. Leeres Feld heißt kein Verweis.
 */
export function BelegVerweis({
  year,
  offen,
  value,
  onChange,
}: {
  year: number;
  offen: boolean;
  value: BelegWahl | null;
  onChange: (beleg: BelegWahl | null) => void;
}) {
  const laden = useServerFn(getGbrBelegeFn);
  const [belege, setBelege] = useState<BelegWahl[] | null>(null);
  const [fehler, setFehler] = useState(false);
  const [suche, setSuche] = useState<string | null>(null);
  useEffect(() => {
    if (!offen || belege !== null) return;
    // Eine Antwort nach dem Schließen oder einem neuen Jahr setzt nichts mehr
    const lauf = { gilt: true };
    laden({ data: year }).then(
      (liste) => lauf.gilt && setBelege(liste),
      () => lauf.gilt && setFehler(true),
    );
    return () => {
      lauf.gilt = false;
    };
  }, [offen, belege, laden, year]);
  return (
    <Field
      label="Beleg der GbR (freiwillig)"
      hint="Etwa die Rechnung des Gesellschafters an die GbR. Belege des Gesellschafters selbst lädst du nicht in Haben hoch."
      error={fehler ? "Die Belege ließen sich nicht laden. Öffne die Seite neu." : null}
    >
      {(control) => (
        <Combobox
          {...control}
          name="document"
          value={suche ?? (value ? belegText(value) : "")}
          onInput={(text) => setSuche(text.slice(0, 120))}
          onBlur={() => {
            if (suche?.trim() === "") onChange(null);
            setSuche(null);
          }}
          search={() => searchOptions(belege ?? [], suche ?? "", (b) => [b.supplierName, b.invoiceNumber, b.documentDate ? formatDate(b.documentDate) : null])}
          describe={(b) => ({ key: b.id, label: belegText(b), selected: value?.id === b.id })}
          onPick={(b) => {
            onChange(b);
            setSuche(null);
          }}
          actions={
            value
              ? [
                  {
                    key: "ohne",
                    label: "Verweis entfernen",
                    icon: "minus",
                    run: () => {
                      onChange(null);
                      setSuche(null);
                    },
                  },
                ]
              : []
          }
          noHits={belege === null ? "Belege werden geladen …" : `Kein Beleg mit Datum in ${year}`}
          placeholder="Lieferant, Nummer oder Datum"
        />
      )}
    </Field>
  );
}
