import { getRouteApi } from "@tanstack/react-router";
import { direktMitKostenstelle, formatDecimal, wirtschaftsjahrZu } from "@haben/core";
import { BankDuplicateNotice } from "../../components/BankDuplicateNotice.tsx";
import { GebuehrWahl, zuordnenText } from "../../components/BankGebuehr.tsx";
import { BuchungsVorschlag } from "../../components/BuchungsVorschlag.tsx";
import { DarlehenFelder } from "../../components/DarlehenFelder.tsx";
import { UeberzahlungFelder } from "../../components/UeberzahlungFelder.tsx";
import { DauerbelegVorschlaege } from "../../components/DauerbelegVorschlaege.tsx";
import { Field } from "../../components/Field.tsx";
import { GbrPartnerSelect } from "../../components/GbrPartnerSelect.tsx";
import { KlaerungHinweis } from "../../components/ImportKonflikt.tsx";
import { DirektKategorieFelder, kategorieAngabe } from "../../components/KategorieFelder.tsx";
import { LastschriftVorschlag } from "../../components/LastschriftVorschlag.tsx";
import type { ActionMenuItem } from "../../components/MoreActionsMenu.tsx";
import { NoticeBanner } from "../../components/NoticeBanner.tsx";
import { PrivatKennzeichnen, PrivatUmsatz } from "../../components/BankPrivat.tsx";
import { SteuerFelder } from "../../components/SteuerFelder.tsx";
import { StorePayoutBox } from "../../components/StorePayoutBox.tsx";
import { VerrechnungAnzeige } from "../../components/Verrechnung.tsx";
import { ZuordnungAufheben } from "../../components/ZuordnungAufheben.tsx";
import { type Detail, korrekturText, zuAufhebendeZuordnung } from "./-bank-daten.ts";
import { Aufteilen } from "./-bank-aufteilen.tsx";
import { BuchungsartWahl, KandidatWahl } from "./-bank-zuordnung-wahl.tsx";
import { istStorno, useVonHandAktionen } from "./-bank-von-hand.tsx";
import { buchungstag, ReassignmentField } from "./-bank-wiederzuordnung.tsx";
import { FreieGegenbuchungKarte } from "./-bank-zuordnung-gegenbuchung.tsx";
import { BesterTreffer, DirektVorschlagKarte, UmsatzKopf, ZuordnungenListe } from "./-bank-zuordnung-teile.tsx";
import { type Gebuehr, type Optionen, useEnterOrdnetZu, useZuordnung, type Zuordnung } from "./-bank-zuordnung-zustand.ts";
import { aktiveKontovorgabe, BankKostenstellenWahl } from "./-bank-kostenstellen.tsx";
import { DocumentThumbnail, linkedDocument } from "./-bank-zuordnung-miniatur.tsx";
import { HauptAktion, useFokusImPanel, useWege } from "./-bank-zuordnung-wege.tsx";

const bankRoute = getRouteApi("/_app/bank");

