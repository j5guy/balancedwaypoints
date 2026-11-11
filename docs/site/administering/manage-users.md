---
title: Manage users
summary: List users, add a user, grant admin, edit details, set a password, generate a reset link and delete a user.
order: 136
---

# Manage users

Open **Admin > Users**. The table lists every account with **Email**, **Name**, an **Admin** checkbox, **Last login** and the buttons **Edit** and **Delete**.

## Make someone an administrator

Tick or untick the **Admin** checkbox. It saves immediately. You can't remove your own admin access ("You can't remove your own admin access"), so keep at least one other admin before leaving.

## Edit a user

Click **Edit**. In **Edit user** you can change the **Email** and **Display name** and click **Save** (or **Cancel**). The email must be valid and not used by another account. Changing the email ends the account's pending password reset links and signs the person out everywhere (so a link already mailed to the old address can't be used); changing only the display name does not. You stay signed in when you change your own. For an LDAP account a note warns that logging in again with a real mail and name set in the directory will overwrite what you save here.

## Set a password directly

In **Edit user**, under **Reset password**, enter and confirm a **New password** (8 to 128 characters) and click **Set Password**, then confirm. "Sets this account's password directly — they aren't notified, and nothing here requires knowing the old one." Not available for LDAP accounts, whose password lives in the directory.

## Or send a reset link

Click **Generate Link**. It creates a one-time link valid for **one hour** and shows it under **Link**; copy it and send it to the person. They choose their own password, so you never see it. Making a new link cancels the previous one. The link uses the address configured for that person's emails ([Admin settings](admin-settings.md#email-link-address)). See [Email and password resets](email-and-password-resets.md).

## Sign someone out everywhere

In **Edit user**, under **Sign out everywhere**, click **Sign Out All Sessions** and confirm. Every open session for that account, on every browser and device, ends and goes to the login page on its next use. The person can log in again straight away, so use this together with **Set Password** or a reset link if the account may be compromised. It works for LDAP accounts too. Setting a password, finishing a reset and changing someone's admin access end their sessions in the same way. Deleting a user ends their sessions as well.

## Delete a user

Click **Delete** and confirm. This removes the login **and everything that person owns**: accounts, transactions, budgets, payees, tags, rules, schedules, bank connections, Business data, shares and their backup history. Accounts they had shared **with others** disappear for those people too, and shares they had received are removed. You can't delete yourself.

Their personal backup **files** on disk are left alone (so you can still restore from one), and their encryption key is discarded, so data that lingers in old database backups stays unreadable once the user is gone.

:::warning Deleting is final
There is no undo. Download or back up first if there's any doubt. See [Backup and restore](backup-and-restore.md).
:::

## Add a user

Click **Add user** at the top of the page. Enter an **Email**, an optional **Display name**, a **Password** (8 to 128 characters, entered twice) and tick **Administrator** if they should be one, then click **Create**. This works even when public sign-up is turned off. The person isn't notified, so pass the password on yourself; they can change it from My Account after signing in.

The button isn't shown while [LDAP sign-in](ldap-sign-in.md) is enabled, because accounts are created automatically at first login.

## Other ways to create users

People can also sign up themselves at `/auth/signup` (unless it's turned off), or be created with `node scripts/createUser.js` ([Command-line tools](command-line-tools.md)).
