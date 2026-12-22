import { bruttoAnteile } from "./beleg-anteile.ts";
import { formatEuro, prozentText, roundHalfAwayFromZero, taxOf, type BasisPoints, type Cents, type Prozent } from "./money.ts";
import { istPrivatentnahme, PRIVATENTNAHME, type ExpenseCategory } from "./posting.ts";
import { distribute } from "./rabatt.ts";

/*
 * Aufteilung eines Eingangsbelegs auf mehrere Kontierungszeilen (#271): Ein Beleg, eine Zahlung, ein offener Posten, aber
 * das Netto geht auf verschiedene Kategorien, z. B. Handelsware, Software und Bürobedarf auf derselben Rechnung.
 *
 * Maßgeblich bleiben die Beträge des Belegs je Steuersatz (document_amounts): Die Vorsteuer steht auf der Rechnung und
 * wird wie bisher nicht nachgerechnet. Die Zeilen tragen Kategorie, Steuersatz und Netto; ihr Netto muss je Satz genau
 * das Netto des Belegs ergeben. Die Vorsteuer eines Satzes teilt Haben zuerst zwischen Betrieb und Entnahme und dann
 * innerhalb jeder Gruppe auf ihre Zeilen, damit der abziehbare Teil nicht davon abhängt, an welcher Stelle die Entnahme
 * steht (#1976). Eine vom Brutto abgespaltene Entnahme bringt ihre Steuer mit (#1975), sonst zählt das Netto; eine
 * Gutschrift ergibt gespiegelte Anteile. Stehen Plus und Minus im selben Satz, trägt jede Zeile die Steuer ihres eigenen
 * Nettos (#3608). So ergeben die Zeilen je Satz exakt Netto und Vorsteuer des Belegs.
 */

/**
 * Eine Kontierungszeile, wie sie eingegeben wird. Zur Entnahme gehört eine Zeile über ihre Kategorie privatentnahme
 * (#1976): Ihr Anteil an der Steuer des Satzes ist dann nicht abziehbar, die Steuer des Satzes wird zuerst zwischen
 * Betrieb und Entnahme geteilt, nicht über alle Zeilen hinweg.
 */
export interface DocumentSplitLine {
  category: ExpenseCategory;
  /** Eigenes Sachkonto (#270) der Kategorie: gebucht wird auf dessen Nummer statt auf das Konto der Kategorie */
  account?: string;
  kost1?: string | null;
  kost2?: string | null;
  taxRate: BasisPoints;
  net: Cents;
  /**
   * Zählt nur an einer Entnahme: ihr Anteil an der Steuer ihrer Position (privatanteilAbspalten), den allocateSplitTax ihr
   * lässt. Ohne Angabe und wenn sie nicht zur Steuer des Satzes passt, verteilt allocateSplitTax nach Netto; bei Plus und
   * Minus im Satz muss sie nur zu ihrem eigenen Netto passen (steuerBeiPlusUndMinus). An den übrigen Zeilen verteilt es
   * die Steuer immer neu.
   */
  tax?: Cents;
  /**
   * Abziehbarer Anteil der Position nach ihrem Betrieb (#484). Gilt nur in einem Satz, dessen betriebliche Zeilen
   * verschiedene Anteile tragen (gemischterAbzug), sonst der Anteil am Satz.
   */
  vorsteuerAnteil?: BasisPoints | null;
}

/** Kontierungszeile mit ihrem Anteil an der Vorsteuer des Satzes */
export interface AllocatedSplitLine extends DocumentSplitLine {
  tax: Cents;
}

/** Beträge des Belegs je Steuersatz */
export interface DocumentRateAmount {
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  vorsteuerAnteil?: BasisPoints | null;
}

const sum = (values: Cents[]) => values.reduce((s, v) => s + v, 0);

/** Plus und Minus im selben Satz; eine Gutschrift hat nur negative Zeilen */
export function gemischteVorzeichen(nettos: readonly Cents[]): boolean {
  return nettos.some((net) => net > 0) && nettos.some((net) => net < 0);
}

const istEntnahmezeile = (line: DocumentSplitLine) => istPrivatentnahme(line.category);

/** Liegt `teil` zwischen 0 und `ganz`, mit demselben Vorzeichen? */
const innerhalb = (teil: Cents, ganz: Cents) => teil === 0 || (Math.sign(teil) === Math.sign(ganz) && Math.abs(teil) <= Math.abs(ganz));

/**
 * Die Steuer der Entnahmen eines Satzes. Eine Entnahme mit eigener Steuer (abgespalten vom Brutto, privatanteilAbspalten)
 * behält sie (`fest`); für die übrigen (`frei`) gilt ihr kaufmännisch gerundeter Anteil nach Netto. Der Betrieb trägt den
 * Rest der Steuer des Satzes. Passen die eigenen Steuern nicht zu ihr (anderes Vorzeichen, zusammen mehr als die Steuer
 * des Satzes, etwa nach einer geänderten Steuer laut Rechnung) oder bliebe ein Rest ohne betriebliches Netto, der ihn
 * trägt, zählen auch diese Entnahmen nach Netto.
 */
