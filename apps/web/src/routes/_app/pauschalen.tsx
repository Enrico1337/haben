import { tabTitel } from "../../lib/tab-titel.ts";
import { isEinzelunternehmen } from "@haben/core";
import { currentYear, formatEuro, type PauschaleArt } from "@haben/core";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod/mini";
import { Field } from "../../components/Field.tsx";
import { KostenstelleWahl } from "../../components/KostenstelleWahl.tsx";
import { NoticeBanner } from "../../components/NoticeBanner.tsx";
import { Select } from "../../components/Select.tsx";
import type { Notice } from "../../lib/use-action.ts";
import { getPauschalen } from "../../server/functions/pauschalen.ts";
import styles from "../../styles/auswertungen.css?url";
import { ArbeitszimmerForm, EntfernungTab, FahrtForm, HomeofficeForm, Kost1Kontext, VerpflegungForm } from "./-pauschalen-formulare.tsx";
import { Liste, OnlyEinzelunternehmen } from "./-pauschalen-liste.tsx";
import { SummenKarte } from "./-pauschalen-summe.tsx";
import { JahrAuswahl, Zeitraumwahl } from "../../components/Zeitraumwahl.tsx";
import { ERSTES_JAHR, LETZTES_JAHR, naheJahre } from "../../lib/jahre.ts";
import { menueGruppe } from "../../lib/menue-gruppe.ts";

export const Route = createFileRoute("/_app/pauschalen")({
  validateSearch: z.object({ jahr: z.optional(z.int().check(z.minimum(ERSTES_JAHR), z.maximum(LETZTES_JAHR))) }),
  loaderDeps: ({ search }) => ({ year: search.jahr ?? currentYear() }),
  loader: ({ deps }) => getPauschalen({ data: deps.year }),
  head: () => ({ meta: [{ title: tabTitel("Pauschalen") }], links: [{ rel: "stylesheet", href: styles }] }),
  component: PauschalenPage,
});

const ARTEN: { value: PauschaleArt; label: string }[] = [
  { value: "homeoffice", label: "Homeoffice" },
  { value: "fahrt", label: "Fahrt" },
  { value: "verpflegung", label: "Verpflegung" },
  { value: "entfernung", label: "Wege zur Betriebsstätte" },
  { value: "arbeitszimmer", label: "Arbeitszimmer (Jahr)" },
];
function PauschalenPage() {
  const { rechtsform } = Route.useRouteContext();
  if (!isEinzelunternehmen(rechtsform)) return <OnlyEinzelunternehmen />;
  return <PauschalenList />;
}

function PauschalenList() {
  const data = Route.useLoaderData();
  const { year, totals, homeoffice, summe, ausschluss } = data;
  const [art, setArt] = useState<PauschaleArt>("homeoffice");
  const [notice, setNotice] = useState<Notice>(null);
  const [kost1Id, setKost1Id] = useState("");
  const navigate = useNavigate();

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{menueGruppe("/pauschalen")}</div>
          <h1>Pauschalen {year}</h1>
        </div>
        <div className="actions">
          <Zeitraumwahl
            label="Jahr wählen"
            zurueck={year > ERSTES_JAHR ? { label: `Vorjahr ${year - 1}`, link: { to: "/pauschalen", search: { jahr: year - 1 } } } : null}
            vor={year < LETZTES_JAHR ? { label: `Folgejahr ${year + 1}`, link: { to: "/pauschalen", search: { jahr: year + 1 } } } : null}
          >
            <JahrAuswahl jahr={year} jahre={naheJahre(year)} onWahl={(jahr) => void navigate({ to: "/pauschalen", search: { jahr } })} />
          </Zeitraumwahl>
        </div>
      </div>
      <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
        Ausgaben ohne Beleg: Homeoffice-Tage, Fahrten mit dem eigenen Auto, Wege zur Betriebsstätte und Verpflegung auf Geschäftsreisen mindern den Gewinn, ohne
        dass du etwas bezahlt hast, das einen Beleg hätte.
      </p>

      <div className="grid-5" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="kpi-label">Homeoffice</div>
          <div className="kpi-value">{formatEuro(totals.homeoffice)}</div>
          <div className="small muted">{homeoffice.maxTage ? `${homeoffice.tage} von ${homeoffice.maxTage} Tagen` : "erst ab 2020"}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Fahrten</div>
          <div className="kpi-value">{formatEuro(totals.fahrt)}</div>
          <div className="small muted">0,30 € je km mit dem Auto</div>
        </div>
        <div className="card">
          <div className="kpi-label">Verpflegung</div>
          <div className="kpi-value">{formatEuro(totals.verpflegung)}</div>
          <div className="small muted">Mehraufwand auf Reisen</div>
        </div>
        <div className="card">
          <div className="kpi-label">Wege zur Betriebsstätte</div>
          <div className="kpi-value">{formatEuro(totals.entfernung)}</div>
          <div className="small muted">Entfernungspauschale</div>
        </div>
        <div className="card">
          <div className="kpi-label">Arbeitszimmer</div>
          <div className="kpi-value">{formatEuro(totals.arbeitszimmer)}</div>
          <div className="small muted">1.260 € im Jahr, je Monat 105 € weniger</div>
        </div>
        <SummenKarte year={year} summe={summe} ausschluss={ausschluss.betrag} />
      </div>

      <div className="stack" style={{ gap: 16 }}>
        <section className="card" aria-labelledby="neu-heading">
          <h2 id="neu-heading" style={{ margin: 0, fontSize: 16 }}>
            Pauschale eintragen
          </h2>
          <p className="muted small" style={{ margin: 0 }}>
            Haben bucht sie als Ausgabe an Privateinlage und trägt sie in die richtigen Zeilen der <Link to="/jahreserklaerung">Anlage EÜR</Link> ein. Halte
            fest, wann du wo warst (Kalender, Fahrtenliste); das Finanzamt kann danach fragen.
          </p>
          <Field label="Art der Pauschale">
            {(control) => (
              <Select
                {...control}
                value={art}
                options={ARTEN}
                onChange={(a) => {
                  setArt(a as PauschaleArt);
                  setNotice(null);
                }}
              />
            )}
          </Field>
          {/* Die Kostenstelle gilt für die Pauschale, die das Formular darunter bucht; ohne KOST1 in den Stammdaten fehlt das Feld */}
          <KostenstelleWahl kostenstellen={data.kostenstellen} value={kost1Id} onChange={setKost1Id} />
          {/* key: Ein anderes Jahr setzt die Formulare neu auf, samt Vorgabedatum und Grenzen des Jahres */}
          <Kost1Kontext.Provider value={kost1Id}>
            {art === "homeoffice" && <HomeofficeForm key={year} data={data} onNotice={setNotice} />}
            {art === "fahrt" && <FahrtForm key={year} data={data} onNotice={setNotice} />}
            {art === "verpflegung" && <VerpflegungForm key={year} data={data} onNotice={setNotice} />}
            {art === "entfernung" && <EntfernungTab key={year} data={data} onNotice={setNotice} />}
            {art === "arbeitszimmer" && <ArbeitszimmerForm key={year} data={data} onNotice={setNotice} />}
          </Kost1Kontext.Provider>
          <NoticeBanner notice={notice} />
        </section>

        <Liste data={data} />
      </div>
    </>
  );
}
