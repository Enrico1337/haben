import { currentYear, MONTHS, type Zeitraum, kalenderjahr } from "@haben/core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { istZeitraum, jahrZeitraum, type ListenZeitraum, monatZeitraum, quartalZeitraum, zeitraumText } from "../lib/listen-zeitraum.ts";
import { feldMitEigenemFehler } from "../lib/use-submit-check.ts";
import { Field } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import { DatumFeld } from "./DatumFeld.tsx";

/**
 * Zeitraum als Filter über einer Liste (#2330, DESIGN.md › Filter über Listen): Auslöser wie `MonthPicker`, darin das Jahr
 * mit Pfeilen, „Ganzes Jahr“, die Quartale und die Monate, darunter ein eigener Zeitraum von bis und „Alle Zeiträume“.
 * Jede Wahl gibt `von` und `bis` an `onChange` und schließt das Fenster. `compact`: ohne Wahl nur das Kalendersymbol.
 */
export function ZeitraumPicker({
  zeitraum,
  onChange,
  compact = false,
}: {
  zeitraum: ListenZeitraum;
  onChange: (zeitraum: ListenZeitraum) => void;
  compact?: boolean;
}) {
  const [offen, setOffen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const text = zeitraumText(zeitraum);

  useEffect(() => {
    if (!offen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOffen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [offen]);

  const schliessen = () => {
    setOffen(false);
    triggerRef.current?.focus();
  };
  const waehle = (neu: ListenZeitraum) => {
    onChange(neu);
    schliessen();
  };

  return (
    <div
      className={compact ? "month-picker zeitraum-picker compact" : "month-picker zeitraum-picker"}
      ref={rootRef}
      onBlur={(event) => {
        // Tab aus dem Fenster hinaus schließt es; ein Klick daneben schließt über pointerdown
        const next = event.relatedTarget as Node | null;
        if (offen && next && !rootRef.current?.contains(next)) setOffen(false);
      }}
    >
      <button
        type="button"
        ref={triggerRef}
        className="month-picker-trigger"
        // Ohne Wahl ist der sichtbare Text „Zeitraum wählen“ der Name; mit Wahl steht er im Namen (WCAG 2.5.3)
        aria-label={text ? `Zeitraum: ${text}` : undefined}
        aria-haspopup="dialog"
        aria-expanded={offen}
        onClick={() => setOffen(!offen)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !offen) {
            event.preventDefault();
            setOffen(true);
          } else if (event.key === "Escape" && offen) {
            event.preventDefault();
            event.stopPropagation();
            setOffen(false);
          }
        }}
      >
        <span className={text ? undefined : compact ? "visually-hidden" : "month-picker-placeholder"}>{text ?? "Zeitraum wählen"}</span>
        <Icon name="calendar" size={16} />
      </button>
      {offen && <ZeitraumFenster zeitraum={zeitraum} waehle={waehle} schliessen={schliessen} />}
    </div>
  );
}

function ZeitraumFenster({ zeitraum, waehle, schliessen }: { zeitraum: ListenZeitraum; waehle: (z: ListenZeitraum) => void; schliessen: () => void }) {
  // Kalenderjahr: Anzeige des Kalenderjahrs eines Datums
  const [jahr, setJahr] = useState(() => (zeitraum.von ? kalenderjahr(zeitraum.von) : currentYear()));
  const zelle = (z: Zeitraum, inhalt: ReactNode, label: string) => {
    const gewaehlt = istZeitraum(zeitraum, z);
    return (
      <button
        key={label}
        type="button"
        className={gewaehlt ? "month-picker-cell active" : "month-picker-cell"}
        aria-label={label}
        aria-pressed={gewaehlt}
        onClick={() => waehle(z)}
      >
        {inhalt}
      </button>
    );
  };
  return (
    <div
      role="dialog"
      aria-label="Zeitraum wählen"
      className="month-picker-popup zeitraum-popup"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        schliessen();
      }}
    >
      <div className="month-picker-header">
        <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={`Vorjahr ${jahr - 1}`} onClick={() => setJahr(jahr - 1)}>
          <Icon name="chevron-left" size={16} />
        </button>
        <span className="month-picker-year">{jahr}</span>
        <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={`Folgejahr ${jahr + 1}`} onClick={() => setJahr(jahr + 1)}>
          <Icon name="chevron-right" size={16} />
        </button>
      </div>
      {zelle(jahrZeitraum(jahr), "Ganzes Jahr", `Ganzes Jahr ${jahr}`)}
      <div className="zeitraum-raster">{[1, 2, 3, 4].map((q) => zelle(quartalZeitraum(jahr, q), `Q${q}`, `${q}. Quartal ${jahr}`))}</div>
      <div className="zeitraum-raster zeitraum-monate">{MONTHS.map((name, i) => zelle(monatZeitraum(jahr, i + 1), name.slice(0, 3), `${name} ${jahr}`))}</div>
      <EigenerZeitraum zeitraum={zeitraum} waehle={waehle} />
    </div>
  );
}

/** Von und bis als Datumsfelder; „Anzeigen“ übernimmt, ein leeres Feld begrenzt auf seiner Seite nicht */
function EigenerZeitraum({ zeitraum, waehle }: { zeitraum: ListenZeitraum; waehle: (z: ListenZeitraum) => void }) {
  // Liegt Von nach Bis, sagt es das Feld „Bis“, statt dass „Anzeigen“ stumm nichts tut
  const [fehler, setFehler] = useState<string | null>(null);
  return (
    <form
      className="zeitraum-eigener"
      aria-label="Eigener Zeitraum"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        // Ein getippter Text, der kein Datum ist, meldet sich am Feld; hier gälte sonst der Wert davor
        const eigenerFehler = feldMitEigenemFehler(event.currentTarget);
        if (eigenerFehler) {
          eigenerFehler.focus();
          return;
        }
        const daten = new FormData(event.currentTarget);
        const von = String(daten.get("von") ?? "") || undefined;
        const bis = String(daten.get("bis") ?? "") || undefined;
        if (von && bis && von > bis) {
          setFehler("Bis liegt vor Von.");
          return;
        }
        setFehler(null);
        waehle({ von, bis });
      }}
    >
      <Field label="Von">{(control) => <DatumFeld {...control} name="von" defaultValue={zeitraum.von ?? ""} />}</Field>
      <Field label="Bis" error={fehler} announceError>
        {(control) => <DatumFeld {...control} name="bis" defaultValue={zeitraum.bis ?? ""} />}
      </Field>
      <div className="zeitraum-eigener-aktionen">
        {(zeitraum.von || zeitraum.bis) && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => waehle({})}>
            Alle Zeiträume
          </button>
        )}
        <button type="submit" className="btn btn-sm">
          Anzeigen
        </button>
      </div>
    </form>
  );
}
