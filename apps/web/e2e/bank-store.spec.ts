import { expect, test } from "@playwright/test";
import { databaseUrlFuer, portFuer } from "./durchlaeufe.ts";
import { einrichten } from "./einrichtung.ts";
import { aufgeklappt, gehe, warteAufSeite } from "./warten.ts";

/**
 * Konto eines verbundenen App Stores oder von Google Play (#2900), von Etsy Payments oder Amazon (#3138): Zwischen zwei Abrufen
 * steht es nicht auf „Veraltet“, solange der Abruf ohne Fehler lief. Schlägt er fehl, führen Status, Hinweis und Knopf zur
 * Verbindung unter Einstellungen › Bank. Ein Zahlungsdienstleister-Konto ohne Verbindung bleibt bei „Veraltet“ und
 * „Datei importieren“.
 */

const DURCHLAUF = "bank-store";
const FEHLER = "Abruf fehlgeschlagen: Zugriff abgelehnt: does not have storage.objects.list access";
const AMAZON_FEHLER = "Zugriff abgelehnt: Refresh-Token ungültig";
const vor = (tage: number) => new Date(Date.now() - tage * 86_400_000);

/** Die E2E-Datenbank dieses Durchlaufs, die auch der Server nutzt */
async function verbinden() {
  const url = databaseUrlFuer(DURCHLAUF);
  if (!new URL(url).pathname.endsWith("bank_store_e2e")) throw new Error("Eigene E2E-Datenbank fehlt.");
  Object.assign(process.env, {
    DATABASE_URL: url,
    BETTER_AUTH_URL: `http://localhost:${portFuer(DURCHLAUF)}`,
    BETTER_AUTH_SECRET: "e2e-geheimnis-mindestens-zweiunddreissig-zeichen",
    HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  });
  const { closeDatabase, schema } = await import("../src/server/db/index.ts");
  const { withActor } = await import("../src/server/db/actor.ts");
  const { encrypt } = await import("../src/server/crypto.ts");
  return { closeDatabase, schema, withActor, encrypt };
}

/** Eine Verbindung für den ganzen Test; `closeDatabase` beendet sie für das ganze Modul, danach ginge kein zweiter Aufruf mehr */
let verbunden: ReturnType<typeof verbinden> | null = null;
const datenbank = () => (verbunden ??= verbinden());
test.afterAll(async () => {
  if (verbunden) await (await verbunden).closeDatabase();
});

/** Drei Zahlungsdienstleister-Konten, deren letzter Bericht vor acht Tagen kam: App Store (Abruf vor zwei Tagen gelungen), Google Play (Abruf fehlgeschlagen) und SumUp (nur Dateien) */
async function kontenAnlegen(): Promise<{ appstore: string; googleplay: string; sumup: string }> {
  const { schema, withActor, encrypt } = await datenbank();
  return await withActor("system:bank-store-e2e", async (tx) => {
    const konten = await tx
      .insert(schema.bankAccounts)
      .values([
        { name: "App Store", purpose: "zahlungsdienstleister", provider: "appstore", ledgerIndex: 1 },
        { name: "Google Play", purpose: "zahlungsdienstleister", provider: "googleplay", ledgerIndex: 2 },
        { name: "SumUp", purpose: "zahlungsdienstleister", provider: "sumup", ledgerIndex: 3 },
      ])
      .returning({ id: schema.bankAccounts.id, name: schema.bankAccounts.name });
    for (const konto of konten)
      await tx.insert(schema.bankImports).values({
        bankAccountId: konto.id,
        filename: `${konto.name}-bericht.csv`,
        sha256: `e2e-${konto.name}`,
        format: konto.name === "SumUp" ? "sumup-csv" : "store-payout",
        periodFrom: vor(38).toISOString().slice(0, 10),
        periodTo: vor(8).toISOString().slice(0, 10),
        added: 3,
        skipped: 0,
        createdAt: vor(8),
      });
    // Platzhalter statt eines Schlüssels: Der Server ruft hier nichts ab (HABEN_SCHEDULER=off)
    const ciphertext = encrypt(new TextEncoder().encode("platzhalter"));
    await tx.insert(schema.storeConnections).values([
      {
        store: "appstore",
        config: { store: "appstore", issuerId: "57246542-96fe-1a63-e053-0824d011072a", keyId: "ABC123DEF4", vendorNumber: "12345678" },
        ciphertext,
        fetchFrom: "2026-01-01",
        lastSyncAt: vor(2),
      },
      {
        store: "googleplay",
        config: { store: "googleplay", bucket: "pubsite_prod_rev_01234567890123456789", clientEmail: "haben@projekt.iam.gserviceaccount.com" },
        ciphertext,
        fetchFrom: "2026-01-01",
        lastSyncAt: vor(1),
        lastError: FEHLER,
      },
    ]);
    const id = (name: string) => konten.find((k) => k.name === name)!.id;
    return { appstore: id("App Store"), googleplay: id("Google Play"), sumup: id("SumUp") };
  });
}

