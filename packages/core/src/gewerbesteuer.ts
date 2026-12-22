import type { EuerLineKey } from "./euer.ts";
import type { BasisPoints, Cents, Prozent } from "./money.ts";
import { EXPENSE_CATEGORIES, type ExpenseCategory, type Kontenrahmen } from "./posting.ts";
import { abrunden, anteil, verlustabzug } from "./steuer-rechnen.ts";

/*
 * Gewerbesteuer aus dem Gewinn: Hinzurechnung nach § 8 Nr. 1 GewStG, Kürzungen, Verlustabzug nach § 10a GewStG, Abrunden,
 * Freibetrag, Messbetrag und Steuer. Die GmbH oder UG (koerperschaft.ts) rechnet ohne Freibetrag aus den Salden ihrer
 * Konten, die gewerbliche GbR (#2542) mit dem Freibetrag für Personengesellschaften aus den Zeilen ihrer EÜR.
 */

/** § 11 Abs. 2 GewStG */
export const GEWST_MESSZAHL: BasisPoints = 350;
/** § 8 Nr. 1 GewStG */
export const GEWST_HINZURECHNUNG_FREIBETRAG: Cents = 20_000_000;
export { VERLUST_SOCKEL } from "./steuer-rechnen.ts";
/**
 * Mindesthebesatz eines Erhebungszeitraums: Er gilt, wenn die Gemeinde keinen höheren bestimmt hat (§ 16 Abs. 4 Satz 2
 * GewStG). 280 % erstmals für 2027 (§ 36 Abs. 5b GewStG), davor 200 %. Geändert durch Art. 8 des Gesetzes vom
 * 29.06.2026 (BGBl. 2026 I Nr. 197); § 36 Abs. 5b verweist auf Art. 7, der aber das EStG ändert.
 */
export const mindestHebesatz = (year: number): Prozent => (year >= 2027 ? 280 : 200);

/** Größter Hebesatz, den Haben annimmt: kein gesetzlicher Höchstsatz, sondern eine Grenze gegen Tippfehler */
export const HOECHSTER_HEBESATZ: Prozent = 1500;

const VERLUST_QUOTE_GEWST: BasisPoints = 6000;

/**
 * Hinzurechnung nach § 8 Nr. 1 GewStG: Anteil je Kontengruppe in Basispunkten. Zinsen voll (a), Renten und dauernde
 * Lasten voll (b), Miete und Leasing beweglicher Wirtschaftsgüter 20 % (d), unbeweglicher 50 % (e), zeitlich befristete
 * Überlassung von Rechten 25 % (f). Für Elektrofahrzeuge, begünstigte Hybridelektrofahrzeuge und Fahrräder gilt nur die
 * Hälfte von 20 % (d Satz 2); ob ein Vertrag dazu gehört, entscheidet, wer auf das Konto bucht.
 *
 * Die Konten tragen im DATEV-Kontenrahmen 2026 (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175) das Kennzeichen G; die Gruppen
 * sind in beiden Kontenrahmen gleich groß (koerperschaft.test.ts). Das G bildet nur die Programmverbindung ab, nicht den
 * steuerlichen Ursprung (Fußnote 4 und „Erläuterungen zur Kennzeichnung“). Gewinnmindernde AO-Zinsen zählen nach
 * Ländererlassen vom 02.07.2012, BStBl I S. 654, Rz. 24a. Damnum und Disagio zählen nach R 8.1 Abs. 1 Satz 4 GewStR.
 * Eigenständige Erstattungszinsen sind Betriebseinnahmen (BFH IV R 16/23, Rz. 21). Auch nicht abziehbare Zinsen,
 * Vergütungen an Mitunternehmer und Aufwendungen nach §§ 3 Nr. 40, 3c EStG bzw. § 8b KStG (etwa 2115, 2116 / 7350,
 * 7351, Fußnote 9) gehören nicht in diese Gruppe.
 *
 * Zinsen und Miete an Gesellschafter tragen nur das Kennzeichen K, kein G (die Gewerbesteuer der Körperschaften rechnet
 * DATEV im Programm Körperschaftsteuer, „Erläuterungen zur Kennzeichnung“). Sie gehören trotzdem dazu: § 8 Nr. 1 a, d und e
 * fragt nicht, wer Gläubiger oder Vermieter ist, und die Ausnahme für Mitunternehmer gibt es bei der GmbH nicht (#1346).
 *
 * Jeder Eintrag ist ein Bereich: das Standardkonto und die Unterkonten bis vor das nächste im Kontenrahmen gedruckte Konto
 * („Die Kennzeichnung ‚G‘ und ‚K‘ an Standardkonten umfasst … auch die nachfolgenden Konten bis zum nächsten standardmäßig
 * belegten Konto“, „Erläuterungen zur Kennzeichnung“), etwa 4570-4574 bis vor 4575 (#1348). Mit R reservierte Nummern sind
 * nicht belegt und beenden keinen Bereich (SKR03 2130-39 hinter 2129, der reservierte Bereich trägt selbst G K). SKR04 7399 bleibt allein: Danach beginnen die
 * sonstigen betrieblichen Erträge, das nächste Konto ist 7451.
 */