function entnahmeAnteil(lines: readonly DocumentSplitLine[], entnahme: readonly number[], satzSteuer: Cents, base: Cents, betriebNetto: Cents) {
  const nachNetto = (zeilen: readonly number[]) =>
    zeilen.length === 0 ? 0 : roundHalfAwayFromZero((satzSteuer * sum(zeilen.map((i) => lines[i]!.net))) / base);
  const fest = entnahme.filter((i) => lines[i]!.tax !== undefined);
  const frei = entnahme.filter((i) => lines[i]!.tax === undefined);
  const steuer = sum(fest.map((i) => lines[i]!.tax!)) + nachNetto(frei);
  const passt = fest.every((i) => innerhalb(lines[i]!.tax!, satzSteuer)) && innerhalb(steuer, satzSteuer) && (betriebNetto !== 0 || steuer === satzSteuer);
  if (fest.length === 0 || passt) return { fest, frei, steuer };
  return { fest: [], frei: [...entnahme], steuer: nachNetto(entnahme) };
}

/** Der Beleg weist für den Satz 0 € Steuer aus, obwohl seine Zeilen mehr als Rundungscent ergeben (Steuer laut Beleg) */
export function ohneAusgewieseneSteuer(nettos: readonly Cents[], taxRate: BasisPoints, satzSteuer: Cents): boolean {
  return satzSteuer === 0 && Math.abs(sum(nettos.map((net) => taxOf(net, taxRate)))) > nettos.length;
}

/**
 * Die Steuer eines Satzes mit Plus- und Minuszeilen (#3608). Nach Netto gewichtet hätte jeder Anteil einen Nenner, in dem
 * sich Plus und Minus aufheben: Eine Zeile bekäme ein Vielfaches ihrer Steuer, bei Netto 0 bekämen alle 0. Deshalb trägt
 * jede Zeile die Steuer ihres eigenen Nettos; eine mitgebrachte (`tax`, abgespaltene Entnahme) bleibt, solange sie zu
 * ihrem Netto passt. 0 € zählt nicht als mitgebracht: So stehen Entwürfe von vor #3608 da. Was der Satz mehr oder
 * weniger ausweist (Rundung, Steuer laut Rechnung), tragen die übrigen Zeilen nach ihren Beträgen ohne Vorzeichen; gibt
 * es keine übrigen mit Betrag, tragen es die mitgebrachten.
 */
export function steuerBeiPlusUndMinus(zeilen: readonly { net: Cents; tax?: Cents | undefined }[], taxRate: BasisPoints, satzSteuer: Cents): Cents[] {
  const fest = zeilen.map((z) => Boolean(z.tax) && innerhalb(z.tax!, z.net));
  const eigene = zeilen.map((z, i) => (fest[i] ? z.tax! : taxOf(z.net, taxRate)));
  const uebrige = zeilen.map((z, i) => (fest[i] ? 0 : Math.abs(z.net)));
  const abweichung = distribute(satzSteuer - sum(eigene), uebrige.some(Boolean) ? uebrige : zeilen.map((z) => Math.abs(z.net)));
  return eigene.map((steuer, i) => steuer + abweichung[i]!);
}

/**
 * Verteilt die Vorsteuer je Satz auf die Zeilen: zuerst zwischen Betrieb und Entnahme, dann innerhalb jeder Gruppe
 * anteilig nach Netto. Eine Entnahme mit eigener Steuer (vom Brutto abgespalten, #1975) behält sie, sonst trägt sie ihren
 * Anteil nach Netto (entnahmeAnteil); der Betrieb trägt den Rest. So hängt der abziehbare Teil nicht davon ab, wo die
 * Entnahme steht, und übersteigt nie die Steuer des Belegs (#1976); die Summe je Satz bleibt exakt die Steuer des Belegs.
 * Stimmt das Netto der Zeilen (noch) nicht, wird nach ihrem eigenen Netto verteilt; ohne Netto bleibt die Steuer bei 0,
 * das meldet splitIssues.
 *
 * Plus und Minus im selben Satz rechnet steuerBeiPlusUndMinus. Buchen lässt sich so ein Satz nicht (satzIssues), außer
 * als Aufstellung einer Abrechnung über einen Zeitraum, die ihre Steuer selbst rechnet (positionenDerAbrechnung). Die
 * Steuer je Zeile braucht der Entwurf, damit er seine Beträge brutto wieder so zeigt, wie sie eingegeben sind (#3608).
 * Weist der Beleg für den Satz keine Steuer aus, bekommt auch keine Zeile eine. Mit Entnahme gilt das nicht: 0 € an jeder
 * Zeile hielte das Formular beim Öffnen für einen Entwurf von vor #3608 und rechnete die Steuer nach.
 */
