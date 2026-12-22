import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "../Icon.tsx";
import { Anfangsbestaende } from "./Anfangsbestaende.tsx";
import { ArchiveUpload } from "./ArchiveUpload.tsx";
import { auftragsarchivText } from "./auftragsarchiv-text.ts";
import { FastbillDatev } from "./FastbillDatev.tsx";
import { YearCheck } from "./MigrationJahre.tsx";
import { type ApiWeg, quellenSchritte, type Schritt } from "./MigrationKarten.tsx";
import { OpenItems } from "./OpenItems.tsx";
import { SevdeskAssets } from "./SevdeskAssets.tsx";
import { ALL_SOURCES, type MigrationData, type Source } from "./migration-quellen.ts";

export const SOURCE_OPTIONS = (Object.keys(ALL_SOURCES) as Source[]).map((s) => ({
  value: s,
  label: s === "papierkram" ? "Papierkram (API)" : ALL_SOURCES[s].product,
}));

/** Die zuletzt genutzte Quelle, sonst Lexware Office */
export function startSource(data: MigrationData): Source {
  if (data.connection || data.lastImport) return "lexoffice";
  if (data.sevdeskConnection || data.sevdeskImport || data.sevdeskExportImport) return "sevdesk";
  if (data.fastbillConnection || data.fastbillImport) return "fastbill";
  if (data.mocoConnection || data.mocoImport) return "moco";
  if (data.papierkramConnection || data.papierkramImport) return "papierkram";
  if (data.accountableImport) return "accountable";
  if (data.bbImport) return "buchhaltungsbutler";
  if (data.wisoImport) return "wiso";
  if (data.papierkramExportImport) return "papierkram-export";
  return "lexoffice";
}

/** Vorgewählte Antwort auf die Frage nach der API, wenn Verbindung oder Übernommenes sie schon zeigt */
function startWeg(source: Source, data: MigrationData): ApiWeg | null {
  if (source === "lexoffice") return data.connection ? "api" : data.lastImport ? "ohne" : null;
  if (source === "sevdesk") {
    if (data.sevdeskConnection || (data.sevdeskImport && !data.sevdeskImport.progress?.sevdeskWeb)) return "api";
    return data.sevdeskImport || data.sevdeskExportImport ? "ohne" : null;
  }
  return null;
}

/**
 * Die Schritte des Umzugs aus einer Quelle, einer nach dem anderen (DESIGN.md › Einrichtung in Schritten): oben die Leiste
 * aller Schritte, darunter nur der aktuelle, unten Zurück und Weiter. Quelle und Schritt stehen in der Adresse der Seite
 * (`einstellungen_.umzug.tsx`); ein unbekannter oder noch nicht freigeschalteter Schritt zeigt den ersten.
 */
