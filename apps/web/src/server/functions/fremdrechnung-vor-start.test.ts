import { describe, expect, it, vi } from "vitest";
import { actor, datei, firma, korrekturdatum, korrekturVorStartUmgebung, m } from "../modules/archiv/test-korrektur-vor-start.ts";
import { leeren, testDatabaseUrl } from "../test-db.ts";

/* Bezahlte Korrektur zu einer Rechnung vor dem Start, die auch als Beleg hereinkam (#3543); HTTP-Laufzeit ersetzt wie in fremdrechnung-beleg.test.ts */
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: (pruefen: (wert: unknown) => unknown) => ({
        handler: (h: (args: { data: unknown; context: unknown }) => unknown) => async (args: { data: unknown; context: unknown }) =>
          h({ ...args, data: pruefen(args.data) }),
      }),
    }),
  }),
}));
vi.mock("../middleware.ts", () => ({ authMiddleware: {} }));

type Aufruf = (args: { data: FormData; context: unknown }) => Promise<{ status: string; id: string }>;

describe.skipIf(!testDatabaseUrl)("Korrektur vor dem Start hochladen erledigt den Beleg derselben Datei (Postgres, #3543)", () => {
  korrekturVorStartUmgebung();

  it("legt den offenen Beleg ab", async () => {
    await leeren(m.sql)`truncate documents cascade`;
    const contactId = await firma({ kontenrahmen: "SKR04", versteuerung: "soll" });
    const { bytes, filename, mimeType } = await datei();
    const belege = await import("../modules/belege/index.ts");
    const { id: belegId } = await belege.uploadDocument(actor, { bytes, filename });
    const data = new FormData();
    data.set("file", new File([new Uint8Array(bytes)], filename, { type: mimeType }));
    data.set("korrektur", JSON.stringify({ contactId, number: "SHOP-S-1042", issueDate: korrekturdatum, bezahlt: true }));
    const { adoptKorrekturVorStartFn } = await import("./fremdrechnung.ts");
    const { id } = await (adoptKorrekturVorStartFn as unknown as Aufruf)({ data, context: { user: { id: actor } } });
    expect(await m.sql`select abgelegt_grund from documents where id = ${belegId}`).toEqual([{ abgelegt_grund: "ausgangsrechnung" }]);
    expect(await belege.belegErkennung(belegId)).toMatchObject({ rechnungId: id, rechnungStorniert: false });
  }, 60_000);
});
