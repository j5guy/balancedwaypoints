---
title: Testing and tooling
summary: "The automated tests and lint, and how to check changes locally."
space: administration
path: balanced-testing-and-tooling
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, testing
sidebar_position: 20
---

# Testing and tooling

## Automated tests

`npm test` runs a small suite (`test/`, Node's built-in test runner, no database or server needed) and `npm run lint` runs ESLint (`eslint.config.js`: real mistakes only, not style; warnings don't fail). Both run in the `test` and `master` workflows right after `npm ci`, before the stylesheet is built or the service restarts. ESLint 10 needs Node 20.19 or newer. There are no browser or end-to-end tests.

What the tests cover:

- **LDAP sign-in** (`ldapDirectory.test.js`, fake client): filter escaping, a missing username or password refused before any connection, the bind-search-bind order, no match / two matches, wrong password / locked / vanished entry as refusals, certificate and network errors thrown with their `code`, a failing service account, **Test connection** outcomes, and `tlsOptions` only for `ldaps://`. `scripts/ldapWireTest.js` runs it against a tiny in-memory LDAP server over a real socket (`npm install --no-save ldapjs@3.0.7` first; not part of `npm test`), and `scripts/ldapSmokeTest.js` tries the `LDAP_*` settings against a real directory.
- **Sign-in and admin guards** (`auth.test.js`): a signed-out visitor is sent to sign in (pages) or gets 401 (API); only `isAdmin` users pass the admin guards; a report API key opens only what it should, and malformed headers are refused.
- **Account sharing** (`sharing.test.js`): the owner, a read-only share, a read-write share and a stranger, for one account and for managing another owner's data; strangers get 404 and read-only users cannot write.
- **Sessions and sign-in delay** (`sessions.test.js`): sessions older than the cutoff are ended, revoking keeps the caller's own session, deleted accounts are ended, and the growing delay after wrong passwords.
- **Reconciled rows** (`reconcileLock.test.js`): a reconciled transaction refuses a new amount, date or account and refuses deletion, accepts unchanged values and other edits, and a transfer with a reconciled leg refuses amount changes and deletion (400 "Unreconcile it first").
- **Payee references** (`payeeRefs.test.js`, real database): a payee's default category and transfer account must be the owner's own (400 "Unknown category" / "Unknown account" on create and update, nothing saved), a non-ObjectId is a 400 not a 500, clearing both works, and a blank or whitespace rename is refused.
- **Foreign references** (`foreignRefs.test.js`): a category, payee, tag or split-line category that is not the owner's (or is not a valid id) is refused with a 400 when creating a transaction, and the owner's own are accepted.
- **Transfer pairs** (`transferPairs.test.js`): when a leg fails (E11000), the legs saved for that transfer id are deleted and the error is rethrown, the cleanup is scoped to that id, a failing cleanup does not hide the error, and converting to a transfer keeps the original when creating the pair fails.
- **Calendar dates** (`calendarDate.test.js`): "today" in a zone is that zone's own day (23:30 Eastern on the 31st stays the 31st, in summer and winter, and a zone ahead of UTC gets its later day), and a date or timestamp from a client reduces to its written day or is rejected.
- **Recurrence stepping** (`nextOccurrence.test.js`): month-end (leap years, day 30/31 clamping), 2nd and last weekday, year rollover, DST-spanning weekly steps, snapping a start date onto a rule, and `advanceOccurrences`/`occurrencesBetween`.
- **Budget math** (`envelope.test.js`, real database): Ready to Assign and category balances month by month with income, a split, on- and off-budget transfers and the UTC-midnight month boundary; the on-budget total always equals Ready to Assign plus the category balances; another owner's data never leaks in.
- **Auto-enter** (`scheduler.test.js`, real database): concurrent runs post each occurrence once, catch-up, an occurrence posted by hand or skipped is not posted, transfer schedules leave complete pairs, and two processes posting the same transfer leave one pair and no orphan.
- **Reconcile** (`reconcile.test.js`, real database; also create/update refusing `cleared: 'reconciled'` with the checkpoint unchanged, and an edit losing a race with a finishing reconcile answering 409): finishing a session, double and concurrent submits, unreconcile (once, and two at a time), and edit and delete of reconciled rows, all judged by `lastReconciledBalanceCents`.
- **Next occurrence amount** (`scheduleNextOccurrenceAmount.test.js`, real database): after a "this and every occurrence after" edit the reminder email and the schedules list show the override's amount, payee and notes while `amountCents` stays the schedule's own, a later-starting edit leaves the next one alone, a transfer keeps its sign, and a deleted next occurrence is a skip.
- **Schedule interval** (`scheduleInterval.test.js`, real database): a fractional, zero, negative, non-numeric, infinite or oversized "Repeat every" is refused on create and update, each unit's limit is allowed, the schema refuses it too, and an auto-enter schedule whose stored interval has no valid next date is switched off once instead of failing at every run.
- **Reminder retry** (`scheduleReminderRetry.test.js`, real database, mailer stubbed): a sent reminder is recorded once, a failed send is not recorded and retried after an hour but not after the due date, no mail server records nothing and is retried until one exists, and a deleted next occurrence is marked done without an email.
- **Index check** (`scheduledIndexCheck.test.js`, real database): duplicate scheduled rows stop the unique occurrence index and raise an admin notice with the count and the script to run; it clears once the duplicates are gone; the same occurrence on two accounts is not a duplicate.

