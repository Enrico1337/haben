---
title: "Entscheidung: Fläche an der Entnahme"
description: >-
  Entscheidung zu #2721: Eine Entnahme trägt in document_splits.allocation, wie ihr Betrag entstand, heute
  betriebliche und ganze Fläche in Tausendsteln. Betrieblich wird auf zwei Nachkommastellen aufgerundet, privat
  ist der Rest; maßgeblich bleibt der gespeicherte Betrag.
---

# Entscheidung: Fläche an der Entnahme

**Status:** umgesetzt mit dem Pull Request zu [#2721](https://github.com/Speicherstadt/haben/issues/2721), für die Positionen der Dauerbelege mit dem zu [#2812](https://github.com/Speicherstadt/haben/issues/2812) (Nachtrag vom 10.12.2026); Entscheidung des Maintainers vom 08.12.2026.
**Bezug:** [Position gehört zu einer Position](positionen-parent-id.md), [Privatanteil mit zwei Nachkommastellen](privatanteil-nachkommastellen.md), [Rundung des Privatanteils](privatanteil-rundung.md), [Belege: Nach Fläche](../belege.md#nach-fläche), [#2721](https://github.com/Speicherstadt/haben/issues/2721).

**Anlass:** Wer ein häusliches Arbeitszimmer absetzen darf (§ 4 Abs. 5 Satz 1 Nr. 6b EStG), teilt die Miete der Wohnung nach der Fläche, etwa 14,77 von 80,42 qm. Das ergibt 18,3661 % betrieblich. Mit einem Satz von zwei Nachkommastellen ([#2623](https://github.com/Speicherstadt/haben/issues/2623)) musste man selbst runden, und nach dem Speichern öffnete die Entnahme als Betrag. Woraus der Satz entstand, ging verloren.

**Entscheidung:**

- **Eine Spalte an der Entnahme.** `document_splits.allocation` (jsonb, nullable, ohne Standardwert) trägt `{"kind":"area","business":14770,"total":80420}`, die Flächen in Tausendsteln wie Mengen. Ein CHECK lässt sie nur an einer Zeile `privatentnahme` mit bekanntem `kind` zu. Maßgeblich bleibt der gespeicherte Betrag ([Position gehört zu einer Position](positionen-parent-id.md)); die Flächen sagen, woraus er entstand.
- **Allgemeiner Name.** Die Spalte heißt nach der Aufteilung, nicht nach der Fläche. Ein weiterer Schlüssel, etwa nach Kilometern, wird ein neues `kind`, und eine neue Migration erweitert den CHECK; anders als im ersten Entwurf in [#2721](https://github.com/Speicherstadt/haben/issues/2721) vom Maintainer so bestätigt. Wie bei `parent_id` lässt sich eine versiegelte Spalte nicht umbenennen.
- **Rundung:** betrieblich = Fläche betrieblich / Fläche ganz, auf zwei Nachkommastellen aufgerundet, privat der Rest bis 100 %. Die Entnahme entsteht aus diesem Satz nach B2 ([Rundung des Privatanteils](privatanteil-rundung.md)). Aufgerundet wird zugunsten des Betriebs. Das ist eine Festlegung von Haben: UStAE 15.17 Abs. 3 Satz 6 rundet bei der Vorsteueraufteilung nach § 15 Abs. 4 UStG auf zwei Nachkommastellen auf und taugt als Beleg dafür so wenig wie für die zwei Nachkommastellen ([Privatanteil mit zwei Nachkommastellen](privatanteil-nachkommastellen.md)).
- **Prüfung vor dem Schreiben.** `flaecheIssues` in `packages/core` lehnt ab: die Fläche an einer Zeile, die keine Entnahme einer Position ist; die Fläche an der Entnahme einer Position, deren Kategorie keinen Anteil nach Fläche kennt (`miete`, `arbeitszimmer`); eine Entnahme, deren Netto oder deren Steuer mehr als zwei Cent vom Satz der Fläche abweicht. Die Steuer zählt gegen die aus dem Netto gerechnete, nicht gegen die laut Rechnung: Eine Abweichung davon trägt der Betrieb. Bei Fremdwährung zählt nur das Netto in der Währung des Belegs.
- **Nur bei Räumen.** Im Menü **⋯** steht **Privatanteil nach Fläche** bei `miete` und seit [#2853](https://github.com/Speicherstadt/haben/issues/2853) auch bei `arbeitszimmer` ([DESIGN.md](https://github.com/Speicherstadt/haben/blob/main/DESIGN.md): Sonderfälle auf Abruf). Die Freischaltung für das Arbeitszimmer hat der Maintainer am 11.12.2026 entschieden (#2853); sie folgt nicht aus #2721. Die Kategorie am Arbeitszimmer bleibt `arbeitszimmer`, die Fläche steht wie bei der Miete an der Entnahme. Eine Einstellung in den Firmendaten gibt es nicht; das Exportformat der Firmendaten bleibt.

**Folgen:**

- Bestehende Entnahmen haben keine Fläche und öffnen wie bisher. Die Spalte ist ohne Standardwert, alte Siegel bleiben gültig.
- Duplizieren und erneut Erfassen nach einem Storno übernehmen die Flächen.
- REST-API, `belege.csv` und der Feldvertrag der Belegvorlagen geben die Fläche nicht aus.
- Ein häusliches Arbeitszimmer gehört in die Anlage EÜR „ausschließlich“ in seine eigene Zeile (Anleitung zur Anlage EÜR 2025, Zeile 65), die Haben noch nicht kennt ([#2391](https://github.com/Speicherstadt/haben/issues/2391)); gebucht als `miete` steht es in der Zeile der Miete ([Belege: Nach Fläche](../belege.md#nach-fläche)).
- Dauerbelege tragen keine Fläche; das folgt mit [#2812](https://github.com/Speicherstadt/haben/issues/2812).

### Nachtrag: Fläche an der Position der Vorlage (10.12.2026)

Mit [#2812](https://github.com/Speicherstadt/haben/issues/2812) trägt auch die Vorlage eines Dauerbelegs die Fläche an ihrer Position; der letzte Punkt unter **Folgen** gilt damit nicht mehr. Die Entscheidung selbst bleibt, wie sie oben steht.

- **Anderer Speicherort.** Die Positionen einer Vorlage liegen nicht in `document_splits`, sondern als jsonb in `recurring_documents.amounts` ([Datenmodell](../architektur-datenmodell.md)). Dort trägt die Zeile der Entnahme `allocation` in derselben Form wie die Spalte am Beleg (`{"kind":"area","business":14770,"total":80420}`), neben `key` und `parentKey`. Die Prüfung ist dieselbe (`flaecheIssues` in `packages/core`), sie läuft über alle Zeilen der Vorlage — auch über eine Zeile ohne Betrag, die der Lauf nicht mitnimmt. Sie prüft den Verweis der Fläche auf ihre Ausgangsposition, die Kategorie dieser Position und die Beträge gegen die Fläche; eine Position mit 0,00 € passiert sie und wird trotzdem gespeichert.
- **Zwei Zeilen gespeichert, eine im Formular.** Gespeichert trägt die Position den betrieblichen Rest und die Entnahme den privaten Teil, zusammen den ganzen Betrag. Das Formular führt beide beim Öffnen zu einer Zeile zusammen (`zeilenAusVorlage`) und spaltet sie beim Speichern erneut (`formularBetraege`); ohne das teilte jedes unveränderte Speichern nur den Rest ein zweites Mal, und die Beträge schrumpften bei jedem Öffnen.
- **Der Beleg bleibt, wie er ist.** Der Lauf gibt die Fläche an die Entnahmeposition des erzeugten Belegs weiter; dort steht sie in `document_splits.allocation`. Schon erzeugte Belege behalten ihre Fläche und ihre Beträge.

### Nachtrag (11. Dezember 2026)

Die Zeile gibt es inzwischen. Mit [#2391](https://github.com/Speicherstadt/haben/issues/2391) bekommt das häusliche Arbeitszimmer eine eigene Kategorie und bringt seinen Betrag nach `E6003101`; ein Arbeitszimmer, das als `miete` gebucht ist, steht weiterhin in der Zeile der Miete, das Umhängen bleibt Handarbeit. Der Satz oben beschreibt den Stand vor #2391. Für die Kategorie soll der Flächenrechner mit [#2853](https://github.com/Speicherstadt/haben/issues/2853) ebenfalls gelten — eine Zeile in `FLAECHE_KATEGORIEN`, so vom Maintainer am 11. Dezember entschieden. Auf diesem Stand enthält die Liste nur `miete`; freigeschaltet wird sie mit #2853. Umgesetzt mit #2853: in der Liste stehen `miete` und `arbeitszimmer`.

### Nachtrag (12. Dezember 2026): die Fläche trägt auch die Jahresaufstellung

Die [Jahresaufstellung des Arbeitszimmers](../pauschalen.md#jahresaufstellung-für-den-steuerberater) liest die Fläche der Entnahme, um je Kostenzeile den betrieblichen Anteil zu zeigen ([#2934](https://github.com/Speicherstadt/haben/issues/2934)). Sie ändert die Entscheidung nicht: Die Fläche bleibt die Herkunft des Satzes, maßgeblich sind die gebuchten Beträge, und die Entnahme trägt weiterhin `parent_id` auf ihre Ausgangsposition. Ein Beleg mit zwei Räumen, also zwei Entnahmen mit verschiedenen Flächen, erscheint deshalb nicht mit einem Satz im Kopf, sondern mit einer Fläche je Beleg; hat ein Beleg zwei Räume, bleibt die Fläche auf dem Blatt leer.

### Nachtrag (13. Dezember 2026): Zeiträume folgen der Fläche, nicht der Pauschale

Die [Jahresaufstellung des Arbeitszimmers](../pauschalen.md#jahresaufstellung-für-den-steuerberater) gliedert ihre Abschnitte seit der Entscheidung in [#3000](https://github.com/Speicherstadt/haben/issues/3000) nach der Fläche der Entnahme und nicht mehr nach den Monaten der gebuchten Jahrespauschale:

- **Je Fläche ein Abschnitt.** Jede unterschiedliche Fläche (`allocation`) bekommt einen Abschnitt, von der ersten bis zur letzten Buchung dieser Fläche — etwa vor und nach einem Umzug, solange die Fläche je Beleg eindeutig ist. Trägt ein Beleg zwei Flächen, bleibt seine Fläche leer ([Nachtrag vom 12. Dezember 2026](#nachtrag-12-dezember-2026-die-fläche-trägt-auch-die-jahresaufstellung)), und seine Zeilen stehen wie alle ohne Fläche im Abschnitt „Jahr“. Ohne Fläche steht alles in einem Abschnitt „Jahr“.
- **Die Pauschale gibt keinen Zeitraum mehr.** Sie bleibt ein eigener Block mit ihrem Betrag, ihre Monate erzeugen keinen Kostenabschnitt: Haben sperrt die Übermittlung, solange Pauschale und Belege im selben Jahr gebucht sind (`arbeitszimmer-hinweise.ts`); die Abschnitte hängen trotzdem nur an den Belegen.
- **Ein Satz statt einer Handeingabe.** Welche Monate das Zimmer Mittelpunkt der gesamten betrieblichen Tätigkeit war, steht bei tatsächlichen Kosten nirgends; das Blatt sagt das in einem Satz und verlangt keine Eingabe.

### Nachtrag (20. Dezember 2026): Halbjahresseiten statt Flächenabschnitte (#3538)

Mit [#3538](https://github.com/Speicherstadt/haben/issues/3538) gliedert die [Jahresaufstellung des Arbeitszimmers](../pauschalen.md#jahresaufstellung-für-den-steuerberater) ihre Tabellen nicht mehr nach Flächenabschnitten, sondern hat eine kompakte 3-Seiten-Form: Seite 1 trägt Kopf, den Block „Betrieblicher Anteil netto“, Abzugsmethode, Kontenzeile, Jahresübersicht, Hinweise, Belegverzeichnis und Umfang. Danach folgt je eine Seite für Januar bis Juni und für Juli bis Dezember mit den Zeilen je Monat, Monatssummen und der „Summe Halbjahr“. Der Nachtrag vom 13. Dezember 2026 beschreibt den Stand davor und bleibt dafür stehen.

Die Fläche steht nur noch als Infozeile im Block „Betrieblicher Anteil netto“. `arbeitszimmerAufstellung` in `packages/core` sammelt die unterschiedlichen Flächen (`flaechen`, nach dem ersten Monat sortiert, mit Zeitraum) und zählt die Buchungen ohne Fläche (`zeilenOhneFlaeche`). `flaechenZeilen` in `packages/dokumente` formt daraus eine Zeile je Fläche mit Anteil und — bei mehr als einer Fläche — Zeitraum und hängt die Buchungen ohne Fläche an; die Vorlage `arbeitszimmer-aufstellung.typ` setzt sie unter den Betrag.

Die Regel des Nachtrags vom 13. Dezember 2026 gilt fort: Die Fläche folgt den Buchungen und nicht den Monaten der Pauschale, die Pauschale gibt keinen Zeitraum, und die Monate mit Mittelpunkt verlangt das Blatt bei tatsächlichen Kosten nicht.

Mit [#3583](https://github.com/Speicherstadt/haben/issues/3583) entfällt der frühere Mittelpunkt-Absatz auf dem Blatt: Es weist den Mittelpunkt der Betätigung nicht mehr aus und erklärt das Datenmodell nicht mehr in einem eigenen Absatz. Der Nachtrag vom 13. Dezember 2026 bleibt unverändert stehen.
