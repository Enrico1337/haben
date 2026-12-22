import {
  averageRateLabel,
  distribute,
  formatDecimal,
  formatEuro,
  formatTaxRate,
  isCustomRate,
  MAX_BELEG_POSITIONEN,
  steuerWeichtVomSatzAb,
  type BasisPoints,
  type Cents,
} from "@haben/core";
import { flushSync } from "react-dom";
import { FundMarke } from "../../../components/Fundstellen.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { VorsteuerAnteil, zeilenAnteil } from "../../../components/VorsteuerAnteil.tsx";
import { averageRateConfirmed, pendingRates, taxRateDate, taxRateFieldError } from "../../../lib/tax-rate-field.ts";
import { gesamtLautBeleg, istAnteil, restFehlt } from "./-beleg-positionen.ts";
import { saetzeOhnePosition } from "./-beleg-pruefung.ts";
import { istAusgelesen, summenBetrag } from "./-beleg-satz-vom-beleg.ts";
import { OhnePositionHinweise, OhnePositionZeilen } from "./-beleg-satz-vom-beleg.tsx";
import { restErgaenzen } from "./-beleg-steuer-gehalten.ts";
import { abgleichZustand, saetzeOhnePositionMitBetrag } from "./-beleg-abgleich.ts";
import { AbrechnungBetrag, AbrechnungProben, KostenZeile } from "./-beleg-abrechnung.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";
import type { PositionBlattSteuerung } from "./-beleg-positionen-handy.tsx";

/*
 * Summen der Positionen gegen den Beleg (#1975), wie auf einer Rechnung: je Satz Netto und Umsatzsteuer, darunter das
 * Gesamt. Daneben, was auf dem Beleg steht: Die Steuer je Satz und das Gesamt lassen sich eintragen. Die Box darunter sagt,
 * ob die Positionen das Gesamt ergeben; Buchen hält an, solange nicht.
 */

/** `blatt` öffnet am Handy das Blatt einer neuen Position („Rest als Position“); ohne tut es nichts */
export function BelegSummen({ f, data, blatt = OHNE_BLATT }: { f: DocumentFormState; data: Detail; blatt?: PositionBlattSteuerung }) {
  const { saetze } = f;
  return (
    <div className="beleg-summen">
      <table className="summen-tabelle">
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Summe</span>
            </th>
            <th scope="col" className="num">
              Positionen
            </th>
            <th scope="col" className="num">
              laut Beleg
            </th>
          </tr>
        </thead>
        <tbody>
          {(saetze ?? []).map((s) => (
            <SatzZeilen key={s.taxRate} f={f} data={data} satz={s} />
          ))}
          <OhnePositionZeilen f={f} data={data} />
          <GesamtZeile f={f} data={data} />
        </tbody>
      </table>
      {[...(saetze ?? []).map((s) => s.taxRate), ...saetzeOhnePosition(f, Boolean(f.reverseCharge))].some((satz) => istAusgelesen(data.lautBeleg, f, satz)) ||
      istAusgelesen(data.lautBeleg, f, "gesamt") ? (
        <p id="summen-legende" className="small muted summen-legende">
          <span className="muster" aria-hidden="true" />
          Gestrichelt und getönt: so ausgelesen, mit dem Beleg vergleichen.
        </p>
      ) : null}
      <AbrechnungBetrag f={f} />
      <div className="summen-ergebnis">
        <OhnePositionHinweise f={f} />
        <RestBox f={f} blatt={blatt} />
      </div>
      {/* Ein Live-Bereich, der stehen bleibt (ein neu eingefügter würde oft nicht angesagt), mit dem Zustand ohne Betrag:
          So spricht er nur, wenn der Abgleich kippt, nicht bei jeder Ziffer (WCAG 4.1.3) */}
      <span className="visually-hidden" role="status">
        {abgleichZustand(f)}
      </span>
      <AverageRateConfirmation f={f} issueText={data.issues.find((issue) => issue.feld === "averageTaxRateApplies")?.text} />
    </div>
  );
}

const betrag = summenBetrag;

