---
title: "Abgabe an ELSTER: alle Wege, mit und ohne Hersteller-ID"
description: >-
  Voranmeldung, USt-Erklärung und Anlage EÜR ans Finanzamt: direkt per ERiC mit
  Hersteller-ID oder über Mein ELSTER mit XML-Import, Erweiterung oder KI, dazu Testmodus und Vermerk.
---

# Abgabe an ELSTER: alle Wege

Haben rechnet Voranmeldung, Umsatzsteuererklärung und Anlage EÜR aus deinen Buchungen. Ans Finanzamt kommen sie auf zwei Arten: **direkt aus Haben** über ERiC, wofür du eine eigene Hersteller-ID brauchst, oder **über das Portal Mein ELSTER**, wo du selbst absendest.

| Weg | Voranmeldung | USt-Erklärung | Anlage EÜR | Was du brauchst |
| --- | :---: | :---: | :---: | --- |
| [Direkt aus Haben (ERiC)](#direkt-aus-haben) | ✓ | ✓ | ✓ mit AVEÜR | ERiC, eigene Hersteller-ID, Zertifikatsdatei und PIN |
| [XML-Import in Mein ELSTER](#xml-import-in-mein-elster) | ✓ | – | – | Anmeldung bei Mein ELSTER |
| [Erweiterung „Haben für Mein ELSTER“](#erweiterung-haben-für-mein-elster) | ✓ | ✓ | ✓ | Chrome, Edge, Brave oder Firefox, die Erweiterung |
| [KI-Assistent](#ki-assistent) | ✓ | ohne Ausfüllliste | ohne Ausfüllliste | Haben-MCP, ein Assistent, der deinen Browser steuert |
| [Von Hand](#von-hand) | ✓ | ✓ | ✓ | nichts weiter |

Die Einkommensteuererklärung gibst du in Mein ELSTER ab; den Gewinn für Anlage S oder G trägt die Erweiterung ein ([Für die Einkommensteuer](jahreserklaerung.md#für-die-einkommensteuer)).

Die [Anlage EÜR einer GbR](gbr-kapitalkonten.md#feststellung-für-die-gbr) füllst du in Mein ELSTER von Hand aus. Weitere Verfahren sendet Haben auf demselben Weg über ERiC; ihre Besonderheiten stehen hier:

- [Zusammenfassende Meldung](umsatzsteuer.md#zusammenfassende-meldung) und [Dauerfristverlängerung](umsatzsteuer.md#dauerfristverlängerung)
- [Lohnsteuer-Anmeldung](lohn.md#lohnsteuer-anmeldung) und [Lohnsteuerbescheinigung](lohn.md#lohnsteuerbescheinigung)
- [Gewerbesteuererklärung der gewerblichen GbR](gbr-gewerbesteuer.md#abgabe)
- [Körperschaft- und Gewerbesteuererklärung](jahreserklaerung.md#körperschaft--und-gewerbesteuererklärung-gmbh-und-ug) und [E-Bilanz](gmbh-abschluss.md#e-bilanz-gmbh-und-ug) (GmbH und UG)
- [Kapitalertragsteuer-Anmeldung](gmbh-abschluss.md#gewinnausschüttung-gmbh-und-ug) zu einer Ausschüttung

## Welcher Weg passt?

- **Du hast eine eigene Hersteller-ID:** direkt aus Haben senden. Nur dieser Weg holt auch Bescheide aus dem Postfach und schickt Nachrichten ans Finanzamt (siehe unten).
- **Du hast keine Hersteller-ID** (die Beantragung dauert oft Wochen, siehe [Hersteller-ID](einrichtung-elster.md#hersteller-id-wer-ist-hersteller)):
    - **Voranmeldung:** XML-Import. Eine Datei hochladen, Mein ELSTER füllt das Formular.
    - **Jahreserklärungen:** die Erweiterung. Sie trägt Seite für Seite ein, was Haben gerechnet hat.
    - Der **KI-Assistent** ist für das, was beide nicht abdecken, oder wenn du die Erweiterung nicht installieren willst.

Auf jedem Weg über Mein ELSTER [vermerkst](#abgabe-außerhalb-von-haben-vermerken) du die Abgabe danach in Haben; das erledigt die Frist wie ein Senden aus Haben.

## Direkt aus Haben

Haben sendet über ERiC, die Bibliothek der Finanzverwaltung, mit deiner Zertifikatsdatei. Was du dafür brauchst und wie du es einrichtest: [ELSTER einrichten](einrichtung-elster.md#was-du-brauchst).

Der Bereich zum Senden steht auf der Seite der Voranmeldung, der Jahreserklärung oder Meldung:

| Knopf | Braucht | Was passiert |
| --- | --- | --- |
| **Nur prüfen** | vollständige Firmendaten, mit ERiC die eigene Hersteller-ID | ERiC prüft die Daten gegen Schema und Plausibilitätsregeln des Jahres, ohne zu senden. |
| **Prüfen und testweise senden** (Haken **Nur Testübermittlung** gesetzt) | dazu Zertifikat und PIN | Der ELSTER-Server nimmt die Daten an, leitet sie aber nicht ans Finanzamt weiter. Der Entwurf bleibt ein Entwurf. |
| **Prüfen und senden** (Haken entfernt) | wie oben | Echte Übermittlung nach der Rückfrage **Verbindlich senden**. Der Dialog nennt, was gesendet wird: Steuerart, Zeitraum und, wo es ihn gibt, den Betrag. |

Vor jedem Prüfen oder Senden speichert Haben den Entwurf und rechnet einen aus den Buchungen berechneten Entwurf neu. Danach arbeitet ERiC auf dem Server, je nach Vorgang Sekunden bis zwei Minuten. Währenddessen sind die Knöpfe gesperrt; der Sendeknopf zeigt **Läuft …**. Schließt du die Seite, läuft die Übermittlung trotzdem zu Ende und steht danach im **Verlauf**. Ein zweiter Klick, auch in einem anderen Tab, startet keine zweite.

Die PIN fragt Haben bei jeder Übermittlung ab und speichert sie nicht; nur für den [automatischen Postfachabruf](finanzamt.md#automatisch-abrufen) kannst du sie verschlüsselt hinterlegen.

Je Serverprozess laufen höchstens zwei ELSTER-Vorgänge gleichzeitig. Sind beide Plätze belegt, weist Haben dich darauf hin; warte ein Ergebnis ab und versuche es erneut.

Nach einer echten Übermittlung:

- Die Voranmeldung bzw. Erklärung ist festgeschrieben und ändert sich nicht mehr.
- Die [Frist](fristen.md) ist erledigt.
- Im **Verlauf** steht jeder Versuch, auch ein fehlgeschlagener, mit Ergebnis, Transfer-Ticket, gesendetem XML und Protokoll-PDF. Die Einträge lassen sich nur ergänzen, nicht ändern oder löschen; im [Jahresexport](exporte.md#jahresexport) liegen die Protokolle bei.
- Eine Korrektur der Voranmeldung ist eine [berichtigte Anmeldung](umsatzsteuer.md#berichtigte-anmeldung) aus Haben; eine berichtigte Jahreserklärung gibst du meist in Mein ELSTER ab (Ausnahmen unter [Jahreserklärungen](jahreserklaerung.md#ablauf)).

Nur dieser Weg kann außerdem Bescheide aus dem [ELSTER-Postfach](finanzamt.md#bescheide-aus-dem-elster-postfach) holen, dem Finanzamt [Nachrichten](finanzamt.md#freie-nachricht) schicken, die [Vorauszahlungen herabsetzen](finanzamt.md#vorauszahlungen-herabsetzen) und die [Bankverbindung ändern](finanzamt.md#bankverbindung-ändern).

### Was der Bereich zeigt

Der Bereich zeigt nur, was mit deiner Einrichtung geht:

- **Ohne ERiC** steht er zugeklappt als **Über ERiC senden** mit „nicht eingerichtet“ und dem Link **ERiC einrichten**. Aufgeklappt läuft alles [simuliert](#simulierter-modus).
- **Mit ERiC, ohne eigene Hersteller-ID** steht dort nur ein Satz mit Link auf [Hersteller-ID beantragen](einrichtung-elster.md#hersteller-id-beantragen), ohne Knopf: ERiC lehnt dann schon das Prüfen ab. Dasselbe gilt für das Postfach.
- **Ohne Zertifikat** geht nur **Nur prüfen**; PIN, Haken und Sendeknopf kommen mit dem Zertifikat.
- **Ohne eigene Hersteller-ID** stehen **In Mein ELSTER eintragen** und **Schon anders abgegeben?** über dem Senden, denn dann ist Mein ELSTER der Hauptweg. Bei Umsatzsteuererklärung und Anlage EÜR ist **Für ELSTER kopieren** der Knopf; **Abgabe außerhalb von Haben vermerken** und **Über ERiC senden** stehen hinter dem Pfeil daneben, mit eingerichtetem ERiC statt des Sendens **Hersteller-ID für ERiC beantragen**.

### Simulierter Modus

Ohne eingerichtetes ERiC zeigen alle Seiten, die an ELSTER senden, den Hinweis „Senden ist noch nicht eingerichtet: Prüfen und Senden laufen nur simuliert, nichts geht an das Finanzamt.“ (bei der Zusammenfassenden Meldung: an das Bundeszentralamt für Steuern) mit dem Link **ERiC einrichten**, bei Umsatzsteuererklärung und Anlage EÜR im Dialog **Über ERiC senden**. So probierst du die Seiten aus, bevor ERiC, Hersteller-ID und Zertifikat da sind:

- **Nur prüfen** prüft nur, ob das XML wohlgeformt ist, bei der Voranmeldung auch, ob Kz 83 gesetzt ist.
- Eine Testübermittlung bekommt ein erfundenes Ticket (`fake-…`) und ein Protokoll-PDF mit dem Text „Testprotokoll – keine echte Übermittlung“.
- Der Postfachabruf liefert erfundene Beispielbescheide.

Eine echte Übermittlung lehnt Haben ab, solange kein ERiC eingerichtet ist; der Haken **Nur Testübermittlung** bleibt gesetzt. So wird nichts als gesendet festgeschrieben, das nie beim Finanzamt war.

### Wenn etwas schiefgeht

| Meldung | Was du tust |
| --- | --- |
| „In den Firmendaten fehlen …“ oder „Steuernummer in den Firmendaten: …“ | Die genannten Angaben unter **Einstellungen › Firmendaten** ergänzen ([Firmendaten](einrichtung.md)), auf den meisten Seiten führt **Zu den Firmendaten** direkt hin: Firmenname, Anschrift, Bundesland und eine zum Bundesland passende Steuernummer. Bis dahin sind Prüfen und Senden gesperrt. |
| **Fehler** mit Code im Verlauf, „Antwort des ELSTER-Servers: …“ | Hinter dem Text von ERiC steht, was der Server bemängelt. Daten korrigieren, erneut **Nur prüfen**. |
| ERiC meldet ein unbekanntes Feld oder eine verletzte Regel | Die Vordrucke ändern sich jedes Jahr ein wenig. Die Meldung aus dem Verlauf [als Issue melden](https://github.com/Speicherstadt/haben/issues); bis dahin über Mein ELSTER abgeben. |
| „Der Server wurde während der Übermittlung neu gestartet …“ oder „Die Übermittlung vom … brach mit einem Neustart des Servers ab …“ | Haben wiederholt eine abgebrochene Übermittlung nie von selbst: ERiC kann die Daten schon an ELSTER gegeben haben. Frag beim Finanzamt nach, ob sie angekommen ist. Wenn nicht, sende erneut; der erste Versuch danach zeigt nur diesen Hinweis, erst der nächste sendet. Im Änderungsprotokoll steht, wer den Hinweis beim Sendeversuch erhalten hat. Prüfen, Testübermittlung und Postfachabruf kannst du einfach wiederholen. |
| Zertifikat abgelaufen | Neues Zertifikat unter **Einstellungen › ELSTER** hochladen ([ELSTER einrichten](einrichtung-elster.md#schritte)). |

## Über Mein ELSTER

Ohne Hersteller-ID gibst du im Portal **Mein ELSTER** ab. Für alle Wege dort gilt:

- **Du meldest dich selbst an**, mit jeder Anmeldeart, die Mein ELSTER anbietet: Zertifikatsdatei, ELSTER Secure oder Ausweis. Haben verbindet sich nicht mit ELSTER und kennt weder Passwort noch Zertifikat.
- **Die Werte sind dieselben**, die Haben über ERiC senden würde: ein von Hand überschriebener Entwurf der Voranmeldung, sonst die aus den Buchungen gerechneten Werte. Arbeite vorher die Hinweise der [Vorprüfung](umsatzsteuer.md#vorprüfung) bzw. der Jahreserklärung ab.
- **Prüfen und Absenden machst du** in Mein ELSTER. Lade danach das Übermittlungsprotokoll herunter und [vermerke die Abgabe](#abgabe-außerhalb-von-haben-vermerken) in Haben.

### XML-Import in Mein ELSTER

Nur für die **Voranmeldung**; für Jahreserklärungen bietet Mein ELSTER keinen XML-Import. Eine Hersteller-ID brauchst du dafür nicht.

1. Auf der Seite der Voranmeldung den Entwurf speichern und **XML für Mein ELSTER** klicken. Die Datei heißt `UStVA_<Jahr>-<Monat>.xml`, für ein Quartal `UStVA_<Jahr>-Q<Quartal>.xml`, bei einer berichtigten Anmeldung mit `_berichtigt` am Ende.
2. In Mein ELSTER **Formulare und Leistungen › Umsatzsteuer-Voranmeldung** öffnen, das Jahr wählen, **Weiter**.
3. Auf der Seite **Datenübernahme** den Reiter **XML-Import** wählen, die Datei auswählen und **XML-Daten hochladen**.
4. Mein ELSTER füllt das Formular. Zeitraum, Steuernummer und Kennzahlen gegen Haben prüfen, in Mein ELSTER **Prüfen** und selbst **Absenden**.
5. Das Übermittlungsprotokoll herunterladen und die [Abgabe vermerken](#abgabe-außerhalb-von-haben-vermerken).

Mein ELSTER bietet den Import für das laufende und die drei vorherigen Jahre an.

### Erweiterung „Haben für Mein ELSTER“

Für **alle vier Formulare**: **Werte für Mein ELSTER kopieren** (Jahreserklärung: **Für ELSTER kopieren**) in Haben, die Werte in die Erweiterung einfügen, dann in Mein ELSTER Seite für Seite durchgehen. Die Erweiterung trägt jedes Feld über seine amtliche Kennung ein und klickt nie; Prüfen und Absenden machst du. Einrichten und Ablauf: [Mein ELSTER mit Erweiterung](elster-mit-erweiterung.md).

### KI-Assistent

Ein Assistent wie Claude Code holt die Werte über das [Haben-MCP](ki-assistenten.md) und trägt sie in deinem Browser in Mein ELSTER ein. Eine Ausfüllliste gibt es nur für die Voranmeldung. Was der Assistent liest, auch in Mein ELSTER, geht an den Anbieter des Modells; lass ihn nie selbst absenden. Einrichten und Beispiel-Prompt: [Mein ELSTER mit KI-Assistent](elster-mit-assistent.md).

### Von Hand

Geht immer: Haben zeigt auf der Seite der Voranmeldung jede Kennzahl und bei Umsatzsteuererklärung und Anlage EÜR jede Zeile mit Kennzahl bzw. Feldkennung (aufgeklappt unter **Umsatzsteuer**, **Betriebseinnahmen** und **Betriebsausgaben**). Die Steuer zu Kz 81 und 86 und die Zahllast Kz 83 rechnet Mein ELSTER selbst; vergleiche sie mit Haben.

## Abgabe außerhalb von Haben vermerken

Hast du außerhalb von Haben abgegeben, über Mein ELSTER, mit einem anderen Programm oder über die Steuerberatung, hältst du das fest: bei der Voranmeldung und bei Körperschaft- und Gewerbesteuererklärung unter **Schon anders abgegeben?** im Bereich **Außerhalb von Haben abgegeben**, dann **Abgabe vermerken**; bei Umsatzsteuererklärung und Anlage EÜR mit **Abgabe außerhalb von Haben vermerken** hinter dem Pfeil neben **Für ELSTER kopieren**. Bei der Voranmeldung steht der Bereich ohne eigene Hersteller-ID offen.

| Feld | Aus dem Übermittlungsprotokoll |
| --- | --- |
| Tag der Abgabe | Datum der Übermittlung; nicht in der Zukunft, bei der Voranmeldung nicht vor Beginn des Zeitraums |
| Transferticket | das Ticket aus dem Protokoll; jedes Ticket nur einmal. Ausnahme: Eine Anlage EÜR darf das Ticket einer früher vermerkten Einkommensteuererklärung tragen, wenn beide zusammen übermittelt wurden |
| Betrag | Voranmeldung: Kz 83; Umsatzsteuererklärung: Abschlusszahlung bzw. Erstattung; Anlage EÜR: Gewinn. Körperschaft- und Gewerbesteuererklärung haben keinen Betrag, das Protokoll nennt keinen |
| Begründung | nur bei Jahreserklärungen, kurz |
| Übermittlungsprotokoll (PDF) | bei der Voranmeldung Pflicht, bei Jahreserklärungen freiwillig |

Weicht der Betrag von Haben ab, ist beim Finanzamt etwas anderes angekommen, als Haben rechnet, etwa weil sich Buchungen nach dem Herunterladen geändert haben oder du in Mein ELSTER Werte geändert hast:

- **Voranmeldung:** Haben lehnt den Vermerk ab. Stimmen die Werte des Finanzamts, überschreibst du die Kennzahlen [von Hand](umsatzsteuer.md#werte-von-hand-ändern) mit Begründung und vermerkst dann.
- **Gebuchte Steuer in Kz 83:** Ausgenommen ist bei einer aus den Buchungen berechneten Voranmeldung Kz 83 aus der gebuchten Steuer, etwa wenn die Steuerberatung mit DATEV abgegeben hat; Haben rechnet die Steuer aus den Bemessungsgrundlagen in vollen Euro ([Rundung und Kz 83](umsatzsteuer.md#rundung-und-kz-83)). Das Formular nennt beide Werte; jeden anderen Betrag lehnt Haben ab, auch wenn er nur ein paar Cent abweicht. Mit der gebuchten Steuer gilt Kz 83 laut Protokoll: Der Dialog nennt die Differenz, die Seite zeigt sie als Rundung, [offener Posten](umsatzsteuer.md#zahlung-an-das-finanzamt) und Bankabgleich rechnen mit diesem Wert.
- **Jahreserklärung:** Haben nennt die Differenz; der Vermerk geht erst durch, wenn du die Abweichung bestätigst. Gespeichert wird der Betrag laut Protokoll; die einzelnen Zeilen trägst du unter [Zeilenwerte aus dem Übermittlungsprotokoll](jahreserklaerung.md#zeilenwerte-aus-dem-übermittlungsprotokoll) nach.

Die Zusammenfassende Meldung hat ihren eigenen Vermerk mit Transferticket oder Vorgangsnummer und ohne Betrag: [Außerhalb von Haben abgegeben](umsatzsteuer.md#außerhalb-von-haben-abgegeben).

Mit dem Vermerk gilt die Abgabe wie nach einem Senden aus Haben:

- Die Voranmeldung bzw. Erklärung ist festgeschrieben, Status „Abgegeben … (vermerkt)“ bzw. „Abgegeben am …“, und die [Frist](fristen.md) ist erledigt.
- Die Zahllast einer Voranmeldung wird ein [offener Posten](umsatzsteuer.md#zahlung-an-das-finanzamt), außer sie ist [in der alten Buchhaltung bezahlt](umsatzsteuer.md#in-der-alten-buchhaltung-bezahlt); eine Berichtigung geht über **Berichtigte Anmeldung anlegen**.
- Ein Jahr mit vermerkter Jahreserklärung nimmt keine rückdatierten Buchungen mehr an, und eine Übermittlung aus Haben ist nicht mehr vorgesehen.

Der Vermerk lässt sich nur ergänzen, nicht ändern oder löschen. Er steht im Änderungsprotokoll und gehört zum Siegel: Ändert jemand Tag, Ticket oder Protokoll an Haben vorbei, meldet das die [Integritätsprüfung](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel). Im [Jahresexport](exporte.md#jahresexport) liegt das Protokoll bei.

Grenzen:

- Je Voranmeldung bzw. Erklärung und Jahr gibt es einen Vermerk; zu einer schon über ERiC gesendeten lässt er sich nicht anlegen.
- Jahreserklärungen vermerkst du nach Ablauf des Jahres. Die Anlage EÜR vermerkst du vor dem Jahresabschluss, die Umsatzsteuererklärung auch danach. Die [Gewerbesteuer der gewerblichen GbR](gbr-gewerbesteuer.md#abgabe) kannst du ohne Abschluss vermerken. Bei der GmbH und UG vermerkst du die Körperschaft- und Gewerbesteuererklärung erst, wenn das Jahr [abgeschlossen](gmbh-abschluss.md#jahresabschluss-gmbh-und-ug) ist. Die E-Bilanz vermerkst du auf der Seite [Jahresabschluss](gmbh-abschluss.md#e-bilanz-außerhalb-von-haben-übermittelt).

## Offen

Ob Mein ELSTER das Ausfüllen durch eine Erweiterung oder einen gesteuerten Browser nach seinen Nutzungsbedingungen zulässt, ist nicht geklärt ([#124](https://github.com/Speicherstadt/haben/issues/124)). Die Verantwortung für die Abgabe liegt bei dir, wie beim Abtippen. Der XML-Import ist ein Angebot von Mein ELSTER selbst.
