---
title: Input limits and error messages
summary: How long names, notes and passwords can be, what counts as a valid amount or date, and what the messages mean.
order: 146
---

# Input limits and error messages

Balanced checks everything you enter on the server, not only in the form, so the same rules apply to the app, the API and imports. If something doesn't fit, nothing is saved and you see a short message such as **Notes must be 2000 characters or fewer**.

| What | Rule |
|---|---|
| Email address | A valid address (`name@example.com`), up to 254 characters |
| Password | 8 to 128 characters |
| Display name | Up to 80 characters |
| Names (accounts, categories, groups, tags, schedules, payees, projects, customers) | Required, up to 150 characters |
| Notes (transactions, splits, accounts, schedules) | Up to 2000 characters |
| Account address, vehicle and similar text boxes | Up to 150 characters each |
| Amounts | Stored as whole cents, up to 10 billion dollars either way |
| Dates | A real calendar date |
| Splits | Up to 200 per transaction or schedule, and they must add up to the total |
| Rules | Name up to 150 characters; up to 20 conditions and 20 actions, each value up to 500 characters |
| Budget amounts | Whole cents within the same range as other amounts |
| Mail server and sign-in (LDAP) settings | Host, user and address fields up to 254 characters, passwords and filters up to 2000 |
| Anything else | No single text value may be longer than 20,000 characters |

## Messages you might see

- **"… must be N characters or fewer"**: shorten the text.
- **"Enter a valid email address"**: check for a missing `@` or domain.
- **"Amount must be a whole number of cents"** or **"amountCents must be a whole number"**: only seen when calling the API directly. Send an integer such as `1250` for $12.50.
- **"date must be a valid date"**: use a date such as `2026-10-15`.
- **"… is not valid"**: a value had the wrong shape (for example a malformed id). Reload the page and try again.

If a message here doesn't explain your problem, see [Troubleshooting](troubleshooting.md).