/** aria-describedby eines Felds „laut Beleg“: Fehler und, wenn ausgelesen, die Legende */
const beschreibung = (fehler: string | undefined, ausgelesen: boolean) =>
  [fehler, ausgelesen ? "summen-legende" : undefined].filter(Boolean).join(" ") || undefined;

function SatzZeilen({ f, data, satz }: { f: DocumentFormState; data: Detail; satz: { taxRate: BasisPoints; net: Cents; tax: Cents; berechnet: Cents } }) {
  const { reverseCharge, steuerLautBeleg, setSteuerLautBeleg, setDirty, error } = f;
  const rate = formatTaxRate(satz.taxRate);
  const fehler = error(`steuer-${satz.taxRate}`);
  // Toleranz für die Rundung je Position wie beim Hinweis über dem Formular (#3512), hier auch für eine von Haben
  // festgehaltene Steuer (ohne `ausBeleg`), zu der er schweigt. Bei § 13b, Erwerb und gebucht sind beide Werte gleich
  const anzahl = f.parsed.find((p) => p.taxRate === satz.taxRate)?.anzahl;
  const weichtAb = satz.tax !== satz.berechnet && steuerWeichtVomSatzAb([{ ...satz, anzahl }]).length > 0;
  return (
    <>
      <tr>
        <th scope="row">Netto {rate}</th>
        <td className="num">{betrag(f, satz.net)}</td>
        <td />
      </tr>
      <tr>
        <th scope="row">
          {reverseCharge ? `USt ${rate}, von dir geschuldet` : `USt ${rate}`} <FundMarke feld={`steuer-${satz.taxRate}`} />
        </th>
        {/* Die Steuer, die gebucht wird; weicht sie um mehr als die Rundung ab, steht darunter klein die gerechnete */}
        <td className="num">
          {/* Bei § 13b und Erwerb rechnet Haben die Steuer immer aus dem Netto; eine Steuer laut Beleg gilt dort nicht */}
          {betrag(f, reverseCharge ? satz.berechnet : satz.tax)}
          {weichtAb && <div className="small muted">gerechnet {betrag(f, satz.berechnet)}</div>}
        </td>
        {reverseCharge ? (
          <td />
        ) : (
          <td className="num">
            <input
              className={istAusgelesen(data.lautBeleg, f, satz.taxRate) ? "zeilen-feld num summen-feld ausgelesen" : "zeilen-feld num summen-feld"}
              inputMode="decimal"
              autoComplete="off"
              data-fund={`steuer-${satz.taxRate}`}
              aria-label={`Umsatzsteuer ${rate} laut Beleg`}
              value={steuerLautBeleg[satz.taxRate] ?? ""}
              placeholder={formatDecimal(satz.berechnet)}
              aria-invalid={fehler ? true : undefined}
              aria-describedby={beschreibung(fehler ? `steuer-${satz.taxRate}-fehler` : undefined, istAusgelesen(data.lautBeleg, f, satz.taxRate))}
              onChange={(e) => {
                f.steuerGehalten.current.delete(satz.taxRate);
                setSteuerLautBeleg((prev) => ({ ...prev, [satz.taxRate]: e.target.value }));
                setDirty(true);
              }}
            />
            {fehler && (
              <span id={`steuer-${satz.taxRate}-fehler`} className="field-error">
                {fehler}
              </span>
            )}
          </td>
        )}
      </tr>
    </>
  );
}

