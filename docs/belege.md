---
title: "Belege und Eingangsrechnungen erfassen, E-Rechnungen auslesen"
description: >-
  Eingangsrechnungen und Quittungen ablegen: E-Rechnungen (ZUGFeRD, XRechnung) liest Haben direkt
  aus, PDFs und Fotos per KI. Prüfen, kategorisieren, buchen.
---

# Belege und Eingangsrechnungen

Unter **Belege** legst du Eingangsrechnungen und Quittungen ab. E-Rechnungen liest Haben direkt aus, andere PDFs und Fotos auf Wunsch mit Claude. Du prüfst die Felder, wählst eine Kategorie und buchst den Beleg; danach ist er festgeschrieben. Das Suchfeld über der Liste filtert nach Lieferant, Rechnungsnummer, Dateiname und Bruttobetrag, ab drei Zeichen auch nach [Notiz, Beschreibung der Positionen und Text im PDF](suche.md#was-sie-findet); die [Schnellsuche](suche.md) sucht über alle Bereiche.

<a id="reverse-charge-als-leistungsempfänger--13b"></a><a id="innergemeinschaftlicher-erwerb--1a-ustg"></a><a id="einfuhrumsatzsteuer"></a><a id="fremdwährung"></a>Reverse Charge nach § 13b, innergemeinschaftlicher Erwerb, Einfuhrumsatzsteuer und Fremdwährung stehen unter [Belege aus dem Ausland](belege-ausland.md). <a id="bezahlung"></a><a id="überweisen-sepa-datei"></a><a id="abweichende-iban-in-der-e-rechnung"></a><a id="skonto"></a><a id="vermerk-am-beleg"></a><a id="die-datei"></a><a id="verrechnen-ohne-zahlung"></a>Wie ein Beleg bezahlt wird, per SEPA-Datei oder GiroCode überwiesen oder ohne Zahlung verrechnet, steht unter [Belege bezahlen](belege-bezahlen.md).

<img src="screenshot-belege.png" alt="Belegdetail mit der Vorschau des Belegs links und rechts den ausgelesenen Belegdaten und Positionen mit Kategorie, Betrag und Satz" width="900">

Der Beleg steht neben dem Formular, wenn das Fenster breit genug ist; sonst öffnet ihn **Vorschau** im Seitenkopf, am Handy **Beleg** in der Leiste unten. In der Leiste über den Seiten wählst du die Seite, zoomst und drehst die Ansicht, im vergrößerten Beleg am Desktop zeigst du dort auch die ganze Seite; im vergrößerten Beleg und am Handy suchst du dort auch im Text des PDF (**Im Beleg suchen**, Enter geht zum nächsten Treffer) und druckst. Ist die Leiste zu schmal, etwa am Handy, stehen die letzten Knöpfe hinter **Mehr** am Ende der Leiste. **Öffnen** rechts in der Leiste zeigt das Original im eigenen Tab, herunterladen kannst du es im Menü **⋯**. Lädt eine PDF-Seite nicht, kannst du sie auf dem Blatt mit **Erneut versuchen** neu laden. Zeigt Haben eine Datei gar nicht an, etwa ein PDF mit Passwort, nennt es den Grund und bietet **Datei herunterladen** an. Text in einem PDF lässt sich markieren und kopieren; ein Scan oder Foto hat keinen Text, Haben erkennt dort keinen (keine OCR).

Ein angeklicktes Wort trägt Haben in ein Feld des Formulars: Unter der Leiste über den Seiten wählst du in **Wort übernehmen in** das Feld (**Lieferant**, Nummer, Datum, Gesamt oder die Steuer eines Satzes), eine Zeile darunter sagt, ob es gepasst hat. Das geht, solange der Beleg bearbeitet werden darf; die Steuerberatung und gebuchte Belege sehen keine Wahl.

<a id="seitenansicht-im-archiv"></a>Unter **Archiv › Belege** und **Archiv › Auftragsdokumente** zeigt Haben PDFs und Bilder in derselben Ansicht wie einen Beleg, nur ohne Wort übernehmen und Fundstellen. Du kannst zoomen, die Ansicht drehen, in PDFs suchen und Text kopieren. Der Downloadlink im Seitenkopf liefert die Originaldatei auch dann, wenn die Vorschau sie nicht öffnen kann.

### Werte im Beleg finden

Haben umrahmt im PDF jeden gespeicherten Wert, den es dort findet: Lieferant, Rechnungsnummer, Belegdatum, Leistung, Fällig am, USt-IdNr., die Positionen mit Beschreibung und Betrag, die Steuer je Satz und das Gesamt. Box und Feld tragen dieselbe Nummer.

- Zeigst du auf ein Feld oder eine Nummer, hebt Haben beide hervor.
- Klickst du in ein Feld, rollt seine Box ins Bild; ein Klick auf die Nummer an der Box springt ins Feld, auch in **Steuer und Währung**. Liegt der Beleg über dem Formular, schließt er sich dabei.
- Am Handy und im vergrößerten Beleg stehen unter dem Beleg die gefundenen Werte als Knöpfe (ein Klick rollt zur Box) und die Einträge mit „!“ als Hinweiszeilen.
- Das Auge rechts in der Leiste über den Seiten blendet die Boxen aus und wieder ein. Haben merkt sich die Wahl auf diesem Gerät, auch für die nächsten Belege.

Gesucht wird im Text des PDF, so wie der Wert im Feld steht, ein Datum auch als „30. September 2025“ oder „30.09.25“, ein Betrag mit und ohne Tausenderpunkt. Nach dem Speichern sucht Haben neu. Scans, Fotos und Seiten nach der zehnten bekommen keine Boxen.

Bei einem ausgelesenen Beleg (E-Rechnung oder KI) steht an Rechnungsnummer, Belegdatum, USt-IdNr. sowie an so ausgelesener Steuer oder Gesamt ein „!“ in Warnfarbe, wenn der Wert im Text fehlt, etwa nach einem Lesefehler; prüfe ihn dann besonders. Lieferant und Positionen bekommen kein „!“, weil der Kontaktname oft vom Briefkopf abweicht und du Positionen auch selbst aufteilst.

## So gehst du vor

1. Beleg hochladen (siehe unten).
2. Den Beleg in der Liste öffnen. Ist er aus einer E-Rechnung oder von der KI vorbefüllt, steht neben **Belegdaten**, woher und wann, etwa „mit KI ausgelesen am 05.11.“.
3. Unter **Belegdaten** **Lieferant**, **Rechnungsnummer**, **Belegdatum**, **Leistung** (von und bis, leer gilt das Belegdatum), **Fällig am**, [**Bezahlung**](belege-bezahlen.md#bezahlung) und **Umsatzsteuer** prüfen oder eintragen.
    - Liegt die Leistung nach dem Belegdatum, zählt die Vorsteuer eines über die Bank bezahlten Belegs erst später ([Vorsteuer (Kz 66)](umsatzsteuer.md#vorsteuer-kz-66)).
4. Unter **Positionen** je Position **Kategorie**, Betrag und **Satz** prüfen oder eintragen, dazu wahlweise eine **Beschreibung** (siehe [Beträge](#beträge)).
    - Die **Kategorie** findest du beim Tippen über Nummer, Name oder Gruppe, auch ohne Umlaute („burobedarf“ findet Bürobedarf).
    - Gehören Teile der Rechnung in verschiedene Kategorien, bekommt jeder Teil seine Position (siehe [Mehrere Kategorien auf einem Beleg](#mehrere-kategorien-auf-einem-beleg)).
    - Darunter klappst du Seltenes auf: Unter **Steuer und Währung** liegen **USt-IdNr. des Lieferanten**, **Teilleistungen je Monat** (§ 13b), **Währung** und der [abziehbare Anteil der Vorsteuer](#anteiliger-vorsteuerabzug). Der Abschnitt klappt von selbst auf, wenn eines davon gebraucht wird. Unter **Notiz** steht dein eigener Text zum Beleg.
5. **Buchen**, dann im Dialog **Buchen und weiter** oder **Buchen** (siehe [Belege nacheinander prüfen](#belege-nacheinander-prüfen)). Ungespeicherte Änderungen werden vorher gespeichert. Danach steht am Beleg „Gebucht …“ mit Links auf seine Buchungen im [Journal](buchhaltung.md#die-seite-buchungen).

**Speichern** und **Buchen** stehen im Seitenkopf, am Handy in der Leiste unten. Mit **Speichern** sicherst du Zwischenstände, ohne zu buchen. Fehlt vor dem Buchen etwas, springt Haben zum ersten Feld, das es braucht. Das Menü **⋯** hinter **Buchen** bietet **Zur Anlage**, **Original herunterladen**, **Beleg duplizieren**, **Mit KI neu auslesen** und **Löschen**.

Den **Lieferanten** wählst du so:

- **Aus den Kontakten** (Rolle **Lieferant**): Haben übernimmt Name und USt-IdNr. Der Stift im Feld öffnet den Kontakt. Gebuchte Belege stehen dann auch am [Kontakt](kontakte.md#rechnungen-und-belege-am-kontakt).
- **Neu anlegen:** unten in der Liste „… als neuen Lieferanten anlegen“. Der Dialog übernimmt Name und USt-IdNr. vom Beleg, bei einer E-Rechnung auch Anschrift und E-Mail, bei der KI-Auslesung dieselben Angaben, wenn der Beleg sie nennt, und weist auf einen vorhandenen Kontakt mit derselben USt-IdNr. hin.
- **Frei eintippen,** ohne Kontakt.

Kann Haben die gespeicherten Lieferantenangaben nicht lesen, kannst du den neuen Kontakt von Hand ausfüllen. Einen bestehenden Kontakt ändert der Beleg nie. Eine IBAN vom Beleg (aus der E-Rechnung oder der KI-Auslesung) steht nur als **Vorschlag** unter dem Feld IBAN, mit Herkunft und ob die Prüfziffer stimmt. Ins Feld kommt sie erst mit **IBAN übernehmen**.

> [!WARNING]
> Prüfe eine IBAN vom Beleg beim Lieferanten über einen bekannten Weg, bevor du sie übernimmst. Eine ausgetauschte IBAN in einer Rechnung ist ein bekanntes Muster für Betrug ([Abweichende IBAN](belege-bezahlen.md#abweichende-iban-in-der-e-rechnung)).

## Hochladen

| Weg | Wie |
| --- | --- |
| Ziehen und Ablegen | Dateien auf die Fläche „Belege hierher ziehen“ ziehen. |
| Dateiauswahl | **Dateien auswählen**, auch mehrere auf einmal (bis 50 je Vorgang). |
| Kamera | Auf dem Handy **Foto aufnehmen**; öffnet direkt die Rückkamera. |
| Teilen-Menü | In der als App installierten Version (PWA) taucht Haben im Teilen-Menü des Telefons auf (bis 20 Dateien je Vorgang). Bei genau einer Datei öffnet Haben danach gleich den Beleg, sonst die Liste. |
| E-Mail | Anhänge aus einem eigenen Postfach, siehe [Belege per E-Mail](#belege-per-e-mail). |
| REST-API | Eigene Werkzeuge, Dokumentenarchive und Skripte schicken Belege mit einem API-Token, siehe [Belege aus der REST-API](#belege-aus-der-rest-api). |

Erlaubt sind PDF, JPEG, PNG, WebP, HEIC und E-Rechnungs-XML bis 20 MB je Datei. Nach dem Hochladen meldet Haben je Datei „abgelegt“, „liegt schon in Haben, nicht doppelt abgelegt“ oder den Grund der Ablehnung. Dieselbe Datei legt Haben nie zweimal ab, auf welchem Weg sie auch kommt; du landest beim vorhandenen Beleg.

Danach liest Haben eine [E-Rechnung](#e-rechnungen) selbst aus. Andere PDFs und Fotos liest die [KI](#ki-auslesung) im Hintergrund, wenn sie eingerichtet ist; der Beleg zeigt solange „Wartet auf Auslesung“, dann „Wird ausgelesen“. Ohne E-Rechnung und ohne KI füllst du die Felder von Hand aus. Bei jedem Weg prüft Haben auch, ob es eine [eigene Ausgangsrechnung oder eine erhaltene Gutschrift](#eigene-ausgangsrechnung-erkennen) ist.

## Belege per E-Mail

Unter **Einstellungen › E-Mail › Belege per E-Mail** trägst du ein Postfach ein, aus dem Haben Rechnungen abholt: über IMAP mit Server, Port, Verschlüsselung, Benutzername und Passwort oder aus [Microsoft 365](#postfach-in-microsoft-365), dazu den Ordner für Eingangsrechnungen. Am besten nimmst du eine eigene Adresse wie `belege@…` oder einen Ordner mit Filterregel, in den du Rechnungen weiterleitest.

- **Anbieter:** Für Gmail, GMX, web.de, Posteo und mailbox.org sind Server und Port vorbelegt; Gmail, GMX und web.de brauchen ein App-Passwort bzw. freigeschaltetes IMAP.
- **Sicherheit:** Das Passwort speichert Haben verschlüsselt, die Verbindung ist immer verschlüsselt (TLS oder STARTTLS).
- **Abruf:** stündlich, solange **Stündlich abrufen** an ist, oder sofort mit **Jetzt abrufen**, je Lauf höchstens 50 Mails je Ordner. Haben holt jede ungelesene Mail mit möglichem Beleg und legt ihre Anhänge wie beim Hochladen als Belege ab, mit Absender und Betreff als Notiz. Eingebettete Bilder wie Logos lässt es aus; Dateien wie Word oder ZIP und Mails über 60 MB überspringt es mit Grund im Abrufprotokoll.
- **Mails ohne möglichen Beleg** bleiben ungelesen und unverändert im Postfach, auch von freigegebenen Absendern: Mails ohne Anhang oder nur mit eingebetteten Bildern, Office-Dokumenten, Archiven wie ZIP, Kalendereinträgen oder Signaturen. Haben erkennt das am Aufbau der Mail, ohne sie zu laden, und nennt ihre Zahl nur in der Meldung von **Jetzt abrufen**; sie zählen nicht zu den 50 je Lauf. Jeder andere Anhang gilt als möglicher Beleg, auch einer mit unbekanntem Typ.
- **Freigegebene Absender** (optional): Adressen oder Domains. Mails anderer Absender bleiben ungelesen im Postfach, Haben zählt sie nur. So lässt sich auch ein Hauptpostfach anbinden. Bei Weiterleitungen trägst du im Zweifel beide Adressen ein.
- **Ordner für Ausgangsrechnungen** (optional, ein anderer Ordner): PDFs von Rechnungen, Stornos, Rechnungskorrekturen und Gutschriften (Typ 389), die ein Fremdsystem wie ein Shop schickt. Sie werden nie Belege, sondern warten unter **Rechnungen › Zu übernehmen** ([Rechnungen aus einem Fremdsystem](rechnungen.md#rechnungen-aus-einem-fremdsystem)).
- **Nach dem Abruf:** **Als gelesen markieren** (Standard), **In einen Ordner verschieben** (der Zielordner muss es schon geben) oder **Löschen**. Gelöscht wird eine Mail nur, wenn jeder Anhang in Haben liegt, sonst bleibt sie als gelesen im Ordner, ebenso eine Mail, deren Verarbeitung scheitert.

Ein Hauptpostfach geht auch ohne Absenderliste. Dann holt Haben jede Mail mit möglichem Beleg, auch von neuen Lieferanten, aber ebenso Bewerbungen oder private Fotos, beim ersten Abruf auch alte ungelesene Mails. Ihre Anhänge werden Belege und gehen mit eingerichteter [KI-Auslesung](#ki-auslesung) an deren Anbieter; Absender und Betreff bleiben im Abrufprotokoll, auch wenn du den Beleg löschst. Was laut KI kein Beleg ist, zeigt die Liste unter [„Kein Beleg?“](#anhänge-die-kein-beleg-sind).

Haben prüft nicht, ob ein Absender echt ist (SPF, DKIM): Die Freigabe hält Fremdes fern, schützt aber nicht vor gefälschten Absendern.

> [!WARNING]
> Mit **Löschen** sind Mailtext und Original weg. Stehen im Mailtext ergänzende Angaben, etwa abweichende Zahlungskonditionen, musst du die Mail aufbewahren ([BMF-Schreiben vom 28.11.2019](https://www.lfst.bayern.de/fileadmin/RESSOURCEN/INFORMATIONEN/Steuerinfos/Weitere_Themen/Aussenpruefung/2019-11-28-GoBD-1.pdf), Rz. 121). Wähle für solche Mails **In einen Ordner verschieben**.

Eine abgeholte Mail legt Haben kein zweites Mal ab, auch wenn du sie wieder als ungelesen markierst. Eine Mail, deren Verarbeitung gescheitert ist, holt es nach, wenn du sie auf ungelesen setzt. Schlägt der ganze Abruf fehl, etwa wegen eines falschen Passworts, steht der Fehler in den Einstellungen und auf der Belegseite.

### Postfach in Microsoft 365

Microsoft 365 nimmt keine Anmeldung per IMAP mit Passwort mehr an ([Microsoft](https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/deprecation-of-basic-authentication-exchange-online)). Haben holt die Mails dort über Microsoft Graph ab und meldet sich mit derselben App an wie beim [Versand über Microsoft 365](einrichtung-email.md#e-mail-über-microsoft-365); der muss also zuerst eingerichtet sein. Unter **Zugang** wählst du **Microsoft 365 (Graph)** und trägst die Adresse des Postfachs ein.

- **Freigegebenes Postfach:** Am besten ein eigenes wie `rechnungen@…` ohne Lizenz. Wer nicht Mitglied ist, sieht es nicht in Outlook; Haben braucht keine Mitgliedschaft.
- **Berechtigung:** Die App braucht `Mail.ReadWrite` für dieses Postfach, damit sie Mails lesen, als gelesen markieren, verschieben und löschen kann ([Einrichtung](einrichtung-email.md#belege-aus-microsoft-365-abholen)).
- **Ordner:** „INBOX“ oder „Posteingang“ ist der Posteingang, Unterordner trennst du mit „/“, etwa „Posteingang/Rechnungen“. Ein anderer Name oben ist ein Ordner neben dem Posteingang.
- **Löschen** legt die Mail in „Gelöschte Elemente“.
- **Mails ohne möglichen Beleg:** Haben prüft die Typen der Anhänge wie bei IMAP. Ein PDF, das nur „inline“ an der Mail hängt (manche Mailprogramme schicken es so), zählt Microsoft 365 nicht als Anhang; solche Mails bleiben ungelesen liegen.

Sonst gilt alles wie oben. Stellst du den Versand später auf SMTP um, bricht der Abruf mit einer Meldung ab, bis du das Postfach wieder auf IMAP stellst oder den Versand zurück.

## Belege aus der REST-API

Liegen deine Belege schon in einem anderen System, etwa einem Dokumentenarchiv wie [Paperless-ngx](api.md#paperless-ngx), oder holt ein Werkzeug wie [Abgeholt](https://github.com/Speicherstadt/abgeholt) sie aus Kundenportalen, liefert es sie mit einem API-Token über die REST-API. Sie landen als „Zu prüfen“ in der Liste, ausgelesen wie beim Hochladen; gebucht wird nichts. Einrichtung und Beispiele stehen unter [REST-API › Belege](api.md#belege).

## Dauerbelege

Für Ausgaben, die in festen Abständen mit gleichem Betrag anfallen, etwa Büromiete, Versicherung, Leasing oder Abos, legst du unter **Dauerbelege** (Menü **Ausgaben**) einmal eine Vorlage mit dem Vertrag an. Haben legt daraus zu jedem Termin einen Beleg an und schlägt ihn im [Bankabgleich](bank.md#dauerbelege-noch-zu-prüfen) vor; gebucht wird nichts von selbst.

1. **Neuer Dauerbeleg** öffnen.
2. Unter **Vorlagedaten** **Bezeichnung**, **Lieferant** (aus den Kontakten oder frei) und **Bezahlung** eintragen, unter **Umsatzsteuer im Dokument** wählen, was das Dokument zur Steuer sagt (siehe unten), den **Vertrag oder die Dauerrechnung** hochladen (wie einen Beleg, bis 20 MB) und optional die **Vertrags- oder Kundennummer** eintragen.
3. Unter **Termine** **Erster Beleg am**, das **Intervall** (wöchentlich, alle 2 oder 4 Wochen, monatlich, alle 2 Monate, vierteljährlich, halbjährlich, jährlich), den **Ankertag**, optional **Vertragsbeginn (gilt ab)**, optional **Endet nach dem** und **Fällig Tage nach dem Termin** wählen.
4. Unter **Positionen** je Position **Kategorie**, **Steuersatz**, Betrag und optional eine **Beschreibung** (bis 200 Zeichen) eintragen. Darunter stehen eingeklappt **USt-IdNr. des Lieferanten** und **Notiz**.
5. Sind [Kostenstellen](buchhaltung.md#kostenstellen) eingerichtet, kannst du unter **Kostenstellen je Position** einer Aufwandsposition KOST1, KOST2 oder beide zuordnen. Neue Belege übernehmen diese Zuordnung.
6. **Dauerbeleg anlegen**.

| Feld | Bedeutung |
| --- | --- |
| Erster Beleg am, später Nächster Beleg am | Belegdatum des nächsten Belegs, etwa der Zahlungsbeginn laut Vertrag. Die folgenden Termine liegen wie bei [wiederkehrenden Rechnungen](rechnungen.md#wiederkehrende-rechnungen). |
| Ankertag | Tag im Monat der Folgetermine (1–31), etwa 18, wenn der erste Beleg am 20. liegt. Beim Anlegen mit dem Tag des ersten Termins vorbelegt und änderbar; der erste Beleg bleibt an seinem Datum. Bei wöchentlichem Intervall (auch alle 2 oder 4 Wochen) ohne Wirkung und ausgeblendet. |
| Vertragsbeginn (gilt ab) | optional, mit dem ersten Termin vorbelegt. Hält den Vertragszeitraum fest und steuert den Lauf nicht: Ein Termin davor entsteht trotzdem. Liste und Detail zeigen daraus „gilt ab …“ (mit Ende „… bis …“, ohne Vertragsbeginn nur „bis …“; ohne beide Grenzen leer). |
| Endet nach dem | optional. Der letzte Beleg entsteht am letzten Termin bis zu diesem Tag, danach ist der Dauerbeleg beendet. |
| Fällig Tage nach dem Termin | Trag ganze Tage von 0 bis 120 ein. Für Fälligkeit am Termin trägst du 0 ein. Ein leeres Feld verhindert das Speichern. |
| Vertrags- oder Kundennummer | steht als Rechnungsnummer an jedem Beleg, im Verwendungszweck einer [SEPA-Überweisung](belege-bezahlen.md#überweisen-sepa-datei) und des [GiroCodes](belege-bezahlen.md#überweisen-per-girocode) und hilft dem Bankabgleich. Mit [Platzhaltern](#platzhalter) steht der Zeitraum des Termins darin. |
| Bezahlung | wie am Beleg (siehe [Bezahlung](belege-bezahlen.md#bezahlung)). |

Jede Position hat ihre eigene **Kategorie**, die Vorlage selbst hat keine. Jeder Steuersatz ist je Kategorie einmal möglich. Ein Privatanteil gehört zu seiner Position, so haben etwa Miete und Arbeitszimmer je einen nach Fläche zum selben Satz. **Position hinzufügen** übernimmt die Kategorie der letzten Position mit einem Satz, den es dort noch nicht gibt. Ist dort jeder Satz vergeben, wählst du die Kategorie an der neuen Position.

Eine **Beschreibung** ist optional und steht am Termin-Beleg an der Position; wie die [Jahresaufstellung für den Steuerberater](pauschalen.md#jahresaufstellung-für-den-steuerberater) sie verwendet, steht dort. Die Beschreibung gilt für künftig erzeugte Termin-Belege; eine nachträglich am Dauerbeleg eingetragene Beschreibung tragen schon erzeugte Termin-Belege nicht an der Position, sie stehen unter dem Namen des Dauerbelegs, bis du sie im [Beleg](#beträge) änderst.

Mit [**⋯ › Privatanteil nach Fläche**](#nach-fläche) legst du unter der Position eine Entnahme an oder ersetzt ihren bisherigen Privatanteil. Die folgenden Belege tragen sie, schon erzeugte bleiben, wie sie sind. Unter **Brutto** steht in der Liste der ganze Betrag je Termin, betrieblicher Teil und Entnahme zusammen.

### Platzhalter

In **Vertrags- oder Kundennummer**, **Beschreibung der Positionen** und **Notiz an jedem Beleg** ersetzt Haben beim Anlegen jedes Belegs die Platzhalter `{monat}`, `{jahr}`, `{quartal}` und `{zeitraum}` aus den [wiederkehrenden Rechnungen](rechnungen.md#wiederkehrende-rechnungen).

- Bezug ist der Termin des Belegs: „Prämie {quartal} {jahr}“ wird beim Termin am 10.12.2026 zu „Prämie Q4 2026“, `{zeitraum}` zu „Dezember 2026“, auch bei wöchentlichen Terminen der Monat, nicht die Woche.
- Einsetzen wie in den [Belegtexten](rechnungen-texte.md#platzhalter), mit **{ } Platzhalter** oder `{`. Das Menü zeigt den Wert zum nächsten Termin.
- Die Vorlage behält die Platzhalter; unter **Nächster Beleg** zeigt das Formular Termin, Betrag, Rechnungsnummer und deine Notiz zum nächsten Termin.
- Deckt eine Zahlung einen anderen Zeitraum ab als den des Termins, etwa ein Abo für den Folgemonat, schreib ihn ohne Platzhalter.
- Der Bankabgleich findet die Rechnungsnummer im Verwendungszweck nur ganz, samt Zeitraum. Nennt eine Lastschrift nur die Vertragsnummer, schreib den Zeitraum in die Notiz statt in die Nummer.

### Was zu jedem Termin entsteht

Haben prüft stündlich, ob ein Termin fällig ist; der Knopf **… fällige Belege jetzt anlegen** in der Liste nennt die Zahl der Belege, die er anlegt, nicht die der Vorlagen, und öffnet die Rückfrage mit der Zahl der Belege, den betroffenen Vorlagen sowie dem ersten und letzten Termin. Erst die Aktion der Rückfrage startet den Lauf; **Abbrechen** legt nichts an. Verpasste Termine, etwa weil Haben aus war, holt der Lauf mit ihrem Datum nach.

- **Ein Beleg „Zu prüfen“** mit Lieferant, Vertragsnummer, Termin als Belegdatum, Fälligkeit, Bezahlung und den Positionen der Vorlage. In der Liste steht er mit „Dauerbeleg“. Du buchst ihn wie jeden Beleg, auch im Bankabgleich mit **Buchen und zuordnen**.
- **Der Vertrag als Datei des Belegs.** Die GoBD verlangen zu jeder Buchung einen Beleg; bei Miete ersetzt der Mietvertrag die monatliche Rechnung. Im [Jahresarchiv](auswertungen.md) liegt er bei jedem Beleg.
- **Höchstens ein Beleg je Termin**, bei Monaten je Monat, auch nach einem Neustart.

Einen ungebuchten Beleg aus einem Dauerbeleg kannst du [löschen](#löschen), etwa für einen mietfreien Monat; Haben legt ihn nicht neu an.

### Vorsteuer nur mit Steuerausweis oder als Kleinbetragsrechnung

- Vorsteuer ziehst du nur aus einer Rechnung ab, die die Umsatzsteuer gesondert ausweist (§ 15 Abs. 1 Satz 1 Nr. 1 und § 14 Abs. 4 Satz 1 Nr. 8 UStG).
- Bei einer Kleinbetragsrechnung bis 250 € wirkt der angegebene Steuersatz wie der gesonderte Ausweis (§ 33 UStDV, UStAE 14c.2 Abs. 1 Satz 10).
- Ein Vertrag gilt als Rechnung, wenn er die Pflichtangaben enthält, bei Miete etwa ein Mietvertrag mit Steuerbetrag nach einer Option zur Umsatzsteuer (§ 9 UStG), oder eine Dauerrechnung des Leasinggebers.

Unter **Umsatzsteuer im Dokument** wählst du, was das Dokument zur Steuer sagt:

- **Gesondert ausgewiesen:** Du trägst Netto (oder **Brutto**) und Umsatzsteuer je Satz ein.
- **Kleinbetragsrechnung**, nur Endbetrag und Steuersatz, höchstens 250 € je Termin: etwa ein Abo „11,90 € monatlich inkl. 19 % USt“. Der Vertrag ist zusammen mit dem Zahlungsbeleg die Rechnung über den einzelnen Termin (§ 31 Abs. 1 UStDV, entsprechend nach UStAE 14.6 Abs. 2); die Grenze gilt deshalb je Termin, über alle Sätze. Du trägst nur das **Brutto** ein. Über 250 € braucht es ein Dokument mit Steuerausweis.
- **Nicht ausgewiesen:** Du trägst je Position nur den **Betrag** ein, etwa für steuerfreie Miete (§ 4 Nr. 12 UStG) oder Versicherungsbeiträge. Der Satz steht fest auf 0 %. Enthält eine ältere Vorlage in derselben Kategorie mehrere Steuersätze, behält sie beim Öffnen ihre bisherigen Sätze.

Gebucht wird wie jeder Beleg; ohne Vorsteuerabzug brutto als Aufwand.

### Ändern, pausieren, beenden

- **Ändern** gilt nur für künftige Belege; angelegte behalten Felder, Beträge und Datei. Eine neue Datei (Nachtrag, neue Dauerrechnung nach einer Mieterhöhung) lädst du unter **Neuer Vertrag oder Nachtrag** hoch. Zwischen Wochen und Monaten wechselst du nur, solange noch kein Beleg entstanden ist.
- **⋯ › Pausieren** hält den Dauerbeleg an. **⋯ › Fortsetzen** macht beim ersten Termin ab heute weiter; Termine aus der Pause holst du nach, indem du **Nächster Beleg am** zurücksetzt.
- **⋯ › Beenden** stoppt die Vorlage: Es entstehen keine Belege mehr, die angelegten bleiben. Bei **Beendet** stehen nur **Endet nach dem** (Ende verschieben) und die Datei zum Speichern; wer verlängert, verschiebt zuerst das Ende und setzt dann mit **⋯ › Fortsetzen** fort. Termine zwischen Beenden und Fortsetzen entstehen nicht. Alles andere änderst du erst nach dem Fortsetzen. Vorübergehend anhalten geht mit **Pausieren**.
- In der Liste stehen die laufenden Dauerbelege nach ihrem nächsten Termin, darunter die pausierten, zuletzt die beendeten.
- **⋯ › Vorlage löschen** geht nur, solange kein Beleg aus der Vorlage entstanden ist.
- Aus sevDesk übernommene Dauerbelege kommen angehalten an ([Umzug aus sevDesk](sevdesk.md#vorlagen-für-wiederkehrende-belege)); einer ohne Datei lässt sich erst fortsetzen, wenn du den Vertrag hochgeladen hast (bei beendet im Block **Ende verschieben**).

## Beleg duplizieren

Kaufst du beim selben Lieferanten immer wieder Ähnliches, aber nicht in festen Abständen, nimmst du einen früheren Beleg als Vorlage: auf seiner Seite im Menü **⋯** **Beleg duplizieren** und die Datei des neuen Belegs wählen. Haben legt damit einen Beleg „Zu prüfen“ an und öffnet ihn.

- **Übernommen:** Lieferant, Positionen mit Kategorie und eigenem Konto, Angaben zur Anlage, Bezahlung, Privatanteil, § 13b oder Erwerb, Währung und die Beträge je Steuersatz, bei einer [Abrechnung über einen Zeitraum](#abrechnung-über-einen-zeitraum) auch der Merker mit ihren Kostenpositionen, dazu ein abweichender [Vorsteueranteil](#anteiliger-vorsteuerabzug), bei mehreren Betrieben nur ein abweichender Anteil je Steuersatz eines älteren Belegs (sperrt das Buchen). Hast du die Firmendaten seitdem geändert, etwa nach dem Ende der Kleinunternehmerregelung, prüfe ihn. Decken die Positionen einen Steuersatz nicht ganz, wird der Rest eine Position ohne Kategorie. Ergeben sie mehr als der Steuersatz, dupliziert Haben nicht. Korrigiere dann zuerst den Beleg.
- **Neu:** Das Belegdatum ist heute; Rechnungsnummer, Fälligkeit, Leistungszeitraum und Notiz sind leer.
- **Nicht ausgelesen** wird die neue Datei, auch keine E-Rechnung. Die lädst du besser normal hoch; Kategorie und Bezahlung kommen dann aus den [Vorschlägen](#vorschläge-aus-früheren-belegen).

## E-Rechnungen

Haben liest diese Formate:

| Format | Erkennung | Quelle in der Liste |
| --- | --- | --- |
| ZUGFeRD 2.x / Factur-X | PDF mit eingebetteter XML-Datei | ZUGFeRD |
| ZUGFeRD 1.0 | PDF mit eingebetteter XML (`CrossIndustryDocument`) | ZUGFeRD |
| XRechnung als PDF-Anhang | PDF mit eingebetteter `xrechnung.xml` | ZUGFeRD |
| XRechnung CII | XML-Datei mit Wurzel `CrossIndustryInvoice` | XRechnung |
| XRechnung UBL | XML-Datei mit Wurzel `Invoice` oder `CreditNote` | XRechnung |

Übernommen werden:

- Lieferant und seine USt-IdNr., Rechnungsnummer, Rechnungsdatum, Leistungszeitraum, Fälligkeit und Währung,
- die Beträge je Steuersatz und der Gesamtbetrag als Gesamt laut Beleg; Gutschriften mit Minus,
- die Rechnungszeilen als Positionen mit Beschreibung, solange sie je Steuersatz zum Netto passen und nicht Plus und Minus mischen; sonst bleibt es bei einer Position je Steuersatz, und ein Hinweis am Beleg nennt den Grund (etwa einen Gesamtrabatt auf keiner Zeile),
- ein [eigener Satz](#eigener-steuersatz) bis 25 % mit seinem Betrag; ein Hinweis bittet, ihn zu prüfen und zu bestätigen,
- Fremdwährung als Originalbeträge, umgerechnet mit dem Umsatzsteuer-Umrechnungskurs des Monats ([Fremdwährung](belege-ausland.md#fremdwährung)).

Lässt sich eine hochgeladene XML-Datei nicht als E-Rechnung lesen, steht der Fehler am Beleg. Bei einem PDF, dessen eingebettetes XML nicht lesbar ist, geht Haben weiter zur KI-Auslesung. Eine E-Rechnung bringt keine Kategorie mit; Kategorie und Bezahlung kommen aus den [Vorschlägen aus früheren Belegen](#vorschläge-aus-früheren-belegen).

## KI-Auslesung

Die KI-Auslesung ist optional. Sie liest PDFs und Fotos (JPEG, PNG, WebP) mit Claude, OpenAI, OpenRouter oder einem eigenen Modell; welcher Anbieter gilt und wie du ihn einrichtest, steht unter [KI-Auslesung von Belegen](einrichtung.md#ki-auslesung-von-belegen). Ohne Anbieter funktioniert alles andere weiter, auch das Lesen von E-Rechnungen.

Claude erhält das PDF als Datei. An einen OpenAI-kompatiblen Dienst sendet Haben standardmäßig die ersten vier Seiten als Bilder und den auslesbaren Text aller Seiten in Reihenfolge, insgesamt bis zu 40.000 Zeichen. So kann etwa der Endbetrag auf Seite 6 mitkommen. Bei einem Scan ohne Textschicht fehlt diese Seite, wenn sie außerhalb der [Bildgrenze](installation-konfiguration.md#umgebungsvariablen) (`EXTRACTION_MAX_PAGES`) liegt. Haben weist am Beleg auf fehlende Seiten und auf gekürzten oder nicht rechtzeitig gelesenen Text hin.

Mit dem Beleg gehen eine feste Anweisung und die Liste der Ausgabenkategorien an den Dienst, sonst nichts aus deiner Buchhaltung. HEIC-Fotos und XML-Dateien gehen nicht an die KI.

Die KI liefert die Belegfelder, die Zeilen, einen IBAN-Vorschlag und, wenn der Beleg sie nennt, Anschrift und E-Mail des Rechnungsstellers für den neuen Kontakt. Die IBAN steht nur als Vorschlag am Lieferanten (siehe [So gehst du vor](#so-gehst-du-vor)) und geht nie in eine Überweisung. Haben prüft Summen, Vorzeichen, Rundung und Währung und schreibt Auffälligkeiten als Hinweis an den Beleg, dazu den Hinweis der KI zu unklaren Stellen. Hat Haben einen Betrag auf Cent gerundet, ist er gerechnet und nicht abgelesen: Prüfe ihn am Beleg.

Die erkannten Zeilen werden **Positionen** mit ihrer Beschreibung; lässt der Beleg keine erkennen, gibt es eine Position je Steuersatz. Einen Abschlagsplan mit gleich hohen Raten liest die KI als eine Zeile je Rate; die Summe der Raten ist der Betrag am Beleg. Ein [Privatanteil](#privatanteil) aus den Firmendaten gilt gleich für jede Zeile.

Die KI bucht nie selbst. Ein ausgelesener Beleg bleibt „Zu prüfen“, bis du ihn mit **Buchen** bestätigst; eine [Vorlagegrundlage](#anhänge-die-kein-beleg-sind) steht „In Vorlage übernommen“ oder „Abgelegt“ und wird nie gebucht. **Mit KI neu auslesen** im Menü **⋯** wiederholt die Auslesung, solange der Beleg nicht gebucht ist, und überschreibt Felder und Positionen; an einer Vorlagegrundlage steht der Punkt gesperrt da und nennt den Grund. Fehler, etwa ein ungültiger Schlüssel oder eine Zeitüberschreitung, stehen am Beleg, der dann „Prüfen“ heißt; eine Vorlagegrundlage bleibt auch dann „In Vorlage übernommen“ oder „Abgelegt“.

### Warteschlange und Grenzen

Haben liest höchstens so viele Belege gleichzeitig aus, wie unter **Parallele Anfragen** eingestellt ist (Vorgabe 4). Neu Hochgeladene, auch per E-Mail und REST-API, und **Mit KI neu auslesen** kommen vor allen Wartenden dran.

Über der Liste steht, wie viele Belege warten, ausgelesen werden und fehlgeschlagen sind:

- **Anhalten** und **Fortsetzen:** Laufende Belege werden noch fertig, die übrigen warten, auch über einen Neustart hinweg.
- **Neu auslesen** für die markierten ungebuchten Belege und **Fehlgeschlagene neu auslesen** für die angezeigten. Ein zweiter Lauf hilft auch ohne Fehler, denn ein Modell liefert nicht immer dasselbe.

Unter **Einstellungen › KI-Assistenten und API › Grenzen der Belegauslesung** stellst du die parallelen Anfragen und das Kontingent deines Anbieters ein: Tokens je Anfrage, Anfragen pro Minute und Tokens pro Minute, je optional.

Haben schickt eine Anfrage erst, wenn sie alle gesetzten Grenzen einhält; eine, die allein schon darüber liegt, schickt es nicht und nennt den Grund am Beleg. Meldet der Dienst trotzdem „ausgelastet“, steht der Fehler am Beleg, und Haben fragt nicht von selbst erneut.

## Vorschläge aus früheren Belegen

Kategorie und Bezahlung schlägt Haben aus allen gebuchten Belegen desselben Lieferanten vor, ohne KI-Modell. Erkannt wird der Lieferant am gewählten Kontakt, an der USt-IdNr. oder am Namen. Stornierte Belege zählen nicht. Bei der Kategorie haben diese Vorschläge Vorrang vor dem der KI.

- **Kategorie:** die häufigste, bei Gleichstand die zuletzt gebuchte, bei mehreren Zeilen für jede Zeile.
- **Bezahlung:** nur wenn sie mindestens zweimal und bei mehr als der Hälfte der Belege so gebucht wurde.

Über den Positionen bzw. unter **Bezahlung** steht, wie oft und wann zuletzt, etwa „Bisher 7 von 9 Belegen als Software und Lizenzen (6837) gebucht, zuletzt am 03.11.2026“.

- Mit **für Positionen ohne Kategorie übernehmen** setzt du die Kategorie dort, wo noch keine steht; die Bezahlung übernimmst du mit **übernehmen**.
- Liest Haben einen Beleg aus einer E-Rechnung oder mit der KI aus, trägt es beides gleich ein.

Für Bankumsätze ohne Beleg lernt der [Bankabgleich](bank.md#vorschläge-ohne-rechnung-und-geldtransit) auf dieselbe Weise.

## Eigene Ausgangsrechnung erkennen

Lädst du eine Rechnung hoch, die du selbst ausgestellt hast, etwa das PDF aus einem Shop, ist das keine Ausgabe.

- **Vergleich:** Haben vergleicht E-Rechnung, Text im PDF und KI-Auslesung mit deinen [Firmendaten](einrichtung.md) (USt-IdNr., Steuernummer, IBAN, Name und PLZ) und mit deinen festgeschriebenen Rechnungen.
- **Hinweis:** Spricht genug dafür, steht am Beleg „Das ist eine eigene Ausgangsrechnung, keine Ausgabe“ oder „vermutlich …“ mit den Gründen, und Haben schlägt keine Kategorie vor. Gebucht oder gelöscht wird nichts.

Laufende Rechnungen aus einem anderen Programm übernimmst du unter [Rechnungen aus einem Fremdsystem](rechnungen.md#rechnungen-aus-einem-fremdsystem). Ein offener Beleg mit derselben Datei ist danach **Abgelegt** und verweist auf die Rechnung.

### Erhaltene Gutschrift

Hat dein Kunde die Rechnung als **Gutschrift** ausgestellt (Gutschriftverfahren), ist sie für dich keine Ausgabe, sondern deine Ausgangsrechnung. Haben erkennt sie am Wort „Gutschrift“ im Titel und an deiner Steuernummer oder USt-IdNr. als Angaben des Leistenden, eine E-Rechnung am Typ 389. Am Beleg steht dann „Das ist eine Gutschrift deines Kunden an dich, keine Ausgabe“ (oder „vermutlich …“) mit **Als Gutschrift übernehmen**; die Datei geht ohne zweiten Upload nach **Rechnungen › Zu übernehmen**, danach ist der Beleg **Abgelegt**. Wie du sie prüfst und buchst, steht unter [Erhaltene Gutschrift](rechnungen.md#erhaltene-gutschrift).

## Anhänge, die kein Beleg sind

Mit der Rechnung kommen oft AGB, eine Widerrufsbelehrung, ein Lieferschein ohne Beträge oder das Prüfprotokoll zu einer E-Rechnung. Erkennt die [KI-Auslesung](#ki-auslesung) so ein Dokument, steht am Beleg „Laut KI kein Beleg:“ mit dem Grund, wenn die KI einen nennt, und in der Liste „Kein Beleg?“ statt „Zu prüfen“; der Filter **Kein Beleg** zeigt sie, solange sie in keiner Vorlage stehen. Ein [Dauerbeleg](#dauerbelege) mit derselben Datei macht sie „In Vorlage übernommen“. Übernommen wird nur der Absender.

Das gilt auch für ein Anschreiben, das nur eine künftige Zahlung ankündigt — eine Vertragsbestätigung, ein Willkommensschreiben, ein Abschlagsplan mit Abschlag, Rate oder Vorschreibung ohne Entgelt und ohne ausgewiesene Steuer: Trägt es keine eigene Rechnungsnummer, ist der genannte Betrag keine Ausgabe, und die Vertrags- oder Kundennummer steht dann nicht als Rechnungsnummer am Beleg, wenn die KI sie auch als Vertrags-, Kunden- oder Zählernummer meldet.

Ein Abschlagsplan mit Entgelt und ausgewiesener Steuer kann dagegen die Rechnung über die Abschläge sein (§ 14 Abs. 4 UStG mit § 31 Abs. 1 UStDV): Er bleibt dann ein Beleg, auch ohne eigene Rechnungsnummer, und seine Beträge sind eine Ausgabe. Nennt er ein Entgelt, weist aber keine Steuer aus (etwa als Kleinunternehmer), entscheidet die eigene Rechnungsnummer: mit eigener Nummer ist er ein Beleg, ohne sie ein Anschreiben. Eine Abschlagsrechnung bleibt ebenfalls ein Beleg: mit eigener Rechnungsnummer immer, mit der Vertrags- oder Kundennummer als Rechnungsnummer nur, solange die KI den Betrag nicht als künftige Forderung meldet.

Trägt ein solches Anschreiben doch eine eigene Rechnungsnummer, bleibt es ein Beleg; am Beleg steht dann „Angekündigter Abschlag, keine abgerechnete Leistung“. Denselben Hinweis trägt der Abschlagsplan mit ausgewiesener Steuer und ebenso das Anschreiben zum ersten Abschlag, auch wenn die KI es als Beleg erfasst und seine Beträge vorschlägt: Der Hinweis sagt, dass darin keine Leistung abgerechnet ist, und ändert an der Einordnung nichts.

Hat ein Beleg den Hinweis „Laut KI kein Beleg“ und beginnt sein Dateiname mit einem gültigen Datum `JJJJ-MM-TT` (etwa `2022-07-06 Mietvertrag.pdf`), steht es als Belegdatum am Beleg, damit ein Vertrag ohne Datum im Text gleich eines hat. Bei einem gewöhnlichen Beleg zählt nur das gelesene Datum, nie der Dateiname.

Ein Beleg mit dem Hinweis „Angekündigter Abschlag, keine abgerechnete Leistung“ **oder** „Laut KI kein Beleg“ (etwa ein Vertrag, ein AGB-Heft oder ein Anschreiben) ist eine **Vorlagegrundlage**, sobald ein [Dauerbeleg](#dauerbelege) mit derselben Datei besteht: Dann gilt er als **In Vorlage übernommen**, wird nie gebucht und zeigt „Abschlag laut Schreiben“ statt Positionen, sofern ein positiver Betrag gelesen wurde; ein negativer steht unter „Betrag laut Schreiben“ mit dem Hinweis, dass das eine Gutschrift oder ein Lesefehler sein kann; gebucht wird über den Dauerbeleg.

Die Zeilen für den Abschlag sind die gespeicherten Positionen des Belegs; ein Privatanteil als Unterzeile („davon privat“, nach Fläche oder Prozentsatz) zählt dabei zur Position — die Rate ist betrieblicher Anteil plus Privatanteil. Nur wenn der Beleg keine einzige gespeicherte Position hat — Altbestand aus der Zeit vor den Positionen oder die Positionen in **Belegangaben korrigieren** geleert und gespeichert — stammen sie aus der rohen KI-Auslesung. Sind es gleich hohe positive Raten und ergeben sie den Betrag, steht die Anzahl daneben, etwa „(12 × 119,00 €)“. Einen **Buchen**-Knopf gibt es dort nicht.

Bei **In Vorlage übernommen** steht eingeklappt **Belegangaben korrigieren** — mit gelesenem positivem Betrag unter „Abschlag laut Schreiben“, mit negativem unter „Betrag laut Schreiben“ samt Hinweis „Gutschrift oder Lesefehler“, ohne Betrag unter der Karte „Vorlagegrundlage“. Darin lassen sich die Positionen ändern, etwa zwölf gleiche Abschläge statt eines Monatsbetrags; gespeichert wird nur die Anzeige des Belegs. Der Dauerbeleg und seine Termine bleiben unberührt, gebucht wird weiterhin über den Dauerbeleg, und der Beleg bleibt gesperrt für Buchen und Löschen.

Bei einer „Kein Beleg?“-Vorlagegrundlage nimmt Speichern mit Beträgen den Hinweis „Laut KI kein Beleg“ weg; der Beleg ist danach wieder normal statt gesperrt. Das gilt nur, wenn die Einstufung am Flag „kein Beleg“ hing: Hat die KI eine künftige Forderung oder einen Abschlag gemeldet, bleibt die Ableitung bestehen — der Beleg bleibt dann **In Vorlage übernommen** und wird über den Dauerbeleg gebucht.

Legst du einen [Dauerbeleg](#dauerbelege) an oder hinterlegst eine neue Datei, deren Inhalt zu einem offenen Original mit dem Hinweis „Angekündigter Abschlag“ oder „Kein Beleg?“ passt, fragt Haben vor dem Speichern: „Dieser Beleg wird Vorlagegrundlage und danach gesperrt — jetzt sichten/korrigieren?“ Mit **Abbrechen** wird nichts gespeichert; mit **Trotzdem speichern** entsteht der Dauerbeleg und das Original ist danach **In Vorlage übernommen**. Besteht schon ein Dauerbeleg mit derselben Datei oder ist das Original abgelegt, entfällt die Rückfrage.

Eine echte Rechnung bleibt „Zu prüfen“, auch wenn ihre Datei an einem Dauerbeleg hängt. Alternativ legst du ein Original unter **⋯ › Ablegen — kein Buchungsbeleg** ab; das lässt sich rückgängig machen. Termin-Belege sind nie Vorlagegrundlage, und ein solches Original lässt sich nicht löschen, solange die Vorlage besteht.

Solange ein Beleg mit dem Hinweis „Angekündigter Abschlag, keine abgerechnete Leistung“ oder „Laut KI kein Beleg“ offen ist und an keiner Vorlage mit derselben Datei hängt, steht bei [eingeblendeten](einrichtung.md#bereiche-ausblenden) Dauerbelegen im Menü **⋯ › Als Vorlage anlegen**: Haben öffnet das Formular eines Dauerbelegs, vorbelegt aus der Auslesung. Nach dem Speichern ist der Beleg **In Vorlage übernommen**.

- **Vorbelegt:** Lieferant, Beträge samt Steuersatz, Kategorie und Beschreibung. Die Datei bleibt die des Belegs, ein zweiter Upload entfällt.
- **Fremdwährung:** Die Beträge stehen auf Euro umgerechnet im Formular, nicht die Zeilen der Auslesung in der Belegwährung; ohne lesbare Beträge bleibt die Zeile leer.

Gelöscht oder gebucht wird nichts von selbst: Du [löschst](#löschen) den Beleg oder legst ihn ab. Trägst du bei „Laut KI kein Beleg“ Beträge ein und speicherst, fällt nur dieser Hinweis weg; danach gilt er als Beleg, solange die KI keine künftige Forderung und keinen Abschlag gemeldet hat. Sonst bleiben Hinweis und Einordnung stehen; an einem Dauerbeleg mit derselben Datei bleibt er „In Vorlage übernommen“ und wird über den Dauerbeleg gebucht.

## Kategorien

Die Kategorie bestimmt das Aufwandskonto.

- **Kontonummer:** Hinter der Bezeichnung steht in Klammern die Nummer im Kontenrahmen der Firma, etwa „Telefon (6805)“ in SKR04 und „Telefon (4920)“ in SKR03; „6805“ oder „Telefon“ finden die Kategorie, ebenso ein Stichwort wie „Karton“ für Verpackungsmaterial. Bei „Anlagegut“ steht keine, gebucht wird auf das Anlagekonto der Art.
- **Eigenes Konto:** Ein [eigenes Konto](buchhaltung.md#eigene-konten) steht direkt unter seiner Kategorie, etwa „Telefon: Mobilfunk (4926)“. Wählst du es, gilt seine Kategorie mit, und Haben bucht auf seine Nummer.
- **Gruppe:** Jede Kategorie gehört zu einer Gruppe (Büro und IT, Räume und Ausstattung, Reisen, Fahrzeug, Werbung und Bewirtung, Beratung und Weiterbildung, Versicherungen und Beiträge, Personal, Waren und Fremdleistungen, Sonstiges, Anlagegut und Zoll). Sie ordnet nur die Liste.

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
| Versicherungen | 4360 | 6400 |
| Beiträge | 4380 | 6420 |
| Sonstiger Aufwand | 4900 | 6300 |
| Miete für Geschäftsräume | 4210 | 6310 |
| Arbeitszimmer (häuslich) | 4288 | 6348 |
| Miete für Geräte und Ausstattung (ohne Kfz) | 4960 | 6835 |
| Leasing für Geräte und Ausstattung (ohne Kfz) | 4965 | 6840 |
| Sonstiger Betriebsbedarf | 4980 | 6850 |
| Entsorgung | 4969 | 6859 |
| Reparatur und Instandhaltung (Ausstattung, ohne EDV und Kfz) | 4805 | 6470 |
| Beiträge zur Berufsgenossenschaft | 4138 | 6120 |
| Versorgungskassen (Altersversorgung der Arbeitnehmer) | 4160 | 6150 |
| Kfz: Laden, Tanken, Wartung | 4530 | 6530 |
| Kfz: Versicherung | 4520 | 6520 |
| Kfz: Steuer | 4510 | 7685 |
| Kfz: Reparaturen | 4540 | 6540 |
| Kfz: Leasing | 4570 | 6560 |
| Kfz: sonstige Kosten (was nicht Laden, Tanken, Versicherung, Steuer, Reparatur oder Leasing ist) | 4580 | 6570 |
| Anlagegut (wird abgeschrieben) | Anlagekonto je Art | Anlagekonto je Art |
| Einfuhrumsatzsteuer (Bescheid des Zolls), kein Aufwand, siehe [Einfuhrumsatzsteuer](belege-ausland.md#einfuhrumsatzsteuer) | 1588 | 1433 |

**Verpackungsmaterial** und **Ausgangsfrachten** gehören zu den Kosten der Warenabgabe. **Ausgangsfrachten** ist der Versand der Ware an deine Kunden, **Porto** die Post deiner Verwaltung.

**Bezugsnebenkosten** sind Fracht und Versand, die du für den Einkauf von Ware zahlst, etwa die Lieferung eingekaufter Handelsware oder von Ersatzteilen zum Weiterverkauf. Fracht zu Hardware oder einem Anlagegut gehört zu dessen Anschaffungskosten. Bezugsnebenkosten zählen in der Anlage EÜR in derselben Zeile wie der **Wareneinkauf** (einschließlich der Nebenkosten), in der BWA beim Material- und Wareneinkauf. Anders als beim Wareneinkauf kann bei Fracht aus dem Ausland die Steuerschuldnerschaft nach [§ 13b](belege-ausland.md#reverse-charge-als-leistungsempfänger--13b) gelten.

**Zölle und Einfuhrabgaben** sind der Zoll aus dem Bescheid bei der Einfuhr aus einem Drittland. Er trägt keine Umsatzsteuer: Trage ihn als Betrag zu 0 % ein. Die Einfuhrumsatzsteuer desselben Bescheids buchst du getrennt mit der Kategorie [Einfuhrumsatzsteuer](belege-ausland.md#einfuhrumsatzsteuer), denn nur sie ist Vorsteuer (Kz 62); beides in einem Beleg geht noch nicht.

Der Zoll zählt in Anlage EÜR und BWA wie die Bezugsnebenkosten. Bei Waren zum Weiterverkauf gehört er zu den Anschaffungskosten (§ 255 Abs. 1 HGB); lass dir von der Steuerberatung bestätigen, ob du ihn so buchst. Zoll auf Hardware oder ein Anlagegut gehört zu dessen Anschaffungskosten und hat hier keine Kategorie.

**Entsorgung** ist die Abholung von Müll, Bauschutt oder Altgeräten, etwa ein Container oder eine Rechnung des Wertstoffhofs (DATEV „Aufwendungen für Abraum- und Abfallbeseitigung“). Hast du schon ein [eigenes Konto](buchhaltung.md#eigene-konten) auf 4969 bzw. 6859 angelegt, meldet „Kette prüfen“ es unter [Kontenkollisionen](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel). Solange es besteht, auch archiviert, zählt Haben alles auf dieser Nummer wie seine Elternkategorie, auch Belege mit **Entsorgung**. Zeigt noch kein Beleg, keine Bankzuordnung und keine Buchung darauf, lösche es; sonst kläre den Umgang mit deiner Steuerberatung.

**Berufsgenossenschaft** und **Versorgungskassen** sind Personalaufwand: Beiträge und betriebliche Altersversorgung für deine Arbeitnehmer (§ 4c EStG). Deine eigene Altersvorsorge als Inhaber ist keine Betriebsausgabe (§ 12 Nr. 1 EStG), sondern privat; buche sie als Position mit der Kategorie **Privatentnahme** oder gar nicht. Die Beiträge zu einer freiwilligen Unternehmerversicherung bei der Berufsgenossenschaft für dich selbst gehören zu **Beiträge**.

**Bewirtung** von Geschäftspartnern zählt zu 70 % als Betriebsausgabe, die Vorsteuer voll; die Aufteilung macht die EÜR.

**Geschenke** an Geschäftspartner:

- Bis 50 € je Empfänger und Jahr (bis 2023: 35 €) sind sie abziehbar; die Grenze gilt netto, ohne Vorsteuerabzug brutto ([§ 9b Abs. 1 EStG](https://www.gesetze-im-internet.de/estg/__9b.html)).
- Teurere buchst du mit der Kategorie **Geschenke an Geschäftspartner (über 50 € je Empfänger und Jahr, nicht abziehbar)**: brutto, ohne Vorsteuer ([§ 15 Abs. 1a UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)). Sie mindern den Gewinn nicht ([§ 4 Abs. 5 Satz 1 Nr. 1 EStG](https://www.gesetze-im-internet.de/estg/__4.html)); die Anlage EÜR führt sie nur in der Spalte „nicht abziehbar“ ([Anleitung zur Anlage EÜR 2025](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025), [Jahreserklärung](jahreserklaerung.md#anlage-eür)). Was dabei nicht geht, steht unter [Grenzen](#grenzen).
- Früher als Privatentnahme gebuchte Geschenke bleiben so: Der Gewinn ist derselbe.

Mit **Anlagegut** wird der Beleg nicht zum Aufwand, sondern legt beim Buchen eine Anlage im Verzeichnis an, die über die Nutzungsdauer abgeschrieben wird. Das Formular fragt dann nach Bezeichnung, Art, Abschreibung und Nutzungsdauer. Mehr unter [Anlagen und AfA](anlagen.md).

> [!IMPORTANT]
> Kategorien und Konten sind ein Vorschlag für typische Freiberufler-Ausgaben. Gleiche sie vor dem Echtbetrieb mit deiner Steuerberatung ab, besonders Hardware (GWG-Grenze) und Reisekosten.

## Beträge

Unter **Positionen** steht je Position, was auf dem Beleg steht: **Kategorie**, **Beschreibung**, Betrag und **Satz**; hat die Firma [Kostenstellen](buchhaltung.md#kostenstellen), dazu das Feld **Kostenstelle**.

- **Brutto oder netto:** Du gibst die Beträge brutto ein oder schaltest oben rechts auf **Netto**. Das Umschalten ändert keinen Betrag. Beim Wechsel auf Brutto verteilt Haben Rundungscent je Steuersatz auf die Positionen. Bei Eurobelegen bleibt diese Verteilung beim Speichern erhalten, soweit sie zur Steuer laut Beleg und zu den Privatanteilen passt. Wechselst du den Satz, bleibt der eingegebene Betrag, und Steuer und der andere Betrag ändern sich. Bei § 13b und beim innergemeinschaftlichen Erwerb stehen die Beträge netto. Hat die Auslesung (KI oder E-Rechnung) die Zeilen des Belegs gelesen, öffnet er auf **Netto**.
- **Positionen:** **Position hinzufügen** legt eine Position mit Kategorie, Satz und Privatanteil der vorigen an. In der Linie über jeder Position entfernt der Mülleimer sie, **⋯** daneben fügt eine darunter ein oder spaltet ihren [Privatanteil](#privatanteil) ab, bei Miete und beim Arbeitszimmer auch [nach Fläche](#nach-fläche). Am Griff vorn in der Linie verschiebst du eine Position.
- **Am Handy** ist jede Position ein Knopf mit Kategorie, Betrag und Satz. Tippen öffnet ihre Felder von unten, **Fertig** schließt sie wieder. Verschieben geht dort über das Menü des Griffs.
- **Ganz privat:** Im Einzelunternehmen und in der GbR wählst du die Kategorie **Privatentnahme**. Sind alle Positionen privat, bucht Haben den ganzen Beleg brutto als Entnahme ohne Vorsteuer; bei § 13b schuldest du die Umsatzsteuer trotzdem ([§ 13b Abs. 5 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html)). Zum Privatkauf aus dem EU-Ausland siehe [Erwerb](belege-ausland.md#innergemeinschaftlicher-erwerb--1a-ustg).
- **Gutschriften** gibst du mit Minus ein. Plus- und Minus-Positionen zum selben Steuersatz lassen sich speichern, aber außer bei einer [Abrechnung über einen Zeitraum](#abrechnung-über-einen-zeitraum) nicht buchen: Kürze statt einer Minus-Position die Position, zu der der Abzug gehört; einen Rabatt auf die ganze Rechnung verteilst du anteilig auf die Positionen.
- **Abrechnung über einen Zeitraum:** Eine Nebenkosten- oder Abschlagsabrechnung trägt als Betrag nur die Differenz aus Aufwand und geleisteten Vorauszahlungen: ein Guthaben mit Minus, eine Nachzahlung mit Plus. Die Betragszeilen sind die Kosten des Zeitraums; Haben teilt die Differenz im Verhältnis ihrer Nettokosten auf die Steuersätze und weist darauf hin. Die Vorauszahlungen buchst du bei der Zahlung.

Darunter stehen die Summen wie auf einer Rechnung: je Satz Netto und Umsatzsteuer, darunter **Gesamt**. In der Spalte **laut Beleg** trägst du ein, was auf dem Beleg steht:

- **Umsatzsteuer je Satz:** Leer folgt sie den Positionen. Weicht die Rechnung ab, etwa um einen Cent, trägst du ihren Betrag ein. Gebucht wird die Steuer je Satz genau so: maßgeblich ist der ausgewiesene Betrag (UStAE 14c.1 Abs. 9), höchstens aber die gesetzlich geschuldete Steuer. Was der Lieferant nur wegen des Ausweises schuldet (§ 14c UStG), weil er zu viel ausweist oder als Kleinunternehmer gar keine Steuer ausweisen darf, ist keine Vorsteuer (§ 15 Abs. 1 Satz 1 Nr. 1 UStG, UStAE 15.2 Abs. 1 Satz 1 und 2).
- **Gesamt:** Bei einem gewöhnlichen Beleg gleicht Haben die Positionen dagegen ab. Darunter steht „Stimmt mit dem Beleg“ oder was fehlt („10,91 € nicht verteilt“, mit **Rest als Position**) oder zu viel ist. **Buchen** springt zum Gesamt, bis es stimmt; leer prüft Haben nichts. Gebucht wird die Summe der Positionen. Bei einer Abrechnung über einen Zeitraum sind die Positionen die Kosten des Zeitraums und der Betrag die Differenz ([Abrechnung über einen Zeitraum](#abrechnung-über-einen-zeitraum)). Ausgelesene Werte sind getönt und gestrichelt umrandet, zum Vergleich mit dem Beleg.
- **Satz ohne Position:** Hat die Auslesung einen Satz gelesen, zu dem keine Position gehört (etwa 7 %, wo die Positionen 19 % haben), steht er als eigene Zeile mit seiner Steuer da. In ihrer Auswahl änderst du den Satz, die Steuer zieht mit. Der Mülleimer entfernt die Zeile. Der gelesene Satz kommt nach dem Speichern nicht wieder, auch nicht, wenn du seine Steuer leerst. Änderst du den Satz einer Position, steht ein gelesener Satz ohne Position gleich als eigene Zeile da. **Steuersatz vom Beleg** legt eine solche Zeile von Hand an. Solange sie einen Betrag trägt, hält **Buchen** an ihr an.

Passt eine Umsatzsteuer in **laut Beleg**, ausgelesen oder von Hand, nicht zu Netto × Satz, erscheint über dem Formular ein Hinweis, solange der Beleg nicht gebucht ist. Er nennt die ausgewiesene Steuer und zum Vergleich den gerechneten Wert, der nicht vom Beleg stammt. Ergeben die Positionen eine andere Steuer, steht sie dann auch in den Summen, klein als „gerechnet …“. Die Toleranz ist etwa ein halber Cent je Position. Rechnet Haben die Steuer selbst, gibt es keinen Hinweis. Die Prüfung nennt nur den Satz, nicht die Position, die falsch sitzt.

Auf einer Kleinbetragsrechnung bis 250 € stehen oft nur Endbetrag und Steuersatz (§ 33 UStDV). Den Endbetrag trägst du als Brutto der Position ein: Haben teilt ihn in Netto und Steuer auf (§ 35 Abs. 1 UStDV), kaufmännisch gerundet (11,90 € zu 19 % ergeben 10,00 € und 1,90 €).

Für Fahrausweise gilt das unabhängig vom Betrag (§ 34 und § 35 Abs. 2 UStDV):

- Steht auf dem Fahrschein kein Steuersatz, wählst du 7 %.
- Bei Flugscheinen gibt es Vorsteuer nur mit angegebenem Satz von 19 %.
- Bei grenzüberschreitenden Fahrten gibt es sie nur für den Inlandsanteil laut Bescheinigung des Beförderers.

### Eigener Steuersatz

Das Feld **Satz** bietet die Sätze an, die am Tag der Leistung galten (§ 27 Abs. 1 UStG): heute 19 %, 7 % und 0 %, vom 1. Juli bis 31. Dezember 2020 16 %, 5 % und 0 % ([§ 28 UStG](https://www.gesetze-im-internet.de/ustg_1980/__28.html)), mit eigenen [Vorsteuerkonten](buchhaltung-buchungssaetze.md#beleg-buchen). Ändert sich das Datum so, dass ein gewählter Satz nicht mehr gilt, ist er als eigener Satz markiert („Gilt nicht am Tag der Leistung.“).

Wer bei einem Land- oder Forstwirt einkauft, der nach Durchschnittssätzen versteuert, bekommt eine Rechnung mit dessen Durchschnittssatz, seit 2025 7,8 %, in der Forstwirtschaft 5,5 % ([§ 24 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__24.html)). Für dich ist diese Steuer abziehbare Vorsteuer ([§ 15 Abs. 1 Satz 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)). Der Satz ändert sich per Verordnung zum 1. Januar ([§ 24 Abs. 5 UStG](https://www.gesetze-im-internet.de/ustg_1980/__24.html), [Anlage 5](https://www.gesetze-im-internet.de/ustg_1980/anlage_5.html)), deshalb gibt es dafür keine feste Liste.

1. Den Satz ins Feld **Satz** tippen, 0,01 bis 25 % mit höchstens zwei Nachkommastellen, etwa „7,8“.
2. Den Haken **7,8 % ist der Durchschnittssatz eines Land- oder Forstwirts (§ 24 UStG)** setzen. Ohne ihn zählt die Vorsteuer nicht und Haben bucht nicht. Änderst du den Satz danach, setzt du den Haken neu.

Bestätige nur den Satz, der für den Umsatz gilt: Weist der Land- oder Forstwirt mehr aus, schuldet er den Mehrbetrag nach § 14c UStG, und abziehbar ist der nicht ([UStAE 24.9](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/VI-Sonderregelungen/Paragraf-24/inhalt.html) Satz 3, [UStAE 15.2](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-15/inhalt.html) Abs. 1 Satz 2). Die Vorsteuer geht auf **Abziehbare Vorsteuer** (SKR03 1570, SKR04 1400) und zählt in Kz 66. Ohne Vorsteuerabzug braucht es den Haken nicht.

Ausländische Umsatzsteuer, etwa 20 % aus Österreich, ist keine Vorsteuer (UStAE 15.2 Abs. 1 Satz 3): Dort wählst du 0 % und lässt die Steuer im Aufwand; erstatten lässt sie sich höchstens im Vergütungsverfahren ([§ 18 Abs. 9 UStG](https://www.gesetze-im-internet.de/ustg_1980/__18.html)).

<a id="auf-mehrere-kategorien-aufteilen"></a>
## Mehrere Kategorien auf einem Beleg

Stehen auf einer Rechnung Dinge, die auf verschiedene Konten gehören, etwa Handelsware, Softwarelizenzen und Bürobedarf, bekommt jeder Teil eine Position mit seiner Kategorie. Der Beleg bleibt einer, mit einer Datei, einem offenen Posten und einer Zahlung. Bis zu 50 Positionen; mehrere mit derselben Kategorie und demselben Satz sind erlaubt. Ein gebuchter Beleg lässt sich nicht mehr ändern: [Storniere](#stornieren-und-neu-erfassen) ihn und ändere die Positionen der Neuerfassung.

Beispiel, alles zu 19 %: 100,00 € Handelsware, 50,00 € Software und 20,00 € Bürobedarf ergeben 170,00 € netto, 32,30 € Vorsteuer und 202,30 € Zahlbetrag. Gebucht wird eine Buchung (SKR04 in Klammern):

| Konto | Soll | Haben |
| --- | ---: | ---: |
| 3200 (5200) Wareneinkauf | 100,00 | |
| 4964 (6837) Software und Lizenzen | 50,00 | |
| 4930 (6815) Bürobedarf | 20,00 | |
| 1576 (1406) Vorsteuer 19 % | 32,30 | |
| 1600 (3300) Verbindlichkeiten | | 202,30 |

- **Vorsteuer:** Haben verteilt die Vorsteuer des Satzes anteilig nach Netto auf seine Zeilen (3 × 33,33 € mit 19,00 € Vorsteuer ergeben 6,34 €, 6,33 € und 6,33 €). Die Voranmeldung zählt die Beträge je Satz wie bei einer Kategorie.
- **Zahlung und EÜR:** Der Beleg steht einmal in den offenen Posten. In der [EÜR](auswertungen.md) zählt jede Zahlung anteilig je Zeile in deren Kategorie.
- **Storno:** Ein [Storno](#stornieren-und-neu-erfassen) bucht alle Zeilen zurück; **Neu erfassen** übernimmt die Positionen.
- **Mit § 13b:** Auch ein Beleg mit § 13b kann mehrere Kategorien haben, etwa die Sammelrechnung eines Zahlungsdienstleisters mit Gebühren und Werbung; § 13b gilt dann für den ganzen Beleg. Die Buchung steht unter [Belege aus dem Ausland](belege-ausland.md#reverse-charge-als-leistungsempfänger--13b). Die Gebühren im Konto des Dienstleisters ordnest du mit [Alle offenen Gebühren … diesem Beleg zuordnen](bank-zahlungsdienstleister.md) zu.

Was mit mehreren Kategorien nicht geht, steht unter [Grenzen](#grenzen).

## Privatanteil

Den Privatanteil gibt es im Einzelunternehmen und in der GbR; bei einer GmbH oder UG fehlt er (siehe [Rechtsform](einrichtung.md#rechtsform-einzelunternehmen-gmbh-oder-ug)). Wird etwas auch privat genutzt, etwa der Handy- oder Internetvertrag:

1. Im Menü **⋯** der Position **Privatanteil abspalten** wählen (nicht bei Anlagen und Einfuhrumsatzsteuer). Darunter steht dann die Zeile **davon privat**.
2. Den Prozentsatz (0,01 bis 99,99) oder den Betrag eingeben. Es gilt das Feld, das du zuletzt geändert hast.

Der Satz hat bis zu zwei Nachkommastellen, etwa 81,63. Das ist eine Festlegung von Haben, keine gesetzliche Regel. Mehr Stellen rundet Haben nicht selbst: Das Feld meldet beim Verlassen das Ergebnis, etwa „Betrieblich 18,37 %, privat 81,63 %“, und lässt die Eingabe stehen. Gespeichert wird der Beleg erst, wenn der Satz höchstens zwei Nachkommastellen hat.

Gespeichert wird der Betrag, nicht der Satz. Ein eingetippter Satz mit Nachkommastellen öffnet deshalb danach als Betrag:

- Das Prozentfeld zeigt den Satz, den der Betrag ergibt, mit dem Hinweis „Gilt als Betrag“.
- Bis etwa 100 € kann er in der letzten Stelle abweichen, etwa 81,62 statt 81,63 bei 34,99 €. Die Beträge bleiben dieselben.
- Ergibt ein ganzer Prozentsatz dieselben Beträge, öffnet die Zeile mit ihm, etwa 82 % bei 1,00 €.

Bei Fremdwährung speichert Haben den privaten Nettobetrag in der Belegwährung. Zwei Bruttobeträge können dasselbe Netto ergeben. Bei 20,24 USD brutto (17,01 USD netto und 3,23 USD Steuer) ergeben zum Beispiel sowohl 10,11 als auch 10,12 USD privat ein Netto von 8,50 USD. Erkennt Haben beim Öffnen 50 %, zeigt es dafür 10,12 USD an. Wenn du diesen Betrag erneut eingibst, bleibt das private Netto bei 8,50 USD.

Für eine ganz private Position wählst du **Privatentnahme**. Beim gemischt genutzten Telefon teilt Haben zum Beispiel 47,60 € mit 20 % Privatanteil so auf:

```
4920 Telefon             32,00
1576 Vorsteuer 19 %       6,08
1800 Privatentnahmen      9,52   an  1600 Verbindlichkeiten   47,60
```

[Ohne Vorsteuerabzug](#ohne-vorsteuerabzug) wird der betriebliche Teil samt Steuer Ausgabe, im Beispiel 38,08 €. Gerundet werden Brutto- und Steueranteil je kaufmännisch: 40 % von 34,99 € mit 5,59 € Steuer sind 14,00 € Entnahme mit 2,24 € Steuer; abziehbar bleiben 3,35 €.

Vorgaben je Kategorie stellst du in den [Einstellungen](einrichtung.md#privatanteile) ein (Telefon, Internet). Wählst du eine solche Kategorie, schlägt Haben den Anteil unter der Position vor: **Privatanteil 40 %** legt die Zeile an, **Nur betrieblich** blendet den Vorschlag aus. Bei Anlagegütern gibt es keinen Privatanteil; für Firmenwagen mit mehr als 50 % betrieblicher Nutzung, auch [gemietete und geleaste](anlagen.md#gemietete-und-geleaste-fahrzeuge), gilt die [Listenpreismethode](anlagen.md#private-nutzung-von-firmenwagen).

### Mindestnutzung für den Vorsteuerabzug

Nutzt du einen einzelnen Gegenstand zu weniger als 10 % betrieblich, entfällt der gesamte Vorsteuerabzug ([§ 15 Abs. 1 Satz 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)). Bei genau 90 % privat bleibt der anteilige Abzug möglich.

- Bei **Hardware** und **Wareneinkauf** mit mehr als 90 % Privatanteil bleibt der betriebliche Rest brutto als Aufwand stehen. Kläre mit deiner Steuerberatung, ob du ihn ansetzen kannst. Mit **Ganze Position als Privatentnahme** erfasst du stattdessen den vollen Betrag privat.
- Entfällt der Abzug wegen der Mindestnutzung, brauchst du für weitere Positionen mit Vorsteuerabzug zum selben Steuersatz einen **eigenen Beleg**.
- Bei **§ 13b** und **innergemeinschaftlichem Erwerb** unterstützt Haben die Aufteilung unterhalb der Mindestnutzung nicht.
- Würde die **Rundung auf Cent** den Vorsteuerabzug ändern, hält Haben beim Speichern an. Bei 34,99 € ergeben zum Beispiel 90 % und 90,01 % privat beide 31,49 €.

Für Telefon- und Internetverträge und andere sonstige Leistungen gilt die Grenze nicht. Erfasse einzeln zuordenbare Waren getrennt nach betrieblichem und privatem Einkauf ([UStAE 15.2c Abs. 2 Nr. 1](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-15/ae-15-2c.html)).

### Nach Fläche

Nutzt du einen Raum deiner Wohnung betrieblich, etwa als Lager oder Werkstatt, teilt sich die Miete der Wohnung nach der Fläche. Bei **Miete für Geschäftsräume** und beim **Häuslichen Arbeitszimmer** steht dafür im Menü **⋯** der Punkt **Privatanteil nach Fläche**. Statt des Satzes trägst du zwei Flächen in qm ein, etwa 14,77 qm betrieblich von 80,42 qm. Darunter steht die Rechnung:

```
= 18,3661 % betrieblich, aufgerundet auf 18,37 %, privat 81,63 %
```

Der betriebliche Anteil wird auf zwei Nachkommastellen aufgerundet, privat ist der Rest. Das ist eine Festlegung von Haben, keine gesetzliche Regel. Die Entnahme rechnet Haben daraus wie bei einem Satz und zeigt sie nur an. Gespeichert werden beide Flächen, wieder geöffnet steht die Zeile mit ihnen da. **Position hinzufügen** übernimmt die Flächen der vorigen Position. Das Kreuz entfernt die Zeile.

Ein häusliches Arbeitszimmer ([§ 4 Abs. 5 Satz 1 Nr. 6b EStG](https://www.gesetze-im-internet.de/estg/__4.html)) gehört in der Anlage EÜR nicht zur Miete, sondern „ausschließlich“ in die eigene Zeile des Arbeitszimmers ([Anleitung zur Anlage EÜR 2025](https://www.elster.de/eportal/helpGlobal?themaGlobal=help_euer_ufa_77_2025), Zeile 65). Dorthin bringt ihn die Kategorie **Häusliches Arbeitszimmer (abziehbarer Anteil)** ([Anlage EÜR](jahreserklaerung.md#anlage-eür)). Den Privatanteil nach Fläche gibt es seit [#2853](https://github.com/Speicherstadt/haben/issues/2853) auch für sie; bei **Miete für Geschäftsräume** steht der betriebliche Teil in der Zeile der Miete. Lege den Anteil des Arbeitszimmers deshalb als eigene Position mit dieser Kategorie an. Hast du für das Jahr die [Jahrespauschale](pauschalen.md#arbeitszimmer-jahrespauschale) gebucht, gehören die Belege nicht zusätzlich dorthin. Für die Tagespauschale (Nr. 6c) brauchst du keine Fläche.

Die [Jahresaufstellung](pauschalen.md#jahresaufstellung-für-den-steuerberater) an der Anlage EÜR nennt je Beleg dessen Fläche; hat ein Beleg zwei Räume, bleibt sie dort leer.

Erfasst jemand eine Wohnungsmiete als **Miete für Geschäftsräume** und setzt darunter „davon privat“ oder „Privatanteil nach Fläche“, steht unter dem Anteil der
Hinweis *Arbeitszimmer in der Wohnung?* mit dem Knopf **Kategorie auf Häusliches Arbeitszimmer stellen**. Er stellt die Kategorie der
Position um, der Anteil bleibt stehen; ohne Klick ändert sich nichts. Ein Lager oder eine Werkstatt in der Wohnung ist kein
häusliches Arbeitszimmer: Die Kategorie bleibt **Miete für Geschäftsräume**, der betriebliche Anteil bleibt in der Zeile der
Miete, und den Hinweis gibt es nur für ein Arbeitszimmer.

## Abrechnung über einen Zeitraum

Nebenkosten-, Betriebskosten- und Abschlagsabrechnungen stellen die Kosten eines Zeitraums den geleisteten Vorauszahlungen gegenüber. Haben bucht davon nur die **Differenz**: ein Guthaben als Gutschrift über den negativen Betrag, eine Nachzahlung als Beleg über den positiven. Die Abrechnung ist damit eine Rechnung aus mehreren Dokumenten ([§ 31 Abs. 1 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__31.html), UStAE 14.1 Abs. 1 Satz 1 i. V. m. § 31 Abs. 1 UStDV); die Vorauszahlungen sind mit ihren eigenen Belegen schon Aufwand, und ein zweites Mal gebucht zählten sie doppelt.

Die Kostenzeilen bleiben trotzdem stehen. Sie sind die Aufstellung der Kosten des Zeitraums und tragen Kostenart, Steuersatz und Privatanteil; gebucht wird die Differenz, und nur sie steht in der Buchhaltung und in der EÜR. Trägt die Aufstellung einen Privatanteil, ist die Entnahme der gemeinsame Anteil an der Differenz, je Steuersatz einmal gerundet, und mindert den Aufwand; bei einem Guthaben wird sie negativ.

Geprüft wird zweimal, jede Probe gegen ihre eigene Zahl: die Positionen gegen die **Kosten des Zeitraums**, der Betrag gegen den **Saldo**. Weicht eine ab, hält **Buchen** an und nennt beide Zahlen. Die Betragsprobe gibt es nur, wenn der Beleg einen Saldo nennt; ohne Saldo prüft Haben nur die Kosten gegen die Kostensumme. Der Betrag gehört nie auf die Kostensumme.

Gebucht wird die Differenz auf die Kontierung (Kategorie, eigenes Konto, Kostenstelle) der Positionen. Ein Privatanteil an einer Kostenposition, nach Fläche oder als Entnahme, gilt für die Differenz; der Betrag des Belegs bleibt der Saldo, und die Vorsteuer trägt nur der betriebliche Teil ([Entscheidung](adr/abrechnung-privatanteil.md)). Bei mehreren Kontierungen oder verschiedenen Privatanteilen in einer Abrechnung hält Haben an: Die Differenz bucht auf eine Kontierung und einen Anteil, für jede weitere gehört ein eigener Beleg. Eine Abrechnung in Fremdwährung gibt es nicht.

## Buchen

Vor dem Buchen müssen Lieferant, Belegdatum und in jeder Position eine Kategorie gesetzt sein und mindestens ein Betrag eingetragen sein; steht ein Gesamt laut Beleg da, müssen die Positionen es ergeben, bei einer Abrechnung über einen Zeitraum prüft Haben stattdessen die Positionen gegen die Kosten des Zeitraums und den Betrag gegen den Saldo ([Abrechnung über einen Zeitraum](#abrechnung-über-einen-zeitraum)); bei einer Fremdwährung braucht es den Umrechnungskurs, außer er fehlt noch (ohne gestatteten Tageskurs): Dann wartet der Beleg auf den Kurs ([Fremdwährung](belege-ausland.md#fremdwährung)). Fehlt etwas, steht oberhalb der Knöpfe „Vor dem Buchen: …“.

**Mögliche Dublette:** Gibt es schon einen nicht stornierten Beleg desselben Lieferanten mit derselben Rechnungsnummer (ohne Leerzeichen und Groß- und Kleinschreibung), steht ein Hinweis mit Link zu jedem solchen Beleg, auch im Dialog **Beleg buchen?**. Der Dialog nennt den Betrag, der gebucht wird; bei einer [Abrechnung über einen Zeitraum](#abrechnung-über-einen-zeitraum) ist das der Saldo, nicht die Kostensumme.

- Speichern und Buchen bleiben möglich: Eine Rechnungsnummer darf ein Lieferant nur einmal vergeben ([§ 14 Abs. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)), aber nicht jeder hält sich daran.
- Ist es dieselbe Rechnung, buchst du sie nur einmal; sonst stünde die Ausgabe doppelt in den Büchern, mit Vorsteuerabzug auch die Vorsteuer.
- Belege eines [Dauerbelegs](#dauerbelege) und Gutschriften zu einer Rechnung mit derselben Nummer gelten nicht als Dublette.

Beim Buchen legt Haben einen Buchungssatz mit dem Belegdatum an, schreibt ihn fest und sperrt den Beleg. Bei § 13b und innergemeinschaftlichem Erwerb bucht Haben im Monat, in dem die Steuer entsteht ([§ 13b als Leistungsempfänger](umsatzsteuer.md#-13b-als-leistungsempfänger), [Innergemeinschaftlicher Erwerb](umsatzsteuer.md#innergemeinschaftlicher-erwerb)).

Beispiel: Softwarelizenz über 100,00 € netto zu 19 %, über das Geschäftskonto bezahlt:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 4964 Software und Lizenzen | 6837 Software und Lizenzen | 100,00 | |
| 1576 Vorsteuer 19 % | 1406 Vorsteuer 19 % | 19,00 | |
| 1600 Verbindlichkeiten | 3300 Verbindlichkeiten | | 119,00 |

Bei privater Zahlung steht statt Verbindlichkeiten das Konto Privateinlagen (SKR03 1890, SKR04 2180) im Haben. Vorsteuer zu 7 % geht auf 1571 bzw. 1401. Bei Gutschriften tauschen Soll und Haben die Seiten. Die Zahlung selbst buchst du im [Bankabgleich](bank.md): Verbindlichkeiten an Bank.

Wie ein abweichendes **Bezahlt am** bei „Privat bezahlt (Privateinlage)“ gebucht wird, steht unter [Belege bezahlen](belege-bezahlen.md#bezahlung).

Die Vorsteuer zählt in der Voranmeldung im Monat des **Belegdatums**, auch bei Ist-Versteuerung; Ausnahmen stehen unter [Vorsteuer (Kz 66)](umsatzsteuer.md#vorsteuer-kz-66). Ungebuchte Belege zählen nicht, die [Vorprüfung](umsatzsteuer.md#vorprüfung) weist darauf hin; abgelegte und in eine Vorlage übernommene Belege (Vorlagegrundlagen) sind nie buchbar und zählen nicht zu den offenen Vorgängen.

**So wird gebucht:** Unter den Positionen klappst du **So wird gebucht** auf und siehst die Zeilen, mit denen Haben den Beleg buchen würde: Konto, Bezeichnung, Soll und Haben. Sie folgen dem Stand des Formulars, ohne zu speichern, und ändern sich mit jeder Eingabe. Der Abschnitt bleibt offen, auch nach dem Speichern, solange du auf dem Beleg bleibst. Bucht Haben die Zahlung getrennt (bar oder privat bezahlt, mit § 13b oder einem abweichenden „Bezahlt am“), steht sie als zweite Buchung mit ihrem Tag darunter. Lässt sich so nicht buchen, steht dort der Grund, etwa ein abgeschlossenes Jahr oder eine leere Kasse.

<a id="als-kleinunternehmer"></a>
### Ohne Vorsteuerabzug

Ohne Vorsteuerabzug bucht Haben den Bruttobetrag auf das Aufwandskonto, ohne Vorsteuerzeile; die Vorsteuer kommt nicht in Kz 66. Im Beispiel oben stünden 119,00 € auf 4964 bzw. 6837. Bei § 13b bleibt die geschuldete Steuer (Kz 46/47 bzw. 84/85), nur wird sie Teil der Ausgabe statt Vorsteuer (Kz 67).

- Als Kleinunternehmer nach § 19 UStG buchst du immer so.
- Mit dem Haken **Ohne Vorsteuerabzug (steuerfreie Umsätze nach § 4 UStG)** in den Firmendaten gilt es als Vorgabe, etwa bei Heilbehandlung oder Unterricht.
- Am einzelnen Beleg gibst du unter **Abziehbare Vorsteuer in %** den Wert 0 ein; das geht der Firmenvorgabe vor.
- Mit der Kategorie **Geschenke an Geschäftspartner (über 50 € je Empfänger und Jahr, nicht abziehbar)** gilt es für deren Steuersatz, auch gegen Firmenvorgabe und Angabe am Beleg ([Kategorien](#kategorien)).
- Unterschreitest du bei einem Gegenstand die [Mindestnutzung](#mindestnutzung-für-den-vorsteuerabzug), entfällt der Abzug für seinen Steuersatz ebenfalls unabhängig von deiner Angabe.

### Anteiliger Vorsteuerabzug

Verwendest du einen Einkauf auch für Umsätze ohne Vorsteuerberechtigung, erfasst du unter **Steuer und Währung** im Feld **Abziehbare Vorsteuer in %** den **abziehbaren Anteil** zwischen 0 und 100 %, mit bis zu zwei Nachkommastellen, für den Beleg oder je Steuersatz. Ohne eigene Angabe gilt die Firmenvorgabe. Den wirtschaftlich passenden Schlüssel bestimmst du nach [§ 15 Abs. 2–4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html); Haben leitet ihn nicht aus deinem Umsatzverhältnis ab.

Beispiel: 100,00 € netto und 19,00 € Steuer bei 50 % Abzug ergeben 9,50 € Vorsteuer, 109,50 € Aufwand und weiterhin 119,00 € Verbindlichkeit. Nicht abziehbare Steuer auf Anlagegüter gehört zu deren Anschaffungskosten ([§ 9b EStG](https://www.gesetze-im-internet.de/estg/__9b.html)). Als Kleinunternehmer ist der Vorsteuerabzug auch mit einer eigenen Angabe ausgeschlossen. Bei § 13b und Erwerb mindert der Anteil nur die Vorsteuer, nicht die geschuldete Umsatzsteuer.

Mit eingeschalteten [Betrieben](buchhaltung.md#mehrere-betriebe) gilt vor der Firmenvorgabe der Vorsteuerabzug des Betriebs der Position. Liegen Positionen desselben Steuersatzes in Betrieben mit und ohne Abzug, zieht Haben die Vorsteuer je Position ab; die nicht abziehbare Steuer bleibt Aufwand des Betriebs ohne Abzug. Liegen die Positionen in mehreren Betrieben, gibt es keinen abweichenden Prozentsatz am Beleg oder Steuersatz. Einen Beleg mit gemischtem Satz teilst du bei § 13b oder Erwerb, erstattetem Bezahltem, noch nicht ausgeführter Leistung und Abrechnungen auf.

Beim Buchen hält Haben den angewandten Anteil fest; eine spätere Vorgabe in den Firmendaten oder am Betrieb rechnet ihn nicht neu. Eine Vorsteuerberichtigung nach § 15a UStG rechnet Haben nicht; die Beträge der Steuerberatung trägst du [von Hand](jahreserklaerung.md#berichtigung-nach--15a) ein.

### Gutschrift für schon Bezahltes

Eine Gutschrift mindert entweder ein noch offenes Entgelt (Storno, Preisnachlass vor der Zahlung) oder eines, das du schon bezahlt hast (Guthaben aus einer Jahresabrechnung, Bonus). Bei einem schon bezahlten Entgelt wird die Vorsteuer erst berichtigt, wenn das Geld zurückkommt oder verrechnet wird (§ 17 Abs. 1 Satz 2 und 8 UStG), bei Ist- wie bei Soll-Versteuerung.

Deshalb setzt du an der Gutschrift den Haken **Erstattet bereits Bezahltes**. Er steht nur an negativen Belegen, die über die Bank bezahlt sind, und nicht bei § 13b, Erwerb oder Einfuhrumsatzsteuer. Haben leitet ihn nicht aus dem Zahlungsstand ab; ohne den Haken mindert die Gutschrift die Vorsteuer im Belegmonat. Ist der Belegmonat schon gemeldet oder das Jahr abgeschlossen, nimmt Haben den Haken nicht mehr an.

Mit dem Haken bucht Haben die Minderung zunächst auf ein Zwischenkonto, das in keiner Kennzahl steht:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 4964 Software und Lizenzen | 6837 Software und Lizenzen | | 100,00 |
| 1548 Vorsteuer in Folgeperiode/im Folgejahr abziehbar | 1434 Vorsteuer in Folgeperiode/im Folgejahr abziehbar | | 19,00 |
| 1600 Verbindlichkeiten | 3300 Verbindlichkeiten | 119,00 | |

Kommt das Geld über die Bank zurück oder [verrechnest](belege-bezahlen.md#verrechnen-ohne-zahlung) du die Gutschrift, bucht Haben den Anteil vom Zwischenkonto auf die Vorsteuer des Satzes um (bei 19 % 1548 an 1576 bzw. 1434 an 1406), und Kz 66 mindert sich in diesem Zeitraum, bei einer Teilerstattung anteilig. Eine Gutschrift aus Dezember mit Erstattung im Januar mindert die Voranmeldung im Januar. Ausgebuchtes Skonto erstattet nichts und mindert die Vorsteuer nicht.

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 1548 Vorsteuer in Folgeperiode/im Folgejahr abziehbar | 1434 Vorsteuer in Folgeperiode/im Folgejahr abziehbar | 19,00 | |
| 1576 Vorsteuer 19 % | 1406 Vorsteuer 19 % | | 19,00 |

Was das Zwischenkonto für die Auswertungen heißt:

- **Voranmeldung:** Die Zeile auf 1548/1434 trägt keine Kennzahl; Kz 66 sieht die Minderung erst mit der Umbuchung. Der [Abgleich](buchhaltung.md#abgleich-im-journal) lässt beide Buchungen aus.
- **EÜR:** 1548/1434 ist ein Bestandskonto und ändert weder Einnahmen noch Ausgaben; der Saldo läuft ins nächste Jahr.
- **E-Bilanz:** unter den sonstigen Vermögensgegenständen aus Umsatzsteuer, mit Haben-Saldo unter den Verbindlichkeiten aus Umsatzsteuer.
- **DATEV:** Die Zeile geht ohne BU-Schlüssel raus, denn 1548/1434 ist kein Automatikkonto; mit Schlüssel rechnete DATEV die Steuer ein zweites Mal heraus.
- **Kontenrahmenwechsel:** Wird die Gutschrift erst nach dem Wechsel ausgeglichen, bucht die Umbuchung im neuen Rahmen (1434 an 1406); der Saldo des alten Kontos bleibt als Bestand stehen.

## Belege nacheinander prüfen

Nach einem Import liegen oft viele Belege auf „Zu prüfen“. Damit du sie ohne Umweg über die Liste abarbeitest, steht oben rechts in der Detailansicht **‹ Vorheriger**, die Position („3 von 17“) und **Nächster ›**. Die Reihenfolge ist die der Liste ohne gewählte Spalte: der zuletzt hochgeladene Beleg zuerst.

- **Nach dem Buchen:** Im Dialog springt **Buchen und weiter** zum nächsten Beleg „Zu prüfen“. **Buchen** bleibt beim gebuchten Beleg, etwa um ihn danach im Bankabgleich zuzuordnen. Ist keiner mehr offen, steht über dem Beleg „Alle Belege geprüft“.
- **Nach dem Löschen** geht es zum nächsten offenen Beleg, sonst zurück zur Liste.
- **Ungespeicherte Änderungen:** Beim Wechsel zu einem anderen Beleg oder zurück zur Liste fragt Haben nach; **Ohne Speichern wechseln** verwirft sie. Über die Navigation, mit „Zurück“ im Browser und über die Schnellsuche fragt es wie sonst [bei ungespeicherten Änderungen](rechnungen.md#ungespeicherte-änderungen); dort heißt der Knopf **Ohne Speichern verlassen**. Nach dem Speichern, Buchen oder Löschen fragt es nicht.

| Taste | Wirkung |
| --- | --- |
| `J` oder `→` | Nächster Beleg (nicht in Eingabefeldern) |
| `K` oder `←` | Vorheriger Beleg |
| `Strg+Enter` (Mac: `⌘+Enter`) | Wie ein Klick auf **Buchen**, auch aus einem Eingabefeld. Gebucht wird wie mit der Maus erst im Dialog. |
| `Esc` | Bricht die Rückfrage zum Buchen oder Löschen ab, sonst zurück zur Liste (nicht in Eingabefeldern) |

Auf dem Handy wischst du nach links zum nächsten und nach rechts zum vorigen Beleg. Im [Bankabgleich](bank.md#zuordnen) geht es genauso: Nach dem vollständigen Zuordnen springt die Auswahl zum nächsten offenen Umsatz.

## Stornieren und neu erfassen

Ein gebuchter Beleg lässt sich nicht mehr ändern oder löschen (GoBD). Hast du dich vertippt, etwa den Bruttobetrag ins Feld **Netto** geschrieben, hebst du ihn mit **Beleg stornieren** auf und erfasst ihn richtig neu, wie bei einer Stornorechnung.

1. Den gebuchten Beleg öffnen und **Beleg stornieren** klicken. Im Dialog stehen die Folgen des Stornos, die betroffenen Bankzuordnungen und das Feld **Grund** (optional, z. B. „Brutto als Netto erfasst“).
2. Im Dialog **Stornieren** klicken. Der Beleg zeigt danach „Storniert mit einer Gegenbuchung zum …“, in der Liste steht er als **Storniert**.
3. **Neu erfassen** legt einen neuen Entwurf mit derselben Datei und den Feldern des stornierten Belegs an. Du korrigierst ihn und buchst ihn wie jeden anderen. Gibt es den Entwurf schon, führt **Zur Neuerfassung** dorthin.

Was dabei passiert:

- **Gegenbuchung im richtigen Zeitraum.** Welches Datum sie bekommt, nennt der Hinweis vor dem Stornieren:
    - **Zeitraum der Belegbuchung noch nicht gemeldet:** am Datum der Belegbuchung. Ein Erfassungsfehler, etwa der 11.03. statt des 03.11., verschiebt so keine Vorsteuer in einen falschen Zeitraum.
    - **Schon gemeldet** (Voranmeldung gesendet oder vermerkt, Jahreserklärung gesendet oder Jahr abgeschlossen): mit heutigem Datum, frühestens am Belegdatum. Die abgegebene Voranmeldung bleibt unberührt; der Storno mindert die Vorsteuer im laufenden Zeitraum (§ 17 Abs. 1 UStG). Eine außerhalb von Haben abgegebene Voranmeldung kennt Haben nur mit [Abgabevermerk](umsatzsteuer.md#abgabe-außerhalb-von-haben-vermerken); prüfe dann das Datum im Hinweis.
    - Ebenso die geschuldete Steuer bei § 13b (Kz 46/47 bzw. 84/85 und 67) und beim Erwerb (Kz 89/93 und 61), bei Ist- und Soll-Versteuerung gleich.
- **Der Beleg bleibt** gebucht, gesperrt und versiegelt; der Storno steht im Änderungsprotokoll.
- **EÜR:** Ein privat oder bar bezahlter Beleg zählt am Datum der Gegenbuchung mit umgekehrtem Vorzeichen, im Folgejahr dort.
- **Bar aus der Kasse:** Im [Kassenbuch](kasse.md) entsteht am Tag des Stornos eine Gegenzeile mit dem Betrag zurück in die Kasse.
- **Über das Geschäftskonto:** Bestätigte Bankzuordnungen und ein ausgebuchter Rest wie Skonto werden mit zurückgenommen, eine Aufteilung nur insgesamt; die Umsätze sind danach wieder offen. Liegt die Zahlung nach dem Datum der Gegenbuchung, tragen ihre Gegenbuchungen den Tag der Zahlung. Gespeicherte Voranmeldungen überschreibt Haben nicht: Prüfe, ob eine [berichtigte Anmeldung](umsatzsteuer.md#berichtigte-anmeldung) nötig ist.

Nicht stornieren lassen sich:

| Fall | Was stattdessen |
| --- | --- |
| Es bleibt eine separate Ausbuchung ohne zugehörige Bankzuordnung offen | Erst die Ausbuchung im [Bankabgleich](bank.md) aufheben, dann stornieren. |
| Anlagegut | Die Anlage bliebe im Verzeichnis und würde weiter abgeschrieben. Erfasse den Abgang im [Anlagenverzeichnis](anlagen.md). |
| Beim Umzug als offener Posten übernommen (aus Lexware Office, sevDesk, FastBill, BuchhaltungsButler, Accountable oder über den [JSON-Eingang](belegimport.md)) | Er ist im bisherigen Programm gebucht, mit Vorsteuerabzug auch angemeldet; korrigiere den Beleg dort. |
| Das Jahr des Stornos oder der Zahlung ist abgeschlossen (GmbH, UG) | In ein abgeschlossenes Jahr bucht Haben nichts mehr. Korrigiere den Vorgang mit einer Buchung im offenen Jahr, etwa einer Direktbuchung auf die betroffene Kategorie. |
| Der Kontenrahmen wurde seit dem Buchen gewechselt | Die Kontonummern bedeuten im neuen Rahmen etwas anderes. |

## Löschen

**Löschen** gibt es nur für Belege, die noch nicht gebucht sind. Haben fragt in einem Dialog nach; erst **Beleg löschen** löscht ihn. Einen gebuchten Beleg kannst du nur [stornieren](#stornieren-und-neu-erfassen).

## Liste und Status

Die Liste zeigt je Beleg ein kleines Bild der ersten Seite, Datum, Lieferant mit Rechnungsnummer und Quelle (ZUGFeRD, XRechnung, KI oder Hand), Kategorie mit Kontonummer (bei einer Aufteilung „Aufgeteilt auf 3 Zeilen“), Bruttobetrag und Status. An einer Vorlagegrundlage steht in der Betragsspalte „Abschlag“ nur bei angekündigtem Abschlag; ohne angekündigten Abschlag (etwa bei einem Vertrag) steht dort **„Vertrag“**, abgelegt „–“.

Unter „Zu prüfen“ steht, wann der Beleg hochgeladen wurde. Ein aus einem [Dauerbeleg](#dauerbelege) angelegter Termin-Beleg nennt stattdessen „angelegt“ mit Tag.

Ein Klick auf das Bild öffnet das Dokument mit seinen Angaben, der Rest der Zeile die Seite des Belegs. Ohne gewählte Spalte steht der zuletzt hochgeladene Beleg oben. Die Liste zeigt höchstens 500 Belege; Suche, Filter und Sortierung gelten trotzdem für alle.

- **Filter:** **Alle**, **Zu prüfen** (ungebuchte ohne Vorlagegrundlagen und ohne die auf den Umrechnungskurs wartenden), **Kein Beleg** (laut KI keiner, weder abgelegt noch in einer Vorlage), **In Vorlage** (in einen Dauerbeleg übernommen), **Abgelegt** (kein Buchungsbeleg, als Gutschrift oder als Ausgangsrechnung übernommen) und **Gebucht** (gebuchte, dazu die auf den Umrechnungskurs wartenden). Ohne Wahl öffnet die Liste mit **Zu prüfen**, solange dort Belege warten, sonst mit **Alle**; kommst du mit einer Suche, zeigt sie **Alle**.
- **Zeitraum wählen:** Jahr, Quartal, Monat oder **Von** und **Bis** nach Belegdatum; ohne Belegdatum zählt der Tag des Hochladens. Der Link **Zu den Belegen** aus der [BWA](bwa.md) wählt **Offen im Zeitraum**: alle ungebuchten Belege des Zeitraums, auch ohne Belegdatum.
- **Sortieren:** über die Spaltenköpfe Datum, Lieferant, Kategorie, Brutto und Status.

Filter, Suche, Zeitraum und Sortierung stehen in der Adresse; ein Link zeigt dieselbe Liste.

| Status | Bedeutung |
| --- | --- |
| Wartet auf Auslesung | Der Beleg steht in der [Warteschlange](#warteschlange-und-grenzen) der KI-Auslesung. Das Formular ist solange gesperrt. |
| Wird ausgelesen | Die KI liest den Beleg gerade. Das Formular ist solange gesperrt. |
| Zu prüfen | Bereit zur Prüfung, noch nicht gebucht. |
| Kein Beleg? | Laut KI kein Beleg, noch nicht gebucht, weder abgelegt noch in einer Vorlage. Siehe [Anhänge, die kein Beleg sind](#anhänge-die-kein-beleg-sind). |
| In Vorlage übernommen | Angekündigter Abschlag oder „Kein Beleg?“ (Vertrag) an einem Dauerbeleg mit derselben Datei; nicht buchbar, „Abschlag laut Schreiben“ (bei negativem Betrag „Betrag laut Schreiben“) statt Positionen, wenn ein Betrag gelesen wurde. |
| Abgelegt | Als kein Buchungsbeleg abgelegt oder dieselbe Datei als Ausgangsrechnung übernommen („als Gutschrift“, „als Ausgangsrechnung“); nicht buchbar. Rückgängig zu machen, bei einer Ausgangsrechnung aus derselben Datei erst nach deren Storno. |
| Prüfen | Die Auslesung ist fehlgeschlagen; der Grund steht am Beleg. |
| Gebucht | Festgeschrieben, bar oder privat bezahlt (mit dem Buchen erledigt). Im Kopf der Belegseite, in der Schnellsuche und am Kontakt heißt jeder gebuchte, nicht stornierte Beleg so. |
| Wartend | Zum Buchen freigegeben, wartet auf den USt-Umrechnungskurs des Monats. Haben versucht die Buchung, sobald der Kurs da ist ([Fremdwährung](belege-ausland.md#fremdwährung)). |
| Offen | Gebucht, über das Geschäftskonto zu bezahlen, noch keine Zahlung zugeordnet; dahinter „fällig …“, wenn der Beleg eine Fälligkeit hat. |
| Teilbezahlt | Gebucht, ein Teil ist im [Bankabgleich](bank.md) zugeordnet oder ausgebucht oder am Beleg [verrechnet](belege-bezahlen.md#verrechnen-ohne-zahlung); dahinter „100,00 € von 238,00 €“. |
| Bezahlt | Gebucht und ganz bezahlt, auch mit ausgebuchtem Skonto oder verrechnet; dahinter der Tag der letzten Zahlung. Die einzelnen Zahlungen stehen am Beleg unter **Zahlungen** ([Belege bezahlen](belege-bezahlen.md#bezahlung)). |
| Storniert | Gebucht und per Gegenbuchung aufgehoben, siehe [Stornieren und neu erfassen](#stornieren-und-neu-erfassen). |

Mit **Original herunterladen** im Menü **⋯** bekommst du die Datei so zurück, wie du sie hochgeladen hast. Für XML und HEIC zeigt Haben keine Vorschau, sondern einen Link zum Öffnen der Datei.

## Grenzen

- § 13b, innergemeinschaftlicher Erwerb und Fremdwährung haben eigene Grenzen, siehe [Belege aus dem Ausland › Grenzen](belege-ausland.md#grenzen).
- Höchstens ein [eigener Steuersatz](#eigener-steuersatz) je Beleg, bis 25 %, nicht bei § 13b, Erwerb, Fremdwährung oder Einfuhrumsatzsteuer. Ausgangsrechnungen, Kassenbuch, Direktbuchung und Dauerbelege bleiben bei 19, 7 und 0 %; vor dem 1. Juli 2020 bietet Haben nur diese an.
- Mehrere Kategorien auf einem Beleg nur auf die festen Kategorien, nicht auf frei gewählte Sachkonten, und nur in Euro mit deutscher Umsatzsteuer oder § 13b: nicht mit innergemeinschaftlichem Erwerb, Fremdwährung oder Anlagegut. Solche Teile erfasst du als eigenen Beleg. Die Steuerbehandlung gilt für den ganzen Beleg, nicht je Position.
- Nicht abziehbare Geschenke: auf demselben Beleg zum selben Steuersatz über 0 % keine andere Position mit Vorsteuerabzug außer einer Privatentnahme; kein § 13b oder innergemeinschaftlicher Erwerb, keine Pauschalsteuer nach [§ 37b EStG](https://www.gesetze-im-internet.de/estg/__37b.html).
- Die Kategorie Hardware ist für geringwertige Wirtschaftsgüter gedacht; was über mehrere Jahre abgeschrieben wird, buchst du als **Anlagegut** (siehe [Anlagen und AfA](anlagen.md)).
- HEIC-Fotos werden abgelegt, aber weder in der Vorschau angezeigt noch von der KI gelesen.
- Dauerbelege nur für Ausgaben in Euro mit festen Beträgen, ohne § 13b, innergemeinschaftlichen Erwerb, Anlagegut oder nicht abziehbare Geschenke. Ihre Positionen dürfen verschiedene Kategorien tragen; einen Privatanteil gibt es nur als eigene Entnahme, bei Miete und beim Arbeitszimmer auch nach Fläche.
