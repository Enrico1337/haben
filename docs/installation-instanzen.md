---
title: "Mehrere Instanzen von Haben auf einem Server"
description: >-
  Je Firma eine eigene Instanz: mit dem Werkzeug haben-instanzen oder von Hand anlegen, aktualisieren, löschen,
  Firma wechseln, Firmenportal mit SSO und Pflichten, wenn du Haben für andere betreibst.
---

# Mehrere Instanzen

Haben führt genau eine Buchhaltung: ein Unternehmen, im Standardmodus ein Inhaber (im [SSO-Modus](installation-sso.md) auch mehrere), auf Wunsch mit einem [Zugang für die Steuerberatung](steuerberatung.md). Für ein zweites Gewerbe, für Partner oder Familie betreibst du je eine eigene Instanz mit eigener Datenbank, eigenen Belegen, eigenen Schlüsseln und eigenem ELSTER-Zertifikat; sichern, umziehen und löschen lässt sich jede für sich. Eine Instanz mit mehreren Mandanten gibt es bewusst nicht: Ein Fehler in der Mandantentrennung legte fremde Buchhaltungsdaten offen.

Am einfachsten geht das mit [Docker Compose](installation.md#docker-compose), je Instanz ein Verzeichnis, alle hinter einem gemeinsamen Reverse Proxy. Quadlets sind auf eine Instanz ausgelegt (feste Namen wie `haben-app`). Gib jeder Instanz ein eigenes [Zeichen in der Navigation](einrichtung.md#zeichen-in-der-navigation), etwa eine eigene Farbe, damit du sie auseinanderhältst.

## Mit dem Werkzeug

`deploy/instanzen/haben-instanzen.ts` legt Instanzen an, aktualisiert alle nacheinander und zeigt ihren Stand. Es läuft mit [Bun](https://bun.com) direkt aus einem Checkout des Repositorys, ohne `bun install`, und braucht Docker mit Compose 2.23 oder neuer:

```sh
RELEASE=$(curl -fsSL -o /dev/null -w '%{url_effective}' https://github.com/Speicherstadt/haben/releases/latest)
TAG=${RELEASE##*/}
git clone --depth 1 --branch "$TAG" https://github.com/Speicherstadt/haben.git ~/haben-werkzeug
cd ~/haben-werkzeug
bun deploy/instanzen/haben-instanzen.ts neu firma1 firma1.example.de
bun deploy/instanzen/haben-instanzen.ts neu firma2 firma2.example.de
```

Jede Instanz bekommt eine feste Version: das neueste Release laut GitHub, bei einem Checkout auf einem Release-Tag diesen Tag, mit `--version x.y.z` eine bestimmte. Sie steht als `image:` je Dienst in `compose.override.yml`. Ein `docker compose up -d` startet so immer diese Version, auch wenn auf dem Server schon ein neueres Image liegt; eine neue Version mit ihren Migrationen kommt nur mit `update`, nach dem Backup.

Danach liegt unter `~/haben` (anders mit `--basis` oder `HABEN_INSTANZEN`):

```
~/haben/
  proxy/                   # gemeinsamer Caddy für alle Instanzen, eine Datei je Domain in sites/
  firma1/
    compose.yml            # unverändert aus deploy/
    compose.override.yml   # feste Version, eigener Caddy aus, eigenes Netz zum Proxy, ohne FinTS
    .env                   # eigene Schlüssel, Rechte 600
  firma2/
    …
  firmenportal/            # nur nach portal
```

| Befehl | Was es tut |
| --- | --- |
| `neu <name> <domain>` | Legt Verzeichnis, `.env` mit eigenen Zufallswerten und den Eintrag im gemeinsamen Caddy an, startet Datenbank und App mit [getrennten Datenbankrollen](installation-konfiguration.md#getrennte-datenbankrollen) und nennt den Einrichtungscode. Die Images der Version lädt es vorher. Der Name besteht aus a–z, 0–9 und `-` |
| `update [--neueste \| --version x.y.z]` | Je Instanz der Reihe nach: Backup, Version in `compose.override.yml` eintragen, Images laden, `up -d`, warten, bis die App gesund ist. Ohne Schalter das neueste Release wie bei `neu`. Lässt sich die Version nicht laden, steht wieder die alte in der Datei. Eine Version älter als die einer laufenden Instanz lehnt es ab, ohne etwas zu ändern, ebenso jede Version, wenn sich die laufende nicht feststellen lässt (die App nennt keine und eingetragen ist keine feste); nur bei `latest` nimmt es dann ohne Schalter das neueste Release. Beim ersten Fehler hält es an; die Instanz holst du mit dem Backup davor zurück ([Update zurücknehmen](installation-backup.md#update-zurücknehmen)) |
| `update --caddy` | Hebt den gemeinsamen Caddy auf die feste Version dieses Checkouts an; alle Instanzen sind dabei einige Sekunden nicht erreichbar |
| `status` | Je Instanz laufende und eingetragene Version, Erreichbarkeit, ERiC, Speicher und letzte erfolgreiche Sicherung. Nennt eine Instanz oder der gemeinsame Caddy ein Image von Haben oder Caddy ohne feste Version, etwa `latest`, warnt es; `update` bzw. `update --caddy` trägt eine ein |
| `liste` | Name, Domain und Verzeichnis |
| `entfernen <name>` | Räumt nach dem Löschen einer Instanz den gemeinsamen Caddy auf, siehe [Instanz löschen](#instanz-löschen) |
| `firmen [<name> …]` | Schreibt die Liste für [Firma wechseln](#firma-wechseln) in die `.env` der Instanzen und startet laufende Apps neu |
| `backup-zeit <name> HH:MM` | Ändert die Uhrzeit des täglichen Backups einer Instanz (`BACKUP_TIME` in der `.env`) und startet nur den Dienst `backup` neu; App und Datenbank laufen weiter. Läuft die Instanz nicht, ändert er nur die `.env`. Warum man die Zeiten verteilt, steht unter [Uhrzeit des Backups ändern](installation-backup.md#uhrzeit-des-backups-ändern) |
| `portal [<domain> --oidc-…]` | Richtet beim ersten Aufruf das [Firmenportal](#firmenportal) ein und gleicht es danach mit den Instanzen mit SSO ab |

Alle Optionen nennt `bun deploy/instanzen/haben-instanzen.ts --help`. Die wichtigsten für `neu`:

| Option | Wirkung |
| --- | --- |
| `--version x.y.z`, `--neueste` | trägt diese Version bzw. das neueste Release fest ein, siehe oben; ohne beide gilt `--neueste` |
| `--hersteller-id ID` | setzt `ELSTER_HERSTELLER_ID`; ohne bleibt sie leer |
| `--fints-produkt-id NR` | setzt eine [eigene Registrierungsnummer für FinTS](installation-anbindungen.md#eigene-nummer). Ohne die Option bleibt FinTS aus, weil der Abruf für andere eine [Registrierung bei der BaFin](installation-anbindungen.md#kontoabruf-über-fints) braucht |
| `--firmenname NAME` | Name dieser Instanz in der Liste von `firmen` (Vorgabe: der Name der Instanz) |
| `--betreiber-name NAME`, `--betreiber-support-url URL`, `--betreiber-impressum-url URL`, `--betreiber-datenschutz-url URL` | „Betrieben von NAME“ mit Links in Navigation und Anmeldeseite, siehe [Für andere betreiben](#für-andere-betreiben) |
| `--backup-zeit HH:MM` | setzt `BACKUP_TIME`, die Uhrzeit des täglichen Backups (Vorgabe 03:15), siehe [Uhrzeit des Backups ändern](installation-backup.md#uhrzeit-des-backups-ändern) |
| `--eric-home PFAD` | bindet ein von Hand entpacktes ERiC ein, siehe [Weitere Punkte](#weitere-punkte) |
| `--eigener-proxy` | kein gemeinsamer Caddy: legt nur das Netz `haben-proxy-<name>` an und gibt den Block für deinen Proxy aus. Trag das Netz in die Compose-Datei deines Proxys ein wie unter [Von Hand](#von-hand) und leite an `haben-<name>:3000` weiter |
| `--sso --oidc-issuer URL --oidc-client-id ID` | nur [Single Sign-on](installation-sso.md), siehe [Mit SSO](#mit-sso). Das Clientsecret kommt mit `--oidc-client-secret-file PFAD` oder `--oidc-client-secret-stdin`, nie als Argument |
| `--nicht-starten` | legt nur die Dateien an, etwa um `.env` vor dem Start zu ergänzen; das Werkzeug nennt die Befehle für den ersten Start |

`AUTH_SECRET`, `ENCRYPTION_KEY` und `RESTIC_PASSWORD` jeder Instanz sicherst du zusätzlich an einem zweiten Ort, siehe [Backup und Wiederherstellen](installation-backup.md#backup-und-wiederherstellen). Weitere Einstellungen trägst du in die `.env` der Instanz ein und startest sie mit `docker compose up -d` in ihrem Verzeichnis neu; das Werkzeug liest die Werte nur aus dieser Datei, nicht aus der Shell.

Jede Instanz hat ein eigenes Netz zum Proxy, damit keine App eine andere am Proxy vorbei erreicht. `neu` und `entfernen` lassen die übrigen Instanzen dabei erreichbar. Entsteht der Caddy-Container neu, etwa nach einem neuen Image oder einem Neustart von Docker, sind alle Instanzen einige Sekunden nicht erreichbar.

`update`, `status` und `liste` erfassen auch Instanzen, die du [von Hand](#von-hand) angelegt hast. `update` trägt auch bei ihnen die Version in `compose.override.yml` ein und legt die Datei an, wenn sie fehlt.

### Werkzeug aktualisieren

Wechsle im Checkout zum letzten Release-Tag, danach bringt `update` die Instanzen auf diesen Tag. Ihre `compose.yml` bleibt dabei, bis du sie aus `deploy/` neu kopierst.

```sh
cd ~/haben-werkzeug
RELEASE=$(curl -fsSL -o /dev/null -w '%{url_effective}' https://github.com/Speicherstadt/haben/releases/latest)
TAG=${RELEASE##*/}
git fetch --depth 1 origin "refs/tags/$TAG" && git switch --detach FETCH_HEAD
```

Auch der gemeinsame Caddy behält seine `proxy/compose.yml` und sein `proxy/Caddyfile`. Fehlt in `compose.yml` unter `ports` die Zeile `- "443:443/udp"`, bleibt der Browser bei HTTP/2. Für HTTP/3 trägst du sie ein, setzt in `Caddyfile` vor `import sites/*.caddy` die globalen Optionen vom Anfang von `deploy/Caddyfile` (`servers { 0rtt off }`, braucht Caddy 2.11) und hebst den Caddy auf die Version des Checkouts an; alle Instanzen sind dabei einige Sekunden nicht erreichbar:

```sh
bun deploy/instanzen/haben-instanzen.ts update --caddy
```

### Mit SSO

Jede Instanz ist ein eigener Client beim Anmeldedienst und bekommt eigene Gruppen, `haben-<name>-inhaber` und `haben-<name>-steuerberatung`. Teilten sich Instanzen dieselben Gruppennamen, wäre jedes Mitglied der Inhaber-Gruppe Inhaber in allen Firmen. Das Werkzeug nennt nach `neu` die Gruppen und die Redirect-URI `https://<domain>/api/auth/callback/oidc`; den Client legst du wie unter [Authelia konfigurieren](installation-sso.md#authelia-konfigurieren) an, je Instanz mit eigener `client_id` und eigenem Secret. Das Secret gibst du etwa aus dem Passwortmanager weiter: `pass show haben/firma1 | bun … --oidc-client-secret-stdin`.

### Instanz löschen

> [!WARNING]
> `docker compose down -v` entfernt alle Volumes der Instanz: Datenbank, Belege und, solange `RESTIC_REPOSITORY` nicht auf ein zweites System zeigt, auch das Backup. Sichere vorher den [Jahresexport](exporte.md#jahresexport) jedes Jahres und ein Backup an einem zweiten Ort ([Repository auf einem zweiten System](installation-backup.md#repository-auf-einem-zweiten-system)). Bücher und Aufzeichnungen bewahrst du 10 Jahre auf, Buchungsbelege 8 Jahre (§ 147 Abs. 3 AO, siehe [Aufbewahrung](exporte.md#aufbewahrung)).

1. Im Verzeichnis der Instanz `docker compose down -v`, dann das Verzeichnis löschen.
2. `bun deploy/instanzen/haben-instanzen.ts entfernen <name>`: entfernt ihren Eintrag und ihr Netz aus dem gemeinsamen Caddy, ohne ihn neu aufzubauen. Mit `--eigener-proxy` nimmst du stattdessen Block und Netz aus deinem Proxy, baust ihn neu auf und löschst das Netz mit `docker network rm haben-proxy-<name>`.

### Firmenportal regelmäßig abgleichen

Damit eine neue Farbe oder ein neues Logo ohne Zutun im [Firmenportal](#firmenportal) erscheint, lässt du `portal` etwa stündlich laufen, mit cron (`crontab -e` als der Nutzer, der Docker bedienen darf):

```sh
0 * * * * cd ~/haben-werkzeug && ~/.bun/bin/bun deploy/instanzen/haben-instanzen.ts portal > /dev/null
```

Oder mit einem systemd-Timer, `~/.config/systemd/user/haben-portal.service` und `haben-portal.timer`, danach `systemctl --user enable --now haben-portal.timer` (und `loginctl enable-linger`):

```ini
# haben-portal.service
[Service]
Type=oneshot
WorkingDirectory=%h/haben-werkzeug
ExecStart=%h/.bun/bin/bun deploy/instanzen/haben-instanzen.ts portal

# haben-portal.timer
[Timer]
OnCalendar=hourly
Persistent=true

[Install]
WantedBy=timers.target
```

cron und systemd kennen den `PATH` deiner Shell nicht, deshalb der volle Pfad zu `bun`, und `HABEN_INSTANZEN` kommt dort nicht an: Liegen die Instanzen nicht unter `~/haben`, hängst du `--basis <pfad>` an. Fehler schreibt `portal` auf die Fehlerausgabe; sie stehen in der Mail von cron bzw. in `journalctl --user -u haben-portal`.

## Von Hand

Ohne Werkzeug legst du dieselben Dateien selbst an:

```
haben-firma1/
  compose.yml              # unverändert aus deploy/
  compose.override.yml     # aus deploy/compose.override.example.yml
  .env
haben-firma2/
  …
```

Je Instanz unterscheiden sich drei Dinge:

| Wo | Was | Beispiel |
| --- | --- | --- |
| `.env` | `COMPOSE_PROJECT_NAME`: trennt Container, Netz und Volumes der Instanzen | `COMPOSE_PROJECT_NAME=haben-firma1` |
| `.env` | eigene `DOMAIN`, eigenes `DB_PASSWORD`, eigenes Passwort der App-Rolle in `DATABASE_URL`, eigene Schlüssel (`AUTH_SECRET`, `ENCRYPTION_KEY`, `RESTIC_PASSWORD`) | `DOMAIN=firma1.example.de` |
| `compose.override.yml` | eigenes Netz zum Proxy und eigener Name darin: `DEIN_PROXY_NETZ` und den Alias `haben-app` ersetzen | `name: haben-proxy-firma1`, `aliases: [haben-firma1]` |

Der mitgelieferte Caddy belegt Port 80 und 443 und kann nur einmal laufen. Jede Instanz nutzt deshalb die `compose.override.yml` aus [Eigener Reverse Proxy](installation.md#eigener-reverse-proxy), und ein gemeinsamer Proxy verteilt die Subdomains, etwa mit Caddy (Header wie in den [Beispielen](installation.md#beispiele)):

```
firma1.example.de {
	request_body {
		max_size 50MB
	}
	reverse_proxy haben-firma1:3000
}
firma2.example.de {
	request_body {
		max_size 50MB
	}
	reverse_proxy haben-firma2:3000
}
```

Leg je Instanz ein Netz an (`docker network create haben-proxy-firma1`) und trag alle in der Compose-Datei des Proxys ein:

```yaml
services:
  caddy:
    networks: [haben-proxy-firma1, haben-proxy-firma2]
networks:
  haben-proxy-firma1:
    external: true
  haben-proxy-firma2:
    external: true
```

Starten, aktualisieren und sichern machst du im Verzeichnis der jeweiligen Instanz wie unter [Docker Compose](installation.md#docker-compose); die Volumes heißen dann `haben-firma1_belege` usw. Teilen sich mehrere Instanzen ein restic-Repository, braucht jede in `.env` ein eigenes `BACKUP_HOST` (z. B. `BACKUP_HOST=haben-firma1`), sonst räumt das Aufräumen der einen die Stände der anderen ab und `restore latest` nimmt den falschen Stand.

## Weitere Punkte

- **ERiC** lädt jede Instanz einzeln (entpackt rund 1,3 GB). Um Platz zu sparen, entpackst du es einmal nach `/opt/eric` und bindest es überall mit `ERIC_HOME` ein ([ERiC einbinden](installation-anbindungen.md#eric-einbinden)), mit dem Werkzeug über `--eric-home /opt/eric`. Ob ein gemeinsames ERiC als Weitergabe gilt, wenn du Instanzen [für andere betreibst](#für-andere-betreiben), ist nicht geklärt.
- **Einrichtungscode:** Haben erzeugt bei jedem Start einen neuen und schreibt ihn ins Log. Soll er einen Neustart überstehen, etwa weil ihn der Kunde schon kennt, trägst du `HABEN_SETUP_CODE=…` (mindestens 8 Zeichen) in die `.env` der Instanz ein und startest mit `docker compose up -d` neu. Er gilt, bis das erste Konto angelegt ist.
- **Hersteller-ID:** Für deine eigenen Instanzen nimmst du dieselbe ID. Für andere kommen Pflichten dazu, siehe [Für andere betreiben](#für-andere-betreiben).

## Firma wechseln

Mit `HABEN_FIRMEN` kennt jede Instanz die übrigen: In der Navigation steht unter der Marke die Zeile **Firma wechseln**. Ein Klick öffnet die andere Instanz unter ihrer eigenen Adresse; Daten wandern dabei nicht, jede Instanz hat ihre eigene Anmeldung (mit [SSO](installation-sso.md) meist ohne erneute Eingabe). Die Zeile sieht nur der Inhaber, die Steuerberatung erfährt nicht, welche anderen Firmen es gibt.

```dotenv
HABEN_FIRMEN='Studio Nord|https://nord.example.de;Werkstatt Süd|https://werkstatt.example.de'
```

- **Format:** je Firma `Name|Adresse`, getrennt durch `;`, in jeder Instanz dieselbe Liste samt ihr selbst.
- **Anführungszeichen** um die Liste nur in der `.env` von Compose. In `haben.env` der Quadlets und in den Feldern von Synology, TrueNAS, Unraid oder Coolify ohne, sonst lehnt die App die Liste ab.
- **Grenzen:** nur `https://` mit Domain ohne Pfad, Namen bis 60 Zeichen, jede Adresse und jeder Name einmal, höchstens 50 Firmen; sonst startet die App nicht und nennt den Fehler im Log.
- **Nach einer Änderung** startest du die App jeder Instanz neu (`docker compose up -d`). Mit dem Werkzeug erledigt `firmen` beides.

## Firmenportal

Mit [SSO](installation-sso.md) geht es auch ohne Liste in jeder Instanz: Das Firmenportal (Image `tristanteu/haben-firmenportal`) läuft unter einer eigenen Adresse. Wer sich dort anmeldet, sieht die Firmen, in deren Inhaber-Gruppe er beim Anmeldedienst ist, und wechselt mit einem Klick dorthin; die Instanz meldet beim selben Anmeldedienst meist ohne Rückfrage an. In Haben steht dann statt **Firma wechseln** die Zeile **Zum Firmenportal**. Ob jemand eine Firma sieht, entscheiden die Gruppen beim Anmeldedienst, ohne Neustart der Instanzen.

Das Firmenportal hat keine Datenbank und hält keine Buchhaltungsdaten. Es kennt nur Namen, Adressen, Gruppen, Farbe und Logo der Firmen und für 15 Minuten die Sitzung der angemeldeten Person; danach fragt es den Anmeldedienst erneut. **Abmelden** meldet auch beim Anmeldedienst ab, wenn er das anbietet (Keycloak ja, Authelia nicht). Die Grenze für Anmeldeversuche zählt wie in Haben je Client-Adresse aus `X-Forwarded-For` ([Eigener Reverse Proxy](installation.md#eigener-reverse-proxy)).

Einrichten:

1. **Client beim Anmeldedienst:** ein eigener vertraulicher Client wie für eine Instanz ([Authelia konfigurieren](installation-sso.md#authelia-konfigurieren)), mit `client_id: haben-firmenportal` und `redirect_uris: [https://firmenportal.example.de/callback]`. Bietet der Anmeldedienst eine Abmeldung an, trägst du zusätzlich `https://firmenportal.example.de/?abgemeldet=dienst` als Rückweg nach dem Abmelden ein (Keycloak: „Valid post logout redirect URIs“).
2. **Firmenportal starten:** Mit dem [Werkzeug](#mit-dem-werkzeug) übernimmt `portal firmenportal.example.de --oidc-issuer … --oidc-client-id haben-firmenportal --oidc-client-secret-stdin` diesen und den nächsten Schritt; danach genügt `portal` ohne Angaben. Von Hand kopierst du `deploy/firmenportal/compose.yml` und `deploy/firmenportal/firmenportal.env.example` (als `.env`) in ein eigenes Verzeichnis, legst daneben ein Verzeichnis `logos/` an (auch ohne Logos), trägst die Werte ein und startest mit `docker compose up -d`. Es lauscht auf `127.0.0.1:3010`; dein Reverse Proxy leitet die Adresse des Firmenportals dorthin.
3. **In jeder Instanz:** `HABEN_FIRMENPORTAL_URL=https://firmenportal.example.de` in die `.env` und die App neu starten. `HABEN_FIRMEN` bleibt dort leer; beides zusammen und `HABEN_FIRMENPORTAL_URL` ohne `OIDC_ONLY=true` lehnt Haben beim Start ab.

```dotenv
PORTAL_FIRMEN='Studio Nord|https://nord.example.de|haben-nord-inhaber|#1D4ED8|nord.png;Werkstatt Süd|https://werkstatt.example.de|haben-werkstatt-inhaber'
```

| Feld | Inhalt |
| --- | --- |
| Name, Adresse | wie bei [Firma wechseln](#firma-wechseln) |
| Gruppe | `OIDC_GROUP_INHABER` der Instanz, beim Werkzeug `haben-<name>-inhaber`. Jede Gruppe nur einmal, sonst startet das Firmenportal nicht |
| Farbe (optional) | `#RRGGBB`; ohne steht der Anfangsbuchstabe in der Farbe des Firmenportals |
| Logo (optional) | Dateiname wie `nord.png` (Kleinbuchstaben, Ziffern, `-`, `_`, Endung `.png` oder `.jpg`) in `logos/`, PNG oder JPEG bis 1 MB, am besten quadratisch. Fehlt die Datei, steht der Anfangsbuchstabe da |

Farbe und Logo sind das [Zeichen in der Navigation](einrichtung.md#zeichen-in-der-navigation) der Instanz; `portal` holt beide selbst. Ohne Werkzeug nennt `docker compose exec -T app haben status --json` unter `zeichen` die Farbe und das Format des Logos, und `haben kennzeichen` schreibt das Logo nach stdout, erst in eine Zwischendatei: `docker compose exec -T app haben kennzeichen > logo.neu && mv logo.neu ../firmenportal/logos/nord.png` (Endung wie das Format).

Nach einer Änderung an `PORTAL_FIRMEN` startest du das Firmenportal mit `docker compose up -d` neu (`restart` liest die `.env` nicht neu), nach neuen Logos genügt `docker compose restart`.

## Eigene Marke

Für eine gehostete Instanz kannst du den Produktnamen in Tab, Navigation, Zugangsseiten und installierter App ersetzen. Das [Zeichen der Firma](einrichtung.md#zeichen-in-der-navigation), die Betreiberangaben, die Version und „Quellcode (AGPL)“ bleiben erhalten.

Lege neben `compose.yml` das Verzeichnis `betreiber` an. Trage `HABEN_BETREIBER_DIR=/etc/haben/betreiber` in die `.env` ein und ergänze in `compose.override.yml` den Lesezugriff für die App.

```yaml
services:
  app:
    volumes:
      - ./betreiber:/etc/haben/betreiber:ro
```

Beispiel für `betreiber/betreiber.toml` mit bis zu 80 Zeichen im Feld `name` und einer festen Basisfarbe.

```toml
[brand]
name = "Studio Nord"

[appearance]
theme = "graphit"  # wald, ozean, pflaume oder graphit
mode = "system"    # light, dark oder system
theme_color = "#0a0a0c"       # Browserleiste der installierten App, nur mit betreiber.css
background_color = "#f4f5f2"  # Startfläche der installierten App, nur mit betreiber.css
```

| Datei | Verwendung |
| --- | --- |
| `betreiber.css` | [Farben und Rundungen](#farben-und-rundungen) für die ganze Instanz |
| `logo-on-dark.svg` | Schriftzug auf der dunklen Navigation, den dunklen Zugangsseiten und der Kopfzeile am Handy bis 860 px |
| `logo-on-light.svg` | Schriftzug auf hellen Zugangsseiten |
| `symbol.svg` | Quadratisches Symbol für Browser-Tab, installierte App, eingeklappte Navigation und Kopfzeile am Handy |
| `icon-512.png`, `icon-maskable-512.png` | Installierte App und Apple-Symbol, je 512 × 512 Pixel. Beim maskierbaren Symbol bleibt das Motiv in der Mitte. Ohne eigene PNG-Datei bleibt das Apple-Symbol von Haben |
| `font.woff2` | Schrift für Fließtext und Beträge. Wähle eine mit gleich breiten Tabellenziffern (`tnum`) |

Alle Felder und Dateien sind optional. Fehlt ein Schriftzug, erscheint der Produktname. Sobald du ein App-Symbol als SVG oder PNG hinterlegst, enthält das Manifest nur die eigenen Symbole. `theme_color` und `background_color` (Hex-Farbe `#RRGGBB`) setzen die Farben der installierten App im Manifest; sie brauchen `betreiber.css`, sonst startet die App nicht. Lege jede Datei direkt ins Verzeichnis, höchstens 1 MiB je Datei. Die Dateien für die Darstellung sind öffentlich, auch vor der Anmeldung. Trage keine Geheimnisse in die TOML-Datei ein.

Starte mit `docker compose up -d`. Bei Fehlern in der TOML-Datei und unbekannten Feldern startet die App nicht. Sie prüft bei SVG das XML und den Namensraum, bei PNG den Dateikopf, die Größe in Pixeln und die Endmarke, bei WOFF2 den Dateikopf. Nach Änderungen an den Dateien genügt `docker compose restart app`. Geänderte Dateien bekommen eine neue Adresse, unveränderte bleiben im Browser-Cache.

### Farben und Rundungen

Mit `theme` legst du die Basis für alle fest. Dann entfällt die Farbwahl unter „Darstellung“. Ohne diese Vorgabe können alle ihre Farbe wählen, anfangs ist es Wald. Mit `mode` unter `[appearance]` gibst du Hell (`light`), Dunkel (`dark`) oder System (`system`) bis zur ersten eigenen Wahl vor. „System“ folgt dem Gerät und ist der Standard. Eine gespeicherte Wahl hat Vorrang.

Lege `betreiber.css` neben `betreiber.toml` ab. Die Datei folgt im Seitenkopf auf die Stile von Haben. Eine Rundung unter `:root` gilt in beiden Modi. Setze Farben getrennt für helle und dunkle Flächen. Fehlende Werte kommen aus dem gewählten Theme. Die Navigation bleibt in beiden Modi dunkel. Die Browserleiste übernimmt ihre Farbe aus `--nav`.

```css
:root {
  --sheet-radius: 14px;
}
:root[data-mode="light"] {
  --accent: #0b6e99;
  --accent-fg: #ffffff;
}
:root[data-mode="dark"] {
  --accent: #5cc8f2;
  --accent-fg: #0c0d10;
}
```

Du verantwortest Inhalt und Lesbarkeit. Prüfe [Text nach WCAG 2.2](https://www.w3.org/TR/WCAG22/#contrast-minimum) mit mindestens 4,5 zu 1 gegen seinen Hintergrund, große Schrift mit 3 zu 1. Für [erkennbare Bedienelemente und Zustände](https://www.w3.org/TR/WCAG22/#non-text-contrast) sind mindestens 3 zu 1 zur Nachbarfarbe nötig. Prüfe auch die Schrift auf dem Akzent beim Überfahren und die Navigation in beiden Modi. Gruppennamen verwenden `--nav-ink` mit 70 % Deckkraft auf `--nav`.

Haben prüft nur Größe und Lesbarkeit der Datei. Andere CSS-Regeln können mit jedem Update brechen. Fremde Adressen blockiert der Browser erst mit `HABEN_CSP=enforce`. In der Voreinstellung meldet er Verstöße nur.

Für diese Variablen gibt es Unterstützung. Umbenennungen stehen in den Versionshinweisen.

| Einsatz | Zusammengehörige Variablen |
| --- | --- |
| Text auf Flächen | `--ink`, `--ink-2`, `--muted` auf `--ground` und `--surface` |
| Linien und Tönung | `--line`, `--line-soft`, `--line-strong`, `--hover` |
| Rahmen von Feldern | `--control-border`, `--control-border-flaeche`, `--nav-control-border` |
| Akzent | `--accent-fg` auf `--accent` und `--accent-hover`, `--accent-ink` auf `--accent-soft` und `--accent-tint` |
| Links | `--link`, `--link-hover`. Für Links im Inhalt und Knöpfe im Stil eines Links `--link-decoration` als `text-decoration-line` (ab Werk `underline`, mit `none` ohne Strich) und `--link-decoration-color` als Farbe des Strichs (ab Werk die Farbe der Schrift). Navigation, übrige Knöpfe, Zeilen und Kacheln bleiben ohne Strich, Links in Hinweis-Bannern bleiben in ihrer Textfarbe unterstrichen |
| Navigation | `--brand`, `--nav-ink` und `--nav-ink-strong` auf `--nav` und `--nav-active` |
| Warnung | `--warn-ink`, `--warn-dot`, `--warn-soft` |
| Hinweis | `--info-ink`, `--info-line`, `--info-soft` |
| Fehler | `--danger-ink`, `--danger-soft` |
| Ausgelesene Werte | `--extracted-line`, `--extracted-soft` |
| Fundstellen im Beleg | `--finding`, `--finding-ink`, `--finding-soft` auf weißem Papier in beiden Modi |
| Blatt am Handy | `--sheet-radius` |
| Weitere Rundungen ab [#3280](https://github.com/Speicherstadt/haben/issues/3280) | `--card-radius` für Karten und Dialoge, `--control-radius` für Felder und Knöpfe, `--item-radius` für Einträge, `--small-radius` für Kästchen und kleine Zeichen |
| Höhe von Feldern und Knöpfen | `--control-h`, ab Werk 40 px, mit Touch 44 px. Ein eigener Wert gilt auch mit Touch |
| Seite | `--ground-image` als Bild über der Farbe des Grunds, etwa ein Verlauf. Wie in `background` mit Lage, Größe und `fixed` je Ebene, ohne Farbe. Seitenkopf und Aktionsleiste zeigen es mit, nahtlos nur mit `fixed`. Safari auf iPhone und iPad behandelt `fixed` wie `scroll` |
| Karten | `--card-shadow` als Schatten, `--card-border` als Rand der Karten und Kontokacheln, ab Werk `1px solid var(--line)`. Alles andere behält seine Linie, auch Dialoge, Vorschauen und die Kacheln der Layouts. Mit `none` zeigt eine gewählte Kontokachel nur ihre Fläche, eine Kachel der Übersicht beim Überfahren keinen Rand, und im dunklen Modus trennt ohne eigenen Schatten nur noch die Fläche der Karte sie vom Grund |
| Schwebende Flächen | `--surface-blur` als `backdrop-filter` für Menüs, Auswahllisten, Blätter am Handy, Dialoge, Formatleiste, Hilfe-Blasen und den Tooltip der Diagramme, sichtbar nur mit durchscheinender Fläche. Das Blatt einer Position bleibt ohne Glas, sonst verrutschen seine Menüs |
| Fokus | `--focus` für Fokusring und aktiven Reiter (auch den aktuellen Schritt des Umzugs), ab Werk der Akzent. In der Navigation bleibt der Ring in der Markenfarbe |

Für die Textauswahl gibt es keine Variable. Eine eigene Farbe setzt du mit `::selection` direkt in `betreiber.css`, ohne sie zeichnet der Browser die Auswahl. Eine Variable bräuchte ab Werk eine Regel für `::selection`, und sobald eine solche Regel greift, zeichnet WebKit die Auswahl nicht mehr selbst, auch mit `revert`. In Safari wäre sie dann unsichtbar.

## Links des Betreibers

Im [Betreiber-Verzeichnis](#eigene-marke) kannst du in `betreiber.toml` für jede Instanz Links vorgeben. Dafür brauchst du keine eigene Marke. Ergänze für jeden Link einen Abschnitt und starte die Instanz neu.

```toml
[[links]]
name = "Zurück zur Anwendung"
url = "https://app.example.de"
position = "before"
open = "same-tab"
mode = true

[[links]]
name = "Hilfe"
url = "https://hilfe.example.de"
```

- `position` setzt den Link vor die Navigation (`before`) oder dahinter (`after`, Vorgabe).
- `open` öffnet ihn im selben Tab (`same-tab`), in einem neuen Tab (`new-tab`, Vorgabe) oder im Rahmen neben der Navigation (`frame`).
- `mode = true` hängt den Modus an die Adresse, als `?modus=hell`, `?modus=dunkel` oder `?modus=system`: die Wahl im Browser, ohne Wahl deine Vorgabe unter `[appearance]`. Das geht nur mit `same-tab` und `new-tab`; Vorgabe ist `false`. Liest deine Anwendung den Parameter, zeigt sie denselben Modus wie Haben. Ohne `mode` gibt Haben nichts an fremde Adressen weiter.
- Haben nimmt denselben Parameter beim Aufruf an, auch auf der Anmeldeseite: `https://haben.example.de/?modus=dunkel` speichert „Dunkel“ als Wahl im Browser und entfernt den Parameter aus der Adresse. Leitet Haben zuerst weiter, etwa ohne Anmeldung zur Anmeldeseite, geht der Modus mit. Andere Werte als `hell`, `dunkel` und `system` ignoriert Haben. Lass den Rücklink am besten auf die Startseite zeigen.
- Für Name, Adresse und Rahmen gelten die Regeln für [eigene Seiten](eigene-seiten.md). Bei einem ungültigen Link bricht der Start ab. Die Meldung nennt die Datei, den Eintrag und den Grund. `links[2].url` meint die Adresse im zweiten Abschnitt `[[links]]`.

Inhaber und Steuerberatung sehen diese Links nach der Anmeldung. Trage nur Adressen ein, die beide kennen dürfen. Die Links bleiben beim Instanzwechsel auf der jeweiligen Instanz.

## Für andere betreiben

Betreibst du Haben für andere, etwa als gehostete Instanz für Kunden, übernimmst du Pflichten, die bei einer eigenen Instanz nicht anfallen. Diese Liste ist keine Rechtsberatung: Lass Vertrag, AGB und Auftragsverarbeitung von einer Anwältin oder einem Anwalt für IT- und Steuerrecht prüfen, bevor du anbietest.

- **Softwarehersteller nach der ERiC-Lizenz.** Mit deiner Hersteller-ID bist du für deine Kunden Hersteller im Sinne des ERiC-Lizenzvertrags (`lizenz.pdf` im ERiC-Paket): Du leistest den Support (§ 7), hältst die Mindestversion von ERiC ein (§ 5), und jeder Nutzer bestätigt vor der ersten Nutzung die Datenschutzhinweise der Finanzverwaltung (§ 5). Bei Verstößen kann das Landesamt die ID sperren (§ 9), dann sendet keine Instanz mit dieser ID mehr, auch deine eigene nicht. Hast du Haben verändert, brauchst du eine eigene ID (§ 4). Trag dich als Betreiber ein ([`HABEN_BETREIBER_*`](installation-konfiguration.md#umgebungsvariablen)); Impressum und Datenschutzerklärung schreibst du selbst, Haben verlinkt sie nur.
- **ERiC von dir.** Bindest du ERiC über `ERIC_HOME` ein, verweist Einstellungen › ELSTER deine Kunden auf dich statt auf die Variable, sobald `HABEN_BETREIBER_NAME` gesetzt ist.
- **Auftragsverarbeiter nach DSGVO.** Wer Buchhaltungen für andere hostet, verarbeitet Namen, Anschriften, Bankverbindungen und Umsätze in deren Auftrag und braucht mit jedem Kunden einen Vertrag nach Art. 28 DSGVO mit den technischen und organisatorischen Maßnahmen (Art. 32 DSGVO). Dienste, die du dazuschaltest, etwa die [KI-Auslesung](installation-anbindungen.md#ki-auslesung-anthropic) bei einem Cloud-Anbieter, sind dann deine Unterauftragsverarbeiter.
- **Jeder sendet mit seinem eigenen Zertifikat.** Haben übermittelt mit dem ELSTER-Zertifikat der Instanz. Sendest du für Kunden mit deinem eigenen, ist das Datenübermittlung im Auftrag nach [§ 87d AO](https://www.gesetze-im-internet.de/ao_1977/__87d.html) mit Pflichten zu Identifizierung, Aufbewahrung und Zustimmung ([Warum Lexoffice ohne dein Zertifikat sendet](einrichtung-elster.md#warum-lexoffice-ohne-dein-zertifikat-sendet)). Dafür ist Haben nicht gebaut.
- **Aufbewahrung und Datenzugriff.** Für die Bücher bleibt der Kunde verantwortlich, auch für den Zugriff des Finanzamts bei einer Außenprüfung (§ 147 Abs. 3 und 6 AO, siehe [Aufbewahrung](exporte.md#aufbewahrung)). Regle im Vertrag, wie er an seine Daten kommt, wenn er kündigt oder du den Dienst einstellst: mindestens das [Jahresarchiv](exporte.md#jahresexport) und das Änderungsprotokoll, rechtzeitig vor dem Löschen.
- **Du hast vollen Zugriff.** Die GoBD-Sperren schützen vor Versehen, nicht vor Absicht: Wer Server und Datenbank betreibt, kann sie abschalten ([Architektur › Entwurfsentscheidungen](architektur.md#entwurfsentscheidungen)). Sag das deinen Kunden. Den Nachweis, dass nachträglich nichts verändert wurde, tragen der wöchentliche Prüfwert des Änderungsprotokolls an die Adresse des Kunden und seine eigenen Exporte.
- **Betrieb und Haftung.** Updates, Backups mit Test-Restore, Erneuerung von ERiC und Überwachung liegen bei dir. Fällt deine Instanz vor einer Frist aus, trifft der Verspätungszuschlag den Kunden. Leg im Vertrag fest, was du zusagst, und sag ihm, wie er im Notfall in Mein ELSTER abgibt ([Abgabe an ELSTER](elster-abgabe.md)).
- **Kein FinTS.** Mit PIN und TAN deiner Kunden ihre Konten abzurufen braucht eine Registrierung bei der BaFin. Schalte FinTS ab ([Kontoabruf über FinTS](installation-anbindungen.md#kontoabruf-über-fints)).
- **Nur Software, keine Steuerberatung.** Bucht der Kunde selbst, stellst du nur Software und Server bereit. Buchst du für ihn, erstellst seine Voranmeldung oder berätst ihn, ist das Hilfeleistung in Steuersachen, die das Steuerberatungsgesetz nur bestimmten Personen erlaubt (§§ 2 bis 6 StBerG).

Eine offizielle Aussage der Finanzverwaltung zum Betrieb freier Software für andere gibt es nicht; wer es genau wissen will, fragt beim Bayerischen Landesamt für Steuern nach.
