---
title: Balanced Waypoints
summary: Self-hosted envelope budgeting. Give every dollar a job, track every account, automate the boring parts and keep your data on your own server.
order: 1
---

# Balanced Waypoints

Balanced Waypoints is a self-hosted envelope budgeting app. Every dollar you have is assigned to a category before you spend it, with a running balance for each envelope, split transactions, import rules, recurring schedules and optional automatic bank sync doing the bookkeeping. It's your database, your backups and your server. Every person on a server gets their own private budget, with optional sharing of individual accounts.

:::note Best on a desktop browser
Balanced is designed for a **desktop browser**. Budgets, registers, reports and rules show a lot of information at once and need the room of a larger screen. It opens on a tablet or phone, but it isn't designed for them.
:::

## Getting started

New to Balanced? Read these in order:

1. [Quick start](getting-started/quick-start.md): sign up and build your first budget in about ten minutes.
2. [Key concepts](getting-started/concepts.md): envelopes, Ready to Assign, on-budget accounts and the other vocabulary.
3. [Finding your way around](getting-started/navigating.md): the menu, footer and Help.

Running the server yourself? Go straight to [Install with Docker](administering/install-with-docker.md).

## What you can do

| I want to... | Go to |
|---|---|
| Sign up, log in, or fix a login problem | [Signing in and out](getting-started/signing-in.md) |
| Give every dollar a job | [Budget](budget/index.md) |
| Understand Ready to Assign | [Reading the budget](budget/read-the-budget.md) |
| Add a checking, savings, credit card or loan account | [Add an account](accounts/add-an-account.md) |
| Track my house or car value | [Home and vehicle accounts](accounts/home-and-vehicle.md) |
| Enter a purchase or paycheck | [Add a transaction](register/add-a-transaction.md) |
| Split one receipt across categories | [Split transactions](register/split-transactions.md) |
| Move money between my accounts | [Transfers](register/transfers.md) |
| Check my records against a bank statement | [Reconcile an account](register/reconcile.md) |
| Bring in a bank file | [Import a CSV or OFX file](import-sync/import-csv-or-ofx.md) |
| Get transactions automatically | [Bank sync with SimpleFIN](import-sync/bank-sync-simplefin.md) |
| Categorize automatically | [Rules](rules/index.md) |
| Put bills and paychecks on autopilot | [Schedules](schedules/index.md) |
| See whether income covers my bills and transfers | [Plan](plan/index.md) |
| See where my money goes | [Reports](reports/index.md) and the [Dashboard](dashboard/index.md) |
| Share an account with my partner | [Share an account](accounts/share-an-account.md) |
| Back up my data | [Back up and restore your data](account/backups.md) |
| Keep books for a company or rental | [Business mode](business/index.md) |
| Run and administer the server | [Administering Balanced](administering/index.md) |
| Fix something that isn't working | [Troubleshooting](help/troubleshooting.md) and the [FAQ](help/faq.md) |

## Everything in this documentation

### Getting started
- [Quick start](getting-started/quick-start.md)
- [Key concepts](getting-started/concepts.md)
- [Signing in and out](getting-started/signing-in.md)
- [Finding your way around](getting-started/navigating.md)

### Budget
- [Reading the budget](budget/read-the-budget.md)
- [Assign money to categories](budget/assign-money.md)
- [Category groups and categories](budget/groups-and-categories.md)
- [Copy a budget from another month](budget/copy-budget.md)
- [Clean up categories](budget/clean-up-categories.md)

### Accounts
- [Account types](accounts/account-types.md)
- [Add an account](accounts/add-an-account.md)
- [Edit, close and delete an account](accounts/edit-close-delete.md)
- [Account groups](accounts/account-groups.md)
- [Linked accounts and equity](accounts/linked-accounts.md)
- [Home and vehicle accounts](accounts/home-and-vehicle.md)
- [Share an account](accounts/share-an-account.md)
- [Accounts shared with you](accounts/shared-with-me.md)

