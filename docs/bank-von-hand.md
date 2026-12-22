---
title: "Umsätze von Hand eintragen"
description: >-
  Umsätze vom Kontoauszug oder aus der Kontoübersicht eines Zahlungsdienstleisters selbst eintragen, wenn es weder Abruf noch Datei gibt: Fundstelle, Anfangsbestand, Storno, Quellenwechsel.
---

# Umsätze von Hand eintragen

Ohne Abruf und ohne Datei, etwa bei einer Bank, die keinen brauchbaren Export bietet, trägst du die Umsätze vom Kontoauszug selbst ein: das Konto wählen und oben rechts **⋯ › Umsatz eintragen …**. Das geht bei Konten ohne Abruf und ohne [externe Quelle](bank.md#externe-quelle). Es geht auch bei einem [Zahlungsdienstleister](bank-zahlungsdienstleister.md) ohne Abruf über die API und ohne Verbindung zu App Store oder Google Play, etwa für Provisionen bei einem Broker als „Anderer Zahlungsdienstleister“.

1. **Richtung** (Ausgang oder Eingang), **Buchungstag**, **Betrag** ohne Vorzeichen und **Gegenpartei** angeben, dazu den **Verwendungszweck** und, wenn bekannt, die IBAN der Gegenpartei.
2. Die **Fundstelle auf dem Kontoauszug** sagt, wo der Umsatz auf dem Auszug steht, etwa „Auszug 3/2027, Blatt 2, Position 5“; sie lässt sich nachtragen. Nenn Blatt und Position: Bei vielen Umsätzen reicht die Nummer des Auszugs allein in der Regel nicht, um Beleg und Umsatz zuzuordnen (GoBD, Rz. 73 f.). Beim Zahlungsdienstleister heißt das Feld **Fundstelle in der Kontoübersicht des Anbieters**, etwa „Abrechnung 10/2027, Zeile 4“ oder die Kennung des Vorgangs.
3. **Eintragen** klicken. Der neue Umsatz ist gewählt und lässt sich wie jeder andere zuordnen, aufteilen oder direkt buchen; Vorschläge gibt es wie beim Import.

Der Kontoauszug bleibt der Beleg, beim Zahlungsdienstleister dessen Kontoübersicht oder Abrechnung: Bewahre den Beleg auf, einen elektronischen im Format, in dem Bank oder Anbieter ihn liefert (GoBD, [BMF-Schreiben vom 28.11.2019](https://www.lfst.bayern.de/fileadmin/RESSOURCEN/INFORMATIONEN/Steuerinfos/Weitere_Themen/Aussenpruefung/2019-11-28-GoBD-1.pdf), Rz. 131, in der Sache gleich in der [Fassung vom 14.07.2025](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Weitere_Steuerthemen/Abgabenordnung/2025-07-14-GoBD-2-aenderung.html)).

Rechts am Umsatz steht, wann er von Hand eingetragen wurde, und darunter seine Fundstelle. Am Pfeil neben dem Hauptknopf legt **Fundstelle ändern** eine neue Fundstelle an; es gilt die letzte, die früheren bleiben im [Änderungsprotokoll](buchhaltung.md#änderungsprotokoll).

## Von Rechnung oder Beleg aus

Auf einer offenen Rechnung und an einem offenen, gebuchten Beleg „Über das Geschäftskonto“, beide in Euro, führt **Zahlung von Hand eintragen** unter **Zahlungen** in den Dialog:

- Die Richtung steht fest (Eingang bei der Rechnung, Ausgang beim Beleg). Betrag (der offene), Gegenpartei, IBAN und Verwendungszweck sind vorbelegt, der Buchungstag mit heute. Gibt es mehrere Konten für Umsätze von Hand, wählst du das Konto; vorgewählt ist ein Bankkonto, wenn es eins gibt.
- **Eintragen und zuordnen** legt den Umsatz an und ordnet ihn gleich zu; scheitert die Zuordnung, wird auch nichts eingetragen. Ein Teilbetrag lässt den Rest offen.
- Skonto, Aufteilen und Erstattungen ordnest du im [Bankabgleich](bank.md) zu. Der Knopf fehlt, solange es kein Konto für Umsätze von Hand gibt.

## Anfangsbestand

Ohne Kontoauszug mit Salden kennt Haben keinen Kontostand, und die Kachel des Kontos zeigt keinen. Unter **⋯ › Name und Zweck …** trägst du den **Anfangsbestand** ein: den Kontostand bei der Bank am Ende des **Stichtags**, etwa aus dem Kontoauszug. Vorgeschlagen ist der Tag vor dem ersten Umsatz. Beim Zahlungsdienstleister: [Saldo und Anfangsbestand](bank-zahlungsdienstleister.md#saldo-und-anfangsbestand).

- Der Saldo ist dann dieser Stand plus die Umsätze danach, auf der Kachel des Kontos, in der Übersicht (Geschäfts- und Steuerkonto) und in der [Liquiditätsvorschau](liquiditaet.md).
- Haben bucht dabei nichts. Bei GmbH und UG buchst du den Bestand selbst in der [Eröffnung](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug).
- Das Feld gibt es auch für ein Konto, dessen Dateien keine Salden nennen ([Formattabelle](bank.md#unterstützte-formate)), nicht für ein Privatkonto. Sobald ein Kontoauszug mit Salden importiert ist, entfällt das Feld; die Kachel zeigt den Endsaldo des letzten Imports, wenn er einen nennt.

> [!WARNING]
> Trag den Kontostand nicht als Umsatz ein: Er ist kein Geldeingang. Als Einnahme gebucht erhöht er den Gewinn. Deckt später ein Kontoauszug mit Salden denselben Tag ab, steckt der Betrag schon in dessen Anfangssaldo, und der [Abgleich im Journal](buchhaltung.md#abgleich-im-journal) meldet ihn als Abweichung.

## Stornieren

Einen falsch eingetragenen Umsatz änderst du nicht. Im Menü am Pfeil des gewählten Umsatzes legt **Umsatz stornieren** nach der Rückfrage eine Gegenzeile am selben Tag mit umgekehrtem Betrag an und [verrechnet](bank.md#gegenläufige-umsätze-verrechnen) beide; gebucht wird nichts, beide bleiben sichtbar. Das Storno lässt sich nicht aufheben. Ist der Umsatz zugeordnet, verrechnet oder als privat gekennzeichnet, hebst du das erst auf. Danach trägst du ihn richtig neu ein.

## Quellenwechsel

Ein Konto bekommt seine Umsätze aus einer Quelle. Von Hand trägst du nur Umsätze nach dem letzten importierten Tag ein; ein Auszug deckt dabei seinen ganzen Zeitraum ab, auch nach seinem letzten Umsatz. Importierst du später eine Datei, übernimmt Haben nur Buchungen nach dem letzten Tag, den du von Hand eingetragen hast, und nennt die ausgelassenen in der Meldung. Verbindest du das Konto für den Abruf, beim Zahlungsdienstleister auch über die API oder mit App Store und Google Play, übernimmt Haben ebenfalls nur Umsätze nach dem letzten eingetragenen Tag.

Trag deshalb jeden Umsatz an dem Tag ein, an dem er bei Bank oder Anbieter gebucht ist: Ein späterer Tag ließe die echten Bewegungen bis dahin aus.

App Store und Google Play rechnen je Monat ab: Einen Monat, in dem du schon etwas eingetragen hast, übernimmt Haben gar nicht und nennt ihn in der Meldung. Trag beim Store also bis zum Monatsende ein, bevor du ihn verbindest.