export function Migration({
  data,
  source,
  schritt,
  onSchritt,
}: {
  data: MigrationData;
  source: Source;
  schritt: string | undefined;
  onSchritt: (schritt: string, ersetzen?: boolean) => void;
}) {
  const config = ALL_SOURCES[source];
  // Das Anlagenverzeichnis liefert nur die API von sevDesk
  const assets = source === "sevdesk" && Boolean(data.sevdeskConnection);
  // Lexware Office und sevDesk: über die API oder ohne; mit Verbindung oder Übernommenem steht die Antwort fest
  const [weg, setWeg] = useState<ApiWeg | null>(() => startWeg(source, data));
  const imported = Boolean(
    data.lastImport ||
      data.sevdeskImport ||
      data.sevdeskExportImport ||
      data.fastbillImport ||
      data.mocoImport ||
      data.papierkramImport ||
      data.accountableImport ||
      data.bbImport ||
      data.wisoImport ||
      data.papierkramExportImport ||
      data.externalImports.length,
  );
  const schritte: Schritt[] = [
    ...quellenSchritte(source, data, { weg, onWeg: setWeg }),
    {
      key: "offene-posten",
      titel: "Offene Posten übernehmen",
      node: <OpenItems items={data.openItems} cutoff={data.cutoff} cutoffError={data.cutoffError} imported={imported} />,
    },
    // Ein anderer Stichtag der offenen Posten ändert die Vorschläge: neu abrufen
    ...(assets ? [{ key: "anlagen", titel: "Anlagen übernehmen", node: <SevdeskAssets key={data.cutoff.date} cutoff={data.cutoff} /> }] : []),
    { key: "exporte", titel: "Exporte ablegen", node: <ExporteSchritt data={data} source={source} assets={assets} /> },
    { key: "abgleich", titel: "Abgleich je Jahr", node: <AbgleichSchritt data={data} source={source} assets={assets} /> },
  ];
  return (
    <div className="stack">
      {data.externalImports.length > 0 && (
        <p className="banner banner-info" role="status">
          Geprüfte JSON-Pakete übernommen: {data.externalImports.map((entry) => `${entry.source} (${entry.count} Vorgänge)`).join(", ")}. Originale stehen unter
          Belege und Auftragsdokumente. Offene Posten werden im Schritt „Offene Posten übernehmen“ am Stichtag geprüft.
        </p>
      )}
      {data.orderArchive.count > 0 && (
        <p className="banner banner-info" role="status">
          {auftragsarchivText(data.orderArchive.count, data.orderArchive.withoutPdf)}{" "}
          <Link to="/archiv" search={{ ansicht: "auftraege" }}>
            Auftragsdokumente ansehen
          </Link>
        </p>
      )}
      <UmzugSchrittfolge schritte={schritte} aktuell={schritt} onSchritt={onSchritt} frageOffen={weg === null}>
        {source === "papierkram"
          ? "Sichere deine Daten aus Papierkram und prüfe sie anhand der Originalunterlagen. Bankumsätze landen im Archiv. Offene Posten und fehlende Dateien prüfst du vor dem Umstieg."
          : `Haben übernimmt alle Jahre aus ${config.product}, damit du nach der Kündigung jede Frage des Finanzamts aus Haben beantworten kannst. Kündige erst, wenn der Abgleich im letzten Schritt für jedes Jahr aufgeht. Alles, was hier landet, ist danach unveränderlich.`}
      </UmzugSchrittfolge>
    </div>
  );
}

