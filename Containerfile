# Haben – App-Container. ERiC wird nicht mitgeliefert (Lizenz); Haben lädt es auf Wunsch nach /var/lib/haben/eric
# (Volume) oder es wird nach /opt/eric gemountet.
FROM docker.io/oven/bun:1.5.0-slim AS build
WORKDIR /app
COPY bun.lock bunfig.toml package.json ./
COPY apps/web/package.json apps/web/
COPY apps/elster-helfer/package.json apps/elster-helfer/
COPY apps/firmenportal/package.json apps/firmenportal/
# Alle Workspace-Pakete, sonst fehlen deren Abhängigkeiten (z. B. pdf-lib in dokumente, zod in import)
COPY packages/core/package.json packages/core/
COPY packages/dokumente/package.json packages/dokumente/
COPY packages/elster/package.json packages/elster/
COPY packages/import/package.json packages/import/
RUN bun install --frozen-lockfile
COPY . .
# Ins Laufzeit-Image kommt nur, was zur Laufzeit läuft (scripts/container/laufzeit.ts): das Server-Bundle, die Skripte,
# die Bun im Image startet, gebündelt unter ihrem Pfad aus dem Repository, und ein node_modules nur mit den Paketen, die
# sich nicht bündeln lassen (Typst, koffi, mupdf). Keine Build-Werkzeuge und keine Pakete, die schon im Bundle stecken;
# der CI-Job container lädt die externen Module aller Bundles
RUN bun run build \
 && bun scripts/container/laufzeit.ts /laufzeit

# Laufzeit auf Wolfi statt Debian: glibc wie bisher (ERiC ist eine glibc-Bibliothek, Alpine mit musl ginge nicht),
# mit aktuellen Systempaketen. Der Digest hält den Build reproduzierbar, Renovate hebt ihn an.
FROM cgr.dev/chainguard/wolfi-base:latest@sha256:08fde33c72c0d405d41a7176291e445d12572ce9adc8fe494aa0be6e92f826a5
# Dasselbe Bun wie in der Build-Stufe (glibc-Build); Renovate verfolgt oven/bun weiter an beiden Stellen
COPY --from=docker.io/oven/bun:1.5.0-slim /usr/local/bin/bun /usr/local/bin/bun
# MuPDF bringt Ersatzschriften für die PDF-Standardschriften selbst mit.
# libstdc++: koffi lädt die C++-Laufzeit für den ERiC-Prozess.
# libgcc: libgcc_s braucht ERiC neben glibc (steckt schon in wolfi-base, hier ausdrücklich).
# Benutzer bun mit UID 1000 wie im Image von oven/bun, damit bestehende Volumes lesbar bleiben. Die Pakete kommen aus
# dem freien Wolfi-Repository; wolfi-base nennt in /etc/apk/repositories das von Chainguard, das eine Anmeldung verlangt.
RUN echo https://packages.wolfi.dev/os > /etc/apk/repositories \
 && apk add --no-cache tzdata libgcc libstdc++ \
 && addgroup -g 1000 bun \
 && adduser -D -u 1000 -G bun -h /home/bun -s /bin/sh bun
ENV NODE_ENV=production \
    PORT=3000 \
    ERIC_WORKER_PATH=/app/packages/elster/src/worker.ts \
    PDF_WORKER_PATH=/app/apps/web/src/server/modules/belege/pdf-worker.ts \
    BRIEFPAPIER_PDF_WORKER_PATH=/app/apps/web/src/server/modules/stammdaten/briefpapier-pdf-worker.ts \
    HABEN_EINVOICE_DIR=/app/packages/dokumente \
    DOCUMENTS_DIR=/var/lib/haben/belege \
    ERIC_LOG_DIR=/var/lib/haben/eric-log \
    ERIC_DIR=/var/lib/haben/eric \
    XDG_CACHE_HOME=/tmp/.cache \
    BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
# BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 schaltet Buns Zwischenspeicher für übersetzten Code ab (Bun-Doku, „Environment
# variables“), wie im Image von oven/bun; von dort kommt hier nur die Binärdatei, nicht die Umgebung. Sonst läge er
# unter XDG_CACHE_HOME (das zeigt laufzeit.test.ts), und Bun lüde ihn beim nächsten Start von dort; ins
# Temp-Verzeichnis schreibt jeder, der es einhängt
WORKDIR /app
COPY --from=build /laufzeit ./
COPY deploy/entrypoint.sh /usr/local/bin/haben-entrypoint
# haben status [--json]: Version, ERiC, letzte Sicherung und Speicher, etwa für deploy/instanzen
COPY deploy/haben.sh /usr/local/bin/haben
RUN mkdir -p /var/lib/haben/eric-log /var/lib/haben/eric /var/lib/haben/belege && chown -R bun:bun /var/lib/haben
# Commit des Builds (#887) für haben status und als OCI-Label, etwa --build-arg HABEN_COMMIT="$(git rev-parse HEAD)".
# Ohne Angabe leer. Erst hier, damit ein anderer Commit nur diese Schichten neu baut
ARG HABEN_COMMIT=""
LABEL org.opencontainers.image.revision="$HABEN_COMMIT"
ENV HABEN_COMMIT="$HABEN_COMMIT"
# Registrierungsnummer für FinTS im offiziellen Image (#2423): Die Deutsche Kreditwirtschaft will sie im registrierten
# Produkt, nicht im Quellcode. Als Build-Secret steht sie weder in docker history noch in docker inspect, anders als
# ARG oder ENV; lesbar ist nur die Datei (apps/web/src/server/modules/bank/fints-produkt.ts liest sie). Ohne das Secret,
# also in jedem eigenen Build, entsteht keine Datei, und ein Wert, der keine Nummer sein kann, bricht den Build ab.
# Eigener Build mit eigener Nummer: docker build --secret id=fints_produkt_id,env=FINTS_PRODUKT_ID …
# Nach HABEN_COMMIT, weil ein Secret nicht in den Schlüssel des Build-Caches eingeht: So schreibt jeder Commit die
# Datei neu, und eine getauschte Nummer kommt mit dem nächsten Release ins Image statt der alten aus dem Cache. Wer
# denselben Commit erst ohne und dann mit Secret baut, baut das zweite Mal mit --no-cache.
RUN --mount=type=secret,id=fints_produkt_id \
    if [ -s /run/secrets/fints_produkt_id ]; then \
      [ "$(grep -c '' /run/secrets/fints_produkt_id)" = 1 ] \
      && tr -d '\r\n' < /run/secrets/fints_produkt_id > /app/fints-produkt-id \
      && grep -Eqx '[0-9A-Za-z]{1,25}' /app/fints-produkt-id \
      && chmod 444 /app/fints-produkt-id; \
    fi
USER bun
EXPOSE 3000
# Ohne curl im Image: Bun hat fetch eingebaut. Die Startphase deckt die Migrationen ab.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["haben-entrypoint"]
