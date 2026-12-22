/**
 * Die Durchläufe der Ende-zu-Ende-Tests, jeder mit eigenem Server und eigener, leerer Datenbank, damit sie
 * parallel laufen: „ablauf“ (app.spec.ts) spielt den Betrieb in einer leeren Datenbank durch, die übrigen je ein
 * Thema für sich. Den Hauptserver auf PORT nutzen „mit-daten“ mit dem Grundbestand (e2e/grundbestand) und „ohne-daten“.
 * playwright.config.ts startet die Server, die Tests greifen über databaseUrlFuer direkt auf ihre Datenbank zu, wo sie
 * Daten von außen nachstellen.
 */

export const PORT = Number(process.env.E2E_PORT ?? 3100);
const databaseUrl = process.env.E2E_DATABASE_URL ?? "";

/** Name → Abstand des Ports zu E2E_PORT; den Port selbst hat der Hauptserver (HAUPTPROJEKTE) */
export const DURCHLAEUFE = {
  gmbh: 1,
  rechnungen: 2,
  "belege-steuern": 3,
  rueckfragen: 4,
  belegimport: 5,
  "bb-import": 6,
  "beleg-storno": 11,
  "dauerfrist-euer": 12,
  verrechnung: 13,
  firmen: 14,
  passwort: 16,
  "fastbill-import": 17,
  // Umzug aus MOCO: Formular der Verbindung und verbundener Stand, ohne die API von MOCO aufzurufen
  "moco-import": 7,
  // GbR mit Feststellung (#639): Rechtsform vor der ersten Buchung, deshalb eigene Firma
  gbr: 8,
  "wiso-import": 18,
  "sevdesk-export": 19,
  "sevdesk-anlagen": 21,
  // Der Abstand 19 gehört sevdesk-export, 20 der nachgebauten sevDesk-API (SEVDESK_PORT), 21 dem
  // Durchlauf sevdesk-anlagen; vorjahre bekommt deshalb 22
  vorjahre: 22,
  steuerbefreiung: 23,
  ablage: 24,
  // Fragen zur Einrichtung und ausgeblendete Bereiche (#266): braucht eine Ersteinrichtung ohne Firmendaten
  einrichtung: 25,
  umstellung: 26,
  // Belege ohne Datei aus dem Accountable-Stapel (#1235, #1236): eigener Server und eigene Wegwerf-Datenbank
  "accountable-ohne-beleg": 27,
  fremdrechnung: 28,
  // Kleinunternehmer wechseln nur ohne Buchungen im Jahr: eigene Firma für die Rückfrage zur Umsatzgrenze
  "fremdrechnung-kleinunternehmer": 29,
  // Kontoabruf über FinTS (#654): nur dieser Server hat FINTS_PRODUKT_ID, die nachgebaute Bank liegt auf FINTS_BANK_PORT
  "fints-abruf": 30,
  // Etsy Payments (#1133): nur dieser Server fragt die nachgebaute Etsy-API auf ETSY_PORT
  "etsy-abruf": 32,
  // Zahlung und Gebühr eines Zahlungsdienstleisters in einer Zeile und in einem Schritt zugeordnet (#1417)
  "zahlung-gebuehr": 36,
  "bank-dubletten": 35,
  // Vorschläge der Bankliste markieren und gemeinsam bestätigen (#1440)
  "bank-bestaetigen": 37,
  // PayPal-Umsätze über die Transaction Search (#1512): nur dieser Server fragt die nachgebaute PayPal-API auf PAYPAL_PORT
  "paypal-abruf": 38,
  // Stripe (#1280): nur dieser Server fragt die nachgebaute Stripe-API auf STRIPE_PORT
  "stripe-abruf": 40,
  // Abschnitte von belege-steuern, jeder aus dem Abzug nach dessen Einrichtung (ABZUG_AUS)
  "belege-steuern-belege": 42,
  "belege-steuern-erklaerungen": 43,
  "belege-steuern-bank": 44,
  "belege-steuern-einstellungen": 45,
  // Abschnitte von rechnungen, ebenso aus dem Abzug nach dessen Einrichtung
  "rechnungen-kontakte": 46,
  "rechnungen-artikel": 47,
  "rechnungen-kasse": 48,
  "rechnungen-angebote": 49,
  // Warteschlange der KI-Auslesung (#1735): nur dieser Server liest Belege mit dem nachgebauten Dienst auf KI_PORT aus
  "ki-warteschlange": 50,
  // Amazon Datenabruf (#1947): nur dieser Server fragt die nachgebaute SP-API auf AMAZON_PORT; 53, weil KI_PORT belegt
  "amazon-abruf": 53,
  // 52 gehört der nachgebauten Amazon-API; der Abschlussserver muss auch im gemeinsamen lokalen Lauf getrennt bleiben.
  abschlusskontrollen: 54,
  // Steuersatz am Eingangsbeleg (#696), Abschnitt von belege-steuern
  "belege-steuern-steuersatz": 55,
  "vivid-abruf": 56,
  // 57 gehört der nachgebauten Vivid-API.
  gesellschafterbeschluss: 58,
  "ebay-abruf": 59,
  // Konten wählen beim Verbinden über Enable Banking (#2168): nur dieser Server fragt die nachgebaute API auf EB_KONTENWAHL_PORT
  "eb-kontenwahl": 61,
  // 60 und 62 gehören den nachgebauten eBay- und Enable-Banking-APIs.
  ek: 63,
  // Umsätze von Hand (#1867): eintragen, Fundstelle nachtragen, stornieren
  "bank-von-hand": 64,
  // Rückfrage beim Verlassen von Editor und Kontaktformular (#2550), Abschnitt von rechnungen
  "rechnungen-verlassen": 65,
  // Ort zur deutschen PLZ vorschlagen (#2393): das Kontaktformular, ohne Aufruf nach außen
  "kontakte-ort": 66,
  // Positionen eines Belegs am Handy (#1975): Knöpfe, Blatt und Zustände, Abschnitt von belege-steuern
  "belege-steuern-handy": 67,
  // Übermittlung an ELSTER im Hintergrund (#1300): nur dieser Server hat ein langsames simuliertes ERiC
  "elster-hintergrund": 68,
  // Rechnung nach § 19 UStG nach dem Wechsel zur Regelbesteuerung (#2014): Kleinunternehmer ausschalten geht nur in einer eigenen Firma
  "kleinunternehmer-wechsel": 69,
  // Überzahlung eines Kunden und ihre Rückzahlung (#2333)
  ueberzahlung: 70,
  // Geprüfter Bilanzbeginn für Einzelunternehmen (#418), ohne Daten der übrigen Durchläufe.
  gewinnermittlung: 71,
  // Konto eines verbundenen App Stores oder von Google Play (#2900): Status, Hinweis und Knopf zur Store-Verbindung
  "bank-store": 72,
  "rechnungen-positionen": 73,
  // Mehrere Betriebe eines Einzelunternehmers (#484): Rechtsform und Betriebe sind ab der ersten Buchung Sache der Firma, deshalb eigene Firma
  betriebe: 74,
  // Abschnitte aus belege-steuern-belege, belege-steuern-bank, rechnungen-angebote und gmbh,
  // damit keiner allein seinen Teil bestimmt (e2e/dauern.ts)
  "belege-steuern-positionen": 75,
  "belege-steuern-vorsteuer": 76,
  "belege-steuern-anlagen": 77,
  "rechnungen-abrechnung": 78,
  "gmbh-geschaeftsbrief": 79,
  "gmbh-lohn": 80,
  "belege-steuern-fremdwaehrung": 81,
  // Rechnung mit Umsatzsteuer nach dem Wechsel zum Kleinunternehmer (#2938): einschalten geht nur in einer eigenen Firma ohne Buchung
  "regel-vor-kleinunternehmer": 82,
  // Der Betrieb in der leeren Datenbank, Schritt für Schritt über die Oberfläche (app.spec.ts); „mit-daten“ braucht ihn nicht
  ablauf: 83,
  // Abschnitte aus rechnungen-abrechnung: Neben anderen Abschnitten brauchte er bis 405 s (e2e/dauern.ts)
  "rechnungen-speichern": 84,
  "rechnungen-editor": 85,
  // Abschnitte von ablauf, jeder aus dem Abzug nach der Prüfung der Buchungen: unter Last brauchte ablauf allein bis 390 s
  "ablauf-umzug": 86,
  "ablauf-dauerbeleg": 87,
  "ablauf-kette": 88,
  // Gestaltung der Belege (#113), nach Thema geteilt: Die Tests einer Datei laufen nacheinander, weil sie dasselbe
  // Standardprofil ändern; mit eigener Firma laufen die Dateien nebeneinander (e2e/gestaltung.ts)
  "gestaltung-farbe": 89,
  "gestaltung-schrift": 90,
  "gestaltung-fusszeile": 91,
  "gestaltung-briefpapier": 92,
  // Abschnitt von gmbh wie gmbh-geschaeftsbrief; 93 und 94 gehören langsame-anfrage und beenden
  "gmbh-abschluss": 95,
  // Auswahl-Tests aus steuerbefreiung getrennt, damit beide deutlich unter 240 s bleiben (e2e/dauern.ts)
  "steuerbefreiung-auswahl": 96,
  // Abgang/Privatnutzung/Leasing/BWA aus belege-steuern-anlagen getrennt, damit beide unter 240 s bleiben (e2e/dauern.ts)
  "belege-steuern-anlagen-nutzung": 97,
} as const;
export type Durchlauf = keyof typeof DURCHLAEUFE;

