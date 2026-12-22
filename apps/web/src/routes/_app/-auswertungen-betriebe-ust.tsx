import { formatEuro, MONTHS, periodKey } from "@haben/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Erklaerung } from "../../components/Erklaerung.tsx";
import { FormDialog } from "../../components/FormDialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { ScrollTable } from "../../components/ScrollTable.tsx";
import { JahrAuswahl, ZeitraumAuswahl, Zeitraumwahl } from "../../components/Zeitraumwahl.tsx";
import { formatDate } from "../../lib/format.ts";
import { IM_KALENDERJAHR, KALENDERJAHR, naheJahre, zeitraumSchritt } from "../../lib/jahre.ts";
import type { getBetriebeUmsatzsteuer } from "../../server/functions/reports.ts";
import { BetriebeSchalter } from "./-auswertungen-betriebe.tsx";
import { belegteZeilen } from "./-auswertungen-betriebe-ust-zeilen.ts";

type Bericht = NonNullable<Awaited<ReturnType<typeof getBetriebeUmsatzsteuer>>>;
type Gruppe = Bericht["gruppen"][number];

const QUARTALE = [1, 2, 3, 4].map((q) => ({ value: String(40 + q), label: `${q}. Quartal` }));
const ZEITRAEUME = [...MONTHS.map((name, i) => ({ value: String(i + 1), label: name })), ...QUARTALE, { value: String(KALENDERJAHR), label: "Jahr" }];

/** Kopf der Ansichten der Umsatzsteuer je Betrieb: Zeitraum (Monat, Quartal oder Jahr), Jahr und Schalter zum Bericht */
export function UstKopf({ jahr, zeitraum }: { jahr: number; zeitraum: number }) {
  const navigate = useNavigate();
  const such = (z: { jahr: number; code: number }) => ({
    jahr: z.jahr,
    betriebe: "ja" as const,
    betriebeAnsicht: "umsatzsteuer" as const,
    ustZeitraum: z.code,
  });
  const zurueck = zeitraumSchritt({ jahr, code: zeitraum }, -1, IM_KALENDERJAHR);
  const vor = zeitraumSchritt({ jahr, code: zeitraum }, 1, IM_KALENDERJAHR);
  return (
    <header className="page-head">
      <div>
        <Link to="/auswertungen" search={{ jahr }}>
          Auswertungen
        </Link>
        <h1>Betriebe</h1>
      </div>
      <div className="actions">
        <Zeitraumwahl
          label="Zeitraum wählen"
          zurueck={zurueck ? { label: zurueck.label, link: { to: "/auswertungen", search: such(zurueck.ziel) } } : null}
          vor={vor ? { label: vor.label, link: { to: "/auswertungen", search: such(vor.ziel) } } : null}
        >
          <ZeitraumAuswahl
            label="Zeitraum"
            wert={String(zeitraum)}
            optionen={ZEITRAEUME}
            onWahl={(neu) => void navigate({ to: "/auswertungen", search: such({ jahr, code: Number(neu) }) })}
          />
          <JahrAuswahl
            jahr={jahr}
            jahre={naheJahre(jahr)}
            onWahl={(neu) => void navigate({ to: "/auswertungen", search: such({ jahr: neu, code: zeitraum }) })}
          />
        </Zeitraumwahl>
        <BetriebeSchalter ansicht="umsatzsteuer" jahr={jahr} zeitraum={zeitraum} />
      </div>
    </header>
  );
}

/**
 * Umsatzsteuer je Betrieb (#484, Stufe 2a): Umsatzsteuer, Vorsteuer und Zahllast je Betrieb und je Gruppe ohne Betrieb, darunter
 * Kz 83 der Voranmeldung. Die Kennzahlen einer Gruppe stehen in einem Dialog (DESIGN.md: Details zu einer Zeile klappen die
 * Tabelle nicht auf). Am Handy stehen die Tabellen als Karten untereinander (`stack-table`).
 */
