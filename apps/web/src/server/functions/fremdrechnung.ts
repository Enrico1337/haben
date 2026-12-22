import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { UserError } from "../errors.ts";
import { authMiddleware } from "../middleware.ts";
import { kleinunternehmerStand as kleinunternehmerAenderungen, listContactChoices, loadCompany } from "../modules/stammdaten/index.ts";
import { angabenFuerAusBeleg, assertOutgoingOpen, outgoingEntry, rechnungUebernommen } from "../modules/belege/index.ts";
import { kleinunternehmerStand, startInHaben } from "../modules/auswertungen/index.ts";
import { archiveKorrekturVorStart } from "../modules/archiv/index.ts";
import { voranmeldungDesTags } from "../modules/umsatzsteuer/index.ts";
import {
  adoptForeignCancellationFile,
  adoptForeignCorrectionFile,
  adoptForeignInvoiceFile,
  adoptKorrekturVorStartFile,
  type ForeignCancellationInput,
  type ForeignCorrectionInput,
  foreignInvoiceProposal,
  type ForeignInvoiceInput,
  UmsatzgrenzeError,
} from "../modules/rechnungen/index.ts";

/** Wie bei Belegen: höchstens 20 MB, ein Original je Rechnung */
const MAX_SIZE = 20 * 1024 * 1024;

function fileOf(data: unknown): File {
  if (!(data instanceof FormData)) throw new UserError("FormData erwartet");
  const file = data.get("file");
  if (!(file instanceof File)) throw new UserError("Keine Datei ausgewählt.");
  if (file.size > MAX_SIZE) throw new UserError(`${file.name}: größer als 20 MB.`);
  return file;
}

/**
 * Vorschlag aus der Datei (E-Rechnung, falls eingebettet) und die Kunden zur Auswahl; gespeichert wird nichts. Wartet die Datei
 * unter „Zu übernehmen“ (Feld `postfach`), kommen die Angaben dazu, die ein Fremdsystem über die REST-API mitgeschickt hat.
 */
export const readForeignInvoice = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => ({ file: fileOf(data), postfach: postfachOf(data) }))
  .handler(async ({ data }) => {
    const bytes = new Uint8Array(await data.file.arrayBuffer());
    const eintrag = data.postfach ? await outgoingEntry(data.postfach) : null;
    // Bei einer Gutschrift aus dem Beleg fehlende Kundenangaben aus dem Ausstellernamen ergänzen (#2584)
    const angaben = eintrag ? await angabenFuerAusBeleg(eintrag) : null;
    const proposal = await foreignInvoiceProposal({ bytes, filename: data.file.name, mimeType: data.file.type }, angaben, startInHaben);
    return {
      proposal,
      /** Bei einer Korrektur vor dem Start die Voranmeldung ihres Datums, für den Hinweis bei Soll (#2911) */
      voranmeldung: proposal.vorStart ? await voranmeldungDesTags(proposal.issueDate) : null,
      customers: await listContactChoices("kunde"),
      /** Bestimmt, welche Steuerbehandlungen das Formular anbietet */
      kleinunternehmer: (await loadCompany()).kleinunternehmer,
      /** Nach dem Wechsel zur Regelbesteuerung: § 19 für eine Leistung aus der Kleinunternehmerzeit (#2014) */
      kleinunternehmerStand: await kleinunternehmerAenderungen(),
    };
  });

/** Datei als Original und die Angaben als JSON im Feld `feld` */
function fileWithJson(data: unknown, feld: string): { file: File; parsed: unknown } {
  const file = fileOf(data);
  const raw = (data as FormData).get(feld);
  if (typeof raw !== "string") throw new UserError("Angaben zur Rechnung fehlen.");
  try {
    return { file, parsed: JSON.parse(raw) };
  } catch {
    throw new UserError("Angaben zur Rechnung sind kein gültiges JSON.");
  }
}

/** Der wartende Eintrag unter „Zu übernehmen“, aus dem die Datei kommt und der danach als übernommen gilt; ohne Eintrag null */
function postfachOf(data: unknown): string | null {
  const postfach = (data as FormData).get("postfach");
  if (postfach === null || postfach === "") return null;
  const parsed = z.uuid().safeParse(postfach);
  if (!parsed.success) throw new UserError("Unbekannter Eintrag unter „Zu übernehmen“.");
  return parsed.data;
}