/**
 * Abschnitte eines Durchlaufs (#1742): Der Durchlauf links beginnt mit einer Kopie der Datenbank, die der rechts nach
 * seiner Einrichtung gesichert hat (e2e/abzug.ts), mit eigenem Server, damit die Abschnitte parallel laufen, ohne sich
 * Daten zu teilen. Playwright startet ihn erst nach dem rechts (dependencies in playwright.config.ts).
 */
export const ABZUG_AUS: Partial<Record<Durchlauf, Durchlauf>> = {
  "belege-steuern-belege": "belege-steuern",
  "belege-steuern-erklaerungen": "belege-steuern",
  "belege-steuern-bank": "belege-steuern",
  "belege-steuern-einstellungen": "belege-steuern",
  "belege-steuern-steuersatz": "belege-steuern",
  "belege-steuern-handy": "belege-steuern",
  "belege-steuern-positionen": "belege-steuern",
  "belege-steuern-vorsteuer": "belege-steuern",
  "belege-steuern-anlagen": "belege-steuern",
  "belege-steuern-anlagen-nutzung": "belege-steuern",
  "belege-steuern-fremdwaehrung": "belege-steuern",
  "rechnungen-kontakte": "rechnungen",
  "rechnungen-artikel": "rechnungen",
  "rechnungen-kasse": "rechnungen",
  "rechnungen-angebote": "rechnungen",
  "rechnungen-verlassen": "rechnungen",
  "rechnungen-positionen": "rechnungen",
  "rechnungen-abrechnung": "rechnungen",
  "rechnungen-speichern": "rechnungen",
  "rechnungen-editor": "rechnungen",
  "gmbh-geschaeftsbrief": "gmbh",
  "gmbh-abschluss": "gmbh",
  "gmbh-lohn": "gmbh",
  "ablauf-umzug": "ablauf",
  "ablauf-dauerbeleg": "ablauf",
  "ablauf-kette": "ablauf",
};

