import { Field } from "./Field.tsx";
import { Select, type SelectOption } from "./Select.tsx";

export interface KostenstellenWahlwert {
  id: string;
  dimension: "kost1" | "kost2";
  code: string;
  name: string;
  archivedAt: string | Date | null;
  /** Sphäre als zweite Zeile des Eintrags, nur mit eingeschalteten Sphären (#3325) */
  sphaerenText?: string;
}

/** KOST1 mit Feldnamen; ohne Kostenstellen steht kein Feld da */
export function KostenstelleWahl({
  kostenstellen,
  value,
  onChange,
  disabled,
}: {
  kostenstellen: readonly KostenstellenWahlwert[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const options = kostenstellenEintraege(kostenstellen, value, "kost1");
  if (options.length === 1) return null;
  return <Field label="Kostenstelle">{(control) => <Select {...control} options={options} value={value} disabled={disabled} onChange={onChange} />}</Field>;
}

/** Kostenstellen eines DATEV-Felds: alle offenen, eine archivierte nur, solange sie gewählt ist */
function kostenstellenAuswahl(kostenstellen: readonly KostenstellenWahlwert[], value: string, dimension: KostenstellenWahlwert["dimension"]) {
  return kostenstellen.filter((k) => k.dimension === dimension && (!k.archivedAt || k.id === value));
}

/**
 * Einträge für eine Auswahl (Select), „Ohne Kostenstelle“ zuerst; eine archivierte ist gesperrt und sagt, was
 * stattdessen geht
 */
export const kostenstellenEintraege = (
  kostenstellen: readonly KostenstellenWahlwert[],
  value: string,
  dimension: KostenstellenWahlwert["dimension"],
): SelectOption[] => [
  { value: "", label: "Ohne Kostenstelle" },
  ...kostenstellenAuswahl(kostenstellen, value, dimension).map((k) => ({
    value: k.id,
    label: `${k.code} ${k.name}`,
    ...(k.sphaerenText ? { description: k.sphaerenText } : {}),
    ...(k.archivedAt
      ? {
          closedLabel: `${k.code} ${k.name} (archiviert)`,
          disabledReason: "Archiviert. Wähle eine andere oder aktiviere sie unter Einstellungen › Eigene Konten › Kostenstellen wieder.",
        }
      : {}),
  })),
];
