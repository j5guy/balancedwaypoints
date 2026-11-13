---
title: Business mode
summary: "How the included module is built: gating, models, reports, invoices, Stripe sync, and what is unfinished."
space: administration
path: balanced-business-mode
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, business
sidebar_position: 23
---

# Business mode

Business mode is a module (off by default) for keeping the books of a company or rental property next to the personal budget. User docs: [Business mode](/balanced-waypoints/business/index).

:::warning Status
Added in v0.27.0 and still growing. The release notes list what is not built: creating a register deposit from an invoice payment, recurring invoices, sales tax, vendor bills, receipt attachments, depreciation and security-deposit tracking, and splitting one transaction across entities. Treat the rest with the usual care: it has had little real-world use.
:::

## The switch

The only switch is personal: `User.preferences.businessMode`, copied into the session at login and when preferences change, edited on My Account > General. It defaults to `false`.

`middleware/business.js#attachBusiness` runs on every request after the session and sets `req.businessEnabled` and the matching `res.locals`. `requireBusiness` (pages) and `requireApiBusiness` (API) need it on. Views show the Business nav item from `businessEnabled`; `head.ejs` adds the `bw-business` meta tag that tells the scripts to show Project controls.

With the switch off nothing else changes, and existing data created in business mode stays in place.

## Data

| Model / field | Notes |
|---|---|
| `Entity` | `kind` `business` or `rental`; accounts point to at most one through `Account.entity` (a label only; never in balance or envelope math). |
| `Project` | Referenced by `Transaction.project`, `Transaction.splits[].project`, `Schedule.project`/split/override projects, `Invoice.lines[].project`, and rule `setProject` actions. Deleting one nulls or removes all of those. |
| `Category.taxLine`, `taxLineRental` | Free text, 80 characters; business entities use the first, rentals the second. |
| `Customer`, `Invoice` | Contact details, notes and line descriptions are encrypted ([Encryption](encryption.md)). |
| `StripeConnection` | Read-only restricted key (encrypted), the mirror account, payout account and defaults. |

## Reports (`services/reports/business.js`)

`businessLines()` loads the owner's transactions in the date range and keeps those in accounts assigned to an entity (or the chosen entity), skipping transfers. Each transaction, or each split line, becomes a line with `kind` income (category in an income group, or uncategorized and positive) or expense. It feeds `profitAndLoss` (grouped by month/quarter/year, UTC), `byProject`, `taxSummary` (rental entities use `taxLineRental`) and `transactionsCsv`. Cash basis by transaction date; `to` dates are made inclusive to the end of the day.

## Invoices

- Numbering: `INV-0001` upward; `nextNumber` takes the highest trailing integer among existing numbers plus one. Create retries up to three times on a duplicate-number race.
- Stored status is `draft | sent | void`; `derivedStatus(invoice, today)` adds `paid`, `partial` and `overdue` from payments and the due date. Due dates are bare days stored as UTC midnight, so `today` is the viewer's calendar day (`todayInZone(resolveTimezone(user timezone))` from `utils/timezone.js`, UTC midnight of that day) compared with `startOfUtcDay(dueDate)`, never the UTC clock; `invoicesController.todayFor(req)` looks the user up once per request and `serialize(inv, today)` takes the result (list filter, detail, print page, every response). `parseDate()` accepts `YYYY-MM-DD` only and goes through `toCalendarDate`, so a day that doesn't exist (`2026-02-30`) is a 400 instead of being stored as March 2.
- Rules: a void invoice can't be edited or sent; lines, customer and entity are locked once there are payments; a sent invoice can't be deleted; void requires no payments; payments only on `sent` invoices, never above the balance.
- Concurrency: the rules above are checked on a copy read at the start of the request, so writes are conditional on `rev` (bumped by every write in `services/database/invoices.js`). `addPayment` and `update` take `{ ifRev }` and return null if the invoice changed; `addPayment` in the controller re-reads and re-checks up to three times (then 409), `voidInvoice` and the lines/customer/entity branch of `update` answer 409. A deposit's total across invoices can't be ordered by one invoice's `rev`, so after a linked payment is written the deposit is recounted and the payment removed again (`removePayment`, by the `_id` the controller assigned) if the total now exceeds it. Invoices stored before `rev` read as 0.
- Payments optionally link a register deposit (`payments[].transaction`). `paymentCandidates` offers positive, non-transfer transactions from the last week before the issue date on, restricted to the invoice entity's accounts, with what is left on each after existing links. **Recording or removing a payment never creates, edits or deletes a transaction.**
- Email goes through `sendMailAsUser` (the user's own SMTP only, no system fallback) with `services/mail/invoiceEmail.js`; the amounts there are formatted with a hardcoded `$`. The print page (`/business/invoices/:id/print`) is server-rendered for the browser's print/PDF dialog.
- `Duplicate` creates a new draft dated today with the next number and the same due-date gap.

## Stripe (`services/stripe/`)

`syncService.js` runs one sync per connection at a time in a process (`syncConnection` keeps a map of running promises and a second caller shares the first's result), writes `syncKey = importedId` on every imported row so the unique `{owner, syncKey}` index covers a second server (a duplicate-key error counts as already imported), and pairs a payout without double-writing: with "bank deposits imported" off the bank-side deposit is keyed `<payout importedId>:bank` and created already holding its transfer id, then the payout leg is claimed with a conditional update (`transferId: null`); with it on, the leg is claimed first and the bank row second, and the leg is released if the bank row was taken. A MongoDB without a replica set has no transactions, so a repeat is made safe rather than the two writes atomic. `stripeClient.js` calls `api.stripe.com/v1` directly (`balance`, `balance_transactions` with `data.source` expanded; up to 100 pages of 100 per sync). `mapping.js` maps reporting categories to entries: `charge` → income, `refund`, `dispute`/`dispute_reversal`, `fee` and `payout` (plus the fee on a charge becomes its own `:fee` entry). Only USD. `syncService.importEntries` creates cleared transactions with `importedId = stripe:<id>[...]`, applying rules and the connection's default categories; `reconcilePayouts` converts each `:payout` leg and a matching bank deposit (same amount, from a day before to a week after, not already a transfer or split) into a linked transfer pair, or creates the deposit when `bankDepositsImported` is false. First sync goes back 90 days, later syncs overlap by 7 days using `lastCreated`. The scheduler (`30 */4 * * *`) skips everything when the license isn't active.

## Gaps

See the status box above and [Known issues](known-issues.md). Also: currency is fixed at `$`/USD, invoice templates have no branding or tax fields, and the Stripe key is only validated at save time.