/** Die Spec eines Durchlaufs; „ablauf“ heißt app.spec.ts */
export const specDatei = (durchlauf: Durchlauf) => (durchlauf === "ablauf" ? "app.spec.ts" : `${durchlauf}.spec.ts`);

/** Projekte in playwright.config.ts, die den Hauptserver auf PORT nutzen; „mit-daten“ in drei Gruppen (MIT_DATEN) */
export const HAUPTPROJEKTE = ["grundbestand", "mit-daten", "mit-daten-2", "mit-daten-3", "handy-webkit", "ohne-daten"] as const;
export type Projekt = (typeof HAUPTPROJEKTE)[number] | Durchlauf;

/** Die Gruppen, die nach „grundbestand“ mit dessen Daten und Sitzung laufen; jede in einem eigenen CI-Teil */
export const MIT_DATEN = ["mit-daten", "mit-daten-2", "mit-daten-3"] as const satisfies readonly Projekt[];

/**
 * Die Dateien, die nach „grundbestand“ mit dessen Daten und Sitzung laufen. e2e/zuschnitt.ts verteilt sie nach ihrer
 * gemessenen Dauer auf die Gruppen in MIT_DATEN; eine neue Datei gehört hierher, wenn sie den Grundbestand liest.
 */
export const MIT_DATEN_DATEIEN = [
  "ankerziele.spec.ts",
  "anmelden.spec.ts",
  "anmeldestatus.spec.ts",
  "archiv-seitenansicht.spec.ts",
  "auswahl-blatt.spec.ts",
  "auswahl-dialog.spec.ts",
  "bank-sortierung.spec.ts",
  "bankverbindungen.spec.ts",
  "barrierefreiheit.spec.ts",
  "basiszinssatz.spec.ts",
  "befehlspalette.spec.ts",
  "beleg-wort.spec.ts",
  "belegliste-schnellaktionen.spec.ts",
  "belegvorschau.spec.ts",
  "bestaetigung.spec.ts",
  "bwa.spec.ts",
  "csp.spec.ts",
  "dateiauswahl.spec.ts",
  "datumsfelder.spec.ts",
  "einstellungen-export.spec.ts",
  "firmenname.spec.ts",
  "formularhinweise.spec.ts",
  "fundstellen.spec.ts",
  "handy-felder.spec.ts",
  "karten-handy.spec.ts",
  "knopfreihenfolge.spec.ts",
  "kontakt-umsatzsteuer.spec.ts",
  "kopfzeile.spec.ts",
  "layouts.spec.ts",
  "liquiditaet.spec.ts",
  "listen-zeitraum.spec.ts",
  "nav-einfahrbar.spec.ts",
  "platzhalter.spec.ts",
  "rechtsform.spec.ts",
  "seiten.spec.ts",
  "seitenansicht.spec.ts",
  "seitenwechsel.spec.ts",
  "serie-abschnitte.spec.ts",
  "status-anordnung.spec.ts",
  "steuerberatung.spec.ts",
  "theme-picker.spec.ts",
  "verfahrensdokumentation.spec.ts",
  "vorschau.spec.ts",
  "webhooks.spec.ts",
  "zahlungsziel-vorlagen.spec.ts",
  "zz-doku-screenshots.spec.ts",
];