export function allocateSplitTax(lines: DocumentSplitLine[], amounts: DocumentRateAmount[]): AllocatedSplitLine[] {
  const result: AllocatedSplitLine[] = lines.map((line) => ({ ...line, tax: 0 }));
  for (const amount of amounts) {
    const indexes = lines.flatMap((line, i) => (line.taxRate === amount.taxRate ? [i] : []));
    const nettos = indexes.map((i) => lines[i]!.net);
    if (gemischteVorzeichen(nettos)) {
      if (!indexes.some((i) => istEntnahmezeile(lines[i]!)) && ohneAusgewieseneSteuer(nettos, amount.taxRate, amount.tax)) continue;
      const zeilen = indexes.map((i) => ({ net: lines[i]!.net, tax: istEntnahmezeile(lines[i]!) ? lines[i]!.tax : undefined }));
      const steuern = steuerBeiPlusUndMinus(zeilen, amount.taxRate, amount.tax);
      indexes.forEach((i, k) => {
        result[i]!.tax = steuern[k]!;
      });
      continue;
    }
    const base = sum(nettos);
    if (base === 0) continue;
    const betrieb = indexes.filter((i) => !istEntnahmezeile(lines[i]!));
    const entnahme = indexes.filter((i) => istEntnahmezeile(lines[i]!));
    const { fest, frei, steuer: entnahmeSteuer } = entnahmeAnteil(lines, entnahme, amount.tax, base, sum(betrieb.map((i) => lines[i]!.net)));
    for (const i of fest) result[i]!.tax = lines[i]!.tax!;
    for (const [gruppe, steuer] of [
      [betrieb, amount.tax - entnahmeSteuer],
      [frei, entnahmeSteuer - sum(fest.map((i) => lines[i]!.tax!))],
    ] as const) {
      // Innerhalb der Gruppe das bisherige Verfahren: kaufmännisch gerundet, Rest auf die betragsmäßig größte Zeile
      const teile = distribute(
        steuer,
        gruppe.map((i) => lines[i]!.net),
      );
      gruppe.forEach((i, k) => {
        result[i]!.tax = teile[k]!;
      });
    }
  }
  return result;
}

const percent = (rate: BasisPoints) => `${rate / 100} %`;

/**
 * Was gegen die Aufteilung spricht; leere Liste = sie passt zum Beleg. Geprüft wird je Steuersatz: Netto der Zeilen
 * gleich Netto des Belegs, die verteilte Vorsteuer gleich der Vorsteuer des Belegs, und jede Zeile mit demselben
 * Vorzeichen wie der Beleg (eine Gutschrift hat nur negative Zeilen).
 */
export function splitIssues(lines: AllocatedSplitLine[], amounts: DocumentRateAmount[]): string[] {
  const issues: string[] = [];
  // Ein ganz privater Beleg besteht nur aus Entnahmen, auch aus einer einzigen: Er bucht brutto auf das Entnahmekonto ohne
  // Vorsteuer, wie früher 100 % Privatanteil am Beleg, den der Belegeditor nicht mehr kennt (#1975)
  const ganzPrivat = lines.length > 0 && lines.every((line) => line.category === PRIVATENTNAHME);
  if (lines.length < 2 && !ganzPrivat) issues.push("Eine Aufteilung braucht mindestens zwei Zeilen; für eine Kategorie wähle sie direkt");
  if (lines.some((line) => line.category === "anlage")) issues.push("Anlagegüter lassen sich nicht aufteilen; erfasse sie als eigenen Beleg");
  if (lines.some((line) => line.net === 0)) issues.push("Jede Zeile der Aufteilung braucht einen Nettobetrag");
  return [...issues, ...satzIssues(lines, amounts)];
}

/**
 * Passen die Positionen je Satz zu den Beträgen des Belegs? Netto und Steuer der Positionen gleich denen des Satzes, und
 * keine Plus- und Minuszeilen gemischt. Für jeden Beleg, auch mit einer Kategorie (#1975); splitIssues prüft dazu, was nur
 * eine Aufteilung braucht.
 */
