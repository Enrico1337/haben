import { formatDecimal, formatEuro } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type Ref, useEffect, useState } from "react";
import { Accordion } from "../../../components/Accordion.tsx";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { Field } from "../../../components/Field.tsx";
import { GbrPartnerSelect } from "../../../components/GbrPartnerSelect.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { BuchungLinks } from "../../../components/Ledger.tsx";
import { UstIdVorBuchen } from "../../../components/UstIdVorFestschreiben.tsx";
import { ablegenRuecknehmbar, alsRechnungUebernommen, kursMonatKurz, wartendHinweis } from "../../../lib/belegliste.ts";
import { formatDate, formatDateTime, mitPunkt } from "../../../lib/format.ts";
import { checkSameInvoiceNumber } from "../../../server/functions/documents.ts";
import { type BelegFormApi, useBelegAktionen, useBelegFormApi } from "./-beleg-aktionen.tsx";
import { steuerSaetze } from "./-beleg-wort.ts";
import { Belegdaten } from "./-beleg-belegdaten.tsx";
import { VorlageHinweise, VorlagePositionen } from "./-beleg-vorlagegrundlage.tsx";
import { Positionen } from "./-beleg-positionen-tabelle.tsx";
import { SteuerSatzHinweis, steuerHinweiseAmBeleg } from "./-beleg-steuer-satz.tsx";
import { type Aufgeklappt, SoWirdGebucht } from "./-beleg-so-wird-gebucht.tsx";
import { Notiz, SteuerUndWaehrung } from "./-beleg-weitere-angaben.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";
import { type DocumentFormState, useDocumentForm } from "./-beleg-zustand.ts";

