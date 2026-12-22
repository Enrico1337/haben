---
title: "Alle Funktionen der Open-Source-Buchhaltung im Überblick"
description: >-
  Einstieg in alle Bereiche der Doku von Haben: aufsetzen und umziehen, Verkauf, Ausgaben, Bank und
  Steuern, Abschluss, Schnittstellen und Entwicklung.
---

# Dokumentation

Den Rundgang in Bildern gibt die [Startseite](index.md). Hier der Einstieg je Bereich; alle Seiten stehen in der Navigation.

## Aufsetzen und betreiben

<div class="grid cards" markdown>

- :material-server-outline:{ .lg .middle } **[Installation](installation.md)**

    ---

    Ohne eigenen Server oder selbst gehostet mit Docker Compose, auf Synology, Unraid und anderen Plattformen.

    [Ohne eigenen Server](gehostet.md) · [Compose-Generator](compose-generator.md) · [Konfiguration](installation-konfiguration.md)

- :material-rocket-launch-outline:{ .lg .middle } **[Erste Schritte](einrichtung.md)**

    ---

    Konto und Passkey, Firmendaten, Ist oder Soll, Kontenrahmen und Nummernkreise; Bedienung mit Schnellsuche und Tastatur.

    [ELSTER einrichten](einrichtung-elster.md) · [E-Mail-Versand](einrichtung-email.md) · [Steuerberatung](steuerberatung.md) · [Suchen](suche.md)

- :material-truck-outline:{ .lg .middle } **[Umzug und Import](umzug.md)**

    ---

    Aus Lexoffice, sevDesk und anderen Programmen umziehen, mit Stichtag, offenen Posten und Archiv der alten Jahre.

    [Lexoffice](lexoffice.md) · [sevDesk](sevdesk.md) · [CSV-Import](csv-import.md)

- :material-shield-check-outline:{ .lg .middle } **[Betrieb](installation-backup.md)**

    ---

    Backup mit restic, Updates, Überwachung und was bei Problemen hilft.

    [Überwachung](installation-ueberwachung.md) · [Häufige Probleme](installation-probleme.md)

</div>

## Im Alltag

<div class="grid cards" markdown>

- :material-file-document-edit-outline:{ .lg .middle } **[Verkauf](rechnungen.md)**

    ---

    Rechnungen als ZUGFeRD oder XRechnung, Angebote, Kontakte und Zeiteinträge.

    [Angebote](angebote.md) · [Zahlung und Mahnung](rechnungen-zahlung.md) · [Kontakte](kontakte.md) · [Zeiteinträge](leistungen.md)

- :material-receipt-text-outline:{ .lg .middle } **[Ausgaben](belege.md)**

    ---

    Belege hochladen, E-Rechnungen direkt und PDFs per KI auslesen, prüfen und buchen; dazu Pauschalen, Kasse und Anlagen.

    [Belege bezahlen](belege-bezahlen.md) · [Pauschalen](pauschalen.md) · [Kassenbuch](kasse.md) · [Anlagen und AfA](anlagen.md)

- :material-bank-outline:{ .lg .middle } **[Bank](bank.md)**

    ---

    Umsätze abrufen oder importieren und mit Vorschlägen Rechnungen und Belegen zuordnen.

    [Zahlungsdienstleister](bank-zahlungsdienstleister.md) · [Andere Banken](bank-spaltenzuordnung.md) · [Umsätze von Hand](bank-von-hand.md)

- :material-file-certificate-outline:{ .lg .middle } **[Steuern](umsatzsteuer.md)**

    ---

    Voranmeldung und Jahreserklärungen aus den Buchungen, direkt an ELSTER oder über Mein ELSTER; Bescheide aus dem ELSTER-Postfach.

    [Jahreserklärungen](jahreserklaerung.md) · [Abgabe an ELSTER](elster-abgabe.md) · [Fristen](fristen.md) · [Finanzamt](finanzamt.md)

</div>

## Abschluss und Hintergrund

<div class="grid cards" markdown>

- :material-chart-box-outline:{ .lg .middle } **[Auswertungen](auswertungen.md)**

    ---

    EÜR, offene Posten, BWA und Liquidität; DATEV-Export für die Kanzlei und Jahresarchiv für die Aufbewahrung.

    [DATEV-Export und Jahresarchiv](exporte.md) · [BWA](bwa.md) · [Liquidität](liquiditaet.md)

- :material-account-cash-outline:{ .lg .middle } **[Lohn](lohn.md)**

    ---

    Mitarbeiter monatlich abrechnen, Lohnsteuer-Anmeldung per ELSTER, Buchungen im Journal.

    [Plan und offene Punkte](lohn-plan.md)

- :material-domain:{ .lg .middle } **[Rechtsformen](gmbh.md)**

    ---

    GmbH und UG mit Bilanz, E-Bilanz und Abschluss; GbR mit Feststellung, Kapitalkonten, Sonderbetrieb und Gewerbesteuer.

    [GbR](gbr-kapitalkonten.md) · [Sonderbetrieb der GbR](gbr-sonderbetrieb.md) · [Gewerbesteuer der GbR](gbr-gewerbesteuer.md) · [Abschluss für GmbH und UG](gmbh-abschluss.md)

- :material-book-open-variant:{ .lg .middle } **[Buchhaltung und GoBD](buchhaltung.md)**

    ---

    Wie Haben bucht: SKR03 und SKR04, Steuerschlüssel, Festschreibung und Hash-Kette.

    [Buchungssätze](buchhaltung-buchungssaetze.md) · [Verfahrensdokumentation](verfahrensdokumentation.md)

</div>

## Anbinden und mitmachen

<div class="grid cards" markdown>

- :material-api:{ .lg .middle } **[Schnittstellen](api.md)**

    ---

    REST-API, Webhooks, KI-Assistenten über MCP, Dokumentenarchiv und eigene Seiten im Menü.

    [KI-Assistenten](ki-assistenten.md) · [Dokumentenarchiv](dokumentenarchiv.md) · [Eigene Seiten](eigene-seiten.md)

- :material-map-outline:{ .lg .middle } **[Projekt](roadmap.md)**

    ---

    Roadmap, Releases und wie du mitwirkst, auch mit KI-Agenten.

    [Releases](releases.md) · [Mitwirken](mitwirken.md) · [Agentic Engineering](agentic-engineering.md)

- :material-code-tags:{ .lg .middle } **[Entwicklung](entwicklung.md)**

    ---

    Lokale Umgebung, Tests und Konventionen; Architektur und Datenmodell.

    [Architektur](architektur.md) · [Datenmodell](architektur-datenmodell.md)

</div>
