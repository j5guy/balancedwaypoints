---
title: Using the App
space: balanced-waypoints
published: true
app: balanced
tags: docker, install, self-hosted, hosted
sidebar_position: 2
---

A walkthrough of Balanced Waypoints once you're logged in — accounts, the register, envelope
budgeting, payees/rules, schedules, bank sync, reports, and the account/admin screens around them. For
install/setup, see the [Overview](overview.md); for how the pieces work under the hood, see
[Architecture](architecture.md).

## Logging in and the first account

### Hosted: signing up and logging in

If you subscribed to the hosted version (we run it for you), it lives at **balanced.allthewaypoints.com**. There is no install and no license key.

**Signing up (first time)**

1. Open balanced.allthewaypoints.com and press **Get started** under "New here?". (The **Subscribe** button on the Balanced page on allthewaypoints.com takes you to the same place.)
2. Choose **monthly** or **yearly** if both are offered. You'll go to Stripe's secure payment page; tick the box agreeing to the Terms of Service and Privacy Policy, and pay.
3. After payment you land on **Create your account**. The email address is the one you paid with. Enter your **first name** (it becomes your display name, and you can change it later) and a **password** of at least 8 characters.
4. You're taken to the sign-in page with a welcome message, and we email you a welcome note. Sign in and you're in.

**Logging in (every time)**

