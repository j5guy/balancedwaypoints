---
title: Background jobs
summary: "Every cron job and timer in the process, when it runs and what it does."
space: administration
path: balanced-background-jobs
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, architecture, cron
sidebar_position: 9
---

# Background jobs

Every job runs **inside the web process** using `node-cron` (or `setInterval`). There is no queue, no locking and no leader election, so the app must run as **one instance**: two instances would double-post schedules, double-send emails and double-sync.

All cron times use the process clock, which `server.js` forces to **`America/New_York`** (`process.env.TZ`), regardless of `DEFAULT_TIMEZONE` or any user's timezone.

| Job | When | What it does | Code |
|---|---|---|---|
| Schedule auto-enter | `5 0 * * *` and once at start-up | For every active schedule with `autoEnter` whose `nextDate` is today or earlier, posts each missed occurrence (cap 400) honoring per-occurrence overrides and skips, records `scheduleOccurrenceDate`, advances `nextDate` and deactivates the schedule past `endDate`. | `services/schedules/scheduler.js` |
| Schedule reminder email | `*/15 * * * *` | For schedules with `notifyByEmail` whose `nextDate − reminderDaysBefore` has passed and that weren't already notified for this `nextDate`, emails the owner and records `lastNotifiedForDate`. | `services/jobs/scheduleReminderEmailJob.js` |
| Weekly summary email | `0 8 * * 0` (Sunday 08:00) | Emails each user with `weeklyReportEmail` their last-7-days spending and balances. | `services/jobs/weeklyReportEmailJob.js` |
| Site backup | From **Admin > Backups**: `m h * * *` (daily) or `m h * * d` (weekly) | Dumps all collections; on failure emails every admin. | `services/backup/backupScheduler.js`, `jobs/backupJob.js` |
| Personal backups | One task per user, from their settings | Same, scoped to the user's data; emails the user on failure. | same |
| Update check | Hourly tick (`0 * * * *`) plus at start-up | Checks GHCR once the configured interval (1 to 168 h) has elapsed. | `services/updates/*` |
| SimpleFIN sync | `0 */4 * * *` and at start-up | Syncs every connection of every user. A connection already being synced (Sync All, the boot run) shares the running sync instead of starting another. | `services/simplefin/simplefinScheduler.js` |
| Stripe sync | `30 */4 * * *` and at start-up | Same for Stripe connections, **only if the Business add-on is active**. | `services/stripe/stripeScheduler.js` |
| License check | At start-up and `30 1 * * *` | Re-validates the stored key with the licensing service. Skipped for offline keys. | `services/licensing/scheduler.js` |
| Demo reset | At start-up and `0 3 * * *` (demo mode only) | Drops the database, restores the license record and re-creates the bootstrap admin. | `services/demo/scheduler.js` |
| Owner-key refresh | Every 60 s (`setInterval`) | Re-reads users' key salts so accounts created on another instance get their keys. | `utils/ownerKeys.js` |
| Pushgateway push | Every `intervalSeconds` | Pushes Prometheus metrics. | `services/metrics/pushgateway.js` |
| Reset-token cleanup | MongoDB TTL index | Deletes `PasswordReset` rows an hour after expiry. | `models/passwordReset.js` |

## Details worth knowing

- **Auto-enter catches up**: after downtime every missed occurrence is posted in one run, dated on its scheduled date.
- **Overrides and skips** (`occurrenceOverrides`) are honored by the job; it also first moves `nextDate` past occurrences already posted by hand.
- **The update check** ticks hourly and runs once the configured interval has elapsed, so intervals above 24 hours work.
- **Backups** use the same cron mechanism: `buildCronExpression` accepts `HH:MM` and a weekday. Saving settings re-arms the task, destroying the old one with `task.destroy()` (`reloadSite`, `reloadUser`). At boot `reloadAll()` arms the site task and one per user. Deleting a user stops their task.
- **Errors** are caught and logged; a failed run doesn't stop later ones.

## Calendar dates and "today"

Transaction dates are calendar days stored as UTC midnight. When code needs "today" for a stored date it must not use `new Date()`: `utils/timezone.js` `todayInZone(timeZone)` gives the person's own day (their timezone preference, else `resolveTimezone` default) and `toCalendarDate(value)` reduces a date or timestamp from a client to its calendar day. `postOccurrence` uses both; the auto-enter job posts the scheduled date, not "now".
