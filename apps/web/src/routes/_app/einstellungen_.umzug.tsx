import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod/mini";
import { Migration, startSource } from "../../components/archiv/Migration.tsx";
import { ALL_SOURCES, type Source } from "../../components/archiv/migration-quellen.ts";
import { tabTitel } from "../../lib/tab-titel.ts";
import { getMigration } from "../../server/functions/archive.ts";
import archiveStyles from "../../styles/archiv.css?url";
import reportStyles from "../../styles/auswertungen.css?url";

const QUELLEN = Object.keys(ALL_SOURCES) as [Source, ...Source[]];

/**
 * Umzug aus einem anderen Programm als eigene Seite in Schritten (DESIGN.md › Einrichtung in Schritten), geöffnet aus
 * Einstellungen › Import. Quelle, Schritt und Stichtag der offenen Posten stehen in der Adresse: Zurück im Browser geht
 * zum vorigen Schritt, Neu laden bleibt im Schritt. Ohne Quelle gilt die zuletzt genutzte.
 */
export const Route = createFileRoute("/_app/einstellungen_/umzug")({
  validateSearch: z.object({
    quelle: z.optional(z.enum(QUELLEN)),
    schritt: z.optional(z.string().check(z.regex(/^[a-z-]{1,40}$/))),
    /** Stichtag der Übernahme offener Posten (letzter Tag der alten Buchhaltung) */
    stichtag: z.optional(z.iso.date()),
  }),
  // Nur der Stichtag ändert die Daten; ein anderer Schritt fragt nichts neu ab
  loaderDeps: ({ search }) => ({ stichtag: search.stichtag }),
  loader: ({ deps }) => getMigration({ data: { stichtag: deps.stichtag } }),
  head: () => ({
    meta: [{ title: tabTitel("Umzug") }],
    links: [reportStyles, archiveStyles].map((href) => ({ rel: "stylesheet", href })),
  }),
  component: UmzugSeite,
});

function UmzugSeite() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const source = search.quelle ?? startSource(data);
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Link to="/einstellungen">Einstellungen</Link> ›{" "}
            <Link to="/einstellungen" search={{ bereich: "import" }}>
              Import
            </Link>
          </div>
          <h1>Umzug aus {ALL_SOURCES[source].product}</h1>
        </div>
      </div>
      <Migration
        key={source}
        data={data}
        source={source}
        schritt={search.schritt}
        onSchritt={(schritt, ersetzen) => void navigate({ search: (prev) => ({ ...prev, schritt }), resetScroll: false, replace: ersetzen })}
      />
    </>
  );
}
