/*
 * Stammdaten: Firmendaten (mit Versteuerung und Kleinunternehmer je Jahr), Kunden mit SEPA-Lastschriftmandaten, Artikel, Textbausteine, Briefkopf (Logo, Akzentfarbe), Zeichen in der Navigation, persönliche
 * Angaben und Umsatzsteuer-Umrechnungskurse. Gespeichert werden die Firmendaten über auswertungen/settings-guard.ts, das
 * Kontenrahmen, Versteuerung und Kleinunternehmer gegen Buchungen und offene Rechnungen sperrt.
 *
 * Öffentliche Schnittstelle des Moduls: Andere Module, Server Functions und Routen importieren nur von hier
 * (Modulgrenzen, scripts/modulgrenzen/regel.ts).
 */
export {
  applyArticleUpdateImport,
  insertImportedArticles,
  insertImportedContacts,
  planArticleImport,
  planArticleUpdateImport,
  planContactImport,
} from "./csv-import.ts";
export { applyDatevContactImport, planDatevContactImport, type DatevContactImportPlan } from "./datev-kontakte-import.ts";
export { assertKnownUnit, createUnit, listUnits, loadUnitCodes, setUnitArchived, UnitError, type Unit } from "./units.ts";
export {
  articleInputSchema,
  customerDiscountsSchema,
  discountsForContact,
  listCatalogArticles,
  articlePatchSchema,
  createArticle,
  getArticle,
  insertArticle,
  listArticles,
  patchArticle,
  setArticleArchived,
  updateImportedArticle,
  updateArticle,
  type Article,
} from "./articles.ts";
export { searchStammdaten, type ArticleHit, type TextBlockHit } from "./search-catalog.ts";
export {
  missingAnnualFields,
  missingCompanyFields,
  companyIssueSentences,
  companyIssuesWithField,
  COMPANY_FIELD_LABEL,
  taxNumberIssue,
  type CompanyField,
  companySchema,
  lastDayOfMonth,
  letterIssues,
  loadCompany,
  loadEinrichtung,
  offeneFragenErledigt,
  saveBereiche,
  setEinrichtung,
  type Einrichtung,
  sellerIssues,
  setArchiveSearch,
  setLiquiditaetLohn,
  setLiquiditaetZahlungsverhalten,
  setMindestbestand,
  setSphaeren,
  setTageskurs,
  versteuerungForYear,
  jahrDesTages,
  wirtschaftsjahrDerFirma,
  wirtschaftsjahrEinstellung,
  type Company,
  type CompanyInput,
} from "./company.ts";
export {
  kleinunternehmerForMonth,
  kleinunternehmerForYear,
  kleinunternehmerHistory,
  kleinunternehmerStand,
  regelbesteuerungAngaben,
} from "./kleinunternehmer-verlauf.ts";
export { setContactIbanIfEmpty } from "./contact-iban.ts";
export { extractionLimitsSchema, saveExtractionLimits, setExtractionPaused, type ExtractionLimitsInput } from "./ki-grenzen.ts";
export { activeUnitLabels, articleOptions, editorArticles, editorContext } from "./editor-context.ts";
export {
  bankverbindungAuswahl,
  bankverbindungNachIban,
  bankverbindungProblem,
  bankverbindungSchema,
  createBankverbindung,
  kontaktBankverbindung,
  listBankverbindungen,
  deleteBankverbindung,
  loadBankverbindung,
  updateBankverbindung,
  type Bankverbindung,
  type BankverbindungInput,
} from "./bankverbindungen.ts";
export {
  contactRoleProblem,
  contactSchema,
  createContact,
  findContactsByUstId,
  getContact,
  contactCount,
  insertContact,
  listContacts,
  setContactArchived,
  updateContact,
  type Contact,
  type ContactInput,
  type ContactRole,
  type UstIdMatch,
} from "./contacts.ts";
export { contactReferenceSchema, createContactForReference, findContactByReference, type ContactReference } from "./contact-reference.ts";
export { contactsLastUsed, listContactChoices, listCustomerChoicesWithDelivery, type ContactChoice } from "./contact-choices.ts";
export { searchContacts, type ContactHit } from "./contact-search.ts";
export {
  deleteExchangeRate,
  ExchangeRateFetchError,
  exchangeRateLookup,
  exchangeRateSchema,
  listExchangeRates,
  rateForMonth,
  NO_RATE,
  refreshExchangeRates,
  resolveExchangeRate,
  type RateFields,
  runDueExchangeRates,
  storeExchangeRates,
  type ExchangeRate,
} from "./exchange-rates.ts";
export { AccentColorError, loadDesign, loadLetterhead, lockFooter, saveAccentColor, saveDesign } from "./letterhead.ts";
export { loadLogo, logoInfo, MAX_LOGO_BYTES, removeLogo, saveLogo } from "./logo.ts";
export {
  type CustomFont,
  fontsForRender,
  layoutsNeedingFonts,
  listFonts,
  MAX_FONT_BYTES,
  MAX_FONTS,
  putFont,
  removeAllFonts,
  removeFont,
  saveFont,
} from "./schriften.ts";
export {
  loadNavMark,
  NavMarkError,
  navMarkSchema,
  readNavMark,
  readNavMarkLogo,
  saveNavMark,
  type NavMarkInput,
  type NavMarkSetting,
  type NavMarkStand,
} from "./nav-mark.ts";
export {
  backgroundInfo,
  backgroundPreview,
  inspectBackgroundUpload,
  loadBackground,
  MAX_BACKGROUND_BYTES,
  removeBackground,
  saveBackground,
} from "./background.ts";
export { mitBriefpapier } from "./briefpapier.ts";
export { customLayoutJob, dataForVersion, layoutRenderer } from "./layout-renderer.ts";
export { rendererFor } from "./layout-pakete.ts";
export { typstMeldung } from "./layout-pruefung.ts";
export {
  artFor,
  assignLayout,
  assignLayoutToAll,
  createLayout,
  customLayoutFor,
  mitEingebautemLayout,
  deleteLayout,
  LayoutError,
  LayoutRenderError,
  MAX_LAYOUT_BYTES,
  reloadPackages,
  removeOrphanWorkspaces,
  renameLayout,
  replaceLayoutSource,
  withCustomLayout,
} from "./layouts.ts";
export { layoutOverview, layoutSource, listLayouts } from "./layout-liste.ts";
export { CustomerNumberError, customerNumbering, saveCustomerNumbering } from "./customer-numbers.ts";
export { personenkontoBelegtVon, personenkontoKey, personenkontoKontakt, vergibPersonenkonten } from "./personenkonten-vergabe.ts";
export { lockLedgerAccounts, reservedLedgerAccount, reserveLedgerAccounts } from "./reserved-ledger-accounts.ts";
export { PlanTemplateError, planTemplatesProblem, savePlanTemplates } from "./plan-templates.ts";
export {
  addMandateFile,
  createMandate,
  findMandate,
  lastCollections,
  listMandates,
  MandateError,
  mandateFile,
  mandateInputSchema,
  mandateOptions,
  MandateReferenceError,
  MandateRevokedError,
  revocationInputSchema,
  revokeMandate,
  sameMandate,
  validMandateOn,
  type Mandate,
  type MandateInput,
  type MandateOption,
} from "./sepa-mandate.ts";
export {
  bestaetigeNummer,
  bestaetigeUstId,
  evatrAbgeschaltet,
  evatrMoeglich,
  letzteBestaetigungen,
  listUstIdBestaetigungen,
  ustIdBestaetigungen,
  ustIdVorBuchen,
  ustIdVorFestschreiben,
  type EvatrVerbindung,
  type UstIdBestaetigung,
  type UstIdBestaetigungsErgebnis,
  type UstIdBestaetigungsZustand,
} from "./ustid-bestaetigung.ts";
export { ustIdBestaetigungPdf } from "./ustid-bestaetigung-pdf.ts";
export {
  ansprechpartnerSnapshot,
  ContactPersonError,
  contactPersonInputSchema,
  contactPersonOptions,
  contactPersonProblem,
  createContactPerson,
  insertContactPerson,
  listAllContactPersons,
  listContactPersons,
  setContactPersonActive,
  updateContactPerson,
  type ContactPerson,
  type ContactPersonInput,
} from "./contact-persons.ts";
export {
  deliveryAddressSchema,
  lieferanschriftenSchema,
  setLieferanschriften,
  type Lieferanschrift,
} from "./lieferanschriften.ts";
export { saveTaxpayer, taxpayerSchema } from "./taxpayer.ts";
export {
  createTextBlock,
  deleteTextBlock,
  listTextBlocks,
  setTextBlockArchived,
  mahnstufeStandard,
  standardTexte,
  textBlockInputSchema,
  updateTextBlock,
  type TextBlock,
  type TextBlockInput,
} from "./text-blocks.ts";
export {
  artikelUebernehmen,
  bankverbindungenUebernehmen,
  einheitenUebernehmen,
  einrichtungUebernehmen,
  firmaErgaenzen,
  kontakteUebernehmen,
  textbausteineUebernehmen,
  alteStandardEinleitungen,
} from "./uebernahme.ts";
export { gestaltungUebernehmen } from "./uebernahme-gestaltung.ts";
export {
  gbrPartnerDerBuchung,
  gbrPartnerForPosting,
  gbrPartnerWahl,
  gbrPrivatZeilen,
  gbrPartnerNumberSchema,
  gbrPartnerSchema,
  gbrSharesSchema,
  gleicheTeileFestschreiben,
  listGbrPartners,
  saveGbrPartner,
  saveGbrShares,
} from "./gbr.ts";
