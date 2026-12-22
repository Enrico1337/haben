---
title: "Erste Schritte: Konto, Firmendaten, Kontenrahmen"
description: >-
  Haben nach der Installation einrichten: Konto und Passkey, Firmendaten, Ist- oder Soll-
  Versteuerung, SKR03 oder SKR04, Rechnungsnummern und KI-Auslesung.
---

# Erste Schritte

Wie du Haben auf dem Server installierst, steht in [Installation](installation.md).

## Checkliste

In dieser Reihenfolge kommst du am schnellsten zu einer vollständigen Buchhaltung:

1. **Konto anlegen** und einen Passkey hinzufügen ([Konto anlegen](#konto-anlegen)).
2. **Fragen beantworten:** Rechtsform, Kleinunternehmer, Versteuerung, Voranmeldungszeitraum, Kontenrahmen und welche Bereiche du brauchst ([Fragen zur Einrichtung](#fragen-zur-einrichtung)).
3. **Firmendaten vervollständigen:** Name, Anschrift, Steuernummer, Bank ([Firmendaten](#firmendaten)).
4. **Umziehen,** wenn du aus Lexoffice kommst ([Umzug aus Lexoffice](lexoffice.md)). Der Abgleich zeigt dir die letzte Rechnungsnummer.
5. **Nächste Rechnungsnummer setzen** ([Rechnungsnummern](#rechnungsnummern)).
6. **Hersteller-ID und ELSTER-Zertifikat gleich jetzt beantragen:** Beides dauert Tage bis Wochen ([Was du brauchst](einrichtung-elster.md#was-du-brauchst)).
7. **ELSTER einrichten,** wenn beides da ist: ERiC laden, Hersteller-ID eintragen, Datenschutzhinweise bestätigen, Zertifikat hochladen, eine Voranmeldung mit „Nur prüfen“ und dann als Testübermittlung schicken ([Schritte](einrichtung-elster.md#schritte)).
8. **Anlage EÜR vorbereiten:** Art des Betriebs eintragen und die Einkunftsart prüfen ([Jahreserklärungen](jahreserklaerung.md)).
9. **Bank verbinden** (automatischer Abruf) oder ersten Kontoauszug importieren ([Bank](bank.md)).
10. Optional: **KI-Auslesung** für Belege einschalten, mit Claude oder einem Modell über eine OpenAI-kompatible Schnittstelle, selbst betrieben oder ein Cloud-Dienst wie OpenRouter ([KI-Auslesung](#ki-auslesung-von-belegen)).
11. Optional: deine **Steuerberatung** mit einem [eigenen Zugang](#zugang-für-die-steuerberatung) einladen.

> [!IMPORTANT]
> Rechtsform, Versteuerung, Kontenrahmen und Kleinunternehmerstatus legst du fest, bevor du die erste Rechnung festschreibst oder den ersten Beleg buchst. Die Rechtsform ist ab der ersten Buchung fest, ausgenommen der [Registerstatus eines Einzelunternehmens](#eingetragene-kaufleute-ek). Bei GmbH und UG ist auch der Kontenrahmen fest. Sobald es im laufenden Jahr Buchungen gibt, sperrt Haben die Umstellung bis zum nächsten Jahreswechsel (siehe [Sperren](#wann-sich-die-einstellungen-ändern-lassen)).

## Konto anlegen

> [!NOTE]
> Die folgenden Schritte gelten für den Standardmodus mit lokaler Anmeldung. Läuft Haben im SSO-Modus (`OIDC_ONLY=true`), zeigt `/setup` nur die Schaltfläche zum Einrichten über den Anbieter: Die erste Anmeldung eines Mitglieds der Inhaber-Gruppe richtet Haben ein, ohne Einrichtungscode, Passwort oder Passkey. Siehe [Single Sign-on mit OpenID Connect](installation-sso.md).

Den **Einrichtungscode** schreibt Haben beim Start ins Log, solange es noch kein Konto gibt, etwa `Einrichtungscode für https://haben.example.de/setup: K7QM-3XRP-W9TD`.

- Du findest ihn mit `docker compose logs app` bzw. `journalctl --user -u haben-app`. Hast du Haben nicht selbst installiert, fragst du die Person, die es getan hat.
- Nach jedem Neustart gibt es einen neuen Code; einen festen setzt du mit `HABEN_SETUP_CODE`.

Der Code gilt nur für dieses erste Konto, weitere Zugänge gibt es nur per Einladung.

1. **Konto anlegen:** Beim ersten Aufruf leitet Haben auf `/setup` weiter. Das erste Konto ist der **Inhaber** mit allen Rechten: Du gibst den Einrichtungscode, Name, E-Mail und ein Passwort mit mindestens 12 Zeichen ein und klickst „Konto anlegen“.
2. **Passkey hinzufügen:** Direkt danach bietet Haben einen Passkey an. Damit meldest du dich künftig ohne Passwort an, etwa mit Fingerabdruck, Gesichtserkennung oder einem Sicherheitsschlüssel. Das Passwort bleibt als Rückfallebene, bis du es abschaltest. Den Namen nimmt Haben aus Browser und Gerät, etwa „Safari auf iPhone“. Du kannst den Schritt mit „Später“ überspringen.
3. **Fragen beantworten:** Danach folgen die [Fragen zur Einrichtung](#fragen-zur-einrichtung).

### Anmelden und Passkeys verwalten

Auf der Anmeldeseite wählst du „Mit Passkey anmelden“. Über „Passwort verwenden“ meldest du dich mit E-Mail und Passwort an. Unterstützt der Browser Passkey-Autofill, schlägt er den Passkey dort auch direkt im Feld E-Mail vor.

Passkeys verwaltest du unter **Einstellungen › Sicherheit › Passkeys**: weitere hinzufügen (z. B. für Handy und Laptop), umbenennen oder alte nach einer Rückfrage entfernen.

- **Name:** Beim Hinzufügen fragt Haben nach einem Namen mit höchstens 60 Zeichen und schlägt Browser und Gerät vor; ältere Passkeys heißen „Haben“, bis du sie umbenennst. Der Name gilt nur in Haben: Im Schlüsselbund deines Systems (etwa iCloud oder Google Passwortmanager) steht beim Passkey die E-Mail deines Zugangs.
- **Domain:** Passkeys hängen an der Domain aus `BETTER_AUTH_URL`; bei einem Domainwechsel musst du sie neu anlegen und die alten entfernen.

### Nur mit Passkey anmelden

Meldest du dich nur noch mit Passkey an, schaltest du unter **Einstellungen › Sicherheit › Passkeys** mit **Nur mit Passkey anmelden** die Anmeldung mit Passwort für deinen Zugang ab. Solange sie offen ist, ist der Zugang nur so sicher wie das Passwort. Das geht erst, wenn

- du mindestens zwei Passkeys hast, damit dich ein verlorenes Gerät nicht aussperrt, und
- du gerade mit einem Passkey angemeldet bist, damit sicher einer an dieser Adresse geht; bist du mit Passwort angemeldet, führt **Abmelden und mit Passkey anmelden** über die Anmeldeseite zurück.

Solange sie abgeschaltet ist, lässt sich der vorletzte Passkey nicht entfernen.

- **Beim Abschalten** enden nach einer Rückfrage alle Sitzungen, und du meldest dich mit einem Passkey wieder an. **Passwort wieder zulassen** schaltet es zurück.
- **Kein Passkey mehr zur Hand:** Der Betreiber lässt das Passwort wieder zu ([Kein Passkey geht mehr](installation-probleme.md#kein-passkey-geht-mehr)); der Steuerberatung lässt du es unter **Zugänge** mit **Passwort zulassen** wieder zu oder schickst ihr einen [Link für ein neues Passwort](steuerberatung.md#neues-passwort).
- Ein- und Ausschalten stehen im Änderungsprotokoll.

### Passwort ändern

Unter **Einstellungen › Sicherheit › Passwort ändern** gibst du dein bisheriges Passwort ein und bestätigst das neue Passwort mit mindestens 12 Zeichen durch erneute Eingabe.

- Alle Sitzungen enden, auch die im aktuellen Browser und die per Passkey eröffneten. Danach kannst du dich mit dem neuen Passwort oder einem vorhandenen Passkey anmelden.
- Ist **Nur mit Passkey anmelden** eingeschaltet, geht der Wechsel trotzdem, das neue Passwort gilt aber erst, wenn du die Anmeldung mit Passwort unter Passkeys mit **Passwort wieder zulassen** wieder erlaubst.
- Im Änderungsprotokoll steht der Wechsel ohne Passwort oder Hash.

## Anmeldung mit Authenticator-App

Unter **Einstellungen › Sicherheit › Authenticator-App** kannst du deine Passwort-Anmeldung mit einem zusätzlichen sechsstelligen Code absichern, solange die Anmeldung mit Passwort für deinen Zugang offen ist. Mit Passkey meldest du dich weiterhin ohne zusätzlichen Code an. Für die Steuerberatung steht dieselbe Karte auf ihrer Startseite. Im SSO-Modus verwaltet der Anmeldedienst die zusätzlichen Faktoren.

1. **Authenticator einrichten** wählen und dein Passwort bestätigen.
2. Den QR-Code mit einer Authenticator-App scannen oder den Einrichtungsschlüssel von Hand eintragen.
3. Die zehn Wiederherstellungscodes herunterladen und sicher getrennt vom Gerät aufbewahren.
4. Das Aufbewahren bestätigen, den aktuellen App-Code eingeben und **Authenticator aktivieren** wählen. Erst damit wird der Schutz wirksam.

Die Aktivierung meldet alle Geräte ab. Verwende bei der erneuten Passwort-Anmeldung den nächsten Code deiner App: Ein bereits angenommener Code gilt nicht noch einmal. Ohne zusätzliche Aktivierung bleibt die Anmeldung wie bisher.

Verlierst du die App:

- **Wiederherstellungscode:** Wähle nach dem Passwort **Wiederherstellungscode verwenden**. Jeder dieser Codes gilt nur einmal.
- **Passkey:** Mit einem vorhandenen Passkey kannst du dich auch ohne App oder Wiederherstellungscode anmelden.
- **Nichts mehr da:** Ohne App, Wiederherstellungscode und nutzbaren Passkey gibt es keinen öffentlichen Rücksetzweg; der Betreiber kann Passwort und Authenticator-App offline auf dem Server zurücksetzen ([Kein Passkey geht mehr](installation-probleme.md#kein-passkey-geht-mehr)).

Angemeldet kannst du mit deinem Passwort neue Wiederherstellungscodes erzeugen; damit werden die alten ungültig. **Authenticator entfernen** verlangt ebenfalls dein Passwort und eine Rückfrage und meldet alle Geräte ab.

Nach zu vielen falschen Codes sperrt Haben die Prüfung kurz. Prüfe bei wiederholt abgewiesenen App-Codes die automatische Uhrzeit deines Geräts.

## Fragen zur Einrichtung

Nach dem ersten Konto stellt Haben ein paar Fragen in drei Schritten:

- **Dein Unternehmen:**
    - freiberuflich (Einkunftsart selbständige Arbeit), mit Gewerbe (Gewerbebetrieb), GbR mit EÜR, GmbH oder UG;
    - Kleinunternehmer; ohne Kleinunternehmer Ist- oder Soll-Versteuerung, ob du die Voranmeldung monatlich oder vierteljährlich abgibst und, wenn du vorher Kleinunternehmer warst, ab welchem Tag die [Regelbesteuerung](#wechsel-zur-regelbesteuerung) gilt; warst du vorher regelbesteuert, siehe [Wechsel zum Kleinunternehmer](#wechsel-zum-kleinunternehmer);
    - nur steuerfreie Umsätze ohne Vorsteuerabzug;
    - mit Steuerberatung deren Kontenrahmen und wer die Meldungen abgibt ([ELSTER-Hinweise ausblenden](einrichtung-elster.md#wenn-die-steuerberatung-die-meldungen-abgibt));
    - am Ende, ob du neu anfängst oder von einem anderen Programm wechselst; wer wechselt, findet dort den Weg zum Umzug unter Einstellungen › Import. Haben speichert diese Antwort nicht.
- **Verkauf:** ob du deine Rechnungen mit Haben schreibst und mahnst, Angebote schreibst, per Lastschrift einziehst, Artikel, Zeiteinträge und Textbausteine nutzt.
- **Ausgaben, Geld und Personal:** ob du feste Ausgaben wie Miete hast, Eingangsrechnungen per SEPA-Datei bezahlst, Pauschalen ansetzt (nicht in GbR, GmbH und UG), Anlagen oder Darlehen hast, Bargeld einnimmst und Angestellte hast.

Nach Kontakten, Finanzamt, Fristen, Auswertungen, Buchungen, Konten, Archiv und bei GmbH und UG den Ausschüttungen fragt Haben nicht, die braucht fast jede Buchhaltung; du blendest sie nur unter [Einstellungen › Bereiche](#bereiche-ausblenden) aus.

Die Antworten schreiben die [Firmendaten](#firmendaten) und den [Voranmeldungszeitraum](umsatzsteuer.md#voranmeldungszeitraum) ab Januar des laufenden Jahres, mit denselben [Sperren](#wann-sich-die-einstellungen-ändern-lassen) wie dort.

- **„Weiß ich nicht“** lässt die bisherige Angabe stehen (beim ersten Mal Einzelunternehmen, kein Kleinunternehmer).
- **„Später“** überspringt alles; bleiben Rechtsform oder Kleinunternehmer offen, erinnert die Übersicht daran.

Unter **Einstellungen › Bereiche** öffnet „Fragen erneut durchgehen“ die Fragen noch einmal mit den gespeicherten Antworten.

- Ändert sich dabei Rechtsform, Einkunftsart, Kleinunternehmer, Versteuerung, Voranmeldungszeitraum, Vorsteuerabzug oder Kontenrahmen, zeigt Haben die Änderungen vor dem Speichern.
- Passen nach einem Wechsel des Voranmeldungszeitraums Entwürfe von Voranmeldungen nicht mehr, nennt Haben sie danach; senden lassen sie sich nicht mehr.

### Bereiche ausblenden

Unter **Einstellungen › Bereiche** stehen die Menüpunkte in denselben Gruppen wie in der Navigation, darunter die Funktionen ohne Menüpunkt. Mit einem Haken blendest du jeden einzeln ein oder aus, mit dem Haken der Gruppe alle auf einmal; ist nur ein Teil ausgeblendet, steht er halb. Im Einrichtungsassistenten blendet „Nein“ die Menüpunkte der Frage aus, „Ja“ zeigt sie, „Weiß ich noch nicht“ lässt sie, wie sie sind.

- **Menüpunkte:** Haben nimmt sie aus Navigation und [Schnellsuche](suche.md). Einige nehmen Knöpfe an anderer Stelle mit:

    | Menüpunkt | Fällt auch weg |
    | --- | --- |
    | Auftragsbestätigungen | die Knöpfe zur Auftragsbestätigung am Angebot |
    | Lieferscheine | „Lieferschein anlegen“ an Auftragsbestätigung und Rechnung, und solange es noch keinen Lieferschein gibt, die Karte „Lieferscheine“ an Auftragsbestätigung, Rechnung und Angebot |
    | Artikel | die Rabatte auf Artikel am Kontakt |
    | Zeiteinträge | der Knopf „Zeiteinträge“ am Kontakt |
    | Textbausteine | der Link in den Firmendaten |
    | Dauerbelege | „Als Vorlage anlegen“ im Menü `⋯` am Beleg |
    | Kasse | „Barzahlung in der Kasse erfassen“ an der Rechnung |

- **Rechnungen schreiben:** Die Knöpfe zum Schreiben, Abrechnen und Kopieren entfallen. Wiederkehrende Rechnungen, Storno, Korrektur, Ersatzrechnung und das Hochladen von Ausgangsrechnungen bleiben verfügbar.
- **Mahnwesen:** Haben blendet den Reiter und die Einstiege zum Mahnen aus. Überfällige Rechnungen führen von der Übersicht zur Rechnungsliste.
- **ELSTER-Hinweise in der Übersicht:** dieselbe Auswahl wie „Meldungen gibt die Steuerberatung ab“ unter Einstellungen › ELSTER, siehe [ELSTER einrichten](einrichtung-elster.md#wenn-die-steuerberatung-die-meldungen-abgibt).

Daten, Buchungen, Auswertungen, Datentreffer der Schnellsuche, API und direkte Links bleiben verfügbar. Rechnungen, Belege, Bank, Umsatzsteuer, Jahreserklärung und mit Bilanz der Jahresabschluss stehen immer im Menü; in den Einstellungen sind sie ausgegraut. Das Menü der [Steuerberatung](steuerberatung.md) bleibt, wie es ist.

Darunter legt **Schnellsuche** fest, ob die [Schnellsuche](suche.md) auch Belege und Aufträge aus dem Archiv des Umzugs findet.

## Die Übersicht

**Zu erledigen** steht oben auf der Übersicht und zeigt die Aufgaben nach Dringlichkeit, Fristen der nächsten zwei Wochen zuerst. Sind es mehr als sechs, stehen die fünf dringendsten da, die übrigen hinter **n weitere**, ab 21 Aufgaben unter **Alle n Aufgaben** in einem eigenen Fenster. Überfälliges ist als „Überfällig seit … Tagen“ markiert; mehrere überfällige [Fristen](fristen.md) stehen als eine Aufgabe mit Link auf **Fristen**. Die Kennzahlen darunter erscheinen, sobald es Rechnungen, offene Posten, eine Zahllast oder einen Kontostand gibt.

Offene [Belege](belege.md) unter **Zu prüfen** stehen dort als „n Belege zu prüfen“ mit „Noch nicht gebucht“ und führen direkt zur Belegliste mit diesem Filter; gibt es keinen, fehlt der Eintrag.

Voranmeldungen für Zeiträume vor deinem ersten Buchungsmonat zeigt die Übersicht nicht als fällig. War dein Unternehmen damals schon tätig, bleiben sie trotzdem beim Finanzamt abzugeben (§ 18 Abs. 1 UStG).

## Zugang für die Steuerberatung

Deine Steuerberatung bekommt auf Wunsch einen eigenen Zugang, der nur lesen kann; die Einladung erzeugst du unter **Einstellungen › Sicherheit › Zugänge**, siehe [Zugang für die Steuerberatung](steuerberatung.md).

## Einstellungen und Darstellung

Die **Einstellungen** (unten links in der Navigation) sind in Bereiche geteilt: Die häufigen wie **Firma**, **Rechnungen**, **ELSTER**, **E-Mail**, **Bank** und **Sicherheit** stehen oben, Seltenes unter **Erweitert**. Links aus der App, etwa „Zertifikat hochladen“ in der Übersicht, führen direkt in den passenden Bereich. Jede Änderung an Firmendaten und Einstellungen steht im Änderungsprotokoll.

Unter **Darstellung** unten links wählst du den Modus **System**, Hell oder Dunkel. Gibt der Betreiber keine feste Farbe vor, kannst du auch zwischen Wald, Ozean, Pflaume und Graphit wählen. Die Wahl gilt für diesen Browser. Ein Link mit `?modus=`, etwa aus der Anwendung deines Betreibers, kann den Modus mitbringen und ändert dann diese Wahl. Rechnungen und PDFs bleiben in jeder Farbe gleich.

Darunter steht die **Version** von Haben, die auf dem Server läuft, verlinkt mit den Versionshinweisen auf GitHub. Nach einem Update siehst du dort, ob der neue Stand angekommen ist.

## Als App installieren

Haben lässt sich auf Handy und Rechner wie eine App installieren (Progressive Web App). Es öffnet sich dann in einem eigenen Fenster ohne Adressleiste und hat ein Symbol auf dem Startbildschirm bzw. im Startmenü.

| Gerät | So geht es |
| --- | --- |
| Rechner mit Chrome, Edge oder Brave | Haben öffnen, in der Adressleiste auf das Symbol **Installieren** klicken oder im Menü „App installieren“ wählen |
| Android | Haben in Chrome öffnen, im Menü **App installieren** bzw. „Zum Startbildschirm hinzufügen“ |
| Mac mit Safari (ab macOS 14) | Haben in Safari öffnen, **Ablage › Zum Dock hinzufügen**; Haben liegt dann als eigenes Programm im Dock |
| iPhone und iPad | Haben in Safari öffnen, **Teilen › Zum Home-Bildschirm** |

- **Kurzbefehle:** Die installierte App bringt **Beleg hochladen** und **Neue Rechnung** mit: am Handy lange auf das Symbol drücken, am Rechner mit der rechten Maustaste.
- **Teilen:** Unter Android steht Haben außerdem im **Teilen-Menü**: Ein PDF oder Foto aus einer anderen App teilst du direkt als Beleg ([Belege](belege.md)). Safari auf iPhone und iPad bietet das Teilen an Web-Apps nicht an; dort lädst du Belege in Haben hoch oder nimmst sie mit der Kamera auf.

Die App ist dieselbe Seite wie im Browser und speichert nichts auf dem Gerät zwischen. Sie braucht also eine Verbindung zu deinem Server, und die Anmeldung mit Passkey gilt auch dort. Installieren lässt sich Haben nur über HTTPS, wie es die [Installation](installation.md) einrichtet.

## Firmendaten

Unter **Einstellungen › Firma** hinterlegst du die Angaben, die auf Rechnungen und in der Voranmeldung stehen. Fehlt etwas für ELSTER, nennt das Formular oben die Felder; ein Klick auf eins springt hinein. Jedes Feld, das ELSTER braucht, trägt „Nötig für ELSTER“, solange es leer ist, auch Einkunftsart und Art des Betriebs für die Jahreserklärung. Die Seiten der Jahreserklärung und die E-Bilanz nennen fehlende Felder in einem Hinweis „In den Firmendaten fehlen …“. Sein Link führt direkt ins erste leere Feld.

Seltenes steht eingeklappt, mit dem Gesetzten in der Überschrift. Die Felder gehen auch zugeklappt mit, wenn du speicherst.

- **[Abweichende Postanschrift](#abweichende-postanschrift):** „c/o Musterbüro GmbH · Hafenweg 3 · 20457 Hamburg“
- **Handelsregister** (e.K.) bzw. **Handelsregister und Geschäftsführung** (GmbH und UG): etwa „HRB 12345 HB“
- **Privatanteile** (Einzelunternehmen und GbR): „Telefon 20 % · Internet 50 %“
- **Mahnwesen:** „Basiszinssatz 2,27 % · Gebühren 0 / 5,00 / 10,00 €“

| Feld | Wofür |
| --- | --- |
| Name | Absender auf Rechnungen, Datenlieferant in der Voranmeldung. Pflicht für beides. Steht auch oben in der Navigation, damit du bei [mehreren Instanzen](installation-instanzen.md) siehst, in welcher Firma du gerade bist |
| Art des Betriebs | z. B. „Softwareentwicklung“; für die Anlage EÜR, bei GmbH und UG als Gegenstand des Unternehmens für die Gewerbesteuererklärung, siehe [Jahreserklärungen](jahreserklaerung.md) |
| E-Mail | Absender auf Rechnungen. Pflicht zum Festschreiben einer Rechnung |
| Straße und Hausnummer, PLZ, Ort | Anschrift für ELSTER, Lohn und Bescheinigungen, auf den Belegen nur, wenn keine [abweichende Postanschrift](#abweichende-postanschrift) eingetragen ist. Pflicht; die PLZ hat fünf Ziffern. Ein „c/o …“ gehört in die abweichende Postanschrift, nicht hierher: Sonst steht er bei ELSTER in der Straße, oder Haben findet die Hausnummer nicht („In der Anschrift fehlt die Hausnummer“) |
| Bundesland | Das Land des Finanzamts. Nötig, um die Steuernummer ins ELSTER-Format umzurechnen. Pflicht für ELSTER. Bestimmt außerdem die Feiertage für die Fälligkeit von Rechnungen und Voranmeldungen. Gilt die Steuernummer nur in einem Land, setzt Haben es und sperrt das Feld |
| Steuernummer | Wie auf dem Bescheid (z. B. `201/123/12340`) oder 13-stellig wie in ELSTER. Haben setzt beim Tippen die Trennzeichen des Landes und schreibt eine 13-stellige Nummer so, wie sie auf dem Bescheid steht. Pflicht für ELSTER; für Rechnungen reicht Steuernummer oder USt-IdNr. |
| USt-IdNr. | Auf Rechnungen und im E-Rechnungs-XML. Haben schreibt sie wie das BZSt, `DE` und neun Ziffern ohne Leerzeichen, und setzt `DE` vor neun Ziffern. Die letzte Ziffer ist eine Prüfziffer ([Konstruktionsregeln der UID](https://www.bmf.gv.at/dam/jcr:d6794f8f-d321-43df-9840-1a841f9bf5dc/BMF_UID_Konstruktionsregeln_Stand_November%202020.pdf), DE); stimmt sie nicht, steht der Fehler unter dem Feld, sobald du es verlässt, und Speichern geht erst danach. Eine gespeicherte Nummer, die nicht passt, hält das Speichern anderer Felder nicht auf; das gilt auch für die Steuernummer |
| WEEE-Reg.-Nr. | Optional, für alle Rechtsformen: die Registrierungsnummer bei der Stiftung ear ([§ 6 ElektroG](https://www.gesetze-im-internet.de/elektrog_2015/__6.html), z. B. `DE 12345678`), nötig, wenn du Elektrogeräte in Verkehr bringst. Steht im Fuß der Belege und in der E-Rechnung, siehe [Fußzeile](beleggestaltung.md#fußzeile). Festgeschriebene Rechnungen behalten ihren Stand; leer = nichts davon |
| Finanzamt | Name des Finanzamts, steht auf der [Lohnsteuerbescheinigung](lohn.md#lohnsteuerbescheinigung). Haben trägt ihn aus der Steuernummer ein, im Wortlaut der Finanzamtsliste von ELSTER, und sperrt das Feld; von Hand nur, solange Haben die Steuernummer keinem Finanzamt zuordnen kann. Das Empfänger-Finanzamt der Voranmeldung leitet Haben aus der Steuernummer ab |
| Telefon | Auf der Rechnung; für XRechnung Pflicht; mit dem [Antrag auf Anpassung der Vorauszahlungen](finanzamt.md#vorauszahlungen-herabsetzen) an das Finanzamt für Rückfragen |
| Bank, IBAN, BIC | Zahlungsangaben auf der Rechnung. Die IBAN ist Pflicht zum Festschreiben; deutsche IBANen stehen beim Tippen gleich in Vierergruppen, das Feld nimmt nach dem Ländercode nur Ziffern und höchstens die zweiundzwanzig Zeichen einer deutschen IBAN an, und Haben prüft Form und Prüfziffer (ISO 13616) beim Speichern. Weitere Konten für einzelne Rechnungen oder Kunden: [Zahlungskonto](rechnungen-zahlung.md#zahlungskonto) |
| Kontoinhaber | Nur nötig, wenn das Konto nicht auf den Firmennamen läuft. Steht im GiroCode, in der Fußzeile und in der E-Rechnung (BT-85); leer = Firmenname. Höchstens 70 Zeichen, siehe [GiroCode](rechnungen-zahlung.md#girocode) |
| Gläubiger-ID | Nur für [SEPA-Lastschriften](kontakte.md#sepa-lastschriftmandate) nötig. Die Bundesbank vergibt sie auf Antrag; 18 Stellen wie `DE98ZZZ09999999999` |
| Rechtsform | Einzelunternehmen, e.K., GbR (mit EÜR), GmbH oder UG (haftungsbeschränkt), siehe [unten](#rechtsform-einzelunternehmen-gmbh-oder-ug) |
| Einkunftsart | Im Einzelunternehmen und in der GbR: selbständige Arbeit oder Gewerbebetrieb; bei e.K. Gewerbebetrieb. Für die Anlage EÜR, siehe [Jahreserklärungen](jahreserklaerung.md) |
| Sitz bzw. Handelsniederlassung, Registergericht, Registernummer | Bei e.K. siehe [eingetragene Kaufleute](#eingetragene-kaufleute-ek). Bei GmbH und UG im Abschnitt **Handelsregister und Geschäftsführung**: wie im Registerauszug, etwa „Amtsgericht Bremen“ und „HRB 12345 HB“. Sie gehören in den Jahresabschluss (§ 264 Abs. 1a HGB), stehen auf der [Bilanz zur Hinterlegung](gmbh-abschluss.md#hinterlegung-beim-unternehmensregister-gmbh-und-ug) und auf jedem Geschäftsbrief (siehe [Pflichtangaben einer GmbH oder UG](rechnungen.md#pflichtangaben-einer-gmbh-oder-ug)). Sitz laut Gesellschaftsvertrag; leer = Ort der Anschrift |
| Geschäftsführer | Nur GmbH und UG: alle Geschäftsführer, einer je Zeile, mit Familiennamen und mindestens einem ausgeschriebenen Vornamen, etwa „Erika Mustermann“ (§ 35a Abs. 1 GmbHG). Stehen im Fuß von Rechnung, Angebot, Mahnung und Lieferschein und unter E-Mails an Kunden |
| Vorsitz des Aufsichtsrats | Nur, wenn die Gesellschaft einen Aufsichtsrat mit Vorsitz gebildet hat; sonst leer lassen |
| Kontenrahmen | SKR03 oder SKR04, siehe unten |
| Standard-Zahlungsziel in Tagen | Vorgabe für neue Rechnungen (0 bis 120 Tage) |
| Skonto | Vorgabe für neue Rechnungen, bis zu drei Stufen aus Satz und Frist in Tagen, z. B. 2 % in 10 Tagen; am Kunden und in der Rechnung änderbar (siehe [Skonto](rechnungen-zahlung.md#skonto)) |
| Standardformat für Rechnungen | ZUGFeRD (PDF mit eingebettetem XML), XRechnung (CII) oder XRechnung (UBL). Vorgabe für neue Rechnungen |
| Zahlungssatz auf Rechnungen, Schlusssatz auf Angeboten | Eigener Satz unter der Summe, etwa in der Du-Form, mit den [Platzhaltern](rechnungen-texte.md#platzhalter) von Kopf- und Fußtext (`{faellig}`, `{gueltig}`); leer = Vorgabe. Nur auf Belegen in Deutsch, siehe [Fälligkeit](rechnungen-zahlung.md#fälligkeit) |
| Standard-Texte | Kopf- und Fußtext neuer Rechnungen und Angebote, Einleitung und Schluss von Mahnungen je Stufe und die Texte von Auftragsbestätigung und Lieferschein legst du als [Standard-Textbaustein](rechnungen-texte.md#standard-je-belegart) unter **Textbausteine** fest, etwa eine Anrede oder „Für die erbrachten Leistungen berechne ich Ihnen:“. Bei [sichtbaren Textbausteinen](#bereiche-ausblenden) verweisen die Firmendaten dorthin. |
| Versteuerung | Ist oder Soll, siehe unten |
| Kleinunternehmer nach § 19 UStG | Haken setzen, wenn du die Kleinunternehmerregelung nutzt, siehe unten |
| Gründungsdatum | Datum der tatsächlichen Aufnahme deiner unternehmerischen Tätigkeit, siehe [Kleinunternehmer](#kleinunternehmer) und [Sondervorauszahlung](umsatzsteuer.md#dauerfristverlängerung). War eine GmbH oder UG als Vorgesellschaft schon ab der Beurkundung nach außen tätig, der Tag der Beurkundung: Ab dann ist die Vorgesellschaft steuerpflichtig (H 1.1 KStH, Beginn der Steuerpflicht) |
| Beginn des Wirtschaftsjahres | Nur GmbH und UG: erster Monat des Wirtschaftsjahres, Vorgabe Januar; nur vor der ersten Buchung wählbar, siehe [Wirtschaftsjahr](#rechtsform-einzelunternehmen-gmbh-oder-ug) |
| Ohne Vorsteuerabzug (steuerfreie Umsätze nach § 4 UStG) | Haken nur, wenn alle Umsätze den Vorsteuerabzug ausschließen, siehe unten |

Fehlt einer GmbH oder UG etwas davon, zeigt das Formular im Abschnitt **Handelsregister und Geschäftsführung** „Für Rechnungen und Geschäftsbriefe fehlt noch (§ 35a GmbHG): …“, etwa „Geschäftsführer fehlt“ oder bei „E. Mustermann“ den fehlenden ausgeschriebenen Vornamen.

Haben prüft die Steuernummer wie ELSTER ([Prüfung der Steuer- und Steueridentifikationsnummer](https://download.elster.de/download/schnittstellen/Pruefung_der_Steuer_und_Steueridentifikatsnummer.pdf)): die Länge je Bundesland, ob es das Finanzamt gibt, und die Prüfziffer, die letzte Ziffer. Stimmt etwas nicht, steht der Fehler unter dem Feld, sobald du es verlässt, und Speichern geht erst danach. Passt eine Nummer wie auf dem Bescheid nur zu einem Finanzamt in einem anderen als dem gewählten Bundesland, nennt der Fehler es; bei einer 13-stelligen stellt Haben das Bundesland um. Passt sie in mehreren Ländern, etwa die Testnummer `198/815/08152` in Bayern, Sachsen-Anhalt und Thüringen, wählst du das Bundesland selbst.

Mehr zu den Pflichtangaben auf Rechnungen steht in [Rechnungen](rechnungen.md).

### Abweichende Postanschrift

Unter **Einstellungen › Firma**, eingeklappt unter der Anschrift, trägst du eine Postanschrift für Rechnung, Angebot, Auftragsbestätigung, Lieferschein und Mahnung ein, etwa „c/o“ bei einem Dienstleister oder ein Postfach.

- **Felder:** Adresszusatz, Straße und Hausnummer oder Postfach, PLZ und Ort, in der Reihenfolge der Absenderzeile. Darunter steht, wie die Absenderzeile damit aussieht.
- **Zulässig:** Für die Rechnung reicht jede Anschrift, unter der du per Post erreichbar bist, auch ein Postfach oder eine c/o-Anschrift (Abschnitt 14.5 Abs. 2 UStAE zu [§ 14 Abs. 4 Satz 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)).
- **Wo sie steht:** in Absenderzeile und Fußzeile der Belege und in der E-Rechnung, der Zusatz dort als zweite Zeile der Anschrift (BT-36). ELSTER, Lohn und Bescheinigungen nehmen immer die Anschrift oben.
- **Nur vollständig:** Straße, PLZ und Ort gehen nur zusammen; bleiben sie leer, steht die Anschrift oben auf den Belegen, ein Zusatz trotzdem.

Festgeschriebene Rechnungen, [Auftragsbestätigungen](angebote.md#auftragsbestätigung-und-lieferschein) und [Lieferscheine](angebote.md#lieferscheine) behalten die Anschrift vom Festschreiben; Mahnung und die Auftragsbestätigung auf Abruf am Angebot nehmen die aktuelle ([Festgeschriebene Rechnungen bleiben, wie sie sind](rechnungen.md#pflichtangaben-einer-gmbh-oder-ug)).

### Zeichen in der Navigation

Unter **Einstellungen › Firma › Zeichen in der Navigation** wählst du, woran du die Firma oben links in der Navigation erkennst, vor allem bei [mehreren Firmen als eigene Instanzen](installation-instanzen.md): das „H“ in der Farbe des Themes, das „H“ in eigener Farbe (`#RRGGBB`) oder das [Logo](beleggestaltung.md#logo) der Belege, am besten ein quadratisches Bildzeichen. Bei einer [eigenen Marke der Instanz](installation-instanzen.md#eigene-marke) ersetzt diese das „H“ in der Farbe des Themes. Ein selbst gewähltes Zeichen gilt für alle Zugänge der Instanz.

Nach dem [Abgleich](installation-instanzen.md#firmenportal-regelmäßig-abgleichen) zeigt das Firmenportal das Logo oder den Anfangsbuchstaben der Firma in der gewählten Farbe.

## Persönliche Angaben

Unter **Einstellungen › Persönliche Angaben** stehen die Angaben zu dir als Person, die ELSTER für manche Vorgänge braucht: Anrede, steuerliche Identifikationsnummer (Steuer-ID), Vor- und Nachname und Geburtsdatum.

Gebraucht werden sie für Nachrichten, Postfach und [Bankverbindung ändern](finanzamt.md#bankverbindung-ändern); bei der GbR sind es die Angaben einer Ansprechperson. Im Einzelunternehmen braucht sie auch die [Erweiterung](elster-mit-erweiterung.md#einkommensteuer).

- **Steuer-ID:** Haben prüft die Prüfziffer.
- **Keine Vorauszahlungen:** Im Einzelunternehmen erscheint darunter, sobald die Angaben stehen, das Kästchen „Keine Einkommensteuer-Vorauszahlungen festgesetzt“. Wer keine zahlt, schaltet damit die Quartalshinweise im [Fristenkalender](fristen.md) ab; unter Finanzamt › [Vorauszahlungen herabsetzen](finanzamt.md#vorauszahlungen-herabsetzen) steht dann ein Hinweis.

<a id="rechtsform-einzelunternehmen-gmbh-oder-ug"></a>

## Rechtsform: Einzelunternehmen, e.K., GbR, GmbH oder UG

Die Rechtsform bestimmt, wohin Geld zwischen dem Unternehmen und dir gebucht wird und welche Erklärungen Haben anbietet.

| | Einzelunternehmen und e.K. | GbR (mit EÜR) | GmbH, UG (haftungsbeschränkt) |
| --- | --- | --- | --- |
| Geld vom und an den Inhaber | Privateinlage und Privatentnahme | Privateinlage und Privatentnahme mit dem Gesellschafter | Gesellschafter-Verrechnungskonto: SKR03 0730, SKR04 3510 „Verbindlichkeiten gegenüber Gesellschaftern“, für beide Richtungen |
| Beleg aus eigenem Geld bezahlt | „Privat bezahlt (Privateinlage)“ | „Privat bezahlt (Privateinlage)“, mit Gesellschafter | „Vom Gesellschafter ausgelegt (Verrechnungskonto)“ |
| Bank ohne Rechnung oder Beleg | „Privat (Entnahme oder Einlage)“ | „Privat (Entnahme oder Einlage)“ mit Gesellschafter | „Gesellschafter (Verrechnungskonto)“ |
| Kasse | „Einlage“ und „Entnahme“ | „Einlage“ und „Entnahme“ mit Gesellschafter | „Vom Gesellschafter“ und „An den Gesellschafter“ |
| Privatanteile, Privatnutzung von Firmenwagen und Fahrrädern | ja | ja | nein |
| [Pauschalen](pauschalen.md), Spende | ja | nein | nein |
| Anlage EÜR | bis zum Bilanzbeginn | ja, Abgabe in Mein ELSTER | nein |
| [Feststellung](jahreserklaerung.md#feststellung-für-die-gbr): Gewinnanteile je Gesellschafter | nein | ja | nein |
| [Gewinn für die Einkommensteuer](jahreserklaerung.md#für-die-einkommensteuer), [Herabsetzung der Einkommensteuer-Vorauszahlungen](finanzamt.md#vorauszahlungen-herabsetzen) | ja | nein | nein |
| [Gesellschafter-Geschäftsführer](lohn.md#was-haben-abrechnet) im Lohn | nein | nein | ja |
| Voranmeldung, Umsatzsteuererklärung, DATEV-Export | ja | ja | ja |
| [Manuelle und freie Buchungen](buchhaltung.md#manuelle-und-freie-buchungen) | ja | ja | ja |
| Saldenvortrag, Eröffnungsbuchung | [ab Bilanzbeginn](einzelunternehmen-bilanz.md#kapital-und-saldenvortrag), vorher ohne Vortrag | nein | [ja](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug) |
| Jahresabschluss: Bilanz und GuV (Entwurf), Jahr abschließen | [ab Bilanzbeginn](einzelunternehmen-bilanz.md#jahresabschluss) | nein | [ja](gmbh-abschluss.md#jahresabschluss-gmbh-und-ug) |
| [Körperschaft- und Gewerbesteuer](gmbh-abschluss.md#körperschaft--und-gewerbesteuer-gmbh-und-ug) rechnen, Rückstellungen buchen | nein | nein | ja |
| [Körperschaft- und Gewerbesteuererklärung](jahreserklaerung.md#körperschaft--und-gewerbesteuererklärung-gmbh-und-ug) an das Finanzamt | nein | nein | ja |
| E-Bilanz an das Finanzamt | [ab Bilanzbeginn](einzelunternehmen-bilanz.md#e-bilanz) | nein | [ja](gmbh-abschluss.md#e-bilanz-gmbh-und-ug) |
| [Gewinnausschüttung](gmbh-abschluss.md#gewinnausschüttung-gmbh-und-ug) mit Kapitalertragsteuer-Anmeldung | nein | nein | ja |

**Wirtschaftsjahr.** Eine GmbH oder UG kann ein Wirtschaftsjahr haben, das nicht am 1. Januar beginnt (§ 4a Abs. 1 Satz 2 Nr. 2 EStG, § 7 Abs. 4 KStG):

- **Beginn:** Den ersten Monat wählst du in den Firmendaten unter **Beginn des Wirtschaftsjahres**, vor der ersten Buchung; danach ist er fest.
- **Name:** Das Jahr heißt nach dem Kalenderjahr, in dem es endet: 01.10.2025 bis 30.09.2026 ist 2026, auf den Seiten „2025/26“.
- **Im Wirtschaftsjahr** rechnen Abschluss, Saldenliste, BWA, Anlagen, Körperschaft- und Gewerbesteuer, E-Bilanz und DATEV-Export. **Beim Kalenderjahr** bleiben Umsatzsteuer (§ 16 Abs. 1 Satz 2 UStG), Lohn, Nummernkreise und Jahresarchiv.
- **Erstes Jahr:** Wird die Firma im Laufe eines Wirtschaftsjahres gegründet, beginnt das erste am **Gründungsdatum** (Rumpfwirtschaftsjahr, § 8b Satz 2 Nr. 1 EStDV). Gegründet am 15.03.2026, Beginn Oktober, läuft 2026 vom 15.03. bis 30.09.2026 und heißt auf den Seiten „2026“. Körperschaftsteuererklärung und E-Bilanz nennen diesen Zeitraum, die E-Bilanz für 2027 ihn als Vorjahr.
- **Ein Gründungsdatum, zwei Stellen:** Die Seiten nehmen das Gründungsdatum der Firmendaten, Körperschaftsteuererklärung und E-Bilanz das aus den [Angaben zu den Erklärungen](jahreserklaerung.md#körperschaft--und-gewerbesteuererklärung-gmbh-und-ug) (Feld **Gegründet am**). Änderst du es an einer Stelle, ändere es auch an der anderen, sonst nennen Seiten und Erklärungen verschiedene Zeiträume.

> [!WARNING]
> Eine spätere Umstellung auf ein vom Kalenderjahr abweichendes Wirtschaftsjahr braucht das Einvernehmen mit dem Finanzamt (§ 4a Abs. 1 Satz 2 Nr. 2 Satz 2 EStG, § 7 Abs. 4 Satz 3 KStG); Haben kann sie noch nicht. Für Land- und Forstwirte (Wirtschaftsjahr 1.7. bis 30.6., § 4a Abs. 1 Satz 2 Nr. 1 EStG) und für Einzelunternehmen, e.K. oder GbR mit abweichendem Wirtschaftsjahr (Nr. 2) passt Haben nicht: Jahresabschluss, Steuern und DATEV-Export rechnen bei ihnen im Kalenderjahr und wären dann falsch.

Die Rechtsform lässt sich nur vor der ersten Buchung festlegen ([Sperren](#wann-sich-die-einstellungen-ändern-lassen)), ausgenommen der Wechsel Einzelunternehmen ↔ e.K.: Ein Wechsel des Rechtsträgers braucht eine eigene Buchhaltung.

### Gewinnermittlung: EÜR oder Bilanz

Einzelunternehmen und e.K. beginnen mit EÜR. Unter **Einstellungen › Firma › Gewinnermittlung › Bilanzbeginn vorbereiten** kannst du zum 1. Januar eines Jahres auf Bilanz umstellen oder mit geprüften Anfangssalden einsteigen. Die Anleitung [Bilanzierung im Einzelunternehmen](einzelunternehmen-bilanz.md) beschreibt Eröffnungsentwurf, Übergangsrechnung, Saldenvortrag, Jahresabschluss und E-Bilanz.

### Eingetragene Kaufleute (e.K.)

1. Unter **Firmendaten › Steuern › Rechtsform** „Eingetragene Kaufleute (e.K.)“ wählen.
2. Im Abschnitt **Unternehmen** die vollständige **Firma laut Handelsregister** einschließlich `e.K.`, `e.Kfm.` oder `e.Kfr.` eintragen; Haben verändert den Wortlaut nicht ([§ 19 HGB](https://www.gesetze-im-internet.de/hgb/__19.html)).
3. Unter **Handelsregister** Ort der Handelsniederlassung, Registergericht und HRA-Nummer angeben. Ein leerer Ort der Handelsniederlassung verwendet den Ort der Anschrift.

Außerdem gilt für e.K.:

- **Auf Belegen:** Die Angaben erscheinen automatisch auf neuen Rechnungen, Angeboten, Auftragsbestätigungen, Lieferscheinen und Mahnungen sowie in Geschäfts-E-Mails ([§ 37a HGB](https://www.gesetze-im-internet.de/hgb/__37a.html)). Es gibt keine Geschäftsführungs- oder Aufsichtsratsangaben. Bereits erzeugte Belege und ihre PDFs bleiben unverändert; neue Briefe zu älteren Belegen verwenden die heutigen Firmendaten.
- **Umstellen:** Ein bestehendes Einzelunternehmen lässt sich auch nach der ersten Buchung auf e.K. umstellen und nach Löschung der Eintragung zurückstellen: Es bleibt derselbe Rechtsträger mit denselben Privatkonten und Buchungen. Andere Rechtsformwechsel und die Sperren für Kontenrahmen und Versteuerung bleiben bestehen.
- **Gewinnermittlung:** EÜR nur bei erfüllten Voraussetzungen nach [§ 4 Abs. 3 EStG](https://www.gesetze-im-internet.de/estg/__4.html); andernfalls den [Bilanzbeginn](#gewinnermittlung-eür-oder-bilanz) vorbereiten. Handelsrechtliche Befreiung und steuerliche Buchführungspflicht sind getrennt zu prüfen ([§ 241a HGB](https://www.gesetze-im-internet.de/hgb/__241a.html), [§ 141 AO](https://www.gesetze-im-internet.de/ao_1977/__141.html)).

### GbR, GmbH und UG

- **GbR:** Eine GbR mit EÜR ermittelt Gewinn und Umsatzsteuer auf Ebene der Gesellschaft. Gesellschafter, Gewinnanteile und was Haben für die GbR nicht abbildet, stehen unter [Jahreserklärung › Feststellung](jahreserklaerung.md#feststellung-für-die-gbr).
- **GmbH und UG:** Eine Kapitalgesellschaft hat kein Privat: Was der Gesellschafter für sie auslegt oder von ihr bekommt, läuft über das Verrechnungskonto, und Privatanteile oder Pauschalen bucht Haben bei ihr nicht. Erstattet die GmbH dir Reisekosten, lädst du die Abrechnung als Beleg hoch und wählst „Vom Gesellschafter ausgelegt“. Den Ablauf eines Jahres und was Haben für GmbH und UG nicht macht, zeigt [GmbH und UG](gmbh.md).

> [!IMPORTANT]
> Das Gesellschafter-Verrechnungskonto ist das Sammelkonto „Verbindlichkeiten gegenüber Gesellschaftern“ aus dem DATEV-Kontenrahmen. Im Abschluss steht sein Saldo je nach Seite unter den Verbindlichkeiten oder Forderungen, jeweils mit dem Vermerk „gegenüber Gesellschaftern“ (§ 42 Abs. 3 GmbHG); welcher Teil länger als ein Jahr läuft, bestätigst du beim [Jahresabschluss](gmbh-abschluss.md#vermerke-unter-der-bilanz). Stimme die Kontenzuordnung, besonders die Aufwandskonten der Belegkategorien, vor dem Echtbetrieb mit der Steuerberatung ab.

## Versteuerung: Ist oder Soll

Die Einstellung bestimmt, wann die Umsatzsteuer aus deinen Rechnungen in der Voranmeldung landet.

| | Ist (nach vereinnahmten Entgelten) | Soll (nach vereinbarten Entgelten) |
| --- | --- | --- |
| Buchung beim Festschreiben | Forderung an Erlöse und „Umsatzsteuer nicht fällig“ | Forderung an Erlöse und Umsatzsteuer |
| Umsatzsteuer in der Voranmeldung | im Monat des zugeordneten Zahlungseingangs, bei Teilzahlungen anteilig | im Monat des Rechnungsdatums |
| Zahlungseingang im Bankabgleich | bucht den Steueranteil von „nicht fällig“ auf „Umsatzsteuer“ um | nur Bank an Forderungen |

- **Vorsteuer:** Die Vorsteuer aus Belegen zählt in beiden Fällen nach Belegdatum, § 13b und innergemeinschaftlicher Erwerb im Monat der Entstehung ([§ 13b als Leistungsempfänger](umsatzsteuer.md#-13b-als-leistungsempfänger)).
- **Bankabgleich bei Ist:** Bei Ist-Versteuerung ist der Bankabgleich Pflicht: Ein nicht zugeordneter Zahlungseingang fehlt sonst in der Voranmeldung, und die Vorprüfung warnt davor.
- **Wirkung:** Die Einstellung wirkt auf alles, was danach gebucht wird. Bereits festgeschriebene Rechnungen behalten ihre Buchung.
- **Umstellen:** nur, solange es im laufenden Jahr keine Buchungen und keine offenen Rechnungen gibt (siehe [unten](#wann-sich-die-einstellungen-ändern-lassen)).
- **Erlaubnis:** Ob du Ist-Versteuerung nutzen darfst, entscheidet das Finanzamt; das klärst du mit deiner Steuerberatung.

Details zur Berechnung stehen in [Umsatzsteuer](umsatzsteuer.md).

## Kontenrahmen: SKR03 oder SKR04

Der Kontenrahmen legt fest, auf welche Kontonummern Haben bucht. Wähle denselben wie in Lexoffice oder bei deiner Steuerberatung.

- **Wirkung:** auf alle Buchungen (Rechnungen, Belege, Zahlungen) und auf die Kontonamen im Journal. Jede Buchung speichert den Kontenrahmen, mit dem sie erstellt wurde; ein späterer Wechsel ändert bestehende Buchungen nicht.
- **Wechsel:** nur zum Jahresbeginn, bevor im neuen Jahr gebucht wird.
- **GmbH und UG:** Der Kontenrahmen ist ab der ersten Buchung fest: Die Bestandskonten tragen ihre Salden vor, und im neuen Kontenrahmen kämen die Vorträge nicht an. Einen Wechsel stellt die Steuerberatung mit einer neuen Eröffnungsbilanz um. Bei abweichendem Wirtschaftsjahr ist der Kontenrahmen auch vor der ersten Buchung fest: Ein Wechsel ginge nur zum Beginn eines Wirtschaftsjahres, und den kann Haben noch nicht. Vor der ersten Buchung stellst du dafür erst den Beginn auf Januar.

Einige Beispiele:

| Konto | SKR03 | SKR04 |
| --- | --- | --- |
| Forderungen | 1400 | 1200 |
| Erlöse 19 % | 8400 | 4400 |
| Umsatzsteuer nicht fällig 19 % | 1766 | 3816 |
| Vorsteuer 19 % | 1576 | 1406 |
| Verbindlichkeiten | 1600 | 3300 |
| Bank (Bankkonten ohne eigenes [Sachkonto](bank.md#sachkonto)) | 1200 | 1800 |

Die vollständige Zuordnung, auch die Aufwandskonten der Belegkategorien, steht in [Buchhaltung](buchhaltung.md); stimme sie vor dem Echtbetrieb mit der Steuerberatung ab.

## Kleinunternehmer

Nutzt du die Kleinunternehmerregelung nach § 19 UStG, setzt du unter **Einstellungen › Firma** den Haken **Kleinunternehmer nach § 19 UStG**. Dann gilt:

| Bereich | Wirkung |
| --- | --- |
| Rechnungen | Vorgabe ist „Kleinunternehmer, ohne Umsatzsteuer“ mit 0 % und dem entsprechenden Hinweis. Eigene Steuerbefreiungen nach § 4 Nr. 14 Buchst. a oder Nr. 21 und bestätigte Auslandsleistungen lassen sich gesondert zuordnen. Dieselbe Auswahl gilt für Angebote und wiederkehrende Rechnungen, nicht für eine Rechnung über eine Leistung aus einem Jahr vor dem [Wechsel](#wechsel-zum-kleinunternehmer). Siehe [Rechnungen](rechnungen.md#umsatzsteuer-auf-der-rechnung). |
| Belege | Gebucht ohne Vorsteuerabzug: der Bruttobetrag geht auf das Aufwandskonto. Siehe [Belege](belege.md#ohne-vorsteuerabzug). |
| Voranmeldung | Die Seite weist darauf hin, dass du in der Regel keine Voranmeldung abgibst; wann doch, steht unter [Umsatzsteuer-Voranmeldung](umsatzsteuer.md#voraussetzungen). |
| Übersicht | Die Aufgaben „Voranmeldung senden“, zum ELSTER-Zertifikat und zu den Firmendaten für ELSTER entfallen. |
| EÜR | Die Einnahmen stehen in der Zeile „Betriebseinnahmen als umsatzsteuerlicher Kleinunternehmer“. |

### Grenzen

Trage in den **Firmendaten** unter **Unternehmen** das **Gründungsdatum** ein. Danach richtet sich die Grenze ([§ 19 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html), [BMF-Schreiben vom 18. März 2025, Abschnitt 19.1](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-03-18-sonderregelung-kleinunternehmer.pdf?__blob=publicationFile&v=3)):

| Jahr | Grenze | Warnung in der Übersicht ab |
| --- | --- | --- |
| Gründungsjahr | 25.000 € | 20.000 € (80 %) |
| danach, wenn der Gesamtumsatz im Vorjahr höchstens 25.000 € betrug | 100.000 € im laufenden Jahr | 80.000 € (80 %) |
| ohne Gründungsdatum | Haben rechnet mit 100.000 € für das laufende Jahr | 80.000 € (80 %) |

Ab 20.000 € weist die **Übersicht** auch auf die 25.000-€-Grenze für das Folgejahr hin. Liegt der erfasste Vorjahresumsatz über 25.000 €, erscheint ein Hinweis für das laufende Jahr. Er verlinkt die Firmendaten für den [Wechsel zur Regelbesteuerung](#wechsel-zur-regelbesteuerung).

Was zum Gesamtumsatz zählt ([§ 19 Abs. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html)), steht unter [Gesamtumsatz nach § 19 UStG](auswertungen.md#gesamtumsatz-nach--19-ustg). Einen Anlagenverkauf lässt Haben nur weg, wenn die Rechnung **Verkauf aus dem Anlagevermögen: Ja** trägt, auch bei der Rückfrage zur Grenze; bei einer normalen Rechnung prüfe den Betrag selbst.

- **Grenze überschritten:** Überschreitest du die laufende Grenze, unterliegt bereits der Umsatz, der sie überschreitet, in voller Höhe der Regelbesteuerung. Lag dein Gesamtumsatz im Vorjahr über 25.000 €, entfällt die Befreiung ab dem 1. Januar des laufenden Jahres ([BMF-Schreiben, Abschnitte 19.1 und 19.7](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-03-18-sonderregelung-kleinunternehmer.pdf?__blob=publicationFile&v=3)).

### Wechsel zum Kleinunternehmer

Setzt du den Haken, gilt die Kleinunternehmerregelung für Rechnungen ab dem 1. Januar des laufenden Jahres, auch wenn du ihn später setzt ([§ 19 Abs. 1 Satz 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html)); Voranmeldung, Fristen, EÜR und Kasse zählen ab dem Tag des Speicherns. Einschalten geht nur, solange im Jahr nichts gebucht ist ([Wann sich die Einstellungen ändern lassen](#wann-sich-die-einstellungen-ändern-lassen)). Eine Leistung aus einem Jahr davor rechnest du auch danach wie ohne Kleinunternehmerregelung ab, meist mit Umsatzsteuer ([Umsatzsteuer der Rechnung](rechnungen-umsatzsteuer.md#sonderfälle-was-du-prüfst-und-wo-es-gemeldet-wird)).

Fängst du mit Haben als Kleinunternehmer an und warst vorher regelbesteuert, richte Haben zuerst ohne Kleinunternehmerregelung ein und setze den Haken danach in den Firmendaten. Sonst nimmt Haben die Kleinunternehmerregelung auch für die Jahre davor an, und eine Rechnung mit Umsatzsteuer über eine Leistung aus dem Vorjahr lässt sich nicht festschreiben.

### Wechsel zur Regelbesteuerung

Nimmst du in den Firmendaten den Haken heraus, fragt Haben nach **Regelbesteuerung ab**; vorgeschlagen ist der 1. Januar des laufenden Jahres. Bis zum Vortag bleibt es beim Kleinunternehmer; leer gilt die Regelbesteuerung ab dem Tag des Speicherns. Die EÜR nimmt den Stand am Ende jedes Monats, Voranmeldung und Fristen den am Ende ihres Zeitraums: Mit einem Tag mitten darin gilt dort schon der ganze Monat oder das ganze Quartal als Regelbesteuerung. Eine Leistung aus einem Jahr vor dem Wechsel rechnest du auch danach nach § 19 UStG ohne Umsatzsteuer ab, ohne Rückfrage zur Umsatzgrenze ([Umsatzsteuer der Rechnung](rechnungen-umsatzsteuer.md#sonderfälle-was-du-prüfst-und-wo-es-gemeldet-wird)).

Belege, die vorher ohne Vorsteuerabzug gebucht wurden, bleiben so. Belege aus der Zeit davor, die du erst danach buchst, bucht Haben mit Vorsteuer; setze dort **Abziehbare Vorsteuer in %** auf 0 ([Anteiliger Vorsteuerabzug](belege.md#anteiliger-vorsteuerabzug)). Bei offenen Belegen, die du beim Umzug übernimmst, setzt Haben den Anteil selbst nach dem Stand am Tag der Leistung ([Wie gebucht wird](umzug.md#wie-gebucht-wird)).

Hast du ein Wirtschaftsgut vor dem Wechsel bekommen oder bezahlt und nutzt es danach, etwa einen Firmenwagen, kann dir ab dem Wechsel ein Teil der Vorsteuer darauf zustehen ([§ 15a Abs. 1 und 5 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15a.html), UStAE 15.1 Abs. 5 Satz 4 und 15.3 Abs. 2 Satz 2):

- nur, wenn sie 1.000 € übersteigt ([§ 44 Abs. 1 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__44.html)),
- für den Rest von fünf Jahren ab der ersten Nutzung, bei Grundstücken und Gebäuden zehn, bei kürzerer Nutzungsdauer entsprechend weniger.

Haben rechnet das nicht. Lass es von der Steuerberatung rechnen und trag die Beträge in der [Umsatzsteuererklärung](jahreserklaerung.md#berichtigung-nach--15a) ein, bei größeren Beträgen auch in der [Voranmeldung](umsatzsteuer.md#berichtigung-nach--15a-kz-64) (Kz 64); nicht als **Abziehbare Vorsteuer in %** am Beleg.

Den Tag bei **Regelbesteuerung ab** kannst du später nachtragen oder berichtigen, auch ohne erneuten Wechsel, aber nicht mehr entfernen. Haben lehnt ihn ab, wenn

- er in der Zukunft liegt,
- er am oder vor deinem letzten Wechsel zum Kleinunternehmer liegt,
- ab dem früheren von bisherigem und neuem Wechsel schon etwas festgehalten ist (ohne angegebenen Tag zählt der Tag der Umstellung),
- du in Haben nie Kleinunternehmer warst und vor dem Tag schon etwas festgehalten ist.

Haben prüft Buchungen, festgeschriebene Rechnungen und gesendete Voranmeldungen. Bei Rechnungen zählen Rechnungsdatum und Leistungszeitraum. Liegen Original und Storno vollständig ab dem früheren Wechseltag, sperren sie ihn nicht. Die Meldung nennt den Grund und, wenn möglich, den frühesten Tag.

**Seit Januar regelbesteuert, aber noch als Kleinunternehmer gebucht?** Eine gesendete Voranmeldung, die in den Zeitraum hineinreicht, sperrt den Tag auch nach einem Storno. Kläre dann die Berichtigung mit deiner Steuerberatung. Sind die betroffenen Vorgänge noch nicht gemeldet, geh so vor.

1. Hast du einer Rechnung schon eine Bankzahlung zugeordnet, [hebe die Zuordnung auf](bank.md#zuordnung-aufheben). Die Zahlung ist eine eigene Buchung.
2. Storniere die betroffenen [Belege](belege.md#stornieren-und-neu-erfassen), [freien Buchungen](buchhaltung.md#manuelle-und-freie-buchungen) und [Rechnungen](rechnungen.md#stornieren-und-korrigieren). Für Rechnungen brauchst du ein festgeschriebenes Storno. Eine Teilkorrektur reicht nicht.
3. Nimm unter **Einstellungen › Firma** den Haken **Kleinunternehmer nach § 19 UStG** heraus, trage bei **Regelbesteuerung ab** den 1. Januar ein und speichere.
4. Erfasse die Vorgänge neu und ordne die Zahlungen wieder zu. **Neu erfassen** übernimmt am Beleg auch den bisherigen Vorsteueranteil, bei Positionen in mehreren Betrieben nur bei einem älteren Beleg, dessen Anteil je Steuersatz vom Abzug der Betriebe abweicht; dann sperrt er das Buchen, bis du die Felder unter **Abweichend je Steuersatz** leerst. Prüfe **Abziehbare Vorsteuer in %** vor dem Buchen. Kläre bei Rechnungen mit deiner Steuerberatung, ob du die Umsatzsteuer zusätzlich berechnest oder aus dem vereinbarten Betrag herausrechnest.

## Steuerfreie Umsätze nach § 4 UStG

Führst du nur Umsätze aus, die den Vorsteuerabzug ausschließen — etwa Heilbehandlung oder Unterricht nach § 4 Nr. 14 oder 21 UStG —, setzt du unter **Einstellungen › Firma** den Haken **Ohne Vorsteuerabzug (steuerfreie Umsätze nach § 4 UStG)**.

- Belege buchst du ab dann ohne Vorsteuer, am einzelnen Beleg änderbar; Rechnungen bleiben, wie sie sind.
- Setze den Haken nur, wenn wirklich alle Umsätze den Abzug ausschließen: steuerfreie Umsätze nach § 4 Nr. 1 bis 7, etwa Ausfuhren, innergemeinschaftliche Lieferungen oder Lieferungen für die Luftfahrt, behalten ihn (§ 15 Abs. 3 UStG).

Mehr unter [Belege](belege.md#ohne-vorsteuerabzug).

## Mahnwesen

| Feld | Bedeutung |
|---|---|
| Basiszinssatz in % | Grundlage der Verzugszinsen, ändert sich zum 1. Januar und 1. Juli (§ 247 Abs. 1 BGB). **Bei der Bundesbank abrufen** trägt den aktuellen Satz der Deutschen Bundesbank ein; er gilt nach dem Speichern. Leer heißt: keine Verzugszinsen. |
| Basiszinssatz automatisch abrufen | Aus, bis du den Haken setzt. Dann holt Haben den Satz nach jedem 1. Januar und 1. Juli selbst bei der Bundesbank und trägt ihn ein. Einen von Hand geänderten Satz prüft der nächste Lauf und ersetzt ihn durch den veröffentlichten. |
| Zahlungsfrist in Mahnungen | Tage ab dem Mahndatum, Vorgabe 10 |
| Gebühr je Stufe | Vorschlag für Zahlungserinnerung, 1. Mahnung und letzte Mahnung, z. B. 0 €, 5 €, 10 €; höchstens 1.000 € |

Mehr unter [Rechnungen › Mahnwesen](rechnungen-zahlung.md#mahnwesen).

## Privatanteile

Im Einzelunternehmen und in der GbR. Bei GmbH und UG fehlt der Abschnitt. Unter **Privatanteil Telefon in %** und **Privatanteil Internet in %** legst du fest, welcher Anteil dieser Rechnungen privat ist, z. B. 20 % oder 81,63 %.

- Leer oder 0 heißt kein Privatanteil.
- Am Beleg schlägt Haben den Wert vor. Vorschlagen lassen sich 0,01 bis 99,99 %. Bei 100 % legt die Auslesung die Positionen als Privatentnahme an.
- Höchstens zwei Nachkommastellen. Mehr meldet das Feld beim Speichern als Fehler, Haben rundet nicht.

Mehr unter [Belege](belege.md#privatanteil).

## Fremdwährung

Rechnest du Belege oder Rechnungen in US-Dollar, Pfund oder einer anderen Währung ab, braucht Haben die Umsatzsteuer-Umrechnungskurse (§ 16 Abs. 6 UStG).

- **Quelle:** Das Bundesministerium der Finanzen veröffentlicht sie monatlich im Datenportal als CSV (Datenlizenz Deutschland – Namensnennung 2.0).
- **Abruf:** Haben ruft sie von selbst ab, sobald du Fremdwährung nutzt: höchstens einmal am Tag und nur, solange die Kurse des Vormonats fehlen. Belege und Rechnungsentwürfe, die auf einen Kurs warten, rechnet es danach um. Warten Belege auf einen Kurs, nennt der Bereich Währung, Monat und Zahl der Belege; fehlt der Kurs mehr als sieben Tage nach Monatsende, als Warnung ([Fremdwährung](belege-ausland.md#fremdwährung)).

Unter **Einstellungen › Fremdwährung** siehst du die gespeicherten Kurse nach Monat (Standard: neuester Monat mit BMF-Kursen, mit Filter nach Währung) oder als Verlauf für eine einzelne Währung (sowie gesammelt für selbst eingetragene Kurse) und kannst

- die Kurse sofort abrufen (**Kurse jetzt abrufen**), dazu die früherer Jahre, auf deren Kurs ein Beleg wartet,
- die CSV-Datei des BMF selbst hochladen, wenn der Server das Internet nicht erreicht,
- einen Kurs von Hand eintragen, etwa vorläufig für einen Monat, den das BMF noch nicht veröffentlicht hat. Veröffentlicht das BMF den Monat, ersetzt der amtliche Kurs deinen.

Gebuchte Belege und festgeschriebene Rechnungen speichern ihren Kurs selbst und ändern sich nicht mehr.

Hat dir das Finanzamt erlaubt, mit dem Tageskurs umzurechnen (§ 16 Abs. 6 Satz 3 UStG), schaltest du unter **Einstellungen › Fremdwährung** den **Tageskurs** ein; der Haken gilt sofort, ohne Speichern. An Beleg und Rechnung trägst du dann Kurs und Kursdatum ein.

## Wann sich die Einstellungen ändern lassen

Haben sperrt den Wechsel von Kontenrahmen und Versteuerung sowie das Einschalten der Kleinunternehmerregelung, sobald es im laufenden Kalenderjahr eine Buchung gibt. Unter dem ausgegrauten Feld steht der Grund. Die Sperre gilt auch über die API.

| Einstellung | Gesperrt, wenn |
| --- | --- |
| Kontenrahmen | im laufenden Jahr gebucht wurde; bei Bilanzierung ab der ersten Buchung; solange ein Beginn des Wirtschaftsjahres außer Januar gespeichert ist |
| Beginn des Wirtschaftsjahres (GmbH und UG) | es eine Buchung oder einen Jahresabschluss gibt |
| Versteuerung (Ist oder Soll) | im laufenden Jahr gebucht wurde oder Rechnungen noch offen sind; ihre Umsatzsteuer würde sonst doppelt oder gar nicht angemeldet |
| Kleinunternehmer einschalten | im laufenden Jahr gebucht wurde oder Vorsteuer auf ihre Umbuchung in dieses oder ein späteres Jahr wartet |
| Kleinunternehmer ausschalten | nie; zum Tag der Regelbesteuerung siehe [Wechsel zur Regelbesteuerung](#wechsel-zur-regelbesteuerung) |
| Rechtsform (außer Einzelunternehmen ↔ e.K.) | überhaupt schon gebucht wurde oder eine neue Anzahlungsanforderung im Bilanzverfahren festgeschrieben ist |

Für das Vorjahr gelten die bisherigen Einstellungen weiter, auch für die Umsatzsteuererklärung und die Voranmeldung für Dezember. Beim Wechsel vom Kleinunternehmer zählt der gespeicherte Tag der Regelbesteuerung.

- **Umbuchungen in ein späteres Jahr** (Vorsteuer und § 13b einer Leistung im neuen Jahr, [Vorsteuer (Kz 66)](umsatzsteuer.md#vorsteuer-kz-66)) bucht Haben erst an ihrem Tag. Wer im Dezember die Rechnung einer Jahreslizenz für das Folgejahr bucht, kann im Januar Kontenrahmen und Versteuerung noch umstellen.
- **Kleinunternehmer einschalten** geht erst für ein Jahr, in das keine Vorsteuer mehr wartet, denn als Kleinunternehmer entfiele ihr Abzug ([§ 15 Abs. 2 Satz 1 Nr. 1](https://www.gesetze-im-internet.de/ustg_1980/__15.html) mit [§ 19 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html), UStAE 15.1 Abs. 6); die Meldung nennt die Belege. Storniere sie und erfasse sie neu mit **Abziehbare Vorsteuer in %** 0 ([Anteiliger Vorsteuerabzug](belege.md#anteiliger-vorsteuerabzug)), solange der Zeitraum ihrer Buchung nicht gemeldet ist.
- **Schon abgezogene Vorsteuer** ist beim Übergang zum Kleinunternehmer nach § 15a UStG zu berichtigen, soweit die Bagatellgrenzen des § 44 UStDV überschritten sind (UStAE 15.1 Abs. 6 Satz 2). Das rechnet Haben nicht, und für ein Jahr als Kleinunternehmer übermittelt Haben keine Umsatzsteuererklärung ([Umsatzsteuererklärung](jahreserklaerung.md#umsatzsteuererklärung)); kläre mit der Steuerberatung, wie die Berichtigung zum Finanzamt kommt.

Ins Vorjahr buchen geht nach einem Wechsel nur noch, wo es nicht von der Einstellung abhängt:

- **Kontenrahmen:** In ein Jahr, das im alten Kontenrahmen gebucht ist, bucht Haben nichts mehr, auch keine Gegenbuchung beim Aufheben einer Zuordnung. Ordne Zahlungen des Vorjahres also vor dem Wechsel richtig zu.
- **Versteuerung:** Eine Rechnung mit Datum im Vorjahr lässt sich nicht mehr festschreiben; ihre Umsatzsteuer stünde sonst doppelt (Soll → Ist) oder gar nicht (Ist → Soll) in den Voranmeldungen. Schreibe Entwürfe des Vorjahres vor dem Wechsel fest oder gib ihnen ein Datum im neuen Jahr.

Kläre einen Wechsel vorher mit deiner Steuerberatung.

<a id="update-auf-das-journal"></a>Die einmalige Prüfung beim Update älterer Instanzen auf das Journal steht unter [Backup und Updates](installation-backup.md#update-auf-das-journal).

## Rechnungsnummern

Rechnungsnummern haben ab Werk die Form `JAHR-NNN`, zum Beispiel `2026-034`; das Format lässt sich ändern ([Nummernformat](#nummernformat)). Fortlaufend und ohne Lücken außer den unten genannten Sprüngen sollen die Nummern sein, damit das Finanzamt bei einer Prüfung sieht, dass keine Rechnung fehlt.

- **Zähler:** beginnt ab Werk jedes Jahr bei 1 oder läuft auf Wunsch weiter (siehe [Zähler](#zähler)); das Jahr kommt aus dem Rechnungsdatum.
- **Vergabe:** erst beim Festschreiben, in derselben Transaktion wie PDF, XML und Buchung. Schlägt dabei etwas fehl, wird keine Nummer verbraucht. Entwürfe haben noch keine Nummer, deshalb entstehen keine Lücken.
- **Rechnungen aus einem Fremdsystem** im selben Format: Übernimmst du eine mit einer höheren Nummer, springt der Zähler ihres Kreises dahinter: das Jahr in ihrer Nummer, bei durchlaufendem Zähler der eine Kreis, beim Zähler je Kunde der Kreis der Kundennummer in der Nummer ([Rechnungen aus einem Fremdsystem](rechnungen.md#rechnungen-aus-einem-fremdsystem)). Die übersprungenen Nummern sind eine Lücke wie beim Setzen der nächsten Nummer, zulässig wie unter [Zähler](#zähler). Den Sprung hält das Audit-Protokoll mit der übernommenen Rechnung fest.

Unter **Einstellungen › Rechnungen › Rechnungsnummern** siehst du die nächste Nummer des laufenden Jahres, bei durchlaufendem Zähler die nächste überhaupt; darunter dasselbe für Angebote, [Auftragsbestätigungen und Lieferscheine](angebote.md#auftragsbestätigung-und-lieferschein).

- **Aus Lexoffice oder sevDesk:** Trag unter **Rechnungsnummern** die nächste laufende Nummer ein (z. B. `35`, wenn die letzte Rechnung `2026-034` war); bei den anderen Belegarten ebenso in ihrem Abschnitt. Die letzte Lexoffice-Nummer zeigt dir auch der Abgleich in [Umzug aus Lexoffice](lexoffice.md).
- **Nur vorwärts:** Der Wert muss größer sein als die zuletzt vergebene Nummer; zurücksetzen geht nicht.

### Nummernformat

Unter **Einstellungen › Rechnungen › Nummernformat** legst du fest, wie die Nummern von Rechnungen, Angeboten, Auftragsbestätigungen und [Lieferscheinen](angebote.md#lieferscheine) aufgebaut sind, etwa mit eigenem Präfix. Ab Werk sind es `{JJJJ}-{NNN}` (`2026-034`), `AN-{JJJJ}-{NNN}` (`AN-2026-007`), `AB-{JJJJ}-{NNN}` (`AB-2026-012`) und `LS-{JJJJ}-{NNN}` (`LS-2026-003`).

| Platzhalter | Wird zu |
| --- | --- |
| `{JJJJ}` | Jahr des Belegdatums, z. B. `2026` |
| `{JJ}` | dasselbe zweistellig, z. B. `26` |
| `{MM}` | Monat des Belegdatums zweistellig, z. B. `10` |
| `{N}` bis `{NNNNNN}` | laufende Nummer mit mindestens so vielen Stellen, vorne mit Nullen aufgefüllt; mehr Stellen werden nie abgeschnitten |
| `{KUNDENNR}` | Kundennummer des Kunden, z. B. `K-0001`; nie direkt neben der laufenden Nummer |

Beispiele: `RE-{JJJJ}-{NNNN}` ergibt `RE-2026-0034`, `R{JJ}{NNN}` ergibt `R26034`, `RE-{JJJJ}-{MM}-{NNNN}` ergibt `RE-2026-10-0034`, `RE-{KUNDENNR}-{NNN}` ergibt `RE-K-0001-034`.

- Jahr und Monat kommen aus dem Belegdatum, nicht aus dem Tag des Festschreibens: Eine Rechnung vom 31. Oktober, die du am 2. November festschreibst, heißt `RE-2026-10-…`. Die Überschrift im Editor zeigt die voraussichtliche Nummer schon so.
- Die laufende Nummer muss genau einmal vorkommen. Beginnt der Zähler jedes Jahr neu, gehört auch das Jahr dazu, erst damit bleibt jede Nummer eindeutig (§ 14 Abs. 4 Nr. 4 UStG); der Monat allein reicht nicht.
- Mit `{KUNDENNR}` braucht der Kunde eine Kundennummer aus Buchstaben, Ziffern, Bindestrich, Unterstrich und Punkt; fehlt sie oder enthält sie andere Zeichen, schreibt Haben den Beleg nicht fest und sagt es. Mit dem Zähler je Kunde (unten) ist `{KUNDENNR}` Pflicht.
- Die Nummer muss auch im [DATEV-Belegfeld 1](exporte.md#datev-export-für-die-steuerberatung) eindeutig bleiben, das manche Zeichen weglässt; sonst lehnt Haben sie ab.
- Außerhalb der Platzhalter gehen Buchstaben, Ziffern, Bindestrich, Unterstrich und Punkt, insgesamt höchstens 30 Zeichen. Leerzeichen und Schrägstrich gehen nicht, weil die Nummer auch im Dateinamen und im Verwendungszweck steht.
- Unter dem Feld steht ein Beispiel oder, was am Format nicht passt.

#### Zähler

Neben jedem Format wählst du je Belegart, wie der Zähler läuft:

| Zähler | Verhalten |
| --- | --- |
| beginnt jedes Jahr neu (ab Werk) | Im Januar wieder bei 1: `RE-2026-0412`, dann `RE-2027-0001`. Das Jahr muss im Format stehen. |
| läuft weiter | Über den Jahreswechsel hinweg: `RE-2026-12-0412`, dann `RE-2027-01-0413`. Das Jahr im Format ist frei, `RE-{NNNN}` geht auch. |

Beides ist zulässig; eine Rechnungsnummer muss nur einmalig sein (UStAE 14.5 Abs. 10).

- **Auf „läuft weiter“ umschalten:** Haben zählt hinter der letzten Nummer des jüngsten Jahres weiter; die nächste Nummer kannst du danach im Abschnitt der Belegart setzen, etwa auf die nächste aus sevDesk oder Lexoffice: Mit dem Format `AB{NNNN}` folgt auf `AB0646` dort `AB0647` in Haben.
- **Zurück auf „beginnt jedes Jahr neu“:** geht nur mit dem Jahr im Format; der Zähler des Jahres steht dann, wo er vor dem Umschalten stand. Ergibt das eine schon vergebene Nummer, meldet Haben sie wie bei einem Formatwechsel (unten).
- Storno und Korrektur zählen im selben Kreis wie Rechnungen.
- **Eigener Zähler je Kunde** gibt es für Rechnungen und Angebote, mit beiden Zähler-Arten: Jeder Kunde zählt in einem eigenen Kreis, das Format braucht dann `{KUNDENNR}`. Beim Einschalten übernimmt der Kundenkreis den höchsten Zählerstand seiner bisherigen Belege und der übernommenen Fremdrechnungen mit seiner Kundennummer in der Nummer, sonst beginnt er bei 1; die nächste Nummer steht auf der Seite des Kontakts. Die Kundennummer muss über alle Kontakte eindeutig sein und ist gesperrt, sobald ein Beleg in ihrem Kreis festgeschrieben ist.
- Das Format gilt für alles, was ab dann festgeschrieben wird; schon vergebene Nummern bleiben, wie sie sind. Der Zähler läuft beim Wechsel weiter.
- Ergibt das neue Format eine Nummer, die es schon gibt, schreibt Haben nicht fest, sondern meldet „Die Nummer … ist schon vergeben“; der Zähler bleibt stehen. Das passiert nur bei sehr ähnlichen Formaten.
- Der Bankabgleich findet die Nummer im Verwendungszweck in jedem Format.

### Vorlagen für den Zahlungsplan

Unter **Einstellungen › Rechnungen › Vorlagen für den Zahlungsplan** legst du Zahlungspläne an, die du in Angeboten oft brauchst. Ab Werk gibt es **30/40/30** (Anzahlung 30 % bei Auftragserteilung, Abschlag 40 % bei Lieferung, Rest mit der Schlussrechnung bei Abnahme) und **50/50**, höchstens 20 Vorlagen.

- Jede Vorlage hat einen Namen und Zahlungen mit Bezeichnung, Anteil (Prozent oder fester Betrag) und Fälligkeit als Text. Die letzte Zahlung ist immer der Rest.
- Im Angebot übernimmt **Vorlage übernehmen** eine Kopie; du passt sie dort an. Spätere Änderungen an der Vorlage ändern kein Angebot.

Wie der Plan im Angebot wirkt, steht unter [Zahlungsplan](angebote.md#zahlungsplan).

### Standardanhänge für Angebote

Unter **Einstellungen › Rechnungen › Standardanhänge für Angebote** hinterlegst du einmal PDF-Dateien, die mit fast jedem Angebot mitgehen, etwa AGB oder eine Widerrufsbelehrung. Es gelten dieselben Regeln wie für [Anhänge am Angebot](angebote.md#anhänge): nur PDF, bis 20 MB, höchstens zehn.

- Jedes **neue Angebot** bekommt sie beim ersten Speichern als Anhänge. Beim Versand sind sie vorausgewählt; im Entwurf nimmst du einen mit **Entfernen** nach einer Rückfrage heraus, wenn er für dieses Angebot nicht passt.
- Mit dem Festschreiben sind sie wie alle Anhänge mit dem Angebot gesperrt. So bleibt nachvollziehbar, welche Fassung der AGB mit welchem Angebot ging.
- Änderst du die Standardanhänge später, etwa mit neuen AGB, bekommen erst die danach angelegten Angebote die neue Fassung; bestehende Angebote und Entwürfe bleiben, wie sie sind. **Kopieren** übernimmt die Anhänge des kopierten Angebots, nicht die aktuellen Standardanhänge.

### Kundennummern

Unter **Einstellungen › Rechnungen › Kundennummern** legst du ein Format fest, mit dem Haben beim Anlegen eines Kunden ohne eigene Nummer die nächste Kundennummer vergibt (reine Lieferanten bekommen keine), etwa `K-{NNNN}` → `K-0001`.

- Platzhalter wie beim [Nummernformat](#nummernformat); das Jahr ist hier nicht nötig, `{KUNDENNR}` gibt es nicht.
- **Nächste laufende Nummer** setzt den Zähler (mindestens 1). Nummern, die ein Kontakt schon trägt (von Hand oder aus einem Import), überspringt Haben; lückenlos müssen Kundennummern nicht sein.
- Bleibt das Format leer, trägst du Kundennummern von Hand ein.
- Das gilt auch für Kontakte, die über die [REST-API](api.md) angelegt werden.

## Beleggestaltung, ELSTER und E-Mail

<a id="beleggestaltung"></a><a id="logo"></a><a id="akzentfarbe"></a><a id="logo-und-blatt"></a><a id="briefpapier"></a><a id="fußzeile"></a><a id="layouts"></a><a id="elster-einrichten"></a><a id="was-du-brauchst"></a><a id="zertifikatsdatei-statt-elster-secure"></a><a id="hersteller-id-wer-ist-hersteller"></a><a id="open-source-und-die-hersteller-id"></a><a id="warum-lexoffice-ohne-dein-zertifikat-sendet"></a><a id="schritte"></a><a id="welche-eric-version"></a><a id="e-mail"></a><a id="e-mail-über-microsoft-365"></a>Logo, Schrift und Layouts stehen unter [Beleggestaltung](beleggestaltung.md), Zertifikat, Hersteller-ID und ERiC unter [ELSTER einrichten](einrichtung-elster.md), der Versand über SMTP oder Microsoft 365 unter [E-Mail-Versand](einrichtung-email.md).

## KI-Auslesung von Belegen

Optional. E-Rechnungen (ZUGFeRD, Factur-X, XRechnung) liest Haben immer selbst aus. Für andere PDFs und Fotos (JPEG, PNG, WebP) kann ein Modell die Felder vorbefüllen: Lieferant, USt-IdNr., Rechnungsnummer, Datum, Fälligkeit, Beträge je Steuersatz und eine vorgeschlagene Kategorie.

Dafür gibt es zwei Schnittstellen: Claude (Anthropic) und OpenAI-kompatible Dienste.

| | Claude (Anthropic-API) | OpenAI-kompatibel, selbst betrieben | OpenAI-kompatibel, in der Cloud |
| --- | --- | --- | --- |
| Beispiele | Claude-Modelle von Anthropic | Ollama, LM Studio, vLLM, `docker model run` | OpenRouter, OpenAI, andere Anbieter mit OpenAI-kompatibler API |
| Einschalten | Zugang unter **Einstellungen › KI-Assistenten und API** oder `ANTHROPIC_API_KEY` ([Anbindungen](installation-anbindungen.md#ki-auslesung-anthropic)) | Zugang unter **Einstellungen › KI-Assistenten und API** oder `EXTRACTION_BASE_URL` und `EXTRACTION_MODEL` ([Anbindungen](installation-anbindungen.md#ki-auslesung-über-openai-kompatible-schnittstelle)) | Zugang unter **Einstellungen › KI-Assistenten und API** oder `EXTRACTION_BASE_URL`, `EXTRACTION_MODEL` und `EXTRACTION_API_KEY` ([Anbindungen](installation-anbindungen.md#ki-auslesung-über-openai-kompatible-schnittstelle)) |
| Wohin der Beleg geht | an Anthropic | nur an deinen Dienst, er verlässt deinen Server nicht | nur an diesen Anbieter (bei OpenRouter auch an den Anbieter des Modells) |
| PDFs | direkt | standardmäßig [Text und bis zu vier Seitenbilder](belege.md#ki-auslesung) | standardmäßig [Text und bis zu vier Seitenbilder](belege.md#ki-auslesung) |
| Kosten | ein paar Cent je Beleg | Rechenzeit auf deinem Server, mit CPU leicht ein bis mehrere Minuten je Beleg | nach Preisliste des Anbieters und Modells |
| Genauigkeit | sehr gut, auch bei Fotos und Kassenzetteln | gut bei sauberen PDFs, schwächer bei Fotos und Kassenzetteln | je nach gewähltem Vision-Modell |

- **Zugang in Haben:** unter **Einstellungen › KI-Assistenten und API › Belegauslesung** wählst du Anthropic, OpenAI, OpenRouter, Ollama oder einen eigenen OpenAI-kompatiblen Dienst, trägst je nach Anbieter Modell, Adresse und Schlüssel ein; Haben speichert den Schlüssel verschlüsselt und zeigt ihn nicht wieder an. Adressen für Ollama und eigene Dienste müssen öffentlich erreichbar sein; lokales Ollama richtest du über `EXTRACTION_BASE_URL` ein. Das geht nur, solange der Server keinen Anbieter vorgibt: Ist `ANTHROPIC_API_KEY`, `EXTRACTION_BASE_URL` oder `EXTRACTION_PROVIDER` gesetzt, gilt allein die Umgebung, und das Formular fehlt.
- **Genau ein Dienst:** Welcher gilt, zeigt **Einstellungen › KI-Assistenten und API › Belegauslesung**; darunter stellst du die Grenzen deines Anbieters ein, etwa Tokens pro Minute ([Warteschlange und Grenzen](belege.md#warteschlange-und-grenzen)).
- **Ohne Dienst** bleibt alles lokal, und du füllst die Felder von Hand aus.
- **Immer bestätigt:** Haben bucht einen Beleg erst, wenn du die Felder bestätigt hast. Weicht die Summe vom Gesamtbetrag ab oder ist die Währung nicht Euro, zeigt Haben einen Hinweis.

Mehr in [Belege](belege.md).

<a id="beispiel-ollama-mit-qwen-vl"></a><a id="beispiel-openrouter"></a>Beispiele für Ollama auf dem Server und für OpenRouter stehen unter [Anbindungen](installation-anbindungen.md#ki-auslesung-über-openai-kompatible-schnittstelle).

## Bankkonten

Bankkonten musst du meist nicht von Hand anlegen.

- **Automatischer Abruf** über Enable Banking oder FinTS: Haben legt beim Verbinden die Konten an, die du dabei wählst (Einrichtung in [Anbindungen](installation-anbindungen.md#kontoabruf-enable-banking) und [Kontoabruf über FinTS](installation-anbindungen.md#kontoabruf-über-fints), Ablauf in [Bank](bank.md#automatischer-abruf)).
- **DKB-CSV oder CAMT.053:** Beim ersten Import legt Haben das Konto über die IBAN aus der Datei an.
- **Dateien ohne eigene IBAN** wie N26-CSV: Lege das Konto vorher unter **Einstellungen › Bank** mit **Konten hinzufügen › Konto ohne Abruf anlegen** an ([So gehst du vor](bank.md#so-gehst-du-vor)).

Name und Zweck eines Kontos (Geschäftskonto, Steuerkonto, Rücklagen, Privatkonto) änderst du auf der Seite **Bank** mit **⋯ › Name und Zweck …** beim gewählten Konto, auch für automatisch angelegte Konten (siehe [Bank](bank.md#name-und-zweck)). Jede IBAN gibt es nur einmal. Ohne eigene Wahl buchen alle Bankkonten außer den privaten auf die Bank (SKR03 1200, SKR04 1800), ein eigenes Sachkonto je Konto geht auch ([Sachkonto](bank.md#sachkonto)).

Import, Abgleich und Buchungen sind in [Bank](bank.md) beschrieben.

## Wie es weitergeht

- [Rechnungen](rechnungen.md) schreiben und festschreiben
- [Belege](belege.md) hochladen und buchen
- [Bank](bank.md): Kontoauszüge importieren und Zahlungen zuordnen
- [Umsatzsteuer](umsatzsteuer.md): Voranmeldung monatlich oder vierteljährlich
- [Auswertungen](auswertungen.md) und Jahresexport

[Zurück zur Übersicht](ueberblick.md)
