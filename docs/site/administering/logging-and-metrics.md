---
title: Logging and metrics
summary: Send logs to syslog or a webhook and expose Prometheus metrics, from Admin > Settings.
order: 141
---

# Logging and metrics

## Local logs

Balanced always writes to the container's console (`docker compose logs app`) and to `logs/combined.log` and `logs/error.log` inside `/app/logs`. Web requests are logged in Apache "combined" format.

## Log export

In **Admin > Settings > Log export** you can also ship every log line to an external destination. The local logs are never affected. Choose **Destination**:

- **None**
- **Syslog**: set **Host**, **Port** (default 514) and **Protocol** (**UDP**, **TCP** or **TCP + TLS**). Lines are sent with the app name `balanced-waypoints`.
- **HTTP / webhook**: set the **URL** and an optional **Authorization header** value sent with each request.

Click **Save**. Changes apply immediately.

## Metrics

Under **Metrics**, tick **Enable /metrics endpoint** to expose Prometheus-format metrics at `/metrics` (disabled by default, and returns 404 when off). Set a **Bearer token** to require `Authorization: Bearer <token>` on every scrape; with no token, anyone who can reach the server can read it, so set one if the server is exposed.

Metrics include the standard Node.js process metrics and `http_request_duration_seconds` (labeled by `method`, `route` and `status_code`).

## Push to a Pushgateway

If Prometheus can't scrape Balanced directly, tick **Enable Pushgateway export**, enter the **Pushgateway URL** and **Push interval (seconds)** (default 60), and save. The same metrics are pushed on that interval under the job name `balanced-waypoints`.

## Keeping these settings

These choices are stored in `/app/.data/logExportSettings.json`, not in MongoDB. See [Persistent storage](persistent-storage.md#where-the-admin-settings-are-stored) so they survive container updates.
