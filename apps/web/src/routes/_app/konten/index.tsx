import { tabTitel } from "../../../lib/tab-titel.ts";
import { formatEuro, kontenkennzahlen, kontenklasse, type WirtschaftsjahrEinstellung } from "@haben/core";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useMemo, useState } from "react";
import { z } from "zod/mini";
import { SaldoBetrag, zeitraeume, lastDayBefore } from "../../../components/Ledger.tsx";
import { formatDate } from "../../../lib/format.ts";
import { kontenrahmenDerZeilen, postenKacheln } from "../../../lib/konten-kacheln.ts";
import { menueGruppe } from "../../../lib/menue-gruppe.ts";
import { getSaldenliste } from "../../../server/functions/ledger.ts";
import styles from "../../../styles/auswertungen.css?url";
import { Field } from "../../../components/Field.tsx";
import { JahrAuswahl, ZeitraumAuswahl, Zeitraumwahl } from "../../../components/Zeitraumwahl.tsx";
import { artZuCode, codeZuArt, jahrText, laufendesJahr, zeitraumSchritt } from "../../../lib/jahre.ts";

const search = z.object({
  jahr: z.optional(z.int()),
  zeitraum: z.optional(z.string().check(z.regex(/^(jahr|q[1-4]|m([1-9]|1[0-2]))$/))),
});

export const Route = createFileRoute("/_app/konten/")({
  validateSearch: search,
  loaderDeps: ({ search }) => search,
  loader: ({ deps, context }) => getSaldenliste({ data: { year: deps.jahr ?? laufendesJahr(context.wirtschaftsjahrBeginn), period: deps.zeitraum ?? "jahr" } }),
  head: () => ({ meta: [{ title: tabTitel("Konten") }], links: [{ rel: "stylesheet", href: styles }] }),
  component: KontenPage,
});

type Row = Awaited<ReturnType<typeof getSaldenliste>>["rows"][number];

function Kpi({ label, value, hint, children }: { label: string; value: number; hint: string; children?: ReactNode }) {
  return (
    <div className="card">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{formatEuro(value)}</div>
      <div className="small muted">
        {hint}
        {children}
      </div>
    </div>
  );
}

/**
 * Zeitraum und Jahr im Seitenkopf; die Pfeile blättern um den gewählten Zeitraum, ein Jahr, ein Quartal oder einen Monat,
 * auch über den Jahreswechsel
 */
function ZeitraumImKopf({ jahr, zeitraum, jahre, wj }: { jahr: number; zeitraum: string; jahre: number[]; wj: WirtschaftsjahrEinstellung }) {
  const navigate = useNavigate();
  const jetzt = { jahr, code: artZuCode(zeitraum) };
  const zurueck = zeitraumSchritt(jetzt, -1, wj);
  const vor = zeitraumSchritt(jetzt, 1, wj);
  return (
    <Zeitraumwahl
      label="Zeitraum wählen"
      zurueck={zurueck ? { label: zurueck.label, link: { to: "/konten", search: { jahr: zurueck.ziel.jahr, zeitraum: codeZuArt(zurueck.ziel.code) } } } : null}
      vor={vor ? { label: vor.label, link: { to: "/konten", search: { jahr: vor.ziel.jahr, zeitraum: codeZuArt(vor.ziel.code) } } } : null}
    >
      <ZeitraumAuswahl
        label="Zeitraum"
        wert={zeitraum}
        optionen={zeitraeume(jahr, wj.beginnMonat)}
        onWahl={(z) => void navigate({ to: "/konten", search: { jahr, zeitraum: z } })}
      />
      <JahrAuswahl jahr={jahr} jahre={jahre} wj={wj} onWahl={(j) => void navigate({ to: "/konten", search: { jahr: j, zeitraum } })} />
    </Zeitraumwahl>
  );
}

