import { discountInput, type InvoicePaymentMethod, type OutgoingTaxDetails, type PriceMode, type TaxTreatment } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useCallback, useRef, useState } from "react";
import { useAction } from "../lib/use-action.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import type { UmsatzgrenzeBestaetigung } from "../lib/kleinunternehmer.ts";
import { type LineState, linesInLanguage, toLineState, updateEditorLine } from "../lib/editor-lines.ts";
import { useArbeitskostenSchalter } from "./ArbeitskostenField.tsx";
import type { ArticlePrefill } from "./ArticleForm.tsx";
import { deliveryValues } from "./DeliveryAddressFields.tsx";
import { orderReferenceValues } from "./OrderReferenceFields.tsx";
import { toPlanRows } from "./PaymentPlanFields.tsx";
import { toSkontoRows } from "./SkontoFields.tsx";
import type { ContactOption, InvoiceEditorProps } from "./invoice-editor-types.ts";
import { useEditorAbschnitte } from "./use-invoice-editor-abschnitte.ts";

// Eingabestand des Editors: Props mit Vorgaben, Felder, Dialoge und die Markierung „geändert“

export function useInvoiceEditorState(props: InvoiceEditorProps) {
  const { entwurf, kind, initial, kontext, action: sharedAction } = props;
  const initialId = entwurf?.id ?? null;
  const [neuerEntwurf, setNeuerEntwurf] = useState<string | null>(null);
  const id = initialId ?? neuerEntwurf;
  /** Stand des Entwurfs, den das Formular zeigt: beim Öffnen geladen, danach von jedem Speichern hier (draft-version.ts) */
  const shownVersion = useRef(entwurf?.version ?? null);
  const anhangLaeuft = useRef<Promise<boolean> | null>(null);
  const router = useRouter();
  /**
   * Neu laden und warten, bis der neue Stand angezeigt wird. Ohne `sync` endet invalidate schon mit den alten Daten und
   * lädt im Hintergrund nach; die Seite baut den Editor danach mit dem neuen `updatedAt` neu auf und verwirft, was
   * inzwischen geschah, etwa den Dialog von „Festschreiben“. So bleiben die Knöpfe gesperrt, bis der Editor neu steht
   */
  const reload = () => router.invalidate({ sync: true });
  const quote = kind === "angebot";

  const kopf = useKopfFelder(initial, kontext.contacts);
  const steuer = useSteuerFelder(initial, initialId !== null);
  const zahlung = useZahlungFelder(initial);
  const { setLines } = zahlung;
  const [dirty, setDirtyState] = useState(id === null);
  /** Seit dem Öffnen geändert (#2550): `dirty` ist bei einem neuen Entwurf schon beim Öffnen wahr, damit „Speichern“ aktiv ist */
  const [geaendert, setGeaendert] = useState(false);
  const setDirty = useCallback((value: boolean) => {
    setDirtyState(value);
    setGeaendert(value);
  }, []);
  const [attempted, setAttempted] = useState(false);
  const ownAction = useAction();
  const { busy, notice, setNotice, run: runAction } = sharedAction ?? ownAction;
  /** Eingeklappte Abschnitte (#2457), dazu `run`, das bei einem Feldfehler vom Server den Abschnitt des Felds aufklappt */
  const abschnitte = useEditorAbschnitte({ initial, busy, runAction });
  // Die Felder sind gesperrt, solange `busy` gilt (InvoiceEditor); nach einem Fehler steht der Fokus wieder im Feld
  useFokusNachSperre(busy);
  const [confirming, setConfirming] = useState(false);
  const [umsatzwarnung, setUmsatzwarnung] = useState<({ id: string; version: string } & UmsatzgrenzeBestaetigung) | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  function touch<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value);
      setDirty(true);
    };
  }

  function updateLine(key: number, patch: Partial<LineState>) {
    setLines((prev) => prev.map((line) => (line.key === key ? updateEditorLine(line, patch) : line)));
    setDirty(true);
  }

  /** Sprache wechseln, über das Feld oder mit dem Kunden; Positionen aus dem Katalog wechseln mit (#2150) */
  function setLanguage(next: "de" | "en") {
    setLines((prev) => linesInLanguage(prev, kontext.articles, steuer.language, next));
    steuer.setLanguage(next);
  }

  // § 35a EStG (#712), dieselbe Regel wie in der wiederkehrenden Rechnung
  const [arbeitskostenAusweisen, schalteArbeitskosten] = useArbeitskostenSchalter(zahlung.lines, setLines);
  function setArbeitskostenAusweisen(on: boolean) {
    schalteArbeitskosten(on);
    setDirty(true);
  }

  // Gegliederte Positionsnummern 1, 2.1, 2.2 (#2259), bei Rechnung und Angebot
  const [groupedNumbering, setGroupedNumberingState] = useState(initial.groupedNumbering ?? false);
  function setGroupedNumbering(on: boolean) {
    setGroupedNumberingState(on);
    setDirty(true);
  }

  return {
    ...editorProps(props),
    ...kopf,
    ...steuer,
    setLanguage,
    ...zahlung,
    id,
    initialId,
    shownVersion,
    anhangLaeuft,
    reload,
    quote,
    editable: kind === "rechnung" || quote,
    dirty,
    geaendert,
    setDirty,
    attempted,
    setAttempted,
    busy,
    notice,
    setNotice,
    confirming,
    setConfirming,
    umsatzwarnung,
    setUmsatzwarnung,
    confirmingDelete,
    setConfirmingDelete,
    setNeuerEntwurf,
    touch,
    updateLine,
    setKostenvorgabe: touch(zahlung.setKostenvorgabe),
    arbeitskostenAusweisen,
    setArbeitskostenAusweisen,
    groupedNumbering,
    setGroupedNumbering,
    ...abschnitte,
  };
}

