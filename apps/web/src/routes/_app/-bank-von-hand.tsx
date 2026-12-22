import { useGbrPartnerFeld } from "../../components/GbrPartnerSelect.tsx";
import { amountError, formatDecimal, formatEuro, parseEuro } from "@haben/core";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, type ReactNode, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { Field } from "../../components/Field.tsx";
import { FormDialog } from "../../components/FormDialog.tsx";
import type { ActionMenuItem } from "../../components/MoreActionsMenu.tsx";
import { Select } from "../../components/Select.tsx";
import { errorMessage, formatDate } from "../../lib/format.ts";
import { fundstelleSetzenFn, umsatzEintragenFn, umsatzStornierenFn } from "../../server/functions/bank-von-hand.ts";
import { useHeute } from "../../lib/heute.ts";
import type { Data, Detail } from "./-bank-daten.ts";
import type { VonHandAktion } from "./-bank-kartenleiste.tsx";
import { DatumFeld } from "../../components/DatumFeld.tsx";
import { nachPruefung } from "../../lib/felder-pruefen.ts";
import { type VonHandTexte, vonHandTexte, vorgewaehltesKonto } from "../../lib/von-hand.ts";

/*
 * Umsätze von Hand (#1867): der Dialog „Umsatz eintragen“ für ein Konto ohne Abruf und ohne externe Quelle, beim Bankkonto
 * wie beim Zahlungsdienstleister (#2914), auch als „Zahlung von Hand eintragen“ von Rechnung oder Beleg aus, und am
 * gewählten Umsatz die Herkunft, die Fundstelle (Kontoauszug oder Kontoübersicht des Anbieters) und das Storno.
 */

/**
 * „Umsatz eintragen“ an Konten ohne Abruf und ohne externe Quelle (#1867): Aktion für Kontokarte und Menü, dazu der Dialog.
 * Mit Vorlage (von Rechnung oder Beleg aus, „Zahlung von Hand eintragen“, `?rechnung=` bzw. `?beleg=`) ist der Dialog gleich
 * offen und vorbelegt; Schließen nimmt die Vorlage wieder aus der Adresse.
 */
export function useVonHand(data: Pick<Data, "accounts" | "gbrPartners" | "vonHandKonten" | "vonHandVorlage" | "accountId">) {
  const navigate = useNavigate({ from: "/bank" });
  const [eintragenFuer, setEintragenFuer] = useState<string | null>(null);
  const konto = data.accounts.find((a) => a.id === eintragenFuer);
  const vonHand: VonHandAktion = { konten: new Set(data.vonHandKonten), eintragen: setEintragenFuer };
  const zahlungKonten = data.accounts.filter((a) => data.vonHandKonten.includes(a.id));
  const vorlage = data.vonHandVorlage;
  const eintragenDialog =
    vorlage && zahlungKonten.length > 0 ? (
      <UmsatzEintragenDialog
        partners={data.gbrPartners}
        konten={zahlungKonten}
        kontoId={vorgewaehltesKonto(zahlungKonten, data.accountId)!}
        vorlage={vorlage}
        onClose={() => void navigate({ search: (prev) => ({ ...prev, rechnung: undefined, beleg: undefined }), replace: true })}
      />
    ) : konto ? (
      <UmsatzEintragenDialog konten={[konto]} kontoId={konto.id} vorlage={null} onClose={() => setEintragenFuer(null)} />
    ) : null;
  return { vonHand, eintragenDialog };
}

type Vorlage = NonNullable<Data["vonHandVorlage"]>;

/**
 * Dialog „Umsatz eintragen“; nach dem Eintragen ist der neue Umsatz gewählt. Mit Vorlage: Richtung, Betrag, Gegenpartei,
 * IBAN und Verwendungszweck aus dem offenen Posten, Auswahl des Kontos, wenn mehrere in Frage kommen, und der Umsatz wird
 * beim Eintragen dem Posten zugeordnet.
 */