function KontenPage() {
  const data = Route.useLoaderData();
  const { user, wirtschaftsjahrBeginn, wirtschaftsjahr } = Route.useRouteContext();
  const inhaber = user.role === "inhaber";
  const deps = Route.useSearch();
  const year = data.year;
  const zeitraum = deps.zeitraum ?? "jahr";
  const [query, setQuery] = useState("");
  const until = lastDayBefore(data.to);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = data.rows.filter((r) => !q || r.account.startsWith(q) || r.name.toLowerCase().includes(q));
    const map = new Map<string, Row[]>();
    for (const row of rows) {
      const klasse = `${row.account.charAt(0)} · ${kontenklasse(row.kontenrahmen, row.account)}`;
      map.set(klasse, [...(map.get(klasse) ?? []), row]);
    }
    return [...map.entries()].map(([klasse, list]) => ({
      klasse,
      rows: list,
      soll: list.reduce((s, r) => s + r.soll, 0),
      haben: list.reduce((s, r) => s + r.haben, 0),
    }));
  }, [data.rows, query]);

  const years = [...new Set([year, ...data.years])].sort((a, b) => b - a);

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{menueGruppe("/konten", inhaber)}</div>
          <h1>Konten {jahrText(year, wirtschaftsjahr)}</h1>
        </div>
        <div className="actions">
          <ZeitraumImKopf jahr={year} zeitraum={zeitraum} jahre={years} wj={wirtschaftsjahr} />
          <a className="btn" href={`/api/konten/${year}?zeitraum=${zeitraum}`}>
            CSV
          </a>
        </div>
      </div>
      <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
        Die Saldenliste zeigt zu jedem Konto Soll, Haben und Saldo im gewählten Zeitraum, mit Eröffnung, wenn es davor schon Buchungen gab.
      </p>

      <Kennzahlen data={data} until={until} beginnMonat={wirtschaftsjahrBeginn} />

      <section className="card" aria-label="Saldenliste">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
          <p className="small muted" style={{ margin: 0, maxWidth: 640 }}>
            {formatDate(data.from)} bis {formatDate(until)}. Erlöse und Aufwand als Betrag, Bestandskonten mit Guthaben oder Schuld; S und H zeigen die
            Buchhaltungsseite.{" "}
            {data.vortrag
              ? "Eröffnung = Saldenvortrag aus den Vorjahren und Eröffnungsbuchungen, dazu der Saldo ab Jahresbeginn bis zum Beginn des Zeitraums."
              : "Eröffnung = Saldo ab Jahresbeginn bis zum Beginn des Zeitraums, ohne Vortrag aus dem Vorjahr."}
          </p>
          <Field label="Konto suchen" style={{ minWidth: 240 }}>
            {(control) => <input {...control} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nummer oder Name" />}
          </Field>
        </div>
        <Saldentabelle groups={groups} rows={data.rows} year={year} zeitraum={zeitraum} />
      </section>
    </>
  );
}

type Data = Awaited<ReturnType<typeof getSaldenliste>>;
type Group = { klasse: string; rows: Row[]; soll: number; haben: number };

function Kennzahlen({ data, until, beginnMonat }: { data: Data; until: string; beginnMonat: number }) {
  const k = useMemo(() => kontenkennzahlen(data.rows, data.umgebuchteUst), [data.rows, data.umgebuchteUst]);
  const posten = postenKacheln({
    kontenrahmen: kontenrahmenDerZeilen(data.rows, data.kontenrahmen),
    vortrag: data.vortrag,
    laufendesJahr: data.year === laufendesJahr(beginnMonat),
    saldo: k,
    offen: data.offen,
  });
  return (
    <div className="kpi-grid" aria-label="Kennzahlen">
      <Kpi label="Bank" value={k.bank} hint={`laut Buchungen am ${formatDate(until)}`} />
      {posten.map((p) => (
        <Kpi key={p.label} label={p.label} value={p.wert} hint={p.hinweis}>
          {p.offen && (
            <>
              {" · "}
              <Link to="/auswertungen" hash={p.offen.anker}>
                heute offen: {formatEuro(p.offen.betrag)}
              </Link>
            </>
          )}
        </Kpi>
      ))}
      <Kpi
        label={k.umsatzsteuer >= 0 ? "Umsatzsteuer-Zahllast" : "Umsatzsteuer-Erstattung"}
        value={Math.abs(k.umsatzsteuer)}
        hint="fällig, nach Vorsteuer und Vorauszahlungen"
      />
      <Kpi label="Erlöse − Aufwand" value={k.ertraege - k.aufwand} hint={`${formatEuro(k.ertraege)} − ${formatEuro(k.aufwand)} im Zeitraum`} />
    </div>
  );
}

