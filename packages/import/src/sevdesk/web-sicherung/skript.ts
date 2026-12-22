import { kalenderjahrZeitraum } from "@haben/core/wirtschaftsjahr";
import { SevdeskClient } from "../client.ts";
import { isStatus } from "../error.ts";
import { type AufzeichnungsZustand, aufzeichnenderFetch, type SevWebSpeicher } from "./aufzeichnung.ts";
import type { SevWebAntwort } from "./format.ts";
import { laufFortsetzen, type SevWebLauf, sevWebKonto } from "./lauf.ts";
import { sevdeskSicherungsplan } from "./plan.ts";
import { datevLinkImBrowser, pruefeSevdeskAnfrage } from "./pruefung.ts";
import { teilBauen, teileFuerHaben } from "./teile.ts";

/*
 * Einstieg des Sicherungsskripts für sevDesk (#3629). Der Build von apps/web bündelt diese Datei mit dem SevdeskClient
 * zu /sevdesk-sicherung.js (festeSkripte in apps/web/vite.config.ts); die Anleitung steht dort und in docs/sevdesk.md.
 *
 * Ablauf: Der Plan ruft über den Client alles ab, was der Umzug braucht. Jede Antwort landet in IndexedDB der Seite
 * my.sevdesk.de. Läuft die Sitzung ab (401), hält das Skript an; nach dem Neuladen setzt es mit demselben Speicher fort
 * und fragt nichts doppelt. Am Ende lädt es die ZIP-Teile herunter, danach die DATEV-Exporte je Jahr.
 */

const DB_NAME = "haben-sevdesk-sicherung";
const PAUSE_MS = 100;

const log = (...args: unknown[]) => console.log("[Haben-Sicherung]", ...args);

const anfrage = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function oeffnen(): Promise<IDBDatabase> {
  const req = indexedDB.open(DB_NAME, 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore("antworten");
    req.result.createObjectStore("lauf");
  };
  return anfrage(req);
}

function speicher(db: IDBDatabase): SevWebSpeicher {
  return {
    lesen: (schluessel) => anfrage(db.transaction("antworten").objectStore("antworten").get(schluessel)),
    schreiben: async (schluessel, antwort) => {
      await anfrage(db.transaction("antworten", "readwrite").objectStore("antworten").put(antwort, schluessel));
    },
  };
}

const berlinTag = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(d);

/** Kennung des angemeldeten sevDesk-Kontos, immer frisch vom Netz (nie aus dem Speicher); null bei abgelaufener Sitzung */
async function kontoKennung(): Promise<string | null> {
  const url = new URL("/api/v1/SevClient", location.origin);
  pruefeSevdeskAnfrage("GET", url, location.origin);
  const res = await window.fetch(url, { headers: { Accept: "application/json" }, credentials: "same-origin" });
  if (res.status === 401) return null;
  const konto = res.ok ? sevWebKonto(await res.json()) : null;
  if (!konto) throw new Error(`sevDesk nennt das angemeldete Konto nicht (GET /SevClient: ${res.status}).`);
  return konto;
}

/** Fortsetzen, wenn ein unfertiger Lauf desselben Kontos jünger als ein Tag ist; sonst neu beginnen und den Speicher leeren */
async function laufHolen(db: IDBDatabase, konto: string): Promise<{ lauf: SevWebLauf; fortgesetzt: boolean }> {
  const alt = (await anfrage(db.transaction("lauf").objectStore("lauf").get("lauf"))) as Partial<SevWebLauf> | undefined;
  if (laufFortsetzen(alt, konto, Date.now())) return { lauf: alt, fortgesetzt: true };
  if (alt && !alt.fertig && alt.konto !== konto) log("Der angefangene Lauf gehört zu einem anderen sevDesk-Konto; beginne neu.");
  const tx = db.transaction(["antworten", "lauf"], "readwrite");
  tx.objectStore("antworten").clear();
  const jetzt = new Date();
  const lauf: SevWebLauf = { id: crypto.randomUUID(), erstellt: jetzt.toISOString(), stichtag: berlinTag(jetzt), konto, teile: false, jahre: [], datev: [] };
  tx.objectStore("lauf").put(lauf, "lauf");
  await anfrage(tx.objectStore("lauf").get("lauf"));
  return { lauf, fortgesetzt: false };
}

const laufSpeichern = (db: IDBDatabase, lauf: SevWebLauf) => anfrage(db.transaction("lauf", "readwrite").objectStore("lauf").put(lauf, "lauf"));

function herunterladen(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Teilt nach Größe ein (erster Durchgang über den Speicher), baut dann jeden Teil einzeln und lädt ihn herunter */
async function teileHerunterladen(db: IDBDatabase, lauf: SevWebLauf) {
  const groessen: [string, number][] = [];
  await new Promise<void>((resolve, reject) => {
    const req = db.transaction("antworten").objectStore("antworten").openCursor();
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return resolve();
      groessen.push([String(cursor.key), (cursor.value as SevWebAntwort).body.byteLength]);
      cursor.continue();
    };
  });
  const teile = teileFuerHaben(groessen);
  const lesen = speicher(db).lesen;
  for (const [n, schluessel] of teile.entries()) {
    const antworten: [string, SevWebAntwort][] = [];
    for (const s of schluessel) antworten.push([s, (await lesen(s))!]);
    const kopf = { sicherung: lauf.id, erstellt: lauf.erstellt, stichtag: lauf.stichtag, origin: location.origin };
    const name = `sevdesk-sicherung-${lauf.stichtag}-teil-${String(n + 1).padStart(2, "0")}.zip`;
    herunterladen(new Blob([teilBauen(kopf, n + 1, teile.length, antworten) as Uint8Array<ArrayBuffer>], { type: "application/zip" }), name);
    log(`${name} heruntergeladen (${schluessel.length} Antworten).`);
  }
  return teile.length;
}