/**
 * E2E-Teile mit Namen für den Nacht- und Release-Workflow (ci-voll.yml) sowie gezielte PR-Filter (e2e-webkit):
 * starten nur den Hauptserver statt aller Durchläufe. Die übrigen Teile schneidet e2e/zuschnitt.ts zu. „barrierefreiheit-voll“ nimmt auch screenshots.yml für die
 * Bilder der Doku (e2e-teile.test.ts).
 */
export const NACHTLAUF_TEILE = {
  "barrierefreiheit-voll": ["grundbestand", "mit-daten"],
  "handy-webkit": ["grundbestand", "handy-webkit"],
} as const satisfies Record<string, readonly Projekt[]>;
export type NachtlaufTeil = keyof typeof NACHTLAUF_TEILE;

/**
 * Die Werte von `--project` im Aufruf von Playwright, wie Playwright sie liest (`--project=a`, `--project a b`, mehrfach);
 * ohne `--project` undefined. Damit startet playwright.config.ts nur die Server der gewählten Projekte, nicht alle Durchläufe.
 * Im UI-Modus (`--ui`, `--ui-host`, `--ui-port`) ist `--project` nur die erste Auswahl, dort lassen sich alle Projekte starten:
 * dann ebenfalls undefined.
 */
export function projekteAusAufruf(argv: readonly string[] = process.argv): string[] | undefined {
  if (argv.some((arg) => /^--ui(?:-host|-port)?(?:=|$)/.test(arg))) return undefined;
  const namen = argv.flatMap((arg, i) => {
    if (arg.startsWith("--project=")) return [arg.slice("--project=".length)];
    if (arg !== "--project") return [];
    const naechsteOption = argv.findIndex((weiter, j) => j > i && weiter.startsWith("-"));
    return argv.slice(i + 1, naechsteOption === -1 ? undefined : naechsteOption);
  });
  return namen.length > 0 ? namen : undefined;
}

