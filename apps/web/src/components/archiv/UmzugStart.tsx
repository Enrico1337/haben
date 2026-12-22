import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Field } from "../Field.tsx";
import { Select } from "../Select.tsx";
import { SOURCE_OPTIONS, startSource } from "./Migration.tsx";
import type { MigrationData, Source } from "./migration-quellen.ts";

/**
 * Einstieg in den Umzug unter Einstellungen › Import: die bisherige Buchhaltung und „Import starten“. Die Schritte stehen
 * auf einer eigenen Seite (`/einstellungen/umzug`, DESIGN.md › Einrichtung in Schritten).
 */
export function UmzugStart({ data }: { data: MigrationData }) {
  const [source, setSource] = useState<Source>(() => startSource(data));
  return (
    <section className="card stack" aria-labelledby="umzug-heading">
      <div>
        <h2 id="umzug-heading">Umzug aus einem anderen Programm</h2>
        <p className="small muted" style={{ margin: "4px 0 0" }}>
          Übernimmt alle Jahre aus deiner bisherigen Buchhaltung, unveränderlich im Archiv, mit Abgleich je Jahr, bevor du kündigst.
        </p>
      </div>
      {/* Die Wahl führt nicht selbst weiter (WCAG 3.2.2); erst der Link öffnet den Umzug */}
      <div className="actions" style={{ alignItems: "end" }}>
        <Field label="Bisherige Buchhaltung" style={{ minWidth: 240 }}>
          {(control) => <Select {...control} value={source} onChange={(value) => setSource(value as Source)} options={SOURCE_OPTIONS} />}
        </Field>
        <Link to="/einstellungen/umzug" search={{ quelle: source }} className="btn">
          Import starten
        </Link>
      </div>
      {(source === "papierkram" || source === "papierkram-export") && (
        <p className="small muted" style={{ margin: 0 }}>
          Wähle je Geschäftsjahr einen Papierkram-Importweg. Belege aus beiden Wegen können doppelt in den Summen stehen.
        </p>
      )}
    </section>
  );
}
