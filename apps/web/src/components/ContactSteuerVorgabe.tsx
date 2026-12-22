import { KEINE_KONTAKT_VORGABE, KEINE_KONTAKT_VORGABE_GRUND, type Section4Provision, TAX_TREATMENTS, type TaxTreatment } from "@haben/core";
import { befreiungsOptionen } from "./BefreiungFelder.tsx";
import { Field } from "./Field.tsx";
import { treatmentGroups } from "./OutgoingTaxFields.tsx";
import { Select, type SelectGroup, type SelectOption } from "./Select.tsx";

/** Die Vorgabe am Kontakt (#2512): Behandlung, leer = wie in den Firmendaten, und die Vorschrift bei „steuerfrei“ */
export interface SteuerVorgabe {
  taxTreatment: TaxTreatment | "";
  taxExemption: Section4Provision | null;
}

/** Für die Überschrift von „Weitere Angaben“: „Umsatzsteuer Bauleistung (§ 13b)“; leer ohne Vorgabe */
export const steuerVorgabeKurz = (taxTreatment: TaxTreatment | "") => (taxTreatment ? `Umsatzsteuer ${TAX_TREATMENTS[taxTreatment].kurz}` : "");

/**
 * Was am Kontakt anders ist als im Beleg: gesperrt, was nicht als Vorgabe taugt (KEINE_KONTAKT_VORGABE im Kern); den Grund
 * bei „mit Vorsteuerabzug“ wählt man im Beleg, am Kontakt steht nur bei „steuerfrei“ eine Vorschrift darunter
 */
const AM_KONTAKT: Partial<Record<TaxTreatment, Partial<SelectOption>>> = {
  ...Object.fromEntries(KEINE_KONTAKT_VORGABE.map((t) => [t, { disabledReason: KEINE_KONTAKT_VORGABE_GRUND }])),
  steuerfrei_vorsteuer: {
    description: "Ohne Umsatzsteuer, der Vorsteuerabzug bleibt, etwa für Ausrüstung oder Versorgung von Flugzeugen; den Grund wählst du im Beleg.",
  },
};

/** „wie in den Einstellungen“ vorn, darunter die Gruppen des Editors mit denselben Sperren für Kleinunternehmer; Gesperrtes ans Ende */
export function steuerVorgabeGruppen(kleinunternehmer: boolean): SelectGroup[] {
  const firma = kleinunternehmer ? TAX_TREATMENTS.kleinunternehmer.kurz : TAX_TREATMENTS.regulaer.kurz;
  const gruppen = treatmentGroups(kleinunternehmer).map(({ title, options }) => ({
    title,
    options: options
      .map((o) => ({ ...o, ...(o.disabledReason ? {} : AM_KONTAKT[o.value as TaxTreatment]) }))
      .sort((a, b) => Number(Boolean(a.disabledReason)) - Number(Boolean(b.disabledReason))),
  }));
  return [{ title: "Vorgabe", options: [{ value: "", label: "wie in den Einstellungen", description: `Neue Belege beginnen mit „${firma}“.` }] }, ...gruppen];
}

/** Über beide Spalten von „Weitere Angaben“: Die Vorschrift steht so direkt unter „Umsatzsteuer“, nicht in der Spalte daneben */
const VOLLE_BREITE = { gridColumn: "1 / -1" } as const;

const VORSCHRIFTEN: Record<string, Section4Provision> = { "14a": { number: "14", letter: "a" }, "21": { number: "21" } };

/**
 * Umsatzsteuer für neue Rechnungen, Angebote und Vorlagen an diesen Kunden (#2512). Nur eine Vorgabe: Im Beleg lässt sie sich
 * ändern, und ob die Voraussetzungen beim Kunden noch gelten, prüft man dort. Der Knopf der Auswahl schickt nichts ab; die
 * Werte gehen über die versteckten Felder mit dem Formular (kontaktEingaben in ContactForm.tsx).
 */
export function ContactSteuerVorgabe({
  value,
  onChange,
  kleinunternehmer,
}: {
  value: SteuerVorgabe;
  onChange: (value: SteuerVorgabe) => void;
  kleinunternehmer: boolean;
}) {
  const { taxTreatment, taxExemption } = value;
  const vorschrift = taxExemption ? `${taxExemption.number}${taxExemption.letter ?? ""}` : "";
  return (
    <>
      <Field
        label="Umsatzsteuer"
        style={VOLLE_BREITE}
        hint="Vorgabe für neue Rechnungen, Angebote und Vorlagen an diesen Kunden, etwa Bauleistung nach § 13b; im Beleg lässt sie sich ändern. Passt sie nicht zur Kleinunternehmerregelung, gilt die aus den Einstellungen."
      >
        {(control) => (
          <Select
            {...control}
            name="taxTreatment"
            value={taxTreatment}
            groups={steuerVorgabeGruppen(kleinunternehmer)}
            onChange={(treatment) => onChange({ taxTreatment: treatment as TaxTreatment | "", taxExemption: treatment === "steuerfrei" ? taxExemption : null })}
          />
        )}
      </Field>
      {taxTreatment === "steuerfrei" && (
        <Field
          label="Befreiungsvorschrift"
          style={VOLLE_BREITE}
          hint="Die Vorschrift für die Leistungen an diesen Kunden; neue Belege übernehmen sie samt Hinweis."
        >
          {(control) => (
            <Select
              {...control}
              name="taxExemption"
              value={vorschrift}
              options={befreiungsOptionen(taxExemption)}
              onChange={(key) => onChange({ taxTreatment, taxExemption: VORSCHRIFTEN[key] ?? (key === vorschrift ? taxExemption : null) })}
            />
          )}
        </Field>
      )}
      {/* Ein Fehler vom Server fokussiert das Feld mit seinem Namen, das nicht versteckt ist (ContactForm.tsx), also den Knopf */}
      <input type="hidden" name="taxTreatment" value={taxTreatment} />
      <input type="hidden" name="taxExemption" value={taxTreatment === "steuerfrei" && taxExemption ? JSON.stringify(taxExemption) : ""} />
    </>
  );
}
