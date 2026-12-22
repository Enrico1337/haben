import { useState } from "react";
import { Field } from "../../components/Field.tsx";
import { kostenstellenEintraege, type KostenstellenWahlwert } from "../../components/KostenstelleWahl.tsx";
import { Select } from "../../components/Select.tsx";

export type BankKostenwahl = { kost1Id?: string | null; kost2Id?: string | null };

export function sichtbareKostenwahl(wert: BankKostenwahl, vorgabe?: BankKostenwahl) {
  return {
    kost1Id: wert.kost1Id === undefined ? (vorgabe?.kost1Id ?? null) : wert.kost1Id,
    kost2Id: wert.kost2Id === undefined ? (vorgabe?.kost2Id ?? null) : wert.kost2Id,
  };
}

export function aktiveKontovorgabe(
  kostenstellen: readonly KostenstellenWahlwert[],
  konto?: { defaultKost1Id: string | null; defaultKost2Id: string | null },
): BankKostenwahl {
  const aktiv = (id?: string | null) => (kostenstellen.some((k) => k.id === id && !k.archivedAt) ? id : null);
  return { kost1Id: aktiv(konto?.defaultKost1Id), kost2Id: aktiv(konto?.defaultKost2Id) };
}

/** Die früher immer gewählte KOST1 (#3325); hat sie gewechselt oder ist sie archiviert, bleibt es bei der Vorgabe des Kontos */
export function gelernteKostenwahl(ids: readonly string[] | undefined, kostenstellen: readonly KostenstellenWahlwert[]): BankKostenwahl {
  const kost1Id = ids?.length === 1 ? kostenstellen.find((k) => k.id === ids[0] && !k.archivedAt)?.id : undefined;
  return kost1Id ? { kost1Id } : {};
}

export function BankKostenstellenWahl({
  kostenstellen,
  wert,
  vorgabe,
  onChange,
  label = "",
}: {
  kostenstellen: readonly KostenstellenWahlwert[];
  wert: BankKostenwahl;
  vorgabe?: BankKostenwahl;
  onChange: (wahl: BankKostenwahl) => void;
  label?: string;
}) {
  const wahl = sichtbareKostenwahl(wert, vorgabe);
  // Beim Abwählen einer archivierten Kostenstelle bleibt das aktive Feld bis zum Schließen des Formulars stehen.
  const [anfang] = useState(wahl);
  const felder = (["kost1", "kost2"] as const).flatMap((dimension) => {
    const feld = `${dimension}Id` as const;
    const value = wahl[feld] ?? "";
    const options = kostenstellenEintraege(kostenstellen, value, dimension).map((option) =>
      option.disabledReason ? { ...option, closedLabel: `${option.label} (archiviert)` } : option,
    );
    return options.length > 1 || anfang[feld] !== null ? [{ dimension, feld, value, options }] : [];
  });
  if (felder.length === 0) return null;
  return (
    <div className="form-row cols-2" style={{ gridColumn: "1 / -1" }}>
      {felder.map(({ dimension, feld, value, options }) => (
        <Field key={dimension} label={`${dimension.toUpperCase()}${label}`}>
          {(control) => <Select {...control} options={options} value={value} onChange={(id) => onChange({ ...wert, [feld]: id || null })} />}
        </Field>
      ))}
    </div>
  );
}