function GesamtZeile({ f, data }: { f: DocumentFormState; data: Detail }) {
  const { reverseCharge, gross, gesamt, setGesamt, setDirty, error, foreign, euroGross, abrechnung } = f;
  // Ein Rest hält das Buchen an; der Fokus springt dann hierher, die Box darunter sagt warum
  const fehler = error("gesamt") ?? error("rest");
  // Abrechnung über einen Zeitraum (#3005): Hier stehen die Kosten des Zeitraums gegen die Zahl, die der Beleg nennt; der
  // Betrag hat sein eigenes Feld im Block darunter — sonst müsste man ihn hier auf die Kostensumme setzen
  if (abrechnung) return <KostenZeile f={f} />;
  return (
    <tr className="summen-gesamt">
      <th scope="row">
        {reverseCharge ? "Zu zahlen (netto)" : "Gesamt"} <FundMarke feld="gesamt" />
      </th>
      <td className="num">
        {gross === null ? "–" : betrag(f, gross)}
        {foreign && (
          <div className="small muted" aria-live="polite">
            {euroGross === null ? "in Euro erst mit Kurs" : `in Euro ${formatEuro(euroGross)}`}
          </div>
        )}
      </td>
      <td className="num">
        <input
          className={istAusgelesen(data.lautBeleg, f, "gesamt") ? "zeilen-feld num summen-feld ausgelesen" : "zeilen-feld num summen-feld"}
          inputMode="decimal"
          autoComplete="off"
          data-fund="gesamt"
          aria-label={`Gesamt laut Beleg${foreign ? ` in ${f.currencyCode}` : " in Euro"}`}
          value={gesamt}
          placeholder="–"
          aria-invalid={fehler ? true : undefined}
          aria-describedby={beschreibung(fehler ? "beleg-rest" : undefined, istAusgelesen(data.lautBeleg, f, "gesamt"))}
          onChange={(e) => {
            setGesamt(e.target.value);
            setDirty(true);
          }}
        />
      </td>
    </tr>
  );
}

const OHNE_BLATT: PositionBlattSteuerung = { zeigen: () => {}, schliessen: () => {} };

/** Ergebnis des Abgleichs: stimmt, Rest offen, zu viel verteilt oder kein Gesamt laut Beleg */
function RestBox({ f, blatt }: { f: DocumentFormState; blatt: PositionBlattSteuerung }) {
  // Abrechnung über einen Zeitraum (#3005): zwei Proben, jede mit ihrer eigenen Bezugsgröße
  if (f.abrechnung) return <AbrechnungProben f={f} />;
  const { rest, gesamt, readOnly, error, saetze } = f;
  const fehler = error("gesamt");
  if (fehler) {
    return (
      <p id="beleg-rest" className="field-error">
        {fehler}
      </p>
    );
  }
  if (!gesamt.trim()) {
    return (
      <div id="beleg-rest" className="banner banner-info">
        <Icon name="info" size={16} />
        <span>Ohne Gesamt vom Beleg prüft Haben nichts nach.</span>
      </div>
    );
  }
  if (rest === null || saetze === null) return null;
  // Stimmt das Gesamt, steht aber ein Satz ohne Position da, sagt der Hinweis darüber, was fehlt
  if (rest === 0 && saetzeOhnePositionMitBetrag(f).length > 0) return null;
  if (rest === 0) {
    return (
      <div id="beleg-rest" className="banner banner-ok">
        <Icon name="check" size={16} />
        <span>Stimmt mit dem Beleg</span>
      </div>
    );
  }
  const fehlt = restFehlt(rest, gesamtLautBeleg(gesamt) ?? 0);
  return (
    <div id="beleg-rest" className="banner">
      <Icon name="alert" size={16} />
      <span>
        <strong>{fehlt ? `${betrag(f, Math.abs(rest))} nicht verteilt` : `${betrag(f, Math.abs(rest))} zu viel verteilt`}</strong>
        <br />
        {error("rest") ? "Erst wenn die Positionen das Gesamt ergeben, bucht Haben." : "Beim Buchen hält Haben hier an."}
      </span>
      {fehlt && !readOnly && f.positionen.filter((p) => !istAnteil(p)).length < MAX_BELEG_POSITIONEN && (
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            const basis = f.reverseCharge ? "netto" : f.basis;
            const { neu, steuer, freigegeben, neuGehalten } = restErgaenzen(
              f.positionen,
              f.steuerLautBeleg,
              f.steuerGehalten.current,
              gesamt,
              rest,
              basis,
              Boolean(f.reverseCharge),
            );
            flushSync(() => {
              if (neu) f.setPositionen((prev) => [...prev, neu]);
              if (freigegeben !== null) f.steuerGehalten.current.delete(freigegeben);
              if (neuGehalten !== null) f.steuerGehalten.current.add(neuGehalten);
              if (freigegeben !== null || neuGehalten !== null) f.setSteuerLautBeleg(steuer);
            });
            f.setDirty(true);
            // Der Knopf verschwindet mit dem Rest; der Fokus geht in den Betrag der neuen Position (WCAG 2.4.3), am Handy in ihrem Blatt
            if (neu) {
              blatt.zeigen(neu.key);
              document.getElementById(`position-betrag-${neu.key}`)?.focus();
            }
          }}
        >
          Rest als Position
        </button>
      )}
    </div>
  );
}