export function AllocationPanel({
  detail,
  nextOpenId,
  gebuehr,
  naechster,
  ...optionen
}: Omit<Optionen, "kostenstellen" | "kostenVorgabe"> & { detail: Detail; nextOpenId: string | undefined; gebuehr: Gebuehr; naechster: (() => void) | null }) {
  const { accounts, kostenstellen, allAccounts } = bankRoute.useLoaderData();
  const konto = accounts.find((a) => a.id === detail.transaction.bankAccountId);
  const z = useZuordnung(detail, { ...optionen, kostenstellen, kostenVorgabe: aktiveKontovorgabe(kostenstellen, konto) }, nextOpenId, gebuehr);
  const { tx, busy, notice, run, aufrufe } = z;
  // Ist ein Konto gewählt, nennt es schon die Kachel
  const kontoName = allAccounts ? konto?.name : undefined;
  const duplicateNotice = (
    <BankDuplicateNotice tx={tx} reviews={detail.duplicateReviews} busy={busy} onDecision={(data) => void run(() => aufrufe.decideDuplicateFn({ data }))} />
  );
  const fokusNach = useFokusImPanel();
  const vonHand = useVonHandAktionen(detail, fokusNach);
  // Ein Vorschlag mit eigenem Knopf steht allein da; die übrigen Wege stehen an dessen Pfeil
  const vorschlag = Boolean(detail.lastschrift || detail.dauerbelege.some((d) => !d.selfAssessed));
  const wege = useWege(z, vorschlag, fokusNach);
  // Auf einem privaten Konto ohne Buchungsart bleibt nur die Kennzeichnung: „Zuordnen", „Direkt buchen" und „Aufteilen"
  // wären beim selben Umsatz eine zweite Aussage zum selben Vorgang — sie gelten erst, wenn die Kennzeichnung aufgehoben
  // ist (#1088)
  if (detail.privat)
    return (
      <aside ref={z.panel} className="card" aria-label="Umsatz">
        <UmsatzKopf tx={tx} konto={kontoName} />
        <div className="tx-handeln">
          <PrivatUmsatz busy={busy} notice={notice} onAufheben={() => void run(() => aufrufe.unmarkPrivatFn({ data: { transactionId: tx.id } }))} />
          {duplicateNotice}
        </div>
        {naechster && <NaechsterKnopf onClick={naechster} />}
      </aside>
    );

  const { mode } = z.wahl;
  // Ein Formular mit eigenem Hauptknopf steht allein da
  const zuordnen = tx.open !== 0 && !wege.allein && !vonHand.offen;
  const beleg = linkedDocument(z, wege.nurVorschlag);
  const punkte = [
    ...wege.punkte,
    ...(naechster ? [{ key: "naechster", icon: "chevron-right" as const, label: "Nächsten offenen", trenner: true, onSelect: naechster }] : []),
    ...vonHand.punkte,
  ];
  return (
    <aside ref={z.panel} className="card" aria-label="Zuordnung">
      <UmsatzKopf tx={tx} konto={kontoName} vonHand={detail.vonHand} />
      <div className="tx-handeln">
        {duplicateNotice}
        <Stand z={z} />
        {zuordnen && mode === "split" && (
          <>
            <Aufteilen z={z} />
            <HauptAktion punkte={punkte.filter((p) => !wege.punkte.includes(p))} />
          </>
        )}
        {zuordnen && mode !== "split" && (
          <>
            {wege.nurVorschlag && <Gesellschafter z={z} />}
            <Vorschlaege z={z} punkte={wege.nurVorschlag ? punkte : []} mitKnopf={wege.nurVorschlag || mode === "best" || !vorschlag} />
            {!wege.nurVorschlag && (
              <>
                <Auswahl z={z} />
                <Knoepfe z={z} punkte={punkte} />
              </>
            )}
          </>
        )}
        {!vonHand.offen && mode !== "split" && tx.open !== 0 && wege.formular}
        {tx.open === 0 && !vonHand.offen && (naechster || vonHand.punkte.length > 0) && (
          <HauptAktion punkte={vonHand.punkte} primary={false}>
            {naechster && <NaechsterKnopf onClick={naechster} />}
          </HauptAktion>
        )}
        {vonHand.bereich}
      </div>
      {(beleg || (tx.open !== 0 && mode === "other")) && <DocumentThumbnail key={beleg?.ziel.id} preview={beleg} />}
    </aside>
  );
}

function NaechsterKnopf({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="btn" onClick={onClick}>
      Nächsten offenen
    </button>
  );
}

/** Was zum Umsatz schon gilt: Zuordnungen, Auszahlung des Shops, Privat, Verrechnung, Klärung und Meldungen */
function Stand({ z }: { z: Zuordnung }) {
  const { detail, tx, busy, run, aufrufe, gesellschaft } = z;
  const { allocations } = detail;
  return (
    <>
      <ZuordnungenListe
        allocations={allocations}
        gesellschaft={gesellschaft}
        busy={busy}
        onBeleg={(id, file) => {
          const data = new FormData();
          data.set("id", id);
          data.set("file", file);
          void run(() => aufrufe.uploadFileFn({ data }));
        }}
        onAufheben={(a) => z.setReversing(zuAufhebendeZuordnung(a, allocations, gesellschaft, tx.bookingDate, z.gemeldeteMonate))}
      />
      {detail.storePayout && tx.open === tx.amount && (
        <StorePayoutBox
          key={tx.id}
          view={detail.storePayout}
          partners={detail.storePayout.privat ? z.gbrPartners : null}
          amount={tx.amount}
          transactionId={tx.id}
          busy={busy}
          run={(work) => void run(work)}
        />
      )}
      {detail.privatKonto && tx.open !== 0 && (
        <PrivatKennzeichnen busy={busy} onKennzeichnen={() => void run(() => aufrufe.markPrivatFn({ data: { transactionId: tx.id } }))} />
      )}
      <VerrechnungAnzeige
        daten={detail.neutralization}
        busy={busy}
        onReverse={istStorno(detail) ? undefined : (id) => void run(() => aufrufe.reverseNeutralizationFn({ data: id }))}
      />
      <KlaerungHinweis klaerung={detail.klaerung} />
      <NoticeBanner notice={z.notice} />
      <ZuordnungAufheben
        ziel={z.reversing}
        onConfirm={(id, date) => void run(() => aufrufe.reverseFn({ data: { id, date } }))}
        onClose={() => z.setReversing(null)}
      />
    </>
  );
}