export type HinzurechnungArt = "zinsen" | "renten" | "stilleGesellschafter" | "beweglich" | "elektro" | "unbeweglich" | "rechte";
const HINZURECHNUNG: Record<Kontenrahmen, readonly [art: HinzurechnungArt, bereiche: readonly string[], anteil: BasisPoints, text: string][]> = {
  SKR03: [
    // Mit den Zinsen zur Finanzierung des Anlagevermögens aus dem Darlehen (darlehen.ts), an verbundene Unternehmen,
    // auf Kontokorrentkonten und für Gebäude, für Gesellschafterdarlehen (2114) und an Gesellschafter mit mehr als 25 % (2117)
    [
      "zinsen",
      ["2100-2101", "2107", "2109", "2110", "2111-2112", "2114", "2117", "2118", "2119", "2120-2122", "2123", "2124", "2125", "2126", "2129-2139"],
      10_000,
      "Zinsen (§ 8 Nr. 1 a)",
    ],
    ["renten", ["2127"], 10_000, "Renten und dauernde Lasten (§ 8 Nr. 1 b)"],
    ["stilleGesellschafter", ["2493"], 10_000, "Gewinn- und Verlustanteile stiller Gesellschafter (§ 8 Nr. 1 c)"],
    // Mit Mietleasing für technische Anlagen und Maschinen (4810) und Betriebs- und Geschäftsausstattung (4965); Miete,
    // Pacht und Lizenzen auch als Fremdleistungen (3170, 3175, 3180); Miete und Pacht an Gesellschafter (4958)
    [
      "beweglich",
      ["3170-3174", "4570-4574", "4810-4814", "4958", "4960", "4961-4962", "4963", "4965-4968"],
      2000,
      "Miete, Pacht und Leasing beweglicher Wirtschaftsgüter (§ 8 Nr. 1 d)",
    ],
    ["elektro", ["4575-4579"], 1000, "Miete und Leasing für Elektrofahrzeuge und Fahrräder (§ 8 Nr. 1 d Satz 2)"],
    // Mit Miete und Pacht an Gesellschafter (4222) und Garagenmiete; 4219 (Vergütungen an Mitunternehmer) beendet 4215-4218
    [
      "unbeweglich",
      ["3175-3179", "4210", "4211", "4215-4218", "4220-4221", "4222-4227", "4550-4559"],
      5000,
      "Miete, Pacht und Leasing unbeweglicher Wirtschaftsgüter (§ 8 Nr. 1 e)",
    ],
    ["rechte", ["3180-3184", "4964"], 2500, "Überlassung von Rechten (§ 8 Nr. 1 f)"],
  ],
  SKR04: [
    [
      "zinsen",
      ["7300-7301", "7305", "7309", "7310", "7311-7312", "7316", "7317", "7318", "7319", "7320-7322", "7323", "7324", "7325", "7326", "7329"],
      10_000,
      "Zinsen (§ 8 Nr. 1 a)",
    ],
    ["renten", ["7327"], 10_000, "Renten und dauernde Lasten (§ 8 Nr. 1 b)"],
    ["stilleGesellschafter", ["7399"], 10_000, "Gewinn- und Verlustanteile stiller Gesellschafter (§ 8 Nr. 1 c)"],
    [
      "beweglich",
      ["5970-5974", "6498-6499", "6560-6564", "6833", "6835", "6836", "6838-6839", "6840-6844"],
      2000,
      "Miete, Pacht und Leasing beweglicher Wirtschaftsgüter (§ 8 Nr. 1 d)",
    ],
    ["elektro", ["6565-6569"], 1000, "Miete und Leasing für Elektrofahrzeuge und Fahrräder (§ 8 Nr. 1 d Satz 2)"],
    [
      "unbeweglich",
      ["5975-5979", "6310-6311", "6313", "6315", "6316", "6317", "6550-6559"],
      5000,
      "Miete, Pacht und Leasing unbeweglicher Wirtschaftsgüter (§ 8 Nr. 1 e)",
    ],
    ["rechte", ["5980-5984", "6837"], 2500, "Überlassung von Rechten (§ 8 Nr. 1 f)"],
  ],
};