/** Vorschau der Vorsteuer mit Anteil je Satz; die Vorsteuer unbestätigter eigener Sätze steht als „Noch nicht abziehbar“ */
export function InputTaxPreview({ f }: { f: DocumentFormState }) {
  const { vorsteuerBeleg, category, touch, setVorsteuerAnteil, vorsteuerAnteile, setVorsteuerAnteile, setDirty, parsed, entnahmen } = f;
  const betrieb = betrieblichJeSatz(f);
  return (
    <VorsteuerAnteil
      beleg={vorsteuerBeleg}
      privateShare={privatanteilDerVorschau(f)}
      ohneEntnahmen={entnahmen !== null && entnahmen.size > 0}
      asset={category === "anlage"}
      importVat={category === "einfuhrumsatzsteuer"}
      onChange={touch(setVorsteuerAnteil)}
      onRateChange={(rate, value) => {
        setVorsteuerAnteile((prev) => ({ ...prev, [rate]: value }));
        setDirty(true);
      }}
      pending={pendingRates({
        booked: f.locked,
        confirmed: isConfirmed(f),
        reverseCharge: Boolean(f.reverseCharge),
        date: taxRateDate(f),
        rows: parsed.map((p) => ({ taxRate: p.taxRate, deductible: zeilenAnteil(vorsteuerBeleg, vorsteuerAnteile[p.taxRate] ?? "", p.taxRate) > 0 })),
      })}
      rows={parsed.map((p, index) => ({
        key: p.taxRate,
        taxRate: p.taxRate,
        vorsteuerAnteil: vorsteuerAnteile[p.taxRate] ?? "",
        net: betrieb[index]?.net ?? null,
        tax: betrieb[index]?.tax ?? null,
      }))}
    />
  );
}

/**
 * Privatanteil in Prozent für die Vorschau der Vorsteuer: Ein Privatanteil steht als Position (#1975), die Zeilen sind dann
 * schon ohne Entnahmen (0); ein ungültiger Anteil lässt keine Vorschau zu (null, #1221). Festgeschriebener Altbestand trägt
 * ihn noch als Prozentsatz am Beleg und rechnet wie gebucht
 */
export const privatanteilDerVorschau = (f: Pick<DocumentFormState, "entnahmen" | "vorsteuerBeleg" | "privateShareAmBeleg">) =>
  f.entnahmen === null ? null : f.vorsteuerBeleg.prozentAmBeleg ? f.privateShareAmBeleg : 0;

/**
 * Netto und Steuer je Satz ohne die Entnahmen, in Euro. Bei Fremdwährung wird nur für Sätze ohne verknüpfte
 * Entnahmen nach dem Netto laut Beleg geteilt. Ohne Kurs gibt es keine Vorschau.
 */
