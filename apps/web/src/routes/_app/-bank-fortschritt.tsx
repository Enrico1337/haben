import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import {
  bankStand,
  type Data,
  filterGesetzt,
  fortschrittArt,
  gezeigteKonten,
  leereListeText,
  naechsteSchritte,
  naechstenOffenenZiel,
  nextOpenAfter,
} from "./-bank-daten.ts";

const bankRoute = getRouteApi("/_app/bank");

/** Sind alle Umsätze zugeordnet, der nächste Schritt (#1253); wie viele offen sind, sagt der Filter */
export function Fortschritt({ data }: { data: Data }) {
  const { offen, hatUmsaetze } = bankStand(gezeigteKonten(data));
  const art = fortschrittArt(offen, hatUmsaetze);
  if (art !== "fertig") return null;
  const schritte = naechsteSchritte(data.kleinunternehmer);
  return (
    <p className="tx-fortschritt small" role="status">
      <span>
        Alles zugeordnet. Als Nächstes{" "}
        <Link to="/belege" search={{ status: "pruefen" }}>
          Belege prüfen
        </Link>
        {schritte.includes("voranmeldung") && (
          <>
            {" "}
            oder <Link to="/umsatzsteuer">Voranmeldung prüfen</Link>
          </>
        )}
        .
      </span>
    </p>
  );
}

/** Sprung zum nächsten offenen Umsatz oder null; `sichtbar` die Umsätze der Zeilen (ohne Gebühr einer Zahlung) */
export function useNaechsterOffener(sichtbar: Data["transactions"], selectedId: string | undefined, gewaehlt: (id: string) => void): (() => void) | null {
  const search = bankRoute.useSearch();
  const navigate = useNavigate({ from: "/bank" });
  const naechster = nextOpenAfter(sichtbar, selectedId);
  const ziel = naechstenOffenenZiel(naechster, search.filter, search.suche, search);
  if (!ziel) return null;
  return () => {
    if (naechster) gewaehlt(naechster);
    void navigate({ search: { ...search, ...ziel }, replace: true, resetScroll: false });
    document.getElementById(`tx-${naechster}`)?.focus({ preventScroll: window.matchMedia("(max-width: 1100px)").matches });
  };
}

/** Text der leeren Liste; passt nach Filter oder Suche nichts, mit „Filter zurücksetzen“ (DESIGN.md › Filter über Listen) */
export function LeereListe({ data }: { data: Data }) {
  const search = bankRoute.useSearch();
  const filter = search.filter ?? "offen";
  const { offen, hatUmsaetze } = bankStand(gezeigteKonten(data));
  const text = leereListeText(filter, data.transactions.length, offen, hatUmsaetze);
  return (
    text && (
      <p className="muted" style={{ margin: 0, padding: "16px var(--card-pad)" }}>
        {text}
        {hatUmsaetze && filterGesetzt(search.filter, search.suche, search) && (
          <>
            {" "}
            <Link
              to="/bank"
              search={{
                ...search,
                filter: undefined,
                suche: undefined,
                von: undefined,
                bis: undefined,
                bewegung: undefined,
                dublette: undefined,
                umsatz: undefined,
              }}
            >
              Filter zurücksetzen
            </Link>
          </>
        )}
      </p>
    )
  );
}
