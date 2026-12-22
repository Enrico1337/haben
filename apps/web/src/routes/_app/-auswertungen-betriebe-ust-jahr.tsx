import { formatEuro } from "@haben/core";
import { useState } from "react";
import { Erklaerung } from "../../components/Erklaerung.tsx";
import { FormDialog } from "../../components/FormDialog.tsx";
import { NewTabLink } from "../../components/NewTabLink.tsx";
import { ScrollTable } from "../../components/ScrollTable.tsx";
import { formatDate } from "../../lib/format.ts";
import { KALENDERJAHR } from "../../lib/jahre.ts";
import type { getBetriebeUstZahlungen } from "../../server/functions/reports.ts";
import { UstKopf } from "./-auswertungen-betriebe-ust.tsx";
import { dialogZeilen, zahlungsSpalten } from "./-auswertungen-betriebe-ust-zeilen.ts";

type Jahr = NonNullable<Awaited<ReturnType<typeof getBetriebeUstZahlungen>>>;
type Betrieb = Jahr["betriebe"][number];

const DOKU = "https://haben.app/buchhaltung.html#mehrere-betriebe";

/**
 * Zahlungen ans Finanzamt je Betrieb (#484, Stufe 2b): die Zeilen „gezahlt“ und „erstattet“ der Anlage EÜR je Betrieb, im Vordruck des
 * Jahres. Die Zahlungen stehen je Betrieb in einem Dialog (DESIGN.md: Details zu einer Zeile klappen die Tabelle nicht auf).
 */
