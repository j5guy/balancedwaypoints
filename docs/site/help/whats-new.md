---
title: What's new
summary: Release notes for Balanced Waypoints, newest first.
order: 145
---

# What's new

The same list is in the app: click **What's new** in the footer. Version numbers are shown in the footer too. To update, see [Updates](../administering/updates.md).

## v1.11.7

- **Closing an account now stops its schedules.** Scheduled transfers, bills and autopay drafts no longer keep posting to or from a closed account, and it stops bank syncing. Check any closed account for entries posted after you closed it. See [Close](../accounts/edit-close-delete.md#close).

## v1.11.6

- **Converted transfers stay converted.** Using Convert to transfer on a synced or imported entry could bring it back as a second entry at the next sync or import, leaving the account off by that amount. If you have one, delete the plain copy. See [Transfers](../register/transfers.md#convert-an-entry-to-a-transfer).

## v1.11.5

- **Dragging while sorted oldest first gives correct balances.** The register switches to Manual, which shows the newest at the top, with your arrangement kept. See [Reorder by dragging](../register/filter-and-sort.md#reorder-by-dragging).

## v1.11.4

- **Month-end schedules stay at month end.** A monthly schedule on the 31st now falls on February 28 or 29, then March 31, instead of sliding to the 3rd for good. If one of yours already slid, set its next date again. See [Repeat options](../schedules/repeat-options.md).

## v1.11.3

- **Reordering with limited history no longer scrambles the register.** Dragging a row while only recent transactions were loaded could put all your older history above them and throw off the balances. If that happened, see [Reorder by dragging](../register/filter-and-sort.md#reorder-by-dragging) to fix it.

## v1.11.2

- **Sharing fix for transfer and autopay schedules.** Someone you shared only one of the two accounts with could change, skip or delete the schedule. They now need read-write access to both. If you share accounts, check those schedules for changes you did not make.

## v1.11.1

- **Deleting "this and every occurrence after" now ends the schedule.** Its next date no longer creeps years ahead, and dates already pushed forward are corrected the next time you open that account's register or Forecast. Ended schedules are marked **ended** on the Schedules page.

## v1.11.0

- **Several plans, side by side.** Duplicate a plan to a new tab, rename tabs, and compare plans live while you edit or line by line on the Compare tab. See [Compare plans](../plan/compare-plans.md).
- **Plan report and CSV export.** Print a report of one plan, a comparison or every plan, or download a plan (or all plans, with a comparison) as a spreadsheet. See [Plan report and CSV export](../plan/report-and-export.md).
- Your existing plan lines are on a plan called **My plan**.

## v1.10.0

- **New Plan page.** A live worksheet of income, transfers and expenses, each worked out per day, week, bi-week, month, quarter and year, with what is left over or how far you are short. Change an amount or how often it repeats, switch a line off to see the plan without it, or add and delete lines, and every total updates as you type. Balanced can pre-fill it from your active schedules and from bills, paychecks and transfers it finds repeating in your register. See [Plan](../plan/index.md).

## v1.9.31

- **A failed sign-in no longer hints whether an account exists.** Every wrong attempt now takes about the same time.
- Housekeeping for the public release of the source code and the published Docker image.

## v1.9.30

- **Deleting a business.** Deleting a business (entity) used to leave its invoices without an issuer. An invoice that had already been sent could then show your own name instead of the business name when you printed or sent it again, and it no longer appeared under that business. Balanced now refuses to delete a business that has invoices, the same way it does for a customer, and suggests archiving it. A business without invoices can still be deleted. Deleting a project now also clears it from invoice lines that used it. See [Entities, accounts and tax lines](../business/setup.md).

## v1.9.29

- **Autopay bills and split lines.** If an autopay bill (a schedule drafted from another account) was split between categories and you changed its amount because the real bill was different, both account balances changed but the split lines kept the old total. Your budget and Ready to Assign then drifted from the real balance, and the lines could not be fixed. Changing the amount now rescales the split lines in the same proportions, to the cent, so they always add up. Bills already edited this way are not repaired; edit the amount once more to bring the lines back in step. See [Autopay](../schedules/autopay.md).

## v1.9.28

- **Rules and tags.** A rule's **Add tag** name can now be at most 40 characters, like tags made on the Tags page. Before, a longer one could be saved, and then every bank sync or import that matched the rule failed to save the transaction, over and over, so it never reached your register. Balanced now saves such a transaction anyway (without the tag, with a warning) and skips tag names that cannot work. Also, rules remember tags by their name, so deleting a tag or renaming it used to leave the rule creating the old tag again at the next sync. Renaming a tag now renames it in your rules too, and deleting a tag removes the rule actions that add it. See [Conditions and actions](../rules/conditions-and-actions.md).

## v1.9.27

- **Split schedules.** If you changed the amount of a split schedule without changing its split lines, Balanced saved it, and every transaction the schedule posted afterwards had an amount that did not match its split lines. The account balance followed the amount while your budget and reports followed the lines, so part of each payment went missing from category spending. Saving a schedule now refuses amounts and split lines that do not add up, and says how much is left. A schedule that was already saved that way no longer posts by itself: it becomes a reminder until you fix its split lines or amount, and posting one by hand is refused with a message. Transactions that were already posted keep what was posted. **Remind days before** must now be a whole number from 0 to 365. See [Split schedules](../schedules/split-schedules.md).

## v1.9.26

- Importing the same CSV again no longer adds a third copy of two identical purchases (two $5.00 coffees on one day) that you had imported before version 1.9.23. If you already re-imported such a file after updating, one extra copy was added; delete it by hand. See [Duplicates and rules](../import-sync/duplicates-and-rules.md).

## v1.9.25

- An invoice due today is no longer shown as **Overdue** in the evening. Overdue is now decided by the calendar day in your time zone ([Invoices](../business/invoices.md)), so it turns overdue the day after its due date. The Overdue filter and the print page agree.
- Invoice dates that don't exist (such as `2026-02-30`) are refused instead of being saved as another day.

## v1.9.24

- Security: an account's **Warning color** (Accounts > edit an account) is now limited to a plain `#rrggbb` color. Before, anything could be saved there and it was shown to everyone the account is shared with. Any existing account with something else in that field is reset to the default red at the next start; colors picked with the color picker are unaffected. The forecast chart's warning color is also applied in a way the page's content security policy can't block.

## v1.9.23

- **Identical purchases in CSV imports.** Two genuinely identical rows, such as two $5.00 coffees at the same shop on the same day, were both imported the first time. But if you had imported a file taken before the second one posted, a later overlapping file made Balanced think both were already there, and the second purchase was never imported, leaving the account off from the bank by that amount. Balanced now tells repeated rows in a file apart, as it already did for OFX, so the missing one is imported and nothing is added twice. The first import of such an overlapping file after this update adds the purchase that was missed. See [Duplicates and rules](../import-sync/duplicates-and-rules.md).

## v1.9.22

- **Importing into the right account.** If you previewed a file for one account, then switched the **Account** drop-down to another before clicking **Import**, the preview stayed on screen but its duplicate check was for the first account, and the transactions were saved with markers belonging to it. Importing the same file into the first account later then looked as if everything was already there, and importing it into the second added a second copy. Changing the account, the file type or the file now clears the preview so you preview again, and Balanced checks this on the server too. Transactions already imported this way are not changed; if you find them in the wrong account, delete them there and import the file again. See [Import a CSV or OFX file](../import-sync/import-csv-or-ofx.md).

## v1.9.21

- **Changing a login email (security).** People often get their email changed because they no longer control the old mailbox. A **Forgot your password?** link already sent to that old address kept working for up to an hour, so whoever could read it could set a new password and take over the account. Changing a user's email in **Admin > Users** now cancels their pending reset links and signs them out everywhere, so they sign in again with the new address. Changing only the display name does not. See [Manage users](../administering/manage-users.md).

## v1.9.20

- **Administrator sign-up (security).** `ADMIN_EMAIL` used to make whoever signed up with that address an administrator, though sign-up never checks that the address is theirs. It is now only honored while the server has no administrator at all, so it can't be claimed after the administrator changes their email, alongside a directory account, or before the operator has signed up. The account created at start-up from `ADMIN_EMAIL` and `ADMIN_PASSWORD` is unchanged, and it is no longer made an administrator again at every restart if you demoted it on purpose. Two people signing up at the same moment on a new server can no longer both become administrators. If you relied on signing up with `ADMIN_EMAIL` on a server that already has an administrator, set `ADMIN_PASSWORD` too, or tick **Admin** for that person in **Admin > Users**. See [Environment variables](../administering/environment-variables.md).

## v1.9.19

- Security: on a server that is already set up, the first-run restore address now refuses an upload straight away instead of reading the whole file into memory first. Nothing changes for a new, empty install.

## v1.9.18

- **LDAP Test connection checks the search base.** On **Admin > LDAP**, Test connection only checked that the server could be reached and the service account could sign in. A mistake in the search base, easy to make with Active Directory, still showed as a success and then nobody could sign in. It now also looks up the search base and tells you if it is not there. If the service account may not read the base itself, you get a warning instead of a failure, since sign-in can still work. See [LDAP sign-in](../administering/ldap-sign-in.md).

## v1.9.17

- **Reliable reminder and summary emails.** If something went wrong while preparing one person's email, the people after them in the list could miss theirs, and a schedule with a problem could keep blocking the reminders behind it. Each email is now handled on its own and the problem is written to the log. When a mail server was slow or not answering, Balanced could wait for minutes and then start a second round that sent the same reminders again; it now gives up on an unresponsive server after about ten seconds and never runs two rounds at once. See [Auto-enter vs. reminder](../schedules/auto-enter-and-reminders.md).

## v1.9.16

- **Deleting a category into another.** When you deleted a category and chose another one to move its transactions to, the money assigned to the deleted category was thrown away, so the other category looked overspent and Ready to Assign went up although no money had moved. Deleting now works like Clean up categories: assigned amounts move to the other category month by month, along with payee defaults, rules, schedules and dashboard charts. Choosing no category still removes the assigned amounts. Budgets changed by an earlier delete are not restored. See [Category groups and categories](../budget/groups-and-categories.md).

## v1.9.15

- **Category groups.** Creating or moving a category now checks that the group is one of yours, and answers with a clear message otherwise. Before, a category could be put into someone else's group through the API or while managing another person's budget, where it would show that group's name in Clean up categories and hold budget money that appeared nowhere on your Budget page. A category can also no longer be renamed to a blank name. Categories already in the wrong group are not changed; move them into one of yours. See [Category groups and categories](../budget/groups-and-categories.md).

## v1.9.14

- **Deleting payees and tags used by schedules.** A payee that only a schedule used (a new recurring bill that hasn't posted yet, say) could be deleted without a warning, and the schedule then lost its payee. Balanced now refuses, as it does for a payee used by transactions. Deleting a tag now removes it from your schedules too, instead of leaving them to put a tag that no longer exists on every new transaction. If a schedule already has a payee or tag that was deleted earlier, the transactions it posts now leave it out. See [Payees](../payees-tags/payees.md) and [Tags](../payees-tags/tags.md).

## v1.9.13

- **LDAP sign-in when the directory is down.** If the directory server can't be reached, its service account can no longer sign in, or the LDAP search can't work, everyone signing in with LDAP used to be told their username or password was wrong and was made to wait longer after each try. Balanced now says the directory isn't working right now and suggests signing in with your email, logs the cause as an error for the administrator, and doesn't count it as a failed sign-in. A genuinely wrong password gets the usual message. See [LDAP sign-in](../administering/ldap-sign-in.md).

## v1.9.12

- **Rule categories.** A rule's **Set category to** action must now be one of your own categories when you save it. Bank sync checks it too, so a rule pointing at a category that is not yours, or that is not a category at all, no longer puts someone else's category on a transaction or stops that bank transaction from being imported: it is imported without a category instead. A backup you restore is checked the same way. Rules saved earlier are not changed; open one that looks wrong and pick its category again. See [Conditions and actions](../rules/conditions-and-actions.md).

## v1.9.11

- **Payee checks.** Saving a payee now checks that its **Default category** (and transfer account, when set through the API) are yours, with a clear message when they are not. A payee can no longer be renamed to a blank name, which used to leave an empty row on the Payees page and an empty payee on its transactions. Payees saved before this update are not changed. See [Payees](../payees-tags/payees.md).

## v1.9.10

- **Reminders that could not be sent.** An email reminder is now counted as sent only once the mail server has accepted it. Before, a refused message, or having no mail server yet, still used up that occurrence's reminder. A failed send is tried again about once an hour until the due date, and with no mail server set up the reminder goes out as soon as one is. Reminders missed before this update are not re-sent. See [Auto-enter vs. reminder](../schedules/auto-enter-and-reminders.md).

## v1.9.9

- **Repeat every.** A schedule's **Repeat every** number must now be a whole number: up to 3650 days, 520 weeks, 120 months or 100 years. Before, a fraction was quietly rounded down and a huge number made the next date impossible, which stopped an auto-enter schedule without telling you. A schedule that cannot work out its next date is now switched off and logged. See [Repeat options](../schedules/repeat-options.md).

## v1.9.8

- **Changed amounts in reminders.** After changing an upcoming scheduled row in the register with **This and every occurrence after** (or **This and the next N**), the email reminder and the Schedules table now show the new amount instead of the old one. Nothing is sent for a next occurrence you deleted. See [Upcoming scheduled rows](../register/upcoming-scheduled-rows.md).

## v1.9.7

- **Sharing after an account is deleted.** Deleting an account now removes its shares. Before, a share on the only account you had shared stayed in place, so that person could still manage your categories, payees, rules and budget with no account left to turn it off. Left-over shares are cleaned up when the server starts. Schedules that transfer to, or pay automatically from, a deleted account are switched off for you to review. See [Share an account](../accounts/share-an-account.md).

## v1.9.6

- **OFX/QFX files without transaction ids.** Importing the same bank file twice no longer adds everything twice when the bank left the transaction id (FITID) out: a transaction is now recognized by its account, date, amount and payee. Two identical purchases on one day are both kept. Because earlier copies were saved without ids, the first re-import after updating adds that file's transactions once more; delete the extra copy. See [Duplicates and rules](../import-sync/duplicates-and-rules.md).

## v1.9.5

- **Editing the next N occurrences.** N must now be a whole number from 1 to 1000. A very large or fractional number used to be accepted and could make the server stop responding; it is now refused with a clear message. See [Edit one occurrence](../schedules/edit-one-occurrence.md).

## v1.9.4

- **Month-end bank transactions.** Spending by Category, Income vs Expense and the dashboard totals now count bank-synced transactions made on the last day of the range, so month-end numbers match the register and the Budget page. New bank-synced transactions are dated by the day they happened in your time zone. To fix the dates of ones synced earlier, an administrator can run `normalizeSyncedDates.js` ([Command-line tools](../administering/command-line-tools.md)).

## v1.9.3

- **Forecast with bills posted early.** An entry you posted ahead of its date, or entered with a later date, now changes the Forecast chart on its own date instead of lowering the whole line from today, so the low point and the low-balance warning show on the right day. See [The Forecast chart](../register/forecast-chart.md).

## v1.9.2

- **Stripe sync overlaps.** Clicking **Sync now** while a Stripe sync is already running (or two syncs starting together) no longer imports entries twice or adds a second bank deposit for a payout. Duplicates created before this update are not removed; delete the extra copies from the Stripe account register. See [Stripe](../business/stripe.md).

## v1.9.1

- **Stripe payout accounts.** The payout account can no longer be the same as your Stripe account, even when you change only one of them. If the payout account is force-deleted, the connection clears it and shows "The payout account no longer exists" until you choose another one, instead of adding entries to a missing account. See [Stripe](../business/stripe.md).

## v1.9.0

- **Restore a whole server from the browser.** On a brand-new install, click **Restore from a backup** on the welcome or Sign up page, choose your backup file, type your recovery passphrase, and you're done: your session secret and all your data come back, and you sign in with your existing account. No commands, no scripts. **Admin > Backups** asks for the passphrase the same way when a backup needs it. See [Restore onto a new server](../administering/backup-and-restore.md#restore-onto-a-new-server).

## v1.8.0

- **Disaster recovery.** Set a recovery passphrase under **Admin > Backups > Disaster recovery** and every site backup carries your session secret, locked with it. After losing the server, a brand-new machine can get the secret back from any backup file with `scripts/recoverSecret.js` and the passphrase, then restore normally. Write the passphrase down away from the server: it isn't stored and can't be recovered. Run a backup after setting it; older backups don't carry the secret. See [Disaster recovery passphrase](../administering/backup-and-restore.md#disaster-recovery-passphrase) and [Restore onto a new server](../administering/backup-and-restore.md#restore-onto-a-new-server).

## v1.7.3

- Restoring a backup onto a server with a different session secret used to look successful while the registers stayed empty. It is now refused, your existing data is kept, and the message tells you to put the original secret in place first. See [Restore onto a new server](../administering/backup-and-restore.md#restore-onto-a-new-server), which now includes the commands and a note that `docker compose down -v` deletes the secret.
- After a site restore, the restored people's encrypted data is readable straight away instead of after about a minute.

## v1.6.5

- A category on a transaction in an **off-budget** account (a loan, a home, an investment) no longer changes **Ready to Assign** or any envelope. The transaction keeps its category; the budget just ignores it, since no money left your budget accounts. See [Reading the budget](../budget/read-the-budget.md#what-does-and-doesnt-count). If your Ready to Assign changes after updating, this is why.
- The [Spending report](../reports/spending-by-category.md), the dashboard spending widgets and the weekly summary email now count only on-budget accounts, so they agree with the budget.

## v1.6.4

- A saved mail or LDAP password is now only used for the server it was saved with. If you change the host, port, TLS setting or username of a mail server (**My Account > Mail Server** or **Admin > Mail Server**), or the server address or bind DN on **Admin > LDAP**, type the password again before you save or test. See [Your mail server](../account/mail-server.md) and [LDAP sign-in](../administering/ldap-sign-in.md).
- A mail server saved in Balanced that isn't encrypted from the start must offer STARTTLS before the login is sent (port 25 is exempt). A relay on your own network that only speaks plain SMTP needs `ALLOW_PRIVATE_OUTBOUND=true` ([Environment variables](../administering/environment-variables.md)).

## v1.6.3

- The budget API and pages now refuse a month that doesn't exist (such as `2026-13` or `2026-00`) instead of saving an amount in it that no month page could show. If an API script or a mistyped address already did that, administrators can find and remove those amounts with `fixBadBudgetMonths.js` ([Command-line tools](../administering/command-line-tools.md)).

## v1.6.2

- For API users: the report endpoints now refuse out-of-range values with a `400` instead of running a very slow query: `months` on net worth must be 1 to 120, `pastAmount` and `futureAmount` on the forecast 1 to 1000, and `from`/`to` must be real dates. See [API access](../account/api-access.md).
- The net worth report reads your transactions once instead of once per month.

## v1.5.25

- Restoring a personal backup now checks the whole file first: every record must be yours and must not link to anyone else's accounts or bank connections, or nothing is restored. See [Back up and restore your data](../account/backups.md).
- If a restore fails part-way, your existing data is put back as it was instead of being left half-replaced. This applies to site restores too ([Backup and restore](../administering/backup-and-restore.md#restore)).

## v1.5.23

- Home and vehicle registers now show the value on each row. A value of 100 followed by 98 used to read 100, then -2; it now reads 100, then 98. The estimated value and net worth use the latest entry, as before. See [Home and vehicle accounts](../accounts/home-and-vehicle.md#record-a-new-value).

## v1.5.22

- Clearer steps for keeping backups on a NAS or USB drive: mount the disk at `/app/backups` itself, mount it on the host before Balanced starts, and let the container user (uid 999) write to it. The Check location error messages are explained in [Backup and restore](../administering/backup-and-restore.md#if-check-location-fails) and [Troubleshooting](troubleshooting.md#server-and-data). If you used to type a destination, see [Upgrading from a version before 1.5.15](../administering/backup-and-restore.md#upgrading-from-a-version-before-1515).

## v1.5.21

- **For administrators: the `TRUST_PROXY` default changed.** Balanced used to believe any `X-Forwarded-For` header, so someone reaching it directly could fake a new address on every request and get around the sign-in, sign-up, password-reset and Help form limits. By default it now believes the header only from a proxy on the same machine, your local network or the Docker network, so the usual reverse-proxy setup keeps working untouched. **If your proxy or CDN reaches Balanced from a public address, set `TRUST_PROXY` to the number of proxies (usually `1`)**; otherwise every visitor shares one address for the limits and the session cookie loses its Secure flag over HTTPS. `TRUST_PROXY=true` restores the old behavior. See [Reverse proxy and HTTPS](../administering/reverse-proxy-and-https.md).
- The Help and Leave a comment forms use the app's standard rate limiter (5 sends per 15 minutes per address).

## v1.5.20

- **Large registers stay fast.** Adding or editing a transaction, posting a transfer, or an automatic schedule posting no longer reads the whole account each time to place the row in manual order. The first start after updating adds a database index, which can take a moment on a large register.
- **A row you dragged stays where you put it** when you edit it without changing its date. Changing the date still moves it. See [Reorder by dragging](../register/filter-and-sort.md#reorder-by-dragging).

## v1.5.19

- **Invoices can't be overpaid by payments recorded at the same moment.** Recording a payment twice at nearly the same time (a double click, two browser tabs) used to take an invoice past its total. The second one is now refused as more than the balance due. Voiding or editing an invoice at the instant a payment is recorded asks you to reload and try again, and one deposit can no longer be matched in full to two invoices at once. Invoices that are already overpaid are not changed; remove the extra payment. See [Payments](../business/payments.md).

## v1.5.18

- Saving the Stripe connection form with **Create a new account for it** no longer leaves an empty account behind when the form is rejected (for example because a chosen category no longer exists). The account is created only once everything is accepted. Empty accounts left by earlier attempts are not removed; delete them on the Accounts page. See [Stripe](../business/stripe.md).

## v1.5.17

- A transaction can only become **reconciled** through [Reconcile](../register/reconcile.md). Adding or editing one with the reconciled status set directly (possible through the API, not the register) is now refused, because it left the account's reconcile balance out of step. If a reconcile finishes while you are editing a transaction, saving asks you to reload instead of overwriting it.

## v1.5.16

- **Bank sync no longer imports a transaction twice** when two syncs overlap (Sync All clicked twice, a sync right after a restart, or an account's sync button while a full sync runs). Only one sync per connection runs at a time; a second click says a sync is already running. See [Bank sync](../import-sync/bank-sync-simplefin.md#what-syncs).
- **A bank account can be linked to only one of your accounts.** Linking one that is already linked, or re-pointing a linked account to a different bank account, is refused until you unlink first. Transactions already imported twice are not removed; delete them in the register. See [Link accounts](../import-sync/bank-sync-simplefin.md#link-accounts).
- Administrators see a banner if two accounts were already linked to the same bank account. See [Troubleshooting](troubleshooting.md#server-and-data).

## v1.5.15

- Backups are always saved to `/app/backups`, and the **Destination path** box is gone from **Admin > Backups** and **My Account > Backups**. To back up to a NAS or another disk, mount it at `/app/backups` in `docker-compose.yml`. This fixes backups that reported success while saving to a different folder than the one typed in. See [Backup and restore](../administering/backup-and-restore.md#backup-location).
- **Upgrade:** if you had typed a destination, your backups may have been going to `/app/backups` instead of your folder. Mount your folder at `/app/backups`, then use **Check location**. See [Upgrading from a version before 1.5.15](../administering/backup-and-restore.md#upgrading-from-a-version-before-1515).

## v1.5.13

- The **Budget** page, assigning money and **Copy last month** are faster, especially with many categories or years of history. Nothing else changes. The first start after updating adds a database index, which can take a moment on a large register.

## v1.5.12

- Administrators see a banner when duplicate scheduled transactions stop the protection against posting a schedule twice from switching on, with the command that fixes it. See [Troubleshooting](troubleshooting.md#server-and-data).

## v1.5.10

- **Post transaction > Today** now uses your own date. Posting in the evening no longer dates the transaction tomorrow (and, at the end of a month, no longer counts it in next month's budget). If you posted such a transaction before, edit its date. See [Edit, skip or post one occurrence](../schedules/edit-one-occurrence.md).

## v1.5.9

- Transfers are more reliable: if saving one side of a transfer fails, the other side is no longer left behind, and converting a transaction to a transfer can no longer lose the original if something goes wrong.

## v1.5.8

- Security: categories, payees and tags you pick on a transaction, schedule or budget are now checked to be yours. Nothing changes in normal use.

## v1.5.7

- A reconciled transaction can no longer have its amount or date changed, be moved to another account, or be deleted until you unreconcile it (click its 🔒). That keeps the next reconcile in step with your statement. Notes, payee and category can still be edited. See [Reconcile an account](../register/reconcile.md#unreconcile).

## v1.5.6

- Reconciling is safer: clicking **Finish** twice, or unreconciling the same transaction from two tabs, can no longer apply it twice. If the account was just reconciled elsewhere you see a message asking you to reload. See [Reconcile an account](../register/reconcile.md).

## v1.5.5

- Importing is safer: a row with a bad date, amount or category is skipped with a message instead of stopping the whole import, rows you already imported are skipped if you send the same file again, and a single import is limited to 5,000 rows. See [Duplicates and rules during import](../import-sync/duplicates-and-rules.md).

## v1.5.4

- Mail server addresses (**My Account > Mail Server** and **Admin > Mail Server**) must now point at a public host. A mail server on your own network is refused unless an administrator sets `ALLOW_PRIVATE_OUTBOUND=true` (see [Environment variables](../administering/environment-variables.md)). A server set with `SMTP_HOST` is not affected.

## v1.5.3

- Backup destinations must now be the backups folder or a folder inside it, and **Keep this many backups** is limited to 100. If you saved a destination elsewhere, it is ignored and the default folder is used until you change it. See [Backup and restore](../administering/backup-and-restore.md#upgrading-from-a-version-before-1515).

## v1.5.0

- You can leave a comment from the **Help** page. It goes to the team without opening a ticket. See [Contact support](contact-support.md#leave-a-comment).

## v1.4.0

- Administrators can add users from **Admin > Users** with the new **Add user** button (not shown while LDAP sign-in is on). It works even when public sign-up is off. See [Manage users](../administering/manage-users.md#add-a-user).

## v1.3.7

- **Verify the directory's certificate (ldaps://)** is now a checkbox on **Admin > LDAP**, so you no longer need an environment variable to turn the check off for a self-signed directory. It takes effect at the next login. A login that fails on the certificate now says so. See [LDAP sign-in](../administering/ldap-sign-in.md).

## v1.3.6

- The Help form, the demo start button and the TLS settings forms now carry a security token like the rest of the app. If one of those pages was open for a long time you may see "Your session expired or this page was open too long" on submit; reload and try again.
- More checks on what you can save: rules, budget amounts, mail server and sign-in settings, the notification email and imported bank files, and changes to existing items follow the same limits as new ones. See [Input limits and error messages](input-limits.md).

## v1.3.5

- Security updates to the libraries Balanced is built on: email sending, CSV reading and the scheduler moved to newer major versions, and a critical flaw in a library that decides which proxy addresses to trust is fixed. After updating, send a test email and run a CSV import. See [Updates](../administering/updates.md).

## v1.3.4

- Names, notes, emails and display names you type are now escaped everywhere they are shown, in the app and in emails, so text containing HTML can't change a page.
- Exported spreadsheets show text that starts with `=`, `+`, `-` or `@` as text instead of running it as a formula.
- For administrators: bank sync (SimpleFIN) only talks to public `https` addresses (`ALLOW_PRIVATE_OUTBOUND` for a bridge on your own network, see [Environment variables](../administering/environment-variables.md)); a new session id is issued at every sign-in; Security notes has an OWASP Top 10 table.

## v1.3.3

- Everything you save is now checked on the server, not only in the form: email format, password length, name and note lengths, whole-number amounts and real dates. A value that doesn't fit is refused with a short message. See [Input limits and error messages](input-limits.md).

## v1.3.2

- **Sign out other devices** in [My Account > General](../account/general.md#sign-out-everywhere) ends your sessions everywhere else.
- Administrators can sign a user out of every session from **Admin > Users** ([Manage users](../administering/manage-users.md#sign-someone-out-everywhere)). Setting a password, finishing an email reset and changing someone's admin access do it automatically.

## v1.3.1

- After 5 wrong passwords for the same email or LDAP username, each further wrong password makes the next try wait longer (30 seconds up to 15 minutes). See [Signing in](../getting-started/signing-in.md).

## v1.3.0

- Scheduled items that are **due** now always show in the register, marked **Due**, without expanding the list ([Upcoming scheduled rows](../register/upcoming-scheduled-rows.md)).
- Automatic posting honors edits and skips of single occurrences and catches up missed ones ([How schedules work](../schedules/how-schedules-work.md)).
- A payee's **Default category** fills an empty category box in the register; merging or deleting categories also updates schedules, Stripe defaults and invoice lines.
- For administrators: a unique session secret per install, verified LDAP certificates (`LDAP_TLS_INSECURE`), `DISABLE_SIGNUP`, Admin > Settings kept in a volume, `CURRENCY_SYMBOL` applied on screens, update-check intervals up to 168 hours and rotating logs.
- **Fixed:** Suggest from rules fills in the category name.

## v1.2.3

- The footer's **What's new** and **Follow us on X** links are now small oval tags.
- The Discord link was removed.

## v1.2.2

- Balanced Waypoints moves to version 1.x.
- An **X** button in the footer (set `X_URL` to change it or empty to hide it).

## v0.27.1

- **Fixed:** links in emails now work. They include the port, and you can set the address people use: administrators under **Admin > Settings > Email link address**, each person under **My Account > Email notifications > Link address in emails**. Behind a reverse proxy you can also set `APP_BASE_URL`.
- Notification emails (schedule reminders, weekly summary, backup alerts) now fall back to the **site mail server** when you haven't set up your own.
- **New:** enter a [transfer *from* another account](../register/transfers.md), not just to one, from the register's full form, including future-dated ones.
- **New:** **Send test weekly summary** on **My Account > Email notifications**.

## v0.27.0

- **Business mode:** entities, tax lines, [projects](../business/projects.md), [customers and invoices](../business/invoices.md), [Stripe sync](../business/stripe.md) and [business reports](../business/reports.md). See [Business mode](../business/index.md) and [what isn't included yet](../business/limits.md).
- Rules can **Set project to**; schedules can now be split into categories ([Split schedules](../schedules/split-schedules.md)) and carry a project.

## v0.26.0

- **Forgot your password?** on the login page, with a one-time emailed link; **Admin > Mail Server** with a test button; administrators can generate a link under **Admin > Users**. See [Signing in and out](../getting-started/signing-in.md).
- **Download my data**: a readable JSON copy of everything you own. See [Export your data](../import-sync/export-your-data.md).
- Each person's data is now encrypted under a **key of their own**. Upgrading needs no action; an optional script finishes the conversion ([Data encryption](../administering/data-encryption.md)).
- **Fixed:** deleting a user now deletes all of their data.
- Optional `SETTINGS_IN_DATABASE` and `TRUST_PROXY` settings for administrators.

## v0.25.0b

- **Timezone setting** on **My Account > General**, plus an instance default under **Admin > Settings**.
- **Fixed:** reconcile now includes transactions dated on the statement date.

## v0.24.0b

- **Forecast chart maximum** per account ([The Forecast chart](../register/forecast-chart.md)).
- **One-time schedules** can be created from the Schedules page ([One-time schedules](../schedules/one-time-schedules.md)).

## v0.23.0b

- **Apply rules** to existing transactions, with a preview and per-row approval ([Apply rules](../register/apply-rules.md)), and **Run rules now** on the Rules page.
- Future-dated entries become **one-off scheduled transactions** that post on their date ([Future-dated entries](../register/future-dated-entries.md)).

## v0.22.x

- Drag to **resize register columns**; widths follow you across devices; sticky register header ([Table settings](../register/table-settings.md)).
- **Tags on scheduled transactions**; the Docker image now runs on **Raspberry Pi 4 and 5** (arm64); fixes for plain-HTTP installs rendering unstyled and for CSV files with "Posting Date" / "Effective Date" columns.

Older releases are listed on the project's GitHub releases page.
