import { formatEuro, type SphaerenGruppe, type WirtschaftsjahrEinstellung } from "@haben/core";
import { Link, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Field } from "../../components/Field.tsx";
import { BuchungLink } from "../../components/Ledger.tsx";
import { ScrollTable } from "../../components/ScrollTable.tsx";
import { JahrAuswahl } from "../../components/Zeitraumwahl.tsx";
import { formatDate } from "../../lib/format.ts";
import { laufendesJahr, monateImJahr, naheJahre } from "../../lib/jahre.ts";

/** Suchparameter von /auswertungen für die Berichte je KOST1-Gruppe (Sphären #497, Betriebe #484) */
export type Kost1Suche = {
  jahr: number;
  monat?: number;
  sphaeren?: "ja";
  betriebe?: "ja";
  gruppe?: SphaerenGruppe;
  betrieb?: string;
  seite?: number;
};

export interface Kost1Bericht {
  gruppen: { gruppe: string; name: string; ertrag: number; aufwand: number; ergebnis: number; hinweis?: string | null }[];
  gesamt: { ertrag: number; aufwand: number; ergebnis: number };
  buchungen: {
    id: string;
    buchungId: string;
    datum: string;
    text: string | null;
    konto: string;
    kost1: string | null;
    art: "ertrag" | "aufwand";
    betrag: number;
  }[];
  weitere: boolean;
}

/** Texte des jeweiligen Berichts */
export interface Kost1Texte {
  titel: string;
  /** Spaltenkopf und Name der Gruppe, etwa „Sphäre“ */
  gruppe: string;
  ueberschrift: string;
  erklaerung: string;
  gesamt: string;
  buchungenLabel: string;
}

/**
 * Ansicht der Berichte je KOST1-Gruppe: Ertrag, Aufwand und Ergebnis je Gruppe nach Buchungsdatum, mit Durchstieg zu den
 * Buchungszeilen. `suche` baut die Adresse des Berichts, `G` ist der Wert der Gruppe in der Adresse.
 */