/** Formular des Belegs; die Knöpfe Speichern, Buchen und `⋯` stehen im Seitenkopf und erreichen es über `api` und `form` */
export function DocumentForm({
  data,
  inhaber,
  api,
  onDirtyChange,
  onBusyChange,
  onSaetzeChange,
  soWirdGebucht,
}: {
  data: Detail;
  inhaber: boolean;
  api?: Ref<BelegFormApi>;
  onDirtyChange: (dirty: boolean) => void;
  onBusyChange: (busy: boolean) => void;
  /** Die Steuersätze, für die das Formular „Umsatzsteuer laut Beleg“ hat (#2289) */
  onSaetzeChange: (saetze: number[]) => void;
  soWirdGebucht: Aufgeklappt;
}) {
  const f = useDocumentForm({ data, inhaber, onDirtyChange });
  const aktionen = useBelegAktionen(f, data);
  useBelegFormApi(api, f, aktionen);
  useEffect(() => onBusyChange(f.busy), [f.busy, onBusyChange]);
  // Als Text, damit der Effekt nur bei einer echten Änderung läuft: die Liste wird bei jedem Rendern neu gebaut
  const satzSchluessel = steuerSaetze(f).join(",");
  useEffect(() => onSaetzeChange(satzSchluessel ? satzSchluessel.split(",").map(Number) : []), [satzSchluessel, onSaetzeChange]);
  const { readOnly, dirty, form, onSave } = f;
  const { issues } = data;
  const gleicheNummer = useGleicheNummer(data, f);
  const [ablegenGrund, setAblegenGrund] = useState("");

  return (
    <form ref={form} id="beleg-form" className="stack" onSubmit={onSave} noValidate>
      {/* Ergebnis von Speichern, Buchen und Auslesen; die Knöpfe dazu stehen im Kopf, die Meldung rollt in den Blick */}
      <NoticeBanner notice={f.notice} />
      <BelegHinweise
        data={data}
        locked={f.locked}
        running={f.running}
        inhaber={inhaber}
        gesperrt={f.busy || f.running}
        onGutschrift={aktionen.gutschrift.oeffnen}
      />
      {/* Vorlagegrundlage (#3298): Kette zur Vorlage oder Ablage samt Rückgängig */}
      <VorlageHinweise data={data} inhaber={inhaber} busy={f.busy} onRueckgaengig={() => aktionen.zuruecknehmenNow()} />
      {/* Zustand des Belegs vor der inhaltlichen Prüfung: Der Hinweis unten sagt „worauf er wartet" und meint diesen */}
      {data.document.wartendFehler && (
        <div className="banner" role="status">
          <Icon name="alert" />
          <span>Die Freigabe ist verfallen. Der Beleg wurde nicht automatisch gebucht: {data.document.wartendFehler} Bitte prüfe und buche ihn erneut.</span>
        </div>
      )}

      {/* Passt die ausgewiesene Steuer nicht zu Netto × Satz (#2790): Hinweis, keine Sperre */}
      <SteuerSatzHinweis hinweise={steuerHinweiseAmBeleg(f, f.locked)} />

      <Belegdaten f={f} data={data} />

      {/* Vorlagegrundlagen: abgelegt ohne Positionen; in Vorlage der Abschlag laut Schreiben und die Positionen eingeklappt zum Korrigieren (#3298, #3386) */}
      {data.zustand === "abgelegt" || data.zustand === "in_vorlage" ? (
        <VorlagePositionen zustand={data.zustand} doc={data.document} zeilen={data.abschlag} keinBeleg={data.keinBelegInVorlage}>
          <Positionen f={f} data={data} />
        </VorlagePositionen>
      ) : (
        <Positionen f={f} data={data} />
      )}
      {/* Seltenes eingeklappt in einer Karte unter den Positionen, wie in Rechnung und Angebot (#355) */}
      <Accordion>
        <SteuerUndWaehrung f={f} data={data} />
        <Notiz f={f} />
        {/* Am gebuchten Beleg führt der Link zur Buchung ins Journal */}
        {!readOnly && !f.locked && <SoWirdGebucht f={f} data={data} aufgeklappt={soWirdGebucht} />}
      </Accordion>

      {/* Bleibt auch bei Änderungen stehen; beim Speichern oder Buchen prüft der Server neu */}
      {/* Wartend: Alles andere war beim Buchen in Ordnung; worauf er wartet, sagt der Hinweis oben */}
      {!readOnly && issues.length > 0 && data.document.status !== "wartend" && (
        <div className="banner" role="status">
          <Icon name="alert" />
          <span>
            Vor dem Buchen: {mitPunkt(issues.map((issue) => issue.text).join(", "))}
            {dirty && " Stand der letzten Speicherung."}
          </span>
        </div>
      )}
      {gleicheNummer.length > 0 && <MoeglicheDublette belege={gleicheNummer} offen={!f.locked && !readOnly} />}
      <ConfirmDialog
        open={aktionen.confirming}
        title="Beleg buchen?"
        facts={[
          ...(f.supplierName.trim() ? [{ label: "Lieferant", value: f.supplierName.trim() }] : []),
          ...(f.documentDate ? [{ label: "Belegdatum", value: formatDate(f.documentDate) }] : []),
          ...(f.belegBetrag === null
            ? []
            : [{ label: "Betrag", value: f.foreign ? `${formatDecimal(f.belegBetrag)} ${f.currencyCode}` : formatEuro(f.belegBetrag), strong: true }]),
        ]}
        // Gibt es noch einen offenen Beleg, ist „Buchen und weiter“ die Hauptaktion, „Buchen“ bleibt auf dem Beleg (#1975)
        confirmLabel={aktionen.weiterMoeglich ? "Buchen und weiter" : "Buchen"}
        // Ohne weiteren offenen Beleg meldet die Seite danach, dass alle geprüft sind
        onConfirm={() => aktionen.bookNow(true)}
        zweite={aktionen.weiterMoeglich ? { label: "Buchen", onConfirm: () => aktionen.bookNow(false) } : undefined}
        onClose={() => aktionen.setConfirming(false)}
        gesperrt={aktionen.buchenGesperrt}
      >
        {data.kursAusstehend ? (
          <p>
            Der Umrechnungskurs für {kursMonatKurz(data.kursAusstehend)} fehlt in Haben. Der Beleg wartet. Sobald der Kurs da ist, versucht Haben ihn zu buchen.
          </p>
        ) : (
          <p>Der Beleg wird gebucht und festgeschrieben. Danach ist er nicht mehr änderbar.</p>
        )}
        {aktionen.gesellschafter && (
          <>
            <p>Privat bezahlt oder mit Privatanteil: Die Einlage bzw. Entnahme gehört dem Gesellschafter, den du hier wählst.</p>
            <GbrPartnerSelect {...aktionen.gesellschafter} />
            {/* Der Grund der Sperre steht neben dem Knopf (DESIGN.md, Gesperrte Knöpfe) */}
            {aktionen.buchenGesperrt && <p className="small muted">Gebucht wird, sobald du den Gesellschafter gewählt hast.</p>}
          </>
        )}
        {gleicheNummer.length > 0 && (
          <p>
            <strong>Mögliche Dublette:</strong> Vom selben Lieferanten gibt es schon einen Beleg mit dieser Rechnungsnummer. Ist es dieselbe Rechnung, stünde
            die Ausgabe nach dem Buchen doppelt in den Büchern, mit Vorsteuerabzug auch die Vorsteuer.
          </p>
        )}
        <UstIdVorBuchen open={aktionen.confirming} reverseCharge={f.reverseCharge} contactId={f.supplierContactId} ustId={f.supplierUstId} />
      </ConfirmDialog>
      <ConfirmDialog
        open={aktionen.confirmingDelete}
        title={f.supplierName.trim() ? `Beleg von ${f.supplierName.trim()} löschen?` : "Beleg löschen?"}
        confirmLabel="Beleg löschen"
        danger
        onConfirm={aktionen.deleteNow}
        onClose={() => aktionen.setConfirmingDelete(false)}
      >
        <p>Der Beleg und seine Datei werden gelöscht. Das lässt sich nicht rückgängig machen.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={aktionen.ablegenOffen}
        title="Beleg ablegen?"
        confirmLabel="Ablegen"
        onConfirm={() => aktionen.ablegenNow(ablegenGrund)}
        onClose={() => aktionen.setAblegenOffen(false)}
      >
        <p>
          Der Beleg wird als „kein Buchungsbeleg“ abgelegt. Er bleibt im Archiv und als Anlage erhalten, wird aber weder gebucht noch als Ausgabe gezählt.{" "}
          {ablegenRuecknehmbar(data)
            ? "Rückgängig geht jederzeit."
            : "Dieselbe Datei ist als Ausgangsrechnung gebucht; rückgängig geht es erst nach deren Storno."}
        </p>
        <Field label="Grund (optional)">
          {(control) => (
            <input
              {...control}
              name="ablegenGrund"
              value={ablegenGrund}
              maxLength={200}
              onChange={(event) => setAblegenGrund(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                aktionen.ablegenNow(ablegenGrund);
              }}
            />
          )}
        </Field>
      </ConfirmDialog>
      <GutschriftRueckfrage gutschrift={aktionen.gutschrift} />
    </form>
  );
}