export type InvoiceEditorState = ReturnType<typeof useInvoiceEditorState>;

/** Die Vorgaben für Zahlungsplan und Skonto unterscheiden sich bei Angebot und Rechnung. */
function editorProps({ kind, initial, kontext, entwurf, rateInfo = null, attachments, keptDeductions = [] }: InvoiceEditorProps) {
  const { company, lastFinalized = {}, abschlaege = [], quotes = [], tageskurs, companySkonto, planTemplates, kostenstellen = [], ...gemeinsam } = kontext;
  return {
    ...gemeinsam,
    kostenstellen,
    kind,
    initial,
    seller: company,
    lastFinalized,
    abschlaege,
    quotes,
    planTemplates: kind === "angebot" ? planTemplates : [],
    companySkonto: kind === "angebot" ? [] : companySkonto,
    tageskurs: kind !== "angebot" && !!entwurf && tageskurs,
    issues: entwurf?.issues ?? [],
    corrects: entwurf?.corrects ?? null,
    replaces: entwurf?.replaces ?? null,
    correctionBasis: entwurf?.correctionBasis ?? null,
    rateInfo,
    attachments,
    keptDeductions,
  };
}

/** Kunde, Daten, Format, Texte und Bezüge; dazu die Dialoge „Neuer Kunde“ und „Neuer Artikel“ */
function useKopfFelder(initial: InvoiceEditorProps["initial"], contacts: ContactOption[]) {
  const [contactId, setContactId] = useState(initial.contactId ?? "");
  const [contactPersonId, setContactPersonId] = useState(initial.contactPersonId ?? "");
  /** Zahlungskonto (#1887); leer = Standard aus den Firmendaten */
  const [bankverbindungId, setBankverbindungId] = useState(initial.bankverbindungId ?? "");
  const [factoring, setFactoring] = useState(initial.factoring ?? null);
  /** Offener Dialog „Neuer Kunde“ mit dem vorgetragenen Namen; null = geschlossen */
  const [newContactName, setNewContactName] = useState<string | null>(null);
  /** Offener Dialog „Neuer Artikel“ und die Position, die ihn danach übernimmt */
  const [newArticle, setNewArticle] = useState<{ lineKey: number; prefill: ArticlePrefill } | null>(null);
  const [issueDate, setIssueDate] = useState(initial.issueDate);
  const [dateInvalid, setDateInvalid] = useState(false);
  const [serviceFrom, setServiceFrom] = useState(initial.serviceFrom ?? "");
  const [serviceTo, setServiceTo] = useState(initial.serviceTo ?? "");
  const [paymentTermDays, setPaymentTermDays] = useState(String(initial.paymentTermDays));
  const [validUntil, setValidUntil] = useState(initial.validUntil ?? "");
  const [format, setFormat] = useState(initial.format);
  const [intro, setIntro] = useState(initial.intro ?? "");
  const [references, setReferences] = useState(() => orderReferenceValues(initial));
  // Gleicht die Kopie am Beleg einer gespeicherten des Kunden, steht „Gespeicherte“ (#913)
  const [delivery, setDelivery] = useState(() => deliveryValues(initial.deliveryAddress, contacts.find((c) => c.id === initial.contactId)?.lieferanschriften));
  const [note, setNote] = useState(initial.note);
  const [propertyRetention, setPropertyRetention] = useState(initial.propertyRetention ?? false);
  const [attachmentsInEInvoice, setAttachmentsInEInvoice] = useState(initial.attachmentsInEInvoice ?? false);
  return {
    contactId,
    setContactId,
    contactPersonId,
    setContactPersonId,
    bankverbindungId,
    setBankverbindungId,
    factoring,
    setFactoring,
    newContactName,
    setNewContactName,
    newArticle,
    setNewArticle,
    issueDate,
    setIssueDate,
    hasIssueDate: Boolean(issueDate) && !dateInvalid,
    setDateInvalid,
    serviceFrom,
    setServiceFrom,
    serviceTo,
    setServiceTo,
    paymentTermDays,
    setPaymentTermDays,
    validUntil,
    setValidUntil,
    format,
    setFormat,
    intro,
    setIntro,
    references,
    setReferences,
    delivery,
    setDelivery,
    note,
    setNote,
    propertyRetention,
    setPropertyRetention,
    attachmentsInEInvoice,
    setAttachmentsInEInvoice,
  };
}

