import { tabTitel } from "../../../lib/tab-titel.ts";
import { ASSET_KINDS, ASSET_METHODS, formatEuro, gewinnermittlungImJahr, nutztHandelsplan, isKapitalgesellschaft, sichtbareAnlagen } from "@haben/core";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod/mini";
import { Icon } from "../../../components/Icon.tsx";
import { formatDate } from "../../../lib/format.ts";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { getAssets, getIabFn } from "../../../server/functions/assets.ts";
import { useAfaBuchen } from "../../../components/AfaBuchen.tsx";
import { Status } from "../../../components/Status.tsx";
import { menueGruppe } from "../../../lib/menue-gruppe.ts";
import { JahrAuswahl, Zeitraumwahl } from "../../../components/Zeitraumwahl.tsx";
import { ERSTES_JAHR, LETZTES_JAHR, jahrSchritt, jahrText, laufendesJahr, stichtagText } from "../../../lib/jahre.ts";
import styles from "../../../styles/auswertungen.css?url";
import { MoreActionsMenu } from "../../../components/MoreActionsMenu.tsx";

import { GeleasteFahrzeuge } from "./-fahrzeuge.tsx";
import { IabAnlagen } from "./-iab.tsx";
import { offenGrund, privatnutzungText } from "./-liste.ts";

export const Route = createFileRoute("/_app/anlagen/")({
  validateSearch: z.object({ jahr: z.optional(z.int().check(z.minimum(ERSTES_JAHR), z.maximum(LETZTES_JAHR))) }),
  loaderDeps: ({ search }) => ({ year: search.jahr }),
  loader: async ({ deps, context }) => {
    const [anlagen, iab] = await Promise.all([getAssets({ data: deps.year ?? laufendesJahr(context.wirtschaftsjahrBeginn) }), getIabFn()]);
    return { ...anlagen, iab };
  },
  head: () => ({ meta: [{ title: tabTitel("Anlagen") }], links: [{ rel: "stylesheet", href: styles }] }),
  component: AssetsPage,
});