/** Die Nummern eines Bereichs „4570-4574“ oder eines einzelnen Kontos, vierstellig */
function nummernIm(bereich: string): string[] {
  const [von, bis = von] = bereich.split("-").map(Number) as [number, number?];
  return Array.from({ length: bis - von + 1 }, (_, i) => String(von + i).padStart(4, "0"));
}

/** Standardkonto und Gruppe je Nummer der Hinzurechnung, Unterkonten eingeschlossen */
const ZUORDNUNG: Record<Kontenrahmen, ReadonlyMap<string, { art: HinzurechnungArt; standardkonto: string }>> = {
  SKR03: zuordnungAus(HINZURECHNUNG.SKR03),
  SKR04: zuordnungAus(HINZURECHNUNG.SKR04),
};

function zuordnungAus(gruppen: (typeof HINZURECHNUNG)[Kontenrahmen]) {
  const map = new Map<string, { art: HinzurechnungArt; standardkonto: string }>();
  for (const [art, bereiche] of gruppen) {
    for (const bereich of bereiche) for (const nummer of nummernIm(bereich)) map.set(nummer, { art, standardkonto: bereich.slice(0, 4) });
  }
  return map;
}

/** Gruppe der Hinzurechnung, zu der eine Kontonummer nach dem Kontenrahmen gehört, auch als Unterkonto; undefined außerhalb */
export function hinzurechnungArt(kontenrahmen: Kontenrahmen, account: string): HinzurechnungArt | undefined {
  return ZUORDNUNG[kontenrahmen].get(account)?.art;
}

/** Standardkonto der Hinzurechnung, zu dessen Bereich eine Nummer gehört (4571 → 4570); undefined außerhalb */
export function hinzurechnungStandardkonto(kontenrahmen: Kontenrahmen, account: string): string | undefined {
  return ZUORDNUNG[kontenrahmen].get(account)?.standardkonto;
}

/** Beschreibung einer Gruppe, etwa „Zinsen (§ 8 Nr. 1 a)“ */
export function hinzurechnungText(kontenrahmen: Kontenrahmen, art: HinzurechnungArt): string {
  return HINZURECHNUNG[kontenrahmen].find(([a]) => a === art)?.[3] ?? art;
}

/**
 * § 8 Nr. 1 Buchst. d Satz 2 GewStG gilt nur für Verträge, die nach dem 31.12.2019 abgeschlossen worden sind, und
 * letztmals für den Erhebungszeitraum 2030 (§ 36 Abs. 4 Sätze 1 und 3 GewStG)
 */
const ELEKTRO_AB = 2020;
const ELEKTRO_BIS = 2030;

/** Die Gruppen eines Jahres; vor 2020 und nach 2030 zählt das Leasing für Elektrofahrzeuge und Fahrräder zum übrigen beweglichen */
function hinzurechnungGruppen(kontenrahmen: Kontenrahmen, year: number) {
  const gruppen = HINZURECHNUNG[kontenrahmen];
  return year >= ELEKTRO_AB && year <= ELEKTRO_BIS ? gruppen : gruppen.filter(([art]) => art !== "elektro");
}

const artImJahr = (art: HinzurechnungArt, year: number): HinzurechnungArt =>
  art === "elektro" && (year < ELEKTRO_AB || year > ELEKTRO_BIS) ? "beweglich" : art;

/** Alle Nummern der Hinzurechnung je Kontenrahmen und Gruppe, Unterkonten eingeschlossen; eigene Sachkonten (#270) dürfen sie nur unter einer Kategorie derselben Gruppe belegen */
export const GEWST_HINZURECHNUNG_KONTEN: Record<Kontenrahmen, Record<string, readonly string[]>> = {
  SKR03: Object.fromEntries(HINZURECHNUNG.SKR03.map(([art, bereiche]) => [art, bereiche.flatMap(nummernIm)])),
  SKR04: Object.fromEntries(HINZURECHNUNG.SKR04.map(([art, bereiche]) => [art, bereiche.flatMap(nummernIm)])),
};