/**
 * Lastschrift, Dauerbelege und der beste Treffer oder der Vorschlag ohne Rechnung. `mitKnopf`: Vorschläge mit eigenem Knopf
 * (Lastschrift, Dauerbeleg) weichen, sobald jemand anders zuordnet; alles andere bleibt stehen.
 */
function Vorschlaege({ z, punkte, mitKnopf }: { z: Zuordnung; punkte: ActionMenuItem[]; mitKnopf: boolean }) {
  const { tx, busy, aufrufe, runAndAdvance, wahl } = z;
  const { direct } = z.detail;
  const lastschrift = mitKnopf ? z.detail.lastschrift : null;
  const dauerbelege = mitKnopf ? z.detail.dauerbelege : [];
  return (
    <>
      <LastschriftVorschlag
        match={lastschrift}
        busy={busy}
        onAllocate={() =>
          runAndAdvance(
            () =>
              (lastschrift?.kind === "sammler" ? aufrufe.batchFn : aufrufe.returnFn)({
                data: { transactionId: tx.id, partnerNumber: z.detail.privatKonto ? wahl.partnerNumber : undefined },
              }),
            true,
          )
        }
      />
      {lastschrift && dauerbelege.every((d) => d.selfAssessed) && <HauptAktion punkte={punkte} />}
      <DauerbelegVorschlaege
        aktion={(knopf) => <HauptAktion punkte={punkte}>{knopf}</HauptAktion>}
        suggestions={dauerbelege}
        gegenpartei={tx.counterpartyName}
        busy={busy}
        onBook={(documentId) =>
          runAndAdvance(
            () => aufrufe.dauerbelegFn({ data: { documentId, transactionId: tx.id, partnerNumber: z.detail.privatKonto ? wahl.partnerNumber : undefined } }),
            dauerbelege.find((d) => d.item.id === documentId)?.amount === tx.open,
          )
        }
      />
      {wahl.mode === "best" && wahl.best && <BesterTreffer best={wahl.best} gegenpartei={tx.counterpartyName} />}
      {wahl.mode === "direct" && direct && (
        <DirektVorschlagKarte
          direct={direct}
          directKinds={z.optionen.directKinds}
          busy={busy}
          partners={direct.counterpart && (z.detail.privatKonto || direct.counterpart.privat) ? z.gbrPartners : null}
          onTransit={(counterpart, partnerNumber) =>
            void z.run(() =>
              aufrufe.transferFn({ data: { transactionId: tx.id, counterpartId: counterpart.id, payoutIds: counterpart.payoutIds, partnerNumber } }),
            )
          }
        />
      )}
      {z.detail.freieGegenbuchungen.length > 0 && <FreieGegenbuchungKarte key={tx.id} z={z} />}
    </>
  );
}

function Gesellschafter({ z }: { z: Zuordnung }) {
  return (
    z.partnerWahl && (
      <GbrPartnerSelect partners={z.partnerWahl} value={z.wahl.partnerNumber} onChange={z.wahl.setPartnerNumber} error={z.error("partnerNumber")} />
    )
  );
}

