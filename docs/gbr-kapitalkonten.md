---
title: "GbR: Feststellung und Kapitalkonten"
description: "Feststellung für die GbR mit Gesellschaftern und Verteilungsschlüssel, Einlagen und Entnahmen je Gesellschafter, nachträglich zuordnen, Kapitalkonto mit Anfangsstand, Gewinnanteil und Endstand."
---

# GbR: Feststellung und Kapitalkonten

Bei einer GbR verteilt Haben den Gewinn der EÜR auf die Gesellschafter und führt Einlagen und Entnahmen je Gesellschafter. Die Anlage EÜR der GbR und die Feststellungserklärung gibst du in Mein ELSTER ab.

## Feststellung für die GbR

1. Öffne **Jahreserklärung › Feststellung** und erfasse unter **Gesellschafter** jeden mit Name und Beteiligtennummer, derselben wie in der Feststellungserklärung. Einen Namen berichtigst du unter derselben Nummer. Solange weniger als zwei erfasst sind, steht der Abschnitt offen.
2. Gib unter **Verteilungsschlüssel …** den nach [§ 709 Abs. 3 BGB](https://www.gesetze-im-internet.de/bgb/__709.html) maßgeblichen Schlüssel für das Jahr als ganze Verhältniszahlen für mindestens zwei Beteiligte an: `1` und `2` ergeben ein Drittel und zwei Drittel. Lass das Feld eines im Jahr unbeteiligten Gesellschafters leer. Haben verteilt den EÜR-Gewinn oder -Verlust in ganzen Cent; Restcent gehen an die größten Reste. Solange kein Schlüssel erfasst ist, steht der Abschnitt offen.
3. Lade die **CSV** mit Anteilen, [Sonderbetrieb](gbr-sonderbetrieb.md) und Geldbewegungen je Gesellschafter herunter und übertrage die Grundlagen in die [Feststellungserklärung ESt 1 B](https://www.elster.de/eportal/formulare-leistungen/alleformulare/fein90). Die [Anlage EÜR der GbR](https://www.elster.de/eportal/formulare-leistungen/alleformulare/euer) füllst du mit den Jahreswerten in Mein ELSTER aus.
4. Die Abgabe der Anlage EÜR [vermerkst](elster-abgabe.md#abgabe-außerhalb-von-haben-vermerken) du in Haben.

Der Vermerk der Anlage EÜR hält die Feststellung fest; ohne gespeicherten Schlüssel nimmt Haben bei mindestens zwei erfassten Gesellschaftern gleiche Teile ([§ 709 Abs. 3 Satz 3 BGB](https://www.gesetze-im-internet.de/bgb/__709.html), nur ohne vereinbarte Beteiligungsverhältnisse). Im Jahresexport liegt danach der abgegebene Stand unter `steuer/feststellung.csv`. Ändert sich danach etwas, etwa durch eine später gebuchte Barentnahme oder eine [nachträgliche Zuordnung](#nachträglich-zuordnen), nennt die Seite je Gesellschafter die Abweichung vom abgegebenen Stand.

Ist unter **Einstellungen › Firma** als Einkunftsart **Gewerbebetrieb** eingetragen, rechnet Haben unter der Feststellung auch die Gewerbesteuer der GbR: [Gewerbesteuer der gewerblichen GbR](gbr-gewerbesteuer.md).

Haben bildet einen gemeinsamen Schlüssel für Gewinn und Verlust je Kalenderjahr ab. Den [Sonderbetrieb](gbr-sonderbetrieb.md) erfasst du je Gesellschafter. Vorabgewinne bildet Haben nicht ab ([Vorabgewinn](gbr-sonderbetrieb.md#vorabgewinn)). Sonderbetriebsvermögen und Ergänzungsrechnungen erfasst du außerhalb von Haben. Die EÜR setzt voraus, dass die GbR nicht zur Buchführung verpflichtet ist ([§ 4 Abs. 3 EStG](https://www.gesetze-im-internet.de/estg/__4.html), [§ 141 AO](https://www.gesetze-im-internet.de/ao_1977/__141.html)); das prüft Haben nicht.

### Zinsen auf ein Konto der GbR

Zinsen sind Betriebseinnahmen ([§ 20 Abs. 8 EStG](https://www.gesetze-im-internet.de/estg/__20.html)); die Bank behält trotzdem Kapitalertragsteuer und Solidaritätszuschlag ein, einen Freistellungsauftrag kann eine GbR nicht erteilen.

1. Die Gutschrift im Bankabgleich [aufteilen](bank.md#auf-eine-kategorie-buchen): den Bruttozins als **Zinserträge**.
2. Die einbehaltenen Steuern als **Privat** je Gesellschafter nach dem Verteilungsschlüssel. Sie sind Einkommensteuer der Gesellschafter und damit Entnahmen ([§ 12 Nr. 3 EStG](https://www.gesetze-im-internet.de/estg/__12.html)).
3. Sie laut Steuerbescheinigung der Bank in die Anlage FE-KAP unter „Anzurechnende Steuern … aus anderen Einkunftsarten“ eintragen; das Finanzamt stellt sie mit fest und rechnet sie den Gesellschaftern an ([§ 36 Abs. 2 Nr. 2 EStG](https://www.gesetze-im-internet.de/estg/__36.html), [§ 180 Abs. 5 Nr. 2 AO](https://www.gesetze-im-internet.de/ao_1977/__180.html)).

## Gesellschafter wählen

Einlagen und Entnahmen zählen in der Feststellung und im Kapitalkonto beim Gesellschafter, der an der Buchung steht oder ihr nachträglich zugeordnet ist. Haben fragt nach ihm im Bankabgleich beim Ziel **Privat** und bei jeder Buchung auf einem Privatkonto. Auf einem Privatkonto wählst du ihn für jeden Teil einer Aufteilung, auf einem Geschäftskonto für die Teile mit dem Ziel **Privat**. Haben fragt auch bei einer Bareinlage bzw. Barentnahme, beim Buchen eines privat bezahlten Belegs oder eines Belegs mit [Privatanteil](belege.md#privatanteil) und bei einer [manuellen Buchung](buchhaltung.md#manuelle-und-freie-buchungen) auf ein Privatkonto. Ein Storno folgt der Buchung.

Gezählt werden die Konten SKR03 1800–1899 und SKR04 2100–2399: Einlagen sind 1890–1899 bzw. 2180–2199, alle anderen Entnahmen, etwa private Steuern auf 1810 bzw. 2150 oder Spenden auf 1840 bzw. 2250.

Ohne erfassten Gesellschafter buchen Bank, Kasse, Belege und manuelle Buchungen in der GbR nicht auf ein Privatkonto: Das Feld **Gesellschafter** bleibt leer, und darunter steht der Link zum Erfassen unter Feststellung.

## Nachträglich zuordnen

Einlagen und Entnahmen ohne Gesellschafter stehen in der Feststellung unter **Ohne Zuordnung**. Sie kommen etwa aus einem Import, einem automatisch gebuchten [Dauerbeleg](belege.md#dauerbelege), der privaten [Kfz-Nutzung](anlagen.md#private-nutzung-von-firmenwagen) oder einer [Anlagenentnahme](anlagen.md#entnahme).

- Unter **Einlagen und Entnahmen zuordnen** auf der Jahresseite ordnest du sie einem Gesellschafter zu oder änderst die Zuordnung. Die Buchung bleibt unverändert; die Zuordnung steht mit Zeitpunkt, Person, vorher und nachher daneben.
- Steht der Gesellschafter schon an der Buchung, stornierst du sie und buchst sie neu.
- Ein Storno folgt der Zuordnung. Steht er erst im Folgejahr, ordnest du die Buchung in ihrem eigenen Jahr zu.

Ist die Anlage EÜR des Jahres als abgegeben vermerkt, warnt der Abschnitt vor dem Zuordnen. Gesperrt ist es nicht: Die Feststellung nennt die Zuordnung danach als Abweichung vom abgegebenen Stand; Kapitalkonten und Vortrag ändern sich mit.

## Kapitalkonten und Privatkonten

Unter der Feststellung steht unter **Kapital- und Privatkonten** je Gesellschafter sein Kapitalkonto: **Anfangsstand** am 1. Januar, **Gewinnanteil** laut Feststellung, **Einlagen** und **Entnahmen**, die ihm zugeordnet sind, **Endstand** am 31. Dezember. Der Endstand ist der Anfangsstand des nächsten Jahres. Mit EÜR ist das Kapitalkonto eine Rechengröße, kein Bestand einer Bilanz ([§ 4 Abs. 3 EStG](https://www.gesetze-im-internet.de/estg/__4.html)): Es zeigt, wer mehr oder weniger entnommen hat, als sein Gewinnanteil und seine Einlagen hergeben.

Eigene Konten je Gesellschafter legt Haben nicht an: Gebucht wird auf die Privatkonten, den Gesellschafter hält die Buchung oder ihre Zuordnung fest.

Unter **Anfangsstand am 1. Januar …** trägst du ihn je Gesellschafter ein und speicherst mit **Anfangsstand speichern**, etwa beim Umstieg auf Haben aus der letzten Kapitalkontenentwicklung; negativ mit Minus. Leer rechnet Haben vom Vorjahr weiter, im ersten Jahr mit Buchungen mit 0 €. Fehlt in einem Jahr der Verteilungsschlüssel oder ist eine Einlage oder Entnahme nicht zugeordnet, fehlt das im Kapitalkonto und in jedem Vortrag; die Seite nennt Jahr und Betrag.
