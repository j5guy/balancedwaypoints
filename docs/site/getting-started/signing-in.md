---
title: Signing in and out
summary: Sign up, log in with email or LDAP, reset a forgotten password and understand how long you stay signed in.
order: 13
---

# Signing in and out

## Sign up

1. Open your Balanced address and click **Get started** (or go to `/auth/signup`).
2. Enter your **Name** (optional; if you leave it blank, the part of your email before the `@` is used), your **Email** and a **Password**. The password needs **8 to 128 characters**.
3. Click **Create account**. You are signed in straight away.

Signing up is open by default on a self-hosted server: anyone who can reach the address can create their own separate account. An administrator can close it with `DISABLE_SIGNUP: "true"` (then only the first account can sign up; others are created by an administrator or LDAP). The first account on a new server, and any account that signs up with the administrator's configured email (`ADMIN_EMAIL`), becomes an administrator. See [First steps after installing](../administering/first-steps.md).

If you see **An account with that email already exists**, log in instead or use a different email. Sign-ups are limited to 10 per hour per address.

## Log in

1. Click **Log in** in the menu.
2. Enter your **Email** and **Password** and click **Log in**.

After logging in you land on the page you chose under [My Account > General](../account/general.md) (Budget by default). If you were sent to the login page by a link, you return to that page afterward.

Too many wrong attempts slow the form down. Each address can try 10 times per 15 minutes, and each account name gets 5 wrong passwords free. After that, every further wrong password makes you wait longer before the next try: 30 seconds, then 1, 2, 4 and 8 minutes, and never more than 15 minutes. While you wait, the page says **Too many failed sign-in attempts. Try again in …**, and trying again during the wait doesn't make it longer. A correct password, or finishing a [password reset](../administering/email-and-password-resets.md), clears the count, and so does an hour without a failed attempt. This applies the same way to LDAP logins.

### Log in with LDAP

If your administrator turned on LDAP, the login page shows the **Log in with LDAP** form (**Username** and **Password**) first, with a link to **Log in with email instead**. Use the link at the bottom to switch between the two. The first time you log in with LDAP, Balanced creates your account automatically. See [Sign in with LDAP](../administering/ldap-sign-in.md).

## Forgot your password?

1. On the login page click **Forgot your password?**.
2. Enter your **Email** and click **Send reset link**.
3. Open the email and click the link. It works **once** and expires after **one hour**.
4. Enter and confirm a **New password** (8 to 128 characters) and click **Set password**, then **Log in**.

The page always shows the same confirmation whether or not the address has an account. A link is only sent if the server has a way to send email (an administrator set up **Admin > Mail Server**, or you set up your own server under **My Account > Mail Server**) and the account is a local one. If nothing arrives, ask your administrator to generate a one-time link for you (see [Manage users](../administering/manage-users.md)). You can ask for a new link at most once every two minutes. LDAP accounts keep their password in the directory, so reset it there.

:::tip Link says "expired or already used"
Click **Ask for a new one**. A new link cancels any older one.
:::

## How long you stay signed in

A session lasts **12 hours** and is extended each time you use Balanced, so it ends after 12 hours with no activity. Sessions are kept in the server's memory, so restarting or updating the server signs everyone out; just log in again.

A session also ends right away, on every browser and device, when your password is reset (by an administrator or with an email link), when an administrator changes your admin access or signs you out, and when you click **Sign out other devices** under [My Account > General](../account/general.md#sign-out-everywhere). You then see the login page the next time you use that browser.

## Log out

Click **Log out** at the right end of the menu.

## The license screen

On a self-hosted server with no active license, every page (including the login page) redirects to **License** until an administrator activates a key. Regular users can't do anything about it; tell your administrator. See [License](../administering/license.md).