/** Die Standardkonten der Hinzurechnung je Kontenrahmen und Gruppe, ohne Unterkonten */
export const GEWST_HINZURECHNUNG_STANDARDKONTEN: Record<Kontenrahmen, Record<string, readonly string[]>> = {
  SKR03: Object.fromEntries(HINZURECHNUNG.SKR03.map(([art, bereiche]) => [art, bereiche.map((b) => b.slice(0, 4))])),
  SKR04: Object.fromEntries(HINZURECHNUNG.SKR04.map(([art, bereiche]) => [art, bereiche.map((b) => b.slice(0, 4))])),
};

/** Freibetrag für natürliche Personen und Personengesellschaften, höchstens der abgerundete Gewerbeertrag (§ 11 Abs. 1 Satz 3 Nr. 1 GewStG) */
export const GEWST_FREIBETRAG_PERSONENGESELLSCHAFT: Cents = 2_450_000;

/** Hinzurechnung je Gruppe: Aufwand in voller Höhe (brutto), Anteil daraus in Basispunkten und der Betrag */
export interface GewstHinzurechnung {
  art: HinzurechnungArt;
  text: string;
  brutto: Cents;
  anteil: BasisPoints;
  betrag: Cents;
  /** GbR: aus der Gruppe genommene Sondervergütungen (#2542), nur wenn welche abgezogen sind */
  ohneSonderverguetungen?: Cents;
}

function gruppe(art: HinzurechnungArt, text: string, brutto: Cents, quote: BasisPoints): GewstHinzurechnung {
  return { art, text, brutto, anteil: quote, betrag: anteil(brutto, quote) };
}

/**
 * Hinzurechnung aus den Salden der Konten (Soll − Haben, nur das Jahr), für die GmbH oder UG. `konto` ist bei einem eigenen
 * Sachkonto (#270) die gebuchte Nummer, `account` das Konto der Elternkategorie: Gezählt wird nach der gebuchten Nummer, wenn
 * sie im Kontenrahmen zu einer Gruppe gehört, denn so liest die Steuerberatung sie im DATEV-Export; sonst nach der
 * Elternkategorie (#1348).
 */
export function hinzurechnungAusSalden(
  kontenrahmen: Kontenrahmen,
  year: number,
  salden: readonly { account: string; saldo: Cents; konto?: string }[],
): GewstHinzurechnung[] {
  const jeArt = new Map<HinzurechnungArt, Cents>();
  for (const s of salden) {
    const art = (s.konto === undefined ? undefined : hinzurechnungArt(kontenrahmen, s.konto)) ?? hinzurechnungArt(kontenrahmen, s.account);
    if (art) jeArt.set(artImJahr(art, year), (jeArt.get(artImJahr(art, year)) ?? 0) + s.saldo);
  }
  return hinzurechnungGruppen(kontenrahmen, year)
    .map(([art, , quote, text]) => {
      // BFH I R 4/14: steuerlich wirksame Verlustanteile des typisch Stillen mindern die Summe der Finanzierungsanteile.
      const saldo = jeArt.get(art) ?? 0;
      return gruppe(art, text, art === "stilleGesellschafter" ? saldo : Math.max(0, saldo), quote);
    })
    .filter((z) => z.betrag !== 0);
}