### The register (transactions)
- [Tour of the register](register/the-register.md)
- [Add a transaction](register/add-a-transaction.md)
- [Edit or delete a transaction](register/edit-a-transaction.md)
- [Split a transaction across categories](register/split-transactions.md)
- [Transfers between accounts](register/transfers.md)
- [Cleared, pending and reconciled](register/cleared-and-pending.md)
- [Reconcile an account](register/reconcile.md)
- [Set the category for many transactions](register/bulk-set-category.md)
- [Filter, sort and reorder](register/filter-and-sort.md)
- [Table settings](register/table-settings.md)
- [Mask amounts and balances](register/mask-values.md)
- [Quick account links](register/quick-account-links.md)
- [Upcoming scheduled rows](register/upcoming-scheduled-rows.md)
- [Future-dated entries](register/future-dated-entries.md)
- [The Forecast chart](register/forecast-chart.md)
- [Create a schedule or a rule from a transaction](register/create-schedule-or-rule.md)
- [Apply rules to an account](register/apply-rules.md)

### Payees and tags
- [Payees](payees-tags/payees.md)
- [Tags](payees-tags/tags.md)

### Rules
- [How rules work](rules/how-rules-work.md)
- [Create a rule](rules/create-a-rule.md)
- [Conditions and actions](rules/conditions-and-actions.md)
- [Run rules now](rules/run-rules-now.md)

### Schedules
- [How schedules work](schedules/how-schedules-work.md)
- [Create a schedule](schedules/create-a-schedule.md)
- [Repeat options](schedules/repeat-options.md)
- [Auto-enter vs. reminder, and email reminders](schedules/auto-enter-and-reminders.md)
- [Transfer schedules](schedules/transfer-schedules.md)
- [Autopay](schedules/autopay.md)
- [Split schedules](schedules/split-schedules.md)
- [One-time schedules](schedules/one-time-schedules.md)
- [Edit, skip or post one occurrence](schedules/edit-one-occurrence.md)
- [Edit, turn off and delete a schedule](schedules/manage-schedules.md)

### Plan
- [Plan](plan/index.md)
- [Build and adjust your plan](plan/build-your-plan.md)
- [Compare plans](plan/compare-plans.md)
- [Suggestions from your schedules and register](plan/suggestions.md)
- [Plan report and CSV export](plan/report-and-export.md)

### Import, bank sync and export
- [Import a CSV or OFX file](import-sync/import-csv-or-ofx.md)
- [File formats](import-sync/file-formats.md)
- [Duplicates and rules during import](import-sync/duplicates-and-rules.md)
- [Bank sync with SimpleFIN](import-sync/bank-sync-simplefin.md)
- [Export your data](import-sync/export-your-data.md)

### Dashboard and reports
- [Dashboard widgets](dashboard/widgets.md)
- [Customize the dashboard](dashboard/customize.md)
- [Spending by category](reports/spending-by-category.md)
- [Income vs. expense](reports/income-vs-expense.md)
- [Net worth](reports/net-worth.md)

### My Account
- [General](account/general.md)
- [Email notifications](account/email-notifications.md)
- [Your mail server](account/mail-server.md)
- [API access](account/api-access.md)
- [Appearance](account/appearance.md)
- [Back up and restore your data](account/backups.md)

### Business mode (included, off until you turn it on)
- [Business mode](business/index.md)
- [Entities, accounts and tax lines](business/setup.md)
- [Projects](business/projects.md)
- [Customers](business/customers.md)
- [Invoices](business/invoices.md)
- [Record a payment on an invoice](business/payments.md)
- [Import Stripe activity](business/stripe.md)
- [Business reports](business/reports.md)
- [What isn't included yet](business/limits.md)

### Administering Balanced (self-hosted)
- [Administering Balanced](administering/index.md)
- [Install with Docker](administering/install-with-docker.md)
- [Raspberry Pi](administering/raspberry-pi.md)
- [Persistent storage](administering/persistent-storage.md)
- [First steps after installing](administering/first-steps.md)
- [Manage users](administering/manage-users.md)
- [Sign in with LDAP](administering/ldap-sign-in.md)
- [Email and password resets](administering/email-and-password-resets.md)
- [Reverse proxy and HTTPS](administering/reverse-proxy-and-https.md)
- [Admin settings](administering/admin-settings.md)
- [Logging and metrics](administering/logging-and-metrics.md)
- [Backup and restore](administering/backup-and-restore.md)
- [Updates](administering/updates.md)
- [Data encryption and the session secret](administering/data-encryption.md)
- [Environment variables](administering/environment-variables.md)
- [Command-line tools](administering/command-line-tools.md)
- [Demo mode](administering/demo-mode.md)

### Help
- [Troubleshooting](help/troubleshooting.md)
- [FAQ](help/faq.md)
- [Glossary](help/glossary.md)
- [What's new](help/whats-new.md)
- [Contact support](help/contact-support.md)