function Saldentabelle({ groups, rows, year, zeitraum }: { groups: Group[]; rows: Row[]; year: number; zeitraum: string }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  // Eröffnung nur zeigen, wenn es vor dem Zeitraum schon Buchungen gab
  const showOpening = rows.some((r) => r.eroeffnung !== 0);
  const cols = showOpening ? 6 : 5;
  const total = (key: "soll" | "haben") => rows.reduce((sum, r) => sum + r[key], 0);
  const toggle = (klasse: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(klasse)) next.delete(klasse);
      else next.add(klasse);
      return next;
    });
  if (rows.length === 0)
    return (
      <p className="muted" style={{ margin: 0 }}>
        Keine Buchungen in diesem Zeitraum.
      </p>
    );
  return (
    <table className="report-table sticky-head stack-table">
      <thead>
        <tr>
          <th scope="col">Konto</th>
          <th scope="col">Bezeichnung</th>
          {showOpening && (
            <th scope="col" className="num">
              Eröffnung
            </th>
          )}
          <th scope="col" className="num">
            Soll
          </th>
          <th scope="col" className="num">
            Haben
          </th>
          <th scope="col" className="num saldo-head">
            Saldo
          </th>
        </tr>
      </thead>
      {groups.map((g) => (
        <Klasse
          key={g.klasse}
          g={g}
          open={!collapsed.has(g.klasse)}
          toggle={() => toggle(g.klasse)}
          showOpening={showOpening}
          year={year}
          zeitraum={zeitraum}
        />
      ))}
      <tfoot>
        <tr>
          <th scope="row" colSpan={cols - 3}>
            Summe Buchungen im Zeitraum
          </th>
          <td className="num" data-label="Soll">
            {formatEuro(total("soll"))}
          </td>
          <td className="num" data-label="Haben">
            {formatEuro(total("haben"))}
          </td>
          <td />
        </tr>
      </tfoot>
    </table>
  );
}

/** Eine Kontenklasse der Saldenliste: Kopfzeile mit Zwischensumme zum Einklappen, darunter ihre Konten */
function Klasse(props: { g: Group; open: boolean; toggle: () => void; showOpening: boolean; year: number; zeitraum: string }) {
  const { g, open, toggle, showOpening, year, zeitraum } = props;
  return (
    <tbody>
      <tr className="group-row">
        <th colSpan={showOpening ? 3 : 2} scope="colgroup">
          <button type="button" className="group-toggle" aria-expanded={open} onClick={toggle}>
            <span className={`chevron${open ? " open" : ""}`} aria-hidden="true">
              ›
            </span>
            Klasse {g.klasse}
            <span className="small muted">({g.rows.length})</span>
          </button>
        </th>
        <td className="num" data-label="Soll">
          {formatEuro(g.soll)}
        </td>
        <td className="num" data-label="Haben">
          {formatEuro(g.haben)}
        </td>
        <td />
      </tr>
      {open &&
        g.rows.map((r) => (
          <tr key={`${r.kontenrahmen}-${r.account}`}>
            <td className="mono" data-label="Konto">
              <Link to="/konten/$konto" params={{ konto: r.account }} search={{ jahr: year, zeitraum }}>
                {r.account}
              </Link>
            </td>
            <td data-label="Bezeichnung">{r.name || <span className="muted">ohne Bezeichnung</span>}</td>
            {showOpening && (
              <td className="num" data-label="Eröffnung">
                {r.eroeffnung ? <SaldoBetrag kontenrahmen={r.kontenrahmen} account={r.account} saldo={r.eroeffnung} /> : ""}
              </td>
            )}
            <td className="num" data-label="Soll">
              {r.soll ? formatEuro(r.soll) : ""}
            </td>
            <td className="num" data-label="Haben">
              {r.haben ? formatEuro(r.haben) : ""}
            </td>
            <td className="num" data-label="Saldo" style={{ fontWeight: 500 }}>
              <SaldoBetrag kontenrahmen={r.kontenrahmen} account={r.account} saldo={r.saldo} />
            </td>
          </tr>
        ))}
    </tbody>
  );
}
