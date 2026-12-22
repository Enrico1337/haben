import { Field } from "./Field.tsx";
import { ibanAnzeige, IbanInput } from "./IbanInput.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

/** Für diese Rechnung geht die Überweisung an den hinterlegten Dritten. */
export function InvoiceFactoringFields({ editor }: { editor: InvoiceEditorModel }) {
  const { editable, error, factoring, setFactoring, touch } = editor;
  const change = touch(setFactoring);
  return (
    <>
      <div style={{ gridColumn: "1 / -1" }}>
        <label className="checkbox">
          <input
            name="factoring"
            type="checkbox"
            checked={factoring !== null}
            disabled={!editable}
            onChange={(event) => change(event.target.checked ? { name: "", iban: "", notice: "" } : null)}
          />
          Abweichender Zahlungsempfänger
        </label>
      </div>
      {factoring && (
        <>
          <Field label="Name des Zahlungsempfängers" error={error("factoringName")}>
            {(control) => (
              <input
                {...control}
                name="factoringName"
                value={factoring.name}
                maxLength={120}
                disabled={!editable}
                onChange={(event) => change({ ...factoring, name: event.target.value })}
              />
            )}
          </Field>
          <Field label="IBAN des Zahlungsempfängers" error={error("factoringIban")}>
            {(control) => (
              <IbanInput
                {...control}
                name="factoringIban"
                value={ibanAnzeige(factoring.iban)}
                autoCapitalize="off"
                spellCheck={false}
                maxLength={80}
                disabled={!editable}
                onChange={(iban) => change({ ...factoring, iban })}
              />
            )}
          </Field>
          <Field label="Kontoinhaber des Zahlungskontos (optional)" error={error("factoringAccountHolder")} style={{ gridColumn: "1 / -1" }}>
            {(control) => (
              <input
                {...control}
                name="factoringAccountHolder"
                value={factoring.accountHolder ?? ""}
                maxLength={120}
                disabled={!editable}
                onChange={(event) => change({ ...factoring, accountHolder: event.target.value })}
              />
            )}
          </Field>
          <Field
            label="Abtretungsvermerk"
            error={error("factoringNotice")}
            hint="Erscheint auf dem PDF und in der E-Rechnung."
            style={{ gridColumn: "1 / -1" }}
          >
            {(control) => (
              <textarea
                {...control}
                name="factoringNotice"
                value={factoring.notice}
                rows={3}
                maxLength={2000}
                disabled={!editable}
                onChange={(event) => change({ ...factoring, notice: event.target.value })}
              />
            )}
          </Field>
        </>
      )}
    </>
  );
}
