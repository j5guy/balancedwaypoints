---
title: Troubleshooting
summary: Symptoms and fixes for sign-in, budgeting, importing, email, backups and server problems.
order: 141
---

# Troubleshooting

**A save is refused with a message like "Notes must be 2000 characters or fewer".** The server checks every field's length, format and range, not only the form. See [Input limits and error messages](input-limits.md).

## Signing in and access


**"Too many failed sign-in attempts. Try again in …".** After 5 wrong passwords for the same email or username, each further wrong password makes the next try wait longer (30 seconds, then 1, 2, 4 and 8 minutes, never more than 15). Wait the time shown; trying earlier doesn't lengthen it. The count clears when you sign in correctly, finish a password reset (an administrator can also set a new password under **Admin > Users**), or go an hour without a failed attempt.

**"Too many requests".** Login attempts are also limited to 10 per 15 minutes per IP address, sign-ups to 10 per hour, password-reset requests to 5 per hour. Wait and try again. If everyone is blocked at once, the server sees all visitors as one address; see [Reverse proxy and HTTPS](../administering/reverse-proxy-and-https.md).

**I was signed out.** Sessions last 12 hours since last use and live in server memory, so a restart or update signs everyone out. Your sessions also end at once when your password is reset, when an administrator changes your admin access or clicks **Sign Out All Sessions** on your account, or when you click **Sign out other devices** on another browser. Log in again.

**"Invalid or missing CSRF token" or "Your session expired or this page was open too long".** The form-protection cookie was blocked or the page was open too long. This covers the Help form, the demo start button and the TLS settings forms too. Reload the page and try again; behind a proxy, make sure cookies aren't stripped or cached.

**I forgot my password and no email arrives.** The server may have no mail server. Ask an administrator for a one-time link (**Admin > Users > Edit > Generate Link**). See [Signing in and out](../getting-started/signing-in.md).

**An LDAP user can't reset a password.** It lives in the directory. See [Sign in with LDAP](../administering/ldap-sign-in.md).

## The page looks wrong

**No styling, nothing works.** The server is told to upgrade requests to HTTPS (`WEB_PROTOCOL: https`) but you opened it over plain HTTP. Use HTTPS, or set `WEB_PROTOCOL` back to `http`.

**Everything is tiny or cramped.** Balanced is built for a desktop browser.

## Budget and register

**After restoring a backup onto a new server, Budget, Accounts and Rules show data but the registers are empty.** The install has a different session secret from the one that made the backup, so the encrypted fields (payee names, notes) can't be opened. From version 1.7.3 the restore is refused with "it was made with a different session secret"; on an older version it appears to succeed. Get the original secret back and restore again (with your recovery passphrase, the **Restore from a backup** page, or Restore on **Admin > Backups**, takes it out of the backup file for you): see [Restore onto a new server](../administering/backup-and-restore.md#restore-onto-a-new-server). `docker compose down -v` deletes the secrets volume, so repeat the step after each one.

**Ready to Assign doesn't match my bank.** Only on-budget accounts count; check each account's **On budget** setting and starting balance. Transfers to an off-budget account lower Ready to Assign. See [Reading the budget](../budget/read-the-budget.md).

**A category shows red (negative) but I didn't overspend.** Earlier months carry forward. Filter the register by that category to find the cause.

**A transaction I just entered isn't in the register.** If its date is after today it was saved as a one-time scheduled item and appears in the upcoming rows instead. See [Future-dated entries](../register/future-dated-entries.md). Check your timezone under **My Account > General** if "today" is wrong.

**A new category was created in the wrong group.** The quick-add row creates unknown categories in your first group. Create categories on the Budget page first.

**I can't delete an account, payee, category or group.** Accounts and payees with transactions can't be deleted (close an account instead; for a category choose where to move its transactions). A category group must be empty. See [Edit, close and delete an account](../accounts/edit-close-delete.md).

**Reconcile won't finish.** The difference must be exactly $0.00. See [Reconcile an account](../register/reconcile.md#if-it-doesnt-balance).

**A transaction shows in both accounts.** That's a transfer: two linked entries. See [Transfers](../register/transfers.md).

**The register balance doesn't match my bank.** Check the account's **Starting balance**, look for pending items and run a [reconcile](../register/reconcile.md).

## Schedules

**My schedule didn't post.** Posting happens only for schedules with **Auto-enter** ticked, once a day just after midnight server time (and at start-up), catching up any missed occurrences. Reminder-only schedules never post by themselves. See [How schedules work](../schedules/how-schedules-work.md).

**A monthly schedule drifted to the 2nd or 3rd.** Before version 1.11.4, "Every 1 month" rolled past short months. Set the **Next date** back to the day you want. See [Repeat options](../schedules/repeat-options.md).