/**
 * Hinzurechnung aus den Ausgaben der EÜR (abgeflossen im Jahr, § 11 Abs. 2 EStG), für die gewerbliche GbR: Eine Kategorie
 * zählt in der Gruppe, in der ihr Konto steht, die Schuldzinsen der EÜR bei den Zinsen. Die EÜR-Zeilen der Schuldzinsen
 * enthalten auch Kreditprovisionen und Verwaltungskostenbeiträge (2141 bzw. 7355, darlehen.ts); wie bei der GmbH zählen sie
 * nicht, `darlehensgebuehren` nimmt sie heraus. R 8.1 Abs. 1 Satz 9 GewStR: Geldbeschaffungskosten und laufende
 * Verwaltungskosten sind keine Entgelte für Schulden; laufende Provisionen neben den Zinsen wären es nach Satz 5 in der
 * Regel, das Konto trennt beides nicht. Renten, dauernde Lasten und Anteile stiller Gesellschafter haben in der EÜR von
 * Haben keine Zeile und fehlen. Leasing für Elektrofahrzeuge und
 * Fahrräder hat keine eigene Kategorie; es zählt mit „Kfz: Leasing“ beim übrigen beweglichen. `sonderzinsen`: Zinsen, die
 * Gesellschafter als Sonderbetriebsausgabe tragen (#2541); sie mindern den Gewinn aus Gewerbebetrieb und zählen voll zu den
 * Zinsen.
 *
 * `sonderverguetungen`: je Gruppe die als Sondervergütung erfassten Zahlungen der GbR an Gesellschafter (#2541). Sie stehen
 * in der EÜR als Ausgabe, nach § 15 Abs. 1 Satz 1 Nr. 2 EStG aber wieder im Gewinn aus Gewerbebetrieb, sind also nicht
 * „bei der Ermittlung des Gewinns abgesetzt“ (§ 8 GewStG, Einleitung) und gehen aus ihrer Gruppe heraus, höchstens bis
 * die Gruppe 0 ist. Die Konten für Zahlungen an Gesellschafter (SKR03 2114, 2117, 4222, 4958) sind in der GbR nicht
 * bebuchbar (#2650), deshalb zählt die erfasste Sondervergütung, nicht das Konto.
 */
export function hinzurechnungAusEuer(
  kontenrahmen: Kontenrahmen,
  year: number,
  ausgaben: readonly { key: EuerLineKey; amount: Cents }[],
  darlehensgebuehren: Cents = 0,
  sonderzinsen: Cents = 0,
  sonderverguetungen: Partial<Record<HinzurechnungArt, Cents>> = {},
  // Abgesetzte Zinsen für betriebliche Steuerschulden (GewStH 2024, Anhang 1 I Rn. 24a).
  steuerzinsen: Cents = 0,
): GewstHinzurechnung[] {
  const kontoDerZeile = (key: EuerLineKey) =>
    key.startsWith("ausgabe:") ? EXPENSE_CATEGORIES[key.slice("ausgabe:".length) as ExpenseCategory]?.[kontenrahmen] : undefined;
  const artDerZeile = (key: EuerLineKey) => {
    const art = hinzurechnungArt(kontenrahmen, kontoDerZeile(key) ?? "");
    return art && artImJahr(art, year);
  };
  return hinzurechnungGruppen(kontenrahmen, year)
    .map(([art, , quote, text]) => {
      const summe = ausgaben
        .filter((z) => (art === "zinsen" && (z.key === "schuldzinsen" || z.key === "schuldzinsenAnlage")) || artDerZeile(z.key) === art)
        .reduce((sum, z) => sum + z.amount, 0);
      const ohneGebuehren = Math.max(0, art === "zinsen" ? summe - darlehensgebuehren : summe);
      // Gedeckelt: Mehr als in der Gruppe steht, nimmt die Sondervergütung nicht heraus
      const ohneSonderverguetungen = Math.min(ohneGebuehren, sonderverguetungen[art] ?? 0);
      const brutto = ohneGebuehren - ohneSonderverguetungen;
      const z = gruppe(art, text, art === "zinsen" ? Math.max(0, brutto + sonderzinsen + steuerzinsen) : brutto, quote);
      return ohneSonderverguetungen > 0 ? { ...z, ohneSonderverguetungen } : z;
    })
    .filter((z) => z.betrag !== 0 || z.ohneSonderverguetungen);
}

export interface GewerbesteuerAngaben {
  /** Hebesatz der Gemeinde in Prozent, z. B. 400 */
  hebesatz: Prozent;
  /** Vortragsfähiger Gewerbeverlust zum 31.12. des Vorjahres laut Bescheid */
  verlustvortrag: Cents;
  /** Kürzungen nach § 9 GewStG, als Summe eingetragen */
  kuerzungen?: Cents;
}