export function satzIssues(lines: readonly AllocatedSplitLine[], amounts: readonly DocumentRateAmount[]): string[] {
  const issues: string[] = [];
  const rates = [...new Set([...amounts.map((a) => a.taxRate), ...lines.map((l) => l.taxRate)])].sort((a, b) => b - a);
  for (const rate of rates) {
    const amount = amounts.find((a) => a.taxRate === rate) ?? { taxRate: rate, net: 0, tax: 0 };
    const own = lines.filter((line) => line.taxRate === rate);
    const net = sum(own.map((line) => line.net));
    if (net !== amount.net) {
      issues.push(`Aufteilung ${percent(rate)}: Zeilen zusammen ${formatEuro(net)} netto, Beleg ${formatEuro(amount.net)}`);
      continue;
    }
    const tax = sum(own.map((line) => line.tax));
    if (tax !== amount.tax) issues.push(`Aufteilung ${percent(rate)}: Vorsteuer der Zeilen ${formatEuro(tax)}, Beleg ${formatEuro(amount.tax)}`);
    // Nicht am Vorzeichen des Belegs gemessen: In einem Satz, den der Beleg nicht hat (Netto 0), höben sich +x und −x sonst auf
    if (gemischteVorzeichen(own.map((line) => line.net))) {
      issues.push(`Aufteilung ${percent(rate)}: Zeilen mit Plus und Minus gemischt; eine Gutschrift hat nur negative Zeilen`);
    }
  }
  return issues;
}

/**
 * Eine Position zum Abspalten, mit ihrer Steuer (allocateSplitTax): Der Anteil an der Steuer wird von ihr gerechnet.
 * `parentId` ist an einem Privatanteil der Platz (ab 1) seiner Ausgangsposition.
 */
export interface AbspaltbarePosition extends AllocatedSplitLine {
  parentId?: number | null;
}

/**
 * Spaltet von der Position auf `platz` (ab 1) einmalig den Privatanteil ab (#1975), nach der Regel der Steuerberatung
 * (bruttoAnteile): der private Teil kaufmännisch gerundet vom Brutto der Position, seine Steuer der gerundete Anteil an
 * ihrer Steuer, der betriebliche Teil der Rest. Die Entnahme steht direkt hinter ihrer Position, verweist auf sie
 * (`parentId`) und trägt ihre Steuer mit, damit allocateSplitTax sie ihr lässt; spätere Verweise rücken mit. Gespeichert
 * wird so der Betrag, kein Prozentsatz; den rechnet die Ansicht aus Anteil / (Position + Anteil). Wer korrigieren will,
 * löscht den Anteil, stellt den Betrag richtig und spaltet neu ab. Das eigene Konto bleibt an der Position.
 *
 * Einen Produktionsaufruf hat die Funktion derzeit nicht: Der Editor spaltet über `privatSatz` und `bruttoAnteile` ab
 * (-beleg-privatanteil.ts). Beide Wege rechnen damit über dieselbe Regel (ADR `privatanteil-rundung.md`: Brutto der
 * Entnahme kaufmännisch gerundet, betrieblich der Rest), deshalb derselbe Vertrag einschließlich der Nachkommastellen
 * (#2391).
 */
export function privatanteilAbspalten(positionen: readonly AbspaltbarePosition[], platz: number, prozent: Prozent): AbspaltbarePosition[] {
  const line = Number.isInteger(platz) ? positionen[platz - 1] : undefined;
  if (!line) throw new RangeError(`Position ${platz} gibt es auf diesem Beleg nicht`);
  if (istEntnahmezeile(line)) throw new RangeError("Von einer Privatentnahme lässt sich kein Anteil abspalten");
  if (positionen.some((p) => p.parentId === platz)) throw new RangeError(`Position ${platz} hat schon einen Privatanteil; ändere ihn dort`);
  // Nachkommastellen gehören dazu: Der Editor rechnet über privatSatz und bruttoAnteile ohnehin mit 81,63 (#2623), nur diese
  // Sperre stand auf ganzen Prozenten. Sie hielt die exportierte Funktion enger als den Weg, den die Ansicht nimmt (#2391).
  if (!Number.isFinite(prozent) || prozent <= 0 || prozent >= 100) throw new RangeError("Der Privatanteil muss über 0 und unter 100 % liegen");
  const { business, private: privat } = bruttoAnteile(line, prozent);
  // Eine Zeile mit Netto 0 meldete splitIssues erst beim Buchen als fehlenden Nettobetrag
  if (privat.net === 0 || business.net === 0) {
    throw new RangeError(
      `${prozentText(prozent)} % von ${formatEuro(line.net + line.tax)} ergeben gerundet eine Zeile mit 0 Cent; dafür lässt sich nichts abspalten`,
    );
  }
  const { account: _konto, parentId: _von, ...ohneKonto } = line;
  const nachher = (p: AbspaltbarePosition): AbspaltbarePosition =>
    p.parentId !== undefined && p.parentId !== null && p.parentId > platz ? { ...p, parentId: p.parentId + 1 } : p;
  return [
    ...positionen.slice(0, platz - 1).map(nachher),
    { ...line, ...business },
    { ...ohneKonto, category: PRIVATENTNAHME, ...privat, parentId: platz },
    ...positionen.slice(platz).map(nachher),
  ];
}

export { documentSplitPosting } from "./document-split-posting.ts";
