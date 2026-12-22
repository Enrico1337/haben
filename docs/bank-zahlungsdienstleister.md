---
title: "PayPal, Stripe, Google Play und App Store in Haben"
description: >-
  PayPal, Stripe, Shopify Payments, eBay, Etsy, Amazon, Google Play und App Store als eigenes Konto importieren und abgleichen, mit Gebühren und Auszahlungen.
---

# Zahlungsdienstleister

PayPal, Stripe, Shopify Payments, eBay, Etsy, Amazon, SumUp, Google Play oder der App Store führen ein eigenes Guthaben: Kunden zahlen dorthin, der Dienstleister behält Gebühren ein, zieht Erstattungen und Rückbuchungen ab und zahlt den Rest gesammelt auf dein Bankkonto aus. Eine Auszahlung auf der Bank entspricht dann vielen Rechnungen abzüglich vieler Gebühren. Dafür legst du den Dienstleister als eigenes Konto an; für den Abruf von PayPal, Stripe, eBay und Etsy legt Haben es selbst an (siehe [Verbindungen über die API](#verbindungen-über-die-api)).

| Anbieter | Export beim Anbieter | Abruf |
| --- | --- | --- |
| PayPal | Aktivitäten als CSV | [über die API](#paypal-umsätze-über-die-api) |
| Stripe | Saldenverlauf, in den Spalten zusätzlich `customer_name` und `customer_email`, sonst haben Zahlungen ohne Beschreibung keinen Namen | [über die API](#stripe-umsätze-über-die-api) |
| Shopify Payments | Transaktionen | – |
| eBay | Transaktionsbericht im Verkäufer-Cockpit Pro | [über die API](#ebay-umsätze-über-die-api) |
| Etsy | Monatliche Abrechnungen | [Zahlungsverlauf über die API](#etsy-zahlungsverlauf-über-die-api) |
| Amazon | Settlement Report im Format V2 im Seller Central | [über die SP-API](#amazon-abrechnungen-über-die-sp-api) |
| Google Play, App Store | – | [Finanzberichte](#google-play-und-app-store) |
| SumUp, **Anderer Zahlungsdienstleister** | kein Import, die Einrichtung legt nur das Konto an; Umsätze [von Hand](bank-von-hand.md) | – |

## Konto anlegen und importieren

1. Unter **Einstellungen › Bank** **Konten hinzufügen › Zahlungsdienstleister hinzufügen** wählen, dann den Anbieter in der Combobox suchen und übernehmen. Die Wahl führt direkt zur Einrichtung. Unter jedem steht, wie seine Umsätze kommen. Bei PayPal, Stripe und eBay fragt der erste Schritt, ob über die API ([Verbindungen über die API](#verbindungen-über-die-api)) oder **Mit Exportdatei**, bei Etsy, ob über die [Verbindung unter **Einstellungen › Bank**](#etsy-zahlungsverlauf-über-die-api) oder mit Datei, bei Amazon, ob mit Exportdatei oder [über die SP-API](#amazon-abrechnungen-über-die-sp-api).
2. **Konto:** einen Namen, bei **Amazon** den Marktplatz; gibt es schon ein Konto des Anbieters, lässt es sich wählen.
    - Das Konto hat keine IBAN, aber ein eigenes Verrechnungskonto: SKR03 1361 bis 1369, SKR04 1461 bis 1469, je Dienstleister eine Nummer.
    - Im Feld **Sachkonto** wählst du stattdessen ein Bank-Sachkonto (SKR03 1201 bis 1288, SKR04 1801 bis 1888), wenn deine Steuerberatung das Guthaben wie ein Bankkonto führt; ob das passt, klärst du mit ihr. Wie bei Bankkonten lässt es sich unter **Name und Zweck** bis zur ersten Buchung ändern ([Sachkonto](bank.md#sachkonto)).
3. **Datei:** Der Schritt sagt, wo der Export beim Anbieter liegt (siehe Tabelle oben). Haben legt das Konto an und importiert die gewählten Dateien; **Nur Konto anlegen, Datei später** legt es ohne Datei an.
4. Neue Exporte importierst du unter **Bank** beim gewählten Konto über **Datei importieren**. Ohne Export und ohne Abruf trägst du die Umsätze über **⋯ › Umsatz eintragen …** [von Hand](bank-von-hand.md) ein.

Ein Export geht nur in das Konto desselben Anbieters, nicht in ein Bankkonto und nicht in ein Konto, das Haben über die API abruft; Amazon nimmt beides an. Ein Konto „Anderer Zahlungsdienstleister“ nimmt jeden Export an, außer einer Amazon-Abrechnung.

## Was der Import übernimmt

Jede Zeile des Exports wird zu bis zu zwei Umsätzen: dem Bruttobetrag (Kundenzahlung, Erstattung, Auszahlung) und der einbehaltenen Gebühr. Nur abgeschlossene Zeilen in Euro werden übernommen; die übrigen meldet Haben. Dazu je Anbieter:

- **PayPal:** Nimm den Export mit der Spalte „Auswirkung auf Guthaben“ (englisch „Balance Impact“), sonst bleiben Vormerkungen wie die „Allgemeine Autorisierung“ stehen und die Bankgutschrift zur Lastschrift fehlt. Mit der Spalte lässt Haben weg, was kein Geld bewegt, auch vorübergehende Einbehaltungen. Schon importierte Vormerkungen entfernt ein erneuter Import nicht; stehen Vormerkung und Rückbuchung beide im Konto, [verrechnest du sie](bank.md#gegenläufige-umsätze-verrechnen).
- **PayPal per Lastschrift:** Die „Bankgutschrift auf PayPal-Konto“ übernimmt Haben, obwohl PayPal sie als ausstehend führt: Sie ist das Gegenstück der Lastschrift auf dem Bankkonto ([Auszahlungen](#auszahlungen)). Ebenso die „Allgemeine Abbuchung“ mit Wirkung „Soll“, mit der PayPal eine Erstattung aufs Bankkonto zurücküberweist, und die „Von Nutzer eingeleitete Abbuchung“ mit Wirkung „Soll“, die Sofortabbuchung aufs Bankkonto, die dauerhaft auf „Wird bearbeitet“ steht. Die Sofortabbuchung erkennt Haben im englischen Export noch nicht.
- **Shopify** nennt Auszahlungen nicht als eigene Zeile: Haben bildet je ausgezahlter Transaktion einen Auszahlungsteil am Auszahlungstag, mit der Auszahlungs-ID im Verwendungszweck; jeder Teil kommt genau einmal an.
- **Etsy-Monatsabrechnung:** Ein Verkauf wird zum Bruttobetrag; Gebühren, Etsy Ads und Offsite Ads werden je eigene Umsätze, die du der monatlichen [Sammelrechnung](#sammelrechnung-der-gebühren) zuordnest. Steuer, die Etsy für den Käufer abführt (etwa Sales Tax), verrechnet Haben mit dem Verkauf derselben Bestellung am selben Tag, sodass er mit dem Betrag der Rechnung ankommt. Findet Haben keinen solchen Verkauf, bleibt die Steuer als eigener Umsatz „Umsatzsteuer“ mit Hinweis stehen; wie sie zu buchen ist, klärst du mit deiner Steuerberatung.
- **Amazon-Abrechnung (Settlement Report):** Ein Amazon-Konto gehört zu genau einem Marktplatz; beim Anlegen ist er Pflicht, und eine Abrechnung eines anderen Marktplatzes lehnt Haben ab. Übernommen werden die Euro-Marktplätze (Amazon.de, .fr, .it, .es, .nl, .com.be, .ie) und, umgerechnet, Amazon.co.uk, .pl und .se (unten). Je Bestellung entstehen der Erlös brutto und die einbehaltene Gebühr. Steht die Bestellnummer als [Bestellnummer oder eigene Auftragsnummer](rechnungen.md#bestellnummer-auftrag-und-lieferschein) an der Rechnung, schlägt der Bankabgleich sie vor. Wie der Erlös zu kontieren ist (Marktplatz, Lieferland, OSS), klärst du mit deiner Steuerberatung.
- **eBay-Transaktionsbericht:** Eine Bestellung oder Rückerstattung wird zum Transaktionsbetrag und zu den einbehaltenen Gebühren. Steuer, die eBay selbst abführt (Spalte „Von eBay eingezogene Steuer“), zählt weder zum Erlös noch zu den Gebühren. Welche Spalten der Bericht enthält, stellst du bei eBay ein; Haben braucht mindestens Datum, Typ, Nettobetrag und Auszahlung Nr., für die Trennung der Gebühren den Transaktionsbetrag (inkl. Kosten).

> [!WARNING]
> eBay hält die Daten nur 90 Tage vor: Lade den Bericht mindestens jedes Quartal herunter.

**Amazon.co.uk, .pl und .se (GBP, PLN, SEK):** Haben bucht diese Abrechnungen in Euro zum Umsatzsteuer-Umrechnungskurs des BMF des Monats, in dem die Mitte des Zeitraums liegt; ein Kurs je Abrechnung, wie beim App Store. Der Zweck nennt Originalbetrag und Kurs. Fehlt der Kurs, übernimmt Haben nichts und nennt Währung und Monat; nach dem Eintragen unter **Einstellungen › Fremdwährung** importierst du die Datei erneut, der Abruf über die SP-API holt sie von selbst nach. Andere Währungen lehnt Haben ab.

- **Vortrag:** `Payable to Amazon` ist der Saldo früherer Abrechnungen, kein Umsatz; ein leeres Konto bucht ihn einmal als „Vortrag“. Importierst du eine ältere Abrechnung nach einer jüngeren, bleiben ihre Umsätze zuordenbar, und die Hilfsbuchung „Vortrag schon gebucht“ (bei Amazon gibt es sie nicht, sie gehört zu keiner Rechnung) hebt ihre Summe auf, weil die jüngere deren Saldo schon enthält. So steht das Konto in jeder Reihenfolge auf dem Gesamtsaldo der jüngsten Abrechnung, bis auf die Kursdifferenz. Der Abruf lädt nach Zeitraum, älteste zuerst; die Hilfsbuchung entsteht dort nur, wenn schon eine jüngere Abrechnung aus einer Datei im Konto liegt.
- **Negativer Saldo:** Amazon verrechnet einen negativen Gesamtsaldo mit künftigen Erlösen. Haben bucht dann keine Auszahlung und weist darauf hin; ein positiver Saldo wird als Euro-Auszahlung gebucht (mit einem Vortrag zu anderem Kurs bleibt die Kursdifferenz im Konto stehen).
- **Ausgleich zwischen Marktplätzen:** „Ausgleich gegen Amazon.de“ schlägt Haben als Geldtransit zum Amazon-Konto dieses Marktplatzes vor, sofern es genau eins gibt; das gilt auch in Euro. Weitere Sonderzeilen heißen „Kartenzahlung“ (`Successful Charge`) und „Reserve“ (`Current/Previous Reserve Amount`).
- **Kursdifferenz:** Die Euro-Auszahlung auf der Bank weicht ab, weil Amazon mit eigenem Kurs wechselt. Haben ordnet sie nicht dem Bankeingang zu und bucht die Differenz nicht; das gibt es nur beim Ausgleich einer Rechnung oder eines Belegs in Fremdwährung. Wie du sie führst, klärst du mit deiner Steuerberatung (üblich: SKR03 2660 Ertrag, 2150 Aufwand; SKR04 4840 Ertrag, 6880 Aufwand).

## Zahlungen und Gebühren zuordnen

Zahlungen ordnest du wie auf der Bank den Rechnungen zu, mit dem vollen Bruttobetrag. Der Erlös und bei Ist-Versteuerung die Umsatzsteuer zählen damit am Tag der Zahlung beim Dienstleister, nicht erst bei der Auszahlung.

**Zahlung und Gebühr stehen in der Liste in einer Zeile** (PayPal, Stripe, Shopify Payments, eBay, Amazon), solange beide ganz offen sind; bei Etsy stehen sie immer einzeln.

- Ordnest du die Zahlung einer Rechnung oder einem Beleg zu, bleibt die Gebühr offen und erscheint danach als eigene Zeile. Das Kästchen **Gebühr mitbuchen** ist aus, weil die Gebühren von Stripe und Shopify meist unter § 13b fallen und einen Beleg brauchen; ohne ihn fehlte die Steuer in der Voranmeldung.
- Setzt du das Häkchen, ordnet **Zuordnen und Gebühr buchen** beides zu: die Zahlung brutto, die Gebühr als Nebenkosten des Geldverkehrs ohne Steuer. Das passt bei steuerfreien Gebühren wie denen von PayPal. Für Vorsteuer oder § 13b wählst du unter **Steuer der Gebühr** den gebuchten Beleg der Gebühr.
- Gebühren, die du nicht mit der Zahlung buchst, buchst du **ohne Rechnung** als Kontoführung und Bankgebühren, oder du ordnest sie der monatlichen [Sammelrechnung](#sammelrechnung-der-gebühren) des Dienstleisters zu.

Gebucht wird statt auf die Bank auf das Verrechnungskonto des Dienstleisters oder, wenn gewählt, auf sein Bank-Sachkonto. Ist alles zugeordnet, steht es auf null, sobald das Guthaben ausgezahlt ist.

In der **Übersicht** erscheinen Umsätze eines Dienstleisters, die seit über zwei Wochen offen sind.

## Auszahlungen

Auszahlungen sind Geldtransit:

- **Im Konto des Dienstleisters** schlägt Haben bei einer Auszahlung „Geldtransit“ vor und sucht auf den Bankkonten den Eingang über denselben Betrag (± 5 Tage), dessen Gegenpartei der Dienstleister ist. **Beide Seiten als Geldtransit buchen** ordnet beide zu.
- **Auf der Bank** erkennt Haben einen Umsatz von „PayPal …“ nur mit Gegenstück im PayPal-Konto als Geldtransit: einen Eingang mit der Auszahlung, eine Lastschrift mit der Bankgutschrift. Ohne Gegenstück ist eine mit PayPal bezahlte Rechnung kein Geldtransit.
- **Gegenbuchung selbst wählen:** Ein Konto „Anderer Zahlungsdienstleister“ hat kein Muster für die Gegenpartei, Haben schlägt dort keine Gegenbuchung vor. Wie du sie selbst wählst, steht unter [Vorschläge ohne Rechnung und Geldtransit](bank.md#vorschläge-ohne-rechnung-und-geldtransit).
- **Shopify Payments:** Haben verbindet den Eingang auf der Bank mit allen Teilen derselben Auszahlungs-ID, wenn sie zusammen genau den Eingang ergeben. Fehlt ein Teil noch, etwa weil der Export des Vormonats fehlt, gibt es keinen Vorschlag.

Liegt der Eingang auf einem Privatkonto, bucht Haben ihn als Privatentnahme ([Privates Konto](bank.md#privates-konto-geschäftsvorfälle-gegen-entnahme-und-einlage)); im Konto des Dienstleisters bleibt es beim Geldtransit.

In der **Übersicht** erscheint auch ein Geldtransit ohne Gegenseite: Bleibt auf dem Geldtransitkonto ein Saldo stehen, fehlt zu einem Übertrag oder einer Auszahlung die andere Seite.

## Saldo und Anfangsbestand

Ein Dienstleister nennt beim Import keinen Kontostand. Ohne Anfangsbestand ist der Saldo die Summe der importierten Umsätze, und die Kachel nennt „Summe seit …“.

Unter **⋯ › Name und Zweck …** trägst du den **Anfangsbestand** ein: den Stand beim Anbieter am Ende des **Stichtags**, etwa aus seinem Kontoauszug. Vorgeschlagen ist der Tag vor dem ersten Umsatz. Der Saldo ist dann dieser Stand plus die Umsätze danach, auf der Kachel des Kontos und in der [Liquiditätsvorschau](liquiditaet.md). Ein beim [Umzug aus sevDesk](sevdesk.md#anfangsbestand-der-bankkonten) bestätigter Anfangsbestand gilt ebenso.

Haben bucht dabei nichts: Für die EÜR braucht es keine Buchung. Bei GmbH und UG gehört das Guthaben in die [Eröffnung](gmbh-abschluss.md#saldenvortrag-und-eröffnung-gmbh-und-ug); den Anfangsbestand aus sevDesk schlägt Haben dort vor, einen von Hand eingetragenen buchst du selbst.

## Sammelrechnung der Gebühren

Stellt der Dienstleister die Gebühren monatlich in Rechnung (mit Umsatzsteuer oder als § 13b):

1. Die Rechnung unter [Belege](belege.md) hochladen und buchen. Stehen Gebühren verschiedener Art darauf, etwa Transaktionsgebühren und Werbung, [teilst du den Beleg auf](belege.md#mehrere-kategorien-auf-einem-beleg).
2. Im Konto des Dienstleisters eine Gebühr wählen; passt der Beleg genau, steht er schon als Vorschlag da, sonst wählst du ihn in der Auswahl. Steht ein anderer Vorschlag da, öffnet sie **Rechnung oder Beleg wählen** am Pfeil neben dem Hauptknopf.
3. Am Pfeil unter **Rest oder Gebühren buchen** **Alle offenen Gebühren aus … diesem Beleg zuordnen** wählen.

Das ordnet die offenen Gebühren des Monats dem Beleg zu, bis er erledigt ist; Vorsteuer bzw. § 13b laufen einmal über den Beleg. Gutschriften des Monats gehen nur mit, wenn Gebühren und Gutschriften zusammen genau den offenen Betrag des Belegs ergeben; sonst bleiben sie offen. Fehlt die Rechnung noch, bleiben die Gebühren offen.

## Google Play und App Store

Google und Apple verkaufen deine Apps im eigenen Namen (als Kommissionär, § 3 Abs. 11a UStG) und rechnen monatlich mit dir ab: Dein Entgelt ist, was nach Provision und Steuer übrig bleibt. Haben holt die Finanzberichte dafür selbst ab, legt sie unverändert unter **Archiv** ab (Art „Finanzbericht eines App-Stores“) und übernimmt je Monat diesen Auszahlungsanspruch als Umsatz in das Zahlungsdienstleister-Konto des Stores.

1. Unter **Verbindungen › Konten hinzufügen › Zahlungsdienstleister hinzufügen**, **Google Play** bzw. **App Store** wählen: Die Einrichtung legt das Konto an (oder nimmt ein vorhandenes) und führt zum Abschnitt unter **Einstellungen › Bank**.
2. Unter **Einstellungen › Bank › Stores und Marktplätze › Google Play und App Store** den Zugang eintragen. Haben prüft ihn beim Speichern mit einem Abruf.
    - **Google Play:** Lege in der Google Cloud ein Servicekonto mit JSON-Schlüssel an und lade seine E-Mail-Adresse in der Play Console unter Nutzer und Berechtigungen mit „Finanzdaten ansehen“ für alle Apps ein; Rollen am Bucket der Berichte gibt es nicht.
    - **App Store:** In App Store Connect unter Benutzer und Zugriff › Integrationen einen **Team-Schlüssel** mit der Rolle Finanzen anlegen (persönliche Schlüssel sehen keine Finanzberichte) und Issuer ID, Key ID, die Datei `AuthKey_….p8` und die Vendor-Nummer (Zahlungen und Finanzberichte) eintragen.
3. Haben ruft die Berichte etwa täglich ab. Mit **Jetzt abrufen** startest du den Abruf sofort. Auch ohne neuen Monatsbericht hält ein erfolgreicher Abruf das Konto [auf der Bankseite](bank.md#konten-und-verbindungen) aktuell. „Berichte ab Monat“ ist der erste Berichtsmonat, den Haben holt.

**Was Haben übernimmt:**

- **Google Play:** den Einnahmenbericht, nicht die geschätzten Verkäufe; je Monat einen Umsatz am Monatsletzten über die Summe aller Zeilen, eine Korrekturdatei als eigenen Umsatz. Haben übernimmt nur Berichte in Euro; eine andere Auszahlungswährung stellst du im Zahlungsprofil von Google um. Quellen: [Berichte herunterladen und exportieren](https://support.google.com/googleplay/android-developer/answer/6135870), [Einnahmenbericht auswerten](https://support.google.com/googleplay/android-developer/answer/2482017).
- **App Store:** je Fiskalmonat und Währung einen Umsatz über den Anteil des Entwicklers. Apples Fiskalmonat reicht einige Tage in den Nachbarmonat; Haben führt ihn unter dem Kalendermonat, den er überwiegend abdeckt, und rechnet Fremdwährung mit dem [Umsatzsteuer-Umrechnungskurs](einrichtung.md#fremdwährung) dieses Monats um (§ 16 Abs. 6 UStG). Fehlt der Kurs noch, kommt die Währung erst, wenn er vorliegt. Quellen: [Download Finance Reports](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-financereports), [Financial report fields](https://developer.apple.com/help/app-store-connect/reference/reporting/financial-report-fields/).

Jeder Monatsumsatz kommt genau einmal ins Konto. Jeder Bericht kommt genau einmal ins Archiv und lässt sich danach weder ändern noch löschen; lässt er sich nicht lesen, bleibt er im Archiv und Haben meldet es beim Abruf.

**Auszahlung:** Keiner der Berichte nennt die Zahlung auf dein Bankkonto. Kommt sie an (Gegenpartei etwa „Google Payment Ireland“ bzw. „Apple Distribution Intl Ltd“, bei Apple auch ein Verwendungszweck mit „DEVELOPER PROCEEDS,APPLE“), zeigt Haben beim Eingang auf der Bank **Auszahlung von Google Play** bzw. **App Store** mit den offenen Monatsumsätzen; vorgewählt sind die ältesten, die zum Betrag passen. **Als Auszahlung buchen** legt im Konto des Stores die Auszahlung an und bucht sie dort als Geldtransit, auf dem Geschäftskonto ebenfalls als Geldtransit, auf einem [Privatkonto](bank.md#privates-konto-geschäftsvorfälle-gegen-entnahme-und-einlage) als Privatentnahme. In der GbR wählst du dort den **Gesellschafter**, dem die Entnahme zugerechnet wird.

- **Google** zahlt in Euro genau die Monatsbeträge; ergeben die gewählten Monate nicht den Eingang, bucht Haben nichts.
- **Apple** zahlt alle Währungen gesammelt zu eigenen Kursen. Die Abweichung legt Haben als Umsatz „Kursdifferenz“ an und bucht sie als Kursertrag (SKR03 2660, SKR04 4840) bzw. Kursaufwand (SKR03 2150, SKR04 6880). Eine Abweichung über 10 % nimmt Haben nicht an; dann fehlt meist ein Monat in der Auswahl, oder es ist einer zu viel. Fehlt für einen gewählten Monat noch ein Umrechnungskurs, trage ihn unter **Einstellungen › Fremdwährung** ein und rufe die Berichte erneut ab.

Jeder Monat lässt sich nur einer Auszahlung zuordnen. Hebst du den Geldtransit auf, bleibt die Auszahlung im Konto des Stores stehen und lässt sich wieder mit dem Eingang verbinden.

**Rechnung an die Store-Gesellschaft:** Im Kommissionsmodell erbringst du deine Leistung an den Store, nicht an die Käufer ([EuGH C-101/24 Xyrality](https://curia.europa.eu/juris/liste.jsf?num=C-101/24)). Sitzt die Gesellschaft im EU-Ausland, ist die Leistung dort steuerbar (§ 3a Abs. 2 UStG) und die Gesellschaft schuldet die Steuer: Reverse Charge, Kz 21 und [Zusammenfassende Meldung](umsatzsteuer.md#zusammenfassende-meldung). Eine Gutschrift stellen Google und Apple dir dafür nicht aus. Haben legt deshalb je Monat (bei Apple je Monat und Währung) einen Rechnungsentwurf an:

1. Unter **Kontakte** die Gesellschaft mit Anschrift und USt-IdNr. anlegen, wie sie in deinem Vertrag bzw. Zahlungsprofil steht (bei Google in der Regel Google Commerce Ltd, bei Apple für die meisten Länder Apple Distribution International Ltd, beide Irland). Der Kontakt braucht die Rolle **Kunde**; hast du ihn nur als Lieferanten angelegt, setze zusätzlich den Haken **Kunde**.
2. Unter **Einstellungen › Bank › Stores und Marktplätze › Google Play und App Store** bei **Store-Gesellschaft für die Rechnungsentwürfe** diesen Kontakt wählen. Ab dann legt jeder Abruf für neu übernommene Monate einen Entwurf an; **Rechnungsentwürfe für alle Monate anlegen** holt das für ältere nach.
3. Den Entwurf unter **Rechnungen** prüfen und festschreiben, dann im Konto des Stores dem Monatsumsatz zuordnen.

Der Entwurf

- geht über den Auszahlungsanspruch des Monats, zu 0 % mit Reverse Charge bei einer Gesellschaft im EU-Ausland (auch in Monaco, siehe [Umsatzsteuer](umsatzsteuer.md#zusammenfassende-meldung)) bzw. als nicht steuerbare Leistung ins Drittland (Kz 45) bei einer außerhalb,
- ist auf Englisch, mit dem Berichtszeitraum als Leistungszeitraum,
- trägt bei Fremdwährung den Kurs des Monatsumsatzes, damit Rechnung und Umsatz in Euro übereinstimmen.

Ein gelöschter Entwurf kommt beim Abruf nicht wieder. Keinen Entwurf gibt es ohne gewählten Kontakt, für einen Monat ohne positiven Betrag und als Kleinunternehmer (das klärst du mit deiner Steuerberatung).

**Grenzen:**

- Apple verkauft in manchen Ländern über andere Gesellschaften als Apple Distribution International; Haben legt alle Entwürfe an den einen gewählten Kontakt an. Prüfe sie vor dem Festschreiben gegen deinen Vertrag.
- Kz 21 zählt Haben nach dem Rechnungsdatum, nicht nach dem Monat der Leistung (siehe [Umsätze ohne Steuer](umsatzsteuer.md#umsätze-ohne-steuer-kz-21-41-43-45-und-48)); ein Entwurf vom Abruf Anfang des Folgemonats landet damit einen Monat später.
- Wie der Monatsumsatz zu buchen ist, klärst du mit deiner Steuerberatung.

## Verbindungen über die API

PayPal, Stripe und eBay ruft Haben über deren Schnittstelle ab. Verbunden wird unter **Verbindungen** mit **Konten hinzufügen › Zahlungsdienstleister hinzufügen**; **Über die API** führt durch die Schritte:

1. **Zugang:** eintragen, was der Anbieter braucht (steht in seinem Abschnitt unten), und **Zugang prüfen**. Haben zeigt die Kennung des Kontos beim Anbieter; ist es schon verbunden, nennt Haben die Verbindung und geht nicht weiter.
2. **Name und Zeitraum:** einen **Namen** vergeben, etwa „Shop DE“, dazu **Konto in Haben**, **Abruf ab** und **Automatischer Abruf** (stündlich, täglich oder wöchentlich). **Speichern und abrufen** legt die Verbindung an.
3. **Erster Abruf:** läuft sofort; das Ergebnis mit neuen Umsätzen, Meldungen und Konflikten steht im selben Schritt.

Danach steht die Verbindung als Zeile unter **Einstellungen › Bank**: der Pfeil (**Jetzt abrufen**) holt die Umsätze sofort, **⋯ › Bearbeiten …** ändert Zugang und Einstellungen, **⋯ › Verbindung entfernen** löscht den Zugang. Übernommene Umsätze bleiben im Konto stehen. Schlägt ein Abruf fehl, steht **Zugang ändern** an der Zeile und im Hinweis unter den Kacheln.

Jeder Abruf – nach Zeitplan oder mit **Jetzt abrufen** – steht danach im [Abrufprotokoll](bank.md#verbindungen), auch wenn er nichts Neues fand.

Zugangsdaten aller Anbieter liegen verschlüsselt in der Datenbank. Schon Übernommenes erkennt Haben bei jedem Abruf wieder.

Liefert ein Anbieter eine übernommene Bewegung mit anderem Betrag, Tag oder anderer Art, nimmt Haben den Abruf nicht an und zeigt den Konflikt zum Klären, mit denselben zwei Wegen wie beim [Bankabruf](bank.md#konflikt-klären). Eine Art, die Haben nicht einordnet, übernimmt es mit Hinweis; der Zeitraum gilt dann nicht als vollständig abgerufen.

Welches Konto in Haben eine Verbindung füllt:

- Mehrere Verbindungen beim selben Anbieter gehen, etwa zwei Stripe-Konten; jede schreibt in ihr eigenes Konto.
- Steht unter **Konto in Haben** „Automatisch“, nimmt Haben das älteste freie, nicht [stillgelegte](bank.md#konto-stilllegen) Konto des Anbieters oder legt eines mit dem Namen der Verbindung an.
- Nach dem ersten Abruf schreibt dasselbe Konto beim Anbieter immer in dasselbe Konto in Haben, auch nach Entfernen und neu Verbinden.
- Haben sieht neun Verrechnungskonten für Zahlungsdienstleister vor, über alle Anbieter zusammen; sind alle vergeben, lehnt Haben eine Verbindung ab, die ein neues Konto braucht.

Die Abrechnungen von Amazon holt Haben getrennt davon ([Amazon-Abrechnungen über die SP-API](#amazon-abrechnungen-über-die-sp-api)).

## eBay-Umsätze über die API

Unter **Verbindungen › Konten hinzufügen › Zahlungsdienstleister hinzufügen › eBay › Über die API** verbindest du dein Verkäuferkonto.

1. Im [eBay Developer Portal](https://developer.ebay.com/my/keys) ein freigeschaltetes Live- oder Sandbox-Keyset bereitstellen. Dafür verlangt eBay eine öffentliche Meldestelle für Kontolöschungen ([eBay-Kontolöschungs-Meldungen](bank-ebay-kontoloeschungen.md)).
2. Als akzeptierte OAuth-Rückleitung die HTTPS-Adresse von Haben mit `/api/zahlungsdienstleister/callback` hinterlegen. Den zugehörigen **RuName** sowie **Client-ID** und **Client Secret** in Haben eintragen und die passende Umgebung wählen. [eBay-Vorgaben für die Rückleitung](https://developer.ebay.com/api-docs/static/oauth-redirect-uri.html)
3. **Mit eBay verbinden** und anschließend **Bei eBay freigeben** wählen. Haben benötigt den Finances-Zugang und die öffentliche Kennung deines Verkäuferkontos. Nach der Rückleitung **Zugang prüfen** wählen, danach Name, Konto, Startdatum und Abrufrhythmus festlegen.

Der Abruf übernimmt Zahlungen und einbehaltene Gebühren getrennt, außerdem Erstattungen mit rückvergüteten Gebühren, Rückbelastungen, sonstige Gebühren und abgeschlossene Auszahlungen. Käuferdaten und Freitexte verwirft Haben. Unbekannte Arten, ausstehende Bewegungen, Fremdwährungen und Beträge unter einem Cent hält Haben mit Hinweis zur Prüfung zurück.

[eBay liefert Finanzdaten](https://developer.ebay.com/api-docs/sell/finances/release-notes.html#v1.17.3) bis zu fünf Jahre zurück. Wechselst du vom Export zum Abruf, ist der gewählte Starttag die Grenze zwischen beiden.

Die Verkäuferfreigabe hat eine eigene Ablaufzeit. Vorher erscheint eine Aufgabe in der Übersicht und bei eingerichteter Erinnerung eine E-Mail; zum Erneuern unter **Einstellungen › Bank › eBay › Bearbeiten** erneut **Mit eBay verbinden** wählen.

## PayPal-Umsätze über die API

Statt des Aktivitätenexports (CSV) kann Haben die Umsätze von PayPal selbst abrufen: nach Zeitplan und mit **Jetzt abrufen**. Der Export bleibt der Weg für Zeiträume vor dem ersten Abruf; für einen Zeitraum nimmst du nur einen Weg.

**Bei PayPal (einmalig):** Im [Developer Dashboard](https://developer.paypal.com/dashboard/applications/live) unter **Apps & Credentials** eine App für die **Live**-Umgebung anlegen (für Tests eine in der **Sandbox**) und in ihren Features **Transaction Search** einschalten. Haben braucht nur lesenden Zugriff. Fehlt das Recht, nennt Haben an der Verbindung „Transaction Search“.

**In Haben:** Eine [Verbindung](#verbindungen-über-die-api) mit Anbieter **PayPal** anlegen: Client-ID und Secret eintragen, die **Umgebung** (Live oder Sandbox) und die **Zeitzone des PayPal-Kontos** wählen, später **Abruf ab**. PayPal liefert Transaktionen der letzten drei Jahre; einen älteren **Abruf ab** lehnt Haben ab. Live und Sandbox haben verschiedene Zugangsdaten.

> [!WARNING]
> Eine ausstehende Zahlung holt Haben höchstens 45 Tage zurück nach. Bleibt sie länger offen, fehlt sie im Konto, ohne dass der Abruf es meldet. Für sie bleibt der Aktivitätenexport.

**Was im Konto ankommt:** Zahlungen brutto und ihre Gebühr als eigene Zeile, Erstattungen und Rückbuchungen mit Bezug auf die Zahlung, Abbuchungen auf das Bankkonto als Geldtransit. Eine später zurückgebuchte Zahlung bleibt gebucht; die Rückbuchung ist ein eigener Umsatz. Ausstehende und abgelehnte Zahlungen sind keine Umsätze, die Meldung des Abrufs nennt sie; die Bankgutschrift zu einer Lastschrift und die Allgemeine Abbuchung zu einer Erstattung übernimmt Haben auch, wenn PayPal sie noch als ausstehend meldet, ebenso die Sofortabbuchung aufs Bankkonto (Ereigniscode T0403, Status R), die PayPal nie abschließt. Reservierungen im Guthaben lässt Haben aus.

**Zeitzone:** Haben bildet den Buchungstag in der Zeitzone, die du beim Verbinden einstellst (Standard `Europe/Berlin`); sie sollte der Spalte „Zeitzone“ deines Exports entsprechen. Ändere sie nicht nachträglich: Derselbe Umsatz mit anderem Tag wäre ein Konflikt, der den Abruf anhält.

**Grenzen:**

- **CSV und Abruf:** Bei Überschneidungen zeigt Haben Umsätze mit derselben PayPal-Kennung und demselben Betrag als [mögliche Dubletten](bank.md#dubletten). Vermeide das, indem du **Abruf ab** auf den Tag nach dem letzten Tag des Exports stellst.
- **Tag:** Der Export nennt den Tag der Fertigstellung, der Abruf den Beginn der Transaktion; bei verzögerten Zahlungen wie einer Lastschrift weichen sie ab.
- **Nur Euro:** Andere Währungen meldet Haben und übernimmt sie nicht.
- **Kein Saldo:** Was vor **Abruf ab** im Guthaben lag, trägst du als Anfangsbestand ein (siehe [Saldo und Anfangsbestand](#saldo-und-anfangsbestand)).
- Der Abruf ist noch nicht an einem Konto im Livebetrieb geprüft.

## Etsy-Zahlungsverlauf über die API

Statt der Monatsabrechnung kann Haben den Zahlungsverlauf von Etsy Payments selbst abrufen: nach Zeitplan und mit **Jetzt abrufen**. Nimm für einen Zeitraum nur einen Weg; hat ein Monat schon Umsätze aus der CSV, weist Haben beim Abruf darauf hin.

**Bei Etsy (einmalig):**

1. Auf [etsy.com/developers](https://www.etsy.com/developers) eine App anlegen und **Keystring** und **Shared Secret** kopieren.
2. Als **Redirect-URI** `<Adresse von Haben>/api/etsy/callback` eintragen, mit genau der Adresse, unter der du Haben im Browser öffnest.
3. Die App braucht die Rechte `transactions_r` und `shops_r`; Etsy fragt sie bei der Freigabe ab.

**In Haben:**

1. Unter **Einstellungen › Bank** in der Karte **Etsy Payments** App-Schlüssel und Geheimnis eintragen, **Abruf ab Monat** und unter **Automatischer Abruf** stündlich, täglich (Vorgabe), wöchentlich oder monatlich wählen, dann **Speichern**.
2. **Verbinden** wählen und bei Etsy freigeben.

Danach steht in der Karte „Verbunden mit“ und der Name des Shops. Gibt es noch kein Etsy-Konto, legt Haben eines mit dem Namen „Etsy“ an.

Zwischen zwei Abrufen meldet die Kachel des Kontos [auf der Bankseite](bank.md#konten-und-verbindungen) kein „Veraltet“: Der Stand ist der letzte Abruf ohne Fehler, und die Frist ist der gewählte Rhythmus plus sieben Tage (stündlich und täglich 8, wöchentlich 14, monatlich 38 Tage). Schlägt der Abruf fehl, steht dort „Fehlgeschlagen“, und **Zur Verbindung** führt zur Karte **Etsy Payments** unter **Einstellungen › Bank**.

**Trennen** hebt die Verbindung auf und behält den Schlüssel, **Zugang entfernen** löscht beides.

**Was im Konto ankommt:**

- Jeder Verkauf und jede Erstattung einzeln, mit der Bestellnummer im Zweck. Die Steuer, die Etsy für den Käufer abführt (etwa US Sales Tax), verrechnet Haben wie bei der Monatsabrechnung mit dem Verkauf derselben Bestellung am selben Tag; sein Zweck nennt sie („Sales Tax 2,21 € von Etsy abgeführt“). Kommt die Steuer mit einem späteren Abruf, bleibt sie als eigener Umsatz stehen, und der Verkauf passt nicht auf den Cent zur Rechnung.
- Mit **Gebühren bündeln** je Monat und Art eine Zeile am Monatsletzten, mit denselben Arten wie die Positionen der Gebührenrechnung von Etsy („USt.-Abrechnung“). Zusammen ergeben sie die Summe der Rechnung und lassen sich ihr mit einem Klick zuordnen. Hast du bei Etsy keine USt-IdNr. hinterlegt, berechnet Etsy [Umsatzsteuer auf die Gebühren](https://help.etsy.com/hc/en-us/articles/360040584433-How-VAT-Is-Collected-on-Seller-Fees); Haben bündelt sie als eigene Zeile „Umsatzsteuer auf Gebühren (VAT)“.
- Auszahlungen als Geldtransit, Karteneinzug (Etsy zieht Geld von deiner Karte ein) und Ausgleich (Etsy gleicht ein Minus im Guthaben nach einer Erstattung aus) einzeln.
- Damit der Bankabgleich einen Verkauf seiner Rechnung vorschlägt, muss die Etsy-Bestellnummer an der Rechnung stehen, als [Bestellnummer oder eigene Auftragsnummer](rechnungen.md#bestellnummer-auftrag-und-lieferschein) oder über die REST-API als [externe Referenz](api.md#externe-referenz-eine-rechnung-je-bestellung) (`externalSource` `etsy`, `externalId` die Bestellnummer). Der Betrag muss genau stimmen; bei Käufern in den USA ist das der Betrag ohne die Sales Tax, die Etsy abführt.

**Der 5. des Folgemonats:** Etsy korrigiert Gebühren in den ersten Tagen des Folgemonats noch. Haben bündelt einen Monat deshalb erst ab dem 5.; lade auch die Gebührenrechnung erst dann herunter, dann passt sie zu den Sammelzeilen. Eine Gebühr, die später noch mit dem Datum eines gebündelten Monats kommt, übernimmt Haben nicht und weist darauf hin.

**Grenzen:**

- Eine unbekannte Art kommt einzeln mit Hinweis.
- Die Umsatzsteuer auf Gebühren ist noch nicht an einem echten Verlauf geprüft.
- Rechnungen an Kunden legt der Abruf nicht an.
- Ob Etsy die Rechte für deine App freigibt, entscheidet Etsy.

## Stripe-Umsätze über die API

Statt des CSV-Exports „Balance history“ kann Haben die Umsätze von Stripe selbst abrufen: nach Zeitplan und mit **Jetzt abrufen**. Der Export bleibt der Weg für Zeiträume vor dem ersten Abruf. Stelle **Abruf ab** auf den Tag nach dem letzten Tag des Exports: Nur mit dem aktuellen Export (Spalten `reporting_category` und `description`) erkennt Haben Zahlungen aus Abruf und Export als dieselben, beim älteren entstünden sie doppelt.

**Bei Stripe (einmalig):** Im [Dashboard](https://dashboard.stripe.com/apikeys) unter **Entwickler › API-Schlüssel** einen **eingeschränkten Schlüssel** anlegen, nur mit Lesezugriff auf **Guthaben** und **Konto**, alles andere auf „Keiner“.

- Ein geheimer Schlüssel (`sk_…`) geht auch, gibt Haben aber mehr Rechte, als es braucht.
- Mit zusätzlichem Lesezugriff auf Zahlungen und Erstattungen kommen Name des Kunden, Bezug von Erstattungen und Streitfällen und Metadaten dazu, aber nur bei neuen Umsätzen.

**In Haben:** Eine [Verbindung](#verbindungen-über-die-api) mit Anbieter **Stripe** anlegen: den Schlüssel eintragen und prüfen, später **Abruf ab** wählen. Haben nimmt nur Schlüssel des Livemodus an, damit Testdaten nicht in den Bankabgleich kommen.

**Was im Konto ankommt:** Dieselben Umsätze wie beim Export: Zahlungen brutto und ihre Gebühr als eigene Zeile, Erstattungen, Streitfälle mit Streitgebühr, Stripe-Rechnungen und Auszahlungen als Geldtransit, auch noch nicht verfügbares Guthaben. Der Name des Kunden steht bei Zahlungen, Erstattungen und Streitfällen, soweit Stripe ihn kennt, sonst seine E-Mail-Adresse.

**Metadaten im Verwendungszweck:** Legt dein Shop eigene Angaben (Metadaten) an der Zahlung ab, kannst du ihre Schlüssel im Feld **Metadaten im Verwendungszweck** eintragen, durch Komma getrennt, etwa `invoice_number` (beim Schritt **Zugang** oder später unter **⋯ › Bearbeiten …**).

- Ihre Werte ersetzen bei Zahlungen, Erstattungen und Streitfällen den Verwendungszweck neuer Umsätze, zum Beispiel „RE-2026-0117“. Ist darunter die Rechnungs- oder Bestellnummer, zählt sie bei den [Vorschlägen](bank.md#vorschläge).
- Haben liest die Metadaten der Zahlung (Charge). Was dein Shop nur an der Checkout-Sitzung setzt, muss er zusätzlich als `payment_intent_data.metadata` mitgeben ([Stripe: Metadaten](https://docs.stripe.com/metadata)).
- Ohne Eintrag oder ohne Wert gilt der Zweck des Exports, ebenso bei Auszahlungen, Gebühren und Transfers.
- Wähle nur, was dort dauerhaft stehen darf, denn Bankumsätze lassen sich nicht ändern.
- Darf der Schlüssel Zahlungen nicht lesen, sagt das schon **Zugang prüfen**; ergänze das Recht vor dem ersten Abruf.

**Grenzen:**

- Nur Euro; andere Währungen meldet Haben und übernimmt sie nicht.
- Einen Saldo liefert Stripe nicht, deshalb gibt es keine Saldenprüfung.
- Der Abruf ist noch nicht an einem Konto im Livemodus geprüft.

## Amazon-Abrechnungen über die SP-API

Statt jeden Settlement Report in Seller Central herunterzuladen, kann Haben die Abrechnungen über die Selling Partner API von Amazon holen: **Amazon Datenabruf** lädt alle neuen Reports und legt jeden im Amazon-Konto seines Marktplatzes ab. Der Knopf steht im Abschnitt **Amazon-Abrechnungen**, im Seitenkopf der Bankseite, wenn das Amazon-Konto gewählt ist, und an den Amazon-Zeilen unter **Einstellungen › Bank**.

**Bei Amazon (einmalig):**

1. Im [Solution Provider Portal](https://solutionproviderportal.amazon.com) als privater Entwickler registrieren.
2. Eine private App mit der Rolle **Finance and Accounting** anlegen.
3. Sie mit **Authorize** für dein Verkäuferkonto selbst autorisieren ([Self Authorization](https://developer-docs.amazon.com/sp-api/docs/self-authorization)). Dabei zeigt Amazon das Refresh-Token; Client-ID und Client-Secret stehen bei der App.

Amazon schaltet eine Autorisierung ab, wenn sie länger als 365 Tage weder genutzt noch erneuert wurde ([Authorizations FAQ](https://developer-docs.amazon.com/sp-api/docs/selling-partner-authorizations-faq)); dann autorisierst du die App neu und trägst das neue Refresh-Token ein.

**In Haben:** Im Weg **Über die SP-API** legt **Verbindungen › Konten hinzufügen › Zahlungsdienstleister hinzufügen › Amazon** das Konto mit Marktplatz an und führt in den Abschnitt **Amazon-Abrechnungen** unter **Einstellungen › Bank**; dort trägst du Client-ID, Client-Secret und Refresh-Token ein und wählst **Speichern**.

Haben prüft den Zugang beim Speichern und nennt, wenn Amazon ihn ablehnt oder die Rolle fehlt. Leer gelassene Felder behalten den gespeicherten Wert. Übernommen werden Abrechnungen in Euro, GBP, PLN und SEK (Amazon.co.uk, .pl, .se, umgerechnet wie oben); andere Währungen meldet Haben als Fremdwährung.

**Automatischer Abruf:** Im Abschnitt **Amazon-Abrechnungen** stellst du ein, ob Haben **täglich** (Vorgabe), **wöchentlich** oder **alle 14 Tage** nachsieht, und ab welcher Stunde. Der Zeitplan ist nach dem Einrichten **aus**; erst **Zeitplan aktiv** schaltet ihn ein. Amazon erzeugt die Reports selbst; anfordern lässt sich keiner. Der Abschnitt zeigt letzten und nächsten Abruf sowie den letzten Fehler.

Bei eingeschaltetem Zeitplan meldet die Kachel des Kontos [auf der Bankseite](bank.md#konten-und-verbindungen) kein „Veraltet“, bis das Intervall plus sieben Tage ohne gelungene Prüfung vergangen sind (täglich 8, wöchentlich 14, alle 14 Tage 21 Tage); eine Prüfung ohne neue Abrechnung zählt mit, ein Fehler nicht. Bei ausgeschaltetem Zeitplan gilt die Frist von sieben Tagen, und **Zur Verbindung** führt hierher.

**Was ein Abruf tut:**

- Haben lädt jeden neuen Report, liest Marktplatz und Währung daraus und übernimmt ihn wie beim Dateiimport.
- **Kein Konto für den Marktplatz:** Eine Hinweiszeile nennt die Marktplätze; nach dem Anlegen holt der nächste Abruf die Abrechnung.
- **Zwei Konten für denselben Marktplatz:** Haben übernimmt nichts und meldet es; importiere die Abrechnung als Datei in das richtige Konto.
- **Externe Quelle am Amazon-Konto:** Haben übernimmt dort keine Abrechnung, denn ein Konto bekommt Umsätze nur aus einer Quelle.

> [!WARNING]
> Amazon hält Reports nur 90 Tage ab ihrer Erzeugung bereit ([Settlement Reports](https://developer-docs.amazon.com/sp-api/docs/report-type-values-settlement)). Ältere Abrechnungen kommen über den Dateiimport.

**Ablauf:** **Amazon Datenabruf** läuft im Hintergrund; eine Statuszeile zeigt die Phase und, wenn Amazon drosselt, die ungefähre Restzeit.

- Die Seite darf zu, die Meldungen stehen beim nächsten Öffnen von Bank oder Verbindungen oben.
- **Abbrechen** beendet den Abruf sofort; Übernommenes bleibt.
- Endet ein Abruf vorzeitig, etwa durch einen Neustart des Servers, macht der nächste weiter. Doppelt übernommen wird nichts.

**Datei und Abruf zusammen:** Über **⋯ › Datei importieren** (ohne eingerichteten Datenabruf der Knopf **Datei importieren**) beim Amazon-Konto unter **Bank** importierst du eine Abrechnung in das gewählte Amazon-Konto. Abruf und Dateiimport lesen denselben Report gleich und erkennen schon vorhandene Umsätze; mit einer Datei lässt sich so auch ein Abruf korrigieren.

**Grenzen:** Die Originaldatei legt Haben nicht im Archiv ab; sie bleibt in Seller Central abrufbar. Ob Amazon die Rolle für eine private App freigibt, entscheidet Amazon.