function AssetsPage() {
  const data = Route.useLoaderData();
  const navigate = useNavigate();
  const { year, assets, vehicles } = data;
  // Was das Buchen des Jahres bucht: Anlagen und gemietete oder geleaste Fahrzeuge (#3085)
  const offen = data.afa.anlagen + data.afa.fahrzeuge.length;
  // Privatnutzung und EÜR gibt es nur im Einzelunternehmen; in GmbH und UG ist die Privatnutzung Arbeitslohn
  const { rechtsform, bilanzAbJahr, bilanzEinstieg, wirtschaftsjahrBeginn, wirtschaftsjahr } = Route.useRouteContext();
  const person = !isKapitalgesellschaft(rechtsform);
  // Dieselbe Rückfrage wie am Fehler der Anlage EÜR (#2884); der Name sagt, was gebucht wird (DESIGN.md › Rückfragen)
  const afa = useAfaBuchen(data.afa, { person });
  const buchenTitel = afa.titel;
  const euer = gewinnermittlungImJahr({ rechtsform, bilanzAbJahr, bilanzEinstieg }, year) === "euer";
  const handelsplan = nutztHandelsplan(rechtsform);

  const zurueck = jahrSchritt(year, -1, wirtschaftsjahr);
  const vor = jahrSchritt(year, 1, wirtschaftsjahr);
  // Jahre, in denen es Anlagen gibt, und das aktuelle
  const heute = laufendesJahr(wirtschaftsjahrBeginn);
  const years = [...new Set([heute, year, ...assets.flatMap((a) => a.schedule.map((r) => r.year)).filter((y) => y <= heute + 1)])].sort((a, b) => b - a);
  const shown = sichtbareAnlagen(assets, year);
  const total = (pick: (a: (typeof assets)[number]) => number) => shown.reduce((s, a) => s + pick(a), 0);

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{menueGruppe("/anlagen")}</div>
          <h1>Anlagen {jahrText(year, wirtschaftsjahr)}</h1>
        </div>
        <div className="actions">
          <Zeitraumwahl
            label="Jahr wählen"
            zurueck={zurueck ? { label: zurueck.label, link: { to: "/anlagen", search: { jahr: zurueck.jahr } } } : null}
            vor={vor ? { label: vor.label, link: { to: "/anlagen", search: { jahr: vor.jahr } } } : null}
          >
            <JahrAuswahl jahr={year} jahre={years} wj={wirtschaftsjahr} onWahl={(jahr) => void navigate({ to: "/anlagen", search: { jahr } })} />
          </Zeitraumwahl>
          <Link to="/anlagen/neu" className="btn">
            Anlage übernehmen
          </Link>
          {/* Ohne offene Abschreibung kein Knopf, der nur gesperrt herumsteht */}
          {offen > 0 && (
            <button type="button" className="btn btn-primary" onClick={afa.oeffnen} disabled={afa.busy || !data.canBook}>
              {buchenTitel}
            </button>
          )}
          <MoreActionsMenu label="Aktionen für Anlagen" items={[{ key: "csv", label: "CSV importieren", href: "/csv-import?art=anlagen" }]} />
        </div>
      </div>
      <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
        Das Anlagenverzeichnis führt die Anschaffungen, die du über mehrere Jahre abschreibst.
      </p>

      {afa.rueckfrage}
      {!data.canBook && offen > 0 && (
        <div className="banner banner-info" role="status">
          <Icon name="info" />
          <span>
            „{buchenTitel}“ geht ab dem 1. Dezember.
            {euer && " In der EÜR ist das schon enthalten."}
          </span>
        </div>
      )}
      <NoticeBanner notice={afa.notice} />

      <IabAnlagen daten={data.iab} anlagen={assets} jahr={year} kapitalgesellschaft={handelsplan} wj={wirtschaftsjahr} />

      <section className="card" aria-label="Anlagen">
        {shown.length === 0 ? (
          <>
            <p className="muted" style={{ margin: 0 }}>
              Keine Anlagen in {jahrText(year, wirtschaftsjahr)}; neue entstehen beim Buchen eines Belegs mit der Kategorie „Anlagegut“.
            </p>
            <Link to="/anlagen/neu" className="btn" style={{ alignSelf: "flex-start" }}>
              Anlage übernehmen
            </Link>
          </>
        ) : (
          <div className="table asset-liste">
            <div className="table-row head asset-cols">
              <div>Anlage</div>
              <div>Anschaffung</div>
              <div className="num">Buchwert 1.1.</div>
              <div className="num">Zugang</div>
              <div className="num">{handelsplan ? "AfA" : "AfA inkl. Sonder-AfA"}</div>
              <div className="num">Abgang</div>
              <div className="num">Buchwert {stichtagText(year, wirtschaftsjahr).slice(0, 6)}</div>
              <div>Status</div>
            </div>
            {shown.map((asset) => (
              <Link key={asset.id} to="/anlagen/$id" params={{ id: asset.id }} className="table-row asset-cols">
                <div>
                  {asset.name}
                  <div className="small muted">
                    {ASSET_KINDS[asset.kind].label} · {ASSET_METHODS[asset.method]}
                    {privatnutzungText(asset)}
                  </div>
                </div>
                <div className="small">
                  {formatDate(asset.acquisitionDate)}
                  <div className="muted">{formatEuro(asset.cost)}</div>
                </div>
                <div className="num">{formatEuro(asset.year?.opening ?? asset.closing ?? 0)}</div>
                <div className="num">{formatEuro(asset.year?.addition ?? 0)}</div>
                <div className="num">{formatEuro((asset.year?.depreciation ?? 0) + (asset.year?.specialDepreciation ?? 0))}</div>
                <div className="num">{formatEuro(asset.year?.disposal ?? 0)}</div>
                <div className="num">{formatEuro(asset.year?.closing ?? asset.closing ?? 0)}</div>
                <div>
                  {asset.bookedYears.includes(year) ? (
                    <Status tone="ok">Gebucht</Status>
                  ) : offenGrund(asset) ? (
                    <Status detail={offenGrund(asset)!}>Offen</Status>
                  ) : null}
                </div>
              </Link>
            ))}
            <div className="table-row asset-cols" style={{ fontWeight: 600 }}>
              <div>Summe</div>
              <div />
              <div className="num">{formatEuro(total((a) => a.year?.opening ?? a.closing ?? 0))}</div>
              <div className="num">{formatEuro(total((a) => a.year?.addition ?? 0))}</div>
              <div className="num">{formatEuro(total((a) => (a.year?.depreciation ?? 0) + (a.year?.specialDepreciation ?? 0)))}</div>
              <div className="num">{formatEuro(total((a) => a.year?.disposal ?? 0))}</div>
              <div className="num">{formatEuro(total((a) => a.year?.closing ?? a.closing ?? 0))}</div>
              <div />
            </div>
          </div>
        )}
      </section>

      {(person || vehicles.length > 0) && <GeleasteFahrzeuge fahrzeuge={vehicles} jahr={year} />}
    </>
  );
}
