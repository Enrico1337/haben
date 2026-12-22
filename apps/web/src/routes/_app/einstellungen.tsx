import { isEinzelunternehmen } from "@haben/core";
import { tabTitel } from "../../lib/tab-titel.ts";
import { currentFilingPeriod } from "@haben/core";
import { Link, redirect, createFileRoute, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { BackupCard } from "../../components/BackupCard.tsx";
import { BankverbindungenCard } from "../../components/BankverbindungenCard.tsx";
import { BereicheCard } from "../../components/BereicheCard.tsx";
import { ArchiveSearchCard } from "../../components/ArchiveSearchCard.tsx";
import { ImportBereich } from "../../components/ImportBereich.tsx";
import { getMigration } from "../../server/functions/archive.ts";
import archiveStyles from "../../styles/archiv.css?url";
import { ArchiveTargetCard } from "../../components/ArchiveTargetCard.tsx";
import { DatevCard } from "../../components/DatevCard.tsx";
import { KontoabrufKarten } from "../../components/FintsCard.tsx";
import { ExchangeRatesCard } from "../../components/ExchangeRatesCard.tsx";
import { ExportCard } from "../../components/ExportCard.tsx";
import { SettingsExportCard } from "../../components/SettingsExportCard.tsx";
import { SettingsImportCard } from "../../components/SettingsImportCard.tsx";
import { InboxCard } from "../../components/InboxCard.tsx";
import { IntegrityCard } from "../../components/IntegrityCard.tsx";
import { DatabaseAccessCard } from "../../components/DatabaseAccessCard.tsx";
import { LatestVersionCard } from "../../components/LatestVersionCard.tsx";
import { ProcedureDocCard } from "../../components/ProcedureDocCard.tsx";
import { AccentColorCard } from "../../components/AccentColorCard.tsx";
import { LetterheadBackgroundCard, LetterheadOptionsCard } from "../../components/GestaltungCards.tsx";
import { LayoutsCard } from "../../components/LayoutsCard.tsx";
import { FooterCard } from "../../components/FooterCard.tsx";
import { CustomerNumberCard } from "../../components/CustomerNumberCard.tsx";
import { NumberFormatCard } from "../../components/NumberFormatCard.tsx";
import { NumberingCard } from "../../components/NumberingCard.tsx";
import { PlanTemplatesCard } from "../../components/PlanTemplatesCard.tsx";
import { InvoiceAttachments } from "../../components/InvoiceAttachments.tsx";
import { getQuoteDefaultAttachments } from "../../server/functions/invoice-attachments.ts";
import { MailCard } from "../../components/MailCard.tsx";
import { MailTemplatesCard } from "../../components/MailTemplatesCard.tsx";
import { EigeneSeitenCard } from "../../components/EigeneSeitenCard.tsx";
import { KontenBereich } from "../../components/KontenBereich.tsx";
import { McpCard } from "../../components/McpCard.tsx";
import { WebhooksCard } from "../../components/WebhooksCard.tsx";
import { ExtractionCard } from "../../components/ExtractionCard.tsx";
import { ExtractionKeyForm } from "../../components/ExtractionKeyForm.tsx";
import { ExtractionLimitsCard } from "../../components/ExtractionLimitsCard.tsx";
import { PasskeysCard } from "../../components/PasskeysCard.tsx";
import { TageskursCard } from "../../components/TageskursCard.tsx";
import { TwoFactorCard } from "../../components/TwoFactorCard.tsx";
import { PasswordCard } from "../../components/PasswordCard.tsx";
import { SsoZugaengeCard } from "../../components/SsoZugaengeCard.tsx";
import { ZugaengeCard } from "../../components/ZugaengeCard.tsx";
import { getBackupStatus } from "../../server/functions/backup.ts";
import { getEnableBankingSettings } from "../../server/functions/bank.ts";
import { ABRUF_ANBIETER, ABRUF_ERGEBNISSE } from "../../lib/abrufprotokoll.ts";
import { COMPANY_FIELD_LABEL, type CompanyField } from "../../lib/company-fields.ts";
import { isoDatum } from "../../lib/listen-zeitraum.ts";
import { SETTINGS_AREAS, settingsAreas, type SettingsArea } from "../../lib/settings-areas.ts";
import { getCompany, getExchangeRates } from "../../server/functions/company.ts";
import reportStyles from "../../styles/auswertungen.css?url";
import { getEricStatus } from "../../server/functions/eric.ts";
import { getExportArea } from "../../server/functions/export.ts";
import { getNumbering } from "../../server/functions/invoices.ts";
import { getInbox } from "../../server/functions/inbox.ts";
import { getAppVersions, getChainHead, getDatabaseAccessInfo } from "../../server/functions/integrity.ts";
import { getMailSettings } from "../../server/functions/mail.ts";
import { getMcpSettings } from "../../server/functions/mcp.ts";
import { getWebhookSettings } from "../../server/functions/webhooks.ts";
import { getZugaenge } from "../../server/functions/zugang.ts";
import { getExtractionSettings } from "../../server/functions/documents.ts";
import { getVatPeriod } from "../../server/functions/vat.ts";
import { CompanyForm } from "../../components/firma/FirmaForm.tsx";
import { NavMarkCard } from "../../components/NavMarkCard.tsx";
import { getOwnAccounts } from "../../server/functions/eigene-konten.ts";
import { getBetriebe, getCostCenters } from "../../server/functions/kostenstellen.ts";
import { SettingsHead, SettingsNav } from "../../components/SettingsNav.tsx";
import { UnitsCard } from "../../components/UnitsCard.tsx";
import { getUnits } from "../../server/functions/units.ts";
import { getBankverbindungen } from "../../server/functions/bankverbindungen.ts";
import { TaxpayerForm } from "./-einstellungen-steuerpflichtige.tsx";
import { CertificateForm, EricCard } from "./-einstellungen-elster.tsx";
import { ElsterMeldungenCard } from "../../components/ElsterMeldungenCard.tsx";
import { ladeVerbindungen, VerbindungenBereich, verbindungenStyles, type VerbindungenSuche } from "./-verbindungen-bereich.tsx";
import { loadGestaltung } from "./-einstellungen-gestaltung.ts";

/** Bereich Bank: Zugang der Installation zu Enable Banking und FinTS, die Verbindungen der Konten (#2910) nur, wenn er offen ist */
async function loadBankConnections(bank: boolean, filter: VerbindungenSuche) {
  const [enableBanking, verbindungen] = await Promise.all([getEnableBankingSettings(), bank ? ladeVerbindungen(filter) : null]);
  return { enableBanking, verbindungen };
}

export const Route = createFileRoute("/_app/einstellungen")({
  beforeLoad: ({ context, search }) => {
    // Frühere Adresse des Umzugs mit Stichtag der offenen Posten: der Umzug ist jetzt eine eigene Seite
    if (search.stichtag) throw redirect({ to: "/einstellungen/umzug", search: { stichtag: search.stichtag, schritt: "offene-posten" }, replace: true });
    if (context.oidc.only && search.bereich === "sicherheit") throw redirect({ to: "/einstellungen", search: { bereich: "zugaenge" }, replace: true });
    if (!context.oidc.only && search.bereich === "zugaenge") throw redirect({ to: "/einstellungen", search: { bereich: "sicherheit" }, replace: true });
  },
  // Nur Bank und Import laden mehr; ein Wechsel zwischen anderen Bereichen ändert nur die Suche und fragt nichts neu ab (#2250)
  loaderDeps: ({ search }) => ({
    bank: search.bereich === "bank",
    anbieter: search.anbieter,
    ergebnis: search.ergebnis,
    von: search.von,
    bis: search.bis,
    umzug: search.bereich === "import",
  }),
  loader: async ({ deps }) => {
    const [
      company,
      vat,
      numbering,
      eric,
      mail,
      gestaltung,
      inbox,
      exportArea,
      chainHead,
      appVersions,
      databaseAccess,
      backup,
      mcp,
      rates,
      bankConnections,
      zugaenge,
      extraction,
      quoteDefaultAttachments,
      ownAccounts,
      costCenters,
      betriebe,
      units,
      bankverbindungen,
      migration,
      webhooks,
    ] = await Promise.all([
      getCompany(),
      getVatPeriod({ data: currentFilingPeriod(new Date()) }),
      getNumbering(),
      getEricStatus(),
      getMailSettings(),
      loadGestaltung(),
      getInbox(),
      getExportArea(),
      getChainHead(),
      getAppVersions(),
      getDatabaseAccessInfo(),
      getBackupStatus(),
      getMcpSettings(),
      getExchangeRates(),
      loadBankConnections(deps.bank, { anbieter: deps.anbieter, ergebnis: deps.ergebnis, von: deps.von, bis: deps.bis }),
      getZugaenge(),
      getExtractionSettings(),
      getQuoteDefaultAttachments(),
      getOwnAccounts(),
      getCostCenters(),
      getBetriebe(),
      getUnits(),
      getBankverbindungen(),
      deps.umzug ? getMigration({ data: {} }) : null,
      getWebhookSettings(),
    ]);
    return {
      ...company,
      certificate: vat.certificate,
      mode: vat.mode,
      numbering,
      eric,
      mail,
      ...gestaltung,
      inbox,
      ...exportArea,
      chainHead,
      appVersions,
      databaseAccess,
      backup,
      mcp,
      rates,
      ...bankConnections,
      zugaenge,
      extraction,
      quoteDefaultAttachments,
      ownAccounts,
      costCenters,
      betriebe,
      units,
      bankverbindungen,
      migration,
      webhooks,
    };
  },
  head: () => ({
    meta: [{ title: tabTitel("Einstellungen") }],
    links: [reportStyles, archiveStyles, ...verbindungenStyles].map((href) => ({ rel: "stylesheet", href })),
  }),
  // feld: In dieses Feld der Firmendaten geht der Fokus beim Laden, etwa vom Hinweis „In den Firmendaten fehlen …“
  validateSearch: (search: Record<string, unknown>): { bereich?: SettingsArea; feld?: CompanyField; stichtag?: string } & VerbindungenSuche => ({
    ...(search.bereich === "zugaenge" || SETTINGS_AREAS.some((a) => a.id === search.bereich) ? { bereich: search.bereich as SettingsArea } : {}),
    ...(typeof search.feld === "string" && Object.hasOwn(COMPANY_FIELD_LABEL, search.feld) ? { feld: search.feld as CompanyField } : {}),
    // Stichtag der offenen Posten aus früheren Links auf den Umzug; beforeLoad leitet auf /einstellungen/umzug weiter
    ...(search.bereich === "import" && typeof search.stichtag === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.stichtag) ? { stichtag: search.stichtag } : {}),
    // Rückleitung der Bank in die Verbindungen (#2168)
    ...(search.abruf === "ok" || search.abruf === "fehler" ? { abruf: search.abruf } : {}),
    ...(typeof search.meldung === "string" ? { meldung: search.meldung.slice(0, 500) } : {}),
    ...(typeof search.wahl === "string" && /^[0-9a-f-]{36}$/i.test(search.wahl) ? { wahl: search.wahl } : {}),
    // Filter des Abrufprotokolls (#2874) im Bereich Bank
    ...(ABRUF_ANBIETER.includes(search.anbieter as (typeof ABRUF_ANBIETER)[number]) ? { anbieter: search.anbieter as (typeof ABRUF_ANBIETER)[number] } : {}),
    ...(ABRUF_ERGEBNISSE.includes(search.ergebnis as (typeof ABRUF_ERGEBNISSE)[number])
      ? { ergebnis: search.ergebnis as (typeof ABRUF_ERGEBNISSE)[number] }
      : {}),
    ...(isoDatum.safeParse(search.von).success ? { von: search.von as string } : {}),
    ...(isoDatum.safeParse(search.bis).success ? { bis: search.bis as string } : {}),
  }),
  component: SettingsPage,
});

