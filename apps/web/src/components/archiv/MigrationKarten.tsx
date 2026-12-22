import { type ReactNode, useId, useState } from "react";
import { Optionsfelder } from "../Optionsfelder.tsx";
import { BuchhaltungsButlerImport } from "./BuchhaltungsButlerImport.tsx";
import { FastbillReceipts } from "./FastbillReceipts.tsx";
import { FastbillArticles, fastbillUsageText } from "./FastbillTeile.tsx";
import { ImportCard } from "./MigrationImportCard.tsx";
import { Connection } from "./MigrationVerbindung.tsx";
import { OffeneZeiten } from "./OffeneZeiten.tsx";
import { PapierkramExportImport } from "./PapierkramExportImport.tsx";
import { SevdeskExportImport } from "./SevdeskExportImport.tsx";
import { WebBackup } from "./WebBackup.tsx";
import { WisoImport } from "./WisoImport.tsx";
import { WisoAssets } from "./WisoAssets.tsx";
import { WisoContacts } from "./WisoContacts.tsx";
import type { MigrationData, Source } from "./migration-quellen.ts";

/** Antwort auf die Frage nach dem Zugang (Lexware Office, sevDesk): über die API oder ohne */
export type ApiWeg = "api" | "ohne";

/** Ein Schritt im Umzug: eine oder mehrere Karten, die zusammen gezeigt werden; der Titel nennt ihn bei „Als Nächstes“ */
export interface Schritt {
  key: string;
  titel: string;
  node: ReactNode;
}

/**
 * Die Schritte, die je Quelle vor den offenen Posten kommen (Migration.tsx zeigt sie einzeln nacheinander). Bei Lexware
 * Office und sevDesk hängen sie an der Antwort auf die Frage nach der API, die Migration hält.
 */
export function quellenSchritte(source: Source, data: MigrationData, zugang: { weg: ApiWeg | null; onWeg: (weg: ApiWeg) => void }): Schritt[] {
  switch (source) {
    case "lexoffice":
      return lexofficeSchritte(data, zugang.weg, zugang.onWeg);
    case "sevdesk":
      return sevdeskSchritte(data, zugang.weg, zugang.onWeg);
    case "fastbill":
      return [
        { key: "verbindung", titel: "Verbindung zu FastBill", node: <FastbillVerbindung data={data} /> },
        { key: "abruf", titel: "Kontakte, Rechnungen und Belege abrufen", node: <FastbillAbruf data={data} /> },
      ];
    case "papierkram":
      return [
        {
          key: "verbindung",
          titel: "Verbindung zu Papierkram",
          node: (
            <Connection
              source="papierkram"
              connected={
                data.papierkramConnection ? { name: `${data.papierkramConnection.domain}.papierkram.de`, since: data.papierkramConnection.createdAt } : null
              }
            />
          ),
        },
        {
          key: "abruf",
          titel: "Kontakte, Rechnungen und Belege abrufen",
          node: (
            <ImportCard
              key={data.papierkramImport?.id ?? "neu"}
              source="papierkram"
              connected={Boolean(data.papierkramConnection)}
              initial={data.papierkramImport}
            />
          ),
        },
      ];
    case "moco":
      return [
        {
          key: "verbindung",
          titel: "Verbindung zu MOCO",
          node: (
            <Connection
              source="moco"
              connected={data.mocoConnection ? { name: `${data.mocoConnection.domain}.mocoapp.com`, since: data.mocoConnection.createdAt } : null}
            />
          ),
        },
        { key: "abruf", titel: "Rechnungen, Angebote und Kontakte abrufen", node: <MocoAbruf data={data} /> },
      ];
    case "accountable":
      return [
        {
          key: "abruf",
          titel: "Accountable-Export übernehmen",
          node: <ImportCard key={data.accountableImport?.id ?? "neu"} source="accountable" connected initial={data.accountableImport} />,
        },
      ];
    case "buchhaltungsbutler":
      return [{ key: "abruf", titel: "Exporte von BuchhaltungsButler übernehmen", node: <BuchhaltungsButlerImport initial={data.bbImport} /> }];
    case "wiso":
      return [
        { key: "buchungen", titel: "Buchungen aus WISO", node: <WisoImport initial={data.wisoImport} /> },
        { key: "anlagen", titel: "Anlagenverzeichnis aus WISO", node: <WisoAssets /> },
        { key: "kontakte", titel: "Kontaktliste aus WISO", node: <WisoContacts /> },
      ];
    case "papierkram-export":
      return [{ key: "abruf", titel: "Jahres-Export aus Papierkram", node: <PapierkramExportImport initial={data.papierkramExportImport} /> }];
  }
}