/** Navigation und Fokus beim Wechsel; fachliche Schritte und ihr Inhalt kommen aus Migration. */
function UmzugSchrittfolge({
  schritte,
  aktuell,
  onSchritt,
  frageOffen,
  children,
}: {
  schritte: Schritt[];
  aktuell: string | undefined;
  onSchritt: (schritt: string, ersetzen?: boolean) => void;
  frageOffen: boolean;
  children: ReactNode;
}) {
  // Über den Schlüssel, nicht die Stelle: Die Antwort auf die API-Frage ändert die Schritte danach, nicht den aktuellen
  const gefunden = schritte.findIndex((s) => s.key === aktuell);
  const index = Math.max(0, gefunden);
  const erster = schritte[0]!.key;
  // Ein Schritt aus der Adresse, den die Antwort auf die API-Frage erst freischaltet (nach Neu laden), wird zum ersten;
  // sonst sprünge schon die Wahl im Optionsfeld dorthin statt erst „Weiter“ (WCAG 3.2.2)
  useEffect(() => {
    if (aktuell !== undefined && gefunden === -1) onSchritt(erster, true);
  }, [aktuell, gefunden, erster, onSchritt]);
  const schritt = schritte[index]!;
  const zurueck = schritte[index - 1];
  const weiter = schritte[index + 1];
  const gesperrt = schritt.key === "zugang" && frageOffen;
  const gewechselt = useRef(false);
  const bereich = (el: HTMLDivElement | null) => {
    if (!el || !gewechselt.current) return;
    gewechselt.current = false;
    el.focus();
    el.scrollIntoView({ block: "start" });
  };
  const gehe = (key: string) => {
    gewechselt.current = true;
    onSchritt(key);
  };
  return (
    <>
      {index === 0 && (
        <div className="banner banner-info" role="note">
          {children}
        </div>
      )}
      <nav aria-label="Schritte des Umzugs">
        <ol className="umzug-schritte">
          {schritte.map((s, i) => (
            <li key={s.key}>
              <button type="button" className="umzug-schritt" aria-current={i === index ? "step" : undefined} onClick={() => gehe(s.key)}>
                {s.titel}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <div
        ref={bereich}
        className="stack umzug-schritt-inhalt"
        tabIndex={-1}
        role="group"
        aria-label={`Schritt ${index + 1} von ${schritte.length}: ${schritt.titel}`}
      >
        {schritt.node}
      </div>
      <div className="actions umzug-schritt-knoepfe">
        {zurueck && (
          <button type="button" className="btn" onClick={() => gehe(zurueck.key)}>
            Zurück
          </button>
        )}
        {weiter && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => gehe(weiter.key)}
            disabled={gesperrt}
            aria-describedby={gesperrt ? "umzug-weiter-grund" : undefined}
          >
            Weiter: {weiter.titel}
          </button>
        )}
        {gesperrt && (
          <span id="umzug-weiter-grund" className="small muted">
            Beantworte zuerst die Frage nach dem Zugang.
          </span>
        )}
      </div>
    </>
  );
}

type SchrittProps = { data: MigrationData; source: Source; assets: boolean };

function ExporteSchritt({ data, source, assets }: SchrittProps) {
  const config = ALL_SOURCES[source];
  return (
    <section className="card stack" aria-labelledby="upload-heading">
      <div className="step-head">
        <span className="step-num">{assets ? 5 : 4}</span>
        <h2 id="upload-heading" style={{ margin: 0 }}>
          Exporte ablegen
        </h2>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {config.exportsHelp} Die Dateien bleiben unverändert und mit Prüfsumme im Archiv; den Buchungsstapel liest Haben zusätzlich zeilenweise ein.
      </p>
      {source === "fastbill" && <FastbillDatev years={data.fastbillDatevYears} />}
      <ArchiveUpload kinds={data.kinds} />
    </section>
  );
}

function AbgleichSchritt({ data, source, assets }: SchrittProps) {
  const ready = data.years.length > 0 && data.years.every((y) => y.ready) && data.orderArchive.withoutPdf === 0;
  const config = ALL_SOURCES[source];
  return (
    <section className="stack" aria-labelledby="check-heading">
      <div className="card stack">
        <div className="step-head">
          <span className="step-num">{assets ? 6 : 5}</span>
          <h2 id="check-heading" style={{ margin: 0 }}>
            Abgleich je Jahr
          </h2>
        </div>
        {data.years.length === 0 ? (
          <p className="small muted" style={{ margin: 0 }}>
            Noch nichts übernommen. Der Abgleich erscheint, sobald die ersten Daten aus Schritt 2 oder {assets ? 5 : 4} da sind.
          </p>
        ) : (
          <div className={ready && source !== "papierkram" ? "banner banner-ok" : "banner banner-info"} role="status">
            {source === "papierkram"
              ? "Vergleiche Anzahl, Beträge und Umsatzsteuer mit den Originalunterlagen. Prüfe auch fehlende Anhänge und Zahlungsstände."
              : ready
                ? `Alle Prüfungen sind erfüllt. Vergleiche noch die Summen und die Umsatzsteuer je Monat mit ${config.product}, dann kannst du kündigen.`
                : "Noch nicht alles beisammen. Offene Punkte stehen bei den Jahren unten."}
          </div>
        )}
        {data.versteuerungHinweis && (
          // Verfälscht den Monatsvergleich der Umsatzsteuer, sperrt aber nichts: eigener Hinweis mit Ton Warnung (DESIGN.md)
          <div className="banner banner-aktion" role="status">
            <Icon name="alert" />
            <span>{data.versteuerungHinweis}</span>
            <Link to="/einrichtung" className="btn btn-sm">
              Zur Einrichtung
            </Link>
          </div>
        )}
      </div>
      {source === "sevdesk" && <Anfangsbestaende bestaende={data.openingBalances} gmbh={data.kapitalgesellschaft} />}
      {data.years.map((year) => (
        <YearCheck key={year.year} year={year} versteuerung={data.versteuerung} product={config.product} />
      ))}
    </section>
  );
}
