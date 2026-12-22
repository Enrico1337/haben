import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { IconName } from "../../components/Icon.tsx";
import { ManuelleBankDublette } from "../../components/ManuelleBankDublette.tsx";
import { type ActionMenuItem, MoreActionsMenu } from "../../components/MoreActionsMenu.tsx";
import { VerrechnenFormular } from "../../components/Verrechnung.tsx";
import { RestAktionen } from "./-bank-zuordnung-rest.tsx";
import { ReassignmentField } from "./-bank-wiederzuordnung.tsx";
import type { Zuordnung } from "./-bank-zuordnung-zustand.ts";

/* Seltenere Wege der Zuordnung (-bank-zuordnung.tsx): hinter dem Pfeil am Hauptknopf, ihr Formular darunter */

/** Hauptknopf über die ganze Breite, am Pfeil alle übrigen Wege; ohne Hauptknopf stehen sie hinter „Weitere Möglichkeiten“ */
export function HauptAktion({ punkte, primary = true, children }: { punkte: ActionMenuItem[]; primary?: boolean; children?: ReactNode }) {
  if (punkte.length === 0) return children;
  if (!children)
    return (
      <div className="tx-menue">
        <MoreActionsMenu text="Weitere Möglichkeiten" schwebend items={punkte} />
      </div>
    );
  return (
    <div className="split-btn tx-menue">
      {children}
      <MoreActionsMenu label="Weitere Möglichkeiten" icon="chevron-down" primary={primary} schwebend items={punkte} />
    </div>
  );
}

export type FokusZiel = "feld" | "pfeil";

const FOKUS_ZIELE: Record<FokusZiel, string> = {
  feld: ".tx-panel .tx-handeln :is([role=combobox], input:not([type=hidden]), select, textarea)",
  pfeil: ".tx-panel .tx-handeln .more-actions-menu > button",
};

/**
 * Hält den Fokus im Panel, wenn mit dem Weg auch der Knopf verschwindet, auf dem er stand: ins erste Feld des neuen Wegs oder
 * zurück auf den Pfeil. Ohne ihn stünde er auf der Seite, und das nächste Enter buchte (`useEnterOrdnetZu`).
 */
export function useFokusImPanel() {
  const ziel = useRef<FokusZiel | null>(null);
  useLayoutEffect(() => {
    const art = ziel.current;
    ziel.current = null;
    if (!art || document.activeElement !== document.body) return;
    const suche = (z: FokusZiel) => document.querySelector<HTMLElement>(FOKUS_ZIELE[z]);
    (suche(art) ?? suche("pfeil"))?.focus();
  });
  return useCallback((art: FokusZiel) => {
    ziel.current = art;
  }, []);
}

type Weg = "anders" | "rest" | "verrechnen" | "dublette";

/** Name des Wegs, der zum gewählten Posten Rest, Korrektur oder Gebühren bucht (`RestAktionen`); null, wenn es dafür nichts gibt */
function restWeg(z: Zuordnung): string | null {
  const { target, angebot } = z.rest;
  const { sammelrechnung } = z.detail;
  const sammel =
    target?.type === "document" &&
    z.tx.amount < 0 &&
    z.tx.purpose.startsWith("Gebühr") &&
    (z.wahl.mode === "other" || target.id === sammelrechnung?.documentId);
  const rest = angebot.feeRest || angebot.ueberzahlung || angebot.exchangeDifference || angebot.restKinds.length > 0;
  // Korrektur mit Skonto bucht beim besten Treffer schon der Hauptknopf
  if (angebot.korrektur && !(angebot.korrektur.skonto !== 0 && z.korrekturTreffer)) return "Mit Korrektur zuordnen";
  if (sammel) return "Rest oder Gebühren buchen";
  return rest ? "Rest ausbuchen" : null;
}

/**
 * Menü am Hauptknopf und das Formular des gewählten Wegs. `vorschlag`: Ein Vorschlag mit eigenem Knopf steht allein da, bis
 * jemand anders zuordnet.
 */