/** Rückfrage vor „Als Gutschrift übernehmen“ (#2584) */
function GutschriftRueckfrage({ gutschrift }: { gutschrift: ReturnType<typeof useBelegAktionen>["gutschrift"] }) {
  return (
    <ConfirmDialog
      open={gutschrift.offen}
      title="Als Gutschrift übernehmen?"
      confirmLabel="Übernehmen"
      onConfirm={gutschrift.now}
      onClose={gutschrift.schliessen}
    >
      <p>
        Der Beleg bleibt als Original erhalten. Die Datei geht als wartende Ausgangsrechnung nach Rechnungen; dort prüfst du die Angaben und übernimmst sie.
      </p>
    </ConfirmDialog>
  );
}

/** Hinweise über dem Formular: KI liest aus, Fehler beim Auslesen, Herkunft, Dauerbeleg, gebucht */
function BelegHinweise({
  data,
  locked,
  running,
  inhaber,
  gesperrt,
  onGutschrift,
}: {
  data: Detail;
  locked: boolean;
  running: boolean;
  inhaber: boolean;
  /** Gesperrt wie der Menüpunkt: während Speichern, Buchen oder Auslesen */
  gesperrt: boolean;
  onGutschrift: () => void;
}) {
  const doc = data.document;
  // Erhaltene Gutschrift (#2584): Der Hinweis bietet die Übernahme als Ausgangsrechnung direkt an; nur der Inhaber handelt
  const gutschrift = data.gutschrift && doc.status === "neu" && !doc.abgelegtAm && !data.inVorlage && doc.mimeType === "application/pdf";
  return (
    <>
      {running && (
        <div className="banner banner-info" role="status">
          <Icon name="info" />
          <span>
            {doc.extractionStatus === "wartet"
              ? "Der Beleg wartet auf die KI-Auslesung. Die Felder füllen sich, sobald er dran ist."
              : "Die KI liest den Beleg gerade aus. Die Felder füllen sich gleich."}
          </span>
        </div>
      )}
      {/* „Keine Ausgabe“ ist erledigt, sobald die Datei als Ausgangsrechnung übernommen ist (#3543) */}
      {doc.extractionError && !locked && !alsRechnungUebernommen(doc.abgelegtGrund) && (
        <div className={`banner${doc.extractionStatus === "fehler" ? " banner-danger" : ""}${gutschrift ? " banner-aktion" : ""}`} role="status">
          <Icon name="alert" />
          <span>{doc.extractionError}</span>
          {gutschrift && inhaber && (
            <button type="button" className="btn btn-sm" disabled={gesperrt} onClick={onGutschrift}>
              Als Gutschrift übernehmen
            </button>
          )}
        </div>
      )}
      {data.dauerbeleg && (
        <p className="small" style={{ margin: 0 }}>
          Aus dem Dauerbeleg{" "}
          <Link to="/dauerbelege/$id" params={{ id: data.dauerbeleg.id }}>
            {data.dauerbeleg.name ?? "Vorlage"}
          </Link>{" "}
          angelegt. Die Datei ist der dort hinterlegte Vertrag.{!locked && " Prüf ihn und buche ihn."}
        </p>
      )}
      {doc.status === "wartend" && data.kursUeberfaellig && data.kursMonat && (
        <div className="banner banner-warn" role="status">
          <Icon name="alert" />
          <span>
            Der Kurs für {doc.currency} {kursMonatKurz(data.kursMonat)} fehlt noch. Der Beleg wartet darauf, und die Voranmeldung für den Zeitraum lässt sich
            nicht senden, solange er offen ist. Ruf die Kurse unter{" "}
            <Link to="/einstellungen" search={{ bereich: "waehrung" }}>
              Einstellungen › Fremdwährung
            </Link>{" "}
            erneut ab oder lade dort die BMF-Datei hoch. Haben bucht den Beleg danach. Ein dort von Hand eingetragener Kurs rechnet ihn nur um, buchen musst du
            ihn dann selbst.
          </span>
        </div>
      )}
      {doc.status === "wartend" && (
        <div className="banner banner-info" role="status">
          <Icon name="info" />
          <span>
            {wartendHinweis(data.kursMonat)} Haben bucht ihn dann so, wie du ihn freigegeben hast. Speicherst du eine Änderung, nimmt das die Freigabe zurück,
            und der Beleg ist wieder zu prüfen.
          </span>
        </div>
      )}
      {locked && !data.cancellation && (
        <div className="banner banner-ok" role="status">
          <Icon name="check" />
          <span>
            Gebucht {doc.lockedAt ? formatDateTime(doc.lockedAt) : ""}. Der Beleg ist festgeschrieben.
            {data.buchungen.length > 0 && (
              <>
                {" "}
                Im Journal: <BuchungLinks buchungen={data.buchungen} />.
              </>
            )}
          </span>
        </div>
      )}
      {/* Nach dem Storno steht der Hinweis „Gebucht“ nicht mehr; der Weg ins Journal bleibt, auch für die Steuerberatung */}
      {locked && data.cancellation && data.buchungen.length > 0 && (
        <p className="small" style={{ margin: 0 }}>
          Im Journal: <BuchungLinks buchungen={data.buchungen} />.
        </p>
      )}
    </>
  );
}