export interface Gewerbesteuer {
  hinzurechnungen: GewstHinzurechnung[];
  /** Hinzurechnung nach § 8 Nr. 1 GewStG: ein Viertel der Summe über dem Freibetrag */
  hinzurechnung: Cents;
  kuerzungen: Cents;
  /** Gewinn + Hinzurechnung − Kürzungen, vor dem Verlustabzug */
  ertragVorVerlust: Cents;
  verlustabzug: Cents;
  /** Gewerbeertrag nach Abrunden auf volle 100 € und Freibetrag (§ 11 Abs. 1 Satz 3 GewStG) */
  gewerbeertrag: Cents;
  /** Abgezogener Freibetrag, höchstens der abgerundete Gewerbeertrag */
  freibetrag: Cents;
  messbetrag: Cents;
  gewst: Cents;
  verlustvortrag: Cents;
}

/** Gewerbesteuer aus dem Gewinn aus Gewerbebetrieb (§ 7 GewStG) und den Hinzurechnungen; `freibetrag` 0 für Kapitalgesellschaften */
export function gewerbesteuer(gewinn: Cents, hinzurechnungen: GewstHinzurechnung[], angaben: GewerbesteuerAngaben, freibetrag: Cents): Gewerbesteuer {
  const gewichtet = hinzurechnungen.reduce((sum, z) => sum + z.betrag, 0);
  // BFH I R 15/15: Der Freibetrag ist auf eine negative Summe nicht spiegelbildlich anzuwenden.
  const hinzurechnung = anteil(gewichtet < 0 ? gewichtet : Math.max(0, gewichtet - GEWST_HINZURECHNUNG_FREIBETRAG), 2500);
  const kuerzungen = angaben.kuerzungen ?? 0;
  const ertragVorVerlust = gewinn + hinzurechnung - kuerzungen;
  const verlustabzugGewst = verlustabzug(ertragVorVerlust, angaben.verlustvortrag, VERLUST_QUOTE_GEWST);
  const abgerundet = abrunden(ertragVorVerlust - verlustabzugGewst, 10_000);
  const abgezogen = Math.min(freibetrag, abgerundet);
  const gewerbeertrag = abgerundet - abgezogen;
  const messbetrag = anteil(gewerbeertrag, GEWST_MESSZAHL);
  return {
    hinzurechnungen,
    hinzurechnung,
    kuerzungen,
    ertragVorVerlust,
    verlustabzug: verlustabzugGewst,
    gewerbeertrag,
    freibetrag: abgezogen,
    messbetrag,
    gewst: Math.floor((messbetrag * angaben.hebesatz) / 100),
    verlustvortrag: angaben.verlustvortrag - verlustabzugGewst + Math.max(0, -ertragVorVerlust),
  };
}

/** Grund der Pflicht zur Gewerbesteuererklärung einer Personengesellschaft nach § 25 Abs. 1 GewStDV */
export type GewstErklaerungsgrund = "gewerbeertrag" | "fehlbetrag";

/**
 * Pflicht zur Erklärung einer Personengesellschaft nach § 25 Abs. 1 GewStDV: Nr. 1, wenn der Gewerbeertrag 24.500 €
 * übersteigt: der Gewerbeertrag nach § 7 Satz 1 GewStG, also Gewinn mit Hinzurechnungen und Kürzungen, vor Verlustabzug
 * (§ 10a GewStG kürzt erst den maßgebenden Gewerbeertrag), Abrunden und Freibetrag; Nr. 6, wenn zum Schluss des
 * Vorjahres ein vortragsfähiger Fehlbetrag gesondert festgestellt ist, hier der eingetragene Gewerbeverlust zum 31.12.
 * des Vorjahres. Nr. 7 (vom Finanzamt verlangt) kennt Haben nicht; Nr. 2 bis 5 bildet Haben nicht ab.
 */
export function gewstErklaerungsgruende(g: Gewerbesteuer, verlustvortragVorjahr: Cents): GewstErklaerungsgrund[] {
  const gruende: GewstErklaerungsgrund[] = [];
  if (g.ertragVorVerlust > GEWST_FREIBETRAG_PERSONENGESELLSCHAFT) gruende.push("gewerbeertrag");
  if (verlustvortragVorjahr > 0) gruende.push("fehlbetrag");
  return gruende;
}

/** Anteil am Gewerbesteuer-Messbetrag als Prozentsatz mit zwei Nachkommastellen, in Basispunkten (§ 35 Abs. 2 Satz 4 EStG) */
export const gewstAnteilProzent = (gewicht: number, summe: number): BasisPoints => Math.round((gewicht * 10_000) / summe);
