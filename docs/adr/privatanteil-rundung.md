---
title: "Entscheidung: Rundung des Privatanteils"
description: >-
  Entscheidung zu #1975: Der Privatanteil ist der kaufmännisch gerundete Anteil am Brutto, seine Steuer der kaufmännisch
  gerundete Anteil an der Steuer, sein Netto der Rest. Über den Prozentsatz bleiben Vorsteuer und Kz 66 wie bisher.
---

# Entscheidung: Rundung des Privatanteils

**Status:** umgesetzt, Entscheidung des Maintainers vom 30.11.2026 nach Vorgabe der Steuerberatung. Die Rundungsgruppe
aus dem Nachtrag (12.12.2026) ist eine Festlegung von Haben; die Steuerberatung hat sie nicht vorgegeben.
**Bezug:** [Belege aus Positionen](belege-positionen.md), [Position gehört zu einer Position](positionen-parent-id.md), [Belege: Privatanteil](../belege.md#privatanteil), [#1975](https://github.com/Speicherstadt/haben/issues/1975).
**Fortsetzung:** [Privatanteil mit zwei Nachkommastellen](privatanteil-nachkommastellen.md) (08.12.2026) ändert, welchen Satz ein Feld annimmt, und ersetzt den Punkt zu UStAE 15.17 Abs. 3 Satz 6 unter „Offen“. Die Rundung B2 und die Cent-Regeln hier bleiben.
**Nachtrag:** Die Rundungsgruppe ist seit [#3035](https://github.com/Speicherstadt/haben/issues/3035) der Steuersatz, nicht die Zeile (unten); seit dem Nachtrag vom 13.12.2026 gehört der private Anteil dazu (unten).

**Anlass:** In der neuen Belegansicht ergab ein Telefonvertrag mit 34,99 € brutto und 40 % Privatanteil eine Entnahme von 13,99 € statt 14,00 €. Beim Abspalten teilte Haben nur das Netto der Position und verteilte die Steuer des ganzen Satzes nach Netto. Über den Prozentsatz rundete Haben Netto und Steuer je für sich; ihre Summe kann einen Cent neben dem gerundeten Anteil am Brutto liegen. Die Steuerberatung, die der Maintainer gefragt hat, rechnet den Privatanteil vom Brutto der Position und rundet kaufmännisch; der Betrieb behält den Rest.

**Entscheidung (Weg B2):**

- **Brutto der Entnahme** = kaufmännisch gerundeter Anteil am Brutto der Position — seit #3035 am Brutto der Gruppe, das sind die verknüpften Entnahmen eines Steuersatzes mit gleichem privaten Anteil (Nachtrag unten).
- **Steuer der Entnahme** = kaufmännisch gerundeter Anteil an der Steuer der Gruppe (bei einer Position: ihrer Steuer).
- **Netto der Entnahme** = Brutto minus Steuer.
- **Betrieblich** ist jeweils der Rest; abziehbar ist die Steuer laut Rechnung minus die Steuer der Entnahme.
- Beide Wege rechnen so: der Prozentsatz je Satz (`positionenAusSaetzen`, `positionenAusZeilen`) und das Abspalten einer Position (`privatanteilAbspalten`). Die Regel steht einmal in `bruttoAnteileGruppe` (`packages/core/src/beleg-anteile.ts`); `bruttoAnteile` ist die Gruppe mit einer Position.
- Beim Abspalten trägt die Entnahme ihre Steuer mit, und `allocateSplitTax` lässt sie ihr. Passt sie nicht mehr zur Steuer des Satzes (anderes Vorzeichen, mehr als der Satz) oder hat der Rest keine betriebliche Position, verteilt Haben wieder nach Netto.
- Netto und Steuer mit verschiedenen Vorzeichen teilt Haben weiter je für sich; gemischte Vorzeichen in einem Satz mit Entnahme bleiben abgewiesen (Nachtrag zu Plus und Minus unten).
- **Festgeschriebene Belege rechnen unverändert.** Ein Beleg mit Prozentsatz am Beleg bucht weiter mit Netto und Steuer je für sich gerundet (`documentPosting`); gespeicherte Positionen offener Belege rechnet Haben nicht neu, außer wenn der Kurs eines Belegs in Fremdwährung kommt (`positionenZumKurs`). `privatanteilDerPositionen` erkennt beide Rundungen, damit das bisherige Formular den Prozentsatz weiter anzeigt.

**Die drei Wege:**

| Weg | Brutto der Entnahme | Steuer der Entnahme | Netto der Entnahme |
| --- | --- | --- | --- |
| A (bisher, über den Prozentsatz) | Summe aus Netto und Steuer | round(Steuer × p) | round(Netto × p) |
| B1 | round(Brutto × p) | Brutto − round(Brutto / (1 + Satz)) | round(Brutto / (1 + Satz)) |
| B2 (gewählt) | round(Brutto × p) | round(Steuer × p) | Brutto − Steuer |

Beispiele (p = Privatanteil):

| Fall | A | B1 | B2 |
| --- | --- | --- | --- |
| Telefon 34,99 € zu 19 % (29,40 € + 5,59 €) zu 40 % | 14,00 € (11,76 € + 2,24 €), abziehbar 3,35 € | wie B2 | 14,00 € (11,76 € + 2,24 €), abziehbar 3,35 € |
| 11,92 € zu 19 % (10,02 € + 1,90 €) zu 25 % | 2,99 € (2,51 € + 0,48 €) | 2,98 € (2,50 € + 0,48 €) | 2,98 € (2,50 € + 0,48 €) |
| 1,53 € zu 7 % (1,43 € + 0,10 €) zu 25 % | 0,39 € (0,36 € + 0,03 €), abziehbar 0,07 € | 0,38 € (0,36 € + 0,02 €), abziehbar 0,08 € | 0,38 € (0,35 € + 0,03 €), abziehbar 0,07 € |

Der Beleg aus dem Anlass hat 38,57 € netto und 7,33 € Steuer bei 19 %; die Positionen sind Telefon 34,99 €, Internet 9,90 € und Telefon 1,01 € brutto. Bisher spaltete Haben 11,76 € Netto ab und gab der Entnahme 2,23 € der Steuer des Satzes (7,33 € × 11,76 / 38,57); das ergab 13,99 € und 5,10 € Vorsteuer. Mit B2 bekommt die Entnahme 2,24 € aus der Steuer ihrer Position, 14,00 € brutto, und abziehbar bleiben 7,33 € − 2,24 € = 5,09 € (Kz 66). Für die Telefonposition allein sind es 5,59 € − 2,24 € = 3,35 €.

**Warum B2:**

- [§ 15 Abs. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html) teilt die Vorsteuer („der Teil der jeweiligen Vorsteuerbeträge“), nicht das Brutto, und lässt eine sachgerechte Schätzung zu. B2 teilt die Steuer laut Rechnung. B1 rechnet die Steuer aus dem gerundeten Brutto neu und passt am wenigsten dazu.
- Seit UStAE 15.16 Abs. 4 (BMF-Schreiben vom 29.10.2026) gelten die Grundsätze des § 15 Abs. 4 sinngemäß („analog“) auch für die teilweise nichtunternehmerische Nutzung, also für den Privatanteil. Bei Telefon und Internet wird aufgeteilt; voller Abzug mit Wertabgabe gilt nur für Geräte (UStAE 3.4 Abs. 4, 15.2c Abs. 2 Satz 1 Nr. 1).
- Das Brutto der Entnahme ist das der Steuerberatung.
- Über den Prozentsatz bleiben Vorsteuer und Kz 66 wie bei A; nur das Netto der Entnahme verschiebt sich um höchstens einen Cent.

**Was die Quellen nicht hergeben:**

- **Keine Rundungsregel für den Betrag.** Gesetz und UStAE regeln, wovon gerechnet wird, nicht den Cent. Gerundet wird dort nur der Prozentsatz, zugunsten des Abzugs: auf zwei Nachkommastellen aufgerundet (UStAE 15.17 Abs. 3 Satz 6), beim Gesamtumsatzschlüssel auf volle Punkte (15.17 Abs. 3a Satz 7). Die kaufmännische Rundung des UStAE 14.5 Abs. 20 gilt für den Steuerbetrag einer Rechnung; auf die Aufteilung lässt sie sich nur sinngemäß übertragen. Haben rundet kaufmännisch.
- **Keine Bagatellgrenze.** Für Rundungsdifferenzen bei der Aufteilung fand sich keine Grenze in UStG, UStDV, UStAE, BFH- oder EuGH-Rechtsprechung. Nach EuGH C-488/07 (Royal Bank of Scotland, Rn. 25 und 27) ist Rundung Sache der Mitgliedstaaten, die Neutralität und Verhältnismäßigkeit wahren müssen. B2 braucht keine Grenze: Die Steuer wird nach einer festen Regel aus der Vorsteuer laut Rechnung geteilt.
- **DATEV** wendet den Faktor 2 auf das Netto der Grundbuchung an und weist nur darauf hin, dass Rundungsdifferenzen entstehen können ([Dok.-Nr. 1004241](https://help-center.apps.datev.de/documents/1004241), Abschnitte 2.1 und 3.2; [1004323](https://help-center.apps.datev.de/documents/1004323) sagt zur Rundung nichts). Das liegt näher an B1. Im Beispiel ergibt das Faktor-2-Konto mit 47,6 % auf 29,40 € ein Brutto von 13,99 €; mit kaufmännischer Rundung wären das 2,23 € Steuer. Haben exportiert Beträge, keinen Faktor; der Export ist davon nicht berührt.
- Einkommensteuerlich ist der Privatanteil brutto anzusetzen (§ 12 Nr. 1 und 3, § 9b Abs. 1 EStG); für A, B1 oder B2 folgt daraus nichts.

**Folgen:**

- Neue Entnahmen über den Prozentsatz (bisheriges Formular, Vorgabe der Firmendaten, KI-Auslesung, Dauerbelege mit Prozentsatz, Neuerfassung eines stornierten Belegs mit Prozentsatz, Kurs eines Belegs in Fremdwährung) haben ein um höchstens einen Cent anderes Netto als bisher. Speichert jemand einen offenen Beleg im bisherigen Formular neu, gilt die neue Rundung; Aufwand und Entnahmekonto können sich um einen Cent verschieben, Vorsteuer und Kz 66 nicht.
- Beim Abspalten einer Position kann die Vorsteuer des Belegs einen Cent von der bisherigen Verteilung nach Netto abweichen (im Beispiel 5,09 € statt 5,10 €). Wer abspaltet, muss die Steuer der Entnahme mitschicken (`tax` an der Position `privatentnahme`); ohne sie verteilt Haben wie bisher nach Netto. Das Belegformular rechnet die Unterzeile „davon privat“ über `entnahmenVon` mit `bruttoAnteileGruppe` und schickt die Steuer der Entnahme mit (#1975). Das bisherige Aufteilungsformular schickt bei einem Beleg in Euro die gespeicherte Steuer einer Entnahme mit, solange Kategorie, Satz und Netto der Zeile und die Steuer des Satzes bleiben, damit bloßes Speichern nichts verschiebt.
- Die Steuer der betrieblichen Positionen eines Satzes verteilt `allocateSplitTax` weiter nach Netto (#1976); eine Position behält also nicht zwingend ihre Steuer laut Abspalten minus Entnahme, wenn ein Satz mehrere betriebliche Positionen hat. Maßgeblich ist die Steuer je Satz.
- Die Migration `0352_belege_positionen.sql` hat offene Belege mit der Rundung A überführt; sie bleibt, wie sie ist.

**Belege in Fremdwährung (#2470)**

Beim nächsten Speichern eines offenen Belegs verteilt Haben die Eurobeträge je Steuersatz zunächst auf die Positionen einschließlich ihrer Unterzeilen. Dasselbe gilt, wenn Haben für den Beleg einen später veröffentlichten Tabellenkurs übernimmt. Ein am Beleg eingetragener eigener Kurs bleibt dabei erhalten. Einen verknüpften Privatanteil rechnet Haben mit B2 aus Brutto und Steuer der Gruppe seiner Position in Euro (die verknüpften Entnahmen eines Steuersatzes mit gleichem privaten Anteil, Nachtrag unten). Ohne Verweis bleibt die Entnahme eine eigene Position mit einer Verteilung nach Netto. Festgeschriebene Belege behalten ihre Beträge.

In Belegwährung ist je Unterzeile nur das Netto gespeichert. Beim Verteilen der Steuer laut Beleg geht der Rundungsrest an die Zeile mit dem betragsmäßig größten Netto. Bei Gleichstand zählt die erste im Formular, wo jede Unterzeile direkt unter ihrer Position steht. Bei einem gespeicherten Flächenschlüssel gilt dessen Prozentsatz auch dann, wenn der betriebliche oder private Teil in Belegwährung auf null Cent rundet. Sonst verwendet Haben den passenden ganzen Prozentsatz nach der bestehenden Regel. Gibt es keinen, verwendet es den rekonstruierten privaten Bruttobetrag im Verhältnis zum Brutto der Position, ohne den Anteil auf Prozent zu runden.

Beispiel für die Mehrdeutigkeit: Bei 6,31 USD netto und 1,20 USD Steuer ergeben sowohl 40 % als auch 39,90 % eine Entnahme von 2,52 USD netto und 0,48 USD Steuer. Zum Kurs von 1,10 USD je Euro ergeben sich 5,74 € netto und 1,09 € Steuer. Haben verwendet 40 % und ordnet der Entnahme 0,44 € Steuer zu. Mit 39,90 % wären es 0,43 €.

**Nachtrag vom 12.12.2026: Die Rundungsgruppe ist der Steuersatz, nicht die Zeile (#3035)**

Oben steht das Brutto „der Position“, gerechnet hat Haben je Zeile. An einem Beleg mit mehreren Positionen desselben Satzes
hängt die EÜR-Zeile damit davon ab, in wie viele Zeilen der Beleg geschnitten ist. Beispiel mit 13 Positionen à 77,00 €
brutto zu 19 % (64,71 € Netto und 12,29 € Steuer je Zeile, zusammen 1.001,00 €) und 18,75 % privat: je Position gerundet
187,72 € Entnahme (157,82 € Netto, 29,90 € Steuer), aus der Summe 187,69 € (157,73 € und 29,96 €) — je Position also
9 Cent mehr Netto und 6 Cent weniger Steuer der Entnahme, allein wegen des Zuschnitts. Trägt der Beleg keine Steuer (0 %),
bleibt vom Unterschied der Brutto-Cent: 187,72 € gegen 187,69 €.

Über einen Prozentwert am Beleg gerechnet ändert sich nichts: `documentPosting` teilt je Satz und trifft die Summe.

**Entscheidung:** Die Rundungsgruppe ist der Steuersatz. Gerundet wird einmal aus der Summe der Gruppe — Brutto der Entnahme
round(Summe der genauen Anteile am Brutto: je Zeile `prozent` × Brutto oder `teil/gesamt` × Brutto, als Bruch addiert),
Steuer round(Summe der genauen Anteile an der Steuer), Netto die Differenz —, dann verteilt Haben nach dem größten Rest:
Jede Position bekommt ihren abgerundeten Anteil, die fehlenden Cent die Positionen mit dem größten Rest, bei Gleichstand die
betragsmäßig größere, dann die frühere. Die Summe trifft den Anteil des Gesamtbetrags, und keine Position weicht mehr als
einen Cent ab. Eine Gruppe mit einer Position ist die bisherige Rechnung; gemischte Vorzeichen in einem Satz rechnet weiter
jede Zeile für sich.

**Warum die Summe maßgeblich ist:** § 15 Abs. 4 UStG teilt „der Teil der jeweiligen Vorsteuerbeträge“, UStAE 15.2c Abs. 2
und 8 verlangen eine sachgerechte, überprüfbare Schätzung des nichtunternehmerischen Teils. Maßstab ist der Anteil am
Gesamtbetrag — die Fläche oder der Prozentsatz —, nicht die Zeilenzahl der Abrechnung: 18,75 % von 1.001,00 € sind
187,69 €, nicht 187,72 €, nur weil die Abrechnung in 13 Zeilen geschnitten ist. Eine gesetzliche Rundungsregel für den Betrag
gibt es weiterhin nicht („Was die Quellen nicht hergeben“), die Gruppe ist eine Festlegung von Haben. Die GoBD sind dafür
nicht der Grund: Auch die Rundung je Position ist nachvollziehbar und nachprüfbar (BMF-Schreiben vom 28.11.2019, BStBl I
S. 1269, Rz. 30–32), denn der Anteil steht an jeder Zeile. Der Grund ist die Gleichheit der beiden Wege: `documentPosting`
teilt je Satz und trifft die Summe, wer denselben Beleg über den Prozentsatz am Beleg bucht, soll dieselben Cents bekommen
wie über die Fläche je Position. Die Zahl folgt so aus Betrag und Schlüssel statt aus dem Zuschnitt des Belegs.

**Wo die Regel steht:** `bruttoAnteileGruppe` (`packages/core/src/beleg-anteile.ts`), `bruttoAnteile` ist die Gruppe mit
einer Position. Sie rechnen `flaechenTeile` (Fläche, Dauerbeleg-Vorlage), `positionenInEuro` (Fremdwährung), das Belegformular
(`entnahmenVon` in `-beleg-privatanteil.ts`, gespeichert über `positionenFuerSpeichern`), die Anzeige der Unterzeilen, die
damit zeigt, was gespeichert wird, und der Auslesepfad (`positionenAusZeilen` in `positionen.ts`, der die Entnahmen je
Steuersatz aus der Summe rundet).

**Folgen:**

- Belege mit genau einer Position je Steuersatz liefern dieselben Cents wie bisher; die bestehenden Fälle aus der Fläche
  (938,75 € Entnahme, 18.370 und 81.630 Cent in der Dauerbeleg-Vorlage) sind unverändert.
- Neu gesplittete Belege mit mehreren Positionen eines Satzes liegen in der Summe um bis zu n/2 Cent anders als bisher, je
  Position höchstens einen Cent.
- Gespeicherte Entnahmen (`fest`) und ein eingetippter Betrag (`privatBetrag`) behalten ihre Beträge und stehen außerhalb
  der Gruppe; gebuchte und versiegelte Belege werden nicht neu gerechnet, es gibt keine Migration.
- Die Unterzeile nennt den ihr aus der Gruppe zugeteilten Betrag, daneben aber den Prozentsatz ihrer eigenen Zeile. Betrag und gespeicherter
  Wert stimmen überein; der Satz ist der Schlüssel der Zeile, nicht die Rechnung aus dem Gruppen-Cent.
- [#2887](https://github.com/Speicherstadt/haben/issues/2887) („Rundungscent je Position beim Speichern erhalten“) hat
  `beleg-anteile.ts` und `privatanteil-flaeche.ts` nicht angefasst und ist nicht die Ursache. Mit diesem Nachtrag ist er in
  dem Punkt abgelöst, dass der Cent der Entnahme aus ihrer Position folgt: Er folgt der Gruppe; der Rundungscent der Steuer
  einer Position bleibt gespeichert.

**Bekannte Grenzen (Stand 12.12.2026):**

- Eine Zeile, deren Anteil einzeln auf 0 Cent rundet, kann in einer Gruppe einen Cent bekommen; `anteilFehler`
  (`-beleg-privatanteil.ts`) prüft weiter je Zeile und weist sie mit „ergeben gerundet 0 Cent“ ab. Umgekehrt kann eine
  Zeile, die einzeln 1 Cent trägt, in der Gruppe auf 0 Cent kommen, ohne dass die Prüfung das meldet. Beides bleibt
  innerhalb der Zusage von einem Cent je Zeile.
- Die Unterzeile nennt den Prozentsatz ihrer eigenen Zeile (`prozentAnzeige`) und den ihr aus der Gruppe zugeteilten Betrag. Weicht der
  Gruppen-Cent ab, stehen dort ein Prozentsatz und ein Betrag, die zusammen einen Cent neben dem genauen Anteil der Zeile
  liegen.
- Ein Dauerbeleg bleibt eine Zeile je Satz und Kategorie: `dauerbelegProbleme` weist „Jeder Steuersatz nur einmal je
  Kategorie.“ ab, und zwei Flächenzeilen desselben Satzes sind beide `privatentnahme|1900`. Eine Vorlage trägt je Gruppe
  also eine Zeile; `flaechenBetraege` ist für mehrere gerüstet, über das Formular ist der Fall nicht erreichbar.
- In Belegwährung ist `originalNet` je Zeile gerundet (`positionenAusZeilen` in `apps/web/src/server/modules/belege/positionen.ts`), die Euro-Cents der Entnahme kommen aus der Gruppe. Die Summe der Zeilen kann deshalb neben dem Euro-Cent der Gruppe liegen; der Abstand wächst mit der Zahl der Zeilen. Diese Grenze bleibt bewusst stehen: die Belegwährung folgt der Zeile, die Euro folgen dem Satz.

**Nachtrag vom 13.12.2026: Die Gruppe trägt Steuersatz und privaten Anteil (#3035)**

Der Steuersatz allein reicht nicht, denn jede Zeile bringt ihren eigenen privaten Anteil mit. Bei Telefon zu 40 % und Miete zu
25 % im selben Satz kann der Cent von einem Aufwandskonto aufs andere wandern; die Übereinstimmung mit dem Prozentsatz am
Beleg gibt es ohnehin nur bei gleichem Anteil.

**Entscheidung:** Die Rundungsgruppe ist der Steuersatz **und** der private Anteil. Zeilen mit einem anderen Anteil runden je
für sich bzw. in ihrer eigenen Gruppe, nicht in der des Satzes. Die Aufrufer übergeben weiter die Positionen eines
Steuersatzes; den zweiten Schlüssel bildet `bruttoAnteileGruppe` über `anteilSchluessel`, der ein Verhältnis `teil/gesamt` auf
einen gemeinsamen Nenner bringt.

Beispiel mit zwei Zeilen zu 19 %: 12,04 € zu 40 % (genauer Anteil 4,816 €) und 12,02 € zu 25 % (3,005 €). Über eine
gemeinsame Gruppe rundete Haben 7,82 € auf beide Zeilen und gab der Miete 3,00 € (2,52 € und 0,48 €) statt der 3,01 € ihres
Prozentsatzes; getrennt sind es 4,82 € (4,05 € und 0,77 €) und 3,01 € (2,53 € und 0,48 €). Beide Ausgaben sind mit dem Code
gemessen, nicht von Hand gerechnet.

**Folgen:**

- Belege und Vorlagen, deren Positionen eines Satzes alle denselben Anteil tragen, liefern dieselben Cents wie nach dem
  Nachtrag vom 12.12.2026; der bestehende Fall (ein Anteil, mehrere Sätze) bleibt unverändert.
- Gemischte Anteile in einem Satz liegen je Gruppe um bis zu n/2 Cent anders als bisher, je Position höchstens einen Cent.
  Die Summe je Anteil trifft weiter den Anteil des Gesamtbetrags ihrer Gruppe.
- Gebuchte und gespeicherte Entnahmen bleiben, wie sie sind; eine Migration gibt es nicht. Eine gespeicherte Entnahme (`fest`)
  und ein eingetippter Betrag (`privatBetrag`) stehen weiter außerhalb der Gruppe.
- Die Anzeige der Unterzeile nennt den ihrem Anteil zugeteilten Betrag und daneben den Prozentsatz ihrer eigenen Zeile; beides
  gehört jetzt derselben Gruppe und liegt höchstens einen Cent auseinander.

**Offen:**

- Die konsolidierte Fassung des UStAE vom 13.11.2026 wurde nicht geöffnet; geprüft wurde über die Änderungsschreiben seit dem Stand vom 9.4.2026. Das BMF-Schreiben vom 9.4.2026 mit dem Aktenzeichen S 7104 ist nicht gelesen.
- Wie DATEV beim Faktor 2 intern rundet, ist nicht dokumentiert.
- EuGH C-484/06 (Koninklijke Ahold) ist nur über C-488/07 Rn. 25 und 27 geprüft, nicht im Volltext.
- Ein Privatanteil, den jemand als Betrag statt als Prozentsatz eingibt, hat p = Betrag / Brutto ohne Zwischenrundung. Leitet Haben p später aus einem Aufteilungsschlüssel ab, wäre er nach UStAE 15.17 Abs. 3 Satz 6 auf zwei Nachkommastellen aufzurunden. Seit #2467 lässt sich der Betrag in „davon privat“ eingeben: Seine Steuer ist der kaufmännisch gerundete Anteil Betrag / Brutto an der Steuer der Position; ergibt der Betrag genau einen ganzen Prozentsatz nach B2, gilt dessen Aufteilung.

**Quellen:**

- [§ 15 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)
- [UStAE beim BMF](https://www.bundesfinanzministerium.de/Web/DE/Themen/Steuern/Steuerarten/Umsatzsteuer/Umsatzsteuer_Anwendungserlass/umsatzsteuer_anwendungserlass.html): 3.4 Abs. 4, 14.5 Abs. 20, 15.2c Abs. 2, 15.4 Abs. 1 und 3, 15.16 Abs. 4, 15.17 Abs. 3 und 3a
- [BMF-Schreiben vom 29.10.2026](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2026-10-29-vorsteuerabzug-leistung-insolvenzverwalter.pdf?__blob=publicationFile) (UStAE 15.16 Abs. 4 neu)
- [BMF-Schreiben vom 15.10.2026](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2026-10-15-obligatorische-elektronische-rechnung.pdf?__blob=publicationFile&v=2) (14.5 Abs. 20 unberührt)
- [EuGH, 18.12.2008, C-488/07](https://lexetius.com/2008,3487), Rn. 25 und 27
- [BFH, 15.04.2010, V R 11/09](https://www.bundesfinanzhof.de/en/entscheidungen/entscheidungen-online/decision-detail/STRE201050514/) (Rundungsdifferenz von 0,07 €: unter 1 € wie eine Nullfestsetzung, weil nicht erhoben wird; Verfahrensrecht, keine Grenze für die Aufteilung)
- DATEV-Hilfe [1004241](https://help-center.apps.datev.de/documents/1004241) und [1004323](https://help-center.apps.datev.de/documents/1004323)

### Nachtrag: Übergang beendet (#1975, 13.12.2026)

Das bisherige Formular, das Aufteilungsformular und mit ihnen `privatanteilDerPositionen` sind entfallen. Die Wege über diese Formulare unter „Entscheidung“ und „Folgen“ gibt es nicht mehr. Einen Prozentsatz am Beleg hat nur noch festgeschriebener Altbestand, und er bucht weiter wie oben (`documentPosting`).

### Nachtrag: Plus und Minus im selben Satz (#3608, 21.12.2026)

Im Entwurf trägt in einem Satz mit Plus- und Minus-Positionen jede Position die Steuer ihres eigenen Nettos; bisher bekam dort keine eine Steuer, sobald eine Entnahme dabei war, und das Formular zeigte das Netto als Brutto. Eine abgespaltene Entnahme behält ihre Steuer, solange sie zu ihrem eigenen Netto passt; die Steuer des Satzes ist dafür kein Maßstab. Weicht die Summe von der Steuer des Satzes ab, verteilt Haben nur die Abweichung auf die übrigen Positionen, nach ihren Beträgen ohne Vorzeichen (`steuerBeiPlusUndMinus`). Weist der Beleg für den Satz 0 € Steuer aus, obwohl die Positionen mehr als einen Cent je Position ergäben, bekommt auch keine Position eine; in Euro gilt das nur ohne Entnahme. Buchen lässt sich so ein Satz weiter nicht, außer bei einer [Abrechnung über einen Zeitraum](abrechnung-zeitraum.md): Sie bucht die Differenz.