/**
 * Hinweis auf eine mögliche Dublette (#1314): andere Belege desselben Lieferanten mit derselben Rechnungsnummer, mit
 * Datum, Betrag, Stand und Link. Nur ein Hinweis; Speichern und Buchen bleiben möglich.
 */
function MoeglicheDublette({ belege, offen }: { belege: Detail["gleicheNummer"]; offen: boolean }) {
  return (
    <div className="banner" role="status">
      <Icon name="alert" />
      <span>
        Mögliche Dublette: Vom selben Lieferanten gibt es schon {belege.length === 1 ? "einen Beleg" : `${belege.length} Belege`} mit dieser Rechnungsnummer:{" "}
        {belege.map((b, i) => (
          <span key={b.id}>
            {i > 0 && "; "}
            <Link to="/belege/$id" params={{ id: b.id }}>
              {b.supplierName} {b.invoiceNumber}
            </Link>
            {b.documentDate && ` vom ${formatDate(b.documentDate)}`}, {formatEuro(b.gross)}, {b.gebucht ? "gebucht" : "noch nicht gebucht"}
          </span>
        ))}
        .{offen && " Ist es dieselbe Rechnung, buche sie nur einmal. Speichern und Buchen gehen trotzdem, weil manche Lieferanten Nummern doppelt vergeben."}
      </span>
    </div>
  );
}