export function BetriebeUstJahrAnsicht({ data, jahr }: { data: Jahr; jahr: number }) {
  const spalten = zahlungsSpalten(data.zeilen);
  const gezahlt = data.betriebe.reduce((s, b) => s + b.gezahlt, 0);
  const erstattet = data.betriebe.reduce((s, b) => s + b.erstattet, 0);
  return (
    <>
      <UstKopf jahr={jahr} zeitraum={KALENDERJAHR} />
      <section className="card" aria-labelledby="betriebe-ust-jahr">
        <div className="titel-mit-erklaerung">
          <h2 id="betriebe-ust-jahr">Umsatzsteuer je Betrieb · {data.year}</h2>
          <Erklaerung name="Wie die Zahlungen ans Finanzamt auf die Betriebe kommen">
            Eine Zahlung zu einer Voranmeldung trägt je Betrieb seine gebuchte Zahllast im Zeitraum, abzüglich dessen, was ihm dafür schon zugeordnet ist. Der
            Betrieb für Buchungen ohne KOST1 trägt, was übrig bleibt, auch wenn die Zahllast heute von Kz 83 abweicht. Ist der Anteil negativ, ist er eine
            Erstattung, auch wenn insgesamt gezahlt wird. Das Jahr zählt wie in der gemeinsamen Anlage EÜR, auch bei Vorauszahlungen zum Jahreswechsel. Ist die
            Anlage EÜR des Jahres übermittelt oder vermerkt, bleibt die Aufteilung ihrer Zahlungen, wie sie bei der Abgabe war (nicht bei Abgaben ohne
            eingeschaltete Betriebe oder aus einer Version, die sie noch nicht festhielt); eine spätere Buchung gleicht die nächste Zahlung aus, die noch nicht
            fest ist, für denselben Zeitraum oder sonst zum Abschluss.
          </Erklaerung>
        </div>
        <p className="muted small intro-absatz">
          Zahlungen und Erstattungen von Umsatzsteuer für die Anlage EÜR je Betrieb. Die Aufteilung ist eine Vorgabe von Haben: Die Anleitung zur Anlage EÜR
          verlangt sie, sagt aber nicht, wie die Zahlungen auf die Betriebe entfallen. Stimme sie mit der Steuerberatung ab. Die Zeilen der Betriebe ergeben
          zusammen nicht die der gemeinsamen Anlage EÜR, nur ihr Saldo. <NewTabLink href={DOKU}>So teilt Haben auf</NewTabLink>
        </p>
        <ScrollTable className="report-table stack-table kost1-tabelle">
          <caption className="visually-hidden">Zahlungen ans Finanzamt je Betrieb, {data.year}</caption>
          <thead>
            <tr>
              <th scope="col">Betrieb</th>
              <th scope="col" className="num">
                Zahllast
              </th>
              <th scope="col" className="num">
                {spalten.gezahlt}
              </th>
              <th scope="col" className="num">
                {spalten.erstattet}
              </th>
              <th scope="col">Zahlungen</th>
            </tr>
          </thead>
          <tbody>
            {data.betriebe.map((b) => (
              <tr key={b.gruppe}>
                <th scope="row">
                  {b.name}
                  {b.isFallback && <div className="small muted">Für Buchungen ohne KOST1</div>}
                </th>
                <td className="num" data-label="Zahllast">
                  {formatEuro(b.zahllast)}
                </td>
                <td className="num" data-label={spalten.gezahltKurz}>
                  {formatEuro(b.gezahlt)}
                </td>
                <td className="num" data-label={spalten.erstattet}>
                  {formatEuro(b.erstattet)}
                </td>
                <td data-label="Zahlungen">
                  <Zahlungen betrieb={b} jahr={data.year} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Summe</th>
              <td className="num" data-label="Zahllast">
                {formatEuro(data.betriebe.reduce((s, b) => s + b.zahllast, 0))}
              </td>
              <td className="num" data-label={spalten.gezahltKurz}>
                {formatEuro(gezahlt)}
              </td>
              <td className="num" data-label={spalten.erstattet}>
                {formatEuro(erstattet)}
              </td>
              <td />
            </tr>
            <tr>
              <th scope="row" colSpan={2}>
                Saldo der gemeinsamen Anlage EÜR
              </th>
              <td className="num" data-label="Saldo" colSpan={2}>
                <strong>{formatEuro(data.saldo)}</strong>
              </td>
              <td />
            </tr>
          </tfoot>
        </ScrollTable>
      </section>
    </>
  );
}

/** „n Zahlungen“ in der Zeile, die Liste im Dialog */
function Zahlungen({ betrieb: b, jahr }: { betrieb: Betrieb; jahr: number }) {
  const [offen, setOffen] = useState(false);
  const zeilen = dialogZeilen(b.zahlungen, b.rest);
  if (zeilen.length === 0) return null;
  return (
    <>
      <button type="button" className="link-button" aria-haspopup="dialog" onClick={() => setOffen(true)}>
        {b.zahlungen.length === 0 ? "Buchungen ohne Zuordnung" : b.zahlungen.length === 1 ? "1 Zahlung" : `${b.zahlungen.length} Zahlungen`}
        <span className="visually-hidden"> von {b.name}</span>
      </button>
      <FormDialog open={offen} title={`Zahlungen ans Finanzamt von ${b.name} · ${jahr}`} onClose={() => setOffen(false)}>
        <form noValidate method="dialog" className="stack">
          <ScrollTable className="report-table stack-table">
            <caption className="visually-hidden">
              Zahlungen ans Finanzamt von {b.name}, {jahr}
            </caption>
            <thead>
              <tr>
                <th scope="col">Datum</th>
                <th scope="col">Für</th>
                <th scope="col" className="num">
                  Zahlung
                </th>
                <th scope="col" className="num">
                  Anteil
                </th>
              </tr>
            </thead>
            <tbody>
              {zeilen.map((z) => (
                <tr key={z.id}>
                  <td data-label="Datum">{z.datum && formatDate(z.datum)}</td>
                  <th scope="row">
                    {z.konto}
                    {z.eingefroren && <div className="small muted">fest seit der Abgabe der Anlage EÜR {jahr}</div>}
                  </th>
                  <td className="num" data-label="Zahlung">
                    {z.betrag !== null && formatEuro(z.betrag)}
                  </td>
                  <td className="num" data-label="Anteil">
                    {formatEuro(z.anteil)}
                  </td>
                </tr>
              ))}
            </tbody>
          </ScrollTable>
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
