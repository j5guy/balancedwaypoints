# How-to videos

Playwright scripts in `scenes/` drive a running Balanced site and record silent 1080p clips
(`out/<scene name>.webm`, gitignored) to narrate over. Keep this file current: add a row when you add a scene.

## Running

One-time, from `balanced/`:

```bash
npm install
npx playwright install chromium
```

Create `balanced/.env` pointing at a running instance with a **local** account (the scenes sign in through the
login form with an email address, so an LDAP-only instance won't work unless the account is a real LDAP user):

```
E2E_BASE_URL=http://localhost:5570
E2E_EMAIL=...
E2E_PASSWORD=...
```

```bash
npm run videos                          # every scene, in order
npm run videos -- 03-add-transactions 04-transfer   # only these scenes (file names, no .js)
```

Optional: `VIDEO_PACE=1.5` (slower pauses for narration), `VIDEO_HEADED=1` (watch the browser).

## Using the demo data

Balanced has a built-in demo mode: on an instance started with `DEMO_MODE=true`, "Start the demo" makes a private account
already filled with three accounts (Checking, Savings, Credit Card), income and spending categories with budgets, about ten
payees, a few months of transactions, rules, and schedules of every kind. Use it instead of a login:

```
E2E_BASE_URL=https://demo-balanced.allthewaypoints.com    # or your own instance running in demo mode
E2E_DEMO=1
```

No `E2E_EMAIL` or `E2E_PASSWORD` is needed. One demo account is made per run, so every picture or clip shows the same
data, and the demo site clears it overnight. The admin pages need a real admin login, so they are skipped (screenshots) or
stop with a clear message (videos 14 and 15) in demo mode.

Scenes 14 and 15 are admin pages, so `E2E_EMAIL` must be an **admin** account (they stop with a clear message
otherwise). The rest work for any user.

Scenes create their own sample data (accounts, categories, payees and so on, all named "Demo ...") and remove it
afterwards, so don't point them at an instance whose data matters. If a run is interrupted, delete leftovers named
"Demo Checking", "Demo Savings" and the "Demo Everyday" / "Monthly Bills" / "Everyday" category groups by hand.

## Scenes

Status: **new, untested** = written but not yet run against a live site. Run each once and fix any selector that
moved; then change the status to **done**.

| # | Scene file | Shows | Status | Notes |
|---|---|---|---|---|
| 01 | `01-add-account` | Accounts → Add account: name, type, starting balance | new, untested | Deletes the account afterwards. |
| 02 | `02-budget-basics` | Budget: Ready to Assign, a category group, categories, giving each money | new, untested | Creates a funded account first; removes group, categories and account. |
| 03 | `03-add-transactions` | The register's quick-add row: payee, category, amount; the balance changes | new, untested | Removes the account, categories and payees. |
| 04 | `04-transfer` | A transfer between two accounts from the full form | new, untested | Shows both registers. Removes both accounts. |
| 05 | `05-split-transaction` | One purchase split across two categories | new, untested | Uses the full form. |
| 06 | `06-payees` | Add a payee with a default category | new, untested | |
| 07 | `07-rules` | A rule: payee contains "coffee" → set category | new, untested | |
| 08 | `08-schedules` | A repeating bill with a next date and frequency | new, untested | |
| 09 | `09-import-csv` | Import: upload a bank CSV, preview, import | new, untested | Writes `out/demo-bank-export.csv`, deleted afterwards. |
| 10 | `10-reports-tour` | Reports: spending, income vs. expense, net worth, month by month | new, untested | Seeds a month of sample transactions. |
| 11 | `11-dashboard-tour` | Dashboard widgets, range picker, Customize panel | new, untested | Seeds sample data; Customize is closed without saving. |
| 12 | `12-dark-mode` | The light/dark toggle in the menu | new, untested | Read-only. Ends on light. |
| 13 | `13-my-account-tour` | My Account: General, Email notifications, Backups | new, untested | Read-only; nothing is saved or run. |
| 14 | `14-admin-users` | Admin → Users: the list and the Edit window | new, untested | Admin only. Read-only (Cancel). |
| 15 | `15-admin-settings` | Admin → Settings: email link address, timezone, logging | new, untested | Admin only. Types a sample address but never saves. |
| 16 | `16-whats-new` | The What's new page, from the footer link | new, untested | Read-only. |

## Ideas not yet built

- Reconcile an account against a statement balance
- Share an account with someone (needs a second user)
- Bank sync with SimpleFIN (needs a SimpleFIN token)
- Weekly summary email and "Send test weekly summary" (needs a mail server)
- Categories clean-up tool
- Business mode (projects, customers, invoices): included with every license, off until turned on
- Admin: LDAP, Mail server, Backups, Updates, License
- Signing up, and the hosted sign-in page (separate instance)

## Writing a scene

Each file in `scenes/` exports `{ name, setup?, record, cleanup? }`. Helpers live in `lib/record.js`:
`click`, `type` and `pick` (choose a dropdown option by its visible text) move a visible cursor and pace like a person;
`hover`, `scrollTo` and `pause` hold the viewer's eye; `api` calls the app's JSON API from the signed-in page for
unrecorded setup and cleanup; `createAccount`, `createCategories`, `addTransaction`, `seedDemoBudget` and
`cleanupByName` build and remove sample data.

- Name scenes `NN-short-name` (file and `name` the same) so clips sort in tutorial order.
- Put throwaway data creation in `setup` (unrecorded) and deletion in `cleanup`, so the clip starts where the viewer should.
- Target exact ids (`#qa-add-btn`), not loose text matches. Loose matches can land on hidden menu links.
- Wait on real page state after each step: the app redraws lists and totals after every save.
- The menu is a hamburger on every screen size: use `openMenu(page)` before clicking a menu link or the theme toggle.