/**
 * Lexware Office hat zwei Wege (docs/lexoffice.md › Drei Wege): die Public API nur im Tarif XL, sonst die Sicherung aus
 * der Web-Oberfläche. Erst die Antwort bringt die Schritte des Wegs; ohne API zeigt die Sicherung den Fortschritt der
 * hochgeladenen Teile (Schritt 2) gleich darunter.
 */
function lexofficeSchritte(data: MigrationData, weg: ApiWeg | null, onWeg: (weg: ApiWeg) => void): Schritt[] {
  const { connection, lastImport } = data;
  const abruf = <ImportCard key={lastImport?.id ?? "neu"} source="lexoffice" connected={Boolean(connection)} initial={lastImport} />;
  const zugang: Schritt = {
    key: "zugang",
    titel: "Zugang zu Lexware Office",
    node: (
      <ZugangFrage
        produkt="Lexware Office"
        frage="Hast du die Public API (Tarif XL)?"
        ja="Ja, Tarif XL"
        weg={weg}
        onWeg={onWeg}
        hinweis={{
          offen: "Die Antwort entscheidet, wie Haben Kontakte, Rechnungen und Belege holt. Ohne Tarif XL geht es über die Web-Oberfläche.",
          api: "Haben holt alles über die Schnittstelle, mit einem Schlüssel aus Lexware Office.",
          ohne: "Ein Skript sichert dieselben Daten aus der Web-Oberfläche von Lexware Office, in jedem Tarif.",
        }}
      />
    ),
  };
  if (weg === "api")
    return [
      zugang,
      {
        key: "verbindung",
        titel: "Verbindung zu Lexware Office",
        node: (
          <Connection
            source="lexoffice"
            connected={connection ? { name: connection.organizationName || "Lexware Office", since: connection.createdAt } : null}
          />
        ),
      },
      { key: "abruf", titel: "Kontakte, Rechnungen und Belege abrufen", node: abruf },
    ];
  if (weg === "ohne")
    return [
      zugang,
      {
        key: "sicherung",
        titel: "Sicherung aus der Web-Oberfläche",
        node: (
          <>
            <WebBackup />
            {lastImport && <ImportCard key={lastImport.id} source="lexoffice" connected={false} initial={lastImport} sicherung />}
          </>
        ),
      },
    ];
  return [zugang];
}

/**
 * sevDesk hat zwei Wege (docs/sevdesk.md): mit API-Token Abruf, DATEV-Export über die API und Anlagen; ohne die
 * Sicherung aus der Web-Oberfläche (Skript, #3629) und den DATEV-Export als ZIP. Neutral gefragt, der Tarif steht nur im Hinweis; „weiß ich
 * nicht“ führt zur API, weil sie mehr bringt und Schritt 1 sagt, wo der Token steht. Mit Token oder Abruf über die API
 * steht die Antwort fest, mit Sicherung oder übernommenem Export „ohne“.
 */
function sevdeskSchritte(data: MigrationData, weg: ApiWeg | null, onWeg: (weg: ApiWeg) => void): Schritt[] {
  const { sevdeskConnection, sevdeskImport, sevdeskExportImport } = data;
  const zugang: Schritt = {
    key: "zugang",
    titel: "Zugang zu sevDesk",
    node: (
      <ZugangFrage
        produkt="sevDesk"
        frage="Hast du einen API-Token aus sevDesk?"
        ja="Ja oder weiß ich nicht"
        nein="Nein"
        weg={weg}
        onWeg={onWeg}
        hinweis={{
          offen: "Die Antwort entscheidet, wie Haben deine Daten holt. Den Token gibt es ab dem Tarif Buchhaltung Pro.",
          api: "Haben holt Kontakte, Rechnungen und Belege über die Schnittstelle. Wo der Token steht, sagt der nächste Schritt.",
          ohne: "Ein Skript sichert dieselben Daten aus der Web-Oberfläche von sevDesk, in jedem Tarif, dazu die DATEV-Exporte. Das Anlagenverzeichnis fehlt dann.",
        }}
      />
    ),
  };
  const datevExport: Schritt = {
    key: "datev-export",
    titel: "DATEV-Export übernehmen",
    node: <SevdeskExportImport key={`sevdesk-export-${sevdeskExportImport?.id ?? "neu"}`} initial={sevdeskExportImport} api={Boolean(sevdeskConnection)} />,
  };
  if (weg === "api")
    return [
      zugang,
      {
        key: "verbindung",
        titel: "Verbindung zu sevDesk",
        node: <Connection source="sevdesk" connected={sevdeskConnection ? { name: "sevDesk", since: sevdeskConnection.createdAt } : null} />,
      },
      {
        key: "abruf",
        titel: "Kontakte, Rechnungen und Belege abrufen",
        node: <ImportCard key={sevdeskImport?.id ?? "neu"} source="sevdesk" connected={Boolean(sevdeskConnection)} initial={sevdeskImport} />,
      },
      datevExport,
    ];
  if (weg === "ohne")
    return [
      zugang,
      {
        key: "sicherung",
        titel: "Sicherung aus der Web-Oberfläche",
        node: (
          <>
            <WebBackup quelle="sevdesk" />
            {sevdeskImport && <ImportCard key={sevdeskImport.id} source="sevdesk" connected={false} initial={sevdeskImport} sicherung />}
          </>
        ),
      },
      datevExport,
    ];
  return [zugang];
}