/**
 * Mögliche Dubletten zu den Eingaben (#1314, #1378): ohne Änderung an Lieferant und Nummer der Stand vom Laden, sonst
 * kurz nach dem Tippen neu vom Server. So stimmen Hinweis und Buchungsdialog auch vor dem Speichern.
 */
function useGleicheNummer(data: Detail, f: DocumentFormState): Detail["gleicheNummer"] {
  const pruefen = useServerFn(checkSameInvoiceNumber);
  const [treffer, setTreffer] = useState(data.gleicheNummer);
  const { document: doc, gleicheNummer: gespeichert } = data;
  const { supplierName, supplierUstId, supplierContactId, invoiceNumber, gross, locked, readOnly } = f;
  useEffect(() => {
    const unveraendert =
      supplierName === doc.supplierName &&
      supplierUstId === doc.supplierUstId &&
      supplierContactId === doc.supplierContactId &&
      invoiceNumber === doc.invoiceNumber;
    if (unveraendert || locked || readOnly) {
      setTreffer(gespeichert);
      return;
    }
    let gilt = true;
    const warten = setTimeout(() => {
      const eingaben = { supplierName, supplierUstId, supplierContactId, invoiceNumber, gross: gross ?? 0 };
      pruefen({ data: { id: doc.id, recurringDocumentId: doc.recurringDocumentId, ...eingaben } })
        .then((neu) => gilt && setTreffer(neu))
        .catch(() => {});
    }, 400);
    return () => {
      gilt = false;
      clearTimeout(warten);
    };
  }, [pruefen, doc, gespeichert, supplierName, supplierUstId, supplierContactId, invoiceNumber, gross, locked, readOnly]);
  return treffer;
}