/**
 * Die Projekte, deren Name auf eines der `muster` passt, samt ihren Abhängigkeiten. Wie Playwright (filterProjects in
 * playwright/lib/runner): ohne Groß- und Kleinschreibung, `*` als Platzhalter.
 */
export function mitAbhaengigkeiten(projekte: readonly { name: string; dependencies?: readonly string[] }[], muster: readonly string[]): Set<string> {
  const ausdruecke = muster.map(
    (wert) =>
      new RegExp(
        `^${wert
          .toLocaleLowerCase()
          .split("*")
          .map((teil) => teil.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join(".*")}$`,
      ),
  );
  const gewaehlt = new Set<string>();
  const hinzu = (name: string) => {
    if (gewaehlt.has(name)) return;
    gewaehlt.add(name);
    for (const abhaengig of projekte.find((projekt) => projekt.name === name)?.dependencies ?? []) hinzu(abhaengig);
  };
  for (const { name } of projekte) if (ausdruecke.some((ausdruck) => ausdruck.test(name.toLocaleLowerCase()))) hinzu(name);
  return gewaehlt;
}

/** Der Server mit langsamer Datenbank in langsame-anfrage.spec.ts */
export const LANGSAME_ANFRAGE_PORT = PORT + 93;

/** Der Server, den beenden.spec.ts beendet */
export const BEENDEN_PORT = PORT + 94;

/** Die nachgebaute Enable-Banking-API in belege-steuern-einstellungen.spec.ts */
export const ENABLE_BANKING_PORT = PORT + 9;

/** Nachgebaute FinTS-Bank in fints-abruf.spec.ts (@haben/import/fints-testbank) */
export const FINTS_BANK_PORT = PORT + 31;

/** Nachgebaute Etsy-API mit Anmeldung in etsy-abruf.spec.ts (ETSY_API_URL, ETSY_TOKEN_URL, ETSY_AUTH_URL) */
export const ETSY_PORT = PORT + 33;

/** Nachgebaute Stripe-API in stripe-abruf.spec.ts (STRIPE_API_URL) */
export const STRIPE_PORT = PORT + 41;

/**
 * Nachgebauter Dienst des BZSt für die Bestätigung von USt-IdNrn. in belege-steuern-erklaerungen.spec.ts (EVATR_API_URL, #1385); jeder
 * Server zeigt dorthin, damit kein Test das echte BZSt fragt
 */
export const EVATR_PORT = PORT + 34;

/** Nachgebaute Transaction Search von PayPal in paypal-abruf.spec.ts (PAYPAL_API_URL) */
export const PAYPAL_PORT = PORT + 39;

/** Nachgebaute Vivid-API in vivid-abruf.spec.ts (VIVID_API_URL) */
export const VIVID_PORT = PORT + 57;

