---
title: "ELSTER in Haben einrichten: Zertifikat und Hersteller-ID"
description: >-
  Was du für ELSTER brauchst: Zertifikatsdatei, eigene Hersteller-ID, ERiC-Version, und warum Haben anders als Lexoffice mit deinem Zertifikat sendet.
---

# ELSTER einrichten

Haben übermittelt Voranmeldung, Jahreserklärungen und Nachrichten über ERiC, die offizielle Bibliothek der Steuerverwaltung, und holt darüber Bescheide aus dem ELSTER-Postfach. Ohne ERiC laufen Prüfen und Senden [simuliert](elster-abgabe.md#simulierter-modus). Welcher Weg zum Finanzamt ohne Hersteller-ID bleibt, steht in [Abgabe an ELSTER](elster-abgabe.md).

## Was du brauchst

| | Wofür | Woher | Dauer |
| --- | --- | --- | --- |
| **ERiC** | Bibliothek der Finanzverwaltung: prüft, verschlüsselt und überträgt | Haben lädt sie selbst, siehe [Schritte](#schritte) | Minuten |
| **Hersteller-ID** (fünf Ziffern) | Kennung der Software in jeder Übermittlung; ERiC verlangt sie schon fürs Prüfen | ELSTER-Entwicklerbereich, siehe [unten](#hersteller-id-beantragen) | Tage bis Wochen |
| **Zertifikatsdatei** (.pfx) und PIN | unterschreibt jede Übermittlung | ELSTER-Benutzerkonto mit der Anmeldeart „Zertifikatsdatei“, siehe [unten](#zertifikatsdatei-statt-elster-secure) | ein bis zwei Wochen (Brief) |

Bis Hersteller-ID und Zertifikat da sind, arbeitest du normal und gibst in Mein ELSTER ab ([Abgabe an ELSTER › Über Mein ELSTER](elster-abgabe.md#über-mein-elster)).

## Wenn die Steuerberatung die Meldungen abgibt

Gibt deine Steuerberatung Voranmeldung, Zusammenfassende Meldung und Erklärungen ab, brauchst du dafür in Haben weder ERiC noch ein Zertifikat. Wähle unter **Einstellungen › ELSTER** bei **Wer gibt die Meldungen ab?** „Meldungen gibt die Steuerberatung ab“, oder in den [Fragen zur Einrichtung](einrichtung.md#fragen-zur-einrichtung) direkt nach der Steuerberatung. Die Übersicht zeigt dann nicht mehr den Hinweis, dass Senden nicht eingerichtet ist, die Aufgabe „ELSTER-Zertifikat hinterlegen“ und die Zeile zum Zertifikat unter „Letzte Voranmeldungen“.

- Die Seiten zu den Steuern bleiben mit ihren Fristen. Was die Steuerberatung abgegeben hat, vermerkst du dort unter [Schon anders abgegeben?](elster-abgabe.md#abgabe-außerhalb-von-haben-vermerken).
- Ein hinterlegtes Zertifikat meldet die Übersicht weiter, bevor es abläuft.
- Bescheide aus dem ELSTER-Postfach holt Haben weiter nur mit ERiC, Hersteller-ID und Zertifikat ([Finanzamt](finanzamt.md#bescheide-aus-dem-elster-postfach)).
- Antwortest du in den Fragen zur Einrichtung bei der Steuerberatung „Nein“ oder „Weiß ich nicht“, zeigt die Übersicht die Hinweise wieder.

## Hersteller-ID beantragen

Du registrierst dich auf der [ELSTER-Entwicklerseite](https://www.elster.de/eportal/infoseite/entwickler) als Entwickler und beantragst dort die Hersteller-ID für dein Produkt. Den Antrag prüft das Bayerische Landesamt für Steuern, das ELSTER bundesweit koordiniert.

> [!IMPORTANT]
> Gib als Produktnamen **Haben-** und deinen Nachnamen an, etwa „Haben-Mustermann“, nicht nur „Haben“. Jedes Produkt braucht bei ELSTER einen eindeutigen Namen, und „Haben“ ist schon vergeben. So hat ELSTER es uns im November 2026 am Telefon gesagt; schriftlich liegt dazu nichts vor.

## Zertifikatsdatei statt ELSTER Secure

Haben unterschreibt über ERiC, und ERiC braucht eine Zertifikatsdatei mit PIN. Mit der App ELSTER Secure meldest du dich nur im Browser bei Mein ELSTER an; Programme wie Haben können sie nicht nutzen.

Ein ELSTER-Benutzerkonto hat genau eine Anmeldeart. Du legst deshalb ein zweites Konto an; dein bisheriges bleibt:

1. Auf elster.de **Benutzerkonto erstellen**, Anmeldeart **Zertifikatsdatei**, **Für mich** mit deiner Steuer-ID. Das persönliche Konto reicht auch für Umsatzsteuer und EÜR deines Einzelunternehmens.
2. Die Aktivierungs-ID kommt per E-Mail, der Aktivierungscode per Post.
3. Mit beiden das Konto aktivieren, die `.pfx`-Datei herunterladen und die PIN festlegen. Das Zertifikat gilt drei Jahre.

## Hersteller-ID: wer ist Hersteller?

Die Hersteller-ID gehört dem Softwarehersteller, nicht dem Steuerpflichtigen. Bei Haben ist jeder, der es betreibt, selbst Hersteller: Jede Installation trägt ihre eigene ID in `ELSTER_HERSTELLER_ID` ein, Haben bringt keine mit. Trag sie nur in `.env` bzw. `haben.env` ein, nicht ins Repository oder Image.

> [!WARNING]
> Betreibst du Haben mit deiner ID für andere oder gibst es verändert weiter, hast du Pflichten aus dem ERiC-Lizenzvertrag; bei Verstößen kann das Landesamt die ID sperren, dann sendet niemand mehr damit. Die Pflichten stehen unter [Für andere betreiben](installation-instanzen.md#für-andere-betreiben).

<a id="open-source-und-die-hersteller-id"></a>Eine gemeinsame ID für ein Open-Source-Projekt sieht ELSTER nicht vor; dass die Hersteller-ID an Produkt und Hersteller gebunden ist, kritisierte schon 2005 [netzpolitik.org](https://netzpolitik.org/2005/elster-in-der-kritik/).

<a id="warum-lexoffice-ohne-dein-zertifikat-sendet"></a>Cloud-Dienste wie Lexware Office senden in deinem Auftrag mit ihrem eigenen Zertifikat und müssen dafür jeden Auftraggeber identifizieren ([§ 87d AO](https://www.gesetze-im-internet.de/ao_1977/__87d.html)). Haben läuft auf deinem eigenen Server ohne Anbieter dazwischen: Du sendest selbst mit deinem eigenen Zertifikat.

## Schritte

1. **ERiC laden:** unter **Einstellungen › ELSTER › ERiC** den Nutzungsbedingungen zustimmen und **Herunterladen und einrichten** klicken. ERiC darf nicht weitergegeben werden und liegt deshalb weder im Repository noch im Image; Haben holt es direkt von der Finanzverwaltung (Linux x86_64).
2. **Oder von Hand:** das Paket z. B. nach `/opt/eric` entpacken (darin `lib/libericapi.so` und `lib/plugins/`) und `ERIC_HOME` setzen. Beides steht in [ERiC einbinden](installation-anbindungen.md#eric-einbinden).
3. **Hersteller-ID eintragen.** Die eigene Hersteller-ID ([siehe oben](#hersteller-id-beantragen)) als `ELSTER_HERSTELLER_ID` (fünf Ziffern) eintragen. Ohne eigene ID lehnt ERiC schon das Prüfen ab; Haben zeigt dann statt der Knöpfe einen Hinweis.
4. **Datenschutzhinweise bestätigen.** Unter **Einstellungen › ELSTER › ERiC** die Datenschutzhinweise der Finanzverwaltung lesen und bestätigen. Der ERiC-Lizenzvertrag verlangt das vor der ersten Nutzung; ohne Bestätigung lehnt Haben jeden Aufruf von ERiC ab. Die Bestätigung gilt für die Installation und steht im Änderungsprotokoll.
5. **Zertifikat hochladen.** Die `.pfx`-Datei aus deinem Konto mit Anmeldeart Zertifikatsdatei ([siehe oben](#zertifikatsdatei-statt-elster-secure)) unter **Einstellungen › ELSTER › ELSTER-Zertifikat** hochladen (höchstens 64 KB). Haben speichert die Datei verschlüsselt. Gibst du die PIN dazu an, liest Haben das Ablaufdatum aus der Datei und verwirft die PIN danach; ohne PIN oder wenn Haben die Datei damit nicht lesen kann, trägst du „Gültig bis“ selbst ein. Mit Datum warnt die Übersicht 30 Tage vor Ablauf. Ein neues Zertifikat ersetzt das alte.
6. **Formate prüfen.** Unter **Einstellungen › ELSTER › ERiC** lässt **Formate mit ERiC prüfen** ERiC die Nachrichten des Postfachs gegen seine Schemas prüfen, ohne etwas zu senden. Bemängelt ERiC etwas, melde die Meldungen bitte als Issue.
7. **Testen und senden** wie unter [Abgabe an ELSTER](elster-abgabe.md#direkt-aus-haben): erst **Nur prüfen**, dann eine Testübermittlung, dann echt.

Die PIN fragt Haben bei jeder Übermittlung ab. Nur für den automatischen Postfach-Abruf kannst du sie verschlüsselt speichern, siehe [Finanzamt](finanzamt.md#automatisch-abrufen).

Vor dem Senden prüft Haben die Firmendaten: Name, Anschrift, Bundesland und eine gültige Steuernummer müssen vorhanden sein.

> [!IMPORTANT]
> ERiC-Updates spielst du erst ein, wenn eine Testübermittlung damit geklappt hat.

## Welche ERiC-Version

Haben lädt vorgeschlagen ERiC 45.2.6.0, die neueste für Echtfälle freigegebene Version. Haben arbeitet mit ERiC 43 bis 45 und erkennt die Version selbst; eine andere trägst du ins Feld **Version** ein. Ist eine ältere Version eingerichtet, steht im Feld schon die vorgeschlagene, **Herunterladen und einrichten** hebt darauf.

| Was | ab ERiC |
| --- | --- |
| Voranmeldung, Dauerfristverlängerung und Sondervorauszahlung 2027, Lohnsteuer- und Kapitalertragsteuer-Anmeldung 2027, Anlage EÜR 2026 | 45.2 (45.1 nur mit Testmerker) |
| Sonstige Nachricht und Antrag auf Anpassung der Vorauszahlungen als Echtfall | 43.5 |
| E-Bilanz ohne rechtsformfremde Angaben | jede; ERiC prüft das ab 43.5 |
| Postfach | 43.4 |

Sonderzeichen im Firmennamen wie Gedankenstriche wandelt Haben für ELSTER um ([Finanzamt › Verlauf](finanzamt.md#verlauf)).

Beim nächsten Mindestversionswechsel sperrt ELSTER die Versionen 43 und 44 für den Versand (ERiC-Entwicklerhandbuch, Kap. 2.3); deshalb schlägt Haben 45.2 vor.

Wie du Voranmeldungen erstellst und was die Vorprüfung meldet, steht in [Umsatzsteuer](umsatzsteuer.md). Gibst du nicht monatlich ab, stellst du dort den [Voranmeldungszeitraum](umsatzsteuer.md#voranmeldungszeitraum) ein: vierteljährlich oder keine Voranmeldung, so wie es das Finanzamt festgelegt hat.
