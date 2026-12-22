import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AMAZON_MARKETPLACES } from "@haben/core";
import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { NoticeBanner } from "../../components/NoticeBanner.tsx";
import { PURPOSE_SHORT } from "../../lib/kontozweck.ts";
import { useAction } from "../../lib/use-action.ts";
import { useSubmitCheck } from "../../lib/use-submit-check.ts";
import { updateBankAccount } from "../../server/functions/bank.ts";
import { FormDialog } from "../../components/FormDialog.tsx";
import { Field } from "../../components/Field.tsx";
import { UploadButton } from "../../components/UploadButton.tsx";
import { ImportMeldungen, importMessages, type ImportMessage } from "../../components/BankImportMeldungen.tsx";
import type { FintsZustand } from "../../components/FintsAbruf.tsx";
import { DateiAnleitung } from "../../components/DateiAnleitung.tsx";
import { type DateiWeg, dateiWeg } from "../../lib/psp-wege.ts";
import { AnfangsbestandFelder, useAnfangsbestand } from "./-bank-anfangsbestand.tsx";
import { NeuesKontoForm } from "./-bank-konto-neu.tsx";
import { SachkontoFeld, type SachkontoDaten } from "./-bank-sachkonto.tsx";
import { useDateiMeldungen } from "./-bank-datei-import.ts";
import { type BankWeg, KontoVerbinden, type VerbindenDialog } from "./-bank-verbinden.tsx";
import type { Data } from "./-bank-daten.ts";
import { nachPruefung } from "../../lib/felder-pruefen.ts";
import { BankKostenstellenWahl, type BankKostenwahl } from "./-bank-kostenstellen.tsx";

/**
 * Name und Zweck eines Kontos im Dialog (#1951), etwa „Geschäftskonto“ und „Steuerkonto“ bei derselben Bank, dazu das
 * Sachkonto bis zur ersten Buchung (#1853) und der Anfangsbestand, wo kein Auszug den Kontostand nennt (#2503, #2735)
 */
