---
title: Observability
summary: "Logging, log export, Prometheus metrics and the update and license status the app exposes."
space: administration
path: balanced-observability
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, logging, metrics
sidebar_position: 24
---

# Observability

## Logging

`utils/logger.js` is a Winston logger at level `info` with three transports: console (colorized `timestamp [level] message`), `logs/error.log` (errors only) and `logs/combined.log`. The files rotate at 10 MB (5 files kept). Morgan's `combined` access log is written through the logger at `info`, so each request is one line; remember that when raising verbosity.

What the app logs by itself: start-up and DB connection, sign-ups, logins and logouts, LDAP failures, password-reset events (with the acting admin), license check failures, scheduled job outcomes (auto-enter, sync, backups, update check, demo reset) and errors with their messages.

## Log export

**Admin > Settings > Log export** adds a second transport at runtime (`services/logging/exportTransports.js`):

- **Syslog** through `winston-syslog` (UDP, TCP or TLS) with app name `balanced-waypoints`;
- **HTTP** through Winston's HTTP transport to a URL with an optional `Authorization` header.

`configure()` removes the previous transport and adds the new one; transport errors are logged as warnings and never crash the app. It is applied at start-up from the JSON settings file before the database is connected.

## Metrics

`services/metrics/registry.js` creates a `prom-client` registry with the default Node.js collectors and a histogram `http_request_duration_seconds{method,route,status_code}`. `middleware/metrics.js` records every request (using the matched route pattern when there is one) regardless of whether metrics are exposed.

`GET /metrics` is mounted unconditionally; `routes/metrics.js` answers `404` unless **Enable /metrics endpoint** is on, and `401` when a bearer token is set and the request doesn't present it. Without a token the endpoint is public. The setting is read from the JSON store on every request, so toggling it needs no restart.

**Pushgateway**: `services/metrics/pushgateway.js` pushes (`pushAdd`) the same registry every `intervalSeconds` under job `balanced-waypoints`; restarted whenever the setting is saved.

## Status the app shows

- **Footer**: version and, when known, the short commit; an **Update Available!** link when `services/updates/checkForUpdates.js` finds a higher version tag in GHCR. The status is held in memory and refreshed by the update scheduler or **Check now**.
- **Admin > License**: state, type, last check-in and whether the last attempt could reach the licensing service.
- **Admin > Backups**: recent backup and restore runs.
- **Bank/Stripe connections**: last sync time and status per connection.

There is no health endpoint and the container has no Docker healthcheck for the app; use the `/` page or `/metrics` for liveness checks.
