import { TAX_TREATMENTS, vatTerritory } from "@haben/core";
import type { ReactNode } from "react";
import { VARIANT_TITLE } from "../lib/invoice.ts";
import { Accordion, useAbschnitteHalten } from "./Accordion.tsx";
import { ArbeitskostenField } from "./ArbeitskostenField.tsx";
import { DeliveryAddressFields } from "./DeliveryAddressFields.tsx";
import { Field } from "./Field.tsx";
import { EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import { InvoiceEditorPlan } from "./InvoiceEditorPlan.tsx";
import { ABSCHNITT_ID, bezugKurz, dokumentKurz, steuerKurz, zahlungKurz } from "./invoice-editor-abschnitte.ts";
import { AttachmentsInEInvoiceField, InvoiceCurrencyFields, InvoiceVariantFields, TERRITORY_HINT_ID } from "./InvoiceEditorDetails.tsx";
import { InvoicePaymentFields, InvoiceTaxFields } from "./InvoiceEditorFields.tsx";
import { InvoiceFormatField } from "./InvoiceFormatField.tsx";
import { OrderReferenceFields } from "./OrderReferenceFields.tsx";
import { PropertyRetentionField } from "./PropertyRetentionField.tsx";
import { Select } from "./Select.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

// Karte unter den Positionen: was eine Vorgabe hat oder selten gebraucht wird, eingeklappt, der gesetzte Wert in der Überschrift
// (#355). Die Reihenfolge folgt dem Blatt: Zahlung, Steuer, Bezug und Lieferung, zuletzt Art und Format des Dokuments. Offen
// oder zu hält der Editor (use-invoice-editor-abschnitte), damit ein Fehler an einem Feld darin den Abschnitt aufklappt.

type Abschnitt = "zahlung" | "steuer" | "bezug" | "dokument" | "plan";

/** Alles Seltene in einer Karte, eine Zeile je Abschnitt; im Angebot mit dem Zahlungsplan, zuletzt die Anhänge (DESIGN.md, Beleg-Editoren) */
export function InvoiceEditorAbschnitte({ editor, anhaenge }: { editor: InvoiceEditorModel; anhaenge?: ReactNode }) {
  const { arbeitskostenAusweisen, attachmentsInEInvoice, bankverbindungen, contact, delivery, editable, error, format, kind, language } = editor;
  const { propertyRetention, quote, references, setArbeitskostenAusweisen, setAttachmentsInEInvoice, setDelivery, setFormat } = editor;
  const { setLanguage, setPropertyRetention, setReferences, touch } = editor;
  const { abschnitt, nachlauf } = useAbschnitteHalten((id: Abschnitt) => editor.abschnitt(id), ABSCHNITT_ID);
  const territoryDescription = editable && vatTerritory(contact?.land, contact?.plz, contact?.vatTerritory) ? TERRITORY_HINT_ID : undefined;
  const kurz = abschnitteKurz(editor);
  return (
    <Accordion style={nachlauf ? { marginBottom: nachlauf } : undefined}>
      {(!quote || bankverbindungen.length > 0) && (
        <EinklappAbschnitt titel="Zahlung" kurz={kurz.zahlung} ebene={2} {...abschnitt("zahlung")}>
          <Raster>
            <InvoicePaymentFields editor={editor} />
          </Raster>
        </EinklappAbschnitt>
      )}
      {quote && <InvoiceEditorPlan editor={editor} aufklappen={abschnitt("plan")} />}
      <EinklappAbschnitt titel={kind === "rechnung" || quote ? "Steuer und Währung" : "Steuer"} kurz={kurz.steuer} ebene={2} {...abschnitt("steuer")}>
        <Raster>
          <InvoiceTaxFields editor={editor} territoryDescription={territoryDescription} />
          {(kind === "rechnung" || quote) && <InvoiceCurrencyFields editor={editor} />}
        </Raster>
        {!quote && <PropertyRetentionField checked={propertyRetention} onChange={touch(setPropertyRetention)} inherited={!editable} />}
        <ArbeitskostenField checked={arbeitskostenAusweisen} onChange={setArbeitskostenAusweisen} />
      </EinklappAbschnitt>
      <EinklappAbschnitt titel="Bestellung und Lieferung" kurz={kurz.bezug} ebene={2} {...abschnitt("bezug")}>
        <Raster>
          <OrderReferenceFields value={references} onChange={touch(setReferences)} disabled={!editable} />
          <DeliveryAddressFields
            value={delivery}
            onChange={touch(setDelivery)}
            customerLand={contact?.land}
            saved={contact?.lieferanschriften ?? []}
            error={error}
            disabled={!editable}
          />
        </Raster>
      </EinklappAbschnitt>
      <EinklappAbschnitt titel={quote ? "Sprache" : "Rechnungsart, E-Rechnung und Sprache"} kurz={kurz.dokument} ebene={2} {...abschnitt("dokument")}>
        <Raster>
          <InvoiceVariantFields editor={editor} />
          {!quote && <InvoiceFormatField value={format} onChange={touch(setFormat)} style={{ gridColumn: "1 / -1" }} />}
          {!quote && <AttachmentsInEInvoiceField checked={attachmentsInEInvoice} onChange={touch(setAttachmentsInEInvoice)} />}
          <Field
            label="Sprache"
            hint="Texte im PDF und in der E-Mail; die E-Rechnung selbst bleibt maschinenlesbar wie gehabt."
            style={{ gridColumn: "1 / -1" }}
          >
            {(control) => (
              <Select
                {...control}
                name="language"
                value={language}
                options={[
                  { value: "de", label: "Deutsch" },
                  { value: "en", label: "Englisch" },
                ]}
                disabled={!editable}
                onChange={(value) => touch(setLanguage)(value as "de" | "en")}
              />
            )}
          </Field>
        </Raster>
      </EinklappAbschnitt>
      {anhaenge}
    </Accordion>
  );
}

const Raster = ({ children }: { children: ReactNode }) => <div className="form-grid">{children}</div>;

/** Was in den Abschnitten gesetzt ist, für ihre Überschriften */
function abschnitteKurz(editor: InvoiceEditorModel): Record<Exclude<Abschnitt, "plan">, string> {
  const { alreadyPaid, arbeitskostenAusweisen, attachmentsInEInvoice, currencyCode, delivery, dueDate, exchangeRate, foreign, format } = editor;
  const { hasIssueDate, kind, language, paymentMethod, paymentTermDays, propertyRetention, quote, references, skonto, taxTreatment, variant } = editor;
  return {
    zahlung: zahlungKurz({
      rechnung: kind === "rechnung",
      zahlungsart: alreadyPaid ? "bereits_bezahlt" : paymentMethod,
      tage: paymentTermDays,
      faellig: hasIssueDate ? dueDate : null,
      skonto: skonto.stufen.length > 0,
      factoring: paymentMethod === "ueberweisung" && !!editor.factoring,
    }),
    steuer: steuerKurz({
      behandlung: TAX_TREATMENTS[taxTreatment].kurz,
      waehrung: kind === "rechnung" || quote ? currencyCode : null,
      kurs: foreign && !quote ? exchangeRate : "",
      grundstueck: !quote && propertyRetention,
      arbeitskosten: arbeitskostenAusweisen,
    }),
    bezug: bezugKurz({ ...references, delivery: delivery.art !== "kunde" }),
    dokument: dokumentKurz({
      art: kind === "rechnung" ? (variant ? VARIANT_TITLE[variant] : "Rechnung") : null,
      format: quote ? null : format,
      anhaengeImXml: !quote && attachmentsInEInvoice,
      language,
    }),
  };
}
