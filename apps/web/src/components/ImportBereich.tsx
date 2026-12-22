import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Field } from "./Field.tsx";
import { Select } from "./Select.tsx";
import { UmzugStart } from "./archiv/UmzugStart.tsx";
import type { MigrationData } from "./archiv/migration-quellen.ts";

/** CSV-Listen und der Umzug aus einem anderen Programm; die Daten lädt nur dieser Bereich der Einstellungen. */
export function ImportBereich({ migration }: { migration: MigrationData | null }) {
  return (
    <>
      <CsvImportCard />
      {migration && <UmzugStart data={migration} />}
    </>
  );
}

const ARTEN = [
  { value: "kontakte", label: "Kontakte" },
  { value: "artikel", label: "Artikel" },
  { value: "anlagen", label: "Anlagen" },
] as const;

type Art = (typeof ARTEN)[number]["value"];

/**
 * Einstieg in den CSV-Import unter Einstellungen › Import (docs/csv-import.md). Ein Import ist selten, meist einmal beim
 * Umzug; deshalb brauchen ihn nur die ⋯-Menüs der drei Listen als zusätzlichen Weg, während hier die Übersicht steht.
 * Den Umzug eines ganzen Programms zeigt derselbe Bereich darunter.
 */
function CsvImportCard() {
  const [art, setArt] = useState<Art>("kontakte");
  return (
    <section className="card stack" aria-labelledby="csv-import-heading">
      <div>
        <h2 id="csv-import-heading">CSV-Import</h2>
        <p className="small muted" style={{ margin: "4px 0 0" }}>
          Übernimmt viele Einträge auf einmal aus einer Liste, etwa einem Export von Lexware Office, aus DATEV oder Excel. Vor dem Übernehmen zeigt Haben eine
          Vorschau mit Fehlern und Dubletten.
        </p>
      </div>
      {/* Die Wahl führt nicht selbst weiter (WCAG 3.2.2); erst der Knopf öffnet den Import */}
      <div className="actions" style={{ alignItems: "end" }}>
        <Field label="Was importieren?" style={{ minWidth: 200 }}>
          {(control) => <Select {...control} value={art} onChange={(value) => setArt(value as Art)} options={[...ARTEN]} />}
        </Field>
        <Link to="/csv-import" search={{ art }} className="btn">
          CSV importieren
        </Link>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Kommst du aus Lexware Office, sevDesk, FastBill oder einem anderen Programm, holt der <a href="#umzug-heading">Umzug</a> darunter die Daten über dessen
        Schnittstelle oder Exportdateien.
      </p>
    </section>
  );
}
