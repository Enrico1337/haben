import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { FilterLeiste, FilterSuche, useTextInAdresse } from "../../components/ListenFilter.tsx";
import { MoreActionsMenu } from "../../components/MoreActionsMenu.tsx";
import { ZeitraumPicker } from "../../components/ZeitraumPicker.tsx";
import { bankStand, type Data, gezeigteKonten, umsatzZaehler } from "./-bank-daten.ts";

const bankRoute = getRouteApi("/_app/bank");

/** Längste Suche, die `getBankOverview` annimmt; länger zeigte die Seite einen Fehler */
export const UMSATZ_SUCHE_MAX = 100;

const STAND = [
  { wert: "offen", label: "Offen", icon: "clock" },
  { wert: "zugeordnet", label: "Zugeordnet", icon: "link" },
  { wert: "vorschlag", label: "Mit Vorschlag", icon: "suggestion" },
  { wert: "alle", label: "Alle", icon: "journal" },
] as const;

const BEWEGUNG = [
  { wert: "zugang", label: "Zugänge", icon: "arrow-down" },
  { wert: "abgang", label: "Abgänge", icon: "arrow-up" },
] as const;

/**
 * Filter über der Umsatzliste (DESIGN.md › Filter über Listen): Suche, Stand und Zeitraum (#2330) in einer Zeile; den Zähler liest der Screenreader. Sie steht in der Karte
 * der Liste unter Weg und Stand des Kontos, weil rechts daneben die Zuordnung steht. Ohne Umsätze fehlt sie.
 */
export function UmsatzFilter({ data, zeilen }: { data: Data; zeilen: number }) {
  const search = bankRoute.useSearch();
  const konten = gezeigteKonten(data);
  const { offen, hatUmsaetze } = bankStand(konten);
  if (!hatUmsaetze) return null;
  // „Alle Konten“ zeigt die Umsätze aller Konten, etwa für „Alle anzeigen“ der Schnellsuche (#617)
  const konto = data.allAccounts ? ("alle" as const) : (data.accountId ?? undefined);
  return (
    <div className="tx-filter-zeile">
      <FilterLeiste label="Umsätze filtern" zaehler={umsatzZaehler(data, zeilen)}>
        {/* key: beim Kontowechsel leer neu aufsetzen, sonst trägt die Suche ins neue Konto */}
        <UmsatzSuche key={konto ?? ""} initial={search.suche ?? ""} />
        <UmsatzStand offen={offen} treffer={data.grenze?.treffer ?? zeilen} />
        <UmsatzZeitraum />
      </FilterLeiste>
    </div>
  );
}

/** Der Server sucht nach der Tipp-Pause. Der Filterwechsel verwirft eine noch ausstehende Suche. */
function UmsatzSuche({ initial }: { initial: string }) {
  const navigate = useNavigate({ from: "/bank" });
  const [wert, setWert] = useTextInAdresse(
    initial,
    (neu) => void navigate({ search: (prev) => ({ ...prev, suche: neu, umsatz: undefined }), replace: true, resetScroll: false }),
  );
  return (
    <div className="tx-suche">
      <Icon name="search" size={16} />
      <FilterSuche
        label="Umsätze durchsuchen"
        placeholder="Suchen: Name, Zweck oder Betrag"
        value={wert}
        onChange={(neu) => setWert(neu.slice(0, UMSATZ_SUCHE_MAX))}
      />
    </div>
  );
}

/** Zeitraum nach Buchungsdatum (#2330); der gewählte Umsatz gehört dann vielleicht nicht mehr zur Liste */
function UmsatzZeitraum() {
  const { von, bis } = bankRoute.useSearch();
  const navigate = useNavigate({ from: "/bank" });
  return (
    <ZeitraumPicker
      compact
      zeitraum={{ von, bis }}
      onChange={(z) => void navigate({ search: (prev) => ({ ...prev, von: z.von, bis: z.bis, umsatz: undefined }), resetScroll: false })}
    />
  );
}

/**
 * Ein Menü für Stand („Offen“, „Zugeordnet“ …), Richtung und Duplikatsverdacht (#2589); der Knopf nennt, was gilt, und die
 * Zahl der Treffer, auch der nicht gezeigten. Der gewählte Umsatz gehört danach vielleicht nicht mehr zur Liste und fällt aus der Adresse.
 */
function UmsatzStand({ offen, treffer }: { offen: number; treffer: number }) {
  const search = bankRoute.useSearch();
  const navigate = useNavigate({ from: "/bank" });
  const setze = (aenderung: Partial<typeof search>) => void navigate({ search: (prev) => ({ ...prev, umsatz: undefined, ...aenderung }), resetScroll: false });
  const punkte = [
    ...STAND.map((s) => ({ ...s, aktiv: (search.filter ?? "offen") === s.wert, waehlen: () => setze({ filter: s.wert }) })),
    ...BEWEGUNG.map((b) => ({ ...b, aktiv: search.bewegung === b.wert, waehlen: () => setze({ bewegung: search.bewegung === b.wert ? undefined : b.wert }) })),
    {
      wert: "dublette",
      label: "Duplikatsverdacht",
      icon: "duplicate" as const,
      aktiv: Boolean(search.dublette),
      waehlen: () => setze({ dublette: search.dublette ? undefined : true }),
    },
  ];
  const gilt = punkte.filter((p) => p.aktiv).map((p) => p.label);
  return (
    <div className="tx-menue">
      <MoreActionsMenu
        label="Filter"
        text={`${gilt.join(", ")} · ${treffer}`}
        schwebend
        items={punkte.map((p) => ({
          key: p.wert,
          label: p.wert === "offen" ? `Offen · ${offen}` : p.label,
          icon: p.icon,
          trenner: p.wert === "zugang",
          checked: p.aktiv,
          radio: STAND.some((s) => s.wert === p.wert),
          onSelect: p.waehlen,
        }))}
      />
    </div>
  );
}
