import type { Aufwandskategorie, PauschaleArt } from "@haben/core";
import type { EuerFigureKey } from "@haben/elster";

// Zuordnung der Kategorien und Pauschalen zu den Zeilen der Anlage EÜR; aus annual.ts ausgelagert, damit die Datei unter 400 Zeilen bleibt (#3374)

/**
 * Kategorie der Belege → Zeile der Anlage EÜR; Anlagen über die AfA, die Einfuhrumsatzsteuer als gezahlte Vorsteuer. Nicht
 * abziehbare Geschenke kommen nie als Zeile „ausgabe:…“ an: Die EÜR führt sie nur nachrichtlich (Zeile 62, Kz 164, #2474).
 */
export const EUER_CATEGORY_FIELDS: Record<Exclude<Aufwandskategorie, "geschenkeNichtAbziehbar">, EuerFigureKey> = {
  software: "edv",
  edv: "edv",
  // Anlage EÜR 2025: Erhaltungsaufwendungen (Zeile 48, Kz 225) und Miete/Pacht für Geschäftsräume (Zeile 39, Kz 150)
  reparatur: "erhaltung",
  miete: "miete",
  // § 4 Abs. 5 Satz 1 Nr. 6b EStG: die Aufwendungen für das häusliche Arbeitszimmer, Zeile 65 der Anlage EÜR 2025 (E6003101)
  arbeitszimmer: "arbeitszimmer",
  // Anlage EÜR 2025, Zeile 47 (Kz 222) „Miete/Leasing für bewegliche Wirtschaftsgüter (ohne Kfz)“ (#2363)
  geraeteMiete: "mieteLeasing",
  geraeteLeasing: "mieteLeasing",
  hardware: "gwg",
  telefon: "telekommunikation",
  internet: "telekommunikation",
  buero: "arbeitsmittel",
  literatur: "arbeitsmittel",
  porto: "arbeitsmittel",
  // Anlage EÜR 2025, Zeile 60 „Übrige unbeschränkt abziehbare Betriebsausgaben“
  betriebsbedarf: "uebrige",
  // Anlage EÜR 2026, Zeile 61 „Übrige unbeschränkt abziehbare Betriebsausgaben“ (E6004901, Zeile laut #2965): keine eigene
  // Zeile für Abfallbeseitigung (#3301)
  entsorgung: "uebrige",
  // Anlage EÜR 2026, Zeile 54 (Kz 227). Porto der Verwaltung bleibt bei den Arbeitsmitteln (Zeile 52).
  verpackung: "verpackungTransport",
  ausgangsfrachten: "verpackungTransport",
  fortbildung: "fortbildung",
  fahrtkosten: "kfzSonstige",
  uebernachtung: "reisekosten",
  werbung: "werbung",
  bewirtung: "bewirtung",
  geschenke: "geschenke",
  beratung: "beratung",
  buchfuehrung: "beratung",
  wareneinkauf: "waren",
  // Anlage EÜR: „Waren, Rohstoffe und Hilfsstoffe einschließlich der Nebenkosten“ (#3374)
  bezugsnebenkosten: "waren",
  // Zoll auf eingeführte Ware gehört zu den Nebenkosten der Ware (§ 255 Abs. 1 HGB, #3601)
  zoelle: "waren",
  fremdleistung: "fremdleistungen",
  geldverkehr: "uebrige",
  kfzBetrieb: "kfzSonstige",
  kfzVersicherung: "kfzSteuerVersicherung",
  kfzSteuer: "kfzSteuerVersicherung",
  kfzReparatur: "kfzSonstige",
  kfzLeasing: "kfzLeasing",
  // Zeile 70 „Sonstige tatsächliche Fahrtkosten ohne AfA und Zinsen“; eine Zeile „sonstige Kfz-Kosten“ gibt es nicht
  kfzSonstige: "kfzSonstige",
  versicherung: "beitraegeVersicherungen",
  beitraege: "beitraegeVersicherungen",
  // Zeile 30: Gehälter, Löhne und Versicherungsbeiträge für Arbeitnehmer (Anleitung zur Anlage EÜR 2025)
  berufsgenossenschaft: "personal",
  versorgungskassen: "personal",
  sonstiges: "uebrige",
};

/**
 * Pauschalen ohne Beleg: Homeoffice als Tagespauschale, Fahrten als Nutzungseinlage, Verpflegung als beschränkt abziehbar,
 * die Wege zur Betriebsstätte in der eigenen Zeile der Entfernungspauschale (Zeile 73 der Anlage EÜR 2025)
 */
export const PAUSCHALE_FIELDS: Record<PauschaleArt, EuerFigureKey> = {
  homeoffice: "tagespauschale",
  fahrt: "fahrtNutzungseinlage",
  verpflegung: "verpflegung",
  entfernung: "entfernungspauschale",
  // § 4 Abs. 5 Satz 1 Nr. 6b EStG: dieselbe Zeile wie der Beleganteil (E6003101), nicht die Tagespauschale
  arbeitszimmer: "arbeitszimmer",
};