export function NameUndZweckDialog({
  account,
  purposes,
  ledger,
  sachkonten,
  onClose,
}: {
  account: Data["accounts"][number];
  purposes: Data["purposes"];
  ledger: string | undefined;
  sachkonten: SachkontoDaten & Pick<Data, "kostenstellen">;
  onClose: () => void;
}) {
  const router = useRouter();
  const updateFn = useServerFn(updateBankAccount);
  const [name, setName] = useState(account.name);
  const [purpose, setPurpose] = useState(account.purpose);
  const [marketplace, setMarketplace] = useState(account.marketplace ?? "");
  const [bankLedgerIndex, setBankLedgerIndex] = useState(account.bankLedgerIndex);
  const [kostenwahl, setKostenwahl] = useState<BankKostenwahl>({});
  const [autoAllocationEnabled, setAutoAllocationEnabled] = useState(account.autoAllocationEnabled);
  const dienstleister = account.purpose === "zahlungsdienstleister";
  const anfangsbestand = useAnfangsbestand(account);
  // Ein Privatkonto zeigt keinen Stand; der Server lehnt ihn dort ab
  const mitAnfangsbestand = account.anfangsbestandMoeglich && purpose !== "privat";
  // Ein Privatkonto bucht keine Rechnungen, ein Zahlungsdienstleister hat eigene Regeln für Zahlung und Gebühr
  const mitAutomatik = !dienstleister && purpose !== "privat";
  const { busy, notice, run } = useAction();
  const { form, error, check } = useSubmitCheck({
    name: name.trim() === "" ? "Trag einen Namen ein." : null,
    ...(mitAnfangsbestand ? anfangsbestand.fehler : { anfangsbestand: null, stichtag: null }),
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    void run(async () => {
      await updateFn({
        data: {
          id: account.id,
          name,
          purpose: purpose === "zahlungsdienstleister" ? undefined : purpose,
          marketplace: account.provider === "amazon" ? marketplace : undefined,
          // Nach der ersten Buchung fest; ein privates Konto hat keins (der Server setzt es dann zurück)
          bankLedgerIndex: account.geldkontoFest || purpose === "privat" ? undefined : bankLedgerIndex,
          anfangsbestand: mitAnfangsbestand ? anfangsbestand.wert : undefined,
          defaultKost1Id: kostenwahl.kost1Id,
          defaultKost2Id: kostenwahl.kost2Id,
          // Nur am Bankkonto; der Server schaltet sie am Privatkonto aus
          autoAllocationEnabled: mitAutomatik ? autoAllocationEnabled : undefined,
        },
      });
      await router.invalidate();
      onClose();
    });
  }

  return (
    <FormDialog open title="Name und Zweck" onClose={onClose}>
      <form ref={form} onSubmit={onSubmit} aria-label="Name und Zweck des Kontos" noValidate>
        <p className="small muted" style={{ margin: 0 }}>
          {PURPOSE_SHORT[account.purpose]} ·{" "}
          {account.iban ? account.iban.replace(/(.{4})/g, "$1 ").trim() : `${account.ledgerIndex !== null ? "Verrechnungskonto" : "Sachkonto"} ${ledger ?? ""}`}
        </p>
        <Field label="Name des Kontos" error={error("name")}>
          {(control) => <input {...control} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />}
        </Field>
        {!dienstleister && (
          <Field label="Zweck">
            {(control) => (
              <select {...control} value={purpose} onChange={(e) => setPurpose(e.target.value as typeof purpose)}>
                {purposes.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {purpose !== "privat" && (
          <SachkontoFeld
            daten={sachkonten}
            kontoId={account.id}
            wert={bankLedgerIndex}
            onChange={setBankLedgerIndex}
            dienstleister={dienstleister}
            verrechnungskonto={account.ledgerIndex !== null ? ledger : undefined}
            fest={account.geldkontoFest}
          />
        )}
        {account.provider === "amazon" && (
          <Field label="Marktplatz">
            {(control) => (
              <select
                {...control}
                value={marketplace}
                onChange={(e) => setMarketplace(e.target.value)}
                disabled={account.hasTransactions}
                aria-describedby="marktplatz-hinweis"
              >
                {AMAZON_MARKETPLACES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {account.provider === "amazon" && (
          <span className="small muted" id="marktplatz-hinweis">
            {account.hasTransactions
              ? "Der Marktplatz lässt sich nach dem ersten Import nicht mehr ändern, damit kein Report in das falsche Konto läuft."
              : "Jede Amazon-Abrechnung gehört zu ihrem Marktplatz; ein Report für einen anderen Marktplatz wird abgelehnt."}
          </span>
        )}
        <BankKostenstellenWahl
          kostenstellen={sachkonten.kostenstellen}
          wert={kostenwahl}
          vorgabe={{ kost1Id: account.defaultKost1Id, kost2Id: account.defaultKost2Id }}
          label=" für Direktbuchungen"
          onChange={setKostenwahl}
        />
        {mitAnfangsbestand && <AnfangsbestandFelder a={anfangsbestand} dienstleister={dienstleister} error={error} />}
        {mitAutomatik && <AutomatikFeld checked={autoAllocationEnabled} onChange={setAutoAllocationEnabled} />}
        {!dienstleister && (
          <span className="small muted">
            Der Name ist nur Anzeige; Umsätze und Import über die IBAN bleiben, wie sie sind. Der Zweck steuert Vorschläge im Bankabgleich (Geldtransit zwischen
            eigenen Konten, Umsatzsteuer auf dem Steuerkonto, Privat beim Privatkonto), die IBAN für „Bankverbindung ändern“ beim Finanzamt und die Deckung der
            Zahllast in der Übersicht.
          </span>
        )}
        <NoticeBanner notice={notice} />
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Speichern
          </button>
        </div>
      </form>
    </FormDialog>
  );
}

/** Haken der Zuordnung ohne Klick (auto-zuordnung.ts) mit dem Hinweis, wann sie bucht */
function AutomatikFeld({ checked, onChange }: { checked: boolean; onChange: (ein: boolean) => void }) {
  return (
    <div className="checkbox-hinted">
      <label className="checkbox">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby="auto-zuordnung-hinweis" />
        <span>Eindeutige Zahlungseingänge automatisch zuordnen</span>
      </label>
      <span id="auto-zuordnung-hinweis" className="field-hint">
        Haben bucht einen Eingang in Euro ohne Klick auf seine Rechnung, wenn der Betrag genau dem offenen Betrag entspricht, der Verwendungszweck die
        vollständige Rechnungsnummer oder den Verwendungszweck der Rechnung nennt, keine andere Rechnung in Frage kommt und sein Zeitraum noch nicht gemeldet
        ist. Alles andere bleibt ein Vorschlag, ebenso Umsätze aus einer externen Quelle der REST-API und alles nach dem Stilllegen des Kontos. Die IBAN des
        Zahlers hinterlegt Haben dabei nicht am Kontakt. Jede Zuordnung steht im Änderungsprotokoll und lässt sich aufheben.
      </span>
    </div>
  );
}

/** „Datei importieren“ an einem Konto eines Zahlungsdienstleisters (#2008): Format vom Konto, Anleitung eingeklappt */
function DateiMitAnleitung({
  name,
  weg,
  busy,
  onFiles,
  onClose,
}: {
  name: string;
  weg: DateiWeg;
  busy: boolean;
  onFiles: (files: File[]) => void;
  onClose: () => void;
}) {
  return (
    <FormDialog open title={`Datei importieren: ${name}`} onClose={onClose}>
      {/* Ein Formular, damit der Dialog Abstände und Fußzeile wie die übrigen bekommt; abgeschickt wird über die Dateiwahl */}
      <form noValidate aria-label={`Datei importieren: ${name}`} onSubmit={nachPruefung((e) => e.preventDefault())}>
        <p className="small muted" style={{ marginBottom: 0 }}>
          {weg.datei}. Schon importierte Zeilen erkennt Haben wieder; eine Datei zweimal schadet nicht.
        </p>
        <details>
          <summary>So bekommst du die Datei</summary>
          <DateiAnleitung weg={weg} />
        </details>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <UploadButton multiple accept={weg.accept} disabled={busy} className="btn btn-primary" inputLabel={`${weg.datei} für ${name}`} onFiles={onFiles}>
            Dateien wählen
          </UploadButton>
        </div>
      </form>
    </FormDialog>
  );
}

/** Was Kopf und „Konto hinzufügen“ von der Seite brauchen */
type KopfDaten = Pick<Data, "sync" | "fints" | "zahlungsdienstleister" | "kontenrahmen" | "vergebeneSachkonten">;

const DATEIEN = ".csv,.xml,.txt,text/csv,application/xml,text/xml";

/**
 * Import von Kontoauszügen: „Datei importieren“ am Konto oder im Menü seiner Karte importiert in dieses Konto (oeffnenFuer). Die Seite
 * stellt `meldungen` unter die Kartenleiste. `beimSchliessen` läuft bei „Meldungen schließen“ mit, etwa damit der
 * Amazon-Abruf, dessen Meldungen hier stehen, sie auch auf dem Server schließt (#2209).
 */
export function useDateiImport(data: Pick<Data, "accounts" | "allAccounts" | "accountId">, beimSchliessen?: () => void) {
  const router = useRouter();
  const { busy, messages, setMessages, importieren, kontoGewaehlt, trotzAbruf } = useDateiMeldungen();
  /** Konto für die nächste Wahl über das Menü einer Karte */
  const [ziel, setZiel] = useState<string | null>(null);
  const zielEingabe = useRef<HTMLInputElement>(null);
  /** Konto eines Zahlungsdienstleisters mit bekanntem Format: erst der Dialog mit der Anleitung (#2008) */
  const [mitAnleitung, setMitAnleitung] = useState<{ id: string; name: string; weg: DateiWeg } | null>(null);

  // Das gewählte Konto steht in der Nachfrage zuerst
  const gewaehlt = data.allAccounts ? null : data.accountId;
  const alleKonten = [...data.accounts].sort((a, b) => Number(b.id === gewaehlt) - Number(a.id === gewaehlt)).map((a) => ({ id: a.id, name: a.name }));

  return {
    busy,
    setMessages,
    hatMeldungen: messages.length > 0,
    importieren,
    /** Dateiauswahl für ein bestimmtes Konto, aus dem Menü seiner Karte oder dem Hinweis „Veraltet“ */
    oeffnenFuer: (kontoId: string) => {
      const konto = data.accounts.find((a) => a.id === kontoId);
      const weg = konto?.purpose === "zahlungsdienstleister" && konto.provider ? dateiWeg(konto.provider) : null;
      if (konto && weg) return setMitAnleitung({ id: konto.id, name: konto.name, weg });
      setZiel(kontoId);
      zielEingabe.current?.click();
    },
    /** Unsichtbares Eingabefeld für den Import in ein gewähltes Konto; kein Knopf, die Menüs öffnen es */
    zielFeld: (
      <>
        {mitAnleitung && (
          <DateiMitAnleitung
            {...mitAnleitung}
            busy={busy}
            onFiles={(files) => {
              setMitAnleitung(null);
              void importieren(files, mitAnleitung.id);
            }}
            onClose={() => setMitAnleitung(null)}
          />
        )}
        <input
          ref={zielEingabe}
          type="file"
          multiple
          accept={DATEIEN}
          className="visually-hidden"
          aria-label="Kontoauszugsdateien"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(event) => {
            const files = [...(event.currentTarget.files ?? [])];
            event.currentTarget.value = "";
            if (files.length > 0) void importieren(files, ziel);
          }}
        />
      </>
    ),
    meldungen: (
      <ImportMeldungen
        messages={messages}
        accounts={data.accounts.filter((a) => a.purpose !== "zahlungsdienstleister")}
        accountId={gewaehlt ?? ""}
        alleKonten={alleKonten}
        onKontoGewaehlt={kontoGewaehlt}
        onTrotzAbruf={trotzAbruf}
        busy={busy}
        onImported={(result, file) => {
          // Nur die Rückfragen zur Datei ersetzen; andere Dateien aus derselben Auswahl behalten ihre Meldungen.
          setMessages((bisher) => [...bisher.filter((m) => m.datei?.file !== file && m.abrufAusnahme?.file !== file), ...importMessages(result, file)]);
          void router.invalidate();
        }}
        onClose={() => {
          setMessages([]);
          beimSchliessen?.();
        }}
      />
    ),
  };
}
export type DateiImport = ReturnType<typeof useDateiImport>;

/**
 * Kopf der Seite Verbindungen: „Konten hinzufügen ▾“; Enable Banking und FinTS öffnet die Seite über
 * onBankWeg, „Kontoauszüge als Datei“ und „Konto ohne Abruf anlegen“ hier das Formular „Konto hinzufügen“. Ein neues Konto
 * wird danach gewählt (onCreated)
 */
export function KontoVerbindenKopf({
  data,
  fintsZustand,
  onBankWeg,
  onCreated,
  onMessage,
  davor,
  text,
  dialog,
  setDialog,
}: {
  data: KopfDaten;
  fintsZustand: Pick<FintsZustand, "offen" | "busy">;
  onBankWeg: (weg: Exclude<BankWeg, "datei">) => void;
  onCreated: (id: string) => void;
  onMessage: (messages: ImportMessage[]) => void;
  /** Weitere Aktionen im Kopf, etwa der gemeinsame Abruf */
  davor?: ReactNode;
  text?: string;
  dialog?: VerbindenDialog;
  setDialog?: (d: VerbindenDialog) => void;
}) {
  /** Formular „Konto hinzufügen“: über den Weg „Datei“ mit Hinweis auf den Import */
  const [showAccount, setShowAccount] = useState<"datei" | "ohne" | null>(null);
  // Der Dialog gehört der Seite, wenn sie ihn auch von anderswo öffnet; sonst diesem Kopf
  const [eigener, setEigener] = useState<VerbindenDialog>(null);
  const offen = setDialog ? (dialog ?? null) : eigener;
  const setOffen = setDialog ?? setEigener;
  return (
    <div className="stack" style={{ gap: 8, alignItems: "flex-end" }}>
      <div className="actions">
        {davor}
        <KontoVerbinden
          data={data}
          fintsZustand={fintsZustand}
          onBankWeg={(weg) => (weg === "datei" ? setShowAccount("datei") : onBankWeg(weg))}
          onOhneAbruf={() => setShowAccount("ohne")}
          primary
          text={text}
          dialog={offen}
          setDialog={setOffen}
        />
      </div>
      {showAccount && (
        <NeuesKontoForm
          datei={showAccount === "datei"}
          onClose={() => setShowAccount(null)}
          onCreated={onCreated}
          onMessage={onMessage}
          sachkonten={data}
          onZahlungsdienstleister={() => {
            setShowAccount(null);
            setOffen("anbieter");
          }}
        />
      )}
    </div>
  );
}
