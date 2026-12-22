import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type ReactNode, useEffect, useState } from "react";
import { BESTAETIGEN_HOECHSTENS, ersteMarkierbare, markierenText, umschalten } from "../lib/bestaetigen-grenze.ts";
import { useAction } from "../lib/use-action.ts";
import { confirmProposalsFn } from "../server/functions/bank-bestaetigen.ts";
import { BANK_MARKIEREN_GRUPPE } from "../lib/tastenkuerzel.ts";
import { useTastenkuerzel } from "../lib/use-tastenkuerzel.ts";
import { Status } from "./Status.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

/*
 * Vorschläge der Bankliste bestätigen (#1440, Stufe 2): Umsätze mit einem Vorschlag lassen sich markieren und gemeinsam
 * bestätigen; der Server berechnet den Vorschlag neu und bucht alles oder nichts (server/modules/bank/bestaetigen.ts).
 * Haben bucht dabei nie von selbst: Gebucht wird erst mit dem Klick.
 */

export type MitVorschlag = { id: string; bestaetigung: { text: string } | null };

/** Markierung der Umsätze mit Vorschlag; Umsätze, die nicht mehr in der Liste stehen, fallen heraus */
export function useBestaetigen(umsaetze: readonly MitVorschlag[]) {
  const router = useRouter();
  const confirmFn = useServerFn(confirmProposalsFn);
  const action = useAction();
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const markierbar = umsaetze.filter((u) => u.bestaetigung).map((u) => u.id);
  const markierbarKey = markierbar.join(",");

  // Nach dem Buchen oder bei anderem Filter zeigt die Liste andere Umsätze: nichts Unsichtbares bleibt markiert
  // biome-ignore lint/correctness/useExhaustiveDependencies: markierbarKey steht für die Liste der markierbaren Umsätze
  useEffect(() => {
    setMarked((prev) => {
      const behalten = markierbar.filter((id) => prev.has(id));
      return behalten.length === prev.size ? prev : new Set(behalten);
    });
  }, [markierbarKey]);

  const toggle = (id: string) => {
    const { markiert, voll } = umschalten(marked, id);
    setMarked(markiert);
    if (voll) action.setNotice({ tone: "info", text: `Höchstens ${BESTAETIGEN_HOECHSTENS} Umsätze lassen sich auf einmal bestätigen.` });
  };

  const confirm = (ids: readonly string[]) =>
    action.run(async () => {
      const result = await confirmFn({ data: { transactionIds: [...ids] } });
      setMarked(new Set());
      await router.invalidate();
      action.setNotice({ tone: "ok", text: result.count === 1 ? "Ein Umsatz bestätigt und gebucht." : `${result.count} Umsätze bestätigt und gebucht.` });
    });

  return {
    markierbar,
    marked,
    toggle,
    /** Höchstens so viele, wie der Server auf einmal bucht: sonst scheitert der Klick erst beim Bestätigen */
    setAlle: (an: boolean) => setMarked(new Set(an ? ersteMarkierbare(markierbar) : [])),
    confirm,
    busy: action.busy,
    notice: action.notice,
  };
}

type Bestaetigen = ReturnType<typeof useBestaetigen>;

/**
 * Kopf der Liste: vorn „alle markieren“, dahinter die Spalten. Ist etwas markiert, stehen statt der Spalten die Zahl und
 * „bestätigen“ da, in derselben Höhe, damit die Liste nicht springt.
 */
export function ListenKopf({ b, children }: { b: Bestaetigen; children: ReactNode }) {
  const grenze = Math.min(b.markierbar.length, BESTAETIGEN_HOECHSTENS);
  const n = b.marked.size;
  return (
    <>
      <div className="tx-kopf tx-wrap">
        {grenze > 0 && (
          <span className="tx-check">
            <input
              type="checkbox"
              className="row-check"
              aria-label={markierenText(b.markierbar.length)}
              checked={n === grenze}
              ref={(el) => {
                if (el) el.indeterminate = n > 0 && n < grenze;
              }}
              onChange={(e) => b.setAlle(e.target.checked)}
              disabled={b.busy}
            />
          </span>
        )}
        {n === 0 ? (
          children
        ) : (
          <div className="tx-confirm-bar">
            <span className="small">{n === 1 ? "1 Vorschlag markiert" : `${n} Vorschläge markiert`}</span>
            <button type="button" className="btn btn-primary btn-sm" disabled={b.busy} onClick={() => void b.confirm([...b.marked])}>
              {`${n} bestätigen`}
            </button>
          </div>
        )}
      </div>
      <NoticeBanner notice={b.notice} />
    </>
  );
}

/** Status einer Zeile mit Vorschlag: nennt gleich, was vorgeschlagen ist („Rechnung 2026-003“) */
export function VorschlagText({ text }: { text: string }) {
  return (
    <Status tone="info" emphasis="notice">
      <span className="visually-hidden">Vorschlag: </span>
      {text}
    </Status>
  );
}

/** Markierfeld einer Zeile; Umsätze ohne Vorschlag lassen sich nicht markieren */
export function ZeilenMarkierung({ id, b, label }: { id: string; b: Bestaetigen; label: string }) {
  if (!b.markierbar.includes(id)) return null;
  return (
    <span className="tx-check">
      <input
        type="checkbox"
        className="row-check"
        aria-label={`${label} markieren`}
        checked={b.marked.has(id)}
        onChange={() => b.toggle(id)}
        disabled={b.busy}
      />
    </span>
  );
}

/** Leertaste markiert den Umsatz mit Fokus zum gemeinsamen Bestätigen */
export function useLeertasteMarkiert(b: Bestaetigen) {
  const { markierbar, toggle } = b;
  useTastenkuerzel(
    BANK_MARKIEREN_GRUPPE,
    {
      markieren: (event) => {
        const target = event.target as HTMLElement;
        const id = target.id?.startsWith("tx-") ? target.id.slice(3) : "";
        if (!markierbar.includes(id)) return false;
        toggle(id);
      },
    },
    { aktiv: markierbar.length > 0 },
  );
}