/** DATEV-Export eines Jahres über einen Auftrag mit enshrineDocuments=false (DATEV_EXPORT_QUERY); der Auftrag liegt im Speicher */
async function datevExport(client: SevdeskClient, jahr: number) {
  const { von, bis } = kalenderjahrZeitraum(jahr);
  const jobId = await client.createDatevExportJob(von, bis);
  const hash = await client.datevExportProgressHash(jobId);
  // Höchstens 150 Abfragen alle zwei Sekunden, etwa fünf Minuten
  const fertig = async (rest: number): Promise<void> => {
    const stand = await client.datevExportProgress(hash);
    if (stand?.failure) throw new Error("sevDesk meldet einen Fehler beim Export.");
    if ((stand?.percent ?? 0) >= 100) return;
    if (rest === 0) throw new Error("Der Export ist nach fünf Minuten nicht fertig.");
    await new Promise((r) => setTimeout(r, 2000));
    return fertig(rest - 1);
  };
  await fertig(150);
  const info = await client.datevExportDownloadInfo(jobId);
  const name = `sevdesk-datev-${jahr}.zip`;
  try {
    herunterladen(new Blob([(await client.datevExportDownload(info.link)) as Uint8Array<ArrayBuffer>], { type: "application/zip" }), name);
    log(`DATEV-Export ${jahr} heruntergeladen (${name}).`);
  } catch (error) {
    if (!datevLinkImBrowser(error, info.link)) throw error;
    // Erlaubt der Dateispeicher kein fetch von dieser Seite, lädt der Browser die Datei über den geprüften Link selbst
    const link = document.createElement("a");
    link.href = info.link;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    log(`DATEV-Export ${jahr}: Download im Browser angestoßen (${info.filename ?? name}).`);
  }
}

function abgelaufenMelden(zustand: AufzeichnungsZustand) {
  if (zustand.abgelehnt) {
    console.error("[Haben-Sicherung] Angehalten: Das Skript wollte eine Anfrage senden, die es nicht darf:", zustand.abgelehnt);
    return;
  }
  console.warn(
    "[Haben-Sicherung] Angehalten: sevDesk hat die Anmeldung beendet (401, nach etwa einer Stunde üblich). " +
      "Lade die Seite neu (F5) und füge das Skript wieder ein. Es setzt an dieser Stelle fort, ohne etwas doppelt abzurufen.",
  );
}

export async function sicherungStarten(): Promise<void> {
  if (location.hostname !== "my.sevdesk.de") throw new Error("Bitte in my.sevdesk.de ausführen, angemeldet, in der Konsole der Entwicklerwerkzeuge.");
  const konto = await kontoKennung();
  if (!konto) return abgelaufenMelden({ abgelaufen: true, abgelehnt: null, ausNetz: 0, ausSpeicher: 0 });
  const db = await oeffnen();
  const { lauf, fortgesetzt } = await laufHolen(db, konto);
  log(fortgesetzt ? `Setze die Sicherung vom ${lauf.erstellt.slice(0, 16).replace("T", " ")} fort …` : "Neue Sicherung …");
  const baseUrl = `${location.origin}/api/v1`;
  const { fetch: aufzeichnend, zustand } = aufzeichnenderFetch({ fetch: window.fetch.bind(window), speicher: speicher(db), origin: location.origin, baseUrl });
  const client = new SevdeskClient({ apiKey: "web-sitzung", baseUrl, fetch: aufzeichnend, minIntervalMs: PAUSE_MS });
  try {
    if (!lauf.teile) {
      const ergebnis = await sevdeskSicherungsplan(client, { stichtag: lauf.stichtag, melde: log });
      log(`Abgerufen: ${zustand.ausNetz} Anfragen, ${zustand.ausSpeicher} aus dem Speicher. Lade die Teile herunter …`);
      const anzahl = await teileHerunterladen(db, lauf);
      if (ergebnis.fehler.length) console.warn("[Haben-Sicherung] Nicht abgerufen (Haben nennt sie nach dem Hochladen):", ergebnis.fehler);
      Object.assign(lauf, { teile: true, jahre: ergebnis.jahre, datev: [] });
      await laufSpeichern(db, lauf);
      log(`${anzahl} Teil(e) heruntergeladen. Jetzt die DATEV-Exporte der Jahre ${ergebnis.jahre.join(", ") || "(keine)"} …`);
    }
    const jahre = lauf.jahre.filter((j) => !lauf.datev.includes(j));
    for (const jahr of jahre) {
      try {
        await datevExport(client, jahr);
        lauf.datev.push(jahr);
        await laufSpeichern(db, lauf);
      } catch (error) {
        if (isStatus(error, 401)) throw error;
        console.warn(`[Haben-Sicherung] DATEV-Export ${jahr} nicht geholt:`, error);
      }
    }
    await laufSpeichern(db, { ...lauf, fertig: true });
    // Die Buchhaltungsdaten stehen jetzt in den heruntergeladenen Dateien; im Browser von my.sevdesk.de bleiben sie nicht
    await anfrage(db.transaction("antworten", "readwrite").objectStore("antworten").clear());
    log(
      "Fertig. Lade in Haben unter Einstellungen › Import › sevDesk alle Teile der Sicherung hoch, danach die DATEV-Exporte im Schritt „DATEV-Export übernehmen“.",
    );
  } catch (error) {
    if (zustand.abgelaufen || zustand.abgelehnt || isStatus(error, 401)) return abgelaufenMelden(zustand);
    throw error;
  }
}

void sicherungStarten().catch((error: unknown) => console.error("[Haben-Sicherung]", error));
