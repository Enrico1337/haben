/*
 * Kennung und Version der Einstellungsdatei (#488), ohne Datenbank, damit felder.test.ts sie liest. Die Version steigt,
 * wenn eine ältere Instanz die neue Datei nicht mehr richtig übernähme, etwa weil ein Feld dazukommt, das sie still
 * verwürfe; der Import muss Dateien älterer Versionen weiter lesen.
 */
export const SETTINGS_EXPORT_FORMAT = "haben-einstellungen";
// 2: Textbausteine mit „Standard für“, die Standard-Einleitungen sind keine Firmendaten mehr (#1494). Eine Datei der
// Version 1 liest der Import weiter, ihre Einleitungen werden zu Standard-Bausteinen (alteStandardEinleitungen).
// 3: Artikel mit arbeitskosten (§ 35a EStG, #712). Eine Datei der Version 1 oder 2 liest der Import weiter, ihre Artikel
// bekommen false (articleInputSchema).
// 4: Standard-Textbaustein je Mahnstufe statt „mahnung“ (#1678). Ein Standard „mahnung“ einer älteren Datei gilt danach
// für jede Stufe (alterMahnungsStandard in stammdaten/uebernahme.ts).
// 5: weitere Zahlungskonten und das bevorzugte Zahlungskonto am Kontakt (#1887). Eine ältere Datei hat keine; ihre Kontakte
// bekommen den Standard.
// 6: Adresszusatz am Kontakt (#914). Eine ältere Datei hat keinen; ihre Kontakte bekommen einen leeren (contactSchema).
// 7: Antwortadresse im E-Mail-Versand (#2045). Eine ältere Datei hat keine; übernommen wird eine leere (mailCommonSchema).
// 8: Mindestbestand der Liquiditätsvorschau in den Firmendaten (#1381). Eine ältere Datei hat keinen; die Firma bekommt
// keinen (firmaErgaenzen in stammdaten/uebernahme.ts).
// 9: Abweichende Postanschrift in den Firmendaten (#923). Eine ältere Datei hat keine; die Firma behält ihre, in einer
// neuen Instanz also keine (companySchema in stammdaten/company.ts).
// 10: Zahlungssatz und Schlusssatz in den Firmendaten (#1211). Eine ältere Datei hat keine; die Firma behält ihre, in einer
// neuen Instanz also die Vorgabe (companySchema in stammdaten/company.ts).
// 11: Schalter „Lohn in der Liquiditätsvorschau“ in den Firmendaten (#1381). Eine ältere Datei hat keinen; die Firma bekommt
// „automatisch“ (firmaErgaenzen in stammdaten/uebernahme.ts).
// 12: Englische Bezeichnung und Beschreibung der Artikel (#2150). Eine ältere Datei hat keine; die Artikel kommen ohne
// an (articleInputSchema in stammdaten/articles.ts).
// 13: WEEE-Reg.-Nr. in den Firmendaten. Eine ältere Datei hat keine; die Firma behält ihre, in einer neuen Instanz also
// keine (companySchema in stammdaten/company.ts).
// 14: Herkunft aus dem Umzug aus MOCO am Kontakt (mocoId). Eine ältere Datei hat keine; ihre Kontakte bekommen keine
// (kontaktZusatzSchema in stammdaten/uebernahme.ts).
// 15: eigene Schriften für eigene Layouts (#1376). Eine ältere Datei hat keine.
// 16: gespeicherte Lieferanschriften am Kontakt (#913). Eine ältere Datei hat keine; ihre Kontakte kommen ohne an
// (contactSchema in stammdaten/contact-input.ts, die Spalte hat die Vorgabe []).
// 17: benannte E-Mail-Vorlagen (#2501). Eine ältere Datei hat keine; die Instanz behält ihre (mailCommonSchema in
// mail/settings.ts, das Feld ist optional).
// 18: Nummernformat der Lieferscheine (#2479). Eine ältere Datei hat keines; die Firma behält ihres, in einer neuen Instanz
// also die Vorgabe (formateSchema in rechnungen/uebernahme.ts).
// 19: Kontaktwege am Kontakt (#912): E-Mail-Adressen, Telefonnummern und Webseiten mit Zweck. Eine ältere Datei hat sie
// nicht; ihre Kontakte bekommen die Adressen und Nummern aus email und telefon (kommunikationAusText in stammdaten/contacts.ts).
// 20: Tag, ab dem nach dem Kleinunternehmer die Regelbesteuerung gilt (#2772). Eine ältere Datei hat keinen; die Firma
// bekommt ohne Wechsel keinen (companySchema in stammdaten/company.ts, regelbesteuerungAbNach in packages/core).
// 21: Die Anrede der Mahnung steht in der Einleitung (#355). Die Standard-Einleitungen der Mahnstufen aus einer älteren
// Datei bekommen sie vorangestellt (textbausteineUebernehmen in stammdaten/uebernahme.ts).
// 22: Eigene Seiten mit Position und drei Zielen (#3242). Bis Version 21 stand nur openInNewTab in der Datei.
// 23: Anrede am Ansprechpartner (#3129). Eine ältere Datei hat keine; ihre Ansprechpartner bekommen eine leere
// (contactPersonInputSchema in stammdaten/contact-persons.ts, im Text des Belegs gilt dann „Guten Tag“).
// 24: bestätigtes Umsatzsteuer-Sondergebiet am Kontakt (#2392). Eine ältere Datei hat keine manuelle Gebietsangabe.
// 25: Herkunft aus dem Umzug aus Papierkram am Kontakt (papierkramId, #416). Eine ältere Datei hat keine; ihre Kontakte bekommen keine.
// 26: Schalter „Zahlungsverhalten einrechnen“ in der Liquiditätsvorschau (#2759). Eine ältere Datei hat keinen; die Firma
// bekommt die Vorgabe „an“ (firmaErgaenzen in stammdaten/uebernahme.ts).
// 27: Briefpapier kann als geprüftes PDF vorliegen; ältere Instanzen kennen nur PNG und JPEG.
// 28: Umsatzsteuer-Vorgabe am Kontakt (#2512). Eine ältere Datei hat keine; ihre Kontakte bekommen keine (contactSchema in
// stammdaten/contact-input.ts), neue Entwürfe nehmen dann die Vorgabe aus den Firmendaten.
// 29: Kennzeichen Sammelkontakt am Kontakt (isSammelkontakt, #3442). Eine ältere Datei hat keines; ihre Kontakte sind keine.
// 30: Beginn des Wirtschaftsjahres in den Firmendaten (#2881). Eine ältere Datei hat keinen; die Firma behält ihren, in einer
// neuen Instanz also Januar (companySchema in stammdaten/company.ts, wirtschaftsjahrBeginnNach in auswertungen/settings-guard.ts).
// 31: Referenz eines Dienstes am Kontakt (externalSource und externalId, #3500). Eine ältere Datei hat keine; ihre Kontakte bekommen keine.
// 32: Nummernformat der Auftragsbestätigungen und „Zähler läuft weiter“ für Auftragsbestätigungen und Lieferscheine
// (#3610). Eine ältere Datei hat sie nicht; die Firma behält ihre, in einer neuen Instanz also die Vorgabe (formateSchema
// in rechnungen/uebernahme.ts).
export const SETTINGS_EXPORT_VERSION = 32;
