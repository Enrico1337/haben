import { tabTitel } from "../../../lib/tab-titel.ts";
import { currentYear } from "@haben/core";
import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod/mini";
import { textInAdresse } from "../../../components/ListenFilter.tsx";
import { ArchiveFiles } from "../../../components/archiv/ArchiveFiles.tsx";
import { DatevBookings } from "../../../components/archiv/DatevBookings.tsx";
import { LegacyVatReports } from "../../../components/archiv/LegacyVatReports.tsx";
import { EXACT_SEARCH, LegacyVouchers } from "../../../components/archiv/LegacyVouchers.tsx";
import { OrderDocuments } from "../../../components/archiv/OrderDocuments.tsx";
import { getDatevBookings, getLegacyVouchers, getMigration, getOrderDocuments } from "../../../server/functions/archive.ts";
import { getLegacyVatReports } from "../../../server/functions/sevdesk-voranmeldungen.ts";
import styles from "../../../styles/archiv.css?url";
import { menueGruppe } from "../../../lib/menue-gruppe.ts";

const searchSchema = z.object({
  ansicht: z.optional(z.enum(["umzug", "belege", "auftraege", "voranmeldungen", "buchungen", "dateien"])),
  dokumentart: z.optional(z.enum(["AN", "AB", "LI"])),
  jahr: z.optional(z.int().check(z.minimum(2000), z.maximum(2100))),
  richtung: z.optional(z.enum(["alle", "einnahme", "ausgabe"])),
  suche: z.optional(textInAdresse(z.string().check(z.maxLength(100)))),
  ohneDatei: z.optional(z.boolean()),
  ohneBeleg: z.optional(z.boolean()),
  /** Eigene Gruppe „Aufladung ohne Bezug“ neben den Buchungen ohne passenden Beleg (#1356) */
  aufladung: z.optional(z.boolean()),
  seite: z.optional(z.int().check(z.minimum(0))),
  /** Gehört zum Umzug (/einstellungen/umzug); alte Links leitet beforeLoad dorthin weiter */
  stichtag: z.optional(z.string().check(z.regex(/^\d{4}-\d{2}-\d{2}$/))),
});

export type ArchiveSearch = z.infer<typeof searchSchema>;

export const Route = createFileRoute("/_app/archiv/")({
  validateSearch: searchSchema,
  // Der Umzug ist eine eigene Seite unter den Einstellungen; Lesezeichen und Links auf den früheren Reiter führen dorthin
  beforeLoad: ({ search }) => {
    if (search.ansicht === "umzug" || search.stichtag)
      throw redirect({
        to: "/einstellungen/umzug",
        search: search.stichtag ? { stichtag: search.stichtag, schritt: "offene-posten" } : {},
        replace: true,
      });
  },
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const view = deps.ansicht ?? "belege";
    const migration = await getMigration({ data: {} });
    const years = [...new Set([...migration.years.map((y) => y.year), ...migration.orderArchive.years])].sort((a, b) => b - a);
    const year = deps.jahr ?? years[0] ?? currentYear() - 1;
    if (view === "auftraege") {
      const orders = await getOrderDocuments({ data: { year, search: deps.suche ?? "", kind: deps.dokumentart } });
      return { view, year, years, migration, orders } as const;
    }
    if (view === "voranmeldungen") {
      // Eigene Jahre: Voranmeldungen gibt es auch für Jahre ohne übernommene Belege
      const vatReports = await getLegacyVatReports({ data: { year: deps.jahr } });
      return { view, year: vatReports.year, years, migration, vatReports } as const;
    }
    if (view === "belege") {
      const vouchers = await getLegacyVouchers({
        data: { year, direction: deps.richtung ?? "alle", search: deps.suche ?? "", ohneDatei: deps.ohneDatei ?? false },
      });
      return { view, year, years, migration, vouchers } as const;
    }
    if (view === "buchungen") {
      const bookings = await getDatevBookings({
        data: { year, search: deps.suche ?? "", unmatched: deps.ohneBeleg ?? false, aufladung: deps.aufladung ?? false, page: deps.seite ?? 0 },
      });
      return { view, year, years, migration, bookings } as const;
    }
    return { view, year, years, migration } as const;
  },
  head: () => ({ meta: [{ title: tabTitel("Archiv") }], links: [{ rel: "stylesheet", href: styles }] }),
  component: ArchivePage,
});

const VIEWS = [
  { value: "belege", label: "Belege" },
  { value: "auftraege", label: "Auftragsdokumente" },
  { value: "voranmeldungen", label: "Voranmeldungen" },
  { value: "buchungen", label: "DATEV-Buchungen" },
  { value: "dateien", label: "Originaldateien" },
] as const;

function ArchivePage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{menueGruppe("/archiv")}</div>
          <h1>Archiv</h1>
        </div>
      </div>
      {/* Reiter: Jede Ansicht hat eigene Spalten, Aktionen und eine eigene Adresse (DESIGN.md › Filter über Listen) */}
      <nav className="tabs" aria-label="Bereich wählen">
        {VIEWS.map((view) => (
          <Link
            key={view.value}
            to="/archiv"
            activeProps={{}}
            activeOptions={EXACT_SEARCH}
            search={{ ansicht: view.value === "belege" ? undefined : view.value, jahr: search.jahr }}
            className={data.view === view.value ? "tab active" : "tab"}
            aria-current={data.view === view.value ? "page" : undefined}
          >
            {view.label}
          </Link>
        ))}
      </nav>
      <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
        Der Altbestand aus deinem früheren Programm, unveränderlich archiviert.
      </p>
      {data.view === "belege" && (
        <LegacyVouchers
          year={data.year}
          years={data.years}
          gesamt={data.migration.years.find((j) => j.year === data.year)?.belegzahl ?? 0}
          rows={data.vouchers}
          search={search}
        />
      )}
      {data.view === "auftraege" && <OrderDocuments year={data.year} years={data.years} arten={data.orders.arten} rows={data.orders.rows} search={search} />}
      {data.view === "voranmeldungen" && <LegacyVatReports year={data.year} years={data.vatReports.years} rows={data.vatReports.rows} search={search} />}
      {data.view === "buchungen" && (
        <DatevBookings
          year={data.year}
          years={data.years}
          gesamt={data.migration.years.find((j) => j.year === data.year)?.bookings?.total ?? 0}
          data={data.bookings}
          search={search}
        />
      )}
      {data.view === "dateien" && <ArchiveFiles files={data.migration.files} kinds={data.migration.kinds} />}
    </>
  );
}