/**
 * Der Abschnitt „Fremdwährung“ der Firmendaten (`#company-currency`) ist seit #2459 der Bereich Fremdwährung; ältere Links
 * und Lesezeichen führen dorthin. Im Browser, weil der Anker nie zum Server gelangt.
 */
function useAlterFremdwaehrungsAnker() {
  const hash = useLocation({ select: (location) => location.hash });
  const navigate = useNavigate();
  useEffect(() => {
    if (hash === "company-currency") void navigate({ to: "/einstellungen", search: { bereich: "waehrung" }, hash: undefined, replace: true });
  }, [hash, navigate]);
}

function SettingsPage() {
  useAlterFremdwaehrungsAnker();
  const { oidc, ausgeblendet, eigeneSeiten } = Route.useRouteContext();
  const {
    company,
    numbering,
    logo,
    background,
    design,
    layouts,
    layoutHints,
    fonts,
    mail,
    inbox,
    exportYears,
    datev,
    chainHead,
    appVersions,
    databaseAccess,
    backup,
    mcp,
    rates,
    enableBanking,
    verbindungen,
    zugaenge,
    extraction,
    quoteDefaultAttachments,
    ownAccounts,
    costCenters,
    betriebe,
    units,
    bankverbindungen,
    webhooks,
    footerPreview,
    ablage,
    neueInstanz,
    migration,
  } = Route.useLoaderData();
  const search = Route.useSearch();
  const bereich = search.bereich ?? "firma";
  // Ohne ?bereich zeigt das Handy nur die Liste der Bereiche, der Desktop daneben die Firma
  const uebersicht = search.bereich === undefined;
  // Eine GmbH oder UG zahlt keine Einkommensteuer; die persönlichen Angaben braucht ELSTER dort für Nachrichten und Postfach
  const areas = settingsAreas(oidc.only).map((a) =>
    a.id === "persoenlich" && !isEinzelunternehmen(company.rechtsform) ? { ...a, hint: "Für Nachrichten an das Finanzamt" } : a,
  );
  const area = areas.find((a) => a.id === bereich)!;
  return (
    <>
      <SettingsHead area={area} uebersicht={uebersicht} />
      <div className="settings-layout" data-uebersicht={uebersicht || undefined}>
        <SettingsNav areas={areas} current={bereich} uebersicht={uebersicht} />
        <div className="stack settings-content">
          {bereich === "firma" && (
            <>
              <CompanyForm />
              <BankverbindungenCard bankverbindungen={bankverbindungen} />
              <NavMarkCard color={company.navColor} logo={company.navLogo} logoSha256={logo?.sha256 ?? null} />
            </>
          )}
          {bereich === "persoenlich" && <TaxpayerForm />}
          {bereich === "bereiche" && (
            <>
              <BereicheCard ausgeblendet={ausgeblendet} />
              <ArchiveSearchCard enabled={company.archiveSearch} />
            </>
          )}
          {bereich === "rechnungen" && (
            <>
              {([numbering.invoice, numbering.quote, numbering.orderConfirmation, numbering.deliveryNote] as const).map((kreis) => (
                <NumberingCard key={kreis.kind} numbering={kreis} />
              ))}
              <NumberFormatCard company={company} date={numbering.invoice.date} />
              <UnitsCard units={units} />
              <PlanTemplatesCard templates={company.paymentPlanTemplates} />
              <InvoiceAttachments kind="standard" attachments={quoteDefaultAttachments} editable />
              <CustomerNumberCard format={company.customerNumberFormat} next={company.customerNumberNext} date={numbering.invoice.date} />
            </>
          )}
          {bereich === "gestaltung" && (
            <>
              <LetterheadOptionsCard design={design} logo={logo?.sha256 ?? null} hints={layoutHints} />
              <LetterheadBackgroundCard design={design} background={background?.sha256 ?? null} hints={layoutHints} />
              <AccentColorCard color={design.accent} fromLayout={design.accentFromLayout} hint={layoutHints.accent} />
              <FooterCard design={design} seller={company} preview={footerPreview} hints={layoutHints} hidden={design.footerHidden && background !== null} />
              <LayoutsCard design={design} layouts={layouts} fonts={fonts} logo={logo?.sha256 ?? null} background={background?.sha256 ?? null} />
            </>
          )}
          {bereich === "elster" && (
            <>
              <ElsterMeldungenCard />
              <CertificateForm />
              <EricCard />
            </>
          )}
          {bereich === "email" && (
            <>
              <MailCard data={mail} />
              <MailTemplatesCard data={mail} />
              <InboxCard data={inbox} />
            </>
          )}
          {bereich === "bank" && (
            <>
              {verbindungen && <VerbindungenBereich data={verbindungen} search={search} />}
              <KontoabrufKarten data={enableBanking} />
            </>
          )}
          {bereich === "zugaenge" && zugaenge.mode === "sso" && <SsoZugaengeCard accounts={zugaenge.ssoAccounts} providerName={oidc.name} />}
          {bereich === "sicherheit" && zugaenge.mode === "lokal" && (
            <>
              <PasskeysCard />
              <TwoFactorCard />
              <PasswordCard />
              <ZugaengeCard data={zugaenge} />
            </>
          )}
          {bereich === "ki" && (
            <>
              <McpCard data={mcp} />
              {mcp.enabled && <WebhooksCard data={webhooks} />}
              <ExtractionCard settings={extraction}>
                <ExtractionKeyForm settings={extraction} />
              </ExtractionCard>
              {extraction.provider !== null && <ExtractionLimitsCard limits={extraction.limits} />}
            </>
          )}
          {bereich === "konten" && <KontenBereich ownAccounts={ownAccounts} costCenters={costCenters} betriebe={betriebe} company={company} />}
          {bereich === "seiten" && <EigeneSeitenCard pages={eigeneSeiten} />}
          {bereich === "waehrung" && (
            <>
              <TageskursCard tageskurs={company.tageskurs} />
              <ExchangeRatesCard data={rates} />
            </>
          )}
          {bereich === "import" && <ImportBereich migration={migration} />}
          {bereich === "export" && (
            <>
              <SettingsImportCard neueInstanz={neueInstanz} />
              <ExportCard years={exportYears} />
              <SettingsExportCard />
              <DatevCard years={exportYears} numbers={datev} />
              <ArchiveTargetCard data={ablage} />
              {/* Bis #2116 stand das hier; ältere Prüfwert-Mails verlinken weiter ?bereich=export */}
              <p className="small muted" style={{ margin: 0 }}>
                Änderungsprotokoll, Backup, Version, Datenbankzugriff und Verfahrensdokumentation stehen unter{" "}
                <Link to="/einstellungen" search={{ bereich: "betrieb" }}>
                  Prüfung und Betrieb
                </Link>
                .
              </p>
            </>
          )}
          {bereich === "betrieb" && (
            <>
              <IntegrityCard head={chainHead} />
              <BackupCard status={backup} />
              <LatestVersionCard versions={appVersions} />
              <DatabaseAccessCard access={databaseAccess} />
              <ProcedureDocCard />
            </>
          )}
        </div>
      </div>
    </>
  );
}
