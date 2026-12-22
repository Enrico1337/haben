import { formatDecimal } from "@haben/core";
import { useEffect, useState } from "react";
import { formatDate } from "../lib/format.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import type { sucheDublettenOriginale } from "../server/functions/bank-dubletten.ts";
import { Combobox } from "./Combobox.tsx";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { Field } from "./Field.tsx";

type Originale = Awaited<ReturnType<typeof sucheDublettenOriginale>>;
type Umsatz = Pick<Originale[number], "bookingDate" | "amount" | "currency" | "counterpartyName" | "purpose">;

function bezeichnung({ bookingDate, amount, currency, counterpartyName }: Umsatz) {
  return `${formatDate(bookingDate)} · ${amount < 0 ? "−" : "+"}${formatDecimal(Math.abs(amount))} ${currency === "EUR" ? "€" : currency}${counterpartyName ? ` · ${counterpartyName}` : ""}`;
}

export function ManuelleBankDublette({
  umsatz,
  busy,
  suchen,
  onAbbrechen,
  onMarkieren,
}: {
  umsatz: Umsatz;
  busy: boolean;
  suchen: (suche: string) => Promise<Originale>;
  onAbbrechen: () => void;
  onMarkieren: (input: { originalId: string; requestId: string }) => void;
}) {
  const [suche, setSuche] = useState("");
  const [stand, setStand] = useState<{ suche: string; treffer: Originale; fehlgeschlagen: boolean } | null>(null);
  const [original, setOriginal] = useState<{ umsatz: Originale[number]; requestId: string } | null>(null);
  const [bestaetigen, setBestaetigen] = useState(false);
  const { form, check, error } = useSubmitCheck({ original: original ? null : "Wähle den Originalumsatz aus der Liste." });

  useEffect(() => {
    if (original) return;
    let gilt = true;
    const timer = setTimeout(() => {
      void suchen(suche).then(
        (treffer) => gilt && setStand({ suche, treffer, fehlgeschlagen: false }),
        () => gilt && setStand({ suche, treffer: [], fehlgeschlagen: true }),
      );
    }, 200);
    return () => {
      gilt = false;
      clearTimeout(timer);
    };
  }, [original, suche, suchen]);

  const aktuell = stand?.suche === suche ? stand : null;
  const treffer = aktuell?.treffer ?? [];
  return (
    <div ref={form} className="stack" style={{ gap: 12 }}>
      <Field label="Originalumsatz" error={aktuell?.fehlgeschlagen ? "Die Suche ist fehlgeschlagen. Gib den Suchbegriff erneut ein." : error("original")}>
        {(control) => (
          <Combobox
            {...control}
            disabled={busy}
            value={original ? bezeichnung(original.umsatz) : suche}
            onInput={(text) => {
              setOriginal(null);
              setSuche(text.slice(0, 120));
            }}
            search={() => ({ hits: treffer, total: treffer.length })}
            describe={(item) => ({ key: item.id, label: bezeichnung(item), meta: item.purpose, selected: original?.umsatz.id === item.id })}
            onPick={(item) => setOriginal({ umsatz: item, requestId: crypto.randomUUID() })}
            noHits={aktuell ? "Keine passenden offenen Umsätze" : "Suche läuft …"}
            placeholder="Datum, Betrag oder Verwendungszweck"
          />
        )}
      </Field>
      <div className="actions">
        <button type="button" className="btn" disabled={busy} onClick={onAbbrechen}>
          Abbrechen
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => {
            if (check()) setBestaetigen(true);
          }}
        >
          Auswahl prüfen
        </button>
      </div>
      {original && (
        <ConfirmDialog
          open={bestaetigen}
          title="Umsatz als Dublette markieren?"
          confirmLabel="Als Dublette markieren"
          onClose={() => setBestaetigen(false)}
          onConfirm={() => onMarkieren({ originalId: original.umsatz.id, requestId: original.requestId })}
          facts={[
            { label: "Dublette", value: `${bezeichnung(umsatz)} · ${umsatz.purpose}` },
            { label: "Original", value: `${bezeichnung(original.umsatz)} · ${original.umsatz.purpose}` },
          ]}
        >
          <p>
            Der markierte Umsatz bleibt gespeichert. Er zählt anschließend nicht mehr zu den offenen Beträgen oder zum Guthaben eines Zahlungsdienstleisters.
            Das Original bleibt offen.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
