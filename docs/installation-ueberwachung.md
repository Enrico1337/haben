---
title: "Überwachung"
description: >-
  Metriken für Prometheus, VictoriaMetrics und andere Systeme: Health, Hintergrundjobs wie Kontoabruf und Belegpostfach,
  ELSTER, Scrape-Konfiguration, Alarmregeln, Grafana-Dashboard.
---

# Überwachung

## Health

Für Uptime-Monitore und Load-Balancer meldet `GET /api/health` ohne Anmeldung `200` mit `{"status":"pass"}`, sobald die Datenbank erreichbar und alle Migrationen angewendet sind, sonst `503` mit `{"status":"fail"}` und dem Grund in `reason` (`database` oder `migrations`). Beim Start antwortet er erst, wenn Haben die [Sperre der laufenden App](architektur-anmeldung.md#sperre-der-laufenden-app) hält, wie jede andere Anfrage auch. Denselben Endpunkt fragt der Healthcheck des Containers ab. Version, ERiC, letzte Sicherung und Speicher meldet `haben status`, siehe [Backup und Wiederherstellen](installation-backup.md#backup-und-wiederherstellen).

## Metriken

Ob der Kontoabruf oder der Abruf des Belegpostfachs seit Tagen scheitert, zeigen die Metriken.

Mit gesetztem `HABEN_METRICS_TOKEN` ([Konfiguration](installation-konfiguration.md)) liefert `GET /api/metrics` Metriken im Textformat von [Prometheus](https://prometheus.io/docs/instrumenting/exposition_formats/). Das Format liest nicht nur Prometheus, sondern auch VictoriaMetrics, Grafana Alloy, der OpenTelemetry Collector und andere Systeme; die Beispiele unten sind für Prometheus. Ohne die Variable antwortet der Endpunkt mit `404`, ohne oder mit falschem Token mit `401`. Sitzungen und API-Tokens aus der Oberfläche gelten hier nicht, der Scraper bekommt so keinen Zugriff auf die Buchhaltung. Die Metriken zeigen nur, ob Haben läuft: keine Beträge, Namen, IBANs oder IDs.

| Metrik | Inhalt |
| --- | --- |
| `haben_info{version,commit}` | immer `1`, Version und Commit des Images |
| `haben_up` | `1`, wenn `/api/health` `pass` meldet, sonst `0` |
| `haben_job_last_run_timestamp_seconds{task}` | letzter Lauf eines Hintergrundjobs |
| `haben_job_last_success_timestamp_seconds{task}` | letzter erfolgreicher Lauf eines Hintergrundjobs |
| `haben_job_failures_total{task}` | gescheiterte Läufe, auch solche, die nur Fehler gemeldet haben, etwa eine abgelaufene Bankverbindung |
| `haben_elster_submissions_total{kind,result}` | Antworten von ERiC auf `validate` (Prüfen), `test` und `send`, nach `ok` oder `error` |

`task` ist einer von:

```
recurring_invoices  archive_delivery  recurring_receipts  bank_duplicate_check  bank_sync  fints_sync  vivid_sync
bank_auto_allocation  store_reports  etsy_sync  psp_sync  amazon_reports  upload_cleanup  webhook_cleanup  elster_mailbox  exchange_rates  base_rate  receipt_inbox
tax_releases  vat_id_check  deadline_mails  document_texts  file_check  audit_checksum_mail
```

Die Zähler beginnen nach einem Neustart bei null, die Zeitpunkte fehlen bis zum ersten Lauf (30 Sekunden nach dem Start, danach stündlich), mit `HABEN_SCHEDULER=off` ganz. Ein Job ohne Arbeit gilt als erfolgreich, auch einer, der nach einem Fehler auf seinen nächsten Versuch wartet (Kontoabruf, ELSTER-Postfach und Amazon-Abrechnungen nach 20 Stunden). Solche Fehler zeigt nur `haben_job_failures_total`. Ebenso meldet `bank_auto_allocation` einen Zahlungseingang, den die [automatische Zuordnung](bank.md#eindeutige-zahlungseingänge-automatisch-zuordnen) nicht buchen kann, einmal und erst wieder, wenn sich die Meldung ändert, ein Lauf dazwischen ohne sie war oder Haben neu startet.

In Kubernetes legt das Helm-Chart dafür einen `ServiceMonitor` an, siehe [Kubernetes › Metriken](kubernetes.md#metriken). Ohne Operator:

```yaml
# prometheus.yml
scrape_configs:
  - job_name: haben
    scheme: https
    metrics_path: /api/metrics
    authorization:
      credentials_file: /etc/prometheus/haben-metrics-token
    static_configs:
      - targets: ["haben.example.de"]
```

Alarmregeln stehen in [`deploy/helm/files/prometheus-regeln.yml`](https://github.com/Speicherstadt/haben/blob/main/deploy/helm/files/prometheus-regeln.yml), zum Laden mit `rule_files` in `prometheus.yml`:

- `HabenNichtBereit`: `haben_up` seit 5 Minuten `0`.
- `HabenJobOhneErfolg`: ein Job seit über 24 Stunden ohne Erfolg, etwa weil er bei jedem Lauf wirft, auch wenn er seit einem Neustart nie gelang.
- `HabenJobGescheitert`: ein gescheiterter Lauf in den letzten 24 Stunden, auch von Jobs, die danach bis zu ihrem nächsten Termin als erfolgreich gelten. Eine abgelaufene Bankverbindung meldet nur diese Regel, und nur einen Tag lang.

Ob Prometheus Haben überhaupt erreicht, meldet sein eigenes `up` (in kube-prometheus-stack der Alarm `TargetDown`); dafür gibt es keine eigene Regel. Die Regeln brauchen einen Scrape-Abstand von höchstens 2 Minuten, weil Prometheus einen Wert nur 5 Minuten lang sieht.

In Kubernetes legt das Helm-Chart daraus eine `PrometheusRule` an, siehe [Kubernetes › Metriken](kubernetes.md#metriken).

Ein Grafana-Dashboard liegt in [`deploy/grafana/haben.json`](https://github.com/Speicherstadt/haben/blob/main/deploy/grafana/haben.json): unter **Dashboards › New › Import** hochladen, Datenquelle und Instanz wählt man oben im Dashboard. Es zeigt, ob Haben bereit ist, die Version, je Job die Zeit seit dem letzten Erfolg und die Fehler der letzten 24 Stunden sowie die Antworten von ERiC.
