import {
  beitragsTeile,
  betriebeAktiv,
  euerErgebnis,
  euerTeilZuordnen,
  gewinnermittlungImJahr,
  type Cents,
  type EuerBetriebeZuordnung,
  type EuerLineKey,
  type EuerNichtAbziehbar,
  type EuerResult,
} from "@haben/core";
import { eq } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { depreciationForEuer, offeneAfa, vehicleWithdrawalsForEuer, withdrawalsForEuer } from "../buchhaltung/index.ts";
import { betriebJeKennung, listBetriebe, listCostCenters, type Betrieb } from "../kostenstellen/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { betriebeUstZahlungen } from "./betriebe-ust-zahlungen.ts";
import { euerAusJournal } from "./euer-journal.ts";
import { euerZeilenart } from "./kostenstellen-euer-summen.ts";

/*
 * Anlage EÜR je Betrieb (#484, Stufe 3): ein Durchlauf der EÜR aus dem Journal mit den Kostenanteilen je Buchung, gruppiert nach dem Betrieb
 * (Regeln und Begründung: packages/core/src/euer-betriebe.ts). Die Summe aller Betriebe ist je Zeile die gemeinsame EÜR, bei den Zeilen
 * „gezahlte“ und „erstattete Umsatzsteuer“ (aus betriebeUstZahlungen) der Saldo. Was die Kostenanteile je Zeile nicht erklären, trägt der
 * Rückfall-Betrieb. Die Monatswerte der gemeinsamen EÜR (`monthly`) fehlen je Betrieb: Sie gehören nicht zur Anlage EÜR.
 */

export interface BetriebEuer {
  euer: EuerResult;
  /** Wirkung auf den Gewinn (Einnahmen minus Ausgaben), die Haben dem Rückfall-Betrieb nur mangels Zuordnung zurechnet; bei den anderen 0 */
  ohneZuordnung: Cents;
  hinweise: string[];
}

export type BetriebeZuordnung = EuerBetriebeZuordnung & { betriebe: Betrieb[]; anlagen: string[] };

/** Die Betriebe mit den Zuordnungen von KOST1 und Anlagen; null ohne eingeschaltete Betriebe (oder ohne Rückfall-Betrieb) */
export async function betriebeZuordnung(q: Db | Tx = db): Promise<BetriebeZuordnung | null> {
  if (!betriebeAktiv(await loadCompany(q))) return null;
  const betriebe = await listBetriebe(q);
  const rueckfall = betriebe.find((b) => b.isFallback)?.id;
  if (!rueckfall) return null;
  const anlagen = await q
    .select({ id: schema.assets.id, betriebId: schema.costCenters.betriebId })
    .from(schema.assets)
    .leftJoin(schema.costCenters, eq(schema.costCenters.id, schema.assets.kost1Id));
  const gewerbe = betriebe.filter((b) => b.einkunftsart === "gewerbe");
  return {
    betriebe,
    rueckfall,
    betriebJeKennung: betriebJeKennung(await listCostCenters(q)),
    betriebJeAnlage: new Map(anlagen.flatMap((a) => (a.betriebId ? [[a.id, a.betriebId] as const] : []))),
    gewerbebetrieb: gewerbe.length === 1 ? gewerbe[0]!.id : null,
    anlagen: anlagen.map((a) => a.id),
  };
}

const NICHT_ABZIEHBAR = ["bewirtungNichtAbziehbar", "geschenkeNichtAbziehbar", "gewerbesteuerNichtAbziehbar"] as const;
const istNichtAbziehbar = (key: string): key is (typeof NICHT_ABZIEHBAR)[number] => (NICHT_ABZIEHBAR as readonly string[]).includes(key);
const ZAHLUNG: readonly string[] = ["gezahlteUst", "erstatteteUst"];

interface Summen {
  zeilen: Map<EuerLineKey, Cents>;
  /** Was davon aus den Buchungen von Anlagen und Fahrzeugen kommt: der Plan ersetzt es, solange AfA oder Privatnutzung offen ist */
  ausAnlagen: Map<EuerLineKey, Cents>;
  nichtAbziehbar: EuerNichtAbziehbar;
  ohneZuordnung: Cents;
  /** Der Teil von ohneZuordnung aus den Buchungen von Anlagen und Fahrzeugen ohne Betrieb: Solange der Plan sie ersetzt, zählt er statt dessen */
  ohneZuordnungAusAnlagen: Cents;
}