/** Steuer, Preise, Sprache, Währung, Abschläge und Angebot */
/** gespeichert: ein schon gespeicherter Entwurf, dessen Umsatzsteuer beim Kundenwechsel bleibt (#2512) */
function useSteuerFelder(initial: InvoiceEditorProps["initial"], gespeichert: boolean) {
  const [taxTreatment, setTaxTreatment] = useState<TaxTreatment>(initial.taxTreatment ?? "regulaer");
  /**
   * Umsatzsteuer selbst gewählt oder vom Entwurf vorgegeben (#2512): Dann bleibt sie beim Kundenwechsel; sonst folgt sie der
   * Vorgabe des Kunden. Eine Schlussrechnung übernimmt sie von ihrer Abschlagsrechnung.
   */
  const [steuerFest, setSteuerFest] = useState(gespeichert || initial.variant === "schluss");
  const [priceMode, setPriceMode] = useState<PriceMode>(initial.priceMode ?? "netto");
  const [exemptionReason, setExemptionReason] = useState(initial.exemptionReason ?? "");
  const [taxDetails, setTaxDetails] = useState<OutgoingTaxDetails | null>(initial.taxDetails ?? null);
  const [language, setLanguage] = useState<"de" | "en">(initial.language ?? "de");
  const [currency, setCurrency] = useState(initial.currency ?? "EUR");
  const [exchangeRate, setExchangeRate] = useState(initial.exchangeRate ?? "");
  const [exchangeRateDate, setExchangeRateDate] = useState(initial.exchangeRateDate ?? "");
  const [variant, setVariant] = useState<"abschlag" | "schluss" | null>(initial.variant ?? null);
  const [advanceType, setAdvanceType] = useState<"anzahlung" | "teilleistung">(initial.advanceType ?? "anzahlung");
  const [deducts, setDeducts] = useState<string[]>(initial.deducts ?? []);
  const [quoteId, setQuoteId] = useState(initial.quoteId ?? "");
  return {
    taxTreatment,
    setTaxTreatment,
    steuerFest,
    setSteuerFest,
    priceMode,
    setPriceMode,
    exemptionReason,
    setExemptionReason,
    taxDetails,
    setTaxDetails,
    language,
    setLanguage,
    currency,
    setCurrency,
    exchangeRate,
    setExchangeRate,
    exchangeRateDate,
    setExchangeRateDate,
    variant,
    setVariant,
    advanceType,
    setAdvanceType,
    deducts,
    setDeducts,
    quoteId,
    setQuoteId,
  };
}

/** Positionen, Skonto, Zahlungsweg, Rabatt und Zahlungsplan */
function useZahlungFelder(initial: InvoiceEditorProps["initial"]) {
  const [lines, setLines] = useState<LineState[]>(() => initial.lines.map(toLineState));
  const [kostenvorgabe, setKostenvorgabe] = useState({
    defaultKost1Id: initial.defaultKost1Id ?? null,
    defaultKost2Id: initial.defaultKost2Id ?? null,
  });
  const [skontoRows, setSkontoRows] = useState(() => toSkontoRows(initial.skonto ?? []));
  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentMethod>(initial.paymentMethod ?? "ueberweisung");
  const [paidVia, setPaidVia] = useState(initial.paidVia ?? "");
  const [paidOn, setPaidOn] = useState(initial.paidOn ?? "");
  const [mandateId, setMandateId] = useState(initial.sepaMandateId ?? "");
  const [discountText, setDiscountText] = useState(() => discountInput(initial.discount));
  const [planRows, setPlanRows] = useState(() => toPlanRows(initial.paymentPlan ?? []));
  const [planInConfirmation, setPlanInConfirmation] = useState(initial.paymentPlanInConfirmation ?? false);
  return {
    lines,
    setLines,
    kostenvorgabe,
    setKostenvorgabe,
    skontoRows,
    setSkontoRows,
    paymentMethod,
    setPaymentMethod,
    paidVia,
    setPaidVia,
    paidOn,
    setPaidOn,
    mandateId,
    setMandateId,
    discountText,
    setDiscountText,
    planRows,
    setPlanRows,
    planInConfirmation,
    setPlanInConfirmation,
  };
}
