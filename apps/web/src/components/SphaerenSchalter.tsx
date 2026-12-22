import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { useAction } from "../lib/use-action.ts";
import { saveSphaeren } from "../server/functions/company.ts";
import { NoticeBanner } from "./NoticeBanner.tsx";

/** Schalter „Sphären erfassen“ für eine steuerbegünstigte GmbH oder UG (#497); wie TageskursCard speichert der Haken sofort. */
export function SphaerenSchalter({ sphaeren }: { sphaeren: boolean }) {
  const router = useRouter();
  const save = useServerFn(saveSphaeren);
  const { busy, notice, run } = useAction();
  const [checked, setChecked] = useState(sphaeren);

  async function onToggle(next: boolean) {
    // Kein `disabled` während des Speicherns: Ein deaktiviertes Kästchen verlöre den Tastaturfokus
    if (busy) return;
    setChecked(next);
    const ok = await run(
      async () => {
        await save({ data: { sphaeren: next } });
        await router.invalidate();
      },
      next ? "Sphären eingeschaltet." : "Sphären ausgeschaltet.",
    );
    // Ohne Speichern bleibt der Haken, wie er war
    if (!ok) setChecked(!next);
  }

  return (
    <div className="stack">
      <div className="checkbox-hinted">
        <label className="checkbox">
          <input type="checkbox" checked={checked} onChange={(e) => void onToggle(e.target.checked)} aria-describedby="sphaeren-hint" />
          <span>Sphären erfassen (steuerbegünstigte Körperschaft)</span>
        </label>
        <span id="sphaeren-hint" className="field-hint">
          Ordnet KOST1-Kostenstellen dem ideellen Bereich, der Vermögensverwaltung, einem Zweckbetrieb oder einem wirtschaftlichen Geschäftsbetrieb zu. Die
          Auswertung „Sphären“ zeigt Ertrag und Aufwand je Sphäre. Rechnungen, Belege und Direktbuchungen brauchen dann eine KOST1 mit Sphäre.
        </span>
      </div>
      <NoticeBanner notice={notice} />
    </div>
  );
}