/**
 * Zwei Konten, deren letzter Import vor 20 Tagen war: Etsy Payments (wöchentlicher Abruf vor zwei Tagen gelungen, Frist 14 Tage)
 * und Amazon.de (täglicher Zeitplan, Prüfung fehlgeschlagen)
 */
async function marktplaetzeAnlegen(): Promise<{ etsy: string; amazon: string }> {
  const { schema, withActor, encrypt } = await datenbank();
  return await withActor("system:bank-store-e2e", async (tx) => {
    const konten = await tx
      .insert(schema.bankAccounts)
      .values([
        { name: "Etsy Payments", purpose: "zahlungsdienstleister", provider: "etsy", ledgerIndex: 4 },
        { name: "Amazon.de", purpose: "zahlungsdienstleister", provider: "amazon", marketplace: "Amazon.de", ledgerIndex: 5 },
      ])
      .returning({ id: schema.bankAccounts.id, name: schema.bankAccounts.name });
    for (const konto of konten)
      await tx.insert(schema.bankImports).values({
        bankAccountId: konto.id,
        filename: `${konto.name}-bericht.csv`,
        sha256: `e2e-${konto.name}`,
        format: konto.name === "Amazon.de" ? "amazon-settlement" : "etsy-ledger",
        periodFrom: vor(50).toISOString().slice(0, 10),
        periodTo: vor(20).toISOString().slice(0, 10),
        added: 3,
        skipped: 0,
        createdAt: vor(20),
      });
    // Platzhalter statt Zugangsdaten: Der Server ruft hier nichts ab (HABEN_SCHEDULER=off)
    const geheimnis = (inhalt: object) => encrypt(new TextEncoder().encode(JSON.stringify(inhalt)));
    await tx.insert(schema.etsyConnections).values({
      keystring: "e2eschluessel",
      shopId: "12345678",
      shopName: "E2E-Shop",
      ciphertext: geheimnis({ sharedSecret: "platzhalter", accessToken: "a", refreshToken: "r" }),
      fetchFrom: "2026-01-01",
      abrufStart: "2026-01-01",
      rhythmus: "woechentlich",
      lastSyncAt: vor(2),
    });
    await tx.insert(schema.amazonSpConnections).values({
      keyHint: "A1B2",
      ciphertext: geheimnis({ clientId: "platzhalter", clientSecret: "platzhalter", refreshToken: "platzhalter" }),
      pruefIntervall: "taeglich",
      aktiv: true,
      lastCheckAt: vor(1),
      lastError: AMAZON_FEHLER,
    });
    const id = (name: string) => konten.find((k) => k.name === name)!.id;
    return { etsy: id("Etsy Payments"), amazon: id("Amazon.de") };
  });
}

