---
title: Permissions
summary: "Who can do what: roles, ownership, account shares, the acting-owner rules and the Business mode gate."
space: administration
path: balanced-permissions
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, auth, permissions
sidebar_position: 7
---

# Permissions

## The model in one paragraph

Data belongs to a **user** (`owner`). Administrators manage the server, not other people's budgets: an admin can't read another user's transactions through the app. The only way to see someone else's money is an **account share**, granted by the owner. Everything is enforced in the controllers/services, not in the database.

## Roles and guards

| Capability | Who | Enforced by |
|---|---|---|
| Use the app | Any signed-in user | `requireAuth` / `requireApiAuth` |
| Admin pages and `/api/admin/*` | `isAdmin` users | `requireAdmin` / `requireApiAdmin` |
| Change settings, manage users, site backups | Admins | `requireApiAdmin` |
| Business pages and APIs | Users with the personal switch on | `attachBusiness` → `requireBusiness` / `requireApiBusiness` |
| Report APIs with an API key | Holder of the key | `requireApiKeyOrAuth` (reports only) |

An admin can: toggle other admins (not themselves), edit an email/display name, set or reset someone's password, sign someone out of every session, delete a user (and all their data) and run site-wide backups and restores. A **site backup contains every user's data** (encrypted fields stay encrypted), so a site admin with the session secret can read everything. See [Security notes](security.md).

## Account shares

`AccountShare{account, owner, sharedWith, permission}`; one row per (account, person). `services/database/accountShares.js`:

- `resolveAccountAccess(accountId, userId)` returns `{account, ownerId, role}` where role is `owner`, `readonly` or `readwrite`, or `null` (reported as `404`).
- A category's `group` (create and update in `categoriesController`) must be one of the acting owner's `CategoryGroup`s (`refs.allOwned`, 400 "Unknown category group"), like the references on transactions, schedules, payees and rules.
- `hasWriteAccessToOwner(userId, ownerId)`: you, or anyone holding **at least one** `readwrite` share from that owner **on an account that still exists and is that owner's** (`listWritableAccountIds` checks it; `listActingOwners` does the same). Deleting an account deletes its shares (`releaseAccountReferences` in `services/database/accounts.js`), and `repairOrphanedAccountShares` in `config/mongoose.js` removes any left by older versions at start-up.
- `hasWriteAccessToAccount(userId, accountId)`.
- `listActingOwners(userId)`: the owners you can act as (feeds the **Managing** drop-down).

### Access matrix

| Operation | Owner | `readwrite` | `readonly` |
|---|---|---|---|
| View account, register, upcoming rows, forecast, balance | ✔ | ✔ | ✔ |
| Create/edit/delete/reorder transactions, mark cleared, reconcile, apply rules | ✔ | ✔ | ✘ (`403`) |
| Create/edit/delete schedules on the account, edit/skip/post occurrences | ✔ | ✔ | ✘ |
| Create transfers, convert to transfer (UI hidden for shared accounts) | ✔ | server allows if the other account is also writable and has the same owner; UI hides it | ✘ |
| Rename, close, delete, force-delete, regroup, share, link to a bank, bank sync | ✔ | ✘ | ✘ |
| Import files | ✔ (UI) | ✘ (the import API only writes to the caller's own account) | ✘ |
| Categories, groups, payees, tags, rules, projects of the **owner** | ✔ | ✔ (owner-wide, any readwrite share) | ✘ |
| Budget dollar amounts (`/api/budgets/*`) | ✔ | ✘ (owner only, always) | ✘ |
| Reports and dashboard totals | own data | own data only; a widget may name one shared account for `summary`/`forecast` | same |

### Acting owner

`services/authz/actingOwner.js#resolveActingOwner(req, res, {write})`:

1. `?account=<id>` (or `account` in the body): the effective owner is that account's owner and the caller's role on it applies (write needs `readwrite`).
2. `?for=<ownerId>`: requires `hasWriteAccessToOwner`; used by the standalone Budget, Payees, Rules, Schedules and Projects pages through the **Managing** switcher (`public/js/ownerSwitcher.js`).
3. Neither: the caller's own data.

Schedules are narrower: when acting for someone else, only schedules on accounts the caller can write are listed or changed.
Changing, deleting or posting a transfer or autopay schedule also needs write access to its other account
(`requireScheduleWriteAccess` in `schedulesController`; posting has its own equivalent check).

Transactions, schedules and similar writes made through a share are stored with the **owner's** id, so they live in the owner's data and are included in the owner's backups and deletion.

## Per-user switches

`preferences.businessMode` turns Business mode on for one user. `preferences.homeDashboard` and the rest are cosmetic.