- **Trusted proxy and form limits** (`trustProxy.test.js`): `TRUST_PROXY` parsing, which `X-Forwarded-For` is believed by default (a direct public client's fake header is ignored; loopback, LAN and Docker proxies are believed), and the Help and comment limiter (five per address then 429, honeypot hits not counted).
- **Manual sort order** (`manualSortOrder.test.js`, real database): `manualSortOrderFor()` gives the same answer as the old full-list walk on 3000 rows (natural and hand-shuffled order, tied dates, a re-dated row excluded), it issues no unbounded `find`, and saving a row with an unchanged date keeps its place.
- **Invoice concurrency** (`invoiceConcurrency.test.js`, real database): parallel payments on a balance that fits one record exactly one, a write on a stale `rev` is refused, an invoice without `rev` still works, void and a change of lines racing a payment never leave a payment on a void invoice or above the new total, and one deposit claimed by two invoices is never over-claimed.
- **Disaster recovery** (`recoveryEnvelope.test.js`, real database, a scratch backups folder): the envelope opens only with the passphrase and refuses tampering, a bad fingerprint and oversized scrypt settings; passphrase length rules; the admin endpoint validates, confirms and reports status; site backups carry the envelope only once a passphrase is set and only while it matches the secret, personal backups never; `recover()` and the command line write the secret, keep what they replace and change nothing on a wrong passphrase; and the whole path: a new machine with another secret refuses the backup, recovers the secret from it, then restores and decrypts.
- **Restore and the session secret** (`restoreSecret.test.js`, real database): a site backup written under one secret and restored under another is refused with the existing users left in place and nothing restored; the same file restores and the payee name decrypts once the original secret is back; the restored people's keys are loaded straight away; a file with nothing encrypted restores whatever the secret; `nothingReadable` needs every sampled value to fail.
- **Envelope and off-budget accounts** (`envelope.test.js`, added to the existing envelope checks): categorized transactions and split lines in an off-budget account leave Ready to Assign, every category's assigned, activity and balance, and the invariant unchanged in every month; flipping an account's `onBudget` gives the same figures as if it had never been on the budget; the spending report counts only on-budget accounts and equals the budget page's activity; an owner with no on-budget account has no activity and no spending.
- **Stored passwords** (`storedCredential.test.js`, real database, fake `testUserSmtp`, `sendTest` and `testBind`): a changed host, port, TLS mode or user without the password is a 400 on My Account test and save and on the admin mail test and save, and never reaches the mailer; an unchanged server (through defaults and letter case) still uses the saved password, and a typed password is used as typed; the same for the LDAP address and bind DN; clearing the LDAP address drops the bind password; `requireTLS` follows the port, TLS mode and `ALLOW_PRIVATE_OUTBOUND`.
- **Budget months** (`budgetMonth.test.js`, real database): `2026-13`, `2026-00`, `9999-99`, years outside 2000 to 2100 and malformed strings are a 400 on the month page, assign and copy-from (and on the spending report's `month`) with nothing written; the data layer and the schema refuse them too; real months, including the ends of the range, work.
- **Report bounds** (`reportBounds.test.js`, real database): the one-pass net worth equals the old one-scan-per-month version (kept in the test as a reference) for 1 to 120 months with month-edge and future-dated rows and a second owner's data, it runs exactly two aggregations, an out-of-range or malformed `months`, forecast amount or `from`/`to` is a 400 that runs no query, and valid or absent values still work.
- **Personal restore** (`restoreOwnership.test.js`, real database, hand-made files): a foreign `owner`, a missing or text `owner`, a reused id, a duplicate id, a transaction on someone else's account and an account on someone else's bank connection are all refused with both users' data unchanged; a genuine file restores; a file for another user is refused; a restore that fails on a duplicate `syncKey` after the accounts were replaced puts everything back; an undecodable file changes nothing.
- **Rule categories** (`ruleCategoryRefs.test.js`, real database, SimpleFIN client faked): a rule's "set category" must be one of the owner's categories (400 on create and update for another owner's, text or empty), bank sync leaves a foreign or malformed category and project off the transaction and still imports it, the owner's own are still applied, and a personal restore with a rule pointing at another owner's category or project is refused with nothing changed.
- **LDAP login errors** (`ldapLoginErrors.test.js`, `ldapDirectory.authenticate` stubbed): a service account that cannot sign in, a down, timed-out or unresolvable directory, an ambiguous search, missing settings, a bad search base and an untrusted certificate are each a 503 with `loginThrottle.fail` never called, no-user and invalid-credentials are still a 401 that counts, and an outage leaves no delay behind.
- **Schedule payee and tag references** (`scheduleDanglingRefs.test.js`, real database): a payee used only by a schedule or one of its occurrence edits cannot be deleted (409), an unused one or one used only by another owner can, deleting a tag removes it from schedules and their occurrence edits, and auto-enter drops a payee or tag that is already gone and keeps ones that exist.
- **Category groups** (`categoryGroupRefs.test.js`, real database): a category can be created in or moved to the owner's own groups only (400 "Unknown category group" for another household's, a malformed, empty or null group, nothing saved, the category left where it was), an update without a group leaves it, and a blank rename is a 400.
- **Account share cleanup** (`accountShareCleanup.test.js`, real database): deleting or force-deleting the only shared account removes the share and the owner-wide access (`hasWriteAccessToOwner`, `listActingOwners`, `listWritableAccountIds`), a share on another existing account keeps working, an orphaned or foreign-account share grants nothing and the start-up repair removes orphans, and schedules that point at a deleted account are deleted or switched off.
- **OFX without FITID** (`ofxNoFitid.test.js`, real database, through the import controller's preview and commit): a missing or blank FITID gets a content id, a bank FITID is unchanged, a second import of the same file adds nothing, an overlapping export adds only the new row, identical purchases in one file are both kept and not added again, another account is not a duplicate, an oversized payee or memo is cut, and a long FITID is shortened to a hash.
- **Override counts** (`occurrenceCount.test.js`, real database): `setOccurrenceOverride` refuses a count that is not a whole number from 1 to 1000 (0, negatives, fractions, 1e9, "1e12", Infinity, text, null) and saves nothing, accepts 1, 3, "5" and 1000, `advanceOccurrences` floors and clamps and finishes at once for Infinity, 1e9 and 1e12, `reconcile` with a stored count of 1e12 finishes quickly, and the model rejects a bad stored count.
- **Report date ranges** (`reportEndOfDay.test.js`, real database): a row at 15:00Z on the `to` date is counted by Spending by Category, Income vs Expense, the summary and the transaction list, `endOfDay` leaves timestamps alone, and the bank sync's `parseRows` gives a 9 pm New York purchase on Oct 31 the date Oct 31 (the day follows the zone; no zone keeps the timestamp).
- **Forecast** (`forecast.test.js`, real database): the balance the line starts from is today's (rows dated after today are taken out and put back on their own dates), the past and future segments meet at today, a row dated today stays in the past, a posted occurrence is not projected again, and a row beyond the window shifts nothing.
- **Stripe sync races** (`stripeSyncRace.test.js`, real database, fake `listBalanceTransactions` that answers slowly): two parallel `syncConnection` calls (and two connections standing in for two servers) store each entry once and add one deposit, a payout leg loaded by two runs is paired once, a run that stopped after adding the deposit finishes the job next time without a second one, one bank deposit is never paired with two payouts, and a repeat sync adds nothing.
- **Stripe payout account** (`stripePayoutAccount.test.js`, real database, fake `verifyKey`): the payout and Stripe accounts can't be the same whichever field changes alone, `forceRemove` clears `payoutAccount` on the connection, and `reconcilePayouts` pairs nothing (and says why) when the payout account is missing or equals the Stripe account.
- **Stripe form** (`stripeNewAccount.test.js`, real database, fake `verifyKey`): a rejected income category, fee category or payout account creates no account, a valid form creates the off-budget account with the connection, and a failing connection write removes the account again (`saveWithNewAccount` in `controllers/stripeController.js` creates it last).
- **Bank sync** (`simplefinSync.test.js`, real database, fake `fetchAccounts`): two parallel `syncConnection` calls store each remote transaction once and call the bridge once, an account sync during a connection sync is refused, the lock is released after a failure, the unique `syncKey` and account-link indexes, and every `link()` refusal (already linked, re-pointing, unknown remote id).

Tests marked "real database" use `mongodb-memory-server` (a dev dependency; `test/dbHelpers.js` starts a throwaway MongoDB per test file and registers an owner key). The first run downloads a `mongod` binary, so the machine running the tests needs internet access once, or set `MONGOMS_SYSTEM_BINARY` to an installed `mongod`. They take longer than the others.

`test/helpers.js` has `fakeRes()`, `run(middleware, req)` and `stub(t, object, name, fn)` (replaces a database call for one test). Add a `*.test.js` file and `npm test` picks it up. When you add a role, a permission or a guard, add its case in the same change.

Practical checks while developing:

```bash
npm test                         # the suite
npm run test:coverage            # the suite plus a per-file coverage table (CI uses this)
npm run lint                     # ESLint
node --check path/to/file.js     # syntax check one file
npm run build-css                # does the Sass still compile?
npm start                        # needs MongoDB and sessionSecret (see below)
```

### Running locally without Docker

1. Start a MongoDB.
2. Create `.env` with at least `sessionSecret=<long random string>`, `mongoHost`, `mongoPort`, `mongoDBName` (or `MONGO_URI`), and optionally `ADMIN_EMAIL`. `PORT` defaults to 5570.
3. `npm install`, `npm run build-css`, `npm start`.
4. Open `http://localhost:5570`, sign up.

To seed a rich account without typing, set `DEMO_MODE=true` **on a throwaway database only** (demo mode drops the database at start-up and nightly).

## Where to add tests if you start

The natural seams are pure modules with no I/O: `services/schedules/nextOccurrence.js`, `occurrenceOverrides.js`, `services/rules/applyRules.js`, `services/import/csvImport.js` and `ofxImport.js`, `utils/invoiceMath.js`, `utils/versionCompare.js`, and the envelope math in `services/budget/envelope.js` (with a test MongoDB).
