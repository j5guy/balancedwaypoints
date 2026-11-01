---
title: Balanced Waypoints Admin
summary: "How Balanced Waypoints is built and run: architecture, data model, security, deployment and how to extend it."
space: administration
published: true
app: balanced
tags: balanced, architecture, self-hosted, docker
sidebar_position: 1
---

# Balanced Waypoints: administrator and developer documentation

Balanced Waypoints is a self-hosted envelope budgeting app: a single Node.js (Express 5) application, server-rendered with EJS and a thin layer of plain browser JavaScript, storing everything in MongoDB through Mongoose. It ships as one Docker image (`ghcr.io/j5guy/balancedwaypoints`) plus a MongoDB container.

This space explains **how it works**. The end-user and how-to documentation (every screen and setting, step by step, including installing and running a server) lives in the public space: [Balanced Waypoints documentation](/balanced-waypoints/overview).

:::note Business mode
Business mode (entities, projects, customers, invoices, Stripe sync and business reports) is a module included in every license (off until a user turns it on) that is still being built out. It is documented here ([Business mode](business-mode.md)) as the code stands, with its unfinished parts flagged.
:::

## Start here

| If you want to... | Read |
|---|---|
| Understand the whole shape of the system | [Architecture](architecture.md) |
| Find a file | [Directory layout](directory-layout.md) |
| Trace a URL to the code that serves it | [Request flow and routes](request-flow-and-routes.md) |
| Know what is stored and how records relate | [Data model](data-model.md) |
| Understand sign-in, sessions and API keys | [Auth and sessions](auth-and-sessions.md) |
| Know who can do what | [Permissions](permissions.md) |

## Reference

| Topic | Page |
|---|---|
| Domain logic, one folder at a time | [Services](services.md) |
| Cron jobs and what runs at start-up | [Background jobs](background-jobs.md) |
| Settings files, environment variables, where each setting lives | [Configuration](configuration.md) |
| Encryption at rest and key handling | [Encryption](encryption.md) |
| Security model, with the gaps listed honestly | [Security notes](security.md) |
| Bugs, oddities and unfinished features found in the code | [Known issues and oddities](known-issues.md) |
| License checks and offline tokens | [Licensing](licensing.md) |
| How backups are made and restored | [Backup internals](backup-internals.md) |
| CSV/OFX import, bank sync and personal export | [CSV import and export](csv-import-export.md) |
| The Business module | [Business mode](business-mode.md) |
| Logging and Prometheus metrics | [Observability](observability.md) |

## Build, ship and extend

| Topic | Page |
|---|---|
| Docker image, compose, CI/CD and releases | [Deployment](deployment.md) |
| Sass and the CSS pipeline | [Build and CSS](build-and-css.md) |
| Browser scripts and the page-per-view pattern | [Frontend](frontend.md) |
| What testing exists, plus the video and screenshot tooling | [Testing and tooling](testing-and-tooling.md) |
| Adding a feature end to end | [Extending Balanced](extending.md) |
| How this documentation is published | [Docs publishing](docs-publishing.md) |
