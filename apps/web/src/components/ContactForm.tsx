import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { land as installationsland } from "../lib/land.ts";
import { useServerFn } from "@tanstack/react-start";
import {
  amountError,
  emailText,
  evatrPruefbar,
  formatiereUstId,
  gespeicherteKontaktVorgabe,
  type KommunikationEintrag,
  kontaktwege,
  parseEuro,
  parsePersonenkonto,
  telefonText,
  vatTerritoriesFor,
} from "@haben/core";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { UstIdHinweis } from "./UstIdHinweis.tsx";
import { ibanAnzeige } from "./IbanInput.tsx";
import { saveContact } from "../server/functions/contacts.ts";
import type { Contact, ContactInput } from "../server/modules/stammdaten/index.ts";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { ContactBasics, ContactInvoices, ContactTax, type IbanSuggestion } from "./ContactFormTeile.tsx";
import { ContactWeitereAngaben, feldFehler, weitereAngabenFeld } from "./ContactWeitereAngaben.tsx";
import { parseSkontoRows, type SkontoRow, toSkontoRows } from "./SkontoFields.tsx";
import { useAction } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { ContactAddressFields, useContactAddress } from "./ContactAddressFields.tsx";
import type { BankverbindungOption } from "./BankverbindungField.tsx";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { VerlassenNachfragen } from "./VerlassenNachfragen.tsx";
import { ibanFehler, plzFehler, ustIdFehler } from "./contact-form-pruefung.ts";

const EMPTY: ContactInput = {
  kundennummer: "",
  name: "",
  adresszusatz: "",
  strasse: "",
  plz: "",
  ort: "",
  land: installationsland.inland,
  email: "",
  telefon: "",
  ustId: "",
  iban: "",
  leitwegId: "",
  unsereLieferantennummer: "",
  defaultFormat: null,
  language: "de",
  isCustomer: true,
  isSupplier: false,
  lieferantennummer: "",
};

/** Ein neu angelegter Kontakt, wie ihn ein Formular für seine Auswahl braucht */
export type SavedContact = ContactInput & { id: string };

const SAVED_NOTICE = { tone: "ok", text: "Gespeichert. Die vorige Fassung bleibt als Version erhalten." } as const;

/**
 * nextNumber: Kundennummer, die Haben beim Anlegen ohne eigene Nummer vergibt; null = keine automatische Vergabe.
 * Im Dialog eines anderen Formulars (Beleg, Rechnungsentwurf, #330): prefill füllt vor, onSaved bekommt den neuen
 * Kontakt statt der Weiterleitung, onCancel ersetzt den Link zurück. Bei gleicher USt-IdNr. weist der Server auf den
 * vorhandenen Kontakt hin (UstIdHinweis); onPickExisting bietet ihn zum Wählen an, ohne ihn still zusammenzuführen.
 */