- Open balanced.allthewaypoints.com and sign in with your **email address** and password. (There's no separate username to remember.)
- **Forgot your password?** Use the link under the sign-in form and we'll email you a reset link.
- Hosted accounts are ordinary personal accounts with no Admin menu, and each subscription is for one person. To let someone else see an account, use **Share** on the account (read-only or read-write) rather than sharing a login.
**If you can't get in**

- **"Your subscription needs attention"** means a payment didn't go through, so your account is paused. Your data is safe. Use **Manage billing** on that page to update your card, and you'll be back in.
- **"Your subscription has ended"** means it was canceled. Your data is kept for **90 days** (the page shows the date). To come back, press **Subscribe again** and use the **same email address**: you'll be asked to confirm by an emailed link, and then you sign in with your old password and everything is as you left it. After 90 days the account and its data are permanently deleted.

**Managing your subscription:** update your card, switch plans or cancel from Stripe's billing page, linked from the product page on allthewaypoints.com and from the "needs attention" and "ended" pages above. Cancelling takes effect at the end of the period you've paid for.
### Self-hosted: local accounts and LDAP

**Local accounts (default):** email + password. The very first account ever created on a fresh install
becomes an admin automatically — there's no separate `ADMIN_USERNAME`/default-password bootstrap step
to sign up with; you just sign up normally at `/auth/signup`. If `ADMIN_EMAIL` is set in the
environment, whichever account signs up with that exact email is also made admin, in addition to
whoever happens to be first.

**LDAP / Active Directory:** if the instance was configured for LDAP auth (Admin > Settings), the login
page shows a toggle to log in with LDAP instead of email/password. The first time an LDAP user logs in,
a matching local profile is created automatically; the same first-account/`ADMIN_EMAIL` admin rule
applies to LDAP-provisioned accounts too.

## Dashboard

The home page after login is a **customizable widget dashboard** (`Admin`/regular users both get one —
see **My Account > General** to pick which dashboard is your default landing page). Widgets you can
add and drag-reorder:

- **Summary / Total Income / Total Expense / Net Budget** — repeatable per-account or "all accounts"
  totals for whatever date range is selected.
- **Net Worth** and **Cash Flow** — trailing-months trend charts, whole-household only (no
  per-account filter).
- **Spending by Category** — a donut chart, either auto-capped to the top 5/10 categories plus "Other,"
  or a hand-picked set of categories with everything else folded into "Other."
- **Account Forecast** — a per-account running-balance projection (past actuals into future scheduled
  transactions), with a configurable low-balance threshold that draws a red danger zone and lists every
  day it's projected to be crossed.
- **Account Balance** — a single account's current balance, clickable straight through to its register.

A date-range selector (this month, last 3/6/12 months, this year, all time, with month-by-month
navigation) applies to every non-trend widget at once.

## Accounts

`Accounts` in the nav lists every account, optionally grouped into collapsible **account groups**.
Account types: checking, savings, credit card, cash, investment, loan, home, vehicle, and a generic
"other." **On-budget** accounts count toward envelope math; off-budget/tracking accounts (investments,
loans) still show a balance but stay out of the budget.

- **Home/Vehicle accounts** are treated as assets rather than transaction accounts: their register
  simplifies down to Date/Notes/Value (no payee, category, tags, or transfers), and an instructions
  card links out to Zillow (built as a direct search-by-address link when you've filled in the
  account's address) or Kelley Blue Book (KBB has no deep-link support, so it's a generic entry point;
  the account's on-file year/make/model/VIN are shown so you can paste them into KBB's own form).
- **Linked accounts** — pair a Loan with the Home/Vehicle it financed (or a HELOC alongside a mortgage)
  so the Accounts page shows combined equity across both.
- **Account sharing** — grant another user read-only or read-write access to one specific account,
  independent of full budget access. A read-write share can additionally act as that account's owner on
  the Budget/Payees/Rules/Schedules pages via the "Managing: [owner]" switcher, scoped to that owner's
  categories/rules/schedules for accounts they've shared write access to.
- Deleting an account with transaction history requires closing it first, then a separate force-delete
  step (typing the account's exact name to confirm) — this also removes every transaction posted to it
  and any schedules tied to it.

## The register

Opening an account (`/accounts/:id`) shows its **register** — the transaction ledger:

- **Quick-add row** for a fast entry, or the full form for splits/transfers/tags.
- **Splits** — divide one transaction across multiple categories.
- **Transfers** — move money between your own accounts; the two legs stay linked (editing/deleting one
  affects both, and a transfer is always considered "cleared" automatically). In the full form, tick
  "This is a transfer to or from another account" and choose the direction: **To another account**
  takes money out of the register you're in, **From another account** brings it in — either way the
  matching entry is made in the other account for you. A future-dated transfer is saved as a one-time
  schedule and posts on its date.
- **Click-to-edit cells** — click any Date/Payee/Category/Notes/Tags/Amount cell to edit it inline,
  spreadsheet-style (Enter to commit, Escape to cancel).
- **Cleared / reconciled** status per row, with a dedicated **Reconcile** flow that locks in a batch of
  transactions against a statement balance; unreconciling an already-reconciled row requires an explicit
  confirmation.
- **Bulk actions** — select multiple rows to apply a category to all of them at once (disabled for
  transfers and split transactions, which must be edited individually).
- **Drag-to-reorder** rows when the register's sort is set to "manual" (only available unfiltered — a
  filtered view can't safely reorder the full underlying list).
- **Column customization** — show/hide and drag-reorder the register's own columns, independently of
  every other account's settings, plus an amount/balance **privacy mask** toggle for taking a screenshot
  without exposing real numbers.
- **Resizable columns** — drag the right edge of any column header (except Notes, which fills the
  remaining space) to resize it. Widths save to your account automatically and follow you across
  devices; double-click a header edge to reset that column, or use **Reset column widths to default** in
  Table settings to reset them all.
- **Upcoming schedules preview** — optionally show a rolling window of not-yet-posted scheduled
  transactions inline in the register (projected balance, clearly marked as an estimate), with a menu to
  edit just this occurrence, this-and-the-next-N, or post it as a real transaction early.
- **Forecast / Value History chart** at the top of the register — the same chart the dashboard's
  Forecast widget shows, scoped to this one account.
- A **Sync Now** button appears if the account is linked to a SimpleFIN bank connection (see
  [Bank sync](#bank-sync-simplefin) below).

## Envelope budgeting

`Budget` in the nav is the month-by-month envelope view: categories grouped under category groups, each
with an **assigned** amount, this month's **activity**, and the resulting **available** balance that
rolls forward month to month. A running **Ready to Assign** figure across every on-budget account sits
above the grid. From here you can:

- Add/rename/delete category groups and categories (drag-to-reorder both).
- Mark a group as an **income** group — income categories skip the assign/available columns entirely
  and just show activity.
- **Copy budget from** another month — copies assigned amounts forward, overwriting any that already
  exist for the target month.
- Delete a category with in-use transactions by reassigning them to another category (or none) in the
  same step.
- **Clean Up Categories** (its own page, linked from Budget) — finds categories that share a name and
  lets you pick which one to merge the others into, and separately lists entirely unused categories for
  bulk deletion.

## Payees and rules

`Payees` lists every payee, each with an optional default category. `Rules` lets you build
auto-categorization/tagging rules: a priority-ordered list of condition/action pairs (match on payee
contains/equals/starts-with, notes, or amount comparisons; act by setting a category, renaming the
payee, or adding a tag). Rules only ever run when you import a file or explicitly apply them to an
existing transaction — never silently on save. See
[CSV Import & Export](csv-import-export.md#rules-during-import) for exactly how rule matching works.

## Schedules

`Schedules` covers recurring bills, paychecks, and transfers: a name, account, amount (or splits),
recurrence, and optional **autopay** (draft the occurrence automatically from a source account, which
can differ from the schedule's own account) and email reminders. Occurrences show up as upcoming rows
in the affected account's register (see above) until they're posted as real transactions, either
automatically (autopay) or manually.

## Import & bank sync

- **File import** (`Import` in the nav) — upload a CSV or OFX/QFX file, pick (or create) the target
  account, review a preview with suggested categories/payees from your rules, then commit. See
  [CSV Import & Export](csv-import-export.md) for the full column/dedup details.
- **Bank sync** (**My Account > Bank Sync**) — connect a [SimpleFIN](https://www.simplefin.org/) bridge
  with a setup token, then link each of the bridge's remote accounts to a local account (existing or
  newly created on the spot). Once linked, sync pulls new transactions through the same import/dedupe/
  rules pipeline as a manual file import. Sync per-account from the Accounts page's 🔄 button, per
  connection from Bank Sync, or all connections at once via "Sync All." Unlinking offers to also close
  or delete the local account in the same step.

## Reports

`Reports` covers ad-hoc analysis outside the Dashboard's persistent widgets, for a chosen month or
custom date range: a **spending by category** bar chart (which switches to percent-of-budget coloring
— spent vs. remaining vs. over-budget — for any category that has a budget assigned in an exact
calendar month), an **income vs. expense** chart and table, and a **net worth** table.

## My Account

Under `Account` in the nav:
- **General** — which dashboard preset loads as your home page.
- **Appearance** — override the app's light/dark theme colors for your own account (text, background,
  accent, nav colors, independently for light and dark), plus the register's Scheduled/Due/Autopay
  badge colors. Any field left untouched falls back to the app default.
- **Notifications** — notify-email address, a weekly summary email opt-in, and **Link address in
  emails** (where the buttons in your emails take you; blank follows the admin's or the server's
  default). The **Send test weekly summary** button sends your real summary right away so you can check
  your mail server and links. See
  [Email links and notifications](overview.md#email-links-and-notifications).
- **Mail Server** — your own SMTP settings (used for schedule reminders, the weekly report email and
  backup alerts), with a test-connection button. Optional: without one, those emails go through the
  site mail server if an admin has set it up.
- **API Access** — generate a personal read-only API key for hitting reporting endpoints from an
  external tool (e.g. a Grafana datasource); shown once at generation time and never displayed again.
- **Backups** — your own personal, per-user backup: schedule, run on demand, download, restore, or
  delete backup files scoped to just your data. See
  [CSV Import & Export → Backups, not CSV export](csv-import-export.md#backups-not-csv-export).
- **Bank Sync** — see [above](#import--bank-sync).

## Self-hosted: license activation

A fresh self-hosted install redirects everywhere to `/license` until it's activated — even the login
page. From there you can:
- **Activate** a license key (lifetime, or an offline token) directly.
- **Buy** a license, which redirects to a hosted checkout page. A license key is emailed to the address
  you pay with — paste it into the activation form on the same page.

To see the app before you buy, try the
[live demo](https://demo-balanced.allthewaypoints.com).

If a key is revoked, every page goes back to `/license` the same way.

Once activated, the license is cached locally, so a temporary outage of the licensing service never
locks you out — see [Licensing System](licensing.md) for exactly how that works and why.

## Admin area (self-hosted only)

Visible only to admin accounts, under `Admin` in the nav:
- **Users** — promote/demote admin status, edit email/display name, reset a password (forces the user
  to change it on next login; hidden for LDAP accounts, which have no local password to reset), or
  delete.
- **Backups** — the full-instance counterpart to My Account > Backups: schedule, run, download,
  restore, or delete whole-database backup files.
- **LDAP** — configure directory URL, bind DN/password, search base/filter, with a test-connection
  button, and a way to disable/clear the configuration entirely.
- **Settings** — **Email link address** (the address links in emails point at, for everyone who hasn't
  set their own; see [Email links and notifications](overview.md#email-links-and-notifications)),
  default timezone, TLS certificate upload (the app terminates HTTPS itself, no reverse proxy
  required — see [Overview](overview.md#getting-started)), log export destination (syslog or HTTP),
  and metrics (enable + token, optional Prometheus Pushgateway).
- **Mail Server** — the site's own outgoing mail server. Sends password-reset links and is the fallback
  for notification emails (reminders, weekly summaries, backup alerts) for anyone without their own
  server. Read-only when set by `SMTP_*` environment variables.
- **Updates** — check for a newer released image tag on demand or on a schedule; shows a banner
  elsewhere in the app when one's available.
- **License** — the same activation screen as `/license`, plus the current cached status (type,
  masked key, expiry, last check-in).
