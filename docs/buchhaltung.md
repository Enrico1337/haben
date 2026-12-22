---
title: "Buchungslogik: Konten, Steuerschlüssel und GoBD"
description: >-
  Wie Haben bucht: Konten nach SKR03 und SKR04, Steuerschlüssel, doppelte Buchführung im
  Hintergrund und die GoBD-Unveränderbarkeit per Hash-Kette.
---

# Buchhaltung in Haben (Buchungslogik)

Diese Seite richtet sich an Nutzer, die ihre Buchungen nachvollziehen wollen, und an Steuerberatungen.

## Grundsätze

- **Beträge in Cent.** Alle Geldbeträge sind ganze Cent, Steuersätze Basispunkte (1900 = 19 %). Es gibt keine Gleitkommarechnung mit Geld. Rechnungen runden die Steuer je Steuersatz auf die Summe der Positionen, nicht je Position.
- **Doppelte Buchführung im Hintergrund.** Jede Buchung im Journal hat mindestens zwei Zeilen, je Zeile Konto, Soll oder Haben und Steuerschlüssel. Reine Meldebuchungen können nur eine Zeile ohne Betrag mit Steuerschlüssel und Bemessungsgrundlage enthalten. Haben rechnet die Voranmeldung und die EÜR aus dem Journal ([Wie die Kennzahlen entstehen](umsatzsteuer.md#wie-die-kennzahlen-entstehen)). Ein [Abgleich](#abgleich-im-journal) prüft das Journal gegen gespeicherte Daten wie Rechnungen, gesendete Anmeldungen und Kontoauszüge.
- **Festschreibung ab Entstehung.** Eine Buchung wird im selben Schritt angelegt und festgeschrieben, in dem der Vorgang passiert. Soll muss gleich Haben sein; eine nicht festgeschriebene Buchung lehnt die Datenbank ab.
- **Korrektur nur per Gegenbuchung.** Festgeschriebene Buchungen, Rechnungen, Belege und gesendete Voranmeldungen lassen sich nicht ändern oder löschen. Eine Rechnung wird storniert oder korrigiert, eine Zahlungszuordnung per Gegenzeile und Gegenbuchung aufgehoben, eine Voranmeldung berichtigt.
- **Ein Kontenrahmen je Buchung.** Jede Buchung speichert den Kontenrahmen, mit dem sie entstanden ist, und das ist immer der aus den Firmendaten. Ein Wechsel des Kontenrahmens in den Einstellungen gilt nur für künftige Buchungen und ist nur möglich, solange es im laufenden Jahr noch keine Buchung gibt; bei GmbH und UG nur vor der ersten Buchung überhaupt.

## GoBD: Unveränderbarkeit in der Datenbank

Was festgeschrieben ist, lässt sich nicht mehr ändern oder löschen, auch nicht mit SQL von Hand an Haben vorbei: Die Sperren stecken in der Datenbank selbst, nicht nur in der App. Mit [getrennten Datenbankrollen](installation-konfiguration.md#getrennte-datenbankrollen) kann auch die laufende App sie nicht abschalten; ohne die Trennung warnt **Einstellungen › Prüfung und Betrieb › Datenbankzugriff**. Der Betreiber hat weiterhin vollen Zugriff auf Server und Datenbank; den Nachweis tragen zusätzlich Prüfwerte und Backups. Wie das technisch umgesetzt ist: [Architektur](architektur.md#unveränderbarkeit-und-manipulationserkennung).

| Was | Wirkung |
| --- | --- |
| Buchungen, Rechnungen, Belege, Voranmeldungen | Ab dem Festschreiben weder änderbar noch löschbar, samt Positionen, Steuerzeilen und Beträgen. Eine Buchung ist festgeschrieben, sobald sie entsteht, und Soll muss gleich Haben sein |
| Bankumsätze, Zuordnungen, Kassenbuch, Pauschalen, AfA, Übermittlungen an ELSTER, Änderungsprotokoll | Nur anhängen: eine Korrektur ist eine neue Gegenzeile |
| Kontakte | Nicht löschbar; jede Änderung legt eine neue Version an |
| Angebote | Nach dem Festschreiben nur noch Antwort des Kunden und Verweis auf die Rechnung änderbar |
| Nummernkreise | Der Zähler kann nicht sinken |
| Anlagen | Sobald AfA oder Eröffnung gebucht ist, sind die Grundlagen der Abschreibung fest; Abgang, Sonder-AfA und Wechsel zur linearen AfA gehen nur in ein noch nicht gebuchtes Jahr |
| Gemietete und geleaste Fahrzeuge | Nach der ersten Buchung der Privatnutzung sind Listenpreis, Antrieb, Satz, Umsatzsteuer, Beginn und „In Haben ab“ fest; das Ende geht nur in ein noch nicht gebuchtes Jahr ([Anlagen](anlagen.md#gemietete-und-geleaste-fahrzeuge)) |
| Zuordnungen im Bankabgleich | Vorzeichen wie der Umsatz, zusammen nicht mehr als der Umsatz |
| Firmendaten | Kontenrahmen, Versteuerung und das Einschalten von § 19 UStG sind gesperrt, sobald im laufenden Jahr gebucht ist; die Rechtsform ab der ersten Buchung, ausgenommen der [Registerstatus eines Einzelunternehmens](einrichtung.md#eingetragene-kaufleute-ek); bei GmbH und UG der Kontenrahmen ab der ersten Buchung |

### Änderungsprotokoll

Jede Änderung an den wichtigen Daten steht mit Zeitpunkt, Person, altem und neuem Wert im Änderungsprotokoll: Firmendaten, Zertifikate, Voranmeldungen und Übermittlungen, Kontakte, Rechnungen, Buchungen, Nummernkreise, Belege, Bank, Importe, Zuordnungen und Archivdateien. Dateien und verschlüsselte Inhalte stehen dort nicht, bei Dateien meist ihr Hash.

Haben hält außerdem fest, welche Version von Haben und PostgreSQL wann im Einsatz war, so bleibt nachvollziehbar, welche Programmlogik zu einem Buchungszeitpunkt aktiv war (GoBD, [BMF-Schreiben vom 28.11.2019](https://www.lfst.bayern.de/fileadmin/RESSOURCEN/INFORMATIONEN/Steuerinfos/Weitere_Themen/Aussenpruefung/2019-11-28-GoBD-1.pdf), Rz. 150 und 154). Den Verlauf siehst du unter **Einstellungen › Prüfung und Betrieb › Version** und im Jahresarchiv (`protokoll/versionen.csv`).

### Manipulationserkennung: Hash-Kette und Siegel

Die Sperren verhindern Versehen. Wer die Datenbank direkt ändern kann (Betreiber, Wiederherstellung eines Backups), kommt an ihnen vorbei. Damit das auffällt:

- **Hash-Kette:** Jeder Eintrag im Änderungsprotokoll trägt eine lückenlose Nummer und den Hash seines Vorgängers. Wird ein Eintrag geändert oder gelöscht, bricht die Kette.
- **Siegel:** Beim Festschreiben bekommt jede Buchung, Rechnung (samt PDF und Anhängen), jeder Beleg, jede Voranmeldung, jedes Angebot, jede Lohnabrechnung und jede gebuchte Anlage ein Siegel: Haben hält ihre Daten als Dokument fest und den Hash darüber. Zeilen in Kassenbuch, Zuordnungen, Pauschalen, AfA und gebuchter Privatnutzung gemieteter oder geleaster Fahrzeuge bekommen es schon beim Anlegen. Siegel aus Versionen vor dem Dokument behalten ihren Hash; das Update legte zu jedem den Text ab, über den er ging, und vermerkte das im Protokoll.
- **Dateien:** Belege und andere Dateien liegen unter ihrem Hash im Dateisystem, mit [`STORAGE_ENCRYPTION_KEY`](installation-konfiguration.md#belegdateien-verschlüsseln) verschlüsselt unter einem daraus abgeleiteten Namen ([Dateiablage](architektur.md#dateiablage)). Einmal am Tag liest Haben jede Datei und vergleicht sie mit ihrem Hash. Nach den GoBD genügt die Ablage im Dateisystem der Unveränderbarkeit nur mit zusätzlichen Maßnahmen (BMF-Schreiben vom 28.11.2019, Rz. 110); die Prüfung macht eine gelöschte oder veränderte Datei sichtbar, zurück holt sie nur ein [Backup](installation-backup.md).
- **Bestand:** Für die Zeit vor dem Update, mit dem Haben Kette und Siegel einführte, bezeugt die Kette nichts; ein Eintrag im Protokoll weist darauf hin.

**Prüfen** unter **Einstellungen › Prüfung und Betrieb › Änderungsprotokoll prüfen**: „Kette prüfen“ rechnet jeden Hash und jedes Siegel nach und meldet:

- geänderte, gelöschte oder fehlende Einträge im Änderungsprotokoll,
- gelöschte festgeschriebene Datensätze, aufgehobene Festschreibungen und Siegel, deren Dokument verändert wurde („Inhalt passt nicht zum Siegel“) oder fehlt, samt PDF, auf das es verweist,
- festgeschriebene Datensätze, deren Daten nicht mehr zu ihrem versiegelten Dokument passen („Tabellen weichen vom Dokument ab“): Das Siegel ist dann heil, geändert wurden die Daten, aus denen Haben liest,
- nur anhängbare Zeilen ohne eigenes Siegel, die fehlen oder von ihrem Eintrag im Protokoll abweichen,
- abgeschaltete, fehlende oder veränderte Sperren und Datenbankobjekte, die sie umgehen könnten,
- den letzten Lauf der Dateiprüfung mit der Zahl fehlender, veränderter oder nicht lesbarer Dateien. Bei mehr als 100 Befunden zeigt Haben die ersten 100 einzeln an. „Dateien prüfen“ liest alle Dateien sofort, was bei vielen Belegen dauern kann.

Die Prüfung zeigt auch Anzahl und Größe [verwaister Dateien](installation-backup.md#dokumentenspeicher-prüfen-und-aufräumen). Sie können etwa nach einem abgebrochenen Upload zurückbleiben. Das ist ein Hinweis für den Betrieb. Haben löscht sie bei der Prüfung nicht.

Kann Haben bei einer nur anhängbaren Zeile ohne eigenes Siegel den Eintrag zum Anlegen nicht lesen, nennt es die Nummer des Eintrags im Protokoll und prüft die übrigen Zeilen derselben Tabelle weiter.

Unter den Befunden steht die **Prüfsumme der Sperren**. Jedes Release nennt sie in den Versionshinweisen auf GitHub. Stimmt sie überein, gleichen die Sperren deiner Datenbank den ausgelieferten.

Unter **Kontenkollisionen** nennt die Prüfung außerdem eigene Konten, deren Nummer Haben inzwischen selbst verwendet (außer einer, die wie das Konto der Elternkategorie zählt, siehe [Eigene Konten](#eigene-konten)), auch archivierte und aus früheren Kontenrahmen. Liegt die Nummer in einer Gruppe der [Hinzurechnung bei der Gewerbesteuer](gmbh-abschluss.md#körperschaft--und-gewerbesteuer-gmbh-und-ug), die Elternkategorie aber nicht, steht das dabei. Eine Kollision ist kein Hinweis auf eine beschädigte Kette, kann aber Auswertungen verfälschen: Kläre die Zuordnung mit deiner Steuerberatung. Archivieren allein löst sie nicht.

**Was die Kette nicht kann:** Sie verhindert keine Änderung, sie macht sie sichtbar. Wer vollen Zugriff hat, kann nach einer Änderung auch Kette und Siegel neu berechnen; wer Sperren abschaltet, Daten ändert und sie unverändert wieder einschaltet, hinterlässt an den Sperren keinen Befund. Das fällt nur mit einem Prüfwert auf, der außerhalb des Servers liegt. Hebe den Prüfwert deshalb separat auf.

- Haben schickt den Prüfwert (`Nr. <seq> · <Hash>`) einmal pro Woche per E-Mail an die Adresse für Erinnerungen, wenn sich etwas geändert hat, die Prüfung einen Befund meldet oder es verwaiste Dateien gibt (abschaltbar unter Einstellungen › E-Mail). Die Mail nennt die Befunde zu Kette, Siegeln, Sperren und Dateien sowie Anzahl und Größe verwaister Dateien. Sie meldet auch, wenn die Prüfung scheitert.
- Im Jahresarchiv steht der Prüfwert in `protokoll/pruefwert.txt`.

Einen aufbewahrten Prüfwert fügst du unter „Änderungsprotokoll prüfen“ ein. Stimmt er, sind die Einträge bis zu dieser Nummer unverändert. Fehlt der Eintrag, wurde ein älteres Backup eingespielt oder es wurden Einträge gelöscht. Stärker sind schreibgeschützte Backups (z. B. Object Lock).

**Nicht abgedeckt** sind stille Änderungen an Daten, die sich ändern lassen und kein Siegel haben, etwa Kontakte und Einstellungen, und an Angaben, die nach dem Festschreiben änderbar bleiben (Bezeichnung einer Anlage, Antwort auf ein Angebot). Jede Änderung über Haben steht im Änderungsprotokoll, eine Änderung an Haben vorbei findet die Prüfung dort nicht.

#### Wenn die Prüfung etwas findet

| Befund | Was du tust |
| --- | --- |
| Kette, Siegel oder nur anhängbare Zeilen | Schreibende Zugriffe stoppen, mit dem Betreiber klären, was passiert ist, einen außerhalb aufbewahrten Prüfwert vergleichen, im Zweifel aus einem geprüften [Backup wiederherstellen](installation-backup.md#wiederherstellen) und mit der Steuerberatung sprechen |
| Sperren abgeschaltet, verändert oder umgangen | Als Betreiber schreibende Zugriffe stoppen und die gemeldeten Objekte mit der Eigentümerverbindung zurücksetzen: Trigger wieder einschalten, gemeldete Vorgaben, Regeln, Zeilensicherheit und fremde Objekte entfernen, gemeldeten Rollen das Ausführen von Triggerfunktionen entziehen (`REVOKE EXECUTE`), fehlende Trigger und Funktionen aus den Migrationen der passenden Version wiederherstellen. Veränderte eingebaute Funktionen von PostgreSQL bringt nur die Wiederherstellung eines frischen Backups zurück. Danach neu verbinden, erneut prüfen und einen außerhalb aufbewahrten Prüfwert vergleichen |
| Datei fehlt oder ist verändert | Die Datei aus dem [Backup](installation-backup.md#wiederherstellen) zurückholen |
| Prüfung abgebrochen | Über Kette und Siegel sagt der Bericht dann nichts; die Ursache steht in der Meldung und im Log |

Haben repariert nichts automatisch.

## Abgleich im Journal

<a id="abgleich-von-journal-umsatzsteuer-und-eür"></a>

Voranmeldung und EÜR rechnen aus dem Journal. Statt sie ein zweites Mal aus Rechnungen, Belegen und Zahlungen zu rechnen, prüft der Abgleich gespeicherte Daten gegen das Journal und das Journal in sich. Eine Abweichung heißt: Eine Buchung passt nicht zu ihrem Beleg, zur gesendeten Anmeldung oder zum Kontoauszug, oder jemand hat Daten an Haben vorbei geändert.

| Prüfung | Verglichen wird |
| --- | --- |
| Umsatzsteuer-Verprobung, je Monat | Je Buchung die Steuer auf den Steuerkonten gegen Bemessungsgrundlage mal Satz aus Konto und [Steuerschlüssel](#steuerschlüssel-und-kennzahlen) für Umsatz-, Erwerb- und Vorsteuer je Satz (die Umsatzsteuer bei Ist erst mit der Zahlung). Ein Cent je Satz und Buchung gilt als Rundung. Bei anteiligem Vorsteuerabzug ([§ 15 Abs. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)) darf die Vorsteuer nur nicht höher sein als Bemessungsgrundlage mal Satz, wenn die nicht abziehbaren Anteile die Lücke zur vollen Vorsteuer genau füllen. Weicht die Vorsteuer eines Belegs ab, rundet meist der Lieferant je Position: ein Hinweis zum Prüfen (abziehbar ist nur die geschuldete Steuer, UStAE 15.2 Abs. 1), keine Abweichung. |
| Gesendete Voranmeldungen | Je Zeitraum die zuletzt gesendete Anmeldung (auch eine Berichtigung) gegen die Rechnung aus dem Journal, je Kennzahl außer [Kz 50](umsatzsteuer.md#umsatzsteuer-kz-81-und-86), die schon in Kz 81, 86 und 87 steckt; bei von Hand überschriebenen Werten die beim Speichern berechneten; bei einem Vermerk mit Rundung Kz 83 ohne sie ([Abgabe vermerken](elster-abgabe.md#abgabe-außerhalb-von-haben-vermerken)). So fällt auf, wenn eine Buchung oder eine neue Version von Haben einen angemeldeten Zeitraum still verändert. Ältere Anmeldungen vergleicht der Abgleich so, wie Haben sie damals berechnet hat (etwa Kz 48 ohne die Umsätze als Kleinunternehmer). |
| Übermittelte und vermerkte Jahreserklärungen | Je über Haben übermittelter Umsatzsteuererklärung und Anlage EÜR jede übermittelte Zahl gegen die Rechnung aus dem Journal, ohne Vorauszahlungen und Abschlusszahlung (sie kommen aus den Voranmeldungen); bei einer [vermerkten](jahreserklaerung.md#abgabe-außerhalb-von-haben-vermerken) jede beim Vermerk gerechnete Zahl, bei älteren Vermerken nur Gewinn bzw. Steuer. So fällt auch eine Änderung an EÜR-Zeilen auf, die keine Voranmeldung berühren. |
| Gesendete ZM | Je Quartal mit gesendeter oder [vermerkter](umsatzsteuer.md#außerhalb-von-haben-abgegeben) [Zusammenfassender Meldung](umsatzsteuer.md#zusammenfassende-meldung) der Stand beim BZSt nach dem Vermerk und allen Meldungen gegen Kz 21 (sonstige Leistungen) und Kz 41 (Lieferungen) des Quartals aus dem Journal, in vollen Euro; bis zu einem Euro je Zeile und Voranmeldung ist Rundung. Die ZM rechnet aus den Rechnungen; eine Lieferung, die dort nicht oder falsch steht, ist steuerpflichtig ([§ 4 Nr. 1 Buchst. b UStG](https://www.gesetze-im-internet.de/ustg_1980/__4.html), Anleitung zur Voranmeldung, Zeile 19). |
| Rechnung gegen Buchung | Je festgeschriebener Rechnung Netto und Umsatzsteuer laut Rechnung gegen die Erlös- und Steuerzeilen ihrer Buchung |
| Vorgang gegen Buchung | Je gebuchtem Beleg die Buchung Konto für Konto gegen die Zeilen, die Haben aus den Angaben des Belegs bucht; je Zuordnung im Bankabgleich, Zeile im Kassenbuch und Pauschale der Betrag gegen das Bank-, Kassen- bzw. Aufwandskonto. Bei Ist zusätzlich: Auf eine ganz erledigte Rechnung steht auf „Umsatzsteuer nicht fällig“ nichts mehr, und ihre Zahlungen melden zusammen die Bemessungsgrundlagen der Rechnung (Kz 81, 86, 43, 48, 0 %). So fällt auch ein Rest auf, den die Verprobung mit ihrer Toleranz nicht sieht. |
| Bank | Je Bankkonto: Anfangssaldo des ersten Kontoauszugs mit Salden, die im Journal gebuchten Zahlungen und der noch offene Teil der Umsätze bis zum Ende des letzten Auszugs mit Salden gegen dessen Endsaldo. Umsätze von Hand in diesem Zeitraum zählen mit; ein als Umsatz eingetragener Kontostand zählt deshalb doppelt ([Anfangsbestand](bank-von-hand.md#anfangsbestand)). |
| EÜR, je Jahr | AfA, GWG, Sammelposten, Restbuchwert, Entnahme von Anlagen, private Nutzung von Firmenwagen und Fahrrädern und die Umsatzsteuer darauf gegen das Anlagenverzeichnis und die [gemieteten und geleasten Fahrzeuge](anlagen.md#gemietete-und-geleaste-fahrzeuge), sobald AfA und Privatnutzung des Jahres gebucht sind. Im Einzelunternehmen und in der GbR: der Gewinn nach der DATEV-Formel (negativer Saldo der Erfolgskonten, der [Umsatz- und Vorsteuerkonten und der Konten, über die die Umsatzsteuer mit dem Finanzamt verrechnet wird](umsatzsteuer.md#umbuchung-der-steuerkonten-im-abschluss), Forderungen und Verbindlichkeiten im Jahr, dazu die nicht abziehbaren Beträge) gegen den Gewinn aus den Zeilen der EÜR |
| Übernommene Buchungen ohne Zeile der EÜR | Je Jahr die Buchungen aus dem [Datenimport](belegimport.md#zahlungen-journal-und-eür) auf Erfolgskonten ohne Zeile der EÜR, ohne Ausbuchungen mit Skonto oder Forderungsverlust. Im Einzelunternehmen und in der GbR je Buchung und Konto der Betrag mit der Quellbuchung als Abweichung gegen null, denn er fehlt in der EÜR; derselbe Betrag weicht deshalb auch beim Gewinn nach der DATEV-Formel ab, bei einer Buchung auf Forderungen oder Verbindlichkeiten erst im Jahr der Zahlung. Bei GmbH und UG ein Hinweis mit den Konten, die in den Auswertungen als sonstige Einnahme bzw. Ausgabe zählen, und der Zahl ihrer Buchungen ([Konten ohne eigene Zeile](auswertungen.md#was-zählt)) |
| Anzahlungsbestände | Forderungen und erhaltene Anzahlungen neuer Belegketten gegen die offenen Posten ([Anzahlungen vor Leistung](#anzahlungen-vor-leistung)) |

Nicht verglichen werden:

- **Buchungen des Anlagenverzeichnisses in der Verprobung.** Bei Hybrid- und Elektroautos weicht die Bemessungsgrundlage der Umsatzsteuer auf die Privatnutzung von der Entnahme ab; die Erlöszeile trägt dann keinen Steuerschlüssel.
- **§ 13b, ein [eigener Steuersatz](belege.md#eigener-steuersatz) und Einfuhrumsatzsteuer in der Verprobung.** Der Schlüssel bei § 13b und `VStAndere` nennen keinen Satz, der Bescheid des Zolls nennt die Steuer, keine Bemessungsgrundlage. Beides prüft „Vorgang gegen Buchung“ gegen die Beträge des Belegs.
- **Das Zwischenkonto** (SKR03 1548, SKR04 1434) einer [Gutschrift „erstattet bereits Bezahltes“](belege.md#gutschrift-für-schon-bezahltes) und eines Belegs mit Leistungsdatum nach dem Belegdatum ([Vorsteuer (Kz 66)](umsatzsteuer.md#vorsteuer-kz-66)), auch mit der Vorsteuer nach § 13b ([§ 13b als Leistungsempfänger](umsatzsteuer.md#-13b-als-leistungsempfänger)), in der Verprobung der Vorsteuer: Die Verprobung lässt Buchungen mit diesem Konto aus.
- **Die [Umbuchung der Steuerkonten im Abschluss](umsatzsteuer.md#umbuchung-der-steuerkonten-im-abschluss) in der Verprobung.** Sie meldet keinen Umsatz, die Steuer darin hat keine Bemessungsgrundlage.
- **Abschlags- und Schlussrechnungen, Rechnungen im Bilanzverfahren, aus Lexoffice übernommene Rechnungen und Belege** bei Rechnung bzw. Vorgang gegen Buchung: Ihre Buchungen rechnen Anzahlungen gegen bzw. stehen gegen den Saldenvortrag. Bei erledigten Ist-Rechnungen außerdem Rechnungen mit Korrektur oder Verrechnung; Zuordnungen auf privaten Konten, Kassenzeilen aus dem Datenimport und Belege, die die heutige Buchungslogik nicht mehr annimmt (eine später verschärfte Regel).
- **Private, ausgeschlossene Bankkonten und Zahlungsdienstleister** sowie Auszüge ohne Salden (manche CSV) beim Abgleich der Bank. Der automatische Abruf bringt den Kontostand mit und wird geprüft.
- **Eröffnungen.** Was eine Eröffnung (etwa aus dem DATEV-Stapel) auf Umsatz- und Vorsteuer vorträgt, ist in den Voranmeldungen der bisherigen Buchhaltung angemeldet und gehört nicht zum Januar.
- **Befunde, die beim [Update auf das Journal](installation-backup.md#update-auf-das-journal) übernommen wurden:** Der Abgleich meldet genau diese nicht wieder und sagt das als Hinweis; jede neue Abweichung im selben Jahr meldet er.

**Wo der Abgleich erscheint:** unter **Einstellungen › Prüfung und Betrieb › Änderungsprotokoll prüfen** und in der wöchentlichen Mail mit dem Prüfwert; die Verprobung des Zeitraums und die gesendete ZM seines Quartals auch in der [Vorprüfung](umsatzsteuer.md#vorprüfung) der Voranmeldung. Eine Abweichung ist kein Beweis für eine Manipulation, aber ein Widerspruch in den Büchern. Kläre ihn, bevor du die Voranmeldung sendest.

## Ist- und Soll-Versteuerung

Die Versteuerungsart wird unter Einstellungen festgelegt. Sie bestimmt, wann die Umsatzsteuer fällig wird:

- **Soll:** mit der Leistung. Die Rechnungsbuchung geht direkt auf das Konto „Umsatzsteuer“. Maßgeblich ist der [Leistungstag](umsatzsteuer.md#leistungstag-bei-soll-versteuerung). Die Ausnahmen stehen unter [Anzahlungen vor Leistung](#anzahlungen-vor-leistung) und [Vorauszahlung auf normale Rechnungen](rechnungen.md#vorauszahlung-auf-normale-rechnungen).
- **Ist:** mit dem Zahlungseingang. Die Rechnungsbuchung geht auf „Umsatzsteuer nicht fällig“. Beim Zahlungseingang wird der Steueranteil der Zahlung auf „Umsatzsteuer“ umgebucht, bei Teilzahlungen anteilig; die Voranmeldung zählt nach Buchungstag des Zahlungseingangs. Wie bei DATEV der Steuerschlüssel am Zahlungseingang ([DATEV-Dok. 1080673](https://help-center.apps.datev.de/documents/1080673)) trägt die Umbuchung auf „Umsatzsteuer“ die Bemessungsgrundlage des bezahlten Anteils (im Journal-Export als Bemessungsgrundlage); den Anteil zu 0 % sowie Zahlungen auf steuerfreie Rechnungen und Ausfuhrlieferungen trägt die Forderungszeile mit Steuerschlüssel und Bemessungsgrundlage; Kz 43 und 48 meldet die Voranmeldung trotzdem im [Zeitraum der Leistung](umsatzsteuer.md#umsätze-ohne-steuer-kz-21-41-43-45-und-48).

    Rundet der Steueranteil eines Satzes auf 0,00 € (kleine Raten, Restzahlungen von wenigen Cent), steht seine Bemessungsgrundlage an einer Umsatzsteuerzeile ohne Betrag; der DATEV-Export lässt solche Zeilen weg. Reverse Charge, Bauleistungen nach § 13b (Kz 60), innergemeinschaftliche Lieferung und Drittland zählen mit der Rechnung, ihre Zahlung trägt nichts.

Die Vorsteuer zählt in beiden Fällen nach Belegdatum, § 13b und innergemeinschaftlicher Erwerb im Monat der Entstehung ([§ 13b als Leistungsempfänger](umsatzsteuer.md#-13b-als-leistungsempfänger)), bei einem Leistungsdatum nach dem Belegdatum im Monat der Ausführung oder einer Zahlung davor; eine erhaltene Gutschrift mit der Angabe „erstattet bereits Bezahltes“ erst, wenn sie ausgeglichen ist, anteilig im Monat des Ausgleichs; ohne die Angabe nach Belegdatum (§ 17 Abs. 1 Satz 2 und Satz 8 UStG, siehe [Umsatzsteuer](umsatzsteuer.md#vorsteuer-kz-66)).

Zahlungen auf eine Ausgangsrechnung, Rücklastschriften, Skonto und Forderungsausfälle folgen der Versteuerung des Rechnungsjahres, auch nach einem Wechsel zum Jahresanfang. Das gilt für Bank und Kasse und für die Voranmeldung. Bereits nach Soll versteuerte Umsätze werden mit einer späteren Zahlung nicht nochmals versteuert; bei zuvor nach Ist versteuerten Umsätzen bleibt die Zahlung maßgeblich ([§ 20 UStG](https://www.gesetze-im-internet.de/ustg_1980/__20.html), [UStAE 13.6 Abs. 3](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-13/ae-13-6.html)).

Haben sperrt den Wechsel der Versteuerung, solange Rechnungen offen sind oder es im laufenden Jahr schon Buchungen gibt (siehe [Erste Schritte](einrichtung.md#wann-sich-die-einstellungen-ändern-lassen)). Die Versteuerungsart sollte vor der ersten Rechnung feststehen und nur in Absprache mit der Steuerberatung geändert werden. Die EÜR ist unabhängig davon immer eine Zufluss-Abfluss-Rechnung (siehe [Auswertungen](auswertungen.md)).

Voranmeldungen und Umsatzsteuererklärung rechnen ein Jahr nach der Versteuerung, nach der es gebucht ist, nicht nach der aktuellen Einstellung. Maßgeblich ist, was beim Anlegen der ersten Buchung des Jahres eingestellt war; das steht im Änderungsprotokoll der Firmendaten. Ohne Buchung im Jahr gilt die aktuelle Einstellung. Stellst du zum Jahreswechsel um, rechnen die Monate des Vorjahres und die Umsatzsteuererklärung dafür, die du erst im neuen Jahr abgibst, also weiter nach dem alten Verfahren. Spätere Zahlungen und Ausbuchungen auf diese Rechnungen verwenden dasselbe Verfahren; ursprüngliche Buchungen und gespeicherte Erklärungen bleiben erhalten.

Auch Storno und Rechnungskorrektur behalten das Verfahren der ursprünglichen Rechnung ([§ 17 UStG](https://www.gesetze-im-internet.de/ustg_1980/__17.html)). Schon vereinnahmtes Entgelt mindern sie erst mit der Erstattung, siehe [Bereits bezahlte Rechnung](rechnungen-korrigieren.md#bereits-bezahlte-rechnung). Wurde der Zahlungseingang bereits durch eine Rücklastschrift zurückgenommen, mindert ein anschließendes Storno die Steuer nicht nochmals. Das gilt auch für Zahlungen und Ausbuchungen auf die Korrektur und für das Storno einer Korrektur.

### Anzahlungen vor Leistung

Bei GmbH und UG erzeugt eine neu festgeschriebene reine Anzahlungsanforderung vor Leistung keine Journalbuchung. Mit der tatsächlichen Zahlung steht ihr Nettoanteil auf **1710 in SKR03** beziehungsweise **3250 in SKR04**, „Erhaltene Anzahlungen auf Bestellungen“, ohne Umsatzsteuerautomatik (AM). Die Umsatzsteuer wird getrennt geführt. Kontierung und Ablauf folgen der [Maintainerentscheidung zu #750](https://github.com/Speicherstadt/haben/issues/750#issuecomment-6837873675); Grundlage für die Erlösrealisierung sind [§ 252 Abs. 1 Nr. 4 und 5 HGB](https://www.gesetze-im-internet.de/hgb/__252.html), der Bilanzausweis steht in [§ 266 Abs. 3 C.3 HGB](https://www.gesetze-im-internet.de/hgb/__266.html).

Die erste tatsächlich erbrachte Schlussleistung löst die Anzahlungsverbindlichkeit auf und realisiert den vollen Nettoerlös im Leistungszeitraum, bei Ist ebenso wie bei Soll und auch bei einem Schlussrest von null. Beispiel: 357 € Zahlung im Dezember für 300 € netto Anzahlung und 1.000 € netto Gesamtleistung im Januar ergeben 300 € erhaltene Anzahlungen im Dezember und 1.000 € Erlös im Januar. Ein bloßes Schlussrechnungsstorno nimmt diese Leistung nicht zurück; ein eindeutig zugeordneter, betragsgleicher Ersatz erzeugt keinen weiteren Erlös. Belegbezug, Zahlungsübernahme und Grenzen des Ersatzes stehen unter [Abschlags- und Schlussrechnung](rechnungen.md#abschlags--und-schlussrechnung).

Die offenen Posten trennen im neuen Verfahren:

- **Unbilanzierte Anzahlungsanforderungen:** vor Leistung angefordert, aber noch nicht bezahlt; sie zählen nicht zum bilanzierten Forderungssaldo.
- **Bilanzierte Forderungen:** bereits realisierte, noch offene Ansprüche. Zwischen Papierstorno und Ersatz bleibt der Schlussrest als **Ersatzrechnung offen** enthalten.
- **Erstattungen aus Anzahlungen:** Rückzahlungsansprüche aus bezahlten Anforderungen vor Leistung, getrennt von den Forderungen.

Der [Abgleich](#abgleich-im-journal) vergleicht Forderungen und erhaltene Nettoanzahlungen derselben neuen Belegketten mit den datierten Nebenbüchern. Die Restlaufzeiten zum 31. Dezember verwenden denselben Stichtagsstand; unbilanzierte Anforderungen bleiben draußen, ein fortbestehender Schlussrest und seine damalige Fälligkeit bleiben enthalten. Erst später datierte Zahlungen oder Ersatzbelege ändern den früheren Stand nicht.

Das neue Bilanzverfahren gilt bei GmbH und UG für neue Anforderungen, ihre Folgebelege und [geeignete normale Rechnungen](rechnungen.md#vorauszahlung-auf-normale-rechnungen). Bestehende festgeschriebene Belege, Buchungen, Siegel und abgeschlossene Jahre werden nicht umgerechnet; ihre Korrekturen behalten das bisherige Verfahren. Die EÜR des Einzelunternehmens bleibt zahlungsbezogen. Für Fremdwährung gelten die [Grenzen bei Rechnungen](rechnungen.md#rechnungen-in-fremdwährung).

Eine noch unbilanzierte Anzahlungsanforderung lässt sich vor der Schlussleistung nicht als Forderungsausfall ausbuchen. Storniere dafür die Anforderung; ein Preisnachlass gehört in die Schlussrechnung. Skonto zusammen mit einer tatsächlichen Zahlung bleibt möglich ([bestätigte Grenze in #750](https://github.com/Speicherstadt/haben/issues/750#issuecomment-6850907108)).

Steuerzeitpunkt und Leistungsjahr nach einem Verfahrenswechsel folgen weiterhin [§ 13 Abs. 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13.html) und dem unter [Rechnungen](rechnungen.md#abschlags--und-schlussrechnung) beschriebenen Ablauf. Haben verwendet die vorhandenen Konten für nicht fällige und fällige Umsatzsteuer; die Umbuchungen tragen ihre Bemessungsgrundlage. Wird eine frühere Zahlung erst später zugeordnet oder eine Zuordnung aufgehoben, entstehen ergänzende Differenzbuchungen zu den betroffenen Tagen; bestehende Buchungen bleiben erhalten. Kassenbuch und Zahlungsnebenbücher erhalten keine zweite Geldbewegung für die Erlösrealisierung. Der DATEV-Export übernimmt die Kontenbewegungen und hebt die Steuerautomatik auf, damit die separat gebuchte Steuer nicht nochmals berechnet wird ([DATEV-Export](exporte.md#datev-export-für-die-steuerberatung)).

## Kontenrahmen

Haben bucht nach SKR03 oder SKR04.

Ein Wechsel zum Jahreswechsel gilt nur für künftige Buchungen. Ein noch offenes Zwischenkonto (SKR03 1548, SKR04 1434) einer [Gutschrift „erstattet bereits Bezahltes“](belege.md#gutschrift-für-schon-bezahltes) oder einer Vorsteuer, deren Umbuchung auf ihren Tag im neuen Jahr wartet ([Vorsteuer (Kz 66)](umsatzsteuer.md#vorsteuer-kz-66)), bei § 13b auch SKR03 1725 / SKR04 3865, zieht nicht mit: Der Altsaldo bleibt im alten Rahmen stehen, die Umbuchung bucht im neuen Rahmen (bei der Vorsteuer etwa 1406 an 1434, bei der Gutschrift 1434 an 1406) und findet den geparkten Betrag trotzdem, ohne ihn ein zweites Mal umzubuchen.

> [!IMPORTANT]
> Die Konten sind sorgfältig gewählt, aber nicht von einer Steuerberatung abgenommen. Sie sollten vor dem Echtbetrieb mit der Steuerberatung abgeglichen werden, besonders wenn diese mit den Daten weiterarbeitet.

### Neue Ausgabe des Kontenrahmens

DATEV gibt SKR03 und SKR04 jedes Jahr neu heraus; Konten kommen dazu, andere fallen weg. Haben richtet sich nach dem Buchungsjahr:

- **Neue Buchungen** stehen auf dem Konto, das im Jahr des Buchungsdatums galt, auch ein Nachtrag für ein früheres Jahr. So passt der [DATEV-Export](exporte.md#datev-export-für-die-steuerberatung) des Jahres zum Kontenrahmen der Steuerberatung. Konten, die du selbst angibst (manuelle und freie Buchung, Datenimport, Eröffnung), übernimmt Haben unverändert.
- **Bestehende Buchungen** bucht Haben nie um. Sie zählen in EÜR, BWA und E-Bilanz wie auf dem heutigen Konto. Ein Storno im selben Jahr bucht auf dasselbe Konto zurück; ein Storno in einem späteren Jahr und eine Stornorechnung nehmen das Konto ihres eigenen Jahres. Die früheren Nummern bleiben für [eigene Konten](#eigene-konten) gesperrt.

| Zweck | SKR03 | SKR04 | Buchungsjahre |
| --- | --- | --- | --- |
| [Homeoffice-Tagespauschale](pauschalen.md#homeoffice-tagespauschale) | 4287 | 6347 | ab 2025 |
| | 4288 | 6348 | bis 2024 |
| [Arbeitszimmer-Jahrespauschale](pauschalen.md#arbeitszimmer-jahrespauschale) | 4288 | 6348 | ab 2023 |
| Erlöse als Kleinunternehmer § 19 UStG | 8195 | 4185 | bis 2024 |
| | 8192 | 4184 | ab 2025 |
| Vorsteuer 16 % und 5 % (2. Halbjahr 2020, [Eigener Steuersatz](belege.md#eigener-steuersatz)) | 1575 / 1568 | 1405 / 1403 | bis 2023 |
| | 1570 | 1400 | ab 2024 |

Quellen: DATEV, [Programmänderungen zum Kontenrahmen 2025](https://apps.datev.de/myupdates/product-change/details/rel.1037625.productversion_i20241002140543480010133), [Kontenerläuterung zu 8195 bzw. 4185](https://wissensplattform.apps.datev.de/research/document/5360713), [Dok.-Nr. 1029365](https://apps.datev.de/knowledge/help/documents/1029365) (Kap. 4.1, Konten für 16 % und 5 %).

Mit der Steuerberatung abzustimmen ist, was im DATEV-Stapel nicht zum Kontenrahmen des Jahres passt:

- **Homeoffice-Pauschalen auf 4288 bzw. 6348:** alle für 2024 und, gebucht bis einschließlich Version 0.15.1, auch die für 2025 und 2026. DATEV führt das Konto seit 2024 als häusliches Arbeitszimmer und ein Konto der Tagespauschale erst ab 2025. Haben zählt dort nur die Pauschalen als Tagespauschale. Seit #2391 bucht Haben das Arbeitszimmer selbst auf 4288; alte Homeoffice-Buchungen bleiben auf dem Konto und zählen weiter als Tagespauschale, weil ihre Herkunft das entscheidet.
- **Kleinunternehmererlöse für 2025 und 2026 auf 8195 bzw. 4185**, gebucht vor Version 0.9.0. DATEV führt das Konto 2025 nur noch für den Vorjahresvergleich und hat es 2026 gelöscht: Im Kontenrahmen 2026 sind die Nummern reserviert (Kennzeichen R, [SKR03, Seite 26](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf#page=26), [SKR04, Seite 15](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf#page=15)) und erst mit einer eigenen Kontenfunktion bebuchbar.
- **Kleinunternehmererlöse für 2024 und früher auf 8192 bzw. 4184**, gebucht mit Version 0.9.0 bis 0.15.1: Der Kontenrahmen dieser Jahre führt das Konto noch nicht.
- **Sachentnahmen 7 % im SKR04 auf 4630**, wohin Haben sie eine Zeit lang statt auf 4610 buchte; bei DATEV ist 4630 die Verwendung von Gegenständen zu 7 %.

Hintergrund: [Entscheidung zum Kontenrahmen je Jahr](adr/kontenrahmen-ausgaben.md).

### Bestands- und Steuerkonten

| Zweck | SKR03 | SKR04 |
| --- | --- | --- |
| Bank (alle Bankkonten ohne eigenes [Sachkonto](bank.md#sachkonto)) | 1200 | 1800 |
| Weitere Bankkonten, je Bankkonto wählbar | 1201–1288 | 1801–1888 |
| Kasse ([Kassenbuch](kasse.md)) | 1000 | 1600 |
| Forderungen aus Lieferungen und Leistungen | 1400 | 1200 |
| Verbindlichkeiten aus Lieferungen und Leistungen | 1600 | 3300 |
| Erlöse 19 % USt | 8400 | 4400 |
| Erlöse 7 % USt | 8300 | 4300 |
| Erlöse 0 % USt (Photovoltaik, § 12 Abs. 3 UStG) | 8290 | 4290 |
| Erlöse (ohne USt) | 8200 | 4200 |
| Erlöse aus im anderen EU-Land steuerpflichtigen sonstigen Leistungen (Reverse Charge) | 8336 | 4336 |
| Erlöse aus Leistungen, für die der Leistungsempfänger die Steuer nach § 13b UStG schuldet (Bauleistung im Inland) | 8337 | 4337 |
| Erlöse aus im Drittland steuerbaren Leistungen | 8338 | 4338 |
| Steuerfreie innergemeinschaftliche Lieferungen § 4 Nr. 1b UStG | 8125 | 4125 |
| Steuerfreie Umsätze § 4 Nr. 1a UStG (Ausfuhr) | 8120 | 4120 |
| Sonstige steuerfreie Umsätze (z. B. § 4 Nr. 2 bis 7 UStG), mit Vorsteuerabzug | [8150](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf#page=26) | [4150](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf#page=14) |
| Steuerfreie Umsätze § 4 Nr. 8 ff. UStG | 8100 | 4100 |
| Erlöse als Kleinunternehmer § 19 UStG | 8192 | 4184 |
| Erlöse aus Verkäufen Sachanlagevermögen (bei Buchgewinn): 19 %, Ausfuhr, innergemeinschaftliche Lieferung, Kleinunternehmer ([Verkauf einer Anlage](anlagen.md#verkauf)) | 8820, 8827, 8828, 8829 | 4845, 4844, 4848, 4849 |
| Umsatzsteuer 19 % | 1776 | 3806 |
| Umsatzsteuer 7 % | 1771 | 3801 |
| Umsatzsteuer nicht fällig 19 % | 1766 | 3816 |
| Umsatzsteuer nicht fällig 7 % | 1761 | 3811 |
| Vorsteuer 19 % | 1576 | 1406 |
| Vorsteuer 7 % | 1571 | 1401 |
| Abziehbare Vorsteuer: [eigener Steuersatz](belege.md#eigener-steuersatz), ab Buchungsjahr 2024 auch 16 % und 5 % | 1570 | 1400 |
| Vorsteuer 16 % / 5 % (2. Halbjahr 2020), bis Buchungsjahr 2023 | 1575 / 1568 | 1405 / 1403 |
| Umsatzsteuer nach § 13b UStG bzw. Vorsteuer daraus (Leistungsempfänger) | 1787 bzw. 1577 | 3837 bzw. 1407 |
| Umsatzsteuer aus innergemeinschaftlichem Erwerb 19 % / 7 % | 1774 / 1772 | 3804 / 3802 |
| Abziehbare Vorsteuer aus innergemeinschaftlichem Erwerb 19 % / 7 % | 1574 / 1572 | 1404 / 1402 |
| Umsatzsteuer-Vorauszahlungen | 1780 | 3820 |
| Sondervorauszahlung bei [Dauerfristverlängerung](umsatzsteuer.md#dauerfristverlängerung) (Umsatzsteuer-Vorauszahlung 1/11) | 1781 | 3830 |
| Umsatzsteuerverbindlichkeiten Vorjahr bzw. frühere Jahre ([Steuerzahlungen](bank-steuern-darlehen.md#steuerzahlungen)) | 1790 bzw. 1791 | 3841 bzw. 3845 |
| Privatentnahmen | 1800 | 2100 |
| Privatsteuern (Einkommen-, Kirchensteuer, Soli des Inhabers vom Geschäftskonto) | 1810 | 2150 |
| Privateinlagen | 1890 | 2180 |
| Gesellschafter-Verrechnungskonto (nur GmbH, UG): Verbindlichkeiten gegenüber Gesellschaftern | 0730 | 3510 |
| Einbehaltene Kapitalertragsteuer, Soli und Kirchensteuer auf [Ausschüttungen](gmbh-abschluss.md#gewinnausschüttung-gmbh-und-ug) (nur GmbH, UG) | 1746 | 3760 |
| Geldtransit | 1360 | 1460 |
| Verrechnungskonten der Zahlungsdienstleister (PayPal, Stripe, eBay …) | 1361–1369 | 1461–1469 |
| Nebenkosten des Geldverkehrs | 4970 | 6855 |
| Versicherungsentschädigungen und Schadenersatzleistungen ([nicht steuerbare Einnahme](bank.md#auf-eine-kategorie-buchen)) | 2742 | 4970 |
| [Sonstige betriebliche Erträge](bank.md#auf-eine-kategorie-buchen), auch Karten-Cashback | 8603 | 4830 |
| Gewährte Skonti | 8730 | 4730 |
| Erhaltene Skonti | 3730 | 5730 |
| Forderungsverluste | 2400 | 6930 |
| Erträge bzw. Aufwendungen aus der Währungsumrechnung (Kursdifferenzen bei Fremdwährung) | 2660 bzw. 2150 | 4840 bzw. 6880 |
| Saldenvorträge Sachkonten | 9000 | 9000 |

Achtung bei der Nummer 1200: In SKR03 ist das die Bank, in SKR04 die Forderungen; in SKR03 ist 1800 die Privatentnahme, in SKR04 die Bank; 4830 sind in SKR03 die Abschreibungen auf Sachanlagen, in SKR04 sonstige betriebliche Erträge; 4970 sind in SKR03 die Nebenkosten des Geldverkehrs, in SKR04 die Schadenersatzleistungen.

Kleinunternehmererlöse bis zum Buchungsjahr 2024: 8195 bzw. 4185 ([Neue Ausgabe des Kontenrahmens](#neue-ausgabe-des-kontenrahmens)).

In einer GmbH oder UG (siehe [Rechtsform](einrichtung.md#rechtsform-einzelunternehmen-gmbh-oder-ug)) bucht Haben überall, wo im Einzelunternehmen Privateinlage oder Privatentnahme stünde, auf das Gesellschafter-Verrechnungskonto: beim vom Gesellschafter ausgelegten Beleg, bei Bankumsätzen „Gesellschafter (Verrechnungskonto)“ und bei Kassenbuchungen vom und an den Gesellschafter. Privatanteile, Privatnutzung von Firmenwagen und Fahrrädern und Pauschalen gibt es dort nicht.

### Aufwandskonten der Belegkategorien

Jeder Beleg bekommt eine Kategorie. Sie bestimmt das Aufwandskonto und die Zeile in der EÜR.

| Kategorie | SKR03 | SKR04 |
| --- | --- | --- |
| Software und Lizenzen | 4964 | 6837 |
| Hosting und IT-Dienste | 4806 | 6495 |
| Hardware (GWG bis 800 € netto) | 0480 | 0670 |
| Telefon | 4920 | 6805 |
| Internet | 4925 | 6810 |
| Bürobedarf | 4930 | 6815 |
| Fachliteratur | 4940 | 6820 |
| Fortbildung | 4945 | 6821 |
| Reisekosten: Fahrten | 4673 | 6673 |
| Reisekosten: Übernachtung | 4676 | 6680 |
| Porto | 4910 | 6800 |
| Werbung | 4600 | 6600 |
| Bewirtung von Geschäftspartnern (70 % abziehbar) | 4650 | 6640 |
| Geschenke an Geschäftspartner (bis 50 € je Empfänger und Jahr) | 4630 | 6610 |
| Geschenke an Geschäftspartner (über 50 € je Empfänger und Jahr, nicht abziehbar) | 4635 | 6620 |
| Rechts- und Beratungskosten | 4950 | 6825 |
| Buchführung und Steuerberatung | 4955 | 6830 |
| Wareneinkauf (Handelsware) | 3200 | 5200 |
| Bezugsnebenkosten (Fracht und Versand beim Wareneinkauf) | 3800 | 5800 |
| Zölle und Einfuhrabgaben | 3850 | 5840 |
| Fremdleistungen | 3100 | 5900 |
| Verpackungsmaterial | 4710 | 6710 |
| Ausgangsfrachten (Versand an Kunden) | 4730 | 6740 |
| Kontoführung und Gebühren | 4970 | 6855 |
| Kfz: Laden, Tanken, Wartung | 4530 | 6530 |
| Kfz: Versicherung | 4520 | 6520 |
| Kfz: Steuer | 4510 | 7685 |
| Kfz: Reparaturen | 4540 | 6540 |
| Kfz: Leasing | 4570 | 6560 |
| Versicherungen | 4360 | 6400 |
| Beiträge | 4380 | 6420 |
| Sonstiger Aufwand | 4900 | 6300 |
| Miete für Geschäftsräume | 4210 Miete (unbewegliche Wirtschaftsgüter) | 6310 |
| Arbeitszimmer (häuslich) | 4288 Aufwendungen für ein häusliches Arbeitszimmer (abziehbarer Anteil) | 6348 |
| Miete für Geräte und Ausstattung (ohne Kfz) | 4960 Mieten für Einrichtungen (bewegliche Wirtschaftsgüter) | 6835 |
| Leasing für Geräte und Ausstattung (ohne Kfz) | 4965 Mietleasing bewegliche Wirtschaftsgüter für Betriebs- und Geschäftsausstattung | 6840 |
| Sonstiger Betriebsbedarf | 4980 | 6850 |
| Entsorgung | 4969 Aufwendungen für Abraum- und Abfallbeseitigung | 6859 |
| Reparatur und Instandhaltung (Ausstattung, ohne EDV und Kfz) | 4805 Reparaturen und Instandhaltung von anderen Anlagen und Betriebs- und Geschäftsausstattung | 6470 |
| Kfz: sonstige Kosten | 4580 Sonstige Fahrzeugkosten | 6570 |
| Beiträge zur Berufsgenossenschaft (Personalaufwand) | 4138 | 6120 |
| Versorgungskassen (Altersversorgung der Arbeitnehmer, Personalaufwand) | 4160 | 6150 |
| Anlagegut (wird abgeschrieben), kein Aufwand: Anlagekonto der [Anlage](anlagen.md#art-und-abschreibung) | 0490 (je nach Art) | 0690 (je nach Art) |
| Einfuhrumsatzsteuer (Bescheid des Zolls), kein Aufwand: Vorsteuer Kz 62 | 1588 Entstandene Einfuhrumsatzsteuer | 1433 |

Die Konten der Kategorien Miete, Miete und Leasing für Geräte, Betriebsbedarf, Entsorgung, Reparatur, sonstige Kfz-Kosten, Berufsgenossenschaft und Versorgungskassen sind dem DATEV-Kontenrahmen 2026 entnommen (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175).

Berufsgenossenschaft und Versorgungskassen stehen in der GuV und der E-Bilanz bei den sozialen Abgaben bzw. der Altersversorgung (§ 275 Abs. 2 Nr. 6 Buchst. b HGB), Miete bei Miete und Pacht für unbewegliche Wirtschaftsgüter, Reparatur bei den Instandhaltungen, sonstige Kfz-Kosten bei den Fahrzeugkosten.

„Kfz: Leasing“ und „Leasing für Geräte“ stehen in der E-Bilanz beim Leasing für bewegliche Wirtschaftsgüter, nicht beim Fuhrpark; die Taxonomie nimmt das Leasing beim Fuhrpark ausdrücklich aus. „Miete für Geräte“ steht bei Miete und Pacht für bewegliche Wirtschaftsgüter. Miete auf 4210 bzw. 6310 rechnet die Gewerbesteuer einer GmbH zur Hälfte hinzu (§ 8 Nr. 1 Buchst. e GewStG), Miete und Leasing für Geräte zu einem Fünftel (Buchst. d, siehe [Körperschaft- und Gewerbesteuer](gmbh-abschluss.md#körperschaft--und-gewerbesteuer-gmbh-und-ug)).

Hardware wird als geringwertiges Wirtschaftsgut voll im Jahr der Zahlung abgezogen. Anlagevermögen mit Abschreibung bucht Haben über die Kategorie „Anlagegut“ und das [Anlagenverzeichnis](anlagen.md).

### Eigene Konten

Die Konten der Kategorien reichen nicht immer: Wer Software, Fahrzeuge oder Projekte in der Buchführung getrennt sehen will, legt unter **Einstellungen › Eigene Konten** ein eigenes Aufwandskonto an, etwa „4999 Software: Entwicklung“.

| Angabe | Bedeutung |
| --- | --- |
| Elternkategorie | Eine Ausgabekategorie. Das eigene Konto zählt für Umsatzsteuer, EÜR und Bilanz wie sie. Nicht zur Wahl stehen Anlagen, Hardware, Einfuhrumsatzsteuer, Wareneinkauf, Bezugsnebenkosten, Zölle und Einfuhrabgaben, Fremdleistung, Kontoführung, Kfz-Steuer und nicht abziehbare Geschenke. |
| Kontonummer | Genau vier Ziffern in der Aufwandsklasse des Kontenrahmens (SKR03 4000 bis 4999, SKR04 6000 bis 6999), **im selben Bereich wie das Konto der Elternkategorie**: Die Steuerberatung bekommt im DATEV-Export die eigene Nummer und legt sie nach dem Kontenrahmen aus; läge sie in einem anderen Bereich, zählte das Konto dort als andere Art Aufwand. Ein Konto mit der Elternkategorie Software im Bereich Personalaufwand lehnt Haben ab. |
| Name | Bis 80 Zeichen; er lässt sich später ändern. |

Haben lehnt eine Nummer ab, die es selbst belegt (Konten der Kategorien, Bank, Erlöse, Steuer, Lohn, Privat, Anlagen), und eine, auf die im Journal schon gebucht ist.

Eine Nummer, die Haben nur für die Hinzurechnung der Gewerbesteuer und die E-Bilanz kennt, geht unter einer Elternkategorie, wenn sie in Hinzurechnung, E-Bilanz und BWA genauso zählt wie deren Konto: etwa SKR03 4810 bzw. SKR04 6498 „Mietleasing bewegliche Wirtschaftsgüter für technische Anlagen und Maschinen“ unter „Leasing für Geräte“, nicht aber unter „Kfz: Leasing“, das in der BWA bei den Fahrzeugkosten steht. Dasselbe gilt für die [Unterkonten der Hinzurechnung](gmbh-abschluss.md#körperschaft--und-gewerbesteuer-gmbh-und-ug): SKR03 4571 bzw. SKR04 6561 geht unter „Kfz: Leasing“, etwa ein Konto je Fahrzeug, unter „Kfz: Laden, Tanken, Wartung“ lehnt Haben es ab.

Nummer und Elternkategorie lassen sich nach dem Anlegen nicht mehr ändern; bei einem Tippfehler das Konto löschen und neu anlegen. **Archivieren** nimmt das Konto aus der Auswahl; Belege darauf behalten es. **Löschen** geht nur, solange kein Beleg, keine Bankzuordnung und keine Buchung darauf zeigt.

Im [Bankabgleich](bank.md#auf-eine-kategorie-buchen) wählst du ein eigenes Konto im Feld **Eigenes Konto**, wenn du eine Ausgabe ohne Beleg direkt auf eine Kategorie buchst. Am Beleg steht ein eigenes Konto in der Auswahl der Kategorie einer Position direkt unter seiner Kategorie; wählst du die Kategorie selbst, gilt ihr Konto. Gebucht wird dann auf die Nummer des eigenen Kontos, Betrag, Vorsteuer und Gegenbuchung bleiben wie bei der Kategorie. In der Belegliste steht das Konto unter der Kategorie, in `belege.csv` des Jahresarchivs in der Spalte **Eigenes Konto** (bei mehreren Kategorien oder einem Privatanteil je Position, mit „–“ ohne eigenes Konto).

Ein Storno bucht das eigene Konto zurück, **Neu erfassen** übernimmt es. Ein eigenes Konto gilt nur im Kontenrahmen, in dem es angelegt ist; nach einem Wechsel des Kontenrahmens lässt sich ein Beleg ohnehin nicht mehr stornieren, und Haben schlägt das Konto auch nicht mehr vor. Noch nicht möglich sind eigene Konten für Erlöse und bei Dauerbelegen.

### Kostenstellen

Unter **Einstellungen › Eigene Konten › Kostenstellen** wählst du KOST1 oder KOST2 und legst Kennung und Namen an, etwa `KFZ_A` für Fahrzeug A.
Die Kennung ist je DATEV-Feld eindeutig und hat 1 bis 36 Zeichen aus `A–Z`, `0–9`, Unterstrichen oder Leerzeichen
([DATEV-Buchungsstapel, Felder 37 und 38](https://developer.datev.de/de/file-formats/details/datev-format/format-description/booking-batch)).
DATEV-Feld und Kennung bleiben fest. Den Namen kannst du ändern. Archivierte Kostenstellen bleiben in alten Buchungen sichtbar und stehen für neue Zuordnungen nicht zur Auswahl.

Wähle die Kostenstelle am Eingangsbeleg in der Spalte **Kostenstelle** jeder Position (eine neue Position übernimmt die der vorigen) oder an der Anlage. So können zwei Positionen mit demselben
Sachkonto auf verschiedene Fahrzeuge entfallen. Haben verteilt die ausgewiesene Vorsteuer anteilig auf die Zeilen.
Bei einer Rechnung über 119 € mit 19 % Vorsteuer ergeben 60 € und 40 € netto zwei Bruttoteile von 71,40 € und 47,60 €.
Eine Teilzahlung mindert den offenen Posten um den gezahlten Betrag. Eine Gegenbuchung übernimmt die Kennungen ihrer ursprünglichen Buchung.

Bei Eingangsbelegen kannst du je Position KOST1 und KOST2 wählen, sobald Kostenstellen für diese Felder angelegt sind. Beide Felder stehen auch im [Anlagenformular](anlagen.md#so-gehst-du-vor) zur Verfügung. Beim Anlegen aus einem Eingangsbeleg übernimmt die Anlage die Zuordnung der Belegposition. Beide DATEV-Felder stehen im Journal und im DATEV-Buchungsstapel.
Bei [Direktbuchungen im Bankabgleich](bank.md#direkt-buchen) stehen ebenfalls KOST1 und KOST2 zur Wahl.
Bei [Pauschalen](pauschalen.md#buchung-und-storno) steht nur KOST1 zur Wahl.
Wenn entgegengesetzte Beträge für einen DATEV-Satz unterschiedliche Kostenstellen tragen würden, bleibt der Beleg
als Entwurf offen. Korrigiere in diesem Fall die Zuordnung vor dem Buchen.

Beim Buchen von Rechnung, Beleg und [Direktbuchung](bank.md#direkt-buchen) tragen die Umsatz- und Vorsteuerzeilen die KOST1 ihrer Erlös- oder Aufwandszeile, KOST2 nicht. Bei Buchungen erhaltener [Anzahlungen vor Leistung](#anzahlungen-vor-leistung) bei Bilanzierung bleibt die Steuer ohne Kostenstelle. Bei einer Rechnung mit mehreren Kostenstellen teilt Haben die Umsatzsteuer eines Satzes im Verhältnis der Erlöse. Voranmeldung und EÜR ändern sich dadurch nicht. Der [DATEV-Export](exporte.md#datev-export-für-die-steuerberatung) beschreibt, wie der Stapel damit umgeht.

Zahlungen, Skonto, Forderungsausfall und Kursdifferenzen einer Rechnung teilen nur die Steuerzeilen und Bemessungsgrundlagen ohne Betrag nach denselben Erlösen, ebenso die Umsatzsteuer erhaltener Anzahlungen mit festgeschriebener Schlussrechnung. Eine verrechnete Korrektur mindert die Erlöse um ihre eigenen. Erlösschmälerung, Forderungsverlust und Kursdifferenz tragen keine KOST1. So steht „Umsatzsteuer nicht fällig“ je KOST1 nach der vollen Zahlung auf 0. Liegt eine Zahlung vor der Verrechnung, bleibt dagegen je KOST1 ein Rest stehen; die Summe stimmt.

Bei Belegen teilen die Umbuchungen vom [Zwischenkonto](umsatzsteuer.md#vorsteuer-kz-66) (zum Leistungsdatum, bei Erstattung oder Verrechnung einer Gutschrift) und die Steuer nach § 13b im Verhältnis des Zwischenkontos je KOST1; das Skonto ebenso, solange dort Vorsteuer steht, sonst im Verhältnis der gebuchten Vorsteuer je KOST1.

Unter **Auswertungen › Kostenstellen** siehst du Erträge und Aufwendungen je Jahr oder Monat. Wähle **KOST1** oder **KOST2** und öffne über die Kostenstelle die zugehörigen Buchungen. Nicht zugeordnete Beträge stehen unter **Ohne Kostenstelle**.

Mit **EÜR-Datum** siehst du Einnahmen und Ausgaben nach dem in der EÜR wirksamen Datum. Teilzahlungen übernehmen die anteiligen Kostenstellen der gebuchten Rechnung oder des Belegs; Umsatz- und Vorsteuer aus Rechnungen, Belegen und Direktbuchungen erscheinen unter KOST1 bei ihrer Kostenstelle statt unter **Ohne Kostenstelle**, unter KOST2 weiter dort. Jahreswerte ohne Zahlungsdatum erscheinen nur im Gesamtjahr. Die Summe aller Kostenstellen einschließlich **Ohne Kostenstelle** entspricht im Gesamtjahr der EÜR. Für Bilanzjahre steht die Auswertung nach Buchungsdatum zur Verfügung.

Das **Ergebnis** ist die Differenz zwischen Ertrag und Aufwand beziehungsweise zwischen Einnahmen und Ausgaben. Zahlungen der Umsatzsteuer an das Finanzamt, auch für Leistungen nach § 13b UStG, stehen in der EÜR unter **Ohne Kostenstelle**. Eine Kostenstelle an der Gebühr ordnet nur den zugehörigen Aufwand zu.

### Sphären

Für eine steuerbegünstigte GmbH oder UG kannst du unter **Einstellungen › Eigene Konten › Kostenstellen** die **Sphären** einschalten. Wähle die Sphäre beim Anlegen einer KOST1-Kostenstelle aus. Die Kennung allein ordnet ihr keine Sphäre zu. Der DATEV-Export übergibt die Kennung unverändert.

| Zuordnung | Standardkennung für KOST1 |
| --- | --- |
| Ideeller Bereich | `1` |
| Vermögensverwaltung | `2` |
| Zweckbetrieb | `3`, weitere Zweckbetriebe `31` bis `39` |
| Wirtschaftlicher Geschäftsbetrieb | `4`, weitere Geschäftsbetriebe `41` bis `49` |
| Sammelposten für Ungeklärtes und gemeinsame Kosten | `9` |

Wähle **Sammelposten** beim Anlegen ausdrücklich aus. Eine vorhandene `9` ohne Zuordnung bleibt unter **KOST1 ohne Sphäre**.

Die Zuordnung bleibt fest. Auch nach dem Archivieren kannst du eine Kennung im selben Feld nicht erneut vergeben. Ist eine Standardkennung belegt, vereinbare mit der Kanzlei eine freie Kennung, etwa `KULTUR`. Eine Standardkennung kannst du ohne Zuordnung oder mit der Zuordnung aus der Tabelle anlegen.

Bei eingeschalteten Sphären braucht jede Aufwands- und Ertragsposition eine KOST1 mit Sphäre, auch der Sammelposten zählt. Geprüft wird beim Festschreiben von eigenen Rechnungen, beim Buchen von Eingangsbelegen und bei [Direktbuchungen im Bankabgleich](bank.md#direkt-buchen) samt Gebühren. Die Auswahllisten nennen die Sphäre unter dem Namen der Kostenstelle. Bestandskonten brauchen keine Sphäre, auch **Hardware** und Anlagegüter nicht. KOST2 bleibt frei für Projekte.

- **Schlussrechnung:** Die KOST1 steht an den Leistungen, Anzahlungen und ihre Abzüge brauchen keine.
- **Korrektur:** Fehlt auf der ursprünglichen Rechnung bei einer Erlösposition die Sphäre, darf auch die Korrektur ohne bleiben. Sonst stünde nur die Minderung in einer Sphäre. Positionen mit Nettobetrag null und Anzahlungsabzüge zählen dabei nicht mit.
- **Storno und Rechnungsaustausch:** Beide behalten die Zuordnung der ursprünglichen Rechnung.
- **Steuerfreie Rechnung mit einer Minusposition:** Plus und Minus passen nur mit derselben KOST1 in einen DATEV-Satz. Stelle für verschiedene Sphären getrennte Rechnungen.

Ohne Prüfung stehen im Bericht unter **Ohne Zuordnung**:

- Darlehenszinsen und -gebühren, Steuern und Kursdifferenzen, für die du im Bankabgleich keine Kostenstelle wählen kannst;
- Skonto, Forderungsausfall und andere Ausbuchungen;
- Abschreibung und Abgang einer Anlage ohne KOST1;
- Löhne, Bareinnahmen ohne Rechnung, manuelle Buchungen und übernommene Fremdrechnungen.

Abschreibungen folgen der KOST1 der [Anlage](anlagen.md#so-gehst-du-vor). Wähle sie vor der ersten Abschreibung, danach ist sie fest.

Bereits gebuchte Vorgänge bleiben unverändert. Du kannst sie auch ohne Sphäre stornieren.

Schaltest du Sphären aus, verschwinden die Zuordnungen in den Einstellungen und der Bericht. Gespeicherte Zuordnungen bleiben erhalten. Ein alter Link zum Bericht öffnet dann die Übersicht der Auswertungen.

Unter **Auswertungen › Sphären** stehen Ertrag, Aufwand und Ergebnis je Sphäre nach Buchungsdatum, getrennt davon der Sammelposten, Kennungen ohne Sphäre und Buchungen ohne KOST1. Zusammen ergeben sie das Ergebnis der GuV im selben Zeitraum. Von jeder Zeile gelangst du zu den Buchungen. Der Kontenrahmen SKR42 ist noch nicht verfügbar.

Wählst du **Gesamtes Jahr**, zeigt der Bericht einen Hinweis, wenn der Saldo des Sammelpostens von null abweicht. Über **Buchungen des Sammelpostens ansehen** prüfst du, welche Kosten du zum Jahresende noch auf die Sphären verteilen musst. Haben bucht nichts automatisch um und sperrt den Abschluss nicht.

### Mehrere Betriebe

Ein Einzelunternehmen oder ein e.K. mit mehreren Betrieben, etwa einer Photovoltaikanlage und einer Lehrtätigkeit, kann unter **Einstellungen › Eigene Konten › Betriebe** **Mehrere Betriebe erfassen** einschalten. GbR, GmbH und UG gibt es dafür nicht: Mehrere gewerbliche Betriebe kann nach [BFH X R 8/23, Rz. 19](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202610137) nur eine natürliche Person unterhalten.

Beim ersten Einschalten legt Haben den ersten Betrieb aus den Firmendaten an (Name aus „Art des Betriebs“ in den Firmendaten, ist das Feld leer, „Hauptbetrieb“; dazu die Einkunftsart). Er ist der Betrieb für Buchungen ohne KOST1. Weitere Betriebe legst du mit Name und Einkunftsart an, den Namen und die Einkunftsart kannst du später ändern.

Ob zwei gewerbliche Tätigkeiten zwei Betriebe sind, hängt davon ab, wie gleichartig sie sind und wie eng sie wirtschaftlich, organisatorisch und finanziell zusammenhängen; für einen finanziellen Zusammenhang sprechen etwa gemeinsame Kassen, Aufzeichnungen oder Bankkonten ([BFH X R 8/23, Rz. 18 bis 23](https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE202610137)). Haben entscheidet das nicht; frag dazu die Steuerberatung.

Beim Anlegen einer KOST1-Kostenstelle wählst du den Betrieb; vorgewählt ist keiner. Mehrere Kennungen können zum selben Betrieb gehören, etwa `PV_DACH1` und `PV_DACH2`. Der Betrieb bleibt ab dem Anlegen fest, auch nach dem Archivieren; für einen anderen Betrieb legst du eine neue Kennung an. KOST2 hat keinen Betrieb. Eine KOST1 aus der Zeit vor dem Einschalten bleibt ohne Betrieb und bleibt bebuchbar; sie steht im Bericht unter „KOST1 ohne Betrieb“. Soll sie zu einem Betrieb gehören, archivierst du sie und legst eine neue Kennung mit dem Betrieb an; Buchungen auf die alte Kennung bleiben unter „KOST1 ohne Betrieb“.

Am Betrieb wählst du den **Vorsteuerabzug**: wie in den Firmendaten, mit oder ohne Abzug. **Ohne** gilt etwa bei einem Betrieb, der nur steuerfreie Umsätze ausführt, die den Vorsteuerabzug ausschließen ([§ 15 Abs. 2 und 3 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)), etwa Heilbehandlungen (§ 4 Nr. 14 UStG) oder Schul- und Bildungsleistungen (§ 4 Nr. 21 UStG). Steuerfreie Ausfuhren und innergemeinschaftliche Lieferungen (§ 4 Nr. 1 UStG) schließen ihn nicht aus.

Belege ohne KOST1 und Positionen mit einer KOST1 ohne Betrieb gehören zum Betrieb für Buchungen ohne KOST1. Eine Position ohne KOST1 bekommt ganz den Vorsteuerabzug dieses Betriebs; gemeinsam genutzte Kosten teilst du auf Positionen mit den KOST1 beider Betriebe auf. Die Einstellung wirkt beim Buchen und in der Vorsteuervorschau des Belegs; die Liquiditätsvorschau der Dauerbelege rechnet weiter mit den Firmendaten. Ein Beleg mit Positionen in mehreren Betrieben teilt seine Vorsteuer je Position, siehe [Anteiliger Vorsteuerabzug](belege.md#anteiliger-vorsteuerabzug).

Für den [Investitionsabzugsbetrag](anlagen.md#investitionsabzugsbetrag-nach--7g-estg) gilt § 7g EStG je Betrieb.

Schaltest du die Betriebe aus, verschwinden die Betriebe in den Einstellungen und der Bericht. Betriebe und Zuordnungen bleiben gespeichert; ein alter Link zum Bericht öffnet die Übersicht der Auswertungen.

Unter **Auswertungen › Betriebe** stehen Ertrag, Aufwand und Ergebnis je Betrieb nach Buchungsdatum für ein Jahr oder einen Monat; das ist nicht der Gewinn der EÜR nach Zufluss. Getrennt davon stehen KOST1-Kennungen ohne Betrieb, wenn auf sie gebucht ist, und Buchungen ohne KOST1; diese gehören zum ersten Betrieb. Zusammen ergeben alle Zeilen das Gesamtergebnis. Von jeder Zeile gelangst du zu den Buchungen.

Der Schalter **Umsatzsteuer** neben **Ergebnis** zeigt für einen Monat oder ein Quartal wie in der [Voranmeldung](umsatzsteuer.md) Umsatzsteuer, Vorsteuer und Zahllast je Betrieb. Ein Klick auf **n Kennzahlen** öffnet Bemessung und Steuer je Kennzahl, der Name des Betriebs führt zu seinen Buchungen im Ergebnis (bei einem Quartal für das ganze Jahr). Die Steuer folgt der KOST1 der Erlös- und Aufwandszeilen, bei Ist-Versteuerung der Zahlung.

Kz 43 und 48, die bei Ist und Soll im Zeitraum der Leistung zählen, folgen der KOST1 der Rechnung, geteilt nach deren Erlösen je KOST1. Eine spätere Verrechnung ändert den Monat der Leistung nicht; eine Korrektur zählt mit ihren eigenen Zeilen in ihrem Zeitraum. Was bei einer bezahlten Rechnung bis zur Rückzahlung gehalten wird, folgt der KOST1 der Korrektur oder des Stornos, die mindern. Die Rückzahlung mindert zuerst den Betrag der Korrektur, die erstattet wird.

Alle Gruppen ergeben zusammen die Kennzahlen der Voranmeldung, wie gebucht; darunter stehen die Rundung auf volle Euro, im letzten Zeitraum des Jahres die Sondervorauszahlung (Kz 39) und Kz 83.

Unter „Ohne KOST1“ steht, was keine KOST1 trägt: Steuerzeilen älterer Buchungen, Bareinnahmen ohne Rechnung, freie Buchungen samt Sachentnahme und Fremdrechnungen ohne Positionen. Die Bemessungsgrundlage von Skonto und Forderungsausfall, die selbst keine KOST1 trägt, steht bei den Betrieben ihrer Steuerzeilen, im Verhältnis der Steuerbeträge mit Vorzeichen; Gesamt und Kz 50 bleiben gleich. Ohne Steuerzeile (0 %, steuerfrei) teilt sie nach den Erlösen der Rechnung zu 0 % je KOST1. Dazu kommt, was die Voranmeldung nicht aus Buchungen nimmt: die private Nutzung von Fahrzeugen, entnommene Anlagen, Umsätze als Kleinunternehmer und Kz 43 und 48 nach dem Leistungstag von Rechnungen ohne KOST1.

Für ein **Jahr** zeigt die Ansicht, wie sich die Zahlungen ans Finanzamt auf die Betriebe verteilen, mit den Zeilen der Anlage EÜR für gezahlte und erstattete Umsatzsteuer. Ein negativer Anteil ist eine Erstattung, auch wenn insgesamt gezahlt wird.

- **Voranmeldung:** Jeder Betrieb trägt seine gebuchte Zahllast im Zeitraum, abzüglich dessen, was ihm für den Zeitraum schon zugeordnet ist. Weicht die Zahlung ab, etwa bei einer Teilzahlung, teilt Haben anteilig.
- **Sondervorauszahlung:** Haben teilt sie nach den Anteilen des Vorjahres und rechnet sie im letzten Zeitraum mit denselben an.
- **Abschluss:** Jeder Betrieb trägt seine Zahllast des Jahres abzüglich des schon Zugeordneten.
- **Betrieb für Buchungen ohne KOST1:** Er trägt, was die anderen Betriebe an einer Zahlung nicht tragen: die Rundung, die Abweichung der Kz 83 von der gebuchten Zahllast, Zahlungen ohne Bezug, die keine Voranmeldung genau treffen, und ohne Grundlage im Vorjahr die Sondervorauszahlung. Dazu kommen Buchungen ohne Zuordnung wie übernommene; sie stehen im Dialog seiner Zahlungen als eigene Zeile.

Haben teilt beim Lesen nach dem heutigen Journal; buchst du später im Zeitraum, teilt es auch frühere Zahlungen neu. Das gilt nicht mehr, sobald die Anlage EÜR des Jahres übermittelt oder vermerkt ist: Die Aufteilung der Zahlungen, die darin zählen, bleibt dann, wie sie bei der Abgabe war, für alle Betriebe. Eine spätere Buchung gleicht die nächste Zahlung für denselben Zeitraum aus, die noch nicht fest ist, sonst den Abschluss.

Hast du die Anlage EÜR ohne eingeschaltete Betriebe oder mit einer Version von Haben abgegeben, die die Aufteilung noch nicht festhielt, teilt Haben dieses Jahr weiter nach dem heutigen Journal; Werte, die du daraus schon übernommen hast, können sich dann ändern.

Die Anleitung zur Anlage EÜR verlangt bei mehreren Betrieben eine Aufteilung „entsprechend der auf den einzelnen Betrieb entfallenden Zahlungen“, sagt aber nicht, wie diese zu bestimmen sind ([Anleitung 2026, Zeile 59](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2026)). Die Aufteilung ist daher eine Vorgabe von Haben; stimme sie mit der Steuerberatung ab. Buchungen, Voranmeldung und Export ändern sich dadurch nicht.

Voranmeldung und Umsatzsteuererklärung gibst du für alle Betriebe zusammen ab ([§ 2 Abs. 1 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__2.html)); nur den Vorsteuerabzug wählst du je Betrieb. Für jeden Betrieb ist dagegen eine eigene Anlage EÜR zu übermitteln ([Anleitung zur EÜR](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025), „Allgemeines“). Haben rechnet die EÜR je Betrieb. Das [KI-Werkzeug](ki-assistenten.md) `euer` und die [EÜR als CSV](auswertungen.md#eür-als-csv) liefern ihre Zeilen wie die [Auswertung](auswertungen.md#grenzen), ohne Entnahmen und Einlagen, Investitionsabzugsbetrag, Ausschluss der Tagespauschale und Anlagenverzeichnis. Die Anlage EÜR je Betrieb mit diesen Angaben, die Seite der Jahreserklärung und die Übermittlung folgen noch.

Eine Zeile der EÜR gehört zum Betrieb ihrer KOST1. Die Summe aller Betriebe ist je Zeile die gemeinsame EÜR, bei gezahlter und erstatteter Umsatzsteuer ihr Saldo. Buchungen einer Anlage, auch Privatnutzung und Entnahme, gehören zum Betrieb der Anlage. Gewerbesteuer gehört zum einzigen Betrieb mit Einkunftsart Gewerbe, sonst zum ersten Betrieb. Zinsen und Zuschläge zur Umsatzsteuer teilt Haben nach den Anteilen der Betriebe an der gezahlten Umsatzsteuer.

Entnahmen und Einlagen folgen der KOST1 ihrer Zeile, sonst dem einen Betrieb der übrigen Zeilen der Buchung, sonst dem ersten Betrieb. Was keine KOST1 trägt, etwa Lohn, Bareinnahmen und gemietete Fahrzeuge, steht beim ersten Betrieb; seine Wirkung auf den Gewinn nennt das KI-Werkzeug `euer` als `ohneZuordnung`. Beim ersten Betrieb stehen auch die nicht steuerbaren Umsätze und Abzüge nach § 19 Abs. 2 UStG (Zeile 13, nachrichtlich).

Die Zuordnung von Gewerbesteuer, Zinsen und Zuschlägen und alles, was beim ersten Betrieb steht, sind Vorgaben von Haben; stimme sie mit der Steuerberatung ab. Die Aufgabe eines Betriebs und der Wechsel des Betriebs für Buchungen ohne KOST1 sind noch nicht möglich.

## Buchungssätze

<a id="rechnung-festschreiben"></a><a id="stornorechnung-und-rechnungskorrektur"></a><a id="zahlungseingang-auf-eine-rechnung"></a><a id="beleg-buchen"></a><a id="zahlung-eines-belegs"></a><a id="bankumsätze-ohne-rechnung-oder-beleg"></a><a id="zuordnung-aufheben"></a><a id="eröffnungsbuchungen-für-offene-posten-aus-lexoffice"></a><a id="anlagen-und-afa"></a><a id="pauschalen-ohne-beleg"></a><a id="lohnabrechnung"></a>Was Haben bei jedem Vorgang bucht, von der Rechnung bis zur Lohnabrechnung, steht unter [Buchungssätze](buchhaltung-buchungssaetze.md).

## Steuerschlüssel und Kennzahlen

Erlös-, Aufwands- und Steuerzeilen tragen einen Steuerschlüssel. Forderungen, Verbindlichkeiten, Bank, Privat- und Saldenvortragskonten bleiben ohne; ebenso die Zeilen der Eröffnungsbuchungen.

| Schlüssel | Satz | Kennzahl der Voranmeldung | Bedeutung |
| --- | --- | --- | --- |
| `USt19` | 19 % | 81 | Umsatzsteuer 19 % |
| `USt7` | 7 % | 86 | Umsatzsteuer 7 % |
| `USt0` | 0 % | 87 | Photovoltaik nach § 12 Abs. 3 UStG, regulär besteuerte Rechnung zu 0 % |
| `frei` | 0 % | – | Ohne Umsatzsteuer und ohne Kennzahl: freie Buchung, übernommene und ältere Rechnungen |
| `RC` | 0 % | 21 | Reverse Charge, Leistung im EU-Ausland |
| `RC13bBau` | 0 % | 60 | Bauleistung im Inland als Leistender, Kunde schuldet die Steuer (§ 13b Abs. 2 Nr. 4 UStG) |
| `Drittland` | 0 % | 45 | Nicht steuerbar, Leistungsort im Drittland |
| `Steuerfrei` | 0 % | 48 (auch bei Ist nach dem Leistungstag, ohne Anzahlungen, siehe [Umsätze ohne Steuer](umsatzsteuer.md#umsätze-ohne-steuer-kz-21-41-43-45-und-48)) | Steuerfrei ohne Vorsteuerabzug |
| `KU` | 0 % | – (Kz 48 siehe [Umsätze ohne Steuer](umsatzsteuer.md#umsätze-ohne-steuer-kz-21-41-43-45-und-48)) | Kleinunternehmer § 19 UStG |
| `VSt19` | 19 % | 66 | Vorsteuer 19 % |
| `VSt7` | 7 % | 66 | Vorsteuer 7 % |
| `VSt16` / `VSt5` | 16 % / 5 % | 66 | Vorsteuer 16 % und 5 % im 2. Halbjahr 2020 (§ 28 UStG) |
| `VStAndere` | 0,01 bis 25 % | 66 | Vorsteuer zu einem [eigenen Steuersatz](belege.md#eigener-steuersatz), etwa dem Durchschnittssatz nach § 24 UStG |
| `keineVSt` | 0 % | – | Ohne Vorsteuer, auch für Belege ohne Vorsteuerabzug |
| `IGL` | 0 % | 41 | Steuerfreie innergemeinschaftliche Lieferung |
| `Ausfuhr` | 0 % | 43 (wie Kz 48) | Steuerfreie Ausfuhrlieferung |
| `SteuerfreiVSt` | 0 % | 43 (wie Kz 48) | Steuerfrei mit Vorsteuerabzug nach § 4 Nr. 2 bis 7 UStG |
| `RC13bEU` | 19 % / 7 % | 46 / 47 | Steuerschuld als Leistungsempfänger, Leistung eines Unternehmers aus dem EU-Ausland (§ 13b Abs. 1 UStG) |
| `RC13bDrittland` | 19 % / 7 % | 84 / 85 | Steuerschuld als Leistungsempfänger, Leistung eines Unternehmers aus dem Drittland (§ 13b Abs. 2 Nr. 1 UStG) |
| `RC13bInland` | 19 % / 7 % | 84 / 85 | Steuerschuld als Leistungsempfänger, Bauleistung eines Unternehmers im Inland (§ 13b Abs. 2 Nr. 4 UStG) |
| `VSt13b` | 19 % / 7 % | 67 | Vorsteuer aus § 13b |
| `IGE19` / `IGE7` | 19 % / 7 % | 89 / 93 | Innergemeinschaftlicher Erwerb |
| `VStIGE` | 19 % / 7 % | 61 | Vorsteuer aus innergemeinschaftlichem Erwerb |
| `EUSt` | – | 62 | Entstandene Einfuhrumsatzsteuer (Bescheid des Zolls) |

Diese Zuordnung ergibt die Kennzahlen der Voranmeldung. Was die einzelnen Vorgänge beitragen und wie Kz 83 entsteht, steht unter [Wie die Kennzahlen entstehen](umsatzsteuer.md#wie-die-kennzahlen-entstehen) und [Rundung und Kz 83](umsatzsteuer.md#rundung-und-kz-83).

Umsätze zu 0 % mit dem Schlüssel `frei` meldet Haben nicht; die Vorprüfung weist darauf hin ([Kz 87](umsatzsteuer.md#umsatzsteuer-kz-81-und-86)).

## Die Seite „Buchungen“

Unter **Buchungen** steht das Journal je Monat, neueste zuerst. Jede Buchung ist eine Zeile:

- Datum und Herkunft („Rechnung“, „Beleg“, „Verrechnung“, „Bank“, „Anlage“, „Fahrzeug“ (ein [gemietetes oder geleastes](anlagen.md#gemietete-und-geleaste-fahrzeuge)), „Pauschale“, „Arbeitszimmer“ (die [Jahrespauschale](pauschalen.md#arbeitszimmer-jahrespauschale)), „Kasse“, „Ausbuchung“, „Vorsteuerfreigabe“ (Vorsteuer eines Belegs mit Leistungsdatum nach dem Belegdatum, [Vorsteuer (Kz 66)](umsatzsteuer.md#vorsteuer-kz-66), und Steuer nach § 13b mit Leistung nach dem Belegmonat, [§ 13b als Leistungsempfänger](umsatzsteuer.md#-13b-als-leistungsempfänger)), „Zahlung zum Beleg“ ([bar oder privat bezahlt, früher gebucht](buchhaltung-buchungssaetze.md#zahlung-zum-beleg)), „Lohn“, „Manuell“, „Import“ (aus dem [Datenimport](belegimport.md)), in GmbH und UG „Eröffnung“ und „Ausschüttung“, oder „Gegenbuchung“).
- Buchungstext.
- Soll- und Habenkonto, jeweils das größte. Weitere Konten stehen als „+n“ daneben.
- Betrag und Steuerschlüssel.

Aufgeklappt zeigt jede Buchung alle Zeilen mit Soll, Haben und Steuerschlüssel. Filtern lässt sich nach Text, Herkunft und dem Anfang der Kontonummer.

Ein Klick auf die Herkunft öffnet den Vorgang, bei „Bank“ den Umsatz im [Bankabgleich](bank.md), bei „Pauschale“ und „Arbeitszimmer“ die Pauschalen des Jahres, bei „Import“ den Beleg im Archiv, wenn die Buchung auf einen [verweist](belegimport.md#paketformat). Bei der Steuerberatung stehen „Bank“, „Anlage“, „Fahrzeug“ und „Import“ nur als Text, weil sie diese Seiten nicht öffnen kann.

Der Weg zurück geht auch; ein Klick auf „Buchung vom …“ öffnet die Buchung im Journal:

- Eine festgeschriebene Rechnung nennt unter **Angaben** bei **Im Journal** ihre Buchungen.
- Ein gebuchter Beleg nennt hinter „Im Journal:“ seine Buchung und die der [Vorsteuerfreigabe](umsatzsteuer.md#vorsteuer-kz-66) bzw. der [Zahlung zum Beleg](buchhaltung-buchungssaetze.md#zahlung-zum-beleg).
- Eine Zuordnung im Bankabgleich nennt ihre Buchung unter **Zugeordnet**.
- Ein übernommener Beleg im Archiv nennt bei **Im Journal** die Buchungen, die mit `beleg` auf ihn [verweisen](belegimport.md#paketformat).

Gegenbuchungen, etwa nach der Aufhebung einer Zuordnung oder dem Storno eines Belegs, stehen daneben als „Gegenbuchung vom …“. Eine Bankzahlung führt von der Rechnung und vom gebuchten Beleg unter **Zahlungen** auf ihren Umsatz, dort steht ihre Buchung.

Gebucht wird über Rechnungen, Belege, Bank, Kasse, Anlagen, Pauschalen, Ausbuchungen und Lohnabrechnungen; mit [manuellen Buchungen](#manuelle-und-freie-buchungen); in einer GmbH oder UG zusätzlich mit der [Eröffnung](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug) und [Ausschüttungen](gmbh-abschluss.md#gewinnausschüttung-gmbh-und-ug). Ein Klick auf eine Kontonummer öffnet das Kontenblatt des Monats.

## Manuelle und freie Buchungen

Auf der Seite **Buchungen** steht der Knopf **Buchung erfassen**. Damit buchst du Soll an Haben auf frei gewählten Konten. Voranmeldung und EÜR rechnen aus dem Journal und zählen die Buchung deshalb mit. Beispiele in GmbH und UG:

| Vorgang | SKR03 | SKR04 |
| --- | --- | --- |
| Stammkapital, vom Gesellschafter noch nicht über die Bank eingezahlt | 0730 an 0800 Gezeichnetes Kapital | 3510 an 2900 |
| Auslagen des Gesellschafters in ein längerfristiges Darlehen umwandeln | 0730 an 0740 Verbindlichkeiten gegenüber Gesellschaftern, Restlaufzeit 1 bis 5 Jahre | 3510 an 3514 |
| Falsche Kontierung umbuchen | neues an altes Aufwandskonto | ebenso |

Im Einzelunternehmen und in der GbR braucht der Bank-Anfangsbestand keine Buchung für die EÜR ([§ 4 Abs. 3 EStG](https://www.gesetze-im-internet.de/estg/__4.html), [§ 11 EStG](https://www.gesetze-im-internet.de/estg/__11.html)). Wenn der letzte Import oder Abruf einen Endsaldo liefert, zeigt Haben ihn unter [Bank](bank.md) auf der Kachel des Kontos; ohne Salden trägst du den [Anfangsbestand](bank-von-hand.md#anfangsbestand) am Konto ein, nicht als Umsatz.

Eine Zeile hat ein Konto mit vier Ziffern und einen Betrag im Soll oder im Haben, bis zu 20 Zeilen je Buchung; Soll und Haben müssen gleich sein. Ins Kontofeld tippst du die Nummer oder einen Teil der Bezeichnung, etwa „kapital“.

In EÜR-Jahren des Einzelunternehmens und in der GbR steht neben einem Erfolgskonto nur ein Privatkonto, etwa eine Ausgabe ohne Beleg, privat bezahlt (Aufwand an Privateinlagen). Jedes Erfolgskonto braucht eine Zeile der Anlage EÜR; Zahlungen gehen über Bank oder Kasse. In der GbR fragt das Formular bei einer Zeile auf einem Privatkonto nach dem **Gesellschafter**; die Buchung zählt dann bei seinen [Einlagen und Entnahmen](gbr-kapitalkonten.md), ein Storno ebenso.

**Mit Steuerschlüssel (freie Buchung).** Eine Zeile kann einen Steuerschlüssel tragen, wie bei DATEV ([Entwurfsentscheidungen](architektur.md#entwurfsentscheidungen)):

| Steuerschlüssel | Erlöskonto SKR03 | SKR04 | Voranmeldung |
| --- | --- | --- | --- |
| USt 19 % | 8400 | 4400 | Kz 81 |
| USt 7 % | 8300 | 4300 | Kz 86 |
| 0 % | 8200 | 4200 | keine Kennzahl |

- Der Betrag der Zeile ist **brutto**. Haben teilt ihn in Netto auf das Erlöskonto und Umsatzsteuer auf das Umsatzsteuerkonto des Satzes, kaufmännisch gerundet; das Formular zeigt vor dem Buchen, was gebucht wird. Beide Zeilen tragen den Schlüssel.
- **Gegenkonto** ist ein Erfolgskonto oder, für eine Leistung für private Zwecke (§ 3 Abs. 9a UStG), im Einzelunternehmen und in der GbR ein Privatkonto, in GmbH und UG das Gesellschafter-Verrechnungskonto (SKR03 0730, SKR04 3510). Forderungen gehören zu einer Rechnung: Ein Verkauf auf Ziel ohne Rechnung, dessen Steuer bei Ist erst mit der Zahlung entstünde, geht so nicht.
- **Keine Vorsteuer:** Eine freie Buchung ist ein Eigenbeleg, der Vorsteuerabzug braucht eine Rechnung (§ 15 Abs. 1 Nr. 1 Satz 2 UStG). Dafür gibt es [Belege](belege.md), auch privat bezahlt.
- **Als Kleinunternehmer** gibt es keinen Steuerschlüssel (§ 19 Abs. 1 UStG).
- **Datum:** nicht in einem gemeldeten Zeitraum, also nicht nach einer gesendeten Voranmeldung des Monats oder Quartals, einer gesendeten Jahreserklärung oder einem abgeschlossenen Jahr; das gilt auch für jede manuelle Buchung im Einzelunternehmen.
- Voranmeldung und EÜR zählen die Buchung aus dem Journal; die [Verprobung](#abgleich-im-journal) prüft ihre Steuer wie jede andere.
- **Sachentnahme:** Entnehmt ihr Waren oder Gegenstände des Betriebs für private Zwecke (unentgeltliche Wertabgabe, § 3 Abs. 1b UStG), bucht ihr Privat an das Konto der Sachentnahme mit Steuerschlüssel: SKR03 8910 (19 %) bzw. 8915 (7 %), SKR04 4620 bzw. 4610 (zum früheren Konto 4630 im SKR04 siehe [Neue Ausgabe des Kontenrahmens](#neue-ausgabe-des-kontenrahmens)). Als Betrag den Wert der Entnahme brutto: den Einkaufspreis zum Zeitpunkt der Entnahme bzw. die Selbstkosten zuzüglich Umsatzsteuer (§ 10 Abs. 4 Nr. 1 UStG). In der Voranmeldung zählt das Netto in Kz 81 bzw. 86, in der Anlage EÜR in der Zeile „Sonstige Sach-, Nutzungs- und Leistungsentnahmen“ (§ 6 Abs. 1 Nr. 4 Satz 1 EStG), die Umsatzsteuer darauf bei der vereinnahmten Umsatzsteuer. Ohne Steuerschlüssel lassen sich diese Konten nicht bebuchen; als Kleinunternehmer gibt es die Buchung deshalb nicht.

Nicht bebuchbar sind die Konten, die ein Nebenbuch führt, weil eine Buchung daran vorbei Nebenbuch und Journal auseinanderbrächte:

| Konten | Nebenbuch |
| --- | --- |
| Bank, Zahlungsdienstleister, Geldtransit | Bankabgleich |
| Kasse | Kassenbuch |
| Forderungen, Verbindlichkeiten aus Lieferungen und Leistungen | Rechnungen und Belege (offene Posten) |
| Umsatzsteuer, Vorsteuer (auch § 13b und innergemeinschaftlicher Erwerb), entstandene Einfuhrumsatzsteuer (SKR03 1588, SKR04 1433), Umsatzsteuer-Vorauszahlungen und Sondervorauszahlung | Voranmeldung |
| Erlöskonten der Rechnungen | Rechnungen |
| Anlagen, AfA, Restbuchwert | Anlagenverzeichnis |
| Lohnaufwand und Lohnverbindlichkeiten (SKR03 4120, 4124, 4130, 4144, 4194, 4195, 1740–1742; SKR04 6020, 6024, 6035, 6036, 6110, 6171, 3720–3740) | Lohnabrechnung; die Verbindlichkeiten sind in der Eröffnung erlaubt |
| Klasse 9 (Saldenvorträge, statistische Konten) | – |
| Privatkonten (SKR03 1800–1899, SKR04 2100–2199) | gibt es in GmbH und UG nicht |

Das Datum darf nicht in der Zukunft liegen. Die Buchung ist sofort festgeschrieben und versiegelt wie jede andere (Herkunft „Manuell“); sie steht im Journal, in der Saldenliste, im Jahresexport und im DATEV-Export. Korrigiert wird mit **Stornieren** in den aufgeklappten Buchungszeilen: Die Gegenbuchung steht am selben Tag, damit sich beide im selben Zeitraum aufheben. Steuerschlüssel und Bemessungsgrundlagen dreht sie mit. Ist der Zeitraum einer freien Buchung schon gemeldet oder der Kontenrahmen inzwischen ein anderer, steht der Storno am Tag des Stornos, mit den Konten derselben Rolle im neuen Kontenrahmen.

## GmbH und UG

<a id="saldenvortrag-und-eröffnung-gmbh-und-ug"></a><a id="jahresabschluss-gmbh-und-ug"></a><a id="vermerke-unter-der-bilanz"></a><a id="hinterlegung-beim-unternehmensregister-gmbh-und-ug"></a><a id="xml-oder-xbrl-statt-pdf"></a><a id="körperschaft--und-gewerbesteuer-gmbh-und-ug"></a><a id="gewinnausschüttung-gmbh-und-ug"></a><a id="e-bilanz-gmbh-und-ug"></a>Eröffnung, Jahresabschluss, Hinterlegung, Körperschaft- und Gewerbesteuer, Gewinnausschüttung und E-Bilanz stehen unter [Abschluss für GmbH und UG](gmbh-abschluss.md).

## Die Seite „Konten“

Unter **Konten** stehen oben Kacheln:

- Bankstand laut Buchungen.
- Forderungen und Verbindlichkeiten.
- Fällige Umsatzsteuer nach Vorsteuer und Vorauszahlungen, auch nach der [Umbuchung im Abschluss](umsatzsteuer.md#umbuchung-der-steuerkonten-im-abschluss) auf 1789 bzw. 3840.
- Erlöse minus Aufwand im Zeitraum.

Womit Bank, Forderungen, Verbindlichkeiten und Umsatzsteuer beginnen, hängt von der Gewinnermittlung ab:

- **EÜR-Jahre des Einzelunternehmens:** ab Jahresbeginn ohne Vortrag aus dem Vorjahr.

    - **Forderungen und Verbindlichkeiten** heißen nach ihrem Konto, etwa „Forderungen (1400)“ im SKR03 oder „Verbindlichkeiten (3300)“ im SKR04. Ist das laufende Jahr gewählt und weicht der Saldo von den [offenen Posten](auswertungen.md#offene-posten) ab, nennt die Kachel deren Betrag von heute, mit Link dorthin.
    - **Umsatzsteuer:** Eine im neuen Jahr gezahlte Voranmeldung für das Vorjahr, etwa für Dezember (1780 bzw. 3820), mindert die Kachel, obwohl ihre Steuer im Vorjahr steht. Nicht mitgezählt sind Zahlungen auf 1790 und 1791 bzw. 3841 und 3845 und im Journal einer Kanzlei die Umbuchung „1789 an 1790“ bzw. „3840 an 3841“ zu Jahresbeginn.

- **Bilanzierung:** mit [Saldenvortrag](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug). Eine Zahlung für das Vorjahr tilgt die vorgetragene Umsatzsteuer. Forderungen und Verbindlichkeiten heißen „Offene Forderungen“ und „Offene Verbindlichkeiten“, wie die offenen Posten.

Darunter steht die **Saldenliste**: jedes bebuchte Konto des Jahres, Quartals oder Monats mit Soll, Haben und Saldo. ‹ und › im Kopf blättern um den gewählten Zeitraum, auch über den Jahreswechsel, ebenso im Kontenblatt.

- **Gruppierung:** Die Konten stehen nach Kontenklasse, also nach der ersten Ziffer der Kontonummer. Im SKR03 sind das etwa 1 Finanz- und Privatkonten, 4 Betriebliche Aufwendungen und 8 Erlöskonten. Jede Klasse hat eine Zwischensumme und lässt sich einklappen.
- **Eröffnung:** Sie ist der Saldo ab Jahresbeginn bis zum Beginn des gewählten Zeitraums, bei Bilanzierung dazu der Saldenvortrag aus den Vorjahren und die Eröffnungsbuchungen. Die Spalte erscheint nur, wenn es einen solchen Betrag gibt.
- **Generalumkehr:** Eine Gegenbuchung zieht den Betrag auf der ursprünglichen Seite ab. Fallen Buchung und Storno in denselben Monat, heben sich ihre Umsätze auf. Bei einem späteren Storno steht der Abzug im Stornomonat. So rechnen auch die Verkehrszahlen ab Jahresbeginn in der CSV.
- **Salden in Alltagssprache:** Erlöse und Aufwand stehen als positiver Betrag. Bei Bestandskonten wie Bank, Forderungen oder Steuern steht dazu „Guthaben“ oder „Schuld“. Die Buchhaltungsseite, S für Soll und H für Haben, steht klein daneben.
- **Summe:** Soll und Haben sind in der Summe immer gleich, sonst wäre eine Buchung nicht ausgeglichen.

Ein Klick auf ein Konto öffnet das **Kontenblatt**. Es zeigt:

- Eröffnung, Bewegungen und Endsaldo als Kacheln.
- Den Saldoverlauf als Diagramm.
- Jede Buchung mit Datum, Text, Gegenkonten, Herkunft, Soll, Haben und laufendem Saldo.

Über ein Quartal oder Jahr kommt eine Zwischensumme je Monat dazu. Gegenkonten und Herkunft sind verlinkt, die Herkunft wie im Journal. Aus der [BWA](bwa.md#bwa-für-gmbh-und-ug) öffnet das Kontenblatt einen Zeitraum von–bis innerhalb eines Jahres; die Eröffnung reicht dann bis zum Tag vor „von“, und blättern geht erst nach der Wahl eines anderen Zeitraums.

Beides gibt es über „CSV“ als Datei, im selben Format wie die übrigen Exporte (Semikolon, Dezimalkomma, UTF-8 mit BOM), etwa für die Steuerberatung oder zum Abgleich mit Lexoffice.

Die CSV der Saldenliste ist zugleich die **Summen- und Saldenliste**: Nach Konto, Bezeichnung, Kontenklasse, Eröffnung, Soll und Haben im Zeitraum, Saldo und S/H folgen der EB-Wert (Saldenvortrag und Eröffnungsbuchungen, nur bei Bilanzierung) und die Verkehrszahlen ab Jahresbeginn bis zum Ende des Zeitraums (Soll kumuliert, Haben kumuliert), ohne den EB-Wert.

Dasselbe Journal steht im [Jahresexport](exporte.md#jahresexport) als `buchungen/journal.csv`, eine Zeile je Buchungszeile, mit Buchungs-ID, Quelle, Kontenrahmen und Verweis auf die Ursprungsbuchung bei Gegenbuchungen.

## Was Haben nicht bucht

- Gebäude
- Fahrtenbuch und Wege zwischen Wohnung und Betriebsstätte mit einem Fahrzeug im Betriebsvermögen (mit dem Privatfahrzeug gibt es die [Entfernungspauschale](pauschalen.md#wege-zwischen-wohnung-und-betriebsstätte)); Sachentnahmen nur als [freie Buchung](#manuelle-und-freie-buchungen), nicht als Kleinunternehmer
- Dreiecksgeschäfte, Konsignationslager und innergemeinschaftliches Verbringen; Einfuhrumsatzsteuer nur aus dem Bescheid des Zolls als Beleg ([Belege](belege-ausland.md#einfuhrumsatzsteuer)); innergemeinschaftliche Lieferungen und Erwerbe nur mit den Grenzen unter [Rechnungen](rechnungen.md#grenzen) und [Belege aus dem Ausland](belege-ausland.md#grenzen); § 13b als Leistungsempfänger nur für sonstige Leistungen ausländischer Unternehmer
- Lohn nur aus der [Lohnabrechnung](lohn.md#buchung), mit deren Grenzen (keine Sachbezüge, kein Zuschuss zur privaten Krankenversicherung, keine Beiträge zur Berufsgenossenschaft); Fremdwährung nur für Belege und Rechnungen (siehe [Belege](belege-ausland.md#fremdwährung) und [Rechnungen](rechnungen.md#rechnungen-in-fremdwährung)), nicht für Bank- und Verrechnungskonten
- Im Einzelunternehmen Abschlussbuchungen und Saldenvorträge zum Jahreswechsel (außer für übernommene offene Posten); in GmbH und UG trägt Haben die Salden [vor](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug), einzelne Abschlussbuchungen lassen sich [manuell](#manuelle-und-freie-buchungen) erfassen

> [!NOTE]
> Haben ersetzt keine Steuerberatung. Arbeitet die Steuerberatung mit den Daten weiter, bekommt sie das Journal aus dem Jahresexport; die Kontenzuordnung sollte einmal mit ihr abgestimmt werden.