test("Store-, Etsy- und Amazon-Konto: kein „Veraltet“ nach gelungenem Abruf, bei Fehlschlag der Weg zur Verbindung", async ({ page }) => {
  await einrichten(page);
  const details = page.getByRole("region", { name: "Google Play und App Store" }).locator("details");
  await test.step("Bei der ersten Einrichtung bleiben die Eingaben beim Zuklappen erhalten", async () => {
    await gehe(page, "/einstellungen?bereich=bank#stores");
    await aufgeklappt(details);
    await details.getByLabel("Cloud-Storage-URI").fill("gs://beispiel");
    await details.locator("summary").click();
    await expect(details).toHaveJSProperty("open", false);
    await details.locator("summary").click();
    await aufgeklappt(details);
    await expect(details.getByLabel("Cloud-Storage-URI")).toHaveValue("gs://beispiel");
  });

  const konten = await kontenAnlegen();
  const hinweis = page.locator(".konto-hinweis");

  await test.step("Alle Konten: nur Google Play und SumUp brauchen die Person, App Store nicht", async () => {
    await gehe(page, "/bank?konto=alle");
    await expect(hinweis).toContainText("2 Konten brauchen dich: Google Play (Fehlgeschlagen) und SumUp (Veraltet).");
  });

  await test.step("App Store: Abruf vor zwei Tagen, Bericht vor acht: kein Status, kein Hinweis, kein „Jetzt abrufen“ am Konto", async () => {
    await gehe(page, `/bank?konto=${konten.appstore}`);
    await expect(hinweis).toHaveCount(0);
    const stand = page.locator(".page-head");
    await expect(stand).toContainText(/App Store · \d\d\.\d\d\./);
    await expect(stand.getByRole("button", { name: "Jetzt abrufen" })).toHaveCount(0);
    // Dateien bleiben möglich: Ein Store-Konto kann zusätzlich Berichte von Hand bekommen
    await expect(stand.getByRole("button", { name: "Datei importieren" })).toBeVisible();
  });

  await test.step("Google Play: „Fehlgeschlagen“, der Knopf im Hinweis führt zur Store-Verbindung", async () => {
    await gehe(page, `/bank?konto=${konten.googleplay}`);
    await expect(hinweis).toContainText(
      `Google Play: Der letzte Abruf ist fehlgeschlagen: Zugriff abgelehnt: does not have storage.objects.list access. Prüfe die Store-Verbindung.`,
    );
    await expect(hinweis.getByRole("button", { name: "Datei importieren" })).toHaveCount(0);
    await hinweis.getByRole("button", { name: "Zur Store-Verbindung" }).click();
    await expect(page).toHaveURL(/bereich=bank.*#stores$/);
    await aufgeklappt(details);
    await expect(details.getByText(FEHLER)).toBeVisible();
  });

  await test.step("SumUp ohne Verbindung: „Veraltet“ mit Datei wie bisher", async () => {
    await gehe(page, `/bank?konto=${konten.sumup}`);
    await expect(hinweis).toContainText("SumUp: Der letzte Stand ist vom");
    await expect(hinweis).toContainText("Importiere eine neuere Datei oder verbinde das Konto.");
    await expect(hinweis.getByRole("button", { name: "Datei importieren" })).toBeVisible();
  });

  const zeile = (name: string) => page.locator(".verbindungen-gruppe tr").filter({ hasText: name });
  await test.step("Verbindungen: Store-Konten ohne Abruf am Konto, Google Play mit dem Knopf zur Store-Verbindung", async () => {
    await gehe(page, "/einstellungen?bereich=bank");
    await expect(zeile("Google Play")).toContainText("Fehlgeschlagen");
    await expect(zeile("Google Play").getByRole("button", { name: "Zur Store-Verbindung" })).toBeVisible();
    await expect(zeile("App Store")).toContainText("Aktiv");
    await expect(zeile("App Store")).not.toContainText("Veraltet");
    for (const store of ["App Store", "Google Play"]) await expect(page.getByRole("button", { name: `${store} jetzt abrufen` })).toHaveCount(0);
    await expect(zeile("SumUp")).toContainText("Veraltet");
  });

  await test.step("Auch nach dem Zuklappen öffnet die Schaltfläche die Store-Verbindung wieder", async () => {
    await zeile("App Store").getByRole("button", { name: "App Store", exact: true }).click();
    await expect(page).toHaveURL(/bereich=bank.*#stores$/);
    await aufgeklappt(details);
    await details.locator("summary").click();
    await expect(details).toHaveJSProperty("open", false);
    await zeile("Google Play").getByRole("button", { name: "Zur Store-Verbindung" }).click();
    await aufgeklappt(details);
  });

  await test.step("Beim Zuklappen der Stores bleiben die Eingaben zur Etsy-Einrichtung erhalten", async () => {
    await gehe(page, "/einstellungen?bereich=bank#etsy");
    const etsy = page.getByRole("region", { name: "Etsy Payments" }).locator("details");
    await aufgeklappt(etsy);
    await aufgeklappt(details);
    const schluessel = etsy.getByLabel("App-Schlüssel (keystring)");
    await schluessel.fill("e2eschluessel");
    await details.locator("summary").click();
    await expect(details).toHaveJSProperty("open", false);
    await warteAufSeite(page);
    await expect(schluessel).toHaveValue("e2eschluessel");
  });

  // Erst jetzt, weil die Einrichtung von Etsy im Schritt davor eine Etsy-Verbindung ausschließt
  const markt = await marktplaetzeAnlegen();
  const amazonAbschnitt = page.getByRole("region", { name: "Amazon-Abrechnungen" }).locator("details");

  await test.step("Alle Konten: Amazon.de braucht die Person, Etsy Payments nicht", async () => {
    await gehe(page, "/bank?konto=alle");
    await expect(hinweis).toContainText("3 Konten brauchen dich: Amazon.de (Fehlgeschlagen), Google Play (Fehlgeschlagen) und SumUp (Veraltet).");
    await expect(hinweis).not.toContainText("Etsy Payments");
  });

  await test.step("Etsy Payments: Abruf vor zwei Tagen, letzter Import vor 20, Frist 14 Tage: kein Status, kein „Jetzt abrufen“ am Konto", async () => {
    await gehe(page, `/bank?konto=${markt.etsy}`);
    await expect(hinweis).toHaveCount(0);
    const stand = page.locator(".page-head");
    await expect(stand).toContainText(/Etsy · \d\d\.\d\d\./);
    await expect(stand.getByRole("button", { name: "Jetzt abrufen" })).toHaveCount(0);
    await expect(stand.getByRole("button", { name: "Datei importieren" })).toBeVisible();
  });

  await test.step("Amazon.de: „Fehlgeschlagen“, der Knopf im Hinweis führt zur Verbindung", async () => {
    await gehe(page, `/bank?konto=${markt.amazon}`);
    await expect(hinweis).toContainText(`Amazon.de: Der letzte Abruf ist fehlgeschlagen: ${AMAZON_FEHLER}. Prüfe die Verbindung.`);
    await hinweis.getByRole("button", { name: "Zur Verbindung" }).click();
    await expect(page).toHaveURL(/bereich=bank.*#amazon$/);
    await aufgeklappt(amazonAbschnitt);
  });

  await test.step("Verbindungen: Etsy Payments aktiv, Amazon.de mit dem Knopf zur Verbindung, auch nach dem Zuklappen", async () => {
    await gehe(page, "/einstellungen?bereich=bank");
    await expect(zeile("Etsy Payments")).toContainText("Aktiv");
    await expect(zeile("Etsy Payments")).not.toContainText("Veraltet");
    await expect(zeile("Amazon.de")).toContainText("Fehlgeschlagen");
    await zeile("Amazon.de").getByRole("button", { name: "Zur Verbindung" }).click();
    await expect(page).toHaveURL(/bereich=bank.*#amazon$/);
    await aufgeklappt(amazonAbschnitt);
    await amazonAbschnitt.locator("summary").click();
    await expect(amazonAbschnitt).toHaveJSProperty("open", false);
    await zeile("Amazon.de").getByRole("button", { name: "Zur Verbindung" }).click();
    await aufgeklappt(amazonAbschnitt);
  });
});