export function BetriebeUstAnsicht({ data, jahr }: { data: Bericht; jahr: number }) {
  const { gesendet } = data.kz83;
  return (
    <>
      <UstKopf jahr={jahr} zeitraum={data.period.month} />
      {gesendet && (
        <div className="banner" role="status">
          <Icon name="alert" />
          <span>
            Ans Finanzamt ging {gesendet.sentAt ? `am ${formatDate(gesendet.sentAt.slice(0, 10))}` : "zuvor"} eine andere Zahllast ({formatEuro(gesendet.kz83)})
            als hier aus den Buchungen. Prüfe die{" "}
            <Link to="/umsatzsteuer/$zeitraum" params={{ zeitraum: periodKey(data.period) }}>
              Voranmeldung
            </Link>
            .
          </span>
        </div>
      )}
      <section className="card" aria-labelledby="betriebe-ust">
        <div className="titel-mit-erklaerung">
          <h2 id="betriebe-ust">Umsatzsteuer je Betrieb · {data.zeitraum}</h2>
          <Erklaerung name="Wie die Umsatzsteuer je Betrieb entsteht">
            <ErklaerungText data={data} />
          </Erklaerung>
        </div>
        <p className="muted small intro-absatz">
          Wie sich die Zahllast der{" "}
          <Link to="/umsatzsteuer/$zeitraum" params={{ zeitraum: periodKey(data.period) }}>
            Voranmeldung
          </Link>{" "}
          auf deine Betriebe verteilt; Grundlage ist die Kostenstelle (KOST1) jeder Buchungszeile.
        </p>
        <ScrollTable className="report-table stack-table kost1-tabelle">
          <caption className="visually-hidden">Umsatzsteuer, Vorsteuer und Zahllast je Betrieb, {data.zeitraum}</caption>
          <thead>
            <tr>
              <th scope="col">Betrieb</th>
              <th scope="col" className="num">
                Umsatzsteuer
              </th>
              <th scope="col" className="num">
                Vorsteuer
              </th>
              <th scope="col" className="num">
                Zahllast
              </th>
              <th scope="col">Kennzahlen</th>
            </tr>
          </thead>
          <tbody>
            {data.gruppen.map((g) => (
              <GruppenZeile key={g.gruppe} gruppe={g} data={data} jahr={jahr} />
            ))}
          </tbody>
          <SummenZeilen data={data} />
        </ScrollTable>
      </section>
    </>
  );
}

function ErklaerungText({ data }: { data: Bericht }) {
  return (
    <>
      {data.versteuerung === "ist" ? "Umsatzsteuer nach Zahlungseingang (Ist)" : "Umsatzsteuer nach Leistungstag, ohne Angabe nach Rechnungsdatum (Soll)"},
      Vorsteuer nach Belegdatum. Die Gruppen ergeben zusammen die Voranmeldung; die Rundung zeigt, was sie auf volle Euro abschneidet. „Ohne KOST1“ trägt auch,
      was nicht aus Buchungen kommt. Ein Quartal führt die Namen zu den Buchungen des ganzen Jahres.
    </>
  );
}

/** Summe aller Gruppen und darunter Kz 83 der Voranmeldung mit dem, was beide trennt: Rundung auf volle Euro und Sondervorauszahlung */
function SummenZeilen({ data }: { data: Bericht }) {
  const { rundung, sondervorauszahlung, voranmeldung } = data.kz83;
  return (
    <tfoot>
      <tr>
        <th scope="row">Gesamt</th>
        <td className="num" data-label="Umsatzsteuer">
          {formatEuro(data.gesamt.umsatzsteuer)}
        </td>
        <td className="num" data-label="Vorsteuer">
          {formatEuro(data.gesamt.vorsteuer)}
        </td>
        <td className="num" data-label="Zahllast">
          {formatEuro(data.gesamt.zahllast)}
        </td>
        <td />
      </tr>
      {rundung !== 0 && (
        <tr>
          <th scope="row" colSpan={3}>
            Rundung auf volle Euro
            <div className="small muted">Die Voranmeldung meldet Bemessungsgrundlagen ohne Cent und rechnet die Steuer daraus.</div>
          </th>
          <td className="num" data-label="Betrag">
            {formatEuro(rundung)}
          </td>
          <td />
        </tr>
      )}
      {sondervorauszahlung !== 0 && (
        <tr>
          <th scope="row" colSpan={3}>
            Abzug der Sondervorauszahlung (Kz 39)
          </th>
          <td className="num" data-label="Betrag">
            {formatEuro(sondervorauszahlung)}
          </td>
          <td />
        </tr>
      )}
      <tr>
        <th scope="row" colSpan={3}>
          Zahllast laut Voranmeldung (Kz 83)
        </th>
        <td className="num" data-label="Betrag">
          <strong>{formatEuro(voranmeldung)}</strong>
        </td>
        <td />
      </tr>
    </tfoot>
  );
}

