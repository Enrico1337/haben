---
title: "Kontakte: Kunden und Lieferanten"
description: >-
  Ein Verzeichnis für Kunden und Lieferanten in Haben: Felder, Ansprechpartner, Lieferanschriften, USt-IdNr. beim BZSt
  bestätigen, Rechnungen und Belege am Kontakt, SEPA-Lastschriftmandate.
---

# Kontakte

Kontakte erreichst du in der Navigation unter **Verkauf › Kontakte**. Es gibt ein gemeinsames Verzeichnis für Kunden und Lieferanten: Eine Firma, bei der du einkaufst und der du auch Rechnungen schreibst, steht nur einmal drin. **Alle**, **Kunden** und **Lieferanten** über der Liste filtern nach Rolle. Das Suchfeld filtert nach Name, Kunden- und Lieferantennummer, E-Mail, Telefon, PLZ und Ort; **Archivierte zeigen** blendet archivierte Kontakte ein. Die Adresse behält Suche, Rolle und Archivwahl. Kontakte findest du auch von jeder Seite aus mit der [Schnellsuche](suche.md).

| Feld | Hinweis |
| --- | --- |
| Name oder Firma | Pflicht |
| Rolle | **Kunde**, **Lieferant** oder beides; mindestens eine. Kunden stehen bei Rechnungen, Angeboten, Serienrechnungen und Textbausteinen zur Auswahl, Lieferanten bei den [Belegen](belege.md) und Dauerbelegen. |
| Sammelkontakt | Nur für Kunden: ein Kontakt für viele Privatkunden, etwa „Webshop-Kunden“. Rechnungen eines Webshops an Käufer ohne USt-IdNr. lassen sich ihm zuordnen, ohne für jede Person einen Kontakt anzulegen ([Sammelkontakt für Privatkunden](rechnungen.md#sammelkontakt-für-privatkunden)). Wer die Rolle Kunde abwählt, verliert das Kennzeichen. |
| Lieferantennummer | Frei, z. B. deine Kundennummer beim Lieferanten. Die Nummer, unter der ein Kunde dich führt, gehört in **Unsere Lieferantennummer bei diesem Kunden**. |
| Kundennummer | Erscheint auf der Rechnung und in der E-Rechnung. Mit einem Format unter **Einstellungen › Rechnungen › Kundennummern** vergibt Haben sie beim Anlegen selbst, wenn du das Feld leer lässt (siehe unten). |
| DATEV-Debitor, DATEV-Kreditor | Personenkonten für die Steuerberatung, getrennt von Kunden- und Lieferantennummer; ein Kontakt mit beiden Rollen kann beide tragen. Fünfstellig wie bei DATEV: Debitoren 10000 bis 69999, Kreditoren 70000 bis 99999 ([DATEV-Kontenrahmen SKR 03](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11174%20SKR03%20BilrUg.pdf) und [SKR 04](https://www.datev.de/content/dam/markenassets/themen-und-produktgruppen/zielgruppen/mandant/unternehmer/branche/bau/11175%20SKR04%20BilrUg.pdf)). Jede Nummer gehört genau einem Kontakt. Mit [Personenkonten im DATEV-Export](exporte.md#personenkonten) ist sie ab dem ersten Export fest; leer vergibt sie der Export. |
| E-Mail | Je Zeile eine Adresse mit Zweck: **Allgemein**, **Angebote**, **Buchhaltung**, **Mahnungen** oder **E-Rechnung**. Der Versand nimmt die spezifischste Stufe mit Adressen, die allgemeineren bekommen dann keine Kopie: Rechnung an E-Rechnung, sonst Buchhaltung, sonst Allgemein; Mahnung an Mahnungen, sonst Buchhaltung, sonst Allgemein; Angebot an den Ansprechpartner am Beleg, sonst Angebote, sonst Allgemein. Steht auf dem Beleg eine Adresse, die der Kontakt nicht mehr führt, geht sie mit; führt er sie, hat aber keine Stufe mit Adressen, geht sie bei Rechnung und Mahnung mit, bei einem Angebot nie. Für die E-Rechnung gilt die erste E-Rechnungs-Adresse als elektronische Adresse des Käufers (BT-49), ohne eine solche die erste Adresse; die Buchhaltung als Kontakt-E-Mail (BT-58), sonst Allgemein. |
| Telefon | Je Zeile eine Nummer mit Zweck **Arbeit**, **Mobil**, **Privat** oder **Fax**, frei mit Ziffern, Leerzeichen und `+ ( ) / - .`, z. B. `+49 941 123456`. Die erste Nummer steht in der Kontaktliste unter der E-Mail und lässt sich suchen, aber nicht auf Rechnungen; für eine Person bei der Firma gibt es die [Ansprechpartner](#ansprechpartner). |
| Webseite | Je Zeile eine Adresse ohne Leerzeichen, z. B. `www.kunde.de`. Ohne Zweck. |
| Adresszusatz | Optional, etwa Abteilung, c/o oder Gebäude. Steht im PDF als eigene Zeile vor der Straße und in der E-Rechnung. |
| Straße und Hausnummer, PLZ, Ort | Für das Festschreiben vollständig nötig. Eine deutsche PLZ hat fünf Ziffern, im Ausland ist sie frei, etwa `SW1A 1AA`. Nach einer deutschen PLZ schlägt das Ortsfeld die Orte dazu vor (siehe unten). |
| Land | Auswahl mit Suche nach dem Namen oder dem Code aus zwei Buchstaben (ISO 3166-1), Vorgabe Deutschland. Andere Länder erscheinen ausgeschrieben in der Anschrift. |
| USt-IdNr. | Form `DE123456789`, steht dann auf der Rechnung. Leerzeichen, Punkte und Bindestriche nimmt Haben beim Tippen heraus, vor neun Ziffern allein setzt es `DE`. Beim Speichern prüft Haben den Aufbau: eine deutsche hat neun Ziffern nach `DE`, die erste keine 0, die letzte ist die Prüfziffer ([Konstruktionsregeln der UID](https://www.bmf.gv.at/dam/jcr:d6794f8f-d321-43df-9840-1a841f9bf5dc/BMF_UID_Konstruktionsregeln_Stand_November%202020.pdf), DE; beides prüfen das Formular und der [CSV-Import](csv-import.md#kontakte), nicht die [REST-API](api.md)), eine aus einem anderen EU-Mitgliedstaat den Aufbau laut BZSt (Nordirland `XI` zählt zu den Mitgliedstaaten); Nummern von Ländern außerhalb der Tabelle nimmt Haben ungeprüft. Eine gespeicherte, die nicht passt, hält das Speichern anderer Felder nicht auf; erst wer die Nummer ändert, braucht eine passende. Gibt es sie schon bei einem anderen Kontakt, weist Haben mit Link darauf hin; gespeichert wird trotzdem. Die Nummer eines anderen EU-Mitgliedstaats oder Nordirlands (`XI`) [bestätigt das BZSt](#ust-idnr-beim-bzst-bestätigen). |
| IBAN | Hilft beim Bankabgleich. Wird beim ersten zugeordneten Zahlungseingang automatisch gemerkt, wenn das Feld leer ist. Deutsche IBANen stehen beim Tippen gleich in Vierergruppen (`DE00 XXXX XXXX …`), und das Feld nimmt nach dem Ländercode nur Ziffern und nicht mehr als die zweiundzwanzig Zeichen einer deutschen IBAN an; beim Speichern prüft Haben Form und Prüfziffer (ISO 13616) wie beim Überweisen. Eine gespeicherte IBAN, die nicht passt, hält das Speichern anderer Felder nicht auf. |
| Leitweg-ID | Nur bei Rechnungen an Behörden und andere öffentliche Auftraggeber nötig. Steht auf der Rechnung und in der E-Rechnung. |
| Unsere Lieferantennummer bei diesem Kunden | Die Nummer, unter der dich der Kunde als Lieferanten führt; größere Kunden ordnen Rechnungen damit zu. Steht im Kopf der Rechnung als „Lieferantennummer“ und in der E-Rechnung. |
| Standardformat für Rechnungen | ZUGFeRD, XRechnung (CII), XRechnung (UBL) oder „wie in den Einstellungen“. |
| Sprache von Rechnungen und Angeboten | Deutsch oder Englisch, siehe [Rechnungen auf Englisch](rechnungen.md#rechnungen-auf-englisch). |
| Skonto | „wie in den Einstellungen“ oder „eigenes für diesen Kunden“ mit bis zu drei Stufen; ohne Stufe bekommt der Kunde kein Skonto (siehe [Skonto](rechnungen-zahlung.md#skonto)). |
| Umsatzsteuer | „wie in den Einstellungen“ oder eine Behandlung wie im [Editor](rechnungen-umsatzsteuer.md#umsatzsteuer-auf-der-rechnung), etwa „Bauleistung, Kunde schuldet die Steuer“ für einen Bauträger; bei „Steuerfreie Leistung“ dazu die Befreiungsvorschrift. „Schadensersatz oder Mahnkosten“ betrifft einen einzelnen Vorgang und steht hier gesperrt, den Grund bei „Steuerfrei mit Vorsteuerabzug“ wählst du im Beleg. Neue Rechnungen, Angebote und wiederkehrende Rechnungen an diesen Kunden beginnen damit (siehe [Umsatzsteuer vom Kunden](rechnungen-umsatzsteuer.md#umsatzsteuer-vom-kunden)). |
| Bevorzugtes Zahlungskonto | Nur mit weiteren Zahlungskonten: dein Konto, das neue Rechnungen und Angebote an diesen Kunden vorschlagen, im Beleg änderbar (siehe [Zahlungskonto](rechnungen-zahlung.md#zahlungskonto)). |

Je Art sind höchstens fünf Einträge möglich, bei E-Mails also insgesamt fünf Adressen.

**Ort zur PLZ vorgeschlagen.** Nach einer vollständigen deutschen PLZ listet das Ortsfeld die Orte dazu auf; gewählt wird per Maus oder Tastatur. Der Vorschlag liest nur eine Liste, die mit Haben kommt, und fragt nichts nach außen; ein getippter Ort bleibt stehen, auch wenn die Liste ihn nicht kennt. Die Liste ist nicht vollständig.

Sie beruht auf dem Postal-Codes-Export von [GeoNames](https://www.geonames.org/) ([DE.zip](https://download.geonames.org/export/zip/)) unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Haben hat ihn bearbeitet: Firmen und Behörden mit eigener PLZ sind herausgefiltert, die Schreibweise ist vereinheitlicht. Sie kommt mit jedem Release neu aus GeoNames ([Veröffentlichen](entwicklung.md#veröffentlichen)); Datenstand und SHA-256 der Quelle stehen in `scripts/plz-orte/quelle.json`.

**Weitere Angaben.** Das Seltene steht im Formular eingeklappt unter **Weitere Angaben**: DATEV-Debitor und -Kreditor, Stundensatz, Leitweg-ID, Unsere Lieferantennummer bei diesem Kunden, Umsatzsteuer, Standardformat, Skonto und, mit weiteren Zahlungskonten, das bevorzugte Zahlungskonto. Die Überschrift nennt, was dort gesetzt ist. Die Umsatzsteuer steht nur auf der Seite des Kontakts, nicht in den Dialogen „Neuen Kunden anlegen“ und „Kontakt bearbeiten“ eines Belegs; dort bleibt sie, wie sie ist. Verlässt du das Formular mit ungespeicherten Änderungen, [fragt Haben nach](rechnungen.md#ungespeicherte-änderungen).

**Kundennummern automatisch.** Unter **Einstellungen › Rechnungen › Kundennummern** trägst du ein Format wie `K-{NNNN}` und die nächste laufende Nummer ein. Legst du dann einen Kontakt ohne Kundennummer an, vergibt Haben die nächste (`K-0001`, `K-0002` …); das Formular zeigt sie vorab an. Welche Platzhalter gehen, steht unter [Kundennummern](einrichtung.md#kundennummern). Eine eingetragene Nummer bleibt, wie sie ist; einem reinen Lieferanten vergibt Haben keine. Leeres Format schaltet die automatische Vergabe ab.

Ist der Bereich **Artikel** eingeblendet, zeigt die Karte **Artikel mit Rabatt** die [Rabatte dieses Kunden](rechnungen-texte.md#rabatte-je-kunde). Ein Klick auf den Artikel öffnet ihn zum Bearbeiten.

## Die Liste sortieren

Die Liste steht nach Name; ein Klick auf einen Spaltenkopf sortiert nach ihm, ein zweiter dreht die Richtung.

## Ansprechpartner

Auf der Detailseite eines Kontakts steht die Karte **Ansprechpartner**: eine oder mehrere Personen mit Name, Anrede, E-Mail, Telefon und Funktion (etwa „Einkauf“). Im Entwurf von Rechnung und Angebot wählst du unter **Kunde** den **Ansprechpartner**; das Feld erscheint nur, wenn der Kunde Personen hat. Hat er genau einen aktiven Ansprechpartner, ist dieser gleich ausgewählt; mit **Keiner** wählst du ihn ab.

- **Anrede:** Freitext, etwa „Sehr geehrte Frau Muster“. Der [Platzhalter](rechnungen-texte.md#platzhalter) `{anrede}` setzt sie in Rechnung und Angebot ein.
- **PDF:** Hinter dem Firmennamen steht eine Zeile **z. Hd. <Name>**, englisch **FAO <Name>**, auf Rechnung, Angebot, Auftragsbestätigung, Lieferschein und Mahnung.
- **E-Rechnung:** Der Name steht als Ansprechpartner des Käufers darin. E-Mail, Telefon und Funktion der Person stehen weder in der E-Rechnung noch im PDF; die Anrede nur in den Texten, in die du `{anrede}` setzt.
- **Festschreiben:** Mit der Rechnung oder dem Angebot wird der **Stand der Person** festgehalten. Ändert sich ihr Name später, bleibt der Beleg unverändert; Storno, Korrektur, Mahnung und Lieferschein nennen dieselbe Person wie die Rechnung.
- **Deaktivieren statt löschen:** Eine Person lässt sich nicht löschen, denn sie kann an Entwürfen und an festgeschriebenen Belegen hängen. **Deaktivieren** nimmt sie aus der Auswahl; ein Entwurf, der sie schon gewählt hat, behält sie.
- **Nicht dabei:** wiederkehrende Rechnungen, die REST-API und der Umzug aus anderen Programmen.

## Lieferanschriften

Geht Ware oder Leistung an ein Lager, eine Filiale oder eine Baustelle, legst du auf der Detailseite eines Kunden in der Karte **Lieferanschriften** eine oder mehrere an, höchstens 50: Empfänger, Adresszusatz, Straße, PLZ, Ort und Land. Höchstens eine ist **Vorgabe für neue Belege**; die erste ist es gleich, den Haken nimmst du bei Bedarf heraus.

- **Im Entwurf** von Rechnung und Angebot wählst du sie unter **Lieferanschrift** › **Gespeicherte Anschrift**; der Beleg speichert eine Kopie, Ändern oder Löschen hier berührt ihn nicht ([Lieferanschrift](rechnungen.md#lieferanschrift)).
- **Löschen** fragt nach.
- **Umzug und API:** Aus Lexware Office kommen die Lieferadressen eines Kontakts als gespeicherte Lieferanschriften, ohne Vorgabe ([Lexoffice](lexoffice.md#schritt-2-kontakte-rechnungen-und-belege-abrufen)). Über die [REST-API](api.md) lassen sie sich lesen und setzen.

**Versionen.** Jede Änderung erhöht die Versionsnummer, der vorige Stand bleibt als Version erhalten. Die Detailseite listet alle Versionen mit Zeitpunkt.

**Externe Referenz.** Legt ein Dienst Kontakte über die [REST-API](api.md#externe-referenz-am-kontakt) an, kann er an jedem eine eigene Kennung hinterlegen und den Kontakt darüber wiederfinden. In Haben selbst ist sie nicht zu sehen.

**Aus einer Liste übernehmen.** **Einstellungen › Import** übernimmt mit **CSV importieren** Kunden und Lieferanten aus einer CSV-Datei, etwa dem Kontakt-Export von Lexware Office, mit Vorschau und ohne Dubletten ([CSV-Import](csv-import.md#kontakte)), auch Debitoren und Kreditoren aus einem DATEV-Export ([Kontakte aus DATEV](csv-import.md#kontakte-aus-datev)).

**Archivieren.** Kontakte lassen sich nicht löschen, nur mit **Archivieren** ausblenden und mit **Wiederherstellen** zurückholen. Archivierte Kontakte stehen nicht in der Kundenauswahl des Editors; in der Liste zeigst du sie mit **Archivierte zeigen**.

## Adressbuch am Handy

Haben gibt Kontakte und Ansprechpartner als Adressbuch heraus (CardDAV, nur zum Lesen). Im Handy steht es neben den eigenen Kontakten: Ruft ein Kunde oder Lieferant an, zeigt das Telefon seinen Namen, und ein neuer Kontakt in Haben kommt beim nächsten Abgleich an.

1. Unter **Einstellungen › KI-Assistenten und API** den Zugang einschalten und ein Token anlegen: **KI-Assistent (MCP)** auf **Aus** stellen, unter **Weitere Rechte** nur **Adressbuch (CardDAV)** anhaken, Gültigkeit **1 Jahr**.
2. Das Konto im Handy anlegen, überall mit beliebigem Benutzernamen und dem Token als Passwort:
    - iPhone: **Einstellungen › Apps › Kontakte › Kontakteaccounts › Account hinzufügen › Anderen Account hinzufügen › CardDAV-Account hinzufügen** (unter iOS 18 heißt der vorletzte Punkt **Andere**). Server ist die Adresse von Haben ohne `https://`, etwa `haben.example.de`.
    - Android: eine App für CardDAV wie DAVx⁵, Anmeldung mit URL und Benutzername, URL `https://haben.example.de`.
    - Thunderbird: neues CardDAV-Adressbuch mit der Adresse `https://haben.example.de/api/carddav/`.

Jeder aktive Kontakt wird eine Karte mit seinem Namen als Firma, Telefonnummern, E-Mail-Adressen, Webseite, Anschrift und Kundennummer; jeder aktive Ansprechpartner eine eigene Karte mit Firma, Funktion, Telefon und E-Mail, sein Name für die Sortierung geteilt in Nach- und Vorname („Muster, Erika“ am Komma, sonst am letzten Leerzeichen). Sammelkontakte stehen nie darin. Ein archivierter Kontakt verschwindet beim nächsten Abgleich samt seinen Ansprechpartnern, ein deaktivierter Ansprechpartner ebenso.

- Bankverbindung, USt-IdNr. und alles andere aus Haben stehen nicht darin.
- Geändert wird nur in Haben; Änderungen am Handy übernimmt Haben nicht. Das iPhone lässt eine Karte trotzdem bearbeiten, die Änderung bleibt aber nur dort, bis sich in Haben etwas ändert, das auf der Karte steht.
- Im Handy sehen alle Apps mit Zugriff auf die Kontakte auch diese Karten, etwa Messenger.
- Das Handy gleicht nur ab, wenn es Haben erreicht, unterwegs also nur, wenn Haben aus dem Internet oder per VPN erreichbar ist.
- Ein API-Token gilt höchstens ein Jahr; danach legst du ein neues an und trägst es am Handy als Passwort ein.

| Am Handy | Was du tust |
| --- | --- |
| iPhone, beim Anlegen: keine Verbindung per SSL möglich | Prüfen, ob Safari die Adresse öffnet, ob sie ohne `https://` und bei einem anderen Port mit `:Port` eingetragen ist und ob das Token das Recht **Adressbuch (CardDAV)** hat. Ohne SSL weiterzumachen ablehnen, sonst geht das Token unverschlüsselt. Danach das Formular abbrechen und neu beginnen. |
| iPhone, beim Sichern: der Account könne Kontakte möglicherweise nicht synchronisieren | Das Formular hat vorher einen Fehler gemeldet: abbrechen und neu beginnen. |
| Fragt nach dem Passwort | Das Token ist abgelaufen oder widerrufen, oder der Zugang ist ausgeschaltet: den Zugang einschalten oder ein neues Token anlegen und eintragen. |

## USt-IdNr. beim BZSt bestätigen

Für innergemeinschaftliche Lieferungen muss die USt-IdNr. des Kunden gültig sein ([§ 6a Abs. 1 Satz 1 Nr. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__6a.html)); bei Reverse Charge gilt der Kunde mit ihr als Unternehmer, wenn du sie samt Name und Anschrift hast bestätigen lassen (UStAE 3a.2 Abs. 9 Sätze 4 und 5). Das tut das Bundeszentralamt für Steuern (BZSt) im Bestätigungsverfahren ([§ 18e UStG](https://www.gesetze-im-internet.de/ustg_1980/__18e.html)); Haben fragt es über dessen [eVatR-Schnittstelle](https://api.evatr.vies.bzst.de/api-docs).

Die Karte **Bestätigung beim BZSt** auf der Detailseite zeigt:

- die letzte Antwort zur Nummer,
- bei gültiger Nummer den Vergleich von Name, Straße, PLZ und Ort (**Stimmt**, **Stimmt nicht**, **Nicht angefragt** oder **Nicht mitgeteilt**),
- darunter alle Abfragen, jede mit einem **PDF** für Ablage oder Außenprüfung.

**Wann Haben fragt:**

- nach dem Speichern unter **Kontakte**, wenn die Nummer noch nie angefragt wurde oder sich Name oder Anschrift seit der letzten Bestätigung geändert haben,
- jederzeit mit **Beim BZSt bestätigen**,
- [vor dem Festschreiben](rechnungen-umsatzsteuer.md#umsatzsteuer-auf-der-rechnung) einer Rechnung mit Reverse Charge oder innergemeinschaftlicher Lieferung,
- [vor dem Buchen](belege-ausland.md#ust-idnr-des-lieferanten-bestätigen) eines Belegs mit § 1a oder § 13b für eine EU-Leistung,
- in der [Zusammenfassenden Meldung](umsatzsteuer.md#vorprüfung-der-zm).

Erst fragt Haben einfach, ob die Nummer gültig ist, dann mit Name und Anschrift (qualifiziert), wie es die [FAQ des BZSt](https://www.bzst.de/DE/Unternehmen/Identifikationsnummern/Umsatzsteuer-Identifikationsnummer/FAQ/faq_ust_node.html) verlangen. Ans BZSt gehen deine USt-IdNr., die des Kontakts und bei der qualifizierten Abfrage Name, Straße, PLZ und Ort.

**Jeden Monat neu:** Eine Nummer kann nach der Bestätigung ungültig werden, und eine Bestätigung erst nach dem Umsatz genügt nicht (UStAE 6a.8 Abs. 6). Haben fragt deshalb jede USt-IdNr. aus Rechnungen mit Reverse Charge oder innergemeinschaftlicher Lieferung der letzten 12 Monate erneut, wenn die letzte Antwort älter als 30 Tage ist. Ist eine Nummer nicht mehr gültig, steht das unter **Zu erledigen** und in der nächsten [Erinnerung per E-Mail](fristen.md#erinnerungen-per-e-mail).

**Nachweis:** Jede Antwort speichert Haben unverändert mit Zeitpunkt, gesendeten Angaben und dem empfangenen Datensatz; dieser ist der Nachweis der qualifizierten Abfrage (UStAE 18e.1 Abs. 2 Sätze 3 bis 5). Eine schriftliche Bestätigung verschickt das BZSt nicht, rückwirkend bestätigt es nichts. Die Antworten lassen sich nicht ändern oder löschen und stehen im [Jahresarchiv](exporte.md#jahresexport). Das PDF in der Karte ist keine Bestätigung des BZSt.

**Wenn etwas schiefgeht:**

| Status | was du tust |
| --- | --- |
| Dienst nicht erreichbar oder Fehler beim BZSt | später erneut **Beim BZSt bestätigen**; Haben speichert nichts |
| Höchstzahl qualifizierter Abfragen erreicht | es bleibt bei der einfachen Bestätigung; später erneut fragen |
| Nummer syntaktisch falsch oder ungültig | Nummer beim Kunden erfragen und korrigieren |
| Karte sagt, deine USt-IdNr. fehlt | in den [Firmendaten](einrichtung.md#firmendaten) eintragen |
| Kontakt in einem Dialog, Import oder per API angelegt | auf der Detailseite **Beim BZSt bestätigen** |

Deutsche Nummern bestätigt das BZSt nicht. Mit `HABEN_EVATR=off` ([Umgebungsvariablen](installation-konfiguration.md#umgebungsvariablen)) fragt Haben nie.

## Rechnungen und Belege am Kontakt

**Vom Kontakt aus abrechnen.** Bei eingeschaltetem **Rechnungen schreiben** unter [Einstellungen › Bereiche](einrichtung.md#bereiche-ausblenden) kannst du Rechnungen am Kontakt schreiben und Zeiteinträge abrechnen. Oben auf der Detailseite eines Kunden öffnet **Rechnung schreiben** einen Entwurf, in dem der Kunde mit seinen Vorgaben (Format, Sprache, Skonto, [Umsatzsteuer](rechnungen-umsatzsteuer.md#umsatzsteuer-vom-kunden), der einzige aktive [Ansprechpartner](#ansprechpartner), die [Lieferanschrift](#lieferanschriften) aus der Vorgabe) schon gewählt ist; bei einem archivierten Kontakt bleibt die Auswahl leer. **Zeiteinträge** führt zu seinen [Zeiteinträgen](leistungen.md), wenn der Bereich [eingeschaltet](einrichtung.md#bereiche-ausblenden) ist. Liegen offene Einträge vor, nennt der Knopf ihre Dauer, etwa „Zeiteinträge · 3:30 offen“; dort legst du Einträge an oder rechnest ab.

Unter dem Formular zeigt die Detailseite, was mit dem Kontakt gelaufen ist:

- **Umsatz und Rechnungen** (Kunde): festgeschriebene Rechnungen aus Haben und die Einnahmen aus dem Archiv des Umzugs. Entwürfe zählen nicht. Storno, Korrektur und Gutschrift mindern im Jahr ihres eigenen Datums.
- **Ausgaben und Belege** (Lieferant): gebuchte [Belege](belege.md), mit Kategorie und Konto, und die Ausgaben aus dem Archiv. Stornierte und ungebuchte Belege zählen nicht.

Oben stehen die Summen je Jahr, netto und brutto; ein Klick auf ein Jahr zeigt seine Einträge.

- **Zugeordnet wird nur über den Kontakt**, nie über den Namen: Ein zweiter Kontakt mit gleichem Namen zählt nicht mit, ebenso wenig eine Rechnung, ein Beleg oder ein archivierter Beleg ohne Kontakt.
- **Das Jahr ist das Rechnungs- bzw. Belegdatum.** Die Seite ist eine Übersicht, keine EÜR: Zahlungsdatum, Ist- und Soll-Versteuerung spielen keine Rolle.
- Ein [übernommener offener Posten](umzug.md#schritt-3-offene-posten-übernehmen) steht nur einmal da, als Rechnung bzw. Beleg in Haben.

## SEPA-Lastschriftmandate

Ziehst du Rechnungen per Lastschrift ein, hinterlegst du das Mandat des Kunden, seine Einzugsermächtigung, auf seiner Detailseite unter **SEPA-Lastschriftmandate**. Dafür braucht es zuerst die Gläubiger-ID in den [Firmendaten](einrichtung.md#firmendaten). Mandate gibt es nur von Kunden.

| Feld | Hinweis |
| --- | --- |
| Mandatsreferenz | Wie auf dem Mandat; bis 35 Zeichen, jede nur einmal. Haben lehnt Zeichen ab, die eine Lastschriftdatei nicht erlaubt ([DFÜ-Abkommen](https://www.ebics.de/de/datenformate/gueltige-version)). |
| Unterschrieben am | Datum der Unterschrift; nicht in der Zukunft. |
| Verfahren | Basislastschrift (CORE) oder Firmenlastschrift (B2B). Eine Firmenlastschrift setzt voraus, dass der Kunde kein Verbraucher ist und das Mandat auch seiner Bank vorliegt. |
| Kontoinhaber, IBAN, BIC | Das Konto, von dem eingezogen wird; vorbelegt mit Name und IBAN des Kontakts. Die IBAN muss aus dem EWR sein. Die BIC ist optional. |
| Schon eingezogen | Für ein Mandat, auf das vor Haben schon Lastschriften liefen: Der nächste Einzug ist dann eine Folgelastschrift. Mit dem Tag des letzten Einzugs rechnet Haben den Verfall richtig. |

**Verfall nach 36 Monaten.** Ein Mandat, auf das 36 Monate lang keine Lastschrift eingereicht wurde, darf nicht mehr genutzt werden, gezählt ab dem letzten Einzug, auch wenn er zurückgegeben wurde ([SDD Core Rulebook](https://www.europeanpaymentscouncil.eu/sites/default/files/kb/file/2026-09/EPC016-06%202025%20SDD%20Core%20Rulebook%20version%201.2.pdf), [SDD B2B Rulebook](https://www.europeanpaymentscouncil.eu/sites/default/files/kb/file/2026-09/EPC222-07%202025%20SDD%20B2B%20Rulebook%20version%201.2.pdf)). Als Einzug zählt der letzte Einzug vor Haben und jede nicht stornierte Rechnung per [Lastschrift](rechnungen-zahlung.md#lastschrift) mit ihrem Fälligkeitstag; ohne Einzug zählt Haben ab der Unterschrift. Der Status neben jedem Mandat zeigt, bis wann es gilt oder seit wann es abgelaufen ist; für einen neuen Einzug braucht es dann ein neues Mandat.

**Nichts wird überschrieben.** Mandate, ihre PDFs und Widerrufe lassen sich nur anlegen, nicht ändern oder löschen; jede Änderung steht im Änderungsprotokoll. Ändert sich etwas am Mandat, etwa die Bankverbindung, legst du ein neues an. **PDF hinterlegen** speichert das unterschriebene Mandat; ein späteres PDF ersetzt es in der Anzeige, das frühere bleibt gespeichert. **Widerrufen** beendet ein Mandat ab heute, nach einer Rückfrage. Ein eigenes System, etwa eine Abo-Plattform, legt Mandate über die [REST-API](api.md#lastschriftmandate) an, liest sie mit Status und widerruft sie.