export function betrieblichJeSatz(
  f: Pick<DocumentFormState, "parsed" | "foreign" | "euroRows" | "entnahmen" | "entnahmenInEuro">,
): ({ net: Cents; tax: Cents } | null)[] {
  const { parsed, foreign, euroRows, entnahmen } = f;
  return parsed.map((p, index) => {
    const privat = entnahmen?.get(p.taxRate) ?? { net: 0, tax: 0 };
    if (!foreign) {
      const net = p.net - privat.net;
      // Ist das ganze Netto des Satzes Entnahme (ganz privat), trägt sie auch die volle Steuer laut Beleg (0 € Vorsteuer)
      return { net, tax: net === 0 && privat.net !== 0 ? 0 : p.tax - privat.tax };
    }
    const euro = euroRows?.[index];
    if (!euro) return null;
    const inEuro = f.entnahmenInEuro?.get(p.taxRate);
    if (inEuro) return { net: euro.net - inEuro.net, tax: euro.tax - inEuro.tax };
    if (privat.net === 0 || p.net === 0) return { net: euro.net, tax: euro.tax };
    const [, privatNetto] = distribute(euro.net, [p.net - privat.net, privat.net]);
    const [, privatSteuer] = distribute(euro.tax, [euro.net - privatNetto!, privatNetto!]);
    return { net: euro.net - privatNetto!, tax: euro.tax - privatSteuer! };
  });
}

/** Gilt der Haken § 24 dem eigenen Satz, der jetzt im Beleg steht? */
const isConfirmed = (f: DocumentFormState) =>
  averageRateConfirmed(
    f.confirmedRate,
    f.parsed.map((p) => p.taxRate),
    taxRateDate(f),
  );

/**
 * Braucht der Satz die Bestätigung § 24? Eigener Satz, kein § 13b und etwas abziehbar; an einem gebuchten Beleg nur, wenn er
 * bestätigt gebucht ist (das Kästchen steht dann gesperrt mit Haken), nicht an einem vor dem Update gebuchten (pendingRates)
 */
const needsConfirmation = (f: DocumentFormState, rate: BasisPoints) =>
  isCustomRate(rate, taxRateDate(f)) &&
  !f.reverseCharge &&
  zeilenAnteil(f.vorsteuerBeleg, f.vorsteuerAnteile[rate] ?? "", rate) > 0 &&
  (!f.locked || isConfirmed(f));

/**
 * Bestätigung zum eigenen Satz (#696): Nur der Durchschnittssatz eines Land- oder Forstwirts (§ 24 UStG) ist Vorsteuer.
 * Erscheint, sobald ein eigener Satz gewählt ist und von ihm etwas abziehbar wäre; ohne Abzug (Kleinunternehmer) ist die
 * Steuer ohnehin Aufwand. Ein Satz über 25 % ist ungültig: Das Kästchen ist dann rot und gesperrt.
 */
function AverageRateConfirmation({ f, issueText }: { f: DocumentFormState; issueText: string | undefined }) {
  const { positionen, setConfirmedRate, touch } = f;
  const averageTaxRateApplies = isConfirmed(f);
  const custom = positionen.find((p) => isCustomRate(p.taxRate, taxRateDate(f)));
  if (!custom || !needsConfirmation(f, custom.taxRate)) return null;
  const invalid = taxRateFieldError(custom.taxRate);
  const message = invalid ?? (averageTaxRateApplies ? undefined : issueText);
  return (
    <div className="checkbox-hinted">
      <label className="checkbox">
        <input
          type="checkbox"
          name="averageTaxRateApplies"
          checked={averageTaxRateApplies && !invalid}
          disabled={Boolean(invalid)}
          aria-describedby={message ? "durchschnittssatz-fehler durchschnittssatz-hinweis" : "durchschnittssatz-hinweis"}
          aria-invalid={message ? true : undefined}
          onChange={(e) => touch(setConfirmedRate)(e.target.checked ? custom.taxRate : null)}
        />
        {averageRateLabel(custom.taxRate)}
      </label>
      {/* Über 25 % der Grund der Sperre, sonst der Hinweis „Vor dem Buchen“ vom letzten Speichern, solange das Kästchen leer ist */}
      {message && (
        <span id="durchschnittssatz-fehler" className="field-error">
          {message}
        </span>
      )}
      <span id="durchschnittssatz-hinweis" className="field-hint">
        Ohne Haken bucht Haben den Beleg nicht. Ausländische Umsatzsteuer, etwa 20 % aus Österreich, ist keine Vorsteuer: Wähle dort 0 % und lass die Steuer im
        Aufwand.
      </span>
    </div>
  );
}