const leer = (): Summen => ({
  zeilen: new Map(),
  ausAnlagen: new Map(),
  nichtAbziehbar: { bewirtungNichtAbziehbar: 0, geschenkeNichtAbziehbar: 0, gewerbesteuerNichtAbziehbar: 0 },
  ohneZuordnung: 0,
  ohneZuordnungAusAnlagen: 0,
});
const addiere = (m: Map<EuerLineKey, Cents>, key: EuerLineKey, betrag: Cents) => m.set(key, (m.get(key) ?? 0) + betrag);
const wirkung = (key: EuerLineKey, betrag: Cents) => (euerZeilenart(key) === "einnahme" ? betrag : -betrag);

/** AfA und Privatnutzung nach dem Plan für die Anlagen eines Betriebs; die gemieteten und geleasten Fahrzeuge trägt der Rückfall-Betrieb */
async function planDerAnlagen(year: number, q: Db | Tx, anlagen: ReadonlySet<string>, fahrzeuge: { privateKfz: Cents; ustEntnahmen: Cents }) {
  const entnahmen = await withdrawalsForEuer(year, q, anlagen);
  return {
    dep: await depreciationForEuer(year, q, anlagen),
    entnahmen: { ...entnahmen, privateKfz: entnahmen.privateKfz + fahrzeuge.privateKfz, ustEntnahmen: entnahmen.ustEntnahmen + fahrzeuge.ustEntnahmen },
  };
}

/** Gewinnwirkung des Plans (AfA, Privatnutzung) der Anlagen ohne Betrieb und der gemieteten oder geleasten Fahrzeuge, nach derselben Rechnung wie die Zeilen */
async function gewinnOhneBetrieb(year: number, q: Db | Tx, z: BetriebeZuordnung, fahrzeuge: { privateKfz: Cents; ustEntnahmen: Cents }): Promise<Cents> {
  const plan = await planDerAnlagen(year, q, new Set(z.anlagen.filter((id) => !z.betriebJeAnlage.has(id))), fahrzeuge);
  const nullen = Array.from({ length: 12 }, () => 0);
  return euerErgebnis(year, new Map(), { einnahmen: nullen, ausgaben: nullen }, leer().nichtAbziehbar, plan.dep, plan.entnahmen).gewinn;
}

