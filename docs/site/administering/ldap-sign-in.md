---
title: Sign in with LDAP
summary: Let people log in with an Active Directory or OpenLDAP account alongside local accounts.
order: 137
---

# Sign in with LDAP

LDAP login is **in addition to** local accounts: nobody's local login stops working when you turn it on.

## Configure

Open **Admin > LDAP**.

| Field | Example |
|---|---|
| **Enable LDAP login** | Tick to turn it on |
| **Server URL** | `ldap://dc.example.com:389` or `ldaps://dc.example.com:636` |
| **Bind DN** | The service account used to look users up, e.g. `CN=svc-balanced,OU=Service,DC=example,DC=com` |
| **Bind password** | That account's password. Stored encrypted. Leave blank later to keep the saved one, as long as the **Server URL** and **Bind DN** are unchanged; if you change either, type the password again ("Enter the bind password again..."). |
| **Search base** | Where to look, e.g. `OU=Users,DC=example,DC=com` |
| **Search filter** | Must contain `{{username}}`, e.g. `(sAMAccountName={{username}})` for Active Directory or `(uid={{username}})` for OpenLDAP |
| **Verify the directory's certificate (ldaps://)** | On by default. Untick it only for a directory with a self-signed certificate you can't install on this server. Takes effect on the next login. Only matters for `ldaps://` addresses |

Click **Save**. **Test connection** checks that the server is reachable, the service account's bind works and the **Search base** exists, so a typo in it shows up here (it doesn't test a particular user's login). A ⚠ warning means the service account signed in but may not read the search base entry itself; sign-in can still work, so try a real one; you can test before saving. **Disable & clear** removes the saved configuration.

When enabled, the login page shows the **Log in with LDAP** form (**Username**, **Password**) with a link to switch to email login.

You can also configure LDAP with the `LDAP_*` variables in the compose file. Once settings are **saved on the Admin > LDAP page they win** over the variables. Clearing them with **Disable & clear** makes the variables apply again.

## How a login works

1. Balanced binds as the service account and searches for the entered username with your filter.
2. It then tries to bind as the user's own DN with the entered password. Success logs them in.
3. On the **first** login an account is created automatically: the email comes from the directory's `mail` attribute (or `username@ldap.local` if there is none) and the display name from `displayName`, `cn` or the username. The first account created on the server becomes an admin; so does an email equal to `ADMIN_EMAIL`, but only while the server has no administrator yet.
4. On every later login the email and display name are refreshed from the directory.

Things to know:

- LDAP accounts have **no password in Balanced**: they can't use the forgot-password flow and an admin can't set their password. They should set **My Account > Email notifications** to a real address if their directory has no `mail`.
- A user whose directory email matches an existing local account gets an error: "An account with this email already exists — ask an admin to resolve this".
- Usernames are matched case-insensitively.
- Admin rights are granted in **Admin > Users**, never by the directory.

:::warning Certificate checking
Certificates of `ldaps://` servers are **verified** unless you untick **Verify the directory's certificate (ldaps://)** on **Admin > LDAP** (or set `LDAP_TLS_INSECURE: "true"` in the compose file; when that variable is set it overrides the checkbox, which then shows greyed out with a note). Leave verification on if you can: with it off, anyone on the network path could impersonate your directory and read the passwords people type. The better fix is a certificate that validates, or installing your private authority on the server. See [Security notes](../help/faq.md#is-balanced-secure).
:::

## Troubleshooting

- **The LDAP admin page won't load after copying a database from another server.** The stored bind password was encrypted with a different session secret. Run `node scripts/clearLdapBindPassword.js` ([Command-line tools](command-line-tools.md)) and enter the password again.
- **"The directory's certificate couldn't be verified".** The server rejected the `ldaps://` certificate (self-signed, expired, or an authority this server doesn't trust). Log in with your email, then fix the certificate, or untick **Verify the directory's certificate (ldaps://)** on Admin > LDAP.
- **"Directory sign-in isn't working right now".** The problem is on the server side, not the person's password: the directory can't be reached or timed out, the service account can't sign in (its password was changed or the account is locked), the filter matches more than one entry, or the search base doesn't exist. Nobody is slowed down for it, and the cause is in the log as an error. Open **Admin > LDAP** and use **Test connection**; people can sign in with their email meanwhile.
- **"Invalid username or password".** The directory answered and refused this person (no such user, or the wrong password). If everyone gets it, check the filter and test a user in an LDAP browser first.