/** Nachgebauter OpenAI-kompatibler KI-Dienst in ki-warteschlange.spec.ts (EXTRACTION_BASE_URL) */
export const KI_PORT = PORT + 51;

/** Nachgebaute SP-API von Amazon mit LWA in amazon-abruf.spec.ts (AMAZON_SP_API_URL, AMAZON_LWA_TOKEN_URL) */
export const AMAZON_PORT = PORT + 52;

/** Platzhalter für FINTS_PRODUKT_ID im Durchlauf „fints-abruf“; eine echte Registrierungsnummer steht nie im Repository */
export const FINTS_PRODUKT_E2E = "HABENE2ETESTPRODUKT";

/** Nachgebaute Paketquelle für eigene Layouts in layouts.spec.ts (LAYOUTS_PACKAGES_URL) */
export const LAYOUT_PAKETE_PORT = PORT + 10;

/** Nachgebaute sevDesk-API in sevdesk-anlagen.spec.ts (SEVDESK_API_URL) */
export const SEVDESK_PORT = PORT + 20;

/** Zweiter Server in firmen.spec.ts auf derselben Datenbank, mit so vielen Firmen, dass der Wechsler ein Suchfeld hat */
export const FIRMEN_VIELE_PORT = PORT + 15;

export const portFuer = (durchlauf?: Durchlauf) => PORT + (durchlauf ? DURCHLAEUFE[durchlauf] : 0);

/** Neben der E2E-Datenbank, Name endet wie verlangt auf „e2e“: haben_e2e → haben_gmbh_e2e */
export const databaseUrlFuer = (durchlauf?: Durchlauf, basis = databaseUrl) =>
  durchlauf ? basis.replace(/e2e(\?.*)?$/i, `${durchlauf.replace(/-/g, "_")}_e2e$1`) : basis;

/** Echte Server nutzen optional die App-Anmeldung; direkte SQL-Fixtures behalten databaseUrlFuer. */
export function appDatabaseUrlFuer(durchlauf?: Durchlauf, server: string = durchlauf ?? "haupt") {
  if (!process.env.E2E_APP_DATABASE_URL) return databaseUrlFuer(durchlauf);
  const url = new URL(databaseUrlFuer(durchlauf, process.env.E2E_APP_DATABASE_URL));
  // Die Identitätsprobe unterscheidet den Hauptserver von den zusätzlichen Servern gegen dieselbe Datenbank.
  url.searchParams.set("application_name", `haben-e2e-${server}`);
  return url.toString();
}

/** Die anderen Firmen im Durchlauf „firmen“ (#504); ihre Instanzen muss es nicht geben. Der zweite Name ist lang und ohne Trennstelle */
export const ANDERE_FIRMEN = [
  { name: "Werkstatt Süd", url: "https://werkstatt.example.de" },
  { name: "Gebäudereinigungsgesellschaft Nordfriesland", url: "https://reinigung.example.de" },
];

/** HABEN_BETREIBER_* im Durchlauf „firmen“ (#949): eine gehostete Instanz mit Name und den drei Links des Betreibers */
export const BETREIBER = {
  name: "Muster Hosting",
  support: "https://hilfe.muster-hosting.example/support",
  impressum: "https://muster-hosting.example/impressum",
  datenschutz: "https://muster-hosting.example/datenschutz",
};

/** HABEN_FIRMEN für einen Server unter `eigene`: er selbst als „Studio Nord“ und die anderen */
export const habenFirmen = (eigene: string, andere = ANDERE_FIRMEN) =>
  [{ name: "Studio Nord", url: eigene }, ...andere].map((firma) => `${firma.name}|${firma.url}`).join(";");

/** Nachgebaute eBay-API, neben dem eigenen Browserdurchlauf. */
export const EBAY_PORT = PORT + 60;

/** Nachgebaute Enable-Banking-API in eb-kontenwahl.spec.ts, mit Sitzungen und Umsätzen (ENABLE_BANKING_API_URL) */
export const EB_KONTENWAHL_PORT = PORT + 62;
