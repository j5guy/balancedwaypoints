---
title: Administering Balanced
summary: Install, configure, back up and look after a self-hosted Balanced Waypoints server.
order: 130
---

# Administering Balanced

This section is for the person who runs the server. Administrators see an **Admin** item in the menu; regular users don't.

## Set up

1. [Install with Docker](install-with-docker.md) (and the [Raspberry Pi notes](raspberry-pi.md))
2. [Persistent storage](persistent-storage.md): where your data lives and how to move it.
3. [First steps after installing](first-steps.md): a checklist.
4. [License](license.md): activate your key.
5. [Reverse proxy and HTTPS](reverse-proxy-and-https.md)
6. [Environment variables](environment-variables.md): every setting you can put in the compose file.

## The Admin page

Open **Admin** from the menu. The cards are grouped into sections, and the row of links at the top jumps to each one:

| Section | Card | Page |
|---|---|---|
| **People & sign-in** | **Users** | [Manage users](manage-users.md) |
| | **LDAP** | [Sign in with LDAP](ldap-sign-in.md) |
| | **Mail Server** | [Email and password resets](email-and-password-resets.md) |
| **Data & backups** | **Backups** | [Backup and restore](backup-and-restore.md) |
| **Install & maintenance** | **Settings** | [Admin settings](admin-settings.md) (link address, timezone, TLS), [Logging and metrics](logging-and-metrics.md) |
| | **Updates** | [Updates](updates.md) |
| | **License** | [License](license.md) |

## Day to day

- [Backup and restore](backup-and-restore.md)
- [Updates](updates.md)
- [Data encryption and the session secret](data-encryption.md): the one secret you must never lose.
- [Command-line tools](command-line-tools.md)
- [Demo mode](demo-mode.md) (only for public demo servers)
- [Troubleshooting](../help/troubleshooting.md)

For how the app is built (architecture, data model, security), see the separate administrator documentation in the Administration space.