export function ContactForm({
  contact,
  nextNumber = null,
  prefill,
  onSaved,
  onCancel,
  onPickExisting,
  ibanSuggestion = null,
  saved = false,
  onUpdated,
  bankverbindungen,
  kleinunternehmer,
  anlegenText = "Kontakt anlegen",
}: {
  contact: Contact | null;
  nextNumber?: string | null;
  prefill?: Partial<ContactInput>;
  onSaved?: (saved: SavedContact) => void;
  onCancel?: () => void;
  onPickExisting?: (id: string) => void;
  /** IBAN vom Beleg (#329): nur ein Vorschlag, ins Feld erst auf ausdrücklichen Klick */
  ibanSuggestion?: IbanSuggestion | null;
  /**
   * Gerade gespeichert: Die Seite baut das Formular nach dem Neuladen mit dem neuen Stand neu auf (key), sein Zustand ginge dabei
   * verloren. Deshalb merkt sich die Seite das Speichern (onUpdated, nach dem Neuladen) und gibt es hier zurück, damit die Meldung stehen bleibt.
   */
  saved?: boolean;
  onUpdated?: () => void;
  /** Weitere Zahlungskonten (#1887) zur Auswahl des bevorzugten am Kontakt */
  bankverbindungen?: { liste: readonly BankverbindungOption[]; standardIban: string };
  /** Kleinunternehmerregelung der Firma (#2512): Nur damit steht die Auswahl „Umsatzsteuer“ da; Dialoge lassen die Vorgabe, wie sie ist */
  kleinunternehmer?: boolean;
  /** Text des Knopfs beim Anlegen; der Dialog nimmt seinen Titel auf („Kunden anlegen“) */
  anlegenText?: string;
}) {
  const [ustId, setUstId] = useState(contact?.ustId ?? prefill?.ustId ?? "");
  // Skonto: null = Vorgabe aus den Einstellungen; eigene Stufen, leer = ohne Skonto
  const [ownSkonto, setOwnSkonto] = useState(contact?.skonto != null);
  const [skontoRows, setSkontoRowsState] = useState(() => toSkontoRows(contact?.skonto ?? []));
  // Seit dem Öffnen geändert (#2550): die Felder ohne React-State über onInput am Formular (anders als onChange sieht es jede Eingabe, auch Auswahl und Häkchen),
  // verglichen mit dem Stand beim Öffnen, damit eine Eingabe, die man wieder auf den Ausgangswert zurücksetzt, nichts ändert; Kontaktwege, Ort, Land und Skonto-Zeilen über ihre Setter
  const [felderGeaendert, setFelderGeaendert] = useState(false);
  const [kommunikationGeaendert, setKommunikationGeaendert] = useState(false);
  const [andereGeaendert, setAndereGeaendert] = useState(false);
  const [ortGeaendert, setOrtGeaendert] = useState(false);
  const geaendert = felderGeaendert || kommunikationGeaendert || andereGeaendert || ortGeaendert;
  const setGeaendert = (wert: boolean) => {
    setFelderGeaendert(wert);
    setKommunikationGeaendert(wert);
    setAndereGeaendert(wert);
    setOrtGeaendert(wert);
  };
  const ausgangsstand = useRef<string | null>(null);
  const setSkontoRows = (rows: SkontoRow[]) => {
    setSkontoRowsState(rows);
    setAndereGeaendert(true);
  };
  const [weitereOffen, setWeitereOffen] = useState(false);
  const initial = initialValues(contact, prefill);
  // Kontaktwege (#912): beim Bearbeiten die gespeicherte Liste, beim Anlegen aus den Vorgaben; Vergleich ohne leere Zeilen, damit Zurückleeren nicht als Änderung zählt
  const [kommunikation, setKommunikationState] = useState<KommunikationEintrag[]>(() => kontaktwege(initial));
  const [ausgangsKommunikation] = useState(() => kommunikationStand(kommunikation));
  const setKommunikation = (liste: KommunikationEintrag[]) => {
    setKommunikationState(liste);
    setKommunikationGeaendert(kommunikationStand(liste) !== ausgangsKommunikation);
  };
  const address = useContactAddress(initial, contact, () => setAndereGeaendert(true));
  const onOrt = (ort: string) => setOrtGeaendert(ort !== initial.ort);
  const [iban, setIban] = useState(ibanAnzeige(initial.iban));
  const pruefung = useSubmitCheck(
    {
      plz: plzFehler(contact, address.land, address.plz),
      vatTerritory: address.bestaetigungsProblem,
      ustId: ustIdFehler(contact, ustId),
      iban: ibanFehler(contact, iban),
    },
    { feldregeln: true },
  );
  const { busy, notice, form, onSubmit } = useKontaktSpeichern({
    contact,
    onSaved,
    onUpdated,
    ownSkonto,
    skontoRows,
    kommunikation,
    setWeitereOffen,
    setGeaendert,
    check: pruefung.check,
  });

  return (
    <form
      noValidate
      onInput={(event) => {
        setFelderGeaendert(formularStand(event.currentTarget) !== ausgangsstand.current);
      }}
      ref={(element) => {
        form.current = element;
        if (element) ausgangsstand.current ??= formularStand(element);
        pruefung.form(element);
      }}
      className="card form-card"
      onSubmit={onSubmit}
      aria-label="Kontakt"
    >
      {/* Im Dialog eines anderen Formulars bleibt die Seite stehen, dort gibt es nichts zu verlassen */}
      <VerlassenNachfragen geaendert={geaendert} aus={Boolean(onSaved)} />
      {/* Gesperrt, solange gespeichert wird: Danach baut die Seite das Formular mit der neuen Version im `key` neu auf, und
          was man bis dahin tippt, ginge verloren (#1824) */}
      <fieldset className="fieldset-plain" disabled={busy}>
        <ContactBasics initial={initial} isNew={!contact} nextNumber={nextNumber} kommunikation={kommunikation} onKommunikation={setKommunikation} />
        <ContactAddressFields
          initial={initial}
          address={address}
          onOrt={onOrt}
          plzFehler={pruefung.error("plz")}
          bestaetigungsFehler={pruefung.error("vatTerritory")}
        />
        <ContactTax ustId={ustId} onUstId={setUstId} iban={iban} onIban={setIban} error={pruefung.error} ibanSuggestion={ibanSuggestion} />
        <ContactInvoices initial={initial} />
        <ContactWeitereAngaben
          initial={initial}
          ownSkonto={ownSkonto}
          onOwnSkonto={setOwnSkonto}
          skontoRows={skontoRows}
          onSkontoRows={setSkontoRows}
          onGeaendert={() => setAndereGeaendert(true)}
          offen={weitereOffen}
          onOffen={setWeitereOffen}
          {...(bankverbindungen ? { bankverbindungen } : {})}
          kleinunternehmer={kleinunternehmer}
        />
      </fieldset>

      <UstIdHinweis
        ustId={ustId}
        {...(contact ? { excludeId: contact.id } : {})}
        wanted={{ isCustomer: prefill?.isCustomer ?? false, isSupplier: prefill?.isSupplier ?? false }}
        {...(onPickExisting ? { onPickExisting } : {})}
      />
      <NoticeBanner notice={notice ?? (saved ? SAVED_NOTICE : null)} />
      <div className="actions form-footer">
        {onCancel ? (
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            Abbrechen
          </button>
        ) : (
          <Link to="/kontakte" className="btn">
            Abbrechen
          </Link>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {contact ? "Speichern" : anlegenText}
        </button>
      </div>
    </form>
  );
}

/** Alle Feldwerte des Formulars als ein Text, zum Vergleichen mit dem Stand beim Öffnen */
function formularStand(form: HTMLFormElement): string {
  // Ohne den Ort: Sein verstecktes Feld (OrtCombobox) steht bei onInput noch auf dem vorigen Wert; er zählt über onOrt
  const felder = Array.from(new FormData(form)).filter(([name]) => name !== "ort");
  return JSON.stringify(felder.map(([name, wert]) => [name, typeof wert === "string" ? wert : wert.name]));
}

/** Kontaktwege mit Inhalt als Text, zum Vergleichen mit dem Stand beim Öffnen; leere Zeilen zählen noch nicht als Änderung */
export function kommunikationStand(liste: readonly KommunikationEintrag[]): string {
  return JSON.stringify(liste.filter((e) => e.wert.trim() !== "").map(({ art, zweck, wert }) => [art, zweck, wert.trim()]));
}

/** Die Felder zu Beginn: der gespeicherte Kontakt (eine gesperrte Umsatzsteuer-Vorgabe als keine, #2512) oder, beim Anlegen, prefill */
export function initialValues(contact: Contact | null, prefill: Partial<ContactInput> | undefined): ContactInput {
  if (!contact) return { ...EMPTY, ...prefill };
  return {
    ...EMPTY,
    ...contact,
    kundennummer: contact.kundennummer ?? "",
    lieferantennummer: contact.lieferantennummer ?? "",
    defaultFormat: contact.defaultFormat,
    taxTreatment: gespeicherteKontaktVorgabe(contact.taxTreatment),
  };
}

/**
 * Prüfen und Speichern des Kontaktformulars. Geprüft wird vor dem Sperren der Felder, damit der Fokus ein Feld mit Fehler
 * findet (DESIGN.md, Gesperrte Knöpfe). Ein Fehler an einem Feld in „Weitere Angaben“, vom Formular oder vom Server, klappt
 * den Bereich auf; der Fokus geht ins Feld, sobald es wieder frei ist. Nach dem Speichern lädt die Seite bis zum Ende neu,
 * damit die Felder bis zum Neuaufbau gesperrt bleiben.
 */
function useKontaktSpeichern({
  contact,
  onSaved,
  onUpdated,
  ownSkonto,
  skontoRows,
  kommunikation,
  setWeitereOffen,
  setGeaendert,
  check,
}: {
  contact: Contact | null;
  onSaved: ((saved: SavedContact) => void) | undefined;
  onUpdated: (() => void) | undefined;
  ownSkonto: boolean;
  skontoRows: SkontoRow[];
  kommunikation: KommunikationEintrag[];
  setWeitereOffen: (offen: boolean) => void;
  setGeaendert: (geaendert: boolean) => void;
  /** Prüfung am Feld (useSubmitCheck); false heißt: nicht speichern, der Fokus steht im ersten Feld mit Fehler */
  check: () => boolean;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const save = useServerFn(saveContact);
  const { busy, notice, setNotice, run } = useAction();
  const form = useRef<HTMLFormElement>(null);
  // Nach einem Fehler beim Speichern steht der Fokus wieder im gesperrten Feld
  useFokusNachSperre(busy);
  // Feld in „Weitere Angaben“ mit Fehler; gesperrt nimmt es den Fokus nicht an
  const [fehlerFeld, setFehlerFeld] = useState<string | null>(null);
  useEffect(() => {
    if (busy || !fehlerFeld) return;
    // Nicht namedItem: Bei einer Auswahl tragen Knopf und verstecktes Feld denselben Namen, dann käme eine Liste ohne focus()
    form.current?.querySelector<HTMLElement>(`[name="${CSS.escape(fehlerFeld)}"]:not([type="hidden"])`)?.focus();
    setFehlerFeld(null);
  }, [busy, fehlerFeld]);

  function feldZeigen(error: unknown) {
    const feld = weitereAngabenFeld(error);
    if (!feld) return;
    setWeitereOffen(true);
    setFehlerFeld(feld);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    const eingaben = kontaktEingaben(new FormData(event.currentTarget), ownSkonto, skontoRows, kommunikation);
    if (eingaben instanceof Error) {
      setNotice({ tone: "danger", text: eingaben.message });
      feldZeigen(eingaben);
      return;
    }
    void run(async () => {
      try {
        const result = await save({ data: { id: contact?.id ?? null, contact: eingaben } });
        setGeaendert(false);
        if (onSaved) {
          onSaved({ ...eingaben, id: result.id });
        } else if (contact) {
          await router.invalidate({ sync: true });
          onUpdated?.();
        } else {
          await navigate({
            to: "/kontakte/$id",
            params: { id: result.id },
            search: evatrPruefbar(eingaben.ustId) ? { bestaetigen: true } : {},
            // Gespeichert, `geaendert` kann hier noch der alte Stand sein (VerlassenNachfragen)
            ignoreBlocker: true,
          });
        }
      } catch (error) {
        feldZeigen(error);
        throw error;
      }
    });
  }

  return { busy, notice, form, onSubmit };
}

/** Die Eingaben des Formulars, wie sie gespeichert werden, oder der erste Fehler, den schon der Browser erkennt */
function kontaktEingaben(form: FormData, ownSkonto: boolean, skontoRows: SkontoRow[], kommunikation: KommunikationEintrag[]): ContactInput | Error {
  const text = (name: keyof ContactInput) => String(form.get(name) ?? "").trim();
  const format = text("defaultFormat");
  const isCustomer = form.get("isCustomer") === "on";
  const isSupplier = form.get("isSupplier") === "on";
  const skonto = parseSkontoRows(skontoRows);
  const debitor = parsePersonenkonto("debitor", text("debitorNr"));
  const kreditor = parsePersonenkonto("kreditor", text("kreditorNr"));
  const rate = text("hourlyRateCents") === "" ? null : parseEuro(text("hourlyRateCents"));
  const fields = textFields(text);
  if (!isCustomer && !isSupplier) return new Error("Ein Kontakt ist Kunde oder Lieferant oder beides.");
  if (!debitor.ok) return feldFehler("debitorNr", debitor.error);
  if (!kreditor.ok) return feldFehler("kreditorNr", kreditor.error);
  if (text("hourlyRateCents") !== "" && (rate === null || rate < 0)) return feldFehler("hourlyRateCents", amountError("den Stundensatz", 9_500));
  if (ownSkonto && !skonto.valid) return feldFehler("skonto", "Skonto: je Stufe einen Satz (z. B. 2) und eine Frist in Tagen angeben.");
  return {
    ...fields,
    kommunikation,
    email: emailText(kommunikation),
    telefon: telefonText(kommunikation),
    vatTerritory: form.get("vatTerritoryConfirmed") === "ja" ? (vatTerritoriesFor(fields.land).find((id) => id === text("vatTerritory")) ?? null) : null,
    defaultFormat: format ? (format as ContactInput["defaultFormat"]) : null,
    language: text("language") === "en" ? "en" : "de",
    skonto: ownSkonto ? skonto.stufen : null,
    isCustomer,
    isSupplier,
    isSammelkontakt: isCustomer && form.get("isSammelkontakt") === "on",
    debitorNr: debitor.value,
    kreditorNr: kreditor.value,
    hourlyRateCents: rate,
    // Ohne weitere Zahlungskonten steht das Feld nicht da; dann bleibt die Vorgabe, wie sie ist
    ...(form.has("bankverbindungId") ? { bankverbindungId: text("bankverbindungId") || null } : {}),
    // Ebenso die Umsatzsteuer-Vorgabe (#2512), die nur auf der Kontaktseite steht
    ...(form.has("taxTreatment") ? steuerVorgabe(text("taxTreatment"), text("taxExemption")) : {}),
  } satisfies ContactInput;
}

/** Behandlung und Vorschrift aus den versteckten Feldern von ContactSteuerVorgabe; der Server prüft beide (contactSchema) */
function steuerVorgabe(treatment: string, exemption: string): Pick<ContactInput, "taxTreatment" | "taxExemption"> {
  return {
    taxTreatment: (treatment || null) as ContactInput["taxTreatment"],
    taxExemption: treatment === "steuerfrei" && exemption ? (JSON.parse(exemption) as ContactInput["taxExemption"]) : null,
  };
}

/** Die Textfelder des Formulars, wie sie gespeichert werden: USt-IdNr. und IBAN ohne Leerzeichen, Land als Code aus der Auswahl */
function textFields(text: (name: keyof ContactInput) => string) {
  return {
    kundennummer: text("kundennummer"),
    name: text("name"),
    adresszusatz: text("adresszusatz"),
    strasse: text("strasse"),
    plz: text("plz"),
    ort: text("ort"),
    land: text("land").toUpperCase() || installationsland.inland,
    ustId: formatiereUstId(text("ustId")),
    iban: text("iban").replace(/\s/g, "").toUpperCase(),
    leitwegId: text("leitwegId"),
    unsereLieferantennummer: text("unsereLieferantennummer"),
    lieferantennummer: text("lieferantennummer"),
  };
}