function UmsatzEintragenDialog({
  partners,
  konten,
  kontoId,
  vorlage,
  onClose,
}: {
  partners?: Data["gbrPartners"];
  konten: readonly Pick<Data["accounts"][number], "id" | "name" | "purpose">[];
  kontoId: string;
  vorlage: Vorlage | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const navigate = useNavigate({ from: "/bank" });
  const eintragen = useServerFn(umsatzEintragenFn);
  // Je geöffnetem Dialog eine Kennung: Ein zweiter Klick auf „Eintragen“ legt nichts doppelt an
  const [id] = useState(() => crypto.randomUUID());
  const [kontoWahl, setKontoWahl] = useState(kontoId);
  const konto = konten.find((a) => a.id === kontoWahl) ?? konten[0]!;
  const partner = useGbrPartnerFeld(vorlage && konto.purpose === "privat" ? partners : null, { feldregeln: true });
  const texte = vonHandTexte(konto.purpose);
  const [richtung, setRichtung] = useState<Richtung>(vorlage && vorlage.amount > 0 ? "eingang" : "ausgang");
  const [fehler, setFehler] = useState<{ betrag?: string; server?: string }>({});
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!partner.check()) return;
    const form = new FormData(event.currentTarget);
    const betrag = parseEuro(String(form.get("betrag")));
    if (betrag === null || betrag <= 0) return setFehler({ betrag: amountError("den Betrag ohne Vorzeichen", 119_00) });
    setBusy(true);
    setFehler({});
    try {
      const { transactionId } = await eintragen({
        data: {
          id,
          bankAccountId: konto.id,
          bookingDate: String(form.get("datum")),
          amount: richtung === "eingang" ? betrag : -betrag,
          counterpartyName: String(form.get("gegenpartei")),
          purpose: String(form.get("zweck")),
          counterpartyIban: String(form.get("iban")),
          reference: String(form.get("fundstelle")),
          ...(vorlage ? { ziel: vorlage.ziel } : {}),
          partnerNumber: partner.partnerNumber,
        },
      });
      onClose();
      // Zugeordnet steht der Umsatz nicht mehr unter „offen“
      await navigate({
        search: (prev) => ({ ...prev, konto: konto.id, filter: vorlage ? "alle" : "offen", umsatz: transactionId, rechnung: undefined, beleg: undefined }),
      });
      await router.invalidate();
    } catch (error) {
      setFehler({ server: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormDialog open title={vorlage ? `Zahlung von Hand eintragen: ${vorlage.titel}` : `Umsatz eintragen: ${konto.name}`} onClose={onClose}>
      <form ref={partner.form} noValidate onSubmit={(e) => void onSubmit(e)} aria-label={vorlage ? "Zahlung von Hand eintragen" : "Umsatz eintragen"}>
        <p className="small muted" style={{ margin: 0 }}>
          {vorlage &&
            `Haben trägt die Zahlung als Umsatz auf dem Konto ein und ordnet sie ${vorlage.ziel.kind === "invoice" ? "der Rechnung" : "dem Beleg"} zu. `}
          {texte.beleg} Einen eingetragenen Umsatz änderst du nicht; einen Fehler hebst du mit Stornieren auf.
        </p>
        <KontoUndRichtung vorlage={vorlage} konten={konten} konto={konto} setKonto={setKontoWahl} richtung={richtung} setRichtung={setRichtung} />
        {partner.feld}
        <UmsatzFelder vorlage={vorlage} betragFehler={fehler.betrag} texte={texte} />
        {fehler.server && (
          <p className="error" role="alert" style={{ margin: 0 }}>
            {fehler.server}
          </p>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Trage ein …" : vorlage ? "Eintragen und zuordnen" : "Eintragen"}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}

type Richtung = "eingang" | "ausgang";

/** Mit Vorlage: das Konto (zur Wahl, wenn mehrere in Frage kommen) und die Richtung aus dem Posten; ohne: die Richtung zur Wahl */
function KontoUndRichtung({
  vorlage,
  konten,
  konto,
  setKonto,
  richtung,
  setRichtung,
}: {
  vorlage: Vorlage | null;
  konten: readonly { id: string; name: string }[];
  konto: { id: string; name: string };
  setKonto: (id: string) => void;
  richtung: Richtung;
  setRichtung: (richtung: Richtung) => void;
}) {
  return (
    <>
      {vorlage && konten.length > 1 && (
        <Field label="Konto">
          {(control) => <Select {...control} value={konto.id} options={konten.map((a) => ({ value: a.id, label: a.name }))} onChange={setKonto} />}
        </Field>
      )}
      {vorlage ? (
        <p style={{ margin: 0 }}>
          {konten.length > 1 ? "" : `Konto: ${konto.name} · `}
          {richtung === "eingang" ? "Eingang (Geld kommt an)" : "Ausgang (Geld geht ab)"}
        </p>
      ) : (
        <fieldset className="choice-group">
          <legend>Richtung</legend>
          <label className="checkbox">
            <input type="radio" name="richtung" checked={richtung === "ausgang"} onChange={() => setRichtung("ausgang")} />
            <span>Ausgang (Geld geht ab)</span>
          </label>
          <label className="checkbox">
            <input type="radio" name="richtung" checked={richtung === "eingang"} onChange={() => setRichtung("eingang")} />
            <span>Eingang (Geld kommt an)</span>
          </label>
        </fieldset>
      )}
    </>
  );
}

/** Buchungstag, Betrag, Gegenpartei, Verwendungszweck, IBAN und Fundstelle; mit Vorlage aus dem offenen Posten vorbelegt */
function UmsatzFelder({ vorlage, betragFehler, texte }: { vorlage: Vorlage | null; betragFehler: string | undefined; texte: VonHandTexte }) {
  const heute = useHeute();
  return (
    <>
      <Field label="Buchungstag">{(control) => <DatumFeld {...control} name="datum" required max={heute} defaultValue={vorlage ? heute : undefined} />}</Field>
      <Field
        label="Betrag in €"
        error={betragFehler}
        hint={vorlage ? `Offen: ${formatEuro(Math.abs(vorlage.amount))}; ein Teilbetrag lässt den Rest offen.` : undefined}
      >
        {(control) => (
          <input
            {...control}
            name="betrag"
            required
            inputMode="decimal"
            className="num"
            autoComplete="off"
            defaultValue={vorlage ? formatDecimal(Math.abs(vorlage.amount)) : undefined}
          />
        )}
      </Field>
      <Field label="Gegenpartei">
        {(control) => <input {...control} name="gegenpartei" required maxLength={200} defaultValue={vorlage?.counterpartyName} />}
      </Field>
      <Field label="Verwendungszweck">{(control) => <input {...control} name="zweck" maxLength={500} defaultValue={vorlage?.purpose} />}</Field>
      <Field label="IBAN der Gegenpartei" hint="Optional">
        {(control) => <input {...control} name="iban" className="mono" spellCheck={false} autoCapitalize="off" defaultValue={vorlage?.counterpartyIban} />}
      </Field>
      <Field label={texte.fundstelle} hint={texte.fundstelleHinweis}>
        {(control) => <input {...control} name="fundstelle" maxLength={200} />}
      </Field>
    </>
  );
}

/** Original oder Gegenzeile eines Stornos: Deren Verrechnung lässt sich nicht aufheben */
export const istStorno = (detail: Detail) => Boolean(detail.vonHand && (detail.vonHand.storniert || detail.vonHand.stornoVon));

const betragText = (cents: number) => `${cents < 0 ? "−" : "+"}${formatEuro(Math.abs(cents))}`;

/** Neue Fundstelle; Speichern hängt eine Zeile an, die frühere bleibt im Verlauf */
function FundstelleFormular({
  fundstelle,
  label,
  busy,
  onSave,
  onCancel,
}: {
  fundstelle: string;
  label: string;
  busy: boolean;
  onSave: (reference: string) => void;
  onCancel: () => void;
}) {
  return (
    <form
      noValidate
      aria-label="Fundstelle ändern"
      className="stack"
      onSubmit={nachPruefung((e) => {
        e.preventDefault();
        onSave(String(new FormData(e.currentTarget).get("fundstelle")));
      })}
    >
      <Field label={label}>{(control) => <input {...control} name="fundstelle" defaultValue={fundstelle} maxLength={200} autoFocus />}</Field>
      <div className="actions">
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>
          Abbrechen
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Fundstelle speichern
        </button>
      </div>
    </form>
  );
}

/**
 * Herkunft „von Hand“ am gewählten Umsatz: Fundstelle mit Ändern (eine neue Zeile, die frühere bleibt im Verlauf) und, solange nicht
 * storniert, Stornieren
 */
export function useVonHandAktionen(detail: Detail, fokusNach: (ziel: "pfeil") => void): { punkte: ActionMenuItem[]; bereich: ReactNode; offen: boolean } {
  const router = useRouter();
  const stornieren = useServerFn(umsatzStornierenFn);
  const fundstelleSetzen = useServerFn(fundstelleSetzenFn);
  const [fragen, setFragen] = useState(false);
  const [aendern, setAendern] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const angaben = detail.vonHand;
  if (!angaben) return { punkte: [], bereich: null, offen: false };
  const tx = detail.transaction;

  async function ausfuehren(aktion: () => Promise<unknown>) {
    setBusy(true);
    setFehler(null);
    try {
      await aktion();
      fokusNach("pfeil");
      setAendern(false);
      await router.invalidate();
    } catch (error) {
      setFehler(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const punkte: ActionMenuItem[] = angaben.stornoVon
    ? []
    : [
        {
          key: "fundstelle",
          label: angaben.reference ? "Fundstelle ändern" : "Fundstelle eintragen",
          icon: "pencil",
          disabled: busy,
          onSelect: () => setAendern(true),
        },
        ...(angaben.storniert
          ? []
          : [
              {
                key: "storno",
                label: "Umsatz stornieren",
                icon: "close" as const,
                trenner: true,
                danger: true,
                disabled: busy,
                onSelect: () => setFragen(true),
              },
            ]),
      ];
  const bereich = (
    <>
      {aendern && (
        <FundstelleFormular
          fundstelle={angaben.reference}
          label={vonHandTexte(angaben.kontoZweck).fundstelle}
          busy={busy}
          onSave={(reference) => void ausfuehren(() => fundstelleSetzen({ data: { transactionId: tx.id, reference } }))}
          onCancel={() => {
            fokusNach("pfeil");
            setAendern(false);
          }}
        />
      )}
      {fehler && (
        <p className="error" role="alert" style={{ margin: 0 }}>
          {fehler}
        </p>
      )}
      <ConfirmDialog
        open={fragen}
        title="Umsatz stornieren?"
        confirmLabel="Stornieren"
        danger
        facts={[
          { label: "Buchungstag", value: formatDate(tx.bookingDate) },
          { label: "Gegenpartei", value: tx.counterpartyName || "–" },
          { label: "Betrag", value: betragText(tx.amount) },
        ]}
        onConfirm={() => void ausfuehren(() => stornieren({ data: { transactionId: tx.id } }))}
        onClose={() => setFragen(false)}
      >
        <p>
          Haben legt eine Gegenzeile am selben Tag an und verrechnet beide; gebucht wird nichts. Der Umsatz bleibt sichtbar, das Storno lässt sich nicht
          zurücknehmen. Danach trägst du den Umsatz richtig neu ein.
        </p>
      </ConfirmDialog>
    </>
  );
  return { punkte, bereich, offen: aendern };
}