/** Die EÜR jedes Betriebs im Jahr (`je`, nach der Reihenfolge der Betriebe) mit der Zuordnung, nach der sie gerechnet ist; null ohne eingeschaltete Betriebe */
export async function euerJeBetrieb(year: number, q: Db | Tx = db): Promise<{ je: Map<string, BetriebEuer>; zuordnung: BetriebeZuordnung } | null> {
  const [z, ust] = await Promise.all([betriebeZuordnung(q), betriebeUstZahlungen(year, q)]);
  if (!z || !ust) return null;
  const ustAnteile = new Map(ust.betriebe.filter((b) => b.gezahlt > 0).map((b) => [b.gruppe, b.gezahlt] as const));
  const summen = new Map(z.betriebe.map((b) => [b.id, leer()]));
  const rueckfall = summen.get(z.rueckfall)!;
  const importHinweise = new Map<string, EuerLineKey>();
  const kuAbzuege: number[] = [];
  const company = await loadCompany(q);
  const journal = await euerAusJournal(
    year,
    q,
    gewinnermittlungImJahr(company, year) === "bilanz",
    (quelle, beitrag) => {
      for (const teil of beitragsTeile(beitrag, true)) {
        for (const t of euerTeilZuordnen(teil, quelle, z, ustAnteile)) {
          const s = summen.get(t.betrieb)!;
          if (istNichtAbziehbar(teil.key)) {
            s.nichtAbziehbar[teil.key] += t.betrag;
            continue;
          }
          addiere(s.zeilen, teil.key, t.betrag);
          if (quelle.sourceType === "asset" || quelle.sourceType === "fahrzeug") addiere(s.ausAnlagen, teil.key, t.betrag);
          if (!t.zugeordnet) {
            s.ohneZuordnung += wirkung(teil.key, t.betrag);
            if (quelle.sourceType === "asset" || quelle.sourceType === "fahrzeug") s.ohneZuordnungAusAnlagen += wirkung(teil.key, t.betrag);
          }
        }
      }
      // Importierte Buchungen gehören zum Rückfall-Betrieb (ohne KOST1)
      kuAbzuege.push(beitrag.importKuAbzuege ?? 0);
      for (const [text, key] of beitrag.importHinweise ?? []) importHinweise.set(text, key);
    },
    true,
  );
  // Was die Kostenanteile nicht erklären (der Kontennachweis ist höchstens so groß wie die Zeile), trägt der Rückfall-Betrieb
  for (const key of new Set([...Object.keys(journal.summe.zeilen), ...[...summen.values()].flatMap((s) => [...s.zeilen.keys()])] as EuerLineKey[])) {
    if (ZAHLUNG.includes(key)) continue;
    const rest = (journal.summe.zeilen[key] ?? 0) - [...summen.values()].reduce((summe, s) => summe + (s.zeilen.get(key) ?? 0), 0);
    if (rest === 0) continue;
    addiere(rueckfall.zeilen, key, rest);
    rueckfall.ohneZuordnung += wirkung(key, rest);
  }
  for (const key of NICHT_ABZIEHBAR)
    rueckfall.nichtAbziehbar[key] += journal.summe[key] - [...summen.values()].reduce((summe, s) => summe + s.nichtAbziehbar[key], 0);
  for (const b of ust.betriebe) {
    const s = summen.get(b.gruppe)!;
    if (b.gezahlt !== 0) s.zeilen.set("gezahlteUst", b.gezahlt);
    if (b.erstattet !== 0) s.zeilen.set("erstatteteUst", b.erstattet);
    // Der Rest der Zahlungen ohne Zuordnung steht beim Rückfall-Betrieb (gezahlt mindert den Gewinn)
    s.ohneZuordnung -= b.rest;
  }

  const stand = await offeneAfa(year, q);
  const offen = stand.anlagen + stand.fahrzeuge > 0;
  const fahrzeuge = offen ? await vehicleWithdrawalsForEuer(year, q) : { privateKfz: 0, ustEntnahmen: 0 };
  const nullen = () => Array.from({ length: 12 }, () => 0);
  const ergebnis = new Map<string, BetriebEuer>();
  for (const b of z.betriebe) {
    const s = summen.get(b.id)!;
    const ist = b.id === z.rueckfall;
    const zeilen = new Map(s.zeilen);
    const eigene = new Set(z.anlagen.filter((id) => (z.betriebJeAnlage.get(id) ?? z.rueckfall) === b.id));
    const plan = offen ? await planDerAnlagen(year, q, eigene, ist ? fahrzeuge : { privateKfz: 0, ustEntnahmen: 0 }) : { dep: undefined, entnahmen: undefined };
    if (offen) for (const [key, betrag] of s.ausAnlagen) addiere(zeilen, key, -betrag);
    const euer = euerErgebnis(
      year,
      new Map([...zeilen].filter(([, betrag]) => betrag !== 0)),
      { einnahmen: nullen(), ausgaben: nullen() },
      s.nichtAbziehbar,
      plan.dep,
      plan.entnahmen,
    );
    const hinweise: string[] = [];
    if (ist) {
      const importKuAbzuege = kuAbzuege.reduce((summe, betrag) => summe + betrag, 0);
      if (importKuAbzuege) euer.importKuAbzuege = importKuAbzuege;
      if (importHinweise.size) {
        euer.importHinweise = [...importHinweise.keys()];
        for (const zeile of [...euer.einnahmen, ...euer.ausgaben]) {
          const texte = euer.importHinweise.filter((text) => importHinweise.get(text) === zeile.key);
          if (texte.length) zeile.note = texte.join(" ");
        }
      }
      if (journal.summe.gewerbesteuerNichtAbziehbar !== 0 && z.gewerbebetrieb === null) {
        hinweise.push(
          "Die Gewerbesteuer lässt sich keinem Betrieb eindeutig zuordnen (nicht genau ein Betrieb mit Einkunftsart Gewerbe); sie steht in diesem Betrieb.",
        );
      }
    }
    // Der Plan der Anlagen ohne Betrieb (und der gemieteten Fahrzeuge) ersetzt deren Buchungen: ohneZuordnung zählt dann ihre Gewinnwirkung
    const ohneZuordnung = ist && offen ? s.ohneZuordnung - s.ohneZuordnungAusAnlagen + (await gewinnOhneBetrieb(year, q, z, fahrzeuge)) : s.ohneZuordnung;
    ergebnis.set(b.id, { euer, ohneZuordnung: ist ? ohneZuordnung : 0, hinweise });
  }
  return { je: ergebnis, zuordnung: z };
}

/** Die EÜR eines Betriebs nach id oder Name (MCP und REST); `fehler` nennt, was nicht geht, mit den Namen der vorhandenen Betriebe */
export async function euerEinesBetriebs(year: number, angabe: string, q: Db | Tx = db): Promise<{ betrieb: Betrieb; euer: BetriebEuer } | { fehler: string }> {
  const alle = await euerJeBetrieb(year, q);
  if (!alle) return { fehler: "Mehrere Betriebe sind nicht eingeschaltet." };
  const { je, zuordnung: betriebe } = alle;
  const gesucht = angabe.trim().toLowerCase();
  const betrieb = betriebe.betriebe.find((b) => b.id === angabe.trim() || b.name.toLowerCase() === gesucht);
  if (!betrieb) return { fehler: `Betrieb „${angabe}“ nicht gefunden. Vorhanden: ${betriebe.betriebe.map((b) => b.name).join(", ")}.` };
  return { betrieb, euer: je.get(betrieb.id)! };
}