/** Erster Schritt, wenn der Weg an etwas hängt, das nur die Person weiß (DESIGN.md › Umzug in Schritten) */
function ZugangFrage({
  produkt,
  frage,
  ja,
  nein = "Nein oder weiß ich nicht",
  weg,
  onWeg,
  hinweis,
}: {
  produkt: string;
  frage: string;
  ja: string;
  nein?: string;
  weg: ApiWeg | null;
  onWeg: (weg: ApiWeg) => void;
  hinweis: { offen: string; api: string; ohne: string };
}) {
  const hinweisId = useId();
  return (
    <section className="card stack" aria-labelledby={`${hinweisId}-heading`}>
      <h2 id={`${hinweisId}-heading`} style={{ margin: 0 }}>
        Zugang zu {produkt}
      </h2>
      <Optionsfelder<ApiWeg>
        label={frage}
        options={[
          { value: "api", label: ja },
          { value: "ohne", label: nein },
        ]}
        value={weg}
        onChange={onWeg}
        describedBy={hinweisId}
      />
      <p id={hinweisId} className="small muted" style={{ margin: 0 }}>
        {hinweis[weg ?? "offen"]}
      </p>
    </section>
  );
}

/** Abruf aus MOCO mit den offenen Zeiten, die warten, solange er läuft */
function MocoAbruf({ data }: { data: MigrationData }) {
  const { mocoConnection, mocoImport } = data;
  const [importing, setImporting] = useState(mocoImport?.status === "laeuft");
  return (
    <>
      <ImportCard key={mocoImport?.id ?? "neu"} source="moco" connected={Boolean(mocoConnection)} initial={mocoImport} onRunning={setImporting} />
      {mocoConnection && <OffeneZeiten source="moco" importing={importing} />}
    </>
  );
}

function FastbillVerbindung({ data }: { data: MigrationData }) {
  const { fastbillConnection, fastbillPlans, fastbillUsage } = data;
  return (
    <Connection
      source="fastbill"
      plans={fastbillPlans}
      connected={
        fastbillConnection
          ? {
              name: fastbillConnection.email,
              since: fastbillConnection.createdAt,
              detail: `Tarif ${fastbillPlans.find((plan) => plan.callsPerHour === fastbillConnection.callsPerHour)?.label ?? ""}, ${fastbillConnection.callsPerHour} Anfragen pro Stunde.${fastbillUsageText(fastbillUsage, fastbillConnection.callsPerHour)}`,
            }
          : null
      }
    />
  );
}

/** Abruf aus FastBill mit dem, was danach kommt: Belege aus dem Browser, Artikel und offene Zeiten */
function FastbillAbruf({ data }: { data: MigrationData }) {
  const { fastbillConnection, fastbillImport, fastbillReceipts } = data;
  const [importing, setImporting] = useState(fastbillImport?.status === "laeuft");
  return (
    <>
      <ImportCard
        key={fastbillImport?.id ?? "neu"}
        source="fastbill"
        connected={Boolean(fastbillConnection)}
        initial={fastbillImport}
        onRunning={setImporting}
      />
      <FastbillReceipts receipts={fastbillReceipts} running={fastbillImport?.status === "laeuft"} />
      {fastbillConnection && <FastbillArticles />}
      {fastbillConnection && <OffeneZeiten source="fastbill" importing={importing} />}
    </>
  );
}