/** Andere Rechnung oder Buchungsart mit ihren Angaben */
function Auswahl({ z }: { z: Zuordnung }) {
  const { tx, wahl, error, optionen } = z;
  const { mode, directKind } = wahl;
  const kontenrahmen = bankRoute.useLoaderData().kontenrahmen;
  const { wirtschaftsjahrBeginn: beginnMonat } = bankRoute.useRouteContext();
  return (
    <>
      {mode === "other" && (
        <KandidatWahl
          candidates={z.detail.candidates}
          value={wahl.candidate}
          error={error("candidate")}
          onChange={(value, c) => {
            wahl.setCandidate(value);
            if (c) wahl.setAmount(formatDecimal(Math.min(Math.abs(c.open), Math.abs(tx.open))));
          }}
        />
      )}
      {mode === "direct" && (
        <BuchungsartWahl
          directKinds={optionen.directKinds}
          gesellschaft={z.gesellschaft}
          ueberzahlung={optionen.ueberzahlungOptionen.angeboten}
          ausgabe={tx.amount < 0}
          value={directKind}
          onChange={wahl.setDirectKind}
        />
      )}
      <Gesellschafter z={z} />
      {mode === "direct" && directKind === "steuer" && (
        <SteuerFelder options={optionen.steuerOptionen} value={wahl.steuer} onChange={wahl.setSteuer} jahrFehler={error("jahr")} />
      )}
      {mode === "direct" && directKind === "darlehen" && (
        <DarlehenFelder options={optionen.darlehenOptionen} value={wahl.darlehen} onChange={wahl.setDarlehen} />
      )}
      {mode === "direct" && directKind === "ueberzahlung" && (
        <UeberzahlungFelder
          ausgabe={tx.amount < 0}
          ueberzahlungen={optionen.ueberzahlungOptionen.offen}
          value={wahl.overpaymentId}
          onChange={wahl.setOverpaymentId}
        />
      )}
      {mode === "direct" && (directKind === "kategorie" || directKind === "aufladung") && (
        <DirektKategorieFelder
          kind={directKind}
          options={optionen.kategorieOptionen}
          value={wahl.kategorie}
          amount={wahl.signedAmount}
          buchungstag={tx.bookingDate}
          befreiungFehler={error("befreiung")}
          leistungsdatumFehler={error("leistungstag")}
          hilfsumsatzFehler={error("hilfsumsatz")}
          vollzahlungFehler={error("vollzahlung")}
          onChange={wahl.setKategorie}
        />
      )}
      {mode === "direct" && direktMitKostenstelle(directKind) && (
        <BankKostenstellenWahl kostenstellen={optionen.kostenstellen} vorgabe={optionen.kostenVorgabe} wert={wahl.kostenwahl} onChange={wahl.setKostenwahl} />
      )}
      {mode === "direct" && directKind === "kategorie" && (
        <BuchungsVorschlag
          wahl={kategorieAngabe(wahl.kategorie, optionen.kategorieOptionen.ownAccounts ?? [])}
          amount={wahl.signedAmount}
          kontenrahmen={kontenrahmen}
          // Buchungsjahr wie in ledger.post: das Wirtschaftsjahr des Buchungstags (#2880)
          jahr={wirtschaftsjahrZu(buchungstag(z.detail.reassignment, wahl.signedAmount, z.reassignment, tx.bookingDate), { beginnMonat }).jahr}
        />
      )}
    </>
  );
}

/** Betrag und die Knöpfe zum Zuordnen oder Buchen */
function Knoepfe({ z, punkte }: { z: Zuordnung; punkte: ActionMenuItem[] }) {
  const { wahl, busy, skontoRest } = z;
  const { mode } = wahl;
  useEnterOrdnetZu(z.primaryButton);
  return (
    <>
      {/* Ohne gewählte Rechnung gibt es noch nichts aufzuteilen: Der Betrag steht dann nur im Kopf */}
      {(mode !== "other" || wahl.candidate) && (
        <Field label="Betrag" error={z.error("amount")} className="tx-betrag">
          {(control) => (
            <input
              {...control}
              className="amount"
              inputMode="decimal"
              value={wahl.amount}
              onChange={(e) => wahl.setAmount(e.target.value)}
              style={{ textAlign: "right" }}
            />
          )}
        </Field>
      )}
      <ReassignmentField
        detail={z.detail}
        amount={wahl.signedAmount}
        value={z.reassignment}
        error={z.error("reassignment")}
        gesellschaft={z.gesellschaft}
        onChange={z.setReassignment}
      />
      {z.gebuehr && z.gebuehrWahl.moeglich && <GebuehrWahl gebuehr={z.gebuehr} wahl={z.gebuehrWahl} belege={z.detail.splitCandidates} busy={busy} />}
      <HauptAktion punkte={punkte}>
        <button
          ref={z.primaryButton}
          type="button"
          className="btn btn-primary"
          // Ohne Darlehen bzw. offene Überzahlung steht der Grund darüber (DESIGN.md, Gesperrte Knöpfe)
          disabled={
            busy ||
            (mode === "direct" && wahl.directKind === "darlehen" && !wahl.darlehen.loanId) ||
            (mode === "direct" && wahl.directKind === "ueberzahlung" && z.tx.amount < 0 && !wahl.overpaymentId)
          }
          onClick={() => void z.submitAllocation()}
        >
          {zuordnenText({
            direkt: mode === "direct",
            skontoRest,
            gebuehrMitbuchen: z.gebuehrWahl.mitbuchen,
            korrekturen: z.korrekturTreffer && korrekturText(z.korrekturTreffer.corrections),
          })}
        </button>
      </HauptAktion>
    </>
  );
}