/** Legt die geprüfte Rechnung an: Datei als Original, Angaben als JSON im Feld `rechnung` */
export const adoptForeignInvoiceFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => ({ ...fileWithJson(data, "rechnung"), postfach: postfachOf(data) }))
  .handler(async ({ data, context }) => {
    const bytes = new Uint8Array(await data.file.arrayBuffer());
    if (data.postfach) await assertOutgoingOpen(data.postfach);
    const rechnung = data.parsed as ForeignInvoiceInput;
    try {
      const { id } = await adoptForeignInvoiceFile(
        context.user.id,
        rechnung,
        {
          bytes,
          filename: data.file.name,
          mimeType: data.file.type,
        },
        kleinunternehmerStand,
        rechnungUebernommen(context.user.id, { postfach: data.postfach, art: rechnung?.art }),
      );
      return { status: "final" as const, id };
    } catch (error) {
      if (!(error instanceof UmsatzgrenzeError)) throw error;
      return {
        status: "umsatzgrenze" as const,
        umsatz: error.umsatz,
        rechnung: error.rechnung,
        grenze: error.grenze,
        vorjahresumsatz: error.vorjahresumsatz,
      };
    }
  });

/** Übernimmt das Storno einer Fremdsystem-Rechnung (#1900): Datei als Original, Rechnung, Nummer und Datum als JSON im Feld `storno` */
export const adoptForeignCancellationFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => ({ ...fileWithJson(data, "storno"), postfach: postfachOf(data) }))
  .handler(async ({ data, context }) => {
    const bytes = new Uint8Array(await data.file.arrayBuffer());
    if (data.postfach) await assertOutgoingOpen(data.postfach);
    return adoptForeignCancellationFile(
      context.user.id,
      data.parsed as ForeignCancellationInput,
      { bytes, filename: data.file.name, mimeType: data.file.type },
      rechnungUebernommen(context.user.id, { postfach: data.postfach }),
    );
  });

/** Übernimmt die Korrektur einer übernommenen Fremdsystem-Rechnung (#3108): Datei als Original, Rechnung, Nummer und Datum als JSON im Feld `korrektur` */
export const adoptForeignCorrectionFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => ({ ...fileWithJson(data, "korrektur"), postfach: postfachOf(data) }))
  .handler(async ({ data, context }) => {
    const bytes = new Uint8Array(await data.file.arrayBuffer());
    if (data.postfach) await assertOutgoingOpen(data.postfach);
    return adoptForeignCorrectionFile(
      context.user.id,
      data.parsed as ForeignCorrectionInput,
      { bytes, filename: data.file.name, mimeType: data.file.type },
      rechnungUebernommen(context.user.id, { postfach: data.postfach }),
    );
  });

const korrekturVorStartFeld = z.object({
  /** Nur zum Buchen; das Archiv braucht keinen Kunden */
  contactId: z.uuid().optional(),
  number: z.string(),
  issueDate: z.iso.date(),
  /** Im alten Programm bezahlt: Haben bucht die Minderung; sonst legt es das Original nur im Archiv ab */
  bezahlt: z.boolean(),
});

/**
 * Storno oder Korrektur zu einer Rechnung vor dem Start in Haben (#2911): Datei als Original, Kunde, Nummer, Datum und
 * „bezahlt“ als JSON im Feld `korrektur`. Bezahlt bucht Haben sie, unbezahlt legt es sie im Archiv ab.
 */
export const adoptKorrekturVorStartFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => {
    const { file, parsed } = fileWithJson(data, "korrektur");
    const korrektur = korrekturVorStartFeld.safeParse(parsed);
    if (!korrektur.success) throw new UserError("Angaben zur Korrektur fehlen.");
    return { file, korrektur: korrektur.data, postfach: postfachOf(data) };
  })
  .handler(async ({ data, context }) => {
    const file = { bytes: new Uint8Array(await data.file.arrayBuffer()), filename: data.file.name, mimeType: data.file.type };
    if (data.postfach) await assertOutgoingOpen(data.postfach);
    const { bezahlt, contactId, number, issueDate } = data.korrektur;
    if (!bezahlt) {
      await archiveKorrekturVorStart(context.user.id, { number, issueDate }, file, data.postfach);
      return { status: "archiviert" as const };
    }
    if (!contactId) throw new UserError("Der Kunde fehlt.");
    const { id } = await adoptKorrekturVorStartFile(
      context.user.id,
      { contactId, number, issueDate, bezahlt },
      file,
      startInHaben,
      rechnungUebernommen(context.user.id, { postfach: data.postfach }),
    );
    return { status: "final" as const, id };
  });