export function Kost1Ansicht<G extends string>({
  data,
  texte,
  jahr,
  wj,
  monat,
  gruppe,
  seite,
  suche,
  schalter,
  hinweis,
}: {
  data: Kost1Bericht;
  texte: Kost1Texte;
  jahr: number;
  wj: WirtschaftsjahrEinstellung;
  monat?: number;
  gruppe?: G;
  seite: number;
  suche: (angaben: { jahr: number; monat?: number; gruppe?: G; seite?: number }) => Kost1Suche;
  /** Umschalter zwischen Ansichten des Berichts, nach der Wahl des Zeitraums (Betriebe: Ergebnis | Umsatzsteuer) */
  schalter?: ReactNode;
  hinweis?: ReactNode;
}) {
  const navigate = useNavigate();
  const auswahl = data.gruppen.find((g) => g.gruppe === gruppe);
  return (
    <>
      <header className="page-head">
        <div>
          <Link to="/auswertungen" search={{ jahr }}>
            Auswertungen
          </Link>
          <h1>{texte.titel}</h1>
        </div>
        <div className="actions">
          <JahrAuswahl
            jahr={jahr}
            jahre={naheJahre(jahr, laufendesJahr(wj.beginnMonat))}
            wj={wj}
            onWahl={(neu) => void navigate({ to: "/auswertungen", search: suche({ jahr: neu, monat, gruppe }) })}
          />
          <Field label="Zeitraum" hideLabel>
            {(control) => (
              <select
                {...control}
                value={monat ?? ""}
                onChange={(e) => void navigate({ to: "/auswertungen", search: suche({ jahr, monat: Number(e.target.value) || undefined, gruppe }) })}
              >
                <option value="">Gesamtes Jahr</option>
                {monateImJahr(jahr, wj.beginnMonat).map((m) => (
                  <option key={m.index} value={m.index + 1}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {schalter}
        </div>
      </header>
      {hinweis}
      <Summen<G> data={data} texte={texte} gruppe={gruppe} link={(g) => suche({ jahr, monat, gruppe: g })} />
      {auswahl && <Buchungen data={data} texte={texte} name={auswahl.name} seite={seite} link={(s) => suche({ jahr, monat, gruppe, seite: s })} />}
    </>
  );
}

function Summen<G extends string>({ data, texte, gruppe, link }: { data: Kost1Bericht; texte: Kost1Texte; gruppe?: G; link: (gruppe: G) => Kost1Suche }) {
  return (
    <section className="card" aria-labelledby="kost1-summen">
      <h2 id="kost1-summen">{texte.ueberschrift}</h2>
      <p className="muted small">{texte.erklaerung}</p>
      <ScrollTable className="report-table kost1-tabelle">
        <thead>
          <tr>
            <th scope="col">{texte.gruppe}</th>
            <th scope="col" className="num">
              Ertrag
            </th>
            <th scope="col" className="num">
              Aufwand
            </th>
            <th scope="col" className="num">
              Ergebnis
            </th>
          </tr>
        </thead>
        <tbody>
          {data.gruppen.map((g) => (
            <tr key={g.gruppe} aria-current={g.gruppe === gruppe ? "true" : undefined}>
              <td>
                <Link to="/auswertungen" search={link(g.gruppe as G)} aria-current={g.gruppe === gruppe ? "true" : undefined}>
                  {g.name}
                </Link>
                {g.hinweis && <div className="small muted">{g.hinweis}</div>}
              </td>
              <td className="num">{formatEuro(g.ertrag)}</td>
              <td className="num">{formatEuro(g.aufwand)}</td>
              <td className="num">{formatEuro(g.ergebnis)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{texte.gesamt}</th>
            <td className="num">{formatEuro(data.gesamt.ertrag)}</td>
            <td className="num">{formatEuro(data.gesamt.aufwand)}</td>
            <td className="num">{formatEuro(data.gesamt.ergebnis)}</td>
          </tr>
        </tfoot>
      </ScrollTable>
    </section>
  );
}

function Buchungen({
  data,
  texte,
  name,
  seite,
  link,
}: {
  data: Kost1Bericht;
  texte: Kost1Texte;
  name: string;
  seite: number;
  link: (seite: number) => Kost1Suche;
}) {
  return (
    <section className="card" aria-labelledby="kost1-einzelbuchungen">
      <h2 id="kost1-einzelbuchungen">Buchungen · {name}</h2>
      {data.buchungen.length === 0 ? (
        <p className="muted">Keine Buchungen in diesem Zeitraum.</p>
      ) : (
        <ScrollTable className="report-table">
          <thead>
            <tr>
              <th scope="col">Datum</th>
              <th scope="col">Buchung</th>
              <th scope="col">Konto</th>
              <th scope="col">KOST1</th>
              <th scope="col" className="num">
                Ertrag
              </th>
              <th scope="col" className="num">
                Aufwand
              </th>
            </tr>
          </thead>
          <tbody>
            {data.buchungen.map((b) => (
              <tr key={b.id}>
                <td>{formatDate(b.datum)}</td>
                <td>
                  <BuchungLink id={b.buchungId} date={b.datum}>
                    {b.text || "Buchung öffnen"}
                  </BuchungLink>
                </td>
                <td>{b.konto}</td>
                <td className="mono">{b.kost1 ?? ""}</td>
                <td className="num">{b.art === "ertrag" ? formatEuro(b.betrag) : ""}</td>
                <td className="num">{b.art === "aufwand" ? formatEuro(b.betrag) : ""}</td>
              </tr>
            ))}
          </tbody>
        </ScrollTable>
      )}
      {(seite > 1 || data.weitere) && (
        <nav className="actions" aria-label={texte.buchungenLabel}>
          {seite > 1 && (
            <Link className="btn" to="/auswertungen" search={link(seite - 1)}>
              Zurück
            </Link>
          )}
          {data.weitere && (
            <Link className="btn" to="/auswertungen" search={link(seite + 1)}>
              Weitere Buchungen
            </Link>
          )}
        </nav>
      )}
    </section>
  );
}
