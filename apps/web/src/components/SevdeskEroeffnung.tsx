import { formatEuro } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { getManualEntryForm } from "../server/functions/journal.ts";
import { formatDate } from "../lib/format.ts";
import type { Notice } from "../lib/use-action.ts";
import { NoticeBanner } from "./NoticeBanner.tsx";

type Data = NonNullable<Awaited<ReturnType<typeof getManualEntryForm>>["sevdeskEroeffnung"]>;

/**
 * Vorschlag für die Bankbestände in der Eröffnungsbuchung aus dem Umzug aus sevDesk (#472), nur GmbH und UG: je Konto der
 * Anfangsbestand, den eine Person im Umzug bestätigt oder festgelegt hat. „In die Buchung übernehmen“ füllt das Formular;
 * gebucht wird erst mit „Buchen“. Steht ein Bankkonto schon von Hand im Formular, übernimmt sie nichts und sagt es.
 */
export function SevdeskEroeffnung({ data, onUebernehmen }: { data: Data; onUebernehmen: () => string[] }) {
  const headingId = useId();
  const [notice, setNotice] = useState<Notice>(null);
  const uebernehmen = () => {
    const doppelt = onUebernehmen();
    setNotice(
      doppelt.length > 0
        ? {
            tone: "danger",
            text: `Konto ${doppelt.join(", ")} steht schon im Formular. Entferne die Zeile oder trag den Bestand dort selbst ein; sonst stünde er doppelt in der Eröffnung.`,
          }
        : null,
    );
  };
  return (
    <section className="card stack" aria-labelledby={headingId}>
      <h2 id={headingId} style={{ margin: 0 }}>
        Bankbestände aus sevDesk
      </h2>
      <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
        Anfangsbestände zum {formatDate(data.datum)}, im{" "}
        <Link to="/einstellungen/umzug" search={{ quelle: "sevdesk", schritt: "abgleich" }}>
          Umzug
        </Link>{" "}
        bestätigt oder festgelegt, gegen 9000 Saldenvorträge. Übernimm sie ins Formular und ergänze die übrigen Bestandskonten.
      </p>
      {data.zeilen.length > 0 && (
        <ul className="small" style={{ margin: 0, paddingLeft: 20 }}>
          {data.zeilen.map((z) => (
            <li key={z.konto}>
              <span className="mono">{z.konto}</span> {z.bezeichnung}: <span className="amount">{formatEuro(z.betrag)}</span>
            </li>
          ))}
        </ul>
      )}
      {data.anderesDatum.map((k) => (
        <p key={k.name} className="small" style={{ margin: 0 }}>
          {k.name}: bestätigt zum {formatDate(k.bestaetigtZum)}, Eröffnung zum {formatDate(data.datum)}. Haben übernimmt den Betrag deshalb nicht; bestätige den
          Stand im Umzug zum Stichtag dieser Eröffnung.
        </p>
      ))}
      {data.offen.length > 0 && (
        <p className="small" style={{ margin: 0 }}>
          Noch nicht bestätigt: {data.offen.join(", ")}. Bestätige den Stand im Umzug, dann steht er hier.
        </p>
      )}
      <NoticeBanner notice={notice} />
      {data.zeilen.length > 0 && (
        <div className="actions">
          <button type="button" className="btn" onClick={uebernehmen}>
            In die Buchung übernehmen
          </button>
        </div>
      )}
    </section>
  );
}
