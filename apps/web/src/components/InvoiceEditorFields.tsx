import { formatEuro, skontoFristen } from "@haben/core";
import { formatDate } from "../lib/format.ts";
import { BankverbindungField } from "./BankverbindungField.tsx";
import { ContactCombobox } from "./ContactCombobox.tsx";
import { ContactPersonField } from "./ContactPersonField.tsx";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";
import { KLEINBETRAG_ANSCHRIFT_HINT, kleinbetragOhneAnschrift } from "./InvoiceEditorHinweise.tsx";
import { InvoiceFactoringFields } from "./InvoiceFactoringFields.tsx";
import { OutgoingTaxFields } from "./OutgoingTaxFields.tsx";
import { OHNE_RECHNUNGSDATUM, PaymentMethodFields, PaymentTermField } from "./PaymentMethodFields.tsx";
import { Select } from "./Select.tsx";
import { SkontoFields } from "./SkontoFields.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

// Felder der Karte „Rechnungsdaten“ bzw. „Angebotsdaten“ (InvoiceEditorDetails): Kunde, Daten und Zahlung, Steuer und Preise

/** Kunde, Ansprechpartner und bei Abschlag oder Schlussrechnung das Angebot */
export function InvoiceCustomerFields({ editor, territoryDescription }: { editor: InvoiceEditorModel; territoryDescription: string | undefined }) {
  const {
    chooseContact,
    chooseQuote,
    contactChoices,
    contactId,
    contactPersonId,
    contact,
    contactPersons,
    currencyCode,
    customerQuotes,
    editable,
    error,
    format,
    kind,
    previewGross,
    quoteId,
    taxTreatment,
    setContactPersonId,
    setNewContactName,
    touch,
    variant,
  } = editor;
  // Folge der Auswahl von Kunde und Betrag (#3639): steht leer bereit und wird angesagt, sobald er gilt
  const kleinbetrag = editable && kleinbetragOhneAnschrift({ kind, variant, format, currency: currencyCode, gross: previewGross, taxTreatment, contact });
  return (
    <>
      <Field
        label="Kunde"
        error={error("contact")}
        describedBy={territoryDescription}
        hint={kleinbetrag ? KLEINBETRAG_ANSCHRIFT_HINT : undefined}
        announceHint={editable}
        className="ek-kunde"
      >
        {(control) => (
          <ContactCombobox
            {...control}
            rolle="kunde"
            contacts={contactChoices}
            contactId={contactId}
            disabled={!editable}
            onChoose={chooseContact}
            onCreate={setNewContactName}
          />
        )}
      </Field>
      <ContactPersonField persons={contactPersons} contactId={contactId} value={contactPersonId} disabled={!editable} onChange={touch(setContactPersonId)} />
      {kind === "rechnung" && (variant || quoteId) && (
        <Field
          label="Angebot"
          hint={
            contactId
              ? "Die Schlussrechnung zu einem Angebot zieht nur dessen Abschläge ab; auf der Seite des Angebots stehen alle Rechnungen dazu."
              : "Zur Auswahl stehen die festgeschriebenen Angebote des gewählten Empfängers."
          }
          style={{ gridColumn: "1 / -1" }}
        >
          {(control) => (
            <Select
              {...control}
              value={quoteId}
              options={[
                { value: "", label: "Ohne Angebot" },
                ...customerQuotes.map((q) => ({
                  value: q.id,
                  label: `Angebot ${q.number}`,
                  description: `vom ${formatDate(q.issueDate)}`,
                  closedLabel: `Angebot ${q.number} vom ${formatDate(q.issueDate)}`,
                })),
              ]}
              disabled={!editable}
              onChange={chooseQuote}
            />
          )}
        </Field>
      )}
    </>
  );
}

/** Rechnungs- oder Angebotsdatum, im Angebot dazu die Gültigkeit */
export function InvoiceDateFields({ editor }: { editor: InvoiceEditorModel }) {
  const { error, issueDate, quote, setDateInvalid, setIssueDate, setValidUntil, touch, validUntil } = editor;
  return (
    <>
      <Field label={quote ? "Angebotsdatum" : "Rechnungsdatum"} error={error("issueDate")} className="ek-datum">
        {(control) => <DatumFeld {...control} value={issueDate} onChange={touch(setIssueDate)} onUngueltig={setDateInvalid} required />}
      </Field>
      {quote && (
        <Field label="Gültig bis" error={error("validUntil")} className="ek-datum">
          {(control) => <DatumFeld {...control} value={validUntil} min={issueDate || undefined} onChange={touch(setValidUntil)} required />}
        </Field>
      )}
    </>
  );
}

