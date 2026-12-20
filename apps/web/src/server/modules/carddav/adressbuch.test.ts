import { beforeEach, describe, expect, it, vi } from "vitest";
import { ladeAdressbuch, vergissAdressbuchFuerTests } from "./adressbuch.ts";

const stammdaten = vi.hoisted(() => ({ listContacts: vi.fn(), listAllContactPersons: vi.fn() }));
vi.mock("../stammdaten/index.ts", () => stammdaten);

describe("Zwischenspeicher des Adressbuchs", () => {
  beforeEach(() => vergissAdressbuchFuerTests());

  it("behält einen gescheiterten Bau nicht, die nächste Anfrage baut neu", async () => {
    stammdaten.listContacts.mockRejectedValueOnce(new Error("Datenbank kurz weg")).mockResolvedValue([]);
    stammdaten.listAllContactPersons.mockResolvedValue([]);
    const jetzt = Date.now();
    await expect(ladeAdressbuch(jetzt)).rejects.toThrow("Datenbank kurz weg");
    await expect(ladeAdressbuch(jetzt + 1)).resolves.toMatchObject({ entfernt: [] });
    expect(stammdaten.listContacts).toHaveBeenCalledTimes(2);
  });
});
