# Desktop screenshots

`capture.js` signs in to a running Balanced and takes a picture of each main page in a desktop browser window, in
light and dark. Balanced is designed for desktop browsers, so there are no phone or tablet sizes. Pictures go to
`out/desktop/<theme>/NN-page.png` (gitignored).

It first makes a month of sample data (accounts named "Demo Checking" and "Demo Savings", a "Demo Everyday" category
group with budgeted amounts, a few payees and about a dozen transactions) so the pages have something to show, and removes
it afterwards. Use an instance whose data doesn't matter.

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