/** Zahlungsziel, Zahlungsweg, Zahlungskonto und Skonto */
export function InvoicePaymentFields({ editor }: { editor: InvoiceEditorModel }) {
  const { alreadyPaid, dueDate, error, hasIssueDate, issueDate, kind, paymentTermDays, quote, setPaymentTermDays, termValid, touch } = editor;
  return (
    <>
      {!quote && !alreadyPaid && (
        <PaymentTermField
          value={paymentTermDays}
          dueDate={hasIssueDate ? dueDate : null}
          valid={termValid}
          error={error("term")}
          onChange={touch(setPaymentTermDays)}
        />
      )}
      {kind === "rechnung" && <InvoicePaymentMethod editor={editor} />}
      {kind === "rechnung" && editor.paymentMethod === "ueberweisung" && <InvoiceFactoringFields editor={editor} />}
      {!editor.factoring && <InvoiceBankverbindungField editor={editor} />}
      {editor.skontoAllowed && (
        <SkontoFields
          id="invoice-skonto"
          rows={editor.skontoRows}
          onChange={touch(editor.setSkontoRows)}
          problem={editor.attempted || editor.skonto.valid ? editor.skontoIssue : null}
          describe={(stufe) => {
            if (!hasIssueDate) return OHNE_RECHNUNGSDATUM.skonto;
            const [frist] = skontoFristen([stufe], issueDate, editor.previewGross);
            return frist ? `bis ${formatDate(frist.until)}: ${formatEuro(frist.amount)} Skonto, zu zahlen ${formatEuro(frist.payable)}` : null;
          }}
        />
      )}
    </>
  );
}

function InvoicePaymentMethod({ editor }: { editor: InvoiceEditorModel }) {
  const { paymentMethod, mandateId, mandates, contactId, paidVia, paidOn, error, touch, setPaidVia, setPaidOn, setPaymentMethod, setMandateId } = editor;
  return (
    <PaymentMethodFields
      id="invoice-payment"
      method={paymentMethod}
      mandateId={mandateId}
      mandates={mandates.filter((m) => m.contactId === contactId || m.id === mandateId)}
      contactId={contactId}
      paidVia={paidVia}
      paidOn={paidOn}
      paidViaError={error("paidVia") ?? null}
      paidOnError={error("paidOn") ?? null}
      onPaidVia={touch(setPaidVia)}
      onPaidOn={touch(setPaidOn)}
      onChange={(method, mandate) => {
        touch(setPaymentMethod)(method);
        setMandateId(mandate);
        if (method !== "ueberweisung") editor.setFactoring(null);
      }}
    />
  );
}

/**
 * Zahlungskonto (#1887) im Angebot und in der Rechnung mit Überweisung; bei Lastschrift gilt das Gläubigerkonto aus den
 * Firmendaten. Ohne weitere Zahlungskonten steht das Feld nicht da (BankverbindungField).
 */
function InvoiceBankverbindungField({ editor }: { editor: InvoiceEditorModel }) {
  const { bankverbindungen, bankverbindungId, editable, kind, paymentMethod, quote, setBankverbindungId, standardIban, touch } = editor;
  if (!quote && !(kind === "rechnung" && paymentMethod === "ueberweisung")) return null;
  return (
    <BankverbindungField
      label="Zahlungskonto"
      bankverbindungen={bankverbindungen}
      standardIban={standardIban}
      value={bankverbindungId}
      disabled={!editable}
      hint={
        quote
          ? "Dein Konto für die Zahlung des Kunden; geht in die Rechnung aus dem Angebot über. Vorgabe ist das bevorzugte Zahlungskonto des Kunden."
          : "Dein Konto, auf das der Kunde zahlt: auf der Rechnung, im GiroCode und in der E-Rechnung (BT-84). Vorgabe ist das bevorzugte Zahlungskonto des Kunden."
      }
      onChange={touch(setBankverbindungId)}
    />
  );
}

/** Umsatzsteuerliche Behandlung; Netto oder Brutto wählt man im Kopf der Positionen */
export function InvoiceTaxFields({ editor, territoryDescription }: { editor: InvoiceEditorModel; territoryDescription: string | undefined }) {
  const {
    chooseExemptionReason,
    chooseTaxDetails,
    chooseTreatment,
    editable,
    error,
    exemptionReason,
    kleinunternehmer,
    kleinunternehmerAmLeistungstag,
    taxDetails,
    taxTreatment,
  } = editor;
  return (
    <OutgoingTaxFields
      describedBy={territoryDescription}
      treatment={taxTreatment}
      details={taxDetails}
      exemptionReason={exemptionReason}
      kleinunternehmer={kleinunternehmer}
      kleinunternehmerAmLeistungstag={kleinunternehmerAmLeistungstag}
      disabled={!editable}
      error={error("tax")}
      reasonError={error("exemption")}
      onTreatmentChange={chooseTreatment}
      onDetailsChange={chooseTaxDetails}
      onReasonChange={chooseExemptionReason}
    />
  );
}
