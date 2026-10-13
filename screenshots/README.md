# Desktop screenshots

`capture.js` signs in to a running Balanced and takes a picture of each main page in a desktop browser window, in
light and dark. Balanced is designed for desktop browsers, so there are no phone or tablet sizes. Pictures go to
`out/desktop/<theme>/NN-page.png` (gitignored).

Without the demo data (below) it makes a small month of sample data of its own (accounts named "Demo Checking" and "Demo
Savings", a "Demo Everyday" category group with budgeted amounts, a few payees and about a dozen transactions) and removes it
afterwards. Use an instance whose data doesn't matter.

## Using the demo data (best-looking)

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

## Running

One-time, from `balanced/` (the same setup as the videos):

```bash
npm install
npx playwright install chromium
```

`balanced/.env` needs `E2E_BASE_URL`, `E2E_EMAIL` and `E2E_PASSWORD` (a local account; an admin to include the admin pages).

```bash
npm run screenshots                       # every page, light and dark
npm run screenshots -- budget register    # only these pages
```

Options (environment variables):

| Variable | Default | Meaning |
|---|---|---|
| `SHOT_THEMES` | `light,dark` | one or both |
| `SHOT_BROWSER` | `chromium` | `webkit` is Safari's engine; run `npx playwright install webkit` once |
| `SHOT_FULLPAGE` | on | `0` = only what fits on the screen, not the whole scrolling page |
| `SHOT_SETTLE` | `1500` | milliseconds to wait after each page loads (raise it if charts are still drawing) |
| `SHOT_ADMIN` | on | `0` = skip the admin pages |

## Pages

login (signed out), dashboard, budget, accounts, register, register-full-form, register-transfer (the transfer form),
register-split (the split form), payees, rules, schedules, import, reports, my-account, general, notifications,
appearance, backups, bank-sync, admin, admin-users, admin-settings, whats-new, help. The admin pages are skipped, with a
note, if the login isn't an admin.

Sizes: 1440 x 900 CSS pixels at 2x, so the pictures are 2880 pixels wide. To add a page, add a line to `PAGES` in
`capture.js`.