/** Der Name führt zu den Buchungen der Gruppe im Ergebnis: im Monat, bei einem Quartal (das Ergebnis kennt keines) im ganzen Jahr */
function GruppenZeile({ gruppe: g, data, jahr }: { gruppe: Gruppe; data: Bericht; jahr: number }) {
  const monat = data.period.month <= 12 ? data.period.month : undefined;
  return (
    <tr>
      <th scope="row" className="gruppe-name">
        <Link to="/auswertungen" search={{ jahr, betriebe: "ja", betrieb: g.gruppe, ...(monat ? { monat } : {}) }}>
          {g.name}
        </Link>
        {g.hinweis && <div className="small muted">{g.hinweis}</div>}
      </th>
      <td className="num" data-label="Umsatzsteuer">
        {formatEuro(g.umsatzsteuer)}
      </td>
      <td className="num" data-label="Vorsteuer">
        {formatEuro(g.vorsteuer)}
      </td>
      <td className="num" data-label="Zahllast">
        {formatEuro(g.zahllast)}
      </td>
      <td data-label="Kennzahlen">
        <Kennzahlen gruppe={g} rest={g.gruppe === "ohneKost1" && data.rest !== null} zeitraum={data.zeitraum} />
      </td>
    </tr>
  );
}

/** „n Kennzahlen“ in der Zeile, die Werte im Dialog (wie bei den gesendeten Voranmeldungen im Archiv) */
function Kennzahlen({ gruppe: g, rest, zeitraum }: { gruppe: Gruppe; rest: boolean; zeitraum: string }) {
  const [offen, setOffen] = useState(false);
  const zeilen = belegteZeilen(g.kennzahlen);
  if (zeilen.length === 0) return null;
  return (
    <>
      <button type="button" className="link-button" aria-haspopup="dialog" onClick={() => setOffen(true)}>
        {zeilen.length === 1 ? "1 Kennzahl" : `${zeilen.length} Kennzahlen`}
        <span className="visually-hidden"> von {g.name}</span>
      </button>
      <FormDialog open={offen} title={`Kennzahlen von ${g.name} · ${zeitraum}`} onClose={() => setOffen(false)}>
        <form noValidate method="dialog" className="stack">
          <ScrollTable className="report-table stack-table kennzahlen-dialog">
            <caption className="visually-hidden">
              Kennzahlen von {g.name}, {zeitraum}
            </caption>
            <thead>
              <tr>
                <th scope="col">Kz</th>
                <th scope="col">Bezeichnung</th>
                <th scope="col" className="num">
                  Bemessung
                </th>
                <th scope="col" className="num">
                  Steuer
                </th>
              </tr>
            </thead>
            <tbody>
              {zeilen.map((z) => (
                <tr key={z.kz}>
                  <td data-label="Kz">{z.kz}</td>
                  <th scope="row">{z.label}</th>
                  <td className="num" data-label="Bemessung">
                    {z.bemessung ? formatEuro(g.kennzahlen[z.bemessung]) : ""}
                  </td>
                  <td className="num" data-label="Steuer">
                    {z.steuer ? formatEuro(g.kennzahlen[z.steuer]) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </ScrollTable>
          {rest && (
            <p className="small muted">
              Enthält, was die Voranmeldung nicht aus Buchungen nimmt: die private Nutzung von Fahrzeugen, entnommene Anlagen, die Umsätze als Kleinunternehmer
              und Kz 43 und 48 nach dem Leistungstag von Rechnungen ohne KOST1.
            </p>
          )}
          <div className="actions">
            <button type="submit" className="btn">
              Schließen
            </button>
          </div>
        </form>
      </FormDialog>
    </>
  );
}
