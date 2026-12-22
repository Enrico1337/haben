---
title: "Liquiditätsvorschau: Kontostand der nächsten Wochen und Monate"
description: >-
  Erwarteter Kontostand aus offenen Posten, Abschlägen, Dauerbelegen, Steuern, Darlehen und Löhnen, mit Tiefpunkt,
  Sicherheit je Posten und Skonto-Schalter.
---

# Liquiditätsvorschau

Die Liquiditätsvorschau (**Auswertungen › Liquidität**) zeigt, wie sich der Kontostand in den nächsten 4 oder 13 Wochen bzw. 6 oder 12 Monaten entwickelt: Kontostand heute, Tiefpunkt mit Datum, Stand am Ende und Rücklage, dazu die Kurve je Tag und eine Tabelle je Woche bzw. Monat.

Ein Klick auf einen Zeitraum zeigt seine Posten mit Sicherheit und Link zur Quelle. Die Vorschau rechnet nur und bucht nichts; die Steuerberatung sieht sie auch.

## Kontostand am Start

**Start** ist die Summe der Kontostände von Geschäfts-, Steuer- und Zahlungsdienstleisterkonten aus dem letzten Kontoauszug oder Abruf, beim [Zahlungsdienstleister](bank-zahlungsdienstleister.md#saldo-und-anfangsbestand) und bei einem Bankkonto ohne Salden im Auszug der [Anfangsbestand](bank-von-hand.md#anfangsbestand) plus die Umsätze danach. Rücklagekonten stehen nur daneben, private, ausgeschlossene und [stillgelegte](bank.md#konto-stilllegen) Konten zählen nicht. Ein Hinweis oben nennt:

- Konten ohne Saldo, etwa aus Dateien ohne Kontostand,
- Stände, die älter als drei Tage sind,
- Zahlungsdienstleister ohne Anfangsbestand,
- noch nicht zugeordnete Umsätze: Deren Rechnung oder Beleg steht sonst noch als offen in der Vorschau.

## Was die Vorschau einrechnet

| Posten | Termin | Sicherheit |
| --- | --- | --- |
| Offene Rechnungen, bei GmbH und UG auch [Anforderungen vor der Leistung](buchhaltung.md#anzahlungen-vor-leistung) und zu erstattende Anzahlungen | Fälligkeit, mit [Zahlungsverhalten](#zahlungsverhalten) der Tag, an dem der Kunde erfahrungsgemäß zahlt; überfällige frühestens am nächsten Werktag, überfällige Eingänge per Schalter ausblendbar | erwartet, überfällige geschätzt |
| Offene Belege mit Zahlung „Bank“ | Fälligkeit, ohne sie das Belegdatum; mit dem Schalter [Skonto](#skonto) der letzte Tag der Skontofrist | fest |
| Abschläge aus dem [Zahlungsplan](angebote.md#zahlungsplan) angenommener Angebote, noch nicht festgeschrieben | siehe [Abschläge](#abschläge-aus-zahlungsplänen) | Entwurf erwartet, ohne Rechnung geschätzt |
| Abgegebene Voranmeldungen | Fälligkeit wie unter [Offene Posten](auswertungen.md#offene-posten) | Zahllast fest, Erstattung erwartet |
| Aktive [Dauerbelege](belege.md#dauerbelege) mit Zahlung „Bank“ | jeder Termin ab dem nächsten, plus Zahlungsziel | erwartet |
| Aktive [wiederkehrende Rechnungen](rechnungen.md#wiederkehrende-rechnungen) | jeder Termin ab dem nächsten, plus Zahlungsziel, mit [Zahlungsverhalten](#zahlungsverhalten) der erwartete Zahltag | erwartet |
| Umsatzsteuer der noch nicht abgegebenen Zeiträume | [Fälligkeit](umsatzsteuer.md#fälligkeit) des Zeitraums | geschätzt |
| Sondervorauszahlung bei Dauerfrist und monatlicher Abgabe | wie unter [Fristen](fristen.md#welche-fristen) | angemeldet fest, sonst geschätzt wie im Vorjahr |
| Vorauszahlungen zu Einkommensteuer, Soli und Kirchensteuer | wie unter [Fristen](fristen.md#welche-fristen) | wie zuletzt gezahlt erwartet |
| Vorauszahlungen zu Körperschaftsteuer und Soli | 10. März, Juni, September, Dezember (§ 31 Abs. 1 KStG) | wie zuletzt gezahlt erwartet |
| Gewerbesteuer-Vorauszahlung | 15. Februar, Mai, August, November (§ 19 Abs. 1 GewStG) | wie zuletzt gezahlt erwartet |
| Nachzahlung oder Erstattung der beiden Vorjahre: Umsatzsteuer, bei GmbH und UG auch Körperschaftsteuer mit Soli und Gewerbesteuer | siehe [Nachzahlung](#nachzahlung-der-vorjahre) | Umsatzsteuer nach der Abgabe fest, Erstattung erwartet; Körperschaftsteuer nach dem Bescheid erwartet; sonst geschätzt |
| Raten der [Darlehen](bank-steuern-darlehen.md#darlehen) | im Rhythmus der letzten Raten | wie zuletzt gezahlt erwartet, nach nur einer Rate geschätzt |
| Auszahlung der [Löhne](lohn.md), je Zahltag eine Summe ohne Namen | Zahltag der Abrechnung, sonst wie bei den letzten Läufen | festgeschrieben fest, Entwurf und aus den Stammdaten gerechnet erwartet, fortgeschrieben geschätzt |
| Lohnsteuer mit Soli und Kirchensteuer, je [Anmeldungszeitraum](lohn.md#anmeldungszeitraum) eine Summe | Frist der Lohnsteuer-Anmeldung | wie die Löhne |
| Beiträge zur Sozialversicherung, je Monat und Einzugsstelle eine Summe | drittletzter Bankarbeitstag des Monats, wie im [SV-Meldeportal](lohn.md#beitragsnachweis) | wie die Löhne |

## Sicherheit und Termine

**Fest** heißt, Betrag und Termin stehen; **erwartet**, der Betrag steht, aber ob und wann er fließt, ist offen; **geschätzt**, Haben hat den Betrag gerechnet. Steuertermine verschieben sich wie unter [Fristen](fristen.md#welche-fristen) auf den nächsten Werktag.

Was überfällig ist, steht heute, Forderungen am nächsten Werktag, mit dem Status „Überfällig“ und dem eigentlichen Termin.

## Zahlungsverhalten

Der Schalter „Zahlungsverhalten einrechnen“ unten auf der Seite ist ab Werk an; ändern darf ihn die Inhaberin oder der Inhaber. Haben nimmt je Kunde den Median der Tage über Fälligkeit aus den Rechnungen, die er in den letzten 12 Monaten ganz bezahlt hat (Rechnung wie unter [Auswertungen › Kunden](auswertungen.md#kunden)), ab drei Rechnungen. Offene Rechnungen und kommende Termine wiederkehrender Rechnungen stehen dann an Fälligkeit plus Median. Ein negativer Median (Skonto) rückt den Termin nach vorn, aber nicht vor heute; überfällige stehen frühestens am nächsten Werktag. Die Liste nennt beide Termine: „fällig 27.02.2026, Kunde zahlt im Schnitt 12 Tage später“.

Lastschriften, Erstattungen und Kunden mit weniger als drei bezahlten Rechnungen bleiben bei der Fälligkeit. Bei Istversteuerung wandert die Umsatzsteuer einer Forderung mit dem Termin; bei Sollversteuerung bleibt sie. Ist der Schalter aus, rechnet die Vorschau wie zuvor mit der Fälligkeit.

## Abschläge aus Zahlungsplänen

Hat ein angenommenes, festgeschriebenes Angebot einen Zahlungsplan, stehen seine Abschläge in der Vorschau, solange sie nicht festgeschrieben sind; festgeschriebene stehen als offene Rechnung bzw. Anforderung. Den Termin schätzt Haben, denn der Plan nennt nur einen Text wie „bei Lieferung“:

- Ein Entwurf der Abschlagsrechnung steht zu seiner Fälligkeit, liegt sie vor heute, heute plus sein Zahlungsziel.
- Die erste Zeile des Plans (die Anzahlung) steht, solange sie ohne Rechnung ist, zur Annahme plus Zahlungsziel aus den Firmendaten, frühestens heute plus Zahlungsziel. Ist sie abgerechnet, rückt keine andere Zeile nach.
- Jede weitere Zeile ohne Rechnung steht zum Ende des Leistungszeitraums des Angebots plus Zahlungsziel, ebenfalls frühestens heute plus Zahlungsziel. Nennt das Angebot keinen Leistungszeitraum, fehlen sie, und ein Hinweis oben nennt das Angebot.

Nicht in der Vorschau stehen:

- die letzte Zeile (Rest), die die Schlussrechnung abrechnet,
- ein Entwurf mit Zahlung „bereits bezahlt“,
- ein Angebot, das als Ganzes, mit der Schlussrechnung oder über eine [Auftragsbestätigung](angebote.md#rechnungen-zur-auftragsbestätigung) abgerechnet wird,
- ein Angebot in fremder Währung; solange ein Abschlag davon fehlt, nennt es ein Hinweis.

Mit [Zahlungsverhalten](#zahlungsverhalten) steht ein Abschlag am Tag, an dem der Kunde erfahrungsgemäß zahlt, außer bei Lastschrift. Der Posten verlinkt auf das Angebot; die Steuerberatung sieht nur den Text.

## Skonto

Der Schalter „Verbindlichkeiten zum Skonto-Termin“ oben ist ab Werk aus und steht eingeschaltet in der Adresse (`skonto=true`). Eingeschaltet gilt:

- Ein offener Beleg mit Skonto steht am letzten Tag der höchsten noch laufenden Stufe, um das Skonto gekürzt; die Liste nennt dazu Fälligkeit, Satz und Abzug.
- Stufen und Voraussetzungen sind die der [Überweisungen](belege-bezahlen.md#skonto).
- Das Skonto mindert die Vorsteuer (§ 17 Abs. 1 Satz 2 UStG); die geschätzte Umsatzsteuer steigt um ihren Anteil, bei Ist- wie bei Sollversteuerung.
- Übersicht und Fristen-Mail rechnen ohne Skonto.

## Umsatzsteuer

Für jeden noch nicht abgegebenen Zeitraum nimmt Haben die Werte, die seine Voranmeldung heute hätte, plus die Steuer der erwarteten Posten, die im Zeitraum entsteht:

- Umsatzsteuer offener und wiederkehrender Rechnungen, bei Istversteuerung am erwarteten Zahlungseingang, bei Sollversteuerung im Monat der Leistung,
- Umsatzsteuer der Abschläge am erwarteten Zahltag; bei Sollversteuerung nur, solange er vor dem Ende der Leistung liegt (Anzahlung, § 13 Abs. 1 Nr. 1 Buchst. a Satz 4 UStG), sonst im Monat der Leistung, bei einem Entwurf über eine Teilleistung an ihrem Ende; ist dieser Zeitraum schon abgegeben, im nächsten offenen,
- abziehbare Vorsteuer aus Dauerbelegen,
- die Minderung der Vorsteuer durch Skonto.

Kleinunternehmer und die Vorgabe „Ohne Vorsteuerabzug“ haben keine Vorsteuer.

## Vorauszahlungen

Die Beträge aus den Bescheiden kennt Haben nicht; es schreibt je Steuerart die letzte im Bankabgleich zugeordnete Vorauszahlung des laufenden Jahres fort. Fehlt sie bei der Einkommensteuer, fehlt der Posten, und ein Hinweis nennt den Grund; mit „Keine Einkommensteuer-Vorauszahlungen festgesetzt“ entfällt auch der Hinweis. Einkommensteuer, Soli und Kirchensteuer tragen im Einzelunternehmen den Vermerk „privat“ (§ 12 Nr. 3 EStG) und stehen trotzdem in der Vorschau, weil sie meist vom Geschäftskonto gehen.

## Überfällige Steuertermine

Ein nicht gezahlter Termin vor heute bleibt in der Vorschau. Ob gezahlt ist, sieht Haben nur an den Bankumsätzen; deshalb zählen nur Termine nach dem ersten Bankumsatz, und Vorauszahlungen, die nur geschätzt sind, fallen nach ihrem Termin weg. Der Schalter „Überfällige Forderungen einrechnen“ betrifft Steuertermine nicht.

## Nachzahlung der Vorjahre

Für die beiden letzten Jahre rechnet Haben, was nach den Vorauszahlungen noch offen ist, und zieht ab, was im [Bankabgleich](bank-steuern-darlehen.md#steuerzahlungen) mit Steuerart und Jahr schon zugeordnet ist. Eine Erstattung steht als Eingang.

- **Umsatzsteuer:** die Abschlusszahlung der [Umsatzsteuererklärung](jahreserklaerung.md#umsatzsteuererklärung), nach einem Vermerk die erklärte Zahl; Kleinunternehmer haben ab 2024 keine (§ 18 Abs. 3 UStG). Sie ist einen Monat nach Eingang der Erklärung fällig (§ 18 Abs. 4 UStG), fest, eine Erstattung erwartet. Vor der Abgabe schätzt Haben einen Monat nach heute, frühestens zur Abgabefrist. Fehlt noch eine Voranmeldung des Jahres, steht ihre Steuer als laufende Umsatzsteuer in der Vorschau und die Abschlusszahlung erst danach.
- **Körperschaftsteuer mit Soli und Gewerbesteuer (GmbH und UG):** aus der [Steuerberechnung im Abschluss](gmbh-abschluss.md#körperschaft--und-gewerbesteuer-gmbh-und-ug). Von der Bank einbehaltene Kapitalertragsteuer mit Soli zählt als gezahlt, das Finanzamt rechnet sie an (§ 31 Abs. 1 KStG, § 36 Abs. 2 Nr. 2 EStG). Fehlen für ein Jahr mit Buchungen Hebesatz und Verlustvorträge, nennt ein Hinweis das Jahr. Fällig ist die Nachzahlung einen Monat nach Bekanntgabe des Bescheids:
    - Mit dem Körperschaftsteuerbescheid im [ELSTER-Postfach](finanzamt.md) steht der Termin der Körperschaftsteuer. Der Posten ist erwartet, denn den Betrag rechnet Haben selbst.
    - Sonst schätzt Haben drei Monate nach der Abgabe, frühestens einen Monat nach heute; vor der Abgabe drei Monate nach heute, frühestens zur Abgabefrist.
    - Die Gewerbesteuer bleibt geschätzt, den Bescheid der Gemeinde kennt Haben nicht.

Ein Termin vor heute, zu dem noch keine Zahlung im Bankabgleich zugeordnet ist, bleibt überfällig stehen, aber nur nach dem ersten Bankumsatz.

## Darlehen

Rate und Intervall kennt Haben am Darlehen nicht. Dabei gilt:

- Haben schreibt Tilgung und Zinsen im Rhythmus fort, den du im Bankabgleich zugeordnet hast; die Tilgungen enden mit dem Bestand.
- Sondertilgungen und Gebühren zählen nicht.
- Legst du die Rate zusätzlich als Dauerbeleg an, zählt sie doppelt; ordne sie im Bankabgleich dem Darlehen zu.

## Löhne, Lohnsteuer und Beiträge

Unten auf der Seite stellst du unter **Lohn in der Vorschau** ein, ob Löhne zählen: **Automatisch** heißt an, sobald eine Abrechnung in Haben festgeschrieben ist, **An** oder **Aus** gilt immer.

Rechnest du den Lohn extern ab und buchst ihn als Beleg, stell **Aus** ein, sonst zählt er doppelt; ändern kann den Schalter nur der Inhaber.

### Auszahlung der Löhne

Es zählt die Auszahlung an die Beschäftigten (SKR03 1740, SKR04 3720). Dabei gilt:

- Bei Geschäftsführern und Minijobs zählt der Betrag der Abrechnung. Fehlt sie, rechnet Haben aus den Stammdaten. Geht das nicht, etwa weil die Werte des neuen Jahres noch fehlen, schreibt Haben die letzte passende Abrechnung mit dem Monatsgehalt fort.
- Für sozialversicherungspflichtig Beschäftigte zählen nur frühere Festschreibungen. Haben schreibt diese Beträge nicht fort.
- Der Zahltag ist der des Lohnlaufs im Monat, sonst der nach dem Muster der letzten drei Läufe, an einem Wochenende oder Feiertag der Werktag davor. Ohne einen Lauf kennt Haben keinen Zahltag und zeigt nichts.
- Was schon bezahlt ist, sieht Haben am Saldo der Lohnverbindlichkeit. Ist ein Zahltag vorbei, steht der offene Teil überfällig (nur nach dem ersten Bankumsatz); älteres Offenes, etwa aus der Eröffnung, steht als „Löhne aus früheren Zeiträumen“ heute.
- Ein Monat ohne Abrechnung, dessen Zahltag vorbei ist, fällt weg.
- Ein Eintritt oder Austritt im Lauf eines Monats und ein Monat, den Haben weder rechnen noch fortschreiben kann, stehen als Hinweis oben statt als Posten.
- Sonderzahlungen zählen erst, wenn sie abgerechnet sind. Gab es im selben Monat des Vorjahres eine (mehr als das Monatsgehalt), nennt ein Hinweis oben den Monat.
- Der Posten verlinkt in den Monat der Abrechnungen unter [Lohn](lohn.md); die Steuerberatung sieht nur den Text.

### Lohnsteuer und Beiträge

Lohnsteuer und Beiträge folgen demselben Schalter und denselben Beträgen wie die Löhne, mit eigenen Terminen:

- Lohnsteuer, Soli und Kirchensteuer gehören nach dem Zahltag in den Anmeldungszeitraum, den die Lohnsteuer-Anmeldung für das Jahr des Zahltags nimmt, und sind zu ihrer Frist fällig; der Dezember mit Zahltag im Januar zählt also zum Januar. Die Pauschsteuer im Minijob steht nicht hier.
- Die Beiträge stehen je Monat der Beschäftigung und Einzugsstelle am drittletzten Bankarbeitstag dieses Monats, oft vor dem Zahltag; Haben nimmt dafür die Feiertage aller Länder. Beim Minijob gehen Beiträge, Umlagen und Pauschsteuer zusammen an die Minijob-Zentrale. Ein Gesellschafter-Geschäftsführer ohne Sozialversicherung hat keine Beiträge.
- Bezahlt ist, was der Saldo der Konten sagt (Lohnsteuer SKR03 1741, SKR04 3730; Beiträge 1742 bzw. 3740), wie bei den Löhnen. Was darüber hinaus offen ist, steht als „Lohnsteuer aus früheren Zeiträumen“ bzw. „Beiträge aus früheren Zeiträumen“ heute.
- Liegt der Termin vor heute, steht nur der offene Teil gebuchter Abrechnungen, überfällig und nur nach dem ersten Bankumsatz, wie bei den Löhnen; sonst fällt er weg.
- Der Posten verlinkt in die Lohnsteuer-Anmeldung des Zeitraums bzw. den Monat im SV-Meldeportal; die Steuerberatung sieht nur den Text.

## Mindestbestand

Unten auf der Seite trägst du ein, wie viel mindestens auf den Konten bleiben soll; leer heißt keine Warnung, 0 € warnt vor einem Minus. Ändern kann ihn nur der Inhaber.

- Die Kurve zeigt ihn als gestrichelte Linie.
- Fällt der erwartete Stand im gewählten Horizont darunter, nennt ein Hinweis über den Kennzahlen den ersten solchen Tag mit Stand und Fehlbetrag.
- Liegt der Stand in den nächsten 13 Wochen an einem Tag darunter, steht unter **Zu erledigen** in der [Übersicht](einrichtung.md#die-übersicht) „Kontostand unterschreitet Mindestbestand am …“, und jede [Fristen-Mail](fristen.md#erinnerungen-per-e-mail) nennt es.
- Kennt Haben für kein Konto einen Kontostand, warnt er nirgends, weil die Vorschau dann bei 0 € beginnt.

Ein KI-Assistent liest dieselbe Vorschau samt Warnung über das Werkzeug `liquiditaet` ([KI-Assistenten](ki-assistenten.md#werkzeuge)).

## Grenzen

- Beiträge zur Berufsgenossenschaft, Erstattungen aus U1 und U2, Privatentnahmen und angenommene Angebote ohne Zahlungsplan fehlen.
- Skonto kennt Haben nur aus der E-Rechnung (BT-20); bei einem Beleg aus PDF oder Foto bleibt die Fälligkeit.
- Vorauszahlungen zu Einkommen-, Gewerbe- und Körperschaftsteuer ohne frühere Zahlung fehlen; ihre Höhe schätzt Haben nicht.
- Im Einzelunternehmen und in der GbR fehlen Nachzahlungen zur Einkommen- und Gewerbesteuer; Haben rechnet beide nicht.
- Eine Steuerzahlung, die noch nicht im Bankabgleich zugeordnet ist, lässt ihren Termin überfällig erscheinen, ebenso Löhne, Lohnsteuer und Beiträge, solange ihre Zahlung nicht im Saldo des Kontos steht.
- Bei Sollversteuerung steht die Steuer einer Anforderung im Zeitraum der Leistung, nicht im Monat des Zahlungseingangs, in dem sie schon entsteht (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 4 UStG); die Summe stimmt, nur der Monat kann abweichen.
- Ein Beleg aus einem Dauerbeleg, der noch „Zu prüfen“ ist, fehlt, bis er gebucht ist.
- Bei einer wiederkehrenden Rechnung im Modus „Entwurf“ fehlt der angelegte Entwurf, bis er festgeschrieben ist; sein Termin zählt schon nicht mehr als wiederkehrend.