**No reminder email.** Email is sent only if the schedule's email box is ticked, you have a notification address and there's a mail server (yours or the site's). See [Auto-enter vs. reminder](../schedules/auto-enter-and-reminders.md).

## Importing and bank sync

**"No usable rows found".** No date or amount column was recognized; see [File formats](../import-sync/file-formats.md).

**All amounts have the wrong sign.** Your bank exports spending as positive. Edit the file, or use OFX/QFX.

**An amount is 100 times too big.** Your file uses a decimal comma (`12,50`). Convert it to a decimal point.

**"File is too large".** Bank files are limited to 10 MB; restore uploads to 250 MB. Export a shorter range.

**Import says everything is a duplicate.** You've imported it before. See [Duplicates](../import-sync/duplicates-and-rules.md).

**A bank sync shows an error or warning.** Hover the status on **My Account > Bank Sync**. A "not returned by SimpleFIN" warning means the bank no longer lists that account. Generate a new setup token if the connection was removed. See [Bank sync](../import-sync/bank-sync-simplefin.md).

## Email

**Links in emails go to `localhost` or the wrong port.** Set the address under **Admin > Settings > Email link address**, or `APP_BASE_URL`. See [Email and password resets](../administering/email-and-password-resets.md).

**Test says the mail server rejected the message.** Check host, port, TLS, and use an app password with providers such as Gmail.

## Server and data

**The app won't start / keeps restarting.** Run `docker compose logs app`. A MongoDB connection failure ends the process. Check the `mongo*` variables and that the `mongo` container is healthy.

**MongoDB crashes with "Illegal instruction" on a Raspberry Pi.** Pin MongoDB to `4.4.18`. See [Raspberry Pi](../administering/raspberry-pi.md).

**After an update HTTPS, log export or metrics reset.** `/app/.data` wasn't persisted. See [Persistent storage](../administering/persistent-storage.md#where-the-admin-settings-are-stored).

**"Cannot decrypt" errors, or notes and payee names missing after a restore or move.** The session secret changed. Put the original `.secrets/session-secret` (or `sessionSecret`) back. See [Data encryption](../administering/data-encryption.md).

**The LDAP admin page won't load.** Run `clearLdapBindPassword.js`; see [Command-line tools](../administering/command-line-tools.md).

**A backup failed.** The message on **Admin > Backups > Recent runs** says why (usually `/app/backups` isn't mounted or isn't writable). Use **Check location**. Backups always go to `/app/backups`; to send them elsewhere, change the mount in `docker-compose.yml` ([Backup and restore](../administering/backup-and-restore.md#backup-location)).

**Backups show Success but never reach my backup folder.** Balanced only writes to `/app/backups` inside the container. If your folder is mounted anywhere else (such as `/backups` or `/app/backups/nas`) from a version before 1.5.15, mount it at `/app/backups` instead. See [Upgrading from a version before 1.5.15](../administering/backup-and-restore.md#upgrading-from-a-version-before-1515).

**Check location says `"/app/backups" isn't writable (EIO)` (or `EACCES`, `EROFS`).** The container can't write to the folder you mounted. Work through these on the host, using your own path in place of `/mnt/budgetbackup`:

1. Check that the drive or share is actually mounted: `findmnt /mnt/budgetbackup`. No output means you're looking at an empty folder on the system disk, not the drive.
2. Write a test file there as root, then as the container's user (uid 999; `docker compose exec app id app` shows it):

   ```bash
   sudo touch /mnt/budgetbackup/test && sudo rm /mnt/budgetbackup/test
   sudo -u '#999' touch /mnt/budgetbackup/test && sudo rm /mnt/budgetbackup/test
   ```

   If the first fails with "Input/output error", the problem is the disk or share, not Balanced: check the cable or network, `sudo dmesg | tail`, and remount it. If only the second fails, fix the ownership: `sudo chown -R 999:999 /mnt/budgetbackup`, or on a network share the owner or mount options (for example `uid=999,gid=999` for SMB/CIFS). If either fails with "Read-only file system", mount it read-write.
3. After remounting a network share or USB drive, recreate the app container so it picks up the new mount: `docker compose up -d --force-recreate app`.
4. Click **Check location** again. It should say "Location is available and writable."

**The app keeps restarting after I mounted a backup folder.** At start-up the container sets the owner of `/app/backups` with `chown`, and stops if that fails. `docker compose logs app` shows a `chown` error such as "Operation not permitted" or "Read-only file system". Make the folder owned by uid 999 on the host or share (see the entry above) and mount it read-write.

**A red "Needs attention" banner about duplicate scheduled transactions (administrators only).** Your data has a schedule occurrence posted more than once, so the safeguard against it can't switch on. Run `docker compose exec app node scripts/dedupeScheduledTransactions.js` (it only lists what it would remove), check the list, run it again with `--apply`, then restart. See [Command-line tools](../administering/command-line-tools.md).

**A red "Needs attention" banner about two accounts linked to the same bank account (administrators only).** Two of your accounts were linked to one SimpleFIN bank account (possible before v1.5.16), so every sync imported each transaction into both and the safeguard against it can't switch on. The banner names the accounts. Unlink one of each pair (the 🔌 button on the Accounts page), delete the rows it imported twice in the register, then restart. See [Bank sync](../import-sync/bank-sync-simplefin.md).

**TLS upload fails.** The certificate and key must be a matching PEM pair, each under 64 KB.

## Still stuck?

[Contact support](contact-support.md).