export function useWege(z: Zuordnung, vorschlag: boolean, fokusNach: (ziel: FokusZiel) => void) {
  const [weg, setWeg] = useState<Weg | null>(null);
  const { tx, busy, run, aufrufe, wahl, rest } = z;
  const wechsle = (neu: Weg | null, fokus: FokusZiel = "feld") => {
    fokusNach(fokus);
    setWeg(neu);
  };
  const zu = () => wechsle(null, "pfeil");
  const { sucheDublettenOriginaleFn } = aufrufe;
  const suchen = useCallback((suche: string) => sucheDublettenOriginaleFn({ data: { transactionId: tx.id, suche } }), [sucheDublettenOriginaleFn, tx.id]);
  const restName = restWeg(z);
  const nurVorschlag = vorschlag && weg !== "anders" && wahl.mode === "other";
  const modus = (mode: typeof wahl.mode) => () => {
    wechsle(mode === "other" ? "anders" : null);
    wahl.setMode(mode);
  };
  const punkt = (key: string, icon: IconName, label: string, onSelect: () => void, wenn = true): ActionMenuItem[] =>
    wenn ? [{ key, icon, label, disabled: busy, onSelect }] : [];
  const zumVorschlag = () => {
    zu();
    wahl.setMode(wahl.best ? "best" : "other");
  };
  const punkte = [
    ...punkt("vorschlag", "suggestion", "Zurück zum Vorschlag", zumVorschlag, wahl.best ? wahl.mode !== "best" : vorschlag && !nurVorschlag),
    ...punkt("anders", "receipt", "Rechnung oder Beleg wählen", modus("other"), wahl.mode !== "other" || nurVorschlag),
    ...punkt("direkt", "ledger", "Direkt buchen", modus("direct"), wahl.mode !== "direct"),
    ...punkt("aufteilen", "split", "Aufteilen", () => {
      wechsle(null);
      z.setSplitInitial(rest.target);
      z.setSplitKorrekturen([]);
      wahl.setMode("split");
    }),
    ...punkt("rest", "minus", restName ?? "", () => wechsle("rest"), !nurVorschlag && restName !== null),
    ...punkt("verrechnen", "repeat", "Mit Gegenumsatz verrechnen", () => wechsle("verrechnen"), z.detail.neutralization.candidates.length > 0),
    ...punkt("dublette", "duplicate", "Als Dublette markieren", () => wechsle("dublette"), tx.open === tx.amount),
  ];
  const formular =
    weg === "rest" && restName ? (
      <Rest z={z} />
    ) : weg === "verrechnen" ? (
      <VerrechnenFormular
        candidates={z.detail.neutralization.candidates}
        busy={busy}
        onAbbrechen={zu}
        // Bleibt beim Umsatz: Er zeigt danach die Verrechnung; der nächste offene könnte gerade der Gegenumsatz sein
        onSubmit={(input) => void run(() => aufrufe.neutralizeFn({ data: { transactionId: tx.id, ...input } }))}
      />
    ) : weg === "dublette" ? (
      <ManuelleBankDublette
        umsatz={tx}
        busy={busy}
        suchen={suchen}
        onAbbrechen={zu}
        onMarkieren={(input) => void run(() => aufrufe.markiereDubletteFn({ data: { transactionId: tx.id, ...input } }))}
      />
    ) : null;
  // Verrechnen und Dublette haben ihren eigenen Hauptknopf; der andere weicht so lange
  return { punkte, formular, nurVorschlag, allein: weg === "verrechnen" || weg === "dublette" };
}

/** Den Rest der Zahlung ausbuchen */
function Rest({ z }: { z: Zuordnung }) {
  const { tx, busy, run, aufrufe, wahl, rest } = z;
  const { sammelrechnung } = z.detail;
  return (
    <>
      {rest.quellen.rest.amount !== 0 && z.detail.reassignment.length > 0 && (
        <div className="stack" ref={rest.quellen.form}>
          <ReassignmentField detail={z.detail} label="Aufgehobene Zuordnung für den Posten" gesellschaft={z.gesellschaft} {...rest.quellen.payment} />
          <ReassignmentField
            detail={z.detail}
            label={`Aufgehobene Zuordnung für ${rest.angebot.feeRest ? "die Gebühr" : rest.angebot.ueberzahlung ? "die Überzahlung" : "die Kursdifferenz"}`}
            gesellschaft={z.gesellschaft}
            {...rest.quellen.rest}
          />
        </div>
      )}
      <RestAktionen
        target={rest.target}
        tx={tx}
        sammelrechnung={sammelrechnung}
        mitSammel={wahl.mode === "other" || rest.target?.id === sammelrechnung?.documentId}
        angebot={rest.angebot}
        busy={busy}
        onFeeRest={() => void rest.bookRestAs("gebuehren")}
        onUeberzahlung={() => void rest.bookRestAs("ueberzahlung")}
        onSammel={(documentId) => void run(() => aufrufe.feesFn({ data: { transactionId: tx.id, documentId } }))}
        onRest={(kind) => void rest.bookRest(kind)}
        onKorrektur={() => {
          z.setSplitInitial(rest.target);
          z.setSplitKorrekturen(rest.angebot.korrektur?.corrections ?? []);
          wahl.setMode("split");
        }}
        onKorrekturSkonto={z.korrekturTreffer ? undefined : () => void rest.bookKorrekturSkonto()}
      />
    </>
  );
}
